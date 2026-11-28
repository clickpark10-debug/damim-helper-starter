/**
 * 담임 도우미 - 배움터 (3.0.0)
 * 학습 자료, 과제 제출, 함께 보드, 실시간 질문, 설문, 앨범
 *
 * 개인정보: 학생에게는 자기 제출물만 보내요. 함께 보드에서 친구에게는 이름 대신 번호나 "친구"만 보여요.
 * 좋아요를 누른 사람, 실시간 질문·설문 답을 누가 했는지는 화면에 보내지 않아요.
 */

/* ---------- 공통 도구 ---------- */

var LN_STAMPS = ['참 잘했어요', '멋져요', '잘했어요', '다시 해 봐요', '조금 더 힘내요'];
var LN_RETRY = ['다시 해 봐요', '조금 더 힘내요'];
var LN_COLORS = ['yellow', 'pink', 'blue', 'green', 'purple', 'white'];
var LN_NAMES = { materials: '학습 자료', assign: '과제 제출', boards: '함께 보드', live: '실시간 질문', surveys: '설문', album: '앨범' };

function lnClip_(v, max) { return String(v === null || v === undefined ? '' : v).replace(/\r\n?/g, '\n').trim().slice(0, max); }
function lnNeed_(id) { if (!enabled_(id)) throw new Error((LN_NAMES[id] || id) + ' 기능이 꺼져 있어요.'); }
function lnJson_(v, def) { try { var x = JSON.parse(String(v || '')); return x === null || x === undefined ? def : x; } catch (e) { return def; } }
function lnFind_(tab, id) { return readTable_(classDb_(), tab).filter(function (r) { return String(r.id) === String(id); })[0] || null; }
function lnMust_(tab, id, what) { var r = lnFind_(tab, id); if (!r) throw new Error((what || '기록') + '을 찾지 못했어요.'); return r; }
function lnDate_(v) { var s = fmtDate_(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }
function lnTime_(v) {
  if (!v) return '';
  var d = Object.prototype.toString.call(v) === '[object Date]' ? v : new Date(v);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, 'Asia/Seoul', 'M/d HH:mm');
}
function lnStamp_(v) { var d = v ? new Date(v) : null; return d && !isNaN(d.getTime()) ? d.getTime() : 0; }
/** 알아볼 수 없게 바꾼 값 (이름 없이 답할 때) */
function lnHash_(scope, id) {
  return 'h' + toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, scope + '|' + id + '|' + pepper_(), Utilities.Charset.UTF_8)).slice(0, 20);
}
/** 두 번 눌러도 한 번만 만들어요: 화면이 보낸 nonce 를 10분 기억해요. 처음이면 true */
function lnOnce_(nonce) {
  nonce = String(nonce || '');
  if (!nonce) return true;
  var c = CacheService.getScriptCache(), k = 'once:' + nonce.slice(0, 40);
  if (c.get(k)) return false;
  c.put(k, '1', 600);
  return true;
}
/** 만들다가 막혔으면(사진이 오래됐을 때 등) 같은 nonce 로 다시 할 수 있게 지워요. */
function lnOnceUndo_(nonce) {
  nonce = String(nonce || '');
  if (nonce) CacheService.getScriptCache().remove('once:' + nonce.slice(0, 40));
}
/** 두 번 눌렀을 때는 조용히 넘어가고, 처음이면 fn() 을 해요. fn 이 막히면 nonce 를 되돌려요. */
function lnOnceDo_(nonce, fn) {
  if (!lnOnce_(nonce)) return null;
  try { return fn(); } catch (e) { lnOnceUndo_(nonce); throw e; }
}
/** 계정이 있는 학생 명단 (담임용) */
function lnStudents_() { return rosterList_().filter(function (r) { return r.studentId; }); }
/** 학생 ID → 번호 (이름 없이, 학급 DB accounts 에서) */
function lnNumbers_() {
  var m = {};
  readTable_(classDb_(), 'accounts').forEach(function (a) { m[String(a.studentId)] = Number(a.number) || 0; });
  return m;
}

/* ================= 1. 학습 자료 ================= */

function lnYoutube_(url) {
  var m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/i.exec(String(url || ''));
  return m ? m[1] : '';
}

/** 링크 목록: [{title, url}] 또는 "제목 | 주소" 줄들 */
function lnLinks_(raw) {
  var list = Array.isArray(raw) ? raw : String(raw || '').split('\n').map(function (l) {
    var p = l.split('|'); return p.length > 1 ? { title: p[0], url: p.slice(1).join('|') } : { title: '', url: l };
  });
  return list.filter(function (l) { return l && String(l.url || '').trim(); }).slice(0, 6).map(function (l) {
    return { title: lnClip_(l.title, 60), url: cleanUrl_(l.url) };
  });
}

function lnMaterial_(m) {
  var links = lnJson_(m.links, []).map(function (l) { return { title: String(l.title || ''), url: String(l.url || ''), yt: lnYoutube_(l.url) }; });
  return {
    id: m.id, title: String(m.title || ''), body: String(m.body || ''), links: links, fileId: String(m.fileId || ''), thumbId: String(m.thumbId || ''),
    subject: String(m.subject || ''), targetDate: lnDate_(m.targetDate), pinned: isTrue_(m.pinned), visible: m.visible === '' || m.visible === undefined ? true : isTrue_(m.visible),
    date: fmtDate_(m.createdAt), t: lnStamp_(m.createdAt)
  };
}
function lnMaterials_() {
  return readTable_(classDb_(), 'materials').map(lnMaterial_).sort(function (a, b) { return (b.pinned - a.pinned) || (b.t - a.t); });
}

function getMaterials() {
  requireTeacher_();
  var items = lnMaterials_();
  var subjects = {};
  items.forEach(function (m) { if (m.subject) subjects[m.subject] = true; });
  return { items: items, subjects: Object.keys(subjects).sort() };
}

/** 교사: 자료 올리기·고치기. d = {title, body, links, subject, targetDate, pinned, visible, photoId, removePhoto, nonce} */
function saveMaterial(id, d) {
  requireTeacher_();
  d = d || {};
  var title = lnClip_(d.title, 100);
  if (!title) throw new Error('제목을 써 주세요.');
  var rec = { title: title, body: lnClip_(d.body, 2000), links: JSON.stringify(lnLinks_(d.links)), subject: lnClip_(d.subject, 20),
    targetDate: lnDate_(d.targetDate), pinned: !!d.pinned, visible: d.visible !== false };
  var old = id ? lnMust_('materials', id, '자료') : null;
  if (old) {
    if (d.photoId) {
      var ph = claimPhoto_('teacher', d.photoId);
      rec.fileId = ph.fileId; rec.thumbId = ph.thumbId;
      trashPhotos_([old.fileId, old.thumbId]);
    } else if (d.removePhoto) { rec.fileId = ''; rec.thumbId = ''; trashPhotos_([old.fileId, old.thumbId]); }
    updateRecord_(classDb_(), 'materials', id, rec);
  } else {
    // 두 번 눌렀으면 사진을 다시 확인하지 않고 조용히 넘어가요
    lnOnceDo_(d.nonce, function () {
      if (d.photoId) { var ph2 = claimPhoto_('teacher', d.photoId); rec.fileId = ph2.fileId; rec.thumbId = ph2.thumbId; }
      appendRecord_(classDb_(), 'materials', rec);
    });
  }
  return getMaterials();
}

function setMaterialFlag(id, field, on) {
  requireTeacher_();
  if (field !== 'pinned' && field !== 'visible') throw new Error('바꿀 수 없는 칸이에요.');
  lnMust_('materials', id, '자료');
  var p = {}; p[field] = !!on;
  updateRecord_(classDb_(), 'materials', id, p);
  return getMaterials();
}

function deleteMaterial(id) {
  requireTeacher_();
  var m = lnFind_('materials', id);
  if (m) { trashPhotos_([m.fileId, m.thumbId]); deleteRecord_(classDb_(), 'materials', id); }
  return getMaterials();
}

/** 학생: 보이게 한 자료 (고정 먼저, 새것 먼저) */
function studentMaterials(token) {
  requireStudent_(token);
  lnNeed_('materials');
  return lnMaterials_().filter(function (m) { return m.visible; }).slice(0, 60).map(function (m) { delete m.visible; return m; });
}

/* ================= 2. 과제 제출 ================= */

function lnAssignment_(a) {
  var type = String(a.submitType || 'both');
  if (['text', 'photo', 'both'].indexOf(type) < 0) type = 'both';
  return { id: a.id, title: String(a.title || ''), body: String(a.body || ''), dueDate: lnDate_(a.dueDate), submitType: type,
    open: a.open === '' || a.open === undefined ? true : isTrue_(a.open), taskId: String(a.taskId || ''), t: lnStamp_(a.createdAt) };
}
function lnAssignments_() {
  return readTable_(classDb_(), 'assignments').map(lnAssignment_).sort(function (a, b) { return b.t - a.t; });
}
function lnSub_(s) {
  return { id: s.id, assignmentId: String(s.assignmentId), studentId: String(s.studentId), text: String(s.text || ''),
    fileIds: phSplit_(s.fileIds), thumbIds: phSplit_(s.thumbIds), status: String(s.status || 'submitted'),
    feedback: String(s.feedback || ''), stamp: String(s.stamp || ''), submittedAt: lnTime_(s.submittedAt || s.createdAt), late: isTrue_(s.late) };
}
function lnSubs_() { return readTable_(classDb_(), 'assignmentSubs').map(lnSub_); }

function getAssignments() {
  requireTeacher_();
  var students = lnStudents_();
  var subs = lnSubs_();
  var list = lnAssignments_().map(function (a) {
    var mine = subs.filter(function (s) { return s.assignmentId === a.id; });
    a.total = students.length;
    a.submitted = mine.length;
    a.toCheck = mine.filter(function (s) { return s.status === 'submitted'; }).length;
    a.returned = mine.filter(function (s) { return s.status === 'returned'; }).length;
    return a;
  });
  var tasks = [];
  try { tasks = taskList_().filter(function (t) { return !t.archived; }).map(function (t) { return { id: t.id, title: t.title, dueDate: t.dueDate }; }); } catch (e) {}
  return { items: list, tasks: tasks, stamps: LN_STAMPS };
}

/** 교사: 과제 만들기·고치기. d = {title, body, dueDate, submitType, open, taskId, nonce} */
function saveAssignment(id, d) {
  requireTeacher_();
  d = d || {};
  var title = lnClip_(d.title, 100);
  if (!title) throw new Error('과제 이름을 써 주세요.');
  var type = ['text', 'photo', 'both'].indexOf(d.submitType) >= 0 ? d.submitType : 'both';
  var taskId = String(d.taskId || '');
  if (taskId && !taskList_().some(function (t) { return t.id === taskId; })) taskId = '';
  var rec = { title: title, body: lnClip_(d.body, 2000), dueDate: lnDate_(d.dueDate), submitType: type, open: d.open !== false, taskId: taskId };
  if (id) { lnMust_('assignments', id, '과제'); updateRecord_(classDb_(), 'assignments', id, rec); }
  else if (lnOnce_(d.nonce)) appendRecord_(classDb_(), 'assignments', rec);
  return getAssignments();
}

function setAssignmentOpen(id, open) {
  requireTeacher_();
  lnMust_('assignments', id, '과제');
  updateRecord_(classDb_(), 'assignments', id, { open: !!open });
  return getAssignments();
}

/** 교사: 과제와 제출물을 모두 지워요 (사진은 휴지통으로) */
function deleteAssignment(id) {
  requireTeacher_();
  var gone = withLock_(function () {
    var subs = deleteRecords_(classDb_(), 'assignmentSubs', function (s) { return String(s.assignmentId) === String(id); });
    deleteRecords_(classDb_(), 'assignments', function (a) { return String(a.id) === String(id); });
    return subs;
  });
  // 사진은 잠금을 푼 뒤에 휴지통으로 (드라이브는 느려요)
  var files = [];
  gone.forEach(function (s) { files = files.concat(phSplit_(s.fileIds), phSplit_(s.thumbIds)); });
  trashPhotos_(files);
  return getAssignments();
}

/** 교사: 과제 하나의 학생별 제출 현황 */
function getAssignmentDetail(id) {
  requireTeacher_();
  var a = lnAssignment_(lnMust_('assignments', id, '과제'));
  var subs = {};
  lnSubs_().forEach(function (s) { if (s.assignmentId === a.id) subs[s.studentId] = s; });
  a.students = lnStudents_().map(function (r) {
    var s = subs[r.key] || null;
    return { key: r.key, number: r.number, name: r.name, status: s ? s.status : 'none', sub: s };
  });
  a.stamps = LN_STAMPS;
  return a;
}

/** 교사: 제출물에 도장과 한마디. "다시 해 봐요" 도장이면 학생이 다시 낼 수 있어요. */
function reviewSubmission(subId, feedback, stamp) {
  requireTeacher_();
  var s = lnMust_('assignmentSubs', subId, '제출물');
  stamp = LN_STAMPS.indexOf(stamp) >= 0 ? stamp : '';
  var fb = lnClip_(feedback, 500);
  if (!stamp && !fb) throw new Error('도장을 고르거나 한마디를 써 주세요.');
  updateRecord_(classDb_(), 'assignmentSubs', subId, { feedback: fb, stamp: stamp, status: LN_RETRY.indexOf(stamp) >= 0 ? 'returned' : 'checked' });
  return getAssignmentDetail(s.assignmentId);
}

function lnCanSubmit_(a, sub, today) {
  if (!a.open) return false;
  if (!sub) return true;                       // 마감이 지나도 처음 내는 것은 받아요 (늦게 냄 표시)
  if (sub.status === 'returned') return true;  // 다시 해 보라고 돌려받았으면
  return !a.dueDate || a.dueDate >= today;     // 마감 전에는 고쳐 낼 수 있어요
}

/** 학생: 내 과제 목록과 내 제출물 (다른 친구 것은 보내지 않아요) */
function studentAssignments(token) {
  var acc = requireStudent_(token);
  lnNeed_('assign');
  var sid = String(acc.studentId), today = todayStr_();
  var mine = {};
  lnSubs_().forEach(function (s) { if (s.studentId === sid) mine[s.assignmentId] = s; });
  return lnAssignments_().filter(function (a) { return a.open || mine[a.id]; }).slice(0, 40).map(function (a) {
    var s = mine[a.id] || null;
    if (s) { delete s.studentId; if (s.status === 'submitted') { s.feedback = ''; s.stamp = ''; } }
    return { id: a.id, title: a.title, body: a.body, dueDate: a.dueDate, submitType: a.submitType, open: a.open, sub: s, canSubmit: lnCanSubmit_(a, s, today) };
  }).sort(function (x, y) {
    var ax = x.canSubmit && (!x.sub || x.sub.status === 'returned') ? 0 : 1, ay = y.canSubmit && (!y.sub || y.sub.status === 'returned') ? 0 : 1;
    return ax - ay || ((x.dueDate || '9') < (y.dueDate || '9') ? -1 : 1);
  });
}

/**
 * 학생: 과제 내기 (다시 내기). photoIds = 방금 올린 사진, keepIds = 지난번 사진 중 남길 것
 */
function submitAssignment(token, assignmentId, text, photoIds, keepIds) {
  var acc = requireStudent_(token);
  lnNeed_('assign');
  var sid = String(acc.studentId), today = todayStr_();
  var a = lnAssignment_(lnMust_('assignments', assignmentId, '과제'));
  text = lnClip_(text, 2000);
  photoIds = (photoIds || []).map(String).filter(String);
  var result = withLock_(function () {
    forget_(classDb_(), 'assignmentSubs');
    var old = lnSubs_().filter(function (s) { return s.assignmentId === a.id && s.studentId === sid; })[0] || null;
    if (!lnCanSubmit_(a, old, today)) throw new Error(a.open ? '마감이 지나서 고칠 수 없어요.' : '지금은 제출을 받지 않아요.');
    var keep = old ? (keepIds || []).map(String).filter(function (x) { return old.fileIds.indexOf(x) >= 0; }) : [];
    var files = keep.slice(), thumbs = keep.map(function (f) { return old.thumbIds[old.fileIds.indexOf(f)] || ''; });
    var nPhotos = files.length + photoIds.length;
    if (nPhotos > 3) throw new Error('사진은 3장까지 낼 수 있어요.');
    if (a.submitType === 'text' && nPhotos) throw new Error('이 과제는 글로만 내요.');
    if (a.submitType === 'photo' && !nPhotos) throw new Error('사진을 한 장 이상 올려 주세요.');
    if (a.submitType === 'text' && !text) throw new Error('글을 써 주세요.');
    if (!text && !nPhotos) throw new Error('글을 쓰거나 사진을 올려 주세요.');
    photoIds.forEach(function (p) { var ph = claimPhoto_(sid, p); files.push(ph.fileId); thumbs.push(ph.thumbId); });
    if (old) {
      var gone = old.fileIds.filter(function (f) { return files.indexOf(f) < 0; });
      trashPhotos_(gone.concat(gone.map(function (f) { return old.thumbIds[old.fileIds.indexOf(f)]; })));
    }
    var rec = { text: text, fileIds: files.join(','), thumbIds: thumbs.join(','), status: 'submitted', stamp: '', submittedAt: new Date(),
      late: !!(a.dueDate && today > a.dueDate) };
    upsert_(classDb_(), 'assignmentSubs', function (s) { return String(s.assignmentId) === a.id && String(s.studentId) === sid; },
      function (o) { return o ? rec : Object.assign({ assignmentId: a.id, studentId: sid }, rec); });
    // 과제·준비물 체크와 이어져 있으면 "제출"로 바꿔요
    if (a.taskId) {
      upsert_(classDb_(), 'submissions', function (s) { return String(s.taskId) === a.taskId && String(s.studentId) === sid; },
        function (o) { return o ? (o.status === 'done' ? null : { status: 'done', checkedAt: new Date() }) : { taskId: a.taskId, studentId: sid, status: 'done', checkedAt: new Date() }; });
    }
    return true;
  });
  return result && studentAssignments(token);
}

/** 교사 홈 카드: 오늘 마감인 과제 제출 현황 (없으면 가장 가까운 마감) */
function assignHomeSummary() {
  requireTeacher_();
  if (!enabled_('assign')) return { items: [] };
  var today = todayStr_(), total = lnStudents_().length, subs = lnSubs_();
  var open = lnAssignments_().filter(function (a) { return a.open; });
  var todays = open.filter(function (a) { return a.dueDate === today; });
  var next = todays.length ? [] : open.filter(function (a) { return a.dueDate && a.dueDate > today; }).sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; }).slice(0, 2);
  var items = todays.concat(next).slice(0, 4).map(function (a) {
    var mine = subs.filter(function (s) { return s.assignmentId === a.id; });
    return { id: a.id, title: a.title, dueDate: a.dueDate, submitted: mine.length, toCheck: mine.filter(function (s) { return s.status === 'submitted'; }).length, total: total };
  });
  return { items: items, today: todays.length > 0, toCheck: subs.filter(function (s) { return s.status === 'submitted'; }).length };
}

/** 학생 홈 카드: 해야 할 과제 (아직 안 냈거나 다시 내야 하는 것) */
function myAssignTodo(token) {
  var acc = requireStudent_(token);
  if (!enabled_('assign')) return [];
  return studentAssignments(token).filter(function (a) { return a.canSubmit && (!a.sub || a.sub.status === 'returned'); }).slice(0, 5)
    .map(function (a) { return { id: a.id, title: a.title, dueDate: a.dueDate, again: !!a.sub }; });
}

/* ================= 3. 함께 보드 ================= */

function lnBoard_(b) {
  var cols = String(b.columns || '').split('|').map(function (x) { return x.trim(); }).filter(String).slice(0, 6);
  var layout = String(b.layout) === 'columns' && cols.length ? 'columns' : 'wall';
  return { id: b.id, title: String(b.title || ''), prompt: String(b.prompt || ''), open: b.open === '' || b.open === undefined ? true : isTrue_(b.open),
    needApproval: isTrue_(b.needApproval), authorMode: String(b.authorMode) === 'anon' ? 'anon' : 'number',
    allowLikes: b.allowLikes === '' || b.allowLikes === undefined ? true : isTrue_(b.allowLikes), layout: layout, columns: layout === 'columns' ? cols : [], t: lnStamp_(b.createdAt) };
}
function lnBoards_() { return readTable_(classDb_(), 'boards').map(lnBoard_).sort(function (a, b) { return b.t - a.t; }); }
function lnPosts_(boardId) {
  return readTable_(classDb_(), 'boardPosts').filter(function (p) { return String(p.boardId) === String(boardId); }).map(function (p) {
    return { id: p.id, authorId: String(p.authorId || ''), text: String(p.text || ''), fileId: String(p.fileId || ''), thumbId: String(p.thumbId || ''),
      approved: p.approved === '' || p.approved === undefined ? true : isTrue_(p.approved), hidden: isTrue_(p.hidden), likes: phSplit_(p.likes),
      color: LN_COLORS.indexOf(String(p.color)) >= 0 ? String(p.color) : 'yellow', column: Number(p.column) || 0, time: lnTime_(p.createdAt), t: lnStamp_(p.createdAt) };
  }).sort(function (a, b) { return b.t - a.t; });
}

function getBoards() {
  requireTeacher_();
  var posts = readTable_(classDb_(), 'boardPosts');
  return { items: lnBoards_().map(function (b) {
    var mine = posts.filter(function (p) { return String(p.boardId) === b.id; });
    b.count = mine.length;
    b.pending = mine.filter(function (p) { return !(p.approved === '' || isTrue_(p.approved)); }).length;
    return b;
  }), colors: LN_COLORS };
}

/** 교사: 보드 만들기·고치기. d = {title, prompt, open, needApproval, authorMode, allowLikes, layout, columns, nonce} */
function saveBoard(id, d) {
  requireTeacher_();
  d = d || {};
  var title = lnClip_(d.title, 80);
  if (!title) throw new Error('보드 이름을 써 주세요.');
  var cols = (Array.isArray(d.columns) ? d.columns : String(d.columns || '').split(/[|\n]/)).map(function (x) { return lnClip_(String(x).replace(/\|/g, '/'), 30); }).filter(String).slice(0, 6);
  var rec = { title: title, prompt: lnClip_(d.prompt, 300), open: d.open !== false, needApproval: !!d.needApproval,
    authorMode: d.authorMode === 'anon' ? 'anon' : 'number', allowLikes: d.allowLikes !== false,
    layout: d.layout === 'columns' && cols.length ? 'columns' : 'wall', columns: cols.join('|') };
  if (id) {
    var oldB = lnMust_('boards', id, '보드');
    // 이름 없이 쓴 글이 있으면 나중에 번호로 바꿀 수 없어요 (글쓴이가 드러나지 않게)
    if (String(oldB.authorMode) === 'anon' && rec.authorMode !== 'anon' && lnPosts_(id).length) rec.authorMode = 'anon';
    updateRecord_(classDb_(), 'boards', id, rec);
  }
  else if (lnOnce_(d.nonce)) appendRecord_(classDb_(), 'boards', rec);
  return getBoards();
}

function setBoardOpen(id, open) {
  requireTeacher_();
  lnMust_('boards', id, '보드');
  updateRecord_(classDb_(), 'boards', id, { open: !!open });
  return getBoards();
}

function deleteBoard(id) {
  requireTeacher_();
  var gone = withLock_(function () {
    var posts = deleteRecords_(classDb_(), 'boardPosts', function (p) { return String(p.boardId) === String(id); });
    deleteRecords_(classDb_(), 'boards', function (b) { return String(b.id) === String(id); });
    return posts;
  });
  var files = [];
  gone.forEach(function (p) { files.push(String(p.fileId || ''), String(p.thumbId || '')); });
  trashPhotos_(files);
  return getBoards();
}

/** 친구에게 보이는 글쓴이 이름: 번호 또는 "친구" (이름은 절대 보내지 않아요) */
function lnAuthorLabel_(board, authorId, nums) {
  if (authorId === 'teacher') return '선생님';
  if (board.authorMode === 'anon') return '친구';
  return nums[authorId] ? nums[authorId] + '번' : '친구';
}

/** 교사: 보드 글 전체 (이름은 교사 화면에만, 이름 가리기는 화면에서 D.nm) */
function getBoardPosts(boardId) {
  requireTeacher_();
  var b = lnBoard_(lnMust_('boards', boardId, '보드'));
  var names = {}; rosterList_().forEach(function (r) { names[r.key] = r; });
  var nums = lnNumbers_();
  b.posts = lnPosts_(b.id).map(function (p) {
    var r = names[p.authorId];
    return { id: p.id, text: p.text, fileId: p.fileId, thumbId: p.thumbId, approved: p.approved, hidden: p.hidden, color: p.color, column: p.column,
      time: p.time, likes: p.likes.length, teacher: p.authorId === 'teacher', label: lnAuthorLabel_(b, p.authorId, nums),
      number: r ? r.number : 0, name: p.authorId === 'teacher' ? '선생님' : r ? r.name : '' };
  });
  return b;
}

/** 교사: approve / hide / show / delete */
function moderatePost(postId, action) {
  requireTeacher_();
  var p = lnMust_('boardPosts', postId, '글');
  if (action === 'approve') updateRecord_(classDb_(), 'boardPosts', postId, { approved: true, hidden: false });
  else if (action === 'hide') updateRecord_(classDb_(), 'boardPosts', postId, { hidden: true });
  else if (action === 'show') updateRecord_(classDb_(), 'boardPosts', postId, { hidden: false, approved: true });
  else if (action === 'delete') { trashPhotos_([p.fileId, p.thumbId]); deleteRecord_(classDb_(), 'boardPosts', postId); }
  else throw new Error('알 수 없는 요청이에요.');
  return getBoardPosts(p.boardId);
}

function lnCleanPost_(board, text, color, column) {
  return { text: lnClip_(text, 500), color: LN_COLORS.indexOf(color) >= 0 ? color : 'yellow',
    column: board.layout === 'columns' ? Math.max(0, Math.min(board.columns.length - 1, Math.round(Number(column) || 0))) : 0 };
}

/** 교사도 글을 올릴 수 있어요 (예시 글) */
function teacherPost(boardId, text, photoId, color, column, nonce) {
  requireTeacher_();
  var b = lnBoard_(lnMust_('boards', boardId, '보드'));
  var rec = lnCleanPost_(b, text, color, column);
  if (!rec.text && !photoId) throw new Error('글을 쓰거나 사진을 올려 주세요.');
  lnOnceDo_(nonce, function () {
    var ph = photoId ? claimPhoto_('teacher', photoId) : null;
    appendRecord_(classDb_(), 'boardPosts', Object.assign(rec, { boardId: b.id, authorId: 'teacher', fileId: ph ? ph.fileId : '', thumbId: ph ? ph.thumbId : '', approved: true, hidden: false, likes: '' }));
  });
  return getBoardPosts(b.id);
}

/** 학생: 보드 목록 */
function studentBoards(token) {
  requireStudent_(token);
  lnNeed_('boards');
  return lnBoards_().slice(0, 30).map(function (b) { return { id: b.id, title: b.title, prompt: b.prompt, open: b.open }; });
}

/** 학생: 보드 하나. 친구 글은 공개된 것만, 이름 대신 번호나 "친구". 좋아요는 수만. */
function studentBoard(token, boardId) {
  var acc = requireStudent_(token);
  lnNeed_('boards');
  var sid = String(acc.studentId);
  var b = lnBoard_(lnMust_('boards', boardId, '보드'));
  var nums = lnNumbers_();
  var posts = lnPosts_(b.id).filter(function (p) { return p.authorId === sid || (p.approved && !p.hidden); }).slice(0, 150).map(function (p) {
    var mine = p.authorId === sid;
    return { id: p.id, text: p.text, fileId: p.fileId, thumbId: p.thumbId, color: p.color, column: p.column, time: p.time, mine: mine,
      label: mine ? '나' : lnAuthorLabel_(b, p.authorId, nums), pending: mine && !p.approved, hidden: mine && p.hidden,
      likes: b.allowLikes ? p.likes.length : 0, liked: b.allowLikes && p.likes.indexOf(sid) >= 0 };
  });
  delete b.t;
  b.posts = posts;
  return b;
}

function postToBoard(token, boardId, text, photoId, color, column, nonce) {
  var acc = requireStudent_(token);
  lnNeed_('boards');
  var sid = String(acc.studentId);
  var b = lnBoard_(lnMust_('boards', boardId, '보드'));
  if (!b.open) throw new Error('지금은 글을 받지 않아요.');
  var rec = lnCleanPost_(b, text, color, column);
  if (lnPosts_(b.id).filter(function (p) { return p.authorId === sid; }).length >= 20) throw new Error('한 보드에 20개까지 쓸 수 있어요.');
  // 사진 동의가 없으면 친구들이 보는 보드에는 사진을 올리지 않아요 (작품은 과제 제출로 선생님만 봐요)
  if (photoId) { var rr = rosterRowFor_(sid); if (!rr || !isTrue_(rr.consentPhoto)) throw new Error('보드에는 사진 없이 글만 올려 주세요. 사진은 과제 제출로 선생님께 보내요.'); }
  if (!rec.text && !photoId) throw new Error('글을 쓰거나 사진을 올려 주세요.');
  lnOnceDo_(nonce, function () {
    var ph = photoId ? claimPhoto_(sid, photoId) : null;
    appendRecord_(classDb_(), 'boardPosts', Object.assign(rec, { boardId: b.id, authorId: sid, fileId: ph ? ph.fileId : '', thumbId: ph ? ph.thumbId : '',
      approved: !b.needApproval, hidden: false, likes: '', createdBy: 'student' }));
  });
  return studentBoard(token, b.id);
}

function deleteMyPost(token, postId) {
  var acc = requireStudent_(token);
  lnNeed_('boards');
  var p = lnMust_('boardPosts', postId, '글');
  if (String(p.authorId) !== String(acc.studentId)) throw new Error('내가 쓴 글만 지울 수 있어요.');
  trashPhotos_([p.fileId, p.thumbId]);
  deleteRecord_(classDb_(), 'boardPosts', postId);
  return studentBoard(token, p.boardId);
}

/** 학생: 좋아요 (한 사람이 한 번, 다시 누르면 취소). 누가 눌렀는지는 서버에만 있어요. */
function likePost(token, postId) {
  var acc = requireStudent_(token);
  lnNeed_('boards');
  var sid = String(acc.studentId);
  var out = withLock_(function () {
    forget_(classDb_(), 'boardPosts');
    var p = lnMust_('boardPosts', postId, '글');
    var b = lnBoard_(lnMust_('boards', p.boardId, '보드'));
    if (!b.allowLikes) throw new Error('이 보드는 좋아요를 쓰지 않아요.');
    if (!(p.approved === '' || isTrue_(p.approved)) || isTrue_(p.hidden)) throw new Error('글을 찾지 못했어요.');
    var likes = phSplit_(p.likes), i = likes.indexOf(sid);
    if (i >= 0) likes.splice(i, 1); else likes.push(sid);
    updateRecord_(classDb_(), 'boardPosts', postId, { likes: likes.join(',') });
    return { likes: likes.length, liked: i < 0 };
  });
  return out;
}

/* ================= 4. 실시간 질문 ================= */

var LN_LIVE_KINDS = ['word', 'choice', 'scale'];

/** 워드클라우드용: 띄어쓰기·문장부호·끝말(요, 예요, 입니다)을 정리해서 같은 말끼리 모아요. */
function lnNormWord_(s) {
  s = String(s || '');
  try { s = s.normalize('NFC'); } catch (e) {}
  s = s.replace(/[\u0000-\u001f]/g, ' ').replace(/[.,!?~·…"'`()\[\]{}<>:;\/\\|^*_+=#$%&@-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  var ends = ['했어요', '합니다', '해요', '입니다', '이에요', '이예요', '예요', '에요', '이요', '요'];
  for (var i = 0; i < ends.length; i++) {
    var e = ends[i];
    if (s.length - e.length >= 2 && s.slice(-e.length) === e) { s = s.slice(0, -e.length).trim(); break; }
  }
  return s.slice(0, 20);
}

function lnLive_(q) {
  var kind = LN_LIVE_KINDS.indexOf(String(q.kind)) >= 0 ? String(q.kind) : 'word';
  var max = Math.max(3, Math.min(10, Number(q.scaleMax) || 5));
  return { id: q.id, question: String(q.question || ''), kind: kind, options: String(q.options || '').split('|').filter(String),
    scaleMax: max, open: isTrue_(q.open), anonymous: q.anonymous === '' || q.anonymous === undefined ? true : isTrue_(q.anonymous), t: lnStamp_(q.createdAt) };
}
function lnLives_() { return readTable_(classDb_(), 'liveQuestions').map(lnLive_).sort(function (a, b) { return b.t - a.t; }); }

/** 지금 열린 질문을 캐시에 둬요. 학생 화면이 자주 물어봐도 시트를 덜 읽게요. */
function lnLiveCache_(q) {
  var c = CacheService.getScriptCache();
  c.put('live:cur', q ? JSON.stringify({ id: q.id, question: q.question, kind: q.kind, options: q.options, scaleMax: q.scaleMax, anonymous: q.anonymous }) : 'none', 21600);
}
function lnLiveCurrent_() {
  var c = CacheService.getScriptCache(), raw = c.get('live:cur');
  if (raw) return raw === 'none' ? null : JSON.parse(raw);
  var q = lnLives_().filter(function (x) { return x.open; })[0] || null;
  lnLiveCache_(q);
  return q ? JSON.parse(c.get('live:cur')) : null;
}

function getLiveQuestions() {
  requireTeacher_();
  var ans = readTable_(classDb_(), 'liveAnswers');
  return lnLives_().slice(0, 60).map(function (q) {
    q.count = ans.filter(function (a) { return String(a.questionId) === q.id; }).length;
    return q;
  });
}

/** 교사: 질문 만들기·고치기. d = {question, kind, options, scaleMax, anonymous, openNow, nonce} */
function saveLiveQuestion(id, d) {
  requireTeacher_();
  d = d || {};
  var question = lnClip_(d.question, 200);
  if (!question) throw new Error('질문을 써 주세요.');
  var kind = LN_LIVE_KINDS.indexOf(d.kind) >= 0 ? d.kind : 'word';
  var opts = (Array.isArray(d.options) ? d.options : String(d.options || '').split('\n')).map(function (o) { return lnClip_(String(o).replace(/\|/g, '/'), 40); }).filter(String).slice(0, 8);
  if (kind === 'choice' && opts.length < 2) throw new Error('선택지를 두 개 이상 넣어 주세요.');
  var rec = { question: question, kind: kind, options: kind === 'choice' ? opts.join('|') : '', scaleMax: Math.max(3, Math.min(10, Number(d.scaleMax) || 5)), anonymous: d.anonymous !== false };
  var newId = id;
  if (id) {
    var had = readTable_(classDb_(), 'liveAnswers').some(function (a) { return String(a.questionId) === String(id); });
    var old = lnLive_(lnMust_('liveQuestions', id, '질문'));
    if (had && (old.kind !== kind || old.options.join('|') !== rec.options)) throw new Error('답이 들어온 질문은 종류와 선택지를 바꿀 수 없어요. 새 질문으로 만들어 주세요.');
    // 이름 없이 받은 답을 나중에 이름이 보이게 바꾸면(또는 그 반대) 누가 답했는지 드러나거나 답이 꼬여요
    if (had && old.anonymous !== rec.anonymous) throw new Error('답이 들어온 질문은 "이름 없이"를 바꿀 수 없어요. 새 질문으로 만들어 주세요.');
    updateRecord_(classDb_(), 'liveQuestions', id, rec);
  } else if (lnOnce_(d.nonce)) newId = appendRecord_(classDb_(), 'liveQuestions', Object.assign(rec, { open: false })).id;
  if (newId && d.openNow) return openLiveQuestion(newId);
  if (id) { var cur = lnLiveCurrent_(); if (cur && cur.id === id) lnLiveCache_(lnLive_(lnFind_('liveQuestions', id))); }
  return getLiveQuestions();
}

/** 교사: 이 질문 열기 (열린 다른 질문은 닫혀요. 한 번에 하나만) */
function openLiveQuestion(id) {
  requireTeacher_();
  var q = lnLive_(lnMust_('liveQuestions', id, '질문'));
  withLock_(function () {
    lnLives_().forEach(function (x) { if (x.open && x.id !== q.id) updateRecord_(classDb_(), 'liveQuestions', x.id, { open: false }); });
    if (!q.open) updateRecord_(classDb_(), 'liveQuestions', q.id, { open: true });
  });
  q.open = true;
  lnLiveCache_(q);
  return getLiveQuestions();
}

function closeLiveQuestion(id) {
  requireTeacher_();
  lnMust_('liveQuestions', id, '질문');
  updateRecord_(classDb_(), 'liveQuestions', id, { open: false });
  var cur = lnLiveCurrent_();
  if (cur && cur.id === id) lnLiveCache_(null);
  return getLiveQuestions();
}

function deleteLiveQuestion(id) {
  requireTeacher_();
  withLock_(function () {
    deleteRecords_(classDb_(), 'liveAnswers', function (a) { return String(a.questionId) === String(id); });
    deleteRecords_(classDb_(), 'liveQuestions', function (q) { return String(q.id) === String(id); });
    lnAnsMapDrop_(id);
  });
  var cur = lnLiveCurrent_();
  if (cur && cur.id === id) lnLiveCache_(null);
  return getLiveQuestions();
}

/** 교사: 결과 (TV 화면이 3~4초마다 불러요. withList 가 아니면 가볍게 모은 값만) */
function liveResults(id, withList) {
  requireTeacher_();
  var q = lnLive_(lnMust_('liveQuestions', id, '질문'));
  var ans = readTable_(classDb_(), 'liveAnswers').filter(function (a) { return String(a.questionId) === q.id; });
  var out = { id: q.id, question: q.question, kind: q.kind, options: q.options, scaleMax: q.scaleMax, open: q.open, anonymous: q.anonymous, n: ans.length };
  if (q.kind === 'word') {
    var m = {}, shown = {};
    ans.forEach(function (a) { var k = lnNormWord_(a.text); if (!k) return; m[k] = (m[k] || 0) + 1; shown[k] = shown[k] || String(a.text).trim().slice(0, 20); });
    out.words = Object.keys(m).map(function (k) { return { w: k, c: m[k] }; }).sort(function (a, b) { return b.c - a.c || (a.w < b.w ? -1 : 1); }).slice(0, 60);
  } else if (q.kind === 'choice') {
    out.counts = q.options.map(function () { return 0; });
    ans.forEach(function (a) { var i = Number(a.text); if (i >= 0 && i < q.options.length) out.counts[i]++; });
  } else {
    out.counts = [];
    for (var i = 0; i < q.scaleMax; i++) out.counts.push(0);
    var sum = 0;
    ans.forEach(function (a) { var v = Number(a.text); if (v >= 1 && v <= q.scaleMax) { out.counts[v - 1]++; sum += v; } });
    out.avg = ans.length ? Math.round(sum / ans.length * 10) / 10 : 0;
  }
  if (withList) {
    var names = {};
    if (!q.anonymous) rosterList_().forEach(function (r) { names[r.key] = r; });
    out.list = ans.map(function (a) {
      var r = q.anonymous ? null : names[String(a.studentId)];
      var t = q.kind === 'choice' ? (q.options[Number(a.text)] || '') : String(a.text);
      return { text: t, number: r ? r.number : 0, name: r ? r.name : '', t: lnStamp_(a.createdAt) };
    }).sort(function (a, b) { return (a.number || 999) - (b.number || 999) || a.t - b.t; });
  }
  return out;
}

function lnVoter_(q, sid) { return q.anonymous ? lnHash_('live' + q.id, sid) : sid; }

/** 학생: 지금 열린 질문. knownId 가 같으면 {same:true} 만 (가볍게) */
function liveNow(token, knownId) {
  var acc = requireStudent_(token);
  if (!enabled_('live')) return { none: true, off: true };
  var q = lnLiveCurrent_();
  if (!q) return { none: true };
  if (knownId && knownId === q.id) return { same: true, id: q.id };
  var me = lnVoter_(q, String(acc.studentId));
  var map = lnAnsMapGet_(q.id), mine;
  if (map) mine = map[me] ? { text: map[me][2] } : null;
  else mine = readTable_(classDb_(), 'liveAnswers').filter(function (a) { return String(a.questionId) === q.id && String(a.studentId) === me; })[0];
  return { id: q.id, question: q.question, kind: q.kind, options: q.options, scaleMax: q.scaleMax, anonymous: q.anonymous, mine: mine ? String(mine.text) : '' };
}

/** 학생: 답하기 (한 번, 다시 내면 바뀌어요) */
function answerLive(token, questionId, value) {
  var acc = requireStudent_(token);
  lnNeed_('live');
  // 지금 열린 질문이면 캐시에서 (30명이 한꺼번에 답해도 질문 탭을 매번 읽지 않게)
  var cur = lnLiveCurrent_();
  var q = cur && cur.id === String(questionId) ? Object.assign({ open: true }, cur) : lnLive_(lnMust_('liveQuestions', questionId, '질문'));
  if (!q.open) throw new Error('이 질문은 끝났어요.');
  var v;
  if (q.kind === 'word') { v = lnClip_(value, 20).replace(/\s+/g, ' '); if (!v) throw new Error('한두 낱말로 써 주세요.'); }
  else if (q.kind === 'choice') { v = Math.round(Number(value)); if (!(v >= 0 && v < q.options.length)) throw new Error('하나를 골라 주세요.'); v = String(v); }
  else { v = Math.round(Number(value)); if (!(v >= 1 && v <= q.scaleMax)) throw new Error('점수를 골라 주세요.'); v = String(v); }
  var me = lnVoter_(q, String(acc.studentId));
  withLock_(function () { lnSaveLiveAnswer_(q.id, me, v); });
  return { mine: v };
}

/*
 * 실시간 질문 답 지도: 캐시 'lva:질문id' = {답한사람: [줄 id, 시트 줄 번호, 답]}
 * 지도가 있으면 그 질문의 답이 모두 들어 있어요(답은 answerLive 로만 생겨요). 그래서 30명이 동시에 답해도
 * 답 탭 전체를 매번 읽지 않아요. 줄 번호는 다른 줄이 지워지면 밀릴 수 있어서, 고치기 전에 그 줄의 id 를 확인해요.
 */
function lnAnsMapGet_(qid) {
  var raw = CacheService.getScriptCache().get('lva:' + qid);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}
function lnAnsMapPut_(qid, map) {
  var s = JSON.stringify(map);
  if (s.length < 90000) CacheService.getScriptCache().put('lva:' + qid, s, 21600); else lnAnsMapDrop_(qid);
}
function lnAnsMapDrop_(qid) { CacheService.getScriptCache().remove('lva:' + qid); }
/** 시트를 한 번 읽어서 지도를 새로 만들어요. */
function lnAnsMapBuild_(qid) {
  var sh = sheet_(classDb_(), 'liveAnswers');
  var values = sh.getDataRange().getValues(), h = values[0];
  var jq = h.indexOf('questionId'), js = h.indexOf('studentId'), jt = h.indexOf('text'), map = {};
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][jq]) !== String(qid)) continue;
    var t = values[i][jt];
    if (typeof t === 'string' && /^'[=+\-@\t\r]/.test(t)) t = t.slice(1);
    map[String(values[i][js])] = [String(values[i][0]), i + 1, String(t)];
  }
  return map;
}
/** 잠금 안에서 불러요. 한 사람 한 줄: 있으면 답만 고치고, 없으면 한 줄 더해요. */
function lnSaveLiveAnswer_(qid, me, v) {
  var ss = classDb_(), sh = sheet_(ss, 'liveAnswers');
  var map = lnAnsMapGet_(qid);
  var hit = map && map[me];
  if (hit) {
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    var jt = header.indexOf('text');
    var rowId = hit[1] <= sh.getLastRow() ? String(sh.getRange(hit[1], 1, 1, 1).getValues()[0][0]) : '';
    if (jt >= 0 && rowId === hit[0]) {
      sh.getRange(hit[1], jt + 1).setValue(cell_(v));
      forget_(ss, 'liveAnswers');
      map[me] = [hit[0], hit[1], v];
      lnAnsMapPut_(qid, map);
      return;
    }
    map = null; // 줄이 밀렸어요 → 새로 읽어요
  }
  if (!map) {
    map = lnAnsMapBuild_(qid);
    if (map[me]) {
      updateRecord_(ss, 'liveAnswers', map[me][0], { text: v });
      map[me][2] = v;
      lnAnsMapPut_(qid, map);
      return;
    }
  }
  var rec = appendRecord_(ss, 'liveAnswers', { questionId: qid, studentId: me, text: v, createdBy: 'student' });
  map[me] = [String(rec.id), sh.getLastRow(), v];
  lnAnsMapPut_(qid, map);
}

/* ================= 5. 설문 ================= */

var LN_Q_TYPES = ['single', 'multi', 'text', 'scale'];

function lnCleanQuestions_(qs) {
  var out = (qs || []).slice(0, 20).map(function (q) {
    var type = LN_Q_TYPES.indexOf(q && q.type) >= 0 ? q.type : 'single';
    var opts = type === 'single' || type === 'multi' ? (q.options || []).map(function (o) { return lnClip_(o, 60); }).filter(String).slice(0, 10) : [];
    return { type: type, q: lnClip_(q && q.q, 200), options: opts };
  }).filter(function (q) { return q.q && (q.type === 'text' || q.type === 'scale' || q.options.length >= 2); });
  if (!out.length) throw new Error('문항을 하나 이상 넣어 주세요. (고르는 문항은 보기 2개 이상)');
  return out;
}

function lnSurvey_(s) {
  return { id: s.id, title: String(s.title || ''), intro: String(s.intro || ''), questions: lnJson_(s.questions, []), anonymous: isTrue_(s.anonymous),
    open: isTrue_(s.open), closesAt: lnDate_(s.closesAt), forStudents: s.forStudents === '' || s.forStudents === undefined ? true : isTrue_(s.forStudents),
    forParents: isTrue_(s.forParents), t: lnStamp_(s.createdAt) };
}
function lnSurveys_() { return readTable_(classDb_(), 'surveys').map(lnSurvey_).sort(function (a, b) { return b.t - a.t; }); }
function lnSurveyLive_(s) { return s.open && (!s.closesAt || s.closesAt >= todayStr_()); }

function getSurveys() {
  requireTeacher_();
  var resp = readTable_(classDb_(), 'surveyResponses');
  return lnSurveys_().map(function (s) {
    var mine = resp.filter(function (r) { return String(r.surveyId) === s.id; });
    s.count = mine.length;
    s.parentCount = mine.filter(function (r) { return /^p:/.test(String(r.respondentId)) || String(r.createdBy) === 'parent'; }).length;
    s.live = lnSurveyLive_(s);
    return s;
  });
}

/** 교사: 설문 만들기·고치기. d = {title, intro, questions, anonymous, forStudents, forParents, closesAt, nonce} */
function saveSurvey(id, d) {
  requireTeacher_();
  d = d || {};
  var title = lnClip_(d.title, 100);
  if (!title) throw new Error('설문 이름을 써 주세요.');
  var rec = { title: title, intro: lnClip_(d.intro, 500), closesAt: lnDate_(d.closesAt), forStudents: d.forStudents !== false, forParents: !!d.forParents };
  if (!rec.forStudents && !rec.forParents) throw new Error('누구에게 받을지 골라 주세요.');
  var qs = lnCleanQuestions_(d.questions);
  if (id) {
    var old = lnSurvey_(lnMust_('surveys', id, '설문'));
    var had = readTable_(classDb_(), 'surveyResponses').some(function (r) { return String(r.surveyId) === String(id); });
    if (had) {
      if (JSON.stringify(old.questions) !== JSON.stringify(qs) || old.anonymous !== !!d.anonymous) throw new Error('답이 들어온 설문은 문항과 "이름 없이"를 바꿀 수 없어요.');
    } else { rec.questions = JSON.stringify(qs); rec.anonymous = !!d.anonymous; }
    updateRecord_(classDb_(), 'surveys', id, rec);
  } else if (lnOnce_(d.nonce)) appendRecord_(classDb_(), 'surveys', Object.assign(rec, { questions: JSON.stringify(qs), anonymous: !!d.anonymous, open: false }));
  return getSurveys();
}

function setSurveyOpen(id, open) {
  requireTeacher_();
  lnMust_('surveys', id, '설문');
  updateRecord_(classDb_(), 'surveys', id, { open: !!open });
  return getSurveys();
}

function deleteSurvey(id) {
  requireTeacher_();
  withLock_(function () {
    deleteRecords_(classDb_(), 'surveyResponses', function (r) { return String(r.surveyId) === String(id); });
    deleteRecords_(classDb_(), 'surveys', function (x) { return String(x.id) === String(id); });
  });
  return getSurveys();
}

/** 답을 문항에 맞게 정리해요. 고르는 문항과 척도는 꼭 답해야 해요. */
function lnCleanAnswers_(s, answers) {
  answers = Array.isArray(answers) ? answers : [];
  return s.questions.map(function (q, i) {
    var a = answers[i];
    if (q.type === 'single') { a = Math.round(Number(a)); if (!(a >= 0 && a < q.options.length) || answers[i] === '' || answers[i] === null || answers[i] === undefined) throw new Error((i + 1) + '번 문항을 골라 주세요.'); return a; }
    if (q.type === 'multi') {
      var arr = (Array.isArray(a) ? a : []).map(Number).filter(function (x, j, all) { return x >= 0 && x < q.options.length && Math.round(x) === x && all.indexOf(x) === j; }).sort();
      if (!arr.length) throw new Error((i + 1) + '번 문항을 하나 이상 골라 주세요.');
      return arr;
    }
    if (q.type === 'scale') { a = Math.round(Number(a)); if (!(a >= 1 && a <= 5)) throw new Error((i + 1) + '번 문항 점수를 골라 주세요.'); return a; }
    return lnClip_(a, 500);
  });
}

function lnRespondent_(s, rid) { return s.anonymous ? lnHash_('sv' + s.id, rid) : rid; }

function lnSaveResponse_(s, rid, answers, by) {
  if (!lnSurveyLive_(s)) throw new Error('설문이 끝났어요.');
  var clean = lnCleanAnswers_(s, answers);
  var me = lnRespondent_(s, rid);
  upsert_(classDb_(), 'surveyResponses', function (r) { return String(r.surveyId) === s.id && String(r.respondentId) === me; },
    function (old) { return old ? { answers: JSON.stringify(clean) } : { surveyId: s.id, respondentId: me, answers: JSON.stringify(clean), createdBy: by }; });
  return clean;
}

function lnSurveysFor_(rid, who) {
  var resp = readTable_(classDb_(), 'surveyResponses');
  return lnSurveys_().filter(function (s) { return lnSurveyLive_(s) && (who === 'parent' ? s.forParents : s.forStudents); }).slice(0, 10).map(function (s) {
    var me = lnRespondent_(s, rid);
    var mine = resp.filter(function (r) { return String(r.surveyId) === s.id && String(r.respondentId) === me; })[0];
    return { id: s.id, title: s.title, intro: s.intro, questions: s.questions, anonymous: s.anonymous, closesAt: s.closesAt, answers: mine ? lnJson_(mine.answers, null) : null };
  });
}

/** 학생: 지금 받는 설문과 내 답 (마감 전에는 고칠 수 있어요) */
function studentSurveys(token) {
  var acc = requireStudent_(token);
  lnNeed_('surveys');
  return lnSurveysFor_(String(acc.studentId), 'student');
}

function submitSurvey(token, surveyId, answers) {
  var acc = requireStudent_(token);
  lnNeed_('surveys');
  var s = lnSurvey_(lnMust_('surveys', surveyId, '설문'));
  if (!s.forStudents) throw new Error('학생 설문이 아니에요.');
  lnSaveResponse_(s, String(acc.studentId), answers, 'student');
  return studentSurveys(token);
}

/** 학부모 화면용 (agent C): 학부모 확인을 마친 뒤 studentId(자녀)로 불러요. */
function surveysForParent_(studentId) {
  if (!enabled_('surveys')) return [];
  return lnSurveysFor_('p:' + String(studentId), 'parent');
}
function submitParentSurvey_(studentId, surveyId, answers) {
  if (!enabled_('surveys')) throw new Error('설문 기능이 꺼져 있어요.');
  var s = lnSurvey_(lnMust_('surveys', surveyId, '설문'));
  if (!s.forParents) throw new Error('학부모 설문이 아니에요.');
  lnSaveResponse_(s, 'p:' + String(studentId), answers, 'parent');
  return surveysForParent_(studentId);
}

/** 교사: 결과 요약 + 표(내려받기용). 이름 없는 설문은 이름을 보내지 않아요. */
function surveyResults(id) {
  requireTeacher_();
  var s = lnSurvey_(lnMust_('surveys', id, '설문'));
  var names = {}; if (!s.anonymous) rosterList_().forEach(function (r) { names[r.key] = r; });
  var rows = readTable_(classDb_(), 'surveyResponses').filter(function (r) { return String(r.surveyId) === s.id; }).map(function (r) {
    var rid = String(r.respondentId), parent = /^p:/.test(rid) || String(r.createdBy) === 'parent';
    var st = s.anonymous ? null : names[rid.replace(/^p:/, '')];
    return { who: parent ? '학부모' : '학생', number: st ? st.number : 0, name: st ? st.name : '', answers: lnJson_(r.answers, []), t: s.anonymous ? 0 : lnStamp_(r.createdAt) };
  }).sort(function (a, b) { return (a.who < b.who ? -1 : a.who > b.who ? 1 : 0) || (a.number || 999) - (b.number || 999) || a.t - b.t; });
  s.summary = s.questions.map(function (q, i) {
    var o = { type: q.type, q: q.q, options: q.options, n: 0 };
    if (q.type === 'single' || q.type === 'multi') {
      o.counts = q.options.map(function () { return 0; });
      rows.forEach(function (r) { var a = r.answers[i]; if (a === undefined || a === null || a === '') return; o.n++; [].concat(a).forEach(function (x) { if (o.counts[x] !== undefined) o.counts[x]++; }); });
    } else if (q.type === 'scale') {
      o.counts = [0, 0, 0, 0, 0]; var sum = 0;
      rows.forEach(function (r) { var a = Number(r.answers[i]); if (a >= 1 && a <= 5) { o.counts[a - 1]++; sum += a; o.n++; } });
      o.avg = o.n ? Math.round(sum / o.n * 10) / 10 : 0;
    } else {
      o.texts = rows.map(function (r) { return String(r.answers[i] || ''); }).filter(String).slice(0, 200);
      o.n = o.texts.length;
    }
    return o;
  });
  s.rows = rows;
  s.students = lnStudents_().length;
  return s;
}

/* ================= 6. 앨범 ================= */

var LN_AUD = ['teacher', 'students', 'parents', 'all'];

function lnPhoto_(a) {
  return { id: a.id, albumName: String(a.albumName || '앨범'), caption: String(a.caption || ''), fileId: String(a.fileId || ''), thumbId: String(a.thumbId || ''),
    date: lnDate_(a.date) || fmtDate_(a.createdAt), audience: LN_AUD.indexOf(String(a.audience)) >= 0 ? String(a.audience) : 'teacher', t: lnStamp_(a.createdAt) };
}
function lnAlbum_() { return readTable_(classDb_(), 'album').map(lnPhoto_).sort(function (a, b) { return (b.date < a.date ? -1 : b.date > a.date ? 1 : 0) || b.t - a.t; }); }

function getAlbum() {
  requireTeacher_();
  var photos = lnAlbum_();
  var albums = [];
  photos.forEach(function (p) { if (albums.indexOf(p.albumName) < 0) albums.push(p.albumName); });
  var noConsent = readTable_(privateDb_(), 'roster').filter(function (r) { return !isTrue_(r.consentPhoto); })
    .map(function (r) { return { number: Number(r.number), name: String(r.name) }; }).sort(function (a, b) { return a.number - b.number; });
  return { photos: photos.slice(0, 600), albums: albums, noPhotoConsent: noConsent };
}

/** 교사: 사진 한 장을 앨범에 넣어요 (화면이 여러 장을 한 장씩 올려요) */
function addAlbumPhoto(albumName, caption, audience, date, photoId) {
  requireTeacher_();
  var ph = claimPhoto_('teacher', photoId);
  if (!ph) throw new Error('사진을 골라 주세요.');
  var rec = { albumName: lnClip_(albumName, 40) || '우리 반 앨범', caption: lnClip_(caption, 200), fileId: ph.fileId, thumbId: ph.thumbId,
    date: lnDate_(date) || todayStr_(), audience: LN_AUD.indexOf(audience) >= 0 ? audience : 'teacher' };
  return { id: appendRecord_(classDb_(), 'album', rec).id };
}

/** 교사: 설명·공개 범위·앨범 이름 고치기 */
function updateAlbumPhoto(id, patch) {
  requireTeacher_();
  lnMust_('album', id, '사진');
  patch = patch || {};
  var p = {};
  if (patch.caption !== undefined) p.caption = lnClip_(patch.caption, 200);
  if (patch.albumName !== undefined) p.albumName = lnClip_(patch.albumName, 40) || '우리 반 앨범';
  if (LN_AUD.indexOf(patch.audience) >= 0) p.audience = patch.audience;
  if (Object.keys(p).length) updateRecord_(classDb_(), 'album', id, p);
  return getAlbum();
}

/** 교사: 한 앨범 전체의 공개 범위 */
function setAlbumAudience(albumName, audience) {
  requireTeacher_();
  if (LN_AUD.indexOf(audience) < 0) throw new Error('보이는 사람을 골라 주세요.');
  withLock_(function () {
    lnAlbum_().forEach(function (p) { if (p.albumName === String(albumName) && p.audience !== audience) updateRecord_(classDb_(), 'album', p.id, { audience: audience }); });
  });
  return getAlbum();
}

function deleteAlbumPhoto(id) {
  requireTeacher_();
  var a = lnFind_('album', id);
  if (a) { trashPhotos_([a.fileId, a.thumbId]); deleteRecord_(classDb_(), 'album', id); }
  return getAlbum();
}

/** 학생: 학생에게 공개한 사진 (앨범별) */
function studentAlbum(token) {
  requireStudent_(token);
  lnNeed_('album');
  return lnAlbum_().filter(function (p) { return p.audience === 'students' || p.audience === 'all'; }).slice(0, 300)
    .map(function (p) { return { id: p.id, albumName: p.albumName, caption: p.caption, fileId: p.fileId, thumbId: p.thumbId, date: p.date }; });
}

/** 학부모 화면용 (agent C): 학부모에게 공개한 사진 목록. 사진 내용은 parentThumbs_ / parentPhoto_ 로 */
function albumForParent_() {
  if (!enabled_('album')) return [];
  return lnAlbum_().filter(function (p) { return p.audience === 'parents' || p.audience === 'all'; }).slice(0, 300)
    .map(function (p) { return { id: p.id, albumName: p.albumName, caption: p.caption, fileId: p.fileId, thumbId: p.thumbId, date: p.date }; });
}
