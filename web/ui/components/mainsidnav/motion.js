import { useEffect, useLayoutEffect, useRef } from "preact/hooks";

// The supplied Svelte DOM uses a conditionally rendered overflow-hidden group.
// Match Svelte's vertical slide shape, rather than guessing with grid 0fr/1fr:
// a 400ms cubicOut progress curve; height and margin collapse together;
// opacity reaches 1 during the first 5% of the eased opening.
// This is a reproduction of the Svelte slide behavior, not a verified copy
// of Krea's private transition options.
const DURATION = 400;
const GAP = 8;
const cubicOut = (t) => 1 - Math.pow(1 - t, 3);

export function useMainSidNavSlide(expanded) {
  const region = useRef(null);
  const raf = useRef(0);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    const node = region.current;
    if (!node) return;
    cancelAnimationFrame(raf.current);

    const setProgress = (progress, full) => {
      const value = Math.max(0, Math.min(1, progress));
      node.style.overflow = "hidden";
      node.style.height = `${value * full}px`;
      node.style.marginTop = `${(value - 1) * GAP}px`;
      // Svelte's slide uses Math.min(t * 20, 1) for opacity.
      node.style.opacity = String(Math.min(value * 20, 1));
    };
    const complete = (open, full) => {
      setProgress(open ? 1 : 0, full);
      if (open) node.style.height = "auto";
    };
    const full = node.scrollHeight;
    if (!mounted.current) {
      mounted.current = true;
      complete(expanded, full);
      return;
    }

    const startHeight = node.getBoundingClientRect().height;
    const start = full ? Math.max(0, Math.min(1, startHeight / full)) : (expanded ? 0 : 1);
    const target = expanded ? 1 : 0;
    const reduced = document.documentElement.dataset.motion !== "full"
      && ["off", "reduce"].includes(document.documentElement.dataset.motion)
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced || !full || Math.abs(start - target) < .001) {
      complete(expanded, full);
      return;
    }

    const started = performance.now();
    const tick = (now) => {
      const elapsed = Math.max(0, Math.min(1, (now - started) / DURATION));
      setProgress(start + (target - start) * cubicOut(elapsed), full);
      if (elapsed < 1) raf.current = requestAnimationFrame(tick);
      else complete(expanded, full);
    };
    // Preserve current geometry before requesting the first animated frame.
    setProgress(start, full);
    raf.current = requestAnimationFrame(tick);
  }, [expanded]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return region;
}
