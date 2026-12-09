# FutureCrop design system

The frontend uses Tailwind CSS v4 and the official Vite plugin. The CSS-first theme lives in [frontend/src/index.css](../frontend/src/index.css). Shared UI lives in [frontend/src/components/ui](../frontend/src/components/ui). The [design-system showcase](../frontend/src/DesignSystemShowcase.tsx) assembles examples with local state and is available at `/dev/design-system` only on the Vite development server.

## Design principles

- Start with a single-column mobile layout. Give inputs, primary actions, and important status messages clear placement.
- Use agricultural green for primary actions, warm neutrals for surfaces, and amber for limited emphasis. Reserve stronger colors for their intended meanings.
- Keep text readable, tap targets generous, layout spacing consistent, and shadow and motion restrained.
- Use system fonts and lightweight local presentation. Keep development examples clearly labeled and use verified data when building product modules.

## Semantic colors

| Token | Value | Use |
|---|---|---|
| `primary`, `on-primary` | `#14532D`, `#FFFFFF` | Primary actions and dark branded surfaces with white text |
| `secondary`, `secondary-soft` | `#16A34A`, `#E6F4E7` | Secondary brand accents and soft control backgrounds. Use dark primary text on the soft surface. |
| `accent` | `#D97706` | Limited visual emphasis, including the palette sample |
| `canvas`, `surface` | `#F7F8F2`, `#FFFFFF` | Page background and card/form surfaces |
| `ink`, `muted` | `#17251D`, `#48584E` | Main text and readable supporting text |
| `line`, `control` | `#D8E1D7`, `#758678` | Decorative separators and stronger interactive boundaries |
| `focus` | `#166534` | Visible focus outline on light surfaces |
| `neutral-soft`, `neutral-ink` | `#EEF2ED`, `#34483A` | Neutral status |
| `success-soft`, `success-ink` | `#E6F4E7`, `#14532D` | Successful operations |
| `warning-soft`, `warning-ink` | `#FFF1D2`, `#78350F` | Caution and review needed |
| `error-soft`, `error-ink` | `#FCE9E7`, `#991B1B` | Errors and validation feedback |
| `info-soft`, `info-ink` | `#E9F1FB`, `#1E426E` | Information and help |
| `danger`, `on-danger` | `#B42318`, `#FFFFFF` | Destructive action styling |
| `disabled-surface`, `disabled-ink` | `#EDF0EB`, `#526055` | Disabled controls and their labels |

Pair colors by role. For normal text, target at least 4.5:1. For meaningful control boundaries and focus indicators, target at least 3:1 against adjacent colors. Use dark text on the soft secondary and status surfaces. Reserve saturated secondary and accent for decorative use unless a specific text pairing has been verified. Give each status a text label so its meaning survives without color.

The showcase's tested token pairs reached minimum contrast ratios of **5.77:1 for text** and **3.86:1 for focus and control boundaries**. Recheck new pairings, hover states, and surfaces as modules are added.

## Typography, spacing, and motion

| Foundation | Convention |
|---|---|
| Typeface | System UI with locally available Devanagari fallbacks including Noto Sans Devanagari, Devanagari Sangam MN, and Mangal. |
| Type scale | Fluid display heading from 2.5rem to 4.5rem, 1.125rem lead, 1rem body and form controls, and 0.875rem supporting text. Use the 0.75rem badge size for short, high-contrast labels. |
| Weight | 500 for emphasis, 600 for controls and section headings, and 700 for display headings. |
| Spacing | Use the 4px scale. Start with 16px page gutters and card padding on small screens. Increase gutters before widening text measures. |
| Radii and elevation | 10px controls and 16px panels. Use the subtle panel shadow on cards and a solid border to delineate surfaces. |
| Focus | Use the shared 2px outline with 3px offset. Check contrast if placing a control on a new background. |
| Motion | Use short 150ms color transitions. Spinner and skeleton motion use `motion-safe:` so they stay visible without animation when reduced motion is requested. |

## Component inventory

| Component | Use and API |
|---|---|
| [Button](../frontend/src/components/ui/Button.tsx) | Primary, secondary, outline, ghost, and danger variants. Sizes `sm`, `md`, and `lg`. Accepts native button attributes and defaults to `type="button"`. Loading disables activation, sets `aria-busy`, and displays a loading label. |
| [Card](../frontend/src/components/ui/Card.tsx) | Consistent surface and spacing. Pass body content as children and supply optional `header` and `footer` slots. |
| [Input](../frontend/src/components/ui/Input.tsx) and [Select](../frontend/src/components/ui/Select.tsx) | Native controls with labels, helper text, errors, and disabled states. Select takes an `options` array. Both associate supplied descriptions and errors with the control. |
| [Badge](../frontend/src/components/ui/Badge.tsx) | Neutral, success, warning, error, and information status labels. |
| [Alert](../frontend/src/components/ui/Alert.tsx) | Information, success, warning, and error messages. Use `announcement="polite"` for live status updates and `"assertive"` for urgent messages. Static messages default to ordinary content. |
| [Spinner](../frontend/src/components/ui/Spinner.tsx) | Standalone loading status with visible text. Set `decorative` when the parent supplies the loading text. |
| [Skeleton](../frontend/src/components/ui/Skeleton.tsx) | Decorative shape for expected content. Provide dimensions and pair it with a named loading state on the region. |
| [EmptyState](../frontend/src/components/ui/EmptyState.tsx) | Heading and description with optional action and decorative visual. |
| [PageHeader](../frontend/src/components/ui/PageHeader.tsx) | Responsive page title, optional description, and action area. Use once per view. |

### Form controls and status

```tsx
<Input
  label="Farm name"
  name="farmName"
  helperText="Choose a name you will recognize."
  error={nameError}
/>
<Select
  label="Language"
  name="language"
  options={[{ value: 'en', label: 'English' }, { value: 'hi', label: 'Hindi' }]}
/>
<Button type="submit" loading={saving} loadingText="Saving…">Save</Button>
```

The field components generate unique IDs by default. Supply an explicit ID when another element needs to reference the control. Keep progress or completion announcements outside a disabled button for async workflows.

### Loading and empty states

```tsx
<Card header={<h2>Saved locations</h2>}>
  {loading ? (
    <div aria-busy="true">
      <Spinner label="Loading saved locations…" />
      <Skeleton className="mt-3 h-4 w-2/3" />
    </div>
  ) : (
    <EmptyState heading="No saved locations" description="Save a location to find it again." />
  )}
</Card>
```

## Responsive and accessibility conventions

- Use one page heading and an ordered heading hierarchy. Keep source order aligned with the reading and tab sequence.
- Keep native buttons and form controls at least 44px high where space permits. Use persistent labels, associate errors, and keep keyboard focus visible.
- Stack sections on the narrowest screens and add columns only when content fits. Check 320, 393, 768, 1024, and 1440px widths. Recheck equivalent layouts with Hindi text, zoom, and device input.
- Prefer text explanations for states and decisions. Provide readable data alternatives for future charts and include source, unit, and freshness labels for product data.
- Start future modules with the shared components and semantic tokens. Add an API variant or token when a repeated case calls for it. Review new UI with keyboard navigation, reduction of motion, and assistive technology where available.

## Application layout and navigation

- Keep the shell mounted across routes. Use the primary navigation landmark and the shared main content container. Retain the skip link as the first keyboard stop. Update the page title and reset scroll and focus to the named main region when the path changes.
- Use the scrollable forest-green sidebar at widths of 64rem and above. Its active item uses the pale-green surface, forest-green text, and `aria-current="page"`. Light focus outlines distinguish keyboard focus on dark surfaces.
- At narrower widths, use the header menu button and native modal dialog. The opener exposes its expanded state. Opening focuses the close button, and Tab and Shift+Tab wrap within the drawer. The modal makes underlying controls inert and locks page scrolling. Close, Escape, backdrop dismissal, and selection of the current route return focus to the opener. Changing routes focuses the next page. Resizing to desktop dismisses the drawer, restores scroll, and moves focus to main content. Transitions respect reduced motion.
- Give dashboard modules one link per card. Use a shared `PageHeader` and a textual planned status on placeholder routes. Keep SVG icons decorative when their controls or links already have text labels. Follow the [navigation metadata](../frontend/src/navigation/modules.ts) for labels, routes, and icons.
