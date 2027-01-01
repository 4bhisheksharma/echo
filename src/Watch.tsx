import { Icon } from './kit/Icon.tsx'

/** The seconds until you're seen, at the top of the maze. Red for the last five. */
export function Watch({ says, seconds, onPress }: { says: string; seconds?: number; onPress?: () => void }) {
  const words = (
    <>
      <Icon name="timer" />
      <span>{says}</span>
      {seconds !== undefined && <b>{seconds}</b>}
    </>
  )
  const look = seconds !== undefined && seconds <= 5 ? 'watch soon' : 'watch'
  return onPress ? (
    <button type="button" className={look} onClick={onPress}>
      {words}
      <span className="hush">Change the timer</span>
    </button>
  ) : (
    <p className={look}>{words}</p>
  )
}
