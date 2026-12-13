export type ApplicationInfo = { name: string; status: 'running' }
export type LivenessResponse = { status: 'alive' }
export type ReadinessResponse = { status: 'ready' }

export const moduleIds = ['crop', 'weather', 'market', 'schemes', 'assistant'] as const
export type ModuleId = (typeof moduleIds)[number]

export type ModuleMetadata = {
  id: ModuleId
  name: string
  status: 'planned' | 'partial' | 'available'
  planned_features: number
}

export type ModuleDiscoveryResponse = {
  modules: ModuleMetadata[]
  total_planned_features: number
}
