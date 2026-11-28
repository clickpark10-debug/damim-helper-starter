/**
 * 담임 도우미 - 교사 홈과 학생 홈에 필요한 정보를 한 번에 모아요.
 */

function enabled_(id) {
  return enabledMap_()[id] === true;
}
/** 켜진 기능 {id: true}. 학생 화면이 자주 물어봐도 시트를 덜 읽게 60초 기억해요 (설정을 바꾸면 바로 새로 읽어요). */
function enabledMap_() {
  var db = String(props_().getProperty('CLASS_DB_ID') || '');
  return cached_('cfg', 'mods:' + db.slice(-12), 60, function () {
    var m = {};
    parseModules_(classInfo_().enabledModules).forEach(function (x) { if (x.on) m[x.id] = true; });
    return m;
  });
}

/** 교사 홈 대시보드 */
function getDashboard() {
  requireTeacher_();
  if (enabled_('talk')) flushAnon_();
  if (enabled_('assign') || enabled_('boards')) sweepPhotos_();
  var d = {};
  if (enabled_('notes')) d.notes = getNotes().notes.slice(0, 3);
  if (enabled_('board')) d.notices = activeNotices_();
  if (enabled_('calendar')) d.events = upcomingEvents_(false, 7).slice(0, 6);
  if (enabled_('submit')) {
    var gt = getTasks();
    d.tasks = gt.tasks.slice(0, 4);
    d.often = gt.often.slice(0, 8);
  }
  if (enabled_('roles')) {
    var r = getRoles();
    d.roles = { current: r.current.slice(0, 5), nextDate: r.nextDate, count: r.roles.length };
  }
  if (enabled_('records')) {
    d.obs = obsStats_(obsList_(), rosterList_());
  }
  if (enabled_('talk') || enabled_('counsel') || enabled_('submit') || enabled_('conflict')) d.todo = weekTodo_().slice(0, 10);
  if (enabled_('mood') || enabled_('belonging') || enabled_('friends')) {
    var soc = getSocial();
    d.social = { moodToday: soc.mood ? soc.mood.today : null, watch: soc.watch.slice(0, 6), newHelp: soc.newHelp || 0 };
  }
  d.rosterCount = rosterList_().length;
  return d;
}

/** 학생 홈 (자기 것만) */
function studentHome(token) {
  var acc = requireStudent_(token);
  var h = {};
  if (enabled_('board')) h.notices = activeNotices_().map(function (n) { return { body: n.body, pinned: n.pinned }; });
  if (enabled_('notes')) h.notes = myNotes_(acc).slice(0, 3);
  if (enabled_('roles')) h.role = myRole_(acc);
  if (enabled_('submit')) h.tasks = myTasks_(acc);
  if (enabled_('calendar')) h.events = upcomingEvents_(true, 7).slice(0, 4).map(function (e) { return { date: e.date, title: e.title, kind: e.kind }; });
  if (enabled_('mood')) { h.moodOn = true; h.mood = myMoodToday_(acc); }
  if (enabled_('timetable') && neisReady_()) {
    var tt = todayTimetable_();
    // 학생에게는 오류 문구를 보여 주지 않고, 받은 것만 보여요.
    if (!tt.error && ((tt.periods || []).length || (tt.meal || []).length)) h.timetable = { periods: tt.periods || [], meal: tt.meal || [] };
  }
  if (enabled_('seating')) h.seat = mySeat_(acc);
  h.tts = enabled_('tts');
  return h;
}
