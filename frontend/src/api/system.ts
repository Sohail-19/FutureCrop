import { requestJson } from './client'
import type { ReadOptions } from './client'
import { isApplicationInfo, isLiveness, isReadiness } from './validators'

export function getApplicationInfo(options?: ReadOptions) {
  return requestJson('/', isApplicationInfo, options)
}

export function getLiveness(options?: ReadOptions) {
  return requestJson('/health/live', isLiveness, options)
}

export function getReadiness(options?: ReadOptions) {
  return requestJson('/health/ready', isReadiness, options)
}
