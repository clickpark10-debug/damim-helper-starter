/**
 * 담임 도우미 - 데이터 구조 (자동 생성: tools/gen_schema.py)
 * 모든 탭의 앞에는 id, createdAt, createdBy 열이 자동으로 붙어요.
 */
var SCHEMA = {
 "common": {
  "settings": [
   "key",
   "value",
   "note"
  ],
  "schoolEvents": [
   "date",
   "endDate",
   "title",
   "grades",
   "showStudents",
   "periods",
   "subjectMap",
   "kind",
   "classes"
  ],
  "schoolCalendar": [
   "startDate",
   "endDate",
   "kind",
   "name",
   "grades"
  ],
  "schoolHours": [
   "grade",
   "subject",
   "hours",
   "term1",
   "term2",
   "note"
  ],
  "schoolBell": [
   "period",
   "start",
   "end"
  ],
  "specialRooms": [
   "grade",
   "classNo",
   "term",
   "day",
   "period",
   "subject",
   "place",
   "teacher"
  ],
  "crisisContacts": [
   "situation",
   "steps",
   "contact"
  ],
  "staffNotices": [
   "title",
   "body",
   "pinned",
   "readBy"
  ]
 },
 "class": {
  "classSettings": [
   "key",
   "value",
   "note"
  ],
  "accounts": [
   "studentId",
   "number",
   "nickname",
   "passwordHash",
   "salt",
   "mustChange",
   "nameVerified",
   "failCount",
   "locked",
   "status",
   "lastLoginAt",
   "firstPin"
  ],
  "notices": [
   "body",
   "startDate",
   "endDate",
   "pinned"
  ],
  "classEvents": [
   "date",
   "title",
   "type",
   "showStudents",
   "showParents",
   "periods",
   "subjectMap",
   "evKind"
  ],
  "courseHours": [
   "subject",
   "base",
   "planned",
   "term1",
   "term2",
   "note"
  ],
  "classCalendar": [
   "startDate",
   "endDate",
   "kind",
   "name",
   "action",
   "refId"
  ],
  "baseTimetable": [
   "term",
   "day",
   "period",
   "subject",
   "place"
  ],
  "annualSlots": [
   "date",
   "period",
   "subject",
   "kind",
   "eventId",
   "memo",
   "autonomyId"
  ],
  "tasks": [
   "title",
   "type",
   "dueDate",
   "archived"
  ],
  "submissions": [
   "taskId",
   "studentId",
   "status",
   "checkedAt",
   "response",
   "selfChecked"
  ],
  "roles": [
   "name",
   "seats",
   "order",
   "description"
  ],
  "roleAssignments": [
   "startDate",
   "roleId",
   "studentId",
   "substituteId"
  ],
  "roleChecks": [
   "date",
   "studentId",
   "roleId",
   "done"
  ],
  "talks": [
   "at",
   "studentId",
   "subject"
  ],
  "rules": [
   "text",
   "status",
   "proposedBy"
  ],
  "meetingItems": [
   "meetingDate",
   "title",
   "proposedBy",
   "decision"
  ],
  "polls": [
   "question",
   "options",
   "anonymous",
   "closesAt",
   "tally"
  ],
  "pollVotes": [
   "pollId",
   "voterId",
   "choice"
  ],
  "praises": [
   "fromId",
   "toId",
   "text",
   "approved"
  ],
  "manitto": [
   "round",
   "giverId",
   "receiverId",
   "revealDate"
  ],
  "seating": [
   "date",
   "layout"
  ],
  "quizzes": [
   "title",
   "questions",
   "open"
  ],
  "quizAnswers": [
   "quizId",
   "studentId",
   "answers",
   "score"
  ],
  "notes": [
   "date",
   "body",
   "forParents"
  ],
  "noteReads": [
   "noteId",
   "who",
   "readAt"
  ],
  "links": [
   "title",
   "url",
   "audience",
   "order"
  ],
  "groups": [
   "name",
   "members",
   "color",
   "active",
   "setName"
  ],
  "groupPoints": [
   "groupId",
   "amount",
   "reason",
   "date",
   "period"
  ],
  "classMoney": [
   "studentId",
   "amount",
   "reason",
   "kind",
   "date",
   "ref"
  ],
  "shopItems": [
   "name",
   "price",
   "stock",
   "description",
   "active"
  ],
  "shopOrders": [
   "itemId",
   "studentId",
   "price",
   "status",
   "itemName",
   "decidedAt"
  ],
  "materials": [
   "title",
   "body",
   "links",
   "fileId",
   "thumbId",
   "subject",
   "targetDate",
   "pinned",
   "visible"
  ],
  "assignments": [
   "title",
   "body",
   "dueDate",
   "submitType",
   "open",
   "taskId"
  ],
  "assignmentSubs": [
   "assignmentId",
   "studentId",
   "text",
   "fileIds",
   "thumbIds",
   "status",
   "feedback",
   "stamp",
   "submittedAt",
   "late"
  ],
  "boards": [
   "title",
   "prompt",
   "open",
   "needApproval",
   "authorMode",
   "allowLikes",
   "layout",
   "columns"
  ],
  "boardPosts": [
   "boardId",
   "authorId",
   "text",
   "fileId",
   "thumbId",
   "approved",
   "hidden",
   "likes",
   "color",
   "column"
  ],
  "liveQuestions": [
   "question",
   "kind",
   "options",
   "scaleMax",
   "open",
   "anonymous"
  ],
  "liveAnswers": [
   "questionId",
   "studentId",
   "text"
  ],
  "surveys": [
   "title",
   "intro",
   "questions",
   "anonymous",
   "open",
   "closesAt",
   "forStudents",
   "forParents"
  ],
  "surveyResponses": [
   "surveyId",
   "respondentId",
   "answers"
  ],
  "album": [
   "albumName",
   "caption",
   "fileId",
   "thumbId",
   "date",
   "audience"
  ],
  "goals": [
   "studentId",
   "period",
   "goal",
   "steps",
   "status",
   "reflection",
   "teacherComment",
   "periodType",
   "rating",
   "stamp"
  ],
  "readingLogs": [
   "studentId",
   "title",
   "author",
   "date",
   "rating",
   "oneLine",
   "teacherComment"
  ],
  "dreamCards": [
   "studentId",
   "term",
   "dream",
   "why",
   "likes",
   "nowDo",
   "roleModel",
   "teacherComment"
  ],
  "parents": [
   "studentId",
   "label",
   "codeHash",
   "salt",
   "status",
   "lastLoginAt",
   "failCount"
  ],
  "letters": [
   "title",
   "body",
   "link",
   "needsReply",
   "replyOptions",
   "dueDate"
  ],
  "letterReplies": [
   "letterId",
   "studentId",
   "choice",
   "comment",
   "readAt"
  ],
  "counselingSlots": [
   "date",
   "time",
   "minutes",
   "status",
   "studentId",
   "method",
   "topic",
   "noteId"
  ],
  "progress": [
   "subject",
   "term",
   "seq",
   "unit",
   "content",
   "pages",
   "standards",
   "keyword",
   "fixedDate",
   "fixedPeriod",
   "note",
   "reason",
   "groupTheme",
   "skip"
  ],
  "weeklyNotes": [
   "weekStart",
   "morning",
   "notice",
   "materials",
   "homework",
   "published",
   "schoolNotice",
   "cells"
  ],
  "autonomyCourses": [
   "name",
   "type",
   "grade",
   "hours1",
   "hours2",
   "mode",
   "weekly",
   "status",
   "related",
   "abbr",
   "purpose",
   "contents",
   "standards",
   "evalPlan",
   "approval",
   "checklist",
   "placement",
   "note"
  ],
  "autonomyLessons": [
   "courseId",
   "seq",
   "topic",
   "activity",
   "standards",
   "evaluate",
   "term",
   "date",
   "period"
  ],
  "autonomySources": [
   "courseId",
   "subject",
   "term",
   "hours",
   "note"
  ],
  "evalPlans": [
   "subject",
   "term",
   "unit",
   "standard",
   "element",
   "method",
   "timing",
   "high",
   "mid",
   "low",
   "kind",
   "maxScore",
   "autonomyId",
   "order"
  ]
 },
 "private": {
  "parentCodes": [
   "studentId",
   "code"
  ],
  "roster": [
   "number",
   "name",
   "studentId",
   "consentBasic",
   "consentCounseling",
   "consentPhoto",
   "consentDate",
   "memo"
  ],
  "observations": [
   "studentId",
   "date",
   "kind",
   "area",
   "text",
   "forRecord"
  ],
  "loginLog": [
   "studentId",
   "at",
   "result"
  ],
  "helpRequests": [
   "studentId",
   "anonymous",
   "message",
   "status",
   "scheduledDate",
   "kind"
  ],
  "counselingNotes": [
   "studentId",
   "date",
   "requestId",
   "summary",
   "agreements",
   "nextCheckDate",
   "target",
   "method"
  ],
  "supportPlans": [
   "studentId",
   "goal",
   "supports",
   "checkDate",
   "progress"
  ],
  "guardianContacts": [
   "studentId",
   "date",
   "method",
   "content"
  ],
  "behaviorGoals": [
   "studentId",
   "goal",
   "active"
  ],
  "behaviorChecks": [
   "goalId",
   "date",
   "done",
   "praise"
  ],
  "teacherJournal": [
   "date",
   "text"
  ],
  "moodChecks": [
   "studentId",
   "date",
   "weather",
   "reason"
  ],
  "friendSurveys": [
   "round",
   "question",
   "studentId",
   "picks"
  ],
  "belongingSurveys": [
   "week",
   "studentId",
   "q1",
   "q2",
   "q3"
  ],
  "conflicts": [
   "studentId",
   "withIds",
   "text",
   "status"
  ],
  "journals": [
   "studentId",
   "date",
   "text"
  ],
  "evalResults": [
   "planId",
   "studentId",
   "level",
   "score",
   "note"
  ],
  "termComments": [
   "studentId",
   "subject",
   "term",
   "text"
  ]
 }
};

// 아직 쓰지 않는 탭 (2.5·3단계, 탭 색을 회색으로 표시)
var LATER_TABS = ["staffNotices"];

// 글자가 아닌 열 (숫자, 참/거짓, 날짜). 나머지 열은 모두 "일반 텍스트" 형식으로 둬요.
var NONTEXT_COLS = {"settings": ["createdAt"], "schoolEvents": ["createdAt", "date", "endDate", "showStudents"], "schoolCalendar": ["createdAt", "startDate", "endDate"], "schoolHours": ["createdAt", "grade", "hours", "term1", "term2"], "schoolBell": ["createdAt", "period"], "specialRooms": ["createdAt", "grade", "classNo", "day", "period"], "crisisContacts": ["createdAt"], "staffNotices": ["createdAt", "pinned"], "classSettings": ["createdAt"], "accounts": ["createdAt", "number", "mustChange", "nameVerified", "failCount", "locked", "lastLoginAt"], "notices": ["createdAt", "startDate", "endDate", "pinned"], "classEvents": ["createdAt", "date", "showStudents", "showParents"], "courseHours": ["createdAt", "base", "planned", "term1", "term2"], "classCalendar": ["createdAt", "startDate", "endDate"], "baseTimetable": ["createdAt", "term", "day", "period"], "annualSlots": ["createdAt", "period"], "tasks": ["createdAt", "dueDate", "archived"], "submissions": ["createdAt", "checkedAt", "selfChecked"], "roles": ["createdAt", "seats", "order"], "roleAssignments": ["createdAt", "startDate"], "roleChecks": ["createdAt", "date", "done"], "talks": ["createdAt", "at"], "rules": ["createdAt"], "meetingItems": ["createdAt", "meetingDate"], "polls": ["createdAt", "anonymous", "closesAt"], "pollVotes": ["createdAt"], "praises": ["createdAt", "approved"], "manitto": ["createdAt", "revealDate"], "seating": ["createdAt", "date"], "quizzes": ["createdAt", "open"], "quizAnswers": ["createdAt", "score"], "notes": ["createdAt", "date", "forParents"], "noteReads": ["createdAt", "readAt"], "links": ["createdAt", "order"], "groups": ["createdAt", "active"], "groupPoints": ["createdAt", "amount", "date", "period"], "classMoney": ["createdAt", "amount", "date"], "shopItems": ["createdAt", "price", "stock", "active"], "shopOrders": ["createdAt", "price", "decidedAt"], "materials": ["createdAt", "targetDate", "pinned", "visible"], "assignments": ["createdAt", "dueDate", "open"], "assignmentSubs": ["createdAt", "submittedAt", "late"], "boards": ["createdAt", "open", "needApproval", "allowLikes"], "boardPosts": ["createdAt", "approved", "hidden", "column"], "liveQuestions": ["createdAt", "scaleMax", "open", "anonymous"], "liveAnswers": ["createdAt"], "surveys": ["createdAt", "anonymous", "open", "closesAt", "forStudents", "forParents"], "surveyResponses": ["createdAt"], "album": ["createdAt", "date"], "goals": ["createdAt", "rating"], "readingLogs": ["createdAt", "date", "rating"], "dreamCards": ["createdAt"], "parents": ["createdAt", "lastLoginAt", "failCount"], "letters": ["createdAt", "needsReply", "dueDate"], "letterReplies": ["createdAt", "readAt"], "counselingSlots": ["createdAt", "date", "minutes"], "progress": ["createdAt", "term", "seq", "fixedDate", "fixedPeriod", "skip"], "weeklyNotes": ["createdAt", "weekStart", "published"], "autonomyCourses": ["createdAt", "grade", "hours1", "hours2", "weekly"], "autonomyLessons": ["createdAt", "seq", "evaluate", "term", "date", "period"], "autonomySources": ["createdAt", "term", "hours"], "evalPlans": ["createdAt", "term", "maxScore", "order"], "parentCodes": ["createdAt"], "roster": ["createdAt", "number", "consentBasic", "consentCounseling", "consentPhoto", "consentDate"], "observations": ["createdAt", "date", "forRecord"], "loginLog": ["createdAt", "at"], "helpRequests": ["createdAt", "anonymous", "scheduledDate"], "counselingNotes": ["createdAt", "date", "nextCheckDate"], "supportPlans": ["createdAt", "checkDate"], "guardianContacts": ["createdAt", "date"], "behaviorGoals": ["createdAt", "active"], "behaviorChecks": ["createdAt", "date", "done"], "teacherJournal": ["createdAt", "date"], "moodChecks": ["createdAt", "date", "weather"], "friendSurveys": ["createdAt"], "belongingSurveys": ["createdAt", "q1", "q2", "q3"], "conflicts": ["createdAt"], "journals": ["createdAt", "date"], "evalResults": ["createdAt", "score"], "termComments": ["createdAt", "term"]};
