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
