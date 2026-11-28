import * as THREE from "three";

export const camera = new THREE.PerspectiveCamera(42, 1280 / 720, 0.1, 100);
camera.position.set(6, 3.4, 8);
export const portraitCamera = new THREE.OrthographicCamera(-4, 4, 2.25, -2.25, 0.1, 100);
portraitCamera.position.set(0, 2, 9);
portraitCamera.lookAt(0, 0.6, 0);

export const ambient = new THREE.AmbientLight(0xb9daef, 0.55);
export const keyLight = new THREE.DirectionalLight(
  0xffdfad,
  window.CODRAW_PARAMETERS.light
);
keyLight.position.set(4, 7, 5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);

export const fillLight = new THREE.PointLight(0x42c9d8, 18, 22);
fillLight.position.set(-4, 2.8, 4);
export const rimLight = new THREE.SpotLight(0xeec48d, 38, 25, 0.6, 0.5);
rimLight.position.set(0, 6, -4);

export function moveCamera(time) {
  const angle = time / 18 * Math.PI * 2 * window.CODRAW_PARAMETERS.orbit;
  camera.position.set(
    7.5 * Math.sin(angle + 0.55),
    3.1 + 0.55 * Math.sin(angle * 0.5),
    7.5 * Math.cos(angle + 0.55)
  );
  camera.lookAt(0.4, 0.75, 0);
}

export function pulse(time) {
  fillLight.intensity = 14 + 4 * Math.sin(time * 2);
  rimLight.intensity = 32 + 6 * Math.cos(time);
}
