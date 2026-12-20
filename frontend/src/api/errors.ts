import { isRecord } from './validators'

const httpErrors = {
  400: ['BAD_REQUEST', 'The request could not be processed.'],
  401: ['UNAUTHORIZED', 'Authentication is required.'],
  403: ['FORBIDDEN', 'You do not have permission to access this resource.'],
  404: ['NOT_FOUND', 'The requested resource was not found.'],
  405: ['METHOD_NOT_ALLOWED', 'This HTTP method is not supported for this resource.'],
  409: ['CONFLICT', 'The request conflicts with the current resource state.'],
  422: ['VALIDATION_ERROR', 'The request contains missing or invalid information.'],
  429: ['RATE_LIMITED', 'Too many requests. Try again later.'],
  500: ['INTERNAL_ERROR', 'An unexpected error occurred.'],
  502: ['BAD_GATEWAY', 'An upstream service returned an invalid response.'],
  503: ['SERVICE_UNAVAILABLE', 'The service is temporarily unavailable.'],
  504: ['GATEWAY_TIMEOUT', 'An upstream service did not respond in time.'],
} as const satisfies Readonly<Partial<Record<number, readonly [string, string]>>>

const clientErrors = {
  network: ['NETWORK_ERROR', 'The API could not be reached or the connection was interrupted.'],
  timeout: ['TIMEOUT', 'The request timed out.'],
  cancelled: ['CANCELLED', 'The request was cancelled.'],
  invalid_response: ['INVALID_RESPONSE', 'The API returned an unexpected response.'],
  client: ['CLIENT_ERROR', 'The API request could not be completed by the client.'],
  authentication: ['AUTHENTICATION_ERROR', 'A valid session could not be obtained. Sign in again.'],
} as const

type HttpCode = (typeof httpErrors)[keyof typeof httpErrors][0] | 'HTTP_ERROR'
type ClientErrorKind = keyof typeof clientErrors
type ClientCode = (typeof clientErrors)[ClientErrorKind][0]

type ApiErrorKind = 'http' | 'validation' | ClientErrorKind

const assistantErrors = ['provider-quota', 'history-unavailable', 'auth-unconfigured', 'auth-unavailable',
  'provider-configuration', 'provider-unavailable', 'provider-response', 'provider-timeout', 'speech-content-limit', 'assistant-unconfigured'] as const

export function readAssistantError(status: number, value: string | null) {
  if (status === 429 && value === 'provider-quota') return value
  if (status === 422 && value === 'speech-content-limit') return value
  if (status === 502 && value === 'provider-response') return value
  if (status === 504 && value === 'provider-timeout') return value
  return status === 503 && value !== 'provider-quota' && value !== 'speech-content-limit' && value !== 'provider-timeout'
    ? assistantErrors.find((known) => known === value) : undefined
}

type ProviderError = 'application-rate-limit' | 'provider-rate-limit' | 'provider-overloaded' | 'concurrency-limit'
export function readProviderError(status: number, value: string | null) {
  if (status === 429 && (value === 'application-rate-limit' || value === 'provider-rate-limit')) return value
  if (status === 503 && (value === 'provider-overloaded' || value === 'concurrency-limit')) return value
  return undefined
}

export type ResponseMetadata = {
  status?: number
  requestId?: string
  assistantError?: typeof assistantErrors[number]
  retryAfterSeconds?: number
  providerError?: ProviderError
}
type ErrorMetadata = ResponseMetadata & { hasErrorEnvelope?: boolean }

const validationSources = ['body', 'path', 'query', 'header', 'cookie', 'request'] as const
type ValidationIssue = {
  source: (typeof validationSources)[number]
  code: 'REQUIRED' | 'INVALID'
}

export class ApiError extends Error {
  readonly status?: number
  readonly requestId?: string
  readonly assistantError?: ResponseMetadata['assistantError']
  readonly retryAfterSeconds?: number
  readonly retryAt?: number
  readonly providerError?: ResponseMetadata['providerError']
  readonly fieldErrors?: readonly ValidationIssue[]
  readonly hasErrorEnvelope: boolean

  constructor(
    readonly kind: ApiErrorKind,
    readonly code: HttpCode | ClientCode,
    message: string,
    { status, requestId, assistantError, providerError, retryAfterSeconds, hasErrorEnvelope = false }: ErrorMetadata = {},
    fieldErrors?: readonly ValidationIssue[],
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.requestId = requestId
    this.assistantError = assistantError
    this.retryAfterSeconds = retryAfterSeconds
    this.providerError = providerError
    const delay = retryAfterSeconds ?? (status === 429 ? 60 : undefined)
    if ((status === 429 || status === 503) && delay !== undefined && delay > 0) {
      this.retryAt = Date.now() + delay * 1000
    }
    this.fieldErrors = fieldErrors
    this.hasErrorEnvelope = hasErrorEnvelope
  }
}

export function clientError(kind: ClientErrorKind, metadata?: ResponseMetadata): ApiError {
  const [code, message] = clientErrors[kind]
  return new ApiError(kind, code, message, metadata)
}

export function readRequestId(value: unknown): string | undefined {
  return typeof value === 'string' && value.length === 32 && /^[0-9a-f]+$/.test(value) ? value : undefined
}

function readValidationIssues(value: unknown): ValidationIssue[] | undefined {
  if (!Array.isArray(value)) return undefined
  const issues: ValidationIssue[] = []
  for (const item of value) {
    if (!isRecord(item) || (item.code !== 'REQUIRED' && item.code !== 'INVALID')) continue
    const source = validationSources.find((candidate) => candidate === item.source)
    if (source && !issues.some((issue) => issue.source === source && issue.code === item.code)) {
      issues.push({ source, code: item.code })
    }
  }
  return issues.length ? issues : undefined
}

export function responseError(status: number, metadata: ResponseMetadata = {}, value?: unknown): ApiError {
  const { requestId } = metadata
  const [code, message] = (httpErrors as Partial<Record<number, readonly [HttpCode, string]>>)[status] ??
    ['HTTP_ERROR', 'The request could not be completed.']
  const error = isRecord(value) && isRecord(value.error) ? value.error : undefined
  const bodyId = error?.code === code && typeof error.message === 'string' ? readRequestId(error.request_id) : undefined
  const hasErrorEnvelope = bodyId !== undefined && (!requestId || requestId === bodyId)
  const fieldErrors = status === 422 && hasErrorEnvelope
    ? readValidationIssues(error?.field_errors)
    : undefined
  return new ApiError(status === 422 ? 'validation' : 'http', code, message,
    { ...metadata, status, requestId: requestId ?? bodyId, hasErrorEnvelope }, fieldErrors)
}
