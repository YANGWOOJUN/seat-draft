// Seat Draft — 화면, 설정, 쇼 연출. 배정 로직은 assign.js(SeatAlgo).
const STORAGE_KEY = 'seatDraft.v1';
const $ = (id) => document.getElementById(id);
const sleepRaw = (ms) => new Promise((r) => setTimeout(r, ms));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
// 번호는 통로(꺼진 칸)를 빼고 그 줄의 실제 좌석만 왼쪽부터 센다
function seatLabel(k, cls = (show && show.cls) || cur()) {
  const [r, c] = SeatAlgo.parse(k);
  if (!(k in cls.seats)) return `${r + 1}줄 통로`;
  const nth = Object.keys(cls.seats).filter((x) => { const [r2, c2] = SeatAlgo.parse(x); return r2 === r && c2 <= c; }).length;
  return `${r + 1}줄 ${nth}번`;
}

// 텍스트는 항상 textContent로 들어가므로 이름에 HTML이 섞여도 안전하다
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (['value', 'checked', 'selected', 'disabled', 'hidden'].includes(k)) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------------- 상태 / 저장 ----------------
const clampInt = (v, min, max, def) => (Number.isInteger(v) && v >= min && v <= max ? v : def);
const SEAT_RE = /^\d{1,2},\d{1,2}$/;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// localStorage와 가져오기 파일은 신뢰 경계 — 반 데이터는 반드시 여기를 거친다.
// 편집 후 일관성 정리(지워진 학생/좌석 참조 제거)에도 그대로 재사용한다.
function sanitizeClass(raw) {
  if (!isObj(raw)) return null;
  const rows = clampInt(raw.rows, 1, 12, 5);
  const cols = clampInt(raw.cols, 1, 14, 8);
  const inGrid = (k) => typeof k === 'string' && SEAT_RE.test(k) && SeatAlgo.parse(k)[0] < rows && SeatAlgo.parse(k)[1] < cols;

  const seats = {};
  if (isObj(raw.seats)) for (const [k, g] of Object.entries(raw.seats)) if (inGrid(k) && ['', 'M', 'F'].includes(g)) seats[k] = g;

  const students = [];
  const ids = new Set();
  for (const s of Array.isArray(raw.students) ? raw.students.slice(0, 80) : []) {
    if (!isObj(s) || typeof s.id !== 'string' || !s.id || s.id.length > 40 || ids.has(s.id)) continue;
    const name = typeof s.name === 'string' ? s.name.trim().slice(0, 20) : '';
    if (!name) continue;
    ids.add(s.id);
    students.push({ id: s.id, name, gender: ['M', 'F'].includes(s.gender) ? s.gender : '' });
  }

  const seatMap = (m) => {
    const out = {};
    if (isObj(m)) for (const [sid, k] of Object.entries(m)) if (ids.has(sid) && k in seats) out[sid] = k;
    return out;
  };
  const zones = {};
  if (isObj(raw.zones)) for (const [sid, n] of Object.entries(raw.zones)) if (ids.has(sid) && Number.isInteger(n) && n >= 1 && n < rows) zones[sid] = n;

  const sepSeen = new Set();
  const separations = [];
  for (const p of Array.isArray(raw.separations) ? raw.separations : []) {
    if (!Array.isArray(p) || p.length !== 2) continue;
    const [a, b] = p;
    const key = [a, b].sort().join('|');
    if (a !== b && ids.has(a) && ids.has(b) && !sepSeen.has(key)) { sepSeen.add(key); separations.push([a, b]); }
  }

  const history = [];
  for (const e of Array.isArray(raw.history) ? raw.history.slice(-50) : []) {
    if (!isObj(e) || typeof e.date !== 'string' || !/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(e.date) || !isObj(e.assign) || !isObj(e.names)) continue;
    const assign = {}, names = {};
    for (const [sid, k] of Object.entries(e.assign))
      if (typeof k === 'string' && SEAT_RE.test(k) && typeof e.names[sid] === 'string') { assign[sid] = k; names[sid] = e.names[sid].slice(0, 20); }
    history.push({
      date: e.date,
      rows: clampInt(e.rows, 1, 12, rows),
      cols: clampInt(e.cols, 1, 14, cols),
      seats: Array.isArray(e.seats) ? e.seats.filter((k) => typeof k === 'string' && SEAT_RE.test(k)) : Object.values(assign),
      assign, names,
    });
  }

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 40) : newId(),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 30) : '새 반',
    rows, cols, seats, students,
    fixed: seatMap(raw.fixed),
    benefit: seatMap(raw.benefit),
    zones, separations,
    avoidLastPairs: raw.avoidLastPairs !== false,
    // 한 자리씩 배치: 통로 없이 붙어 있어도 옆자리를 짝으로 치지 않는다
    single: raw.single === true,
    history,
  };
}

function defaultClass(name = '2학년 3반', withSample = true) {
  // 2인 짝 3분단, 분단 사이 통로
  const seats = {};
  for (let r = 0; r < 5; r++) for (const c of [0, 1, 3, 4, 6, 7]) seats[`${r},${c}`] = '';
  const sample = '김민준 이서연 박지훈 최유나 정하늘 강도윤 조하은 윤시우 장서아 임준서 한지우 오예린 서건우 신채원 권태양 황수아 안도현 송지민 류현우 전다인 홍예준 고은서 문승현 양소율'.split(' ');
  return sanitizeClass({
    id: newId(), name, rows: 5, cols: 8, seats,
    students: withSample ? sample.map((n) => ({ id: newId(), name: n })) : [],
  });
}

function loadState() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { /* 깨진 데이터는 새로 시작 */ }
  const classes = (isObj(raw) && Array.isArray(raw.classes) ? raw.classes : []).map(sanitizeClass).filter(Boolean).slice(0, 30);
  if (!classes.length) classes.push(defaultClass());
  const currentId = isObj(raw) && classes.some((c) => c.id === raw.currentId) ? raw.currentId : classes[0].id;
  return {
    classes, currentId,
    muted: isObj(raw) && raw.muted === true,
    speed: isObj(raw) && ['slow', 'normal', 'fast'].includes(raw.speed) ? raw.speed : 'normal',
    progress: isObj(raw) && validProgress(raw.progress, classes) ? raw.progress : null,
  };
}

// 진행 중인 판은 반의 학생·좌석이 그대로일 때만 이어갈 수 있다 (도중에 명단을 고쳤으면 무효)
function validProgress(p, classes = state.classes) {
  if (!isObj(p) || !Array.isArray(p.order) || !isObj(p.assign)) return false;
  const cls = classes.find((c) => c.id === p.classId);
  if (!cls || !Number.isInteger(p.next) || p.next < 1 || p.next >= p.order.length) return false;
  const ids = new Set(cls.students.map((st) => st.id));
  if (p.order.length !== ids.size || new Set(p.order).size !== ids.size || !p.order.every((id) => ids.has(id))) return false;
  const seats = p.order.map((id) => p.assign[id]);
  return seats.every((k) => typeof k === 'string' && k in cls.seats) && new Set(seats).size === seats.length;
}
const resumable = () => state.progress && state.progress.classId === state.currentId && validProgress(state.progress);

let state = loadState();
const cur = () => state.classes.find((c) => c.id === state.currentId);

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    toast('저장에 실패했어요. 브라우저 저장 공간을 확인해 주세요.');
  }
}

// 편집 후 호출: 참조 정리 + 저장
function commit() {
  const i = state.classes.findIndex((c) => c.id === state.currentId);
  state.classes[i] = sanitizeClass(state.classes[i]);
  save();
}

// ---------------- 화면 전환 ----------------
function go(screen) {
  for (const id of ['home', 'show', 'settings']) $(id).hidden = id !== screen;
  if (screen === 'home') renderHome();
  if (screen === 'settings') renderSettings();
}

function renderHome() {
  $('homeMsg').textContent = '';
  // 반이 하나뿐이면 넘길 곳이 없으니 화살표를 숨긴다
  for (const id of ['classPrev', 'classNext']) $(id).style.visibility = state.classes.length > 1 ? '' : 'hidden';
  renderHomeBoard();
  Arena.start($('arenaCanvas'));
}

// 전광판의 반 이름 줄과 아래로 흐르는 띠
function renderHomeBoard() {
  const cls = cur();
  const last = cls.history[cls.history.length - 1];
  const lastText = last ? `지난 드래프트 ${+last.date.slice(5, 7)}월 ${+last.date.slice(8, 10)}일` : '첫 드래프트 대기 중';
  const items = [`학생 ${cls.students.length}명`, `좌석 ${Object.keys(cls.seats).length}개`, lastText];
  // 같은 내용을 두 번 이어 붙여 -50%만큼 흘리면 끊김 없이 반복된다
  $('homeTicker').replaceChildren(...[...items, ...items].map((t) => h('span', {}, t)));
  $('homeClass').textContent = cls.name;
  const p = resumable();
  $('resumeBtn').hidden = !p;
  if (p) $('resumeBtn').textContent = `이어하기 ${state.progress.next}/${state.progress.order.length}명`;
}

function stepClass(d) {
  const n = state.classes.length, i = state.classes.findIndex((c) => c.id === state.currentId);
  state.currentId = state.classes[(i + d + n) % n].id;
  save();
  $('homeMsg').textContent = '';
  renderHomeBoard();
}
$('classPrev').addEventListener('click', () => stepClass(-1));
$('classNext').addEventListener('click', () => stepClass(1));

// ---------------- 소리 (Web Audio 합성, 음원 파일 없음) ----------------
let audio;
function ac() {
  if (!audio) { audio = new (window.AudioContext || window.webkitAudioContext)(); loadSamples(); }
  if (audio.state === 'suspended') audio.resume();
  return audio;
}
function tone(freq, dur, type = 'sine', vol = 0.2, endFreq) {
  if (state.muted || skipNow) return; // 건너뛰기 중엔 소리가 한꺼번에 터지지 않게
  const a = ac(), o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur);
}
// 실제 녹음 (퍼블릭 도메인·CC0, sounds/CREDITS.md). 못 불러오면(파일을 직접 열었을 때 등) 합성음으로 대신한다
const SAMPLE_FILES = { hurray: 'hurray.ogg', applause: 'applause.ogg', ohhh: 'ohhh.ogg', rim: 'rim.wav', whoosh: 'whoosh.wav' };
const samples = {};
function loadSamples() {
  for (const [k, f] of Object.entries(SAMPLE_FILES)) {
    fetch('sounds/' + f).then((r) => r.arrayBuffer()).then((b) => audio.decodeAudioData(b)).then((buf) => { samples[k] = buf; }).catch(() => {});
  }
}
// 녹음 일부만 잘라 재생. 끝은 0.3초 동안 줄여서 뚝 끊기지 않게
function play(name, { offset = 0, dur, vol = 1, rate = 1 } = {}) {
  if (state.muted || skipNow) return true;
  const buf = samples[name];
  if (!buf) return false;
  const a = ac(), src = a.createBufferSource(), g = a.createGain(), t = a.currentTime;
  src.buffer = buf; src.playbackRate.value = rate;
  g.gain.setValueAtTime(vol, t);
  if (dur) { g.gain.setValueAtTime(vol, t + Math.max(0, dur - 0.3)); g.gain.linearRampToValueAtTime(0, t + dur); }
  src.connect(g).connect(a.destination);
  src.start(t, offset, dur);
  return true;
}
function noise(dur, freq, vol = 0.2, q = 1, swell = false) {
  if (state.muted || skipNow) return; // 건너뛰기 중엔 소리가 한꺼번에 터지지 않게
  const a = ac(), t = a.currentTime;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf;
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(swell ? 0.001 : vol, t);
  if (swell) g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}
const sfx = {
  whoosh: () => play('whoosh', { vol: 0.8, rate: 0.8 }) || noise(0.4, 900, 0.25, 0.8),
  // 쇠 림은 배음이 정수배가 아니라 '깡' 소리가 난다
  rim: () => play('rim', { vol: 0.9, rate: 0.85 + Math.random() * 0.3 }) || (() => { for (const [f, v, d] of [[410, 0.22, 0.35], [1090, 0.1, 0.25], [1980, 0.06, 0.18], [3240, 0.03, 0.12]]) tone(f, d, 'sine', v); noise(0.05, 2500, 0.2, 2); })(),
  tick: () => tone(700 + Math.random() * 200, 0.05, 'triangle', 0.07),
  swish: () => { noise(0.18, 5200, 0.3, 0.8); setTimeout(() => noise(0.4, 3000, 0.22, 0.5), 60); },
  buzzer: () => { tone(160, 0.6, 'square', 0.09); tone(240, 0.6, 'sawtooth', 0.05); },
  // 관중: 대역이 다른 소음 세 겹 + 휘파람
  cheer: () => (play('hurray', { vol: 0.9 }) && play('applause', { offset: 1.2, dur: 4.5, vol: 0.7 })) || (() => { noise(2.2, 700, 0.2, 0.4, true); noise(2, 1500, 0.14, 0.5, true); noise(1.6, 3200, 0.06, 0.7, true); setTimeout(() => tone(1800, 0.5, 'sine', 0.035, 2600), 300); })(),
  pop: () => tone(880, 0.08, 'sine', 0.12, 1320),
  beep: () => { tone(1320, 0.12, 'square', 0.06); setTimeout(() => tone(1760, 0.22, 'square', 0.06), 120); },
  drum: () => { for (let i = 0; i < 12; i++) setTimeout(() => noise(0.06, 180, 0.3, 1.2), i * 50); },
  heart: () => { tone(62, 0.16, 'sine', 0.6); setTimeout(() => tone(52, 0.2, 'sine', 0.45), 170); },
  // 녹음 앞부분 '오~'(긴장), 뒷부분 '아~'(아쉬움)
  ooh: () => play('ohhh', { offset: 0, dur: 1.7, vol: 0.9 }) || (noise(1.4, 420, 0.24, 0.7, true), noise(1.2, 900, 0.1, 0.8, true)),
  aww: () => play('ohhh', { offset: 2.4, dur: 2.1, vol: 0.9 }) || (noise(1.4, 420, 0.24, 0.7, true), noise(1.2, 900, 0.1, 0.8, true)),
  zoom: () => noise(0.3, 2200, 0.12, 0.5),
  // 백보드(유리판)에 맞는 둔탁한 '퉁'
  board: () => { noise(0.1, 700, 0.4, 1.4); tone(150, 0.14, 'square', 0.06, 110); },
  dunk: () => { tone(68, 0.35, 'sine', 0.55); sfx.rim(); },
  count: () => tone(990, 0.09, 'square', 0.06),
  // 카메라 셔터 '찰칵'
  shutter: () => { noise(0.04, 3200, 0.35, 1.2); setTimeout(() => noise(0.06, 1700, 0.3, 1.2), 80); },
};
// 교실 TV에서 주소창·즐겨찾기 줄을 가려 몰입을 지킨다
function renderFullscreen() {
  for (const b of document.querySelectorAll('.fs-btn')) b.textContent = document.fullscreenElement ? '창 모드' : '전체화면';
}
document.addEventListener('fullscreenchange', renderFullscreen);
document.addEventListener('click', (e) => {
  if (!e.target.closest('.fs-btn')) return;
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => toast('이 브라우저에서는 전체화면을 쓸 수 없습니다. F11 키를 눌러 보세요.'));
});

function renderSpeed() {
  for (const b of document.querySelectorAll('.speed-btn')) b.textContent = '속도: ' + SPEED_LABEL[state.speed];
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.speed-btn')) return;
  const order = ['slow', 'normal', 'fast'];
  state.speed = order[(order.indexOf(state.speed) + 1) % 3];
  save();
  renderSpeed();
});
function renderMute() {
  for (const b of document.querySelectorAll('.mute-btn')) b.textContent = state.muted ? '소리 켜기' : '소리 끄기';
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.mute-btn')) return;
  state.muted = !state.muted;
  save();
  renderMute();
renderSpeed();
});

// ---------------- 쇼 ----------------
let show = null;
let skipNow = false, skipAll = false, wake = null, shootResolve = null;

// 건너뛰기를 누르면 즉시 깨어나는 대기
// 속도: 모든 연출 시간(anim·sleep·룰렛)에 곱한다
const PACE = { slow: 1.25, normal: 1, fast: 0.6 };
const SPEED_LABEL = { slow: '천천히', normal: '보통', fast: '빠르게' };
const pace = () => PACE[state.speed] || 1;
function sleep(ms) {
  if (skipNow || skipAll) return Promise.resolve();
  ms *= pace();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); wake = null; resolve(); };
    const t = setTimeout(done, ms);
    wake = done;
  });
}
function requestSkip(all) {
  if (!show || show.done) return;
  if (all) skipAll = true; else skipNow = true;
  if (wake) wake();
  if (all && shootResolve) shootResolve();
}
async function anim(el, frames, ms, easing = 'ease-in-out') {
  const a = el.animate(frames, { duration: ms * pace(), easing, fill: 'forwards' });
  await sleep(ms);
  a.cancel();
  const last = { ...frames[frames.length - 1] };
  delete last.offset;
  delete last.easing;
  Object.assign(el.style, last);
}

function renderCourt() {
  const cls = show.cls;
  const court = $('court');
  // 좌석이 하나도 없는 열은 통로라 좁게
  const colHas = (c) => Object.keys(cls.seats).some((k) => SeatAlgo.parse(k)[1] === c);
  const rowHas = (r) => Object.keys(cls.seats).some((k) => SeatAlgo.parse(k)[0] === r);
  court.style.gridTemplateColumns = Array.from({ length: cls.cols }, (_, c) => (colHas(c) ? 'minmax(0,1fr)' : 'minmax(0,.35fr)')).join(' ');
  court.style.gridTemplateRows = Array.from({ length: cls.rows }, (_, r) => (rowHas(r) ? 'minmax(0,1fr)' : 'minmax(0,.3fr)')).join(' ');
  const cells = [];
  for (let r = 0; r < cls.rows; r++)
    for (let c = 0; c < cls.cols; c++) {
      const k = `${r},${c}`;
      cells.push(k in cls.seats
        ? h('div', { class: 'hoop', 'data-key': k }, h('div', { class: 'board' }, h('span', { class: 'hname' })), h('div', { class: 'rim' }), h('div', { class: 'net' }))
        : h('div', { class: 'gap' }));
    }
  court.replaceChildren(...cells);
}
// 바닥·코트 라인·골대는 도트 그림 한 장(floorCanvas)으로 그린다. HTML 골대는 자리와 이름만 맡는다
const pxUnit = () => Math.max(3, Math.min(innerWidth, innerHeight) * 0.0056); // style.css --px와 같은 값
let floorBlink = false, blinkTimer = null, paintQueued = false;
function repaintFloor() {
  paintQueued = false;
  if (!show || $('show').hidden) return;
  const floor = document.querySelector('.floor'), cv = $('floorCanvas'), P = pxUnit(), fr = floor.getBoundingClientRect();
  if (!fr.width || !fr.height) return; // 인쇄 중 등 바닥이 안 보일 때
  cv.width = Math.ceil(fr.width / P); cv.height = Math.ceil(fr.height / P);
  cv.style.width = cv.width * P + 'px'; cv.style.height = cv.height * P + 'px';
  // 튀어 오르는(pop) 중에도 흔들리지 않게 변형 없는 골대 칸 위치와 백보드 높이로 잰다
  const items = [...document.querySelectorAll('.hoop')].map((hp) => {
    // offset 값은 튀어 오르는(pop) 변형의 영향을 받지 않는다. 기준은 position: relative인 .court
    const bd = hp.querySelector('.board'), cr = $('court').getBoundingClientRect();
    return {
      board: { x: Math.round((cr.left + bd.offsetLeft - fr.left) / P), y: Math.round((cr.top + bd.offsetTop - fr.top) / P), w: Math.round(bd.offsetWidth / P), h: Math.round(bd.offsetHeight / P) },
      filled: hp.classList.contains('filled'), target: hp.classList.contains('target'), pair: hp.classList.contains('pair'),
    };
  });
  Arena.paintFloor(cv, items, floorBlink);
  const pairing = items.some((it) => it.pair);
  if (pairing && !blinkTimer) blinkTimer = setInterval(() => { floorBlink = !floorBlink; queuePaint(); }, 350);
  if (!pairing && blinkTimer) { clearInterval(blinkTimer); blinkTimer = null; floorBlink = false; }
}
function queuePaint() { if (!paintQueued) { paintQueued = true; requestAnimationFrame(repaintFloor); } }
new MutationObserver(queuePaint).observe($('court'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
new ResizeObserver(queuePaint).observe(document.querySelector('.floor'));

const hoopEl = (k) => document.querySelector(`.hoop[data-key="${k}"]`);
function rimPoint(k) {
  const r = hoopEl(k).querySelector('.rim').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top };
}

// --- LED 전광판 ---
const reel = $('ledReel');
function ledSet(text) {
  reel.getAnimations().forEach((a) => a.cancel());
  reel.style.transform = '';
  reel.replaceChildren(h('span', {}, text));
}
async function ledFlash(text, ms) {
  ledSet(text);
  $('ledMain').classList.remove('blink');
  void reel.offsetWidth;
  $('ledMain').classList.add('blink');
  await sleep(ms);
}
// 슬롯머신처럼 이름이 위아래로 돌다가 finalName에서 멈춘다
async function ledRoll(pool, finalName, ms) {
  const names = [];
  for (let i = 0; i < 22; i++) names.push(pool[Math.floor(Math.random() * pool.length)]);
  names.push(finalName);
  reel.replaceChildren(...names.map((n) => h('span', {}, n)));
  $('ledMain').classList.remove('blink');
  const lineH = reel.firstChild.offsetHeight;
  const a = reel.animate(
    [{ transform: 'translateY(0)' }, { transform: `translateY(${-lineH * (names.length - 1)}px)` }],
    { duration: ms * pace(), easing: 'cubic-bezier(.08,.6,.18,1)', fill: 'forwards' }
  );
  // 이름이 한 칸 넘어갈 때마다 딸깍
  let last = -1;
  const tick = () => {
    if (a.playState !== 'running') return;
    const y = new DOMMatrix(getComputedStyle(reel).transform).m42;
    const idx = Math.round(-y / lineH);
    if (idx !== last) { last = idx; sfx.tick(); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  await sleep(ms);
  ledSet(finalName);
  sfx.beep();
  $('ledMain').classList.add('blink');
}

const nameOf = (sid) => show.cls.students.find((s) => s.id === sid).name;
function setShooter(i, label) {
  $('ledLabel').textContent = label;
  $('ledPick').textContent = label === '순위' ? i + 1 : '';
  $('ledLeft').textContent = show.order.length - i;
}
// wait: 슛 버튼 대기 / play: 연출 중 / none: 끝
function setMode(m) {
  $('shootBtn').hidden = m !== 'wait';
  $('skipBtn').hidden = m !== 'play';
}

function placeStudent(sid) {
  const k = show.assign[sid];
  show.filled[k] = sid;
  const hp = hoopEl(k);
  hp.classList.add('filled', 'pop');
  const nm = hp.querySelector('.hname');
  nm.textContent = nameOf(sid);
  nm.style.setProperty('--n', nm.textContent.length);
  $('jtNum').textContent = Object.keys(show.filled).length;
}

// 클로즈업에서 반응할 옆자리 친구: 짝 배치면 짝 한 명, 한 자리씩 배치면 왼쪽·오른쪽 가장 가까운 자리
function sideFriends(k) {
  const [r, c] = SeatAlgo.parse(k), seats = show.cls.seats;
  const pair = partnerOf(k);
  if (pair) return [{ sid: pair.sid, side: SeatAlgo.parse(pair.k)[1] < c ? 'L' : 'R' }];
  if (!show.cls.single && (`${r},${c - 1}` in seats || `${r},${c + 1}` in seats)) return []; // 짝 자리가 아직 비어 있음
  const out = [];
  for (const [d, side] of [[-1, 'L'], [1, 'R']])
    for (let x = c + d; x >= 0 && x < show.cls.cols; x += d) {
      const n = `${r},${x}`;
      // 한 자리씩 배치는 바로 옆이 아직 비어 있어도 같은 줄에서 가장 가까운 앉은 친구가 나온다
      if (!(n in seats) || !show.filled[n]) continue;
      out.push({ sid: show.filled[n], side });
      break;
    }
  return out;
}

// 같은 줄 바로 옆 칸(통로 없이 붙은 자리)에 이미 앉은 학생 = 짝
function partnerOf(k) {
  if (show.cls.single) return null;
  const [r, c] = SeatAlgo.parse(k);
  for (const n of [`${r},${c - 1}`, `${r},${c + 1}`]) if (n in show.cls.seats && show.filled[n]) return { k: n, sid: show.filled[n] };
  return null;
}
async function revealPair(k, sid) {
  const p = partnerOf(k);
  if (!p) return;
  const hoops = [hoopEl(k), hoopEl(p.k)];
  hoops.forEach((x) => x.classList.add('pair'));
  sfx.ooh();
  await ledFlash('짝 성사', 1100);
  await ledFlash(`${nameOf(p.sid)}  ${nameOf(sid)}`, 1800);
  hoops.forEach((x) => x.classList.remove('pair'));
}

// --- 배치도 위를 나는 공 ---
const ballEl = $('ball');
function ballAt(p) {
  const s = ballEl.offsetWidth / 2;
  return `translate(${p.x - s}px, ${p.y - s}px)`;
}
function launchPoint() {
  const f = document.querySelector('.floor').getBoundingClientRect();
  return { x: f.left + f.width / 2, y: f.bottom - ballEl.offsetWidth * 0.9 };
}
function parkBall() {
  ballEl.hidden = false;
  ballEl.style.transform = ballAt(launchPoint());
  ballEl.classList.add('dribble');
}
async function flyBall(from, to, ms) {
  ballEl.classList.remove('dribble');
  const mid = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - window.innerHeight * 0.3 };
  ballEl.hidden = false;
  sfx.whoosh();
  await anim(ballEl, [
    { transform: ballAt(from) + ' scale(1)', easing: 'ease-out' },
    { transform: ballAt(mid) + ' scale(2)', offset: 0.5, easing: 'ease-in' },
    { transform: ballAt(to) + ' scale(.9)' },
  ], ms, 'linear');
}

// 교사가 버튼(스페이스바)을 누를 때까지 대기 — 룰렛과 슛 모두 수동 진행
function waitShoot(label = '슛') {
  if (skipAll) return Promise.resolve();
  $('shootBtn').textContent = label;
  setMode('wait');
  return new Promise((resolve) => {
    shootResolve = () => { shootResolve = null; setMode('play'); resolve(); };
  });
}

// --- 정면 골대 클로즈업 (SVG 좌표 1000x700, 림 중심 500,345) ---
const cam = $('cam'), camBall = $('camBall'), camNet = $('camNet');
const ON_RIM = 303; // 공이 림 위에 얹혔을 때 중심 y
let ballPos = { x: 500, y: 860, s: 2.6, r: 0, o: 1 };
// 도트 공은 회전하면 계단이 깨지고 명암 방향도 틀어져서 돌리지 않는다
const tf = (p) => `translate(${p.x}px, ${p.y}px) scale(${p.s})`;

(function buildNet() {
  let d = '';
  const N = 9;
  const top = (i) => { const phi = Math.PI * (i / (N - 1)); return [500 - 110 * Math.cos(phi), 345 + 22 * Math.sin(phi)]; };
  const bot = (i) => [445 + 110 * (i / (N - 1)), 500];
  for (let i = 0; i < N; i++) {
    const [tx, ty] = top(i), [bx, by] = bot(i);
    const [bx2] = bot(Math.min(N - 1, i + 1)), [bx0] = bot(Math.max(0, i - 1));
    d += `M${tx} ${ty}L${bx2} ${by}M${tx} ${ty}L${bx0} ${by}`;
  }
  camNet.innerHTML = `<path d="${d}"/>`; // 고정 좌표로만 만든 문자열이라 innerHTML 안전
})();

async function moveBall(points, ms, firstEasing = 'linear') {
  const frames = [{ ...ballPos, easing: firstEasing }, ...points].map((p) => {
    const f = { transform: tf(p), opacity: p.o ?? 1 };
    if (p.offset != null) f.offset = p.offset;
    if (p.easing) f.easing = p.easing;
    return f;
  });
  await anim(camBall, frames, ms, 'linear');
  const { offset, easing, ...last } = points[points.length - 1];
  ballPos = { ...ballPos, ...last };
}
function camSay(text, cls = '') {
  const t = $('camText');
  t.textContent = text;
  t.className = 'cam-text ' + cls;
  if (text) t.animate([{ transform: 'scale(1.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 260, easing: 'ease-out' });
}
function shakeCam() {
  const s = cam.querySelector('.cam-svg');
  s.classList.remove('shake');
  void s.offsetWidth;
  s.classList.add('shake');
}
function confetti() {
  if (skipNow) return;
  const colors = ['#FFB000', '#EEF1F5', '#24518F', '#D9480F'];
  for (let i = 0; i < 70; i++) {
    const d = h('i', { class: 'confetti', style: `background:${colors[i % colors.length]}` });
    cam.append(d);
    const a = Math.random() * Math.PI * 2, v = 250 + Math.random() * 500;
    d.animate([
      { transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 1 },
      { transform: `translate(${Math.cos(a) * v}px, ${Math.sin(a) * v * 0.6 + 320}px) rotate(${Math.random() * 900}deg)`, opacity: 0 },
    ], { duration: 1500 + Math.random() * 700, easing: 'cubic-bezier(.1,.7,.3,1)' }).onfinish = () => d.remove();
  }
}

async function camOpen(k, sid) {
  $('camSeat').textContent = seatLabel(k);
  Arena.startCam($('camCanvas'));
  $('camShooter').textContent = nameOf(sid);
  $('camResult').textContent = '';
  camSay('');
  cam.classList.remove('tense');
  ballPos = { x: 500 + (Math.random() - 0.5) * 200, y: 880, s: 2.8, r: 0, o: 1 };
  camBall.style.transform = tf(ballPos);
  camBall.style.opacity = '1';
  // 이 골대 옆자리에 이미 앉은 친구는 관중석 맨 앞줄에서 지켜본다 (왼쪽 친구는 왼쪽, 오른쪽 친구는 오른쪽)
  const friends = sideFriends(k);
  Arena.setFriends(friends.map((f) => ({ name: nameOf(f.sid), side: f.side })));
  for (const [side, box, nm] of [['L', 'camFriend', 'camFriendName'], ['R', 'camFriendR', 'camFriendNameR']]) {
    const f = friends.find((x) => x.side === side);
    $(box).hidden = !f;
    if (f) $(nm).textContent = nameOf(f.sid);
  }
  const r = hoopEl(k).getBoundingClientRect();
  cam.style.transformOrigin = `${r.left + r.width / 2}px ${r.top + r.height / 2}px`;
  cam.hidden = false;
  sfx.zoom();
  await anim(cam, [{ transform: 'scale(.1)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], 420, 'ease-out');
}
async function camClose() {
  await anim(cam, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.1)', opacity: 0 }], 320, 'ease-in');
  cam.hidden = true;
  $('camBubbles').replaceChildren();
  cam.classList.remove('tense');
  cam.style.transform = '';
  cam.style.opacity = '';
}

// --- 관중 말풍선 (도트) ---
// 특정 학생을 놀리거나 '안 와서 다행'처럼 들릴 수 있는 말은 넣지 않는다
const CROWD_LINES = {
  cheer: ['와아아', '나이스', '대박', '오예', '굿굿', '최고'],
  aww: ['아…', '아깝다', 'ㅠㅠ', '헐', '거의 들어갔는데'],
  tense: ['제발', '들어가라', '오오오', '두근두근', '어어어'],
};
const FRIEND_LINES = { cheer: ['어서 와', '잘 부탁해', '반가워'], aww: ['아깝다', '아쉽다'], tense: ['와라 와라', '두근두근'] };
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
// 위치는 SVG 좌표(x 0~1000, y -90~700)로 받아 무대 기준 %로 바꾼다
let bubbleSpots = [];
function bubble(text, x, y, cls = '') {
  const b = h('div', { class: 'bubble ' + cls, style: `left:${x / 10}%;top:${(y + 90) / 7.9}%` }, text);
  $('camBubbles').append(b);
  const spot = { x, y };
  bubbleSpots.push(spot);
  setTimeout(() => { b.remove(); bubbleSpots = bubbleSpots.filter((p) => p !== spot); }, 1500);
}
// 떠 있는 말풍선과 겹치지 않는 자리를 몇 번 뽑아 본다 (말풍선 하나 ≈ 가로 180, 세로 70)
function freeSpot() {
  let best;
  for (let i = 0; i < 12; i++) {
    const left = Math.random() < 0.5, x = left ? -220 + Math.random() * 420 : 760 + Math.random() * 440;
    // 아래쪽은 양옆 친구 자리라 비워 둔다
    const y = -20 + Math.random() * 260;
    best = { x, y };
    if (bubbleSpots.every((p) => Math.abs(p.x - x) > 180 || Math.abs(p.y - y) > 70)) break;
  }
  return best;
}
function crowdSay(kind) {
  const n = { cheer: 9, aww: 5, tense: 3 }[kind], span = { cheer: 1600, aww: 1100, tense: 2400 }[kind];
  for (let i = 0; i < n; i++) setTimeout(() => {
    if (cam.hidden) return;
    // 골대(가운데)와 친구 자리(왼쪽 아래)는 비워 둔다
    const p = freeSpot();
    bubble(pickOne(CROWD_LINES[kind]), p.x, p.y);
  }, (i * span) / n + Math.random() * 120);
  if (!$('camFriend').hidden) setTimeout(() => !cam.hidden && bubble(pickOne(FRIEND_LINES[kind]), 175, 330, 'friend'), 250);
  if (!$('camFriendR').hidden) setTimeout(() => !cam.hidden && bubble(pickOne(FRIEND_LINES[kind]), 825, 330, 'friend'), 450);
}

// 정면에서 날아오는 슛: 가까이(크게) → 포물선 꼭대기 → 림 근처(작게)
async function approach(to, ms) {
  sfx.whoosh();
  await moveBall([
    { x: (ballPos.x + to.x) / 2, y: 30, s: 1.4, r: 220, offset: 0.55, easing: 'ease-in' },
    { ...to, r: 420 },
  ], ms, 'ease-out');
}
async function rimBounces(n) {
  let d = 1;
  for (let i = 0; i < n; i++) {
    sfx.rim();
    shakeCam();
    const nx = 500 - Math.sign(ballPos.x - 500 || 1) * 62 * d;
    await moveBall([
      { x: (ballPos.x + nx) / 2, y: ON_RIM - 150 * d, s: 0.95, r: ballPos.r + 120, offset: 0.5, easing: 'ease-in' },
      { x: nx, y: ON_RIM, s: 0.95, r: ballPos.r + 240 },
    ], 520 + 280 * d, 'ease-out');
    d *= 0.6;
  }
  sfx.rim();
}
// 림 위를 빙글빙글 — 점점 느려지는 슬로모션 + 심장 박동
async function rimRoll(ms) {
  cam.classList.add('tense');
  sfx.ooh();
  Arena.react('tense', 4000);
  crowdSay('tense');
  const beat = setInterval(sfx.heart, 650);
  sfx.heart();
  const th0 = ballPos.x >= 500 ? 0 : Math.PI;
  const total = (1.3 + Math.random() * 1.2) * Math.PI * 2;
  const pts = [];
  for (let i = 1; i <= 36; i++) {
    const t = i / 36, th = th0 + total * (1 - Math.pow(1 - t, 2.4));
    pts.push({ x: 500 + 80 * Math.cos(th), y: ON_RIM + 14 * Math.sin(th), s: 0.95, r: ballPos.r + th * 120 });
  }
  await moveBall(pts, ms);
  // 멈칫 — 들어가나?
  await moveBall([{ x: ballPos.x + 5, y: ballPos.y - 3, s: 0.95, r: ballPos.r + 8 }, { x: ballPos.x - 4, y: ballPos.y, s: 0.95, r: ballPos.r }], 700, 'ease-in-out');
  clearInterval(beat);
}
async function dropIn(net = true) {
  if (net) camNet.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(1.35) skewX(4deg)' }, { transform: 'scaleY(.95)' }, { transform: 'scaleY(1)' }], { duration: 700, easing: 'ease-out' });
  sfx.swish();
  await moveBall([
    { x: 500, y: 400, s: 0.9, r: ballPos.r + 60, offset: 0.45, easing: 'ease-in' },
    { x: 500, y: 640, s: 0.85, r: ballPos.r + 120, o: 0 },
  ], 650, 'ease-in');
}
// 백보드 맞기: 골대 좌우 위쪽을 '퉁' 치고 흔들림
async function hitBoard(side, ms) {
  await approach({ x: 500 + side * 95, y: 185, s: 0.9 }, ms);
  sfx.board();
  shakeCam();
}
async function popOut(fromRim = true) {
  const side = ballPos.x >= 500 ? 1 : -1;
  if (fromRim) sfx.rim();
  shakeCam();
  sfx.aww();
  Arena.react('aww', 2200);
  crowdSay('aww');
  cam.classList.remove('tense');
  await moveBall([
    { x: ballPos.x + side * 230, y: 110, s: 1.2, r: ballPos.r + 200, offset: 0.45, easing: 'ease-in' },
    { x: ballPos.x + side * 700, y: 560, s: 1.4, r: ballPos.r + 400, o: 0 },
  ], 1000, 'ease-out');
  await sleep(350);
}
async function celebrate(k, sid, text) {
  cam.classList.remove('tense');
  $('camFlash').animate([{ opacity: 0.9 }, { opacity: 0 }], { duration: 450, easing: 'ease-out' });
  sfx.buzzer();
  sfx.cheer();
  Arena.react('cheer', 2200);
  crowdSay('cheer');
  confetti();
  camSay(seatLabel(k), 'in');
  $('camShooter').textContent = nameOf(sid);
  $('camResult').textContent = text;
  await sleep(1900);
}

const SHOT_LABEL = { free: '자유투', bank: '뱅크슛', dunk: '덩크', buzzer: '버저비터' };
// 한 골대 방문. style: free | swish | roll | bounce | bank | dunk | buzzer (골인) / rollout | bounceout | boardout | airball (빗나감)
async function visitHoop(k, sid, style) {
  await camOpen(k, sid);
  const side = Math.random() < 0.5 ? -1 : 1;
  const goal = ['free', 'swish', 'roll', 'bounce', 'bank', 'dunk', 'buzzer'].includes(style);
  if (style === 'bank') {
    await hitBoard(side, 1300);
    await moveBall([{ x: 500, y: ON_RIM - 30, s: 0.92, r: ballPos.r + 90 }], 380, 'ease-in');
    await dropIn();
  } else if (style === 'boardout') {
    await hitBoard(side, 1300);
    await popOut(false);
  } else if (style === 'dunk') {
    // 아래에서 솟아올라 림 위로 내리꽂는다
    sfx.whoosh();
    await moveBall([
      { x: 500, y: 110, s: 1.35, r: ballPos.r + 160, offset: 0.65, easing: 'ease-in' },
      { x: 500, y: ON_RIM - 10, s: 1.0, r: ballPos.r + 240 },
    ], 1000, 'ease-out');
    sfx.dunk();
    shakeCam();
    camNet.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(1.6) skewX(-6deg)' }, { transform: 'scaleY(.9)' }, { transform: 'scaleY(1)' }], { duration: 800, easing: 'ease-out' });
    await dropIn(false);
  } else if (style === 'buzzer') {
    // 마지막 자리: 3, 2, 1 세는 동안 높이 떠서 0에 들어간다
    const fly = approach({ x: 500, y: ON_RIM + 8, s: 0.92 }, 2400);
    for (const n of ['3', '2', '1']) { camSay(n, 'count'); sfx.count(); await sleep(780); }
    await fly;
    camSay('');
    await dropIn();
  } else if (style === 'airball') {
    // 림에 닿지도 않고 옆으로 지나간다
    await approach({ x: 500 + side * 210, y: ON_RIM + 40, s: 0.9 }, 1400);
    sfx.aww();
    Arena.react('aww', 2200);
    crowdSay('aww');
    await moveBall([{ x: 500 + side * 520, y: 760, s: 0.8, r: ballPos.r + 200, o: 0 }], 700, 'ease-in');
    await sleep(300);
  } else if (style === 'free' || style === 'swish') {
    await approach({ x: 500, y: ON_RIM + 8, s: 0.92 }, style === 'free' ? 1700 : 1400);
    await dropIn();
  } else {
    await approach({ x: 500 + side * 72, y: ON_RIM, s: 0.95 }, 1400);
    if (style === 'roll' || style === 'rollout') {
      await rimBounces(1);
      await rimRoll(2200 + Math.random() * 900);
    } else {
      await rimBounces(1 + (Math.random() < 0.5 ? 1 : 0));
    }
    if (goal) await dropIn();
    else await popOut();
  }
  if (goal) await celebrate(k, sid, SHOT_LABEL[style] || '');
  await camClose();
}

// 다른 골대를 몇 곳 들를지: 빠르게면 거의 바로, 천천히면 더 많이
function pickBounces() {
  const r = Math.random();
  if (state.speed === 'fast') return r < 0.7 ? 0 : 1;
  if (state.speed === 'slow') return r < 0.2 ? 0 : r < 0.7 ? 1 : 2;
  return r < 0.4 ? 0 : r < 0.85 ? 1 : 2;
}
// 가중치 표에서 하나 뽑기
const weighted = (table) => { let r = Math.random() * table.reduce((t, [, w]) => t + w, 0); for (const [v, w] of table) if ((r -= w) < 0) return v; return table[0][0]; };

async function shoot(sid, kind) {
  const target = show.assign[sid];
  const open = Object.keys(show.cls.seats).filter((k) => !show.filled[k] && k !== target);
  const decoys = kind === 'free' ? 0 : Math.min(pickBounces(), open.length);
  const path = [...SeatAlgo.shuffle(open).slice(0, decoys), target];
  const finalStyle = kind === 'free' ? 'free' : kind === 'last' ? 'buzzer'
    : weighted(decoys === 0 ? [['swish', 25], ['bank', 20], ['dunk', 15], ['roll', 20], ['bounce', 20]] : [['roll', 30], ['bounce', 25], ['bank', 20], ['dunk', 10], ['swish', 15]]);

  sfx.drum();
  let from = launchPoint();
  for (let i = 0; i < path.length && !skipNow && !skipAll; i++) {
    const k = path[i];
    const hp = hoopEl(k);
    hp.classList.add('target');
    const to = rimPoint(k);
    await flyBall(from, to, i === 0 ? 1300 : 1100);
    ballEl.hidden = true;
    const final = i === path.length - 1;
    await visitHoop(k, sid, final ? finalStyle : weighted([['rollout', 35], ['bounceout', 35], ['boardout', 15], ['airball', 15]]));
    hp.classList.remove('target');
    from = to;
  }
  ballEl.hidden = true;
  ballEl.classList.remove('dribble');
  cam.hidden = true;
  cam.classList.remove('tense');
}

// 홈 → 쇼 입장: 전광판이 올라가고 코트가 평평해지며 다가온 뒤, 검게 어두워졌다 쇼 화면으로 밝아진다
async function enterArena() {
  const fade = $('fade');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('startBtn').disabled = $('resumeBtn').disabled = true;
  sfx.cheer();
  if (!reduce) {
    sfx.whoosh();
    const opt = (ms, easing = 'ease-in') => ({ duration: ms, easing, fill: 'forwards' });
    for (const sel of ['.home-top', '#startBtn', '#resumeBtn']) document.querySelector(sel).animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(24px)' }], opt(300, 'ease-out'));
    document.querySelector('.scoreboard').animate([{ transform: 'none' }, { transform: 'translateY(-75vh)' }], opt(1100));
    document.querySelector('.arena').animate(
      [{ transform: 'none' }, { transform: 'scale(2.4)' }],
      opt(1300, 'cubic-bezier(.5,0,.3,1)')
    );
    await sleepRaw(900);
  }
  await fade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, fill: 'forwards' }).finished;
}
async function fadeIntoShow() {
  // 홈 장면을 원래대로 돌려놓고(다음에 돌아왔을 때를 위해) 검은 화면을 걷어낸다
  for (const sel of ['.home-top', '#startBtn', '#resumeBtn', '.scoreboard', '.arena']) document.querySelector(sel).getAnimations().forEach((a) => a.cancel());
  $('startBtn').disabled = $('resumeBtn').disabled = false;
  await $('fade').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: 'ease-out', fill: 'forwards' }).finished;
}

async function startShow(resume = false) {
  const cls = cur();
  const prog = resume && resumable() ? state.progress : null;
  const res = prog ? { ok: true, assign: prog.assign } : SeatAlgo.assign(cls);
  if (!res.ok) {
    // 교실 TV에 보이는 화면이라 구체적인 이유(비밀 설정)는 말하지 않는다
    $('homeMsg').textContent = '아직 시작할 수 없습니다. 교사 설정 맨 위의 점검 결과를 확인하세요.';
    return;
  }
  ac();
  await enterArena();
  const benefitIds = SeatAlgo.shuffle(Object.keys(cls.benefit));
  const others = SeatAlgo.shuffle(cls.students.map((s) => s.id).filter((id) => !(id in cls.benefit)));
  show = { cls, assign: res.assign, order: prog ? prog.order : [...benefitIds, ...others], filled: {}, done: false };
  // 한 명 놓을 때마다 저장해 두면, 종이 울려 끊겨도 다음 시간에 같은 결과로 이어갈 수 있다
  state.progress = { classId: cls.id, assign: show.assign, order: show.order, next: prog ? prog.next : 0 };
  save();
  skipNow = skipAll = false;

  go('show');
  renderCourt();
  fadeIntoShow();
  $('jtClass').textContent = cls.name;
  $('jtNum').textContent = '0';
  $('jtTotal').textContent = show.order.length;
  $('ltPlay').hidden = false;
  $('ltDone').hidden = true;
  $('ctlHint').hidden = false;
  setMode('play');
  setShooter(0, '순위');
  $('ledPick').textContent = '';

  const from = prog ? prog.next : 0;
  for (const sid of show.order.slice(0, from)) placeStudent(sid);
  sfx.buzzer();
  await ledFlash(cls.name, 1400);
  await ledFlash(prog ? '이어서 진행' : '자리 드래프트', 1400);

  for (let i = from; i < show.order.length; i++) {
    const sid = show.order[i];
    skipNow = false;
    const kind = sid in cls.benefit ? 'free' : i === show.order.length - 1 ? 'last' : 'normal';
    setShooter(i, kind === 'free' ? '자유투' : kind === 'last' ? '마지막' : '순위');
    if (!skipAll) {
      if (kind === 'free') await ledFlash('자유투 사용', 1200);
      if (kind === 'last') await ledFlash('마지막 자리', 1200);
      const left = show.order.length - i;
      if (left <= 3 && kind !== 'free' && show.order.length > 3) {
        if (!document.body.classList.contains('clutch')) { document.body.classList.add('clutch'); await ledFlash('남은 3자리', 1200); }
      }
      // 룰렛 후보는 아직 자리를 못 받은 학생들
      const pool = show.order.slice(i).map(nameOf);
      if (i > 0) ledSet('');
      await waitShoot('다음 순위 추첨');
      // 막판에는 룰렛 동안 심장 소리, 남은 자리가 적을수록 빨라진다
      const beat = document.body.classList.contains('clutch') ? setInterval(sfx.heart, 260 + 160 * (show.order.length - i)) : null;
      await ledRoll(pool, nameOf(sid), kind === 'last' ? 1800 : 2600);
      clearInterval(beat);
      parkBall();
      await waitShoot();
    }
    if (skipAll) {
      ledSet(nameOf(sid));
      ballEl.hidden = true;
      placeStudent(sid);
      saveProgress(i + 1);
      sfx.pop();
      await sleepRaw(70);
      continue;
    }
    await shoot(sid, kind);
    placeStudent(sid);
    saveProgress(i + 1);
    await sleep(400);
    await revealPair(show.assign[sid], sid);
  }
  finishShow();
}

function saveProgress(next) {
  state.progress.next = next;
  save();
}

function finishShow() {
  show.done = true;
  state.progress = null;
  document.body.classList.remove('clutch');
  skipNow = skipAll = false; // 남은 학생 한 번에를 눌렀어도 마지막 연출은 보이게
  setMode('none');
  const cls = show.cls;
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const names = {};
  for (const s of cls.students) names[s.id] = s.name;
  // 끝까지 진행된 판만 저장 — 도중 새로고침은 무효
  show.entry = {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`,
    rows: cls.rows, cols: cls.cols, seats: Object.keys(cls.seats), assign: show.assign, names,
  };
  cls.history.push(show.entry);
  commit();
  $('ledLabel').textContent = '';
  $('ledPick').textContent = '';
  $('ledLeft').textContent = '0';
  $('ltPlay').hidden = true;
  $('ltDone').hidden = false;
  sfx.cheer();
  ledFlash('드래프트 종료', 0);
  // 마지막 환호가 잦아들면 단체 사진으로
  const entry = show.entry;
  setTimeout(() => { if (show && show.entry === entry && $('photo').hidden) openPhoto(show.cls.name, entry); }, 3200);
}

// ---------------- 단체 사진 ----------------
let photoData = null, photoPose = 'idle', photoTimer = null, photoShot = 0;
function drawPhoto() {
  if ($('photo').hidden) { clearInterval(photoTimer); photoTimer = null; return; }
  Arena.paintPhoto($('photoCanvas'), photoData, performance.now(), photoPose);
}
// 도트가 뭉개지지 않게 캔버스를 화면에 맞춰 확대 (버튼 줄 높이는 뺀다)
function fitPhoto() {
  const cv = $('photoCanvas'), bar = document.querySelector('#photo .controls').offsetHeight;
  const s = Math.min((innerWidth * 0.96) / cv.width, (innerHeight - bar - 24) / cv.height);
  cv.style.width = cv.width * s + 'px';
  cv.style.height = cv.height * s + 'px';
}
async function openPhoto(className, entry) {
  const names = {};
  for (const [sid, k] of Object.entries(entry.assign)) names[k] = entry.names[sid];
  photoData = { title: className, date: entry.date.slice(0, 10).replaceAll('-', '.'), rows: entry.rows, cols: entry.cols, seats: entry.seats, names };
  // 도트 글꼴이 준비되기 전에 그리면 이름이 기본 글꼴로 찍힌다
  await Promise.race([document.fonts.load('700 12px Galmuri11', className + Object.values(names).join('') + '0123456789.'), sleepRaw(1500)]).catch(() => {});
  $('photo').hidden = false;
  photoPose = 'idle';
  drawPhoto();
  fitPhoto();
  if (!photoTimer) photoTimer = setInterval(drawPhoto, 110);
  takePhoto();
}
// 3, 2, 1 → 찰칵(번쩍) → 다 같이 만세 → 다시 앉은 자세
async function takePhoto() {
  const my = ++photoShot, c = $('photoCount');
  photoPose = 'idle';
  for (const n of ['3', '2', '1']) {
    c.textContent = n;
    c.animate([{ transform: 'scale(1.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 260, easing: 'ease-out' });
    sfx.count();
    await sleepRaw(800);
    if (my !== photoShot || $('photo').hidden) return;
  }
  c.textContent = '';
  photoPose = 'cheer';
  sfx.shutter();
  $('photoFlash').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' });
  sfx.cheer();
  await sleepRaw(2800);
  if (my === photoShot) photoPose = 'idle';
}
function closePhoto() { photoShot++; $('photo').hidden = true; $('photoCount').textContent = ''; }
$('photoBtn').addEventListener('click', () => show && show.entry && openPhoto(show.cls.name, show.entry));
$('photoAgainBtn').addEventListener('click', takePhoto);
$('photoCloseBtn').addEventListener('click', closePhoto);
$('photoSaveBtn').addEventListener('click', () => {
  // 작은 도트 그림을 4배로 키워 저장 (흐려지지 않게 보간 끔)
  const src = $('photoCanvas'), out = document.createElement('canvas');
  out.width = src.width * 4; out.height = src.height * 4;
  const g = out.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(src, 0, 0, out.width, out.height);
  const a = h('a', { href: out.toDataURL('image/png'), download: `${photoData.title} 단체사진 ${photoData.date}.png` });
  a.click();
});
addEventListener('resize', () => { if (!$('photo').hidden) fitPhoto(); });

$('startBtn').addEventListener('click', () => startShow(false));
$('resumeBtn').addEventListener('click', () => startShow(true));
$('shootBtn').addEventListener('click', () => shootResolve && shootResolve());
$('skipBtn').addEventListener('click', () => requestSkip(false));
$('skipAllBtn').addEventListener('click', () => requestSkip(true));
$('homeBtn').addEventListener('click', () => { show = null; go('home'); });
$('printTeacherBtn').addEventListener('click', () => printEntry(show.cls.name, show.entry, 'teacher'));
$('printStudentBtn').addEventListener('click', () => printEntry(show.cls.name, show.entry, 'student'));
document.addEventListener('keydown', (e) => {
  if (!$('photo').hidden) { if (e.key === 'Escape') closePhoto(); return; }
  if ($('show').hidden || !show) return;
  if ((e.key === ' ' || e.key === 'Enter') && shootResolve) { e.preventDefault(); shootResolve(); }
  if (e.key === 'ArrowRight') { e.preventDefault(); requestSkip(false); }
  // 도중 중단: 처음 화면으로. 한 명 이상 놓였으면 홈에서 이어하기, 새로 시작하면 덮어쓴다
  if (e.key === 'Escape' && !show.done) location.reload();
});

// ---------------- 인쇄 ----------------
// teacher 시점: 교탁에 서서 학생을 보는 방향이라 180° 뒤집고 칠판이 종이 아래쪽
// 화면과 같은 농구 코트 컨셉: 연한 나무 바닥 + 코트 라인, 자리마다 백보드·림·그물
async function printEntry(className, entry, view) {
  const teacher = view === 'teacher';
  const bySeat = {};
  for (const [sid, k] of Object.entries(entry.assign)) bySeat[k] = entry.names[sid];
  const seatSet = new Set(entry.seats);
  const rows = [...Array(entry.rows).keys()].filter((r) => entry.seats.some((k) => SeatAlgo.parse(k)[0] === r));
  const cols = [...Array(entry.cols).keys()];
  if (teacher) { rows.reverse(); cols.reverse(); }
  const colHas = (c) => entry.seats.some((k) => SeatAlgo.parse(k)[1] === c);

  const grid = h('div', { class: 'p-grid', style: `grid-template-columns:${cols.map((c) => (colHas(c) ? '1fr' : '.35fr')).join(' ')};--rows:${rows.length}` });
  for (const r of rows)
    for (const c of cols) {
      const k = `${r},${c}`;
      grid.append(seatSet.has(k)
        ? h('div', { class: 'p-hoop' + (bySeat[k] ? '' : ' empty') },
            h('div', { class: 'p-board', style: `--n:${(bySeat[k] || '').length}` }, bySeat[k] || '빈자리'), h('div', { class: 'p-rim' }), h('div', { class: 'p-net' }))
        : h('div'));
    }
  const front = h('div', { class: 'p-front' }, '교탁');
  const [y, m, d] = entry.date.slice(0, 10).split('-').map(Number);
  const ball = document.querySelector('.ball-sprite');
  $('printArea').replaceChildren(
    h('div', { class: 'p-head' },
      ball ? h('img', { class: 'p-ball', src: ball.getAttribute('href'), alt: '' }) : '',
      h('h1', {}, `${className} 자리표`),
      h('span', { class: 'p-meta' }, `${y}년 ${m}월 ${d}일, ${teacher ? '교사 시점' : '학생 시점'}`)),
    h('div', { class: 'p-court' + (teacher ? ' teacher' : '') }, teacher ? '' : front, grid, teacher ? front : ''),
    // 교탁에 붙여 두는 용도라 수업 들어오시는 선생님께 드리는 인사
    teacher ? h('div', { class: 'p-note' },
      h('p', {}, `${className} 자리 배치는 위와 같습니다.`),
      h('p', {}, '혹시 자기 자리에 앉지 않은 학생이 있으면 편하게 알려 주세요. 바로 지도하겠습니다.'),
      h('p', { class: 'p-cheer' }, '오늘도 행복한 하루 되세요!'),
      h('span', { class: 'p-sign' }, `${className} 담임 드림`)) : ''
  );
  // 이름 글자에 해당하는 글꼴 조각이 아직 안 받아졌으면 인쇄에서 기본 글꼴로 빠지므로 먼저 받아 둔다
  const text = className + Object.values(bySeat).join('') + '자리표교탁빈자리담임드림';
  await Promise.race([document.fonts.load('20px "Black Han Sans"', text), sleepRaw(1500)]).catch(() => {});
  window.print();
}

// ---------------- 지난 자리표 ----------------
$('historyBtn').addEventListener('click', () => {
  const cls = cur();
  const list = $('historyList');
  list.replaceChildren(
    ...(cls.history.length
      ? [...cls.history].reverse().map((e) => h('div', { class: 'hist-item' },
          h('span', {}, e.date),
          h('div', { class: 'row' },
            h('button', { class: 'btn btn-sm', onclick: () => { $('historyDialog').close(); openPhoto(cls.name, e); } }, '단체 사진'),
            h('button', { class: 'btn btn-sm btn-primary', onclick: () => printEntry(cls.name, e, 'teacher') }, '교탁용 인쇄'),
            h('button', { class: 'btn btn-sm btn-ghost', onclick: () => printEntry(cls.name, e, 'student') }, '학생 시점 인쇄'))))
      : [h('p', { class: 'hint' }, '아직 저장된 자리표가 없어요.')])
  );
  $('historyDialog').showModal();
});

// ---------------- 교사 설정 ----------------
$('settingsBtn').addEventListener('click', () => go('settings'));
$('settingsDoneBtn').addEventListener('click', () => go('home'));

let tab = 'class';
for (const b of document.querySelectorAll('.tabs button'))
  b.addEventListener('click', () => { tab = b.dataset.tab; renderSettings(); });

function renderSettings() {
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  renderCheck();
  $('setBody').replaceChildren(...TABS[tab](cur()));
}
// 편집 → 정리·저장 → 다시 그리기
function update(fn) {
  fn(cur());
  commit();
  renderSettings();
}

function renderCheck() {
  const cls = cur();
  const res = SeatAlgo.assign(cls);
  const p = $('checkPanel');
  p.className = 'check-panel ' + (res.ok ? 'ok' : 'bad');
  const seatsN = Object.keys(cls.seats).length;
  p.replaceChildren(
    h('b', {}, res.ok ? `시작할 수 있습니다. 학생 ${cls.students.length}명, 좌석 ${seatsN}개` : '아직 시작할 수 없습니다'),
    (res.errors.length || res.warnings.length) ? h('ul', {}, [...res.errors, ...res.warnings].map((m) => h('li', {}, m))) : ''
  );
}

const studentOptions = (cls, selected, blank = '학생 선택') => [
  h('option', { value: '' }, blank),
  ...cls.students.map((s) => h('option', { value: s.id, selected: s.id === selected }, s.name)),
];
const seatOptions = (cls, selected, blank = '없음') => [
  h('option', { value: '' }, blank),
  ...Object.keys(cls.seats).sort((a, b) => { const [r1, c1] = SeatAlgo.parse(a), [r2, c2] = SeatAlgo.parse(b); return r1 - r2 || c1 - c2; })
    .map((k) => h('option', { value: k, selected: k === selected }, seatLabel(k) + (cls.seats[k] ? ` (${cls.seats[k] === 'M' ? '남' : '여'})` : ''))),
];

const TABS = {
  class(cls) {
    return [
      h('div', { class: 'card' },
        h('h3', {}, '반 이름'),
        h('div', { class: 'row' },
          h('input', { type: 'text', value: cls.name, maxlength: 30, 'aria-label': '반 이름', onchange: (e) => update((c) => { c.name = e.target.value; }) }),
          h('button', { class: 'btn', onclick: () => { const c = defaultClass('새 반', false); state.classes.push(c); state.currentId = c.id; save(); renderSettings(); toast('새 반을 만들었어요. 배치도와 명단을 채워 주세요.'); } }, '새 반 만들기'),
          h('button', { class: 'btn btn-danger', onclick: () => {
            if (state.classes.length === 1) return toast('반이 하나뿐이라 지울 수 없어요.');
            if (!confirm(`'${cls.name}'의 명단, 설정, 기록을 모두 지울까요?`)) return;
            state.classes = state.classes.filter((c) => c.id !== cls.id);
            state.currentId = state.classes[0].id;
            save(); renderSettings();
          } }, '이 반 삭제')),
        h('p', { class: 'hint' }, '다른 반 편집은 홈 화면에서 반을 바꾼 뒤 다시 들어오세요.')),
    ];
  },

  layout(cls) {
    const cycle = { undefined: '', '': 'M', M: 'F', F: undefined };
    const editor = h('div', { class: 'editor', style: `grid-template-columns: repeat(${cls.cols}, var(--cell, 62px))` },
      h('div', { class: 'front', style: `grid-column: 1 / -1` }, '칠판 (교실 앞)'));
    for (let r = 0; r < cls.rows; r++)
      for (let c = 0; c < cls.cols; c++) {
        const k = `${r},${c}`;
        const g = cls.seats[k];
        editor.append(h('button', {
          class: 'cell' + (g !== undefined ? ' on' : '') + (g ? ' ' + g : ''),
          title: seatLabel(k),
          onclick: () => update((cl) => { const n = cycle[cl.seats[k]]; if (n === undefined) delete cl.seats[k]; else cl.seats[k] = n; }),
        }, g === undefined ? '' : g === 'M' ? '남' : g === 'F' ? '여' : '좌석'));
      }
    // 빠른 배치: 짝(2명씩 붙이고 사이 통로) / 한 자리씩(통로 없이 나란히, 통로는 교사가 칸을 눌러 직접). 가로 칸은 최대 14
    // 지금 배치도에서 좌석이 가장 많은 줄의 자리 수를 보여 준다 (다시 그려도 입력값이 6으로 돌아가지 않게)
    const rowCounts = {};
    for (const k in cls.seats) { const r = SeatAlgo.parse(k)[0]; rowCounts[r] = (rowCounts[r] || 0) + 1; }
    const perRow = h('input', { type: 'number', min: 1, max: 14, value: Math.max(0, ...Object.values(rowCounts)) || 6, style: 'width:60px', 'aria-label': '한 줄 자리 수' });
    const makeLayout = (pair) => update((cl) => {
      const n = Math.max(1, cl.students.length);
      const per = pair ? Math.min(10, Math.max(2, 2 * Math.round((parseInt(perRow.value, 10) || 6) / 2))) : Math.min(14, Math.max(1, parseInt(perRow.value, 10) || 6));
      const colsOf = pair ? Array.from({ length: per / 2 }, (_, d) => [3 * d, 3 * d + 1]).flat() : Array.from({ length: per }, (_, i) => i);
      cl.single = !pair;
      cl.cols = colsOf[colsOf.length - 1] + 1;
      cl.rows = Math.min(12, Math.ceil(n / per));
      cl.seats = {};
      for (let r = 0; r < cl.rows; r++) for (const c of colsOf) cl.seats[`${r},${c}`] = '';
      perRow.value = per;
    });
    const num = (label, key, max) => h('label', { class: 'row' }, label,
      h('input', { type: 'number', min: 1, max, value: cls[key], style: 'width:70px', onchange: (e) => update((cl) => { cl[key] = Math.max(1, Math.min(max, parseInt(e.target.value, 10) || 1)); }) }));
    return [
      h('div', { class: 'card' },
        h('h3', {}, '자리 배치도'),
        h('p', { class: 'hint' }, '칸을 누를 때마다 빈칸 → 좌석 → 남 좌석 → 여 좌석 → 빈칸 순서로 바뀌어요. 빈칸은 통로가 돼요. 남/여 표시는 비밀 설정이라 쇼 화면에는 절대 나오지 않아요.'),
        h('div', { class: 'row' }, num('세로 줄 수', 'rows', 12), num('가로 칸 수', 'cols', 14),
          h('button', { class: 'btn btn-sm', onclick: () => update((cl) => { for (let r = 0; r < cl.rows; r++) for (let c = 0; c < cl.cols; c++) if (!(`${r},${c}` in cl.seats)) cl.seats[`${r},${c}`] = ''; }) }, '모두 좌석으로'),
          h('button', { class: 'btn btn-sm', onclick: () => update((cl) => { for (const k in cl.seats) cl.seats[k] = ''; }) }, '남/여 지정 모두 지우기'),
          h('button', { class: 'btn btn-sm', onclick: () => update((cl) => { cl.seats = {}; }) }, '모두 비우기')),
        h('div', { class: 'row' }, h('label', { class: 'row' }, '한 줄 자리 수', perRow),
          h('button', { class: 'btn btn-sm', onclick: () => makeLayout(true) }, '짝 배치로 만들기'),
          h('button', { class: 'btn btn-sm', onclick: () => makeLayout(false) }, '한 자리씩 배치로 만들기')),
        h('p', { class: 'hint' }, '학생 수에 맞춰 줄 수를 정하고 지금 배치도를 새로 그려요. 남/여 좌석 지정은 지워지니 필요하면 다시 눌러 주세요. 한 자리씩 배치는 통로 없이 나란히 놓여요. 통로가 필요하면 그 칸을 눌러 빈칸으로 바꾸면 돼요.'),
        h('label', { class: 'row' },
          h('input', { type: 'checkbox', checked: cls.single, onchange: (e) => update((cl) => { cl.single = e.target.checked; }) }),
          h('b', {}, '한 자리씩 배치 (옆자리를 짝으로 치지 않기)')),
        h('p', { class: 'hint' }, '켜 두면 옆에 붙은 자리라도 짝 연출과 지난번 짝 피하기가 적용되지 않아요. 슛할 때는 좌우 가장 가까운 친구가 반응해요.'),
        h('div', { class: 'legend' }, h('span', {}, h('i'), '좌석(상관없음)'), h('span', {}, h('i', { style: 'background:rgba(59,130,246,.5)' }), '남 좌석'), h('span', {}, h('i', { style: 'background:rgba(236,72,153,.5)' }), '여 좌석'), h('span', {}, h('i', { style: 'border-style:dashed;opacity:.5' }), '빈칸/통로')),
        editor),
    ];
  },

  students(cls) {
    const ta = h('textarea', { placeholder: '한 줄에 한 명씩 붙여넣으세요.\n이름 뒤에 남/여를 붙이면 성별도 함께 입력돼요.\n\n김민준 남\n이서연 여\n박지훈', 'aria-label': '학생 명단 붙여넣기' });
    const genderSel = (s) => h('select', { 'aria-label': `${s.name} 성별`, onchange: (e) => update(() => { s.gender = e.target.value; }) },
      h('option', { value: '', selected: !s.gender }, '—'), h('option', { value: 'M', selected: s.gender === 'M' }, '남'), h('option', { value: 'F', selected: s.gender === 'F' }, '여'));
    return [
      h('div', { class: 'card' },
        h('h3', {}, '명단 붙여넣기'),
        ta,
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-primary', onclick: () => update((cl) => {
            for (const line of ta.value.split('\n')) {
              const m = line.trim().match(/^(.+?)(?:\s+(남|여|M|F|m|f))?$/);
              if (!m) continue;
              const g = { 남: 'M', M: 'M', m: 'M', 여: 'F', F: 'F', f: 'F' }[m[2]] || '';
              cl.students.push({ id: newId(), name: m[1].trim(), gender: g });
            }
          }) }, '명단에 추가'),
          h('span', { class: 'hint' }, '성별은 선택 사항이에요. 남/여 좌석을 쓸 때만 필요해요.'))),
      h('div', { class: 'card' },
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('h3', {}, `학생 ${cls.students.length}명`),
          cls.students.length ? h('button', { class: 'btn btn-sm btn-danger', onclick: () => { if (confirm('명단을 모두 지울까요? 고정석·자유투·떨어뜨리기 설정도 함께 지워져요.')) update((cl) => { cl.students = []; }); } }, '전체 삭제') : ''),
        h('table', { class: 'list' },
          h('tr', {}, h('th', {}, '#'), h('th', {}, '이름'), h('th', {}, '성별 (비공개)'), h('th', {}, '')),
          cls.students.map((s, i) => h('tr', {},
            h('td', {}, i + 1),
            h('td', {}, h('input', { type: 'text', value: s.name, maxlength: 20, 'aria-label': '이름', onchange: (e) => update(() => { if (e.target.value.trim()) s.name = e.target.value; }) })),
            h('td', {}, genderSel(s)),
            h('td', {}, h('button', { class: 'btn btn-sm btn-danger', onclick: () => update((cl) => { cl.students = cl.students.filter((x) => x.id !== s.id); }) }, '삭제')))))),
    ];
  },

  secret(cls) {
    const nameOf = (id) => (cls.students.find((s) => s.id === id) || {}).name;
    const zoneSel = (s) => h('select', { 'aria-label': `${s.name} 구역`, onchange: (e) => update((cl) => { if (e.target.value) cl.zones[s.id] = +e.target.value; else delete cl.zones[s.id]; }) },
      h('option', { value: '' }, '제한 없음'),
      Array.from({ length: cls.rows - 1 }, (_, i) => h('option', { value: i + 1, selected: cls.zones[s.id] === i + 1 }, `앞 ${i + 1}줄 안`)));
    const fixSel = (s) => h('select', { 'aria-label': `${s.name} 고정석`, onchange: (e) => update((cl) => { if (e.target.value) cl.fixed[s.id] = e.target.value; else delete cl.fixed[s.id]; }) },
      seatOptions(cls, cls.fixed[s.id]));
    const a = h('select', { 'aria-label': '학생 A' }, studentOptions(cls));
    const b = h('select', { 'aria-label': '학생 B' }, studentOptions(cls));
    return [
      h('p', { class: 'set-warn' }, '여기 설정은 쇼 화면과 인쇄물에 절대 나오지 않아요. 고정석 학생도 다른 학생처럼 슛을 쏘고, 공은 결국 지정한 자리로 들어가요.'),
      h('div', { class: 'card' },
        h('h3', {}, '떨어뜨리기'),
        h('p', { class: 'hint' }, '두 학생이 앞뒤·옆·대각선으로 붙지 않게 해요.'),
        h('div', { class: 'row' }, a, '↔', b,
          h('button', { class: 'btn', onclick: () => {
            if (!a.value || !b.value || a.value === b.value) return toast('서로 다른 두 학생을 골라 주세요.');
            update((cl) => cl.separations.push([a.value, b.value]));
          } }, '추가')),
        cls.separations.length
          ? h('div', { class: 'row' }, cls.separations.map(([x, y], i) => h('span', { class: 'btn btn-sm' }, `${nameOf(x)} ↔ ${nameOf(y)} `,
              h('button', { class: 'btn btn-sm btn-danger', 'aria-label': '삭제', onclick: () => update((cl) => cl.separations.splice(i, 1)) }, '삭제'))))
          : h('p', { class: 'hint' }, '아직 없어요.')),
      h('div', { class: 'card' },
        h('label', { class: 'row' },
          h('input', { type: 'checkbox', checked: cls.avoidLastPairs, onchange: (e) => update((cl) => { cl.avoidLastPairs = e.target.checked; }) }),
          h('b', {}, '지난번 짝 피하기')),
        h('p', { class: 'hint' }, '직전 자리표에서 짝이었던 학생끼리 다시 짝이 되지 않게 해요. 다른 조건 때문에 불가능하면 이번만 일부 풀고 위 점검 칸에 알려드려요.')),
      h('div', { class: 'card' },
        h('h3', {}, '고정석 · 구역'),
        h('p', { class: 'hint' }, '고정석은 정확한 자리, 구역은 "앞 N줄 안 아무 데나"예요. 시력 문제라면 구역이 매번 같은 자리가 아니라서 덜 티가 나요.'),
        cls.students.length
          ? h('table', { class: 'list' }, h('tr', {}, h('th', {}, '이름'), h('th', {}, '고정석'), h('th', {}, '구역')),
              cls.students.map((s) => h('tr', {}, h('td', {}, s.name), h('td', {}, fixSel(s)), h('td', {}, zoneSel(s)))))
          : h('p', { class: 'hint' }, '먼저 학생 명단을 입력해 주세요.')),
    ];
  },

  benefit(cls) {
    const nameOf = (id) => (cls.students.find((s) => s.id === id) || {}).name;
    const st = h('select', { 'aria-label': '학생' }, studentOptions(cls));
    const se = h('select', { 'aria-label': '좌석' }, seatOptions(cls, '', '좌석 선택'));
    const list = Object.entries(cls.benefit);
    return [
      h('div', { class: 'card' },
        h('h3', {}, '자유투 (좌석선택권)'),
        h('p', { class: 'hint' }, '좌석선택권을 받은 학생에게 원하는 자리를 미리 받아 여기에 입력하세요. 쇼 맨 처음에 "자유투!" 연출과 함께 그 자리로 바로 들어가요. 미리 받아두면 비밀 조건과 부딪히는 자리를 TV 앞이 아니라 조용히 조율할 수 있어요.'),
        h('div', { class: 'row' }, st, '→', se,
          h('button', { class: 'btn btn-primary', onclick: () => {
            if (!st.value || !se.value) return toast('학생과 좌석을 골라 주세요.');
            update((cl) => { cl.benefit[st.value] = se.value; });
          } }, '추가')),
        list.length
          ? h('table', { class: 'list' }, list.map(([sid, k]) => h('tr', {}, h('td', {}, nameOf(sid)), h('td', {}, seatLabel(k)),
              h('td', {}, h('button', { class: 'btn btn-sm btn-danger', onclick: () => update((cl) => { delete cl.benefit[sid]; }) }, '삭제')))))
          : h('p', { class: 'hint' }, '이번에는 자유투 사용자가 없어요.')),
    ];
  },

  data(cls) {
    const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: importFile });
    return [
      h('div', { class: 'card' },
        h('h3', {}, '지난 자리표 기록'),
        h('p', { class: 'hint' }, '쇼가 끝날 때마다 자동 저장돼요. 다시 해야 한다면 여기서 해당 기록을 지우세요. ("지난번 짝 피하기"는 가장 최근 기록을 기준으로 해요.)'),
        cls.history.length
          ? [...cls.history].map((e, i) => ({ e, i })).reverse().map(({ e, i }) => h('div', { class: 'hist-item' }, h('span', {}, e.date),
              h('div', { class: 'row' },
                h('button', { class: 'btn btn-sm', onclick: () => printEntry(cls.name, e, 'teacher') }, '인쇄'),
                h('button', { class: 'btn btn-sm btn-danger', onclick: () => { if (confirm(`${e.date} 기록을 지울까요?`)) update((cl) => cl.history.splice(i, 1)); } }, '삭제'))))
          : h('p', { class: 'hint' }, '아직 기록이 없어요.')),
      h('div', { class: 'card' },
        h('h3', {}, '반 설정 파일 (다른 컴퓨터로 옮기기)'),
        h('p', { class: 'hint' }, '교무실 PC에서 설정했다면 파일로 내보내 USB 등으로 교실 PC에 가져오세요. 파일에는 비밀 설정도 들어 있으니 보관에 주의하세요.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: () => exportClass(cls) }, '이 반 내보내기'),
          h('button', { class: 'btn', onclick: () => file.click() }, '반 가져오기'), file)),
    ];
  },
};

function exportClass(cls) {
  const blob = new Blob([JSON.stringify({ app: 'seat-draft', version: 1, class: cls }, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `자리바꾸기_${cls.name}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importFile(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const cls = isObj(data) && data.app === 'seat-draft' ? sanitizeClass(data.class) : null;
    if (!cls) return toast('자리바꾸기 설정 파일이 아니에요.');
    cls.id = newId(); // 같은 파일을 두 번 가져와도 충돌하지 않게
    state.classes.push(cls);
    state.currentId = cls.id;
    save();
    renderSettings();
    toast(`'${cls.name}'을(를) 가져왔어요.`);
  } catch {
    toast('파일을 읽을 수 없어요.');
  }
}

save(); // 처음 연 경우 예시 반을 바로 저장해 새로고침해도 같은 반이 유지되게
renderMute();
go('home');
