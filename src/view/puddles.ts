type Pool = [x: number, z: number, rx: number, rz: number]

export const POOLS: readonly Pool[] = [
  [0, -1.5, 0.62, 1.1],
  [0.05, -3.3, 0.68, 1.5],
  [-0.05, -5.4, 0.7, 1.7],
  [0.05, -8, 0.8, 2.2],
  [0, -11.5, 1, 2.6],
  [-0.85, -2.4, 0.35, 0.6],
  [0.9, -6.2, 0.4, 0.8],
  [0.35, 0.75, 0.4, 0.45],
]

function poolEdge(x: number, z: number): number {
  let edge = 9
  for (const [cx, cz, rx, rz] of POOLS) edge = Math.min(edge, Math.hypot((x - cx) / rx, (z - cz) / rz))
  return edge
}

export function isWet(x: number, z: number): boolean {
  return poolEdge(x, z) < 1
}
