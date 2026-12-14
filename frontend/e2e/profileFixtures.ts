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
      const fixtureUser = (uid) => uid ? {
        uid,
        async getIdToken() {
          return this.uid === 'browser-fixture' ? 'browser.fixture.token' : 'browser.fixture.second'
        }
      } : null
      return {
        observe(onUser) {
          observer = onUser
          observer(fixtureUser(${signedIn ? "'browser-fixture'" : 'null'}))
          const switchUser = (event) => onUser(fixtureUser(event.detail))
          window.addEventListener('fixture-auth-change', switchUser)
          return () => { observer = undefined; window.removeEventListener('fixture-auth-change', switchUser) }
        },
        async logout() { observer?.(null) }
      }
    }`,
  }))
}
