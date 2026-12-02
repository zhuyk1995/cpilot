import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { initAppearance } from './lib/appearance'
import './styles/index.css'

// 主题要在首帧前落到 <html> 上，否则深色用户会看到一瞬间的米白底
initAppearance()

const container = document.getElementById('root')

if (!container) throw new Error('root container not found')

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>
)