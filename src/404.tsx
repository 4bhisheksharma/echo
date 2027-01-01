import '@fontsource-variable/jura/index.css'
import './kit/kit.css'
import './app.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { NotFound } from './kit/NotFound.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NotFound
      siteName="Echo"
      headline="Nothing echoed back"
      note="Your ping drifted into the dark. Head back inside the maze."
    />
  </StrictMode>,
)
