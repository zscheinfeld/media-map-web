# Media Map — project reference

The single source of truth for **what the Media Map is, how it's modeled, and where the build stands.**

- Dated launch schedule + client check-in cadence → [LAUNCH_PLAN.md](LAUNCH_PLAN.md)
- Who-can-edit-what in the valuation sheet (client-facing) → [SHEET_EDITING_GUIDE.md](SHEET_EDITING_GUIDE.md)
- How to work in the codebase (commands, code architecture) → [../CLAUDE.md](../CLAUDE.md)

---

## What it is

A "starfield" of companies. Each company is a **planet** whose size reflects its valuation. Planets cluster into **sectors** (gravity wells), **connections** (lines) show ownership/acquisition relationships, and **entities** are text-only sub-brands (e.g. ABC, Marvel) that hang off a parent. The whole map is tied to a **point in time** (a year), so valuations — and planet sizes — change as you move along the timeline.

Four authored item types — **Companies (Planets)**, **Entities**, **Sectors**, **Connections** — plus a **time dimension**. Attributes below are **authored** (needs a CMS field) or **derived** (the app computes them).

## Architecture at a glance

- **Public app** — Vite + React 19 SPA at the repo root. Renders the map from `@media-map/map-core` (a shared renderer + physics package). No router, no state manager — hooks + an SVG scene.
- **Studio** — Sanity Studio v3 in `studio/` (React 18, standalone — not in the npm workspace). Holds all **structure** (companies, entities, sectors, connections, styles, positions, layout knobs) and a **Layout lab** tab that opens the site's own layout editor and publishes what it exports. (The earlier in-Studio Map Editor was removed 2026-12-17; it is in the git history.)
- **Valuations** — a published **Google Sheet**, one column per **year**. The current-year column is populated by live **`GOOGLEFINANCE()`** formulas (converted to billions USD via an `FX_to_USD` column); past years are manual snapshots; a scheduled + Sanity-webhook **roster reconciler** keeps the sheet's structure in sync with Sanity. *(FMP was the prior source — retired as the live provider on 2026-09-08; see [GOOGLE_FINANCE.md](GOOGLE_FINANCE.md).)* No database — a sheet is robust at this scale (≈175 companies × ~12 years).
- **`packages/map-core`** — ESM renderer + physics (`usePhysicsLayout`, `Planet`, `ConnectionLine`, sizing/style helpers) + pure `timeScope` helpers. The time-scoping logic lives here so the app and editor can never diverge.
- **Join key** across systems = the company **`slug`**. The app reads **structure from Sanity** and **numbers from the sheet**, both resolved at the viewed year.

## Content model

### 1. Company (Planet)

| Attribute | Authored / Derived | Required | Notes |
|---|---|---|---|
| **Name** | Authored | Yes | Identifier + label text. |
| **Sector** | Authored | Yes | Assigns the planet to a sector group (drives default color + home position). |
| **Cartographer's Notes** (`description`) | Authored | Optional | Free-text context, shown in the side panel. Not time-bound. |
| **Valuation** | Derived from the sheet | Yes | In billions USD, per year. Drives planet **size** (area scales with valuation). All numbers come from the valuation sheet: market caps by formula, private/PSM values typed in there. |
| **Data source** | Authored (Sanity ref) | Yes | Which provider supplies the valuation: type `api` (Financial Modeling Prep) or `manual` (companiesmarketcap.com, Manual entry). Drives whether the ingest auto-fills the row. |
| **Position override** | Authored | Optional | An `x, y` spot stamped with a **start date**. *Soft* (pulled toward it, neighbors still nudge) or *pinned* (locked; others collide around it). Multiple overrides at different dates — see [Time-scoping](#time-scoping-yearly). With no override, the planet floats within its sector. |
| **Appearance windows** | Authored | Optional | A list of **year ranges** (`start_year` + optional `end_year`) controlling which yearly maps the company appears on. Empty = always visible. |
| **Fill / Stripes / Stripe orientation / Stroke / Glow** | Authored | Optional | Styling. Stripes (2+ colors) replace fill; orientation = vertical (default) / horizontal / diagonal. Defaults to the **sector's** style; only set when a company should differ. |
| **Ombré stripes** | Authored | Optional | A stripe *recipe* (Large Cap brand palettes): colour stops, stripe count, angle, blend (OKLab/sRGB), reverse, optional hairlines. Replaces Stripes and Fill when set. Same renderer on the site and in the Studio preview. (Plain stripes are hidden in Studio: every company that still holds them has an ombré that wins.) |
| **Company Vitals** (`vitals`) | Authored | Optional | Time-bound fact tags (name + optional statistic, e.g. "Minecraft" / "230M MAU"), each with its own date window. Shown in the side panel. **✅ Entered (2026-10-01).** |
| **Articles ("More from ESHAP")** | Imported by hand, editable in Studio | Optional | Evan's newsletter posts as their own `article` documents, each tagged with the companies and sectors it is about (`jobs/import-articles.ts`: RSS feed → Claude picks from the roster → Sanity; only ever adds). The panel shows up to three: the company's own, then its sector's, else the latest (`src/articles.ts`). Studio can feature, hide or re-tag one. |
| **Size, Label** | Derived | — | Size from valuation; label = name (+ valuation for the largest). |

### 2. Entity

A sub-brand/property that hangs off a parent — e.g. **ABC** or **Marvel** under Disney. Renders as a **plain text label** (same typography as a company name) with **no circle, fill, glow, or valuation**. It belongs to a sector and is typically tied to a company by a connection. Its label still claims collision space (tunable via the **Entity padding** knob).

| Attribute | Authored / Derived | Required | Notes |
|---|---|---|---|
| **Name** | Authored | Yes | Label text (e.g. "ABC"). |
| **Sector** | Authored | Yes | Its on-map home base. |
| **Appearance windows** | Authored | Optional | Year ranges controlling which maps it appears on (same model as a company). Empty = always visible. |
| **Position override** | Authored | Optional | Time-scoped `x, y` (soft or pinned), authored by dragging in the Layout lab. |

> An entity has **no valuation and no size**. Three independent time controls govern it: **appearance windows** (does it show), **position overrides** (where it sits), and its **connection windows** (is it linked).

### 3. Sector

A named group planets belong to; sets default appearance + on-map home base.

| Attribute | Authored / Derived | Required | Notes |
|---|---|---|---|
| **Name** | Authored | Yes | Matches the Sector value on each company. |
| **Center position** | Authored | Yes | The "gravity well" its planets cluster around. Separate **desktop** (landscape) + **mobile** (portrait) values, each time-scoped (`desktop_center` baseline + overrides). |
| **Default style** | Authored | Optional | Planet style fields applied to every member unless a company overrides them. |

> **Colour lives in Sanity (since 2026-10-03).** Sector default styles drive the planets *and* the sidebar swatches, list dots, search results, Aggregate bands and the PNG legend. The site-wide **background gradient** and **side-panel colour** are fields on **Map Settings**. The constants in [src/sectors.ts](../src/sectors.ts) are only the fallback used when Sanity is unreachable — keep them roughly in step, but edit colour in Studio.

Behaviors: toggle on/off in the legend, hover to highlight members, click to focus/zoom.

### 4. Connection

A straight line between two map nodes (companies and/or entities).

| Attribute | Authored / Derived | Required | Notes |
|---|---|---|---|
| **From / To** | Authored | Yes | The two nodes. Each endpoint can be a **company** or an **entity**. |
| **Style** | Authored | Yes | **Solid** = wholly owned / closed. **Dotted** = partial / acquisition in process. |
| **Description** | Authored | Optional | Tooltip text on hover. |
| **Effective from / until (year)** | Authored | Optional | `start_year` + optional `end_year`. The line renders only on years inside the window. Absent start = from the beginning; absent end = through the present. |

### 5. Time dimension

Every map view is anchored to a **year**. Past years render that year's **Oct 1 (Q4-start) snapshot**; the **current year** renders the latest data, labeled with its actual month (e.g. "JUL 2026"). Valuations are **real** (from the sheet), not mocked. Scrubbing the timeline updates each planet's size, and moves positions/connections/appearances to their state at that year.

> **What Studio shows, and what it hides (2026-12-17).** Forms carry only what an editor needs, with a line of help at most. Fields nobody uses but that still hold values are `hidden: true` rather than deleted, because Studio shows an "unknown field" warning on every document whose value has no field: `is_public`, `hq_country`, `founded_year`, `website`, `manual_source`, `swatch_background`, data-source `coverage_notes` / `ticker_format_hint`, plain stripes. Also hidden, but **still read by the site** as the base the layout lab layers over: position overrides, sector centers and Map Settings' slider values. Removed outright (empty everywhere): `last_synced`, `manual_valuations`, `eshap_content`, `external_articles`, data-source `notes`, a position's `end_date`.

## Time-scoping (yearly)

Positions, connections, and appearances are anchored to dates so the map changes shape over time instead of showing one fixed arrangement. Each year maps to a single **snapshot moment**: a past year `Y` → `Y-10` (its Oct-1 snapshot); the current year → the present month. The app and the editor resolve at these same moments through `map-core`'s shared `timeScope` helpers.

- **Positions (forward propagation).** Each override carries a **start date**. At the viewed year's moment T, a planet renders at the override with the **largest start date ≤ T**. If none qualifies, it doesn't render. A company's **earliest override is its first appearance** — but with sheet-driven auto-layout, most companies have no hand-placed override and simply float within their sector.
- **Appearance windows (companies + entities).** A `[start_year, end_year]` list; the node renders only on years inside a window (empty = always). Shared `yearWindowsActiveAt` enforces this in both the public resolver and the Studio editor. In the **aggregate view**, each company's bars appear only in its window years. **Retiring a company** (acquired / went private / shut down) is exactly this: keep its year values in the sheet, set `data_source` → manual, and cap its appearance window's `end_year` at its last year so it shows on old maps but vanishes from recent ones. Blanking cells alone won't hide it (no window = always visible). Client-facing recipe: [SHEET_EDITING_GUIDE.md → Retiring a company](SHEET_EDITING_GUIDE.md#retiring-a-company-acquired-went-private-shut-down).
- **Connections (windowed).** A `[start_year, end_year]` window; the line renders only on years inside it. The *dotted → solid* transition (in-process → closed) is authored as **two connection entries** with adjacent year ranges.
- **Editing workflow.** Positions and sector centers are moved in the **Layout lab**, whose year menu stamps each edit with the year being viewed. Connections and appearance windows are typed as years in Studio.

## Data & ownership — manual vs dynamic

**Structure** is authored in Sanity; **valuation numbers** live in the Google Sheet. The cross-system join key is the company **`slug`**.

| Data | Source |
|---|---|
| Public-company market caps (current year) | **Dynamic** — live `GOOGLEFINANCE()` formulas in the Google Sheet, keyed by the GF `ticker` + `exchange` + `Currency`/`FX_to_USD` (in billions USD). Past years are manual snapshots. |
| Company **data source** (which provider) | **Manual — Sanity** `data_source` reference (`api` → the reconciler writes the GF formula + syncs ticker/exchange/currency; `manual` → hand-entered, reconciler leaves the row's values alone). Mirrored into the sheet's "data source" column — edit it in Sanity, not the sheet. |
| Private / PSM valuations | **Manual** — typed into the Google Sheet (no API supplies these) |
| Positions, sector centers, connections, styles, entities, appearance windows, layout knobs | **Manual** — Sanity; positions, sector centers and layout knobs via the Layout lab |
| Vitals, description | **Manual** — Sanity |
| Articles (Evan's newsletter posts) | **Dynamic** — imported into Sanity by a hand-run workflow, then editable there (the import only adds) |
| Other Eshap content, external articles | **Manual now → dynamic later** (schema is already feed-shaped) |

**Valuation precedence** at a (company, year): sheet market cap → Sanity manual value → legacy name-matched sheet (so uncovered/"NA" companies still render). The map's "current" year = the newest year column in the sheet; the present month label comes from the newest ingest `last_updated`.

> **Sheet-cell ownership** — exactly which cells the nightly ingest writes vs. which are hand-editable (past-year values, `vetting_status`, `Notes`) is documented for non-engineers in [SHEET_EDITING_GUIDE.md](SHEET_EDITING_GUIDE.md). Short version: structure columns mirror Sanity; for FMP companies the ingest only ever rewrites the **current-year** value, so past years are freely correctable.

## Build status

The system is **live** — public app at `https://map.eshap.tv`, Studio at `https://eshap-media-map.sanity.studio`, nightly ingest on a GitHub Action.

| Phase | Status |
|---|---|
| **1 — Shared `map-core` package** (renderer + physics + `timeScope`) | ✅ done |
| **2 — Public app consumes `map-core`** | ✅ done |
| **3 — In-Studio Map Editor** (full content model: companies, entities, sectors, connections, vitals, content, time-scoped layout knobs, de-overlap physics; sizes planets from the **live valuation sheet** — slug × year — at the editor's selected year, with red not-live labels; connected collapsible control panel) | ✅ done |
| **4 — Public app reads Sanity + valuation sheet** (structure from Sanity at the viewed year; market caps from the sheet + FMP GitHub Action ingest; side panel, per-company primary metric, red "not-live" labels) | ✅ done |
| **5 — Yearly historical maps** (one column per year; past = Oct-1 snapshot, current = latest; year picker; appearance windows on companies + entities as year ranges; connection year ranges; per-year aggregate windowing) | ✅ done |

**Recently completed:**
- **FMP → Google Finance** ✅ *(live 2026-09-08; merged from `google-finance-alternative`)*. The paid FMP market-cap ingest is replaced with free `GOOGLEFINANCE()` formulas in the sheet (the app is unchanged — it just reads the published CSV). Live formulas for the current year; historical years manual (GF has no historical market cap). The re-tickering of OTC/ADR symbols to primary listings is done (Japanese via OTCMKTS+JPY, `Currency` override field). A scheduled + Sanity-webhook **roster reconciler** (`jobs/gf-sync-roster.ts`) keeps the sheet in sync. FMP is retained only as the tested rollback target. Full guide: [docs/GOOGLE_FINANCE.md](GOOGLE_FINANCE.md).

- **"More from ESHAP"** ✅ *(live 2026-12-17)*. 149 newsletter posts since September 2025, in the company panel with image, date and a Subscribers label. The same release folded the data sources into one row, moved Company Vitals below the articles, made the Aggregate view follow the sector checkboxes, and made a click on a switched-off sector's name turn it on and zoom to it (Map view, desktop).

**Next up:** the short-term list in [LAUNCH_CHECKLIST.md → Post-launch — short term](LAUNCH_CHECKLIST.md#post-launch--short-term).

**Outstanding:**
- **Mobile + touch** — ✅ touch is implemented (one-finger pan, two-finger pinch-zoom, tap-to-focus); square-view mobile position authoring is live in the Map Editor. Remaining: real-device QA. (Map editing is desktop-only by decision — no touch dragging.) See LAUNCH_CHECKLIST.md §2–3.
- **Yearly rollover** — ✅ built 2026-12-16, first real run January 1, 2027. The **Year rollover** workflow runs by itself every January 1: it locks the finished year at December 31 and opens the new year's live column, then posts a report as a GitHub issue. Details: [GOOGLE_FINANCE.md → Year rollover](GOOGLE_FINANCE.md#year-rollover-automatic-every-january-1).
- **Dynamic news feed** *(targeted for launch)* — nightly Action pulls free RSS (Yahoo Finance by ticker / Google News fallback) → Sanity `external_articles` (field and panel section removed 2026-12-17 as never used; in the git history). Short plan + open decisions in LAUNCH_CHECKLIST.md §4b.
- **About page** — ✅ built ([src/AboutModal.tsx](../src/AboutModal.tsx)): a CMS-driven modal (Sanity `about` singleton as a block/page-builder — sections = tabs, composed of header/body/button/link/photo blocks). Opened by the ABOUT (ⓘ) button; mobile-safe height + active tab stays left-aligned. Remaining: author content in Studio. LAUNCH_CHECKLIST.md §4b.
- **Historical map layout** — ✅ improved (2026-09-18): Time Machine "Explore" flies planets out from their sector wells; saved-year toggles morph between cached per-year layouts (no lag, no clustering/overlap). Remaining: adjust for mobile. LAUNCH_CHECKLIST.md §3.
- **Studio Map Editor polish** — ✅ typed X/Y positions for alignment, draggable Changes panel + collapsible inspector, draft/published duplicate fix. Studio redeployed 2026-09-18.
- **Typeface → Libre Franklin** — ✅ the site renders the self-hosted **Libre Franklin** (OFL Franklin Gothic revival) everywhere, including the PNG export. Decided 2026-09-24 to drop the Adobe ITC Franklin Gothic kit (no Adobe-side steps needed). See [CLAUDE.md → Typography](../CLAUDE.md).
- **Search** — ✅ built ([src/SearchBar.tsx](../src/SearchBar.tsx)): icon beside the view tabs expands over them; ranked dropdown, non-matches dim, and picking a result travels per view (Map zooms, Linear/List scroll, Aggregate pins). Remaining: QA on mobile. LAUNCH_CHECKLIST.md §4b.
- **Download: consistent framing + branding** — ✅ done (2026-09-18; [src/exportMap.tsx](../src/exportMap.tsx)): 16:9 PNG of the present map on a fixed canonical frame, side-panel legend + Eshap logo + Substack QR, a label-aware de-overlap pass, pre-rendered in the background so the download is instant. LAUNCH_CHECKLIST.md §4b.
- **Launch infra / SEO / analytics** — ✅ custom domain **map.eshap.tv** + HTTPS, `<title>` "ESHAP Media Universe", favicon set, OG/social share meta + 1200×630 image (all done by 2026-10-03). **Remaining:** analytics (GA4 vs a cookieless option — decision pending). LAUNCH_CHECKLIST.md §4c.
- **New colour palette** — ✅ shipped 2026-10-03: sector colours, 14 Large Cap ombré recipes, 0.75px grey outlines, darker background + side panel. Authored in the style lab, then migrated into Sanity by [jobs/migrate-palette.ts](../jobs/migrate-palette.ts) (32 documents). The style lab remains at `?style=1` for trying alternatives; its baked preset ([src/styleLab/preset.ts](../src/styleLab/preset.ts)) is empty.
- **Game mode** — ✅ shipped 2026-10-03 ([src/game/](../src/game/)): clicking the Eshap logo at the map's top-left starts a 90-second Pong-style round (welcome card → countdown → play → tiered end card). Desktop only. The physics hook is `suspended` while it runs and the layout is restored exactly on exit.
- **Front-end polish** — restyle toward the light mockup; loading-moment animation.
- ~~**Automate non-USD → USD market caps in the ingest**~~ *(OBSOLETE — the GF cut-over solved this in-sheet: the `FX_to_USD` column × `GOOGLEFINANCE("CURRENCY:xxxUSD")` converts every current-year cell to USD, and past years are entered pre-converted. Kept below only as reference if FMP is ever revived.)* FMP returns market cap in the stock's **listing currency**, not USD. Verified against the live Starter key: non-US **profile** (current cap) works (e.g. `RELIANCE.NS` → 17.3T INR, `PSM.DE` → 838M EUR), **forex history** works (`{CCY}USD` daily, direct — INRUSD/KRWUSD/EURUSD/HKDUSD/CNYUSD/JPYUSD/GBPUSD), but **historical market cap for non-US is 402-blocked**. Plan = **hybrid**: (a) prefer US-listed **ADR** tickers where a liquid one exists (BABA, TCEHY, TSM…) → FMP returns USD *and* full history, no FX; (b) for non-US primary listings, convert `localCap × {CCY}USD` in [jobs/ingest-valuations.ts](../jobs/ingest-valuations.ts) — current-year works **now** (profile × live rate), full history lights up after an FMP upgrade (historical rate at each Oct-1 snapshot); (c) private (ByteDance) stays manual. **Correctness musts:** use the **historical** FX rate at each snapshot's date (not today's) for frozen years; handle London **pence (`GBp`)** = GBPUSD ÷ 100; and a **guard** — if `currency ≠ USD` and no rate resolves, write `NA`, never the raw local number (this also fixes a latent bug: an api-sourced non-US ticker would otherwise write its local-currency cap straight into a USD cell). **Spot-check FMP's non-US caps** — `005930.KS` (Samsung) came back ~3× high. Integration points: capture `currency` in `fetchProfile` + a cached FX helper in [jobs/lib.ts](../jobs/lib.ts). Test in local CSV mode (`npm run ingest` → `jobs/market_cap.csv`) before it touches the live sheet.
- **Fix the resize problem** *(roadmap)* — resizing ratchets small planets outward and leaves gaps: `labelRadii` is the only physics input that changes on resize, and the re-settle is push-only (~140 separation sweeps vs ~15% attraction), so drift never reverses. Affects every re-settle trigger, not just resize. LAUNCH_CHECKLIST.md → Roadmap — layout stability.
- **GOOGLEFINANCE currency switches** — ✅ fixed for far-from-parity currencies (HKD, JPY, KRW, INR, CNY, SEK; 2026-09-21): the current-year formula computes both the local-currency and already-USD readings and keeps the one closer to last year's value. Verified live on Sega Sammy. Set `Currency` to the company's HOME currency (Sony → JPY, Alibaba → HKD) so the two readings differ. **Open decision** for EUR/GBP/CAD/AUD (~18 companies; Deutsche Telekom $151B is the one that matters): ratio-signature day-over-day correction vs. manual entry for the top 3 vs. accept. LAUNCH_CHECKLIST.md → Roadmap — data quality.
- **Plausibility check on Google Finance values** — ✅ live for Large Cap (2026-12-17); other sectors on the roadmap. GOOGLEFINANCE's `marketcap` currency can flip for dual-listed tickers (Sony went yen → dollars in one day, showing $0.90B); distrust GF-sourced values >~5× off the prior year, exempting manual rows. LAUNCH_CHECKLIST.md → Roadmap — data quality.
- **Accessibility controls** *(roadmap)* — reduced-motion (OS pref + manual toggle), keyboard-reachable planets, larger-labels / high-contrast toggles, screen-reader summary + List-view fallback. LAUNCH_CHECKLIST.md → Roadmap — accessibility.
- **Legacy cleanup** — retire `loadCompanies.ts` / `sheetValuations.ts` / the `historical.ts` mock once the sheet fully covers the roster.
- ~~**Paid access / gating**~~ *(DROPPED 2026-09-24 — no paywall. The whole map, historical years included, stays free; monetisation is the funnel to Evan's **Substack subscribe** via the About modal buttons and the download's Substack QR.)*

## Open questions worth confirming with the client

1. **Sector list** — fixed/curated, or editor-addable?
2. **Connections** — only solid/dotted, or more relationship types / directionality (who owns whom)?
3. **Per-company logos/links** — should a planet carry a logo, website link, or richer profile?
4. **Mobile positioning** — author mobile positions too, or auto-derive?
5. **Connection re-activation** — can a relationship lapse and resume? Today one continuous window per entry (multiple entries = multiple windows). *Dotted → solid* is settled: two adjacent entries.
6. **Valuation provider** — FMP Starter covers US + **non-US profiles/forex** but **not** non-US *historical* market cap (402). Moving to a global plan (FMP Ultimate / EODHD) — which unlocks full non-US history and lets the USD auto-conversion above cover past years — is a cost decision to make with the client. See the "Automate non-USD → USD market caps" item under Build status → Outstanding.
