import { useEffect, useMemo, useRef, useState } from 'react'
import { Bar } from './kit/Bar.tsx'
import { Help } from './kit/Help.tsx'
import { Icon } from './kit/Icon.tsx'
import { recall, remember } from './kit/memory.ts'
import { share } from './kit/share.ts'
import { Sheet } from './kit/Sheet.tsx'
import { dig } from './maze.ts'
import { createScene, type Scene } from './scene.ts'
import * as sound from './sound.ts'
import { Watch } from './Watch.tsx'

type End = { how: 'out'; pings: number; seconds: number; before: number | null } | { how: 'caught' }

/** How often the things in the maze find out where you are, in seconds. */
const timers = [0, 30, 60]
const savedTimer = () => {
  const every = recall('timer', 0)
  return timers.includes(every) ? every : 0
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** A number in the address opens that level, so a maze can be shared. */
function asked() {
  const level = Number(location.hash.slice(1))
  return Number.isInteger(level) && level > 0 && level < 1000 ? level : null
}

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stick = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene>(null)
  const [game, setGame] = useState(() => ({ level: asked() ?? recall('level', 1), run: 0, every: savedTimer() }))
  const [every, setEvery] = useState(game.every)
  /** The same for the next level that starts, whether or not it could be saved. */
  const chosen = useRef(game.every)
  const [wait, setWait] = useState(game.every)
  const [exposed, setExposed] = useState(false)
  const [best, setBest] = useState(() => recall<Record<string, number>>('best', {}))
  const [reached, setReached] = useState(() => recall('reached', 1))
  const [pings, setPings] = useState(0)
  const [end, setEnd] = useState<End | null>(null)
  const [found, setFound] = useState(false)
  // Crystals still to find, and whether the door has just refused to open.
  const [left, setLeft] = useState(() => dig(game.level).crystals.length)
  const [shut, setShut] = useState(false)
  const [woken, setWoken] = useState(false)
  const crystals = useMemo(() => dig(game.level).crystals.length, [game.level])
  // Nobody is looking for you on the first levels, so there's no timer either.
  const hunted = useMemo(() => dig(game.level).dens.length > 0, [game.level])
  // What the visitor still has to learn: how to ping, how to walk, where to go.
  const [lesson, setLesson] = useState(() => recall('lesson', 0))
  const [sheet, setSheet] = useState<'about' | 'levels' | null>(null)
  const [shared, setShared] = useState('')
  const [dark, setDark] = useState(false)
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches)
  const { level } = game

  function go(next: number) {
    setPings(0)
    setEnd(null)
    setFound(false)
    setLeft(dig(next).crystals.length)
    setShut(false)
    setWoken(false)
    setShared('')
    setSheet(null)
    setExposed(false)
    setWait(chosen.current)
    remember('level', next)
    setGame(({ run }) => ({ level: next, run: run + 1, every: chosen.current }))
  }

  useEffect(() => sound.startSound(), [])

  useEffect(() => {
    const change = () => {
      const next = asked()
      if (next) go(next)
    }
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])

  useEffect(() => {
    let timer = 0
    let blink = 0
    let steps = 0
    sound.around.shut = dig(game.level).crystals.length > 0
    const learn = (stage: number) =>
      setLesson((now) => {
        if (now !== stage) return now
        remember('lesson', stage + 1)
        return stage + 1
      })
    const made = createScene(canvas.current!, dig(game.level), {
      ping(count, echoes) {
        sound.ping(count, echoes)
        setPings(count)
        if (count) learn(0)
      },
      step(pan) {
        sound.step(pan)
        if (++steps === 3) learn(1)
      },
      bump: sound.bump,
      wake(at) {
        sound.wake(at)
        setWoken(true)
      },
      chime: sound.chime,
      crystal(left) {
        sound.crystal(left)
        sound.around.shut = left > 0
        setLeft(left)
        setShut(false)
      },
      locked() {
        sound.locked()
        setShut(true)
      },
      stalk: sound.stalk,
      stick(at) {
        const ring = stick.current
        if (!ring) return
        ring.hidden = !at
        if (!at) return
        ring.style.transform = `translate(${at.x}px, ${at.y}px)`
        ;(ring.firstElementChild as HTMLElement).style.transform = `translate(${at.dx * 26}px, ${at.dy * 26}px)`
      },
      frame(exit, hunter) {
        sound.around.exit = exit
        sound.around.hunter = hunter
      },
      out(count, seconds) {
        sound.around.playing = false
        sound.out()
        learn(2)
        const saved = recall<Record<string, number>>('best', {})
        const before = saved[game.level] ?? null
        if (before === null || count < before) {
          const now = { ...saved, [game.level]: count }
          setBest(now)
          remember('best', now)
        }
        setReached((far) => {
          const now = Math.max(far, game.level + 1)
          remember('reached', now)
          return now
        })
        timer = window.setTimeout(() => setEnd({ how: 'out', pings: count, seconds, before }), 1100)
      },
      caught() {
        sound.around.playing = false
        sound.caught()
        setFound(true)
        timer = window.setTimeout(() => setEnd({ how: 'caught' }), 900)
      },
      watch: game.every
        ? {
            every: game.every,
            left: setWait,
            seen() {
              sound.seen()
              setExposed(true)
              clearTimeout(blink)
              blink = window.setTimeout(() => setExposed(false), 2600)
            },
          }
        : undefined,
    })
    scene.current = made
    sound.around.playing = Boolean(made)
    setDark(!made)
    return () => {
      clearTimeout(timer)
      clearTimeout(blink)
      sound.around.playing = false
      scene.current = null
      made?.dispose()
    }
  }, [game])

  useEffect(() => {
    scene.current?.pause(sheet !== null)
    sound.around.playing = !sheet && Boolean(scene.current) && !end
  }, [sheet, end])

  function choose(next: number) {
    sound.press()
    remember('timer', next)
    chosen.current = next
    setEvery(next)
  }

  /** A new timer counts from the beginning, so the level does too. */
  const changed = hunted && !end && !found && every !== game.every
  const closeLevels = () => (changed ? go(level) : setSheet(null))

  async function send(count: number) {
    const url = `${location.href.split('#')[0]}#${level}`
    const how = await share(`I got out of level ${level} of Echo with ${plural(count, 'ping')}. It’s the same maze for everyone.`, url)
    setShared(how === 'copied' ? 'Copied' : how === 'failed' ? '' : 'Shared')
  }

  let hint = ''
  if (!end && !found) {
    if (exposed) hint = 'It knows where you are. Move.'
    else if (shut && left) hint = `The door is locked. Find ${left === 1 ? 'the blue crystal' : `${left} more blue crystals`}.`
    else if (lesson === 0) hint = touch ? 'It’s pitch dark. Tap to make a sound.' : 'It’s pitch dark. Click or press space to make a sound.'
    else if (lesson === 1) hint = touch ? 'Now hold and drag to walk.' : 'Now walk with the arrow keys, or press and drag.'
    else if (lesson === 2) hint = 'Listen for the hum. The way out glows gold.'
    else if (crystals && !left) hint = 'That’s all of them. The door is open.'
    else if (!best[level] && pings < 2) {
      if (level === 6) hint = woken ? 'Something heard that. It walks to where the noise came from.' : 'You’re not alone in here. It hears every ping, and every wall you walk into.'
      else if (level === 9) hint = 'The door is locked. Blue crystals ring back when you ping. Find this one first.'
      else if (level === 12 || level === 19 || level === 27) hint = `There are ${['two', 'three', 'four'][[12, 19, 27].indexOf(level)]} of them now.`
    }
  }

  return (
    <div className="page">
      <canvas ref={canvas} className="view" role="img" aria-label="A dark maze seen from above, lit for a moment by each ping" />
      <div className={found ? 'blood shown' : 'blood'} aria-hidden="true" />
      <div className="stick" ref={stick} hidden aria-hidden="true">
        <i />
      </div>

      <Bar name="Echo">
        <button type="button" className="tool" aria-label="Start this level again" title="Start this level again" onClick={() => (sound.press(), go(level))}>
          <Icon name="restart" />
        </button>
        <button type="button" className="tool" aria-label="Help" title="Help" onClick={() => setSheet('about')}>
          <Icon name="help" />
        </button>
      </Bar>

      <main>
        {dark && (
          <div className="end">
            <h2>This maze needs WebGL</h2>
            <p>Your browser has it turned off, or doesn’t support it. Echo should work in an up-to-date Chrome, Safari, Firefox or Edge.</p>
          </div>
        )}

        {!end && !dark && (
          <>
            <p className="hint" aria-live="polite">
              <span key={hint}>{hint}</span>
            </p>
            {hunted && <Watch says={game.every ? 'Seen in' : 'Timer off'} seconds={game.every ? wait : undefined} onPress={() => (sound.press(), setSheet('levels'))} />}
            <div className="hud">
              <button type="button" className="level" onClick={() => (sound.press(), setSheet('levels'))}>
                Level {level}
              </button>
              {crystals > 0 && (
                <p className="crystals">
                  <span className="hush">{`${crystals - left} of ${plural(crystals, 'crystal')} found`}</span>
                  {Array.from({ length: crystals }, (_, i) => (
                    <svg key={i} viewBox="0 0 16 22" data-found={i < crystals - left || undefined} aria-hidden="true">
                      <path d="M8 1 15 8 8 21 1 8Z" />
                    </svg>
                  ))}
                </p>
              )}
              <p className="count">{plural(pings, 'ping')}</p>
            </div>
          </>
        )}

        {end?.how === 'out' && (
          <section className="end" aria-live="polite">
            <div>
              <h2>{end.pings ? `Out in ${plural(end.pings, 'ping')}` : 'Out without a sound'}</h2>
              <p>
                {`${plural(Math.max(1, Math.round(end.seconds)), 'second')}. `}
                {end.before === null ? 'The gold line is the way you went.' : end.pings < end.before ? `Your best was ${end.before}, so that’s a new one.` : end.pings === end.before ? 'That matches your best.' : `Your best is ${end.before}.`}
              </p>
            </div>
            <div className="buttons">
              <button type="button" className="press main" autoFocus={!touch} onClick={() => (sound.press(), go(level + 1))}>
                Next level
              </button>
              <button type="button" className="press" onClick={() => (sound.press(), go(level))}>
                Again
              </button>
              <button type="button" className="press" onClick={() => send(end.pings)}>
                {shared || 'Share'}
              </button>
            </div>
          </section>
        )}

        {end?.how === 'caught' && (
          <section className="end" aria-live="polite">
            <div>
              <h2>It found you</h2>
              <p>It walks to the last noise it heard: a ping, or you hitting a wall. Make a noise, then move away.</p>
            </div>
            <div className="buttons">
              <button type="button" className="press main" autoFocus={!touch} onClick={() => (sound.press(), go(level))}>
                Try again
              </button>
            </div>
          </section>
        )}
      </main>

      <Help
        open={sheet === 'about'}
        title="How to play"
        onClose={() => setSheet(null)}
        steps={[
          ['See', touch ? 'It’s dark. Tap to make a sound, and the walls light up.' : 'It’s dark. Click to make a sound, and the walls light up.'],
          ['Walk', touch ? 'Hold and drag.' : 'Press and drag, or use the arrow keys.'],
          ['Get out', 'Find the golden door. Use as few sounds as you can.'],
          ['From level 6', 'Something in the maze can hear you. Move slowly to stay quiet.'],
          ['Timer', 'Turn it on under Level. Every 30 or 60 seconds, it finds out where you are.'],
          ['From level 9', 'Find the blue crystals to unlock the door.'],
        ]}
        keys="space makes a sound, the arrow keys or WASD walk, and Shift walks quietly."
        more={
          <>
            <p>Headphones help. The echoes come from the side the wall is on.</p>
            <p>Bats and dolphins find their way like this. So do some blind people, who click their tongues and listen to what comes back.</p>
          </>
        }
      />

      <Sheet open={sheet === 'levels'} title="Levels" onClose={closeLevels}>
        <div className="timer" role="group" aria-labelledby="timer">
          <b id="timer">Timer</b>
          <div>
            {timers.map((one) => (
              <button key={one} type="button" aria-pressed={one === every} onClick={() => choose(one)}>
                {one ? `${one} s` : 'Off'}
              </button>
            ))}
          </div>
          <p aria-live="polite">{changed ? `Level ${level} starts again when you close this.` : every ? 'From level 6, each time it runs out, whatever hunts you finds out where you are.' : 'Make it harder from level 6. Each time it runs out, whatever hunts you finds out where you are.'}</p>
        </div>
        <ol className="levels">
          {Array.from({ length: Math.max(reached, level) }, (_, i) => i + 1).map((n) => (
            <li key={n}>
              <button type="button" aria-current={n === level} aria-label={`Level ${n}${best[n] ? `, best ${plural(best[n], 'ping')}` : ''}`} onClick={() => (sound.press(), go(n))}>
                <b>{n}</b>
                <small>{best[n] ? plural(best[n], 'ping') : 'New'}</small>
              </button>
            </li>
          ))}
        </ol>
      </Sheet>
    </div>
  )
}
