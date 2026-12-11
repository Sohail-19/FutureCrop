import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { getFrontendConfig } from './config/env'
import { ThemeProvider } from './theme/ThemeProvider'

getFrontendConfig()

const root = document.getElementById('root')

if (!root) {
  throw new Error('FutureCrop root element is missing.')
}

createRoot(root).render(
  <StrictMode>
    <ThemeProvider><App /></ThemeProvider>
  </StrictMode>,
)
