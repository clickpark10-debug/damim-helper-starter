/**
 * 담임 도우미 - 교육과정 설계 (3.1)
 * 시수 편제, 학사일정·행사, 기초시간표, 연간시간표, 종합 점검.
 *
 * 학교 것(공통 DB): schoolCalendar, schoolHours, schoolEvents, schoolBell, specialRooms, settings.dayPeriods
 *   → 교육과정 담당자(공통 DB 파일 주인 = 이 앱 주인)만 고쳐요. isCourseAdmin_()
 * 우리 반 것(학급 DB): courseHours, classCalendar, classEvents(행사 칸), baseTimetable, annualSlots
 *   → 학교 값 위에 더하거나 빼요. 공통 DB가 없으면 기본값(2022 개정 시간 배당, 2026 공휴일) 위에서 써요.
 */

/* ---------- 과목과 기준 시수 ---------- */

var COURSE_SUBJECTS_ = {
  low: ['국어', '수학', '바른 생활', '슬기로운 생활', '즐거운 생활', '창체'],
  mid: ['국어', '사회', '도덕', '수학', '과학', '체육', '음악', '미술', '영어', '창체'],
  high: ['국어', '사회', '도덕', '수학', '과학', '실과', '체육', '음악', '미술', '영어', '창체']
};
// 창의적 체험활동 영역 (2022 개정: 봉사활동은 영역에서 빠졌어요)
var COURSE_AREAS_ = ['자율·자치활동', '동아리활동', '진로활동'];

/*
 * 학년 기본 시수 (연간). 근거: 2022 개정 교육과정 총론(교육부 고시 제2022-33호) 초등학교 시간 배당 기준(학년군 2년)
 *   1~2학년군: 국어 482, 수학 256, 바른 생활 144, 슬기로운 생활 224, 즐거운 생활 400, 창체 238 (합 1,744)
 *   3~4학년군: 국어 408, 사회/도덕 272, 수학 272, 과학/실과 204, 체육 204, 예술(음악/미술) 272, 영어 136, 창체 204 (합 1,972)
 *   5~6학년군: 국어 408, 사회/도덕 272, 수학 272, 과학/실과 340, 체육 204, 예술(음악/미술) 272, 영어 204, 창체 204 (합 2,176)
 * 학년마다 학년군 시수의 절반을 넣고, 교과(군) 안의 나눔(사회 102·도덕 34, 과학 102·실과 68, 음악 68·미술 68)은
 * 학교에서 많이 쓰는 값이에요. 학교가 바꿀 수 있어요.
 * 편성·운영 기준: 교과(군)별 및 창의적 체험활동의 20% 범위 안에서 늘리거나 줄일 수 있어요.
 * 단, 체육, 예술(음악/미술) 교과는 기준 수업 시수를 줄일 수 없어요. 학년군별 총 수업 시간 수는 최소 시수예요.
 */
var COURSE_BASE_ = {
  low: { '국어': 241, '수학': 128, '바른 생활': 72, '슬기로운 생활': 112, '즐거운 생활': 200, '창체': 119 },
  mid: { '국어': 204, '사회': 102, '도덕': 34, '수학': 136, '과학': 102, '체육': 102, '음악': 68, '미술': 68, '영어': 68, '창체': 102 },
  high: { '국어': 204, '사회': 102, '도덕': 34, '수학': 136, '과학': 102, '실과': 68, '체육': 102, '음악': 68, '미술': 68, '영어': 102, '창체': 102 }
};
// 창체 영역 기본 나눔 (학교가 정해요. 스쿨마스터 예시: 자율 70, 동아리 22, 진로 10)
var COURSE_AREA_BASE_ = { low: [87, 22, 10], mid: [70, 22, 10], high: [70, 22, 10] };
// 20% 점검용 교과(군): 학년 몫(학년군의 절반)
var COURSE_GROUPS_ = {
  low: [['국어', ['국어'], 241], ['수학', ['수학'], 128], ['바른 생활', ['바른 생활'], 72], ['슬기로운 생활', ['슬기로운 생활'], 112],
    ['즐거운 생활', ['즐거운 생활'], 200], ['창의적 체험활동', ['창체'], 119]],
  mid: [['국어', ['국어'], 204], ['사회/도덕', ['사회', '도덕'], 136], ['수학', ['수학'], 136], ['과학/실과', ['과학'], 102],
    ['체육', ['체육'], 102, true], ['예술(음악/미술)', ['음악', '미술'], 136, true], ['영어', ['영어'], 68], ['창의적 체험활동', ['창체'], 102]],
  high: [['국어', ['국어'], 204], ['사회/도덕', ['사회', '도덕'], 136], ['수학', ['수학'], 136], ['과학/실과', ['과학', '실과'], 170],
    ['체육', ['체육'], 102, true], ['예술(음악/미술)', ['음악', '미술'], 136, true], ['영어', ['영어'], 102], ['창의적 체험활동', ['창체'], 102]]
};
var COURSE_TOTAL_ = { low: 872, mid: 986, high: 1088 };
// 요일별 기준 교시 수 (월~토) 참고값. 실제 기본값은 defaultDayPeriods_ 가 학교 기준 시수 ÷ 34 로 셈해요. 학교가 바꿔요.
var COURSE_DAY_PERIODS_ = { low: [6, 5, 5, 5, 5, 0], mid: [6, 6, 5, 6, 6, 0], high: [7, 7, 6, 6, 6, 0] };
var COURSE_BELL_ = [[0, '08:40', '09:00'], [1, '09:00', '09:40'], [2, '09:50', '10:30'], [3, '10:50', '11:30'], [4, '11:40', '12:20'],
  [5, '13:10', '13:50'], [6, '14:00', '14:40'], [7, '14:50', '15:30']];
var COURSE_MIN_DAYS_ = 190; // 초·중등교육법 시행령 제45조: 수업일수 매 학년도 190일 이상

var CAL_KINDS_ = {
  term1Start: '1학기 시작', summerStart: '여름방학 시작', summerEnd: '여름방학 마지막 날', term2Start: '2학기 시작',
  winterStart: '겨울방학 시작', winterEnd: '겨울방학 마지막 날', springStart: '봄방학 시작', springEnd: '봄방학 마지막 날',
  entrance: '입학식', graduation: '졸업식', closing: '종업식',
  schoolHoliday: '재량휴업일', publicHoliday: '공휴일', noClass: '수업 없는 날'
};
var CAL_RANGE_KINDS_ = ['schoolHoliday', 'publicHoliday', 'noClass'];
var EV_KINDS_ = { event: '행사', short: '단축 수업', long: '연장 수업' };
var SLOT_KINDS_ = ['base', 'changed', 'event', 'short', 'added', 'autonomy'];

function courseBand_(grade) {
  var g = Number(grade);
  return g <= 2 ? 'low' : g <= 4 ? 'mid' : 'high';
}
function courseGrade_() {
  var g = Number(classInfo_().grade);
  return g >= 1 && g <= 6 ? g : 3;
}

/** [D 제공] 과목 목록 (grade 없으면 우리 반 학년) */
function courseSubjects_(grade) {
  return COURSE_SUBJECTS_[courseBand_(grade || courseGrade_())].slice();
}

function courseOn_() {
  requireTeacher_();
  if (!enabled_('curriculum')) throw new Error('교육과정 설계 기능이 꺼져 있어요. 설정 → 기능 켜고 끄기에서 켜 주세요.');
}

/* ---------- 날짜 도구 (시간대 영향 없게 UTC 로 계산) ---------- */

function cPad_(n) { return (n < 10 ? '0' : '') + n; }
function cDate_(iso) { return new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))); }
function cIso_(d) { return d.getUTCFullYear() + '-' + cPad_(d.getUTCMonth() + 1) + '-' + cPad_(d.getUTCDate()); }
function cAdd_(iso, n) { var d = cDate_(iso); d.setUTCDate(d.getUTCDate() + n); return cIso_(d); }
function cDow_(iso) { return cDate_(iso).getUTCDay(); }
function cMonday_(iso) { var w = cDow_(iso); return cAdd_(iso, w === 0 ? -6 : 1 - w); }
function cIsIso_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(cDate_(String(s)).getTime()) && cIso_(cDate_(String(s))) === String(s); }
function cDays_(a, b) { return Math.round((cDate_(b) - cDate_(a)) / 86400000); }

function courseYear_() {
  var y = Number(classInfo_().year);
  if (!(y > 2000 && y < 2100)) y = Number(todayStr_().slice(0, 4)) - (Number(todayStr_().slice(5, 7)) < 3 ? 1 : 0);
  return y;
}
function courseRange_() {
  var y = courseYear_();
  var end = cAdd_((y + 1) + '-03-01', -1);
  return { year: y, from: y + '-03-01', to: end };
}

/* ---------- 공통 DB 읽기·쓰기 ---------- */

var COURSE_MEMO_ = {};
function courseForget_() { COURSE_MEMO_ = {}; }

/** 공통 DB 탭 줄 (연결 안 됐거나 탭이 없으면 null) */
function commonRows_(tab) {
  var ss = commonDbOrNull_();
  if (!ss) return null;
  try { return readTable_(ss, tab); } catch (e) { return null; }
}
function commonSettings_() {
  var ss = commonDbOrNull_();
  if (!ss) return {};
  try { return readKeyValues_(ss, 'settings'); } catch (e) { return {}; }
}

/**
 * [D 제공] 이 앱의 주인이 공통 DB 파일의 주인이면 교육과정 담당자예요. (6시간 기억)
 */
function isCourseAdmin_() {
  var p = props_();
  var id = String(p.getProperty('COMMON_DB_ID') || '');
  var owner = String(p.getProperty('OWNER_EMAIL') || '').toLowerCase();
  if (!id || !owner) return false;
  if (COURSE_MEMO_.admin !== undefined) return COURSE_MEMO_.admin;
  var c = CacheService.getScriptCache(), k = 'cadm:' + id.slice(-20) + ':' + owner.slice(0, 60);
  var v = null;
  try { v = c.get(k); } catch (e) {}
  if (v === '1' || v === '0') return (COURSE_MEMO_.admin = v === '1');
  var ok = false;
  try {
    var o = DriveApp.getFileById(id).getOwner();
    ok = !!o && String(o.getEmail() || '').toLowerCase() === owner;
  } catch (e) { ok = false; }
  try { c.put(k, ok ? '1' : '0', 21600); } catch (e) {}
  return (COURSE_MEMO_.admin = ok);
}

var COURSE_COMMON_TABS_ = ['schoolCalendar', 'schoolHours', 'schoolEvents', 'schoolBell', 'specialRooms', 'settings'];
/** 담당자만: 공통 DB를 열고, 새 탭·열이 없으면 더해요(담당자는 파일 주인이라 바로 고칠 수 있어요). */
function commonForWrite_() {
  if (!isCourseAdmin_()) throw new Error('학교 학사일정·시수는 교육과정 담당 선생님만 고칠 수 있어요. 우리 반 것만 바꿀 수 있어요.');
  var ss = commonDbOrNull_();
  if (!ss) throw new Error('학교 공통 자료를 열 수 없어요.');
  if (!COURSE_MEMO_.commonReady) {
    var c = CacheService.getScriptCache(), k = 'ccready:' + ss.getId().slice(-20) + ':' + (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '');
    var done = null;
    try { done = c.get(k); } catch (e) {}
    if (!done) {
      var tabs = {};
      COURSE_COMMON_TABS_.forEach(function (t) { if (SCHEMA.common[t]) tabs[t] = SCHEMA.common[t]; });
      ensureTabs_(ss, tabs);
      try { c.put(k, '1', 21600); } catch (e) {}
    }
    COURSE_MEMO_.commonReady = true;
  }
  return ss;
}

/* ---------- 기본 학사일정 (2026학년도 공휴일은 확인한 목록) ---------- */

/*
 * 2026학년도(2026.3.~2027.2.) 공휴일: 관공서의 공휴일에 관한 규정 기준으로 확인한 날짜예요.
 * 6.3 전국동시지방선거(임시공휴일), 7.17 제헌절(2026년부터 다시 공휴일), 대체공휴일 3.2·5.25·8.17·10.5·2027.2.9
 * 노동절(5.1)은 학교마다 달라서 "공휴일로 둘까요?"로 따로 골라요.
 */
var COURSE_HOLIDAYS_ = {
  2026: [['2026-03-01', '삼일절'], ['2026-03-02', '대체공휴일(삼일절)'], ['2026-05-05', '어린이날'], ['2026-05-24', '부처님오신날'],
    ['2026-05-25', '대체공휴일(부처님오신날)'], ['2026-06-03', '전국동시지방선거'], ['2026-06-06', '현충일'], ['2026-07-17', '제헌절'],
    ['2026-08-15', '광복절'], ['2026-08-17', '대체공휴일(광복절)'], ['2026-09-24', '추석 연휴'], ['2026-09-25', '추석'],
    ['2026-09-26', '추석 연휴'], ['2026-10-03', '개천절'], ['2026-10-05', '대체공휴일(개천절)'], ['2026-10-09', '한글날'],
    ['2026-12-25', '기독탄신일'], ['2027-01-01', '신정'], ['2027-02-06', '설날 연휴'], ['2027-02-07', '설날'], ['2027-02-08', '설날 연휴'],
    ['2027-02-09', '대체공휴일(설날)']]
};
function defaultCalendar_(y) {
  var out = [];
  var hol = COURSE_HOLIDAYS_[y] || [['03-01', '삼일절'], ['05-05', '어린이날'], ['06-06', '현충일'], ['07-17', '제헌절'], ['08-15', '광복절'],
    ['10-03', '개천절'], ['10-09', '한글날'], ['12-25', '기독탄신일'], ['01-01', '신정']].map(function (x) {
    return [(x[0] < '03' ? (y + 1) : y) + '-' + x[0], x[1]];
  });
  hol.forEach(function (x) { out.push({ startDate: x[0], endDate: '', kind: 'publicHoliday', name: x[1] }); });
  var n = y + 1;
  [[y + '-03-03', 'term1Start', '1학기 개학'], [y + '-03-03', 'entrance', '입학식'], [y + '-07-21', 'summerStart', '여름방학'],
    [y + '-08-25', 'summerEnd', '여름방학 끝'], [y + '-08-26', 'term2Start', '2학기 개학'], [y + '-12-24', 'winterStart', '겨울방학'],
    [n + '-02-02', 'winterEnd', '겨울방학 끝'], [n + '-02-23', 'graduation', '졸업식'], [n + '-02-24', 'closing', '종업식'],
    [n + '-02-25', 'springStart', '봄방학'], [cAdd_(n + '-03-01', -1), 'springEnd', '봄방학 끝']].forEach(function (x) {
    out.push({ startDate: x[0], endDate: '', kind: x[1], name: x[2] });
  });
  out.forEach(function (e) { e.id = 'DEF-' + e.startDate + '-' + e.kind; e.grades = ''; });
  return out;
}

/* ---------- 학사일정 합치기 ---------- */

function gradeMatch_(grades, grade) {
  var g = String(grades === undefined || grades === null ? '' : grades).replace(/\s/g, '');
  return g === '' || g === 'all' || g.split(',').indexOf(String(grade)) >= 0;
}

/** 학교(또는 기본) 일정 + 우리 반 더하기·빼기 → [{id, startDate, endDate, kind, name, source, hidden}] */
function courseCalendar_() {
  if (COURSE_MEMO_.cal) return COURSE_MEMO_.cal;
  var y = courseYear_(), grade = courseGrade_();
  var rows = commonRows_('schoolCalendar');
  var school, isDefault = false;
  if (rows && rows.length) {
    school = rows.map(function (r) {
      return { id: String(r.id), startDate: fmtDate_(r.startDate), endDate: fmtDate_(r.endDate), kind: String(r.kind || ''), name: String(r.name || ''), grades: String(r.grades || ''), source: 'school' };
    }).filter(function (e) { return CAL_KINDS_[e.kind] && cIsIso_(e.startDate) && gradeMatch_(e.grades, grade); });
  } else {
    isDefault = true;
    school = defaultCalendar_(y).map(function (e) { e.source = 'default'; return e; });
  }
  var cls = [];
  try { cls = readTable_(classDb_(), 'classCalendar'); } catch (e) { cls = []; }
  var hide = {};
  var adds = [];
  cls.forEach(function (r) {
    if (String(r.action) === 'remove') { if (r.refId) hide[String(r.refId)] = String(r.id); return; }
    var e = { id: String(r.id), startDate: fmtDate_(r.startDate), endDate: fmtDate_(r.endDate), kind: String(r.kind || ''), name: String(r.name || ''), grades: '', source: 'class' };
    if (CAL_KINDS_[e.kind] && cIsIso_(e.startDate)) adds.push(e);
  });
  // 학기 시작·방학 같은 "하나뿐인 날"은 우리 반 것이 학교 것을 대신해요.
  var classPoints = {};
  adds.forEach(function (e) { if (CAL_RANGE_KINDS_.indexOf(e.kind) < 0) classPoints[e.kind] = true; });
  school.forEach(function (e) {
    e.hidden = !!hide[e.id] || (CAL_RANGE_KINDS_.indexOf(e.kind) < 0 && !!classPoints[e.kind]);
    e.hideId = hide[e.id] || '';
  });
  var all = school.concat(adds).sort(function (a, b) { return a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0; });
  COURSE_MEMO_.cal = { entries: all, isDefault: isDefault, hideEvents: hide };
  return COURSE_MEMO_.cal;
}

function parseMap_(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { var o = JSON.parse(String(raw)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; }
}

/** 행사: 학교 행사(우리 학년·반) + 우리 반 행사·일정 → [{id, date, endDate, title, kind, periods, subjectMap, source, hidden}] */
function courseEvents_() {
  if (COURSE_MEMO_.events) return COURSE_MEMO_.events;
  var info = classInfo_(), grade = courseGrade_(), classNo = String(info.classNo || '');
  var hide = courseCalendar_().hideEvents;
  var out = [];
  (commonRows_('schoolEvents') || []).forEach(function (e) {
    if (!gradeMatch_(e.grades, grade)) return;
    var cl = String(e.classes || '').replace(/\s/g, '');
    if (cl && cl.split(',').indexOf(classNo) < 0) return;
    var date = fmtDate_(e.date);
    if (!cIsIso_(date)) return;
    out.push({ id: String(e.id), date: date, endDate: fmtDate_(e.endDate), title: String(e.title || ''), kind: EV_KINDS_[e.kind] ? String(e.kind) : '',
      periods: String(e.periods === undefined ? '' : e.periods), subjectMap: parseMap_(e.subjectMap), grades: String(e.grades || ''), classes: cl,
      source: 'school', hidden: !!hide[String(e.id)], hideId: hide[String(e.id)] || '', showStudents: e.showStudents === '' || isTrue_(e.showStudents) });
  });
  readTable_(classDb_(), 'classEvents').forEach(function (e) {
    if (String(e.type) === 'due') return;
    var date = fmtDate_(e.date);
    if (!cIsIso_(date)) return;
    out.push({ id: String(e.id), date: date, endDate: '', title: String(e.title || ''), kind: EV_KINDS_[e.evKind] ? String(e.evKind) : '',
      periods: String(e.periods === undefined ? '' : e.periods), subjectMap: parseMap_(e.subjectMap), source: 'class', hidden: false, showStudents: isTrue_(e.showStudents) });
  });
  out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  COURSE_MEMO_.events = out;
  return out;
}

/** "4" → [1,2,3,4], "1-4" → [1..4], "3,5" → [3,5], 비움 → null (그날 모든 교시) */
function parsePeriods_(s) {
  s = String(s === undefined || s === null ? '' : s).replace(/\s/g, '').replace(/교시/g, '');
  if (!s) return null;
  var out = [];
  s.split(',').forEach(function (part) {
    var m = part.match(/^(\d{1,2})(?:[-~](\d{1,2}))?$/);
    if (!m) return;
    var a = Number(m[1]), b = m[2] ? Number(m[2]) : null;
    if (b === null && s.indexOf(',') < 0) { for (var i = 1; i <= Math.min(a, 10); i++) out.push(i); return; }
    if (b === null) b = a;
    for (var j = Math.min(a, b); j <= Math.min(Math.max(a, b), 10); j++) out.push(j);
  });
  return out.filter(function (x, i, arr) { return x >= 1 && arr.indexOf(x) === i; }).sort(function (a, b) { return a - b; });
}

/** 요일별 기준 교시 수 [월,화,수,목,금,토] (우리 반 → 학교 → 기본) */
function dayPeriods_(grade) {
  grade = grade || courseGrade_();
  var info = classInfo_();
  var mine = parseArr_(info.dayPeriods);
  if (mine && grade === courseGrade_()) return { list: mine, source: 'class' };
  var sch = parseMap_(commonSettings_().dayPeriods);
  var s = parseArr_(sch[String(grade)]);
  if (s) return { list: s, source: 'school' };
  return { list: defaultDayPeriods_(grade), source: 'default' };
}
/**
 * 기본 요일별 교시: 학교 기준 연간 시수 ÷ 34주 를 월~금에 나눠요. (수요일을 가장 짧게)
 * 3·4학년 986 ÷ 34 = 29 → 월6 화6 수5 목6 금6, 5·6학년 1088 ÷ 34 = 32 → 7·7·6·6·6, 1·2학년 872 ÷ 34 ≈ 26 → 6·5·5·5·5
 */
function defaultDayPeriods_(grade) {
  var total = 0;
  try {
    var m = schoolHoursFor_(grade).map;
    Object.keys(m).forEach(function (k) { if (k.indexOf('창체/') !== 0) total += Number(m[k].hours) || 0; });
  } catch (e) { total = 0; }
  if (!total) total = COURSE_TOTAL_[courseBand_(grade)];
  var w = Math.max(15, Math.min(40, Math.ceil(total / 34 - 0.001)));
  var base = Math.floor(w / 5), extra = w - base * 5, out = [base, base, base, base, base, 0];
  [0, 1, 3, 4, 2].slice(0, extra).forEach(function (i) { out[i]++; });
  return out.map(function (n) { return Math.min(8, n); });
}
function parseArr_(raw) {
  var a = raw;
  if (typeof raw === 'string') { try { a = JSON.parse(raw); } catch (e) { return null; } }
  if (!Array.isArray(a) || a.length < 5) return null;
  var out = [];
  for (var i = 0; i < 6; i++) out.push(Math.max(0, Math.min(8, Math.round(Number(a[i]) || 0))));
  return out;
}

/** 학기 경계와 방학 */
function courseTerms_() {
  if (COURSE_MEMO_.terms) return COURSE_MEMO_.terms;
  var r = courseRange_(), y = r.year;
  var pt = {};
  courseCalendar_().entries.forEach(function (e) {
    if (e.hidden || CAL_RANGE_KINDS_.indexOf(e.kind) >= 0) return;
    pt[e.kind] = e.startDate;
  });
  var t = {
    from: r.from, to: r.to, year: y,
    term1Start: pt.term1Start || y + '-03-02', term2Start: pt.term2Start || y + '-09-01',
    points: pt, vacations: []
  };
  if (pt.summerStart) t.vacations.push([pt.summerStart, pt.summerEnd || cAdd_(t.term2Start, -1), '여름방학']);
  if (pt.winterStart) t.vacations.push([pt.winterStart, pt.winterEnd || r.to, '겨울방학']);
  if (pt.springStart) t.vacations.push([pt.springStart, pt.springEnd || r.to, '봄방학']);
  else if (pt.closing) t.vacations.push([cAdd_(pt.closing, 1), r.to, '학년 끝']);
  COURSE_MEMO_.terms = t;
  return t;
}
function termOf_(iso) { return iso >= courseTerms_().term2Start ? 2 : 1; }

/**
 * 하루하루 계산 (학년도 전체, 한 번 실행에 한 번만)
 * kind: class(수업일) / weekend / holiday(공휴일) / schoolHoliday(재량휴업) / noClass / vacation
 * periods: 그날 수업 교시 수, plan: {교시: {subject, eventId, title}} 행사 칸, short/long 표시
 */
function courseDaysAll_() {
  if (COURSE_MEMO_.days) return COURSE_MEMO_.days;
  var t = courseTerms_();
  var dp = dayPeriods_().list;
  var byDate = {};
  courseCalendar_().entries.forEach(function (e) {
    if (e.hidden) return;
    var end = e.endDate && e.endDate > e.startDate ? e.endDate : e.startDate;
    for (var d = e.startDate, i = 0; d <= end && i < 400; d = cAdd_(d, 1), i++) (byDate[d] = byDate[d] || []).push(e);
  });
  var evByDate = {};
  courseEvents_().forEach(function (e) {
    if (e.hidden) return;
    var end = e.endDate && e.endDate > e.date ? e.endDate : e.date;
    for (var d = e.date, i = 0; d <= end && i < 60; d = cAdd_(d, 1), i++) (evByDate[d] = evByDate[d] || []).push(e);
  });
  var out = [];
  for (var iso = t.from; iso <= t.to; iso = cAdd_(iso, 1)) {
    var dow = cDow_(iso);
    var day = { date: iso, day: dow, term: iso >= t.term2Start ? 2 : 1, kind: 'class', name: '', periods: 0, events: [], marks: [] };
    var names = [];
    var hol = null, sh = null, nc = null;
    (byDate[iso] || []).forEach(function (e) {
      if (e.kind === 'publicHoliday') hol = hol || e;
      else if (e.kind === 'schoolHoliday') sh = sh || e;
      else if (e.kind === 'noClass') nc = nc || e;
      else day.marks.push(e.kind);
      names.push(e.name || CAL_KINDS_[e.kind]);
    });
    var vac = null;
    t.vacations.forEach(function (v) { if (iso >= v[0] && iso <= v[1]) vac = v; });
    if (iso < t.term1Start) vac = vac || [t.from, t.term1Start, '새 학년 준비'];
    if (hol) day.kind = 'holiday';
    else if (dow === 0) day.kind = 'weekend';
    else if (vac) day.kind = 'vacation';
    else if (dow === 6 && !dp[5]) day.kind = 'weekend';
    else if (sh) day.kind = 'schoolHoliday';
    else if (nc) day.kind = 'noClass';
    if (vac && day.kind !== 'vacation' && day.kind !== 'holiday') day.inVacation = true;
    if (vac && day.kind === 'holiday') day.inVacation = true;
    day.name = names.join(', ');
    if (day.kind === 'class') {
      var n = dp[dow - 1] || 0;
      var plan = {}, short = false, long = false;
      (evByDate[iso] || []).forEach(function (e) {
        day.events.push({ id: e.id, title: e.title, kind: e.kind, source: e.source });
        if (e.kind === 'short' || e.kind === 'long') {
          var m = Number(String(e.periods).replace(/[^\d]/g, ''));
          if (m >= 0 && String(e.periods) !== '') { n = Math.min(m, 10); if (e.kind === 'short') short = true; else long = true; }
        } else if (e.kind === 'event') {
          var ps = parsePeriods_(e.periods) || (function () { var a = []; for (var i = 1; i <= n; i++) a.push(i); return a; })();
          var subs = [];
          Object.keys(e.subjectMap).forEach(function (s) { for (var k = 0; k < Math.min(Number(e.subjectMap[s]) || 0, 10); k++) subs.push(s); });
          ps.forEach(function (p, i) { plan[p] = { subject: subs[i] || '창체', eventId: e.id, title: e.title }; });
          if (ps.length && ps[ps.length - 1] > n) n = ps[ps.length - 1];
        }
      });
      day.periods = n; day.plan = plan; day.short = short; day.long = long;
    } else {
      (evByDate[iso] || []).forEach(function (e) { day.events.push({ id: e.id, title: e.title, kind: e.kind, source: e.source }); });
    }
    out.push(day);
  }
  COURSE_MEMO_.days = out;
  return out;
}

/**
 * [D 제공] 학년도 날짜 목록 [{date, day(0=일,1~6=월~토), term, kind, name, periods, events}]
 * kind: class / weekend / holiday / schoolHoliday / noClass / vacation
 */
function schoolDays_(from, to) {
  return courseDaysAll_().filter(function (d) { return (!from || d.date >= from) && (!to || d.date <= to); }).map(function (d) {
    return { date: d.date, day: d.day, term: d.term, kind: d.kind, name: d.name, periods: d.periods, events: d.events.slice(), short: !!d.short, long: !!d.long };
  });
}

/* ---------- 시수 ---------- */

function defaultHours_(grade) {
  var band = courseBand_(grade), b = COURSE_BASE_[band], m = {};
  Object.keys(b).forEach(function (s) { m[s] = { hours: b[s], term1: Math.ceil(b[s] / 2), term2: b[s] - Math.ceil(b[s] / 2), note: '' }; });
  COURSE_AREAS_.forEach(function (a, i) { var hrs = COURSE_AREA_BASE_[band][i]; m['창체/' + a] = { hours: hrs, term1: Math.ceil(hrs / 2), term2: hrs - Math.ceil(hrs / 2), note: '' }; });
  return m;
}
/** 학교 기준 시수 {과목: {hours, term1, term2, note}} (공통 DB에 그 학년 줄이 없으면 기본값) */
function schoolHoursFor_(grade) {
  var rows = (commonRows_('schoolHours') || []).filter(function (r) { return Number(r.grade) === Number(grade); });
  var m = defaultHours_(grade);
  if (!rows.length) return { map: m, source: 'default' };
  rows.forEach(function (r) {
    var h = Number(r.hours) || 0;
    var t1 = r.term1 === '' || r.term1 === undefined ? Math.ceil(h / 2) : Number(r.term1) || 0;
    var t2 = r.term2 === '' || r.term2 === undefined ? h - t1 : Number(r.term2) || 0;
    m[String(r.subject)] = { hours: h, term1: t1, term2: t2, note: String(r.note || '') };
  });
  return { map: m, source: 'school' };
}

var COURSE_IN_TABLE_ = false;

/** 학교자율시간으로 옮긴 시간 {과목: {1: 1학기, 2: 2학기}} (F 의 autonomySourcesByTerm_) */
function courseAutonomyCuts_() {
  var out = {};
  if (COURSE_IN_TABLE_) return out;
  COURSE_IN_TABLE_ = true;
  try {
    if (typeof autonomySourcesByTerm_ === 'function') {
      (autonomySourcesByTerm_() || []).forEach(function (x) {
        var s = String(x.subject || ''), t = Number(x.term) === 1 ? 1 : 2, n = Number(x.hours) || 0;
        if (!s || !n) return;
        out[s] = out[s] || { 1: 0, 2: 0 };
        out[s][t] += n;
      });
    } else if (typeof autonomySourcesSum_ === 'function') {
      var m = autonomySourcesSum_() || {};
      Object.keys(m).forEach(function (s) { var n = Number(m[s]) || 0; if (n) out[s] = { 1: 0, 2: n }; });
    }
  } catch (e) { out = {}; } finally { COURSE_IN_TABLE_ = false; }
  return out;
}

/**
 * 학교자율시간으로 옮긴 만큼 학기별로 더 뺄 시간 {1, 2}.
 * 우리 반에서 이미 학교 기준보다 줄여 두었으면(예: 예전 "학교 기준에서 빼서 넣기") 그만큼은 다시 빼지 않아요.
 */
function autonomyCutFor_(school, mine, red) {
  var r1 = Number(red[1]) || 0, r2 = Number(red[2]) || 0;
  if (!r1 && !r2) return { 1: 0, 2: 0 };
  if (!mine) return { 1: r1, 2: r2 };
  var a1 = Math.max(0, (Number(school.term1) || 0) - mine.term1), a2 = Math.max(0, (Number(school.term2) || 0) - mine.term2);
  var c1 = Math.max(0, r1 - a1), c2 = Math.max(0, r2 - a2);
  var total = Math.max(0, r1 + r2 - Math.max(0, (Number(school.hours) || 0) - mine.planned));
  var extra = c1 + c2 - total;
  if (extra > 0) { var k = Math.min(extra, c1); c1 -= k; c2 -= Math.min(extra - k, c2); }
  return { 1: c1, 2: c2 };
}

/**
 * [D 제공] 시수 표 [{subject, base, planned, term1, term2, source:'school'|'class'|'autonomy', national, taken}]
 * base = 학교 기준, planned = 우리 반 편성(바꾸지 않았으면 학교 기준). 학교자율시간 과목은 F 의 autonomyHoursRows_ 를 합쳐요.
 */
function courseHoursTable_() {
  var grade = courseGrade_();
  var sch = schoolHoursFor_(grade).map;
  var mine = {};
  readTable_(classDb_(), 'courseHours').forEach(function (r) { mine[String(r.subject)] = r; });
  var nat = COURSE_BASE_[courseBand_(grade)];
  var red = courseAutonomyCuts_();
  var rows = courseSubjects_(grade).map(function (s) {
    var b = sch[s] || { hours: 0, term1: 0, term2: 0 };
    var c = mine[s];
    var r = red[s] || { 1: 0, 2: 0 };
    var row = { subject: s, base: b.hours, planned: b.hours, term1: b.term1, term2: b.term2, source: 'school', national: nat[s] || 0,
      taken: r[1] + r[2], takenTerm: { 1: r[1], 2: r[2] }, autoCut: 0, note: '' };
    if (c) { row.planned = Number(c.planned) || 0; row.term1 = Number(c.term1) || 0; row.term2 = Number(c.term2) || 0; row.source = 'class'; row.note = String(c.note || ''); }
    row.before = { planned: row.planned, term1: row.term1, term2: row.term2 };
    var cut = autonomyCutFor_(b, c ? row.before : null, r);
    if (cut[1] || cut[2]) {
      row.term1 = Math.max(0, row.term1 - cut[1]); row.term2 = Math.max(0, row.term2 - cut[2]);
      row.planned = row.term1 + row.term2;
      row.autoCut = cut[1] + cut[2];
    }
    // 우리 반에서 따로 바꾸지 않았을 때의 값 (학교 기준 - 학교자율시간)
    var d = autonomyCutFor_(b, null, r);
    row.def = { planned: Math.max(0, b.term1 - d[1]) + Math.max(0, b.term2 - d[2]), term1: Math.max(0, b.term1 - d[1]), term2: Math.max(0, b.term2 - d[2]) };
    return row;
  });
  if (!COURSE_IN_TABLE_ && typeof autonomyHoursRows_ === 'function') {
    COURSE_IN_TABLE_ = true;
    try {
      (autonomyHoursRows_() || []).forEach(function (a) {
        if (!a || !a.subject) return;
        var p = Number(a.planned !== undefined ? a.planned : a.base) || 0;
        var t1 = a.term1 !== undefined && a.term1 !== '' ? Number(a.term1) || 0 : Math.ceil(p / 2);
        rows.push({ subject: String(a.subject), base: Number(a.base) || 0, planned: p, term1: t1, term2: a.term2 !== undefined && a.term2 !== '' ? Number(a.term2) || 0 : p - t1,
          source: 'autonomy', national: 0, taken: 0, autonomyId: String(a.autonomyId || ''), note: '' });
      });
    } catch (e) {} finally { COURSE_IN_TABLE_ = false; }
  }
  return rows;
}
/** 창체 영역별 시수 [{area, base, planned, term1, term2, source}] */
function courseAreaRows_() {
  var sch = schoolHoursFor_(courseGrade_()).map;
  var mine = {};
  readTable_(classDb_(), 'courseHours').forEach(function (r) { mine[String(r.subject)] = r; });
  return COURSE_AREAS_.map(function (a) {
    var k = '창체/' + a, b = sch[k] || { hours: 0, term1: 0, term2: 0 }, c = mine[k];
    var row = { area: a, subject: k, base: b.hours, planned: b.hours, term1: b.term1, term2: b.term2, source: 'school' };
    if (c) { row.planned = Number(c.planned) || 0; row.term1 = Number(c.term1) || 0; row.term2 = Number(c.term2) || 0; row.source = 'class'; }
    return row;
  });
}

/* ---------- 기초시간표·연간시간표 ---------- */

/** {1: {'요일-교시': {subject, place}}, 2: {...}} */
function baseTimetable_() {
  if (COURSE_MEMO_.base) return COURSE_MEMO_.base;
  var m = { 1: {}, 2: {} };
  readTable_(classDb_(), 'baseTimetable').forEach(function (r) {
    var t = Number(r.term) === 2 ? 2 : 1;
    if (!r.subject) return;
    m[t][Number(r.day) + '-' + Number(r.period)] = { subject: String(r.subject), place: String(r.place || ''), id: String(r.id) };
  });
  COURSE_MEMO_.base = m;
  return m;
}

function slotRow_(r) {
  return { id: String(r.id), date: fmtDate_(r.date), period: Number(r.period), subject: String(r.subject || ''), kind: String(r.kind || 'base'),
    eventId: String(r.eventId || ''), memo: String(r.memo || ''), autonomyId: String(r.autonomyId || '') };
}
function slotSort_(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.period - b.period; }

/** [D 제공] 연간시간표 [{id, date, period, subject, kind, eventId, memo, autonomyId}] 날짜·교시 순 */
function annualSlots_(from, to) {
  var all = COURSE_MEMO_.slots || (COURSE_MEMO_.slots = readTable_(classDb_(), 'annualSlots').map(slotRow_).sort(slotSort_));
  return all.filter(function (s) { return (!from || s.date >= from) && (!to || s.date <= to); }).map(function (s) { return Object.assign({}, s); });
}

/** [D 제공] 연간시간표에 실제로 들어간 시수 {과목: {term1, term2, total}} */
function hoursUsed_() {
  var t2 = courseTerms_().term2Start, out = {};
  annualSlots_().forEach(function (s) {
    if (!s.subject) return;
    var o = out[s.subject] = out[s.subject] || { term1: 0, term2: 0, total: 0 };
    if (s.date >= t2) o.term2++; else o.term1++;
    o.total++;
  });
  return out;
}

/** 이 날짜·교시의 기초시간표 과목 (행사 칸이면 행사 과목) */
function baseSubjectAt_(iso, period) {
  var b = baseTimetable_()[termOf_(iso)][cDow_(iso) + '-' + period];
  return b ? b.subject : '';
}

/** 하루의 기초 칸들 (기초시간표 + 행사·단축·연장 적용) */
function daySlots_(day) {
  var base = baseTimetable_()[day.term];
  var out = [];
  var maxBase = 0;
  Object.keys(base).forEach(function (k) { var p = k.split('-'); if (Number(p[0]) === day.day) maxBase = Math.max(maxBase, Number(p[1])); });
  for (var p = 1; p <= day.periods; p++) {
    var ev = day.plan && day.plan[p];
    var b = base[day.day + '-' + p];
    if (ev) out.push({ date: day.date, period: p, subject: ev.subject, kind: 'event', eventId: ev.eventId, memo: '', autonomyId: '' });
    else if (b) out.push({ date: day.date, period: p, subject: b.subject, kind: day.short ? 'short' : 'base', eventId: '', memo: '', autonomyId: '' });
    else if (p > maxBase && maxBase > 0) out.push({ date: day.date, period: p, subject: '국어', kind: 'added', eventId: '', memo: '연장 수업', autonomyId: '' });
  }
  return out;
}

/**
 * [D 제공] 연간시간표 칸 덮어쓰기 [{date, period, subject, kind?, autonomyId?, memo?}]
 * 같은 날짜·교시 줄이 있으면 고치고, 없으면 더해요. subject 를 '' 로 주면 그 칸을 지워요.
 * kind 를 안 주면 기초시간표와 같으면 base, 다르면 changed.
 */
function setSlots_(list) {
  list = (list || []).filter(function (x) { return x && cIsIso_(x.date) && Number(x.period) >= 1 && Number(x.period) <= 10; });
  if (!list.length) return [];
  var ss = classDb_();
  return withLock_(function () {
    forget_(ss, 'annualSlots');
    touched_('annualSlots');
    var sh = sheet_(ss, 'annualSlots');
    var values = sh.getDataRange().getValues();
    var header = values[0];
    needCols_('annualSlots', header, ['date', 'period', 'subject', 'kind', 'memo', 'autonomyId', 'eventId']);
    var col = {};
    header.forEach(function (k, j) { col[k] = j; });
    var at = {};
    for (var i = 1; i < values.length; i++) {
      var d = fmtDate_(values[i][col.date]);
      if (d) at[d + '|' + Number(values[i][col.period])] = i;
    }
    var touched = {}, adds = [], dels = {}, result = [];
    list.forEach(function (x) {
      var key = x.date + '|' + Number(x.period);
      var subject = String(x.subject === undefined ? '' : x.subject).trim().slice(0, 30);
      var kind = SLOT_KINDS_.indexOf(String(x.kind || '')) >= 0 ? String(x.kind) : (subject === baseSubjectAt_(x.date, Number(x.period)) ? 'base' : 'changed');
      var i = at[key];
      if (!subject) { if (i !== undefined) dels[key] = true; return; }
      if (i !== undefined) {
        var row = values[i];
        row[col.subject] = subject; row[col.kind] = kind;
        if (x.memo !== undefined) row[col.memo] = String(x.memo || '').slice(0, 100);
        if (x.autonomyId !== undefined) row[col.autonomyId] = String(x.autonomyId || '');
        if (x.eventId !== undefined) row[col.eventId] = String(x.eventId || '');
        else if (kind !== 'event') row[col.eventId] = '';
        touched[i] = true;
        result.push(slotRow_(rowObj_(header, row)));
      } else {
        var o = { date: x.date, period: Number(x.period), subject: subject, kind: kind, eventId: String(x.eventId || ''), memo: String(x.memo || '').slice(0, 100), autonomyId: String(x.autonomyId || '') };
        adds.push(o);
        at[key] = -1;
        result.push(o);
      }
    });
    var idx = Object.keys(touched).map(Number).sort(function (a, b) { return a - b; });
    if (idx.length) {
      var lo = idx[0], hi = idx[idx.length - 1];
      var block = values.slice(lo, hi + 1).map(function (r) { return r.map(cell_); });
      sh.getRange(lo + 1, 1, block.length, header.length).setValues(block);
    }
    forget_(ss, 'annualSlots');
    if (adds.length) appendRecords_(ss, 'annualSlots', adds);
    if (Object.keys(dels).length) deleteRecords_(ss, 'annualSlots', function (r) { return !!dels[fmtDate_(r.date) + '|' + Number(r.period)]; });
    delete COURSE_MEMO_.slots;
    return result;
  });
}
function rowObj_(header, row) { var o = {}; header.forEach(function (k, j) { o[k] = row[j]; }); return o; }

/* ======================================================================
 * 화면에서 부르는 함수 (교사용)
 * ==================================================================== */

/** 화면 공통 머리 정보 */
function courseHead_() {
  var info = classInfo_();
  return { grade: courseGrade_(), classNo: Number(info.classNo) || 0, year: courseYear_(), admin: isCourseAdmin_(), commonConnected: !!commonDbOrNull_(),
    subjects: courseSubjects_(), areas: COURSE_AREAS_.slice(), today: todayStr_() };
}

/* ---------- 시수 편제 ---------- */

function coursePlanData_() {
  var head = courseHead_();
  var rows = courseHoursTable_();
  var used = hoursUsed_();
  rows.forEach(function (r) { var u = used[r.subject] || { term1: 0, term2: 0, total: 0 }; r.used = u; });
  var band = courseBand_(head.grade);
  var bySub = {};
  rows.forEach(function (r) { bySub[r.subject] = r; });
  var groups = COURSE_GROUPS_[band].map(function (g) {
    var planned = 0, school = 0;
    g[1].forEach(function (s) { if (bySub[s]) { planned += bySub[s].planned; school += bySub[s].base; } });
    var nat = g[2], pct = nat ? Math.round((planned - nat) / nat * 1000) / 10 : 0;
    var problem = '';
    if (g[3] && planned < nat) problem = '체육·예술은 기준보다 줄일 수 없어요';
    else if (planned < Math.ceil(nat * 0.8) || planned > Math.floor(nat * 1.2)) problem = '20% 범위를 넘었어요 (' + Math.ceil(nat * 0.8) + '~' + Math.floor(nat * 1.2) + '시간)';
    return { name: g[0], subjects: g[1], national: nat, school: school, planned: planned, pct: pct, noCut: !!g[3], problem: problem };
  });
  var total = 0, totalSchool = 0;
  rows.forEach(function (r) { total += r.planned; totalSchool += r.base; });
  var areas = courseAreaRows_();
  var schoolSrc = schoolHoursFor_(head.grade).source;
  var auto = typeof autonomySourcesSum_ === 'function';
  return Object.assign(head, { rows: rows, groups: groups, total: total, totalSchool: totalSchool, nationalTotal: COURSE_TOTAL_[band], areas: areas,
    schoolSource: schoolSrc, autonomyReady: auto, rule: '교과(군)와 창의적 체험활동은 기준 시수의 20% 안에서 늘리거나 줄일 수 있어요. 체육과 예술(음악/미술)은 줄일 수 없어요. 학년군 2년을 합쳐 보는 것이 원칙이라, 여기서는 한 학년 몫(절반)으로 살펴봐요.' });
}
function getCoursePlan() {
  courseOn_();
  return coursePlanData_();
}

function cleanHourRow_(r, allowed) {
  var s = String(r.subject || '');
  if (allowed.indexOf(s) < 0) throw new Error('알 수 없는 과목이에요: ' + s);
  var num = function (v, label) {
    var n = Number(v);
    if (v === '' || v === null || v === undefined || isNaN(n) || n < 0 || n > 999 || Math.round(n) !== n) throw new Error(s + ' ' + label + ' 칸에 0~999 사이 숫자를 넣어 주세요.');
    return n;
  };
  var p = num(r.planned !== undefined ? r.planned : r.hours, '시수');
  var t1 = r.term1 === '' || r.term1 === undefined ? Math.ceil(p / 2) : num(r.term1, '1학기');
  var t2 = r.term2 === '' || r.term2 === undefined ? p - t1 : num(r.term2, '2학기');
  if (t1 + t2 !== p) throw new Error(s + ': 1학기(' + t1 + ') + 2학기(' + t2 + ')가 연간 시수(' + p + ')와 같아야 해요.');
  return { subject: s, planned: p, term1: t1, term2: t2, note: String(r.note || '').slice(0, 100) };
}

/** 우리 반 시수 저장. 학교 기준과 같은 줄은 "학교 기준"으로 돌아가요. */
function saveCourseHours(rows) {
  courseOn_();
  var grade = courseGrade_();
  var sch = schoolHoursFor_(grade).map;
  var allowed = courseSubjects_(grade).concat(COURSE_AREAS_.map(function (a) { return '창체/' + a; }));
  var clean = (rows || []).map(function (r) { return cleanHourRow_(r, allowed); });
  var red = courseAutonomyCuts_();
  var ss = classDb_();
  withLock_(function () {
    var keep = {};
    clean.forEach(function (r) { keep[r.subject] = r; });
    var adds = [];
    Object.keys(keep).forEach(function (s) {
      var r = keep[s], b = sch[s] || { hours: -1 };
      if (r.planned === b.hours && r.term1 === b.term1 && r.term2 === b.term2 && !r.note) return;
      // 학교 기준에서 학교자율시간만큼 뺀 값과 같으면 따로 저장하지 않아요 (저절로 빼 줘요).
      var d = red[s] ? autonomyCutFor_(b, null, red[s]) : null;
      if (d && b.hours >= 0 && r.term1 === Math.max(0, b.term1 - d[1]) && r.term2 === Math.max(0, b.term2 - d[2]) && !r.note) return;
      adds.push({ subject: s, base: b.hours < 0 ? '' : b.hours, planned: r.planned, term1: r.term1, term2: r.term2, note: r.note });
    });
    deleteRecords_(ss, 'courseHours', function (r) { return !!keep[String(r.subject)]; });
    if (adds.length) appendRecords_(ss, 'courseHours', adds);
  });
  return coursePlanData_();
}

/** 우리 반에서 바꾼 시수를 모두 지우고 학교 기준으로 */
function resetCourseHours() {
  courseOn_();
  deleteRecords_(classDb_(), 'courseHours', function () { return true; });
  return coursePlanData_();
}

/** 담당자: 학년별 학교 기준 시수 읽기 */
function getSchoolHours(grade) {
  courseOn_();
  grade = Number(grade);
  if (!(grade >= 1 && grade <= 6)) throw new Error('학년을 골라 주세요.');
  var sch = schoolHoursFor_(grade);
  var band = courseBand_(grade);
  var subs = courseSubjects_(grade).concat(COURSE_AREAS_.map(function (a) { return '창체/' + a; }));
  return { grade: grade, source: sch.source, rows: subs.map(function (s) { var m = sch.map[s] || { hours: 0, term1: 0, term2: 0, note: '' }; return { subject: s, hours: m.hours, term1: m.term1, term2: m.term2, note: m.note, national: COURSE_BASE_[band][s] || 0 }; }),
    nationalTotal: COURSE_TOTAL_[band], admin: isCourseAdmin_() };
}

/** 담당자: 학년별 학교 기준 시수 저장 (공통 DB) */
function saveSchoolHours(grade, rows) {
  courseOn_();
  grade = Number(grade);
  if (!(grade >= 1 && grade <= 6)) throw new Error('학년을 골라 주세요.');
  var ss = commonForWrite_();
  var allowed = courseSubjects_(grade).concat(COURSE_AREAS_.map(function (a) { return '창체/' + a; }));
  var clean = (rows || []).map(function (r) { return cleanHourRow_({ subject: r.subject, planned: r.hours, term1: r.term1, term2: r.term2, note: r.note }, allowed); });
  if (!clean.length) throw new Error('시수를 넣어 주세요.');
  withLock_(function () {
    deleteRecords_(ss, 'schoolHours', function (r) { return Number(r.grade) === grade; });
    appendRecords_(ss, 'schoolHours', clean.map(function (r) { return { grade: grade, subject: r.subject, hours: r.planned, term1: r.term1, term2: r.term2, note: r.note }; }));
  });
  courseForget_();
  return getSchoolHours(grade);
}

/* ---------- 학사일정·행사 ---------- */

function scheduleData_() {
  courseForget_();
  var head = courseHead_();
  var cal = courseCalendar_();
  var t = courseTerms_();
  var days = courseDaysAll_();
  var dp = dayPeriods_();
  var stat = { term1: 0, term2: 0, total: 0, byDay: { 1: [0, 0, 0, 0, 0, 0], 2: [0, 0, 0, 0, 0, 0] }, hours: { 1: 0, 2: 0 }, weeks: { 1: 0, 2: 0 } };
  var weeks = { 1: {}, 2: {} };
  var compact = days.map(function (d) {
    if (d.kind === 'class') {
      stat['term' + d.term]++; stat.total++;
      stat.byDay[d.term][d.day - 1]++;
      stat.hours[d.term] += d.periods;
      weeks[d.term][cMonday_(d.date)] = true;
    }
    return { date: d.date, kind: d.kind, name: d.name, term: d.term, periods: d.periods, marks: d.marks, inVacation: !!d.inVacation,
      events: d.events, short: !!d.short, long: !!d.long };
  });
  stat.weeks[1] = Object.keys(weeks[1]).length; stat.weeks[2] = Object.keys(weeks[2]).length;
  var planned = { 1: 0, 2: 0 };
  courseHoursTable_().forEach(function (r) { planned[1] += r.term1; planned[2] += r.term2; });
  var events = courseEvents_().map(function (e) {
    return { id: e.id, date: e.date, endDate: e.endDate, title: e.title, kind: e.kind, periods: e.periods, subjectMap: e.subjectMap, source: e.source,
      hidden: e.hidden, showStudents: e.showStudents, grades: e.grades || '', classes: e.classes || '' };
  });
  return Object.assign(head, {
    from: t.from, to: t.to, term1Start: t.term1Start, term2Start: t.term2Start, points: t.points,
    entries: cal.entries.map(function (e) { return { id: e.id, startDate: e.startDate, endDate: e.endDate, kind: e.kind, name: e.name, grades: e.grades || '', source: e.source, hidden: !!e.hidden }; }),
    isDefault: cal.isDefault, days: compact, stat: stat, planned: planned, minDays: COURSE_MIN_DAYS_, events: events,
    dayPeriods: dp.list, dayPeriodsSource: dp.source, kinds: CAL_KINDS_, laborDay: cal.entries.some(function (e) { return !e.hidden && e.kind === 'publicHoliday' && e.startDate === courseYear_() + '-05-01'; })
  });
}
function getCourseSchedule() {
  courseOn_();
  return scheduleData_();
}

function cleanEntry_(x) {
  var kind = String(x.kind || '');
  if (!CAL_KINDS_[kind]) throw new Error('일정 종류를 골라 주세요.');
  if (!cIsIso_(x.startDate)) throw new Error('날짜를 골라 주세요.');
  var end = x.endDate && CAL_RANGE_KINDS_.indexOf(kind) >= 0 ? String(x.endDate) : '';
  if (end && !cIsIso_(end)) throw new Error('끝나는 날을 확인해 주세요.');
  if (end && end < x.startDate) throw new Error('끝나는 날이 시작일보다 빨라요.');
  if (end === x.startDate) end = '';
  if (end && cDays_(x.startDate, end) > 120) throw new Error('기간이 너무 길어요. 방학은 "방학 시작"과 "방학 마지막 날"로 정해 주세요.');
  var r = courseRange_();
  if (x.startDate < r.from || x.startDate > r.to) throw new Error(r.year + '학년도(' + r.from + '~' + r.to + ') 안의 날짜를 골라 주세요.');
  var grades = String(x.grades || '').replace(/[^\d,]/g, '');
  return { startDate: x.startDate, endDate: end, kind: kind, name: String(x.name || '').trim().slice(0, 40) || CAL_KINDS_[kind], grades: grades };
}

/** 기본 일정이 화면에 보이는 동안 담당자가 처음 고치면, 기본 일정을 먼저 학교 일정으로 저장해요. */
function materializeDefaults_(ss) {
  if (readTable_(ss, 'schoolCalendar').length) return 0;
  var list = defaultCalendar_(courseYear_());
  appendRecords_(ss, 'schoolCalendar', list.map(function (e) { return { id: e.id, startDate: e.startDate, endDate: '', kind: e.kind, name: e.name, grades: '' }; }));
  return list.length;
}

/** 학사일정 저장. scope: 'school'(담당자) | 'class'(우리 반). 하나뿐인 날(학기 시작 등)은 같은 종류를 바꿔요. */
function saveCalendarEntry(scope, x) {
  courseOn_();
  var e = cleanEntry_(x || {});
  var single = CAL_RANGE_KINDS_.indexOf(e.kind) < 0;
  if (scope === 'school') {
    var ss = commonForWrite_();
    withLock_(function () {
      materializeDefaults_(ss);
      if (x.id) {
        var found = readTable_(ss, 'schoolCalendar').filter(function (r) { return String(r.id) === String(x.id); })[0];
        if (!found) throw new Error('고칠 일정을 찾지 못했어요.');
        updateRecord_(ss, 'schoolCalendar', x.id, e);
      } else if (single) {
        upsert_(ss, 'schoolCalendar', function (r) { return String(r.kind) === e.kind && String(r.grades || '') === e.grades; }, function () { return e; });
      } else {
        upsert_(ss, 'schoolCalendar', function (r) { return String(r.kind) === e.kind && fmtDate_(r.startDate) === e.startDate && String(r.grades || '') === e.grades; }, function () { return e; });
      }
    });
  } else {
    var cs = classDb_();
    var row = { startDate: e.startDate, endDate: e.endDate, kind: e.kind, name: e.name, action: 'add', refId: '' };
    withLock_(function () {
      if (x.id) {
        var f = readTable_(cs, 'classCalendar').filter(function (r) { return String(r.id) === String(x.id) && String(r.action) === 'add'; })[0];
        if (!f) throw new Error('우리 반에서 넣은 일정만 고칠 수 있어요.');
        updateRecord_(cs, 'classCalendar', x.id, row);
      } else if (single) {
        upsert_(cs, 'classCalendar', function (r) { return String(r.action) === 'add' && String(r.kind) === e.kind; }, function () { return row; });
      } else {
        upsert_(cs, 'classCalendar', function (r) { return String(r.action) === 'add' && String(r.kind) === e.kind && fmtDate_(r.startDate) === e.startDate; }, function () { return row; });
      }
    });
  }
  return scheduleData_();
}

/** 학사일정 지우기 (학교 것은 담당자만, 우리 반 것은 담임) */
function deleteCalendarEntry(scope, id) {
  courseOn_();
  if (scope === 'school') {
    var ss = commonForWrite_();
    withLock_(function () {
      materializeDefaults_(ss);
      if (!deleteRecords_(ss, 'schoolCalendar', function (r) { return String(r.id) === String(id); }).length) throw new Error('지울 일정을 찾지 못했어요.');
    });
  } else {
    if (!deleteRecords_(classDb_(), 'classCalendar', function (r) { return String(r.id) === String(id) && String(r.action) === 'add'; }).length) throw new Error('지울 일정을 찾지 못했어요.');
  }
  return scheduleData_();
}

/** 우리 반에서 학교 일정·행사를 빼기(hide=true) 또는 되살리기 */
function hideSchoolItem(refId, hide, what) {
  courseOn_();
  refId = String(refId || '');
  if (!refId) throw new Error('고를 일정이 없어요.');
  var isEvent = what === 'event';
  var found = isEvent ? courseEvents_().filter(function (e) { return e.id === refId && e.source === 'school'; })[0]
    : courseCalendar_().entries.filter(function (e) { return e.id === refId && e.source !== 'class'; })[0];
  if (!found) throw new Error('학교 일정을 찾지 못했어요.');
  var cs = classDb_();
  if (hide) {
    upsert_(cs, 'classCalendar', function (r) { return String(r.action) === 'remove' && String(r.refId) === refId; }, function (old) {
      return old ? null : { startDate: isEvent ? found.date : found.startDate, endDate: '', kind: isEvent ? 'hideEvent' : found.kind, name: isEvent ? found.title : found.name, action: 'remove', refId: refId };
    });
  } else {
    deleteRecords_(cs, 'classCalendar', function (r) { return String(r.action) === 'remove' && String(r.refId) === refId; });
  }
  return scheduleData_();
}

/** 담당자: 기본 학사일정(공휴일 + 보통 학사일정)을 학교 일정으로 넣어요. replace 면 지금 학교 일정을 지우고 넣어요. */
function seedSchoolCalendar(replace, laborDay) {
  courseOn_();
  var ss = commonForWrite_();
  withLock_(function () {
    if (replace) deleteRecords_(ss, 'schoolCalendar', function () { return true; });
    var have = {};
    readTable_(ss, 'schoolCalendar').forEach(function (r) { have[fmtDate_(r.startDate) + '|' + r.kind] = true; });
    var list = defaultCalendar_(courseYear_()).filter(function (e) { return !have[e.startDate + '|' + e.kind]; });
    if (laborDay) list.push({ id: 'DEF-' + courseYear_() + '-05-01-labor', startDate: courseYear_() + '-05-01', kind: 'publicHoliday', name: '노동절' });
    if (list.length) appendRecords_(ss, 'schoolCalendar', list.map(function (e) { return { id: e.id, startDate: e.startDate, endDate: '', kind: e.kind, name: e.name, grades: '' }; }));
  });
  return scheduleData_();
}

/** 노동절(5.1)을 공휴일로 둘지 (담당자는 학교, 아니면 우리 반) */
function setLaborDay(on) {
  courseOn_();
  var date = courseYear_() + '-05-01';
  if (isCourseAdmin_()) {
    var ss = commonForWrite_();
    withLock_(function () {
      materializeDefaults_(ss);
      if (on) upsert_(ss, 'schoolCalendar', function (r) { return String(r.kind) === 'publicHoliday' && fmtDate_(r.startDate) === date; }, function (old) { return old ? null : { startDate: date, endDate: '', kind: 'publicHoliday', name: '노동절', grades: '' }; });
      else deleteRecords_(ss, 'schoolCalendar', function (r) { return String(r.kind) === 'publicHoliday' && fmtDate_(r.startDate) === date; });
    });
  } else {
    var cs = classDb_();
    var school = courseCalendar_().entries.filter(function (e) { return e.source !== 'class' && e.kind === 'publicHoliday' && e.startDate === date; })[0];
    withLock_(function () {
      if (on) {
        if (school) deleteRecords_(cs, 'classCalendar', function (r) { return String(r.action) === 'remove' && String(r.refId) === school.id; });
        else upsert_(cs, 'classCalendar', function (r) { return String(r.action) === 'add' && String(r.kind) === 'publicHoliday' && fmtDate_(r.startDate) === date; }, function (old) { return old ? null : { startDate: date, endDate: '', kind: 'publicHoliday', name: '노동절', action: 'add', refId: '' }; });
      } else {
        deleteRecords_(cs, 'classCalendar', function (r) { return String(r.action) === 'add' && String(r.kind) === 'publicHoliday' && fmtDate_(r.startDate) === date; });
        if (school) upsert_(cs, 'classCalendar', function (r) { return String(r.action) === 'remove' && String(r.refId) === school.id; }, function (old) { return old ? null : { startDate: date, endDate: '', kind: 'publicHoliday', name: '노동절', action: 'remove', refId: school.id }; });
      }
    });
  }
  return scheduleData_();
}

function cleanEvent_(x) {
  var title = String(x.title || '').trim().slice(0, 60);
  if (!title) throw new Error('행사 이름을 써 주세요.');
  if (!cIsIso_(x.date)) throw new Error('날짜를 골라 주세요.');
  var r = courseRange_();
  if (x.date < r.from || x.date > r.to) throw new Error(r.year + '학년도 안의 날짜를 골라 주세요.');
  var end = x.endDate && cIsIso_(x.endDate) && x.endDate > x.date ? String(x.endDate) : '';
  if (end && cDays_(x.date, end) > 30) throw new Error('행사 기간이 너무 길어요.');
  var kind = EV_KINDS_[x.kind] ? String(x.kind) : '';
  var periods = String(x.periods === undefined || x.periods === null ? '' : x.periods).replace(/\s/g, '').replace(/교시/g, '').slice(0, 20);
  if (periods && !/^\d{1,2}([-~]\d{1,2})?(,\d{1,2}([-~]\d{1,2})?)*$/.test(periods)) throw new Error('교시는 "4" 나 "1-4", "3,5" 처럼 써 주세요.');
  if ((kind === 'short' || kind === 'long') && !/^\d{1,2}$/.test(periods)) throw new Error('단축·연장 수업은 그날 몇 교시까지 하는지 숫자로 써 주세요.');
  var map = {};
  var src = parseMap_(x.subjectMap);
  Object.keys(src).slice(0, 12).forEach(function (s) {
    var k = String(s).trim().slice(0, 30), n = Math.round(Number(src[s]));
    if (k && n > 0 && n <= 10) map[k] = (map[k] || 0) + n;
  });
  if (kind !== 'event') map = {};
  return { title: title, date: x.date, endDate: end, kind: kind, periods: kind ? periods : '', subjectMap: Object.keys(map).length ? JSON.stringify(map) : '', showStudents: x.showStudents !== false };
}

/** 행사 저장. scope 'school' = 공통 DB(담당자), 'class' = 우리 반 일정(학급 달력에도 보여요) */
function saveCourseEvent(scope, x) {
  courseOn_();
  x = x || {};
  var e = cleanEvent_(x);
  if (scope === 'school') {
    var ss = commonForWrite_();
    var grades = String(x.grades || '').replace(/[^\d,]/g, '');
    var classes = String(x.classes || '').replace(/[^\d,]/g, '');
    var row = { date: e.date, endDate: e.endDate, title: e.title, grades: grades || 'all', showStudents: e.showStudents, periods: e.periods, subjectMap: e.subjectMap, kind: e.kind, classes: classes };
    if (x.id) {
      if (!readTable_(ss, 'schoolEvents').some(function (r) { return String(r.id) === String(x.id); })) throw new Error('고칠 행사를 찾지 못했어요.');
      updateRecord_(ss, 'schoolEvents', x.id, row);
    } else upsert_(ss, 'schoolEvents', function (r) { return fmtDate_(r.date) === e.date && String(r.title) === e.title; }, function () { return row; });
  } else {
    var cs = classDb_();
    var crow = { date: e.date, title: e.title, type: 'class', showStudents: e.showStudents, showParents: false, periods: e.periods, subjectMap: e.subjectMap, evKind: e.kind };
    if (x.id) {
      if (!readTable_(cs, 'classEvents').some(function (r) { return String(r.id) === String(x.id); })) throw new Error('고칠 행사를 찾지 못했어요.');
      updateRecord_(cs, 'classEvents', x.id, crow);
    } else upsert_(cs, 'classEvents', function (r) { return fmtDate_(r.date) === e.date && String(r.title) === e.title; }, function () { return crow; });
  }
  return scheduleData_();
}

function deleteCourseEvent(scope, id) {
  courseOn_();
  if (scope === 'school') {
    var ss = commonForWrite_();
    if (!deleteRecords_(ss, 'schoolEvents', function (r) { return String(r.id) === String(id); }).length) throw new Error('지울 행사를 찾지 못했어요.');
  } else if (!deleteRecords_(classDb_(), 'classEvents', function (r) { return String(r.id) === String(id); }).length) throw new Error('지울 행사를 찾지 못했어요.');
  return scheduleData_();
}

/** 요일별 기준 교시 수 저장. scope 'school' = 학년별 학교 기준(담당자), 'class' = 우리 반, 'reset' = 우리 반 것 지우기 */
function saveDayPeriods(scope, list, grade) {
  courseOn_();
  if (scope === 'reset') {
    setKeyValue_(classDb_(), 'classSettings', 'dayPeriods', '', '요일별 기준 교시 수 (월~토)');
    return scheduleData_();
  }
  var arr = parseArr_(list);
  if (!arr) throw new Error('요일마다 교시 수(0~8)를 넣어 주세요.');
  if (scope === 'school') {
    var ss = commonForWrite_();
    grade = Number(grade || courseGrade_());
    if (!(grade >= 1 && grade <= 6)) throw new Error('학년을 골라 주세요.');
    withLock_(function () {
      forget_(ss, 'settings');
      var m = parseMap_(readKeyValues_(ss, 'settings').dayPeriods);
      m[String(grade)] = arr;
      setKeyValue_(ss, 'settings', 'dayPeriods', JSON.stringify(m), '학년별 요일 기준 교시 수 (교육과정)');
    });
  } else {
    setKeyValue_(classDb_(), 'classSettings', 'dayPeriods', JSON.stringify(arr), '요일별 기준 교시 수 (월~토)');
  }
  return scheduleData_();
}

/* ---------- 시간표 ---------- */

function specialMine_() {
  var info = classInfo_(), grade = courseGrade_(), classNo = Number(info.classNo) || 0;
  return (commonRows_('specialRooms') || []).filter(function (r) {
    return Number(r.grade) === grade && (Number(r.classNo) === classNo || r.classNo === '' || r.classNo === undefined);
  }).map(function (r) {
    return { id: String(r.id), term: String(r.term || ''), day: Number(r.day), period: Number(r.period), subject: String(r.subject || ''), place: String(r.place || ''), teacher: String(r.teacher || '') };
  });
}
function bell_() {
  var rows = commonRows_('schoolBell');
  if (rows && rows.length) return rows.map(function (r) { return { period: Number(r.period), start: String(r.start || ''), end: String(r.end || '') }; }).sort(function (a, b) { return a.period - b.period; });
  var mine = classInfo_().schoolBell;
  if (mine) { try { var a = JSON.parse(mine); if (Array.isArray(a) && a.length) return a; } catch (e) {} }
  return COURSE_BELL_.map(function (b) { return { period: b[0], start: b[1], end: b[2] }; });
}

function hoursStats_() {
  var rows = courseHoursTable_();
  var used = hoursUsed_();
  var known = {};
  var out = rows.map(function (r) {
    known[r.subject] = true;
    var u = used[r.subject] || { term1: 0, term2: 0, total: 0 };
    return { subject: r.subject, source: r.source, planned: r.planned, term1: r.term1, term2: r.term2, used1: u.term1, used2: u.term2, used: u.total };
  });
  Object.keys(used).forEach(function (s) {
    if (!known[s]) out.push({ subject: s, source: 'other', planned: 0, term1: 0, term2: 0, used1: used[s].term1, used2: used[s].term2, used: used[s].total });
  });
  return out;
}

function timetableData_() {
  courseForget_();
  var head = courseHead_();
  var base = baseTimetable_();
  var days = courseDaysAll_();
  var t = courseTerms_();
  var byDay = { 1: [0, 0, 0, 0, 0, 0], 2: [0, 0, 0, 0, 0, 0] };
  days.forEach(function (d) { if (d.kind === 'class') byDay[d.term][d.day - 1]++; });
  var cells = { 1: [], 2: [] };
  [1, 2].forEach(function (tm) { Object.keys(base[tm]).forEach(function (k) { var p = k.split('-'); cells[tm].push({ day: Number(p[0]), period: Number(p[1]), subject: base[tm][k].subject, place: base[tm][k].place }); }); });
  var slots = annualSlots_();
  var range = slots.length ? { from: slots[0].date, to: slots[slots.length - 1].date, count: slots.length } : null;
  var classDays = days.filter(function (d) { return d.kind === 'class'; });
  var hrs = courseHoursTable_();
  return Object.assign(head, {
    base: cells, special: specialMine_(), dayPeriods: dayPeriods_().list, classDaysByWeekday: byDay, hours: hrs.map(function (r) { return { subject: r.subject, planned: r.planned, term1: r.term1, term2: r.term2, source: r.source }; }),
    subjectsAll: hrs.map(function (r) { return r.subject; }), annual: range, stats: hoursStats_(), bell: bell_(),
    term1Start: t.term1Start, term2Start: t.term2Start, from: t.from, to: t.to,
    firstClassDay: classDays.length ? classDays[0].date : t.from, lastClassDay: classDays.length ? classDays[classDays.length - 1].date : t.to
  });
}
function getCourseTimetable() {
  courseOn_();
  return timetableData_();
}

function allowedSubjects_() {
  return courseHoursTable_().map(function (r) { return r.subject; });
}

/** 기초시간표 한 학기 저장 (그 학기 칸을 모두 바꿔요) cells: [{day, period, subject, place}] */
function saveBaseTimetable(term, cells) {
  courseOn_();
  term = Number(term) === 2 ? 2 : 1;
  var allowed = allowedSubjects_();
  var seen = {};
  var clean = [];
  (cells || []).slice(0, 80).forEach(function (c) {
    var day = Number(c.day), period = Number(c.period), subject = String(c.subject || '').trim();
    if (!(day >= 1 && day <= 6 && period >= 1 && period <= 8) || !subject) return;
    if (allowed.indexOf(subject) < 0) throw new Error('"' + subject + '" 은(는) 우리 반 과목에 없어요.');
    var k = day + '-' + period;
    if (seen[k]) return;
    seen[k] = true;
    clean.push({ term: term, day: day, period: period, subject: subject, place: String(c.place || '').trim().slice(0, 20) });
  });
  var ss = classDb_();
  withLock_(function () {
    deleteRecords_(ss, 'baseTimetable', function (r) { return (Number(r.term) === 2 ? 2 : 1) === term; });
    if (clean.length) appendRecords_(ss, 'baseTimetable', clean);
  });
  return timetableData_();
}

/** 1학기 기초시간표를 2학기로 복사 */
function copyBaseTimetable() {
  courseOn_();
  var b = baseTimetable_();
  var cells = Object.keys(b[1]).map(function (k) { var p = k.split('-'); return { day: Number(p[0]), period: Number(p[1]), subject: b[1][k].subject, place: b[1][k].place }; });
  if (!cells.length) throw new Error('1학기 기초시간표가 비어 있어요.');
  return saveBaseTimetable(2, cells);
}

/**
 * 연간시간표 만들기: from~to 의 수업일마다 기초시간표를 넣고 행사·단축·연장을 적용해요.
 * keepChanged 면 선생님이 바꾼 칸(changed·autonomy)과 메모는 그대로 둬요.
 */
function buildAnnualSlots(from, to, keepChanged) {
  courseOn_();
  courseForget_();
  var t = courseTerms_();
  from = cIsIso_(from) ? String(from) : t.from;
  to = cIsIso_(to) ? String(to) : t.to;
  if (from < t.from) from = t.from;
  if (to > t.to) to = t.to;
  if (from > to) throw new Error('시작일이 끝나는 날보다 늦어요.');
  var base = baseTimetable_();
  if (!Object.keys(base[1]).length && !Object.keys(base[2]).length) throw new Error('기초시간표를 먼저 만들어 주세요.');
  var days = courseDaysAll_().filter(function (d) { return d.date >= from && d.date <= to; });
  var keep = {};
  if (keepChanged) {
    annualSlots_(from, to).forEach(function (s) {
      if (s.kind === 'changed' || s.kind === 'autonomy' || s.memo) keep[s.date + '|' + s.period] = s;
    });
  }
  var classDay = {};
  var rows = [];
  var missingTerm = {};
  days.forEach(function (d) {
    if (d.kind !== 'class') return;
    classDay[d.date] = true;
    if (!Object.keys(base[d.term]).length) { missingTerm[d.term] = true; return; }
    daySlots_(d).forEach(function (s) {
      var k = keep[s.date + '|' + s.period];
      if (k) {
        if (k.kind === 'changed' || k.kind === 'autonomy') { s.subject = k.subject; s.kind = k.kind; s.autonomyId = k.autonomyId; }
        s.memo = k.memo || s.memo;
        delete keep[s.date + '|' + s.period];
      }
      rows.push(s);
    });
  });
  var kept = 0;
  Object.keys(keep).forEach(function (key) {
    var k = keep[key];
    if (classDay[k.date] && (k.kind === 'changed' || k.kind === 'autonomy')) { rows.push({ date: k.date, period: k.period, subject: k.subject, kind: k.kind, eventId: '', memo: k.memo, autonomyId: k.autonomyId }); kept++; }
  });
  rows.sort(slotSort_);
  var ss = classDb_();
  withLock_(function () {
    deleteRecords_(ss, 'annualSlots', function (r) { var d = fmtDate_(r.date); return d >= from && d <= to; });
    if (rows.length) appendRecords_(ss, 'annualSlots', rows);
  });
  courseForget_();
  var res = timetableData_();
  res.built = { from: from, to: to, count: rows.length, missingTerm: Object.keys(missingTerm).map(Number) };
  return res;
}

/** 한 주(월~토) 연간시간표 */
function weekData_(anyDate) {
  var t = courseTerms_();
  var want = cIsIso_(anyDate) ? String(anyDate) : todayStr_();
  var wd = cDow_(want);
  // 일요일이나 "그달 1일이 토요일"이면 다음 주 월요일부터 보여 줘요.
  if (wd === 0 || (wd === 6 && want.slice(8) === '01')) want = cAdd_(want, wd === 0 ? 1 : 2);
  var start = cMonday_(want);
  if (start < cMonday_(t.from)) start = cMonday_(t.from);
  if (start > cMonday_(t.to)) start = cMonday_(t.to);
  var end = cAdd_(start, 5);
  var dp = dayPeriods_().list;
  var all = courseDaysAll_();
  var slots = annualSlots_(start, end);
  var bySlot = {};
  slots.forEach(function (s) { bySlot[s.date + '|' + s.period] = s; });
  var evById = {};
  courseEvents_().forEach(function (e) { evById[e.id] = e.title; });
  var days = [];
  var maxP = 0;
  for (var i = 0; i < 6; i++) {
    var iso = cAdd_(start, i);
    var d = all.filter(function (x) { return x.date === iso; })[0];
    if (!d) d = { date: iso, day: i + 1, kind: 'outside', name: '', periods: 0, events: [], term: 1 };
    if (i === 5 && d.kind !== 'class' && !dp[5] && !slots.some(function (s) { return s.date === iso; })) continue;
    var list = [];
    for (var p = 1; p <= 10; p++) {
      var s = bySlot[iso + '|' + p];
      if (s) { s.base = baseSubjectAt_(iso, p); if (s.eventId) s.eventTitle = evById[s.eventId] || ''; list.push(s); maxP = Math.max(maxP, p); }
    }
    maxP = Math.max(maxP, d.kind === 'class' ? d.periods : 0);
    days.push({ date: iso, day: d.day, kind: d.kind, name: d.name, term: d.term, periods: d.periods, events: d.events, slots: list, short: !!d.short, long: !!d.long });
  }
  return { weekStart: start, weekEnd: end, term1Start: t.term1Start, days: days, maxPeriod: Math.max(maxP, Math.max.apply(null, dp)), from: t.from, to: t.to, term2Start: t.term2Start,
    hasAnnual: annualSlots_().length > 0, bell: bell_() };
}
function getAnnualWeek(anyDate) {
  courseOn_();
  var w = weekData_(anyDate);
  w.subjects = allowedSubjects_();
  w.stats = hoursStats_();
  return w;
}

/** 연간시간표 한 칸 바꾸기 (subject '' = 그 시간 비우기) */
function setAnnualSlot(date, period, subject, memo) {
  courseOn_();
  if (!cIsIso_(date)) throw new Error('날짜를 확인해 주세요.');
  period = Number(period);
  if (!(period >= 1 && period <= 10)) throw new Error('교시를 확인해 주세요.');
  var d = courseDaysAll_().filter(function (x) { return x.date === date; })[0];
  if (!d) throw new Error('이번 학년도 안의 날짜가 아니에요.');
  subject = String(subject || '').trim();
  if (subject && allowedSubjects_().indexOf(subject) < 0) throw new Error('"' + subject + '" 은(는) 우리 반 과목에 없어요.');
  if (subject && d.kind !== 'class') throw new Error((d.name || '수업이 없는 날') + '이라 수업 칸을 넣을 수 없어요. 학사일정에서 먼저 수업일로 바꿔 주세요.');
  var item = { date: date, period: period, subject: subject };
  if (memo !== undefined && memo !== null) item.memo = String(memo);
  if (subject) {
    var cur = annualSlots_(date, date).filter(function (s) { return s.period === period; })[0];
    var plan = d.plan && d.plan[period];
    if (plan && subject === plan.subject) { item.kind = 'event'; item.eventId = plan.eventId; }
    else if (cur && cur.kind === 'autonomy' && cur.subject === subject) item.kind = 'autonomy';
    else if (!cur && !baseSubjectAt_(date, period)) item.kind = 'added';
  }
  setSlots_([item]);
  return getAnnualWeek(date);
}

/** 한 칸을 기초시간표(행사 날이면 행사)대로 되돌리기 */
function resetAnnualSlot(date, period) {
  courseOn_();
  period = Number(period);
  var d = courseDaysAll_().filter(function (x) { return x.date === date; })[0];
  if (!d || d.kind !== 'class') throw new Error('수업일이 아니에요.');
  var want = daySlots_(d).filter(function (s) { return s.period === period; })[0];
  setSlots_([want ? { date: date, period: period, subject: want.subject, kind: want.kind, eventId: want.eventId, memo: '' } : { date: date, period: period, subject: '' }]);
  return getAnnualWeek(date);
}

/**
 * 연간 시수 자동 맞추기: 남는 과목 칸을 모자라는 과목으로 바꿔요. (학기별, 바꾸는 칸 수가 가장 적게)
 * 행사·학교자율시간 칸은 건드리지 않고, 학기 끝 쪽부터 하루에 한 칸씩 고르게 바꿔요.
 * 오늘까지의 칸은 이미 지난 수업이라 바꾸지 않아요 (includePast 면 지난 칸도 바꿔요).
 * apply 가 아니면 바꿀 목록만 돌려줘요.
 */
function autoFitHours(apply, includePast) {
  courseOn_();
  courseForget_();
  var today = todayStr_();
  var after = includePast ? '' : today;
  var rows = courseHoursTable_().filter(function (r) { return r.source !== 'autonomy'; });
  var target = { 1: {}, 2: {} };
  rows.forEach(function (r) { target[1][r.subject] = r.term1; target[2][r.subject] = r.term2; });
  var slots = annualSlots_();
  if (!slots.length) throw new Error('연간시간표를 먼저 만들어 주세요.');
  var t2 = courseTerms_().term2Start;
  var changes = [], short = [];
  [1, 2].forEach(function (term) {
    var mine = slots.filter(function (s) { return (s.date >= t2 ? 2 : 1) === term; });
    var count = {};
    mine.forEach(function (s) { count[s.subject] = (count[s.subject] || 0) + 1; });
    var need = {}, extra = {};
    Object.keys(target[term]).forEach(function (s) {
      var d = target[term][s] - (count[s] || 0);
      if (d > 0) need[s] = d; else if (d < 0) extra[s] = -d;
    });
    var needTotal = 0;
    Object.keys(need).forEach(function (s) { needTotal += need[s]; });
    if (!needTotal) return;
    // 지난 날짜(오늘까지)는 이미 수업한 시간이라 기본으로는 건드리지 않아요.
    var movable = mine.filter(function (s) { return extra[s.subject] && (!after || s.date > after) && (s.kind === 'base' || s.kind === 'changed' || s.kind === 'short' || s.kind === 'added'); });
    // 학기 끝 쪽부터, 이미 바뀐 칸 먼저
    movable.sort(function (a, b) { if (a.date !== b.date) return a.date < b.date ? 1 : -1; return (b.kind === 'changed' ? 1 : 0) - (a.kind === 'changed' ? 1 : 0) || b.period - a.period; });
    var perDay = {};
    var daySubj = {};
    mine.forEach(function (s) { var k = s.date; (daySubj[k] = daySubj[k] || {})[s.subject] = (daySubj[k][s.subject] || 0) + 1; });
    for (var pass = 1; pass <= 6 && needTotal > 0; pass++) {
      for (var i = 0; i < movable.length && needTotal > 0; i++) {
        var s = movable[i];
        if (s.done || !extra[s.subject]) continue;
        if ((perDay[s.date] || 0) >= pass) continue;
        var best = null;
        Object.keys(need).forEach(function (n) {
          if (!need[n]) return;
          var already = (daySubj[s.date] && daySubj[s.date][n]) || 0;
          if (already >= (pass >= 3 ? 3 : 2)) return;
          if (!best || need[n] > need[best]) best = n;
        });
        if (!best) continue;
        changes.push({ date: s.date, period: s.period, from: s.subject, to: best });
        extra[s.subject]--; need[best]--; needTotal--;
        daySubj[s.date][s.subject]--; daySubj[s.date][best] = (daySubj[s.date][best] || 0) + 1;
        perDay[s.date] = (perDay[s.date] || 0) + 1;
        s.done = true;
      }
    }
    Object.keys(need).forEach(function (n) { if (need[n] > 0) short.push({ term: term, subject: n, hours: need[n] }); });
  });
  changes.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.period - b.period; });
  if (apply && changes.length) setSlots_(changes.map(function (c) { return { date: c.date, period: c.period, subject: c.to }; }));
  courseForget_();
  return { changes: changes, short: short, applied: !!apply, stats: hoursStats_(), includePast: !!includePast, after: after, today: today };
}

/** 연간시간표 전체 (인쇄·내려받기용, 짧게) */
function getAnnualAll() {
  courseOn_();
  var t = courseTerms_();
  var days = courseDaysAll_().filter(function (d) { return d.kind === 'class' || d.events.length; }).map(function (d) { return { date: d.date, kind: d.kind, name: d.name, term: d.term }; });
  var head = courseHead_();
  return Object.assign(head, { slots: annualSlots_().map(function (s) { return [s.date, s.period, s.subject, s.kind, s.memo]; }), days: days, term2Start: t.term2Start, stats: hoursStats_() });
}

/* ---------- 종합 점검 ---------- */

function getCourseCheck() {
  courseOn_();
  courseForget_();
  var issues = [];
  function add(level, title, detail, tab) { issues.push({ level: level, title: title, detail: detail || '', tab: tab || '' }); }
  var sch = scheduleData_();
  var plan = coursePlanData_();
  if (!sch.commonConnected) add('info', '학교 공통 자료가 연결되지 않았어요', '기본 학사일정(2026 공휴일)과 2022 개정 기준 시수로 계산하고 있어요. 학교 담당 선생님께 공통 자료 주소를 받아 연결하면 학교 일정이 저절로 들어와요.', 'schedule');
  else if (sch.isDefault) add('info', '학교 학사일정이 아직 없어요', '기본 학사일정(예시)으로 계산하고 있어요. ' + (sch.admin ? '학사일정·행사에서 학교 일정을 정해 주세요.' : '교육과정 담당 선생님이 학교 일정을 넣으면 바뀌어요.'), 'schedule');
  if (sch.stat.total < sch.minDays) add('warn', '수업일수가 모자라요', '지금 ' + sch.stat.total + '일 (1학기 ' + sch.stat.term1 + '일, 2학기 ' + sch.stat.term2 + '일). 법정 수업일수는 ' + sch.minDays + '일 이상이에요.', 'schedule');
  else add('ok', '수업일수 ' + sch.stat.total + '일', '1학기 ' + sch.stat.term1 + '일, 2학기 ' + sch.stat.term2 + '일 (법정 ' + sch.minDays + '일 이상)', 'schedule');
  ['term1Start', 'term2Start', 'summerStart', 'winterStart', 'closing'].forEach(function (k) {
    if (!sch.points[k]) add('warn', CAL_KINDS_[k] + ' 날짜가 없어요', '학사일정·행사에서 정해 주세요.', 'schedule');
  });
  [1, 2].forEach(function (tm) {
    if (sch.stat.hours[tm] < sch.planned[tm]) add('warn', tm + '학기 수업할 수 있는 시간이 모자라요', '요일별 교시로 셈하면 ' + sch.stat.hours[tm] + '시간인데, 편성 시수는 ' + sch.planned[tm] + '시간이에요. 요일별 교시 수나 학사일정을 확인해 주세요.', 'schedule');
  });
  plan.groups.forEach(function (g) {
    if (g.problem) add('warn', g.name + ': ' + g.problem, '기준 ' + g.national + '시간, 편성 ' + g.planned + '시간 (' + (g.pct > 0 ? '+' : '') + g.pct + '%)', 'plan');
  });
  if (plan.total < plan.nationalTotal) add('warn', '연간 총 시수가 학년 기준보다 적어요', '편성 ' + plan.total + '시간, 학년 기준(학년군 최소 시수의 절반) ' + plan.nationalTotal + '시간', 'plan');
  var areaSum = 0;
  plan.areas.forEach(function (a) { areaSum += a.planned; });
  var chang = plan.rows.filter(function (r) { return r.subject === '창체'; })[0];
  // 학교자율시간으로 옮긴 창체 시간은 영역에서 빼지 않고 봐요 (어느 영역에서 뺄지는 학교가 정해요).
  var changAll = chang ? chang.planned + (Number(chang.taken) || 0) : 0;
  if (chang && areaSum && areaSum !== changAll && areaSum !== chang.planned) add('warn', '창체 영역별 시수 합이 창체 시수와 달라요', '영역 합 ' + areaSum + '시간, 창체 ' + chang.planned + '시간' + (chang.taken ? ' (+ 학교자율시간으로 옮긴 ' + chang.taken + '시간)' : ''), 'plan');
  plan.rows.forEach(function (r) {
    if (r.term1 + r.term2 !== r.planned) add('warn', r.subject + ' 학기별 시수 합이 맞지 않아요', '', 'plan');
  });
  var tt = timetableData_();
  if (!tt.base[1].length) add('warn', '1학기 기초시간표가 비어 있어요', '시간표 → 기초시간표에서 만들어 주세요.', 'ttable');
  if (!tt.base[2].length) add('warn', '2학기 기초시간표가 비어 있어요', '1학기 것을 복사해서 고치면 빨라요.', 'ttable');
  [1, 2].forEach(function (tm) {
    var limit = {};
    tt.dayPeriods.forEach(function (n, i) { limit[i + 1] = n; });
    var overCells = tt.base[tm].filter(function (c) { return c.period > (limit[c.day] || 0); });
    if (overCells.length) {
      var dayMax = {};
      overCells.forEach(function (c) { dayMax[c.day] = Math.max(dayMax[c.day] || 0, c.period); });
      add('warn', tm + '학기 기초시간표에 시수에 안 들어가는 칸이 ' + overCells.length + '개 있어요',
        Object.keys(dayMax).map(function (d) { return '월화수목금토'.charAt(d - 1) + '요일은 ' + (limit[d] || 0) + '교시까지라 ' + ((limit[d] || 0) + 1) + (dayMax[d] > (limit[d] || 0) + 1 ? '~' + dayMax[d] : '') + '교시 칸이 빠져요'; }).join(', ') +
        '. 시간표 → 기초시간표에서 "교시로 늘리기"를 누르거나 칸을 옮겨 주세요.', 'ttable');
    }
  });
  if (!tt.annual) add('warn', '연간시간표가 없어요', '시간표 → 연간시간표 만들기를 눌러 주세요.', 'ttable');
  else {
    var dayKind = {};
    courseDaysAll_().forEach(function (d) { dayKind[d.date] = d; });
    var bad = {};
    annualSlots_().forEach(function (s) { var d = dayKind[s.date]; if (!d || d.kind !== 'class') bad[s.date] = (d && d.name) || '수업 없는 날'; });
    var bd = Object.keys(bad);
    if (bd.length) add('warn', '수업이 없는 날에 시간표 칸이 있어요 (' + bd.length + '일)', bd.slice(0, 6).map(function (d) { return d.slice(5).replace('-', '.') + ' ' + bad[d]; }).join(', ') + (bd.length > 6 ? ' …' : '') + ' — 학사일정이 바뀌었으면 연간시간표를 다시 만들어 주세요.', 'ttable');
    var missing = courseDaysAll_().filter(function (d) { return d.kind === 'class' && d.date >= tt.annual.from && d.date <= tt.annual.to && !annualSlots_(d.date, d.date).length; });
    if (missing.length) add('warn', '수업일인데 시간표가 비어 있는 날이 ' + missing.length + '일 있어요', missing.slice(0, 6).map(function (d) { return d.date.slice(5).replace('-', '.'); }).join(', ') + (missing.length > 6 ? ' …' : ''), 'ttable');
    var lack = [], over = [];
    tt.stats.forEach(function (r) {
      if (r.source === 'other') { over.push(r.subject + ' ' + r.used + '시간(편성에 없는 과목)'); return; }
      if (r.source === 'autonomy' && typeof autonomyCheck_ === 'function' && enabled_('autonomy')) return;   // 학교자율시간 배치는 아래에서 따로 봐요
      [1, 2].forEach(function (tm) {
        var d = r['used' + tm] - r['term' + tm];
        if (d < 0) lack.push(tm + '학기 ' + r.subject + ' ' + d);
        else if (d > 0) over.push(tm + '학기 ' + r.subject + ' +' + d);
      });
    });
    if (lack.length) add('warn', '시수가 모자란 과목이 있어요', lack.join(', ') + ' — 시간표 → 시수 통계에서 "연간 시수 자동 맞추기"를 써 보세요.', 'ttable');
    if (over.length) add('info', '시수가 넘치는 과목이 있어요', over.join(', '), 'ttable');
    if (!lack.length && !over.length) add('ok', '연간시간표 시수가 편성과 같아요', '', 'ttable');
  }
  courseCheckProgress_(add, !!tt.annual);
  courseCheckWeekly_(add);
  if (typeof autonomyCheck_ === 'function' && enabled_('autonomy')) {
    try { (autonomyCheck_() || []).forEach(function (x) { add(x.level || 'warn', x.title, x.detail, x.tab || 'autonomy'); }); } catch (e) {}
  } else if (courseGrade_() >= 3) {
    var auto = plan.rows.filter(function (r) { return r.source === 'autonomy'; });
    if (typeof autonomyHoursRows_ === 'function' && !auto.length) add('info', '학교자율시간 과목이 아직 없어요', '3~6학년은 학기마다 한 주 분량(교과별 연간 34주 기준) 이상의 학교자율시간을 운영해요.', 'autonomy');
  }
  var order = { warn: 0, info: 1, ok: 2 };
  issues.sort(function (a, b) { return order[a.level] - order[b.level]; });
  return { issues: issues, grade: plan.grade, year: plan.year, counts: { warn: issues.filter(function (x) { return x.level === 'warn'; }).length } };
}

/** 종합 점검: 진도표와 연간시간표가 맞는지 (E 의 진도 배치 계산을 빌려 써요) */
function courseCheckProgress_(add, hasAnnual) {
  if (!hasAnnual || !enabled_('progress') || typeof pgMap_ !== 'function' || typeof pgRows_ !== 'function') return;
  try {
    if (typeof pgReset_ === 'function') pgReset_();
    var rows = pgRows_();
    if (!rows.length) { add('info', '진도표가 아직 비어 있어요', '진도표에 교과서 차시를 붙여 넣으면 날짜·교시가 저절로 붙어요.', 'progress'); return; }
    var map = pgMap_(), more = [], less = [], conflicts = 0;
    Object.keys(map.byId).forEach(function (id) { if (map.byId[id].conflict) conflicts++; });
    Object.keys(map.sum).sort().forEach(function (k) {
      var st = map.sum[k], p = k.split('|'), label = p[1] + '학기 ' + p[0];
      if (!st.rows) return;
      if (st.leftover > 0) more.push(label + ' ' + st.leftover + '차시');
      else if (st.empty > 0) less.push(label + ' ' + st.empty + '시간');
    });
    if (more.length) add('warn', '진도가 시간표보다 많은 과목이 있어요', more.join(', ') + ' — 시간표에 들어갈 자리가 없어요. 진도표의 "진도 자동 맞추기"로 차시를 합치거나 시간표를 늘려 주세요.', 'progress');
    if (conflicts) add('warn', '날짜를 고정한 진도 중 맞지 않는 것이 ' + conflicts + '개 있어요', '그 시간 과목이 바뀌었거나 행사 시간이 됐어요. 진도표에서 빨간 표시를 확인해 주세요.', 'progress');
    if (less.length) add('info', '진도보다 시간표가 남는 과목이 있어요', less.join(', ') + ' — 진도가 없는 시간이에요. 진도를 더 넣거나 그대로 두어도 돼요.', 'progress');
    if (!more.length && !conflicts && !less.length) add('ok', '진도표와 연간시간표가 잘 맞아요', '', 'progress');
  } catch (e) {}
}

/** 종합 점검: 이번 주 주간학습안내를 보냈는지 */
function courseCheckWeekly_(add) {
  if (!enabled_('weekly') || typeof wkThisWeek_ !== 'function' || typeof wkNoteRow_ !== 'function') return;
  try {
    var ws = wkThisWeek_(), we = cAdd_(ws, 5);
    var classDays = courseDaysAll_().filter(function (d) { return d.kind === 'class' && d.date >= ws && d.date <= we; }).length;
    if (!classDays) return;
    var row = wkNoteRow_(ws);
    var label = Number(ws.slice(5, 7)) + '월 ' + Number(ws.slice(8, 10)) + '일 주';
    if (row && isTrue_(row.published)) add('ok', '이번 주(' + label + ') 주간학습안내를 보냈어요', '', 'weekly');
    else add('warn', '이번 주(' + label + ') 주간학습안내를 아직 보내지 않았어요', '주간학습안내에서 확인하고 "학생·학부모에게 보이기"를 켜 주세요.', 'weekly');
  } catch (e) {}
}

/** [화면] 교육과정 단계 안내 줄: 단계마다 했는지 (가볍게) */
function getCourseSteps() {
  courseOn_();
  var cal = courseCalendar_();
  var calDone = !cal.isDefault || cal.entries.some(function (e) { return e.source === 'class'; });
  var plan = null;
  try { plan = coursePlanData_(); } catch (e) { plan = null; }
  var planDone = !!plan && plan.total >= plan.nationalTotal && !plan.groups.some(function (g) { return g.problem; });
  var base = baseTimetable_();
  var slots = annualSlots_();
  var out = {
    schedule: calDone, plan: planDone, base: Object.keys(base[1]).length > 0 && Object.keys(base[2]).length > 0, annual: slots.length > 0,
    progress: null, weekly: null
  };
  if (enabled_('progress') && typeof pgRows_ === 'function') { try { out.progress = pgRows_().length > 0; } catch (e) { out.progress = false; } }
  if (enabled_('weekly') && typeof wkThisWeek_ === 'function' && typeof wkNoteRow_ === 'function') {
    try { var r = wkNoteRow_(wkThisWeek_()); out.weekly = !!r && isTrue_(r.published); } catch (e) { out.weekly = false; }
  }
  return out;
}

/* ---------- 설정 카드: 일과 시간, 전담·특별실 ---------- */

function getCourseSettings() {
  courseOn_();
  var head = courseHead_();
  var special = (commonRows_('specialRooms') || []).map(function (r) {
    return { id: String(r.id), grade: Number(r.grade), classNo: r.classNo === '' ? '' : Number(r.classNo), term: String(r.term || ''), day: Number(r.day), period: Number(r.period), subject: String(r.subject || ''), place: String(r.place || ''), teacher: String(r.teacher || '') };
  });
  if (!head.admin) special = specialMine_();
  return Object.assign(head, { bell: bell_(), special: special.sort(function (a, b) { return a.grade - b.grade || (a.classNo || 0) - (b.classNo || 0) || a.day - b.day || a.period - b.period; }) });
}

function cleanTime_(s) {
  s = String(s || '').trim();
  var m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return cPad_(Number(m[1])) + ':' + m[2];
}

/** 일과 시간 저장 (담당자는 학교, 공통 자료가 없으면 우리 반) */
function saveSchoolBell(rows) {
  courseOn_();
  var clean = [];
  (rows || []).slice(0, 10).forEach(function (r) {
    var p = Number(r.period), st = cleanTime_(r.start), en = cleanTime_(r.end);
    if (!(p >= 0 && p <= 8)) return;
    if (!st && !en) return;
    if (!st || !en) throw new Error(p + '교시 시작·끝 시간을 09:00 처럼 써 주세요.');
    if (en <= st) throw new Error(p + '교시 끝 시간이 시작보다 빨라요.');
    clean.push({ period: p, start: st, end: en });
  });
  if (isCourseAdmin_()) {
    var ss = commonForWrite_();
    withLock_(function () {
      deleteRecords_(ss, 'schoolBell', function () { return true; });
      if (clean.length) appendRecords_(ss, 'schoolBell', clean);
    });
  } else if (!commonDbOrNull_()) {
    setKeyValue_(classDb_(), 'classSettings', 'schoolBell', JSON.stringify(clean), '일과 시간 (공통 자료가 없을 때)');
  } else throw new Error('일과 시간은 교육과정 담당 선생님이 정해요.');
  courseForget_();
  return getCourseSettings();
}

/** 담당자: 전담·특별실 배정 더하기 (같은 학년·반·학기·요일·교시는 고쳐요) */
function saveSpecialRoom(x) {
  courseOn_();
  var ss = commonForWrite_();
  x = x || {};
  var g = Number(x.grade), c = x.classNo === '' || x.classNo === undefined ? '' : Number(x.classNo), d = Number(x.day), p = Number(x.period);
  var term = String(x.term || '').replace(/[^12]/g, '').slice(0, 1);
  if (!(g >= 1 && g <= 6)) throw new Error('학년을 골라 주세요.');
  if (c !== '' && !(c >= 1 && c <= 30)) throw new Error('반을 확인해 주세요.');
  if (!(d >= 1 && d <= 6) || !(p >= 1 && p <= 8)) throw new Error('요일과 교시를 골라 주세요.');
  var subject = String(x.subject || '').trim().slice(0, 30);
  if (!subject) throw new Error('과목을 써 주세요.');
  var row = { grade: g, classNo: c, term: term, day: d, period: p, subject: subject, place: String(x.place || '').trim().slice(0, 30), teacher: String(x.teacher || '').trim().slice(0, 20) };
  upsert_(ss, 'specialRooms', function (r) {
    return Number(r.grade) === g && String(r.classNo) === String(c) && String(r.term || '') === term && Number(r.day) === d && Number(r.period) === p;
  }, function () { return row; });
  return getCourseSettings();
}
function deleteSpecialRoom(id) {
  courseOn_();
  var ss = commonForWrite_();
  deleteRecords_(ss, 'specialRooms', function (r) { return String(r.id) === String(id); });
  return getCourseSettings();
}

/** 전담 배정을 우리 반 기초시간표에 넣기 (term 학기) */
function applySpecialRooms(term) {
  courseOn_();
  term = Number(term) === 2 ? 2 : 1;
  var sp = specialMine_().filter(function (s) { return !s.term || Number(s.term) === term; });
  if (!sp.length) throw new Error('우리 반에 배정된 전담·특별실 시간이 없어요.');
  var allowed = allowedSubjects_();
  var b = baseTimetable_()[term];
  var cells = {};
  Object.keys(b).forEach(function (k) { cells[k] = { subject: b[k].subject, place: b[k].place }; });
  var skipped = [];
  sp.forEach(function (s) {
    if (allowed.indexOf(s.subject) < 0) { skipped.push(s.subject); return; }
    cells[s.day + '-' + s.period] = { subject: s.subject, place: s.place };
  });
  var list = Object.keys(cells).map(function (k) { var p = k.split('-'); return { day: Number(p[0]), period: Number(p[1]), subject: cells[k].subject, place: cells[k].place }; });
  var res = saveBaseTimetable(term, list);
  res.skipped = skipped;
  return res;
}
