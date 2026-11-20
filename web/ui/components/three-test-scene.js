// Explicit trusted Three.js smoke-test for the existing Board.
// The geometry/camera match the simple world in Codraw's scene.html starter.
// Never parse, import, eval or inject a user-authored scene document here.
// Three.js is pinned to the same release as Codraw's canonical starter.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

const THREE_MODULE = "https://cdn.jsdelivr.net/npm/three@0.186.1/build/three.module.js";

export function ThreeTestScene() {
  const canvas = useRef(null);
  const [problem, setProblem] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    let raf = 0;
    let observer;
    let renderer;
    const disposables = [];

    async function start() {
      // Delayed import ensures no 3D runtime is loaded for ordinary Frames.
      const THREE = await import(THREE_MODULE);
      if (!active || !canvas.current) return;
      const surface = canvas.current;
      renderer = new THREE.WebGLRenderer({
        canvas: surface, antialias: true, alpha: false,
        powerPreference: "low-power",
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x10151e);
      const camera = new THREE.PerspectiveCamera(43, 1, 0.1, 120);
      const light = new THREE.DirectionalLight(0xffffff, 2.6);
      light.position.set(4, 8, 5);
      scene.add(light, new THREE.HemisphereLight(0xa9c6ff, 0x31475a, 2.0));

      const groundGeometry = new THREE.PlaneGeometry(80, 80);
      const groundMaterial = new THREE.MeshStandardMaterial({
        color: 0x263847, roughness: 0.87, metalness: 0.06,
      });
      const ground = new THREE.Mesh(groundGeometry, groundMaterial);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.02;
      scene.add(ground);
      disposables.push(groundGeometry, groundMaterial);

      const geometry = [
        new THREE.BoxGeometry(1.2, 3.2, 1.2),
        new THREE.SphereGeometry(0.75, 32, 24),
        new THREE.TorusKnotGeometry(0.44, 0.15, 128, 16),
      ];
      const materials = [
        new THREE.MeshStandardMaterial({ color: 0x68afff, metalness: 0.35, roughness: 0.28 }),
        new THREE.MeshStandardMaterial({ color: 0xf1b86b, metalness: 0.18, roughness: 0.28 }),
        new THREE.MeshStandardMaterial({ color: 0xc29dff, metalness: 0.33, roughness: 0.25 }),
      ];
      disposables.push(...geometry, ...materials);
      const [tower, sphere, knot] = geometry.map((geo, i) => new THREE.Mesh(geo, materials[i]));
      tower.position.set(-1.6, 1.6, 0);
      sphere.position.set(0.5, 0.75, 0.6);
      knot.position.set(2, 1.1, -0.5);
      scene.add(tower, sphere, knot);

      const resize = () => {
        if (!active || !renderer) return;
        const w = Math.max(1, Math.round(surface.clientWidth));
        const h = Math.max(1, Math.round(surface.clientHeight));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      };
      resize();
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(resize);
        observer.observe(surface);
      }
      let startTime;
      const draw = (now) => {
        if (!active) return;
        if (startTime === undefined) startTime = now;
        const t = (now - startTime) / 1000;
        knot.rotation.x = t * 0.36;
        knot.rotation.y = t * 0.66;
        sphere.position.y = 0.8 + Math.sin(t * 1.7) * 0.18;
        camera.position.set(Math.sin(0.5 + t * 0.18) * 7.7, 3.65,
          Math.cos(0.5 + t * 0.18) * 7.7);
        camera.lookAt(0.2, 1.1, 0);
        renderer.render(scene, camera);
        raf = requestAnimationFrame(draw);
      };
      raf = requestAnimationFrame(draw);
      setReady(true);
    }

    start().catch(error => {
      if (active) setProblem(error instanceof Error ? error.message : "WebGL is unavailable");
    });
    return () => {
      active = false;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      for (const obj of disposables) obj.dispose();
      renderer?.dispose();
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
