export const dashboardStarters = ['starter_soil', 'starter_water', 'starter_prices'] as const
export const assistantStarters = ['starter_rice', ...dashboardStarters] as const

export type DashboardStarter = typeof dashboardStarters[number]

export function readDashboardStarter(state: unknown) {
  if (state && typeof state === 'object' && 'assistantStarter' in state) {
    return dashboardStarters.find((starter) => starter === state.assistantStarter)
  }
}
