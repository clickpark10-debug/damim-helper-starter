/**
 * 담임 도우미 - 기능 켜고 끄기, 학생 화면 모드, 이름 가리기
 * 우리 반 설정은 학급 DB의 classSettings 탭에 있어요.
 */

// 1단계 기능 목록
var MODULES = [
  { id: 'board', name: '학생 알림판', desc: '학생 첫 화면 공지', group: '1단계' },
  { id: 'calendar', name: '학급 달력', desc: '학교 일정은 자동 반영', group: '1단계' },
  { id: 'submit', name: '과제·준비물 체크', desc: '미제출자 자동 정리', group: '1단계' },
  { id: 'roles', name: '1인 1역', desc: '정한 주기마다 자동 교대', group: '1단계' },
  { id: 'picker', name: '발표자 뽑기', desc: 'TV 화면용', group: '1단계' },
  { id: 'records', name: '관찰 누가기록', desc: '선생님만 보기', group: '1단계' },
  { id: 'links', name: '수학 코스웨어·글봄', desc: '메뉴에 링크 넣기', group: '1단계' },
  { id: 'mood', name: '마음 날씨', desc: '학생이 하루 한 번 마음 날씨를 골라요', group: '마음·관계' },
  { id: 'talk', name: '선생님께 할 말', desc: '고민을 알리는 곳 (이름 없이 보내기 가능)', group: '마음·관계' },
  { id: 'friends', name: '교우관계 지도', desc: '긍정 문항 설문, 결과는 선생님만', group: '마음·관계' },
  { id: 'belonging', name: '우리 반 마음 설문 (소속감)', desc: '일주일에 한 번 세 문항', group: '마음·관계' },
  { id: 'conflict', name: '갈등 해결 신청', desc: '다툼이 있을 때 대화 시간 신청', group: '마음·관계' },
  { id: 'counsel', name: '상담·지원 기록', desc: '상담, 지원 계획, 보호자 연락, 긍정 행동 (선생님만)', group: '학생 지도' },
  { id: 'journal', name: '배움 일기', desc: '하교 전 한 줄', group: '학생 활동' },
  { id: 'praise', name: '칭찬 릴레이·온도계', desc: '친구 칭찬, 선생님 승인 후 공개', group: '학생 활동' },
  { id: 'manitto', name: '마니또', desc: '짝 자동 배정, 공개일에 공개', group: '학생 활동' },
  { id: 'rules', name: '우리 반 약속·다모임', desc: '약속 제안, 다모임 안건', group: '학생 활동' },
  { id: 'polls', name: '학급 투표', desc: '익명 투표 가능', group: '학생 활동' },
  { id: 'quiz', name: '퀴즈 대회', desc: '선생님이 낸 문제 풀기', group: '학생 활동' },
  { id: 'seating', name: '자리 배치', desc: '조건을 넣어 자동 배치', group: '학생 활동' },
  { id: 'timetable', name: '시간표·급식', desc: '나이스에서 자동으로 (인증키 필요)', group: '학생 활동' },
  { id: 'tts', name: '소리로 듣기', desc: '저학년 알림 읽어 주기', group: '학생 활동' }
];
// 새로 설치하면 1단계 기능과 소리로 듣기만 켜져요. 2단계 기능은 선생님이 하나씩 켜요.
var DEFAULT_MODULES = ['board', 'calendar', 'submit', 'roles', 'picker', 'records', 'links', 'tts'].join(',');

function parseModules_(raw) {
  var on = (raw === undefined || raw === null ? DEFAULT_MODULES : String(raw)).split(',').map(function (s) { return s.trim(); });
  return MODULES.map(function (m) { return { id: m.id, name: m.name, desc: m.desc, group: m.group, on: on.indexOf(m.id) >= 0 }; });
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
