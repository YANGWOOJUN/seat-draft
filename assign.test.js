// 실행: node assign.test.js
const assert = require('assert');
const A = require('./assign.js');

function makeClass(rows, cols, n, extra = {}) {
  const seats = {};
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) seats[`${r},${c}`] = '';
  const students = Array.from({ length: n }, (_, i) => ({ id: 's' + i, name: '학생' + i, gender: '' }));
  return { seats, students, fixed: {}, benefit: {}, zones: {}, separations: [], avoidLastPairs: false, history: [], ...extra };
}
const near = (a, b) => {
  const [r1, c1] = A.parse(a), [r2, c2] = A.parse(b);
  return Math.max(Math.abs(r1 - r2), Math.abs(c1 - c2)) === 1;
};

for (let trial = 0; trial < 200; trial++) {
  const cls = makeClass(5, 6, 28);
  cls.fixed = { s0: '0,0' };
  cls.benefit = { s1: '4,5' };
  cls.zones = { s2: 2 };
  cls.separations = [['s3', 's4'], ['s5', 's6']];
  // 성별: 0~2열 남, 3~5열 여 (s0~s13 남, s14~s27 여)
  for (const k in cls.seats) cls.seats[k] = A.parse(k)[1] < 3 ? 'M' : 'F';
  cls.students.forEach((s, i) => (s.gender = i < 14 ? 'M' : 'F'));
  cls.students[1].gender = 'M'; // 자유투 자리(여 좌석)는 성별보다 우선

  const res = A.assign(cls);
  assert.ok(res.ok, res.errors.join());
  const seatsUsed = Object.values(res.assign);
  assert.strictEqual(new Set(seatsUsed).size, 28, '좌석 중복');
  assert.strictEqual(res.assign.s0, '0,0');
  assert.strictEqual(res.assign.s1, '4,5');
  assert.ok(A.parse(res.assign.s2)[0] < 2, '구역');
  assert.ok(!near(res.assign.s3, res.assign.s4) && !near(res.assign.s5, res.assign.s6), '떨어뜨리기');
  for (const s of cls.students) {
    if (s.id === 's0' || s.id === 's1') continue;
    assert.strictEqual(cls.seats[res.assign[s.id]], s.gender, '성별 좌석');
  }
}

// 지난번 짝 피하기
{
  const cls = makeClass(4, 6, 20, { avoidLastPairs: true });
  const first = A.assign(cls).assign;
  cls.history.push({ date: '2026-12-01', assign: first });
  const prev = A.pairsOf(first);
  const next = A.assign(cls);
  assert.ok(next.ok && !next.warnings.length);
  for (const p of A.pairsOf(next.assign)) assert.ok(!prev.has(p), '지난 짝 재회');
}

// 한 자리씩 배치: 옆자리가 짝이 아니므로 지난번 짝 피하기를 걸지 않는다 (꽉 찬 1x2면 피할 수 없지만 경고도 없어야 함)
{
  const cls = makeClass(1, 2, 2, { avoidLastPairs: true, single: true });
  cls.history.push({ date: '2026-12-01', assign: A.assign(cls).assign });
  const next = A.assign(cls);
  assert.ok(next.ok && !next.warnings.length, '한 자리씩 배치에서 짝 피하기 경고');
}

// 오류 케이스
assert.ok(!A.assign(makeClass(2, 2, 5)).ok, '학생 > 좌석');
{
  const cls = makeClass(2, 2, 2);
  cls.seats['0,0'] = 'M';
  assert.match(A.assign(cls).errors.join(), /성별 미입력/);
}
{
  const cls = makeClass(1, 2, 2);
  cls.separations = [['s0', 's1']];
  assert.ok(!A.assign(cls).ok, '불가능한 떨어뜨리기');
}

// 랜덤성: 한 학생이 여러 자리에 고르게 가는지 대략 확인
{
  const counts = {};
  for (let i = 0; i < 3000; i++) {
    const k = A.assign(makeClass(2, 3, 6)).assign.s0;
    counts[k] = (counts[k] || 0) + 1;
  }
  assert.strictEqual(Object.keys(counts).length, 6);
  for (const k in counts) assert.ok(counts[k] > 350 && counts[k] < 650, '편향: ' + JSON.stringify(counts));
}

console.log('assign.js 테스트 통과');
