// src/world/maps/apex/visual/sky.ts — langit SENJA Apex Skyport dalam SATU draw call (trik skybox: hanya rotasi view, kedalaman = far):
//   • gradien zenit biru → lembayung → emas di cakrawala; sisi matahari jingga panas, sisi seberang ungu-merah muda
//   • matahari rendah di sisi hangar (−X game): cakram HDR + halo lebar (bloom HIGH)
//   • awan tipis berlapis, bagian bawahnya disinari jingga dari matahari rendah
//   • SILUET KOTA: puncak gedung pencakar langit jauh menembus lautan awan di cakrawala (jendela berkilau)
//   • di bawah cakrawala: LAUTAN AWAN (gumpalan bergelombang, puncaknya disinari matahari, lembah biru keunguan)
// + awan 3D low-poly (InstancedMesh, 1 draw call) di bawah & sekitar pangkalan dan menara jauh (InstancedMesh, 1 draw call) — dokumen
// §6.1: 48 gumpalan awan krem-persik #F4D3B2 & 18 siluet menara jauh.
import * as THREE from 'three';
import { skyNoise } from '../../steelyard/visual/textures';
import { cachedTex } from '../../steelyard/visual/materials';
import { makeRng } from '../../../../core/Rng';
import { cloudSeaTex, skylineTex } from './textures';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
  gl_Position = p.xyww;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorSun;
uniform vec3 uHorAway;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec3 uCity;
uniform float uTime;
varying vec3 vDir;

float fbmC( vec2 p ) {
  float s = 0.0, a = 0.5;
  for ( int i = 0; i < 5; i ++ ) { s += a * texture2D( uNoise, p ).r; p = p * 2.03 + vec2( 0.17, 0.31 ); a *= 0.5; }
  return s / 0.96875;
}
float fbmM( vec2 p ) {
  float s = 0.0, a = 0.5;
  for ( int i = 0; i < 4; i ++ ) { s += a * texture2D( uNoise, p ).g; p = p * 2.11 + vec2( 0.37, 0.11 ); a *= 0.5; }
  return s / 0.9375;
}
// siluet gedung jauh: deretan balok dengan tinggi acak per sel azimut (beberapa berpuncak antena)
float city( float a, float cells, float seed, float hMax ) {
  float x = ( a + 3.14159 ) / 6.28318 * cells, c = floor( x ), f = fract( x );
  float r = fract( sin( c * 12.9898 + seed ) * 43758.5453 ), r2 = fract( sin( c * 78.233 + seed ) * 12543.17 );
  float present = step( 0.42, r );
  float w = 0.35 + 0.5 * r2, inside = step( abs( f - 0.5 ), w * 0.5 );
  float h = hMax * ( 0.25 + 0.75 * r * r );
  float spire = step( 0.86, r2 ) * step( abs( f - 0.5 ), 0.03 ) * hMax * 0.35;
  return present * inside * h + spire * present;
}

void main() {
  vec3 d = normalize( vDir );
  float el = d.y;
  float sd = dot( d, uSunDir );
  vec2 sunXZ = normalize( uSunDir.xz );
  vec2 dXZ = normalize( d.xz + vec2( 1e-5 ) );
  float toward = dot( dXZ, sunXZ ) * 0.5 + 0.5;
  vec2 dA = d.xz + vec2( 1e-6, 0.0 );          // atan(0, 0) di zenit/nadir tak terdefinisi (NaN → bloom menyebar layar hitam)
  float a = atan( dA.y, dA.x );

  // ── gradien senja
  float h = max( el, 0.0 );
  vec3 hor = mix( uHorAway, uHorSun, pow( max( toward, 0.0 ), 1.4 ) );
  vec3 sky = mix( uMid, uZenith, smoothstep( 0.05, 0.7, h ) );
  sky = mix( hor, sky, smoothstep( 0.0, 0.34, h ) );
  float sp = max( sd, 0.0 );
  sky += uSunCol * ( 0.2 * pow( sp, 3.0 ) + 0.45 * pow( sp, 16.0 ) + 1.3 * pow( sp, 240.0 ) );
  sky += uSunCol * smoothstep( 0.99965, 0.99985, sd ) * 14.0;

  // ── awan tipis berlapis (bawahnya disinari jingga)
  if ( el > 0.0 ) {
    vec2 p = d.xz / ( el + 0.1 ) * 0.035 + uTime * vec2( 0.0012, 0.0005 );
    float c = fbmC( p * vec2( 1.0, 2.4 ) );
    float cov = smoothstep( 0.5, 0.8, c );
    float lit = clamp( 1.0 - ( fbmC( p * vec2( 1.0, 2.4 ) + sunXZ * 0.03 ) - c ) * 6.0, 0.35, 1.25 );
    vec3 cc = mix( uCloudShade, uCloudLit, lit );
    cc = mix( cc, vec3( 1.3, 0.66, 0.36 ), pow( max( toward, 0.0 ), 2.5 ) * 0.6 * ( 1.0 - smoothstep( 0.04, 0.45, el ) ) );
    cc += uSunCol * pow( sp, 6.0 ) * 0.8;
    cc = mix( cc, hor, 1.0 - smoothstep( 0.02, 0.22, el ) );
    sky = mix( sky, cc, cov * smoothstep( 0.01, 0.1, el ) * 0.88 );
  }
  vec3 col = sky;

  // ── siluet kota jauh menembus lautan awan (dua lapis: jauh berkabut, dekat lebih gelap + jendela)
  float elev = asin( clamp( el, -1.0, 1.0 ) );
  if ( elev > -0.03 && elev < 0.16 ) {
    float hb = city( a, 140.0, 3.1, 0.05 ) - 0.012, hf = city( a + 0.7, 70.0, 7.7, 0.1 ) - 0.02;
    if ( elev < hb ) col = mix( uCity * 1.35, hor, 0.62 );
    if ( elev < hf ) {
      vec3 c = mix( uCity, hor, 0.35 );
      // kaca menghadap matahari berkilau, jendela kecil menyala
      c += uSunCol * 0.25 * pow( max( toward, 0.0 ), 4.0 );
      float wx = fract( ( a + 3.14159 ) / 6.28318 * 1400.0 ), wy = fract( elev * 900.0 );
      float win = step( 0.55, wx ) * step( 0.5, wy ) * step( 0.72, fract( sin( floor( a * 1400.0 ) * 3.7 + floor( elev * 900.0 ) * 9.1 ) * 437.5 ) );
      c += vec3( 1.0, 0.72, 0.42 ) * win * 0.5;
      col = c;
    }
  }

  // ── lautan awan di bawah cakrawala (gumpalan bergelombang, puncak tersinari, lembah keunguan, kabut ke cakrawala)
  if ( el < 0.012 ) {
    float t = max( - el, 0.0015 );
    vec2 q = d.xz / t * 0.0042 + uTime * vec2( 0.0009, 0.0003 );
    float c1 = fbmC( q ), c2 = fbmM( q * 2.7 + 0.3 );
    float hgt = c1 * 0.75 + c2 * 0.25;
    float litC = clamp( 0.45 + ( hgt - fbmC( q - sunXZ * 0.012 ) ) * 7.0, 0.0, 1.0 );
    vec3 cs = mix( uCloudShade * 0.82, uCloudLit, litC * 0.75 + hgt * 0.35 );
    cs += uSunCol * pow( sp, 5.0 ) * 0.35 * litC;
    cs = mix( cs, vec3( 1.1, 0.62, 0.38 ), pow( max( toward, 0.0 ), 3.0 ) * 0.35 );
    float far = 1.0 - smoothstep( 0.0, 0.09, t );
    cs = mix( cs, hor * 1.02, far * 0.85 );
    col = mix( col, cs, smoothstep( 0.012, -0.004, el ) );
  }
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const L = (hex: number, k = 1) => new THREE.Color().setHex(hex, THREE.SRGBColorSpace).multiplyScalar(k);

export interface SunsetSkyOpts { sunDir: THREE.Vector3 }

/** Mesh langit senja (1 draw call). Lepas lewat disposeTree. */
export function makeSunsetSky(o: SunsetSkyOpts): THREE.Mesh {
  const uniforms = {
    uNoise: { value: cachedTex('skyNoise', 1, skyNoise) },
    uSunDir: { value: o.sunDir.clone().normalize() },
    uSunCol: { value: L(0xffb870, 1.8) },
    uZenith: { value: L(0x2c4c8e) },
    uMid: { value: L(0x8a9ccc) },
    uHorSun: { value: L(0xffc48a, 1.12) },
    uHorAway: { value: L(0xd4a8b8) },
    uCloudLit: { value: L(0xf4d3b2, 1.08) },
    uCloudShade: { value: L(0x8a86a8) },
    uCity: { value: L(0x5a6680) },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
  mesh.name = 'AP_Sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.matrixAutoUpdate = false;
  const t0 = performance.now();
  mesh.onBeforeRender = () => { uniforms.uTime.value = (performance.now() - t0) * 0.001; };
  return mesh;
}

/** Gumpalan awan 3D low-poly (dokumen: 48 gumpalan krem-persik) = 12 awan × 4 gumpalan yang menyembul dari LAUTAN AWAN (Y −22) di
 *  sekeliling pangkalan: 1 InstancedMesh. */
export const CLOUD_SEA_Y = -22;
export function makeCloudPuffs(count = 48): THREE.InstancedMesh {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.name = 'AP_Clouds';
  const rng = makeRng(9301), o = new THREE.Object3D(), c = new THREE.Color();
  let cx = 0, cz = 0, base = 1;
  for (let i = 0; i < count; i++) {
    if (i % 4 === 0) { const a = (i / count) * Math.PI * 2 + rng() * 0.4, r = 130 + rng() * 190; cx = Math.cos(a) * r; cz = Math.sin(a) * r; base = 9 + rng() * 9; }
    const s = base * (0.6 + rng() * 0.6), a2 = rng() * Math.PI * 2, d = base * (0.4 + rng() * 0.9);
    o.position.set(cx + Math.cos(a2) * d, CLOUD_SEA_Y - s * 0.25 + rng() * 2, cz + Math.sin(a2) * d);
    o.scale.set(s * (1.2 + rng() * 0.5), s * (0.55 + rng() * 0.2), s * (1.0 + rng() * 0.4));
    o.rotation.set(0, rng() * Math.PI, 0);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    m.setColorAt(i, c.setHex(0xf4d3b2, THREE.SRGBColorSpace).lerp(new THREE.Color(0xffefe2), rng() * 0.6));
  }
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.castShadow = false; m.receiveShadow = false;
  m.frustumCulled = false;
  return m;
}

/** Lautan awan: bidang awan bertekstur (bergumpal, puncak tersinari) di Y −22 sejauh 900 u — menutupi kaki menara jauh & fasad
 *  gedung di bawah dek (dulu menara tampak melayang). 1 draw call, kabut scene melebur tepinya ke cakrawala. */
export function makeCloudSea(): THREE.Mesh {
  const geo = new THREE.CircleGeometry(900, 48);
  geo.rotateX(-Math.PI / 2);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14, uv.getY(i) * 14);
  const tex = cachedTex('ap_cloudsea', 4, cloudSeaTex);
  const mat = new THREE.MeshLambertMaterial({ map: tex, color: 0xffffff });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'AP_CloudSea';
  m.position.y = CLOUD_SEA_Y;
  m.castShadow = false; m.receiveShadow = false;
  m.matrixAutoUpdate = false; m.updateMatrix();
  return m;
}

/** Menara pencakar langit jauh (dokumen: 18 siluet) menembus lautan awan: 1 InstancedMesh, material dasar bertekstur jendela + kabut. */
export function makeTowers(count = 18): THREE.InstancedMesh {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const tex = cachedTex('ap_skyline', 4, skylineTex);
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff });
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.name = 'AP_Towers';
  const rng = makeRng(9311), o = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.25, r = 240 + rng() * 160;
    const w = 14 + rng() * 22, h = 140 + rng() * 170;
    o.position.set(Math.cos(a) * r, -130, Math.sin(a) * r);
    o.scale.set(w, h, w * (0.7 + rng() * 0.6));
    o.rotation.set(0, rng() * Math.PI, 0);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    m.setColorAt(i, c.setRGB(0.7 + rng() * 0.3, 0.7 + rng() * 0.25, 0.75 + rng() * 0.25));
  }
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.castShadow = false; m.receiveShadow = false;
  m.frustumCulled = false;
  return m;
}
