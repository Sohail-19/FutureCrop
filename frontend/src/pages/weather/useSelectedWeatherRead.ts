import { useCallback } from 'react'
import { getWeatherAdvisories } from '../../api/advisories'
import type { ReadOptions } from '../../api/client'
import { getWeatherForecast } from '../../api/weather'
import type { Coordinates, WeatherForecast } from '../../api/weather'
import { useApiRequest } from '../../hooks/useApiRequest'

type WeatherPayload = Pick<WeatherForecast, 'requested_coordinates' | 'cache'>
type WeatherRead<T> = (coordinates: Coordinates, options: ReadOptions) => Promise<T>

function retainFresh<T extends WeatherPayload>(request: WeatherRead<T>) {
  let last: T | undefined
  return {
    async read(coordinates: Coordinates, options: ReadOptions): Promise<T> {
      const previous = last?.requested_coordinates
      if (last && previous?.latitude === coordinates.latitude && previous.longitude === coordinates.longitude
        && Date.parse(last.cache.expires_at) > Date.now()) return last
      const result = await request(coordinates, options)
      if (!options.signal?.aborted) last = result
      return result
    },
    clear() { last = undefined },
  }
}

export function createSelectedWeatherReads() {
  return { forecast: retainFresh(getWeatherForecast), advisories: retainFresh(getWeatherAdvisories) }
}

export function useSelectedWeatherRead<T>(coordinates: Coordinates, read: WeatherRead<T>, clear: () => void) {
  const { latitude, longitude } = coordinates
  const load = useCallback((options: ReadOptions) => read({ latitude, longitude }, options), [latitude, longitude, read])
  const request = useApiRequest(load)
  return { ...request, refresh: () => { clear(); request.refresh() } }
}
