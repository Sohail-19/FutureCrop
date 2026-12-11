# FutureCrop — Master UI/UX Design Blueprint

- **Design checkpoint:** D1–D10 complete · D10 owner-approved
- **Technical baseline:** Phase 2 complete, commit `4ef6c16` on `main` / `origin/main`
- **Product:** FutureCrop · Agricultural intelligence and decision support
- **Design direction approved by owner:** B+C — Futuristic AgriTech × Modern Agricultural Intelligence. Orbit Crop logo concept. Emerald Frost (Light), Midnight Emerald (Dark), and System preference. Premium adaptive glassmorphism, optimized motion and micro-interactions, and identical component hierarchy and layout across themes.

## 1. Purpose, authority and scope

This blueprint translates the D1–D8 concept work into a buildable specification, consolidated in D9 and approved by the owner in D10. It defines the target design within the existing feature scope. The companion generated images are illustrative concept references. Production assets, agricultural data, advice and rendered implementation behavior require separate verification.

Apply authority in this order:

1. `AGENTS.md`, `docs/FEATURE_SPEC.md`, security/publication requirements and the existing approved architecture govern behavior and feature scope.
2. Owner-approved decisions in this blueprint govern visual identity, design system and interaction requirements.
3. Canonical screen descriptions below govern composition and component order; use the same structure in both themes.
4. Concept images are visual references only. Where an image contradicts the blueprint or feature specification, do not reproduce that element. Report the discrepancy instead of silently expanding scope.

The approved scope remains **64 product features and 11 shared platform capabilities**, across five domain modules. No new features are authorized by an illustration. Phase 2's stable React/FastAPI baseline is preserved until a separately scoped implementation task is approved. Do not implement all modules at once.

## 2. Brand identity

| Element | Specification |
|---|---|
| Name | FutureCrop (never append a product version) |
| Tagline | Intelligence for smarter farming |
| Mark | Orbit Crop: a seedling enclosed by a slanted orbital ring, with small orbital nodes |
| Personality | Intelligent, forward-looking, calm, trustworthy, approachable |
| Visual direction | B+C: modern bright SaaS clarity plus dark futuristic emerald styling |
| Light theme name | Emerald Frost |
| Dark theme name | Midnight Emerald |
| UI language | English and Hindi; assistant additionally supports Hinglish |

The Orbit Crop mark is the selected concept, not a finished vector asset. Produce a clean, original SVG based on that concept, preserving the seedling and orbit silhouette across themes. Use a horizontal lockup, symbol-only variant, favicon and monochrome variant. Review legibility at 16, 24, 32 and 48 CSS pixels. Do not use an extra “Orbit Crop” product name in the wordmark. Do not copy existing commercial logos; no trademark clearance has been performed. Final artwork is subject to owner review. Keep photographic or illustrated farmland motifs separate from the logo. Aerial/drone motifs in concept images do not authorize drone features; prefer abstract terrain, fields and orbital motifs without misleading equipment overlays.

## 3. Theme system — one implementation, two appearances

There must be one React component tree and one data model for each screen, not a separate light application and dark application. Theme choice must not alter navigation, information order, card dimensions, data, focus, selected controls, drafts, scroll, route, or request lifecycle. Responsive adaptations are based on available space, not theme. A theme-specific illustration may change its colors but must preserve its visual footprint and meaning.

Offer Light, Dark and System. First visit defaults to system preference; a user's explicit preference persists locally using a non-sensitive localStorage key (proposed `futurecrop.theme`). Validate stored values; fall back safely when storage is unavailable. Observe system changes only when System is selected. Apply the resolved theme to the root before visible paint where feasible with a deployment-compatible approach, set `color-scheme`, and prevent a flash of the wrong theme. Theme switching does not require backend calls or Firebase. Do not add account-synced theme settings without approval.

### 3.1 Core tokens

| Semantic token | Emerald Frost (light) | Midnight Emerald (dark) |
|---|---|---|
| `--color-canvas` | `#F1F7F4` | `#071713` |
| `--color-surface` | `#FFFFFF` | `#102B24` |
| `--color-primary` | `#087F5B` | `#36D399` |
| `--color-on-primary` | `#FFFFFF` | `#071713` |
| `--color-text` | `#0D3026` | `#ECF8F2` |
| `--color-muted` | `#52796F` | `#91B7A8` |
| `--color-accent-harvest` | `#B7791F` | `#F4C76B` |
| `--color-highlight` | `#D9F3E6` | Deep emerald tint |
| Glass surface (starting values) | White, ~76% opacity | `#102B24`, ~76% opacity |
| Border and shadow | Soft green-gray border and restrained elevation | Subtle emerald border and glow |

These are palette anchors, not a claim that every color combination passes accessibility. Choose accessible foreground/background pairs for success, caution, danger, information, muted, disabled and chart series. Prefer solid readable surfaces behind body text and inputs. Test computed contrast on the actual composited background: WCAG AA targets of 4.5:1 for normal text, 3:1 for large text and relevant UI boundaries/focus indicators. Use icons and explicit words in addition to color for risk, eligibility and trends. Document any accessibility-driven adjustments rather than silently changing the entire brand palette.

### 3.2 Glass and backgrounds

Use restrained glass layers for navigation, overview cards, selected hero areas and overlays: translucent surface, thin border, localized shadow and backdrop blur. Use about 8px blur on mobile, 12px on tablet and 16px on desktop (tune using real browser performance). Avoid stacked full-screen blur, high-opacity glow, illegible backgrounds and glass on every nested element. Forms, tables, important warnings and long reading/chat areas should use near-opaque surfaces. Provide a solid theme-aware fallback when backdrop filtering is unsupported or unsuitable. Original landscape illustrations can enhance the hero and selected brand panels; keep the main content quiet and readable. No text baked into backgrounds. Use locally served, optimized imagery and do not ship whole concept screenshots as backgrounds.

## 4. Typography, spacing and visual hierarchy

| Role | Proposed specification |
|---|---|
| Headings and prominent metrics | Manrope, weight 600–800 |
| Body, labels, buttons | Inter, weight 400–600 |
| Hindi | Noto Sans Devanagari with appropriate fallbacks and line height |
| Numeric metrics and tables | Tabular figures where supported |
| Desktop page title | 28–36px, responsive |
| Mobile page title | 24–28px, responsive |
| Card title | 16–20px |
| Body | 14–16px (prefer 16px for mobile text/forms) |
| Secondary metadata | 12–14px, legible contrast |
| Spacing | 4px base; 4, 8, 12, 16, 20, 24, 32, 40, 48px |
| Cards | 16–20px radius |
| Inputs and buttons | 10–12px radius |
| Targets | At least 44×44 CSS px for key touch interactions |

The type scale, layout proportions and related defaults are implementation starting points under the approved direction. Preserve readable Devanagari line height, natural wrapping and translation growth. Do not truncate essential Hindi text. Prefer self-hosted licensed font assets with notices, minimal weights, font-display swap and sensible system fallbacks; no remote font requests by default. Review licenses and performance before introducing assets.

## 5. Canonical application shell and navigation

Use the existing application routes `/`, `/weather`, `/crop`, `/market`, `/schemes`, `/assistant`. Adopt one centralized typed navigation registry. The approved canonical visual order is Dashboard, AgriWeather Intelligence, Crop Intelligence, Market Intelligence, Government Schemes Advisor, AI Farming Assistant. Apply the canonical order and update related tests during VF.4. Profile/account actions belong in the account area. Avoid separate Farm Planner, Irrigation & Water, Resource Hub, Reports & Analytics, monitoring or settings modules unless separately approved. Proposed auth/profile routes are `/login`, `/register`, `/forgot-password`, `/profile` and `/farm-profile`, subject to Phase 4 contracts. Create those routes when their approved functionality is available.

Desktop: persistent sidebar, compact header, main landmark, content grid. Proposed sidebar width 240–264px. Header contains page context, theme selector, language selector when bilingual capability is implemented, and real account actions after authentication. No fake profile/avatar, notifications, global search, or placeholder action that claims working functionality. A compact truthful development/readiness indicator may remain while developing; readiness is a point-in-time backend foundation check, not a declaration that all services work. Keep skip link, document titles, route focus, browser history and Not Found recovery.

Tablet/mobile: same navigation in an accessible modal drawer. Preserve Escape, backdrop dismissal, focus containment/restoration, scroll locking and cleanup on desktop resize. An alternate bottom navigation or collapsible desktop sidebar is not required; propose the tested persistent sidebar + drawer pattern as the default to minimize complexity. Do not add a second navigation system or extra destinations by copying images.

Authentication screens use a shared split-panel layout on larger screens; they do not display the authenticated app sidebar. Protected data must not appear before authorization. Use the existing architecture's public read-only/private user data distinction when Phase 4 implements route guards.

## 6. Responsive layout contract

| Width | Navigation | Main grid | Content padding | Card gap | Glass blur starting point |
|---|---|---|---|---|---|
| <768px | Modal drawer | 1 primary column, 2 for small metrics if readable | 16px | 12px | 8px |
| 768–1023px | Modal drawer | 2 columns where appropriate | 24px | 16px | 12px |
| ≥1024px | Persistent sidebar | 3–4 adaptive columns; wider charts and forms span columns | 32px | 20px | 16px |

These are design breakpoints, not fixed device widths. Use CSS grid/flex and intrinsic sizing. At 320px allow dense metric cards to stack. Use full-width stacked form fields on mobile. Long hourly forecasts, charts and data tables can scroll within their own labeled region or use an accessible compact list/table; never force page-wide horizontal scrolling. Do not remove functionality at smaller sizes; condensed summaries may link to the full module. Theme switching at the same viewport must not change card order, grid spans, text content or font metrics. Test representative widths 320, 393, 768, 1024 and 1440px, plus short desktop height, Hindi and text zoom. Mobile browser emulation does not replace physical-device testing.

## 7. Canonical page layouts

The screen descriptions below are the buildable master layouts; images are mood and composition references. Use one order and component hierarchy per page in both themes. Final module behavior and data fields must be implemented in the relevant roadmap phase only. Render honest empty/loading/error/unavailable states for unimplemented or missing information.

### 7.1 Dashboard — `/`

**Purpose:** one actionable summary, with direct access to five modules and saved farm context when available.

Canonical order:
1. Page header and greeting (generic until a real name is available), with selected farm/location context when implemented.
2. Compact landscape hero with product tagline, plain-language value proposition, and a functional link into a real module. No fictional live metrics.
3. Weather, crop recommendation, market price, irrigation advisory and scheme-match summary tiles when corresponding data exists; keep unavailable values explicitly labeled. Do not confuse 64 planned features with a count of schemes.
4. Two-row bento grid of the weather overview/forecast, top crop results, market trend and schemes summary. Maintain stable reading order.
5. AI Farming Assistant entry and relevant farming advisory/risk summaries, plus farm profile summary when implemented. Avoid duplicating data or implying a task-completion system, field-health sensors or multiple field maps.

Before domain modules are implemented, preserve current Phase 2 registry-backed status and 5/64 planned metadata, module links, loading/error/retry and readiness indicator. The visually upgraded development Dashboard must never pretend to have actual crop, price, weather, eligibility or AI results. Phase 14 integrates the personalized full Dashboard using real module interfaces.

### 7.2 AgriWeather Intelligence — `/weather`

**Purpose:** location-specific weather and explainable activity suitability, not a diagnosis or exact field measurement.

Canonical order:
1. Location selector (GPS permission on request, village/location search, saved farm location); current location and provider/data freshness.
2. Current weather card (temperature, conditions, humidity, wind speed/direction) and concise weather summary/rainfall outlook.
3. Hourly forecast (24–48 hours, with compact visible window and access to remaining hours) and 7-day forecast.
4. Rainfall analysis; wind speed/direction analysis; soil moisture and soil temperature **model estimates** with units/depth where supplied; evapotranspiration information with units.
5. Farming activity time planner, including irrigation, sowing, harvesting, pesticide spraying and fertilizer application suitability.
6. Crop-specific weather advisory, disease-risk indicators and extreme-weather risk alerts; reasons, applicable time window, uncertainty and data source.

Desktop example grid: current weather + summary/outlook; hourly + daily; rainfall/wind + soil/ET; planner + risk/advisory. Stack in reading order on mobile. Soil pH, soil type and farm observations are not weather-provider measurements; only show separately if genuine profile data exists. Do not show precise irrigation quantities or timings unless supported by approved inputs/rules. Disease-risk is a weather-based indicator, not a diagnosis. Rule-based advisory must not be labeled AI-generated unless it actually is. Do not add task completion tracking solely because the image shows checkboxes.

### 7.3 Crop Intelligence — `/crop`

**Purpose:** user inputs to top three crop recommendations with transparent suitability and comparison.

Canonical order:
1. Field conditions form: N/P/K, pH, temperature, humidity, rainfall, season and location; field labels, units, input validation and source provenance. Automatic weather input only where the data semantics align with the trained model; maintain manual entry. Never assume last-7-day rainfall equals the training feature.
2. Recommend crops action with loading/validation/failure states.
3. Top three crop cards: crop imagery, names, suitability scores with clear interpretation (not guaranteed yield or success probability), comparison selection.
4. Explainable AI reasons and relevant soil-health analysis, with uncertainty or missing inputs made clear.
5. Fertilizer advisor and crop comparison visualization with actual supported dimensions.

Use the same form, recommendation cards and comparison layout in both themes. Model availability, supported crop classes, units and season/location behavior must be verified in Phases 6–7. Do not assume wheat or any other unsupported class can be predicted. Specific fertilizer dosage, crop suitability thresholds or treatment schedules in images are not approved advice; derive only from verified sources and valid context. Do not fabricate model explanations, nutrient demand or scores. Before a prediction, use an instructional empty state.

### 7.4 Market Intelligence — `/market`

**Purpose:** verified mandi prices, supported historical and forecasting analysis, and useful selling/expense planning.

Canonical order:
1. Crop and location/mandi controls plus data freshness/source.
2. Price summary cards showing units, market, date and comparable changes only when justified.
3. Historical price trend chart and AI market insights, with supported time range controls.
4. Mandi price table/comparison, forecast range chart or interval, and seasonal price patterns where supported by data.
5. Sell Now or Wait advisor with reasons, uncertainty and conditions; no promise of future prices or income.
6. Profit and expense calculator with editable inputs, units and clearly labeled estimates.

The generated market mockup omitted some of these approved features and has inconsistent example prices between themes. The canonical list above prevails. Never render a fabricated live price, source, trend, range, confidence or alert. Historical records must be actual verified observations; forecasts must have validated coverage and distinguish observed and predicted data. Show missing-data/insufficient-history states. Market alert subscriptions are not approved by the mockup.

### 7.5 Government Schemes Advisor — `/schemes`

**Purpose:** find applicable official schemes and understand application requirements.

Canonical order:
1. Search and filters: central/selected state, category and applicable criteria; show actual result counts only.
2. Personalized recommended schemes and browsable directory cards; save/unsave when authenticated.
3. Deterministic eligibility checker with relevant minimum necessary inputs and clear eligible/potentially eligible/not eligible/insufficient-information semantics appropriate to the verified rules.
4. Scheme details: benefits, eligibility reasons, required documents checklist, application steps, official link and last verified date.
5. Saved schemes view/filter, with honest empty state.

Scheme details can be a route, panel or accessible dialog as determined in Phase 11, preserving one hierarchy across themes. Use real verified scheme information and valid official links; no made-up subsidy percentages, counts, deadlines or eligibility. State coverage is limited to approved, verified selected states. Never imply approval is guaranteed or automatically submit a government application. Do not collect or upload identity documents merely to check eligibility unless separately approved; required-document checklist is informational.

### 7.6 AI Farming Assistant — `/assistant`

**Purpose:** grounded Hindi, English and Hinglish conversation with relevant citations and read-only module integration.

Canonical order:
1. Compact assistant page header and short capability explanation; optional restrained original illustration.
2. Chat history and new-conversation entry (side panel on desktop, accessible drawer/section on mobile).
3. Main chat transcript with user and assistant messages, source citations attached to the relevant claims, and contextual module data where actually available.
4. Composer with text input, voice input and output controls where supported, send/stop or appropriate request state handling, accessible error/retry.
5. Suggested starter questions about approved modules, shown in the empty conversation state.

Keep chat transcript readable and composer reachable on small screens. Use adequate space for Hindi and Hinglish. Voice uses approved browser capability with feature detection, permission and text fallback; do not promise all devices/languages work. Integrations must be read-only and respect authentication and farm profile permissions. Unavailable sources/tools must be disclosed. Do not reproduce the mockup's image upload, disease photo diagnosis, chemical dosage/treatment example, unverified “online” claim, feedback persistence or saved-advice feature. Image-based diagnosis is not in the approved scope. Actual RAG and citations are implemented in Phases 12–13.

### 7.7 Login, registration and password reset — Phase 4

Use one shared AuthLayout with Orbit Crop mark, short tagline, original agricultural visual panel and form panel. Desktop uses split panels; mobile prioritizes the form, retains compact branding and allows a lightweight illustration without pushing the primary action off screen. Theme and language controls are accessible on auth screens. Both themes share identical inputs and action order.

- Login: email, password, password visibility control, sign-in, password-reset link and registration link.
- Registration: necessary name/email/password fields and confirmation where chosen, validation, sign-in link and next-step profile guidance. Keep required inputs minimal. Privacy/terms links must be real if displayed; do not pretend that policies already exist.
- Password reset: email, send reset request, generic confirmation/error handling, return to login. Follow Firebase security guidance and avoid unnecessary account-existence disclosure.

Firebase email/password is the planned auth method. Mobile number sign-in, OTP authentication, social sign-in, two-step verification, linked device management, fake verification badges and notification preferences are not authorized by illustrations. No credential storage in localStorage; only non-sensitive theme preference there. Actual session persistence and token verification follow approved auth architecture. Do not implement auth during the design-only checkpoint.

### 7.8 Farmer Profile — Phase 4

Use shared authenticated shell. Arrange identity summary, minimal personal information, language/preference controls relevant to approved capabilities, and account actions including sign out. Provide save/cancel behavior, field validation, unsaved/error/success states, and link to Farm Profile. Display only real authorized profile information. Collect only fields needed by approved features; image-suggested gender/date of birth, mobile verification, avatar upload, percentage-complete score and marketing preferences are not automatically required. Any extra personal field must be justified by approved functionality and privacy requirements. Do not create a fictional identity.

### 7.9 Farm Profile — Phase 4

Use same shell and form components. Canonical sections: farm/location context, land area and units, soil context and water/irrigation inputs, current/preferred crop context where needed by approved features, and save/cancel. Show missing/unknown values honestly; no invented soil measurements. Saved farm location should be editable and permission-aware. Prefer a simple location summary rather than a fabricated satellite parcel map. Do not add field-boundary GIS editing, drone monitoring, livestock tracking, machinery management or detailed infrastructure inventory unless separately approved. Backend schema and privacy decisions determine final required fields; the mockup does not.

## 8. Component library and accessibility

Reuse and evolve the existing `Button`, `Card`, `Input`, `Select`, `Badge`, `Alert`, `Spinner`, `Skeleton`, `EmptyState`, `PageHeader` and `Field` components. Add only justified primitives such as theme selector, glass surface variant, stat card, chart container, responsive table, advisory/risk card, accessible dialog/drawer, tabs, source/freshness display and chat components as needed by the roadmap. Use one consistent outlined icon family (existing SVG approach first; introduce a dependency only after compatibility and license review). Keep accessible names and decorative icon semantics. Use real native form controls where practical. Never use placeholder-only labels or color-only validation.

All data-driven components must support applicable loading, empty/no results, error, unavailable, stale, success, disabled and validation states. Keep navigation usable during backend failures. Reuse shared API client, error mapping and cancellation behavior. Keep retry actions functional and safe, display only safe request references. Use live regions/status announcements where appropriate without noisy repetition. No mock data in production state. Design-only fixtures must be clearly labeled and isolated from real application data.

Charts: Recharts is the planned library when charts become functional. Use theme-aware tokens, readable axes/units/legends/tooltips, observed-versus-forecast distinction, explicit uncertainty where meaningful, keyboard/touch-accessible alternatives or textual summaries. Do not imply decorative gradients represent quantitative uncertainty. Tables remain readable in both themes; use explicit units, sorting/filtering only when functional. Do not replace real information with screenshots.

## 9. Motion specification

| Interaction | Starting duration | Implementation guidance |
|---|---:|---|
| Button interaction | 150ms | Subtle feedback, no layout movement |
| Card hover | 180ms | Small transform/elevation on interactive cards only |
| Tooltip | 150ms | Accessible trigger, no hover-only essential data |
| Mobile drawer | 250ms | Keep tested focus/scroll behavior |
| Page transition | 250ms | Subtle fade/slide without delaying routing or focus |
| Modal | 220ms | Fade/scale, preserve focus |
| Card reveal | 300ms | Small stagger only where useful |
| Theme transition | 350ms | Color/surface transitions, not layout transitions |
| Chart reveal | ~700ms | Meaningful entry/update, not repeated on theme switch |
| Weather illustration | Contextual | Gentle, bounded motion; static fallback |
| Skeleton | Until loaded | No motion under reduced-motion; clear status |

Prefer CSS transitions/keyframes and opacity/transform. Do not animate all properties or expensive full-screen blur continuously. Avoid excessive parallax, permanent glow pulses, auto-moving content and unnecessary repeated chart animations. Respect `prefers-reduced-motion`; allow accessible static fallbacks. Motion library only if later justified and approved. Performance on lower-end devices must be measured; no claim of optimization based solely on a mockup.

## 10. Technical integration and implementation order

Preserve React/TypeScript/Vite/Tailwind, React Router, existing API client, centralized validated configuration, FastAPI modular architecture, CORS and standardized errors. Do not replace the application or change API contracts for aesthetics. Suggested file organization (adapt to existing structure): `src/assets/brand/`, `src/assets/illustrations/`, `src/assets/fonts/`, `src/styles/tokens.css`, `src/styles/themes.css`, `src/styles/animations.css`, `src/context/ThemeContext.tsx`, `src/hooks/useTheme.ts`, existing `src/components/ui/`, `layout/`, `shared/`, and chart components when needed. Avoid empty speculative scaffolding.

The owner approved a phased Visual Foundation Upgrade before the first AgriWeather implementation. [VF.1 and the VF.2–VF.5 plan](VISUAL_FOUNDATION_PLAN.md) sequence the handoff, themes, typography, branding, shared components, shell, metadata-only Dashboard, and final acceptance. Product module UI ships alongside its approved backend work in later phases:

| Stage | UI integration |
|---|---|
| Visual Foundation Upgrade (VF.1–VF.5) | Orbit Crop asset, Light/Dark/System, glass, motion, shared shell and primitives, and a metadata-only Dashboard |
| 3 | AgriWeather foundation and initial data-driven UI |
| 4 | Authentication, farmer and farm profile |
| 5 | Complete AgriWeather functionality |
| 6–7 | Crop model validation and Crop Intelligence UI |
| 8–10 | Market data/model validation and Market Intelligence UI |
| 11 | Schemes directory, rule-based eligibility and guidance |
| 12–13 | Knowledge base and AI assistant |
| 14 | Unified personalized Dashboard and module integration |
| 15 | Cross-module UI/UX polish, accessibility and performance verification |
| 16–17 | Deployment, release verification and documentation |

Do not bring forward Firebase, Gemini, charts, localization dependencies, agricultural providers or ML packages simply for cosmetic work unless needed by the approved task. Prefer small changes with exact compatible stable dependency versions and lockfiles. Follow free-tier constraints, provider terms, privacy and publication restrictions. Every task ends with automated verification, owner manual testing, review, and owner-controlled Git commit/push. No automatic staging or deployment.

## 11. Testing and acceptance requirements

Baseline `4ef6c16`: 68 Vitest + 83 pytest = 151 regression tests; 32 unique Playwright tests, 58 browser executions (55 development, 3 production preview); 183 unique tests / 209 combined executions. Phase 2 passed the final matrix twice. Baseline frontend lines 86.35%, backend combined 95.87%. These numbers describe the accepted foundation, not a guarantee of future redesign test results. Preserve meaningful existing assertions; update locators deliberately when UI changes, not by weakening behavior or deleting tests. Keep theme and responsive checks functional rather than relying on pixel-perfect reference screenshots.

Add focused theme/visual-foundation tests when implementing:

- First visit system preference, explicit light/dark selection, System follows OS, persisted reload, invalid/blocked storage fallback; no unnecessary API calls.
- Both themes use same layout and component order, text content, data values, navigation, active route, focused element and form state. Use representative bounding boxes after transitions settle, with small subpixel tolerance, and compare content/state; test across representative breakpoints. No component remount solely due to theme.
- Verify contrast on real composited glass surfaces, keyboard focus, reduced motion, fallback without backdrop-filter, long Hindi labels, zoom, drawer focus/scroll lock, mobile overflow and readable tables/charts.
- Verify real backend success, offline, retry, cancellation/stale response protection and no fabricated metadata after restyling. Dev-only showcase independent of API and absent in production.
- Verify frontend tests/coverage/lint/typecheck/build and backend regression; Playwright Chromium, Firefox, WebKit, mobile emulation and production preview as documented in `docs/TESTING.md`. Keep actual HTTPS deployment verification distinct from intercepted local production preview.
- Measure actual build/asset size changes, request behavior, rendering and animation performance on representative devices. No arbitrary coverage claim or accessibility certification. Physical touch, real screen-reader checks and actual hosted tests remain open.

## 12. Explicit reference-image corrections

The concept images sometimes show different light/dark layouts, inconsistent example prices, date/location/profile values, incorrect navigation labels, extra features or fabricated operational states. These are known generation artifacts, not requirements. In addition to screen-specific corrections above:

- Never add global search across modules, a notification center, separate reports, field monitoring, farm planner, satellite mapping or support portal from an image alone.
- Never use fake “live”, “verified”, “operational”, scheme counts, scores or readings. The project baseline is a development foundation; domain features remain planned until implemented and verified.
- Never render sample agricultural chemical instructions, fertilizer dosages or unverified scheme terms as real recommendations.
- Generated mockups are static; their animations, actual glass rendering, contrast, responsive behavior and interactive controls are not validated. Use code and real browser tests to verify them.
- The selected logo concept is not an exact final SVG and requires owner review. Product name is FutureCrop, not Orbit Crop.

## 13. Reference image index

The 15 companion PNGs are in the owner's local `FutureCrop_Design_References/` directory outside the repository. Use them for local design review. Keep them outside the repository and production assets. Review the blueprint separately as documentation under the existing publication rules.

| File | Reference purpose |
|---|---|
| `01-logo-exploration.png` | Select Orbit Crop, top row fourth concept; ignore other options |
| `02-dashboard-light.png` | D4 light visual style and bento inspiration |
| `03-dashboard-dark.png` | D4 dark visual style and bento inspiration |
| `04-weather-light.png` | D5.1 weather, light concept |
| `05-weather-dark.png` | D5.1 weather, dark concept |
| `06-crop-dual.png` | D5.2 crop form, recommendations and comparison |
| `07-market-dual.png` | D5.3 market charts, price table and advice |
| `08-schemes-dual.png` | D5.4 scheme discovery and eligibility |
| `09-assistant-dual.png` | D5.5 chat styling; exclude image diagnosis and unverified advice |
| `10-login-dual.png` | D6 authentication visual layout |
| `11-registration-dual.png` | D6 registration visual layout |
| `12-farmer-profile-dual.png` | D6 profile visual layout |
| `13-farm-profile-dual.png` | D6 farm context visual layout |
| `14-responsive-light.png` | D7 light desktop/tablet/mobile concept |
| `15-responsive-dark.png` | D7 dark desktop/tablet/mobile concept |

## 14. Scope traceability — approved capabilities

Use the authoritative `docs/FEATURE_SPEC.md` to reconcile exact identifiers before any implementation. This index restates the previously agreed scope, not an expansion.

- **Crop Intelligence (10):** C1 Smart Crop Recommendation; C2 Top 3 Crop Recommendations; C3 Explainable AI; C4 Crop Suitability Score; C5 Automatic Weather Input; C6 Season-Based Recommendation; C7 Location-Based Recommendation; C8 Soil Health Analysis; C9 Fertilizer Advisor; C10 Crop Comparison.
- **AgriWeather Intelligence (23):** W1 Agricultural weather dashboard; W2 GPS and village-based location search; W3 24–48 hour hourly forecast; W4 7-day weather forecast; W5 Rainfall analysis; W6 Wind speed and direction analysis; W7 Soil moisture and temperature estimates; W8 Evapotranspiration data; W9 Smart farming advisory engine; W10 Irrigation advisory; W11 Sowing suitability; W12 Harvesting suitability; W13 Pesticide spraying suitability; W14 Fertilizer application suitability; W15 Farming activity time planner; W16 Crop-specific weather advisory; W17 Weather-based disease risk indicators; W18 Extreme weather risk alerts; W19 Saved farm location; W20 Hindi and English language support; W21 Mobile-friendly dashboard; W22 Explainable recommendations; W23 Data freshness and source information.
- **Market Intelligence (8):** M1 Latest Mandi Prices; M2 Crop Price Forecasting; M3 Historical Price Analysis; M6 Sell Now or Wait Advisor; M7 Price Forecast Range; M11 Profit & Expense Calculator; M14 Seasonal Price Patterns; M18 AI Market Insights.
- **AI Farming Assistant (11):** A1 Hindi English Hinglish chatbot; A2 RAG-based agricultural knowledge base; A3 Source citations; A4 Conversation context; A5 Chat history; A6 Weather module integration; A7 Crop recommendation integration; A8 Market intelligence integration; A9 Government schemes integration; A10 Farm profile personalization; A11 Voice input and output.
- **Government Schemes Advisor (12):** G1 Central government schemes directory; G2 Selected state government schemes; G3 Personalized scheme recommendations; G4 Rule-based eligibility checker; G5 Scheme details and benefits; G6 Required documents checklist; G7 Application guidance; G8 Official application links; G9 Search and filters; G10 Hindi and English support; G11 Save schemes; G12 Last verified date.
- **Shared platform capabilities (11):** P1 Auth login/register/logout/reset; P2 Farmer profile; P3 Farm profile; P4 Dashboard; P5 Navigation; P6 Responsive UI; P7 Multilingual interface; P8 Loading/error states; P9 Persistence; P10 Security/privacy; P11 Source transparency.

## 15. D10 approval and documentation handoff

The owner confirmed that all twelve D10 design acceptance checks passed. Approval covers the original B+C visual identity, the Orbit Crop concept, the FutureCrop name and “Intelligence for smarter farming” tagline, Emerald Frost and Midnight Emerald with Light/Dark/System selection, adaptive glass, optimized motion, identical theme layout and hierarchy, Manrope headings, Inter body text, Noto Sans Devanagari for Hindi, responsive desktop/tablet/mobile layouts, and phased implementation.

Concept approval leaves final production asset review, asset rights and trademark clearance, rendered accessibility, layout parity, and performance verification open. [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) describes the implemented Phase 2 system. This owner-approved blueprint defines the target. [VISUAL_FOUNDATION_PLAN.md](VISUAL_FOUNDATION_PLAN.md) records the VF.1 audit, with subsequent tasks requiring their own implementation and acceptance checkpoints. VF.1 changes documentation only.

Release blockers remain: legacy credential revocation/prior distributions, publication authorization, data provenance, owner-controlled services, hosted HTTPS/SPA behavior and resource/operational verification, physical-device and actual screen-reader testing. Phase 2 technical acceptance is not production readiness. The proposed design does not resolve these blockers.
