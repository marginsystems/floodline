export type Pool = [x: number, z: number, rx: number, rz: number]

export const POOLS: readonly Pool[] = [
  [0.05, -1.3, 0.62, 0.95],
  [-0.08, -2.9, 0.68, 1.2],
  [0.1, -4.7, 0.68, 1.3],
  [-0.05, -6.7, 0.72, 1.5],
  [0.05, -9.2, 0.8, 1.9],
  [0, -12.4, 0.95, 2.2],
  [-0.95, -2.1, 0.28, 0.45],
  [0.95, -3.9, 0.3, 0.55],
  [-0.9, -5.8, 0.3, 0.5],
  [0.3, 0.7, 0.35, 0.4],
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

export function isWet(x: number, z: number, pools: readonly Pool[] = POOLS): boolean {
  return poolEdge(x, z, pools) < 1
}
