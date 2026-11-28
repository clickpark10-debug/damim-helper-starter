/**
 * 담임 도우미 - 학급 달력
 * 학교 일정(공통 DB, 읽기 전용) + 학급 일정 + 과제 마감을 한 달력에 보여요.
 */

function schoolEvents_(forStudents) {
  var ss = commonDbOrNull_();
  if (!ss) return [];
  var grade = String(classInfo_().grade);
  try {
    return readTable_(ss, 'schoolEvents').filter(function (e) {
      var g = String(e.grades || 'all').replace(/\s/g, '');
      var forGrade = g === '' || g === 'all' || g.split(',').indexOf(grade) >= 0;
      return forGrade && (!forStudents || isTrue_(e.showStudents) || e.showStudents === '');
    }).map(function (e) {
      return { id: e.id, date: fmtDate_(e.date), endDate: fmtDate_(e.endDate), title: String(e.title), kind: 'school', editable: false };
    });
  } catch (err) { return []; }
}

function classEvents_(forStudents) {
  return readTable_(classDb_(), 'classEvents').filter(function (e) {
    return !forStudents || isTrue_(e.showStudents);
  }).map(function (e) {
    return { id: e.id, date: fmtDate_(e.date), endDate: '', title: String(e.title), kind: e.type === 'due' ? 'due' : 'class', editable: true, showStudents: isTrue_(e.showStudents) };
  });
}

function taskDueEvents_() {
  return readTable_(classDb_(), 'tasks').filter(function (t) { return t.dueDate && !isTrue_(t.archived); }).map(function (t) {
    return { id: t.id, date: fmtDate_(t.dueDate), endDate: '', title: String(t.title) + ' 마감', kind: 'due', editable: false };
  });
}

function eventsBetween_(list, from, to) {
  return list.filter(function (e) { var end = e.endDate || e.date; return e.date <= to && end >= from; })
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
}

function monthRange_(month) {
  var m = /^\d{4}-\d{2}$/.test(String(month)) ? String(month) : todayStr_().slice(0, 7);
  var y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
  var last = new Date(y, mo, 0).getDate();
  return { month: m, from: m + '-01', to: m + '-' + ('0' + last).slice(-2) };
}

/** 교사: 한 달 일정 (month = 'yyyy-MM') */
function getCalendar(month) {
  requireTeacher_();
  var r = monthRange_(month);
  r.events = eventsBetween_(schoolEvents_(false).concat(classEvents_(false), taskDueEvents_()), r.from, r.to);
  return r;
}

/** 교사: 학급 일정 추가 */
function addClassEvent(date, title, type, showStudents) {
  requireTeacher_();
  title = String(title || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('날짜를 골라 주세요.');
  if (!title) throw new Error('일정 내용을 써 주세요.');
  appendRecord_(classDb_(), 'classEvents', { date: date, title: title, type: type === 'due' ? 'due' : 'class', showStudents: showStudents !== false, showParents: false });
  return getCalendar(String(date).slice(0, 7));
}

function deleteClassEvent(id, month) {
  requireTeacher_();
  deleteRecord_(classDb_(), 'classEvents', id);
  return getCalendar(month);
}

/** 오늘부터 days 일 동안의 일정 */
function upcomingEvents_(forStudents, days) {
  var today = todayStr_();
  return eventsBetween_(schoolEvents_(forStudents).concat(classEvents_(forStudents), taskDueEvents_()), today, addDays_(today, days));
}

/** 학생: 한 달 일정 (학생에게 보이기로 한 것만) */
function myCalendar(token, month) {
  requireStudent_(token);
  var r = monthRange_(month);
  r.events = eventsBetween_(schoolEvents_(true).concat(classEvents_(true), taskDueEvents_()), r.from, r.to);
  return r;
}
