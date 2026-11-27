/**
 * 담임 도우미 - 시트 읽고 쓰기 공통 함수
 * 모든 탭은 1행이 머리글이고, 첫 열은 id 예요.
 */

function commonDb_() {
  var id = PropertiesService.getScriptProperties().getProperty('COMMON_DB_ID');
  if (!id) throw new Error('아직 설치가 안 됐어요. setup.gs 의 setupAll 을 먼저 실행해 주세요.');
  return SpreadsheetApp.openById(id);
}

function sheet_(ss, tab) {
  var sh = ss.getSheetByName(tab);
  if (!sh) throw new Error('"' + tab + '" 탭을 찾을 수 없어요. 탭 이름을 바꾸지 않았는지 확인해 주세요.');
  return sh;
}

/** 탭 전체를 [{열이름: 값}] 목록으로 읽어요. _row 는 시트의 행 번호예요. */
function readTable_(ss, tab) {
  var values = sheet_(ss, tab).getDataRange().getValues();
  var header = values.shift();
  var out = [];
  values.forEach(function (r, i) {
    if (r.join('') === '') return;
    var o = { _row: i + 2 };
    header.forEach(function (k, j) { o[k] = r[j]; });
    out.push(o);
  });
  return out;
}

/** 한 줄을 추가해요. id, createdAt, createdBy 는 자동으로 채워요. */
function appendRecord_(ss, tab, obj) {
  return withLock_(function () {
    var sh = sheet_(ss, tab);
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    obj.id = obj.id || newId_(tab);
    obj.createdAt = new Date();
    obj.createdBy = obj.createdBy || Session.getActiveUser().getEmail();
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

function getClass_(classId) {
  return readTable_(commonDb_(), 'classes').filter(function (c) {
    return String(c.classId) === String(classId);
  })[0] || null;
}

function getSettingsMap_() {
  var m = {};
  readTable_(commonDb_(), 'settings').forEach(function (r) { m[r.key] = r.value; });
  return m;
}

function todayStr_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
}
