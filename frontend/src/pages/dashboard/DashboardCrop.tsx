import { Link } from 'react-router'
import type { FarmProfile } from '../../api/profiles'
import { Icon } from '../../components/Icon'
import { findIndianState } from '../../i18n/indianStates'
import { useLocale } from '../../i18n/useLocale'
import { AssessmentContext } from '../crop/AssessmentContext'
import { fieldEvidenceToReview, rankingExplanation } from '../crop/assessmentEvidence'
import { useCropAssessment } from '../crop/cropAssessmentContext'
import { cropPlace, cropText } from '../crop/cropCopy'

const linkClass = 'module-action inline-flex min-h-11 w-fit items-center gap-2 rounded-control font-semibold wrap-anywhere underline'

export function DashboardCrop({ farm }: { farm: FarmProfile | null }) {
  const { t } = useLocale()
  const { t: crop, locale, language } = useLocale('crop')
  const assessment = useCropAssessment()?.assessment
  if (!assessment) {
    const region = findIndianState(farm?.state)
    return <div className="grid gap-2">
      <p className="text-muted">{t('dashboard_crop_help')}</p>
      {farm && <div className="grid gap-2 rounded-control border border-line bg-surface p-2.5">
        <p className="font-semibold">{crop('farm_preview_title')}</p>
        <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
          <div className="min-w-0"><dt className="text-muted">{crop('state')}</dt>
            <dd className="font-semibold wrap-anywhere">{region?.[language === 'hi' ? 2 : 1] ?? (farm.state ? cropPlace(farm.state) : crop('unknown'))}</dd></div>
          <div className="min-w-0"><dt className="text-muted">{crop('season')}</dt>
            <dd className="font-semibold wrap-anywhere">{farm.growing_season ? t('profile_value_' + farm.growing_season) : crop('unknown')}</dd></div>
          <div className="min-w-0"><dt className="text-muted">{crop('soil_type')}</dt>
            <dd className="font-semibold wrap-anywhere">{farm.soil_type ? t('profile_value_' + farm.soil_type) : crop('unknown')}</dd></div>
        </dl>
      </div>}
      <Link to="/crop#crop-fields" className={linkClass}>{crop('dashboard_assess_field')}<Icon name="forward" className="size-4 shrink-0" /></Link>
      <div className="flex flex-wrap gap-x-4 border-t border-line">
        <Link to="/crop#crop-soil-title" className={linkClass}>{crop('soil_health_title')}</Link>
        <Link to="/crop#crop-compare-heading" className={linkClass}>{crop('compare_crops')}</Link>
      </div>
    </div>
  }
  const { result, site } = assessment
  const { ranked_matches, reference_version } = result
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const blockers = result.assessments.flatMap((item) => fieldEvidenceToReview(item).map((factor) => ({ crop: item.crop, factor })))
  return <div className="grid gap-2">
    <p className="font-semibold">{t('dashboard_reviewed_matches')}</p>
    <AssessmentContext site={site} />
    {ranked_matches.length ? <ol className="list-decimal space-y-1 ps-5">
      {ranked_matches.map(({ crop: id, score }) => <li key={id}>
        {crop('crop_' + id)} · {crop('score_out_of_100', { score: format.format(score) })}
      </li>)}
    </ol> : <div className="grid gap-1 text-muted">
      <p className="font-semibold">{crop('no_ranked_matches')}</p>
      <p>{crop(rankingExplanation(result))}</p>
      {blockers.length > 0 && <ul className="list-disc space-y-1 ps-5">
        {blockers.slice(0, 3).map(({ crop: id, factor }) => <li key={id + ':' + factor.name}>
          {crop('crop_' + id)} · {crop('factor_' + factor.name)} · {crop('factor_status_' + factor.status)}
          <p className="text-xs wrap-anywhere">{cropText(factor, 'reason', factor.reason)}</p>
        </li>)}
      </ul>}
    </div>}
    <p className="text-xs text-muted">{t('dashboard_crop_reference', { version: reference_version })}</p>
    <Link to="/crop#crop-assessment-heading" className={linkClass}>
      {crop('assessment_view_result')}
    </Link>
  </div>
}
