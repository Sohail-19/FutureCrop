# FutureCrop Visual Foundation Acceptance

## Status

The Visual Foundation Upgrade (VF.1–VF.5) is implemented, automatically verified, and manually accepted. The owner confirmed all 20 final acceptance checks and accepted all six final desktop, tablet, and mobile Dashboard screenshots in Light and Dark. The VF.5 commit and push remain pending. Phase 3 requires that Git checkpoint and separate owner authorization. Production release has additional verification and rights requirements.

## Approved direction and implementation history

The owner-approved D1–D10 UI/UX Design Blueprint combines Futuristic AgriTech and Modern Agricultural Intelligence in the B+C direction. The implementation uses original Orbit Crop branding and favicon, Emerald Frost Light, Midnight Emerald Dark, and a System preference, with persistent selection and pre-React theme initialization. Locally hosted Manrope, Inter, and Noto Sans Devanagari retain their documented SIL OFL 1.1 notices. Reusable theme-aware components share responsive glass surfaces with an opaque fallback, centralized motion tokens, and reduced-motion support. The responsive shell and five reusable Dashboard cards keep Weather-first navigation and preserve live API connectivity, loading states, error handling, and offline recovery. The approved 64 agricultural features and 11 shared platform capabilities remain in force. Phase 14 owns the full data-rich Dashboard. [Approved blueprint](UI_UX_BLUEPRINT.md) · [Feature scope](FEATURE_SPEC.md)

| Checkpoint | Verified commit | Deliverable |
|---|---|---|
| VF.1 | `020c104` | Approved design handoff, reference review, and bounded implementation plan |
| VF.2 | `751655f` | Orbit Crop and favicon, locally hosted Manrope, Inter, and Noto Sans Devanagari, and the Light/Dark/System runtime |
| VF.3 | `c439b2d` | Shared Standard, Elevated, and Glass cards, accessible controls, reduced motion, and the development showcase |
| VF.4 | `09b4194` | Responsive shell, Weather-first navigation, Field Orbit illustration, and the live metadata Dashboard |
| VF.5 | Commit and push pending | Visual refinements implemented and automatically verified, with all 20 final owner acceptance checks complete |

Local `main` and `origin/main` matched the owner-confirmed VF.4 commit `09b4194` and the checkout was clean at VF.5 intake. The owner completed all 20 VF.4 manual checks and accepted six desktop, tablet, and mobile Light/Dark captures.

## Visual refinements and consistency

- The hero uses a wider copy measure, balanced line wrapping, tighter desktop padding, and a gradient across the artwork edge. The mobile layout retains a stacked illustration with reserved height. The tagline, development preview, and Explore modules focus behavior remain in place.
- A static emerald halo and a stronger border and highlight give the registry glass more depth. The shared surface still uses 8, 12, and 16 CSS px of blur from mobile to desktop, with an opaque fallback in both themes. Errors, retry controls, and the module cards are opaque. One production surface has blur on the connected Dashboard.
- The sidebar uses an original inline SVG seedling above contour lines with a simple orbit. It is decorative, inherits the local palette, and is hidden below 752 CSS px in height. Inline paint reuses the document and avoids a second artwork request. The Orbit Crop logo, Field Orbit geometry, local font files, and SIL OFL 1.1 notices were retained. [Typography and artwork](DESIGN_SYSTEM.md#local-font-files-and-brand-assets)
- All five Dashboard cards use a shared composition with an icon outline, restrained domain-color top edge, and clearer link accents. The full-width Weather card retains its orbital motif. Crop, Market, Schemes, and Assistant then form two balanced rows from tablet widths and a single column on mobile.
- The consistency review covers the Dashboard, all five module placeholders, the Not Found page, sidebar, header, mobile and tablet navigation, readiness, loading and error states, and the development showcase. These surfaces use the existing type roles, radii, focus outlines, labeled status colors, and shared semantic controls. The concept boards’ sample farm readings and unimplemented controls remain outside the current application scope.

Navigation remains Dashboard, AgriWeather Intelligence, Crop Intelligence, Market Intelligence, Government Schemes Advisor, and AI Farming Assistant. The browser uses the backend response for readiness and joins registry entries by ID. The actual response order and per-module counts remain intact.

## Theme, responsive behavior, and accessibility

The pre-React bootstrap and single ThemeProvider use `futurecrop.theme`. Browser checks exercise first visit, saved and invalid preferences, blocked storage, System changes, explicit theme immunity to OS changes, refresh and direct route access, and initial paint before the React bundle executes. Appearance changes keep the route, scroll, form drafts, density, readiness, module metadata, and offline error state in place. Checks covered zero additional API calls during theme switching.

Measured geometry compares matching content after local fonts load with reduced motion in effect. At each width the test compares `x`, document-relative `y`, width, and height for the header, sidebar, hero, heading, artwork, registry, and five cards. The bound is 0.6 CSS px. Short viewports are exercised separately. The sticky sidebar and header were checked during actual document scrolling, and a short desktop viewport can independently scroll to the last sidebar link.

| Viewport width (CSS px) | Maximum Light/Dark delta across all three desktop engines | Heading lines | Chromium hero height |
|---:|---:|---:|---:|
| 320 | 0.00 px | 3 | 520.34 px |
| 393 | 0.00 px | 2 | 513.47 px |
| 768 | 0.00 px | 2 | 345.56 px |
| 1024 | 0.00 px | 3 | 416.13 px |
| 1440 | 0.00 px | 2 | 372.47 px |

At 1440 px, the VF.4 hero capture was 489 px high with three heading lines. The VF.5 hero is about 372 px tall with two lines, and the Planned modules heading starts at approximately y=623 with the page at the top. At the narrower desktop breakpoint of 1024 px the heading can still wrap naturally within its column.

The accessibility review exercises named landmarks, the heading hierarchy, the skip link, keyboard focus, named navigation controls, drawer containment and dismissal, route focus, loading and status announcements, errors and retry controls, form labels and validation, and reduced motion. It verifies that visual accents and decorative SVGs have no additional focus stops. The 320 × 400 CSS px viewport approximates the reflow space of a 640 × 800 window at 200% browser zoom. A separate 640 × 800 pass doubles the root font size and keeps the drawer, theme selector, hero, and Explore modules usable. The 320 px showcase also retains its English and Hindi specimens and avoids horizontal overflow when the three local font downloads are blocked. Actual browser chrome zoom, physical touch devices, screen readers, and a full accessibility crawler remain unverified.

## Rendered contrast and motion

The table reports minimum representative ratios from desktop Chromium, Firefox, and WebKit. Workspace gradients and glass were sampled from screenshots with only the measured text made transparent. The opaque controls and state checks use resolved foreground, border, focus, and background colors. The fallback was measured in the Chromium production preview. Targets were 4.5:1 for normal text, 3:1 for qualifying large text, and 3:1 for relevant control boundaries and focus. The measured states met their targets.

| Text or control | Light | Dark |
|---|---:|---:|
| Hero heading and accented words, minimum | 6.31:1 | 7.85:1 |
| Hero description | 6.39:1 | 8.48:1 |
| Explore modules label | 5.00:1 | 9.58:1 |
| Registry glass text, minimum | 5.12:1 | 5.75:1 |
| Opaque registry fallback text, minimum | 5.51:1 | 5.82:1 |
| Five module cards, minimum title, description, or link label | 5.08:1 | 5.83:1 |
| Sidebar navigation link | 9.68:1 | 12.55:1 |
| Active sidebar link | 6.68:1 | 8.20:1 |
| Header text, minimum | 5.51:1 | 6.85:1 |
| Ready badge | 7.21:1 | 8.74:1 |
| Theme selector boundary / focus outline | 3.97:1 / 5.71:1 | 4.92:1 / 9.84:1 |
| API error | 7.51:1 | 8.51:1 |
| Registry retry label / boundary | 6.70:1 / 3.97:1 | 7.85:1 / 4.92:1 |
| Input placeholder / validation message | 5.51:1 / 8.31:1 | 6.85:1 / 10.04:1 |
| Semantic alert and badge text, minimum | 7.10:1 | 8.48:1 |

Shared transitions preserve button feedback, card hover, active navigation, and the 250 ms native drawer transition where supported. Reduced motion removes decorative shifts and animation while retaining focus, status labels, and loading shapes. Spinners and skeletons are restricted to genuine loading states. Glass remains on one Dashboard surface during registry loading and success. Offline and other production routes use zero blurred surfaces.

## Connectivity and regression coverage

The live browser matrix starts FastAPI and Vite on loopback. It exercises genuine readiness and registry responses, the five individual status endpoints, request cancellation and stale-response behavior, and safe error references when provided. Live discovery shows five modules and 64 planned features. AgriWeather, Crop, Market, Schemes, and Assistant show 23, 10, 8, 12, and 11 respectively. The dedicated recovery test stops a real Uvicorn process, observes both unavailable states with counts hidden and links working, and restores the two requests with independent retry controls after restarting the backend. A document marker verifies recovery without page reload.

Production-preview tests serve the compiled bundle on localhost. Their illustrative HTTPS requests are intercepted with test fixtures. One test makes the existing backdrop-filter feature query evaluate false for the compiled stylesheet. It checks opaque colors, computed blur, unchanged summary bounds, both themes’ contrast, Explore modules, and Weather navigation. Preview also covers route refresh, the early theme bootstrap, and exclusion of the development-only showcase.

| Suite | Unique tests | Passing executions |
|---|---:|---:|
| Frontend Vitest | 87 | 87 |
| Backend pytest | 83 | 83 |
| Playwright | 48 | 99 |
| **Total** | **218** | **269** |

The final Playwright matrix passed 36 desktop Chromium, 22 Firefox, 22 WebKit, seven mobile Chromium, seven mobile WebKit, and five Chromium production-preview executions. It reported zero failures, skips, retries, or flaky results. Two new definitions cover direct routes under invalid or blocked storage and reflow with short viewports and enlarged text. Existing geometry, contrast, scroll, recovery, and fallback cases gained assertions. Backend source, contracts, and tests were preserved.

Node.js 24.24.0 LTS and npm 11.21.3 were used. Locked `npm ci` and `uv sync --locked`, lint, typecheck, and the illustrative HTTPS production build passed. Frontend coverage was 86.24% statements, 89.97% branches, 92.00% functions, and 87.83% lines. Backend combined coverage was 95.87%. Review HTML reports under the ignored `frontend/playwright-report/`, `frontend/coverage/`, and `backend/htmlcov/` directories.

## Local production performance

Headless Chromium `159.0.8154.6` tested the VF.4 and VF.5 Vite previews on loopback. Each profile ran three times per build in a fresh context with cache disabled and service workers blocked. The API used two intercepted HTTPS fixture responses. Document and static assets were served by the local preview, and throttling applied through CDP. Mobile used Pixel 7 emulation. The constrained profile applied 150 ms minimum latency, 200,000 B/s download, and 93,750 B/s upload at 1× CPU. The separate CPU profile used 4× slowdown on unthrottled networking. Desktop used 1440 × 900, 1× CPU, and no network throttle. Mobile used 393 × 852 for both profiles. [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/tot/Network/)

The runner records FCP and the latest LCP entry 650 ms after the fonts, artwork, and expected content are ready. It calculates CLS as the highest score across shift sessions, each capped at five seconds with gaps below one second. The SVG was the reported LCP element in every sample. Theme and drawer response use event dispatch through two animation frames. Drawer settled timing also waits for the existing native transition. These are synthetic local observations. [CLS methodology](https://web.dev/articles/cls) · [Reproduction](TESTING.md#vf5-final-visual-and-performance-verification)

| Profile | FCP VF.4 → VF.5, median ms | LCP VF.4 → VF.5, median ms | VF.5 LCP range, ms | CLS VF.4 → VF.5, median |
|---|---:|---:|---:|---:|
| Desktop, unthrottled | 68 → 68 | 68 → 88 | 84–88 | 0.0005 → 0.0005 |
| Mobile, 4× CPU | 136 → 140 | 136 → 140 | 140–140 | 0 → 0 |
| Mobile, constrained network | 908 → 920 | 1,052 → 1,060 | 1,044–1,072 | 0.0138 → 0.0137 |

VF.5 FCP ranged from 68 to 68 ms on desktop, 140 to 140 ms under mobile CPU slowdown, and 904 to 920 ms on the constrained network. Desktop CLS ranged from 0.0005 to 0.0007. The mobile CLS scores were equal across the three samples within each profile. Desktop median LCP was 20 ms slower, and constrained mobile median LCP was 8 ms slower. All profiles remained within the local investigation targets of approximately 2.5 s LCP and 0.1 CLS.

| VF.5 interaction | Median | Observed range |
|---|---:|---:|
| Desktop theme switch through two frames | 14.0 ms | 12.3–14.5 ms |
| Mobile 4× CPU theme switch through two frames | 12.3 ms | 12.1–12.8 ms |
| Constrained mobile theme switch through two frames | 11.6 ms | 11.3–13.6 ms |
| Mobile 4× CPU drawer, two frames / settled | 24.3 / 274.3 ms | 23.9–24.4 / 273.9–274.6 ms |
| Constrained mobile drawer, two frames / settled | 31.9 / 265.5 ms | 29.3–32.2 / 264.6–279.9 ms |

Both builds recorded zero startup long tasks, unexpected external browser requests, and interaction-triggered API requests in the profile runs. The measured hero bounds stayed stable during theme changes. Seven local document and asset requests each run transferred 179,431 B in VF.4 and 180,017 B in VF.5, according to the browser's navigation and resource timing entries. This excludes the two intercepted fixture responses and any favicon requests outside that measurement window. The JSON records individual requests, long task observations, layout shift sources, and all samples in `frontend/test-results/vf5-review/performance.json`.

## Production asset audit

Comparable builds use `https://api.example.com` as an illustrative API setting. Gzip sizes use Node's `gzipSync`. The output directory totals include the font notices, favicon, and bootstrap.

| Asset | VF.4 raw / gzip bytes | VF.5 raw / gzip bytes |
|---|---:|---:|
| JavaScript bundle | 292,550 / 91,737 | 293,543 / 92,124 |
| CSS bundle | 43,372 / 9,848 | 44,592 / 10,047 |
| Field Orbit SVG | 4,334 / 1,917 | 4,334 / 1,917 |
| Manrope Latin WOFF2 | 24,532 / 24,560 | 24,532 / 24,560 |
| Inter Latin WOFF2 | 48,256 / 48,254 | 48,256 / 48,254 |
| Noto Sans Devanagari WOFF2 | 120,056 / 119,865 | 120,056 / 119,865 |
| Full output directory, raw | 548,132 | 550,345 |

The comparable JavaScript, CSS, and SVG grew by 2,213 raw bytes and 586 gzip bytes. The original sidebar seedling and field contours are 1,011 source bytes of inline SVG markup and are included in the JavaScript delta. No standalone assets were added or removed. The existing SVG, favicon, local font files, and OFL notices remain in the build. Built output and browser checks found no reference images, test artifacts or fixtures, development-only showcase code, new credential values, unauthorized legacy files, or unexpected remote assets. The dependency manifests, lockfiles, and publication exclusions are unchanged.

## Screenshot evidence

The ignored `frontend/test-results/vf5-review/` directory holds actual browser captures. The six connected Dashboard captures use matching data, fonts, viewport dimensions, and state. Full-page captures show the complete grid. Baseline captures remain in `frontend/test-results/vf4-review/`.

| Capture | Files |
|---|---|
| 1440 × 900 desktop Dashboard | `desktop-dashboard-light.png`, `desktop-dashboard-dark.png` |
| 768 × 1024 tablet Dashboard | `tablet-dashboard-light.png`, `tablet-dashboard-dark.png` |
| 393 × 852 mobile Dashboard | `mobile-dashboard-light.png`, `mobile-dashboard-dark.png` |
| 393 × 852 mobile drawer | `mobile-drawer-light.png`, `mobile-drawer-dark.png` |
| AgriWeather placeholder | `weather-placeholder-light.png`, `weather-placeholder-dark.png` |
| Dashboard with the test backend stopped | `dashboard-offline-light.png`, `dashboard-offline-dark.png` |
| Detail captures | `hero-artwork-dark.png`, `registry-glass-dark.png` |
| Development showcase | `design-showcase-light.png`, `design-showcase-dark.png` |
| Supplementary audit | `surface-audit/` pairs for Crop, Market, Schemes, Assistant, Not Found, and held loading states |

## Manual owner acceptance checklist

The owner confirmed that all 20 final VF.5 acceptance checks passed. The six final Dashboard screenshots were reviewed as desktop, tablet, and mobile Light/Dark pairs. The owner accepted Light/Dark visual consistency, the final hero composition, artwork, navigation, module cards, typography, and responsive layouts.

This completes the standalone visual design cycle. Future visual refinements will accompany functional module development and final Phase 15 quality assurance. The accepted Dashboard provides a visual foundation for the data-rich agricultural Dashboard planned for Phase 14. The separate owner-controlled Git commit and push are pending. [Local setup](../README.md) · [Reproduce the verification](TESTING.md#vf5-final-visual-and-performance-verification)

## Phase 3 readiness and release limits

Phase 3, AgriWeather Intelligence Foundation, is the next planned development phase and remains unstarted. It requires the final VF.5 commit and push and separate owner authorization. The accepted foundation provides the responsive shell, stable routes, theme-aware and accessible shared components, motion tokens and glass fallback, typed API client, loading and recovery patterns, navigation, and isolated automated suites. Provider terms, supported variables and units, provenance, and owner-controlled configuration belong to the separately authorized Phase 3 task.

Release remains gated on physical-device testing, physical screen-reader verification, a full accessibility scan, physical low-end smartphone performance, hosted deployment verification including HTTPS, SPA rewrites and host resource limits, production asset rights and trademark review, publication authorization, legacy credential revocation or rotation and prior distributions, dataset provenance, and owner control and configuration of external services. The performance results above are local synthetic production-preview measurements. Hosted performance and real-user Core Web Vitals require separate evidence. [Publication review](publication-review.md)
