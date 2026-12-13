import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import fieldOrbit from '../assets/illustrations/field-orbit.svg'
import { Icon } from '../components/Icon'
import { Brand } from '../components/layout/Brand'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Spinner } from '../components/ui/Spinner'
import { ThemeToggle } from '../components/ui/ThemeToggle'
import { authMessage, resetConfirmation, resetWasAccepted } from './authMessages'
import type { AuthAction } from './authMessages'
import { authSetupMessage, readReturnPath } from './navigation'
import { useAuth } from './useAuth'
import './auth.css'

const copy = {
  login: { title: 'Welcome back', description: 'Sign in to your FutureCrop account.', button: 'Sign in', loading: 'Signing in…' },
  register: { title: 'Create your account', description: 'Set up your FutureCrop account with an email address and password.', button: 'Create account', loading: 'Creating account…' },
  reset: { title: 'Reset your password', description: 'Request a password-reset link for your email address.', button: 'Send reset link', loading: 'Requesting link…' },
}

const linkStyle = 'font-semibold text-action-ink underline underline-offset-4'
type FieldName = 'email' | 'password' | 'confirm'
type FieldErrors = Partial<Record<FieldName, string>>

function PasswordInput({ name, label, newPassword, error, onEdit }: {
  name: 'password' | 'confirm'; label: string; newPassword: boolean; error?: string; onEdit: () => void
}) {
  const [visible, setVisible] = useState(false)
  return <Input name={name} label={label} type={visible ? 'text' : 'password'} required maxLength={4096}
      autoComplete={newPassword ? 'new-password' : 'current-password'} error={error}
      helperText={newPassword && name === 'password' && !error ? 'Use at least 8 characters.' : undefined} onChange={onEdit}
      endControl={<Button size="sm" variant="ghost" className="min-w-11 px-2"
        aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()} onClick={() => setVisible(!visible)}>
        <Icon name={visible ? 'eyeOff' : 'eye'} className="size-4.5" />
      </Button>} />
}

function AuthForm({ action, returnTo }: { action: AuthAction; returnTo: string }) {
  const auth = useAuth()
  const [errors, setErrors] = useState<FieldErrors>({})
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string }>()
  const [pending, setPending] = useState(false)
  const registering = action === 'register'
  const resetting = action === 'reset'

  function edit(field: FieldName) {
    setErrors((previous) => previous[field] ? { ...previous, [field]: undefined } : previous)
    setFeedback(undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || auth.status !== 'ready') return

    const form = event.currentTarget
    const emailInput = form.elements.namedItem('email') as HTMLInputElement
    const values = new FormData(form)
    const email = emailInput.value.trim()
    const password = String(values.get('password') ?? '')
    const invalid: FieldErrors = {}
    if (!email || emailInput.validity.typeMismatch) invalid.email = 'Enter a valid email address.'
    if (!resetting && !password) invalid.password = 'Enter a password.'
    else if (registering && password.length < 8) invalid.password = 'Use at least 8 characters.'
    if (registering && (!values.get('confirm') || values.get('confirm') !== password)) invalid.confirm = 'Confirm the same password.'

    setErrors(invalid)
    setFeedback(undefined)
    const first = Object.keys(invalid)[0]
    if (first) {
      const invalidInput = form.elements.namedItem(first) as HTMLInputElement
      invalidInput.focus()
      return
    }

    setPending(true)
    try {
      if (resetting) {
        await auth.session.resetPassword(email)
        setFeedback({ kind: 'success', message: resetConfirmation })
      } else if (registering) {
        await auth.session.register(email, password)
      } else {
        await auth.session.login(email, password)
      }
    } catch (error) {
      if (resetting && resetWasAccepted(error)) setFeedback({ kind: 'success', message: resetConfirmation })
      else setFeedback({ kind: 'error', message: authMessage(action, error) })
    } finally {
      setPending(false)
    }
  }

  const loginState = { returnTo }
  return <>
    {auth.status === 'loading' && <Spinner label="Restoring your session…" />}
    {auth.status === 'unconfigured' && <Alert variant="warning">{authSetupMessage}</Alert>}
    {auth.status === 'unavailable' && <Alert variant="warning">Authentication is unavailable. Reload the page or contact the project owner.</Alert>}
    {feedback && <Alert variant={feedback.kind} announcement={feedback.kind === 'error' ? 'assertive' : 'polite'}>{feedback.message}</Alert>}
    <form noValidate onSubmit={(event) => void submit(event)}>
      <fieldset disabled={auth.status !== 'ready' || pending} className="grid min-w-0 gap-4">
        <Input type="email" name="email" label="Email address" required maxLength={320}
          autoComplete="email" autoCapitalize="none" error={errors.email} onChange={() => edit('email')} />
        {!resetting && <PasswordInput name="password" label="Password" newPassword={registering} error={errors.password} onEdit={() => edit('password')} />}
        {registering && <PasswordInput name="confirm" label="Confirm password" newPassword error={errors.confirm} onEdit={() => edit('confirm')} />}
        {action === 'login' && <Link className={linkStyle + ' justify-self-end text-sm'} to="/forgot-password" state={loginState}>Forgot your password?</Link>}
        <Button type="submit" loading={pending} loadingText={copy[action].loading} className="w-full">
          {copy[action].button}<Icon name="forward" className="size-4" />
        </Button>
      </fieldset>
    </form>
    <div className="border-t border-line pt-4 text-sm text-muted">
      {action === 'login' ? <>
        <p>New to FutureCrop? <Link className={linkStyle} to="/register" state={loginState}>Create an account</Link></p>
      </> : <Link className={linkStyle} to="/login" state={loginState}>Back to sign in</Link>}
    </div>
  </>
}

export function AuthPage({ action }: { action: AuthAction }) {
  const auth = useAuth()
  const location = useLocation()
  const title = useRef<HTMLHeadingElement>(null)
  const { title: heading, description } = copy[action]
  const returnTo = readReturnPath(location.state)

  useEffect(() => {
    document.title = heading + ' | FutureCrop'
    window.scrollTo(0, 0)
    title.current?.focus({ preventScroll: true })
  }, [heading])

  if (auth.status === 'ready' && auth.user && action !== 'reset') {
    return <Navigate to={returnTo} replace />
  }

  return (
    <div className="workspace-shell auth-workspace min-h-dvh">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-7 sm:py-5">
        <Link to="/" className="inline-flex min-h-11 items-center rounded-control"><Brand /></Link>
        <ThemeToggle />
      </header>
      <main className="auth-layout mx-auto grid max-w-6xl gap-4 px-4 pt-3 pb-8 sm:px-7 md:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] md:gap-5 md:pt-8">
        <div className="auth-landscape relative isolate hidden min-h-[34rem] overflow-hidden rounded-panel border border-line p-7 md:block lg:p-10">
          <img src={fieldOrbit} alt="" width="880" height="480" className="auth-landscape-art absolute inset-x-0 bottom-0 -z-10 h-[72%] w-full object-cover object-center" />
          <div className="auth-landscape-wash absolute inset-0 -z-10" />
          <div>
            <p className="font-heading text-[clamp(1.75rem,3.35vw,3.25rem)] leading-[1.08] font-bold tracking-tight">Intelligence for <span className="auth-landscape-accent">smarter farming</span></p>
            <p className="mt-4 max-w-[22rem] text-sm leading-relaxed lg:text-base">Local forecasts and a private place to keep your farm details.</p>
          </div>
        </div>
        <Card surface="glass" className="auth-panel grid content-center">
          <div className="mx-auto grid w-full max-w-md gap-5 p-1 sm:p-3 lg:p-5">
            <div>
              <span className="auth-panel-mark mb-4 inline-grid size-11 place-items-center rounded-control" data-domain="crop">
                <Icon name={action === 'register' ? 'account' : 'lock'} />
              </span>
              <h1 ref={title} tabIndex={-1} className="w-fit rounded-control text-[clamp(1.75rem,3vw,2.55rem)] leading-tight font-bold tracking-tight wrap-anywhere">{heading}</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted">{description}</p>
            </div>
            <AuthForm key={action} action={action} returnTo={returnTo} />
            <Link className="inline-flex min-h-11 w-fit items-center gap-2 rounded-control text-sm font-semibold text-action-ink hover:underline" to="/">
              <Icon name="back" className="size-4" />Back to Dashboard
            </Link>
          </div>
        </Card>
      </main>
    </div>
  )
}
