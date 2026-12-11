import { Link } from 'react-router'
import { getModules } from '../api/modules'
import { Icon } from '../components/Icon'
import { ApiErrorState } from '../components/shared/ApiErrorState'
import { Badge } from '../components/ui/Badge'
import { Skeleton } from '../components/ui/Skeleton'
import { useApiRequest } from '../hooks/useApiRequest'
import { moduleNavigation } from '../navigation/modules'

export function DashboardPage() {
  const { state, retry } = useApiRequest(getModules)
  const discovery = state.status === 'success' ? state.data : undefined
  const modulesById = new Map(discovery?.modules.map((module) => [module.id, module]))

  return (
    <>
      <section aria-labelledby="welcome-title" className="relative isolate overflow-hidden rounded-panel bg-hero text-hero-ink">
        <div className="relative z-10 px-5 pt-6 pb-1 sm:w-3/5 sm:px-8 sm:py-9 xl:px-10 xl:py-10">
          <Badge variant="warning">Development preview</Badge>
          <h1 id="welcome-title" className="mt-4 text-4xl leading-tight font-bold tracking-tight xl:text-5xl">
            Welcome to FutureCrop
          </h1>
          <p className="mt-3 max-w-[36ch] text-base leading-relaxed text-hero-ink sm:text-lead">
            An AI-powered decision support platform for farmers. Explore the tools planned for your next farm decision.
          </p>
        </div>
        <svg aria-hidden="true" focusable="false" viewBox="0 0 448 244" preserveAspectRatio="xMaxYMax meet"
          className="pointer-events-none ms-auto block h-21 w-52 sm:absolute sm:inset-e-0 sm:bottom-0 sm:h-full sm:w-[47%]">
          <circle cx="338" cy="75" r="36" className="fill-accent" />
          <path d="M46 197c50-2 105-24 171-54 83-38 151-48 231-28v129H46Z" fill="var(--fc-field-far)" />
          <path d="M109 244c83-45 172-68 244-62 41 3 72 14 95 28v34Z" fill="var(--fc-field-mid)" />
          <path d="M192 244c70-39 148-61 256-68v68Z" fill="var(--fc-field-near)" />
          <path d="M234 244c61-31 127-47 214-53m-165 53c54-21 108-34 165-39m-113 39c39-11 77-19 113-23" fill="none" stroke="var(--fc-field-lines)" strokeWidth="1.8" opacity=".82" />
          <path d="M46 197c89-5 146-45 229-73 59-20 117-23 173-9" fill="none" stroke="var(--fc-field-lines)" strokeWidth="1.4" opacity=".65" />
          <path d="M278 142c37-15 81-22 129-20m-99 28c33-11 69-15 106-12" fill="none" stroke="var(--fc-field-lines)" strokeWidth="1.4" opacity=".65" />
        </svg>
      </section>

      <section aria-labelledby="module-list-title" className="mt-7 sm:mt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <h2 id="module-list-title" className="text-2xl font-bold tracking-tight">Planned modules</h2>
          {state.status !== 'error' && (
            <dl aria-label="Module registry summary" aria-busy={state.status === 'loading'}
              className="grid w-full grid-cols-2 divide-x divide-line rounded-control border border-line bg-surface sm:w-auto">
              <div className="min-w-0 px-3 py-2 sm:px-4">
                <dt className="text-xs font-semibold text-muted">Registered modules</dt>
                <dd className="mt-0.5 flex min-h-6 items-center font-heading text-lg leading-6 font-bold text-primary tabular-nums">
                  {discovery ? discovery.modules.length : <Skeleton className="h-4 w-5" />}
                </dd>
              </div>
              <div className="min-w-0 px-3 py-2 sm:px-4">
                <dt className="text-xs font-semibold text-muted">Planned features</dt>
                <dd className="mt-0.5 flex min-h-6 items-center font-heading text-lg leading-6 font-bold text-primary tabular-nums">
                  {discovery ? discovery.total_planned_features : <Skeleton className="h-4 w-7" />}
                </dd>
              </div>
            </dl>
          )}
        </div>

        <p role="status" className="sr-only">
          {state.status === 'loading' && 'Loading module metadata…'}
          {discovery && `${discovery.modules.length} registered modules, ${discovery.total_planned_features} planned features.`}
        </p>
        {state.status === 'error' && (
          <div className="mb-4">
            <ApiErrorState heading="Live module metadata unavailable" error={state.error}
              onRetry={retry} retryLabel="Retry module discovery" />
          </div>
        )}

        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {moduleNavigation.map(({ id, path, name, description, icon }) => {
            const metadata = modulesById.get(id)
            return (
              <li key={id} className="min-w-0">
                <Link to={path} aria-labelledby={`${id}-title`} aria-describedby={metadata
                  ? `${id}-status ${id}-description ${id}-count`
                  : `${id}-description`}
                  className="group flex h-full flex-col rounded-panel border border-line bg-surface p-4 shadow-panel hover:border-control motion-safe:transition-colors sm:p-5">
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <span className="flex size-11 items-center justify-center rounded-control bg-secondary-soft text-primary">
                      <Icon name={icon} className="size-6" />
                    </span>
                    {metadata && <Badge id={`${id}-status`} className="capitalize">{metadata.status}</Badge>}
                    {state.status === 'loading' && <Skeleton className="h-6 w-14 rounded-full" />}
                  </div>
                  <h3 id={`${id}-title`} className="text-lg leading-snug font-bold tracking-tight">{name}</h3>
                  <p id={`${id}-description`} className="mt-1.5 mb-3 text-sm leading-relaxed text-muted">{description}</p>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    {metadata && <span id={`${id}-count`} className="text-xs font-semibold text-muted">{metadata.planned_features} planned features</span>}
                    {state.status === 'loading' && <Skeleton className="h-3 w-20" />}
                    <span className="flex items-center gap-2 text-sm font-semibold text-action-ink group-hover:underline">
                      View module <Icon name="forward" className="size-4" />
                    </span>
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>
    </>
  )
}
