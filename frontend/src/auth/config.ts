export type FirebaseWebConfig = Readonly<{ apiKey: string; authDomain: string; projectId: string; appId: string }>

export function getFirebaseWebConfig(): FirebaseWebConfig | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID
  const appId = import.meta.env.VITE_FIREBASE_APP_ID

  if (!apiKey || !/^AIza[A-Za-z0-9_-]{35}$/.test(apiKey) || !projectId ||
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) || authDomain !== projectId + '.firebaseapp.com' ||
      !appId || !/^1:\d+:web:[a-f0-9]+$/.test(appId)) return null

  return { apiKey, authDomain, projectId, appId }
}
