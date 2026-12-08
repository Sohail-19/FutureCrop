import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { getFrontendConfig } from './config/env'
import './index.css'

getFrontendConfig()

const root = document.getElementById('root')

if (!root) {
  throw new Error('FutureCrop root element is missing.')
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
