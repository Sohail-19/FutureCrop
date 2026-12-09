/// <reference types="vite/client" />

declare const __FUTURECROP_DEV_SERVER__: boolean

interface ViteTypeOptions {
  strictImportMetaEnv: unknown
}

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
}
