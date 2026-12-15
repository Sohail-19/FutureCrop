import { useState } from 'react'
import type { AppliedContext, ConversationSummary } from '../../api/assistant'
import { contextFields } from '../../api/assistant'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Icon } from '../../components/Icon'
import { Spinner } from '../../components/ui/Spinner'
import { stateOptions } from '../../i18n/indianStates'
import { useLocale } from '../../i18n/useLocale'
import type { useAssistantHistory } from './useAssistantHistory'

type Props = {
  history: ReturnType<typeof useAssistantHistory>
  selected: ConversationSummary | null
  busy: boolean
  notice?: string
  onNewSaved: () => void
  onTemporary: () => void
  onOpen: (id: string) => void
  onRename: (title: string) => void
  onDelete: () => void
}

export function AssistantHistory({ history, selected, busy, notice, onNewSaved, onTemporary, onOpen, onRename, onDelete }: Props) {
  const { t } = useLocale('assistant')
  const [expanded, setExpanded] = useState(false)
  const [action, setAction] = useState<'rename' | 'delete'>()
  const [title, setTitle] = useState('')
  const { list } = history
  return (
    <Card className="self-start">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold"><Icon name="clock" className="size-4" />{t('history')}</h2>
        <Button size="sm" variant="ghost" className="xl:hidden" aria-controls="assistant-history"
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {t(expanded ? 'hide_history' : 'show_history')}<Icon name="chevronDown" className="size-4" />
        </Button>
      </div>
      <div id="assistant-history" className={`mt-3 space-y-3 ${expanded ? '' : 'hidden xl:block'}`}>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy || list.loading || list.error} onClick={() => { setAction(undefined); onNewSaved() }}>
            {t('new_saved')}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => { setAction(undefined); onTemporary() }}>
            {t('temporary')}
          </Button>
        </div>
        {list.loading && <Spinner label={t('history_loading')} />}
        {list.error && <div role="status" className="text-sm text-muted">
          <p>{t(list.unavailable ? 'history_unavailable' : 'history_error')}</p>
          <Button size="sm" variant="ghost" onClick={() => void history.load()}>{t('retry')}</Button>
        </div>}
        {notice && <p role="status" className="text-sm font-medium text-ink">{t(notice)}</p>}
        {!list.items.length && !list.loading && !list.error && <p className="text-sm text-muted">{t('history_empty')}</p>}
        {list.items.length > 0 && <ul aria-label={t('history')} className="grid gap-1">
          {list.items.map(({ id, title }) => <li key={id}>
            <Button size="sm" variant={id === selected?.id ? 'secondary' : 'ghost'} disabled={busy}
              className="w-full justify-items-start text-start" aria-pressed={id === selected?.id} title={title ?? undefined}
              onClick={() => { setAction(undefined); onOpen(id) }}>
              <Icon name="assistant" className="size-4" /><span className="min-w-0 wrap-anywhere">{title || t('untitled')}</span>
            </Button>
          </li>)}
        </ul>}
        {list.next && <Button size="sm" variant="ghost" disabled={busy || list.loading}
          onClick={() => void history.load(list.next ?? undefined)}>{t('more_chats')}</Button>}
        {selected && <div className="space-y-2 border-t border-line pt-2">
          {action === 'rename' ? <form className="grid gap-2" onSubmit={(event) => {
            event.preventDefault()
            if (!title.trim()) return
            onRename(title.trim())
            setAction(undefined)
          }}>
            <label className="text-sm" htmlFor="assistant-chat-title">{t('chat_title')}</label>
            <input id="assistant-chat-title" value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)}
              className="field-control" required />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" type="submit" disabled={busy || !title.trim()}>{t('save_title')}</Button>
              <Button size="sm" variant="ghost" onClick={() => setAction(undefined)}>{t('cancel_action')}</Button>
            </div>
          </form> : action === 'delete' ? <div className="grid gap-2">
            <p className="text-sm">{t('confirm_delete')}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="danger" disabled={busy} onClick={() => { setAction(undefined); onDelete() }}>{t('confirm_delete_button')}</Button>
              <Button size="sm" variant="ghost" onClick={() => setAction(undefined)}>{t('cancel_action')}</Button>
            </div>
          </div> : <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setTitle(selected.title ?? ''); setAction('rename') }}>{t('rename')}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAction('delete')}>{t('delete_chat')}</Button>
          </div>}
        </div>}
      </div>
    </Card>
  )
}

export function AssistantContext({ value, enabled, onToggle }: { value?: AppliedContext | null; enabled: boolean; onToggle: (active: boolean) => void }) {
  const { t, language } = useLocale('assistant')
  const fields = contextFields.filter((field) => value?.[field] != null && (enabled || value?.provenance[field] !== 'farm'))
  return (
    <Card className="self-start">
      <h2 className="flex items-center gap-2 text-base font-semibold"><Icon name="crop" className="size-4" />{t('context_heading')}</h2>
      <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 rounded-control text-sm font-semibold">
        <input type="checkbox" className="size-4 accent-primary" checked={enabled} onChange={(event) => onToggle(event.target.checked)} aria-describedby="assistant-farm-help" />
        {t('farm_opt_in')}
      </label>
      <p id="assistant-farm-help" className="text-xs text-muted">{t('farm_help')}</p>
      {enabled && value && value.farm !== 'off' && value.farm !== 'applied' && (
        <p role="status" className="mt-2 text-xs text-muted">{t('farm_' + value.farm)}</p>
      )}
      {!!value?.missing.length && (
        <p className="mt-2 text-xs text-muted">{t('needed_context', {
          fields: value.missing.map((field) => t('context_' + field)).join(', '),
        })}</p>
      )}
      {!!fields.length && value && <dl aria-label={t('context_applied')} className="mt-3 grid gap-2 border-t border-line pt-2 text-xs">
        {fields.map((field) => {
          const raw = value[field]
          const state = stateOptions.find(([code]) => raw === 'IN-' + code)
          return <div key={field} className="flex flex-wrap items-baseline justify-between gap-1">
            <dt className="text-muted">{t('context_' + field)}</dt>
            <dd className="font-semibold">{state ? state[language === 'hi' ? 2 : 1] : t('value_' + raw, { defaultValue: raw })}</dd>
            {value.provenance[field] && <dd className="basis-full text-muted">{t('origin_' + value.provenance[field])}</dd>}
          </div>
        })}
      </dl>}
    </Card>
  )
}
