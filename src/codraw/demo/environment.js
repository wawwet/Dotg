import * as THREE from "three";

export const floorGeometry = new THREE.PlaneGeometry(40, 40, 1, 1);
export const floorMaterial = new THREE.MeshStandardMaterial({
  color: 0x152c40,
  roughness: 0.55,
  metalness: 0.35
});
export const floor = new THREE.Mesh(floorGeometry, floorMaterial);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -1.2;
floor.receiveShadow = true;

export const platformGeometry = new THREE.CylinderGeometry(3.4, 3.7, 0.45, 64);
export const platformMaterial = new THREE.MeshStandardMaterial({
  color: 0x223b51,
  roughness: 0.28,
  metalness: 0.82
});
export const platform = new THREE.Mesh(platformGeometry, platformMaterial);
platform.position.y = -0.95;
platform.castShadow = true;
platform.receiveShadow = true;

export const rimGeometry = new THREE.TorusGeometry(3.3, 0.06, 12, 96);
export const rimMaterial = new THREE.MeshBasicMaterial({
  color: window.CODRAW_PARAMETERS.tint
});
export const rim = new THREE.Mesh(rimGeometry, rimMaterial);
rim.rotation.x = Math.PI / 2;
rim.position.y = -0.68;

export const towerGeometry = new THREE.BoxGeometry(0.72, 3.8, 0.72);
export const towerMaterial = new THREE.MeshStandardMaterial({
  color: 0x254c60,
  emissive: 0x092430,
  roughness: 0.65
});
export const towerA = new THREE.Mesh(towerGeometry, towerMaterial);
export const towerB = new THREE.Mesh(towerGeometry, towerMaterial);
export const towerC = new THREE.Mesh(towerGeometry, towerMaterial);
towerA.position.set(-5, 0.7, -3);
towerB.position.set(5, 0.7, -3);
towerC.position.set(0, 0.7, -7);

export const skylineTexture = new THREE.TextureLoader().load(window.CODRAW_ASSETS["r:1111111111111111111111111111111111111111"]);
skylineTexture.colorSpace = THREE.SRGBColorSpace;
export const skylineGeometry = new THREE.PlaneGeometry(16, 9);
export const skylineMaterial = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  side: THREE.DoubleSide
});
skylineMaterial.map = skylineTexture;
export const skyline = new THREE.Mesh(skylineGeometry, skylineMaterial);
skyline.position.set(0, 3.2, -8);

export const environment = new THREE.Group();
environment.add(floor);
environment.add(platform);
environment.add(rim);
environment.add(towerA);
environment.add(towerB);
environment.add(towerC);
environment.add(skyline);
