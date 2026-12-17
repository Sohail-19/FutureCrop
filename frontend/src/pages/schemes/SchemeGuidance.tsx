import type { ReactNode } from 'react'
import type { ConditionalDocument, Detail, Scheme, SchemeDocument } from '../../api/schemes'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useLocale } from '../../i18n/useLocale'
import { ClaimSources, Disclosure } from './SchemeDisclosure'

export function ApplicationDestinations({ scheme }: { scheme: Scheme }) {
  const { t } = useLocale('schemes')
  const destination = new Map(scheme.sources.map((source) => [source.id, source]))
  return <div className="grid gap-1">
    <div className="flex flex-wrap gap-2">
      {scheme.application_links.map((link) => {
        const source = destination.get(link.source_id)
        return source && <a key={link.source_id} className="scheme-link inline-flex min-h-11 items-center rounded-control px-1"
          href={source.url} target="_blank" rel="noreferrer">{t('link_' + link.kind)}</a>
      })}
      <a className="scheme-link inline-flex min-h-11 items-center rounded-control px-1" href={scheme.information_url}
        target="_blank" rel="noreferrer">{t('official_info')}</a>
    </div>
    {!scheme.application_links.some((link) => link.kind === 'registration' || link.kind === 'direct_application') &&
      <p className="text-muted">{t('missing_link')}</p>}
  </div>
}

export type Checklist = Readonly<Record<string, boolean>>

type DocumentRow = { id: string; item: SchemeDocument | ConditionalDocument }

export function SchemeGuidance({ detail, marks, onMark, onClear, availability }: {
  detail: Detail; marks: Checklist; onMark: (key: string, value: boolean) => void; onClear: () => void; availability: ReactNode
}) {
  const { t, language } = useLocale('schemes')
  const { scheme, freshness } = detail
  const groups = [
    { label: 'checklist_required', items: scheme.required_documents.map((item, i) => ({ id: 'required-' + i, item })) },
    { label: 'checklist_conditional', items: scheme.conditional_documents.flatMap((item, i) =>
      item.context === 'condition' ? [{ id: 'conditional-' + i, item }] : []) },
    { label: 'checklist_component', items: scheme.conditional_documents.flatMap((item, i) =>
      item.context === 'state_or_component' ? [{ id: 'conditional-' + i, item }] : []) },
  ]
  const rows = groups.flatMap((group) => group.items)
  const prepared = rows.filter(({ id }) => marks[id]).length
  const intake = freshness.application_status === 'closed' ? 'application_closed'
    : freshness.application_status === 'no_direct_application' ? 'application_local_service'
    : freshness.application_status !== 'open' ? 'confirm_intake' : undefined

  function row({ id, item }: DocumentRow) {
    const descriptionId = scheme.id + '-' + id + '-notes'
    return <li className="rounded-control border border-line px-3" key={id}>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0"
          checked={marks[id] === true} onChange={(event) => onMark(id, event.target.checked)}
          aria-describedby={descriptionId} />
        <span className="font-semibold wrap-anywhere">{item.text[language]}</span>
      </label>
      <div id={descriptionId} className="pb-1 ps-8 text-sm text-muted wrap-anywhere">
        {item.purpose && <p>{item.purpose[language]}</p>}
        {'when' in item && <p>{item.when[language]}</p>}
        <ClaimSources claim={item} sources={scheme.sources} />
      </div>
    </li>
  }

  return <>
    <Disclosure title={t('checklist')}>
      <p className="text-muted">{t('checklist_hint')}</p>
      {rows.length > 0 ? <>
        <p className="font-semibold" role="status">{t('checklist_progress', { prepared, total: rows.length })}</p>
        {groups.filter((group) => group.items.length > 0).map((group) => <div key={group.label} className="grid gap-2">
          <h4 className="font-semibold">{t(group.label)}</h4>
          <ul className="scheme-guidance-grid grid gap-2">{group.items.map(row)}</ul>
        </div>)}
        {prepared > 0 && <Button variant="ghost" size="sm" className="justify-self-start" onClick={onClear}>{t('clear_checklist')}</Button>}
      </> : <p>{t('no_docs')}</p>}
      <div className="rounded-control bg-elevated p-3">
        <h4 className="font-semibold">{t('checklist_confirm')}</h4>
        <p className="mt-1 text-muted">{scheme.document_confirmation.text[language]}</p>
        <ClaimSources claim={scheme.document_confirmation} sources={scheme.sources} />
      </div>
    </Disclosure>
    {availability}
    <Disclosure title={t('application_guide')}>
      <h4 className="font-semibold">{t('application_channels')}</h4>
      <div className="flex flex-wrap gap-2">
        {scheme.application_channels.map((channel) => <Badge key={channel}>{t('channel_' + channel)}</Badge>)}
      </div>
      {intake && <p className="rounded-control bg-warning-soft p-3 text-warning-ink">{t(intake)}</p>}
      <ol className="scheme-guidance-grid grid gap-3">
        {scheme.application_steps.map((step, index) => <li key={step.text.en} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
          <span className="scheme-step-number" aria-hidden="true">{index + 1}</span>
          <div>
            <h4 className="font-semibold">{t('stage_' + step.stage)}</h4>
            <p>{step.text[language]}</p>
            <ClaimSources claim={step} sources={scheme.sources} />
          </div>
        </li>)}
      </ol>
      {!scheme.application_links.some((link) => link.kind === 'registration' || link.kind === 'direct_application') &&
        <p className="text-muted">{t('guidance_gap')}</p>}
    </Disclosure>
  </>
}
