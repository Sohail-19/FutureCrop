import type { Locator, Page } from '@playwright/test'
import { expect, setAppearance } from './fixtures'

export async function expectShowcaseGeometry(page: Page, widths: number[]) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/dev/design-system')
  const theme = page.getByRole('switch', { name: 'Dark mode' })
  const input = page.getByRole('textbox', { name: 'Preview label' })
  const density = page.getByRole('combobox', { name: 'Display density' })
  await input.fill('बारिश के बाद खेत की तैयारी — a retained preview draft')
  await density.selectOption('compact')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))

  const measure = () => page.getByRole('main').evaluate((main) => {
    const elements = [...main.querySelectorAll('h1, h2, h3, .glass-surface, .skeleton-shimmer, input, select')]
    return elements.map((element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x, y: rect.y + scrollY, w: rect.width, h: rect.height }
    })
  })

  for (const width of widths) {
    await page.setViewportSize({ width, height: 852 })
    await setAppearance(theme, 'light')
    await page.evaluate(() => window.scrollTo(0, 580))
    const before = await measure()
    const scroll = await page.evaluate(() => window.scrollY)
    expect(scroll).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await setAppearance(theme, 'dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const after = await measure()
    expect(after).toHaveLength(before.length)
    for (const [index, box] of after.entries()) {
      for (const axis of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(box[axis] - before[index][axis])).toBeLessThan(0.6)
    }
    expect(await page.evaluate(() => [scrollY, document.documentElement.scrollWidth])).toEqual([scroll, width])
    const blur = width < 768 ? 8 : width < 1024 ? 12 : 16
    expect(await page.locator('.glass-surface').evaluate((card) => {
      const style = getComputedStyle(card)
      return style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter')
    })).toBe(`blur(${blur}px)`)
    for (const control of [theme, input, density]) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await expect(input).toHaveValue('बारिश के बाद खेत की तैयारी — a retained preview draft')
    await expect(density).toHaveValue('compact')
  }

  await page.getByRole('button', { name: 'Apply preview' }).click()
  await expect(page.getByRole('heading', { name: /retained preview draft/ })).toBeVisible()
  await page.getByRole('button', { name: 'Reset preview' }).click()
  await expect(page.getByRole('heading', { name: 'No preview items' })).toBeVisible()
  await expect(input).toHaveValue('')
  await expect(density).toHaveValue('comfortable')
}

export async function glassTextContrast(card: Locator, selector = 'h3, p', useTextBounds = false) {
  await card.scrollIntoViewIfNeeded()
  const screenshot = await card.screenshot({ scale: 'css', style: `${selector} { color: transparent !important; }` })
  return card.evaluate(async (element, { pixels, selector, useTextBounds }) => {
    const bitmap = new Image()
    bitmap.src = `data:image/png;base64,${pixels}`
    await bitmap.decode()
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(bitmap, 0, 0)
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data
    const bounds = element.getBoundingClientRect()
    function luminance(r: number, g: number, b: number) {
      const linear = (value: number) => {
        const n = value / 255
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
      }
      return linear(r) * 0.2126 + linear(g) * 0.7152 + linear(b) * 0.0722
    }
    return [...element.querySelectorAll(selector)].filter((text) => text.getClientRects().length > 0).map((text) => {
      const range = document.createRange()
      const label = [...text.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
      if (label) range.selectNodeContents(label)
      const area = useTextBounds && label ? range.getBoundingClientRect() : text.getBoundingClientRect()
      const startX = Math.ceil(area.left - bounds.left)
      const startY = Math.ceil(area.top - bounds.top)
      context.fillStyle = getComputedStyle(text).color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data
      const foreground = luminance(r, g, b)
      let minimum = Infinity
      for (let y = startY; y < Math.min(startY + area.height, canvas.height); y += 2) {
        for (let x = startX; x < Math.min(startX + area.width, canvas.width); x += 2) {
          const index = (y * canvas.width + x) * 4
          const background = luminance(data[index], data[index + 1], data[index + 2])
          minimum = Math.min(minimum, (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05))
        }
      }
      return Number(minimum.toFixed(3))
    })
  }, { pixels: screenshot.toString('base64'), selector, useTextBounds })
}
