import { getFrontendConfig } from '../config/env'
import { ApiError, clientError, readAssistantError, readProviderError, readRequestId, responseError } from './errors'
import type { ResponseMetadata } from './errors'

const defaultTimeoutMs = 15_000

// Only validated, successful responses count as evidence of API connectivity.
// Keep no response data or authentication information in this notification.
let apiSuccessVersion = 0
const apiSuccessListeners = new Set<() => void>()
export const getApiSuccessVersion = () => apiSuccessVersion
export function subscribeApiSuccess(listener: () => void) {
  apiSuccessListeners.add(listener)
  return () => { apiSuccessListeners.delete(listener) }
}
const endpointPath = /^\/(?:[a-z\d._~-]+(?:\/[a-z\d._~-]+)*\/?)?$/i
const jsonContentType = /^application\/(?:json|[a-z\d!#$%&'*.^_`|~-]+\+json)$/i

type QueryValue = string | number | boolean | null | undefined
type ResponseGuard<T> = (value: unknown) => value is T

export type RequestOptions = {
  method?: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS'
  query?: Readonly<Record<string, QueryValue | readonly QueryValue[]>>
  headers?: HeadersInit
  json?: unknown
  timeoutMs?: number
  signal?: AbortSignal
  getIdToken?: () => Promise<string>
}

export type ReadOptions = Pick<RequestOptions, 'timeoutMs' | 'signal'>

function createRequest(path: string, options: RequestOptions, signal: AbortSignal): Request {
  if (!endpointPath.test(path) || /\s/.test(path) || path.split('/').some((segment) => segment === '.' || segment === '..')) {
    throw clientError('client')
  }
  const { apiBaseUrl } = getFrontendConfig()
  const url = new URL(apiBaseUrl + path)
  if (options.getIdToken && url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw clientError('client')
  }
  for (const [key, value] of Object.entries(options.query ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item != null) url.searchParams.append(key, String(item))
    }
  }

  const headers = new Headers(options.headers)
  headers.delete('Authorization')
  headers.set('Accept', 'application/json')
  let body: string | undefined
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.json)
    if (body === undefined) throw clientError('client')
  }
  return new Request(url, { method: options.method ?? 'GET', headers, body, signal, credentials: 'omit', redirect: 'error',
    ...(path === '/health/ready' && { cache: 'no-store' }) })
}

async function readResponse<T>(
  response: Response,
  guard: ResponseGuard<T>,
  metadata: ResponseMetadata,
): Promise<T> {
  const contentType = (response.headers.get('content-type') ?? '').split(';', 1)[0].trim()
  if (!jsonContentType.test(contentType)) {
    void response.body?.cancel().catch(() => undefined)
    if (!response.ok) throw responseError(response.status, metadata)
    throw clientError('invalid_response', metadata)
  }

  let text: string
  try {
    text = await response.text()
  } catch {
    if (!response.ok) throw responseError(response.status, metadata)
    throw clientError('network', metadata)
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    if (!response.ok) throw responseError(response.status, metadata)
    throw clientError('invalid_response', metadata)
  }
  if (!response.ok) throw responseError(response.status, metadata, data)
  if (!guard(data)) throw clientError('invalid_response', metadata)
  return data
}

export async function requestJson<T>(
  path: string,
  guard: ResponseGuard<T>,
  options: RequestOptions = {},
): Promise<T> {
  const { signal, timeoutMs = defaultTimeoutMs } = options
  if (signal?.aborted) throw clientError('cancelled')
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) throw clientError('client')

  const controller = new AbortController()
  let request: Request
  try {
    request = createRequest(path, options, controller.signal)
  } catch {
    throw clientError('client')
  }
  if (signal?.aborted) throw clientError('cancelled')

  let metadata: ResponseMetadata | undefined
  let interrupt!: (error: ApiError) => void
  const interrupted = new Promise<never>((_, reject) => { interrupt = reject })
  const abort = (kind: 'cancelled' | 'timeout') => {
    interrupt(clientError(kind, metadata))
    controller.abort()
  }
  const onAbort = () => abort('cancelled')
  const timer = setTimeout(() => abort('timeout'), timeoutMs)
  signal?.addEventListener('abort', onAbort, { once: true })

  const execute = async () => {
    if (options.getIdToken) {
      let token: string
      try {
        token = await options.getIdToken()
      } catch {
        throw clientError('authentication')
      }
      request.signal.throwIfAborted()
      if (typeof token !== 'string' || token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
        throw clientError('authentication')
      }
      request.headers.set('Authorization', 'Bearer ' + token)
    }
    let response: Response
    try {
      response = await fetch(request)
    } catch {
      throw clientError('network')
    }
    request.signal.throwIfAborted()
    const assistantError = readAssistantError(response.status, response.headers.get('X-Assistant-Error'))
    const retryAfter = response.headers.get('Retry-After') ?? ''
    const retryAfterSeconds = /^\d{1,5}$/.test(retryAfter) && Number(retryAfter) <= 86_400
      ? Number(retryAfter) : undefined
    const providerError = readProviderError(response.status, response.headers.get('X-Provider-Error'))
    metadata = { status: response.status, retryAfterSeconds, requestId: readRequestId(response.headers.get('X-Request-ID')),
      assistantError, providerError }
    return readResponse(response, guard, metadata)
  }

  try {
    const data = await Promise.race([interrupted, execute()])
    if (path !== '/health/ready') {
      apiSuccessVersion += 1
      apiSuccessListeners.forEach((listener) => listener())
    }
    return data
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw clientError('client', metadata)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}
