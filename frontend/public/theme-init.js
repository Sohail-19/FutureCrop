(() => {
  let preference = 'system'
  try {
    const stored = window.localStorage.getItem('futurecrop.theme')
    if (stored === 'light' || stored === 'dark' || stored === 'system') preference = stored
  } catch {
    // Storage can be blocked. Follow the browser preference for this visit.
  }

  const root = document.documentElement
  root.dataset.themePreference = preference
  root.dataset.theme = preference === 'system'
    ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : preference
})()
