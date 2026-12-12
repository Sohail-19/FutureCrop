import { requestJson } from './client'
import type { ReadOptions } from './client'
import { isRecord } from './validators'

export type VerifiedIdentity = { uid: string; email: string | null; email_verified: boolean }

function isIdentity(value: unknown): value is VerifiedIdentity {
  return isRecord(value) && typeof value.uid === 'string' && value.uid.length > 0 && value.uid.length <= 128 &&
    (value.email === null || typeof value.email === 'string' && value.email.length > 0 && value.email.length <= 320) &&
    typeof value.email_verified === 'boolean'
}

export function getAuthenticatedIdentity(getIdToken: () => Promise<string>, options: ReadOptions = {}) {
  return requestJson('/api/v1/auth/me', isIdentity, { ...options, getIdToken })
}
