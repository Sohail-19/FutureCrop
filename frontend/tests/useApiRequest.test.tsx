// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { expect, test, vi } from 'vitest'
import type { ReadOptions } from '../src/api/client'
import { clientError, responseError } from '../src/api/errors'
import { useApiRequest } from '../src/hooks/useApiRequest'
import { deferred } from './fixtures/api'

const mockRequest = () => vi.fn<(options: ReadOptions) => Promise<string>>()

test('starts in loading and exposes the successful response', async () => {
  const pending = deferred<string>()
  const request = mockRequest().mockReturnValue(pending.promise)
  const { result } = renderHook(() => useApiRequest(request))
  expect(result.current.state).toEqual({ status: 'loading' })
  await act(async () => { pending.resolve('registry result') })
  expect(result.current.state).toEqual({ status: 'success', data: 'registry result' })
  expect(request).toHaveBeenCalledOnce()
})

test('reports API errors and returns to loading and success on manual retry', async () => {
  const first = deferred<string>()
  const next = deferred<string>()
  const failure = clientError('network')
  const request = mockRequest().mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise)
  const { result } = renderHook(() => useApiRequest(request))
  await act(async () => { first.reject(failure) })
  expect(result.current.state).toEqual({ status: 'error', error: failure })
  act(() => { result.current.retry() })
  expect(result.current.state).toEqual({ status: 'loading' })
  await act(async () => { next.resolve('recovered') })
  expect(result.current.state).toEqual({ status: 'success', data: 'recovered' })
  expect(request).toHaveBeenCalledTimes(2)
})

test('maps an unexpected rejection to a safe client error', async () => {
  const request = mockRequest().mockRejectedValue(new Error('/private/demo path, raw exception'))
  const { result } = renderHook(() => useApiRequest(request))
  await waitFor(() => expect(result.current.state).toMatchObject({
    status: 'error', error: { code: 'CLIENT_ERROR' },
  }))
  expect(result.current.state).toEqual({ status: 'error', error: clientError('client') })
})

test('aborts the ongoing request on unmount', async () => {
  const pending = deferred<string>()
  const request = mockRequest().mockReturnValue(pending.promise)
  const { unmount } = renderHook(() => useApiRequest(request))
  await waitFor(() => expect(request).toHaveBeenCalledOnce())
  const signal = request.mock.calls[0][0].signal
  expect(signal?.aborted).toBe(false)
  unmount()
  expect(signal?.aborted).toBe(true)
  await act(async () => { pending.reject(clientError('cancelled')) })
})

test('clears results for changed requests and rejects obsolete response ordering', async () => {
  const first = deferred<string>()
  const obsolete = deferred<string>()
  const latest = deferred<string>()
  const initialRequest = mockRequest().mockReturnValue(first.promise)
  const obsoleteRequest = mockRequest().mockReturnValue(obsolete.promise)
  const latestRequest = mockRequest().mockReturnValue(latest.promise)
  const { result, rerender } = renderHook(({ request }) => useApiRequest(request), {
    initialProps: { request: initialRequest },
  })
  await act(async () => { first.resolve('initial') })
  rerender({ request: obsoleteRequest })
  expect(result.current.state).toEqual({ status: 'loading' })
  await waitFor(() => expect(obsoleteRequest).toHaveBeenCalledOnce())
  rerender({ request: latestRequest })
  expect(obsoleteRequest.mock.calls[0][0].signal?.aborted).toBe(true)
  await act(async () => { latest.resolve('latest') })
  await act(async () => { obsolete.resolve('obsolete') })
  expect(result.current.state).toEqual({ status: 'success', data: 'latest' })
})

test('expected API cancellation does not produce a visible error state', async () => {
  const pending = deferred<string>()
  const request = mockRequest().mockReturnValue(pending.promise)
  const { result } = renderHook(() => useApiRequest(request))
  await act(async () => { pending.reject(clientError('cancelled')) })
  expect(request).toHaveBeenCalledOnce()
  expect(result.current.state).toEqual({ status: 'loading' })
})

test('ignores duplicate retry calls from a stale closure or an active request', async () => {
  const next = deferred<string>()
  const request = mockRequest().mockRejectedValueOnce(clientError('network')).mockReturnValueOnce(next.promise)
  const { result } = renderHook(() => useApiRequest(request))
  await waitFor(() => expect(result.current.state.status).toBe('error'))
  const retry = result.current.retry
  act(() => { retry(); retry(); retry() })
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  act(() => { retry(); result.current.retry() })
  await act(async () => { next.resolve('recovered') })
  expect(result.current.state.status).toBe('success')
  expect(request).toHaveBeenCalledTimes(2)
})

test('StrictMode sends one request and aborts it on cleanup', async () => {
  const request = mockRequest().mockResolvedValue('ready')
  const { result, unmount } = renderHook(() => useApiRequest(request), { wrapper: StrictMode })
  await waitFor(() => expect(result.current.state).toEqual({ status: 'success', data: 'ready' }))
  expect(request).toHaveBeenCalledOnce()
  const signal = request.mock.calls[0][0].signal
  expect(signal?.aborted).toBe(false)
  unmount()
  expect(signal?.aborted).toBe(true)
})

test('blocks both retry and refresh during cooldown and never retries automatically', async () => {
  vi.useFakeTimers()
  const request = mockRequest().mockRejectedValueOnce(responseError(429, { retryAfterSeconds: 10 }))
    .mockResolvedValue('recovered')
  const { result } = renderHook(() => useApiRequest(request))
  await act(async () => { await Promise.resolve() })
  expect(result.current.state.status).toBe('error')
  act(() => { result.current.retry(); result.current.refresh() })
  expect(request).toHaveBeenCalledOnce()
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
  expect(request).toHaveBeenCalledOnce()
  await act(async () => { result.current.retry() })
  expect(request).toHaveBeenCalledTimes(2)
  expect(result.current.state).toEqual({ status: 'success', data: 'recovered' })
})
