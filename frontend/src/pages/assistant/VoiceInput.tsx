import { useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from '../../components/Icon'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { useLocale } from '../../i18n/useLocale'
import { isBraveBrowser } from './assistantSpeech'
import type { SpeechLanguage } from './assistantSpeech'
import type { useSpeechInput } from './useSpeechInput'

const languages = ['en', 'hi', 'hinglish'] as const

export function VoiceInput({ speech, preferredLanguage, disabled, onStart, children }: {
  speech: ReturnType<typeof useSpeechInput>
  preferredLanguage: SpeechLanguage
  disabled: boolean
  onStart: (language: SpeechLanguage) => void
  children: (microphone: ReactNode) => ReactNode
}) {
  const { t } = useLocale('assistant')
  const [open, setOpen] = useState(false)
  const [consented, setConsented] = useState(false)
  const [override, setOverride] = useState<SpeechLanguage>()
  const selected = override ?? preferredLanguage
  const brave = isBraveBrowser()
  const retry = ['network', 'service_unavailable', 'language_unavailable', 'denied', 'microphone', 'timeout', 'error', 'no_speech']
    .some((notice) => notice === speech.notice)

  if (!speech.supported) return <>
    {children(null)}
    <p className="text-xs leading-relaxed text-muted">{t('voice_unsupported')}</p>
  </>

  return <>
    {children(<Button variant={open || speech.active ? 'secondary' : 'ghost'} size="sm" className="w-11 !px-0"
      aria-label={t('voice_input')} title={t('voice_input')} aria-expanded={open} aria-controls="assistant-dictation"
      aria-describedby={speech.notice ? 'assistant-dictation-status' : undefined}
      onClick={() => {
        if (open) speech.cancel()
        setOpen(!open)
      }}>
      <Icon name="microphone" className="size-5" />
    </Button>)}
    <p id="assistant-dictation-status" role="status" className="text-xs leading-relaxed text-muted empty:hidden">
      {speech.notice && t('voice_input_' + speech.notice)}
    </p>
    <div id="assistant-dictation" hidden={!open}
      className="space-y-2 rounded-control border border-line bg-surface p-3">
      <p id="assistant-voice-privacy" className="text-xs leading-relaxed text-muted">{t('voice_privacy')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Select label={t('voice_language')} disabled={speech.active || disabled} value={selected}
          options={languages.map((language) => ({ value: language, label: t(language) }))}
          onChange={(event) => setOverride(languages.find((language) => language === event.target.value))} />
        <Button size="sm" variant="secondary" disabled={!speech.active && disabled}
          aria-disabled={speech.active && speech.notice !== 'listening' || undefined}
          aria-describedby="assistant-voice-privacy"
          onClick={() => {
            if (speech.active) {
              if (speech.notice === 'listening') speech.finish()
            } else {
              setConsented(true)
              onStart(selected)
            }
          }}>
          <Icon name={speech.active ? 'stop' : 'microphone'} className="size-4" />
          {t(speech.active ? 'voice_finish' : retry ? 'voice_retry' : consented ? 'voice_start' : 'voice_allow')}
        </Button>
        {speech.active && <Button size="sm" variant="ghost" onClick={speech.cancel}>{t('voice_cancel')}</Button>}
      </div>
      {brave && (selected !== 'en' || retry) && <p className="text-xs leading-relaxed text-muted">
        {t('voice_brave')}{' '}
        <a href="https://support.brave.app/hc/en-us/articles/50829032655757-What-is-on-device-speech-recognition"
          target="_blank" rel="noreferrer" className="font-semibold text-action-ink underline">{t('voice_brave_help')}</a>
      </p>}
      {retry && <p className="text-xs leading-relaxed text-muted">{t('voice_device_fallback')}</p>}
      {selected === 'hinglish' && <p className="text-xs leading-relaxed text-muted">{t('voice_hinglish_help')}</p>}
    </div>
  </>
}
