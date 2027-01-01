import { useCallback, useEffect, useRef, useState } from 'react'
import { clamp } from '../kit/maths.ts'
import { digForTwo } from '../maze.ts'
import { createScene, type Noise, type Scene } from '../scene.ts'
import * as sound from '../sound.ts'
import { Watch } from '../Watch.tsx'
import { rulesOf } from './glance.ts'
import { beginsAt, type Playing } from './rooms/game.ts'
import { facing, type Move, type Room, type Seat } from './rooms/room.ts'
import { useNow } from './rooms/useNow.ts'

/** How long a hunt or a race lasts, in milliseconds. */
const LIMIT = 150000
/** Crystals to win a race: more than half of them. */
const ENOUGH = 3
/** An ember that has just been passed on is too hot to walk with, for this many seconds. */
const DAZED = 2.2
/** How long an ember burns. Nobody is told, but it beats faster towards the end. */
const burns = (seed: number) => 45000 + (seed % 40001)

const said = (what: Noise | 'pass', x: number, y: number, force: number) => `${what} ${x.toFixed(2)} ${y.toFixed(2)} ${force.toFixed(2)}`
function read(what: string): [Noise | 'pass', number, number, number] {
  const [kind, ...numbers] = what.split(' ')
  const [x, y, force] = numbers.map(Number)
  return [kind as Noise | 'pass', x, y, force]
}

/** Who picked up which crystal. If both say so, the first one has it. */
function gathered(moves: readonly Move[]) {
  const who = new Map<number, Seat>()
  for (const { by, what } of moves) {
    const [kind, , , which] = read(what)
    if (kind === 'crystal' && !who.has(which)) who.set(which, by)
  }
  return who
}

function Clock({ room, ends, hidden, over, onLate }: { room: Room; ends: number; hidden: boolean; over: boolean; onLate: () => void }) {
  const late = useNow(room, 200) - ends
  useEffect(() => {
    // A moment of grace, for a last step that's still on its way.
    if (late > 600 && !over) onLate()
  }, [late, over, onLate])
  if (hidden) return null
  const left = Math.ceil(Math.max(0, -late) / 1000)
  return <p className={left <= 20 ? 'count hurry' : 'count'}>{`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}</p>
}

/** How long until the hunter sees the runner again. Gone when that won't happen any more. */
function Glances({ room, begins, ends, every, hunter }: { room: Room; begins: number; ends: number; every: number; hunter: boolean }) {
  const gone = Math.max(0, useNow(room, 200) - begins)
  const next = (Math.floor(gone / every) + 1) * every
  if (begins + next >= ends) return null
  return <Watch says={hunter ? 'You see them in' : 'Seen in'} seconds={Math.ceil((next - gone) / 1000)} />
}

/** One maze, two people in the dark. They hunt, race for crystals, or pass on an ember before it burns out. */
export function Hunt({ room, round, over, other }: Playing) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stick = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene>(null)
  const { match, seed, first } = round
  const { me } = room
  const { kind, every } = rulesOf(round.mode)
  const [maze] = useState(() => digForTwo(seed, kind))
  const all = maze.crystals.length
  const [moves, setMoves] = useState<readonly Move[]>([])
  const [shut, setShut] = useState(false)
  const [dark, setDark] = useState(false)
  const [heard, setHeard] = useState(false)
  const [walked, setWalked] = useState(false)
  /** The hunter has just seen the runner. */
  const [glanced, setGlanced] = useState(false)
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches)
  const begins = beginsAt(round)
  const ends = begins + (kind === 'ember' ? burns(seed) : LIMIT)

  const taken = [...gathered(moves).values()]
  const left = all - taken.length
  const mine = taken.filter((seat) => seat === me).length
  const theirs = taken.length - mine
  const passes = moves.filter(({ what }) => what.startsWith('pass')).length
  /** Whoever hunts: the same one all along, or the one with the ember. */
  const holder = passes % 2 ? first : facing(first)
  const hunter = kind !== 'race' && holder === me

  useEffect(() => {
    let steps = 0
    let asked = 0
    let place = ''
    let told = 0
    let passed = 0
    const begun = first !== me && kind !== 'race'
    const claim = (go: () => void) => {
      if (performance.now() - asked < 500) return
      asked = performance.now()
      go()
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
          // The hum would give the door away, and only a hunt has one.
          around.exit = kind === 'hunt' && !begun ? exit : { x: 99, y: 0 }
          around.hunter = near
        },
        out() {},
        caught() {},
      },
      {
        kind,
        second: first !== me,
        hunter: begun,
        heat: kind === 'ember' ? () => clamp((room.now() - begins) / (ends - begins)) : undefined,
        throb: sound.throb,
        moved(x, y, creeping) {
          const now = performance.now()
          const next = `${match} ${x.toFixed(2)} ${y.toFixed(2)} ${creeping ? 1 : 0}`
          if (next === place || now - told < 95) return
          place = next
          told = now
          room.say(next)
        },
        made(what, x, y, force) {
          if (what === 'crystal') room.move(said(what, x, y, force), `c${force}`)
          else if (what !== 'step') room.move(said(what, x, y, force))
        },
        heard(what, at, force) {
          if (what === 'ping') sound.call(at, kind !== 'race' && !(passed % 2 ? !begun : begun))
          else if (what === 'bump') sound.thud(at, force)
          else if (what === 'crystal') sound.chime(at, force, 0)
          else if (kind === 'race' || (passed % 2 ? !begun : begun)) sound.tread(at)
          else sound.stalk(at)
          if (what !== 'step') setHeard(true)
        },
        touched() {
          if (kind === 'ember') claim(() => room.move(said('pass', 0, 0, passed), `p${passed}`))
          else claim(() => room.finish(facing(first), 'caught'))
        },
        escaped: () => claim(() => room.finish(first, 'out')),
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
    // Both count from the same moment, so the runner is told just when the hunter looks.
    let look = 0
    let blink = 0
    const lookOut = (n: number) => {
      const at = begins + n * every
      if (!every || at >= ends) return
      look = window.setTimeout(() => {
        if (made.glance()) {
          sound.seen()
          setGlanced(true)
          clearTimeout(blink)
          blink = window.setTimeout(() => setGlanced(false), 2600)
        }
        lookOut(Math.max(n, Math.floor((room.now() - begins) / every)) + 1)
      }, at - room.now())
    }
    lookOut(Math.max(0, Math.floor((room.now() - begins) / every)) + 1)
    const known = new Set<string>()
    const still = room.watchMoves(match, (list) => {
      for (const { key, by, what, at } of list) {
        if (known.has(key)) continue
        known.add(key)
        const [noise, ...where] = read(what)
        // Coming back after a reload, only what's been found or passed on still matters.
        const ago = room.now() - at
        const old = ago > 3000
        if (noise === 'pass') {
          passed++
          made.turn(passed % 2 ? !begun : begun, Math.max(0, DAZED - Math.max(0, ago) / 1000))
          if (!old) sound.flare()
        } else if (noise === 'crystal' ? by !== me || old : by !== me && !old) made.hear(noise, ...where)
      }
      setMoves(list)
    })
    const deaf = room.hear((what) => {
      const [from, x, y, creeping] = what.split(' ').map(Number)
      if (from === match) made.rival(x, y, creeping === 1)
    })
    return () => {
      clearTimeout(start)
      clearTimeout(look)
      clearTimeout(blink)
      still()
      deaf()
      around.playing = false
      scene.current = null
      made.dispose()
    }
  }, [room, match, me, first, kind, maze, begins, ends, every])

  const late = useCallback(() => {
    if (kind === 'hunt') room.finish(facing(first), 'time')
    else if (kind === 'ember') room.finish(facing(holder), 'ember')
    else room.finish(mine === theirs ? 'draw' : mine > theirs ? me : facing(me), `most ${Math.max(mine, theirs)} ${Math.min(mine, theirs)}`)
  }, [room, kind, first, holder, me, mine, theirs])

  const ahead = kind !== 'race' ? null : mine >= ENOUGH ? me : theirs >= ENOUGH ? facing(me) : null
  const behind = Math.min(mine, theirs)
  useEffect(() => {
    if (ahead) room.finish(ahead, `most ${ENOUGH} ${behind}`)
  }, [ahead, behind, room])

  const won = over?.won
  useEffect(() => {
    if (!won) return
    sound.around.playing = false
    scene.current?.end()
    if (won === me) (kind === 'hunt' && first !== me ? sound.caught : sound.out)()
    else if (won !== 'draw') (kind === 'hunt' && first !== me ? sound.locked : sound.caught)()
  }, [won, me, first, kind])

  let hint = ''
  if (glanced) hint = hunter ? `${other} is there. Remember it.` : `${other} just saw where you are. Move.`
  else if (!walked) hint = touch ? 'Tap to ping. Hold and drag to walk.' : 'Press space to ping. Walk with the arrow keys.'
  else if (kind === 'race') hint = taken.length ? '' : 'Find the blue crystals. They ring back when you ping.'
  else if (kind === 'ember') hint = hunter ? `Touch ${other} to pass the ember on.` : passes ? `${other} has the ember now. Run.` : `${other} has the ember. Keep away.`
  else if (hunter) hint = !left ? `${other} has every crystal. The door is open.` : heard ? '' : `You can’t see ${other}, until they walk into a wall or your ping reaches them.`
  else if (shut && left) hint = `The door is locked. Find ${left === 1 ? 'the last crystal' : `${left} blue crystals`}.`
  else if (!left) hint = 'The door is open. It glows gold.'
  else if (left === all) hint = `Find ${all} blue crystals. They ring back when you ping.`

  const part = kind === 'race' ? `First to ${ENOUGH}` : kind === 'ember' ? (hunter ? 'You have the ember' : 'Keep away') : hunter ? 'Hunter' : 'Runner'
  const lost = won && won !== 'draw' && won !== me && !(kind === 'hunt' && hunter)

  return (
    <>
      <canvas ref={canvas} className="view" role="img" aria-label="A dark maze seen from above, lit for a moment by each ping" />
      <div className={lost ? 'blood shown' : 'blood'} aria-hidden="true" />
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
          {every > 0 && <Glances room={room} begins={begins} ends={ends} every={every} hunter={hunter} />}
          <div className="hud">
            <Clock room={room} ends={ends} hidden={kind === 'ember'} over={over !== null} onLate={late} />
            {all > 0 && (
              <p className="crystals">
                <span className="hush">{kind === 'race' ? `You have ${mine}, ${other} has ${theirs}` : `${taken.length} of ${all} crystals found`}</span>
                {Array.from({ length: all }, (_, i) => (
                  // In a race yours fill up from the left, and theirs from the right.
                  <svg key={i} viewBox="0 0 16 22" data-found={(kind === 'race' ? i < mine : i < taken.length) || undefined} data-theirs={(kind === 'race' && i >= all - theirs) || undefined} aria-hidden="true">
                    <path d="M8 1 15 8 8 21 1 8Z" />
                  </svg>
                ))}
              </p>
            )}
            <p className={hunter ? 'part hunts' : 'part'}>{part}</p>
          </div>
        </>
      )}
    </>
  )
}
