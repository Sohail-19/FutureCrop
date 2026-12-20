import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { getAssistantSpeech } from '../../api/assistant'
import type { ApiError } from '../../api/errors'

type AnswerReference = { narration_id: string } | { conversation_id: string; turn_id: string }
type Playback = {
  id: string
  status: 'loading' | 'playing' | 'paused' | 'ended' | 'error'
  reason?: 'quota' | 'rate_limit' | 'connection' | 'unavailable' | 'configuration' | 'authentication' | 'storage' | 'response' | 'content_limit'
  retryAt?: number
}
type Job = { controller: AbortController; cleanup?: () => void; pause?: (paused: boolean) => void | Promise<void> }

function failure(error: unknown): Playback['reason'] {
  const api = error as ApiError
  if (api?.status === 429) return api.assistantError === 'provider-quota' ? 'quota' : 'rate_limit'
  if (api?.assistantError === 'speech-content-limit') return 'content_limit'
  if (api?.assistantError === 'history-unavailable') return 'storage'
  if (api?.assistantError === 'provider-configuration') return 'configuration'
  if (api?.assistantError === 'provider-response' || api?.kind === 'invalid_response') return 'response'
  if (api?.kind === 'network' || api?.kind === 'timeout') return 'connection'
  if (api?.kind === 'authentication' || api?.status === 401 || api?.status === 403) return 'authentication'
  if (api?.status === 504) return 'connection'
  return 'unavailable'
}

export function useSpeechPlayback(getIdToken: () => Promise<string>, acknowledged: boolean) {
  const [playback, setPlayback] = useState<Playback>()
  const active = useRef<Job | null>(null)
  const cache = useRef(new Map<string, Blob>())
  const retryAt = useRef(0)
  const retryReason = useRef<Playback['reason']>('quota')

  const release = useCallback(() => {
    const job = active.current
    active.current = null
    job?.controller.abort()
    job?.cleanup?.()
  }, [])

  const stop = useCallback(() => {
    release()
    setPlayback(undefined)
  }, [release])

  useLayoutEffect(() => {
    const audioCache = cache.current
    return () => {
      release()
      audioCache.clear()
    }
  }, [release])

  function play(id: string, answer: AnswerReference) {
    if (!acknowledged) return
    release()
    const job: Job = { controller: new AbortController() }
    active.current = job
    const current = () => active.current === job
    const fail = (reason: Playback['reason'], until?: number) => {
      if (!current()) return
      release()
      setPlayback({ id, status: 'error', reason, retryAt: until })
    }
    const cacheKey = 'narration_id' in answer ? answer.narration_id : answer.conversation_id + ':' + answer.turn_id
    async function start() {
      setPlayback({ id, status: 'loading' })
      try {
        let file = cache.current.get(cacheKey)
        if (!file) {
          if (Date.now() < retryAt.current) return fail(retryReason.current, retryAt.current)
          file = await getAssistantSpeech(answer, getIdToken, job.controller.signal)
        }
        if (!current()) return
        const audio = new Audio()
        const url = URL.createObjectURL(file)
        job.cleanup = () => {
          audio.onended = audio.onerror = null
          audio.pause()
          audio.removeAttribute('src')
          URL.revokeObjectURL(url)
        }
        audio.onended = () => {
          if (!current()) return
          release()
          setPlayback({ id, status: 'ended' })
        }
        audio.onerror = () => {
          if (current()) cache.current.delete(cacheKey)
          fail('response')
        }
        audio.src = url
        await audio.play()
        if (!current()) return
        cache.current.delete(cacheKey)
        cache.current.set(cacheKey, file)
        while (cache.current.size > 3) cache.current.delete(cache.current.keys().next().value!)
        job.pause = (paused) => paused ? audio.pause() : audio.play()
        setPlayback({ id, status: 'playing' })
      } catch (error) {
        if (!current()) return
        cache.current.delete(cacheKey)
        const reason = failure(error)
        const until = (error as ApiError)?.retryAt
          ?? ((reason === 'quota' || reason === 'rate_limit') ? Date.now() + 60_000 : undefined)
        if (until) {
          retryAt.current = Math.max(retryAt.current, until)
          retryReason.current = reason
        }
        fail(reason, until)
      }
    }
    void start()
  }

  async function togglePause() {
    const job = active.current
    if (!job?.pause || !playback || (playback.status !== 'playing' && playback.status !== 'paused')) return
    const paused = playback.status === 'playing'
    try {
      await job.pause(paused)
      if (active.current === job) setPlayback({ ...playback, status: paused ? 'paused' : 'playing' })
    } catch {
      if (active.current === job) {
        release()
        setPlayback({ id: playback.id, status: 'error', reason: 'unavailable' })
      }
    }
  }

  function stopCurrent() {
    release()
    setPlayback((previous) => previous && previous.status !== 'loading' ? { ...previous, status: 'ended' } : undefined)
  }

  return { playback, play, stop, stopCurrent, togglePause, acknowledged }
}
