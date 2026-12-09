import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { resolveFrontendConfig } from './src/config/env.ts'

const envDir = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ command, mode, isPreview }) => {
  if (!isPreview) {
    const env = loadEnv(mode, envDir)
    resolveFrontendConfig(env.VITE_API_BASE_URL, command === 'build' || process.env.NODE_ENV === 'production')
  }

  return {
    envDir,
    define: { __FUTURECROP_DEV_SERVER__: command === 'serve' && !isPreview && process.env.NODE_ENV !== 'production' },
    plugins: [react(), tailwindcss()],
  }
})
