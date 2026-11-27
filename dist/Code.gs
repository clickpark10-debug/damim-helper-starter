/**
 * 담임 도우미 - 서버 코드 (자동으로 합친 파일이에요. 고치지 말고 src 폴더를 고친 뒤 다시 합쳐요)
 */

// ==================== Code.gs ====================
/**
 * 담임 도우미 - 웹앱 시작점
 * 화면은 Index.html 하나이고, 교사/학생에 따라 다른 화면을 그려요.
 */
var APP_NAME = '담임 도우미';

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  t.previewStudent = (e && e.parameter && e.parameter.view === 'student') ? 'true' : 'false';
  return t.evaluate()
    .setTitle(APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** HTML 파일 안에 다른 HTML 파일(스타일, 스크립트)을 넣을 때 써요. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/** 화면을 처음 열 때 필요한 정보를 한 번에 보내요. */
function getBoot(previewStudent) {
  var me = whoAmI_();
  if (me.role === 'unknown') return { role: 'unknown', email: me.email, appName: APP_NAME };

  var cls = me.cls;
  var settings = getSettingsMap_();
  var boot = {
    appName: APP_NAME,
    email: me.email,
    today: todayStr_(),
    appUrl: ScriptApp.getService().getUrl(),
    classLabel: cls ? cls.grade + '학년 ' + cls.classNo + '반' : '',
    modules: parseModules_(cls),
    studentMode: cls ? (cls.studentMode || 'upper') : 'upper',
    links: { math: settings.mathUrl || '', geulbom: settings.geulbomUrl || '' }
  };

  if (me.role === 'teacher' && previewStudent) {
    boot.role = 'student';
    boot.preview = true;
    boot.student = { name: '미리보기', number: 0 };
    return boot;
  }
  if (me.role === 'teacher') {
    boot.role = 'teacher';
    boot.teacher = { name: me.teacher.name, isAdmin: me.teacher.role === 'admin' };
    boot.hasClass = !!cls;
    boot.hideNames = getHideNames_(me.email);
    return boot;
  }
  boot.role = 'student';
  boot.student = { name: me.student.name, number: me.student.number };
  return boot;
}

// ==================== auth.gs ====================
/**
 * 담임 도우미 - 로그인한 사람 확인과 권한 검사
 * 권한 검사는 항상 여기(서버)에서 해요. 브라우저에서 온 값은 믿지 않아요.
 */

function myEmail_() {
  return String(Session.getActiveUser().getEmail() || '').toLowerCase();
}

/** 접속한 사람이 교사인지, 학생인지, 등록 안 된 사람인지 알려줘요. */
function whoAmI_() {
  var email = myEmail_();
  if (!email) return { role: 'unknown', email: '' };

  var teacher = readTable_(commonDb_(), 'teachers').filter(function (t) {
    return String(t.email).toLowerCase() === email && t.active !== false;
  })[0];
  if (teacher) {
    return { role: 'teacher', email: email, teacher: teacher, cls: teacher.classId ? getClass_(teacher.classId) : null };
  }

  var found = findStudent_(email);
  if (found) return { role: 'student', email: email, student: found.student, cls: found.cls };

  return { role: 'unknown', email: email };
}

/** 학생 계정이 어느 반인지 찾아요. 한 번 찾으면 6시간 기억해요. */
function findStudent_(email) {
  var cache = CacheService.getScriptCache();
  var key = 'stu:' + email;
  var classes = readTable_(commonDb_(), 'classes');
  var cachedClassId = cache.get(key);
  var list = cachedClassId
    ? classes.filter(function (c) { return String(c.classId) === cachedClassId; })
    : classes;
  for (var i = 0; i < list.length; i++) {
    var c = list[i];
    if (!c.classDbId) continue;
    var st = readTable_(SpreadsheetApp.openById(c.classDbId), 'students').filter(function (s) {
      return String(s.email).toLowerCase() === email && s.status !== 'moved';
    })[0];
    if (st) {
      cache.put(key, String(c.classId), 21600);
      return { student: st, cls: c };
    }
  }
  if (cachedClassId) { cache.remove(key); return findStudent_(email); }
  return null;
}

function requireTeacher_() {
  var me = whoAmI_();
  if (me.role !== 'teacher') throw new Error('선생님만 할 수 있어요.');
  return me;
}

/** 우리 반 담임만 통과해요. */
function requireHomeroom_() {
  var me = requireTeacher_();
  if (!me.cls) throw new Error('담임 학급이 정해져 있지 않아요. 관리자에게 학급 배정을 요청해 주세요.');
  if (String(me.cls.homeroomEmail).toLowerCase() !== me.email) throw new Error('이 학급의 담임 선생님만 할 수 있어요.');
  return me;
}

// ==================== db.gs ====================
/**
 * 담임 도우미 - 시트 읽고 쓰기 공통 함수
 * 모든 탭은 1행이 머리글이고, 첫 열은 id 예요.
 */

function commonDb_() {
  var id = PropertiesService.getScriptProperties().getProperty('COMMON_DB_ID');
  if (!id) throw new Error('아직 설치가 안 됐어요. setup.gs 의 setupAll 을 먼저 실행해 주세요.');
  return SpreadsheetApp.openById(id);
}

function sheet_(ss, tab) {
  var sh = ss.getSheetByName(tab);
  if (!sh) throw new Error('"' + tab + '" 탭을 찾을 수 없어요. 탭 이름을 바꾸지 않았는지 확인해 주세요.');
  return sh;
}

/** 탭 전체를 [{열이름: 값}] 목록으로 읽어요. _row 는 시트의 행 번호예요. */
function readTable_(ss, tab) {
  var values = sheet_(ss, tab).getDataRange().getValues();
  var header = values.shift();
  var out = [];
  values.forEach(function (r, i) {
    if (r.join('') === '') return;
    var o = { _row: i + 2 };
    header.forEach(function (k, j) { o[k] = r[j]; });
    out.push(o);
  });
  return out;
}

/** 한 줄을 추가해요. id, createdAt, createdBy 는 자동으로 채워요. */
function appendRecord_(ss, tab, obj) {
  return withLock_(function () {
    var sh = sheet_(ss, tab);
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    obj.id = obj.id || newId_(tab);
    obj.createdAt = new Date();
    obj.createdBy = obj.createdBy || Session.getActiveUser().getEmail();
    sh.appendRow(header.map(function (k) { return obj[k] === undefined || obj[k] === null ? '' : obj[k]; }));
    return obj;
  });
}

/** id 로 찾은 줄의 일부 열만 고쳐요. */
function updateRecord_(ss, tab, id, patch) {
  return withLock_(function () {
    var sh = sheet_(ss, tab);
    var values = sh.getDataRange().getValues();
    var header = values[0];
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0]) === String(id)) {
        Object.keys(patch).forEach(function (k) {
          var j = header.indexOf(k);
          if (j >= 0) sh.getRange(i + 1, j + 1).setValue(patch[k]);
        });
        return true;
      }
    }
    throw new Error('고칠 기록을 찾지 못했어요. (' + tab + ')');
  });
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function newId_(tab) {
  return tab.slice(0, 3).toUpperCase() + '-' + Utilities.getUuid().slice(0, 8);
}

function getClass_(classId) {
  return readTable_(commonDb_(), 'classes').filter(function (c) {
    return String(c.classId) === String(classId);
  })[0] || null;
}

function getSettingsMap_() {
  var m = {};
  readTable_(commonDb_(), 'settings').forEach(function (r) { m[r.key] = r.value; });
  return m;
}

function todayStr_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
}

// ==================== settings.gs ====================
/**
 * 담임 도우미 - 기능 설정, 이름 가리기, 학생 명단
 */

// 1단계 기능 목록. id 는 classes 탭의 enabledModules 에 쉼표로 저장돼요.
var MODULES = [
  { id: 'board', name: '학생 알림판', desc: '학생 첫 화면 공지' },
  { id: 'calendar', name: '학급 달력', desc: '학교 일정은 자동 반영' },
  { id: 'submit', name: '과제·준비물 체크', desc: '미제출자 자동 정리' },
  { id: 'roles', name: '1인 1역', desc: '정한 주기마다 자동 교대' },
  { id: 'picker', name: '발표자 뽑기', desc: 'TV 화면용' },
  { id: 'records', name: '관찰 누가기록', desc: '선생님만 보기' },
  { id: 'timetable', name: '시간표·급식', desc: '나이스에서 자동으로' },
  { id: 'links', name: '수학 코스웨어·글봄', desc: '메뉴에 링크 넣기' }
];
var DEFAULT_MODULES = 'board,calendar,submit,roles,picker,records,timetable,links';

function parseModules_(cls) {
  var raw = cls && cls.enabledModules !== '' && cls.enabledModules !== undefined ? String(cls.enabledModules) : DEFAULT_MODULES;
  var on = raw.split(',').map(function (s) { return s.trim(); });
  return MODULES.map(function (m) {
    return { id: m.id, name: m.name, desc: m.desc, on: on.indexOf(m.id) >= 0 };
  });
}

/** 기능 하나를 켜거나 꺼요. 바뀐 목록을 돌려줘요. */
function setModule(id, on) {
  var me = requireHomeroom_();
  if (!MODULES.some(function (m) { return m.id === id; })) throw new Error('없는 기능이에요.');
  var list = parseModules_(me.cls).filter(function (m) { return m.on; }).map(function (m) { return m.id; });
  list = list.filter(function (x) { return x !== id; });
  if (on) list.push(id);
  updateRecord_(commonDb_(), 'classes', me.cls.id, { enabledModules: list.join(',') });
  me.cls.enabledModules = list.join(',');
  return parseModules_(me.cls);
}

/** 학생 화면 모드: lower(저학년용) 또는 upper(중·고학년용) */
function setStudentMode(mode) {
  var me = requireHomeroom_();
  if (mode !== 'lower' && mode !== 'upper') throw new Error('알 수 없는 모드예요.');
  updateRecord_(commonDb_(), 'classes', me.cls.id, { studentMode: mode });
  return mode;
}

/** 이름 가리기는 선생님마다 따로 기억하고, 모든 교사 화면에 적용돼요. */
function setHideNames(value) {
  var me = requireTeacher_();
  PropertiesService.getScriptProperties().setProperty('hide:' + me.email, value ? '1' : '0');
  return !!value;
}

function getHideNames_(email) {
  return PropertiesService.getScriptProperties().getProperty('hide:' + email) === '1';
}

function classDb_(me) {
  return SpreadsheetApp.openById(me.cls.classDbId);
}

/** 우리 반 학생 목록 (전출 학생 제외, 번호순) */
function getStudents() {
  var me = requireHomeroom_();
  return readTable_(classDb_(me), 'students')
    .filter(function (s) { return s.status !== 'moved'; })
    .map(function (s) { return { id: String(s.studentId), number: Number(s.number), name: String(s.name), email: String(s.email || '') }; })
    .sort(function (a, b) { return a.number - b.number; });
}

/**
 * 나이스 명렬표 등에서 복사한 명단을 붙여넣어 등록해요.
 * 한 줄에 "번호 이름 이메일" (탭이나 쉼표, 띄어쓰기로 구분). 이메일은 없어도 돼요.
 * 같은 번호가 이미 있으면 건너뛰어요.
 */
function pasteStudents(text) {
  var me = requireHomeroom_();
  var ss = classDb_(me);
  var existing = readTable_(ss, 'students').map(function (s) { return Number(s.number); });
  var added = 0, skipped = 0;
  String(text || '').split(/\r?\n/).forEach(function (line) {
    var parts = line.trim().split(/[\t,]+|\s{1,}/).filter(String);
    if (parts.length < 2) return;
    var number = parseInt(parts[0], 10);
    if (!number) { skipped++; return; }
    if (existing.indexOf(number) >= 0) { skipped++; return; }
    var email = parts.filter(function (p) { return p.indexOf('@') > 0; })[0] || '';
    var name = parts.slice(1).filter(function (p) { return p.indexOf('@') < 0; }).join(' ');
    addStudent_(ss, me.cls, number, name, email);
    existing.push(number);
    added++;
  });
  return { added: added, skipped: skipped, students: getStudents() };
}

/** 화면 확인용 가상 학생 5명을 넣어요. 나중에 students 탭에서 지우면 돼요. */
function addTestStudents() {
  var names = ['김하늘', '이도윤', '박서연', '최지호', '정유나'];
  var text = names.map(function (n, i) { return (90 + i + 1) + '\t' + n + ' (테스트)'; }).join('\n');
  return pasteStudents(text);
}

function addStudent_(ss, cls, number, name, email) {
  var pad = function (n) { return ('0' + n).slice(-2); };
  var studentId = 'S' + cls.year + '-' + cls.grade + pad(cls.classNo) + pad(number);
  appendRecord_(ss, 'students', {
    id: studentId, studentId: studentId, classId: cls.classId, number: number,
    name: name, email: email, gender: '', status: 'active'
  });
}

// ==================== schema.gs ====================
/**
 * 담임 도우미 - 데이터 구조 (docs/data-structure.md 와 같아요)
 * 모든 탭의 앞에는 id, createdAt, createdBy 열이 자동으로 붙어요.
 */
var SCHEMA = {
 "common": {
  "settings": [
   "key",
   "value",
   "note"
  ],
  "teachers": [
   "email",
   "name",
   "role",
   "classId",
   "active"
  ],
  "classes": [
   "classId",
   "year",
   "grade",
   "classNo",
   "homeroomEmail",
   "studentMode",
   "enabledModules",
   "rotationWeeks",
   "classDbId",
   "privateDbId",
   "parentCode"
  ],
  "schoolEvents": [
   "date",
   "endDate",
   "title",
   "grades",
   "showStudents"
  ],
  "staffNotices": [
   "title",
   "body",
   "pinned",
   "readBy"
  ]
 },
 "class": {
  "students": [
   "studentId",
   "classId",
   "number",
   "name",
   "email",
   "gender",
   "status"
  ],
  "notices": [
   "body",
   "startDate",
   "endDate",
   "audience",
   "pinned"
  ],
  "classEvents": [
   "date",
   "title",
   "type",
   "showStudents",
   "showParents"
  ],
  "tasks": [
   "title",
   "type",
   "dueDate",
   "archived"
  ],
  "submissions": [
   "taskId",
   "studentId",
   "status",
   "checkedAt",
   "response"
  ],
  "roles": [
   "name",
   "seats",
   "order",
   "description"
  ],
  "roleAssignments": [
   "startDate",
   "roleId",
   "studentId",
   "substituteId"
  ],
  "roleChecks": [
   "date",
   "studentId",
   "roleId",
   "done"
  ],
  "talks": [
   "at",
   "studentId",
   "subject"
  ],
  "rules": [
   "text",
   "status",
   "proposedBy"
  ],
  "meetingItems": [
   "meetingDate",
   "title",
   "proposedBy",
   "decision"
  ],
  "polls": [
   "question",
   "options",
   "anonymous",
   "closesAt"
  ],
  "pollVotes": [
   "pollId",
   "voterId",
   "choice"
  ],
  "praises": [
   "fromId",
   "toId",
   "text",
   "approved"
  ],
  "manitto": [
   "round",
   "giverId",
   "receiverId",
   "revealDate"
  ],
  "posts": [
   "authorId",
   "text",
   "fileId",
   "approved"
  ],
  "comments": [
   "postId",
   "authorId",
   "text"
  ],
  "seating": [
   "date",
   "layout"
  ],
  "books": [
   "title",
   "available"
  ],
  "bookLoans": [
   "bookId",
   "studentId",
   "loanDate",
   "returnDate"
  ],
  "quizzes": [
   "title",
   "questions",
   "results"
  ],
  "parents": [
   "studentId",
   "label",
   "pinHash",
   "joinedAt"
  ],
  "counselingSlots": [
   "startAt",
   "endAt",
   "status",
   "studentId",
   "method"
  ],
  "classNews": [
   "text",
   "fileIds",
   "publishedAt"
  ],
  "photoConsent": [
   "studentId",
   "consent",
   "date",
   "method"
  ]
 },
 "private": {
  "observations": [
   "studentId",
   "date",
   "kind",
   "area",
   "text",
   "forRecord"
  ],
  "moodChecks": [
   "studentId",
   "date",
   "weather",
   "reason"
  ],
  "helpRequests": [
   "studentId",
   "at",
   "message",
   "status"
  ],
  "friendSurveys": [
   "round",
   "question",
   "studentId",
   "picks"
  ],
  "belongingSurveys": [
   "week",
   "studentId",
   "q1",
   "q2",
   "q3"
  ],
  "conflicts": [
   "studentId",
   "withIds",
   "text",
   "status"
  ],
  "journals": [
   "studentId",
   "date",
   "text"
  ],
  "counselingNotes": [
   "studentId",
   "date",
   "summary",
   "agreements",
   "followUps"
  ]
 }
};

// 2·3단계와 업무 앱 탭 (탭 색을 회색으로 표시)
var LATER_TABS = ["staffNotices", "rules", "meetingItems", "polls", "pollVotes", "praises", "manitto", "posts", "comments", "seating", "books", "bookLoans", "quizzes", "parents", "counselingSlots", "classNews", "photoConsent", "moodChecks", "helpRequests", "friendSurveys", "belongingSurveys", "conflicts", "journals", "counselingNotes"];

// ==================== setup.gs ====================
/**
 * 담임 도우미 - 처음 한 번만 실행하는 설치 코드
 *
 * 사용 방법
 * 1. 아래 SETUP 의 학년도, 학년, 반, 선생님 이름을 우리 반에 맞게 고쳐요.
 * 2. 위쪽 함수 선택 칸에서 setupAll 을 고르고 [실행] 을 눌러요.
 * 3. 권한 요청 창이 뜨면 학교 계정을 고르고 [허용] 을 눌러요.
 * 4. 내 드라이브에 '담임 도우미' 폴더와 시트 3개가 생겨요.
 */
var SETUP = {
  year: 2026,          // 학년도
  grade: 5,            // 학년
  classNo: 2,          // 반
  teacherName: '담임 선생님',
  schoolName: ''       // 학교 이름 (나중에 공통 DB의 settings 탭에서 고쳐도 돼요)
};

function setupAll() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('COMMON_DB_ID')) {
    Logger.log('이미 설치되어 있어요. 다시 설치하려면 [프로젝트 설정] > [스크립트 속성] 에서 COMMON_DB_ID 를 지운 뒤 실행하세요.');
    return;
  }
  var email = Session.getActiveUser().getEmail();
  if (!email) throw new Error('로그인한 계정을 확인할 수 없어요. 학교 계정으로 다시 로그인해 주세요.');

  var folder = getOrCreateFolder_('담임 도우미');
  var label = SETUP.year + ' ' + SETUP.grade + '-' + SETUP.classNo;
  var classId = 'C' + SETUP.year + '-' + SETUP.grade + '-' + SETUP.classNo;

  var common = createDb_('담임 도우미 공통 DB', SCHEMA.common, folder);
  var classDb = createDb_('담임 도우미 학급 DB (' + label + ')', SCHEMA['class'], folder);
  var privDb = createDb_('담임 도우미 비공개 DB (' + label + ')', SCHEMA['private'], folder);

  props.setProperty('COMMON_DB_ID', common.getId());
  props.setProperty('FOLDER_ID', folder.getId());

  appendRecord_(common, 'teachers', {
    email: email, name: SETUP.teacherName, role: 'admin', classId: classId, active: true
  });
  appendRecord_(common, 'classes', {
    classId: classId, year: SETUP.year, grade: SETUP.grade, classNo: SETUP.classNo,
    homeroomEmail: email, studentMode: SETUP.grade <= 2 ? 'lower' : 'upper',
    enabledModules: DEFAULT_MODULES, rotationWeeks: 2,
    classDbId: classDb.getId(), privateDbId: privDb.getId(), parentCode: ''
  });
  [
    ['schoolName', SETUP.schoolName, '학교 이름'],
    ['atptCode', '', '나이스 시도교육청 코드 (예: Q10)'],
    ['schoolCode', '', '나이스 학교 코드 (7자리)'],
    ['mathUrl', '', '수학 코스웨어 주소'],
    ['geulbomUrl', '', '글봄 주소']
  ].forEach(function (r) {
    appendRecord_(common, 'settings', { key: r[0], value: r[1], note: r[2] });
  });

  Logger.log('설치가 끝났어요!');
  Logger.log('공통 DB: ' + common.getUrl());
  Logger.log('학급 DB: ' + classDb.getUrl());
  Logger.log('비공개 DB: ' + privDb.getUrl());
  Logger.log('이제 [배포] > [새 배포] 로 웹앱을 만들어 주세요.');
}

function getOrCreateFolder_(name) {
  var it = DriveApp.getRootFolder().getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(name);
}

function createDb_(name, tabs, folder) {
  var ss = SpreadsheetApp.create(name);
  ss.setSpreadsheetTimeZone('Asia/Seoul');
  var first = ss.getSheets()[0];
  Object.keys(tabs).forEach(function (tab, i) {
    var sh = i === 0 ? first.setName(tab) : ss.insertSheet(tab);
    var header = ['id', 'createdAt', 'createdBy'].concat(tabs[tab]);
    sh.getRange(1, 1, 1, header.length).setValues([header])
      .setFontWeight('bold').setBackground('#ECEDFB');
    sh.setFrozenRows(1);
    // ID 처럼 생긴 열은 날짜로 바뀌지 않게 '텍스트' 형식으로 둬요.
    header.forEach(function (col, j) {
      if (col === 'id' || /Id$|Ids$/.test(col) || col === 'key' || col === 'value' || col === 'round' || col === 'week') {
        sh.getRange(1, j + 1, sh.getMaxRows(), 1).setNumberFormat('@');
      }
    });
    if (LATER_TABS.indexOf(tab) >= 0) sh.setTabColor('#BCC0D2');
  });
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  return ss;
}
