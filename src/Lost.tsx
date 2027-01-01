/** The nought in 404. */
export function Zero() {
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <circle className="ring" cx="100" cy="100" r="90" />
      <circle className="ring two" cx="100" cy="100" r="90" />
      <circle className="ring three" cx="100" cy="100" r="90" />
      <circle cx="100" cy="100" r="90" fill="none" stroke="#ffc46b" strokeWidth="11" />
      <circle className="who" cx="100" cy="100" r="15" fill="#f2efe6" />
    </svg>
  )
}

/** What lies behind it. */
export function Scene() {
  return (
    <svg className="maze" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" style={{ height: '100%' }}>
      <path d="M0 100H200V0M100 200V400H0M200 200H300V100H500V0M100 500H200V300M0 600H100V800M200 600V700H400V800M300 700V600M600 0V100H700M800 0V200H900V100H1100V0M1200 200H1000V300M1100 300V500H1200M1000 400V600H1100V700H1200M900 800V700H1000M800 700H600V800" fill="none" stroke="#ffc46b" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
