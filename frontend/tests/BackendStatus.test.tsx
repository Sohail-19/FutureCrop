// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { BackendStatus } from '../src/components/shared/BackendStatus'
import { getLiveness } from '../src/api/system'
import { useBackendReadiness } from '../src/hooks/useBackendReadiness'
import { deferred, errorEnvelope, jsonResponse, mockFetch, requestId, sentinel } from './fixtures/api'

function Status() {
  return <BackendStatus request={useBackendReadiness()} />
}

test('announces checking and foundation readiness after validating the response', async () => {
  const pending = deferred<Response>()
  const fetch = mockFetch(() => pending.promise)
  render(<Status />)
  const status = screen.getByRole('status')
  expect(status).toHaveAttribute('aria-atomic', 'true')
  expect(status).toHaveTextContent('Checking backend…')
  await act(async () => { pending.resolve(jsonResponse({ status: 'ready' })) })
  expect(status).toHaveTextContent('Backend ready')
  expect(status).not.toHaveTextContent(/module.*operational/i)
  expect(new URL(fetch.mock.calls[0][0].url).pathname).toBe('/preview/health/ready')
  expect(fetch.mock.calls[0][0].cache).toBe('no-store')
  expect(fetch).toHaveBeenCalledOnce()
})

test('announces an explicit not-ready response and its safe request reference', async () => {
  mockFetch(async () => jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 }))
  render(<Status />)
  expect(await screen.findByText('Backend not ready')).toBeInTheDocument()
  const details = screen.getByText('Connection details').closest('details')!
  expect(details).not.toHaveAttribute('open')
  await userEvent.setup().click(screen.getByText('Connection details'))
  expect(details).toHaveTextContent(requestId)
  expect(details).not.toHaveTextContent(sentinel)
  expect(details.querySelector('div')).toHaveClass('lg:absolute')
})

test.each([
  ['invalid success', () => jsonResponse({ status: 'alive' })],
  ['proxy response', () => new Response(`<html>${sentinel}</html>`, { status: 503 })],
])('keeps readiness unverified for %s', async (_case, response) => {
  mockFetch(async () => response())
  render(<Status />)
  expect(await screen.findByText('Readiness unverified')).toBeInTheDocument()
  expect(screen.queryByText('Backend not ready')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).not.toHaveTextContent(sentinel)
})

test('retries a transport failure and recovers without polling', async () => {
  const user = userEvent.setup()
  const pending = deferred<Response>()
  const fetch = mockFetch().mockRejectedValueOnce(new TypeError(sentinel)).mockReturnValueOnce(pending.promise)
  render(<Status />)
  expect(await screen.findByText('Connection unverified')).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledOnce()
  await user.click(screen.getByRole('button', { name: 'Retry connection' }))
  expect(screen.getByRole('status')).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('Checking backend…')
  await act(async () => { pending.resolve(jsonResponse({ status: 'ready' })) })
  expect(screen.getByRole('status')).toHaveTextContent('Backend ready')
  expect(screen.queryByRole('button', { name: 'Retry connection' })).not.toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(2)
})


test('allows time for a cold start and distinguishes a readiness timeout from a rejected connection', async () => {
  vi.useFakeTimers()
  const pending = deferred<Response>()
  const fetch = mockFetch(() => pending.promise)
  render(<Status />)
  await act(async () => { await vi.advanceTimersByTimeAsync(15_001) })
  expect(screen.getByRole('status')).toHaveTextContent('Checking backend…')
  expect(fetch).toHaveBeenCalledOnce()
  await act(async () => { await vi.advanceTimersByTimeAsync(45_000) })
  expect(screen.getByRole('status')).toHaveTextContent('Readiness check timed out')
  expect(fetch).toHaveBeenCalledOnce()
})

test.each(['before', 'after'])('recovers when a validated API response arrives %s the initial failure', async (timing) => {
  const pending = deferred<Response>()
  let readinessCalls = 0
  const fetch = mockFetch(async (request) => {
    if (new URL(request.url).pathname.endsWith('/health/live')) return jsonResponse({ status: 'alive' })
    readinessCalls++
    return readinessCalls === 1 ? pending.promise : jsonResponse({ status: 'ready' })
  })
  render(<Status />)
  await act(async () => { await Promise.resolve() })
  if (timing === 'before') await act(async () => { await getLiveness() })
  await act(async () => { pending.reject(new TypeError('Startup connection failed')) })
  if (timing === 'after') {
    expect(screen.getByRole('status')).toHaveTextContent('Connection unverified')
    await act(async () => { await getLiveness() })
  }
  expect(await screen.findByText('Backend ready')).toBeVisible()
  await act(async () => { await getLiveness() })
  expect(readinessCalls).toBe(2)
  expect(fetch).toHaveBeenCalledTimes(4)
})

test('keeps a real readiness failure visible without repeated probes even when other requests work', async () => {
  let readinessCalls = 0
  mockFetch(async (request) => {
    if (new URL(request.url).pathname.endsWith('/health/live')) return jsonResponse({ status: 'alive' })
    readinessCalls++
    return jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 })
  })
  render(<Status />)
  expect(await screen.findByText('Backend not ready')).toBeVisible()
  await act(async () => { await getLiveness() })
  expect(await screen.findByText('Backend not ready')).toBeVisible()
  await act(async () => { await getLiveness() })
  expect(readinessCalls).toBe(2)
  expect(screen.getByRole('button', { name: 'Retry connection' })).toBeVisible()
})

test('readiness recovery respects Retry-After and waits for subsequent normal API traffic', async () => {
  vi.useFakeTimers()
  let readinessCalls = 0
  mockFetch(async (request) => {
    if (new URL(request.url).pathname.endsWith('/health/live')) return jsonResponse({ status: 'alive' })
    readinessCalls++
    return readinessCalls === 1 ? jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), {
      status: 503, headers: { 'Retry-After': '5' },
    }) : jsonResponse({ status: 'ready' })
  })
  render(<Status />)
  await act(async () => { await Promise.resolve() })
  expect(screen.getByRole('button', { name: 'Retry connection' })).toBeDisabled()
  await act(async () => { await getLiveness() })
  expect(readinessCalls).toBe(1)
  await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
  expect(screen.getByRole('button', { name: 'Retry connection' })).toBeEnabled()
  expect(readinessCalls).toBe(1)
  await act(async () => { await getLiveness() })
  expect(screen.getByRole('status')).toHaveTextContent('Backend ready')
  expect(readinessCalls).toBe(2)
})

test('successful API traffic does not leave backend marked unreachable after bounded recovery fails', async () => {
  let probes = 0
  mockFetch(async (request) => {
    if (new URL(request.url).pathname.endsWith('/health/live')) return jsonResponse({ status: 'alive' })
    probes++
    throw new TypeError('Readiness transport failure')
  })
  render(<Status />)
  await screen.findByText('Connection unverified')
  await act(async () => { await getLiveness() })
  await screen.findByText('Readiness unverified')
  await userEvent.setup().click(screen.getByText('Connection details'))
  expect(screen.getByText(/The readiness request did not complete/)).toBeVisible()
  expect(screen.getByText('Other API requests reached the backend, but readiness has not been verified.')).toBeVisible()
  await act(async () => { await getLiveness() })
  expect(probes).toBe(2)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Retry connection' }))
  expect(await screen.findByText('Connection unverified')).toBeVisible()
  expect(probes).toBe(3)
})
