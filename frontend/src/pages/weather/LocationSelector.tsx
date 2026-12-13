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
import { reverseGeocodeDevice } from './deviceLocation'
import type { NameLookupFailure } from './deviceLocation'
import { locationContext } from './weatherFormatting'

export type SelectedLocation = Coordinates & {
  label: string
  context?: string
  attribution?: LocationSearch['attribution']
  state?: string | null
  district?: string | null
  locality?: string | null
  deviceName?: 'resolved' | NameLookupFailure
}

const coordinatePattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
const gpsErrors: Record<number, string> = {
  1: 'Location access was denied. Search for a place or enter coordinates instead.',
  2: 'Your position is unavailable. Try again or choose a location manually.',
  3: 'Finding your position timed out. Try again or choose a location manually.',
}

type GpsState = { status: 'idle' | 'consent' | 'locating' }
  | { status: 'resolving'; location: SelectedLocation }
  | { status: 'error'; message: string }

function gpsUnavailableMessage() {
  if (!window.isSecureContext) return 'Device location requires a secure connection. Search or enter coordinates instead.'
  if (!navigator.geolocation) return 'This browser does not support device location. Search or enter coordinates instead.'
}

function lookupFailureMessage(failure: NameLookupFailure) {
  switch (failure.kind) {
    case 'network': return 'The browser could not reach BigDataCloud. Check your connection or this site’s blocking settings.'
    case 'timeout': return 'The BigDataCloud lookup timed out.'
    case 'invalid': return 'BigDataCloud returned a location that could not be verified.'
    case 'http': return `BigDataCloud returned an error (HTTP ${failure.status}).`
    case 'no-name': return 'BigDataCloud did not provide a locality or city for this position.'
  }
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

function LocationEditor({ onSelect, mode }: { onSelect: (location: SelectedLocation) => void; mode: 'initial' | 'search' | 'retry' }) {
  const [search, setSearch] = useState({ term: '' })
  const [debounced, setDebounced] = useState(search)
  const [gps, setGps] = useState<GpsState>({ status: mode === 'retry' ? 'consent' : 'idle' })
  const gpsAttempt = useRef<AbortController | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const gpsButton = useRef<HTMLButtonElement>(null)
  const consentButton = useRef<HTMLButtonElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const restoreGpsFocus = useRef(false)
  const consentId = useId()
  const query = search.term.trim()
  const gpsBusy = gps.status === 'locating' || gps.status === 'resolving'

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 400)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (mode === 'search') searchRef.current?.focus()
    if (mode === 'retry') consentButton.current?.focus()
    return () => gpsAttempt.current?.abort()
  }, [mode])

  useEffect(() => {
    if (gpsBusy) cancelButton.current?.focus()
  }, [gpsBusy])

  useEffect(() => {
    if (gps.status === 'error' || (gps.status === 'idle' && restoreGpsFocus.current)) {
      restoreGpsFocus.current = false
      gpsButton.current?.focus()
    }
  }, [gps.status])

  function dismissGps() {
    gpsAttempt.current?.abort()
    gpsAttempt.current = null
    setGps({ status: 'idle' })
  }

  function select(location: SelectedLocation) {
    dismissGps()
    onSelect(location)
  }

  function openConsent() {
    const message = gpsUnavailableMessage()
    setGps(message ? { status: 'error', message } : { status: gps.status === 'consent' ? 'idle' : 'consent' })
  }

  function locate(resolveName: boolean) {
    if (gpsAttempt.current) return
    const message = gpsUnavailableMessage()
    if (message) return setGps({ status: 'error', message })
    const attempt = new AbortController()
    gpsAttempt.current = attempt
    setGps({ status: 'locating' })
    function unavailable(message: string) {
      if (attempt.signal.aborted) return
      gpsAttempt.current = null
      setGps({ status: 'error', message })
    }
    try {
      navigator.geolocation.getCurrentPosition(async ({ coords: { latitude, longitude } }) => {
        if (attempt.signal.aborted) return
        const location = { label: 'Current location', latitude, longitude }
        if (!isCoordinates(location)) return unavailable(gpsErrors[2])
        if (!resolveName) return select(location)

        setGps({ status: 'resolving', location })
        const { place, failure } = await reverseGeocodeDevice(location, attempt.signal)
        if (attempt.signal.aborted) return
        select({ ...location, ...place, label: place?.locality ?? location.label,
          deviceName: place?.locality ? 'resolved' : failure })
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
      {Array.from(query).length >= 2 && debounced === search && <SearchResults query={query} onSelect={select} />}
      <div>
        <Button ref={gpsButton} variant="secondary" onClick={openConsent} disabled={gpsBusy}
          aria-expanded={gps.status === 'consent'} aria-controls={consentId}>Use my location</Button>
        <div id={consentId} hidden={gps.status !== 'consent'} className="mt-3">
          <p className="text-sm text-muted">To find your place name, FutureCrop sends your device coordinates directly to BigDataCloud. BigDataCloud receives your public IP address and uses it with your coordinates to improve IP geolocation.{' '}
            <a className="underline" href="https://www.bigdatacloud.com/privacy-and-cookie-policy" target="_blank" rel="noreferrer">BigDataCloud privacy policy (opens in a new tab)</a>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button ref={consentButton} onClick={() => locate(true)}>Share device location and find name</Button>
            <Button variant="outline" onClick={() => locate(false)}>Use coordinates only</Button>
          </div>
        </div>
        {gpsBusy && <div className="mt-3 grid gap-2">
          <Spinner label={gps.status === 'resolving' ? 'Finding your place name…' : 'Finding your position…'} />
          <div className="flex flex-wrap gap-2">
            {gps.status === 'resolving' && <Button variant="outline" onClick={() => select(gps.location)}>Use coordinates now</Button>}
            <Button ref={cancelButton} variant="outline" onClick={() => { restoreGpsFocus.current = true; dismissGps() }}>Cancel device location</Button>
          </div>
        </div>}
        {gps.status === 'error' && <Alert variant="warning" announcement="polite" className="mt-3">{gps.message}</Alert>}
      </div>
      <ManualCoordinates onSelect={select} onEdit={dismissGps} />
    </div>
  )
}

export function LocationSelector({ location, onSelect, heading = 'Choose a location' }: {
  location: SelectedLocation | null
  onSelect: (location: SelectedLocation) => void
  heading?: string
}) {
  const [editing, setEditing] = useState<'search' | 'retry' | null>(null)
  const selectedRef = useRef<HTMLParagraphElement>(null)
  const titleId = useId()
  const controlsId = useId()
  useEffect(() => { if (location && !editing) selectedRef.current?.focus({ preventScroll: true }) }, [editing, location])

  function select(next: SelectedLocation) {
    onSelect(next)
    setEditing(null)
  }

  return (
    <section aria-labelledby={titleId}>
      <Card header={<h2 id={titleId} className="text-xl font-bold">{heading}</h2>}>
        {location && <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p ref={selectedRef} tabIndex={-1} className="w-fit rounded-control font-heading text-lg font-bold wrap-anywhere">{location.label}</p>
            {location.context && <p className="text-sm text-muted wrap-anywhere">{location.context}</p>}
            {location.attribution && <LocationAttribution source={location.attribution} />}
            {location.deviceName === 'resolved' && <p className="mt-1 text-xs text-muted">Place name by BigDataCloud</p>}
            {location.deviceName && location.deviceName !== 'resolved' && <div role="status" className="mt-1 text-sm text-muted">
              <p>Place name unavailable. Using your device coordinates.</p>
              <p>{lookupFailureMessage(location.deviceName)}</p>
            </div>}
          </div>
          <div className="flex flex-wrap gap-2">
            {!editing && location.deviceName && location.deviceName !== 'resolved' && (
              <Button variant="secondary" onClick={() => setEditing('retry')} aria-controls={controlsId}>Retry name lookup</Button>
            )}
            <Button variant="outline" onClick={() => setEditing(editing ? null : 'search')} aria-expanded={editing !== null} aria-controls={controlsId}>
              {editing ? 'Keep this location' : 'Change location'}
            </Button>
          </div>
        </div>}
        <div id={controlsId} hidden={location !== null && !editing} className={location ? 'mt-4' : undefined}>
          {(!location || editing) && <LocationEditor key={`${location ? 'selected' : 'unselected'}-${editing ?? 'initial'}`}
            onSelect={select} mode={editing ?? 'initial'} />}
        </div>
      </Card>
    </section>
  )
}
