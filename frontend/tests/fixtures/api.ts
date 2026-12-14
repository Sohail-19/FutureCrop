import assert from 'node:assert/strict'
import { vi } from 'vitest'
import type { ModuleMetadata } from '../../src/api/types'

export const requestId = 'a1'.repeat(16)
export const sentinel = 'harmless-private-fixture-value'

export const registryModules = [
  { id: 'crop', name: 'Crop Intelligence', status: 'partial', planned_features: 10 },
  { id: 'weather', name: 'AgriWeather Intelligence', status: 'available', planned_features: 23 },
  { id: 'market', name: 'Market Intelligence', status: 'partial', planned_features: 8 },
  { id: 'schemes', name: 'Government Schemes Advisor', status: 'partial', planned_features: 12 },
  { id: 'assistant', name: 'AI Farming Assistant', status: 'planned', planned_features: 11 },
] satisfies ModuleMetadata[]

export function jsonResponse(data: unknown, options: ResponseInit = {}) {
  const headers = new Headers(options.headers)
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return new Response(JSON.stringify(data), { ...options, headers })
}

export function errorEnvelope(code: string, extra: Record<string, unknown> = {}) {
  return { error: { code, message: sentinel, request_id: requestId, ...extra } }
}

export function mockFetch(implementation?: (request: Request) => Promise<Response>) {
  const fetch = vi.fn(implementation)
  vi.stubGlobal('fetch', fetch)
  return fetch
}

export function mockResponses(responses: Response[]) {
  return mockFetch(async () => {
    const response = responses.shift()
    assert.ok(response, 'A test requested more responses than it supplied.')
    return response
  })
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}
