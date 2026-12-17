# Google Finance transition (FMP → GOOGLEFINANCE)

Status: **LIVE** (merged to `main`; cut over 2026-09-08). The public app reads the
Google Finance sheet, the Sanity-webhook reconciler keeps it in sync, and FMP is
retained only as the tested rollback target. Goal (met): replace the paid FMP
market-cap ingest with free Google Finance data.

## The key architectural fact

`GOOGLEFINANCE()` is a **Google Sheets formula, not a REST API.** You can't call
it from the Node/FMP tooling in [jobs/](../jobs). So the market-cap source moves
**out of the ingest job and into the sheet itself** — live formulas in the
current-year column.

**The app is unchanged.** It reads the published CSV
([src/loadValuations.ts](../src/loadValuations.ts)) no matter how the sheet is
populated. This whole transition is data-pipeline only.

Decisions (this branch):
- **Fresh sheet** for Google Finance; the old FMP sheet + its nightly Action stay untouched as a reference.
- **Live formulas** in the current-year column; **historical years entered manually**.
- **Currency + FX_to_USD columns** so every year reads in billions USD.
- **Year columns newest-first** (`2026 … 2015`) — cosmetic only; the app matches by header name, not position.
- **Year rollover:** the current year is live all year; every January 1 a workflow **locks the finished year at its December 31 value** and opens the new live column (see [Year rollover](#year-rollover-automatic-every-january-1)).
- A scheduled **roster reconciler** keeps the sheet in sync with Sanity (adds new companies, dedups, syncs metadata) — **append/metadata-only, never overwrites existing year values**.

## New-sheet schema

Left → right. Only **`slug`** and the **year columns** are load-bearing for the app
([src/loadValuations.ts](../src/loadValuations.ts) joins by `slug`, reads any
`/^\d{4}$/` header); the rest is for humans + sorting.

| Column | Filled by | Notes |
|---|---|---|
| `slug` | reconciler (from Sanity) | **Required** — the join key. |
| `name`, `sector`, `data type`, `data source` | reconciler (mirrors Sanity) | metadata sync; safe to sort by. |
| `ticker` | reconciler | the **GOOGLEFINANCE symbol** (e.g. `NSE:RELIANCE`, `NASDAQ:AAPL`). |
| `exchange` | reconciler | display. |
| `Currency` | reconciler | listing currency (`USD`/`INR`/…). |
| `FX_to_USD` | formula | `=IF(Currency="USD",1,IFERROR(GOOGLEFINANCE("CURRENCY:"&Currency&"USD"),""))` |
| `vetting_status`, `Notes` | you | never touched by the reconciler. |
| `last_updated` | you (optional) | drives the "current month" label; else calendar month. |
| `2026` (current) | live formula | `=IFERROR(GOOGLEFINANCE(ticker,"marketcap")*FX_to_USD/1e9,"")` → billions USD. |
| `2025 … 2015` | you (manual) | static billions-USD snapshots. |

**Sorting is safe:** the app and the reconciler both key off `slug`, and Google
Sheets keeps *same-row* relative references valid through sorts + column moves — and
every per-row formula here references only cells in its own row.

## Year rollover (automatic, every January 1)

Each year column lives its whole life in place: live formulas while it's the
running year, plain numbers forever after. The **Year rollover** GitHub workflow
makes the switch **by itself every January 1**, just after midnight New York time.
GitHub starts this repo's scheduled jobs late (11-19 hours, measured December 2026),
so expect it during January 1, maybe that evening; the
locked numbers are the December 31 close either way. If something is down it tries again each day until
January 7; once it has worked, those extra runs find nothing to do.

**Decided 2026-12-16:** it runs without anyone pressing a button. A finished year
locks at its **December 31** value. Manual companies start the new year with last
year's number, and keep showing last year's source, until someone updates them.

### What people do in January

1. **Read the report.** The workflow posts it as an issue in the GitHub repo. Lines
   marked **CHECK** are numbers that moved more than 35% in the last week of the
   year: a real move, or a Google Finance glitch? Correct one by typing over it.
2. **Look at https://map.eshap.tv:** the current map says JAN of the new year, and
   the finished year is in the Time Machine.
3. **Update the manual companies** during the month: type the new number and add a
   `2027 | Source | link` line (see [SHEET_EDITING_GUIDE.md](SHEET_EDITING_GUIDE.md#every-january-the-new-year)).

**No report by January 2?** GitHub → **Actions → Year rollover** shows what happened;
a line starting with ✗ says why it refused to write. To run it by hand: **Run
workflow** with **apply** unticked is a preview that writes nothing, ticked writes.

**Don't add the new year's column by hand.** The site moves to a new year as soon as
one company has a number in it, and an empty column makes the daily snapshot fail.

### What it does

All in one write, so the site never sees a half-finished sheet:

- **Locks the finished year:** every formula in its column becomes a plain number.
- **Adds the new column** to its left, with live formulas for the same companies.
- **Carries the rest forward:** manual numbers, `-` (hidden) and `NA`.

The locked numbers come from the daily copies of the sheet in git history
(`public/valuations-snapshot.csv`, kept since 2026-09-19): the first copy after US
markets close on the lock date. So running it late still locks the December 31
values. Running it twice is safe: once a year is locked it reports "Nothing to do".

### Changing a locked year afterwards

- **A few numbers:** type over them in the sheet. Nothing overwrites past years.
- **The whole year, to another date** (e.g. October 1): run the workflow with
  **relock** = `2026` and **lock_date** = `10-01`, preview first. It changes only the
  companies that were on Google Finance; manual numbers and hidden companies stay.
  Hand corrections to those Google Finance companies are overwritten.
- **The rule for every future year:** change `DEFAULT_LOCK_DATE` in
  [jobs/rollover-year.ts](../jobs/rollover-year.ts) and the `lock_date` default in
  [the workflow](../.github/workflows/rollover-year.yml).

### If it's late

Until it runs, the nightly sync keeps last year's column live and the site keeps
showing last year as current, labelled DEC. Nothing is lost.

Code: [jobs/rollover-year.ts](../jobs/rollover-year.ts),
[.github/workflows/rollover-year.yml](../.github/workflows/rollover-year.yml). Local
preview, no credentials needed: `cd jobs && npm run rollover-year`.

## Migration plan

Legend: 🤖 = code/tooling (this repo) · 🧑 = manual step (Google Sheets / GitHub /
Netlify). Ordered so the map never runs on stale data and rollback is one env flip.

### Phase 1 — Tooling (🤖, in this branch) ✅ built
- [x] `jobs/gfTicker.ts` — shared ticker→GOOGLEFINANCE + currency + formula helpers.
- [x] `jobs/gf-formulas.ts` — offline preview CSV (`npm run gf-formulas`); optional now that the reconciler populates the sheet directly.
- [x] `jobs/gf-sync-roster.ts` — the **reconciler** (`npm run gf-sync-roster`): adds new companies (with formulas), syncs metadata, dedups, flags orphans + needs-review. **Dry-run by default; `--apply` writes. Never touches existing year values / vetting / notes.**
- [x] `jobs/switch-datasource-to-gf.ts` — bulk re-point companies' `data_source` FMP → Google Finance (+ `--deprecate-fmp`).
- [x] `.github/workflows/gf-sync-roster.yml` — nightly + `workflow_dispatch` + `repository_dispatch` (webhook), `--apply`, targets `GF_SHEET_ID`.
- [x] `jobs/rollover-year.ts` — the yearly rollover, as its own workflow, automatic every January 1 (built 2026-12-16; first real run January 1, 2027).

### Phase 2 — Create & populate the new sheet (🧑) ✅ done
- [x] New Google Sheet created (`GF_SHEET_ID` = `1hDi6Kw55yGSDk5f0FWNDLW7JNbwiVb9TZrJzd4pZMZE`), shared Editor with the service account, header row set. Note: a **KEY/legend row sits above the header** and headers carry **🔒/✏️ emoji markers** — all tooling normalizes emoji and finds the header row by locating `slug`.
- [x] Reconciler run + re-tickered the roster in Sanity. Key findings (in [[gf-exchange-support]] memory): GOOGLEFINANCE has **no data for TYO/SHA** → Japanese names use `OTCMKTS:<US OTC ticker>` reporting in JPY; Sony uses `NYSE:SONY` (JPY). A **Currency override** field on the company (+ entity) handles OTCMKTS/ADR cases; KRX (Samsung/LG) verified real via implied-share-count. Non-US primary listings work on HKG/LON/NSE/EPA/ETR/AMS/TSE/SHE/ASX/BIT/BME/STO/KRX.
- [x] Past-year history filled (~123–169 companies per year, 2015→2026).
- [x] Sheet **Published to web → CSV**.

### Phase 3 — Verify on dev (🧑 + 🤖) ✅ done
- [x] `.env.local` `VITE_VALUATIONS_CSV_URL` pointed at the GF CSV; dev map verified (non-US now populated; US matches).

### Phase 4 — Wire the reconciler (🧑) ✅ done (webhook pending)
- [x] Branch merged to `main` so the workflow is on the default branch.
- [x] **GitHub secrets set** (`gh secret set`, repo `zscheinfeld/media-map-web`): `GF_SHEET_ID`, `SANITY_PROJECT_ID` (`haxcsjkn`), `SANITY_AUTH_TOKEN`, `GOOGLE_SERVICE_ACCOUNT_JSON` (contents of the service-account key file). `SANITY_DATASET` is hardcoded `production` in the workflow.
- [x] `workflow_dispatch` test run **succeeded** (5 metadata + formula updates, 0 new).
- [x] **Sanity webhook** for instant-on-publish — **live & verified** (a company publish fires `repository_dispatch` → reconciler in ~30s). A fine-grained PAT (repo `media-map-web`, **Contents: Read/write** + Metadata) is set in the webhook's `Authorization: Bearer` header. In manage.sanity.io → **project** `haxcsjkn` → API → Webhooks:
  - URL `https://api.github.com/repos/zscheinfeld/media-map-web/dispatches`; POST; trigger Create/Update/Delete; **filter** `_type == "company"`.
  - Headers: `Authorization: Bearer <PAT>` (name=`Authorization`, value=`Bearer <token>` — no `< >`), `Accept: application/vnd.github+json`.
  - **Projection** (this is the request body): `{"event_type":"sanity-company-change"}` — must equal a `repository_dispatch.types` entry.
  - Debug via the webhook's **Attempts** log: `204` = accepted; `401 Bad credentials` = malformed/invalid token in the Authorization header; `422` = the Projection/`event_type` is wrong.

### Phase 5 — Production cut-over (🧑) ✅ done (2026-09-08)
- [x] Set `VITE_VALUATIONS_CSV_URL` in **Netlify → Environment variables** to the GF published CSV (`2PACX-1vQ6iO…`); triggered a deploy. *(Vite bakes env at build time — set it, then deploy.)*
- [x] Verified the live map (non-US companies populate). **Rollback = set the env var back to the FMP URL + redeploy.**

### Phase 6 — Retire FMP (🧑) ✅ done (2026-09-08, kept as rollback)
- [x] **`ingest-valuations` nightly schedule disabled** — the cron in [.github/workflows/ingest-valuations.yml](../.github/workflows/ingest-valuations.yml) is commented out; the workflow stays **manually runnable** (`workflow_dispatch`) so the FMP sheet can be freshened if we ever roll back.
- [ ] *Fully retire later:* delete the workflow file + `jobs/ingest-valuations.ts` and drop the `FMP_API_KEY` / `SHEET_ID` secrets. Not urgent — costs nothing sitting idle.

**Rollback target (FMP):**
- FMP published CSV URL (verified 2026-09-08 — non-US primary listings show `NA`, the pre-GF state):
  `https://docs.google.com/spreadsheets/d/e/2PACX-1vS9BZhbZLqumuFYBcEzqp33tZXaoaRjP9onsu9tgzJ2QeuE5yPxjk_6Og4JmK3FFewoj0JGIwDstPMc/pub?output=csv`
- To roll back: set Netlify `VITE_VALUATIONS_CSV_URL` to that URL → redeploy; optionally run the `ingest-valuations` workflow once (manual dispatch) to refresh the FMP sheet first. Note: rolling back re-introduces `NA` for all non-US primary listings — that's expected (it's why we moved to GF).

**Where things can go wrong:** OTC re-tickering (Phase 2) is the real work; London pence + non-US share-count accuracy need spot-checks (Phase 3); the reconciler must stay append/metadata-only (Phase 1) or it'll clobber formulas.

## The formula

The current-year cell reads the market cap in **billions USD**, pulling the rate
from the row's `FX_to_USD` column (see schema above):

```
# FX_to_USD column (row 2): 1 for USD, else the live rate:
=IF(Currency="USD",1,IFERROR(GOOGLEFINANCE("CURRENCY:"&Currency&"USD"),""))

# current-year column: market cap × FX ÷ 1e9:
=IFERROR(GOOGLEFINANCE(ticker,"marketcap")*FX_to_USD/1e9,"")
```

`IFERROR(…, "")` keeps a transient `#N/A` from corrupting the published CSV — the
cell just goes blank that refresh, and the app falls back exactly as today.
`gf-formulas.ts` currently emits a **self-contained** variant (FX baked into each
cell); it'll be reworked to the FX-column layout above as part of Phase 1.

## Generating the formulas

`jobs/gf-formulas.ts` converts every stored ticker into a GOOGLEFINANCE symbol +
paste-ready formula, in the sheet's row order:

```bash
cd jobs
VALUATIONS_CSV_URL="<published CSV link from app .env.local>" npm run gf-formulas
# → jobs/gf-formulas.csv (columns: slug, name, ticker, gf_ticker, currency,
#   needs_review, formula). Paste the `formula` column down the current-year
#   column; rows flagged `needs_review` are blank — handle them manually.
```

Ticker suffix → GOOGLEFINANCE exchange prefix + currency (see `SUFFIX_MAP` in the
script): `.T`→TYO/JPY, `.HK`→HKG/HKD, `.SS`→SHA/CNY, `.SZ`→SHE/CNY, `.L`→LON/GBP,
`.PA`→EPA/EUR, `.DE`→ETR/EUR, `.F`→FRA/EUR, `.MI`→BIT/EUR, `.AX`→ASX/AUD,
`.KS`→KRX/KRW, `.NS`→NSE/INR, `.TO`→TSE/CAD, … US (no suffix) → NASDAQ:/NYSE:.

## The re-tickering problem (biggest task)

The Sanity tickers were chosen for FMP, which happily uses **OTC/ADR pink-sheet
symbols** for many non-US names — and **GOOGLEFINANCE can't resolve most OTC pink
tickers**. So these come out `needs_review` and must be re-pointed at a
**primary-exchange listing** (local currency, converted) or a **major US-listed
ADR** (NYSE/NASDAQ, USD, no conversion — GF *does* support those):

| Company | Stored (FMP) | Use for Google Finance | Currency |
|---|---|---|---|
| Reliance | `RLNIY` (OTC) | `NSE:RELIANCE` | INR |
| Tencent | `TCTZF` (OTC) | `HKG:0700` | HKD |
| Samsung | `SSNLF` (OTC) | `KRX:005930` | KRW |
| ProSieben | `PBSFY` (OTC) | `ETR:PSM` | EUR |
| Alibaba | (varies) | `NYSE:BABA` *(USD ADR — simplest)* or `HKG:9988` | USD / HKD |

(Verify each in the sheet — GF resolves a symbol if `=GOOGLEFINANCE("SYM","price")`
returns a number.) Private companies (ByteDance, TikTok US, SpaceX, OpenAI,
Anthropic) have no ticker and stay manual regardless of provider.

## Caveats to watch

- **OTC/ADR pink sheets** → mostly unsupported by GF; re-ticker (above).
- **London (`LON:`)** quotes *prices* in pence (GBX); confirm whether `marketcap`
  comes back in GBP or GBX before trusting the conversion.
- **Currency values** (`CURRENCY:xxxUSD`) are live-only in GF (no history), which
  is fine for the live current-year cell.
- **Spot-check the converted numbers** against a known source — GF's non-US market
  caps and share counts can be off (same caution the FMP notes call out).
- **~20-min delay + periodic recalc** — the current-year value drifts intraday;
  acceptable for a "current" snapshot.

## Retiring FMP

Once the current-year formulas are trusted, the FMP ingest
([jobs/ingest-valuations.ts](../jobs/ingest-valuations.ts)) is no longer the
market-cap source. Keep it around until the sheet is fully on GF; then drop the
`FMP_API_KEY` dependency. `suggest-tickers.ts` (FMP name search) can still help
find primary-listing symbols, or retire it too.

## Resilience: the daily snapshot is the baseline; the live sheet upgrades it

Google's "publish to web" CSV endpoint is not an API, and it fails **two ways**:

1. **Outright** — rate limits, transient 5xx, or an **HTML consent page served
   with a 200**, which used to parse as "a sheet with no slug column" and
   silently produce empty data.
2. **Degraded** *(the common one)* — the sheet's `GOOGLEFINANCE()` formulas error
   inside Google's publish pipeline, and the formula's `IFERROR(…, "")` turns
   each error into a **blank current-year cell**. The CSV arrives with a 200, a
   valid slug column and the right row count, but a third of the market caps
   missing. Measured 2026-09-19: **two of three fetches, eight seconds apart,
   were degraded** (64 vs 177 current-year values). Hand-entered years are never
   affected.

Either way the app used to fall through to stale code-bundled values (wrong
market caps, 173 of 183 companies), and every planet name in the Map Editor
turned red (no live value → the "not live-sourced" flag). Now:

- **Snapshot first.** The app paints from `public/valuations-snapshot.csv` the
  moment it loads — same-origin and cached, so within tens of milliseconds and
  always with a complete roster (no more legacy-sized planets or a missing
  Space X for the first second). The live sheet then **upgrades it in place**
  when it lands (planet sizes tween to the fresh values); if the live fetch
  fails, the snapshot simply stays. The legacy code-bundled values are reached
  only if the snapshot file itself is missing, which can't happen once deployed.
- **Quality check + re-fetch.** The app ([src/loadValuations.ts](../src/loadValuations.ts))
  and the Studio editor ([studio/tools/mapEditor/liveValuations.ts](../studio/tools/mapEditor/liveValuations.ts))
  retry outright failures with backoff, treat an HTML body as a failure, and
  detect a degraded copy by comparing the newest year's fill to the previous
  year's (healthy ≈ 1.0, degraded ≈ 0.35). A degraded copy is healed from the
  snapshot immediately; only when there is no snapshot to heal from is it
  re-fetched (up to twice, keeping the fullest).
- **Cell-level healing.** Whatever is still blank is filled **per company, per
  year** from the daily snapshot — real-time values where Google delivered
  them, yesterday's where it didn't, never the legacy numbers. Only companies
  present in the live sheet are touched (a deleted row stays deleted), a live
  value always wins, and hidden (`-`) cells are respected.
- **Daily snapshot.** [.github/workflows/snapshot-valuations.yml](../.github/workflows/snapshot-valuations.yml)
  runs [jobs/snapshot-valuations.ts](../jobs/snapshot-valuations.ts) daily
  (02:00 UTC, after the roster sync). It fetches until it gets a healthy copy
  (keeping the fullest of up to 6), and **refuses to overwrite** the existing
  snapshot with a truncated roster or fewer current-year values than it already
  has — so the snapshot is always a healthy copy. It commits to
  `public/valuations-snapshot.csv`; Netlify deploys it, so it's same-origin. A
  **red run** = Google was failing at that moment; the run history doubles as
  an outage log.
- **Diagnostics.** The app logs `[media-map] valuations source: …` twice on a
  normal load — `snapshot (live pending)` at first paint, then `live` or
  `live+snapshot (N blank cell(s) filled from the daily snapshot)` when the
  upgrade lands; `snapshot (live unavailable: …)` if it never does — and
  sets `window.__mediaMapValuations = {source, detail, loadedAt}`, so a
  wrong-looking map is diagnosable from the console in seconds.

**Setup (one-time):**
- GitHub repo secret `VALUATIONS_CSV_URL` = the same publish-to-web CSV link
  Netlify has as `VITE_VALUATIONS_CSV_URL`. Then trigger the workflow once
  manually (Actions → Snapshot valuations → Run workflow) to confirm it's green.
- *(Recommended)* Studio env `SANITY_STUDIO_VALUATIONS_SNAPSHOT_URL` =
  `https://<site>.netlify.app/valuations-snapshot.csv` so the editor heals
  blanks too instead of showing red names during a degraded publish.
  `netlify.toml` serves that file CORS-open for this purpose. Bake it in with a
  Studio redeploy.

**Longer-term option:** the root cause is evaluating `GOOGLEFINANCE()` at
publish time. Moving the current-year values to a scheduled job that writes
plain numbers into the sheet (or serving the snapshot as the primary source and
refreshing it hourly) would remove the flakiness entirely rather than heal it.

## Currency flips in `marketcap` (and the self-correcting formula)

GOOGLEFINANCE's `marketcap` attribute is **not** returned in a stable currency for
dual-listed tickers, and it flips without warning — **even with an exchange
prefix** (`HKG:9988` is already prefixed). Observed 2026-09-19…21: Alibaba USD →
HKD → USD on consecutive days; `NYSE:SONY` JPY → USD; `OTCMKTS:SGAMY` JPY → USD.
A hand-set `Currency` column can't follow that, so the map showed $2,159B, $36B,
$0.90B and $0.03B on those days.

The current-year formula (`marketCapFormula` in [jobs/gfTicker.ts](../jobs/gfTicker.ts))
now computes **both readings** — the number × FX ("it's local currency") and the
number × 1 ("it's already USD") — and keeps whichever is closer, by log-distance,
to **last year's value in the same row**:

```
=IFERROR(LET(raw,GOOGLEFINANCE(<sym>,"marketcap")/1e9, loc,raw*<FX>, prev,<last year>,
  IF(OR(NOT(ISNUMBER(prev)),prev<=0,ABS(LN(<FX>))<LN(2)), loc,
     IF(ABS(LN(loc/prev))<=ABS(LN(raw/prev)), loc, raw))),"")
```

- A flip is never subtle (8× for HKD, 150× for JPY, 1,400× for KRW), so the pick
  is unambiguous where it matters.
- **Near-parity currencies (EUR, GBP, CAD, AUD — rate between ½ and 2) are left
  alone.** A flip there is only a 15–40% error, indistinguishable from a genuine
  year-over-year move; simulating against the roster showed the test would
  "correct" real changes on those rows. They keep the plain local reading.
- No prior-year value (a new company, or a `-`) → local reading, as before.
- Simulated against the live roster on 2026-09-21: changed exactly the two rows
  that were broken that day (Alibaba, Sega Sammy) and none of the other 107.

**Rule for the `Currency` field: set the company's HOME currency, never USD as a
patch.** With USD (rate 1) both readings are identical and there is nothing to
choose between — so Sony must be `JPY`, Alibaba `HKD`, Sega Sammy `JPY`. (WPP,
Publicis and Deutsche Telekom keep USD: Google has been consistently USD for them
and their currencies are near parity, where the formula defers anyway.)

The reconciler rewrites every api row's current-year formula on each run, so a
formula change rolls out by running the **GF sync roster** workflow once.
