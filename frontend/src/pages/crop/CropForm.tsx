import { useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { extraTextures } from '../../api/crop'
import type { CropCatalog, CropSite, CropSoil, SuitabilityRequest } from '../../api/crop'
import { seasons, soilTypes } from '../../api/profiles'
import type { FarmProfile } from '../../api/profiles'
import { Icon } from '../../components/Icon'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'

type Draft = {
  state: string; customState: string; zone: '' | NonNullable<CropSite['location']>['zone']
  season: '' | keyof typeof seasons; month: string; ph: string; soil: '' | CropSoil; drainage: '' | 'yes' | 'no'
}
const blank: Draft = { state: '', customState: '', zone: '', season: '', month: '', ph: '', soil: '', drainage: '' }
const soilOptions = [...Object.keys(soilTypes), ...extraTextures]
const hindiDigits = '०१२३४५६७८९'

function mergeFarmSite(manual: CropSite, farm: FarmProfile | null, laboratoryConfirmed: boolean): CropSite {
  if (!farm) return manual
  const source = 'farm_profile'
  return {
    ...manual,
    location: manual.location ?? (farm.state ? { state: farm.state, source } : undefined),
    season: manual.season ?? (farm.growing_season ? { value: farm.growing_season, source } : undefined),
    soil_type: manual.soil_type ?? (farm.soil_type ? { value: farm.soil_type, source } : undefined),
    soil_ph: manual.soil_ph ?? (!laboratoryConfirmed || farm.soil_measurements.ph === null ? undefined :
      { value: farm.soil_measurements.ph, source, laboratory_confirmed: true }),
  }
}

export function CropForm({ catalog, busy, farm, review, onAssess, onClear }: {
  catalog?: CropCatalog; busy: boolean; farm: FarmProfile | null; review?: ReactNode; onAssess: (value: SuitabilityRequest) => void; onClear: () => void
}) {
  const { t, locale } = useLocale('crop')
  const { t: common } = useLocale()
  const [draft, setDraft] = useState(blank)
  const [confirmedLab, setConfirmedLab] = useState<object | null>(null)
  const labConfirmed = farm !== null && confirmedLab === farm.soil_measurements
  const [error, setError] = useState<'ph' | 'state'>()
  const phInput = useRef<HTMLInputElement>(null)
  const customInput = useRef<HTMLInputElement>(null)
  const states = [...new Set(catalog?.crops.map(({ region }) => region.replace(/ plains$/, '')))]
  const months = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' })

  function edit<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }))
    setError(undefined)
    onClear()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const state = (draft.state === 'other' ? draft.customState : draft.state).trim()
    if (draft.state === 'other' && (!state || state.length > 120)) {
      setError('state')
      customInput.current?.focus()
      return
    }
    const phText = draft.ph.trim().replace(/[०-९]/g, (digit) => String(hindiDigits.indexOf(digit)))
    const ph = Number(phText)
    if (phText && (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(phText) || !Number.isFinite(ph) || ph < 0 || ph > 14)) {
      setError('ph')
      phInput.current?.focus()
      return
    }
    const site: CropSite = {}
    if (state) site.location = { state, source: 'manual' }
    if (draft.season) site.season = { value: draft.season, source: 'manual' }
    if (draft.month) site.planting_month = { value: Number(draft.month), source: 'manual' }
    if (phText) site.soil_ph = { value: ph, source: 'laboratory_test' }
    if (draft.soil) site.soil_type = { value: draft.soil, source: 'manual' }
    if (draft.drainage) site.well_drained = { value: draft.drainage === 'yes', source: 'field_observation' }
    const reviewed = mergeFarmSite(site, farm, labConfirmed)
    if (reviewed.location && draft.zone && reviewed.location.state.toLowerCase().trim() === 'tamil nadu') {
      reviewed.location = { ...reviewed.location, zone: draft.zone }
    }
    setError(undefined)
    onAssess({ site: reviewed })
  }

  const unknown = { value: '', label: t('unknown') }
  return <section aria-labelledby="crop-fields">
    <Card surface="glass" header={<div className="flex items-start gap-3">
      <span className="domain-mark grid size-9 shrink-0 place-items-center rounded-control"><Icon name="soil" /></span>
      <div><h2 id="crop-fields" className="text-xl font-bold">{t('field_conditions')}</h2>
        <p className="mt-1 text-sm text-muted">{t('field_conditions_help')}</p></div>
    </div>}>
      {review}
      <form aria-labelledby="crop-fields" noValidate onSubmit={submit} className="grid gap-5">
        <fieldset className="min-w-0">
          <legend className="mb-3 flex items-center gap-2 text-sm font-bold"><Icon name="pin" className="size-4 text-action-ink" />{t('site_season')}</legend>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Select label={t('state')} value={draft.state} onChange={(event) => {
              setDraft((previous) => ({ ...previous, state: event.target.value, zone: '' }))
              setError(undefined)
              onClear()
            }} helperText={!draft.state && farm?.state ? t('farm_field', { value: farm.state }) : undefined}
              options={[unknown, ...states.map((state) => ({ value: state, label: t('place_' + state, { defaultValue: state }) })),
                { value: 'other', label: t('other_state') }]} />
            <Select label={t('season')} value={draft.season}
              helperText={!draft.season && farm?.growing_season ? t('farm_field', { value: common('profile_value_' + farm.growing_season) }) : undefined}
              onChange={(event) => edit('season', event.target.value as Draft['season'])}
              options={[unknown, ...Object.entries(seasons).map(([value, label]) => ({ value, label: common('profile_value_' + value, { defaultValue: label }) }))]} />
            <Select label={t('planting_month')} value={draft.month} onChange={(event) => edit('month', event.target.value)}
              options={[unknown, ...Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: months.format(new Date(Date.UTC(2026, i, 1))) }))]} />
            {draft.state === 'other' && <Input ref={customInput} label={t('state_name')} value={draft.customState} maxLength={120}
              onChange={(event) => edit('customState', event.target.value)} error={error === 'state' ? t('invalid_state') : undefined} />}
            {(draft.state === 'Tamil Nadu' || (!draft.state && farm?.state?.trim().toLowerCase() === 'tamil nadu')) && <Select label={t('site_zone')} value={draft.zone}
              onChange={(event) => edit('zone', event.target.value as Draft['zone'])}
              options={[unknown, { value: 'plains', label: t('plains') }, { value: 'hills', label: t('hills') }]}
              helperText={t('site_zone_help')} />}
          </div>
        </fieldset>
        <fieldset className="min-w-0 border-t border-line pt-3">
          <legend className="pe-2 text-sm font-bold"><span className="flex items-center gap-2"><Icon name="soil" className="size-4 text-action-ink" />{t('soil_evidence')}</span></legend>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Input ref={phInput} label={t('laboratory_ph')} inputMode="decimal" autoComplete="off" maxLength={24} value={draft.ph}
              onChange={(event) => edit('ph', event.target.value)} helperText={!draft.ph && farm && farm.soil_measurements.ph !== null ? t('farm_field', { value: farm.soil_measurements.ph }) : t('ph_help')}
              error={error === 'ph' ? t('invalid_ph') : undefined} />
            <Select label={t('soil_type')} value={draft.soil} onChange={(event) => edit('soil', event.target.value as Draft['soil'])}
              options={[unknown, ...soilOptions.map((value) => ({
                value,
                label: value in soilTypes ? common('profile_value_' + value) : t('texture_' + value),
              }))]} helperText={!draft.soil && farm?.soil_type ? t('farm_field', { value: common('profile_value_' + farm.soil_type) }) : t('soil_type_help')} />
            <Select label={t('drainage')} value={draft.drainage} onChange={(event) => edit('drainage', event.target.value as Draft['drainage'])}
              options={[unknown, { value: 'yes', label: t('well_drained') }, { value: 'no', label: t('poor_drainage') }]}
              helperText={t('drainage_help')} />
          </div>
          {!draft.ph && farm && farm.soil_measurements.ph !== null && <label className="mt-2 flex min-h-11 w-fit items-center gap-2 text-sm">
            <input type="checkbox" checked={labConfirmed} onChange={(event) => {
              setConfirmedLab(event.target.checked ? farm.soil_measurements : null)
              onClear()
            }} />
            {t('farm_confirm_lab')}
          </label>}
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-sm text-muted">{t('missing_guidance')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setDraft(blank); setConfirmedLab(null); setError(undefined); onClear() }}>{t('reset')}</Button>
            <Button type="submit" loading={busy} loadingText={t('assessing')}>{t('assess')}<Icon name="forward" className="size-4" /></Button>
          </div>
        </div>
      </form>
    </Card>
  </section>
}
