// Keeps layout-lab placements on their company through a rename.
//
// The lab keys placements by NAME (the map's nodes are found by name), so a
// company renamed in Studio used to lose its place. A layout therefore also
// records each name's permanent Sanity id (`ids`); when a layout is loaded, every
// entry is put under the name its id has now. Layouts saved before ids existed
// still work: they match by name, else by slug (a slug keeps the first name).

import type { DeviceMode, LayoutLabState } from "./layoutLab";

export type RosterEntry = { id: string; name: string; slug?: string };
export type LayoutRoster = { planets: RosterEntry[]; sectors: RosterEntry[] };
/** name → Sanity id, for every name a layout uses. */
export type LayoutIds = { planets: Record<string, string>; sectors: Record<string, string> };

const slugOf = (name: string) =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function matcher(entries: RosterEntry[], recorded: Record<string, string>) {
  const nameById = new Map(entries.map((e) => [e.id, e.name]));
  const idBySlug = new Map(entries.filter((e) => e.slug).map((e) => [e.slug as string, e.id]));
  const idByName = new Map<string, string>();
  for (const e of entries) if (!idByName.has(e.name)) idByName.set(e.name, e.id);
  const ids: Record<string, string> = {};
  const rename = (name: string): string => {
    const known = recorded[name];
    const id = known && nameById.has(known) ? known : (idByName.get(name) ?? idBySlug.get(slugOf(name)));
    const now = id ? (nameById.get(id) as string) : name;
    // Not in Sanity right now: keep what was recorded, in case it comes back.
    if (id ?? known) ids[now] = id ?? known;
    return now;
  };
  /** The same entries under today's names. One already under today's name wins. */
  const apply = <T,>(map: Record<string, T>): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const [name, v] of Object.entries(map)) {
      const now = rename(name);
      if (now === name || !(now in out || (now in map && rename(now) === now))) out[now] = v;
    }
    return out;
  };
  return { apply, ids };
}

export function withRoster(s: LayoutLabState, roster: LayoutRoster | null): LayoutLabState {
  if (!roster || !roster.planets.length) return s;
  const planets = matcher(roster.planets, s.ids.planets);
  const sectors = matcher(roster.sectors, s.ids.sectors);
  const each = <T,>(m: Record<DeviceMode, Record<string, T>>, f: (x: Record<string, T>) => Record<string, T>) =>
    ({ desktop: f(m.desktop), square: f(m.square), full: f(m.full) });
  return {
    ...s,
    positions: each(s.positions, planets.apply),
    sectors: each(s.sectors, sectors.apply),
    download: { ...s.download, moves: planets.apply(s.download.moves), placed: planets.apply(s.download.placed) },
    ids: { planets: planets.ids, sectors: sectors.ids },
  };
}
