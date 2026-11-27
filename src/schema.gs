/**
 * 담임 도우미 - 데이터 구조 (docs/data-structure.md 와 같아요)
 * 모든 탭의 앞에는 id, createdAt, createdBy 열이 자동으로 붙어요.
 */
var SCHEMA = {
 "common": {
  "settings": [
   "key",
   "value",
   "note"
  ],
  "teachers": [
   "email",
   "name",
   "role",
   "classId",
   "active"
  ],
  "classes": [
   "classId",
   "year",
   "grade",
   "classNo",
   "homeroomEmail",
   "studentMode",
   "enabledModules",
   "rotationWeeks",
   "classDbId",
   "privateDbId",
   "parentCode"
  ],
  "schoolEvents": [
   "date",
   "endDate",
   "title",
   "grades",
   "showStudents"
  ],
  "staffNotices": [
   "title",
   "body",
   "pinned",
   "readBy"
  ]
 },
 "class": {
  "students": [
   "studentId",
   "classId",
   "number",
   "name",
   "email",
   "gender",
   "status"
  ],
  "notices": [
   "body",
   "startDate",
   "endDate",
   "audience",
   "pinned"
  ],
  "classEvents": [
   "date",
   "title",
   "type",
   "showStudents",
   "showParents"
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
   "response"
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
   "closesAt"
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
  "posts": [
   "authorId",
   "text",
   "fileId",
   "approved"
  ],
  "comments": [
   "postId",
   "authorId",
   "text"
  ],
  "seating": [
   "date",
   "layout"
  ],
  "books": [
   "title",
   "available"
  ],
  "bookLoans": [
   "bookId",
   "studentId",
   "loanDate",
   "returnDate"
  ],
  "quizzes": [
   "title",
   "questions",
   "results"
  ],
  "parents": [
   "studentId",
   "label",
   "pinHash",
   "joinedAt"
  ],
  "counselingSlots": [
   "startAt",
   "endAt",
   "status",
   "studentId",
   "method"
  ],
  "classNews": [
   "text",
   "fileIds",
   "publishedAt"
  ],
  "photoConsent": [
   "studentId",
   "consent",
   "date",
   "method"
  ]
 },
 "private": {
  "observations": [
   "studentId",
   "date",
   "kind",
   "area",
   "text",
   "forRecord"
  ],
  "moodChecks": [
   "studentId",
   "date",
   "weather",
   "reason"
  ],
  "helpRequests": [
   "studentId",
   "at",
   "message",
   "status"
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
  "counselingNotes": [
   "studentId",
   "date",
   "summary",
   "agreements",
   "followUps"
  ]
 }
};

// 2·3단계와 업무 앱 탭 (탭 색을 회색으로 표시)
var LATER_TABS = ["staffNotices", "rules", "meetingItems", "polls", "pollVotes", "praises", "manitto", "posts", "comments", "seating", "books", "bookLoans", "quizzes", "parents", "counselingSlots", "classNews", "photoConsent", "moodChecks", "helpRequests", "friendSurveys", "belongingSurveys", "conflicts", "journals", "counselingNotes"];
