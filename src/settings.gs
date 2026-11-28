/**
 * 담임 도우미 - 기능 켜고 끄기, 학생 화면 모드, 이름 가리기
 * 우리 반 설정은 학급 DB의 classSettings 탭에 있어요.
 */

// 1단계 기능 목록
var MODULES = [
  { id: 'board', name: '학생 알림판', desc: '학생 첫 화면 공지' },
  { id: 'calendar', name: '학급 달력', desc: '학교 일정은 자동 반영' },
  { id: 'submit', name: '과제·준비물 체크', desc: '미제출자 자동 정리' },
  { id: 'roles', name: '1인 1역', desc: '정한 주기마다 자동 교대' },
  { id: 'picker', name: '발표자 뽑기', desc: 'TV 화면용' },
  { id: 'records', name: '관찰 누가기록', desc: '선생님만 보기' },
  { id: 'links', name: '수학 코스웨어·글봄', desc: '메뉴에 링크 넣기' }
];
var DEFAULT_MODULES = 'board,calendar,submit,roles,picker,records,links';

function parseModules_(raw) {
  var on = (raw === undefined || raw === null ? DEFAULT_MODULES : String(raw)).split(',').map(function (s) { return s.trim(); });
  return MODULES.map(function (m) { return { id: m.id, name: m.name, desc: m.desc, on: on.indexOf(m.id) >= 0 }; });
}

/** 기능 하나를 켜거나 꺼요. */
function setModule(id, on) {
  requireTeacher_();
  if (!MODULES.some(function (m) { return m.id === id; })) throw new Error('없는 기능이에요.');
  var info = classInfo_();
  var list = parseModules_(info.enabledModules).filter(function (m) { return m.on && m.id !== id; }).map(function (m) { return m.id; });
  if (on) list.push(id);
  setKeyValue_(classDb_(), 'classSettings', 'enabledModules', list.join(','), '켜진 기능');
  return parseModules_(list.join(','));
}

/** 학생 화면 모드: lower(저학년용) 또는 upper(중·고학년용) */
function setStudentMode(mode) {
  requireTeacher_();
  if (mode !== 'lower' && mode !== 'upper') throw new Error('알 수 없는 모드예요.');
  setKeyValue_(classDb_(), 'classSettings', 'studentMode', mode, '학생 화면 모드');
  return mode;
}

/** 이름 가리기: 교사 화면 전체에 적용돼요. */
function setHideNames(value) {
  requireTeacher_();
  props_().setProperty('HIDE_NAMES', value ? '1' : '0');
  return !!value;
}

function hideNames_() {
  return props_().getProperty('HIDE_NAMES') === '1';
}
