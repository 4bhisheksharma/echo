import type { Duels } from '../maze.ts'

/** How often the hunter gets a look at the runner, in milliseconds. It's part of the way a match is played, so both players have the same. */
const glances: Record<string, number> = { hunt: 0, huntthirty: 30000, huntsixty: 60000 }

export const choices = [
  { id: 'hunt', name: 'Off' },
  { id: 'huntthirty', name: '30 s', says: 'Every 30 seconds, the hunter sees where the runner is.' },
  { id: 'huntsixty', name: '60 s', says: 'Every 60 seconds, the hunter sees where the runner is.' },
] as const

/** What a match's mode stands for. */
export function rulesOf(mode = 'hunt'): { kind: Duels; every: number } {
  return mode in glances ? { kind: 'hunt', every: glances[mode] } : { kind: mode as Duels, every: 0 }
}
