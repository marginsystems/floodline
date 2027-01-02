import { SHADOWS } from './shadows.ts'

export const VERTEX = `
attribute vec2 uv1;
uniform float rise;
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.);
  vWorld = w.xyz - vec3(0., rise, 0.);
  vNormal = normalize(mat3(modelMatrix) * normal);
  vUv = uv; vUv1 = uv1;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

export const SHADING = `
${SHADOWS}
uniform sampler2D envMap;
vec3 perturb(vec3 n, vec3 p, vec2 uv, vec3 t, float flipGreen){
  vec3 dp1 = dFdx(p), dp2 = dFdy(p);
  vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 a = cross(dp2, n), b = cross(n, dp1);
  vec3 T = a * du1.x + b * du2.x;
  vec3 B = a * du1.y + b * du2.y;
  float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  vec3 m = mat3(T * s, B * s * flipGreen, n) * t;
  return dot(m, m) > 1e-8 ? normalize(m) : n;
}
vec3 envAt(vec3 r, float rough){
  vec2 uv = vec2(atan(r.z, r.x) * .15915494 + .5, asin(clamp(r.y, -1., 1.)) * .31830989 + .5);
  return min(safe(textureLod(envMap, uv, 1. + rough * 7.).rgb), vec3(6.));
}
float steady(vec3 n, float rough){
  vec3 dx = dFdx(n), dy = dFdy(n);
  float variance = .5 * (dot(dx, dx) + dot(dy, dy));
  float a = rough * rough;
  return sqrt(sqrt(clamp(a * a + min(2. * variance, .25), 0., 1.)));
}
float spec(vec3 n, vec3 v, vec3 l, float rough){
  vec3 h = normalize(v + l);
  float a = max(rough * rough, .06), a2 = a * a;
  float nh = clamp(dot(n, h), 0., 1.);
  float d = nh * nh * (a2 - 1.) + 1.;
  return min(a2 / (3.14159 * d * d), 12.) * max(dot(n, l), 0.) * .25;
}
vec3 cubeAt(vec3 c[6], vec3 n){
  vec3 w = n * n;
  return w.x * (n.x > 0. ? c[0] : c[1]) + w.y * (n.y > 0. ? c[2] : c[3]) + w.z * (n.z > 0. ? c[4] : c[5]);
}
vec3 liveLight(vec3 p, vec3 n, vec3 v, vec3 albedo, vec3 f0, float rough, float metal){
  vec3 sum = vec3(0.);
  float m = beamMask(p);
  if (m > .002) {
    vec3 l = normalize(beamAt - p);
    vec3 e = beamColor * m * beamLit(p);
    sum += e * (albedo * (1. - metal) * max(dot(n, l), 0.) + f0 * spec(n, v, l, rough) * 3.);
  }
  if (p.z < 0.) {
    for (int i = 0; i < 4; i++) {
      vec3 d = lampAt[i] - p;
      float r2 = dot(d, d);
      if (r2 > 20.) continue;
      vec3 l = d * inversesqrt(r2);
      sum += hallTint * lampColor * lamps[i] * f0 * spec(n, v, l, rough) * 2. / (1. + r2) * (1. - smoothstep(12., 20., r2));
    }
  } else {
    vec3 d = vec3(0., 2.4, .75) - p;
    sum += vec3(1., .66, .38) * cabinGain * f0 * spec(n, v, normalize(d), rough) * 1.4 / (1. + dot(d, d));
  }
  return sum;
}
vec3 shade(vec3 p, vec3 g, vec3 n, vec3 albedo, float rough, float metal, float ao, vec3 light){
  rough = steady(n, rough);
  vec3 v = normalize(eye - p);
  vec3 f0 = mix(vec3(.04), albedo, metal);
  float nv = clamp(dot(n, v), 0., 1.);
  vec3 fres = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.);
  vec3 env = envAt(reflect(-v, n), rough);
  vec3 refl = mix(light, env / max(luma(env), .05) * luma(light) * .8 + env * .2 * (p.z > 0. ? cabinGain : .5 * dusk(p)), .6);
  float relief = clamp(1. + dot(n - g, normalize(vec3(0., 1., .3))) * 1.2, .6, 1.4);
  vec3 c = albedo * (1. - metal * .7) * light * relief * ao;
  c += refl * fres * ao * (1. - rough * .6);
  c += liveLight(p, n, v, albedo, f0, rough, metal);
  return applyFog(c, p);
}
`
