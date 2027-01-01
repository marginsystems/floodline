export type Pool = [x: number, z: number, rx: number, rz: number]

export const MOST_POOLS = 4
export const NO_POOL: Pool = [0, 100, 0.01, 0.01]

export function puddleFor(index: number): Pool[] {
  const sway = Math.sin(index * 2.4) * 0.08
  const z = -3.2 + Math.cos(index * 1.7) * 0.2
  const flip = index % 2 ? 1 : -1
  return [
    [sway, z, 0.7, 2.05],
    [sway + 0.35 * flip, z - 1, 0.5, 0.9],
    [sway - 0.35 * flip, z + 0.7, 0.5, 0.9],
    [sway + 0.2 * flip, z + 1.6, 0.4, 0.6],
  ]
}

export const TITLE_POOLS: readonly Pool[] = [
  [0.15, -6.6, 0.75, 2.2],
  [0.1, -9.5, 0.8, 2.4],
]

export const LOBBY_POOLS: readonly Pool[] = [
  [0.3, -2.0, 0.6, 0.7],
  [0, -3.0, 0.4, 0.55],
  [-0.4, -4.2, 0.7, 0.9],
  [0, -5.4, 0.4, 0.55],
  [0.5, -6.6, 0.8, 1.0],
  [0, -7.7, 0.4, 0.45],
  [0, -9.2, 1.5, 1.2],
  [-1.6, -2.6, 0.4, 0.5],
  [1.7, -5.6, 0.5, 0.6],
  [0, -11.4, 2.2, 1.2],
]

function poolEdge(x: number, z: number, pools: readonly Pool[]): number {
  let edge = 9
  for (const [cx, cz, rx, rz] of pools) edge = Math.min(edge, Math.hypot((x - cx) / rx, (z - cz) / rz))
  return edge
}

export function isWet(x: number, z: number, pools: readonly Pool[]): boolean {
  return poolEdge(x, z, pools) < 1
}
