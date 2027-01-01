import { calm, eachFrame, fitCanvas } from './kit/frame.ts'
import { clamp, ease, lerp } from './kit/maths.ts'
import { flood, runs, settle, type Duels, type Maze } from './maze.ts'
import { cast, type Echoes } from './rays.ts'

/** How fast sound crosses the maze, in corridors a second. Slow enough to watch. */
export const SPEED = 6.5
const WALK = 1.85
const SIZE = 0.17
const BOUNCES = 5
const FLOATS = 5
const WAVE = 4
/** Length of the ripple behind the front of a ping. */
const TAIL = 0.34

type Colour = readonly [number, number, number]
const BONE: Colour = [0.93, 0.9, 0.82]
const GOLD: Colour = [1, 0.72, 0.32]
const RED: Colour = [1, 0.2, 0.12]
const BLUE: Colour = [0.36, 0.72, 1]
/** Noise you didn't mean to make. */
const EMBER: Colour = [1, 0.46, 0.2]
/** How long a look at the other one lasts, in seconds. */
const GLANCE = 2
/** What a person who hunts sees by. */
const ROSE: Colour = [1, 0.5, 0.4]
/** The other one, in a race. */
const MINT: Colour = [0.45, 1, 0.72]

export interface Heard {
  /** Direction from you, in corridors: right and down are positive. */
  x: number
  y: number
}

export interface Tell {
  ping: (count: number, echoes: Array<{ pan: number; far: number }>) => void
  step: (pan: number) => void
  /** You walked into a wall. `force` runs from 0 to 1. */
  bump: (force: number, pan: number) => void
  /** Something heard that, and is getting up. */
  wake: (at: Heard) => void
  stalk: (at: Heard) => void
  /** A crystal answers a ping. */
  chime: (at: Heard, which: number, wait: number) => void
  /** You picked one up, with this many still to find. */
  crystal: (left: number) => void
  /** You're at the door, and it's shut. */
  locked: () => void
  frame: (exit: Heard, hunter: Heard | null) => void
  /** Where a finger is steering from, and which way. Null when it lets go. */
  stick: (at: { x: number; y: number; dx: number; dy: number } | null) => void
  out: (pings: number, seconds: number) => void
  caught: () => void
  /** With this, everything that hunts you finds out where you are every so many seconds. */
  watch?: {
    every: number
    /** Whole seconds until the next time. */
    left: (seconds: number) => void
    seen: () => void
  }
}

export type Noise = 'ping' | 'bump' | 'step' | 'crystal'

/** Somebody else is in the maze, on a screen of their own. */
export interface Duel {
  kind: Duels
  /** You begin where the second one does. */
  second: boolean
  /** You're the one who hunts, to begin with. The other one is only seen when they walk into a wall, or when your ping reaches them. */
  hunter: boolean
  /** How close an ember is to burning out, from 0 to 1. */
  heat?: () => number
  /** An ember glows once, as near as this. */
  throb?: (at: Heard) => void
  /** Where you are, in every frame. */
  moved: (x: number, y: number, creeping: boolean) => void
  /** You made a noise there. With a crystal, `force` says which one. */
  made: (what: Noise, x: number, y: number, force: number) => void
  /** They made a noise, over there. */
  heard: (what: Noise, at: Heard, force: number) => void
  /** Close enough to touch. */
  touched: () => void
  /** Through the open door. */
  escaped: () => void
}

export interface Scene {
  /** The other person has moved. */
  rival: (x: number, y: number, creeping: boolean) => void
  /** The hunting changes hands. Whoever has it now stands still for this many seconds. */
  turn: (hunter: boolean, dazed: number) => void
  /** The other person made a noise. */
  hear: (what: Noise, x: number, y: number, force: number) => void
  /** The one who hunts sees where the other one is, for a moment. False once it's over. */
  glance: () => boolean
  /** Somebody has won. Shows the maze, and both ways through it. */
  end: () => void
  /** Sends out a ping from wherever you are. */
  ping: () => void
  /** Stops time while a sheet is open. */
  pause: (paused: boolean) => void
  dispose: () => void
}

const wallShader = `#version 300 es
in vec2 spot; in float across; in float far; in float strength;
uniform vec4 view; uniform float front;
out float v_across; out float v_age; out float v_strength;
void main() {
  v_across = across; v_age = (front - far) / ${SPEED.toFixed(1)}; v_strength = strength;
  gl_Position = vec4(spot * view.xy + view.zw, 0., 1.);
}`
const wallPaint = `#version 300 es
precision mediump float;
in float v_across; in float v_age; in float v_strength;
uniform vec3 colour; uniform float fade;
out vec4 paint;
void main() {
  if (v_age < 0.) discard;
  float edge = 1. - smoothstep(.05, .13, v_across);
  float wash = pow(1. - v_across, 3.) * .3;
  float light = v_strength * (edge + wash) * (exp(-v_age / fade) + .9 * exp(-v_age * 7.)) * smoothstep(0., .03, v_age);
  paint = vec4(colour * light, 1.);
}`
const softShader = `#version 300 es
in vec2 spot; in float along; in float strength;
uniform vec4 view;
out float v_along; out float v_strength;
void main() { v_along = along; v_strength = strength; gl_Position = vec4(spot * view.xy + view.zw, 0., 1.); }`
const softPaint = `#version 300 es
precision mediump float;
in float v_along; in float v_strength;
uniform vec3 colour;
out vec4 paint;
void main() {
  float line = smoothstep(.74, .96, v_along);
  paint = vec4(colour * v_strength * (line * 1.15 + v_along * v_along * .16), 1.);
}`
const dotShader = `#version 300 es
in vec2 corner;
uniform vec4 view; uniform vec3 place;
out vec2 v_corner;
void main() { v_corner = corner; gl_Position = vec4((place.xy + corner * place.z) * view.xy + view.zw, 0., 1.); }`
const dotPaint = `#version 300 es
precision mediump float;
in vec2 v_corner;
uniform vec3 colour; uniform vec2 shape;
out vec4 paint;
void main() {
  float r = length(v_corner);
  // A size below zero means a thin ring of that size instead of a disc.
  if (shape.x < 0.) { float line = 1. - smoothstep(0., shape.y, abs(r + shape.x)); paint = vec4(colour * line, 1.); return; }
  float core = 1. - smoothstep(shape.x - .02, shape.x + .02, r);
  float glow = pow(max(0., 1. - r), 3.) * shape.y;
  paint = vec4(colour * (core + glow), 1.);
}`

interface Pulse {
  echoes: Echoes
  begun: number
  colour: Colour
  power: number
  fade: number
  reach: number
  wave: boolean
  /** One of your own, which can find somebody. */
  mine: boolean
  buffer: WebGLBuffer | null
  array: WebGLVertexArrayObject | null
  corners: number
  /** Which stretch of each ray the front and the tail are on. */
  lead: Uint8Array
  trail: Uint8Array
}

export function createScene(canvas: HTMLCanvasElement, maze: Maze, tell: Tell, duel?: Duel): Scene | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'low-power' })
  if (!gl) return null
  const still = calm()
  const kind = duel?.kind ?? 'hunt'
  /** You're after the other one, and can't see them. */
  let hunts = duel?.hunter ?? false
  /** Somebody looks for crystals here, and it's you. */
  const gathers = kind === 'race' || (kind === 'hunt' && !hunts)
  /** You're looking for the way out. */
  const seeks = kind === 'hunt' && !hunts
  /** The colour of your own pings. */
  const voice = () => (hunts ? ROSE : BONE)
  /** What the other one looks and sounds like to you. */
  const theirs = () => (kind === 'race' ? MINT : hunts ? BONE : RED)

  let width = 1
  let height = 1
  const unfit = fitCanvas(canvas, (w, h) => {
    width = w
    height = h
  })

  // Everything on the graphics card, made again if the browser takes it away.
  let walls: WebGLProgram
  let soft: WebGLProgram
  let dots: WebGLProgram
  let quad: WebGLVertexArrayObject
  let waveBuffer: WebGLBuffer
  let waveArray: WebGLVertexArrayObject
  let indices: WebGLBuffer
  let ready = false
  let made: Array<() => void> = []
  const places = new Map<string, WebGLUniformLocation | null>()
  const uniform = (program: WebGLProgram, which: string, name: string) => {
    const key = `${which} ${name}`
    if (!places.has(key)) places.set(key, gl.getUniformLocation(program, name))
    return places.get(key)!
  }

  function program(vertex: string, fragment: string, names: string[]) {
    const whole = gl!.createProgram()!
    for (const [type, source] of [[gl!.VERTEX_SHADER, vertex], [gl!.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl!.createShader(type)!
      gl!.shaderSource(shader, source)
      gl!.compileShader(shader)
      if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS) && !gl!.isContextLost()) throw new Error(gl!.getShaderInfoLog(shader) ?? 'shader')
      gl!.attachShader(whole, shader)
      gl!.deleteShader(shader)
    }
    names.forEach((name, i) => gl!.bindAttribLocation(whole, i, name))
    gl!.linkProgram(whole)
    made.push(() => gl!.deleteProgram(whole))
    return whole
  }

  const MOST = 16000
  function buffer() {
    const fresh = gl!.createBuffer()!
    made.push(() => gl!.deleteBuffer(fresh))
    return fresh
  }
  function vertexArray() {
    const fresh = gl!.createVertexArray()!
    made.push(() => gl!.deleteVertexArray(fresh))
    return fresh
  }
  function setUp() {
    places.clear()
    made = []
    walls = program(wallShader, wallPaint, ['spot', 'across', 'far', 'strength'])
    soft = program(softShader, softPaint, ['spot', 'along', 'strength'])
    dots = program(dotShader, dotPaint, ['corner'])
    quad = vertexArray()
    gl!.bindVertexArray(quad)
    gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer())
    gl!.bufferData(gl!.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl!.STATIC_DRAW)
    gl!.enableVertexAttribArray(0)
    gl!.vertexAttribPointer(0, 2, gl!.FLOAT, false, 0, 0)
    // Every quad uses the same pattern of corners.
    const order = new Uint16Array((MOST / 4) * 6)
    for (let i = 0; i < MOST / 4; i++) order.set([0, 1, 2, 2, 1, 3].map((k) => i * 4 + k), i * 6)
    indices = buffer()
    waveArray = vertexArray()
    gl!.bindVertexArray(waveArray)
    gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, indices)
    gl!.bufferData(gl!.ELEMENT_ARRAY_BUFFER, order, gl!.STATIC_DRAW)
    waveBuffer = buffer()
    gl!.bindBuffer(gl!.ARRAY_BUFFER, waveBuffer)
    gl!.bufferData(gl!.ARRAY_BUFFER, waves.byteLength, gl!.DYNAMIC_DRAW)
    gl!.enableVertexAttribArray(0)
    gl!.vertexAttribPointer(0, 2, gl!.FLOAT, false, WAVE * 4, 0)
    for (const i of [1, 2]) {
      gl!.enableVertexAttribArray(i)
      gl!.vertexAttribPointer(i, 1, gl!.FLOAT, false, WAVE * 4, 4 + i * 4)
    }
    gl!.bindVertexArray(null)
    gl!.enable(gl!.BLEND)
    gl!.blendFunc(gl!.ONE, gl!.ONE)
    ready = true
  }

  /** How long the walls stay lit after a ping. Later levels give you less time to look. */
  const memory = Math.max(0.72, 1.9 - maze.level * 0.07)
  const waves = new Float32Array(MOST * WAVE)
  const pulses: Pulse[] = []

  function upload(data: Float32Array) {
    const array = gl!.createVertexArray()
    const buffer = gl!.createBuffer()
    gl!.bindVertexArray(array)
    gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, indices)
    gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer)
    gl!.bufferData(gl!.ARRAY_BUFFER, data, gl!.STATIC_DRAW)
    for (const [i, size, from] of [[0, 2, 0], [1, 1, 8], [2, 1, 12], [3, 1, 16]]) {
      gl!.enableVertexAttribArray(i)
      gl!.vertexAttribPointer(i, size, gl!.FLOAT, false, FLOATS * 4, from)
    }
    gl!.bindVertexArray(null)
    return { array, buffer }
  }

  /** Lights the walls between neighbouring rays that hit the same surface. */
  function paintWalls({ rays, bounces, x, y, far, wall, nx, ny, count }: Echoes, power: number, reach: number) {
    const data: number[] = []
    const wash = 0.34
    for (let b = 0; b < bounces; b++)
      for (let ray = 0; ray < rays; ray++) {
        const next = (ray + 1) % rays
        if (count[ray] <= b || count[next] <= b) continue
        const [i, j] = [ray * bounces + b, next * bounces + b]
        if (wall[i] !== wall[j] || (b && wall[i - 1] !== wall[j - 1])) continue
        if (Math.abs(x[i] - x[j]) + Math.abs(y[i] - y[j]) > 1.3) continue
        for (const k of [i, j]) {
          const strength = power * 0.64 ** b * Math.exp(-far[k] / 10) * clamp((reach - far[k]) * 1.5)
          data.push(x[k], y[k], 0, far[k], strength, x[k] + nx[k] * wash, y[k] + ny[k] * wash, 1, far[k], strength)
        }
      }
    return new Float32Array(data.slice(0, MOST * FLOATS))
  }

  function send(x: number, y: number, now: number, { rays = 900, bounces = BOUNCES, reach = 22, power = 1, fade = 1.7, colour = voice(), wave = true, mine = false } = {}) {
    const echoes = cast(maze, x, y, rays, bounces, reach)
    const data = paintWalls(echoes, power, reach)
    const { array, buffer } = ready ? upload(data) : { array: null, buffer: null }
    pulses.push({ echoes, begun: now, colour, power, fade, reach, wave, mine, array, buffer, corners: data.length / FLOATS, lead: new Uint8Array(rays), trail: new Uint8Array(rays) })
    if (pulses.length > 44) drop(pulses.shift()!)
    return echoes
  }

  function drop({ buffer, array }: Pick<Pulse, 'buffer' | 'array'>) {
    gl!.deleteBuffer(buffer)
    gl!.deleteVertexArray(array)
  }

  /** The moving ring: a thin ripple that folds back on itself at every wall. */
  function ring({ echoes, power, reach, lead, trail }: Pulse, front: number, origin: readonly [number, number]) {
    const { rays, bounces, x, y, far, wall, count } = echoes
    const back = Math.max(0, front - TAIL)
    // Moves a ray's marker on to the stretch that holds `at`, and works out the place.
    const place = (ray: number, seg: Uint8Array, at: number, out: Float32Array) => {
      const base = ray * bounces
      while (seg[ray] < count[ray] && far[base + seg[ray]] < at) seg[ray]++
      const s = seg[ray]
      if (s >= count[ray]) return false
      const [ax, ay, af] = s ? [x[base + s - 1], y[base + s - 1], far[base + s - 1]] : [origin[0], origin[1], 0]
      const t = (at - af) / (far[base + s] - af || 1)
      out[ray * 2] = ax + (x[base + s] - ax) * t
      out[ray * 2 + 1] = ay + (y[base + s] - ay) * t
      return true
    }
    for (let ray = 0; ray < rays; ray++) good[ray] = Number(place(ray, lead, front, heads)) & Number(place(ray, trail, back, tails))
    let n = 0
    const put = (px: number, py: number, along: number, strength: number) => {
      waves[n * WAVE] = px
      waves[n * WAVE + 1] = py
      waves[n * WAVE + 2] = along
      waves[n * WAVE + 3] = strength
      n++
    }
    const loud = power * Math.exp(-front / 6) * clamp((reach - front) * 0.8)
    for (let ray = 0; ray < rays && n < MOST - 8; ray++) {
      const next = (ray + 1) % rays
      const [s, t] = [lead[ray], trail[ray]]
      if (!good[ray] || !good[next] || s !== lead[next] || t !== trail[next] || s - t > 1) continue
      const [i, j] = [ray * bounces + s - 1, next * bounces + s - 1]
      if (s && (wall[i] !== wall[j] || (s > 1 && wall[i - 1] !== wall[j - 1]))) continue
      const strength = loud * 0.52 ** s
      put(heads[ray * 2], heads[ray * 2 + 1], 1, strength)
      put(heads[next * 2], heads[next * 2 + 1], 1, strength)
      if (s > t) {
        // Part of the ripple has bounced and the rest hasn't reached the wall yet.
        const [a, b] = [(far[i] - back) / TAIL, (far[j] - back) / TAIL]
        put(x[i], y[i], a, strength)
        put(x[j], y[j], b, strength)
        put(x[i], y[i], a, strength / 0.52)
        put(x[j], y[j], b, strength / 0.52)
      }
      put(tails[ray * 2], tails[ray * 2 + 1], 0, s > t ? strength / 0.52 : strength)
      put(tails[next * 2], tails[next * 2 + 1], 0, s > t ? strength / 0.52 : strength)
    }
    return n
  }
  const heads = new Float32Array(1800)
  const tails = new Float32Array(1800)
  const good = new Uint8Array(900)

  // You, the way out, and whatever else is in here.
  const [bx, by] = duel?.second ? maze.dens[0] : maze.start
  const you = { x: bx, y: by }
  const look = { x: you.x, y: you.y, zoom: 0 }
  const origins = new WeakMap<Pulse, readonly [number, number]>()
  let clock = 0
  let pings = 0
  let begun = -1
  let lastPing = -9
  let walked = 0
  let foot = 1
  /** Time left before leaning on a wall stops counting as the same knock. */
  let leaning = 0
  let jolt = 0
  const knocks: Array<{ x: number; y: number; nx: number; ny: number; at: number; force: number }> = []
  const crystals = maze.crystals.map(([x, y]) => ({ x, y, found: false, lit: 0, rings: [] as number[] }))
  const left = () => crystals.filter(({ found }) => !found).length
  let turned = -9
  let over: 'out' | 'caught' | null = null
  let ended = 0
  let nextPulse = 2.2
  let opened = false
  let paused = false
  const track: number[] = [you.x, you.y]
  /** When you were last seen, how often that's been, and the seconds that were last told. */
  const seen = { at: -9, times: 0, left: 0 }
  /** Until when you're looking at where the other one is. */
  let looking = -9
  /** The other person: where they were last, and where they're drawn. */
  const [rx, ry] = duel?.second ? maze.start : (maze.dens[0] ?? maze.start)
  const rival = { x: rx, y: ry, toX: rx, toY: ry, glimpse: { x: rx, y: ry }, creeping: false, seen: 0, walked: 0, track: [rx, ry] }
  /** Their pings, which show at the edge of the screen when they're further away. */
  /** Until when an ember that has just been passed on keeps you where you are. */
  let dazed = 0
  let heart = 0
  const calls: Array<{ x: number; y: number; at: number; colour: Colour }> = []
  const spots: Array<[number, number]> = []
  interface Part {
    array: WebGLVertexArrayObject | null
    buffer: WebGLBuffer | null
    corners: number
  }
  let trails: Array<Part & { colour: Colour }> = []
  let wholeMaze: Part | null = null

  const cellOf = (x: number, y: number) => clamp(Math.floor(y), 0, maze.high - 1) * maze.wide + clamp(Math.floor(x), 0, maze.wide - 1)
  const hunters = (duel ? [] : maze.dens).map(([x, y]) => ({ x, y, goal: -1, steps: flood(maze, 0), seen: 0, walked: 0, woke: -9, hears: null as { cell: number; at: number } | null, pace: Math.min(1.55, 0.8 + (maze.level - 6) * 0.05) }))

  /** Everything within earshot hears it when the sound gets there. */
  function noise(x: number, y: number, reach: number) {
    for (const hunter of hunters) {
      const far = Math.hypot(hunter.x - x, hunter.y - y)
      if (far < reach) hunter.hears = { cell: cellOf(x, y), at: clock + far / SPEED }
    }
  }

  /** You've been seen: red light falls on you, and on the walls around you. */
  function exposed() {
    seen.at = clock
    send(you.x, you.y, clock, { rays: 420, bounces: 2, reach: 2.6, power: 0.8, fade: 0.9, colour: RED, wave: false })
  }

  function clearView(x1: number, y1: number, x2: number, y2: number) {
    const far = Math.hypot(x2 - x1, y2 - y1)
    // Sound needs a clear line to show you something, so look along it a little at a time.
    for (let i = 1, n = Math.ceil(far / 0.08); i < n; i++) {
      const [ax, ay, bx, by] = [lerp(x1, x2, (i - 1) / n), lerp(y1, y2, (i - 1) / n), lerp(x1, x2, i / n), lerp(y1, y2, i / n)]
      const [a, b] = [cellOf(ax, ay), cellOf(bx, by)]
      if (a === b) continue
      const [low, high] = [Math.min(a, b), Math.max(a, b)]
      if (high - low === 1 ? maze.right[low] : high - low === maze.wide ? maze.below[low] : true) return false
    }
    return true
  }

  function ping() {
    if (over || paused || clock - lastPing < 0.45) return
    lastPing = clock
    if (begun < 0) begun = clock
    pings++
    spots.push([you.x, you.y])
    shout()
    noise(you.x, you.y, 99)
    duel?.made('ping', you.x, you.y, 1)
    crystals.forEach((crystal, i) => {
      if (crystal.found || !gathers) return
      const far = Math.hypot(crystal.x - you.x, crystal.y - you.y)
      crystal.rings.push(clock + far / SPEED)
      tell.chime({ x: crystal.x - you.x, y: crystal.y - you.y }, i, far / SPEED)
    })
  }

  /** Walking into a wall is loud. It shows you a little, and tells everything else where you are. */
  function knock(nx: number, ny: number, force: number) {
    knocks.push({ x: you.x - nx * SIZE, y: you.y - ny * SIZE, nx, ny, at: clock, force })
    if (knocks.length > 6) knocks.shift()
    jolt = force
    send(you.x, you.y, clock, { rays: 420, bounces: 2, reach: 2.4, power: 0.75 * force, fade: 0.8, colour: EMBER })
    origins.set(pulses[pulses.length - 1], [you.x, you.y])
    tell.bump(force, clamp(-nx, -1, 1))
    noise(you.x, you.y, 3 + 10 * force)
    duel?.made('bump', you.x, you.y, force)
  }

  function shout() {
    const echoes = send(you.x, you.y, clock, { fade: memory, mine: true })
    origins.set(pulses[pulses.length - 1], [you.x, you.y])
    // What comes back from each direction, for the ears.
    const sectors = Array.from({ length: 14 }, () => ({ pan: 0, far: 0, n: 0 }))
    for (let ray = 0; ray < echoes.rays; ray++) {
      if (!echoes.count[ray]) continue
      const sector = sectors[Math.floor((ray / echoes.rays) * sectors.length)]
      sector.pan += Math.cos((ray / echoes.rays) * Math.PI * 2)
      sector.far += echoes.far[ray * echoes.bounces]
      sector.n++
    }
    tell.ping(pings, sectors.filter(({ n }) => n).map(({ pan, far, n }) => ({ pan: pan / n, far: far / n })))
  }

  // Keys walk, or press and drag anywhere. A quick tap is a ping.
  const keys = new Set<string>()
  let creeping = false
  // A finger's id says nothing about whether it's there: on an iPhone it can be any number, below zero too.
  const stick = { on: false, id: 0, x: 0, y: 0, dx: 0, dy: 0, moved: false, at: 0 }
  const directions: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] }
  const keyOf = (event: KeyboardEvent) => (event.key.length === 1 ? event.key.toLowerCase() : event.key)
  const keyDown = (event: KeyboardEvent) => {
    if (event.key === 'Shift') creeping = true
    if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return
    const key = keyOf(event)
    if (key in directions) {
      keys.add(key)
      event.preventDefault()
      // Whoever is walking isn't using the buttons, and space should ping again.
      if (document.activeElement instanceof HTMLButtonElement && !over) document.activeElement.blur()
    } else if (key === ' ' && !(event.target as Element).closest?.('button, a')) {
      event.preventDefault()
      if (!event.repeat) ping()
    }
  }
  const keyUp = (event: KeyboardEvent) => {
    if (event.key === 'Shift') creeping = false
    keys.delete(keyOf(event))
  }
  const letGo = () => {
    stick.on = false
    stick.dx = stick.dy = 0
    tell.stick(null)
  }
  const forget = () => {
    keys.clear()
    creeping = false
    letGo()
  }
  const down = (event: PointerEvent) => {
    if (event.button > 0) return
    // A second finger pings without stopping the walk.
    if (stick.on) return ping()
    Object.assign(stick, { on: true, id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0, moved: false, at: performance.now() })
    canvas.setPointerCapture(event.pointerId)
  }
  const move = (event: PointerEvent) => {
    if (!stick.on || event.pointerId !== stick.id) return
    const [dx, dy] = [event.clientX - stick.x, event.clientY - stick.y]
    const far = Math.hypot(dx, dy)
    if (far > 12) stick.moved = true
    if (!stick.moved) return
    const push = clamp((far - 6) / 34)
    stick.dx = (dx / far) * push
    stick.dy = (dy / far) * push
    // The middle follows a long drag, so turning back is always quick.
    if (far > 64) {
      stick.x += dx - (dx / far) * 64
      stick.y += dy - (dy / far) * 64
    }
    if (!over) tell.stick({ x: stick.x, y: stick.y, dx: stick.dx, dy: stick.dy })
  }
  const up = (event: PointerEvent) => {
    if (!stick.on || event.pointerId !== stick.id) return
    if (!stick.moved && event.type === 'pointerup' && performance.now() - stick.at < 500) ping()
    letGo()
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  addEventListener('keydown', keyDown)
  addEventListener('keyup', keyUp)
  addEventListener('blur', forget)

  function finish(how: 'out' | 'caught') {
    over = how
    ended = clock
    forget()
    if (how === 'caught') {
      tell.caught()
      return
    }
    if (!duel) tell.out(pings, begun < 0 ? 0 : clock - begun)
    // Light the whole maze, spreading out from the door.
    const data: number[] = []
    const put = (x: number, y: number, nx: number, ny: number, across: number) => {
      const far = Math.hypot(x - maze.exit[0], y - maze.exit[1]) * 0.7
      data.push(x + nx * across * 0.16, y + ny * across * 0.16, across, far, 0.62)
    }
    const stroke = (x1: number, y1: number, x2: number, y2: number, nx: number, ny: number) => {
      for (const side of [1, -1]) {
        const pieces = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1)))
        for (let i = 0; i < pieces; i++)
          for (const t of [i / pieces, (i + 1) / pieces])
            for (const across of [0, 1]) put(lerp(x1, x2, t), lerp(y1, y2, t), nx * side, ny * side, across)
      }
    }
    for (const [x1, y1, x2, y2] of runs(maze)) stroke(x1, y1, x2, y2, Number(x1 === x2), Number(y1 === y2))
    maze.pillars.forEach((there, id) => {
      if (!there) return
      const [px, py] = [id % (maze.wide + 1), Math.floor(id / (maze.wide + 1))]
      for (let i = 0; i < 20; i++) {
        const [a, b] = [(i / 20) * Math.PI * 2, ((i + 1) / 20) * Math.PI * 2]
        for (const angle of [a, b]) for (const across of [0, 1]) put(px + Math.cos(angle) * 0.24, py + Math.sin(angle) * 0.24, Math.cos(angle), Math.sin(angle), across)
      }
    })
    wholeMaze = { ...upload(new Float32Array(data)), corners: data.length / FLOATS }
    // And the way you came.
    const hunted = kind === 'hunt' && hunts
    trails = [trail(track, hunted ? RED : GOLD)]
    if (duel) trails.push(trail(rival.track, hunted ? GOLD : kind === 'race' ? MINT : RED))
  }

  function trail(track: number[], colour: Colour) {
    const path: number[] = []
    let gone = 0
    for (let i = 2; i < track.length; i += 2) {
      const [ax, ay, bx, by] = [track[i - 2], track[i - 1], track[i], track[i + 1]]
      const far = Math.hypot(bx - ax, by - ay) || 1
      const [nx, ny] = [-(by - ay) / far, (bx - ax) / far]
      for (const side of [1, -1])
        for (const [x, y, at] of [[ax, ay, gone], [bx, by, gone + far]])
          for (const across of [0, 1]) path.push(x + nx * side * across * 0.11, y + ny * side * across * 0.11, across * 0.8, at * 0.45, 0.8)
      gone += far
    }
    return { ...upload(new Float32Array(path.slice(-MOST * FLOATS))), corners: Math.min(MOST, path.length / FLOATS), colour }
  }

  /** The other one shows for a moment, where they were just then. After that they could be anywhere. */
  function spotted(x: number, y: number) {
    rival.seen = 1
    rival.glimpse = { x, y }
  }

  /** A noise the other person made. A ping carries through the whole maze, and the rest only so far. Whoever hunts only sees where a wall was hit. */
  function hear(what: Noise, x: number, y: number, force: number) {
    if (over) return
    const far = Math.hypot(x - you.x, y - you.y)
    const at = { x: x - you.x, y: y - you.y }
    if (what === 'crystal') {
      crystals[force].found = true
      if (!hunts) calls.push({ x, y, at: clock, colour: BLUE })
    } else if (what === 'ping') {
      if (!hunts) {
        send(x, y, clock, { fade: memory, colour: theirs() })
        origins.set(pulses[pulses.length - 1], [x, y])
        calls.push({ x, y, at: clock, colour: theirs() })
      }
    } else if (far > (what === 'bump' ? 3 + 10 * force : hunts ? 2.5 : 4.5)) return
    else if (what === 'bump') {
      send(x, y, clock, { rays: 420, bounces: 2, reach: 2.4, power: 0.75 * force, fade: 0.8, colour: EMBER })
      origins.set(pulses[pulses.length - 1], [x, y])
      calls.push({ x, y, at: clock, colour: EMBER })
      spotted(x, y)
    } else if (!hunts && kind !== 'race') send(x, y, clock, { rays: 200, bounces: 1, reach: 1.3, power: 0.5, fade: 0.7, colour: RED, wave: false })
    if (calls.length > 12) calls.shift()
    duel!.heard(what, at, force)
  }

  const lose = (event: Event) => {
    event.preventDefault()
    ready = false
  }
  const restore = () => {
    // The card forgot everything. Old rings have faded by now, so only the tools are rebuilt.
    pulses.length = 0
    wholeMaze = null
    trails = []
    setUp()
  }
  canvas.addEventListener('webglcontextlost', lose)
  canvas.addEventListener('webglcontextrestored', restore)
  setUp()

  const stop = eachFrame((passed) => {
    const dt = paused ? 0 : passed
    clock += dt
    // One look round to begin with. It doesn't count, and nothing hears it.
    if (!opened && clock > 0.7) {
      opened = true
      if (!pings) shout()
    }
    // Walk
    let [dx, dy] = [stick.dx, stick.dy]
    for (const key of keys) {
      dx += directions[key][0]
      dy += directions[key][1]
    }
    const push = Math.hypot(dx, dy)
    if (push > 1) [dx, dy] = [dx / push, dy / push]
    // Shift creeps: slow, but touching a wall makes no sound.
    if (creeping) [dx, dy] = [dx * 0.42, dy * 0.42]
    // On foot, somebody who hunts is a little faster.
    const walk = clock < dazed ? 0 : hunts ? WALK * 1.1 : WALK
    leaning = Math.max(0, leaning - dt)
    if (!over && walk && push > 0.02) {
      if (begun < 0) begun = clock
      const [ox, oy] = [you.x, you.y]
      const [wx, wy] = [ox + dx * walk * dt, oy + dy * walk * dt]
      const [nx, ny, touched] = settle(maze, wx, wy, SIZE)
      const went = Math.hypot(nx - ox, ny - oy)
      you.x = nx
      you.y = ny
      walked += went
      const pace = Math.hypot(dx, dy)
      if (touched && dt && went < walk * dt * pace * 0.45) {
        const back = Math.hypot(nx - wx, ny - wy) || 1
        if (!leaning && pace > 0.45) knock((nx - wx) / back, (ny - wy) / back, clamp(pace))
        // Pushing on against the same wall makes no more noise.
        leaning = 0.25
      }
      if (walked > 0.4) {
        walked = 0
        foot = -foot
        send(you.x, you.y, clock, { rays: 240, bounces: 1, reach: 1.7, power: 0.34, fade: 0.8, wave: false })
        tell.step(foot * 0.25)
      }
      if (Math.hypot(you.x - track[track.length - 2], you.y - track[track.length - 1]) > 0.14) track.push(you.x, you.y)
      crystals.forEach((crystal, i) => {
        if (!gathers || crystal.found || Math.hypot(you.x - crystal.x, you.y - crystal.y) > 0.36) return
        crystal.found = true
        crystal.rings.push(clock)
        send(crystal.x, crystal.y, clock, { rays: 420, bounces: 3, reach: 5, power: 0.6, fade: 1.2, colour: BLUE })
        origins.set(pulses[pulses.length - 1], [crystal.x, crystal.y])
        tell.crystal(left())
        duel?.made('crystal', crystal.x, crystal.y, i)
        // The last one opens the door, which says so.
        if (!left()) nextPulse = clock + 0.5
      })
      if (seeks && Math.hypot(you.x - maze.exit[0], you.y - maze.exit[1]) < 0.42) {
        if (!left() && duel) duel.escaped()
        else if (!left()) finish('out')
        else if (clock - turned > 3) {
          turned = clock
          tell.locked()
        }
      }
    }

    if (duel) {
      duel.moved(you.x, you.y, creeping || push < 0.45)
      const [ox, oy] = [rival.x, rival.y]
      rival.x = ease(rival.x, rival.toX, 14, dt)
      rival.y = ease(rival.y, rival.toY, 14, dt)
      if (clock > looking) rival.seen = ease(rival.seen, 0, 0.7, dt)
      rival.walked += Math.hypot(rival.x - ox, rival.y - oy)
      if (rival.walked > 0.5) {
        rival.walked = 0
        if (!rival.creeping) hear('step', rival.x, rival.y, 1)
      }
      if (Math.hypot(rival.x - rival.track[rival.track.length - 2], rival.y - rival.track[rival.track.length - 1]) > 0.14) rival.track.push(rival.x, rival.y)
      if (!over && dt && kind !== 'race' && (kind === 'hunt' || (hunts && clock > dazed)) && Math.hypot(rival.x - you.x, rival.y - you.y) < 0.44 && clearView(you.x, you.y, rival.x, rival.y)) duel.touched()
    }

    // An ember beats like a heart, and faster as it burns down.
    if (duel?.heat && !over && dt) {
      const before = heart
      heart += dt * (0.9 + 3.6 * duel.heat() ** 2)
      if (Math.floor(heart) > Math.floor(before)) duel.throb?.(hunts ? { x: 0, y: 0 } : { x: rival.x - you.x, y: rival.y - you.y })
    }

    // The timer starts with your first step or ping, and begins again every time it runs out.
    if (tell.watch && hunters.length && begun >= 0 && !over) {
      const { every } = tell.watch
      const gone = clock - begun
      const times = Math.floor(gone / every)
      if (times > seen.times) {
        seen.times = times
        exposed()
        tell.watch.seen()
        for (const hunter of hunters) hunter.hears = { cell: cellOf(you.x, you.y), at: clock }
      }
      const left = Math.ceil(every - (gone % every))
      if (left !== seen.left) tell.watch.left((seen.left = left))
    }

    // The door hums, and lights whatever is close to it.
    if (clock > nextPulse && (seeks || (over && kind === 'hunt'))) {
      nextPulse = clock + 2.4
      send(maze.exit[0], maze.exit[1], clock, { rays: 300, bounces: 2, reach: 3.1, power: over === 'out' ? 0.3 : left() ? 0.2 : 0.62, fade: 1.3, colour: GOLD })
      origins.set(pulses[pulses.length - 1], maze.exit)
    }

    // Whatever sleeps in here walks to the last thing it heard.
    for (const hunter of over ? [] : hunters) {
      hunter.seen = ease(hunter.seen, 0, 0.7, dt)
      if (hunter.hears && clock >= hunter.hears.at) {
        const asleep = hunter.goal < 0 || hunter.steps[cellOf(hunter.x, hunter.y)] === 0
        hunter.goal = hunter.hears.cell
        hunter.steps = flood(maze, hunter.goal)
        hunter.hears = null
        if (asleep) {
          hunter.woke = clock
          hunter.seen = 1
          tell.wake({ x: hunter.x - you.x, y: hunter.y - you.y })
        }
      }
      const cell = cellOf(hunter.x, hunter.y)
      if (hunter.goal >= 0 && hunter.steps[cell] >= 0 && clock - hunter.woke > 0.7) {
        let aim: [number, number] = [hunter.x, hunter.y]
        if (hunter.steps[cell] === 0) {
          // It has arrived. If you're still in reach, that's that.
          aim = clearView(hunter.x, hunter.y, you.x, you.y) && Math.hypot(you.x - hunter.x, you.y - hunter.y) < 0.9 ? [you.x, you.y] : [(cell % maze.wide) + 0.5, Math.floor(cell / maze.wide) + 0.5]
        } else {
          const x = cell % maze.wide
          const options = [x + 1 < maze.wide && !maze.right[cell] ? cell + 1 : -1, x > 0 && !maze.right[cell - 1] ? cell - 1 : -1, cell + maze.wide < maze.wide * maze.high && !maze.below[cell] ? cell + maze.wide : -1, cell >= maze.wide && !maze.below[cell - maze.wide] ? cell - maze.wide : -1]
          const next = options.find((other) => other >= 0 && hunter.steps[other] === hunter.steps[cell] - 1) ?? cell
          aim = [(next % maze.wide) + 0.5, Math.floor(next / maze.wide) + 0.5]
        }
        const [ax, ay] = [aim[0] - hunter.x, aim[1] - hunter.y]
        const far = Math.hypot(ax, ay)
        if (far > 0.02) {
          const go = Math.min(far, hunter.pace * dt)
          const [hx, hy] = settle(maze, hunter.x + (ax / far) * go, hunter.y + (ay / far) * go, 0.15)
          hunter.walked += Math.hypot(hx - hunter.x, hy - hunter.y)
          hunter.x = hx
          hunter.y = hy
          if (hunter.walked > 0.5) {
            hunter.walked = 0
            send(hunter.x, hunter.y, clock, { rays: 200, bounces: 1, reach: 1.3, power: 0.5, fade: 0.7, colour: RED, wave: false })
            tell.stalk({ x: hunter.x - you.x, y: hunter.y - you.y })
          }
        }
      }
      if (Math.hypot(hunter.x - you.x, hunter.y - you.y) < 0.36) {
        finish('caught')
        break
      }
    }
    let closest: Heard | null = null
    for (const { x, y } of hunters) if (!closest || Math.hypot(x - you.x, y - you.y) < Math.hypot(closest.x, closest.y)) closest = { x: x - you.x, y: y - you.y }
    if (duel && !hunts && kind !== 'race') closest = { x: rival.x - you.x, y: rival.y - you.y }
    tell.frame({ x: maze.exit[0] - you.x, y: maze.exit[1] - you.y }, closest)

    if (!ready) return
    // The camera stays with you, then pulls back to show where you've been.
    const close = clamp(Math.sqrt(width * height) / 8.6, 66, 150)
    // At the end the whole maze sits between the bar at the top and the panel at the bottom.
    const [bar, panel] = [64, duel ? (height < 480 ? 12 : Math.min(height * 0.6, kind === 'hunt' ? 480 : 430)) : height < 480 ? 92 : 212]
    // On a phone held sideways, two people get their words beside the maze.
    const beside = duel && height < 480 ? 0.5 : 1
    const whole = Math.min((width * beside - 48) / maze.wide, (height - bar - panel) / maze.high)
    const done = over === 'out' ? 1 : 0
    // A look at the other one takes in both of you, however far away they are.
    const glancing = clock < looking && !over
    const [gapX, gapY] = [Math.abs(rival.glimpse.x - you.x), Math.abs(rival.glimpse.y - you.y)]
    const both = Math.min(close, (width - 110) / (gapX || 1), (height - (height < 480 ? 150 : 260)) / (gapY || 1))
    const aim = glancing ? { x: (you.x + rival.glimpse.x) / 2, y: (you.y + rival.glimpse.y) / 2 } : done ? { x: maze.wide / 2 + (width * (1 - beside)) / 2 / whole, y: maze.high / 2 + (panel - bar) / 2 / whole } : you
    const rate = still ? 40 : done ? 2.6 : 7
    look.x = ease(look.x, aim.x, rate, dt)
    look.y = ease(look.y, aim.y, rate, dt)
    look.zoom = look.zoom ? ease(look.zoom, done ? whole : glancing ? both : close, still ? 40 : glancing ? 7 : 2.4, dt) : close
    const [sx, sy] = [(2 * look.zoom) / width, (-2 * look.zoom) / height]
    // A knock shakes the picture, away from the wall and back.
    jolt = ease(jolt, 0, 7, dt)
    const last = knocks[knocks.length - 1]
    const shake = still || !last ? 0 : jolt * 0.07 * Math.cos((clock - last.at) * 42)
    const view = [sx, sy, -(look.x + shake * (last?.nx ?? 0)) * sx, -(look.y + shake * (last?.ny ?? 0)) * sy] as const

    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0.0196, 0.0235, 0.0275, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(walls)
    gl.uniform4f(uniform(walls, 'wall', 'view'), ...view)
    const dim = over === 'caught' ? 0.3 : 1
    for (const pulse of pulses) {
      gl.uniform1f(uniform(walls, 'wall', 'front'), (clock - pulse.begun) * SPEED)
      gl.uniform1f(uniform(walls, 'wall', 'fade'), pulse.fade)
      gl.uniform3f(uniform(walls, 'wall', 'colour'), pulse.colour[0] * dim, pulse.colour[1] * dim, pulse.colour[2] * dim)
      gl.bindVertexArray(pulse.array)
      gl.drawElements(gl.TRIANGLES, (Math.min(pulse.corners, MOST) / 4) * 6, gl.UNSIGNED_SHORT, 0)
    }
    if (over === 'out') {
      gl.uniform1f(uniform(walls, 'wall', 'fade'), 400)
      const parts = [...(wholeMaze ? [{ ...wholeMaze, colour: BONE, speed: SPEED * 0.8 }] : []), ...trails.map((one) => ({ ...one, speed: SPEED * 1.1 }))]
      for (const { colour, speed, ...part } of parts) {
        gl.uniform1f(uniform(walls, 'wall', 'front'), still ? 999 : (clock - ended) * speed)
        gl.uniform3f(uniform(walls, 'wall', 'colour'), ...colour)
        gl.bindVertexArray(part.array)
        gl.drawElements(gl.TRIANGLES, (Math.min(part.corners, MOST) / 4) * 6, gl.UNSIGNED_SHORT, 0)
      }
    }

    gl.useProgram(soft)
    gl.uniform4f(uniform(soft, 'soft', 'view'), ...view)
    gl.bindVertexArray(waveArray)
    gl.bindBuffer(gl.ARRAY_BUFFER, waveBuffer)
    for (const pulse of pulses) {
      const front = (clock - pulse.begun) * SPEED
      if (!pulse.wave || front > pulse.reach) continue
      const corners = ring(pulse, front, origins.get(pulse) ?? [0, 0])
      if (!corners) continue
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, waves.subarray(0, corners * WAVE))
      gl.uniform3f(uniform(soft, 'soft', 'colour'), ...pulse.colour)
      gl.drawElements(gl.TRIANGLES, (corners / 4) * 6, gl.UNSIGNED_SHORT, 0)
      if (!over && pulse.mine)
        for (const hunter of duel ? [rival] : hunters) {
          const [ox, oy] = origins.get(pulse) ?? [0, 0]
          const far = Math.hypot(hunter.x - ox, hunter.y - oy)
          if (far < front && far > front - SPEED * dt * 1.5 && clearView(ox, oy, hunter.x, hunter.y)) {
            hunter.seen = 1
            if (duel) spotted(hunter.x, hunter.y)
          }
        }
    }
    for (let i = pulses.length - 1; i >= 0; i--) if (clock - pulses[i].begun > pulses[i].reach / SPEED + pulses[i].fade * 4) drop(pulses.splice(i, 1)[0])

    gl.useProgram(dots)
    gl.uniform4f(uniform(dots, 'dot', 'view'), ...view)
    gl.bindVertexArray(quad)
    const dot = (x: number, y: number, size: number, [r, g, b]: Colour, core: number, glow: number, light = 1) => {
      gl.uniform3f(uniform(dots, 'dot', 'place'), x, y, size)
      gl.uniform2f(uniform(dots, 'dot', 'shape'), core, glow)
      gl.uniform3f(uniform(dots, 'dot', 'colour'), r * light, g * light, b * light)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    /** Somebody else: a round body, with eyes if they hunt. */
    const body = (x: number, y: number, colour: Colour, light: number, size: number) => {
      dot(x, y, size, colour, 0.26, 0.55, light)
      if (colour === RED) for (const side of [-0.055, 0.055]) dot(x + side, y - 0.04, 0.05, [1, 0.9, 0.8], 0.5, 0, light)
    }
    const breath = still ? 0.5 : 0.5 + 0.5 * Math.sin(clock * 2.6)
    const plain = over === 'out' || clearView(you.x, you.y, ...maze.exit)
    const flash = Math.exp(-(clock - (nextPulse - 2.4)) * 1.6) * Number(clock > 2.2)
    const shut = left() ? 0.4 : 1
    if (seeks || (over && kind === 'hunt')) dot(...maze.exit, 0.75, GOLD, left() ? 0.1 : 0.16, 0.5 + breath * 0.3, shut * Math.max(plain ? 0.9 : 0, flash * 0.9))
    if (over === 'out') for (const [x, y] of spots) dot(x, y, 0.34, voice(), 0.14, 0.3, 0.5 * clamp((clock - ended - 0.8) * 2))
    for (const crystal of gathers || over ? crystals : []) {
      const close = clamp(1.7 - Math.hypot(crystal.x - you.x, crystal.y - you.y)) * Number(clearView(you.x, you.y, crystal.x, crystal.y))
      crystal.lit = ease(crystal.lit, 0, 0.9, dt)
      // One that's out of sight answers from the edge of the screen.
      const [half, tall] = [width / 2 / look.zoom - 0.5, height / 2 / look.zoom - (height < 480 ? 0.7 : 1.1)]
      const [cx, cy] = over ? [crystal.x, crystal.y] : [clamp(crystal.x, look.x - half, look.x + half), clamp(crystal.y, look.y - tall, look.y + tall)]
      for (const at of crystal.rings) {
        const age = clock - at
        if (age >= 0 && age < dt * 1.5) crystal.lit = 1
        if (age >= 0 && age < 1.1) dot(cx, cy, 0.2 + age * 1.5, BLUE, -0.82, 0.12, 0.8 * (1 - age / 1.1) ** 2)
      }
      crystal.rings = crystal.rings.filter((at) => clock - at < 1.2)
      const light = crystal.found ? 0 : Math.max(crystal.lit * 0.85, close, over === 'out' ? 0.5 : 0)
      if (light > 0.01) dot(cx, cy, 0.5, BLUE, 0.17, 0.5 + breath * 0.25, light)
    }
    for (const hunter of over === 'out' ? [] : hunters) {
      const near = clamp(1.5 - Math.hypot(hunter.x - you.x, hunter.y - you.y)) * Number(clearView(you.x, you.y, hunter.x, hunter.y))
      const light = Math.max(hunter.seen, near, over === 'caught' ? 1 : 0)
      if (light > 0.01) {
        body(hunter.x, hunter.y, RED, light, 0.62)
      }
      // It heard that.
      const age = clock - hunter.woke
      if (age < 1.3) for (const wait of [0, 0.22, 0.44]) if (age > wait) dot(hunter.x, hunter.y, 0.3 + (age - wait) * 1.5, RED, -0.86, 0.1, 0.95 * clamp(1 - (age - wait) / 0.85) ** 1.5)
    }
    if (duel) {
      const [half, tall] = [width / 2 / look.zoom - 0.5, height / 2 / look.zoom - (height < 480 ? 0.7 : 1.1)]
      for (const { x, y, at, colour } of over ? [] : calls) {
        const age = clock - at
        if (age > 1.5) continue
        const [cx, cy] = [clamp(x, look.x - half, look.x + half), clamp(y, look.y - tall, look.y + tall)]
        // From somewhere else, it glows at the edge on the side it came from.
        if (cx !== x || cy !== y) dot(cx, cy, 0.9, colour, 0.04, 0.8, clamp(1 - age / 1.5))
        for (const wait of [0, 0.2]) if (age > wait) dot(cx, cy, 0.25 + (age - wait) * 1.3, colour, -0.86, 0.1, 0.9 * clamp(1 - (age - wait) / 1.2) ** 1.5)
      }
      const near = clamp(1.6 - Math.hypot(rival.x - you.x, rival.y - you.y)) * Number(clearView(you.x, you.y, rival.x, rival.y))
      const light = over ? 1 : hunts ? rival.seen : Math.max(rival.seen, near)
      const { x, y } = hunts && !over ? rival.glimpse : rival
      if (light > 0.01) body(x, y, theirs(), light, 0.62)
      if (duel.heat && !over) {
        // The ember itself, on whoever has it.
        const beat = still ? 0.5 : (1 - (heart % 1)) ** 2
        const glow = hunts ? 1 : light
        const holder = hunts ? you : rival
        if (glow > 0.01) dot(holder.x, holder.y, 0.7 + beat * 0.5, EMBER, 0.05, 0.5 + beat * 0.6, glow)
      }
    }
    const rested = clamp((clock - lastPing) / 0.45)
    if (hunts) body(you.x, you.y, RED, clock < dazed ? 0.5 : 0.95, 0.56 + (1 - rested) * 0.08)
    else dot(you.x, you.y, 0.5, BONE, 0.2 + (1 - rested) * 0.05, 0.3 + breath * 0.08, over === 'caught' ? 0.4 : 0.95)
    // Rings close in on you when you're seen.
    for (const wait of [0, 0.16, 0.32]) {
      const age = (clock - seen.at - wait) / 0.7
      if (age > 0 && age < 1 && !over) dot(you.x, you.y, 0.3 + 1.5 * (1 - age) ** 2, RED, -0.88, 0.1, 0.95 * Math.sin(age * Math.PI))
    }
    // Knocks go on top of everything: a flash on the wall, rings, and chips of stone.
    for (const { x, y, nx, ny, at, force } of knocks) {
      const age = clock - at
      if (age > 0.9) continue
      dot(x, y, 0.55, EMBER, 0.05, 1.1, force * clamp(1 - age / 0.3) ** 2)
      for (const wait of [0, 0.09, 0.18]) if (age > wait) dot(x, y, 0.08 + (age - wait) * 1.7, EMBER, -0.88, 0.1, 1.1 * force * clamp(1 - (age - wait) / 0.55) ** 1.6)
      if (!still)
        for (let i = 0; i < 9; i++) {
          const turn = Math.atan2(ny, nx) + (((i * 0.618) % 1) - 0.5) * 2.7
          const go = (0.24 + ((i * 0.37) % 1) * 0.5) * (1 - Math.exp(-age * 7)) * force
          dot(x + Math.cos(turn) * go, y + Math.sin(turn) * go, 0.045, [1, 0.8, 0.55], 0.5, 0.2, clamp(1 - age / 0.7))
        }
    }
    gl.bindVertexArray(null)
  })

  let met = false
  return {
    rival(x, y, creeping) {
      Object.assign(rival, { toX: x, toY: y, creeping })
      // The first time, they're simply there.
      if (!met) Object.assign(rival, { x, y, track: [x, y] })
      met = true
    },
    turn(next, seconds) {
      if (next && !hunts) dazed = clock + seconds
      hunts = next
      rival.seen = 0
    },
    hear,
    glance() {
      if (over) return false
      if (hunts) {
        looking = clock + GLANCE
        spotted(rival.x, rival.y)
        calls.push({ x: rival.x, y: rival.y, at: clock, colour: BONE })
        send(rival.x, rival.y, clock, { rays: 420, bounces: 2, reach: 2.6, power: 0.8, fade: 1.2, colour: BONE, wave: false })
      } else exposed()
      return true
    },
    end() {
      if (!over) finish('out')
    },
    ping,
    pause(next) {
      paused = next
      if (next) forget()
    },
    dispose() {
      stop()
      unfit()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('webglcontextlost', lose)
      canvas.removeEventListener('webglcontextrestored', restore)
      removeEventListener('keydown', keyDown)
      removeEventListener('keyup', keyUp)
      removeEventListener('blur', forget)
      for (const part of [...pulses, ...trails, wholeMaze]) if (part) drop(part)
      for (const remove of made) remove()
    },
  }
}
