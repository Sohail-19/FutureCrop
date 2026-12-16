import { Link } from 'react-router'
import { useLocale } from '../../i18n/useLocale'
import { AssessmentContext } from '../crop/AssessmentContext'
import { assessmentBlockers, rankingExplanation } from '../crop/assessmentEvidence'
import { useCropAssessment } from '../crop/cropAssessmentContext'
import '../crop/cropCopy'

export function DashboardCrop() {
  const { t } = useLocale()
  const { t: crop, locale } = useLocale('crop')
  const assessment = useCropAssessment()?.assessment
  if (!assessment) return <p className="text-muted">{t('dashboard_crop_help')}</p>
  const { result, site } = assessment
  const { ranked_matches, reference_version } = result
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const blockers = result.assessments.flatMap((item) => assessmentBlockers(item).map((factor) => ({ crop: item.crop, factor })))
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
      {blockers.length > 0 && <ul className="list-disc ps-5">
        {blockers.slice(0, 3).map(({ crop: id, factor }) => <li key={id + ':' + factor.name}>
          {crop('crop_' + id)} · {crop('factor_' + factor.name)} · {crop('factor_status_' + factor.status)}
        </li>)}
      </ul>}
    </div>}
    <p className="text-xs text-muted">{t('dashboard_crop_reference', { version: reference_version })}</p>
    <Link to="/crop#crop-assessment-heading" className="inline-flex min-h-11 w-fit items-center font-semibold text-action-ink underline">
      {crop('assessment_view_result')}
    </Link>
  </div>
}
