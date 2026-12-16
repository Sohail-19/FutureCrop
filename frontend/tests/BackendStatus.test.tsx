// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { getReadiness } from '../src/api/system'
import { BackendStatus } from '../src/components/shared/BackendStatus'
import { useApiRequest } from '../src/hooks/useApiRequest'
import { deferred, errorEnvelope, jsonResponse, mockFetch, requestId, sentinel } from './fixtures/api'

function Status() {
  return <BackendStatus request={useApiRequest(getReadiness)} />
}

test('announces checking and foundation readiness after validating the response', async () => {
  const pending = deferred<Response>()
  const fetch = mockFetch(() => pending.promise)
  render(<Status />)
  const status = screen.getByRole('status')
  expect(status).toHaveAttribute('aria-atomic', 'true')
  expect(status).toHaveTextContent('Checking backend…')
  await act(async () => { pending.resolve(jsonResponse({ status: 'ready' })) })
  expect(status).toHaveTextContent('Backend foundation ready')
  expect(status).not.toHaveTextContent(/module.*operational/i)
  expect(new URL(fetch.mock.calls[0][0].url).pathname).toBe('/preview/health/ready')
  expect(fetch).toHaveBeenCalledOnce()
})

test('announces an explicit not-ready response and its safe request reference', async () => {
  mockFetch(async () => jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 }))
  render(<Status />)
  expect(await screen.findByText('Backend not ready')).toBeInTheDocument()
  const status = screen.getByRole('status')
  expect(status).toHaveTextContent(requestId)
  expect(status).not.toHaveTextContent(sentinel)
})

test.each([
  ['invalid success', () => jsonResponse({ status: 'alive' })],
  ['proxy response', () => new Response(`<html>${sentinel}</html>`, { status: 503 })],
])('keeps readiness unverified for %s', async (_case, response) => {
  mockFetch(async () => response())
  render(<Status />)
  expect(await screen.findByText('Unable to connect to backend')).toBeInTheDocument()
  expect(screen.queryByText('Backend not ready')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).not.toHaveTextContent(sentinel)
})

test('retries a transport failure and recovers without polling', async () => {
  const user = userEvent.setup()
  const pending = deferred<Response>()
  const fetch = mockFetch().mockRejectedValueOnce(new TypeError(sentinel)).mockReturnValueOnce(pending.promise)
  render(<Status />)
  expect(await screen.findByText('Unable to connect to backend')).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledOnce()
  await user.click(screen.getByRole('button', { name: 'Retry connection' }))
  expect(screen.getByRole('status')).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('Checking backend…')
  await act(async () => { pending.resolve(jsonResponse({ status: 'ready' })) })
  expect(screen.getByRole('status')).toHaveTextContent('Backend foundation ready')
  expect(screen.queryByRole('button', { name: 'Retry connection' })).not.toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(2)
})
