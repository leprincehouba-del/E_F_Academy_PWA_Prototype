const fs = require("node:fs");
const assert = require("node:assert/strict");
const { JSDOM, VirtualConsole } = require("jsdom");

const markup = fs.readFileSync("index.html", "utf8");
const source = fs.readFileSync("app.js", "utf8");
const chatSource = fs.readFileSync("academy-chat.js", "utf8");
const attendancePermissions = { attendance_view: true, attendance_edit: true, schedule_view: true };
const pointsPermissions = { points_view: true, points_edit: true, schedule_view: true };
const staffDenied = ["dashboard", "payments", "settings", "teacherReader", "parent"];
const tick = () => new Promise(resolve => setImmediate(resolve));

async function openApp({ role = "manager", permissionReply, restore = true, savedPage = "payments", sessionError, holdAwards = false, fastDeadline = false }) {
  const dom = new JSDOM(markup, {
    url: "https://app.test.invalid/", runScripts: "outside-only", pretendToBeVisual: true,
    virtualConsole: new VirtualConsole()
  });
  const { window } = dom;
  window.scrollTo = () => {};
  if (fastDeadline) {
    const timer = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay) => timer(callback, delay === 15000 ? 5 : delay);
  }
  window.fetch = () => assert.fail("test cannot make live requests");
  const user = { id: "test-user" };
  const today = new Date();
  const reportDate = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0")].join("-");
  const calls = [];
  const resultFor = table => {
    if (table === "user_profiles") return { data: { role, is_active: true, full_name: "Test Account" } };
    if (table === "manager_permissions") return permissionReply;
    if (table === "student_milestone_rewards" && holdAwards) return new Promise(() => {});
    if (role === "owner" && table === "groups") return { data: [
      { id: "group-a", code: "G-A", name: "مجموعة أ", stage: "primary", grade: "3" },
      { id: "group-b", code: "G-B", name: "مجموعة ب", stage: "primary", grade: "3" }
    ] };
    if (role === "owner" && table === "students") return { data: [
      { id: "test-student", full_name: "الطالب الأول", group_id: "group-a", groups: { code: "G-A" }, due_amount: 12 },
      { id: "other-student", full_name: "الطالب الثاني", group_id: "group-b", groups: { code: "G-B" }, due_amount: 5 }
    ] };
    if (table === "sessions") return { data: [
      { id: "session-b", group_id: "group-b", group: { name: "مجموعة ب" } }
    ] };
    if (table === "attendance") return { data: [
      { student_id: "test-student", session_id: "session-b", payment_status: "due", charge_amount: 10 }
    ] };
    if (table === "payments") return { data: [
      { student_id: "test-student", amount: 25, paid_at: "2026-11-27T08:00:00Z", payment_method: "cash" },
      { student_id: "test-student", amount: 40, paid_at: "2026-11-27T09:00:00Z", payment_method: "cash",
        attendance: { session: { session_date: reportDate, group_id: "group-b", group: { name: "مجموعة ب" } } } },
      { student_id: "test-student", amount: 20, paid_at: "2026-11-27T09:00:00Z", payment_method: "cash",
        attendance: { session: { session_date: "2026-11-01", group_id: "group-a", group: { name: "مجموعة أ" } } } }
    ] };
    return { data: [] };
  };
  const client = {
    auth: {
      getSession: async () => ({ data: { session: restore && !sessionError ? { user } : null }, error: sessionError }),
      signInWithPassword: async () => ({ data: { user } }),
      signOut: async () => ({ error: null })
    },
    from(table) {
      calls.push(table);
      let columns = "";
      const query = new Proxy({}, { get: (_target, property) => {
        if (property === "select") return value => { columns = value; return query; };
        if (property === "then") return (resolve, reject) => {
          const response = table === "students" && /\bgroups\s*\(/.test(columns)
            ? { error: { code: "PGRST201", message: "Ambiguous student-group relationship" } }
            : resultFor(table);
          return Promise.resolve(response).then(resolve, reject);
        };
        return () => query;
      } });
      return query;
    },
    rpc: async name => {
      calls.push(name);
      if (name === "get_owner_daily_payment_report_v2") {
        return { data: { paid_total: 85, deferred_total: 10 } };
      }
      return { data: [] };
    }
  };
  window.supabase = { createClient: () => client };
  window.localStorage.setItem("ef_payments", JSON.stringify([{ studentId: "old-owner", amount: 98765 }]));
  window.localStorage.setItem("ef_workspace:1:test-user:" + role, JSON.stringify({ version: 1, activePage: savedPage }));
  window.eval(source);
  window.eval(chatSource);
  const el = id => window.document.getElementById(id);
  if (!restore) {
    await tick();
    el("loginPhone").value = "employee@example.test";
    el("loginPassword").value = "synthetic";
    el("loginBtn").click();
  }
  return {
    window, el, calls, close: () => window.close(),
    page: () => window.document.querySelector("#appShell .page.active-page")?.id,
    hidden: () => el("appShell").classList.contains("hidden")
  };
}

async function waitFor(test, message) {
  for (let i = 0; i < 70; i++) {
    if (test()) return;
    await tick();
  }
  assert.fail(message);
}

async function mobileBack(app) {
  const { window } = app;
  assert.equal(window.history.state?.academyBack, true);
  const popped = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Back did not reach the app")), 2000);
    window.addEventListener("popstate", () => {
      clearTimeout(timeout);
      resolve();
    }, { once: true });
  });
  window.history.back();
  await popped;
  assert.equal(window.history.state?.academyBack, undefined);
}

(async () => {
  let permit;
  const permissions = new Promise(resolve => { permit = resolve; });
  const staff = await openApp({ permissionReply: permissions, restore: false });
  await waitFor(() => staff.calls.includes("manager_permissions"), "permission request never started");
  assert.equal(staff.hidden(), true);
  assert.equal(staff.page(), undefined);
  assert.equal(staff.window.localStorage.getItem("ef_payments"), null);
  staff.window.navigate("payments");
  assert.equal(staff.page(), undefined);
  assert.ok(!staff.calls.includes("payments"));
  permit({ data: { permissions: attendancePermissions } });
  await waitFor(() => !staff.hidden(), "attendance staff never became ready");
  assert.equal(staff.page(), "attendance");
  for (const page of staffDenied) {
    const nav = staff.window.document.querySelector(`#navMenu [data-page="${page}"]`);
    assert.equal(nav.hidden, true);
    nav.click();
    staff.window.navigate(page);
    assert.equal(staff.page(), "attendance");
  }
  const historyLength = staff.window.history.length;
  staff.window.navigate("schedule");
  assert.equal(staff.page(), "schedule");
  staff.window.navigate("homework");
  assert.equal(staff.page(), "homework");
  assert.equal(staff.window.history.length, historyLength + 1);
  await mobileBack(staff);
  assert.equal(staff.page(), "attendance");
  assert.ok(staff.window.document.querySelector(".sidebar.open"));
  assert.equal(staff.el("paymentLog").textContent, "");
  assert.ok(!staff.calls.includes("get_owner_daily_payment_report_v2"));
  staff.close();

  const denied = await openApp({ permissionReply: { data: null, error: new Error("network") } });
  await waitFor(() => denied.calls.includes("manager_permissions"), "restore never checked staff permissions");
  await tick();
  assert.equal(denied.hidden(), true);
  assert.equal(denied.el("loginScreen").classList.contains("hidden"), false);
  denied.window.navigate("dashboard");
  assert.equal(denied.page(), undefined);
  denied.close();

  const points = await openApp({ permissionReply: { data: { permissions: pointsPermissions } } });
  await waitFor(() => !points.hidden(), "Walaa workspace never became ready");
  assert.equal(points.page(), "points");
  points.window.navigate("attendance");
  assert.equal(points.page(), "points");
  assert.ok(points.el("managerPointsWorkspace"));
  points.window.navigate("schedule");
  assert.equal(points.page(), "schedule");
  await mobileBack(points);
  assert.equal(points.page(), "points");
  assert.ok(points.window.document.querySelector(".sidebar.open"));
  points.close();

  const stalled = await openApp({ permissionReply: new Promise(() => {}), restore: false, fastDeadline: true });
  for (let i = 0; i < 30 && stalled.el("loginBtn").disabled; i++) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal(stalled.el("loginBtn").disabled, false);
  assert.match(stalled.el("loginProgress").textContent, /اتأخر الرد/);
  assert.equal(stalled.hidden(), true);
  stalled.close();

  const expired = await openApp({
    permissionReply: { data: { permissions: attendancePermissions } },
    sessionError: { code: "session_not_found" }, holdAwards: true
  });
  await waitFor(() => expired.el("loginProgress").textContent.includes("جلسة الدخول انتهت"), "missing session not surfaced");
  assert.equal(expired.hidden(), true);
  expired.el("loginPhone").value = "employee@example.test";
  expired.el("loginPassword").value = "synthetic";
  expired.el("loginBtn").click();
  await waitFor(() => !expired.hidden() && !expired.el("loginBtn").disabled, "fresh login waits for optional awards");
  assert.equal(expired.page(), "attendance");
  assert.ok(expired.calls.includes("student_milestone_rewards"));
  expired.close();

  const owner = await openApp({ role: "owner" });
  await waitFor(() => owner.el("paymentLog").textContent.includes("25"), "owner receipts did not load from the server");
  assert.equal(owner.page(), "payments");
  assert.ok(owner.calls.includes("get_owner_daily_payment_report_v2"));
  assert.ok(!owner.el("paymentLog").textContent.includes("98765"));
  await waitFor(() => owner.el("dailyDeferredDetails").textContent.includes("10.00"), "payment details did not load");
  const reportGroups = id => [...owner.el(id).querySelectorAll("section")].map(section => [
    section.querySelector("strong").textContent,
    section.querySelector(".daily-report-grade-head span").textContent
  ]);
  assert.deepEqual(reportGroups("dailyPaidDetails"), [
    ["مجموعة ب", "40.00 جنيه"]
  ]);
  assert.deepEqual(reportGroups("dailyOtherPaidDetails"), [["مجموعة أ", "45.00 جنيه"]]);
  assert.match(owner.el("dailyOtherPaidDetails").textContent, /حصة 2026-11-01/);
  assert.match(owner.el("dailyOtherPaidDetails").textContent, /دفعة مستقلة/);
  assert.equal(owner.el("dailyPaidTotal").textContent, "85.00 جنيه");
  assert.deepEqual(reportGroups("dailyDeferredDetails"), [["مجموعة ب", "10.00 جنيه"]]);
  assert.deepEqual(reportGroups("currentArrearsDetails"), [
    ["مجموعة أ", "12.00 جنيه"], ["مجموعة ب", "5.00 جنيه"]
  ]);
  await mobileBack(owner);
  assert.equal(owner.page(), "dashboard");
  assert.ok(owner.window.document.querySelector(".sidebar.open"));
  await owner.window.logout();
  assert.equal(owner.el("paymentLog").textContent, "");
  assert.equal(owner.hidden(), true);
  owner.close();

  const parent = await openApp({ role: "parent" });
  await waitFor(() => !parent.el("parentPortal").classList.contains("hidden"), "parent portal did not open");
  parent.el("parentOpenMessages").click();
  assert.equal(parent.el("parentMessages").hidden, false);
  await mobileBack(parent);
  assert.equal(parent.el("parentMessages").hidden, true);
  assert.equal(parent.el("parentDashboardContent").hidden, false);
  assert.equal(parent.el("parentPortal").classList.contains("hidden"), false);
  assert.equal(parent.hidden(), true);
  parent.close();
  console.log("PASS: failed or slow permission loading, stale admin navigation, shared receipt cache, staff attendance and Walaa points, owner reports and logout.");
})().catch(error => { console.error(error); process.exit(1); });
