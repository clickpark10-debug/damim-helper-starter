"""데이터 구조의 원본이에요. 여기를 고친 뒤 python3 tools/gen_schema.py 를 실행하면
src/schema.gs 와 docs/data-structure.md 가 함께 새로 만들어져요."""

T, N, B, D, DT, L, S = '텍스트', '숫자', '참/거짓', '날짜', '날짜와 시각', '쉼표 목록', '선택'

# (파일, 탭, 단계, 용도, 볼 수 있는 사람, [(열, 뜻, 형식, 예시)])
SPEC = [
  # ---------------- 공통 DB: 총괄 관리자가 만들고 관리, 선생님들은 읽기만 ----------------
  ('common', 'settings', '1', '학교 설정과 최신 버전 정보', '관리자 쓰기, 모든 반 읽기', [
    ('key', '설정 이름', T, 'latestVersion'), ('value', '값', T, '1.1.0'), ('note', '설명', T, '각 반이 비교하는 최신 버전')]),
  ('common', 'schoolEvents', '1', '학교 일정', '관리자 쓰기, 모든 반 읽기', [
    ('date', '날짜', D, '2026-12-02'), ('endDate', '끝나는 날 (하루면 비움)', D, ''), ('title', '제목', T, '현장체험학습'),
    ('grades', '대상 학년', T, 'all 또는 5'), ('showStudents', '학생에게 보이기', B, 'TRUE')]),
  ('common', 'crisisContacts', '2', '위기 신호 대응 안내 (학교 절차와 연락처)', '관리자 쓰기, 모든 반 읽기', [
    ('situation', '상황', T, '마음이 많이 힘들어 보일 때'), ('steps', '학교 절차', T, '담임 확인 → 위클래스 연계'),
    ('contact', '연락처', T, '위클래스 내선 ○○○')]),
  ('common', 'staffNotices', '업무 앱', '교직원 공지와 읽음 확인', '교사', [
    ('title', '제목', T, ''), ('body', '내용', T, ''), ('pinned', '상단 고정', B, 'FALSE'), ('readBy', '읽은 교사', L, '')]),

  # ---------------- 학급 DB: 각 반 담임 소유 ----------------
  ('class', 'classSettings', '1', '우리 반 설정', '담임', [
    ('key', '설정 이름', T, 'enabledModules'), ('value', '값', T, 'board,calendar,submit'), ('note', '설명', T, '켜진 기능')]),
  ('class', 'accounts', '1', '학생 앱 계정 (이름 없음)', '담임 (학생은 로그인할 때만 서버가 확인)', [
    ('studentId', '학생 ID = 로그인 아이디', T, '50207'), ('number', '번호', N, '7'),
    ('nickname', '별명 (2단계 게시판용)', T, ''), ('passwordHash', '비밀번호를 알아볼 수 없게 바꾼 값', T, '(자동)'),
    ('salt', '비밀번호 섞는 값', T, '(자동)'), ('mustChange', '비밀번호 바꿔야 함', B, 'TRUE'),
    ('nameVerified', '첫 로그인 이름 확인 완료', B, 'FALSE'), ('failCount', '연속으로 틀린 횟수', N, '0'),
    ('locked', '잠김', B, 'FALSE'), ('status', '상태', S + ': active / paused / moved', 'active'),
    ('lastLoginAt', '마지막 로그인 (날짜만)', D, ''), ('firstPin', '카드에 적는 처음 비밀번호 (첫 로그인을 마치면 지움)', T, '4821')]),
  ('class', 'notices', '1', '학생 알림판 공지', '담임 작성, 학생 읽기', [
    ('body', '내용', T, '5교시 체육은 강당에서 해요.'), ('startDate', '게시 시작', D, '2026-11-27'),
    ('endDate', '게시 끝', D, '2026-11-27'), ('pinned', '상단 고정', B, 'FALSE')]),
  ('class', 'classEvents', '1', '학급 일정과 마감', '담임 작성, 학생 읽기', [
    ('date', '날짜', D, '2026-11-30'), ('title', '제목', T, '독서록 마감'), ('type', '종류', S + ': class / due', 'due'),
    ('showStudents', '학생에게 보이기', B, 'TRUE'), ('showParents', '학부모에게 보이기 (3단계)', B, 'FALSE')]),
  ('class', 'tasks', '1', '과제·준비물 항목', '담임 작성, 학생 읽기', [
    ('title', '항목 이름', T, '독서록 3권'), ('type', '종류', S + ': homework / supply / reply', 'homework'),
    ('dueDate', '마감일', D, '2026-11-30'), ('archived', '보관함으로 이동', B, 'FALSE')]),
  ('class', 'submissions', '1', '학생별 제출 상태', '담임 (학생은 자기 것만)', [
    ('taskId', '항목 ID', T, 'TAS-1a2b3c4d'), ('studentId', '학생 ID', T, '50207'),
    ('status', '상태', S + ': done / missing / excused', 'done'), ('checkedAt', '확인 시각', DT, ''),
    ('response', '회신 내용 (3단계)', T, '')]),
  ('class', 'roles', '1', '1인 1역 목록', '담임', [
    ('name', '역할 이름', T, '칠판 정리'), ('seats', '인원', N, '2'), ('order', '순서', N, '1'), ('description', '하는 일', T, '')]),
  ('class', 'roleAssignments', '1', '교대 기간별 역할 배정', '담임 (학생은 자기 역할만)', [
    ('startDate', '시작일', D, '2026-11-30'), ('roleId', '역할 ID', T, ''), ('studentId', '학생 ID', T, ''),
    ('substituteId', '대신하는 학생 (결석 때)', T, '')]),
  ('class', 'roleChecks', '1', '"오늘 했어요" 기록', '담임, 본인', [
    ('date', '날짜', D, ''), ('studentId', '학생 ID', T, ''), ('roleId', '역할 ID', T, ''), ('done', '했어요', B, 'TRUE')]),
  ('class', 'talks', '1', '발표자 뽑기 기록', '담임', [
    ('at', '시각', DT, ''), ('studentId', '학생 ID', T, ''), ('subject', '과목 (선택)', T, '')]),
  ('class', 'rules', '2', '우리 반 약속', '학급 전체', [
    ('text', '약속 내용', T, ''), ('status', '상태', S + ': proposed / voting / adopted', 'adopted'), ('proposedBy', '제안한 학생', T, '')]),
  ('class', 'meetingItems', '2', '학급 다모임 안건', '학급 전체', [
    ('meetingDate', '회의 날짜', D, ''), ('title', '안건', T, ''), ('proposedBy', '제안한 학생', T, ''), ('decision', '결정 사항', T, '')]),
  ('class', 'polls', '2', '투표·설문', '학급 전체', [
    ('question', '질문', T, ''), ('options', '선택지 (| 로 구분)', T, '과학관|박물관'), ('anonymous', '익명', B, 'TRUE'), ('closesAt', '마감', DT, ''), ('tally', '익명 투표 결과 (보기별 표 수, 누가 골랐는지는 없음)', T, '[3,5]')]),
  ('class', 'pollVotes', '2', '투표 응답 (익명이면 학생 ID 저장 안 함)', '담임 (결과만 공개)', [
    ('pollId', '투표 ID', T, ''), ('voterId', '투표한 학생 (익명이면 알아볼 수 없게 바꾼 값)', T, ''), ('choice', '선택 (익명 투표는 비움)', T, '')]),
  ('class', 'praises', '2', '칭찬 릴레이·온도계', '학급 전체 (교사 승인 후)', [
    ('fromId', '보낸 학생', T, ''), ('toId', '받은 학생', T, ''), ('text', '칭찬 내용', T, ''), ('approved', '교사 승인', B, 'FALSE')]),
  ('class', 'manitto', '2', '마니또', '담임 (공개일까지 비공개)', [
    ('round', '회차', T, ''), ('giverId', '마니또', T, ''), ('receiverId', '받는 친구', T, ''), ('revealDate', '공개일', D, '')]),
  ('class', 'seating', '2', '자리 배치 결과', '담임, 학생 읽기', [
    ('date', '적용일', D, ''), ('layout', '배치 결과 (JSON)', T, '')]),
  ('class', 'quizzes', '2', '학급 퀴즈', '학급 전체', [
    ('title', '퀴즈 이름', T, ''), ('questions', '문제 (JSON)', T, ''), ('open', '학생에게 열기', B, 'FALSE')]),
  ('class', 'quizAnswers', '2', '퀴즈 답안', '담임 (학생은 자기 점수만)', [
    ('quizId', '퀴즈 ID', T, ''), ('studentId', '학생 ID', T, ''), ('answers', '답 (JSON)', T, ''), ('score', '맞힌 개수', N, '')]),
  ('class', 'books', '2.5', '학급 문고', '학급 전체', [('title', '책 제목', T, ''), ('available', '대출 가능', B, 'TRUE')]),
  ('class', 'bookLoans', '2.5', '학급 문고 대출', '학급 전체', [
    ('bookId', '책 ID', T, ''), ('studentId', '빌린 학생', T, ''), ('loanDate', '빌린 날', D, ''), ('returnDate', '반납한 날', D, '')]),
  ('class', 'posts', '2.5', '작품 게시판 (사진은 줄여서 드라이브에)', '학급 전체 (교사 승인 후)', [
    ('authorId', '올린 학생', T, ''), ('text', '글', T, ''), ('fileId', '사진 (드라이브 파일 ID)', T, ''), ('approved', '교사 승인', B, 'FALSE')]),
  ('class', 'comments', '2.5', '게시물 댓글', '학급 전체', [
    ('postId', '게시물 ID', T, ''), ('authorId', '쓴 학생', T, ''), ('text', '댓글', T, '')]),
  ('class', 'goals', '2.5', '나의 목표와 돌아보기', '본인, 담임', [
    ('studentId', '학생 ID', T, ''), ('month', '달', T, '2026-12'), ('goal', '목표', T, ''), ('reflection', '돌아보기', T, '')]),
  ('class', 'classMoney', '2.5', '학급 화폐 내역', '본인, 담임', [
    ('studentId', '학생 ID', T, ''), ('amount', '금액 (+/-)', N, '10'), ('reason', '이유', T, '1인 1역 완료')]),
  ('class', 'shopItems', '2.5', '학급 가게 물건', '학급 전체', [
    ('name', '이름', T, '자리 바꾸기 쿠폰'), ('price', '가격', N, '50'), ('active', '판매 중', B, 'TRUE')]),
  ('class', 'readingLogs', '2.5', '독서 기록', '본인, 담임 (반 전체 권수만 공개)', [
    ('studentId', '학생 ID', T, ''), ('title', '책 제목', T, ''), ('oneLine', '한 줄 감상', T, ''), ('date', '읽은 날', D, '')]),
  ('class', 'dreamCards', '2.5', '꿈 카드', '본인, 담임', [
    ('studentId', '학생 ID', T, ''), ('term', '학기', T, '2026-2'), ('interests', '관심사', T, ''), ('dream', '장래 희망', T, '')]),
  ('class', 'parents', '3', '학부모 연결', '담임', [
    ('studentId', '연결된 학생', T, ''), ('label', '보호자 호칭', T, '서연 어머니'), ('pinHash', '개인 PIN (암호화)', T, ''), ('joinedAt', '처음 입장', DT, '')]),
  ('class', 'parentReads', '3', '학부모 공지 읽음 확인', '담임', [
    ('noticeId', '공지 ID', T, ''), ('parentId', '학부모 ID', T, ''), ('readAt', '읽은 시각', DT, '')]),
  ('class', 'eventPrep', '3', '체험학습·행사 준비 체크', '담임', [
    ('eventTitle', '행사', T, ''), ('studentId', '학생 ID', T, ''), ('consentReturned', '동의서 회신', B, 'FALSE'),
    ('suppliesReady', '준비물', B, 'FALSE'), ('emergencyContact', '비상 연락처 확인', B, 'FALSE')]),
  ('class', 'counselingSlots', '3', '상담 예약', '담임, 신청한 학부모', [
    ('startAt', '시작', DT, ''), ('endAt', '끝', DT, ''), ('status', '상태', S + ': open / booked / done', 'open'),
    ('studentId', '신청한 학생', T, ''), ('method', '방법', S + ': 대면 / 전화', '대면')]),
  ('class', 'classNews', '3', '학급 소식과 주간 소식지', '담임 작성, 학부모 읽기', [
    ('text', '내용', T, ''), ('fileIds', '사진 (드라이브 파일 ID)', L, ''), ('publishedAt', '올린 날', D, '')]),

  # ---------------- 비공개 DB: 해당 반 담임만 ----------------
  ('private', 'roster', '1', '학생 이름 명단과 보호자 동의', '담임만', [
    ('number', '번호', N, '7'), ('name', '이름', T, '박서연'), ('studentId', '학생 ID (계정 만들면 채워짐)', T, '50207'),
    ('consentBasic', '기본 동의 (앱 사용)', B, 'TRUE'), ('consentCounseling', '상담 기록 동의', B, 'FALSE'),
    ('consentPhoto', '사진·산출물 동의', B, 'FALSE'), ('consentDate', '동의서 받은 날', D, ''), ('memo', '메모', T, '')]),
  ('private', 'observations', '1', '관찰 누가기록', '담임만', [
    ('studentId', '학생 ID', T, ''), ('date', '날짜', D, ''), ('kind', '종류', S + ': praise / observe / watch', 'praise'),
    ('area', '영역', S + ': 학습 / 생활 / 교우관계 / 진로', '생활'), ('text', '내용', T, ''), ('forRecord', '생기부 반영 후보', B, 'FALSE')]),
  ('private', 'loginLog', '2', '학생 로그인 기록 (90일 보관)', '담임만', [
    ('studentId', '학생 ID', T, ''), ('at', '시각', DT, ''), ('result', '결과', S + ': ok / wrong / locked', 'ok')]),
  ('private', 'helpRequests', '2', '선생님께 할 말 (이름 없이 보내기 가능)', '담임만', [
    ('studentId', '보낸 학생 (이름 없이 보내면 비움)', T, ''), ('anonymous', '이름 없이 보냄', B, 'FALSE'),
    ('message', '하고 싶은 말', T, ''), ('status', '처리 상태', S + ': new / seen / scheduled / done', 'new'),
    ('scheduledDate', '상담 날짜', D, ''), ('kind', '종류', S + ': talk / conflict', 'talk')]),
  ('private', 'counselingNotes', '2', '상담 기록 (요약만, 녹음 파일은 올리지 않음)', '담임만 (상담 동의한 학생만)', [
    ('studentId', '학생 ID', T, ''), ('date', '날짜', D, ''), ('requestId', '연결된 신청 (선택)', T, ''),
    ('summary', '주요 내용', T, ''), ('agreements', '합의 사항', T, ''), ('nextCheckDate', '다음 확인 날짜', D, '')]),
  ('private', 'supportPlans', '2', '관심 학생 지원 계획', '담임만', [
    ('studentId', '학생 ID', T, ''), ('goal', '목표', T, ''), ('supports', '지원 내용', T, ''),
    ('checkDate', '점검 날짜', D, ''), ('progress', '변화 기록', T, '')]),
  ('private', 'guardianContacts', '2', '보호자 연락 기록', '담임만', [
    ('studentId', '학생 ID', T, ''), ('date', '날짜', D, ''), ('method', '방법', S + ': 전화 / 문자 / 대면', '전화'), ('content', '내용', T, '')]),
  ('private', 'behaviorGoals', '2', '긍정 행동 목표 (학생마다 하나)', '담임만', [
    ('studentId', '학생 ID', T, ''), ('goal', '목표 행동', T, '수업 시작종에 자리에 앉기'), ('active', '진행 중', B, 'TRUE')]),
  ('private', 'behaviorChecks', '2', '긍정 행동 잘한 날', '담임만', [
    ('goalId', '목표 ID', T, ''), ('date', '날짜', D, ''), ('done', '잘했어요', B, 'TRUE'), ('praise', '칭찬 한마디', T, '')]),
  ('private', 'teacherJournal', '2', '학급 운영 일지', '담임만', [
    ('date', '날짜', D, ''), ('text', '오늘 돌아보기', T, '')]),
  ('private', 'moodChecks', '2', '마음 날씨', '담임만', [
    ('studentId', '학생 ID', T, ''), ('date', '날짜', D, ''), ('weather', '마음 날씨 (1~5)', N, '4'),
    ('reason', '이유', S + ': 친구 / 가족 / 공부 / 몸 / 기타', '친구')]),
  ('private', 'friendSurveys', '2', '교우관계 응답 (긍정 문항만)', '담임만', [
    ('round', '조사 회차', T, ''), ('question', '문항', T, '같이 놀고 싶은 친구'), ('studentId', '응답한 학생', T, ''),
    ('picks', '고른 친구 (최대 3명)', L, '')]),
  ('private', 'belongingSurveys', '2', '주간 소속감 설문', '담임만', [
    ('week', '주차', T, '2026-W48'), ('studentId', '학생 ID', T, ''), ('q1', '학교가 즐거워요 (1~4)', N, '3'),
    ('q2', '도와줄 친구가 있어요 (1~4)', N, '4'), ('q3', '선생님께 말할 수 있어요 (1~4)', N, '4')]),
  ('private', 'conflicts', '2', '갈등 해결 신청', '담임만', [
    ('studentId', '신청한 학생', T, ''), ('withIds', '관련 학생', L, ''), ('text', '상황', T, ''),
    ('status', '처리 상태', S + ': new / scheduled / done', 'new')]),
  ('private', 'journals', '2', '배움 일기', '담임, 본인', [
    ('studentId', '학생 ID', T, ''), ('date', '날짜', D, ''), ('text', '오늘 배운 것 한 줄', T, '')]),
]

FILES = [('common', '공통 DB', '총괄 관리자가 한 번 만들고 관리해요. 모든 반 사본이 읽기만 해요.'),
         ('class', '학급 DB', '각 반 담임 계정에 만들어져요. 학년도마다 새로 만들어요.'),
         ('private', '비공개 DB', '각 반 담임만 읽고 써요. 학생 이름과 민감한 기록은 여기에만 있어요.')]
