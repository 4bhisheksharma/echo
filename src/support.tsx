import '@fontsource-variable/jura/index.css'
import './kit/kit.css'
import './app.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Support } from './kit/Support.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Support siteName="Echo" line="If you found your way out of the dark, there’s a warm plate waiting." />
  </StrictMode>,
)
