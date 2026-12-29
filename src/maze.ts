import { pick, seeded, shuffle, type Random } from './kit/maths.ts'

/** Distances are measured in corridors: every cell is one wide. */
export interface Maze {
  level: number
  wide: number
  high: number
  /** 1 where there's a wall on the right of a cell. */
  right: Uint8Array
  /** 1 where there's a wall below a cell. */
  below: Uint8Array
  /** 1 at each corner that has a round pillar, counted along rows of `wide + 1`. */
  pillars: Uint8Array
  start: [number, number]
  exit: [number, number]
  /** Where the listeners sleep. One from level 6, and more of them deeper down. */
  dens: Array<[number, number]>
  /** What has to be found before the door opens, from level 9. */
  crystals: Array<[number, number]>
  /** Steps along the shortest way out. */
  way: number
}

export const PILLAR = 0.24

const sizes = [[3, 2], [4, 3], [4, 4], [5, 4], [5, 5], [6, 5], [6, 6], [7, 6], [7, 7], [8, 7], [8, 8], [9, 8], [9, 9], [10, 9], [10, 10], [10, 10], [11, 10], [11, 11], [11, 11], [12, 11], [12, 12], [13, 12], [13, 13], [14, 13]] as const

/** Steps from one cell to every other, or -1 for places that can't be reached. */
export function flood({ wide, high, right, below }: Pick<Maze, 'wide' | 'high' | 'right' | 'below'>, from: number) {
  const steps = new Int16Array(wide * high).fill(-1)
  steps[from] = 0
  const queue = [from]
  for (const cell of queue) {
    const x = cell % wide
    const next = [x + 1 < wide && !right[cell] ? cell + 1 : -1, x > 0 && !right[cell - 1] ? cell - 1 : -1, cell + wide < wide * high && !below[cell] ? cell + wide : -1, cell >= wide && !below[cell - wide] ? cell - wide : -1]
    for (const other of next)
      if (other >= 0 && steps[other] < 0) {
        steps[other] = steps[cell] + 1
        queue.push(other)
      }
  }
  return steps
}

function carve(random: Random, wide: number, high: number) {
  const right = new Uint8Array(wide * high).fill(1)
  const below = new Uint8Array(wide * high).fill(1)
  const seen = new Uint8Array(wide * high)
  const path = [Math.floor(random() * wide * high)]
  seen[path[0]] = 1
  while (path.length) {
    const cell = path[path.length - 1]
    const [x, y] = [cell % wide, Math.floor(cell / wide)]
    const ways = shuffle(random, [[1, 0], [-1, 0], [0, 1], [0, -1]]).filter(([dx, dy]) => x + dx >= 0 && x + dx < wide && y + dy >= 0 && y + dy < high && !seen[cell + dx + dy * wide])
    if (!ways.length) {
      path.pop()
      continue
    }
    const [dx, dy] = ways[0]
    if (dx) right[dx > 0 ? cell : cell - 1] = 0
    else below[dy > 0 ? cell : cell - wide] = 0
    seen[cell + dx + dy * wide] = 1
    path.push(cell + dx + dy * wide)
  }
  return { right, below }
}

/** Builds a level. The same number is the same maze for everybody. */
export const dig = (level: number) => build(level, seeded(level * 7919 + 31), level < 9 ? 0 : level < 14 ? 1 : level < 21 ? 2 : 3, level < 6 ? 0 : level < 12 ? 1 : level < 19 ? 2 : level < 27 ? 3 : 4)

/** The ways two people can play in one maze. */
export type Duels = 'hunt' | 'race' | 'ember'

/** A maze for two: the second one begins in the den, and there are more ways round, so nobody is stuck in a corner. */
export const digForTwo = (seed: number, duel: Duels = 'hunt') => build(12, seeded(seed), { hunt: 2, race: 5, ember: 0 }[duel], 1, 0.2, duel === 'race')

function build(level: number, random: Random, treasures: number, sleepers: number, loops = 0.07, fair = false): Maze {
  const [wide, high] = sizes[Math.min(level, sizes.length) - 1]
  const { right, below } = carve(random, wide, high)
  const pillars = new Uint8Array((wide + 1) * (high + 1))

  // Halls: open places where a ping has room to spread.
  const halls = level < 3 ? 0 : Math.min(5, Math.floor((wide * high) / 14))
  for (let i = 0; i < halls; i++) {
    const [w, h] = pick(random, [[2, 2], [2, 2], [3, 2], [2, 3]])
    const [x, y] = [Math.floor(random() * (wide - w + 1)), Math.floor(random() * (high - h + 1))]
    for (let cy = y; cy < y + h; cy++)
      for (let cx = x; cx < x + w; cx++) {
        if (cx + 1 < x + w) right[cy * wide + cx] = 0
        if (cy + 1 < y + h) below[cy * wide + cx] = 0
      }
    for (let cy = y + 1; cy < y + h; cy++) for (let cx = x + 1; cx < x + w; cx++) if (random() < 0.75) pillars[cy * (wide + 1) + cx] = 1
  }
  // A few loops, so there's more than one way round.
  for (let cell = 0; cell < wide * high; cell++) {
    const [x, y] = [cell % wide, Math.floor(cell / wide)]
    if (random() > loops) continue
    if (random() < 0.5 && x + 1 < wide) right[cell] = 0
    else if (y + 1 < high) below[cell] = 0
  }
  // A pillar only stands where no wall meets it.
  for (let y = 0; y <= high; y++)
    for (let x = 0; x <= wide; x++) {
      const edge = x === 0 || y === 0 || x === wide || y === high
      const cell = y * wide + x
      if (edge || right[cell - 1] || right[cell - 1 - wide] || below[cell - wide] || below[cell - wide - 1]) pillars[y * (wide + 1) + x] = 0
    }

  const shape = { wide, high, right, below }
  // Start and finish at the two ends of the longest walk, or close to it.
  const any = flood(shape, 0)
  const start = any.indexOf(Math.max(...any))
  const steps = flood(shape, start)
  const exit = steps.indexOf(Math.max(...steps))
  const back = flood(shape, exit)
  /** The best cell by some measure, with a little chance in it. */
  const choose = (score: (cell: number) => number) => {
    let best = -1
    let most = -Infinity
    for (let cell = 0; cell < steps.length; cell++) {
      const worth = score(cell) + random()
      if (worth > most) [best, most] = [cell, worth]
    }
    return best
  }
  const crystals: number[] = []
  for (let i = 0; i < treasures; i++) {
    // Off the way out, in dead ends where there are any, and far from each other.
    const reach = crystals.map((cell) => flood(shape, cell))
    // In a race they're as far from one end as from the other, or nearly.
    if (fair) crystals.push(choose((cell) => (cell === start || cell === exit || crystals.includes(cell) ? -99 : Math.min(6, steps[cell], back[cell]) + Math.min(5, ...reach.map((far) => far[cell])) - Math.abs(steps[cell] - back[cell]) * 1.6)))
    else crystals.push(choose((cell) => (cell === start || cell === exit || crystals.includes(cell) ? -99 : Math.min(steps[cell], 8) + Math.min(back[cell], 6) + (steps[cell] + back[cell] - steps[exit]) * 0.7 + Math.min(6, ...reach.map((far) => far[cell])))))
  }
  const dens: number[] = []
  for (let i = 0; i < sleepers; i++) {
    // Well away from where you begin and from each other, and not on the doorstep.
    const reach = dens.map((cell) => flood(shape, cell))
    if (fair) dens.push(exit)
    else dens.push(choose((cell) => (steps[cell] < 4 || dens.includes(cell) ? -99 : Math.min(steps[cell], 7) + Math.min(back[cell], 4) + Math.min(5, ...reach.map((far) => far[cell])))))
  }
  const middle = (cell: number): [number, number] => [(cell % wide) + 0.5, Math.floor(cell / wide) + 0.5]
  return { level, ...shape, pillars, start: middle(start), exit: middle(exit), dens: dens.map(middle), crystals: crystals.map(middle), way: steps[exit] }
}

/** Every straight run of wall, joined up, for drawing the whole maze at the end. */
export function runs({ wide, high, right, below }: Maze) {
  const list: Array<[number, number, number, number]> = [[0, 0, wide, 0], [0, 0, 0, high], [wide, 0, wide, high], [0, high, wide, high]]
  for (let x = 1; x < wide; x++) for (let y = 0; y < high; y++) if (right[y * wide + x - 1]) list.push([x, y, x, y + 1])
  for (let y = 1; y < high; y++) for (let x = 0; x < wide; x++) if (below[(y - 1) * wide + x]) list.push([x, y, x + 1, y])
  return list
}

/** Keeps somebody of size `r` out of the walls. */
export function settle(maze: Maze, x: number, y: number, r: number): [number, number, boolean] {
  const { wide, high, right, below, pillars } = maze
  let touched = false
  for (let round = 0; round < 3; round++) {
    const [cx, cy] = [Math.min(wide - 1, Math.max(0, Math.floor(x))), Math.min(high - 1, Math.max(0, Math.floor(y)))]
    const cell = cy * wide + cx
    const [wallLeft, wallRight, wallUp, wallDown] = [cx === 0 || right[cell - 1], cx === wide - 1 || right[cell], cy === 0 || below[cell - wide], cy === high - 1 || below[cell]]
    if (wallLeft && x < cx + r) [x, touched] = [cx + r, true]
    if (wallRight && x > cx + 1 - r) [x, touched] = [cx + 1 - r, true]
    if (wallUp && y < cy + r) [y, touched] = [cy + r, true]
    if (wallDown && y > cy + 1 - r) [y, touched] = [cy + 1 - r, true]
    // The ends of walls and the pillars are points to be pushed away from.
    for (const [px, py] of [[cx, cy], [cx + 1, cy], [cx, cy + 1], [cx + 1, cy + 1]]) {
      const size = r + (pillars[py * (wide + 1) + px] ? PILLAR : 0)
      const solid = pillars[py * (wide + 1) + px] || corner(maze, px, py)
      const [dx, dy] = [x - px, y - py]
      const far = Math.hypot(dx, dy)
      if (solid && far < size && far > 1e-6) {
        x = px + (dx / far) * size
        y = py + (dy / far) * size
        touched = true
      }
    }
  }
  return [x, y, touched]
}

function corner({ wide, high, right, below }: Maze, x: number, y: number) {
  if (x <= 0 || y <= 0 || x >= wide || y >= high) return true
  const cell = y * wide + x
  return Boolean(right[cell - 1] || right[cell - 1 - wide] || below[cell - wide] || below[cell - wide - 1])
}
