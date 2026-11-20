// Presentation adapter only. Codraw owns the Three.js runtime in src/;
// Board/Library/Session own identity and placement. Never execute user HTML.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { mountThreeTestScene } from "../lib/codraw-three-test.js";

export function ThreeTestScene() {
  const canvas = useRef(null);
  const [problem, setProblem] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let disposed = false;
    let release;
    mountThreeTestScene(canvas.current).then(stop => {
      if (disposed) stop();
      else { release = stop; setReady(true); }
    }).catch(error => {
      if (!disposed) setProblem(error instanceof Error ? error.message : "WebGL is unavailable");
    });
    return () => {
      disposed = true;
      release?.();
    };
  }, []);

  return h("div", { class: "board-three-test", role: "group", "aria-label": "Live Three.js test scene" },
    h("canvas", { ref: canvas, class: "board-three-canvas",
      "aria-label": "Animated Three.js test world" }),
    h("span", { class: "board-three-label" },
      problem ? "Three.js unavailable" : ready ? "Three.js · live WebGL" : "Loading Three.js…"),
    problem && h("div", { class: "board-three-error", role: "alert" },
      problem + ". Check WebGL support and access to the pinned Three.js module.")
  );
}
