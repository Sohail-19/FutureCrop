import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router'
import { answerLanguages, getAssistantAvailability, sendAssistantQuestion } from '../../api/assistant'
import type { AnswerLanguage, ChatReply } from '../../api/assistant'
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
import { AssistantAnswer } from './AssistantAnswer'
import './assistantLocale'

const starters = [
  ['starter_rice', 'crop'], ['starter_soil', 'soil'], ['starter_water', 'weather'], ['starter_prices', 'market'],
] as const
const sessionLimit = 30
const loadModule = (options: ReadOptions) => getModuleStatus('assistant', options)

type Turn = { id: string; question: string; answer: ChatReply }

function AssistantConversation({ user }: { user: AuthUser }) {
  const { t } = useLocale('assistant')
  const { state, refresh } = useApiRequest(getAssistantAvailability)
  const [consent, setConsent] = useState(false)
  const [answerLanguage, setAnswerLanguage] = useState<AnswerLanguage>('auto')
  const [draft, setDraft] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string>()
  const active = useRef<AbortController | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const availability = state.status === 'success' ? state.data : undefined
  const maxLength = availability?.max_input_chars ?? 512
  const canSend = availability?.status === 'configured' && consent && !pending && turns.length < sessionLimit

  useEffect(() => () => {
    active.current?.abort()
    active.current = null
  }, [])

  function clearRequest() {
    active.current?.abort()
    active.current = null
    setPending(false)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const question = draft.trim()
    if (!canSend || !availability || !question || question.length > maxLength || active.current) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setNotice(undefined)
    try {
      const id = crypto.randomUUID()
      const answer = await sendAssistantQuestion(question, answerLanguage, id, () => user.getIdToken(), {
        signal: controller.signal, timeoutMs: (availability.timeout_seconds + 5) * 1000,
      })
      if (active.current !== controller) return
      setTurns((previous) => [...previous, { id, question: answer.status === 'privacy' ? '' : question, answer }])
      setDraft('')
    } catch (error) {
      if (active.current !== controller) return
      setNotice(error instanceof ApiError
        ? error.status === 429 ? 'quota' : error.status === 409 ? 'duplicate' :
          error.status === 504 || error.kind === 'timeout' ? 'timeout' :
          error.status === 422 ? 'validation' : error.status === 401 || error.kind === 'authentication'
            ? 'authentication_error' : 'provider_error'
        : 'provider_error')
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
      }
    }
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2.35fr)_minmax(16rem,1fr)]">
      <Card surface="elevated" aria-label={t('workspace')} className="min-w-0 overflow-hidden"
        header={<div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2>{t('workspace')}</h2>
            <p className="text-xs text-muted">{t('session')}</p>
          </div>
          <div className="flex max-w-full flex-wrap items-end gap-2">
            <Select label={t('language')} value={answerLanguage}
              options={answerLanguages.map((value) => ({ value, label: t(value) }))}
              onChange={({ target }) => {
                const selected = answerLanguages.find((item) => item === target.value)
                if (selected) setAnswerLanguage(selected)
              }} />
            <Button size="sm" variant="outline" onClick={() => {
              clearRequest()
              setTurns([])
              setDraft('')
              setNotice(undefined)
              composer.current?.focus()
            }}>{t('new')}</Button>
          </div>
        </div>}>
        {state.status === 'loading' && <Spinner label={t('checking')} />}
        {(state.status === 'error' || (availability && availability.status !== 'configured')) && (
          <Alert variant="warning" heading={t(availability?.status ?? 'availability_error')}>
            <Button size="sm" variant="ghost" onClick={refresh}>{t('retry')}</Button>
          </Alert>
        )}
        {turns.length === 0 && <div className="grid justify-items-center gap-3 py-5 text-center sm:py-8">
          <span className="domain-mark grid size-14 place-items-center rounded-panel"><Icon name="assistant" className="size-7" /></span>
          <h3>{t('welcome')}</h3>
          <p className="max-w-prose text-sm text-muted">{t('welcome_note')}</p>
        </div>}
        <div role="log" aria-label={t('workspace')} className="space-y-5 rounded-control">
          {turns.map(({ id, question, answer }) => (
            <div key={id} className="grid gap-3">
              <div className="ms-auto max-w-[88%] rounded-panel rounded-ee-none bg-secondary-soft px-4 py-3 text-action-ink">
                <p className="mb-1 text-xs font-bold">{t('you')}</p>
                <p className="text-sm whitespace-pre-wrap wrap-anywhere" dir="auto">{question || t('withheld')}</p>
              </div>
              <AssistantAnswer answer={answer} />
            </div>
          ))}
        </div>
        <div className="mt-3 empty:hidden" role="status">
          {pending && <span className="flex items-center gap-2 text-sm text-muted"><Spinner decorative />{t('pending')}</span>}
          {notice && <Alert variant={notice === 'cancelled' ? 'info' : 'warning'}>{t(notice)}</Alert>}
          {turns.length >= sessionLimit && <Alert variant="info">{t('session_limit')}</Alert>}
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
          <label htmlFor="assistant-question" className="text-sm font-semibold">{t('question')}</label>
          <textarea id="assistant-question" ref={composer} value={draft} placeholder={t('placeholder')}
            maxLength={maxLength} rows={2} readOnly={pending} dir="auto" className="field-control min-h-[5rem] resize-y"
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
      <aside className="grid gap-4 min-w-0">
        <Card>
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
