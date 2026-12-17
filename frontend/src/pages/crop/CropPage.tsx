import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import type { ReadOptions } from '../../api/client'
import { assessCropSite, getCropCatalog, getCropModelStatus } from '../../api/crop'
import type { CropCatalog, CropSite } from '../../api/crop'
import type { FarmProfile } from '../../api/profiles'
import { useAuth } from '../../auth/useAuth'
import type { AuthUser } from '../../auth/useAuth'
import { Icon } from '../../components/Icon'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import type { ModuleNavigationItem } from '../../navigation/modules'
import { BackToDashboard } from '../BackToDashboard'
import { ModulePageIntro } from '../ModulePageIntro'
import { CropFarm } from './CropFarm'
import { CropSoil } from './CropSoil'
import { CropWeather } from './CropWeather'
import { CropForm } from './CropForm'
import { CropResults, SourceLinks } from './CropResults'
import { useCropAssessment } from './cropAssessmentContext'
import { cropPlace, cropText } from './cropCopy'
import { blankCropDraft, importCropFields, readCropFields } from './cropFields'
import type { CropDraft, ImportedCropFields } from './cropFields'
import './crop.css'

function References({ request }: { request: ReturnType<typeof useApiRequest<CropCatalog>> }) {
  const { t } = useLocale('crop')
  const { state, retry } = request
  return <Card surface="standard" header={<h2 id="crop-catalog-title" tabIndex={-1} className="text-base font-bold">{t('catalog_title')}</h2>}>
    {state.status === 'loading' ? <Spinner label={t('loading_catalog')} /> :
      state.status === 'error' ? <ApiErrorState heading={t('catalog_error')} error={state.error} onRetry={retry} retryLabel={t('retry_catalog')} /> :
        <>
          <div className="mb-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-muted">
            <p>{t('catalog_help')}</p>
            <p className="wrap-anywhere">{t('rule_version', { version: state.data.reference_version })}</p>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {state.data.crops.map((entry) => <li key={entry.crop} className="min-w-0">
              <details className="rounded-control border border-line bg-surface px-3">
                <summary className="min-h-11 cursor-pointer rounded-control py-3 text-sm font-bold text-action-ink wrap-anywhere">
                  {t('crop_' + entry.crop)} <span className="ms-1 font-normal text-muted">{cropPlace(entry.region)}</span>
                </summary>
                <dl className="grid gap-2 pb-3 text-sm">
                  {(['season', 'soils', 'temperature', 'water', 'limitation'] as const).map((field) =>
                    <div key={field}><dt className="font-bold">{t('reference_label_' + field)}</dt>
                      <dd className="text-muted wrap-anywhere">{cropText(entry, field, entry[field])}</dd></div>)}
                </dl>
                <div className="pb-3"><SourceLinks sources={entry.sources} /></div>
              </details>
            </li>)}
          </ul>
        </>}
  </Card>
}

function ModelAvailability() {
  const { t } = useLocale('crop')
  const { state, retry } = useApiRequest(getCropModelStatus)
  return <section aria-labelledby="crop-model-title">
    <Card header={<div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="crop-model-title" tabIndex={-1} className="flex items-center gap-2 text-base font-bold"><Icon name="lock" className="size-5 text-action-ink" />{t('model_title')}</h2>
      {state.status === 'success' && <Badge variant="info">{t('model_unavailable')}</Badge>}
    </div>}>
      {state.status === 'loading' ? <Spinner label={t('loading_model')} /> :
        state.status === 'error' ? <ApiErrorState heading={t('model_error')} error={state.error} onRetry={retry} retryLabel={t('retry_model')} /> :
          <div className="grid gap-2 text-sm">
            <p>{t('model_description')}</p>
            <ul className="grid list-disc gap-1 ps-4 text-muted sm:grid-cols-2">
              {state.data.blockers.map((blocker) => <li key={blocker}>{t('blocker_' + blocker)}</li>)}
            </ul>
          </div>}
    </Card>
  </section>
}

function CropWorkspace({ user }: { user: AuthUser | null }) {
  const { t } = useLocale('crop')
  const { hash } = useLocation()
  const assessmentHeading = useRef<HTMLHeadingElement>(null)
  const session = useCropAssessment()
  const atAssessment = hash === '#crop-assessment-heading'
  const [reviewingSession, setReviewingSession] = useState(atAssessment)
  if (atAssessment && !reviewingSession) setReviewingSession(true)
  const linkedAssessment = (reviewingSession || atAssessment) ? session?.assessment : undefined
  const catalog = useApiRequest(getCropCatalog)
  const catalogData = catalog.state.status === 'success' ? catalog.state.data : undefined
  const [farm, setFarm] = useState<FarmProfile | null>(null)
  const [{ draft, imported }, setForm] = useState<{ draft: CropDraft; imported: ImportedCropFields }>(() => ({
    draft: linkedAssessment?.draft ?? blankCropDraft, imported: {},
  }))
  const [labConfirmed, setLabConfirmed] = useState(false)
  const fields = useMemo(() => readCropFields(draft, imported, farm, labConfirmed), [draft, imported, farm, labConfirmed])
  const [submitted, setSubmitted] = useState<CropSite>()
  const active = submitted === fields.site ? submitted : undefined
  const assessment = useApiRequest(useCallback((options: ReadOptions) =>
    active ? assessCropSite({ site: active }, options) : Promise.resolve(null), [active]))
  const assessmentBusy = !!active && assessment.state.status === 'loading'
  const remember = session?.remember
  const clear = session?.clear
  const useFarm = useCallback((profile: FarmProfile | null) => {
    clear?.()
    setLabConfirmed(false)
    setFarm(profile)
    setForm(({ draft }) => ({ draft, imported: profile ? importCropFields(draft, profile) : {} }))
  }, [clear])
  const result = assessment.state.status === 'success' ? assessment.state.data : null
  const outcome = active ? assessment.state.status : undefined
  const restored = !submitted ? linkedAssessment : undefined
  const focusAssessment = useCallback(() => {
    assessmentHeading.current?.focus({ preventScroll: true })
    assessmentHeading.current?.scrollIntoView?.({ block: 'start' })
  }, [])

  useEffect(() => {
    if (active && result) remember?.({ draft, site: active, result })
    if (outcome === 'success' || outcome === 'error') focusAssessment()
  }, [active, draft, focusAssessment, outcome, remember, result])

  useEffect(() => { if (hash === '#crop-assessment-heading') focusAssessment() }, [focusAssessment, hash])

  function assess() {
    if (!fields.site || assessmentBusy) return
    clear?.()
    if (active) assessment.refresh()
    else setSubmitted(fields.site)
  }

  function editFields(patch: Partial<CropDraft>) {
    clear?.()
    setForm(({ draft, imported }) => {
      const remaining = { ...imported }
      // An explicit edit, including "Unknown", replaces the saved default for that field.
      if ('state' in patch) delete remaining.state
      if ('season' in patch) delete remaining.season
      if ('soil' in patch) delete remaining.soil
      return { draft: { ...draft, ...patch }, imported: remaining }
    })
  }

  return <div className="grid gap-6">
    <CropForm catalog={catalogData} farm={farm} busy={assessmentBusy}
      draft={{ ...draft, ...imported }} imported={imported} fields={fields} labConfirmed={labConfirmed}
      onEdit={editFields}
      onConfirmLab={(value) => { clear?.(); setLabConfirmed(value) }} onAssess={assess}
      feedback={assessmentBusy ? <p role="status" className="text-sm text-muted">{t('assessing')}</p> : outcome &&
        <a className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-action-ink underline" href="#crop-assessment-heading"
          onClick={(event) => { event.preventDefault(); focusAssessment() }}>
          {t(outcome === 'error' ? 'assessment_view_error' : 'assessment_view_result')}
        </a>}
      review={user && <CropFarm user={user} applied={farm !== null} imported={imported} onUse={useFarm} />} />
    <CropWeather farm={farm} site={fields.site} />
    <CropResults request={assessment} site={active} restored={restored} headingRef={assessmentHeading}
      outdated={!!submitted && !active} catalog={catalogData} />
    <CropSoil fields={fields} />
    <section aria-labelledby="crop-catalog-title"><References request={catalog} /></section>
    <ModelAvailability />
  </div>
}

export function CropPage({ module }: { module: ModuleNavigationItem }) {
  const { t } = useLocale('crop')
  const auth = useAuth()
  const user = auth.status === 'ready' ? auth.user : null
  return (
    <div data-domain="crop" className="min-w-0">
      <BackToDashboard />
      <ModulePageIntro module={module} description={t('overview_description')} summary={t('overview_scope')} />
      <nav aria-label={t('jump_to_section')} className="mb-4 flex flex-wrap gap-x-4 border-y border-line px-1 text-sm font-semibold text-action-ink">
        {([
          ['crop-fields', 'field_conditions'], ['crop-weather-title', 'weather_title'],
          ['crop-assessment-heading', 'suitability_assessment'], ['crop-compare-heading', 'compare_crops'],
          ['crop-soil-title', 'soil_health_title'], ['crop-fertilizer-title', 'fert_title'],
          ['crop-catalog-title', 'catalog_title'],
        ] as const).map(([id, label]) => <Link key={id} className="inline-flex min-h-11 items-center rounded-control underline underline-offset-4"
          to={{ hash: '#' + id }}>{t(label)}</Link>)}
      </nav>
      <CropWorkspace key={user ? 'account:' + user.uid : 'guest'} user={user} />
    </div>
  )
}
