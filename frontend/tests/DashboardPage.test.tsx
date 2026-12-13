// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { expect, test } from 'vitest'
import { DashboardPage } from '../src/pages/DashboardPage'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules, sentinel } from './fixtures/api'

function renderDashboard() {
  return render(<MemoryRouter><Routes>
    <Route path="/" element={<DashboardPage />} />
    <Route path="/weather" element={<h1>Weather route reached</h1>} />
  </Routes></MemoryRouter>)
}

function expectRegistry(total: number, modules = registryModules) {
  expect(screen.getByText('Registered modules', { selector: 'dt' }).parentElement).toHaveTextContent(`Registered modules${modules.length}`)
  expect(screen.getByText('Planned features', { selector: 'dt' }).parentElement).toHaveTextContent(`Planned features${total}`)
  for (const module of modules) {
    const card = screen.getByRole('link', { name: module.name })
    expect(card).toHaveAttribute('href', `/${module.id}`)
    expect(within(card).getByText(({ available: 'Available', partial: 'Partially available', planned: 'Planned' } as const)[module.status])).toBeInTheDocument()
    expect(card).toHaveTextContent(`${module.planned_features} planned features`)
  }
}

test('keeps five links available during loading and renders counts from the real registry contract', async () => {
  const pending = deferred<Response>()
  const fetch = mockFetch(() => pending.promise)
  renderDashboard()
  expect(screen.getByRole('status')).toHaveTextContent('Loading module metadata…')
  expect(screen.getAllByRole('link')).toHaveLength(5)
  expect(screen.queryByText('64')).not.toBeInTheDocument()
  await act(async () => { pending.resolve(jsonResponse({ modules: registryModules, total_planned_features: 64 })) })
  expect(screen.getByRole('status')).toHaveTextContent('5 registered modules, 64 planned features.')
  expectRegistry(64)
  expect(new URL(fetch.mock.calls[0][0].url).pathname).toBe('/preview/api/v1/modules')
  expect(fetch).toHaveBeenCalledOnce()
})

test('failed discovery retains functional route links and hides live counts', async () => {
  const user = userEvent.setup()
  mockFetch(async () => jsonResponse(errorEnvelope('INTERNAL_ERROR'), { status: 500 }))
  renderDashboard()
  expect(await screen.findByText('Live module metadata unavailable')).toBeInTheDocument()
  expect(screen.queryByText('Registered modules')).not.toBeInTheDocument()
  expect(screen.queryByText(/^\d+ planned features$/)).not.toBeInTheDocument()
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
  expect(screen.getAllByRole('link')).toHaveLength(5)
  await user.click(screen.getByRole('link', { name: 'AgriWeather Intelligence' }))
  expect(screen.getByRole('heading', { name: 'Weather route reached' })).toBeInTheDocument()
})

test('rejects invalid discovery and joins the reordered retry result by module ID', async () => {
  const user = userEvent.setup()
  const alternate = registryModules.map((module, index) => ({ ...module, planned_features: 20 + index }))
  const fetch = mockFetch()
    .mockResolvedValueOnce(jsonResponse({ modules: registryModules, total_planned_features: 70 }))
    .mockResolvedValueOnce(jsonResponse({ modules: [...alternate].reverse(), total_planned_features: 110 }))
  renderDashboard()
  expect(await screen.findByText(/unexpected response/)).toBeInTheDocument()
  expect(screen.queryByText('70')).not.toBeInTheDocument()
  expect(screen.queryByText('Registered modules')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Retry module discovery' }))
  expect(await screen.findByText('110')).toBeInTheDocument()
  expect(screen.getAllByRole('link').map((card) => card.getAttribute('href'))).toEqual(['/weather', '/crop', '/market', '/schemes', '/assistant'])
  expectRegistry(110, alternate)
  expect(screen.queryByText('Live module metadata unavailable')).not.toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('Explore modules focuses the module heading and retains the first actual destination', async () => {
  const user = userEvent.setup()
  mockFetch(async () => jsonResponse({ modules: registryModules, total_planned_features: 64 }))
  renderDashboard()
  await screen.findByText('64')
  await user.click(screen.getByRole('button', { name: 'Explore modules' }))
  expect(screen.getByRole('heading', { name: 'Modules' })).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('link', { name: 'AgriWeather Intelligence' })).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('heading', { name: 'Weather route reached' })).toBeVisible()
})
