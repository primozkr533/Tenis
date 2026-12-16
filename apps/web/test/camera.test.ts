import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COURT } from '@swing/shared';
import { cameraParams, playerCameraPose } from '../src/game3d/renderer';

function project(side: 0 | 1, p: THREE.Vector3, aspect = 16 / 9) {
  const prm = cameraParams('standard', aspect);
  const pose = playerCameraPose(side, 0, 0, prm);
  const cam = new THREE.PerspectiveCamera(prm.fov, aspect, 0.1, 500);
  cam.position.copy(pose.pos);
  cam.lookAt(pose.look);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return p.clone().project(cam);
}

describe('player cameras', () => {
  it('sit behind each player and look over the net', () => {
    const p0 = playerCameraPose(0, 0, 0, cameraParams('standard', 16 / 9));
    const p1 = playerCameraPose(1, 0, 0, cameraParams('standard', 16 / 9));
    expect(p0.pos.z).toBeGreaterThan(COURT.halfLength);
    expect(p1.pos.z).toBeLessThan(-COURT.halfLength);
    expect(p0.look.z).toBeLessThan(p0.pos.z);
    expect(p1.look.z).toBeGreaterThan(p1.pos.z);
  });

  it('mirror correctly in split-screen: world +x is right for side 0 and left for side 1', () => {
    const pt = new THREE.Vector3(3, 0, 0);
    expect(project(0, pt, 0.9).x).toBeGreaterThan(0);
    expect(project(1, pt, 0.9).x).toBeLessThan(0);
  });

  it('keep the own player, the net and the far baseline in view for every preset and split aspect', () => {
    for (const preset of ['standard', 'high', 'close', 'beginner'] as const) {
      for (const aspect of [16 / 9, 0.89]) {
        const prm = cameraParams(preset, aspect);
        const pose = playerCameraPose(0, 0, 0, prm);
        const cam = new THREE.PerspectiveCamera(prm.fov, aspect, 0.1, 500);
        cam.position.copy(pose.pos);
        cam.lookAt(pose.look);
        cam.updateMatrixWorld();
        const inView = (v: THREE.Vector3) => {
          const q = v.clone().project(cam);
          return Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1 && q.z < 1;
        };
        expect(inView(new THREE.Vector3(0, 1.0, COURT.halfLength + 0.5)), `${preset} own player`).toBe(true);
        expect(inView(new THREE.Vector3(0, 0.9, 0)), `${preset} net`).toBe(true);
        expect(inView(new THREE.Vector3(0, 0, -COURT.halfLength)), `${preset} far baseline`).toBe(true);
        expect(inView(new THREE.Vector3(0, 1.8, -COURT.halfLength - 1)), `${preset} opponent head`).toBe(true);
      }
    }
  });
});
