/**
 * 담임 도우미 - 처음 한 번만 실행하는 설치 코드
 *
 * 사용 방법
 * 1. 아래 SETUP 의 학년도, 학년, 반, 선생님 이름을 우리 반에 맞게 고쳐요.
 * 2. 위쪽 함수 선택 칸에서 setupAll 을 고르고 [실행] 을 눌러요.
 * 3. 권한 요청 창이 뜨면 학교 계정을 고르고 [허용] 을 눌러요.
 * 4. 내 드라이브에 '담임 도우미' 폴더와 시트 3개가 생겨요.
 */
var SETUP = {
  year: 2026,          // 학년도
  grade: 5,            // 학년
  classNo: 2,          // 반
  teacherName: '담임 선생님',
  schoolName: ''       // 학교 이름 (나중에 공통 DB의 settings 탭에서 고쳐도 돼요)
};

function setupAll() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('COMMON_DB_ID')) {
    Logger.log('이미 설치되어 있어요. 다시 설치하려면 [프로젝트 설정] > [스크립트 속성] 에서 COMMON_DB_ID 를 지운 뒤 실행하세요.');
    return;
  }
  var email = Session.getActiveUser().getEmail();
  if (!email) throw new Error('로그인한 계정을 확인할 수 없어요. 학교 계정으로 다시 로그인해 주세요.');

  var folder = getOrCreateFolder_('담임 도우미');
  var label = SETUP.year + ' ' + SETUP.grade + '-' + SETUP.classNo;
  var classId = 'C' + SETUP.year + '-' + SETUP.grade + '-' + SETUP.classNo;

  var common = createDb_('담임 도우미 공통 DB', SCHEMA.common, folder);
  var classDb = createDb_('담임 도우미 학급 DB (' + label + ')', SCHEMA['class'], folder);
  var privDb = createDb_('담임 도우미 비공개 DB (' + label + ')', SCHEMA['private'], folder);

  props.setProperty('COMMON_DB_ID', common.getId());
  props.setProperty('FOLDER_ID', folder.getId());

  appendRecord_(common, 'teachers', {
    email: email, name: SETUP.teacherName, role: 'admin', classId: classId, active: true
  });
  appendRecord_(common, 'classes', {
    classId: classId, year: SETUP.year, grade: SETUP.grade, classNo: SETUP.classNo,
    homeroomEmail: email, studentMode: SETUP.grade <= 2 ? 'lower' : 'upper',
    enabledModules: DEFAULT_MODULES, rotationWeeks: 2,
    classDbId: classDb.getId(), privateDbId: privDb.getId(), parentCode: ''
  });
  [
    ['schoolName', SETUP.schoolName, '학교 이름'],
    ['atptCode', '', '나이스 시도교육청 코드 (예: Q10)'],
    ['schoolCode', '', '나이스 학교 코드 (7자리)'],
    ['mathUrl', '', '수학 코스웨어 주소'],
    ['geulbomUrl', '', '글봄 주소']
  ].forEach(function (r) {
    appendRecord_(common, 'settings', { key: r[0], value: r[1], note: r[2] });
  });

  Logger.log('설치가 끝났어요!');
  Logger.log('공통 DB: ' + common.getUrl());
  Logger.log('학급 DB: ' + classDb.getUrl());
  Logger.log('비공개 DB: ' + privDb.getUrl());
  Logger.log('이제 [배포] > [새 배포] 로 웹앱을 만들어 주세요.');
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
    sh.getRange(1, 1, 1, header.length).setValues([header])
      .setFontWeight('bold').setBackground('#ECEDFB');
    sh.setFrozenRows(1);
    // ID 처럼 생긴 열은 날짜로 바뀌지 않게 '텍스트' 형식으로 둬요.
    header.forEach(function (col, j) {
      if (col === 'id' || /Id$|Ids$/.test(col) || col === 'key' || col === 'value' || col === 'round' || col === 'week') {
        sh.getRange(1, j + 1, sh.getMaxRows(), 1).setNumberFormat('@');
      }
    });
    if (LATER_TABS.indexOf(tab) >= 0) sh.setTabColor('#BCC0D2');
  });
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  return ss;
}
