import { expect, readinessPath, registryPath, test } from './fixtures'
import { apiOrigin, devOrigin } from './servers'

test('live API enforces exact CORS and correlates safe errors', async ({ request }) => {
  const url = apiOrigin + readinessPath
  const allowed = await request.get(url, { headers: { Origin: devOrigin, 'X-Request-ID': 'caller-supplied' } })
  expect(allowed.status()).toBe(200)
  expect(allowed.headers()['access-control-allow-origin']).toBe(devOrigin)
  expect(allowed.headers()['access-control-expose-headers']).toBe('X-Request-ID, Retry-After, X-Provider-Error')
  expect(allowed.headers()).not.toHaveProperty('access-control-allow-credentials')
  const requestId = allowed.headers()['x-request-id']
  expect(requestId).toMatch(/^[0-9a-f]{32}$/)

  const unrelated = 'https://unrelated.example.test'
  const denied = await request.get(url, { headers: { Origin: unrelated } })
  expect(denied.status()).toBe(200)
  expect(denied.headers()).not.toHaveProperty('access-control-allow-origin')
  expect(denied.headers()['x-request-id']).not.toBe(requestId)

  const preflight = { 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization' }
  const permitted = await request.fetch(url, { method: 'OPTIONS', headers: { ...preflight, Origin: devOrigin } })
  expect(permitted.status()).toBe(200)
  expect(permitted.headers()['access-control-allow-methods']).toBe('GET, PUT, DELETE')
  expect(permitted.headers()['access-control-allow-origin']).toBe(devOrigin)
  const rejected = await request.fetch(url, { method: 'OPTIONS', headers: { ...preflight, Origin: unrelated } })
  expect(rejected.status()).toBe(400)
  expect(rejected.headers()).not.toHaveProperty('access-control-allow-origin')

  const missing = await request.get(apiOrigin + '/unknown-fixture-path', { headers: { Origin: devOrigin } })
  expect(missing.status()).toBe(404)
  expect(missing.headers()['access-control-allow-origin']).toBe(devOrigin)
  expect(await missing.json()).toEqual({ error: {
    code: 'NOT_FOUND', message: 'The requested resource was not found.', request_id: missing.headers()['x-request-id'],
  } })
  expect(missing.headers()['x-request-id']).not.toBe(requestId)
  const unsupported = await request.post(apiOrigin + registryPath)
  expect(unsupported.status()).toBe(405)
  expect(unsupported.headers().allow).toBe('GET')
  expect((await unsupported.json()).error).toMatchObject({ code: 'METHOD_NOT_ALLOWED', request_id: unsupported.headers()['x-request-id'] })
})
