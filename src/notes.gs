/**
 * 담임 도우미 - 알림장 (3.0.0)
 * 선생님이 날짜별로 쓰면 학생 홈과 학부모 화면에 보여요.
 * 학생은 "확인했어요"를 누르고, 학부모는 열어 보면 읽음으로 남아요. (noteReads)
 */

function noteList_() {
  return readTable_(classDb_(), 'notes').map(function (n) {
    return { id: n.id, date: fmtDate_(n.date), body: String(n.body || ''), forParents: isTrue_(n.forParents) };
  }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
}

function noteReadMap_() {
  var m = {};
  readTable_(classDb_(), 'noteReads').forEach(function (r) { (m[r.noteId] = m[r.noteId] || {})[String(r.who)] = true; });
  return m;
}

/** 교사: 최근 알림장과 확인 수 */
function getNotes() {
  requireTeacher_();
  var reads = noteReadMap_();
  var roster = rosterList_();
  var parentsOn = enabled_('parent');
  return {
    today: todayStr_(),
    total: roster.length,
    notes: noteList_().slice(0, 20).map(function (n) {
      var r = reads[n.id] || {};
      n.studentReads = roster.filter(function (s) { return r[s.key]; }).length;
      n.parentReads = parentsOn ? roster.filter(function (s) { return r['p:' + s.key]; }).length : null;
      n.notRead = roster.filter(function (s) { return !r[s.key]; }).map(function (s) { return s.name; });
      return n;
    })
  };
}

/** 교사: 알림장 쓰기 (같은 날짜가 있으면 고쳐요) */
function saveNote(date, body, forParents) {
  requireTeacher_();
  date = String(date || todayStr_());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('날짜를 다시 골라 주세요.');
  body = String(body || '').trim();
  if (!body) throw new Error('알림장 내용을 써 주세요.');
  if (body.length > 2000) throw new Error('알림장이 너무 길어요. 2000자 안으로 줄여 주세요.');
  upsert_(classDb_(), 'notes', function (n) { return fmtDate_(n.date) === date; },
    function (old) { return old ? { body: body, forParents: forParents !== false } : { date: date, body: body, forParents: forParents !== false }; });
  return getNotes();
}

function deleteNote(id) {
  requireTeacher_();
  deleteRecord_(classDb_(), 'notes', id);
  return getNotes();
}

/** 학생·학부모용: 최근 n개 (오늘 이후 날짜 것은 그날부터 보여요) */
function recentNotes_(n, forParents) {
  var today = todayStr_();
  return noteList_().filter(function (x) { return x.date <= today && (!forParents || x.forParents); }).slice(0, n || 5);
}

/** 학생: 내 알림장 (확인 여부 포함) */
function myNotes(token) {
  var acc = requireStudent_(token);
  if (!enabled_('notes')) return [];
  return myNotes_(acc);
}
function myNotes_(acc) {
  var reads = noteReadMap_();
  return recentNotes_(5, false).map(function (x) { return { id: x.id, date: x.date, body: x.body, read: !!(reads[x.id] || {})[acc.studentId] }; });
}

/** 학생: "확인했어요" */
function confirmNote(token, noteId) {
  var acc = requireStudent_(token);
  if (!enabled_('notes')) throw new Error('지금은 알림장을 쓰지 않아요.');
  markNoteRead_(noteId, String(acc.studentId));
  return myNotes_(acc);
}

/** 알림장 읽음 기록 (두 번 눌러도 한 줄만) — 학부모는 who = 'p:' + 학생 ID */
function markNoteRead_(noteId, who) {
  if (!noteList_().some(function (n) { return n.id === noteId; })) throw new Error('알림장을 찾지 못했어요.');
  upsert_(classDb_(), 'noteReads', function (r) { return String(r.noteId) === String(noteId) && String(r.who) === who; },
    function (old) { return old ? null : { noteId: noteId, who: who, readAt: new Date() }; });
}
