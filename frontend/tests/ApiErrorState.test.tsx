// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { ApiError, clientError, responseError } from '../src/api/errors'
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
