import {
  EquirectangularReflectionMapping,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  type AnimationClip,
  type Group,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { isPhone, lighter } from '../phone.ts'
import { PEOPLE } from '../sim/route.ts'
import type { Cast } from '../sim/types.ts'
import { decodeField, readBakeInfo, type BakeInfo, type Field } from './field.ts'
import { moveClips } from './moves.ts'
import { CAST } from './people.ts'
import { walkClips } from './walks.ts'
import { BITMAP_OPTIONS, turnsPictures } from './warm.ts'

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
  models: Map<Cast, Model>
  loadCast(onModel: (cast: Cast) => void): Promise<void>
  loadLobby(): Promise<Place>
}

type Track = <T>(work: Promise<T>) => Promise<T>

const BAKE_FILES = 14
const loader = new TextureLoader()
const models = new GLTFLoader()

async function fetched(path: string): Promise<Response> {
  const response = await fetch(path)
  if (!response.ok) throw Error(`${path} answered ${response.status}`)
  return response
}

async function decodeTexture(url: string, flip: boolean): Promise<Texture> {
  if (!(await turnsPictures())) {
    const map = await loader.loadAsync(url)
    map.flipY = flip
    return map
  }
  const blob = await (await fetched(url)).blob()
  try {
    const bitmap = await createImageBitmap(blob, {
      ...BITMAP_OPTIONS,
      imageOrientation: flip ? 'flipY' : 'none',
    })
    const map = new Texture(bitmap)
    map.flipY = false
    return map
  } catch {
    const map = await loader.loadAsync(url)
    map.flipY = flip
    return map
  }
}

export async function loadAssets(
  anisotropy: number,
  progress: (share: number) => void,
  people = true,
): Promise<Assets> {
  const pick = isPhone() ? lighter : (path: string): string => path
  let total = BAKE_FILES + (people ? CAST.length * 2 : 0)
  let done = 0
  const track: Track = (work) =>
    work.then((value) => {
      progress(Math.min(1, ++done / total))
      return value
    })
  const texture = async (path: string, srgb: boolean, tiled = false, flip = true): Promise<Texture> => {
    const map = await decodeTexture(pick(path), flip)
    map.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
    map.anisotropy = anisotropy
    if (tiled) map.wrapS = map.wrapT = RepeatWrapping
    map.needsUpdate = true
    return map
  }
  const panorama = async (path: string): Promise<Texture> => {
    const map: Texture = path.endsWith('.hdr') ? await new HDRLoader().loadAsync(path) : await texture(path, true)
    map.mapping = EquirectangularReflectionMapping
    return map
  }

  const place = async (folder: string, follow: Track, sharedMetal?: Surface): Promise<Place> => {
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
      sharedMetal ? Promise.resolve(sharedMetal) : surface('metal'),
    ])
    env.generateMipmaps = true
    env.minFilter = LinearMipmapLinearFilter
    env.needsUpdate = true
    if (info.sky && follow === track) total++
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
    const { scene, animations } = gltf
    const walks = walkClips(cast, scene, animations)
    const kept = animations.filter(({ name }) => !walks.some((walk) => walk.name === name))
    return [cast, { scene, clips: [...walks, ...kept, ...moveClips(scene)], dread }]
  }

  const [hall, stalker] = await Promise.all([place('bake', track), people ? model('stalker') : Promise.resolve(null)])
  const loaded = new Map<Cast, Model>()
  if (stalker) loaded.set(stalker[0], stalker[1])

  const loadCast = (onModel: (cast: Cast) => void): Promise<void> => {
    if (!people) return Promise.resolve()
    return Promise.all(
      PEOPLE.map((who) =>
        model(who).then(([, item]) => {
          loaded.set(who, item)
          onModel(who)
        }),
      ),
    ).then(() => undefined)
  }

  let lobbyWork: Promise<Place> | null = null
  const loadLobby = (): Promise<Place> => {
    if (!lobbyWork) {
      lobbyWork = place('lobby', (work) => work, hall.metal)
      lobbyWork.catch((error: unknown) => console.error('The lobby did not load', error))
    }
    return lobbyWork
  }

  return { hall, models: loaded, loadCast, loadLobby }
}
