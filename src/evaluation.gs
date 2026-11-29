/**
 * 담임 도우미 - 평가 기록 (평가 계획, 결과 입력, 단원평가 점수, 교과 학기말 의견 도우미)
 * 결과와 의견은 비공개 DB(evalResults, termComments)에만 두고, 담임만 봐요. AI API 는 쓰지 않아요.
 *
 * NEIS 글자 수: 한글 1자 = 3바이트, 영문·숫자·띄어쓰기·줄바꿈 = 1바이트로 셈.
 * 초등 교과학습발달상황은 2026 기재요령상 시스템 입력 범위 안에서 따로 글자 수 제한이 없다고 안내돼요
 * (https://tools.devcomma.com/calculators/neis-word-counter, 원문: 학교생활기록부 기재요령 https://star.moe.go.kr).
 * 학교 내규가 있으면 그것을 따르세요.
 */

var EV_METHODS = ['관찰', '서술', '구술', '실기', '포트폴리오', '자기평가', '동료평가', '지필'];
var EV_LEVELS = { high: '잘함', mid: '보통', low: '노력 요함' };

function evOn_() { requireTeacher_(); if (!enabled_('evaluation')) throw new Error('평가 기록 기능이 꺼져 있어요. 설정 → 기능 켜고 끄기에서 켜 주세요.'); }
function evStr_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/\r/g, '').trim().slice(0, max || 200); }
function evTerm_(t) { return Number(t) === 2 ? 2 : 1; }

function evSubjects_() {
  var g = Number(classInfo_().grade) || 4;
  var list = typeof autSubjects_ === 'function' ? autSubjects_(g) : ['국어', '사회', '도덕', '수학', '과학', '체육', '음악', '미술', '영어', '창체'];
  if (typeof autCourses_ === 'function') {
    try { autCourses_().forEach(function (c) { if (c.grade === g && c.name && list.indexOf(c.name) < 0) list.push(c.name); }); } catch (e) {}
  }
  return list;
}

function evPlans_() {
  return readTable_(classDb_(), 'evalPlans').map(function (p) {
    return { id: String(p.id), subject: String(p.subject || ''), term: evTerm_(p.term), unit: String(p.unit || ''), standard: String(p.standard || ''),
      element: String(p.element || ''), method: String(p.method || ''), timing: String(p.timing || ''), high: String(p.high || ''), mid: String(p.mid || ''),
      low: String(p.low || ''), kind: p.kind === 'unit' ? 'unit' : 'perf', maxScore: Number(p.maxScore) || 100, autonomyId: String(p.autonomyId || ''),
      order: Number(p.order) || 0 };
  }).sort(function (a, b) { return a.term - b.term || (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0) || a.order - b.order; });
}
function evResults_() {
  return readTable_(privateDb_(), 'evalResults').map(function (r) {
    var sc = r.score === '' || r.score === null || r.score === undefined ? '' : Number(r.score);
    return { id: String(r.id), planId: String(r.planId), key: String(r.studentId), level: EV_LEVELS[r.level] ? String(r.level) : '', score: isFinite(sc) ? sc : '', note: String(r.note || '') };
  });
}
function evStats_(rows, plan) {
  var st = { high: 0, mid: 0, low: 0, none: 0, avg: '', scored: 0 }, sum = 0;
  rows.forEach(function (r) {
    if (r.level) st[r.level]++; else st.none++;
    if (r.score !== '' && r.score !== null && r.score !== undefined) { sum += Number(r.score); st.scored++; }
  });
  if (st.scored) st.avg = Math.round(sum / st.scored * 10) / 10;
  return st;
}

/** 교사: 평가 기록 첫 화면 */
function getEvaluation(term) {
  evOn_();
  term = evTerm_(term || (Number(todayStr_().slice(5, 7)) >= 8 || Number(todayStr_().slice(5, 7)) <= 2 ? 2 : 1));
  var roster = rosterList_(), keys = {};
  roster.forEach(function (r) { keys[r.key] = true; });
  var res = evResults_().filter(function (r) { return keys[r.key]; });
  var byPlan = {};
  res.forEach(function (r) { (byPlan[r.planId] = byPlan[r.planId] || []).push(r); });
  var plans = evPlans_().map(function (p) {
    var rows = byPlan[p.id] || [];
    var st = evStats_(rows, p); st.none = roster.length - st.high - st.mid - st.low;
    p.stats = st; return p;
  });
  var comments = {};
  readTable_(privateDb_(), 'termComments').forEach(function (c) {
    if (evTerm_(c.term) !== term || !keys[String(c.studentId)] || !String(c.text || '').trim()) return;
    comments[c.subject] = (comments[c.subject] || 0) + 1;
  });
  var auto = [];
  if (enabled_('autonomy') && typeof autCourses_ === 'function') {
    var g = Number(classInfo_().grade);
    auto = autCourses_().filter(function (c) { return c.grade === g; }).map(function (c) { return { id: c.id, name: c.name, evals: (c.evalPlan || []).length, term: c.hours2 && !c.hours1 ? 2 : 1 }; });
  }
  return { term: term, subjects: evSubjects_(), methods: EV_METHODS, levels: EV_LEVELS, plans: plans, studentCount: roster.length,
    commentCounts: comments, autonomy: auto, records: enabled_('records') };
}

/** 교사: 평가 계획 저장 (id 없으면 새로) */
function saveEvalPlan(d) {
  evOn_();
  d = d || {};
  var o = {
    subject: evStr_(d.subject, 40), term: evTerm_(d.term), unit: evStr_(d.unit, 100), standard: evStr_(d.standard, 400), element: evStr_(d.element, 200),
    method: evStr_(d.method, 60), timing: evStr_(d.timing, 40), high: evStr_(d.high, 400), mid: evStr_(d.mid, 400), low: evStr_(d.low, 400),
    kind: d.kind === 'unit' ? 'unit' : 'perf', maxScore: Math.max(1, Math.min(1000, Math.round(Number(d.maxScore) || 100))), autonomyId: evStr_(d.autonomyId, 20)
  };
  if (!o.subject) throw new Error('과목을 골라 주세요.');
  if (!o.element && !o.unit) throw new Error('평가 요소나 단원을 써 주세요.');
  var id = d.id ? String(d.id) : '';
  withLock_(function () {
    if (id) {
      if (!evPlans_().some(function (p) { return p.id === id; })) throw new Error('평가 계획을 찾지 못했어요.');
      updateRecord_(classDb_(), 'evalPlans', id, o);
    } else {
      var all = evPlans_();
      if (all.length >= 300) throw new Error('평가 계획은 300개까지 만들 수 있어요.');
      o.order = all.filter(function (p) { return p.subject === o.subject && p.term === o.term; }).length + 1;
      upsert_(classDb_(), 'evalPlans', function (p) { return String(p.subject) === o.subject && evTerm_(p.term) === o.term && String(p.unit) === o.unit && String(p.element) === o.element && String(p.kind) === o.kind; },
        function (old) { return old ? null : o; });
    }
  });
  return getEvaluation(o.term);
}

/** 교사: 평가 계획 지우기 (그 결과도 같이 지워요) */
function deleteEvalPlan(id) {
  evOn_();
  var p = evPlans_().filter(function (x) { return x.id === String(id); })[0];
  if (!p) throw new Error('평가 계획을 찾지 못했어요.');
  withLock_(function () {
    deleteRecords_(privateDb_(), 'evalResults', function (r) { return String(r.planId) === p.id; });
    deleteRecord_(classDb_(), 'evalPlans', p.id);
  });
  return getEvaluation(p.term);
}

/** 교사: 평가 하나의 학생별 결과 */
function getEvalResults(planId) {
  evOn_();
  var p = evPlans_().filter(function (x) { return x.id === String(planId); })[0];
  if (!p) throw new Error('평가 계획을 찾지 못했어요.');
  var m = {};
  evResults_().forEach(function (r) { if (r.planId === p.id) m[r.key] = r; });
  var rows = rosterList_().map(function (s) {
    var r = m[s.key] || {};
    return { key: s.key, number: s.number, name: s.name, level: r.level || '', score: r.score === undefined ? '' : r.score, note: r.note || '' };
  });
  return { plan: p, rows: rows, stats: evStats_(rows, p), levels: EV_LEVELS };
}

/** 교사: 결과를 한꺼번에 저장 [{key, level, score, note}] (두 번 눌러도 학생마다 한 줄) */
function saveEvalResults(planId, list) {
  evOn_();
  var p = evPlans_().filter(function (x) { return x.id === String(planId); })[0];
  if (!p) throw new Error('평가 계획을 찾지 못했어요.');
  var keys = {};
  rosterList_().forEach(function (s) { keys[s.key] = true; });
  var items = [].concat(list || []).slice(0, 60).map(function (x) {
    x = x || {};
    var key = String(x.key || '');
    if (!keys[key]) throw new Error('명단에 없는 학생이 있어요.');
    var sc = x.score === '' || x.score === null || x.score === undefined ? '' : Number(x.score);
    if (sc !== '' && (!isFinite(sc) || sc < 0 || sc > p.maxScore)) throw new Error('점수는 0~' + p.maxScore + ' 사이로 써 주세요.');
    return { planId: p.id, studentId: key, level: EV_LEVELS[x.level] ? x.level : '', score: sc, note: evStr_(x.note, 200) };
  });
  evUpsertMany_(privateDb_(), 'evalResults', function (r) { return String(r.planId) + '|' + String(r.studentId); }, items);
  return getEvalResults(p.id);
}

/**
 * 여러 줄을 한 번에 "있으면 고치고 없으면 추가" 해요. 시트를 한 번만 읽어요.
 * keyFn(줄) 이 같은 줄을 같은 기록으로 봐요.
 */
function evUpsertMany_(ss, tab, keyFn, items) {
  if (!items.length) return;
  withLock_(function () {
    forget_(ss, tab);
    touched_(tab);
    var sh = sheet_(ss, tab);
    var values = sh.getDataRange().getValues();
    var header = values[0];
    needCols_(tab, header, Object.keys(items[0]));
    var at = {};
    for (var i = 1; i < values.length; i++) {
      var o = {}; header.forEach(function (k, j) { o[k] = values[i][j]; });
      at[keyFn(o)] = i;
    }
    var fresh = [], seen = {}, lo = -1, hi = -1;
    items.forEach(function (it) {
      var key = keyFn(it), i = at[key];
      if (i === undefined) {
        if (seen[key] !== undefined) { fresh[seen[key]] = it; return; }   // 같은 학생이 두 번 오면 마지막 것
        seen[key] = fresh.length; fresh.push(it); return;
      }
      Object.keys(it).forEach(function (k) { var j = header.indexOf(k); if (j >= 0) values[i][j] = it[k]; });
      if (lo < 0 || i < lo) lo = i;
      if (i > hi) hi = i;
    });
    // 고친 줄들을 한 번에 써요 (줄마다 따로 쓰면 느려요)
    if (lo >= 0) sh.getRange(lo + 1, 1, hi - lo + 1, header.length).setValues(values.slice(lo, hi + 1).map(function (r) { return r.map(cell_); }));
    if (fresh.length) appendRecords_(ss, tab, fresh);
    forget_(ss, tab);
  });
}

/** 교사: 학교자율시간 과목의 평가 계획을 평가 기록으로 가져오기 (이미 가져온 것은 건너뛰어요) */
function importAutonomyEval(courseId, term) {
  evOn_();
  if (typeof autFind_ !== 'function') throw new Error('학교자율시간 기능이 없어요.');
  var c = autFind_(courseId);
  term = evTerm_(term || (c.hours2 && !c.hours1 ? 2 : 1));
  var have = evPlans_().filter(function (p) { return p.autonomyId === c.id; });
  var n = 0;
  withLock_(function () {
    (c.evalPlan || []).forEach(function (e, i) {
      if (have.some(function (p) { return p.element === e.element && p.term === term; })) return;
      appendRecord_(classDb_(), 'evalPlans', { subject: c.name.slice(0, 40), term: term, unit: '', standard: e.standard, element: e.element || ('평가 ' + (i + 1)),
        method: e.method, timing: e.timing, high: e.high, mid: e.mid, low: e.low, kind: 'perf', maxScore: 100, autonomyId: c.id, order: have.length + i + 1 });
      n++;
    });
  });
  var r = getEvaluation(term);
  r.imported = n;
  return r;
}

/* ---------- 교과 학기말 의견 도우미 ---------- */

/** 교사: 한 과목·학기의 학생별 근거(평가 결과·관찰 기록)와 지금 써 둔 의견 */
function getCommentHelper(subject, term) {
  evOn_();
  subject = evStr_(subject, 40); term = evTerm_(term);
  if (!subject) throw new Error('과목을 골라 주세요.');
  var plans = evPlans_().filter(function (p) { return p.subject === subject && p.term === term; });
  var pid = {}; plans.forEach(function (p) { pid[p.id] = p; });
  var res = {};
  evResults_().forEach(function (r) { if (pid[r.planId]) (res[r.key] = res[r.key] || []).push({ planId: r.planId, level: r.level, score: r.score, note: r.note }); });
  var com = {};
  readTable_(privateDb_(), 'termComments').forEach(function (c) {
    if (String(c.subject) === subject && evTerm_(c.term) === term) com[String(c.studentId)] = { id: String(c.id), text: String(c.text || '') };
  });
  var obs = {};
  if (enabled_('records') && typeof obsList_ === 'function') {
    var y = todayStr_().slice(0, 4);
    obsList_().forEach(function (o) {
      if (o.area !== '학습' && !o.forRecord) return;
      var mine = String(o.text).indexOf(subject) >= 0;
      (obs[o.key] = obs[o.key] || []).push({ date: o.date, text: o.text, area: o.area, match: mine, forRecord: o.forRecord });
    });
    Object.keys(obs).forEach(function (k) {
      obs[k].sort(function (a, b) { return (b.match - a.match) || (a.date < b.date ? 1 : -1); });
      obs[k] = obs[k].slice(0, 6);
    });
  }
  return {
    subject: subject, term: term, plans: plans, levels: EV_LEVELS,
    students: rosterList_().map(function (s) {
      return { key: s.key, number: s.number, name: s.name, results: res[s.key] || [], obs: obs[s.key] || [], text: (com[s.key] || {}).text || '' };
    })
  };
}

/** 교사: 의견 저장 (학생·과목·학기마다 한 줄) */
function saveTermComment(key, subject, term, text) {
  evOn_();
  key = String(key || ''); subject = evStr_(subject, 40); term = evTerm_(term);
  if (!rosterList_().some(function (s) { return s.key === key; })) throw new Error('명단에 없는 학생이에요.');
  if (!subject) throw new Error('과목을 골라 주세요.');
  text = String(text || '').replace(/\r/g, '').trim().slice(0, 2000);
  upsert_(privateDb_(), 'termComments', function (c) { return String(c.studentId) === key && String(c.subject) === subject && evTerm_(c.term) === term; },
    function () { return { studentId: key, subject: subject, term: term, text: text }; });
  return { key: key, text: text, savedAt: todayStr_() };
}

/** 교사: 여러 학생 의견을 한꺼번에 저장 [{key, text}] (초안 만들기) */
function saveTermComments(subject, term, list) {
  evOn_();
  subject = evStr_(subject, 40); term = evTerm_(term);
  if (!subject) throw new Error('과목을 골라 주세요.');
  var keys = {};
  rosterList_().forEach(function (s) { keys[s.key] = true; });
  var items = [].concat(list || []).slice(0, 60).map(function (x) {
    x = x || {};
    var key = String(x.key || '');
    if (!keys[key]) throw new Error('명단에 없는 학생이 있어요.');
    return { studentId: key, subject: subject, term: term, text: String(x.text || '').replace(/\r/g, '').trim().slice(0, 2000) };
  });
  evUpsertMany_(privateDb_(), 'termComments', function (c) { return String(c.studentId) + '|' + String(c.subject) + '|' + evTerm_(c.term); }, items);
  return { saved: items.length };
}
