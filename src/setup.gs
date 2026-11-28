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
