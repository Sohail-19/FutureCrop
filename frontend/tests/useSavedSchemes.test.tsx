// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { getSavedSchemes, removeSavedScheme, saveScheme } from '../src/api/schemes'
import type { SavedPage, SavedScheme } from '../src/api/schemes'
import type { AuthUser } from '../src/auth/useAuth'
import { useSavedSchemes } from '../src/pages/schemes/useSavedSchemes'

vi.mock('../src/api/schemes', () => ({
  getSavedSchemes: vi.fn(), removeSavedScheme: vi.fn(), saveScheme: vi.fn(),
}))

const owner = { uid: 'owner', async getIdToken() { return 'fixture.' + this.uid + '.token' } }
const other = { uid: 'other', getIdToken: owner.getIdToken }
const empty: SavedPage = { items: [], next_after: null }
const bookmark: SavedScheme = {
  scheme_id: 'fixture-scheme', saved_at: '2026-12-15T00:00:00Z', catalog_state: 'removed', scheme: null,
}

beforeEach(() => { vi.resetAllMocks() })

test('account switching cancels and discards the previous owner bookmark page', async () => {
  const delayed = Promise.withResolvers<SavedPage>()
  vi.mocked(getSavedSchemes).mockImplementation(async (token) => await token() === 'fixture.owner.token' ? delayed.promise : empty)
  const { result, rerender } = renderHook(({ user }: { user: AuthUser | null }) => useSavedSchemes(user),
    { initialProps: { user: owner as AuthUser | null } })
  await waitFor(() => expect(getSavedSchemes).toHaveBeenCalledTimes(1))
  const signal = vi.mocked(getSavedSchemes).mock.calls[0][2]?.signal
  rerender({ user: other })
  expect(signal?.aborted).toBe(true)
  await waitFor(() => expect(result.current.view).toEqual({ status: 'ready', data: empty }))
  await act(async () => { delayed.resolve({ items: [bookmark], next_after: null }) })
  expect(result.current.view).toEqual({ status: 'ready', data: empty })
  rerender({ user: null })
  expect(result.current.view).toEqual({ status: 'guest' })
})

test('rapid repeat action performs one save and removal updates the local list without rereading', async () => {
  vi.mocked(getSavedSchemes).mockImplementation(async (token, after) => {
    expect(await token()).toBe('fixture.owner.token')
    return after ? empty : { items: [{ ...bookmark, scheme_id: 'earlier' }], next_after: 'earlier' }
  })
  const pending = Promise.withResolvers<SavedScheme>()
  vi.mocked(saveScheme).mockImplementation(async (_id, token) => {
    expect(await token()).toBe('fixture.owner.token')
    return pending.promise
  })
  vi.mocked(removeSavedScheme).mockImplementation(async (_id, token) => {
    expect(await token()).toBe('fixture.owner.token')
    return { deleted: true }
  })
  const { result } = renderHook(() => useSavedSchemes(owner))
  await waitFor(() => expect(result.current.view.status).toBe('ready'))
  expect(result.current.actionFor(bookmark.scheme_id)).toBeUndefined()
  await act(async () => result.current.act({ action: 'more' }))
  act(() => {
    const first = result.current.actionFor(bookmark.scheme_id)
    first?.perform()
    first?.perform()
  })
  expect(saveScheme).toHaveBeenCalledTimes(1)
  await act(async () => { pending.resolve(bookmark) })
  expect(result.current.actionFor(bookmark.scheme_id)?.action).toBe('remove')
  await act(async () => result.current.act({ action: 'remove', id: bookmark.scheme_id }))
  expect(removeSavedScheme).toHaveBeenCalledTimes(1)
  expect(getSavedSchemes).toHaveBeenCalledTimes(2)
  expect(result.current.actionFor(bookmark.scheme_id)?.action).toBe('save')
})
