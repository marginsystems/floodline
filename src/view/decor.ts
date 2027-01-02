import { Color, Vector4, type IUniform } from 'three'
import type { Vec3 } from './field.ts'

interface Style {
  paper: Vec3
  ink: Vec3
  motif: number
  dado: Vec3
  door: Vec3
  torn: number
}

const PLASTER: Style = {
  paper: [1, 1, 1],
  ink: [1, 1, 1],
  motif: 0,
  dado: [1, 1, 1],
  door: [1, 1, 1],
  torn: 1,
}

const STYLES: readonly Style[] = [
  { paper: [0.62, 0.74, 0.54], ink: [0.34, 0.43, 0.31], motif: 1, dado: [1.5, 1, 0.62], door: [1, 1, 1], torn: 0.3 },
  { paper: [0.5, 0.66, 0.9], ink: [0.84, 0.9, 1], motif: 2, dado: [1, 0.95, 1.5], door: [0.62, 0.7, 0.72], torn: 0.36 },
  {
    paper: [0.98, 0.72, 0.4],
    ink: [0.5, 0.31, 0.17],
    motif: 3,
    dado: [1.7, 0.85, 0.5],
    door: [0.5, 0.42, 0.4],
    torn: 0.4,
  },
  PLASTER,
  {
    paper: [0.82, 0.46, 0.4],
    ink: [0.38, 0.17, 0.15],
    motif: 3,
    dado: [0.9, 0.8, 0.8],
    door: [0.9, 0.9, 1],
    torn: 0.44,
  },
  {
    paper: [0.34, 0.58, 0.52],
    ink: [0.66, 0.78, 0.62],
    motif: 2,
    dado: [0.7, 1, 0.9],
    door: [1.1, 0.86, 0.7],
    torn: 0.48,
  },
  {
    paper: [0.66, 0.54, 0.74],
    ink: [0.34, 0.26, 0.42],
    motif: 1,
    dado: [1.3, 0.9, 1.3],
    door: [0.6, 0.55, 0.62],
    torn: 0.5,
  },
]

const SMEARS: Readonly<Record<number, Vec3>> = {
  5: [-1, -1.9, 1.7],
  9: [-1, -2.2, 1.4],
}

export interface Decor {
  uniforms: Record<string, IUniform>
  settle(index: number, stops: number): void
  strip(): void
}

export function styleFor(index: number, stops: number): Style {
  return index >= stops - 1 ? PLASTER : STYLES[index % STYLES.length]
}

export function smearFor(index: number): Vec3 | null {
  return SMEARS[index] ?? null
}

export function createDecor(): Decor {
  const paperTint = { value: new Color() }
  const inkTint = { value: new Color() }
  const dadoTint = { value: new Color() }
  const doorTint = { value: new Color() }
  const paper = { value: new Vector4() }
  const smear = { value: new Vector4() }
  const use = (style: Style, seed: number): void => {
    paperTint.value.setRGB(...style.paper)
    inkTint.value.setRGB(...style.ink)
    dadoTint.value.setRGB(...style.dado)
    doorTint.value.setRGB(...style.door)
    paper.value.set(style.motif, style.torn, seed, 0)
  }
  const strip = (): void => {
    use(PLASTER, 0)
    smear.value.set(0, 0, 1, 0)
  }
  strip()
  return {
    uniforms: { paperTint, inkTint, dadoTint, doorTint, paper, smear },
    settle(index, stops) {
      use(styleFor(index, stops), index * 5.3)
      const trail = smearFor(index)
      if (trail) smear.value.set(...trail, 1)
      else smear.value.set(0, 0, 1, 0)
    },
    strip,
  }
}

const KINDS: Readonly<Record<string, number>> = { wall_upper: 1, wall_lower: 2, wood: 3 }

export function kindOf(material: string): number {
  return KINDS[material] ?? 0
}

export const DECOR = `
uniform float kind;
uniform vec3 paperTint, inkTint, dadoTint, doorTint;
uniform vec4 paper, smear;

float lineAt(float x, float width, float soft){ return 1. - smoothstep(width - soft, width + soft, abs(x)); }

float motifAt(vec2 p){
  float soft = max(length(fwidth(p)) * .7, .002);
  if (paper.x < 1.5) {
    float u = (fract(p.x / .24) - .5) * .24;
    return max(lineAt(u, .05, soft), max(lineAt(u - .078, .006, soft), lineAt(u + .078, .006, soft)));
  }
  vec2 cell = paper.x < 2.5 ? vec2(.26, .3) : vec2(.3, .44);
  vec2 q = (fract(p / cell) - .5) * cell;
  vec2 r = (fract(p / cell + .5) - .5) * cell;
  vec2 near = length(q / cell) < length(r / cell) ? q : r;
  if (paper.x < 2.5) {
    vec2 d = abs(near) / cell;
    float trellis = lineAt((d.x + d.y - .5) * .2, .006, soft);
    float bud = 1. - smoothstep(.02 - soft, .02 + soft, length(near));
    return max(trellis, bud);
  }
  vec2 m = near / cell;
  float turn = atan(m.x, m.y), reach = length(m), blur = soft / cell.x;
  float crown = .26 * (.56 + .26 * cos(turn * 4.) + .2 * cos(turn * 8.) + .1 * cos(turn * 2.));
  float bloom = 1. - smoothstep(crown - blur, crown + blur, reach);
  bloom *= 1. - lineAt(reach - .085, .014, blur);
  float edge = abs(m.x) + abs(m.y) - .5;
  float band = lineAt(edge + .025 * cos(m.y * 37.), .022, blur) + lineAt(edge + .075, .006, blur);
  return max(bloom, min(band, 1.));
}

float smearAt(vec3 p){
  if (smear.w < .5 || p.x * smear.x < 1.2) return 0.;
  float along = (smear.y - p.z) / smear.z;
  if (along < 0. || along > 1. || p.y < .3 || p.y > 1.6) return 0.;
  float line = 1.27 - along * .12 + .02 * sin(along * 9.) + .012 * noise(vec2(p.z * 5., 1.));
  float across = (p.y - line) / .042;
  float finger = floor(across + 2.);
  float own = hash12(vec2(finger, 3.));
  float waver = (noise(vec2(p.z * 6., finger * 7.)) - .5) * .5;
  float width = (.2 + .22 * own) * (1. - along * .55);
  float streak = step(0., finger) * step(finger, 3.) * lineAt(fract(across) - .5 - waver * .5, width, .1);
  float start = own * .16;
  float press = smoothstep(start, start + .04, along) * (1. - smoothstep(.4, .7 + .3 * own, along));
  float dry = smoothstep(.25, .6, noise(vec2(p.z * 9., p.y * 90.)) + .6 - along * .6);
  float row = floor(p.z * 17.), drop = hash12(vec2(row, 9.));
  float below = line - .05 - p.y;
  float fall = drop * .24 * (1. - along);
  float drip = step(.45, drop) * step(0., below) * step(along, .55) * (1. - smoothstep(fall * .9, fall, below))
    * lineAt((fract(p.z * 17.) - .3 - .4 * hash12(vec2(row, 5.))) / 17., .0035 + .002 * smoothstep(fall * .6, fall, below), .0015);
  return max(streak * press * dry, drip * .9);
}

vec3 decorate(vec3 albedo, vec3 p, inout float rough){
  if (kind < .5) return albedo;
  if (kind < 1.5) {
    if (paper.x > .5) {
      vec2 at = vec2(p.z + p.x, p.y);
      float print = motifAt(at) * (.5 + .45 * noise(at * 9.));
      float wear = fbm(at * 1.7 + paper.z) + .07 * (fbm(at * 15.) - .5) + .16 * smoothstep(2.2, 2.9, p.y) + .1 * (1. - smoothstep(1.05, 1.35, p.y));
      float torn = smoothstep(.0, .012, wear - (1. - paper.y * .78));
      float lip = smoothstep(-.03, -.004, wear - (1. - paper.y * .78)) * (1. - torn);
      float faded = mix(.86, 1.08, fbm(at * vec2(.9, .4) + paper.z * 1.7));
      float joint = 1. - .22 * lineAt(fract(at.x / .53) * .53 - .004, .003, max(fwidth(at.x), .001));
      float soot = .62 + .38 * smoothstep(.1, .75, fbm(at * vec2(2.6, .55) + paper.z));
      soot *= mix(.72, 1., 1. - smoothstep(2.1, 2.75, p.y)) * mix(.8, 1., smoothstep(1.02, 1.3, p.y));
      vec3 sheet = mix(paperTint, inkTint, print) * faded * joint * soot;
      albedo *= mix(mix(sheet, vec3(1.35, 1.28, 1.15), lip * .45), vec3(.82, .8, .78), torn);
    }
  } else if (kind < 2.5) albedo *= dadoTint;
  else albedo *= doorTint;
  float blood = kind < 1.5 ? smearAt(p) : 0.;
  rough = mix(rough, .28, blood * .8);
  return mix(albedo, vec3(.075, .006, .005), blood * .94);
}
`
