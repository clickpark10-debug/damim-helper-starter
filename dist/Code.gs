/**
 * 담임 도우미 - 서버 코드 (자동으로 합친 파일이에요. 고치지 말고 src 폴더를 고친 뒤 다시 합쳐요)
 */

// ==================== Code.gs ====================
/**
 * 담임 도우미 - 웹앱 시작점
 * 이 앱은 반마다 사본으로 배포해요. 앱 주인 = 그 반 담임이에요.
 */
var APP_NAME = '담임 도우미';
var APP_VERSION = '3.1.0';

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  var v = e && e.parameter && e.parameter.view;
  t.previewStudent = (v === 'student' || v === 'parent') ? v : '';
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
    links: { math: safeUrl_(school.mathUrl), geulbom: safeUrl_(school.geulbomUrl) }
  };
}

/** 학교 공통 설정 (공통 DB가 연결 안 됐으면 빈 값) */
function schoolSettings_() {
  var ss = commonDbOrNull_();
  if (!ss) return {};
  try { return readKeyValues_(ss, 'settings'); } catch (e) { return {}; }
}

/**
 * 화면을 처음 열 때 부르는 함수
 * preview: 'student' 또는 'parent' 이면 담임에게만 그 화면 미리보기를 보여 줘요. (예전 버전은 true = 학생)
 */
function getBoot(preview) {
  if (!isInstalled_()) return { role: 'notInstalled', appName: APP_NAME };
  var teacher = teacherOrNull_();
  // 업데이트한 뒤 setupAll 을 아직 안 돌렸으면(새 탭이 없으면) 기능 목록 옮기기를 미뤄요.
  var needsSetup = teacher ? missingTabs_().length > 0 : false;
  if (teacher && !needsSetup) migrateModules_();
  var boot = commonBoot_();
  if (preview === true) preview = 'student';

  if (teacher && preview === 'student') {
    boot.role = 'student';
    boot.preview = true;
    boot.student = { name: '미리보기', number: 0 };
    boot.linkList = linksFor_('student');
    return boot;
  }
  if (teacher && preview === 'parent') {
    boot.role = 'parent';
    boot.preview = true;
    boot.child = { name: '우리 아이', number: 0 };
    boot.linkList = [];
    return boot;
  }
  if (teacher) {
    var school = schoolSettings_();
    var info = classInfo_();
    boot.role = 'teacher';
    boot.needsSetup = needsSetup;
    boot.teacherName = info.teacherName || '선생님';
    boot.hideNames = hideNames_();
    boot.appUrl = ScriptApp.getService().getUrl();
    boot.commonConnected = !!commonDbOrNull_();
    boot.teacherPwSet = teacherPwSet_();
    boot.viaPassword = !!teacher.viaPassword;
    boot.linkList = linksFor_('teacher');
    var latest = String(school.latestVersion || '');
    boot.latest = { version: latest, newer: versionNewer_(latest, APP_VERSION), note: String(school.updateNote || ''), url: safeUrl_(school.sourceUrl) };
    return boot;
  }
  // 학생: 앱 로그인 화면부터 (브라우저에 저장된 토큰이 있으면 studentBoot 로 바로 들어가요)
  return { role: 'login', appName: APP_NAME, classLabel: boot.classLabel, studentMode: boot.studentMode, today: boot.today, teacherPwSet: teacherPwSet_(),
    parentOn: boot.modules.some(function (m) { return m.id === 'parent' && m.on; }) };
}

/** a 가 b 보다 새 버전이면 true ("3.1.0" > "3.0.2") */
function versionNewer_(a, b) {
  var x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
  if (!a) return false;
  for (var i = 0; i < 3; i++) { var d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
  return false;
}

/** 데이터 구조(SCHEMA)에는 있는데 학급 DB·비공개 DB 에 아직 없는 탭 이름들 */
function missingTabs_() {
  if (typeof SCHEMA === 'undefined') return [];
  var miss = [];
  [['class', classDb_], ['private', privateDb_]].forEach(function (p) {
    var tabs = SCHEMA[p[0]];
    if (!tabs) return;
    var have = {};
    try { p[1]().getSheets().forEach(function (sh) { have[sh.getName()] = true; }); } catch (e) { return; }
    Object.keys(tabs).forEach(function (t) { if (!have[t]) miss.push(t); });
  });
  return miss;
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

/**
 * 지금 접속한 사람이 이 반 담임이면 {email}, 아니면 null
 * 1) 학교 계정 이메일이 앱 주인과 같으면 담임 (학교 도메인 배포, 테스트 주소, 편집기)
 * 2) 웹앱을 "모든 사용자"로 배포하면 이메일을 알 수 없어서, 선생님 비밀번호로 받은 토큰을 봐요.
 */
function teacherOrNull_() {
  var email = myEmail_();
  var owner = String(props_().getProperty('OWNER_EMAIL') || '').toLowerCase();
  if (email && owner && email === owner) return { email: email };
  if (TT_ && owner && teacherTokenOk_(TT_)) return { email: owner, viaPassword: true };
  return null;
}

/* ---------- 브라우저에서 오는 모든 요청의 입구 ---------- */

var TT_ = null; // 이번 요청에 같이 온 선생님 토큰
/** 이 이름들은 입구로 부를 수 없어요. (편집기·트리거 전용) */
var API_DENY_ = { api: 1, doGet: 1, include: 1, setupAll: 1, setupCommon: 1, connectCommonDb: 1, upgradeCommon: 1, autoRotateRoles: 1 };

/**
 * 화면은 서버 함수를 모두 api(선생님 토큰, 함수 이름, 인자) 로 불러요.
 * 이름 끝에 _ 가 붙은 내부 함수는 부를 수 없어요. 권한 검사는 각 함수가 해요.
 */
function api(tt, fn, args) {
  fn = String(fn || '');
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(fn) || API_DENY_[fn]) throw new Error('할 수 없는 요청이에요.');
  // 이 앱이 만든 함수만 불러요. eval, Function 같은 자바스크립트 기본 함수는 막아요.
  var f = Object.prototype.hasOwnProperty.call(globalThis, fn) ? globalThis[fn] : null;
  if (typeof f !== 'function' || /\[native code\]/.test(Function.prototype.toString.call(f))) throw new Error('할 수 없는 요청이에요.');
  TT_ = tt ? String(tt) : null;
  return f.apply(null, Array.isArray(args) ? args : []);
}

/* ---------- 선생님 비밀번호 로그인 ---------- */

var TEACHER_FAIL_MAX = 5;   // 5번 틀리면
var TEACHER_LOCK_SEC = 900; // 15분 쉬어요
var TEACHER_PW_MIN = 8;

function teacherPwSet_() { return !!props_().getProperty('TEACHER_PW_HASH'); }
function teacherPwStamp_() { return String(props_().getProperty('TEACHER_PW_HASH') || '').slice(0, 10); }
function teacherPwOk_(password) {
  var p = props_(), hash = p.getProperty('TEACHER_PW_HASH');
  return !!hash && !!password && hashPassword_(String(password), String(p.getProperty('TEACHER_PW_SALT'))) === hash;
}
function issueTeacherToken_() {
  var token = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('ttok:' + token, JSON.stringify({ pw: teacherPwStamp_() }), TOKEN_HOURS * 3600);
  return token;
}
/** 비밀번호를 바꾸면 예전 토큰은 저절로 끝나요. */
function teacherTokenOk_(tt) {
  var raw = CacheService.getScriptCache().get('ttok:' + tt);
  if (!raw) return false;
  var stamp = teacherPwStamp_();
  return !!stamp && JSON.parse(raw).pw === stamp;
}

function teacherLogin(password) {
  if (!teacherPwSet_()) return { ok: false, msg: '아직 선생님 비밀번호를 만들지 않았어요. 편집기의 [배포] → [테스트 배포] 주소로 들어가 [기능 설정]에서 만들어 주세요.' };
  var c = CacheService.getScriptCache();
  var fails = Number(c.get('tfail') || 0);
  if (fails >= TEACHER_FAIL_MAX) return { ok: false, msg: '비밀번호를 여러 번 틀려서 15분 동안 쉬어요.' };
  if (!teacherPwOk_(password)) {
    c.put('tfail', String(fails + 1), TEACHER_LOCK_SEC);
    var left = TEACHER_FAIL_MAX - fails - 1;
    return { ok: false, msg: left > 0 ? '비밀번호가 맞지 않아요. (남은 기회 ' + left + '번)' : '5번 틀려서 15분 동안 쉬어요.' };
  }
  c.remove('tfail');
  return { ok: true, token: issueTeacherToken_() };
}

function teacherLogout(tt) {
  if (tt) CacheService.getScriptCache().remove('ttok:' + String(tt));
  return true;
}

/** 선생님 비밀번호 만들기·바꾸기. 비밀번호로 들어온 경우에는 지금 비밀번호도 확인해요. */
function setTeacherPassword(oldPw, newPw) {
  var t = requireTeacher_();
  newPw = String(newPw || '');
  if (newPw.length < TEACHER_PW_MIN) throw new Error('비밀번호는 ' + TEACHER_PW_MIN + '자 이상으로 만들어 주세요.');
  if (/^\d+$/.test(newPw)) throw new Error('숫자만으로는 만들 수 없어요. 글자를 섞어 주세요.');
  if (t.viaPassword && teacherPwSet_() && !teacherPwOk_(oldPw)) throw new Error('지금 비밀번호가 맞지 않아요.');
  return withLock_(function () {
    var salt = newSalt_();
    props_().setProperties({ TEACHER_PW_SALT: salt, TEACHER_PW_HASH: hashPassword_(newPw, salt) });
    return { ok: true, token: t.viaPassword ? issueTeacherToken_() : null };
  });
}

function requireTeacher_() {
  var t = teacherOrNull_();
  if (!t) throw new Error('담임 선생님만 할 수 있어요. 로그인이 끝났다면 화면을 새로 고치고 다시 로그인해 주세요.');
  ACTOR_ = t.email || t;
  return t;
}

/* ---------- 학생 토큰 ---------- */

/** 비밀번호가 바뀌면 달라지는 짧은 지문. 초기화하면 예전 로그인은 저절로 끝나요. */
function pwStamp_(acc) { return acc ? String(acc.passwordHash || '').slice(0, 10) : ''; }

function issueToken_(studentId, scope) {
  var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  var ttl = scope === 'setup' ? SETUP_TOKEN_MINUTES * 60 : TOKEN_HOURS * 3600;
  CacheService.getScriptCache().put('tok:' + token, JSON.stringify({ sid: String(studentId), scope: scope, pw: pwStamp_(findAccount_(studentId)) }), ttl);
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
  var acc = scope === 'setup' ? findAccount_(t.sid) : studentAccountCached_(t.sid);
  if (!acc || acc.status !== 'active' || isTrue_(acc.locked) || (t.pw !== undefined && t.pw !== pwStamp_(acc))) {
    dropToken_(token);
    throw new Error('지금은 들어올 수 없어요. 선생님께 확인해 주세요.');
  }
  ACTOR_ = 'student';
  return acc;
}

/**
 * 학생 화면이 자주 부를 때(실시간 질문 등) 계정을 시트에서 매번 읽지 않게 60초 기억해요.
 * accounts 탭을 고치면(잠금, 초기화, 비밀번호 바꾸기, 쉬게 하기) 바로 버전이 바뀌어서 예전 값은 쓰지 않아요.
 * 비밀번호 해시·salt·처음 비밀번호는 캐시에 넣지 않아요. (해시는 앞 10글자 지문만)
 */
function studentAccountCached_(sid) {
  var db = String(props_().getProperty('CLASS_DB_ID') || '');
  return cached_('acc', 'a:' + db.slice(-12) + ':' + String(sid), 60, function () {
    var acc = findAccount_(sid);
    if (!acc) return null;
    var o = {};
    Object.keys(acc).forEach(function (k) {
      if (k === 'salt' || k === 'firstPin') return;
      var v = acc[k];
      if (Object.prototype.toString.call(v) === '[object Date]') v = v.toISOString();
      o[k] = v;
    });
    o.passwordHash = pwStamp_(acc);
    return o;
  });
}

// ==================== db.gs ====================
/**
 * 담임 도우미 - 시트 읽고 쓰기 공통 함수
 * 모든 탭은 1행이 머리글이고, 첫 열은 id 예요.
 */

function props_() {
  return PropertiesService.getScriptProperties();
}

// 한 번 실행하는 동안 같은 파일과 탭을 여러 번 읽지 않도록 기억해 둬요.
var MEMO_ = { files: {}, tables: {} };

function openByProp_(key) {
  var id = props_().getProperty(key);
  if (!id) throw new Error('아직 설치가 안 됐어요. setupAll 을 먼저 실행해 주세요.');
  if (!MEMO_.files[id]) MEMO_.files[id] = SpreadsheetApp.openById(id);
  return MEMO_.files[id];
}

function forget_(ss, tab) {
  delete MEMO_.tables[ss.getId() + '|' + tab];
}

/** 우리 반 학급 DB */
function classDb_() { return openByProp_('CLASS_DB_ID'); }

/** 우리 반 비공개 DB (학생 이름, 민감한 기록). 담임 확인을 거친 함수에서만 써요. */
function privateDb_() { return openByProp_('PRIVATE_DB_ID'); }

/** 학교 공통 DB. 연결 안 됐거나 열 수 없으면 null */
function commonDbOrNull_() {
  var id = props_().getProperty('COMMON_DB_ID');
  if (!id) return null;
  if (MEMO_.files[id] !== undefined) return MEMO_.files[id];
  try { MEMO_.files[id] = SpreadsheetApp.openById(id); } catch (e) { MEMO_.files[id] = null; }
  return MEMO_.files[id];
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
  var memoKey = ss.getId() + '|' + tab;
  if (MEMO_.tables[memoKey]) return MEMO_.tables[memoKey].map(function (o) { return Object.assign({}, o); });
  var values = sheet_(ss, tab).getDataRange().getValues();
  var header = values.shift();
  var out = [];
  values.forEach(function (r) {
    if (r.join('') === '') return;
    var o = {};
    header.forEach(function (k, j) {
      var v = r[j];
      // cell_ 이 붙인 ' 가 '일반 텍스트' 칸에서는 그대로 남아요. 읽을 때 떼어 내요.
      if (typeof v === 'string' && /^'[=+\-@\t\r]/.test(v)) v = v.slice(1);
      o[k] = v;
    });
    out.push(o);
  });
  MEMO_.tables[memoKey] = out;
  return out.map(function (o) { return Object.assign({}, o); });
}

/** key, value 두 열로 된 탭을 {key: value} 로 읽어요. */
function readKeyValues_(ss, tab) {
  var m = {};
  readTable_(ss, tab).forEach(function (r) { m[r.key] = r.value; });
  return m;
}

/** key, value 탭에 값을 써요. 없으면 새 줄을 만들어요. */
function setKeyValue_(ss, tab, key, value, note) {
  return upsert_(ss, tab, function (r) { return String(r.key) === key; }, function (old) { return old ? { value: value } : { key: key, value: value, note: note || '' }; });
}

/**
 * 시트에 쓸 값을 안전하게 바꿔요.
 * = + - @ 로 시작하는 글은 시트가 수식으로 읽어서 다른 탭 내용을 끌어올 수 있어요.
 * 앞에 ' 를 붙이면 그냥 글자로 저장돼요. (읽을 때는 ' 가 보이지 않아요)
 */
function cell_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) return "'" + v;
  return v;
}
/** 데이터 구조(SCHEMA)에는 있는데 시트에 아직 없는 열이 있으면 멈춰요. 그냥 쓰면 값이 조용히 사라져요. */
function needCols_(tab, header, keys) {
  if (typeof SCHEMA === 'undefined') return;
  var cols = (SCHEMA['class'] && SCHEMA['class'][tab]) || (SCHEMA['private'] && SCHEMA['private'][tab]) || (SCHEMA.common && SCHEMA.common[tab]) || [];
  var miss = keys.filter(function (k) { return cols.indexOf(k) >= 0 && header.indexOf(k) < 0; });
  if (miss.length) throw new Error('새 버전에 필요한 칸(' + tab + '.' + miss.join(', ') + ')이 시트에 없어요. Apps Script 편집기에서 setupAll 을 한 번 실행해 주세요.');
}

/** 지금 기록하는 사람. 학생이 쓴 기록에는 학교 이메일을 남기지 않아요. */
var ACTOR_ = null;
function actor_() { return ACTOR_ || Session.getActiveUser().getEmail() || 'student'; }

/** 한 줄을 추가해요. id, createdAt, createdBy 는 자동으로 채워요. */
function appendRecord_(ss, tab, obj) {
  forget_(ss, tab);
  touched_(tab);
  return withLock_(function () {
    var sh = sheet_(ss, tab);
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    obj.id = obj.id || newId_(tab);
    obj.createdAt = obj.createdAt || new Date();
    obj.createdBy = obj.createdBy || actor_();
    needCols_(tab, header, Object.keys(obj));
    sh.appendRow(header.map(function (k) { return cell_(obj[k]); }));
    return obj;
  });
}

/** id 로 찾은 줄의 일부 열만 고쳐요. */
function updateRecord_(ss, tab, id, patch) {
  forget_(ss, tab);
  touched_(tab);
  return withLock_(function () {
    var sh = sheet_(ss, tab);
    var values = sh.getDataRange().getValues();
    var header = values[0];
    needCols_(tab, header, Object.keys(patch));
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0]) === String(id)) {
        Object.keys(patch).forEach(function (k) {
          var j = header.indexOf(k);
          if (j >= 0) sh.getRange(i + 1, j + 1).setValue(cell_(patch[k]));
        });
        return true;
      }
    }
    throw new Error('고칠 기록을 찾지 못했어요. (' + tab + ')');
  });
}

var LOCK_DEPTH_ = 0;
/** 여러 명이 동시에 써도 줄이 꼬이지 않게 한 번에 한 명씩 써요. 안에서 또 불러도 괜찮아요. */
function withLock_(fn) {
  if (LOCK_DEPTH_ > 0) return fn();
  var lock = LockService.getScriptLock();
  try { lock.waitLock(25000); } catch (e) { throw new Error('지금 쓰는 사람이 많아요. 잠시 뒤에 다시 눌러 주세요.'); }
  LOCK_DEPTH_++;
  try { var r = fn(); SpreadsheetApp.flush(); return r; } finally { LOCK_DEPTH_--; lock.releaseLock(); flushTouched_(); }
}

/** 잠금을 바로 못 얻으면 그냥 건너뛰어요. (로그인 기록처럼 빠져도 괜찮은 것) */
function tryLock_(fn) {
  if (LOCK_DEPTH_ > 0) return fn();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1500)) return null;
  LOCK_DEPTH_++;
  try { var r = fn(); SpreadsheetApp.flush(); return r; } finally { LOCK_DEPTH_--; lock.releaseLock(); flushTouched_(); }
}

/**
 * 잠금 안에서 시트를 새로 읽고, match 에 맞는 줄이 있으면 고치고 없으면 새로 써요.
 * 두 번 눌러도 줄이 두 개 생기지 않아요. decide(old) 가 돌려준 값으로 고치거나(객체), 막아요(throw).
 */
function upsert_(ss, tab, match, decide) {
  return withLock_(function () {
    forget_(ss, tab);
    var old = readTable_(ss, tab).filter(match)[0] || null;
    var obj = decide(old);
    if (!obj) return old;
    if (old) { updateRecord_(ss, tab, old.id, obj); return Object.assign(old, obj); }
    return appendRecord_(ss, tab, obj);
  });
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

/** id 로 찾은 줄을 지워요. */
function deleteRecord_(ss, tab, id) {
  forget_(ss, tab);
  touched_(tab);
  return withLock_(function () {
    var sh = sheet_(ss, tab);
    var values = sh.getDataRange().getValues();
    for (var i = values.length - 1; i >= 1; i--) {
      if (String(values[i][0]) === String(id)) { sh.deleteRow(i + 1); return true; }
    }
    return false;
  });
}

/** 여러 줄을 한 번에 추가해요. */
function appendRecords_(ss, tab, objs) {
  forget_(ss, tab);
  if (!objs.length) return [];
  touched_(tab);
  return withLock_(function () {
    var sh = sheet_(ss, tab);
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    var by = actor_();
    needCols_(tab, header, Object.keys(objs[0]));
    var rows = objs.map(function (o) {
      o.id = o.id || newId_(tab); o.createdAt = o.d || o.createdAt || new Date(); o.createdBy = o.createdBy || by;
      return header.map(function (k) { return cell_(o[k]); });
    });
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, header.length).setValues(rows);
    return objs;
  });
}

/** 시트의 날짜 값을 'yyyy-MM-dd' 글자로 바꿔요. */
function fmtDate_(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd');
  return String(v).slice(0, 10);
}

/** 'yyyy-MM-dd' 에 days 일을 더해요. */
function addDays_(iso, days) {
  var d = new Date(iso + 'T12:00:00+09:00');
  d.setDate(d.getDate() + days);
  return Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd');
}

/** 학생을 가리키는 열쇠: 계정이 있으면 학생 ID, 없으면 명단 id */
function studentKey_(r) {
  return String(r.studentId || r.id);
}

/** 담임용: 명단 [{key, number, name, studentId}] 번호순 */
function rosterList_() {
  return readTable_(privateDb_(), 'roster').map(function (r) {
    return { key: studentKey_(r), number: Number(r.number), name: String(r.name), studentId: String(r.studentId || '') };
  }).sort(function (a, b) { return a.number - b.number; });
}

/* ---------- 짧은 캐시 (자주 묻는 화면이 시트를 덜 읽게) ---------- */

/*
 * 캐시 묶음마다 "버전" 을 CacheService 에 둬요. 시트가 바뀌면 버전을 새로 바꿔서 예전 캐시를 한꺼번에 버려요.
 * 버전은 쓰기가 끝나고(flush 뒤) 바꿔요. 그래서 바뀌기 전 내용이 새 버전으로 남지 않아요.
 *   acc : 학생 계정 (accounts)          → requireStudent_
 *   cfg : 학급 설정 (classSettings)     → enabled_
 *   ph  : 사진이 붙는 탭               → photoAllowed_
 */
var CACHE_GROUPS_ = { accounts: ['acc'], classSettings: ['cfg'], annualSlots: ['slt'], classCalendar: ['slt'], classEvents: ['slt'], baseTimetable: ['slt'], materials: ['ph'], assignmentSubs: ['ph'], boardPosts: ['ph'], album: ['ph'] };
var TOUCHED_ = {};

/** 이 탭이 바뀐다고 적어 둬요. 쓰기 함수는 모두 withLock_ 안에서 쓰고, 가장 바깥 잠금이 끝날 때(flush 뒤) 버전을 바꿔요. */
function touched_(tab) {
  (CACHE_GROUPS_[tab] || []).forEach(function (g) { TOUCHED_[g] = true; });
}
function flushTouched_() {
  if (LOCK_DEPTH_ > 0) return;
  var gs = Object.keys(TOUCHED_);
  if (!gs.length) return;
  TOUCHED_ = {};
  gs.forEach(bumpCacheVer_);
}
function cacheVer_(group) {
  var c = CacheService.getScriptCache(), k = 'ver:' + group, v = c.get(k);
  if (!v) { v = Utilities.getUuid().slice(0, 8); c.put(k, v, 21600); }
  return v;
}
function bumpCacheVer_(group) {
  try { CacheService.getScriptCache().put('ver:' + group, Utilities.getUuid().slice(0, 8), 21600); } catch (e) {}
}
/** group 버전이 같은 동안 key 값을 sec 초 기억해요. 너무 크면(90KB 넘게) 기억하지 않아요. */
function cached_(groups, key, sec, make) {
  groups = [].concat(groups);
  // 이번 실행에서 방금 바꾼 묶음이면 캐시를 쓰지 않고 새로 읽어요.
  if (groups.some(function (g) { return TOUCHED_[g]; })) return make();
  var c = CacheService.getScriptCache();
  var k = 'cc:' + groups.map(cacheVer_).join('.') + ':' + key;
  var raw = null;
  try { raw = c.get(k); } catch (e) {}
  if (raw) { try { return JSON.parse(raw); } catch (e) {} }
  var v = make();
  try { var s = JSON.stringify(v); if (s.length < 90000) c.put(k, s, sec); } catch (e) {}
  return v;
}

/**
 * match(줄) 이 true 인 줄을 한 번에 지우고 지운 줄 목록을 돌려줘요.
 * 시트를 한 번 읽고, 처음 지우는 줄부터 아래를 남길 줄로 다시 쓴 뒤 남은 끝 줄을 비워요.
 */
function deleteRecords_(ss, tab, match) {
  forget_(ss, tab);
  touched_(tab);
  return withLock_(function () {
    var sh = sheet_(ss, tab);
    var values = sh.getDataRange().getValues();
    var header = values[0];
    var removed = [], keep = [], first = -1;
    for (var i = 1; i < values.length; i++) {
      var r = values[i];
      if (r.join('') !== '') {
        var o = {};
        header.forEach(function (k, j) {
          var v = r[j];
          if (typeof v === 'string' && /^'[=+\-@\t\r]/.test(v)) v = v.slice(1);
          o[k] = v;
        });
        if (match(o)) { removed.push(o); if (first < 0) first = i; continue; }
      }
      if (first >= 0) keep.push(r);
    }
    if (!removed.length) return [];
    // first = 처음 지운 줄(0부터, 머리글 = 0). 그 아래를 남길 줄로 채우고 끝을 비워요.
    var n = values.length - first, w = header.length;
    if (keep.length) sh.getRange(first + 1, 1, keep.length, w).setValues(keep.map(function (r) { return r.slice(0, w).map(cell_); }));
    if (n > keep.length) sh.getRange(first + 1 + keep.length, 1, n - keep.length, w).clearContent();
    forget_(ss, tab);
    return removed;
  });
}

// ==================== settings.gs ====================
/**
 * 담임 도우미 - 기능 켜고 끄기, 학생 화면 모드, 이름 가리기
 * 우리 반 설정은 학급 DB의 classSettings 탭에 있어요.
 */

// 기능 목록 (group = 왼쪽 메뉴 묶음). 3.0.0부터 메뉴를 7개 묶음으로 다시 짰어요.
var MODULES = [
  { id: 'notes', name: '알림장', desc: '날짜별 알림장, 학생·학부모 확인', group: '오늘' },
  { id: 'board', name: '학생 첫 화면 공지', desc: '학생 화면 맨 위에 보이는 공지 (기간 지정)', group: '오늘' },
  { id: 'calendar', name: '학급 달력', desc: '학교 일정은 자동, 우리 반 일정은 설정에서', group: '오늘' },
  { id: 'submit', name: '준비물·숙제 확인', desc: '홈에서 바로 확인, 학생 "챙겼어요"', group: '오늘' },
  { id: 'links', name: '바로가기', desc: '자주 쓰는 사이트 모음', group: '오늘' },
  { id: 'timetable', name: '시간표·급식', desc: '나이스에서 자동으로 (인증키 필요)', group: '오늘' },
  { id: 'tts', name: '소리로 듣기', desc: '알림을 읽어 줘요 (저학년)', group: '오늘' },
  { id: 'tools', name: '수업 도구', desc: '뽑기(랜덤·사다리·룰렛·카드·순서), 타이머, 모둠 나누기', group: '학급살이' },
  { id: 'groups', name: '모둠·모둠 점수', desc: '모둠 만들기, 점수판', group: '학급살이' },
  { id: 'roles', name: '1인 1역', desc: '정한 주기마다 자동 교대', group: '학급살이' },
  { id: 'money', name: '학급 화폐·가게', desc: '통장, 월급, 가게', group: '학급살이' },
  { id: 'seating', name: '자리 배치', desc: '조건을 넣어 자동 배치', group: '학급살이' },
  { id: 'rules', name: '우리 반 약속·다모임', desc: '약속 제안, 다모임 안건', group: '학급살이' },
  { id: 'polls', name: '학급 투표', desc: '익명 투표 가능', group: '학급살이' },
  { id: 'materials', name: '학습 자료', desc: '링크·영상·사진 자료 모음', group: '배움터' },
  { id: 'assign', name: '온라인 과제', desc: '글·링크·사진으로 제출, 도장과 한마디', group: '배움터' },
  { id: 'boards', name: '함께 보드', desc: '패들렛처럼 글·사진 모으기', group: '배움터' },
  { id: 'live', name: '실시간 질문', desc: '워드클라우드, 바로 투표, 한 줄 답', group: '배움터' },
  { id: 'surveys', name: '설문', desc: '여러 문항 설문, 결과 바로 보기', group: '배움터' },
  { id: 'quiz', name: '퀴즈 대회', desc: '선생님이 낸 문제 풀기', group: '배움터' },
  { id: 'album', name: '우리 반 앨범', desc: '사진을 줄여서 드라이브에 보관', group: '배움터' },
  { id: 'goals', name: '나의 목표와 돌아보기', desc: '이달의 목표, 실천, 돌아보기', group: '꿈·성장' },
  { id: 'reading', name: '독서 기록', desc: '읽은 책, 별점, 한 줄 감상', group: '꿈·성장' },
  { id: 'dreams', name: '꿈 카드', desc: '꿈, 까닭, 지금 할 수 있는 일', group: '꿈·성장' },
  { id: 'journal', name: '배움 일기', desc: '하교 전 한 줄', group: '꿈·성장' },
  { id: 'mood', name: '마음 날씨', desc: '학생이 하루 한 번 마음 날씨를 골라요', group: '마음·관계' },
  { id: 'talk', name: '선생님께 할 말', desc: '고민을 알리는 곳 (이름 없이 보내기 가능)', group: '마음·관계' },
  { id: 'friends', name: '교우관계 지도', desc: '긍정 문항 설문, 결과는 선생님만', group: '마음·관계' },
  { id: 'belonging', name: '우리 반 마음 설문 (소속감)', desc: '일주일에 한 번 세 문항', group: '마음·관계' },
  { id: 'conflict', name: '갈등 해결 신청', desc: '다툼이 있을 때 대화 시간 신청', group: '마음·관계' },
  { id: 'praise', name: '칭찬 릴레이·온도계', desc: '친구 칭찬, 선생님 승인 후 공개', group: '마음·관계' },
  { id: 'manitto', name: '마니또', desc: '짝 자동 배정, 공개일에 공개', group: '마음·관계' },
  { id: 'curriculum', name: '교육과정 설계', desc: '시수 편제, 학사일정·행사, 기초·연간시간표, 시수 점검', group: '교육과정' },
  { id: 'progress', name: '진도표', desc: '교과·창체 진도를 붙여넣으면 날짜에 맞게 배치', group: '교육과정' },
  { id: 'autonomy', name: '학교자율시간', desc: '설계 마법사, 시수 확보, 차시 계획, 계획서 출력', group: '교육과정' },
  { id: 'weekly', name: '주간학습안내', desc: '시간표·진도로 자동 작성, 학생·학부모에게 보이기', group: '교육과정' },
  { id: 'evaluation', name: '평가 기록', desc: '수행·단원평가 결과, 교과 학기말 의견', group: '상담·기록' },
  { id: 'records', name: '관찰 누가기록', desc: '선생님만 보기', group: '상담·기록' },
  { id: 'counsel', name: '상담·지원 기록', desc: '학생·학부모 상담, 지원 계획, 보호자 연락, 긍정 행동', group: '상담·기록' },
  { id: 'parent', name: '학부모 화면', desc: '알림장·가정통신문·우리 아이 소식·상담 예약', group: '학부모' }
];
// 처음 설치하면 시간표·급식(인증키 필요)만 빼고 모두 켜져요. 쓰지 않는 기능은 설정에서 끄면 돼요.
var DEFAULT_MODULES = MODULES.filter(function (m) { return m.id !== 'timetable'; }).map(function (m) { return m.id; }).join(',');
var MODULES_VERSION = '4';
// 버전마다 새로 생긴 기능 (예전 버전에서 올라오면 이것만 켜요. 선생님이 끈 기능은 그대로)
var MODULES_NEW_ = { '4': ['curriculum', 'progress', 'autonomy', 'weekly', 'evaluation'] };
// 예전 이름 → 새 이름
var MODULE_ALIAS = { picker: 'tools' };

function parseModules_(raw) {
  var on = (raw === undefined || raw === null || raw === '' ? DEFAULT_MODULES : String(raw)).split(',').map(function (s) { s = s.trim(); return MODULE_ALIAS[s] || s; });
  return MODULES.map(function (m) { return { id: m.id, name: m.name, desc: m.desc, group: m.group, on: on.indexOf(m.id) >= 0 }; });
}

/**
 * 3.0.0 이전에 설치한 반: 새로 생긴 기능과 2단계 기능을 한 번 모두 켜요(선생님이 끈 시간표는 그대로).
 * 담임이 화면을 열 때 한 번만 실행돼요.
 */
function migrateModules_() {
  var info = classInfo_();
  if (String(info.modulesVersion || '') === MODULES_VERSION) return;
  var cur = parseModules_(info.enabledModules).filter(function (m) { return m.on; }).map(function (m) { return m.id; });
  var from = String(info.modulesVersion || '');
  var add = from === '3' ? MODULES_NEW_['4'] : MODULES.map(function (m) { return m.id; }).filter(function (id) { return id !== 'timetable'; });
  add.forEach(function (id) { if (cur.indexOf(id) < 0) cur.push(id); });
  withLock_(function () {
    setKeyValue_(classDb_(), 'classSettings', 'enabledModules', cur.join(','), '켜진 기능');
    setKeyValue_(classDb_(), 'classSettings', 'modulesVersion', MODULES_VERSION, '기능 목록 버전');
  });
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
   "showStudents",
   "periods",
   "subjectMap",
   "kind",
   "classes"
  ],
  "schoolCalendar": [
   "startDate",
   "endDate",
   "kind",
   "name",
   "grades"
  ],
  "schoolHours": [
   "grade",
   "subject",
   "hours",
   "term1",
   "term2",
   "note"
  ],
  "schoolBell": [
   "period",
   "start",
   "end"
  ],
  "specialRooms": [
   "grade",
   "classNo",
   "term",
   "day",
   "period",
   "subject",
   "place",
   "teacher"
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
   "lastLoginAt",
   "firstPin"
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
   "showParents",
   "periods",
   "subjectMap",
   "evKind"
  ],
  "courseHours": [
   "subject",
   "base",
   "planned",
   "term1",
   "term2",
   "note"
  ],
  "classCalendar": [
   "startDate",
   "endDate",
   "kind",
   "name",
   "action",
   "refId"
  ],
  "baseTimetable": [
   "term",
   "day",
   "period",
   "subject",
   "place"
  ],
  "annualSlots": [
   "date",
   "period",
   "subject",
   "kind",
   "eventId",
   "memo",
   "autonomyId"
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
   "response",
   "selfChecked"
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
   "closesAt",
   "tally"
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
   "open"
  ],
  "quizAnswers": [
   "quizId",
   "studentId",
   "answers",
   "score"
  ],
  "notes": [
   "date",
   "body",
   "forParents"
  ],
  "noteReads": [
   "noteId",
   "who",
   "readAt"
  ],
  "links": [
   "title",
   "url",
   "audience",
   "order"
  ],
  "groups": [
   "name",
   "members",
   "color",
   "active",
   "setName"
  ],
  "groupPoints": [
   "groupId",
   "amount",
   "reason",
   "date",
   "period"
  ],
  "classMoney": [
   "studentId",
   "amount",
   "reason",
   "kind",
   "date",
   "ref"
  ],
  "shopItems": [
   "name",
   "price",
   "stock",
   "description",
   "active"
  ],
  "shopOrders": [
   "itemId",
   "studentId",
   "price",
   "status",
   "itemName",
   "decidedAt"
  ],
  "materials": [
   "title",
   "body",
   "links",
   "fileId",
   "thumbId",
   "subject",
   "targetDate",
   "pinned",
   "visible"
  ],
  "assignments": [
   "title",
   "body",
   "dueDate",
   "submitType",
   "open",
   "taskId"
  ],
  "assignmentSubs": [
   "assignmentId",
   "studentId",
   "text",
   "fileIds",
   "thumbIds",
   "status",
   "feedback",
   "stamp",
   "submittedAt",
   "late"
  ],
  "boards": [
   "title",
   "prompt",
   "open",
   "needApproval",
   "authorMode",
   "allowLikes",
   "layout",
   "columns"
  ],
  "boardPosts": [
   "boardId",
   "authorId",
   "text",
   "fileId",
   "thumbId",
   "approved",
   "hidden",
   "likes",
   "color",
   "column"
  ],
  "liveQuestions": [
   "question",
   "kind",
   "options",
   "scaleMax",
   "open",
   "anonymous"
  ],
  "liveAnswers": [
   "questionId",
   "studentId",
   "text"
  ],
  "surveys": [
   "title",
   "intro",
   "questions",
   "anonymous",
   "open",
   "closesAt",
   "forStudents",
   "forParents"
  ],
  "surveyResponses": [
   "surveyId",
   "respondentId",
   "answers"
  ],
  "album": [
   "albumName",
   "caption",
   "fileId",
   "thumbId",
   "date",
   "audience"
  ],
  "goals": [
   "studentId",
   "period",
   "goal",
   "steps",
   "status",
   "reflection",
   "teacherComment",
   "periodType",
   "rating",
   "stamp"
  ],
  "readingLogs": [
   "studentId",
   "title",
   "author",
   "date",
   "rating",
   "oneLine",
   "teacherComment"
  ],
  "dreamCards": [
   "studentId",
   "term",
   "dream",
   "why",
   "likes",
   "nowDo",
   "roleModel",
   "teacherComment"
  ],
  "parents": [
   "studentId",
   "label",
   "codeHash",
   "salt",
   "status",
   "lastLoginAt",
   "failCount"
  ],
  "letters": [
   "title",
   "body",
   "link",
   "needsReply",
   "replyOptions",
   "dueDate"
  ],
  "letterReplies": [
   "letterId",
   "studentId",
   "choice",
   "comment",
   "readAt"
  ],
  "counselingSlots": [
   "date",
   "time",
   "minutes",
   "status",
   "studentId",
   "method",
   "topic",
   "noteId"
  ],
  "progress": [
   "subject",
   "term",
   "seq",
   "unit",
   "content",
   "pages",
   "standards",
   "keyword",
   "fixedDate",
   "fixedPeriod",
   "note",
   "reason",
   "groupTheme",
   "skip"
  ],
  "weeklyNotes": [
   "weekStart",
   "morning",
   "notice",
   "materials",
   "homework",
   "published",
   "schoolNotice",
   "cells"
  ],
  "autonomyCourses": [
   "name",
   "type",
   "grade",
   "hours1",
   "hours2",
   "mode",
   "weekly",
   "status",
   "related",
   "abbr",
   "purpose",
   "contents",
   "standards",
   "evalPlan",
   "approval",
   "checklist",
   "placement",
   "note"
  ],
  "autonomyLessons": [
   "courseId",
   "seq",
   "topic",
   "activity",
   "standards",
   "evaluate",
   "term",
   "date",
   "period"
  ],
  "autonomySources": [
   "courseId",
   "subject",
   "term",
   "hours",
   "note"
  ],
  "evalPlans": [
   "subject",
   "term",
   "unit",
   "standard",
   "element",
   "method",
   "timing",
   "high",
   "mid",
   "low",
   "kind",
   "maxScore",
   "autonomyId",
   "order"
  ]
 },
 "private": {
  "parentCodes": [
   "studentId",
   "code"
  ],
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
   "status",
   "scheduledDate",
   "kind"
  ],
  "counselingNotes": [
   "studentId",
   "date",
   "requestId",
   "summary",
   "agreements",
   "nextCheckDate",
   "target",
   "method"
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
  ],
  "evalResults": [
   "planId",
   "studentId",
   "level",
   "score",
   "note"
  ],
  "termComments": [
   "studentId",
   "subject",
   "term",
   "text"
  ]
 }
};

// 아직 쓰지 않는 탭 (2.5·3단계, 탭 색을 회색으로 표시)
var LATER_TABS = ["staffNotices"];

// 글자가 아닌 열 (숫자, 참/거짓, 날짜). 나머지 열은 모두 "일반 텍스트" 형식으로 둬요.
var NONTEXT_COLS = {"settings": ["createdAt"], "schoolEvents": ["createdAt", "date", "endDate", "showStudents"], "schoolCalendar": ["createdAt", "startDate", "endDate"], "schoolHours": ["createdAt", "grade", "hours", "term1", "term2"], "schoolBell": ["createdAt", "period"], "specialRooms": ["createdAt", "grade", "classNo", "day", "period"], "crisisContacts": ["createdAt"], "staffNotices": ["createdAt", "pinned"], "classSettings": ["createdAt"], "accounts": ["createdAt", "number", "mustChange", "nameVerified", "failCount", "locked", "lastLoginAt"], "notices": ["createdAt", "startDate", "endDate", "pinned"], "classEvents": ["createdAt", "date", "showStudents", "showParents"], "courseHours": ["createdAt", "base", "planned", "term1", "term2"], "classCalendar": ["createdAt", "startDate", "endDate"], "baseTimetable": ["createdAt", "term", "day", "period"], "annualSlots": ["createdAt", "period"], "tasks": ["createdAt", "dueDate", "archived"], "submissions": ["createdAt", "checkedAt", "selfChecked"], "roles": ["createdAt", "seats", "order"], "roleAssignments": ["createdAt", "startDate"], "roleChecks": ["createdAt", "date", "done"], "talks": ["createdAt", "at"], "rules": ["createdAt"], "meetingItems": ["createdAt", "meetingDate"], "polls": ["createdAt", "anonymous", "closesAt"], "pollVotes": ["createdAt"], "praises": ["createdAt", "approved"], "manitto": ["createdAt", "revealDate"], "seating": ["createdAt", "date"], "quizzes": ["createdAt", "open"], "quizAnswers": ["createdAt", "score"], "notes": ["createdAt", "date", "forParents"], "noteReads": ["createdAt", "readAt"], "links": ["createdAt", "order"], "groups": ["createdAt", "active"], "groupPoints": ["createdAt", "amount", "date", "period"], "classMoney": ["createdAt", "amount", "date"], "shopItems": ["createdAt", "price", "stock", "active"], "shopOrders": ["createdAt", "price", "decidedAt"], "materials": ["createdAt", "targetDate", "pinned", "visible"], "assignments": ["createdAt", "dueDate", "open"], "assignmentSubs": ["createdAt", "submittedAt", "late"], "boards": ["createdAt", "open", "needApproval", "allowLikes"], "boardPosts": ["createdAt", "approved", "hidden", "column"], "liveQuestions": ["createdAt", "scaleMax", "open", "anonymous"], "liveAnswers": ["createdAt"], "surveys": ["createdAt", "anonymous", "open", "closesAt", "forStudents", "forParents"], "surveyResponses": ["createdAt"], "album": ["createdAt", "date"], "goals": ["createdAt", "rating"], "readingLogs": ["createdAt", "date", "rating"], "dreamCards": ["createdAt"], "parents": ["createdAt", "lastLoginAt", "failCount"], "letters": ["createdAt", "needsReply", "dueDate"], "letterReplies": ["createdAt", "readAt"], "counselingSlots": ["createdAt", "date", "minutes"], "progress": ["createdAt", "term", "seq", "fixedDate", "fixedPeriod", "skip"], "weeklyNotes": ["createdAt", "weekStart", "published"], "autonomyCourses": ["createdAt", "grade", "hours1", "hours2", "weekly"], "autonomyLessons": ["createdAt", "seq", "evaluate", "term", "date", "period"], "autonomySources": ["createdAt", "term", "hours"], "evalPlans": ["createdAt", "term", "maxScore", "order"], "parentCodes": ["createdAt"], "roster": ["createdAt", "number", "consentBasic", "consentCounseling", "consentPhoto", "consentDate"], "observations": ["createdAt", "date", "forRecord"], "loginLog": ["createdAt", "at"], "helpRequests": ["createdAt", "anonymous", "scheduledDate"], "counselingNotes": ["createdAt", "date", "nextCheckDate"], "supportPlans": ["createdAt", "checkDate"], "guardianContacts": ["createdAt", "date"], "behaviorGoals": ["createdAt", "active"], "behaviorChecks": ["createdAt", "date", "done"], "teacherJournal": ["createdAt", "date"], "moodChecks": ["createdAt", "date", "weather"], "friendSurveys": ["createdAt"], "belongingSurveys": ["createdAt", "q1", "q2", "q3"], "conflicts": ["createdAt"], "journals": ["createdAt", "date"], "evalResults": ["createdAt", "score"], "termComments": ["createdAt", "term"]};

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
  editorOnly_();
  checkTimeZone_();
  var p = props_();
  if (p.getProperty('CLASS_DB_ID')) {
    Logger.log('이미 설치되어 있어요. 새 버전에 필요한 탭과 열이 있는지 확인할게요.');
    upgradeSheets();
    Logger.log('공통 DB만 다시 연결하려면 connectCommonDb 를 실행하세요.');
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
    ['enabledModules', DEFAULT_MODULES, '켜진 기능'], ['modulesVersion', MODULES_VERSION, '기능 목록 버전'], ['rotationWeeks', 2, '1인 1역 교대 주기(주)']
  ].forEach(function (r) { appendRecord_(classDb, 'classSettings', { key: r[0], value: r[1], note: r[2] }); });

  Logger.log('설치가 끝났어요!');
  Logger.log('학급 DB: ' + classDb.getUrl());
  Logger.log('비공개 DB: ' + privDb.getUrl());
  if (SETUP.commonDbUrl) connectCommonDb();
  else Logger.log('공통 DB는 아직 연결 안 됐어요. 주소를 받으면 SETUP.commonDbUrl 에 넣고 connectCommonDb 를 실행하세요.');
}

/** 각 반 담임: 공통 DB 연결 (SETUP.commonDbUrl 에 주소를 넣고 실행) */
function connectCommonDb() {
  editorOnly_();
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
  editorOnly_();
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
    textCols_(sh, tab, header);
    if (LATER_TABS.indexOf(tab) >= 0) sh.setTabColor('#BCC0D2');
  });
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  return ss;
}

/**
 * [각 반 담임] 새 버전에서 탭이나 열이 늘어났을 때 실행해요.
 * 빠진 탭과 열만 더하고, 있던 기록은 그대로 둬요.
 */
function upgradeSheets() {
  requireTeacher_();
  var added = ensureTabs_(classDb_(), SCHEMA['class']).concat(ensureTabs_(privateDb_(), SCHEMA['private']));
  Logger.log(added.length ? '추가했어요: ' + added.join(', ') : '이미 최신 구조예요.');
  return added;
}

/** 빠진 탭과 열을 더하고, 글자 열을 "일반 텍스트" 형식으로 맞춰요. 있던 기록은 그대로 둬요. */
function ensureTabs_(ss, tabs) {
  var added = [];
  Object.keys(tabs).forEach(function (tab) {
    var header = ['id', 'createdAt', 'createdBy'].concat(tabs[tab]);
    var sh = ss.getSheetByName(tab);
    if (!sh) {
      sh = ss.insertSheet(tab);
      sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold').setBackground('#ECEDFB');
      sh.setFrozenRows(1);
      if (LATER_TABS.indexOf(tab) >= 0) sh.setTabColor('#BCC0D2');
      added.push(tab);
    } else {
      var have = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
      header.forEach(function (col) {
        if (have.indexOf(col) < 0) {
          sh.getRange(1, have.length + 1).setValue(col).setFontWeight('bold').setBackground('#ECEDFB');
          have.push(col);
          added.push(tab + '.' + col);
        }
      });
      header = have;
      if (LATER_TABS.indexOf(tab) < 0) { try { sh.setTabColor(null); } catch (e) {} }
    }
    textCols_(sh, tab, header);
  });
  return added;
}

/**
 * [총괄 관리자] 새 버전에서 공통 DB에 탭이나 열이 늘어났을 때 원본 프로젝트에서 실행해요.
 * 공통 DB 주소를 SETUP.commonDbUrl 이나 아래 따옴표 안에 넣고 실행하세요. 있던 내용은 그대로 둬요.
 */
var COMMON_DB_URL_FOR_UPGRADE = '';
function upgradeCommon() {
  editorOnly_();
  var url = COMMON_DB_URL_FOR_UPGRADE || SETUP.commonDbUrl || '';
  var m = String(url).match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (!m) throw new Error('COMMON_DB_URL_FOR_UPGRADE 에 공통 DB 주소를 넣어 주세요.');
  var added = ensureTabs_(SpreadsheetApp.openById(m[1]), SCHEMA.common);
  Logger.log(added.length ? '공통 DB에 추가했어요: ' + added.join(', ') : '공통 DB는 이미 최신 구조예요.');
  return added;
}

/**
 * 글자 열은 "일반 텍스트" 형식으로 둬요.
 * 그래야 아이디 50207, 날짜처럼 보이는 글(3/4), 2026-W48 같은 값이 숫자나 날짜로 바뀌지 않아요.
 */
function textCols_(sh, tab, header) {
  var skip = (typeof NONTEXT_COLS !== 'undefined' && NONTEXT_COLS[tab]) || ['createdAt'];
  var rows = sh.getMaxRows();
  header.forEach(function (col, j) {
    if (skip.indexOf(col) < 0) sh.getRange(1, j + 1, rows, 1).setNumberFormat('@');
  });
}

/**
 * 편집기에서 직접 실행할 때만 통과해요.
 * 웹앱에서 학생이 google.script.run 으로 설치 함수를 부르면 막아요.
 */
function editorOnly_() {
  var active = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  var me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (!active || active !== me) throw new Error('이 함수는 Apps Script 편집기에서만 실행할 수 있어요.');
}

/** 프로젝트 시간대가 서울이 아니면 알려 줘요. (트리거 시각이 어긋나요) */
function checkTimeZone_() {
  var tz = Session.getScriptTimeZone();
  if (tz !== 'Asia/Seoul') Logger.log('⚠ 프로젝트 시간대가 ' + tz + ' 이에요. 왼쪽 톱니바퀴(프로젝트 설정) → 시간대를 "(GMT+09:00) 서울"로 바꿔 주세요.');
  return tz;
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

/** 비밀번호를 알아볼 수 없는 값으로 바꿔요. 저장은 16진수(0-9a-f)로 해서 시트가 수식으로 착각하지 않아요. */
function hashPassword_(password, salt) { return hashBoth_(password, salt).hex; }
function hashBoth_(password, salt) {
  var v = salt + '|' + password + '|' + pepper_();
  var bytes = null;
  for (var i = 0; i < HASH_ROUNDS; i++) {
    bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, v, Utilities.Charset.UTF_8);
    v = Utilities.base64Encode(bytes);
  }
  return { b64: v, hex: toHex_(bytes) };
}
function toHex_(bytes) {
  return bytes.map(function (b) { var x = (b < 0 ? b + 256 : b).toString(16); return x.length < 2 ? '0' + x : x; }).join('');
}
/** 1.2.0 까지 저장한 값(base64)도 맞는지 봐요. */
function passwordOk_(password, acc) {
  var h = hashBoth_(String(password), String(acc.salt));
  var stored = String(acc.passwordHash || '').replace(/^'/, '');
  return stored === h.hex || stored === h.b64;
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
/** 한 학교 계정에서 10분 동안 40번 넘게 틀리면 잠깐 쉬게 해요. 친구 계정을 일부러 잠그는 장난을 줄여요. */
function callerKey_() { var e = String(Session.getActiveUser().getEmail() || '').toLowerCase(); return e ? 'lf:' + e : ''; }
function tooManyFails_() { var k = callerKey_(); return !!k && Number(CacheService.getScriptCache().get(k) || 0) >= 40; }
function countCallerFail_() {
  var c = CacheService.getScriptCache(), k = callerKey_();
  if (k) c.put(k, String(Number(c.get(k) || 0) + 1), 600);
}

function studentLogin(studentId, password) {
  if (!String(studentId || '').trim() || !password) return { ok: false, msg: '아이디와 비밀번호를 넣어 주세요.' };
  if (tooManyFails_()) return { ok: false, msg: '너무 많이 틀렸어요. 10분 뒤에 다시 해 보고, 안 되면 선생님께 말해 주세요.' };
  var acc = findAccount_(studentId);
  if (!acc) { countCallerFail_(); return { ok: false, msg: '아이디나 비밀번호가 맞지 않아요.' }; }
  if (acc.status === 'paused') return { ok: false, msg: '지금은 쓸 수 없는 계정이에요. 선생님께 확인해 주세요.' };
  if (acc.status === 'moved') return { ok: false, msg: '더 이상 쓰지 않는 계정이에요.' };
  if (isTrue_(acc.locked)) { logLogin_(acc.studentId, 'locked'); return { ok: false, msg: '비밀번호를 ' + MAX_FAIL + '번 틀려서 잠겼어요. 선생님께 풀어 달라고 말해 주세요.' }; }

  if (!passwordOk_(password, acc)) {
    countCallerFail_();
    var left = addFail_(acc);
    logLogin_(acc.studentId, 'wrong');
    return { ok: false, msg: left > 0 ? '아이디나 비밀번호가 맞지 않아요. (남은 기회 ' + left + '번)' : '5번 틀려서 잠겼어요. 선생님께 말해 주세요.' };
  }

  // 학생이 한꺼번에 들어올 때 덜 붐비게, 바뀐 것이 있을 때만 써요.
  if (Number(acc.failCount) || fmtDate_(acc.lastLoginAt) !== todayStr_()) updateRecord_(classDb_(), 'accounts', acc.id, { failCount: 0, lastLoginAt: todayStr_() });
  logLogin_(acc.studentId, 'ok');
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
  if (pw === String(acc.firstPin || '') || pw === props_().getProperty('INITIAL_PW')) return { ok: false, msg: '카드에 적힌 처음 비밀번호와 다르게 만들어 주세요.' };
  var salt = newSalt_();
  updateRecord_(classDb_(), 'accounts', acc.id, { salt: salt, passwordHash: hashPassword_(pw, salt), mustChange: false, firstPin: '' });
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
  // 사진 동의가 있는지 (없으면 화면에서 보드 사진 단추를 숨겨요. 서버도 postToBoard 에서 막아요)
  boot.photoOk = !!(row && isTrue_(row.consentPhoto));
  boot.linkList = linksFor_('student');
  return boot;
}

function studentLogout(token) {
  dropToken_(token);
  return true;
}

// ==================== autonomy.gs ====================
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

// ==================== course.gs ====================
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

// ==================== evaluation.gs ====================
/**
 * 담임 도우미 - 평가 기록 (평가 계획, 결과 입력, 단원평가 점수, 교과 학기말 의견 도우미)
 * 결과와 의견은 비공개 DB(evalResults, termComments)에만 두고, 담임만 봐요. AI API 는 쓰지 않아요.
 *
 * NEIS 글자 수: 한글 1자 = 3바이트, 영문·숫자·띄어쓰기·줄바꿈 = 1바이트로 셈.
 * 초등 교과학습발달상황은 2026 기재요령상 시스템 입력 범위 안에서 따로 글자 수 제한이 없다고 안내돼요
 * (https://tools.devcomma.com/calculators/neis-word-counter, 원문: 학교생활기록부 기재요령 https://star.moe.go.kr).
 * 학교 내규가 있으면 그것을 따르세요.
 */

var EV_METHODS = ['관찰', '서술', '구술', '실기', '포트폴리오', '자기평가', '동료평가', '지필'];
var EV_LEVELS = { high: '잘함', mid: '보통', low: '노력 요함' };

function evOn_() { requireTeacher_(); if (!enabled_('evaluation')) throw new Error('평가 기록 기능이 꺼져 있어요. 설정 → 기능 켜고 끄기에서 켜 주세요.'); }
function evStr_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/\r/g, '').trim().slice(0, max || 200); }
function evTerm_(t) { return Number(t) === 2 ? 2 : 1; }

function evSubjects_() {
  var g = Number(classInfo_().grade) || 4;
  var list = typeof autSubjects_ === 'function' ? autSubjects_(g) : ['국어', '사회', '도덕', '수학', '과학', '체육', '음악', '미술', '영어', '창체'];
  if (typeof autCourses_ === 'function') {
    try { autCourses_().forEach(function (c) { if (c.grade === g && c.name && list.indexOf(c.name) < 0) list.push(c.name); }); } catch (e) {}
  }
  return list;
}

function evPlans_() {
  return readTable_(classDb_(), 'evalPlans').map(function (p) {
    return { id: String(p.id), subject: String(p.subject || ''), term: evTerm_(p.term), unit: String(p.unit || ''), standard: String(p.standard || ''),
      element: String(p.element || ''), method: String(p.method || ''), timing: String(p.timing || ''), high: String(p.high || ''), mid: String(p.mid || ''),
      low: String(p.low || ''), kind: p.kind === 'unit' ? 'unit' : 'perf', maxScore: Number(p.maxScore) || 100, autonomyId: String(p.autonomyId || ''),
      order: Number(p.order) || 0 };
  }).sort(function (a, b) { return a.term - b.term || (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0) || a.order - b.order; });
}
function evResults_() {
  return readTable_(privateDb_(), 'evalResults').map(function (r) {
    var sc = r.score === '' || r.score === null || r.score === undefined ? '' : Number(r.score);
    return { id: String(r.id), planId: String(r.planId), key: String(r.studentId), level: EV_LEVELS[r.level] ? String(r.level) : '', score: isFinite(sc) ? sc : '', note: String(r.note || '') };
  });
}
function evStats_(rows, plan) {
  var st = { high: 0, mid: 0, low: 0, none: 0, avg: '', scored: 0 }, sum = 0;
  rows.forEach(function (r) {
    if (r.level) st[r.level]++; else st.none++;
    if (r.score !== '' && r.score !== null && r.score !== undefined) { sum += Number(r.score); st.scored++; }
  });
  if (st.scored) st.avg = Math.round(sum / st.scored * 10) / 10;
  return st;
}

/** 교사: 평가 기록 첫 화면 */
function getEvaluation(term) {
  evOn_();
  term = evTerm_(term || (Number(todayStr_().slice(5, 7)) >= 8 || Number(todayStr_().slice(5, 7)) <= 2 ? 2 : 1));
  var roster = rosterList_(), keys = {};
  roster.forEach(function (r) { keys[r.key] = true; });
  var res = evResults_().filter(function (r) { return keys[r.key]; });
  var byPlan = {};
  res.forEach(function (r) { (byPlan[r.planId] = byPlan[r.planId] || []).push(r); });
  var plans = evPlans_().map(function (p) {
    var rows = byPlan[p.id] || [];
    var st = evStats_(rows, p); st.none = roster.length - st.high - st.mid - st.low;
    p.stats = st; return p;
  });
  var comments = {};
  readTable_(privateDb_(), 'termComments').forEach(function (c) {
    if (evTerm_(c.term) !== term || !keys[String(c.studentId)] || !String(c.text || '').trim()) return;
    comments[c.subject] = (comments[c.subject] || 0) + 1;
  });
  var auto = [];
  if (enabled_('autonomy') && typeof autCourses_ === 'function') {
    var g = Number(classInfo_().grade);
    auto = autCourses_().filter(function (c) { return c.grade === g; }).map(function (c) { return { id: c.id, name: c.name, evals: (c.evalPlan || []).length, term: c.hours2 && !c.hours1 ? 2 : 1 }; });
  }
  return { term: term, subjects: evSubjects_(), methods: EV_METHODS, levels: EV_LEVELS, plans: plans, studentCount: roster.length,
    commentCounts: comments, autonomy: auto, records: enabled_('records') };
}

/** 교사: 평가 계획 저장 (id 없으면 새로) */
function saveEvalPlan(d) {
  evOn_();
  d = d || {};
  var o = {
    subject: evStr_(d.subject, 40), term: evTerm_(d.term), unit: evStr_(d.unit, 100), standard: evStr_(d.standard, 400), element: evStr_(d.element, 200),
    method: evStr_(d.method, 60), timing: evStr_(d.timing, 40), high: evStr_(d.high, 400), mid: evStr_(d.mid, 400), low: evStr_(d.low, 400),
    kind: d.kind === 'unit' ? 'unit' : 'perf', maxScore: Math.max(1, Math.min(1000, Math.round(Number(d.maxScore) || 100))), autonomyId: evStr_(d.autonomyId, 20)
  };
  if (!o.subject) throw new Error('과목을 골라 주세요.');
  if (!o.element && !o.unit) throw new Error('평가 요소나 단원을 써 주세요.');
  var id = d.id ? String(d.id) : '';
  withLock_(function () {
    if (id) {
      if (!evPlans_().some(function (p) { return p.id === id; })) throw new Error('평가 계획을 찾지 못했어요.');
      updateRecord_(classDb_(), 'evalPlans', id, o);
    } else {
      var all = evPlans_();
      if (all.length >= 300) throw new Error('평가 계획은 300개까지 만들 수 있어요.');
      o.order = all.filter(function (p) { return p.subject === o.subject && p.term === o.term; }).length + 1;
      upsert_(classDb_(), 'evalPlans', function (p) { return String(p.subject) === o.subject && evTerm_(p.term) === o.term && String(p.unit) === o.unit && String(p.element) === o.element && String(p.kind) === o.kind; },
        function (old) { return old ? null : o; });
    }
  });
  return getEvaluation(o.term);
}

/** 교사: 평가 계획 지우기 (그 결과도 같이 지워요) */
function deleteEvalPlan(id) {
  evOn_();
  var p = evPlans_().filter(function (x) { return x.id === String(id); })[0];
  if (!p) throw new Error('평가 계획을 찾지 못했어요.');
  withLock_(function () {
    deleteRecords_(privateDb_(), 'evalResults', function (r) { return String(r.planId) === p.id; });
    deleteRecord_(classDb_(), 'evalPlans', p.id);
  });
  return getEvaluation(p.term);
}

/** 교사: 평가 하나의 학생별 결과 */
function getEvalResults(planId) {
  evOn_();
  var p = evPlans_().filter(function (x) { return x.id === String(planId); })[0];
  if (!p) throw new Error('평가 계획을 찾지 못했어요.');
  var m = {};
  evResults_().forEach(function (r) { if (r.planId === p.id) m[r.key] = r; });
  var rows = rosterList_().map(function (s) {
    var r = m[s.key] || {};
    return { key: s.key, number: s.number, name: s.name, level: r.level || '', score: r.score === undefined ? '' : r.score, note: r.note || '' };
  });
  return { plan: p, rows: rows, stats: evStats_(rows, p), levels: EV_LEVELS };
}

/** 교사: 결과를 한꺼번에 저장 [{key, level, score, note}] (두 번 눌러도 학생마다 한 줄) */
function saveEvalResults(planId, list) {
  evOn_();
  var p = evPlans_().filter(function (x) { return x.id === String(planId); })[0];
  if (!p) throw new Error('평가 계획을 찾지 못했어요.');
  var keys = {};
  rosterList_().forEach(function (s) { keys[s.key] = true; });
  var items = [].concat(list || []).slice(0, 60).map(function (x) {
    x = x || {};
    var key = String(x.key || '');
    if (!keys[key]) throw new Error('명단에 없는 학생이 있어요.');
    var sc = x.score === '' || x.score === null || x.score === undefined ? '' : Number(x.score);
    if (sc !== '' && (!isFinite(sc) || sc < 0 || sc > p.maxScore)) throw new Error('점수는 0~' + p.maxScore + ' 사이로 써 주세요.');
    return { planId: p.id, studentId: key, level: EV_LEVELS[x.level] ? x.level : '', score: sc, note: evStr_(x.note, 200) };
  });
  evUpsertMany_(privateDb_(), 'evalResults', function (r) { return String(r.planId) + '|' + String(r.studentId); }, items);
  return getEvalResults(p.id);
}

/**
 * 여러 줄을 한 번에 "있으면 고치고 없으면 추가" 해요. 시트를 한 번만 읽어요.
 * keyFn(줄) 이 같은 줄을 같은 기록으로 봐요.
 */
function evUpsertMany_(ss, tab, keyFn, items) {
  if (!items.length) return;
  withLock_(function () {
    forget_(ss, tab);
    touched_(tab);
    var sh = sheet_(ss, tab);
    var values = sh.getDataRange().getValues();
    var header = values[0];
    needCols_(tab, header, Object.keys(items[0]));
    var at = {};
    for (var i = 1; i < values.length; i++) {
      var o = {}; header.forEach(function (k, j) { o[k] = values[i][j]; });
      at[keyFn(o)] = i;
    }
    var fresh = [], seen = {}, lo = -1, hi = -1;
    items.forEach(function (it) {
      var key = keyFn(it), i = at[key];
      if (i === undefined) {
        if (seen[key] !== undefined) { fresh[seen[key]] = it; return; }   // 같은 학생이 두 번 오면 마지막 것
        seen[key] = fresh.length; fresh.push(it); return;
      }
      Object.keys(it).forEach(function (k) { var j = header.indexOf(k); if (j >= 0) values[i][j] = it[k]; });
      if (lo < 0 || i < lo) lo = i;
      if (i > hi) hi = i;
    });
    // 고친 줄들을 한 번에 써요 (줄마다 따로 쓰면 느려요)
    if (lo >= 0) sh.getRange(lo + 1, 1, hi - lo + 1, header.length).setValues(values.slice(lo, hi + 1).map(function (r) { return r.map(cell_); }));
    if (fresh.length) appendRecords_(ss, tab, fresh);
    forget_(ss, tab);
  });
}

/** 교사: 학교자율시간 과목의 평가 계획을 평가 기록으로 가져오기 (이미 가져온 것은 건너뛰어요) */
function importAutonomyEval(courseId, term) {
  evOn_();
  if (typeof autFind_ !== 'function') throw new Error('학교자율시간 기능이 없어요.');
  var c = autFind_(courseId);
  term = evTerm_(term || (c.hours2 && !c.hours1 ? 2 : 1));
  var have = evPlans_().filter(function (p) { return p.autonomyId === c.id; });
  var n = 0;
  withLock_(function () {
    (c.evalPlan || []).forEach(function (e, i) {
      if (have.some(function (p) { return p.element === e.element && p.term === term; })) return;
      appendRecord_(classDb_(), 'evalPlans', { subject: c.name.slice(0, 40), term: term, unit: '', standard: e.standard, element: e.element || ('평가 ' + (i + 1)),
        method: e.method, timing: e.timing, high: e.high, mid: e.mid, low: e.low, kind: 'perf', maxScore: 100, autonomyId: c.id, order: have.length + i + 1 });
      n++;
    });
  });
  var r = getEvaluation(term);
  r.imported = n;
  return r;
}

/* ---------- 교과 학기말 의견 도우미 ---------- */

/** 교사: 한 과목·학기의 학생별 근거(평가 결과·관찰 기록)와 지금 써 둔 의견 */
function getCommentHelper(subject, term) {
  evOn_();
  subject = evStr_(subject, 40); term = evTerm_(term);
  if (!subject) throw new Error('과목을 골라 주세요.');
  var plans = evPlans_().filter(function (p) { return p.subject === subject && p.term === term; });
  var pid = {}; plans.forEach(function (p) { pid[p.id] = p; });
  var res = {};
  evResults_().forEach(function (r) { if (pid[r.planId]) (res[r.key] = res[r.key] || []).push({ planId: r.planId, level: r.level, score: r.score, note: r.note }); });
  var com = {};
  readTable_(privateDb_(), 'termComments').forEach(function (c) {
    if (String(c.subject) === subject && evTerm_(c.term) === term) com[String(c.studentId)] = { id: String(c.id), text: String(c.text || '') };
  });
  var obs = {};
  if (enabled_('records') && typeof obsList_ === 'function') {
    var y = todayStr_().slice(0, 4);
    obsList_().forEach(function (o) {
      if (o.area !== '학습' && !o.forRecord) return;
      var mine = String(o.text).indexOf(subject) >= 0;
      (obs[o.key] = obs[o.key] || []).push({ date: o.date, text: o.text, area: o.area, match: mine, forRecord: o.forRecord });
    });
    Object.keys(obs).forEach(function (k) {
      obs[k].sort(function (a, b) { return (b.match - a.match) || (a.date < b.date ? 1 : -1); });
      obs[k] = obs[k].slice(0, 6);
    });
  }
  return {
    subject: subject, term: term, plans: plans, levels: EV_LEVELS,
    students: rosterList_().map(function (s) {
      return { key: s.key, number: s.number, name: s.name, results: res[s.key] || [], obs: obs[s.key] || [], text: (com[s.key] || {}).text || '' };
    })
  };
}

/** 교사: 의견 저장 (학생·과목·학기마다 한 줄) */
function saveTermComment(key, subject, term, text) {
  evOn_();
  key = String(key || ''); subject = evStr_(subject, 40); term = evTerm_(term);
  if (!rosterList_().some(function (s) { return s.key === key; })) throw new Error('명단에 없는 학생이에요.');
  if (!subject) throw new Error('과목을 골라 주세요.');
  text = String(text || '').replace(/\r/g, '').trim().slice(0, 2000);
  upsert_(privateDb_(), 'termComments', function (c) { return String(c.studentId) === key && String(c.subject) === subject && evTerm_(c.term) === term; },
    function () { return { studentId: key, subject: subject, term: term, text: text }; });
  return { key: key, text: text, savedAt: todayStr_() };
}

/** 교사: 여러 학생 의견을 한꺼번에 저장 [{key, text}] (초안 만들기) */
function saveTermComments(subject, term, list) {
  evOn_();
  subject = evStr_(subject, 40); term = evTerm_(term);
  if (!subject) throw new Error('과목을 골라 주세요.');
  var keys = {};
  rosterList_().forEach(function (s) { keys[s.key] = true; });
  var items = [].concat(list || []).slice(0, 60).map(function (x) {
    x = x || {};
    var key = String(x.key || '');
    if (!keys[key]) throw new Error('명단에 없는 학생이 있어요.');
    return { studentId: key, subject: subject, term: term, text: String(x.text || '').replace(/\r/g, '').trim().slice(0, 2000) };
  });
  evUpsertMany_(privateDb_(), 'termComments', function (c) { return String(c.studentId) + '|' + String(c.subject) + '|' + evTerm_(c.term); }, items);
  return { saved: items.length };
}

// ==================== events.gs ====================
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

// ==================== grow.gs ====================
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

// ==================== guidance.gs ====================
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
  if (anonymous) {
    // 이름 없는 글은 바로 시트에 쓰지 않고 잠깐 모아 뒀다가, 선생님이 화면을 열 때 섞어서 한꺼번에 옮겨요.
    // 그래서 시트의 수정 기록이나 줄 순서로 보낸 시각을 알 수 없어요.
    var count = Object.keys(props_().getProperties()).filter(function (k) { return k.indexOf('anon:') === 0; }).length;
    if (count >= 200) throw new Error('지금은 보낼 수 없어요. 선생님께 직접 말해 주세요.');
    var q = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    props_().setProperty('anon:' + q, JSON.stringify({ m: message, d: todayStr_() }));
    return true;
  }
  appendRecord_(privateDb_(), 'helpRequests', { studentId: String(acc.studentId), anonymous: false, message: message, status: 'new', scheduledDate: '', kind: 'talk' });
  return true;
}

/** 모아 둔 이름 없는 글을 섞어서 시트로 옮겨요. 선생님 화면에서만 불러요. */
function flushAnon_() { return withLock_(flushAnonLocked_); }
function flushAnonLocked_() {
  var all = props_().getProperties();
  var keys = Object.keys(all).filter(function (k) { return k.indexOf('anon:') === 0; });
  if (!keys.length) return 0;
  var recs = [];
  keys.forEach(function (k) {
    try { var x = JSON.parse(all[k]); recs.push({ studentId: '', anonymous: true, message: x.m, status: 'new', scheduledDate: '', kind: 'talk', createdBy: 'anonymous', d: x.d }); } catch (e) {}
  });
  for (var i = recs.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = recs[i]; recs[i] = recs[j]; recs[j] = t; }
  appendRecords_(privateDb_(), 'helpRequests', recs);
  keys.forEach(function (k) { props_().deleteProperty(k); });
  return recs.length;
}

/** 학생: 이름을 밝히고 보낸 것만 상태를 볼 수 있어요. */
function myHelpRequests(token) {
  var acc = requireStudent_(token);
  var STATUS = { new: '선생님이 아직 못 봤어요', seen: '선생님이 읽었어요', scheduled: '이야기 날짜가 정해졌어요', done: '이야기를 나눴어요' };
  return readTable_(privateDb_(), 'helpRequests').filter(function (h) { return String(h.studentId) === String(acc.studentId); })
    .map(function (h) { var m = String(h.message || ''); return { date: fmtDate_(h.createdAt), excerpt: m.length > 16 ? m.slice(0, 16) + '…' : m, status: STATUS[h.status] || '', scheduledDate: fmtDate_(h.scheduledDate) }; })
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
  flushAnon_();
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
    return { id: n.id, studentId: String(n.studentId), date: fmtDate_(n.date), summary: String(n.summary), agreements: String(n.agreements || ''), nextCheckDate: fmtDate_(n.nextCheckDate),
      target: String(n.target || '') === 'parent' ? 'parent' : 'student', method: String(n.method || '') };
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
    // 상담 동의를 나중에 거둔 학생의 상담 기록은 보여 주지 않아요 (시트에는 남아 있어요).
    notes: withName_(notes.filter(function (n) { return consent[n.studentId]; }), names), plans: withName_(plans, names), contacts: withName_(contacts, names), goals: withName_(goals, names),
    crisis: crisisGuide_()
  };
}

var COUNSEL_METHODS = ['대면', '전화', '화상', '문자'];

/**
 * 교사: 상담 기록 (요약만). 상담 기록 동의가 없으면 막아요.
 * target: 'student'(학생 상담, 기본) 또는 'parent'(학부모 상담), method: 대면 / 전화 / 화상 / 문자
 */
function addCounselingNote(key, date, summary, agreements, nextCheckDate, requestId, target, method) {
  requireTeacher_();
  return addCounselingNote_(key, date, summary, agreements, nextCheckDate, requestId, target, method) && getCounsel();
}
/** 상담 기록 한 줄을 쓰고 기록을 돌려줘요. (상담 예약 "상담 마침"에서도 써요) */
function addCounselingNote_(key, date, summary, agreements, nextCheckDate, requestId, target, method) {
  var row = rosterRowByKey_(key);
  if (!row) throw new Error('명단에 없는 학생이에요.');
  if (!isTrue_(row.consentCounseling)) throw new Error('상담 기록 동의가 없는 학생이에요. 학생 관리에서 동의를 확인해 주세요.');
  summary = requireText_(summary, 2000, '주요 내용');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('날짜를 다시 골라 주세요.');
  if (nextCheckDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(nextCheckDate))) throw new Error('다음 확인 날짜를 다시 골라 주세요.');
  target = target === 'parent' ? 'parent' : 'student';
  method = COUNSEL_METHODS.indexOf(String(method || '')) >= 0 ? String(method) : '대면';
  var rec = appendRecord_(privateDb_(), 'counselingNotes', {
    studentId: String(key), date: date || todayStr_(), requestId: requestId || '',
    summary: summary, agreements: String(agreements || '').slice(0, 1000), nextCheckDate: nextCheckDate || '',
    target: target, method: method
  });
  if (requestId) { try { updateRecord_(privateDb_(), 'helpRequests', requestId, { status: 'done' }); } catch (e) {} }
  return rec;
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
  withLock_(function () {
    forget_(privateDb_(), 'behaviorChecks');
    var c = readTable_(privateDb_(), 'behaviorChecks').filter(function (x) { return String(x.goalId) === String(goalId) && fmtDate_(x.date) === today; })[0];
    if (c) deleteRecord_(privateDb_(), 'behaviorChecks', c.id);
    else appendRecord_(privateDb_(), 'behaviorChecks', { goalId: goalId, date: today, done: true, praise: String(praise || '') });
  });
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
  upsert_(privateDb_(), 'teacherJournal', function (x) { return fmtDate_(x.date) === today; },
    function (old) { return old ? { text: text } : { date: today, text: text }; });
  return getTeacherJournal();
}

/* ---------- 로그인 기록 (90일 보관) ---------- */

var LOGIN_LOG_DAYS = 90;

function logLogin_(studentId, result) {
  try { tryLock_(function () { appendRecord_(privateDb_(), 'loginLog', { studentId: String(studentId), at: todayStr_(), result: result, createdBy: 'system' }); }); } catch (e) {}
}

function getLoginLog() {
  requireTeacher_();
  purgeOld_(privateDb_(), 'loginLog', 'at', LOGIN_LOG_DAYS);
  var names = nameMap_();
  return readTable_(privateDb_(), 'loginLog').reverse().slice(0, 200).map(function (l) {
    var r = names[String(l.studentId)];
    return { name: r ? r.name : String(l.studentId), number: r ? r.number : 0, at: l.at ? Utilities.formatDate(new Date(l.at), 'Asia/Seoul', 'M/d') : '', result: String(l.result) };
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
      if (h.status === 'new') items.push({ date: today, kind: 'talk', text: '선생님께 할 말' + (isTrue_(h.anonymous) ? ' (이름 없음)' : ''), name: isTrue_(h.anonymous) ? '' : nm(String(h.studentId)), view: 'talk' });
      else if (h.status === 'scheduled' && d && d <= until) items.push({ date: d, kind: 'talk', text: '이야기 날짜' + (isTrue_(h.anonymous) ? ' (이름 없음)' : ''), name: isTrue_(h.anonymous) ? '' : nm(String(h.studentId)), view: 'talk' });
    });
  }
  if (enabled_('conflict')) {
    readTable_(p, 'conflicts').forEach(function (c) { if (c.status === 'new') items.push({ date: today, kind: 'talk', text: '갈등 해결 신청', name: nm(String(c.studentId)), view: 'talk' }); });
  }
  if (enabled_('counsel')) {
    readTable_(p, 'counselingNotes').forEach(function (n) { var d = fmtDate_(n.nextCheckDate); if (d && d <= until) items.push({ date: d, kind: 'check', text: '상담 후속 확인', name: nm(String(n.studentId)), view: 'counsel' }); });
    readTable_(p, 'supportPlans').forEach(function (s) { var d = fmtDate_(s.checkDate); if (d && d <= until) items.push({ date: d, kind: 'check', text: '지원 계획 점검', name: nm(String(s.studentId)), view: 'counsel' }); });
  }
  if (enabled_('submit')) {
    getTasks().tasks.forEach(function (t) { if (t.dueDate && t.dueDate <= addDays_(today, 2) && t.missing.length) items.push({ date: t.dueDate, kind: 'due', text: t.title + ' 미제출 ' + t.missing.length + '명', view: 'submit' }); });
  }
  return items.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
}

/* ---------- 학년 말 정리 ---------- */

/**
 * 교사: 학년 말 정리.
 * 1) keepCopy 면 두 DB의 사본을 '보관' 폴더에 만들어요. (학교 규정상 보관할 때만)
 * 2) 새 빈 학급 DB·비공개 DB를 만들고 학급 설정만 옮겨요.
 * 3) 예전 DB 두 개는 휴지통으로 보내요. (시트의 '버전 기록'까지 함께 없어지도록 파일째 지워요. 휴지통은 30일 뒤 비워져요)
 * 되돌릴 수 없어서 confirmText 에 '학년 말 정리' 를 정확히 써야 실행돼요.
 */
function archiveYear(confirmText, keepCopy) {
  requireTeacher_();
  if (confirmText !== '학년 말 정리') throw new Error("확인 칸에 '학년 말 정리'를 똑같이 써 주세요.");
  var info = classInfo_();
  var label = info.year + ' ' + info.grade + '-' + info.classNo;
  flushAnon_();
  var oldClass = classDb_(), oldPriv = privateDb_();
  var copies = [], folderName = '';
  if (keepCopy) {
    var folder = getOrCreateFolder_('담임 도우미 보관 (' + label + ' · ' + todayStr_() + ')');
    folderName = folder.getName();
    copies = [oldClass, oldPriv].map(function (ss) { return DriveApp.getFileById(ss.getId()).makeCopy(ss.getName() + ' - 보관 ' + todayStr_(), folder).getUrl(); });
  }
  var settings = readTable_(oldClass, 'classSettings');
  var parent = DriveApp.getFileById(oldClass.getId()).getParents();
  var home = parent.hasNext() ? parent.next() : DriveApp.getRootFolder();
  var newClass = createDb_('담임 도우미 학급 DB (' + label + ' 정리 후)', SCHEMA['class'], home);
  var newPriv = createDb_('담임 도우미 비공개 DB (' + label + ' 정리 후)', SCHEMA['private'], home);
  appendRecords_(newClass, 'classSettings', settings.filter(function (r) { return ['friendOpen', 'friendRound', 'friendQuestion', 'roleStartDate', 'roleOffset'].indexOf(String(r.key)) < 0; })
    .map(function (r) { return { key: r.key, value: r.value, note: r.note }; }));
  // 1인 1역 역할 이름은 내년에도 쓸 수 있게 옮겨요.
  try { appendRecords_(newClass, 'roles', readTable_(oldClass, 'roles').map(function (r) { return { name: r.name, seats: r.seats, order: r.order, description: r.description }; })); } catch (e) {}
  // 학생 계정과 연결된 것들을 정리해요.
  var t = autoTrigger_(); if (t) ScriptApp.deleteTrigger(t);
  Object.keys(props_().getProperties()).forEach(function (k) { if (k.indexOf('anon:') === 0) props_().deleteProperty(k); });
  props_().setProperties({ CLASS_DB_ID: newClass.getId(), PRIVATE_DB_ID: newPriv.getId() });
  MEMO_ = { files: {}, tables: {} };
  [oldClass, oldPriv].forEach(function (ss) { try { DriveApp.getFileById(ss.getId()).setTrashed(true); } catch (e) {} });
  return { copies: copies, folderName: folderName };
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
  if (!school.atptCode || !school.schoolCode) return { error: '학교 코드가 아직 없어요. 학교 담당 선생님께 등록을 부탁하세요.' };
  var today = todayStr_();
  var cache = CacheService.getScriptCache();
  var hit = cache.get('neis:' + today);
  if (hit) return JSON.parse(hit);
  // 학생 여럿이 동시에 열어도 나이스에는 한 번만 물어봐요.
  var lock = LockService.getScriptLock();
  var locked = false;
  try { locked = lock.tryLock(8000); } catch (e) {}
  hit = cache.get('neis:' + today);
  if (hit) { if (locked) lock.releaseLock(); return JSON.parse(hit); }
  try { return neisFetch_(key, school, today, cache); } finally { if (locked) lock.releaseLock(); }
}

/** 나이스 응답 코드: INFO-000 정상, INFO-200 자료 없음(방학·주말), 그 밖은 문제 */
function neisRows_(res, name) {
  if (res.getResponseCode && res.getResponseCode() !== 200) return { err: '나이스 서버가 응답하지 않아요 (' + res.getResponseCode() + ').' };
  var j = JSON.parse(res.getContentText());
  var code = j.RESULT ? j.RESULT.CODE : '';
  var block = j[name];
  if (block && block[0] && block[0].head) block[0].head.forEach(function (h) { if (h.RESULT) code = h.RESULT.CODE; });
  if (code === 'INFO-200') return { rows: [] };
  if (code && code !== 'INFO-000') return { err: code === 'ERROR-290' ? '나이스 인증키가 맞지 않아요. 기능 설정에서 다시 넣어 주세요.' : '나이스에서 오류가 났어요 (' + code + ').' };
  return { rows: block && block[1] && block[1].row || [] };
}

function neisFetch_(key, school, today, cache) {
  var info = classInfo_();
  var ymd = today.replace(/-/g, '');
  var base = 'https://open.neis.go.kr/hub/';
  var common = '?KEY=' + encodeURIComponent(key) + '&Type=json&pIndex=1&pSize=100&ATPT_OFCDC_SC_CODE=' + encodeURIComponent(school.atptCode) + '&SD_SCHUL_CODE=' + encodeURIComponent(school.schoolCode);
  var out = { periods: [], meal: [] };
  var failed = false;
  try {
    var tr = neisRows_(UrlFetchApp.fetch(base + 'elsTimetable' + common + '&ALL_TI_YMD=' + ymd + '&GRADE=' + encodeURIComponent(info.grade) + '&CLASS_NM=' + encodeURIComponent(info.classNo), { muteHttpExceptions: true }), 'elsTimetable');
    if (tr.err) { out.timetableError = tr.err; failed = true; }
    var trow = tr.rows || [];
    out.periods = trow.map(function (r) { return { n: Number(r.PERIO), subject: String(r.ITRT_CNTNT || '').replace(/^-/, '') }; })
      .sort(function (a, b) { return a.n - b.n; });
  } catch (e) { out.timetableError = '시간표를 불러오지 못했어요.'; failed = true; }
  try {
    var mr = neisRows_(UrlFetchApp.fetch(base + 'mealServiceDietInfo' + common + '&MLSV_YMD=' + ymd, { muteHttpExceptions: true }), 'mealServiceDietInfo');
    if (mr.err) { out.mealError = mr.err; failed = true; }
    var mrow = mr.rows || [];
    var lunch = mrow.filter(function (r) { return String(r.MMEAL_SC_NM || '').indexOf('중식') >= 0; })[0] || mrow[0];
    if (lunch) out.meal = String(lunch.DDISH_NM || '').split(/<br\s*\/?>/i).map(function (d) { return d.replace(/\([\d.\s]*\)/g, '').replace(/[\d.]+$/, '').trim(); }).filter(String);
  } catch (e) { out.mealError = '급식을 불러오지 못했어요.'; failed = true; }
  // 잘 받으면 6시간, 문제가 있으면 10분만 기억해요.
  cache.put('neis:' + today, JSON.stringify(out), failed ? 600 : 21600);
  return out;
}

function getTimetableForTeacher() {
  requireTeacher_();
  var r = todayTimetable_();
  r.hasKey = neisReady_();
  return r;
}

// ==================== home.gs ====================
/**
 * 담임 도우미 - 교사 홈과 학생 홈에 필요한 정보를 한 번에 모아요.
 */

function enabled_(id) {
  return enabledMap_()[id] === true;
}
/** 켜진 기능 {id: true}. 학생 화면이 자주 물어봐도 시트를 덜 읽게 60초 기억해요 (설정을 바꾸면 바로 새로 읽어요). */
function enabledMap_() {
  var db = String(props_().getProperty('CLASS_DB_ID') || '');
  return cached_('cfg', 'mods:' + db.slice(-12), 60, function () {
    var m = {};
    parseModules_(classInfo_().enabledModules).forEach(function (x) { if (x.on) m[x.id] = true; });
    return m;
  });
}

/** 교사 홈 대시보드 */
function getDashboard() {
  requireTeacher_();
  if (enabled_('talk')) flushAnon_();
  if (enabled_('assign') || enabled_('boards')) sweepPhotos_();
  var d = {};
  if (enabled_('notes')) d.notes = getNotes().notes.slice(0, 3);
  if (enabled_('board')) d.notices = activeNotices_();
  if (enabled_('calendar')) d.events = upcomingEvents_(false, 7).slice(0, 6);
  if (enabled_('submit')) {
    var gt = getTasks();
    d.tasks = gt.tasks.slice(0, 4);
    d.often = gt.often.slice(0, 8);
  }
  if (enabled_('roles')) {
    var r = getRoles();
    d.roles = { current: r.current.slice(0, 5), nextDate: r.nextDate, count: r.roles.length };
  }
  if (enabled_('records')) {
    d.obs = obsStats_(obsList_(), rosterList_());
  }
  if (enabled_('talk') || enabled_('counsel') || enabled_('submit') || enabled_('conflict')) d.todo = weekTodo_().slice(0, 10);
  if (enabled_('mood') || enabled_('belonging') || enabled_('friends')) {
    var soc = getSocial();
    d.social = { moodToday: soc.mood ? soc.mood.today : null, watch: soc.watch.slice(0, 6), newHelp: soc.newHelp || 0 };
  }
  d.rosterCount = rosterList_().length;
  return d;
}

/** 학생 홈 (자기 것만) */
function studentHome(token) {
  var acc = requireStudent_(token);
  var h = {};
  if (enabled_('board')) h.notices = activeNotices_().map(function (n) { return { body: n.body, pinned: n.pinned }; });
  if (enabled_('notes')) h.notes = myNotes_(acc).slice(0, 3);
  if (enabled_('roles')) h.role = myRole_(acc);
  if (enabled_('submit')) h.tasks = myTasks_(acc);
  if (enabled_('calendar')) h.events = upcomingEvents_(true, 7).slice(0, 4).map(function (e) { return { date: e.date, title: e.title, kind: e.kind }; });
  if (enabled_('mood')) { h.moodOn = true; h.mood = myMoodToday_(acc); }
  if (enabled_('timetable') && neisReady_()) {
    var tt = todayTimetable_();
    // 학생에게는 오류 문구를 보여 주지 않고, 받은 것만 보여요.
    if (!tt.error && ((tt.periods || []).length || (tt.meal || []).length)) h.timetable = { periods: tt.periods || [], meal: tt.meal || [] };
  }
  if (enabled_('seating')) h.seat = mySeat_(acc);
  h.tts = enabled_('tts');
  return h;
}

// ==================== learn.gs ====================
/**
 * 담임 도우미 - 배움터 (3.0.0)
 * 학습 자료, 과제 제출, 함께 보드, 실시간 질문, 설문, 앨범
 *
 * 개인정보: 학생에게는 자기 제출물만 보내요. 함께 보드에서 친구에게는 이름 대신 번호나 "친구"만 보여요.
 * 좋아요를 누른 사람, 실시간 질문·설문 답을 누가 했는지는 화면에 보내지 않아요.
 */

/* ---------- 공통 도구 ---------- */

var LN_STAMPS = ['참 잘했어요', '멋져요', '잘했어요', '다시 해 봐요', '조금 더 힘내요'];
var LN_RETRY = ['다시 해 봐요', '조금 더 힘내요'];
var LN_COLORS = ['yellow', 'pink', 'blue', 'green', 'purple', 'white'];
var LN_NAMES = { materials: '학습 자료', assign: '과제 제출', boards: '함께 보드', live: '실시간 질문', surveys: '설문', album: '앨범' };

function lnClip_(v, max) { return String(v === null || v === undefined ? '' : v).replace(/\r\n?/g, '\n').trim().slice(0, max); }
function lnNeed_(id) { if (!enabled_(id)) throw new Error((LN_NAMES[id] || id) + ' 기능이 꺼져 있어요.'); }
function lnJson_(v, def) { try { var x = JSON.parse(String(v || '')); return x === null || x === undefined ? def : x; } catch (e) { return def; } }
function lnFind_(tab, id) { return readTable_(classDb_(), tab).filter(function (r) { return String(r.id) === String(id); })[0] || null; }
function lnMust_(tab, id, what) { var r = lnFind_(tab, id); if (!r) throw new Error((what || '기록') + '을 찾지 못했어요.'); return r; }
function lnDate_(v) { var s = fmtDate_(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }
function lnTime_(v) {
  if (!v) return '';
  var d = Object.prototype.toString.call(v) === '[object Date]' ? v : new Date(v);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, 'Asia/Seoul', 'M/d HH:mm');
}
function lnStamp_(v) { var d = v ? new Date(v) : null; return d && !isNaN(d.getTime()) ? d.getTime() : 0; }
/** 알아볼 수 없게 바꾼 값 (이름 없이 답할 때) */
function lnHash_(scope, id) {
  return 'h' + toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, scope + '|' + id + '|' + pepper_(), Utilities.Charset.UTF_8)).slice(0, 20);
}
/** 두 번 눌러도 한 번만 만들어요: 화면이 보낸 nonce 를 10분 기억해요. 처음이면 true */
function lnOnce_(nonce) {
  nonce = String(nonce || '');
  if (!nonce) return true;
  var c = CacheService.getScriptCache(), k = 'once:' + nonce.slice(0, 40);
  if (c.get(k)) return false;
  c.put(k, '1', 600);
  return true;
}
/** 만들다가 막혔으면(사진이 오래됐을 때 등) 같은 nonce 로 다시 할 수 있게 지워요. */
function lnOnceUndo_(nonce) {
  nonce = String(nonce || '');
  if (nonce) CacheService.getScriptCache().remove('once:' + nonce.slice(0, 40));
}
/** 두 번 눌렀을 때는 조용히 넘어가고, 처음이면 fn() 을 해요. fn 이 막히면 nonce 를 되돌려요. */
function lnOnceDo_(nonce, fn) {
  if (!lnOnce_(nonce)) return null;
  try { return fn(); } catch (e) { lnOnceUndo_(nonce); throw e; }
}
/** 계정이 있는 학생 명단 (담임용) */
function lnStudents_() { return rosterList_().filter(function (r) { return r.studentId; }); }
/** 학생 ID → 번호 (이름 없이, 학급 DB accounts 에서) */
function lnNumbers_() {
  var m = {};
  readTable_(classDb_(), 'accounts').forEach(function (a) { m[String(a.studentId)] = Number(a.number) || 0; });
  return m;
}

/* ================= 1. 학습 자료 ================= */

function lnYoutube_(url) {
  var m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/i.exec(String(url || ''));
  return m ? m[1] : '';
}

/** 링크 목록: [{title, url}] 또는 "제목 | 주소" 줄들 */
function lnLinks_(raw) {
  var list = Array.isArray(raw) ? raw : String(raw || '').split('\n').map(function (l) {
    var p = l.split('|'); return p.length > 1 ? { title: p[0], url: p.slice(1).join('|') } : { title: '', url: l };
  });
  return list.filter(function (l) { return l && String(l.url || '').trim(); }).slice(0, 6).map(function (l) {
    return { title: lnClip_(l.title, 60), url: cleanUrl_(l.url) };
  });
}

function lnMaterial_(m) {
  var links = lnJson_(m.links, []).map(function (l) { return { title: String(l.title || ''), url: String(l.url || ''), yt: lnYoutube_(l.url) }; });
  return {
    id: m.id, title: String(m.title || ''), body: String(m.body || ''), links: links, fileId: String(m.fileId || ''), thumbId: String(m.thumbId || ''),
    subject: String(m.subject || ''), targetDate: lnDate_(m.targetDate), pinned: isTrue_(m.pinned), visible: m.visible === '' || m.visible === undefined ? true : isTrue_(m.visible),
    date: fmtDate_(m.createdAt), t: lnStamp_(m.createdAt)
  };
}
function lnMaterials_() {
  return readTable_(classDb_(), 'materials').map(lnMaterial_).sort(function (a, b) { return (b.pinned - a.pinned) || (b.t - a.t); });
}

function getMaterials() {
  requireTeacher_();
  var items = lnMaterials_();
  var subjects = {};
  items.forEach(function (m) { if (m.subject) subjects[m.subject] = true; });
  return { items: items, subjects: Object.keys(subjects).sort() };
}

/** 교사: 자료 올리기·고치기. d = {title, body, links, subject, targetDate, pinned, visible, photoId, removePhoto, nonce} */
function saveMaterial(id, d) {
  requireTeacher_();
  d = d || {};
  var title = lnClip_(d.title, 100);
  if (!title) throw new Error('제목을 써 주세요.');
  var rec = { title: title, body: lnClip_(d.body, 2000), links: JSON.stringify(lnLinks_(d.links)), subject: lnClip_(d.subject, 20),
    targetDate: lnDate_(d.targetDate), pinned: !!d.pinned, visible: d.visible !== false };
  var old = id ? lnMust_('materials', id, '자료') : null;
  if (old) {
    if (d.photoId) {
      var ph = claimPhoto_('teacher', d.photoId);
      rec.fileId = ph.fileId; rec.thumbId = ph.thumbId;
      trashPhotos_([old.fileId, old.thumbId]);
    } else if (d.removePhoto) { rec.fileId = ''; rec.thumbId = ''; trashPhotos_([old.fileId, old.thumbId]); }
    updateRecord_(classDb_(), 'materials', id, rec);
  } else {
    // 두 번 눌렀으면 사진을 다시 확인하지 않고 조용히 넘어가요
    lnOnceDo_(d.nonce, function () {
      if (d.photoId) { var ph2 = claimPhoto_('teacher', d.photoId); rec.fileId = ph2.fileId; rec.thumbId = ph2.thumbId; }
      appendRecord_(classDb_(), 'materials', rec);
    });
  }
  return getMaterials();
}

function setMaterialFlag(id, field, on) {
  requireTeacher_();
  if (field !== 'pinned' && field !== 'visible') throw new Error('바꿀 수 없는 칸이에요.');
  lnMust_('materials', id, '자료');
  var p = {}; p[field] = !!on;
  updateRecord_(classDb_(), 'materials', id, p);
  return getMaterials();
}

function deleteMaterial(id) {
  requireTeacher_();
  var m = lnFind_('materials', id);
  if (m) { trashPhotos_([m.fileId, m.thumbId]); deleteRecord_(classDb_(), 'materials', id); }
  return getMaterials();
}

/** 학생: 보이게 한 자료 (고정 먼저, 새것 먼저) */
function studentMaterials(token) {
  requireStudent_(token);
  lnNeed_('materials');
  return lnMaterials_().filter(function (m) { return m.visible; }).slice(0, 60).map(function (m) { delete m.visible; return m; });
}

/* ================= 2. 과제 제출 ================= */

function lnAssignment_(a) {
  var type = String(a.submitType || 'both');
  if (['text', 'photo', 'both'].indexOf(type) < 0) type = 'both';
  return { id: a.id, title: String(a.title || ''), body: String(a.body || ''), dueDate: lnDate_(a.dueDate), submitType: type,
    open: a.open === '' || a.open === undefined ? true : isTrue_(a.open), taskId: String(a.taskId || ''), t: lnStamp_(a.createdAt) };
}
function lnAssignments_() {
  return readTable_(classDb_(), 'assignments').map(lnAssignment_).sort(function (a, b) { return b.t - a.t; });
}
function lnSub_(s) {
  return { id: s.id, assignmentId: String(s.assignmentId), studentId: String(s.studentId), text: String(s.text || ''),
    fileIds: phSplit_(s.fileIds), thumbIds: phSplit_(s.thumbIds), status: String(s.status || 'submitted'),
    feedback: String(s.feedback || ''), stamp: String(s.stamp || ''), submittedAt: lnTime_(s.submittedAt || s.createdAt), late: isTrue_(s.late) };
}
function lnSubs_() { return readTable_(classDb_(), 'assignmentSubs').map(lnSub_); }

function getAssignments() {
  requireTeacher_();
  var students = lnStudents_();
  var subs = lnSubs_();
  var list = lnAssignments_().map(function (a) {
    var mine = subs.filter(function (s) { return s.assignmentId === a.id; });
    a.total = students.length;
    a.submitted = mine.length;
    a.toCheck = mine.filter(function (s) { return s.status === 'submitted'; }).length;
    a.returned = mine.filter(function (s) { return s.status === 'returned'; }).length;
    return a;
  });
  var tasks = [];
  try { tasks = taskList_().filter(function (t) { return !t.archived; }).map(function (t) { return { id: t.id, title: t.title, dueDate: t.dueDate }; }); } catch (e) {}
  return { items: list, tasks: tasks, stamps: LN_STAMPS };
}

/** 교사: 과제 만들기·고치기. d = {title, body, dueDate, submitType, open, taskId, nonce} */
function saveAssignment(id, d) {
  requireTeacher_();
  d = d || {};
  var title = lnClip_(d.title, 100);
  if (!title) throw new Error('과제 이름을 써 주세요.');
  var type = ['text', 'photo', 'both'].indexOf(d.submitType) >= 0 ? d.submitType : 'both';
  var taskId = String(d.taskId || '');
  if (taskId && !taskList_().some(function (t) { return t.id === taskId; })) taskId = '';
  var rec = { title: title, body: lnClip_(d.body, 2000), dueDate: lnDate_(d.dueDate), submitType: type, open: d.open !== false, taskId: taskId };
  if (id) { lnMust_('assignments', id, '과제'); updateRecord_(classDb_(), 'assignments', id, rec); }
  else if (lnOnce_(d.nonce)) appendRecord_(classDb_(), 'assignments', rec);
  return getAssignments();
}

function setAssignmentOpen(id, open) {
  requireTeacher_();
  lnMust_('assignments', id, '과제');
  updateRecord_(classDb_(), 'assignments', id, { open: !!open });
  return getAssignments();
}

/** 교사: 과제와 제출물을 모두 지워요 (사진은 휴지통으로) */
function deleteAssignment(id) {
  requireTeacher_();
  var gone = withLock_(function () {
    var subs = deleteRecords_(classDb_(), 'assignmentSubs', function (s) { return String(s.assignmentId) === String(id); });
    deleteRecords_(classDb_(), 'assignments', function (a) { return String(a.id) === String(id); });
    return subs;
  });
  // 사진은 잠금을 푼 뒤에 휴지통으로 (드라이브는 느려요)
  var files = [];
  gone.forEach(function (s) { files = files.concat(phSplit_(s.fileIds), phSplit_(s.thumbIds)); });
  trashPhotos_(files);
  return getAssignments();
}

/** 교사: 과제 하나의 학생별 제출 현황 */
function getAssignmentDetail(id) {
  requireTeacher_();
  var a = lnAssignment_(lnMust_('assignments', id, '과제'));
  var subs = {};
  lnSubs_().forEach(function (s) { if (s.assignmentId === a.id) subs[s.studentId] = s; });
  a.students = lnStudents_().map(function (r) {
    var s = subs[r.key] || null;
    return { key: r.key, number: r.number, name: r.name, status: s ? s.status : 'none', sub: s };
  });
  a.stamps = LN_STAMPS;
  return a;
}

/** 교사: 제출물에 도장과 한마디. "다시 해 봐요" 도장이면 학생이 다시 낼 수 있어요. */
function reviewSubmission(subId, feedback, stamp) {
  requireTeacher_();
  var s = lnMust_('assignmentSubs', subId, '제출물');
  stamp = LN_STAMPS.indexOf(stamp) >= 0 ? stamp : '';
  var fb = lnClip_(feedback, 500);
  if (!stamp && !fb) throw new Error('도장을 고르거나 한마디를 써 주세요.');
  updateRecord_(classDb_(), 'assignmentSubs', subId, { feedback: fb, stamp: stamp, status: LN_RETRY.indexOf(stamp) >= 0 ? 'returned' : 'checked' });
  return getAssignmentDetail(s.assignmentId);
}

function lnCanSubmit_(a, sub, today) {
  if (!a.open) return false;
  if (!sub) return true;                       // 마감이 지나도 처음 내는 것은 받아요 (늦게 냄 표시)
  if (sub.status === 'returned') return true;  // 다시 해 보라고 돌려받았으면
  return !a.dueDate || a.dueDate >= today;     // 마감 전에는 고쳐 낼 수 있어요
}

/** 학생: 내 과제 목록과 내 제출물 (다른 친구 것은 보내지 않아요) */
function studentAssignments(token) {
  var acc = requireStudent_(token);
  lnNeed_('assign');
  var sid = String(acc.studentId), today = todayStr_();
  var mine = {};
  lnSubs_().forEach(function (s) { if (s.studentId === sid) mine[s.assignmentId] = s; });
  return lnAssignments_().filter(function (a) { return a.open || mine[a.id]; }).slice(0, 40).map(function (a) {
    var s = mine[a.id] || null;
    if (s) { delete s.studentId; if (s.status === 'submitted') { s.feedback = ''; s.stamp = ''; } }
    return { id: a.id, title: a.title, body: a.body, dueDate: a.dueDate, submitType: a.submitType, open: a.open, sub: s, canSubmit: lnCanSubmit_(a, s, today) };
  }).sort(function (x, y) {
    var ax = x.canSubmit && (!x.sub || x.sub.status === 'returned') ? 0 : 1, ay = y.canSubmit && (!y.sub || y.sub.status === 'returned') ? 0 : 1;
    return ax - ay || ((x.dueDate || '9') < (y.dueDate || '9') ? -1 : 1);
  });
}

/**
 * 학생: 과제 내기 (다시 내기). photoIds = 방금 올린 사진, keepIds = 지난번 사진 중 남길 것
 */
function submitAssignment(token, assignmentId, text, photoIds, keepIds) {
  var acc = requireStudent_(token);
  lnNeed_('assign');
  var sid = String(acc.studentId), today = todayStr_();
  var a = lnAssignment_(lnMust_('assignments', assignmentId, '과제'));
  text = lnClip_(text, 2000);
  photoIds = (photoIds || []).map(String).filter(String);
  var result = withLock_(function () {
    forget_(classDb_(), 'assignmentSubs');
    var old = lnSubs_().filter(function (s) { return s.assignmentId === a.id && s.studentId === sid; })[0] || null;
    if (!lnCanSubmit_(a, old, today)) throw new Error(a.open ? '마감이 지나서 고칠 수 없어요.' : '지금은 제출을 받지 않아요.');
    var keep = old ? (keepIds || []).map(String).filter(function (x) { return old.fileIds.indexOf(x) >= 0; }) : [];
    var files = keep.slice(), thumbs = keep.map(function (f) { return old.thumbIds[old.fileIds.indexOf(f)] || ''; });
    var nPhotos = files.length + photoIds.length;
    if (nPhotos > 3) throw new Error('사진은 3장까지 낼 수 있어요.');
    if (a.submitType === 'text' && nPhotos) throw new Error('이 과제는 글로만 내요.');
    if (a.submitType === 'photo' && !nPhotos) throw new Error('사진을 한 장 이상 올려 주세요.');
    if (a.submitType === 'text' && !text) throw new Error('글을 써 주세요.');
    if (!text && !nPhotos) throw new Error('글을 쓰거나 사진을 올려 주세요.');
    photoIds.forEach(function (p) { var ph = claimPhoto_(sid, p); files.push(ph.fileId); thumbs.push(ph.thumbId); });
    if (old) {
      var gone = old.fileIds.filter(function (f) { return files.indexOf(f) < 0; });
      trashPhotos_(gone.concat(gone.map(function (f) { return old.thumbIds[old.fileIds.indexOf(f)]; })));
    }
    var rec = { text: text, fileIds: files.join(','), thumbIds: thumbs.join(','), status: 'submitted', stamp: '', submittedAt: new Date(),
      late: !!(a.dueDate && today > a.dueDate) };
    upsert_(classDb_(), 'assignmentSubs', function (s) { return String(s.assignmentId) === a.id && String(s.studentId) === sid; },
      function (o) { return o ? rec : Object.assign({ assignmentId: a.id, studentId: sid }, rec); });
    // 과제·준비물 체크와 이어져 있으면 "제출"로 바꿔요
    if (a.taskId) {
      upsert_(classDb_(), 'submissions', function (s) { return String(s.taskId) === a.taskId && String(s.studentId) === sid; },
        function (o) { return o ? (o.status === 'done' ? null : { status: 'done', checkedAt: new Date() }) : { taskId: a.taskId, studentId: sid, status: 'done', checkedAt: new Date() }; });
    }
    return true;
  });
  return result && studentAssignments(token);
}

/** 교사 홈 카드: 오늘 마감인 과제 제출 현황 (없으면 가장 가까운 마감) */
function assignHomeSummary() {
  requireTeacher_();
  if (!enabled_('assign')) return { items: [] };
  var today = todayStr_(), total = lnStudents_().length, subs = lnSubs_();
  var open = lnAssignments_().filter(function (a) { return a.open; });
  var todays = open.filter(function (a) { return a.dueDate === today; });
  var next = todays.length ? [] : open.filter(function (a) { return a.dueDate && a.dueDate > today; }).sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; }).slice(0, 2);
  var items = todays.concat(next).slice(0, 4).map(function (a) {
    var mine = subs.filter(function (s) { return s.assignmentId === a.id; });
    return { id: a.id, title: a.title, dueDate: a.dueDate, submitted: mine.length, toCheck: mine.filter(function (s) { return s.status === 'submitted'; }).length, total: total };
  });
  return { items: items, today: todays.length > 0, toCheck: subs.filter(function (s) { return s.status === 'submitted'; }).length };
}

/** 학생 홈 카드: 해야 할 과제 (아직 안 냈거나 다시 내야 하는 것) */
function myAssignTodo(token) {
  var acc = requireStudent_(token);
  if (!enabled_('assign')) return [];
  return studentAssignments(token).filter(function (a) { return a.canSubmit && (!a.sub || a.sub.status === 'returned'); }).slice(0, 5)
    .map(function (a) { return { id: a.id, title: a.title, dueDate: a.dueDate, again: !!a.sub }; });
}

/* ================= 3. 함께 보드 ================= */

function lnBoard_(b) {
  var cols = String(b.columns || '').split('|').map(function (x) { return x.trim(); }).filter(String).slice(0, 6);
  var layout = String(b.layout) === 'columns' && cols.length ? 'columns' : 'wall';
  return { id: b.id, title: String(b.title || ''), prompt: String(b.prompt || ''), open: b.open === '' || b.open === undefined ? true : isTrue_(b.open),
    needApproval: isTrue_(b.needApproval), authorMode: String(b.authorMode) === 'anon' ? 'anon' : 'number',
    allowLikes: b.allowLikes === '' || b.allowLikes === undefined ? true : isTrue_(b.allowLikes), layout: layout, columns: layout === 'columns' ? cols : [], t: lnStamp_(b.createdAt) };
}
function lnBoards_() { return readTable_(classDb_(), 'boards').map(lnBoard_).sort(function (a, b) { return b.t - a.t; }); }
function lnPosts_(boardId) {
  return readTable_(classDb_(), 'boardPosts').filter(function (p) { return String(p.boardId) === String(boardId); }).map(function (p) {
    return { id: p.id, authorId: String(p.authorId || ''), text: String(p.text || ''), fileId: String(p.fileId || ''), thumbId: String(p.thumbId || ''),
      approved: p.approved === '' || p.approved === undefined ? true : isTrue_(p.approved), hidden: isTrue_(p.hidden), likes: phSplit_(p.likes),
      color: LN_COLORS.indexOf(String(p.color)) >= 0 ? String(p.color) : 'yellow', column: Number(p.column) || 0, time: lnTime_(p.createdAt), t: lnStamp_(p.createdAt) };
  }).sort(function (a, b) { return b.t - a.t; });
}

function getBoards() {
  requireTeacher_();
  var posts = readTable_(classDb_(), 'boardPosts');
  return { items: lnBoards_().map(function (b) {
    var mine = posts.filter(function (p) { return String(p.boardId) === b.id; });
    b.count = mine.length;
    b.pending = mine.filter(function (p) { return !(p.approved === '' || isTrue_(p.approved)); }).length;
    return b;
  }), colors: LN_COLORS };
}

/** 교사: 보드 만들기·고치기. d = {title, prompt, open, needApproval, authorMode, allowLikes, layout, columns, nonce} */
function saveBoard(id, d) {
  requireTeacher_();
  d = d || {};
  var title = lnClip_(d.title, 80);
  if (!title) throw new Error('보드 이름을 써 주세요.');
  var cols = (Array.isArray(d.columns) ? d.columns : String(d.columns || '').split(/[|\n]/)).map(function (x) { return lnClip_(String(x).replace(/\|/g, '/'), 30); }).filter(String).slice(0, 6);
  var rec = { title: title, prompt: lnClip_(d.prompt, 300), open: d.open !== false, needApproval: !!d.needApproval,
    authorMode: d.authorMode === 'anon' ? 'anon' : 'number', allowLikes: d.allowLikes !== false,
    layout: d.layout === 'columns' && cols.length ? 'columns' : 'wall', columns: cols.join('|') };
  if (id) {
    var oldB = lnMust_('boards', id, '보드');
    // 이름 없이 쓴 글이 있으면 나중에 번호로 바꿀 수 없어요 (글쓴이가 드러나지 않게)
    if (String(oldB.authorMode) === 'anon' && rec.authorMode !== 'anon' && lnPosts_(id).length) rec.authorMode = 'anon';
    updateRecord_(classDb_(), 'boards', id, rec);
  }
  else if (lnOnce_(d.nonce)) appendRecord_(classDb_(), 'boards', rec);
  return getBoards();
}

function setBoardOpen(id, open) {
  requireTeacher_();
  lnMust_('boards', id, '보드');
  updateRecord_(classDb_(), 'boards', id, { open: !!open });
  return getBoards();
}

function deleteBoard(id) {
  requireTeacher_();
  var gone = withLock_(function () {
    var posts = deleteRecords_(classDb_(), 'boardPosts', function (p) { return String(p.boardId) === String(id); });
    deleteRecords_(classDb_(), 'boards', function (b) { return String(b.id) === String(id); });
    return posts;
  });
  var files = [];
  gone.forEach(function (p) { files.push(String(p.fileId || ''), String(p.thumbId || '')); });
  trashPhotos_(files);
  return getBoards();
}

/** 친구에게 보이는 글쓴이 이름: 번호 또는 "친구" (이름은 절대 보내지 않아요) */
function lnAuthorLabel_(board, authorId, nums) {
  if (authorId === 'teacher') return '선생님';
  if (board.authorMode === 'anon') return '친구';
  return nums[authorId] ? nums[authorId] + '번' : '친구';
}

/** 교사: 보드 글 전체 (이름은 교사 화면에만, 이름 가리기는 화면에서 D.nm) */
function getBoardPosts(boardId) {
  requireTeacher_();
  var b = lnBoard_(lnMust_('boards', boardId, '보드'));
  var names = {}; rosterList_().forEach(function (r) { names[r.key] = r; });
  var nums = lnNumbers_();
  b.posts = lnPosts_(b.id).map(function (p) {
    var r = names[p.authorId];
    return { id: p.id, text: p.text, fileId: p.fileId, thumbId: p.thumbId, approved: p.approved, hidden: p.hidden, color: p.color, column: p.column,
      time: p.time, likes: p.likes.length, teacher: p.authorId === 'teacher', label: lnAuthorLabel_(b, p.authorId, nums),
      number: r ? r.number : 0, name: p.authorId === 'teacher' ? '선생님' : r ? r.name : '' };
  });
  return b;
}

/** 교사: approve / hide / show / delete */
function moderatePost(postId, action) {
  requireTeacher_();
  var p = lnMust_('boardPosts', postId, '글');
  if (action === 'approve') updateRecord_(classDb_(), 'boardPosts', postId, { approved: true, hidden: false });
  else if (action === 'hide') updateRecord_(classDb_(), 'boardPosts', postId, { hidden: true });
  else if (action === 'show') updateRecord_(classDb_(), 'boardPosts', postId, { hidden: false, approved: true });
  else if (action === 'delete') { trashPhotos_([p.fileId, p.thumbId]); deleteRecord_(classDb_(), 'boardPosts', postId); }
  else throw new Error('알 수 없는 요청이에요.');
  return getBoardPosts(p.boardId);
}

function lnCleanPost_(board, text, color, column) {
  return { text: lnClip_(text, 500), color: LN_COLORS.indexOf(color) >= 0 ? color : 'yellow',
    column: board.layout === 'columns' ? Math.max(0, Math.min(board.columns.length - 1, Math.round(Number(column) || 0))) : 0 };
}

/** 교사도 글을 올릴 수 있어요 (예시 글) */
function teacherPost(boardId, text, photoId, color, column, nonce) {
  requireTeacher_();
  var b = lnBoard_(lnMust_('boards', boardId, '보드'));
  var rec = lnCleanPost_(b, text, color, column);
  if (!rec.text && !photoId) throw new Error('글을 쓰거나 사진을 올려 주세요.');
  lnOnceDo_(nonce, function () {
    var ph = photoId ? claimPhoto_('teacher', photoId) : null;
    appendRecord_(classDb_(), 'boardPosts', Object.assign(rec, { boardId: b.id, authorId: 'teacher', fileId: ph ? ph.fileId : '', thumbId: ph ? ph.thumbId : '', approved: true, hidden: false, likes: '' }));
  });
  return getBoardPosts(b.id);
}

/** 학생: 보드 목록 */
function studentBoards(token) {
  requireStudent_(token);
  lnNeed_('boards');
  return lnBoards_().slice(0, 30).map(function (b) { return { id: b.id, title: b.title, prompt: b.prompt, open: b.open }; });
}

/** 학생: 보드 하나. 친구 글은 공개된 것만, 이름 대신 번호나 "친구". 좋아요는 수만. */
function studentBoard(token, boardId) {
  var acc = requireStudent_(token);
  lnNeed_('boards');
  var sid = String(acc.studentId);
  var b = lnBoard_(lnMust_('boards', boardId, '보드'));
  var nums = lnNumbers_();
  var posts = lnPosts_(b.id).filter(function (p) { return p.authorId === sid || (p.approved && !p.hidden); }).slice(0, 150).map(function (p) {
    var mine = p.authorId === sid;
    return { id: p.id, text: p.text, fileId: p.fileId, thumbId: p.thumbId, color: p.color, column: p.column, time: p.time, mine: mine,
      label: mine ? '나' : lnAuthorLabel_(b, p.authorId, nums), pending: mine && !p.approved, hidden: mine && p.hidden,
      likes: b.allowLikes ? p.likes.length : 0, liked: b.allowLikes && p.likes.indexOf(sid) >= 0 };
  });
  delete b.t;
  b.posts = posts;
  return b;
}

function postToBoard(token, boardId, text, photoId, color, column, nonce) {
  var acc = requireStudent_(token);
  lnNeed_('boards');
  var sid = String(acc.studentId);
  var b = lnBoard_(lnMust_('boards', boardId, '보드'));
  if (!b.open) throw new Error('지금은 글을 받지 않아요.');
  var rec = lnCleanPost_(b, text, color, column);
  if (lnPosts_(b.id).filter(function (p) { return p.authorId === sid; }).length >= 20) throw new Error('한 보드에 20개까지 쓸 수 있어요.');
  // 사진 동의가 없으면 친구들이 보는 보드에는 사진을 올리지 않아요 (작품은 과제 제출로 선생님만 봐요)
  if (photoId) { var rr = rosterRowFor_(sid); if (!rr || !isTrue_(rr.consentPhoto)) throw new Error('보드에는 사진 없이 글만 올려 주세요. 사진은 과제 제출로 선생님께 보내요.'); }
  if (!rec.text && !photoId) throw new Error('글을 쓰거나 사진을 올려 주세요.');
  lnOnceDo_(nonce, function () {
    var ph = photoId ? claimPhoto_(sid, photoId) : null;
    appendRecord_(classDb_(), 'boardPosts', Object.assign(rec, { boardId: b.id, authorId: sid, fileId: ph ? ph.fileId : '', thumbId: ph ? ph.thumbId : '',
      approved: !b.needApproval, hidden: false, likes: '', createdBy: 'student' }));
  });
  return studentBoard(token, b.id);
}

function deleteMyPost(token, postId) {
  var acc = requireStudent_(token);
  lnNeed_('boards');
  var p = lnMust_('boardPosts', postId, '글');
  if (String(p.authorId) !== String(acc.studentId)) throw new Error('내가 쓴 글만 지울 수 있어요.');
  trashPhotos_([p.fileId, p.thumbId]);
  deleteRecord_(classDb_(), 'boardPosts', postId);
  return studentBoard(token, p.boardId);
}

/** 학생: 좋아요 (한 사람이 한 번, 다시 누르면 취소). 누가 눌렀는지는 서버에만 있어요. */
function likePost(token, postId) {
  var acc = requireStudent_(token);
  lnNeed_('boards');
  var sid = String(acc.studentId);
  var out = withLock_(function () {
    forget_(classDb_(), 'boardPosts');
    var p = lnMust_('boardPosts', postId, '글');
    var b = lnBoard_(lnMust_('boards', p.boardId, '보드'));
    if (!b.allowLikes) throw new Error('이 보드는 좋아요를 쓰지 않아요.');
    if (!(p.approved === '' || isTrue_(p.approved)) || isTrue_(p.hidden)) throw new Error('글을 찾지 못했어요.');
    var likes = phSplit_(p.likes), i = likes.indexOf(sid);
    if (i >= 0) likes.splice(i, 1); else likes.push(sid);
    updateRecord_(classDb_(), 'boardPosts', postId, { likes: likes.join(',') });
    return { likes: likes.length, liked: i < 0 };
  });
  return out;
}

/* ================= 4. 실시간 질문 ================= */

var LN_LIVE_KINDS = ['word', 'choice', 'scale'];

/** 워드클라우드용: 띄어쓰기·문장부호·끝말(요, 예요, 입니다)을 정리해서 같은 말끼리 모아요. */
function lnNormWord_(s) {
  s = String(s || '');
  try { s = s.normalize('NFC'); } catch (e) {}
  s = s.replace(/[\u0000-\u001f]/g, ' ').replace(/[.,!?~·…"'`()\[\]{}<>:;\/\\|^*_+=#$%&@-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  var ends = ['했어요', '합니다', '해요', '입니다', '이에요', '이예요', '예요', '에요', '이요', '요'];
  for (var i = 0; i < ends.length; i++) {
    var e = ends[i];
    if (s.length - e.length >= 2 && s.slice(-e.length) === e) { s = s.slice(0, -e.length).trim(); break; }
  }
  return s.slice(0, 20);
}

function lnLive_(q) {
  var kind = LN_LIVE_KINDS.indexOf(String(q.kind)) >= 0 ? String(q.kind) : 'word';
  var max = Math.max(3, Math.min(10, Number(q.scaleMax) || 5));
  return { id: q.id, question: String(q.question || ''), kind: kind, options: String(q.options || '').split('|').filter(String),
    scaleMax: max, open: isTrue_(q.open), anonymous: q.anonymous === '' || q.anonymous === undefined ? true : isTrue_(q.anonymous), t: lnStamp_(q.createdAt) };
}
function lnLives_() { return readTable_(classDb_(), 'liveQuestions').map(lnLive_).sort(function (a, b) { return b.t - a.t; }); }

/** 지금 열린 질문을 캐시에 둬요. 학생 화면이 자주 물어봐도 시트를 덜 읽게요. */
function lnLiveCache_(q) {
  var c = CacheService.getScriptCache();
  c.put('live:cur', q ? JSON.stringify({ id: q.id, question: q.question, kind: q.kind, options: q.options, scaleMax: q.scaleMax, anonymous: q.anonymous }) : 'none', 21600);
}
function lnLiveCurrent_() {
  var c = CacheService.getScriptCache(), raw = c.get('live:cur');
  if (raw) return raw === 'none' ? null : JSON.parse(raw);
  var q = lnLives_().filter(function (x) { return x.open; })[0] || null;
  lnLiveCache_(q);
  return q ? JSON.parse(c.get('live:cur')) : null;
}

function getLiveQuestions() {
  requireTeacher_();
  var ans = readTable_(classDb_(), 'liveAnswers');
  return lnLives_().slice(0, 60).map(function (q) {
    q.count = ans.filter(function (a) { return String(a.questionId) === q.id; }).length;
    return q;
  });
}

/** 교사: 질문 만들기·고치기. d = {question, kind, options, scaleMax, anonymous, openNow, nonce} */
function saveLiveQuestion(id, d) {
  requireTeacher_();
  d = d || {};
  var question = lnClip_(d.question, 200);
  if (!question) throw new Error('질문을 써 주세요.');
  var kind = LN_LIVE_KINDS.indexOf(d.kind) >= 0 ? d.kind : 'word';
  var opts = (Array.isArray(d.options) ? d.options : String(d.options || '').split('\n')).map(function (o) { return lnClip_(String(o).replace(/\|/g, '/'), 40); }).filter(String).slice(0, 8);
  if (kind === 'choice' && opts.length < 2) throw new Error('선택지를 두 개 이상 넣어 주세요.');
  var rec = { question: question, kind: kind, options: kind === 'choice' ? opts.join('|') : '', scaleMax: Math.max(3, Math.min(10, Number(d.scaleMax) || 5)), anonymous: d.anonymous !== false };
  var newId = id;
  if (id) {
    var had = readTable_(classDb_(), 'liveAnswers').some(function (a) { return String(a.questionId) === String(id); });
    var old = lnLive_(lnMust_('liveQuestions', id, '질문'));
    if (had && (old.kind !== kind || old.options.join('|') !== rec.options)) throw new Error('답이 들어온 질문은 종류와 선택지를 바꿀 수 없어요. 새 질문으로 만들어 주세요.');
    // 이름 없이 받은 답을 나중에 이름이 보이게 바꾸면(또는 그 반대) 누가 답했는지 드러나거나 답이 꼬여요
    if (had && old.anonymous !== rec.anonymous) throw new Error('답이 들어온 질문은 "이름 없이"를 바꿀 수 없어요. 새 질문으로 만들어 주세요.');
    updateRecord_(classDb_(), 'liveQuestions', id, rec);
  } else if (lnOnce_(d.nonce)) newId = appendRecord_(classDb_(), 'liveQuestions', Object.assign(rec, { open: false })).id;
  if (newId && d.openNow) return openLiveQuestion(newId);
  if (id) { var cur = lnLiveCurrent_(); if (cur && cur.id === id) lnLiveCache_(lnLive_(lnFind_('liveQuestions', id))); }
  return getLiveQuestions();
}

/** 교사: 이 질문 열기 (열린 다른 질문은 닫혀요. 한 번에 하나만) */
function openLiveQuestion(id) {
  requireTeacher_();
  var q = lnLive_(lnMust_('liveQuestions', id, '질문'));
  withLock_(function () {
    lnLives_().forEach(function (x) { if (x.open && x.id !== q.id) updateRecord_(classDb_(), 'liveQuestions', x.id, { open: false }); });
    if (!q.open) updateRecord_(classDb_(), 'liveQuestions', q.id, { open: true });
  });
  q.open = true;
  lnLiveCache_(q);
  return getLiveQuestions();
}

function closeLiveQuestion(id) {
  requireTeacher_();
  lnMust_('liveQuestions', id, '질문');
  updateRecord_(classDb_(), 'liveQuestions', id, { open: false });
  var cur = lnLiveCurrent_();
  if (cur && cur.id === id) lnLiveCache_(null);
  return getLiveQuestions();
}

function deleteLiveQuestion(id) {
  requireTeacher_();
  withLock_(function () {
    deleteRecords_(classDb_(), 'liveAnswers', function (a) { return String(a.questionId) === String(id); });
    deleteRecords_(classDb_(), 'liveQuestions', function (q) { return String(q.id) === String(id); });
    lnAnsMapDrop_(id);
  });
  var cur = lnLiveCurrent_();
  if (cur && cur.id === id) lnLiveCache_(null);
  return getLiveQuestions();
}

/** 교사: 결과 (TV 화면이 3~4초마다 불러요. withList 가 아니면 가볍게 모은 값만) */
function liveResults(id, withList) {
  requireTeacher_();
  var q = lnLive_(lnMust_('liveQuestions', id, '질문'));
  var ans = readTable_(classDb_(), 'liveAnswers').filter(function (a) { return String(a.questionId) === q.id; });
  var out = { id: q.id, question: q.question, kind: q.kind, options: q.options, scaleMax: q.scaleMax, open: q.open, anonymous: q.anonymous, n: ans.length };
  if (q.kind === 'word') {
    var m = {}, shown = {};
    ans.forEach(function (a) { var k = lnNormWord_(a.text); if (!k) return; m[k] = (m[k] || 0) + 1; shown[k] = shown[k] || String(a.text).trim().slice(0, 20); });
    out.words = Object.keys(m).map(function (k) { return { w: k, c: m[k] }; }).sort(function (a, b) { return b.c - a.c || (a.w < b.w ? -1 : 1); }).slice(0, 60);
  } else if (q.kind === 'choice') {
    out.counts = q.options.map(function () { return 0; });
    ans.forEach(function (a) { var i = Number(a.text); if (i >= 0 && i < q.options.length) out.counts[i]++; });
  } else {
    out.counts = [];
    for (var i = 0; i < q.scaleMax; i++) out.counts.push(0);
    var sum = 0;
    ans.forEach(function (a) { var v = Number(a.text); if (v >= 1 && v <= q.scaleMax) { out.counts[v - 1]++; sum += v; } });
    out.avg = ans.length ? Math.round(sum / ans.length * 10) / 10 : 0;
  }
  if (withList) {
    var names = {};
    if (!q.anonymous) rosterList_().forEach(function (r) { names[r.key] = r; });
    out.list = ans.map(function (a) {
      var r = q.anonymous ? null : names[String(a.studentId)];
      var t = q.kind === 'choice' ? (q.options[Number(a.text)] || '') : String(a.text);
      return { text: t, number: r ? r.number : 0, name: r ? r.name : '', t: lnStamp_(a.createdAt) };
    }).sort(function (a, b) { return (a.number || 999) - (b.number || 999) || a.t - b.t; });
  }
  return out;
}

function lnVoter_(q, sid) { return q.anonymous ? lnHash_('live' + q.id, sid) : sid; }

/** 학생: 지금 열린 질문. knownId 가 같으면 {same:true} 만 (가볍게) */
function liveNow(token, knownId) {
  var acc = requireStudent_(token);
  if (!enabled_('live')) return { none: true, off: true };
  var q = lnLiveCurrent_();
  if (!q) return { none: true };
  if (knownId && knownId === q.id) return { same: true, id: q.id };
  var me = lnVoter_(q, String(acc.studentId));
  var map = lnAnsMapGet_(q.id), mine;
  if (map) mine = map[me] ? { text: map[me][2] } : null;
  else mine = readTable_(classDb_(), 'liveAnswers').filter(function (a) { return String(a.questionId) === q.id && String(a.studentId) === me; })[0];
  return { id: q.id, question: q.question, kind: q.kind, options: q.options, scaleMax: q.scaleMax, anonymous: q.anonymous, mine: mine ? String(mine.text) : '' };
}

/** 학생: 답하기 (한 번, 다시 내면 바뀌어요) */
function answerLive(token, questionId, value) {
  var acc = requireStudent_(token);
  lnNeed_('live');
  // 지금 열린 질문이면 캐시에서 (30명이 한꺼번에 답해도 질문 탭을 매번 읽지 않게)
  var cur = lnLiveCurrent_();
  var q = cur && cur.id === String(questionId) ? Object.assign({ open: true }, cur) : lnLive_(lnMust_('liveQuestions', questionId, '질문'));
  if (!q.open) throw new Error('이 질문은 끝났어요.');
  var v;
  if (q.kind === 'word') { v = lnClip_(value, 20).replace(/\s+/g, ' '); if (!v) throw new Error('한두 낱말로 써 주세요.'); }
  else if (q.kind === 'choice') { v = Math.round(Number(value)); if (!(v >= 0 && v < q.options.length)) throw new Error('하나를 골라 주세요.'); v = String(v); }
  else { v = Math.round(Number(value)); if (!(v >= 1 && v <= q.scaleMax)) throw new Error('점수를 골라 주세요.'); v = String(v); }
  var me = lnVoter_(q, String(acc.studentId));
  withLock_(function () { lnSaveLiveAnswer_(q.id, me, v); });
  return { mine: v };
}

/*
 * 실시간 질문 답 지도: 캐시 'lva:질문id' = {답한사람: [줄 id, 시트 줄 번호, 답]}
 * 지도가 있으면 그 질문의 답이 모두 들어 있어요(답은 answerLive 로만 생겨요). 그래서 30명이 동시에 답해도
 * 답 탭 전체를 매번 읽지 않아요. 줄 번호는 다른 줄이 지워지면 밀릴 수 있어서, 고치기 전에 그 줄의 id 를 확인해요.
 */
function lnAnsMapGet_(qid) {
  var raw = CacheService.getScriptCache().get('lva:' + qid);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}
function lnAnsMapPut_(qid, map) {
  var s = JSON.stringify(map);
  if (s.length < 90000) CacheService.getScriptCache().put('lva:' + qid, s, 21600); else lnAnsMapDrop_(qid);
}
function lnAnsMapDrop_(qid) { CacheService.getScriptCache().remove('lva:' + qid); }
/** 시트를 한 번 읽어서 지도를 새로 만들어요. */
function lnAnsMapBuild_(qid) {
  var sh = sheet_(classDb_(), 'liveAnswers');
  var values = sh.getDataRange().getValues(), h = values[0];
  var jq = h.indexOf('questionId'), js = h.indexOf('studentId'), jt = h.indexOf('text'), map = {};
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][jq]) !== String(qid)) continue;
    var t = values[i][jt];
    if (typeof t === 'string' && /^'[=+\-@\t\r]/.test(t)) t = t.slice(1);
    map[String(values[i][js])] = [String(values[i][0]), i + 1, String(t)];
  }
  return map;
}
/** 잠금 안에서 불러요. 한 사람 한 줄: 있으면 답만 고치고, 없으면 한 줄 더해요. */
function lnSaveLiveAnswer_(qid, me, v) {
  var ss = classDb_(), sh = sheet_(ss, 'liveAnswers');
  var map = lnAnsMapGet_(qid);
  var hit = map && map[me];
  if (hit) {
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    var jt = header.indexOf('text');
    var rowId = hit[1] <= sh.getLastRow() ? String(sh.getRange(hit[1], 1, 1, 1).getValues()[0][0]) : '';
    if (jt >= 0 && rowId === hit[0]) {
      sh.getRange(hit[1], jt + 1).setValue(cell_(v));
      forget_(ss, 'liveAnswers');
      map[me] = [hit[0], hit[1], v];
      lnAnsMapPut_(qid, map);
      return;
    }
    map = null; // 줄이 밀렸어요 → 새로 읽어요
  }
  if (!map) {
    map = lnAnsMapBuild_(qid);
    if (map[me]) {
      updateRecord_(ss, 'liveAnswers', map[me][0], { text: v });
      map[me][2] = v;
      lnAnsMapPut_(qid, map);
      return;
    }
  }
  var rec = appendRecord_(ss, 'liveAnswers', { questionId: qid, studentId: me, text: v, createdBy: 'student' });
  map[me] = [String(rec.id), sh.getLastRow(), v];
  lnAnsMapPut_(qid, map);
}

/* ================= 5. 설문 ================= */

var LN_Q_TYPES = ['single', 'multi', 'text', 'scale'];

function lnCleanQuestions_(qs) {
  var out = (qs || []).slice(0, 20).map(function (q) {
    var type = LN_Q_TYPES.indexOf(q && q.type) >= 0 ? q.type : 'single';
    var opts = type === 'single' || type === 'multi' ? (q.options || []).map(function (o) { return lnClip_(o, 60); }).filter(String).slice(0, 10) : [];
    return { type: type, q: lnClip_(q && q.q, 200), options: opts };
  }).filter(function (q) { return q.q && (q.type === 'text' || q.type === 'scale' || q.options.length >= 2); });
  if (!out.length) throw new Error('문항을 하나 이상 넣어 주세요. (고르는 문항은 보기 2개 이상)');
  return out;
}

function lnSurvey_(s) {
  return { id: s.id, title: String(s.title || ''), intro: String(s.intro || ''), questions: lnJson_(s.questions, []), anonymous: isTrue_(s.anonymous),
    open: isTrue_(s.open), closesAt: lnDate_(s.closesAt), forStudents: s.forStudents === '' || s.forStudents === undefined ? true : isTrue_(s.forStudents),
    forParents: isTrue_(s.forParents), t: lnStamp_(s.createdAt) };
}
function lnSurveys_() { return readTable_(classDb_(), 'surveys').map(lnSurvey_).sort(function (a, b) { return b.t - a.t; }); }
function lnSurveyLive_(s) { return s.open && (!s.closesAt || s.closesAt >= todayStr_()); }

function getSurveys() {
  requireTeacher_();
  var resp = readTable_(classDb_(), 'surveyResponses');
  return lnSurveys_().map(function (s) {
    var mine = resp.filter(function (r) { return String(r.surveyId) === s.id; });
    s.count = mine.length;
    s.parentCount = mine.filter(function (r) { return /^p:/.test(String(r.respondentId)) || String(r.createdBy) === 'parent'; }).length;
    s.live = lnSurveyLive_(s);
    return s;
  });
}

/** 교사: 설문 만들기·고치기. d = {title, intro, questions, anonymous, forStudents, forParents, closesAt, nonce} */
function saveSurvey(id, d) {
  requireTeacher_();
  d = d || {};
  var title = lnClip_(d.title, 100);
  if (!title) throw new Error('설문 이름을 써 주세요.');
  var rec = { title: title, intro: lnClip_(d.intro, 500), closesAt: lnDate_(d.closesAt), forStudents: d.forStudents !== false, forParents: !!d.forParents };
  if (!rec.forStudents && !rec.forParents) throw new Error('누구에게 받을지 골라 주세요.');
  var qs = lnCleanQuestions_(d.questions);
  if (id) {
    var old = lnSurvey_(lnMust_('surveys', id, '설문'));
    var had = readTable_(classDb_(), 'surveyResponses').some(function (r) { return String(r.surveyId) === String(id); });
    if (had) {
      if (JSON.stringify(old.questions) !== JSON.stringify(qs) || old.anonymous !== !!d.anonymous) throw new Error('답이 들어온 설문은 문항과 "이름 없이"를 바꿀 수 없어요.');
    } else { rec.questions = JSON.stringify(qs); rec.anonymous = !!d.anonymous; }
    updateRecord_(classDb_(), 'surveys', id, rec);
  } else if (lnOnce_(d.nonce)) appendRecord_(classDb_(), 'surveys', Object.assign(rec, { questions: JSON.stringify(qs), anonymous: !!d.anonymous, open: false }));
  return getSurveys();
}

function setSurveyOpen(id, open) {
  requireTeacher_();
  lnMust_('surveys', id, '설문');
  updateRecord_(classDb_(), 'surveys', id, { open: !!open });
  return getSurveys();
}

function deleteSurvey(id) {
  requireTeacher_();
  withLock_(function () {
    deleteRecords_(classDb_(), 'surveyResponses', function (r) { return String(r.surveyId) === String(id); });
    deleteRecords_(classDb_(), 'surveys', function (x) { return String(x.id) === String(id); });
  });
  return getSurveys();
}

/** 답을 문항에 맞게 정리해요. 고르는 문항과 척도는 꼭 답해야 해요. */
function lnCleanAnswers_(s, answers) {
  answers = Array.isArray(answers) ? answers : [];
  return s.questions.map(function (q, i) {
    var a = answers[i];
    if (q.type === 'single') { a = Math.round(Number(a)); if (!(a >= 0 && a < q.options.length) || answers[i] === '' || answers[i] === null || answers[i] === undefined) throw new Error((i + 1) + '번 문항을 골라 주세요.'); return a; }
    if (q.type === 'multi') {
      var arr = (Array.isArray(a) ? a : []).map(Number).filter(function (x, j, all) { return x >= 0 && x < q.options.length && Math.round(x) === x && all.indexOf(x) === j; }).sort();
      if (!arr.length) throw new Error((i + 1) + '번 문항을 하나 이상 골라 주세요.');
      return arr;
    }
    if (q.type === 'scale') { a = Math.round(Number(a)); if (!(a >= 1 && a <= 5)) throw new Error((i + 1) + '번 문항 점수를 골라 주세요.'); return a; }
    return lnClip_(a, 500);
  });
}

function lnRespondent_(s, rid) { return s.anonymous ? lnHash_('sv' + s.id, rid) : rid; }

function lnSaveResponse_(s, rid, answers, by) {
  if (!lnSurveyLive_(s)) throw new Error('설문이 끝났어요.');
  var clean = lnCleanAnswers_(s, answers);
  var me = lnRespondent_(s, rid);
  upsert_(classDb_(), 'surveyResponses', function (r) { return String(r.surveyId) === s.id && String(r.respondentId) === me; },
    function (old) { return old ? { answers: JSON.stringify(clean) } : { surveyId: s.id, respondentId: me, answers: JSON.stringify(clean), createdBy: by }; });
  return clean;
}

function lnSurveysFor_(rid, who) {
  var resp = readTable_(classDb_(), 'surveyResponses');
  return lnSurveys_().filter(function (s) { return lnSurveyLive_(s) && (who === 'parent' ? s.forParents : s.forStudents); }).slice(0, 10).map(function (s) {
    var me = lnRespondent_(s, rid);
    var mine = resp.filter(function (r) { return String(r.surveyId) === s.id && String(r.respondentId) === me; })[0];
    return { id: s.id, title: s.title, intro: s.intro, questions: s.questions, anonymous: s.anonymous, closesAt: s.closesAt, answers: mine ? lnJson_(mine.answers, null) : null };
  });
}

/** 학생: 지금 받는 설문과 내 답 (마감 전에는 고칠 수 있어요) */
function studentSurveys(token) {
  var acc = requireStudent_(token);
  lnNeed_('surveys');
  return lnSurveysFor_(String(acc.studentId), 'student');
}

function submitSurvey(token, surveyId, answers) {
  var acc = requireStudent_(token);
  lnNeed_('surveys');
  var s = lnSurvey_(lnMust_('surveys', surveyId, '설문'));
  if (!s.forStudents) throw new Error('학생 설문이 아니에요.');
  lnSaveResponse_(s, String(acc.studentId), answers, 'student');
  return studentSurveys(token);
}

/** 학부모 화면용 (agent C): 학부모 확인을 마친 뒤 studentId(자녀)로 불러요. */
function surveysForParent_(studentId) {
  if (!enabled_('surveys')) return [];
  return lnSurveysFor_('p:' + String(studentId), 'parent');
}
function submitParentSurvey_(studentId, surveyId, answers) {
  if (!enabled_('surveys')) throw new Error('설문 기능이 꺼져 있어요.');
  var s = lnSurvey_(lnMust_('surveys', surveyId, '설문'));
  if (!s.forParents) throw new Error('학부모 설문이 아니에요.');
  lnSaveResponse_(s, 'p:' + String(studentId), answers, 'parent');
  return surveysForParent_(studentId);
}

/** 교사: 결과 요약 + 표(내려받기용). 이름 없는 설문은 이름을 보내지 않아요. */
function surveyResults(id) {
  requireTeacher_();
  var s = lnSurvey_(lnMust_('surveys', id, '설문'));
  var names = {}; if (!s.anonymous) rosterList_().forEach(function (r) { names[r.key] = r; });
  var rows = readTable_(classDb_(), 'surveyResponses').filter(function (r) { return String(r.surveyId) === s.id; }).map(function (r) {
    var rid = String(r.respondentId), parent = /^p:/.test(rid) || String(r.createdBy) === 'parent';
    var st = s.anonymous ? null : names[rid.replace(/^p:/, '')];
    return { who: parent ? '학부모' : '학생', number: st ? st.number : 0, name: st ? st.name : '', answers: lnJson_(r.answers, []), t: s.anonymous ? 0 : lnStamp_(r.createdAt) };
  }).sort(function (a, b) { return (a.who < b.who ? -1 : a.who > b.who ? 1 : 0) || (a.number || 999) - (b.number || 999) || a.t - b.t; });
  s.summary = s.questions.map(function (q, i) {
    var o = { type: q.type, q: q.q, options: q.options, n: 0 };
    if (q.type === 'single' || q.type === 'multi') {
      o.counts = q.options.map(function () { return 0; });
      rows.forEach(function (r) { var a = r.answers[i]; if (a === undefined || a === null || a === '') return; o.n++; [].concat(a).forEach(function (x) { if (o.counts[x] !== undefined) o.counts[x]++; }); });
    } else if (q.type === 'scale') {
      o.counts = [0, 0, 0, 0, 0]; var sum = 0;
      rows.forEach(function (r) { var a = Number(r.answers[i]); if (a >= 1 && a <= 5) { o.counts[a - 1]++; sum += a; o.n++; } });
      o.avg = o.n ? Math.round(sum / o.n * 10) / 10 : 0;
    } else {
      o.texts = rows.map(function (r) { return String(r.answers[i] || ''); }).filter(String).slice(0, 200);
      o.n = o.texts.length;
    }
    return o;
  });
  s.rows = rows;
  s.students = lnStudents_().length;
  return s;
}

/* ================= 6. 앨범 ================= */

var LN_AUD = ['teacher', 'students', 'parents', 'all'];

function lnPhoto_(a) {
  return { id: a.id, albumName: String(a.albumName || '앨범'), caption: String(a.caption || ''), fileId: String(a.fileId || ''), thumbId: String(a.thumbId || ''),
    date: lnDate_(a.date) || fmtDate_(a.createdAt), audience: LN_AUD.indexOf(String(a.audience)) >= 0 ? String(a.audience) : 'teacher', t: lnStamp_(a.createdAt) };
}
function lnAlbum_() { return readTable_(classDb_(), 'album').map(lnPhoto_).sort(function (a, b) { return (b.date < a.date ? -1 : b.date > a.date ? 1 : 0) || b.t - a.t; }); }

function getAlbum() {
  requireTeacher_();
  var photos = lnAlbum_();
  var albums = [];
  photos.forEach(function (p) { if (albums.indexOf(p.albumName) < 0) albums.push(p.albumName); });
  var noConsent = readTable_(privateDb_(), 'roster').filter(function (r) { return !isTrue_(r.consentPhoto); })
    .map(function (r) { return { number: Number(r.number), name: String(r.name) }; }).sort(function (a, b) { return a.number - b.number; });
  return { photos: photos.slice(0, 600), albums: albums, noPhotoConsent: noConsent };
}

/** 교사: 사진 한 장을 앨범에 넣어요 (화면이 여러 장을 한 장씩 올려요) */
function addAlbumPhoto(albumName, caption, audience, date, photoId) {
  requireTeacher_();
  var ph = claimPhoto_('teacher', photoId);
  if (!ph) throw new Error('사진을 골라 주세요.');
  var rec = { albumName: lnClip_(albumName, 40) || '우리 반 앨범', caption: lnClip_(caption, 200), fileId: ph.fileId, thumbId: ph.thumbId,
    date: lnDate_(date) || todayStr_(), audience: LN_AUD.indexOf(audience) >= 0 ? audience : 'teacher' };
  return { id: appendRecord_(classDb_(), 'album', rec).id };
}

/** 교사: 설명·공개 범위·앨범 이름 고치기 */
function updateAlbumPhoto(id, patch) {
  requireTeacher_();
  lnMust_('album', id, '사진');
  patch = patch || {};
  var p = {};
  if (patch.caption !== undefined) p.caption = lnClip_(patch.caption, 200);
  if (patch.albumName !== undefined) p.albumName = lnClip_(patch.albumName, 40) || '우리 반 앨범';
  if (LN_AUD.indexOf(patch.audience) >= 0) p.audience = patch.audience;
  if (Object.keys(p).length) updateRecord_(classDb_(), 'album', id, p);
  return getAlbum();
}

/** 교사: 한 앨범 전체의 공개 범위 */
function setAlbumAudience(albumName, audience) {
  requireTeacher_();
  if (LN_AUD.indexOf(audience) < 0) throw new Error('보이는 사람을 골라 주세요.');
  withLock_(function () {
    lnAlbum_().forEach(function (p) { if (p.albumName === String(albumName) && p.audience !== audience) updateRecord_(classDb_(), 'album', p.id, { audience: audience }); });
  });
  return getAlbum();
}

function deleteAlbumPhoto(id) {
  requireTeacher_();
  var a = lnFind_('album', id);
  if (a) { trashPhotos_([a.fileId, a.thumbId]); deleteRecord_(classDb_(), 'album', id); }
  return getAlbum();
}

/** 학생: 학생에게 공개한 사진 (앨범별) */
function studentAlbum(token) {
  requireStudent_(token);
  lnNeed_('album');
  return lnAlbum_().filter(function (p) { return p.audience === 'students' || p.audience === 'all'; }).slice(0, 300)
    .map(function (p) { return { id: p.id, albumName: p.albumName, caption: p.caption, fileId: p.fileId, thumbId: p.thumbId, date: p.date }; });
}

/** 학부모 화면용 (agent C): 학부모에게 공개한 사진 목록. 사진 내용은 parentThumbs_ / parentPhoto_ 로 */
function albumForParent_() {
  if (!enabled_('album')) return [];
  return lnAlbum_().filter(function (p) { return p.audience === 'parents' || p.audience === 'all'; }).slice(0, 300)
    .map(function (p) { return { id: p.id, albumName: p.albumName, caption: p.caption, fileId: p.fileId, thumbId: p.thumbId, date: p.date }; });
}

// ==================== life.gs ====================
/**
 * 담임 도우미 - 학급살이: 모둠·모둠 점수, 학급 화폐(통장·월급·가게)
 * 수업 도구(사다리, 룰렛, 타이머 …)는 화면에서만 돌아가고, 서버에는 "모둠으로 저장"만 와요.
 *
 * 두 번 눌러도 두 번 들어가지 않게:
 * - 화폐 내역(classMoney)은 ref 열로 막아요. (월급 'salary:달:학생', 하루 수당 'role:날짜:학생', 가게 'order:신청ID', 화면 요청 'req:요청ID:학생')
 * - 모둠 점수(groupPoints)는 화면이 만든 요청 번호로 줄 id 를 정해요.
 */

var GROUP_COLORS = ['#3A43A6', '#E76F51', '#2A9D8F', '#E9A23B', '#8E5BB5', '#4C78B8', '#C44569', '#5C8A3A', '#7A5230', '#5E6275'];
var GROUP_MAX = 12;
var MONEY_MAX = 100000;
var ORDER_PENDING_MAX = 3;

/* ---------- 공통 ---------- */

/** 학급 화폐와 모둠 점수 설정 (학급 DB classSettings) */
function lifeSet_() {
  var i = classInfo_();
  var num = function (v, d) { var n = Math.floor(Number(v)); return isFinite(n) && n >= 0 ? n : d; };
  return {
    moneyName: String(i.moneyName || '별'), unit: String(i.moneyUnit || '별'),
    dailyPay: num(i.roleDailyPay, 0), monthlyPay: num(i.roleMonthlyPay, 0), groupRate: num(i.groupMoneyRate, 0)
  };
}

function clip_(s, n) { return String(s === undefined || s === null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim().slice(0, n); }

function intIn_(v, lo, hi, what) {
  var n = Number(v);
  if (!isFinite(n) || Math.floor(n) !== n || n < lo || n > hi) throw new Error((what || '숫자') + '는 ' + lo + '부터 ' + hi + ' 사이의 정수로 써 주세요.');
  return n;
}

/** 화면이 보낸 요청 번호. 모양이 이상하면 새로 만들어요(그때는 두 번 누름을 막지 못해요). */
function reqId_(r) {
  r = String(r || '');
  return /^[A-Za-z0-9_-]{6,40}$/.test(r) ? r : Utilities.getUuid().slice(0, 13);
}

/** 계정이 생기기 전 명단 id 로 저장된 학생을 지금의 key(학생 ID)로 바꿔 주는 함수 */
function keyFixer_() {
  var m = {};
  readTable_(privateDb_(), 'roster').forEach(function (r) { if (r.studentId) m[String(r.id)] = String(r.studentId); });
  return function (k) { k = String(k || ''); return m[k] || k; };
}

function needMod_(id, label) {
  if (!enabled_(id)) throw new Error(label + ' 기능이 꺼져 있어요.');
}

function monthStr_() { return todayStr_().slice(0, 7); }

/* ---------- 화폐 내역 ---------- */

function ledger_() {
  var fix = keyFixer_();
  return readTable_(classDb_(), 'classMoney').map(function (r) {
    return { id: r.id, key: fix(r.studentId), amount: Number(r.amount) || 0, reason: String(r.reason || ''), kind: String(r.kind || ''),
      date: fmtDate_(r.date) || fmtDate_(r.createdAt), ref: String(r.ref || '') };
  });
}

function balances_(led) {
  var m = {};
  led.forEach(function (r) { m[r.key] = (m[r.key] || 0) + r.amount; });
  return m;
}

/** 잠금 안에서 ref 가 이미 있는 줄은 빼고 넣어요. 들어간 줄 수를 돌려줘요. */
function addMoneyRows_(rows, check) {
  return withLock_(function () {
    var ss = classDb_();
    forget_(ss, 'classMoney');
    var led = ledger_();
    var have = {};
    led.forEach(function (r) { if (r.ref) have[r.ref] = true; });
    var fresh = rows.filter(function (r) { return !r.ref || !have[r.ref]; });
    if (check) check(fresh, balances_(led));
    if (fresh.length) appendRecords_(ss, 'classMoney', fresh.map(function (r) {
      return { studentId: String(r.studentId), amount: r.amount, reason: r.reason || '', kind: r.kind || 'etc', date: r.date || todayStr_(), ref: r.ref || '', createdBy: r.createdBy || '' };
    }));
    return fresh.length;
  });
}

function rosterKeys_() {
  var m = {};
  rosterList_().forEach(function (r) { m[r.key] = r; });
  return m;
}

/* ---------- 학급 화폐: 교사 ---------- */

/** 교사: 학급 화폐 전체 (잔액, 최근 내역, 가게, 신청) */
function getMoney() {
  requireTeacher_();
  needMod_('money', '학급 화폐');
  var set = lifeSet_();
  var roster = rosterList_();
  var names = {}; roster.forEach(function (r) { names[r.key] = r; });
  var led = ledger_();
  var bal = balances_(led);
  var month = monthStr_();
  var salaryDone = led.some(function (r) { return r.ref.indexOf('salary:' + month + ':') === 0; });
  var orders = ordersList_().map(function (o) { var s = names[o.key]; o.number = s ? s.number : ''; o.name = s ? s.name : ''; o.balance = bal[o.key] || 0; return o; });
  return {
    settings: set, month: month, salaryDone: salaryDone,
    students: roster.map(function (r) { return { key: r.key, number: r.number, name: r.name, balance: bal[r.key] || 0, hasAccount: !!r.studentId }; }),
    recent: led.slice(-60).reverse().map(function (r) { var s = names[r.key]; return { id: r.id, number: s ? s.number : '', name: s ? s.name : '(명단에 없음)', amount: r.amount, reason: r.reason, kind: r.kind, date: r.date }; }),
    items: shopItems_(false),
    pending: orders.filter(function (o) { return o.status === 'requested'; }),
    decided: orders.filter(function (o) { return o.status !== 'requested' && o.status !== 'canceled'; }).slice(0, 20),
    rolePeople: rolePeople_().length
  };
}

/** 교사: 한 학생의 통장 내역 */
function getStudentLedger(key) {
  requireTeacher_();
  needMod_('money', '학급 화폐');
  key = String(key);
  if (!rosterKeys_()[key]) throw new Error('명단에 없는 학생이에요.');
  var list = ledger_().filter(function (r) { return r.key === key; });
  return { balance: list.reduce(function (n, r) { return n + r.amount; }, 0), list: list.reverse().slice(0, 100).map(function (r) { return { amount: r.amount, reason: r.reason, kind: r.kind, date: r.date }; }) };
}

/** 교사: 화폐 이름, 단위, 1인 1역 수당·월급, 모둠 점수 1점당 금액 */
function saveMoneySettings(name, unit, dailyPay, monthlyPay, groupRate) {
  requireTeacher_();
  name = clip_(name, 10) || '별';
  unit = clip_(unit, 5) || name.slice(0, 5);
  dailyPay = intIn_(dailyPay || 0, 0, 1000, '하루 수당');
  monthlyPay = intIn_(monthlyPay || 0, 0, MONEY_MAX, '한 달 월급');
  groupRate = intIn_(groupRate || 0, 0, 1000, '모둠 점수 1점당 금액');
  var ss = classDb_();
  withLock_(function () {
    setKeyValue_(ss, 'classSettings', 'moneyName', name, '학급 화폐 이름');
    setKeyValue_(ss, 'classSettings', 'moneyUnit', unit, '학급 화폐 단위');
    setKeyValue_(ss, 'classSettings', 'roleDailyPay', dailyPay, '1인 1역 "오늘 했어요" 하루 수당');
    setKeyValue_(ss, 'classSettings', 'roleMonthlyPay', monthlyPay, '1인 1역 한 달 월급');
    setKeyValue_(ss, 'classSettings', 'groupMoneyRate', groupRate, '모둠 점수 1점당 화폐');
  });
  return lifeSet_();
}

/** 교사: 여러 학생에게 주거나(take=false) 빼요(take=true). 뺄 때 잔액이 모자라면 아무에게도 빼지 않아요. */
function giveMoney(keys, amount, reason, take, reqId) {
  requireTeacher_();
  needMod_('money', '학급 화폐');
  amount = intIn_(amount, 1, MONEY_MAX, '금액');
  var roster = rosterKeys_();
  keys = (keys || []).map(String).filter(function (k, i, a) { return roster[k] && a.indexOf(k) === i; });
  if (!keys.length) throw new Error('학생을 골라 주세요.');
  reason = clip_(reason, 40) || (take ? '선생님이 뺌' : '선생님이 줌');
  var rid = reqId_(reqId);
  var rows = keys.map(function (k) { return { studentId: k, amount: take ? -amount : amount, reason: reason, kind: take ? 'fine' : 'give', ref: 'req:' + rid + ':' + k }; });
  addMoneyRows_(rows, function (fresh, bal) {
    if (!take) return;
    var short = fresh.filter(function (r) { return (bal[r.studentId] || 0) + r.amount < 0; }).map(function (r) { return roster[r.studentId].number + '번'; });
    if (short.length) throw new Error(short.join(', ') + ' 학생은 잔액이 모자라서 뺄 수 없어요. (잔액은 0보다 작아질 수 없어요)');
  });
  return getMoney();
}

/** 지금 1인 1역을 맡은 학생 key 목록 */
function rolePeople_() {
  var roles = roleList_();
  if (!roles.length) return [];
  var keys = [];
  assignment_(roles, rosterList_(), roleSettings_().offset).forEach(function (a) { a.keys.forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
  return keys;
}

/** 교사: 이번 달 1인 1역 월급 (한 달에 한 번만 들어가요) */
function paySalary() {
  requireTeacher_();
  needMod_('money', '학급 화폐');
  var set = lifeSet_();
  if (!(set.monthlyPay > 0)) throw new Error('설정 → 기능별 설정에서 한 달 월급을 먼저 정해 주세요.');
  var people = rolePeople_();
  if (!people.length) throw new Error('1인 1역을 맡은 학생이 없어요.');
  var month = monthStr_();
  var n = addMoneyRows_(people.map(function (k) { return { studentId: k, amount: set.monthlyPay, reason: (Number(month.slice(5)) + '월 월급 (1인 1역)'), kind: 'salary', ref: 'salary:' + month + ':' + k }; }));
  var out = getMoney();
  out.paidCount = n;
  return out;
}

/** 1인 1역 "오늘 했어요" 하루 수당. roles.gs 의 checkRoleDone 이 불러요. 하루에 한 번만, 새로 들어간 금액을 돌려줘요. */
function payRoleDaily_(acc) {
  try {
    if (!enabled_('money')) return 0;
    var amt = lifeSet_().dailyPay;
    if (!(amt > 0)) return 0;
    var key = String(acc.studentId), today = todayStr_();
    return addMoneyRows_([{ studentId: key, amount: amt, reason: '1인 1역 했어요', kind: 'role', date: today, ref: 'role:' + today + ':' + key, createdBy: 'student' }]) ? amt : 0;
  } catch (e) {
    return 0; // 수당이 안 들어가도 "오늘 했어요"는 저장돼요.
  }
}

/* ---------- 가게 ---------- */

function shopItems_(activeOnly) {
  return readTable_(classDb_(), 'shopItems').map(function (r) {
    var st = Number(r.stock);
    return { id: r.id, name: String(r.name), price: Number(r.price) || 0, stock: r.stock === '' || !isFinite(st) ? -1 : st, description: String(r.description || ''), active: r.active === '' ? true : isTrue_(r.active) };
  }).filter(function (x) { return !activeOnly || x.active; });
}

function ordersList_() {
  var fix = keyFixer_();
  return readTable_(classDb_(), 'shopOrders').map(function (o) {
    return { id: o.id, itemId: String(o.itemId), key: fix(o.studentId), price: Number(o.price) || 0, status: String(o.status || 'requested'), itemName: String(o.itemName || ''), date: fmtDate_(o.createdAt) };
  }).reverse();
}

/** 교사: 가게 물건 넣기·고치기. id 가 없으면 같은 이름의 물건을 고쳐요(두 번 눌러도 하나만). */
function saveShopItem(id, name, price, stock, description, active) {
  requireTeacher_();
  needMod_('money', '학급 화폐');
  name = requireText_(clip_(name, 60), 30, '물건 이름');
  var obj = { name: name, price: intIn_(price, 0, MONEY_MAX, '가격'), stock: intIn_(stock === '' || stock === null || stock === undefined ? -1 : stock, -1, 999, '남은 개수'),
    description: clip_(description, 100), active: active === undefined ? true : !!active };
  upsert_(classDb_(), 'shopItems', function (r) { return id ? String(r.id) === String(id) : String(r.name) === name; }, function (old) {
    if (id && !old) throw new Error('고칠 물건을 찾지 못했어요.');
    return obj;
  });
  return getMoney();
}

function deleteShopItem(id) {
  requireTeacher_();
  needMod_('money', '학급 화폐');
  deleteRecord_(classDb_(), 'shopItems', id);
  return getMoney();
}

/** 교사: 구매 신청 승인(잔액에서 빼요) 또는 거절. 이미 정한 신청은 그대로 둬요. */
function decideOrder(orderId, ok) {
  requireTeacher_();
  needMod_('money', '학급 화폐');
  var ss = classDb_();
  withLock_(function () {
    forget_(ss, 'shopOrders');
    var o = ordersList_().filter(function (x) { return x.id === String(orderId); })[0];
    if (!o) throw new Error('신청을 찾지 못했어요.');
    if (o.status !== 'requested') return;
    if (!ok) { updateRecord_(ss, 'shopOrders', o.id, { status: 'rejected', decidedAt: new Date() }); return; }
    var item = shopItems_(false).filter(function (x) { return x.id === o.itemId; })[0];
    if (item && item.stock === 0) throw new Error('"' + o.itemName + '"이(가) 다 팔렸어요. 거절하거나 개수를 늘려 주세요.');
    addMoneyRows_([{ studentId: o.key, amount: -o.price, reason: '가게: ' + o.itemName, kind: 'shop', ref: 'order:' + o.id }], function (fresh, bal) {
      if (fresh.length && (bal[o.key] || 0) - o.price < 0) throw new Error('잔액이 모자라서 승인할 수 없어요.');
    });
    if (item && item.stock > 0) updateRecord_(ss, 'shopItems', item.id, { stock: item.stock - 1 });
    updateRecord_(ss, 'shopOrders', o.id, { status: 'approved', decidedAt: new Date() });
  });
  return getMoney();
}

/** 교사: 산 쿠폰을 썼다고 표시 */
function markOrderUsed(orderId) {
  requireTeacher_();
  needMod_('money', '학급 화폐');
  upsert_(classDb_(), 'shopOrders', function (o) { return String(o.id) === String(orderId); }, function (old) {
    if (!old) throw new Error('신청을 찾지 못했어요.');
    return String(old.status) === 'approved' ? { status: 'used' } : null;
  });
  return getMoney();
}

/* ---------- 학급 화폐: 학생 (자기 것만) ---------- */

function myMoneyData_(acc) {
  var key = String(acc.studentId);
  var set = lifeSet_();
  var mine = ledger_().filter(function (r) { return r.key === key; });
  var balance = mine.reduce(function (n, r) { return n + r.amount; }, 0);
  var orders = ordersList_().filter(function (o) { return o.key === key; });
  var pending = orders.filter(function (o) { return o.status === 'requested'; }).reduce(function (n, o) { return n + o.price; }, 0);
  return {
    name: set.moneyName, unit: set.unit, balance: balance, available: balance - pending,
    ledger: mine.reverse().slice(0, 30).map(function (r) { return { amount: r.amount, reason: r.reason, kind: r.kind, date: r.date }; }),
    items: shopItems_(true).map(function (x) { return { id: x.id, name: x.name, price: x.price, soldOut: x.stock === 0, description: x.description }; }),
    orders: orders.filter(function (o) { return o.status !== 'canceled'; }).slice(0, 15).map(function (o) { return { id: o.id, itemName: o.itemName, price: o.price, status: o.status, date: o.date }; })
  };
}

/** 학생: 내 통장 */
function myMoney(token) {
  var acc = requireStudent_(token);
  needMod_('money', '학급 화폐');
  return myMoneyData_(acc);
}

/** 학생: "사고 싶어요" (선생님이 승인하면 통장에서 빠져요). 같은 물건을 기다리는 중이면 또 만들지 않아요. */
function requestPurchase(token, itemId) {
  var acc = requireStudent_(token);
  needMod_('money', '학급 화폐');
  var key = String(acc.studentId);
  withLock_(function () {
    forget_(classDb_(), 'shopOrders');
    var item = shopItems_(true).filter(function (x) { return x.id === String(itemId); })[0];
    if (!item) throw new Error('지금은 살 수 없는 물건이에요.');
    if (item.stock === 0) throw new Error('다 팔렸어요.');
    var d = myMoneyData_(acc);
    var waiting = d.orders.filter(function (o) { return o.status === 'requested'; });
    if (ordersList_().some(function (o) { return o.key === key && o.itemId === item.id && o.status === 'requested'; })) return;
    if (waiting.length >= ORDER_PENDING_MAX) throw new Error('선생님이 확인하기를 기다리는 신청이 ' + ORDER_PENDING_MAX + '개 있어요. 조금 기다려 주세요.');
    if (d.available < item.price) throw new Error(d.unit + '이(가) 모자라요. (쓸 수 있는 돈 ' + d.available + d.unit + ')');
    appendRecord_(classDb_(), 'shopOrders', { itemId: item.id, studentId: key, price: item.price, status: 'requested', itemName: item.name, createdBy: 'student' });
  });
  return myMoneyData_(acc);
}

/** 학생: 기다리는 신청 취소 */
function cancelPurchase(token, orderId) {
  var acc = requireStudent_(token);
  needMod_('money', '학급 화폐');
  var key = String(acc.studentId);
  var fix = keyFixer_();
  upsert_(classDb_(), 'shopOrders', function (o) { return String(o.id) === String(orderId) && fix(o.studentId) === key; }, function (old) {
    if (!old) throw new Error('신청을 찾지 못했어요.');
    return String(old.status) === 'requested' ? { status: 'canceled' } : null;
  });
  return myMoneyData_(acc);
}

/* ---------- 모둠 ---------- */

function groupPeriod_() { return Math.max(1, Number(classInfo_().groupPeriod) || 1); }

function groupsActive_() {
  var fix = keyFixer_();
  return readTable_(classDb_(), 'groups').filter(function (g) { return g.active === '' || isTrue_(g.active); }).map(function (g, i) {
    return { id: g.id, name: String(g.name), color: /^#[0-9A-Fa-f]{6}$/.test(String(g.color)) ? String(g.color) : GROUP_COLORS[i % GROUP_COLORS.length],
      members: String(g.members || '').split(',').map(function (s) { return fix(s.trim()); }).filter(Boolean), setName: String(g.setName || '') };
  });
}

function groupPointRows_() {
  return readTable_(classDb_(), 'groupPoints').map(function (p) {
    return { id: p.id, groupId: String(p.groupId), amount: Number(p.amount) || 0, reason: String(p.reason || ''), date: fmtDate_(p.date) || fmtDate_(p.createdAt), period: Number(p.period) || 1 };
  });
}

function groupScores_(groups, rows, period) {
  var m = {};
  rows.forEach(function (p) { if (p.period === period) m[p.groupId] = (m[p.groupId] || 0) + p.amount; });
  return groups.map(function (g) { return { id: g.id, name: g.name, color: g.color, points: m[g.id] || 0, size: g.members.length }; });
}

/** 교사: 모둠과 점수 */
function getGroups() {
  requireTeacher_();
  needMod_('groups', '모둠');
  var roster = rosterList_();
  var names = {}; roster.forEach(function (r) { names[r.key] = r; });
  var groups = groupsActive_();
  var rows = groupPointRows_();
  var period = groupPeriod_();
  var scores = groupScores_(groups, rows, period);
  var allNames = {};
  readTable_(classDb_(), 'groups').forEach(function (g) { allNames[g.id] = String(g.name); });
  var past = [];
  for (var p = period - 1; p >= Math.max(1, period - 5); p--) {
    var tot = {};
    rows.forEach(function (r) { if (r.period === p) tot[r.groupId] = (tot[r.groupId] || 0) + r.amount; });
    var list = Object.keys(tot).map(function (id) { return { name: allNames[id] || '지운 모둠', points: tot[id] }; }).sort(function (a, b) { return b.points - a.points; });
    if (list.length) past.push({ period: p, rows: list });
  }
  var set = lifeSet_();
  var month = groups.length ? groups[0].setName : '';
  var converted = {};
  if (enabled_('money')) ledger_().forEach(function (r) { var m = /^group:(\d+):([^:]+):/.exec(r.ref); if (m && Number(m[1]) === period) converted[m[2]] = true; });
  return {
    period: period, setName: month,
    groups: groups.map(function (g, i) {
      return { id: g.id, name: g.name, color: g.color, points: scores[i].points, converted: !!converted[g.id],
        members: g.members.filter(function (k) { return names[k]; }).map(function (k) { return { key: k, number: names[k].number, name: names[k].name }; }) };
    }),
    students: roster.map(function (r) { return { key: r.key, number: r.number, name: r.name }; }),
    history: rows.slice(-40).reverse().map(function (r) { return { id: r.id, group: allNames[r.groupId] || '지운 모둠', amount: r.amount, reason: r.reason, date: r.date, period: r.period, now: r.period === period }; }),
    past: past, moneyOn: enabled_('money'), rate: set.groupRate, unit: set.unit, colors: GROUP_COLORS
  };
}

/** 모둠 목록 정리: 이름·색·모둠원 검사, 한 학생은 한 모둠에만 */
function cleanGroups_(list) {
  var roster = rosterKeys_();
  var used = {}, names = {};
  list = (list || []).slice(0, GROUP_MAX + 1);
  if (list.length > GROUP_MAX) throw new Error('모둠은 ' + GROUP_MAX + '개까지 만들 수 있어요.');
  return list.map(function (g, i) {
    var name = clip_(g.name, 20) || (i + 1) + '모둠';
    if (names[name]) throw new Error('모둠 이름 "' + name + '"이 두 번 나와요. 이름을 다르게 해 주세요.');
    names[name] = true;
    var members = (g.members || []).map(String).filter(function (k) { if (!roster[k] || used[k]) return false; used[k] = true; return true; });
    return { id: g.id ? String(g.id) : '', name: name, color: /^#[0-9A-Fa-f]{6}$/.test(String(g.color)) ? String(g.color) : GROUP_COLORS[i % GROUP_COLORS.length], members: members };
  });
}

/**
 * 교사: 모둠 저장. list = [{id?, name, color, members:[key]}]
 * id 가 있으면 그 모둠을, 없으면 같은 이름의 모둠을 고쳐요. 목록에 없는 모둠은 쉬게 해요(점수 내역은 남아요).
 * fresh 가 true 면(수업 도구 "모둠 만들기"에서 저장) 지금 모둠을 모두 쉬게 하고 새로 만들고, 점수도 새 판으로 시작해요.
 */
function saveGroups(list, setName, fresh) {
  requireTeacher_();
  needMod_('groups', '모둠');
  list = cleanGroups_(list);
  setName = clip_(setName, 30);
  var ss = classDb_();
  withLock_(function () {
    forget_(ss, 'groups');
    var cur = groupsActive_();
    if (fresh) {
      // 똑같은 모둠을 두 번 저장하면(두 번 누름) 그대로 둬요.
      var sig = function (gs) { return gs.map(function (g) { return g.name + ':' + g.members.slice().sort().join(','); }).join('|'); };
      if (cur.length && sig(cur) === sig(list)) return;
      cur.forEach(function (g) { updateRecord_(ss, 'groups', g.id, { active: false }); });
      if (cur.length) setKeyValue_(ss, 'classSettings', 'groupPeriod', groupPeriod_() + 1, '모둠 점수 몇 번째 판');
      if (list.length) appendRecords_(ss, 'groups', list.map(function (g) { return { name: g.name, members: g.members.join(','), color: g.color, active: true, setName: setName }; }));
      return;
    }
    var claimed = {};
    list.forEach(function (g) {
      var old = cur.filter(function (c) { return !claimed[c.id] && (g.id ? c.id === g.id : c.name === g.name); })[0];
      if (old) {
        claimed[old.id] = true;
        updateRecord_(ss, 'groups', old.id, { name: g.name, color: g.color, members: g.members.join(','), setName: setName || old.setName });
      } else {
        var made = appendRecord_(ss, 'groups', { name: g.name, members: g.members.join(','), color: g.color, active: true, setName: setName });
        claimed[made.id] = true;
      }
    });
    cur.forEach(function (c) { if (!claimed[c.id]) updateRecord_(ss, 'groups', c.id, { active: false }); });
  });
  return getGroups();
}

/** 교사: 모둠 점수 주기 (+/-). reqId 가 같으면 한 번만 들어가요. */
function addGroupPoints(groupIds, amount, reason, reqId) {
  requireTeacher_();
  needMod_('groups', '모둠');
  amount = intIn_(amount, -10, 10, '점수');
  if (!amount) throw new Error('점수를 골라 주세요.');
  var active = {};
  groupsActive_().forEach(function (g) { active[g.id] = true; });
  groupIds = (groupIds || []).map(String).filter(function (id, i, a) { return active[id] && a.indexOf(id) === i; });
  if (!groupIds.length) throw new Error('모둠을 골라 주세요.');
  reason = clip_(reason, 40);
  var rid = reqId_(reqId);
  var ss = classDb_();
  withLock_(function () {
    forget_(ss, 'groupPoints');
    var have = {};
    readTable_(ss, 'groupPoints').forEach(function (p) { have[String(p.id)] = true; });
    var period = groupPeriod_(), today = todayStr_();
    var rows = groupIds.map(function (g) { return { id: 'GRP-' + rid + '-' + g, groupId: g, amount: amount, reason: reason, date: today, period: period }; })
      .filter(function (r) { return !have[r.id]; });
    if (rows.length) appendRecords_(ss, 'groupPoints', rows);
  });
  return getGroups();
}

/** 교사: 잘못 준 점수 하나 지우기 (지금 판의 것만) */
function undoGroupPoint(id) {
  requireTeacher_();
  needMod_('groups', '모둠');
  var row = groupPointRows_().filter(function (p) { return p.id === String(id); })[0];
  if (row && row.period === groupPeriod_()) deleteRecord_(classDb_(), 'groupPoints', row.id);
  return getGroups();
}

/** 교사: 점수를 0으로 새로 시작 (지난 점수는 내역에 남아요) */
function resetGroupPoints(expectPeriod) {
  requireTeacher_();
  needMod_('groups', '모둠');
  withLock_(function () {
    forget_(classDb_(), 'classSettings');
    var p = groupPeriod_();
    // 두 번 눌러도 한 번만 넘어가요.
    if (expectPeriod && Number(expectPeriod) !== p) return;
    setKeyValue_(classDb_(), 'classSettings', 'groupPeriod', p + 1, '모둠 점수 몇 번째 판');
  });
  return getGroups();
}

/** 교사: 지금 판의 모둠 점수를 학급 화폐로 바꿔요. 모둠원 모두에게 (점수 × 1점당 금액). 모둠마다 한 판에 한 번만. */
function groupsToMoney() {
  requireTeacher_();
  needMod_('groups', '모둠');
  needMod_('money', '학급 화폐');
  var set = lifeSet_();
  if (!(set.groupRate > 0)) throw new Error('설정 → 기능별 설정에서 "모둠 점수 1점당" 금액을 먼저 정해 주세요.');
  var period = groupPeriod_();
  var groups = groupsActive_();
  var scores = groupScores_(groups, groupPointRows_(), period);
  var rows = [];
  groups.forEach(function (g, i) {
    var pts = scores[i].points;
    if (pts <= 0) return;
    g.members.forEach(function (k) { rows.push({ studentId: k, amount: pts * set.groupRate, reason: g.name + ' 모둠 점수 ' + pts + '점', kind: 'group', ref: 'group:' + period + ':' + g.id + ':' + k }); });
  });
  var n = rows.length ? addMoneyRows_(rows) : 0;
  var out = getGroups();
  out.paidCount = n;
  return out;
}

/** 학생: 우리 모둠과 모둠 점수판 (모둠 이름과 점수만, 친구 이름은 보내지 않아요) */
function myGroups(token) {
  var acc = requireStudent_(token);
  needMod_('groups', '모둠');
  var key = String(acc.studentId);
  var groups = groupsActive_();
  var scores = groupScores_(groups, groupPointRows_(), groupPeriod_());
  var mine = null;
  groups.forEach(function (g, i) { if (g.members.indexOf(key) >= 0) mine = { name: g.name, color: g.color, points: scores[i].points, size: g.members.length }; });
  return { mine: mine, board: scores.map(function (s) { return { name: s.name, color: s.color, points: s.points, mine: !!(mine && mine.name === s.name) }; }) };
}

/* ---------- 교사 홈 카드 ---------- */

function getLifeHome() {
  requireTeacher_();
  var out = {};
  if (enabled_('groups')) {
    var groups = groupsActive_();
    out.groups = groupScores_(groups, groupPointRows_(), groupPeriod_()).map(function (s) { return { id: s.id, name: s.name, color: s.color, points: s.points }; });
  }
  if (enabled_('money')) {
    out.pending = readTable_(classDb_(), 'shopOrders').filter(function (o) { return String(o.status || 'requested') === 'requested'; }).length;
    out.unit = lifeSet_().unit;
    out.salaryDone = ledger_().some(function (r) { return r.ref.indexOf('salary:' + monthStr_() + ':') === 0; });
    out.monthlyPay = lifeSet_().monthlyPay;
  }
  return out;
}

/** 교사: 학급 화폐 설정만 (설정 → 기능별 설정 카드) */
function getMoneySettings() {
  requireTeacher_();
  return lifeSet_();
}

// ==================== links.gs ====================
/**
 * 담임 도우미 - 바로가기 (3.0.0)
 * 자주 쓰는 사이트를 모아요. 보이는 곳: teacher(선생님만) / student(학생만) / all(모두)
 * 학교 공통 DB에 수학 코스웨어·글봄 주소가 있으면 함께 보여요.
 */

function linkRows_() {
  return readTable_(classDb_(), 'links').map(function (l) {
    return { id: l.id, title: String(l.title || ''), url: String(l.url || ''), audience: String(l.audience || 'all'), order: Number(l.order) || 0 };
  }).sort(function (a, b) { return a.order - b.order; });
}

/** role: 'teacher' | 'student' — 화면에 보일 바로가기 */
function linksFor_(role) {
  if (!enabled_('links')) return [];
  var out = [];
  var school = schoolSettings_();
  if (role !== 'parent' && safeUrl_(school.mathUrl)) out.push({ title: '수학 코스웨어', url: safeUrl_(school.mathUrl), school: true });
  if (role !== 'parent' && safeUrl_(school.geulbomUrl)) out.push({ title: '글봄', url: safeUrl_(school.geulbomUrl), school: true });
  linkRows_().forEach(function (l) {
    if (l.audience === 'all' || l.audience === role) out.push({ title: l.title, url: l.url });
  });
  return out;
}

/** 교사: 바로가기 목록 */
function getLinks() {
  requireTeacher_();
  return { links: linkRows_(), school: linksFor_('teacher').filter(function (l) { return l.school; }) };
}

/** 공통 DB 등에서 읽은 주소: 이상하면 빈 칸 */
function safeUrl_(url) { if (!url) return ''; try { return cleanUrl_(url); } catch (e) { return ''; } }

function cleanUrl_(url) {
  url = String(url || '').trim();
  if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(url)) throw new Error('주소를 다시 확인해 주세요. (https:// 로 시작해요)');
  return url;
}

function saveLink(id, title, url, audience) {
  requireTeacher_();
  title = String(title || '').trim();
  if (!title) throw new Error('이름을 써 주세요.');
  url = cleanUrl_(url);
  if (['teacher', 'student', 'all'].indexOf(audience) < 0) audience = 'all';
  if (id) updateRecord_(classDb_(), 'links', id, { title: title, url: url, audience: audience });
  else appendRecord_(classDb_(), 'links', { title: title, url: url, audience: audience, order: linkRows_().length + 1 });
  return getLinks();
}

function deleteLink(id) {
  requireTeacher_();
  deleteRecord_(classDb_(), 'links', id);
  return getLinks();
}

/** 순서 바꾸기: dir = -1(위로) / 1(아래로) */
function moveLink(id, dir) {
  requireTeacher_();
  var list = linkRows_();
  var i = list.map(function (l) { return l.id; }).indexOf(id), j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return getLinks();
  var t = list[i]; list[i] = list[j]; list[j] = t;
  withLock_(function () { list.forEach(function (l, k) { if (l.order !== k + 1) updateRecord_(classDb_(), 'links', l.id, { order: k + 1 }); }); });
  return getLinks();
}

// ==================== notes.gs ====================
/**
 * 담임 도우미 - 알림장 (3.0.0)
 * 선생님이 날짜별로 쓰면 학생 홈과 학부모 화면에 보여요.
 * 학생은 "확인했어요"를 누르고, 학부모는 열어 보면 읽음으로 남아요. (noteReads)
 */

function noteList_() {
  return readTable_(classDb_(), 'notes').map(function (n) {
    return { id: n.id, date: fmtDate_(n.date), body: String(n.body || ''), forParents: isTrue_(n.forParents) };
  }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
}

function noteReadMap_() {
  var m = {};
  readTable_(classDb_(), 'noteReads').forEach(function (r) { (m[r.noteId] = m[r.noteId] || {})[String(r.who)] = true; });
  return m;
}

/** 교사: 최근 알림장과 확인 수 */
function getNotes() {
  requireTeacher_();
  var reads = noteReadMap_();
  var roster = rosterList_();
  var parentsOn = enabled_('parent');
  return {
    today: todayStr_(),
    total: roster.length,
    notes: noteList_().slice(0, 20).map(function (n) {
      var r = reads[n.id] || {};
      n.studentReads = roster.filter(function (s) { return r[s.key]; }).length;
      n.parentReads = parentsOn ? roster.filter(function (s) { return r['p:' + s.key]; }).length : null;
      n.notRead = roster.filter(function (s) { return !r[s.key]; }).map(function (s) { return s.name; });
      return n;
    })
  };
}

/** 교사: 알림장 쓰기 (같은 날짜가 있으면 고쳐요) */
function saveNote(date, body, forParents) {
  requireTeacher_();
  date = String(date || todayStr_());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('날짜를 다시 골라 주세요.');
  body = String(body || '').trim();
  if (!body) throw new Error('알림장 내용을 써 주세요.');
  if (body.length > 2000) throw new Error('알림장이 너무 길어요. 2000자 안으로 줄여 주세요.');
  upsert_(classDb_(), 'notes', function (n) { return fmtDate_(n.date) === date; },
    function (old) { return old ? { body: body, forParents: forParents !== false } : { date: date, body: body, forParents: forParents !== false }; });
  return getNotes();
}

function deleteNote(id) {
  requireTeacher_();
  deleteRecord_(classDb_(), 'notes', id);
  return getNotes();
}

/** 학생·학부모용: 최근 n개 (오늘 이후 날짜 것은 그날부터 보여요) */
function recentNotes_(n, forParents) {
  var today = todayStr_();
  return noteList_().filter(function (x) { return x.date <= today && (!forParents || x.forParents); }).slice(0, n || 5);
}

/** 학생: 내 알림장 (확인 여부 포함) */
function myNotes(token) {
  var acc = requireStudent_(token);
  if (!enabled_('notes')) return [];
  return myNotes_(acc);
}
function myNotes_(acc) {
  var reads = noteReadMap_();
  return recentNotes_(5, false).map(function (x) { return { id: x.id, date: x.date, body: x.body, read: !!(reads[x.id] || {})[acc.studentId] }; });
}

/** 학생: "확인했어요" */
function confirmNote(token, noteId) {
  var acc = requireStudent_(token);
  if (!enabled_('notes')) throw new Error('지금은 알림장을 쓰지 않아요.');
  markNoteRead_(noteId, String(acc.studentId));
  return myNotes_(acc);
}

/** 알림장 읽음 기록 (두 번 눌러도 한 줄만) — 학부모는 who = 'p:' + 학생 ID */
function markNoteRead_(noteId, who) {
  if (!noteList_().some(function (n) { return n.id === noteId; })) throw new Error('알림장을 찾지 못했어요.');
  upsert_(classDb_(), 'noteReads', function (r) { return String(r.noteId) === String(noteId) && String(r.who) === who; },
    function (old) { return old ? null : { noteId: noteId, who: who, readAt: new Date() }; });
}

// ==================== notices.gs ====================
/**
 * 담임 도우미 - 학생 알림판
 */

function noticeList_() {
  return readTable_(classDb_(), 'notices').map(function (n) {
    return { id: n.id, body: String(n.body), startDate: fmtDate_(n.startDate), endDate: fmtDate_(n.endDate), pinned: isTrue_(n.pinned) };
  });
}

function activeNotices_() {
  var today = todayStr_();
  return noticeList_().filter(function (n) { return n.startDate <= today && (!n.endDate || n.endDate >= today); })
    .sort(function (a, b) { return (b.pinned - a.pinned) || (b.startDate < a.startDate ? -1 : 1); });
}

/** 교사: 지금 보이는 공지, 예약된 공지, 최근 끝난 공지 */
function getNotices() {
  requireTeacher_();
  var today = todayStr_();
  var all = noticeList_();
  return {
    active: activeNotices_(),
    upcoming: all.filter(function (n) { return n.startDate > today; }).sort(function (a, b) { return a.startDate < b.startDate ? -1 : 1; }),
    past: all.filter(function (n) { return n.endDate && n.endDate < today; }).sort(function (a, b) { return a.endDate < b.endDate ? 1 : -1; }).slice(0, 10)
  };
}

/** 교사: 공지 올리기. 기간을 비우면 오늘 하루만 보여요. */
function addNotice(body, startDate, endDate, pinned) {
  requireTeacher_();
  body = String(body || '').trim();
  if (!body) throw new Error('공지 내용을 써 주세요.');
  if (body.length > 300) throw new Error('공지는 300자 안으로 써 주세요.');
  var start = startDate || todayStr_();
  var end = endDate || start;
  if (end < start) throw new Error('끝나는 날이 시작하는 날보다 빨라요.');
  appendRecord_(classDb_(), 'notices', { body: body, startDate: start, endDate: end, pinned: !!pinned });
  return getNotices();
}

function deleteNotice(id) {
  requireTeacher_();
  deleteRecord_(classDb_(), 'notices', id);
  return getNotices();
}

// ==================== observations.gs ====================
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

// ==================== parent.gs ====================
/**
 * 담임 도우미 - 학부모 화면 (3.0.0)
 * 학부모는 "아이 아이디 + 학부모 코드(8자리, 아이마다 다름)"로 들어와요.
 * 코드는 학급 DB(parents)에 알아볼 수 없게 바꾼 값만 두고, 카드를 다시 인쇄할 수 있게 비공개 DB(parentCodes)에만 그대로 둬요.
 * 학부모 화면에는 자기 아이 것만 보내요. 다른 아이의 이름이나 기록은 보내지 않아요.
 */

var PARENT_CODE_LEN = 8;
var PARENT_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 0 O 1 I 는 뺐어요 (32글자)
var PARENT_FAIL_MAX = 5;
var PARENT_DEVICE_FAIL_MAX = 15;
var SLOT_METHODS = ['대면', '전화', '화상'];

/* ---------- 코드와 토큰 ---------- */

function newParentCode_() {
  var hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  var out = '';
  for (var i = 0; i < PARENT_CODE_LEN; i++) out += PARENT_CODE_CHARS.charAt(parseInt(hex.substr(i * 2, 2), 16) % 32);
  return out;
}
function normCode_(code) { return String(code || '').toUpperCase().replace(/[\s\-]/g, ''); }
function parentStamp_(p) { return String(p.codeHash || '').slice(0, 10); }
function parentRow_(studentId) {
  var sid = String(studentId || '').trim();
  if (!sid) return null;
  return readTable_(classDb_(), 'parents').filter(function (p) { return String(p.studentId) === sid; })[0] || null;
}

/** 기기마다 틀린 횟수 (학교 계정 이메일이 있으면 그것으로, 없으면 화면이 보낸 기기 번호로) */
function parentDeviceKey_(deviceId) {
  var e = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  var d = String(deviceId || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
  return e ? 'pf:' + e : d ? 'pf:d:' + d : '';
}

/** 토큰으로 학부모를 확인해요. {studentId} 를 돌려줘요. */
function requireParent_(token) {
  var raw = token ? CacheService.getScriptCache().get('ptok:' + token) : null;
  if (!raw) throw new Error('로그인이 끝났어요. 다시 들어와 주세요.');
  if (!enabled_('parent')) throw new Error('지금은 학부모 화면을 쓸 수 없어요.');
  var t = JSON.parse(raw);
  var p = parentRow_(t.sid);
  var acc = findAccount_(t.sid);
  if (!p || String(p.status) !== 'active' || parentStamp_(p) !== t.pw || !acc || acc.status === 'moved') {
    CacheService.getScriptCache().remove('ptok:' + token);
    throw new Error('지금은 들어올 수 없어요. 선생님께 확인해 주세요.');
  }
  ACTOR_ = 'parent';
  return { studentId: String(t.sid) };
}

/* ---------- 학부모 로그인 ---------- */

function parentLogin(studentId, code, deviceId) {
  if (!enabled_('parent')) return { ok: false, msg: '지금은 학부모 화면을 쓸 수 없어요.' };
  var sid = String(studentId || '').trim();
  code = normCode_(code);
  if (!sid || !code) return { ok: false, msg: '아이 아이디와 학부모 코드를 넣어 주세요.' };
  var c = CacheService.getScriptCache(), dk = parentDeviceKey_(deviceId);
  if (dk && Number(c.get(dk) || 0) >= PARENT_DEVICE_FAIL_MAX) return { ok: false, msg: '너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요.' };
  var countDevice = function () { if (dk) c.put(dk, String(Number(c.get(dk) || 0) + 1), 600); };
  var p = parentRow_(sid);
  if (!p || !p.codeHash) { countDevice(); return { ok: false, msg: '아이디나 학부모 코드가 맞지 않아요.' }; }
  var fails = Number(p.failCount) || 0;
  if (fails >= PARENT_FAIL_MAX) return { ok: false, msg: '코드를 ' + PARENT_FAIL_MAX + '번 틀려서 잠겼어요. 담임 선생님께 풀어 달라고 말씀해 주세요.' };
  if (hashPassword_(code, String(p.salt)) !== String(p.codeHash).replace(/^'/, '')) {
    countDevice();
    var left = withLock_(function () {
      var q = parentRow_(sid) || p;
      var f = (Number(q.failCount) || 0) + 1;
      updateRecord_(classDb_(), 'parents', q.id, { failCount: f });
      return PARENT_FAIL_MAX - f;
    });
    return { ok: false, msg: left > 0 ? '아이디나 학부모 코드가 맞지 않아요. (남은 기회 ' + left + '번)' : '5번 틀려서 잠겼어요. 담임 선생님께 말씀해 주세요.' };
  }
  if (String(p.status) !== 'active') return { ok: false, msg: '지금은 쓸 수 없는 코드예요. 담임 선생님께 확인해 주세요.' };
  var acc = findAccount_(sid);
  if (!acc || acc.status === 'moved') return { ok: false, msg: '더 이상 쓰지 않는 아이디예요.' };
  if (fails || fmtDate_(p.lastLoginAt) !== todayStr_()) updateRecord_(classDb_(), 'parents', p.id, { failCount: 0, lastLoginAt: todayStr_() });
  var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  c.put('ptok:' + token, JSON.stringify({ sid: sid, pw: parentStamp_(p) }), TOKEN_HOURS * 3600);
  return { ok: true, token: token };
}

function parentLogout(token) {
  if (token) CacheService.getScriptCache().remove('ptok:' + String(token));
  return true;
}

/** 학부모 화면을 열 때 필요한 정보 */
function parentBoot(token) {
  var par = requireParent_(token);
  var row = rosterRowFor_(par.studentId);
  var acc = findAccount_(par.studentId);
  var boot = commonBoot_();
  boot.role = 'parent';
  boot.child = { name: row ? String(row.name) : '', number: acc ? Number(acc.number) : 0 };
  boot.linkList = linksFor_('parent');
  boot.parentTabs = parentTabs_();
  return boot;
}

/** 학부모 화면에 보일 탭 (켜진 기능만) */
function parentTabs_() {
  var t = { notes: enabled_('notes'), letters: true, tasks: enabled_('submit'), booking: true,
    surveys: enabled_('surveys') && typeof surveysForParent_ === 'function',
    album: enabled_('album') && typeof albumForParent_ === 'function' && typeof parentThumbs_ === 'function',
    weekly: enabled_('weekly') && typeof weeklyForParent_ === 'function' };
  return t;
}

/** 학부모: 주간학습안내 (선생님이 보이기로 한 주만) */
function parentWeekly(token, weekStart) {
  var par = requireParent_(token);
  if (!enabled_('weekly') || typeof weeklyForParent_ !== 'function') return null;
  return weeklyForParent_(par.studentId, weekStart);
}

/* ---------- 학부모: 알림장 ---------- */

/** 알림장 (열어 보면 읽음으로 남아요 → 선생님 홈의 "학부모 n명") */
function parentNotes(token) {
  var par = requireParent_(token);
  if (!enabled_('notes')) return [];
  var list = recentNotes_(7, true);
  var who = 'p:' + par.studentId;
  var need = function (reads) { return list.filter(function (n) { return !(reads[n.id] || {})[who]; }); };
  // 처음 한 번 읽고, 안 읽은 것이 있을 때만 잠금 안에서 다시 확인해서 한꺼번에 더해요 (두 번 열어도 한 줄만)
  if (need(noteReadMap_()).length) withLock_(function () {
    forget_(classDb_(), 'noteReads');
    var miss = need(noteReadMap_());
    if (miss.length) appendRecords_(classDb_(), 'noteReads', miss.map(function (n) { return { noteId: n.id, who: who, readAt: new Date() }; }));
  });
  return list.map(function (n) { return { id: n.id, date: n.date, body: n.body }; });
}

/* ---------- 학부모: 가정통신문 ---------- */

function letterList_() {
  return readTable_(classDb_(), 'letters').map(function (l) {
    return { id: l.id, title: String(l.title || ''), body: String(l.body || ''), link: String(l.link || ''), needsReply: isTrue_(l.needsReply),
      options: String(l.replyOptions || '').split('|').map(function (x) { return x.trim(); }).filter(String), dueDate: fmtDate_(l.dueDate), date: fmtDate_(l.createdAt) };
  }).reverse();
}
function replyMap_() {
  var m = {};
  readTable_(classDb_(), 'letterReplies').forEach(function (r) { m[r.letterId + '|' + r.studentId] = r; });
  return m;
}
function myLetters_(sid) {
  var rep = replyMap_();
  return letterList_().slice(0, 30).map(function (l) {
    var r = rep[l.id + '|' + sid];
    l.read = !!r; l.choice = r ? String(r.choice || '') : ''; l.comment = r ? String(r.comment || '') : '';
    l.closed = !!(l.dueDate && l.dueDate < todayStr_());
    return l;
  });
}

function parentLetters(token) {
  return myLetters_(requireParent_(token).studentId);
}

/** 가정통신문을 열었어요 (읽음) */
function openLetter(token, letterId) {
  var par = requireParent_(token);
  if (!letterList_().some(function (l) { return l.id === letterId; })) throw new Error('가정통신문을 찾지 못했어요.');
  upsert_(classDb_(), 'letterReplies', function (r) { return String(r.letterId) === String(letterId) && String(r.studentId) === par.studentId; },
    function (old) { return old ? null : { letterId: letterId, studentId: par.studentId, choice: '', comment: '', readAt: new Date() }; });
  return myLetters_(par.studentId);
}

/** 회신 보내기 (마감 전에는 다시 고칠 수 있어요) */
function replyLetter(token, letterId, choice, comment) {
  var par = requireParent_(token);
  var l = letterList_().filter(function (x) { return x.id === letterId; })[0];
  if (!l) throw new Error('가정통신문을 찾지 못했어요.');
  if (!l.needsReply) throw new Error('회신을 받지 않는 가정통신문이에요.');
  if (l.dueDate && l.dueDate < todayStr_()) throw new Error('회신 마감이 지났어요. 담임 선생님께 직접 알려 주세요.');
  choice = String(choice || '');
  if (l.options.length && l.options.indexOf(choice) < 0) throw new Error('답을 하나 골라 주세요.');
  comment = String(comment || '').trim().slice(0, 300);
  if (!l.options.length && !comment) throw new Error('남길 말을 써 주세요.');
  upsert_(classDb_(), 'letterReplies', function (r) { return String(r.letterId) === String(letterId) && String(r.studentId) === par.studentId; },
    function (old) { return old ? { choice: choice, comment: comment } : { letterId: letterId, studentId: par.studentId, choice: choice, comment: comment, readAt: new Date() }; });
  return myLetters_(par.studentId);
}

/* ---------- 학부모: 우리 아이 과제·준비물 ---------- */

function parentTasks(token) {
  var par = requireParent_(token);
  if (!enabled_('submit')) return [];
  return myTasks_({ studentId: par.studentId }).map(function (t) { return { id: t.id, title: t.title, type: t.type, dueDate: t.dueDate, status: t.status }; });
}

/* ---------- 상담 예약 ---------- */

function slotList_() {
  return readTable_(classDb_(), 'counselingSlots').map(function (s) {
    return { id: s.id, date: fmtDate_(s.date), time: String(s.time || ''), minutes: Number(s.minutes) || 20, status: String(s.status || 'open'),
      studentId: String(s.studentId || ''), method: String(s.method || '대면'), topic: String(s.topic || ''), noteId: String(s.noteId || '') };
  }).sort(function (a, b) { return (a.date + a.time) < (b.date + b.time) ? -1 : 1; });
}

function mySlots_(sid) {
  var today = todayStr_();
  var all = slotList_();
  var mine = all.filter(function (s) { return s.studentId === sid && (s.status === 'booked' || s.status === 'done'); })
    .map(function (s) { return { id: s.id, date: s.date, time: s.time, minutes: s.minutes, method: s.method, topic: s.topic, status: s.status, canCancel: s.status === 'booked' && s.date > today }; });
  // 다른 집 예약은 이름 없이 "마감"으로만 보여요.
  var open = all.filter(function (s) { return s.date > today && s.status === 'open'; })
    .map(function (s) { return { id: s.id, date: s.date, time: s.time, minutes: s.minutes, method: s.method }; });
  return { mine: mine.reverse(), open: open, hasUpcoming: mine.some(function (s) { return s.status === 'booked' && s.date >= today; }) };
}

function parentSlots(token) {
  return mySlots_(requireParent_(token).studentId);
}

/** 상담 신청 (한 집에 다가오는 예약은 하나만) */
function bookSlot(token, slotId, topic) {
  var par = requireParent_(token);
  topic = String(topic || '').trim().slice(0, 300);
  withLock_(function () {
    forget_(classDb_(), 'counselingSlots');
    var today = todayStr_();
    var all = slotList_();
    var s = all.filter(function (x) { return x.id === slotId; })[0];
    if (!s) throw new Error('상담 시간을 찾지 못했어요.');
    if (s.studentId === par.studentId && s.status === 'booked') return;
    if (s.status !== 'open' || s.date <= today) throw new Error('이미 마감된 시간이에요. 다른 시간을 골라 주세요.');
    if (all.some(function (x) { return x.studentId === par.studentId && x.status === 'booked' && x.date >= today; })) throw new Error('이미 신청한 상담이 있어요. 바꾸려면 먼저 취소해 주세요.');
    updateRecord_(classDb_(), 'counselingSlots', s.id, { status: 'booked', studentId: par.studentId, topic: topic });
  });
  return mySlots_(par.studentId);
}

function cancelSlot(token, slotId) {
  var par = requireParent_(token);
  withLock_(function () {
    forget_(classDb_(), 'counselingSlots');
    var s = slotList_().filter(function (x) { return x.id === slotId && x.studentId === par.studentId && x.status === 'booked'; })[0];
    if (!s) throw new Error('신청한 상담을 찾지 못했어요.');
    if (s.date <= todayStr_()) throw new Error('오늘 상담은 화면에서 취소할 수 없어요. 담임 선생님께 연락해 주세요.');
    updateRecord_(classDb_(), 'counselingSlots', s.id, { status: 'open', studentId: '', topic: '' });
  });
  return mySlots_(par.studentId);
}

/* ---------- 학부모: 설문·앨범 (배움터 기능이 있을 때만) ---------- */

function parentSurveys(token) {
  var par = requireParent_(token);
  if (!enabled_('surveys') || typeof surveysForParent_ !== 'function') return [];
  return surveysForParent_(par.studentId);
}
function parentSubmitSurvey(token, surveyId, answers) {
  var par = requireParent_(token);
  if (!enabled_('surveys') || typeof submitParentSurvey_ !== 'function') throw new Error('지금은 설문을 받을 수 없어요.');
  submitParentSurvey_(par.studentId, surveyId, answers);
  return surveysForParent_(par.studentId);
}
function parentAlbum(token) {
  var par = requireParent_(token);
  if (!enabled_('album') || typeof albumForParent_ !== 'function') return [];
  return albumForParent_(par.studentId);
}
/** 앨범 작은 사진들 → {id: dataUrl} (학부모에게 공개한 사진만) */
function parentThumbs(token, ids) {
  requireParent_(token);
  if (!enabled_('album') || typeof parentThumbs_ !== 'function') return {};
  return parentThumbs_(ids);
}
function parentPhoto(token, id) {
  requireParent_(token);
  if (!enabled_('album') || typeof parentPhoto_ !== 'function') throw new Error('지금은 사진을 볼 수 없어요.');
  return parentPhoto_(id);
}

/* ========== 교사: 학부모 연결 ========== */

function getParentLinks() {
  requireTeacher_();
  var rows = {};
  readTable_(classDb_(), 'parents').forEach(function (p) { rows[String(p.studentId)] = p; });
  var students = rosterList_().map(function (r) {
    var p = r.studentId ? rows[r.studentId] : null;
    return {
      key: r.key, number: r.number, name: r.name, studentId: r.studentId,
      issued: !!(p && p.codeHash), status: p ? String(p.status || 'active') : '', locked: !!p && (Number(p.failCount) || 0) >= PARENT_FAIL_MAX,
      lastLoginAt: p ? fmtDate_(p.lastLoginAt) : '', label: p ? String(p.label || '') : ''
    };
  });
  return {
    students: students,
    counts: { issued: students.filter(function (s) { return s.issued; }).length, used: students.filter(function (s) { return s.lastLoginAt; }).length, noAccount: students.filter(function (s) { return !s.studentId; }).length, total: students.length }
  };
}

function setParentCode_(sid) {
  var code = newParentCode_(), salt = newSalt_();
  upsert_(classDb_(), 'parents', function (p) { return String(p.studentId) === sid; },
    function (old) { return old ? { codeHash: hashPassword_(code, salt), salt: salt, failCount: 0, status: 'active' } : { studentId: sid, label: '', codeHash: hashPassword_(code, salt), salt: salt, status: 'active', lastLoginAt: '', failCount: 0 }; });
  upsert_(privateDb_(), 'parentCodes', function (c) { return String(c.studentId) === sid; },
    function (old) { return old ? { code: code } : { studentId: sid, code: code }; });
}

/** 교사: 아직 코드가 없는 학생 모두에게 코드 만들기 */
function issueParentCodes() {
  requireTeacher_();
  var made = 0;
  withLock_(function () {
    var have = {};
    readTable_(classDb_(), 'parents').forEach(function (p) { if (p.codeHash) have[String(p.studentId)] = true; });
    rosterList_().forEach(function (r) { if (r.studentId && !have[r.studentId]) { setParentCode_(r.studentId); made++; } });
  });
  var out = getParentLinks();
  out.made = made;
  return out;
}

function knownStudent_(sid) {
  sid = String(sid || '');
  if (!sid || !rosterList_().some(function (r) { return r.studentId === sid; })) throw new Error('계정이 있는 학생을 골라 주세요.');
  return sid;
}

/** 교사: 코드 다시 만들기 (카드를 잃어버렸을 때). 예전 코드와 로그인은 끝나요. */
function reissueParentCode(studentId) {
  requireTeacher_();
  var sid = knownStudent_(studentId);
  withLock_(function () { setParentCode_(sid); });
  return getParentLinks();
}

/** 교사: 잠금 풀기, 쉬게 하기·다시 쓰기 */
function setParentState(studentId, action) {
  requireTeacher_();
  var sid = knownStudent_(studentId);
  var p = parentRow_(sid);
  if (!p) throw new Error('아직 학부모 코드가 없어요.');
  if (action === 'unlock') updateRecord_(classDb_(), 'parents', p.id, { failCount: 0 });
  else if (action === 'pause') updateRecord_(classDb_(), 'parents', p.id, { status: 'paused' });
  else if (action === 'resume') updateRecord_(classDb_(), 'parents', p.id, { status: 'active' });
  else throw new Error('알 수 없는 요청이에요.');
  return getParentLinks();
}

/** 교사: 학부모 코드 카드 (studentIds 가 없으면 모두) */
function getParentCards(studentIds) {
  requireTeacher_();
  var want = Array.isArray(studentIds) && studentIds.length ? studentIds.map(String) : null;
  var codes = {};
  readTable_(privateDb_(), 'parentCodes').forEach(function (c) { codes[String(c.studentId)] = String(c.code || ''); });
  var info = classInfo_();
  return {
    appUrl: ScriptApp.getService().getUrl(),
    classLabel: info.grade + '학년 ' + info.classNo + '반',
    teacherName: String(info.teacherName || ''),
    cards: rosterList_().filter(function (r) { return r.studentId && codes[r.studentId] && (!want || want.indexOf(r.studentId) >= 0); })
      .map(function (r) { return { number: r.number, name: r.name, studentId: r.studentId, code: codes[r.studentId] }; })
  };
}

/* ========== 교사: 가정통신문 ========== */

function getLetters() {
  requireTeacher_();
  var rep = replyMap_();
  var connected = {};
  readTable_(classDb_(), 'parents').forEach(function (p) { if (p.codeHash && String(p.status) === 'active') connected[String(p.studentId)] = true; });
  var roster = rosterList_();
  return {
    connected: roster.filter(function (r) { return connected[r.studentId]; }).length, total: roster.length,
    letters: letterList_().map(function (l) {
      var counts = {};
      l.options.forEach(function (o) { counts[o] = 0; });
      l.students = roster.map(function (r) {
        var x = r.studentId ? rep[l.id + '|' + r.studentId] : null;
        var choice = x ? String(x.choice || '') : '', comment = x ? String(x.comment || '') : '';
        if (choice && counts[choice] !== undefined) counts[choice]++;
        return { key: r.key, number: r.number, name: r.name, connected: !!connected[r.studentId], read: !!x, replied: !!(choice || comment), choice: choice, comment: comment };
      });
      l.readCount = l.students.filter(function (s) { return s.read; }).length;
      l.replyCount = l.students.filter(function (s) { return s.replied; }).length;
      l.counts = counts;
      return l;
    })
  };
}

/** 교사: 가정통신문 쓰기·고치기 (id 가 있으면 고쳐요) */
function saveLetter(id, title, body, link, needsReply, options, dueDate) {
  requireTeacher_();
  title = requireText_(title, 100, '제목');
  body = requireText_(body, 3000, '내용');
  link = String(link || '').trim() ? cleanUrl_(link) : '';
  var opts = (Array.isArray(options) ? options : String(options || '').split(/[|,\n]/)).map(function (x) { return String(x).replace(/\|/g, '').trim().slice(0, 30); }).filter(String).slice(0, 6);
  dueDate = isoDate_(dueDate, '회신 마감');
  var rec = { title: title, body: body, link: link, needsReply: !!needsReply, replyOptions: needsReply ? opts.join('|') : '', dueDate: needsReply ? dueDate : '' };
  if (id) updateRecord_(classDb_(), 'letters', id, rec);
  else {
    // 같은 제목·내용을 두 번 눌러도 한 장만
    upsert_(classDb_(), 'letters', function (l) { return String(l.title) === title && String(l.body) === body; }, function (old) { return old ? rec : rec; });
  }
  return getLetters();
}

function deleteLetter(id) {
  requireTeacher_();
  withLock_(function () {
    deleteRecords_(classDb_(), 'letters', function (l) { return String(l.id) === String(id); });
    deleteRecords_(classDb_(), 'letterReplies', function (r) { return String(r.letterId) === String(id); });
  });
  return getLetters();
}

/* ========== 교사: 상담 예약 ========== */

function getBookings() {
  requireTeacher_();
  var names = nameMap_();
  var consent = {};
  readTable_(privateDb_(), 'roster').forEach(function (r) { consent[studentKey_(r)] = isTrue_(r.consentCounseling); });
  var today = todayStr_();
  var slots = slotList_().map(function (s) {
    var r = names[s.studentId];
    s.name = r ? r.name : ''; s.number = r ? r.number : 0; s.counselingConsent = !!consent[s.studentId]; s.past = s.date < today;
    return s;
  });
  return { today: today, methods: SLOT_METHODS, slots: slots };
}

function hhmm_(t) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error('시간을 다시 넣어 주세요. (예: 15:00)');
  return Number(m[1]) * 60 + Number(m[2]);
}
function fmtHm_(n) { return ('0' + Math.floor(n / 60)).slice(-2) + ':' + ('0' + (n % 60)).slice(-2); }

/** 교사: 상담 시간 한꺼번에 만들기 (start 부터 count 개, minutes 분 + 쉬는 gap 분) */
function addSlots(date, start, count, minutes, method, gap) {
  requireTeacher_();
  date = isoDate_(date, '상담 날짜');
  if (!date) throw new Error('상담 날짜를 골라 주세요.');
  if (date < todayStr_()) throw new Error('지난 날짜에는 만들 수 없어요.');
  var t = hhmm_(start);
  var n = Math.max(1, Math.min(20, Math.round(Number(count) || 1)));
  var len = Math.max(5, Math.min(120, Math.round(Number(minutes) || 20)));
  var rest = Math.max(0, Math.min(60, Math.round(Number(gap) || 0)));
  method = SLOT_METHODS.indexOf(String(method)) >= 0 ? String(method) : '대면';
  var made = 0;
  withLock_(function () {
    for (var i = 0; i < n; i++) {
      var tm = t + i * (len + rest);
      if (tm + len > 24 * 60) break;
      var time = fmtHm_(tm);
      upsert_(classDb_(), 'counselingSlots', function (s) { return fmtDate_(s.date) === date && String(s.time) === time; },
        function (old) { if (old) return null; made++; return { date: date, time: time, minutes: len, status: 'open', studentId: '', method: method, topic: '', noteId: '' }; });
    }
  });
  var out = getBookings();
  out.made = made;
  return out;
}

/** 교사: 예약 상태 바꾸기 — closed(막기) / open(다시 열기, 예약 지움) / delete */
function setSlotStatus(id, status) {
  requireTeacher_();
  var s = slotList_().filter(function (x) { return x.id === id; })[0];
  if (!s) throw new Error('상담 시간을 찾지 못했어요.');
  if (status === 'delete') {
    if (s.status === 'booked') throw new Error('예약된 시간은 먼저 "예약 풀기"를 해 주세요.');
    deleteRecord_(classDb_(), 'counselingSlots', id);
  } else if (status === 'closed') updateRecord_(classDb_(), 'counselingSlots', id, { status: 'closed' });
  else if (status === 'open') updateRecord_(classDb_(), 'counselingSlots', id, { status: 'open', studentId: '', topic: '' });
  else throw new Error('알 수 없는 상태예요.');
  return getBookings();
}

/**
 * 교사: 상담을 마쳤어요. summary 가 있으면 비공개 DB 상담 기록(학부모 상담)으로 함께 남겨요.
 * 상담 기록 동의가 없는 학생이면 기록은 남기지 않고 "마침"만 표시해요.
 */
function completeSlot(id, summary, agreements, nextCheckDate) {
  requireTeacher_();
  var s = slotList_().filter(function (x) { return x.id === id; })[0];
  if (!s) throw new Error('상담 시간을 찾지 못했어요.');
  if (!s.studentId) throw new Error('예약이 없는 시간이에요.');
  var patch = { status: 'done' };
  if (String(summary || '').trim() && !s.noteId) {
    var rec = addCounselingNote_(s.studentId, s.date, summary, agreements, nextCheckDate, '', 'parent', s.method);
    patch.noteId = rec.id;
  }
  updateRecord_(classDb_(), 'counselingSlots', id, patch);
  return getBookings();
}

// ==================== photos.gs ====================
/**
 * 담임 도우미 - 사진 보관 (3.0.0)
 *
 * 사진은 브라우저에서 미리 줄여서(긴 변 1600px, 작은 사진 360px) 보내요.
 * 서버는 우리 반 폴더 안 "사진" 폴더에 비공개 파일로 저장해요. (공유 링크를 만들지 않아요)
 * 화면에 보일 때는 서버가 파일을 읽어서 data URL 로 보내요. 그래서 링크가 밖으로 새지 않아요.
 *
 * 쓰는 순서 (다른 기능도 똑같이 쓰면 돼요)
 *   1. 화면: DH.pickPhotos() → DH.uploadPhotos(token, list) → [{fileId, thumbId}]
 *   2. 서버: 기록을 저장할 때 claimPhoto_(who, fileId) 로 "방금 이 사람이 올린 사진"인지 확인
 *   3. 보여 줄 때: getThumbs(token, [id...]) / getPhoto(token, id) — photoAllowed_ 가 볼 수 있는 사진만 돌려줘요
 */

var PHOTO_MAX_BYTES = 4 * 1024 * 1024;   // 줄인 뒤 큰 사진 최대 4MB
var THUMB_MAX_BYTES = 400 * 1024;        // 작은 사진 최대 400KB
var THUMB_BATCH = 12;                    // 한 번에 보내는 작은 사진 수
var STUDENT_UPLOADS_PER_HOUR = 20;       // 학생 한 명이 한 시간에 올릴 수 있는 사진 수
var PHOTO_CLAIM_SEC = 2 * 3600;          // 올린 뒤 2시간 안에 기록에 붙여야 해요

/** 우리 반 폴더 안의 "사진" 폴더 (없으면 만들어요). 폴더 ID 는 스크립트 속성 PHOTO_FOLDER_ID 에 기억해요. */
function photoFolder_() {
  var p = props_();
  var id = p.getProperty('PHOTO_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var parent = null;
  var fid = p.getProperty('FOLDER_ID');
  if (fid) { try { parent = DriveApp.getFolderById(fid); } catch (e) { parent = null; } }
  if (!parent) {
    try { var ps = DriveApp.getFileById(p.getProperty('CLASS_DB_ID')).getParents(); if (ps.hasNext()) parent = ps.next(); } catch (e) {}
  }
  if (!parent) parent = DriveApp.getRootFolder();
  var it = parent.getFoldersByName('사진');
  var folder = it.hasNext() ? it.next() : parent.createFolder('사진');
  p.setProperty('PHOTO_FOLDER_ID', folder.getId());
  return folder;
}

/** data URL → {mime, bytes}. JPEG·PNG 만 받아요. */
function parseImageDataUrl_(dataUrl, maxBytes) {
  var m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('JPG·PNG 사진만 올릴 수 있어요.');
  if (m[2].length * 3 / 4 > maxBytes * 1.02) throw new Error('사진이 너무 커요. (' + Math.round(maxBytes / 1024 / 1024 * 10) / 10 + 'MB 안으로)');
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > maxBytes) throw new Error('사진이 너무 커요.');
  return { mime: m[1], bytes: bytes };
}

/** 사진 한 장(큰 사진 + 작은 사진)을 비공개 파일로 저장해요. */
function savePhotoFiles_(full, thumb, label) {
  var a = parseImageDataUrl_(full, PHOTO_MAX_BYTES);
  var b = parseImageDataUrl_(thumb || full, THUMB_MAX_BYTES);
  var folder = photoFolder_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd') + '-' + Utilities.getUuid().slice(0, 6);
  var name = (label || 'photo') + '-' + stamp;
  var f1 = folder.createFile(Utilities.newBlob(a.bytes, a.mime, name + (a.mime === 'image/png' ? '.png' : '.jpg')));
  var f2 = folder.createFile(Utilities.newBlob(b.bytes, b.mime, name + '-small' + (b.mime === 'image/png' ? '.png' : '.jpg')));
  [f1, f2].forEach(function (f) { try { f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e) {} });
  return { fileId: f1.getId(), thumbId: f2.getId() };
}

/** 누가 올렸는지: 선생님 'teacher', 학생은 학생 ID */
function photoWho_(token) {
  if (token) { var acc = requireStudent_(token); return { who: String(acc.studentId), acc: acc }; }
  requireTeacher_();
  return { who: 'teacher', acc: null };
}

/**
 * 사진 올리기 (선생님: token 없이, 학생: token). 줄인 큰 사진과 작은 사진 data URL 을 받아요.
 * 돌려준 fileId 는 2시간 안에 기록(과제 제출, 보드 글 등)에 붙여야 해요.
 */
function uploadPhoto(token, full, thumb) {
  var w = photoWho_(token);
  if (w.acc) {
    if (!enabled_('assign') && !enabled_('boards')) throw new Error('지금은 사진을 올릴 수 없어요.');
    var c = CacheService.getScriptCache(), k = 'phn:' + w.who;
    var n = Number(c.get(k) || 0);
    if (n >= STUDENT_UPLOADS_PER_HOUR) throw new Error('사진을 너무 많이 올렸어요. 조금 있다가 다시 해 주세요.');
    c.put(k, String(n + 1), 3600);
    var dk = 'phd:' + todayStr_() + ':' + w.who, dn = Number(c.get(dk) || 0);
    if (dn >= 60) throw new Error('오늘은 사진을 더 올릴 수 없어요. 내일 다시 해 주세요.');
    c.put(dk, String(dn + 1), 26 * 3600);
  }
  var ids = savePhotoFiles_(full, thumb, w.who === 'teacher' ? 't' : 's');
  CacheService.getScriptCache().put('ph:' + w.who + ':' + ids.fileId, ids.thumbId, PHOTO_CLAIM_SEC);
  return ids;
}

/** 방금 그 사람이 올린 사진인지 확인하고 {fileId, thumbId} 를 돌려줘요. 다른 사람 사진을 붙이지 못하게 해요. */
function claimPhoto_(who, fileId) {
  fileId = String(fileId || '');
  if (!fileId) return null;
  var c = CacheService.getScriptCache(), k = 'ph:' + who + ':' + fileId;
  var thumb = c.get(k);
  if (!thumb) throw new Error('사진을 다시 올려 주세요. (올린 지 오래됐어요)');
  c.remove(k);
  return { fileId: fileId, thumbId: String(thumb) };
}

/** 사진 파일을 휴지통으로 (기록을 지울 때) */
function trashPhotos_(ids) {
  (ids || []).forEach(function (id) {
    if (!id) return;
    try { DriveApp.getFileById(String(id)).setTrashed(true); } catch (e) {}
  });
}

/**
 * 올렸지만 어디에도 붙이지 않은 사진을 휴지통으로 (올린 지 3시간 넘은 것만). 담임 홈을 열 때 6시간에 한 번.
 * 휴지통은 30일 뒤에 저절로 비워져요.
 */
function sweepPhotos_() {
  var c = CacheService.getScriptCache();
  if (c.get('phsweep')) return 0;
  c.put('phsweep', '1', 6 * 3600);
  var n = 0;
  try {
    var used = photoAllowed_(null);
    var cut = Date.now() - 3 * 3600 * 1000;
    var it = photoFolder_().getFiles();
    var start = Date.now();
    while (it.hasNext() && Date.now() - start < 20000) {
      var f = it.next();
      if (used[f.getId()] || f.getDateCreated().getTime() > cut) continue;
      f.setTrashed(true); n++;
    }
  } catch (e) { Logger.log('사진 정리 실패: ' + e.message); }
  return n;
}

function phSplit_(v) { return String(v || '').split(',').map(function (x) { return x.trim(); }).filter(String); }

/**
 * 이 사람이 볼 수 있는 사진 ID 모음 {id: true}
 * who = 'teacher' 이면 우리 반 기록에 붙은 모든 사진, 학생이면 학생에게 보이는 사진과 자기 제출물만.
 */
function photoAllowed_(acc) {
  // 사진 탭(자료·제출물·보드·앨범)이나 기능 설정이 바뀌면 버전이 바뀌어서 바로 새로 모아요.
  var db = String(props_().getProperty('CLASS_DB_ID') || '');
  var ids = cached_(['ph', 'cfg'], 'pa:' + db.slice(-12) + ':' + (acc ? 's:' + String(acc.studentId) : 'teacher'), 60, function () {
    return Object.keys(photoAllowedFresh_(acc));
  });
  var ok = {};
  ids.forEach(function (x) { ok[x] = true; });
  return ok;
}
function photoAllowedFresh_(acc) {
  var ss = classDb_(), ok = {};
  function put() { for (var i = 0; i < arguments.length; i++) phSplit_(arguments[i]).forEach(function (x) { ok[x] = true; }); }
  var teacher = !acc;
  var sid = acc ? String(acc.studentId) : '';
  function tryRead(tab) { try { return readTable_(ss, tab); } catch (e) { return []; } }
  if (teacher || enabled_('materials')) tryRead('materials').forEach(function (m) { if (teacher || m.visible === '' || isTrue_(m.visible)) put(m.fileId, m.thumbId); });
  if (teacher || enabled_('assign')) tryRead('assignmentSubs').forEach(function (s) { if (teacher || String(s.studentId) === sid) put(s.fileIds, s.thumbIds); });
  if (teacher || enabled_('boards')) tryRead('boardPosts').forEach(function (p) {
    if (teacher || String(p.authorId) === sid || ((p.approved === '' || isTrue_(p.approved)) && !isTrue_(p.hidden))) put(p.fileId, p.thumbId);
  });
  if (teacher || enabled_('album')) tryRead('album').forEach(function (a) {
    var au = String(a.audience || 'teacher');
    if (teacher || au === 'students' || au === 'all') put(a.fileId, a.thumbId);
  });
  return ok;
}

function photoDataUrl_(id) {
  var blob = DriveApp.getFileById(String(id)).getBlob();
  var mime = blob.getContentType() || 'image/jpeg';
  if (!/^image\/(jpeg|png)$/.test(mime)) mime = 'image/jpeg';
  return 'data:' + mime + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

/** 작은 사진 여러 장 (최대 12장씩). 볼 수 없는 사진은 빠져요. → {id: dataUrl} */
function getThumbs(token, ids) {
  var w = photoWho_(token);
  var ok = photoAllowed_(w.acc);
  var out = {};
  (ids || []).map(String).filter(function (x, i, arr) { return x && arr.indexOf(x) === i; }).slice(0, THUMB_BATCH).forEach(function (id) {
    if (!ok[id]) return;
    try { out[id] = photoDataUrl_(id); } catch (e) { out[id] = ''; }
  });
  return out;
}

/** 큰 사진 한 장 (누르면 크게 보기) */
function getPhoto(token, id) {
  var w = photoWho_(token);
  if (!photoAllowed_(w.acc)[String(id)]) throw new Error('볼 수 없는 사진이에요.');
  return photoDataUrl_(id);
}

/** 학부모 화면용 (agent C 가 학부모 확인을 마친 뒤 불러요): 학부모에게 공개한 앨범 사진인지 확인하고 작은 사진들 */
function parentThumbs_(ids) {
  var ok = {};
  readTable_(classDb_(), 'album').forEach(function (a) { var au = String(a.audience); if (au === 'parents' || au === 'all') { ok[String(a.fileId)] = true; ok[String(a.thumbId)] = true; } });
  var out = {};
  (ids || []).map(String).slice(0, THUMB_BATCH).forEach(function (id) { if (ok[id]) { try { out[id] = photoDataUrl_(id); } catch (e) { out[id] = ''; } } });
  return out;
}
function parentPhoto_(id) {
  var ok = readTable_(classDb_(), 'album').some(function (a) { var au = String(a.audience); return (au === 'parents' || au === 'all') && (String(a.fileId) === String(id) || String(a.thumbId) === String(id)); });
  if (!ok) throw new Error('볼 수 없는 사진이에요.');
  return photoDataUrl_(id);
}

/** 교사: 사진 폴더 주소 (설정 카드) */
function getPhotoFolderInfo() {
  requireTeacher_();
  var f = photoFolder_();
  var url = ''; try { url = f.getUrl(); } catch (e) {}
  return { url: url, name: '사진' };
}

// ==================== progress.gs ====================
/**
 * 담임 도우미 - 진도표와 주간학습안내 (3.1)
 *
 * 진도표(progress): 한 줄 = 한 차시. 과목마다 학기별로 순서(seq)대로 적어 두면,
 *   연간시간표(annualSlots_, course.gs)에 그 과목이 들어 있는 칸에 날짜·교시 순서대로 차례로 놓여요.
 *   - 행사 칸(kind = event)은 건너뛰어요. (행사 시간은 진도를 나가지 않아요)
 *   - "날짜·진도 고정"(fixedDate, fixedPeriod) 한 줄은 그 칸에 먼저 놓고, 나머지가 남은 칸을 채워요.
 *   - 재구성으로 뺀 줄(skip)은 놓지 않아요.
 *   - 창체는 영역(자율·자치활동, 동아리활동, 진로활동)을 과목 칸에 적고, 시간표의 "창체" 칸에 함께 놓여요.
 * 주간학습안내(weeklyNotes): 주마다 한 줄. 시간표·진도는 위의 배치로 저절로 채우고, 아침활동·알림·준비물·숙제만 적어요.
 *   "학생·학부모에게 보이기"를 켠 주만 학생·학부모에게 보여요.
 *
 * 교과서 진도 내용은 출판사 자료라서 미리 넣지 않아요. 선생님이 붙여넣어요.
 */

var PG_CHANG = '창체';
var PG_AREAS = ['자율·자치활동', '동아리활동', '진로활동'];
var PG_DEFAULT_SUBJECTS = ['국어', '사회', '도덕', '수학', '과학', '체육', '음악', '미술', '영어', '창체'];
var PG_LIM = { unit: 100, content: 200, pages: 30, standards: 300, keyword: 100, note: 200, reason: 200, groupTheme: 40 };
var PG_MAX_PER_TERM = 400;   // 과목·학기마다 최대 차시 수
var PG_MAX_TOTAL = 5000;     // 진도표 전체 최대 줄 수
var PG_EDIT_FIELDS = ['unit', 'content', 'pages', 'standards', 'keyword', 'note', 'reason', 'groupTheme'];
var WK_TEXT_LIM = { notice: 1000, materials: 500, homework: 500, schoolNotice: 1000, morning: 100, cell: 100 };
var WK_DAYS = ['', '월', '화', '수', '목', '금', '토'];
var WK_OFF = { vacation: '방학', holiday: '공휴일', schoolHoliday: '재량휴업일', weekend: '쉬는 날', noClass: '수업 없는 날' };

// 주제어 기본 목록 (학교 기준에 맞게 설정 → 기능별 설정에서 고쳐요)
// 범교과: 2022 개정 교육과정 범교과 학습 주제 10개 + 디지털 소양(기초 소양)
// 안전: 학교안전교육 7대 영역, 목표 시간은 초등 연간 기준(51시간)을 기본값으로 넣었어요.
var PG_DEFAULT_KEYWORDS = [
  { name: '안전·건강 교육', group: '범교과', target: 0, words: '안전,건강,위생,질병,영양' },
  { name: '인성 교육', group: '범교과', target: 0, words: '배려,존중,예절,협동,책임,정직,효,나눔' },
  { name: '진로 교육', group: '범교과', target: 0, words: '진로,직업,꿈,미래,일하는' },
  { name: '민주 시민 교육', group: '범교과', target: 0, words: '민주,선거,투표,회의,시민,규칙,자치' },
  { name: '인권 교육', group: '범교과', target: 0, words: '인권,권리,차별,평등' },
  { name: '다문화 교육', group: '범교과', target: 0, words: '다문화,다양한 문화,다른 나라,세계' },
  { name: '통일 교육', group: '범교과', target: 0, words: '통일,북한,분단,이산' },
  { name: '독도 교육', group: '범교과', target: 0, words: '독도,영토' },
  { name: '경제·금융 교육', group: '범교과', target: 0, words: '경제,돈,용돈,시장,소비,저축,금융,생산' },
  { name: '환경·지속가능발전 교육', group: '범교과', target: 0, words: '환경,기후,재활용,쓰레기,생태,지구,에너지' },
  { name: '디지털 소양', group: '범교과', target: 0, words: '디지털,인터넷,컴퓨터,스마트폰,코딩,정보,누리집,인공지능' },
  { name: '생활안전', group: '안전', target: 12, words: '생활 안전,놀이터,화재,실험,시설' },
  { name: '교통안전', group: '안전', target: 11, words: '교통,횡단보도,자전거,보행' },
  { name: '폭력예방·신변보호', group: '안전', target: 8, words: '폭력,학교폭력,유괴,성폭력,신변' },
  { name: '약물·사이버 중독 예방', group: '안전', target: 10, words: '약물,중독,흡연,음주,게임' },
  { name: '재난안전', group: '안전', target: 6, words: '재난,지진,태풍,홍수,대피' },
  { name: '직업안전', group: '안전', target: 2, words: '직업 안전,작업' },
  { name: '응급처치', group: '안전', target: 2, words: '응급,심폐소생,상처' }
];

/* ================= 공통 도우미 ================= */

function pgNeed_(id, name) {
  PG_MEMO_ = {}; // 한 번 부를 때마다 새로 계산해요 (시간표가 바뀌었을 수 있어요)
  if (!enabled_(id)) throw new Error(name + ' 기능이 꺼져 있어요. 설정 → 기능 켜고 끄기에서 켜 주세요.');
}
/** 쓰기 함수: 기능 확인 + 학생·학부모 주간학습안내 캐시를 버리라고 적어 둬요(잠금이 끝날 때 버전이 바뀌어요). */
function pgW_(id, name) { pgNeed_(id, name); pgTouch_(); }
function pgTouch_() { if (typeof TOUCHED_ !== 'undefined') TOUCHED_.pgw = true; }
function pgClip_(v, n) { return String(v === undefined || v === null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, n); }
function pgLong_(v, n) { return String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').replace(/\t/g, ' ').trim().slice(0, n); }
function pgIso_(v) { var s = fmtDate_(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }
function pgTerm_(t) {
  t = Number(t);
  if (t === 1 || t === 2) return t;
  var m = Number(todayStr_().slice(5, 7));
  return m >= 3 && m <= 8 ? 1 : 2;
}
function pgIsArea_(s) { return PG_AREAS.indexOf(String(s)) >= 0; }
/** 같은 칸에 놓이는 묶음: 창체 영역은 모두 '창체' 한 묶음 */
function pgStream_(subject) { subject = String(subject || ''); return pgIsArea_(subject) || subject.indexOf(PG_CHANG + '/') === 0 ? PG_CHANG : subject; }
function pgSubject_(s) {
  s = pgClip_(s, 30);
  if (!s) throw new Error('과목을 골라 주세요.');
  return s;
}

// 한 번 실행하는 동안 시간표·진도 배치를 한 번만 계산해요. 쓰고 나면 pgReset_ 로 버려요.
var PG_MEMO_ = {};
function pgReset_() { PG_MEMO_ = {}; forget_(classDb_(), 'progress'); }

function pgRow_(r) {
  return {
    id: String(r.id), subject: String(r.subject || ''), term: Number(r.term) || 1, seq: Number(r.seq) || 0,
    unit: String(r.unit || ''), content: String(r.content || ''), pages: String(r.pages || ''), standards: String(r.standards || ''),
    keyword: String(r.keyword || ''), fixedDate: pgIso_(r.fixedDate), fixedPeriod: Number(r.fixedPeriod) || '', note: String(r.note || ''),
    reason: String(r.reason || ''), groupTheme: String(r.groupTheme || ''), skip: isTrue_(r.skip)
  };
}
function pgRows_() {
  if (!PG_MEMO_.rows) PG_MEMO_.rows = readTable_(classDb_(), 'progress').map(pgRow_);
  return PG_MEMO_.rows;
}
function pgSort_(a, b) { return a.term - b.term || a.seq - b.seq || (a.id < b.id ? -1 : 1); }

/** 연간시간표 칸 (course.gs 가 없으면 빈 목록) */
function pgSlots_() {
  if (PG_MEMO_.slots) return PG_MEMO_.slots;
  var list = [];
  if (typeof annualSlots_ === 'function') {
    try { list = annualSlots_() || []; } catch (e) { list = []; }
  }
  PG_MEMO_.slots = list.map(function (s) {
    return { id: String(s.id || ''), date: pgIso_(s.date), period: Number(s.period) || 0, subject: String(s.subject || ''), kind: String(s.kind || 'base'),
      eventId: String(s.eventId || ''), memo: String(s.memo || ''), autonomyId: String(s.autonomyId || '') };
  }).filter(function (s) { return s.date && s.period > 0 && s.subject; })
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.period - b.period; });
  return PG_MEMO_.slots;
}

/** 날짜 → {term, kind, name}. course.gs 의 schoolDays_ 가 없으면 3~8월 1학기로 셈해요. */
function pgDays_() {
  if (PG_MEMO_.days) return PG_MEMO_.days;
  var m = {}, ev = {};
  if (typeof schoolDays_ === 'function') {
    try {
      (schoolDays_() || []).forEach(function (d) {
        var k = pgIso_(d.date);
        if (!k) return;
        var evs = [];
        (d.events || []).forEach(function (e) {
          if (!e) return;
          if (e.id) ev[String(e.id)] = String(e.title || '');
          if (e.title) evs.push({ title: String(e.title), kind: String(e.kind || '') });
        });
        m[k] = { term: Number(d.term) || 0, kind: String(d.kind || ''), name: String(d.name || ''), events: evs, periods: Number(d.periods) || 0, short: !!d.short, long: !!d.long };
      });
    } catch (e) {}
  }
  PG_MEMO_.days = m;
  PG_MEMO_.events = ev;
  return m;
}
function pgTermOf_(iso) {
  var d = pgDays_()[iso];
  if (d && (d.term === 1 || d.term === 2)) return d.term;
  var mo = Number(iso.slice(5, 7));
  return mo >= 3 && mo <= 8 ? 1 : 2;
}
function pgKey_(date, period) { return date + '|' + Number(period); }

/**
 * 진도 배치 계산
 * byId[줄 id] = {date, period, conflict}, bySlot['날짜|교시'] = 줄 id, sum['묶음|학기'] = {slots, events, rows, mapped, leftover, empty, firstEmpty, fixed}
 */
function pgMap_() {
  if (PG_MEMO_.map) return PG_MEMO_.map;
  var slots = pgSlots_(), rows = pgRows_();
  var bySlotAll = {};
  slots.forEach(function (s) { bySlotAll[pgKey_(s.date, s.period)] = s; });
  var pools = {}, groups = {}, sum = {};
  function key(stream, term) { return stream + '|' + term; }
  function ensure(k) { if (!sum[k]) sum[k] = { slots: 0, events: 0, rows: 0, skipped: 0, mapped: 0, leftover: 0, empty: 0, fixed: 0, firstEmpty: '' }; return sum[k]; }
  slots.forEach(function (s) {
    var k = key(pgStream_(s.subject), pgTermOf_(s.date));
    var st = ensure(k);
    if (s.kind === 'event') { st.events++; return; }
    (pools[k] = pools[k] || []).push(s);
    st.slots++;
  });
  rows.forEach(function (r) {
    var k = key(pgStream_(r.subject), r.term);
    var st = ensure(k);
    if (r.skip) { st.skipped++; return; }
    (groups[k] = groups[k] || []).push(r);
    st.rows++;
  });
  var byId = {}, bySlot = {};
  Object.keys(groups).forEach(function (k) {
    var list = groups[k].sort(pgSort_), pool = pools[k] || [], st = sum[k];
    var taken = {};
    // 1) 날짜·진도 고정 줄을 먼저 그 칸에 놓아요.
    list.forEach(function (r) {
      if (!r.fixedDate || !r.fixedPeriod) return;
      st.fixed++;
      var sk = pgKey_(r.fixedDate, r.fixedPeriod), slot = bySlotAll[sk];
      var conflict = '';
      if (!slot) conflict = '그 날짜·교시에 수업이 없어요';
      else if (pgStream_(slot.subject) !== pgStream_(r.subject)) conflict = '그 시간은 ' + slot.subject + ' 시간이에요';
      else if (slot.kind === 'event') conflict = '그 시간은 행사 시간이에요';
      else if (taken[sk]) conflict = '같은 칸에 고정한 차시가 또 있어요';
      byId[r.id] = { date: r.fixedDate, period: Number(r.fixedPeriod), fixed: true, conflict: conflict };
      if (!conflict) { taken[sk] = r.id; bySlot[sk] = r.id; }
      st.mapped++;
    });
    // 2) 나머지 줄을 남은 칸에 차례로
    var i = 0;
    list.forEach(function (r) {
      if (byId[r.id]) return;
      while (i < pool.length && taken[pgKey_(pool[i].date, pool[i].period)]) i++;
      if (i >= pool.length) { st.leftover++; return; }
      var s = pool[i++], sk = pgKey_(s.date, s.period);
      taken[sk] = r.id; bySlot[sk] = r.id;
      byId[r.id] = { date: s.date, period: s.period, fixed: false, conflict: '' };
      st.mapped++;
    });
    for (; i < pool.length; i++) {
      if (taken[pgKey_(pool[i].date, pool[i].period)]) continue;
      st.empty++;
      if (!st.firstEmpty) st.firstEmpty = pool[i].date;
    }
  });
  // 진도가 하나도 없는 과목의 칸은 모두 비어 있어요.
  Object.keys(pools).forEach(function (k) {
    if (groups[k]) return;
    sum[k].empty = pools[k].length;
    sum[k].firstEmpty = pools[k].length ? pools[k][0].date : '';
  });
  PG_MEMO_.map = { byId: byId, bySlot: bySlot, sum: sum, slotAt: bySlotAll };
  return PG_MEMO_.map;
}

function pgSum_(stream, term) {
  var s = pgMap_().sum[stream + '|' + term];
  return s || { slots: 0, events: 0, rows: 0, skipped: 0, mapped: 0, leftover: 0, empty: 0, fixed: 0, firstEmpty: '' };
}

/** 줄 + 배치된 날짜·교시 */
function pgOut_(r) {
  var m = pgMap_().byId[r.id] || null;
  var o = {};
  Object.keys(r).forEach(function (k) { o[k] = r[k]; });
  o.date = m ? m.date : ''; o.period = m ? m.period : ''; o.conflict = m ? m.conflict : '';
  return o;
}

/* ================= 다른 파일에 주는 함수 (이름·모양 고정) ================= */

/**
 * 날짜·교시별 진도 [{date, period, subject, unit, content, pages, progressId, kind, memo, area}]
 * 연간시간표의 모든 칸이 나와요. 진도가 없으면 unit·content 가 비어 있어요. 행사 칸은 행사 이름을 content 에 넣어요.
 * memo 는 선생님이 칸에 적은 메모라서 content 에 섞지 않아요. (학생·학부모 화면에는 보내지 않아요)
 */
function progressFor_(from, to) {
  PG_MEMO_ = {};
  from = pgIso_(from) || '0000-00-00'; to = pgIso_(to) || '9999-12-31';
  var map = pgMap_(), rows = {};
  pgRows_().forEach(function (r) { rows[r.id] = r; });
  pgDays_();
  var evName = PG_MEMO_.events || {};
  return pgSlots_().filter(function (s) { return s.date >= from && s.date <= to; }).map(function (s) {
    var rid = s.kind === 'event' ? '' : (map.bySlot[pgKey_(s.date, s.period)] || '');
    var r = rid ? rows[rid] : null;
    return {
      date: s.date, period: s.period, subject: s.subject, kind: s.kind, memo: s.memo,
      unit: r ? r.unit : '', content: r ? r.content : (s.kind === 'event' ? (evName[s.eventId] || '행사') : ''), pages: r ? r.pages : '',
      progressId: r ? r.id : '', area: r && pgIsArea_(r.subject) ? r.subject : ''
    };
  });
}

/* ================= 과목 목록 ================= */

function pgSubjectList_() {
  var base = [];
  if (typeof courseSubjects_ === 'function') { try { base = (courseSubjects_() || []).slice(); } catch (e) { base = []; } }
  if (!base.length) base = PG_DEFAULT_SUBJECTS.slice();
  base = base.map(String).filter(function (s) { return !pgIsArea_(s); });
  if (base.indexOf(PG_CHANG) < 0) base.push(PG_CHANG);
  var extra = [], kinds = {};
  function more(s, kind) {
    s = pgStream_(s);
    if (!s) return;
    if (base.indexOf(s) < 0 && extra.indexOf(s) < 0) extra.push(s);
    if (kind) kinds[s] = kind;
  }
  // 학교자율시간 과목 (autonomy.gs, course.gs)
  if (typeof autonomyHoursRows_ === 'function') { try { (autonomyHoursRows_() || []).forEach(function (a) { more(a.subject, 'autonomy'); }); } catch (e) {} }
  if (typeof courseHoursTable_ === 'function') { try { (courseHoursTable_() || []).forEach(function (a) { more(a.subject); }); } catch (e) {} }
  pgSlots_().forEach(function (s) { more(s.subject, s.kind === 'autonomy' ? 'autonomy' : ''); });
  pgRows_().forEach(function (r) { more(r.subject); });
  var counts = {};
  pgRows_().forEach(function (r) { var k = pgStream_(r.subject) + '|' + r.term; counts[k] = (counts[k] || 0) + 1; });
  return base.concat(extra).map(function (s) {
    var a = pgSum_(s, 1), b = pgSum_(s, 2);
    return { name: s, autonomy: kinds[s] === 'autonomy', rows1: counts[s + '|1'] || 0, rows2: counts[s + '|2'] || 0,
      gap1: a.empty - a.leftover, gap2: b.empty - b.leftover, slots1: a.slots, slots2: b.slots };
  });
}

/** 기준 시수 (course.gs 가 있으면) */
function pgHours_(subject) {
  if (typeof courseHoursTable_ !== 'function') return null;
  try {
    var t = (courseHoursTable_() || []).filter(function (x) { return String(x.subject) === subject; })[0];
    return t ? { base: Number(t.base) || 0, planned: Number(t.planned) || 0, term1: Number(t.term1) || 0, term2: Number(t.term2) || 0 } : null;
  } catch (e) { return null; }
}

/* ================= 진도표 화면 (교사) ================= */

function pgView_(subject, term, msg) {
  var stream = pgStream_(subject);
  var rows = pgRows_().filter(function (r) { return pgStream_(r.subject) === stream && r.term === term; }).sort(pgSort_).map(pgOut_);
  return {
    subject: stream, term: term, rows: rows, summary: pgSum_(stream, term), hours: pgHours_(stream),
    subjects: pgSubjectList_(), hasCourse: typeof annualSlots_ === 'function', hasSlots: pgSlots_().length > 0,
    areas: PG_AREAS, keywords: pgKeywordList_().map(function (k) { return k.name; }), themes: pgThemeList_(), message: msg || ''
  };
}

/** 교사: 과목·학기 진도표 */
function getProgress(subject, term) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  subject = pgClip_(subject, 30) || '국어';
  return pgView_(subject, pgTerm_(term));
}

/** 붙여넣은 줄 하나를 시트에 쓸 모양으로 */
function pgClean_(o, stream) {
  o = o || {};
  var out = {};
  PG_EDIT_FIELDS.forEach(function (f) { out[f] = pgClip_(o[f], PG_LIM[f]); });
  var subject = stream;
  if (stream === PG_CHANG) {
    var a = pgClip_(o.area || o.subject, 30).replace(/\s+/g, '');
    var hit = PG_AREAS.filter(function (x) { return x.replace(/[·\s]/g, '') === a.replace(/[·\s]/g, '') || (a && x.indexOf(a.slice(0, 2)) === 0); })[0];
    subject = hit || PG_CHANG;
  }
  out.subject = subject;
  return out;
}

function pgStreamRows_(stream, term) {
  return pgRows_().filter(function (r) { return pgStream_(r.subject) === stream && r.term === term; }).sort(pgSort_);
}

/**
 * 여러 줄의 일부 열을 한 번에 고쳐요. 시트를 한 번 읽고, 고친 줄이 있는 구간을 한 번에 써요.
 * patches = {id: {열: 값}}
 */
function pgPatchRows_(patches) {
  var ids = Object.keys(patches);
  if (!ids.length) return 0;
  var ss = classDb_();
  touched_('progress');
  pgTouch_();
  var n = withLock_(function () {
    var sh = sheet_(ss, 'progress');
    var values = sh.getDataRange().getValues();
    var header = values[0];
    var cols = {};
    ids.forEach(function (id) { Object.keys(patches[id]).forEach(function (k) { cols[k] = true; }); });
    needCols_('progress', header, Object.keys(cols));
    var lo = -1, hi = -1, count = 0;
    for (var i = 1; i < values.length; i++) {
      var p = patches[String(values[i][0])];
      if (!p) continue;
      Object.keys(p).forEach(function (k) { var j = header.indexOf(k); if (j >= 0) values[i][j] = p[k]; });
      if (lo < 0) lo = i;
      hi = i; count++;
    }
    // 다시 쓰는 구간의 모든 칸을 cell_ 로 거쳐요. (고치지 않은 줄의 "=..." 글도 수식이 되지 않게)
    if (lo > 0) sh.getRange(lo + 1, 1, hi - lo + 1, header.length).setValues(values.slice(lo, hi + 1).map(function (r) { return r.slice(0, header.length).map(cell_); }));
    return count;
  });
  pgReset_();
  return n;
}

/** 순서를 1, 2, 3 … 으로 다시 매겨요. order = 줄 id 목록(새 순서) */
function pgRenumber_(order, extra) {
  var cur = {};
  pgRows_().forEach(function (r) { cur[r.id] = r; });
  var patches = extra || {};
  order.forEach(function (id, i) {
    var r = cur[id];
    if (!r) return;
    if (r.seq !== i + 1) { patches[id] = patches[id] || {}; patches[id].seq = i + 1; }
  });
  return pgPatchRows_(patches);
}

/**
 * 교사: 붙여넣은 진도 넣기
 * rows = [{unit, content, pages, standards, keyword, note, area}], mode = 'append'(끝에 더하기) | 'replace'(이 과목·학기 진도를 바꾸기)
 */
function importProgress(subject, term, rows, mode) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  if (!Array.isArray(rows) || !rows.length) throw new Error('넣을 진도가 없어요. 표를 복사해서 붙여넣어 주세요.');
  if (rows.length > PG_MAX_PER_TERM) throw new Error('한 번에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요.');
  var clean = rows.map(function (o) { return pgClean_(o, stream); }).filter(function (o) { return o.content || o.unit; });
  if (!clean.length) throw new Error('학습 내용이 비어 있어요. 열 고르기를 확인해 주세요.');
  var added = 0;
  withLock_(function () {
    pgReset_();
    var existing = pgStreamRows_(stream, term);
    var replace = mode === 'replace';
    var keep = replace ? 0 : existing.length;
    if (keep + clean.length > PG_MAX_PER_TERM) throw new Error('한 과목·학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요. (지금 ' + keep + '차시)');
    if (pgRows_().length - (replace ? existing.length : 0) + clean.length > PG_MAX_TOTAL) throw new Error('진도표가 너무 많아요. 안 쓰는 과목 진도를 지운 뒤 넣어 주세요.');
    if (replace && existing.length) {
      var gone = {};
      existing.forEach(function (r) { gone[r.id] = true; });
      deleteRecords_(classDb_(), 'progress', function (o) { return gone[String(o.id)]; });
    }
    var start = keep;
    var objs = clean.map(function (o, i) {
      o.term = term; o.seq = start + i + 1; o.fixedDate = ''; o.fixedPeriod = ''; o.skip = false;
      return o;
    });
    appendRecords_(classDb_(), 'progress', objs);
    added = objs.length;
    pgReset_();
  });
  return pgView_(stream, term, added + '차시를 넣었어요.');
}

/**
 * 교사: 다른 반 진도 가져오기 (같은 학년 선생님과 진도표 파일을 나눌 때)
 * rows = [{subject, term, seq, area, unit, content, pages, standards, keyword, note, reason, groupTheme, skip}]
 * mode = 'replace'(파일에 있는 과목·학기는 내 진도를 바꾸기) | 'append'(끝에 더하기). 날짜·진도 고정은 반마다 달라서 가져오지 않아요.
 */
function importProgressAll(rows, mode) {
  requireTeacher_();
  pgW_('progress', '진도표');
  if (!Array.isArray(rows) || !rows.length) throw new Error('가져올 진도가 없어요. 진도표 파일을 다시 골라 주세요.');
  if (rows.length > PG_MAX_TOTAL) throw new Error('한 번에 ' + PG_MAX_TOTAL + '차시까지 가져올 수 있어요.');
  var groups = {}, order = [];
  rows.forEach(function (o, i) {
    o = o || {};
    var subj = pgClip_(o.subject, 30);
    if (!subj) return;
    var area = pgClip_(o.area, 30);
    if (pgIsArea_(subj)) { area = area || subj; subj = PG_CHANG; }
    var stream = pgStream_(subj), term = Number(o.term) === 2 ? 2 : Number(o.term) === 1 ? 1 : 0;
    if (!term) return;
    var c = pgClean_({ unit: o.unit, content: o.content, pages: o.pages, standards: o.standards, keyword: o.keyword, note: o.note, reason: o.reason, groupTheme: o.groupTheme, area: area }, stream);
    if (!c.content && !c.unit) return;
    c.skip = o.skip === true || /^(o|y|yes|true|예|뺌|1)$/i.test(String(o.skip || '').trim());
    c._seq = Number(o.seq) || 0; c._i = i;
    var k = stream + '|' + term;
    if (!groups[k]) { groups[k] = { stream: stream, term: term, list: [] }; order.push(k); }
    groups[k].list.push(c);
  });
  if (!order.length) throw new Error('과목·학기·학습 내용이 있는 줄이 없어요. "진도표 파일로 내보내기"로 만든 파일인지 확인해 주세요.');
  var replace = mode === 'replace', added = 0, summary = [];
  withLock_(function () {
    pgReset_();
    var all = pgRows_(), gone = {}, objs = [], total = all.length;
    order.forEach(function (k) {
      var g = groups[k];
      if (g.list.length > PG_MAX_PER_TERM) throw new Error(g.stream + ' ' + g.term + '학기가 ' + PG_MAX_PER_TERM + '차시를 넘어요.');
      var mine = pgStreamRows_(g.stream, g.term);
      var keep = replace ? 0 : mine.length;
      if (keep + g.list.length > PG_MAX_PER_TERM) throw new Error(g.stream + ' ' + g.term + '학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요. (지금 ' + keep + '차시)');
      if (replace) { mine.forEach(function (r) { gone[r.id] = true; }); total -= mine.length; }
      g.list.sort(function (a, b) { return (a._seq || 1e9) - (b._seq || 1e9) || a._i - b._i; });
      g.list.forEach(function (c, i) {
        delete c._seq; delete c._i;
        c.term = g.term; c.seq = keep + i + 1; c.fixedDate = ''; c.fixedPeriod = '';
        objs.push(c);
      });
      total += g.list.length;
      summary.push(g.stream + ' ' + g.term + '학기 ' + g.list.length);
    });
    if (total > PG_MAX_TOTAL) throw new Error('진도표가 너무 많아요. 안 쓰는 과목 진도를 지운 뒤 가져와 주세요.');
    if (Object.keys(gone).length) deleteRecords_(classDb_(), 'progress', function (o) { return gone[String(o.id)]; });
    appendRecords_(classDb_(), 'progress', objs);
    added = objs.length;
    pgReset_();
  });
  return { ok: true, added: added, message: added + '차시를 가져왔어요. (' + summary.join(', ') + ')' };
}

/** 교사: 빈 차시 n개 만들기 (단원 이름만 넣어 두고 나중에 채워요) */
function addBlankProgress(subject, term, count, unit) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  count = Math.floor(Number(count));
  if (!(count >= 1 && count <= 200)) throw new Error('1~200 사이로 적어 주세요.');
  unit = pgClip_(unit, PG_LIM.unit);
  var subj = pgIsArea_(subject) ? String(subject) : stream;
  withLock_(function () {
    pgReset_();
    var n = pgStreamRows_(stream, term).length;
    if (n + count > PG_MAX_PER_TERM) throw new Error('한 과목·학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요.');
    var objs = [];
    for (var i = 0; i < count; i++) objs.push({ subject: subj, term: term, seq: n + i + 1, unit: unit, content: '', pages: '', standards: '', keyword: '', note: '', reason: '', groupTheme: '', fixedDate: '', fixedPeriod: '', skip: false });
    appendRecords_(classDb_(), 'progress', objs);
    pgReset_();
  });
  return pgView_(stream, term, '빈 차시 ' + count + '개를 만들었어요.');
}

function pgFind_(id) {
  var r = pgRows_().filter(function (x) { return x.id === String(id); })[0];
  if (!r) throw new Error('진도를 찾지 못했어요. 화면을 새로 고쳐 주세요.');
  return r;
}

/** 진도 한 줄 고치기 (안쪽 함수: 주간학습안내에서도 써요) */
function pgSaveRow_(id, patch) {
  patch = patch || {};
  var r = pgFind_(id);
  var p = {};
  PG_EDIT_FIELDS.forEach(function (f) { if (f in patch) p[f] = pgClip_(patch[f], PG_LIM[f]); });
  if ('subject' in patch) {
    var s = pgClip_(patch.subject, 30);
    if (pgStream_(s) !== pgStream_(r.subject)) throw new Error('다른 과목으로는 옮길 수 없어요. 그 과목 진도표에서 새로 넣어 주세요.');
    p.subject = s;
  }
  if ('skip' in patch) p.skip = !!patch.skip;
  if (!Object.keys(p).length) return pgOut_(r);
  var one = {}; one[r.id] = p;
  pgPatchRows_(one);
  return pgOut_(pgFind_(id));
}

/** 교사: 진도 한 줄 고치기 (칸에서 바로) */
function saveProgressRow(id, patch) {
  requireTeacher_();
  pgW_('progress', '진도표');
  return pgSaveRow_(id, patch);
}

/** 교사: 고른 줄들을 한 칸 위(-1)·아래(+1)로 */
function moveProgressRows(ids, dir, subject, term) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  ids = [].concat(ids || []).map(String);
  dir = Number(dir) < 0 ? -1 : 1;
  withLock_(function () {
    pgReset_();
    var list = pgStreamRows_(stream, term).map(function (r) { return r.id; });
    var sel = {};
    ids.forEach(function (id) { sel[id] = true; });
    if (dir < 0) {
      for (var i = 1; i < list.length; i++) if (sel[list[i]] && !sel[list[i - 1]]) { var t = list[i - 1]; list[i - 1] = list[i]; list[i] = t; }
    } else {
      for (var j = list.length - 2; j >= 0; j--) if (sel[list[j]] && !sel[list[j + 1]]) { var u = list[j + 1]; list[j + 1] = list[j]; list[j] = u; }
    }
    pgRenumber_(list);
  });
  return pgView_(stream, term);
}

/** 교사: afterId 다음에 빈 줄 하나 넣기 (afterId 가 없으면 맨 앞) */
function insertProgressRow(afterId, subject, term) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  withLock_(function () {
    pgReset_();
    var list = pgStreamRows_(stream, term);
    if (list.length >= PG_MAX_PER_TERM) throw new Error('한 과목·학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요.');
    var at = 0, after = null;
    list.forEach(function (r, i) { if (r.id === String(afterId)) { at = i + 1; after = r; } });
    var subj = after ? after.subject : (pgIsArea_(subject) ? String(subject) : stream);
    var obj = { subject: subj, term: term, seq: at + 0.5, unit: after ? after.unit : '', content: '', pages: '', standards: '', keyword: '', note: '', reason: '', groupTheme: '', fixedDate: '', fixedPeriod: '', skip: false };
    appendRecords_(classDb_(), 'progress', [obj]);
    pgReset_();
    var order = list.map(function (r) { return r.id; });
    order.splice(at, 0, obj.id);
    pgRenumber_(order);
  });
  return pgView_(stream, term);
}

/** 교사: 고른 줄 지우기 */
function deleteProgressRows(ids, subject, term) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  var sel = {};
  [].concat(ids || []).forEach(function (id) { sel[String(id)] = true; });
  var n = 0;
  withLock_(function () {
    pgReset_();
    // 이 과목·학기 줄만 지워요.
    var mine = {};
    pgStreamRows_(stream, term).forEach(function (r) { if (sel[r.id]) mine[r.id] = true; });
    n = deleteRecords_(classDb_(), 'progress', function (o) { return mine[String(o.id)]; }).length;
    pgReset_();
    pgRenumber_(pgStreamRows_(stream, term).map(function (r) { return r.id; }));
  });
  return pgView_(stream, term, n + '차시를 지웠어요.');
}

/** 교사: 이 과목·학기 진도 모두 지우기 */
function clearProgress(subject, term) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  var n = deleteRecords_(classDb_(), 'progress', function (o) { return pgStream_(o.subject) === stream && (Number(o.term) || 1) === term; }).length;
  pgReset_();
  return pgView_(stream, term, n + '차시를 지웠어요.');
}

/** 교사: 날짜·진도 고정 (date 를 비우면 풀기) */
function setProgressFixed(id, date, period) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var r = pgFind_(id);
  var p = {};
  if (!date) { p.fixedDate = ''; p.fixedPeriod = ''; }
  else {
    var d = pgIso_(date);
    if (!d) throw new Error('날짜를 다시 골라 주세요.');
    var per = Math.floor(Number(period));
    if (!(per >= 1 && per <= 8)) throw new Error('교시는 1~8 사이로 골라 주세요.');
    p.fixedDate = d; p.fixedPeriod = per;
  }
  var one = {}; one[r.id] = p;
  pgPatchRows_(one);
  return pgView_(pgStream_(r.subject), r.term, date ? '날짜·진도를 고정했어요.' : '고정을 풀었어요.');
}

/* ---------- 진도 자동 맞추기 ---------- */

function pgSplitName_(content, part, total) {
  var base = String(content || '').replace(/\s*-\d+-\s*$/, '');
  if (/\s*-\d+-\s*$/.test(String(content || ''))) return pgClip_(content + ' (' + part + '/' + total + ')', PG_LIM.content);
  return pgClip_(base + ' -' + part + '-', PG_LIM.content);
}
function pgMergePages_(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a) return b; if (!b || a === b) return a;
  var ma = a.match(/^(\d+)(?:\s*[~\-]\s*(\d+))?$/), mb = b.match(/^(\d+)(?:\s*[~\-]\s*(\d+))?$/);
  if (ma && mb) {
    var lo = Math.min(Number(ma[1]), Number(mb[1])), hi = Math.max(Number(ma[2] || ma[1]), Number(mb[2] || mb[1]));
    return lo === hi ? String(lo) : lo + '~' + hi;
  }
  return pgClip_(a + ', ' + b, PG_LIM.pages);
}
function pgUnion_(a, b, max) {
  var out = [];
  String(a || '').split(',').concat(String(b || '').split(',')).forEach(function (x) { x = x.trim(); if (x && out.indexOf(x) < 0) out.push(x); });
  return pgClip_(out.join(', '), max);
}
/** n 개 중에서 k 개를 고르게 고른 자리 (k 가 n 보다 크면 같은 자리를 여러 번) */
function pgSpread_(n, k) {
  var c = [];
  for (var i = 0; i < n; i++) c.push(0);
  for (var j = 0; j < k; j++) c[Math.min(n - 1, Math.floor((j + 0.5) * n / k))]++;
  return c;
}

/**
 * 교사: 진도 자동 맞추기
 * mode: split(긴 차시 나누기) / fill(재구성 차시 더하기) — 칸이 남을 때
 *       merge(이웃 차시 합치기) / skip(끝 차시를 재구성으로 빼기) — 진도가 남을 때
 */
function autoFitProgress(subject, term, mode, reason) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  reason = pgClip_(reason, PG_LIM.reason);
  if ((mode === 'fill' || mode === 'skip') && !reason) throw new Error('재구성 이유를 한 줄 적어 주세요. 재구성 현황에 그대로 나와요.');
  var msg = '';
  withLock_(function () {
    pgReset_();
    var st = pgSum_(stream, term);
    var all = pgStreamRows_(stream, term);
    var active = all.filter(function (r) { return !r.skip; });
    var free = active.filter(function (r) { return !(r.fixedDate && r.fixedPeriod); });
    var patches = {}, adds = [], gone = {};
    var order = all.map(function (r) { return r.id; });
    if (mode === 'split' || mode === 'fill') {
      var need = st.empty;
      if (need <= 0) throw new Error('지금은 비어 있는 시간이 없어요.');
      if (all.length + need > PG_MAX_PER_TERM) throw new Error('한 과목·학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요.');
      if (mode === 'fill' || !free.length) {
        var last = all.length ? all[all.length - 1] : null;
        for (var i = 0; i < need; i++) {
          var o = { subject: last ? last.subject : stream, term: term, seq: 9999, unit: '재구성 차시', content: '', pages: '', standards: '', keyword: '', note: '', reason: reason || '시수에 맞춰 차시를 더함', groupTheme: '', fixedDate: '', fixedPeriod: '', skip: false };
          adds.push(o); order.push(null);
        }
        appendRecords_(classDb_(), 'progress', adds);
        var k = 0;
        order = order.map(function (id) { return id === null ? adds[k++].id : id; });
        msg = '재구성 차시 ' + need + '개를 끝에 더했어요. 내용을 채워 주세요.';
      } else {
        var cnt = pgSpread_(free.length, need);
        var plan = {};
        free.forEach(function (r, i) { if (cnt[i]) plan[r.id] = cnt[i]; });
        var newOrder = [];
        all.forEach(function (r) {
          newOrder.push(r.id);
          var extra = plan[r.id];
          if (!extra) return;
          var total = extra + 1;
          patches[r.id] = { content: pgSplitName_(r.content, 1, total), reason: r.reason || reason || '시수에 맞춰 차시를 나눔' };
          for (var p = 2; p <= total; p++) {
            var c = { subject: r.subject, term: term, seq: 9999, unit: r.unit, content: pgSplitName_(r.content, p, total), pages: r.pages, standards: r.standards,
              keyword: r.keyword, note: '', reason: r.reason || reason || '시수에 맞춰 차시를 나눔', groupTheme: r.groupTheme, fixedDate: '', fixedPeriod: '', skip: false };
            adds.push(c); newOrder.push(c);
          }
        });
        appendRecords_(classDb_(), 'progress', adds);
        order = newOrder.map(function (x) { return typeof x === 'string' ? x : x.id; });
        msg = need + '차시를 늘렸어요. 내용이 많은 차시를 -1-, -2- 로 나눴어요.';
      }
    } else if (mode === 'merge' || mode === 'skip') {
      var over = st.leftover;
      if (over <= 0) throw new Error('지금은 남는 진도가 없어요.');
      if (mode === 'skip') {
        var cand = free.slice(-over);
        if (cand.length < over) throw new Error('뺄 수 있는 차시가 모자라요. 고정을 풀거나 시간표를 늘려 주세요.');
        cand.forEach(function (r) { patches[r.id] = { skip: true, reason: reason }; });
        msg = '끝의 ' + over + '차시를 재구성으로 뺐어요. 재구성 현황에서 다시 넣을 수 있어요.';
      } else {
        // 같은 단원 안의 이웃한 두 차시를 고르게 골라 합쳐요.
        var pairs = [];
        for (var a = 0; a < active.length - 1; a++) {
          var x = active[a], y = active[a + 1];
          if ((x.fixedDate && x.fixedPeriod) || (y.fixedDate && y.fixedPeriod)) continue;
          pairs.push({ i: a, same: x.unit === y.unit && x.subject === y.subject });
        }
        var same = pairs.filter(function (q) { return q.same; }), other = pairs.filter(function (q) { return !q.same; });
        var used = {}, chosen = [];
        function pick(list) {
          var want = over - chosen.length;
          if (want <= 0 || !list.length) return;
          // 고르게 퍼진 자리부터, 모자라면 앞에서부터 채워요.
          for (var j = 0; j < want; j++) {
            var q = list[Math.min(list.length - 1, Math.floor((j + 0.5) * list.length / want))];
            if (used[q.i] || used[q.i + 1]) continue;
            used[q.i] = used[q.i + 1] = true; chosen.push(q);
          }
          list.forEach(function (q) { if (chosen.length < over && !used[q.i] && !used[q.i + 1]) { used[q.i] = used[q.i + 1] = true; chosen.push(q); } });
        }
        pick(same); pick(other);
        if (chosen.length < over) throw new Error('합칠 수 있는 차시가 모자라요. "끝 차시 빼기"를 써 주세요.');
        chosen.forEach(function (q) {
          var x = active[q.i], y = active[q.i + 1];
          patches[x.id] = { content: pgClip_(x.content + ' / ' + y.content, PG_LIM.content), pages: pgMergePages_(x.pages, y.pages),
            standards: pgUnion_(x.standards, y.standards, PG_LIM.standards), keyword: pgUnion_(x.keyword, y.keyword, PG_LIM.keyword),
            reason: x.reason || reason || '시수에 맞춰 차시를 합침' };
          gone[y.id] = true;
        });
        deleteRecords_(classDb_(), 'progress', function (o) { return gone[String(o.id)]; });
        order = order.filter(function (id) { return !gone[id]; });
        msg = over + '쌍의 이웃 차시를 하나로 합쳤어요.';
      }
    } else throw new Error('맞추는 방법을 골라 주세요.');
    pgReset_();
    pgRenumber_(order, patches);
  });
  return pgView_(stream, term, msg);
}

/* ---------- 전체 보기 (재구성 현황, 주제어, 주제 통합, 내려받기) ---------- */

/** 교사: 모든 과목 진도 + 배치 (term 0 = 1·2학기 모두) */
function getProgressOverview(term) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  term = Number(term) === 1 || Number(term) === 2 ? Number(term) : 0;
  var rows = pgRows_().filter(function (r) { return !term || r.term === term; }).map(pgOut_)
    .sort(function (a, b) {
      return a.term - b.term || ((a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : 0) ||
        (Number(a.period) || 9) - (Number(b.period) || 9) || (pgStream_(a.subject) < pgStream_(b.subject) ? -1 : pgStream_(a.subject) > pgStream_(b.subject) ? 1 : a.seq - b.seq);
    });
  return { term: term, rows: rows, keywords: pgKeywordList_(), themes: pgThemeList_(), subjects: pgSubjectList_(), unitIntent: pgUnitIntent_() };
}

/** 교사: 고른 줄들에 주제어 붙이기·떼기 */
function setRowsKeyword(ids, keyword, on) {
  requireTeacher_();
  pgW_('progress', '진도표');
  keyword = pgClip_(keyword, 40).replace(/,/g, ' ');
  if (!keyword) throw new Error('주제어를 골라 주세요.');
  var sel = {};
  [].concat(ids || []).forEach(function (id) { sel[String(id)] = true; });
  var patches = {};
  pgRows_().forEach(function (r) {
    if (!sel[r.id]) return;
    var list = r.keyword.split(',').map(function (x) { return x.trim(); }).filter(String);
    var has = list.indexOf(keyword) >= 0;
    if (on && !has) list.push(keyword);
    if (!on && has) list.splice(list.indexOf(keyword), 1);
    else if (on === has) return;
    var v = list.join(', ');
    if (v.length > PG_LIM.keyword) throw new Error('주제어가 너무 많아요. 한 차시에 ' + PG_LIM.keyword + '자까지 적을 수 있어요.');
    patches[r.id] = { keyword: v };
  });
  var n = pgPatchRows_(patches);
  return { ok: true, changed: n };
}

/** 교사: 고른 줄들의 대주제 정하기 (theme 이 빈 글이면 빼기) */
function setRowsTheme(ids, theme) {
  requireTeacher_();
  pgW_('progress', '진도표');
  theme = pgClip_(theme, PG_LIM.groupTheme);
  var sel = {};
  [].concat(ids || []).forEach(function (id) { sel[String(id)] = true; });
  var patches = {};
  pgRows_().forEach(function (r) { if (sel[r.id] && r.groupTheme !== theme) patches[r.id] = { groupTheme: theme }; });
  return { ok: true, changed: pgPatchRows_(patches) };
}

/** 교사: 재구성으로 뺀 차시를 다시 넣기 / 빼기 */
function setRowsSkip(ids, skip, reason) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var sel = {};
  [].concat(ids || []).forEach(function (id) { sel[String(id)] = true; });
  reason = pgClip_(reason, PG_LIM.reason);
  var patches = {};
  pgRows_().forEach(function (r) {
    if (!sel[r.id]) return;
    var p = { skip: !!skip };
    if (reason) p.reason = reason;
    patches[r.id] = p;
  });
  return { ok: true, changed: pgPatchRows_(patches) };
}

/* ---------- 주제어 목록, 대주제 목록, 단원별 재구성 의도 (학급 설정에 저장) ---------- */

function pgJson_(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  try { var v = JSON.parse(String(raw)); return v === null ? fallback : v; } catch (e) { return fallback; }
}
function pgKeywordList_() {
  var v = pgJson_(classInfo_().progressKeywords, null);
  if (!Array.isArray(v)) return PG_DEFAULT_KEYWORDS.map(function (k) { return { name: k.name, group: k.group, target: k.target, words: k.words }; });
  return v.map(function (k) { return { name: String(k.name || ''), group: String(k.group || '기타'), target: Number(k.target) || 0, words: String(k.words || '') }; }).filter(function (k) { return k.name; });
}
function pgThemeList_() {
  var v = pgJson_(classInfo_().progressThemes, []);
  var list = Array.isArray(v) ? v.map(function (t) { return { name: String(t.name || ''), note: String(t.note || '') }; }).filter(function (t) { return t.name; }) : [];
  // 진도표에 적혀 있는데 목록에 없는 대주제도 보여 줘요.
  pgRows_().forEach(function (r) { if (r.groupTheme && !list.some(function (t) { return t.name === r.groupTheme; })) list.push({ name: r.groupTheme, note: '' }); });
  return list;
}
function pgUnitIntent_() {
  var v = pgJson_(classInfo_().progressUnitIntent, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

/** 교사: 주제어 목록 저장 (설정 → 기능별 설정). reset 이면 기본 목록으로 */
function saveProgressKeywords(list, reset) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  var out = [];
  if (!reset) {
    if (!Array.isArray(list)) throw new Error('주제어 목록이 비어 있어요.');
    list.slice(0, 60).forEach(function (k) {
      var name = pgClip_(k && k.name, 40).replace(/,/g, ' ');
      if (!name || out.some(function (x) { return x.name === name; })) return;
      var t = Math.floor(Number(k.target) || 0);
      out.push({ name: name, group: pgClip_(k.group, 10) || '기타', target: t >= 0 && t <= 999 ? t : 0, words: pgClip_(k.words, 200) });
    });
  }
  setKeyValue_(classDb_(), 'classSettings', 'progressKeywords', reset ? '' : JSON.stringify(out), '진도표 주제어 목록 (JSON)');
  return pgKeywordList_();
}

/** 교사: 대주제 목록 저장 */
function saveProgressThemes(list) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  var out = [];
  (Array.isArray(list) ? list : []).slice(0, 40).forEach(function (t) {
    var name = pgClip_(t && t.name, PG_LIM.groupTheme);
    if (name && !out.some(function (x) { return x.name === name; })) out.push({ name: name, note: pgClip_(t.note, 200) });
  });
  setKeyValue_(classDb_(), 'classSettings', 'progressThemes', JSON.stringify(out), '주제 통합 대주제 목록 (JSON)');
  return pgThemeList_();
}

/** 교사: 단원별 재구성 의도 저장 (key = "과목|학기|단원") */
function saveUnitIntent(subject, term, unit, text) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  var k = pgStream_(pgSubject_(subject)) + '|' + pgTerm_(term) + '|' + pgClip_(unit, PG_LIM.unit);
  var m = pgUnitIntent_();
  text = pgClip_(text, 300);
  if (text) m[k] = text; else delete m[k];
  var s = JSON.stringify(m);
  if (s.length > 40000) throw new Error('재구성 의도가 너무 많아요. 짧게 줄여 주세요.');
  setKeyValue_(classDb_(), 'classSettings', 'progressUnitIntent', s, '단원별 재구성 의도 (JSON)');
  return m;
}

/* ================= 주간학습안내 ================= */

function wkMonday_(iso) {
  iso = pgIso_(iso) || todayStr_();
  var d = new Date(iso + 'T12:00:00Z');
  return addDays_(iso, -((d.getUTCDay() + 6) % 7));
}
/** 이번 주 월요일. 토·일요일에는 다가오는 주 */
function wkThisWeek_() {
  var t = todayStr_(), dow = new Date(t + 'T12:00:00Z').getUTCDay();
  return dow === 0 ? addDays_(t, 1) : dow === 6 ? addDays_(t, 2) : wkMonday_(t);
}
function wkLabel_(ws) {
  var we = addDays_(ws, 4);
  return Number(ws.slice(5, 7)) + '월 ' + Number(ws.slice(8, 10)) + '일 ~ ' + Number(we.slice(5, 7)) + '월 ' + Number(we.slice(8, 10)) + '일';
}
/** 보이기를 켠 주의 월요일 목록 (날짜순) */
function wkPublishedWeeks_() {
  var out = [];
  readTable_(classDb_(), 'weeklyNotes').forEach(function (r) {
    var w = pgIso_(r.weekStart);
    if (w && isTrue_(r.published) && out.indexOf(w) < 0) out.push(w);
  });
  return out.sort();
}
/**
 * 학생·학부모가 처음 볼 주: 이번 주(주말이면 다가오는 주 → 지난 주)가 보이기를 켠 주면 그 주,
 * 아니면 가장 최근에 올린 지난 주, 그것도 없으면 가장 가까운 다음 주.
 */
function wkNearestPublished_(list) {
  if (!list.length) return wkThisWeek_();
  var cands = [wkThisWeek_(), wkMonday_(todayStr_())];
  for (var i = 0; i < cands.length; i++) if (list.indexOf(cands[i]) >= 0) return cands[i];
  var t = todayStr_(), past = list.filter(function (w) { return w <= t; });
  if (past.length) return past[past.length - 1];
  return list[0];
}
/** 학년도 안에서 몇째 주인지 (수업일이 있는 주만 셈, 방학 주는 빼요). 수업이 없는 주면 0 */
function wkWeekNo_(ws) {
  var days = pgDays_(), keys = Object.keys(days);
  if (!keys.length) return 0;
  var weeks = {};
  keys.forEach(function (k) { if (days[k].kind === 'class' && new Date(k + 'T12:00:00Z').getUTCDay() !== 0) weeks[wkMonday_(k)] = true; });
  var list = Object.keys(weeks).sort(), i = list.indexOf(ws);
  return i >= 0 ? i + 1 : 0;
}
/** 그날 행사·단축 수업 한 줄 (예: "교직원 연수(단축) 5교시까지"). 행사 이름만 써요. */
function wkDayNote_(di) {
  if (!di || !di.events || !di.events.length) return '';
  return di.events.map(function (e) {
    if ((e.kind === 'short' || e.kind === 'long') && di.periods > 0) return e.title + ' ' + di.periods + '교시까지';
    return e.title;
  }).filter(String).join(', ').slice(0, 120);
}
function wkYear_() {
  if (typeof courseYear_ === 'function') { try { return courseYear_(); } catch (e) {} }
  var t = todayStr_();
  return Number(t.slice(0, 4)) - (Number(t.slice(5, 7)) < 3 ? 1 : 0);
}
function wkSchoolName_() {
  try { return String((typeof schoolSettings_ === 'function' ? schoolSettings_() : {}).schoolName || '').slice(0, 40); } catch (e) { return ''; }
}

function wkNoteRow_(ws) {
  return readTable_(classDb_(), 'weeklyNotes').filter(function (r) { return pgIso_(r.weekStart) === ws; })[0] || null;
}
function wkOptions_() {
  var o = pgJson_(classInfo_().weeklyOptions, {});
  var d = { unit: true, pages: true, morning: true, bell: true, schoolNotice: true, materials: true, homework: true, notice: true, title: '' };
  Object.keys(d).forEach(function (k) { if (k in o) d[k] = k === 'title' ? String(o[k] || '') : !!o[k]; });
  return d;
}
/** 일과 시간 (공통 DB 의 schoolBell, 없으면 빈 목록) */
function wkBell_() {
  if (typeof bell_ === 'function') {
    try {
      return (bell_() || []).map(function (b) { return { period: Number(b.period), start: wkTime_(b.start), end: wkTime_(b.end) }; })
        .filter(function (b) { return b.period >= 0 && b.period <= 8 && b.start; }).sort(function (a, b) { return a.period - b.period; });
    } catch (e) {}
  }
  var ss = commonDbOrNull_();
  if (!ss) return [];
  try {
    return readTable_(ss, 'schoolBell').map(function (b) {
      return { period: Number(b.period), start: wkTime_(b.start), end: wkTime_(b.end) };
    }).filter(function (b) { return b.period >= 0 && b.period <= 8; }).sort(function (a, b) { return a.period - b.period; });
  } catch (e) { return []; }
}
function wkTime_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, 'Asia/Seoul', 'HH:mm');
  var s = String(v || '').trim();
  return /^\d{1,2}:\d{2}/.test(s) ? s.slice(0, 5) : s.slice(0, 5);
}

/**
 * 주간학습안내 한 주
 * forWhom: 'teacher' | 'student' | 'parent'. 학생·학부모는 "보이기"를 켠 주만 내용이 나와요.
 */
function weeklyFor_(weekStart, forWhom) {
  var ws = pgIso_(weekStart) ? wkMonday_(weekStart) : wkThisWeek_();
  var note = wkNoteRow_(ws);
  var published = !!(note && isTrue_(note.published));
  var base = { weekStart: ws, weekEnd: addDays_(ws, 4), label: wkLabel_(ws), published: published, today: todayStr_(),
    prev: addDays_(ws, -7), next: addDays_(ws, 7), schoolName: wkSchoolName_(), year: wkYear_(), classLabel: '' };
  try { var ci = classInfo_(); base.classLabel = ci.grade + '학년 ' + ci.classNo + '반'; } catch (e) {}
  if (forWhom !== 'teacher' && !published) return base;
  var slots = progressFor_(ws, addDays_(ws, 5));
  var dayInfo = pgDays_();
  base.weekNo = wkWeekNo_(ws);
  var morning = pgJson_(note && note.morning, {});
  var cells = pgJson_(note && note.cells, {});
  var hasSat = slots.some(function (s) { return s.date === addDays_(ws, 5); });
  var maxP = 0;
  slots.forEach(function (s) { if (s.period > maxP) maxP = s.period; });
  var bell = wkBell_();
  if (!maxP) maxP = bell.length && bell[bell.length - 1].period > 0 ? bell[bell.length - 1].period : 6;
  var days = [];
  for (var i = 0; i < (hasSat ? 6 : 5); i++) {
    var date = addDays_(ws, i), di = dayInfo[date] || {};
    var periods = [];
    for (var p = 1; p <= maxP; p++) {
      var s = slots.filter(function (x) { return x.date === date && x.period === p; })[0];
      var cell = { period: p, subject: s ? s.subject : '', kind: s ? s.kind : '', unit: s ? s.unit : '', content: s ? s.content : '', pages: s ? s.pages : '', area: s ? s.area : '',
        text: String(cells[pgKey_(date, p)] || '') };
      // 선생님이 칸에 적은 메모는 선생님 화면에만 보내요.
      if (forWhom === 'teacher') { cell.progressId = s ? s.progressId : ''; cell.memo = s ? s.memo : ''; }
      periods.push(cell);
    }
    var off = di.kind && di.kind !== 'class' && !slots.some(function (x) { return x.date === date; });
    days.push({ date: date, day: i + 1, dayName: WK_DAYS[i + 1], off: !!off, offName: off ? (di.name || WK_OFF[di.kind] || '수업 없는 날') : '',
      note: off ? '' : wkDayNote_(di), morning: String(morning[i + 1] || ''), periods: periods });
  }
  base.days = days;
  base.maxPeriod = maxP;
  base.bell = bell;
  base.notice = String(note ? note.notice || '' : '');
  base.materials = String(note ? note.materials || '' : '');
  base.homework = String(note ? note.homework || '' : '');
  base.schoolNotice = String(note ? note.schoolNotice || '' : '');
  base.options = wkOptions_();
  base.hasSlots = slots.length > 0;
  if (forWhom === 'teacher') { base.hasCourse = typeof annualSlots_ === 'function'; base.progressOn = enabled_('progress'); }
  return base;
}

/** 교사: 주간학습안내 */
function getWeekly(weekStart) {
  requireTeacher_();
  pgNeed_('weekly', '주간학습안내');
  return weeklyFor_(weekStart, 'teacher');
}

/** 교사: 아침활동·알림·준비물·숙제·학교 알림 저장 (patch 에 있는 것만) */
function saveWeeklyNotes(weekStart, patch) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  var ws = wkMonday_(weekStart);
  patch = patch || {};
  var p = {};
  ['notice', 'materials', 'homework', 'schoolNotice'].forEach(function (f) { if (f in patch) p[f] = pgLong_(patch[f], WK_TEXT_LIM[f]); });
  upsert_(classDb_(), 'weeklyNotes', function (r) { return pgIso_(r.weekStart) === ws; }, function (old) {
    var o = {};
    Object.keys(p).forEach(function (k) { o[k] = p[k]; });
    if (patch.morning && typeof patch.morning === 'object') {
      var m = pgJson_(old && old.morning, {});
      Object.keys(patch.morning).forEach(function (d) { if (/^[1-6]$/.test(d)) { var v = pgClip_(patch.morning[d], WK_TEXT_LIM.morning); if (v) m[d] = v; else delete m[d]; } });
      o.morning = JSON.stringify(m);
    }
    if (old) return o;
    return { weekStart: ws, morning: o.morning || '', notice: o.notice || '', materials: o.materials || '', homework: o.homework || '', published: false, schoolNotice: o.schoolNotice || '', cells: '' };
  });
  return weeklyFor_(ws, 'teacher');
}

/** 교사: 진도가 없는 칸(행사·빈 시간)에 적는 짧은 말 */
function saveWeeklyCell(weekStart, date, period, text) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  var ws = wkMonday_(weekStart);
  date = pgIso_(date);
  period = Math.floor(Number(period));
  if (!date || date < ws || date > addDays_(ws, 5) || !(period >= 1 && period <= 8)) throw new Error('칸을 다시 골라 주세요.');
  text = pgClip_(text, WK_TEXT_LIM.cell);
  upsert_(classDb_(), 'weeklyNotes', function (r) { return pgIso_(r.weekStart) === ws; }, function (old) {
    var c = pgJson_(old && old.cells, {});
    if (text) c[pgKey_(date, period)] = text; else delete c[pgKey_(date, period)];
    if (old) return { cells: JSON.stringify(c) };
    return { weekStart: ws, morning: '', notice: '', materials: '', homework: '', published: false, schoolNotice: '', cells: JSON.stringify(c) };
  });
  return weeklyFor_(ws, 'teacher');
}

/** 교사: 주간학습안내 칸에서 진도 내용 고치기 (진도표에 그대로 반영돼요) */
function saveWeeklyContent(progressId, patch) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  patch = patch || {};
  var p = {};
  ['unit', 'content', 'pages'].forEach(function (f) { if (f in patch) p[f] = patch[f]; });
  return pgSaveRow_(progressId, p);
}

/** 교사: 학생·학부모에게 보이기 켜고 끄기 */
function setWeeklyPublished(weekStart, on) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  var ws = wkMonday_(weekStart);
  upsert_(classDb_(), 'weeklyNotes', function (r) { return pgIso_(r.weekStart) === ws; }, function (old) {
    if (old) return { published: !!on };
    return { weekStart: ws, morning: '', notice: '', materials: '', homework: '', published: !!on, schoolNotice: '', cells: '' };
  });
  return weeklyFor_(ws, 'teacher');
}

/** 교사: 지난주 아침활동을 이번 주에 그대로 */
function copyMorningFromLastWeek(weekStart) {
  requireTeacher_();
  pgNeed_('weekly', '주간학습안내');
  var ws = wkMonday_(weekStart);
  var prev = wkNoteRow_(addDays_(ws, -7));
  var m = pgJson_(prev && prev.morning, {});
  if (!Object.keys(m).length) throw new Error('지난주에 적은 아침활동이 없어요.');
  return saveWeeklyNotes(ws, { morning: m });
}

/** 교사: 인쇄·보기 항목 (어떤 칸을 넣을지) */
function saveWeeklyOptions(opts) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  opts = opts || {};
  var cur = wkOptions_();
  Object.keys(cur).forEach(function (k) { if (k in opts) cur[k] = k === 'title' ? pgClip_(opts[k], 40) : !!opts[k]; });
  setKeyValue_(classDb_(), 'classSettings', 'weeklyOptions', JSON.stringify(cur), '주간학습안내 보기 항목 (JSON)');
  return cur;
}

/** 학생: 보이기를 켠 주간학습안내 (학급 전체 시간표·진도라 개인정보가 없어요) */
function studentWeekly(token, weekStart) {
  requireStudent_(token);
  pgNeed_('weekly', '주간학습안내');
  return wkPublic_(weekStart, 'student');
}

/** 학부모 화면용 (parent.gs 에서 연결). 보이기를 켠 주만 */
function weeklyForParent_(studentId, weekStart) {
  PG_MEMO_ = {};
  if (!enabled_('weekly')) return null;
  return wkPublic_(weekStart, 'parent');
}

/**
 * 학생·학부모 주간학습안내 (학생·학부모가 보는 내용은 같아요)
 * weekStart 가 비면 가장 가까운 "보이기를 켠 주"를 보여 줘요. publishedWeeks 로 화면에서 올린 주만 넘겨 볼 수 있어요.
 * 많은 학생이 한꺼번에 열어도 시트를 다시 읽지 않게 주마다 잠깐 기억해요(CacheService).
 *  - 진도표·주간학습안내를 고치면(pgw), 학급 설정을 바꾸면(cfg) 바로 새로 만들어요.
 *  - 연간시간표(course.gs)는 db.gs 캐시 묶음에 annualSlots 가 생기면 그것도 따르고, 아니면 2분만 기억해요.
 */
function wkPublic_(weekStart, forWhom) {
  var t = todayStr_();
  var auto = !pgIso_(weekStart);
  var key = 'wkpub:' + (auto ? 'auto:' + t : wkMonday_(weekStart));
  var extra = (typeof CACHE_GROUPS_ !== 'undefined' && CACHE_GROUPS_.annualSlots) || [];
  var make = function () {
    var list = wkPublishedWeeks_();
    var ws = auto ? wkNearestPublished_(list) : weekStart;
    var w = wkPublicOut_(weeklyFor_(ws, forWhom));
    w.publishedWeeks = list;
    return w;
  };
  var w = typeof cached_ === 'function' ? cached_(['pgw', 'cfg'].concat(extra), key, extra.length ? 300 : 120, make) : make();
  w.today = t;
  return w;
}

/** 학생·학부모에게는 표시 항목에서 끈 칸을 빼고 보내요. */
function wkPublicOut_(w) {
  if (!w.published || !w.days) return w;
  var o = w.options || {};
  w.days.forEach(function (d) {
    if (!o.morning) d.morning = '';
    d.periods.forEach(function (p) { delete p.memo; delete p.progressId; if (!o.unit) p.unit = ''; if (!o.pages) p.pages = ''; });
  });
  if (!o.notice) w.notice = '';
  if (!o.materials) w.materials = '';
  if (!o.homework) w.homework = '';
  if (!o.schoolNotice) w.schoolNotice = '';
  if (!o.bell) w.bell = [];
  return w;
}

// ==================== roles.gs ====================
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

/** 학생마다 다른 숫자 4개 처음 비밀번호. 같은 반 친구가 대신 첫 로그인할 수 없게 해요. */
function newPin_() {
  var hex = Utilities.getUuid().replace(/-/g, '').slice(0, 8);
  return String(1000 + parseInt(hex, 16) % 9000);
}
function setFirstPin_(acc) {
  var pin = newPin_(), salt = newSalt_();
  updateRecord_(classDb_(), 'accounts', acc.id, { salt: salt, passwordHash: hashPassword_(pin, salt), firstPin: pin, mustChange: true, locked: false, failCount: 0 });
  return pin;
}

/** 1.2.0 까지 쓰던 반 전체 같은 처음 비밀번호 (이전 계정용으로만 남겨 둬요) */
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
      state: state, lastLoginAt: a && a.lastLoginAt ? Utilities.formatDate(new Date(a.lastLoginAt), 'Asia/Seoul', 'M/d') : ''
    };
  }).sort(function (x, y) { return x.number - y.number; });
  return { students: list };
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
  var made = 0, waiting = 0;
  readTable_(privateDb_(), 'roster').forEach(function (r) {
    if (r.studentId) return;
    if (!isTrue_(r.consentBasic)) { waiting++; return; }
    var sid = String(info.grade) + pad2_(info.classNo) + pad2_(r.number);
    var salt = newSalt_(), pin = newPin_();
    appendRecord_(classDb_(), 'accounts', {
      id: 'ACC-' + sid, studentId: sid, number: Number(r.number), nickname: '',
      passwordHash: hashPassword_(pin, salt), salt: salt, mustChange: true, nameVerified: false,
      failCount: 0, locked: false, status: 'active', lastLoginAt: '', firstPin: pin
    });
    updateRecord_(privateDb_(), 'roster', r.id, { studentId: sid });
    moveKey_(String(r.id), sid);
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
  var pins = {};
  readTable_(classDb_(), 'accounts').forEach(function (a) { pins[String(a.studentId)] = isTrue_(a.mustChange) ? String(a.firstPin || initialPassword_()) : ''; });
  return {
    appUrl: ScriptApp.getService().getUrl(),
    classLabel: info.grade + '학년 ' + info.classNo + '반',
    cards: r.students.filter(function (s) { return s.studentId && (includeAll || s.state === 'new'); })
      .map(function (s) { return { number: s.number, name: s.name, studentId: s.studentId, changed: !pins[s.studentId], pin: pins[s.studentId] }; })
  };
}

/** 첫 로그인 전인 학생 모두에게 처음 비밀번호를 새로 만들어요. (카드를 잃어버렸을 때) */
function renewFirstPins() {
  requireTeacher_();
  var n = 0;
  readTable_(classDb_(), 'accounts').forEach(function (a) {
    if (isTrue_(a.mustChange) && a.status === 'active') { setFirstPin_(a); n++; }
  });
  var r = getRoster(); r.renewed = n;
  return r;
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
  var pin = setFirstPin_(acc);
  var r = getRoster(); r.pin = pin;
  return r;
}

/** 계정이 생기기 전에 명단 id 로 저장된 기록을 새 학생 ID 로 옮겨요. */
function moveKey_(oldKey, newKey) {
  var c = classDb_(), p = privateDb_();
  [[c, 'submissions'], [c, 'talks'], [c, 'roleChecks'], [c, 'roleAssignments'], [p, 'observations'], [p, 'counselingNotes'],
   [p, 'supportPlans'], [p, 'guardianContacts'], [p, 'behaviorGoals'], [p, 'conflicts'], [p, 'evalResults'], [p, 'termComments']].forEach(function (x) {
    try {
      readTable_(x[0], x[1]).forEach(function (row) {
        if (String(row.studentId) === oldKey) updateRecord_(x[0], x[1], row.id, { studentId: newKey });
      });
    } catch (e) {}
  });
  // 자리 배치 안의 학생도 바꿔요.
  try {
    readTable_(c, 'seating').forEach(function (row) {
      var raw = String(row.layout || '');
      if (raw.indexOf('"' + oldKey + '"') >= 0) updateRecord_(c, 'seating', row.id, { layout: raw.split('"' + oldKey + '"').join('"' + newKey + '"') });
    });
  } catch (e) {}
}

// ==================== social.gs ====================
/**
 * 담임 도우미 - 2단계 사회정서와 학급 참여
 * 마음 날씨, 소속감 설문, 교우관계 지도, 칭찬, 마니또, 우리 반 약속, 다모임, 투표,
 * 퀴즈, 자리 배치, 배움 일기, 사회정서 대시보드
 *
 * 학생에게는 친구 이름을 가려서(김○늘) 보여 주고, 결과와 기록은 선생님만 봐요.
 */

/* ---------- 마음 날씨 ---------- */

var MOOD_REASONS = ['친구', '가족', '공부', '몸', '기타'];

/** 학생: 오늘 마음 날씨 (하루에 한 번, 다시 고르면 바뀌어요) */
function saveMood(token, weather, reason) {
  var acc = requireStudent_(token);
  weather = Math.max(1, Math.min(5, Number(weather) || 3));
  if (MOOD_REASONS.indexOf(reason) < 0) reason = '';
  var today = todayStr_();
  var p = privateDb_();
  upsert_(p, 'moodChecks', function (m) { return String(m.studentId) === String(acc.studentId) && fmtDate_(m.date) === today; },
    function (old) { return old ? { weather: weather, reason: reason } : { studentId: String(acc.studentId), date: today, weather: weather, reason: reason }; });
  return { weather: weather, reason: reason };
}

function myMoodToday_(acc) {
  var today = todayStr_();
  var row = readTable_(privateDb_(), 'moodChecks').filter(function (m) { return String(m.studentId) === String(acc.studentId) && fmtDate_(m.date) === today; })[0];
  return row ? { weather: Number(row.weather), reason: String(row.reason || '') } : null;
}

/** 교사: 최근 10일 마음 날씨 표와 살펴볼 학생 (3번 연속 흐림 이하) */
function moodBoard_(days) {
  var moods = readTable_(privateDb_(), 'moodChecks');
  var dates = {};
  moods.forEach(function (m) { dates[fmtDate_(m.date)] = true; });
  var dateList = Object.keys(dates).sort().slice(-(days || 10));
  var by = {};
  moods.forEach(function (m) { by[String(m.studentId) + '|' + fmtDate_(m.date)] = { w: Number(m.weather), r: String(m.reason || '') }; });
  var rows = rosterList_().filter(function (r) { return r.studentId; }).map(function (r) {
    var cells = dateList.map(function (d) { return by[r.key + '|' + d] || null; });
    var recent = cells.filter(Boolean).slice(-3);
    return { key: r.key, number: r.number, name: r.name, cells: cells, watch: recent.length === 3 && recent.every(function (c) { return c.w <= 2; }) };
  });
  var today = todayStr_();
  var todayCount = [0, 0, 0, 0, 0, 0];
  moods.forEach(function (m) { if (fmtDate_(m.date) === today) todayCount[Number(m.weather)]++; });
  return { dates: dateList, rows: rows, today: todayCount };
}

/* ---------- 주간 소속감 설문 ---------- */

function weekKey_(iso) {
  var d = new Date((iso || todayStr_()) + 'T12:00:00Z');
  var day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  var firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  var week = 1 + Math.round(((d - firstThu) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return d.getUTCFullYear() + '-W' + ('0' + week).slice(-2);
}

function saveBelonging(token, q1, q2, q3) {
  var acc = requireStudent_(token);
  var v = [q1, q2, q3].map(function (x) { x = Number(x); return x >= 1 && x <= 4 ? Math.round(x) : 0; });
  if (v.some(function (x) { return !x; })) throw new Error('세 문항에 모두 답해 주세요.');
  var week = weekKey_();
  var p = privateDb_();
  upsert_(p, 'belongingSurveys', function (b) { return String(b.studentId) === String(acc.studentId) && String(b.week) === week; },
    function (old) { return old ? { q1: v[0], q2: v[1], q3: v[2] } : { week: week, studentId: String(acc.studentId), q1: v[0], q2: v[1], q3: v[2] }; });
  return true;
}

function belongingDone_(acc) {
  var week = weekKey_();
  return readTable_(privateDb_(), 'belongingSurveys').some(function (b) { return String(b.studentId) === String(acc.studentId) && String(b.week) === week; });
}

/** 교사: 주마다 평균, 이번 주 낮은 학생 (세 문항 평균 2 이하) */
function belongingSummary_() {
  var rows = readTable_(privateDb_(), 'belongingSurveys');
  var weeks = {};
  rows.forEach(function (b) {
    var w = String(b.week);
    weeks[w] = weeks[w] || { n: 0, q1: 0, q2: 0, q3: 0 };
    weeks[w].n++; weeks[w].q1 += Number(b.q1); weeks[w].q2 += Number(b.q2); weeks[w].q3 += Number(b.q3);
  });
  var list = Object.keys(weeks).sort().slice(-6).map(function (w) {
    var x = weeks[w];
    return { week: w, n: x.n, q1: +(x.q1 / x.n).toFixed(1), q2: +(x.q2 / x.n).toFixed(1), q3: +(x.q3 / x.n).toFixed(1) };
  });
  var cur = weekKey_();
  var names = nameMap_();
  var low = rows.filter(function (b) { return String(b.week) === cur && (Number(b.q1) + Number(b.q2) + Number(b.q3)) / 3 <= 2; })
    .map(function (b) { var r = names[String(b.studentId)]; return { key: String(b.studentId), name: r ? r.name : '', number: r ? r.number : 0 }; });
  return { weeks: list, low: low, thisWeek: cur };
}

/* ---------- 교우관계 지도 (긍정 문항만) ---------- */

/** 교사: 설문 열기. 문항은 긍정 문항만 골라요. */
var FRIEND_QUESTIONS = ['같이 놀고 싶은 친구', '모둠 활동을 같이 하고 싶은 친구', '나에게 도움을 준 친구', '고마운 친구'];

function openFriendSurvey(question) {
  requireTeacher_();
  if (FRIEND_QUESTIONS.indexOf(question) < 0) throw new Error('문항을 골라 주세요.');
  var ss = classDb_();
  setKeyValue_(ss, 'classSettings', 'friendRound', todayStr_(), '교우관계 설문 회차');
  setKeyValue_(ss, 'classSettings', 'friendQuestion', question, '교우관계 설문 문항');
  setKeyValue_(ss, 'classSettings', 'friendOpen', 'TRUE', '교우관계 설문 열림');
  return getSocial();
}

function closeFriendSurvey() {
  requireTeacher_();
  setKeyValue_(classDb_(), 'classSettings', 'friendOpen', 'FALSE', '교우관계 설문 열림');
  return getSocial();
}

/** 학생: 지금 열린 설문 */
function friendSurveyFor_(acc) {
  var info = classInfo_();
  if (!isTrue_(info.friendOpen)) return null;
  var round = fmtDate_(info.friendRound);
  var mine = readTable_(privateDb_(), 'friendSurveys').filter(function (f) { return fmtDate_(f.round) === round && String(f.studentId) === String(acc.studentId); })[0];
  return { question: String(info.friendQuestion), classmates: classmates_(acc), picks: mine ? String(mine.picks).split(',').filter(String) : [] };
}

function saveFriendPicks(token, keys) {
  var acc = requireStudent_(token);
  var info = classInfo_();
  if (!isTrue_(info.friendOpen)) throw new Error('지금은 설문 기간이 아니에요.');
  var round = fmtDate_(info.friendRound);
  var valid = classmates_(acc).map(function (c) { return c.key; });
  keys = (keys || []).map(String).filter(function (k, i, arr) { return valid.indexOf(k) >= 0 && arr.indexOf(k) === i; }).slice(0, 3);
  var p = privateDb_();
  upsert_(p, 'friendSurveys', function (f) { return fmtDate_(f.round) === round && String(f.studentId) === String(acc.studentId); },
    function (old) { return old ? { picks: keys.join(',') } : { round: round, question: String(info.friendQuestion), studentId: String(acc.studentId), picks: keys.join(',') }; });
  return true;
}

/** 교사: 가장 최근 회차의 관계 지도 */
function friendMap_() {
  var all = readTable_(privateDb_(), 'friendSurveys');
  if (!all.length) return null;
  var round = all.map(function (f) { return fmtDate_(f.round); }).sort().pop();
  var rows = all.filter(function (f) { return fmtDate_(f.round) === round; });
  var students = rosterList_().filter(function (r) { return r.studentId; });
  var received = {}; students.forEach(function (s) { received[s.key] = 0; });
  var edges = [];
  rows.forEach(function (f) {
    String(f.picks || '').split(',').filter(String).forEach(function (k) {
      edges.push({ from: String(f.studentId), to: k });
      if (received[k] !== undefined) received[k]++;
    });
  });
  var answered = {}; rows.forEach(function (f) { answered[String(f.studentId)] = true; });
  var mutual = edges.filter(function (e) { return e.from < e.to && edges.some(function (x) { return x.from === e.to && x.to === e.from; }); });
  return {
    round: round, question: String(rows[0].question),
    nodes: students.map(function (s) { return { key: s.key, number: s.number, name: s.name, received: received[s.key], answered: !!answered[s.key] }; }),
    edges: edges, mutual: mutual,
    alone: students.filter(function (s) { return answered[s.key] !== undefined && received[s.key] === 0; }).map(function (s) { return { key: s.key, name: s.name, number: s.number }; })
  };
}

/* ---------- 사회정서 대시보드 (교사) ---------- */

function getSocial() {
  requireTeacher_();
  var info = classInfo_();
  var out = { friendQuestions: FRIEND_QUESTIONS, friendOpen: isTrue_(info.friendOpen), friendQuestion: String(info.friendQuestion || '') };
  var watch = {};
  function flag(k, name, number, why) { watch[k] = watch[k] || { key: k, name: name, number: number, why: [] }; watch[k].why.push(why); }
  if (enabled_('mood')) {
    out.mood = moodBoard_(10);
    out.mood.rows.forEach(function (r) { if (r.watch) flag(r.key, r.name, r.number, '마음 날씨가 3번 연속 흐렸어요'); });
  }
  if (enabled_('belonging')) {
    out.belonging = belongingSummary_();
    out.belonging.low.forEach(function (r) { flag(r.key, r.name, r.number, '이번 주 우리 반 마음 설문 점수가 낮았어요'); });
  }
  if (enabled_('friends')) {
    out.friends = friendMap_();
    if (out.friends) out.friends.alone.forEach(function (r) { flag(r.key, r.name, r.number, '친구 설문에서 이름이 나오지 않았어요'); });
  }
  if (enabled_('talk')) out.newHelp = readTable_(privateDb_(), 'helpRequests').filter(function (h) { return h.status === 'new'; }).length;
  out.watch = Object.keys(watch).map(function (k) { return watch[k]; }).sort(function (a, b) { return a.number - b.number; });
  out.crisis = crisisGuide_();
  return out;
}

/* ---------- 칭찬 릴레이·온도계 ---------- */

function sendPraise(token, toKey, text) {
  var acc = requireStudent_(token);
  if (!classmates_(acc).some(function (c) { return c.key === String(toKey); })) throw new Error('칭찬할 친구를 골라 주세요.');
  appendRecord_(classDb_(), 'praises', { fromId: String(acc.studentId), toId: String(toKey), text: requireText_(text, 200, '칭찬'), approved: false });
  return true;
}

function praiseGoal_() {
  return Number(classInfo_().praiseGoal) || 50;
}

/** 학생: 온도계와 내가 받은 칭찬 (선생님이 승인한 것만, 보낸 친구 이름은 가려요) */
function praiseFor_(acc) {
  var all = readTable_(classDb_(), 'praises').filter(function (p) { return isTrue_(p.approved); });
  var names = nameMap_();
  return {
    count: all.length, goal: praiseGoal_(),
    mine: all.filter(function (p) { return String(p.toId) === String(acc.studentId); }).reverse().slice(0, 10)
      .map(function (p) { var r = names[String(p.fromId)]; return { from: r ? maskName_(r.name) : '친구', text: String(p.text) }; })
  };
}

function getPraises() {
  requireTeacher_();
  var names = nameMap_();
  var all = readTable_(classDb_(), 'praises').map(function (p) {
    return { id: p.id, from: names[String(p.fromId)] ? names[String(p.fromId)].name : '', to: names[String(p.toId)] ? names[String(p.toId)].name : '', text: String(p.text), approved: isTrue_(p.approved), date: fmtDate_(p.createdAt) };
  }).reverse();
  return { pending: all.filter(function (p) { return !p.approved; }), approved: all.filter(function (p) { return p.approved; }).slice(0, 30), count: all.filter(function (p) { return p.approved; }).length, goal: praiseGoal_() };
}

/** 교사: 승인하면 공개, 거절하면 지워요. */
function reviewPraise(id, ok) {
  requireTeacher_();
  if (ok) updateRecord_(classDb_(), 'praises', id, { approved: true });
  else deleteRecord_(classDb_(), 'praises', id);
  return getPraises();
}

function setPraiseGoal(n) {
  requireTeacher_();
  setKeyValue_(classDb_(), 'classSettings', 'praiseGoal', Math.max(5, Math.min(1000, Number(n) || 50)), '칭찬 온도계 목표');
  return getPraises();
}

/* ---------- 마니또 ---------- */

/** 교사: 새 마니또 시작 (계정이 있는 학생끼리, 자기 자신은 안 나오게 섞어요) */
function startManitto(revealDate) {
  requireTeacher_();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(revealDate))) throw new Error('공개일을 골라 주세요.');
  var keys = rosterList_().filter(function (r) { return r.studentId; }).map(function (r) { return r.key; });
  if (keys.length < 3) throw new Error('계정이 있는 학생이 3명 이상이어야 해요.');
  var order = keys.slice();
  for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = order[i]; order[i] = order[j]; order[j] = t; }
  var round = todayStr_() + '-' + Utilities.getUuid().slice(0, 4);
  appendRecords_(classDb_(), 'manitto', order.map(function (k, idx) {
    return { round: round, giverId: k, receiverId: order[(idx + 1) % order.length], revealDate: revealDate };
  }));
  return getManitto();
}

function manittoRound_() {
  var all = readTable_(classDb_(), 'manitto');
  if (!all.length) return null;
  var round = String(all[all.length - 1].round);
  return all.filter(function (m) { return String(m.round) === round; });
}

function getManitto() {
  requireTeacher_();
  var rows = manittoRound_();
  var noAccount = rosterList_().filter(function (r) { return !r.studentId; }).length;
  if (!rows) return { pairs: [], noAccount: noAccount };
  var names = nameMap_();
  return {
    noAccount: noAccount,
    revealDate: fmtDate_(rows[0].revealDate),
    pairs: rows.map(function (m) { return { giver: names[String(m.giverId)] ? names[String(m.giverId)].name : '', receiver: names[String(m.receiverId)] ? names[String(m.receiverId)].name : '' }; })
  };
}

/** 학생: 내가 챙길 친구, 공개일이 지나면 나를 챙긴 친구 */
function manittoFor_(acc) {
  var rows = manittoRound_();
  if (!rows) return null;
  var names = nameMap_();
  var me = String(acc.studentId);
  var give = rows.filter(function (m) { return String(m.giverId) === me; })[0];
  if (!give) return null;
  var reveal = fmtDate_(rows[0].revealDate);
  var label = function (k) { var r = names[String(k)]; return r ? r.number + '번 ' + maskName_(r.name) : ''; };
  var out = { target: label(give.receiverId), revealDate: reveal };
  if (todayStr_() >= reveal) {
    var mine = rows.filter(function (m) { return String(m.receiverId) === me; })[0];
    out.myManitto = mine ? label(mine.giverId) : '';
  }
  return out;
}

/* ---------- 우리 반 약속과 다모임 ---------- */

function proposeRule(token, text) {
  requireStudent_(token);
  appendRecord_(classDb_(), 'rules', { text: requireText_(text, 200, '약속'), status: 'proposed', proposedBy: '' });
  return true;
}

function proposeAgenda(token, title) {
  requireStudent_(token);
  appendRecord_(classDb_(), 'meetingItems', { meetingDate: '', title: requireText_(title, 200, '안건'), proposedBy: '', decision: '' });
  return true;
}

/** 학생: 정해진 약속, 다모임 안건과 결정 (제안한 사람 이름은 남기지 않아요) */
function rulesFor_() {
  return {
    rules: readTable_(classDb_(), 'rules').filter(function (r) { return r.status === 'adopted'; }).map(function (r) { return String(r.text); }),
    // 선생님이 다모임 날짜나 정한 내용을 적은 안건만 학생에게 보내요.
    agenda: readTable_(classDb_(), 'meetingItems').filter(function (m) { return m.meetingDate || String(m.decision || '').trim(); }).reverse().slice(0, 15)
      .map(function (m) { return { title: String(m.title), meetingDate: fmtDate_(m.meetingDate), decision: String(m.decision || '') }; })
  };
}

function getRules() {
  requireTeacher_();
  return {
    rules: readTable_(classDb_(), 'rules').map(function (r) { return { id: r.id, text: String(r.text), status: String(r.status) }; }),
    agenda: readTable_(classDb_(), 'meetingItems').reverse().map(function (m) { return { id: m.id, title: String(m.title), meetingDate: fmtDate_(m.meetingDate), decision: String(m.decision || '') }; })
  };
}

/** 교사: 약속 상태 (voting / adopted), 거절하면 지워요. 선생님이 직접 넣을 때는 text 를 줘요. */
function setRule(id, status, text) {
  requireTeacher_();
  if (!id) { appendRecord_(classDb_(), 'rules', { text: requireText_(text, 200, '약속'), status: 'adopted', proposedBy: 'teacher' }); return getRules(); }
  if (status === 'rejected') deleteRecord_(classDb_(), 'rules', id);
  else updateRecord_(classDb_(), 'rules', id, { status: status === 'adopted' ? 'adopted' : 'voting' });
  return getRules();
}

function setAgenda(id, meetingDate, decision) {
  requireTeacher_();
  updateRecord_(classDb_(), 'meetingItems', id, { meetingDate: meetingDate || '', decision: String(decision || '').slice(0, 500) });
  return getRules();
}

function deleteAgenda(id) {
  requireTeacher_();
  deleteRecord_(classDb_(), 'meetingItems', id);
  return getRules();
}

/* ---------- 학급 투표 ---------- */

function pollList_() {
  var now = new Date();
  return readTable_(classDb_(), 'polls').map(function (p) {
    var closes = p.closesAt ? new Date(p.closesAt) : null;
    return { id: p.id, question: String(p.question), options: String(p.options).split('|').filter(String), anonymous: isTrue_(p.anonymous), closesAt: closes ? Utilities.formatDate(closes, 'Asia/Seoul', 'M/d HH:mm') : '', open: !closes || closes > now };
  }).reverse();
}

function parseTally_(raw, options) {
  var t = []; try { t = JSON.parse(raw || '[]'); } catch (e) {}
  return options.map(function (o, i) { return Number(t[i]) || 0; });
}

function pollCounts_(pollId, options) {
  var p = readTable_(classDb_(), 'polls').filter(function (x) { return x.id === pollId; })[0];
  if (p && isTrue_(p.anonymous)) {
    // 익명 투표 결과 + (2.0.0 때 저장된 예전 방식 표)
    var t = parseTally_(p.tally, options);
    readTable_(classDb_(), 'pollVotes').forEach(function (v) { if (v.pollId === pollId) { var j = options.indexOf(String(v.choice)); if (j >= 0) t[j]++; } });
    return t;
  }
  var counts = options.map(function () { return 0; });
  readTable_(classDb_(), 'pollVotes').forEach(function (v) { if (v.pollId === pollId) { var i = options.indexOf(String(v.choice)); if (i >= 0) counts[i]++; } });
  return counts;
}

/** 익명 투표면 학생 ID 대신 알아볼 수 없게 바꾼 값을 저장해요 (두 번 투표만 막아요). */
/** 2.0.0 때 쓰던 익명 투표 표시 (업데이트 전에 투표한 학생도 알아보려고) */
function oldVoterId_(poll, acc) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, poll.id + '|' + acc.studentId + '|' + pepper_(), Utilities.Charset.UTF_8)).slice(0, 16);
}
function isMe_(v, poll, acc) {
  var id = String(v.voterId).replace(/^'/, '');
  return id === voterId_(poll, acc) || (poll.anonymous && id === oldVoterId_(poll, acc));
}

function voterId_(poll, acc) {
  if (!poll.anonymous) return String(acc.studentId);
  return 'v' + toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, poll.id + '|' + acc.studentId + '|' + pepper_(), Utilities.Charset.UTF_8)).slice(0, 20);
}

function createPoll(question, options, anonymous, closesAt) {
  requireTeacher_();
  options = (options || []).map(function (o) { return String(o).replace(/\|/g, '/').trim(); }).filter(String).slice(0, 8);
  if (options.length < 2) throw new Error('선택지를 두 개 이상 넣어 주세요.');
  appendRecord_(classDb_(), 'polls', { question: requireText_(question, 200, '질문'), options: options.join('|'), anonymous: anonymous !== false, closesAt: closesAt ? new Date(closesAt) : '' });
  return getPolls();
}

function closePoll(id) {
  requireTeacher_();
  updateRecord_(classDb_(), 'polls', id, { closesAt: new Date() });
  return getPolls();
}

function getPolls() {
  requireTeacher_();
  return pollList_().map(function (p) { p.counts = pollCounts_(p.id, p.options); return p; });
}

/** 학생: 열린 투표 (내 선택 표시), 끝난 투표는 결과만 */
function pollsFor_(acc) {
  var votes = readTable_(classDb_(), 'pollVotes');
  return pollList_().slice(0, 10).map(function (p) {
    var mine = votes.filter(function (v) { return v.pollId === p.id && isMe_(v, p, acc); })[0];
    var out = { id: p.id, question: p.question, options: p.options, open: p.open, myChoice: mine && !p.anonymous ? String(mine.choice) : '', voted: !!mine, anonymous: p.anonymous };
    if (!p.open) out.counts = pollCounts_(p.id, p.options);
    return out;
  });
}

function vote(token, pollId, choice) {
  var acc = requireStudent_(token);
  var p = pollList_().filter(function (x) { return x.id === pollId; })[0];
  if (!p) throw new Error('투표를 찾지 못했어요.');
  if (!p.open) throw new Error('끝난 투표예요.');
  if (p.options.indexOf(String(choice)) < 0) throw new Error('선택지를 골라 주세요.');
  var me = voterId_(p, acc);
  var ss = classDb_();
  withLock_(function () {
    forget_(ss, 'pollVotes');
    var mine = readTable_(ss, 'pollVotes').filter(function (v) { return String(v.pollId) === pollId && isMe_(v, p, acc); })[0];
    if (p.anonymous) {
      // 익명 투표: "누가 투표했는지"와 "무엇을 골랐는지"를 따로 저장해서 서로 이을 수 없어요. 그래서 바꿀 수 없어요.
      if (mine) throw new Error('이미 투표했어요. 익명 투표는 바꿀 수 없어요.');
      appendRecord_(ss, 'pollVotes', { pollId: pollId, voterId: me, choice: '', createdAt: todayStr_(), createdBy: 'anonymous' });
      forget_(ss, 'polls');
      var row = readTable_(ss, 'polls').filter(function (x) { return x.id === pollId; })[0];
      var tally = parseTally_(row && row.tally, p.options);
      tally[p.options.indexOf(String(choice))]++;
      updateRecord_(ss, 'polls', pollId, { tally: JSON.stringify(tally) });
    } else if (mine) updateRecord_(ss, 'pollVotes', mine.id, { choice: String(choice) });
    else appendRecord_(ss, 'pollVotes', { pollId: pollId, voterId: me, choice: String(choice) });
  });
  return true;
}

/* ---------- 퀴즈 대회 ---------- */

/** 교사: 퀴즈 만들기. questions = [{q, options: [..], answer: 0부터 시작하는 번호}] */
function createQuiz(title, questions) {
  requireTeacher_();
  var qs = (questions || []).filter(function (q) { return String(q.q || '').trim() && (q.options || []).filter(String).length >= 2; }).slice(0, 30)
    .map(function (q) { var opts = q.options.map(String).filter(String).slice(0, 5); return { q: String(q.q).trim(), options: opts, answer: Math.max(0, Math.min(opts.length - 1, Number(q.answer) || 0)) }; });
  if (!qs.length) throw new Error('문제를 하나 이상 넣어 주세요.');
  appendRecord_(classDb_(), 'quizzes', { title: requireText_(title, 100, '퀴즈 이름'), questions: JSON.stringify(qs), open: false });
  return getQuizzes();
}

function setQuizOpen(id, open) {
  requireTeacher_();
  updateRecord_(classDb_(), 'quizzes', id, { open: !!open });
  return getQuizzes();
}

function getQuizzes() {
  requireTeacher_();
  var names = nameMap_();
  var answers = readTable_(classDb_(), 'quizAnswers');
  return readTable_(classDb_(), 'quizzes').reverse().map(function (z) {
    var qs = JSON.parse(z.questions || '[]');
    return {
      id: z.id, title: String(z.title), open: isTrue_(z.open), count: qs.length, questions: qs,
      results: answers.filter(function (a) { return a.quizId === z.id; }).map(function (a) { var r = names[String(a.studentId)]; return { name: r ? r.name : '', number: r ? r.number : 0, score: Number(a.score) }; })
        .sort(function (a, b) { return b.score - a.score || a.number - b.number; })
    };
  });
}

/** 학생: 열린 퀴즈 (답은 보내지 않아요) */
function quizzesFor_(acc) {
  var answers = readTable_(classDb_(), 'quizAnswers');
  return readTable_(classDb_(), 'quizzes').filter(function (z) { return isTrue_(z.open); }).map(function (z) {
    var qs = JSON.parse(z.questions || '[]');
    var mine = answers.filter(function (a) { return a.quizId === z.id && String(a.studentId) === String(acc.studentId); })[0];
    return { id: z.id, title: String(z.title), questions: qs.map(function (q) { return { q: q.q, options: q.options }; }), myScore: mine ? Number(mine.score) : null, count: qs.length };
  });
}

/** 학생: 답 내기 (한 번만) */
function submitQuiz(token, quizId, picks) {
  var acc = requireStudent_(token);
  var z = readTable_(classDb_(), 'quizzes').filter(function (x) { return x.id === quizId && isTrue_(x.open); })[0];
  if (!z) throw new Error('지금 풀 수 있는 퀴즈가 아니에요.');
  var qs = JSON.parse(z.questions || '[]');
  picks = (picks || []).slice(0, qs.length).map(Number);
  var score = qs.filter(function (q, i) { return picks[i] === q.answer; }).length;
  upsert_(classDb_(), 'quizAnswers', function (a) { return String(a.quizId) === String(quizId) && String(a.studentId) === String(acc.studentId); },
    function (old) { if (old) throw new Error('이미 답을 냈어요.'); return { quizId: quizId, studentId: String(acc.studentId), answers: JSON.stringify(picks), score: score }; });
  return { score: score, count: qs.length, correct: qs.map(function (q) { return q.answer; }) };
}

/* ---------- 자리 배치 ---------- */

/**
 * 교사: 자리 배치 만들기
 * rows×cols 자리, apart = [[keyA, keyB], ...] 짝이 되지 않게 할 학생, front = [key, ...] 앞 두 줄에 앉힐 학생
 * 짝 = 같은 줄에서 바로 옆자리
 */
function makeSeating(rows, cols, apart, front) {
  requireTeacher_();
  rows = Math.max(1, Math.min(10, Number(rows) || 5)); cols = Math.max(1, Math.min(10, Number(cols) || 6));
  var keys = rosterList_().map(function (r) { return r.key; });
  if (keys.length > rows * cols) throw new Error('자리(' + rows * cols + ')가 학생 수(' + keys.length + ')보다 적어요.');
  apart = (apart || []).filter(function (p) { return p && p.length === 2; });
  front = (front || []).map(String).filter(function (k) { return keys.indexOf(k) >= 0; });
  var best = null;
  for (var tries = 0; tries < 300 && !best; tries++) {
    var rest = shuffle_(keys.filter(function (k) { return front.indexOf(k) < 0; }));
    var seats = new Array(rows * cols).fill ? new Array(rows * cols).fill(null) : [];
    for (var z = 0; z < rows * cols; z++) seats[z] = null;
    var frontSeats = shuffle_(range_(Math.min(rows, 2) * cols));
    var f = shuffle_(front);
    if (f.length > frontSeats.length) throw new Error('앞자리에 앉힐 학생이 너무 많아요.');
    f.forEach(function (k, i) { seats[frontSeats[i]] = k; });
    var empty = range_(rows * cols).filter(function (i) { return !seats[i]; });
    rest.forEach(function (k, i) { seats[empty[i]] = k; });
    if (seatOk_(seats, cols, apart)) best = seats;
  }
  if (!best) throw new Error('조건을 모두 맞추는 자리를 찾지 못했어요. 떨어뜨릴 짝 조건을 줄여 주세요.');
  appendRecord_(classDb_(), 'seating', { date: todayStr_(), layout: JSON.stringify({ rows: rows, cols: cols, seats: best }) });
  return getSeating();
}

function shuffle_(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function range_(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }
function seatOk_(seats, cols, apart) {
  return apart.every(function (p) {
    var a = seats.indexOf(String(p[0])), b = seats.indexOf(String(p[1]));
    if (a < 0 || b < 0) return true;
    return !(Math.floor(a / cols) === Math.floor(b / cols) && Math.abs(a - b) === 1);
  });
}

function latestSeating_() {
  var all = readTable_(classDb_(), 'seating');
  if (!all.length) return null;
  var s = all[all.length - 1];
  var l = JSON.parse(s.layout || '{}');
  l.date = fmtDate_(s.date);
  return l;
}

function getSeating() {
  requireTeacher_();
  var l = latestSeating_();
  var names = nameMap_();
  return {
    students: rosterList_().map(function (r) { return { key: r.key, number: r.number, name: r.name }; }),
    layout: l ? { rows: l.rows, cols: l.cols, date: l.date, seats: l.seats.map(function (k) { return k ? { key: k, name: names[k] ? names[k].name : '', number: names[k] ? names[k].number : 0 } : null; }) } : null
  };
}

/** 학생: 내 자리만 (몇째 줄, 왼쪽에서 몇째) */
function mySeat_(acc) {
  var l = latestSeating_();
  if (!l) return null;
  var i = l.seats.indexOf(String(acc.studentId));
  if (i < 0) return null;
  return { row: Math.floor(i / l.cols) + 1, col: i % l.cols + 1, date: l.date };
}

/* ---------- 배움 일기 ---------- */

function saveJournal(token, text) {
  var acc = requireStudent_(token);
  text = requireText_(text, 300, '오늘 배운 것');
  var today = todayStr_();
  var p = privateDb_();
  upsert_(p, 'journals', function (j) { return String(j.studentId) === String(acc.studentId) && fmtDate_(j.date) === today; },
    function (old) { return old ? { text: text } : { studentId: String(acc.studentId), date: today, text: text }; });
  return myJournals_(acc);
}

function myJournals_(acc) {
  return readTable_(privateDb_(), 'journals').filter(function (j) { return String(j.studentId) === String(acc.studentId); })
    .map(function (j) { return { date: fmtDate_(j.date), text: String(j.text) }; }).reverse().slice(0, 10);
}

function getJournals() {
  requireTeacher_();
  var names = nameMap_();
  return readTable_(privateDb_(), 'journals').map(function (j) { var r = names[String(j.studentId)]; return { date: fmtDate_(j.date), name: r ? r.name : '', number: r ? r.number : 0, text: String(j.text) }; })
    .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : a.number - b.number; }).slice(0, 150);
}

/* ---------- 학생 활동 화면 (한 번에) ---------- */

function studentActivities(token) {
  var acc = requireStudent_(token);
  var a = {};
  if (enabled_('mood')) a.mood = myMoodToday_(acc);
  if (enabled_('talk')) a.talk = myHelpRequests(token);
  if (enabled_('belonging')) a.belongingDone = belongingDone_(acc);
  if (enabled_('friends')) a.friendSurvey = friendSurveyFor_(acc);
  if (enabled_('conflict') || enabled_('praise')) a.classmates = classmates_(acc);
  if (enabled_('praise')) a.praise = praiseFor_(acc);
  if (enabled_('manitto')) a.manitto = manittoFor_(acc);
  if (enabled_('rules')) a.rules = rulesFor_();
  if (enabled_('polls')) a.polls = pollsFor_(acc);
  if (enabled_('quiz')) a.quizzes = quizzesFor_(acc);
  if (enabled_('seating')) a.seat = mySeat_(acc);
  if (enabled_('journal')) a.journals = myJournals_(acc);
  return a;
}

// ==================== tasks.gs ====================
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
