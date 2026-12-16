import * as THREE from 'three';
import { COURT, netHeightAt, type CourtDef } from '@swing/shared';
import type { Quality } from './quality';

/**
 * Builds one of the four original venues procedurally: playing surface with correct ITF geometry,
 * net, stadium tiers, animated instanced crowd, lighting, sky and venue-specific dressing.
 */

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

function noise(g: CanvasRenderingContext2D, w: number, h: number, base: string, amount: number, size = 1, count = 0.5): void {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const n = Math.floor(w * h * count * 0.02);
  for (let i = 0; i < n; i++) {
    const v = Math.random();
    g.fillStyle = v > 0.5 ? `rgba(255,255,255,${(v - 0.5) * amount})` : `rgba(0,0,0,${(0.5 - v) * amount})`;
    g.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
}

function surfaceTexture(def: CourtDef, inner: boolean): THREE.CanvasTexture {
  const c = inner ? def.palette.surface : def.palette.surround;
  switch (def.id) {
    case 'clay':
      return canvasTex(512, 512, (g) => {
        noise(g, 512, 512, c, 0.22, 2, 3);
        for (let i = 0; i < 160; i++) {
          g.strokeStyle = `rgba(90,30,10,${Math.random() * 0.12})`;
          g.lineWidth = 1 + Math.random() * 3;
          g.beginPath();
          const x = Math.random() * 512;
          const y = Math.random() * 512;
          g.moveTo(x, y);
          g.quadraticCurveTo(x + 30, y + Math.random() * 20, x + 60 + Math.random() * 40, y + Math.random() * 10);
          g.stroke();
        }
      }, [6, 12]);
    case 'grass':
      return canvasTex(256, 512, (g) => {
        // Mowing stripes across the court.
        for (let i = 0; i < 8; i++) {
          g.fillStyle = i % 2 ? c : new THREE.Color(c).offsetHSL(0, 0.02, 0.05).getStyle();
          g.fillRect(0, i * 64, 256, 64);
        }
        for (let i = 0; i < 9000; i++) {
          g.fillStyle = `rgba(${Math.random() > 0.5 ? '230,255,200' : '10,40,0'},${Math.random() * 0.08})`;
          g.fillRect(Math.random() * 256, Math.random() * 512, 1, 3);
        }
      }, [1, 3]);
    default:
      return canvasTex(256, 256, (g) => noise(g, 256, 256, c, 0.08, 1, 2), [16, 32]);
  }
}

/** Wear patches (clay/grass baselines) as a separate decal layer. */
function wearTexture(def: CourtDef): THREE.CanvasTexture | null {
  if (def.id !== 'grass' && def.id !== 'clay') return null;
  return canvasTex(256, 512, (g) => {
    g.clearRect(0, 0, 256, 512);
    const col = def.id === 'grass' ? '180,150,90' : '150,60,30';
    for (const y of [40, 472]) {
      const grd = g.createRadialGradient(128, y, 4, 128, y, 70);
      grd.addColorStop(0, `rgba(${col},0.55)`);
      grd.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = grd;
      g.beginPath();
      g.ellipse(128, y, 90, 34, 0, 0, Math.PI * 2);
      g.fill();
    }
  });
}

function netTexture(): THREE.CanvasTexture {
  return canvasTex(64, 64, (g) => {
    g.clearRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(20,20,24,0.95)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, 64, 64);
  }, [140, 10]);
}

export function boardTexture(text: string, sub: string, accent: string, bg = '#0a1030'): THREE.CanvasTexture {
  return canvasTex(1024, 128, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 1024, 128);
    g.fillStyle = accent;
    g.fillRect(0, 118, 1024, 10);
    g.font = 'italic 800 78px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillStyle = '#ffffff';
    g.textBaseline = 'middle';
    g.fillText(text, 36, 62);
    const w = g.measureText(text).width;
    g.font = '600 44px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.fillStyle = accent;
    g.fillText(sub, 36 + w + 34, 66);
  });
}

export interface Venue {
  group: THREE.Group;
  update(t: number, excitement: number): void;
  sun: THREE.DirectionalLight;
  dispose(): void;
}

export function buildVenue(def: CourtDef, quality: Quality): Venue {
  const group = new THREE.Group();
  group.name = `venue-${def.id}`;
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => {
    disposables.push(x);
    return x;
  };
  const night = def.time === 'night';
  const L = COURT.halfLength;

  // ---- Surfaces ---------------------------------------------------------------------------------
  const outerW = 2 * (COURT.doublesHalfWidth + COURT.runoffSide);
  const outerL = 2 * (L + COURT.runoffBehind);
  const outerMat = track(new THREE.MeshStandardMaterial({ map: surfaceTexture(def, false), roughness: def.id === 'hard' || def.id === 'night' ? 0.55 : 0.95 }));
  const outer = new THREE.Mesh(track(new THREE.PlaneGeometry(outerW + 10, outerL + 10)), outerMat);
  outer.rotation.x = -Math.PI / 2;
  outer.receiveShadow = true;
  group.add(outer);
  if (def.id === 'hard' || def.id === 'night') {
    const innerMat = track(new THREE.MeshStandardMaterial({ map: surfaceTexture(def, true), roughness: 0.5, metalness: 0 }));
    const inner = new THREE.Mesh(track(new THREE.PlaneGeometry(2 * COURT.doublesHalfWidth + 0.6, 2 * L + 1.2)), innerMat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.001;
    inner.receiveShadow = true;
    group.add(inner);
  }
  const wear = wearTexture(def);
  if (wear) {
    const wm = new THREE.Mesh(track(new THREE.PlaneGeometry(2 * COURT.singlesHalfWidth + 2, 2 * L + 3)), track(new THREE.MeshBasicMaterial({ map: wear, transparent: true, depthWrite: false })));
    wm.rotation.x = -Math.PI / 2;
    wm.position.y = 0.0015;
    group.add(wm);
  }

  // ---- Lines (ITF): 5 cm wide, baselines 10 cm -------------------------------------------------
  const lineMat = track(new THREE.MeshStandardMaterial({ color: def.palette.lines, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }));
  const lines = new THREE.Group();
  const line = (x0: number, z0: number, x1: number, z1: number, w = 0.05) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const m = new THREE.Mesh(track(new THREE.PlaneGeometry(x0 === x1 ? w : len + w, z0 === z1 ? w : len + w)), lineMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((x0 + x1) / 2, 0.003, (z0 + z1) / 2);
    m.receiveShadow = true;
    lines.add(m);
  };
  const sw = COURT.singlesHalfWidth;
  const dw = COURT.doublesHalfWidth;
  const sv = COURT.serviceLineFromNet;
  for (const s of [-1, 1]) {
    line(-dw, s * L, dw, s * L, 0.1); // baselines
    line(s * sw, -L, s * sw, L); // singles sidelines
    line(s * dw, -L, s * dw, L); // doubles sidelines
    line(-sw, s * sv, sw, s * sv); // service lines
    line(0, s * L, 0, s * (L - 0.1), 0.05); // centre marks
  }
  line(0, -sv, 0, sv); // centre service line
  group.add(lines);

  // ---- Net ------------------------------------------------------------------------------------
  const postX = 6.4;
  const netGeo = new THREE.PlaneGeometry(postX * 2, 1, 64, 1);
  const pos = netGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const top = pos.getY(i) > 0;
    const h = Math.abs(x) <= COURT.netPostX ? netHeightAt(x) : 1.07;
    pos.setY(i, top ? h : 0.0);
  }
  pos.needsUpdate = true;
  netGeo.computeVertexNormals();
  const netMesh = new THREE.Mesh(track(netGeo), track(new THREE.MeshStandardMaterial({ map: netTexture(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, color: '#222', roughness: 0.9 })));
  netMesh.castShadow = quality !== 'low';
  group.add(netMesh);
  // Tape.
  const tapePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 64; i++) {
    const x = -postX + (i / 64) * postX * 2;
    tapePts.push(new THREE.Vector3(x, (Math.abs(x) <= COURT.netPostX ? netHeightAt(x) : 1.07) - 0.025, 0));
  }
  const tape = new THREE.Mesh(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tapePts), 64, 0.028, 6)), track(new THREE.MeshStandardMaterial({ color: '#f8f8f8', roughness: 0.5 })));
  tape.castShadow = true;
  group.add(tape);
  const postMat = track(new THREE.MeshStandardMaterial({ color: night ? '#1b2a5e' : '#1d2b4f', roughness: 0.4, metalness: 0.5 }));
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.04, 0.045, 1.1, 12)), postMat);
    post.position.set(s * postX, 0.55, 0);
    post.castShadow = true;
    group.add(post);
    const stick = new THREE.Mesh(track(new THREE.CylinderGeometry(0.02, 0.02, 1.07, 8)), track(new THREE.MeshStandardMaterial({ color: '#ffffff' })));
    stick.position.set(s * COURT.netPostX, 0.535, 0);
    group.add(stick);
  }

  // ---- Umpire chair ---------------------------------------------------------------------------
  const chair = new THREE.Group();
  const frameMat = track(new THREE.MeshStandardMaterial({ color: night ? '#26346e' : '#1d2b4f', roughness: 0.45, metalness: 0.4 }));
  const accentMat = track(new THREE.MeshStandardMaterial({ color: night ? '#c6ff3d' : def.palette.accent, roughness: 0.6 }));
  const legGeo = track(new THREE.CylinderGeometry(0.035, 0.045, 1.9, 8));
  for (const [lx, lz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]] as const) {
    const leg = new THREE.Mesh(legGeo, frameMat);
    leg.position.set(lx, 0.95, lz);
    chair.add(leg);
  }
  const rungGeo = track(new THREE.BoxGeometry(0.04, 0.04, 0.6));
  for (let r = 0; r < 5; r++) {
    const rung = new THREE.Mesh(rungGeo, frameMat);
    rung.position.set(-0.3, 0.3 + r * 0.33, 0);
    chair.add(rung);
  }
  const platform = new THREE.Mesh(track(new THREE.BoxGeometry(0.8, 0.08, 0.8)), frameMat);
  platform.position.y = 1.92;
  chair.add(platform);
  const seat = new THREE.Mesh(track(new THREE.BoxGeometry(0.55, 0.1, 0.5)), accentMat);
  seat.position.set(0.05, 2.15, 0);
  chair.add(seat);
  const back = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.55, 0.5)), accentMat);
  back.position.set(0.32, 2.45, 0);
  chair.add(back);
  // Seated umpire (generic, faceless figure in a dark blazer), facing the court.
  const blazer = track(new THREE.MeshStandardMaterial({ color: '#202634', roughness: 0.8 }));
  const torso = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.17, 0.35, 4, 8)), blazer);
  torso.position.set(0.08, 2.55, 0);
  chair.add(torso);
  const head = new THREE.Mesh(track(new THREE.SphereGeometry(0.11, 12, 10)), track(new THREE.MeshStandardMaterial({ color: '#c99a76', roughness: 0.7 })));
  head.position.set(0.06, 2.95, 0);
  chair.add(head);
  const cap = new THREE.Mesh(track(new THREE.SphereGeometry(0.115, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2)), accentMat);
  cap.position.copy(head.position).y += 0.02;
  chair.add(cap);
  const thighs = new THREE.Mesh(track(new THREE.BoxGeometry(0.4, 0.14, 0.32)), track(new THREE.MeshStandardMaterial({ color: '#cfd3dc', roughness: 0.8 })));
  thighs.position.set(-0.12, 2.25, 0);
  chair.add(thighs);
  chair.position.set(postX + 1.3, 0, 0);
  chair.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  group.add(chair);

  // ---- Stadium --------------------------------------------------------------------------------
  const standMat = track(new THREE.MeshStandardMaterial({ color: night ? '#0a1030' : def.id === 'clay' ? '#d8c3a5' : def.id === 'grass' ? '#2c3e2e' : '#1a2556', roughness: 0.85 }));
  const seatColors = night ? ['#1d2a66', '#24337a'] : def.id === 'clay' ? ['#7a2f1d', '#2f6b4f'] : def.id === 'grass' ? ['#3a1f55', '#2b4a2f'] : ['#173a9c', '#122c78'];
  const tiers = quality === 'compat' ? 4 : 9;
  const crowdSeats: THREE.Vector3[] = [];
  const crowdFacing: number[] = [];
  const wallH = 1.2;
  const boards: THREE.Mesh[] = [];
  // Sides: [center position, length, facing yaw]
  const sideDefs: { cx: number; cz: number; len: number; yaw: number }[] = [
    { cx: 0, cz: -(L + COURT.runoffBehind + 0.6), len: outerW + 8, yaw: 0 },
    { cx: 0, cz: L + COURT.runoffBehind + 0.6, len: outerW + 8, yaw: Math.PI },
    { cx: -(outerW / 2 + 0.6), cz: 0, len: outerL + 2, yaw: Math.PI / 2 },
    { cx: outerW / 2 + 0.6, cz: 0, len: outerL + 2, yaw: -Math.PI / 2 },
  ];
  const boardTex = track(boardTexture('SWING TENNIS', `${def.name.toUpperCase()}  ·  ${def.location.toUpperCase()}`, def.palette.accent === '#4a2a6b' ? '#c6ff3d' : def.palette.accent));
  boardTex.wrapS = THREE.RepeatWrapping;
  const boardMat = track(new THREE.MeshStandardMaterial({ map: boardTex, emissive: new THREE.Color('#ffffff'), emissiveMap: boardTex, emissiveIntensity: night ? 0.9 : 0.35, roughness: 0.5 }));
  for (const sd of sideDefs) {
    const side = new THREE.Group();
    side.position.set(sd.cx, 0, sd.cz);
    side.rotation.y = sd.yaw;
    // Advertising wall facing the court (local +z toward the court after rotation).
    const wall = new THREE.Mesh(track(new THREE.PlaneGeometry(sd.len, wallH)), boardMat.clone());
    (wall.material as THREE.MeshStandardMaterial).map = boardTex.clone();
    (wall.material as THREE.MeshStandardMaterial).map!.repeat.set(Math.max(1, Math.round(sd.len / 9)), 1);
    (wall.material as THREE.MeshStandardMaterial).map!.needsUpdate = true;
    (wall.material as THREE.MeshStandardMaterial).emissiveMap = (wall.material as THREE.MeshStandardMaterial).map;
    track(wall.material as THREE.Material);
    wall.position.set(0, wallH / 2, 0);
    side.add(wall);
    boards.push(wall);
    for (let t = 0; t < tiers; t++) {
      const depth = 0.85;
      const rise = 0.5;
      const step = new THREE.Mesh(track(new THREE.BoxGeometry(sd.len + t * 1.6, rise, depth)), standMat);
      step.position.set(0, wallH + rise / 2 + t * rise, -(0.6 + t * depth));
      step.receiveShadow = quality === 'high';
      side.add(step);
      const seatStrip = new THREE.Mesh(track(new THREE.BoxGeometry(sd.len + t * 1.6, 0.06, 0.4)), track(new THREE.MeshStandardMaterial({ color: seatColors[t % 2], roughness: 0.7 })));
      seatStrip.position.set(0, wallH + rise + t * rise + 0.03, -(0.75 + t * depth));
      side.add(seatStrip);
      // Seats for spectators.
      const n = Math.floor((sd.len + t * 1.6) / 0.62);
      for (let i = 0; i < n; i++) {
        const lx = -((sd.len + t * 1.6) / 2) + 0.31 + i * 0.62;
        const p = new THREE.Vector3(lx, wallH + rise + t * rise + 0.03, -(0.75 + t * depth));
        side.updateMatrixWorld(true);
        crowdSeats.push(p.applyMatrix4(side.matrixWorld));
        crowdFacing.push(sd.yaw);
      }
    }
    group.add(side);
  }
  // Corner fill blocks so the bowl looks closed.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const block = new THREE.Mesh(track(new THREE.BoxGeometry(9, wallH + tiers * 0.5, 9)), standMat);
      block.position.set(sx * (outerW / 2 + 4.5), (wallH + tiers * 0.5) / 2, sz * (outerL / 2 + 4.5));
      group.add(block);
    }
  }

  // ---- Crowd: instanced, animated in the vertex shader ----------------------------------------
  const crowdTarget = quality === 'high' ? 1 : quality === 'medium' ? 0.55 : quality === 'low' ? 0.3 : 0;
  let crowdMat: THREE.MeshStandardMaterial | null = null;
  const timeUniform = { value: 0 };
  const exciteUniform = { value: 0 };
  if (crowdTarget > 0) {
    const bodyGeo = new THREE.CapsuleGeometry(0.17, 0.32, 3, 8);
    bodyGeo.translate(0, 0.33, 0);
    const headGeo = new THREE.SphereGeometry(0.11, 8, 6);
    headGeo.translate(0, 0.72, 0);
    const merged = mergeGeos([bodyGeo, headGeo]);
    track(merged);
    crowdMat = track(new THREE.MeshStandardMaterial({ roughness: 0.9 }));
    crowdMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uExcite = exciteUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uExcite;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float seed = float(gl_InstanceID) * 12.9898;
           float ph = fract(sin(seed) * 43758.5453) * 6.2831;
           float idle = sin(uTime * (0.8 + fract(seed) * 0.6) + ph) * 0.025;
           float cheer = max(0.0, sin(uTime * 9.0 + ph)) * 0.22 * uExcite * step(0.35, fract(seed * 0.37));
           transformed.y += idle + cheer;
           transformed.x += sin(uTime * 0.7 + ph) * 0.02;`,
        );
    };
    const selected = crowdSeats.filter((_, i) => (i * 0.6180339) % 1 < crowdTarget);
    const inst = new THREE.InstancedMesh(merged, crowdMat, selected.length);
    const palette = ['#f4f4f4', '#1d1d24', '#c6ff3d', '#3d8bff', '#ff8a2b', '#e0405a', '#2a9d8f', '#f2c14e', '#7a3cff', '#ffffff', '#264653', '#e76f51'];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    selected.forEach((p, i) => {
      const yaw = crowdFacing[crowdSeats.indexOf(p)] ?? 0;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      const s = 0.9 + ((i * 7919) % 100) / 400;
      m4.compose(p, q, new THREE.Vector3(s, s, s));
      inst.setMatrixAt(i, m4);
      inst.setColorAt(i, c.set(palette[(i * 31) % palette.length]!));
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.frustumCulled = false;
    group.add(inst);
  }

  // ---- Sky & surroundings -----------------------------------------------------------------------
  const skyMat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { top: { value: new THREE.Color(def.palette.sky) }, bottom: { value: new THREE.Color(def.palette.skyHorizon) }, night: { value: night ? 1 : 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform float night; varying vec3 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){ float t = smoothstep(-0.05, 0.6, vP.y); vec3 c = mix(bottom, top, t);
        if (night > 0.5) { vec2 g = floor(vP.xz * 300.0 / (vP.y + 1.2)); float s = step(0.997, h(g)) * smoothstep(0.1, 0.5, vP.y); c += vec3(s); }
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  const sky = new THREE.Mesh(track(new THREE.SphereGeometry(400, 32, 16)), skyMat);
  group.add(sky);
  group.add(dressing(def, track));

  // ---- Lighting -------------------------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(night ? '#3b4f9a' : '#dfeeff', night ? '#0b0f22' : def.id === 'clay' ? '#a05a3a' : '#506a3a', night ? 0.6 : 0.85);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(night ? '#e8f1ff' : def.time === 'golden' ? '#ffe1b0' : '#fff6e6', night ? 1.7 : 2.6);
  sun.position.set(night ? 4 : -14, 28, night ? 6 : 10);
  sun.target.position.set(0, 0, 0);
  group.add(sun, sun.target);
  if (quality === 'high' || quality === 'medium') {
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
    const cam = sun.shadow.camera;
    cam.left = -10;
    cam.right = 10;
    cam.top = 18;
    cam.bottom = -18;
    cam.near = 5;
    cam.far = 70;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
  }
  if (night) {
    // Floodlight rigs with emissive lamp heads (visual) and a few real lights (performance-aware).
    const lampMat = track(new THREE.MeshBasicMaterial({ color: '#f2f8ff' }));
    const rigMat = track(new THREE.MeshStandardMaterial({ color: '#141b3a', metalness: 0.7, roughness: 0.4 }));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 0, 1]) {
        const rig = new THREE.Group();
        const bar = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 0.3, 5)), rigMat);
        rig.add(bar);
        for (let k = -2; k <= 2; k++) {
          const lamp = new THREE.Mesh(track(new THREE.BoxGeometry(0.5, 0.15, 0.6)), lampMat);
          lamp.position.set(0, -0.2, k * 0.95);
          rig.add(lamp);
        }
        rig.position.set(sx * 14, 18, sz * 13);
        group.add(rig);
      }
    }
    if (quality !== 'low' && quality !== 'compat') {
      for (const sz of [-1, 1]) {
        const spot = new THREE.SpotLight('#cfe2ff', 260, 60, 0.6, 0.6, 1.4);
        spot.position.set(0, 20, sz * 16);
        spot.target.position.set(0, 0, sz * 4);
        group.add(spot, spot.target);
      }
    }
    // LED ribbon around the upper tier.
    const ribbonTex = boardTexture('SWING TENNIS', 'NEON PAVILION  ·  NIGHT SESSION', '#c6ff3d', '#050a1c');
    ribbonTex.wrapS = THREE.RepeatWrapping;
    ribbonTex.repeat.set(6, 1);
    track(ribbonTex);
    const ribbon = new THREE.Mesh(track(new THREE.CylinderGeometry(30, 30, 1.2, 64, 1, true)), track(new THREE.MeshBasicMaterial({ map: ribbonTex, side: THREE.BackSide })));
    ribbon.position.y = wallH + tiers * 0.5 + 1.4;
    ribbon.scale.set(0.62, 1, 1.05);
    ribbon.name = 'ledRibbon';
    group.add(ribbon);
    // Roof ring.
    const roof = new THREE.Mesh(track(new THREE.TorusGeometry(31, 1.2, 8, 64)), rigMat);
    roof.rotation.x = Math.PI / 2;
    roof.position.y = 21;
    roof.scale.set(0.62, 1.05, 1);
    group.add(roof);
  }

  return {
    group,
    sun,
    update(t: number, excitement: number) {
      timeUniform.value = t;
      exciteUniform.value += (excitement - exciteUniform.value) * 0.05;
      const ribbon = group.getObjectByName('ledRibbon') as THREE.Mesh | undefined;
      if (ribbon) ((ribbon.material as THREE.MeshBasicMaterial).map as THREE.Texture).offset.x = (t * 0.02) % 1;
      for (const b of boards) {
        const m = b.material as THREE.MeshStandardMaterial;
        if (m.map) m.map.offset.x = (t * 0.01) % 1;
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Minimal merge (position/normal/index) to avoid pulling in BufferGeometryUtils for one use.
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = nonIndexed.reduce((n, g) => n + g.attributes.position!.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  let o = 0;
  for (const g of nonIndexed) {
    pos.set(g.attributes.position!.array as Float32Array, o * 3);
    nor.set(g.attributes.normal!.array as Float32Array, o * 3);
    o += g.attributes.position!.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

/** Venue-specific scenery beyond the stands. */
function dressing(def: CourtDef, track: <T extends { dispose(): void }>(x: T) => T): THREE.Group {
  const g = new THREE.Group();
  const rand = (() => {
    let s = 7;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  })();
  if (def.id === 'clay') {
    // Mediterranean: terracotta walls, cypress trees, distant hills.
    const cypMat = track(new THREE.MeshStandardMaterial({ color: '#2d4a2b', roughness: 0.95 }));
    const cyp = track(new THREE.ConeGeometry(1.1, 9, 8));
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const m = new THREE.Mesh(cyp, cypMat);
      m.position.set(Math.cos(a) * (34 + rand() * 6), 4.5 + 5, Math.sin(a) * (42 + rand() * 6));
      m.scale.setScalar(0.8 + rand() * 0.6);
      g.add(m);
    }
    const hillMat = track(new THREE.MeshStandardMaterial({ color: '#c9a27a', roughness: 1 }));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const h = new THREE.Mesh(track(new THREE.SphereGeometry(30, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2)), hillMat);
      h.position.set(Math.cos(a) * 140, -6, Math.sin(a) * 140);
      h.scale.set(2, 0.5 + rand() * 0.4, 1.4);
      g.add(h);
    }
  } else if (def.id === 'grass') {
    const leaf = track(new THREE.MeshStandardMaterial({ color: '#2f5a2a', roughness: 1 }));
    const trunk = track(new THREE.MeshStandardMaterial({ color: '#4b3621', roughness: 1 }));
    const crown = track(new THREE.IcosahedronGeometry(3.2, 1));
    const stem = track(new THREE.CylinderGeometry(0.3, 0.4, 4, 6));
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const r = 38 + rand() * 14;
      const t = new THREE.Group();
      const s = new THREE.Mesh(stem, trunk);
      s.position.y = 2;
      const c = new THREE.Mesh(crown, leaf);
      c.position.y = 6;
      c.scale.set(1, 1.15, 1);
      t.add(s, c);
      t.position.set(Math.cos(a) * r * 0.8, 0, Math.sin(a) * r);
      t.scale.setScalar(0.9 + rand() * 0.7);
      g.add(t);
    }
    // Ivy-green clubhouse.
    const house = new THREE.Mesh(track(new THREE.BoxGeometry(40, 12, 10)), track(new THREE.MeshStandardMaterial({ color: '#2b4a2f', roughness: 0.9 })));
    house.position.set(0, 6, -36);
    g.add(house);
  } else if (def.id === 'hard') {
    // Harbour city skyline.
    const mats = ['#9fb7d9', '#7f9cc8', '#b8c9e3', '#6f8fbf'].map((c) => track(new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.2 })));
    const box = track(new THREE.BoxGeometry(1, 1, 1));
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2;
      const r = 90 + rand() * 50;
      const h = 15 + rand() * 50;
      const b = new THREE.Mesh(box, mats[i % mats.length]!);
      b.scale.set(8 + rand() * 10, h, 8 + rand() * 10);
      b.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
      g.add(b);
    }
  }
  return g;
}
