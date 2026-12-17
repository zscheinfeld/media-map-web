// Layout lab → Download: where the planets sit IN THE IMAGE. Building the image
// moves planets apart until every name has room (computeExportLayout), so the
// map previews those final positions rather than the arrangement they start from.

import { useCallback, useEffect, useRef, useState } from "react";

export type Places = Map<string, { x: number; y: number }>;

const GLIDE_MS = 320;

/**
 * The image's positions while `active`, else null. `compute` must be a stable
 * function that changes identity whenever its answer would; `from` is where the
 * planets are drawn now, so the first answer glides in from there.
 */
export function useExportPlaces(active: boolean, compute: () => Promise<Places | null>, from: () => Places) {
  const [places, setPlaces] = useState<Places | null>(null);
  const shown = useRef<Places | null>(null);
  const fromRef = useRef(from);
  useEffect(() => {
    fromRef.current = from;
  });
  const show = useCallback((p: Places | null) => {
    shown.current = p;
    setPlaces(p);
  }, []);

  useEffect(() => {
    if (!active) return;
    return () => show(null); // left the tab
  }, [active, show]);

  useEffect(() => {
    if (!active) return;
    let stale = false;
    let raf = 0;
    compute()
      .then((target) => {
        if (stale || !target) return;
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return show(target);
        const start = shown.current ?? fromRef.current();
        const t0 = performance.now();
        const step = (now: number) => {
          const t = Math.min(1, Math.max(0, (now - t0) / GLIDE_MS));
          const e = 1 - (1 - t) ** 3;
          show(
            t === 1
              ? target
              : new Map([...target].map(([name, q]) => {
                  const s = start.get(name) ?? q;
                  return [name, { x: s.x + (q.x - s.x) * e, y: s.y + (q.y - s.y) * e }];
                })),
          );
          if (t < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      })
      .catch(() => {});
    return () => {
      stale = true;
      cancelAnimationFrame(raf);
    };
  }, [active, compute, show]);

  /** Seat one planet at once (a drop), ahead of the next answer. */
  const seat = useCallback((name: string, pos: { x: number; y: number }) => {
    if (shown.current) show(new Map(shown.current).set(name, pos));
  }, [show]);

  return { places: active ? places : null, seat };
}
