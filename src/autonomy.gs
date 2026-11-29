/**
 * 담임 도우미 - 학교자율시간 (설계 마법사, 시수 확보, 차시 계획, 연간시간표 배치, 계획서 출력)
 *
 * 근거 (2026년 11월 확인, 실제 운영은 꼭 우리 교육청의 그해 지침을 따르세요):
 *  - 2022 개정 교육과정 총론: 3~6학년 중 한 학기 이상 편성. 연간 34주 기준으로 교과·창체 수업 시간에서
 *    "학기별 1주"의 수업 시간을 확보 (3·4학년 986÷34 ≈ 29시간, 5·6학년 1088÷34 = 32시간).
 *    관련 교과(군)·창체 기준 시수의 20% 범위에서 줄여 편성, 체육·예술(음악/미술)은 기준보다 줄일 수 없음.
 *    과목 = 교육감 승인 (개설 전 학년도 8월 31일까지 신청이 일반적, 시도마다 다름. 다른 시도 승인 과목은 승인 없이 편성 가능)
 *    활동 = 학교운영위원회 심의 → 학교장 결재. 과목은 성취기준을 새로 개발, 활동은 개발 또는 재구조화.
 *    성취기준 코드: 학년 + 교과 첫 글자 + 과목·활동 약칭 + 영역 번호 + 번호 (예 [3사마을02-01]).
 *    평가 결과는 학기말 종합의견(교과학습발달상황)에 기록.
 *    참고: 경기도교육청 학교자율시간 안내 https://www.goe.go.kr/resource/old/BBSMSTR_000000030136/BBS_202407240501133081.pdf
 *  - 시도별 예: 경북 3·4학년 29차시 이상, 5·6학년 32차시 이상 (경북매일 2025.9.10 https://kbmaeil.com/article/20250910500281)
 *  - 전남: 2025학년도부터 초등 시행, 교육지원청 설계·운영 컨설팅 (https://www.wikitree.co.kr/articles/974091)
 *    → 최소 시수는 설정에서 고를 수 있게 하고, 법처럼 박아 두지 않아요.
 */

var AUT_TYPES = { subject: '새 과목 개설', activity: '활동 운영', imported: '다른 시도 승인 과목' };
var AUT_STATUS = { plan: '계획 중', approval: '승인 필요', running: '운영 중', done: '완료' };
var AUT_NO_CUT = ['체육', '음악', '미술'];          // 기준 시수보다 줄일 수 없는 교과(군)
var AUT_CUT_RATE = 0.2;                              // 20% 범위
var AUT_MAX_LESSONS = 80;

// 2022 개정 교육과정 학년군 기준 시수를 학년당(÷2)으로 나눈 기본값. D의 courseHoursTable_() 이 있으면 그 값을 써요.
var AUT_DEFAULT_HOURS = {
  12: { '국어': 241, '수학': 128, '바른 생활': 72, '슬기로운 생활': 112, '즐거운 생활': 200, '창체': 119 },
  34: { '국어': 204, '사회': 102, '도덕': 34, '수학': 136, '과학': 102, '체육': 102, '음악': 68, '미술': 68, '영어': 68, '창체': 102 },
  56: { '국어': 204, '사회': 102, '도덕': 34, '수학': 136, '과학': 102, '실과': 68, '체육': 102, '음악': 68, '미술': 68, '영어': 102, '창체': 102 }
};
// 교육청 최소 시수 미리 정한 값 (학기마다)
var AUT_PRESETS = {
  base: { name: '기본: 1주 수업 시간 (연간 총 시수 ÷ 34)', min: null },
  gb: { name: '경북 예시 (3·4학년 29, 5·6학년 32차시)', min: { 3: 29, 4: 29, 5: 32, 6: 32 } },
  custom: { name: '직접 입력 (우리 교육청 지침)', min: null }
};

function autGroup_(g) { g = Number(g); return g <= 2 ? 12 : g <= 4 ? 34 : 56; }
function autGrade_() { var g = Number(classInfo_().grade); return g >= 1 && g <= 6 ? g : 4; }
function autSubjects_(grade) {
  if (typeof courseSubjects_ === 'function') { try { var s = courseSubjects_(grade); if (s && s.length) return s.slice(); } catch (e) {} }
  return Object.keys(AUT_DEFAULT_HOURS[autGroup_(grade)]);
}
function autJson_(v, def) {
  if (v === '' || v === null || v === undefined) return def;
  if (typeof v === 'object') return v;
  try { var o = JSON.parse(String(v)); return o === null ? def : o; } catch (e) { return def; }
}
function autStr_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/\r/g, '').trim().slice(0, max || 200); }
function autInt_(v, lo, hi) { var n = Math.round(Number(v)); if (!isFinite(n)) n = lo; return Math.max(lo, Math.min(hi, n)); }
function autOn_() { requireTeacher_(); if (!enabled_('autonomy')) throw new Error('학교자율시간 기능이 꺼져 있어요. 설정 → 기능 켜고 끄기에서 켜 주세요.'); }

/** 우리 반 학년의 기준 시수 {과목: 시간} (학교자율시간 과목 줄은 빼요) */
function autBase_(grade) {
  grade = grade || autGrade_();
  var map = {}, source = 'default';
  if (typeof courseHoursTable_ === 'function' && Number(grade) === autGrade_()) {
    try {
      var names = {};
      autCourses_().forEach(function (c) { names[c.name] = true; });
      courseHoursTable_().forEach(function (r) {
        if (r.autonomyId || names[r.subject]) return;
        var b = Number(r.base);
        if (r.subject && isFinite(b)) map[String(r.subject)] = b;
      });
      if (Object.keys(map).length) source = 'course';
    } catch (e) { map = {}; }
  }
  if (source === 'default') {
    var d = AUT_DEFAULT_HOURS[autGroup_(grade)];
    Object.keys(d).forEach(function (k) { map[k] = d[k]; });
  }
  var total = 0; Object.keys(map).forEach(function (k) { total += map[k]; });
  return { map: map, total: total, source: source };
}

/* ---------- 설정: 교육청 최소 시수 ---------- */

function autSettings_() {
  var raw = autJson_(classInfo_().autonomyMin, {});
  var preset = AUT_PRESETS[raw.preset] ? raw.preset : 'base';
  var min = {};
  [3, 4, 5, 6].forEach(function (g) {
    var v;
    if (preset === 'base') v = Math.round(autBaseTotal_(g) / 34);
    else if (preset === 'gb') v = AUT_PRESETS.gb.min[g];
    else v = raw.min && raw.min[g] !== undefined ? autInt_(raw.min[g], 0, 200) : Math.round(autBaseTotal_(g) / 34);
    min[g] = v;
  });
  return { preset: preset, min: min, note: autStr_(raw.note, 200), presets: Object.keys(AUT_PRESETS).map(function (k) { return { id: k, name: AUT_PRESETS[k].name }; }) };
}
function autBaseTotal_(g) {
  if (Number(g) === autGrade_()) return autBase_(g).total;
  var d = AUT_DEFAULT_HOURS[autGroup_(g)], t = 0; Object.keys(d).forEach(function (k) { t += d[k]; }); return t;
}

/** 교사: 최소 시수 정하기 (preset: base / gb / custom, min: {3:29,...}) */
function setAutonomySettings(preset, min, note) {
  autOn_();
  if (!AUT_PRESETS[preset]) throw new Error('알 수 없는 기준이에요.');
  var m = {};
  [3, 4, 5, 6].forEach(function (g) { if (min && min[g] !== undefined && min[g] !== '') m[g] = autInt_(min[g], 0, 200); });
  setKeyValue_(classDb_(), 'classSettings', 'autonomyMin', JSON.stringify({ preset: preset, min: m, note: autStr_(note, 200) }), '학교자율시간 최소 시수 (교육청 지침)');
  return autSettings_();
}

/* ---------- 읽기 ---------- */

function autCourses_() {
  return readTable_(classDb_(), 'autonomyCourses').map(autParse_);
}
function autParse_(r) {
  return {
    id: String(r.id), name: String(r.name || ''), type: AUT_TYPES[r.type] ? String(r.type) : 'activity', grade: Number(r.grade) || autGrade_(),
    hours1: Number(r.hours1) || 0, hours2: Number(r.hours2) || 0, mode: r.mode === 'intensive' ? 'intensive' : 'weekly',
    weekly: Number(r.weekly) || 2, status: AUT_STATUS[r.status] ? String(r.status) : 'plan', related: String(r.related || ''),
    abbr: String(r.abbr || ''), purpose: autJson_(r.purpose, {}), contents: autJson_(r.contents, { ideas: [], areas: [] }),
    standards: autJson_(r.standards, []), evalPlan: autJson_(r.evalPlan, []), approval: autJson_(r.approval, {}),
    checklist: autJson_(r.checklist, {}), placement: autJson_(r.placement, {}), note: String(r.note || '')
  };
}
function autLessons_(courseId) {
  return readTable_(classDb_(), 'autonomyLessons').filter(function (l) { return !courseId || String(l.courseId) === String(courseId); }).map(function (l) {
    return { id: String(l.id), courseId: String(l.courseId), seq: Number(l.seq) || 0, topic: String(l.topic || ''), activity: String(l.activity || ''),
      standards: String(l.standards || ''), evaluate: isTrue_(l.evaluate), term: Number(l.term) || 0, date: fmtDate_(l.date), period: Number(l.period) || '' };
  }).sort(function (a, b) { return a.seq - b.seq; });
}
function autSources_(courseId) {
  return readTable_(classDb_(), 'autonomySources').filter(function (s) { return !courseId || String(s.courseId) === String(courseId); }).map(function (s) {
    return { id: String(s.id), courseId: String(s.courseId), subject: String(s.subject), term: Number(s.term) === 1 ? 1 : 2, hours: Number(s.hours) || 0, note: String(s.note || '') };
  });
}

/**
 * D(course.gs)가 시수표에 합쳐요. [{subject: 과목명, base: 계획 시수, planned, term1, term2, autonomyId}]
 * 우리 반 학년의 과목·활동만 (완료된 것도 포함, 그해 시수에 들어가니까요)
 */
function autonomyHoursRows_() {
  var g = autGrade_();
  return autCourses_().filter(function (c) { return c.grade === g && c.name; }).map(function (c) {
    var total = c.hours1 + c.hours2;
    return { subject: c.name, base: total, planned: total, term1: c.hours1, term2: c.hours2, autonomyId: c.id };
  });
}

/** D(course.gs)가 기준 시수에서 빼요. {과목: 줄인 시간 (1·2학기 합)} */
function autonomySourcesSum_() {
  var out = {};
  autonomySourcesByTerm_().forEach(function (s) { out[s.subject] = (out[s.subject] || 0) + s.hours; });
  return out;
}
/** 학기까지 나눠서: [{subject, term, hours}] */
function autonomySourcesByTerm_() {
  var g = autGrade_(), ids = {};
  autCourses_().forEach(function (c) { if (c.grade === g) ids[c.id] = true; });
  var m = {};
  autSources_().forEach(function (s) {
    if (!ids[s.courseId] || !s.hours) return;
    var k = s.subject + '|' + s.term;
    m[k] = m[k] || { subject: s.subject, term: s.term, hours: 0 };
    m[k].hours += s.hours;
  });
  return Object.keys(m).map(function (k) { return m[k]; });
}

function autPlaced_(c) {
  var p = c.placement || {};
  return (p.t1 || []).length + (p.t2 || []).length;
}
function autCanPlace_() { return typeof setSlots_ === 'function' && typeof annualSlots_ === 'function'; }

/** 교사: 학교자율시간 첫 화면 */
function getAutonomy() {
  autOn_();
  var grade = autGrade_();
  var courses = autCourses_(), lessons = autLessons_(), sources = autSources_();
  var lc = {}, sc = {};
  lessons.forEach(function (l) { lc[l.courseId] = (lc[l.courseId] || 0) + 1; });
  sources.forEach(function (s) { sc[s.courseId] = (sc[s.courseId] || 0) + s.hours; });
  var termTotals = { 1: 0, 2: 0 };
  courses.forEach(function (c) { if (c.grade === grade) { termTotals[1] += c.hours1; termTotals[2] += c.hours2; } });
  return {
    grade: grade, today: todayStr_(), settings: autSettings_(), base: autBase_(grade), subjects: autSubjects_(grade),
    termTotals: termTotals, canPlace: autCanPlace_(), types: AUT_TYPES, statuses: AUT_STATUS,
    courses: courses.map(function (c) {
      return { id: c.id, name: c.name, type: c.type, status: c.status, grade: c.grade, hours1: c.hours1, hours2: c.hours2, mode: c.mode, weekly: c.weekly,
        related: c.related, lessons: lc[c.id] || 0, secured: sc[c.id] || 0, standards: (c.standards || []).length, placed: autPlaced_(c),
        purposeGoal: autStr_((c.purpose || {}).goal, 120) };
    })
  };
}

/** 교사: 과목·활동 하나 (마법사 전체 내용) */
function getAutonomyCourse(id) {
  autOn_();
  var c = autFind_(id);
  var lessons = autLessons_(c.id), sources = autSources_(c.id);
  return { course: c, lessons: lessons, sources: sources, check: autCheck_(c, lessons, sources), base: autBase_(c.grade),
    subjects: autSubjects_(c.grade), settings: autSettings_(), canPlace: autCanPlace_(), sourcesAll: autOtherSources_(c.id),
    schoolName: autSchoolName_(), today: todayStr_() };
}
/** 학교 이름 (공통 자료 → 우리 반 설정 순서) */
function autSchoolName_() {
  var n = '';
  try { if (typeof commonSettings_ === 'function') n = String(commonSettings_().schoolName || ''); } catch (e) {}
  if (!n) n = String(classInfo_().schoolName || '');
  return autStr_(n, 40);
}
function autFind_(id) {
  var c = autCourses_().filter(function (x) { return x.id === String(id); })[0];
  if (!c) throw new Error('과목·활동을 찾지 못했어요. 화면을 새로 고쳐 주세요.');
  return c;
}
/** 다른 과목·활동이 이미 줄인 시간 {과목: 시간} (20% 검사에 같이 넣어요) */
function autOtherSources_(courseId) {
  var g = autGrade_(), ids = {}, out = {};
  autCourses_().forEach(function (c) { if (c.grade === g && c.id !== String(courseId)) ids[c.id] = true; });
  autSources_().forEach(function (s) { if (ids[s.courseId]) out[s.subject] = (out[s.subject] || 0) + s.hours; });
  return out;
}

/* ---------- 저장 ---------- */

function autCode_(grade, related, abbr, area, n) {
  return '[' + grade + String(related || '').charAt(0) + String(abbr || '') + pad2_(area) + '-' + pad2_(n) + ']';
}

/** 화면에서 받은 값을 정리해요 (길이 자르기, 모양 맞추기) */
function autClean_(d, old) {
  d = d || {};
  var o = {};
  o.name = autStr_(d.name, 30);
  if (!o.name) throw new Error('과목·활동 이름을 써 주세요.');
  o.type = AUT_TYPES[d.type] ? d.type : 'activity';
  o.grade = autInt_(d.grade || autGrade_(), 1, 6);
  o.hours1 = autInt_(d.hours1, 0, 68);
  o.hours2 = autInt_(d.hours2, 0, 68);
  o.mode = d.mode === 'intensive' ? 'intensive' : 'weekly';
  o.weekly = autInt_(d.weekly || 2, 1, 10);
  o.related = autStr_(d.related, 10);
  o.abbr = autStr_(d.abbr, 6).replace(/[\s\[\]\-0-9]/g, '');
  var p = d.purpose || {};
  o.purpose = { student: autStr_(p.student, 1000), local: autStr_(p.local, 1000), school: autStr_(p.school, 1000), goal: autStr_(p.goal, 1000) };
  var ct = d.contents || {};
  o.contents = {
    ideas: [].concat(ct.ideas || []).slice(0, 6).map(function (x) { return autStr_(x, 300); }).filter(String),
    areas: [].concat(ct.areas || []).slice(0, 6).map(function (a) {
      a = a || {}; return { name: autStr_(a.name, 30), knowledge: autStr_(a.knowledge, 500), skills: autStr_(a.skills, 500), values: autStr_(a.values, 500) };
    }).filter(function (a) { return a.name || a.knowledge || a.skills || a.values; })
  };
  var cnt = {};
  o.standards = [].concat(d.standards || []).slice(0, 30).map(function (s) {
    s = s || {};
    var area = autInt_(s.area || 1, 1, 9);
    cnt[area] = (cnt[area] || 0) + 1;
    var auto = s.auto !== false;
    var code = auto ? autCode_(o.grade, o.related, o.abbr, area, cnt[area]) : autStr_(s.code, 30);
    return { code: code, auto: auto, area: area, text: autStr_(s.text, 400), origin: autStr_(s.origin, 300) };
  }).filter(function (s) { return s.text; });
  o.evalPlan = [].concat(d.evalPlan || []).slice(0, 12).map(function (e) {
    e = e || {};
    return { element: autStr_(e.element, 200), standard: autStr_(e.standard, 200), method: autStr_(e.method, 40), timing: autStr_(e.timing, 40),
      high: autStr_(e.high, 300), mid: autStr_(e.mid, 300), low: autStr_(e.low, 300), neis: autStr_(e.neis, 500) };
  }).filter(function (e) { return e.element || e.high; });
  var ap = d.approval || {};
  o.approval = { source: autStr_(ap.source, 100), approvedBy: autStr_(ap.approvedBy, 40), approvedNo: autStr_(ap.approvedNo, 60),
    approvedDate: autStr_(ap.approvedDate, 10), requestDate: autStr_(ap.requestDate, 10), committeeDate: autStr_(ap.committeeDate, 10),
    consultDate: autStr_(ap.consultDate, 10), school: autStr_(ap.school, 40), writer: autStr_(ap.writer, 40) };
  var ck = d.checklist || {}, okk = {};
  Object.keys(ck).slice(0, 30).forEach(function (k) { if (/^[a-z0-9]{1,12}$/i.test(k)) okk[k] = !!ck[k]; });
  o.checklist = okk;
  o.note = autStr_(d.note, 1000);
  o.status = AUT_STATUS[d.status] ? d.status : (old ? old.status : (o.type === 'subject' ? 'approval' : 'plan'));
  return o;
}
function autRow_(o) {
  return { name: o.name, type: o.type, grade: o.grade, hours1: o.hours1, hours2: o.hours2, mode: o.mode, weekly: o.weekly, status: o.status,
    related: o.related, abbr: o.abbr, purpose: JSON.stringify(o.purpose), contents: JSON.stringify(o.contents), standards: JSON.stringify(o.standards),
    evalPlan: JSON.stringify(o.evalPlan), approval: JSON.stringify(o.approval), checklist: JSON.stringify(o.checklist), note: o.note };
}

/** 교사: 과목·활동 저장 (id 가 없으면 새로 만들어요. 같은 이름을 두 번 눌러도 하나만 생겨요) */
function saveAutonomyCourse(d) {
  autOn_();
  d = d || {};
  var id = d.id ? String(d.id) : '';
  var saved = withLock_(function () {
    if (id) {
      var old = autFind_(id);
      var o = autClean_(d, old);
      updateRecord_(classDb_(), 'autonomyCourses', id, autRow_(o));
      if (o.name !== old.name) autRenameSlots_(old, o.name);
      return id;
    }
    var o2 = autClean_(d, null);
    if (autCourses_().length >= 20) throw new Error('과목·활동은 20개까지 만들 수 있어요.');
    var r = upsert_(classDb_(), 'autonomyCourses', function (x) { return String(x.name) === o2.name && Number(x.grade) === o2.grade; },
      function (old) { return old ? null : autRow_(o2); });
    return String(r.id);
  });
  return getAutonomyCourse(saved);
}

/** 이름을 바꾸면 연간시간표에 넣어 둔 칸의 과목 이름도 같이 바꿔요 (시수·진도가 이름으로 이어져 있어요). */
function autRenameSlots_(c, name) {
  if (!autCanPlace_()) return;
  var keys = {};
  [1, 2].forEach(function (t) { ((c.placement || {})['t' + t] || []).forEach(function (p) { keys[p.date + '|' + Number(p.period)] = true; }); });
  var list = annualSlots_().filter(function (s) {
    return s.kind === 'autonomy' && (s.autonomyId === c.id || (!s.autonomyId && keys[s.date + '|' + s.period] && s.subject === c.name));
  }).map(function (s) { return { date: s.date, period: s.period, subject: name, kind: 'autonomy', autonomyId: c.id, memo: s.memo }; });
  if (list.length) setSlots_(list);
}

/** 교사: 상태만 바꾸기 */
function setAutonomyStatus(id, status) {
  autOn_();
  if (!AUT_STATUS[status]) throw new Error('알 수 없는 상태예요.');
  autFind_(id);
  updateRecord_(classDb_(), 'autonomyCourses', String(id), { status: status });
  return getAutonomy();
}

/** 교사: 과목·활동 지우기 (차시·시수 확보도 같이. 연간시간표에 넣은 칸은 먼저 되돌려요) */
function deleteAutonomyCourse(id) {
  autOn_();
  var c = autFind_(id);
  withLock_(function () {
    if (autPlaced_(c) && autCanPlace_()) { autRestore_(c, 1); autRestore_(c, 2); }
    deleteRecords_(classDb_(), 'autonomyLessons', function (l) { return String(l.courseId) === c.id; });
    deleteRecords_(classDb_(), 'autonomySources', function (s) { return String(s.courseId) === c.id; });
    deleteRecord_(classDb_(), 'autonomyCourses', c.id);
  });
  return getAutonomy();
}

/** 교사: 차시별 계획을 통째로 저장 [{topic, activity, standards, evaluate}] (순서 = 차시) */
function saveAutonomyLessons(courseId, list) {
  autOn_();
  var c = autFind_(courseId);
  list = [].concat(list || []).slice(0, AUT_MAX_LESSONS);
  var p = c.placement || {}, t1 = p.t1 || [], t2 = p.t2 || [];
  var rows = list.map(function (l, i) {
    l = l || {};
    var term = i < c.hours1 ? 1 : 2, at = term === 1 ? t1[i] : t2[i - c.hours1];
    return { courseId: c.id, seq: i + 1, topic: autStr_(l.topic, 200), activity: autStr_(l.activity, 500),
      standards: autStr_(l.standards, 200), evaluate: !!l.evaluate, term: term, date: at ? at.date : '', period: at ? at.period : '' };
  });
  withLock_(function () {
    deleteRecords_(classDb_(), 'autonomyLessons', function (l) { return String(l.courseId) === c.id; });
    if (rows.length) appendRecords_(classDb_(), 'autonomyLessons', rows);
  });
  return getAutonomyCourse(c.id);
}

/** 교사: 시수 확보(줄인 교과·창체)를 통째로 저장 [{subject, term, hours, note}] */
function saveAutonomySources(courseId, list) {
  autOn_();
  var c = autFind_(courseId);
  var subs = autSubjects_(c.grade);
  var seen = {};
  var rows = [].concat(list || []).slice(0, 30).map(function (s) {
    s = s || {};
    var subject = autStr_(s.subject, 20), term = Number(s.term) === 1 ? 1 : 2, hours = autInt_(s.hours, 0, 68);
    if (!subject || !hours) return null;
    if (subs.indexOf(subject) < 0) throw new Error('"' + subject + '" 는 ' + c.grade + '학년 교과·창체 목록에 없어요.');
    if (AUT_NO_CUT.indexOf(subject) >= 0) throw new Error(subject + ' 는 기준 시수보다 줄일 수 없어요. (체육·예술 교과(군)는 감축 편성 불가)');
    var k = subject + '|' + term;
    if (seen[k]) { seen[k].hours += hours; return null; }
    seen[k] = { courseId: c.id, subject: subject, term: term, hours: hours, note: autStr_(s.note, 200) };
    return seen[k];
  }).filter(Boolean);
  withLock_(function () {
    deleteRecords_(classDb_(), 'autonomySources', function (s) { return String(s.courseId) === c.id; });
    if (rows.length) appendRecords_(classDb_(), 'autonomySources', rows);
  });
  return getAutonomyCourse(c.id);
}

/** 교사: 자체 검토 체크 표시만 저장 */
function saveAutonomyChecklist(courseId, checklist) {
  autOn_();
  var c = autFind_(courseId), ok = {};
  Object.keys(checklist || {}).slice(0, 30).forEach(function (k) { if (/^[a-z0-9]{1,12}$/i.test(k)) ok[k] = !!checklist[k]; });
  updateRecord_(classDb_(), 'autonomyCourses', c.id, { checklist: JSON.stringify(ok) });
  return ok;
}

/* ---------- 점검 ---------- */

/** [{level: ok|warn|stop, area, text}] — stop 은 규정에 어긋나는 것, warn 은 확인할 것 */
function autCheck_(c, lessons, sources) {
  var out = [];
  function add(level, area, text) { out.push({ level: level, area: area, text: text }); }
  var st = autSettings_(), base = autBase_(c.grade).map, others = autOtherSources_(c.id);
  var total = c.hours1 + c.hours2;
  if (c.grade < 3) add('warn', '기본', '학교자율시간은 3~6학년에서 운영해요. (1·2학년은 해당 없음)');
  if (!total) add('stop', '기본', '1학기나 2학기 시수를 넣어 주세요.');
  // 학기 최소 시수: 그 학기 우리 반 학교자율시간 전체
  var termSum = { 1: 0, 2: 0 };
  autCourses_().forEach(function (x) { if (x.grade === c.grade) { termSum[1] += x.hours1; termSum[2] += x.hours2; } });
  var min = st.min[c.grade];
  [1, 2].forEach(function (t) {
    if (!c['hours' + t] || !min) return;
    if (termSum[t] < min) add('warn', '시수', t + '학기 학교자율시간이 모두 ' + termSum[t] + '시간이에요. 설정한 기준(' + min + '시간, 학기별 1주) 보다 적어요.');
    else add('ok', '시수', t + '학기 ' + termSum[t] + '시간 · 기준 ' + min + '시간 이상');
  });
  // 시수 확보
  [1, 2].forEach(function (t) {
    var need = c['hours' + t]; if (!need) return;
    var got = 0; sources.forEach(function (s) { if (s.term === t) got += s.hours; });
    if (got !== need) add('warn', '시수 확보', t + '학기: 운영 ' + need + '시간인데 교과·창체에서 확보한 시간은 ' + got + '시간이에요.');
    else add('ok', '시수 확보', t + '학기 ' + need + '시간을 교과·창체에서 확보했어요.');
  });
  var cut = {};
  sources.forEach(function (s) { cut[s.subject] = (cut[s.subject] || 0) + s.hours; });
  Object.keys(cut).forEach(function (sub) {
    var all = cut[sub] + (others[sub] || 0), b = base[sub];
    if (AUT_NO_CUT.indexOf(sub) >= 0) { add('stop', '시수 확보', sub + ' 는 기준 시수보다 줄일 수 없어요 (체육·예술).'); return; }
    if (!b) { add('warn', '시수 확보', sub + ' 기준 시수를 찾지 못했어요.'); return; }
    var lim = Math.floor(b * AUT_CUT_RATE);
    if (all > lim) add('stop', '시수 확보', sub + ': ' + all + '시간을 줄였어요. 기준 ' + b + '시간의 20%(' + lim + '시간)를 넘어요.');
    else if (all > lim * 0.75) add('warn', '시수 확보', sub + ': ' + all + '시간 줄임 (20% 한도 ' + lim + '시간에 가까워요). 성취기준을 모두 배울 수 있는지 확인해 주세요.');
  });
  // 내용
  if (!(c.contents.ideas || []).length) add('warn', '내용 체계', '핵심 아이디어를 하나 이상 써 주세요.');
  if (!(c.contents.areas || []).length) add('warn', '내용 체계', '영역과 내용 요소(지식·이해, 과정·기능, 가치·태도)를 써 주세요.');
  var stds = c.standards || [];
  if (!stds.length) add('warn', '성취기준', c.type === 'activity' ? '성취기준을 개발하거나 교과 성취기준을 재구조화해 넣어 주세요.' : '과목은 성취기준을 새로 개발해야 해요.');
  else add('ok', '성취기준', '성취기준 ' + stds.length + '개');
  if (c.type === 'activity' && stds.some(function (s) { return s.origin; })) add('ok', '성취기준', '재구조화는 학습 요소 추가·수정·변형만 돼요 (덜어내기·나누기·잇기는 안 돼요).');
  if (lessons.length !== total && total) add('warn', '차시', '차시 계획이 ' + lessons.length + '차시예요. 시수(' + total + '시간)와 맞춰 주세요.');
  else if (total) add('ok', '차시', '차시 계획 ' + lessons.length + '차시');
  var used = {};
  lessons.forEach(function (l) { String(l.standards).split(/[,\s]+/).forEach(function (x) { if (x) used[x] = true; }); });
  var unused = stds.filter(function (s) { return !used[s.code]; }).map(function (s) { return s.code; });
  if (stds.length && unused.length) add('warn', '차시', '차시에 연결되지 않은 성취기준: ' + unused.join(', '));
  if (!(c.evalPlan || []).length) add('warn', '평가', '평가 계획을 하나 이상 써 주세요. (결과는 학기말 종합의견에 기록)');
  else if (!lessons.some(function (l) { return l.evaluate; })) add('warn', '평가', '평가하는 차시를 표시해 주세요.');
  var ap = c.approval || {};
  if (c.type === 'subject' && !ap.approvedDate) add('warn', '승인', '교육감 승인이 필요해요. 신청 기한(보통 개설 전 학년도 8월 말, 시도마다 다름)을 교육청 지침에서 확인해 주세요.');
  if (c.type === 'imported' && !ap.source) add('warn', '승인', '가져온 과목의 승인 시도·학교를 적어 주세요. (다른 시도 승인 과목은 따로 승인 없이 편성)');
  if (c.type === 'activity' && !ap.committeeDate) add('warn', '승인', '활동은 학교운영위원회 심의를 거쳐요. 심의 날짜를 적어 주세요.');
  if (autCanPlace_() && total && autPlaced_(c) < total) add('warn', '배치', '연간시간표에 ' + autPlaced_(c) + '/' + total + '시간 넣었어요.');
  return out;
}

/**
 * [F 제공] 교육과정 종합 점검에 넣을 항목 [{level: warn|info|ok, title, detail, tab}]
 * 과목·활동마다 연간시간표에 넣은 시간, 학기 최소 시수, 승인·심의 상태를 봐요.
 */
function autonomyCheck_() {
  var g = autGrade_(), out = [];
  function add(level, title, detail) { out.push({ level: level, title: title, detail: detail || '', tab: 'autonomy' }); }
  var list = autCourses_().filter(function (c) { return c.grade === g && c.name; });
  if (g < 3) return out;
  if (!list.length) { add('info', '학교자율시간 과목·활동이 아직 없어요', '3~6학년은 학기마다 한 주 분량 이상의 학교자율시간을 운영해요. 교육과정 → 학교자율시간에서 예시를 불러와 고쳐 쓰면 빨라요.'); return out; }
  var st = autSettings_(), min = st.min[g], sum = { 1: 0, 2: 0 };
  list.forEach(function (c) { sum[1] += c.hours1; sum[2] += c.hours2; });
  [1, 2].forEach(function (t) {
    if (sum[t] && min && sum[t] < min) add('warn', t + '학기 학교자율시간이 기준보다 적어요', '모두 ' + sum[t] + '시간, 설정한 기준 ' + min + '시간 (학기별 1주 분량)');
  });
  if (min && !sum[1] && !sum[2]) add('warn', '학교자율시간 시수가 없어요', '과목·활동의 1학기 또는 2학기 시수를 넣어 주세요.');
  var canPlace = autCanPlace_();
  var srcAll = autSources_();
  list.forEach(function (c) {
    var total = c.hours1 + c.hours2, placed = autPlaced_(c);
    var got = 0; srcAll.forEach(function (s) { if (s.courseId === c.id) got += s.hours; });
    if (total && got !== total) add('warn', '"' + c.name + '" 시수 확보가 맞지 않아요', '운영 ' + total + '시간, 교과·창체에서 줄인 시간 ' + got + '시간 → 8단계 "시수 확보"에서 맞춰 주세요.');
    if (canPlace && total) {
      if (placed < total) add('warn', '"' + c.name + '" 연간시간표에 ' + placed + '/' + total + '시간 넣었어요', (total - placed) + '시간을 더 넣어야 해요 → 9단계 "운영 배치"에서 미리 보고 넣어 주세요. 칸이 모자라면 8단계에서 줄일 과목을 늘려요.');
      else add('ok', '"' + c.name + '" 연간시간표에 ' + total + '시간을 모두 넣었어요', '');
    }
    var ap = c.approval || {};
    if (c.type === 'subject' && !ap.approvedDate) add('warn', '"' + c.name + '" 교육감 승인이 아직이에요', '승인 신청 기한을 교육청 지침에서 확인해 주세요. 승인 날짜를 10단계에 적으면 사라져요.');
    else if (c.type === 'activity' && !ap.committeeDate) add('info', '"' + c.name + '" 학교운영위원회 심의 예정', '심의를 마치면 10단계 "승인·심의 기록"에 날짜를 적어 주세요.');
    else if (c.type === 'imported' && !ap.source) add('info', '"' + c.name + '" 승인한 시도·학교를 적어 주세요', '다른 시도 승인 과목은 출처를 남겨 두어요.');
  });
  return out;
}

/** 교사: 점검만 다시 (화면 새로 고칠 때) */
function checkAutonomyCourse(id) {
  autOn_();
  var c = autFind_(id);
  return autCheck_(c, autLessons_(c.id), autSources_(c.id));
}

/* ---------- 연간시간표 배치 ---------- */

/** 요일 (0=일 ~ 6=토). 시간대와 상관없이 UTC 로 셈해요. */
function autDow_(iso) {
  iso = String(iso || '');
  return new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))).getUTCDay();
}
function autWeekKey_(iso) {
  var dow = (autDow_(iso) + 6) % 7;
  return addDays_(iso, -dow);
}

/**
 * 배치할 칸 고르기. opts = {term, from, to, mode, perWeek, days:[1..5]}
 * 줄이기로 한 교과 칸(시수 확보)을 날짜 순으로 바꿔요. 이미 이 과목이 들어간 칸은 원래 과목으로 쳐요.
 */
function autPlan_(c, opts) {
  opts = opts || {};
  var term = Number(opts.term) === 1 ? 1 : 2;
  var need = c['hours' + term];
  if (!need) throw new Error(term + '학기 시수가 없어요.');
  var budget = {}, any = false;
  autSources_(c.id).forEach(function (s) { if (s.term === term && s.hours) { budget[s.subject] = (budget[s.subject] || 0) + s.hours; any = true; } });
  if (!any) throw new Error('먼저 8단계 "시수 확보"에서 ' + term + '학기에 줄일 교과·창체를 정해 주세요.');
  var from = /^\d{4}-\d{2}-\d{2}$/.test(opts.from || '') ? opts.from : '', to = /^\d{4}-\d{2}-\d{2}$/.test(opts.to || '') ? opts.to : '';
  var r = autTermRange_(term), autoFrom = !from;
  var tomorrow = addDays_(todayStr_(), 1);
  // 시작 날짜를 비우면 "학기 처음"과 "내일" 중 늦은 날부터 (지난 수업 시간은 바꾸지 않아요)
  if (!from) from = r.from > tomorrow || opts.includePast ? r.from : tomorrow;
  to = to || r.to;
  if (from > to) {
    if (autoFrom) throw new Error(term + '학기 수업일이 이미 지났어요. 지난 날짜에 넣으려면 시작 날짜를 직접 골라 주세요.');
    throw new Error('시작 날짜가 끝 날짜보다 늦어요.');
  }
  var mine = {}, keepPast = [];
  ((c.placement || {})['t' + term] || []).forEach(function (p) {
    mine[p.date + '|' + p.period] = p;
    // 시작 날짜를 비웠을 때, 오늘까지 이미 넣어 둔 칸은 그대로 두고 그 뒤만 다시 골라요.
    if (autoFrom && p.date < from && p.date >= r.from) keepPast.push(p);
  });
  var days = [].concat(opts.days || []).map(Number).filter(function (d) { return d >= 1 && d <= 6; });
  var perWeek = autInt_(opts.perWeek || c.weekly || 2, 1, 10);
  var mode = opts.mode === 'intensive' ? 'intensive' : (opts.mode === 'weekly' ? 'weekly' : c.mode);
  var slots = annualSlots_(from, to).map(function (s) {
    var k = s.date + '|' + s.period, m = mine[k];
    if (m) return { date: s.date, period: Number(s.period), from: m.from, fromKind: m.fromKind };
    if (s.kind === 'autonomy' || s.kind === 'event') return null;
    return { date: String(s.date), period: Number(s.period), from: String(s.subject), fromKind: String(s.kind || 'base') };
  }).filter(function (s) { return s && budget[autKey_(s.from)] > 0; });
  if (days.length) slots = slots.filter(function (s) { var d = autDow_(s.date); return days.indexOf(d === 0 ? 7 : d) >= 0; });
  slots.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.period - b.period; });
  var left = {}; Object.keys(budget).forEach(function (k) { left[k] = budget[k]; });
  var out = [], weekCount = {};
  keepPast.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.period - b.period; }).forEach(function (p) {
    if (out.length >= need) return;
    var bk = autKey_(p.from);
    left[bk] = (left[bk] || 0) - 1;
    var wk = autWeekKey_(p.date); weekCount[wk] = (weekCount[wk] || 0) + 1;
    out.push({ date: p.date, period: Number(p.period), from: p.from, fromKind: p.fromKind, kept: true });
  });
  var kept = out.length;
  for (var i = 0; i < slots.length && out.length < need; i++) {
    var s = slots[i];
    var bk = autKey_(s.from);
    if (!(left[bk] > 0)) continue;
    if (mode === 'weekly') {
      var wk = autWeekKey_(s.date);
      if ((weekCount[wk] || 0) >= perWeek) continue;
      weekCount[wk] = (weekCount[wk] || 0) + 1;
    }
    left[bk]--;
    out.push(s);
  }
  out.forEach(function (s, i) { s.seq = i + 1; });
  var used = {};
  out.forEach(function (s) { var k = autKey_(s.from); used[k] = (used[k] || 0) + 1; });
  return { term: term, from: from, to: to, mode: mode, perWeek: perWeek, need: need, got: out.length, list: out, used: used, budget: budget,
    shortage: Math.max(0, need - out.length), kept: kept, autoFrom: autoFrom, termFrom: r.from, termTo: r.to, today: todayStr_() };
}

/** 연간시간표 칸 과목 → 시수 확보 과목 ('창체/동아리활동' → '창체') */
function autKey_(subject) { subject = String(subject || ''); return subject.indexOf('창체') === 0 ? '창체' : subject; }

function autTermRange_(term) {
  var y = Number(String(classInfo_().year || todayStr_().slice(0, 4)).slice(0, 4)) || Number(todayStr_().slice(0, 4));
  var from = term === 1 ? y + '-03-01' : y + '-08-01', to = term === 1 ? y + '-07-31' : (y + 1) + '-02-28';
  if (typeof schoolDays_ === 'function') {
    try {
      var ds = schoolDays_().filter(function (d) { return Number(d.term) === term && d.kind === 'class'; });
      if (ds.length) { from = ds[0].date; to = ds[ds.length - 1].date; }
    } catch (e) {}
  }
  return { from: from, to: to };
}

/** 교사: 배치 미리보기 (아직 바꾸지 않아요) */
function previewAutonomyPlacement(courseId, opts) {
  autOn_();
  if (!autCanPlace_()) throw new Error('연간시간표 기능이 아직 없어요. 교육과정 → 시간표에서 연간시간표를 먼저 만들어 주세요.');
  var c = autFind_(courseId);
  var p = autPlan_(c, opts);
  var lessons = autLessons_(c.id).filter(function (l, i) { return p.term === 1 ? i < c.hours1 : i >= c.hours1; });
  p.list.forEach(function (s, i) { s.topic = lessons[i] ? lessons[i].topic : ''; });
  return p;
}

/** 교사: 미리보기대로 연간시간표에 넣기 (전에 넣은 칸은 먼저 원래 과목으로 되돌려요) */
function applyAutonomyPlacement(courseId, opts) {
  autOn_();
  if (!autCanPlace_()) throw new Error('연간시간표 기능이 아직 없어요.');
  var res;
  withLock_(function () {
    var c = autFind_(courseId);
    var p = autPlan_(c, opts);
    if (!p.list.length) throw new Error('바꿀 수 있는 칸이 없어요. 기간이나 시수 확보를 확인해 주세요.');
    var newKeys = {};
    p.list.forEach(function (s) { newKeys[s.date + '|' + s.period] = true; });
    var old = ((c.placement || {})['t' + p.term] || []).filter(function (s) { return !newKeys[s.date + '|' + s.period]; });
    if (old.length) setSlots_(old.map(function (s) { return { date: s.date, period: s.period, subject: s.from, kind: s.fromKind || 'base', autonomyId: '', memo: '' }; }));
    setSlots_(p.list.map(function (s) { return { date: s.date, period: s.period, subject: c.name, kind: 'autonomy', autonomyId: c.id, memo: s.seq + '차시' }; }));
    var pl = c.placement || {};
    pl['t' + p.term] = p.list.map(function (s) { return { date: s.date, period: s.period, from: s.from, fromKind: s.fromKind }; });
    updateRecord_(classDb_(), 'autonomyCourses', c.id, { placement: JSON.stringify(pl) });
    c.placement = pl;
    autSyncLessonDates_(c);
    res = p;
  });
  var out = getAutonomyCourse(courseId);
  out.applied = { term: res.term, got: res.got, shortage: res.shortage };
  return out;
}

/** 교사: 연간시간표에서 빼고 원래 과목으로 되돌리기 */
function clearAutonomyPlacement(courseId, term) {
  autOn_();
  if (!autCanPlace_()) throw new Error('연간시간표 기능이 아직 없어요.');
  withLock_(function () {
    var c = autFind_(courseId);
    [1, 2].forEach(function (t) { if (!term || Number(term) === t) autRestore_(c, t); });
    autSyncLessonDates_(c);
  });
  return getAutonomyCourse(courseId);
}
function autRestore_(c, t) {
  var pl = c.placement || {}, list = pl['t' + t] || [];
  if (list.length) setSlots_(list.map(function (s) { return { date: s.date, period: s.period, subject: s.from, kind: s.fromKind || 'base', autonomyId: '', memo: '' }; }));
  pl['t' + t] = [];
  c.placement = pl;
  updateRecord_(classDb_(), 'autonomyCourses', c.id, { placement: JSON.stringify(pl) });
}
function autSyncLessonDates_(c) {
  var ls = autLessons_(c.id);
  if (!ls.length) return;
  var p = c.placement || {}, t1 = p.t1 || [], t2 = p.t2 || [];
  saveLessonsRaw_(c, ls.map(function (l, i) {
    var term = i < c.hours1 ? 1 : 2, at = term === 1 ? t1[i] : t2[i - c.hours1];
    return { courseId: c.id, seq: i + 1, topic: l.topic, activity: l.activity, standards: l.standards, evaluate: l.evaluate, term: term, date: at ? at.date : '', period: at ? at.period : '' };
  }));
}
function saveLessonsRaw_(c, rows) {
  withLock_(function () {
    deleteRecords_(classDb_(), 'autonomyLessons', function (l) { return String(l.courseId) === c.id; });
    if (rows.length) appendRecords_(classDb_(), 'autonomyLessons', rows);
  });
}

/* ---------- 예시 과목 ---------- */

/** 교사: 예시 "우리 고장 생태 탐구" 불러오기 (이미 있으면 그것을 열어요) */
function loadAutonomySample() {
  autOn_();
  var g = autGrade_(), gg = g >= 3 ? g : 4;
  var name = '우리 고장 생태 탐구';
  var have = autCourses_().filter(function (c) { return c.name === name && c.grade === gg; })[0];
  if (have) return getAutonomyCourse(have.id);
  var hours = autSettings_().min[gg] || (gg <= 4 ? 29 : 32);
  var related = gg <= 4 ? '사회' : '과학';
  var data = {
    name: name, type: 'activity', grade: gg, hours1: 0, hours2: hours, mode: 'weekly', weekly: 2, related: related, abbr: '생태', status: 'plan',
    purpose: {
      student: '학생들이 동네 하천과 공원을 자주 지나가지만 그곳에 사는 생물과 환경 변화에는 관심이 적어요. 사전 설문에서 "우리 동네 생물을 3가지 이상 말할 수 있다"는 학생이 30% 정도였어요.',
      local: '학교 가까이에 하천, 논, 마을 숲이 있고, 지역 환경 단체와 생태 해설사의 도움을 받을 수 있어요.',
      school: '학교 교육 목표 "자연과 함께 자라는 어린이"와 생태 전환 교육 중점 과제에 맞닿아 있어요.',
      goal: '우리 고장의 생태 환경을 직접 탐구하여 생물과 사람이 함께 살아가는 방법을 찾고, 생태 지킴이로서 실천하는 태도를 기른다.'
    },
    contents: {
      ideas: ['우리 고장의 자연환경에는 다양한 생물이 서로 관계를 맺으며 살아간다.', '사람의 생활은 생태계에 영향을 주며, 작은 실천이 고장의 환경을 바꿀 수 있다.'],
      areas: [
        { name: '생태 만나기', knowledge: '고장의 하천·숲·논의 생물, 계절에 따른 변화', skills: '관찰하기, 기록하기, 생태 지도 그리기', values: '자연에 대한 호기심' },
        { name: '생태 탐구하기', knowledge: '생물과 환경의 관계, 사람의 생활이 주는 영향', skills: '질문 만들기, 자료 조사하기, 면담하기', values: '생명 존중' },
        { name: '생태 지키기', knowledge: '고장의 환경 문제와 해결 방법', skills: '실천 계획 세우기, 캠페인 하기, 발표하기', values: '공동체 의식, 실천 의지' }
      ]
    },
    standards: [
      { area: 1, text: '우리 고장의 하천과 숲을 관찰하여 사는 생물을 조사하고 생태 지도로 나타낸다.' },
      { area: 1, text: '계절에 따라 달라지는 고장의 자연 모습을 꾸준히 관찰하고 기록하는 습관을 기른다.' },
      { area: 2, text: '고장의 생물과 환경, 사람의 생활이 서로 영향을 주고받음을 탐구하여 설명한다.' },
      { area: 3, text: '고장의 환경 문제를 찾아 해결 방법을 계획하고 실천하며 생명을 존중하는 태도를 기른다.' }
    ],
    evalPlan: [
      { element: '생태 지도 만들기', standard: '01-01', method: '관찰·산출물', timing: '9월', high: '여러 장소의 생물을 정확히 조사하여 특징이 잘 드러나게 생태 지도로 나타냄', mid: '생물을 조사하여 생태 지도로 나타냄', low: '도움을 받아 몇 가지 생물을 조사함',
        neis: '우리 고장 하천의 생물을 꼼꼼히 관찰하여 서식 장소별 특징이 드러나는 생태 지도를 완성함.' },
      { element: '생물과 사람의 관계 설명하기', standard: '02-01', method: '구술·서술', timing: '10월', high: '조사한 자료를 근거로 생물·환경·사람의 관계를 논리적으로 설명함', mid: '생물과 환경의 관계를 설명함', low: '도움을 받아 관계를 이야기함',
        neis: '면담과 자료 조사를 바탕으로 사람의 생활이 하천 생물에 주는 영향을 근거를 들어 설명함.' },
      { element: '생태 지킴이 실천', standard: '03-01', method: '자기·동료 평가, 포트폴리오', timing: '11~12월', high: '실천 계획을 스스로 세워 꾸준히 실천하고 친구들과 나눔', mid: '실천 계획을 세워 실천함', low: '도움을 받아 실천함',
        neis: '고장의 하천 쓰레기 문제를 해결하기 위한 캠페인을 계획하고 친구들과 꾸준히 실천하며 생명을 존중하는 태도를 보임.' }
    ],
    approval: { committeeDate: '', consultDate: '' }
  };
  data.evalPlan.forEach(function (e) { e.standard = autCode_(gg, related, '생태', Number(e.standard.slice(0, 2)), Number(e.standard.slice(3))); });
  var r = saveAutonomyCourse(data);
  var id = r.course.id;
  var plan = [
    ['우리 고장 생태 탐구 시작하기', '탐구 질문 만들기, 생태 탐구 공책 만들기', '01-01', 1],
    ['학교 둘레 생물 찾기', '학교 화단·운동장 생물 관찰하고 기록하기', '01-01', 2],
    ['하천 생태 관찰 (현장 체험)', '하천 생물 관찰, 사진 찍기, 관찰 기록장 쓰기', '01-01', 3],
    ['생태 지도 그리기', '관찰한 생물을 장소별로 지도에 나타내기', '01-01', 3, true],
    ['계절 관찰 일기', '같은 장소를 정해 사진과 글로 계절 변화 기록하기', '01-02', 2],
    ['생물과 환경의 관계 알아보기', '먹이 관계, 사는 곳 조건 조사하기', '02-01', 2],
    ['생태 해설사와 면담', '면담 질문 준비하고 면담하기', '02-01', 2],
    ['사람의 생활과 생태계', '사람이 생태계에 주는 영향 조사하고 토의하기', '02-01', 3, true],
    ['고장의 환경 문제 찾기', '사진·뉴스 자료로 문제 찾고 까닭 이야기하기', '03-01', 2],
    ['생태 지킴이 실천 계획', '모둠별 실천 계획 세우기', '03-01', 2],
    ['생태 지킴이 캠페인', '포스터 만들기, 캠페인 하기', '03-01', 3, true],
    ['생태 탐구 발표회', '탐구 결과 발표, 자기·동료 평가', '03-01', 2, true],
    ['돌아보기', '배운 점 정리, 다음 실천 다짐', '01-02', 2]
  ];
  var rows = [];
  plan.forEach(function (p) {
    for (var i = 0; i < p[3]; i++) rows.push({ topic: p[0] + (p[3] > 1 ? ' (' + (i + 1) + ')' : ''), activity: p[1], standards: autCode_(gg, related, '생태', Number(p[2].slice(0, 2)), Number(p[2].slice(3))), evaluate: !!p[4] && i === p[3] - 1 });
  });
  while (rows.length < hours) rows.push({ topic: '생태 탐구 더 하기', activity: '모둠 탐구 이어 하기', standards: '', evaluate: false });
  rows = rows.slice(0, hours);
  saveAutonomyLessons(id, rows);
  var src = gg <= 4 ? [['사회', 8], ['과학', 8], ['국어', 6], ['창체', 7]] : [['과학', 8], ['사회', 8], ['국어', 8], ['창체', 8]];
  var sum = 0; src.forEach(function (s) { sum += s[1]; });
  if (sum !== hours) src[2][1] += hours - sum;
  return saveAutonomySources(id, src.map(function (s) { return { subject: s[0], term: 2, hours: s[1], note: '단원 재구성으로 겹치는 차시를 학교자율시간에서 함께 다뤄요' }; }));
}
