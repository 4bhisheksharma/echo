import { clamp, pick, seeded } from './kit/maths.ts'
import { bell, pad, semitone, tick } from './kit/instruments.ts'
import { hiss, loopNoise, place, play, setUpSound, tone, whenSoundStarts, type Desk } from './kit/sound.ts'
import { SPEED, type Heard } from './scene.ts'

// A cave: a long, dark tail behind everything.
setUpSound({ tail: 3.6, brightness: 0.22 })

/** Where the way out and the listener are, kept up to date by the scene. */
export const around: { exit: Heard; hunter: Heard | null; playing: boolean; shut: boolean } = { exit: { x: 9, y: 0 }, hunter: null, playing: false, shut: false }

const panOf = (x: number, y: number) => clamp(x / (Math.hypot(x, y) + 0.6), -1, 1) * 0.9

/** The ping, then every wall answering from its own side after its own delay. */
export function ping(count: number, echoes: Array<{ pan: number; far: number }>) {
  play((desk) => {
    const now = desk.ctx.currentTime + 0.01
    // Pings climb a slow scale, so a careful player hears a tune.
    const note = semitone([3, 5, 7, 10, 12, 10, 7, 5][(count + 7) % 8])
    tone(desk, { freq: note * 2, to: note * 1.94, gain: 0.17, attack: 0.002, decay: 0.24, when: now, room: 0.35 })
    tone(desk, { freq: note * 4.02, gain: 0.04, attack: 0.001, decay: 0.07, when: now })
    hiss(desk, { freq: 5200, q: 0.7, gain: 0.08, attack: 0.001, decay: 0.012, when: now, room: 0.2 })
    for (const { pan, far } of echoes) {
      // There and back again, at the speed you see the ring move.
      const when = now + (far * 2) / SPEED
      const loud = 0.13 / (0.7 + far * 0.55)
      tone(desk, { freq: note * 2 * (1 - far * 0.004), gain: loud, attack: 0.003, decay: 0.1 + far * 0.03, when, pan: pan * 0.95, room: 0.3 + clamp(far / 8) * 0.5 })
      hiss(desk, { freq: 4200 / (1 + far * 0.3), q: 1.1, gain: loud * 0.5, attack: 0.001, decay: 0.014, when, pan: pan * 0.95 })
    }
  })
}

export function step(pan: number) {
  play((desk) => {
    hiss(desk, { colour: 'brown', filter: 'lowpass', freq: 420 + Math.random() * 160, gain: 0.32, attack: 0.004, decay: 0.07, pan, room: 0.14 })
    hiss(desk, { freq: 2300 + Math.random() * 900, q: 0.6, gain: 0.014, attack: 0.006, decay: 0.05, pan, room: 0.12, when: desk.ctx.currentTime + 0.03 })
  })
}

/** You, against a stone wall: a thud, the knock of it, and the knock coming back from down the passage. */
export function bump(force: number, pan: number) {
  play((desk) => {
    const now = desk.ctx.currentTime + 0.005
    tone(desk, { freq: 132, to: 58, gain: 0.5 * force, attack: 0.002, decay: 0.2, when: now, pan: pan * 0.4, room: 0.35 })
    tone(desk, { freq: 305, to: 236, gain: 0.17 * force, attack: 0.002, decay: 0.1, when: now, pan: pan * 0.6, room: 0.5 })
    hiss(desk, { colour: 'pink', filter: 'lowpass', freq: 1500, to: 420, gain: 0.42 * force, attack: 0.002, decay: 0.08, when: now, pan: pan * 0.6, room: 0.4 })
    for (const [wait, loud, side] of [[0.19, 0.4, -0.7], [0.37, 0.24, 0.7], [0.62, 0.13, -0.3]]) {
      tone(desk, { freq: 214, to: 176, gain: 0.17 * loud * force, attack: 0.006, decay: 0.12, when: now + wait, pan: side, room: 0.9 })
      hiss(desk, { colour: 'pink', filter: 'lowpass', freq: 700, gain: 0.3 * loud * force, attack: 0.005, decay: 0.07, when: now + wait, pan: side, room: 0.9 })
    }
    // Bits of wall come down.
    for (let i = 0; i < 5; i++) hiss(desk, { freq: 1900 + Math.random() * 1500, q: 2, gain: 0.03 * force, attack: 0.002, decay: 0.03, when: now + 0.16 + Math.random() * 0.35, pan: pan * 0.7, room: 0.4 })
  })
}

/** It wakes: a long breath in, and a low growl. */
export function wake({ x, y }: Heard) {
  const far = Math.hypot(x, y)
  play((desk) => {
    const now = desk.ctx.currentTime + 0.02
    const loud = 0.62 / (0.9 + far * 0.24)
    const pan = panOf(x, y)
    hiss(desk, { colour: 'pink', freq: 300, to: 760, q: 1.4, gain: loud * 0.55, attack: 0.32, decay: 0.24, when: now, pan, room: 0.6 })
    for (const [freq, gain] of [[58, 0.5], [61.5, 0.4], [116, 0.16]]) tone(desk, { type: 'triangle', freq, to: freq * 0.76, gain: loud * gain, attack: 0.2, decay: 0.85, when: now + 0.36, pan, room: 0.6 })
    hiss(desk, { colour: 'brown', filter: 'lowpass', freq: 380, to: 160, gain: loud * 0.5, attack: 0.16, decay: 0.7, when: now + 0.38, pan, room: 0.6 })
  })
}

const glass = (desk: Desk, freq: number, gain: number, when: number, pan: number) => {
  for (const [part, share, decay] of [[1, 1, 1.9], [2.76, 0.22, 0.8], [5.4, 0.05, 0.3]]) tone(desk, { freq: freq * part, gain: gain * share, attack: 0.012, decay, when, pan, room: 0.85 })
}
const CRYSTALS = [10, 15, 19]

/** A crystal rings back when the ping reaches it. */
export function chime({ x, y }: Heard, which: number, wait: number) {
  play((desk) => glass(desk, semitone(CRYSTALS[which % 3]), 0.14 / (1 + Math.hypot(x, y) * 0.16), desk.ctx.currentTime + wait * 2, panOf(x, y)))
}

export function crystal(left: number) {
  play((desk) => {
    const now = desk.ctx.currentTime + 0.01
    ;[10, 14, 17, 22].forEach((note, i) => glass(desk, semitone(note), 0.09, now + i * 0.09, (i - 1.5) * 0.3))
    if (!left) pad(desk, [-14, -9, -5, 2].map(semitone), { gain: 0.05, length: 4, dark: 1300, room: 0.6 })
  })
}

/** The door doesn't move. */
export function locked() {
  play((desk) => {
    const now = desk.ctx.currentTime + 0.01
    for (const [i, freq] of [174, 146].entries()) tone(desk, { type: 'triangle', freq, to: freq * 0.97, gain: 0.16, attack: 0.01, decay: 0.26, when: now + i * 0.2, room: 0.5 })
  })
}

/** Something heavy taking a step, over there. */
export function stalk({ x, y }: Heard) {
  const far = Math.hypot(x, y)
  play((desk) => {
    const loud = 0.5 / (0.8 + far * 0.42)
    const pan = panOf(x, y)
    tone(desk, { freq: 66, to: 37, gain: loud * 0.8, attack: 0.005, decay: 0.26, pan, room: 0.25 + clamp(far / 10) * 0.4 })
    hiss(desk, { colour: 'pink', filter: 'lowpass', freq: 320 + 600 / (1 + far), gain: loud * 0.55, attack: 0.004, decay: 0.12, pan, room: 0.3 })
    hiss(desk, { freq: 1500, to: 700, q: 2.4, gain: loud * 0.1, attack: 0.05, decay: 0.2, pan, room: 0.3, when: desk.ctx.currentTime + 0.1 })
  })
}

export function caught() {
  play((desk) => {
    const now = desk.ctx.currentTime
    tone(desk, { type: 'sawtooth', freq: 74, to: 41, gain: 0.26, attack: 0.01, decay: 0.9, room: 0.5 })
    tone(desk, { type: 'sawtooth', freq: 78.5, to: 43, gain: 0.2, attack: 0.02, decay: 0.8, room: 0.4 })
    hiss(desk, { colour: 'pink', filter: 'lowpass', freq: 1900, to: 160, gain: 0.55, attack: 0.012, decay: 0.7, room: 0.5 })
    tone(desk, { freq: 52, to: 30, gain: 0.4, attack: 0.004, decay: 1.1, when: now + 0.03 })
  })
}

export function out() {
  play((desk) => {
    const now = desk.ctx.currentTime
    pad(desk, [-21, -14, -9, -5, 0].map(semitone), { gain: 0.045, length: 6, dark: 1500, room: 0.6 })
    ;[3, 7, 10, 15, 19, 22].forEach((note, i) => bell(desk, { freq: semitone(note), gain: 0.085 - i * 0.006, when: now + i * 0.13, pan: (i - 2.5) * 0.22, room: 0.6 }, 2.8, [1, 2, 3.01]))
  })
}

export const press = () => play((desk) => tick(desk, 0.9))

/** A drip somewhere in the dark: a drop, then the plink of the pool. */
function drip(desk: Desk) {
  const pan = Math.random() * 1.7 - 0.85
  const freq = pick(Math.random, [980, 1240, 1480, 1890])
  const when = desk.ctx.currentTime + 0.02
  tone(desk, { freq: freq * 0.72, to: freq, gain: 0.03, attack: 0.002, decay: 0.05, when, pan, room: 0.9, out: desk.bed })
  tone(desk, { freq: freq * 1.02, to: freq * 1.3, gain: 0.018, attack: 0.002, decay: 0.09, when: when + 0.07, pan, room: 1, out: desk.bed })
}

export function startSound() {
  return whenSoundStarts((desk) => {
    const { ctx } = desk
    const now = ctx.currentTime
    // The room itself: slow air, and a low note you feel more than hear.
    const air = loopNoise(desk, 'brown')
    const dark = ctx.createBiquadFilter()
    dark.type = 'lowpass'
    dark.frequency.value = 190
    const airLevel = ctx.createGain()
    airLevel.gain.setValueAtTime(0, now)
    airLevel.gain.linearRampToValueAtTime(0.16, now + 3)
    const drift = ctx.createOscillator()
    drift.frequency.value = 0.06
    const depth = ctx.createGain()
    depth.gain.value = 70
    drift.connect(depth).connect(dark.frequency)
    drift.start()
    air.connect(dark).connect(airLevel).connect(desk.bed)

    // The way out hums a warm fifth. It has a direction, and gets louder and clearer as you come closer.
    const hum = ctx.createGain()
    hum.gain.value = 0
    const veil = ctx.createBiquadFilter()
    veil.type = 'lowpass'
    veil.frequency.value = 300
    const side = ctx.createStereoPanner()
    const voices = [-21, -14, -9, -5].flatMap((note, i) =>
      [-4, 5].map((detune) => {
        const osc = ctx.createOscillator()
        osc.type = i > 1 ? 'triangle' : 'sawtooth'
        osc.frequency.value = semitone(note)
        osc.detune.value = detune
        const level = ctx.createGain()
        level.gain.value = [0.3, 0.26, 0.4, 0.34][i]
        osc.connect(level).connect(veil)
        osc.start()
        return osc
      }),
    )
    const swell = ctx.createGain()
    swell.gain.value = 0.8
    const beat = ctx.createOscillator()
    // One swell for every pulse of light from the door.
    beat.frequency.value = 1 / 2.4
    const beatDepth = ctx.createGain()
    beatDepth.gain.value = 0.2
    beat.connect(beatDepth).connect(swell.gain)
    beat.start()
    veil.connect(swell).connect(side).connect(hum)
    place(desk, hum, { out: desk.bed, room: 0.25 })

    // Whatever sleeps in here breathes.
    const breath = loopNoise(desk, 'pink')
    const throat = ctx.createBiquadFilter()
    throat.type = 'bandpass'
    throat.frequency.value = 210
    throat.Q.value = 1.6
    const lungs = ctx.createGain()
    lungs.gain.value = 0.5
    const rise = ctx.createOscillator()
    rise.frequency.value = 0.34
    const riseDepth = ctx.createGain()
    riseDepth.gain.value = 0.5
    rise.connect(riseDepth).connect(lungs.gain)
    rise.start()
    const breathSide = ctx.createStereoPanner()
    const near = ctx.createGain()
    near.gain.value = 0
    breath.connect(throat).connect(lungs).connect(breathSide).connect(near)
    place(desk, near, { out: desk.bed, room: 0.3 })

    const random = seeded(Math.floor(now * 1000) + 7)
    let wait = 2 + random() * 3
    const timer = setInterval(() => {
      const t = ctx.currentTime
      const { exit, hunter, playing, shut } = around
      const far = Math.hypot(exit.x, exit.y)
      hum.gain.setTargetAtTime(playing ? (0.34 / (1 + far * far * 0.09) + 0.012) * (shut ? 0.45 : 1) : 0, t, 0.12)
      veil.frequency.setTargetAtTime(240 + 1900 / (1 + far * 0.75), t, 0.12)
      side.pan.setTargetAtTime(panOf(exit.x, exit.y), t, 0.08)
      const gap = hunter ? Math.hypot(hunter.x, hunter.y) : 99
      near.gain.setTargetAtTime(hunter && playing ? 1.5 / (1 + gap * gap * 0.55) : 0, t, 0.12)
      if (hunter) breathSide.pan.setTargetAtTime(panOf(hunter.x, hunter.y), t, 0.08)
      wait -= 0.1
      if (wait < 0 && ctx.state === 'running') {
        wait = 2.5 + random() * 6
        drip(desk)
      }
    }, 100)

    return () => {
      clearInterval(timer)
      for (const node of [air, breath, drift, rise, beat, ...voices]) node.stop()
      for (const node of [airLevel, hum, near]) node.disconnect()
    }
  })
}

/** Somebody else's ping, from over there. A hunter's is low and rough. */
export function call({ x, y }: Heard, hunter: boolean) {
  const far = Math.hypot(x, y)
  play((desk) => {
    const loud = 0.3 / (1 + far * 0.16)
    const pan = panOf(x, y)
    const now = desk.ctx.currentTime + 0.01
    if (hunter) {
      for (const [freq, gain] of [[116, 0.8], [123, 0.6]]) tone(desk, { type: 'sawtooth', freq, to: freq * 0.72, gain: loud * gain * 0.7, attack: 0.02, decay: 0.6, when: now, pan, room: 0.7 })
      hiss(desk, { colour: 'pink', freq: 520, to: 260, q: 1.2, gain: loud, attack: 0.04, decay: 0.4, when: now, pan, room: 0.6 })
      return
    }
    tone(desk, { freq: semitone(12) * 2, to: semitone(12) * 1.94, gain: loud * 0.8, attack: 0.002, decay: 0.3, when: now, pan, room: 0.8 })
  })
}

/** Somebody is seen: two low notes like a slow bell, and a breath of air. */
export function seen() {
  play((desk) => {
    const now = desk.ctx.currentTime + 0.01
    for (const [i, note] of [-2, -9].entries()) tone(desk, { freq: semitone(note), gain: 0.2, attack: 0.03, decay: 1.1, when: now + i * 0.26, room: 0.7 })
    hiss(desk, { colour: 'pink', freq: 900, to: 340, q: 0.9, gain: 0.14, attack: 0.12, decay: 0.6, when: now, room: 0.6 })
  })
}

/** Somebody else walks into a wall. */
export function thud({ x, y }: Heard, force: number) {
  play((desk) => {
    const loud = (0.6 * force) / (1 + Math.hypot(x, y) * 0.25)
    const pan = panOf(x, y)
    tone(desk, { freq: 150, to: 66, gain: loud, attack: 0.002, decay: 0.2, pan, room: 0.6 })
    hiss(desk, { colour: 'pink', filter: 'lowpass', freq: 1200, to: 400, gain: loud * 0.7, attack: 0.002, decay: 0.09, pan, room: 0.6 })
  })
}

/** An ember glowing up once, close to you or over there. */
export function throb({ x, y }: Heard) {
  play((desk) => {
    const far = Math.hypot(x, y)
    const loud = 0.42 / (1 + far * far * 0.22)
    if (loud < 0.02) return
    const pan = panOf(x, y)
    tone(desk, { freq: 74, to: 46, gain: loud, attack: 0.012, decay: 0.24, pan, room: 0.35 })
    hiss(desk, { colour: 'pink', filter: 'lowpass', freq: 620, to: 260, gain: loud * 0.3, attack: 0.03, decay: 0.2, pan, room: 0.3 })
  })
}

/** An ember changes hands: a breath of fire. */
export function flare() {
  play((desk) => {
    const now = desk.ctx.currentTime + 0.01
    hiss(desk, { colour: 'pink', freq: 420, to: 1500, q: 0.8, gain: 0.34, attack: 0.09, decay: 0.42, when: now, room: 0.5 })
    tone(desk, { freq: 98, to: 147, gain: 0.26, attack: 0.05, decay: 0.45, when: now, room: 0.5 })
  })
}

/** Somebody else's shoes, close by. */
export function tread({ x, y }: Heard) {
  play((desk) => hiss(desk, { colour: 'brown', filter: 'lowpass', freq: 520, gain: 0.5 / (1 + Math.hypot(x, y) * 0.5), attack: 0.004, decay: 0.07, pan: panOf(x, y), room: 0.3 }))
}
