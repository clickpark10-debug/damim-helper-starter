/**
 * 담임 도우미 - 사진 보관 (3.0.0)
 *
 * 사진은 브라우저에서 미리 줄여서(긴 변 1600px, 작은 사진 360px) 보내요.
 * 서버는 우리 반 폴더 안 "사진" 폴더에 비공개 파일로 저장해요. (공유 링크를 만들지 않아요)
 * 화면에 보일 때는 서버가 파일을 읽어서 data URL 로 보내요. 그래서 링크가 밖으로 새지 않아요.
 *
 * 쓰는 순서 (다른 기능도 똑같이 쓰면 돼요)
 *   1. 화면: DH.pickPhotos() → DH.uploadPhotos(token, list) → [{fileId, thumbId}]
 *   2. 서버: 기록을 저장할 때 claimPhoto_(who, fileId) 로 "방금 이 사람이 올린 사진"인지 확인
 *   3. 보여 줄 때: getThumbs(token, [id...]) / getPhoto(token, id) — photoAllowed_ 가 볼 수 있는 사진만 돌려줘요
 */

var PHOTO_MAX_BYTES = 4 * 1024 * 1024;   // 줄인 뒤 큰 사진 최대 4MB
var THUMB_MAX_BYTES = 400 * 1024;        // 작은 사진 최대 400KB
var THUMB_BATCH = 12;                    // 한 번에 보내는 작은 사진 수
var STUDENT_UPLOADS_PER_HOUR = 20;       // 학생 한 명이 한 시간에 올릴 수 있는 사진 수
var PHOTO_CLAIM_SEC = 2 * 3600;          // 올린 뒤 2시간 안에 기록에 붙여야 해요

/** 우리 반 폴더 안의 "사진" 폴더 (없으면 만들어요). 폴더 ID 는 스크립트 속성 PHOTO_FOLDER_ID 에 기억해요. */
function photoFolder_() {
  var p = props_();
  var id = p.getProperty('PHOTO_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var parent = null;
  var fid = p.getProperty('FOLDER_ID');
  if (fid) { try { parent = DriveApp.getFolderById(fid); } catch (e) { parent = null; } }
  if (!parent) {
    try { var ps = DriveApp.getFileById(p.getProperty('CLASS_DB_ID')).getParents(); if (ps.hasNext()) parent = ps.next(); } catch (e) {}
  }
  if (!parent) parent = DriveApp.getRootFolder();
  var it = parent.getFoldersByName('사진');
  var folder = it.hasNext() ? it.next() : parent.createFolder('사진');
  p.setProperty('PHOTO_FOLDER_ID', folder.getId());
  return folder;
}

/** data URL → {mime, bytes}. JPEG·PNG 만 받아요. */
function parseImageDataUrl_(dataUrl, maxBytes) {
  var m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('JPG·PNG 사진만 올릴 수 있어요.');
  if (m[2].length * 3 / 4 > maxBytes * 1.02) throw new Error('사진이 너무 커요. (' + Math.round(maxBytes / 1024 / 1024 * 10) / 10 + 'MB 안으로)');
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > maxBytes) throw new Error('사진이 너무 커요.');
  return { mime: m[1], bytes: bytes };
}

/** 사진 한 장(큰 사진 + 작은 사진)을 비공개 파일로 저장해요. */
function savePhotoFiles_(full, thumb, label) {
  var a = parseImageDataUrl_(full, PHOTO_MAX_BYTES);
  var b = parseImageDataUrl_(thumb || full, THUMB_MAX_BYTES);
  var folder = photoFolder_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd') + '-' + Utilities.getUuid().slice(0, 6);
  var name = (label || 'photo') + '-' + stamp;
  var f1 = folder.createFile(Utilities.newBlob(a.bytes, a.mime, name + (a.mime === 'image/png' ? '.png' : '.jpg')));
  var f2 = folder.createFile(Utilities.newBlob(b.bytes, b.mime, name + '-small' + (b.mime === 'image/png' ? '.png' : '.jpg')));
  [f1, f2].forEach(function (f) { try { f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e) {} });
  return { fileId: f1.getId(), thumbId: f2.getId() };
}

/** 누가 올렸는지: 선생님 'teacher', 학생은 학생 ID */
function photoWho_(token) {
  if (token) { var acc = requireStudent_(token); return { who: String(acc.studentId), acc: acc }; }
  requireTeacher_();
  return { who: 'teacher', acc: null };
}

/**
 * 사진 올리기 (선생님: token 없이, 학생: token). 줄인 큰 사진과 작은 사진 data URL 을 받아요.
 * 돌려준 fileId 는 2시간 안에 기록(과제 제출, 보드 글 등)에 붙여야 해요.
 */
function uploadPhoto(token, full, thumb) {
  var w = photoWho_(token);
  if (w.acc) {
    if (!enabled_('assign') && !enabled_('boards')) throw new Error('지금은 사진을 올릴 수 없어요.');
    var c = CacheService.getScriptCache(), k = 'phn:' + w.who;
    var n = Number(c.get(k) || 0);
    if (n >= STUDENT_UPLOADS_PER_HOUR) throw new Error('사진을 너무 많이 올렸어요. 조금 있다가 다시 해 주세요.');
    c.put(k, String(n + 1), 3600);
    var dk = 'phd:' + todayStr_() + ':' + w.who, dn = Number(c.get(dk) || 0);
    if (dn >= 60) throw new Error('오늘은 사진을 더 올릴 수 없어요. 내일 다시 해 주세요.');
    c.put(dk, String(dn + 1), 26 * 3600);
  }
  var ids = savePhotoFiles_(full, thumb, w.who === 'teacher' ? 't' : 's');
  CacheService.getScriptCache().put('ph:' + w.who + ':' + ids.fileId, ids.thumbId, PHOTO_CLAIM_SEC);
  return ids;
}

/** 방금 그 사람이 올린 사진인지 확인하고 {fileId, thumbId} 를 돌려줘요. 다른 사람 사진을 붙이지 못하게 해요. */
function claimPhoto_(who, fileId) {
  fileId = String(fileId || '');
  if (!fileId) return null;
  var c = CacheService.getScriptCache(), k = 'ph:' + who + ':' + fileId;
  var thumb = c.get(k);
  if (!thumb) throw new Error('사진을 다시 올려 주세요. (올린 지 오래됐어요)');
  c.remove(k);
  return { fileId: fileId, thumbId: String(thumb) };
}

/** 사진 파일을 휴지통으로 (기록을 지울 때) */
function trashPhotos_(ids) {
  (ids || []).forEach(function (id) {
    if (!id) return;
    try { DriveApp.getFileById(String(id)).setTrashed(true); } catch (e) {}
  });
}

/**
 * 올렸지만 어디에도 붙이지 않은 사진을 휴지통으로 (올린 지 3시간 넘은 것만). 담임 홈을 열 때 6시간에 한 번.
 * 휴지통은 30일 뒤에 저절로 비워져요.
 */
function sweepPhotos_() {
  var c = CacheService.getScriptCache();
  if (c.get('phsweep')) return 0;
  c.put('phsweep', '1', 6 * 3600);
  var n = 0;
  try {
    var used = photoAllowed_(null);
    var cut = Date.now() - 3 * 3600 * 1000;
    var it = photoFolder_().getFiles();
    var start = Date.now();
    while (it.hasNext() && Date.now() - start < 20000) {
      var f = it.next();
      if (used[f.getId()] || f.getDateCreated().getTime() > cut) continue;
      f.setTrashed(true); n++;
    }
  } catch (e) { Logger.log('사진 정리 실패: ' + e.message); }
  return n;
}

function phSplit_(v) { return String(v || '').split(',').map(function (x) { return x.trim(); }).filter(String); }

/**
 * 이 사람이 볼 수 있는 사진 ID 모음 {id: true}
 * who = 'teacher' 이면 우리 반 기록에 붙은 모든 사진, 학생이면 학생에게 보이는 사진과 자기 제출물만.
 */
function photoAllowed_(acc) {
  // 사진 탭(자료·제출물·보드·앨범)이나 기능 설정이 바뀌면 버전이 바뀌어서 바로 새로 모아요.
  var db = String(props_().getProperty('CLASS_DB_ID') || '');
  var ids = cached_(['ph', 'cfg'], 'pa:' + db.slice(-12) + ':' + (acc ? 's:' + String(acc.studentId) : 'teacher'), 60, function () {
    return Object.keys(photoAllowedFresh_(acc));
  });
  var ok = {};
  ids.forEach(function (x) { ok[x] = true; });
  return ok;
}
function photoAllowedFresh_(acc) {
  var ss = classDb_(), ok = {};
  function put() { for (var i = 0; i < arguments.length; i++) phSplit_(arguments[i]).forEach(function (x) { ok[x] = true; }); }
  var teacher = !acc;
  var sid = acc ? String(acc.studentId) : '';
  function tryRead(tab) { try { return readTable_(ss, tab); } catch (e) { return []; } }
  if (teacher || enabled_('materials')) tryRead('materials').forEach(function (m) { if (teacher || m.visible === '' || isTrue_(m.visible)) put(m.fileId, m.thumbId); });
  if (teacher || enabled_('assign')) tryRead('assignmentSubs').forEach(function (s) { if (teacher || String(s.studentId) === sid) put(s.fileIds, s.thumbIds); });
  if (teacher || enabled_('boards')) tryRead('boardPosts').forEach(function (p) {
    if (teacher || String(p.authorId) === sid || ((p.approved === '' || isTrue_(p.approved)) && !isTrue_(p.hidden))) put(p.fileId, p.thumbId);
  });
  if (teacher || enabled_('album')) tryRead('album').forEach(function (a) {
    var au = String(a.audience || 'teacher');
    if (teacher || au === 'students' || au === 'all') put(a.fileId, a.thumbId);
  });
  return ok;
}

function photoDataUrl_(id) {
  var blob = DriveApp.getFileById(String(id)).getBlob();
  var mime = blob.getContentType() || 'image/jpeg';
  if (!/^image\/(jpeg|png)$/.test(mime)) mime = 'image/jpeg';
  return 'data:' + mime + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

/** 작은 사진 여러 장 (최대 12장씩). 볼 수 없는 사진은 빠져요. → {id: dataUrl} */
function getThumbs(token, ids) {
  var w = photoWho_(token);
  var ok = photoAllowed_(w.acc);
  var out = {};
  (ids || []).map(String).filter(function (x, i, arr) { return x && arr.indexOf(x) === i; }).slice(0, THUMB_BATCH).forEach(function (id) {
    if (!ok[id]) return;
    try { out[id] = photoDataUrl_(id); } catch (e) { out[id] = ''; }
  });
  return out;
}

/** 큰 사진 한 장 (누르면 크게 보기) */
function getPhoto(token, id) {
  var w = photoWho_(token);
  if (!photoAllowed_(w.acc)[String(id)]) throw new Error('볼 수 없는 사진이에요.');
  return photoDataUrl_(id);
}

/** 학부모 화면용 (agent C 가 학부모 확인을 마친 뒤 불러요): 학부모에게 공개한 앨범 사진인지 확인하고 작은 사진들 */
function parentThumbs_(ids) {
  var ok = {};
  readTable_(classDb_(), 'album').forEach(function (a) { var au = String(a.audience); if (au === 'parents' || au === 'all') { ok[String(a.fileId)] = true; ok[String(a.thumbId)] = true; } });
  var out = {};
  (ids || []).map(String).slice(0, THUMB_BATCH).forEach(function (id) { if (ok[id]) { try { out[id] = photoDataUrl_(id); } catch (e) { out[id] = ''; } } });
  return out;
}
function parentPhoto_(id) {
  var ok = readTable_(classDb_(), 'album').some(function (a) { var au = String(a.audience); return (au === 'parents' || au === 'all') && (String(a.fileId) === String(id) || String(a.thumbId) === String(id)); });
  if (!ok) throw new Error('볼 수 없는 사진이에요.');
  return photoDataUrl_(id);
}

/** 교사: 사진 폴더 주소 (설정 카드) */
function getPhotoFolderInfo() {
  requireTeacher_();
  var f = photoFolder_();
  var url = ''; try { url = f.getUrl(); } catch (e) {}
  return { url: url, name: '사진' };
}
