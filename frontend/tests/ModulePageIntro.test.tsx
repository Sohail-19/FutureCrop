// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { expect, test } from 'vitest'
import { moduleNavigation } from '../src/navigation/modules'
import type { ModuleNavigationItem } from '../src/navigation/modules'
import { ModulePageIntro } from '../src/pages/ModulePageIntro'
import { BackToDashboard } from '../src/pages/BackToDashboard'
import { i18n } from '../src/i18n'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules } from './fixtures/api'

const crop = moduleNavigation.find(({ id }) => id === 'crop')!
const market = moduleNavigation.find(({ id }) => id === 'market')!

function moduleView(module: ModuleNavigationItem) {
  return <MemoryRouter initialEntries={[module.path]}><Routes>
    <Route path="/" element={<h1>Dashboard reached</h1>} />
    <Route path="*" element={<><BackToDashboard /><ModulePageIntro module={module} /></>} />
  </Routes></MemoryRouter>
}

test.each(registryModules)('$name renders its matching status without a planned count', async (entry) => {
  const metadata = moduleNavigation.find((item) => item.id === entry.id)
  expect(metadata).toBeDefined()
  if (!metadata) throw new Error('Expected navigation metadata for the module.')
  const fetch = mockFetch(async () => jsonResponse(entry))
  render(moduleView(metadata))
  expect(screen.getByRole('heading', { level: 1, name: entry.name })).toBeInTheDocument()
  expect(screen.queryByText(/planned features/i)).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Loading module status…')
  expect(await screen.findByText(entry.status === 'available' ? 'Tools available' : 'Some tools available')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(entry.status === 'available' ? 'Tools available' : 'Some tools available')
  expect(new URL(fetch.mock.calls[0][0].url).pathname).toBe(`/preview/api/v1/${entry.id}/status`)
  expect(fetch).toHaveBeenCalledOnce()
})

test('failed module status retries and the Back link returns to Dashboard', async () => {
  const user = userEvent.setup()
  const fetch = mockFetch()
    .mockResolvedValueOnce(jsonResponse(errorEnvelope('NOT_FOUND'), { status: 404 }))
    .mockResolvedValueOnce(jsonResponse(registryModules[0]))
  render(moduleView(crop))
  expect(await screen.findByText('Module status unavailable')).toBeInTheDocument()
  expect(screen.queryByText('10 planned features')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Retry module status' }))
  expect(await screen.findByText('Some tools available')).toBeInTheDocument()
  expect(screen.queryByText('Module status unavailable')).not.toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(2)
  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(screen.getByRole('heading', { name: 'Dashboard reached' })).toBeInTheDocument()
})

test('rejects metadata returned for another module', async () => {
  mockFetch(async () => jsonResponse({ ...registryModules[1], planned_features: 987 }))
  render(moduleView(crop))
  expect(await screen.findByText(/unexpected response/)).toBeInTheDocument()
  expect(screen.queryByText('987 planned features')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Crop Intelligence' })).toBeInTheDocument()
})

test('rapid switching aborts the old module without showing its late data or a cancellation alert', async () => {
  const first = deferred<Response>()
  const next = deferred<Response>()
  const fetch = mockFetch().mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise)
  const { rerender } = render(moduleView(crop))
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  const signal = fetch.mock.calls[0][0].signal
  rerender(moduleView(market))
  expect(signal.aborted).toBe(true)
  expect(screen.getByRole('status')).toHaveTextContent('Loading module status…')
  await act(async () => { next.resolve(jsonResponse(registryModules[2])) })
  await act(async () => { first.resolve(jsonResponse({ ...registryModules[0], planned_features: 987 })) })
  expect(screen.getByRole('heading', { name: 'Market Intelligence' })).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Some tools available')
  expect(screen.queryByText('987 planned features')).not.toBeInTheDocument()
  expect(screen.queryByText('Module status unavailable')).not.toBeInTheDocument()
})


test('unavailable module capability remains explicit in both languages without a planned count', async () => {
  mockFetch(async () => jsonResponse({ ...registryModules[0], status: 'planned' }))
  render(moduleView(crop))
  expect(await screen.findByText('Tools unavailable')).toBeVisible()
  await act(async () => { await i18n.changeLanguage('hi') })
  try {
    expect(screen.getByText('सुविधाएँ उपलब्ध नहीं हैं')).toBeVisible()
    expect(screen.queryByText(/स्वीकृत सुविधाएँ|प्रस्तावित सुविधाएँ/)).not.toBeInTheDocument()
  } finally {
    await act(async () => { await i18n.changeLanguage('en') })
  }
})
