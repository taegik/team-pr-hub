/* 체험 모드: 실제 연동 스크립트(Code.gs)를 브라우저 메모리에서 그대로 실행합니다. 데이터는 저장되지 않습니다. */
window.HubDemo = (function () {
  function shims() {
    const sheets = {}, props = {}, cache = {};
    const val = v => (typeof v === "string" && v[0] === "'" ? v.slice(1) : v);
    const mk = () => { const d = []; return {
      appendRow: r => d.push(r.map(val)), setFrozenRows() {}, getLastRow: () => d.length, getMaxRows: () => 1e6, insertRowsAfter() {},
      deleteRow: n => d.splice(n - 1, 1),
      getDataRange: () => ({ getValues: () => d.map(r => r.slice()) }),
      getLastColumn: () => (d[0] || []).length,
      getRange: (r, c, h) => ({ getValues: () => d.slice(r - 1, r - 1 + h).map(x => x.slice()), setValues: v => { for (let i = 0; i < h; i++) { const row = d[r - 1 + i] || (d[r - 1 + i] = []); v[i].forEach((x, k) => { row[c - 1 + k] = val(x); }); } } })
    }; };
    const kst = (d, f) => { const s = new Date(d.getTime() + 9 * 36e5).toISOString(); return f === "yyyy-MM-dd" ? s.slice(0, 10) : s.slice(0, 19) + "+09:00"; };
    const mac = (t, k) => { let h = 2166136261; for (const ch of t + k) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return [0, 8, 16, 24].map(s => ((h >> s) & 255) - 128); };
    const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = mk()) };
    return {
      SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} },
      PropertiesService: { getScriptProperties: () => ({ getProperties: () => ({ ...props }), getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, setProperties: o => Object.assign(props, o), deleteProperty: k => { delete props[k]; } }) },
      CacheService: { getScriptCache: () => ({ getAll: () => ({}), putAll() {}, get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
      LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
      ContentService: { createTextOutput: t => ({ t, setMimeType() { return this; } }), MimeType: { JSON: 1 } },
      Utilities: { formatDate: (d, z, f) => kst(d, f), getUuid: () => Math.random().toString(36).slice(2) + Date.now().toString(36), computeHmacSha256Signature: mac, Charset: { UTF_8: 1 } }
    };
  }
  async function start() {
    const res = await fetch("apps-script/Code.gs", { cache: "no-cache" });
    if (!res.ok) throw new Error("체험 모드를 불러오지 못했습니다.");
    const s = shims(), names = Object.keys(s);
    const api = new Function(...names, (await res.text()) + "\nreturn { handle_, setPassword_, ensureSheets_, append_, week_, dayOf_, today_ };")(...names.map(n => s[n]));
    api.ensureSheets_(true); api.setPassword_("demo-demo");
    const w = api.week_(api.today_()), add = n => { const d = new Date(api.today_() + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const P = ["팀원 A", "팀원 B", "팀원 C"], C = ["그룹", "계열사 1", "계열사 2"], T = ["상시", "보고", "행사"], G = ["PR", "HR", "CSR"];
    api.append_("설정", P.map((p, i) => [p, "", G[i], C[i], T[i], "", "", ""]));
    const tokens = {};
    P.forEach(name => { const t = api.handle_({ action: "login", name, password: "demo-demo" }).token; tokens[name] = api.handle_({ action: "setMyPassword", token: t, next: "demo-" + name + "-pw" }).token; });
    const token = tokens["팀원 A"], call = (action, x) => api.handle_(Object.assign({ action, token: tokens[(x && x.user) || "팀원 A"] }, x));
    [["분기 보도자료 초안 검토", [0], 0, "진행 중", 0], ["사내 행사 사진 정리", [1], -2, "시작 전", 1], ["주간 정기미팅 안건 취합", [0, 2], 1, "시작 전", 0],
     ["뉴스 모니터링 결과 공유", [2], -1, "완료", 2], ["사회공헌 활동 결과 보고", [1, 2], 3, "진행 중", 1], ["신년 인사 메시지 준비", [0], 7, "시작 전", 0],
     ["지난달 홍보 실적 집계", [1], -8, "완료", 2], ["영상 콘티 1차 피드백", [2], -6, "진행 중", 1]
    ].forEach(([title, who, d, status, k], i) => call("save", { task: { id: "demo-" + i, title: "[예시] " + title, assignees: who.map(n => P[n]), due: add(d), week: api.week_(add(d)), status, category: G[k], company: C[k], type: T[k], memo: i ? "" : "체험용 예시 업무입니다." } }));
    const doc = (col, item) => call("saveDoc", { col, item });
    doc("projects", { id: "dp", title: "[예시] 신년 행사", company: C[0], members: [P[0], P[1]], start: add(-10), end: add(25), status: "진행 중", memo: "행사 준비 업무를 한곳에 모은 예시입니다." });
    call("bulk", { ids: ["demo-1", "demo-2", "demo-5"], set: { project: "dp" } });
    call("pin", { id: "demo-4", on: true });
    doc("calls", { id: "dc", date: add(-1), time: "14:10", minutes: "12", company: C[1], type: "개인주주", caller: "", title: "[예시] 배당 일정 문의", answer: "공시 후 안내 예정이라고 답변", members: [P[2]], status: "완료" });
    doc("events", { id: "de", title: "[예시] 지방 출장", kind: "출장", start: add(2), end: add(3), time: "", place: "", members: [P[1]], memo: "" });
    doc("links", { id: "dl", title: "[예시] 보도자료 양식", link: "https://example.com", group: "양식", memo: "" });
    doc("roles", { id: "dr", title: P[0], part: "PR", memo: "언론 대응\n보도자료 배포" });
    doc("sets", { id: "ds", title: "[예시] 보도자료 배포", memo: "-3 | 초안 작성\n-2 | 내부 검토\n0 | 배포\n+1 | 보도 모니터링" });
    call("addComment", { taskId: "demo-0", text: "초안 확인했습니다. 인용문만 보완하면 됩니다.", user: "팀원 B" });
    call("saveRule", { rule: { id: "demo", title: "[예시] 매주 정기미팅", assignees: P, day: 1, category: "PR", company: "그룹", type: "보고" } });
    const work = n => { let x = add(n); while (/[06]/.test(new Date(x + "T00:00:00Z").getUTCDay())) { const d = new Date(x + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); x = d.toISOString().slice(0, 10); } return x; };
    [["팀원 C", "연차", 0], ["팀원 B", "오후반차", 1], ["팀원 A", "대체휴가", 8], ["팀원 B", "연차", -12]].forEach(([name, kind, n], i) => call("saveLeave", { user: name, leave: { id: "dl" + i, name, kind, start: work(n), end: work(n) } }));
    call("saveMeeting", { meeting: { id: "dm0", title: "계열사 1 정기미팅", company: "계열사 1", date: add(-7), start: "10:00", end: "11:00", place: "본사 회의실", members: ["팀원 A", "팀원 B"], guests: "홍길동 부장", status: "완료", body: "[Agenda]\n1. 분기 보도자료 일정\n\n[Next Step]\n* PR팀:\n  - 보도자료 초안 공유, 행사 사진 정리" } });
    call("saveMeeting", { meeting: { id: "dm1", title: "계열사 1 정기미팅", company: "계열사 1", date: api.today_(), start: "10:00", end: "11:00", place: "본사 회의실", members: ["팀원 A", "팀원 C"], guests: "홍길동 부장", status: "진행 중", body: "[Agenda]\n1. 신년 행사 준비\n2. 인터뷰 진행 방향\n\n[Details]\n1. 신년 행사 준비\n  - 장소 후보 두 곳을 비교하기로 함\n\n[Next Step]\n* 계열사 1:\n  - 홍길동 부장님: 행사 예산안 전달\n* PR팀:\n  - 팀원 A: 인터뷰 질문지 작성, 장소 견적 비교\n\n[Remark]\n  - 차기 회의는 다음 달 첫째 주" } });
    return { token, call: async q => JSON.parse(JSON.stringify(api.handle_(q))), week: w };
  }
  return { start };
})();
