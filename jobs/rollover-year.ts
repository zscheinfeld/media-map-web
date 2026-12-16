// Year rollover for the valuation sheet. The "Year rollover" workflow runs it by
// itself every January 1 (and retries daily to January 7); it can be run by hand too.
//
// In ONE atomic write (the site never sees a half-done sheet) it:
//   1. locks the year that just ended: every formula in its column becomes a plain
//      number, the value at the lock date (default Dec 31, after the US close);
//   2. inserts the new year's column to its left, with live GOOGLEFINANCE formulas
//      for the companies that had one;
//   3. carries everything else forward (manual numbers, "-" = hidden, "NA"), so
//      the new year starts complete. Manual companies keep last year's number, and
//      the site keeps showing last year's source for it, until someone updates it.
//
// The locked numbers come from the daily sheet copies in git history
// (public/valuations-snapshot.csv), so the result doesn't depend on which day this
// runs, and a year can be re-locked to another date later (--relock).
//
// DRY RUN BY DEFAULT: prints the plan and writes nothing. Without GF_SHEET_ID it
// previews from the newest daily copy (no credentials needed).
//   npm run rollover-year                              # preview
//   npm run rollover-year -- --apply                   # write
//   npm run rollover-year -- --lock-date=10-01         # lock at Oct 1 instead
//   npm run rollover-year -- --relock=2026 --lock-date=10-01   # change a locked year
//   npm run rollover-year -- --year=2027               # name the new year explicitly
// Env (to read/write the sheet): GF_SHEET_ID, GOOGLE_SERVICE_ACCOUNT_JSON (or
// GOOGLE_APPLICATION_CREDENTIALS). Optional GF_SHEET_TAB. Needs full git history.
import {execFileSync} from 'node:child_process'
import {appendFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {google, type sheets_v4} from 'googleapis'
import {parseCsv} from './lib.ts'
import {colLetter, marketCapFormula} from './gfTicker.ts'

/** The date a finished year is locked at (MM-DD). Change here to change the rule
 *  for every future year, or pass --lock-date for one run. */
const DEFAULT_LOCK_DATE = '12-31'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const SNAPSHOT = 'public/valuations-snapshot.csv'
const DAY = 86_400_000
/** The copy used for a lock must be from within this many days of the lock date. */
const MAX_LOCK_DRIFT_DAYS = 7
/** A locked number this far from the week before is listed for a human to check. */
const JUMP = 0.35

type Cell = string | number | boolean
type Write = {row: number; col: number; value: Cell} // 0-based, AFTER the insert

// ---- options ---------------------------------------------------------------
const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3).trim() || undefined
for (const a of args) {
  if (a !== '--apply' && !/^--(year|relock|lock-date)=/.test(a)) throw new Error(`Unknown option "${a}"`)
}

function yearOption(name: string): number | undefined {
  const v = opt(name)
  if (v === undefined) return undefined
  if (!/^20\d\d$/.test(v)) throw new Error(`--${name} must be a year like 2027`)
  return Number(v)
}

/** The moment `year` is locked: 21:00 UTC on the lock date (US markets are closed). */
function lockMoment(year: number): Date {
  const md = opt('lock-date') ?? DEFAULT_LOCK_DATE
  const d = new Date(`${year}-${md}T21:00:00Z`)
  if (!/^\d\d-\d\d$/.test(md) || Number.isNaN(d.getTime()) || d.toISOString().slice(5, 10) !== md) {
    throw new Error('--lock-date must be a date like 12-31 or 10-01')
  }
  return d
}

// ---- sheet parsing -----------------------------------------------------------
const norm = (h: unknown) =>
  String(h ?? '').replace(/[^\p{L}\p{N}_ ]+/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
const text = (v: unknown) => String(v ?? '').trim()
const toNumber = (v: unknown): number | null => {
  const n = Number(text(v).replace(/[$,\s]/g, ''))
  return text(v) !== '' && Number.isFinite(n) && n > 0 ? n : null
}

function locate(rows: unknown[][]) {
  const header = rows.findIndex((r) => (r ?? []).map(norm).includes('slug'))
  if (header < 0) throw new Error('No header row with a `slug` column')
  const H = rows[header].map(norm)
  const find = (...names: string[]) => names.map((n) => H.indexOf(n)).find((i) => i >= 0) ?? -1
  return {
    header,
    H,
    slug: find('slug'),
    name: find('name'),
    source: find('data source', 'data_source'),
    ticker: find('ticker'),
    exchange: find('exchange'),
    fx: find('fx_to_usd', 'fx to usd', 'fx'),
    year: (y: number) => H.indexOf(String(y)),
  }
}

// ---- daily copies (git history) ------------------------------------------------
const git = (...a: string[]) => execFileSync('git', a, {cwd: REPO, encoding: 'utf8', maxBuffer: 64 << 20})

type Copy = {at: Date; values: Map<string, number>; live: Set<string>}
/** `later`: companies with no number by the lock date (added to the map since, or
 *  their slug changed) → the date of the first later copy that has one. */
type Lock = Copy & {provisional: boolean; later: Map<string, string>; jumps: {slug: string; before: number; at: number}[]}

/** Daily copies, oldest first. */
function listCopies(): {sha: string; at: Date}[] {
  return git('log', '--format=%H %cI', '--', SNAPSHOT)
    .trim().split('\n').filter(Boolean)
    .map((l) => ({sha: l.slice(0, 40), at: new Date(l.slice(41))}))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
}

function readCopy(c: {sha: string; at: Date}, year: number): Copy {
  const rows = parseCsv(git('show', `${c.sha}:${SNAPSHOT}`))
  const L = locate(rows)
  const yc = L.year(year)
  const values = new Map<string, number>()
  const live = new Set<string>()
  for (const r of rows.slice(L.header + 1)) {
    const slug = text(r[L.slug])
    if (!slug) continue
    const n = yc >= 0 ? toNumber(r[yc]) : null
    if (n !== null) values.set(slug, n)
    if (L.source >= 0 && norm(r[L.source]) === 'google finance') live.add(slug)
  }
  return {at: c.at, values, live}
}

/** `year`'s values at its lock date: the first daily copy after it. A company that is
 *  blank there (a Google Finance hiccup that day) takes the copies just before, else
 *  the first later one that has it. `slugs` = the companies that need a number. */
function valuesAtLock(year: number, slugs: string[]): Lock {
  const lock = lockMoment(year).getTime()
  const copies = listCopies()
  if (!copies.length) throw new Error('No daily copies in git history (is this a shallow clone?)')
  let i = copies.findIndex((c) => c.at.getTime() >= lock)
  const provisional = i < 0
  if (provisional) i = copies.length - 1 // not there yet: newest copy, for a preview only
  else if (copies[i].at.getTime() - lock > MAX_LOCK_DRIFT_DAYS * DAY) {
    throw new Error(
      `The first daily copy after the lock date is from ${copies[i].at.toISOString().slice(0, 10)}, too far from ` +
        `${new Date(lock).toISOString().slice(0, 10)}. Daily copies start ${copies[0].at.toISOString().slice(0, 10)}.`,
    )
  }
  const copy = readCopy(copies[i], year)
  let weekBefore: Copy | null = null
  const atLock = new Map(copy.values)
  for (let k = i - 1; k >= 0 && copies[i].at.getTime() - copies[k].at.getTime() <= MAX_LOCK_DRIFT_DAYS * DAY; k--) {
    const older = readCopy(copies[k], year)
    weekBefore = older
    for (const [slug, v] of older.values) if (!copy.values.has(slug)) copy.values.set(slug, v)
  }
  const jumps = slugs.flatMap((slug) => {
    const before = weekBefore?.values.get(slug)
    const at = atLock.get(slug)
    return before && at && Math.abs(at / before - 1) > JUMP ? [{slug, before, at}] : []
  })
  const later = new Map<string, string>()
  const end = Date.UTC(year + 1, 0, 1 + MAX_LOCK_DRIFT_DAYS)
  let missing = slugs.filter((s) => !copy.values.has(s))
  for (let k = i + 1; missing.length && k < copies.length && copies[k].at.getTime() < end; k++) {
    const newer = readCopy(copies[k], year)
    for (const slug of missing) {
      const v = newer.values.get(slug)
      if (v === undefined) continue
      copy.values.set(slug, v)
      if (newer.live.has(slug)) copy.live.add(slug)
      later.set(slug, copies[k].at.toISOString().slice(0, 10))
    }
    missing = missing.filter((s) => !copy.values.has(s))
  }
  return {...copy, provisional, later, jumps}
}

// ---- the sheet ---------------------------------------------------------------
type Grid = {formulas: unknown[][]; computed: unknown[][]}
type Target = {api: sheets_v4.Sheets; spreadsheetId: string; sheetId: number}

async function openSheet(): Promise<{grid: Grid; target: Target | null}> {
  const spreadsheetId = process.env.GF_SHEET_ID
  if (!spreadsheetId) {
    if (APPLY) throw new Error('Set GF_SHEET_ID (and the Google credentials) to write.')
    console.log('No GF_SHEET_ID: previewing from the newest daily copy.\n')
    const newest = listCopies().at(-1)
    if (!newest) throw new Error('No daily copies in git history')
    const rows: unknown[][] = parseCsv(git('show', `${newest.sha}:${SNAPSHOT}`))
    return {grid: {formulas: rows, computed: rows}, target: null}
  }
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON
  const auth = new google.auth.GoogleAuth({
    credentials: json ? JSON.parse(json) : undefined,
    keyFile: json ? undefined : process.env.GOOGLE_APPLICATION_CREDENTIALS,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  })
  const api = google.sheets({version: 'v4', auth})
  const meta = await api.spreadsheets.get({spreadsheetId})
  const want = process.env.GF_SHEET_TAB
  const props = (want ? meta.data.sheets?.find((s) => s.properties?.title === want) : meta.data.sheets?.[0])?.properties
  if (!props?.title || props.sheetId == null) throw new Error('Sheet tab not found')
  const read = async (valueRenderOption: string) =>
    (await api.spreadsheets.values.get({spreadsheetId, range: props.title as string, valueRenderOption})).data.values ?? []
  const [formulas, computed] = [await read('FORMULA'), await read('UNFORMATTED_VALUE')]
  return {grid: {formulas, computed}, target: {api, spreadsheetId, sheetId: props.sheetId}}
}

async function write(target: Target, writes: Write[], insertAt: number | null) {
  const {api, spreadsheetId, sheetId} = target
  const requests: sheets_v4.Schema$Request[] = []
  if (insertAt !== null) {
    requests.push({
      insertDimension: {
        range: {sheetId, dimension: 'COLUMNS', startIndex: insertAt, endIndex: insertAt + 1},
        inheritFromBefore: false, // look like the year column it sits next to
      },
    })
  }
  for (const w of writes) {
    const v = w.value
    const userEnteredValue: sheets_v4.Schema$ExtendedValue | undefined =
      typeof v === 'number' ? {numberValue: v}
      : typeof v === 'boolean' ? {boolValue: v}
      : v === '' ? undefined
      : v.startsWith('=') ? {formulaValue: v}
      : {stringValue: v}
    requests.push({
      updateCells: {
        start: {sheetId, rowIndex: w.row, columnIndex: w.col},
        rows: [{values: [userEnteredValue ? {userEnteredValue} : {}]}],
        fields: 'userEnteredValue',
      },
    })
  }
  // One batchUpdate = all or nothing.
  await api.spreadsheets.batchUpdate({spreadsheetId, requestBody: {requests}})
}

// ---- reporting -----------------------------------------------------------------
const money = (n: number | null) => (n === null ? 'blank' : n >= 1000 ? `$${(n / 1000).toFixed(3)}T` : `$${n.toFixed(2)}B`)

function reportLock(year: number, lock: Lock) {
  const date = lockMoment(year).toISOString().slice(0, 10)
  if (lock.provisional) {
    console.log(`⚠ No daily copy after ${date} yet. Using ${lock.at.toISOString()} as a stand-in: the ${year} numbers below are PROVISIONAL.`)
  } else {
    console.log(`${year} locks at ${date}, from the daily copy of ${lock.at.toISOString()}.`)
  }
  for (const [slug, day] of lock.later) console.log(`  ${slug}: no number by then, so its first later one is used (${day}).`)
  for (const j of lock.jumps) console.log(`  ⚠ CHECK ${j.slug}: ${money(j.before)} a week earlier, ${money(j.at)} at the lock date. A real move, or a Google Finance glitch?`)
}

function reportChanges(list: {name: string; from: number | null; to: number | null}[]) {
  const move = (c: {from: number | null; to: number | null}) =>
    c.from === c.to ? 0 : (c.from && c.to ? Math.abs(c.to / c.from - 1) : Infinity)
  const changed = list.filter((c) => move(c) > 0.0005).sort((a, b) => move(b) - move(a))
  console.log(`  ${changed.length} of ${list.length} differ from what the sheet shows now${changed.length ? '; largest:' : '.'}`)
  for (const c of changed.slice(0, 10)) console.log(`    ${c.name}: ${money(c.from)} → ${money(c.to)}`)
}

async function finish(target: Target | null, writes: Write[], insertAt: number | null, blockers: string[]) {
  for (const b of blockers) console.log(`\n✗ ${b}`)
  if (!APPLY) {
    console.log(`\n(preview: nothing written.${blockers.length ? ' Applying would be refused until the above is resolved.' : ' Add --apply to write.'})`)
    return
  }
  if (blockers.length) throw new Error('Not applied. Nothing was written.')
  if (!target) throw new Error('No sheet to write to.')
  await write(target, writes, insertAt)
  console.log(`\n✓ Done: ${writes.length} cells written in one step.`)
  // Tells the workflow to refresh the daily copy and post the report.
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'wrote=true\n')
}

// ---- modes ---------------------------------------------------------------------
async function relock(year: number) {
  const {grid, target} = await openSheet()
  const L = locate(grid.formulas)
  const yc = L.year(year)
  if (yc < 0) throw new Error(`The sheet has no ${year} column`)
  const body = grid.formulas.slice(L.header + 1)
  if (L.year(year + 1) < 0 || body.some((r) => text(r?.[yc]).startsWith('='))) {
    throw new Error(`${year} isn't locked yet. Run the rollover first (it takes --lock-date too).`)
  }
  const gfNow = body.filter((r) => L.source >= 0 && norm(r?.[L.source]) === 'google finance').map((r) => text(r[L.slug]))
  const lock = valuesAtLock(year, gfNow.filter(Boolean))
  reportLock(year, lock)
  const writes: Write[] = []
  const list: {name: string; from: number | null; to: number | null}[] = []
  body.forEach((r, k) => {
    const slug = text(r?.[L.slug])
    const to = lock.values.get(slug)
    // Only companies that were live Google Finance then; manual numbers stay.
    if (!slug || !lock.live.has(slug) || to === undefined) return
    if (/^(-|na)$/i.test(text(r[yc]))) return // hidden that year on purpose: stays hidden
    const from = toNumber(r[yc])
    list.push({name: text(r[L.name]) || slug, from, to})
    if (from !== to) writes.push({row: L.header + 1 + k, col: yc, value: to})
  })
  console.log(`\nRe-lock ${year}: ${list.length} Google Finance companies.`)
  reportChanges(list)
  console.log('  Any of these you corrected by hand since would be overwritten.')
  await finish(target, writes, null, lock.provisional ? ['The lock date has no daily copy yet.'] : [])
}

async function rollover(newYear: number) {
  const oldYear = newYear - 1
  const {grid, target} = await openSheet()
  const L = locate(grid.formulas)
  const oldCol = L.year(oldYear)
  if (oldCol < 0) throw new Error(`The sheet has no ${oldYear} column. Roll over one year at a time with --year=.`)
  if (L.ticker < 0 || L.fx < 0) throw new Error('The sheet needs `Ticker` and `FX_to_USD` columns')
  const existing = L.year(newYear)
  const preview = target === null // the daily copy has values only, no formulas

  type Row = {row: number; slug: string; name: string; isFormula: boolean; isLive: boolean; now: Cell; old: Cell; next: string}
  const rows: Row[] = []
  for (let i = L.header + 1; i < grid.formulas.length; i++) {
    const f = grid.formulas[i] ?? []
    const slug = text(f[L.slug])
    if (!slug) continue
    const raw = text(f[oldCol])
    const gf = L.source >= 0 && norm(f[L.source]) === 'google finance' && raw !== '-'
    rows.push({
      row: i,
      slug,
      name: text(f[L.name]) || slug,
      isFormula: preview ? gf : raw.startsWith('='),
      isLive: preview ? gf : raw.startsWith('=') && /"marketcap"/i.test(raw),
      now: (grid.computed[i]?.[oldCol] ?? '') as Cell,
      old: (f[oldCol] ?? '') as Cell,
      next: existing >= 0 ? text(f[existing]) : '',
    })
  }

  // Locked already = done. (So a second run never refills cells someone cleared.)
  if (existing >= 0 && !rows.some((r) => r.isFormula)) {
    console.log(`${newYear} is already set up and ${oldYear} is locked. Nothing to do.`)
    return
  }

  const lock = valuesAtLock(oldYear, rows.filter((r) => r.isFormula).map((r) => r.slug))
  console.log(`Rollover ${oldYear} → ${newYear}`)
  reportLock(oldYear, lock)

  // Every index below is where the cell will be once the new column is in.
  const insertAt = existing >= 0 ? null : oldCol
  const after = (c: number) => (c >= 0 && insertAt !== null && c >= insertAt ? c + 1 : c)
  const newCol = insertAt ?? existing
  const writes: Write[] = []
  if (insertAt !== null) {
    const h = grid.formulas[L.header][oldCol]
    writes.push({row: L.header, col: newCol, value: typeof h === 'number' ? newYear : String(h).replace(String(oldYear), String(newYear))})
  }

  const locked: {name: string; from: number | null; to: number | null}[] = []
  const noValue: string[] = []
  const lost: string[] = []
  const count = {live: 0, number: 0, hidden: 0, blank: 0, kept: 0}
  for (const r of rows) {
    let carried: Cell = r.old
    if (r.isFormula) {
      const to = lock.values.get(r.slug) ?? null
      const from = toNumber(r.now)
      writes.push({row: r.row, col: after(oldCol), value: to ?? ''})
      locked.push({name: r.name, from, to})
      if (to === null) (from === null ? noValue : lost).push(r.name)
      carried = to ?? ''
    }
    if (r.next !== '') {
      count.kept++ // someone already filled it in: theirs wins
      continue
    }
    if (r.isLive) {
      count.live++
      writes.push({
        row: r.row,
        col: newCol,
        value: marketCapFormula(after(L.exchange), after(L.ticker), after(L.fx), r.row + 1, after(oldCol)),
      })
    } else if (text(carried) === '') count.blank++
    else {
      if (toNumber(carried) !== null) count.number++
      else count.hidden++
      writes.push({row: r.row, col: newCol, value: carried})
    }
  }

  console.log(`\n1. Lock ${oldYear}: ${locked.length} formulas become plain numbers.`)
  reportChanges(locked)
  if (noValue.length) console.log(`  No ${oldYear} number to lock (left blank): ${noValue.join(', ')}`)
  console.log(`\n2. ${insertAt !== null ? `New ${newYear} column at ${colLetter(newCol)} (${oldYear} moves to ${colLetter(after(oldCol))})` : `Fill the existing ${newYear} column (${colLetter(newCol)})`}:`)
  console.log(`  ${count.live} live Google Finance formulas`)
  console.log(`  ${count.number} manual numbers carried over from ${oldYear}`)
  console.log(`  ${count.hidden} hidden / NA marks carried over`)
  if (count.blank) console.log(`  ${count.blank} blank (also blank in ${oldYear})`)
  if (count.kept) console.log(`  ${count.kept} already filled in, left as they are`)

  const blockers: string[] = []
  if (lock.provisional) blockers.push(`No daily copy from after the lock date yet. After it, run the "Snapshot valuations" workflow, then this.`)
  if (Date.now() < Date.UTC(newYear, 0, 1, 5)) blockers.push(`${newYear} hasn't started yet.`)
  if (lost.length) blockers.push(`No saved ${oldYear} number for: ${lost.join(', ')}. Locking would lose it. Run the "Snapshot valuations" workflow, then try again.`)
  await finish(target, writes, insertAt, blockers)
}

async function main() {
  const again = yearOption('relock')
  if (again !== undefined) return relock(again)
  // Default: the calendar year, or, in the last weeks of a year, a preview of the next one.
  const now = new Date()
  const year = yearOption('year') ?? (now.getUTCMonth() === 11 && !APPLY ? now.getUTCFullYear() + 1 : now.getUTCFullYear())
  return rollover(year)
}

main().catch((e) => {
  console.error(`✗ ${e instanceof Error ? e.message : e}`)
  process.exit(1)
})
