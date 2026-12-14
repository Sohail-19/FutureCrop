import type { Page } from '@playwright/test'

export async function mockBrowserSession(page: Page, signedIn: boolean) {
  // Fixture modules never initialize the Firebase SDK or read a real session.
  const contentType = 'application/javascript'
  await page.route('**/src/auth/config.ts*', (route) => route.fulfill({
    contentType, body: 'export const getFirebaseWebConfig = () => ({ fixture: true })',
  }))
  await page.route('**/src/auth/firebase.ts*', (route) => route.fulfill({
    contentType,
    body: `export function createAuthSession() {
      let observer
      return {
        observe(onUser) {
          observer = onUser
          observer(${signedIn ? "{ uid: 'browser-fixture', getIdToken: async () => 'browser.fixture.token' }" : 'null'})
          const switchUser = (event) => onUser(event.detail ? {
            uid: event.detail, getIdToken: async () => 'browser.fixture.token'
          } : null)
          window.addEventListener('fixture-auth-change', switchUser)
          return () => { observer = undefined; window.removeEventListener('fixture-auth-change', switchUser) }
        },
        async logout() { observer?.(null) }
      }
    }`,
  }))
}
