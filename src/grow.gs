/**
 * 담임 도우미 - 꿈·성장 (3.0.0)
 * 나의 목표와 돌아보기(goals), 독서 기록(readingLogs), 꿈 카드(dreamCards)
 * 학생은 자기 기록만 보고 써요. 반 전체 독서는 "몇 권"만 보여요. 친구 이름은 학생 화면에 보내지 않아요.
 */

var GOAL_TYPES = { week: '이번 주', month: '이번 달', term: '이번 학기' };
var GOAL_STEP_MAX = 3;
var GOAL_STAMPS = ['참 잘했어요', '멋져요', '힘내요', '최고예요'];
var READING_MILESTONES = [5, 10, 20, 30, 50, 100];

function grNeed_(id, name) {
  if (!enabled_(id)) throw new Error(name + ' 기능이 꺼져 있어요.');
}
function isoDate_(v, what) {
  v = String(v || '');
  if (!v) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error((what || '날짜') + '를 다시 골라 주세요.');
  return v;
}
function shortText_(v, max) { return String(v || '').trim().slice(0, max); }

/** 학기: 3~8월 = 1학기, 9~2월 = 2학기 (1·2월은 지난해 2학기) */
function termKey_(iso) {
  var t = iso || todayStr_();
  var y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  if (m <= 2) return (y - 1) + '-2';
  return y + '-' + (m <= 8 ? '1' : '2');
}
function termLabel_(key) { var p = String(key).split('-'); return p[0] + '학년도 ' + p[1] + '학기'; }

function periodKey_(type, iso) {
  var t = iso || todayStr_();
  if (type === 'week') return weekKey_(t);
  if (type === 'term') return termKey_(t);
  return t.slice(0, 7);
}
function periodLabel_(type, key) {
  if (type === 'week') {
    var now = todayStr_(), d = new Date(now + 'T12:00:00Z');
    var monday = addDays_(now, -((d.getUTCDay() + 6) % 7));
    return Number(monday.slice(5, 7)) + '월 ' + Number(monday.slice(8, 10)) + '일 주';
  }
  if (type === 'term') return termLabel_(key);
  return Number(String(key).slice(5, 7)) + '월';
}

/* ---------- 나의 목표와 돌아보기 ---------- */

function goalSetting_() {
  var info = classInfo_();
  var type = GOAL_TYPES[info.goalPeriodType] ? String(info.goalPeriodType) : 'month';
  var key = periodKey_(type);
  return { type: type, typeLabel: GOAL_TYPES[type], period: key, periodLabel: periodLabel_(type, key), prompt: String(info.goalPrompt || '') };
}

function parseSteps_(raw) {
  try {
    var a = JSON.parse(String(raw || '[]'));
    if (!Array.isArray(a)) return [];
    return a.slice(0, GOAL_STEP_MAX).map(function (x) { return { t: String(x.t || ''), d: !!x.d }; });
  } catch (e) { return []; }
}

function goalOut_(g) {
  return {
    id: g.id, period: String(g.period), periodType: String(g.periodType || 'month'), goal: String(g.goal || ''), steps: parseSteps_(g.steps),
    status: String(g.status || 'doing'), reflection: String(g.reflection || ''), rating: Number(g.rating) || 0,
    teacherComment: String(g.teacherComment || ''), stamp: String(g.stamp || '')
  };
}

function myGoalRows_(acc) {
  return readTable_(classDb_(), 'goals').filter(function (g) { return String(g.studentId) === String(acc.studentId); });
}

/** 학생: 지금 기간의 내 목표와 지난 목표 */
function myGoals(token) {
  var acc = requireStudent_(token);
  grNeed_('goals', '나의 목표');
  return myGoals_(acc);
}
function myGoals_(acc) {
  var st = goalSetting_();
  var mine = myGoalRows_(acc).map(goalOut_);
  var cur = mine.filter(function (g) { return g.period === st.period && g.periodType === st.type; })[0] || null;
  var past = mine.filter(function (g) { return g !== cur; }).reverse().slice(0, 6);
  return { setting: st, current: cur, past: past };
}

function cleanSteps_(steps) {
  return (Array.isArray(steps) ? steps : []).map(function (x) { return typeof x === 'string' ? { t: x } : (x || {}); })
    .map(function (x) { return { t: shortText_(x.t, 60), d: !!x.d }; })
    .filter(function (x) { return x.t; }).slice(0, GOAL_STEP_MAX);
}

/** 학생: 목표 정하기·고치기 (같은 기간에는 한 줄만) */
function saveMyGoal(token, goal, steps) {
  var acc = requireStudent_(token);
  grNeed_('goals', '나의 목표');
  goal = requireText_(goal, 100, '목표');
  var list = cleanSteps_(steps);
  var st = goalSetting_();
  upsert_(classDb_(), 'goals', function (g) { return String(g.studentId) === String(acc.studentId) && String(g.period) === st.period && String(g.periodType || 'month') === st.type; },
    function (old) {
      if (old && String(old.status) === 'done') throw new Error('이미 돌아보기를 마친 목표예요.');
      if (old) {
        // 이미 체크한 실천은 글이 같으면 그대로 둬요.
        var before = parseSteps_(old.steps);
        list.forEach(function (x) { var o = before.filter(function (b) { return b.t === x.t; })[0]; if (o) x.d = o.d; });
        return { goal: goal, steps: JSON.stringify(list) };
      }
      return { studentId: String(acc.studentId), period: st.period, periodType: st.type, goal: goal, steps: JSON.stringify(list), status: 'doing', reflection: '', rating: '', teacherComment: '', stamp: '' };
    });
  return myGoals_(acc);
}

function ownGoal_(acc, id) {
  var g = myGoalRows_(acc).filter(function (x) { return x.id === id; })[0];
  if (!g) throw new Error('목표를 찾지 못했어요.');
  return g;
}

/** 학생: 작은 실천 체크 */
function toggleGoalStep(token, goalId, index, on) {
  var acc = requireStudent_(token);
  grNeed_('goals', '나의 목표');
  withLock_(function () {
    forget_(classDb_(), 'goals');
    var g = ownGoal_(acc, goalId);
    var steps = parseSteps_(g.steps);
    var i = Number(index);
    if (!(i >= 0 && i < steps.length)) throw new Error('실천을 찾지 못했어요.');
    steps[i].d = on === undefined ? !steps[i].d : !!on;
    updateRecord_(classDb_(), 'goals', g.id, { steps: JSON.stringify(steps) });
  });
  return myGoals_(acc);
}

/** 학생: 돌아보기 (스스로 평가 1~3) */
function reflectGoal(token, goalId, reflection, rating) {
  var acc = requireStudent_(token);
  grNeed_('goals', '나의 목표');
  var g = ownGoal_(acc, goalId);
  reflection = requireText_(reflection, 500, '돌아보기');
  var r = Math.round(Number(rating));
  if (!(r >= 1 && r <= 3)) throw new Error('얼마나 잘했는지 골라 주세요.');
  updateRecord_(classDb_(), 'goals', g.id, { reflection: reflection, rating: r, status: 'done' });
  return myGoals_(acc);
}

/** 교사: 지금 기간의 학생별 목표 */
function getGoals() {
  requireTeacher_();
  var st = goalSetting_();
  var rows = readTable_(classDb_(), 'goals').map(function (g) { var o = goalOut_(g); o.studentId = String(g.studentId); return o; });
  var cur = {};
  rows.forEach(function (g) { if (g.period === st.period && g.periodType === st.type) cur[g.studentId] = g; });
  var count = {};
  rows.forEach(function (g) { if (g.status === 'done') count[g.studentId] = (count[g.studentId] || 0) + 1; });
  var students = rosterList_().map(function (r) {
    return { key: r.key, number: r.number, name: r.name, hasAccount: !!r.studentId, goal: cur[r.key] || null, doneCount: count[r.key] || 0 };
  });
  return {
    setting: st, types: GOAL_TYPES, stamps: GOAL_STAMPS, students: students,
    counts: { set: students.filter(function (s) { return s.goal; }).length, reflected: students.filter(function (s) { return s.goal && s.goal.status === 'done'; }).length, total: students.length }
  };
}

/** 교사: 목표 기간과 안내 질문 */
function setGoalPeriod(type, prompt) {
  requireTeacher_();
  if (!GOAL_TYPES[type]) throw new Error('기간을 골라 주세요.');
  withLock_(function () {
    setKeyValue_(classDb_(), 'classSettings', 'goalPeriodType', type, '목표 기간 (week / month / term)');
    setKeyValue_(classDb_(), 'classSettings', 'goalPrompt', shortText_(prompt, 200), '목표 안내 질문');
  });
  return getGoals();
}

/** 교사: 응원 한마디와 도장 */
function commentGoal(goalId, comment, stamp) {
  requireTeacher_();
  stamp = String(stamp || '');
  if (stamp && GOAL_STAMPS.indexOf(stamp) < 0) throw new Error('도장을 다시 골라 주세요.');
  updateRecord_(classDb_(), 'goals', goalId, { teacherComment: shortText_(comment, 300), stamp: stamp });
  return getGoals();
}

/* ---------- 독서 기록 ---------- */

function bookOut_(b) {
  return { id: b.id, title: String(b.title || ''), author: String(b.author || ''), date: fmtDate_(b.date), rating: Number(b.rating) || 0, oneLine: String(b.oneLine || ''), teacherComment: String(b.teacherComment || '') };
}
function milestoneInfo_(n) {
  var reached = READING_MILESTONES.filter(function (m) { return n >= m; });
  var next = READING_MILESTONES.filter(function (m) { return n < m; })[0] || null;
  return { reached: reached, next: next, toNext: next ? next - n : 0 };
}

function myReading_(acc) {
  var all = readTable_(classDb_(), 'readingLogs');
  var mine = all.filter(function (b) { return String(b.studentId) === String(acc.studentId); }).map(bookOut_)
    .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  var m = milestoneInfo_(mine.length);
  return { books: mine, count: mine.length, reached: m.reached, next: m.next, toNext: m.toNext, milestones: READING_MILESTONES, classTotal: all.length };
}

/** 학생: 내 독서 기록 (반 전체는 권수만) */
function myReading(token) {
  var acc = requireStudent_(token);
  grNeed_('reading', '독서 기록');
  return myReading_(acc);
}

/** 학생: 읽은 책 적기 (같은 책·같은 날은 한 줄만) */
function addBook(token, title, author, date, rating, oneLine) {
  var acc = requireStudent_(token);
  grNeed_('reading', '독서 기록');
  title = requireText_(title, 100, '책 제목');
  date = isoDate_(date, '다 읽은 날') || todayStr_();
  if (date > todayStr_()) throw new Error('다 읽은 날은 오늘이나 그 전이어야 해요.');
  var r = Math.round(Number(rating));
  if (!(r >= 1 && r <= 5)) r = '';
  var rec = { author: shortText_(author, 50), rating: r, oneLine: shortText_(oneLine, 150) };
  upsert_(classDb_(), 'readingLogs', function (b) { return String(b.studentId) === String(acc.studentId) && String(b.title) === title && fmtDate_(b.date) === date; },
    function (old) { return old ? rec : Object.assign({ studentId: String(acc.studentId), title: title, date: date, teacherComment: '' }, rec); });
  return myReading_(acc);
}

/** 학생: 잘못 적은 책 지우기 (내 것만) */
function deleteMyBook(token, id) {
  var acc = requireStudent_(token);
  grNeed_('reading', '독서 기록');
  var b = readTable_(classDb_(), 'readingLogs').filter(function (x) { return x.id === id && String(x.studentId) === String(acc.studentId); })[0];
  if (!b) throw new Error('기록을 찾지 못했어요.');
  deleteRecord_(classDb_(), 'readingLogs', id);
  return myReading_(acc);
}

/** 교사: 학생별 권수와 최근 기록 */
function getReading() {
  requireTeacher_();
  var all = readTable_(classDb_(), 'readingLogs');
  var month = todayStr_().slice(0, 7);
  var by = {};
  all.forEach(function (b) {
    var k = String(b.studentId), o = by[k] = by[k] || { count: 0, month: 0, last: '' };
    var d = fmtDate_(b.date);
    o.count++; if (d.slice(0, 7) === month) o.month++; if (d > o.last) o.last = d;
  });
  var names = nameMap_();
  var recent = all.map(function (b) { var o = bookOut_(b); o.studentId = String(b.studentId); return o; })
    .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }).slice(0, 40);
  return {
    classTotal: all.length, milestones: READING_MILESTONES,
    students: rosterList_().map(function (r) { var o = by[r.key] || { count: 0, month: 0, last: '' }; return { key: r.key, number: r.number, name: r.name, count: o.count, month: o.month, last: o.last }; }),
    recent: withName_(recent, names)
  };
}

/** 교사: 한 학생의 독서 기록 전체 */
function getStudentReading(key) {
  requireTeacher_();
  return readTable_(classDb_(), 'readingLogs').filter(function (b) { return String(b.studentId) === String(key); }).map(bookOut_)
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
}

function commentBook(id, comment) {
  requireTeacher_();
  updateRecord_(classDb_(), 'readingLogs', id, { teacherComment: shortText_(comment, 300) });
  return getReading();
}

/* ---------- 꿈 카드 ---------- */

var DREAM_FIELDS = ['dream', 'why', 'likes', 'nowDo', 'roleModel'];

function dreamOut_(d) {
  var o = { id: d.id, term: String(d.term), teacherComment: String(d.teacherComment || '') };
  DREAM_FIELDS.forEach(function (f) { o[f] = String(d[f] || ''); });
  return o;
}

function myDream_(acc) {
  var term = termKey_();
  var mine = readTable_(classDb_(), 'dreamCards').filter(function (d) { return String(d.studentId) === String(acc.studentId); }).map(dreamOut_);
  return {
    term: term, termLabel: termLabel_(term),
    card: mine.filter(function (d) { return d.term === term; })[0] || null,
    past: mine.filter(function (d) { return d.term !== term; }).reverse().map(function (d) { d.termLabel = termLabel_(d.term); return d; })
  };
}

function myDream(token) {
  var acc = requireStudent_(token);
  grNeed_('dreams', '꿈 카드');
  return myDream_(acc);
}

/** 학생: 이번 학기 꿈 카드 쓰기·고치기 (학기마다 한 장) */
function saveMyDream(token, fields) {
  var acc = requireStudent_(token);
  grNeed_('dreams', '꿈 카드');
  fields = fields || {};
  var rec = {};
  DREAM_FIELDS.forEach(function (f) { rec[f] = shortText_(fields[f], 200); });
  if (!rec.dream) throw new Error('꿈을 써 주세요.');
  var term = termKey_();
  upsert_(classDb_(), 'dreamCards', function (d) { return String(d.studentId) === String(acc.studentId) && String(d.term) === term; },
    function (old) { return old ? rec : Object.assign({ studentId: String(acc.studentId), term: term, teacherComment: '' }, rec); });
  return myDream_(acc);
}

/** 교사: 이번 학기(또는 고른 학기) 꿈 카드 */
function getDreams(term) {
  requireTeacher_();
  term = /^\d{4}-[12]$/.test(String(term || '')) ? String(term) : termKey_();
  var rows = readTable_(classDb_(), 'dreamCards');
  var terms = {};
  rows.forEach(function (d) { terms[String(d.term)] = true; });
  terms[termKey_()] = true;
  var cur = {};
  rows.forEach(function (d) { if (String(d.term) === term) cur[String(d.studentId)] = dreamOut_(d); });
  return {
    term: term, termLabel: termLabel_(term),
    terms: Object.keys(terms).sort().reverse().map(function (t) { return { key: t, label: termLabel_(t) }; }),
    students: rosterList_().map(function (r) { return { key: r.key, number: r.number, name: r.name, card: cur[r.key] || null }; })
  };
}

function commentDream(id, comment, term) {
  requireTeacher_();
  updateRecord_(classDb_(), 'dreamCards', id, { teacherComment: shortText_(comment, 300) });
  return getDreams(term);
}
