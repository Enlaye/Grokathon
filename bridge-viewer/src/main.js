import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const B = window.BRIDGE;           // bridge data written into the page
const CL = window.CENTERLINE;      // real deck centreline measured from LiDAR
const WATER_Z = 0.3;               // NAVD88 m, median of LiDAR water returns

// ---------- decode the embedded LiDAR ----------
function b64ToBytes(s) {
  const bin = atob(s.replace(/\s+/g, ''));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
const raw = b64ToBytes(document.getElementById('pts').textContent);
const N = raw.length / 8;
const dv = new DataView(raw.buffer);
const pos = new Float32Array(N * 3), lx = new Float32Array(N), ly = new Float32Array(N);
const cls = new Uint8Array(N), inten = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const x = dv.getInt16(i * 8, true) / 100, y = dv.getInt16(i * 8 + 2, true) / 100, z = dv.getInt16(i * 8 + 4, true) / 100;
  lx[i] = x; ly[i] = y;
  cls[i] = raw[i * 8 + 6]; inten[i] = raw[i * 8 + 7];
  // local frame: x east, y north, z up  ->  three: x, y(up), z(south)
  pos[i * 3] = x; pos[i * 3 + 1] = z; pos[i * 3 + 2] = -y;
}
const TARGET = 117;  // points of the inspected bridge (LiDAR class 17 near the centreline)

// ---------- scene ----------
const wrap = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
wrap.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1117);
const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 3000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
scene.add(new THREE.AmbientLight(0xffffff, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(80, 120, 60); scene.add(sun);

const geom = new THREE.BufferGeometry();
geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
const col = new Float32Array(N * 3);
geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
// world-size points, but clamped on screen so close-up views stay readable
const mat = new THREE.ShaderMaterial({
  uniforms: { size: { value: 0.75 }, scale: { value: 500 }, maxPx: { value: 7 } },
  vertexShader: `uniform float size; uniform float scale; uniform float maxPx; varying vec3 vC;
    void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0);
      gl_PointSize = clamp(size * scale / -mv.z, 1.0, maxPx); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vC; void main(){ gl_FragColor = vec4(vC,1.0); }`,
  vertexColors: true,
});
scene.add(new THREE.Points(geom, mat));

// ---------- centreline helpers ----------
const L = CL.s[CL.s.length - 1];
function atS(s) {   // position, tangent and deck elevation at arc length s
  s = Math.max(0, Math.min(L, s));
  let k = 0; while (k < CL.s.length - 2 && CL.s[k + 1] < s) k++;
  const t = (s - CL.s[k]) / (CL.s[k + 1] - CL.s[k] || 1);
  const [x0, y0] = CL.cl[k], [x1, y1] = CL.cl[k + 1];
  const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = CL.z[k] + (CL.z[k + 1] - CL.z[k]) * t;
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  return { x, y, z, tx: (x1 - x0) / len, ty: (y1 - y0) / len };
}
// local (x,y,z) -> three vector, with a lateral offset (+ = right of travel direction)
function P(s, lateral, dz) {
  const p = atS(s);
  const x = p.x + p.ty * lateral, y = p.y - p.tx * lateral;
  return new THREE.Vector3(x, p.z + dz, -y);
}

// ---------- estimated substructure (not visible to airborne LiDAR) ----------
const nSpans = B.spans;
const piers = [];
for (let i = 1; i < nSpans; i++) piers.push(L * i / nSpans);
const subGroup = new THREE.Group(); scene.add(subGroup);
const pierMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, transparent: true, opacity: 0.55 });
for (const s of piers) {
  const p = atS(s), top = p.z - 0.9, h = top - WATER_Z + 1;
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, h, B.deckWidth - 1.5), pierMat);
  m.position.copy(P(s, 0, 0)); m.position.y = WATER_Z - 1 + h / 2;
  m.rotation.y = Math.atan2(p.ty, p.tx) * 1;   // cap runs across the deck
  subGroup.add(m);
}
for (const s of [0, L]) {   // abutments
  const p = atS(s), h = p.z - 0.6 - WATER_Z + 1;
  const m = new THREE.Mesh(new THREE.BoxGeometry(2.0, h, B.deckWidth), pierMat);
  m.position.copy(P(s, 0, 0)); m.position.y = WATER_Z - 1 + h / 2; m.rotation.y = Math.atan2(p.ty, p.tx);
  subGroup.add(m);
}

// ---------- risk markers ----------
const SEV = { Severe: '#ff3b30', Moderate: '#ff9f0a', Minor: '#ffd60a' };
const half = B.deckWidth / 2;
const where = {   // approximate placement per component (report gives no locations)
  wearing:  [0.42 * L, -1.5, 0.4],
  joint:    [piers[Math.floor(piers.length / 2)], 2.0, 0.4],
  underside:[0.62 * L, 0, -0.9],
  diaphragm:[0.76 * L, -2.5, -1.1],
  fascia:   [0.28 * L, half + 0.2, -0.7],
  abutment: [0.6, 0, -1.6],
  piercap:  [piers[Math.floor(piers.length * 0.35)], 0, -1.5],
  debris:   [piers[2], -half - 1, WATER_Z - atS(piers[2]).z + 0.3],
  bearing:  [piers[Math.floor(piers.length * 0.8)], half - 2, -1.2],
  railing:  [0.9 * L, half, 1.0],
};
const markerLayer = document.getElementById('markers');
const markers = B.risks.map((r, idx) => {
  const [s, lat, dz] = where[r.loc];
  const v = P(s, lat, dz);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.9, 20, 14),
    new THREE.MeshBasicMaterial({ color: SEV[r.severity] }));
  ball.position.copy(v); scene.add(ball);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.6, 20, 14),
    new THREE.MeshBasicMaterial({ color: SEV[r.severity], transparent: true, opacity: 0.25, depthWrite: false }));
  halo.position.copy(v); scene.add(halo);
  const stemTop = v.clone(); stemTop.y = Math.max(v.y, atS(s).z) + 7;
  const stem = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v, stemTop]),
    new THREE.LineBasicMaterial({ color: SEV[r.severity] }));
  scene.add(stem);
  const el = document.createElement('div');
  el.className = 'pin'; el.style.setProperty('--c', SEV[r.severity]);
  el.innerHTML = `<b>${idx + 1}</b><span>${r.short}</span>`;
  el.onclick = () => select(idx);
  markerLayer.appendChild(el);
  return { r, v, top: stemTop, el, halo, s };
});

// ---------- exact location of every finding ----------
const RE = 6378137, lat0r = B.lat * Math.PI / 180, kk = 1 / Math.cos(lat0r);
const mx0 = B.lon * Math.PI / 180 * RE, my0 = Math.log(Math.tan(Math.PI / 4 + lat0r / 2)) * RE;
function toLatLon(x, y) {   // local metres -> WGS84
  const mx = mx0 + x * kk, my = my0 + y * kk;
  return [(2 * Math.atan(Math.exp(my / RE)) - Math.PI / 2) * 180 / Math.PI, mx / RE * 180 / Math.PI];
}
const CARD = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const cardinal = (dx, dy) => CARD[Math.round(((Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360) / 45) % 8];
const mid = atS(L / 2), e0 = atS(0), e1 = atS(L);
const endName = [cardinal(e0.x - mid.x, e0.y - mid.y), cardinal(e1.x - mid.x, e1.y - mid.y)];
const spanLen = L / nSpans;
const ACCESS = {
  deck: 'From the deck: needs a lane closure on Route 3 NB / Memorial Drive.',
  rail: 'From the deck edge: shoulder closure; work over water needs fall protection.',
  under: 'From below: boat or under-bridge inspection truck (snooper) from the deck.',
  water: 'From the water: boat access at the upstream face.',
  bank: 'From the riverbank at the abutment (walk-in).',
};
function locate(m) {
  const [s, lat, dz] = where[m.r.loc], p = atS(s);
  const x = p.x + p.ty * lat, y = p.y - p.tx * lat;
  const [la, lo] = toLatLon(x, y);
  const span = Math.min(nSpans, Math.floor(s / spanLen) + 1), sup = Math.round(s / spanLen);
  const supName = sup === 0 ? `${endName[0]} abutment` : sup === nSpans ? `${endName[1]} abutment` : `Pier ${sup}`;
  const side = Math.abs(lat) < 1.5 ? 'centre of the deck' : (lat > 0 ? cardinal(p.ty, -p.tx) : cardinal(-p.ty, p.tx)) + ' side';
  const elev = p.z + dz;
  return { lat: la, lon: lo, s, span, supName, dSup: Math.abs(s - sup * spanLen), side, elev,
    level: dz > 0.2 ? 'on top of the deck' : (m.r.loc === 'debris' ? 'at water level' : `${(-dz).toFixed(1)} m below the deck surface`),
    access: ACCESS[m.r.access] };
}
markers.forEach(m => { m.loc = locate(m); });
const fmt = (v, d = 6) => v.toFixed(d);
const coordText = l => `${fmt(l.lat)}, ${fmt(l.lon)}`;
function locLine(l) {
  const atPier = l.dSup < 1 && /^Pier/.test(l.supName);
  const sp = atPier ? `Between spans ${+l.supName.slice(5)} and ${+l.supName.slice(5) + 1} of ${nSpans}` : `Span ${l.span} of ${nSpans}`;
  return `${sp} · ${l.dSup < 1 ? 'at' : `${l.dSup.toFixed(0)} m from`} ${l.supName} · ${l.side}`;
}
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch {} t.remove(); }
  if (btn) { const o = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => btn.textContent = o, 1400); }
}

// ---------- colouring ----------
let photo = null;              // Uint8Array RGB per point once satellite imagery is in
let mode = 'photo';
let showRisk = true;
const CLS = { 2: [0.55, 0.45, 0.33], 9: [0.12, 0.3, 0.55], 17: [0.75, 0.75, 0.78], 117: [0.95, 0.95, 0.98],
  6: [0.6, 0.55, 0.52], 5: [0.2, 0.55, 0.25], 4: [0.3, 0.6, 0.3], 3: [0.45, 0.65, 0.35], 1: [0.6, 0.6, 0.6], 20: [0.5, 0.5, 0.5] };
const DECK_TINT = [1.0, 0.28, 0.2];  // deck rated 4 = poor
function recolor() {
  for (let i = 0; i < N; i++) {
    let r, g, b;
    if (mode === 'photo' && photo) { r = photo[i * 3] / 255; g = photo[i * 3 + 1] / 255; b = photo[i * 3 + 2] / 255; }
    else if (mode === 'class') { [r, g, b] = CLS[cls[i]] || [0.7, 0.7, 0.7]; }
    else { const v = inten[i] / 255; r = g = b = 0.12 + v * 0.85; if (cls[i] === 9) { r *= 0.7; g *= 0.85; } }
    if (showRisk && cls[i] === TARGET) { r = r * 0.45 + DECK_TINT[0] * 0.55; g = g * 0.45 + DECK_TINT[1] * 0.55; b = b * 0.45 + DECK_TINT[2] * 0.55; }
    col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
  }
  geom.attributes.color.needsUpdate = true;
}

// satellite imagery (Esri World Imagery) sampled per point, in the browser
async function loadPhoto() {
  const status = document.getElementById('photoStatus');
  const R = 6378137, lat0 = B.lat * Math.PI / 180, k = 1 / Math.cos(lat0);
  const cx = B.lon * Math.PI / 180 * R, cy = Math.log(Math.tan(Math.PI / 4 + lat0 / 2)) * R;
  const Z = 19, W = 2 * Math.PI * R, scale = 256 * 2 ** Z / W;
  const gx = x => (cx + x * k + Math.PI * R) * scale, gy = y => (Math.PI * R - (cy + y * k)) * scale;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < N; i++) { minX = Math.min(minX, lx[i]); maxX = Math.max(maxX, lx[i]); minY = Math.min(minY, ly[i]); maxY = Math.max(maxY, ly[i]); }
  const tx0 = Math.floor(gx(minX) / 256), tx1 = Math.floor(gx(maxX) / 256);
  const ty0 = Math.floor(gy(maxY) / 256), ty1 = Math.floor(gy(minY) / 256);
  const cw = (tx1 - tx0 + 1) * 256, ch = (ty1 - ty0 + 1) * 256;
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) {
    jobs.push(new Promise((res, rej) => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { ctx.drawImage(img, (tx - tx0) * 256, (ty - ty0) * 256); res(); };
      img.onerror = rej;
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${ty}/${tx}`;
    }));
  }
  status.textContent = `Downloading satellite photo (${jobs.length} tiles)…`;
  try {
    await Promise.all(jobs);
    const data = ctx.getImageData(0, 0, cw, ch).data;   // throws if CORS blocked
    photo = new Uint8Array(N * 3);
    const ox = tx0 * 256, oy = ty0 * 256;
    for (let i = 0; i < N; i++) {
      const px = Math.min(cw - 1, Math.max(0, Math.floor(gx(lx[i]) - ox)));
      const py = Math.min(ch - 1, Math.max(0, Math.floor(gy(ly[i]) - oy)));
      const o = (py * cw + px) * 4;
      photo[i * 3] = data[o]; photo[i * 3 + 1] = data[o + 1]; photo[i * 3 + 2] = data[o + 2];
    }
    status.textContent = 'Colours: Esri World Imagery satellite photo';
    if (mode === 'photo') recolor();
  } catch (e) {
    status.textContent = 'Satellite photo unavailable here (offline or blocked). Showing laser intensity instead.';
    if (mode === 'photo') { mode = 'intensity'; syncModeButtons(); recolor(); }
  }
}

// ---------- UI ----------
function syncModeButtons() {
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
  if (b.dataset.mode === 'photo' && !photo) return;
  mode = b.dataset.mode; syncModeButtons(); recolor();
});
document.getElementById('riskToggle').onchange = e => {
  showRisk = e.target.checked; recolor();
  markers.forEach(m => { m.el.style.display = showRisk ? '' : 'none'; });
  scene.children.forEach(o => { if (o.isMesh && o.geometry.type === 'SphereGeometry') o.visible = showRisk; if (o.isLine) o.visible = showRisk; });
};
document.getElementById('subToggle').onchange = e => { subGroup.visible = e.target.checked; };
document.getElementById('sizeRange').oninput = e => { mat.uniforms.size.value = +e.target.value; };

const center = P(L / 2, 0, 0);
function fly(pos, target, ms = 900) {
  const p0 = camera.position.clone(), t0 = controls.target.clone(), start = performance.now();
  (function step(now) {
    const t = Math.min(1, (now - start) / ms), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    camera.position.lerpVectors(p0, pos, e); controls.target.lerpVectors(t0, target, e);
    if (t < 1) requestAnimationFrame(step);
  })(start);
}
const views = {
  overview: () => fly(center.clone().add(new THREE.Vector3(-60, 95, 150)), center),
  top: () => fly(center.clone().add(new THREE.Vector3(0, 260, 0.1)), center),
  side: () => fly(P(L * 0.45, -70, 6), P(L * 0.45, 0, 0)),
  under: () => fly(P(L * 0.5, -28, -2.2 + 0), P(L * 0.5, 0, -1.5)),
};
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => views[b.dataset.view]());

const list = document.getElementById('riskList');
B.risks.forEach((r, i) => {
  const li = document.createElement('li');
  li.style.setProperty('--c', SEV[r.severity]);
  li.innerHTML = `<span class="num">${i + 1}</span><div><div class="t">${r.component}</div><div class="d">${r.desc}</div>
    <div class="m"><span class="sev">${r.severity}</span> · ${r.qty} · ${r.urgencyText} · <i>${r.source}</i></div>
    <div class="loc">${locLine(markers[i].loc)}<br><span class="mono">${coordText(markers[i].loc)}</span></div></div>`;
  li.onclick = () => select(i);
  list.appendChild(li);
});
let selected = -1;
const card = document.getElementById('card');
function showCard(i) {
  const m = markers[i], l = m.loc, r = m.r, ll = `${fmt(l.lat)},${fmt(l.lon)}`;
  card.style.setProperty('--c', SEV[r.severity]);
  card.innerHTML = `<button class="x" aria-label="Close">×</button>
    <div class="ct"><span class="num">${i + 1}</span>${r.component}</div>
    <div class="d">${r.desc} · <b>${r.qty}</b> · <span class="sev">${r.severity}, ${r.urgencyText}</span></div>
    <dl>
      <dt>Coordinates</dt><dd class="mono">${coordText(l)}</dd>
      <dt>Where on the bridge</dt><dd>${locLine(l)}</dd>
      <dt>Station</dt><dd>${l.s.toFixed(0)} m from the ${endName[0]} abutment (of ${L.toFixed(0)} m)</dd>
      <dt>Height</dt><dd>${l.level} · elev. ${l.elev.toFixed(1)} m (${(l.elev * 3.2808).toFixed(0)} ft) NAVD88</dd>
      <dt>Access</dt><dd>${l.access}</dd>
    </dl>
    <div class="acts">
      <a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${ll}" target="_blank" rel="noopener">Directions</a>
      <a class="btn" href="https://www.google.com/maps/search/?api=1&query=${ll}" target="_blank" rel="noopener">Open in Maps</a>
      <button class="btn" id="cpC">Copy coordinates</button>
      <button class="btn" id="cpW">Copy work order</button>
    </div>
    <div class="warn">Estimated position: the 2024 report names the component but not the span. Confirm on site and record the real span, pier and GPS point.</div>`;
  card.hidden = false;
  card.querySelector('.x').onclick = () => { card.hidden = true; };
  card.querySelector('#cpC').onclick = e => copy(coordText(l), e.target);
  card.querySelector('#cpW').onclick = e => copy(workOrder(i), e.target);
}
function workOrder(i) {
  const m = markers[i], l = m.loc, r = m.r;
  return [`WORK ORDER - Bridge ${B.id} (${B.name})`, `Finding #${i + 1}: ${r.component}`, `Defect: ${r.desc} (${r.qty})`,
    `Severity / urgency: ${r.severity} / ${r.urgencyText}`, `Location: ${locLine(l)}`,
    `Station: ${l.s.toFixed(0)} m from the ${endName[0]} abutment`, `Height: ${l.level}, elev. ${l.elev.toFixed(1)} m NAVD88`,
    `GPS: ${coordText(l)}`, `Map: https://www.google.com/maps/search/?api=1&query=${fmt(l.lat)},${fmt(l.lon)}`,
    `Access: ${l.access}`, `Source: ${r.source}`, `Note: position estimated from the inspection report; confirm on site.`].join('\n');
}
document.getElementById('csvBtn').onclick = e => {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['#', 'component', 'defect', 'quantity', 'severity', 'urgency', 'span', 'nearest_support', 'side', 'station_m', 'elev_m_navd88', 'latitude', 'longitude', 'access', 'source']];
  markers.forEach((m, i) => { const l = m.loc, r = m.r; rows.push([i + 1, r.component, r.desc, r.qty, r.severity, r.urgencyText, l.span, l.supName, l.side, l.s.toFixed(1), l.elev.toFixed(2), fmt(l.lat), fmt(l.lon), l.access, r.source]); });
  copy(rows.map(r => r.map(q).join(',')).join('\n'), e.target);
};
function select(i) {
  showCard(i);
  selected = i;
  [...list.children].forEach((li, j) => li.classList.toggle('sel', j === i));
  markers.forEach((m, j) => m.el.classList.toggle('sel', j === i));
  const m = markers[i];
  const dir = new THREE.Vector3().subVectors(camera.position, controls.target).normalize();
  const dist = m.r.loc === 'underside' || m.r.loc === 'diaphragm' || m.r.loc === 'bearing' || m.r.loc === 'piercap' || m.r.loc === 'debris' ? 26 : 34;
  let target = m.v.clone();
  let p;
  if (['underside', 'diaphragm', 'bearing', 'piercap', 'debris', 'fascia', 'abutment'].includes(m.r.loc)) {
    p = P(m.s, m.r.loc === 'fascia' || m.r.loc === 'bearing' ? 40 : -40, 5);
  } else {
    p = target.clone().add(dir.multiplyScalar(dist)); p.y = Math.max(p.y, target.y + 12);
  }
  fly(p, target);
  m.el.scrollIntoView?.call && list.children[i].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ---------- render loop ----------
function resize() {
  const w = wrap.clientWidth, h = wrap.clientHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  const dpr = renderer.getPixelRatio();
  mat.uniforms.scale.value = h * dpr / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  mat.uniforms.maxPx.value = 7 * dpr;
}
addEventListener('resize', resize); resize();
camera.position.copy(center.clone().add(new THREE.Vector3(-60, 95, 150))); controls.target.copy(center);
const tmp = new THREE.Vector3();
function loop(t) {
  controls.update();
  const pulse = 1 + 0.25 * Math.sin(t / 300);
  const w = wrap.clientWidth, h = wrap.clientHeight;
  for (const m of markers) {
    m.halo.scale.setScalar(pulse);
    tmp.copy(m.top).project(camera);
    const vis = tmp.z < 1 && showRisk;
    m.el.style.display = vis ? '' : 'none';
    m.el.style.transform = `translate(${(tmp.x + 1) / 2 * w}px, ${(1 - tmp.y) / 2 * h}px) translate(-50%, -100%)`;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
recolor();
requestAnimationFrame(loop);
syncModeButtons();
loadPhoto();
window.__viewer = { N, markers: markers.length, L };
