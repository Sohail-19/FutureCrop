import assert from 'node:assert/strict'
import { test, vi } from 'vitest'
import { requestJson } from '../src/api/client'
import { ApiError } from '../src/api/errors'
import { getModuleStatus, getModules } from '../src/api/modules'
import { getApplicationInfo, getLiveness, getReadiness } from '../src/api/system'
import { moduleIds } from '../src/api/types'
import type { ModuleId } from '../src/api/types'
import { isLiveness } from '../src/api/validators'
import { errorEnvelope, jsonResponse as json, mockFetch, mockResponses, requestId, sentinel } from './fixtures/api'

const baseUrl = 'https://api.example.test/preview'
const anotherId = 'b2'.repeat(16)
type ErrorDetails = Pick<ApiError, 'status' | 'requestId' | 'fieldErrors'>

function expectedError(kind: ApiError['kind'], code: ApiError['code'], details: ErrorDetails = {}) {
  return (error: unknown) => {
    assert.ok(error instanceof ApiError)
    assert.equal(error.kind, kind)
    assert.equal(error.code, code)
    assert.equal(error.status, details.status)
    assert.equal(error.requestId, details.requestId)
    assert.deepEqual(error.fieldErrors, details.fieldErrors)
    assert.ok(!JSON.stringify(error).includes(sentinel))
    assert.ok(!error.message.includes(sentinel))
    return true
  }
}

test('successful JSON preserves base path and serializes query parameters', async () => {
  const fetch = mockFetch(async (request) => {
    assert.ok(request instanceof Request)
    assert.equal(request.url, `${baseUrl}/health/live?name=Rabi+%26+rice&limit=0&fresh=false&tags=a%2Fb&tags=b`)
    assert.equal(request.credentials, 'omit')
    assert.equal(request.redirect, 'error')
    assert.equal(request.headers.get('Accept'), 'application/json')
    assert.equal(request.headers.get('Authorization'), null)
    assert.equal(request.headers.get('Cookie'), null)
    return json({ status: 'alive' }, { headers: { 'Content-Type': 'application/vnd.futurecrop+json; charset=utf-8' } })
  })
  assert.deepEqual(await requestJson('/health/live', isLiveness, {
    query: { name: 'Rabi & rice', limit: 0, fresh: false, tags: ['a/b', null, 'b'], skip: undefined },
  }), { status: 'alive' })
  assert.equal(fetch.mock.calls.length, 1)
})

test('JSON body and explicit headers use the caller-selected method', async () => {
  mockFetch(async (request) => {
    assert.equal(request.method, 'POST')
    assert.equal(request.headers.get('Content-Type'), 'application/json')
    assert.equal(request.headers.get('X-Example'), 'fixture')
    assert.deepEqual(await request.json(), { target: 'fixture' })
    return json({ status: 'alive' })
  })
  await requestJson('/fixtures', isLiveness, {
    method: 'POST', headers: { 'X-Example': 'fixture' }, json: { target: 'fixture' },
  })
})

test('unsafe endpoints and invalid request options never call fetch', async () => {
  const fetch = mockFetch(() => assert.fail('attempted network request'))
  for (const path of ['https://wrong.example.com/', '//wrong.example.com', '/\\wrong.example.com',
    'health/live', '/./health/live', '/preview/../health/live', '/%2e%2e/health/live', '/%2Fbackend',
    '/%252e', '/health/live?unsafe=yes', '/health/live#fragment', '/health/live\n', '/health//live']) {
    await assert.rejects(requestJson(path, isLiveness), expectedError('client', 'CLIENT_ERROR'))
  }
  await assert.rejects(requestJson('/health/live', isLiveness, { timeoutMs: 0 }), expectedError('client', 'CLIENT_ERROR'))
  await assert.rejects(requestJson('/health/live', isLiveness, { json: {} }), expectedError('client', 'CLIENT_ERROR'))
  await assert.rejects(getModuleStatus('unapproved' as ModuleId), expectedError('client', 'CLIENT_ERROR'))
  assert.equal(fetch.mock.calls.length, 0)
})

test('standardized 404 uses known copy and reads the envelope request ID', async () => {
  mockFetch(async () => json(errorEnvelope('NOT_FOUND'), { status: 404 }))
  await assert.rejects(getLiveness(), (error) => {
    assert.ok(error instanceof ApiError)
    assert.equal(error.message, 'The requested resource was not found.')
    return expectedError('http', 'NOT_FOUND', { status: 404, requestId })(error)
  })
})

test('422 exposes only recognized validation sources and codes', async () => {
  mockFetch(async () => json(errorEnvelope('VALIDATION_ERROR', { field_errors: [
    { source: 'query', code: 'REQUIRED', value: sentinel },
    { source: 'body', code: 'INVALID', message: sentinel },
    { source: 'body', code: 'INVALID' },
    { source: sentinel, code: 'INVALID' },
    { source: 'header', code: sentinel },
  ] }), { status: 422, headers: { 'X-Request-ID': requestId } }))
  await assert.rejects(getLiveness(), expectedError('validation', 'VALIDATION_ERROR', {
    status: 422, requestId, fieldErrors: [
      { source: 'query', code: 'REQUIRED' }, { source: 'body', code: 'INVALID' },
    ],
  }))
})

test('request ID header wins, malformed IDs and mismatched error metadata are ignored', async () => {
  mockFetch(async () => json(errorEnvelope('VALIDATION_ERROR', { field_errors: [
    { source: 'body', code: 'INVALID' },
  ] }), { status: 422, headers: { 'X-Request-ID': anotherId } }))
  await assert.rejects(getLiveness(), expectedError('validation', 'VALIDATION_ERROR', { status: 422, requestId: anotherId }))
  mockFetch(async () => json(errorEnvelope('FORBIDDEN'), {
    status: 404, headers: { 'X-Request-ID': sentinel },
  }))
  await assert.rejects(getLiveness(), expectedError('http', 'NOT_FOUND', { status: 404 }))
})

test('HTML, empty and malformed errors preserve HTTP status with safe fallbacks', async () => {
  const responses = [
    new Response(`<html>${sentinel}</html>`, { status: 500, headers: { 'Content-Type': 'text/html', 'X-Request-ID': requestId } }),
    new Response(null, { status: 503 }),
    new Response('{broken', { status: 502, headers: { 'Content-Type': 'application/json' } }),
    json({ message: sentinel }, { status: 418 }),
  ]
  mockResponses(responses)
  await assert.rejects(getLiveness(), expectedError('http', 'INTERNAL_ERROR', { status: 500, requestId }))
  await assert.rejects(getLiveness(), expectedError('http', 'SERVICE_UNAVAILABLE', { status: 503 }))
  await assert.rejects(getLiveness(), expectedError('http', 'BAD_GATEWAY', { status: 502 }))
  await assert.rejects(getLiveness(), expectedError('http', 'HTTP_ERROR', { status: 418 }))
})

test('readiness distinguishes a confirmed API 503 from a generic 503 response', async () => {
  const responses = [
    json(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503, headers: { 'X-Request-ID': requestId } }),
    new Response(`<html>${sentinel}</html>`, { status: 503 }),
    json(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503, headers: { 'X-Request-ID': anotherId } }),
  ]
  mockResponses(responses)

  for (const [hasErrorEnvelope, id] of [[true, requestId], [false, undefined], [false, anotherId]] as const) {
    await assert.rejects(getReadiness(), (error) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.hasErrorEnvelope, hasErrorEnvelope)
      return expectedError('http', 'SERVICE_UNAVAILABLE', { status: 503, requestId: id })(error)
    })
  }
})

test('malformed, unexpected, non-JSON and empty success responses are invalid', async () => {
  const responses = [
    new Response('{broken', { headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId } }),
    json({ status: 'ready' }),
    new Response('<html>proxy</html>', { headers: { 'Content-Type': 'text/html' } }),
    new Response('', { headers: { 'Content-Type': 'application/json' } }),
    new Response(null, { status: 204 }),
  ]
  mockResponses(responses)
  await assert.rejects(getLiveness(), expectedError('invalid_response', 'INVALID_RESPONSE', { status: 200, requestId }))
  for (const status of [200, 200, 200, 204]) {
    await assert.rejects(getLiveness(), expectedError('invalid_response', 'INVALID_RESPONSE', { status }))
  }
})

test('transport failures and unexpected parser errors are distinct and sanitized', async () => {
  mockFetch(async () => { throw new TypeError(sentinel) })
  await assert.rejects(getLiveness(), expectedError('network', 'NETWORK_ERROR'))
  mockFetch(async () => json({ status: 'alive' }))
  await assert.rejects(requestJson('/health/live', (value): value is never => {
    throw new Error(`${sentinel} ${JSON.stringify(value)}`)
  }),
    expectedError('client', 'CLIENT_ERROR', { status: 200 }))
})

test('the timeout aborts requests waiting for headers', async () => {
  vi.useFakeTimers()
  let signal: AbortSignal | undefined
  mockFetch((request) => {
    signal = request.signal
    return new Promise(() => {})
  })
  const rejected = assert.rejects(getLiveness({ timeoutMs: 20 }), expectedError('timeout', 'TIMEOUT'))
  await vi.advanceTimersByTimeAsync(20)
  await rejected
  assert.ok(signal?.aborted)
})

test('the timeout also covers reading a stalled JSON response body', async () => {
  vi.useFakeTimers()
  let signal: AbortSignal | undefined
  mockFetch(async (request) => {
    signal = request.signal
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"status":'))
        request.signal.addEventListener('abort', () => controller.error(request.signal.reason), { once: true })
      },
    })
    return new Response(body, { headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId } })
  })
  const rejected = assert.rejects(getLiveness({ timeoutMs: 20 }), expectedError('timeout', 'TIMEOUT', { status: 200, requestId }))
  await vi.advanceTimersByTimeAsync(20)
  await rejected
  assert.ok(signal?.aborted)
})

test('caller cancellation aborts fetch and already-aborted signals avoid it', async () => {
  const controller = new AbortController()
  let transportSignal: AbortSignal | undefined
  const fetch = mockFetch((request) => {
    transportSignal = request.signal
    return new Promise(() => {})
  })
  const pending = getLiveness({ signal: controller.signal })
  controller.abort(sentinel)
  await assert.rejects(pending, expectedError('cancelled', 'CANCELLED'))
  assert.ok(transportSignal?.aborted)
  await assert.rejects(getLiveness({ signal: controller.signal }), expectedError('cancelled', 'CANCELLED'))
  assert.equal(fetch.mock.calls.length, 1)
})

test('request timers and caller listeners are removed on success and failure', async () => {
  vi.useFakeTimers()
  const setTimeout = vi.spyOn(globalThis, 'setTimeout')
  const clearTimeout = vi.spyOn(globalThis, 'clearTimeout')
  const caller = new AbortController()
  const add = vi.spyOn(caller.signal, 'addEventListener')
  const remove = vi.spyOn(caller.signal, 'removeEventListener')
  let transportSignal: AbortSignal | undefined
  mockFetch(async (request) => {
    if (transportSignal) throw new TypeError(sentinel)
    transportSignal = request.signal
    return json({ status: 'alive' })
  })
  await getLiveness({ signal: caller.signal })
  await assert.rejects(getLiveness({ signal: caller.signal, timeoutMs: 24 }), expectedError('network', 'NETWORK_ERROR'))
  assert.deepEqual(setTimeout.mock.calls.map(([, delay]) => delay), [15_000, 24])
  assert.deepEqual(clearTimeout.mock.calls.map(([handle]) => handle), setTimeout.mock.results.map(({ value }) => value))
  assert.equal(add.mock.calls.length, 2)
  assert.equal(remove.mock.calls.length, 2)
  assert.deepEqual(remove.mock.calls,
    add.mock.calls.map(([event, listener]) => [event, listener]))
  caller.abort()
  assert.equal(transportSignal?.aborted, false)
})

const metadata = moduleIds.map((id, index) => ({
  id, name: `${id} fixture`, status: (id === 'crop' || id === 'market' || id === 'schemes') ? 'partial' : id === 'weather' ? 'available' : 'planned', planned_features: index + 1,
}))
const discovery = { modules: metadata, total_planned_features: 15 }

test('typed system and module functions validate all nine endpoint contracts', async () => {
  const fixtures: Record<string, unknown> = {
    '/': { name: 'FutureCrop API', status: 'running' },
    '/health/live': { status: 'alive' },
    '/health/ready': { status: 'ready' },
    '/api/v1/modules': discovery,
    ...Object.fromEntries(metadata.map((item) => [`/api/v1/${item.id}/status`, item])),
  }
  const fetch = mockFetch(async (request) => {
    assert.ok(request.url.startsWith(baseUrl + '/'))
    return json(fixtures[request.url.slice(baseUrl.length)])
  })
  assert.deepEqual(await getApplicationInfo(), fixtures['/'])
  assert.deepEqual(await getLiveness(), fixtures['/health/live'])
  assert.deepEqual(await getReadiness(), fixtures['/health/ready'])
  assert.deepEqual(await getModules(), discovery)
  for (const module of metadata) assert.deepEqual(await getModuleStatus(module.id), module)
  assert.equal(fetch.mock.calls.length, 9)
})

test('invalid module membership, totals, metadata and system responses are rejected', async () => {
  let value: unknown
  mockFetch(async () => json(value))
  const invalid = expectedError('invalid_response', 'INVALID_RESPONSE', { status: 200 })
  for (value of [
    { ...discovery, total_planned_features: 64 },
    { ...discovery, modules: [metadata[0], ...metadata.slice(0, 4)] },
    { ...discovery, modules: metadata.slice(1) },
    { ...discovery, modules: [{ ...metadata[0], id: 'unapproved' }, ...metadata.slice(1)] },
    { ...discovery, modules: [{ ...metadata[0], planned_features: 1.5 }, ...metadata.slice(1)] },
    { ...discovery, modules: metadata.map((item) => item.id === 'schemes' ? { ...item, status: 'available' } : item) },
  ]) await assert.rejects(getModules(), invalid)

  for (value of [metadata[1], { ...metadata[0], status: 'available' }, { ...metadata[0], planned_features: 0 }]) {
    await assert.rejects(getModuleStatus('crop'), invalid)
  }
  value = { name: 3, status: 'running' }
  await assert.rejects(getApplicationInfo(), invalid)
  value = { status: 'alive' }
  await assert.rejects(getReadiness(), invalid)
})

test('provider error metadata is status-checked and cooldown is bounded', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
  mockResponses([
    json(errorEnvelope('RATE_LIMITED'), { status: 429, headers: { 'X-Provider-Error': 'provider-rate-limit', 'Retry-After': '45' } }),
    json(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503, headers: { 'X-Provider-Error': 'provider-overloaded', 'Retry-After': '90' } }),
    json(errorEnvelope('RATE_LIMITED'), { status: 429, headers: { 'X-Provider-Error': sentinel, 'Retry-After': '999999' } }),
    json(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503, headers: { 'X-Provider-Error': 'application-rate-limit' } }),
  ])
  for (const [providerError, seconds] of [['provider-rate-limit', 45], ['provider-overloaded', 90], [undefined, 60], [undefined, undefined]] as const) {
    await assert.rejects(requestJson('/api/v1/weather/forecast', isLiveness), (error) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.providerError, providerError)
      assert.equal(error.retryAt, seconds === undefined ? undefined : Date.now() + seconds * 1000)
      assert.ok(!JSON.stringify(error).includes(sentinel))
      return true
    })
  }
})
