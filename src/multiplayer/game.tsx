import * as sound from '../sound.ts'
import { Hunt } from './Hunt.tsx'
import type { Versus } from './rooms/game.ts'

export const game: Versus = {
  id: 'echo',
  name: 'Echo',
  title: 'Two of you in the dark',
  says: 'One looks for the way out. The other one hunts, by ear.',
  roles: [
    { name: 'Runner', says: 'Find the crystals, then the door.', you: 'You’re the runner' },
    { name: 'Hunter', says: 'Follow the noise and catch them.', you: 'You’re the hunter' },
  ],
  how: (
    <>
      <p>You’re both in the same maze, and neither of you can see. A ping lights up the walls for a moment. On a phone, tap to ping and drag to walk. On a computer, press space to ping and use the arrow keys.</p>
      <p>The runner finds two blue crystals and then leaves through the golden door. There are two and a half minutes to do it.</p>
      <p>The hunter can’t see the crystals or the door, but walks a little faster and only has to touch the runner.</p>
      <p>Every ping is heard all over the maze, and shows the other one where it came from. So does walking into a wall, if they’re close enough. Drag only a little to creep, or hold Shift: it’s slow, and it makes no sound.</p>
      <p>Headphones help. You can hear which side a sound comes from.</p>
    </>
  ),
  ending({ how, won }, round, me, other) {
    if (how === 'gone') return { title: 'Stopped halfway', text: `${other} lost the connection, so nobody won.` }
    const runner = round.first === me
    if (how === 'caught') return won === me ? { title: 'You caught them', text: `${other} is out of places to hide. Red is the way you went.` } : { title: 'Caught', text: `${other} found you. Gold is the way you went, and red is the way they came.` }
    if (how === 'time') return runner ? { title: 'Out of time', text: `${other} only had to wait. Gold is the way you went.` } : { title: 'Time’s up', text: `${other} never found the way out, so you win.` }
    return won === me ? { title: 'You got away', text: `Gold is the way you went, and red is where ${other} looked for you.` } : { title: 'They got away', text: `${other} went out through the door. Gold is the way they went.` }
  },
  Play: Hunt,
  press: sound.press,
  start: sound.startSound,
}
