import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Brand } from './components/layout/Brand'
import { Icon } from './components/Icon'
import { Alert } from './components/ui/Alert'
import { Badge } from './components/ui/Badge'
import { Button } from './components/ui/Button'
import { Card } from './components/ui/Card'
import { EmptyState } from './components/ui/EmptyState'
import { Input } from './components/ui/Input'
import { PageHeader } from './components/ui/PageHeader'
import { Select } from './components/ui/Select'
import { Skeleton } from './components/ui/Skeleton'
import { Spinner } from './components/ui/Spinner'
import { ThemeSelector } from './components/ui/ThemeSelector'
import { moduleNavigation } from './navigation/modules'

const buttonVariants = [
  { variant: 'primary', label: 'Primary' },
  { variant: 'secondary', label: 'Secondary' },
  { variant: 'outline', label: 'Outline' },
  { variant: 'ghost', label: 'Ghost' },
  { variant: 'danger', label: 'Danger' },
] as const

const densities = [
  { value: 'comfortable', label: 'Comfortable', spacing: 'gap-5 p-6' },
  { value: 'compact', label: 'Compact', spacing: 'gap-2 p-3' },
] as const

type PreviewDensity = (typeof densities)[number]

const swatches = [
  { name: 'Primary', className: 'bg-primary' },
  { name: 'Secondary', className: 'bg-secondary' },
  { name: 'Accent', className: 'bg-accent' },
  { name: 'Background', className: 'bg-canvas' },
  { name: 'Surface', className: 'bg-surface' },
  { name: 'Primary text', className: 'bg-ink' },
]

const headingClass = 'text-lg font-semibold tracking-tight'

export function DesignSystemShowcase() {
  const [buttonFeedback, setButtonFeedback] = useState('')
  const [label, setLabel] = useState('')
  const [density, setDensity] = useState<PreviewDensity>(densities[0])
  const [preview, setPreview] = useState<{ label: string; density: PreviewDensity } | null>(null)
  const [labelError, setLabelError] = useState('')
  const [formFeedback, setFormFeedback] = useState('')
  const labelInput = useRef<HTMLInputElement>(null)

  function submitPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const previewLabel = label.trim()

    if (!previewLabel) {
      setLabelError('Enter a preview label.')
      setFormFeedback('')
      labelInput.current?.focus()
      return
    }

    setLabelError('')
    setPreview({ label: previewLabel, density })
    setFormFeedback(`Preview updated: ${previewLabel} · ${density.label}`)
  }

  function useExample() {
    setLabel('Example card')
    setLabelError('')
    setFormFeedback('')
    labelInput.current?.focus()
  }

  function resetPreview() {
    setPreview(null)
    setLabel('')
    setDensity(densities[0])
    setLabelError('')
    setFormFeedback('Preview reset.')
    labelInput.current?.focus()
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-10">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="rounded-panel bg-hero px-5 py-6 text-hero-ink sm:px-8 sm:py-8">
          <PageHeader
            title="FutureCrop"
            description="Design system for the agricultural decision support platform."
            action={<Badge>Development preview</Badge>}
          />
        </div>

        <section aria-labelledby="planned-modules" className="min-w-0">
          <Card header={<h2 className={headingClass} id="planned-modules">Planned modules</h2>}>
            <ul className="grid list-disc gap-1.5 text-sm ps-5 marker:text-primary">
              {moduleNavigation.map(({ id, name }) => <li key={id}>{name}</li>)}
            </ul>
          </Card>
        </section>
      </div>

      <div className="sticky top-0 z-10 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-panel border border-line bg-elevated px-4 py-2">
        <Brand />
        <ThemeSelector />
      </div>

      <section aria-labelledby="surfaces" className="mt-9">
        <h2 id="surfaces" className="mb-4 text-2xl font-bold tracking-tight">Card surfaces</h2>
        <div className="surface-specimen grid gap-4 rounded-panel border border-line p-4 md:grid-cols-3">
          <Card header={<h3 className={headingClass}>Standard</h3>}>
            <p className="text-sm text-muted">An opaque surface for forms and detailed content.</p>
          </Card>
          <Card surface="glass" header={<h3 className={headingClass}>Glass</h3>}>
            <p className="text-sm text-muted">A translucent surface for short content on a controlled background.</p>
          </Card>
          <Card surface="elevated" header={<h3 className={headingClass}>Elevated</h3>}>
            <p className="text-sm text-muted">An opaque surface with a stronger shadow.</p>
          </Card>
        </div>
      </section>

      <section className="mt-9" aria-labelledby="components">
        <h2 id="components" className="mb-4 text-2xl font-bold tracking-tight">Shared components</h2>
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Card header={<h3 className={headingClass}>Buttons</h3>}>
            <div className="flex flex-wrap gap-2">
              {buttonVariants.map(({ variant, label }) => (
                <Button
                  key={variant}
                  variant={variant}
                  size={variant === 'ghost' || variant === 'outline' ? 'sm' : variant === 'primary' ? 'lg' : 'md'}
                  onClick={() => setButtonFeedback(`${label} button activated.`)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled size="sm">Disabled</Button>
              <Button loading size="sm" loadingText="Loading preview">Prepare preview</Button>
            </div>
            <p role="status" className="mt-4 min-h-5 text-sm text-muted">{buttonFeedback}</p>
            <a href="#form-controls" className="interactive-card mt-4 flex min-h-11 items-center justify-between gap-2 rounded-control border px-3 py-2 text-sm font-semibold text-action-ink">
              Go to form controls <Icon name="forward" className="size-4" />
            </a>
          </Card>

          <Card id="form-controls" className="scroll-mt-20" header={<h3 className={headingClass}>Form controls</h3>}
            footer={<p className="text-sm text-muted">This example stays in the browser.</p>}>
            <form className="grid gap-4" noValidate onSubmit={submitPreview}>
              <Input
                label="Preview label"
                placeholder="Example card"
                helperText="Use a short label for the example."
                error={labelError}
                required
                ref={labelInput}
                value={label}
                onChange={(event) => {
                  setLabel(event.target.value)
                  setLabelError('')
                }}
              />
              <Select
                label="Display density"
                options={densities}
                helperText="Apply the selection to change the card spacing."
                value={density.value}
                onChange={(event) => {
                  const selected = densities.find((option) => option.value === event.target.value)
                  if (selected) setDensity(selected)
                }}
              />
              <div>
                <Button type="submit">Apply preview</Button>
              </div>
              <p role="status" className="text-sm wrap-anywhere text-muted">{formFeedback}</p>
            </form>
            <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
              <Input label="Disabled input" placeholder="Unavailable" disabled />
              <Select label="Disabled select" options={densities} disabled />
            </div>
          </Card>

          <Card header={<h3 className={headingClass}>Status badges</h3>}>
            <ul className="flex flex-wrap gap-2">
              <li><Badge>Neutral</Badge></li>
              <li><Badge variant="success">Success</Badge></li>
              <li><Badge variant="warning">Warning</Badge></li>
              <li><Badge variant="error">Error</Badge></li>
              <li><Badge variant="info">Information</Badge></li>
            </ul>
          </Card>

          <Card header={<h3 className={headingClass}>Alerts</h3>}>
            <div className="grid gap-2 xl:grid-cols-2">
              <Alert heading="Information">A note about the current view.</Alert>
              <Alert heading="Success" variant="success">An action completed.</Alert>
              <Alert heading="Warning" variant="warning">Review before continuing.</Alert>
              <Alert heading="Error" variant="error">Check the required input.</Alert>
            </div>
          </Card>

          <Card header={<h3 className={headingClass}>Loading states</h3>}>
            <div className="grid gap-3 text-muted">
              <Spinner label="Loading example" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-4/5" />
              <p className="mt-1 text-sm">
                <span className="motion-reduce:hidden">Motion follows your device preference.</span>
                <span className="hidden motion-reduce:inline">Reduced motion is on. Loading indicators stay visible.</span>
              </p>
            </div>
          </Card>

          <Card footer={preview && <Button variant="outline" onClick={resetPreview}>Reset preview</Button>}>
            {preview ? (
              <div className={`grid min-w-0 justify-items-start rounded-control bg-neutral-soft ${preview.density.spacing}`}>
                <Badge>{preview.density.label}</Badge>
                <h3 className={`${headingClass} max-w-full wrap-anywhere`}>{preview.label}</h3>
              </div>
            ) : (
              <EmptyState
                heading="No preview items"
                description="Try a sample label in the form controls above."
                visual={<Icon name="dashboard" />}
                action={<Button variant="outline" onClick={useExample}>Use sample label</Button>}
              />
            )}
          </Card>
        </div>
      </section>

      <section className="mt-9" aria-labelledby="foundations">
        <h2 id="foundations" className="mb-4 text-2xl font-bold tracking-tight">Design tokens</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Card header={<h3 className={headingClass}>Typography</h3>}>
            <div className="grid gap-3">
              <p className="font-heading text-display font-bold tracking-tight text-primary">Display</p>
              <p className="font-heading text-lead font-semibold">Intelligence for smarter farming</p>
              <p>Body text for instructions and explanations.</p>
              <p className="text-sm text-muted">Muted text for supporting details.</p>
              <p lang="hi" className="leading-relaxed">खेती के लिए सही जानकारी</p>
              <p className="font-heading tabular-nums"><span lang="hi">₹ ०१२३४५६७८९</span> · 0123456789</p>
            </div>
          </Card>

          <Card header={<h3 className={headingClass}>Color palette</h3>}>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {swatches.map(({ name, className }) => (
                <li key={name} className="grid min-w-0 gap-1.5 text-sm text-muted">
                  <span aria-hidden="true" className={`h-11 rounded-control border border-line ${className}`} />
                  {name}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </section>
    </main>
  )
}
