import { useLocale } from '../i18n/useLocale'
import { useState } from 'react'
import { Icon } from '../components/Icon'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { useAuth } from './useAuth'

export function SignOutButton() {
  const { t } = useLocale('common')
  const auth = useAuth()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)

  async function logout() {
    if (auth.status !== 'ready' || pending) return
    setError(false)
    setPending(true)
    try {
      await auth.session.logout()
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="min-w-0">
      <Button size="sm" variant="outline" onClick={() => void logout()} loading={pending} loadingText={t('signing_out')}>
        <Icon name="logout" className="hidden size-4 sm:block" />{t('sign_out')}
      </Button>
      {error && <Alert variant="error" announcement="assertive" className="mt-2">{t('sign_out_failed_try_again')}</Alert>}
    </div>
  )
}
