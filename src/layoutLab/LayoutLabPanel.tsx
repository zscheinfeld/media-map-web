// The layout-lab editing panel (?layout=1). Device + year + reload up top, then
// three tabs — Arrange, Download, Advanced settings (physics + type) — and, at the bottom,
// Copy layout settings: the whole state (JSON), to publish in Studio (or bake into preset.ts). Undo has one
// meaning everywhere: back to the published layout. Green = not published yet.
// Shift+L hides/shows it.

import { useId, useState } from "react";
import {
  DEVICE_LABELS,
  LAB_DEVICES,
  LAB_DEVICE_LABELS,
  TABLET_MIN_WIDTH,
  seedFor,
  type DeviceMode,
  type LabTab,
  type LayoutKnobs,
  type LayoutLab,
  changedNames,
  withKey,
} from "./layoutLab";
import { DOWNLOAD_LABELS, KNOB_LABELS, layoutChanges, type LabChange, type LabChangeGroup } from "./changes";
import { EXPORT_MIN_IMAGE_W } from "../exportMap";
import { EXPORT_MAP_SCALE_FILL, EXPORT_MAP_SCALE_PANEL, EXPORT_W } from "../exportScene";

const FONT = '"franklin-gothic", "Libre Franklin", "Helvetica Neue", Arial, sans-serif';
export const LAYOUT_PANEL_W = 340;
const ACCENT = "#a7f3d0";
const ACCENT_INK = "#06281c";
const YELLOW = "#fbbf24";

const field: React.CSSProperties = {
  background: "#0e1116",
  color: "#e6e9ef",
  border: "1px solid #2a313b",
  borderRadius: 6,
  padding: "4px 6px",
  font: "inherit",
  fontSize: 12,
};
const btn: React.CSSProperties = {
  background: "#1d2229",
  color: "#e6e9ef",
  border: "1px solid #2a313b",
  borderRadius: 7,
  padding: "5px 10px",
  font: "inherit",
  fontSize: 12,
  cursor: "pointer",
};
const primary: React.CSSProperties = { ...btn, background: ACCENT, color: ACCENT_INK, border: `1px solid ${ACCENT}`, fontWeight: 600 };
const plain: React.CSSProperties = { ...btn, fontWeight: 400 };
const fs: React.CSSProperties = { border: "1px solid #2a313b", borderRadius: 10, margin: "0 0 12px", padding: "10px 12px 4px", background: "#1d2229" };
const lg: React.CSSProperties = { fontSize: 10, letterSpacing: 1.2, textTransform: "uppercase", color: "#8f98a6", padding: "0 6px", fontWeight: 600 };
const group: React.CSSProperties = { fontSize: 14, fontWeight: 600, margin: "18px 0 10px" };
const hint: React.CSSProperties = { fontSize: 11, color: "#8f98a6", lineHeight: 1.35, margin: "0 0 8px" };

type KnobDef = { key: keyof LayoutKnobs; min: number; max: number; step: number; digits?: number; prefix?: string; suffix?: string; hint?: string };

const SANITY_KNOBS: KnobDef[] = [
  { key: "packingDensity", min: 0.05, max: 1.2, step: 0.01, digits: 2, hint: "How much of the map planets cover" },
  { key: "collidePadding", min: 0, max: 160, step: 1, hint: "Least space between planets" },
  { key: "sizeSpacing", min: 0, max: 0.6, step: 0.01, digits: 2, hint: "Extra space around big planets" },
  { key: "sectorPull", min: 0, max: 0.3, step: 0.005, digits: 3, hint: "How tightly sectors cluster" },
  { key: "repulsion", min: 0, max: 400, step: 1, hint: "How hard planets push apart" },
  { key: "connectionPull", min: 0, max: 1.5, step: 0.01, digits: 2 },
  { key: "entityRadius", min: 0, max: 300, step: 2, hint: "Space around text-only names" },
];
const PACK_KNOBS: KnobDef[] = [
  { key: "gapFill", min: 0, max: 1, step: 0.01, digits: 2, hint: "Pulls small planets into empty spots" },
  { key: "gapMin", min: 0, max: 400, step: 5, hint: "How empty a spot must be to fill" },
  { key: "centerPull", min: 0, max: 0.2, step: 0.002, digits: 3, hint: "Draws everything to the middle" },
  { key: "labelFootprint", min: 0, max: 1.5, step: 0.01, digits: 2, hint: "Room kept for names. Lower packs tighter" },
];
const NAME_KNOBS: KnobDef[] = [
  { key: "nameThreshold", min: 0, max: 60, step: 1, suffix: "px", hint: "Smaller planets show a name only on hover" },
  { key: "nameSpacing", min: 0, max: 60, step: 1, suffix: "px", hint: "Space kept between names. 0 = off" },
];
const ZOOM_KNOBS: KnobDef[] = [
  { key: "zoomTypeGrowth", min: 0, max: 1, step: 0.01, digits: 2, hint: "Growth per zoom step past 2×" },
  { key: "zoomTypeMax", min: 1, max: 5, step: 0.1, digits: 1, suffix: "×", hint: "The most names can grow" },
];
const TYPE_KNOBS: KnobDef[] = [
  { key: "labelLargePx", min: 6, max: 28, step: 0.5, digits: 1, suffix: "px" },
  { key: "labelSmallPx", min: 4, max: 20, step: 0.5, digits: 1, suffix: "px" },
  { key: "labelThresholdB", min: 0, max: 1000, step: 5, prefix: "$", suffix: "B", hint: "Worth at least this = large type" },
  { key: "labelStrokePx", min: 0, max: 4, step: 0.1, digits: 1, suffix: "px" },
];

function KnobRow({
  def, value, published, changed, onChange, onReset,
}: { def: KnobDef; value: number; published: number; changed: boolean; onChange: (v: number) => void; onReset: () => void }) {
  const fmt = (v: number) => `${def.prefix ?? ""}${v.toFixed(def.digits ?? 0)}${def.suffix ?? ""}`;
  return (
    <div style={{ marginBottom: 8 }} title={def.hint}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ flex: 1, color: changed ? "#e6e9ef" : "#8f98a6", fontSize: 12 }}>{KNOB_LABELS[def.key]}</span>
        <input
          type="range"
          min={def.min}
          max={Math.max(def.max, value)}
          step={def.step}
          value={value}
          onChange={(e) => onChange(+e.target.value)}
          style={{ flex: "0 0 128px", accentColor: ACCENT }}
        />
        <button
          onClick={onReset}
          disabled={!changed}
          title={changed ? `Return to Published Value (${fmt(published)})` : "As published"}
          style={{
            width: 58, textAlign: "right", fontSize: 12, fontVariantNumeric: "tabular-nums",
            background: "none", border: "none", padding: 0, font: "inherit",
            color: changed ? ACCENT : "#8f98a6", cursor: changed ? "pointer" : "default",
          }}
        >
          {fmt(value)}
        </button>
      </div>
    </div>
  );
}

/** A settings card that folds: its whole header row opens and closes it. */
function Fold({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const id = useId();
  return (
    <div style={{ ...fs, padding: 0 }}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        style={{
          ...lg, width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between",
          background: "none", border: "none", padding: "11px 12px", cursor: "pointer", fontFamily: "inherit",
        }}
      >
        {title}
        <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 200ms ease" }}>
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div id={id} className="mm-expand" data-open={open}>
        <div><div style={{ padding: "2px 12px 4px" }}>{children}</div></div>
      </div>
    </div>
  );
}

/** Everything not published yet for the map (on every device, whichever is on
 *  screen) or for the image, each with a way back. Nothing changed = no card. */
function Changes({ groups, here, onUndo, onDiscard, discardLabel = "Discard all changes" }: { groups: LabChangeGroup[]; here: LabChangeGroup["id"]; onUndo: (c: LabChange) => void; onDiscard: () => void; discardLabel?: string }) {
  if (groups.length === 0) return null;
  // One group needs no heading, unless it isn't the device on screen.
  const headings = groups.length > 1 || groups[0].id !== here;
  return (
    <fieldset style={fs}>
      <legend style={lg}>Unpublished changes</legend>
      {groups.map((g) => (
        <div key={g.id} style={{ marginBottom: 8 }}>
          {headings && <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{g.label}</div>}
          {g.items.map((it) => (
            <div key={it.key} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span style={{ flex: 1, fontSize: 12, color: headings ? "#b6bdc8" : undefined }}>
                {it.label}
                {it.note && <span style={{ color: "#8f98a6" }}> · {it.note}</span>}
              </span>
              <button onClick={() => onUndo(it)} aria-label={`Return to Published Value: ${it.label}, ${g.label}`} style={{ ...btn, padding: "2px 8px", fontSize: 11, whiteSpace: "nowrap" }}>
                Return to Published Value
              </button>
            </div>
          ))}
        </div>
      ))}
      <button onClick={onDiscard} style={{ ...btn, width: "100%", margin: "2px 0 8px" }}>{discardLabel}</button>
    </fieldset>
  );
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, fontSize: 12, cursor: "pointer" }}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} style={{ accentColor: ACCENT }} />
      <span>{children}</span>
    </label>
  );
}

/** A typed coordinate: commits on Enter / blur, ↑↓ nudge by 1 (Shift = 10). */
function CoordField({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null); // null = not being edited
  const shown = text ?? String(Math.round(value));
  const commit = (raw: string) => {
    const v = Number(raw);
    setText(null);
    if (raw.trim() !== "" && Number.isFinite(v) && Math.round(v) !== Math.round(value)) onCommit(Math.round(v));
  };
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
      <span style={{ color: "#8f98a6", fontSize: 12 }}>{label}</span>
      <input
        value={shown}
        inputMode="numeric"
        spellCheck={false}
        onFocus={(e) => { setText(String(Math.round(value))); e.target.select(); }}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          else if (e.key === "Escape") { setText(null); (e.target as HTMLInputElement).blur(); }
          else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const base = Number(shown);
            const next = (Number.isFinite(base) ? Math.round(base) : Math.round(value)) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1);
            setText(String(next));
            onCommit(next);
          }
        }}
        style={{ ...field, width: "100%", minWidth: 0, fontFamily: "ui-monospace, Menlo, monospace", fontVariantNumeric: "tabular-nums" }}
      />
    </label>
  );
}

export type LabSelection = {
  name: string;
  x: number;
  y: number;
  /** How the map places it now. "soft" only
   *  comes from Sanity (attracted at the sector-pull strength). */
  kind: "pin" | "soft" | "free" | "sector";
};

export function LayoutLabPanel({
  lab, mode, live, knobs, typeBase, years, year, onYear, onRefresh, mapWidth, stats, selection, onSelectionKind, onSelectionMove, onDownloadPreview, downloadBasePx, downloadSelected,
}: {
  lab: LayoutLab;
  /** The device mode the map is in now (follows the Device switch). */
  mode: DeviceMode;
  /** Live (pre-override) knob values for this mode + year. */
  live: LayoutKnobs;
  /** Resolved values the sliders show. */
  knobs: LayoutKnobs;
  /** For a type-only device (Tablet, or Phone 16:9 following desktop): the type
   *  values it has before its own overrides. */
  typeBase: LayoutKnobs;
  years: number[];
  year: number;
  onYear: (year: number) => void;
  onRefresh: () => void;
  /** Current map width in px, for the design-width readout. */
  mapWidth: number;
  stats: { planets: number; pinned: number; soft: number; };
  selection: LabSelection | null;
  onSelectionKind: (kind: "pin" | "free") => void;
  /** Typed coordinates for the selected planet (slide units). */
  onSelectionMove: (x: number, y: number) => void;
  /** Download tab: build the image as set up here and save it. */
  onDownloadPreview: () => Promise<void>;
  /** Download tab: the map's desktop name sizes (px) that the image's scales multiply. */
  downloadBasePx: { large: number; small: number };
  /** Download tab: the planet last clicked / dragged on the map, where the image has it. */
  downloadSelected: { name: string; x: number; y: number } | null;
}) {
  const tab = lab.tab;
  const [downloading, setDownloading] = useState(false);
  // The download is always the desktop map of the latest year, so its tab shows
  // exactly that; while it is open the map previews the download's arrangement.
  const setTab = (t: LabTab) => {
    lab.setTab(t);
    // Tablet has settings (type) but no arrangement of its own.
    if (t === "arrange" && lab.device === "tablet") lab.setDevice("desktop");
    if (t === "download") {
      if (lab.device !== "desktop") lab.setDevice("desktop");
      const latest = Math.max(...years);
      if (year !== latest) onYear(latest);
    }
  };
  // Download's folding cards: closed until clicked, remembered across tabs.
  const [typeOpen, setTypeOpen] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const { state, setState, published } = lab;

  if (!lab.open) {
    return (
      <button
        onClick={() => lab.setOpen(true)}
        title="Show layout lab (Shift+L)"
        style={{ ...btn, position: "fixed", right: 16, top: 72, zIndex: 60, fontFamily: FONT }}
      >
        Layout lab
      </button>
    );
  }

  const note = (s: string) => {
    setFlash(s);
    window.setTimeout(() => setFlash(null), 1400);
  };
  const over = state.knobs[mode];
  const pubOver = published.knobs[mode];
  const rows = (defs: KnobDef[]) =>
    defs.map((d) => (
      <KnobRow
        key={d.key}
        def={d}
        value={knobs[d.key]}
        published={pubOver[d.key] ?? live[d.key]}
        changed={over[d.key] !== pubOver[d.key]}
        onChange={(v) => lab.setKnob(mode, d.key, v)}
        onReset={() => lab.setKnob(mode, d.key, pubOver[d.key] ?? null)}
      />
    ));
  // Type-only devices: Tablet, and Phone 16:9 when it follows the desktop
  // layout. Their layout is desktop's; only the type rows are their own.
  const tablet = lab.device === "tablet";
  const fullMirror = lab.device === "full" && state.fullFollowsDesktop;
  const typeOnly = tablet || fullMirror;
  const typeOver = tablet ? state.tablet : state.knobs.full;
  const pubType = tablet ? published.tablet : published.knobs.full;
  const setTypeKnob = (key: keyof LayoutKnobs, v: number | null) =>
    tablet ? lab.setTabletKnob(key, v) : lab.setKnob("full", key, v);
  const typeRows = (defs: KnobDef[]) =>
    !typeOnly
      ? rows(defs)
      : defs.map((d) => (
          <KnobRow
            key={d.key}
            def={d}
            value={typeOver[d.key] ?? typeBase[d.key]}
            published={pubType[d.key] ?? typeBase[d.key]}
            changed={typeOver[d.key] !== pubType[d.key]}
            // Set to desktop's value = follows desktop.
            onChange={(v) => setTypeKnob(d.key, v === typeBase[d.key] ? null : v)}
            onReset={() => setTypeKnob(d.key, pubType[d.key] ?? null)}
          />
        ));
  const followToggle = lab.device === "full" && (
    <fieldset style={fs}>
      <legend style={lg}>Phone 16:9 layout</legend>
      <Toggle on={state.fullFollowsDesktop} onChange={(v) => setState((s) => ({ ...s, fullFollowsDesktop: v }))}>
        Use the desktop layout
      </Toggle>
      <p style={hint}>Off = its own sliders and positions.</p>
    </fieldset>
  );
  const tabletNote = (
    <p style={hint}>
      {tablet ? "Tablet" : "Phone 16:9"} uses the desktop layout. Only its type is separate.
    </p>
  );
  // The map's changes are listed on Arrange and Advanced settings; the image's
  // belong to Download. Each side discards only its own.
  const changes = layoutChanges(state, published);
  const mapChanges = changes.filter((g) => g.id !== "download");
  const imageChanges = changes.filter((g) => g.id === "download");
  const onlyElsewhere = (tab === "download" ? imageChanges : mapChanges).length === 0;

  return (
    <div
      className="mm-lab"
      style={{
        position: "fixed", top: 0, right: 0, bottom: 0, width: LAYOUT_PANEL_W, zIndex: 60,
        background: "#161a21", borderLeft: "1px solid #2a313b", color: "#e6e9ef",
        fontFamily: FONT, fontSize: 13, display: "flex", flexDirection: "column",
        boxShadow: "-12px 0 40px rgba(0,0,0,0.45)",
      }}
    >
      <div style={{ padding: "12px 14px 10px", borderBottom: "1px solid #2a313b" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: "#8f98a6", fontWeight: 600 }}>Layout lab</div>
          <button onClick={() => lab.setOpen(false)} title="Hide (Shift+L)" style={{ ...btn, padding: "3px 8px" }}>Hide</button>
        </div>

        <div style={{ display: "flex", gap: 4, marginTop: 10 }}>
          {(["arrange", "download", "advanced"] as LabTab[]).map((t) => (
            <button key={t} onClick={() => setTab(t)} style={{ ...(tab === t ? primary : plain), flex: t === "advanced" ? 1.5 : 1, padding: "5px 4px" }}>
              {t === "arrange" ? "Arrange" : t === "download" ? "Download" : "Advanced settings"}
            </button>
          ))}
        </div>

        {/* Which map is being edited. Not on Download: the image is always the
            desktop map of the latest year. */}
        {tab !== "download" && (
          <>
            {/* Device: desktop, or a phone-sized frame in one of the two mobile views. */}
            <div style={{ display: "flex", gap: 4, marginTop: 10 }}>
              {LAB_DEVICES.filter((d) => d !== "tablet" || tab === "advanced").map((d) => (
                <button
                  key={d}
                  onClick={() => lab.setDevice(d)}
                  style={{ ...(lab.device === d ? primary : plain), flex: 1, padding: "5px 2px", fontSize: 11.5 }}
                >
                  {LAB_DEVICE_LABELS[d]}
                </button>
              ))}
            </div>

            {/* Year + reload-as-first-load. */}
            <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center" }}>
              <select
                value={year}
                onChange={(e) => onYear(+e.target.value)}
                style={{ ...field, flex: "0 0 86px", padding: "5px 6px" }}
                aria-label="Map year"
              >
                {years.slice().reverse().map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <button onClick={onRefresh} style={{ ...btn, flex: 1 }} title="Reload as a visitor would see it">
                ↻ Reload map
              </button>
            </div>
          </>
        )}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        {typeOnly && tab !== "download" && tabletNote}
        {!typeOnly && tab === "arrange" && (
          <>
            <fieldset style={fs}>
              <legend style={lg}>Arrange</legend>
              <Toggle on={lab.arrange} onChange={lab.setArrange}>Drag planets and sector wells</Toggle>
              {lab.arrange && <Toggle on={lab.showWells} onChange={lab.setShowWells}>Show sector wells</Toggle>}
            </fieldset>
            {lab.arrange && (
              <fieldset style={fs}>
                <legend style={lg}>{selection?.kind === "sector" ? "Selected sector" : "Selected planet"}</legend>
                {selection ? (
                  <>
                    <div style={{ marginBottom: 8 }}>
                      <strong style={{ fontSize: 13 }}>{selection.name}</strong>
                    </div>
                    <div style={{ display: "flex", gap: 10, marginBottom: 8 }} title="↑ ↓ nudge by 1, with Shift by 10">
                      <CoordField key={`${selection.name}-x`} label="X" value={selection.x} onCommit={(v) => onSelectionMove(v, Math.round(selection.y))} />
                      <CoordField key={`${selection.name}-y`} label="Y" value={selection.y} onCommit={(v) => onSelectionMove(Math.round(selection.x), v)} />
                    </div>
                    {selection.kind !== "sector" && (
                      <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
                        {(["pin", "free"] as const).map((k) => (
                          <button
                            key={k}
                            onClick={() => onSelectionKind(k)}
                            style={{ ...(selection.kind === k ? primary : plain), flex: 1 }}
                            title={k === "pin" ? "Locked here" : "Placed automatically"}
                          >
                            {k === "pin" ? "Pinned" : "Free"}
                          </button>
                        ))}
                      </div>
                    )}
                    {selection.kind === "soft" && <p style={hint}>Drawn toward this spot, not fixed.</p>}
                  </>
                ) : (
                  <p style={hint}>Click a planet or a sector well on the map.</p>
                )}
              </fieldset>
            )}
          </>
        )}
        {tab !== "download" && (
          <Changes
            groups={mapChanges}
            here={lab.device}
            onUndo={(c) => lab.undo(c.undo)}
            onDiscard={() => { lab.undo((s) => ({ ...published, download: s.download })); note("Back to the published layout"); }}
          />
        )}

        {tab === "download" && (() => {
          const dl = state.download;
          const pubDl = published.download;
          const sel = downloadSelected;
          const selChanged = !!sel && changedNames(dl.placed, pubDl.placed).includes(sel.name);
          return (
            <>
              <fieldset style={fs}>
                <legend style={lg}>Placement in the image</legend>
                {sel ? (
                  <>
                    <div style={{ marginBottom: 8 }}><strong style={{ fontSize: 13 }}>{sel.name}</strong></div>
                    <div style={{ display: "flex", gap: 10, marginBottom: 8 }} title="↑ ↓ nudge by 1, with Shift by 10">
                      <CoordField key={`${sel.name}-x`} label="X" value={sel.x} onCommit={(v) => lab.placeInDownload(sel.name, { x: v, y: sel.y })} />
                      <CoordField key={`${sel.name}-y`} label="Y" value={sel.y} onCommit={(v) => lab.placeInDownload(sel.name, { x: sel.x, y: v })} />
                    </div>
                    {selChanged && (
                      <button onClick={() => lab.undo((s) => ({ ...s, download: { ...s.download, placed: withKey(s.download.placed, sel.name, pubDl.placed[sel.name]) } }))} style={{ ...btn, width: "100%", marginBottom: 8 }}>
                        Return to Published Value
                      </button>
                    )}
                  </>
                ) : (
                  <p style={hint}>Drag a planet to place it in the image only. Others move only if you cover them.</p>
                )}
              </fieldset>

              <Changes
                groups={imageChanges}
                here="download"
                onUndo={(c) => lab.undo(c.undo)}
                onDiscard={() => { lab.undo((s) => ({ ...s, download: published.download })); note("Back to the published image"); }}
                discardLabel="Discard image changes"
              />

              <Fold title="Type" open={typeOpen} onToggle={() => setTypeOpen((o) => !o)}>
                {([
                  ["largeScale", downloadBasePx.large],
                  ["smallScale", downloadBasePx.small],
                ] as const).map(([key, basePx]) => (
                  <div key={key} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                    <span style={{ flex: 1, fontSize: 12 }}>{DOWNLOAD_LABELS[key]}</span>
                    <input
                      type="range"
                      min={0.5}
                      max={2}
                      step={0.01}
                      value={Math.min(2, Math.max(0.5, dl[key]))}
                      aria-label={`Download ${DOWNLOAD_LABELS[key].toLowerCase()} scale`}
                      onChange={(e) => lab.setDownload({ [key]: +e.target.value })}
                      style={{ flex: "0 0 112px", accentColor: ACCENT }}
                    />
                    <button
                      onClick={() => lab.setDownload({ [key]: pubDl[key] })}
                      disabled={dl[key] === pubDl[key]}
                      title={dl[key] === pubDl[key] ? "As published" : `Return to Published Value (×${pubDl[key].toFixed(2)})`}
                      style={{
                        width: 82, textAlign: "right", fontSize: 12, fontVariantNumeric: "tabular-nums",
                        background: "none", border: "none", padding: 0, font: "inherit",
                        color: dl[key] === pubDl[key] ? "#8f98a6" : ACCENT, cursor: dl[key] === pubDl[key] ? "default" : "pointer",
                      }}
                    >
                      ×{dl[key].toFixed(2)} · {(basePx * dl[key]).toFixed(1)}px
                    </button>
                  </div>
                ))}
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <span style={{ flex: 1, fontSize: 12 }}>Black outline</span>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={0.05}
                    value={Math.min(4, dl.outlinePx)}
                    aria-label="Download outline thickness"
                    onChange={(e) => lab.setDownload({ outlinePx: +e.target.value })}
                    style={{ flex: "0 0 128px", accentColor: ACCENT }}
                  />
                  <button
                    onClick={() => lab.setDownload({ outlinePx: pubDl.outlinePx })}
                    disabled={dl.outlinePx === pubDl.outlinePx}
                    title={dl.outlinePx === pubDl.outlinePx ? "As published" : "Return to Published Value"}
                    style={{
                      width: 58, textAlign: "right", fontSize: 12, fontVariantNumeric: "tabular-nums",
                      background: "none", border: "none", padding: 0, font: "inherit",
                      color: dl.outlinePx === pubDl.outlinePx ? "#8f98a6" : ACCENT, cursor: dl.outlinePx === pubDl.outlinePx ? "default" : "pointer",
                    }}
                  >
                    {dl.outlinePx.toFixed(2)}px
                  </button>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <span style={{ flex: 1, fontSize: 12 }}>Market caps from</span>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    step={0.5}
                    value={Math.min(50, dl.valuationMinB)}
                    aria-label="Market cap cut-off"
                    onChange={(e) => lab.setDownload({ valuationMinB: +e.target.value })}
                    style={{ flex: "0 0 128px", accentColor: ACCENT }}
                  />
                  <button
                    onClick={() => lab.setDownload({ valuationMinB: pubDl.valuationMinB })}
                    disabled={dl.valuationMinB === pubDl.valuationMinB}
                    title={dl.valuationMinB === pubDl.valuationMinB ? "As published" : "Return to Published Value"}
                    style={{
                      width: 58, textAlign: "right", fontSize: 12, fontVariantNumeric: "tabular-nums",
                      background: "none", border: "none", padding: 0, font: "inherit",
                      color: dl.valuationMinB === pubDl.valuationMinB ? "#8f98a6" : ACCENT, cursor: dl.valuationMinB === pubDl.valuationMinB ? "default" : "pointer",
                    }}
                  >
                    {dl.valuationMinB === 0 ? "all" : `$${dl.valuationMinB}B`}
                  </button>
                </div>
                <p style={hint}>Smallest company that shows its market cap.</p>
              </Fold>

              <Fold title="Overlay" open={overlayOpen} onToggle={() => setOverlayOpen((o) => !o)}>
                {([
                  ["legendGap", 0, 40, 1, (v: number) => `${Math.round(v)}px`],
                  ["legendTop", 0, 120, 1, (v: number) => `${Math.round(v)}px`],
                  ["legendScale", 0.6, 2, 0.01, (v: number) => `×${v.toFixed(2)}`],
                  ["headlineScale", 0.5, 1.6, 0.01, (v: number) => `×${v.toFixed(2)}`],
                  ["headlineGap", 0, 160, 1, (v: number) => `${Math.round(v)}px`],
                  ["mapScale", EXPORT_MAP_SCALE_PANEL, EXPORT_MAP_SCALE_FILL, 0.001, (v: number) => (v >= EXPORT_MAP_SCALE_FILL - 0.002 ? "fills width" : v <= EXPORT_MAP_SCALE_PANEL + 0.002 ? "standard" : Math.abs(v - 1) < 0.002 ? "fits height" : `×${(v / EXPORT_MAP_SCALE_PANEL).toFixed(2)}`)],
                  ["imageWidth", EXPORT_MIN_IMAGE_W, EXPORT_W, 10, (v: number) => `${Math.round(v)}px`],
                  ["mapOffsetX", -1200, 1200, 10, (v: number) => (v === 0 ? "centred" : `${v > 0 ? "→" : "←"} ${Math.abs(Math.round(v))}px`)],
                  ["qrOffsetY", -200, 200, 1, (v: number) => (v === 0 ? "in line" : `${v > 0 ? "↓" : "↑"} ${Math.abs(Math.round(v))}px`)],
                  ["markOffsetY", -400, 400, 1, (v: number) => (v === 0 ? "default" : `${v > 0 ? "↓" : "↑"} ${Math.abs(Math.round(v))}px`)],
                ] as const).map(([key, min, max, step, fmt]) => (
                  <div key={key} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                    <span style={{ flex: 1, fontSize: 12 }}>{DOWNLOAD_LABELS[key]}</span>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      step={step}
                      value={Math.min(max, Math.max(min, dl[key]))}
                      aria-label={`Download ${DOWNLOAD_LABELS[key].toLowerCase()}`}
                      onChange={(e) => lab.setDownload({ [key]: +e.target.value })}
                      style={{ flex: "0 0 112px", accentColor: ACCENT }}
                    />
                    <button
                      onClick={() => lab.setDownload({ [key]: pubDl[key] })}
                      disabled={dl[key] === pubDl[key]}
                      title={dl[key] === pubDl[key] ? "As published" : `Return to Published Value (${fmt(pubDl[key])})`}
                      style={{
                        width: 82, textAlign: "right", fontSize: 12, fontVariantNumeric: "tabular-nums",
                        background: "none", border: "none", padding: 0, font: "inherit",
                        color: dl[key] === pubDl[key] ? "#8f98a6" : ACCENT, cursor: dl[key] === pubDl[key] ? "default" : "pointer",
                      }}
                    >
                      {fmt(dl[key])}
                    </button>
                  </div>
                ))}
                <Toggle on={dl.legendMedium} onChange={(v) => lab.setDownload({ legendMedium: v })}>
                  Bolder legend
                </Toggle>
                <Toggle on={dl.countSize} onChange={(v) => lab.setDownload({ countSize: v })}>
                  Larger company count and sector names
                </Toggle>
              </Fold>

              <fieldset style={fs}>
                <legend style={lg}>Preview</legend>
                <button
                  onClick={() => {
                    setDownloading(true);
                    void onDownloadPreview().finally(() => setDownloading(false));
                  }}
                  disabled={downloading}
                  style={{ ...primary, width: "100%", marginBottom: 8, opacity: downloading ? 0.6 : 1 }}
                >
                  {downloading ? "Building the image…" : "Download a preview"}
                </button>
                <p style={hint}>Publish the layout to give visitors this image.</p>
              </fieldset>
            </>
          );
        })()}

        {tab === "advanced" && <h3 style={{ ...group, marginTop: 0 }}>Physics</h3>}
        {tab === "advanced" && (
          <fieldset style={fs}>
            <legend style={lg}>Arrangement</legend>
            <Toggle on={state.shuffleEachLoad} onChange={(v) => setState((s) => ({ ...s, shuffleEachLoad: v }))}>
              New arrangement on every visit
            </Toggle>
            {state.shuffleEachLoad ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <span style={{ flex: 1, fontSize: 11, color: "#8f98a6", fontVariantNumeric: "tabular-nums" }}>
                    This one is #{lab.sessionSeed}
                  </span>
                  <button
                    onClick={() => {
                      setState((s) => ({ ...s, shuffleEachLoad: false, seeds: { ...s.seeds, [mode]: lab.sessionSeed } }));
                      note("Kept");
                    }}
                    disabled={typeOnly}
                    style={{ ...btn, padding: "3px 8px", fontSize: 11, opacity: typeOnly ? 0.45 : 1 }}
                    title="Give every visitor this arrangement"
                  >
                    Keep this one
                  </button>
                </div>
              </>
            ) : (
              <>
                <p style={hint}>Everyone sees this arrangement.</p>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <span style={{ flex: 1, color: "#8f98a6", fontSize: 12 }}>Arrangement # ({DEVICE_LABELS[mode]})</span>
                  <input
                    key={`${mode}-${seedFor(state, mode)}`}
                    defaultValue={seedFor(state, mode)}
                    inputMode="numeric"
                    disabled={typeOnly}
                    onBlur={(e) => {
                      const v = Math.round(Number(e.target.value));
                      if (e.target.value.trim() !== "" && Number.isFinite(v) && v !== seedFor(state, mode)) {
                        setState((s) => ({ ...s, seeds: { ...s.seeds, [mode]: v } }));
                      } else e.target.value = String(seedFor(state, mode));
                    }}
                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                    style={{ ...field, width: 110, textAlign: "right", fontFamily: "ui-monospace, Menlo, monospace" }}
                  />
                </div>
              </>
            )}
          </fieldset>
        )}
        {tab === "advanced" && followToggle}
        {!typeOnly && tab === "advanced" && (
          <>
            <fieldset style={fs}>
              <legend style={lg}>Fill the gaps</legend>
              {rows(PACK_KNOBS)}
            </fieldset>
            <fieldset style={fs}>
              <legend style={lg}>Spacing</legend>
              {rows(SANITY_KNOBS)}
            </fieldset>
            <fieldset style={fs}>
              <legend style={lg}>Resizing</legend>
              <Toggle on={state.lockLayout} onChange={(v) => setState((s) => ({ ...s, lockLayout: v }))}>
                Keep the layout when the window resizes
              </Toggle>
              {state.lockLayout && (
                <>
                  <KnobRow
                    def={{ key: "designWidth", min: 280, max: 1800, step: 10, suffix: "px", hint: "Map width the layout is made for" }}
                    value={knobs.designWidth}
                    published={pubOver.designWidth ?? live.designWidth}
                    changed={over.designWidth !== pubOver.designWidth}
                    onChange={(v) => lab.setKnob(mode, "designWidth", v)}
                    onReset={() => lab.setKnob(mode, "designWidth", pubOver.designWidth ?? null)}
                  />
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                    <span style={{ flex: 1, fontSize: 11, color: "#8f98a6" }}>Map is {Math.round(mapWidth)}px wide now</span>
                    <button onClick={() => lab.setKnob(mode, "designWidth", Math.round(mapWidth))} style={{ ...btn, padding: "3px 8px", fontSize: 11 }}>Use this</button>
                  </div>
                  <Toggle on={state.scaleType} onChange={(v) => setState((s) => ({ ...s, scaleType: v }))}>
                    Scale type with the map
                  </Toggle>
                  {state.scaleType && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                      <span style={{ flex: 1, color: "#8f98a6", fontSize: 12 }}>Smallest type</span>
                      <input
                        type="range" min={0} max={12} step={0.5} value={state.minTypePx}
                        onChange={(e) => setState((s) => ({ ...s, minTypePx: +e.target.value }))}
                        style={{ flex: "0 0 128px", accentColor: ACCENT }}
                      />
                      <span style={{ width: 58, textAlign: "right", fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
                        {state.minTypePx === 0 ? "none" : `${state.minTypePx}px`}
                      </span>
                    </div>
                  )}
                </>
              )}
            </fieldset>
            <p style={hint}>{stats.planets} planets · {stats.pinned} pinned, which ignore these sliders. Green = not published. Click it to return to the published value.</p>
          </>
        )}
        {tab === "advanced" && (
          <>
            <h3 style={group}>Type</h3>
            <fieldset style={fs}>
              <legend style={lg}>Planet names</legend>
              {typeRows(TYPE_KNOBS)}
            </fieldset>
            <fieldset style={fs}>
              <legend style={lg}>Which names show</legend>
              {typeRows(NAME_KNOBS)}
              <p style={hint}>Largest planets get names first. Zooming in shows more.</p>
            </fieldset>
            <fieldset style={fs}>
              <legend style={lg}>When zoomed in</legend>
              {typeRows(ZOOM_KNOBS)}
            </fieldset>
            {tablet && (
              <fieldset style={fs}>
                <legend style={lg}>Tablet range</legend>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }} title="Windows up to this wide use the tablet type">
                  <span style={{ flex: 1, color: "#8f98a6", fontSize: 12 }}>Up to window width</span>
                  <input
                    type="range" min={800} max={1400} step={10} value={state.tabletMaxWidth}
                    onChange={(e) => setState((s) => ({ ...s, tabletMaxWidth: +e.target.value }))}
                    style={{ flex: "0 0 128px", accentColor: ACCENT }}
                  />
                  <span style={{ width: 58, textAlign: "right", fontSize: 12, fontVariantNumeric: "tabular-nums" }}>{state.tabletMaxWidth}px</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }} title="Width of the preview">
                  <span style={{ flex: 1, color: "#8f98a6", fontSize: 12 }}>Preview width</span>
                  <input
                    type="range" min={TABLET_MIN_WIDTH} max={state.tabletMaxWidth} step={1} value={lab.tabletPreviewW}
                    onChange={(e) => lab.setTabletPreviewW(+e.target.value)}
                    style={{ flex: "0 0 128px", accentColor: ACCENT }}
                  />
                  <span style={{ width: 58, textAlign: "right", fontSize: 12, fontVariantNumeric: "tabular-nums" }}>{lab.tabletPreviewW}px</span>
                </div>
                {typeof window !== "undefined" && window.innerWidth - LAYOUT_PANEL_W - 32 < lab.tabletPreviewW && (
                  <p style={{ ...hint, color: "#fbbf24" }}>
                    Window too narrow for this width. Widen it, or hide the panel (Shift+L).
                  </p>
                )}
                <p style={hint}>A value set to match desktop follows desktop.</p>
              </fieldset>
            )}
            {!typeOnly && <p style={hint}>Bigger names push planets apart. Lower Label footprint to offset that.</p>}
          </>
        )}
      </div>

      <div style={{ borderTop: "1px solid #2a313b", padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
        <div role="status" style={{ fontSize: 11, color: lab.unpublished && !flash ? YELLOW : "#8f98a6", minHeight: 14, lineHeight: 1.35 }}>
          {flash ??
            (lab.superseded
              ? "A newer layout was published. Discard your changes to load it."
              : lab.unpublished
              ? `${onlyElsewhere ? (tab === "download" ? "Changes in Arrange or Advanced settings are not published" : "Changes in Download are not published") : "Not published"}, and lost when you leave. Copy the layout settings, then paste them in Studio's Layout lab tab.`
              : "Matches the published layout · Shift+L hides")}
        </div>
        {/* Yellow only while there is something to publish. */}
        <button
          onClick={() => { navigator.clipboard?.writeText(lab.exportJson()).then(() => note("Copied"), () => note("Copy failed")); }}
          style={lab.unpublished ? { ...primary, background: YELLOW, borderColor: YELLOW, color: "#2a1a00", padding: "8px 10px" } : { ...btn, padding: "8px 10px" }}
        >
          Copy layout settings
        </button>
      </div>
    </div>
  );
}
