/**
 * 담임 도우미 - 로그인한 사람 확인과 권한 검사
 * 권한 검사는 항상 여기(서버)에서 해요. 브라우저에서 온 값은 믿지 않아요.
 */

function myEmail_() {
  return String(Session.getActiveUser().getEmail() || '').toLowerCase();
}

/** 접속한 사람이 교사인지, 학생인지, 등록 안 된 사람인지 알려줘요. */
function whoAmI_() {
  var email = myEmail_();
  if (!email) return { role: 'unknown', email: '' };

  var teacher = readTable_(commonDb_(), 'teachers').filter(function (t) {
    return String(t.email).toLowerCase() === email && t.active !== false;
  })[0];
  if (teacher) {
    return { role: 'teacher', email: email, teacher: teacher, cls: teacher.classId ? getClass_(teacher.classId) : null };
  }

  var found = findStudent_(email);
  if (found) return { role: 'student', email: email, student: found.student, cls: found.cls };

  return { role: 'unknown', email: email };
}

/** 학생 계정이 어느 반인지 찾아요. 한 번 찾으면 6시간 기억해요. */
function findStudent_(email) {
  var cache = CacheService.getScriptCache();
  var key = 'stu:' + email;
  var classes = readTable_(commonDb_(), 'classes');
  var cachedClassId = cache.get(key);
  var list = cachedClassId
    ? classes.filter(function (c) { return String(c.classId) === cachedClassId; })
    : classes;
  for (var i = 0; i < list.length; i++) {
    var c = list[i];
    if (!c.classDbId) continue;
    var st = readTable_(SpreadsheetApp.openById(c.classDbId), 'students').filter(function (s) {
      return String(s.email).toLowerCase() === email && s.status !== 'moved';
    })[0];
    if (st) {
      cache.put(key, String(c.classId), 21600);
      return { student: st, cls: c };
    }
  }
  if (cachedClassId) { cache.remove(key); return findStudent_(email); }
  return null;
}

function requireTeacher_() {
  var me = whoAmI_();
  if (me.role !== 'teacher') throw new Error('선생님만 할 수 있어요.');
  return me;
}

/** 우리 반 담임만 통과해요. */
function requireHomeroom_() {
  var me = requireTeacher_();
  if (!me.cls) throw new Error('담임 학급이 정해져 있지 않아요. 관리자에게 학급 배정을 요청해 주세요.');
  if (String(me.cls.homeroomEmail).toLowerCase() !== me.email) throw new Error('이 학급의 담임 선생님만 할 수 있어요.');
  return me;
}
