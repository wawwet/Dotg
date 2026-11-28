import * as THREE from "three";

export const shellMaterial = new THREE.MeshStandardMaterial({
  color: window.CODRAW_PARAMETERS.tint,
  roughness: 0.23,
  metalness: 0.8
});
export const jointMaterial = new THREE.MeshStandardMaterial({
  color: 0x142535,
  roughness: 0.52,
  metalness: 0.7
});
export const eyeMaterial = new THREE.MeshBasicMaterial({
  color: 0xffd094
});

export const bodyGeometry = new THREE.SphereGeometry(0.78, 32, 24);
export const body = new THREE.Mesh(bodyGeometry, shellMaterial);
body.scale.set(1, 1.2, 0.82);
body.position.y = 0.78;

export const headGeometry = new THREE.SphereGeometry(0.48, 32, 24);
export const head = new THREE.Mesh(headGeometry, shellMaterial);
head.position.y = 1.92;

export const visorGeometry = new THREE.BoxGeometry(0.65, 0.22, 0.14);
export const visor = new THREE.Mesh(visorGeometry, jointMaterial);
visor.position.set(0, 1.92, 0.43);

export const eyeGeometry = new THREE.SphereGeometry(0.07, 16, 12);
export const leftEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
export const rightEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
leftEye.position.set(-0.18, 1.93, 0.52);
rightEye.position.set(0.18, 1.93, 0.52);

export const armGeometry = new THREE.CylinderGeometry(0.13, 0.18, 0.8, 16);
export const leftArm = new THREE.Mesh(armGeometry, jointMaterial);
export const rightArm = new THREE.Mesh(armGeometry, jointMaterial);
leftArm.position.set(-0.84, 0.8, 0);
rightArm.position.set(0.84, 0.8, 0);
leftArm.rotation.z = -0.4;
rightArm.rotation.z = 0.4;

export const handGeometry = new THREE.SphereGeometry(0.23, 20, 16);
export const leftHand = new THREE.Mesh(handGeometry, shellMaterial);
export const rightHand = new THREE.Mesh(handGeometry, shellMaterial);
leftHand.position.set(-1.01, 0.3, 0);
rightHand.position.set(1.01, 0.3, 0);

export const legGeometry = new THREE.CylinderGeometry(0.17, 0.2, 0.6, 16);
export const leftLeg = new THREE.Mesh(legGeometry, jointMaterial);
export const rightLeg = new THREE.Mesh(legGeometry, jointMaterial);
leftLeg.position.set(-0.34, -0.1, 0);
rightLeg.position.set(0.34, -0.1, 0);

export const footGeometry = new THREE.BoxGeometry(0.48, 0.22, 0.65);
export const leftFoot = new THREE.Mesh(footGeometry, shellMaterial);
export const rightFoot = new THREE.Mesh(footGeometry, shellMaterial);
leftFoot.position.set(-0.34, -0.5, 0.16);
rightFoot.position.set(0.34, -0.5, 0.16);

export const badgeGeometry = new THREE.CircleGeometry(0.2, 32);
export const badge = new THREE.Mesh(badgeGeometry, eyeMaterial);
badge.position.set(0, 0.92, 0.66);

export const character = new THREE.Group();
character.add(body);
character.add(head);
character.add(visor);
character.add(leftEye);
character.add(rightEye);
character.add(leftArm);
character.add(rightArm);
character.add(leftHand);
character.add(rightHand);
character.add(leftLeg);
character.add(rightLeg);
character.add(leftFoot);
character.add(rightFoot);
character.add(badge);
character.traverse(object => {
  if (object.isMesh) {
    object.castShadow = true;
    object.receiveShadow = true;
  }
});
