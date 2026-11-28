/**
 * 담임 도우미 - 2단계 학생 지도와 기록
 * 선생님께 할 말, 갈등 해결 신청, 상담 기록, 지원 계획, 보호자 연락, 긍정 행동,
 * 위기 대응 안내, 운영 일지, 로그인 기록, 학기 말 기록 도우미, 학년 말 정리
 * 이 파일의 기록은 모두 비공개 DB에 있어요. 교사 함수는 담임만 쓸 수 있어요.
 */

/* ---------- 공통 도우미 ---------- */

/** key → {name, number} */
function nameMap_() {
  var m = {};
  rosterList_().forEach(function (r) { m[r.key] = r; });
  return m;
}

/** 친구에게 보이는 이름: 가운데 글자를 가려요 (김하늘 → 김○늘, 이도 → 이○) */
function maskName_(name) {
  var s = String(name || '');
  if (s.length <= 1) return s;
  if (s.length === 2) return s.charAt(0) + '○';
  return s.charAt(0) + new Array(s.length - 1).join('○') + s.charAt(s.length - 1);
}

/** 학생 화면에서 친구를 고를 때 쓰는 목록 (번호 + 가린 이름, 자기 제외) */
function classmates_(acc) {
  return rosterList_().filter(function (r) { return r.studentId && r.studentId !== String(acc.studentId); })
    .map(function (r) { return { key: r.key, label: r.number + '번 ' + maskName_(r.name) }; });
}

function getClassmates(token) {
  return classmates_(requireStudent_(token));
}

function withName_(list, names) {
  return list.map(function (x) {
    var r = names[String(x.studentId)];
    x.name = r ? r.name : ''; x.number = r ? r.number : 0;
    return x;
  });
}

function requireText_(text, max, what) {
  text = String(text || '').trim();
  if (!text) throw new Error((what || '내용') + '을 써 주세요.');
  if (text.length > max) throw new Error(max + '자 안으로 써 주세요.');
  return text;
}

/* ---------- 선생님께 할 말 (학생) ---------- */

/** 학생: 선생님께 할 말 보내기. 이름 없이 보내면 누가 보냈는지 남기지 않아요. */
function sendHelp(token, message, anonymous) {
  var acc = requireStudent_(token);
  message = requireText_(message, 500, '하고 싶은 말');
  var rec = { studentId: anonymous ? '' : String(acc.studentId), anonymous: !!anonymous, message: message, status: 'new', scheduledDate: '', kind: 'talk' };
  if (anonymous) { rec.createdAt = todayStr_(); rec.createdBy = 'anonymous'; }
  appendRecord_(privateDb_(), 'helpRequests', rec);
  return true;
}

/** 학생: 이름을 밝히고 보낸 것만 상태를 볼 수 있어요. */
function myHelpRequests(token) {
  var acc = requireStudent_(token);
  var STATUS = { new: '선생님이 아직 못 봤어요', seen: '선생님이 읽었어요', scheduled: '이야기 날짜가 정해졌어요', done: '이야기를 나눴어요' };
  return readTable_(privateDb_(), 'helpRequests').filter(function (h) { return String(h.studentId) === String(acc.studentId); })
    .map(function (h) { return { date: fmtDate_(h.createdAt), status: STATUS[h.status] || '', scheduledDate: fmtDate_(h.scheduledDate) }; })
    .reverse().slice(0, 5);
}

/** 학생: 갈등 해결 신청 */
function sendConflict(token, withKeys, text) {
  var acc = requireStudent_(token);
  text = requireText_(text, 500, '있었던 일');
  var valid = classmates_(acc).map(function (c) { return c.key; });
  var keys = (withKeys || []).map(String).filter(function (k) { return valid.indexOf(k) >= 0; }).slice(0, 5);
  appendRecord_(privateDb_(), 'conflicts', { studentId: String(acc.studentId), withIds: keys.join(','), text: text, status: 'new' });
  return true;
}

/* ---------- 상담함 (교사) ---------- */

function getHelpInbox() {
  requireTeacher_();
  var names = nameMap_();
  var helps = readTable_(privateDb_(), 'helpRequests').map(function (h) {
    return { id: h.id, studentId: String(h.studentId || ''), anonymous: isTrue_(h.anonymous), message: String(h.message), status: String(h.status), scheduledDate: fmtDate_(h.scheduledDate), date: fmtDate_(h.createdAt) };
  }).reverse();
  var conflicts = readTable_(privateDb_(), 'conflicts').map(function (c) {
    var w = String(c.withIds || '').split(',').filter(String).map(function (k) { return names[k] ? names[k].name : ''; }).join(', ');
    return { id: c.id, studentId: String(c.studentId), withNames: w, text: String(c.text), status: String(c.status), date: fmtDate_(c.createdAt) };
  }).reverse();
  return { helps: withName_(helps, names), conflicts: withName_(conflicts, names) };
}

/** 교사: 상태 바꾸기 (new / seen / scheduled / done), scheduled 면 상담 날짜 */
function setHelpStatus(id, status, scheduledDate) {
  requireTeacher_();
  if (['new', 'seen', 'scheduled', 'done'].indexOf(status) < 0) throw new Error('알 수 없는 상태예요.');
  updateRecord_(privateDb_(), 'helpRequests', id, { status: status, scheduledDate: scheduledDate || '' });
  return getHelpInbox();
}

function setConflictStatus(id, status) {
  requireTeacher_();
  if (['new', 'scheduled', 'done'].indexOf(status) < 0) throw new Error('알 수 없는 상태예요.');
  updateRecord_(privateDb_(), 'conflicts', id, { status: status });
  return getHelpInbox();
}

/* ---------- 상담 기록, 지원 계획, 보호자 연락, 긍정 행동 (교사) ---------- */

function rosterRowByKey_(key) {
  return readTable_(privateDb_(), 'roster').filter(function (r) { return studentKey_(r) === String(key); })[0] || null;
}

/** 교사: 상담·지원 화면 전체 */
function getCounsel() {
  requireTeacher_();
  var names = nameMap_();
  var p = privateDb_();
  var notes = readTable_(p, 'counselingNotes').map(function (n) {
    return { id: n.id, studentId: String(n.studentId), date: fmtDate_(n.date), summary: String(n.summary), agreements: String(n.agreements || ''), nextCheckDate: fmtDate_(n.nextCheckDate) };
  }).reverse();
  var plans = readTable_(p, 'supportPlans').map(function (s) {
    return { id: s.id, studentId: String(s.studentId), goal: String(s.goal), supports: String(s.supports || ''), checkDate: fmtDate_(s.checkDate), progress: String(s.progress || '') };
  });
  var contacts = readTable_(p, 'guardianContacts').map(function (g) {
    return { id: g.id, studentId: String(g.studentId), date: fmtDate_(g.date), method: String(g.method), content: String(g.content) };
  }).reverse();
  var checks = readTable_(p, 'behaviorChecks');
  var today = todayStr_();
  var from = addDays_(today, -13);
  var goals = readTable_(p, 'behaviorGoals').filter(function (g) { return isTrue_(g.active); }).map(function (g) {
    var mine = checks.filter(function (c) { return c.goalId === g.id && isTrue_(c.done); });
    return {
      id: g.id, studentId: String(g.studentId), goal: String(g.goal),
      doneToday: mine.some(function (c) { return fmtDate_(c.date) === today; }),
      twoWeeks: mine.filter(function (c) { return fmtDate_(c.date) >= from; }).length
    };
  });
  var consent = {};
  readTable_(p, 'roster').forEach(function (r) { consent[studentKey_(r)] = isTrue_(r.consentCounseling); });
  return {
    students: rosterList_().map(function (r) { return { key: r.key, number: r.number, name: r.name, counselingConsent: !!consent[r.key] }; }),
    notes: withName_(notes, names), plans: withName_(plans, names), contacts: withName_(contacts, names), goals: withName_(goals, names),
    crisis: crisisGuide_()
  };
}

/** 교사: 상담 기록 (요약만). 상담 기록 동의가 없으면 막아요. */
function addCounselingNote(key, date, summary, agreements, nextCheckDate, requestId) {
  requireTeacher_();
  var row = rosterRowByKey_(key);
  if (!row) throw new Error('명단에 없는 학생이에요.');
  if (!isTrue_(row.consentCounseling)) throw new Error('상담 기록 동의가 없는 학생이에요. 학생 관리에서 동의를 확인해 주세요.');
  summary = requireText_(summary, 2000, '주요 내용');
  appendRecord_(privateDb_(), 'counselingNotes', {
    studentId: String(key), date: date || todayStr_(), requestId: requestId || '',
    summary: summary, agreements: String(agreements || '').slice(0, 1000), nextCheckDate: nextCheckDate || ''
  });
  if (requestId) { try { updateRecord_(privateDb_(), 'helpRequests', requestId, { status: 'done' }); } catch (e) {} }
  return getCounsel();
}

function addSupportPlan(key, goal, supports, checkDate) {
  requireTeacher_();
  if (!rosterRowByKey_(key)) throw new Error('명단에 없는 학생이에요.');
  appendRecord_(privateDb_(), 'supportPlans', { studentId: String(key), goal: requireText_(goal, 300, '목표'), supports: String(supports || '').slice(0, 1000), checkDate: checkDate || '', progress: '' });
  return getCounsel();
}

/** 교사: 지원 계획 점검 (변화 기록을 날짜와 함께 덧붙이고, 다음 점검일을 정해요) */
function updateSupportPlan(id, note, nextCheckDate) {
  requireTeacher_();
  var plan = readTable_(privateDb_(), 'supportPlans').filter(function (s) { return s.id === id; })[0];
  if (!plan) throw new Error('계획을 찾지 못했어요.');
  var progress = String(plan.progress || '');
  if (String(note || '').trim()) progress += (progress ? '\n' : '') + todayStr_() + ' ' + String(note).trim();
  updateRecord_(privateDb_(), 'supportPlans', id, { progress: progress, checkDate: nextCheckDate || '' });
  return getCounsel();
}

function addGuardianContact(key, date, method, content) {
  requireTeacher_();
  if (!rosterRowByKey_(key)) throw new Error('명단에 없는 학생이에요.');
  if (['전화', '문자', '대면'].indexOf(method) < 0) method = '전화';
  appendRecord_(privateDb_(), 'guardianContacts', { studentId: String(key), date: date || todayStr_(), method: method, content: requireText_(content, 1000, '내용') });
  return getCounsel();
}

/** 교사: 긍정 행동 목표 (학생마다 하나. 새로 정하면 전 목표는 끝나요) */
function setBehaviorGoal(key, goal) {
  requireTeacher_();
  if (!rosterRowByKey_(key)) throw new Error('명단에 없는 학생이에요.');
  goal = requireText_(goal, 200, '목표 행동');
  readTable_(privateDb_(), 'behaviorGoals').forEach(function (g) {
    if (String(g.studentId) === String(key) && isTrue_(g.active)) updateRecord_(privateDb_(), 'behaviorGoals', g.id, { active: false });
  });
  appendRecord_(privateDb_(), 'behaviorGoals', { studentId: String(key), goal: goal, active: true });
  return getCounsel();
}

/** 교사: 오늘 잘했어요 체크 (한 번 더 누르면 취소) */
function toggleBehaviorCheck(goalId, praise) {
  requireTeacher_();
  var today = todayStr_();
  var c = readTable_(privateDb_(), 'behaviorChecks').filter(function (x) { return x.goalId === goalId && fmtDate_(x.date) === today; })[0];
  if (c) deleteRecord_(privateDb_(), 'behaviorChecks', c.id);
  else appendRecord_(privateDb_(), 'behaviorChecks', { goalId: goalId, date: today, done: true, praise: String(praise || '') });
  return getCounsel();
}

/* ---------- 위기 대응 안내 ---------- */

function crisisGuide_() {
  var ss = commonDbOrNull_();
  if (!ss) return [];
  try {
    return readTable_(ss, 'crisisContacts').map(function (c) { return { situation: String(c.situation), steps: String(c.steps), contact: String(c.contact) }; });
  } catch (e) { return []; }
}

/* ---------- 학급 운영 일지 ---------- */

function getTeacherJournal() {
  requireTeacher_();
  return readTable_(privateDb_(), 'teacherJournal').map(function (j) { return { id: j.id, date: fmtDate_(j.date), text: String(j.text) }; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 60);
}

/** 하루에 하나. 같은 날 다시 쓰면 고쳐요. */
function saveTeacherJournal(text) {
  requireTeacher_();
  text = requireText_(text, 2000, '오늘 돌아보기');
  var today = todayStr_();
  var j = readTable_(privateDb_(), 'teacherJournal').filter(function (x) { return fmtDate_(x.date) === today; })[0];
  if (j) updateRecord_(privateDb_(), 'teacherJournal', j.id, { text: text });
  else appendRecord_(privateDb_(), 'teacherJournal', { date: today, text: text });
  return getTeacherJournal();
}

/* ---------- 로그인 기록 (90일 보관) ---------- */

var LOGIN_LOG_DAYS = 90;

function logLogin_(studentId, result) {
  try { appendRecord_(privateDb_(), 'loginLog', { studentId: String(studentId), at: new Date(), result: result, createdBy: 'system' }); } catch (e) {}
}

function getLoginLog() {
  requireTeacher_();
  purgeOld_(privateDb_(), 'loginLog', 'at', LOGIN_LOG_DAYS);
  var names = nameMap_();
  return readTable_(privateDb_(), 'loginLog').reverse().slice(0, 200).map(function (l) {
    var r = names[String(l.studentId)];
    return { name: r ? r.name : String(l.studentId), number: r ? r.number : 0, at: l.at ? Utilities.formatDate(new Date(l.at), 'Asia/Seoul', 'M/d HH:mm') : '', result: String(l.result) };
  });
}

/** days 일보다 오래된 줄을 지워요. */
function purgeOld_(ss, tab, field, days) {
  var limit = addDays_(todayStr_(), -days);
  var rows = readTable_(ss, tab);
  var old = rows.filter(function (r) { return fmtDate_(r[field]) && fmtDate_(r[field]) < limit; });
  if (!old.length) return 0;
  withLock_(function () {
    var sh = sheet_(ss, tab);
    var values = sh.getDataRange().getValues();
    var header = values.shift();
    var j = header.indexOf(field);
    var keep = values.filter(function (r) { var d = fmtDate_(r[j]); return !d || d >= limit; });
    if (values.length) sh.getRange(2, 1, values.length, header.length).clearContent();
    if (keep.length) sh.getRange(2, 1, keep.length, header.length).setValues(keep);
  });
  forget_(ss, tab);
  return old.length;
}

/* ---------- 학기 말 기록 도우미 ---------- */

/** 학생마다 관찰 기록을 영역별로 모아요 (행동특성 작성 재료). 생기부 후보가 먼저 나와요. */
function getRecordHelper() {
  requireTeacher_();
  var obs = obsList_();
  return rosterList_().map(function (r) {
    var mine = obs.filter(function (o) { return o.key === r.key; });
    var areas = {};
    OBS_AREAS.forEach(function (a) {
      areas[a] = mine.filter(function (o) { return o.area === a; })
        .sort(function (x, y) { return (y.forRecord - x.forRecord) || (x.date < y.date ? -1 : 1); })
        .map(function (o) { return { date: o.date, text: o.text, forRecord: o.forRecord, kind: o.kind }; });
    });
    return { key: r.key, number: r.number, name: r.name, total: mine.length, areas: areas };
  });
}

/* ---------- 이번 주 할 일 ---------- */

function weekTodo_() {
  var today = todayStr_();
  var until = addDays_(today, 7);
  var names = nameMap_();
  var nm = function (k) { return names[k] ? names[k].name : ''; };
  var items = [];
  var p = privateDb_();
  if (enabled_('talk')) {
    readTable_(p, 'helpRequests').forEach(function (h) {
      var d = fmtDate_(h.scheduledDate);
      if (h.status === 'new') items.push({ date: today, kind: 'talk', text: '선생님께 할 말' + (isTrue_(h.anonymous) ? ' (이름 없음)' : ' · ' + nm(String(h.studentId))), view: 'counsel' });
      else if (h.status === 'scheduled' && d && d <= until) items.push({ date: d, kind: 'talk', text: '상담 약속 · ' + (isTrue_(h.anonymous) ? '이름 없음' : nm(String(h.studentId))), view: 'counsel' });
    });
  }
  if (enabled_('conflict')) {
    readTable_(p, 'conflicts').forEach(function (c) { if (c.status === 'new') items.push({ date: today, kind: 'talk', text: '갈등 해결 신청 · ' + nm(String(c.studentId)), view: 'counsel' }); });
  }
  if (enabled_('counsel')) {
    readTable_(p, 'counselingNotes').forEach(function (n) { var d = fmtDate_(n.nextCheckDate); if (d && d <= until) items.push({ date: d, kind: 'check', text: '상담 후속 확인 · ' + nm(String(n.studentId)), view: 'counsel' }); });
    readTable_(p, 'supportPlans').forEach(function (s) { var d = fmtDate_(s.checkDate); if (d && d <= until) items.push({ date: d, kind: 'check', text: '지원 계획 점검 · ' + nm(String(s.studentId)), view: 'counsel' }); });
  }
  if (enabled_('submit')) {
    getTasks().tasks.forEach(function (t) { if (t.dueDate && t.dueDate <= addDays_(today, 2) && t.missing.length) items.push({ date: t.dueDate, kind: 'due', text: t.title + ' 미제출 ' + t.missing.length + '명', view: 'submit' }); });
  }
  return items.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
}

/* ---------- 학년 말 정리 ---------- */

/**
 * 교사: 학급 DB와 비공개 DB를 '보관' 폴더에 통째로 복사한 다음, 시트의 기록을 비워요.
 * 되돌릴 수 없어서 confirmText 에 '학년 말 정리' 를 정확히 써야 실행돼요.
 */
function archiveYear(confirmText) {
  requireTeacher_();
  if (confirmText !== '학년 말 정리') throw new Error("확인 칸에 '학년 말 정리'를 똑같이 써 주세요.");
  var info = classInfo_();
  var label = info.year + ' ' + info.grade + '-' + info.classNo + ' 보관 ' + todayStr_();
  var folder = getOrCreateFolder_('담임 도우미 보관 (' + label + ')');
  var copies = [classDb_(), privateDb_()].map(function (ss) {
    return DriveApp.getFileById(ss.getId()).makeCopy(ss.getName() + ' - ' + label, folder).getUrl();
  });
  [classDb_(), privateDb_()].forEach(function (ss) {
    ss.getSheets().forEach(function (sh) {
      if (sh.getName() === 'classSettings') return;
      var last = sh.getLastRow();
      if (last > 1) sh.getRange(2, 1, last - 1, sh.getLastColumn()).clearContent();
      forget_(ss, sh.getName());
    });
  });
  return { copies: copies, folderName: folder.getName() };
}

/* ---------- 시간표·급식 (나이스) ---------- */

function setNeisKey(key) {
  requireTeacher_();
  key = String(key || '').trim();
  if (!/^[A-Za-z0-9]{10,64}$/.test(key)) throw new Error('인증키 모양이 맞지 않아요. 나이스 포털에서 복사한 키를 그대로 넣어 주세요.');
  props_().setProperty('NEIS_KEY', key);
  CacheService.getScriptCache().remove('neis:' + todayStr_());
  return todayTimetable_();
}

function neisReady_() {
  return !!props_().getProperty('NEIS_KEY');
}

/** 오늘 시간표와 급식. 하루 한 번만 나이스에 물어보고 6시간 기억해요. 나이스에는 학교 코드, 학년, 반, 날짜만 보내요. */
function todayTimetable_() {
  var key = props_().getProperty('NEIS_KEY');
  if (!key) return { error: '나이스 인증키가 아직 없어요.' };
  var school = schoolSettings_();
  if (!school.atptCode || !school.schoolCode) return { error: '공통 DB settings 에 교육청 코드와 학교 코드가 없어요.' };
  var today = todayStr_();
  var cache = CacheService.getScriptCache();
  var hit = cache.get('neis:' + today);
  if (hit) return JSON.parse(hit);
  var info = classInfo_();
  var ymd = today.replace(/-/g, '');
  var base = 'https://open.neis.go.kr/hub/';
  var common = '?KEY=' + encodeURIComponent(key) + '&Type=json&pIndex=1&pSize=100&ATPT_OFCDC_SC_CODE=' + encodeURIComponent(school.atptCode) + '&SD_SCHUL_CODE=' + encodeURIComponent(school.schoolCode);
  var out = { periods: [], meal: [] };
  try {
    var t = JSON.parse(UrlFetchApp.fetch(base + 'elsTimetable' + common + '&ALL_TI_YMD=' + ymd + '&GRADE=' + encodeURIComponent(info.grade) + '&CLASS_NM=' + encodeURIComponent(info.classNo), { muteHttpExceptions: true }).getContentText());
    var trow = t.elsTimetable && t.elsTimetable[1] && t.elsTimetable[1].row || [];
    out.periods = trow.map(function (r) { return { n: Number(r.PERIO), subject: String(r.ITRT_CNTNT || '').replace(/^-/, '') }; })
      .sort(function (a, b) { return a.n - b.n; });
  } catch (e) { out.timetableError = '시간표를 불러오지 못했어요.'; }
  try {
    var m = JSON.parse(UrlFetchApp.fetch(base + 'mealServiceDietInfo' + common + '&MLSV_YMD=' + ymd, { muteHttpExceptions: true }).getContentText());
    var mrow = m.mealServiceDietInfo && m.mealServiceDietInfo[1] && m.mealServiceDietInfo[1].row || [];
    var lunch = mrow.filter(function (r) { return String(r.MMEAL_SC_NM || '').indexOf('중식') >= 0; })[0] || mrow[0];
    if (lunch) out.meal = String(lunch.DDISH_NM || '').split(/<br\s*\/?>/i).map(function (d) { return d.replace(/\([\d.\s]*\)/g, '').replace(/[\d.]+$/, '').trim(); }).filter(String);
  } catch (e) { out.mealError = '급식을 불러오지 못했어요.'; }
  cache.put('neis:' + today, JSON.stringify(out), 21600);
  return out;
}

function getTimetableForTeacher() {
  requireTeacher_();
  var r = todayTimetable_();
  r.hasKey = neisReady_();
  return r;
}
