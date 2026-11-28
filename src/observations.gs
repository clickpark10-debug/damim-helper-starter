/**
 * 담임 도우미 - 발표 기록, 관찰 누가기록, 학생 상세 카드 (담임만)
 * 관찰 기록은 비공개 DB에 저장해요.
 */

var OBS_KINDS = ['praise', 'observe', 'watch'];
var OBS_AREAS = ['학습', '생활', '교우관계', '진로'];

/* ---------- 발표자 뽑기 ---------- */

function getPickerStudents() {
  requireTeacher_();
  return rosterList_().map(function (r) { return { key: r.key, number: r.number, name: r.name }; });
}

function recordTalk(key) {
  requireTeacher_();
  if (!rosterList_().some(function (r) { return r.key === String(key); })) throw new Error('명단에 없는 학생이에요.');
  appendRecord_(classDb_(), 'talks', { at: new Date(), studentId: String(key), subject: '' });
  return true;
}

/* ---------- 관찰 누가기록 ---------- */

function addObservation(key, kind, area, text, forRecord) {
  requireTeacher_();
  text = String(text || '').trim();
  if (!text) throw new Error('내용을 써 주세요.');
  if (OBS_KINDS.indexOf(kind) < 0) kind = 'observe';
  if (OBS_AREAS.indexOf(area) < 0) area = '생활';
  var r = rosterList_().filter(function (x) { return x.key === String(key); })[0];
  if (!r) throw new Error('명단에 없는 학생이에요.');
  appendRecord_(privateDb_(), 'observations', { studentId: r.key, date: todayStr_(), kind: kind, area: area, text: text, forRecord: !!forRecord });
  return getObservations();
}

function deleteObservation(id) {
  requireTeacher_();
  deleteRecord_(privateDb_(), 'observations', id);
  return getObservations();
}

function obsList_() {
  return readTable_(privateDb_(), 'observations').map(function (o) {
    return { id: o.id, key: String(o.studentId), date: fmtDate_(o.date), kind: String(o.kind), area: String(o.area), text: String(o.text), forRecord: isTrue_(o.forRecord) };
  }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
}

function obsStats_(obs, roster) {
  var month = todayStr_().slice(0, 7);
  var thisMonth = obs.filter(function (o) { return o.date.slice(0, 7) === month; });
  var seen = {}; thisMonth.forEach(function (o) { seen[o.key] = true; });
  return { monthCount: thisMonth.length, noRecord: roster.filter(function (r) { return !seen[r.key]; }).map(function (r) { return { key: r.key, number: r.number, name: r.name }; }) };
}

/** 교사: 최근 기록 100개와 이번 달 현황 */
function getObservations() {
  requireTeacher_();
  var roster = rosterList_();
  var names = {}; roster.forEach(function (r) { names[r.key] = r; });
  var obs = obsList_();
  return {
    students: roster.map(function (r) { return { key: r.key, number: r.number, name: r.name }; }),
    items: obs.slice(0, 100).map(function (o) { var r = names[o.key] || { name: '(명단에 없음)', number: 0 }; o.name = r.name; o.number = r.number; return o; }),
    stats: obsStats_(obs, roster)
  };
}

/** 교사: 학생 상세 카드 */
function getStudentCard(key) {
  requireTeacher_();
  key = String(key);
  var row = readTable_(privateDb_(), 'roster').filter(function (r) { return studentKey_(r) === key; })[0];
  if (!row) throw new Error('명단에 없는 학생이에요.');
  var tasks = taskList_().filter(function (t) { return !t.archived; });
  var subs = submissionMap_();
  var done = tasks.filter(function (t) { var s = subs[t.id + '|' + key]; return s && (s.status === 'done' || s.status === 'excused'); }).length;
  var st = roleSettings_();
  var role = assignment_(roleList_(), rosterList_(), st.offset).filter(function (a) { return a.keys.indexOf(key) >= 0; }).map(function (a) { return a.name; }).join(', ');
  var talks = readTable_(classDb_(), 'talks').filter(function (t) { return String(t.studentId) === key; }).length;
  var acc = row.studentId ? findAccount_(row.studentId) : null;
  return {
    key: key, number: Number(row.number), name: String(row.name),
    consents: { basic: isTrue_(row.consentBasic), counseling: isTrue_(row.consentCounseling), photo: isTrue_(row.consentPhoto) },
    submitRate: tasks.length ? Math.round(done / tasks.length * 100) + '%' : '-',
    role: role || '-', talks: talks,
    lastLogin: acc && acc.lastLoginAt ? Utilities.formatDate(new Date(acc.lastLoginAt), 'Asia/Seoul', 'M/d') : '-',
    observations: obsList_().filter(function (o) { return o.key === key; }),
    extra: cardExtra_(key, isTrue_(row.consentCounseling))
  };
}

/** 교사: 관찰 기록을 새 시트로 내보내기 (학생 번호순, 학기 말 행동특성 작성 재료) */
function exportObservations() {
  requireTeacher_();
  var roster = rosterList_();
  var names = {}; roster.forEach(function (r) { names[r.key] = r; });
  var KIND = { praise: '칭찬', observe: '관찰', watch: '살펴보기' };
  var rows = obsList_().map(function (o) {
    var r = names[o.key] || { number: 0, name: '(명단에 없음)' };
    return [r.number, r.name, o.date, KIND[o.kind] || o.kind, o.area, o.text, o.forRecord ? '예' : ''];
  }).sort(function (a, b) { return (a[0] - b[0]) || (a[2] < b[2] ? -1 : 1); });
  var ss = SpreadsheetApp.create('관찰 기록 내보내기 ' + todayStr_());
  var sh = ss.getSheets()[0];
  var header = ['번호', '이름', '날짜', '종류', '영역', '내용', '생기부 후보'];
  sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold').setBackground('#ECEDFB');
  if (rows.length) sh.getRange(2, 1, rows.length, header.length).setValues(rows.map(function (r) { return r.map(cell_); }));
  sh.setFrozenRows(1);
  var folderId = props_().getProperty('FOLDER_ID');
  if (folderId) { try { DriveApp.getFileById(ss.getId()).moveTo(DriveApp.getFolderById(folderId)); } catch (e) {} }
  return { url: ss.getUrl(), count: rows.length };
}

/** 학생 카드에 붙는 2단계 정보 (켜진 기능만) */
function cardExtra_(key, counselingOk) {
  var x = {};
  var p = privateDb_();
  if (enabled_('mood')) {
    x.moods = readTable_(p, 'moodChecks').filter(function (m) { return String(m.studentId) === key; })
      .map(function (m) { return { date: fmtDate_(m.date), weather: Number(m.weather), reason: String(m.reason || '') }; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(-14);
  }
  if (enabled_('counsel')) {
    x.counselingOk = counselingOk;
    x.notes = counselingOk ? readTable_(p, 'counselingNotes').filter(function (n) { return String(n.studentId) === key; })
      .map(function (n) { return { date: fmtDate_(n.date), summary: String(n.summary), nextCheckDate: fmtDate_(n.nextCheckDate) }; }).reverse() : [];
    x.plans = readTable_(p, 'supportPlans').filter(function (s) { return String(s.studentId) === key; }).map(function (s) { return { goal: String(s.goal), checkDate: fmtDate_(s.checkDate) }; });
    x.contacts = readTable_(p, 'guardianContacts').filter(function (g) { return String(g.studentId) === key; }).map(function (g) { return { date: fmtDate_(g.date), method: String(g.method), content: String(g.content) }; }).reverse().slice(0, 5);
    var goal = readTable_(p, 'behaviorGoals').filter(function (g) { return String(g.studentId) === key && isTrue_(g.active); })[0];
    x.behavior = goal ? String(goal.goal) : '';
  }
  if (enabled_('journal')) x.journals = readTable_(p, 'journals').filter(function (j) { return String(j.studentId) === key; }).map(function (j) { return { date: fmtDate_(j.date), text: String(j.text) }; }).reverse().slice(0, 5);
  return x;
}
