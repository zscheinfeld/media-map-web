// Public-app read layer for Sanity. Fetches the raw docs once and resolves "the
// map at moment T" into STRUCTURE the app overlays on its existing pipeline:
// which companies/entities exist, sector centers, hues, styles, position
// overrides, connections, layout-knob settings, and per-company side-panel
// detail — all scoped to T via the SHARED `timeScope` primitives in map-core.
//
// Valuations deliberately stay on the app's sheet + historical-mock path (Phase
// 4b); Sanity supplies structure only, so the ATH/ATL stats sweep and the
// timeline mock keep working unchanged. Supabase replaces valuations in 4c.
//
// NOTE: the Sanity→map-core mapping (`toCoreStyle`, the GROQ + Raw types) mirrors
// the Studio's `sanityMapData.ts` for now; only the high-stakes *time* logic is
// shared. Extract to a shared package if these drift (see docs/PROJECT.md).

import {useEffect, useMemo, useState} from "react"
import {
  hashHue,
  mergeStyle,
  sanityDateToMoment,
  UNDATED,
  activeAt,
  windowActiveAt,
  yearWindowsActiveAt,
  type LayoutInput,
  type Moment,
  type PlanetStyle,
  type YearWindow,
} from "@media-map/map-core"
import type {Article} from "./articles"
import type {LayoutRoster} from "./layoutLab/roster"
import {sanityQuery, isSanityConfigured, loadSanitySnapshot} from "./sanityClient"

// --- Raw GROQ shapes (mirror studio/tools/mapEditor/sanityMapData.ts) -------

// Style as projected by the query below: hex strings only (NOT the full
// @sanity/color-input color objects — projecting those on the anonymous read
// returned empty results, likely a bad numeric in a color object breaking the
// query). The GROQ `STYLE_PROJ` pulls `.hex` out for each color.
type SanityPlanetStyle =
  | {
      fill?: string | null
      stripes?: (string | null)[] | null
      stripe_orientation?: "vertical" | "horizontal" | "diagonal" | null
      stroke?: string | null
      stroke_width_px?: number | null
      glow?: {color?: string | null; blur_px?: number | null; spread_px?: number | null} | null
      ombre?: {
        stops?: (string | null)[] | null
        count?: number | null
        angle?: number | null
        blend?: "oklab" | "srgb" | null
        reverse?: boolean | null
        stripe_stroke_px?: number | null
        stripe_stroke_color?: string | null
      } | null
    }
  | null
  | undefined

type Coord = {x: number; y: number}
type RawPositionOverride = {x: number; y: number; pin?: boolean; start_date?: string}
type RawCenterOverride = {x: number; y: number; start_date?: string}

export type RawVital = {_key: string; name: string; statistic?: string; start_date?: string; end_date?: string}

type RawSector = {
  _id?: string
  name: string
  desktop_center?: Coord
  mobile_center?: Coord
  desktop_center_overrides?: RawCenterOverride[]
  mobile_center_overrides?: RawCenterOverride[]
  default_style?: SanityPlanetStyle
}
export type ValuationType = "market_cap" | "fundraising_valuation" | "yearly_revenue"
type RawCompany = {
  /** Permanent, unlike the name: the layout lab follows a rename by it. */
  _id?: string
  name: string
  slug?: string
  /** Exchange ticker — lets search find a company by symbol (e.g. TGNA). */
  ticker?: string
  description?: string
  sector?: RawSector | null
  planet_style?: SanityPlanetStyle
  position_overrides?: RawPositionOverride[]
  mobile_position_overrides?: RawPositionOverride[]
  appearance_windows?: YearWindow[]
  vitals?: RawVital[]
  valuation_type?: ValuationType
  data_source?: string
}
type RawEntity = {
  _id?: string
  name: string
  slug?: string
  sector?: RawSector | null
  position_overrides?: RawPositionOverride[]
  mobile_position_overrides?: RawPositionOverride[]
  appearance_windows?: YearWindow[]
}
type RawConnection = {style: "solid" | "dotted"; description?: string; start_year?: number; end_year?: number; from?: string | null; to?: string | null}
type RawSettingsOverride = {
  start_date?: string
  packing_density?: number
  collide_padding?: number
  label_size_px?: number
  connection_pull?: number
  entity_radius?: number
  size_spacing?: number
  sector_pull?: number
  repulsion?: number
}
type RawMapDocs = {
  sectors: RawSector[]
  companies: RawCompany[]
  connections: RawConnection[]
  entities: RawEntity[]
  settings: {
    overrides?: RawSettingsOverride[]
    square_overrides?: RawSettingsOverride[]
    background?: {top?: string | null; middle?: string | null; bottom?: string | null} | null
    panel_background?: string | null
    /** Layout-lab settings as a JSON string (pasted from the lab's Copy layout settings button). */
    layout_lab?: string | null
  } | null
  /** Evan's newsletter posts, newest first. */
  articles: Article[]
}

// --- Sanity → map-core conversions -----------------------------------------

function toCoreStyle(s: SanityPlanetStyle): PlanetStyle | null {
  if (!s) return null
  const out: PlanetStyle = {}
  if (s.fill) out.fill = s.fill
  const stripes = (s.stripes ?? []).filter((h): h is string => !!h)
  if (stripes.length) out.stripes = stripes
  if (s.stripe_orientation) out.stripeOrientation = s.stripe_orientation
  const ombreStops = (s.ombre?.stops ?? []).filter((h): h is string => !!h)
  if (s.ombre && ombreStops.length) {
    out.ombre = {
      stops: ombreStops,
      count: s.ombre.count ?? ombreStops.length,
      angle: s.ombre.angle ?? 90,
      blend: s.ombre.blend ?? "oklab",
      reverse: !!s.ombre.reverse,
      stripeStrokePx: s.ombre.stripe_stroke_px ?? 0,
      stripeStrokeColor: s.ombre.stripe_stroke_color ?? undefined,
    }
  }
  if (s.stroke) out.stroke = s.stroke
  if (typeof s.stroke_width_px === "number") out.strokeWidthPx = s.stroke_width_px
  if (s.glow?.color) {
    out.glow = {color: s.glow.color, blurPx: s.glow.blur_px ?? undefined, spreadPx: s.glow.spread_px ?? undefined}
  }
  return Object.keys(out).length ? out : null
}

const overrideMoment = (o: {start_date?: string}): Moment => sanityDateToMoment(o.start_date) ?? UNDATED
/** The year an override is dated (undefined for an undated one). */
const overrideYear = (o: {start_date?: string}): number | undefined => {
  const m = overrideMoment(o)
  return m ? Number(m.slice(0, 4)) : undefined
}

/** Sector center at moment T: latest dated override ≤ T, else the baseline. */
function sectorCenterAt(sector: RawSector | null | undefined, at: Moment): Coord | undefined {
  if (!sector) return undefined
  const active = activeAt(sector.desktop_center_overrides ?? [], at, overrideMoment)
  if (active) return {x: active.x, y: active.y}
  return sector.desktop_center
}

/** Square (mobile) sector center at T — same forward-propagation as desktop,
 *  over `mobile_center_overrides[]` with `mobile_center` as the baseline. */
function mobileSectorCenterAt(sector: RawSector | null | undefined, at: Moment): Coord | undefined {
  if (!sector) return undefined
  const active = activeAt(sector.mobile_center_overrides ?? [], at, overrideMoment)
  if (active) return {x: active.x, y: active.y}
  return sector.mobile_center
}

// --- Resolved output (structure only — valuations stay on the sheet) -------

export type ResolvedConnection = {from: string; to: string; style: "solid" | "dotted"; description: string}
export type ResolvedKnobs = {
  packingDensity?: number
  collidePadding?: number
  labelSizePx?: number
  connectionPull?: number
  entityRadius?: number
  sizeSpacing?: number
  sectorPull?: number
  repulsion?: number
}
export type CompanyDetail = {
  description?: string
  vitals: {name: string; statistic?: string}[]
  /** Which metric this company's primary number represents (drives the label). */
  valuationType: ValuationType
  /** Data-source name (e.g. "Market Data API"), shown in the panel. */
  dataSource?: string
  /** Year ranges this company appears on maps. Empty = always. Kept on every
   *  company (not filtered out) so the aggregate can window bars per-year while
   *  the map filters visibility at the viewed year. */
  appearanceWindows: YearWindow[]
}

export type ResolvedSanityMap = {
  /** The company set authored in Sanity (name + sector + slug) — drives the base list. */
  companies: {name: string; sector: string; slug?: string}[]
  /** Visible entities at T, as map-core inputs (text-only nodes, valuation 0). */
  entities: LayoutInput[]
  /** Sector gravity-well center at T (override-aware). */
  centerBySector: Record<string, Coord>
  /** Sector hue (hashed from name, matching the editor). */
  hueBySector: Record<string, number>
  /** Per-company resolved style (sector default merged with company override). */
  styleByName: Record<string, PlanetStyle | null>
  /** Active position override per company/entity at T (wins over sector center). */
  positions: Record<string, {x: number; y: number; pin?: boolean}>
  /** Active SQUARE (mobile) position override per company/entity at T. */
  mobilePositions: Record<string, {x: number; y: number; pin?: boolean}>
  /** Sector center in the square (mobile) layout, if authored (mobile_center). */
  mobileCenterBySector: Record<string, Coord>
  /**
   * The year each active override above is dated (absent = an undated baseline).
   * Lets a layer on top (the layout lab) tell whether its own, earlier-dated
   * edit has been superseded by a later one made here.
   */
  since: {
    positions: Record<string, number>
    mobilePositions: Record<string, number>
    centers: Record<string, number>
    mobileCenters: Record<string, number>
  }
  /** Connections whose [start,end] window covers T. */
  connections: ResolvedConnection[]
  /** Layout-knob values active at T (forward-propagated), or null. */
  settings: ResolvedKnobs | null
  /** Knobs for the SQUARE (mobile) canvas, tuned separately. Null until authored,
   *  in which case the square map keeps its built-in mobile defaults. */
  squareSettings: ResolvedKnobs | null
  /** Each sector's own default style (sidebar swatches, list dots, legend). */
  styleBySector: Record<string, PlanetStyle | null>
  /** Map Settings → background gradient stops (top, middle, bottom); null = built-in. */
  background: [string, string, string] | null
  /** Map Settings → solid side-panel colour; null = built-in translucent navy. */
  panelBg: string | null
  /** Side-panel content per company (vitals filtered to T). */
  detailByName: Record<string, CompanyDetail>
  /** name → ticker, for search-by-symbol. */
  tickerByName: Record<string, string>
}

/** Resolve raw Sanity docs into map structure at moment T. */
export function resolveSanityMapAt(raw: RawMapDocs, at: Moment): ResolvedSanityMap {
  const companies: ResolvedSanityMap["companies"] = []
  const entities: LayoutInput[] = []
  const centerBySector: Record<string, Coord> = {}
  const hueBySector: Record<string, number> = {}
  const styleByName: Record<string, PlanetStyle | null> = {}
  const styleBySector: Record<string, PlanetStyle | null> = {}
  const positions: ResolvedSanityMap["positions"] = {}
  const mobilePositions: ResolvedSanityMap["mobilePositions"] = {}
  const mobileCenterBySector: ResolvedSanityMap["mobileCenterBySector"] = {}
  const since: ResolvedSanityMap["since"] = {positions: {}, mobilePositions: {}, centers: {}, mobileCenters: {}}
  const noteYear = (into: Record<string, number>, name: string, o: {start_date?: string}) => {
    const y = overrideYear(o)
    if (y !== undefined) into[name] = y
  }
  const detailByName: Record<string, CompanyDetail> = {}
  const tickerByName: Record<string, string> = {}

  const noteSector = (sector: RawSector | null | undefined, name: string) => {
    if (!hueBySector[name]) hueBySector[name] = hashHue(name)
    if (!(name in styleBySector)) styleBySector[name] = toCoreStyle(sector?.default_style)
    const center = sectorCenterAt(sector, at)
    if (center && !centerBySector[name]) {
      centerBySector[name] = center
      const o = activeAt(sector?.desktop_center_overrides ?? [], at, overrideMoment)
      if (o) noteYear(since.centers, name, o)
    }
    const mobileCenter = mobileSectorCenterAt(sector, at)
    if (mobileCenter && !mobileCenterBySector[name]) {
      mobileCenterBySector[name] = mobileCenter
      const o = activeAt(sector?.mobile_center_overrides ?? [], at, overrideMoment)
      if (o) noteYear(since.mobileCenters, name, o)
    }
  }

  for (const s of raw.sectors) {
    if (s?.name) noteSector(s, s.name)
  }

  for (const c of raw.companies) {
    if (!c.name) continue
    // NOTE: companies are NOT dropped by appearance window here — every company
    // stays in the resolved set so the aggregate can window bars per-year. The
    // MAP applies the window filter at the viewed year (see MediaMap), using the
    // appearanceWindows carried on each company's detail below.
    const sectorName = c.sector?.name ?? "Uncategorized"
    noteSector(c.sector, sectorName)
    companies.push({name: c.name, sector: sectorName, slug: c.slug})
    if (c.ticker) tickerByName[c.name] = c.ticker
    styleByName[c.name] = mergeStyle(toCoreStyle(c.sector?.default_style), toCoreStyle(c.planet_style))
    const activePos = activeAt(c.position_overrides ?? [], at, overrideMoment)
    if (activePos) {
      positions[c.name] = {x: activePos.x, y: activePos.y, pin: activePos.pin}
      noteYear(since.positions, c.name, activePos)
    }
    const activeMobilePos = activeAt(c.mobile_position_overrides ?? [], at, overrideMoment)
    if (activeMobilePos) {
      mobilePositions[c.name] = {x: activeMobilePos.x, y: activeMobilePos.y, pin: activeMobilePos.pin}
      noteYear(since.mobilePositions, c.name, activeMobilePos)
    }
    detailByName[c.name] = {
      description: c.description,
      vitals: (c.vitals ?? [])
        .filter((v) => windowActiveAt(v.start_date, v.end_date, at))
        .map((v) => ({name: v.name, statistic: v.statistic})),
      valuationType: c.valuation_type ?? "market_cap",
      dataSource: c.data_source,
      appearanceWindows: c.appearance_windows ?? [],
    }
  }

  for (const e of raw.entities) {
    if (!e.name) continue
    if (!yearWindowsActiveAt(e.appearance_windows ?? [], at)) continue
    const sectorName = e.sector?.name ?? "Uncategorized"
    noteSector(e.sector, sectorName)
    entities.push({
      name: e.name,
      sector: sectorName,
      valuation_b: 0,
      isEntity: true,
      center: centerBySector[sectorName] ?? {x: 0, y: 0},
      hue: hueBySector[sectorName] ?? hashHue(sectorName),
      style: null,
    })
    const activePos = activeAt(e.position_overrides ?? [], at, overrideMoment)
    if (activePos) {
      positions[e.name] = {x: activePos.x, y: activePos.y, pin: activePos.pin}
      noteYear(since.positions, e.name, activePos)
    }
    const activeMobilePos = activeAt(e.mobile_position_overrides ?? [], at, overrideMoment)
    if (activeMobilePos) {
      mobilePositions[e.name] = {x: activeMobilePos.x, y: activeMobilePos.y, pin: activeMobilePos.pin}
      noteYear(since.mobilePositions, e.name, activeMobilePos)
    }
  }

  const connections: ResolvedConnection[] = raw.connections
    .filter((c): c is RawConnection & {from: string; to: string} => !!c.from && !!c.to)
    .filter((c) => yearWindowsActiveAt([{start_year: c.start_year, end_year: c.end_year}], at))
    .map((c) => ({from: c.from, to: c.to, style: c.style, description: c.description ?? ""}))

  const toKnobs = (o: RawSettingsOverride | null): ResolvedKnobs | null =>
    o
      ? {
          packingDensity: o.packing_density,
          collidePadding: o.collide_padding,
          labelSizePx: o.label_size_px,
          connectionPull: o.connection_pull,
          entityRadius: o.entity_radius,
          sizeSpacing: o.size_spacing,
          sectorPull: o.sector_pull,
          repulsion: o.repulsion,
        }
      : null
  const settings = toKnobs(activeAt(raw.settings?.overrides ?? [], at, overrideMoment))
  // Square knobs forward-propagate independently of desktop's.
  const squareSettings = toKnobs(activeAt(raw.settings?.square_overrides ?? [], at, overrideMoment))

  // Site-wide colours from Map Settings (null = use the built-in defaults).
  const bgRaw = raw.settings?.background
  const background: [string, string, string] | null =
    bgRaw?.top && bgRaw.middle && bgRaw.bottom ? [bgRaw.top, bgRaw.middle, bgRaw.bottom] : null
  const panelBg = raw.settings?.panel_background ?? null

  return {companies, entities, centerBySector, hueBySector, styleByName, positions, mobilePositions, mobileCenterBySector, since, connections, settings, squareSettings, detailByName, tickerByName, styleBySector, background, panelBg}
}

// --- GROQ + fetch hook -----------------------------------------------------

// Pull only the hex strings out of the color objects (projecting the full
// @sanity/color-input objects on the anonymous read returns empty results).
import {SECTORS_Q, COMPANIES_Q, CONNECTIONS_Q, ENTITIES_Q, SETTINGS_Q, ARTICLES_Q, MAP_DOCS_Q} from "./sanityQueries.js"

/**
 * The live map docs, in one request (Sanity's monthly allowance counts
 * requests). An early version of a combined query came back with an empty
 * companies array although the companies existed; the cause was never pinned
 * down, so if that happens again the separate queries are used instead.
 * A request that fails outright is not retried that way: over quota, more
 * would fail too, and the build-time snapshot covers it.
 */
async function fetchMapDocs(): Promise<RawMapDocs> {
  const all = await sanityQuery<Partial<RawMapDocs> | null>(MAP_DOCS_Q)
  if (all?.companies?.length) {
    return {
      sectors: all.sectors ?? [],
      companies: all.companies,
      connections: all.connections ?? [],
      entities: all.entities ?? [],
      settings: all.settings ?? null,
      articles: all.articles ?? [],
    }
  }
  console.warn("[media-map] combined Sanity request returned no companies; using separate requests")
  const [sectors, companies, connections, entities, settings, articles] = await Promise.all([
    sanityQuery<RawSector[]>(SECTORS_Q),
    sanityQuery<RawCompany[]>(COMPANIES_Q),
    sanityQuery<RawConnection[]>(CONNECTIONS_Q),
    sanityQuery<RawEntity[]>(ENTITIES_Q),
    sanityQuery<RawMapDocs["settings"]>(SETTINGS_Q),
    sanityQuery<Article[]>(ARTICLES_Q),
  ])
  return {sectors: sectors ?? [], companies: companies ?? [], connections: connections ?? [], entities: entities ?? [], settings, articles: articles ?? []}
}

/** Who is in Sanity, by permanent id (layoutLab/roster.ts). */
export function layoutRosterOf(docs: RawMapDocs): LayoutRoster {
  const entries = (list: {_id?: string; name: string; slug?: string}[]) =>
    list.filter((d) => d._id && d.name).map((d) => ({id: (d._id as string).replace(/^drafts\./, ""), name: d.name, slug: d.slug}))
  return {planets: entries([...docs.companies, ...docs.entities]), sectors: entries(docs.sectors)}
}

/** How often an open editor looks for newly published content (ms). */
const FOLLOW_MS = 60_000

/**
 * Fetch the raw Sanity map docs once. Returns null docs (not an error) when
 * Sanity isn't configured, so callers fall back to the sheet.
 *
 * `follow` (the layout lab) reads them again when the window gets focus and once
 * a minute while it is visible, so the editor keeps matching what is published.
 * An unchanged answer keeps the same object, so nothing re-renders.
 */
export function useSanityMapDocs(follow = false): {docs: RawMapDocs | null; loading: boolean; error: string | null} {
  const [docs, setDocs] = useState<RawMapDocs | null>(null)
  const [loading, setLoading] = useState(isSanityConfigured())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isSanityConfigured()) return
    let cancelled = false
    let haveLive = false

    // The build-time snapshot first (same-origin, cached): the map paints at once
    // and without any cross-origin request — which also means a crawler that
    // renders the page sees the real map. The live read below then takes over.
    loadSanitySnapshot().then((snap) => {
      if (cancelled || haveLive || !snap || !Array.isArray(snap.companies)) return
      setDocs({
        sectors: (snap.sectors ?? []) as RawSector[],
        companies: snap.companies as RawCompany[],
        connections: (snap.connections ?? []) as RawConnection[],
        entities: (snap.entities ?? []) as RawEntity[],
        settings: (snap.settings ?? null) as RawMapDocs["settings"],
        articles: (snap.articles ?? []) as Article[],
      })
      setLoading(false)
    })

    fetchMapDocs()
      .then((live) => {
        if (cancelled) return
        haveLive = true
        setDocs(live)
      })
      .catch((e) => {
        // With a snapshot painted, a failed live read is a warning, not an error.
        if (cancelled) return
        const msg = e instanceof Error ? e.message : String(e)
        loadSanitySnapshot().then((snap) => {
          if (cancelled) return
          if (snap) console.warn(`[media-map] Sanity live read failed (${msg}); showing the build-time snapshot`)
          else setError(msg)
        })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!follow || !isSanityConfigured()) return
    let cancelled = false
    let last = Date.now()
    const look = (minGap: number) => {
      if (document.visibilityState !== "visible" || Date.now() - last < minGap) return
      last = Date.now()
      fetchMapDocs()
        .then((live) => {
          if (!cancelled) setDocs((now) => (JSON.stringify(now) === JSON.stringify(live) ? now : live))
        })
        .catch(() => {}) // the next look tries again
    }
    const onFocus = () => look(2000)
    window.addEventListener("focus", onFocus)
    document.addEventListener("visibilitychange", onFocus)
    const id = window.setInterval(() => look(FOLLOW_MS / 2), FOLLOW_MS)
    return () => {
      cancelled = true
      window.removeEventListener("focus", onFocus)
      document.removeEventListener("visibilitychange", onFocus)
      window.clearInterval(id)
    }
  }, [follow])

  return {docs, loading, error}
}

/** A stable resolver memoized on docs + moment. */
export function useResolvedSanityMap(docs: RawMapDocs | null, at: Moment): ResolvedSanityMap | null {
  return useMemo(() => (docs ? resolveSanityMapAt(docs, at) : null), [docs, at])
}
