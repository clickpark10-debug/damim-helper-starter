/**
 * 담임 도우미 - 학생 알림판
 */

function noticeList_() {
  return readTable_(classDb_(), 'notices').map(function (n) {
    return { id: n.id, body: String(n.body), startDate: fmtDate_(n.startDate), endDate: fmtDate_(n.endDate), pinned: isTrue_(n.pinned) };
  });
}

function activeNotices_() {
  var today = todayStr_();
  return noticeList_().filter(function (n) { return n.startDate <= today && (!n.endDate || n.endDate >= today); })
    .sort(function (a, b) { return (b.pinned - a.pinned) || (b.startDate < a.startDate ? -1 : 1); });
}

/** 교사: 지금 보이는 공지, 예약된 공지, 최근 끝난 공지 */
function getNotices() {
  requireTeacher_();
  var today = todayStr_();
  var all = noticeList_();
  return {
    active: activeNotices_(),
    upcoming: all.filter(function (n) { return n.startDate > today; }).sort(function (a, b) { return a.startDate < b.startDate ? -1 : 1; }),
    past: all.filter(function (n) { return n.endDate && n.endDate < today; }).sort(function (a, b) { return a.endDate < b.endDate ? 1 : -1; }).slice(0, 10)
  };
}

/** 교사: 공지 올리기. 기간을 비우면 오늘 하루만 보여요. */
function addNotice(body, startDate, endDate, pinned) {
  requireTeacher_();
  body = String(body || '').trim();
  if (!body) throw new Error('공지 내용을 써 주세요.');
  if (body.length > 300) throw new Error('공지는 300자 안으로 써 주세요.');
  var start = startDate || todayStr_();
  var end = endDate || start;
  if (end < start) throw new Error('끝나는 날이 시작하는 날보다 빨라요.');
  appendRecord_(classDb_(), 'notices', { body: body, startDate: start, endDate: end, pinned: !!pinned });
  return getNotices();
}

function deleteNotice(id) {
  requireTeacher_();
  deleteRecord_(classDb_(), 'notices', id);
  return getNotices();
}
