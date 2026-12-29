(function () {
"use strict";
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STATUS = ["시작 전", "진행 중", "완료", "취소"], DAYS = ["월", "화", "수", "목", "금", "토", "일"];
const TABS = [["today", "오늘"], ["table", "업무 표"], ["board", "보드"], ["calendar", "캘린더"], ["meet", "회의록"], ["proj", "프로젝트"], ["calls", "IR 문의"], ["report", "보고서"], ["stats", "현황"], ["lib", "자료실"]];
const url = String((window.HUB_CONFIG || {}).apiUrl || "").trim();
const store = {
  get(k) { try { return localStorage.getItem("teamhub." + k) || ""; } catch (e) { return ""; } },
  set(k, v) { try { v ? localStorage.setItem("teamhub." + k, v) : localStorage.removeItem("teamhub." + k); } catch (e) {} }
};
const S = { docs: { projects: [], calls: [], events: [], links: [], roles: [], sets: [] }, me: {}, sel: new Set(), shown: 150, late: false, repMode: "week", cf: { q: "", company: "", status: "" }, tab: "today", token: store.get("token"), user: store.get("user"), demo: null, tasks: [], comments: [], locks: {}, rules: [], recent: [], leaves: [], holidays: {}, leaveOk: false, meetings: [], meetOk: false, g: null, since: "", pend: new Map(), fails: [], mf: { q: "", company: "", who: "", sort: "new" }, calMode: "all", year: "",
  config: { members: [], alias: {}, categories: [], companies: [], types: [], calendar: "" }, rev: undefined, busy: new Set(),
  scope: "mine", group: "week", f: { q: "", who: "", status: "", category: "", company: "", week: "", project: "" }, month: "", gcal: false, period: "all", rep: { week: "", who: "", by: "company", month: "" } };

/* ---------- 날짜 ---------- */
const utc = s => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = d => d.toISOString().slice(0, 10);
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const addDays = (s, n) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
function weekOf(s) {
  const d = utc(s); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return d.getUTCFullYear() + "-W" + String(Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7)).padStart(2, "0");
}
function monday(w) { const d = new Date(Date.UTC(+w.slice(0, 4), 0, 4)); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() || 7) + 1 + (+w.slice(6) - 1) * 7); return iso(d); }
const shiftWeek = (w, n) => weekOf(addDays(monday(w), n * 7));
const md = s => +s.slice(5, 7) + "/" + +s.slice(8);
const dow = s => DAYS[(utc(s).getUTCDay() + 6) % 7];
const weekLabel = w => w ? `${+w.slice(6)}주차 (${md(monday(w))}~${md(addDays(monday(w), 6))})` : "주차 미지정";
const weekFull = w => w ? `${w.slice(0, 4)}년 ${weekLabel(w)}` : "주차 미지정";
const when = s => s ? `${md(s.slice(0, 10))} ${s.slice(11, 16)}` : "";
const open = t => t.status !== "완료" && t.status !== "취소";
const late = t => open(t) && t.due && t.due < today();
const locked = t => t.locked || !!S.locks[t.week];

/* ---------- 휴가 ---------- */
const KINDS = ["연차", "대체휴가", "오전반차", "오후반차", "기타사유"];
const isHalf = k => /반차$/.test(k);
const holiday = d => S.holidays[d] || (window.HUB_HOLIDAYS || {})[d] || "";
const offDay = d => utc(d).getUTCDay() % 6 === 0 || !!holiday(d);
function workDays(a, b) { const l = []; for (let d = a; d <= b && l.length < 400; d = addDays(d, 1)) if (!offDay(d)) l.push(d); return l; }
const span = l => l.start === l.end ? `${md(l.start)}(${dow(l.start)})` : `${md(l.start)}(${dow(l.start)})~${md(l.end)}(${dow(l.end)})`;
const days = (l, from = l.start, to = l.end) => { const a = l.start > from ? l.start : from, b = l.end < to ? l.end : to; return workDays(a, b).length * (isHalf(l.kind) ? 0.5 : 1); };
const awayOn = d => offDay(d) ? [] : S.leaves.filter(l => l.start <= d && l.end >= d).sort((a, b) => a.name.localeCompare(b.name, "ko"));
const awayIn = (a, b) => S.leaves.filter(l => l.start <= b && l.end >= a).sort((x, y) => x.start.localeCompare(y.start) || x.name.localeCompare(y.name, "ko"));
const kindOf = l => l.kind === "기타사유" ? l.reason || "기타사유" : l.kind;

/* ---------- 통신 ---------- */
async function api(action, data = {}) {
  const q = { action, token: S.token, ...data };
  if (S.demo) return S.demo.call({ ...q, token: S.demo.token });
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 45000);
  try {
    const r = await fetch(url, { method: "POST", body: JSON.stringify(q), signal: ac.signal, redirect: "follow" });
    if (!r.ok) throw 0;
    const j = JSON.parse(await r.text());
    if (j.code === "auth") {
      store.set("token", "");
      /* 쓰던 내용이 있으면 창을 닫지 않고 복사할 기회를 줌 */
      if (dirty && dirty()) j.message = "로그인이 만료되었습니다. 입력한 내용을 복사해 둔 뒤 새로고침해 다시 로그인해 주세요.";
      else { S.token = ""; gate(); }
    }
    return j;
  } catch (e) {
    return { ok: false, code: "network", message: "구글 시트에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요." };
  } finally { clearTimeout(timer); }
}
function sync(text, err) { const e = $("#sync"); e.textContent = text; e.classList.toggle("err", !!err); }
let loading = null, polls = 0;
const stamp = () => { const n = S.pend.size; sync(n ? `저장하는 중 ${n}건` : `${S.user || ""} · ${new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false })} 기준 ↻`); };
/* full 이면 전체를, 아니면 지난번 이후 바뀐 것만 받음 */
function load(full, hard) {
  if (loading) return loading;
  loading = (async () => {
    if (full && !S.pend.size) sync("불러오는 중");
    const all = full || !S.g, r = await api("load", all ? { force: true, hard: !!hard } : { rev: S.rev, g: S.g, since: S.since });
    if (!r.ok) { sync("연결 안 됨 · 이전 내용 표시 중", true); if (full) toast(r.message, true); return false; }
    /* 기다리는 사이 내 저장이 먼저 반영됐으면 오래된 응답은 버림 */
    if (r.same || (S.g && r.rev < S.rev)) { stamp(); return true; }
    if (r.taskIds) { const m = new Map(S.tasks.map(t => [t.id, t])); r.taskNew.forEach(t => m.set(t.id, t)); r.tasks = r.taskIds.map(i => m.get(i)); if (r.tasks.some(t => !t)) { S.g = null; loading = null; return load(true); } }
    ["tasks", "comments", "locks", "rules", "recent", "config", "leaves", "holidays", "docs", "me", "meetings"].forEach(k => { if (r[k] !== undefined) S[k] = r[k]; });
    S.rev = r.rev; S.g = r.g || null; S.since = r.since || ""; S.meetOk = S.leaveOk = true;
    S.tasks.forEach(t => { t.check ||= []; t.pins ||= []; t.project ||= ""; });
    S.pend.forEach(p => p.apply());
    filters();
    if (document.activeElement && document.activeElement.matches("#view input[type=search]")) { S.wait = true; lists(); }
    else if (document.activeElement && document.activeElement.matches("#view select, #view input")) S.wait = true;
    else if (S.tab !== "report" || full) render();
    stamp();
    return true;
  })().finally(() => { loading = null; });
  return loading;
}
/* 저장 결과 반영: 그사이 다른 사람이 바꾼 것이 없으면 다시 받지 않음 */
function settle(r) {
  if (S.g && r.rev === S.rev + 1 && r.g) { S.rev = r.rev; S.g = r.g; return; }
  if (r.rev > S.rev || !S.g) reload();
}
/* 화면에 먼저 반영(apply)하고 뒤에서 저장. 실패하면 되돌리고(undo) 쓰던 내용을 다시 열 수 있게 함 */
function bg(id, { apply, undo, call, ok, retry, name }) {
  const p = (async () => {
    const run = { apply }; S.pend.set(id, run); apply(); filters(); render(); stamp();
    const r = await call(); if (S.pend.get(id) === run) S.pend.delete(id);
    if (r.ok) { ok && ok(r); settle(r); } else { undo(r); if (retry) failed(name, r, retry); else toast(r.message, true); reload(); }
    filters(); if (!(document.activeElement && document.activeElement.matches("#view input, #view select"))) render(); else S.wait = true;
    stamp(); return r;
  })();
  p.id = id; const e = S.pend.get(id); if (e) e.done = p; return p;
}
const settled = async id => { const p = S.pend.get(id); if (p && p.done) { toast("앞선 저장이 끝나는 대로 이어서 처리합니다."); await p.done; } };
function failed(name, r, retry) {
  if (!$("#dlg").open && r.code !== "auth") return retry(r);
  S.fails.push({ name, r, retry }); failBar(); toast(`'${name}'을 저장하지 못했습니다.`, true);
}
function failBar() { const b = $("#fails"); b.hidden = !S.fails.length; b.innerHTML = S.fails.map((f, i) => `<div><span>저장하지 못함: ${esc(f.name)}</span><button class="btn ghost sm" data-fail="${i}">다시 열기</button></div>`).join(""); }
async function reload() { if (loading) await loading; return load(false); }
setInterval(() => { if (!document.hidden && !$("#app").hidden) { const h = ++polls % 20 === 0; load(h, h); }; }, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("#app").hidden) load(); });

function toast(text, bad) {
  const e = document.createElement("div"); e.textContent = text; if (bad) e.className = "bad";
  /* 열린 창 위에도 보이도록 가장 위 창 안에 표시 */
  const box = $("#toasts"), top = $("#ask").open ? $("#ask") : $("#dlg").open ? $("#dlg") : document.body;
  top.append(box); box.replaceChildren(e); setTimeout(() => e.remove(), bad ? 6000 : 3000);
}
function ask(title, text, yes, red) {
  const d = $("#ask");
  document.body.append($("#toasts"));
  d.innerHTML = `<div class="db"><h2 style="font-size:18px;margin-bottom:6px">${esc(title)}</h2><p>${esc(text)}</p></div><div class="df"><div><button class="btn ghost" data-v="">취소</button><button class="btn ${red ? "red" : "main"}" data-v="1">${esc(yes)}</button></div></div>`;
  d.returnValue = "";
  d.showModal();
  return new Promise(ok => { d.onclick = e => { const b = e.target.closest("[data-v]"); if (b) d.close(b.dataset.v); }; d.onclose = () => ok(d.returnValue === "1"); });
}

/* ---------- 입장 ---------- */
function gate() {
  $("#app").hidden = true; if ($("#dlg").open) { dirty = null; $("#dlg").close(); }
  const g = $("#gate"), logo = `<img src="icons/symbol.png" alt="">`;
  if (!url) {
    g.innerHTML = `<div class="card gate">${logo}<h1>Team PR 업무 협업툴</h1><p>구글 시트 연결을 준비하고 있습니다. 연결 전에는 예시 업무로 기능을 둘러볼 수 있습니다.</p><button class="btn main" data-act="demo">체험해 보기</button></div>`;
  } else if (!S.token) {
    g.innerHTML = `<form class="card gate" id="login">${logo}<h1>Team PR 업무 협업툴</h1><p>처음이면 팀 비밀번호로 들어온 뒤 내 비밀번호를 정합니다.</p><div id="lerr"></div><label class="f"><span>이름</span><input class="inp" id="lname" name="team-hub-name" autocomplete="off" placeholder="예: 홍길동" value="${esc(S.user)}" required></label><label class="f"><span>비밀번호</span><input class="inp" type="password" id="pw" name="team-hub-code" autocomplete="new-password" required></label><button class="btn main">들어가기</button><button type="button" class="btn ghost" data-act="demo">체험해 보기</button></form>`;
    $(S.user ? "#pw" : "#lname").focus();
    $("#login").onsubmit = async e => {
      e.preventDefault(); const b = $("#login .main"); b.disabled = true; b.textContent = "확인하는 중";
      const r = await api("login", { name: $("#lname").value.trim(), password: $("#pw").value });
      if (r.ok && r.first) return firstPassword(r);
      if (r.ok && r.name) { signed(r); return; }
      b.disabled = false; b.textContent = "들어가기"; $("#lerr").innerHTML = `<div class="msg" role="alert">${esc(r.message || "잠시 뒤 다시 시도해 주세요.")}</div>`;
    };
  } else enter();
}
function signed(r) { S.token = r.token; S.user = r.name; store.set("token", r.token); store.set("user", r.name); enter(); }
const pwFields = `<label class="f"><span>새 비밀번호 (8자 이상)</span><input class="inp" type="password" id="np1" autocomplete="new-password" minlength="8" required></label><label class="f"><span>한 번 더 입력</span><input class="inp" type="password" id="np2" autocomplete="new-password" required></label>`;
function firstPassword(l) {
  $("#gate").innerHTML = `<form class="card gate" id="fp"><h1>${esc(l.name)}님, 내 비밀번호를 정해 주세요</h1><p>다음부터는 이 비밀번호로 들어옵니다. 다른 곳에서 쓰지 않는 것으로 정해 주세요.</p><div id="lerr"></div>${pwFields}<button class="btn main">정하고 시작하기</button></form>`;
  $("#np1").focus();
  $("#fp").onsubmit = async e => {
    e.preventDefault(); const er = m => { $("#lerr").innerHTML = `<div class="msg" role="alert">${esc(m)}</div>`; };
    if ($("#np1").value !== $("#np2").value) return er("두 비밀번호가 다릅니다.");
    const b = $("#fp .main"); b.disabled = true; S.token = l.token; const r = await api("setMyPassword", { next: $("#np1").value });
    if (r.ok) return signed(r); if ($("#fp")) { b.disabled = false; er(r.message); }
  };
}
async function enter() {
  $("#gate").innerHTML = `<div class="card gate"><p style="margin:0" role="status">업무를 불러오는 중입니다.</p></div>`;
  S.rev = undefined; S.g = null;
  if (loading) await loading; S.g = null;
  if (!await load(true)) {
    if (S.token || S.demo) $("#gate").innerHTML = `<div class="card gate"><h1>불러오지 못했습니다</h1><p>인터넷 연결을 확인하고 다시 시도해 주세요.</p><button class="btn main" data-act="retry">다시 시도</button></div>`;
    return;
  }
  start();
}
function start() { $("#gate").innerHTML = ""; $("#app").hidden = false; $("#demoBar").hidden = !S.demo; sync(S.user + " ↻"); filters(); render(); }

/* ---------- 화면 ---------- */
const proj = id => S.docs.projects.find(p => p.id === id), projName = id => (proj(id) || {}).title || "";
const pinned = t => t.pins.includes(S.user);
const uniq = a => [...new Set(a.filter(Boolean))];
const opts = {
  who: () => uniq([...S.config.members, ...S.tasks.flatMap(t => t.assignees)]),
  category: () => uniq([...S.config.categories, ...S.tasks.map(t => t.category)]),
  company: () => uniq([...S.config.companies, ...S.tasks.map(t => t.company)]),
  type: () => uniq([...S.config.types, ...S.tasks.map(t => t.type)]),
  week: () => uniq(S.tasks.map(t => t.week)).sort().reverse()
};
const options = (list, cur, first, label = x => x) => (first != null ? `<option value="">${esc(first)}</option>` : "") + list.map(x => `<option value="${esc(x)}"${x === cur ? " selected" : ""}>${esc(label(x))}</option>`).join("");
const stSel = t => `<select class="st" data-s="${esc(t.status)}" data-st="${esc(t.id)}" aria-label="${esc(t.title)} 상태"${locked(t) || S.busy.has(t.id) ? " disabled" : ""}>${options(STATUS, t.status)}</select>`;
const dueTxt = t => t.due ? `<span class="due${late(t) ? " late" : ""}">${md(t.due)}(${dow(t.due)})${late(t) ? " 지연" : ""}</span>` : `<span class="due">마감일 없음</span>`;
let cmMap = null;
function buildCmMap() { cmMap = new Map(); S.comments.forEach(c => cmMap.set(c.taskId, (cmMap.get(c.taskId) || 0) + 1)); }
const nCm = t => { const n = cmMap ? (cmMap.get(t.id) || 0) : S.comments.filter(c => c.taskId === t.id).length; return n ? ` <span class="cm">댓글 ${n}</span>` : ""; };
const lk = t => locked(t) ? ` <span class="lock">잠금</span>` : "";
const byDue = (a, b) => (a.due || "9999").localeCompare(b.due || "9999") || a.title.localeCompare(b.title, "ko");

function filters() {
  const f = S.f, box = $("#filters");
  if (!box.innerHTML) box.innerHTML = `<input type="search" data-f="q" placeholder="업무명, 메모, 담당자 검색" aria-label="검색">` + ["who", "status", "category", "company", "project", "week"].map(k => `<select data-f="${k}" aria-label="${{ who: "담당자", status: "상태", category: "구분", company: "계열사", project: "프로젝트", week: "주차" }[k]}"></select>`).join("") + `<button class="btn ghost" data-act="late" id="lateBtn" aria-pressed="false"></button><button class="btn ghost" data-act="clearFilters">초기화</button>`;
  const lists = { who: [opts.who(), "전체 담당자"], status: [STATUS, "전체 상태"], category: [opts.category(), "전체 구분"], company: [opts.company(), "전체 계열사"], week: [opts.week(), "전체 주차", weekFull], project: [S.docs.projects.map(p => p.id), "전체 프로젝트", projName] };
  const nl = S.tasks.filter(late).length; $("#lateBtn").textContent = `지연만 ${nl}`; $("#lateBtn").setAttribute("aria-pressed", S.late);
  Object.entries(lists).forEach(([k, [l, first, lab]]) => { const e = $(`[data-f=${k}]`, box); if (document.activeElement !== e) e.innerHTML = options(l, f[k], first, lab); });
}
function filtered() {
  const f = S.f, q = f.q.trim().toLowerCase();
  return S.tasks.filter(t => (!q || [t.title, projName(t.project), t.memo, t.assignees.join(" "), t.category, t.company, t.type].join(" ").toLowerCase().includes(q)) && (!f.who || t.assignees.includes(f.who)) && (!S.late || late(t)) && ["status", "category", "company", "week", "project"].every(k => !f[k] || t[k] === f[k]));
}
function render() {
  $("#tabs").innerHTML = TABS.map(([k, l]) => `<button data-tab="${k}"${k === S.tab ? ' aria-current="page"' : ""}>${l}</button>`).join("");
  $("#filters").hidden = S.tab !== "table" && S.tab !== "board";
  $("#quick").hidden = !["today", "table", "board"].includes(S.tab); bulkBar();
  const a = document.activeElement, key = a && $("#view").contains(a) && (a.dataset.st ? `[data-st="${CSS.escape(a.dataset.st)}"]` : a.dataset.mst ? `[data-mst="${CSS.escape(a.dataset.mst)}"]` : a.dataset.open ? `[data-open="${CSS.escape(a.dataset.open)}"]` : a.dataset.group !== undefined ? "[data-group]" : a.dataset.pick ? `[data-pick="${CSS.escape(a.dataset.pick)}"]` : "");
  S.wait = false;
  const cur = $("#tabs [aria-current]"); if (cur && cur.offsetLeft + cur.offsetWidth > $("#tabs").clientWidth) $("#tabs").scrollLeft = cur.offsetLeft;
  buildCmMap();
  $("#view").innerHTML = views[S.tab]();
  if (key && $("#view " + key)) $("#view " + key).focus({ preventScroll: true });
  if (S.tab === "report") fillReport();
}
const star = t => `<button class="star" data-pin="${esc(t.id)}" aria-pressed="${pinned(t)}" aria-label="${esc(t.title)} 고정" title="내 중요 업무로 고정">${pinned(t) ? "★" : "☆"}</button>`;
const ckn = t => t.check.length ? ` <span class="lock">${t.check.filter(c => c.d).length}/${t.check.length}</span>` : "";
const rowHtml = t => `<div class="row"><button class="t" data-open="${esc(t.id)}">${pinned(t) ? "★ " : ""}${esc(t.title)}${ckn(t)}${nCm(t)}${lk(t)}<small>${esc([projName(t.project), t.company, t.category, t.assignees.join(", ")].filter(Boolean).join(" · "))}</small></button>${dueTxt(t)}${stSel(t)}</div>`;
const byTime = (a, b) => (a.start || "99").localeCompare(b.start || "99");
const mst = m => `<select class="st" data-s="${esc(m.status)}" data-mst="${esc(m.id)}" aria-label="${esc(m.title)} 상태"${S.busy.has(m.id) ? " disabled" : ""}>${options(["시작 전", "진행 중", "완료"], m.status)}</select>`;
const meetRow = m => `<div class="row mr"><button class="t" data-meet="${esc(m.id)}">${esc(m.title)}<small>${esc([m.date === today() ? m.start : md(m.date), m.place, m.members.join(", ")].filter(Boolean).join(" · "))}</small></button>${mst(m)}</div>`;
const leaveRow = l => `<div class="row lr"><button class="t" data-leave="${esc(l.id)}">${esc(l.name)} <span class="lv">${esc(kindOf(l))}</span><small>${span(l)}${l.start !== l.end ? ` · ${days(l)}일` : ""}</small></button></div>`;
const section = (title, list, empty) => list.length || empty ? `<section class="card sec"><h2>${title} <span class="n">${list.length}</span></h2>${list.map(rowHtml).join("") || `<div class="empty">${empty}</div>`}</section>` : "";
const feed = (list, title) => list.map(h => `<div>${title && h.title ? `<strong>${esc(h.title)}</strong>` : ""}<p>${esc(h.text)}</p><small>${esc(h.user)} · ${esc(when(h.at))}</small></div>`).join("");

const views = {
  today() {
    const d = today(), w = weekOf(d), mine = S.tasks.filter(t => S.scope === "all" || t.assignees.includes(S.user));
    const lateL = mine.filter(late).sort(byDue), now = mine.filter(t => open(t) && t.due === d).sort(byDue);
    const rest = mine.filter(t => open(t) && !late(t) && t.due !== d && t.week === w).sort(byDue), done = mine.filter(t => t.status === "완료" && t.week === w).sort(byDue);
    const ev = eventsIn(d, d), mt = S.meetings.filter(m => m.date === d).sort(byTime), todo = S.meetings.filter(m => m.status !== "완료" && m.date < d && (S.scope === "all" || m.members.includes(S.user))).sort((a, b) => b.date.localeCompare(a.date));
    const next = mine.filter(t => open(t) && t.week === shiftWeek(w, 1) && !late(t)).sort(byDue);
    return `<div class="head"><div><h1>${+d.slice(5, 7)}월 ${+d.slice(8)}일 ${dow(d)}요일</h1><p>${weekFull(w)}</p></div><div class="seg"><button data-scope="mine" aria-pressed="${S.scope === "mine"}">내 업무</button><button data-scope="all" aria-pressed="${S.scope === "all"}">팀 전체</button></div></div>
    ${holiday(d) ? `<div class="msg info">오늘은 ${esc(holiday(d))}입니다.</div>` : ""}${awayOn(d).length ? `<div class="away"><strong>오늘 부재</strong>${awayOn(d).map(l => `<button data-leave="${esc(l.id)}">${esc(l.name)} <span>${esc(kindOf(l))}</span></button>`).join("")}</div>` : ""}
    <div class="kpis"><div class="${lateL.length ? "late" : ""}"><span>지연</span><b>${lateL.length}</b></div><div><span>오늘 마감</span><b>${now.length}</b></div><div><span>이번 주 남음</span><b>${rest.length}</b></div><div><span>이번 주 완료</span><b>${done.length}</b></div></div>
    <div class="two"><div>${section("중요 업무", S.tasks.filter(t => pinned(t) && open(t)).sort(byDue))}${ev.length ? `<section class="card sec"><h2>오늘 일정 <span class="n">${ev.length}</span></h2>${ev.map(evRow).join("")}</section>` : ""}${mt.length ? `<section class="card sec"><h2>오늘 회의 <span class="n">${mt.length}</span></h2>${mt.map(meetRow).join("")}</section>` : ""}${section("지연", lateL)}${section("오늘 마감", now, "오늘 마감인 업무가 없습니다.")}${section("이번 주 남은 업무", rest)}${section("다음 주 업무", next)}${section("이번 주 완료", done)}</div>
    <div>${todo.length ? `<section class="card sec"><h2>정리 중인 회의록 <span class="n">${todo.length}</span></h2>${todo.slice(0, 5).map(meetRow).join("")}</section>` : ""}<section class="card sec"><h2>이번 주·다음 주 휴가<button class="btn ghost sm" style="margin-left:auto" data-act="newLeave">휴가 등록</button></h2>${awayIn(d, addDays(monday(w), 13)).map(leaveRow).join("") || `<div class="empty">예정된 휴가가 없습니다.</div>`}</section>
    <section class="card sec"><h2>최근 변경</h2><div class="feed">${feed(S.recent.slice(0, 8), true) || `<div class="empty">아직 변경 기록이 없습니다.</div>`}</div></section></div></div>`;
  },
  table() {
    const list = filtered(), g = {}, w = weekOf(today());
    list.forEach(t => { const k = S.group === "who" ? (t.assignees.length ? t.assignees : [""]) : [t[S.group] || ""]; k.forEach(x => (g[x] ||= []).push(t)); });
    let keys = Object.keys(g);
    if (S.group === "week") keys.sort((a, b) => b.localeCompare(a)); else if (S.group === "status") keys.sort((a, b) => STATUS.indexOf(a) - STATUS.indexOf(b)); else keys.sort((a, b) => !a - !b || a.localeCompare(b, "ko"));
    const all = keys.length; let n = 0; const pin = list.filter(t => pinned(t) && open(t)); keys = keys.filter(k => { const ok = n < S.shown; n += g[k].length; return ok; });
    if (pin.length) { g["★"] = pin; keys.unshift("★"); }
    const pk = l => { const x = l.filter(t => !locked(t)); return `<input type="checkbox" class="pk" data-pg="${esc(x.map(t => t.id).join(","))}" aria-label="이 묶음 모두 선택"${x.length && x.every(t => S.sel.has(t.id)) ? " checked" : ""}${x.length ? "" : " disabled"}>`; };
    return `<div class="bar"><div>${list.length}건 <select class="inp" data-group aria-label="묶어 보기">${[["week", "주차별"], ["status", "상태별"], ["company", "계열사별"], ["category", "구분별"], ["who", "담당자별"]].map(([v, l]) => `<option value="${v}"${v === S.group ? " selected" : ""}>${l} 묶기</option>`).join("")}</select></div><div><button class="btn ghost sm" data-act="sets">업무 세트</button><button class="btn ghost sm" data-act="rollover">미완료 이월</button><button class="btn ghost sm" data-act="locks">주차 잠금</button></div></div>` +
    (keys.map(k => `<section class="card sec"><div class="sh">${pk(g[k])}${k === "★" ? "내 중요 업무" : esc(S.group === "week" ? weekFull(k) : k || "미지정")} <span class="n">${g[k].length}</span>${S.group === "week" && k === w ? '<span class="cm">이번 주</span>' : ""}${S.group === "week" && S.locks[k] ? '<span class="lock">잠금</span>' : ""}</div><table><thead><tr><th>업무명</th><th style="width:17%">담당자</th><th style="width:13%">마감일</th><th style="width:14%">계열사</th><th style="width:8%">구분</th><th style="width:9%">종류</th><th style="width:96px">상태</th></tr></thead><tbody>${g[k].sort(byDue).map(t => `<tr><td><input type="checkbox" class="pk" data-pick="${esc(t.id)}" aria-label="${esc(t.title)} 선택"${S.sel.has(t.id) ? " checked" : ""}${locked(t) ? " disabled" : ""}>${star(t)}<button class="t" data-open="${esc(t.id)}">${esc(t.title)}</button>${ckn(t)}${nCm(t)}${lk(t)}${t.project && projName(t.project) ? `<span class="pj">${esc(projName(t.project))}</span>` : ""}</td><td>${esc(t.assignees.join(", "))}</td><td>${dueTxt(t)}</td><td>${esc(t.company)}</td><td>${esc(t.category)}</td><td class="last">${esc(t.type)}</td><td class="s">${stSel(t)}</td></tr>`).join("")}</tbody></table></section>`).join("") + (list.length && n > S.shown && all > keys.length - (pin.length ? 1 : 0) ? `<button class="btn ghost more" data-act="more">이어서 더 보기</button>` : "") ||
    `<div class="card empty">${S.tasks.length ? "조건에 맞는 업무가 없습니다. 필터를 초기화해 보세요." : `아직 등록된 업무가 없습니다.<br><br><button class="btn main" data-act="newTask">새 업무 등록</button> <button class="btn ghost" data-act="csv">노션 CSV 가져오기</button>`}</div>`);
  },
  board() {
    const list = filtered();
    return `<div class="board">${STATUS.map(s => { const l = list.filter(t => t.status === s).sort((a, b) => open(a) ? byDue(a, b) : byDue(b, a)); return `<section class="col" data-col="${s}"><h2>${s} <span class="n" style="color:var(--mut)">${l.length}</span></h2>${l.slice(0, 60).map(t => `<article class="tk" data-id="${esc(t.id)}" draggable="${!locked(t)}"><button class="t" data-open="${esc(t.id)}">${esc(t.title)}</button><p>${esc([t.company, t.assignees.join(", ")].filter(Boolean).join(" · "))}${nCm(t)}${lk(t)}</p><footer>${dueTxt(t)}${stSel(t)}</footer></article>`).join("")}${l.length > 60 ? `<p class="empty">최근 60건만 표시합니다. 주차 필터로 좁혀 보세요.</p>` : ""}</section>`; }).join("")}</div>`;
  },
  calendar() {
    const m = S.month ||= today().slice(0, 7), first = m + "-01", from = addDays(first, -((utc(first).getUTCDay() + 6) % 7));
    const nextM = addDays(m + "-28", 7).slice(0, 7), n = Math.ceil((utc(nextM + "-01") - utc(from)) / 864e5 / 7) * 7, by = {};
    S.tasks.forEach(t => { if (t.due) (by[t.due] ||= []).push(t); });
    const cal = S.config.calendar, okCal = /^https:\/\/calendar\.google\.com\/calendar\/(u\/\d+\/)?embed\?/.test(cal);
    const head = `<div class="head"><h1>${S.gcal ? "팀 구글 캘린더" : `${m.slice(0, 4)}년 ${+m.slice(5)}월`}</h1><div class="top-act">${S.gcal ? "" : `<div class="seg">${[["all", "전체"], ["leave", "휴가"], ["meet", "회의"], ["event", "일정"], ["task", "업무"]].map(([k, l]) => `<button data-cal="${k}" aria-pressed="${S.calMode === k}">${l}</button>`).join("")}</div><button class="btn main" data-act="newLeave">휴가 등록</button><button class="btn main" data-act="newEvent">일정 등록</button><button class="btn ghost" data-mon="-1">이전 달</button><button class="btn ghost" data-mon="0">오늘</button><button class="btn ghost" data-mon="1">다음 달</button>`}${okCal ? `<button class="btn ghost" data-act="gcal">${S.gcal ? "업무 마감" : "구글 캘린더"}</button>` : ""}</div></div>`;
    if (S.gcal && okCal) return head + `<div class="card sec"><iframe class="gcal" src="${esc(cal)}" title="팀 구글 캘린더"></iframe></div>`;
    return head + (S.calMode === "leave" ? `<section class="card sec"><h2>${+m.slice(5)}월 휴가</h2>${awayIn(first, addDays(nextM + "-01", -1)).map(leaveRow).join("") || `<div class="empty">등록된 휴가가 없습니다.</div>`}</section>` : "") + `<div class="card cal">${DAYS.map(x => `<div class="dw">${x}</div>`).join("")}${Array.from({ length: n }, (_, i) => { const d = addDays(from, i), l = !["all", "task"].includes(S.calMode) ? [] : (by[d] || []).sort((a, b) => open(b) - open(a)), lv = !["all", "leave"].includes(S.calMode) ? [] : awayOn(d), ev = !["all", "event"].includes(S.calMode) ? [] : eventsIn(d, d), mt = !["all", "meet"].includes(S.calMode) ? [] : S.meetings.filter(x => x.date === d).sort(byTime); return `<div class="d${d.slice(0, 7) !== m ? " off" : ""}${d === today() ? " now" : ""}${holiday(d) || i % 7 === 6 ? " hol" : ""}"><span>${+d.slice(8)}</span>${holiday(d) ? `<em>${esc(holiday(d))}</em>` : ""}${lv.map(x => `<button class="chip lvc" data-leave="${esc(x.id)}" title="${esc(x.name + " " + kindOf(x))}">${esc(x.name)} ${esc(kindOf(x))}</button>`).join("")}${ev.map(x => `<button class="chip evc" data-doc="events" data-id="${esc(x.id)}" title="${esc(x.title)}">${x.time && x.start === d ? esc(x.time) + " " : ""}${esc(x.title)}</button>`).join("")}${mt.map(x => `<button class="chip mtc" data-meet="${esc(x.id)}" title="${esc(x.title)}">${x.start ? esc(x.start) + " " : ""}${esc(x.title)}</button>`).join("")}${l.slice(0, 4).map(t => `<button class="chip" data-s="${esc(t.status)}" data-open="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</button>`).join("")}${l.length > 4 ? `<button class="chip" data-day="${d}">외 ${l.length - 4}건</button>` : ""}</div>`; }).join("")}</div>`;
  },
  meet() {
    const f = S.mf, co = uniq(S.meetings.map(m => m.company)).sort((a, b) => a.localeCompare(b, "ko")), nt = /^https:\/\/([\w-]+\.)*notion\.(so|com|site)\//.test(S.config.notion || "") ? S.config.notion : "";
    return `<div class="head"><div><h1>회의록</h1>${nt ? `<p>이전 회의록은 <a href="${esc(nt)}" target="_blank" rel="noopener noreferrer">노션 목록</a>에서 볼 수 있습니다.</p>` : ""}</div><button class="btn main" data-act="newMeet">회의록 쓰기</button></div>
    <div class="filters"><input type="search" data-m="q" placeholder="회의명, 본문, 참석자 검색" aria-label="회의록 검색" value="${esc(f.q)}"><select data-m="company" aria-label="계열사">${options(co, f.company, "전체 계열사")}</select><select data-m="who" aria-label="참석자">${options(uniq(S.meetings.flatMap(m => m.members)), f.who, "전체 참석자")}</select><select data-m="sort" aria-label="보기">${[["new", "최신순"], ["old", "오래된순"], ["company", "계열사별"]].map(([v, l]) => `<option value="${v}"${v === f.sort ? " selected" : ""}>${l}</option>`).join("")}</select></div><div id="ml">${meetList()}</div>`;
  },
  report() {
    const r = S.rep; r.week ||= weekOf(today());
    const ws = Array.from({ length: 14 }, (_, i) => shiftWeek(weekOf(today()), 1 - i));
    const seg = `<div class="seg"><button data-rep="week" aria-pressed="${S.repMode === "week"}">주간</button><button data-rep="month" aria-pressed="${S.repMode === "month"}">월간</button></div>`;
    if (S.repMode === "month") {
      r.month ||= today().slice(0, 7); const ms = uniq([...Array.from({ length: 13 }, (_, i) => addDays(today().slice(0, 7) + "-15", -30.44 * i | 0).slice(0, 7)), r.month]);
      return `<div class="head"><div><h1>월간보고</h1><p>같은 이름의 업무는 한 줄로 묶습니다. 내용을 고친 뒤 복사해 쓰세요. 고친 내용은 저장되지 않습니다.</p></div><div class="top-act">${seg}<button class="btn main" data-act="copyRep">복사하기</button></div></div><div class="filters"><select data-r="month" aria-label="월">${options(ms, r.month, null, m => `${m.slice(0, 4)}년 ${+m.slice(5)}월`)}</select><select data-r="by" aria-label="묶는 기준">${[["company", "계열사별"], ["category", "구분별"], ["who", "담당자별"]].map(([v, l]) => `<option value="${v}"${r.by === v ? " selected" : ""}>${l}</option>`).join("")}</select><select data-r="who" aria-label="담당자">${options(opts.who(), r.who, "팀 전체")}</select><button class="btn ghost" data-act="remake">다시 만들기</button></div><div class="card"><textarea class="rep" id="rep" aria-label="월간보고 내용" spellcheck="false"></textarea></div>`;
    }
    if (r.by === "category") r.by = "company";
    return `<div class="head"><div><h1>주간보고</h1><p>내용을 고친 뒤 복사해 메일이나 단톡방에 붙여 넣으세요. 고친 내용은 저장되지 않습니다.</p></div><div class="top-act">${seg}<button class="btn main" data-act="copyRep">복사하기</button></div></div><div class="filters"><select data-r="week" aria-label="주차">${options(uniq([...ws, r.week]), r.week, null, weekFull)}</select><select data-r="by" aria-label="묶는 기준"><option value="company"${r.by === "company" ? " selected" : ""}>계열사별</option><option value="who"${r.by === "who" ? " selected" : ""}>담당자별</option></select><select data-r="who" aria-label="담당자">${options(opts.who(), r.who, "팀 전체")}</select><button class="btn ghost" data-act="remake">다시 만들기</button></div><div class="card"><textarea class="rep" id="rep" aria-label="주간보고 내용" spellcheck="false"></textarea></div>`;
  },
  stats() {
    const d = today(), y = d.slice(0, 4), from = { all: "", year: y + "-W01", w4: shiftWeek(weekOf(d), -3) }[S.period];
    const l = S.tasks.filter(t => !from || (t.week >= from && (S.period !== "w4" || t.week <= weekOf(d)) && (S.period !== "year" || t.week.startsWith(y))));
    const valid = l.filter(t => t.status !== "취소"), done = l.filter(t => t.status === "완료").length;
    const block = (title, f) => { const g = {}; valid.forEach(t => [].concat(f(t)).forEach(k => { const x = g[k || "미지정"] ||= [0, 0]; x[1]++; if (t.status === "완료") x[0]++; })); const e = Object.entries(g).sort((a, b) => b[1][1] - a[1][1]), mx = e.length ? e[0][1][1] : 1; return `<section class="card sec"><h2>${title}</h2><div class="bars">${e.map(([k, [a, b]]) => `<div class="b"><span>${esc(k)}</span><i><u style="width:${a / mx * 100}%"></u><s style="width:${(b - a) / mx * 100}%"></s></i><em>${a} / ${b}건</em></div>`).join("") || `<div class="empty">표시할 업무가 없습니다.</div>`}</div><div class="leg"><u></u>완료<s></s>미완료</div></section>`; };
    return `<div class="head"><div><h1>완료 현황</h1><p>취소 업무는 완료율과 그래프에서 제외합니다.</p></div><div class="seg">${[["all", "전체"], ["year", "올해"], ["w4", "최근 4주"]].map(([k, t]) => `<button data-period="${k}" aria-pressed="${S.period === k}">${t}</button>`).join("")}</div></div><div class="kpis"><div><span>전체</span><b>${l.length}</b></div><div><span>완료율</span><b>${valid.length ? Math.round(done / valid.length * 100) : 0}%</b></div><div><span>진행 중</span><b>${l.filter(t => t.status === "진행 중").length}</b></div><div><span>시작 전 / 취소</span><b>${l.filter(t => t.status === "시작 전").length} / ${l.length - valid.length}</b></div></div><div class="stats">${block("담당자", t => t.assignees.length ? t.assignees : [""])}${block("계열사", t => t.company)}${block("구분", t => t.category)}${block("종류", t => t.type)}</div>${leaveStats()}`;
  }
};

Object.assign(views, {
  proj() {
    const o = ["진행 중", "시작 전", "보류", "완료"], l = [...S.docs.projects].sort((a, b) => o.indexOf(a.status) - o.indexOf(b.status) || (a.end || "9").localeCompare(b.end || "9"));
    return `<div class="head"><h1>프로젝트</h1><button class="btn main" data-new="projects">프로젝트 만들기</button></div>${l.length ? `<div class="pgrid">${l.map(p => { const [a, b] = progress(p.id), n = S.tasks.filter(t => t.project === p.id && late(t)).length; return `<button class="card pcard" data-proj="${esc(p.id)}"><span class="ptop"><strong>${esc(p.title)}</strong><span class="st" data-s="${esc(p.status)}">${esc(p.status)}</span></span><small>${esc([p.company, p.members.join(", ")].filter(Boolean).join(" · ") || "담당자 미지정")}</small><span class="pbar"><u style="width:${b ? a / b * 100 : 0}%"></u></span><small>${b ? `${Math.round(a / b * 100)}% (${a}/${b}건)` : "연결된 업무 없음"}${n ? ` · <b class="latec">지연 ${n}</b>` : ""}${p.end ? ` · ${md(p.end)}까지` : ""}</small></button>`; }).join("")}</div>` : `<div class="card empty">여러 주에 걸친 업무를 하나로 묶어 진행률을 볼 수 있습니다.<br><br><button class="btn main" data-new="projects">첫 프로젝트 만들기</button></div>`}`;
  },
  calls() {
    const f = S.cf;
    return `<div class="head"><div><h1>IR 문의</h1><p>답변할 문의 ${S.docs.calls.filter(c => c.status !== "완료").length}건</p></div><button class="btn main" data-new="calls">문의 기록</button></div><div class="filters"><input type="search" data-c="q" placeholder="문의, 답변 검색" aria-label="IR 문의 검색" value="${esc(f.q)}"><select data-c="company" aria-label="계열사">${options(uniq(S.docs.calls.map(c => c.company)), f.company, "전체 계열사")}</select><select data-c="status" aria-label="상태">${options(["답변 필요", "처리 중", "완료"], f.status, "전체 상태")}</select></div><div id="cl">${callList()}</div>`;
  },
  lib() {
    const g = {}; [...S.docs.links].sort((a, b) => a.title.localeCompare(b.title, "ko")).forEach(l => (g[l.group || "기타"] ||= []).push(l));
    return `<div class="head"><h1>자료실</h1><div class="top-act"><button class="btn ghost" data-new="roles">R&amp;R 추가</button><button class="btn main" data-new="links">링크 추가</button></div></div><div class="two lib"><div>${Object.entries(g).map(([k, x]) => `<section class="card sec"><h2>${esc(k)} <span class="n">${x.length}</span></h2>${x.map(l => `<div class="row lk"><a class="t" href="${/^https?:/i.test(l.link) ? esc(l.link) : "#"}" target="_blank" rel="noopener noreferrer">${esc(l.title)}${l.memo ? `<small>${esc(l.memo)}</small>` : ""}</a><button class="btn ghost sm" data-doc="links" data-id="${esc(l.id)}">수정</button></div>`).join("")}</section>`).join("") || `<div class="card empty">자주 쓰는 문서와 드라이브 폴더 주소를 모아 두세요.</div>`}</div><section class="card sec"><h2>R&amp;R</h2>${S.docs.roles.map(r => `<div class="role"><div class="lbr"><strong>${esc(r.title)}${r.part ? ` <span class="lv">${esc(r.part)}</span>` : ""}</strong><button class="btn ghost sm" data-doc="roles" data-id="${esc(r.id)}">수정</button></div><div class="pre">${esc(r.memo)}</div></div>`).join("") || `<div class="empty">팀원별 담당 업무를 적어 두세요.</div>`}</section></div>`;
  }
});
function callList() {
  const f = S.cf, q = f.q.trim().toLowerCase(), l = S.docs.calls.filter(c => (!f.company || c.company === f.company) && (!f.status || c.status === f.status) && (!q || [c.title, c.answer, c.caller, c.type, c.company].join(" ").toLowerCase().includes(q))).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)), g = {};
    l.forEach(c => (g[c.date.slice(0, 7)] ||= []).push(c));
  return (Object.entries(g).map(([m, x]) => `<section class="card sec"><div class="sh">${m.slice(0, 4)}년 ${+m.slice(5)}월 <span class="n">${x.length}</span></div>${x.map(c => `<div class="row cr"><button class="t" data-doc="calls" data-id="${esc(c.id)}">${esc(c.title)}<small>${esc([c.company, c.type, c.caller, c.members.join(", ")].filter(Boolean).join(" · "))}</small>${c.answer ? `<small class="an">답변: ${esc(c.answer.slice(0, 120))}${c.answer.length > 120 ? "…" : ""}</small>` : ""}</button><span class="due">${md(c.date)}(${dow(c.date)}) ${esc(c.time)}</span><span class="st" data-s="${c.status === "완료" ? "완료" : "진행 중"}">${esc(c.status)}</span></div>`).join("")}</section>`).join("") || `<div class="card empty">${S.docs.calls.length ? "조건에 맞는 문의가 없습니다." : "전화로 받은 문의와 답변을 기록해 두면 같은 질문에 바로 답할 수 있습니다."}</div>`);
}
const progress = id => { const l = S.tasks.filter(t => t.project === id && t.status !== "취소"); return [l.filter(t => t.status === "완료").length, l.length]; };
const eventsIn = (a, b) => S.docs.events.filter(e => e.start <= b && (e.end || e.start) >= a).sort((x, y) => x.start.localeCompare(y.start) || (x.time || "").localeCompare(y.time || ""));
const evSpan = e => e.end && e.end !== e.start ? `${md(e.start)}~${md(e.end)}` : md(e.start) + (e.time ? " " + e.time : "");
const evRow = e => `<div class="row lr"><button class="t" data-doc="events" data-id="${esc(e.id)}">${esc(e.title)}${e.kind ? ` <span class="lv">${esc(e.kind)}</span>` : ""}<small>${esc([evSpan(e), e.place, e.members.join(", ")].filter(Boolean).join(" · "))}</small></button></div>`;
const lists = () => { if ($("#ml")) $("#ml").innerHTML = meetList(); if ($("#cl")) $("#cl").innerHTML = callList(); };
function meetList() {
  const f = S.mf, q = f.q.trim().toLowerCase();
  const l = S.meetings.filter(m => (!f.company || m.company === f.company) && (!f.who || m.members.includes(f.who)) && (!q || [m.title, m.company, m.place, m.members.join(" "), m.guests, m.body].join(" ").toLowerCase().includes(q)))
    .sort((a, b) => (f.sort === "old" ? 1 : -1) * ((a.date + a.start).localeCompare(b.date + b.start)));
  if (!l.length) return `<div class="card empty">${S.meetings.length ? "조건에 맞는 회의록이 없습니다." : `아직 회의록이 없습니다. 쓰던 회의록을 그대로 붙여 넣어도 됩니다.<br><br><button class="btn main" data-act="newMeet">첫 회의록 쓰기</button>`}</div>`;
  const hit = m => { if (!q) return ""; const i = m.body.toLowerCase().indexOf(q); return i < 0 ? "" : `<small class="hit">…${esc(m.body.slice(Math.max(0, i - 25), i).replace(/\s+/g, " "))}<mark>${esc(m.body.slice(i, i + q.length))}</mark>${esc(m.body.slice(i + q.length, i + q.length + 45).replace(/\s+/g, " "))}…</small>`; };
  const tb = x => `<table class="mt"><thead><tr><th>회의명</th><th style="width:11%">계열사</th><th style="width:12%">일시</th><th style="width:12%">장소</th><th style="width:15%">참석자</th><th style="width:13%">기타참석자</th><th style="width:88px">상태</th></tr></thead><tbody>${x.map(m => `<tr><td><button class="t" data-meet="${esc(m.id)}">${esc(m.title)}</button>${hit(m)}</td><td>${esc(m.company)}</td><td>${md(m.date)}(${dow(m.date)}) ${esc(m.start)}</td><td>${esc(m.place)}</td><td>${esc(m.members.join(", "))}</td><td class="last cut" title="${esc(m.guests)}">${esc(m.guests)}</td><td class="s">${mst(m)}</td></tr>`).join("")}</tbody></table>`;
  const g = {}; l.forEach(m => (g[f.sort === "company" ? m.company || "계열사 미지정" : `${m.date.slice(0, 4)}년 ${+m.date.slice(5, 7)}월`] ||= []).push(m));
  return Object.entries(g).map(([k, x]) => `<section class="card sec"><div class="sh">${esc(k)} <span class="n">${x.length}</span></div>${tb(x)}</section>`).join("");
}
function leaveStats() {
  const ys = uniq([today().slice(0, 4), ...S.leaves.flatMap(l => [l.start.slice(0, 4), l.end.slice(0, 4)])]).sort().reverse(), y = S.year ||= today().slice(0, 4), g = {};
  S.config.members.forEach(n => { g[n] = {}; });
  awayIn(y + "-01-01", y + "-12-31").forEach(l => { const k = isHalf(l.kind) ? "반차" : l.kind, r = g[l.name] ||= {}; r[k] = (r[k] || 0) + days(l, y + "-01-01", y + "-12-31"); });
  const v = n => n ? n + "일" : "-";
  return `<section class="card sec"><h2>휴가 사용 일수<select class="inp" style="margin-left:auto;min-height:32px" data-year aria-label="연도">${options(ys, y, null, x => x + "년")}</select></h2><div class="lt"><div class="lh"><span>이름</span><span>연차</span><span>반차</span><span>대체휴가</span><span>기타사유</span><span>연차+반차</span></div>${Object.entries(g).map(([n, r]) => `<div><span>${esc(n)}</span><span>${v(r["연차"])}</span><span>${v(r["반차"])}</span><span>${v(r["대체휴가"])}</span><span>${v(r["기타사유"])}</span><b>${v((r["연차"] || 0) + (r["반차"] || 0))}</b></div>`).join("")}</div><div class="leg">등록된 예정 휴가를 포함하고 주말과 공휴일은 뺍니다. 반차는 0.5일로 셉니다. 회사 공식 근태가 아닌 팀 참고용입니다.</div></section>`;
}
function reportText() {
  const { week: w, who, by } = S.rep, nx = shiftWeek(w, 1), l = S.tasks.filter(t => !who || t.assignees.includes(who)), g = {};
  const put = (t, k, note) => (by === "who" ? (who ? [who] : t.assignees.length ? t.assignees : ["담당자 미지정"]) : [t.company || "계열사 미지정"]).forEach(n => ((g[n] ||= { a: [], b: [], c: [], d: [] })[k]).push([t, note]));
  l.forEach(t => {
    if (t.status === "완료" && t.week === w) put(t, "a");
    else if (t.status === "진행 중" && t.week && t.week <= w) put(t, "b", t.due && t.due < monday(w) ? "지난주부터 진행" : "");
    else if (t.status === "시작 전" && t.week === w) put(t, "d");
    else if (open(t) && t.week === nx) put(t, "c");
  });
  const line = ([t, note]) => { const x = [by === "who" ? t.company : t.assignees.join(", "), t.due && md(t.due), note].filter(Boolean).join(", "); return `  - ${t.title}${x ? ` (${x})` : ""}`; };
  const mt = S.meetings.filter(m => weekOf(m.date) === w && (!who || m.members.includes(who))).sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b));
  const ev = eventsIn(monday(w), addDays(monday(nx), 6)).filter(e => !who || e.members.includes(who));
  const lv = awayIn(monday(w), addDays(monday(nx), 6)).filter(l => !who || l.name === who);
  const order = by === "who" ? opts.who() : opts.company(), pos = k => { const i = order.indexOf(k); return i < 0 ? 999 : i; };
  const body = Object.keys(g).sort((a, b) => pos(a) - pos(b)).map(k => `■ ${k}\n` + [["a", "금주 완료"], ["b", "진행 중"], ["d", "금주 시작 전"], ["c", "차주 예정"]].filter(([x]) => g[k][x].length).map(([x, n]) => `○ ${n}\n${g[k][x].sort((p, q) => byDue(p[0], q[0])).map(line).join("\n")}`).join("\n")).join("\n\n");
  return `[Team PR 주간보고] ${weekFull(w)}${who ? " - " + who : ""}\n\n${body || "해당 주차에 등록된 업무가 없습니다."}${mt.length ? `\n\n■ 주요 회의\n${mt.map(m => `  - ${m.title} (${md(m.date)})`).join("\n")}` : ""}${ev.length ? `\n\n■ 팀 일정\n${ev.map(e => `  - ${e.title} (${evSpan(e)})`).join("\n")}` : ""}${lv.length ? `\n\n■ 휴가 일정\n${lv.map(l => `  - ${l.name} ${kindOf(l)} (${span(l)})`).join("\n")}` : ""}`;
}
function monthText() {
  const { month: m, who, by } = S.rep, nm = addDays(m + "-28", 7).slice(0, 7), l = S.tasks.filter(t => !who || t.assignees.includes(who)), mon = t => (t.due || (t.week ? addDays(monday(t.week), 3) : "")).slice(0, 7);
  const cur = l.filter(t => mon(t) === m && t.status !== "취소"), done = cur.filter(t => t.status === "완료"), carry = l.filter(t => open(t) && mon(t) && mon(t) <= m), next = l.filter(t => open(t) && mon(t) === nm), g = {};
  const keys = t => by === "who" ? (who ? [who] : t.assignees.length ? t.assignees : ["담당자 미지정"]) : [t[by] || "미지정"], put = (t, k) => keys(t).forEach(n => ((g[n] ||= { a: [], b: [], c: [] })[k]).push(t));
  done.forEach(t => put(t, "a")); carry.forEach(t => put(t, "b")); next.forEach(t => put(t, "c"));
  const lines = x => { const o = new Map(); x.sort(byDue).forEach(t => { const k = t.title.trim(); o.has(k) ? o.get(k).push(t) : o.set(k, [t]); }); return [...o].map(([k, ts]) => { const w = uniq(ts.flatMap(t => t.assignees)).join(", "), ds = uniq(ts.map(t => t.due).filter(Boolean)); return `  - ${k} (${[by !== "who" && w, ts.length > 1 ? `${ts.length}건` : ds[0] && md(ds[0])].filter(Boolean).join(", ")})`.replace(" ()", ""); }).join("\n"); };
  const order = by === "who" ? opts.who() : opts[by](), pos = k => { const i = order.indexOf(k); return i < 0 ? 999 : i; };
  const mt = S.meetings.filter(x => x.date.slice(0, 7) === m && (!who || x.members.includes(who))).sort((a, b) => a.date.localeCompare(b.date)), n = +nm.slice(5);
  return `[Team PR 월간보고] ${m.slice(0, 4)}년 ${+m.slice(5)}월${who ? " - " + who : ""}\n\n완료 ${done.length}건 / 전체 ${cur.length}건 (완료율 ${cur.length ? Math.round(done.length / cur.length * 100) : 0}%), 미완료 ${carry.length}건, ${n}월 예정 ${next.length}건${mt.length ? `, 회의 ${mt.length}건` : ""}\n\n` +
    (Object.keys(g).sort((a, b) => pos(a) - pos(b)).map(k => `■ ${k} (완료 ${g[k].a.length}건)\n` + [["a", "완료"], ["b", "진행 중·미완료"], ["c", `${n}월 예정`]].filter(([x]) => g[k][x].length).map(([x, t]) => `○ ${t}\n${lines(g[k][x])}`).join("\n")).join("\n\n") || "해당 월에 등록된 업무가 없습니다.") +
    (mt.length ? `\n\n■ 주요 회의\n${mt.map(x => `  - ${x.title} (${md(x.date)})`).join("\n")}` : "");
}
function fillReport() { $("#rep").value = S.repMode === "month" ? monthText() : reportText(); }

/* ---------- 업무 창 ---------- */
let dirty = null;
function show(html, wide) { const d = $("#dlg"); document.body.append($("#toasts")); d.className = wide ? "wide" : ""; d.innerHTML = html; dirty = null; if (!d.open) d.showModal(); d.scrollTop = 0; }
const dh = t => `<div class="dh"><h2>${esc(t)}</h2><button class="btn ghost sm" data-act="closeDlg">닫기</button></div>`;
async function closeDlg() { if (dirty && dirty() && !await ask("저장하지 않고 닫을까요?", "입력한 내용이 사라집니다.", "닫기", true)) return; dirty = null; document.body.append($("#toasts")); $("#dlg").close(); }
$("#dlg").addEventListener("cancel", e => { e.preventDefault(); closeDlg(); });

const newId = p => p + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const ppl = (sel) => `<div class="ppl">${uniq([...opts.who(), ...sel]).map(n => `<label><input type="checkbox" name="who" value="${esc(n)}"${sel.includes(n) ? " checked" : ""}><span>${esc(n)}</span></label>`).join("") || "구글 시트 '설정' 탭에 담당자를 적어 주세요."}</div>`;
const sel3 = t => `<div class="g3">${[["company", "계열사"], ["category", "구분"], ["type", "종류"]].map(([k, l]) => `<label class="f"><span>${l}</span><select class="inp" name="${k}">${options(uniq([...opts[k](), t[k]]), t[k], "선택 안 함")}</select></label>`).join("")}</div>`;
function weekOpts(cur) { const n = weekOf(today()); return options(uniq([cur, ...Array.from({ length: 26 }, (_, i) => shiftWeek(n, i - 8))]).sort(), cur, "미지정", weekFull); }

const projOpts = cur => `<option value="">선택 안 함</option>` + S.docs.projects.filter(p => p.status !== "완료" || p.id === cur).map(p => `<option value="${esc(p.id)}"${p.id === cur ? " selected" : ""}>${esc(p.title)}</option>`).join("");
const ckRow = c => `<div class="ckr"><input type="checkbox"${c.d ? " checked" : ""} aria-label="완료"><input class="inp" maxlength="200" value="${esc(c.t)}" aria-label="체크리스트 항목"><button type="button" class="btn ghost sm" data-ckx>빼기</button></div>`;
function editTask(t, preset = {}, note = null) {
  if (t && !note && S.pend.has(t.id)) { settled(t.id).then(() => { const x = S.tasks.find(y => y.id === t.id); if (x) editTask(x); }); return; }
  const isNew = !t || (note && !t.version);
  t ||= { id: newId("t"), title: "", assignees: S.user && opts.who().includes(S.user) ? [S.user] : [], due: today(), status: "시작 전", category: "", company: "", type: "", week: weekOf(today()), locked: false, memo: "", files: ["", "", "", ""], project: "", check: [], pins: [], version: 0, ...preset };
  const wl = !!S.locks[t.week], ro = wl || t.locked;
  show(`${dh(isNew ? "새 업무" : "업무 상세")}<div class="${isNew ? "" : "edit"}"><form id="tf" class="db"><div id="terr"></div>${wl ? `<div class="msg warn">잠긴 주차의 업무입니다. 고치려면 업무 표의 [주차 잠금]에서 먼저 해제해 주세요.</div>` : t.locked ? `<div class="msg warn">잠긴 업무입니다. 고치려면 아래 '업무 잠금'을 해제하고 저장해 주세요.</div>` : ""}
  <label class="f"><span>업무명</span><input class="inp" name="title" maxlength="300" value="${esc(t.title)}" required></label>
  <div class="g3"><label class="f"><span>상태</span><select class="inp" name="status">${options(STATUS, t.status)}</select></label><label class="f"><span>마감일</span><input class="inp" type="date" name="due" value="${esc(t.due)}"></label><label class="f"><span>주차</span><select class="inp" name="week">${weekOpts(t.week)}</select></label></div>
  <div class="lb">담당자</div>${ppl(t.assignees)}<div id="tlv"></div>${sel3(t)}
  <label class="f"><span>프로젝트</span><select class="inp" name="project">${projOpts(t.project)}</select></label>
  <div class="lb">체크리스트</div><div id="tck">${t.check.map(ckRow).join("")}</div><div class="ckadd"><input class="inp" id="ckn" maxlength="200" placeholder="할 일 입력 후 Enter" aria-label="체크리스트 추가"><button type="button" class="btn ghost" id="cka">추가</button></div>
  <label class="f"><span>메모</span><textarea class="inp" name="memo" rows="5">${esc(t.memo)}</textarea></label>
  <div class="lb">첨부 링크</div>${t.files.map((f, i) => `<div class="f" style="margin-bottom:7px;display:flex;gap:7px"${i && !f && !t.files[i - 1] ? " hidden" : ""}><input class="inp" type="url" name="file" placeholder="https://" aria-label="첨부 링크 ${i + 1}" value="${esc(f)}">${/^https?:\/\//i.test(f) ? `<a class="btn ghost" href="${esc(f)}" target="_blank" rel="noopener noreferrer">열기</a>` : ""}</div>`).join("")}
  <label class="ck"><input type="checkbox" name="locked"${t.locked ? " checked" : ""}><span>업무 잠금<small>실수로 고치거나 지우지 못하게 합니다.</small></span></label></form>
  ${isNew ? "" : `<aside class="side"><div class="seg" style="margin-bottom:8px"><button data-side="c" aria-pressed="true">댓글</button><button data-side="h" aria-pressed="false">변경 이력</button></div><div id="side"></div></aside>`}</div>
  <div class="df">${isNew ? "" : `<button class="btn txt" id="tdel"${ro ? " disabled" : ""}>삭제</button>`}<div><button class="btn ghost" data-act="closeDlg">취소</button><button class="btn main" id="tsave"${wl ? " disabled" : ""}>저장</button></div></div>`, !isNew);
  const form = $("#tf"), read = () => { const f = new FormData(form); return { ...t, title: f.get("title").trim(), status: f.get("status"), due: f.get("due"), week: f.get("week"), assignees: f.getAll("who"), company: f.get("company"), category: f.get("category"), type: f.get("type"), memo: f.get("memo").trim(), files: f.getAll("file").map(x => x.trim()), locked: f.get("locked") === "on", project: f.get("project"), check: $$("#tck .ckr").map(r => ({ t: $(".inp", r).value.trim(), d: $("[type=checkbox]", r).checked })).filter(c => c.t) }; };
  const begin = JSON.stringify(read());
  dirty = () => JSON.stringify(read()) !== begin || !!($("#ctext") && $("#ctext").value.trim());
  form.elements.due.onchange = e => { if (e.target.value) { const w = weekOf(e.target.value), s = form.elements.week; if (![...s.options].some(o => o.value === w)) s.insertAdjacentHTML("beforeend", options([w], w, null, weekFull)); s.value = w; } };
  form.addEventListener("input", e => { if (e.target.name === "file" && e.target.value) { const n = e.target.parentNode.nextElementSibling; if (n && n.querySelector("[name=file]")) n.hidden = false; } });
  const addCk = () => { const v = $("#ckn").value.trim(); if (!v) return; if ($$("#tck .ckr").length >= 50) return toast("체크리스트는 50개까지 넣을 수 있습니다.", true); $("#tck").insertAdjacentHTML("beforeend", ckRow({ t: v, d: false })); $("#ckn").value = ""; $("#ckn").focus(); };
  $("#cka").onclick = addCk; $("#ckn").onkeydown = e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); addCk(); } };
  $("#tck").onclick = e => { const b = e.target.closest("[data-ckx]"); if (b) b.parentNode.remove(); };
  const warn = () => { const n = read(), a = n.due ? awayOn(n.due).filter(l => n.assignees.includes(l.name)) : []; $("#tlv").innerHTML = a.length && open(n) ? `<div class="msg warn" role="status">마감일 ${md(n.due)}(${dow(n.due)})에 ${a.map(l => `${esc(l.name)}님은 ${esc(l.kind)}`).join(", ")}입니다. 그대로 저장할 수 있습니다.</div>` : ""; };
  form.addEventListener("change", warn); warn();
  const err = h => { $("#terr").innerHTML = h; $("#dlg").scrollTop = 0; };
  const save = async () => {
    if ($("#tsave").disabled) return;
    if ($("#ckn").value.trim()) addCk();
    const n = read(), b = $("#tsave");
    if (!n.title) { err(`<div class="msg" role="alert">업무명을 입력해 주세요.</div>`); form.elements.title.focus(); return; }
    if (n.files.some(f => f && !/^https?:\/\//i.test(f))) return err(`<div class="msg" role="alert">첨부 링크는 https:// 로 시작하는 주소만 넣을 수 있습니다.</div>`);
    const draft = $("#ctext") && $("#ctext").value.trim();
    dirty = null;
    sendTask(n, isNew ? null : S.tasks.find(x => x.id === n.id), isNew);
    if (draft) { const c = n.id; addComment(c, draft); }
    closeDlg();
  };
  if (note) conflictOr(note);
  function conflictOr(r) {
    if (r.code === "conflict" && r.task) {
      const cur = r.task, n = read(), L = { title: "업무명", status: "상태", due: "마감일", week: "주차", assignees: "담당자", company: "계열사", category: "구분", type: "종류", memo: "메모", files: "첨부", locked: "잠금", project: "프로젝트", check: "체크리스트" };
      const d = Object.keys(L).filter(k => JSON.stringify(cur[k]) !== JSON.stringify(n[k])).map(k => L[k]).join(", ");
      err(`<div class="msg" role="alert"><strong>${esc(r.message)}</strong><br>내가 입력한 내용과 다른 항목: ${esc(d)}<br><button type="button" class="btn ghost sm" id="useTheirs">최신 내용 불러오기</button><button type="button" class="btn red sm" id="useMine">내 내용으로 덮어쓰기</button></div>`);
      $("#useTheirs").onclick = () => { put(cur); render(); editTask(cur); };
      $("#useMine").onclick = () => { t.version = cur.version; save(); };
    } else err(`<div class="msg" role="alert">${esc(r.message)}</div>`);
    dirty = () => true;
  }
  t = { ...t };
  $("#tsave").onclick = save; form.onsubmit = e => { e.preventDefault(); if (!wl) save(); };
  if (isNew) { form.elements.title.focus(); return; }
  $("#tdel").onclick = async () => {
    if (!await ask("이 업무를 삭제할까요?", `'${t.title}'을 휴지통으로 옮깁니다. 30일 안에 복구할 수 있습니다.`, "삭제", true)) return;
    dirty = null; closeDlg(); const old = S.tasks.find(x => x.id === t.id) || t;
    bg(t.id, { apply: () => { S.tasks = S.tasks.filter(x => x.id !== t.id); }, undo: () => put(old), call: () => api("remove", { id: t.id }), ok: () => toast("업무를 휴지통으로 옮겼습니다.") });
  };
  side(t, "c");
}
function sendTask(n, old, isNew) {
  n = { ...n, pins: (old || n).pins || [], check: n.check || [] };
  return bg(n.id, {
    name: n.title, apply: () => put(n), undo: r => { if (r.task) put(r.task); else if (old) put(old); else S.tasks = S.tasks.filter(x => x.id !== n.id); },
    call: async () => { const r = await api("save", { task: n }); return r.code === "conflict" && same(r.task, n) ? { ok: true, task: r.task, rev: Infinity } : r; },
    ok: r => { put(r.task); toast(isNew ? "업무를 등록했습니다." : "업무를 저장했습니다."); }, retry: r => editTask(n, {}, r)
  });
}
function addComment(taskId, text, id = newId("c")) {
  const c = { id, taskId, user: S.user, text, at: new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 19) + "+09:00" }, redraw = () => { const b = $("#side"); if (b && b.dataset.tab === "c" && b.dataset.id === taskId) { const v = $("#ctext").value; side({ id: taskId }, "c"); $("#ctext").value = v; } };
  return bg(id, { name: "댓글", apply: () => { if (!S.comments.some(x => x.id === id)) S.comments.push(c); redraw(); }, undo: r => { S.comments = S.comments.filter(x => x.id !== id); redraw(); if ($("#ctext") && $("#side").dataset.id === taskId && !$("#ctext").value) $("#ctext").value = text; }, call: () => api("addComment", { id, taskId, text }), ok: r => { S.comments = S.comments.map(x => x.id === id ? r.comment : x); } });
}
const same = (a, b) => ["title", "status", "due", "week", "company", "category", "type", "memo", "locked", "project"].every(k => a[k] === b[k]) && JSON.stringify(a.check) === JSON.stringify(b.check) && String(a.assignees) === String(b.assignees) && String(a.files) === String(b.files);
function put(t) { const i = S.tasks.findIndex(x => x.id === t.id); if (i < 0) S.tasks.push(t); else S.tasks[i] = t; }
async function side(t, tab) {
  const box = $("#side"); $$("[data-side]").forEach(b => { b.setAttribute("aria-pressed", b.dataset.side === tab); b.onclick = () => side(t, b.dataset.side); });
  if (tab === "h") {
    box.dataset.tab = "h"; box.innerHTML = `<div class="empty">불러오는 중</div>`; const r = await api("history", { id: t.id });
    if (box.isConnected && box.dataset.tab === "h") box.innerHTML = `<div class="feed">${r.ok ? feed(r.history) || `<div class="empty">변경 기록이 없습니다.</div>` : `<div class="empty">${esc(r.message)}</div>`}</div>`;
    return;
  }
  box.dataset.tab = "c"; box.dataset.id = t.id;
  const l = S.comments.filter(c => c.taskId === t.id);
  box.innerHTML = `<div class="feed">${l.map(c => `<div><p style="color:var(--ink)">${esc(c.text)}</p><small>${esc(c.user)} · ${esc(when(c.at))}${c.user === S.user ? ` · <button data-cdel="${esc(c.id)}" style="text-decoration:underline">삭제</button>` : ""}</small></div>`).join("") || `<div class="empty">아직 댓글이 없습니다.</div>`}</div><textarea class="inp" id="ctext" rows="3" maxlength="3000" placeholder="댓글을 입력하세요" aria-label="댓글"></textarea><button class="btn ghost" id="cadd" style="margin-top:8px;width:100%">댓글 등록</button>`;
  $("#cadd").onclick = () => { const text = $("#ctext").value.trim(); if (!text) return $("#ctext").focus(); $("#ctext").value = ""; addComment(t.id, text); };
  $$("[data-cdel]", box).forEach(b => b.onclick = async () => {
    if (!await ask("댓글을 삭제할까요?", "되돌릴 수 없습니다.", "삭제", true)) return;
    const id = b.dataset.cdel; await settled(id); const old = S.comments.find(c => c.id === id); bg(id, { apply: () => { S.comments = S.comments.filter(c => c.id !== id); }, undo: () => { S.comments.push(old); }, call: () => api("removeComment", { id }) }); side(t, "c");
  });
}
async function setStatus(id, status) {
  const t = S.tasks.find(x => x.id === id); if (!t || t.status === status || S.busy.has(id)) return render();
  if (locked(t)) { render(); return toast("잠긴 업무는 상태를 바꿀 수 없습니다.", true); }
  await settled(id); const cur = S.tasks.find(x => x.id === id) || t, n = { ...cur, status };
  bg(id, { apply: () => put(n), undo: r => put(r.task || cur), call: () => api("save", { task: n }), ok: r => { put(r.task); toast(`'${status}'${status === "완료" || status === "취소" ? "로" : "으로"} 바꿨습니다.`); }, name: t.title, retry: r => toast(r.code === "conflict" ? r.message + " 최신 내용을 확인한 뒤 다시 바꿔 주세요." : r.message, true) });
}

/* ---------- 관리 ---------- */
const actions = {
  refresh: () => load(true, true), newMeet: () => editMeet(), newLeave: () => editLeave(), newTask: () => editTask(), closeDlg,
  retry: () => enter(),
  async demo() { try { S.demo = await window.HubDemo.start(); S.user = "팀원 A"; S.tab = "today"; enter(); } catch (e) { S.demo = null; toast(e.message, true); } },
  leaveDemo: () => location.reload(),
  clearFilters() { S.late = false; S.shown = 150; Object.keys(S.f).forEach(k => { S.f[k] = ""; }); $("[data-f=q]").value = ""; filters(); render(); },
  gcal() { S.gcal = !S.gcal; render(); },
  remake: fillReport,
  async copyRep() { const e = $("#rep"); try { await navigator.clipboard.writeText(e.value); } catch (x) { e.select(); if (!document.execCommand("copy")) return toast("복사하지 못했습니다. 내용을 직접 선택해 복사해 주세요.", true); } toast("보고서를 복사했습니다."); },
  openAdmin() {
    const li = (t, s, a, b) => `<div class="li"><div><strong>${t}</strong><small>${s}</small></div><button class="btn ghost sm" data-act="${a}">${b}</button></div>`;
    show(dh("관리") + `<div class="db">${S.demo ? "" : li("내 비밀번호", esc(S.user), "changePw", "바꾸기")}${li("아침 알림 메일", S.me.on ? `${esc(S.me.email)}로 받는 중` : "평일 아침 내 지연·오늘 마감 업무를 메일로 받습니다.", "alarm", "설정")}${li("업무 세트", `자주 함께 만드는 업무 묶음 ${S.docs.sets.length}개`, "sets", "열기")}${li("반복 업무", `매주 자동 등록 ${S.rules.filter(r => r.active).length}건`, "rules", "열기")}${li("미완료 이월", "끝나지 않은 업무를 다른 주차로 넘깁니다.", "rollover", "열기")}${li("주차 잠금", "마감한 주차를 고치지 못하게 합니다.", "locks", "열기")}${li("노션 CSV 가져오기", "같은 파일을 다시 올려도 중복 등록되지 않습니다.", "csv", "파일 선택")}${li("CSV 내보내기", `업무 ${S.tasks.length}건`, "exportCsv", "내려받기")}${li("휴지통", "삭제한 항목을 30일 동안 복구할 수 있습니다.", "trash", "열기")}${S.demo ? "" : li("로그아웃", "이 기기에서 비밀번호를 다시 입력합니다.", "logout", "로그아웃")}<div class="msg info" style="margin:14px 0 0">담당자, 구분, 계열사, 종류 목록은 구글 시트의 '설정' 탭에서 바꿉니다. 임시공휴일과 회사 휴무일은 '공휴일' 탭에 날짜와 이름을 적으면 반영됩니다.</div></div>`);
  },
  late() { S.late = !S.late; S.shown = 150; filters(); render(); },
  more() { S.shown += 300; render(); },
  newEvent: () => editDoc("events"),
  search: () => openSearch(), sets: () => setsDlg(),
  changePw() {
    show(dh("내 비밀번호 바꾸기") + `<form class="db" id="cp"><div id="cperr"></div><label class="f"><span>지금 비밀번호</span><input class="inp" type="password" id="np0" autocomplete="off" required></label>${pwFields}</form><div class="df"><div><button class="btn ghost" data-act="openAdmin">취소</button><button class="btn main" form="cp" id="cpgo">바꾸기</button></div></div>`);
    $("#cp").onsubmit = async e => { e.preventDefault(); const er = m => { $("#cperr").innerHTML = `<div class="msg" role="alert">${esc(m)}</div>`; }; if ($("#np1").value !== $("#np2").value) return er("두 새 비밀번호가 다릅니다."); $("#cpgo").disabled = true; const r = await api("setMyPassword", { current: $("#np0").value, next: $("#np1").value }); if (!$("#cp")) return; $("#cpgo").disabled = false; if (!r.ok) return er(r.message); S.token = r.token; store.set("token", r.token); closeDlg(); toast("비밀번호를 바꿨습니다. 다른 기기에서는 다시 로그인해야 합니다."); };
  },
  alarm() {
    show(dh("아침 알림 메일") + `<form class="db" id="al"><div id="alerr"></div><p style="margin-bottom:12px">평일 오전 8~9시에 내 지연 업무, 오늘 마감 업무, 오늘 회의를 보냅니다. 보낼 내용이 없거나 휴가인 날에는 보내지 않습니다.</p><label class="f"><span>받을 메일 주소</span><input class="inp" type="email" id="alm" value="${esc(S.me.email || "")}" placeholder="name@company.com"></label><label class="ck"><input type="checkbox" id="alo"${S.me.on ? " checked" : ""}><span>메일 받기</span></label></form><div class="df"><div><button class="btn ghost" data-act="openAdmin">취소</button><button class="btn main" form="al" id="algo">저장</button></div></div>`);
    $("#al").onsubmit = async e => { e.preventDefault(); $("#algo").disabled = true; const r = await api("saveAlarm", { email: $("#alm").value.trim(), on: $("#alo").checked }); if (!$("#al")) return; $("#algo").disabled = false; if (!r.ok) { $("#alerr").innerHTML = `<div class="msg" role="alert">${esc(r.message)}</div>`; return; } S.me = r.me; closeDlg(); toast(r.me.on ? "알림 메일을 켰습니다." : "알림 메일을 껐습니다."); };
  },
  async trash() {
    show(dh("휴지통") + `<div class="db" id="trs"><div class="empty">불러오는 중</div></div>`); const r = await api("trash"), box = $("#trs"); if (!box) return;
    if (!r.ok) { box.innerHTML = `<div class="msg">${esc(r.message)}</div>`; return; }
    box.innerHTML = r.trash.map((t, i) => `<div class="li"><div><strong>${esc(t.title)}</strong><small>${esc(t.kind)} · ${esc(t.user)} · ${esc(when(t.at))} 삭제</small></div><button class="btn ghost sm" data-res="${i}">복구</button></div>`).join("") || `<div class="empty">휴지통이 비어 있습니다.</div>`;
    $$("[data-res]", box).forEach(b => b.onclick = async () => { b.disabled = true; const t = r.trash[b.dataset.res], x = await api("restore", { id: t.id, kind: t.kind }); if (!x.ok) { b.disabled = false; return toast(x.message, true); } await reload(); toast(`'${t.title}'을 복구했습니다.`); if ($("#trs")) actions.trash(); });
  },
  logout() { S.token = ""; store.set("token", ""); location.reload(); },
  locks() {
    const n = weekOf(today()), ws = uniq([n, ...opts.week(), ...Object.keys(S.locks)]).sort().reverse();
    show(dh("주차 잠금") + `<div class="db"><p style="margin-bottom:8px">잠근 주차의 업무는 수정, 삭제, 이월할 수 없습니다.</p>${ws.map(w => `<div class="li"><div><strong>${weekFull(w)}</strong><small>업무 ${S.tasks.filter(t => t.week === w).length}건${S.locks[w] ? " · 잠금 중" : ""}</small></div><button class="btn ghost sm" data-lock="${w}">${S.locks[w] ? "잠금 해제" : "잠그기"}</button></div>`).join("")}</div>`);
  },
  rollover() {
    const n = weekOf(today()), l = S.tasks.filter(t => open(t) && t.week && t.week < n || (open(t) && t.week === n)).sort((a, b) => a.week.localeCompare(b.week) || byDue(a, b));
    show(dh("미완료 이월") + `<div class="db"><label class="f"><span>넘길 주차</span><select class="inp" id="rw">${options([n, shiftWeek(n, 1), shiftWeek(n, 2)], n, null, weekFull)}</select></label><label class="ck"><input type="checkbox" id="rd" checked><span>마감일도 옮기기<small>같은 요일로 바뀝니다. 예: 지난주 수요일은 넘긴 주의 수요일</small></span></label><div id="rl"></div></div><div class="df"><div><button class="btn ghost" data-act="closeDlg">취소</button><button class="btn main" id="rgo">이월하기</button></div></div>`);
    const list = () => { const w = $("#rw").value, x = l.filter(t => t.week < w); $("#rl").innerHTML = x.map(t => `<label class="ck"><input type="checkbox" value="${esc(t.id)}"${locked(t) ? " disabled" : " checked"}><span>${esc(t.title)}<small>${weekLabel(t.week)} · ${esc(t.assignees.join(", ") || "담당자 없음")} · ${t.status}${locked(t) ? " · 잠겨 있어 넘길 수 없음" : ""}</small></span></label>`).join("") || `<div class="empty">넘길 미완료 업무가 없습니다.</div>`; $("#rgo").disabled = !$("#rl input:checked"); };
    $("#rw").onchange = list; $("#rl").onchange = () => { $("#rgo").disabled = !$("#rl input:checked"); }; list();
    $("#rgo").onclick = async e => {
      e.target.disabled = true; const r = await api("rollover", { week: $("#rw").value, moveDue: $("#rd").checked, ids: $$("#rl input:checked").map(i => i.value) });
      if (!r.ok) { e.target.disabled = false; return toast(r.message, true); }
      closeDlg(); toast(`${r.moved}건을 넘겼습니다.${r.skipped ? ` ${r.skipped}건은 잠겼거나 이미 끝나 제외했습니다.` : ""}`); reload();
    };
  },
  rules() {
    show(dh("반복 업무") + `<div class="db"><p style="margin-bottom:8px">매주 팀원이 처음 접속할 때 이번 주 업무가 한 번 등록됩니다.</p>${S.rules.map(r => `<div class="li"><div><strong>${esc(r.title)}</strong><small>매주 ${DAYS[r.day - 1]}요일 · ${esc(r.assignees.join(", ") || "담당자 없음")}${r.active ? "" : " · 멈춤"}</small></div><button class="btn ghost sm" data-rule="${esc(r.id)}">수정</button></div>`).join("") || `<div class="empty">등록된 반복 업무가 없습니다.</div>`}</div><div class="df"><div><button class="btn main" data-rule="">반복 업무 추가</button></div></div>`);
  },
  csv: () => $("#csvFile").click(),
  exportCsv() {
    const q = v => `"${String(v ?? "").replace(/^([=+\-@\t])/, "'$1").replace(/"/g, '""')}"`;
    const rows = [["업무명", "담당자", "마감일", "상태", "구분", "계열사", "종류", "주차", "주차잠금", "메모", "Files1", "Files2", "Files3", "Files4"], ...S.tasks.map(t => [t.title, t.assignees.join(", "), t.due, t.status, t.category, t.company, t.type, t.week, t.locked ? "TRUE" : "FALSE", t.memo, ...t.files])];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF" + rows.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv" })); a.download = `team-pr-업무-${today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
};
function editRule(id) {
  const r = S.rules.find(x => x.id === id) || { id: newId("r"), title: "", assignees: [], day: 1, category: "", company: "", type: "", memo: "", active: true };
  show(dh(id ? "반복 업무 수정" : "반복 업무 추가") + `<form class="db" id="rf"><label class="f"><span>업무명</span><input class="inp" name="title" maxlength="300" value="${esc(r.title)}" required></label><label class="f"><span>마감 요일</span><select class="inp" name="day">${DAYS.map((d, i) => `<option value="${i + 1}"${r.day === i + 1 ? " selected" : ""}>매주 ${d}요일</option>`).join("")}</select></label><div class="lb">담당자</div>${ppl(r.assignees)}${sel3(r)}<label class="f"><span>메모</span><textarea class="inp" name="memo" rows="3">${esc(r.memo)}</textarea></label><label class="ck"><input type="checkbox" name="active"${r.active ? " checked" : ""}><span>매주 자동 등록 사용</span></label></form><div class="df">${id ? `<button class="btn txt" id="rdel">삭제</button>` : ""}<div><button class="btn ghost" data-act="rules">취소</button><button class="btn main" id="rsave">저장</button></div></div>`);
  const go = async () => {
    const f = new FormData($("#rf")); if (!f.get("title").trim()) return toast("업무명을 입력해 주세요.", true);
    $("#rsave").disabled = true;
    const x = await api("saveRule", { rule: { id: r.id, title: f.get("title"), day: +f.get("day"), assignees: f.getAll("who"), company: f.get("company"), category: f.get("category"), type: f.get("type"), memo: f.get("memo"), active: f.get("active") === "on" } });
    if (!x.ok) { $("#rsave").disabled = false; return toast(x.message, true); }
    await reload(); actions.rules(); toast(x.startsNextWeek ? "저장했습니다. 이번 주 요일이 지나 다음 주부터 등록됩니다." : "반복 업무를 저장했습니다.");
  };
  $("#rsave").onclick = go; $("#rf").onsubmit = e => { e.preventDefault(); go(); };
  if (id) $("#rdel").onclick = async () => { if (!await ask("반복 업무를 삭제할까요?", "이미 등록된 업무는 그대로 남습니다.", "삭제", true)) return; const x = await api("removeRule", { id }); if (!x.ok) return toast(x.message, true); await reload(); actions.rules(); };
}

/* ---------- 휴가 창 ---------- */
function editLeave(l, note = null) {
  if (l && !note && S.pend.has(l.id)) { settled(l.id).then(() => { const x = S.leaves.find(y => y.id === l.id); if (x) editLeave(x); }); return; }
  if (!S.leaveOk) return toast("구글 시트 연동 코드를 새 버전으로 바꾸면 휴가를 등록할 수 있습니다.", true);
  const isNew = !l || (note && !l.version), first = () => { let d = today(); while (offDay(d)) d = addDays(d, 1); return d; };
  l ||= { id: newId("l"), name: S.user, kind: "연차", start: first(), end: first(), reason: "", version: 0 };
  show(dh(isNew ? "휴가 등록" : "휴가 수정") + `<form class="db" id="lf"><div id="lerr"></div><label class="f"><span>이름</span><select class="inp" name="name">${options(uniq([...S.config.members, S.user, l.name]), l.name)}</select></label><div class="lb">종류</div><div class="ppl">${KINDS.map(k => `<label><input type="radio" name="kind" value="${k}"${k === l.kind ? " checked" : ""}><span>${k}</span></label>`).join("")}</div>
  <div class="g2"><label class="f"><span id="lsl">시작일</span><input class="inp" type="date" name="start" value="${esc(l.start)}" required></label><label class="f" id="lew"><span>종료일</span><input class="inp" type="date" name="end" value="${esc(l.end)}" required></label></div>
  <label class="f" id="lrw"><span>사유 (선택, 팀원 모두에게 보입니다)</span><input class="inp" name="reason" maxlength="100" placeholder="예: 예비군, 교육" value="${esc(l.reason)}"></label><div id="linfo"></div></form><div class="df">${isNew ? "" : `<button class="btn txt" id="ldel">휴가 취소</button>`}<div><button class="btn ghost" data-act="closeDlg">닫기</button><button class="btn main" id="lsave">${isNew ? "등록" : "저장"}</button></div></div>`);
  const form = $("#lf"), E = form.elements;
  const read = () => { const f = new FormData(form), kind = f.get("kind"); return { id: l.id, version: l.version, name: f.get("name"), kind, start: f.get("start"), end: isHalf(kind) ? f.get("start") : f.get("end"), reason: kind === "기타사유" ? f.get("reason").trim() : "" }; };
  const info = () => {
    const n = read(), h = isHalf(n.kind); $("#lew").hidden = h; $("#lsl").textContent = h ? "날짜" : "시작일"; $("#lrw").hidden = n.kind !== "기타사유";
    const ok = n.start && n.end && n.end >= n.start, w = ok ? workDays(n.start, n.end) : [], due = S.tasks.filter(t => open(t) && t.assignees.includes(n.name) && w.includes(t.due)).sort(byDue);
    const hs = ok ? Array.from({ length: Math.min(400, (utc(n.end) - utc(n.start)) / 864e5 + 1) }, (_, i) => addDays(n.start, i)).filter(d => holiday(d)).map(d => `${md(d)} ${holiday(d)}`) : [];
    $("#linfo").innerHTML = !ok ? "" : !w.length ? `<div class="msg">선택한 기간이 모두 주말이나 공휴일입니다.</div>` : `<div class="msg info">휴가 ${days(n)}일${n.start === n.end ? "" : " (주말·공휴일 제외)"}${hs.length ? `<br>공휴일: ${esc(hs.join(", "))}` : ""}</div>${due.length ? `<div class="msg warn">이 기간에 마감인 업무가 ${due.length}건 있습니다.<br>${due.slice(0, 5).map(t => `${md(t.due)} ${esc(t.title)}`).join("<br>")}${due.length > 5 ? `<br>외 ${due.length - 5}건` : ""}</div>` : ""}`;
    return ok && w.length;
  };
  E.start.addEventListener("change", () => { if (E.start.value && (!E.end.value || E.end.value < E.start.value)) E.end.value = E.start.value; });
  form.addEventListener("change", info); info();
  const begin = JSON.stringify(read()); dirty = () => JSON.stringify(read()) !== begin;
  const err = m => { $("#lerr").innerHTML = `<div class="msg" role="alert">${esc(m)}</div>`; $("#dlg").scrollTop = 0; };
  const save = async () => {
    const b = $("#lsave"), n = read(); if (b.disabled) return;
    if (!n.start || !n.end) return err("날짜를 입력해 주세요."); if (n.end < n.start) return err("종료일이 시작일보다 빠릅니다."); if (!info()) return err("선택한 기간에 근무일이 없습니다.");
    const old = S.leaves.find(x => x.id === n.id), setL = x => { S.leaves = [...S.leaves.filter(y => y.id !== n.id), ...(x ? [x] : [])]; };
    dirty = null; closeDlg();
    bg(n.id, { name: `${n.name} ${n.kind}`, apply: () => setL(n), undo: () => setL(old), call: () => api("saveLeave", { leave: n }), ok: r => { setL(r.leave); toast(isNew ? "휴가를 등록했습니다." : "휴가를 저장했습니다."); }, retry: r => editLeave(n, r) });
  };
  $("#lsave").onclick = save; form.onsubmit = e => { e.preventDefault(); save(); };
  if (note) { err(note.message); dirty = () => true; }
  if (!isNew) $("#ldel").onclick = async () => {
    if (!await ask("이 휴가를 취소할까요?", `${l.name}님의 ${l.kind} ${span(l)} 일정을 지웁니다.`, "휴가 취소", true)) return;
    const r = await api("removeLeave", { id: l.id }); if (!r.ok) return err(r.message);
    S.leaves = S.leaves.filter(x => x.id !== l.id); dirty = null; closeDlg(); render(); toast("휴가를 취소했습니다."); reload();
  };
}

/* ---------- 회의록 ---------- */
const HEAD = { date: /^\s*(?:[*•·\-]\s*)?(?:Date|일시|날짜)\s*[::]\s*(.*)$/i, place: /^\s*(?:[*•·\-]\s*)?(?:Venue|장소|Location)\s*[::]\s*(.*)$/i, who: /^\s*(?:[*•·\-]\s*)?(?:Attendance|Attendees|참석자?)\s*[::]\s*(.*)$/i };
const isSec = l => /^\s*\[[^\]]{1,30}\]\s*$/.test(l);
function secOf(body, re) { const l = body.split("\n"), i = l.findIndex(x => isSec(x) && re.test(x)); if (i < 0) return ""; let j = i + 1; while (j < l.length && !isSec(l[j])) j++; return l.slice(i + 1, j).join("\n").replace(/^\s*\n/, "").trimEnd(); }
const nextStep = b => secOf(b, /next\s*step|향후|후속|액션|action/i);
const topPart = b => { const l = b.split("\n"), i = l.findIndex(isSec); return (i < 0 ? l : l.slice(0, i)).slice(0, 15); };
function companyOf(t) {
  const c = [...S.config.companies.map(x => [x, x]), ...(S.config.companyAlias || []).flatMap(a => a.names.map(n => [n, a.company]))].sort((a, b) => b[0].length - a[0].length), s = t.toLowerCase();
  const f = c.find(([n]) => n.length > 1 && s.includes(n.toLowerCase())); return f ? f[1] : "";
}
/* 본문 위쪽의 Date / Venue / Attendance 줄을 읽음 */
function readHead(body) {
  const l = topPart(body), o = {}, get = k => { for (const x of l) { const m = x.match(HEAD[k]); if (m && m[1].trim()) return m[1].trim(); } return ""; };
  const first = (l.find(x => x.trim()) || "").trim(); if (first && !Object.values(HEAD).some(r => r.test(first)) && !/^[*•·\-]/.test(first) && first.length < 120) o.title = first;
  const d = get("date"); if (d) { const x = parseDate(d); if (x) o.date = x; const t = [...d.matchAll(/(오전|오후)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시(?:\s*(\d{1,2})분)?)/g)].map(m => { let h = +m[2]; if (m[1] === "오후" && h < 12) h += 12; if (m[1] === "오전" && h === 12) h = 0; return h < 24 ? `${String(h).padStart(2, "0")}:${(m[3] || m[4] || "0").padStart(2, "0")}` : ""; }).filter(Boolean); if (t[0]) o.start = t[0]; if (t[1]) o.end = t[1]; }
  const p = get("place"); if (p) o.place = p;
  const w = get("who"); if (w) { const ps = w.split(/[,、]/).map(x => x.trim()).filter(Boolean), names = [...S.config.members.map(n => [n, n]), ...Object.entries(S.config.alias)]; o.members = []; const g = []; ps.forEach(x => { const m = names.find(([n]) => x.startsWith(n)); m ? o.members.push(m[1]) : g.push(x); }); o.members = uniq(o.members); o.guests = g.join(", "); }
  const c = companyOf(o.title || ""); if (c) o.company = c;
  return o;
}
const dateLine = m => m.date ? `${m.date.replace(/-/g, ".")}(${dow(m.date)})${m.start ? ` ${m.start}${m.end ? `~${m.end}` : ""}` : ""}` : "";
const whoLine = m => [m.guests, m.members.join(", ")].filter(Boolean).join(", ");
const TEMPLATE = "* Date: \n* Venue: \n* Attendance: \n\n[Agenda]\n1. \n\n[Details]\n1. \n\n[Next Step]\n* PR팀:\n  - \n\n[Remark]\n";
const prevMeet = m => m.company && m.date ? S.meetings.filter(x => x.id !== m.id && x.company === m.company && (x.date + x.start) < (m.date + (m.start || "99"))).sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start))[0] : null;
function prevHtml(m) { const p = prevMeet(m); if (!p) return `<div class="empty">${m.company ? "같은 계열사의 이전 회의록이 없습니다." : "계열사를 고르면 지난 회의의 Next Step이 나옵니다."}</div>`; const n = nextStep(p.body); return `<p class="ph"><strong>${esc(p.title)}</strong><small>${md(p.date)}(${dow(p.date)})</small></p><div class="pre">${esc(n || "이 회의록에는 [Next Step] 내용이 없습니다.")}</div>`; }
function fullText(m) { const has = topPart(m.body).some(l => HEAD.date.test(l) || HEAD.place.test(l)); const t = topPart(m.body).some(l => l.trim() === m.title) ? "" : m.title + "\n"; return has ? t + m.body : `${m.title}\n* Date: ${dateLine(m)}\n* Venue: ${m.place}\n* Attendance: ${whoLine(m)}\n\n${m.body}`; }
function shortText(m) { const a = secOf(m.body, /agenda|안건/i), n = nextStep(m.body); return `${m.title}\n${dateLine(m)}${m.place ? " · " + m.place : ""}${a ? `\n\n[Agenda]\n${a}` : ""}${n ? `\n\n[Next Step]\n${n}` : ""}`; }
async function copy(t, ok) { try { await navigator.clipboard.writeText(t); toast(ok); } catch (e) { const a = document.createElement("textarea"); a.value = t; ($("#dlg").open ? $("#dlg") : document.body).append(a); a.select(); const r = document.execCommand("copy"); a.remove(); toast(r ? ok : "복사하지 못했습니다. 내용을 직접 선택해 복사해 주세요.", !r); } }
const bodyHtml = b => b.split("\n").map(l => isSec(l) ? `<b class="sx">${esc(l.trim())}</b>` : /^\s*\d+[.)]\s/.test(l) ? `<b>${esc(l)}</b>` : esc(l) || "&nbsp;").map(x => `<div>${x}</div>`).join("");

function viewMeet(m, tab = "p") {
  const info = [["계열사", m.company], ["일시", dateLine(m)], ["장소", m.place], ["참석자", m.members.join(", ")], ["기타참석자", m.guests], ["프로젝트", projName(m.project)]].filter(x => x[1]);
  show(`${dh("회의록")}<div class="edit"><div class="db"><div class="mh"><h3>${esc(m.title)}</h3>${mst(m)}</div><dl class="inf">${info.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}${m.files.filter(Boolean).map((f, i) => `<dt>첨부 ${i + 1}</dt><dd><a href="${esc(f)}" target="_blank" rel="noopener noreferrer">${esc(f)}</a></dd>`).join("")}</dl><div class="pre body">${m.body ? bodyHtml(m.body) : "본문이 없습니다."}</div></div>
  <aside class="side"><div class="seg" style="margin-bottom:8px"><button data-ms="p" aria-pressed="${tab === "p"}">지난 회의</button><button data-ms="h" aria-pressed="${tab === "h"}">변경 이력</button></div><div id="side"></div></aside></div>
  <div class="df"><button class="btn txt" id="mdel">삭제</button><div><button class="btn ghost" id="mc1">전체 복사</button><button class="btn ghost" id="mc2">요약 복사</button><button class="btn ghost" id="mtask">업무로 등록</button><button class="btn main" id="medit">수정</button></div></div>`, true);
  $("#dlg").dataset.mid = m.id;
  const sd = async k => { $$("[data-ms]").forEach(b => b.setAttribute("aria-pressed", b.dataset.ms === k)); const b = $("#side"); b.dataset.k = k; if (k === "p") { b.innerHTML = prevHtml(m); return; } b.innerHTML = `<div class="empty">불러오는 중</div>`; const r = await api("history", { id: m.id }); if (b.isConnected && b.dataset.k === "h") b.innerHTML = `<div class="feed">${r.ok ? feed(r.history) || `<div class="empty">변경 기록이 없습니다.</div>` : esc(r.message)}</div>`; };
  $$("[data-ms]").forEach(b => b.onclick = () => sd(b.dataset.ms)); sd(tab);
  $("#mc1").onclick = () => copy(fullText(m), "회의록 전체를 복사했습니다."); $("#mc2").onclick = () => copy(shortText(m), "안건과 Next Step을 복사했습니다.");
  $("#medit").onclick = () => editMeet(m); $("#mtask").onclick = () => meetTasks(m);
  $("#mdel").onclick = async () => { if (!await ask("이 회의록을 삭제할까요?", `'${m.title}'을 휴지통으로 옮깁니다. 30일 안에 복구할 수 있습니다.`, "삭제", true)) return; closeDlg(); await settled(m.id); const c = S.meetings.find(x => x.id === m.id) || m; bg(m.id, { apply: () => { S.meetings = S.meetings.filter(x => x.id !== m.id); }, undo: () => { S.meetings = [...S.meetings.filter(x => x.id !== m.id), c]; }, call: () => api("removeMeeting", { id: c.id, version: c.version }), ok: () => toast("회의록을 휴지통으로 옮겼습니다.") }); };
}
async function setMeetStatus(id, status) {
  const m = S.meetings.find(x => x.id === id), viewing = $("#dlg").open && !!$("#medit"); if (!m || m.status === status || S.busy.has(id)) return;
  const put = x => { S.meetings = S.meetings.map(y => y.id === id ? x : y); }, show = () => { const k = $("#dlg [data-ms][aria-pressed=true]"); if (viewing && $("#dlg").open && $("#medit")) viewMeet(S.meetings.find(x => x.id === id), k ? k.dataset.ms : "p"); };
  await settled(id); const cur = S.meetings.find(x => x.id === id) || m, n = { ...cur, status };
  bg(id, { apply: () => { put(n); show(); }, undo: r => { put(r.meeting || cur); show(); }, call: () => api("saveMeeting", { meeting: n }), ok: r => { put(r.meeting); show(); toast(`회의록 상태를 '${status}'${status === "완료" ? "로" : "으로"} 바꿨습니다.`); }, name: m.title, retry: r => toast(r.code === "conflict" ? r.message + " 최신 내용을 확인한 뒤 다시 바꿔 주세요." : r.message, true) });
}
function editMeet(m, note = null) {
  if (m && !note && S.pend.has(m.id)) { settled(m.id).then(() => { const x = S.meetings.find(y => y.id === m.id); if (x) editMeet(x); }); return; }
  if (!S.meetOk) return toast("구글 시트 연동 코드를 새 버전으로 바꾸면 회의록을 쓸 수 있습니다.", true);
  const isNew = !m || (note && !m.version);
  m = m ? { ...m } : { id: newId("m"), title: "", company: "", date: today(), start: "", end: "", place: "", members: S.config.members.includes(S.user) ? [S.user] : [], guests: "", status: "진행 중", body: TEMPLATE, files: ["", "", ""], version: 0 };
  show(`${dh(isNew ? "회의록 쓰기" : "회의록 수정")}<div class="edit"><form class="db" id="mf"><div id="merr"></div>
  <label class="f"><span>회의명</span><input class="inp" name="title" maxlength="300" placeholder="예: 계열사 정기미팅" value="${esc(m.title)}" required></label>
  <div class="g4"><label class="f"><span>날짜</span><input class="inp" type="date" name="date" value="${esc(m.date)}" required></label><label class="f"><span>시작</span><input class="inp" type="time" name="start" value="${esc(m.start)}"></label><label class="f"><span>종료</span><input class="inp" type="time" name="end" value="${esc(m.end)}"></label><label class="f"><span>상태</span><select class="inp" name="status">${options(["시작 전", "진행 중", "완료"], m.status)}</select></label></div>
  <div class="g2"><label class="f"><span>계열사</span><select class="inp" name="company">${options(uniq([...opts.company(), m.company]), m.company, "선택 안 함")}</select></label><label class="f"><span>장소</span><input class="inp" name="place" maxlength="200" value="${esc(m.place)}"></label></div>
  <label class="f"><span>프로젝트</span><select class="inp" name="project">${projOpts(m.project)}</select></label>
  <div class="lb">참석자</div>${ppl(m.members)}<label class="f"><span>기타참석자</span><input class="inp" name="guests" maxlength="1000" placeholder="예: 홍길동 부장, 김영희 과장" value="${esc(m.guests)}"></label>
  <div class="f"><div class="lbr"><label class="lb" for="mbody">본문</label><button type="button" class="btn ghost sm" id="mread">본문에서 위 항목 채우기</button></div><textarea class="inp mb" id="mbody" name="body" spellcheck="false">${esc(m.body)}</textarea></div>
  <div class="lb">첨부 링크</div>${m.files.map((f, i) => `<input class="inp" style="width:100%;margin-bottom:7px" type="url" name="file" placeholder="https://" aria-label="첨부 링크 ${i + 1}" value="${esc(f)}">`).join("")}</form>
  <aside class="side"><div class="lb">지난 회의 Next Step</div><div id="mprev"></div></aside></div><div class="df"><div><button class="btn ghost" data-act="closeDlg">취소</button><button class="btn main" id="msave">저장</button></div></div>`, true);
  const form = $("#mf"), E = form.elements, body = $("#mbody"), touched = new Set();
  const read = () => { const f = new FormData(form), v = k => String(f.get(k) || "").trim(); return { id: m.id, version: m.version, title: v("title"), company: v("company"), project: v("project"), date: v("date"), start: v("start"), end: v("end"), place: v("place"), members: f.getAll("who"), guests: v("guests"), status: v("status"), body: String(f.get("body")).replace(/\r\n/g, "\n").trimEnd(), files: f.getAll("file").map(x => x.trim()) }; };
  const prev = () => { $("#mprev").innerHTML = prevHtml(read()); };
  const auto = { date: isNew ? "" : dateLine(m), place: m.place, who: whoLine(m) };
  /* 위 칸을 바꾸면 본문 머리글도 맞춤. 직접 고쳐 쓴 줄은 건드리지 않음 */
  const pushHead = () => { const n = read(), now = { date: dateLine(n), place: n.place, who: whoLine(n) }, l = body.value.split("\n"), end = Math.max(0, l.findIndex(isSec)) || Math.min(15, l.length); let ch = false; Object.keys(now).forEach(k => { for (let i = 0; i < end; i++) { const x = l[i].match(HEAD[k]); if (x && (x[1].trim() === "" || x[1].trim() === auto[k]) && x[1].trim() !== now[k]) { l[i] = l[i].slice(0, l[i].length - x[1].length).trimEnd() + " " + now[k]; ch = true; } } auto[k] = now[k]; }); if (ch) body.value = l.join("\n"); };
  const fill = all => {
    const h = readHead(body.value), done = [], set = (k, lab, fn) => { if (h[k] === undefined || (!all && touched.has(k) && (k === "members" || E[k].value))) return; fn(h[k]); done.push(lab); };
    set("title", "회의명", v => { E.title.value = v; }); set("date", "날짜", v => { E.date.value = v; }); set("start", "시간", v => { E.start.value = v; E.end.value = h.end || ""; }); set("place", "장소", v => { E.place.value = v; });
    set("members", "참석자", v => { $$("[name=who]", form).forEach(c => { c.checked = v.includes(c.value); }); E.guests.value = h.guests; }); set("company", "계열사", v => { if (![...E.company.options].some(o => o.value === v)) E.company.add(new Option(v, v)); E.company.value = v; });
    const n = read(); Object.assign(auto, { date: dateLine(n), place: n.place, who: whoLine(n) }); prev();
    toast(done.length ? `본문을 읽어 채웠습니다: ${done.join(", ")}. 맞는지 확인해 주세요.` : "본문 위쪽에서 Date, Venue, Attendance를 찾지 못했습니다.", !done.length);
  };
  if (isNew && !note) pushHead(); prev();
  form.addEventListener("change", e => { const k = e.target.name; if (!k || k === "body" || k === "file" || k === "project") return; touched.add({ who: "members", guests: "members", end: "start" }[k] || k); pushHead(); prev(); });
  body.addEventListener("paste", e => {
    const t = (e.clipboardData || { getData: () => "" }).getData("text/plain").replace(/\r\n/g, "\n"); if (!Object.values(HEAD).some(r => topPart(t).some(l => r.test(l)))) return;
    /* 회의록 전체를 붙여 넣으면 비어 있는 양식을 대신함 */
    const blank = s => s.split("\n").filter(l => !Object.values(HEAD).some(r => r.test(l))).join("\n").replace(/\s/g, "");
    if (isNew && blank(body.value) === blank(TEMPLATE)) { e.preventDefault(); body.select(); if (!document.execCommand("insertText", false, t)) body.value = t; body.scrollTop = 0; }
    setTimeout(() => fill(false));
  });
  $("#mread").onclick = () => fill(true);
  const begin = JSON.stringify(read()); dirty = () => JSON.stringify(read()) !== begin;
  const err = h => { $("#merr").innerHTML = `<div class="msg" role="alert">${h}</div>`; $("#dlg").scrollTop = 0; };
  const save = async () => {
    const b = $("#msave"), n = read(); if (b.disabled) return;
    if (!n.title) { err("회의명을 입력해 주세요."); return E.title.focus(); } if (!n.date) return err("회의 날짜를 입력해 주세요.");
    if (n.files.some(f => f && !/^https?:\/\//i.test(f))) return err("첨부 링크는 https:// 로 시작하는 주소만 넣을 수 있습니다.");
    const old = S.meetings.find(x => x.id === n.id), setM = x => { S.meetings = [...S.meetings.filter(y => y.id !== n.id), ...(x ? [x] : [])]; }, showing = () => $("#dlg").open && $("#medit") && $("#dlg").dataset.mid === n.id;
    dirty = null;
    bg(n.id, { name: n.title, apply: () => setM(n), undo: r => { setM(r.meeting || old); if (showing()) $("#dlg").close(); }, call: () => api("saveMeeting", { meeting: n }), ok: r => { setM(r.meeting); if (showing()) viewMeet(r.meeting); toast("회의록을 저장했습니다."); }, retry: r => editMeet(n, r) });
    viewMeet(n);
  };
  const conflictOr = r => {
    dirty = () => true;
    if (r.code !== "conflict" || !r.meeting) return err(esc(r.message));
    err(`<strong>${esc(r.message)}</strong><br>덮어쓰면 먼저 저장된 내용이 사라집니다. 내 본문을 복사해 둔 뒤 최신 내용을 불러와 합치는 것이 안전합니다.<br><button type="button" class="btn ghost sm" id="mcp">내 본문 복사</button><button type="button" class="btn ghost sm" id="mth">최신 내용 불러오기</button><button type="button" class="btn red sm" id="mmi">내 내용으로 덮어쓰기</button>`);
    $("#mcp").onclick = () => copy(read().body, "내 본문을 복사했습니다."); $("#mth").onclick = () => editMeet(r.meeting); $("#mmi").onclick = () => { m.version = r.meeting.version; save(); };
  };
  $("#msave").onclick = save; form.onsubmit = e => { e.preventDefault(); save(); };
  if (note) conflictOr(note); else if (isNew) E.title.focus();
}
/* [Next Step] 의 할 일을 나눠 업무 후보로 만듦 */
function stepItems(m, split) {
  const out = []; let owner = "";
  nextStep(m.body).split("\n").forEach(raw => {
    let t = raw.trim(); if (!t) return; const b = t.match(/^([*•·○οo▪■\-–]|→)\s+(.*)$/); const star = b && /[*•■]/.test(b[1]); if (b) t = b[2].trim();
    const head = t.replace(/\s*[::]\s*$/, "");
    if ((/[::]$/.test(t) && head.length <= 25) || (!b && head.length <= 15 && !/[.,]/.test(head))) { owner = head; return; }
    let who = owner; const ar = t.match(/^(.{1,20}?)\s*(?:→|->)\s*(.+)$/); if (ar) { who = ar[1].trim(); t = ar[2]; }
    let person = ""; const pm = t.match(/^([^::,]{2,15})[::]\s*(.+)$/); if (pm && (/(님|이사|부장|차장|과장|대리|사원|팀장|실장|상무|전무|대표|주임|부회장|회장)$/.test(pm[1].trim()) || S.config.members.some(n => pm[1].includes(n)))) { person = pm[1].trim(); t = pm[2]; }
    const parts = []; if (split) { let d = 0, c = ""; for (const ch of t) { if ("([".includes(ch)) d++; if (")]".includes(ch)) d = Math.max(0, d - 1); if (ch === "," && !d) { parts.push(c); c = ""; } else c += ch; } parts.push(c); } else parts.push(t);
    parts.map(x => x.trim().replace(/\.$/, "")).filter(x => x.length > 1).forEach(x => {
      const mem = S.config.members.find(n => (person || who).includes(n)) || "", dm = x.match(/(?:^|[^\d/.])(\d{1,2})\/(\d{1,2})(?!\d)/); let due = "";
      if (dm) { const y = +m.date.slice(0, 4), mk = yy => parseDate(`${yy}-${dm[1]}-${dm[2]}`) || ""; due = mk(y); if (due && due < addDays(m.date, -120)) due = mk(y + 1); }
      let h = 5381; for (const c of who + person + x) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0;
      out.push({ id: `mt-${m.id}-${h.toString(36)}`, title: person && !mem ? `${x} (${person})` : x, owner: [who, person].filter(Boolean).join(" · "), mem, due, mine: !!mem || /PR\s*팀|홍보팀/i.test(who) });
    });
  });
  return out;
}
function meetTasks(m) {
  show(`${dh("Next Step을 업무로 등록")}<div class="db"><p style="margin-bottom:6px">PR팀 할 일만 먼저 체크했습니다. 본문에 날짜가 있으면 마감일에 채웠으니 맞는지 확인해 주세요.</p><label class="ck"><input type="checkbox" id="msp" checked><span>쉼표마다 나누기</span></label><div id="mts"></div></div><div class="df"><div><button class="btn ghost" id="mback">돌아가기</button><button class="btn main" id="mgo">등록</button></div></div>`, true);
  const list = () => {
    const it = stepItems(m, $("#msp").checked), have = new Set(S.tasks.map(t => t.id));
    $("#mts").innerHTML = it.map((x, i) => have.has(x.id) ? `<div class="ti"><input type="checkbox" disabled aria-label="등록됨"><div class="tt">${esc(x.title)} <span class="cm">등록됨</span></div></div>` : `<div class="ti" data-i="${i}"><input type="checkbox" class="tc"${x.mine ? " checked" : ""} aria-label="${esc(x.title)} 선택"><input class="inp tt" maxlength="300" value="${esc(x.title)}" aria-label="업무명"><select class="inp tw" aria-label="담당자">${options(opts.who(), x.mem, "담당자 선택")}</select><input class="inp td" type="date" value="${esc(x.due)}" aria-label="마감일">${x.owner ? `<small>${esc(x.owner)}</small>` : ""}</div>`).join("") || `<div class="empty">[Next Step] 아래에서 할 일을 찾지 못했습니다.</div>`;
    const cnt = () => { const n = $$(".tc:checked").length; $("#mgo").disabled = !n; $("#mgo").textContent = n ? `${n}건 등록` : "등록"; }; $("#mts").onchange = cnt; cnt();
    $("#mgo").onclick = async () => {
      const ts = $$(".ti[data-i]").filter(r => $(".tc", r).checked).map(r => { const x = it[+r.dataset.i], due = $(".td", r).value, w = $(".tw", r).value; return { id: x.id, title: $(".tt", r).value.trim(), assignees: w ? [w] : [], due, week: weekOf(due || today()), status: "시작 전", category: S.config.categories[0] || "", company: m.company, type: "", project: m.project || "", memo: `회의록: ${m.title} (${m.date})`, files: [] }; });
      if (ts.some(t => !t.title)) return toast("업무명이 비어 있는 항목이 있습니다.", true);
      $("#mgo").disabled = true; const r = await api("addTasks", { tasks: ts }); if (!r.ok) { $("#mgo").disabled = false; return toast(r.message, true); }
      await reload(); viewMeet(m); toast(`업무 ${r.added}건을 등록했습니다.${r.blocked ? ` ${r.blocked}건은 주차가 잠겨 있어 등록하지 못했습니다.` : ""}`, !!r.blocked);
    };
  };
  $("#msp").onchange = list; list(); $("#mback").onclick = () => viewMeet(m);
}

/* ---------- 프로젝트·IR 문의·일정·자료 공통 입력 창 ---------- */
const FORMS = {
  projects: ["프로젝트", [["title", "프로젝트명", "text"], ["company", "계열사", "company"], ["status", "상태", ["시작 전", "진행 중", "보류", "완료"]], ["start", "시작일", "date"], ["end", "종료일", "date"], ["members", "담당자", "list"], ["memo", "설명", "area"], ["link", "자료 링크", "url"]], () => ({ status: "진행 중", start: today() })],
  calls: ["IR 문의", [["title", "문의 내용", "area"], ["answer", "답변", "area"], ["date", "통화일", "date"], ["time", "시각", "time"], ["company", "계열사", "company"], ["type", "유형", ["개인주주", "기관투자자", "언론", "부재중", "기타"]], ["status", "상태", ["답변 필요", "처리 중", "완료"]], ["minutes", "통화시간(분)", "text"], ["caller", "문의자 (소속이나 성함만. 연락처·주소·보유 주식 수는 적지 마세요)", "text"], ["members", "담당자", "list"]], () => ({ date: today(), status: "답변 필요", type: "개인주주", members: [S.user] })],
  events: ["팀 일정", [["title", "일정", "text"], ["kind", "구분", ["행사", "출장", "외근", "기타"]], ["time", "시각", "time"], ["start", "시작일", "date"], ["end", "종료일", "date"], ["place", "장소", "text"], ["members", "참석자", "list"], ["memo", "메모", "area"]], () => ({ kind: "행사", start: today(), end: today() })],
  links: ["자료 링크", [["title", "자료명", "text"], ["link", "주소", "url"], ["group", "묶음 (예: 양식, 보고, 드라이브)", "text"], ["memo", "설명", "text"]], () => ({})],
  roles: ["R&R", [["title", "이름", "text"], ["part", "파트", "text"], ["memo", "담당 업무", "area"]], () => ({})],
  sets: ["업무 세트", [["title", "세트명", "text"], ["memo", "업무 목록 (한 줄에 하나. 앞 숫자는 기준일에서 며칠 전후인지)", "area"]], () => ({ memo: "-3 | 초안 작성\n-2 | 내부 검토\n0 | 배포\n+1 | 보도 모니터링" })]
};
function editDoc(col, item, preset, note = null) {
  if (item && !note && S.pend.has(item.id)) { settled(item.id).then(() => { const x = S.docs[col].find(y => y.id === item.id); if (x) editDoc(col, x); }); return; }
  const [label, fields, def] = FORMS[col], isNew = !item || (note && !item.version); const base = Object.fromEntries(fields.map(([k, , t]) => [k, t === "list" ? [] : ""]));
  const it = item ? { ...item } : { id: newId("d"), version: 0, ...base, ...def(), ...preset };
  const inp = ([k, l, t]) => { const v = it[k];
    if (t === "list") return `<div class="fw"><div class="lb">${l}</div>${ppl(v)}</div>`;
    if (Array.isArray(t)) return `<label class="f"><span>${l}</span><select class="inp" name="${k}">${options(uniq([...t, v]), v)}</select></label>`;
    if (t === "company") return `<label class="f"><span>${l}</span><select class="inp" name="${k}">${options(uniq([...opts.company(), v]), v, "선택 안 함")}</select></label>`;
    if (t === "area") return `<label class="f fw"><span>${l}</span><textarea class="inp" name="${k}" rows="${col === "roles" || col === "sets" ? 7 : 4}">${esc(v)}</textarea></label>`;
    return `<label class="f${["date", "time"].includes(t) || k === "minutes" || k === "part" ? "" : " fw"}"><span>${l}</span><input class="inp" name="${k}" type="${t}" value="${esc(v)}"${t === "url" ? ' placeholder="https://"' : ""}></label>`; };
  show(dh(label + (isNew ? " 등록" : " 수정")) + `<form class="db dform" id="docf"><div id="derr" class="fw"></div>${fields.map(inp).join("")}</form><div class="df">${isNew ? "" : `<button class="btn txt" id="ddel">삭제</button>`}<div><button class="btn ghost" data-act="closeDlg">취소</button><button class="btn main" form="docf" id="dsave">저장</button></div></div>`);
  const form = $("#docf"), read = () => { const f = new FormData(form), o = { id: it.id, version: it.version }; fields.forEach(([k, , t]) => { o[k] = t === "list" ? f.getAll("who") : String(f.get(k) || "").trim(); }); return o; }, begin = JSON.stringify(read());
  dirty = () => JSON.stringify(read()) !== begin;
  if (form.elements.start && form.elements.end && col === "events") form.elements.start.onchange = e => { const x = form.elements.end; if (!x.value || x.value < e.target.value) x.value = e.target.value; };
  const err = h => { $("#derr").innerHTML = `<div class="msg" role="alert">${h}</div>`; $("#dlg").scrollTop = 0; };
  const save = async () => {
    const n = read(), miss = ({ calls: ["title", "date"], events: ["title", "start"], links: ["title", "link"], sets: ["title", "memo"] }[col] || ["title"]).find(k => !n[k]);
    if (miss) return err(esc(`${fields.find(f => f[0] === miss)[1].split(" (")[0]} 칸을 채워 주세요.`));
    if (n.link && !/^https?:\/\//i.test(n.link)) return err("주소는 https:// 로 시작해야 합니다.");
    if (n.start && n.end && n.end < n.start) return err("종료일이 시작일보다 빠릅니다.");
    const old = S.docs[col].find(x => x.id === n.id), setD = x => { S.docs[col] = [...S.docs[col].filter(y => y.id !== n.id), ...(x ? [x] : [])]; };
    dirty = null;
    bg(n.id, { name: n.title.slice(0, 40), apply: () => setD(n), undo: r => setD(r.item || old), call: () => api("saveDoc", { col, item: n }), ok: r => { setD(r.item); toast(`${label}: 저장했습니다.`); }, retry: r => editDoc(col, n, null, r) });
    if (col === "projects") viewProj(n.id); else if (col === "sets") setsDlg(); else closeDlg();
  };
  if (note) {
    dirty = () => true;
    if (note.code !== "conflict" || !note.item) err(esc(note.message));
    else {
      err(`<strong>${esc(note.message)}</strong><br><button type="button" class="btn ghost sm" id="dth">최신 내용 불러오기</button><button type="button" class="btn red sm" id="dmi">내 내용으로 덮어쓰기</button>`);
      $("#dth").onclick = () => editDoc(col, note.item); $("#dmi").onclick = () => { it.version = note.item.version; save(); };
    }
  }
  form.onsubmit = e => { e.preventDefault(); save(); };
  if (!isNew) $("#ddel").onclick = async () => { if (!await ask("삭제할까요?", "휴지통으로 옮기며 30일 안에 복구할 수 있습니다." + (col === "projects" ? " 연결된 업무는 그대로 남습니다." : ""), "삭제", true)) return; const r = await api("removeDoc", { col, id: it.id, version: it.version }); if (!r.ok) return err(esc(r.message)); S.docs[col] = S.docs[col].filter(x => x.id !== it.id); dirty = null; closeDlg(); filters(); render(); toast("휴지통으로 옮겼습니다."); reload(); };
}
function viewProj(id) {
  const p = proj(id); if (!p) return; const [a, b] = progress(id), l = S.tasks.filter(t => t.project === id).sort((x, y) => open(y) - open(x) || byDue(x, y)), mt = S.meetings.filter(m => m.project === id).sort((x, y) => y.date.localeCompare(x.date));
  show(`${dh("프로젝트")}<div class="db"><div class="mh"><h3>${esc(p.title)}</h3><span class="st" data-s="${esc(p.status)}">${esc(p.status)}</span></div><span class="pbar"><u style="width:${b ? a / b * 100 : 0}%"></u></span><p style="margin:6px 0 14px">${b ? `${Math.round(a / b * 100)}% 완료 (${a}/${b}건)` : "연결된 업무가 없습니다."}</p><dl class="inf">${[["계열사", p.company], ["담당자", p.members.join(", ")], ["기간", p.start || p.end ? `${p.start ? md(p.start) : ""} ~ ${p.end ? md(p.end) : ""}` : ""]].filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}${/^https?:/i.test(p.link) ? `<dt>자료</dt><dd><a href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">${esc(p.link)}</a></dd>` : ""}</dl>${p.memo ? `<div class="pre" style="margin-bottom:16px">${esc(p.memo)}</div>` : ""}</div>${section("업무", l, "업무 표에서 여러 건을 골라 이 프로젝트로 묶을 수 있습니다.")}${mt.length ? `<section class="card sec"><h2>회의록 <span class="n">${mt.length}</span></h2>${mt.map(meetRow).join("")}</section>` : ""}<div class="df"><div><button class="btn ghost" id="pnew">업무 추가</button><button class="btn main" id="pedit">수정</button></div></div>`, true);
  $("#pnew").onclick = () => editTask(null, { project: id, company: p.company }); $("#pedit").onclick = () => editDoc("projects", p);
}

/* ---------- 여러 건 한꺼번에 바꾸기 ---------- */
function bulkBar() {
  const ids = new Set(S.tasks.map(t => t.id)); S.sel.forEach(i => { if (!ids.has(i)) S.sel.delete(i); });
  const b = $("#bulk"), on = S.tab === "table" && S.sel.size > 0; b.hidden = !on; if (!on) { b.innerHTML = ""; return; }
  if (!b.innerHTML) b.innerHTML = `<strong></strong><select class="inp" data-b="status" aria-label="상태 바꾸기">${options(STATUS, "", "상태")}</select><select class="inp" data-b="who" aria-label="담당자 바꾸기">${options(opts.who(), "", "담당자")}</select><select class="inp" data-b="project" aria-label="프로젝트 바꾸기"><option value="">프로젝트</option>${S.docs.projects.map(p => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join("")}<option value="-">프로젝트에서 빼기</option></select><label>마감일 <input class="inp" type="date" data-b="due" aria-label="마감일 바꾸기"></label><button class="btn main" id="bgo">적용</button><button class="btn txt" id="bdel">삭제</button><button class="btn ghost" id="bx">선택 해제</button>`;
  $("strong", b).textContent = `${S.sel.size}건 선택`;
  const run = async set => { $$("button", b).forEach(x => { x.disabled = true; }); const r = await api("bulk", { ids: [...S.sel], set }); $$("button", b).forEach(x => { x.disabled = false; }); if (!r.ok) return toast(r.message, true); S.sel.clear(); await reload(); toast(`${r.changed}건을 ${set.remove ? "휴지통으로 옮겼습니다" : "바꿨습니다"}.${r.locked ? ` ${r.locked}건은 잠겨 있어 제외했습니다.` : ""}`); };
  $("#bx").onclick = () => { S.sel.clear(); render(); };
  $("#bgo").onclick = async () => { const v = k => $(`[data-b=${k}]`, b).value, set = {}, d = []; if (v("status")) { set.status = v("status"); d.push(`상태 '${set.status}'`); } if (v("who")) { set.assignees = [v("who")]; d.push(`담당자 '${v("who")}' 한 명으로`); } if (v("project")) { set.project = v("project") === "-" ? "" : v("project"); d.push(set.project ? `프로젝트 '${projName(set.project)}'` : "프로젝트에서 빼기"); } if (v("due")) { set.due = v("due"); d.push(`마감일 ${md(set.due)}`); } if (!d.length) return toast("바꿀 항목을 먼저 골라 주세요.", true); if (await ask(`${S.sel.size}건을 바꿀까요?`, d.join(", ") + " 적용합니다.", "바꾸기")) run(set); };
  $("#bdel").onclick = async () => { if (await ask(`${S.sel.size}건을 삭제할까요?`, "휴지통으로 옮기며 30일 안에 복구할 수 있습니다.", "삭제", true)) run({ remove: true }); };
}

/* ---------- 한 줄 빠른 등록 ---------- */
function parseQuick(v) {
  let s = ` ${v.trim()} `, due = "", who = [], T = today(), m; const cut = x => { s = s.replace(x, " "); };
  if ((m = s.match(/\s(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:까지)?(?=\s)/))) { due = parseDate(`${m[1]}-${m[2]}-${m[3]}`) || ""; if (due) cut(m[0]); }
  else if ((m = s.match(/\s(\d{1,2})(?:\/|월\s?)(\d{1,2})일?(?:\([월화수목금토일]\))?(?:까지)?(?=\s)/))) { const y = +T.slice(0, 4), mk = yy => parseDate(`${yy}-${m[1]}-${m[2]}`) || ""; due = mk(y); if (due && due < addDays(T, -60)) due = mk(y + 1); if (due) cut(m[0]); }
  else if ((m = s.match(/\s(오늘|내일|모레)(?:까지)?(?=\s)/))) { due = addDays(T, { 오늘: 0, 내일: 1, 모레: 2 }[m[1]]); cut(m[0]); }
  else if ((m = s.match(/\s(이번\s?주|다음\s?주|차주|금주)?\s?([월화수목금토일])요일(?:까지)?(?=\s)/))) { const n = m[1] && /다음|차주/.test(m[1]) ? 7 : 0; due = addDays(monday(weekOf(T)), "월화수목금토일".indexOf(m[2]) + n); if (!m[1] && due < T) due = addDays(due, 7); cut(m[0]); }
  [...S.config.members].sort((a, b) => b.length - a.length).forEach(n => { const r = new RegExp(`\\s${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:님)?,?(?=\\s)`); if (r.test(s)) { who.push(n); s = s.replace(r, " "); } });
  const title = s.replace(/\s+/g, " ").trim();
  return { title, due: due || T, noDue: !due, assignees: who.length ? who : S.config.members.includes(S.user) ? [S.user] : [], company: companyOf(title) };
}
const quickHint = () => { const v = $("#qi").value.trim(), h = $("#qh"); if (!v) { h.textContent = "예: 12/29 홍길동 보도자료 초안 검토"; return; } const q = parseQuick(v); h.textContent = `${q.title || "업무명 없음"} · ${md(q.due)}(${dow(q.due)})${q.noDue ? " 오늘로 등록" : ""} · ${q.assignees.join(", ") || "담당자 없음"}${q.company ? " · " + q.company : ""}`; };
$("#qi").addEventListener("input", quickHint);
$("#qf").onsubmit = async e => {
  e.preventDefault(); const v = $("#qi").value.trim(); if (!v || $("#qb").disabled) return; const q = parseQuick(v); if (!q.title) return toast("업무명을 함께 적어 주세요.", true);
  const t = { id: newId("t"), title: q.title, assignees: q.assignees, due: q.due, week: weekOf(q.due), status: "시작 전", category: "", company: q.company, type: "", memo: "", files: ["", "", "", ""], check: [], project: "", locked: false, version: 0 };
  $("#qi").value = ""; quickHint(); sendTask(t, null, true);
};

/* ---------- 업무 세트 ---------- */
const setItems = s => s.memo.split("\n").map(l => { const m = l.match(/^\s*([+\-−]?\d{1,3})\s*[|:]\s*(.+)$/); return m ? { off: +m[1].replace("−", "-"), title: m[2].trim() } : l.trim() ? { off: 0, title: l.trim() } : null; }).filter(Boolean);
function setsDlg() {
  show(dh("업무 세트") + `<div class="db">${S.docs.sets.map(s => `<div class="li"><div><strong>${esc(s.title)}</strong><small>${esc(setItems(s).map(i => i.title).join(" → "))}</small></div><div class="top-act"><button class="btn ghost sm" data-doc="sets" data-id="${esc(s.id)}">수정</button><button class="btn main sm" data-use="${esc(s.id)}">등록하기</button></div></div>`).join("") || `<div class="empty">자주 함께 만드는 업무를 묶어 두면 날짜에 맞춰 한 번에 등록됩니다.<br>예: 보도자료 배포 = 초안, 검토, 배포, 모니터링</div>`}</div><div class="df"><div><button class="btn main" data-new="sets">세트 만들기</button></div></div>`);
}
function useSet(id) {
  const s = S.docs.sets.find(x => x.id === id), key = newId("s");
  show(dh(s.title) + `<div class="db"><div class="g2"><label class="f"><span>앞에 붙일 이름</span><input class="inp" id="sn" maxlength="100" placeholder="예: 신년사"></label><label class="f"><span>기준일</span><input class="inp" type="date" id="sd" value="${today()}"></label><label class="f"><span>계열사</span><select class="inp" id="sc">${options(opts.company(), "", "선택 안 함")}</select></label><label class="f"><span>프로젝트</span><select class="inp" id="sp">${projOpts("")}</select></label></div><p style="margin-bottom:6px">주말이나 공휴일에 걸리면 그 전 근무일로 옮깁니다.</p><div id="sl"></div></div><div class="df"><div><button class="btn ghost" data-act="sets">돌아가기</button><button class="btn main" id="sgo">${setItems(s).length}건 등록</button></div></div>`, true);
  const list = () => { const d0 = $("#sd").value; if (!d0) return; const old = $$("#sl .tw").map(x => x.value); $("#sl").innerHTML = setItems(s).map((x, i) => { let d = addDays(d0, x.off); while (offDay(d)) d = addDays(d, -1); return `<div class="ti"><input type="checkbox" class="tc" checked aria-label="선택"><input class="inp tt" maxlength="300" value="${esc(($("#sn").value.trim() + " " + x.title).trim())}" aria-label="업무명"><select class="inp tw" aria-label="담당자">${options(opts.who(), old[i] ?? S.user, "담당자 선택")}</select><input class="inp td" type="date" value="${d}" aria-label="마감일"></div>`; }).join(""); };
  $("#sd").onchange = list; $("#sn").oninput = list; list();
  $("#sgo").onclick = async () => { const ts = $$("#sl .ti").map((r, i) => ({ r, i })).filter(({ r }) => $(".tc", r).checked).map(({ r, i }) => { const due = $(".td", r).value || today(), w = $(".tw", r).value; return { id: `${key}-${i}`, title: $(".tt", r).value.trim(), assignees: w ? [w] : [], due, week: weekOf(due), status: "시작 전", category: "", company: $("#sc").value, type: "", project: $("#sp").value, memo: "", files: [] }; }); if (!ts.length || ts.some(t => !t.title)) return toast("등록할 업무와 업무명을 확인해 주세요.", true); $("#sgo").disabled = true; const r = await api("addTasks", { tasks: ts }); if (!r.ok) { $("#sgo").disabled = false; return toast(r.message, true); } await reload(); closeDlg(); toast(`업무 ${r.added}건을 등록했습니다.${r.blocked ? ` ${r.blocked}건은 주차가 잠겨 있어 제외했습니다.` : ""}`, !!r.blocked); };
}

/* ---------- 통합 검색 ---------- */
function openSearch() {
  show(dh("검색") + `<div class="db"><input class="inp" type="search" id="sq" style="width:100%" placeholder="업무, 회의록, 댓글, 프로젝트, IR 문의, 일정, 자료" aria-label="통합 검색"><div id="sr" style="margin-top:12px"><div class="empty">두 글자 이상 입력하세요.</div></div></div>`, true);
  const hit = (q, ...x) => { const s = x.filter(Boolean).join(" ").toLowerCase(); return q.every(w => s.includes(w)); };
  const run = () => {
    const v = $("#sq").value.trim().toLowerCase(), q = v.split(/\s+/); if (v.length < 2) { $("#sr").innerHTML = `<div class="empty">두 글자 이상 입력하세요.</div>`; return; }
    const it = (attr, t, sub) => `<div class="row lr"><button class="t" ${attr}>${esc(t)}<small>${esc(sub)}</small></button></div>`, D = S.docs, new1 = (a, b) => (b.due || b.date || "").localeCompare(a.due || a.date || "");
    const G = [["프로젝트", D.projects.filter(p => hit(q, p.title, p.memo, p.company)).map(p => it(`data-proj="${esc(p.id)}"`, p.title, [p.company, p.status].filter(Boolean).join(" · ")))],
      ["업무", S.tasks.filter(t => hit(q, t.title, t.memo, t.company, t.assignees.join(" "), t.check.map(c => c.t).join(" "))).sort(new1).map(t => it(`data-open="${esc(t.id)}"`, t.title, [t.due && md(t.due), t.status, t.assignees.join(", "), t.company].filter(Boolean).join(" · ")))],
      ["회의록", S.meetings.filter(m => hit(q, m.title, m.body, m.company, m.members.join(" "), m.guests)).sort(new1).map(m => it(`data-meet="${esc(m.id)}"`, m.title, [md(m.date), m.company].filter(Boolean).join(" · ")))],
      ["댓글", S.comments.filter(c => hit(q, c.text)).reverse().map(c => { const t = S.tasks.find(x => x.id === c.taskId); return t ? it(`data-open="${esc(t.id)}"`, c.text.slice(0, 100), `${c.user} · ${t.title}`) : ""; }).filter(Boolean)],
      ["IR 문의", D.calls.filter(c => hit(q, c.title, c.answer, c.company, c.caller)).sort(new1).map(c => it(`data-doc="calls" data-id="${esc(c.id)}"`, c.title.slice(0, 100), [md(c.date), c.company, c.status].filter(Boolean).join(" · ")))],
      ["팀 일정", D.events.filter(e => hit(q, e.title, e.memo, e.place)).map(e => it(`data-doc="events" data-id="${esc(e.id)}"`, e.title, evSpan(e)))],
      ["자료실", [...D.links.filter(l => hit(q, l.title, l.memo, l.group)).map(l => `<div class="row lk"><a class="t" href="${/^https?:/i.test(l.link) ? esc(l.link) : "#"}" target="_blank" rel="noopener noreferrer">${esc(l.title)}<small>${esc(l.group || "링크")}</small></a></div>`), ...D.roles.filter(r => hit(q, r.title, r.part, r.memo)).map(r => it(`data-doc="roles" data-id="${esc(r.id)}"`, r.title, "R&R"))]]];
    $("#sr").innerHTML = G.filter(([, x]) => x.length).map(([n, x]) => `<section class="card sec"><h2>${n} <span class="n">${x.length}</span></h2>${x.slice(0, 15).join("")}${x.length > 15 ? `<div class="empty" style="padding:12px">최근 15건만 표시합니다. 검색어를 더 적어 보세요.</div>` : ""}</section>`).join("") || `<div class="empty">'${esc(v)}'에 맞는 결과가 없습니다.</div>`;
  };
  $("#sq").oninput = run; $("#sq").focus();
}
document.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !$("#app").hidden && !$("#dlg").open) { e.preventDefault(); openSearch(); } });

/* ---------- CSV 가져오기 ---------- */
function parseCsv(s) {
  const rows = []; let r = [], c = "", q = false; s = s.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"' && !c) q = true;
    else if (ch === ",") { r.push(c); c = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; r.push(c); rows.push(r); r = []; c = ""; }
    else c += ch;
  }
  if (c || r.length) { r.push(c); rows.push(r); }
  return rows.filter(x => x.some(v => v.trim()));
}
function parseDate(v) {
  v = String(v || "").split("→").pop().trim(); if (!v) return "";
  let m = v.match(/(\d{4})\s*[년.\/-]\s*(\d{1,2})\s*[월.\/-]\s*(\d{1,2})/), y, mo, d;
  if (m) [, y, mo, d] = m.map(Number);
  else if ((m = v.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/))) { mo = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(m[1].toLowerCase()) / 3 + 1; d = +m[2]; y = +m[3]; }
  else if ((m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) { mo = +m[1]; d = +m[2]; y = +m[3]; }
  else return null;
  const s = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`, t = new Date(s + "T00:00:00Z");
  return isNaN(t) || iso(t) !== s ? null : s;
}
function mapCsv(text) {
  const rows = parseCsv(text), H = (rows[0] || []).map(h => h.trim().toLowerCase());
  const find = (...k) => { for (const x of k) { const i = H.indexOf(x); if (i >= 0) return i; } return H.findIndex(h => k.some(x => h.startsWith(x) && !/잠금/.test(h))); };
  const ix = { title: find("업무명", "task name", "title", "name", "이름", "제목"), who: find("담당자", "assignee"), due: find("마감일", "due", "날짜", "date"), status: find("상태", "status"), category: find("구분", "category"), company: find("계열사", "선택", "company"), type: find("종류", "type"), week: find("주차", "week"), lock: H.indexOf("주차잠금"), memo: find("메모", "memo", "비고", "텍스트") };
  if (ix.title < 0 || rows.length < 2) return null;
  const fx = H.map((h, i) => /^(files?|첨부|파일)/.test(h) ? i : -1).filter(i => i >= 0), at = (r, i) => i < 0 ? "" : String(r[i] || "").trim();
  const ST = { "not started": "시작 전", "시작전": "시작 전", "to-do": "시작 전", "in progress": "진행 중", "진행중": "진행 중", done: "완료", complete: "완료", canceled: "취소", cancelled: "취소" }, out = [], info = { noTitle: 0, badDate: 0, badStatus: 0, noDue: 0, lostFile: 0 };
  rows.slice(1).forEach(r => {
    const title = at(r, ix.title); if (!title) { info.noTitle++; return; }
    let due = parseDate(at(r, ix.due)), memo = at(r, ix.memo); const rawS = at(r, ix.status), rawW = at(r, ix.week);
    if (due === null) { info.badDate++; memo += `${memo ? "\n" : ""}원본 마감일: ${at(r, ix.due)}`; due = ""; } else if (!due) info.noDue++;
    const status = STATUS.includes(rawS) ? rawS : ST[rawS.toLowerCase()]; if (!status && rawS) info.badStatus++;
    const okW = /^\d{4}-W\d{2}$/.test(rawW); if (rawW && !okW && !due) memo += `${memo ? "\n" : ""}원본 주차: ${rawW}`;
    const cells = fx.map(i => at(r, i)).filter(Boolean), files = cells.flatMap(v => v.match(/https?:\/\/[^\s,]+/g) || []);
    if (files.length > 4 || cells.some(v => !/https?:\/\//.test(v))) { info.lostFile++; memo += `${memo ? "\n" : ""}원본 첨부: ${cells.join(", ")}`; }
    out.push({ title, assignees: at(r, ix.who).split(",").map(x => x.trim()).filter(Boolean).map(x => S.config.alias[x] || x), due, status: status || "시작 전", category: at(r, ix.category), company: at(r, ix.company), type: at(r, ix.type), week: okW ? rawW : due ? weekOf(due) : "", locked: /^(true|yes|예|__yes__)$/i.test(at(r, ix.lock)), memo, files: files.slice(0, 4) });
  });
  return { out, info, H, ix };
}
$("#csvFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const buf = await f.arrayBuffer(); let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (x) { text = new TextDecoder("euc-kr").decode(buf); }
  const m = mapCsv(text);
  if (!m || !m.out.length) { if ($("#dlg").open) $("#dlg").close(); return toast("업무명 열을 찾지 못했습니다. 노션에서 내보낸 CSV 파일인지 확인해 주세요.", true); }
  const { out, info, H, ix } = m, cnt = s => out.filter(t => t.status === s).length;
  const names = { title: "업무명", who: "담당자", due: "마감일", status: "상태", category: "구분", company: "계열사", type: "종류", week: "주차", memo: "메모" }, miss = Object.keys(names).filter(k => ix[k] < 0).map(k => names[k]);
  const notes = [miss.length && `파일에서 찾지 못한 항목: ${miss.join(", ")}`, info.badDate && `날짜를 읽지 못한 업무 ${info.badDate}건은 마감일 없이 등록하고 원본을 메모에 남깁니다.`, info.badStatus && `모르는 상태 값 ${info.badStatus}건은 '시작 전'으로 등록합니다.`, info.noDue && `마감일이 없는 업무 ${info.noDue}건`, info.noTitle && `업무명이 없는 ${info.noTitle}줄은 제외합니다.`, info.lostFile && `파일 첨부가 있는 업무 ${info.lostFile}건은 파일이 옮겨지지 않아 이름만 메모에 남깁니다.`].filter(Boolean);
  show(dh("CSV 가져오기") + `<div class="db"><p style="font-size:17px;font-weight:700">업무 ${out.length}건을 등록합니다.</p><p style="margin-bottom:14px">${STATUS.map(s => `${s} ${cnt(s)}`).join(" · ")}</p>${notes.length ? `<div class="msg warn">${notes.map(esc).join("<br>")}</div>` : ""}<div class="lb">미리보기</div>${out.slice(0, 5).map(t => `<div class="li"><div><strong>${esc(t.title)}</strong><small>${esc([t.assignees.join(", "), t.due || "마감일 없음", t.company, t.category, t.status].filter(Boolean).join(" · "))}</small></div></div>`).join("")}</div><div class="df"><div><button class="btn ghost" data-act="closeDlg">취소</button><button class="btn main" id="igo">${out.length}건 등록</button></div></div>`);
  $("#igo").onclick = async e2 => {
    const b = e2.target; b.disabled = true; b.textContent = "등록하는 중"; const r = await api("importTasks", { tasks: out });
    if (!r.ok) { b.disabled = false; b.textContent = "다시 시도"; return toast(r.message, true); }
    S.tab = "table"; await reload(); closeDlg(); toast(`${r.added}건을 등록했습니다.${r.duplicated ? ` 이미 있는 ${r.duplicated}건은 제외했습니다.` : ""}`);
  };
};

/* ---------- 이벤트 ---------- */
document.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.act) { e.preventDefault(); actions[d.act](); }
  else if (d.tab) { S.tab = d.tab; render(); window.scrollTo(0, 0); }
  else if (d.open) { const t = S.tasks.find(x => x.id === d.open); if (t) editTask(t); }
  else if (d.pin) { const t = S.tasks.find(x => x.id === d.pin); if (!t) return; const on = !pinned(t); await settled(t.id); const setP = p => { S.tasks = S.tasks.map(x => x.id === t.id ? { ...x, pins: p } : x); }, was = t.pins; bg(t.id, { apply: () => setP(on ? [...was.filter(n => n !== S.user), S.user] : was.filter(n => n !== S.user)), undo: () => setP(was), call: () => api("pin", { id: t.id, on }), ok: r => setP(r.pins) }); }
  else if (d.fail !== undefined) { const f = S.fails.splice(+d.fail, 1)[0]; failBar(); if (f) f.retry(f.r); }
  else if (d.new) editDoc(d.new);
  else if (d.doc) { const x = S.docs[d.doc].find(i => i.id === d.id); if (x) editDoc(d.doc, x); }
  else if (d.proj) viewProj(d.proj);
  else if (d.use) useSet(d.use);
  else if (d.rep) { S.repMode = d.rep; render(); }
  else if (d.leave) { const l = S.leaves.find(x => x.id === d.leave); if (l) editLeave(l); }
  else if (d.meet) { const m = S.meetings.find(x => x.id === d.meet); if (m) viewMeet(m); }
  else if (d.cal) { S.calMode = d.cal; render(); }
  else if (d.scope) { S.scope = d.scope; render(); }
  else if (d.period) { S.period = d.period; render(); }
  else if (d.mon) { S.month = +d.mon ? addDays(S.month + "-15", 30 * d.mon).slice(0, 7) : today().slice(0, 7); render(); }
  else if (d.day) show(dh(`${md(d.day)}(${dow(d.day)}) 마감`) + `<div>${S.tasks.filter(t => t.due === d.day).map(rowHtml).join("")}</div>`);
  else if (d.rule !== undefined) editRule(d.rule);
  else if (d.lock) { b.disabled = true; const r = await api("setLock", { week: d.lock, locked: !S.locks[d.lock] }); if (!r.ok) { b.disabled = false; return toast(r.message, true); } S.locks = r.locks; render(); actions.locks(); }
});
document.addEventListener("change", e => {
  const d = e.target.dataset;
  if (d.pick) { e.target.checked ? S.sel.add(d.pick) : S.sel.delete(d.pick); $$(`[data-pick="${CSS.escape(d.pick)}"]`).forEach(x => { x.checked = e.target.checked; }); bulkBar(); }
  else if (d.pg !== undefined) { d.pg.split(",").filter(Boolean).forEach(i => e.target.checked ? S.sel.add(i) : S.sel.delete(i)); render(); }
  else if (d.c && d.c !== "q") { S.cf[d.c] = e.target.value; render(); }
  else if (d.st) { if ($("#dlg").open) $("#dlg").close(); setStatus(d.st, e.target.value); }
  else if (d.f && d.f !== "q") { S.f[d.f] = e.target.value; render(); }
  else if (d.group !== undefined) { S.group = e.target.value; render(); }
  else if (d.mst) setMeetStatus(d.mst, e.target.value);
  else if (d.m && d.m !== "q") { S.mf[d.m] = e.target.value; $("#ml").innerHTML = meetList(); }
  else if (d.year !== undefined) { S.year = e.target.value; render(); }
  else if (d.r) { S.rep[d.r] = e.target.value; fillReport(); }
});
let searchTimer = null;
document.addEventListener("input", e => { if (e.target.dataset.c === "q") { S.cf.q = e.target.value; $("#cl").innerHTML = callList(); } if (e.target.dataset.m === "q") { S.mf.q = e.target.value; $("#ml").innerHTML = meetList(); } if (e.target.dataset.f === "q") { S.f.q = e.target.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => render(), 120); } });
document.addEventListener("focusout", () => setTimeout(() => { if (S.wait && !(document.activeElement && document.activeElement.matches("#view select, #view input"))) render(); }));
let drag = "";
document.addEventListener("dragstart", e => { const c = e.target.closest && e.target.closest(".tk"); if (c) { drag = c.dataset.id; e.dataTransfer.setData("text/plain", drag); } });
document.addEventListener("dragover", e => { const c = e.target.closest(".col"); $$(".col.over").forEach(x => x !== c && x.classList.remove("over")); if (c && drag) { e.preventDefault(); c.classList.add("over"); } });
document.addEventListener("drop", e => { const c = e.target.closest(".col"); if (c && drag) { e.preventDefault(); setStatus(drag, c.dataset.col); } });
document.addEventListener("dragend", () => { drag = ""; $$(".col.over").forEach(x => x.classList.remove("over")); });
window.addEventListener("beforeunload", e => { if ((dirty && dirty()) || S.pend.size || S.fails.length) e.preventDefault(); });
gate();
})();
