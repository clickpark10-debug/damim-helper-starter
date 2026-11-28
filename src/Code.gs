/**
 * 담임 도우미 - 웹앱 시작점
 * 이 앱은 반마다 사본으로 배포해요. 앱 주인 = 그 반 담임이에요.
 */
var APP_NAME = '담임 도우미';
var APP_VERSION = '2.2.0';

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  t.previewStudent = (e && e.parameter && e.parameter.view === 'student') ? 'true' : 'false';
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
    links: { math: school.mathUrl || '', geulbom: school.geulbomUrl || '' }
  };
}

/** 학교 공통 설정 (공통 DB가 연결 안 됐으면 빈 값) */
function schoolSettings_() {
  var ss = commonDbOrNull_();
  if (!ss) return {};
  try { return readKeyValues_(ss, 'settings'); } catch (e) { return {}; }
}

/** 화면을 처음 열 때 부르는 함수 */
function getBoot(previewStudent) {
  if (!isInstalled_()) return { role: 'notInstalled', appName: APP_NAME };
  var teacher = teacherOrNull_();
  var boot = commonBoot_();

  if (teacher && previewStudent) {
    boot.role = 'student';
    boot.preview = true;
    boot.student = { name: '미리보기', number: 0 };
    return boot;
  }
  if (teacher) {
    var school = schoolSettings_();
    var info = classInfo_();
    boot.role = 'teacher';
    boot.teacherName = info.teacherName || '선생님';
    boot.hideNames = hideNames_();
    boot.appUrl = ScriptApp.getService().getUrl();
    boot.commonConnected = !!commonDbOrNull_();
    boot.teacherPwSet = teacherPwSet_();
    boot.viaPassword = !!teacher.viaPassword;
    boot.latest = { version: String(school.latestVersion || ''), note: String(school.updateNote || ''), url: String(school.sourceUrl || '') };
    return boot;
  }
  // 학생: 앱 로그인 화면부터 (브라우저에 저장된 토큰이 있으면 studentBoot 로 바로 들어가요)
  return { role: 'login', appName: APP_NAME, classLabel: boot.classLabel, studentMode: boot.studentMode, today: boot.today, teacherPwSet: teacherPwSet_() };
}
