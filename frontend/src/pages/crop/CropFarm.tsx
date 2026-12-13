import { useCallback, useState } from 'react'
import type { ReadOptions } from '../../api/client'
import { nutrients } from '../../api/cropSoil'
import { getFarm } from '../../api/profiles'
import type { FarmProfile } from '../../api/profiles'
import type { AuthUser } from '../../auth/useAuth'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'

export function CropFarm({ user, farm, onUse }: {
  user: AuthUser; farm: FarmProfile | null; onUse: (profile: FarmProfile | null) => void
}) {
  const { t, locale } = useLocale('crop')
  const { t: common } = useLocale()
  const [review, setReview] = useState(false)
  const { state, retry } = useApiRequest(useCallback((options: ReadOptions) =>
    review ? getFarm(user.getIdToken, options) : Promise.resolve(null), [review, user.getIdToken]))
  const data = state.status === 'success' ? state.data : null
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 })
  const location = [data?.locality, data?.district, data?.state].filter(Boolean).join(', ')
  return <div className="mb-4 grid gap-3 rounded-control border border-line bg-surface p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-bold">{t('source_farm_profile')}</p>
      {!review && <Button variant="outline" onClick={() => setReview(true)}>{t('farm_review_action')}</Button>}
      {review && <Button variant="outline" onClick={() => { setReview(false); onUse(null) }}>{t('farm_remove_action')}</Button>}
    </div>
    {!review && <p className="text-muted">{t('farm_review_help')}</p>}
    {review && (state.status === 'loading' ? <Spinner label={t('farm_loading')} /> :
      state.status === 'error' ? state.error.status === 404 ? <p role="status">{t('farm_missing')}</p> :
        <ApiErrorState heading={t('farm_error')} error={state.error} onRetry={retry} retryLabel={t('advanced_retry')} /> :
        data ? <div className="grid gap-2">
          <dl className="grid gap-2 sm:grid-cols-2">
            <div><dt className="text-muted">{t('farm_location')}</dt><dd className="wrap-anywhere">{location ||
              (data.coordinates ? t('farm_coordinates_saved') : t('unknown'))}</dd></div>
            <div><dt className="text-muted">{t('soil_type')}</dt><dd>{data.soil_type ? common('profile_value_' + data.soil_type) : t('unknown')}</dd></div>
            <div><dt className="text-muted">{t('season')}</dt><dd>{data.growing_season ? common('profile_value_' + data.growing_season) : t('unknown')}</dd></div>
            <div><dt className="text-muted">{t('farm_crops')}</dt><dd className="wrap-anywhere">{data.current_crops.length ?
              new Intl.ListFormat(locale).format(data.current_crops) : t('unknown')}</dd></div>
            <div><dt className="text-muted">{t('farm_saved_ph')}</dt><dd>{data.soil_measurements.ph === null ?
              t('unknown') : number.format(data.soil_measurements.ph)}</dd></div>
            {nutrients.map((name) => {
              const value = data.soil_measurements[`${name}_mg_kg`]
              return value === null ? null : <div key={name}><dt className="text-muted">{t('soil_' + name)}</dt>
                <dd>{number.format(value)} mg/kg · {t('farm_unknown_nutrient')}</dd></div>
            })}
          </dl>
          <p className="text-muted">{t('farm_apply_help')}</p>
          {farm ? <p role="status" className="font-semibold">{t('farm_applied')}</p> :
            <Button className="w-fit" variant="secondary" onClick={() => onUse(data)}>{t('farm_apply')}</Button>}
        </div> : <p role="status">{t('farm_missing')}</p>)}
  </div>
}
