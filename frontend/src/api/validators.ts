import { moduleIds } from './types'
import type { ApplicationInfo, LivenessResponse, ModuleDiscoveryResponse, ModuleId,
  ModuleMetadata, ReadinessResponse } from './types'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonempty(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function isApplicationInfo(value: unknown): value is ApplicationInfo {
  return isRecord(value) && isNonempty(value.name) && value.status === 'running'
}

export function isLiveness(value: unknown): value is LivenessResponse {
  return isRecord(value) && value.status === 'alive'
}

export function isReadiness(value: unknown): value is ReadinessResponse {
  return isRecord(value) && value.status === 'ready'
}

export function isModuleId(value: unknown): value is ModuleId {
  return moduleIds.some((id) => id === value)
}

export function isModuleMetadata(value: unknown): value is ModuleMetadata {
  return isRecord(value) && isModuleId(value.id) && isNonempty(value.name) &&
    (value.status === 'planned' || (value.id === 'weather' && value.status === 'available') ||
      ((value.id === 'crop' || value.id === 'market' || value.id === 'schemes' || value.id === 'assistant') && value.status === 'partial')) && isPositiveInteger(value.planned_features)
}

export function isModuleDiscovery(value: unknown): value is ModuleDiscoveryResponse {
  if (!isRecord(value) || !Array.isArray(value.modules) || value.modules.length !== moduleIds.length ||
      !value.modules.every(isModuleMetadata) || !isPositiveInteger(value.total_planned_features)) {
    return false
  }

  const ids = new Set(value.modules.map((module) => module.id))
  const total = value.modules.reduce((sum, module) => sum + module.planned_features, 0)
  return ids.size === moduleIds.length && total === value.total_planned_features
}
