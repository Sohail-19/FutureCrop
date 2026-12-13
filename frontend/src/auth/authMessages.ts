export type AuthAction = 'login' | 'register' | 'reset'
export const resetConfirmation = 'reset_confirmation'

function providerCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? error.code : undefined
}

export function resetWasAccepted(error: unknown) {
  const code = providerCode(error)
  return code === 'auth/user-not-found' || code === 'auth/user-disabled'
}

export function authMessage(action: AuthAction, error: unknown) {
  const code = providerCode(error)
  if (code === 'auth/network-request-failed') return 'auth_network'
  if (code === 'auth/too-many-requests') return 'auth_rate_limit'
  if (code === 'auth/operation-not-allowed' || code === 'auth/invalid-api-key' || code === 'auth/app-not-authorized') {
    return 'auth_configuration_unavailable'
  }
  if (action === 'login') return 'auth_login_failed'
  if (action === 'register') return 'auth_registration_failed'
  return 'auth_reset_failed'
}
