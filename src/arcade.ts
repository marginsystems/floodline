interface ScoreOptions {
  unit: 'pts'
  board: string
  checkpoint: boolean
}

export interface Arcade {
  score?(value: number, options: ScoreOptions): unknown
}

export function createReporter(arcade: () => Arcade | undefined): (points: number, final: boolean) => void {
  let best = 0
  return (points, final) => {
    if (points < 1 || (!final && points <= best)) return
    best = Math.max(best, points)
    try {
      arcade()?.score?.(points, { unit: 'pts', board: 'rescue', checkpoint: !final })
    } catch (error) {
      console.warn('The score was not sent', error)
    }
  }
}
