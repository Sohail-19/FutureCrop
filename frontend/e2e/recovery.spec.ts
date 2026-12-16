import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer as createViteServer } from 'vite'
import { dashboard, expect, expectRegistry, readiness, test, setAppearance } from './fixtures'
import { backendServer, frontendDirectory, recoveryApi, recoveryOrigin } from './servers'
import type { LocalServer } from './servers'

async function startOwnedServer({ args: [command, ...args], cwd, env, url }: LocalServer) {
  const endpoint = new URL(url)
  // A bind check refuses to adopt an unrelated listener even if it returns HTTP 200.
  const probe = createServer()
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(Number(endpoint.port), endpoint.hostname, () => probe.close((error) => error ? reject(error) : resolve()))
  })

  const child = spawn(command, args, {
    cwd, env: { ...process.env, ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let diagnostics = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => { diagnostics = (diagnostics + String(chunk)).slice(-4000) })
  }
  const finished = new Promise<void>((resolve) => {
    child.once('exit', () => resolve())
    child.once('error', (error) => { diagnostics += error.message; resolve() })
  })

  async function stop() {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
    process.kill(-child.pid, 'SIGTERM')
    await Promise.race([finished, delay(3_000, undefined, { ref: false })])
    if (child.exitCode === null && child.signalCode === null) {
      process.kill(-child.pid, 'SIGKILL')
      await finished
    }
  }

  try {
    await expect.poll(async () => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return false
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(500) })
        return response.ok && (await response.json()).status === 'ready'
      } catch { return false }
    }, { timeout: 10_000, message: `${url} should respond from the test-owned process` }).toBe(true)
    return { stop }
  } catch (error) {
    await stop()
    throw new Error(`Test server failed to start at ${url}\n${diagnostics}`, { cause: error })
  }
}

test('a dedicated backend process can stop and recover without reloading the Dashboard', async ({ page }) => {
  test.setTimeout(45_000)
  const cacheDir = await mkdtemp(join(tmpdir(), 'futurecrop-recovery-vite-'))
  const previousApi = process.env.VITE_API_BASE_URL
  const previousMode = process.env.NODE_ENV
  let frontend: Awaited<ReturnType<typeof createViteServer>> | undefined
  let backend: Awaited<ReturnType<typeof startOwnedServer>> | undefined
  try {
    // Keep the dedicated dev server's optimizer cache separate from the shared Vite server.
    process.env.VITE_API_BASE_URL = recoveryApi
    process.env.NODE_ENV = 'development'
    const { hostname, port } = new URL(recoveryOrigin)
    frontend = await createViteServer({
      root: frontendDirectory, cacheDir, server: { host: hostname, port: Number(port), strictPort: true },
    })
    await frontend.listen()
    backend = await startOwnedServer(backendServer(recoveryApi, recoveryOrigin))
    await page.goto(recoveryOrigin)
    await expect(readiness(page)).toHaveText('Backend foundation ready')
    await expectRegistry(page)

    await backend.stop()
    await expect.poll(async () => {
      try {
        await fetch(`${recoveryApi}/health/ready`, { signal: AbortSignal.timeout(500) })
        return true
      } catch { return false }
    }).toBe(false)
    await page.reload()
    await expect(readiness(page)).toHaveText('Unable to connect to backend')
    await expect(dashboard(page).getByText('Live module metadata unavailable')).toBeVisible()
    await expect(dashboard(page).locator('dl')).toHaveCount(0)
    await expect(dashboard(page).locator('.module-link')).toHaveCount(5)

    const themeRequests: string[] = []
    const recordRequest = (request: { url: () => string }) => {
      if (new URL(request.url()).origin === recoveryApi) themeRequests.push(request.url())
    }
    page.on('request', recordRequest)
    const theme = page.getByRole('switch', { name: 'Dark mode' })
    await setAppearance(theme, 'dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(readiness(page)).toHaveText('Unable to connect to backend')
    await expect(dashboard(page).getByText('Live module metadata unavailable')).toBeVisible()
    await expect(dashboard(page).locator('dl')).toHaveCount(0)
    expect(themeRequests).toEqual([])
    page.off('request', recordRequest)

    await dashboard(page).getByRole('link', { name: 'Crop Intelligence' }).click()
    await expect(page.getByText('Module status unavailable')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Field conditions', exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Back to Dashboard' }).click()
    await expect(dashboard(page).getByText('Live module metadata unavailable')).toBeVisible()

    await page.evaluate(() => { document.documentElement.dataset.sameDocument = 'recovery' })
    backend = await startOwnedServer(backendServer(recoveryApi, recoveryOrigin))
    await page.getByRole('button', { name: 'Retry connection' }).press('Enter')
    await page.getByRole('button', { name: 'Retry module discovery' }).press('Enter')
    await expect(readiness(page)).toHaveText('Backend foundation ready')
    await expectRegistry(page)
    await expect(dashboard(page).getByText('Live module metadata unavailable')).toBeHidden()
    await expect(page.locator('html')).toHaveAttribute('data-same-document', 'recovery')
  } finally {
    try {
      await Promise.all([backend?.stop(), frontend?.close()])
    } finally {
      if (previousApi === undefined) delete process.env.VITE_API_BASE_URL
      else process.env.VITE_API_BASE_URL = previousApi
      if (previousMode === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = previousMode
      await rm(cacheDir, { recursive: true, force: true })
    }
  }
})
