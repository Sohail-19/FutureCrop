import { fileURLToPath } from 'node:url'

export const frontendDirectory = fileURLToPath(new URL('../', import.meta.url))
const backendDirectory = fileURLToPath(new URL('../../backend/', import.meta.url))
const host = '127.0.0.1'

export const devOrigin = `http://${host}:45173`
export const apiOrigin = `http://${host}:48001`
export const recoveryOrigin = `http://${host}:45174`
export const recoveryApi = `http://${host}:48002`
export const previewOrigin = `http://${host}:44173`
export const previewApi = 'https://api.example.test'
export const disabledFirebase = {
  VITE_FIREBASE_API_KEY: '', VITE_FIREBASE_AUTH_DOMAIN: '', VITE_FIREBASE_PROJECT_ID: '', VITE_FIREBASE_APP_ID: '',
}

export type LocalServer = { args: string[]; cwd: string; env: Record<string, string>; url: string }

export function frontendServer(origin: string, api: string): LocalServer {
  return {
    args: ['npm', 'run', 'dev', '--', '--host', host, '--port', new URL(origin).port, '--strictPort'],
    cwd: frontendDirectory,
    env: { ...disabledFirebase, NODE_ENV: 'development', VITE_API_BASE_URL: api },
    url: origin,
  }
}

export function backendServer(api: string, origin: string): LocalServer {
  return {
    args: ['uv', 'run', '--locked', '--offline', '--no-python-downloads', 'uvicorn', 'app.main:app',
      '--host', host, '--port', new URL(api).port, '--no-access-log'],
    cwd: backendDirectory,
    env: {
      FUTURECROP_ENVIRONMENT: 'test',
      FUTURECROP_DEBUG: 'false',
      FUTURECROP_LOG_LEVEL: 'INFO',
      FUTURECROP_FIREBASE_PROJECT_ID: '',
      FUTURECROP_FIRESTORE_ENABLED: 'false',
      FUTURECROP_ASSISTANT_ENABLED: 'false',
      FUTURECROP_GEMINI_API_KEY: '',
      FUTURECROP_GEMINI_MODEL: '',
      FUTURECROP_KNOWLEDGE_INDEX_PATH: '',
      FUTURECROP_KNOWLEDGE_INDEX_SHA256: '',
      FUTURECROP_KNOWLEDGE_MANIFEST_SHA256: '',
      FUTURECROP_OGD_API_KEY: '',
      FUTURECROP_MARKET_SNAPSHOT_PATH: '',
      FUTURECROP_MARKET_SNAPSHOT_SHA256: '',
      FUTURECROP_MARKET_FORECAST_REGISTRY_PATH: '',
      FUTURECROP_MARKET_FORECAST_REGISTRY_SHA256: '',
      FUTURECROP_CORS_ORIGINS: JSON.stringify([origin]),
    },
    url: `${api}/health/ready`,
  }
}
