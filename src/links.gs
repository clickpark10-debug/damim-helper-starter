/**
 * 담임 도우미 - 바로가기 (3.0.0)
 * 자주 쓰는 사이트를 모아요. 보이는 곳: teacher(선생님만) / student(학생만) / all(모두)
 * 학교 공통 DB에 수학 코스웨어·글봄 주소가 있으면 함께 보여요.
 */

function linkRows_() {
  return readTable_(classDb_(), 'links').map(function (l) {
    return { id: l.id, title: String(l.title || ''), url: String(l.url || ''), audience: String(l.audience || 'all'), order: Number(l.order) || 0 };
  }).sort(function (a, b) { return a.order - b.order; });
}

/** role: 'teacher' | 'student' — 화면에 보일 바로가기 */
function linksFor_(role) {
  if (!enabled_('links')) return [];
  var out = [];
  var school = schoolSettings_();
  if (role !== 'parent' && safeUrl_(school.mathUrl)) out.push({ title: '수학 코스웨어', url: safeUrl_(school.mathUrl), school: true });
  if (role !== 'parent' && safeUrl_(school.geulbomUrl)) out.push({ title: '글봄', url: safeUrl_(school.geulbomUrl), school: true });
  linkRows_().forEach(function (l) {
    if (l.audience === 'all' || l.audience === role) out.push({ title: l.title, url: l.url });
  });
  return out;
}

/** 교사: 바로가기 목록 */
function getLinks() {
  requireTeacher_();
  return { links: linkRows_(), school: linksFor_('teacher').filter(function (l) { return l.school; }) };
}

/** 공통 DB 등에서 읽은 주소: 이상하면 빈 칸 */
function safeUrl_(url) { if (!url) return ''; try { return cleanUrl_(url); } catch (e) { return ''; } }

function cleanUrl_(url) {
  url = String(url || '').trim();
  if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(url)) throw new Error('주소를 다시 확인해 주세요. (https:// 로 시작해요)');
  return url;
}

function saveLink(id, title, url, audience) {
  requireTeacher_();
  title = String(title || '').trim();
  if (!title) throw new Error('이름을 써 주세요.');
  url = cleanUrl_(url);
  if (['teacher', 'student', 'all'].indexOf(audience) < 0) audience = 'all';
  if (id) updateRecord_(classDb_(), 'links', id, { title: title, url: url, audience: audience });
  else appendRecord_(classDb_(), 'links', { title: title, url: url, audience: audience, order: linkRows_().length + 1 });
  return getLinks();
}

function deleteLink(id) {
  requireTeacher_();
  deleteRecord_(classDb_(), 'links', id);
  return getLinks();
}

/** 순서 바꾸기: dir = -1(위로) / 1(아래로) */
function moveLink(id, dir) {
  requireTeacher_();
  var list = linkRows_();
  var i = list.map(function (l) { return l.id; }).indexOf(id), j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return getLinks();
  var t = list[i]; list[i] = list[j]; list[j] = t;
  withLock_(function () { list.forEach(function (l, k) { if (l.order !== k + 1) updateRecord_(classDb_(), 'links', l.id, { order: k + 1 }); }); });
  return getLinks();
}
