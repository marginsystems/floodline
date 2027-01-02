import { mix, smooth } from '../math.ts'
import { SNAG } from '../sim/descent.ts'

const DARK = 0.015
const OUT_TIME = 0.25
const STRIKE_TIME = 0.08
const BACK_TIME = 0.6
export const BLINKS: readonly number[] = [0.95, 0.35, 0.85, 0.45, 0.9, 0.3]

export function snagLight(since: number): number {
  if (since < 0) return 1
  if (since < SNAG.drop) return mix(1, DARK, smooth(0, OUT_TIME, since))
  const step = Math.floor(((since - SNAG.drop) / (SNAG.gone - SNAG.drop)) * BLINKS.length)
  if (step === 0) return mix(DARK, BLINKS[0], smooth(SNAG.drop, SNAG.drop + STRIKE_TIME, since))
  if (step < BLINKS.length) return BLINKS[step]
  const dying = mix(BLINKS[BLINKS.length - 1], DARK, smooth(SNAG.gone, SNAG.gone + OUT_TIME, since))
  return mix(dying, 1, smooth(SNAG.resume, SNAG.resume + BACK_TIME, since))
}

export function hanging(since: number): number {
  return smooth(SNAG.drop - 0.03, SNAG.drop + 0.12, since) * (1 - smooth(SNAG.gone - 0.16, SNAG.gone + 0.04, since))
}

export function slapping(since: number, left: boolean): number {
  const at = SNAG.drop + (left ? 0.05 : 0.17)
  return smooth(at, at + 0.08, since)
}

export function lookUp(since: number): number {
  return smooth(SNAG.thud, SNAG.thud + 0.2, since) * (1 - smooth(SNAG.drop - 0.3, SNAG.drop, since))
}

export function stuck(since: number): boolean {
  return since >= 0 && since < SNAG.resume
}
