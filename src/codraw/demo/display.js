import * as THREE from "three";

export const referenceImage = new Image();
referenceImage.src = window.CODRAW_ASSETS["r:1111111111111111111111111111111111111111"];
document.querySelector("#city-reference").src = referenceImage.src;

export const signalVideo = document.createElement("video");
signalVideo.src = window.CODRAW_ASSETS["r:2222222222222222222222222222222222222222"];
signalVideo.muted = true;
signalVideo.loop = true;
signalVideo.playsInline = true;
signalVideo.preload = "auto";

const player = document.querySelector("#signal-preview");
player.src = signalVideo.src;
player.hidden = !window.CODRAW_PARAMETERS.showSignal;

export const signalTexture = new THREE.VideoTexture(signalVideo);
signalTexture.colorSpace = THREE.SRGBColorSpace;

export const displayGeometry = new THREE.PlaneGeometry(2.8, 1.575);
export const displayMaterial = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  side: THREE.DoubleSide
});
displayMaterial.map = signalTexture;
export const displayScreen = new THREE.Mesh(displayGeometry, displayMaterial);
displayScreen.position.set(2.5, 1.6, -0.7);
displayScreen.rotation.y = -0.25;
displayScreen.visible = window.CODRAW_PARAMETERS.showSignal;

export const caseGeometry = new THREE.BoxGeometry(3, 1.78, 0.16);
export const caseMaterial = new THREE.MeshStandardMaterial({
  color: 0x122b40,
  metalness: 0.7,
  roughness: 0.35
});
export const displayCase = new THREE.Mesh(caseGeometry, caseMaterial);
displayCase.position.set(2.53, 1.6, -0.83);
displayCase.rotation.y = -0.25;

export const display = new THREE.Group();
display.add(displayCase);
display.add(displayScreen);

export async function startSignal() {
  await signalVideo.play().catch(() => {});
}
