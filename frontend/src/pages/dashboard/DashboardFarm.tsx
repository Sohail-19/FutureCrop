import { Link } from 'react-router'
import { cropIds } from '../../api/crop'
import type { FarmProfile } from '../../api/profiles'
import { farmProfilePath } from '../../auth/navigation'
import type { AuthState, AuthUser } from '../../auth/useAuth'
import { ApiErrorState } from '../../components/shared/ApiErrorState'
import { Card } from '../../components/ui/Card'
import { Spinner } from '../../components/ui/Spinner'
import type { useApiRequest } from '../../hooks/useApiRequest'
import { useLocale } from '../../i18n/useLocale'
import '../crop/cropCopy'

function FarmDetails({ farm }: { farm: FarmProfile }) {
  const { t, locale } = useLocale()
  const { t: crop } = useLocale('crop')
  const names = farm.current_crops.map((item) => {
    const id = cropIds.find((id) => id === item.trim().toLowerCase())
    return id ? crop('crop_' + id) : item
  })
  const unknown = t('dashboard_not_added')
  return <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
    <div><dt className="text-muted">{t('dashboard_saved_crops')}</dt>
      <dd className="font-semibold wrap-anywhere">{names.length ? new Intl.ListFormat(locale).format(names) : unknown}</dd></div>
    <div><dt className="text-muted">{t('dashboard_season')}</dt>
      <dd className="font-semibold">{farm.growing_season ? t('profile_value_' + farm.growing_season) : unknown}</dd></div>
    <div><dt className="text-muted">{t('dashboard_soil')}</dt>
      <dd className="font-semibold">{farm.soil_type ? t('profile_value_' + farm.soil_type) : unknown}</dd></div>
    <div><dt className="text-muted">{t('dashboard_irrigation_method')}</dt>
      <dd className="font-semibold">{farm.irrigation_method ? t('profile_value_' + farm.irrigation_method) : unknown}</dd></div>
  </dl>
}

export function DashboardFarm({ authStatus, user, request }: {
  authStatus: AuthState['status']; user: AuthUser | null; request: ReturnType<typeof useApiRequest<FarmProfile | null>>
}) {
  const { t } = useLocale()
  const linkClass = 'inline-flex min-h-11 w-fit items-center rounded-control font-semibold text-action-ink underline'
  const profile = request.state.status === 'success' ? request.state.data : null
  return <section aria-labelledby="dashboard-farm-title" className="registry-glass-backdrop">
    <Card surface="glass" className="registry-glass" header={<h2 id="dashboard-farm-title" className="text-lg font-bold">{t('dashboard_farm_title')}</h2>}>
      <div className="grid gap-2 text-sm">
        {authStatus === 'loading' || (user && request.state.status === 'loading') ? <Spinner label={t('dashboard_loading_farm')} /> :
          !user ? <>
            <p className="text-muted">{t(authStatus === 'ready' ? 'dashboard_sign_in_farm' : 'dashboard_sign_in_unavailable')}</p>
            {authStatus === 'ready' && <Link to="/login" className={linkClass}>{t('sign_in')}</Link>}
          </> : <>
            {request.state.status === 'error' ? <ApiErrorState heading={t('dashboard_farm_error')} error={request.state.error}
              onRetry={request.retry} retryLabel={t('dashboard_retry')} /> : profile ? <FarmDetails farm={profile} /> :
              <p className="text-muted">{t('dashboard_no_farm')}</p>}
            <Link to={farmProfilePath} className={linkClass}>{t(profile ? 'dashboard_edit_farm' : 'dashboard_open_farm')}</Link>
          </>}
      </div>
    </Card>
  </section>
}
