import { useEffect, useRef, useState } from 'react'
import { clamp } from '../kit/maths.ts'
import { digForTwo } from '../maze.ts'
import { createScene, type Noise, type Scene } from '../scene.ts'
import * as sound from '../sound.ts'
import { beginsAt, type Playing } from './rooms/game.ts'
import { facing, type Room, type Round } from './rooms/room.ts'
import { useNow } from './rooms/useNow.ts'

/** How long the runner has, in milliseconds. */
const LIMIT = 150000

const said = (what: Noise, x: number, y: number, force: number) => `${what} ${x.toFixed(2)} ${y.toFixed(2)} ${force.toFixed(2)}`
function read(what: string): [Noise, number, number, number] {
  const [kind, ...numbers] = what.split(' ')
  const [x, y, force] = numbers.map(Number)
  return [kind as Noise, x, y, force]
}

function Clock({ room, round, over }: { room: Room; round: Round; over: boolean }) {
  const now = useNow(room, 200)
  const late = now - beginsAt(round) - LIMIT
  const left = Math.ceil(clamp(-late, 0, LIMIT) / 1000)
  const runner = round.first
  useEffect(() => {
    // A moment of grace, for a last step that's still on its way.
    if (late > 600 && !over) room.finish(facing(runner), 'time')
  }, [late, over, room, runner])
  return <p className={left <= 20 ? 'count hurry' : 'count'}>{`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}</p>
}

/** One maze, two people in the dark: a runner looking for the way out, and a hunter looking for the runner. */
export function Hunt({ room, round, over, other }: Playing) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stick = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene>(null)
  const { match, seed, first } = round
  const hunter = first !== room.me
  const [maze] = useState(() => digForTwo(seed))
  const all = maze.crystals.length
  const [left, setLeft] = useState(all)
  const [shut, setShut] = useState(false)
  const [dark, setDark] = useState(false)
  const [heard, setHeard] = useState(false)
  const [walked, setWalked] = useState(false)
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches)
  const begins = beginsAt(round)

  useEffect(() => {
    let steps = 0
    let asked = 0
    let place = ''
    let told = 0
    const claim = (seat: typeof first, how: string) => {
      if (performance.now() - asked < 500) return
      asked = performance.now()
      room.finish(seat, how)
    }
    const { around } = sound
    around.shut = true
    const made = createScene(
      canvas.current!,
      maze,
      {
        ping: sound.ping,
        step(pan) {
          sound.step(pan)
          if (++steps === 6) setWalked(true)
        },
        bump: sound.bump,
        wake: sound.wake,
        stalk: sound.stalk,
        chime: sound.chime,
        crystal(now) {
          sound.crystal(now)
          around.shut = now > 0
          setLeft(now)
          setShut(false)
        },
        locked() {
          sound.locked()
          setShut(true)
        },
        stick(at) {
          const ring = stick.current
          if (!ring) return
          ring.hidden = !at
          if (!at) return
          ring.style.transform = `translate(${at.x}px, ${at.y}px)`
          ;(ring.firstElementChild as HTMLElement).style.transform = `translate(${at.dx * 26}px, ${at.dy * 26}px)`
        },
        frame(exit, near) {
          // The hum would give the door away.
          around.exit = hunter ? { x: 99, y: 0 } : exit
          around.hunter = near
        },
        out() {},
        caught() {},
      },
      {
        hunter,
        moved(x, y, creeping) {
          const now = performance.now()
          const next = `${match} ${x.toFixed(2)} ${y.toFixed(2)} ${creeping ? 1 : 0}`
          if (next === place || now - told < 95) return
          place = next
          told = now
          room.say(next)
        },
        made: (what, x, y, force) => what !== 'step' && room.move(said(what, x, y, force)),
        heard(what, at, force) {
          if (what === 'ping') sound.call(at, !hunter)
          else if (what === 'bump') sound.thud(at, force)
          else if (what === 'crystal') sound.chime(at, force, 0)
          else if (hunter) sound.tread(at)
          else sound.stalk(at)
          setHeard(true)
        },
        touched: () => claim(facing(first), 'caught'),
        escaped: () => claim(first, 'out'),
      },
    )
    scene.current = made
    setDark(!made)
    if (!made) return
    made.pause(true)
    const start = setTimeout(
      () => {
        made.pause(false)
        around.playing = true
      },
      Math.max(0, begins - room.now()),
    )
    const known = new Set<string>()
    const still = room.watchMoves(match, (moves) => {
      for (const { key, by, what, at } of moves) {
        if (known.has(key)) continue
        known.add(key)
        const noise = read(what)
        // Coming back after a reload, only what's been found still matters.
        const old = room.now() - at > 3000
        if (noise[0] === 'crystal' ? by !== room.me || old : by !== room.me && !old) made.hear(...noise)
      }
      setLeft(all - new Set(moves.map(({ what }) => read(what)).filter(([kind]) => kind === 'crystal').map(([, , , which]) => which)).size)
    })
    const deaf = room.hear((what) => {
      const [from, x, y, creeping] = what.split(' ').map(Number)
      if (from === match) made.rival(x, y, creeping === 1)
    })
    return () => {
      clearTimeout(start)
      still()
      deaf()
      around.playing = false
      scene.current = null
      made.dispose()
    }
  }, [room, match, first, hunter, maze, all, begins])

  const won = over?.won
  useEffect(() => {
    if (!won) return
    sound.around.playing = false
    scene.current?.end()
    if (won === room.me) (hunter ? sound.caught : sound.out)()
    else if (won !== 'draw') (hunter ? sound.locked : sound.caught)()
  }, [won, room, hunter])

  let hint = ''
  if (!walked) hint = touch ? 'Tap to ping. Hold and drag to walk.' : 'Press space to ping. Walk with the arrow keys.'
  else if (hunter) hint = !left ? `${other} has every crystal. The door is open.` : heard ? '' : `Listen for ${other}. Every ping and every bump gives them away.`
  else if (shut && left) hint = `The door is locked. Find ${left === 1 ? 'the last crystal' : `${left} blue crystals`}.`
  else if (!left) hint = 'The door is open. It glows gold.'
  else if (left === all) hint = `Find ${all} blue crystals. They ring back when you ping.`

  return (
    <>
      <canvas ref={canvas} className="view" role="img" aria-label="A dark maze seen from above, lit for a moment by each ping" />
      <div className={won && won !== 'draw' && won !== room.me && !hunter ? 'blood shown' : 'blood'} aria-hidden="true" />
      <div className="stick" ref={stick} hidden aria-hidden="true">
        <i />
      </div>
      {dark && (
        <div className="end">
          <h2>This maze needs WebGL</h2>
          <p>Your browser has it turned off, or doesn’t support it. Try an up-to-date Chrome, Safari, Firefox or Edge.</p>
        </div>
      )}
      {!over && !dark && (
        <>
          <p className="hint" aria-live="polite">
            <span key={hint}>{hint}</span>
          </p>
          <div className="hud">
            <Clock room={room} round={round} over={over !== null} />
            <p className="crystals">
              <span className="hush">{`${all - left} of ${all} crystals found`}</span>
              {Array.from({ length: all }, (_, i) => (
                <svg key={i} viewBox="0 0 16 22" data-found={i < all - left || undefined} aria-hidden="true">
                  <path d="M8 1 15 8 8 21 1 8Z" />
                </svg>
              ))}
            </p>
            <p className={hunter ? 'part hunts' : 'part'}>{hunter ? 'Hunter' : 'Runner'}</p>
          </div>
        </>
      )}
    </>
  )
}

