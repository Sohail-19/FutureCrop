import { useCallback, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../../auth/useAuth'
import { CropAssessmentContext } from './cropAssessmentContext'
import type { SessionCropAssessment } from './cropAssessmentContext'

export function CropAssessmentProvider({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const owner = auth.status === 'ready' ? auth.user?.uid ?? null : null
  const [snapshot, setSnapshot] = useState<{ owner: string | null; assessment?: SessionCropAssessment }>({ owner })
  if (snapshot.owner !== owner) setSnapshot({ owner })

  const remember = useCallback((assessment: SessionCropAssessment) => {
    setSnapshot((current) => current.owner === owner ? { owner, assessment } : current)
  }, [owner])
  const clear = useCallback(() => {
    setSnapshot((current) => current.owner === owner && current.assessment ? { owner } : current)
  }, [owner])

  return <CropAssessmentContext value={{ assessment: snapshot.owner === owner ? snapshot.assessment : undefined, remember, clear }}>
    {children}
  </CropAssessmentContext>
}
