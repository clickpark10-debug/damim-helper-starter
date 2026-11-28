/**
 * 담임 도우미 - 웹앱 시작점
 * 이 앱은 반마다 사본으로 배포해요. 앱 주인 = 그 반 담임이에요.
 */
var APP_NAME = '담임 도우미';
var APP_VERSION = '3.0.0';

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  var v = e && e.parameter && e.parameter.view;
  t.previewStudent = (v === 'student' || v === 'parent') ? v : '';
  return t.evaluate()
    .setTitle(APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** HTML 파일 안에 다른 HTML 파일을 넣을 때 써요. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/** 교사·학생 화면 모두에 필요한 정보 */
function commonBoot_() {
  var info = classInfo_();
  var school = schoolSettings_();
  return {
    appName: APP_NAME,
    version: APP_VERSION,
    today: todayStr_(),
    classLabel: info.grade + '학년 ' + info.classNo + '반',
    modules: parseModules_(info.enabledModules),
    studentMode: info.studentMode || 'upper',
    links: { math: safeUrl_(school.mathUrl), geulbom: safeUrl_(school.geulbomUrl) }
  };
}

/** 학교 공통 설정 (공통 DB가 연결 안 됐으면 빈 값) */
function schoolSettings_() {
  var ss = commonDbOrNull_();
  if (!ss) return {};
  try { return readKeyValues_(ss, 'settings'); } catch (e) { return {}; }
}

/**
 * 화면을 처음 열 때 부르는 함수
 * preview: 'student' 또는 'parent' 이면 담임에게만 그 화면 미리보기를 보여 줘요. (예전 버전은 true = 학생)
 */
function getBoot(preview) {
  if (!isInstalled_()) return { role: 'notInstalled', appName: APP_NAME };
  var teacher = teacherOrNull_();
  // 업데이트한 뒤 setupAll 을 아직 안 돌렸으면(새 탭이 없으면) 기능 목록 옮기기를 미뤄요.
  var needsSetup = teacher ? missingTabs_().length > 0 : false;
  if (teacher && !needsSetup) migrateModules_();
  var boot = commonBoot_();
  if (preview === true) preview = 'student';

  if (teacher && preview === 'student') {
    boot.role = 'student';
    boot.preview = true;
    boot.student = { name: '미리보기', number: 0 };
    boot.linkList = linksFor_('student');
    return boot;
  }
  if (teacher && preview === 'parent') {
    boot.role = 'parent';
    boot.preview = true;
    boot.child = { name: '우리 아이', number: 0 };
    boot.linkList = [];
    return boot;
  }
  if (teacher) {
    var school = schoolSettings_();
    var info = classInfo_();
    boot.role = 'teacher';
    boot.needsSetup = needsSetup;
    boot.teacherName = info.teacherName || '선생님';
    boot.hideNames = hideNames_();
    boot.appUrl = ScriptApp.getService().getUrl();
    boot.commonConnected = !!commonDbOrNull_();
    boot.teacherPwSet = teacherPwSet_();
    boot.viaPassword = !!teacher.viaPassword;
    boot.linkList = linksFor_('teacher');
    var latest = String(school.latestVersion || '');
    boot.latest = { version: latest, newer: versionNewer_(latest, APP_VERSION), note: String(school.updateNote || ''), url: safeUrl_(school.sourceUrl) };
    return boot;
  }
  // 학생: 앱 로그인 화면부터 (브라우저에 저장된 토큰이 있으면 studentBoot 로 바로 들어가요)
  return { role: 'login', appName: APP_NAME, classLabel: boot.classLabel, studentMode: boot.studentMode, today: boot.today, teacherPwSet: teacherPwSet_(),
    parentOn: boot.modules.some(function (m) { return m.id === 'parent' && m.on; }) };
}

/** a 가 b 보다 새 버전이면 true ("3.1.0" > "3.0.2") */
function versionNewer_(a, b) {
  var x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
  if (!a) return false;
  for (var i = 0; i < 3; i++) { var d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
  return false;
}

/** 데이터 구조(SCHEMA)에는 있는데 학급 DB·비공개 DB 에 아직 없는 탭 이름들 */
function missingTabs_() {
  if (typeof SCHEMA === 'undefined') return [];
  var miss = [];
  [['class', classDb_], ['private', privateDb_]].forEach(function (p) {
    var tabs = SCHEMA[p[0]];
    if (!tabs) return;
    var have = {};
    try { p[1]().getSheets().forEach(function (sh) { have[sh.getName()] = true; }); } catch (e) { return; }
    Object.keys(tabs).forEach(function (t) { if (!have[t]) miss.push(t); });
  });
  return miss;
}
