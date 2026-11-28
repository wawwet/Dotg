import * as THREE from "three";
import { environment, rim } from "./environment.js";
import { character, head, leftArm, rightArm, badge } from "./character.js";
import { display, signalVideo, startSignal } from "./display.js";
import { camera, portraitCamera, ambient, keyLight, fillLight, rimLight, moveCamera, pulse } from "./motion.js";
import { drawTelemetry } from "./overlay.js";

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b192b);
scene.fog = new THREE.Fog(0x0b192b, 12, 30);
const renderer = new THREE.WebGLRenderer({
  canvas: document.querySelector("#world"),
  antialias: true,
  preserveDrawingBuffer: true
});
renderer.setSize(1280, 720, false);
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

scene.add(environment);
scene.add(character);
scene.add(display);
scene.add(ambient);
scene.add(keyLight);
scene.add(fillLight);
scene.add(rimLight);

const orbitGeometry = new THREE.TorusGeometry(2.9, 0.025, 8, 96);
const orbitMaterial = new THREE.MeshBasicMaterial({
  color: 0x43c9d7,
  transparent: true,
  opacity: 0.6
});
const orbitRing = new THREE.Mesh(orbitGeometry, orbitMaterial);
orbitRing.rotation.x = Math.PI / 2;
orbitRing.position.y = 0.2;
scene.add(orbitRing);

const droneGeometry = new THREE.SphereGeometry(0.15, 20, 16);
const droneMaterial = new THREE.MeshBasicMaterial({ color: 0xeec48d });
const drone = new THREE.Mesh(droneGeometry, droneMaterial);
scene.add(drone);

const duration = 18;
const fps = 30;
let frame = 0;
let playing = true;
let start = performance.now();
const seek = document.querySelector("#seek");

function pose(time) {
  character.position.y = 0.1 + 0.12 * Math.sin(time * 2.2);
  character.rotation.y = 0.45 * Math.sin(time * 0.65);
  head.rotation.y = 0.35 * Math.sin(time * 1.2);
  leftArm.rotation.z = -0.4 + 0.32 * Math.sin(time * 2);
  rightArm.rotation.z = 0.4 - 0.32 * Math.sin(time * 2);
  badge.scale.setScalar(1 + 0.1 * Math.sin(time * 3));
  rim.rotation.z = time * 0.22;
  orbitRing.rotation.z = time * 0.35;
  drone.position.set(
    2.9 * Math.cos(time * 0.8),
    0.3 + 0.4 * Math.sin(time * 1.6),
    2.9 * Math.sin(time * 0.8)
  );
}

function renderFrame(nextFrame) {
  frame = Math.max(0, Math.min(duration * fps - 1, Math.floor(nextFrame)));
  const time = frame / fps;
  pose(time);
  moveCamera(time);
  pulse(time);
  drawTelemetry(frame, time);
  seek.value = String(frame);
  renderer.render(scene, camera);
}

function tick() {
  if (playing) {
    frame = Math.floor((performance.now() - start) / 1000 * fps) % (duration * fps);
  }
  renderFrame(frame);
}

renderer.setAnimationLoop(tick);

document.querySelector("#play").addEventListener("click", () => {
  playing = !playing;
  if (playing) {
    start = performance.now() - frame / fps * 1000;
    void startSignal();
  } else {
    signalVideo.pause();
  }
});

seek.addEventListener("input", () => {
  playing = false;
  signalVideo.pause();
  renderFrame(Number(seek.value));
  if (Number.isFinite(signalVideo.duration) && signalVideo.duration > 0)
    signalVideo.currentTime = (frame / fps) % signalVideo.duration;
});

window.renderFrame = nextFrame => {
  playing = false;
  renderFrame(nextFrame);
};
window.captureFrame = (nextFrame, mime = "image/png", quality = 1) => {
  window.renderFrame(nextFrame);
  return renderer.domElement.toDataURL(mime, quality);
};
window.READY = Promise.resolve({
  width: 1280,
  height: 720,
  frames: duration * fps,
  fps,
  renderer: "three"
});
void startSignal();
