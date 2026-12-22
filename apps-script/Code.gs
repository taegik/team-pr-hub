/**
 * Team PR 업무 협업툴 - 구글 시트 연동 스크립트
 *
 * 설치: 구글 시트 > 확장 프로그램 > Apps Script 에 이 파일 전체를 붙여넣고 저장
 *  1) 시트를 새로고침하면 상단에 [팀 협업툴] 메뉴가 생깁니다.
 *  2) [팀 협업툴] > [1. 처음 설정하기] 에서 팀 비밀번호를 정합니다.
 *  3) Apps Script 화면에서 [배포] > [새 배포] > 웹 앱
 *     실행: 나 / 액세스: 모든 사용자
 *
 * 비밀번호는 암호화된 값으로만 저장되고 시트에는 표시되지 않습니다.
 */

var SH = { TASK: '업무', COMMENT: '댓글', LOG: '이력', LOCK: '주차잠금', RULE: '반복업무', LEAVE: '휴가', HOLI: '공휴일', MEET: '회의록', CONF: '설정' };

var COLS = {
  '업무': ['id', '업무명', '담당자', '마감일', '상태', '구분', '계열사', '종류', '주차', '잠금', '메모',
           '첨부1', '첨부2', '첨부3', '첨부4', '버전', '등록자', '수정자', '수정일시'],
  '댓글': ['id', '업무id', '작성자', '내용', '작성일시'],
  '이력': ['일시', '작성자', '업무id', '업무명', '내용'],
  '주차잠금': ['주차', '잠금', '작성자', '일시'],
  '반복업무': ['id', '업무명', '담당자', '요일', '구분', '계열사', '종류', '메모', '사용', '마지막등록주차'],
  '휴가': ['id', '이름', '종류', '시작일', '종료일', '사유', '버전', '등록자', '수정일시'],
  '공휴일': ['날짜', '이름'],
  '회의록': ['id', '회의명', '계열사', '날짜', '시작', '종료', '장소', '참석자', '기타참석자', '상태', '본문', '첨부1', '첨부2', '첨부3',
            '버전', '등록자', '수정자', '수정일시'],
  '설정': ['담당자', '노션 표기', '구분', '계열사', '종류', '구글캘린더 주소', '노션 회의록 주소', '계열사 다른 표기']
};

var KEYS = ['id', 'title', 'assignees', 'due', 'status', 'category', 'company', 'type', 'week', 'locked', 'memo',
            'file1', 'file2', 'file3', 'file4', 'version', 'createdBy', 'updatedBy', 'updatedAt'];
var STATUS = ['시작 전', '진행 중', '완료', '취소'];
var LEAVES = ['연차', '대체휴가', '오전반차', '오후반차', '기타사유'];
var LABEL = { title: '업무명', assignees: '담당자', due: '마감일', status: '상태', category: '구분',
              company: '계열사', type: '종류', week: '주차', locked: '잠금', memo: '메모', files: '첨부' };
var TOKEN_DAYS = 30;

/* ---------- 시트 메뉴 ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('팀 협업툴')
    .addItem('1. 처음 설정하기', 'setupTeamHub')
    .addItem('비밀번호 바꾸기', 'changeTeamPassword')
    .addToUi();
}

function setupTeamHub() {
  ensureSheets_();
  changeTeamPassword();
}

function changeTeamPassword() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('팀 비밀번호', '팀원이 함께 쓸 비밀번호를 8자 이상으로 입력하세요.\n바꾸면 모든 팀원이 다시 로그인해야 합니다.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var pw = r.getResponseText().trim();
  if (pw.length < 8) { ui.alert('8자 이상으로 입력해 주세요. 비밀번호가 저장되지 않았습니다.'); return; }
  setPassword_(pw);
  ui.alert('비밀번호를 저장했습니다. 팀원에게 개별로 전달해 주세요.');
}

/* ---------- 인증 ---------- */

function props_() { return PropertiesService.getScriptProperties(); }

function hex_(bytes) {
  return bytes.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function hashPw_(pw, salt) {
  var h = salt + '|' + pw;
  for (var i = 0; i < 200; i++) {
    h = hex_(Utilities.computeHmacSha256Signature(h, salt, Utilities.Charset.UTF_8));
  }
  return h;
}

function setPassword_(pw) {
  var salt = Utilities.getUuid() + Utilities.getUuid();
  props_().setProperties({ PW_SALT: salt, PW_HASH: hashPw_(pw, salt), TOKEN_KEY: Utilities.getUuid() + Utilities.getUuid() });
}

function sign_(text) {
  return hex_(Utilities.computeHmacSha256Signature(text, props_().getProperty('TOKEN_KEY'), Utilities.Charset.UTF_8));
}

function login_(pw) {
  var p = props_();
  if (!p.getProperty('PW_HASH')) return fail_('setup', '아직 팀 비밀번호가 설정되지 않았습니다. 시트의 [팀 협업툴] 메뉴에서 먼저 설정해 주세요.');
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('fails') || 0);
  if (fails >= 10) return fail_('blocked', '비밀번호를 여러 번 틀려 잠시 막혔습니다. 5분 뒤 다시 시도해 주세요.');
  if (hashPw_(String(pw || ''), p.getProperty('PW_SALT')) !== p.getProperty('PW_HASH')) {
    cache.put('fails', String(fails + 1), 300);
    return fail_('password', '비밀번호가 맞지 않습니다.');
  }
  var exp = String(Date.now() + TOKEN_DAYS * 86400000);
  return { ok: true, token: exp + '.' + sign_(exp) };
}

function validToken_(token) {
  var a = String(token || '').split('.');
  if (a.length !== 2 || !props_().getProperty('TOKEN_KEY')) return false;
  return Number(a[0]) > Date.now() && sign_(a[0]) === a[1];
}

/* ---------- 요청 처리 ---------- */

function doGet() {
  return json_({ ok: true, message: 'Team PR 협업툴 연동이 켜져 있습니다.' });
}

function doPost(e) {
  try {
    return json_(handle_(JSON.parse(e.postData.contents || '{}')));
  } catch (err) {
    return json_(fail_('server', '처리 중 오류가 발생했습니다: ' + err.message));
  }
}

var WRITE = {
  save: save_, remove: remove_, setLock: setLock_, addComment: addComment_, removeComment: removeComment_,
  rollover: rollover_, importTasks: importTasks_, saveRule: saveRule_, removeRule: removeRule_,
  saveLeave: saveLeave_, removeLeave: removeLeave_,
  saveMeeting: saveMeeting_, removeMeeting: removeMeeting_, addTasks: addTasks_
};

function handle_(q) {
  if (q.action === 'login') return login_(q.password);
  if (!validToken_(q.token)) return fail_('auth', '다시 로그인해 주세요.');
  if (q.action === 'load') return load_(q);
  if (q.action === 'history') return history_(q);
  if (!Object.prototype.hasOwnProperty.call(WRITE, q.action)) return fail_('action', '알 수 없는 요청입니다.');
  if (!String(q.user || '').trim()) return fail_('user', '이름을 먼저 선택해 주세요.');
  return withLock_(function () {
    var r = WRITE[q.action](q, clip_(q.user, 40));
    if (r.ok) r.rev = bump_();
    return r;
  });
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return fail_('busy', '다른 팀원이 저장 중입니다. 잠시 뒤 다시 시도해 주세요.');
  try {
    ensureSheets_();
    var r = fn();
    SpreadsheetApp.flush();
    return r;
  } finally {
    lock.releaseLock();
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function fail_(code, message) { return { ok: false, code: code, message: message }; }
function rev_() { return Number(props_().getProperty('REV') || 0); }
function bump_() { var r = rev_() + 1; props_().setProperty('REV', String(r)); return r; }

/* ---------- 시트 읽기·쓰기 ---------- */

function sheet_(name) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name); }

function ensureSheets_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(COLS).forEach(function (name) {
    if (ss.getSheetByName(name)) return;
    var s = ss.insertSheet(name);
    s.appendRow(COLS[name]);
    s.setFrozenRows(1);
  });
}

function text_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd');
  return v === null || v === undefined ? '' : String(v);
}
function bool_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function clip_(v, n) { return text_(v).trim().slice(0, n); }
/* 앞에 ' 를 붙여 수식이나 날짜로 바뀌지 않게 글자로 저장 */
function cell_(v) {
  if (typeof v === 'boolean' || typeof v === 'number') return v;
  return v === '' || v === null || v === undefined ? '' : "'" + v;
}
function rows_(name) {
  var s = sheet_(name);
  return s ? s.getDataRange().getValues().slice(1) : [];
}
function append_(name, rows) {
  if (!rows.length) return;
  var s = sheet_(name), start = s.getLastRow() + 1;
  var need = start + rows.length - 1 - s.getMaxRows();
  if (need > 0) s.insertRowsAfter(s.getMaxRows(), need);
  s.getRange(start, 1, rows.length, COLS[name].length).setValues(rows.map(function (r) { return r.map(cell_); }));
}
function rewrite_(name, index, row) {
  sheet_(name).getRange(index + 2, 1, 1, COLS[name].length).setValues([row.map(cell_)]);
}
function findRow_(name, id) {
  var r = rows_(name);
  for (var i = 0; i < r.length; i++) if (text_(r[i][0]) === String(id)) return i;
  return -1;
}
function now_() { return Utilities.formatDate(new Date(), 'Asia/Seoul', "yyyy-MM-dd'T'HH:mm:ss'+09:00'"); }
function split_(v) { return text_(v).split(',').map(function (s) { return s.trim(); }).filter(String); }

function toTask_(r) {
  var t = {};
  KEYS.forEach(function (k, i) { t[k] = text_(r[i]); });
  t.assignees = split_(r[2]);
  t.locked = bool_(r[9]);
  t.version = Number(r[15] || 1);
  t.files = [t.file1, t.file2, t.file3, t.file4];
  ['file1', 'file2', 'file3', 'file4'].forEach(function (k) { delete t[k]; });
  return t;
}
function fromTask_(t) {
  return [t.id, t.title, t.assignees.join(', '), t.due, t.status, t.category, t.company, t.type, t.week, t.locked, t.memo,
          t.files[0], t.files[1], t.files[2], t.files[3], t.version, t.createdBy, t.updatedBy, t.updatedAt];
}
function tasks_() { return rows_(SH.TASK).filter(function (r) { return text_(r[0]); }).map(toTask_); }

function clean_(t) {
  var due = /^\d{4}-\d{2}-\d{2}$/.test(t.due || '') ? t.due : '';
  var files = (t.files || []).slice(0, 4).map(function (f) { return /^https?:\/\//i.test(String(f).trim()) ? clip_(f, 2000) : ''; });
  while (files.length < 4) files.push('');
  return {
    title: clip_(t.title, 300),
    assignees: (t.assignees || []).map(function (a) { return clip_(String(a).replace(/,/g, ' '), 40); }).filter(String).slice(0, 30),
    due: due,
    status: STATUS.indexOf(t.status) >= 0 ? t.status : '시작 전',
    category: clip_(t.category, 40), company: clip_(t.company, 40), type: clip_(t.type, 40),
    week: /^\d{4}-W\d{2}$/.test(t.week || '') ? t.week : (due ? week_(due) : ''),
    locked: t.locked === true, memo: clip_(t.memo, 20000), files: files
  };
}

function utc_(s) { var a = s.split('-'); return new Date(Date.UTC(+a[0], +a[1] - 1, +a[2])); }
function week_(s) {
  var d = utc_(s);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  var n = Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  return d.getUTCFullYear() + '-W' + ('0' + n).slice(-2);
}
/* 주차(월요일 시작)와 요일(1=월 ~ 7=일)로 날짜 구하기 */
function dayOf_(week, day) {
  var y = +week.slice(0, 4), n = +week.slice(6), j4 = new Date(Date.UTC(y, 0, 4));
  j4.setUTCDate(j4.getUTCDate() - (j4.getUTCDay() || 7) + 1 + (n - 1) * 7 + (day - 1));
  return j4.toISOString().slice(0, 10);
}
function today_() { return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'); }

function locks_() {
  var o = {};
  rows_(SH.LOCK).forEach(function (r) { if (text_(r[0])) o[text_(r[0])] = bool_(r[1]); });
  return o;
}
function log_(list) { append_(SH.LOG, list.map(function (x) { return [now_(), x.user, x.id, x.title, x.text]; })); }

/* ---------- 불러오기 ---------- */

function load_(q) {
  ensureSheets_();
  addRecurring_();
  var rev = rev_();
  if (!q.force && q.rev !== undefined && Number(q.rev) === rev) return { ok: true, rev: rev, same: true };
  var log = rows_(SH.LOG);
  /* 회의록은 본문이 길어서 바뀌었을 때만 보냄 */
  var mrev = Number(props_().getProperty('MREV') || 0), sameMeet = q.mrev !== undefined && Number(q.mrev) === mrev;
  return {
    mrev: mrev, meetings: sameMeet ? undefined : meetings_(),
    ok: true, rev: rev, tasks: tasks_(), locks: locks_(), config: config_(), rules: rules_(), leaves: leaves_(), holidays: holidays_(),
    comments: rows_(SH.COMMENT).filter(function (r) { return text_(r[0]); }).map(toComment_),
    recent: log.slice(-15).reverse().map(toLog_)
  };
}
function config_() {
  var r = rows_(SH.CONF);
  function col(i) { return r.map(function (x) { return text_(x[i]).trim(); }).filter(String); }
  var alias = {};
  r.forEach(function (x) { if (text_(x[0]).trim() && text_(x[1]).trim()) alias[text_(x[1]).trim()] = text_(x[0]).trim(); });
  return { members: col(0), alias: alias, categories: col(2), companies: col(3), types: col(4), calendar: col(5)[0] || '',
    notion: col(6)[0] || '', companyAlias: r.filter(function (x) { return text_(x[3]).trim() && text_(x[7]).trim(); })
      .map(function (x) { return { company: text_(x[3]).trim(), names: split_(x[7]) }; }) };
}
function toComment_(r) { return { id: text_(r[0]), taskId: text_(r[1]), user: text_(r[2]), text: text_(r[3]), at: text_(r[4]) }; }
function toLog_(r) { return { at: text_(r[0]), user: text_(r[1]), taskId: text_(r[2]), title: text_(r[3]), text: text_(r[4]) }; }
function history_(q) {
  return { ok: true, history: rows_(SH.LOG).filter(function (r) { return text_(r[2]) === String(q.id); }).slice(-100).reverse().map(toLog_) };
}

/* ---------- 업무 ---------- */

function blocked_(old, next, locks) {
  if (old && locks[old.week]) return old.week + ' 주차가 잠겨 있어 바꿀 수 없습니다.';
  if (next && locks[next.week]) return next.week + ' 주차가 잠겨 있어 등록할 수 없습니다.';
  if (old && old.locked && (!next || next.locked)) return '잠긴 업무입니다. 잠금을 먼저 해제해 주세요.';
  return '';
}

function diff_(a, b) {
  var out = [];
  Object.keys(LABEL).forEach(function (k) {
    var x = a[k], y = b[k];
    if (k === 'files' || k === 'memo') { if (String(x) !== String(y)) out.push(LABEL[k] + ' 수정'); return; }
    if (k === 'locked') { if (x !== y) out.push(y ? '업무 잠금' : '업무 잠금 해제'); return; }
    x = Array.isArray(x) ? x.join(', ') : x; y = Array.isArray(y) ? y.join(', ') : y;
    if (x !== y) out.push(LABEL[k] + ': ' + (x || '없음') + ' → ' + (y || '없음'));
  });
  return out.join('\n');
}

function save_(q, user) {
  var n = clean_(q.task || {}), id = clip_(q.task && q.task.id, 80), locks = locks_();
  if (!n.title) return fail_('input', '업무명을 입력해 주세요.');
  if (!id) return fail_('input', '업무 번호가 없습니다.');
  var i = findRow_(SH.TASK, id), msg;
  if (i < 0) {
    if (Number(q.task.version || 0) > 0) return fail_('gone', '다른 팀원이 이미 삭제한 업무입니다.');
    msg = blocked_(null, n, locks);
    if (msg) return fail_('locked', msg);
    n.id = id; n.version = 1; n.createdBy = user; n.updatedBy = user; n.updatedAt = now_();
    append_(SH.TASK, [fromTask_(n)]);
    log_([{ user: user, id: id, title: n.title, text: '업무 등록' }]);
    return { ok: true, task: n };
  }
  var old = toTask_(rows_(SH.TASK)[i]);
  if (Number(q.task.version || 0) !== old.version) {
    var c = fail_('conflict', (old.updatedBy || '다른 팀원') + '님이 먼저 수정했습니다.');
    c.task = old;
    return c;
  }
  msg = blocked_(old, n, locks);
  if (msg) return fail_('locked', msg);
  var d = diff_(old, n);
  if (!d) return { ok: true, task: old };
  n.id = id; n.version = old.version + 1; n.createdBy = old.createdBy; n.updatedBy = user; n.updatedAt = now_();
  rewrite_(SH.TASK, i, fromTask_(n));
  log_([{ user: user, id: id, title: n.title, text: d }]);
  return { ok: true, task: n };
}

function remove_(q, user) {
  var i = findRow_(SH.TASK, q.id);
  if (i < 0) return { ok: true, id: q.id };
  var old = toTask_(rows_(SH.TASK)[i]), msg = blocked_(old, null, locks_());
  if (msg) return fail_('locked', msg);
  sheet_(SH.TASK).deleteRow(i + 2);
  /* 되살릴 수 있도록 삭제 내용은 이력에 남김 */
  log_([{ user: user, id: old.id, title: old.title, text: '업무 삭제 (' + [old.week, old.status, old.assignees.join(', '), old.company].filter(String).join(' / ') + ')' + (old.memo ? '\n메모: ' + old.memo : '') }]);
  return { ok: true, id: old.id };
}

function setLock_(q, user) {
  if (!/^\d{4}-W\d{2}$/.test(q.week || '')) return fail_('input', '주차가 올바르지 않습니다.');
  var row = [q.week, q.locked === true, user, now_()], i = findRow_(SH.LOCK, q.week);
  if (i < 0) append_(SH.LOCK, [row]); else rewrite_(SH.LOCK, i, row);
  log_([{ user: user, id: '', title: q.week, text: q.locked === true ? '주차 잠금' : '주차 잠금 해제' }]);
  return { ok: true, locks: locks_() };
}

function rollover_(q, user) {
  if (!/^\d{4}-W\d{2}$/.test(q.week || '')) return fail_('input', '주차가 올바르지 않습니다.');
  var locks = locks_();
  if (locks[q.week]) return fail_('locked', q.week + ' 주차가 잠겨 있습니다.');
  var ids = {}, logs = [], moved = 0, skipped = 0;
  (q.ids || []).forEach(function (id) { ids[id] = 1; });
  rows_(SH.TASK).forEach(function (r, i) {
    if (!ids[text_(r[0])]) return;
    var t = toTask_(r);
    if (t.locked || locks[t.week] || t.status === '완료' || t.status === '취소') { skipped++; return; }
    var from = t.week;
    t.week = q.week;
    if (q.moveDue && t.due) { t.due = dayOf_(q.week, utc_(t.due).getUTCDay() || 7); }
    t.version++; t.updatedBy = user; t.updatedAt = now_();
    rewrite_(SH.TASK, i, fromTask_(t));
    logs.push({ user: user, id: t.id, title: t.title, text: '주차 이월: ' + (from || '미지정') + ' → ' + q.week });
    moved++;
  });
  log_(logs);
  return { ok: true, moved: moved, skipped: skipped };
}

/* 같은 파일을 다시 올려도 중복 등록되지 않도록 업무명+마감일로 비교 */
function importTasks_(q, user) {
  var have = {}, add = [], dup = 0, bad = 0, at = now_();
  function key(t) { return t.title + '|' + t.due; }
  tasks_().forEach(function (t) { have[key(t)] = (have[key(t)] || 0) + 1; });
  (q.tasks || []).slice(0, 5000).forEach(function (x) {
    var t = clean_(x);
    if (!t.title) { bad++; return; }
    if (have[key(t)] > 0) { have[key(t)]--; dup++; return; }
    t.id = 'imp-' + Utilities.getUuid(); t.version = 1; t.createdBy = user; t.updatedBy = user; t.updatedAt = at;
    add.push(fromTask_(t));
  });
  append_(SH.TASK, add);
  if (add.length) log_([{ user: user, id: '', title: 'CSV 가져오기', text: add.length + '건 등록' }]);
  return { ok: true, added: add.length, duplicated: dup, invalid: bad };
}

/* ---------- 댓글 ---------- */

function addComment_(q, user) {
  var text = clip_(q.text, 3000), i = findRow_(SH.TASK, q.taskId);
  if (!text) return fail_('input', '댓글 내용을 입력해 주세요.');
  if (i < 0) return fail_('gone', '다른 팀원이 이미 삭제한 업무입니다.');
  var id = clip_(q.id, 80) || Utilities.getUuid();
  if (findRow_(SH.COMMENT, id) < 0) append_(SH.COMMENT, [[id, q.taskId, user, text, now_()]]);
  return { ok: true, comment: toComment_(rows_(SH.COMMENT)[findRow_(SH.COMMENT, id)]) };
}
function removeComment_(q, user) {
  var i = findRow_(SH.COMMENT, q.id);
  if (i < 0) return { ok: true, id: q.id };
  if (text_(rows_(SH.COMMENT)[i][2]) !== user) return fail_('owner', '본인이 쓴 댓글만 지울 수 있습니다.');
  sheet_(SH.COMMENT).deleteRow(i + 2);
  return { ok: true, id: q.id };
}

/* ---------- 반복 업무 (매주) ---------- */

function toRule_(r) {
  return { id: text_(r[0]), title: text_(r[1]), assignees: split_(r[2]), day: Number(r[3]) || 1, category: text_(r[4]),
           company: text_(r[5]), type: text_(r[6]), memo: text_(r[7]), active: bool_(r[8]), last: text_(r[9]) };
}
function rules_() { return rows_(SH.RULE).filter(function (r) { return text_(r[0]); }).map(toRule_); }

function saveRule_(q, user) {
  var x = q.rule || {}, n = clean_(x), id = clip_(x.id, 80);
  if (!n.title || !id) return fail_('input', '업무명을 입력해 주세요.');
  var i = findRow_(SH.RULE, id), w = week_(today_());
  var day = Math.min(7, Math.max(1, Number(x.day) || 1));
  /* 이번 주 해당 요일이 이미 지났으면 다음 주부터 등록 */
  var next = i < 0 && dayOf_(w, day) < today_(), last = i < 0 ? (next ? w : '') : text_(rows_(SH.RULE)[i][9]);
  var row = [id, n.title, n.assignees.join(', '), day, n.category, n.company, n.type, n.memo, x.active !== false, last];
  if (i < 0) append_(SH.RULE, [row]); else rewrite_(SH.RULE, i, row);
  log_([{ user: user, id: '', title: n.title, text: i < 0 ? '반복 업무 등록' : '반복 업무 수정' }]);
  makeRecurring_();
  return { ok: true, startsNextWeek: next };
}
function removeRule_(q, user) {
  var i = findRow_(SH.RULE, q.id);
  if (i < 0) return { ok: true };
  var t = text_(rows_(SH.RULE)[i][1]);
  sheet_(SH.RULE).deleteRow(i + 2);
  log_([{ user: user, id: '', title: t, text: '반복 업무 규칙 삭제' }]);
  return { ok: true };
}

function pendingRule_(r) { return r.active && r.last < week_(today_()); }

/* 그 주에 누군가 처음 접속할 때 이번 주 업무를 한 번만 등록 */
function addRecurring_() {
  if (!rules_().some(pendingRule_)) return;
  withLock_(function () { if (makeRecurring_()) bump_(); return { ok: true }; });
}
function makeRecurring_() {
  var w = week_(today_()), add = [], logs = [], locked = locks_()[w];
  if (locked) return 0;
  rows_(SH.RULE).forEach(function (raw, i) {
    if (!text_(raw[0])) return;
    var r = toRule_(raw);
    if (!pendingRule_(r)) return;
    var id = 'rec-' + r.id + '-' + w;
    if (findRow_(SH.TASK, id) < 0) {
      add.push(fromTask_({ id: id, title: r.title, assignees: r.assignees, due: dayOf_(w, r.day), status: '시작 전', category: r.category,
        company: r.company, type: r.type, week: w, locked: false, memo: r.memo, files: ['', '', '', ''], version: 1,
        createdBy: '반복 업무', updatedBy: '반복 업무', updatedAt: now_() }));
      logs.push({ user: '반복 업무', id: id, title: r.title, text: w + ' 자동 등록' });
    }
    raw = [r.id, r.title, r.assignees.join(', '), r.day, r.category, r.company, r.type, r.memo, true, w];
    rewrite_(SH.RULE, i, raw);
  });
  append_(SH.TASK, add);
  log_(logs);
  return add.length;
}

/* ---------- 휴가 ---------- */

function toLeave_(r) {
  return { id: text_(r[0]), name: text_(r[1]), kind: text_(r[2]), start: text_(r[3]), end: text_(r[4]) || text_(r[3]),
           reason: text_(r[5]), version: Number(r[6] || 1), by: text_(r[7]), at: text_(r[8]) };
}
function leaves_() { return rows_(SH.LEAVE).filter(function (r) { return text_(r[0]) && validDate_(text_(r[3])); }).map(toLeave_); }
/* 임시공휴일·회사 휴무일: '공휴일' 탭에 날짜(예: 2027-05-04)와 이름을 적으면 휴가 일수에서 제외 */
function holidays_() {
  var o = {};
  rows_(SH.HOLI).forEach(function (r) { var d = text_(r[0]).trim(); if (validDate_(d)) o[d] = text_(r[1]).trim() || '휴무'; });
  return o;
}
function validDate_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(utc_(s)) && utc_(s).toISOString().slice(0, 10) === s; }
function period_(x) { return x.start === x.end ? x.start : x.start + ' ~ ' + x.end; }

function saveLeave_(q, user) {
  var x = q.leave || {}, id = clip_(x.id, 80), half = /반차$/.test(x.kind || '');
  var n = { name: clip_(x.name, 40), kind: x.kind, start: String(x.start || ''), end: half ? String(x.start || '') : String(x.end || x.start || ''),
            reason: x.kind === '기타사유' ? clip_(x.reason, 100) : '' };
  if (!id || !n.name) return fail_('input', '이름을 선택해 주세요.');
  if (LEAVES.indexOf(n.kind) < 0) return fail_('input', '휴가 종류를 선택해 주세요.');
  if (!validDate_(n.start) || !validDate_(n.end)) return fail_('input', '날짜를 입력해 주세요.');
  if (n.end < n.start) return fail_('input', '종료일이 시작일보다 빠릅니다.');
  if (utc_(n.end) - utc_(n.start) > 366 * 86400000) return fail_('input', '기간은 1년까지 등록할 수 있습니다.');
  var all = leaves_(), i = findRow_(SH.LEAVE, id), old = i < 0 ? null : toLeave_(rows_(SH.LEAVE)[i]);
  if (!old && Number(x.version || 0) > 0) return fail_('gone', '다른 팀원이 이미 삭제한 휴가입니다.');
  if (old && Number(x.version || 0) !== old.version) {
    /* 응답을 못 받아 다시 보낸 같은 내용이면 성공으로 처리 */
    if (['name', 'kind', 'start', 'end', 'reason'].every(function (k) { return old[k] === n[k]; })) return { ok: true, leave: old };
    return fail_('conflict', (old.by || '다른 팀원') + '님이 먼저 수정했습니다. 창을 닫고 다시 열어 주세요.');
  }
  var hit = all.filter(function (o) {
    if (o.id === id || o.name !== n.name || o.start > n.end || o.end < n.start) return false;
    return !(half && /반차$/.test(o.kind) && o.kind !== n.kind);
  })[0];
  if (hit) return fail_('overlap', n.name + '님은 이미 ' + period_(hit) + ' ' + hit.kind + ' 일정이 등록되어 있습니다.');
  var ver = old ? old.version + 1 : 1, row = [id, n.name, n.kind, n.start, n.end, n.reason, ver, user, now_()];
  if (old) rewrite_(SH.LEAVE, i, row); else append_(SH.LEAVE, [row]);
  log_([{ user: user, id: '', title: n.name + ' 휴가', text: (old ? old.kind + ' ' + period_(old) + ' → ' : '') + n.kind + ' ' + period_(n) + (old ? ' 수정' : ' 등록') }]);
  return { ok: true, leave: toLeave_(row) };
}
function removeLeave_(q, user) {
  var i = findRow_(SH.LEAVE, q.id);
  if (i < 0) return { ok: true, id: q.id };
  var o = toLeave_(rows_(SH.LEAVE)[i]);
  sheet_(SH.LEAVE).deleteRow(i + 2);
  log_([{ user: user, id: '', title: o.name + ' 휴가', text: o.kind + ' ' + period_(o) + ' 취소' }]);
  return { ok: true, id: o.id };
}

/* ---------- 회의록 ---------- */

var BODY_MAX = 45000;
function toMeeting_(r) {
  return { id: text_(r[0]), title: text_(r[1]), company: text_(r[2]), date: text_(r[3]), start: time_(r[4]), end: time_(r[5]), place: text_(r[6]),
           members: split_(r[7]), guests: text_(r[8]), status: text_(r[9]), body: text_(r[10]), files: [text_(r[11]), text_(r[12]), text_(r[13])],
           version: Number(r[14] || 1), createdBy: text_(r[15]), updatedBy: text_(r[16]), updatedAt: text_(r[17]) };
}
function time_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Seoul', 'HH:mm') : text_(v); }
function meetings_() { return rows_(SH.MEET).filter(function (r) { return text_(r[0]); }).map(toMeeting_); }
function bumpMeet_() { props_().setProperty('MREV', String(Number(props_().getProperty('MREV') || 0) + 1)); }

function saveMeeting_(q, user) {
  var x = q.meeting || {}, id = clip_(x.id, 80), body = String(x.body || '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
  if (body.length > BODY_MAX) return fail_('input', '본문이 너무 깁니다(' + body.length + '자). ' + BODY_MAX + '자 아래로 줄이거나 두 건으로 나눠 주세요.');
  function hm(v) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : ''; }
  var files = (x.files || []).slice(0, 3).map(function (f) { return /^https?:\/\//i.test(String(f).trim()) ? clip_(f, 2000) : ''; });
  while (files.length < 3) files.push('');
  var n = { id: id, title: clip_(x.title, 300), company: clip_(x.company, 40), date: String(x.date || ''), start: hm(x.start), end: hm(x.end), place: clip_(x.place, 200),
            members: (x.members || []).map(function (a) { return clip_(String(a).replace(/,/g, ' '), 40); }).filter(String).slice(0, 30), guests: clip_(x.guests, 1000),
            status: ['시작 전', '진행 중', '완료'].indexOf(x.status) >= 0 ? x.status : '진행 중', body: body, files: files };
  if (!id || !n.title) return fail_('input', '회의명을 입력해 주세요.');
  if (!validDate_(n.date)) return fail_('input', '회의 날짜를 입력해 주세요.');
  var i = findRow_(SH.MEET, id), old = i < 0 ? null : toMeeting_(rows_(SH.MEET)[i]), v = Number(x.version || 0);
  if (!old && v > 0) return fail_('gone', '다른 팀원이 이미 삭제한 회의록입니다. 필요하면 내용을 복사해 새로 등록해 주세요.');
  var L = { title: '회의명', company: '계열사', date: '날짜', start: '시작 시간', end: '종료 시간', place: '장소', members: '참석자', guests: '기타참석자', status: '상태', body: '본문', files: '첨부' };
  var changed = old ? Object.keys(L).filter(function (k) { return String(old[k]) !== String(n[k]); }) : [];
  if (old && !changed.length) return { ok: true, meeting: old };
  if (old && v !== old.version) { var c = fail_('conflict', (old.updatedBy || '다른 팀원') + '님이 먼저 수정했습니다.'); c.meeting = old; return c; }
  n.version = old ? old.version + 1 : 1; n.createdBy = old ? old.createdBy : user; n.updatedBy = user; n.updatedAt = now_();
  var row = [n.id, n.title, n.company, n.date, n.start, n.end, n.place, n.members.join(', '), n.guests, n.status, n.body, files[0], files[1], files[2],
             n.version, n.createdBy, n.updatedBy, n.updatedAt];
  if (old) rewrite_(SH.MEET, i, row); else append_(SH.MEET, [row]);
  bumpMeet_();
  log_([{ user: user, id: id, title: n.title, text: old ? '회의록 수정: ' + changed.map(function (k) { return L[k]; }).join(', ') : '회의록 등록' }]);
  return { ok: true, meeting: n };
}
function removeMeeting_(q, user) {
  var i = findRow_(SH.MEET, q.id);
  if (i < 0) return { ok: true, id: q.id };
  var o = toMeeting_(rows_(SH.MEET)[i]);
  if (Number(q.version || 0) !== o.version) return fail_('conflict', (o.updatedBy || '다른 팀원') + '님이 먼저 수정했습니다. 내용을 다시 확인해 주세요.');
  sheet_(SH.MEET).deleteRow(i + 2);
  bumpMeet_();
  log_([{ user: user, id: o.id, title: o.title, text: '회의록 삭제 (' + o.date + ')' }]);
  return { ok: true, id: o.id };
}
/* 회의록의 할 일을 업무로 한 번에 등록. 같은 id 는 다시 등록하지 않음 */
function addTasks_(q, user) {
  var locks = locks_(), have = {}, add = [], logs = [], skipped = 0, blocked = [];
  tasks_().forEach(function (t) { have[t.id] = 1; });
  (q.tasks || []).slice(0, 100).forEach(function (x) {
    var t = clean_(x), id = clip_(x.id, 80);
    if (!t.title || !id || have[id]) { skipped++; return; }
    if (locks[t.week]) { blocked.push(t.title); return; }
    have[id] = 1;
    t.id = id; t.version = 1; t.createdBy = user; t.updatedBy = user; t.updatedAt = now_();
    add.push(fromTask_(t));
    logs.push({ user: user, id: id, title: t.title, text: '회의록에서 업무 등록' });
  });
  append_(SH.TASK, add);
  log_(logs);
  return { ok: true, added: add.length, skipped: skipped, blocked: blocked.length };
}
