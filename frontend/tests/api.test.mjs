import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const baseUrl = 'https://api.example.com/preview'
const requestId = 'a1'.repeat(16)
const anotherId = 'b2'.repeat(16)
const sentinel = 'harmless-private-fixture-value'
const directory = await mkdtemp(join(tmpdir(), 'futurecrop-api-test-'))
after(() => rm(directory, { recursive: true, force: true }))

// Bundle the same source Vite serves, with a test-only base URL and no local dotenv inputs.
const entry = fileURLToPath(new URL('api-test-entry.ts', import.meta.url))
const modules = ['client', 'errors', 'modules', 'system', 'validators']
const bundle = await build({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  envFile: false,
  publicDir: false,
  logLevel: 'silent',
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(baseUrl) },
  plugins: [{
    name: 'futurecrop-api-test-entry',
    resolveId(id) { if (id === entry) return '\0futurecrop-api-test-entry' },
    load(id) {
      if (id === '\0futurecrop-api-test-entry') {
        return modules.map((name) => `export * from ${JSON.stringify(fileURLToPath(new URL(`../src/api/${name}.ts`, import.meta.url)))}`).join('\n')
      }
    },
  }],
  build: { lib: { entry, formats: ['es'], fileName: 'api' }, write: false, minify: false },
})
const [output] = Array.isArray(bundle) ? bundle : [bundle]
const chunk = output.output.find((item) => item.type === 'chunk' && item.isEntry)
assert.ok(chunk, 'Vite emitted the test fixture entry')
const bundledPath = join(directory, 'api.mjs')
await writeFile(bundledPath, chunk.code)
const {
  ApiError, getApplicationInfo, getLiveness, getModuleStatus, getModules, getReadiness,
  isLiveness, requestJson,
} = await import(pathToFileURL(bundledPath))

function json(data, options = {}) {
  const headers = new Headers(options.headers)
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return new Response(JSON.stringify(data), { ...options, headers })
}

function errorEnvelope(code, extra = {}) {
  return { error: { code, message: sentinel, request_id: requestId, ...extra } }
}

function expectedError(kind, code, details = {}) {
  return (error) => {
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

test('successful JSON preserves base path and serializes query parameters', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (request) => {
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
  assert.equal(fetch.mock.callCount(), 1)
})

test('JSON body and explicit headers use the caller-selected method', async (t) => {
  t.mock.method(globalThis, 'fetch', async (request) => {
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

test('unsafe endpoints and invalid request options never call fetch', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('attempted network request'))
  for (const path of ['https://wrong.example.com/', '//wrong.example.com', '/\\wrong.example.com',
    'health/live', '/./health/live', '/preview/../health/live', '/%2e%2e/health/live', '/%2Fbackend',
    '/%252e', '/health/live?unsafe=yes', '/health/live#fragment', '/health/live\n', '/health//live']) {
    await assert.rejects(requestJson(path, isLiveness), expectedError('client', 'CLIENT_ERROR'))
  }
  await assert.rejects(requestJson('/health/live', isLiveness, { timeoutMs: 0 }), expectedError('client', 'CLIENT_ERROR'))
  await assert.rejects(requestJson('/health/live', isLiveness, { json: {} }), expectedError('client', 'CLIENT_ERROR'))
  await assert.rejects(getModuleStatus('unapproved'), expectedError('client', 'CLIENT_ERROR'))
  assert.equal(fetch.mock.callCount(), 0)
})

test('standardized 404 uses known copy and reads the envelope request ID', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => json(errorEnvelope('NOT_FOUND'), { status: 404 }))
  await assert.rejects(getLiveness(), (error) => {
    assert.equal(error.message, 'The requested resource was not found.')
    return expectedError('http', 'NOT_FOUND', { status: 404, requestId })(error)
  })
})

test('422 exposes only recognized validation sources and codes', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => json(errorEnvelope('VALIDATION_ERROR', { field_errors: [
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

test('request ID header wins, malformed IDs and mismatched error metadata are ignored', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => json(errorEnvelope('VALIDATION_ERROR', { field_errors: [
    { source: 'body', code: 'INVALID' },
  ] }), { status: 422, headers: { 'X-Request-ID': anotherId } }))
  await assert.rejects(getLiveness(), expectedError('validation', 'VALIDATION_ERROR', { status: 422, requestId: anotherId }))
  t.mock.restoreAll()
  t.mock.method(globalThis, 'fetch', async () => json(errorEnvelope('FORBIDDEN'), {
    status: 404, headers: { 'X-Request-ID': sentinel },
  }))
  await assert.rejects(getLiveness(), expectedError('http', 'NOT_FOUND', { status: 404 }))
})

test('HTML, empty and malformed errors preserve HTTP status with safe fallbacks', async (t) => {
  const responses = [
    new Response(`<html>${sentinel}</html>`, { status: 500, headers: { 'Content-Type': 'text/html', 'X-Request-ID': requestId } }),
    new Response(null, { status: 503 }),
    new Response('{broken', { status: 502, headers: { 'Content-Type': 'application/json' } }),
    json({ message: sentinel }, { status: 418 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  await assert.rejects(getLiveness(), expectedError('http', 'INTERNAL_ERROR', { status: 500, requestId }))
  await assert.rejects(getLiveness(), expectedError('http', 'SERVICE_UNAVAILABLE', { status: 503 }))
  await assert.rejects(getLiveness(), expectedError('http', 'BAD_GATEWAY', { status: 502 }))
  await assert.rejects(getLiveness(), expectedError('http', 'HTTP_ERROR', { status: 418 }))
})

test('readiness distinguishes a confirmed API 503 from a generic 503 response', async (t) => {
  const responses = [
    json(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503, headers: { 'X-Request-ID': requestId } }),
    new Response(`<html>${sentinel}</html>`, { status: 503 }),
    json(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503, headers: { 'X-Request-ID': anotherId } }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())

  for (const [hasErrorEnvelope, id] of [[true, requestId], [false, undefined], [false, anotherId]]) {
    await assert.rejects(getReadiness(), (error) => {
      assert.equal(error.hasErrorEnvelope, hasErrorEnvelope)
      return expectedError('http', 'SERVICE_UNAVAILABLE', { status: 503, requestId: id })(error)
    })
  }
})

test('malformed, unexpected, non-JSON and empty success responses are invalid', async (t) => {
  const responses = [
    new Response('{broken', { headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId } }),
    json({ status: 'ready' }),
    new Response('<html>proxy</html>', { headers: { 'Content-Type': 'text/html' } }),
    new Response('', { headers: { 'Content-Type': 'application/json' } }),
    new Response(null, { status: 204 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  await assert.rejects(getLiveness(), expectedError('invalid_response', 'INVALID_RESPONSE', { status: 200, requestId }))
  for (const status of [200, 200, 200, 204]) {
    await assert.rejects(getLiveness(), expectedError('invalid_response', 'INVALID_RESPONSE', { status }))
  }
})

test('transport failures and unexpected parser errors are distinct and sanitized', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError(sentinel) })
  await assert.rejects(getLiveness(), expectedError('network', 'NETWORK_ERROR'))
  t.mock.restoreAll()
  t.mock.method(globalThis, 'fetch', async () => json({ status: 'alive' }))
  await assert.rejects(requestJson('/health/live', () => { throw new Error(sentinel) }),
    expectedError('client', 'CLIENT_ERROR', { status: 200 }))
})

test('the timeout aborts requests waiting for headers', async (t) => {
  let signal
  t.mock.method(globalThis, 'fetch', (request) => {
    signal = request.signal
    return new Promise(() => {})
  })
  await assert.rejects(getLiveness({ timeoutMs: 20 }), expectedError('timeout', 'TIMEOUT'))
  assert.ok(signal.aborted)
})

test('the timeout also covers reading a stalled JSON response body', async (t) => {
  let signal
  t.mock.method(globalThis, 'fetch', async (request) => {
    signal = request.signal
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"status":'))
        signal.addEventListener('abort', () => controller.error(signal.reason), { once: true })
      },
    })
    return new Response(body, { headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId } })
  })
  await assert.rejects(getLiveness({ timeoutMs: 20 }), expectedError('timeout', 'TIMEOUT', { status: 200, requestId }))
  assert.ok(signal.aborted)
})

test('caller cancellation aborts fetch and already-aborted signals avoid it', async (t) => {
  const controller = new AbortController()
  let transportSignal
  const fetch = t.mock.method(globalThis, 'fetch', (request) => {
    transportSignal = request.signal
    return new Promise(() => {})
  })
  const pending = getLiveness({ signal: controller.signal })
  controller.abort(sentinel)
  await assert.rejects(pending, expectedError('cancelled', 'CANCELLED'))
  assert.ok(transportSignal.aborted)
  await assert.rejects(getLiveness({ signal: controller.signal }), expectedError('cancelled', 'CANCELLED'))
  assert.equal(fetch.mock.callCount(), 1)
})

test('request timers and caller listeners are removed on success and failure', async (t) => {
  const token = {}
  const setTimeout = t.mock.method(globalThis, 'setTimeout', () => token)
  const clearTimeout = t.mock.method(globalThis, 'clearTimeout', () => {})
  const caller = new AbortController()
  const add = t.mock.method(caller.signal, 'addEventListener')
  const remove = t.mock.method(caller.signal, 'removeEventListener')
  let transportSignal
  t.mock.method(globalThis, 'fetch', async (request) => {
    if (transportSignal) throw new TypeError(sentinel)
    transportSignal = request.signal
    return json({ status: 'alive' })
  })
  await getLiveness({ signal: caller.signal })
  await assert.rejects(getLiveness({ signal: caller.signal, timeoutMs: 24 }), expectedError('network', 'NETWORK_ERROR'))
  assert.deepEqual(setTimeout.mock.calls.map(({ arguments: [, delay] }) => delay), [15_000, 24])
  assert.deepEqual(clearTimeout.mock.calls.map(({ arguments: [handle] }) => handle), [token, token])
  assert.equal(add.mock.callCount(), 2)
  assert.equal(remove.mock.callCount(), 2)
  assert.deepEqual(remove.mock.calls.map(({ arguments: args }) => args),
    add.mock.calls.map(({ arguments: [event, listener] }) => [event, listener]))
  caller.abort()
  assert.equal(transportSignal.aborted, false)
})

const metadata = ['crop', 'weather', 'market', 'schemes', 'assistant'].map((id, index) => ({
  id, name: `${id} fixture`, status: 'planned', planned_features: index + 1,
}))
const discovery = { modules: metadata, total_planned_features: 15 }

test('typed system and module functions validate all nine endpoint contracts', async (t) => {
  const fixtures = {
    '/': { name: 'FutureCrop API', status: 'running' },
    '/health/live': { status: 'alive' },
    '/health/ready': { status: 'ready' },
    '/api/v1/modules': discovery,
    ...Object.fromEntries(metadata.map((item) => [`/api/v1/${item.id}/status`, item])),
  }
  const fetch = t.mock.method(globalThis, 'fetch', async (request) => {
    assert.ok(request.url.startsWith(baseUrl + '/'))
    return json(fixtures[request.url.slice(baseUrl.length)])
  })
  assert.deepEqual(await getApplicationInfo(), fixtures['/'])
  assert.deepEqual(await getLiveness(), fixtures['/health/live'])
  assert.deepEqual(await getReadiness(), fixtures['/health/ready'])
  assert.deepEqual(await getModules(), discovery)
  for (const module of metadata) assert.deepEqual(await getModuleStatus(module.id), module)
  assert.equal(fetch.mock.callCount(), 9)
})

test('invalid module membership, totals, metadata and system responses are rejected', async (t) => {
  let value
  t.mock.method(globalThis, 'fetch', async () => json(value))
  const invalid = expectedError('invalid_response', 'INVALID_RESPONSE', { status: 200 })
  for (value of [
    { ...discovery, total_planned_features: 64 },
    { ...discovery, modules: [metadata[0], ...metadata.slice(0, 4)] },
    { ...discovery, modules: metadata.slice(1) },
    { ...discovery, modules: [{ ...metadata[0], id: 'unapproved' }, ...metadata.slice(1)] },
    { ...discovery, modules: [{ ...metadata[0], planned_features: 1.5 }, ...metadata.slice(1)] },
  ]) await assert.rejects(getModules(), invalid)

  for (value of [metadata[1], { ...metadata[0], status: 'available' }, { ...metadata[0], planned_features: 0 }]) {
    await assert.rejects(getModuleStatus('crop'), invalid)
  }
  value = { name: 3, status: 'running' }
  await assert.rejects(getApplicationInfo(), invalid)
  value = { status: 'alive' }
  await assert.rejects(getReadiness(), invalid)
})
