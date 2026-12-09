import { afterEach, beforeEach, expect, vi } from 'vitest'

const cleanup = typeof document === 'undefined' ? undefined : (await import('@testing-library/react/pure')).cleanup
if (cleanup) await import('@testing-library/jest-dom/vitest')

let attemptedNetwork: boolean

function denyNetwork(): never {
  attemptedNetwork = true
  throw new Error('Tests must mock network requests.')
}

beforeEach(() => {
  attemptedNetwork = false
  vi.stubGlobal('fetch', vi.fn(denyNetwork))
  if (typeof XMLHttpRequest !== 'undefined') {
    vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(denyNetwork)
  }
})

afterEach(() => {
  try {
    cleanup?.()
    expect(attemptedNetwork).toBe(false)
  } finally {
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})
