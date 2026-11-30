// src/world/maps/lonceng/visual/snow.ts — salju turun Lembah Lonceng: SATU Points yang membungkus volume di sekitar KAMERA (posisi
// dibungkus mod di shader → kepadatan sama di mana pun pemain berada, tanpa biaya CPU per frame selain dua uniform). Serpih bergoyang
// tertiup angin pelan, memudar di kejauhan, dan TIDAK tampil di dalam ruang beratap (katedral, kanopi peron, lorong, jembatan beratap,
// atap panggung B) — dicek terhadap daftar kotak di shader.
import * as THREE from 'three';
import { makeRng } from '../../../../core/Rng';

export interface SnowCover { min: [number, number, number]; max: [number, number, number] }
const MAX_COVERS = 10;

export function makeSnowfall(count: number, size: number, opacity: number, covers: readonly SnowCover[]): THREE.Points {
  const rng = makeRng(1225);
  const H = new THREE.Vector3(26, 14, 26);
  const pos = new Float32Array(count * 3), ph = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rng() * 2 - 1) * H.x; pos[i * 3 + 1] = (rng() * 2 - 1) * H.y; pos[i * 3 + 2] = (rng() * 2 - 1) * H.z;
    ph[i * 2] = rng() * 100; ph[i * 2 + 1] = 0.7 + rng() * 0.6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPh', new THREE.BufferAttribute(ph, 2));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const cMin = Array.from({ length: MAX_COVERS }, (_, i) => new THREE.Vector3(...(covers[i]?.min ?? [1e5, 1e5, 1e5])));
  const cMax = Array.from({ length: MAX_COVERS }, (_, i) => new THREE.Vector3(...(covers[i]?.max ?? [1e5, 1e5, 1e5])));
  const uniforms = {
    uTime: { value: 0 }, uScale: { value: 600 }, uSize: { value: size }, uOpacity: { value: opacity }, uHalf: { value: H },
    uCMin: { value: cMin }, uCMax: { value: cMax },
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec2 aPh; uniform float uTime, uSize, uScale; uniform vec3 uHalf; uniform vec3 uCMin[${MAX_COVERS}]; uniform vec3 uCMax[${MAX_COVERS}];
      varying float vA;
      void main() {
        float t = uTime, sp = aPh.y;
        vec3 q = position + vec3( sin( t * 0.55 * sp + aPh.x ) * 0.7 + t * 0.35, - t * 1.15 * sp, cos( t * 0.45 * sp + aPh.x * 1.3 ) * 0.7 + t * 0.12 );
        vec3 rel = mod( q - cameraPosition + uHalf, uHalf * 2.0 ) - uHalf;
        vec3 w = cameraPosition + rel;
        float hide = 0.0;
        for ( int i = 0; i < ${MAX_COVERS}; i ++ ) {
          vec3 a = step( uCMin[i], w ) * step( w, uCMax[i] );
          hide = max( hide, a.x * a.y * a.z );
        }
        if ( w.y < - 3.0 ) hide = 1.0;
        vec4 mv = viewMatrix * vec4( w, 1.0 );
        gl_PointSize = clamp( uSize * uScale / - mv.z, 1.0, 7.0 );
        float d = length( rel );
        vA = ( 1.0 - hide ) * ( 1.0 - smoothstep( 16.0, 26.0, d ) ) * smoothstep( 0.4, 1.6, - mv.z );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity; varying float vA;
      void main() {
        float d = length( gl_PointCoord - 0.5 );
        float a = smoothstep( 0.5, 0.1, d ) * vA * uOpacity;
        if ( a < 0.01 ) discard;
        gl_FragColor = vec4( 0.94, 0.96, 1.0, a );
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  });
  const pts = new THREE.Points(g, m);
  pts.name = 'LC_Snowfall';
  pts.frustumCulled = false;
  pts.matrixAutoUpdate = false;
  pts.renderOrder = 4;
  const t0 = performance.now();
  pts.onBeforeRender = (r) => {
    uniforms.uTime.value = (performance.now() - t0) * 0.001;
    uniforms.uScale.value = r.domElement.height * 0.5;
  };
  return pts;
}
