import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { ReadOptions } from '../../api/client'
import { isCoordinates, searchWeatherLocations } from '../../api/weather'
import type { Coordinates, LocationSearch } from '../../api/weather'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { locationContext } from './weatherFormatting'

export type SelectedLocation = Coordinates & {
  label: string
  context?: string
  attribution?: LocationSearch['attribution']
  state?: string | null
  district?: string | null
  locality?: string | null
}

const coordinatePattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
const gpsErrors: Record<number, string> = {
  1: 'Location access was denied. Search for a place or enter coordinates instead.',
  2: 'Your position is unavailable. Try again or choose a location manually.',
  3: 'Finding your position timed out. Try again or choose a location manually.',
}

function LocationAttribution({ source }: { source: LocationSearch['attribution'] }) {
  return <p className="mt-3 text-xs text-muted">
    Location data from <a className="underline" href={source.data_source_url}>{source.data_source}</a> via{' '}
    <a className="underline" href={source.url}>{source.name}</a> ·{' '}
    <a className="underline" href={source.license_url}>{source.license}</a>. {source.changes}
  </p>
}

function SearchResults({ query, onSelect }: { query: string; onSelect: (location: SelectedLocation) => void }) {
  const search = useCallback((options: ReadOptions) => searchWeatherLocations(query, options), [query])
  const { state, retry } = useApiRequest(search)
  if (state.status === 'loading') return <Spinner label="Searching locations…" />
  if (state.status === 'error') return <ApiErrorState heading="Location search unavailable" error={state.error} onRetry={retry} retryLabel="Retry search" />

  const { results, attribution } = state.data
  const matches = results.map((result) => ({ result, context: locationContext(result) }))
  const labels = matches.map(({ result, context }) => `${result.name}, ${context}`)
  return (
    <div>
      <p role="status" className="mb-2 text-sm text-muted">
        {matches.length ? `${matches.length} ${matches.length === 1 ? 'location' : 'locations'} found` : 'No locations found. Try another place name, a postal code, or coordinates.'}
      </p>
      {matches.length > 0 && (
        <ul aria-label="Location search results" className="grid gap-2">
          {matches.map(({ result, context }, index) => {
            const qualifier = labels.indexOf(labels[index]) === labels.lastIndexOf(labels[index])
              ? context : [context, `${result.latitude.toFixed(4)}°, ${result.longitude.toFixed(4)}°`].filter(Boolean).join(' · ')
            return <li key={result.id}>
              <Button variant="outline" className="w-full justify-items-start text-left"
                aria-label={qualifier ? `${result.name}, ${qualifier}` : result.name} onClick={() => onSelect({
                label: result.name, context: qualifier, latitude: result.latitude, longitude: result.longitude, attribution,
                state: result.admin1, district: result.admin2, locality: result.admin4 ?? result.admin3 ?? result.name,
              })}>
                <span className="min-w-0 wrap-anywhere">{result.name}{qualifier && <span className="block text-sm font-normal text-muted">{qualifier}</span>}</span>
              </Button>
            </li>
          })}
        </ul>
      )}
      <LocationAttribution source={attribution} />
    </div>
  )
}

function ManualCoordinates({ onSelect, onEdit }: { onSelect: (location: SelectedLocation) => void; onEdit: () => void }) {
  const [errors, setErrors] = useState({ latitude: '', longitude: '' })
  const latitudeRef = useRef<HTMLInputElement>(null)
  const longitudeRef = useRef<HTMLInputElement>(null)

  function selectCoordinates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onEdit()
    const values = new FormData(event.currentTarget)
    const latitudeText = String(values.get('latitude') ?? '').trim()
    const longitudeText = String(values.get('longitude') ?? '').trim()
    const latitude = coordinatePattern.test(latitudeText) ? Number(latitudeText) : NaN
    const longitude = coordinatePattern.test(longitudeText) ? Number(longitudeText) : NaN
    if (isCoordinates({ latitude, longitude })) {
      onSelect({ label: 'Selected coordinates', context: `${latitude}°, ${longitude}°`, latitude, longitude })
      return
    }
    const latitudeError = !Number.isFinite(latitude) || Math.abs(latitude) > 90 ? 'Enter a latitude between −90 and 90.' : ''
    const longitudeError = !Number.isFinite(longitude) || Math.abs(longitude) > 180 ? 'Enter a longitude between −180 and 180.' : ''
    setErrors({ latitude: latitudeError, longitude: longitudeError })
    if (latitudeError) latitudeRef.current?.focus()
    else longitudeRef.current?.focus()
  }

  return (
    <details className="min-w-0 border-t border-line pt-3">
      <summary className="cursor-pointer rounded-control py-2 text-sm font-semibold text-action-ink">Enter coordinates manually</summary>
      <form noValidate className="mt-3 grid gap-3" onSubmit={selectCoordinates} onChange={onEdit}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input ref={latitudeRef} name="latitude" label="Latitude" inputMode="decimal" autoComplete="off" maxLength={32} required
            error={errors.latitude || undefined} onChange={() => setErrors((previous) => ({ ...previous, latitude: '' }))} />
          <Input ref={longitudeRef} name="longitude" label="Longitude" inputMode="decimal" autoComplete="off" maxLength={32} required
            error={errors.longitude || undefined} onChange={() => setErrors((previous) => ({ ...previous, longitude: '' }))} />
        </div>
        <Button type="submit" className="justify-self-start">Use coordinates</Button>
      </form>
    </details>
  )
}

function LocationEditor({ onSelect, focusSearch }: { onSelect: (location: SelectedLocation) => void; focusSearch: boolean }) {
  const [search, setSearch] = useState({ term: '' })
  const [debounced, setDebounced] = useState(search)
  const [gps, setGps] = useState<{ status: 'idle' | 'loading' } | { status: 'error'; message: string }>({ status: 'idle' })
  const gpsAttempt = useRef(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const query = search.term.trim()

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 400)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (focusSearch) searchRef.current?.focus()
    return () => { gpsAttempt.current += 1 }
  }, [focusSearch])

  function dismissGps() {
    gpsAttempt.current += 1
    setGps({ status: 'idle' })
  }

  function locate() {
    if (!window.isSecureContext) {
      setGps({ status: 'error', message: 'Device location requires a secure connection. Search or enter coordinates instead.' })
      return
    }
    if (!navigator.geolocation) {
      setGps({ status: 'error', message: 'This browser does not support device location. Search or enter coordinates instead.' })
      return
    }
    const attempt = ++gpsAttempt.current
    setGps({ status: 'loading' })
    function unavailable(message: string) {
      if (gpsAttempt.current === attempt) setGps({ status: 'error', message })
    }
    try {
      navigator.geolocation.getCurrentPosition(({ coords: { latitude, longitude } }) => {
        if (gpsAttempt.current !== attempt) return
        if (!isCoordinates({ latitude, longitude })) {
          unavailable(gpsErrors[2])
          return
        }
        // The provider uses model grid cells. Device-level precision is unnecessary for this forecast.
        onSelect({ label: 'Current location', latitude: Number(latitude.toFixed(4)), longitude: Number(longitude.toFixed(4)) })
      }, (error) => unavailable(gpsErrors[error.code] ?? gpsErrors[2]), { timeout: 10_000, maximumAge: 0 })
    } catch {
      unavailable(gpsErrors[2])
    }
  }

  return (
    <div className="grid gap-4">
      <Input ref={searchRef} type="search" label="Search Indian places or postal codes" value={search.term} maxLength={100}
        autoComplete="off" helperText="Use at least two characters. You can search in English or Hindi."
        onChange={(event) => { dismissGps(); setSearch({ term: event.target.value }) }} />
      {Array.from(query).length >= 2 && debounced === search && <SearchResults query={query} onSelect={onSelect} />}
      <div>
        <Button variant="secondary" onClick={locate} loading={gps.status === 'loading'} loadingText="Finding your position…">Use my location</Button>
        {gps.status === 'error' && <Alert variant="warning" announcement="polite" className="mt-3">{gps.message}</Alert>}
      </div>
      <ManualCoordinates onSelect={onSelect} onEdit={dismissGps} />
    </div>
  )
}

export function LocationSelector({ location, onSelect, heading = 'Choose a location' }: {
  location: SelectedLocation | null
  onSelect: (location: SelectedLocation) => void
  heading?: string
}) {
  const [editing, setEditing] = useState(false)
  const selectedRef = useRef<HTMLParagraphElement>(null)
  const titleId = useId()
  const controlsId = useId()
  useEffect(() => { if (location && !editing) selectedRef.current?.focus({ preventScroll: true }) }, [editing, location])

  function select(next: SelectedLocation) {
    onSelect(next)
    setEditing(false)
  }

  return (
    <section aria-labelledby={titleId}>
      <Card header={<h2 id={titleId} className="text-xl font-bold">{heading}</h2>}>
        {location && <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p ref={selectedRef} tabIndex={-1} className="w-fit rounded-control font-heading text-lg font-bold wrap-anywhere">{location.label}</p>
            {location.context && <p className="text-sm text-muted wrap-anywhere">{location.context}</p>}
            {location.attribution && <LocationAttribution source={location.attribution} />}
          </div>
          <Button variant="outline" onClick={() => setEditing(!editing)} aria-expanded={editing} aria-controls={controlsId}>
            {editing ? 'Keep this location' : 'Change location'}
          </Button>
        </div>}
        <div id={controlsId} hidden={location !== null && !editing} className={location ? 'mt-4' : undefined}>
          {(!location || editing) && <LocationEditor onSelect={select} focusSearch={editing} />}
        </div>
      </Card>
    </section>
  )
}
