/**
 * Team PR 업무 협업툴 - 아침 알림 메일과 주간 백업
 *
 * 사이트 연동 코드(Code.gs)와 다른 별도 Apps Script 프로젝트입니다.
 * 여기에 문제가 생기거나 권한을 주지 않아도 사이트는 그대로 동작합니다.
 *
 * 시작: 위쪽 함수 목록에서 start 를 고르고 [실행] > 권한 승인
 * 중지: stop 을 고르고 [실행]
 *
 * 하는 일
 *  - 평일(공휴일 제외) 오전 8시대: 사이트에서 알림을 켠 팀원에게 본인 할 일 메일
 *  - 매주 금요일 저녁: 업무 시트 사본을 '협업툴 백업' 폴더에 저장하고 최근 8개만 보관
 */

var SHEET_ID = '여기에_업무_시트_ID';
var SITE = 'https://taegik.github.io/team-pr-hub/';
var FOLDER = '협업툴 백업', PREFIX = '협업툴 백업 ', KEEP = 8;

function start() {
  stop();
  ScriptApp.newTrigger('morningMail').timeBased().everyDays(1).atHour(8).inTimezone('Asia/Seoul').create();
  ScriptApp.newTrigger('weeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(19).inTimezone('Asia/Seoul').create();
  weeklyBackup();
  console.log('알림과 백업을 켰습니다. 첫 백업도 저장했습니다. 남은 메일 한도: ' + MailApp.getRemainingDailyQuota());
}
function stop() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

function text_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd') : v === null || v === undefined ? '' : String(v); }
function list_(v) { return text_(v).split(',').map(function (s) { return s.trim(); }).filter(String); }
function table_(ss, name) {
  var s = ss.getSheetByName(name);
  if (!s) return [];
  var v = s.getDataRange().getValues(), h = v.shift();
  return v.map(function (r) { var o = {}; h.forEach(function (k, i) { o[k] = r[i]; }); return o; });
}
function md_(s) { return Number(s.slice(5, 7)) + '/' + Number(s.slice(8, 10)); }

/* 받는 사람별 메일 내용을 만듦. 보낼 것이 없으면 만들지 않음 */
function compose_(ss, day) {
  var off = {};
  table_(ss, '공휴일').forEach(function (h) { off[text_(h['날짜'])] = 1; });
  var dow = new Date(day + 'T00:00:00Z').getUTCDay();
  if (dow === 0 || dow === 6 || off[day] || HOLIDAYS.indexOf(day) >= 0) return [];
  var leaves = table_(ss, '휴가').filter(function (l) { return text_(l['시작일']) <= day && (text_(l['종료일']) || text_(l['시작일'])) >= day; });
  var tasks = table_(ss, '업무').filter(function (t) { return t['상태'] !== '완료' && t['상태'] !== '취소' && text_(t['마감일']); });
  var meets = table_(ss, '회의록').filter(function (m) { return text_(m['날짜']) === day; });
  return table_(ss, '알림').filter(function (a) { return (a['사용'] === true || text_(a['사용']).toUpperCase() === 'TRUE') && /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(text_(a['메일'])); }).map(function (a) {
    var me = text_(a['이름']);
    if (leaves.some(function (l) { return text_(l['이름']) === me && !/반차$/.test(text_(l['종류'])); })) return null;
    var mine = tasks.filter(function (t) { return list_(t['담당자']).indexOf(me) >= 0; }).sort(function (x, y) { return text_(x['마감일']) < text_(y['마감일']) ? -1 : 1; });
    var late = mine.filter(function (t) { return text_(t['마감일']) < day; }), now = mine.filter(function (t) { return text_(t['마감일']) === day; });
    var mt = meets.filter(function (m) { return list_(m['참석자']).indexOf(me) >= 0; });
    if (!late.length && !now.length && !mt.length) return null;
    function sec(title, arr, f) { return arr.length ? '■ ' + title + ' ' + arr.length + '건\n' + arr.slice(0, 15).map(function (x) { return '- ' + f(x); }).join('\n') + (arr.length > 15 ? '\n- 외 ' + (arr.length - 15) + '건' : '') + '\n\n' : ''; }
    var tl = function (t) { return text_(t['업무명']) + ' (' + md_(text_(t['마감일'])) + (t['계열사'] ? ', ' + text_(t['계열사']) : '') + ')'; };
    return {
      to: text_(a['메일']),
      subject: '[Team PR] 지연 ' + late.length + '건, 오늘 마감 ' + now.length + '건',
      body: me + '님, ' + md_(day) + ' 할 일입니다.\n\n' + sec('오늘 회의', mt, function (m) { return text_(m['회의명']); }) + sec('오늘 마감', now, tl) + sec('지연', late, tl) +
        (leaves.length ? '■ 오늘 휴가\n- ' + leaves.map(function (l) { return text_(l['이름']) + ' ' + text_(l['종류']); }).join(', ') + '\n\n' : '') +
        SITE + '\n\n협업툴이 자동으로 보낸 메일입니다. 사이트의 관리 > 아침 알림 메일에서 끌 수 있습니다.'
    };
  }).filter(Boolean);
}
function morningMail() {
  compose_(SpreadsheetApp.openById(SHEET_ID), Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd')).forEach(function (m) {
    try { MailApp.sendEmail({ to: m.to, subject: m.subject, body: m.body, name: 'Team PR 협업툴' }); } catch (e) { console.error('메일 발송 실패: ' + e.message); }
  });
}
/* 메일을 보내지 않고 오늘 몇 명에게 갈지 확인 */
function preview() { console.log('오늘 보낼 메일: ' + compose_(SpreadsheetApp.openById(SHEET_ID), Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd')).length + '통'); }

function weeklyBackup() {
  var it = DriveApp.getFoldersByName(FOLDER), dir = null;
  while (it.hasNext() && !dir) { var f = it.next(); if (f.getOwner() && f.getOwner().getEmail() === Session.getEffectiveUser().getEmail()) dir = f; }
  if (!dir) dir = DriveApp.createFolder(FOLDER);
  DriveApp.getFileById(SHEET_ID).makeCopy(PREFIX + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HHmm'), dir);
  var files = [], g = dir.getFiles();
  while (g.hasNext()) { var x = g.next(); if (x.getName().indexOf(PREFIX) === 0) files.push(x); }
  files.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; }).slice(KEEP).forEach(function (x) { x.setTrashed(true); });
}

var HOLIDAYS = ('2026-12-25 2027-01-01 2027-02-06 2027-02-07 2027-02-08 2027-02-09 2027-03-01 2027-05-01 2027-05-03 2027-05-05 2027-05-13 2027-06-06 2027-07-17 2027-07-19 2027-08-15 2027-08-16 2027-09-14 2027-09-15 2027-09-16 2027-10-03 2027-10-04 2027-10-09 2027-10-11 2027-12-25 2027-12-27 2028-01-01 2028-01-26 2028-01-27 2028-01-28 2028-03-01 2028-04-12 2028-05-01 2028-05-02 2028-05-05 2028-06-06 2028-07-17 2028-08-15 2028-10-02 2028-10-03 2028-10-04 2028-10-05 2028-10-09 2028-12-25 2029-01-01 2029-02-12 2029-02-13 2029-02-14 2029-03-01 2029-05-01 2029-05-05 2029-05-07 2029-05-20 2029-05-21 2029-06-06 2029-07-17 2029-08-15 2029-09-21 2029-09-22 2029-09-23 2029-09-24 2029-10-03 2029-10-09 2029-12-25 2030-01-01 2030-02-02 2030-02-03 2030-02-04 2030-02-05 2030-03-01 2030-03-27 2030-05-01 2030-05-05 2030-05-06 2030-05-09 2030-06-06 2030-06-12 2030-07-17 2030-08-15 2030-09-11 2030-09-12 2030-09-13 2030-10-03 2030-10-09 2030-12-25').split(' ');
