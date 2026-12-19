import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { AppliedContext, ConversationSummary } from '../../api/assistant'
import { contextFields } from '../../api/assistant'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Icon } from '../../components/Icon'
import { Spinner } from '../../components/ui/Spinner'
import { stateOptions } from '../../i18n/indianStates'
import { useLocale } from '../../i18n/useLocale'
import type { useAssistantHistory } from './useAssistantHistory'

type Props = {
  history: ReturnType<typeof useAssistantHistory>
  selected: ConversationSummary | null
  busy: boolean
  onNewSaved: () => void
  onTemporary: () => void
  onOpen: (id: string) => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
}

export function AssistantHistory({ history, selected, busy, onNewSaved, onTemporary, onOpen, onRename, onDelete }: Props) {
  const { t, locale } = useLocale('assistant')
  const updatedDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
  const [query, setQuery] = useState('')
  const [menuId, setMenuId] = useState<string>()
  const [action, setAction] = useState<{ kind: 'rename' | 'delete'; item: ConversationSummary }>()
  const [title, setTitle] = useState('')
  const menu = useRef<HTMLDivElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const editField = useRef<HTMLInputElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const menuOpener = useRef<HTMLButtonElement | null>(null)
  const titleId = useId()
  const { list, load } = history
  const search = query.trim().toLocaleLowerCase()
  const matches = search ? list.items.filter((item) => (item.title || t('untitled')).toLocaleLowerCase().includes(search)) : list.items

  useEffect(() => {
    // The history API is paginated and bounded per account. Fetch remaining pages on search.
    if (search && list.next && !list.loading && !list.error) void load(list.next)
  }, [load, search, list.next, list.loading, list.error])

  useEffect(() => {
    if (!menuId) return
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setMenuId(undefined)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
    }
  }, [menuId])

  useEffect(() => {
    if (action?.kind === 'rename') editField.current?.focus()
    else if (action) confirmButton.current?.focus()
  }, [action])

  function cancelAction() {
    setAction(undefined)
    menuOpener.current?.focus()
  }

  return <section className="assistant-sidebar-section" aria-labelledby={titleId}>
    <h2 id={titleId} className="text-base font-bold">{t('history')}</h2>
    <div className="mt-2 grid grid-cols-2 gap-1.5">
      <Button size="sm" variant="outline" className="!px-1.5 !text-xs" disabled={busy || list.loading || !!list.error}
        onClick={() => { setAction(undefined); setMenuId(undefined); onNewSaved() }}>
        <Icon name="plus" className="size-4" />{t('new_saved')}
      </Button>
      <Button size="sm" variant="outline" className="!px-1.5 !text-xs" disabled={busy}
        onClick={() => { setAction(undefined); setMenuId(undefined); onTemporary() }}>
        <Icon name="clock" className="size-4" />{t('temporary')}
      </Button>
    </div>
    <div className="relative mt-3">
      <label className="sr-only" htmlFor="assistant-chat-search">{t('search_chats')}</label>
      <Icon name="search" className="pointer-events-none absolute start-3 top-3.5 size-4 text-muted" />
      <input ref={searchField} id="assistant-chat-search" type="search" value={query} onChange={(event) => {
        setQuery(event.target.value)
        setMenuId(undefined)
        setAction(undefined)
      }} className="field-control ps-9 text-sm" placeholder={t('search_chats')} />
    </div>
    {list.loading && <div className="mt-2"><Spinner label={t('history_loading')} /></div>}
    {list.error && <div role="status" className="mt-2 text-sm text-muted">
      <p>{t(list.error)}</p>
      <Button size="sm" variant="ghost" onClick={() => void load(search ? list.next ?? undefined : undefined)}>{t('retry')}</Button>
    </div>}
    {!matches.length && !list.loading && !list.error &&
      <p className="mt-2 text-sm text-muted">{t(search ? 'no_chat_matches' : 'history_empty')}</p>}
    {matches.length > 0 && <ul aria-label={t('history')} className="mt-2 grid gap-1.5">
      {matches.map((item) => {
        const name = item.title || t('untitled')
        const current = selected?.id === item.id
        const open = menuId === item.id
        const popupId = titleId + '-' + item.id
        return <li key={item.id} className={`relative rounded-control border ${current ? 'border-primary bg-secondary-soft' : 'border-line'}`}>
          <div className="flex min-w-0 items-center gap-1 ps-1" ref={open ? menu : undefined}>
            <button type="button" disabled={busy} aria-current={current ? 'true' : undefined}
              aria-labelledby={popupId + '-title'} aria-describedby={popupId + '-date'}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-start text-sm font-semibold text-ink hover:text-action-ink disabled:opacity-60"
              onClick={() => { setAction(undefined); setMenuId(undefined); onOpen(item.id) }}>
              <Icon name="assistant" className="size-4 shrink-0 text-action-ink" />
              <span className="grid min-w-0 py-1">
                <span id={popupId + '-title'} title={name} className="truncate">{name}</span>
                <time id={popupId + '-date'} className="text-xs font-normal text-muted" dateTime={item.updated_at}>
                  {updatedDate.format(new Date(item.updated_at))}
                </time>
              </span>
            </button>
            <Button size="sm" variant="ghost" className="w-11 !px-0" disabled={busy}
              aria-label={t('chat_options', { title: name })} aria-haspopup="menu" aria-expanded={open} aria-controls={popupId}
              onClick={(event) => {
                menuOpener.current = event.currentTarget
                setMenuId(open ? undefined : item.id)
              }}>
              <Icon name="moreVertical" className="size-4" />
            </Button>
            {open && <div id={popupId} role="menu" aria-label={t('chat_options', { title: name })}
              className="absolute end-2 top-[calc(100%-2px)] z-20 grid min-w-36 gap-0.5 rounded-control border border-line bg-surface p-1 shadow-panel"
              onKeyDown={(event) => {
                if (event.key === 'Escape' || event.key === 'Tab') {
                  if (event.key === 'Escape') event.preventDefault()
                  setMenuId(undefined)
                  menuOpener.current?.focus()
                } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                  event.preventDefault()
                  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
                  const index = items.findIndex((button) => button === document.activeElement)
                  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
                    : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
                  items[next]?.focus()
                }
              }}>
              <Button role="menuitem" tabIndex={-1} size="sm" variant="ghost" className="justify-items-start"
                onClick={() => { setTitle(item.title ?? ''); setMenuId(undefined); setAction({ kind: 'rename', item }) }}>
                {t('rename')}
              </Button>
              <Button role="menuitem" tabIndex={-1} size="sm" variant="ghost" className="justify-items-start"
                onClick={() => { setMenuId(undefined); setAction({ kind: 'delete', item }) }}>
                {t('delete_chat')}
              </Button>
            </div>}
          </div>
          {action?.item.id === item.id && <div className="border-t border-line p-2">
            {action.kind === 'rename' ? <form className="grid gap-2" onSubmit={(event) => {
              event.preventDefault()
              if (!title.trim()) return
              onRename(item.id, title.trim())
              cancelAction()
            }}>
              <Input ref={editField} label={t('chat_title')} value={title} maxLength={80} required
                onChange={(event) => setTitle(event.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" type="submit" disabled={busy || !title.trim()}>{t('save_title')}</Button>
                <Button size="sm" variant="ghost" onClick={cancelAction}>{t('cancel_action')}</Button>
              </div>
            </form> : <div className="grid gap-2">
              <p className="text-sm">{t('confirm_delete')}</p>
              <div className="flex flex-wrap gap-2">
                <Button ref={confirmButton} size="sm" variant="danger" disabled={busy}
                  onClick={() => {
                    searchField.current?.focus()
                    onDelete(item.id)
                    setAction(undefined)
                  }}>{t('confirm_delete_button')}</Button>
                <Button size="sm" variant="ghost" onClick={cancelAction}>{t('cancel_action')}</Button>
              </div>
            </div>}
          </div>}
        </li>
      })}
    </ul>}
    {!search && list.next && <Button size="sm" variant="ghost" disabled={busy || list.loading}
      onClick={() => void load(list.next ?? undefined)}>{t('more_chats')}</Button>}
  </section>
}

export function AssistantContext({ value, enabled, onToggle, disabled, children }: {
  value?: AppliedContext | null; enabled: boolean; onToggle: (active: boolean) => void; disabled: boolean; children?: ReactNode
}) {
  const { t, language } = useLocale('assistant')
  const fields = contextFields.filter((field) => value?.[field] != null && (enabled || value?.provenance[field] !== 'farm'))
  return (
    <section className="assistant-sidebar-section">
      <h2 className="flex items-center gap-2 text-base font-bold">{t('context_heading')}</h2>
      <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 rounded-control text-sm font-semibold">
        <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={enabled} disabled={disabled}
          onChange={(event) => onToggle(event.target.checked)} aria-describedby="assistant-farm-help" />
        {t('farm_opt_in')}
      </label>
      <p id="assistant-farm-help" className="mb-2 text-xs leading-relaxed text-muted">{t('farm_help')}</p>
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
      {children}
    </section>
  )
}
