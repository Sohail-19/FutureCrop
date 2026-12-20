import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { clickWorkspaceControl, expect, setAppearance, test } from './fixtures'
import { mockBrowserSession } from './profileFixtures'
import { apiOrigin, devOrigin, frontendDirectory } from './servers'
import { isEvidenceList } from '../src/api/moduleEvidence'
import type { ChatReply, ConversationSummary, SavedTurn } from '../src/api/assistant'
import { assistantAvailability, irrigationQuestion, irrigationReply, sampleChatTime, savedWheatReply } from '../tests/fixtures/assistant'

const base = apiOrigin + '/api/v1/assistant'
const headers = {
  'access-control-allow-origin': devOrigin,
  'access-control-allow-methods': 'GET,POST,PATCH,DELETE',
  'access-control-allow-headers': 'authorization,content-type',
}
const messages = {
  en: ['I grow wheat in Punjab.', 'What soil is suitable for it?'],
  hi: ['मैं पंजाब में गेहूँ उगाता हूँ।', 'इसके लिए कैसी मिट्टी अच्छी है?'],
}

function seed(language: 'en' | 'hi') {
  const answer = savedWheatReply(language)
  const context = { ...answer, status: 'context_updated', claims: [], citations: [],
    message: language === 'hi' ? 'ठीक है। आप इस फसल के बारे में क्या जानना चाहते हैं?' : 'Got it. What would you like to know about this crop?' } satisfies ChatReply
  const summary: ConversationSummary = { id: randomUUID(), title: answer.conversation_title ?? null,
    turn_count: 2, created_at: sampleChatTime, updated_at: sampleChatTime }
  const turns: SavedTurn[] = messages[language].map((question, index) => ({
    id: randomUUID(), question, answer: index ? answer : context, created_at: sampleChatTime, review_citations: [],
  }))
  return { summary, turns }
}

async function control(page: Page, withHistory = false, weatherReply = irrigationReply()) {
  await mockBrowserSession(page, true)
  const chats = withHistory ? [seed('en'), seed('hi')] : []
  const requests: Record<string, unknown>[] = []
  let historyReads = 0
  await page.route(base + '/chat/status', (route) => route.fulfill({ json: assistantAvailability, headers }))
  await page.route(base + '/conversations**', async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    const owned = req.headers().authorization === 'Bearer browser.fixture.token'
    expect(req.headers().authorization).toMatch(/^Bearer browser\.fixture\.(token|second)$/)
    const path = new URL(req.url()).pathname
    const id = path.split('/').at(-1)
    if (id === 'conversations' && req.method() === 'GET') {
      historyReads++
      return route.fulfill({ json: { items: owned ? chats.map(({ summary }) => summary) : [], next_after: null }, headers })
    }
    if (id === 'conversations' && req.method() === 'POST' && owned) {
      const summary = { id: randomUUID(), title: null, turn_count: 0, created_at: sampleChatTime, updated_at: sampleChatTime }
      chats.unshift({ summary, turns: [] })
      return route.fulfill({ status: 201, json: summary, headers })
    }
    const row = owned ? chats.find(({ summary }) => summary.id === id) : undefined
    if (!row) return route.fulfill({ status: 404, json: {}, headers })
    if (req.method() === 'GET') {
      historyReads++
      return route.fulfill({ json: { conversation: row.summary, turns: row.turns, next_before: null }, headers })
    }
    if (req.method() === 'PATCH') {
      row.summary.title = req.postDataJSON().title
      return route.fulfill({ json: row.summary, headers })
    }
    if (req.method() === 'DELETE') {
      chats.splice(chats.indexOf(row), 1)
      return route.fulfill({ json: { deleted: true }, headers })
    }
    return route.fulfill({ status: 405, json: {}, headers })
  })
  await page.route(base + '/chat', (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    const body = req.postDataJSON()
    requests.push(body)
    const answer = body.question === irrigationQuestion
      ? { ...weatherReply, persistence: 'saved' as const, conversation_title: 'Patna irrigation' }
      : savedWheatReply(body.language === 'hi' ? 'hi' : 'en')
    const row = chats.find(({ summary }) => summary.id === body.conversation_id)
    if (row) {
      const turn: SavedTurn = { id: body.client_request_id, question: body.question, answer, created_at: sampleChatTime, review_citations: [] }
      row.turns.push(turn)
      row.summary.title = answer.conversation_title ?? row.summary.title
      row.summary.turn_count = row.turns.length
    }
    return route.fulfill({ json: row ? answer : { ...answer, persistence: 'temporary', context: null }, headers })
  })
  return { chats, requests, historyReads: () => historyReads }
}

async function openHistory(page: Page, name: string) {
  await expect(page.locator('[aria-controls=assistant-history]')).toBeAttached()
  const disclosure = page.getByRole('button', { name, exact: true })
  if (await disclosure.isVisible()) {
    await disclosure.focus()
    await disclosure.press('Enter')
    await expect(page.locator('[aria-controls=assistant-history]')).toHaveAttribute('aria-expanded', 'true')
  }
}

test('private history supports explicit saves, refresh, rename, account isolation, delete and temporary chat', async ({ page }) => {
  const fixture = await control(page)
  await page.goto('/assistant')
  await openHistory(page, 'Show history')
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible()
  await expect(page.getByText('No saved conversations yet.')).toBeVisible()
  await page.getByRole('button', { name: 'New saved chat' }).click()
  await expect(page.getByText('Saved to your private account')).toBeVisible()
  await openHistory(page, 'Show history')
  await page.getByRole('checkbox', { name: 'Use my farm context' }).check()
  await page.getByRole('checkbox', { name: /18 or older/ }).click()
  await page.getByRole('textbox', { name: 'Your question' }).fill(messages.en[1])
  await page.getByRole('button', { name: 'Send question' }).click()
  await expect(page.getByText(savedWheatReply('en').claims[0].text)).toBeVisible()
  expect(fixture.requests[0]).toMatchObject({ conversation_id: fixture.chats[0].summary.id, use_farm_context: true })
  await expect(page.getByText('From your farm profile')).toBeVisible()
  await page.reload()
  await openHistory(page, 'Show history')
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible()
  await page.getByRole('button', { name: 'Wheat in Punjab', exact: true }).click()
  await expect(page.getByText(messages.en[1])).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /18 or older/ })).toBeChecked()
  await openHistory(page, 'Show history')
  await page.getByRole('button', { name: 'Options for Wheat in Punjab' }).click()
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Conversation title' }).fill('Punjab wheat notes')
  await page.getByRole('button', { name: 'Save title' }).click()
  await expect(page.getByRole('button', { name: 'Punjab wheat notes', exact: true })).toBeVisible()

  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'second-fixture-user' })))
  await openHistory(page, 'Show history')
  await expect(page.getByText('No saved conversations yet.')).toBeVisible()
  await expect(page.getByText(messages.en[1])).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /18 or older/ })).not.toBeChecked()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-auth-change', { detail: 'browser-fixture' })))
  await openHistory(page, 'Show history')
  await page.getByRole('button', { name: 'Punjab wheat notes', exact: true }).click()
  await expect(page.getByText(messages.en[1])).toBeVisible()
  await openHistory(page, 'Show history')
  await page.getByRole('button', { name: 'Options for Punjab wheat notes' }).click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete conversation', exact: true }).click()
  await expect(page.getByText(messages.en[1])).toHaveCount(0)
  await openHistory(page, 'Show history')
  await expect(page.getByText('No saved conversations yet.')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /18 or older/ })).toBeChecked()
  await page.getByRole('textbox', { name: 'Your question' }).fill('What is reference evapotranspiration?')
  await page.getByRole('button', { name: 'Send question' }).click()
  await expect(page.getByText(savedWheatReply('en').claims[0].text)).toBeVisible()
  expect(fixture.requests[1].conversation_id).toBeUndefined()
  expect(fixture.requests[1]).toMatchObject({ use_farm_context: false })
  expect(fixture.chats).toHaveLength(0)
})

test('review populated history, follow-up, citations and context across language and theme changes', async ({ page }, info) => {
  const fixture = await control(page, true)
  await page.goto('/assistant')
  const mobile = info.project.name.startsWith('mobile-')
  await openHistory(page, 'Show history')
  for (const language of ['en', 'hi'] as const) {
    if (language === 'hi') {
      const reads = fixture.historyReads()
      await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
      await expect(page.getByRole('heading', { name: 'बातचीत', exact: true })).toBeVisible()
      expect(fixture.historyReads()).toBe(reads)
    }
    const hi = language === 'hi'
    const appearance = mobile ? hi ? 'light' : 'dark' : hi ? 'dark' : 'light'
    await page.getByRole('button', { name: savedWheatReply(language).conversation_title!, exact: true }).click()
    if (hi) await page.getByRole('button', { name: 'मसौदा हटाएँ और आगे बढ़ें' }).click()
    await expect(page.getByText(messages[language][1])).toBeVisible()
    const composer = page.getByRole('textbox', { name: hi ? 'आपका प्रश्न' : 'Your question' })
    const draft = hi ? 'इसमें आगे क्या जाँचूँ?' : 'What should I check next?'
    await composer.fill(draft)
    await page.getByRole('combobox', { name: hi ? 'उत्तर की भाषा' : 'Answer language' }).selectOption(language)
    await openHistory(page, hi ? 'बातचीत दिखाएँ' : 'Show history')
    await page.getByRole('checkbox', { name: hi ? 'मेरे खेत की जानकारी इस्तेमाल करें' : 'Use my farm context' }).check()
    await page.getByText(hi ? 'स्रोत' : 'Sources', { exact: true }).click()
    await expect(page.getByRole('link', { name: hi ? /आधिकारिक स्रोत खोलें/ : /Open official source/ })).toBeVisible()
    await expect(page.getByText(hi ? /पंजाब, भारत/ : /Punjab, India/)).toBeVisible()
    const reads = fixture.historyReads()
    await setAppearance(page.getByRole('switch', { name: hi ? 'गहरा मोड' : 'Dark mode' }), appearance)
    await expect(composer).toHaveValue(draft)
    expect(fixture.historyReads()).toBe(reads)
    expect(fixture.requests).toHaveLength(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  }
})

test('chat search and keyboard menu update a saved row without changing the selected chat', async ({ page }) => {
  const fixture = await control(page, true)
  await page.goto('/assistant')
  await openHistory(page, 'Show history')
  const first = fixture.chats[0].summary.title!
  const second = fixture.chats[1].summary.title!
  await page.getByRole('button', { name: first, exact: true }).click()
  await expect(page.getByText(messages.en[1])).toBeVisible()
  await openHistory(page, 'Show history')

  const search = page.getByRole('searchbox', { name: 'Search chats' })
  await search.fill(second)
  await expect(page.getByRole('button', { name: first, exact: true })).toHaveCount(0)
  const options = page.getByRole('button', { name: 'Options for ' + second })
  await options.press('Enter')
  const rename = page.getByRole('menuitem', { name: 'Rename', exact: true })
  const remove = page.getByRole('menuitem', { name: 'Delete', exact: true })
  await expect(rename).toBeFocused()
  await rename.press('ArrowDown')
  await expect(remove).toBeFocused()
  await remove.press('Escape')
  await expect(options).toBeFocused()
  await options.press('Enter')
  await rename.press('Enter')
  const title = page.getByRole('textbox', { name: 'Conversation title' })
  await expect(title).toBeFocused()
  await title.fill('Seasonal notes')
  await page.getByRole('button', { name: 'Save title' }).click()
  await expect(page.getByText('No chats match your search.')).toBeVisible()
  await search.clear()
  await expect(page.getByRole('button', { name: first, exact: true })).toHaveAttribute('aria-current', 'true')
  await page.getByRole('button', { name: 'Options for Seasonal notes' }).click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete conversation', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Seasonal notes', exact: true })).toHaveCount(0)
  await expect(page.getByText(messages.en[1])).toBeVisible()
})

test('composer starts in view and stays accessible in a long conversation', async ({ page }, info) => {
  const fixture = await control(page, true)
  const saved = fixture.chats[0]
  saved.turns = Array.from({ length: 8 }, (_, index) => ({
    ...saved.turns[1], id: randomUUID(), question: 'Controlled conversation question ' + (index + 1),
  }))
  saved.summary.turn_count = saved.turns.length
  await page.goto('/assistant')
  const composer = page.getByRole('textbox', { name: 'Your question' })
  const moduleHeader = page.getByRole('heading', { level: 1, name: 'AI Farming Assistant' })
  await expect(moduleHeader).toBeVisible()
  await expect(page.getByText('Module information loaded.', { exact: true })).toHaveCount(1)
  await expect(composer).toHaveAttribute('placeholder', 'Ask FutureCrop...')
  for (const control of [composer, page.getByRole('button', { name: 'Send question' })]) {
    await expect(control).toBeInViewport({ ratio: 1 })
  }

  await composer.fill('First line')
  await composer.press('Shift+Enter')
  await composer.press('X')
  await expect(composer).toHaveValue('First line\nX')
  await composer.press('Enter')
  expect(fixture.requests).toHaveLength(0)

  const starter = 'What does a Soil Health Card tell me?'
  await page.getByRole('region', { name: 'Try a question' }).getByRole('button', { name: starter }).click()
  await expect(composer).toHaveValue('First line\nX')
  await page.getByRole('button', { name: 'Replace draft', exact: true }).click()
  await expect(composer).toHaveValue(starter)
  await expect(composer).toBeFocused()
  expect(fixture.requests).toHaveLength(0)

  await openHistory(page, 'Show history')
  const sidebar = page.locator('#assistant-history')
  await expect(sidebar.getByRole('heading', { level: 2 })).toHaveText(['Chats', 'Conversation context'])
  if (info.project.name.startsWith('mobile-')) {
    await expect(sidebar).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Show history' })).toBeFocused()
    await openHistory(page, 'Show history')
  }
  await page.getByRole('button', { name: saved.summary.title!, exact: true }).click()
  await page.getByRole('button', { name: 'Discard draft and continue' }).click()
  await expect(page.getByText(saved.turns.at(-1)!.question, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Jump to latest reply' })).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(composer).toBeInViewport({ ratio: 1 })
  if (info.project.name.startsWith('mobile-')) {
    await composer.focus()
    const viewportBottom = await page.evaluate(() => {
      const viewport = window.visualViewport!
      const bottom = viewport.height - 280
      Object.defineProperty(viewport, 'height', { configurable: true, value: bottom })
      viewport.dispatchEvent(new Event('resize'))
      return bottom + viewport.offsetTop
    })
    await expect.poll(async () => {
      const box = await composer.boundingBox()
      return (box?.y ?? 0) + (box?.height ?? 0)
    }).toBeLessThanOrEqual(viewportBottom)
  }
})

test('captures the final Assistant review screens with isolated fixture conversations', async ({ page }, info) => {
  const mobile = info.project.name === 'mobile-chromium'
  test.skip(process.env.FUTURECROP_CAPTURE_ASSISTANT_FINAL !== '1' ||
    (!mobile && info.project.name !== 'chromium'), 'Only runs during requested screenshot capture')
  const recordedWeather = process.env.FUTURECROP_ACCEPTANCE_WEATHER_RESPONSE
  const savedResponse: unknown = recordedWeather ? JSON.parse(await readFile(recordedWeather, 'utf8')).tool_results : undefined
  const weatherReply = irrigationReply()
  if (isEvidenceList(savedResponse) && savedResponse.some((item) => item.operation === 'weather.field_operation')) {
    weatherReply.tool_results = savedResponse
  }
  const fixture = await control(page, true, weatherReply)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, value: class {} })
  })
  await page.goto('/assistant')
  const directory = join(frontendDirectory, 'test-results', 'phase-13.4-owner-acceptance')
  await mkdir(directory, { recursive: true })
  const capture = async (filename: string, resetScroll = true) => {
    if (resetScroll) await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: join(directory, filename + '.png'), animations: 'disabled', scale: 'css' })
  }

  for (const language of ['en', 'hi'] as const) {
    const hi = language === 'hi'
    if (hi) await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
    const theme = page.getByRole('switch', { name: hi ? 'गहरा मोड' : 'Dark mode' })
    const question = page.getByRole('textbox', { name: hi ? 'आपका प्रश्न' : 'Your question' })
    await expect(question).toBeInViewport({ ratio: 1 })
    if (!mobile) await expect(page.getByRole('button', { name: fixture.chats[0].summary.title!, exact: true })).toBeVisible()
    for (const appearance of (mobile ? [hi ? 'dark' : 'light'] : ['light', 'dark']) as ('light' | 'dark')[]) {
      await setAppearance(theme, appearance)
      await expect(page.locator('html')).toHaveAttribute('data-theme', appearance)
      await capture([mobile ? 'mobile' : 'desktop', language, appearance].join('-'))
    }
  }
  if (mobile) return
  await clickWorkspaceControl(page.getByRole('button', { name: 'English' }))
  await setAppearance(page.getByRole('switch', { name: 'Dark mode' }), 'light')
  const first = fixture.chats[0].summary.title!
  await page.getByRole('button', { name: first, exact: true }).click()
  await expect(page.getByText(messages.en[1], { exact: true })).toBeVisible()
  await page.getByRole('checkbox', { name: /18 or older/ }).click()
  await page.getByRole('textbox', { name: 'Your question' }).fill('What should I check before sowing?')
  await expect(page.getByRole('button', { name: 'Send question' })).toBeEnabled()
  await capture('complete-conversational-answer', false)
  const sources = page.getByText('Sources', { exact: true })
  await sources.click()
  await page.getByRole('link', { name: /Open official source/ }).scrollIntoViewIfNeeded()
  await sources.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().top - 250))
  await capture('expanded-sources', false)
  await page.getByRole('button', { name: 'Temporary chat' }).click()
  await page.getByRole('button', { name: 'Discard draft and continue' }).click()
  const composer = page.getByRole('textbox', { name: 'Your question' })
  await composer.fill(irrigationQuestion)
  await composer.press('Enter')
  await expect(page.getByText(/^(Yes|No,|Conditional|Insufficient information)/)).toBeVisible()
  await capture('irrigation-suitability', false)
})

test('the irrigation conclusion survives reopening and the last source clears the sticky composer', async ({ page }, info) => {
  const fixture = await control(page)
  await page.goto('/assistant')
  await openHistory(page, 'Show history')
  await page.getByRole('button', { name: 'New saved chat' }).click()
  await expect(page.getByText('Saved to your private account')).toBeVisible()
  await page.getByRole('checkbox', { name: /18 or older/ }).check()
  const composer = page.getByRole('textbox', { name: 'Your question' })
  await composer.fill(irrigationQuestion)
  await composer.press('Enter')

  const conclude = page.getByText(/^Yes, the forecast shows a potentially suitable irrigation window/)
  await expect(conclude).toBeVisible()
  await expect(page.getByText(/highest hourly rain chance.*0%/)).toBeVisible()
  await expect(page.getByText(/Temperatures reach 19.8 °C/)).toBeVisible()
  await expect(page.getByText(/Whether the crop needs irrigation/)).toBeVisible()
  await expect(page.getByText(/Potentially suitable timing/)).toContainText('17 Dec 2026')
  const sources = page.getByText('Sources', { exact: true })
  await expect(page.getByText('Field operation', { exact: true })).toBeHidden()

  await page.reload()
  await openHistory(page, 'Show history')
  await page.getByRole('button', { name: 'Patna irrigation', exact: true }).click()
  await expect(conclude).toBeVisible()
  await sources.click()
  await expect(page.getByText('Field operation', { exact: true })).toBeVisible()
  await page.getByText('Evidence and limitations', { exact: true }).click()
  const lastSource = page.getByRole('link', { name: 'Open-Meteo', exact: true })
  await lastSource.focus()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(lastSource).toBeInViewport({ ratio: 1 })
  const area = await lastSource.boundingBox()
  const draft = await composer.boundingBox()
  expect(area!.y + area!.height).toBeLessThan(draft!.y)
  expect(fixture.requests).toHaveLength(1)
  if (info.project.name.startsWith('mobile-')) await expect(composer).toBeInViewport({ ratio: 1 })
})
