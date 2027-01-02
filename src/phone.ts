const WHOLE = /_(?:base|hall)\.webp$/

export const isPhone = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

export const lighter = (path: string): string => (WHOLE.test(path) ? path : `phone/${path}`)
