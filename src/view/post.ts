export const SCREEN = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`

export const DOWN = `
varying vec2 vUv; uniform sampler2D source; uniform vec2 texel; uniform float threshold, karis;
vec3 tap(vec2 o){ return clamp(texture2D(source, vUv + o * texel).rgb, 0., 16.); }
float weight(vec3 c){ return mix(1., 1. / (1. + dot(c, vec3(.2126, .7152, .0722))), karis); }
void main(){
  vec3 a = tap(vec2(-2, 2)), b = tap(vec2(0, 2)), c = tap(vec2(2, 2));
  vec3 d = tap(vec2(-2, 0)), e = tap(vec2(0)), f = tap(vec2(2, 0));
  vec3 g = tap(vec2(-2, -2)), h = tap(vec2(0, -2)), i = tap(vec2(2, -2));
  vec3 j = tap(vec2(-1, 1)), k = tap(vec2(1, 1)), l = tap(vec2(-1, -1)), m = tap(vec2(1, -1));
  vec3 g0 = (j + k + l + m) * .25, g1 = (a + b + d + e) * .25, g2 = (b + c + e + f) * .25;
  vec3 g3 = (d + e + g + h) * .25, g4 = (e + f + h + i) * .25;
  float w0 = .5 * weight(g0), w1 = .125 * weight(g1), w2 = .125 * weight(g2), w3 = .125 * weight(g3), w4 = .125 * weight(g4);
  vec3 o = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
  if (threshold > 0.) {
    float l = max(o.r, max(o.g, o.b));
    float knee = threshold * .6;
    float soft = clamp(l - threshold + knee, 0., 2. * knee);
    soft = soft * soft / (4. * knee + 1e-4);
    o *= max(soft, l - threshold) / max(l, 1e-4);
  }
  gl_FragColor = vec4(o, 1.);
}`

export const UP = `
varying vec2 vUv; uniform sampler2D source, under; uniform vec2 texel; uniform float spread;
vec3 tap(vec2 o){ return texture2D(source, vUv + o * texel).rgb; }
void main(){
  vec3 c = tap(vec2(0)) * 4.;
  c += (tap(vec2(1, 0)) + tap(vec2(-1, 0)) + tap(vec2(0, 1)) + tap(vec2(0, -1))) * 2.;
  c += tap(vec2(1, 1)) + tap(vec2(-1, 1)) + tap(vec2(1, -1)) + tap(vec2(-1, -1));
  gl_FragColor = vec4(mix(texture2D(under, vUv).rgb, c / 16., spread), 1.);
}`

export const SHAFTS = `
varying vec2 vUv; uniform sampler2D source, depth; uniform vec2 texel, origin, clip; uniform float reach, beyond;
void main(){
  vec2 step = (origin - vUv) * reach / 24.;
  vec2 q = vUv + step * .5;
  vec3 sum = vec3(0.);
  float w = 1., total = 0.;
  for (int i = 0; i < 24; i++) {
    float z = texture2D(depth, q).x;
    float d = clip.x * clip.y / mix(clip.y, clip.x, z);
    sum += min(texture2D(source, q).rgb, vec3(2.)) * smoothstep(beyond, beyond + 3., d) * w;
    total += w;
    w *= .95;
    q += step;
  }
  gl_FragColor = vec4(sum / total, 1.);
}`

export const CONTACT = `
varying vec2 vUv; uniform sampler2D depth; uniform vec2 texel, clip, cone;
float far(vec2 uv){ float z = texture2D(depth, uv).x; return clip.x * clip.y / mix(clip.y, clip.x, z); }
vec3 at(vec2 uv){ vec2 q = (floor(uv / texel + .25) + .5) * texel; float d = far(q); return vec3((q * 2. - 1.) * cone * d, -d); }
void main(){
  vec3 p = at(vUv);
  if (-p.z > 12.) { gl_FragColor = vec4(1., -p.z, 0., 1.); return; }
  vec3 r = at(vUv + vec2(texel.x, 0.)) - p, l = p - at(vUv - vec2(texel.x, 0.));
  vec3 u = at(vUv + vec2(0., texel.y)) - p, d = p - at(vUv - vec2(0., texel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float wide = .32 / (-p.z * cone.y * 2.);
  float shut = 0.;
  for (int i = 0; i < 14; i++) {
    float f = (float(i) + .5) / 14.;
    float a = turn + float(i) * 2.39996;
    vec2 o = vec2(cos(a) * cone.y / cone.x, sin(a)) * min(wide, .2) * f;
    vec3 v = at(vUv + o) - p;
    float reach = dot(v, v);
    shut += max(0., dot(v, n) - .012 + p.z * .0012) / (reach + .004) * max(0., 1. - reach / .1024);
  }
  gl_FragColor = vec4(clamp(1. - shut * .145 * (1. - smoothstep(9., 12., -p.z)), 0., 1.), -p.z, 0., 1.);
}`

const BLUR_TAPS = Array.from({ length: 12 }, (_, i) => {
  const f = i + 0.5
  const r = Math.sqrt(f / 12)
  const a = f * 2.4
  return `tapBlur(q, vec2(${(Math.cos(a) * r).toFixed(6)}, ${(Math.sin(a) * r).toFixed(6)}) * s, shock, f0, f1, sum, total);`
}).join('\n    ')

export const GRADE = `
varying vec2 vUv;
uniform sampler2D frame, depth, glow, shafts, contact;
uniform float grounded;
uniform vec2 pixel, clip, centre;
uniform float exposure, focus, dread, fade, hurt, dawn, time, bloom, pull, rays;

vec3 aces(vec3 c){
  c *= exposure / .6;
  c = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * c;
  c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
  return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.);
}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float dist(vec2 uv){ float z = texture2D(depth, uv).x; return clip.x * clip.y / mix(clip.y, clip.x, z); }
float circle(float d){ return smoothstep(focus * 2.2, focus * 6., d) * 1.4; }
void tapBlur(vec2 q, vec2 o, float shock, float f0, float f1, inout vec3 sum, inout float total){
  float w = shock > 0. ? 1. : smoothstep(f0, f1, dist(q + o));
  sum += texture2D(frame, q + o).rgb * w;
  total += w;
}

float nestled(vec2 uv, float d){
  float sum = 0., total = 0.;
  for (int x = -1; x <= 2; x++) for (int y = -1; y <= 2; y++) {
    vec2 s = texture2D(contact, uv + (vec2(x, y) - .5) * pixel * 2.).rg;
    float w = max(1e-3, 1. - abs(s.y - d) / (.04 + d * .03));
    sum += s.x * w; total += w;
  }
  return sum / total;
}

void main(){
  vec2 q = vUv;
  float shock = max(dread - .6, 0.);
  if (shock > 0.) q.x += shock * .01 * sin(q.y * 40. + time * 30.) * step(.8, hash(vec2(floor(q.y * 30.), floor(time * 12.))));
  vec3 c = texture2D(frame, q).rgb;
  float d = dist(q);
  float blur = circle(d) + shock * 3. * smoothstep(.7, 1.6, d);
  if (blur > .05) {
    vec2 s = blur * pixel * (1. / pixel.y) / 1080.;
    float f0 = focus * 1.5, f1 = focus * 2.5;
    vec3 sum = c; float total = 1.;
    ${BLUR_TAPS}
    c = sum / total;
  }
  float held = grounded * (1. - smoothstep(6.5, 9.5, d) * (1. - dawn)) * mix(.4, 1., smoothstep(1.2, 2.6, d));
  float bright = dot(c, vec3(.3, .6, .1));
  if (held > .01 && bright > .001 && bright < 1.4) c *= mix(1., mix(nestled(q, d), 1., smoothstep(.5, 1.4, bright)), held);
  c += texture2D(glow, q).rgb * bloom;
  if (rays > .001) c += texture2D(shafts, q).rgb * rays;
  c = aces(c);
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(l), c, .86 - dread * .25 + dawn * .15);
  c *= mix(mix(vec3(.96, 1., 1.03), vec3(.9, .99, 1.1), dawn), vec3(1.06, 1., .93), clamp(smoothstep(.03, .5, l) + dawn * .4, 0., 1.));
  c = mix(c, c * c * (3. - 2. * c), .45 - dawn * .1);
  c = max(c - .0012 * (1. - dawn), 0.);
  c = mix(c, vec3(l * 1.25, l * .5, l * .42), hurt * .3);
  vec2 p = (vUv - centre) * vec2(pixel.y / pixel.x, 1.) * .75;
  float r = length(p);
  float edge = smoothstep(.28, 1.05 - dread * .15, r);
  c *= 1. - edge * min(.92, pull + dread * .2);
  c += vec3(.006, 0., 0.) * edge * hurt;
  c = pow(max(c * fade, 0.), vec3(1. / 2.2));
  gl_FragColor = vec4(c, 1.);
}`

export const FINISH = `
varying vec2 vUv; uniform sampler2D source; uniform vec2 texel; uniform float time, grain, split;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec3 c = texture2D(source, vUv).rgb;
  if (split > .001) {
    vec2 o = (vUv - .5) * split;
    c = vec3(texture2D(source, vUv + o).r, c.g, texture2D(source, vUv - o).b);
  }
  vec2 cell = floor(gl_FragCoord.xy / max(1., 1. / (texel.y * 1080.)));
  float n = hash(cell + fract(floor(time * 24.) * .618) * 517.) - .5;
  float l = dot(c, vec3(.3, .6, .1));
  c += n * grain * smoothstep(0., .08, l) * (1. - l * .6);
  gl_FragColor = vec4(c, 1.);
}`
