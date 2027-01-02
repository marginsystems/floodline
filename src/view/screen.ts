import { CanvasTexture, SRGBColorSpace } from 'three'

interface Screen {
  ctx: CanvasRenderingContext2D
  map: CanvasTexture
}

export function screen(width: number, height: number): Screen {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('No 2D canvas')
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 16
  return { ctx, map }
}
