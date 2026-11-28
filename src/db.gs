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
