/**
 * 담임 도우미 - 기능 켜고 끄기, 학생 화면 모드, 이름 가리기
 * 우리 반 설정은 학급 DB의 classSettings 탭에 있어요.
 */

// 기능 목록 (group = 왼쪽 메뉴 묶음). 3.0.0부터 메뉴를 7개 묶음으로 다시 짰어요.
var MODULES = [
  { id: 'notes', name: '알림장', desc: '날짜별 알림장, 학생·학부모 확인', group: '오늘' },
  { id: 'board', name: '학생 첫 화면 공지', desc: '학생 화면 맨 위에 보이는 공지 (기간 지정)', group: '오늘' },
  { id: 'calendar', name: '학급 달력', desc: '학교 일정은 자동, 우리 반 일정은 설정에서', group: '오늘' },
  { id: 'submit', name: '준비물·숙제 확인', desc: '홈에서 바로 확인, 학생 "챙겼어요"', group: '오늘' },
  { id: 'links', name: '바로가기', desc: '자주 쓰는 사이트 모음', group: '오늘' },
  { id: 'timetable', name: '시간표·급식', desc: '나이스에서 자동으로 (인증키 필요)', group: '오늘' },
  { id: 'tts', name: '소리로 듣기', desc: '알림을 읽어 줘요 (저학년)', group: '오늘' },
  { id: 'tools', name: '수업 도구', desc: '뽑기(랜덤·사다리·룰렛·카드·순서), 타이머, 모둠 나누기', group: '학급살이' },
  { id: 'groups', name: '모둠·모둠 점수', desc: '모둠 만들기, 점수판', group: '학급살이' },
  { id: 'roles', name: '1인 1역', desc: '정한 주기마다 자동 교대', group: '학급살이' },
  { id: 'money', name: '학급 화폐·가게', desc: '통장, 월급, 가게', group: '학급살이' },
  { id: 'seating', name: '자리 배치', desc: '조건을 넣어 자동 배치', group: '학급살이' },
  { id: 'rules', name: '우리 반 약속·다모임', desc: '약속 제안, 다모임 안건', group: '학급살이' },
  { id: 'polls', name: '학급 투표', desc: '익명 투표 가능', group: '학급살이' },
  { id: 'materials', name: '학습 자료', desc: '링크·영상·사진 자료 모음', group: '배움터' },
  { id: 'assign', name: '온라인 과제', desc: '글·링크·사진으로 제출, 도장과 한마디', group: '배움터' },
  { id: 'boards', name: '함께 보드', desc: '패들렛처럼 글·사진 모으기', group: '배움터' },
  { id: 'live', name: '실시간 질문', desc: '워드클라우드, 바로 투표, 한 줄 답', group: '배움터' },
  { id: 'surveys', name: '설문', desc: '여러 문항 설문, 결과 바로 보기', group: '배움터' },
  { id: 'quiz', name: '퀴즈 대회', desc: '선생님이 낸 문제 풀기', group: '배움터' },
  { id: 'album', name: '우리 반 앨범', desc: '사진을 줄여서 드라이브에 보관', group: '배움터' },
  { id: 'goals', name: '나의 목표와 돌아보기', desc: '이달의 목표, 실천, 돌아보기', group: '꿈·성장' },
  { id: 'reading', name: '독서 기록', desc: '읽은 책, 별점, 한 줄 감상', group: '꿈·성장' },
  { id: 'dreams', name: '꿈 카드', desc: '꿈, 까닭, 지금 할 수 있는 일', group: '꿈·성장' },
  { id: 'journal', name: '배움 일기', desc: '하교 전 한 줄', group: '꿈·성장' },
  { id: 'mood', name: '마음 날씨', desc: '학생이 하루 한 번 마음 날씨를 골라요', group: '마음·관계' },
  { id: 'talk', name: '선생님께 할 말', desc: '고민을 알리는 곳 (이름 없이 보내기 가능)', group: '마음·관계' },
  { id: 'friends', name: '교우관계 지도', desc: '긍정 문항 설문, 결과는 선생님만', group: '마음·관계' },
  { id: 'belonging', name: '우리 반 마음 설문 (소속감)', desc: '일주일에 한 번 세 문항', group: '마음·관계' },
  { id: 'conflict', name: '갈등 해결 신청', desc: '다툼이 있을 때 대화 시간 신청', group: '마음·관계' },
  { id: 'praise', name: '칭찬 릴레이·온도계', desc: '친구 칭찬, 선생님 승인 후 공개', group: '마음·관계' },
  { id: 'manitto', name: '마니또', desc: '짝 자동 배정, 공개일에 공개', group: '마음·관계' },
  { id: 'curriculum', name: '교육과정 설계', desc: '시수 편제, 학사일정·행사, 기초·연간시간표, 시수 점검', group: '교육과정' },
  { id: 'progress', name: '진도표', desc: '교과·창체 진도를 붙여넣으면 날짜에 맞게 배치', group: '교육과정' },
  { id: 'autonomy', name: '학교자율시간', desc: '설계 마법사, 시수 확보, 차시 계획, 계획서 출력', group: '교육과정' },
  { id: 'weekly', name: '주간학습안내', desc: '시간표·진도로 자동 작성, 학생·학부모에게 보이기', group: '교육과정' },
  { id: 'evaluation', name: '평가 기록', desc: '수행·단원평가 결과, 교과 학기말 의견', group: '상담·기록' },
  { id: 'records', name: '관찰 누가기록', desc: '선생님만 보기', group: '상담·기록' },
  { id: 'counsel', name: '상담·지원 기록', desc: '학생·학부모 상담, 지원 계획, 보호자 연락, 긍정 행동', group: '상담·기록' },
  { id: 'parent', name: '학부모 화면', desc: '알림장·가정통신문·우리 아이 소식·상담 예약', group: '학부모' }
];
// 처음 설치하면 시간표·급식(인증키 필요)만 빼고 모두 켜져요. 쓰지 않는 기능은 설정에서 끄면 돼요.
var DEFAULT_MODULES = MODULES.filter(function (m) { return m.id !== 'timetable'; }).map(function (m) { return m.id; }).join(',');
var MODULES_VERSION = '4';
// 버전마다 새로 생긴 기능 (예전 버전에서 올라오면 이것만 켜요. 선생님이 끈 기능은 그대로)
var MODULES_NEW_ = { '4': ['curriculum', 'progress', 'autonomy', 'weekly', 'evaluation'] };
// 예전 이름 → 새 이름
var MODULE_ALIAS = { picker: 'tools' };

function parseModules_(raw) {
  var on = (raw === undefined || raw === null || raw === '' ? DEFAULT_MODULES : String(raw)).split(',').map(function (s) { s = s.trim(); return MODULE_ALIAS[s] || s; });
  return MODULES.map(function (m) { return { id: m.id, name: m.name, desc: m.desc, group: m.group, on: on.indexOf(m.id) >= 0 }; });
}

/**
 * 3.0.0 이전에 설치한 반: 새로 생긴 기능과 2단계 기능을 한 번 모두 켜요(선생님이 끈 시간표는 그대로).
 * 담임이 화면을 열 때 한 번만 실행돼요.
 */
function migrateModules_() {
  var info = classInfo_();
  if (String(info.modulesVersion || '') === MODULES_VERSION) return;
  var cur = parseModules_(info.enabledModules).filter(function (m) { return m.on; }).map(function (m) { return m.id; });
  var from = String(info.modulesVersion || '');
  var add = from === '3' ? MODULES_NEW_['4'] : MODULES.map(function (m) { return m.id; }).filter(function (id) { return id !== 'timetable'; });
  add.forEach(function (id) { if (cur.indexOf(id) < 0) cur.push(id); });
  withLock_(function () {
    setKeyValue_(classDb_(), 'classSettings', 'enabledModules', cur.join(','), '켜진 기능');
    setKeyValue_(classDb_(), 'classSettings', 'modulesVersion', MODULES_VERSION, '기능 목록 버전');
  });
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
