// The 3D sky: a twinkling starfield over a shader nebula, where every project is a glowing star you can tap.
// Light on purpose: no post-processing, pixel ratio capped, paused when hidden, still when reduced motion is on.
import * as THREE from 'three';

const COLORS = { shipped: 0x6fd3a1, building: 0xffb06a, research: 0x7fb7ff, idea: 0xc9a0ff };

// A bloom-like star: hot core, wide soft halo and four thin diffraction spikes, drawn once to a canvas.
function starTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), m = S / 2;
  const halo = g.createRadialGradient(m, m, 0, m, m, m);
  [[0, 1], [0.06, 0.9], [0.14, 0.45], [0.3, 0.14], [0.6, 0.03], [1, 0]].forEach(([o, a]) => halo.addColorStop(o, `rgba(255,255,255,${a})`));
  g.fillStyle = halo; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[S, 3], [3, S], [S * 0.55, 2], [2, S * 0.55]]) {
    const lg = w > h ? g.createLinearGradient(m - w / 2, 0, m + w / 2, 0) : g.createLinearGradient(0, m - h / 2, 0, m + h / 2);
    lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.5, 'rgba(255,255,255,.55)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg; g.fillRect(m - w / 2, m - h / 2, w, h);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const NEBULA_FRAG = /* glsl */ `
  uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }
  void main() {
    vec2 p = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0) * 2.4;
    float t = uTime * 0.012;
    vec2 q = vec2(fbm(p + t), fbm(p - t + 3.3));
    float n = fbm(p * 1.3 + q * 1.6);
    float band = exp(-pow((p.y + p.x * 0.35 + 0.1) * 1.3, 2.0));       // a diagonal Milky-Way-like band
    float d = smoothstep(0.25, 0.85, n) * (0.5 + band * 1.4);
    vec3 col = mix(vec3(0.16, 0.10, 0.36), vec3(0.08, 0.22, 0.42), q.x);
    col = mix(col, vec3(0.55, 0.28, 0.42), smoothstep(0.6, 0.95, n) * band);
    gl_FragColor = vec4(col * d * 1.6, min(d, 0.9));
  }`;

const STAR_VERT = /* glsl */ `
  attribute float aSize; attribute float aPhase; attribute vec3 color;
  uniform float uTime; uniform float uPx; varying vec3 vColor; varying float vTw;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vTw = 0.65 + 0.35 * sin(uTime * (0.6 + aPhase * 0.25) + aPhase * 6.28);
    vColor = color;
    gl_PointSize = aSize * uPx * (60.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const STAR_FRAG = /* glsl */ `
  varying vec3 vColor; varying float vTw;
  void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = exp(-d * d * 6.0) * vTw; if (a < 0.01) discard; gl_FragColor = vec4(vColor * a, a); }`;

export function startSky(canvas, projects, { onPick, label, statusName }) {
  const probe = document.createElement('canvas');
  if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) return null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'low-power' });
  const px = Math.min(devicePixelRatio, innerWidth < 640 ? 1.5 : 1.75);
  renderer.setPixelRatio(px);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);
  camera.position.set(0, 0, 34);
  const world = new THREE.Group(); scene.add(world);
  const tex = starTexture();
  const rand = mulberry(7);
  const uniforms = { uTime: { value: 0 }, uPx: { value: px }, uRes: { value: new THREE.Vector2(1, 1) } };

  // Nebula: one screen-filling quad behind everything, drawn by a small noise shader
  const nebula = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }',
    fragmentShader: NEBULA_FRAG, transparent: true, depthWrite: false, depthTest: false,
  }));
  nebula.frustumCulled = false; nebula.renderOrder = -1; scene.add(nebula);

  // Background stars that twinkle, in one draw call
  const N = innerWidth < 640 ? 1100 : 1900;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), phase = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const near = i < N * 0.25;
    const v = new THREE.Vector3().randomDirection().multiplyScalar((near ? 70 : 160) * (0.35 + rand() * 0.65));
    pos.set([v.x, v.y, v.z], i * 3);
    const tint = new THREE.Color().setHSL(0.55 + rand() * 0.2, 0.5, 0.7 + rand() * 0.3);
    col.set([tint.r, tint.g, tint.b], i * 3);
    size[i] = (near ? 1.6 : 1.1) * (0.5 + rand() ** 3 * 2.2); phase[i] = rand();
  }
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sgeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  sgeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1)); sgeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  world.add(new THREE.Points(sgeo, new THREE.ShaderMaterial({ uniforms, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));

  // Project stars on a gentle spiral, joined into a constellation: a minimum spanning tree on screen (x, y), so each star
  // links to a near neighbour instead of a line zig-zagging across the whole sky in list order.
  const constellation = (p) => {
    const seg = [], inTree = [0], d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    while (inTree.length < p.length) {
      let best = null;
      for (const i of inTree) p.forEach((q, j) => { if (!inTree.includes(j) && (!best || d(p[i], q) < best[2])) best = [i, j, d(p[i], q)]; });
      seg.push(p[best[0]], p[best[1]]); inTree.push(best[1]);
    }
    return seg;
  };
  const stars = [], pts = [], byId = {};
  const hitGeo = new THREE.SphereGeometry(1.3, 8, 6);
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  projects.forEach((p, i) => {
    const a = i * 2.39996, r = 7 + i * 1.6;
    const at = new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r * 0.55 + 2, Math.sin(a * 1.7) * 6);
    const color = new THREE.Color(COLORS[p.status] ?? 0xffffff);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: color.clone().lerp(new THREE.Color(0xffffff), 0.75), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.copy(at); core.position.copy(at); core.scale.setScalar(1.6);
    const hit = new THREE.Mesh(hitGeo, hitMat); hit.position.copy(at);
    hit.userData = { project: p, halo, core, phase: rand() * 6.28, glow: 0, target: 0 };
    world.add(halo, core, hit); stars.push(hit); pts.push(at); byId[p.id] = hit;
  });
  world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(constellation(pts)), new THREE.LineBasicMaterial({ color: 0xffd28a, transparent: true, opacity: 0.18, depthWrite: false })));

  // Interaction: hover/tap a star to see its name; tap again (or click) to fly to it and open the project
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2(9, 9); const parallax = { x: 0, y: 0 };
  let hovered = null, flight = null;
  function pick(x, y) {
    mouse.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(stars, false)[0];
    return hit ? hit.object : null;
  }
  function showLabel(star, x, y) {
    hovered = star;
    if (!star) { label.hidden = true; canvas.style.cursor = ''; return; }
    const p = star.userData.project;
    label.textContent = p.title;
    const small = document.createElement('small'); small.textContent = `${statusName[p.status] ?? p.status} · tap to open`; label.append(small);
    label.style.left = `${Math.min(x, innerWidth - 120)}px`; label.style.top = `${y}px`; label.hidden = false; canvas.style.cursor = 'pointer';
  }
  addEventListener('pointermove', (e) => {
    parallax.x = (e.clientX / innerWidth - 0.5); parallax.y = (e.clientY / innerHeight - 0.5);
    if (scrollY > innerHeight * 0.8 || flight) return showLabel(null);
    if (e.pointerType === 'mouse') { const s = pick(e.clientX, e.clientY); showLabel(s, e.clientX, e.clientY); }
  }, { passive: true });
  addEventListener('click', (e) => {
    if (flight || scrollY > innerHeight * 0.8 || e.target.closest?.('a,button,summary,details,input')) return;
    const s = pick(e.clientX, e.clientY);
    if (!s) return showLabel(null);
    if (e.pointerType === 'mouse' || hovered === s) { showLabel(null); flyTo(s); }
    else showLabel(s, e.clientX, e.clientY);
  });

  // Tap transition: the camera swoops toward the star while it flares, then the page scrolls to its card
  function flyTo(star) {
    const id = star.userData.project.id;
    if (reduced) return onPick(id);
    star.userData.glow = 1.6;
    flight = { star, t0: performance.now(), from: camera.position.clone(), done: false };
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight;
    camera.position.z = innerWidth < 640 ? 46 : 34; camera.updateProjectionMatrix();
    uniforms.uRes.value.set(innerWidth, innerHeight);
  }
  addEventListener('resize', () => { resize(); if (reduced) draw(0); }); resize();

  let running = !document.hidden;
  document.addEventListener('visibilitychange', () => { const was = running; running = !document.hidden; if (running && !was && !reduced) requestAnimationFrame(tick); });
  const t0 = performance.now();
  const home = new THREE.Vector3(), aim = new THREE.Vector3(), starWorld = new THREE.Vector3();

  function draw(t) {
    uniforms.uTime.value = t;
    for (const s of stars) {
      const d = s.userData;
      d.glow += ((d.target + (s === hovered ? 0.6 : 0)) - d.glow) * (reduced ? 1 : 0.06);
      const pulse = reduced ? 1 : 1 + Math.sin(t * 1.6 + d.phase) * 0.1;
      d.halo.scale.setScalar(4.6 * pulse * (1 + d.glow * 0.7));
      d.halo.material.opacity = 0.75 + d.glow * 0.25;
      d.core.scale.setScalar(1.6 * (1 + d.glow * 0.4));
    }
    renderer.domElement.style.opacity = Math.max(0.3, 1 - scrollY / (innerHeight * 1.2));
    renderer.render(scene, camera);
  }

  function tick() {
    if (!running) return;
    const t = (performance.now() - t0) / 1000;
    world.rotation.y = t * 0.025 + parallax.x * 0.25; world.rotation.x = -parallax.y * 0.15 - scrollY * 0.0004;
    // Gentle drift: the camera floats on a slow loop around its resting spot
    home.set(Math.sin(t * 0.07) * 2.2, Math.cos(t * 0.05) * 1.4, innerWidth < 640 ? 46 : 34);
    if (flight && !flight.back) {
      const k = Math.min(1, (performance.now() - flight.t0) / 900), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      flight.star.getWorldPosition(starWorld);
      aim.copy(starWorld).sub(flight.from).multiplyScalar(0.72).add(flight.from);
      camera.position.lerpVectors(flight.from, aim, e);
      camera.lookAt(starWorld.x * e, starWorld.y * e, starWorld.z * e);
      if (k >= 0.6 && !flight.done) { flight.done = true; onPick(flight.star.userData.project.id); }
      if (k >= 1) flight = { back: true, t0: performance.now(), from: camera.position.clone(), look: starWorld.clone() };
    } else if (flight) {
      const k = Math.min(1, (performance.now() - flight.t0) / 1400), e = 1 - (1 - k) ** 3;
      camera.position.lerpVectors(flight.from, home, e);
      camera.lookAt(flight.look.x * (1 - e), flight.look.y * (1 - e), flight.look.z * (1 - e));
      if (k >= 1) flight = null;
    } else { camera.position.lerp(home, 0.05); camera.lookAt(0, 0, 0); }
    draw(t);
    requestAnimationFrame(tick);
  }
  if (reduced) draw(0); else tick();

  return {
    // Called by the page when a project's card scrolls into or out of view
    highlight(id, on) { const s = byId[id]; if (!s) return; s.userData.target = on ? 1 : 0; if (reduced) draw(0); },
  };
}

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
