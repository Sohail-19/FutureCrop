// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { ApiError, clientError, responseError } from '../src/api/errors'
import { i18n } from '../src/i18n'
import { ApiErrorState } from '../src/components/shared/ApiErrorState'
import { requestId, sentinel } from './fixtures/api'

test.each([
  [clientError('network'), 'The backend could not be reached.'],
  [clientError('timeout'), 'The backend took too long to respond.'],
  [clientError('invalid_response'), 'The backend returned an unexpected response.'],
  [responseError(404), 'The requested information could not be found on the backend.'],
  [responseError(422), 'The backend rejected this request.'],
  [responseError(500), 'The backend could not load this information.'],
  [responseError(503), 'The backend is temporarily unavailable.'],
  [clientError('client'), 'This information could not be loaded.'],
])('announces a safe message for %s and omits absent references', (error, message) => {
  render(<ApiErrorState heading="Module status unavailable" error={error} onRetry={vi.fn()} retryLabel="Retry module status" />)
  const status = screen.getByRole('status')
  expect(status).toHaveTextContent('Module status unavailable')
  expect(status).toHaveTextContent(message)
  expect(status).not.toHaveTextContent('Reference')
})

test('shows a valid support reference, hides arbitrary messages, and retries via the button', async () => {
  const user = userEvent.setup()
  const retry = vi.fn()
  const raw = `${sentinel} /private/fixture <html>traceback</html>`
  const safe = new ApiError('http', 'INTERNAL_ERROR', raw, { status: 500, requestId })
  const { rerender } = render(<ApiErrorState heading="Registry unavailable" error={safe} onRetry={retry} retryLabel="Retry discovery" />)
  const status = screen.getByRole('status')
  expect(status).toHaveTextContent(`Reference ${requestId}`)
  expect(status).not.toHaveTextContent(raw)
  await user.click(screen.getByRole('button', { name: 'Retry discovery' }))
  expect(retry).toHaveBeenCalledOnce()

  const unsafe = new ApiError('http', 'INTERNAL_ERROR', raw, { status: 500, requestId: sentinel })
  rerender(<ApiErrorState heading="Registry unavailable" error={unsafe} onRetry={retry} retryLabel="Retry discovery" />)
  expect(status).not.toHaveTextContent('Reference')
  expect(status).not.toHaveTextContent(sentinel)
})

test('provider cooldown feedback is localized and only enables manual retry at expiry', async () => {
  vi.useFakeTimers()
  await i18n.changeLanguage('hi')
  try {
    const retry = vi.fn()
    const error = responseError(429, { providerError: 'provider-rate-limit', retryAfterSeconds: 5 })
    render(<ApiErrorState heading="Forecast unavailable" error={error} onRetry={retry} retryLabel="Retry" />)
    expect(screen.getByRole('status')).toHaveTextContent('बाहरी डेटा प्रदाता ने कुछ समय के लिए अनुरोध सीमित कर दिए हैं।')
    expect(screen.getByRole('status')).toHaveTextContent('के बाद फिर कोशिश कर सकेंगे।')
    const button = screen.getByRole('button', { name: 'Retry' })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(retry).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(button).toBeEnabled()
    expect(retry).not.toHaveBeenCalled()
    fireEvent.click(button)
    expect(retry).toHaveBeenCalledOnce()
  } finally {
    await i18n.changeLanguage('en')
  }
})

test.each([
  [429, 'application-rate-limit', 'FutureCrop has reached its request limit'],
  [503, 'concurrency-limit', 'maximum number of simultaneous requests'],
  [503, 'provider-overloaded', 'external data provider is temporarily busy'],
] as const)('distinguishes provider failure categories %s %s', (status, providerError, message) => {
  render(<ApiErrorState heading="Unavailable" error={responseError(status, { providerError, retryAfterSeconds: 3 })}
    onRetry={vi.fn()} retryLabel="Retry" />)
  expect(screen.getByRole('status')).toHaveTextContent(message)
  expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled()
})


test('matching shared provider cooldown has one retry time and keeps both manual retry actions bounded', async () => {
  await i18n.changeLanguage('en')
  const error = responseError(429, { providerError: 'provider-rate-limit', retryAfterSeconds: 30 })
  const retry = vi.fn()
  render(<>
    <ApiErrorState heading="Forecast unavailable" error={error} onRetry={retry} retryLabel="Retry forecast" />
    <ApiErrorState heading="Advisory unavailable" error={error} sharedCooldown={error} onRetry={retry} retryLabel="Retry advisory" />
  </>)
  expect(screen.getByText('This section shares the forecast cooldown.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Retry advisory' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Retry forecast' })).toBeDisabled()
  expect(retry).not.toHaveBeenCalled()
})
