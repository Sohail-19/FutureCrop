import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icon'
import { Button } from '../../components/ui/Button'
import { useLocale } from '../../i18n/useLocale'
import type { useSpeechPlayback } from './useSpeechPlayback'

export function VoiceOutput({ id, speech, onPlay }: {
  id: string
  speech: ReturnType<typeof useSpeechPlayback>
  onPlay: () => void
}) {
  const { t } = useLocale('assistant')
  const [now, refresh] = useState(0)
  const active = speech.playback?.id === id ? speech.playback : undefined
  useEffect(() => {
    if (!active?.retryAt) return
    let timer = 0
    const check = () => {
      const current = Date.now()
      if (current >= active.retryAt!) refresh(current)
      else timer = window.setTimeout(check, Math.min(250, active.retryAt! - current))
    }
    timer = window.setTimeout(check, 0)
    return () => window.clearTimeout(timer)
  }, [active?.retryAt])
  const busy = active?.status === 'loading' || active?.status === 'playing' || active?.status === 'paused'
  const retryWait = active?.retryAt && active.retryAt > (now || 0)
  const label = busy ? 'voice_stop' : active?.status === 'ended' ? 'voice_replay' : active?.status === 'error' ? 'voice_retry' : 'voice_listen_label'
  return <div className="grid justify-items-end">
    <p className="text-xs font-semibold text-muted">{t('voice_provider')}</p>
    <div className="flex flex-wrap justify-end gap-1">
      <Button variant="ghost" size="sm" aria-label={t(label)} title={t(label)}
        disabled={!!retryWait && (active?.reason === 'quota' || active?.reason === 'rate_limit')}
        onClick={busy ? speech.stopCurrent : onPlay}>
        <Icon name={busy ? 'stop' : active?.status === 'error' ? 'info' : 'speaker'} className="size-4" />
        {t(active?.status === 'loading' ? 'voice_generating' : label)}
      </Button>
      {active?.status === 'playing' || active?.status === 'paused' ? <Button variant="ghost" size="sm" className="w-11 !px-0"
        aria-label={t(active.status === 'paused' ? 'voice_resume' : 'voice_pause')}
        onClick={speech.togglePause}><Icon name={active.status === 'paused' ? 'play' : 'pause'} className="size-4" /></Button> : null}
    </div>
    {active?.status === 'error' && <p role="status" className="max-w-56 text-end text-xs text-muted">
      {t('voice_error_' + active.reason)}
    </p>}
    {active?.status === 'paused' && <p role="status" className="text-xs text-muted">{t('voice_paused')}</p>}
  </div>
}
