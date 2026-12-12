export const accountPath = '/account'
export const authSetupMessage = 'Authentication configuration is required. Ask the project owner to configure Firebase.'

export function readReturnPath(state: unknown) {
  if (state && typeof state === 'object' && 'returnTo' in state && state.returnTo === accountPath) return state.returnTo
  return '/'
}
