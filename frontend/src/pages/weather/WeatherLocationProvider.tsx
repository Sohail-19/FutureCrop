import { useCallback, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../../auth/useAuth'
import type { SelectedLocation } from './LocationSelector'
import { makeLocationChoice, readWeatherLocation, restoreLocation, WeatherLocationContext, writeWeatherLocation } from './weatherLocationSession'
import type { WeatherLocationEntry } from './weatherLocationSession'
import { createSelectedWeatherReads } from './useSelectedWeatherRead'

type Snapshot = WeatherLocationEntry & { location?: SelectedLocation; reads: ReturnType<typeof createSelectedWeatherReads> }

export function WeatherLocationProvider({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const owner = auth.status === 'loading' ? undefined : auth.status === 'ready' ? auth.user?.uid ?? null : null
  const [session, setSession] = useState<{ owner: typeof owner; snapshot?: Snapshot }>(() => {
    const entry = readWeatherLocation()
    const snapshot = entry && { ...entry, location: restoreLocation(entry.choice), reads: createSelectedWeatherReads() }
    return { owner, snapshot: owner === undefined || snapshot?.owner === owner ? snapshot : undefined }
  })
  const selected = owner !== undefined && session.snapshot?.owner === owner ? session.snapshot : undefined
  if (owner !== session.owner) setSession({ owner, snapshot: selected })

  useLayoutEffect(() => {
    if (owner !== undefined) writeWeatherLocation(selected)
  }, [owner, selected])

  const select = useCallback((location: SelectedLocation) => {
    const choice = makeLocationChoice(location)
    if (owner === undefined || !choice) return
    setSession((current) => {
      if (current.owner !== owner) return current
      const previous = current.snapshot
      const reads = previous?.location?.latitude === location.latitude && previous.location.longitude === location.longitude
        ? previous.reads : createSelectedWeatherReads()
      return { owner, snapshot: { owner, choice, location, reads } }
    })
  }, [owner])
  const selectFarm = useCallback(() => {
    if (owner) setSession((current) => current.owner === owner
      ? { owner, snapshot: { owner, choice: { kind: 'farm' }, reads: createSelectedWeatherReads() } } : current)
  }, [owner])
  const clear = useCallback(() => {
    setSession((current) => current.owner === owner && current.snapshot ? { owner } : current)
  }, [owner])
  const clearFarm = useCallback(() => {
    setSession((current) => current.owner === owner && current.snapshot?.choice.kind === 'farm' ? { owner } : current)
  }, [owner])

  return <WeatherLocationContext value={{ ready: owner !== undefined, choice: selected?.choice, location: selected?.location,
    reads: selected?.reads, select, selectFarm, clear, clearFarm }}>{children}</WeatherLocationContext>
}
