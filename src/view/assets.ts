import {
  EquirectangularReflectionMapping,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type DataTexture,
  type Group,
  type Texture,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import cast from '../generated/cast.json'
import { PEOPLE } from '../sim/route.ts'
import type { Cast } from '../sim/types.ts'
import { decodeField, readBakeInfo, type BakeInfo, type Field } from './field.ts'

export interface Surface {
  color: Texture
  normal: Texture
  arm: Texture
}

export interface Sprite {
  color: Texture
  shape: Texture
  aspect: number
  scale: number[]
  head: number[][]
}

export interface Assets {
  info: BakeInfo
  field: Field
  world: Group
  env: DataTexture
  light: { base: Texture; hall: Texture }
  floorLight: { base: Texture; hall: Texture }
  floor: Surface
  metal: Surface
  cast: Map<Cast, Sprite>
}

const loader = new TextureLoader()

async function fetched(path: string): Promise<Response> {
  const response = await fetch(path)
  if (!response.ok) throw Error(`${path} answered ${response.status}`)
  return response
}

export async function loadAssets(anisotropy: number, progress: (share: number) => void): Promise<Assets> {
  let asked = 0
  let done = 0
  const track = <T>(work: Promise<T>): Promise<T> => {
    asked++
    return work.then((value) => {
      progress(++done / asked)
      return value
    })
  }
  const texture = (path: string, srgb: boolean, tiled = false, flip = true): Promise<Texture> =>
    track(
      loader.loadAsync(path).then((map) => {
        map.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
        map.flipY = flip
        map.anisotropy = anisotropy
        if (tiled) map.wrapS = map.wrapT = RepeatWrapping
        map.needsUpdate = true
        return map
      }),
    )
  const surface = async (name: string): Promise<Surface> => {
    const [color, normal, arm] = await Promise.all([
      texture(`bake/${name}_diff.jpg`, true, true),
      texture(`bake/${name}_nor.jpg`, false, true),
      texture(`bake/${name}_arm.jpg`, false, true),
    ])
    return { color, normal, arm }
  }
  const pair = async (name: string): Promise<{ base: Texture; hall: Texture }> => {
    const [base, hall] = await Promise.all([
      texture(`bake/${name}_base.webp`, false, false, false),
      texture(`bake/${name}_hall.webp`, false, false, false),
    ])
    return { base, hall }
  }
  const names: Cast[] = [...PEOPLE, 'stalker']
  const sprites = Promise.all(
    names.map(async (name): Promise<[Cast, Sprite]> => {
      const [color, shape] = await Promise.all([
        texture(`cast/${name}.png`, true),
        texture(`cast/${name}_shape.png`, false),
      ])
      return [name, { color, shape, ...cast[name] }]
    }),
  )
  const [info, bytes, gltf, env, light, floorLight, floor, metal, people] = await Promise.all([
    track(fetched('bake/bake.json').then((r): Promise<unknown> => r.json())).then(readBakeInfo),
    track(fetched('bake/field.bin').then((r) => r.arrayBuffer())),
    track(new GLTFLoader().loadAsync('bake/world.glb')),
    track(new HDRLoader().loadAsync('bake/env.hdr')),
    pair('light'),
    pair('floor'),
    surface('floor'),
    surface('metal'),
    sprites,
  ])
  env.mapping = EquirectangularReflectionMapping
  return {
    info,
    field: decodeField(new Uint8Array(bytes), info),
    world: gltf.scene,
    env,
    light,
    floorLight,
    floor,
    metal,
    cast: new Map(people),
  }
}
