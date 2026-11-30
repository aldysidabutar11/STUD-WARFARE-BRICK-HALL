// src/world/maps/lonceng/visual/sky.ts — langit MALAM NATAL Lembah Lonceng dalam SATU draw call (trik skybox Steel Yard/Arunika: hanya
// rotasi view, kedalaman = far):
//   • gradien zenit biru malam pekat → biru tua → cakrawala biru kelabu; sisa senja ungu-kehijauan tipis di Barat
//   • ribuan bintang berkelip (hash arah, makin redup ke cakrawala), Bimasakti samar
//   • BULAN purnama di Timur (cakram HDR berkawah + halo lebar → bloom HIGH)
//   • AURORA hijau-toska-ungu menari pelan di langit Utara (tirai bergelombang, animasi uTime)
//   • awan tipis disinari bulan
//   • PEGUNUNGAN ALPEN bersalju: punggung jauh bergerigi (puncak putih tersinari bulan) + lereng hutan pinus gelap dekat
//   • di bawah cakrawala: lembah bersalju berkabut (rumus sama dengan FogExp2 scene)
// ATURAN: tidak ada pow() dengan basis yang bisa negatif, asin/acos di luar [−1, 1], atan(0, 0) — NaN → bloom & peta lingkungan →
// layar hitam (lihat catatan Candi Arunika).
import * as THREE from 'three';
import { skyNoise } from '../../steelyard/visual/textures';
import { cachedTex } from '../../steelyard/visual/materials';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
  gl_Position = p.xyww;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uMoonDir;
uniform vec3 uMoonCol;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHor;
uniform vec3 uDusk;
uniform vec3 uHaze;
uniform vec3 uGround;
uniform vec3 uFar;
uniform vec3 uSnowPeak;
uniform vec3 uForest;
uniform float uFogDensity;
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
float h21( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
// punggung bergerigi (ridged): 1 − |2n − 1| → puncak tajam
float ridgeSharp( float a, float R, vec2 off ) {
  vec2 q = vec2( cos( a ), sin( a ) ) * R + off;
  float n = 0.0, amp = 0.55;
  for ( int i = 0; i < 4; i ++ ) { float v = texture2D( uNoise, q ).g; n += amp * ( 1.0 - abs( v * 2.0 - 1.0 ) ); q = q * 2.17 + vec2( 0.21, 0.47 ); amp *= 0.5; }
  return n;
}
float hAlps( float a ) { float r = ridgeSharp( a, 0.42, vec2( 0.31, 0.77 ) ); return 0.012 + 0.11 * r * r; }
float hForest( float a ) { return 0.006 + 0.03 * fbmM( vec2( cos( a ), sin( a ) ) * 0.9 + vec2( 0.5, 0.2 ) ) + 0.004 * h21( vec2( floor( a * 900.0 ), 1.0 ) ); }

void main() {
  vec3 d = normalize( vDir );
  // el DIJEPIT: normalize bisa memberi y = 1.0000001 tepat di zenit → asin() = NaN → peta lingkungan (CubeCamera → PMREM) menyebar NaN
  // ke SEMUA material PBR (layar hitam). az dari arah datar yang sudah digeser (atan(0, 0) tak terdefinisi).
  float el = clamp( d.y, - 1.0, 1.0 );
  float md = dot( d, uMoonDir );
  vec2 moonXZ = normalize( uMoonDir.xz );
  vec2 dXZ = normalize( d.xz + vec2( 1e-5 ) );
  float toward = dot( dXZ, moonXZ ) * 0.5 + 0.5;
  float h = max( el, 0.0 );
  float az = atan( dXZ.y, dXZ.x );
  float elA = asin( el );

  // ── gradien malam + sisa senja di Barat (−X)
  vec3 sky = mix( uMid, uZenith, smoothstep( 0.05, 0.7, h ) );
  vec3 hor = mix( uHor, uHor * 1.25, toward * toward );
  float west = max( - dXZ.x, 0.0 );
  hor = mix( hor, uDusk, west * west * 0.55 );
  sky = mix( hor, sky, smoothstep( 0.0, 0.3, h ) );

  // ── bintang (sel arah ~0.35°), kelip pelan; Bimasakti = pita derau tipis miring
  if ( el > 0.0 ) {
    vec2 sp = vec2( az * 180.0, elA * 180.0 );
    vec2 cell = floor( sp );
    float r = h21( cell );
    if ( r > 0.965 ) {
      vec2 f = fract( sp ) - vec2( h21( cell + 3.1 ), h21( cell + 7.7 ) ) * 0.6 - 0.2;
      float star = smoothstep( 0.18, 0.0, length( f ) ) * ( r - 0.965 ) * 28.0;
      star *= 0.65 + 0.35 * sin( uTime * ( 1.0 + r * 3.0 ) + r * 40.0 );
      sky += vec3( 0.85, 0.9, 1.0 ) * star * smoothstep( 0.02, 0.25, el ) * ( 1.0 - 0.7 * smoothstep( 0.86, 0.995, md ) );
    }
    float band = abs( d.y * 0.8 - d.x * 0.45 + d.z * 0.4 );
    float milky = smoothstep( 0.32, 0.0, band ) * fbmC( d.xz / ( el + 0.25 ) * 0.25 );
    sky += vec3( 0.06, 0.07, 0.1 ) * milky * smoothstep( 0.05, 0.4, el );
  }

  // ── aurora di langit Utara (+Z): tirai bergelombang, hijau di bawah → ungu di atas
  if ( el > 0.04 ) {
    float north = max( d.z, 0.0 );
    float elev = elA;
    float wave = sin( az * 5.0 + uTime * 0.07 ) * 0.05 + sin( az * 11.0 - uTime * 0.11 ) * 0.025;
    float base = 0.18 + wave;
    float curtain = smoothstep( base - 0.03, base + 0.02, elev ) * ( 1.0 - smoothstep( base + 0.05, base + 0.42, elev ) );
    float rays = fbmC( vec2( az * 3.2 + uTime * 0.012, uTime * 0.004 ) );
    float patchA = smoothstep( 0.42, 0.72, fbmC( vec2( az * 0.7 + uTime * 0.003, 0.37 ) ) );
    float streak = 0.72 + 0.28 * sin( az * 38.0 + rays * 7.0 + uTime * 0.2 );
    float aur = curtain * streak * smoothstep( 0.45, 0.8, rays ) * patchA * north * north;
    float up = clamp( ( elev - base ) / 0.4, 0.0, 1.0 );
    vec3 ac = mix( vec3( 0.1, 0.95, 0.5 ), vec3( 0.12, 0.6, 0.85 ), smoothstep( 0.15, 0.55, up ) );
    ac = mix( ac, vec3( 0.55, 0.2, 0.75 ), smoothstep( 0.55, 1.0, up ) );
    sky += ac * aur * 0.3;
  }

  // ── bulan: cakram berkawah + halo
  float mp = max( md, 0.0 );
  sky += uMoonCol * ( 0.05 * mp * mp * mp + 0.12 * pow( mp, 40.0 ) );
  float disk = smoothstep( 0.99955, 0.99968, md );
  if ( disk > 0.0 ) {
    vec3 t1 = normalize( cross( uMoonDir, vec3( 0.0, 1.0, 0.0 ) ) ), t2 = cross( t1, uMoonDir );
    vec2 mc = vec2( dot( d, t1 ), dot( d, t2 ) ) * 40.0;
    float crat = 0.82 + 0.18 * texture2D( uNoise, mc * 0.9 + 0.3 ).b - 0.12 * smoothstep( 0.55, 0.75, texture2D( uNoise, mc * 0.4 ).r );
    sky = mix( sky, uMoonCol * 3.2 * crat, disk );
  }

  // ── awan tipis disinari bulan
  if ( el > 0.0 ) {
    vec2 p = d.xz / ( el + 0.14 ) * 0.035 + uTime * vec2( 0.0012, 0.0005 );
    float c = fbmC( p * vec2( 1.0, 1.8 ) );
    float cov = smoothstep( 0.63, 0.86, c );
    float lit = clamp( 1.0 - ( fbmC( p * vec2( 1.0, 1.8 ) + moonXZ * 0.03 ) - c ) * 6.0, 0.3, 1.2 );
    vec3 cc = mix( vec3( 0.04, 0.05, 0.09 ), vec3( 0.17, 0.2, 0.28 ), lit ) + uMoonCol * pow( mp, 9.0 ) * 0.35;
    cc = mix( cc, hor, 1.0 - smoothstep( 0.02, 0.22, el ) );
    sky = mix( sky, cc, cov * smoothstep( 0.015, 0.12, el ) * 0.8 );
  }
  vec3 col = sky;

  // ── pegunungan Alpen bersalju (jauh, bergerigi) → lereng hutan pinus (dekat); kabut lembah tipis
  float elev = elA;
  if ( elev < 0.14 && elev > - 0.02 ) {
    float e = 0.003;
    float ha = hAlps( az );
    if ( elev < ha ) {
      float dh = ( hAlps( az + e ) - hAlps( az - e ) ) / ( 2.0 * e );
      vec2 tg = vec2( - sin( az ), cos( az ) );
      float l = dot( normalize( - dXZ - tg * clamp( dh * 4.0, - 3.0, 3.0 ) ), moonXZ );
      float snowLine = smoothstep( ha * 0.45, ha * 0.7, elev ) + 0.25 * step( 0.6, texture2D( uNoise, vec2( az * 12.0, elev * 40.0 ) ).r );
      vec3 rockC = uFar * ( 0.75 + 0.3 * l );
      vec3 snowC = uSnowPeak * ( 0.45 + 0.75 * max( l, 0.0 ) );
      vec3 c = mix( rockC, snowC, clamp( snowLine, 0.0, 1.0 ) );
      col = mix( c, uHaze, 0.25 + 0.4 * ( 1.0 - smoothstep( 0.0, 0.05, elev ) ) );
    }
    float hf = hForest( az );
    if ( elev < hf ) {
      float tex = texture2D( uNoise, vec2( az * 60.0, elev * 160.0 ) ).b;
      vec3 c = mix( uForest, uSnowPeak * 0.35, step( 0.72, tex ) * 0.6 );
      col = mix( c, uHaze, 0.22 );
    }
    float me = elev / 0.01;          // elev bisa negatif → kuadrat dengan perkalian
    float mist = exp( - me * me ) * ( 0.5 + 0.5 * fbmC( vec2( az * 2.0, uTime * 0.003 ) ) );
    col = mix( col, uHaze * 1.1, mist * 0.5 );
  }

  if ( el < 0.0 ) {
    float dist = max( cameraPosition.y, 1.0 ) / max( - el, 1e-4 );
    float fd = uFogDensity * dist;
    float f = 1.0 - exp( - fd * fd );
    vec3 g = mix( uGround, uHaze, f );
    col = mix( col, g, smoothstep( 0.0, - 0.0015, el ) );
  }
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const L = (hex: number, k = 1) => new THREE.Color().setHex(hex, THREE.SRGBColorSpace).multiplyScalar(k);

export interface NightSkyOpts { moonDir: THREE.Vector3; fogColor: number; fogDensity: number; ground: number }

/** Mesh langit malam (1 draw call). Lepas lewat disposeTree. */
export function makeNightSky(o: NightSkyOpts): THREE.Mesh {
  const uniforms = {
    uNoise: { value: cachedTex('skyNoise', 1, skyNoise) },
    uMoonDir: { value: o.moonDir.clone().normalize() },
    uMoonCol: { value: L(0xfff2dc, 1.15) },
    uZenith: { value: L(0x050b1e) },
    uMid: { value: L(0x0f1d3e) },
    uHor: { value: L(0x2a3a62) },
    uDusk: { value: L(0x4a3e6e) },
    uHaze: { value: L(o.fogColor) },
    uGround: { value: L(o.ground) },
    uFar: { value: L(0x26324e) },
    uSnowPeak: { value: L(0xc8d6f0) },
    uForest: { value: L(0x0c1622) },
    uFogDensity: { value: o.fogDensity },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
  mesh.name = 'LC_Sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.matrixAutoUpdate = false;
  const t0 = performance.now();
  mesh.onBeforeRender = (_r, scene) => {
    uniforms.uTime.value = (performance.now() - t0) * 0.001;
    const f = scene.fog as THREE.FogExp2 | null;
    uniforms.uFogDensity.value = f && 'density' in f ? f.density : 0;
  };
  return mesh;
}
