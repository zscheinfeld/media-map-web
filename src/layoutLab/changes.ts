// What the editor has changed since the layout was last published, grouped by
// device — the panel's "Unpublished changes". Every part of LayoutLabState is
// covered, so the list is empty exactly when the lab matches what's published.

import {
  DEVICE_MODES,
  KNOB_KEYS,
  LAB_DEVICE_LABELS,
  TYPE_KEYS,
  changedNames,
  sameValue,
  withKey,
  type DownloadSettings,
  type LabDevice,
  type LayoutKnobs,
  type LayoutLabState,
} from "./layoutLab";

export type LabChange = {
  key: string;
  label: string;
  note?: string;
  /** The state with this one thing back as published. */
  undo: (s: LayoutLabState) => LayoutLabState;
};
export type LabChangeGroup = { id: LabDevice | "all" | "download"; label: string; items: LabChange[] };

export const KNOB_LABELS: Record<keyof LayoutKnobs, string> = {
  packingDensity: "Planet size",
  collidePadding: "Planet gap",
  sizeSpacing: "Size-scaled gap",
  sectorPull: "Sector pull",
  repulsion: "Spread",
  connectionPull: "Connection pull",
  entityRadius: "Entity radius",
  gapFill: "Gap fill",
  gapMin: "Gap size",
  centerPull: "Center pull",
  labelFootprint: "Label footprint",
  labelLargePx: "Large planets",
  labelSmallPx: "Small planets",
  labelThresholdB: "Large from",
  labelStrokePx: "Black outline",
  nameThreshold: "Hide names under",
  nameSpacing: "Name breathing room",
  zoomTypeGrowth: "Growth per zoom",
  zoomTypeMax: "Largest size",
  designWidth: "Design width",
};

export const DOWNLOAD_LABELS: Record<Exclude<keyof DownloadSettings, "moves" | "placed">, string> = {
  seed: "Arrangement",
  valuationMinB: "Market caps shown from",
  largeScale: "Large names",
  smallScale: "Small names",
  outlinePx: "Black outline",
  legendGap: "Space between sectors",
  legendTop: "Count to first sector",
  legendScale: "Sector name size",
  headlineScale: "Headline size",
  headlineGap: "Headline to counts",
  mapScale: "Map size",
  imageWidth: "Image width",
  mapOffsetX: "Slide map",
  qrOffsetY: "Substack QR up / down",
  markOffsetY: "Logo + QR up / down",
  legendMedium: "Bolder legend",
  countSize: "Larger company count and sector names",
};

/** Plain settings of the whole layout, and the group each belongs to. */
const FIELDS: Array<[LabChangeGroup["id"], "seed" | "shuffleEachLoad" | "lockLayout" | "scaleType" | "minTypePx" | "fullFollowsDesktop" | "tabletMaxWidth", string]> = [
  ["tablet", "tabletMaxWidth", "Up to window width"],
  ["full", "fullFollowsDesktop", "Use the desktop layout"],
  ["all", "shuffleEachLoad", "New arrangement on every visit"],
  ["all", "seed", "Arrangement"],
  ["all", "lockLayout", "Keep the layout when the window resizes"],
  ["all", "scaleType", "Scale type with the map"],
  ["all", "minTypePx", "Smallest type"],
];

export function layoutChanges(state: LayoutLabState, published: LayoutLabState): LabChangeGroup[] {
  const groups: LabChangeGroup[] = [
    ...(["desktop", "tablet", "square", "full"] as const).map((id) => ({ id, label: LAB_DEVICE_LABELS[id], items: [] as LabChange[] })),
    { id: "all", label: "All devices", items: [] },
    { id: "download", label: "Download image", items: [] },
  ];
  const add = (id: LabChangeGroup["id"], c: LabChange) => groups.find((g) => g.id === id)!.items.push({ ...c, key: `${id}:${c.key}` });

  for (const m of DEVICE_MODES) {
    for (const n of changedNames(state.positions[m], published.positions[m]))
      add(m, { key: `p:${n}`, label: n, undo: (s) => ({ ...s, positions: { ...s.positions, [m]: withKey(s.positions[m], n, published.positions[m][n]) } }) });
    for (const n of changedNames(state.sectors[m], published.sectors[m]))
      add(m, { key: `s:${n}`, label: n, note: "sector well", undo: (s) => ({ ...s, sectors: { ...s.sectors, [m]: withKey(s.sectors[m], n, published.sectors[m][n]) } }) });
    for (const k of KNOB_KEYS)
      if (state.knobs[m][k] !== published.knobs[m][k])
        add(m, { key: `k:${k}`, label: KNOB_LABELS[k], undo: (s) => ({ ...s, knobs: { ...s.knobs, [m]: withKey(s.knobs[m], k, published.knobs[m][k]) } }) });
    if (state.seeds[m] !== published.seeds[m])
      add(m, { key: "seed", label: "Arrangement", undo: (s) => ({ ...s, seeds: withKey(s.seeds, m, published.seeds[m]) }) });
  }
  for (const k of TYPE_KEYS)
    if (state.tablet[k] !== published.tablet[k])
      add("tablet", { key: `k:${k}`, label: KNOB_LABELS[k], undo: (s) => ({ ...s, tablet: withKey(s.tablet, k, published.tablet[k]) }) });
  for (const [group, f, label] of FIELDS)
    if (!sameValue(state[f], published[f])) add(group, { key: `f:${f}`, label, undo: (s) => ({ ...s, [f]: published[f] }) });

  const dl = state.download;
  const pub = published.download;
  for (const k of Object.keys(DOWNLOAD_LABELS) as Array<keyof typeof DOWNLOAD_LABELS>)
    if (dl[k] !== pub[k])
      add("download", {
        key: k,
        label: DOWNLOAD_LABELS[k],
        // Placements belong to their arrangement, so they come back with it.
        undo: (s) => ({ ...s, download: { ...s.download, [k]: pub[k], ...(k === "seed" ? { moves: pub.moves } : {}) } }),
      });
  for (const n of changedNames(dl.placed, pub.placed))
    add("download", { key: `p:${n}`, label: n, undo: (s) => ({ ...s, download: { ...s.download, placed: withKey(s.download.placed, n, pub.placed[n]) } }) });
  // (The panel no longer edits these; they differ only if another layout was published meanwhile.)
  if (dl.seed === pub.seed)
    for (const n of changedNames(dl.moves, pub.moves))
      add("download", { key: `m:${n}`, label: n, note: "older placement", undo: (s) => ({ ...s, download: { ...s.download, moves: withKey(s.download.moves, n, pub.moves[n]) } }) });

  return groups.filter((g) => g.items.length > 0);
}
