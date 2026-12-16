import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { clickWorkspaceControl, expect, setAppearance, test } from './fixtures'
import { mockBrowserSession } from './profileFixtures'
import { apiOrigin, devOrigin, frontendDirectory } from './servers'
import { assistantAvailability, assistantQuestion, assistantReply } from '../tests/fixtures/assistant'
import english from '../src/i18n/locales/assistant.en.json' with { type: 'json' }
import hindi from '../src/i18n/locales/assistant.hi.json' with { type: 'json' }

type SimulatedSpeech = {
  starts: string[]
  aborted: number
  onDevice: boolean[]
  finished: number
  played: { language: string; voice: string | null; text: string; rate: number }[]
  stopped: number
  listening: boolean
  speaking: boolean
  delayed: (text: string) => void
  heard: (text: string) => void
  error: (error: string) => void
  speechEnd: () => void
  loadVoices: () => void
}

declare global {
  interface Window { assistantVoiceTest: SimulatedSpeech }
}

async function installSpeech(page: Page, available = true) {
  await page.addInitScript((enabled) => {
    const state: SimulatedSpeech = {
      starts: [], onDevice: [], aborted: 0, finished: 0, played: [], stopped: 0, listening: false, speaking: false,
      delayed: () => {}, heard: () => {}, error: () => {}, speechEnd: () => {}, loadVoices: () => {},
    }
    window.assistantVoiceTest = state
    class Recognition {
      lang = ''
      processLocally = false
      onstart: (() => void) | null = null
      onspeechend: (() => void) | null = null
      onresult: ((event: { results: unknown[]; resultIndex: number }) => void) | null = null
      onend: (() => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      start() {
        state.starts.push(this.lang)
        state.onDevice.push(this.processLocally)
        state.listening = true
        this.onstart?.()
        const delayed = this.onresult
        state.delayed = (text) => delayed?.({ resultIndex: 0,
          results: [Object.assign([{ transcript: text }], { isFinal: true })] })
        state.heard = (text) => {
          this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] })
          state.listening = false
          this.onend?.()
        }
        state.error = (error) => {
          state.listening = false
          this.onerror?.({ error })
        }
        state.speechEnd = () => this.onspeechend?.()
      }
      stop() { state.finished++ }
      abort() {
        state.aborted++
        state.listening = false
        this.onend?.()
      }
    }
    class Utterance {
      lang = ''
      voice: { voiceURI: string } | null = null
      rate = 1
      constructor(public text: string) {}
    }
    const voices = ['en-IN', 'hi-IN'].map((lang) => ({ lang, name: lang, voiceURI: lang, localService: true, default: true }))
    const synthesis = Object.assign(new EventTarget(), {
      paused: false,
      getVoices: () => [...voices],
      speak(utterance: Utterance) {
        state.speaking = true
        state.played.push({ language: utterance.lang, voice: utterance.voice?.voiceURI ?? null, text: utterance.text, rate: utterance.rate })
      },
      cancel() { state.stopped++; state.speaking = false },
      pause() { this.paused = true },
      resume() { this.paused = false },
    })
    state.loadVoices = () => {
      voices.push({ lang: 'en-IN', name: 'Enhanced Indian English', voiceURI: 'enhanced-en', localService: true, default: false })
      synthesis.dispatchEvent(new Event('voiceschanged'))
    }
    Object.defineProperties(window, {
      SpeechRecognition: { configurable: true, value: undefined },
      webkitSpeechRecognition: { configurable: true, value: enabled ? Recognition : undefined },
      SpeechSynthesisUtterance: { configurable: true, value: enabled ? Utterance : undefined },
      speechSynthesis: { configurable: true, value: enabled ? synthesis : undefined },
    })
  }, available)
}

const origin = apiOrigin + '/api/v1/assistant'
const headers = {
  'access-control-allow-origin': devOrigin, 'access-control-allow-methods': 'GET, POST',
  'access-control-allow-headers': 'authorization, content-type',
}

async function openAssistant(page: Page, speech = true) {
  await installSpeech(page, speech)
  await mockBrowserSession(page, true)
  const questions: { question: string; language: string }[] = []
  await page.route(origin + '/conversations', (route) => route.fulfill({ headers, json: { items: [], next_after: null } }))
  await page.route(origin + '/chat/status', (route) => route.fulfill({ headers, json: assistantAvailability }))
  await page.route(origin + '/chat', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    const request = route.request().postDataJSON()
    questions.push(request)
    const language = request.language === 'hi' ? 'hi' : 'en'
    return route.fulfill({ headers, json: assistantReply(language) })
  })
  await page.goto('/assistant')
  await expect(page.getByRole('textbox', { name: english.question })).toBeVisible()
  return questions
}

test('consented dictation preserves the draft, supports Hindi and Hinglish, and ignores cancelled results', async ({ page }) => {
  const questions = await openAssistant(page)
  const composer = page.getByRole('textbox', { name: english.question })
  await composer.fill('My draft:')
  await page.getByRole('button', { name: english.voice_input, exact: true }).click()
  await expect(page.getByText(english.voice_privacy)).toBeVisible()
  expect(await page.evaluate(() => window.assistantVoiceTest.starts)).toHaveLength(0)
  const language = page.getByRole('combobox', { name: english.voice_language })
  await language.selectOption('hi')
  await page.getByRole('button', { name: english.voice_allow }).press('Enter')
  await expect(page.getByText(english.voice_input_listening)).toBeVisible()
  await page.getByRole('button', { name: english.voice_finish }).click()
  await expect(page.getByText(english.voice_input_processing)).toBeVisible()
  await page.evaluate(() => window.assistantVoiceTest.heard('क्या कल बारिश होगी?'))
  await expect(composer).toHaveValue('My draft: क्या कल बारिश होगी?')
  await expect(composer).toBeFocused()
  await expect(page.getByText(english.voice_input_inserted)).toBeVisible()
  expect(questions).toHaveLength(0)

  await language.selectOption('hinglish')
  await expect(page.getByText(english.voice_hinglish_help)).toBeVisible()
  await page.getByRole('button', { name: english.voice_start }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByText(english.voice_input_stopped)).toBeVisible()
  await page.evaluate(() => window.assistantVoiceTest.delayed('discard this'))
  await expect(composer).toHaveValue('My draft: क्या कल बारिश होगी?')
  expect(await page.evaluate(() => window.assistantVoiceTest.starts)).toEqual(['hi-IN', 'hi-IN'])

  await language.selectOption('en')
  await page.getByRole('button', { name: english.voice_start }).click()
  await page.evaluate(() => window.assistantVoiceTest.error('not-allowed'))
  await expect(page.getByText(english.voice_input_denied)).toBeVisible()
  await composer.fill('An edited text question')
  await page.getByRole('checkbox', { name: english.consent }).click()
  await page.getByRole('button', { name: english.send }).click()
  await expect(page.getByText(assistantReply().claims[0].text)).toBeVisible()
  expect(questions.map(({ question }) => question)).toEqual(['An edited text question'])
})

test('unsupported browser speech capabilities leave typed chat and text answers usable', async ({ page }) => {
  const questions = await openAssistant(page, false)
  await expect(page.getByText(english.voice_unsupported)).toBeVisible()
  await expect(page.getByRole('button', { name: english.voice_input, exact: true })).toHaveCount(0)
  await page.getByRole('checkbox', { name: english.consent }).click()
  await page.getByRole('textbox', { name: english.question }).fill('A text-only question')
  await page.getByRole('button', { name: english.send }).click()
  await expect(page.getByText(assistantReply().claims[0].text)).toBeVisible()
  await expect(page.getByText(english.voice_playback_unsupported)).toBeVisible()
  await expect(page.getByRole('button', { name: english.voice_listen_label })).toHaveCount(0)
  expect(questions).toHaveLength(1)
})

test('Hindi and English speech playback is manual and stops on conversation and account changes', async ({ page }, info) => {
  const questions = await openAssistant(page)
  const mobile = info.project.name.startsWith('mobile-')
  const canCapture = process.env.FUTURECROP_CAPTURE_ASSISTANT_VOICE === '1' &&
    ['chromium', 'mobile-chromium'].includes(info.project.name)
  for (const language of ['en', 'hi'] as const) {
    const hi = language === 'hi'
    const labels = hi ? hindi : english
    if (hi) await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
    const appearance = mobile ? hi ? 'light' : 'dark' : hi ? 'dark' : 'light'
    await setAppearance(page.getByRole('switch', { name: hi ? 'गहरा मोड' : 'Dark mode' }), appearance)
    const acknowledgment = page.getByRole('checkbox', { name: labels.consent })
    if (hi) await expect(acknowledgment).toBeChecked()
    else await acknowledgment.click()
    const composer = page.getByRole('textbox', { name: labels.question })
    await page.getByRole('combobox', { name: labels.language }).selectOption(language)
    await composer.fill(assistantQuestion[language])
    await page.getByRole('button', { name: labels.send }).click()
    await expect(page.getByText(assistantReply(language).claims[0].text)).toBeVisible()
    const before = await page.evaluate(() => window.assistantVoiceTest.played.length)
    expect(before).toBe(hi ? 1 : 0)
    await page.getByRole('button', { name: labels.voice_listen_label }).click()
    await expect(page.getByText(labels.voice_playing_device)).toBeVisible()
    const played = await page.evaluate(() => window.assistantVoiceTest.played.at(-1))
    expect(played?.language).toBe(hi ? 'hi-IN' : 'en-IN')
    expect(played?.voice).toBe(played?.language)
    expect(played?.text).not.toMatch(/https|src-/)
    await page.getByRole('button', { name: labels.voice_pause }).click()
    await expect(page.getByText(labels.voice_paused)).toBeVisible()
    await page.getByRole('button', { name: labels.voice_resume }).click()
    await expect(page.getByText(labels.voice_playing_device)).toBeVisible()

    if (canCapture) {
      const directory = join(frontendDirectory, 'test-results', 'phase-13.4-review')
      await mkdir(directory, { recursive: true })
      await expect(page.locator('html')).toHaveAttribute('data-theme', appearance)
      await composer.fill(hi ? 'कल की बारिश के बारे में भी बताइए।' : 'Can you also check tomorrow’s rainfall?')
      await page.getByRole('button', { name: labels.voice_input, exact: true }).click()
      await page.evaluate(() => window.scrollTo(0, 0))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
      await page.screenshot({ path: join(directory, `${mobile ? 'mobile' : 'desktop'}-${language}-${appearance}.png`),
        animations: 'disabled', fullPage: true })
    }
    if (!hi) await page.getByRole('button', { name: labels.new }).click()
  }
  // The English playback stopped when the conversation changed. Hindi playback stops on account changes.
  expect(await page.evaluate(() => window.assistantVoiceTest.stopped)).toBe(1)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'second-user' })))
  await expect(page.getByRole('button', { name: hindi.voice_listen_label })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.assistantVoiceTest.stopped)).toBe(2)
  await page.getByRole('button', { name: hindi.voice_input, exact: true }).click()
  await page.getByRole('button', { name: hindi.voice_allow }).click()
  await expect(page.getByText(hindi.voice_input_listening)).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: null })))
  await expect(page.getByRole('heading', { name: hindi.sign_in_heading })).toBeVisible()
  expect(await page.evaluate(() => window.assistantVoiceTest.listening)).toBe(false)
  await page.evaluate(() => window.assistantVoiceTest.delayed('former account transcript'))
  expect(questions).toHaveLength(2)
})

test('only one Assistant answer plays at a time and leaving the workspace stops it', async ({ page }) => {
  await openAssistant(page)
  await page.getByRole('checkbox', { name: english.consent }).click()
  const composer = page.getByRole('textbox', { name: english.question })
  for (const question of ['First question', 'Second question']) {
    await composer.fill(question)
    await page.getByRole('button', { name: english.send }).click()
    await expect(page.getByText(question, { exact: true })).toBeVisible()
  }
  const listen = page.getByRole('button', { name: english.voice_listen_label })
  await expect(listen).toHaveCount(2)
  await listen.first().click()
  await listen.click()
  await expect(page.getByRole('button', { name: english.voice_stop })).toHaveCount(1)
  expect(await page.evaluate(() => window.assistantVoiceTest.stopped)).toBe(1)
  await page.getByRole('link', { name: 'Back to Dashboard' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect.poll(() => page.evaluate(() => window.assistantVoiceTest.speaking)).toBe(false)
  await expect.poll(() => page.evaluate(() => window.assistantVoiceTest.stopped)).toBe(2)
})


test('Brave recognition service errors preserve the draft and allow on-device retry', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'brave', { configurable: true, value: {} }))
  const questions = await openAssistant(page)
  const composer = page.getByRole('textbox', { name: english.question })
  await composer.fill('My field:')
  await page.getByRole('button', { name: english.voice_input, exact: true }).click()
  await page.getByRole('button', { name: english.voice_allow }).click()
  await page.evaluate(() => window.assistantVoiceTest.error('network'))
  await expect(page.getByText(english.voice_input_network)).toBeVisible()
  await expect(page.getByText(english.voice_device_fallback)).toBeVisible()
  await expect(composer).toHaveValue('My field:')
  await page.getByRole('button', { name: english.voice_retry }).click()
  await expect(page.getByText(english.voice_input_listening)).toBeVisible()
  await page.evaluate(() => window.assistantVoiceTest.heard('will it rain?'))
  await expect(composer).toHaveValue('My field: will it rain?')
  expect(await page.evaluate(() => window.assistantVoiceTest.onDevice)).toEqual([true, true])
  expect(questions).toHaveLength(0)
})

test('speech voices loaded asynchronously can be selected for the answer', async ({ page }) => {
  await openAssistant(page)
  await page.getByRole('checkbox', { name: english.consent }).check()
  const composer = page.getByRole('textbox', { name: english.question })
  await composer.fill('What should I know about crop water use?')
  await composer.press('Enter')
  await expect(page.getByRole('button', { name: english.voice_listen_label })).toBeVisible()
  await page.evaluate(() => window.assistantVoiceTest.loadVoices())
  await page.locator('summary').filter({ hasText: english.voice_choose }).click()
  await page.getByRole('combobox', { name: english.voice_choose }).selectOption('enhanced-en')
  await page.getByRole('button', { name: english.voice_listen_label }).click()
  const utterance = await page.evaluate(() => window.assistantVoiceTest.played[0])
  expect(utterance.voice).toBe('enhanced-en')
  expect(utterance.rate).toBe(0.95)
})
