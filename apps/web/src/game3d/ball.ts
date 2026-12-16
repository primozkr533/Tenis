import * as THREE from 'three';

/**
 * High-visibility tennis ball: emissive felt-yellow core, dark outline shell, contact shadow on the court,
 * optional motion trail and a predicted-bounce ring. The ball keeps a minimum apparent screen size so it
 * stays readable from several metres away on a TV.
 */
export class BallView {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh;
  private outline: THREE.Mesh;
  private shadow: THREE.Mesh;
  private trail: THREE.Mesh;
  private trailPts: THREE.Vector3[] = [];
  private trailGeo: THREE.BufferGeometry;
  readonly marker: THREE.Mesh;
  private targetRing: THREE.Mesh;
  trailEnabled = true;
  private readonly radius = 0.0335;

  constructor() {
    const tex = (() => {
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 64;
      const g = cv.getContext('2d')!;
      g.fillStyle = '#d9ff3a';
      g.fillRect(0, 0, 128, 64);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 5;
      g.beginPath();
      for (let x = 0; x <= 128; x += 2) {
        const y = 32 + Math.sin((x / 128) * Math.PI * 2) * 18;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshStandardMaterial({ map: tex, emissive: new THREE.Color('#c8ff1a'), emissiveIntensity: 0.55, roughness: 0.75 }),
    );
    this.mesh.castShadow = true;
    this.outline = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: '#0b1023', side: THREE.BackSide }));
    this.outline.scale.setScalar(1.18);
    this.mesh.add(this.outline);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.45, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 2;
    this.trailGeo = new THREE.BufferGeometry();
    this.trail = new THREE.Mesh(this.trailGeo, new THREE.MeshBasicMaterial({ color: '#e8ff7a', transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide, vertexColors: true }));
    this.trail.frustumCulled = false;
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.24, 32), new THREE.MeshBasicMaterial({ color: '#c6ff3d', transparent: true, opacity: 0.0, depthWrite: false }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.y = 0.006;
    this.targetRing = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.3, 48), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }));
    this.targetRing.rotation.x = -Math.PI / 2;
    this.targetRing.position.y = 0.007;
    this.group.add(this.mesh, this.shadow, this.trail, this.marker, this.targetRing);
  }

  setTarget(t: { x: number; z: number; r: number } | null): void {
    const m = this.targetRing.material as THREE.MeshBasicMaterial;
    if (!t) {
      m.opacity = 0;
      return;
    }
    this.targetRing.position.set(t.x, 0.007, t.z);
    this.targetRing.scale.setScalar(t.r / 1.2);
    m.opacity = 0.75;
  }

  /**
   * @param cameras the cameras that will render this frame; the visual radius uses the nearest one so
   * the ball never shrinks below ~`minPixels` on screen.
   */
  update(p: THREE.Vector3, visible: boolean, cameras: THREE.PerspectiveCamera[], viewportHeightPx: number, landing: [number, number] | null, showMarker: boolean, t: number): void {
    this.mesh.visible = visible;
    this.shadow.visible = visible;
    this.mesh.position.copy(p);
    let r = this.radius * 1.35;
    const minPixels = Math.max(7, viewportHeightPx / 95);
    for (const cam of cameras) {
      const d = cam.position.distanceTo(p);
      const worldPerPixel = (2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / viewportHeightPx;
      r = Math.max(r, (minPixels / 2) * worldPerPixel);
    }
    this.mesh.scale.setScalar(r);
    this.mesh.rotation.x += 0.3;
    this.shadow.position.set(p.x, 0.005, p.z);
    const h = Math.max(0, p.y);
    this.shadow.scale.setScalar(r * (1.1 + h * 0.15));
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.12, 0.5 - h * 0.05);

    // Trail
    if (visible && this.trailEnabled) {
      this.trailPts.push(p.clone());
      if (this.trailPts.length > 14) this.trailPts.shift();
    } else this.trailPts.length = 0;
    this.buildTrail(r * 0.9, cameras[0]);

    const mm = this.marker.material as THREE.MeshBasicMaterial;
    if (landing && showMarker && visible) {
      this.marker.position.set(landing[0], 0.006, landing[1]);
      mm.opacity = 0.55 + Math.sin(t * 10) * 0.2;
      this.marker.scale.setScalar(1 + Math.sin(t * 10) * 0.08);
    } else mm.opacity = Math.max(0, mm.opacity - 0.08);
  }

  private buildTrail(width: number, cam?: THREE.Camera): void {
    const pts = this.trailPts;
    if (pts.length < 2 || !cam) {
      this.trail.visible = false;
      return;
    }
    this.trail.visible = true;
    const pos = new Float32Array(pts.length * 2 * 3);
    const col = new Float32Array(pts.length * 2 * 3);
    const idx: number[] = [];
    const camPos = cam.position;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const next = pts[Math.min(i + 1, pts.length - 1)]!;
      const prev = pts[Math.max(i - 1, 0)]!;
      const dir = next.clone().sub(prev).normalize();
      const view = p.clone().sub(camPos).normalize();
      const side = dir.clone().cross(view).normalize().multiplyScalar(width * (i / pts.length));
      pos.set([p.x + side.x, p.y + side.y, p.z + side.z, p.x - side.x, p.y - side.y, p.z - side.z], i * 6);
      const a = i / pts.length;
      col.set([a, a, a * 0.6, a, a, a * 0.6], i * 6);
      if (i < pts.length - 1) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.trailGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.trailGeo.setIndex(idx);
  }
}
