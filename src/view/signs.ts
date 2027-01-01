import type { Tell } from '../sim/types.ts'

export interface Sign {
  id: string
  tells: readonly Tell[]
  rule: string
  short: string
}

export const SIGNS: readonly Sign[] = [
  { id: 'eyes', tells: ['eyes'], rule: 'Glowing red eyes', short: 'Glowing eyes' },
  { id: 'pin', tells: ['pin'], rule: 'A red pin on the chest', short: 'Red pin' },
  { id: 'neck', tells: ['neck'], rule: 'Head tilted to one side', short: 'Tilted head' },
  {
    id: 'water',
    tells: ['hollow', 'mirror'],
    rule: 'Wrong or missing reflection in a puddle',
    short: 'Odd reflection',
  },
]
