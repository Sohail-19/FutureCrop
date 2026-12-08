import { requestJson } from './client'
import type { ReadOptions } from './client'
import { clientError } from './errors'
import type { ModuleId, ModuleMetadata } from './types'
import { isModuleDiscovery, isModuleId, isModuleMetadata } from './validators'

export function getModules(options?: ReadOptions) {
  return requestJson('/api/v1/modules', isModuleDiscovery, options)
}

export async function getModuleStatus(moduleId: ModuleId, options?: ReadOptions) {
  if (!isModuleId(moduleId)) throw clientError('client')
  return requestJson(`/api/v1/${moduleId}/status`,
    (value): value is ModuleMetadata => isModuleMetadata(value) && value.id === moduleId, options)
}
