import { useId, useState } from 'react'
import { useLocale } from '../../i18n/useLocale'
import { Icon } from '../Icon'

export function AiAcknowledgment({ acknowledged, acknowledge }: {
  acknowledged: boolean
  acknowledge: () => void
}) {
  const { t } = useLocale('common')
  const [expanded, setExpanded] = useState(false)
  const detailsId = useId()

  return <div className="rounded-control border border-line bg-surface px-3 text-xs text-ink sm:text-sm">
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
      <button type="button" className="order-2 flex min-h-11 items-center gap-2 rounded-control font-semibold text-action-ink sm:order-none"
        aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpanded(!expanded)}>
        {t('ai_before_send')}
        <Icon name="chevronDown" className={expanded ? 'size-4 rotate-180' : 'size-4'} />
      </button>
      <label className={`flex min-h-11 flex-1 items-center gap-2 py-1 text-xs font-medium ${acknowledged ? '' : 'cursor-pointer'}`}>
        <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={acknowledged}
          disabled={acknowledged} onChange={(event) => { if (event.target.checked) acknowledge() }} />
        {t('ai_acknowledge')}
      </label>
    </div>
    <div id={detailsId} hidden={!expanded} className="border-t border-line pt-2 text-sm leading-relaxed text-muted">
      <p>{t('ai_privacy_notice')}</p>
      <a className="inline-flex min-h-11 items-center font-semibold text-action-ink underline"
        href="https://aistudio.google.com/docs/terms" target="_blank" rel="noreferrer">{t('ai_provider_terms')}</a>
    </div>
  </div>
}
