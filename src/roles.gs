/**
 * 담임 도우미 - 1인 1역
 * 역할 자리(seat)를 번호순 학생에게 나눠 주고, 교대할 때마다 한 칸씩 밀어요.
 * 교대 주기(1주/2주/한 달)마다 월요일 아침 7시에 자동으로 교대해요.
 */

var DEFAULT_ROLES = ['칠판 정리', '우유 배달', '분리수거', '화분 물 주기', '창문 열기', '책장 정리', '급식 도우미', '불 끄기', '알림장 확인', '체육 도구', '학급 문고', '신발장 정리'];

function roleSettings_() {
  var info = classInfo_();
  return {
    weeks: Number(info.rotationWeeks) || 2,
    offset: Number(info.roleOffset) || 0,
    start: fmtDate_(info.roleStartDate) || todayStr_()
  };
}

function roleList_() {
  return readTable_(classDb_(), 'roles').map(function (r) {
    return { id: r.id, name: String(r.name), seats: Math.max(1, Number(r.seats) || 1), order: Number(r.order) || 0, description: String(r.description || '') };
  }).sort(function (a, b) { return a.order - b.order; });
}

/** offset 기준으로 역할마다 맡은 학생 key 목록 */
function assignment_(roles, students, offset) {
  var seats = [];
  roles.forEach(function (r) { for (var i = 0; i < r.seats; i++) seats.push(r); });
  var out = roles.map(function (r) { return { roleId: r.id, name: r.name, description: r.description, keys: [] }; });
  if (!students.length) return out;
  seats.forEach(function (r, j) {
    var s = students[(j + offset) % students.length];
    out.filter(function (o) { return o.roleId === r.id; })[0].keys.push(s.key);
  });
  return out;
}

function todayChecks_() {
  var today = todayStr_();
  var m = {};
  readTable_(classDb_(), 'roleChecks').forEach(function (c) { if (fmtDate_(c.date) === today && isTrue_(c.done)) m[String(c.studentId)] = true; });
  return m;
}

function autoTrigger_() {
  return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'autoRotateRoles'; })[0] || null;
}

/** 교사: 1인 1역 전체 */
function getRoles() {
  requireTeacher_();
  var st = roleSettings_();
  var roles = roleList_();
  var students = rosterList_();
  var names = {}; students.forEach(function (s) { names[s.key] = s; });
  var checks = todayChecks_();
  function view(list) {
    return list.map(function (a) {
      return { roleId: a.roleId, name: a.name, description: a.description, students: a.keys.map(function (k) { return { key: k, name: names[k].name, number: names[k].number, done: !!checks[k] }; }) };
    });
  }
  var seatCount = roles.reduce(function (n, r) { return n + r.seats; }, 0);
  return {
    roles: roles, weeks: st.weeks, periodStart: st.start, nextDate: addDays_(st.start, st.weeks * 7),
    autoOn: !!autoTrigger_(), seatCount: seatCount, studentCount: students.length,
    current: view(assignment_(roles, students, st.offset)),
    next: view(assignment_(roles, students, st.offset + 1))
  };
}

/** 교사: 역할 목록 저장 [{name, seats, description}] */
function saveRoles(list) {
  requireTeacher_();
  list = (list || []).filter(function (r) { return String(r.name || '').trim(); });
  if (!list.length) throw new Error('역할을 하나 이상 넣어 주세요.');
  var ss = classDb_();
  roleList_().forEach(function (r) { deleteRecord_(ss, 'roles', r.id); });
  appendRecords_(ss, 'roles', list.map(function (r, i) {
    return { name: String(r.name).trim(), seats: Math.max(1, Math.min(10, Number(r.seats) || 1)), order: i + 1, description: String(r.description || '').trim() };
  }));
  return getRoles();
}

function addDefaultRoles() {
  return saveRoles(DEFAULT_ROLES.map(function (n) { return { name: n, seats: 1 }; }));
}

/** 교사: 지금 교대하기 */
function rotateRoles() {
  requireTeacher_();
  rotate_();
  return getRoles();
}

function rotate_() {
  var st = roleSettings_();
  var ss = classDb_();
  var today = todayStr_();
  setKeyValue_(ss, 'classSettings', 'roleOffset', st.offset + 1, '1인 1역 교대 위치');
  setKeyValue_(ss, 'classSettings', 'roleStartDate', today, '지금 역할 시작일');
  var rows = [];
  assignment_(roleList_(), rosterList_(), st.offset + 1).forEach(function (a) {
    a.keys.forEach(function (k) { rows.push({ startDate: today, roleId: a.roleId, studentId: k, substituteId: '' }); });
  });
  appendRecords_(ss, 'roleAssignments', rows);
}

/** 교사: 교대 주기와 자동 교대 켜고 끄기 */
function setRoleRotation(weeks, auto) {
  requireTeacher_();
  weeks = [1, 2, 4].indexOf(Number(weeks)) >= 0 ? Number(weeks) : 2;
  setKeyValue_(classDb_(), 'classSettings', 'rotationWeeks', weeks, '1인 1역 교대 주기(주)');
  var t = autoTrigger_();
  if (auto && !t) ScriptApp.newTrigger('autoRotateRoles').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(7).inTimezone('Asia/Seoul').create();
  if (!auto && t) ScriptApp.deleteTrigger(t);
  return getRoles();
}

/** 자동 교대 (월요일 아침 트리거가 불러요. 주기가 지났을 때만 교대해요) */
function autoRotateRoles(e) {
  // 트리거가 부를 때는 로그인한 사람이 없어서, 트리거 번호로 확인해요. 그 밖에는 담임만.
  var t = autoTrigger_();
  if (!(e && e.triggerUid && t && String(e.triggerUid) === String(t.getUniqueId()))) requireTeacher_();
  else ACTOR_ = 'trigger';
  var st = roleSettings_();
  if (todayStr_() >= addDays_(st.start, st.weeks * 7 - 1)) rotate_();
}

/** 학생: 내 역할 */
function myRole_(acc) {
  var st = roleSettings_();
  var key = String(acc.studentId);
  var mine = assignment_(roleList_(), rosterList_(), st.offset).filter(function (a) { return a.keys.indexOf(key) >= 0; });
  if (!mine.length) return null;
  return { roleId: mine[0].roleId, name: mine.map(function (a) { return a.name; }).join(', '), description: mine[0].description, done: !!todayChecks_()[key], nextDate: addDays_(st.start, st.weeks * 7) };
}

/** 학생: 오늘 했어요 */
function checkRoleDone(token) {
  var acc = requireStudent_(token);
  var role = myRole_(acc);
  if (!role) throw new Error('맡은 역할이 없어요.');
  var today = todayStr_();
  if (!role.done) upsert_(classDb_(), 'roleChecks', function (c) { return fmtDate_(c.date) === today && String(c.studentId) === String(acc.studentId); },
    function (old) { return old ? null : { date: today, studentId: String(acc.studentId), roleId: role.roleId, done: true }; });
  role.done = true;
  // 학급 화폐: 선생님이 하루 수당을 정했으면 하루에 한 번 통장에 넣어요 (life.gs). 새로 들어간 금액만 paid 로 알려 줘요.
  role.paid = payRoleDaily_(acc);
  if (role.paid) role.paidLabel = role.paid + lifeSet_().unit;
  return role;
}
