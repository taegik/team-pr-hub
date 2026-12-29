/**
 * Team PR 업무 협업툴 - 구글 시트 연동 스크립트
 *
 * 설치: 구글 시트 > 확장 프로그램 > Apps Script 에 이 파일 전체를 붙여넣고 저장
 *  1) 시트를 새로고침하면 상단에 [팀 협업툴] 메뉴가 생깁니다.
 *  2) [팀 협업툴] > [1. 처음 설정하기] 에서 첫 로그인용 팀 비밀번호를 정합니다.
 *  3) Apps Script 화면에서 [배포] > [새 배포] > 웹 앱
 *     실행: 나 / 액세스: 모든 사용자
 *
 * 팀원은 이름과 팀 비밀번호로 처음 들어온 뒤 각자 비밀번호를 정합니다.
 * 비밀번호는 암호화된 값으로만 저장되고 시트에는 표시되지 않습니다.
 *
 * 메일 알림과 백업은 권한이 더 필요해서 Jobs.gs 로 따로 둡니다.
 */

var SH = { TASK: '업무', COMMENT: '댓글', LOG: '이력', LOCK: '주차잠금', RULE: '반복업무', LEAVE: '휴가', HOLI: '공휴일', MEET: '회의록', TRASH: '휴지통', ALARM: '알림', CONF: '설정' };

var COLS = {
  '업무': ['id', '업무명', '담당자', '마감일', '상태', '구분', '계열사', '종류', '주차', '잠금', '메모',
           '첨부1', '첨부2', '첨부3', '첨부4', '버전', '등록자', '수정자', '수정일시',
           '프로젝트', '체크리스트', '고정'],
  '댓글': ['id', '업무id', '작성자', '내용', '작성일시'],
  '이력': ['일시', '작성자', '업무id', '업무명', '내용'],
  '주차잠금': ['주차', '잠금', '작성자', '일시'],
  '반복업무': ['id', '업무명', '담당자', '요일', '구분', '계열사', '종류', '메모', '사용', '마지막등록주차'],
  '휴가': ['id', '이름', '종류', '시작일', '종료일', '사유', '버전', '등록자', '수정일시'],
  '공휴일': ['날짜', '이름'],
  '회의록': ['id', '회의명', '계열사', '날짜', '시작', '종료', '장소', '참석자', '기타참석자', '상태', '본문', '첨부1', '첨부2', '첨부3',
            '버전', '등록자', '수정자', '수정일시', '프로젝트'],
  '휴지통': ['id', '종류', '제목', '데이터1', '데이터2', '데이터3', '삭제자', '삭제일시'],
  '알림': ['이름', '메일', '사용', '수정일시'],
  '설정': ['담당자', '노션 표기', '구분', '계열사', '종류', '구글캘린더 주소', '노션 회의록 주소', '계열사 다른 표기']
};

var KEYS = ['id', 'title', 'assignees', 'due', 'status', 'category', 'company', 'type', 'week', 'locked', 'memo',
            'file1', 'file2', 'file3', 'file4', 'version', 'createdBy', 'updatedBy', 'updatedAt', 'project', 'check', 'pins'];
var STATUS = ['시작 전', '진행 중', '완료', '취소'];
var LEAVES = ['연차', '대체휴가', '오전반차', '오후반차', '기타사유'];
var LABEL = { title: '업무명', assignees: '담당자', due: '마감일', status: '상태', category: '구분',
              company: '계열사', type: '종류', week: '주차', locked: '잠금', memo: '메모', files: '첨부', project: '프로젝트', check: '체크리스트' };
var TOKEN_DAYS = 30;

/* 같은 방식으로 저장하는 메뉴들: [키, 시트 열 이름, 형식] */
var DOCS = {
  projects: { sheet: '프로젝트', label: '프로젝트', need: ['title'], fields: [['title', '프로젝트명', 200], ['company', '계열사', 40], ['members', '담당자', 'list'],
    ['start', '시작일', 'date'], ['end', '종료일', 'date'], ['status', '상태', 20], ['memo', '설명', 20000], ['link', '자료 링크', 'url']] },
  calls: { sheet: 'IR문의', label: 'IR 문의', need: ['title', 'date'], fields: [['date', '통화일', 'date'], ['time', '시각', 5], ['minutes', '통화시간', 10], ['company', '계열사', 40],
    ['type', '유형', 40], ['caller', '문의자', 100], ['title', '문의 내용', 1000], ['answer', '답변', 5000], ['members', '담당자', 'list'], ['status', '상태', 20]] },
  events: { sheet: '팀일정', label: '팀 일정', need: ['title', 'start'], fields: [['title', '일정', 200], ['kind', '구분', 20], ['start', '시작일', 'date'], ['end', '종료일', 'date'],
    ['time', '시각', 5], ['place', '장소', 200], ['members', '참석자', 'list'], ['memo', '메모', 5000]] },
  links: { sheet: '자료링크', label: '자료 링크', need: ['title', 'link'], fields: [['title', '자료명', 200], ['link', '주소', 'url'], ['group', '묶음', 40], ['memo', '설명', 1000]] },
  roles: { sheet: 'R&R', label: 'R&R', need: ['title'], fields: [['title', '이름', 60], ['part', '파트', 60], ['memo', '담당 업무', 10000]] },
  sets: { sheet: '업무세트', label: '업무 세트', need: ['title', 'memo'], fields: [['title', '세트명', 100], ['memo', '업무 목록', 10000]] }
};
Object.keys(DOCS).forEach(function (k) {
  COLS[DOCS[k].sheet] = ['id'].concat(DOCS[k].fields.map(function (f) { return f[1]; }), ['버전', '등록자', '수정자', '수정일시']);
});
var SCHEMA = '5';

/* ---------- 시트 메뉴 ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('팀 협업툴')
    .addItem('1. 처음 설정하기', 'setupTeamHub')
    .addItem('첫 로그인용 팀 비밀번호 바꾸기', 'changeTeamPassword')
    .addSeparator()
    .addItem('팀원 비밀번호 초기화', 'resetMemberPassword')
    .addItem('팀원 접속 차단 / 해제', 'toggleMember')
    .addToUi();
}

function askMember_(title, text) {
  var ui = SpreadsheetApp.getUi(), r = ui.prompt(title, text, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return '';
  var n = r.getResponseText().trim();
  if (config_().members.indexOf(n) < 0 && !account_(n)) { ui.alert("'" + n + "' 이름을 찾지 못했습니다. 설정 탭의 담당자 이름과 똑같이 입력해 주세요."); return ''; }
  return n;
}
function resetMemberPassword() {
  var n = askMember_('팀원 비밀번호 초기화', '초기화할 팀원 이름을 입력하세요.\n그 팀원은 팀 비밀번호로 들어와 새 비밀번호를 정합니다.');
  if (!n) return;
  props_().deleteProperty('ACC:' + n);
  SpreadsheetApp.getUi().alert(n + '님의 비밀번호를 초기화했습니다.');
}
function toggleMember() {
  var n = askMember_('팀원 접속 차단 / 해제', '이름을 입력하면 접속을 차단하고, 이미 차단된 팀원이면 해제합니다.');
  if (!n) return;
  var a = account_(n) || {};
  a.off = !a.off;
  if (!a.off && !a.h) props_().deleteProperty('ACC:' + n); else props_().setProperty('ACC:' + n, JSON.stringify(a));
  SpreadsheetApp.getUi().alert(n + (a.off ? '님의 접속을 차단했습니다.' : '님의 접속 차단을 해제했습니다.'));
}
/* 배포 전 점검용: Apps Script 편집기에서 실행하면 건수만 기록합니다 */
function checkTeamHub() {
  ensureSheets_(true);
  var t = Date.now(), r = load_({ force: true, hard: true }, ''), first = Date.now() - t;
  fresh_();
  t = Date.now();
  var again = load_({ force: true }, ''), same = ['tasks', 'meetings', 'docs', 'leaves', 'locks', 'rules', 'comments', 'config', 'holidays'].every(function (k) { return JSON.stringify(r[k]) === JSON.stringify(again[k]); });
  console.log(JSON.stringify({ ok: r.ok, sameAfterCache: same, tasks: r.tasks.length, meetings: r.meetings.length, leaves: r.leaves.length, members: r.config.members.length, docs: Object.keys(r.docs).length, sheetMs: first, cacheMs: Date.now() - t }));
}

function setupTeamHub() {
  ensureSheets_();
  changeTeamPassword();
}

function changeTeamPassword() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('첫 로그인용 팀 비밀번호', '팀원이 처음 들어올 때 쓸 비밀번호를 8자 이상으로 입력하세요.\n바꾸면 모든 팀원이 다시 로그인하지만, 각자 정한 비밀번호는 그대로입니다.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var pw = r.getResponseText().trim();
  if (pw.length < 8) { ui.alert('8자 이상으로 입력해 주세요. 비밀번호가 저장되지 않았습니다.'); return; }
  setPassword_(pw);
  ui.alert('비밀번호를 저장했습니다. 팀원에게 개별로 전달해 주세요.');
}

/* ---------- 인증 ---------- */

/* 한 요청 안에서 같은 값을 여러 번 읽지 않도록 보관. 잠금을 얻으면 비우고 새로 읽음 */
var MEMO = { props: null, rows: {}, stash: null };
function fresh_() { MEMO = { props: null, rows: {}, stash: null }; }
function props_() {
  var sp = PropertiesService.getScriptProperties();
  if (!MEMO.props) MEMO.props = sp.getProperties();
  var m = MEMO.props;
  return {
    getProperty: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setProperty: function (k, v) { m[k] = String(v); sp.setProperty(k, String(v)); },
    setProperties: function (o) { Object.keys(o).forEach(function (k) { m[k] = String(o[k]); }); sp.setProperties(o); },
    deleteProperty: function (k) { delete m[k]; sp.deleteProperty(k); }
  };
}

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

function account_(name) { var v = props_().getProperty('ACC:' + name); return v ? JSON.parse(v) : null; }
function same_(a, b) { return String(a) === String(b); }

function login_(q) {
  var p = props_(), name = String(q.name || '').trim(), pw = String(q.password || '');
  if (q.name === undefined) return fail_('update', '사이트가 업데이트되었습니다. 새로고침(F5)한 뒤 이름과 비밀번호로 다시 로그인해 주세요.');
  if (!p.getProperty('PW_HASH')) return fail_('setup', '아직 팀 비밀번호가 설정되지 않았습니다. 시트의 [팀 협업툴] 메뉴에서 먼저 설정해 주세요.');
  var known = conf_().members.indexOf(name) >= 0 || conf_(true).members.indexOf(name) >= 0, cache = CacheService.getScriptCache(), key = 'f:' + (known ? encodeURIComponent(name) : '?');
  var fails = Number(cache.get(key) || 0);
  if (fails >= 10) return fail_('blocked', '여러 번 틀려 잠시 막혔습니다. 5분 뒤 다시 시도해 주세요.');
  var acc = known ? account_(name) : null, first = known && !acc;
  var ok = known && (acc ? !!acc.h && !acc.off && same_(hashPw_(pw, acc.s), acc.h) : same_(hashPw_(pw, p.getProperty('PW_SALT')), p.getProperty('PW_HASH')));
  if (!ok) {
    cache.put(key, String(fails + 1), 300);
    return fail_('password', '이름 또는 비밀번호가 맞지 않습니다. 처음이면 팀 비밀번호를, 이미 정했으면 내 비밀번호를 입력해 주세요.');
  }
  return first ? { ok: true, first: true, name: name, token: token_(name, 'new') } : { ok: true, name: name, token: token_(name, 'full') };
}
function setMyPassword_(q, who) {
  var pw = String(q.next || ''), acc = account_(who.name), p = props_();
  if (who.mode === 'new' && acc) return fail_('auth', '이미 비밀번호를 정한 이름입니다. 내 비밀번호로 로그인해 주세요.');
  if (who.mode !== 'new' && !(acc && same_(hashPw_(String(q.current || ''), acc.s), acc.h))) return fail_('password', '지금 비밀번호가 맞지 않습니다.');
  if (pw.length < 8) return fail_('input', '8자 이상으로 정해 주세요.');
  if (same_(hashPw_(pw, p.getProperty('PW_SALT')), p.getProperty('PW_HASH'))) return fail_('input', '팀 비밀번호와 다른 비밀번호로 정해 주세요.');
  var s = Utilities.getUuid() + Utilities.getUuid();
  p.setProperty('ACC:' + who.name, JSON.stringify({ s: s, h: hashPw_(pw, s), k: Utilities.getUuid() }));
  return { ok: true, name: who.name, token: token_(who.name, 'full') };
}
/* 토큰: 만료시각.이름.종류.서명 - 비밀번호를 바꾸거나 차단하면 바로 무효 */
function token_(name, mode) {
  var body = (Date.now() + (mode === 'new' ? 900000 : TOKEN_DAYS * 86400000)) + '.' + encodeURIComponent(name).replace(/\./g, '%2E') + '.' + mode, acc = account_(name);
  return body + '.' + sign_(body + '|' + (acc ? acc.k : ''));
}
function who_(token) {
  var a = String(token || '').split('.');
  if (a.length !== 4 || !props_().getProperty('TOKEN_KEY') || !(Number(a[0]) > Date.now())) return null;
  var name; try { name = decodeURIComponent(a[1]); } catch (e) { return null; }
  var acc = account_(name);
  if (acc && acc.off) return null;
  if (a[2] === 'full' && !acc) return null;
  return same_(sign_(a.slice(0, 3).join('.') + '|' + (acc ? acc.k : '')), a[3]) ? { name: name, mode: a[2] } : null;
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
  saveMeeting: saveMeeting_, removeMeeting: removeMeeting_, addTasks: addTasks_,
  bulk: bulk_, pin: pin_, saveDoc: saveDoc_, removeDoc: removeDoc_, restore: restore_, saveAlarm: saveAlarm_
};

/* 어떤 저장이 어떤 데이터를 바꾸는지 */
var TOUCH = {
  save: ['tasks'], remove: ['tasks'], bulk: ['tasks'], rollover: ['tasks'], importTasks: ['tasks'], addTasks: ['tasks'], pin: ['tasks'],
  setLock: ['locks'], addComment: ['comments'], removeComment: ['comments'], saveRule: ['rules', 'tasks'], removeRule: ['rules'],
  saveLeave: ['leaves'], removeLeave: ['leaves'], saveMeeting: ['meetings'], removeMeeting: ['meetings'], saveDoc: ['docs'], removeDoc: ['docs'],
  restore: ['tasks', 'meetings', 'docs', 'comments'], saveAlarm: ['alarms']
};
var GROUPS = ['tasks', 'locks', 'comments', 'rules', 'leaves', 'meetings', 'docs', 'alarms'];

function handle_(q) {
  fresh_();
  if (q.action === 'login') return login_(q);
  var who = who_(q.token);
  if (q.action === 'setMyPassword' && who) return withLock_(function () { return setMyPassword_(q, who); });
  if (!who || who.mode !== 'full') return fail_('auth', '다시 로그인해 주세요.');
  if (q.action === 'load') return load_(q, who.name);
  if (q.action === 'trash') return { ok: true, trash: trashList_() };
  if (q.action === 'history') return history_(q);
  if (!Object.prototype.hasOwnProperty.call(WRITE, q.action)) return fail_('action', '알 수 없는 요청입니다.');
  return withLock_(function () {
    var r = WRITE[q.action](q, who.name);
    if (r.ok) { SpreadsheetApp.flush(); r.rev = bump_(TOUCH[q.action]); r.g = groups_(); }
    return r;
  });
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return fail_('busy', '다른 팀원이 저장 중입니다. 잠시 뒤 다시 시도해 주세요.');
  try {
    fresh_();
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
function groups_() { var o = JSON.parse(props_().getProperty('GREV') || '{}'); GROUPS.forEach(function (k) { o[k] = o[k] || 0; }); return o; }
function bump_(touched) {
  var r = rev_() + 1, g = groups_();
  touched.forEach(function (k) { g[k] = r; });
  props_().setProperties({ REV: String(r), GREV: JSON.stringify(g) });
  return r;
}

/* ---------- 시트 읽기·쓰기 ---------- */

function sheet_(name) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name); }

/* 시트와 열을 한 번만 맞추고, 이후 요청에서는 건너뜀 */
function ensureSheets_(force) {
  if (!force && props_().getProperty('SCHEMA') === SCHEMA) return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(COLS).forEach(function (name) {
    var s = ss.getSheetByName(name), cols = COLS[name];
    if (!s) { s = ss.insertSheet(name); s.appendRow(cols); s.setFrozenRows(1); return; }
    var n = s.getLastColumn();
    if (n < cols.length) s.getRange(1, n + 1, 1, cols.length - n).setValues([cols.slice(n)]);
  });
  props_().setProperty('SCHEMA', SCHEMA);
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
  if (!MEMO.rows[name]) { var s = sheet_(name); MEMO.rows[name] = s ? s.getDataRange().getValues().slice(1) : []; }
  return MEMO.rows[name];
}
function drop_(name, i) { delete MEMO.rows[name]; sheet_(name).deleteRow(i + 2); }
function append_(name, rows) {
  if (!rows.length) return;
  delete MEMO.rows[name];
  if (!sheet_(name)) ensureSheets_(true);
  var s = sheet_(name), start = s.getLastRow() + 1;
  var need = start + rows.length - 1 - s.getMaxRows();
  if (need > 0) s.insertRowsAfter(s.getMaxRows(), need);
  s.getRange(start, 1, rows.length, COLS[name].length).setValues(rows.map(function (r) { return r.map(cell_); }));
}
function rewrite_(name, index, row) {
  delete MEMO.rows[name];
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
  t.check = checks_(t.check);
  t.pins = split_(r[21]);
  ['file1', 'file2', 'file3', 'file4'].forEach(function (k) { delete t[k]; });
  return t;
}
function fromTask_(t) {
  return [t.id, t.title, t.assignees.join(', '), t.due, t.status, t.category, t.company, t.type, t.week, t.locked, t.memo,
          t.files[0], t.files[1], t.files[2], t.files[3], t.version, t.createdBy, t.updatedBy, t.updatedAt,
          t.project || '', t.check && t.check.length ? JSON.stringify(t.check) : '', (t.pins || []).join(', ')];
}
function checks_(v) {
  if (typeof v === 'string') { try { v = JSON.parse(v || '[]'); } catch (e) { v = []; } }
  return (Array.isArray(v) ? v : []).slice(0, 50).map(function (x) { return { t: clip_(x && x.t, 200), d: !!(x && x.d) }; }).filter(function (x) { return x.t; });
}
/* 바뀐 업무가 있는 구간만 한 번에 저장 */
function writeTasks_(all, idx) {
  if (!idx.length) return;
  var a = Math.min.apply(null, idx), b = Math.max.apply(null, idx);
  delete MEMO.rows[SH.TASK];
  sheet_(SH.TASK).getRange(a + 2, 1, b - a + 1, COLS[SH.TASK].length).setValues(all.slice(a, b + 1).map(function (t) { return fromTask_(t).map(cell_); }));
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
    locked: t.locked === true, memo: clip_(t.memo, 20000), files: files,
    project: clip_(t.project, 80), check: checks_(t.check), pins: []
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

/* 시트 탭 하나를 읽는 데 0.3초 이상 걸려서, 읽은 결과를 압축해 임시 저장소에 두고
   그 뒤로 바뀌지 않았으면(번호가 같으면) 시트를 다시 읽지 않음. 실패해도 시트에서 읽으면 되므로 오류는 무시 */
var STASH = { tasks: 6, meetings: 6, docs: 3, comments: 2, locks: 1, rules: 1, leaves: 1, config: 1, holidays: 1, alarms: 1, recent: 1 };
function stash_(key, stamp, hard, make) {
  if (!hard) {
    try {
      if (!MEMO.stash) {
        var keys = [];
        Object.keys(STASH).forEach(function (k) { for (var i = 0; i < STASH[k]; i++) keys.push('d:' + k + ':' + i); });
        MEMO.stash = CacheService.getScriptCache().getAll(keys);
      }
      var head = MEMO.stash['d:' + key + ':0'], n = head ? Number(head.split('|')[1]) : 0, mark = stamp + '|' + n + '|', text = '';
      for (var i = 0; i < n; i++) { var c = MEMO.stash['d:' + key + ':' + i]; if (!c || c.indexOf(mark) !== 0) { text = ''; break; } text += c.slice(mark.length); }
      if (text) return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(text), 'application/x-gzip')).getDataAsString('UTF-8'));
    } catch (e) { /* 시트에서 읽음 */ }
  }
  var data = make();
  try {
    var z = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(data), 'text/plain')).getBytes()), size = 90000, parts = Math.ceil(z.length / size);
    if (parts <= STASH[key]) {
      var put = {};
      for (var j = 0; j < parts; j++) put['d:' + key + ':' + j] = stamp + '|' + parts + '|' + z.slice(j * size, (j + 1) * size);
      CacheService.getScriptCache().putAll(put, 21600);
    }
  } catch (e) { /* 임시 저장 없이 진행 */ }
  return data;
}
/* 설정·공휴일은 시트에서 손으로 고치는 탭이라 10분마다 다시 읽음 */
function tenMin_() { return 't' + Math.floor(Date.now() / 600000); }
function conf_(hard) { return stash_('config', tenMin_(), hard, config_); }

function load_(q, user) {
  ensureSheets_();
  var g = groups_(), hard = q.hard === true;
  addRecurring_(stash_('rules', g.rules, hard, rules_));
  /* 저장 중이던 행을 놓치지 않도록 다음 비교 시각은 1분 앞당겨 알려 줌 */
  var since = Utilities.formatDate(new Date(Date.now() - 60000), 'Asia/Seoul', "yyyy-MM-dd'T'HH:mm:ss'+09:00'");
  var rev = rev_(), old = !q.force && q.g ? q.g : null;
  g = groups_();
  if (!q.force && q.rev !== undefined && Number(q.rev) === rev) return { ok: true, rev: rev, same: true };
  function need(k) { return !old || Number(old[k]) !== g[k]; }
  function get(k, make) { return stash_(k, g[k], hard, make); }
  var r = { ok: true, rev: rev, g: g, since: since, recent: stash_('recent', rev, hard, function () { return tail_(SH.LOG, 15).reverse().map(toLog_); }) };
  if (need('tasks')) {
    var all = get('tasks', tasks_);
    if (old && q.since) { r.taskIds = all.map(function (t) { return t.id; }); r.taskNew = all.filter(function (t) { return t.updatedAt >= q.since; }); }
    else r.tasks = all;
  }
  if (need('locks')) r.locks = get('locks', locks_);
  if (need('rules')) r.rules = get('rules', rules_);
  if (need('leaves')) r.leaves = get('leaves', leaves_);
  if (need('docs')) r.docs = get('docs', docs_);
  if (need('meetings')) r.meetings = get('meetings', meetings_);
  if (need('comments')) r.comments = get('comments', function () { return rows_(SH.COMMENT).filter(function (x) { return text_(x[0]); }).map(toComment_); });
  if (!old) { r.config = conf_(hard); r.holidays = stash_('holidays', tenMin_(), hard, holidays_); r.me = get('alarms', alarms_)[user] || { email: '', on: false }; }
  return r;
}
function tail_(name, n) {
  var s = sheet_(name), last = s ? s.getLastRow() : 0, k = Math.min(n, last - 1);
  return k > 0 ? s.getRange(last - k + 1, 1, k, COLS[name].length).getValues() : [];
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
    if (k === 'files' || k === 'memo' || k === 'check' || k === 'project') { if (JSON.stringify(x) !== JSON.stringify(y)) out.push(LABEL[k] + ' 수정'); return; }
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
  n.pins = old.pins;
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
  trash_('업무', old, old.title, user);
  drop_(SH.TASK, i);
  log_([{ user: user, id: old.id, title: old.title, text: '업무 삭제 (휴지통)' }]);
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
  var ids = {}, logs = [], moved = 0, skipped = 0, idx = [];
  (q.ids || []).forEach(function (id) { ids[id] = 1; });
  var all = rows_(SH.TASK).map(toTask_);
  all.forEach(function (t, i) {
    if (!ids[t.id]) return;
    if (t.locked || locks[t.week] || t.status === '완료' || t.status === '취소') { skipped++; return; }
    var from = t.week;
    t.week = q.week;
    if (q.moveDue && t.due) { t.due = dayOf_(q.week, utc_(t.due).getUTCDay() || 7); }
    t.version++; t.updatedBy = user; t.updatedAt = now_();
    idx.push(i);
    logs.push({ user: user, id: t.id, title: t.title, text: '주차 이월: ' + (from || '미지정') + ' → ' + q.week });
    moved++;
  });
  writeTasks_(all, idx);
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
  drop_(SH.COMMENT, i);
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
  drop_(SH.RULE, i);
  log_([{ user: user, id: '', title: t, text: '반복 업무 규칙 삭제' }]);
  return { ok: true };
}

function pendingRule_(r) { return r.active && r.last < week_(today_()); }

/* 그 주에 누군가 처음 접속할 때 이번 주 업무를 한 번만 등록 */
function addRecurring_(rules) {
  if (!rules.some(pendingRule_)) return;
  withLock_(function () { if (makeRecurring_()) SpreadsheetApp.flush(), bump_(['tasks', 'rules']); return { ok: true }; });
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
        company: r.company, type: r.type, week: w, locked: false, memo: r.memo, files: ['', '', '', ''], version: 1, project: '', check: [], pins: [],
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
  drop_(SH.LEAVE, i);
  log_([{ user: user, id: '', title: o.name + ' 휴가', text: o.kind + ' ' + period_(o) + ' 취소' }]);
  return { ok: true, id: o.id };
}

/* ---------- 회의록 ---------- */

var BODY_MAX = 45000;
function toMeeting_(r) {
  return { id: text_(r[0]), title: text_(r[1]), company: text_(r[2]), date: text_(r[3]), start: time_(r[4]), end: time_(r[5]), place: text_(r[6]),
           members: split_(r[7]), guests: text_(r[8]), status: text_(r[9]), body: text_(r[10]), files: [text_(r[11]), text_(r[12]), text_(r[13])],
           version: Number(r[14] || 1), createdBy: text_(r[15]), updatedBy: text_(r[16]), updatedAt: text_(r[17]), project: text_(r[18]) };
}
function time_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Seoul', 'HH:mm') : text_(v); }
function meetings_() { return rows_(SH.MEET).filter(function (r) { return text_(r[0]); }).map(toMeeting_); }

function saveMeeting_(q, user) {
  var x = q.meeting || {}, id = clip_(x.id, 80), body = String(x.body || '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
  if (body.length > BODY_MAX) return fail_('input', '본문이 너무 깁니다(' + body.length + '자). ' + BODY_MAX + '자 아래로 줄이거나 두 건으로 나눠 주세요.');
  function hm(v) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : ''; }
  var files = (x.files || []).slice(0, 3).map(function (f) { return /^https?:\/\//i.test(String(f).trim()) ? clip_(f, 2000) : ''; });
  while (files.length < 3) files.push('');
  var n = { id: id, title: clip_(x.title, 300), company: clip_(x.company, 40), date: String(x.date || ''), start: hm(x.start), end: hm(x.end), place: clip_(x.place, 200),
            members: (x.members || []).map(function (a) { return clip_(String(a).replace(/,/g, ' '), 40); }).filter(String).slice(0, 30), guests: clip_(x.guests, 1000),
            status: ['시작 전', '진행 중', '완료'].indexOf(x.status) >= 0 ? x.status : '진행 중', body: body, files: files, project: clip_(x.project, 80) };
  if (!id || !n.title) return fail_('input', '회의명을 입력해 주세요.');
  if (!validDate_(n.date)) return fail_('input', '회의 날짜를 입력해 주세요.');
  var i = findRow_(SH.MEET, id), old = i < 0 ? null : toMeeting_(rows_(SH.MEET)[i]), v = Number(x.version || 0);
  if (!old && v > 0) return fail_('gone', '다른 팀원이 이미 삭제한 회의록입니다. 필요하면 내용을 복사해 새로 등록해 주세요.');
  var L = { title: '회의명', company: '계열사', date: '날짜', start: '시작 시간', end: '종료 시간', place: '장소', members: '참석자', guests: '기타참석자', status: '상태', body: '본문', files: '첨부', project: '프로젝트' };
  var changed = old ? Object.keys(L).filter(function (k) { return String(old[k]) !== String(n[k]); }) : [];
  if (old && !changed.length) return { ok: true, meeting: old };
  if (old && v !== old.version) { var c = fail_('conflict', (old.updatedBy || '다른 팀원') + '님이 먼저 수정했습니다.'); c.meeting = old; return c; }
  n.version = old ? old.version + 1 : 1; n.createdBy = old ? old.createdBy : user; n.updatedBy = user; n.updatedAt = now_();
  var row = [n.id, n.title, n.company, n.date, n.start, n.end, n.place, n.members.join(', '), n.guests, n.status, n.body, files[0], files[1], files[2],
             n.version, n.createdBy, n.updatedBy, n.updatedAt, n.project];
  if (old) rewrite_(SH.MEET, i, row); else append_(SH.MEET, [row]);
  log_([{ user: user, id: id, title: n.title, text: old ? '회의록 수정: ' + changed.map(function (k) { return L[k]; }).join(', ') : '회의록 등록' }]);
  return { ok: true, meeting: n };
}
function removeMeeting_(q, user) {
  var i = findRow_(SH.MEET, q.id);
  if (i < 0) return { ok: true, id: q.id };
  var o = toMeeting_(rows_(SH.MEET)[i]);
  if (Number(q.version || 0) !== o.version) return fail_('conflict', (o.updatedBy || '다른 팀원') + '님이 먼저 수정했습니다. 내용을 다시 확인해 주세요.');
  trash_('회의록', o, o.title, user);
  drop_(SH.MEET, i);
  log_([{ user: user, id: o.id, title: o.title, text: '회의록 삭제 (휴지통)' }]);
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

/* ---------- 여러 건 한꺼번에 바꾸기 ---------- */

function bulk_(q, user) {
  var set = q.set || {}, ids = {}, locks = locks_(), all = rows_(SH.TASK).map(toTask_), idx = [], logs = [], locked = 0, at = now_();
  (q.ids || []).slice(0, 500).forEach(function (id) { ids[id] = 1; });
  if (set.status !== undefined && STATUS.indexOf(set.status) < 0) return fail_('input', '상태가 올바르지 않습니다.');
  if (set.due && !validDate_(set.due)) return fail_('input', '마감일이 올바르지 않습니다.');
  var gone = [];
  all.forEach(function (t, i) {
    if (!ids[t.id]) return;
    if (t.locked || locks[t.week] || (set.due && locks[week_(set.due)])) { locked++; return; }
    if (set.remove === true) { gone.push(i); return; }
    var old = JSON.parse(JSON.stringify(t));
    if (set.status !== undefined) t.status = set.status;
    if (Array.isArray(set.assignees)) t.assignees = clean_({ assignees: set.assignees }).assignees;
    if (set.due) { t.due = set.due; t.week = week_(set.due); }
    if (set.project !== undefined) t.project = clip_(set.project, 80);
    var d = diff_(old, t);
    if (!d) return;
    t.version++; t.updatedBy = user; t.updatedAt = at;
    idx.push(i);
    logs.push({ user: user, id: t.id, title: t.title, text: d });
  });
  writeTasks_(all, idx);
  if (gone.length > 100) return fail_('input', '삭제는 한 번에 100건까지 할 수 있습니다.');
  gone.reverse().forEach(function (i) {
    trash_('업무', all[i], all[i].title, user);
    drop_(SH.TASK, i);
    logs.push({ user: user, id: all[i].id, title: all[i].title, text: '업무 삭제 (휴지통)' });
  });
  log_(logs);
  return { ok: true, changed: idx.length + gone.length, locked: locked };
}

/* 별표는 사람마다 따로. 업무 버전은 올리지 않음 */
function pin_(q, user) {
  var i = findRow_(SH.TASK, q.id);
  if (i < 0) return fail_('gone', '다른 팀원이 이미 삭제한 업무입니다.');
  var t = toTask_(rows_(SH.TASK)[i]);
  t.pins = t.pins.filter(function (n) { return n !== user; });
  if (q.on === true) t.pins.push(user);
  t.updatedAt = now_();
  rewrite_(SH.TASK, i, fromTask_(t));
  return { ok: true, pins: t.pins };
}

/* ---------- 프로젝트·IR 문의·팀 일정·자료·R&R·업무 세트 ---------- */

function toDoc_(col, r) {
  var f = DOCS[col].fields, o = { id: text_(r[0]) }, n = f.length + 1;
  f.forEach(function (x, i) { o[x[0]] = x[2] === 'list' ? split_(r[i + 1]) : x[0] === 'time' ? time_(r[i + 1]) : text_(r[i + 1]); });
  o.version = Number(r[n] || 1); o.createdBy = text_(r[n + 1]); o.updatedBy = text_(r[n + 2]); o.updatedAt = text_(r[n + 3]);
  return o;
}
function fromDoc_(col, o) {
  return [o.id].concat(DOCS[col].fields.map(function (x) { return x[2] === 'list' ? (o[x[0]] || []).join(', ') : o[x[0]]; }), [o.version, o.createdBy, o.updatedBy, o.updatedAt]);
}
function docs_() {
  var out = {};
  Object.keys(DOCS).forEach(function (c) { out[c] = rows_(DOCS[c].sheet).filter(function (r) { return text_(r[0]); }).map(function (r) { return toDoc_(c, r); }); });
  return out;
}
function docCol_(c) { return Object.prototype.hasOwnProperty.call(DOCS, c) ? DOCS[c] : null; }
function saveDoc_(q, user) {
  var D = docCol_(q.col), x = q.item || {}, n = { id: clip_(x.id, 80) }, bad = '';
  if (!D || !n.id) return fail_('input', '저장할 항목이 올바르지 않습니다.');
  D.fields.forEach(function (f) {
    var v = x[f[0]];
    if (f[2] === 'list') n[f[0]] = clean_({ assignees: Array.isArray(v) ? v : [] }).assignees;
    else if (f[2] === 'date') { n[f[0]] = v && validDate_(String(v)) ? String(v) : ''; if (v && !n[f[0]]) bad = f[1] + ' 날짜가 올바르지 않습니다.'; }
    else if (f[2] === 'url') { n[f[0]] = /^https?:\/\//i.test(String(v || '').trim()) ? clip_(v, 2000) : ''; if (v && !n[f[0]]) bad = '주소는 https:// 로 시작해야 합니다.'; }
    else { if (String(v || '').length > f[2]) bad = f[1] + '은(는) ' + f[2] + '자까지 쓸 수 있습니다.'; n[f[0]] = clip_(v, f[2]); }
  });
  D.need.forEach(function (k) { if (!n[k]) bad = D.fields.filter(function (f) { return f[0] === k; })[0][1] + '을(를) 입력해 주세요.'; });
  if (!bad && n.start && n.end && n.end < n.start) bad = '종료일이 시작일보다 빠릅니다.';
  if (bad) return fail_('input', bad);
  var i = findRow_(D.sheet, n.id), old = i < 0 ? null : toDoc_(q.col, rows_(D.sheet)[i]), v = Number(x.version || 0);
  if (!old && v > 0) return fail_('gone', '다른 팀원이 이미 삭제한 항목입니다.');
  var same = old && D.fields.every(function (f) { return String(old[f[0]]) === String(n[f[0]]); });
  if (same) return { ok: true, item: old };
  if (old && v !== old.version) { var c = fail_('conflict', (old.updatedBy || '다른 팀원') + '님이 먼저 수정했습니다.'); c.item = old; return c; }
  n.version = old ? old.version + 1 : 1; n.createdBy = old ? old.createdBy : user; n.updatedBy = user; n.updatedAt = now_();
  if (old) rewrite_(D.sheet, i, fromDoc_(q.col, n)); else append_(D.sheet, [fromDoc_(q.col, n)]);
  log_([{ user: user, id: n.id, title: n.title.slice(0, 100), text: D.label + (old ? ' 수정' : ' 등록') }]);
  return { ok: true, item: n };
}
function removeDoc_(q, user) {
  var D = docCol_(q.col);
  if (!D) return fail_('input', '항목이 올바르지 않습니다.');
  var i = findRow_(D.sheet, q.id);
  if (i < 0) return { ok: true };
  var o = toDoc_(q.col, rows_(D.sheet)[i]);
  if (Number(q.version || 0) !== o.version) return fail_('conflict', (o.updatedBy || '다른 팀원') + '님이 먼저 수정했습니다. 내용을 다시 확인해 주세요.');
  trash_(D.label, o, o.title, user);
  drop_(D.sheet, i);
  log_([{ user: user, id: o.id, title: o.title.slice(0, 100), text: D.label + ' 삭제 (휴지통)' }]);
  return { ok: true };
}

/* ---------- 휴지통 (30일 보관) ---------- */

function trash_(kind, obj, title, user) {
  var j = JSON.stringify(obj), n = 45000;
  if (j.length > n * 3) throw new Error('내용이 너무 길어 휴지통에 보관할 수 없습니다.');
  append_(SH.TRASH, [[obj.id, kind, String(title).slice(0, 300), j.slice(0, n), j.slice(n, n * 2), j.slice(n * 2), user, now_()]]);
  var limit = Utilities.formatDate(new Date(Date.now() - 30 * 86400000), 'Asia/Seoul', 'yyyy-MM-dd'), r = rows_(SH.TRASH).slice(), gone = {};
  for (var i = r.length - 1; i >= 0; i--) if (text_(r[i][7]).slice(0, 10) < limit) { if (r[i][1] === '업무') gone[text_(r[i][0])] = 1; drop_(SH.TRASH, i); }
  if (Object.keys(gone).length) { var c = rows_(SH.COMMENT).slice(); for (var k = c.length - 1; k >= 0; k--) if (gone[text_(c[k][1])]) drop_(SH.COMMENT, k); }
}
function trashList_() {
  return rows_(SH.TRASH).filter(function (r) { return text_(r[0]); }).map(function (r) { return { id: text_(r[0]), kind: text_(r[1]), title: text_(r[2]), user: text_(r[6]), at: text_(r[7]) }; }).reverse();
}
function restore_(q, user) {
  var r = rows_(SH.TRASH), i = -1;
  for (var k = r.length - 1; k >= 0; k--) if (text_(r[k][0]) === String(q.id) && text_(r[k][1]) === String(q.kind)) { i = k; break; }
  if (i < 0) return fail_('gone', '이미 복구했거나 보관 기간이 지났습니다.');
  var o = JSON.parse(text_(r[i][3]) + text_(r[i][4]) + text_(r[i][5])), col = Object.keys(DOCS).filter(function (c) { return DOCS[c].label === q.kind; })[0];
  var sheet = q.kind === '업무' ? SH.TASK : q.kind === '회의록' ? SH.MEET : col ? DOCS[col].sheet : '';
  if (!sheet) return fail_('input', '복구할 수 없는 항목입니다.');
  if (findRow_(sheet, o.id) >= 0) return fail_('input', '같은 항목이 이미 있습니다.');
  if (sheet === SH.TASK && locks_()[o.week]) return fail_('locked', o.week + ' 주차가 잠겨 있습니다. 잠금을 해제한 뒤 복구해 주세요.');
  o.version = Number(o.version || 1) + 1; o.updatedBy = user; o.updatedAt = now_();
  append_(sheet, [sheet === SH.TASK ? fromTask_(o) : sheet === SH.MEET ? fromMeeting_(o) : fromDoc_(col, o)]);
  drop_(SH.TRASH, i);
  log_([{ user: user, id: o.id, title: String(o.title).slice(0, 100), text: q.kind + ' 복구' }]);
  return { ok: true };
}
function fromMeeting_(n) {
  return [n.id, n.title, n.company, n.date, n.start, n.end, n.place, n.members.join(', '), n.guests, n.status, n.body, n.files[0], n.files[1], n.files[2],
          n.version, n.createdBy, n.updatedBy, n.updatedAt, n.project || ''];
}

/* ---------- 아침 알림 메일 신청 (본인 것만 읽고 씀, 발송은 Jobs.gs) ---------- */

function alarms_() {
  var o = {};
  rows_(SH.ALARM).forEach(function (x) { if (text_(x[0])) o[text_(x[0])] = { email: text_(x[1]), on: bool_(x[2]) }; });
  return o;
}
function saveAlarm_(q, user) {
  var m = clip_(q.email, 200), on = q.on === true;
  if ((on || m) && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(m)) return fail_('input', '메일 주소를 확인해 주세요.');
  var i = findRow_(SH.ALARM, user), row = [user, m, on, now_()];
  if (i < 0) append_(SH.ALARM, [row]); else rewrite_(SH.ALARM, i, row);
  return { ok: true, me: { email: m, on: on } };
}
