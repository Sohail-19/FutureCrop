// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { Alert } from '../src/components/ui/Alert'
import { Badge } from '../src/components/ui/Badge'
import { Button } from '../src/components/ui/Button'
import { Card } from '../src/components/ui/Card'
import { EmptyState } from '../src/components/ui/EmptyState'
import { Input } from '../src/components/ui/Input'
import { PageHeader } from '../src/components/ui/PageHeader'
import { Select } from '../src/components/ui/Select'
import { Skeleton } from '../src/components/ui/Skeleton'
import { Spinner } from '../src/components/ui/Spinner'

test('the button calls its handler and is keyboard operable', async () => {
  const user = userEvent.setup()
  const click = vi.fn()
  render(<Button onClick={click}>Save profile</Button>)
  const button = screen.getByRole('button', { name: 'Save profile' })
  await user.click(button)
  await user.keyboard('{Enter}')
  expect(click).toHaveBeenCalledTimes(2)
  expect(button).toHaveAttribute('type', 'button')
})

test('disabled and loading buttons prevent activation and expose busy text', async () => {
  const user = userEvent.setup()
  const click = vi.fn()
  const { rerender } = render(<Button disabled onClick={click}>Submit</Button>)
  const disabled = screen.getByRole('button', { name: 'Submit' })
  expect(disabled).toBeDisabled()
  await user.click(disabled)
  rerender(<Button loading loadingText="Submitting…" onClick={click}>Submit</Button>)
  const loading = screen.getByRole('button', { name: 'Submitting…' })
  expect(loading).toBeDisabled()
  expect(loading).toHaveAttribute('aria-busy', 'true')
  await user.click(loading)
  expect(click).not.toHaveBeenCalled()
})

test('input labels, assistance, external descriptions, and validation follow the field', async () => {
  const user = userEvent.setup()
  const { rerender } = render(<>
    <p id="input-context">Optional profile label.</p>
    <Input id="farm-name" label="Farm name" helperText="Use a short name." aria-describedby="input-context" />
  </>)
  const input = screen.getByRole('textbox', { name: 'Farm name' })
  await user.click(screen.getByText('Farm name'))
  expect(input).toHaveFocus()
  await user.type(input, 'River farm')
  expect(input).toHaveValue('River farm')
  expect(input).toHaveAccessibleDescription('Optional profile label. Use a short name.')
  rerender(<>
    <p id="input-context">Optional profile label.</p>
    <Input id="farm-name" label="Farm name" helperText="Use a short name." error="Choose a shorter name." aria-describedby="input-context" />
  </>)
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAccessibleDescription('Optional profile label. Use a short name. Choose a shorter name.')
})

test('select exposes its label, disabled options, and changed value', async () => {
  const user = userEvent.setup()
  const change = vi.fn()
  render(<Select label="Display density" helperText="Choose a layout." error="Check this selection."
    onChange={change} options={[
      { value: 'compact', label: 'Compact' }, { value: 'standard', label: 'Standard' },
      { value: 'extended', label: 'Extended', disabled: true },
    ]} />)
  const select = screen.getByRole('combobox', { name: 'Display density' })
  expect(screen.getByRole('option', { name: 'Extended' })).toBeDisabled()
  await user.selectOptions(select, 'standard')
  expect(select).toHaveValue('standard')
  expect(change).toHaveBeenCalledOnce()
  expect(select).toHaveAccessibleDescription('Choose a layout. Check this selection.')
  expect(select).toHaveAttribute('aria-invalid', 'true')
})

test('alert content follows its requested live announcement behavior', () => {
  const { rerender } = render(<Alert heading="Registry unavailable" announcement="polite">Try again shortly.</Alert>)
  expect(screen.getByRole('status')).toHaveTextContent('Registry unavailable')
  expect(screen.getByRole('status')).toHaveTextContent('Try again shortly.')
  rerender(<Alert announcement="assertive">Request failed.</Alert>)
  expect(screen.getByRole('alert')).toHaveTextContent('Request failed.')
})

test('spinner announces a loading label and is silent when decorative', () => {
  const { rerender } = render(<Spinner label="Loading metadata…" />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading metadata…')
  rerender(<Spinner label="Loading metadata…" decorative />)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByText('Loading metadata…')).not.toBeInTheDocument()
})

test('empty state gives the reason and lets the user take the supplied action', async () => {
  const user = userEvent.setup()
  const retry = vi.fn()
  render(<EmptyState heading="No records" description="Start with a sample."
    action={<Button onClick={retry}>Use sample</Button>} />)
  expect(screen.getByRole('heading', { name: 'No records' })).toBeInTheDocument()
  expect(screen.getByText('Start with a sample.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Use sample' }))
  expect(retry).toHaveBeenCalledOnce()
})

test('page header exposes a level-one heading, description, and optional action', () => {
  render(<PageHeader title="Market Intelligence" description="Planned market tools."
    action={<Button>Return to modules</Button>} />)
  expect(screen.getByRole('heading', { level: 1, name: 'Market Intelligence' })).toBeInTheDocument()
  expect(screen.getByText('Planned market tools.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Return to modules' })).toBeInTheDocument()
})

test.each(['standard', 'glass', 'elevated'] as const)('a %s Card preserves its slots and remains static', async (surface) => {
  const user = userEvent.setup()
  const open = vi.fn()
  render(<Card surface={surface} aria-label="Specimen" role="region" header={<h2>Surface</h2>}
    footer={<Button onClick={open}>Continue</Button>}>
    <p>Card contents.</p>
  </Card>)
  const card = screen.getByRole('region', { name: 'Specimen' })
  expect(within(card).getByRole('heading', { name: 'Surface' })).toBeInTheDocument()
  expect(within(card).getByText('Card contents.')).toBeVisible()
  expect(card).not.toHaveAttribute('tabindex')
  expect(card).not.toHaveAttribute('surface')
  await user.click(within(card).getByRole('button', { name: 'Continue' }))
  expect(open).toHaveBeenCalledOnce()
})

test('busy and idle render the same button with one accessible label per state', async () => {
  const user = userEvent.setup()
  const click = vi.fn()
  const button = (loading: boolean) => <Button type="submit" loading={loading} loadingText="Loading profile" onClick={click}>Load</Button>
  const { rerender } = render(button(false))
  const idle = screen.getByRole('button', { name: 'Load' })
  expect(idle).toBeEnabled()
  expect(idle).toHaveAttribute('type', 'submit')
  rerender(button(true))
  const busy = screen.getByRole('button', { name: 'Loading profile' })
  expect(busy).toBe(idle)
  expect(busy).toBeDisabled()
  await user.click(busy)
  rerender(button(false))
  await user.click(idle)
  expect(click).toHaveBeenCalledOnce()
})

test('required and disabled fields preserve native semantics and accessible labels', () => {
  render(<>
    <Input label="Farm name" required error="Enter a name." />
    <Select label="District" required disabled options={[{ value: '', label: 'Choose a district' }]} />
  </>)
  const input = screen.getByRole('textbox', { name: 'Farm name' })
  expect(input).toBeRequired()
  expect(input).toHaveAccessibleDescription('Enter a name.')
  expect(screen.getByRole('combobox', { name: 'District' })).toBeDisabled()
  expect(screen.getByRole('combobox', { name: 'District' })).toBeRequired()
})

test('multiple select retains native listbox selection', async () => {
  const user = userEvent.setup()
  render(<Select label="Example choices" multiple options={[{ value: 'one', label: 'One' }, { value: 'two', label: 'Two' }]} />)
  const options = screen.getByRole('listbox', { name: 'Example choices' })
  await user.selectOptions(options, ['one', 'two'])
  expect(options).toHaveValue(['one', 'two'])
})

test('badges communicate their labels without adding live regions and skeletons are decorative', () => {
  const { container } = render(<>
    <Badge>Planned</Badge><Badge variant="success">Ready</Badge><Badge variant="warning">Review</Badge>
    <Badge variant="error">Unavailable</Badge><Badge variant="info">Information</Badge>
    <Skeleton />
  </>)
  for (const label of ['Planned', 'Ready', 'Review', 'Unavailable', 'Information']) expect(screen.getByText(label)).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(container.querySelector('div[aria-hidden="true"]')).toBeInTheDocument()
})
