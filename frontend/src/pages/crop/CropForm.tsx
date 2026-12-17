import { useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { extraTextures } from '../../api/crop'
import type { CropCatalog } from '../../api/crop'
import { seasons, soilTypes } from '../../api/profiles'
import type { FarmProfile } from '../../api/profiles'
import { Icon } from '../../components/Icon'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { blankCropDraft } from './cropFields'
import type { CropDraft, FieldSnapshot, ImportedCropFields } from './cropFields'
import { cropPlace } from './cropCopy'

const soilOptions = [...Object.keys(soilTypes), ...extraTextures]

export function CropForm({ catalog, busy, draft, imported, fields, farm, review, feedback, labConfirmed, onEdit, onConfirmLab, onAssess }: {
  catalog?: CropCatalog; busy: boolean; draft: CropDraft; fields: FieldSnapshot; farm: FarmProfile | null; review?: ReactNode
  feedback?: ReactNode; imported: ImportedCropFields
  labConfirmed: boolean; onEdit: (patch: Partial<CropDraft>) => void; onConfirmLab: (confirmed: boolean) => void; onAssess: () => void
}) {
  const { t, locale } = useLocale('crop')
  const { t: common } = useLocale()
  const [showError, setShowError] = useState(false)
  const phInput = useRef<HTMLInputElement>(null)
  const customInput = useRef<HTMLInputElement>(null)
  const states = new Set(catalog?.crops.map(({ region }) => region.replace(/ plains$/, '')))
  if (draft.state && draft.state !== 'other') states.add(draft.state)
  const months = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' })
  const error = showError && !fields.site ? fields.error : undefined

  function edit<K extends keyof CropDraft>(key: K, value: CropDraft[K]) {
    onEdit({ [key]: value, ...(key === 'state' ? { zone: '' } : {}) })
    setShowError(false)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!fields.site) {
      setShowError(true)
      const input = fields.error === 'state' ? customInput : phInput
      input.current?.focus()
      return
    }
    onAssess()
  }

  const unknown = { value: '', label: t('unknown') }
  return <section aria-labelledby="crop-fields">
    <Card surface="glass" header={<div className="flex items-start gap-3">
      <span className="domain-mark grid size-9 shrink-0 place-items-center rounded-control"><Icon name="soil" /></span>
      <div><h2 id="crop-fields" tabIndex={-1} className="text-xl font-bold">{t('field_conditions')}</h2>
        <p className="mt-1 text-sm text-muted">{t('field_conditions_help')}</p></div>
    </div>}>
      {review}
      <form aria-labelledby="crop-fields" noValidate onSubmit={submit} className="grid gap-4">
        <p id="crop-optional-fields" className="text-sm text-muted">{t('missing_guidance')}</p>
        <fieldset className="min-w-0 rounded-control border border-line px-3 pb-3 sm:px-4" aria-describedby="crop-optional-fields">
          <legend className="px-1 text-sm font-bold"><span className="flex items-center gap-2"><Icon name="pin" className="size-4 shrink-0 text-action-ink" />{t('site_season')}</span></legend>
          <div className="mt-1 grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Select label={t('state')} value={draft.state} onChange={(event) => edit('state', event.target.value)} helperText={imported.state ? t('farm_field', { value: cropPlace(imported.state) }) : undefined}
              options={[unknown, ...Array.from(states, (state) => ({ value: state, label: cropPlace(state) })),
                { value: 'other', label: t('other_state') }]} />
            <Select label={t('season')} value={draft.season}
              helperText={imported.season ? t('farm_field', { value: common('profile_value_' + imported.season) }) : undefined}
              onChange={(event) => edit('season', event.target.value as CropDraft['season'])}
              options={[unknown, ...Object.entries(seasons).map(([value, label]) => ({ value, label: common('profile_value_' + value, { defaultValue: label }) }))]} />
            <Select label={t('planting_month')} value={draft.month} onChange={(event) => edit('month', event.target.value)}
              options={[unknown, ...Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: months.format(new Date(Date.UTC(2026, i, 1))) }))]} />
            {draft.state === 'other' && <Input ref={customInput} label={t('state_name')} value={draft.customState} maxLength={120}
              onChange={(event) => edit('customState', event.target.value)} error={error === 'state' ? t('invalid_state') : undefined} />}
            {draft.state === 'Tamil Nadu' && <Select label={t('site_zone')} value={draft.zone}
              onChange={(event) => edit('zone', event.target.value as CropDraft['zone'])}
              options={[unknown, { value: 'plains', label: t('plains') }, { value: 'hills', label: t('hills') }]}
              helperText={t('site_zone_help')} />}
          </div>
        </fieldset>
        <fieldset className="min-w-0 rounded-control border border-line px-3 pb-3 sm:px-4">
          <legend className="px-1 text-sm font-bold"><span className="flex items-center gap-2"><Icon name="soil" className="size-4 shrink-0 text-action-ink" />{t('soil_evidence')}</span></legend>
          <div className="mt-1 grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Input ref={phInput} label={t('laboratory_ph')} inputMode="decimal" autoComplete="off" maxLength={24} value={draft.ph}
              onChange={(event) => edit('ph', event.target.value)} helperText={!draft.ph && farm && farm.soil_measurements.ph !== null ? t('farm_field', { value: farm.soil_measurements.ph }) : t('ph_help')}
              error={error === 'ph' ? t('invalid_ph') : undefined} />
            <Select label={t('soil_type')} value={draft.soil} onChange={(event) => edit('soil', event.target.value as CropDraft['soil'])}
              options={[unknown, ...soilOptions.map((value) => ({
                value,
                label: value in soilTypes ? common('profile_value_' + value) : t('texture_' + value),
              }))]} helperText={imported.soil ? t('farm_field', { value: common('profile_value_' + imported.soil) }) : t('soil_type_help')} />
            <Select label={t('drainage')} value={draft.drainage} onChange={(event) => edit('drainage', event.target.value as CropDraft['drainage'])}
              options={[unknown, { value: 'yes', label: t('well_drained') }, { value: 'no', label: t('poor_drainage') }]}
              helperText={t('drainage_help')} />
          </div>
          {!draft.ph && farm && farm.soil_measurements.ph !== null && <label className="mt-2 flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-control border border-line bg-elevated px-3 py-2 text-sm wrap-anywhere">
            <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={labConfirmed} onChange={(event) => onConfirmLab(event.target.checked)} />
            {t('farm_confirm_lab')}
          </label>}
        </fieldset>
        <div className="grid gap-2 border-t border-line pt-3 min-[28rem]:flex min-[28rem]:flex-wrap">
          <Button type="submit" loading={busy} loadingText={t('assessing')}>{t('assess')}<Icon name="forward" className="size-4" /></Button>
          <Button className="justify-self-start" variant="ghost" onClick={() => { onEdit(blankCropDraft); onConfirmLab(false); setShowError(false) }}>{t('reset')}</Button>
        </div>
        {feedback}
      </form>
    </Card>
  </section>
}
