import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  DataTexture,
  DoubleSide,
  Mesh,
  MeshStandardMaterial,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Texture,
} from 'three'
import { mix, smooth } from '../math.ts'
import type { Place, Surface } from './assets.ts'
import { createDecor, DECOR, kindOf, type Decor } from './decor.ts'
import { emptyCube, sampleField, type Vec3 } from './field.ts'
import { leafAt, type Leaf } from './rooms.ts'
import { partOf, type Part } from './levels.ts'
import { COMMON, createLight, slot, withLight, type Light } from './light.ts'
import { SHADING, VERTEX } from './shading.ts'

const BAKED = `
${COMMON}
${SHADING}
${DECOR}
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
uniform sampler2D colorMap, normalMap, armMap, lightBase, lightHall;
uniform vec3 wallTint, factor;
uniform vec2 factors;
uniform float damp, bakedOn, cutout, hinged;
void main(){
  vec3 g = normalize(vNormal) * (gl_FrontFacing ? 1. : -1.);
  vec4 base = texture2D(colorMap, vUv);
  if (base.a < cutout) discard;
  vec3 albedo = base.rgb * factor;
  vec3 arm = texture2D(armMap, vUv).rgb;
  vec3 t = texture2D(normalMap, vUv).xyz * 2. - 1.;
  vec3 n = perturb(g, vWorld, vUv, t, -1.);
  float rough = arm.g * factors.x, metal = arm.b * factors.y;
  if (vWorld.z < -.1) {
    albedo = decorate(albedo * wallTint, vWorld, rough);
    vec2 w = vec2(vWorld.z + vWorld.x, vWorld.y);
    float footprint = length(fwidth(w));
    float streak = fbm(vec2(w.x * 4., w.y * .35));
    float wet = smoothstep(.5, .72, streak) * damp * (1. - smoothstep(.3, .7, abs(g.y)));
    float run = smoothstep(.6, 1., noise(vec2(w.x * 18., w.y * 1.5 + time * 1.4))) * resolved(18., footprint);
    albedo *= 1. - wet * .4;
    rough = mix(rough, .22 + run * .08, wet);
    n = normalize(n + vec3(0., run * wet * .05, 0.));
  }
  bool back = hinged > .5 && !gl_FrontFacing;
  vec3 toLamp = lampAt[0] - vWorld;
  float facing = max(dot(n, normalize(toLamp)), 0.) * 5. / (1. + dot(toLamp, toLamp));
  vec3 hall = (back ? lampColor * (.09 + facing * .8) : decodeHall(texture2D(lightHall, vUv1).rgb)) * hallLight(vWorld);
  if (key > 0. && vWorld.z < 0.) hall *= mix(1., .45 + .55 * keyLit(vWorld + g * .03), key);
  vec3 light = (back ? vec3(.04) : decodeBase(texture2D(lightBase, vUv1).rgb)) * baseLight(vWorld) + hall;
  light = light * bakedOn + stormLight(vWorld) * (.4 + .6 * max(-g.z, 0.) + .3 * max(g.y, 0.));
  gl_FragColor = vec4(safe(shade(vWorld, g, n, albedo, rough, metal, arm.r, light)), 1.);
}`

const PROBED = `
${COMMON}
${SHADING}
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
uniform sampler2D colorMap, normalMap, armMap;
uniform vec3 cube[6];
uniform vec3 tint;
uniform vec2 tiling;
uniform vec3 finish;
uniform float desat, brushed;
void main(){
  vec3 g = normalize(vNormal);
  vec2 uv = vUv * tiling;
  if (brushed > 0.) uv = vec2(vUv1.x + vWorld.z, vUv1.y) * tiling;
  vec3 albedo = texture2D(colorMap, uv).rgb;
  albedo = mix(albedo, vec3(luma(albedo)), desat) * tint;
  vec3 arm = texture2D(armMap, uv).rgb;
  vec3 t = texture2D(normalMap, uv).xyz * 2. - 1.;
  t.xy *= finish.z;
  if (brushed > 0.) {
    float footprint = fwidth(vUv1.x);
    float grain = (noise(vec2(vUv1.x * 160., vUv1.y * 2.)) - .5) * resolved(160., footprint)
      + (noise(vec2(vUv1.x * 40., vUv1.y * 1.2)) - .5) * .5;
    float grime = fbm(vUv1 * 3.) * (1. - smoothstep(0., 1.2, vUv1.y));
    float sheen = .75 + .5 * smoothstep(.2, 2.2, vUv1.y);
    albedo = mix(albedo, vec3(.3, .26, .22), brushed) * sheen * (1. + grain * .1) * (1. - grime * .5);
    t.xy *= 1. - brushed;
    t.x += grain * .03;
    arm.g = mix(arm.g, .5 + grain * .1 + grime * .3, brushed);
    arm.r = mix(arm.r, 1., brushed);
  }
  vec3 n = perturb(g, vWorld, uv, normalize(t), 1.);
  gl_FragColor = vec4(safe(shade(vWorld, g, n, albedo, clamp(arm.g * finish.x, .2, 1.), finish.y, arm.r, cubeAt(cube, n))), 1.);
}`

const GLOW = `
${COMMON}
varying vec3 vWorld, vNormal;
varying vec2 vUv, vUv1;
uniform sampler2D colorMap;
uniform vec3 glowTint;
uniform float strength, isHall, windowed;
void main(){
  vec3 e = texture2D(colorMap, vUv).rgb * glowTint;
  vec3 c;
  if (isHall > .5) {
    float facing = clamp(dot(normalize(vNormal), normalize(eye - vWorld)), 0., 1.);
    c = e * .02 + e * strength * lampGain(vWorld.z) * hallTint * mix(1., .3 + 1.1 * facing * facing, gloom);
  } else if (windowed > .5 && vWorld.z < -14.) {
    vec2 w = vWorld.xy;
    float rain = smoothstep(.55, .9, noise(vec2(w.x * 14., w.y * 2.5 + time * 1.2)));
    c = e * baseTint * strength * (baseGain * (1. - gloom) + flash * mix(3., .8, gloom)) * (1. - rain * .12);
  } else {
    c = e * strength * (vWorld.z > 0. ? vec3(cabinGain) : baseTint * baseGain);
  }
  gl_FragColor = vec4(safe(applyFog(c, vWorld)), 1.);
}`

interface Look {
  tint?: Vec3
  tiling?: [number, number]
  rough?: number
  metal?: number
  bump?: number
  desat?: number
  brushed?: number
}

interface Probed {
  material: ShaderMaterial
  at: Vec3
  gain: number
}

export type Probe = (at: Vec3, out: Vector3[], gain?: number) => void

export interface Finish {
  light: Light
  wallTint: Color
  damp: { value: number }
  decor: Decor
  probe: Probe
  use(place: Place): void
}

interface Pieces {
  cabin: Group
  plates: Group
  outside: Group
  left: Group
  right: Group
}

export interface Surfaces {
  home: Finish
  bakedOn: { value: number }
  probesOn: { value: number }
  finish(place: Place): Finish
  dress(place: Place, finish: Finish, parts: readonly Kept[]): Pieces
  surface(place: Place, name: string): Surface
  probed(surface: Surface | null, at: Vec3, look?: Look): Probed
  update(): void
}

type Kept = Exclude<Part, 'shell'> | Leaf

interface Cut {
  source: MeshStandardMaterial
  part: Kept
  geometry: BufferGeometry
}

export function plain(r: number, g: number, b: number): Texture {
  const map = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat)
  map.needsUpdate = true
  return map
}

export function cubeSlots(): Vector3[] {
  return Array.from({ length: 6 }, () => new Vector3())
}

function cut(geometry: BufferGeometry, source: MeshStandardMaterial, hinged: boolean): Cut[] {
  const index = geometry.getIndex()
  if (!index) return [{ source, part: 'outside', geometry }]
  const at = geometry.getAttribute('position')
  const lists: Record<Part | Leaf, number[]> = { cabin: [], plates: [], outside: [], shell: [], left: [], right: [] }
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i)
    const b = index.getX(i + 1)
    const c = index.getX(i + 2)
    const near = Math.min(at.getZ(a), at.getZ(b), at.getZ(c))
    const far = Math.max(at.getZ(a), at.getZ(b), at.getZ(c))
    const low = Math.min(at.getY(a), at.getY(b), at.getY(c))
    const high = Math.max(at.getY(a), at.getY(b), at.getY(c))
    const leaf = hinged ? leafAt([a, b, c].map((n) => ({ x: at.getX(n), y: at.getY(n), z: at.getZ(n) }))) : null
    lists[leaf ?? partOf(near, far, low, high)].push(a, b, c)
  }
  const parts: Kept[] = ['cabin', 'plates', 'outside', 'left', 'right']
  const used = parts.filter((part) => lists[part].length)
  if (used.length === 1 && !lists.shell.length) return [{ source, part: used[0], geometry }]
  return used.map((part) => {
    const piece = new BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes)) piece.setAttribute(name, attribute)
    const indices = at.count <= 65535 ? new Uint16Array(lists[part]) : new Uint32Array(lists[part])
    piece.setIndex(new BufferAttribute(indices, 1))
    return { source, part, geometry: piece }
  })
}

export function createSurfaces(first: Place, light: Light, anisotropy: number): Surfaces {
  const bakedOn = { value: 1 }
  const probesOn = { value: 1 }
  const flat: Surface = { color: plain(255, 255, 255), normal: plain(128, 128, 255), arm: plain(255, 255, 255) }
  const items: { item: Probed; cube: Vector3[] }[] = []
  const base = emptyCube()
  const hall = emptyCube()
  const cuts = new Map<Place, Cut[]>()

  const cutsOf = (place: Place): Cut[] => {
    const known = cuts.get(place)
    if (known) return known
    const found: Cut[] = []
    place.world.traverse((node) => {
      if (!(node instanceof Mesh)) return
      const source: unknown = node.material
      if (!(source instanceof MeshStandardMaterial)) return
      for (const map of [source.map, source.normalMap, source.roughnessMap]) if (map) map.anisotropy = anisotropy
      const hinged = place.sky === null && (source.name === 'wood' || source.name === 'steel')
      found.push(...cut((node as Mesh).geometry, source, hinged))
    })
    cuts.set(place, found)
    return found
  }

  const finish = (start: Place, own: Light): Finish => {
    let here = start
    const use = (place: Place): void => {
      here = place
      own.use(place.info, place.env)
      const [x, , z] = place.info.lamps[0] ?? [0, 2.7, -2]
      sampleField(place.field.grid, place.field.hall, [x, 1.5, z], hall)
      const peak = Math.max(hall[6], hall[7], hall[8], 1e-4)
      own.lampColor.value.setRGB(hall[6] / peak, hall[7] / peak, hall[8] / peak)
    }
    use(start)
    const probe: Probe = (at, out, gain = 1) => {
      const { field, info } = here
      sampleField(field.grid, field.base, at, base)
      sampleField(field.grid, field.hall, at, hall)
      const gains = own.lamps.value
      let sum = 0
      let total = 0
      own.lampAt.value.forEach((lamp, i) => {
        const d = (at[2] - lamp.z) / 1.7
        const w = Math.exp(-d * d) + 1e-4
        sum += w * gains.getComponent(i)
        total += w
      })
      const inside = smooth(-0.08, 0.08, at[2])
      const door = own.door.value
      const b = own.baseGain.value * mix(1, mix(0.55, 1, door), smooth(-4, -0.1, at[2])) * (1 - inside)
      const cabin = own.cabinGain.value * inside
      const h = (sum / total) * mix(1, door * door * Math.exp(-Math.max(at[2], 0) * 0.6), inside)
      const tint = own.hallTint.value
      const cool = own.baseTint.value
      const storm = own.flash.value * Math.exp(-Math.max(at[2] - info.exit, 0) * 0.16) * mix(1, door, inside)
      const k = gain * probesOn.value
      for (let i = 0; i < 6; i++) {
        const s = storm * (i === 5 ? 1 : 0.4)
        const j = i * 3
        out[i].set(
          (base[j] * (b * cool.r + cabin) + hall[j] * h * tint.r) * k + s * 0.55,
          (base[j + 1] * (b * cool.g + cabin) + hall[j + 1] * h * tint.g) * k + s * 0.7,
          (base[j + 2] * (b * cool.b + cabin) + hall[j + 2] * h * tint.b) * k + s,
        )
      }
    }
    return { light: own, wallTint: new Color(1, 1, 1), damp: { value: 0.6 }, decor: createDecor(), probe, use }
  }

  const material = (place: Place, source: MeshStandardMaterial, on: Finish, twoSided = false): ShaderMaterial => {
    if (source.name.startsWith('lamp_'))
      return new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: GLOW,
        side: source.side,
        uniforms: withLight(on.light, {
          colorMap: slot(source.emissiveMap ?? source.map ?? flat.color),
          glowTint: { value: source.emissiveMap ? source.emissive : new Color(1, 1, 1) },
          strength: { value: source.emissiveIntensity },
          isHall: { value: source.name === 'lamp_hall' ? 1 : 0 },
          windowed: { value: place.info.sky ? 0 : 1 },
        }),
      })
    const arm = source.roughnessMap ?? source.metalnessMap
    return new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: BAKED,
      side: twoSided || source.alphaTest > 0 ? DoubleSide : source.side,
      uniforms: withLight(on.light, {
        colorMap: slot(source.map ?? flat.color),
        normalMap: slot(source.normalMap ?? flat.normal),
        armMap: slot(arm ?? flat.arm),
        factor: { value: source.color },
        factors: { value: new Vector2(source.roughness, source.metalness) },
        cutout: { value: source.alphaTest || (source.transparent ? 0.5 : -1) },
        lightBase: slot(place.light.base),
        lightHall: slot(place.light.hall),
        wallTint: { value: on.wallTint },
        damp: on.damp,
        bakedOn,
        hinged: { value: twoSided ? 1 : 0 },
        kind: { value: place.sky ? 0 : kindOf(source.name) },
        ...on.decor.uniforms,
      }),
    })
  }

  const home = finish(first, light)
  return {
    home,
    bakedOn,
    probesOn,
    finish: (place) => finish(place, createLight(light)),
    dress(place, on, parts) {
      const pieces: Pieces = {
        cabin: new Group(),
        plates: new Group(),
        outside: new Group(),
        left: new Group(),
        right: new Group(),
      }
      for (const { source, part, geometry } of cutsOf(place)) {
        if (!parts.includes(part)) continue
        const mesh = new Mesh(geometry, material(place, source, on, part === 'left' || part === 'right'))
        mesh.updateMatrix()
        mesh.matrixAutoUpdate = false
        pieces[part].add(mesh)
      }
      return pieces
    },
    surface(place, name) {
      const source = cutsOf(place).find((piece) => piece.source.name === name)?.source
      if (!source?.map || !source.normalMap || !source.roughnessMap) return flat
      return { color: source.map, normal: source.normalMap, arm: source.roughnessMap }
    },
    probed(surface, at, look = {}) {
      const maps = surface ?? flat
      const cube = cubeSlots()
      const material = new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: PROBED,
        uniforms: withLight(light, {
          colorMap: slot(maps.color),
          normalMap: slot(maps.normal),
          armMap: slot(maps.arm),
          cube: { value: cube },
          tint: { value: new Color(...(look.tint ?? [1, 1, 1])) },
          tiling: { value: new Vector2(...(look.tiling ?? [1, 1])) },
          finish: { value: new Vector3(look.rough ?? 0.6, look.metal ?? 0, look.bump ?? 1) },
          desat: { value: look.desat ?? 0 },
          brushed: { value: look.brushed ?? 0 },
        }),
      })
      const item = { material, at, gain: 1 }
      items.push({ item, cube })
      return item
    },
    update() {
      for (const { item, cube } of items) home.probe(item.at, cube, item.gain)
    },
  }
}
