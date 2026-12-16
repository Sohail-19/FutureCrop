import { Icon } from '../../components/Icon'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { matchingVoices, playbackLanguage } from './assistantSpeech'
import type { SpeechLanguage } from './assistantSpeech'
import type { useSpeechPlayback } from './useSpeechPlayback'

export function VoiceOutput({ id, language, text, speech, cloud, onPlay }: {
  id: string
  language: SpeechLanguage
  text: string
  speech: ReturnType<typeof useSpeechPlayback>
  cloud: boolean
  onPlay: () => void
}) {
  const { t } = useLocale('assistant')
  const active = speech.playback?.id === id ? speech.playback : undefined
  const status = active?.status
  const playing = status === 'playing' || status === 'paused'
  const busy = playing || status === 'loading'
  const label = busy ? 'stop' : status === 'ended' ? 'voice_replay' : 'voice_listen'
  const help = cloud ? 'voice_cloud_help' : 'voice_playback_help'
  const voices = matchingVoices(speech.voices, playbackLanguage(language, text))
  return <div className="grid min-w-0 max-w-[70%] justify-items-end">
    <div className="flex flex-wrap justify-end gap-1">
      <Button variant="ghost" size="sm" aria-label={t(busy ? 'voice_stop' : status === 'ended' ? 'voice_replay' : 'voice_listen_label')}
        title={t(busy ? 'voice_stop' : help)}
        aria-describedby={busy ? undefined : cloud ? 'assistant-cloud-playback-help' : 'assistant-playback-help'}
        onClick={busy ? speech.stopCurrent : onPlay}>
        <Icon name={busy ? 'stop' : 'speaker'} className="size-4" />
        {t(label)}
      </Button>
      {playing && active?.canPause && <Button variant="ghost" size="sm" className="w-11 !px-0"
        aria-label={t(status === 'paused' ? 'voice_resume' : 'voice_pause')}
        title={t(status === 'paused' ? 'voice_resume' : 'voice_pause')} onClick={speech.togglePause}>
        <Icon name={status === 'paused' ? 'play' : 'pause'} className="size-4" />
      </Button>}
    </div>
    {!busy && (voices.length > 1 || (cloud && voices.length > 0) || !!speech.voiceChoices[language]) && <details className="text-xs text-muted">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold text-action-ink">{t('voice_choose')}</summary>
      <Select className="min-w-0 w-full text-xs" label={t('voice_choose')} value={speech.voiceChoices[language] ?? ''}
        options={[{ value: '', label: t('voice_auto') },
          ...voices.map((voice) => ({ value: voice.voiceURI,
            label: `${voice.name} (${voice.lang})` }))]}
        onChange={(event) => speech.chooseVoice(language, event.target.value)} />
    </details>}
    <p role="status" className="text-end text-xs text-muted empty:hidden">
      {status === 'loading' && t('voice_generating')}
      {status === 'error' && t('voice_playback_error')}
      {status === 'paused' && t('voice_paused')}
      {status === 'playing' && t(active?.source === 'device' ? 'voice_playing_device' : 'voice_playing')}
    </p>
  </div>
}
