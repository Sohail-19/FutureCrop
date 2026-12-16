import type { CropSite } from '../../api/crop'
import { useLocale } from '../../i18n/useLocale'
import { findIndianState } from '../../i18n/indianStates'
import { cropPlace } from './cropCopy'

export function AssessmentContext({ site }: { site: CropSite }) {
  const { t, locale, language } = useLocale('crop')
  const { t: common } = useLocale()
  const { location, season, planting_month: month } = site
  const state = findIndianState(location?.state)
  const place = location && [state?.[language === 'hi' ? 2 : 1] ?? cropPlace(location.state), location.zone && t(location.zone)].filter(Boolean).join(', ')
  const monthName = month && new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2000, month.value - 1, 1)))
  const context = [place ?? t('assessment_location_missing'), season && common('profile_value_' + season.value), monthName].filter(Boolean)
  return <p className="text-xs text-muted wrap-anywhere">{t('assessment_for', { context: context.join(' · ') })}</p>
}
