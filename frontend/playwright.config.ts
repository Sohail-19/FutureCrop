import { defineConfig, devices } from '@playwright/test'
import { apiOrigin, backendServer, devOrigin, disabledFirebase, frontendDirectory, frontendServer, previewApi, previewOrigin } from './e2e/servers'

const production = process.env.FUTURECROP_E2E_MODE === 'production'
const report = production ? 'production' : 'development'
const desktop = { width: 1440, height: 900 }
const mobile = { width: 393, height: 852 }
const mobileOnly = '**/mobile.spec.ts'
const mobileCases = [mobileOnly, '**/weather.spec.ts', '**/profiles.spec.ts', '**/crop.spec.ts', '**/market.spec.ts', '**/schemes.spec.ts', '**/assistant.spec.ts', '**/assistant-history.spec.ts', '**/assistant-tools.spec.ts', '**/assistant-voice.spec.ts', '**/module-intro.spec.ts']
const productionOnly = '**/production.spec.ts'
const chromiumOnly = ['**/api-contracts.spec.ts', '**/controlled.spec.ts', '**/recovery.spec.ts']
const localServers = [backendServer(apiOrigin, devOrigin), frontendServer(devOrigin, apiOrigin)]

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  workers: 2,
  retries: 0,
  forbidOnly: true,
  outputDir: `test-results/${report}`,
  reporter: [['list'], ['html', { outputFolder: `playwright-report/${report}`, open: 'never' }]],
  use: {
    baseURL: production ? previewOrigin : devOrigin,
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: production ? [
    { name: 'production-chromium', testMatch: productionOnly, use: { ...devices['Desktop Chrome'], viewport: desktop } },
  ] : [
    { name: 'chromium', testIgnore: [mobileOnly, productionOnly], use: { ...devices['Desktop Chrome'], viewport: desktop } },
    { name: 'firefox', testIgnore: [mobileOnly, productionOnly, ...chromiumOnly], use: { ...devices['Desktop Firefox'], viewport: desktop } },
    { name: 'webkit', testIgnore: [mobileOnly, productionOnly, ...chromiumOnly], use: { ...devices['Desktop Safari'], viewport: desktop } },
    { name: 'mobile-chromium', testMatch: mobileCases, use: { ...devices['Pixel 7'], viewport: mobile } },
    { name: 'mobile-webkit', testMatch: mobileCases, use: { ...devices['iPhone 15'], viewport: mobile } },
  ],
  webServer: production ? {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 44173 --strictPort',
    cwd: frontendDirectory,
    env: { ...disabledFirebase, NODE_ENV: 'production', VITE_API_BASE_URL: previewApi },
    url: previewOrigin,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    timeout: 60_000,
  } : localServers.map(({ args, ...server }) => ({
    ...server,
    command: args.join(' '),
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    timeout: 45_000,
  })),
})
