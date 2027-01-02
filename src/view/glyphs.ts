export type Glyph = 'open' | 'shut'

export const GLYPHS: Readonly<Record<Glyph, string>> = {
  open: 'M17 2.5 L3 12 L17 21.5 Z M27 2.5 L41 12 L27 21.5 Z M20.9 1 H23.1 V23 H20.9 Z',
  shut: 'M3 2.5 L17 12 L3 21.5 Z M41 2.5 L27 12 L41 21.5 Z M20.9 1 H23.1 V23 H20.9 Z',
}
export const GLYPH_SIZE = { width: 44, height: 24 }
