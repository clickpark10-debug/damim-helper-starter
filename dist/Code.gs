/**
 * 담임 도우미 - 서버 코드 (자동으로 합친 파일이에요. 고치지 말고 src 폴더를 고친 뒤 다시 합쳐요)
 */

// ==================== Code.gs ====================
/**
 * 담임 도우미 - 웹앱 시작점
 * 이 앱은 반마다 사본으로 배포해요. 앱 주인 = 그 반 담임이에요.
 */
var APP_NAME = '담임 도우미';
var APP_VERSION = '1.1.0';

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  t.previewStudent = (e && e.parameter && e.parameter.view === 'student') ? 'true' : 'false';
  return t.evaluate()
    .setTitle(APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** HTML 파일 안에 다른 HTML 파일을 넣을 때 써요. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/** 교사·학생 화면 모두에 필요한 정보 */
function commonBoot_() {
  var info = classInfo_();
  var school = schoolSettings_();
  return {
    appName: APP_NAME,
    version: APP_VERSION,
    today: todayStr_(),
    classLabel: info.grade + '학년 ' + info.classNo + '반',
    modules: parseModules_(info.enabledModules),
    studentMode: info.studentMode || 'upper',
    links: { math: school.mathUrl || '', geulbom: school.geulbomUrl || '' }
  };
}

/** 학교 공통 설정 (공통 DB가 연결 안 됐으면 빈 값) */
function schoolSettings_() {
  var ss = commonDbOrNull_();
  if (!ss) return {};
  try { return readKeyValues_(ss, 'settings'); } catch (e) { return {}; }
}

/** 화면을 처음 열 때 부르는 함수 */
function getBoot(previewStudent) {
  if (!isInstalled_()) return { role: 'notInstalled', appName: APP_NAME };
  var teacher = teacherOrNull_();
  var boot = commonBoot_();

  if (teacher && previewStudent) {
    boot.role = 'student';
    boot.preview = true;
    boot.student = { name: '미리보기', number: 0 };
    return boot;
  }
  if (teacher) {
    var school = schoolSettings_();
    var info = classInfo_();
    boot.role = 'teacher';
    boot.teacherName = info.teacherName || '선생님';
    boot.hideNames = hideNames_();
    boot.appUrl = ScriptApp.getService().getUrl();
    boot.commonConnected = !!commonDbOrNull_();
    boot.latest = { version: String(school.latestVersion || ''), note: String(school.updateNote || ''), url: String(school.sourceUrl || '') };
    return boot;
  }
  // 학생: 앱 로그인 화면부터 (브라우저에 저장된 토큰이 있으면 studentBoot 로 바로 들어가요)
  return { role: 'login', appName: APP_NAME, classLabel: boot.classLabel, studentMode: boot.studentMode, today: boot.today };
}

// ==================== auth.gs ====================
/**
 * 담임 도우미 - 누가 들어왔는지 확인하기
 *
 * 교사: 이 앱(반 사본)의 주인 = 담임. 학교 구글 계정 이메일로 확인해요.
 * 학생: 학교 구글 계정은 비밀번호가 같아서 믿을 수 없어요.
 *       그래서 앱 아이디·비밀번호로 로그인하고, 받은 토큰으로 확인해요.
 * 권한 검사는 항상 여기(서버)에서 해요. 브라우저에서 온 학생 ID는 믿지 않아요.
 */

var TOKEN_HOURS = 6;          // 학생 로그인 유지 시간 (CacheService 최대 6시간)
var SETUP_TOKEN_MINUTES = 15; // 첫 로그인(이름 확인, 비밀번호 바꾸기) 중에 쓰는 임시 토큰

function myEmail_() {
  return String(Session.getActiveUser().getEmail() || '').toLowerCase();
}

/** 지금 접속한 사람이 이 반 담임이면 {email}, 아니면 null */
function teacherOrNull_() {
  var email = myEmail_();
  var owner = String(props_().getProperty('OWNER_EMAIL') || '').toLowerCase();
  if (email && owner && email === owner) return { email: email };
  return null;
}

function requireTeacher_() {
  var t = teacherOrNull_();
  if (!t) throw new Error('담임 선생님만 할 수 있어요. 학교 계정으로 로그인했는지 확인해 주세요.');
  return t;
}

/* ---------- 학생 토큰 ---------- */

function issueToken_(studentId, scope) {
  var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  var ttl = scope === 'setup' ? SETUP_TOKEN_MINUTES * 60 : TOKEN_HOURS * 3600;
  CacheService.getScriptCache().put('tok:' + token, JSON.stringify({ sid: String(studentId), scope: scope }), ttl);
  return token;
}

function dropToken_(token) {
  if (token) CacheService.getScriptCache().remove('tok:' + token);
}

/** 토큰으로 학생을 확인해요. scope 가 'setup' 이면 첫 로그인 중인 학생도 통과해요. */
function requireStudent_(token, scope) {
  var raw = token ? CacheService.getScriptCache().get('tok:' + token) : null;
  if (!raw) throw new Error('로그인이 끝났어요. 다시 로그인해 주세요.');
  var t = JSON.parse(raw);
  if (scope !== 'setup' && t.scope !== 'full') throw new Error('먼저 첫 로그인을 마쳐 주세요.');
  if (scope === 'setup' && t.scope !== 'setup') throw new Error('이미 첫 로그인을 마쳤어요.');
  var acc = findAccount_(t.sid);
  if (!acc || acc.status !== 'active' || isTrue_(acc.locked)) {
    dropToken_(token);
    throw new Error('지금은 들어올 수 없어요. 선생님께 확인해 주세요.');
  }
  return acc;
}

// ==================== db.gs ====================
/**
 * 담임 도우미 - 시트 읽고 쓰기 공통 함수
 * 모든 탭은 1행이 머리글이고, 첫 열은 id 예요.
 */

function props_() {
  return PropertiesService.getScriptProperties();
}

function openByProp_(key) {
  var id = props_().getProperty(key);
  if (!id) throw new Error('아직 설치가 안 됐어요. setupAll 을 먼저 실행해 주세요.');
  return SpreadsheetApp.openById(id);
}

/** 우리 반 학급 DB */
function classDb_() { return openByProp_('CLASS_DB_ID'); }

/** 우리 반 비공개 DB (학생 이름, 민감한 기록). 담임 확인을 거친 함수에서만 써요. */
function privateDb_() { return openByProp_('PRIVATE_DB_ID'); }

/** 학교 공통 DB. 연결 안 됐거나 열 수 없으면 null */
function commonDbOrNull_() {
  var id = props_().getProperty('COMMON_DB_ID');
  if (!id) return null;
  try { return SpreadsheetApp.openById(id); } catch (e) { return null; }
}

function isInstalled_() {
  return !!props_().getProperty('CLASS_DB_ID');
}

function sheet_(ss, tab) {
  var sh = ss.getSheetByName(tab);
  if (!sh) throw new Error('"' + tab + '" 탭을 찾을 수 없어요. 탭 이름을 바꾸지 않았는지 확인해 주세요.');
  return sh;
}

/** 탭 전체를 [{열이름: 값}] 목록으로 읽어요. */
function readTable_(ss, tab) {
  var values = sheet_(ss, tab).getDataRange().getValues();
  var header = values.shift();
  var out = [];
  values.forEach(function (r) {
    if (r.join('') === '') return;
    var o = {};
    header.forEach(function (k, j) { o[k] = r[j]; });
    out.push(o);
  });
  return out;
}

/** key, value 두 열로 된 탭을 {key: value} 로 읽어요. */
function readKeyValues_(ss, tab) {
  var m = {};
  readTable_(ss, tab).forEach(function (r) { m[r.key] = r.value; });
  return m;
}

/** key, value 탭에 값을 써요. 없으면 새 줄을 만들어요. */
function setKeyValue_(ss, tab, key, value, note) {
  var row = readTable_(ss, tab).filter(function (r) { return r.key === key; })[0];
  if (row) return updateRecord_(ss, tab, row.id, { value: value });
  return appendRecord_(ss, tab, { key: key, value: value, note: note || '' });
}

/** 한 줄을 추가해요. id, createdAt, createdBy 는 자동으로 채워요. */
function appendRecord_(ss, tab, obj) {
  return withLock_(function () {
    var sh = sheet_(ss, tab);
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    obj.id = obj.id || newId_(tab);
    obj.createdAt = new Date();
    obj.createdBy = obj.createdBy || Session.getActiveUser().getEmail() || 'student';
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

function todayStr_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
}

function isTrue_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE';
}

// ==================== settings.gs ====================
/**
 * 담임 도우미 - 기능 켜고 끄기, 학생 화면 모드, 이름 가리기
 * 우리 반 설정은 학급 DB의 classSettings 탭에 있어요.
 */

// 1단계 기능 목록
var MODULES = [
  { id: 'board', name: '학생 알림판', desc: '학생 첫 화면 공지' },
  { id: 'calendar', name: '학급 달력', desc: '학교 일정은 자동 반영' },
  { id: 'submit', name: '과제·준비물 체크', desc: '미제출자 자동 정리' },
  { id: 'roles', name: '1인 1역', desc: '정한 주기마다 자동 교대' },
  { id: 'picker', name: '발표자 뽑기', desc: 'TV 화면용' },
  { id: 'records', name: '관찰 누가기록', desc: '선생님만 보기' },
  { id: 'links', name: '수학 코스웨어·글봄', desc: '메뉴에 링크 넣기' }
];
var DEFAULT_MODULES = 'board,calendar,submit,roles,picker,records,links';

function parseModules_(raw) {
  var on = (raw === undefined || raw === null ? DEFAULT_MODULES : String(raw)).split(',').map(function (s) { return s.trim(); });
  return MODULES.map(function (m) { return { id: m.id, name: m.name, desc: m.desc, on: on.indexOf(m.id) >= 0 }; });
}

/** 기능 하나를 켜거나 꺼요. */
function setModule(id, on) {
  requireTeacher_();
  if (!MODULES.some(function (m) { return m.id === id; })) throw new Error('없는 기능이에요.');
  var info = classInfo_();
  var list = parseModules_(info.enabledModules).filter(function (m) { return m.on && m.id !== id; }).map(function (m) { return m.id; });
  if (on) list.push(id);
  setKeyValue_(classDb_(), 'classSettings', 'enabledModules', list.join(','), '켜진 기능');
  return parseModules_(list.join(','));
}

/** 학생 화면 모드: lower(저학년용) 또는 upper(중·고학년용) */
function setStudentMode(mode) {
  requireTeacher_();
  if (mode !== 'lower' && mode !== 'upper') throw new Error('알 수 없는 모드예요.');
  setKeyValue_(classDb_(), 'classSettings', 'studentMode', mode, '학생 화면 모드');
  return mode;
}

/** 이름 가리기: 교사 화면 전체에 적용돼요. */
function setHideNames(value) {
  requireTeacher_();
  props_().setProperty('HIDE_NAMES', value ? '1' : '0');
  return !!value;
}

function hideNames_() {
  return props_().getProperty('HIDE_NAMES') === '1';
}

// ==================== schema.gs ====================
/**
 * 담임 도우미 - 데이터 구조 (자동 생성: tools/gen_schema.py)
 * 모든 탭의 앞에는 id, createdAt, createdBy 열이 자동으로 붙어요.
 */
var SCHEMA = {
 "common": {
  "settings": [
   "key",
   "value",
   "note"
  ],
  "schoolEvents": [
   "date",
   "endDate",
   "title",
   "grades",
   "showStudents"
  ],
  "crisisContacts": [
   "situation",
   "steps",
   "contact"
  ],
  "staffNotices": [
   "title",
   "body",
   "pinned",
   "readBy"
  ]
 },
 "class": {
  "classSettings": [
   "key",
   "value",
   "note"
  ],
  "accounts": [
   "studentId",
   "number",
   "nickname",
   "passwordHash",
   "salt",
   "mustChange",
   "nameVerified",
   "failCount",
   "locked",
   "status",
   "lastLoginAt"
  ],
  "notices": [
   "body",
   "startDate",
   "endDate",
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
  "seating": [
   "date",
   "layout"
  ],
  "quizzes": [
   "title",
   "questions",
   "results"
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
  "goals": [
   "studentId",
   "month",
   "goal",
   "reflection"
  ],
  "classMoney": [
   "studentId",
   "amount",
   "reason"
  ],
  "shopItems": [
   "name",
   "price",
   "active"
  ],
  "readingLogs": [
   "studentId",
   "title",
   "oneLine",
   "date"
  ],
  "dreamCards": [
   "studentId",
   "term",
   "interests",
   "dream"
  ],
  "parents": [
   "studentId",
   "label",
   "pinHash",
   "joinedAt"
  ],
  "parentReads": [
   "noticeId",
   "parentId",
   "readAt"
  ],
  "eventPrep": [
   "eventTitle",
   "studentId",
   "consentReturned",
   "suppliesReady",
   "emergencyContact"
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
  ]
 },
 "private": {
  "roster": [
   "number",
   "name",
   "studentId",
   "consentBasic",
   "consentCounseling",
   "consentPhoto",
   "consentDate",
   "memo"
  ],
  "observations": [
   "studentId",
   "date",
   "kind",
   "area",
   "text",
   "forRecord"
  ],
  "loginLog": [
   "studentId",
   "at",
   "result"
  ],
  "helpRequests": [
   "studentId",
   "anonymous",
   "message",
   "status"
  ],
  "counselingNotes": [
   "studentId",
   "date",
   "requestId",
   "summary",
   "agreements",
   "nextCheckDate"
  ],
  "supportPlans": [
   "studentId",
   "goal",
   "supports",
   "checkDate",
   "progress"
  ],
  "guardianContacts": [
   "studentId",
   "date",
   "method",
   "content"
  ],
  "behaviorGoals": [
   "studentId",
   "goal",
   "active"
  ],
  "behaviorChecks": [
   "goalId",
   "date",
   "done",
   "praise"
  ],
  "teacherJournal": [
   "date",
   "text"
  ],
  "moodChecks": [
   "studentId",
   "date",
   "weather",
   "reason"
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
  ]
 }
};

// 1단계가 아닌 탭 (탭 색을 회색으로 표시)
var LATER_TABS = ["crisisContacts", "staffNotices", "rules", "meetingItems", "polls", "pollVotes", "praises", "manitto", "seating", "quizzes", "books", "bookLoans", "posts", "comments", "goals", "classMoney", "shopItems", "readingLogs", "dreamCards", "parents", "parentReads", "eventPrep", "counselingSlots", "classNews", "loginLog", "helpRequests", "counselingNotes", "supportPlans", "guardianContacts", "behaviorGoals", "behaviorChecks", "teacherJournal", "moodChecks", "friendSurveys", "belongingSurveys", "conflicts", "journals"];

// ==================== setup.gs ====================
/**
 * 담임 도우미 - 설치 코드
 *
 * [각 반 담임] setupAll 을 한 번 실행해요.
 *   1. 아래 SETUP 의 학년도, 학년, 반, 이름을 고치고, 관리자에게 받은 공통 DB 주소를 commonDbUrl 에 넣어요.
 *   2. 함수 선택 칸에서 setupAll → [실행] → 권한 [허용]
 *
 * [총괄 관리자] setupCommon 을 한 번 실행해서 학교 공통 DB를 만들어요. (각 반은 하지 않아요)
 */
var SETUP = {
  year: 2026,            // 학년도
  grade: 5,              // 학년
  classNo: 2,            // 반
  teacherName: '담임 선생님',
  commonDbUrl: ''        // 총괄 관리자에게 받은 공통 DB 주소 (없으면 비워 둬도 설치돼요)
};

/** 각 반 담임: 학급 DB와 비공개 DB를 만들어요. */
function setupAll() {
  var p = props_();
  if (p.getProperty('CLASS_DB_ID')) {
    Logger.log('이미 설치되어 있어요. 공통 DB만 연결하려면 connectCommonDb 를 실행하세요.');
    return;
  }
  var email = myEmail_();
  if (!email) throw new Error('로그인한 계정을 확인할 수 없어요. 학교 계정으로 다시 로그인해 주세요.');

  var label = SETUP.year + ' ' + SETUP.grade + '-' + SETUP.classNo;
  var folder = getOrCreateFolder_('담임 도우미 (' + label + ')');
  var classDb = createDb_('담임 도우미 학급 DB (' + label + ')', SCHEMA['class'], folder);
  var privDb = createDb_('담임 도우미 비공개 DB (' + label + ')', SCHEMA['private'], folder);

  p.setProperties({
    CLASS_DB_ID: classDb.getId(),
    PRIVATE_DB_ID: privDb.getId(),
    FOLDER_ID: folder.getId(),
    OWNER_EMAIL: email
  });
  pepper_();
  initialPassword_();

  [
    ['year', SETUP.year, '학년도'], ['grade', SETUP.grade, '학년'], ['classNo', SETUP.classNo, '반'],
    ['teacherName', SETUP.teacherName, '담임 이름'],
    ['studentMode', SETUP.grade <= 2 ? 'lower' : 'upper', '학생 화면 모드 (lower / upper)'],
    ['enabledModules', DEFAULT_MODULES, '켜진 기능'], ['rotationWeeks', 2, '1인 1역 교대 주기(주)']
  ].forEach(function (r) { appendRecord_(classDb, 'classSettings', { key: r[0], value: r[1], note: r[2] }); });

  Logger.log('설치가 끝났어요!');
  Logger.log('학급 DB: ' + classDb.getUrl());
  Logger.log('비공개 DB: ' + privDb.getUrl());
  if (SETUP.commonDbUrl) connectCommonDb();
  else Logger.log('공통 DB는 아직 연결 안 됐어요. 주소를 받으면 SETUP.commonDbUrl 에 넣고 connectCommonDb 를 실행하세요.');
}

/** 각 반 담임: 공통 DB 연결 (SETUP.commonDbUrl 에 주소를 넣고 실행) */
function connectCommonDb() {
  var m = String(SETUP.commonDbUrl || '').match(/\/d\/([\w-]+)/);
  if (!m) throw new Error('SETUP.commonDbUrl 에 공통 DB 주소를 넣어 주세요.');
  var ss;
  try { ss = SpreadsheetApp.openById(m[1]); } catch (e) {
    throw new Error('공통 DB를 열 수 없어요. 관리자에게 보기 권한을 요청해 주세요.');
  }
  sheet_(ss, 'settings');
  props_().setProperty('COMMON_DB_ID', m[1]);
  Logger.log('공통 DB를 연결했어요: ' + ss.getName());
}

/** 총괄 관리자: 학교 공통 DB를 만들어요. (한 번만) */
function setupCommon() {
  var folder = getOrCreateFolder_('담임 도우미 공통');
  var ss = createDb_('담임 도우미 공통 DB', SCHEMA.common, folder);
  [
    ['schoolName', '', '학교 이름'],
    ['atptCode', '', '나이스 시도교육청 코드 (2단계 시간표·급식용)'],
    ['schoolCode', '', '나이스 학교 코드 (2단계 시간표·급식용)'],
    ['mathUrl', '', '수학 코스웨어 주소'],
    ['geulbomUrl', '', '글봄 주소'],
    ['latestVersion', APP_VERSION, '최신 버전. 원본을 고치면 올려요'],
    ['updateNote', '', '이번 업데이트에서 바뀐 점 (선생님들께 보여요)'],
    ['sourceUrl', '', '원본 Apps Script 프로젝트 주소 (선생님들이 코드를 복사해 가는 곳)']
  ].forEach(function (r) { appendRecord_(ss, 'settings', { key: r[0], value: r[1], note: r[2] }); });
  try {
    DriveApp.getFileById(ss.getId()).setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW);
    Logger.log('학교 선생님들이 볼 수 있게 공유했어요.');
  } catch (e) {
    Logger.log('자동 공유가 막혀 있어요. 시트의 [공유] 버튼에서 학교 전체 "뷰어"로 직접 공유해 주세요.');
  }
  Logger.log('공통 DB를 만들었어요. 이 주소를 각 반 선생님께 알려 주세요: ' + ss.getUrl());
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
    sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold').setBackground('#ECEDFB');
    sh.setFrozenRows(1);
    // ID 처럼 생긴 열은 숫자나 날짜로 바뀌지 않게 '텍스트' 형식으로 둬요.
    header.forEach(function (col, j) {
      if (col === 'id' || /Id$|Ids$/.test(col) || ['key', 'value', 'round', 'week', 'month', 'term', 'salt', 'passwordHash'].indexOf(col) >= 0) {
        sh.getRange(1, j + 1, sh.getMaxRows(), 1).setNumberFormat('@');
      }
    });
    if (LATER_TABS.indexOf(tab) >= 0) sh.setTabColor('#BCC0D2');
  });
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  return ss;
}

// ==================== accounts.gs ====================
/**
 * 담임 도우미 - 학생 앱 로그인
 *
 * 흐름: 아이디 + 초기 비밀번호 → 자기 이름 쓰기(명단과 맞는지 확인) → 내 비밀번호로 바꾸기 → 학생 화면
 * 비밀번호는 시트에 그대로 두지 않고, 섞는 값(salt, pepper)과 함께 여러 번 해시해서 저장해요.
 */

var MAX_FAIL = 5;
var HASH_ROUNDS = 300;

function pepper_() {
  var p = props_().getProperty('PEPPER');
  if (!p) { p = Utilities.getUuid() + Utilities.getUuid(); props_().setProperty('PEPPER', p); }
  return p;
}

function hashPassword_(password, salt) {
  var v = salt + '|' + password + '|' + pepper_();
  for (var i = 0; i < HASH_ROUNDS; i++) {
    v = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, v, Utilities.Charset.UTF_8));
  }
  return v;
}

function newSalt_() {
  return Utilities.getUuid().replace(/-/g, '');
}

function findAccount_(studentId) {
  var sid = String(studentId || '').trim();
  if (!sid) return null;
  return readTable_(classDb_(), 'accounts').filter(function (a) { return String(a.studentId) === sid; })[0] || null;
}

function rosterRowFor_(studentId) {
  return readTable_(privateDb_(), 'roster').filter(function (r) { return String(r.studentId) === String(studentId); })[0] || null;
}

function normalizeName_(s) {
  return String(s || '').replace(/\s+/g, '').replace(/\(.*\)$/, '');
}

/** 틀린 횟수를 하나 늘리고, 5번이 되면 잠가요. 남은 기회를 돌려줘요. */
function addFail_(acc) {
  var fails = (Number(acc.failCount) || 0) + 1;
  var locked = fails >= MAX_FAIL;
  updateRecord_(classDb_(), 'accounts', acc.id, { failCount: fails, locked: locked });
  return Math.max(0, MAX_FAIL - fails);
}

/* ---------- 브라우저에서 부르는 함수 ---------- */

/** 1단계: 아이디와 비밀번호 확인 */
function studentLogin(studentId, password) {
  if (!String(studentId || '').trim() || !password) return { ok: false, msg: '아이디와 비밀번호를 넣어 주세요.' };
  var acc = findAccount_(studentId);
  if (!acc) return { ok: false, msg: '아이디나 비밀번호가 맞지 않아요.' };
  if (acc.status === 'paused') return { ok: false, msg: '지금은 쓸 수 없는 계정이에요. 선생님께 확인해 주세요.' };
  if (acc.status === 'moved') return { ok: false, msg: '더 이상 쓰지 않는 계정이에요.' };
  if (isTrue_(acc.locked)) return { ok: false, msg: '비밀번호를 ' + MAX_FAIL + '번 틀려서 잠겼어요. 선생님께 풀어 달라고 말해 주세요.' };

  if (hashPassword_(String(password), acc.salt) !== acc.passwordHash) {
    var left = addFail_(acc);
    return { ok: false, msg: left > 0 ? '아이디나 비밀번호가 맞지 않아요. (남은 기회 ' + left + '번)' : '5번 틀려서 잠겼어요. 선생님께 말해 주세요.' };
  }

  updateRecord_(classDb_(), 'accounts', acc.id, { failCount: 0, lastLoginAt: new Date() });
  if (!isTrue_(acc.nameVerified)) return { ok: true, step: 'name', token: issueToken_(acc.studentId, 'setup') };
  if (isTrue_(acc.mustChange)) return { ok: true, step: 'password', token: issueToken_(acc.studentId, 'setup') };
  return { ok: true, step: 'done', token: issueToken_(acc.studentId, 'full') };
}

/** 2단계(첫 로그인): 자기 이름을 써서 명단과 맞는지 확인 */
function verifyName(token, name) {
  var acc = requireStudent_(token, 'setup');
  var row = rosterRowFor_(acc.studentId);
  if (!row || normalizeName_(row.name) !== normalizeName_(name)) {
    dropToken_(token);
    var left = addFail_(acc);
    return { ok: false, restart: true, msg: '명단의 이름과 달라요. 아이디를 다시 확인해 주세요.' + (left > 0 ? '' : ' 계정이 잠겼어요. 선생님께 말해 주세요.') };
  }
  updateRecord_(classDb_(), 'accounts', acc.id, { nameVerified: true, failCount: 0 });
  if (isTrue_(acc.mustChange)) return { ok: true, step: 'password', token: token };
  dropToken_(token);
  return { ok: true, step: 'done', token: issueToken_(acc.studentId, 'full') };
}

/** 3단계(첫 로그인): 내 비밀번호로 바꾸기 */
function setMyPassword(token, newPassword) {
  var acc = requireStudent_(token, 'setup');
  if (!isTrue_(acc.nameVerified)) throw new Error('먼저 이름을 확인해 주세요.');
  var pw = String(newPassword || '');
  if (pw.length < 4) return { ok: false, msg: '비밀번호는 4글자 이상으로 만들어 주세요.' };
  if (pw.length > 30) return { ok: false, msg: '비밀번호가 너무 길어요. 30글자 안으로 만들어 주세요.' };
  if (pw === String(acc.studentId)) return { ok: false, msg: '아이디와 같은 비밀번호는 쓸 수 없어요.' };
  if (pw === props_().getProperty('INITIAL_PW')) return { ok: false, msg: '처음 받은 비밀번호와 다르게 만들어 주세요.' };
  var salt = newSalt_();
  updateRecord_(classDb_(), 'accounts', acc.id, { salt: salt, passwordHash: hashPassword_(pw, salt), mustChange: false });
  dropToken_(token);
  return { ok: true, step: 'done', token: issueToken_(acc.studentId, 'full') };
}

/** 학생 화면을 열 때 필요한 정보 (자기 것만) */
function studentBoot(token) {
  var acc = requireStudent_(token);
  var row = rosterRowFor_(acc.studentId);
  var boot = commonBoot_();
  boot.role = 'student';
  boot.student = { name: row ? String(row.name) : '', number: Number(acc.number) };
  return boot;
}

function studentLogout(token) {
  dropToken_(token);
  return true;
}

// ==================== roster.gs ====================
/**
 * 담임 도우미 - 학생 관리 (담임만)
 * 명단(이름)은 비공개 DB의 roster, 계정은 학급 DB의 accounts 에 따로 있어요.
 */

var CONSENT_FIELDS = ['consentBasic', 'consentCounseling', 'consentPhoto'];

function pad2_(n) { return ('0' + n).slice(-2); }

function classInfo_() {
  return readKeyValues_(classDb_(), 'classSettings');
}

function initialPassword_() {
  var pw = props_().getProperty('INITIAL_PW');
  if (!pw) { pw = String(Math.floor(1000 + Math.random() * 9000)); props_().setProperty('INITIAL_PW', pw); }
  return pw;
}

/** 명단 + 동의 + 계정 상태를 합쳐서 보여줘요. */
function getRoster() {
  requireTeacher_();
  var accounts = {};
  readTable_(classDb_(), 'accounts').forEach(function (a) { accounts[String(a.studentId)] = a; });
  var list = readTable_(privateDb_(), 'roster').map(function (r) {
    var a = r.studentId ? accounts[String(r.studentId)] : null;
    var state = !a ? 'none' : a.status === 'paused' ? 'paused' : isTrue_(a.locked) ? 'locked' : (isTrue_(a.mustChange) || !isTrue_(a.nameVerified)) ? 'new' : 'active';
    return {
      number: Number(r.number), name: String(r.name), studentId: String(r.studentId || ''),
      consentBasic: isTrue_(r.consentBasic), consentCounseling: isTrue_(r.consentCounseling), consentPhoto: isTrue_(r.consentPhoto),
      state: state, lastLoginAt: a && a.lastLoginAt ? Utilities.formatDate(new Date(a.lastLoginAt), 'Asia/Seoul', 'M/d HH:mm') : ''
    };
  }).sort(function (x, y) { return x.number - y.number; });
  return { students: list, initialPw: initialPassword_() };
}

/**
 * 나이스 명렬표 등에서 복사한 명단을 붙여넣어요.
 * 한 줄에 "번호 이름" (탭, 쉼표, 띄어쓰기로 구분). 같은 번호가 있으면 건너뛰어요.
 */
function pasteRoster(text) {
  requireTeacher_();
  var ss = privateDb_();
  var existing = readTable_(ss, 'roster').map(function (r) { return Number(r.number); });
  var added = 0, skipped = 0;
  String(text || '').split(/\r?\n/).forEach(function (line) {
    var parts = line.trim().split(/[\t,]+|\s+/).filter(String);
    if (parts.length < 2) return;
    var number = parseInt(parts[0], 10);
    if (!number || existing.indexOf(number) >= 0) { skipped++; return; }
    var name = parts.slice(1).filter(function (p) { return p.indexOf('@') < 0; }).join(' ');
    appendRecord_(ss, 'roster', { number: number, name: name, studentId: '', consentBasic: false, consentCounseling: false, consentPhoto: false });
    existing.push(number);
    added++;
  });
  var r = getRoster();
  r.added = added; r.skipped = skipped;
  return r;
}

/** 화면 확인용 가상 학생 5명 (번호 91~95, 기본 동의 체크됨) */
function addTestRoster() {
  requireTeacher_();
  var names = ['김하늘', '이도윤', '박서연', '최지호', '정유나'];
  var r = pasteRoster(names.map(function (n, i) { return (91 + i) + '\t' + n; }).join('\n'));
  names.forEach(function (n, i) { setConsent(91 + i, 'consentBasic', true); });
  return getRoster();
}

/** 동의 상태 바꾸기. 기본 동의를 빼면 계정이 쉬는 상태가 돼요. */
function setConsent(number, field, value) {
  requireTeacher_();
  if (CONSENT_FIELDS.indexOf(field) < 0) throw new Error('알 수 없는 동의 항목이에요.');
  var row = readTable_(privateDb_(), 'roster').filter(function (r) { return Number(r.number) === Number(number); })[0];
  if (!row) throw new Error(number + '번 학생이 명단에 없어요.');
  var patch = {}; patch[field] = !!value;
  if (value && !row.consentDate) patch.consentDate = todayStr_();
  updateRecord_(privateDb_(), 'roster', row.id, patch);
  if (field === 'consentBasic' && row.studentId) {
    var acc = findAccount_(row.studentId);
    if (acc) updateRecord_(classDb_(), 'accounts', acc.id, { status: value ? 'active' : 'paused' });
  }
  return getRoster();
}

/** 기본 동의가 있고 아직 계정이 없는 학생 모두에게 계정을 만들어요. */
function createAccounts() {
  requireTeacher_();
  var info = classInfo_();
  var pw = initialPassword_();
  var made = 0, waiting = 0;
  readTable_(privateDb_(), 'roster').forEach(function (r) {
    if (r.studentId) return;
    if (!isTrue_(r.consentBasic)) { waiting++; return; }
    var sid = String(info.grade) + pad2_(info.classNo) + pad2_(r.number);
    var salt = newSalt_();
    appendRecord_(classDb_(), 'accounts', {
      id: 'ACC-' + sid, studentId: sid, number: Number(r.number), nickname: '',
      passwordHash: hashPassword_(pw, salt), salt: salt, mustChange: true, nameVerified: false,
      failCount: 0, locked: false, status: 'active', lastLoginAt: ''
    });
    updateRecord_(privateDb_(), 'roster', r.id, { studentId: sid });
    made++;
  });
  var out = getRoster();
  out.made = made; out.waiting = waiting;
  return out;
}

/** 로그인 카드에 넣을 정보 (아직 첫 로그인을 안 한 학생만, 또는 모두) */
function getLoginCards(includeAll) {
  var r = getRoster();
  var info = classInfo_();
  return {
    appUrl: ScriptApp.getService().getUrl(),
    classLabel: info.grade + '학년 ' + info.classNo + '반',
    initialPw: r.initialPw,
    cards: r.students.filter(function (s) { return s.studentId && (includeAll || s.state === 'new'); })
      .map(function (s) { return { number: s.number, name: s.name, studentId: s.studentId, changed: s.state !== 'new' }; })
  };
}

/** 초기 비밀번호 바꾸기. 아직 비밀번호를 안 바꾼 학생 계정에도 함께 적용돼요. */
function setInitialPassword(pw) {
  requireTeacher_();
  pw = String(pw || '').trim();
  if (!/^\w{4,12}$/.test(pw)) throw new Error('초기 비밀번호는 4~12자의 영어나 숫자로 정해 주세요.');
  props_().setProperty('INITIAL_PW', pw);
  readTable_(classDb_(), 'accounts').forEach(function (a) {
    if (isTrue_(a.mustChange)) {
      var salt = newSalt_();
      updateRecord_(classDb_(), 'accounts', a.id, { salt: salt, passwordHash: hashPassword_(pw, salt) });
    }
  });
  return getRoster();
}

function accountByNumber_(number) {
  var row = readTable_(privateDb_(), 'roster').filter(function (r) { return Number(r.number) === Number(number); })[0];
  if (!row || !row.studentId) throw new Error(number + '번 학생은 아직 계정이 없어요.');
  return findAccount_(row.studentId);
}

/** 잠금 풀기 */
function unlockAccount(number) {
  requireTeacher_();
  var acc = accountByNumber_(number);
  updateRecord_(classDb_(), 'accounts', acc.id, { locked: false, failCount: 0 });
  return getRoster();
}

/** 비밀번호를 초기 비밀번호로 되돌리기 (다음 로그인 때 새로 만들어요) */
function resetStudentPassword(number) {
  requireTeacher_();
  var acc = accountByNumber_(number);
  var salt = newSalt_();
  updateRecord_(classDb_(), 'accounts', acc.id, {
    salt: salt, passwordHash: hashPassword_(initialPassword_(), salt), mustChange: true, locked: false, failCount: 0
  });
  return getRoster();
}
