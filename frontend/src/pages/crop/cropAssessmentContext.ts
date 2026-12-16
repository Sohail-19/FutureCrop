import { createContext, useContext } from 'react'
import type { CropSite, SuitabilityResponse } from '../../api/crop'
import type { CropDraft } from './cropFields'

export type SessionCropAssessment = { draft: CropDraft; site: CropSite; result: SuitabilityResponse }

export const CropAssessmentContext = createContext<{
  assessment?: SessionCropAssessment
  remember: (assessment: SessionCropAssessment) => void
  clear: () => void
} | null>(null)

export function useCropAssessment() {
  return useContext(CropAssessmentContext)
}
