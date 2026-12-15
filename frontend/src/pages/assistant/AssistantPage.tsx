import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router'
import { answerLanguages, createConversation, deleteConversation, getAssistantAvailability, getConversation,
  renameConversation, sendAssistantQuestion } from '../../api/assistant'
import type { AnswerLanguage, ChatMode, ChatReply, ChatToolInputs, ConversationSummary, SavedTurn } from '../../api/assistant'
import { ApiError } from '../../api/errors'
import { getModuleStatus } from '../../api/modules'
import type { ReadOptions } from '../../api/client'
import { useAuth } from '../../auth/useAuth'
import type { AuthUser } from '../../auth/useAuth'
import { Icon } from '../../components/Icon'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { PageHeader } from '../../components/ui/PageHeader'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { navigationText } from '../../i18n/navigationText'
import { useLocale } from '../../i18n/useLocale'
import type { ModuleNavigationItem } from '../../navigation/modules'
import { BackToDashboard } from '../BackToDashboard'
import { ModuleStatusBadge } from '../ModuleStatusBadge'
import { AssistantToolInputs } from './AssistantToolInputs'
import { AssistantAnswer } from './AssistantAnswer'
import { AssistantContext, AssistantHistory } from './AssistantHistory'
import { useAssistantHistory } from './useAssistantHistory'
import './assistantLocale'

const starters = [
  ['starter_rice', 'crop'], ['starter_soil', 'soil'], ['starter_water', 'weather'], ['starter_prices', 'market'],
] as const
const sessionLimit = 30
const loadModule = (options: ReadOptions) => getModuleStatus('assistant', options)

type Turn = { id: string; question: string; answer: ChatReply; review_citations?: string[];
  request?: { language: AnswerLanguage; mode: ChatMode } }
const savedTurn = (turn: SavedTurn): Turn => turn

function sendNotice(error: unknown) {
  if (!(error instanceof ApiError)) return 'provider_error'
  if (error.assistantError === 'history-unavailable') return 'history_unavailable'
  if (error.assistantError === 'provider-quota') return 'provider_quota'
  if (error.status === 429) return 'quota'
  if (error.status === 409) return 'duplicate'
  if (error.status === 504 || error.kind === 'timeout') return 'timeout'
  if (error.status === 422) return 'validation'
  if (error.status === 401 || error.kind === 'authentication') return 'authentication_error'
  return 'provider_error'
}

function AssistantConversation({ user }: { user: AuthUser }) {
  const { t } = useLocale('assistant')
  const { state, refresh } = useApiRequest(getAssistantAvailability)
  const [consent, setConsent] = useState(false)
  const [answerLanguage, setAnswerLanguage] = useState<AnswerLanguage>('auto')
  const [draft, setDraft] = useState('')
  const [selected, setSelected] = useState<ConversationSummary | null>(null)
  const [temporary, setTemporary] = useState(() => crypto.randomUUID())
  const [farm, setFarm] = useState(false)
  const [tools, setTools] = useState<ChatToolInputs>({})
  const [before, setBefore] = useState<number | null>(null)
  const [historyBusy, setHistoryBusy] = useState(false)
  const [historyNotice, setHistoryNotice] = useState<string>()
  const getIdToken = useCallback(() => user.getIdToken(), [user])
  const history = useAssistantHistory(getIdToken)
  const historyRequest = useRef<AbortController | null>(null)
  const uncertain = useRef<{ signature: string; id: string } | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string>()
  const active = useRef<AbortController | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const availability = state.status === 'success' ? state.data : undefined
  const maxLength = availability?.max_input_chars ?? 512
  const canSend = availability?.status === 'configured' && consent && !pending && !historyBusy && (selected?.turn_count ?? turns.length) < (selected ? 24 : sessionLimit)

  useEffect(() => () => {
    active.current?.abort()
    active.current = null
    historyRequest.current?.abort()
    historyRequest.current = null
  }, [])

  function clearRequest() {
    active.current?.abort()
    active.current = null
    setPending(false)
  }

  function resetChat(conversation: ConversationSummary | null, messages: Turn[] = [], cursor: number | null = null) {
    clearRequest()
    uncertain.current = null
    setSelected(conversation)
    setTurns(messages)
    setBefore(cursor)
    setDraft('')
    setFarm(false)
    setTools({})
    setNotice(undefined)
    if (!conversation) setTemporary(crypto.randomUUID())
    composer.current?.focus()
  }

  async function privateAction<T>(
    operation: (signal: AbortSignal) => Promise<T>, apply: (data: T) => void, failureKey = 'history_error',
  ) {
    if (historyRequest.current) return
    const controller = new AbortController()
    historyRequest.current = controller
    setHistoryBusy(true)
    setHistoryNotice(undefined)
    try {
      const result = await operation(controller.signal)
      if (historyRequest.current === controller) apply(result)
    } catch (error) {
      if (historyRequest.current === controller) setHistoryNotice(error instanceof ApiError && error.status === 503
        ? 'history_unavailable' : failureKey)
    } finally {
      if (historyRequest.current === controller) {
        historyRequest.current = null
        setHistoryBusy(false)
      }
    }
  }

  function openSaved(id: string, previous?: number) {
    if (!previous) clearRequest()
    void privateAction((signal) => getConversation(id, { signal, getIdToken }, previous), (response) => {
      if (previous) {
        setTurns((current) => [...response.turns.map(savedTurn).filter((turn) => !current.some(({ id }) => id === turn.id)), ...current])
        setBefore(response.next_before)
      } else {
        resetChat(response.conversation, response.turns.map(savedTurn), response.next_before)
      }
    })
  }

  async function submit(event?: FormEvent<HTMLFormElement>, retry?: Turn) {
    event?.preventDefault()
    const question = retry?.question ?? draft.trim()
    if (!availability || !consent || !question || question.length > maxLength || pending || historyBusy || active.current ||
        (!retry && !canSend) || (retry && !retry.request)) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setNotice(undefined)
    const language = retry?.request?.language ?? answerLanguage
    const mode = retry?.request?.mode ?? {
      ...(selected ? { conversation_id: selected.id } : { temporary_id: temporary }), use_farm_context: farm,
      tools: Object.values(tools).some(Boolean) ? tools : undefined,
    }
    const signature = JSON.stringify([question, language, mode])
    const id = retry?.id ?? (uncertain.current?.signature === signature ? uncertain.current.id : crypto.randomUUID())
    try {
      const answer = await sendAssistantQuestion(question, language, id, getIdToken, {
        signal: controller.signal, timeoutMs: (availability.timeout_seconds + (selected || farm ? 45 : 15)) * 1000,
      }, retry ? { ...mode, save_only: true } : mode)
      if (active.current !== controller) return
      uncertain.current = null
      const turn = { id, question: answer.status === 'privacy' ? '' : question, answer, request: { language, mode } }
      setTurns((previous) => previous.some((entry) => entry.id === id)
        ? previous.map((entry) => entry.id === id ? turn : entry) : [...previous, turn])
      if (!retry) setDraft('')
      if (selected && answer.persistence === 'saved') {
        const next = { ...selected, title: answer.conversation_title ?? selected.title, turn_count: Math.min(24, selected.turn_count + 1) }
        setSelected(next)
        history.upsert(next)
      }
    } catch (error) {
      if (active.current !== controller) return
      if (!retry && selected && error instanceof ApiError && (error.kind === 'network' || error.kind === 'timeout')) {
        uncertain.current = { id, signature }
      } else {
        uncertain.current = null
      }
      setNotice(retry ? 'save_retry_failed' : sendNotice(error))
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
      }
    }
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2.35fr)_minmax(16rem,1fr)]">
      <Card surface="elevated" aria-label={t('workspace')} className="order-2 min-w-0 xl:order-first"
        header={<div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="wrap-anywhere">{selected?.title || t('workspace')}</h2>
            <p className="text-xs text-muted">{t(selected ? 'saved_mode' : 'session')}</p>
          </div>
          <div className="flex max-w-full flex-wrap items-end gap-2">
            <Select label={t('language')} value={answerLanguage}
              options={answerLanguages.map((value) => ({ value, label: t(value) }))}
              onChange={({ target }) => {
                const selected = answerLanguages.find((item) => item === target.value)
                if (selected) setAnswerLanguage(selected)
              }} />
            <Button size="sm" variant="outline" disabled={historyBusy} onClick={() => resetChat(null)}>{t('new')}</Button>
            {!!turns.length && <Button size="sm" variant="ghost" onClick={() => composer.current?.focus()}>{t('jump_composer')}</Button>}
          </div>
        </div>}>
        {state.status === 'loading' && <Spinner label={t('checking')} />}
        {(state.status === 'error' || (availability && availability.status !== 'configured')) && (
          <Alert variant="warning" heading={t(availability?.status ?? 'availability_error')}>
            <Button size="sm" variant="ghost" onClick={refresh}>{t('retry')}</Button>
          </Alert>
        )}
        {historyBusy && <Spinner label={t('history_loading')} />}
        {before && selected && <Button size="sm" variant="ghost" disabled={historyBusy || pending}
          onClick={() => openSaved(selected.id, before)}>{t('older_turns')}</Button>}
        {turns.length === 0 && <div className="grid justify-items-center gap-3 py-5 text-center sm:py-8">
          <span className="domain-mark grid size-14 place-items-center rounded-panel"><Icon name="assistant" className="size-7" /></span>
          <h3>{t('welcome')}</h3>
          <p className="max-w-prose text-sm text-muted">{t('welcome_note')}</p>
        </div>}
        <div role="log" aria-label={t('workspace')} className="space-y-5 rounded-control">
          {turns.map((turn) => (
            <div key={turn.id} className="grid gap-3">
              <div className="ms-auto max-w-[88%] rounded-panel rounded-ee-none bg-secondary-soft px-4 py-3 text-action-ink">
                <p className="mb-1 text-xs font-bold">{t('you')}</p>
                <p className="text-sm whitespace-pre-wrap wrap-anywhere" dir="auto">{turn.question || t('withheld')}</p>
              </div>
              <AssistantAnswer answer={turn.answer} reviewCitations={turn.review_citations} />
              {turn.answer.persistence === 'not_saved' && <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
                <span>{t('not_saved')}</span>
                {turn.answer.save_retryable && turn.request && <Button size="sm" variant="outline" disabled={pending || historyBusy || !consent}
                  onClick={() => void submit(undefined, turn)}>{t('retry_save')}</Button>}
              </div>}
            </div>
          ))}
        </div>
        <div className="mt-3 empty:hidden" role="status">
          {pending && <span className="flex items-center gap-2 text-sm text-muted"><Spinner decorative />{t('pending')}</span>}
          {notice && <Alert variant={notice === 'cancelled' ? 'info' : 'warning'}>{t(notice)}</Alert>}
          {(selected?.turn_count ?? turns.length) >= (selected ? 24 : sessionLimit) && <p className="text-sm text-muted">{t('session_limit')}</p>}
        </div>
        <form onSubmit={(event) => { void submit(event) }} className="mt-4 grid gap-2 border-t border-line pt-4">
          <div className="rounded-control border border-line bg-surface px-3 py-2">
            <details open={!consent} className="text-sm">
              <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-action-ink">
                <Icon name="lock" className="size-4" />{t('privacy_heading')}<Icon name="chevronDown" className="ms-auto size-4" />
              </summary>
              <p id="assistant-privacy" className="text-muted">{t('privacy_notice')}</p>
              <a className="inline-flex min-h-11 items-center font-semibold text-action-ink underline"
                href="https://aistudio.google.com/docs/terms" target="_blank" rel="noreferrer">{t('terms')}</a>
            </details>
            <label className="flex min-h-11 cursor-pointer items-start gap-2 rounded-control py-2 text-sm font-semibold">
              <input type="checkbox" aria-describedby="assistant-privacy" className="mt-1 size-4 shrink-0 accent-primary"
                checked={consent} onChange={({ target }) => setConsent(target.checked)} />
              {t('consent')}
            </label>
          </div>
          {!!turns.length && turns.at(-1)?.answer.context?.crop && <Button size="sm" variant="ghost" disabled={pending}
            className="justify-self-start" aria-label={t('follow_up_label')}
            onClick={() => { setDraft(t('follow_up')); composer.current?.focus() }}>{t('follow_up')}</Button>}
          <AssistantToolInputs key={selected?.id ?? temporary} value={tools} onChange={setTools} disabled={pending || historyBusy} />
          <label htmlFor="assistant-question" className="text-sm font-semibold">{t('question')}</label>
          <textarea id="assistant-question" ref={composer} value={draft} placeholder={t('placeholder')}
            maxLength={maxLength} rows={2} readOnly={pending || historyBusy} dir="auto" className="field-control min-h-[5rem] resize-y"
            onChange={({ target }) => setDraft(target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">{draft.length} / {maxLength}</p>
            {pending
              ? <Button variant="outline" onClick={() => { clearRequest(); setNotice('cancelled'); composer.current?.focus() }}>{t('stop')}</Button>
              : <Button type="submit" disabled={!canSend || !draft.trim() || draft.length > maxLength}>
                {t(notice && notice !== 'cancelled' ? 'retry_question' : 'send')} <Icon name="forward" className="size-4" />
              </Button>}
          </div>
        </form>
      </Card>
      <aside className="order-1 grid min-w-0 gap-4 xl:order-last">
        <AssistantHistory history={history} selected={selected} busy={historyBusy || pending} notice={historyNotice}
          onNewSaved={() => void privateAction((signal) => createConversation({ getIdToken, signal }), (item) => {
            history.upsert(item); resetChat(item)
          }, 'create_failed')}
          onTemporary={() => resetChat(null)} onOpen={(id) => openSaved(id)}
          onRename={(title) => {
            if (!selected) return
            void privateAction((signal) => renameConversation(selected.id, title, { getIdToken, signal }), (renamed) => {
              history.upsert(renamed); setSelected(renamed)
            })
          }}
          onDelete={() => {
            if (!selected) return
            void privateAction((signal) => deleteConversation(selected.id, { getIdToken, signal }), () => {
              history.remove(selected.id); resetChat(null)
            })
          }} />
        <AssistantContext value={turns.at(-1)?.answer.context} enabled={farm} onToggle={setFarm} />
        <Card className="hidden xl:block">
          <h2 className="text-base">{t('starter_title')}</h2>
          <ul className="mt-2 grid gap-2">
            {starters.map(([key, icon]) => (
              <li key={key}>
                <Button size="sm" className="w-full justify-items-start text-start" variant="ghost" disabled={pending}
                  onClick={() => { setDraft(t(key).slice(0, maxLength)); composer.current?.focus() }}>
                  <Icon name={icon} className="size-4" />{t(key)}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      </aside>
    </div>
  )
}

export function AssistantPage({ module }: { module: ModuleNavigationItem }) {
  const { t } = useLocale('assistant')
  const { t: common } = useLocale('common')
  const auth = useAuth()
  const { state: registry } = useApiRequest(loadModule)
  const title = navigationText(module.path, module.name)
  useEffect(() => { document.title = title + ' | FutureCrop' }, [title])
  return (
    <div data-domain="assistant" className="grid gap-4">
      <BackToDashboard />
      <div className="border-b border-line pb-4 [&_h1]:text-3xl sm:[&_h1]:text-5xl">
        <PageHeader title={title} description={t('intro')} action={registry.status === 'success' && (
          <div className="grid justify-items-start gap-1 text-xs text-muted sm:justify-items-end">
            <ModuleStatusBadge status={registry.data.status} />
            {common('approved_feature_count', { count: registry.data.planned_features })}
          </div>
        )} />
      </div>
      {auth.status === 'ready' && auth.user ? <AssistantConversation key={auth.user.uid} user={auth.user} />
        : auth.status === 'loading' ? <Spinner label={t('checking')} />
        : <Card surface="elevated">
            {auth.status === 'ready' ? <>
              <h2>{t('sign_in_heading')}</h2>
              <p className="mb-2 text-sm text-muted">{t('sign_in_message')}</p>
              <Link state={{ returnTo: '/assistant' }} to="/login" className="inline-flex min-h-11 items-center font-semibold text-action-ink underline">{t('sign_in')}</Link>
            </> : <Alert variant="warning">{t('auth_unavailable')}</Alert>}
          </Card>}
    </div>
  )
}
