export const accountPath = '/account'
export const profilePath = '/profile'
export const farmProfilePath = '/farm-profile'
export const privateNavigation = [
  { path: accountPath, name: 'Account' },
  { path: profilePath, name: 'Farmer profile' },
  { path: farmProfilePath, name: 'Farm profile' },
] as const
export const authSetupMessage = 'auth_configuration_required'

export function readReturnPath(state: unknown) {
  if (state && typeof state === 'object' && 'returnTo' in state) {
    if (state.returnTo === '/schemes' || state.returnTo === '/assistant') return state.returnTo
    return privateNavigation.find(({ path }) => path === state.returnTo)?.path ?? '/'
  }
  return '/'
}
