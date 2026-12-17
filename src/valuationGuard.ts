// Google Finance sometimes answers with an absurd market cap (Apple at $28B
// instead of $4.7T, Nov and Dec 2026). The site (loadValuations.ts) and the daily
// snapshot job (jobs/snapshot-valuations.ts) both check the Large Cap companies,
// where it shows most, against the last saved number.

const GUARDED_SECTOR = "large cap"
/** No Large Cap company really moved this much between two daily snapshots. */
const MAX_CHANGE = 2

/** Only numbers that come from Google Finance: a hand-entered one is meant. */
export function isGuarded(sector: string, dataSource: string): boolean {
  return sector.trim().toLowerCase() === GUARDED_SECTOR && dataSource.trim().toLowerCase() === "google finance"
}

/**
 * True when `value` is too far from the last `saved` one to be believed. If it
 * is nearer to last year's number than the saved one is, the saved one was the
 * mistake (Alibaba, Sept 2026), so the new number is let through.
 */
export function isImplausible(value: number, saved: number, lastYear: number | undefined): boolean {
  const apart = (a: number, b: number) => Math.abs(Math.log(a / b))
  if (apart(value, saved) <= Math.log(MAX_CHANGE)) return false
  return !(lastYear && apart(value, lastYear) < apart(saved, lastYear))
}
