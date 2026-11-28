/**
 * 담임 도우미 - 서버 코드 (자동으로 합친 파일이에요. 고치지 말고 src 폴더를 고친 뒤 다시 합쳐요)
 */

// ==================== Code.gs ====================
/**
 * 담임 도우미 - 웹앱 시작점
 * 이 앱은 반마다 사본으로 배포해요. 앱 주인 = 그 반 담임이에요.
 */
var APP_NAME = '담임 도우미';
var APP_VERSION = '2.2.0';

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
    boot.teacherPwSet = teacherPwSet_();
    boot.viaPassword = !!teacher.viaPassword;
    boot.latest = { version: String(school.latestVersion || ''), note: String(school.updateNote || ''), url: String(school.sourceUrl || '') };
    return boot;
  }
  // 학생: 앱 로그인 화면부터 (브라우저에 저장된 토큰이 있으면 studentBoot 로 바로 들어가요)
  return { role: 'login', appName: APP_NAME, classLabel: boot.classLabel, studentMode: boot.studentMode, today: boot.today, teacherPwSet: teacherPwSet_() };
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
  var acc = findAccount_(t.sid);
  if (!acc || acc.status !== 'active' || isTrue_(acc.locked) || (t.pw !== undefined && t.pw !== pwStamp_(acc))) {
    dropToken_(token);
    throw new Error('지금은 들어올 수 없어요. 선생님께 확인해 주세요.');
  }
  ACTOR_ = 'student';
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
  try { var r = fn(); SpreadsheetApp.flush(); return r; } finally { LOCK_DEPTH_--; lock.releaseLock(); }
}

/** 잠금을 바로 못 얻으면 그냥 건너뛰어요. (로그인 기록처럼 빠져도 괜찮은 것) */
function tryLock_(fn) {
  if (LOCK_DEPTH_ > 0) return fn();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1500)) return null;
  LOCK_DEPTH_++;
  try { var r = fn(); SpreadsheetApp.flush(); return r; } finally { LOCK_DEPTH_--; lock.releaseLock(); }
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

// ==================== settings.gs ====================
/**
 * 담임 도우미 - 기능 켜고 끄기, 학생 화면 모드, 이름 가리기
 * 우리 반 설정은 학급 DB의 classSettings 탭에 있어요.
 */

// 1단계 기능 목록
var MODULES = [
  { id: 'board', name: '학생 알림판', desc: '학생 첫 화면 공지', group: '1단계' },
  { id: 'calendar', name: '학급 달력', desc: '학교 일정은 자동 반영', group: '1단계' },
  { id: 'submit', name: '과제·준비물 체크', desc: '미제출자 자동 정리', group: '1단계' },
  { id: 'roles', name: '1인 1역', desc: '정한 주기마다 자동 교대', group: '1단계' },
  { id: 'picker', name: '발표자 뽑기', desc: 'TV 화면용', group: '1단계' },
  { id: 'records', name: '관찰 누가기록', desc: '선생님만 보기', group: '1단계' },
  { id: 'links', name: '수학 코스웨어·글봄', desc: '메뉴에 링크 넣기', group: '1단계' },
  { id: 'mood', name: '마음 날씨', desc: '학생이 하루 한 번 마음 날씨를 골라요', group: '마음·관계' },
  { id: 'talk', name: '선생님께 할 말', desc: '고민을 알리는 곳 (이름 없이 보내기 가능)', group: '마음·관계' },
  { id: 'friends', name: '교우관계 지도', desc: '긍정 문항 설문, 결과는 선생님만', group: '마음·관계' },
  { id: 'belonging', name: '우리 반 마음 설문 (소속감)', desc: '일주일에 한 번 세 문항', group: '마음·관계' },
  { id: 'conflict', name: '갈등 해결 신청', desc: '다툼이 있을 때 대화 시간 신청', group: '마음·관계' },
  { id: 'counsel', name: '상담·지원 기록', desc: '상담, 지원 계획, 보호자 연락, 긍정 행동 (선생님만)', group: '학생 지도' },
  { id: 'journal', name: '배움 일기', desc: '하교 전 한 줄', group: '학생 활동' },
  { id: 'praise', name: '칭찬 릴레이·온도계', desc: '친구 칭찬, 선생님 승인 후 공개', group: '학생 활동' },
  { id: 'manitto', name: '마니또', desc: '짝 자동 배정, 공개일에 공개', group: '학생 활동' },
  { id: 'rules', name: '우리 반 약속·다모임', desc: '약속 제안, 다모임 안건', group: '학생 활동' },
  { id: 'polls', name: '학급 투표', desc: '익명 투표 가능', group: '학생 활동' },
  { id: 'quiz', name: '퀴즈 대회', desc: '선생님이 낸 문제 풀기', group: '학생 활동' },
  { id: 'seating', name: '자리 배치', desc: '조건을 넣어 자동 배치', group: '학생 활동' },
  { id: 'timetable', name: '시간표·급식', desc: '나이스에서 자동으로 (인증키 필요)', group: '학생 활동' },
  { id: 'tts', name: '소리로 듣기', desc: '저학년 알림 읽어 주기', group: '학생 활동' }
];
// 새로 설치하면 1단계 기능과 소리로 듣기만 켜져요. 2단계 기능은 선생님이 하나씩 켜요.
var DEFAULT_MODULES = ['board', 'calendar', 'submit', 'roles', 'picker', 'records', 'links', 'tts'].join(',');

function parseModules_(raw) {
  var on = (raw === undefined || raw === null ? DEFAULT_MODULES : String(raw)).split(',').map(function (s) { return s.trim(); });
  return MODULES.map(function (m) { return { id: m.id, name: m.name, desc: m.desc, group: m.group, on: on.indexOf(m.id) >= 0 }; });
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

// 아직 쓰지 않는 탭 (2.5·3단계, 탭 색을 회색으로 표시)
var LATER_TABS = ["staffNotices", "books", "bookLoans", "posts", "comments", "goals", "classMoney", "shopItems", "readingLogs", "dreamCards", "parents", "parentReads", "eventPrep", "counselingSlots", "classNews"];

// 글자가 아닌 열 (숫자, 참/거짓, 날짜). 나머지 열은 모두 "일반 텍스트" 형식으로 둬요.
var NONTEXT_COLS = {"settings": ["createdAt"], "schoolEvents": ["createdAt", "date", "endDate", "showStudents"], "crisisContacts": ["createdAt"], "staffNotices": ["createdAt", "pinned"], "classSettings": ["createdAt"], "accounts": ["createdAt", "number", "mustChange", "nameVerified", "failCount", "locked", "lastLoginAt"], "notices": ["createdAt", "startDate", "endDate", "pinned"], "classEvents": ["createdAt", "date", "showStudents", "showParents"], "tasks": ["createdAt", "dueDate", "archived"], "submissions": ["createdAt", "checkedAt"], "roles": ["createdAt", "seats", "order"], "roleAssignments": ["createdAt", "startDate"], "roleChecks": ["createdAt", "date", "done"], "talks": ["createdAt", "at"], "rules": ["createdAt"], "meetingItems": ["createdAt", "meetingDate"], "polls": ["createdAt", "anonymous", "closesAt"], "pollVotes": ["createdAt"], "praises": ["createdAt", "approved"], "manitto": ["createdAt", "revealDate"], "seating": ["createdAt", "date"], "quizzes": ["createdAt", "open"], "quizAnswers": ["createdAt", "score"], "books": ["createdAt", "available"], "bookLoans": ["createdAt", "loanDate", "returnDate"], "posts": ["createdAt", "approved"], "comments": ["createdAt"], "goals": ["createdAt"], "classMoney": ["createdAt", "amount"], "shopItems": ["createdAt", "price", "active"], "readingLogs": ["createdAt", "date"], "dreamCards": ["createdAt"], "parents": ["createdAt", "joinedAt"], "parentReads": ["createdAt", "readAt"], "eventPrep": ["createdAt", "consentReturned", "suppliesReady", "emergencyContact"], "counselingSlots": ["createdAt", "startAt", "endAt"], "classNews": ["createdAt", "publishedAt"], "roster": ["createdAt", "number", "consentBasic", "consentCounseling", "consentPhoto", "consentDate"], "observations": ["createdAt", "date", "forRecord"], "loginLog": ["createdAt", "at"], "helpRequests": ["createdAt", "anonymous", "scheduledDate"], "counselingNotes": ["createdAt", "date", "nextCheckDate"], "supportPlans": ["createdAt", "checkDate"], "guardianContacts": ["createdAt", "date"], "behaviorGoals": ["createdAt", "active"], "behaviorChecks": ["createdAt", "date", "done"], "teacherJournal": ["createdAt", "date"], "moodChecks": ["createdAt", "date", "weather"], "friendSurveys": ["createdAt"], "belongingSurveys": ["createdAt", "q1", "q2", "q3"], "conflicts": ["createdAt"], "journals": ["createdAt", "date"]};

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
  return boot;
}

function studentLogout(token) {
  dropToken_(token);
  return true;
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
    // 상담 동의를 나중에 거둔 학생의 상담 기록은 보여 주지 않아요 (시트에는 남아 있어요).
    notes: withName_(notes.filter(function (n) { return consent[n.studentId]; }), names), plans: withName_(plans, names), contacts: withName_(contacts, names), goals: withName_(goals, names),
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
      if (h.status === 'new') items.push({ date: today, kind: 'talk', text: '선생님께 할 말' + (isTrue_(h.anonymous) ? ' (이름 없음)' : ''), name: isTrue_(h.anonymous) ? '' : nm(String(h.studentId)), view: 'counsel' });
      else if (h.status === 'scheduled' && d && d <= until) items.push({ date: d, kind: 'talk', text: '이야기 날짜' + (isTrue_(h.anonymous) ? ' (이름 없음)' : ''), name: isTrue_(h.anonymous) ? '' : nm(String(h.studentId)), view: 'counsel' });
    });
  }
  if (enabled_('conflict')) {
    readTable_(p, 'conflicts').forEach(function (c) { if (c.status === 'new') items.push({ date: today, kind: 'talk', text: '갈등 해결 신청', name: nm(String(c.studentId)), view: 'counsel' }); });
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
  if (!school.atptCode || !school.schoolCode) return { error: '공통 DB settings 에 교육청 코드와 학교 코드가 없어요.' };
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
  return parseModules_(classInfo_().enabledModules).some(function (m) { return m.id === id && m.on; });
}

/** 교사 홈 대시보드 */
function getDashboard() {
  requireTeacher_();
  if (enabled_('talk')) flushAnon_();
  var d = {};
  if (enabled_('board')) d.notices = activeNotices_();
  if (enabled_('calendar')) d.events = upcomingEvents_(false, 7).slice(0, 6);
  if (enabled_('submit')) {
    d.tasks = getTasks().tasks.slice(0, 3);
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
   [p, 'supportPlans'], [p, 'guardianContacts'], [p, 'behaviorGoals'], [p, 'conflicts']].forEach(function (x) {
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
  return { tasks: tasks };
}

/** 교사: 한 항목의 학생별 상태 */
function getTaskDetail(taskId) {
  requireTeacher_();
  var subs = submissionMap_();
  var task = taskList_().filter(function (t) { return t.id === taskId; })[0];
  if (!task) throw new Error('항목을 찾지 못했어요.');
  task.students = rosterList_().map(function (r) {
    var s = subs[taskId + '|' + r.key];
    return { key: r.key, number: r.number, name: r.name, status: s ? String(s.status) : 'missing' };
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
    return { title: t.title, type: t.type, dueDate: t.dueDate, status: s ? String(s.status) : 'missing' };
  }).sort(function (a, b) { return (a.dueDate || '9') < (b.dueDate || '9') ? -1 : 1; });
}

function myTasks(token) {
  return myTasks_(requireStudent_(token));
}
