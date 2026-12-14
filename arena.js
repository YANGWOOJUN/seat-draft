// 첫 화면 배경: 320x180 픽셀 도트 경기장. CSS가 도트를 뭉개지 않고 확대한다.
(function () {
  const W = 320, H = 180;
  // 사이드라인 쪽 중계 카메라 시점. 코트 단위는 피트: x 0~94(길이), y 0(먼 사이드라인)~50(가까운), h 높이
  const F = 319, CAM_D = 75, CAM_H = 35.3, HORIZON = 18;
  const proj = (x, y, h = 0) => { const z = CAM_D + 50 - y; return [160 + (F * (x - 47)) / z, HORIZON + (F * (CAM_H - h)) / z]; };
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  // 위치 기반 해시: 새로고침해도 관중·마루 무늬가 같다
  const hash = (a, b) => { let n = (a * 374761393 + b * 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

  const C = {
    ceiling: rgb('#05080F'), standA: rgb('#0E1628'), standB: rgb('#0B1220'), stair: rgb('#1A2438'),
    wood: rgb('#C98B4E'), paint: rgb('#1E3A66'), apron: rgb('#152B4D'), line: rgb('#EEF1F5'),
    ribbon: rgb('#0A0E16'), ledOff: rgb('#3A2A08'), ledOn: rgb('#FFB000'),
    pole: rgb('#2C3444'), glass: rgb('#B9C6D6'), frame: rgb('#F4F6F9'), rim: rgb('#D9480F'), net: rgb('#DADFE6'),
  };
  const SHIRTS = ['#3B4A66', '#5A2E35', '#2E5A4A', '#6B5B3A', '#4A3B66', '#7A7F8A', '#1F2A40', '#8C3B2E', '#C98B4E', '#D9480F', '#EEF1F5'].map(rgb);
  const HAIR = ['#14100C', '#241A12', '#3A2A1C', '#0E0E12'].map(rgb);
  const SKIN = ['#C99A78', '#B07F5E', '#DDB08C', '#E3BC9A'].map(rgb);
  const RIBBON_Y = 99, FLOOR_FROM = 105;

  // 관중 반응: cheer(골, 뛰며 두 팔) / aww(튕김, 머리 감싸기) / tense(림 돌 때, 다들 멈춤)
  let reaction = null, reactionUntil = 0, friends = [];
  const reacting = (t) => (t < reactionUntil ? reaction : null);

  // 사람 한 명: 머리 2칸, 몸 3칸. s배로 키워 그리고 pose에 따라 팔을 더한다
  function drawPerson(buf, x, y, p, dim, s, pose, outline) {
    if (outline) for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) drawPerson(buf, x + ox, y + oy, { hair: outline, skin: outline, shirt: outline }, 1, s, pose);
    const px = (ux, uy, c, k = dim) => { for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) put(buf, x + ux * s + i, y + uy * s + j, c, k); };
    px(0, 0, p.hair); px(1, 0, p.hair); px(0, 1, p.skin); px(1, 1, p.skin);
    for (let ux = 0; ux <= 2; ux++) { px(ux, 2, p.shirt); px(ux, 3, p.shirt); }
    if (pose === 'up') { px(-1, 0, p.skin); px(-1, 1, p.shirt); px(3, 0, p.skin); px(3, 1, p.shirt); }
    if (pose === 'head') { px(0, -1, p.skin); px(1, -1, p.skin); px(-1, 1, p.shirt); px(2, -1, p.shirt); }
  }

  function put(buf, X, Y, c, k = 1) {
    X = Math.round(X); Y = Math.round(Y);
    if (X < 0 || X >= W || Y < 0 || Y >= H) return;
    const i = (Y * W + X) * 4;
    buf[i] = c[0] * k; buf[i + 1] = c[1] * k; buf[i + 2] = c[2] * k; buf[i + 3] = 255;
  }
  // 코트 위 곡선을 촘촘히 찍어 1픽셀 선으로 그린다
  function trace(buf, fn, from, to, c, step = 0.03, pj = proj) {
    for (let t = from; t <= to; t += step) { const [x, y] = fn(t); const [X, Y] = pj(x, y); put(buf, X, Y, c, light(X)); }
  }
  // 코트 가운데가 조명을 받아 밝고 양 끝으로 갈수록 어둡다
  const light = (X) => 1.06 - 0.4 * ((X - 160) / 170) ** 2;

  function buildBase() {
    const buf = new Uint8ClampedArray(W * H * 4);
    for (let Y = 0; Y < H; Y++) {
      for (let X = 0; X < W; X++) {
        let c, k = 1;
        if (Y >= FLOOR_FROM) {
          const z = (F * CAM_H) / (Y + 0.5 - HORIZON);
          const y = 50 - (z - CAM_D), x = 47 + ((X + 0.5 - 160) * z) / F;
          const inCourt = x >= 0 && x <= 94 && y >= 0 && y <= 50;
          const inKey = (x < 19 || x > 75) && y >= 17 && y <= 33;
          const inCircle = (x - 47) ** 2 + (y - 25) ** 2 < 36;
          if (!inCourt) c = C.apron;
          else if (inKey || inCircle) c = C.paint;
          else {
            // 마루: 길이 방향 판자, 판자마다 이음매 위치와 색이 조금씩 다르다
            const plank = Math.floor(y / 0.8), seg = Math.floor((x + hash(plank, 0) * 9) / 9);
            const tone = (hash(plank, seg) - 0.5) * 26;
            c = C.wood.map((v) => v + tone);
          }
          k = light(X);
        } else if (Y >= RIBBON_Y) {
          c = C.ribbon;
        } else if (Y < 20) {
          c = C.ceiling;
        } else {
          c = X % 64 < 2 ? C.stair : Math.floor((Y - 20) / 5) % 2 ? C.standA : C.standB;
        }
        put(buf, X, Y, c, k);
      }
    }
    const L = C.line;
    const seg = (x1, y1, x2, y2) => trace(buf, (t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t], 0, 1, L);
    const arc = (cx, cy, r, a1, a2) => trace(buf, (t) => [cx + r * Math.cos(t), cy + r * Math.sin(t)], a1, a2, L, 0.03 / r);
    // 거리에 비례해 샘플 간격이 늘어나지 않도록 직선은 길이에 맞춰 잘게 나눈다
    const line = (x1, y1, x2, y2) => { const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1)); for (let i = 0; i < n; i++) seg(x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n, x1 + ((x2 - x1) * (i + 1)) / n, y1 + ((y2 - y1) * (i + 1)) / n); };
    line(0, 0, 94, 0); line(0, 50, 94, 50); line(0, 0, 0, 50); line(94, 0, 94, 50); line(47, 0, 47, 50);
    arc(47, 25, 6, 0, Math.PI * 2);
    const a3 = Math.asin(22 / 23.75);
    for (const [bx, d] of [[0, 1], [94, -1]]) {
      const kx = bx + 19 * d;
      line(bx, 17, kx, 17); line(bx, 33, kx, 33); line(kx, 17, kx, 33);
      arc(kx, 25, 6, 0, Math.PI * 2);
      line(bx, 3, bx + 14 * d, 3); line(bx, 47, bx + 14 * d, 47);
      if (d > 0) arc(bx + 5.25, 25, 23.75, -a3, a3); else arc(bx - 5.25, 25, 23.75, Math.PI - a3, Math.PI + a3);
    }
    return buf;
  }

  // 골대는 관중 위에 겹치므로 따로 모아 매 프레임 마지막에 찍는다
  function buildHoops() {
    const px = new Uint8ClampedArray(W * H * 4);
    for (const [bx, d] of [[0, 1], [94, -1]]) {
      const bd = bx + 4 * d;
      for (let t = 0; t <= 1; t += 0.01) { const [X, Y] = proj(bx - 4 * d + 8 * d * t, 25, 12.6); put(px, X, Y, C.pole); put(px, X, Y + 1, C.pole); }
      for (let y = 22; y <= 28; y += 0.04) for (let h = 9.5; h <= 13; h += 0.04) {
        const edge = y < 22.15 || y > 27.85 || h < 9.65 || h > 12.85;
        const box = (Math.abs(y - 24) < 0.1 || Math.abs(y - 26) < 0.1) && h >= 10 && h <= 11.5 || (Math.abs(h - 10) < 0.1 || Math.abs(h - 11.5) < 0.1) && y >= 24 && y <= 26;
        const [X, Y] = proj(bd, y, h);
        put(px, X, Y, edge ? C.frame : box ? C.rim : C.glass);
      }
      const rx = bx + 5.25 * d;
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) for (let h = 8.6; h <= 10; h += 0.05) {
        const r = 0.45 + (0.3 * (h - 8.6)) / 1.4, [X, Y] = proj(rx + r * Math.cos(a), 25 + r * Math.sin(a), h);
        put(px, X, Y, C.net);
      }
      for (let a = 0; a < Math.PI * 2; a += 0.05) { const [X, Y] = proj(rx + 0.75 * Math.cos(a), 25 + 0.75 * Math.sin(a), 10); put(px, X, Y, C.rim); }
    }
    return px;
  }

  function buildPeople(top = 22, bottom = RIBBON_Y) {
    const list = [], rows = Math.floor((bottom - top - 4) / 5);
    for (let r = 0; top + r * 5 + 4 <= bottom; r++) {
      for (let x = (r % 2) * 2; x < W; x += 4) {
        if (x % 64 < 3 || hash(r, x) < 0.08) continue;
        const pick = (arr, s) => arr[Math.floor(hash(r * 7 + s, x) * arr.length)];
        list.push({ x, y: top + r * 5, shirt: pick(SHIRTS, 1), hair: pick(HAIR, 2), skin: pick(SKIN, 3), dim: 0.35 + (0.6 * r) / rows, phase: hash(x, r) * 40 });
      }
    }
    return list;
  }

  // 관중·리본 보드·플래시는 첫 화면과 클로즈업이 같이 쓴다
  function frame(sc, t) {
    const buf = sc.img.data, rx = reacting(t), cheer = rx === 'cheer';
    buf.set(sc.base);
    for (const p of sc.people) {
      // 평소엔 몇 명씩 들썩이고, 반응 중엔 대부분(약 70%)이 같은 동작을 한다
      const joins = rx && (p.phase % 10) < 7;
      const up = joins && cheer ? (Math.floor(t / 110 + p.phase) % 2) * 2 : !rx && Math.sin(t / 260 + p.phase) > 0.93 ? 1 : 0;
      drawPerson(buf, p.x, p.y - up, p, p.dim, 1, joins ? (cheer ? 'up' : rx === 'aww' ? 'head' : null) : null);
    }
    // 리본 보드: 점등된 LED가 오른쪽으로 흐른다
    const off = Math.floor(t / 70);
    for (let X = 0; X < W; X += 2) for (let row = 0; row < 3; row++) {
      const d = (X + off * 2) % 24, on = d >= row * 2 && d < row * 2 + 6 && (X + off * 2) % 96 < 60;
      put(buf, X, sc.ribbonY + 1 + row * 2, on ? C.ledOn : C.ledOff);
    }
    if (sc.hasFriend) for (const f of friends) drawFriend(buf, t, rx, f.side === 'R' ? FRIEND_XR : FRIEND_X);
    const hp = sc.overlay;
    if (hp) for (let i = 0; i < hp.length; i += 4) if (hp[i + 3]) { buf[i] = hp[i]; buf[i + 1] = hp[i + 1]; buf[i + 2] = hp[i + 2]; }
    // 관중석 카메라 플래시
    if (Math.random() < (cheer ? 0.6 : 0.06)) { const p = sc.people[Math.floor(Math.random() * sc.people.length)]; sc.flashes.push({ x: p.x, y: p.y, life: 2 }); }
    sc.flashes = sc.flashes.filter((f) => {
      const k = f.life / 2;
      put(buf, f.x, f.y, C.frame); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(buf, f.x + dx, f.y + dy, C.frame, 0.6 * k);
      return --f.life > 0;
    });
    sc.ctx.putImageData(sc.img, 0, 0);
  }

  function run(sc, canvas, build) {
    if (!sc.ctx) {
      sc.ctx = canvas.getContext('2d');
      sc.img = sc.ctx.createImageData(W, H);
      sc.flashes = [];
      build(sc);
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { frame(sc, 0); return; }
    if (sc.raf) return;
    let last = 0;
    const loop = (t) => {
      if (sc.ctx.canvas.closest('[hidden]')) { sc.raf = null; return; }
      if (t - last > 110) { last = t; frame(sc, t); }
      sc.raf = requestAnimationFrame(loop);
    };
    sc.raf = requestAnimationFrame(loop);
  }

  // 옆자리 친구: 골대 왼쪽 코트사이드(리본 보드 앞)에 선 10x12 도트 인물, 주황 저지 + 어두운 테두리 + 뒤 조명.
  // 위치는 CSS .cam-friend 이름표와 맞춘다 (왼쪽 가운데 102칸, 오른쪽은 화면 가운데 160칸 기준 대칭 218칸)
  const FRIEND_X = 97, FRIEND_XR = 213, FRIEND_FLOOR = 100;
  const POSES = {
    idle: ['...hhhh...', '..hhhhhh..', '..hssssh..', '..ssssss..', '...ssss...', '..jjjjjj..', '.jjjjjjjj.', '.jjjjjjjj.', '.sjjjjjjs.', '.sjjjjjjs.', '..jjjjjj..', '..jjjjjj..'],
    up: ['s..hhhh..s', 's.hhhhhh.s', 'j.hssssh.j', 'j.ssssss.j', 'jj.ssss.jj', '.jjjjjjjj.', '..jjjjjj..', '..jjjjjj..', '..jjjjjj..', '..jjjjjj..', '..jjjjjj..', '..jjjjjj..'],
    head: ['..sshhss..', '.jhhhhhhj.', 'j.hssssh.j', 'j.ssssss.j', '.j.ssss.j.', '..jjjjjj..', '.jjjjjjjj.', '.jjjjjjjj.', '..jjjjjj..', '..jjjjjj..', '..jjjjjj..', '..jjjjjj..'],
  };
  const FC = { h: rgb('#14100C'), s: rgb('#DDB08C'), j: rgb('#FFB000') }, OUT = rgb('#05090F');
  function drawFriend(buf, t, rx, FX) {
    // 조명: 친구 뒤 관중석을 밝게
    for (let y = FRIEND_FLOOR - 26; y < FRIEND_FLOOR; y++) for (let x = FX - 12; x < FX + 22; x++) {
      const dx = (x - FX - 5) / 17, dy = (y - FRIEND_FLOOR + 10) / 14;
      if (dx * dx + dy * dy > 1 || y >= CAM_RIBBON) continue;
      const i = (y * W + x) * 4; buf[i] = Math.min(255, buf[i] * 1.6 + 16); buf[i + 1] = Math.min(255, buf[i + 1] * 1.6 + 16); buf[i + 2] = Math.min(255, buf[i + 2] * 1.6 + 20);
    }
    const pose = POSES[rx === 'cheer' ? 'up' : rx === 'aww' || rx === 'tense' ? 'head' : 'idle'];
    const jump = rx === 'cheer' ? (Math.floor(t / 110) % 2) * 2 : rx ? 0 : Math.floor(t / 600) % 2;
    const top = FRIEND_FLOOR - pose.length - jump;
    const on = (x, y) => pose[y] && pose[y][x] && pose[y][x] !== '.';
    for (let y = -1; y <= pose.length; y++) for (let x = -1; x <= 10; x++) {
      if (on(x, y)) put(buf, FX + x, top + y, FC[pose[y][x]]);
      else if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) put(buf, FX + x, top + y, OUT);
    }
  }

  // 클로즈업 배경: 코트 안에서 골대 쪽(베이스라인)을 바라본 장면.
  // 바닥 판자는 화면 안쪽으로 모이고, 가운데에 페인트존. 지평선 아래 100행이 골대 SVG의 y=500과 맞물린다
  const CF = 300, CH = 12, CV = 60, CHZ = 50, CAM_FLOOR = 100, CAM_RIBBON = 92;
  const cproj = (u, v) => [160 + (CF * u) / (CV - v), CHZ + (CF * CH) / (CV - v)];
  function buildCamBase() {
    const buf = new Uint8ClampedArray(W * H * 4);
    for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
      let c, k = 1;
      if (Y >= CAM_FLOOR) {
        const z = (CF * CH) / (Y + 0.5 - CHZ), v = CV - z, u = ((X + 0.5 - 160) * z) / CF;
        if (v < 0) c = C.apron;
        else if (Math.abs(u) < 8 && v < 19) c = C.paint;
        else {
          const plank = Math.floor(u / 0.8), seg = Math.floor((v + hash(plank, 2) * 9) / 9);
          c = C.wood.map((x) => x + (hash(plank, seg) - 0.5) * 26);
        }
        k = light(X);
      } else if (Y >= CAM_RIBBON) c = C.ribbon;
      else if (Y < 6) c = C.ceiling;
      else c = X % 64 < 2 ? C.stair : Math.floor((Y - 6) / 5) % 2 ? C.standA : C.standB;
      put(buf, X, Y, c, k);
    }
    const L = C.line;
    const seg = (u1, v1, u2, v2) => trace(buf, (t) => [u1 + (u2 - u1) * t, v1 + (v2 - v1) * t], 0, 1, L, 0.0004, cproj);
    seg(-60, 0, 60, 0); seg(-8, 0, -8, 19); seg(8, 0, 8, 19); seg(-8, 19, 8, 19);
    trace(buf, (t) => [4 * Math.cos(t), 4 + 4 * Math.sin(t)], 0, Math.PI, L, 0.005, cproj);
    trace(buf, (t) => [6 * Math.cos(t), 19 + 6 * Math.sin(t)], 0, Math.PI * 2, L, 0.005, cproj);
    return buf;
  }

  // 쇼 화면에 쓰는 작은 도트 그림(마루 타일, 그물)을 만들어 CSS 변수로 넘긴다
  function sprite(w, h, draw) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), im = g.createImageData(w, h);
    draw(im.data, (buf, X, Y, c, k = 1) => { if (X < 0 || X >= w || Y < 0 || Y >= h) return; const i = (Y * w + X) * 4; buf[i] = c[0] * k; buf[i + 1] = c[1] * k; buf[i + 2] = c[2] * k; buf[i + 3] = 255; });
    g.putImageData(im, 0, 0);
    return `url(${cv.toDataURL()})`;
  }
  function makeSprites() {
    const root = document.documentElement.style;
    root.setProperty('--wood', sprite(96, 40, (b, p) => {
      for (let Y = 0; Y < 40; Y++) for (let X = 0; X < 96; X++) {
        const plank = Math.floor(Y / 5), off = Math.floor(hash(plank, 1) * 48), seg = Math.floor((X + off) / 48);
        const joint = (X + off) % 48 === 0, edge = Y % 5 === 4;
        const tone = (hash(plank, seg) - 0.5) * 26;
        p(b, X, Y, C.wood.map((v) => v + tone), joint || edge ? 0.86 : 1);
      }
    }));
    root.setProperty('--net', sprite(14, 6, (b, p) => {
      for (let Y = 0; Y < 6; Y++) { const inset = Math.round(Y * 0.5); for (let X = inset; X < 14 - inset; X++) if ((X + Y) % 3 === 0 || (X - Y + 30) % 3 === 0 || Y === 0) p(b, X, Y, C.net); }
    }));
  }
  makeSprites();

  // 공: 16x16 도트. 빛은 왼쪽 위, 4단 명암 + 어두운 테두리 + 솔기
  // 솔기만 22.5도씩 돌린 8장을 번갈아 보여줘 회전하는 것처럼 보이게 한다 (명암은 고정)
  (function ballSprite() {
    const N = 16, R = 7.6, tones = ['#8A3A12', '#B8521C', '#D9692A', '#F0A060'].map(rgb), seam = rgb('#2A1208'), rimC = rgb('#5A220A');
    const frames = [];
    for (let f = 0; f < 8; f++) {
    const ca = Math.cos((f * Math.PI) / 8), sa = Math.sin((f * Math.PI) / 8);
    let url = sprite(N, N, (b, p) => {
      for (let Y = 0; Y < N; Y++) for (let X = 0; X < N; X++) {
        const nx = (X + 0.5 - N / 2) / R, ny = (Y + 0.5 - N / 2) / R, d = Math.hypot(nx, ny);
        if (d > 1) continue;
        if (d > 0.88) { p(b, X, Y, rimC); continue; }
        const nz = Math.sqrt(1 - d * d), l = -0.45 * nx - 0.55 * ny + 0.7 * nz;
        const rx = nx * ca + ny * sa, ry = ny * ca - nx * sa;
        const onSeam = Math.abs(ry) < 0.07 || Math.abs(rx) < 0.07 || Math.abs(Math.abs(rx) - (0.5 + 0.28 * ry * ry)) < 0.07;
        p(b, X, Y, onSeam ? seam : tones[l > 0.8 ? 3 : l > 0.5 ? 2 : l > 0.2 ? 1 : 0]);
      }
    });
    frames.push(url.slice(4, -1));
    }
    const els = document.querySelectorAll('.ball-sprite'), ball = document.getElementById('ball'), cam = document.getElementById('cam');
    let f = 0;
    els.forEach((el) => el.setAttribute('href', frames[0]));
    // 공이 날거나 클로즈업 중일 때만 돌린다 (드리블하며 기다릴 땐 멈춤)
    setInterval(() => {
      const moving = (!ball.hidden && !ball.classList.contains('dribble')) || !cam.hidden;
      if (!moving) return;
      f = (f + 1) % 8;
      els.forEach((el) => el.setAttribute('href', frames[f]));
    }, 70);
  })();

  // ---- 쇼 화면 바닥: 위에서 내려다본 농구 코트 + 골대들을 한 장의 도트 그림으로 ----
  // 화면 1칸 = --px. 캔버스를 바닥 크기/칸 크기로 만들고 CSS로 정수배 확대한다
  const FLOOR = { board: rgb('#9FB6CC'), glare: rgb('#BDD0E1'), navy: rgb('#13213A'), out: rgb('#05090F'), led: rgb('#FFB000') };
  function paintFloor(canvas, items, blink) {
    const w = canvas.width, h = canvas.height, g = canvas.getContext('2d'), im = g.createImageData(w, h), b = im.data;
    const p = (X, Y, c, k = 1) => { X = Math.round(X); Y = Math.round(Y); if (X < 0 || X >= w || Y < 0 || Y >= h) return; const i = (Y * w + X) * 4; b[i] = c[0] * k; b[i + 1] = c[1] * k; b[i + 2] = c[2] * k; b[i + 3] = 255; };
    // 코트 좌표(길이 94 x 폭 50 피트)를 바닥 안쪽 사각형에 맞춘다
    const m = 3, cw = w - 2 * m, ch = h - 2 * m;
    const toX = (x) => m + (x / 94) * cw, toY = (y) => m + (y / 50) * ch;
    for (let Y = 0; Y < h; Y++) for (let X = 0; X < w; X++) {
      const x = ((X + 0.5 - m) / cw) * 94, y = ((Y + 0.5 - m) / ch) * 50;
      // 바닥은 배경이라 대비를 낮게: 골대와 이름이 먼저 보여야 한다
      if (x < 0 || x > 94 || y < 0 || y > 50) p(X, Y, C.apron);
      else {
        const plank = Math.floor(Y / 4), off = Math.floor(hash(plank, 3) * 40), seg = Math.floor((X + off) / 40);
        p(X, Y, C.wood.map((v) => v + (hash(plank, seg) - 0.5) * 10), (X + off) % 40 === 0 || Y % 4 === 3 ? 0.95 : 1);
      }
    }
    // 코트 라인: 곡선도 칸 단위로 찍어 1칸 두께 계단선
    // 백보드 뒤로 지나가는 라인은 그리지 않는다 (유리 너머로 선이 겹쳐 어수선해서)
    const behindBoard = (X, Y) => items.some(({ board: q }) => X >= q.x - 1 && X <= q.x + q.w && Y >= q.y - 1 && Y <= q.y + q.h);
    const lp = (X, Y) => { X = Math.round(X); Y = Math.round(Y); if (!behindBoard(X, Y)) p(X, Y, C.line); };
    const seg = (x1, y1, x2, y2) => { const n = Math.max(Math.abs(toX(x2) - toX(x1)), Math.abs(toY(y2) - toY(y1))) * 2 + 1; for (let i = 0; i <= n; i++) lp(toX(x1 + ((x2 - x1) * i) / n), toY(y1 + ((y2 - y1) * i) / n)); };
    const arc = (cx, cy, r, a1, a2) => { for (let t = a1; t <= a2; t += 0.004) lp(toX(cx + r * Math.cos(t)), toY(cy + r * Math.sin(t))); };
    seg(0, 0, 94, 0); seg(0, 50, 94, 50); seg(0, 0, 0, 50); seg(94, 0, 94, 50); seg(47, 0, 47, 50);
    // 센터서클은 화면 비율과 상관없이 정원으로 (세로 화면에서 타원이 되지 않게)
    { const cr = 6 * Math.min(cw / 94, ch / 50), cx = toX(47), cy = toY(25); for (let t = 0; t < Math.PI * 2; t += 0.004) lp(cx + cr * Math.cos(t), cy + cr * Math.sin(t)); }
    // 페인트존·3점선은 골대에 잘려 조각만 보여서 테두리·하프라인·센터서클만 남긴다
    // 골대: 어두운 외곽선 → 흰 테두리 → 유리(또는 이름판) → 빨간 사각형 / 림 / 그물
    for (const it of items) {
      const { x, y, w: bw, h: bh } = it.board;
      const frame = it.target || (it.pair && blink) ? FLOOR.led : C.line;
      for (let X = x - 1; X <= x + bw; X++) { p(X, y - 1, FLOOR.out); p(X, y + bh, FLOOR.out); }
      for (let Y = y - 1; Y <= y + bh; Y++) { p(x - 1, Y, FLOOR.out); p(x + bw, Y, FLOOR.out); }
      for (let Y = y; Y < y + bh; Y++) for (let X = x; X < x + bw; X++) {
        const edge = X === x || X === x + bw - 1 || Y === y || Y === y + bh - 1;
        if (edge) p(X, Y, frame);
        else if (it.filled) p(X, Y, FLOOR.navy);
        else {
          // 바닥이 비치지 않는 푸른 유리 + 사선 반사광 두 줄
          const d = X - x - (y + bh - Y) * 1.2;
          p(X, Y, (d > bw * 0.1 && d < bw * 0.1 + 3) || (d > bw * 0.2 && d < bw * 0.2 + 1) ? FLOOR.glare : FLOOR.board);
        }
      }
      if (!it.filled) {
        const sw = Math.max(4, Math.round(bw * 0.32)), sh = Math.max(3, Math.round(bh * 0.4)), sx = x + Math.round((bw - sw) / 2), sb = y + bh - 1 - Math.max(1, Math.round(bh * 0.08));
        for (let X = sx; X < sx + sw; X++) p(X, sb - sh, C.rim);
        for (let Y = sb - sh; Y <= sb; Y++) { p(sx, Y, C.rim); p(sx + sw - 1, Y, C.rim); }
      }
      // 림(1칸) + 외곽선: 백보드보다 눈에 띄지 않게 가늘고 좁게
      const rw = Math.round(bw * 0.34), rx = x + Math.round((bw - rw) / 2), ry = y + bh + 1;
      for (let X = rx - 1; X <= rx + rw; X++) { p(X, ry - 1, FLOOR.out); p(X, ry + 1, FLOOR.out); }
      for (let X = rx; X < rx + rw; X++) p(X, ry, C.rim);
      p(rx - 1, ry, FLOOR.out); p(rx + rw, ry, FLOOR.out);
      // 그물: 아래로 좁아지는 마름모 무늬
      const nh = Math.max(2, Math.min(3, Math.round(bh * 0.16)));
      for (let r = 0; r < nh; r++) {
        const inset = Math.round((r + 1) * rw * 0.08), y0 = ry + 1 + r;
        for (let X = rx + inset; X < rx + rw - inset; X++) if ((X + r) % 3 === 0 || (X - r + 300) % 3 === 0 || r === nh - 1) p(X, y0, C.net);
      }
    }
    g.putImageData(im, 0, 0);
  }

  // ---- 단체 사진: 코트 위 책상에 앉은 도트 아이들 (앞줄이 아래, 뒷줄이 위로 계단처럼) ----
  // 한 자리 칸 52 x 48. 머리 위쪽이 y0, 책상 윗면 y0+16, 이름표 y0+30. 아이는 20칸 너비, 머리가 큰 2.5등신
  const PH = { CW: 52, AW: 14, RH: 48, TOP: 24, M: 10, BOTTOM: 12 };
  const KID_HAIR = ['#1A1410', '#2E1F14', '#4A2E1A', '#26232E'].map(rgb);
  const KID_SKIN = ['#F2C9A0', '#EBBE92', '#F6D4B0'].map(rgb);
  const KC = { J: rgb('#E2541B'), W: rgb('#FFF4E6'), E: rgb('#1A1410'), P: rgb('#F29A92'), M: rgb('#9A3424'), O: rgb('#1A0F08') };
  const DESK = { hi: rgb('#F0C287'), top: rgb('#DDA463'), front: rgb('#A9703A'), out: rgb('#3A220F'), chair: rgb('#4F6386'), chairHi: rgb('#6C82A8') };
  const KID = [
    '......HHHHHHHH......',
    '....HHHHHHHHHHHH....',
    '...HHHHHHHHHHHHHH...',
    '..HHHHHHHHHHHHHHHH..',
    '..HHHHHHHHHHHHHHHH..',
    '..HHSSSSSSSSSSSSHH..',
    '..HSSSSSSSSSSSSSSH..',
    '..HSSSEWSSSSEWSSSH..',
    '..HSSSEESSSSEESSSH..',
    '..HSPPSSSSSSSSPPSH..',
    '...SSSSSSMMSSSSSS...',
    '....SSSSSSSSSSSS....',
    '......JJJJJJJJ......',
    '....JJJJJJJJJJJJ....',
    '...JJJJWJJJJWJJJJ...',
    '...JJJJJJJJJJJJJJ...',
    '...JJJJJJJJJJJJJJ...',
  ];
  // 머리 모양: 0 짧은 머리 / 1 긴 머리(옆으로 내려옴) / 2 옆가르마 / 3 똥머리
  function kidRows(style, pose, blink) {
    const g = KID.map((r) => r.split(''));
    if (style === 1) for (let y = 5; y <= 13; y++) { g[y][1] = g[y][2] = 'H'; g[y][17] = g[y][18] = 'H'; }
    if (style === 2) for (let x = 4; x <= 9; x++) g[5][x] = 'S';
    if (style === 3) { g[0][8] = g[0][11] = 'H'; g[0].splice(9, 2, 'H', 'H'); g.unshift('........HHHH........'.split('')); g.shift(); }
    if (blink) for (const x of [6, 7, 12, 13]) g[7][x] = 'S';
    if (pose === 'cheer') {
      // 웃는 눈(아래 한 줄만), 벌린 입, 두 팔 번쩍
      for (const x of [6, 7, 12, 13]) g[7][x] = 'S';
      g[11][9] = g[11][10] = 'M';
      for (let y = 6; y <= 13; y++) { g[y][1] = 'J'; g[y][18] = 'J'; }
      for (let y = 3; y <= 5; y++) { g[y][0] = g[y][1] = 'S'; g[y][18] = g[y][19] = 'S'; }
    }
    return g;
  }
  const textCache = new Map();
  // Galmuri 도트 글꼴을 원래 크기로 그린 뒤 반투명 픽셀을 잘라 또렷한 도트 글자로 만든다
  function textBits(text, size = 12) {
    const key = size + text;
    if (textCache.has(key)) return textCache.get(key);
    const cv = document.createElement('canvas'), g = cv.getContext('2d');
    g.font = `700 ${size}px Galmuri11`;
    const w = Math.ceil(g.measureText(text).width) + 2, h = size + 4;
    cv.width = w; cv.height = h;
    g.font = `700 ${size}px Galmuri11`; g.textBaseline = 'top'; g.fillStyle = '#fff';
    g.fillText(text, 1, 1);
    const d = g.getImageData(0, 0, w, h).data, bits = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 110) bits.push([x, y]);
    const r = { w, h, bits };
    if (document.fonts.check(`700 ${size}px Galmuri11`)) textCache.set(key, r);
    return r;
  }
  function paintPhoto(cv, d, t, pose) {
    const parse = (k) => k.split(',').map(Number);
    const rowsUsed = [...Array(d.rows).keys()].filter((r) => d.seats.some((k) => parse(k)[0] === r));
    const colHas = (c) => d.seats.some((k) => parse(k)[1] === c);
    const colX = [];
    let x = PH.M;
    // 자리 있는 칸은 넓게, 자리 사이 통로는 좁게, 양끝 빈 칸은 없앤다
    for (let c = 0; c < d.cols; c++) { colX[c] = x; x += colHas(c) ? PH.CW : colHas(c - 1) && colHas(c + 1) ? PH.AW : 0; }
    const W = x + PH.M, H = PH.TOP + 6 + rowsUsed.length * PH.RH + PH.BOTTOM;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext('2d'), im = g.createImageData(W, H), b = im.data;
    const p = (X, Y, c, k = 1) => { if (X < 0 || X >= W || Y < 0 || Y >= H) return; const i = (Y * W + X) * 4; b[i] = c[0] * k; b[i + 1] = c[1] * k; b[i + 2] = c[2] * k; b[i + 3] = 255; };
    // 바닥: 위 띠는 남색 전광판, 아래는 판자 마루 + 코트 라인
    for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
      if (Y < PH.TOP) { p(X, Y, Y === PH.TOP - 1 ? C.ledOn : C.standB); continue; }
      const plank = Math.floor(Y / 5), off = Math.floor(hash(plank, 7) * 48);
      p(X, Y, C.wood.map((v) => v + (hash(plank, Math.floor((X + off) / 48)) - 0.5) * 14), (X + off) % 48 === 0 || Y % 5 === 4 ? 0.93 : 1);
    }
    const fy = PH.TOP + 3, fx0 = 3, fx1 = W - 4, fy1 = H - 4;
    for (let X = fx0; X <= fx1; X++) { p(X, fy, C.line); p(X, fy1, C.line); }
    for (let Y = fy; Y <= fy1; Y++) { p(fx0, Y, C.line); p(fx1, Y, C.line); }
    const ccx = Math.round(W / 2), ccy = Math.round((fy + fy1) / 2), cr = Math.min(28, (fy1 - fy) / 3);
    for (let a = 0; a < Math.PI * 2; a += 0.01) p(Math.round(ccx + cr * Math.cos(a)), Math.round(ccy + cr * Math.sin(a)), C.line);
    for (let Y = fy; Y <= fy1; Y++) p(ccx, Y, C.line);

    const outlined = (cells, ox, oy, col) => {
      const on = new Set(cells.map(([X, Y]) => X + ',' + Y));
      for (const [X, Y] of cells) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!on.has(X + dx + ',' + (Y + dy))) p(ox + X + dx, oy + Y + dy, KC.O);
      for (const [X, Y] of cells) p(ox + X, oy + Y, col(X, Y));
    };
    const labels = [];
    rowsUsed.forEach((r, idx) => {
      const y0 = PH.TOP + 6 + (rowsUsed.length - 1 - idx) * PH.RH;
      for (let c = 0; c < d.cols; c++) {
        const k = r + ',' + c;
        if (!d.seats.includes(k)) continue;
        const cx = colX[c] + PH.CW / 2, name = d.names[k];
        // 의자 등받이
        for (let Y = y0 + 9; Y <= y0 + 16; Y++) for (let X = cx - 10; X < cx + 10; X++) p(X, Y, X === cx - 10 || X === cx + 9 || Y === y0 + 9 ? DESK.out : Y === y0 + 10 ? DESK.chairHi : DESK.chair);
        let hands = null;
        if (name) {
          const hs = [...name].reduce((s, ch) => s + ch.charCodeAt(0), 0);
          const hair = KID_HAIR[hs % KID_HAIR.length], skin = KID_SKIN[(hs >> 2) % KID_SKIN.length];
          const blink = pose !== 'cheer' && ((t / 110 + hs * 7) % 38) < 1;
          const jump = pose === 'cheer' ? (Math.floor(t / 140 + hs) % 2) * 2 : 0;
          const grid = kidRows(hs % 4, pose, blink), cells = [];
          grid.forEach((row, Y) => row.forEach((ch, X) => { if (ch !== '.') cells.push([X, Y]); }));
          const col = (X, Y) => { const ch = grid[Y][X]; return ch === 'H' ? hair : ch === 'S' ? skin : KC[ch]; };
          outlined(cells, cx - 10, y0 - jump, col);
          if (pose !== 'cheer') hands = skin;
          labels.push({ name, cx, y: y0 + 30 });
        }
        // 책상: 윗면(밝은 줄) + 앞판 + 다리
        const dx0 = cx - 15, dx1 = cx + 14;
        for (let X = dx0; X <= dx1; X++) {
          p(X, y0 + 16, DESK.out); p(X, y0 + 17, DESK.hi); p(X, y0 + 18, DESK.top);
          for (let Y = y0 + 19; Y <= y0 + 23; Y++) p(X, Y, X === dx0 || X === dx1 ? DESK.out : DESK.front, Y === y0 + 19 ? 0.85 : 1);
          p(X, y0 + 24, DESK.out);
        }
        for (const lx of [dx0 + 1, dx1 - 2]) for (let Y = y0 + 25; Y <= y0 + 27; Y++) { p(lx, Y, DESK.out); p(lx + 1, Y, DESK.out); }
        if (hands) for (const hx of [cx - 8, cx + 5]) for (let Y = y0 + 17; Y <= y0 + 18; Y++) { p(hx, Y, KC.O); p(hx + 1, Y, hands); p(hx + 2, Y, hands); p(hx + 3, Y, KC.O); }
      }
    });
    // 이름표: 흰 글자 + 어두운 테두리
    const stamp = (text, cx, y, color, size = 12, left = false) => {
      const tb = textBits(text, size), ox = left ? cx : Math.round(cx - tb.w / 2);
      const on = new Set(tb.bits.map(([X, Y]) => X + ',' + Y));
      for (const [X, Y] of tb.bits) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1]]) if (!on.has(X + dx + ',' + (Y + dy))) p(ox + X + dx, y + Y + dy, KC.O);
      for (const [X, Y] of tb.bits) p(ox + X, y + Y, color);
      return tb.w;
    };
    for (const l of labels) stamp(l.name, l.cx, l.y, KC.W);
    stamp(d.title, PH.M, 5, C.ledOn, 12, true);
    const dw = textBits(d.date).w;
    stamp(d.date, W - PH.M - dw, 5, C.line, 12, true);
    g.putImageData(im, 0, 0);
  }

  const homeScene = { ribbonY: RIBBON_Y }, camScene = { ribbonY: CAM_RIBBON, hasFriend: true };
  window.Arena = {
    start(canvas) { run(homeScene, canvas, (sc) => { sc.base = buildBase(); sc.overlay = buildHoops(); sc.people = buildPeople(); }); },
    startCam(canvas) { run(camScene, canvas, (sc) => { sc.base = buildCamBase(); sc.people = buildPeople(8, CAM_RIBBON); }); },
    paintFloor,
    paintPhoto,
    react(type, ms = 2000) { reaction = type; reactionUntil = performance.now() + ms; },
    // [{ name, side: 'L' | 'R' }] 왼쪽·오른쪽 코트사이드에 한 명씩
    setFriends(list) { friends = list || []; },
  };
})();
