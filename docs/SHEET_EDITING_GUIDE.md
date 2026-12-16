# Spreadsheet editing guide — who can edit what

This is the market-cap Google Sheet that feeds the map. A **nightly automation**
pulls fresh market caps from the data provider (Financial Modeling Prep, "FMP")
and writes them in. This guide explains which cells you can safely edit by hand
and which ones the automation manages — so nothing you type gets overwritten.

## The two systems, in one line

- **Sanity** (the CMS) owns the *structure*: which companies exist, their name,
  sector, ticker, data source, styling, positions, and connections.
- **This sheet** owns the *numbers*: each company's market cap, one column per year.

Edit structure in **Sanity**. Edit numbers in **the sheet**.

## TL;DR

- ✅ **You can freely edit** (never overwritten): `vetting_status`, `Notes`, and
  **every past-year value** (2015 → last year) for **any** company — plus **all**
  year values for manual-source companies.
- 🔒 **Automation-managed — don't hand-edit here**: `slug`, `name`, `sector`,
  `data type`, `data source`, `ticker` (edit these in Sanity), `exchange`,
  `fmp_company`, `last_updated`, and the **current-year** value for FMP companies.

## Column-by-column

| Column | Who owns it | Where to edit |
|---|---|---|
| `slug`, `name`, `sector`, `data type`, `data source`, `ticker` | Sanity (rewritten nightly) | **In Sanity** — sheet edits get overwritten |
| `exchange`, `fmp_company`, `last_updated` | Automation (FMP) | Leave alone |
| `vetting_status` | **You** | ✅ Edit freely in the sheet |
| `Notes` | **You** | ✅ Edit freely in the sheet |
| **Current-year** value (e.g. `2026`) — **FMP** companies | Automation (refreshed nightly) | Leave alone |
| **Past-year** values (2015 … last year) — **any** company | **You** | ✅ Edit freely — never overwritten |
| **All** year values — **manual** companies | **You** | ✅ Edit freely — never overwritten |

## The three rules that matter most

1. **Manual-source companies → fill any year, any time.** The automation never
   touches their market-cap values.

2. **FMP companies → only the *current year* is automatic.** Every past year is
   yours. If you spot a wrong historical number for an FMP company, just fix it —
   the automation preserves your correction and only keeps updating the current
   year going forward.

3. **Enter plain numbers, in billions of USD.** e.g. `1243.8` for a $1.24T
   company. Commas and decimals are fine (`1,243.8` works). **Do not** include
   `$`, `B`, or other letters — a value like `$1.2B` is read as invalid and gets
   **erased on the next nightly run**. Just the number.

## The `Link to Data Source` column — what the site shows as the sources

The company detail panel on the site reads this column and shows two things: the
**current data source** and the **historical data source(s)**, one per year. Write
one source per line, newest first, with the parts separated by `|`:

```
2026 | Reuters | https://www.reuters.com/…          ← a single year
2015–2025 | companiesmarketcap.com | https://…      ← a range of years
Yahoo Finance | https://finance.yahoo.com/…         ← no years = every year the company has a number
```

- The line that covers the **current year** is shown as the current source (for
  manual companies, with "Updated Monthly" — or "Updated Yearly" for PSM companies;
  Google Finance companies always show "Google Finance · Live").
- Lines for **past years** are the history. Years that share a source can be
  written as one range. The site shows the newest line and tucks the rest behind
  a "+ N more" button.
- The link is optional: `2023 | Variety` shows "Variety" as plain text.
- A line with neither a year nor a link (e.g. "Not in google finance") is ignored.
- Changes appear on the site the next morning, when the daily snapshot runs.

## Every January: the new year

On January 1 an automatic job adds the new year's column and locks the finished year. **Don't add the
column yourself:** an empty one breaks the site's daily backup. Details: [GOOGLE_FINANCE.md → Year rollover](GOOGLE_FINANCE.md#year-rollover-automatic-every-january-1).

Once it has run:

- **The finished year is locked at December 31** as plain numbers. You can correct
  any of them by typing over it; nothing overwrites past years.
- **Google Finance companies** update themselves in the new column.
- **Manual companies** start the year with last year's number and last year's source.
  When you have a new figure, type it in the new column **and** add a source line at
  the top of `Link to Data Source`, e.g. `2027 | Reuters | https://…`. Without that
  line the site shows no current source once the number changes.

## Retiring a company (acquired, went private, shut down)

When a company **stops existing** as a standalone (e.g. Twitter → taken private in
2022, or one company absorbed by another), you usually want it to **keep showing on
the old-year maps at its historical market cap, but disappear from recent years**.
That takes **two steps, in two places**:

1. **In the sheet — keep its history, blank the years after.** Fill the year
   columns for the years it existed (each past year = that year's value), and leave
   every year *after* it retired **blank**. (Set its `data source` to **Manual
   entry** in Sanity first, so the automation stops trying to fetch a live value.)

2. **In Sanity — add an Appearance Window.** On that company, add an **Appearance
   window** with **start_year** = its first year on the map and **end_year** = the
   **last year it existed**. Example for Twitter: start `2015`, end `2022`.

**Both steps are required.** The window controls *which years it shows on*; the
sheet columns control *how big it is each year*. ⚠️ Blanking the later cells alone
is **not** enough — a company with no Appearance Window is treated as *always
visible*, so without the window it would still (wrongly) appear on the current map.

## How to tell a manual company from an FMP company

Look at the **`data source`** column:

- **"companiesmarketcap.com"** or **"Manual entry"** → manual. Fill in every year.
- **"Financial Modeling Prep"** → FMP. Only correct past years if needed; leave
  the current year to the automation.

## Handy to know: force a full re-pull

If you ever want the automation to **re-fetch an FMP company's entire history**
from scratch (for example, after correcting its ticker in Sanity), **clear that
company's year cells**. The next nightly run sees the row is empty and re-pulls
the full history for it. (Leaving cells filled = the automation only touches the
current year.)

## When does the automation run?

Once a day, at midnight (UTC). Edits you make during the day are safe — the run
reads the sheet, keeps everything it's supposed to keep, and only rewrites the
cells listed as automation-managed above.
