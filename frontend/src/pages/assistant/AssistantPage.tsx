import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { answerLanguages, createConversation, deleteConversation, getAssistantAvailability, getConversation,
  renameConversation, sendAssistantQuestion } from '../../api/assistant'
import type { AnswerLanguage, ChatToolInputs, ConversationSummary, SavedTurn } from '../../api/assistant'
import { ApiError } from '../../api/errors'
import { useAiAcknowledgment } from '../../auth/aiAcknowledgment'
import { AiAcknowledgment } from '../../components/shared/AiAcknowledgment'
import { useAuth } from '../../auth/useAuth'
import type { AuthUser } from '../../auth/useAuth'
import { Icon } from '../../components/Icon'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { useApiRequest } from '../../hooks/useApiRequest'
import { navigationText } from '../../i18n/navigationText'
import { useLocale } from '../../i18n/useLocale'
import type { ModuleNavigationItem } from '../../navigation/modules'
import { BackToDashboard } from '../BackToDashboard'
import { ModulePageIntro } from '../ModulePageIntro'
import { appendDictation } from './assistantSpeech'
import type { SpeechLanguage } from './assistantSpeech'
import { useSpeechInput } from './useSpeechInput'
import { useSpeechPlayback } from './useSpeechPlayback'
import { VoiceInput } from './VoiceInput'
import { AssistantToolInputs } from './AssistantToolInputs'
import { AssistantAnswer } from './AssistantAnswer'
import { AssistantContext, AssistantHistory } from './AssistantHistory'
import { useAssistantHistory } from './useAssistantHistory'
import { assistantFailure } from './assistantFailure'
import { useAssistantDraft } from './assistantDraft'
import type { Turn } from './assistantDraft'
import { assistantStarters, readDashboardStarter } from './assistantStarters'
import type { DashboardStarter } from './assistantStarters'
import './assistantLocale'
import './assistant.css'

const sessionLimit = 30

const savedTurn = (turn: SavedTurn): Turn => turn

function AssistantConversation({ user, starterKey }: { user: AuthUser; starterKey?: DashboardStarter }) {
  const { t, language: interfaceLanguage, locale } = useLocale('assistant')
  const { t: common } = useLocale()
  const { state, refresh } = useApiRequest(getAssistantAvailability)
  const { acknowledged: consent, acknowledge } = useAiAcknowledgment(user.uid)
  const { draft: restored, remember, retryAt, deferRetry } = useAssistantDraft()
  const [starterConflict, setStarterConflict] = useState(() => restored ? starterKey : undefined)
  const [draftChange, setDraftChange] = useState<{ apply: () => void; kind: 'replace' | 'switch' | 'move' }>()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const sidebar = useRef<HTMLElement>(null)
  const sidebarToggle = useRef<HTMLButtonElement>(null)
  const draftPrompt = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLFormElement>(null)
  const latestTurn = useRef<HTMLDivElement>(null)
  const latest = useRef<HTMLDivElement>(null)
  const revealLatest = useRef(false)
  const refocusComposer = useRef(false)
  const [answerLanguage, setAnswerLanguage] = useState<AnswerLanguage>(() => restored?.answerLanguage ?? 'auto')
  const [draft, setDraft] = useState(() => restored?.text ?? (starterKey ? common(starterKey) : ''))
  const [selected, setSelected] = useState<ConversationSummary | null>(() => restored?.conversation ?? null)
  const [temporary, setTemporary] = useState(() => restored?.temporary ?? crypto.randomUUID())
  const [farm, setFarm] = useState(() => restored?.farm ?? false)
  const [tools, setTools] = useState<ChatToolInputs>(() => restored?.tools ?? {})
  const [before, setBefore] = useState<number | null>(() => restored?.before ?? null)
  const [historyBusy, setHistoryBusy] = useState(false)
  const [historyNotice, setHistoryNotice] = useState<string>()
  const getIdToken = useCallback(() => user.getIdToken(), [user])
  const history = useAssistantHistory(getIdToken)
  const historyRequest = useRef<AbortController | null>(null)
  const uncertain = useRef(restored?.uncertain ?? null)
  const [turns, setTurns] = useState<Turn[]>(() => restored?.turns ?? [])
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [received, setReceived] = useState('')
  const active = useRef<AbortController | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const dictation = useSpeechInput()
  const { cancel: cancelDictation, reset: resetDictation } = dictation
  const speechOutput = useSpeechPlayback(getIdToken, consent)
  const { stop: stopPlayback } = speechOutput
  const voiceLanguage = answerLanguage === 'auto' ? interfaceLanguage : answerLanguage
  const availability = state.status === 'success' ? state.data : undefined
  const maxLength = availability?.max_input_chars ?? 512
  const canRequest = availability?.status === 'configured' && consent && !pending && !historyBusy && !retryAt && !draftChange && !starterConflict
  const canSend = canRequest && (selected?.turn_count ?? turns.length) < (selected ? 24 : sessionLimit)
  const historyLocked = pending || historyBusy || !!draftChange || !!starterConflict

  useLayoutEffect(() => {
    // Retain only an unsent draft and the conversation it belongs to while visiting other workspaces.
    remember(draft.trim() ? { text: draft, answerLanguage, conversation: selected, temporary,
      turns, before, farm, tools, uncertain: uncertain.current } : undefined)
  }, [answerLanguage, before, draft, farm, pending, remember, selected, temporary, tools, turns])

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => {
      const focused = composer.current && document.activeElement === composer.current ? composer.current : null
      const keyboardInset = focused && viewport.scale === 1
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0
      const form = dock.current
      form?.style.setProperty('--assistant-keyboard-inset', keyboardInset + 'px')
      form?.toggleAttribute('data-keyboard-open', keyboardInset > 0)
      if (focused && keyboardInset > 0) {
        const overflow = focused.getBoundingClientRect().bottom - viewport.height - viewport.offsetTop + 8
        if (overflow > 0) window.scrollBy({ top: overflow, behavior: 'instant' })
      }
    }
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', update)
    }
  }, [])

  useEffect(() => {
    const form = dock.current
    if (!form || typeof ResizeObserver === 'undefined') return
    const workspace = form.parentElement
    const measure = () => workspace?.style.setProperty('--assistant-dock-height', form.offsetHeight + 'px')
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(form)
    return () => {
      observer.disconnect()
      workspace?.style.removeProperty('--assistant-dock-height')
    }
  }, [])

  useLayoutEffect(() => {
    if (refocusComposer.current) {
      refocusComposer.current = false
      composer.current?.focus({ preventScroll: true })
    }
    if (!revealLatest.current) return
    revealLatest.current = false
    if (!nearLatest()) latestTurn.current?.scrollIntoView?.({ block: 'start' })
  }, [turns])

  useLayoutEffect(() => {
    if (sidebarOpen) sidebar.current?.focus({ preventScroll: true })
  }, [sidebarOpen])

  useLayoutEffect(() => {
    if (draftChange || starterConflict) draftPrompt.current?.focus()
  }, [draftChange, starterConflict])

  useEffect(() => () => {
    active.current?.abort()
    active.current = null
    historyRequest.current?.abort()
    historyRequest.current = null
  }, [])

  useEffect(() => {
    const stopSpeech = () => {
      cancelDictation()
      stopPlayback()
    }
    const stopWhenHidden = () => {
      if (document.hidden) stopSpeech()
    }
    const stopDictationOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && cancelDictation()) event.preventDefault()
    }
    window.addEventListener('pagehide', stopSpeech)
    window.addEventListener('keydown', stopDictationOnEscape)
    document.addEventListener('visibilitychange', stopWhenHidden)
    return () => {
      window.removeEventListener('pagehide', stopSpeech)
      window.removeEventListener('keydown', stopDictationOnEscape)
      document.removeEventListener('visibilitychange', stopWhenHidden)
    }
  }, [cancelDictation, stopPlayback])

  function startDictation(language: SpeechLanguage) {
    stopPlayback()
    dictation.start(language, (transcript) => {
      const field = composer.current
      if (!field) return false
      const previous = field.value
      const next = appendDictation(previous, transcript, maxLength)
      setDraft(next)
      field.focus()
      return next.slice(previous.length).trim() === transcript
    })
  }

  function clearRequest() {
    active.current?.abort()
    active.current = null
    setPending(false)
  }

  function nearLatest() {
    const end = latest.current
    const form = dock.current
    return !end || !form || end.getBoundingClientRect().bottom <= Math.min(form.getBoundingClientRect().top, window.innerHeight) + 64
  }

  function closeSidebar() {
    sidebarToggle.current?.focus()
    setSidebarOpen(false)
  }

  function protectDraft(apply: () => void, kind: 'replace' | 'switch' | 'move' = 'switch') {
    if (historyLocked || active.current || historyRequest.current) return
    cancelDictation()
    if (draft.trim()) {
      setSidebarOpen(false)
      setDraftChange({ apply, kind })
    } else {
      apply()
    }
  }

  function resetChat(conversation: ConversationSummary | null, messages: Turn[] = [], cursor: number | null = null) {
    clearRequest()
    resetDictation()
    stopPlayback()
    composing.current = false
    uncertain.current = null
    setSelected(conversation)
    setSidebarOpen(false)
    revealLatest.current = messages.length > 0
    setTurns(messages)
    setBefore(cursor)
    setDraft('')
    setStarterConflict(undefined)
    setDraftChange(undefined)
    setFarm(false)
    setTools({})
    setNotice(undefined)
    setHistoryNotice(undefined)
    setReceived('')
    if (!conversation) setTemporary(crypto.randomUUID())
    refocusComposer.current = true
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
      if (historyRequest.current === controller) setHistoryNotice(assistantFailure(error, 'history', failureKey))
    } finally {
      if (historyRequest.current === controller) {
        historyRequest.current = null
        setHistoryBusy(false)
      }
    }
  }

  function openSaved(id: string, previous?: number) {
    if (!previous) {
      clearRequest()
      resetDictation()
      stopPlayback()
    }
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
    if (!availability || !canRequest || !question || question.length > maxLength || active.current || historyRequest.current ||
        (!retry && !canSend) || (retry && !retry.request)) return
    resetDictation()
    stopPlayback()
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setNotice(undefined)
    setReceived('')
    const language = retry?.request?.language ?? answerLanguage
    const mode = retry?.request?.mode ?? {
      ...(selected ? { conversation_id: selected.id } : { temporary_id: temporary }), use_farm_context: farm,
      tools: Object.values(tools).some(Boolean) ? tools : undefined,
    }
    const signature = JSON.stringify([question, language, mode])
    const id = retry?.id ?? (uncertain.current?.signature === signature ? uncertain.current.id : crypto.randomUUID())
    if (!retry && selected) uncertain.current = { id, signature }
    try {
      const answer = await sendAssistantQuestion(question, language, id, getIdToken, {
        signal: controller.signal, timeoutMs: (availability.timeout_seconds + (selected || farm ? 45 : 15)) * 1000,
      }, retry ? { ...mode, save_only: true } : mode)
      if (active.current !== controller) return
      if (!retry) uncertain.current = null
      const turn = { id, question: answer.status === 'privacy' ? '' : question, answer, request: { language, mode } }
      revealLatest.current = !retry && (!turns.length || nearLatest())
      setTurns((previous) => previous.some((entry) => entry.id === id)
        ? previous.map((entry) => entry.id === id ? turn : entry) : [...previous, turn])
      if (!retry) {
        setDraft('')
        setReceived(answer.status === 'limited_evidence' || (answer.status === 'mixed' && !answer.tool_results?.length && Boolean(answer.message)) || answer.missing_inputs.length > 0 ? 'received_limited' : 'received')
      }
      if (selected && answer.persistence === 'saved') {
        const next = { ...selected, title: answer.conversation_title ?? selected.title, turn_count: Math.min(24, selected.turn_count + 1) }
        setSelected(next)
        history.upsert(next)
      }
    } catch (error) {
      if (active.current !== controller) return
      // A saved request may have committed even if its response was interrupted or invalid.
      // Keep the same ID for an exact retry so history and provider work are not duplicated.
      if (error instanceof ApiError && error.retryAfterSeconds &&
          (error.status === 429 || error.status === 503 || error.status === 409)) {
        deferRetry(Date.now() + error.retryAfterSeconds * 1000)
      }
      setNotice(assistantFailure(error, retry ? 'history' : 'chat', retry ? 'save_retry_failed' : undefined))
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
      }
    }
  }

  function prefill(question: string) {
    setDraft(question.slice(0, maxLength))
    setSidebarOpen(false)
    composer.current?.focus()
  }

  function starter(question: string) {
    if (question === draft) {
      composer.current?.focus()
      return
    }
    protectDraft(() => prefill(question), 'replace')
  }

  const sendLabel = notice && notice !== 'cancelled' ? t('retry_question') : t('send')
  return (
    <div className="assistant-frame" data-active={turns.length > 0 || undefined}>
      <div className="border-b border-line px-3 lg:hidden">
        <Button ref={sidebarToggle} size="sm" variant="ghost" aria-controls="assistant-history" aria-expanded={sidebarOpen}
          onClick={() => sidebarOpen ? closeSidebar() : setSidebarOpen(true)}>
          <Icon name="assistant" className="size-4" />{t(sidebarOpen ? 'hide_history' : 'show_history')}
          <Icon name="chevronDown" className={sidebarOpen ? 'size-4 rotate-180' : 'size-4'} />
        </Button>
      </div>
      <aside ref={sidebar} id="assistant-history" tabIndex={-1} aria-label={t('chat_navigation')}
        onKeyDown={(event) => {
          if (sidebarOpen && event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault()
            closeSidebar()
          }
        }}
        className={`assistant-right min-w-0 space-y-2 p-2.5 lg:block lg:p-3 ${sidebarOpen ? 'block' : 'hidden'}`}>
        <AssistantHistory history={history} selected={selected} busy={historyLocked}
          onNewSaved={() => protectDraft(() => {
            resetDictation()
            stopPlayback()
            void privateAction((signal) => createConversation({ getIdToken, signal }), (item) => {
              history.upsert(item)
              resetChat(item)
            }, 'create_failed')
          })}
          onTemporary={() => {
            const moveDraft = !!selected && (notice === 'history_unavailable' || historyNotice === 'history_unavailable')
            protectDraft(() => {
              resetChat(null)
              if (moveDraft) setDraft(draft)
            }, moveDraft ? 'move' : 'switch')
          }} onOpen={(id) => {
            if (selected?.id !== id) protectDraft(() => openSaved(id))
          }}
          onRename={(id, title) => {
            void privateAction((signal) => renameConversation(id, title, { getIdToken, signal }), (renamed) => {
              setSelected((current) => current?.id === renamed.id ? renamed : current)
              history.upsert(renamed)
            })
          }}
          onDelete={(id) => {
            const remove = () => {
              void privateAction((signal) => deleteConversation(id, { getIdToken, signal }), () => {
                history.remove(id)
                if (selected?.id === id) resetChat(null)
              })
            }
            if (selected?.id === id) protectDraft(remove)
            else remove()
          }} />
        <AssistantContext value={turns.at(-1)?.answer.context} enabled={farm} onToggle={setFarm} disabled={historyLocked}>
          <AssistantToolInputs key={'tools-' + (selected?.id ?? temporary)} value={tools}
            onChange={setTools} disabled={historyLocked} />
        </AssistantContext>
      </aside>
      <section aria-label={t('workspace')} className="assistant-workspace">
        <header className="assistant-toolbar flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0 wrap-anywhere">
            <h2 className="text-sm font-semibold text-ink">{selected ? selected.title || t('untitled') : t('temporary')}</h2>
            <p className="text-xs text-muted">{t(selected ? 'saved_mode' : 'temporary_mode')}</p>
          </div>
          <Select label={t('language')} className="text-sm" value={answerLanguage}
            disabled={historyLocked}
            options={answerLanguages.map((value) => ({ value, label: t(value) }))}
            onChange={({ target }) => {
              const choice = answerLanguages.find((item) => item === target.value)
              if (choice) setAnswerLanguage(choice)
            }} />
        </header>
        {state.status === 'loading' && <div className="mt-2"><Spinner label={t('checking')} /></div>}
        {(state.status === 'error' || (availability && availability.status !== 'configured')) && (
          <div className="mt-2"><Alert variant="warning" heading={t(availability?.status ?? 'availability_error')}>
            <Button size="sm" variant="ghost" onClick={refresh}>{t('retry')}</Button>
          </Alert></div>
        )}
        {historyBusy && <div className="mt-2"><Spinner label={t('history_loading')} /></div>}
        {historyNotice && <div className="mt-2"><Alert variant="warning" announcement="polite">{t(historyNotice)}</Alert></div>}
        {(starterConflict || draftChange) && <div ref={draftPrompt} tabIndex={-1} className="mt-2">
          <Alert heading={t('dashboard_draft_heading')} announcement="polite">
          <p>{t(starterConflict ? 'dashboard_draft_help' : 'draft_' + draftChange?.kind + '_help')}</p>
          {starterConflict && <p className="mt-1 font-semibold">{common(starterConflict)}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => {
              setStarterConflict(undefined)
              setDraftChange(undefined)
              composer.current?.focus()
            }}>
              {t('dashboard_keep_draft')}
            </Button>
            <Button variant="outline" size="sm" disabled={pending || historyBusy}
              onClick={() => {
                setDraftChange(undefined)
                if (starterConflict) {
                  resetChat(null)
                  prefill(common(starterConflict))
                } else draftChange?.apply()
              }}>
              {t(starterConflict ? 'dashboard_replace_draft' : 'draft_' + draftChange?.kind + '_confirm')}
            </Button>
          </div>
        </Alert></div>}
        {before && selected && <Button size="sm" variant="ghost" className="self-start" disabled={historyBusy || pending}
          onClick={() => openSaved(selected.id, before)}>{t('older_turns')}</Button>}
        {!turns.length && <div className="assistant-welcome grid justify-items-center gap-2 text-center">
          <span className="domain-mark grid size-14 place-items-center rounded-panel"><Icon name="assistant" className="size-8" /></span>
          <h2 className="mt-1 text-xl font-bold leading-tight sm:text-2xl">{t('welcome')}</h2>
          <p className="max-w-prose text-sm leading-relaxed text-muted">{t('welcome_note')}</p>
        </div>}
        <div role="log" aria-label={t('workspace')} aria-live="off" className={turns.length ? 'assistant-thread space-y-4 py-3' : ''}>
          {turns.map((turn, index) => (
            <div key={turn.id} ref={index === turns.length - 1 ? latestTurn : undefined} tabIndex={-1} className="grid min-w-0 gap-3">
              <div className="ms-auto max-w-[88%] rounded-panel rounded-ee-none bg-secondary-soft px-4 py-3 text-action-ink">
                <div className="mb-1 flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-bold">{t('you')}</span>
                  {turn.created_at && <time dateTime={turn.created_at} className="text-muted">
                    {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(turn.created_at))}
                  </time>}
                </div>
                <p className="text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere" dir="auto">{turn.question || t('withheld')}</p>
              </div>
              <AssistantAnswer id={turn.id} answer={turn.answer} reviewCitations={turn.review_citations}
                conversationId={selected?.id}
                speech={speechOutput} onListen={cancelDictation} />
              {turn.answer.persistence === 'not_saved' && <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
                <span>{t('not_saved')}</span>
                {turn.answer.save_retryable && turn.request && <Button size="sm" variant="outline" disabled={!canRequest}
                  onClick={() => void submit(undefined, turn)}>{t('retry_save')}</Button>}
              </div>}
            </div>
          ))}
          <div ref={latest} className="!m-0" aria-hidden="true" />
        </div>
        <form ref={dock} onSubmit={(event) => { void submit(event) }} className="assistant-composer-dock grid gap-1.5"
          data-thread={turns.length ? 'active' : 'empty'}>
          <p className="sr-only" role="status">{received && t(received)}</p>
          <div className="empty:hidden" role="status">
            {pending && <span className="flex items-center gap-2 text-sm text-muted"><Spinner decorative />{t('pending')}</span>}
            {notice && <Alert variant={notice === 'cancelled' ? 'info' : 'warning'}>{t(notice)}</Alert>}
            {retryAt && <p className="text-sm text-muted">{t('cooldown')}</p>}
            {(selected?.turn_count ?? turns.length) >= (selected ? 24 : sessionLimit) && <p className="text-sm text-muted">{t('session_limit')}</p>}
          </div>
          <VoiceInput key={'voice-' + (selected?.id ?? temporary)} speech={dictation} preferredLanguage={voiceLanguage}
            disabled={historyLocked || draft.length >= maxLength} onStart={startDictation}>
            {(microphone) => <div className="assistant-composer flex items-end gap-1 p-1">
              <label htmlFor="assistant-question" className="sr-only">{t('question')}</label>
              <textarea id="assistant-question" ref={composer} value={draft} placeholder={t('placeholder')}
                maxLength={maxLength} rows={2} readOnly={historyLocked} dir="auto"
                className="min-w-0 flex-1 rounded-control px-2.5 py-3 text-base leading-relaxed text-ink placeholder:text-muted"
                onChange={({ target }) => setDraft(target.value)}
                onCompositionStart={() => { composing.current = true }}
                onCompositionEnd={() => { composing.current = false }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !composing.current && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }
                }} />
              <div className="flex shrink-0 items-end gap-1 pb-0.5 pe-0.5">
                {microphone}
                {pending ? <Button size="sm" variant="outline" className="w-11 !px-0" aria-label={t('stop')} aria-describedby="assistant-stop-help"
                  title={t('stop')} onClick={() => { clearRequest(); setNotice('cancelled'); composer.current?.focus() }}>
                  <Icon name="stop" className="size-5" />
                </Button> : <Button size="sm" type="submit" className="w-11 !px-0" aria-label={sendLabel}
                  title={sendLabel} disabled={!canSend || !draft.trim() || draft.length > maxLength}>
                  <Icon name="send" className="size-5" />
                </Button>}
              </div>
            </div>}
          </VoiceInput>
          <p id="assistant-stop-help" className="sr-only">{t('stop_help')}</p>
          <AiAcknowledgment acknowledged={consent} acknowledge={acknowledge} />
          <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted empty:hidden">
            {farm && <span>{t('farm_on')}</span>}
            {turns.length > 0 && <Button size="sm" variant="ghost" onClick={() => {
              latestTurn.current?.focus({ preventScroll: true })
              latestTurn.current?.scrollIntoView?.({ block: 'start' })
            }}>{t('jump_latest')}</Button>}
            {turns.at(-1)?.answer.context?.crop && <Button size="sm" variant="ghost" disabled={historyLocked}
              aria-label={t('follow_up_label')} onClick={() => starter(t('follow_up'))}>{t('follow_up')}</Button>}
            {draft.length > 0 && <p className="ms-auto">{draft.length} / {maxLength}</p>}
          </div>
          <p id="assistant-playback-help" className="sr-only">{t('voice_gemini_help')}</p>
        </form>
        {!turns.length && <section aria-labelledby="assistant-starter-heading" className="assistant-starters">
          <h2 id="assistant-starter-heading" className="text-sm font-bold">{common('starter_title')}</h2>
          <ul className="mt-2 grid gap-1.5">
            {assistantStarters.map((key) => <li key={key}>
              <button className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control border border-line px-2.5 py-1.5 text-start text-sm font-medium text-ink hover:bg-secondary-soft disabled:opacity-60"
                type="button" disabled={historyLocked} onClick={() => starter(common(key))}>
                <span>{common(key)}</span><Icon name="forward" className="size-4 shrink-0 text-action-ink" />
              </button>
            </li>)}
          </ul>
        </section>}
      </section>
    </div>
  )
}

export function AssistantPage({ module }: { module: ModuleNavigationItem }) {
  const { t } = useLocale('assistant')
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const starterKey = readDashboardStarter(location.state)
  const user = auth.status === 'ready' ? auth.user : null
  const title = navigationText(module.path, module.name)
  useEffect(() => { document.title = title + ' | FutureCrop' }, [title])
  useEffect(() => {
    if (user && starterKey) void navigate({ pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: null })
  }, [location.hash, location.pathname, location.search, navigate, starterKey, user])
  return (
    <div data-domain="assistant" className="min-w-0">
      <BackToDashboard />
      <ModulePageIntro module={module} summary={t('module_scope')} />
      {user ? <AssistantConversation key={user.uid} user={user} starterKey={starterKey} />
        : auth.status === 'loading' ? <Spinner label={t('checking')} />
        : <Card surface="elevated">
            {auth.status === 'ready' ? <>
              <h2>{t('sign_in_heading')}</h2>
              <p className="mb-2 text-sm text-muted">{t('sign_in_message')}</p>
              <Link state={{ returnTo: '/assistant', assistantStarter: starterKey }} replace={!!starterKey}
                to="/login" className="inline-flex min-h-11 items-center font-semibold text-action-ink underline">{t('sign_in')}</Link>
            </> : <Alert variant="warning">{t('auth_unavailable')}</Alert>}
          </Card>}
    </div>
  )
}
