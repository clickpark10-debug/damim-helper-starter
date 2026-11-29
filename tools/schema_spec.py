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
    ('grades', '대상 학년', T, 'all 또는 5'), ('showStudents', '학생에게 보이기', B, 'TRUE'),
    ('periods', '행사 교시 (숫자면 1교시부터 그만큼, "1-4" 나 "3,5" 도 돼요. 단축·연장은 그날 전체 교시 수)', T, '1-4'),
    ('subjectMap', '행사 시간을 어느 과목 시수로 칠지 (JSON)', T, '{"창체":2,"체육":2}'),
    ('kind', '종류 (event 행사 / short 단축 수업 / long 연장 수업 / 비우면 일정만)', S + ': event / short / long', 'event'),
    ('classes', '대상 반 (비우면 그 학년 모든 반)', T, '1,3')]),
  # ---------------- 3.1: 교육과정 (학교 공통) ----------------
  ('common', 'schoolCalendar', '3', '학사일정·휴업일·공휴일 (교육과정 담당자)', '담당자 쓰기, 모든 반 읽기', [
    ('startDate', '날짜 (기간이면 시작일)', D, '2026-07-21'), ('endDate', '끝나는 날 (하루면 비움)', D, ''),
    ('kind', '종류', S + ': term1Start / summerStart / summerEnd / term2Start / winterStart / winterEnd / springStart / springEnd / entrance / graduation / closing / schoolHoliday / publicHoliday / noClass', 'summerStart'),
    ('name', '이름', T, '여름방학'), ('grades', '대상 학년 (비우면 전 학년)', T, '')]),
  ('common', 'schoolHours', '3', '학년별 학교 기준 시수 (연간)', '담당자 쓰기, 모든 반 읽기', [
    ('grade', '학년', N, '4'), ('subject', '과목 (창체 영역은 "창체/자율·자치활동")', T, '국어'), ('hours', '연간 시수', N, '204'),
    ('term1', '1학기', N, '102'), ('term2', '2학기', N, '102'), ('note', '메모', T, '')]),
  ('common', 'schoolBell', '3', '일과 시간 (0 = 아침 활동)', '담당자 쓰기, 모든 반 읽기', [
    ('period', '교시', N, '1'), ('start', '시작', T, '09:00'), ('end', '끝', T, '09:40')]),
  ('common', 'specialRooms', '3', '전담·특별실 배정', '담당자 쓰기, 모든 반 읽기', [
    ('grade', '학년', N, '4'), ('classNo', '반', N, '1'), ('term', '학기 (비우면 두 학기)', T, '1'), ('day', '요일 (1=월 … 6=토)', N, '2'),
    ('period', '교시', N, '3'), ('subject', '과목', T, '영어'), ('place', '장소', T, '영어실'), ('teacher', '전담 선생님', T, '')]),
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
    ('showStudents', '학생에게 보이기', B, 'TRUE'), ('showParents', '학부모에게 보이기 (3단계)', B, 'FALSE'),
    ('periods', '우리 반 행사 교시 (3.1 교육과정)', T, '1-4'), ('subjectMap', '행사 시간을 칠 과목 (JSON)', T, '{"창체":4}'),
    ('evKind', '행사 종류 (event / short / long / 비우면 일정만)', S + ': event / short / long', '')]),
  # ---------------- 3.1: 교육과정 (우리 반) ----------------
  ('class', 'courseHours', '3', '우리 반에서 바꾼 시수 (없으면 학교 기준)', '담임', [
    ('subject', '과목', T, '국어'), ('base', '바꿀 때의 학교 기준', N, '204'), ('planned', '우리 반 편성', N, '204'),
    ('term1', '1학기', N, '102'), ('term2', '2학기', N, '102'), ('note', '메모', T, '')]),
  ('class', 'classCalendar', '3', '우리 반 학사일정 (학교 일정에 더하기·빼기)', '담임', [
    ('startDate', '날짜', D, '2026-05-01'), ('endDate', '끝나는 날', D, ''), ('kind', '종류 (schoolCalendar 와 같음, 학교 행사 빼기는 hideEvent)', T, 'schoolHoliday'),
    ('name', '이름', T, ''), ('action', '더하기·빼기', S + ': add / remove', 'add'), ('refId', '뺄 학교 일정·행사 id', T, '')]),
  ('class', 'baseTimetable', '3', '기초시간표 (학기별)', '담임', [
    ('term', '학기', N, '1'), ('day', '요일 (1=월 … 6=토)', N, '1'), ('period', '교시', N, '1'), ('subject', '과목', T, '국어'), ('place', '장소', T, '')]),
  ('class', 'annualSlots', '3', '연간시간표 (날짜·교시마다 한 줄)', '담임', [
    ('date', '날짜 (글자 yyyy-MM-dd)', T, '2026-03-03'), ('period', '교시', N, '1'), ('subject', '과목', T, '국어'),
    ('kind', '종류', S + ': base / changed / event / short / added / autonomy', 'base'), ('eventId', '행사 id', T, ''),
    ('memo', '메모', T, ''), ('autonomyId', '학교자율시간 id', T, '')]),
  ('class', 'tasks', '1', '과제·준비물 항목', '담임 작성, 학생 읽기', [
    ('title', '항목 이름', T, '독서록 3권'), ('type', '종류', S + ': homework / supply / reply', 'homework'),
    ('dueDate', '마감일', D, '2026-11-30'), ('archived', '보관함으로 이동', B, 'FALSE')]),
  ('class', 'submissions', '1', '학생별 제출 상태', '담임 (학생은 자기 것만)', [
    ('taskId', '항목 ID', T, 'TAS-1a2b3c4d'), ('studentId', '학생 ID', T, '50207'),
    ('status', '상태', S + ': done / missing / excused', 'done'), ('checkedAt', '확인 시각', DT, ''),
    ('response', '회신 내용 (3단계)', T, ''), ('selfChecked', '학생이 "챙겼어요" 누름', B, 'FALSE')]),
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
  # ---------------- 3.0: 오늘(홈) ----------------
  ('class', 'notes', '3', '알림장 (날짜별, 학생·학부모가 봐요)', '담임 작성, 학생·학부모 읽기', [
    ('date', '날짜', D, '2026-12-01'), ('body', '알림장 내용 (줄마다 한 가지)', T, '수학 익힘 12쪽\n줄넘기 챙기기'),
    ('forParents', '학부모에게도 보이기', B, 'TRUE')]),
  ('class', 'noteReads', '3', '알림장 확인 (학생 "확인했어요", 학부모 읽음)', '담임', [
    ('noteId', '알림장 ID', T, ''), ('who', '확인한 사람 (학생 ID, 학부모는 p:학생 ID)', T, '50207'), ('readAt', '확인 시각', DT, '')]),
  ('class', 'links', '3', '자주 쓰는 사이트 바로가기', '담임 작성', [
    ('title', '이름', T, '수학 코스웨어'), ('url', '주소', T, 'https://'), ('audience', '보이는 곳', S + ': teacher / student / all', 'all'),
    ('order', '순서', N, '1')]),

  # ---------------- 3.0: 학급살이 ----------------
  ('class', 'groups', '3', '모둠', '담임 (학생은 자기 모둠만)', [
    ('name', '모둠 이름', T, '1모둠'), ('members', '모둠원 학생 ID', L, '40101,40102'), ('color', '색', T, '#3A43A6'),
    ('active', '지금 쓰는 모둠', B, 'TRUE'), ('setName', '모둠 묶음 이름', T, '12월 모둠')]),
  ('class', 'groupPoints', '3', '모둠 점수 내역', '담임, 학급 전체 (합계)', [
    ('groupId', '모둠 ID', T, ''), ('amount', '점수 (+/-)', N, '1'), ('reason', '이유', T, '정리 정돈'), ('date', '날짜', D, ''),
    ('period', '몇 번째 판 (새로 시작할 때마다 1씩 늘어요)', N, '1')]),
  ('class', 'classMoney', '3', '학급 화폐 내역 (통장)', '본인, 담임', [
    ('studentId', '학생 ID', T, ''), ('amount', '금액 (+/-)', N, '10'), ('reason', '이유', T, '1인 1역 완료'),
    ('kind', '종류', S + ': give / role / salary / group / shop / fine / etc', 'give'), ('date', '날짜', D, ''),
    ('ref', '두 번 주지 않게 하는 표시 (자동)', T, 'salary:2026-11:40101')]),
  ('class', 'shopItems', '3', '학급 가게 물건', '학급 전체', [
    ('name', '이름', T, '자리 바꾸기 쿠폰'), ('price', '가격', N, '50'), ('stock', '남은 개수 (-1은 무제한)', N, '-1'),
    ('description', '설명', T, ''), ('active', '판매 중', B, 'TRUE')]),
  ('class', 'shopOrders', '3', '가게 구매 신청', '본인, 담임', [
    ('itemId', '물건 ID', T, ''), ('studentId', '학생 ID', T, ''), ('price', '산 가격', N, '50'),
    ('status', '상태', S + ': requested / approved / rejected / used / canceled', 'requested'),
    ('itemName', '물건 이름 (신청할 때)', T, '자리 바꾸기 쿠폰'), ('decidedAt', '선생님이 정한 시각', DT, '')]),

  # ---------------- 3.0: 배움터 ----------------
  ('class', 'materials', '3', '학습 자료 (링크·영상·사진·글)', '담임 작성, 학생 읽기', [
    ('title', '제목', T, '물의 순환 영상'), ('body', '설명', T, ''),
    ('links', '링크 목록 (JSON [{title, url}])', T, '[{"title":"","url":"https://youtu.be/..."}]'),
    ('fileId', '사진 (드라이브 파일 ID)', T, ''), ('thumbId', '작은 사진 (드라이브 파일 ID)', T, ''),
    ('subject', '과목', T, '과학'), ('targetDate', '쓰는 날', D, ''), ('pinned', '맨 위에 고정', B, 'FALSE'),
    ('visible', '학생에게 보이기', B, 'TRUE')]),
  ('class', 'assignments', '3', '온라인 과제 (제출 받기)', '담임 작성, 학생 읽기', [
    ('title', '과제 이름', T, ''), ('body', '설명', T, ''), ('dueDate', '마감일', D, ''),
    ('submitType', '제출 방법', S + ': text / photo / both', 'both'),
    ('open', '제출 받는 중', B, 'TRUE'), ('taskId', '연결된 과제·준비물 체크 항목 (선택)', T, '')]),
  ('class', 'assignmentSubs', '3', '과제 제출물', '본인, 담임', [
    ('assignmentId', '과제 ID', T, ''), ('studentId', '학생 ID', T, ''), ('text', '글', T, ''),
    ('fileIds', '사진 (드라이브 파일 ID)', L, ''), ('thumbIds', '작은 사진 (드라이브 파일 ID)', L, ''),
    ('status', '상태', S + ': submitted / returned / checked', 'submitted'),
    ('feedback', '선생님 한마디', T, ''), ('stamp', '도장', T, '참 잘했어요'), ('submittedAt', '낸 시각', DT, ''),
    ('late', '마감 뒤에 냄', B, 'FALSE')]),
  ('class', 'boards', '3', '함께 보드 (패들렛처럼)', '담임 작성, 학급 전체', [
    ('title', '보드 이름', T, ''), ('prompt', '안내 질문', T, ''), ('open', '글 받는 중', B, 'TRUE'),
    ('needApproval', '선생님 확인 뒤 공개', B, 'FALSE'), ('authorMode', '친구에게 보이는 이름', S + ': number / anon', 'number'),
    ('allowLikes', '좋아요 허용', B, 'TRUE'), ('layout', '모양', S + ': wall / columns', 'wall'),
    ('columns', '칸 이름 (| 로 구분, columns 모양일 때)', T, '알게 된 점|궁금한 점')]),
  ('class', 'boardPosts', '3', '함께 보드 글', '학급 전체 (확인 뒤, 이름 대신 번호나 익명)', [
    ('boardId', '보드 ID', T, ''), ('authorId', '쓴 학생 (선생님은 teacher)', T, ''), ('text', '글', T, ''),
    ('fileId', '사진 (드라이브 파일 ID)', T, ''), ('thumbId', '작은 사진 (드라이브 파일 ID)', T, ''),
    ('approved', '공개됨', B, 'TRUE'), ('hidden', '선생님이 가림', B, 'FALSE'),
    ('likes', '좋아요 누른 학생 (서버만 봐요)', L, ''), ('color', '카드 색', T, 'yellow'), ('column', '칸 번호 (0부터)', N, '0')]),
  ('class', 'liveQuestions', '3', '실시간 질문 (워드클라우드·투표·척도)', '담임 작성, 학급 전체', [
    ('question', '질문', T, ''), ('kind', '종류', S + ': word / choice / scale', 'word'), ('options', '선택지 (| 로 구분)', T, ''),
    ('scaleMax', '척도 끝 (3~10)', N, '5'), ('open', '답 받는 중 (한 번에 하나)', B, 'FALSE'), ('anonymous', '이름 없이', B, 'TRUE')]),
  ('class', 'liveAnswers', '3', '실시간 질문 답', '담임 (화면에는 모아서)', [
    ('questionId', '질문 ID', T, ''), ('studentId', '학생 ID (이름 없이면 알아볼 수 없게 바꾼 값)', T, ''), ('text', '답', T, '')]),
  ('class', 'surveys', '3', '설문 (여러 문항)', '담임 작성, 학생·학부모 응답', [
    ('title', '설문 이름', T, ''), ('intro', '안내 글', T, ''), ('questions', '문항 (JSON)', T, ''), ('anonymous', '이름 없이', B, 'FALSE'),
    ('open', '받는 중', B, 'FALSE'), ('closesAt', '마감', D, ''), ('forStudents', '학생 설문', B, 'TRUE'), ('forParents', '학부모 설문', B, 'FALSE')]),
  ('class', 'surveyResponses', '3', '설문 응답', '담임', [
    ('surveyId', '설문 ID', T, ''), ('respondentId', '응답한 사람 (학생 ID, 학부모는 p:학생 ID, 이름 없이면 알아볼 수 없게 바꾼 값)', T, ''),
    ('answers', '답 (JSON)', T, '')]),
  ('class', 'album', '3', '우리 반 앨범 (사진은 줄여서 드라이브에)', '담임 올림, 학생·학부모 보기', [
    ('albumName', '앨범 이름', T, '12월 학예회'), ('caption', '설명', T, ''), ('fileId', '사진 (드라이브 파일 ID)', T, ''),
    ('thumbId', '작은 사진 (드라이브 파일 ID)', T, ''), ('date', '찍은 날', D, ''),
    ('audience', '보이는 사람', S + ': teacher / students / parents / all', 'students')]),

  # ---------------- 3.0: 꿈·성장 ----------------
  ('class', 'goals', '3', '나의 목표와 돌아보기', '본인, 담임', [
    ('studentId', '학생 ID', T, ''), ('period', '기간 (주·달·학기)', T, '2026-12'), ('goal', '목표', T, ''), ('steps', '작은 실천 (JSON, 3개까지)', T, '[{"t":"줄넘기 50번","d":true}]'),
    ('status', '상태', S + ': doing / done / retry', 'doing'), ('reflection', '돌아보기', T, ''), ('teacherComment', '선생님 응원', T, ''),
    ('periodType', '기간 종류', S + ': week / month / term', 'month'), ('rating', '스스로 평가 (1~3)', N, '3'), ('stamp', '선생님 도장', T, '참 잘했어요')]),
  ('class', 'readingLogs', '3', '독서 기록', '본인, 담임 (반 전체는 권수만)', [
    ('studentId', '학생 ID', T, ''), ('title', '책 제목', T, ''), ('author', '지은이', T, ''), ('date', '다 읽은 날', D, ''),
    ('rating', '별점 (1~5)', N, '4'), ('oneLine', '한 줄 감상', T, ''), ('teacherComment', '선생님 한마디', T, '')]),
  ('class', 'dreamCards', '3', '꿈 카드', '본인, 담임', [
    ('studentId', '학생 ID', T, ''), ('term', '학기', T, '2026-2'), ('dream', '꿈 (되고 싶은 사람)', T, ''), ('why', '그 꿈을 가진 까닭', T, ''),
    ('likes', '좋아하는 것·잘하는 것', T, ''), ('nowDo', '지금 할 수 있는 일', T, ''), ('roleModel', '닮고 싶은 사람', T, ''),
    ('teacherComment', '선생님 응원', T, '')]),

  # ---------------- 3.0: 학부모 ----------------
  ('class', 'parents', '3', '학부모 연결 (자녀 1명당 1줄)', '담임', [
    ('studentId', '연결된 학생', T, ''), ('label', '보호자 호칭', T, '어머니'), ('codeHash', '학부모 코드 (알아볼 수 없게 바꾼 값)', T, ''),
    ('salt', '섞는 값', T, ''), ('status', '상태', S + ': active / paused', 'active'), ('lastLoginAt', '마지막 접속 (날짜만)', D, ''),
    ('failCount', '틀린 횟수 (5번이면 잠김)', N, '0')]),
  ('class', 'letters', '3', '가정통신문과 회신', '담임 작성, 학부모 읽기', [
    ('title', '제목', T, ''), ('body', '내용', T, ''), ('link', '첨부 링크', T, ''), ('needsReply', '회신 받기', B, 'FALSE'),
    ('replyOptions', '회신 선택지 (| 로 구분)', T, '참석|불참'), ('dueDate', '회신 마감', D, '')]),
  ('class', 'letterReplies', '3', '가정통신문 읽음·회신', '담임', [
    ('letterId', '통신문 ID', T, ''), ('studentId', '학생 ID', T, ''), ('choice', '고른 답', T, ''), ('comment', '남긴 말', T, ''),
    ('readAt', '읽은 시각', DT, '')]),
  ('class', 'counselingSlots', '3', '상담 예약', '담임, 신청한 학부모', [
    ('date', '날짜', D, ''), ('time', '시간', T, '15:00'), ('minutes', '길이 (분)', N, '20'), ('status', '상태', S + ': open / booked / done / closed', 'open'),
    ('studentId', '신청한 학생', T, ''), ('method', '방법', S + ': 대면 / 전화 / 화상', '대면'), ('topic', '나누고 싶은 이야기', T, ''),
    ('noteId', '연결된 상담 기록 (비공개 DB)', T, '')]),

  # ---------------- 3.1: 진도표·주간학습안내 (E) ----------------
  ('class', 'progress', '3', '교과·창체 진도표 (한 줄 = 한 차시, 연간시간표 칸에 차례로 배치)', '담임', [
    ('subject', '과목 (창체는 영역 이름)', T, '국어'), ('term', '학기', N, '1'), ('seq', '순서', N, '1'),
    ('unit', '단원', T, '1. 깊이 있게 읽어요'), ('content', '학습 내용 (차시)', T, '인물의 관계를 파악하는 방법 알기'),
    ('pages', '쪽수', T, '38~41'), ('standards', '성취기준', T, '[4국02-01]'), ('keyword', '주제어 (쉼표로 여러 개)', T, '인성 교육'),
    ('fixedDate', '날짜·진도 고정 날짜', D, ''), ('fixedPeriod', '날짜·진도 고정 교시', N, ''), ('note', '비고', T, ''),
    ('reason', '재구성 이유', T, '단원 순서 바꿈 (계절에 맞춤)'), ('groupTheme', '주제 통합 대주제', T, '우리 고장'),
    ('skip', '재구성으로 뺀 차시 (배치하지 않음)', B, 'FALSE')]),
  ('class', 'weeklyNotes', '3', '주간학습안내 (주마다 한 줄)', '담임 작성, 보이기를 켜면 학생·학부모 읽기', [
    ('weekStart', '주 시작 (월요일)', D, '2026-11-30'), ('morning', '요일별 아침활동 (JSON {"1":"독서"})', T, ''),
    ('notice', '알림', T, ''), ('materials', '준비물', T, ''), ('homework', '숙제', T, ''),
    ('published', '학생·학부모에게 보이기', B, 'FALSE'), ('schoolNotice', '학교·학년 알림', T, ''),
    ('cells', '수업 없는 칸에 적은 말 (JSON {"날짜|교시":"글"})', T, '')]),

  # ---------------- 3.1: 학교자율시간·평가 (F) ----------------
  ('class', 'autonomyCourses', '3', '학교자율시간 과목·활동 (설계 마법사)', '담임', [
    ('name', '과목·활동 이름', T, '우리 고장 생태 탐구'), ('type', '유형', S + ': subject / activity / imported', 'activity'),
    ('grade', '학년', N, '4'), ('hours1', '1학기 시수', N, '0'), ('hours2', '2학기 시수', N, '29'),
    ('mode', '운영 방식', S + ': weekly / intensive', 'weekly'), ('weekly', '매주 시간 수 (매주 운영일 때)', N, '2'),
    ('status', '상태', S + ': plan / approval / running / done', 'plan'), ('related', '편성 교과(군)', T, '사회'),
    ('abbr', '성취기준 코드 약칭', T, '생태'), ('purpose', '목적·필요성 (JSON)', T, ''), ('contents', '내용 체계 (JSON)', T, ''),
    ('standards', '성취기준 (JSON)', T, ''), ('evalPlan', '평가 계획 (JSON)', T, ''), ('approval', '승인·심의 정보 (JSON)', T, ''),
    ('checklist', '자체 검토 체크 (JSON)', T, ''), ('placement', '연간시간표에 넣은 칸 (JSON, 되돌리기용)', T, ''), ('note', '메모', T, '')]),
  ('class', 'autonomyLessons', '3', '학교자율시간 차시별 계획', '담임', [
    ('courseId', '과목·활동 ID', T, ''), ('seq', '차시', N, '1'), ('topic', '주제', T, '우리 고장 생태 지도 그리기'),
    ('activity', '활동', T, ''), ('standards', '관련 성취기준 코드 (쉼표)', T, '[4사생태01-01]'), ('evaluate', '평가 차시', B, 'FALSE'),
    ('term', '학기', N, '2'), ('date', '배치된 날짜', D, ''), ('period', '배치된 교시', N, '')]),
  ('class', 'autonomySources', '3', '학교자율시간 시수 확보 (줄인 교과·창체)', '담임', [
    ('courseId', '과목·활동 ID', T, ''), ('subject', '줄인 교과·창체', T, '사회'), ('term', '학기', N, '2'), ('hours', '줄인 시간', N, '8'),
    ('note', '까닭 (성취기준 이수 확인)', T, '')]),
  ('class', 'evalPlans', '3', '평가 계획 (수행평가·단원평가)', '담임', [
    ('subject', '과목', T, '국어'), ('term', '학기', N, '1'), ('unit', '단원·영역', T, ''), ('standard', '성취기준', T, '[4국01-01] ...'),
    ('element', '평가 요소', T, ''), ('method', '평가 방법', T, '관찰'), ('timing', '평가 시기', T, '4월 2주'),
    ('high', '잘함 기준', T, ''), ('mid', '보통 기준', T, ''), ('low', '노력 요함 기준', T, ''),
    ('kind', '종류', S + ': perf / unit', 'perf'), ('maxScore', '만점 (단원평가)', N, '100'), ('autonomyId', '학교자율시간 과목 ID', T, ''),
    ('order', '순서', N, '1')]),

  # ---------------- 비공개 DB: 해당 반 담임만 ----------------
  ('private', 'parentCodes', '3', '학부모 코드 (카드 인쇄용)', '담임만', [
    ('studentId', '학생 ID', T, ''), ('code', '학부모 코드', T, 'K7M2Q9')]),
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
    ('summary', '주요 내용', T, ''), ('agreements', '합의 사항', T, ''), ('nextCheckDate', '다음 확인 날짜', D, ''),
    ('target', '상담한 사람', S + ': student / parent', 'student'), ('method', '방법', S + ': 대면 / 전화 / 화상 / 문자', '대면')]),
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
  ('private', 'evalResults', '3', '평가 결과 (학생별)', '담임만', [
    ('planId', '평가 계획 ID', T, ''), ('studentId', '학생 ID', T, ''), ('level', '수준', S + ': high / mid / low', 'high'),
    ('score', '점수 (단원평가)', N, ''), ('note', '짧은 메모', T, '')]),
  ('private', 'termComments', '3', '교과 학기말 의견 (NEIS 붙여넣기용)', '담임만', [
    ('studentId', '학생 ID', T, ''), ('subject', '과목', T, '국어'), ('term', '학기', N, '1'), ('text', '의견', T, '')]),
]

FILES = [('common', '공통 DB', '총괄 관리자가 한 번 만들고 관리해요. 모든 반 사본이 읽기만 해요.'),
         ('class', '학급 DB', '각 반 담임 계정에 만들어져요. 학년도마다 새로 만들어요.'),
         ('private', '비공개 DB', '각 반 담임만 읽고 써요. 학생 이름과 민감한 기록은 여기에만 있어요.')]
