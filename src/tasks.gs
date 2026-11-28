/**
 * 담임 도우미 - 과제·준비물 제출 체크
 * 미제출 명단은 교사만 봐요. 학생은 자기 상태만 봐요.
 */

var ARCHIVE_AFTER_DAYS = 14;

function taskList_() {
  var limit = addDays_(todayStr_(), -ARCHIVE_AFTER_DAYS);
  return readTable_(classDb_(), 'tasks').map(function (t) {
    var due = fmtDate_(t.dueDate);
    return { id: t.id, title: String(t.title), type: String(t.type || 'homework'), dueDate: due, archived: isTrue_(t.archived) || (due && due < limit) };
  });
}

function submissionMap_() {
  var m = {};
  readTable_(classDb_(), 'submissions').forEach(function (s) { m[s.taskId + '|' + s.studentId] = s; });
  return m;
}

/** 교사: 진행 중인 항목과 제출 수 */
function getTasks() {
  requireTeacher_();
  var roster = rosterList_();
  var subs = submissionMap_();
  var tasks = taskList_().filter(function (t) { return !t.archived; }).map(function (t) {
    var done = roster.filter(function (r) { var s = subs[t.id + '|' + r.key]; return s && (s.status === 'done' || s.status === 'excused'); });
    t.done = done.length; t.total = roster.length;
    t.missing = roster.filter(function (r) { var s = subs[t.id + '|' + r.key]; return !s || s.status === 'missing'; }).map(function (r) { return r.name; });
    return t;
  }).sort(function (a, b) { return (a.dueDate || '9') < (b.dueDate || '9') ? -1 : 1; });
  return { tasks: tasks, often: oftenMissing_(roster, subs) };
}

/** 최근 30일 마감 항목에서 3번 이상 미제출인 학생 (교사만 봐요) */
function oftenMissing_(roster, subs) {
  var from = addDays_(todayStr_(), -30), today = todayStr_();
  var recent = taskList_().filter(function (t) { return t.dueDate && t.dueDate >= from && t.dueDate < today; });
  if (!recent.length) return [];
  return roster.map(function (r) {
    var n = recent.filter(function (t) { var s = subs[t.id + '|' + r.key]; return !s || s.status === 'missing'; }).length;
    return { key: r.key, name: r.name, count: n };
  }).filter(function (x) { return x.count >= 3; }).sort(function (a, b) { return b.count - a.count; });
}

/** 교사: 한 항목의 학생별 상태 */
function getTaskDetail(taskId) {
  requireTeacher_();
  var subs = submissionMap_();
  var task = taskList_().filter(function (t) { return t.id === taskId; })[0];
  if (!task) throw new Error('항목을 찾지 못했어요.');
  task.students = rosterList_().map(function (r) {
    var s = subs[taskId + '|' + r.key];
    return { key: r.key, number: r.number, name: r.name, status: s ? String(s.status) : 'missing', claimed: !!s && isTrue_(s.selfChecked) };
  });
  return task;
}

function addTask(title, type, dueDate) {
  requireTeacher_();
  title = String(title || '').trim();
  if (!title) throw new Error('항목 이름을 써 주세요.');
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(dueDate))) throw new Error('마감일을 다시 골라 주세요.');
  appendRecord_(classDb_(), 'tasks', { title: title, type: type === 'supply' ? 'supply' : 'homework', dueDate: dueDate || '', archived: false });
  return getTasks();
}

function archiveTask(taskId) {
  requireTeacher_();
  updateRecord_(classDb_(), 'tasks', taskId, { archived: true });
  return getTasks();
}

/** 교사: 한 학생 상태 바꾸기 (done / missing / excused) */
function setSubmission(taskId, key, status) {
  requireTeacher_();
  if (['done', 'missing', 'excused'].indexOf(status) < 0) throw new Error('알 수 없는 상태예요.');
  upsert_(classDb_(), 'submissions', function (s) { return String(s.taskId) === String(taskId) && String(s.studentId) === String(key); },
    function (old) { return old ? { status: status, checkedAt: new Date() } : { taskId: taskId, studentId: String(key), status: status, checkedAt: new Date() }; });
  return getTaskDetail(taskId);
}

/** 교사: 아직 미제출인 학생을 모두 제출로 */
function markAllDone(taskId) {
  requireTeacher_();
  var subs = submissionMap_();
  var now = new Date();
  var add = [];
  rosterList_().forEach(function (r) {
    var s = subs[taskId + '|' + r.key];
    if (!s) add.push({ taskId: taskId, studentId: r.key, status: 'done', checkedAt: now });
    else if (s.status === 'missing') updateRecord_(classDb_(), 'submissions', s.id, { status: 'done', checkedAt: now });
  });
  appendRecords_(classDb_(), 'submissions', add);
  return getTaskDetail(taskId);
}

/** 학생: 내 과제 (자기 상태만) */
function myTasks_(acc) {
  var subs = submissionMap_();
  return taskList_().filter(function (t) { return !t.archived; }).map(function (t) {
    var s = subs[t.id + '|' + acc.studentId];
    return { id: t.id, title: t.title, type: t.type, dueDate: t.dueDate, status: s ? String(s.status) : 'missing', claimed: !!s && isTrue_(s.selfChecked) };
  }).sort(function (a, b) { return (a.dueDate || '9') < (b.dueDate || '9') ? -1 : 1; });
}

function myTasks(token) {
  var acc = requireStudent_(token);
  if (!enabled_('submit')) return [];
  return myTasks_(acc);
}

/** 학생: "챙겼어요" 표시 (선생님이 확인하기 전까지는 제출이 아니라 표시만이에요) */
function claimTask(token, taskId, on) {
  var acc = requireStudent_(token);
  if (!enabled_('submit')) throw new Error('지금은 과제 체크를 쓰지 않아요.');
  var t = taskList_().filter(function (x) { return x.id === taskId && !x.archived; })[0];
  if (!t) throw new Error('항목을 찾지 못했어요.');
  upsert_(classDb_(), 'submissions', function (s) { return String(s.taskId) === String(taskId) && String(s.studentId) === String(acc.studentId); },
    function (old) { return old ? { selfChecked: on !== false } : { taskId: taskId, studentId: String(acc.studentId), status: 'missing', selfChecked: on !== false }; });
  return myTasks_(acc);
}
