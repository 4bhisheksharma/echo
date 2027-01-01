import '@fontsource-variable/jura/index.css'
import './kit/kit.css'
import './app.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { NotFound } from './kit/NotFound.tsx'
import { Scene, Zero } from './Lost.tsx'
import './lost.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NotFound
      siteName="Echo"
      headline="Nothing came back"
      note="You made a sound and no wall answered. There’s no page here."
      act="Make a sound"
      zero={<Zero />}
      scene={<Scene />}
    />
  </StrictMode>,
)
