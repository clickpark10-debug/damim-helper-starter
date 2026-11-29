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
