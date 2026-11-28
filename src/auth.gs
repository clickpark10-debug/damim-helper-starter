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
