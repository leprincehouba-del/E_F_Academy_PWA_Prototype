const fs = require("node:fs");
const assert = require("node:assert/strict");
const acorn = require("acorn");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("index.html", "utf8");
const readerSource = fs.readFileSync("teacher-reader.js", "utf8");
const appSource = fs.readFileSync("app.js", "utf8");
const css = fs.readFileSync("styles.css", "utf8");
const migration = fs.readFileSync("supabase/migrations/20261111000100_aggregate_session_points_by_reason.sql", "utf8");

const dom = new JSDOM(html);
const document = dom.window.document;
[...document.querySelectorAll("#pointsGradeFilter option")]
  .find(option => option.value === "kg") || assert.fail("points grade filter must include KG");
["teacherReaderPageNumber", "teacherReaderPageTotal", "teacherReaderGoPage",
 "teacherReaderScreenPageNumber", "teacherReaderScreenPageTotal", "teacherReaderScreenGoPage"]
  .forEach(id => assert.ok(document.getElementById(id), `missing #${id}`));
assert.match(readerSource, /function goToPage[\s\S]*scrollTo\([\s\S]*behavior/, "go-to-page must scroll without changing viewer mode");
assert.match(readerSource, /IntersectionObserver\([\s\S]*scheduleVisiblePages\(\)/, "intersection and scrolling share one visible-page scan");
assert.match(css, /scroll-snap-type:\s*none/, "continuous reader must not snap page by page");
assert.match(css, /\.teacher-reader-students[\s\S]*overflow-y:\s*auto[\s\S]*touch-action:\s*pan-y/, "large student rails must scroll by touch");
assert.match(css, /\.teacher-reader-student-add/, "add-points target must remain visible");
assert.match(css, /\.teacher-reader-student-remove/, "remove-points target must remain visible");
assert.match(css, /body\.screen-board-account \.teacher-reader-screen-page-jump\s*\{\s*display:\s*inline-flex/, "screen account must expose direct page navigation");

const readerAst = acorn.parse(readerSource, { ecmaVersion: "latest", sourceType: "script" });
const readerBody = readerAst.body[0].expression.callee.body.body;
const readerFunction = name => {
  const node = readerBody.find(item => item.type === "FunctionDeclaration" && item.id?.name === name);
  assert.ok(node, `missing reader function ${name}`);
  return readerSource.slice(node.start, node.end);
};

const jumpResult = vm.runInNewContext(`
  const READING_PROGRESS_PREFIX = "ef_teacher_reader_progress_v1";
  const state = { currentPage: 1, pdfDocument: { numPages: 7 }, pages: new Map(),
    book: { id: "book-1", groupId: "group-1" }, openingBook: false, lastPersistedProgress: "" };
  const localStorage = { setItem() {} };
  for (let i = 1; i <= 7; i++) state.pages.set(i, { number: i, wrap: { offsetTop: i * 100 } });
  const input = { value: "1", max: "", }; const totalText = { textContent: "" };
  const viewport = { scrollLeft: 23, calls: [], scrollTo(options) { this.calls.push(options); } };
  const document = { activeElement: null };
  const el = id => ({ teacherReaderPageNumber: input, teacherReaderPageTotal: totalText, teacherReaderViewport: viewport })[id];
  const ensureStrokes = info => info.prepared = true;
  const queuePageNeighborhood = page => state.queued = page;
  const messages = []; const showToast = message => messages.push(message);
  ${readerFunction("readingProgressKey")}
  ${readerFunction("persistReadingProgress")}
  ${readerFunction("setCurrentPage")}
  ${readerFunction("updatePageIndicator")}
  ${readerFunction("goToPage")}
  const valid = goToPage("6");
  const invalid = goToPage("9");
  ({ valid, invalid, currentPage: state.currentPage, total: totalText.textContent, max: input.max, queued: state.queued, calls: viewport.calls, messages });
`);
assert.deepEqual(JSON.parse(JSON.stringify(jumpResult)), {
  valid: true, invalid: false, currentPage: 6, total: "7", max: "7", queued: 6,
  calls: [{ top: 590, left: 23, behavior: "auto" }], messages: ["اكتب رقم صفحة من 1 إلى 7"]
});

const retryResult = vm.runInNewContext(`
  const info = { number: 2, visibleRatio: 1, renderFailures: 0, retryTimer: 0 };
  const state = { pages: new Map([[2, info]]), zoom: 1, isDrawing: false, currentPage: 1 };
  const calls = [];
  const queuePdfPage = (page, priority, force) => calls.push({ number: page.number, priority, force });
  const clearTimeout = () => {};
  const setTimeout = callback => { callback(); return 1; };
  ${readerFunction("schedulePageRetry")}
  schedulePageRetry(info, 1);
  ({ failures: info.renderFailures, calls });
`);
assert.deepEqual(JSON.parse(JSON.stringify(retryResult)), {
  failures: 1,
  calls: [{ number: 2, priority: 0, force: true }]
}, "a transient visible-page failure must automatically requeue that page");

const appAst = acorn.parse(appSource, { ecmaVersion: "latest", sourceType: "script" });
const appFunction = name => {
  const node = appAst.body.find(item => item.type === "FunctionDeclaration" && item.id?.name === name);
  assert.ok(node, `missing app function ${name}`);
  return appSource.slice(node.start, node.end);
};
const kgFilterResult = vm.runInNewContext(`
  const groups = [{ id: "kg-group", grade: "kg" }];
  const groupById = id => groups.find(group => group.id === id);
  ${appFunction("pointsStudentGradeKey")}
  [
    pointsStudentGradeKey({ group: "kg-group" }),
    pointsStudentGradeKey({ group: "kg-legacy" })
  ];
`);
assert.deepEqual(JSON.parse(JSON.stringify(kgFilterResult)), ["kg", "kg"]);
const aggregateResult = vm.runInNewContext(`
  ${appFunction("canonicalPendingPointReason")}
  ${appFunction("aggregatePendingPointRows")}
  const rows = [
    {id:"p1",student_id:"s1",points:1,reason_key:"teacher_board_a",reason_text:"المشاركة",status:"pending"},
    {id:"p2",student_id:"s1",points:1,reason_key:"teacher_board_b",reason_text:"المشاركة",status:"pending"},
    {id:"p3",student_id:"s1",points:-1,reason_key:"teacher_board_c",reason_text:"تراجع عن: المشاركة",status:"pending"},
    {id:"h1",student_id:"s1",points:1,reason_key:"teacher_board_d",reason_text:"الواجب",status:"pending"},
    {id:"h2",student_id:"s1",points:1,reason_key:"teacher_board_e",reason_text:"الواجب",status:"pending"},
    {id:"s2",student_id:"s2",points:1,reason_key:"teacher_board_f",reason_text:"المشاركة",status:"approved"},
    {id:"manual",student_id:"s1",points:4,reason_key:"manual",reason_text:"مراجعة",status:"pending"}
  ];
  const output = aggregatePendingPointRows(rows);
  ({ sourceCount: rows.length, output: output.map(x => ({student:x.student_id, points:x.points, reason:x.reason_text, count:x.record_count || 1, aggregated:!!x.aggregated, id:x.id})) });
`);
assert.equal(aggregateResult.sourceCount, 7, "source point records must remain intact");
assert.deepEqual(
  JSON.parse(JSON.stringify(aggregateResult.output.map(({student, points, reason, count, aggregated}) => ({student, points, reason, count, aggregated})))),
  [
    {student:"s1",points:1,reason:"المشاركة",count:3,aggregated:true},
    {student:"s1",points:2,reason:"الواجب",count:2,aggregated:true},
    {student:"s2",points:1,reason:"المشاركة",count:1,aggregated:true},
    {student:"s1",points:4,reason:"مراجعة",count:1,aggregated:false}
  ]
);

const reviewPlanResult = vm.runInNewContext(`
  ${appFunction("pendingPointReviewPlan")}
  ({
    unchanged: pendingPointReviewPlan([
      {id:"p1",points:1,status:"pending"},
      {id:"p2",points:1,status:"pending"}
    ], 2),
    corrected: pendingPointReviewPlan([
      {id:"p1",points:1,status:"pending"},
      {id:"p2",points:1,status:"pending"}
    ], 3),
    mixed: pendingPointReviewPlan([
      {id:"p1",points:1,status:"approved"},
      {id:"p2",points:1,status:"pending"}
    ], 2)
  });
`);
assert.deepEqual(JSON.parse(JSON.stringify(reviewPlanResult)), {
  unchanged: [
    {id:"p1",action:"approve",points:1},
    {id:"p2",action:"approve",points:1}
  ],
  corrected: [
    {id:"p1",action:"approve",points:2},
    {id:"p2",action:"approve",points:1}
  ],
  mixed: [{id:"p2",action:"approve",points:1}]
});

const rosterResult = vm.runInNewContext(`
  const { JSDOM } = require("jsdom");
  const dom = new JSDOM('<aside id="teacherReaderStudentsLeft"></aside><aside id="teacherReaderStudentsRight"></aside>');
  const document = dom.window.document;
  const el = id => document.getElementById(id);
  const studentsForGroup = () => Array.from({length:101}, (_,i) => ({id:"student-"+i,name:"طالب "+i,points:i,dueSessions:i===0?3:2}));
  const BOARD_ARREARS_LIMIT = 3, BOARD_ARREARS_MESSAGE = "موقوف بسبب المتأخرات";
  const selectedPointReason = () => "participation"; const currentPointEvents = () => []; const pointCount = () => 0; const safe = value => String(value); const updatePointSelection = () => {};
  const addPoint = () => {}; const removePoint = () => {};
  ${appFunction("rankStudentsByPoints")}
  ${readerFunction("renderStudents")}
  renderStudents();
  ({ total: document.querySelectorAll('[data-reader-student]').length,
     left: el('teacherReaderStudentsLeft').children.length,
     first: el('teacherReaderStudentsLeft').firstElementChild.dataset.readerStudent,
     second: el('teacherReaderStudentsRight').firstElementChild.dataset.readerStudent,
     right: el('teacherReaderStudentsRight').children.length,
     addTargets: document.querySelectorAll('.teacher-reader-student-add').length,
     blockedAdds: document.querySelectorAll('.teacher-reader-student-add[data-reader-arrears="true"]').length,
     removeTargets: document.querySelectorAll('.teacher-reader-student-remove').length,
     enabledActions: document.querySelectorAll('[data-reader-point]:enabled').length });
`, { require });
assert.deepEqual(JSON.parse(JSON.stringify(rosterResult)), {
  total:101, left:51, right:50, first:"student-100", second:"student-99", addTargets:101, blockedAdds:1, removeTargets:101, enabledActions:0
});

const studentCardOrder = vm.runInNewContext(`
  const { JSDOM } = require("jsdom");
  const dom = new JSDOM('<input id="studentGroupFilter" value="g"><div id="studentsTotalCount"></div><div id="studentsVisibleCount"></div><div id="studentsCurrentGroup"></div><div id="studentsGrid"></div>');
  const $ = id => dom.window.document.getElementById(id);
  const groupById = id => ({ id, name: id });
  const escapeHtml = value => String(value);
  const currentAppRole = "owner";
  const students = [
    { id: "lower", name: "طالب أول", points: 1, group: "g" },
    { id: "other", name: "طالب آخر", points: 99, group: "h" },
    { id: "higher", name: "طالب ثان", points: 9, group: "g" }
  ];
  ${appFunction("rankStudentsByPoints")}
  ${appFunction("renderStudents")}
  let edited;
  const openStudentEditDialog = id => { edited = id; };
  renderStudents();
  const cards = [...$("studentsGrid").querySelectorAll(".student-edit-btn")];
  cards[1].click();
  ({ order: cards.map(card => card.dataset.studentId), edited });
`, { require });
assert.deepEqual(JSON.parse(JSON.stringify(studentCardOrder)), { order: ["higher", "lower"], edited: "lower" });

const attendanceRoster = appFunction("loadAttendance").match(/const currentGroupStudents[\s\S]*?(?=\n\n  if \(!isCurrentAttendanceLoad)/)[0];
const sortedRoster = vm.runInNewContext(`
  ${appFunction("rankStudentsByPoints")}
  ${appFunction("studentInGroup")}
  const groupId = "group-a", selectedSessionDate = "2026-11-26", expectedSessionTime = "12:00";
  const group = { id: groupId, dbId: "db-group-a" };
  const students = [
    { id: "low", name: "سالم", group: groupId, points: -5 },
    { id: "moved", name: "فارس", group: "group-b", points: 27 },
    { id: "high", name: "مالك", group: groupId, points: "40" },
    { id: "missing", name: "هشام", group: groupId },
    { id: "tie-z", name: "خالد", group: groupId, points: 40 },
    { id: "tie-a", name: "خالد", group: groupId, points: 40 },
    { id: "future", name: "جديد", group: groupId, points: 100 }
  ];
  const studentBelongsToAttendanceRoster = student => student.id !== "future";
  function forSession(status) {
    const existingSessionForLoad = { status };
    const existingAttendanceByStudent = new Map([["moved", {}], ["low", {}]]);
    const pendingManagerPoints = [];
    ${attendanceRoster}
    return list.map(s => s.id);
  }
  ({ open: forSession("draft"), completed: forSession("completed"), original: students.map(s => s.id) });
`);
assert.deepEqual(JSON.parse(JSON.stringify(sortedRoster)), {
  open: ["tie-a", "tie-z", "high", "moved", "missing", "low"],
  completed: ["moved", "low"],
  original: ["low", "moved", "high", "missing", "tie-z", "tie-a", "future"]
});

assert.match(migration, /GROUP BY[\s\S]*reason_type[\s\S]*regexp_replace/i, "session summary must group by reason");
assert.match(migration, /INSERT INTO public\.point_transactions[\s\S]*SELECT p\.student_id, p\.points/, "individual audit transactions must be preserved");
assert.match(migration, /HAVING sum\(p\.points\) <> 0/, "undone reasons must not create zero-value parent details");

console.log("PASS: continuous PDF scrolling, direct page jump, 101-student touch roster, point-reason aggregation and individual audit preservation.");

{
  const board = new JSDOM(html, { url: "https://board.test", runScripts: "outside-only" });
  const context = board.window;
  const script = `
    const el = id => document.getElementById(id);
    const safe = String;
    const state = { touchLock: { pin: "", locked: false }, pointSelection: null, pointSelectionTimer: 0 };
    const POINT_SELECTION_MS = 5000, TOUCH_LOCK_KEY = "touch-test";
    const BOARD_ARREARS_LIMIT = 3;
    const BOARD_ARREARS_MESSAGE = "arrears";
    const selectedGroup = () => ({ id: "group" });
    const studentsForGroup = () => [{ id: "a", name: "أحمد" }, { id: "b", name: "بسمة", dueSessions: 3 }];
    const rankStudentsByPoints = roster => roster;
    const pointCount = () => 0; const selectedPointReason = () => "participation";
    const calls = [];
    const addPoint = id => calls.push([id, 1]);
    const removePoint = id => calls.push([id, -1]);
    const BOARD_CLOSED_MESSAGE = "closed";
    const pointEntryMessage = () => "";
    const currentPointEvents = () => [];
    const showToast = message => { throw Error(message); };
    ${["pointStatus", "clearPointSelection", "updatePointSelection", "selectPointStudent",
       "consumePointSelection", "renderStudents", "endBoardGestures", "renderTouchLock", "changeTouchLock",
       "bindTouchLock"].map(readerFunction).join("\n")}
    renderStudents();
    const a = document.querySelector('[data-reader-student="a"]');
    const b = document.querySelector('[data-reader-student="b"]');
    const name = row => row.querySelector("[data-reader-select-student]");
    const button = (row, action) => row.querySelector('[data-reader-point="' + action + '"]');
    button(a, "add").click();
    name(a).click();
    const otherDisabled = button(b, "remove").disabled;
    button(a, "add").click();
    button(a, "add").click();
    name(b).click();
    const arrearsDisabled = button(b, "add").disabled;
    button(b, "remove").click();
    name(a).click();
    state.pointSelection.expires = 0;
    button(a, "add").click();
    const overlay = el("teacherReaderTouchOverlay");
    const dialog = el("teacherReaderTouchDialog");
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    bindTouchLock();
    changeTouchLock(true, "2531");
    const frozen = !overlay.hidden && [...document.querySelectorAll("[data-reader-freezable]")].every(node => node.hasAttribute("inert"));
    name(a).click();
    const noArmWhileLocked = !state.pointSelection;
    el("teacherReaderUnlockTouch").click();
    const submit = code => {
      el("teacherReaderTouchPin").value = code;
      dialog.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true }));
    };
    submit("9999");
    const wrongPinRejected = !overlay.hidden && dialog.open;
    submit("2531");
    const unfrozen = overlay.hidden && !dialog.open && !document.querySelector("[data-reader-freezable][inert]");
    ({ calls, otherDisabled, arrearsDisabled, frozen, noArmWhileLocked, wrongPinRejected, unfrozen });
  `;
  const result = vm.runInContext(script, board.getInternalVMContext());
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    calls: [["a", 1], ["b", -1]], otherDisabled: true, arrearsDisabled: true, frozen: true,
    noArmWhileLocked: true, wrongPinRejected: true, unfrozen: true
  });
  context.close();
  console.log("PASS: student selection is single-use, scoped and expires; touch lock gates the board until correct PIN.");

}

// Large histories must be aggregated once per roster, with the same confirmed,
// reason-specific signed totals displayed on each nameplate.
{
  const left = { innerHTML: "" }, right = { innerHTML: "" };
  let reads = 0;
  const events = Array.from({length: 10000}, (_, i) => ({
    studentId: String(i % 100), points: 1, reasonKey: "participation",
    get status() { reads++; return "synced"; }
  }));
  events.push({studentId:"0",points:-2,status:"synced",reasonKey:"participation"},
    {studentId:"0",points:80,status:"pending",reasonKey:"participation"},
    {studentId:"0",points:80,status:"synced",reasonKey:"homework"});
  vm.runInNewContext(`(${readerFunction("renderStudents")})()`, {
    el: id => id === "teacherReaderStudentsLeft" ? left : right,
    document: { querySelectorAll: () => [] },
    rankStudentsByPoints: list => list,
    studentsForGroup: () => Array.from({length:100}, (_,i)=>({id:String(i),name:`Student ${i}`,dueSessions:0})),
    selectedPointReason: () => "participation", currentPointEvents: () => events,
    BOARD_ARREARS_LIMIT: 3, safe: String, updatePointSelection() {},
    pointCount() { throw Error("roster must not rescan history per student"); }
  });
  assert.equal(reads,10000,'100 students share one history scan');
  assert.match(left.innerHTML, /student-count">98<\/span>/);
  assert.match(right.innerHTML, /student-count">100<\/span>/);
  console.log("PASS: 100-student roster and 10000-event history use one pass with signed confirmed reason totals.");
}
