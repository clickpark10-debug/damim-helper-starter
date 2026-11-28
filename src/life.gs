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
