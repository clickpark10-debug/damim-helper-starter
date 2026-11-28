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
