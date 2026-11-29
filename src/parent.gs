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
