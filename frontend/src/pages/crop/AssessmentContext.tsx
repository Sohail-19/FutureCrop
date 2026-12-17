import type { CropSite } from '../../api/crop'
import { useLocale } from '../../i18n/useLocale'
import { findIndianState } from '../../i18n/indianStates'
import { cropPlace } from './cropCopy'

export function AssessmentContext({ site, detailed = false }: { site: CropSite; detailed?: boolean }) {
  const { t, locale, language } = useLocale('crop')
  const { t: common } = useLocale()
  const { location, season, planting_month: month } = site
  const state = findIndianState(location?.state)
  const place = location && [state?.[language === 'hi' ? 2 : 1] ?? cropPlace(location.state), location.zone && t(location.zone)].filter(Boolean).join(', ')
  const monthName = month && new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2000, month.value - 1, 1)))
  const seasonName = season && common('profile_value_' + season.value)
  if (detailed) return <div className="rounded-control border border-line bg-elevated p-3">
    <p className="mb-2 font-semibold">{t('assessed_field')}</p>
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
      {([['state', place], ['season', seasonName], ['planting_month', monthName]] as const).map(([label, value]) =>
        <div key={label} className="min-w-0">
          <dt className="text-muted">{t(label)}</dt><dd className="font-semibold wrap-anywhere">{value || t('unknown')}</dd>
        </div>)}
    </dl>
  </div>
  const context = [place ?? t('assessment_location_missing'), seasonName, monthName].filter(Boolean)
  return <p className="text-xs text-muted wrap-anywhere">{t('assessment_for', { context: context.join(' · ') })}</p>
}
