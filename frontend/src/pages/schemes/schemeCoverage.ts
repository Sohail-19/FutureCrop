import type { Summary } from '../../api/schemes'

export function centralForState(scheme: Summary, state: string) {
  return scheme.scope === 'central' && (scheme.coverage === 'national' || scheme.states.includes(state))
}
