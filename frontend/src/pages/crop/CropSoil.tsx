import { useCallback, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router'
import type { ReadOptions } from '../../api/client'
import { cropIds, member } from '../../api/crop'
import type { CropId } from '../../api/crop'
import { soilTypes } from '../../api/profiles'
import { additionalMethods, additionalProperties, additionalUnits, getFertilizerAdvice, getSoilHealth, growthStages, nutrientBases, nutrientMethods, nutrients, nutrientUnits, phMethods } from '../../api/cropSoil'
import type { AdditionalProperty, AdditionalReading, GrowthStage, Nutrient, NutrientReading, SoilFinding, SoilHealthInput } from '../../api/cropSoil'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import type { Translated } from '../../i18n/localizedText'
import { SourceLinks } from './CropResults'
import { cropPlace, cropText } from './cropCopy'
import { parseReportedNumber } from './cropFields'
import type { FieldSnapshot } from './cropFields'

type AdditionalDraft = Omit<AdditionalReading, 'source' | 'value'> & { value: string }
type NutrientDraft = Omit<NutrientReading, 'source' | 'value'> & { value: string }
type Request<T> = { context: FieldSnapshot; input: T }
type FertilizerInput = SoilHealthInput & { crop: CropId; stage?: GrowthStage }
const empty: NutrientDraft = { value: '', unit: 'unknown', basis: 'unknown', method: 'unknown' }
const statusVariant = {
  low: 'warning', medium: 'info', high: 'warning', acidic: 'info', alkaline: 'info', neutral: 'info',
  missing: 'neutral', unclassified: 'neutral', reported: 'info', check_drainage: 'warning',
} as const
const units = { kg_ha: 'kg/ha', mg_kg: 'mg/kg', ppm: 'ppm', ph: 'pH', ds_m: 'dS/m', percent: '%' } as const

function MessageList({ copy, name, items }: { copy: Translated; name: string; items: string[] }) {
  return items.length > 0 && <ul className="grid list-disc gap-1 ps-4 text-sm wrap-anywhere">{items.map((item, index) =>
    <li key={item}>{cropText(copy, name + '.' + index, item)}</li>)}</ul>
}

function FindingList({ findings, compact = false }: { findings: SoilFinding[]; compact?: boolean }) {
  const { t, locale } = useLocale('crop')
  const { t: common } = useLocale()
  const number = new Intl.NumberFormat(locale, { maximumSignificantDigits: 16 })
  return <ul className={compact ? 'grid gap-2' : 'grid gap-2 sm:grid-cols-2 xl:grid-cols-3'}>
    {findings.map((item) => {
      const value = typeof item.value === 'number' ? number.format(item.value) :
        typeof item.value === 'boolean' ? t(item.value ? 'well_drained' : 'poor_drainage') :
        typeof item.value === 'string' ? t('texture_' + item.value, { defaultValue: common('profile_value_' + item.value) }) : null
      const unit = item.unit === 'unknown' ? t('soil_unit_unknown') : item.unit && units[item.unit]
      return <li key={item.property} className="min-w-0 rounded-control border border-line bg-surface p-3 text-sm wrap-anywhere">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="font-bold">{t('soil_' + item.property)}</p>
          <Badge variant={statusVariant[item.status]}>{t('soil_status_' + item.status)}</Badge>
        </div>
        {value !== null && <p className="my-1 flex flex-wrap gap-x-2">
          <span className="font-semibold tabular-nums">{value} {unit}</span>
          {item.source && <span className="text-muted">{t('source_' + item.source)}</span>}
        </p>}
        {item.basis && <p className="text-muted">{t('soil_basis_' + item.basis)}</p>}
        {item.method && <p className="text-muted">{t('soil_method_' + item.method)}</p>}
        {item.reference_range && <p className="my-1 font-semibold">{t(item.property === 'ph' ? 'soil_neutral_reference' : 'soil_range', {
          low: number.format(item.reference_range[0]), high: number.format(item.reference_range[1]), unit,
        })}</p>}
        <p className="text-muted">{cropText(item, 'reason', item.reason)}</p>
      </li>
    })}
  </ul>
}

function FieldSoilSummary({ site }: { site: NonNullable<FieldSnapshot['site']> }) {
  const { t, locale } = useLocale('crop')
  const { t: common } = useLocale()
  const type = site.soil_type
  const ph = site.soil_ph
  const drainage = site.well_drained
  const number = new Intl.NumberFormat(locale, { maximumSignificantDigits: 16 })
  return <div className="rounded-control border border-line bg-elevated p-3">
    <p className="mb-2 text-sm font-semibold">{t('soil_field_values')}</p>
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
      <div><dt className="text-muted">{t('laboratory_ph')}</dt>
        <dd className="font-semibold tabular-nums">{ph ? number.format(ph.value) : t('unknown')}</dd>
        {ph && <dd className="text-xs text-muted">{t('source_' + ph.source)}</dd>}</div>
      <div><dt className="text-muted">{t('soil_type')}</dt>
        <dd className="font-semibold wrap-anywhere">{type
          ? Object.hasOwn(soilTypes, type.value) ? common('profile_value_' + type.value) : t('texture_' + type.value)
          : t('unknown')}</dd></div>
      <div><dt className="text-muted">{t('drainage')}</dt>
        <dd className="font-semibold wrap-anywhere">{drainage ? t(drainage.value ? 'well_drained' : 'poor_drainage') : t('unknown')}</dd></div>
    </dl>
    <p className="mt-2 text-xs text-muted">{t('soil_lab_boundary')}</p>
  </div>
}

export function CropSoil({ fields }: { fields: FieldSnapshot }) {
  const { t } = useLocale('crop')
  const [drafts, setDrafts] = useState<Record<Nutrient, NutrientDraft>>({ nitrogen: empty, phosphorus: empty, potassium: empty })
  const [additional, setAdditional] = useState<Record<AdditionalProperty, AdditionalDraft>>({
    electrical_conductivity: { value: '', unit: 'unknown', method: 'unknown' },
    organic_carbon: { value: '', unit: 'unknown', method: 'unknown' },
  })
  const [phMethod, setPhMethod] = useState<SoilHealthInput['ph_method']>('unknown')
  const [crop, selectCrop] = useState<CropId | ''>('')
  const [stage, setStage] = useState<GrowthStage | ''>('')
  const nutrientDetails = useRef<HTMLDetailsElement>(null)
  const [error, setError] = useState<Nutrient | AdditionalProperty>()
  const [soilRequest, setSoilRequest] = useState<Request<SoilHealthInput> | null>(null)
  const [fertRequest, setFertRequest] = useState<Request<FertilizerInput> | null>(null)
  const activeSoil = soilRequest?.context === fields ? soilRequest : null
  const activeFertilizer = fertRequest?.context === fields ? fertRequest : null
  const soil = useApiRequest(useCallback((options: ReadOptions) =>
    activeSoil ? getSoilHealth(activeSoil.input, options) : Promise.resolve(null), [activeSoil]))
  const fertilizer = useApiRequest(useCallback((options: ReadOptions) =>
    activeFertilizer ? getFertilizerAdvice(activeFertilizer.input, options) : Promise.resolve(null), [activeFertilizer]))

  function clearResults() {
    setSoilRequest(null)
    setFertRequest(null)
  }

  function edit<K extends keyof NutrientDraft>(name: Nutrient, key: K, value: NutrientDraft[K]) {
    setDrafts((previous) => ({ ...previous, [name]: { ...previous[name], [key]: value } }))
    setError(undefined)
    clearResults()
  }

  function editAdditional<K extends keyof AdditionalDraft>(name: AdditionalProperty, key: K, value: AdditionalDraft[K]) {
    setAdditional((previous) => ({ ...previous, [name]: { ...previous[name], [key]: value } }))
    setError(undefined)
    clearResults()
  }

  function readSoil(): SoilHealthInput | null {
    if (!fields.site) return null
    const readings: SoilHealthInput['nutrients'] = {}
    for (const name of nutrients) {
      const item = drafts[name]
      if (!item.value.trim()) continue
      const value = parseReportedNumber(item.value)
      if (value === undefined) {
        setError(name)
        if (nutrientDetails.current) {
          nutrientDetails.current.open = true
          nutrientDetails.current.querySelector<HTMLInputElement>('#crop-lab-' + name)?.focus()
        }
        return null
      }
      readings[name] = { ...item, value, source: 'laboratory_test' }
    }
    const properties: Record<AdditionalProperty, AdditionalReading | null> = { electrical_conductivity: null, organic_carbon: null }
    for (const name of additionalProperties) {
      const item = additional[name]
      if (!item.value.trim()) continue
      const value = parseReportedNumber(item.value)
      if (value === undefined || (name === 'organic_carbon' && item.unit === 'percent' && value > 100)) {
        setError(name)
        if (nutrientDetails.current) {
          nutrientDetails.current.open = true
          nutrientDetails.current.querySelector<HTMLInputElement>('#crop-lab-' + name)?.focus()
        }
        return null
      }
      properties[name] = { ...item, value, source: 'laboratory_test' }
    }
    setError(undefined)
    return { site: fields.site, nutrients: readings, ph_method: phMethod, ...properties }
  }

  function analyze(event: FormEvent) {
    event.preventDefault()
    const input = readSoil()
    if (input) setSoilRequest({ context: fields, input })
  }

  function advise(event: FormEvent) {
    event.preventDefault()
    if (!crop) return
    const input = readSoil()
    if (input) setFertRequest({ context: fields, input: { ...input, crop, stage: stage || undefined } })
  }

  const soilData = soil.state.status === 'success' ? soil.state.data : null
  const fertilizerData = fertilizer.state.status === 'success' ? fertilizer.state.data : null
  return <>
    <section aria-labelledby="crop-soil-title">
      <Card header={<h2 className="text-xl font-bold" id="crop-soil-title" tabIndex={-1}>{t('soil_health_title')}</h2>}>
        <div className="grid gap-4">
          <p className="text-sm text-muted">{t('soil_health_help')}</p>
          {fields.site && <FieldSoilSummary site={fields.site} />}
          {!fields.site && <p className="text-sm font-semibold" role="status">{t('field_input_invalid')}</p>}
          <form aria-labelledby="crop-soil-title" onSubmit={analyze} className="grid gap-4">
            <div className="min-w-0 max-w-md">
              <Select label={t('soil_ph_method_label')} value={phMethod} helperText={t('soil_ph_method_help')}
                onChange={(event) => {
                  if (member(phMethods, event.target.value)) setPhMethod(event.target.value)
                  clearResults()
                }}
                options={phMethods.map((value) => ({ value, label: t('soil_method_' + value) }))} />
            </div>
            <details ref={nutrientDetails} className="rounded-control border border-line px-3">
              <summary className="min-h-11 cursor-pointer rounded-control py-3 font-semibold text-action-ink">
                {t('soil_nutrients_optional')}
                <span className="ms-2 text-xs font-normal text-muted">{t('soil_reading_scope')}</span>
              </summary>
              <p className="mb-3 text-sm text-muted">{t('soil_nutrient_help')}</p>
              <div className="grid gap-3 pb-3 sm:grid-cols-2 xl:grid-cols-3">
                {nutrients.map((name) => {
                  const draft = drafts[name]
                  const bases = nutrientBases.filter((basis) => basis === 'unknown' || basis === 'elemental' ||
                    (name === 'phosphorus' && basis === 'p2o5') || (name === 'potassium' && basis === 'k2o'))
                  return <fieldset className="grid min-w-0 gap-2 rounded-control border border-line p-3" key={name}>
                    <legend className="px-1 font-semibold">{t('soil_' + name)}</legend>
                    <Input label={t('soil_reading', { property: t('soil_' + name) })} value={draft.value}
                      id={'crop-lab-' + name}
                      inputMode="decimal" maxLength={24} onChange={(event) => edit(name, 'value', event.target.value)}
                      error={error === name ? t('soil_invalid_value') : undefined} />
                    <Select label={t('soil_nutrient_unit')} value={draft.unit} onChange={(event) => {
                      if (member(nutrientUnits, event.target.value)) edit(name, 'unit', event.target.value)
                    }} options={nutrientUnits.map((value) => ({ value, label: value === 'unknown' ? t('unknown') : units[value] }))} />
                    <Select label={t('soil_nutrient_basis')} value={draft.basis} onChange={(event) => {
                      if (member(bases, event.target.value)) edit(name, 'basis', event.target.value)
                    }} options={bases.map((value) => ({ value, label: t('soil_basis_' + value) }))} />
                    <Select label={t('soil_nutrient_method')} value={draft.method} onChange={(event) => {
                      if (member(nutrientMethods[name], event.target.value)) edit(name, 'method', event.target.value)
                    }} options={nutrientMethods[name].map((value) => ({ value, label: t('soil_method_' + value) }))} />
                  </fieldset>
                })}
                {additionalProperties.map((name) => {
                  const draft = additional[name]
                  return <fieldset className="grid min-w-0 gap-2 rounded-control border border-line p-3" key={name}>
                    <legend className="px-1 font-semibold">{t('soil_' + name)}</legend>
                    <Input label={t('soil_reading', { property: t('soil_' + name) })} value={draft.value}
                      id={'crop-lab-' + name} inputMode="decimal" maxLength={24}
                      onChange={(event) => editAdditional(name, 'value', event.target.value)}
                      error={error === name ? t('soil_invalid_value') : undefined} />
                    <Select label={t('soil_nutrient_unit')} value={draft.unit} onChange={(event) => {
                      if (member(additionalUnits[name], event.target.value)) editAdditional(name, 'unit', event.target.value)
                    }} options={additionalUnits[name].map((value) => ({ value, label: value === 'unknown' ? t('unknown') : units[value] }))} />
                    <Select label={t('soil_nutrient_method')} value={draft.method} onChange={(event) => {
                      if (member(additionalMethods[name], event.target.value)) editAdditional(name, 'method', event.target.value)
                    }} options={additionalMethods[name].map((value) => ({ value, label: t('soil_method_' + value) }))} />
                    <p className="text-xs text-muted">{t('soil_additional_help')}</p>
                  </fieldset>
                })}
              </div>
            </details>
            <Button type="submit" className="w-fit" disabled={!fields.site} loadingText={t('soil_loading')} loading={!!activeSoil && soil.state.status === 'loading'}>{t('soil_analyze')}</Button>
          </form>
          {soilRequest && !activeSoil && <p className="text-sm text-muted" role="status">{t('field_inputs_changed')}</p>}
          {activeSoil && (soil.state.status === 'loading' ? <Spinner label={t('soil_loading')} /> :
            soil.state.status === 'error' ? <ApiErrorState heading={t('soil_error')} error={soil.state.error} onRetry={soil.retry} retryLabel={t('advanced_retry')} /> :
            soilData && <div className="grid gap-3">
              <p role="status" className="sr-only">{t('soil_result_ready')}</p>
              <FindingList findings={soilData.findings} />
              {soilData.next_steps.length > 0 && <div className="rounded-control border border-line bg-elevated p-3">
                <h3 className="mb-1 text-sm font-semibold">{t('field_checks')}</h3>
                <MessageList copy={soilData} name="next_steps" items={soilData.next_steps} />
              </div>}
              <details className="rounded-control border border-line px-3">
                <summary className="min-h-11 cursor-pointer py-3 font-semibold text-action-ink">{t('sources')}</summary>
                <SourceLinks sources={soilData.sources} />
              </details>
            </div>)}
        </div>
      </Card>
    </section>
    <section aria-labelledby="crop-fertilizer-title">
      <Card header={<h2 className="text-xl font-bold" id="crop-fertilizer-title" tabIndex={-1}>{t('fert_title')}</h2>}>
        <div className="grid gap-4">
          <p className="text-sm text-muted">{t('fert_help')}{' '}
            <Link to={{ hash: '#crop-weather-title' }} className="inline-flex min-h-11 items-center rounded-control font-semibold text-action-ink underline underline-offset-4">{t('fert_weather_link')}</Link>
          </p>
          {!fields.site && <p className="text-sm font-semibold" role="status">{t('field_input_invalid')}</p>}
          <form aria-labelledby="crop-fertilizer-title" className="grid gap-3 sm:grid-cols-2" onSubmit={advise}>
            <Select label={t('fert_crop')} required value={crop}
              onChange={(event) => {
                selectCrop(member(cropIds, event.target.value) ? event.target.value : '')
                setFertRequest(null)
              }}
              options={[{ value: '', label: t('fert_choose_crop') }, ...cropIds.map((value) => ({ value, label: t('crop_' + value) }))]} />
            <Select label={t('fert_stage')} value={stage} onChange={(event) => {
              setStage(member(growthStages, event.target.value) ? event.target.value : '')
              setFertRequest(null)
            }} options={[{ value: '', label: t('unknown') }, ...growthStages.map((value) => ({ value, label: t('stage_' + value) }))]} />
            <Button type="submit" className="w-fit" disabled={!crop || !fields.site}
              loadingText={t('fert_loading')} loading={!!activeFertilizer && fertilizer.state.status === 'loading'}>{t('fert_assess')}</Button>
          </form>
          {fertRequest && !activeFertilizer && <p className="text-sm text-muted" role="status">{t('field_inputs_changed')}</p>}
          {activeFertilizer && (fertilizer.state.status === 'loading' ? <Spinner label={t('fert_loading')} /> :
            fertilizer.state.status === 'error' ? <ApiErrorState heading={t('fert_error')} error={fertilizer.state.error} onRetry={fertilizer.retry} retryLabel={t('advanced_retry')} /> :
            fertilizerData && <div className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2" role="status">
                <Badge variant={fertilizerData.status === 'general_guidance' ? 'info' : 'warning'}>{t('fert_status_' + fertilizerData.status)}</Badge>
                <p className="text-sm text-muted">{t('fert_scope', { region: cropPlace(fertilizerData.scope) })}</p>
              </div>
              {fertilizerData.guidance.length > 0 && <div className="rounded-control border border-line bg-elevated p-3">
                <h3 className="mb-1 text-sm font-semibold">{t('field_checks')}</h3>
                <MessageList copy={fertilizerData} name="guidance" items={fertilizerData.guidance} />
              </div>}
              {fertilizerData.missing.length > 0 && <div><h3 className="mb-1 text-sm font-bold">{t('missing_evidence')}</h3>
                <MessageList copy={fertilizerData} name="missing" items={fertilizerData.missing} /></div>}
              {fertilizerData.soil_evidence.length > 0 && <details className="rounded-control border border-line px-3 pb-1">
                <summary className="min-h-11 cursor-pointer py-3 font-semibold text-action-ink">{t('soil_evidence')}</summary>
                <FindingList findings={fertilizerData.soil_evidence} compact />
              </details>}
              <details className="rounded-control border border-line px-3">
                <summary className="min-h-11 cursor-pointer py-3 font-semibold text-action-ink">{t('sources')}</summary>
                <SourceLinks sources={fertilizerData.sources} />
              </details>
            </div>)}
        </div>
      </Card>
    </section>
  </>
}
