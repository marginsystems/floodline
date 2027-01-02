import { Mesh, Points, ShaderMaterial, Texture, type Material, type Object3D } from 'three'

type Drawn = Mesh | Points

export interface Oven {
  compile(root: Object3D): Promise<void>
  upload(map: Texture): void
  touch(object: Drawn): void
  sky(map: Texture): void
}

export type Turn = () => Promise<void>

const SIZE = { width: 1, height: 2 }
export const BITMAP_OPTIONS: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }

export function drawnIn(roots: readonly Object3D[]): Drawn[] {
  const found: Drawn[] = []
  for (const root of roots)
    root.traverse((node) => {
      if (node instanceof Mesh || node instanceof Points) found.push(node)
    })
  return found
}

export function picturesOf(material: Material): Texture[] {
  const values: unknown[] =
    material instanceof ShaderMaterial
      ? Object.values(material.uniforms).map((uniform): unknown => uniform.value)
      : Object.values(material)
  return values.filter((value) => value instanceof Texture)
}

export function picturesIn(roots: readonly Object3D[]): Set<Texture> {
  const materials = drawnIn(roots).flatMap((node) => node.material)
  return new Set(materials.flatMap(picturesOf).filter((map) => !map.isRenderTargetTexture && map.version > 0))
}

const blobOf = (canvas: HTMLCanvasElement): Promise<Blob | null> =>
  new Promise((done) => canvas.toBlob((blob) => done(blob)))

async function probeTurns(): Promise<boolean> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return false
  const canvas = Object.assign(document.createElement('canvas'), SIZE)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return false
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 1, 1)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 1, 1, 1)
  const blob = await blobOf(canvas)
  if (!blob) return false
  const turned = await createImageBitmap(blob, { ...BITMAP_OPTIONS, imageOrientation: 'flipY' })
  ctx.drawImage(turned, 0, 0)
  turned.close()
  return ctx.getImageData(0, 1, 1, 1).data[0] > 200
}

let able: Promise<boolean> | null = null

export function turnsPictures(): Promise<boolean> {
  able ??= probeTurns().catch(() => false)
  return able
}

async function decode(map: Texture): Promise<ImageBitmap | null> {
  const image: unknown = map.image
  if (!(image instanceof HTMLImageElement)) return null
  try {
    if (!(await turnsPictures())) return null
    const response = await fetch(image.src)
    return await createImageBitmap(await response.blob(), {
      ...BITMAP_OPTIONS,
      imageOrientation: map.flipY ? 'flipY' : 'none',
    })
  } catch {
    return null
  }
}

async function hand(map: Texture, oven: Oven, turn: Turn): Promise<void> {
  const bitmap = await decode(map)
  await turn()
  if (!bitmap) return oven.upload(map)
  const before = { image: map.image as unknown, flipY: map.flipY }
  Object.assign(map, { image: bitmap, flipY: false })
  try {
    oven.upload(map)
  } finally {
    Object.assign(map, before)
    bitmap.close()
  }
}

export async function warm(roots: readonly Object3D[], sky: Texture | null, oven: Oven, turn: Turn): Promise<void> {
  if (sky) {
    await hand(sky, oven, turn)
    await turn()
    oven.sky(sky)
  }
  for (const map of picturesIn(roots)) await hand(map, oven, turn)
  for (const root of roots) await oven.compile(root)
  for (const object of drawnIn(roots)) {
    await turn()
    oven.touch(object)
  }
}

export function forget(maps: Iterable<Texture>): void {
  for (const map of maps) {
    const image: unknown = map.image
    const unpacked = typeof ImageBitmap === 'function' && image instanceof ImageBitmap
    if (!unpacked && !(image instanceof HTMLImageElement)) continue
    map.image = { width: image.width, height: image.height }
    map.source.dataReady = false
    if (unpacked) image.close()
  }
}
