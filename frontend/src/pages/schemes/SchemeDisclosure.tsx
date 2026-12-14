import type { ReactNode } from 'react'
import type { Claim, SchemeSource } from '../../api/schemes'
import { useLocale } from '../../i18n/useLocale'

export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return <details className="scheme-disclosure min-w-0 rounded-control border border-line">
    <summary className="min-h-11 cursor-pointer rounded-control px-3 py-2.5 font-semibold wrap-anywhere">{title}</summary>
    <div className="grid gap-3 border-t border-line px-3 py-3 text-sm">{children}</div>
  </details>
}

export function ClaimSources({ claim, sources }: { claim: Claim; sources: SchemeSource[] }) {
  const { t } = useLocale('schemes')
  const links = sources.map((source, index) => ({ source, number: index + 1 }))
    .filter(({ source }) => claim.source_ids.includes(source.id))
  return <span className="inline-flex flex-wrap gap-x-3">
    {links.map(({ source, number }) => <a key={source.id} className="scheme-link inline-flex min-h-11 items-center text-xs"
      href={source.url} rel="noreferrer" target="_blank" aria-label={t('source_number', { number }) + ': ' + source.title}>
      {t('source_number', { number })}
    </a>)}
  </span>
}

