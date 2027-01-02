import {
  EquirectangularReflectionMapping,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type AnimationClip,
  type Group,
  type Texture,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { isPhone, lighter } from '../phone.ts'
import type { Cast } from '../sim/types.ts'
import { decodeField, readBakeInfo, type BakeInfo, type Field } from './field.ts'
import { moveClips } from './moves.ts'
import { CAST } from './people.ts'

export interface Surface {
  color: Texture
  normal: Texture
  arm: Texture
}

interface Pair {
  base: Texture
  hall: Texture
}

export interface Place {
  info: BakeInfo
  field: Field
  world: Group
  env: Texture
  light: Pair
  floorLight: Pair
  floor: Surface
  metal: Surface
  sky: Texture | null
}

export interface Model {
  scene: Group
  clips: AnimationClip[]
  dread: Texture | null
}

interface Assets {
  hall: Place
  lobby: Promise<Place>
  models: Map<Cast, Model>
}

type Track = <T>(work: Promise<T>) => Promise<T>

const loader = new TextureLoader()
const models = new GLTFLoader()

async function fetched(path: string): Promise<Response> {
  const response = await fetch(path)
  if (!response.ok) throw Error(`${path} answered ${response.status}`)
  return response
}

export async function loadAssets(
  anisotropy: number,
  progress: (share: number) => void,
  people = true,
): Promise<Assets> {
  const pick = isPhone() ? lighter : (path: string): string => path
  let asked = 0
  let done = 0
  const track: Track = (work) => {
    asked++
    return work.then((value) => {
      progress(++done / asked)
      return value
    })
  }
  const texture = (path: string, srgb: boolean, tiled = false, flip = true): Promise<Texture> =>
    loader.loadAsync(pick(path)).then((map) => {
      map.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
      map.flipY = flip
      map.anisotropy = anisotropy
      if (tiled) map.wrapS = map.wrapT = RepeatWrapping
      map.needsUpdate = true
      return map
    })
  const panorama = async (path: string): Promise<Texture> => {
    const map: Texture = path.endsWith('.hdr') ? await new HDRLoader().loadAsync(path) : await texture(path, true)
    map.mapping = EquirectangularReflectionMapping
    return map
  }

  const place = async (folder: string, follow: Track): Promise<Place> => {
    const at = (name: string): string => `${folder}/${name}`
    const surface = async (name: string): Promise<Surface> => {
      const [color, normal, arm] = await Promise.all([
        follow(texture(at(`${name}_diff.jpg`), true, true)),
        follow(texture(at(`${name}_nor.jpg`), false, true)),
        follow(texture(at(`${name}_arm.jpg`), false, true)),
      ])
      return { color, normal, arm }
    }
    const pair = async (name: string): Promise<Pair> => {
      const [base, hall] = await Promise.all([
        follow(texture(at(`${name}_base.webp`), false, false, false)),
        follow(texture(at(`${name}_hall.webp`), false, false, false)),
      ])
      return { base, hall }
    }
    const [info, bytes, gltf, env, light, floorLight, floor, metal] = await Promise.all([
      follow(fetched(at('bake.json')).then((r): Promise<unknown> => r.json())).then(readBakeInfo),
      follow(fetched(at('field.bin')).then((r) => r.arrayBuffer())),
      follow(models.loadAsync(pick(at('world.glb')))),
      follow(panorama(at('env.hdr'))),
      pair('light'),
      pair('floor'),
      surface('floor'),
      surface('metal'),
    ])
    env.generateMipmaps = true
    env.minFilter = LinearMipmapLinearFilter
    env.needsUpdate = true
    const sky = info.sky ? await follow(panorama(at(info.sky.file))) : null
    return {
      info,
      field: decodeField(new Uint8Array(bytes), info),
      world: gltf.scene,
      env,
      light,
      floorLight,
      floor,
      metal,
      sky,
    }
  }

  const model = async (cast: Cast): Promise<[Cast, Model]> => {
    const [gltf, dread] = await Promise.all([
      track(models.loadAsync(pick(`people/${cast}.glb`))),
      track(texture(`people/${cast}_dread.webp`, true, false, false)),
    ])
    return [cast, { scene: gltf.scene, clips: [...gltf.animations, ...moveClips(gltf.scene)], dread }]
  }

  const [hall, cast] = await Promise.all([place('bake', track), Promise.all(people ? CAST.map(model) : [])])
  const lobby = place('lobby', (work) => work)
  lobby.catch((error: unknown) => console.error('The lobby did not load', error))
  return { hall, lobby, models: new Map(cast) }
}
