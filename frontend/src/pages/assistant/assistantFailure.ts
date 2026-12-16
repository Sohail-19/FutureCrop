import { ApiError } from '../../api/errors'

export function assistantFailure(error: unknown, action: 'chat' | 'history', fallback?: string) {
  const otherwise = fallback ?? (action === 'history' ? 'history_error' : 'provider_error')
  if (!(error instanceof ApiError)) return otherwise
  switch (error.assistantError) {
    case 'auth-unconfigured': return 'auth_server_unconfigured'
    case 'auth-unavailable': return 'auth_server_unavailable'
    case 'history-unavailable': return 'history_unavailable'
    case 'provider-quota': return 'provider_quota'
    case 'provider-configuration': return 'provider_configuration'
    case 'provider-unavailable': return 'provider_unavailable'
    case 'assistant-unconfigured': return 'unconfigured'
  }
  if (error.kind === 'authentication' || error.status === 401) return 'authentication_error'
  if (error.kind === 'network') return 'connection_error'
  if (error.kind === 'invalid_response') return 'response_error'
  if (error.kind === 'timeout' || error.status === 504) return 'timeout'
  if (error.status === 503 && action === 'history') return 'history_unavailable'
  if (action === 'history') return otherwise
  if (error.status === 429) return 'quota'
  if (error.status === 409) return 'duplicate'
  if (error.status === 422) return 'validation'
  return otherwise
}
