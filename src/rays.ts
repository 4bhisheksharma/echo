import { PILLAR, type Maze } from './maze.ts'

/** What one ping hits: `bounces` points for each ray, with how far the sound had come. */
export interface Echoes {
  rays: number
  bounces: number
  x: Float32Array
  y: Float32Array
  far: Float32Array
  /** Which surface was hit. Neighbouring rays that hit the same one light the wall between them. */
  wall: Int32Array
  /** The way the surface faces. */
  nx: Float32Array
  ny: Float32Array
  /** How many points each ray has. */
  count: Uint8Array
}

/** Sends sound out in every direction and follows it as it bounces. */
export function cast(maze: Maze, x: number, y: number, rays: number, bounces: number, reach: number): Echoes {
  const { wide, high, right, below, pillars } = maze
  const total = rays * bounces
  const out: Echoes = { rays, bounces, x: new Float32Array(total), y: new Float32Array(total), far: new Float32Array(total), wall: new Int32Array(total), nx: new Float32Array(total), ny: new Float32Array(total), count: new Uint8Array(rays) }
  for (let ray = 0; ray < rays; ray++) {
    // Off the exact axes, so no ray runs along a wall.
    const angle = ((ray + 0.37) / rays) * Math.PI * 2
    let [dx, dy] = [Math.cos(angle), Math.sin(angle)]
    let [px, py] = [x, y]
    let [cx, cy] = [Math.floor(x), Math.floor(y)]
    let far = 0
    let last = -1
    for (let guard = 0; guard < 400 && out.count[ray] < bounces && far < reach; guard++) {
      const tx = dx > 0 ? (cx + 1 - px) / dx : dx < 0 ? (cx - px) / dx : Infinity
      const ty = dy > 0 ? (cy + 1 - py) / dy : dy < 0 ? (cy - py) / dy : Infinity
      let t = Math.min(tx, ty)
      // Any pillar in this cell comes first if it's nearer.
      let hit = -1
      for (let k = 0; k < 4; k++) {
        const [vx, vy] = [cx + (k & 1), cy + (k >> 1)]
        const id = vy * (wide + 1) + vx
        if (!pillars[id] || last === 100000 + id) continue
        const [ox, oy] = [px - vx, py - vy]
        const b = ox * dx + oy * dy
        const inside = b * b - (ox * ox + oy * oy - PILLAR * PILLAR)
        if (b >= 0 || inside <= 0) continue
        const at = -b - Math.sqrt(inside)
        if (at > 0 && at < t) [t, hit] = [at, id]
      }
      px += dx * t
      py += dy * t
      far += t
      const slot = ray * bounces + out.count[ray]
      if (hit >= 0) {
        const [nx, ny] = [(px - (hit % (wide + 1))) / PILLAR, (py - Math.floor(hit / (wide + 1))) / PILLAR]
        const turn = 2 * (dx * nx + dy * ny)
        dx -= turn * nx
        dy -= turn * ny
        last = 100000 + hit
        out.x[slot] = px
        out.y[slot] = py
        out.far[slot] = far
        out.nx[slot] = nx
        out.ny[slot] = ny
        out.wall[slot] = last
        out.count[ray]++
        continue
      }
      const cell = cy * wide + cx
      if (tx < ty) {
        const line = dx > 0 ? cx + 1 : cx
        px = line
        const solid = line === 0 || line === wide || right[dx > 0 ? cell : cell - 1]
        if (solid) {
          out.nx[slot] = -Math.sign(dx)
          out.wall[slot] = last = line * 2 + 1
          dx = -dx
        } else {
          cx += Math.sign(dx)
          continue
        }
      } else {
        const line = dy > 0 ? cy + 1 : cy
        py = line
        const solid = line === 0 || line === high || below[dy > 0 ? cell : cell - wide]
        if (solid) {
          out.ny[slot] = -Math.sign(dy)
          out.wall[slot] = last = line * 2 + 2
          dy = -dy
        } else {
          cy += Math.sign(dy)
          continue
        }
      }
      out.x[slot] = px
      out.y[slot] = py
      out.far[slot] = far
      out.count[ray]++
    }
  }
  return out
}
