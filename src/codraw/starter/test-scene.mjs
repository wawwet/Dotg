/**
 * Trusted Three.js smoke-test runtime owned by Codraw, not Board UI.
 *
 * This intentionally uses a small version of the starter/index.html Three.js world,
 * without importing/executing authored HTML, scripts or look presets.
 * The real film render/capture pipeline is unchanged.
 *
 * @param {HTMLCanvasElement} canvas An already-mounted Board canvas.
 * @returns {Promise<() => void>} Cleanup callback disposing all GPU resources.
 */
const THREE_MODULE = "https://cdn.jsdelivr.net/npm/three@0.186.1/build/three.module.js";

export async function mountThreeTestScene(canvas) {
  if (!canvas) throw new Error("Codraw test: canvas unavailable");
  // Load only when the user explicitly requests the built-in test scene.
  const THREE = await import(THREE_MODULE);
  let renderer;
  let observer;
  let frame = 0;
  let live = true;
  const disposables = [];
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, alpha: false, powerPreference: "low-power",
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x10151e);
    const camera = new THREE.PerspectiveCamera(43, 1, 0.1, 120);
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(4, 8, 5);
    scene.add(key, new THREE.HemisphereLight(0xa9c6ff, 0x31475a, 2.0));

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
    knot.position.set(2.0, 1.1, -0.5);
    scene.add(tower, sphere, knot);

    const resize = () => {
      if (!live) return;
      const w = Math.max(1, Math.round(canvas.clientWidth));
      const h = Math.max(1, Math.round(canvas.clientHeight));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(resize);
      observer.observe(canvas);
    }

    let begin;
    const render = (now) => {
      if (!live) return;
      if (begin === undefined) begin = now;
      const t = (now - begin) / 1000;
      knot.rotation.x = t * 0.36;
      knot.rotation.y = t * 0.66;
      sphere.position.y = 0.8 + Math.sin(t * 1.7) * 0.18;
      camera.position.set(Math.sin(0.5 + t * 0.18) * 7.7, 3.65,
        Math.cos(0.5 + t * 0.18) * 7.7);
      camera.lookAt(0.2, 1.1, 0);
      renderer.render(scene, camera);
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => {
      if (!live) return;
      live = false;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      for (const item of disposables) item.dispose();
      renderer.dispose();
    };
  } catch (error) {
    live = false;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    for (const item of disposables) item.dispose();
    renderer?.dispose();
    throw error;
  }
}
