/**
 * 담임 도우미 - 기능 설정, 이름 가리기, 학생 명단
 */

// 1단계 기능 목록. id 는 classes 탭의 enabledModules 에 쉼표로 저장돼요.
var MODULES = [
  { id: 'board', name: '학생 알림판', desc: '학생 첫 화면 공지' },
  { id: 'calendar', name: '학급 달력', desc: '학교 일정은 자동 반영' },
  { id: 'submit', name: '과제·준비물 체크', desc: '미제출자 자동 정리' },
  { id: 'roles', name: '1인 1역', desc: '정한 주기마다 자동 교대' },
  { id: 'picker', name: '발표자 뽑기', desc: 'TV 화면용' },
  { id: 'records', name: '관찰 누가기록', desc: '선생님만 보기' },
  { id: 'timetable', name: '시간표·급식', desc: '나이스에서 자동으로' },
  { id: 'links', name: '수학 코스웨어·글봄', desc: '메뉴에 링크 넣기' }
];
var DEFAULT_MODULES = 'board,calendar,submit,roles,picker,records,timetable,links';

function parseModules_(cls) {
  var raw = cls && cls.enabledModules !== '' && cls.enabledModules !== undefined ? String(cls.enabledModules) : DEFAULT_MODULES;
  var on = raw.split(',').map(function (s) { return s.trim(); });
  return MODULES.map(function (m) {
    return { id: m.id, name: m.name, desc: m.desc, on: on.indexOf(m.id) >= 0 };
  });
}

/** 기능 하나를 켜거나 꺼요. 바뀐 목록을 돌려줘요. */
function setModule(id, on) {
  var me = requireHomeroom_();
  if (!MODULES.some(function (m) { return m.id === id; })) throw new Error('없는 기능이에요.');
  var list = parseModules_(me.cls).filter(function (m) { return m.on; }).map(function (m) { return m.id; });
  list = list.filter(function (x) { return x !== id; });
  if (on) list.push(id);
  updateRecord_(commonDb_(), 'classes', me.cls.id, { enabledModules: list.join(',') });
  me.cls.enabledModules = list.join(',');
  return parseModules_(me.cls);
}

/** 학생 화면 모드: lower(저학년용) 또는 upper(중·고학년용) */
function setStudentMode(mode) {
  var me = requireHomeroom_();
  if (mode !== 'lower' && mode !== 'upper') throw new Error('알 수 없는 모드예요.');
  updateRecord_(commonDb_(), 'classes', me.cls.id, { studentMode: mode });
  return mode;
}

/** 이름 가리기는 선생님마다 따로 기억하고, 모든 교사 화면에 적용돼요. */
function setHideNames(value) {
  var me = requireTeacher_();
  PropertiesService.getScriptProperties().setProperty('hide:' + me.email, value ? '1' : '0');
  return !!value;
}

function getHideNames_(email) {
  return PropertiesService.getScriptProperties().getProperty('hide:' + email) === '1';
}

function classDb_(me) {
  return SpreadsheetApp.openById(me.cls.classDbId);
}

/** 우리 반 학생 목록 (전출 학생 제외, 번호순) */
function getStudents() {
  var me = requireHomeroom_();
  return readTable_(classDb_(me), 'students')
    .filter(function (s) { return s.status !== 'moved'; })
    .map(function (s) { return { id: String(s.studentId), number: Number(s.number), name: String(s.name), email: String(s.email || '') }; })
    .sort(function (a, b) { return a.number - b.number; });
}

/**
 * 나이스 명렬표 등에서 복사한 명단을 붙여넣어 등록해요.
 * 한 줄에 "번호 이름 이메일" (탭이나 쉼표, 띄어쓰기로 구분). 이메일은 없어도 돼요.
 * 같은 번호가 이미 있으면 건너뛰어요.
 */
function pasteStudents(text) {
  var me = requireHomeroom_();
  var ss = classDb_(me);
  var existing = readTable_(ss, 'students').map(function (s) { return Number(s.number); });
  var added = 0, skipped = 0;
  String(text || '').split(/\r?\n/).forEach(function (line) {
    var parts = line.trim().split(/[\t,]+|\s{1,}/).filter(String);
    if (parts.length < 2) return;
    var number = parseInt(parts[0], 10);
    if (!number) { skipped++; return; }
    if (existing.indexOf(number) >= 0) { skipped++; return; }
    var email = parts.filter(function (p) { return p.indexOf('@') > 0; })[0] || '';
    var name = parts.slice(1).filter(function (p) { return p.indexOf('@') < 0; }).join(' ');
    addStudent_(ss, me.cls, number, name, email);
    existing.push(number);
    added++;
  });
  return { added: added, skipped: skipped, students: getStudents() };
}

/** 화면 확인용 가상 학생 5명을 넣어요. 나중에 students 탭에서 지우면 돼요. */
function addTestStudents() {
  var names = ['김하늘', '이도윤', '박서연', '최지호', '정유나'];
  var text = names.map(function (n, i) { return (90 + i + 1) + '\t' + n + ' (테스트)'; }).join('\n');
  return pasteStudents(text);
}

function addStudent_(ss, cls, number, name, email) {
  var pad = function (n) { return ('0' + n).slice(-2); };
  var studentId = 'S' + cls.year + '-' + cls.grade + pad(cls.classNo) + pad(number);
  appendRecord_(ss, 'students', {
    id: studentId, studentId: studentId, classId: cls.classId, number: number,
    name: name, email: email, gender: '', status: 'active'
  });
}
