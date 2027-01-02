interface View {
  buffer: number
  byteOffset?: number
  byteLength: number
}

interface Embedded {
  name: string
  mimeType: string
  bufferView: number
}

interface Model {
  bufferViews: View[]
  images: Embedded[]
  buffers: { byteLength: number }[]
}

interface Glb {
  model: Model
  cut: (view: number) => Buffer
}

const HEAD = 20
const padded = (data: Buffer, fill: number): Buffer => Buffer.concat([data, Buffer.alloc(-data.length & 3, fill)])

export function readGlb(file: Buffer): Glb {
  const long = file.readUInt32LE(12)
  const model = JSON.parse(file.toString('utf8', HEAD, HEAD + long)) as Model
  const bin = file.subarray(HEAD + long + 8)
  return {
    model,
    cut: (view) => {
      const { byteOffset = 0, byteLength } = model.bufferViews[view]
      return bin.subarray(byteOffset, byteOffset + byteLength)
    },
  }
}

export function swapImages(file: Buffer, swap: (data: Buffer, image: Embedded) => Buffer): Buffer {
  const { model, cut } = readGlb(file)
  const images = new Map(model.images.map((image) => [image.bufferView, image]))
  const chunks: Buffer[] = []
  let size = 0
  const bufferViews = model.bufferViews.map((view, i) => {
    const image = images.get(i)
    const data = image ? swap(cut(i), image) : cut(i)
    const at = size
    const chunk = padded(data, 0)
    chunks.push(chunk)
    size += chunk.length
    return { ...view, byteOffset: at, byteLength: data.length }
  })
  const text = padded(Buffer.from(JSON.stringify({ ...model, bufferViews, buffers: [{ byteLength: size }] })), 32)
  const head = Buffer.alloc(HEAD)
  head.write('glTF', 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(HEAD + text.length + 8 + size, 8)
  head.writeUInt32LE(text.length, 12)
  head.write('JSON', 16)
  const middle = Buffer.alloc(8)
  middle.writeUInt32LE(size, 0)
  middle.write('BIN\0', 4)
  return Buffer.concat([head, text, middle, ...chunks])
}
