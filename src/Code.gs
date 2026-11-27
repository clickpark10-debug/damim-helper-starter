/**
 * 담임 도우미 - 웹앱 시작점
 * 화면은 Index.html 하나이고, 교사/학생에 따라 다른 화면을 그려요.
 */
var APP_NAME = '담임 도우미';

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  t.previewStudent = (e && e.parameter && e.parameter.view === 'student') ? 'true' : 'false';
  return t.evaluate()
    .setTitle(APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** HTML 파일 안에 다른 HTML 파일(스타일, 스크립트)을 넣을 때 써요. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/** 화면을 처음 열 때 필요한 정보를 한 번에 보내요. */
function getBoot(previewStudent) {
  var me = whoAmI_();
  if (me.role === 'unknown') return { role: 'unknown', email: me.email, appName: APP_NAME };

  var cls = me.cls;
  var settings = getSettingsMap_();
  var boot = {
    appName: APP_NAME,
    email: me.email,
    today: todayStr_(),
    appUrl: ScriptApp.getService().getUrl(),
    classLabel: cls ? cls.grade + '학년 ' + cls.classNo + '반' : '',
    modules: parseModules_(cls),
    studentMode: cls ? (cls.studentMode || 'upper') : 'upper',
    links: { math: settings.mathUrl || '', geulbom: settings.geulbomUrl || '' }
  };

  if (me.role === 'teacher' && previewStudent) {
    boot.role = 'student';
    boot.preview = true;
    boot.student = { name: '미리보기', number: 0 };
    return boot;
  }
  if (me.role === 'teacher') {
    boot.role = 'teacher';
    boot.teacher = { name: me.teacher.name, isAdmin: me.teacher.role === 'admin' };
    boot.hasClass = !!cls;
    boot.hideNames = getHideNames_(me.email);
    return boot;
  }
  boot.role = 'student';
  boot.student = { name: me.student.name, number: me.student.number };
  return boot;
}
