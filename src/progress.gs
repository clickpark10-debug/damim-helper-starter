/**
 * 담임 도우미 - 진도표와 주간학습안내 (3.1)
 *
 * 진도표(progress): 한 줄 = 한 차시. 과목마다 학기별로 순서(seq)대로 적어 두면,
 *   연간시간표(annualSlots_, course.gs)에 그 과목이 들어 있는 칸에 날짜·교시 순서대로 차례로 놓여요.
 *   - 행사 칸(kind = event)은 건너뛰어요. (행사 시간은 진도를 나가지 않아요)
 *   - "날짜·진도 고정"(fixedDate, fixedPeriod) 한 줄은 그 칸에 먼저 놓고, 나머지가 남은 칸을 채워요.
 *   - 재구성으로 뺀 줄(skip)은 놓지 않아요.
 *   - 창체는 영역(자율·자치활동, 동아리활동, 진로활동)을 과목 칸에 적고, 시간표의 "창체" 칸에 함께 놓여요.
 * 주간학습안내(weeklyNotes): 주마다 한 줄. 시간표·진도는 위의 배치로 저절로 채우고, 아침활동·알림·준비물·숙제만 적어요.
 *   "학생·학부모에게 보이기"를 켠 주만 학생·학부모에게 보여요.
 *
 * 교과서 진도 내용은 출판사 자료라서 미리 넣지 않아요. 선생님이 붙여넣어요.
 */

var PG_CHANG = '창체';
var PG_AREAS = ['자율·자치활동', '동아리활동', '진로활동'];
var PG_DEFAULT_SUBJECTS = ['국어', '사회', '도덕', '수학', '과학', '체육', '음악', '미술', '영어', '창체'];
var PG_LIM = { unit: 100, content: 200, pages: 30, standards: 300, keyword: 100, note: 200, reason: 200, groupTheme: 40 };
var PG_MAX_PER_TERM = 400;   // 과목·학기마다 최대 차시 수
var PG_MAX_TOTAL = 5000;     // 진도표 전체 최대 줄 수
var PG_EDIT_FIELDS = ['unit', 'content', 'pages', 'standards', 'keyword', 'note', 'reason', 'groupTheme'];
var WK_TEXT_LIM = { notice: 1000, materials: 500, homework: 500, schoolNotice: 1000, morning: 100, cell: 100 };
var WK_DAYS = ['', '월', '화', '수', '목', '금', '토'];
var WK_OFF = { vacation: '방학', holiday: '공휴일', schoolHoliday: '재량휴업일', weekend: '쉬는 날', noClass: '수업 없는 날' };

// 주제어 기본 목록 (학교 기준에 맞게 설정 → 기능별 설정에서 고쳐요)
// 범교과: 2022 개정 교육과정 범교과 학습 주제 10개 + 디지털 소양(기초 소양)
// 안전: 학교안전교육 7대 영역, 목표 시간은 초등 연간 기준(51시간)을 기본값으로 넣었어요.
var PG_DEFAULT_KEYWORDS = [
  { name: '안전·건강 교육', group: '범교과', target: 0, words: '안전,건강,위생,질병,영양' },
  { name: '인성 교육', group: '범교과', target: 0, words: '배려,존중,예절,협동,책임,정직,효,나눔' },
  { name: '진로 교육', group: '범교과', target: 0, words: '진로,직업,꿈,미래,일하는' },
  { name: '민주 시민 교육', group: '범교과', target: 0, words: '민주,선거,투표,회의,시민,규칙,자치' },
  { name: '인권 교육', group: '범교과', target: 0, words: '인권,권리,차별,평등' },
  { name: '다문화 교육', group: '범교과', target: 0, words: '다문화,다양한 문화,다른 나라,세계' },
  { name: '통일 교육', group: '범교과', target: 0, words: '통일,북한,분단,이산' },
  { name: '독도 교육', group: '범교과', target: 0, words: '독도,영토' },
  { name: '경제·금융 교육', group: '범교과', target: 0, words: '경제,돈,용돈,시장,소비,저축,금융,생산' },
  { name: '환경·지속가능발전 교육', group: '범교과', target: 0, words: '환경,기후,재활용,쓰레기,생태,지구,에너지' },
  { name: '디지털 소양', group: '범교과', target: 0, words: '디지털,인터넷,컴퓨터,스마트폰,코딩,정보,누리집,인공지능' },
  { name: '생활안전', group: '안전', target: 12, words: '생활 안전,놀이터,화재,실험,시설' },
  { name: '교통안전', group: '안전', target: 11, words: '교통,횡단보도,자전거,보행' },
  { name: '폭력예방·신변보호', group: '안전', target: 8, words: '폭력,학교폭력,유괴,성폭력,신변' },
  { name: '약물·사이버 중독 예방', group: '안전', target: 10, words: '약물,중독,흡연,음주,게임' },
  { name: '재난안전', group: '안전', target: 6, words: '재난,지진,태풍,홍수,대피' },
  { name: '직업안전', group: '안전', target: 2, words: '직업 안전,작업' },
  { name: '응급처치', group: '안전', target: 2, words: '응급,심폐소생,상처' }
];

/* ================= 공통 도우미 ================= */

function pgNeed_(id, name) {
  PG_MEMO_ = {}; // 한 번 부를 때마다 새로 계산해요 (시간표가 바뀌었을 수 있어요)
  if (!enabled_(id)) throw new Error(name + ' 기능이 꺼져 있어요. 설정 → 기능 켜고 끄기에서 켜 주세요.');
}
/** 쓰기 함수: 기능 확인 + 학생·학부모 주간학습안내 캐시를 버리라고 적어 둬요(잠금이 끝날 때 버전이 바뀌어요). */
function pgW_(id, name) { pgNeed_(id, name); pgTouch_(); }
function pgTouch_() { if (typeof TOUCHED_ !== 'undefined') TOUCHED_.pgw = true; }
function pgClip_(v, n) { return String(v === undefined || v === null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, n); }
function pgLong_(v, n) { return String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').replace(/\t/g, ' ').trim().slice(0, n); }
function pgIso_(v) { var s = fmtDate_(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }
function pgTerm_(t) {
  t = Number(t);
  if (t === 1 || t === 2) return t;
  var m = Number(todayStr_().slice(5, 7));
  return m >= 3 && m <= 8 ? 1 : 2;
}
function pgIsArea_(s) { return PG_AREAS.indexOf(String(s)) >= 0; }
/** 같은 칸에 놓이는 묶음: 창체 영역은 모두 '창체' 한 묶음 */
function pgStream_(subject) { subject = String(subject || ''); return pgIsArea_(subject) || subject.indexOf(PG_CHANG + '/') === 0 ? PG_CHANG : subject; }
function pgSubject_(s) {
  s = pgClip_(s, 30);
  if (!s) throw new Error('과목을 골라 주세요.');
  return s;
}

// 한 번 실행하는 동안 시간표·진도 배치를 한 번만 계산해요. 쓰고 나면 pgReset_ 로 버려요.
var PG_MEMO_ = {};
function pgReset_() { PG_MEMO_ = {}; forget_(classDb_(), 'progress'); }

function pgRow_(r) {
  return {
    id: String(r.id), subject: String(r.subject || ''), term: Number(r.term) || 1, seq: Number(r.seq) || 0,
    unit: String(r.unit || ''), content: String(r.content || ''), pages: String(r.pages || ''), standards: String(r.standards || ''),
    keyword: String(r.keyword || ''), fixedDate: pgIso_(r.fixedDate), fixedPeriod: Number(r.fixedPeriod) || '', note: String(r.note || ''),
    reason: String(r.reason || ''), groupTheme: String(r.groupTheme || ''), skip: isTrue_(r.skip)
  };
}
function pgRows_() {
  if (!PG_MEMO_.rows) PG_MEMO_.rows = readTable_(classDb_(), 'progress').map(pgRow_);
  return PG_MEMO_.rows;
}
function pgSort_(a, b) { return a.term - b.term || a.seq - b.seq || (a.id < b.id ? -1 : 1); }

/** 연간시간표 칸 (course.gs 가 없으면 빈 목록) */
function pgSlots_() {
  if (PG_MEMO_.slots) return PG_MEMO_.slots;
  var list = [];
  if (typeof annualSlots_ === 'function') {
    try { list = annualSlots_() || []; } catch (e) { list = []; }
  }
  PG_MEMO_.slots = list.map(function (s) {
    return { id: String(s.id || ''), date: pgIso_(s.date), period: Number(s.period) || 0, subject: String(s.subject || ''), kind: String(s.kind || 'base'),
      eventId: String(s.eventId || ''), memo: String(s.memo || ''), autonomyId: String(s.autonomyId || '') };
  }).filter(function (s) { return s.date && s.period > 0 && s.subject; })
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.period - b.period; });
  return PG_MEMO_.slots;
}

/** 날짜 → {term, kind, name}. course.gs 의 schoolDays_ 가 없으면 3~8월 1학기로 셈해요. */
function pgDays_() {
  if (PG_MEMO_.days) return PG_MEMO_.days;
  var m = {}, ev = {};
  if (typeof schoolDays_ === 'function') {
    try {
      (schoolDays_() || []).forEach(function (d) {
        var k = pgIso_(d.date);
        if (!k) return;
        var evs = [];
        (d.events || []).forEach(function (e) {
          if (!e) return;
          if (e.id) ev[String(e.id)] = String(e.title || '');
          if (e.title) evs.push({ title: String(e.title), kind: String(e.kind || '') });
        });
        m[k] = { term: Number(d.term) || 0, kind: String(d.kind || ''), name: String(d.name || ''), events: evs, periods: Number(d.periods) || 0, short: !!d.short, long: !!d.long };
      });
    } catch (e) {}
  }
  PG_MEMO_.days = m;
  PG_MEMO_.events = ev;
  return m;
}
function pgTermOf_(iso) {
  var d = pgDays_()[iso];
  if (d && (d.term === 1 || d.term === 2)) return d.term;
  var mo = Number(iso.slice(5, 7));
  return mo >= 3 && mo <= 8 ? 1 : 2;
}
function pgKey_(date, period) { return date + '|' + Number(period); }

/**
 * 진도 배치 계산
 * byId[줄 id] = {date, period, conflict}, bySlot['날짜|교시'] = 줄 id, sum['묶음|학기'] = {slots, events, rows, mapped, leftover, empty, firstEmpty, fixed}
 */
function pgMap_() {
  if (PG_MEMO_.map) return PG_MEMO_.map;
  var slots = pgSlots_(), rows = pgRows_();
  var bySlotAll = {};
  slots.forEach(function (s) { bySlotAll[pgKey_(s.date, s.period)] = s; });
  var pools = {}, groups = {}, sum = {};
  function key(stream, term) { return stream + '|' + term; }
  function ensure(k) { if (!sum[k]) sum[k] = { slots: 0, events: 0, rows: 0, skipped: 0, mapped: 0, leftover: 0, empty: 0, fixed: 0, firstEmpty: '' }; return sum[k]; }
  slots.forEach(function (s) {
    var k = key(pgStream_(s.subject), pgTermOf_(s.date));
    var st = ensure(k);
    if (s.kind === 'event') { st.events++; return; }
    (pools[k] = pools[k] || []).push(s);
    st.slots++;
  });
  rows.forEach(function (r) {
    var k = key(pgStream_(r.subject), r.term);
    var st = ensure(k);
    if (r.skip) { st.skipped++; return; }
    (groups[k] = groups[k] || []).push(r);
    st.rows++;
  });
  var byId = {}, bySlot = {};
  Object.keys(groups).forEach(function (k) {
    var list = groups[k].sort(pgSort_), pool = pools[k] || [], st = sum[k];
    var taken = {};
    // 1) 날짜·진도 고정 줄을 먼저 그 칸에 놓아요.
    list.forEach(function (r) {
      if (!r.fixedDate || !r.fixedPeriod) return;
      st.fixed++;
      var sk = pgKey_(r.fixedDate, r.fixedPeriod), slot = bySlotAll[sk];
      var conflict = '';
      if (!slot) conflict = '그 날짜·교시에 수업이 없어요';
      else if (pgStream_(slot.subject) !== pgStream_(r.subject)) conflict = '그 시간은 ' + slot.subject + ' 시간이에요';
      else if (slot.kind === 'event') conflict = '그 시간은 행사 시간이에요';
      else if (taken[sk]) conflict = '같은 칸에 고정한 차시가 또 있어요';
      byId[r.id] = { date: r.fixedDate, period: Number(r.fixedPeriod), fixed: true, conflict: conflict };
      if (!conflict) { taken[sk] = r.id; bySlot[sk] = r.id; }
      st.mapped++;
    });
    // 2) 나머지 줄을 남은 칸에 차례로
    var i = 0;
    list.forEach(function (r) {
      if (byId[r.id]) return;
      while (i < pool.length && taken[pgKey_(pool[i].date, pool[i].period)]) i++;
      if (i >= pool.length) { st.leftover++; return; }
      var s = pool[i++], sk = pgKey_(s.date, s.period);
      taken[sk] = r.id; bySlot[sk] = r.id;
      byId[r.id] = { date: s.date, period: s.period, fixed: false, conflict: '' };
      st.mapped++;
    });
    for (; i < pool.length; i++) {
      if (taken[pgKey_(pool[i].date, pool[i].period)]) continue;
      st.empty++;
      if (!st.firstEmpty) st.firstEmpty = pool[i].date;
    }
  });
  // 진도가 하나도 없는 과목의 칸은 모두 비어 있어요.
  Object.keys(pools).forEach(function (k) {
    if (groups[k]) return;
    sum[k].empty = pools[k].length;
    sum[k].firstEmpty = pools[k].length ? pools[k][0].date : '';
  });
  PG_MEMO_.map = { byId: byId, bySlot: bySlot, sum: sum, slotAt: bySlotAll };
  return PG_MEMO_.map;
}

function pgSum_(stream, term) {
  var s = pgMap_().sum[stream + '|' + term];
  return s || { slots: 0, events: 0, rows: 0, skipped: 0, mapped: 0, leftover: 0, empty: 0, fixed: 0, firstEmpty: '' };
}

/** 줄 + 배치된 날짜·교시 */
function pgOut_(r) {
  var m = pgMap_().byId[r.id] || null;
  var o = {};
  Object.keys(r).forEach(function (k) { o[k] = r[k]; });
  o.date = m ? m.date : ''; o.period = m ? m.period : ''; o.conflict = m ? m.conflict : '';
  return o;
}

/* ================= 다른 파일에 주는 함수 (이름·모양 고정) ================= */

/**
 * 날짜·교시별 진도 [{date, period, subject, unit, content, pages, progressId, kind, memo, area}]
 * 연간시간표의 모든 칸이 나와요. 진도가 없으면 unit·content 가 비어 있어요. 행사 칸은 행사 이름을 content 에 넣어요.
 * memo 는 선생님이 칸에 적은 메모라서 content 에 섞지 않아요. (학생·학부모 화면에는 보내지 않아요)
 */
function progressFor_(from, to) {
  PG_MEMO_ = {};
  from = pgIso_(from) || '0000-00-00'; to = pgIso_(to) || '9999-12-31';
  var map = pgMap_(), rows = {};
  pgRows_().forEach(function (r) { rows[r.id] = r; });
  pgDays_();
  var evName = PG_MEMO_.events || {};
  return pgSlots_().filter(function (s) { return s.date >= from && s.date <= to; }).map(function (s) {
    var rid = s.kind === 'event' ? '' : (map.bySlot[pgKey_(s.date, s.period)] || '');
    var r = rid ? rows[rid] : null;
    return {
      date: s.date, period: s.period, subject: s.subject, kind: s.kind, memo: s.memo,
      unit: r ? r.unit : '', content: r ? r.content : (s.kind === 'event' ? (evName[s.eventId] || '행사') : ''), pages: r ? r.pages : '',
      progressId: r ? r.id : '', area: r && pgIsArea_(r.subject) ? r.subject : ''
    };
  });
}

/* ================= 과목 목록 ================= */

function pgSubjectList_() {
  var base = [];
  if (typeof courseSubjects_ === 'function') { try { base = (courseSubjects_() || []).slice(); } catch (e) { base = []; } }
  if (!base.length) base = PG_DEFAULT_SUBJECTS.slice();
  base = base.map(String).filter(function (s) { return !pgIsArea_(s); });
  if (base.indexOf(PG_CHANG) < 0) base.push(PG_CHANG);
  var extra = [], kinds = {};
  function more(s, kind) {
    s = pgStream_(s);
    if (!s) return;
    if (base.indexOf(s) < 0 && extra.indexOf(s) < 0) extra.push(s);
    if (kind) kinds[s] = kind;
  }
  // 학교자율시간 과목 (autonomy.gs, course.gs)
  if (typeof autonomyHoursRows_ === 'function') { try { (autonomyHoursRows_() || []).forEach(function (a) { more(a.subject, 'autonomy'); }); } catch (e) {} }
  if (typeof courseHoursTable_ === 'function') { try { (courseHoursTable_() || []).forEach(function (a) { more(a.subject); }); } catch (e) {} }
  pgSlots_().forEach(function (s) { more(s.subject, s.kind === 'autonomy' ? 'autonomy' : ''); });
  pgRows_().forEach(function (r) { more(r.subject); });
  var counts = {};
  pgRows_().forEach(function (r) { var k = pgStream_(r.subject) + '|' + r.term; counts[k] = (counts[k] || 0) + 1; });
  return base.concat(extra).map(function (s) {
    var a = pgSum_(s, 1), b = pgSum_(s, 2);
    return { name: s, autonomy: kinds[s] === 'autonomy', rows1: counts[s + '|1'] || 0, rows2: counts[s + '|2'] || 0,
      gap1: a.empty - a.leftover, gap2: b.empty - b.leftover, slots1: a.slots, slots2: b.slots };
  });
}

/** 기준 시수 (course.gs 가 있으면) */
function pgHours_(subject) {
  if (typeof courseHoursTable_ !== 'function') return null;
  try {
    var t = (courseHoursTable_() || []).filter(function (x) { return String(x.subject) === subject; })[0];
    return t ? { base: Number(t.base) || 0, planned: Number(t.planned) || 0, term1: Number(t.term1) || 0, term2: Number(t.term2) || 0 } : null;
  } catch (e) { return null; }
}

/* ================= 진도표 화면 (교사) ================= */

function pgView_(subject, term, msg) {
  var stream = pgStream_(subject);
  var rows = pgRows_().filter(function (r) { return pgStream_(r.subject) === stream && r.term === term; }).sort(pgSort_).map(pgOut_);
  return {
    subject: stream, term: term, rows: rows, summary: pgSum_(stream, term), hours: pgHours_(stream),
    subjects: pgSubjectList_(), hasCourse: typeof annualSlots_ === 'function', hasSlots: pgSlots_().length > 0,
    areas: PG_AREAS, keywords: pgKeywordList_().map(function (k) { return k.name; }), themes: pgThemeList_(), message: msg || ''
  };
}

/** 교사: 과목·학기 진도표 */
function getProgress(subject, term) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  subject = pgClip_(subject, 30) || '국어';
  return pgView_(subject, pgTerm_(term));
}

/** 붙여넣은 줄 하나를 시트에 쓸 모양으로 */
function pgClean_(o, stream) {
  o = o || {};
  var out = {};
  PG_EDIT_FIELDS.forEach(function (f) { out[f] = pgClip_(o[f], PG_LIM[f]); });
  var subject = stream;
  if (stream === PG_CHANG) {
    var a = pgClip_(o.area || o.subject, 30).replace(/\s+/g, '');
    var hit = PG_AREAS.filter(function (x) { return x.replace(/[·\s]/g, '') === a.replace(/[·\s]/g, '') || (a && x.indexOf(a.slice(0, 2)) === 0); })[0];
    subject = hit || PG_CHANG;
  }
  out.subject = subject;
  return out;
}

function pgStreamRows_(stream, term) {
  return pgRows_().filter(function (r) { return pgStream_(r.subject) === stream && r.term === term; }).sort(pgSort_);
}

/**
 * 여러 줄의 일부 열을 한 번에 고쳐요. 시트를 한 번 읽고, 고친 줄이 있는 구간을 한 번에 써요.
 * patches = {id: {열: 값}}
 */
function pgPatchRows_(patches) {
  var ids = Object.keys(patches);
  if (!ids.length) return 0;
  var ss = classDb_();
  touched_('progress');
  pgTouch_();
  var n = withLock_(function () {
    var sh = sheet_(ss, 'progress');
    var values = sh.getDataRange().getValues();
    var header = values[0];
    var cols = {};
    ids.forEach(function (id) { Object.keys(patches[id]).forEach(function (k) { cols[k] = true; }); });
    needCols_('progress', header, Object.keys(cols));
    var lo = -1, hi = -1, count = 0;
    for (var i = 1; i < values.length; i++) {
      var p = patches[String(values[i][0])];
      if (!p) continue;
      Object.keys(p).forEach(function (k) { var j = header.indexOf(k); if (j >= 0) values[i][j] = p[k]; });
      if (lo < 0) lo = i;
      hi = i; count++;
    }
    // 다시 쓰는 구간의 모든 칸을 cell_ 로 거쳐요. (고치지 않은 줄의 "=..." 글도 수식이 되지 않게)
    if (lo > 0) sh.getRange(lo + 1, 1, hi - lo + 1, header.length).setValues(values.slice(lo, hi + 1).map(function (r) { return r.slice(0, header.length).map(cell_); }));
    return count;
  });
  pgReset_();
  return n;
}

/** 순서를 1, 2, 3 … 으로 다시 매겨요. order = 줄 id 목록(새 순서) */
function pgRenumber_(order, extra) {
  var cur = {};
  pgRows_().forEach(function (r) { cur[r.id] = r; });
  var patches = extra || {};
  order.forEach(function (id, i) {
    var r = cur[id];
    if (!r) return;
    if (r.seq !== i + 1) { patches[id] = patches[id] || {}; patches[id].seq = i + 1; }
  });
  return pgPatchRows_(patches);
}

/**
 * 교사: 붙여넣은 진도 넣기
 * rows = [{unit, content, pages, standards, keyword, note, area}], mode = 'append'(끝에 더하기) | 'replace'(이 과목·학기 진도를 바꾸기)
 */
function importProgress(subject, term, rows, mode) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  if (!Array.isArray(rows) || !rows.length) throw new Error('넣을 진도가 없어요. 표를 복사해서 붙여넣어 주세요.');
  if (rows.length > PG_MAX_PER_TERM) throw new Error('한 번에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요.');
  var clean = rows.map(function (o) { return pgClean_(o, stream); }).filter(function (o) { return o.content || o.unit; });
  if (!clean.length) throw new Error('학습 내용이 비어 있어요. 열 고르기를 확인해 주세요.');
  var added = 0;
  withLock_(function () {
    pgReset_();
    var existing = pgStreamRows_(stream, term);
    var replace = mode === 'replace';
    var keep = replace ? 0 : existing.length;
    if (keep + clean.length > PG_MAX_PER_TERM) throw new Error('한 과목·학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요. (지금 ' + keep + '차시)');
    if (pgRows_().length - (replace ? existing.length : 0) + clean.length > PG_MAX_TOTAL) throw new Error('진도표가 너무 많아요. 안 쓰는 과목 진도를 지운 뒤 넣어 주세요.');
    if (replace && existing.length) {
      var gone = {};
      existing.forEach(function (r) { gone[r.id] = true; });
      deleteRecords_(classDb_(), 'progress', function (o) { return gone[String(o.id)]; });
    }
    var start = keep;
    var objs = clean.map(function (o, i) {
      o.term = term; o.seq = start + i + 1; o.fixedDate = ''; o.fixedPeriod = ''; o.skip = false;
      return o;
    });
    appendRecords_(classDb_(), 'progress', objs);
    added = objs.length;
    pgReset_();
  });
  return pgView_(stream, term, added + '차시를 넣었어요.');
}

/**
 * 교사: 다른 반 진도 가져오기 (같은 학년 선생님과 진도표 파일을 나눌 때)
 * rows = [{subject, term, seq, area, unit, content, pages, standards, keyword, note, reason, groupTheme, skip}]
 * mode = 'replace'(파일에 있는 과목·학기는 내 진도를 바꾸기) | 'append'(끝에 더하기). 날짜·진도 고정은 반마다 달라서 가져오지 않아요.
 */
function importProgressAll(rows, mode) {
  requireTeacher_();
  pgW_('progress', '진도표');
  if (!Array.isArray(rows) || !rows.length) throw new Error('가져올 진도가 없어요. 진도표 파일을 다시 골라 주세요.');
  if (rows.length > PG_MAX_TOTAL) throw new Error('한 번에 ' + PG_MAX_TOTAL + '차시까지 가져올 수 있어요.');
  var groups = {}, order = [];
  rows.forEach(function (o, i) {
    o = o || {};
    var subj = pgClip_(o.subject, 30);
    if (!subj) return;
    var area = pgClip_(o.area, 30);
    if (pgIsArea_(subj)) { area = area || subj; subj = PG_CHANG; }
    var stream = pgStream_(subj), term = Number(o.term) === 2 ? 2 : Number(o.term) === 1 ? 1 : 0;
    if (!term) return;
    var c = pgClean_({ unit: o.unit, content: o.content, pages: o.pages, standards: o.standards, keyword: o.keyword, note: o.note, reason: o.reason, groupTheme: o.groupTheme, area: area }, stream);
    if (!c.content && !c.unit) return;
    c.skip = o.skip === true || /^(o|y|yes|true|예|뺌|1)$/i.test(String(o.skip || '').trim());
    c._seq = Number(o.seq) || 0; c._i = i;
    var k = stream + '|' + term;
    if (!groups[k]) { groups[k] = { stream: stream, term: term, list: [] }; order.push(k); }
    groups[k].list.push(c);
  });
  if (!order.length) throw new Error('과목·학기·학습 내용이 있는 줄이 없어요. "진도표 파일로 내보내기"로 만든 파일인지 확인해 주세요.');
  var replace = mode === 'replace', added = 0, summary = [];
  withLock_(function () {
    pgReset_();
    var all = pgRows_(), gone = {}, objs = [], total = all.length;
    order.forEach(function (k) {
      var g = groups[k];
      if (g.list.length > PG_MAX_PER_TERM) throw new Error(g.stream + ' ' + g.term + '학기가 ' + PG_MAX_PER_TERM + '차시를 넘어요.');
      var mine = pgStreamRows_(g.stream, g.term);
      var keep = replace ? 0 : mine.length;
      if (keep + g.list.length > PG_MAX_PER_TERM) throw new Error(g.stream + ' ' + g.term + '학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요. (지금 ' + keep + '차시)');
      if (replace) { mine.forEach(function (r) { gone[r.id] = true; }); total -= mine.length; }
      g.list.sort(function (a, b) { return (a._seq || 1e9) - (b._seq || 1e9) || a._i - b._i; });
      g.list.forEach(function (c, i) {
        delete c._seq; delete c._i;
        c.term = g.term; c.seq = keep + i + 1; c.fixedDate = ''; c.fixedPeriod = '';
        objs.push(c);
      });
      total += g.list.length;
      summary.push(g.stream + ' ' + g.term + '학기 ' + g.list.length);
    });
    if (total > PG_MAX_TOTAL) throw new Error('진도표가 너무 많아요. 안 쓰는 과목 진도를 지운 뒤 가져와 주세요.');
    if (Object.keys(gone).length) deleteRecords_(classDb_(), 'progress', function (o) { return gone[String(o.id)]; });
    appendRecords_(classDb_(), 'progress', objs);
    added = objs.length;
    pgReset_();
  });
  return { ok: true, added: added, message: added + '차시를 가져왔어요. (' + summary.join(', ') + ')' };
}

/** 교사: 빈 차시 n개 만들기 (단원 이름만 넣어 두고 나중에 채워요) */
function addBlankProgress(subject, term, count, unit) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  count = Math.floor(Number(count));
  if (!(count >= 1 && count <= 200)) throw new Error('1~200 사이로 적어 주세요.');
  unit = pgClip_(unit, PG_LIM.unit);
  var subj = pgIsArea_(subject) ? String(subject) : stream;
  withLock_(function () {
    pgReset_();
    var n = pgStreamRows_(stream, term).length;
    if (n + count > PG_MAX_PER_TERM) throw new Error('한 과목·학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요.');
    var objs = [];
    for (var i = 0; i < count; i++) objs.push({ subject: subj, term: term, seq: n + i + 1, unit: unit, content: '', pages: '', standards: '', keyword: '', note: '', reason: '', groupTheme: '', fixedDate: '', fixedPeriod: '', skip: false });
    appendRecords_(classDb_(), 'progress', objs);
    pgReset_();
  });
  return pgView_(stream, term, '빈 차시 ' + count + '개를 만들었어요.');
}

function pgFind_(id) {
  var r = pgRows_().filter(function (x) { return x.id === String(id); })[0];
  if (!r) throw new Error('진도를 찾지 못했어요. 화면을 새로 고쳐 주세요.');
  return r;
}

/** 진도 한 줄 고치기 (안쪽 함수: 주간학습안내에서도 써요) */
function pgSaveRow_(id, patch) {
  patch = patch || {};
  var r = pgFind_(id);
  var p = {};
  PG_EDIT_FIELDS.forEach(function (f) { if (f in patch) p[f] = pgClip_(patch[f], PG_LIM[f]); });
  if ('subject' in patch) {
    var s = pgClip_(patch.subject, 30);
    if (pgStream_(s) !== pgStream_(r.subject)) throw new Error('다른 과목으로는 옮길 수 없어요. 그 과목 진도표에서 새로 넣어 주세요.');
    p.subject = s;
  }
  if ('skip' in patch) p.skip = !!patch.skip;
  if (!Object.keys(p).length) return pgOut_(r);
  var one = {}; one[r.id] = p;
  pgPatchRows_(one);
  return pgOut_(pgFind_(id));
}

/** 교사: 진도 한 줄 고치기 (칸에서 바로) */
function saveProgressRow(id, patch) {
  requireTeacher_();
  pgW_('progress', '진도표');
  return pgSaveRow_(id, patch);
}

/** 교사: 고른 줄들을 한 칸 위(-1)·아래(+1)로 */
function moveProgressRows(ids, dir, subject, term) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  ids = [].concat(ids || []).map(String);
  dir = Number(dir) < 0 ? -1 : 1;
  withLock_(function () {
    pgReset_();
    var list = pgStreamRows_(stream, term).map(function (r) { return r.id; });
    var sel = {};
    ids.forEach(function (id) { sel[id] = true; });
    if (dir < 0) {
      for (var i = 1; i < list.length; i++) if (sel[list[i]] && !sel[list[i - 1]]) { var t = list[i - 1]; list[i - 1] = list[i]; list[i] = t; }
    } else {
      for (var j = list.length - 2; j >= 0; j--) if (sel[list[j]] && !sel[list[j + 1]]) { var u = list[j + 1]; list[j + 1] = list[j]; list[j] = u; }
    }
    pgRenumber_(list);
  });
  return pgView_(stream, term);
}

/** 교사: afterId 다음에 빈 줄 하나 넣기 (afterId 가 없으면 맨 앞) */
function insertProgressRow(afterId, subject, term) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  withLock_(function () {
    pgReset_();
    var list = pgStreamRows_(stream, term);
    if (list.length >= PG_MAX_PER_TERM) throw new Error('한 과목·학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요.');
    var at = 0, after = null;
    list.forEach(function (r, i) { if (r.id === String(afterId)) { at = i + 1; after = r; } });
    var subj = after ? after.subject : (pgIsArea_(subject) ? String(subject) : stream);
    var obj = { subject: subj, term: term, seq: at + 0.5, unit: after ? after.unit : '', content: '', pages: '', standards: '', keyword: '', note: '', reason: '', groupTheme: '', fixedDate: '', fixedPeriod: '', skip: false };
    appendRecords_(classDb_(), 'progress', [obj]);
    pgReset_();
    var order = list.map(function (r) { return r.id; });
    order.splice(at, 0, obj.id);
    pgRenumber_(order);
  });
  return pgView_(stream, term);
}

/** 교사: 고른 줄 지우기 */
function deleteProgressRows(ids, subject, term) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  var sel = {};
  [].concat(ids || []).forEach(function (id) { sel[String(id)] = true; });
  var n = 0;
  withLock_(function () {
    pgReset_();
    // 이 과목·학기 줄만 지워요.
    var mine = {};
    pgStreamRows_(stream, term).forEach(function (r) { if (sel[r.id]) mine[r.id] = true; });
    n = deleteRecords_(classDb_(), 'progress', function (o) { return mine[String(o.id)]; }).length;
    pgReset_();
    pgRenumber_(pgStreamRows_(stream, term).map(function (r) { return r.id; }));
  });
  return pgView_(stream, term, n + '차시를 지웠어요.');
}

/** 교사: 이 과목·학기 진도 모두 지우기 */
function clearProgress(subject, term) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  var n = deleteRecords_(classDb_(), 'progress', function (o) { return pgStream_(o.subject) === stream && (Number(o.term) || 1) === term; }).length;
  pgReset_();
  return pgView_(stream, term, n + '차시를 지웠어요.');
}

/** 교사: 날짜·진도 고정 (date 를 비우면 풀기) */
function setProgressFixed(id, date, period) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var r = pgFind_(id);
  var p = {};
  if (!date) { p.fixedDate = ''; p.fixedPeriod = ''; }
  else {
    var d = pgIso_(date);
    if (!d) throw new Error('날짜를 다시 골라 주세요.');
    var per = Math.floor(Number(period));
    if (!(per >= 1 && per <= 8)) throw new Error('교시는 1~8 사이로 골라 주세요.');
    p.fixedDate = d; p.fixedPeriod = per;
  }
  var one = {}; one[r.id] = p;
  pgPatchRows_(one);
  return pgView_(pgStream_(r.subject), r.term, date ? '날짜·진도를 고정했어요.' : '고정을 풀었어요.');
}

/* ---------- 진도 자동 맞추기 ---------- */

function pgSplitName_(content, part, total) {
  var base = String(content || '').replace(/\s*-\d+-\s*$/, '');
  if (/\s*-\d+-\s*$/.test(String(content || ''))) return pgClip_(content + ' (' + part + '/' + total + ')', PG_LIM.content);
  return pgClip_(base + ' -' + part + '-', PG_LIM.content);
}
function pgMergePages_(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a) return b; if (!b || a === b) return a;
  var ma = a.match(/^(\d+)(?:\s*[~\-]\s*(\d+))?$/), mb = b.match(/^(\d+)(?:\s*[~\-]\s*(\d+))?$/);
  if (ma && mb) {
    var lo = Math.min(Number(ma[1]), Number(mb[1])), hi = Math.max(Number(ma[2] || ma[1]), Number(mb[2] || mb[1]));
    return lo === hi ? String(lo) : lo + '~' + hi;
  }
  return pgClip_(a + ', ' + b, PG_LIM.pages);
}
function pgUnion_(a, b, max) {
  var out = [];
  String(a || '').split(',').concat(String(b || '').split(',')).forEach(function (x) { x = x.trim(); if (x && out.indexOf(x) < 0) out.push(x); });
  return pgClip_(out.join(', '), max);
}
/** n 개 중에서 k 개를 고르게 고른 자리 (k 가 n 보다 크면 같은 자리를 여러 번) */
function pgSpread_(n, k) {
  var c = [];
  for (var i = 0; i < n; i++) c.push(0);
  for (var j = 0; j < k; j++) c[Math.min(n - 1, Math.floor((j + 0.5) * n / k))]++;
  return c;
}

/**
 * 교사: 진도 자동 맞추기
 * mode: split(긴 차시 나누기) / fill(재구성 차시 더하기) — 칸이 남을 때
 *       merge(이웃 차시 합치기) / skip(끝 차시를 재구성으로 빼기) — 진도가 남을 때
 */
function autoFitProgress(subject, term, mode, reason) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var stream = pgStream_(pgSubject_(subject));
  term = pgTerm_(term);
  reason = pgClip_(reason, PG_LIM.reason);
  if ((mode === 'fill' || mode === 'skip') && !reason) throw new Error('재구성 이유를 한 줄 적어 주세요. 재구성 현황에 그대로 나와요.');
  var msg = '';
  withLock_(function () {
    pgReset_();
    var st = pgSum_(stream, term);
    var all = pgStreamRows_(stream, term);
    var active = all.filter(function (r) { return !r.skip; });
    var free = active.filter(function (r) { return !(r.fixedDate && r.fixedPeriod); });
    var patches = {}, adds = [], gone = {};
    var order = all.map(function (r) { return r.id; });
    if (mode === 'split' || mode === 'fill') {
      var need = st.empty;
      if (need <= 0) throw new Error('지금은 비어 있는 시간이 없어요.');
      if (all.length + need > PG_MAX_PER_TERM) throw new Error('한 과목·학기에 ' + PG_MAX_PER_TERM + '차시까지 넣을 수 있어요.');
      if (mode === 'fill' || !free.length) {
        var last = all.length ? all[all.length - 1] : null;
        for (var i = 0; i < need; i++) {
          var o = { subject: last ? last.subject : stream, term: term, seq: 9999, unit: '재구성 차시', content: '', pages: '', standards: '', keyword: '', note: '', reason: reason || '시수에 맞춰 차시를 더함', groupTheme: '', fixedDate: '', fixedPeriod: '', skip: false };
          adds.push(o); order.push(null);
        }
        appendRecords_(classDb_(), 'progress', adds);
        var k = 0;
        order = order.map(function (id) { return id === null ? adds[k++].id : id; });
        msg = '재구성 차시 ' + need + '개를 끝에 더했어요. 내용을 채워 주세요.';
      } else {
        var cnt = pgSpread_(free.length, need);
        var plan = {};
        free.forEach(function (r, i) { if (cnt[i]) plan[r.id] = cnt[i]; });
        var newOrder = [];
        all.forEach(function (r) {
          newOrder.push(r.id);
          var extra = plan[r.id];
          if (!extra) return;
          var total = extra + 1;
          patches[r.id] = { content: pgSplitName_(r.content, 1, total), reason: r.reason || reason || '시수에 맞춰 차시를 나눔' };
          for (var p = 2; p <= total; p++) {
            var c = { subject: r.subject, term: term, seq: 9999, unit: r.unit, content: pgSplitName_(r.content, p, total), pages: r.pages, standards: r.standards,
              keyword: r.keyword, note: '', reason: r.reason || reason || '시수에 맞춰 차시를 나눔', groupTheme: r.groupTheme, fixedDate: '', fixedPeriod: '', skip: false };
            adds.push(c); newOrder.push(c);
          }
        });
        appendRecords_(classDb_(), 'progress', adds);
        order = newOrder.map(function (x) { return typeof x === 'string' ? x : x.id; });
        msg = need + '차시를 늘렸어요. 내용이 많은 차시를 -1-, -2- 로 나눴어요.';
      }
    } else if (mode === 'merge' || mode === 'skip') {
      var over = st.leftover;
      if (over <= 0) throw new Error('지금은 남는 진도가 없어요.');
      if (mode === 'skip') {
        var cand = free.slice(-over);
        if (cand.length < over) throw new Error('뺄 수 있는 차시가 모자라요. 고정을 풀거나 시간표를 늘려 주세요.');
        cand.forEach(function (r) { patches[r.id] = { skip: true, reason: reason }; });
        msg = '끝의 ' + over + '차시를 재구성으로 뺐어요. 재구성 현황에서 다시 넣을 수 있어요.';
      } else {
        // 같은 단원 안의 이웃한 두 차시를 고르게 골라 합쳐요.
        var pairs = [];
        for (var a = 0; a < active.length - 1; a++) {
          var x = active[a], y = active[a + 1];
          if ((x.fixedDate && x.fixedPeriod) || (y.fixedDate && y.fixedPeriod)) continue;
          pairs.push({ i: a, same: x.unit === y.unit && x.subject === y.subject });
        }
        var same = pairs.filter(function (q) { return q.same; }), other = pairs.filter(function (q) { return !q.same; });
        var used = {}, chosen = [];
        function pick(list) {
          var want = over - chosen.length;
          if (want <= 0 || !list.length) return;
          // 고르게 퍼진 자리부터, 모자라면 앞에서부터 채워요.
          for (var j = 0; j < want; j++) {
            var q = list[Math.min(list.length - 1, Math.floor((j + 0.5) * list.length / want))];
            if (used[q.i] || used[q.i + 1]) continue;
            used[q.i] = used[q.i + 1] = true; chosen.push(q);
          }
          list.forEach(function (q) { if (chosen.length < over && !used[q.i] && !used[q.i + 1]) { used[q.i] = used[q.i + 1] = true; chosen.push(q); } });
        }
        pick(same); pick(other);
        if (chosen.length < over) throw new Error('합칠 수 있는 차시가 모자라요. "끝 차시 빼기"를 써 주세요.');
        chosen.forEach(function (q) {
          var x = active[q.i], y = active[q.i + 1];
          patches[x.id] = { content: pgClip_(x.content + ' / ' + y.content, PG_LIM.content), pages: pgMergePages_(x.pages, y.pages),
            standards: pgUnion_(x.standards, y.standards, PG_LIM.standards), keyword: pgUnion_(x.keyword, y.keyword, PG_LIM.keyword),
            reason: x.reason || reason || '시수에 맞춰 차시를 합침' };
          gone[y.id] = true;
        });
        deleteRecords_(classDb_(), 'progress', function (o) { return gone[String(o.id)]; });
        order = order.filter(function (id) { return !gone[id]; });
        msg = over + '쌍의 이웃 차시를 하나로 합쳤어요.';
      }
    } else throw new Error('맞추는 방법을 골라 주세요.');
    pgReset_();
    pgRenumber_(order, patches);
  });
  return pgView_(stream, term, msg);
}

/* ---------- 전체 보기 (재구성 현황, 주제어, 주제 통합, 내려받기) ---------- */

/** 교사: 모든 과목 진도 + 배치 (term 0 = 1·2학기 모두) */
function getProgressOverview(term) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  term = Number(term) === 1 || Number(term) === 2 ? Number(term) : 0;
  var rows = pgRows_().filter(function (r) { return !term || r.term === term; }).map(pgOut_)
    .sort(function (a, b) {
      return a.term - b.term || ((a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : 0) ||
        (Number(a.period) || 9) - (Number(b.period) || 9) || (pgStream_(a.subject) < pgStream_(b.subject) ? -1 : pgStream_(a.subject) > pgStream_(b.subject) ? 1 : a.seq - b.seq);
    });
  return { term: term, rows: rows, keywords: pgKeywordList_(), themes: pgThemeList_(), subjects: pgSubjectList_(), unitIntent: pgUnitIntent_() };
}

/** 교사: 고른 줄들에 주제어 붙이기·떼기 */
function setRowsKeyword(ids, keyword, on) {
  requireTeacher_();
  pgW_('progress', '진도표');
  keyword = pgClip_(keyword, 40).replace(/,/g, ' ');
  if (!keyword) throw new Error('주제어를 골라 주세요.');
  var sel = {};
  [].concat(ids || []).forEach(function (id) { sel[String(id)] = true; });
  var patches = {};
  pgRows_().forEach(function (r) {
    if (!sel[r.id]) return;
    var list = r.keyword.split(',').map(function (x) { return x.trim(); }).filter(String);
    var has = list.indexOf(keyword) >= 0;
    if (on && !has) list.push(keyword);
    if (!on && has) list.splice(list.indexOf(keyword), 1);
    else if (on === has) return;
    var v = list.join(', ');
    if (v.length > PG_LIM.keyword) throw new Error('주제어가 너무 많아요. 한 차시에 ' + PG_LIM.keyword + '자까지 적을 수 있어요.');
    patches[r.id] = { keyword: v };
  });
  var n = pgPatchRows_(patches);
  return { ok: true, changed: n };
}

/** 교사: 고른 줄들의 대주제 정하기 (theme 이 빈 글이면 빼기) */
function setRowsTheme(ids, theme) {
  requireTeacher_();
  pgW_('progress', '진도표');
  theme = pgClip_(theme, PG_LIM.groupTheme);
  var sel = {};
  [].concat(ids || []).forEach(function (id) { sel[String(id)] = true; });
  var patches = {};
  pgRows_().forEach(function (r) { if (sel[r.id] && r.groupTheme !== theme) patches[r.id] = { groupTheme: theme }; });
  return { ok: true, changed: pgPatchRows_(patches) };
}

/** 교사: 재구성으로 뺀 차시를 다시 넣기 / 빼기 */
function setRowsSkip(ids, skip, reason) {
  requireTeacher_();
  pgW_('progress', '진도표');
  var sel = {};
  [].concat(ids || []).forEach(function (id) { sel[String(id)] = true; });
  reason = pgClip_(reason, PG_LIM.reason);
  var patches = {};
  pgRows_().forEach(function (r) {
    if (!sel[r.id]) return;
    var p = { skip: !!skip };
    if (reason) p.reason = reason;
    patches[r.id] = p;
  });
  return { ok: true, changed: pgPatchRows_(patches) };
}

/* ---------- 주제어 목록, 대주제 목록, 단원별 재구성 의도 (학급 설정에 저장) ---------- */

function pgJson_(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  try { var v = JSON.parse(String(raw)); return v === null ? fallback : v; } catch (e) { return fallback; }
}
function pgKeywordList_() {
  var v = pgJson_(classInfo_().progressKeywords, null);
  if (!Array.isArray(v)) return PG_DEFAULT_KEYWORDS.map(function (k) { return { name: k.name, group: k.group, target: k.target, words: k.words }; });
  return v.map(function (k) { return { name: String(k.name || ''), group: String(k.group || '기타'), target: Number(k.target) || 0, words: String(k.words || '') }; }).filter(function (k) { return k.name; });
}
function pgThemeList_() {
  var v = pgJson_(classInfo_().progressThemes, []);
  var list = Array.isArray(v) ? v.map(function (t) { return { name: String(t.name || ''), note: String(t.note || '') }; }).filter(function (t) { return t.name; }) : [];
  // 진도표에 적혀 있는데 목록에 없는 대주제도 보여 줘요.
  pgRows_().forEach(function (r) { if (r.groupTheme && !list.some(function (t) { return t.name === r.groupTheme; })) list.push({ name: r.groupTheme, note: '' }); });
  return list;
}
function pgUnitIntent_() {
  var v = pgJson_(classInfo_().progressUnitIntent, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

/** 교사: 주제어 목록 저장 (설정 → 기능별 설정). reset 이면 기본 목록으로 */
function saveProgressKeywords(list, reset) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  var out = [];
  if (!reset) {
    if (!Array.isArray(list)) throw new Error('주제어 목록이 비어 있어요.');
    list.slice(0, 60).forEach(function (k) {
      var name = pgClip_(k && k.name, 40).replace(/,/g, ' ');
      if (!name || out.some(function (x) { return x.name === name; })) return;
      var t = Math.floor(Number(k.target) || 0);
      out.push({ name: name, group: pgClip_(k.group, 10) || '기타', target: t >= 0 && t <= 999 ? t : 0, words: pgClip_(k.words, 200) });
    });
  }
  setKeyValue_(classDb_(), 'classSettings', 'progressKeywords', reset ? '' : JSON.stringify(out), '진도표 주제어 목록 (JSON)');
  return pgKeywordList_();
}

/** 교사: 대주제 목록 저장 */
function saveProgressThemes(list) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  var out = [];
  (Array.isArray(list) ? list : []).slice(0, 40).forEach(function (t) {
    var name = pgClip_(t && t.name, PG_LIM.groupTheme);
    if (name && !out.some(function (x) { return x.name === name; })) out.push({ name: name, note: pgClip_(t.note, 200) });
  });
  setKeyValue_(classDb_(), 'classSettings', 'progressThemes', JSON.stringify(out), '주제 통합 대주제 목록 (JSON)');
  return pgThemeList_();
}

/** 교사: 단원별 재구성 의도 저장 (key = "과목|학기|단원") */
function saveUnitIntent(subject, term, unit, text) {
  requireTeacher_();
  pgNeed_('progress', '진도표');
  var k = pgStream_(pgSubject_(subject)) + '|' + pgTerm_(term) + '|' + pgClip_(unit, PG_LIM.unit);
  var m = pgUnitIntent_();
  text = pgClip_(text, 300);
  if (text) m[k] = text; else delete m[k];
  var s = JSON.stringify(m);
  if (s.length > 40000) throw new Error('재구성 의도가 너무 많아요. 짧게 줄여 주세요.');
  setKeyValue_(classDb_(), 'classSettings', 'progressUnitIntent', s, '단원별 재구성 의도 (JSON)');
  return m;
}

/* ================= 주간학습안내 ================= */

function wkMonday_(iso) {
  iso = pgIso_(iso) || todayStr_();
  var d = new Date(iso + 'T12:00:00Z');
  return addDays_(iso, -((d.getUTCDay() + 6) % 7));
}
/** 이번 주 월요일. 토·일요일에는 다가오는 주 */
function wkThisWeek_() {
  var t = todayStr_(), dow = new Date(t + 'T12:00:00Z').getUTCDay();
  return dow === 0 ? addDays_(t, 1) : dow === 6 ? addDays_(t, 2) : wkMonday_(t);
}
function wkLabel_(ws) {
  var we = addDays_(ws, 4);
  return Number(ws.slice(5, 7)) + '월 ' + Number(ws.slice(8, 10)) + '일 ~ ' + Number(we.slice(5, 7)) + '월 ' + Number(we.slice(8, 10)) + '일';
}
/** 보이기를 켠 주의 월요일 목록 (날짜순) */
function wkPublishedWeeks_() {
  var out = [];
  readTable_(classDb_(), 'weeklyNotes').forEach(function (r) {
    var w = pgIso_(r.weekStart);
    if (w && isTrue_(r.published) && out.indexOf(w) < 0) out.push(w);
  });
  return out.sort();
}
/**
 * 학생·학부모가 처음 볼 주: 이번 주(주말이면 다가오는 주 → 지난 주)가 보이기를 켠 주면 그 주,
 * 아니면 가장 최근에 올린 지난 주, 그것도 없으면 가장 가까운 다음 주.
 */
function wkNearestPublished_(list) {
  if (!list.length) return wkThisWeek_();
  var cands = [wkThisWeek_(), wkMonday_(todayStr_())];
  for (var i = 0; i < cands.length; i++) if (list.indexOf(cands[i]) >= 0) return cands[i];
  var t = todayStr_(), past = list.filter(function (w) { return w <= t; });
  if (past.length) return past[past.length - 1];
  return list[0];
}
/** 학년도 안에서 몇째 주인지 (수업일이 있는 주만 셈, 방학 주는 빼요). 수업이 없는 주면 0 */
function wkWeekNo_(ws) {
  var days = pgDays_(), keys = Object.keys(days);
  if (!keys.length) return 0;
  var weeks = {};
  keys.forEach(function (k) { if (days[k].kind === 'class' && new Date(k + 'T12:00:00Z').getUTCDay() !== 0) weeks[wkMonday_(k)] = true; });
  var list = Object.keys(weeks).sort(), i = list.indexOf(ws);
  return i >= 0 ? i + 1 : 0;
}
/** 그날 행사·단축 수업 한 줄 (예: "교직원 연수(단축) 5교시까지"). 행사 이름만 써요. */
function wkDayNote_(di) {
  if (!di || !di.events || !di.events.length) return '';
  return di.events.map(function (e) {
    if ((e.kind === 'short' || e.kind === 'long') && di.periods > 0) return e.title + ' ' + di.periods + '교시까지';
    return e.title;
  }).filter(String).join(', ').slice(0, 120);
}
function wkYear_() {
  if (typeof courseYear_ === 'function') { try { return courseYear_(); } catch (e) {} }
  var t = todayStr_();
  return Number(t.slice(0, 4)) - (Number(t.slice(5, 7)) < 3 ? 1 : 0);
}
function wkSchoolName_() {
  try { return String((typeof schoolSettings_ === 'function' ? schoolSettings_() : {}).schoolName || '').slice(0, 40); } catch (e) { return ''; }
}

function wkNoteRow_(ws) {
  return readTable_(classDb_(), 'weeklyNotes').filter(function (r) { return pgIso_(r.weekStart) === ws; })[0] || null;
}
function wkOptions_() {
  var o = pgJson_(classInfo_().weeklyOptions, {});
  var d = { unit: true, pages: true, morning: true, bell: true, schoolNotice: true, materials: true, homework: true, notice: true, title: '' };
  Object.keys(d).forEach(function (k) { if (k in o) d[k] = k === 'title' ? String(o[k] || '') : !!o[k]; });
  return d;
}
/** 일과 시간 (공통 DB 의 schoolBell, 없으면 빈 목록) */
function wkBell_() {
  if (typeof bell_ === 'function') {
    try {
      return (bell_() || []).map(function (b) { return { period: Number(b.period), start: wkTime_(b.start), end: wkTime_(b.end) }; })
        .filter(function (b) { return b.period >= 0 && b.period <= 8 && b.start; }).sort(function (a, b) { return a.period - b.period; });
    } catch (e) {}
  }
  var ss = commonDbOrNull_();
  if (!ss) return [];
  try {
    return readTable_(ss, 'schoolBell').map(function (b) {
      return { period: Number(b.period), start: wkTime_(b.start), end: wkTime_(b.end) };
    }).filter(function (b) { return b.period >= 0 && b.period <= 8; }).sort(function (a, b) { return a.period - b.period; });
  } catch (e) { return []; }
}
function wkTime_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, 'Asia/Seoul', 'HH:mm');
  var s = String(v || '').trim();
  return /^\d{1,2}:\d{2}/.test(s) ? s.slice(0, 5) : s.slice(0, 5);
}

/**
 * 주간학습안내 한 주
 * forWhom: 'teacher' | 'student' | 'parent'. 학생·학부모는 "보이기"를 켠 주만 내용이 나와요.
 */
function weeklyFor_(weekStart, forWhom) {
  var ws = pgIso_(weekStart) ? wkMonday_(weekStart) : wkThisWeek_();
  var note = wkNoteRow_(ws);
  var published = !!(note && isTrue_(note.published));
  var base = { weekStart: ws, weekEnd: addDays_(ws, 4), label: wkLabel_(ws), published: published, today: todayStr_(),
    prev: addDays_(ws, -7), next: addDays_(ws, 7), schoolName: wkSchoolName_(), year: wkYear_(), classLabel: '' };
  try { var ci = classInfo_(); base.classLabel = ci.grade + '학년 ' + ci.classNo + '반'; } catch (e) {}
  if (forWhom !== 'teacher' && !published) return base;
  var slots = progressFor_(ws, addDays_(ws, 5));
  var dayInfo = pgDays_();
  base.weekNo = wkWeekNo_(ws);
  var morning = pgJson_(note && note.morning, {});
  var cells = pgJson_(note && note.cells, {});
  var hasSat = slots.some(function (s) { return s.date === addDays_(ws, 5); });
  var maxP = 0;
  slots.forEach(function (s) { if (s.period > maxP) maxP = s.period; });
  var bell = wkBell_();
  if (!maxP) maxP = bell.length && bell[bell.length - 1].period > 0 ? bell[bell.length - 1].period : 6;
  var days = [];
  for (var i = 0; i < (hasSat ? 6 : 5); i++) {
    var date = addDays_(ws, i), di = dayInfo[date] || {};
    var periods = [];
    for (var p = 1; p <= maxP; p++) {
      var s = slots.filter(function (x) { return x.date === date && x.period === p; })[0];
      var cell = { period: p, subject: s ? s.subject : '', kind: s ? s.kind : '', unit: s ? s.unit : '', content: s ? s.content : '', pages: s ? s.pages : '', area: s ? s.area : '',
        text: String(cells[pgKey_(date, p)] || '') };
      // 선생님이 칸에 적은 메모는 선생님 화면에만 보내요.
      if (forWhom === 'teacher') { cell.progressId = s ? s.progressId : ''; cell.memo = s ? s.memo : ''; }
      periods.push(cell);
    }
    var off = di.kind && di.kind !== 'class' && !slots.some(function (x) { return x.date === date; });
    days.push({ date: date, day: i + 1, dayName: WK_DAYS[i + 1], off: !!off, offName: off ? (di.name || WK_OFF[di.kind] || '수업 없는 날') : '',
      note: off ? '' : wkDayNote_(di), morning: String(morning[i + 1] || ''), periods: periods });
  }
  base.days = days;
  base.maxPeriod = maxP;
  base.bell = bell;
  base.notice = String(note ? note.notice || '' : '');
  base.materials = String(note ? note.materials || '' : '');
  base.homework = String(note ? note.homework || '' : '');
  base.schoolNotice = String(note ? note.schoolNotice || '' : '');
  base.options = wkOptions_();
  base.hasSlots = slots.length > 0;
  if (forWhom === 'teacher') { base.hasCourse = typeof annualSlots_ === 'function'; base.progressOn = enabled_('progress'); }
  return base;
}

/** 교사: 주간학습안내 */
function getWeekly(weekStart) {
  requireTeacher_();
  pgNeed_('weekly', '주간학습안내');
  return weeklyFor_(weekStart, 'teacher');
}

/** 교사: 아침활동·알림·준비물·숙제·학교 알림 저장 (patch 에 있는 것만) */
function saveWeeklyNotes(weekStart, patch) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  var ws = wkMonday_(weekStart);
  patch = patch || {};
  var p = {};
  ['notice', 'materials', 'homework', 'schoolNotice'].forEach(function (f) { if (f in patch) p[f] = pgLong_(patch[f], WK_TEXT_LIM[f]); });
  upsert_(classDb_(), 'weeklyNotes', function (r) { return pgIso_(r.weekStart) === ws; }, function (old) {
    var o = {};
    Object.keys(p).forEach(function (k) { o[k] = p[k]; });
    if (patch.morning && typeof patch.morning === 'object') {
      var m = pgJson_(old && old.morning, {});
      Object.keys(patch.morning).forEach(function (d) { if (/^[1-6]$/.test(d)) { var v = pgClip_(patch.morning[d], WK_TEXT_LIM.morning); if (v) m[d] = v; else delete m[d]; } });
      o.morning = JSON.stringify(m);
    }
    if (old) return o;
    return { weekStart: ws, morning: o.morning || '', notice: o.notice || '', materials: o.materials || '', homework: o.homework || '', published: false, schoolNotice: o.schoolNotice || '', cells: '' };
  });
  return weeklyFor_(ws, 'teacher');
}

/** 교사: 진도가 없는 칸(행사·빈 시간)에 적는 짧은 말 */
function saveWeeklyCell(weekStart, date, period, text) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  var ws = wkMonday_(weekStart);
  date = pgIso_(date);
  period = Math.floor(Number(period));
  if (!date || date < ws || date > addDays_(ws, 5) || !(period >= 1 && period <= 8)) throw new Error('칸을 다시 골라 주세요.');
  text = pgClip_(text, WK_TEXT_LIM.cell);
  upsert_(classDb_(), 'weeklyNotes', function (r) { return pgIso_(r.weekStart) === ws; }, function (old) {
    var c = pgJson_(old && old.cells, {});
    if (text) c[pgKey_(date, period)] = text; else delete c[pgKey_(date, period)];
    if (old) return { cells: JSON.stringify(c) };
    return { weekStart: ws, morning: '', notice: '', materials: '', homework: '', published: false, schoolNotice: '', cells: JSON.stringify(c) };
  });
  return weeklyFor_(ws, 'teacher');
}

/** 교사: 주간학습안내 칸에서 진도 내용 고치기 (진도표에 그대로 반영돼요) */
function saveWeeklyContent(progressId, patch) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  patch = patch || {};
  var p = {};
  ['unit', 'content', 'pages'].forEach(function (f) { if (f in patch) p[f] = patch[f]; });
  return pgSaveRow_(progressId, p);
}

/** 교사: 학생·학부모에게 보이기 켜고 끄기 */
function setWeeklyPublished(weekStart, on) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  var ws = wkMonday_(weekStart);
  upsert_(classDb_(), 'weeklyNotes', function (r) { return pgIso_(r.weekStart) === ws; }, function (old) {
    if (old) return { published: !!on };
    return { weekStart: ws, morning: '', notice: '', materials: '', homework: '', published: !!on, schoolNotice: '', cells: '' };
  });
  return weeklyFor_(ws, 'teacher');
}

/** 교사: 지난주 아침활동을 이번 주에 그대로 */
function copyMorningFromLastWeek(weekStart) {
  requireTeacher_();
  pgNeed_('weekly', '주간학습안내');
  var ws = wkMonday_(weekStart);
  var prev = wkNoteRow_(addDays_(ws, -7));
  var m = pgJson_(prev && prev.morning, {});
  if (!Object.keys(m).length) throw new Error('지난주에 적은 아침활동이 없어요.');
  return saveWeeklyNotes(ws, { morning: m });
}

/** 교사: 인쇄·보기 항목 (어떤 칸을 넣을지) */
function saveWeeklyOptions(opts) {
  requireTeacher_();
  pgW_('weekly', '주간학습안내');
  opts = opts || {};
  var cur = wkOptions_();
  Object.keys(cur).forEach(function (k) { if (k in opts) cur[k] = k === 'title' ? pgClip_(opts[k], 40) : !!opts[k]; });
  setKeyValue_(classDb_(), 'classSettings', 'weeklyOptions', JSON.stringify(cur), '주간학습안내 보기 항목 (JSON)');
  return cur;
}

/** 학생: 보이기를 켠 주간학습안내 (학급 전체 시간표·진도라 개인정보가 없어요) */
function studentWeekly(token, weekStart) {
  requireStudent_(token);
  pgNeed_('weekly', '주간학습안내');
  return wkPublic_(weekStart, 'student');
}

/** 학부모 화면용 (parent.gs 에서 연결). 보이기를 켠 주만 */
function weeklyForParent_(studentId, weekStart) {
  PG_MEMO_ = {};
  if (!enabled_('weekly')) return null;
  return wkPublic_(weekStart, 'parent');
}

/**
 * 학생·학부모 주간학습안내 (학생·학부모가 보는 내용은 같아요)
 * weekStart 가 비면 가장 가까운 "보이기를 켠 주"를 보여 줘요. publishedWeeks 로 화면에서 올린 주만 넘겨 볼 수 있어요.
 * 많은 학생이 한꺼번에 열어도 시트를 다시 읽지 않게 주마다 잠깐 기억해요(CacheService).
 *  - 진도표·주간학습안내를 고치면(pgw), 학급 설정을 바꾸면(cfg) 바로 새로 만들어요.
 *  - 연간시간표(course.gs)는 db.gs 캐시 묶음에 annualSlots 가 생기면 그것도 따르고, 아니면 2분만 기억해요.
 */
function wkPublic_(weekStart, forWhom) {
  var t = todayStr_();
  var auto = !pgIso_(weekStart);
  var key = 'wkpub:' + (auto ? 'auto:' + t : wkMonday_(weekStart));
  var extra = (typeof CACHE_GROUPS_ !== 'undefined' && CACHE_GROUPS_.annualSlots) || [];
  var make = function () {
    var list = wkPublishedWeeks_();
    var ws = auto ? wkNearestPublished_(list) : weekStart;
    var w = wkPublicOut_(weeklyFor_(ws, forWhom));
    w.publishedWeeks = list;
    return w;
  };
  var w = typeof cached_ === 'function' ? cached_(['pgw', 'cfg'].concat(extra), key, extra.length ? 300 : 120, make) : make();
  w.today = t;
  return w;
}

/** 학생·학부모에게는 표시 항목에서 끈 칸을 빼고 보내요. */
function wkPublicOut_(w) {
  if (!w.published || !w.days) return w;
  var o = w.options || {};
  w.days.forEach(function (d) {
    if (!o.morning) d.morning = '';
    d.periods.forEach(function (p) { delete p.memo; delete p.progressId; if (!o.unit) p.unit = ''; if (!o.pages) p.pages = ''; });
  });
  if (!o.notice) w.notice = '';
  if (!o.materials) w.materials = '';
  if (!o.homework) w.homework = '';
  if (!o.schoolNotice) w.schoolNotice = '';
  if (!o.bell) w.bell = [];
  return w;
}
