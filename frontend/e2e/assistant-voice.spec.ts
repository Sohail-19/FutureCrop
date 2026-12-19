import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { clickWorkspaceControl, expect, setAppearance, test } from './fixtures'
import { mockBrowserSession } from './profileFixtures'
import { apiOrigin, devOrigin, frontendDirectory } from './servers'
import { assistantAvailability, assistantQuestion, assistantReply } from '../tests/fixtures/assistant'
import english from '../src/i18n/locales/assistant.en.json' with { type: 'json' }
import hindi from '../src/i18n/locales/assistant.hi.json' with { type: 'json' }
import commonEnglish from '../src/i18n/locales/common.en.json' with { type: 'json' }
import commonHindi from '../src/i18n/locales/common.hi.json' with { type: 'json' }

type SimulatedSpeech = {
  starts: string[]
  aborted: number
  onDevice: boolean[]
  finished: number
  narrationRequests: { narration_id?: string; conversation_id?: string; turn_id?: string; privacy_acknowledged: true }[]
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
      starts: [], onDevice: [], aborted: 0, finished: 0, narrationRequests: [], stopped: 0, listening: false, speaking: false,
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
    class AudioFixture {
      onended: (() => void) | null = null
      onerror: (() => void) | null = null
      src = ''
      async play() { state.speaking = true }
      pause() { state.speaking = false; state.stopped++ }
      removeAttribute() { this.src = '' }
    }
    Object.defineProperties(window, {
      Audio: { configurable: true, value: AudioFixture },
      SpeechRecognition: { configurable: true, value: undefined },
      webkitSpeechRecognition: { configurable: true, value: enabled ? Recognition : undefined },
      SpeechSynthesisUtterance: { configurable: true, value: undefined },
      speechSynthesis: { configurable: true, value: undefined },
    })
  }, available)
}

const origin = apiOrigin + '/api/v1/assistant'
const headers = {
  'access-control-allow-origin': devOrigin, 'access-control-allow-methods': 'GET, POST',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-expose-headers': 'x-assistant-error, retry-after',
}

async function openAssistant(page: Page, speech = true) {
  await installSpeech(page, speech)
  await mockBrowserSession(page, true)
  const questions: { question: string; language: string }[] = []
  let turn = 0
  await page.route(origin + '/conversations', (route) => route.fulfill({ headers, json: { items: [], next_after: null } }))
  await page.route(origin + '/chat/status', (route) => route.fulfill({ headers, json: assistantAvailability }))
  await page.route(origin + '/chat/speech', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    await page.evaluate((body) => window.assistantVoiceTest.narrationRequests.push(body), route.request().postDataJSON())
    return route.fulfill({ headers, json: { audio_base64: 'UklGRjQAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YRAAAAAAAAAAAAAAAAAAAAAAAAAA' } })
  })
  await page.route(origin + '/chat', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    const request = route.request().postDataJSON()
    questions.push(request)
    const language = request.language === 'hi' ? 'hi' : 'en'
    turn++
    const narration_id = `00000000-0000-4000-8000-${String(turn).padStart(12, '0')}`
    return route.fulfill({ headers, json: { ...assistantReply(language), narration_id } })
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
  await page.getByRole('checkbox', { name: commonEnglish.ai_acknowledge }).click()
  await page.getByRole('button', { name: english.send }).click()
  await expect(page.getByText(assistantReply().claims[0].text)).toBeVisible()
  expect(questions.map(({ question }) => question)).toEqual(['An edited text question'])
})

test('unsupported browser speech capabilities leave typed chat and text answers usable', async ({ page }) => {
  const questions = await openAssistant(page, false)
  await expect(page.getByText(english.voice_unsupported)).toBeVisible()
  await expect(page.getByRole('button', { name: english.voice_input, exact: true })).toHaveCount(0)
  await page.getByRole('checkbox', { name: commonEnglish.ai_acknowledge }).click()
  await page.getByRole('textbox', { name: english.question }).fill('A text-only question')
  await page.getByRole('button', { name: english.send }).click()
  await expect(page.getByText(assistantReply().claims[0].text)).toBeVisible()
  await expect(page.getByText(english.voice_provider)).toBeVisible()
  await expect(page.getByRole('button', { name: english.voice_listen_label })).toBeVisible()
  await page.getByRole('button', { name: english.voice_listen_label }).click()
  await expect(page.getByRole('button', { name: english.voice_pause })).toBeVisible()
  expect(await page.evaluate(() => window.assistantVoiceTest.narrationRequests)).toHaveLength(1)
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
    const acknowledgment = page.getByRole('checkbox', { name: hi ? commonHindi.ai_acknowledge : commonEnglish.ai_acknowledge })
    if (hi) await expect(acknowledgment).toBeChecked()
    else await acknowledgment.click()
    const composer = page.getByRole('textbox', { name: labels.question })
    await page.getByRole('combobox', { name: labels.language }).selectOption(language)
    await composer.fill(assistantQuestion[language])
    await page.getByRole('button', { name: labels.send }).click()
    await expect(page.getByText(assistantReply(language).claims[0].text)).toBeVisible()
    const before = (await page.evaluate(() => window.assistantVoiceTest.narrationRequests)).length
    expect(before).toBe(hi ? 1 : 0)
    const answer = page.getByRole('article').filter({ hasText: assistantReply(language).claims[0].text })
    await answer.getByRole('button', { name: labels.voice_listen_label }).click()
    await expect(answer.getByRole('button', { name: labels.voice_pause }).last()).toBeVisible()
    const request = await page.evaluate(() => window.assistantVoiceTest.narrationRequests.at(-1))
    expect(request?.privacy_acknowledged).toBe(true)
    expect(Object.keys(request ?? {}).sort()).toEqual(['narration_id', 'privacy_acknowledged'])
    expect((await page.evaluate(() => window.assistantVoiceTest.narrationRequests)).length).toBe(before + 1)
    const pause = answer.getByRole('button', { name: labels.voice_pause }).last()
    await pause.click()
    await expect(page.getByText(labels.voice_paused)).toBeVisible()
    await answer.getByRole('button', { name: labels.voice_resume }).click()
    await expect(answer.getByRole('button', { name: labels.voice_pause }).last()).toBeVisible()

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
    if (!hi) {
      if (mobile) await page.getByRole('button', { name: labels.show_history }).click()
      await page.getByRole('button', { name: labels.new_saved }).click()
      await expect.poll(() => page.evaluate(() => window.assistantVoiceTest.speaking)).toBe(false)
    }
  }
  // The English playback stopped when the conversation changed. Hindi playback stops on account changes.
  const stopsBeforeAccountChange = await page.evaluate(() => window.assistantVoiceTest.stopped)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'second-user' })))
  await expect(page.getByRole('button', { name: hindi.voice_listen_label })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.assistantVoiceTest.stopped)).toBeGreaterThan(stopsBeforeAccountChange)
  await expect.poll(() => page.evaluate(() => window.assistantVoiceTest.speaking)).toBe(false)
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
  await page.getByRole('checkbox', { name: commonEnglish.ai_acknowledge }).click()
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

test('Gemini narration failure does not fall back to device speech', async ({ page }) => {
  await installSpeech(page)
  await mockBrowserSession(page, true)
  await page.route(origin + '/conversations', (route) => route.fulfill({ headers, json: { items: [], next_after: null } }))
  await page.route(origin + '/chat/status', (route) => route.fulfill({ headers, json: assistantAvailability }))
  await page.route(origin + '/chat', (route) => route.fulfill({ headers, json: { ...assistantReply(), narration_id: '00000000-0000-4000-8000-000000000001' } }))
  await page.route(origin + '/chat/speech', (route) => route.fulfill({ status: 429,
    headers: { ...headers, 'retry-after': '30', 'x-assistant-error': 'provider-quota' }, json: {} }))
  await page.goto('/assistant')
  await page.getByRole('checkbox', { name: commonEnglish.ai_acknowledge }).click()
  await page.getByRole('textbox', { name: english.question }).fill('What does soil testing show?')
  await page.getByRole('button', { name: english.send }).click()
  await page.getByRole('button', { name: english.voice_listen_label }).click()
  await expect(page.getByText(english.voice_error_quota)).toBeVisible()
  expect(await page.evaluate(() => window.assistantVoiceTest.narrationRequests)).toHaveLength(0)
  expect(await page.evaluate(() => window.speechSynthesis)).toBeUndefined()
})
