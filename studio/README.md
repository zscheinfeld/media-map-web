# Media Map — Sanity Studio (CMS)

This is the content management surface for the Media Map project. It's a
[Sanity Studio v3](https://www.sanity.io/docs/sanity-studio) app that lives
alongside the existing Vite/React app in the same repo (`studio/` is a sibling
of `src/`). The two are developed and deployed independently.

- **The map (read side)** stays fully public.
- **This Studio (edit side)** is private, gated by Sanity's built-in auth.

The public map reads its structure from here and its numbers from the Google Sheet.
The content model is described in [docs/PROJECT.md](../docs/PROJECT.md).

## Data model overview

| Type | What it is |
|------|------------|
| **Company** | A "planet". Has a sector, a data source and optional style overrides. |
| **Sector** | A grouping + a "gravity well" on the map (desktop & mobile center coordinates). Holds a default style that its companies inherit. |
| **Connection** | A line between two companies (solid = wholly owned/closed, dotted = partial/in-process). Optionally time-scoped. |
| **Article** | One of Evan's newsletter posts, imported daily and tagged by company and sector. |
| **DataSource** | Where a company's valuation comes from (Google Finance, or typed into the sheet). |

Relationships:

- A **Company** references one **Sector** and one **DataSource**.
- An **Article** references the **Companies** and **Sectors** it is about.
- A **Connection** references two **Companies** (`from` / `to`).
- A **Company** inherits its **Sector**'s `default_style` and overrides
  individual fields via its own `planet_style` (one-level shallow merge).

**Styling & data-source nuances** (also documented inline in the schema files):

- `planet_style` / `default_style`: only fill in what differs from the default.
  Stripes (2+) win over a flat fill. The form shows a **live planet preview**.
- `ticker`: required when the selected DataSource is type `api`; `manual` sources
  show a short note instead of the box.
- Some fields are `hidden` on purpose: see "What Studio shows, and what it hides"
  in [docs/PROJECT.md](../docs/PROJECT.md).
- Time-scoping: positions and sector centers use **forward propagation** (the
  override with the largest `start_date ≤ T` wins at moment T); Connections and
  appearance windows use **year ranges**.

## Setup

Requires Node 18+.

```bash
cd studio
npm install
```

### Configure project ID, dataset, and token

Project ID and dataset are read from environment variables (see `.env.example`).
Copy it and fill in your values:

```bash
cp .env.example .env
```

```dotenv
SANITY_STUDIO_PROJECT_ID=your_project_id   # from sanity.io/manage
SANITY_STUDIO_DATASET=production
SANITY_AUTH_TOKEN=your_write_token         # only needed for the import script
```

If you don't have a project yet, create one:

```bash
npx sanity@latest init --bare   # creates a project, prints its ID
```

Then put the printed project ID in `.env` (or in `sanity.cli.ts`).

> Env vars are read by `sanity.config.ts` and `sanity.cli.ts`. The `SANITY_STUDIO_*`
> prefix is Sanity's convention for values inlined into the Studio build, which
> `sanity dev`/`build` load from `.env` automatically. The **import script** loads
> `studio/.env` itself (via `process.loadEnvFile`, Node 20.12+), so `npm run import`
> picks it up too — no need to export or inline the vars.

## Run locally

```bash
cd studio
npm run dev
```

Opens the Studio at http://localhost:3333. Log in with the Sanity account that
has access to the project.

## Layout lab

Positions, sector centers, spacing and type are set in the layout lab, which runs
on the public site. The **Layout lab** tab ([tools/layoutLab/](tools/layoutLab/))
opens it and publishes the layout settings copied from it. See the repo's `CLAUDE.md`.

## Importing data (one-time seed)

`npm run import` populates the dataset from the existing app's data:

1. Fetches the same Google Sheet the Vite app reads.
2. Creates a **Sector** per unique sector and a **Company** per row.
3. Ports `SECTOR_FLAT_STYLES`, `COMPANY_STYLES`, and sector center coordinates
   from `../src/sectors.ts` into `Sector.default_style`,
   `Company.planet_style`, and `Sector.desktop_center` / `mobile_center`.
4. Ports `COMPANY_POSITIONS` from `../src/layout.ts` into a single-element
   `position_overrides` array on each matching company.
5. Creates one **Connection** per entry in `../src/connections.ts`.
6. Seeds three **DataSource** docs (FMP, Yahoo, Manual).
7. Assigns each company's data source: companies the sheet marks **"NOT PUBLIC"**
   get the **Manual** source (and `is_public = false`); everything else gets
   **FMP**.
8. Prints a summary of what was created.

```bash
# Needs a write-enabled token. Either put it in .env and export, or inline it:
SANITY_AUTH_TOKEN=sk... SANITY_STUDIO_PROJECT_ID=abc123 npm run import
```

- **Idempotent:** documents use deterministic IDs (`company.<slug>`,
  `sector.<slug>`, `dataSource.<code>`, `connection.<fromSlug>__<toSlug>`), so
  re-running skips anything that already exists instead of duplicating.
- **`--reset`:** wipe all managed documents first (handy during development):
  ```bash
  SANITY_AUTH_TOKEN=sk... SANITY_STUDIO_PROJECT_ID=abc123 npm run import -- --reset
  ```

Notes / known limitations:

- The script imports the data modules from `../src` directly, so it must run
  from inside `studio/` with the Vite app present as a sibling.
- The sheet's only machine-readable public/private signal is the literal
  "NOT PUBLIC" note; private companies flagged only by cell color in the sheet
  will import as public.
- Connections whose `from`/`to` company isn't present in the sheet are skipped
  with a warning.
- It does **not** seed valuations; those live in the Google Sheet.

## Deploy to a shared Studio URL

To share with the client at `https://<your-project>.sanity.studio`:

```bash
cd studio
npm run deploy   # = sanity deploy
```

The first deploy asks you to choose the studio hostname. Requires the project ID
to be set (env or `sanity.cli.ts`) and a logged-in Sanity account.

## Typecheck

```bash
cd studio
npm run typecheck   # tsc --noEmit
```
