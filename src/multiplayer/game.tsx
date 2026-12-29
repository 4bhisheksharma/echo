import * as sound from '../sound.ts'
import { Hunt } from './Hunt.tsx'
import type { Versus } from './rooms/game.ts'

export const game: Versus = {
  id: 'echo',
  name: 'Echo',
  title: 'Two of you in the dark',
  says: 'The same maze for both, and neither of you can see it.',
  modes: [
    {
      id: 'hunt',
      name: 'Hunt',
      says: 'One looks for the way out. The other one hunts them.',
      roles: [
        { name: 'Runner', says: 'Find the crystals, then the door.', you: 'You’re the runner' },
        { name: 'Hunter', says: 'Listen for them, and catch them.', you: 'You’re the hunter' },
      ],
    },
    { id: 'race', name: 'Race', says: 'Five crystals in the dark. The first to find three wins.' },
    {
      id: 'ember',
      name: 'Hot ember',
      says: 'Touch the other one to pass it on. Don’t be holding it when it burns out.',
      roles: [
        { name: 'Runner', says: 'Keep away from the ember.', you: 'Keep away' },
        { name: 'Ember', says: 'Pass it on with a touch.', you: 'You have the ember' },
      ],
    },
  ],
  how: (
    <>
      <p>You’re both in the same maze, and neither of you can see. A ping lights up the walls for a moment. On a phone, tap to ping and drag to walk. On a computer, press space to ping and use the arrow keys.</p>
      <p>
        <b>Hunt.</b> The runner finds two blue crystals and leaves through the golden door, in two and a half minutes. The hunter walks a little faster and only has to touch the runner, but can’t see them. The runner shows for a moment after walking into a wall, or when the hunter’s ping reaches them. The runner sees the hunter coming when they’re close.
      </p>
      <p>
        <b>Race.</b> Nobody hunts. There are five blue crystals, and the first to pick up three wins. You both see by each other’s pings.
      </p>
      <p>
        <b>Hot ember.</b> One of you holds an ember, and passes it on with a touch. It burns the new hands, so they can’t move for two seconds. Nobody knows when it goes out, but it beats faster and faster. Whoever holds it then loses.
      </p>
      <p>Drag only a little to creep, or hold Shift: it’s slow, but you don’t make a sound when you touch a wall. Headphones help, because you can hear which side a sound comes from.</p>
    </>
  ),
  ending({ how, won }, round, me, other) {
    if (how === 'gone') return { title: 'Stopped halfway', text: `${other} lost the connection, so nobody won.` }
    if (how === 'ember') return won === me ? { title: 'It went out', text: `${other} was holding it. Gold is the way you went, and red is the way they went.` } : { title: 'Burnt out', text: `It went out in your hands. Gold is the way you went, and red is the way ${other} went.` }
    if (how.startsWith('most')) {
      const [, most, least] = how.split(' ')
      const ways = 'Gold is the way you went, and green is the way they went.'
      if (won === 'draw') return { title: 'Even', text: `You both found ${most === '0' ? 'nothing' : most}. ${ways}` }
      return won === me ? { title: 'You won the race', text: `${most} crystals to ${least}. ${ways}` } : { title: 'They won the race', text: `${other} found ${most}, and you found ${least}. ${ways}` }
    }
    const runner = round.first === me
    if (how === 'caught') return won === me ? { title: 'You caught them', text: `${other} is out of places to hide. Red is the way you went.` } : { title: 'Caught', text: `${other} found you. Gold is the way you went, and red is the way they came.` }
    if (how === 'time') return runner ? { title: 'Out of time', text: `${other} only had to wait. Gold is the way you went.` } : { title: 'Time’s up', text: `${other} never found the way out, so you win.` }
    return won === me ? { title: 'You got away', text: `Gold is the way you went, and red is where ${other} looked for you.` } : { title: 'They got away', text: `${other} went out through the door. Gold is the way they went.` }
  },
  Play: Hunt,
  press: sound.press,
  start: sound.startSound,
}
