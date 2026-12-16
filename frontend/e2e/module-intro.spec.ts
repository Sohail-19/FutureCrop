import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { clickWorkspaceControl, expect, modules, test } from './fixtures'
import { mockBrowserSession } from './profileFixtures'
import { apiOrigin, devOrigin, frontendDirectory } from './servers'
import { assistantAvailability, assistantReply } from '../tests/fixtures/assistant'

const directory = join(frontendDirectory, 'test-results', 'phase-13.4-live-recovery')
const headers = {
  'access-control-allow-origin': devOrigin,
  'access-control-allow-methods': 'GET, POST',
  'access-control-allow-headers': 'authorization, content-type',
}

async function capture(page: Page, filename: string) {
  await mkdir(directory, { recursive: true })
  await page.screenshot({ path: join(directory, filename + '.png'), animations: 'disabled', scale: 'css' })
}

async function assistantFixture(page: Page) {
  await mockBrowserSession(page, true)
  const assistant = apiOrigin + '/api/v1/assistant'
  await page.route(assistant + '/chat/status', (route) => route.fulfill({ headers, json: assistantAvailability }))
  await page.route(assistant + '/conversations', (route) => route.fulfill({ headers, json: { items: [], next_after: null } }))
  await page.route(assistant + '/chat', (route) => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 200, headers })
    : route.fulfill({ headers, json: assistantReply() }))
}

test('all five module introductions share geometry and preserve registry metadata', async ({ page }, info) => {
  const metrics: Record<string, string>[] = []
  for (const module of modules) {
    if (module.id === 'assistant') await assistantFixture(page)
    await page.goto('/' + module.id)
    const intro = page.locator('.module-intro')
    await expect(intro.getByRole('heading', { level: 1 })).toHaveText(module.name)
    await expect(intro.getByText(module.planned_features + ' planned features')).toBeVisible()
    const state = { available: 'Available', partial: 'Partially available' }[module.status]
    await expect(intro.getByText(state, { exact: true })).toBeVisible()
    await expect(intro.locator('.module-intro-summary')).not.toBeEmpty()
    await page.evaluate(() => document.fonts.ready)
    metrics.push(await intro.evaluate((element) => {
      const heading = getComputedStyle(element.querySelector('h1')!)
      const icon = getComputedStyle(element.querySelector('.module-intro-icon')!)
      const card = getComputedStyle(element)
      const panel = getComputedStyle(element.firstElementChild!)
      const copy = getComputedStyle(element.querySelector('.module-intro-copy p')!)
      const status = getComputedStyle(element.querySelector('.module-intro-status')!)
      const divider = getComputedStyle(element.querySelector('.module-intro-summary')!)
      return {
        fontSize: heading.fontSize, weight: heading.fontWeight, iconWidth: icon.width, iconHeight: icon.height,
        radius: card.borderRadius, padding: panel.padding, description: copy.fontSize, descriptionLine: copy.lineHeight,
        statusAlignment: status.justifyContent, divider: divider.borderTopWidth, summarySpacing: divider.paddingTop,
      }
    }))
    if (process.env.FUTURECROP_CAPTURE_SHARED_INTRO === '1' && info.project.name === 'chromium') {
      await capture(page, 'desktop-' + module.id)
    }
    await clickWorkspaceControl(page.getByRole('button', { name: 'हिंदी' }))
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
    await expect(intro.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await intro.evaluate((node) => node.scrollWidth)).toBeLessThanOrEqual(await intro.evaluate((node) => node.clientWidth))
    await clickWorkspaceControl(page.getByRole('button', { name: 'English' }))
  }
  for (const style of metrics) expect(style).toEqual(metrics[0])
})

test('the signed-in Assistant keeps its composer visible and renders a sourced answer', async ({ page }, info) => {
  await assistantFixture(page)
  await page.goto('/assistant')
  const intro = page.locator('.module-intro')
  const composer = page.getByRole('textbox', { name: 'Your question' })
  await expect(intro.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(intro.getByText('11 planned features')).toBeVisible()
  await expect(composer).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Send question' })).toBeInViewport({ ratio: 1 })
  if (process.env.FUTURECROP_CAPTURE_SHARED_INTRO === '1' && info.project.name === 'mobile-chromium') {
    await capture(page, 'mobile-assistant')
    await page.setViewportSize({ width: 1440, height: 900 })
  }
  await page.getByRole('checkbox', { name: /18 or older/ }).check()
  await composer.fill('What is reference evapotranspiration?')
  await composer.press('Enter')
  await expect(page.getByText(assistantReply().claims[0].text, { exact: true })).toBeVisible()
  await expect(page.getByText('Sources', { exact: true })).toBeInViewport()
  if (process.env.FUTURECROP_CAPTURE_SHARED_INTRO === '1' && info.project.name === 'mobile-chromium') {
    await capture(page, 'successful-conversational-answer')
  }
})
