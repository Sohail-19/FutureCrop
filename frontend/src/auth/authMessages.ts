export type AuthAction = 'login' | 'register' | 'reset'
export const resetConfirmation = 'If the address can receive a password reset, Firebase will send a link. Check your inbox and spam folder.'

function providerCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? error.code : undefined
}

export function resetWasAccepted(error: unknown) {
  const code = providerCode(error)
  return code === 'auth/user-not-found' || code === 'auth/user-disabled'
}

export function authMessage(action: AuthAction, error: unknown) {
  const code = providerCode(error)
  if (code === 'auth/network-request-failed') return 'Check your internet connection and try again.'
  if (code === 'auth/too-many-requests') return 'There have been too many attempts. Try again later.'
  if (code === 'auth/operation-not-allowed' || code === 'auth/invalid-api-key' || code === 'auth/app-not-authorized') {
    return 'Authentication is unavailable. Ask the project owner to check its configuration.'
  }
  if (action === 'login') return 'Unable to sign in with those details. Check your email and password, or reset your password.'
  if (action === 'register') return 'Unable to create an account. Check the details, or try signing in or resetting your password.'
  return 'Unable to request a password reset. Try again later.'
}
