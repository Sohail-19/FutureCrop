import { useLocale } from '../../i18n/useLocale'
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
import { locationContext, locationDisplay, weatherNumber } from './weatherFormatting'

export type SelectedLocation = Coordinates & {
  label: string
  labelKey?: 'device_location' | 'last_device_location' | 'manual_location' | 'saved_coordinates'
  context?: string
  attribution?: LocationSearch['attribution']
  state?: string | null
  district?: string | null
  locality?: string | null
  deviceName?: 'resolved' | NameLookupFailure
}

const coordinatePattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
const gpsErrors: Record<number, string> = {
  1: 'gps_denied',
  2: 'gps_unavailable',
  3: 'gps_timeout',
}

type GpsState = { status: 'idle' | 'consent' | 'locating' }
  | { status: 'resolving'; location: SelectedLocation }
  | { status: 'error'; message: string }

function gpsUnavailableMessage() {
  if (!window.isSecureContext) return 'gps_requires_secure'
  if (!navigator.geolocation) return 'gps_unsupported'
}

function lookupFailureMessage(failure: NameLookupFailure) {
  switch (failure.kind) {
    case 'network': return 'gps_lookup_network'
    case 'timeout': return 'gps_lookup_timeout'
    case 'invalid': return 'gps_lookup_invalid'
    case 'http': return 'gps_lookup_http'
    case 'no-name': return 'gps_lookup_no_name'
  }
}

function LocationAttribution({ source }: { source: LocationSearch['attribution'] }) {
  const { t } = useLocale('weather')
  return <p className="mt-3 text-xs text-muted">
    {t('location_data_from')} <a className="underline" href={source.data_source_url}>{source.data_source}</a> {t('via')}{' '}
    <a className="underline" href={source.url}>{source.name}</a> ·{' '}
    <a className="underline" href={source.license_url}>{source.license}</a>. {t('normalized_provider_data')}
  </p>
}

function SearchResults({ query, onSelect }: { query: string; onSelect: (location: SelectedLocation) => void }) {
  const { t } = useLocale('weather')
  const search = useCallback((options: ReadOptions) => searchWeatherLocations(query, options), [query])
  const { state, retry } = useApiRequest(search)
  if (state.status === 'loading') return <Spinner label={t('searching_locations')} />
  if (state.status === 'error') return <ApiErrorState heading={t('location_search_unavailable')} error={state.error} onRetry={retry} retryLabel={t('retry_search')} />

  const { results, attribution } = state.data
  const matches = results.map((result) => ({ result, context: locationContext(result) }))
  const labels = matches.map(({ result, context }) => `${result.name}, ${context}`)
  return (
    <div>
      <p role="status" className="mb-2 text-sm text-muted">
        {matches.length ? t('location_count', { count: matches.length, amount: weatherNumber(matches.length) }) : t('no_locations')}
      </p>
      {matches.length > 0 && (
        <ul aria-label={t('location_search_results')} className="grid gap-2">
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
  const { t } = useLocale('weather')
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
      onSelect({ label: 'Selected coordinates', labelKey: 'manual_location', context: `${latitude}°, ${longitude}°`, latitude, longitude })
      return
    }
    const latitudeError = !Number.isFinite(latitude) || Math.abs(latitude) > 90 ? 'invalid_latitude' : ''
    const longitudeError = !Number.isFinite(longitude) || Math.abs(longitude) > 180 ? 'invalid_longitude' : ''
    setErrors({ latitude: latitudeError, longitude: longitudeError })
    if (latitudeError) latitudeRef.current?.focus()
    else longitudeRef.current?.focus()
  }

  return (
    <details className="min-w-0 border-t border-line pt-3">
      <summary className="cursor-pointer rounded-control py-2 text-sm font-semibold text-action-ink">{t('enter_coordinates_manually')}</summary>
      <form noValidate className="mt-3 grid gap-3" onSubmit={selectCoordinates} onChange={onEdit}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input ref={latitudeRef} name="latitude" label={t('latitude')} inputMode="decimal" autoComplete="off" maxLength={32} required
            error={errors.latitude ? t(errors.latitude) : undefined} onChange={() => setErrors((previous) => ({ ...previous, latitude: '' }))} />
          <Input ref={longitudeRef} name="longitude" label={t('longitude')} inputMode="decimal" autoComplete="off" maxLength={32} required
            error={errors.longitude ? t(errors.longitude) : undefined} onChange={() => setErrors((previous) => ({ ...previous, longitude: '' }))} />
        </div>
        <Button type="submit" className="justify-self-start">{t('use_coordinates')}</Button>
      </form>
    </details>
  )
}

function LocationEditor({ onSelect, mode }: { onSelect: (location: SelectedLocation) => void; mode: 'initial' | 'search' | 'retry' }) {
  const { t } = useLocale('weather')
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
        const location: SelectedLocation = { label: 'Current location', labelKey: 'device_location', latitude, longitude }
        if (!isCoordinates(location)) return unavailable(gpsErrors[2])
        if (!resolveName) return select(location)

        setGps({ status: 'resolving', location })
        const { place, failure } = await reverseGeocodeDevice(location, attempt.signal)
        if (attempt.signal.aborted) return
        select({ ...location, ...place, label: place?.locality ?? location.label, labelKey: place?.locality ? undefined : location.labelKey,
          deviceName: place?.locality ? 'resolved' : failure })
      }, (error) => unavailable(gpsErrors[error.code] ?? gpsErrors[2]), { timeout: 10_000, maximumAge: 0 })
    } catch {
      unavailable(gpsErrors[2])
    }
  }

  return (
    <div className="grid gap-4">
      <Input ref={searchRef} type="search" label={t('search_indian_places_or_postal_codes')} value={search.term} maxLength={100}
        autoComplete="off" helperText={t('use_at_least_two_characters_you_can_search')}
        onChange={(event) => { dismissGps(); setSearch({ term: event.target.value }) }} />
      {Array.from(query).length >= 2 && debounced === search && <SearchResults query={query} onSelect={select} />}
      <div>
        <Button ref={gpsButton} variant="secondary" onClick={openConsent} disabled={gpsBusy}
          aria-expanded={gps.status === 'consent'} aria-controls={consentId}>{t('use_my_location')}</Button>
        <div id={consentId} hidden={gps.status !== 'consent'} className="mt-3">
          <p className="text-sm text-muted">{t('to_find_your_place_name_futurecrop_sends_your')}{' '}
            <a className="underline" href="https://www.bigdatacloud.com/privacy-and-cookie-policy" target="_blank" rel="noreferrer">{t('bigdatacloud_privacy_policy_opens_in_a_new_tab')}</a>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button ref={consentButton} onClick={() => locate(true)}>{t('share_device_location_and_find_name')}</Button>
            <Button variant="outline" onClick={() => locate(false)}>{t('use_coordinates_only')}</Button>
          </div>
        </div>
        {gpsBusy && <div className="mt-3 grid gap-2">
          <Spinner label={t(gps.status === 'resolving' ? 'finding_place' : 'finding_position')} />
          <div className="flex flex-wrap gap-2">
            {gps.status === 'resolving' && <Button variant="outline" onClick={() => select(gps.location)}>{t('use_coordinates_now')}</Button>}
            <Button ref={cancelButton} variant="outline" onClick={() => { restoreGpsFocus.current = true; dismissGps() }}>{t('cancel_device_location')}</Button>
          </div>
        </div>}
        {gps.status === 'error' && <Alert variant="warning" announcement="polite" className="mt-3">{t(gps.message)}</Alert>}
      </div>
      <ManualCoordinates onSelect={select} onEdit={dismissGps} />
    </div>
  )
}

export function LocationSelector({ location, onSelect, onClear, heading, embedded }: {
  location: SelectedLocation | null
  onSelect: (location: SelectedLocation) => void
  onClear?: () => void
  heading?: string
  embedded?: { editorId: string; open: boolean }
}) {
  const { t } = useLocale('weather')
  const [editing, setEditing] = useState<'search' | 'retry' | null>(null)
  const selectedRef = useRef<HTMLParagraphElement>(null)
  const titleId = useId()
  const localControlsId = useId()
  const controlsId = embedded?.editorId ?? localControlsId
  useEffect(() => { if (!embedded && location && !editing) selectedRef.current?.focus({ preventScroll: true }) }, [editing, embedded, location])

  function select(next: SelectedLocation) {
    onSelect(next)
    setEditing(null)
  }

  const mode = editing ?? (embedded ? 'search' : 'initial')
  const contents = <>
    {location && (!embedded || location.attribution || location.deviceName) && <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {!embedded && <p ref={selectedRef} tabIndex={-1} className="w-fit rounded-control font-heading text-lg font-bold wrap-anywhere">{locationDisplay(location)}</p>}
        {!embedded && location.context && <p className="text-sm text-muted wrap-anywhere">{location.context}</p>}
        {location.attribution && <LocationAttribution source={location.attribution} />}
        {location.deviceName === 'resolved' && <p className="mt-1 text-xs text-muted">{t('place_name_by_bigdatacloud')}</p>}
        {location.deviceName && location.deviceName !== 'resolved' && <div role="status" className="mt-1 text-sm text-muted">
          <p>{t('place_name_unavailable_using_your_device_coordinates')}</p>
          <p>{t(lookupFailureMessage(location.deviceName), { status: location.deviceName.kind === 'http' ? location.deviceName.status : undefined })}</p>
        </div>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!editing && (!embedded || embedded.open) && location.deviceName && location.deviceName !== 'resolved' && (
          <Button variant="secondary" onClick={() => setEditing('retry')} aria-controls={controlsId}>{t('retry_name_lookup')}</Button>
        )}
        {!embedded && <Button variant="outline" onClick={() => setEditing(editing ? null : 'search')} aria-expanded={editing !== null} aria-controls={controlsId}>
          {t(editing ? 'keep_location' : 'change_location')}
        </Button>}
        {onClear && <Button variant="ghost" onClick={() => { setEditing('search'); onClear() }}>{t('clear_weather_location')}</Button>}
      </div>
    </div>}
    <div id={controlsId} hidden={embedded ? !embedded.open : location !== null && !editing}
      className={location && (!embedded || location.attribution || location.deviceName) ? 'mt-3' : undefined}>
      {(embedded ? embedded.open : !location || editing) && <LocationEditor
        key={`${location ? 'selected' : 'unselected'}-${mode}`} onSelect={select} mode={mode} />}
    </div>
  </>
  if (embedded) return <section aria-label={heading ?? t('choose_location')}>{contents}</section>
  return (
    <section aria-labelledby={titleId}>
      <Card header={<h2 id={titleId} className="text-xl font-bold">{heading ?? t('choose_location')}</h2>}>
        {contents}
      </Card>
    </section>
  )
}
