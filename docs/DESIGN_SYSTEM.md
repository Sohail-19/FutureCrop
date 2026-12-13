# FutureCrop design system

The frontend uses Tailwind CSS v4 and the official Vite plugin. This document describes the implemented system. The [approved UI/UX blueprint](UI_UX_BLUEPRINT.md) defines later visual work. Tailwind maps utilities to semantic CSS variables in [index.css](../frontend/src/index.css) and [themes.css](../frontend/src/styles/themes.css). The [development showcase](../frontend/src/DesignSystemShowcase.tsx) has working controls, Light/Dark/System, and English and Hindi type specimens. It works without the API and is excluded from production.

## Design principles

- Start with a single-column mobile layout. Give inputs, primary actions, and important status messages clear placement.
- Use Emerald Frost and Midnight Emerald semantic surfaces, emerald primary actions, and a harvest accent for limited decorative emphasis.
- Keep text readable, tap targets generous, layout spacing consistent, and shadow and motion restrained.
- Serve local fonts with system fallbacks. Keep development examples clearly labeled and use verified data when building product modules.

## Theme preference and first paint

The app has one React tree and one router. The [ThemeProvider](../frontend/src/theme/ThemeProvider.tsx) holds a typed Light, Dark, or System preference above the router. The application header, authentication screens, and development showcase use the same Sun/Moon switch. It displays the resolved appearance and switches to an explicit Light or Dark preference when activated. Account offers **Use system appearance**. Explicit settings and System persist under `futurecrop.theme`. An absent or invalid stored value uses System. When storage is blocked, the page can still change theme for the session. System observes `prefers-color-scheme` changes and removes its listener when the preference changes or the provider unmounts. Explicit choices stay stable as the OS appearance changes.

[The small same-origin bootstrap](../frontend/public/theme-init.js) executes from the HTML head before the app module. It validates the stored preference and supplies `data-theme-preference` and resolved `data-theme` on the document root. The stylesheet sets the matching `color-scheme`. Before attributes exist, CSS can follow the system preference. Production-shaped browser testing held the application script back and observed the expected dark canvas and root attributes with the React root empty. The test used a same-origin script, style, and font policy. Theme selection does not depend on the API, change routes, or recreate the shell.

## Semantic colors

| Token | Emerald Frost | Midnight Emerald | Use |
|---|---|---|---|
| `canvas`, `surface`, `elevated` | `#F1F7F4`, `#FFFFFF`, `#FFFFFF` | `#071713`, `#102B24`, `#16382E` | Canvas, panels and controls, and elevated surfaces |
| `ink`, `muted` | `#0D3026`, `#4B7066` | `#ECF8F2`, `#91B7A8` | Primary and supporting text |
| `primary`, `on-primary` | `#087F5B`, `#FFFFFF` | `#36D399`, `#071713` | Primary button fill and foreground |
| `action-ink`, `secondary-soft` | `#07694C`, `#D9F3E6` | `#36D399`, `#1B4034` | Action text and soft controls |
| `accent` | `#B7791F` | `#F4C76B` | Decorative harvest accent |
| `line`, `control`, `focus` | `#CBDED4`, `#69867A`, `#087553` | `#345448`, `#789B8B`, `#68E7B8` | Decorative divider, control boundary, and focus outline |
| `nav`, `nav-active` | `#E4F1E9`, `#CAEADB` | `#0D251E`, `#1B4034` | Sidebar and drawer backgrounds and selected destination |

Use the explicit semantic pairs for success, warning, error, information, and disabled states. Use labeled states alongside color. Forms, alerts, and dense content use opaque surfaces.

## Surface variants

`Card` accepts a `surface` prop with `standard` (default), `elevated`, and `glass`. All three preserve the same slots and padding. Standard is opaque with a subtle border and shadow. Elevated is opaque with a distinct elevation shadow. Glass uses `--fc-glass`, `--fc-glass-opacity`, `--fc-glass-border`, `--fc-glass-shadow`, and `--fc-glass-highlight`. Its default `--fc-glass-fallback` is opaque. A CSS feature query enables the 76% tint and backdrop filter when supported. The blur is 8 px below 768 px, 12 px from 768 px, and 16 px from 1024 px at the default root font size. [Surface CSS](../frontend/src/styles/surfaces.css) · [Theme tokens](../frontend/src/styles/themes.css)

The development showcase has one glass specimen. The production Dashboard has one glass surface for the registry summary during loading and success. It uses a 68% Light and 70% Dark tint over a static gradient with a controlled highlight, the same 8/12/16 px responsive blur, and an opaque theme-specific fallback. The summary switches to an opaque Card on error. The five navigation cards, module placeholders, alerts, header controls, and Not Found page use opaque surfaces. Static cards have no default focus stop or hover lift. Measure composited contrast when introducing a new glass background.

## Rendered contrast

The Light muted foreground changed from `#52796F` to `#4B7066`. Solid canvas contrast increased from 4.48:1 to 5.08:1, and the browser-measured panel pair was 5.51:1. Using `#07694C` for Light action text retains the approved `#087F5B` primary fill and increases secondary-button contrast from 4.27:1 to 5.72:1. These measurements describe individual rendered states and palette pairs. Recheck new surfaces and states as components evolve.

| VF.2–VF.3 browser-measured foreground and background | Light | Dark |
|---|---:|---:|
| Section heading on canvas | 13.18:1 | 16.89:1 |
| Muted text on panel | 5.51:1 | 6.85:1 |
| Primary button label | 5.00:1 | 9.58:1 |
| Secondary button label | 5.72:1 | 5.98:1 |
| Secondary button label on hover | 5.26:1 | 4.77:1 |
| Navigation link | 9.19:1 | 13.30:1 |
| Active navigation link | 6.68:1 | 8.20:1 |
| Backend readiness badge | 7.21:1 | 8.74:1 |
| Input text | 14.31:1 | 13.84:1 |
| Input placeholder | 5.51:1 | 6.85:1 |
| Validation error | 8.31:1 | 10.04:1 |
| Empty state description | 4.76:1 | 5.79:1 |
| API error message | 7.51:1 | 8.51:1 |
| Theme selector boundary | 3.97:1 | 4.92:1 |
| Theme selector focus outline | 5.71:1 | 9.84:1 |
| Glass heading over the specimen gradient | 13.60:1 | 12.87:1 |
| Glass description over the specimen gradient | 5.25:1 | 6.30:1 |
| Solid fallback description | 5.51:1 | 5.82:1 |

The tests use the actual foreground and composed background in Chromium, Firefox, and WebKit. For glass, the reported minimum is sampled behind the heading or paragraph from the actual filtered browser screenshot with the text temporarily transparent. The targets were 4.5:1 for normal text and 3:1 for relevant control boundaries and focus. The glass figures apply to the showcase gradient. Accessibility review on physical devices and with actual screen readers remains open. [Test method](TESTING.md#component-surface-and-motion-verification)

### VF.4 workspace contrast

| Rendered foreground and background | Light | Dark |
|---|---:|---:|
| Hero text over the hero gradient, minimum sampled | 6.37:1 | 9.05:1 |
| Registry text over the production glass, minimum sampled | 5.11:1 | 6.21:1 |
| Featured Weather card text, minimum sampled | 5.08:1 | 5.83:1 |
| Sidebar navigation link | 9.68:1 | 12.55:1 |
| Active sidebar navigation link | 6.68:1 | 8.20:1 |
| Backend readiness badge | 7.21:1 | 8.74:1 |
| API error message | 7.51:1 | 8.51:1 |
| Theme selector boundary | 3.97:1 | 4.92:1 |
| Theme selector focus outline | 5.71:1 | 9.84:1 |

The hero, registry, Weather card, navigation, and readiness values are the lowest pixel-sampled text contrast across desktop Chromium, Firefox, and WebKit. The error and selector rows use resolved browser colors. These checks cover representative states. [Test method](TESTING.md#vf4-workspace-verification)

VF.5 remeasured the refined workspace and expanded sampling to cover each module's link label, the hero action, header text, and the solid registry fallback. [Final rendered measurements](VISUAL_FOUNDATION_ACCEPTANCE.md#rendered-contrast-and-motion)

## Typography, spacing, and motion

| Foundation | Convention |
|---|---|
| Typeface | Manrope for headings and registry metrics, Inter for body, navigation, and controls, and Noto Sans Devanagari for Hindi and the rupee glyph. Fallbacks include system UI, Devanagari Sangam MN, and Mangal. |
| Type scale | Fluid display heading from 2.5rem to 4.5rem, 1.125rem lead, 1rem body and form controls, and 0.875rem supporting text. Use the 0.75rem badge size for short, high-contrast labels. |
| Weight | 500 for emphasis, 600 for controls and section headings, and 700 for display headings. |
| Spacing | Use the 4px scale. Start with 16px page gutters and card padding on small screens. Increase gutters before widening text measures. |
| Radii and elevation | 10px controls and 16px panels. Use the subtle panel shadow on cards and a solid border to delineate surfaces. |
| Focus | Use the shared 2px outline with 3px offset. Check contrast if placing a control on a new background. |
| Motion | Buttons use 150 ms for color, shadow, and a one-pixel press. Interactive cards use 180 ms for color, shadow, and a two-pixel hover lift on hover-capable devices. The brand tint uses 350 ms. The spinner rotates every 900 ms and the skeleton shimmer sweeps every 1,800 ms while rendered. |

Control easing is `cubic-bezier(0.2, 0, 0, 1)` and emphasis easing is `cubic-bezier(0.2, 0.65, 0.3, 1)`. The native drawer uses the existing 250 ms token for supported discrete transitions. Its fallback and reduced-motion path open and close immediately. The 150 ms tooltip, 220 ms modal, 250 ms page, 300 ms card reveal, and 700 ms chart reveal durations remain reserved. Reduced motion stops decorative transitions, press and hover translation, rotation, and shimmer. Focus, pressed shadow feedback, and loading text and shapes remain visible. [Motion tokens](../frontend/src/styles/motion.css)

### Local font files and brand assets

The WOFF2 files were copied byte-for-byte from checksum-verified Fontsource archives and are self-hosted with `font-display: swap`. No additional subset or modification was made in FutureCrop. Only normal variable-weight faces are served. Source notices ship with the built frontend. See [font provenance and checksums](../frontend/src/assets/fonts/README.md).

The [Orbit Crop SVG](../frontend/src/assets/brand/orbit-crop-mark.svg) uses one monochrome geometry for the seedling, orbital ring, and nodes. CSS supplies its theme tint, and the [Brand component](../frontend/src/components/layout/Brand.tsx) combines it with the live FutureCrop wordmark. [The favicon](../frontend/public/favicon.svg) uses the same motif and a compact backing for browser tabs. The reference boards remain external. The implemented artwork is ready for owner review. Trademark clearance remains open.

## Component inventory

| Component | Use and API |
|---|---|
| [Button](../frontend/src/components/ui/Button.tsx) | Primary, secondary, outline, ghost, and danger variants. Sizes `sm`, `md`, and `lg`. Accepts native button attributes and defaults to `type="button"`. When `loading` is supplied for idle and busy states, both labels reserve space. Loading disables activation, sets `aria-busy`, and exposes the loading label. |
| [Card](../frontend/src/components/ui/Card.tsx) | `standard`, `elevated`, and `glass` surface options with unchanged children, `header`, and `footer` slots. For navigation or actions, use a native link or button with its own focus. |
| [Input](../frontend/src/components/ui/Input.tsx) and [Select](../frontend/src/components/ui/Select.tsx) | Native controls with labels, required markers, helper text, errors, and disabled states. Select takes an `options` array and retains native listbox behavior for multiple/size. Both associate supplied descriptions and errors with the control. |
| [Badge](../frontend/src/components/ui/Badge.tsx) | Neutral, success, warning, error, and information status labels. |
| [Alert](../frontend/src/components/ui/Alert.tsx) | Information, success, warning, and error messages. Use `announcement="polite"` for live status updates and `"assertive"` for urgent messages. Static messages default to ordinary content. |
| [Spinner](../frontend/src/components/ui/Spinner.tsx) | Standalone loading status with visible text. Set `decorative` when the parent supplies the loading text. |
| [Skeleton](../frontend/src/components/ui/Skeleton.tsx) | Decorative shape for expected content. Provide dimensions and pair it with a named loading state on the region. |
| [EmptyState](../frontend/src/components/ui/EmptyState.tsx) | Heading and description with optional action and decorative visual. |
| [PageHeader](../frontend/src/components/ui/PageHeader.tsx) | Responsive page title, optional description, and action area. Use once per view. |
| [ThemeToggle](../frontend/src/components/ui/ThemeToggle.tsx) | Sun/Moon switch with a sliding indicator, keyboard activation, and a 44 CSS px touch height. Account offers **Use system appearance**. |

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
- Use the scrollable, theme-aware sidebar at widths of 64rem and above. Its current destination uses distinct active tokens and `aria-current="page"`. Below 64rem the drawer trigger and Theme sit beside the brand, with page identification and readiness in the second row. The readiness badge comes from the existing header request and reports service health. The registry shows actual module metadata separately.
- At narrower widths, use the header menu button and native modal dialog. The opener exposes its expanded state. Opening focuses the close button, and Tab and Shift+Tab wrap within the drawer. The modal makes underlying controls inert and locks page scrolling. Close, Escape, backdrop dismissal, and selection of the current route return focus to the opener. Changing routes focuses the next page. Resizing to desktop dismisses the drawer, restores scroll, and moves focus to main content. Transitions respect reduced motion.
- Use the following order in the sidebar and drawer. Dashboard, AgriWeather Intelligence, Crop Intelligence, Market Intelligence, Government Schemes Advisor, and AI Farming Assistant. Render Dashboard cards in the same relative order with one link per module. Weather spans both columns from 48rem, followed by two balanced pairs. Below 48rem, the hero content, artwork, and module cards stack in reading order. Use 16/24/32 px page gutters. Domain accents use the same treatment across cards, with tinted icon outlines, two-pixel gradient edges, and link text drawn from each domain's color. [Navigation metadata](../frontend/src/navigation/modules.ts) · [Workspace styles](../frontend/src/styles/workspace.css)
- Use a shared `PageHeader` and a textual planned status on placeholder routes. Keep SVG icons decorative when their controls or links already have text labels. The Dashboard's Explore modules button scrolls and moves focus to the named modules heading.

### Agricultural illustration

[Field Orbit](../frontend/src/assets/illustrations/field-orbit.svg) is an original vector landscape authored for FutureCrop in VF.4 using SVG paths, gradients, and orbital lines. It uses a shared composition and theme-dependent paint, with intrinsic dimensions of 880 × 480. The Dashboard uses a static gradient to blend the desktop artwork into the copy panel, with the illustration stacked below it on mobile. The heading and action remain HTML.

VF.5 adds a separate original seedling and field-contour motif in the [sidebar](../frontend/src/components/layout/Sidebar.tsx). The inline SVG is 1,011 source bytes, uses the sidebar's semantic colors, and is displayed on the desktop sidebar from 752 CSS px of viewport height. Both illustrations are decorative. The artwork uses original paths with no third-party source files. Final production asset review and trademark clearance remain open.
