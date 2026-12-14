// 자리 배정 알고리즘 — DOM 없는 순수 함수라 브라우저와 node 테스트에서 함께 쓴다.
// 좌석 키는 "행,열" (0행 = 칠판 쪽 맨 앞줄).
const SeatAlgo = (() => {
  const parse = (k) => k.split(',').map(Number);
  const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

  function shuffle(arr, rng = Math.random) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function neighbors(k) {
    const [r, c] = parse(k);
    const out = [];
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++)
        if (dr || dc) out.push(`${r + dr},${c + dc}`);
    return out;
  }

  // 짝 = 같은 줄에서 바로 옆에 붙은 두 좌석 (꺼진 칸이 사이에 있으면 짝이 아님)
  function pairsOf(assign) {
    const bySeat = {};
    for (const sid in assign) bySeat[assign[sid]] = sid;
    const pairs = new Set();
    for (const seat in bySeat) {
      const [r, c] = parse(seat);
      const right = bySeat[`${r},${c + 1}`];
      if (right) pairs.add(pairKey(bySeat[seat], right));
    }
    return pairs;
  }

  function reservedOf(cls) {
    return { ...cls.fixed, ...cls.benefit };
  }

  // 배치를 시도하기 전에 바로 알 수 있는 문제들 (교사 설정 화면 전용 문구)
  function basicErrors(cls) {
    const errors = [];
    const seats = Object.keys(cls.seats);
    const students = cls.students;
    const nameOf = (id) => (students.find((s) => s.id === id) || {}).name || '?';
    if (!students.length) errors.push('학생 명단이 비어 있어요.');
    if (!seats.length) errors.push('배치도에 좌석이 없어요.');
    if (students.length > seats.length)
      errors.push(`학생(${students.length}명)이 좌석(${seats.length}개)보다 많아요.`);

    for (const sid in cls.fixed)
      if (sid in cls.benefit) errors.push(`${nameOf(sid)}: 고정석과 자유투가 둘 다 지정돼 있어요.`);
    const reserved = reservedOf(cls);
    const seatOwner = {};
    for (const sid in reserved) {
      const k = reserved[sid];
      if (!(k in cls.seats)) errors.push(`${nameOf(sid)}의 지정 좌석이 배치도에 없어요.`);
      else if (seatOwner[k]) errors.push(`${nameOf(seatOwner[k])}, ${nameOf(sid)}이(가) 같은 좌석에 지정돼 있어요.`);
      else seatOwner[k] = sid;
    }

    const gendered = seats.some((k) => cls.seats[k]);
    if (gendered) {
      const missing = students.filter((s) => !s.gender);
      if (missing.length)
        errors.push(`성별 미입력: ${missing[0].name}${missing.length > 1 ? ` 외 ${missing.length - 1}명` : ''} (성별 좌석을 쓰려면 모두 입력해야 해요)`);
      const free = seats.filter((k) => !seatOwner[k]);
      const any = free.filter((k) => !cls.seats[k]).length;
      for (const [g, label] of [['M', '남'], ['F', '여']]) {
        const need = students.filter((s) => s.gender === g && !(s.id in reserved)).length;
        const have = free.filter((k) => cls.seats[k] === g).length + any;
        if (need > have) errors.push(`${label}학생 자리가 ${need - have}개 부족해요.`);
      }
    }
    return errors;
  }

  // 무작위 백트래킹. avoid가 있으면 그 짝들은 다시 붙이지 않는다.
  // shortcut: 해를 균등 분포로 뽑지는 않음(후보를 섞어 탐색할 뿐) — 교실 규모에선 체감 차이 없음, 편향 민원 생기면 rejection sampling으로.
  function solve(cls, rng, avoid) {
    const seats = Object.keys(cls.seats);
    const gendered = seats.some((k) => cls.seats[k]);
    const reserved = reservedOf(cls);
    const reservedSeats = new Set(Object.values(reserved));
    const zones = cls.zones || {};
    const ids = new Set(cls.students.map((s) => s.id));

    const sep = {};
    for (const [a, b] of cls.separations || []) {
      if (!ids.has(a) || !ids.has(b)) continue;
      (sep[a] = sep[a] || new Set()).add(b);
      (sep[b] = sep[b] || new Set()).add(a);
    }

    const allowed = {};
    for (const s of cls.students) {
      if (s.id in reserved) allowed[s.id] = [reserved[s.id]];
      else
        allowed[s.id] = seats.filter(
          (k) =>
            !reservedSeats.has(k) &&
            (!gendered || !cls.seats[k] || cls.seats[k] === s.gender) &&
            (!(s.id in zones) || parse(k)[0] < zones[s.id])
        );
    }

    let used, result, steps;

    const conflicts = (sid, k) => {
      const [r] = parse(k);
      for (const n of neighbors(k)) {
        const other = used[n];
        if (!other) continue;
        if (sep[sid] && sep[sid].has(other)) return true;
        if (avoid && parse(n)[0] === r && avoid.has(pairKey(sid, other))) return true;
      }
      return false;
    };

    const place = (i, order) => {
      if (i === order.length) return true;
      if (++steps > 3000) return false;
      const sid = order[i];
      for (const k of shuffle(allowed[sid].slice(), rng)) {
        if (used[k] || conflicts(sid, k)) continue;
        used[k] = sid;
        result[sid] = k;
        if (place(i + 1, order)) return true;
        delete used[k];
        delete result[sid];
      }
      return false;
    };
    // 깊이 파다 막히면 헤어나오기 어려워서, 짧게 시도하고 새로 섞어 재시작한다
    for (let attempt = 0; attempt < 300; attempt++) {
      const order = shuffle(cls.students.map((s) => s.id), rng).sort(
        (a, b) => allowed[a].length - allowed[b].length
      );
      used = {};
      result = {};
      steps = 0;
      if (place(0, order)) return result;
    }
    return null;
  }

  // 반환: { ok, assign: {학생id: 좌석키}, errors: [], warnings: [] } — errors/warnings는 교사에게만 보여줄 것
  function assign(cls, rng = Math.random) {
    const errors = basicErrors(cls);
    if (errors.length) return { ok: false, errors, warnings: [] };
    const last = cls.history && cls.history[cls.history.length - 1];
    const avoid = cls.avoidLastPairs && !cls.single && last ? pairsOf(last.assign) : null;
    if (avoid && avoid.size) {
      const r = solve(cls, rng, avoid);
      if (r) return { ok: true, assign: r, errors: [], warnings: [] };
    }
    const r = solve(cls, rng, null);
    if (!r)
      return {
        ok: false,
        errors: ['조건(고정석·구역·떨어뜨리기)을 모두 만족하는 배치가 없어요. 조건을 조금 줄여 주세요.'],
        warnings: [],
      };
    const warnings = avoid && avoid.size ? ['지난번 짝 피하기를 모두 지킬 수 없어서 이번엔 일부 풀었어요.'] : [];
    return { ok: true, assign: r, errors: [], warnings };
  }

  return { assign, pairsOf, shuffle, parse };
})();

if (typeof module !== 'undefined') module.exports = SeatAlgo;
