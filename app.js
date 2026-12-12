const VAPID_PUBLIC_KEY =
  "BI441_INsdU7MfijuEieYnhztSYcUcQj2Jax589YO66mQtKqrZ_XUZxQm92PajaYh-6LA1E3qEw_q-ArUP1azAg";
const SUPABASE_URL = "https://bmnrltyodljgvrcssjhd.supabase.co";
const SUPABASE_KEY = "sb_publishable_Tk7XuO4BCs9baofK6yjy0Q_LzOKTNVd";

let supabaseClient;

async function getSupabase() {
  if (supabaseClient) return supabaseClient;

  // استخدم النسخة المحلية أولاً
  if (window.supabase && typeof window.supabase.createClient === "function") {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    return supabaseClient;
  }

  // احتياطي: الطريقة القديمة عبر CDN
  const { createClient } = await import(
    "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"
  );

  supabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY);
  return supabaseClient;
}

const groups = [];
let groupSchedules = [];
let parentScheduleChannel = null;
let parentScheduleTopic = "";
let parentScheduleChildId = "";
let parentScheduleSessionVersion = 0;
let scheduleGroups = [];


let students = [];
let currentAppRole = "";
let payments = [];
let workspaceAuthAttempt = 0;
let workspaceAccessReady = false;
const managerAllowedPages = new Set();
let sessionAttendance = {};
let deferredPrompt = null;
let defaultPackageSessions = 8;
let sessionPackageSaving = false;
let packageCorrectionSaving = false;
let sessionPackageRequestToken = "";
let sessionPackageRequestStudentId = "";
let sessionPackageRequestSessions = 0;
let packageFeatureWarningShown = false;
let lessonContentFeatureWarningShown = false;
let lessonContentCurrentId = "";
let lessonContentAdminItems = [];
let lessonContentLoadVersion = 0;
let lessonSpeechRate = 0.9;
let activeLessonSpeechButton = null;
let lessonOcrRunning = false;
let lessonOcrApplied = false;
let lessonOcrTesseractPromise = null;
let lessonOcrPdfModulePromise = null;
const LESSON_OCR_MAX_IMAGES = 5;
const LESSON_OCR_MAX_PDF_PAGES = 5;
const LESSON_OCR_MAX_PDF_BYTES = 220 * 1024 * 1024;
const LESSON_OCR_TESSERACT_URL =
  "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js";
const LESSON_OCR_PDF_URL =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.3.289/build/pdf.min.mjs";
const LESSON_OCR_PDF_WORKER_URL =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.3.289/build/pdf.worker.min.mjs";
let currentAuthenticatedUserId = "";
let workspaceRestoreInProgress = false;
let workspaceSaveTimer = null;
const attendanceWorkspaceDirtyKeys = new Set();
let attendanceLoadVersion = 0;

const WORKSPACE_DRAFT_VERSION = 1;
const WORKSPACE_DRAFT_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

const $ = id => document.getElementById(id);
const groupById = value =>
  groups.find((g) =>
    String(g.id) === String(value) ||
    String(g.code || "")
      .toLowerCase()
      .replaceAll("_", "") ===
    String(value || "")
      .toLowerCase()
      .replaceAll("_", "")
  );
// These legacy caches were shared by every account in the same browser.
try {
  localStorage.removeItem("ef_payments");
  localStorage.removeItem("ef_students");
} catch {}

async function mapWithConcurrency(items, limit, worker) {
  const list = Array.from(items || []);
  if (!list.length) return;

  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(Number(limit) || 1, list.length));
  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= list.length) return;
      await worker(list[index], index);
    }
  });

  await Promise.all(runners);
}

function showToast(message) {
  const toast = $("toast");
  if (!toast) return;

  const openDialog = document.querySelector("dialog[open]");

  if (openDialog) {
    openDialog.appendChild(toast);
  } else if (toast.parentElement !== document.body) {
    document.body.appendChild(toast);
  }

  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(window.__toastTimer);

  window.__toastTimer = setTimeout(() => {
    toast.classList.remove("show");

    if (!document.querySelector("dialog[open]") && toast.parentElement !== document.body) {
      document.body.appendChild(toast);
    }
  }, 2600);
}
function localDateISO(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}
function setToday(){
  const d = new Date();
  $("todayText").textContent = d.toLocaleDateString("ar-EG",{weekday:"long",year:"numeric",month:"long",day:"numeric"});
 $("sessionDate").value = localDateISO(d);
}

function workspaceStorageKey() {
  if (!currentAuthenticatedUserId || !currentAppRole) return "";

  return [
    "ef_workspace",
    WORKSPACE_DRAFT_VERSION,
    currentAuthenticatedUserId,
    currentAppRole
  ].join(":");
}

function readWorkspaceDraft() {
  const key = workspaceStorageKey();
  if (!key) return null;

  try {
    const draft = JSON.parse(localStorage.getItem(key) || "null");

    if (!draft || draft.version !== WORKSPACE_DRAFT_VERSION) {
      return null;
    }

    return draft;
  } catch (error) {
    console.error("Workspace draft read error:", error);
    return null;
  }
}

function isPersistableWorkspaceField(element) {
  if (!element?.id || element.disabled) return false;

  const type = String(element.type || "").toLowerCase();

  return ![
    "password",
    "file",
    "button",
    "submit",
    "reset",
    "hidden"
  ].includes(type);
}

function collectWorkspaceFields(root) {
  if (!root) return {};

  return [...root.querySelectorAll("input[id], select[id], textarea[id]")]
    .filter(isPersistableWorkspaceField)
    .reduce((fields, element) => {
      fields[element.id] = {
        value: element.value,
        checked:
          element.type === "checkbox" || element.type === "radio"
            ? element.checked
            : undefined
      };
      return fields;
    }, {});
}

function applyWorkspaceFields(fields = {}, root = document) {
  Object.entries(fields).forEach(([id, state]) => {
    const element = document.getElementById(id);
    if (!element || (root !== document && !root.contains(element))) return;
    if (!isPersistableWorkspaceField(element)) return;

    if (
      (element.type === "checkbox" || element.type === "radio") &&
      typeof state?.checked === "boolean"
    ) {
      element.checked = state.checked;
    }

    if (state?.value === undefined) return;

    if (element.tagName === "SELECT") {
      const hasOption = [...element.options].some(
        option => String(option.value) === String(state.value)
      );
      if (!hasOption) return;
    }

    element.value = state.value;
  });
}

function activeWorkspacePageId() {
  if (!$('parentPortal')?.classList.contains('hidden')) {
    return "parentPortal";
  }

  return document.querySelector(".page.active-page")?.id || "dashboard";
}

function attendanceWorkspaceDraftKey(useRenderedRows = false) {
  if (useRenderedRows) {
    const renderedKey = $("attendanceBody")?.dataset.workspaceDraftKey || "";
    if (renderedKey) return renderedKey;
  }

  const groupId = $("groupSelect")?.value || "";
  const sessionDate = $("sessionDate")?.value || "";
  return groupId && sessionDate ? `${groupId}::${sessionDate}` : "";
}

function collectAttendanceWorkspaceDraft() {
  const key = attendanceWorkspaceDraftKey(true);
  const rows = [...document.querySelectorAll("#attendanceBody tr[data-id]")];

  if (!key || !rows.length || !attendanceWorkspaceDirtyKeys.has(key)) {
    return null;
  }

  return {
    key,
    savedAt: Date.now(),
    adminOverride: $("adminOverride")?.checked === true,
    rows: rows.map(row => ({
      studentId: String(row.dataset.id || ""),
      status: row.querySelector(".attendance-status")?.value || "present",
      payment: row.querySelector(".payment-status")?.value || "",
      manualPoints: row.querySelector(".session-manual-points")?.value || "0",
      pendingPoints: [...row.querySelectorAll(".pending-point-item")].map(item => ({
        id: String(item.dataset.pendingId || ""),
        value: item.querySelector(".pending-point-value")?.value || "0"
      }))
    }))
  };
}

function safeOpenDialogDraft() {
  const dialog = document.querySelector(
    "#studentDialog[open], #addGroupDialog[open], #studentEditDialog[open], " +
    "#attendanceArrearsDialog[open], #quickScheduleDialog[open]"
  );

  if (!dialog) return null;

  return {
    id: dialog.id,
    fields: collectWorkspaceFields(dialog),
    context: {
      editingStudentId,
      attendanceArrearsPaymentStudentId,
      mode: dialog.dataset.mode || "",
      scheduleId: dialog.dataset.scheduleId || "",
      day: dialog.dataset.day || "",
      minutes: dialog.dataset.minutes || ""
    }
  };
}

function saveWorkspaceDraftNow() {
  if (workspaceRestoreInProgress) return;

  const key = workspaceStorageKey();
  if (!key) return;

  const previous = readWorkspaceDraft() || {};
  const activePage = activeWorkspacePageId();
  const pageRoot = activePage === "parentPortal"
    ? $("parentPortal")
    : $(activePage);
  const attendanceDraft = activePage === "attendance"
    ? collectAttendanceWorkspaceDraft()
    : null;
  const attendanceDrafts = {
    ...(previous.attendanceDrafts || {})
  };

  Object.entries(attendanceDrafts).forEach(([draftKey, draft]) => {
    if (
      !draft?.savedAt ||
      Date.now() - Number(draft.savedAt) > WORKSPACE_DRAFT_MAX_AGE
    ) {
      delete attendanceDrafts[draftKey];
    }
  });

  if (attendanceDraft) {
    attendanceDrafts[attendanceDraft.key] = attendanceDraft;
  }

  const scrollPositions = {
    ...(previous.scrollPositions || {}),
    [activePage]: Math.max(0, window.scrollY || 0)
  };

  try {
    localStorage.setItem(key, JSON.stringify({
      version: WORKSPACE_DRAFT_VERSION,
      savedAt: Date.now(),
      activePage,
      pageFields: collectWorkspaceFields(pageRoot),
      attendanceDateAutoFollowToday,
      attendanceDrafts,
      dialog: safeOpenDialogDraft(),
      scrollPositions
    }));
  } catch (error) {
    console.error("Workspace draft save error:", error);
  }
}

function scheduleWorkspaceDraftSave() {
  if (workspaceRestoreInProgress || !workspaceStorageKey()) return;

  clearTimeout(workspaceSaveTimer);
  workspaceSaveTimer = setTimeout(saveWorkspaceDraftNow, 250);
}

function markAttendanceWorkspaceDirty(element) {
  if (
    element?.id !== "adminOverride" &&
    !element?.closest?.("#attendanceBody")
  ) {
    return;
  }

  const draftKey = attendanceWorkspaceDraftKey(true);
  if (draftKey) attendanceWorkspaceDirtyKeys.add(draftKey);
}

function clearAttendanceWorkspaceDraft(groupId, sessionDate) {
  const storageKey = workspaceStorageKey();
  if (!storageKey || !groupId || !sessionDate) return;

  const draft = readWorkspaceDraft();
  const draftKey = `${groupId}::${sessionDate}`;

  attendanceWorkspaceDirtyKeys.delete(draftKey);

  if (!draft?.attendanceDrafts?.[draftKey]) return;

  delete draft.attendanceDrafts[draftKey];

  try {
    localStorage.setItem(storageKey, JSON.stringify(draft));
  } catch (error) {
    console.error("Attendance draft clear error:", error);
  }
}

function restoreAttendanceWorkspaceDraft(sessionStatus = "") {
  const draft = readWorkspaceDraft();
  const draftKey = attendanceWorkspaceDraftKey();
  const attendanceDraft = draft?.attendanceDrafts?.[draftKey];

  if (!attendanceDraft) return;

  if (
    sessionStatus === "completed" ||
    Date.now() - Number(attendanceDraft.savedAt || 0) > WORKSPACE_DRAFT_MAX_AGE
  ) {
    clearAttendanceWorkspaceDraft(
      $("groupSelect")?.value,
      $("sessionDate")?.value
    );
    return;
  }

  if ($("adminOverride")) {
    $("adminOverride").checked = attendanceDraft.adminOverride === true;
  }

  attendanceWorkspaceDirtyKeys.add(draftKey);

  (attendanceDraft.rows || []).forEach(savedRow => {
    const row = [...document.querySelectorAll("#attendanceBody tr[data-id]")]
      .find(item => String(item.dataset.id) === String(savedRow.studentId));

    if (!row) return;

    const statusSelect = row.querySelector(".attendance-status");
    if (statusSelect && row.dataset.attendanceExcluded !== "true" && savedRow.status !== "not_required" &&
        [...statusSelect.options].some(option => option.value === savedRow.status)) {
      statusSelect.value = savedRow.status;
      statusSelect.dispatchEvent(new Event("change"));
    }

    const paymentSelect = row.querySelector("select.payment-status");
    if (paymentSelect && [...paymentSelect.options].some(
      option => option.value === savedRow.payment
    )) {
      paymentSelect.value = savedRow.payment;
    }

    const manualPoints = row.querySelector(".session-manual-points");
    if (manualPoints) manualPoints.value = savedRow.manualPoints || "0";

    (savedRow.pendingPoints || []).forEach(savedPoint => {
      const item = [...row.querySelectorAll(".pending-point-item")]
        .find(point => String(point.dataset.pendingId) === String(savedPoint.id));
      const input = item?.querySelector(".pending-point-value:not(:disabled)");
      if (input) input.value = savedPoint.value;
    });
  });
}

function pageIsAvailable(page) {
  if (!workspaceAccessReady || !page || !$(page)?.classList.contains("page")) return false;
  if (currentAppRole === "screen") return page === "teacherReader";
  if (currentAppRole === "manager") return managerAllowedPages.has(page);
  return currentAppRole === "owner" && [...document.querySelectorAll("#navMenu [data-page]")]
    .some(button => button.dataset.page === page);
}

function lockAdminWorkspace() {
  window.academyChat?.reset();
  workspaceAccessReady = false;
  managerAllowedPages.clear();
  attendanceAccountEditAllowed = false;
  managerHomeworkAllowed = false;
  managerLessonContentAllowed = false;
  managerPointsAccessOpen = false;
  payments = [];
  $("appShell")?.classList.add("hidden");
  document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close?.());
  document.querySelectorAll("#appShell .page.active-page").forEach(page => page.classList.remove("active-page"));
  document.querySelectorAll("#navMenu [data-page]").forEach(button => {
    button.hidden = true;
    button.classList.remove("active");
  });
  for (const id of ["paymentLog", "dailyPaidTotal", "dailyDeferredTotal", "dailyFreeCount", "dailyPaidDetails",
    "dailyOtherPaidDetails", "dailyDeferredDetails", "dailyFreeStudents", "currentArrearsTotal", "currentArrearsStudentsCount",
    "currentArrearsDetails", "statCollected", "alertsList", "statDueSessions"]) {
    if ($(id)) $(id).textContent = "";
  }
}

function restoreWorkspaceScroll(page, draft) {
  const top = Number(draft?.scrollPositions?.[page] || 0);

  const restore = () => window.scrollTo({ top, left: 0 });

  requestAnimationFrame(() => requestAnimationFrame(restore));
  setTimeout(restore, 500);
}

function restoreWorkspaceDialog(dialogDraft, activePage) {
  if (!dialogDraft?.id || !pageIsAvailable(activePage)) return;

  const dialogPages = {
    studentDialog: ["students", "attendance"],
    addGroupDialog: ["settings"],
    studentEditDialog: ["students"],
    attendanceArrearsDialog: ["attendance"],
    quickScheduleDialog: ["schedule"]
  };

  if (!dialogPages[dialogDraft.id]?.includes(activePage)) return;

  const context = dialogDraft.context || {};

  if (dialogDraft.id === "studentEditDialog" && context.editingStudentId) {
    openStudentEditDialog(context.editingStudentId);
    applyWorkspaceFields(dialogDraft.fields, $("studentEditDialog"));
    populateEditStudentGroupOptions(dialogDraft.fields?.editStudentGroup?.value || "");
    return;
  }

  if (
    dialogDraft.id === "attendanceArrearsDialog" &&
    context.attendanceArrearsPaymentStudentId
  ) {
    openAttendanceArrearsDialog(context.attendanceArrearsPaymentStudentId);
    applyWorkspaceFields(dialogDraft.fields, $("attendanceArrearsDialog"));
    return;
  }

  if (dialogDraft.id === "quickScheduleDialog") {
    if (context.mode === "edit" && context.scheduleId) {
      openQuickScheduleEditDialog(context.scheduleId);
    } else if (context.day && context.minutes !== "") {
      openQuickScheduleDialog(context.day, Number(context.minutes));
    }
    applyWorkspaceFields(dialogDraft.fields, $("quickScheduleDialog"));
    return;
  }

  const dialog = $(dialogDraft.id);
  if (!dialog || typeof dialog.showModal !== "function") return;

  if (!dialog.open) dialog.showModal();
  applyWorkspaceFields(dialogDraft.fields, dialog);
}

function adminWorkspaceFieldsForRestore(draft) {
  const fields = { ...(draft?.pageFields || {}) };
  const savedAt = Number(draft?.savedAt || 0);
  const savedLocalDay = savedAt
    ? localDateISO(new Date(savedAt))
    : "";

  // لا نسترجع تاريخ حصة من يوم سابق. نفس يوم العمل يظل محفوظًا
  // حتى لا نفقد سياق الموظف عند Refresh أثناء الحصة.
  if (savedLocalDay !== localDateISO()) {
    delete fields.sessionDate;
  }

  return fields;
}

async function restoreAdminWorkspace(fallbackPage) {
  const authAttempt = workspaceAuthAttempt;
  const draft = readWorkspaceDraft();
  const restoredPageFields = adminWorkspaceFieldsForRestore(draft);
  const draftSavedLocalDay = Number(draft?.savedAt || 0)
    ? localDateISO(new Date(Number(draft.savedAt)))
    : "";

  // Only an explicit flag from a draft saved today may keep a historical date.
  // Legacy/stale drafts default back to following today's date.
  attendanceDateAutoFollowToday =
    draftSavedLocalDay === localDateISO() &&
    draft?.attendanceDateAutoFollowToday === false
      ? false
      : true;

  const desiredPage = pageIsAvailable(draft?.activePage)
    ? draft.activePage
    : fallbackPage;

  if (!pageIsAvailable(desiredPage)) return;

  workspaceRestoreInProgress = true;

  try {
    navigate(desiredPage, {
      skipWorkspaceSave: true,
      skipPageLoad: true
    });
    applyWorkspaceFields(restoredPageFields, $(desiredPage));

    if (desiredPage === "attendance" && $("attendancePaymentGrade")) {
      filterAttendancePaymentStudents();
      applyWorkspaceFields(restoredPageFields, $(desiredPage));
      loadAttendanceStudentDue();
    }

    if (desiredPage === "attendance" && $("packagePaymentGrade")) {
      filterPackagePaymentStudents();
      applyWorkspaceFields(restoredPageFields, $(desiredPage));
      updateSessionPackageSummary();
    }

    if (desiredPage === "students") renderStudents();
    if (desiredPage === "points") togglePointsFields();

    if (desiredPage === "attendance") {
      await loadAttendance();
    } else if (desiredPage === "homework") {
      await loadHomeworkAdmin();
      if (authAttempt !== workspaceAuthAttempt) return;
      applyWorkspaceFields(restoredPageFields, $(desiredPage));
    } else if (desiredPage === "lessonContent") {
      await loadLessonContentAdmin();
      if (authAttempt !== workspaceAuthAttempt) return;
      applyWorkspaceFields(restoredPageFields, $(desiredPage));
      restoreLessonOcrDraftUI();
    }

    if (authAttempt !== workspaceAuthAttempt || !pageIsAvailable(desiredPage)) return;
    restoreWorkspaceDialog(draft?.dialog, desiredPage);
    restoreWorkspaceScroll(desiredPage, draft);
  } finally {
    workspaceRestoreInProgress = false;
  }
}

function restoreParentWorkspace() {
  const draft = readWorkspaceDraft();
  const children = parentDashboardData.children || [];
  const savedChildId = draft?.pageFields?.parentChildSelect?.value;
  const selectedChild = children.find(
    child => String(child.id) === String(savedChildId)
  ) || children[0];

  workspaceRestoreInProgress = true;

  try {
    if ($("parentChildSelect") && selectedChild) {
      $("parentChildSelect").value = String(selectedChild.id);
    }
    renderParentChild(selectedChild?.id);
    restoreWorkspaceScroll("parentPortal", draft);
  } finally {
    workspaceRestoreInProgress = false;
  }
}

let parentDashboardData = {
  children: []
};
let parentHomeworkAssignments = [];
let parentLessonContents = [];
let parentHomeworkLoading = false;
let parentLessonContentLoading = false;
let parentHomeworkStudentId = "";
let parentLessonContentStudentId = "";
let parentHomeworkError = "";
let parentLessonContentError = "";
let parentSessionDetailsDate = "";
let parentSessionDetailsId = "";
let parentSessionDetailsChildId = "";

async function stopParentScheduleRealtime() {
  try {
    const supabase = await getSupabase();

    const parentChannels = supabase
      .getChannels()
      .filter(channel =>
        String(channel.topic || "")
          .startsWith("realtime:parent-schedule:")
      );

    for (const channel of parentChannels) {
      await supabase.removeChannel(channel);
    }
  } catch (error) {
    console.error(
      "Parent schedule realtime cleanup error:",
      error
    );
  } finally {
    parentScheduleChannel = null;
    parentScheduleTopic = "";
    parentScheduleChildId = "";
  }
}
async function ensureParentScheduleRealtime(childId, groupId) {
  if (!childId || !groupId) {
    await stopParentScheduleRealtime();
    return;
  }

  const topic = `parent-schedule:${groupId}`;

  if (
    parentScheduleChannel &&
    parentScheduleTopic === topic &&
    String(parentScheduleChildId) === String(childId)
  ) {
    return;
  }

  await stopParentScheduleRealtime();

  const supabase = await getSupabase();

  await supabase.realtime.setAuth();
if ($("parentPortal")?.classList.contains("hidden")) {
  return;
}
  const selectedChildId =
    $("parentChildSelect")?.value || childId;

  if (String(selectedChildId) !== String(childId)) {
    return;
  }

  const channel = supabase
    .channel(topic, {
      config: {
        private: true
      }
    })
    .on(
      "broadcast",
      {
        event: "schedule_changed"
      },
      () => {
        const currentChildId =
          $("parentChildSelect")?.value || childId;

        if (
          String(currentChildId) === String(childId)
        ) {
          loadParentChildSchedule(childId);
        }
      }
    )
    .subscribe((status, error) => {
      if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT"
      ) {
        console.error(
          "Parent schedule realtime error:",
          status,
          error
        );
      }
    });

  parentScheduleChannel = channel;
  parentScheduleTopic = topic;
  parentScheduleChildId = childId;
}
function parentAttendanceLabel(status, details = []) {
  const veryLate = Array.isArray(details) && details.some(detail => {
    const reason = String(
      detail?.reason || detail?.reason_key || detail?.reason_label || ""
    ).toLowerCase().replace(/[\s_-]+/g, "");
    return reason === "verylate" || reason === "متأخرجدًا" || reason === "متأخرجدا";
  });

  if (status === "late" && veryLate) {
    return "متأخر جدًا";
  }

  return {
    present: "حاضر",
    late: "متأخر",
    absent: "غائب",
    excused: "غائب بعذر"
  }[status] || "غير مسجل";
}

function hasPackagePaymentMarker(details = []) {
  return Array.isArray(details) && details.some(detail =>
    String(detail?.reason || "") === "package_payment"
  );
}

function parentPaymentLabel(status, details = []) {
  if (hasPackagePaymentMarker(details)) {
    return "مدفوعة من الباقة";
  }

  return {
    paid: "تم الدفع",
    due: "مؤجل",
    free: "حصة مجانية"
  }[status] || "غير محدد";
}

function isPackageFeatureMissing(error) {
  const message = String(error?.message || "");
  return (
    error?.code === "PGRST202" ||
    error?.code === "42883" ||
    message.includes("get_student_session_package_balances") ||
    message.includes("get_session_package_settings") ||
    message.includes("set_academy_billing_settings") ||
    message.includes("purchase_student_session_package_custom")
  );
}

function warnPackageFeatureOnce(error) {
  if (packageFeatureWarningShown) return;
  packageFeatureWarningShown = true;
  console.warn("Session package feature is not ready:", error);
}

async function fetchStudentPackageBalances(studentIds = []) {
  const ids = [...new Set(
    (studentIds || []).filter(Boolean).map(String)
  )];

  if (!ids.length) return [];

  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc(
    "get_student_session_package_balances",
    { p_student_ids: ids }
  );

  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

function applyPackageBalances(targetStudents, balances) {
  const balanceByStudent = new Map(
    (balances || []).map(item => [
      String(item.student_id),
      item
    ])
  );

  (targetStudents || []).forEach(student => {
    const balance = balanceByStudent.get(String(student.id));
    student.packageSessions = Number(
      balance?.remaining_sessions || 0
    );
    student.packageFirstValidDate =
      balance?.first_valid_date || "";
    student.packageFirstPurchasedAt =
      balance?.first_purchased_at || "";
    student.packageWasDepleted = balance?.has_depleted_package === true;
  });
}

async function loadStudentSessionPackageBalances(startupAttempt) {
  const targets = students;
  const isCurrent = () => startupAttempt === undefined || startupAttempt === workspaceAuthAttempt;
  try {
    const balances = await fetchStudentPackageBalances(targets.map(student => student.id));
    if (isCurrent()) applyPackageBalances(targets, balances);
  } catch (error) {
    if (!isCurrent()) return;
    targets.forEach(student => {
      student.packageSessions = Number(student.packageSessions || 0);
      student.packageFirstValidDate =
        student.packageFirstValidDate || "";
      student.packageFirstPurchasedAt =
        student.packageFirstPurchasedAt || "";
    });

    if (isPackageFeatureMissing(error)) {
      warnPackageFeatureOnce(error);
      return;
    }

    console.error("Package balances load error:", error);
  }
}

async function loadSessionPackageSettings(startupAttempt) {
  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc(
      "get_session_package_settings"
    );

    if (startupAttempt !== undefined && startupAttempt !== workspaceAuthAttempt) return;
    if (error) throw error;

    defaultPackageSessions = Math.max(
      1,
      Number(data?.default_package_sessions || 8)
    );

    if ($("defaultPackageSessions")) {
      $("defaultPackageSessions").value =
        String(defaultPackageSessions);
    }


    syncStagePriceInputs();
    updateSessionPackageSummary();
  } catch (error) {
    if (isPackageFeatureMissing(error)) {
      warnPackageFeatureOnce(error);
      return;
    }

    console.error("Package settings load error:", error);
  }
}

function syncStagePriceInputs() {
  [
    ["primary", "primaryPrice"],
    ["prep", "prepPrice"],
    ["secondary", "secondaryPrice"]
  ].forEach(([stage, inputId]) => {
    const stageGroup = groups.find(
      group => group.stage === stage && Number(group.price || 0) > 0
    );

    if (stageGroup && $(inputId)) {
      $(inputId).value = String(Number(stageGroup.price));
    }
  });
}

function studentPackageEligibleForDate(student, sessionDate) {
  if (Number(student?.packageSessions || 0) <= 0) return false;

  const firstValidDate =
    String(student?.packageFirstValidDate || "");
  const selectedDate = String(sessionDate || "");

  if (!firstValidDate) return true;
  if (firstValidDate < selectedDate) return true;
  if (firstValidDate > selectedDate) return false;

  const purchasedAt = new Date(
    student?.packageFirstPurchasedAt || ""
  );
  const group = groupById(student?.group);
  const startTime = normalizeSessionStartTime(
    groupSessionStartTime(group, selectedDate)
  );

  if (
    Number.isNaN(purchasedAt.getTime()) ||
    !startTime ||
    !selectedDate
  ) {
    return true;
  }

  const sessionEnd = new Date(
    `${selectedDate}T${startTime}`
  );
  sessionEnd.setHours(sessionEnd.getHours() + 1);

  return purchasedAt < sessionEnd;
}

function normalizeSessionStartTime(value) {
  const text = String(value || "").trim();

  const timeMatch = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (timeMatch) {
    const hour = Number(timeMatch[1]);
    const minute = Number(timeMatch[2]);
    const second = Number(timeMatch[3] || 0);

    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59) {
      return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;
    }
  }

  const hourMatch = text.match(/\d{1,2}/);
  if (!hourMatch) return null;

  let hour = Number(hourMatch[0]);
  const isPm = /مساء|م\b|pm/i.test(text);
  const isAm = /صباح|ص\b|am/i.test(text);

  if (isPm && hour < 12) hour += 12;
  if (isAm && hour === 12) hour = 0;

  if (hour < 0 || hour > 23) return null;

  return `${String(hour).padStart(2, "0")}:00:00`;
}

async function findSessionForGroupDate(supabase, groupId, sessionDate, startTime, selectColumns = "id, status, start_time") {
  if (startTime) {
    const exactQuery = await supabase
      .from("sessions")
      .select(selectColumns)
      .eq("group_id", groupId)
      .eq("session_date", sessionDate)
      .eq("start_time", startTime)
      .maybeSingle();

    if (exactQuery.error) {
      throw exactQuery.error;
    }

    if (exactQuery.data) {
      return { session: exactQuery.data, usedLegacyTimeFallback: false };
    }

  }

  const dateQuery = await supabase
    .from("sessions")
    .select(selectColumns)
    .eq("group_id", groupId)
    .eq("session_date", sessionDate);

  if (dateQuery.error) {
    throw dateQuery.error;
  }

  const dateSessions = dateQuery.data || [];

  if (dateSessions.length === 1) {
    console.warn(
      "Using legacy session time fallback:",
      dateSessions[0]?.start_time,
      "expected:",
      startTime
    );

    return {
      session: dateSessions[0],
      usedLegacyTimeFallback: true
    };
  }

  if (dateSessions.length > 1) {
    const error = new Error(
      "يوجد أكثر من تسجيل لنفس المجموعة في هذا التاريخ ولا يمكن اختيار الحصة بأمان"
    );
    error.code = "AMBIGUOUS_SESSION_DATE";
    throw error;
  }

  return { session: null, usedLegacyTimeFallback: false };
}

function parentPointReasonLabel(value) {
  const raw = String(value || "نقاط").trim();
  const key = raw.toLowerCase().replace(/[\s_-]+/g, "");

  const labels = {
    attendance: "الحضور",
    attendancepoints: "الحضور",
    present: "الحضور",
    absence: "الغياب",
    absent: "الغياب",
    late: "التأخير",
    verylate: "متأخر جدًا",
    delay: "التأخير",
    homework: "الواجب",
    homeworkdone: "الواجب",
    writtenrecitation: "التسميع التحريري",
    oralrecitation: "التسميع الشفوي",
    recitation: "التسميع",
    participation: "المشاركة",
    classparticipation: "المشاركة",
    activity: "النشاط",
    exam: "الامتحان",
    test: "الاختبار",
    quiz: "الاختبار",
    behavior: "السلوك",
    conduct: "السلوك",
    other: "سبب آخر",
    bonus: "نقاط إضافية",
    extra: "نقاط إضافية",
    extrapoints: "نقاط إضافية",
    penalty: "خصم نقاط",
    deduction: "خصم نقاط",
    manual: "نقاط",
    session: "نقاط الحصة",
    sessionpoints: "نقاط الحصة"
  };

  return labels[key] || raw;
}

function parentFormatDate(dateValue) {
  if (!dateValue) return "";

  return new Date(
    `${dateValue}T00:00:00`
  ).toLocaleDateString("ar-EG", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric"
  });
}

function selectedParentChild() {
  const children = parentDashboardData.children || [];
  const selectedId = $("parentChildSelect")?.value || "";

  return children.find(child =>
    String(child.id) === String(selectedId)
  ) || children[0] || null;
}

function selectedParentSession(sessionDate, sessionId = "") {
  const child = selectedParentChild();
  const sessions = Array.isArray(child?.sessions)
    ? child.sessions
    : [];

  return sessions.find(session =>
    sessionId ? String(session.session_id || "") === sessionId : String(session.session_date || "") === String(sessionDate || "")
  ) || null;
}

function parentSessionDetailsSummaryMarkup(session) {
  const pointDetails = Array.isArray(session?.points_details)
    ? session.points_details
    : [];

  return `
    <div>
      <span>الحضور</span>
      <strong>${escapeHtml(parentAttendanceLabel(
        session?.attendance_status,
        pointDetails
      ))}</strong>
    </div>
    <div>
      <span>الدفع</span>
      <strong>${escapeHtml(parentPaymentLabel(
        session?.payment_status,
        pointDetails
      ))}</strong>
    </div>
    <div>
      <span>قيمة الحصة</span>
      <strong>${Number(session?.charge_amount || 0).toFixed(2)} جنيه</strong>
    </div>
    <div>
      <span>نقاط الحصة</span>
      <strong>${Number(session?.points_change || 0)} نقطة</strong>
    </div>
  `;
}

function renderParentSessionDetails() {
  const dialog = $("parentSessionDetailsDialog");
  const lessonList = $("parentSessionLessonContent");
  const homeworkList = $("parentSessionHomework");
  const child = selectedParentChild();

  if (
    !dialog ||
    !lessonList ||
    !homeworkList ||
    !child ||
    !parentSessionDetailsDate ||
    String(child.id) !== String(parentSessionDetailsChildId)
  ) {
    return;
  }

  const session = selectedParentSession(parentSessionDetailsDate, parentSessionDetailsId);
  if (!session) return;

  const lessons = parentLessonContents.filter(lesson =>
    String(lesson.lesson_date || "") === parentSessionDetailsDate &&
    (!session.group_id || !lesson.group_id || session.group_id === lesson.group_id)
  );
  const assignments = parentHomeworkAssignments.filter(assignment =>
    String(assignment.homework_date || "") === parentSessionDetailsDate &&
    (!child.group_id || !session.group_id || child.group_id === session.group_id)
  );
  const lessonIsLoading =
    parentLessonContentLoading &&
    String(parentLessonContentStudentId) === String(child.id);
  const homeworkIsLoading =
    parentHomeworkLoading &&
    String(parentHomeworkStudentId) === String(child.id);

  $("parentSessionDetailsTitle").textContent =
    [parentFormatDate(parentSessionDetailsDate), session.group_name].filter(Boolean).join(" · ");
  $("parentSessionDetailsStudent").textContent =
    [child.name, child.group_name].filter(Boolean).join(" — ");
  $("parentSessionDetailsSummary").innerHTML =
    parentSessionDetailsSummaryMarkup(session);

  lessonList.innerHTML = lessons.length
    ? lessons.map(lesson => parentLessonCardMarkup(lesson)).join("")
    : lessonIsLoading
      ? '<div class="lesson-today-empty">جاري تحميل محتوى الحصة...</div>'
      : parentLessonContentError
        ? `<div class="lesson-today-empty lesson-content-error">${escapeHtml(parentLessonContentError)}</div>`
        : '<div class="lesson-today-empty">لم يُضف محتوى لهذه الحصة بعد</div>';

  homeworkList.innerHTML = assignments.length
    ? assignments
        .map(assignment => parentHomeworkAssignmentMarkup(assignment))
        .join("")
    : homeworkIsLoading
      ? '<div class="homework-today-empty">جاري تحميل واجب الحصة...</div>'
      : parentHomeworkError
        ? `<div class="homework-today-empty lesson-content-error">${escapeHtml(parentHomeworkError)}</div>`
        : '<div class="homework-today-empty">لم يُضف واجب لهذه الحصة بعد</div>';

  activateLessonSpeechButtons(lessonList, lessons);
  activateParentHomeworkImageFallbacks(homeworkList);
}

function refreshOpenParentSessionDetails() {
  if ($("parentSessionDetailsDialog")?.open) {
    renderParentSessionDetails();
  }
}

function closeParentSessionDetails() {
  const dialog = $("parentSessionDetailsDialog");
  stopLessonSpeech();

  if (dialog?.open) {
    dialog.close();
    return;
  }

  parentSessionDetailsDate = "";
  parentSessionDetailsId = "";
  parentSessionDetailsChildId = "";
}

function openParentSessionDetails(sessionDate, sessionId = "") {
  const child = selectedParentChild();
  const session = selectedParentSession(sessionDate, sessionId);
  const dialog = $("parentSessionDetailsDialog");

  if (!child || !session || !dialog) {
    showToast("تعذر فتح تفاصيل هذه الحصة");
    return;
  }

  parentSessionDetailsDate = String(sessionDate || "");
  parentSessionDetailsId = sessionId;
  parentSessionDetailsChildId = String(child.id || "");
  renderParentSessionDetails();

  if (!dialog.open) dialog.showModal();
  keepAcademyBackInside();

  loadParentHomework(child.id);
  loadParentLessonContent(child.id);
}

function activateParentSessionCards() {
  $("parentSessionsList")
    ?.querySelectorAll("[data-parent-session-date]")
    .forEach(card => {
      card.addEventListener("click", () => {
        openParentSessionDetails(card.dataset.parentSessionDate, card.dataset.parentSessionId || "");
      });
    });
}

async function loadParentChildSchedule(childId) {
  const list = $("parentScheduleList");
  const sessionVersion = parentScheduleSessionVersion;
  if (!list || !childId) return;

  const loadingItem = document.createElement("div");
  loadingItem.className = "list-item";
  loadingItem.textContent = "جاري تحميل الجدول...";
  list.replaceChildren(loadingItem);

  try {
    const supabase = await getSupabase();

    const { data, error } = await supabase.rpc(
      "get_parent_child_schedule",
      { p_child_id: childId }
    );

    if (error) throw error;
    if (sessionVersion !== parentScheduleSessionVersion) {
  return;
}
if (data?.group_id) {
  await ensureParentScheduleRealtime(
    childId,
    data.group_id
  );
} else {
  await stopParentScheduleRealtime();
}
    const schedules = Array.isArray(data?.schedules)
      ? data.schedules
      : [];

    if (!schedules.length) {
      const emptyItem = document.createElement("div");
      emptyItem.className = "list-item";
      emptyItem.textContent = "لا توجد مواعيد مسجلة حاليًا";
      list.replaceChildren(emptyItem);
      return;
    }

    const items = schedules.map((schedule) => {
      const item = document.createElement("div");
      item.className = "list-item";

      const day = document.createElement("strong");
      day.textContent = [schedule.day_name, schedule.session_date, schedule.group_name].filter(Boolean).join(" · ");

      const time = document.createElement("span");
const rawTime = String(schedule.start_time || "");
const [hourText, minute = "00"] = rawTime.split(":");
const hour = Number(hourText);
const period = hour >= 12 ? "م" : "ص";
const hour12 = hour % 12 || 12;
time.textContent = `${hour12}:${minute} ${period}`;
      item.append(day, time);
      return item;
    });

    list.replaceChildren(...items);
  } catch (error) {
    console.error("Parent schedule load error:", error);

    const errorItem = document.createElement("div");
    errorItem.className = "list-item";
    errorItem.textContent = "تعذر تحميل جدول الحصص";
    list.replaceChildren(errorItem);
  }
}
function renderParentChild(childId, options = {}) {
  const reloadResources = options.reloadResources !== false;
  const children =
    parentDashboardData.children || [];

  const child =
    children.find(
      item => String(item.id) === String(childId)
    ) || children[0];

  if (reloadResources) {
    closeParentSessionDetails();
    parentHomeworkAssignments = [];
    parentLessonContents = [];
    parentHomeworkLoading = false;
    parentLessonContentLoading = false;
    parentHomeworkStudentId = child ? String(child.id) : "";
    parentLessonContentStudentId = child ? String(child.id) : "";
    parentHomeworkError = "";
    parentLessonContentError = "";
  }

  if (!child) {
    parentMilestoneRenderVersion++;
    document.getElementById("parentMilestoneRewards")?.replaceChildren();
    $("parentChildName").textContent =
      "لا يوجد طلاب مرتبطون بهذا الحساب";

    if ($("parentPackageSessions")) {
      $("parentPackageSessions").textContent = "0";
    }

    $("parentSessionsList").innerHTML = `
      <div class="list-item">
        لا توجد بيانات متاحة
      </div>
    `;

    if ($("parentLessonContentList")) {
      $("parentLessonContentList").innerHTML = `
        <div class="list-item">لا يوجد محتوى متاح</div>
      `;
    }

    return;
  }
if (reloadResources) {
  loadParentChildSchedule(child.id);
  loadParentHomework(child.id);
  loadParentLessonContent(child.id);
}
  $("parentChildName").textContent =
    child.name || "الطالب";

  $("parentChildGroup").textContent =
    [child.group_name, child.grade]
      .filter(Boolean)
      .join(" — ");

  $("parentPoints").textContent =
    Number(child.points || 0);
  renderParentMilestoneRewards(child);

  $("parentGradeRank").textContent =
    child.grade_rank
      ? `رقم ${child.grade_rank}`
      : "-";

  $("parentOverallRank").textContent =
    child.overall_rank
      ? `رقم ${child.overall_rank}`
      : "-";

  $("parentDueAmount").textContent =
    `${Number(child.due_amount || 0).toFixed(2)} جنيه`;

  $("parentDueSessions").textContent =
    Number(child.due_sessions || 0);

  if ($("parentPackageSessions")) {
    $("parentPackageSessions").textContent =
      Number(child.packageSessions || 0);
  }

  const pointHistory = Array.isArray(child.point_history)
    ? child.point_history
    : [];

  const pointHistoryList = $("parentPointHistoryList");
  if (pointHistoryList) {
    pointHistoryList.innerHTML = pointHistory.length
      ? pointHistory.map(item => {
          const value = Number(item.points || 0);
          const reason = parentPointReasonLabel(
            item.reason_text || item.reason_type || "نقاط"
          );
          const dateText = item.created_at
            ? new Date(item.created_at).toLocaleString("ar-EG")
            : "";

          return `
            <div class="list-item">
              <div>
                <strong>${value > 0 ? "+" : ""}${value} نقطة — ${escapeHtml(reason)}</strong>
                ${dateText ? `<span>${escapeHtml(dateText)}</span>` : ""}
              </div>
            </div>
          `;
        }).join("")
      : `<div class="list-item">لا توجد حركات نقاط إضافية</div>`;
  }

  const sessions =
    Array.isArray(child.sessions)
      ? child.sessions
      : [];

  $("parentSessionsList").innerHTML =
    sessions.length
      ? sessions.map(session => {
          const pointDetails =
            Array.isArray(session.points_details)
              ? session.points_details
              : [];

          const visiblePointDetails = pointDetails.filter(
            detail =>
              String(detail?.reason || "") !== "package_payment"
          );

          const pointReasons =
            visiblePointDetails.length
              ? visiblePointDetails
                  .map(detail => {
                    const value = Number(
                      detail.value ??
                      detail.points ??
                      0
                    );

  const rawReason = String(
    detail.reason_label ||
    detail.reason_text ||
    detail.reason ||
    detail.label ||
    "نقاط الحصة"
  ).trim();

  const reason = parentPointReasonLabel(rawReason);

                    return `
                      <div>
                        ${value > 0 ? "+" : ""}
                        ${value} نقطة — ${escapeHtml(reason)}
                      </div>
                    `;
                  })
                  .join("")
              : `
                  <div>
                    لا توجد تفاصيل نقاط
                  </div>
                `;

          return `
            <button
              type="button"
              class="list-item parent-session-card"
              data-parent-session-id="${escapeHtml(session.session_id || "")}"
              data-parent-session-date="${escapeHtml(session.session_date)}"
              aria-label="عرض واجب ومحتوى حصة ${escapeHtml(
                parentFormatDate(session.session_date)
              )}"
            >
              <div>
                <strong>
                  ${parentFormatDate(
                    session.session_date
                  )}
                </strong>

                ${session.group_name ? `<span>${escapeHtml(session.group_name)} · ${escapeHtml(scheduleFormatTime(session.start_time))}</span>` : ""}
                <span>
                  الحضور:
                  ${parentAttendanceLabel(
                    session.attendance_status,
                    pointDetails
                  )}
                </span>

                <span>
                  الدفع:
                  ${parentPaymentLabel(
                    session.payment_status,
                    pointDetails
                  )}
                </span>

                <span>
                  قيمة الحصة:
                  ${Number(
                    session.charge_amount || 0
                  ).toFixed(2)}
                  جنيه
                </span>

                <span>
                  نقاط الحصة:
                  ${Number(
                    session.points_change || 0
                  )}
                </span>

                <div class="parent-point-reasons">
                  ${pointReasons}
                </div>

                ${
                  session.notes
                    ? `
                        <span>
                          ملاحظات: ${escapeHtml(session.notes)}
                        </span>
                      `
                    : ""
                }
              </div>
              <div class="parent-session-open-hint" aria-hidden="true">
                <span>عرض واجب ومحتوى الحصة</span>
                <strong>←</strong>
              </div>
            </button>
          `;
        }).join("")
      : `
          <div class="list-item">
            لا توجد حصص مسجلة لهذا الطالب
          </div>
        `;

  activateParentSessionCards();
}

async function openParentPortal(profile) {
  const supabase =
    await getSupabase();

  const {
    data,
    error
  } = await supabase.rpc(
    "get_parent_dashboard"
  );

  if (error) {
    throw error;
  }

  parentDashboardData =
    data || { children: [] };

  const children =
    parentDashboardData.children || [];

  try {
    const balances = await fetchStudentPackageBalances(
      children.map(child => child.id)
    );
    applyPackageBalances(children, balances);
  } catch (packageError) {
    if (isPackageFeatureMissing(packageError)) {
      warnPackageFeatureOnce(packageError);
    } else {
      console.error(
        "Parent package balance load error:",
        packageError
      );
    }
  }

  $("loginScreen")
    .classList.add("hidden");

  $("appShell")
    .classList.add("hidden");

  $("parentPortal")
    .classList.remove("hidden");

  $("parentWelcomeName").textContent =
    `مرحبًا ${profile.full_name || ""}`;

  const childSelect =
    $("parentChildSelect");

  childSelect.innerHTML =
    children.map(child => `
      <option value="${child.id}">
        ${child.name}
      </option>
    `).join("");

  $("parentChildSelectWrap")
    .classList.toggle(
      "hidden",
      children.length <= 1
    );

  restoreParentWorkspace();
  // The parent dashboard is now ready; handle a milestone link after login.
  openMilestoneFromNotification();
}


async function refreshParentDashboardLive(options = {}) {
  if (
    parentDashboardLiveSyncBusy ||
    document.hidden ||
    currentAppRole !== "parent" ||
    $("parentPortal")?.classList.contains("hidden")
  ) {
    return false;
  }

  parentDashboardLiveSyncBusy = true;

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc("get_parent_dashboard");
    if (error) throw error;

    const selectedId = $("parentChildSelect")?.value || "";
    parentDashboardData = data || { children: [] };
    const children = parentDashboardData.children || [];

    try {
      const balances = await fetchStudentPackageBalances(
        children.map(child => child.id)
      );
      applyPackageBalances(children, balances);
    } catch (packageError) {
      if (!isPackageFeatureMissing(packageError)) {
        console.warn("Parent live package refresh error:", packageError);
      }
    }

    const childSelect = $("parentChildSelect");
    if (childSelect) {
      childSelect.innerHTML = children.map(child => `
        <option value="${child.id}">${child.name}</option>
      `).join("");

      const nextId = children.some(child =>
        String(child.id) === String(selectedId)
      )
        ? selectedId
        : String(children[0]?.id || "");

      if (nextId) childSelect.value = nextId;
      $("parentChildSelectWrap")?.classList.toggle(
        "hidden",
        children.length <= 1
      );

      renderParentChild(nextId, { reloadResources: false });
      refreshOpenParentSessionDetails();

      if (options.reloadResources === true && nextId) {
        await Promise.allSettled([
          loadParentHomework(nextId),
          loadParentLessonContent(nextId)
        ]);
      }
    }

    return true;
  } catch (error) {
    console.warn("Parent dashboard live refresh error:", error);
    return false;
  } finally {
    parentDashboardLiveSyncBusy = false;
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding =
    "=".repeat((4 - base64String.length % 4) % 4);

  const base64 =
    (base64String + padding)
      .replace(/-/g, "+")
      .replace(/_/g, "/");

  const rawData = window.atob(base64);

  return Uint8Array.from(
    [...rawData].map(char => char.charCodeAt(0))
  );
}

async function enableParentNotifications() {
  try {
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      showToast("هذا الجهاز لا يدعم الإشعارات");
      return;
    }

    const permission =
      await Notification.requestPermission();

    if (permission !== "granted") {
      showToast("لم يتم السماح بالإشعارات");
      return;
    }

    const registration =
      await navigator.serviceWorker.ready;

    let subscription =
      await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription =
        await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey:
            urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });
    }

    const supabase = await getSupabase();

    const {
      data: { user }
    } = await supabase.auth.getUser();

    if (!user) {
      throw new Error("لم يتم العثور على حساب ولي الأمر");
    }

    const { error } = await supabase
      .from("push_subscriptions")
      .upsert(
        {
          user_id: user.id,
          endpoint: subscription.endpoint,
          subscription: subscription.toJSON(),
          updated_at: new Date().toISOString()
        },
        {
          onConflict: "endpoint"
        }
      );

    if (error) {
      throw error;
    }

    showToast("تم تفعيل الإشعارات بنجاح 🔔");

  } catch (error) {
    console.error(
      "Enable notifications error:",
      error
    );

    showToast(
      error?.message || "تعذر تفعيل الإشعارات"
    );
  }
}

const WORKSPACE_STARTUP_TIMEOUT_MS = 15000;

async function readWorkspaceStartup(request, stage) {
  const status = $("loginProgress");
  if (status) status.textContent = stage;
  let timeout;
  try {
    return await Promise.race([
      Promise.resolve(request),
      new Promise((_, reject) => {
        timeout = window.setTimeout(() => reject(new Error(
          navigator.onLine
            ? "اتأخر الرد أثناء فتح الحساب. اضغط تسجيل الدخول للمحاولة مرة تانية."
            : "الاتصال بالإنترنت مقطوع. جرّب تسجيل الدخول بعد رجوعه."
        )), WORKSPACE_STARTUP_TIMEOUT_MS);
      })
    ]);
  } finally {
    window.clearTimeout(timeout);
  }
}

function workspaceStartupError(error) {
  if (error?.code === "session_not_found" || error?.code === "refresh_token_not_found" ||
      error?.name === "AuthSessionMissingError" || error?.status === 401) {
    return "جلسة الدخول انتهت. سجل الدخول برقم الحساب وكلمة المرور.";
  }
  return error?.message || "تعذر فتح الحساب. حاول تسجيل الدخول مرة تانية.";
}

async function login() {
  const loginValue =
    $("loginPhone").value.trim().toLowerCase();

  const password =
    $("loginPassword").value;

  if (!loginValue || !password) {
    showToast(
      "أدخل رقم الهاتف أو البريد وكلمة المرور"
    );
    return;
  }

  const loginButton = $("loginBtn");
  if (loginButton.disabled) return;
  loginButton.disabled = true;
  const authAttempt = ++workspaceAuthAttempt;
  lockAdminWorkspace();

  const emailCandidates = loginValue.includes("@")
  ? [loginValue]
  : [
      `${loginValue}@efacademy.local`,
      `${loginValue}@example.com`
    ];

try {
  const supabase = await readWorkspaceStartup(getSupabase(), "جارٍ الاتصال بالخادم…");
  if (authAttempt !== workspaceAuthAttempt) return;

  let data = null;
  let lastError = null;

  for (const email of emailCandidates) {
    const result = await readWorkspaceStartup(
      supabase.auth.signInWithPassword({ email, password }),
      "جارٍ تسجيل الدخول…"
    );

    if (!result.error) {
      data = result.data;
      lastError = null;
      break;
    }

    lastError = result.error;
  }

  if (!data?.user) {
    throw lastError ||
      new Error("تعذر تسجيل الدخول");
  }

    const {
      data: profile,
      error: profileError
    } = await readWorkspaceStartup(supabase.from("user_profiles")
      .select("full_name, role, is_active").eq("id", data.user.id).single(),
      "جارٍ التحقق من الحساب…");

    if (authAttempt !== workspaceAuthAttempt) return;
    if (profileError || !profile) throw profileError || new Error("تعذر تحميل الحساب");

    if (!profile.is_active) {
  await supabase.auth.signOut({ scope: "local" });

  showToast(
    "هذا الحساب غير مصرح له بالدخول"
  );

  return;
}

currentAppRole = profile.role;
currentAuthenticatedUserId = data.user.id;

if (profile.role === "screen") {
  await openScreenBoard(profile);
  return;
}

if (profile.role === "parent") {
  await openParentPortal(profile);
  return;
}

const allowedRoles = [
  "owner",
  "manager"
];

if (!allowedRoles.includes(profile.role)) {
  await supabase.auth.signOut({ scope: "local" });
  currentAppRole = "";
  currentAuthenticatedUserId = "";

  showToast(
    "هذا الحساب غير مصرح له بالدخول"
  );

  return;
}

    await openAdminWorkspace(profile, data.user.id, authAttempt);
  } catch (error) {
    if (authAttempt !== workspaceAuthAttempt) return;
    ++workspaceAuthAttempt;
    lockAdminWorkspace();
    $("loginScreen")?.classList.remove("hidden");
    console.error(error);
    const message = workspaceStartupError(error);
    if ($("loginProgress")) $("loginProgress").textContent = message;
    showToast(message);
  } finally {
    loginButton.disabled = false;
    if (authAttempt === workspaceAuthAttempt && $("loginProgress")) $("loginProgress").textContent = "";
  }
}

function showParentSignup() {
  const loginBox = $("loginFormBox");
  const signupBox = $("parentSignupBox");

  if (loginBox) {
    loginBox.hidden = true;
  }

  if (signupBox) {
    signupBox.hidden = false;
  }
}

function hideParentSignup() {
  const loginBox = $("loginFormBox");
  const signupBox = $("parentSignupBox");

  if (signupBox) {
    signupBox.hidden = true;
  }

  if (loginBox) {
    loginBox.hidden = false;
  }
}

async function createParentAccount() {
  let phone =
    $("parentSignupPhone")?.value
      .trim()
      .replace(/\D/g, "") || "";

  const password =
    $("parentSignupPassword")?.value || "";

  const passwordConfirm =
    $("parentSignupPasswordConfirm")?.value || "";

  // لو الرقم مكتوب بصيغة 20xxxxxxxxxx
  if (
    phone.startsWith("20") &&
    phone.length === 12
  ) {
    phone = "0" + phone.slice(2);
  }

  if (!/^01[0125]\d{8}$/.test(phone)) {
    showToast("أدخل رقم هاتف مصري صحيح");
    return;
  }

  if (password.length < 6) {
    showToast(
      "كلمة المرور يجب أن تكون 6 أحرف على الأقل"
    );
    return;
  }

  if (password !== passwordConfirm) {
    showToast("كلمتا المرور غير متطابقتين");
    return;
  }

    const email =
  `${phone}@example.com`;

  const signupBtn =
    $("parentSignupBtn");

  if (signupBtn) {
    signupBtn.disabled = true;
    signupBtn.textContent =
      "جارٍ إنشاء الحساب...";
  }

  try {
    const supabase =
      await getSupabase();

    const { data, error } =
      await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            signup_type: "parent",
            phone,
            full_name: "ولي أمر"
          }
        }
      });

    if (error) {
      throw error;
    }

    // لو Supabase سجل دخوله تلقائيًا
    // نخرجه علشان يدخل من شاشة الدخول بنفسه
    if (data?.session) {
      await supabase.auth.signOut({ scope: "local" });
    }

    $("loginPhone").value = phone;
    $("loginPassword").value = "";

    $("parentSignupPhone").value = "";
    $("parentSignupPassword").value = "";
    $("parentSignupPasswordConfirm").value = "";

    hideParentSignup();

    showToast(
      "تم إنشاء الحساب بنجاح، يمكنك تسجيل الدخول الآن"
    );

  } catch (error) {
    console.error(
      "Parent signup error:",
      error
    );

    let message =
      error.message ||
      "تعذر إنشاء الحساب";

    if (
      message
        .toLowerCase()
        .includes("already registered")
    ) {
      message =
        "يوجد حساب مسجل بالفعل بهذا الرقم";
    }

    showToast(message);

  } finally {
    if (signupBtn) {
      signupBtn.disabled = false;
      signupBtn.textContent =
        "إنشاء الحساب";
    }
  }
}

async function checkSession() {
  const authAttempt = ++workspaceAuthAttempt;
  lockAdminWorkspace();
  try {
    const supabase = await readWorkspaceStartup(getSupabase(), "جارٍ الاتصال بالخادم…");
    if (authAttempt !== workspaceAuthAttempt) return;

    const {
      data,
      error
    } = await readWorkspaceStartup(supabase.auth.getSession(), "جارٍ التحقق من جلسة الدخول…");
    const session = data?.session;

    if (authAttempt !== workspaceAuthAttempt) return;
    if (error) throw error;

    if (!session) {
      $("appShell")?.classList.add("hidden");
      $("parentPortal")?.classList.add("hidden");
      $("loginScreen")?.classList.remove("hidden");
      return;
    }

    const {
      data: profile,
      error: profileError
    } = await readWorkspaceStartup(supabase.from("user_profiles")
      .select("full_name, role, is_active").eq("id", session.user.id).single(),
      "جارٍ التحقق من الحساب…");

    if (authAttempt !== workspaceAuthAttempt) return;
    if (profileError || !profile) throw profileError || new Error("تعذر تحميل الحساب");

    if (!profile.is_active) {
      await supabase.auth.signOut({ scope: "local" });

      $("appShell")?.classList.add("hidden");
      $("parentPortal")?.classList.add("hidden");
      $("loginScreen")?.classList.remove("hidden");

      showToast("هذا الحساب غير مصرح له بالدخول");
      return;
    }

    currentAppRole = profile.role;
    currentAuthenticatedUserId = session.user.id;

    if (profile.role === "screen") {
      await openScreenBoard(profile);
      return;
    }

    if (profile.role === "parent") {
      $("appShell")?.classList.add("hidden");
      $("loginScreen")?.classList.add("hidden");

      await openParentPortal(profile);
      return;
    }

    const allowedRoles = [
      "owner",
      "manager"
    ];

    if (!allowedRoles.includes(profile.role)) {
      await supabase.auth.signOut({ scope: "local" });
      currentAppRole = "";
      currentAuthenticatedUserId = "";

      $("appShell")?.classList.add("hidden");
      $("parentPortal")?.classList.add("hidden");
      $("loginScreen")?.classList.remove("hidden");

      showToast("هذا الحساب غير مصرح له بالدخول");
      return;
    }

    await openAdminWorkspace(profile, session.user.id, authAttempt);
  } catch (error) {
    if (authAttempt !== workspaceAuthAttempt) return;
    ++workspaceAuthAttempt;
    console.error("Session check error:", error);
    lockAdminWorkspace();
    $("parentPortal")?.classList.add("hidden");
    $("loginScreen")?.classList.remove("hidden");
    const message = workspaceStartupError(error);
    if ($("loginProgress")) $("loginProgress").textContent = message;
    showToast(message);
  } finally {
    if (authAttempt === workspaceAuthAttempt && $("loginProgress")) $("loginProgress").textContent = "";
  }
}

async function logout() {
  parentMilestoneRenderVersion++;
  document.getElementById("studentMilestoneCelebration")?.remove();
  saveWorkspaceDraftNow();
  ++workspaceAuthAttempt;
  lockAdminWorkspace();
  stopLessonSpeech();
  attendanceWorkspaceDirtyKeys.clear();
  currentAppRole = "";
  currentAuthenticatedUserId = "";
  attendanceAccountEditAllowed = false;
  managerHomeworkAllowed = false;
  managerLessonContentAllowed = false;
  managerPointsAccessOpen = false;
  document.body.classList.remove("screen-board-account");
  document.body.classList.remove("teacher-reader-fullscreen-active");
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  }
  parentScheduleSessionVersion += 1;
  $("appShell")?.classList.add("hidden");
  $("parentPortal")?.classList.add("hidden");
  $("loginScreen")?.classList.remove("hidden");

  if ($("loginPhone")) {
    $("loginPhone").value = "";
  }

  if ($("loginPassword")) {
    $("loginPassword").value = "";
    $("loginPassword").type = "password";
  }

  try {
    const supabase = await getSupabase();
    await stopParentScheduleRealtime();

    const { error } = await supabase.auth.signOut({ scope: "local" });

    if (error) throw error;

    showToast("تم تسجيل الخروج");
  } catch (error) {
    console.error("Logout error:", error);
    showToast("تم إغلاق الواجهة وتعذر إنهاء الجلسة");
  }
}

async function loadScreenBoardData() {
  const supabase = await getSupabase();
  const [{ data: groupsData, error: groupsError }, { data: studentsData, error: studentsError }] = await Promise.all([
    supabase
      .from("groups")
      .select("id, code, name, stage, grade, is_active, one_off_date")
      .eq("is_active", true)
      .order("stage", { ascending: true })
      .order("grade", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("students")
      .select("id, full_name, group_id, due_sessions_count, points_balance, groups!students_group_id_fkey(code), student_group_memberships(group_id,starts_on,ends_on)")
      .eq("is_active", true)
      .order("full_name", { ascending: true })
  ]);

  if (groupsError) throw groupsError;
  if (studentsError) throw studentsError;

  scheduleGroups = groupsData || [];
  groupSchedules = [];
  groups.length = 0;
  groups.push(...scheduleGroups.map(group => ({
    id: group.code,
    dbId: group.id,
    code: group.code,
    name: group.name,
    stage: group.stage,
    grade: group.grade,
    oneOffDate: group.one_off_date,
    days: [],
    schedules: [],
    time: "",
    price: 0
  })));

  students = (studentsData || []).map(student => ({
    id: student.id,
    name: student.full_name,
    group: student.groups?.code || "",
    memberships: student.student_group_memberships || [],
    points: Number(student.points_balance || 0),
    dueSessions: Number(student.due_sessions_count || 0),
    dueAmount: 0,
    present: 0,
    absent: 0,
    late: 0
  }));
}

async function openScreenBoard() {
  const authAttempt = workspaceAuthAttempt;
  try {
    await loadScreenBoardData();
    if (authAttempt !== workspaceAuthAttempt || currentAppRole !== "screen") return;
    workspaceAccessReady = true;
    document.body.classList.add("screen-board-account");
    $("parentPortal")?.classList.add("hidden");
    $("loginScreen")?.classList.add("hidden");
    $("appShell")?.classList.remove("hidden");
    navigate("teacherReader", { skipWorkspaceSave: true, skipPageLoad: true });
    await window.teacherReader?.activate?.();
  } catch (error) {
    if (authAttempt !== workspaceAuthAttempt) return;
    console.error("Screen board load error:", error);
    lockAdminWorkspace();
    $("loginScreen")?.classList.remove("hidden");
    showToast("تعذر تحميل بيانات السبورة");
  }
}

async function openAdminWorkspace(profile, userId, authAttempt) {
  const isCurrent = () => authAttempt === workspaceAuthAttempt &&
    currentAuthenticatedUserId === userId && currentAppRole === profile.role;

  let permissions = {};
  if (profile.role === "manager") {
    const supabase = await getSupabase();
    const { data, error } = await readWorkspaceStartup(supabase.from("manager_permissions")
      .select("permissions").eq("user_id", userId).maybeSingle(), "جارٍ التحقق من صلاحيات الموظف…");
    if (!isCurrent()) return;
    if (error || !data?.permissions) {
      throw new Error("تعذر تحميل صلاحيات الموظف. أعد تسجيل الدخول.");
    }
    permissions = data.permissions;
  }

  const [scheduleReady, studentsReady] = await readWorkspaceStartup(Promise.all([
    loadScheduleDataFromSupabase(authAttempt),
    loadStudentsFromSupabase(authAttempt)
  ]), "جارٍ تحميل المجموعات والطلاب…");
  if (!isCurrent()) return;
  if (!scheduleReady || !studentsReady) {
    throw new Error("تعذر تحميل المجموعات أو الطلاب. أعد المحاولة بعد التأكد من الاتصال.");
  }

  const isOwner = profile.role === "owner";
  attendanceAccountEditAllowed = isOwner || permissions.attendance_edit === true;
  managerHomeworkAllowed = isOwner || permissions.attendance_edit === true || permissions.points_edit === true;
  managerLessonContentAllowed = managerHomeworkAllowed;
  managerAllowedPages.clear();
  if (profile.role === "manager") {
    if (permissions.attendance_view === true) managerAllowedPages.add("attendance");
    if (permissions.students_view === true) managerAllowedPages.add("students");
    if (permissions.points_view === true) managerAllowedPages.add("points");
    if (permissions.schedule_view === true) managerAllowedPages.add("schedule");
    if (managerHomeworkAllowed) managerAllowedPages.add("homework");
    if (managerLessonContentAllowed) managerAllowedPages.add("lessonContent");
    if (permissions.attendance_edit === true || permissions.points_edit === true) managerAllowedPages.add("academyInbox");
  }

  workspaceAccessReady = true;
  const fallbackPage = workspaceHomePage();
  if (!pageIsAvailable(fallbackPage)) throw new Error("الحساب لا يملك صلاحية فتح أي صفحة");
  document.querySelectorAll("#navMenu [data-page]").forEach(button => {
    button.hidden = !pageIsAvailable(button.dataset.page);
  });

  const readOnlySchedule = !isOwner && permissions.schedule_edit !== true;
  $("schedule")?.classList.toggle("schedule-readonly", readOnlySchedule);
  const scheduleEditor = $("schedule")?.querySelector(".two-col")?.children[0];
  if (scheduleEditor) scheduleEditor.style.display = readOnlySchedule ? "none" : "";

  restoreOwnerPointsWorkspace();
  if (!isOwner && permissions.points_view === true) {
    renderManagerPointsWorkspace(permissions.points_edit === true);
  }

  $("parentPortal")?.classList.add("hidden");
  const restoration = restoreAdminWorkspace(fallbackPage);
  if (!isCurrent() || !pageIsAvailable(activeWorkspacePageId())) {
    await restoration;
    return;
  }
  $("loginScreen")?.classList.add("hidden");
  $("appShell")?.classList.remove("hidden");
  // The allowed page is already visible. Draft and page data can finish
  // loading without keeping the sign-in action busy.
  void restoration.catch(error => {
    if (!isCurrent()) return;
    console.error("Workspace restoration failed:", error);
    showToast("تعذر استرجاع الصفحة المحفوظة. افتحها من القائمة أو أعد تحميل المجموعة.");
  });
}

function restoreOwnerPointsWorkspace() {
  const managerWorkspace =
    $("managerPointsWorkspace");

  if (managerWorkspace) {
    managerWorkspace.remove();
  }

  const ownerLayout =
    $("points")?.querySelector(".two-col");

  if (ownerLayout) {
    ownerLayout.style.display = "";
  }
}
const managerPointsDrafts = {};
const managerStudentReasons = {};
let attendanceAccountEditAllowed = false;
let managerHomeworkAllowed = false;
let managerLessonContentAllowed = false;
let managerPointsActiveGroup = "";
let managerPointsActiveReason = "";
let managerPointsSaving = false;
let managerPointsAccessOpen = false;
let managerPointsAccessLoading = false;
let managerPointsAccessRequestId = 0;
const ATTENDANCE_LIVE_SYNC_INTERVAL_MS = 5000;
let attendanceObservedLocalDay = localDateISO();
let attendanceDateRolloverBusy = false;
let attendanceDateAutoFollowToday = true;
let managerPointsLiveSyncBusy = false;
let attendancePendingPointsLiveSyncBusy = false;
const STUDENT_SNAPSHOT_SYNC_INTERVAL_MS = 20000;
const PARENT_DASHBOARD_SYNC_INTERVAL_MS = 60000;
let studentSnapshotSyncBusy = false;
let parentDashboardLiveSyncBusy = false;
let attendanceMembershipRefreshNotified = false;
let homeworkSelectedFiles = [];
let parentHomeworkLoadVersion = 0;

function updateManagerPointsAccessUI(state = {}) {
  const statusBox = $("managerPointsAccessStatus");
  const saveButton = $("saveManagerPointsBtn");
  const isOpen = state.is_open === true && state.session_exists !== true;

  managerPointsAccessOpen = isOpen;

  if (statusBox) {
    statusBox.classList.toggle("open", isOpen);
    statusBox.classList.toggle("closed", !isOpen);
    statusBox.textContent = isOpen
      ? "الحصة مفتوحة بإذن الإدارة — يمكنك تسجيل النقاط الآن"
      : state.session_exists
        ? "الحصة مسجلة/مغلقة — لا يمكن إضافة نقاط جديدة من ولاء"
        : "الحصة مغلقة — يلزم فتحها من المالك أو مسؤول الحضور";
  }

  document
    .querySelectorAll("#managerPointsStudents .manager-points-value")
    .forEach(input => {
      const rowBlocked = input.dataset.blocked === "true";
      input.disabled = managerPointsSaving || !isOpen;
      input.max = rowBlocked ? "0" : "";
    });

  document.querySelectorAll("#managerPointsStudents select").forEach(select => {
    select.disabled = managerPointsSaving || !isOpen;
  });

  if (saveButton) {
    saveButton.disabled = managerPointsSaving || managerPointsAccessLoading || !isOpen;
  }
}

async function refreshManagerPointsAccess(options = {}) {
  const silent = options.silent === true;
  const groupCode = $("managerPointsGroup")?.value || "";
  const group = groupById(groupCode);
  const sessionDate = localDateISO();
  const requestId = ++managerPointsAccessRequestId;
  const isCurrent = () => requestId === managerPointsAccessRequestId &&
    $("managerPointsGroup")?.value === groupCode && localDateISO() === sessionDate;
  let finalState = {is_open: false};
  managerPointsAccessLoading = true;
  updateManagerPointsAccessUI({is_open: managerPointsAccessOpen});
  try {
    if (!group?.dbId) return finalState;
    const supabase = await getSupabase();
    const {data, error} = await supabase.rpc("get_manager_points_session_access", {
      p_group_id: group.dbId, p_session_date: sessionDate
    });
    if (error) throw error;
    if (!isCurrent()) return {is_open: false};
    finalState = data || finalState;
    return finalState;
  } catch (error) {
    console.error("Manager points access error:", error);
    if (!silent && isCurrent()) showToast("تعذر التحقق من فتح حصة ولاء");
    return finalState;
  } finally {
    if (requestId === managerPointsAccessRequestId) {
      managerPointsAccessLoading = false;
      updateManagerPointsAccessUI(isCurrent() ? finalState : {is_open: false});
    }
  }
}

function saveManagerPointsDraft() {
  if (!managerPointsActiveGroup) return;
  document.querySelectorAll("#managerPointsStudents .manager-points-value").forEach(input => {
    const reason = input.dataset.reason || "";
    const key = managerPointsActiveGroup + "__" + reason;
    managerPointsDrafts[key] = managerPointsDrafts[key] || {};
    managerPointsDrafts[key][input.dataset.id] = input.value;
  });
}

function changeManagerStudentReason(select) {
  if (managerPointsSaving) return;
  const input = select.closest("tr").querySelector(".manager-points-value");
  const previous = input.dataset.reason || "";
  const next = select.value;
  if (next === previous) return;
  const oldKey = managerPointsActiveGroup + "__" + previous;
  const newKey = managerPointsActiveGroup + "__" + next;

  // Capture the current value under its current reason before changing the view.
  saveManagerPointsDraft();
  const existing = managerPointsDrafts[newKey]?.[input.dataset.id];

  // First assignment labels an unlabelled entry; switching between actual reasons
  // always keeps their independent drafts.
  if (!previous && next && Number(input.value || 0) !== 0) {
    if (Number(existing || 0) !== 0) {
      select.value = previous;
      showToast("توجد نقاط لهذا السبب؛ اختر سببًا آخر للنقاط غير المحددة أو امسحها أولًا");
      return;
    }
    managerPointsDrafts[newKey] = managerPointsDrafts[newKey] || {};
    managerPointsDrafts[newKey][input.dataset.id] = input.value;
    delete managerPointsDrafts[oldKey][input.dataset.id];
  }
  input.dataset.reason = next;
  managerStudentReasons[managerPointsActiveGroup + "__" + input.dataset.id] = next;
  input.value = managerPointsDrafts[newKey]?.[input.dataset.id] ?? 0;
}

function renderManagerPointsStudents() {
  const groupSelect =
    $("managerPointsGroup");

  const listBox =
    $("managerPointsStudents");

  if (!groupSelect || !listBox) return;
  // Let the page scroll without changing a focused number input.
  listBox.onwheel = event => {
    if (event.target === document.activeElement && event.target.classList.contains("manager-points-value")) {
      event.target.blur();
    }
  };

  const groupId =
    groupSelect.value;

    const reason =
  $("managerPointsReason")?.value || "";

managerPointsActiveGroup = groupId;
managerPointsActiveReason = reason;

  const group = groupById(groupId);
  const date = localDateISO();
  const list = rankStudentsByPoints(students.filter(student => studentInGroup(student, group, date)));

  listBox.innerHTML = list.length
    ? `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الطالب</th>
              <th>رصيد النقاط</th>
              <th>الحصص المتراكمة</th>
              <th>النقاط (+ إضافة / − خصم)</th>
            </tr>
          </thead>

          <tbody>
            ${list.map(student => {
              const blocked =
                Number(
                  student.dueSessions || 0
                ) >= 3;

              const rowReason = managerStudentReasons[groupId + "__" + student.id] ?? reason;
              const rowDraft = managerPointsDrafts[groupId + "__" + rowReason] || {};
              const reasonOptions = [...($("managerPointsReason")?.options || [])]
                .map(option => '<option value="' + escapeHtml(option.value) + '"' +
                  (option.value === rowReason ? ' selected' : '') + '>' +
                  escapeHtml(option.textContent.trim()) + '</option>').join("");
              return `
                <tr>
                  <td>
                    <select class="manager-student-reason" style="width:100%;min-width:0;font-size:12px;padding:4px"
                      aria-label="سبب نقاط ${escapeHtml(student.name)}"
                      ${managerPointsSaving || !managerPointsAccessOpen ? "disabled" : ""}
                      onchange="changeManagerStudentReason(this)">${reasonOptions}</select>
                    <strong>
                      ${escapeHtml(student.name)}
                    </strong>

                    ${
                      blocked
                        ? `
                          <div
                            style="
                              margin-top:4px;
                              color:#b42318;
                              font-size:12px;
                            "
                          >
                            المكافآت متوقفة بسبب المتأخرات؛ خصم النقاط متاح
                          </div>
                        `
                        : ""
                    }
                  </td>

                  <td>
                    <b>
                      ${Number(
                        student.points || 0
                      )}
                    </b>
                  </td>

                  <td>
                    <span
                      class="badge ${
                        blocked ? "red" : ""
                      }"
                    >
                      ${Number(
                        student.dueSessions || 0
                      )} / 3
                    </span>
                  </td>

                  <td>
                    <input
                      class="manager-points-value"
                      dir="ltr"
                      aria-label="نقاط ${escapeHtml(student.name)}. العدد السالب خصم"
                      data-id="${student.id}"
                      data-blocked="${blocked ? "true" : "false"}"
                      type="number"
                      step="1"
                     data-reason="${escapeHtml(rowReason)}"
                     value="${escapeHtml(rowDraft[student.id] ?? 0)}"
                      placeholder="عدد النقاط"
                      ${blocked ? 'max="0" title="المتاح خصم النقاط فقط حتى تسوية المتأخرات"' : ""}
                      ${managerPointsSaving || !managerPointsAccessOpen ? "disabled" : ""}
                    >
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `
    : `
      <div class="list-item">
        لا يوجد طلاب في هذه المجموعة
      </div>
    `;
}

function confirmPointDeductions(deductions) {
  if (!deductions.length) return true;
  const lines = deductions.map(({ studentName, points, reasonText }) =>
    `• ${studentName}: خصم ${Math.abs(points)} نقطة — ${reasonText}`
  );
  return window.confirm(
    "راجع عمليات خصم النقاط قبل الحفظ.\n\n" +
    lines.join("\n") +
    "\n\nاضغط موافق لو الخصم مقصود، أو إلغاء لتصحيح القيم."
  );
}

async function saveManagerPoints() {
  if (managerPointsSaving) return;
  const groupSelect = $("managerPointsGroup");
  const reasonSelect = $("managerPointsReason");
  const saveButton = $("saveManagerPointsBtn");
  const selectedGroupId = groupSelect?.value || "";
  const sessionDate = localDateISO();
  if (!selectedGroupId) return showToast("اختر المجموعة أولًا");

  // Lock before the first await: a second click cannot submit the same draft.
  managerPointsSaving = true;
  if (groupSelect) groupSelect.disabled = true;
  if (reasonSelect) reasonSelect.disabled = true;
  if (saveButton) saveButton.textContent = "جارٍ تسجيل النقاط...";
  updateManagerPointsAccessUI({ is_open: managerPointsAccessOpen });
  try {
    const accessState = await refreshManagerPointsAccess({ silent: true });
    if (groupSelect?.value !== selectedGroupId || localDateISO() !== sessionDate) {
      showToast("المجموعة أو اليوم تغير؛ راجع الحصة قبل حفظ النقاط");
      return;
    }
    if (accessState?.is_open !== true || accessState?.session_exists === true) {
      showToast("الحصة مغلقة عند ولاء — اطلب فتحها من الإدارة");
      return;
    }
    saveManagerPointsDraft();
    const reasonLabels = Object.fromEntries([...(reasonSelect?.options || [])]
      .filter(option => option.value).map(option => [option.value, option.textContent.trim()]));
    const groupPrefix = selectedGroupId + "__";
    const entries = [];
    let invalid = false;
    for (const [draftKey, draft] of Object.entries(managerPointsDrafts)) {
      if (!draftKey.startsWith(groupPrefix)) continue;
      const reasonKey = draftKey.slice(groupPrefix.length);
      for (const [studentId, rawPoints] of Object.entries(draft || {})) {
        const points = Number(rawPoints || 0);
        if (points === 0) continue;
        const student = students.find(item => String(item.id) === studentId && studentInGroup(item, groupById(selectedGroupId), sessionDate));
        if (!Number.isInteger(points) || !reasonLabels[reasonKey] || !student) { invalid = true; continue; }
        entries.push({studentId, studentName: student.name, points, reasonKey, draftKey,
          reasonText: reasonLabels[reasonKey],
          reasonType: ({homework: "homework", participation: "participation"})[reasonKey] || "manual"});
      }
    }
    if (invalid) return showToast("راجع السبب وعدد النقاط والمجموعة لكل طالب قبل الحفظ");
    if (!entries.length) return showToast("اكتب نقاط طالب واحد على الأقل");
    if (!confirmPointDeductions(entries.filter(entry => entry.points < 0))) return;
    const supabase = await getSupabase();
    let queued = 0, blocked = 0, closed = 0, failed = 0;
    await mapWithConcurrency(entries, 4, async entry => {
      try {
        const {data, error} = await supabase.rpc("queue_manager_points_authorized", {
          p_student_id: entry.studentId, p_points: entry.points,
          p_reason_key: entry.reasonKey, p_reason_type: entry.reasonType,
          p_reason_text: entry.reasonText, p_session_date: sessionDate, p_group_id: groupById(selectedGroupId).dbId
        });
        if (error) throw error;
        if (data?.blocked) { blocked++; return; }
        if (data?.closed) { closed++; return; }
        delete managerPointsDrafts[entry.draftKey]?.[entry.studentId];
        if (!Object.keys(managerPointsDrafts[entry.draftKey] || {}).length) delete managerPointsDrafts[entry.draftKey];
        queued++;
      } catch (error) { console.error("Pending points save error:", error); failed++; }
    });
    renderManagerPointsStudents();
    showToast(`تم إرسال ${queued} تسجيل نقاط للاعتماد` +
      (blocked ? ` — متوقف ${blocked}` : "") + (closed ? ` — مغلق ${closed}` : "") +
      (failed ? ` — تعذر ${failed}؛ النقاط محفوظة لإعادة المحاولة` : ""));
  } catch (error) {
    console.error(error);
    showToast(error.message || "تعذر تسجيل النقاط");
  } finally {
    managerPointsSaving = false;
    if (groupSelect) groupSelect.disabled = false;
    if (reasonSelect) reasonSelect.disabled = false;
    if (saveButton) saveButton.textContent = "حفظ النقاط";
    await refreshManagerPointsAccess({ silent: true });
  }
}

function renderManagerPointsWorkspace(canEdit = false) {
  const pointsPage =
    $("points");

  if (!pointsPage) return;
  if (!canEdit) {
  const ownerLayout =
    pointsPage.querySelector(".two-col");

  const workspace =
    $("managerPointsWorkspace");

  if (workspace) {
    workspace.remove();
  }

  if (ownerLayout) {
    ownerLayout.style.display = "";

    Array.from(ownerLayout.children).forEach(
      (panel, index) => {
        panel.style.display =
          index === 0 ? "none" : "";
      }
    );
  }

  return;
}

  // نخفي واجهة المستر القديمة
  // للمسؤول فقط
  const ownerLayout =
    pointsPage.querySelector(".two-col");

  if (ownerLayout) {
    ownerLayout.style.display = "none";
  }

  let workspace =
    $("managerPointsWorkspace");

  if (!workspace) {
    workspace =
      document.createElement("div");

    workspace.id =
      "managerPointsWorkspace";

    workspace.innerHTML = `
      <article class="panel">

        <div class="panel-head">
          <div>
            <span class="eyebrow">
              تسجيل النقاط
            </span>

            <h3>
              نقاط الطلاب
            </h3>
          </div>
        </div>

        <div class="inline-fields">

          <label>
            المجموعة

            <select
              id="managerPointsGroup"
            ></select>
          </label>

          <label>
            السبب

            <select
              id="managerPointsReason"
            >
              <option value="">
                اختر السبب
              </option>

              <option value="oral_recitation">
                التسميع الشفوي
              </option>

              <option value="written_recitation">
                التسميع التحريري
              </option>

              <option value="homework">
                الواجب
              </option>

              <option value="participation">
                المشاركة
              </option>

              <option value="activity">
                النشاط
              </option>

              <option value="quiz">
                الاختبار
              </option>

              <option value="exam">
                الامتحان
              </option>

              <option value="behavior">
                السلوك
              </option>
            </select>
          </label>

        </div>

        <div
          id="managerPointsAccessStatus"
          class="manager-points-access-status closed"
          style="margin-top:14px;"
        >
          الحصة مغلقة — يلزم فتحها من الإدارة
        </div>

        <div
          id="managerPointsStudents"
          style="margin-top:18px;"
        ></div>

        <button
          id="saveManagerPointsBtn"
          class="primary-btn wide"
          type="button"
          style="margin-top:18px;"
        >
          حفظ النقاط
        </button>

        <small
          style="
            display:block;
            margin-top:10px;
          "
        >
تسجيل النقاط فقط — لا تُضاف لرصيد الطالب إلا بعد اعتماد وإغلاق الحصة
        </small>

      </article>
    `;

    pointsPage.prepend(
      workspace
    );

    $("managerPointsGroup")
  ?.addEventListener("change", async () => {
    saveManagerPointsDraft();
    managerPointsAccessOpen = false;
    renderManagerPointsStudents();
    await refreshManagerPointsAccess();
  });
      
      $("managerPointsReason")
  ?.addEventListener("change", () => {
    saveManagerPointsDraft();
    Object.keys(managerStudentReasons).filter(key => key.startsWith(managerPointsActiveGroup + "__")).forEach(key => delete managerStudentReasons[key]);
    const blankKey = managerPointsActiveGroup + "__";
    const nextReason = $("managerPointsReason")?.value || "";
    if (nextReason) {
      const nextKey = blankKey + nextReason;
      for (const [id, points] of Object.entries(managerPointsDrafts[blankKey] || {})) {
        if (!Number(points || 0)) continue;
        if (Number(managerPointsDrafts[nextKey]?.[id] || 0)) {
          managerStudentReasons[blankKey + id] = "";
        } else {
          managerPointsDrafts[nextKey] = managerPointsDrafts[nextKey] || {};
          managerPointsDrafts[nextKey][id] = points;
          delete managerPointsDrafts[blankKey][id];
        }
      }
    }
    renderManagerPointsStudents();
  });

    $("saveManagerPointsBtn")
      ?.addEventListener(
        "click",
        saveManagerPoints
      );
  }

  const groupSelect =
    $("managerPointsGroup");

  const oldValue =
    groupSelect?.value || "";

  if (groupSelect) {
    groupSelect.innerHTML =
      groups.filter(group => !group.oneOffDate || group.oneOffDate === localDateISO()).map(group => `
        <option value="${escapeHtml(group.id)}">
          ${escapeHtml(group.name)}
        </option>
      `).join("");

    if (
      oldValue &&
      [...groupSelect.options].some(
        group =>
          group.value === oldValue
      )
    ) {
      groupSelect.value =
        oldValue;
    }
  }

  renderManagerPointsStudents();
  refreshManagerPointsAccess({ silent: true });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderHomeworkSelectedFiles() {
  const box = $("homeworkSelectedFiles");
  if (!box) return;

  box.innerHTML = homeworkSelectedFiles.length
    ? homeworkSelectedFiles.map((file, index) => `
        <div class="homework-selected-file">
          <span>${escapeHtml(file.name)}</span>
          <small>${(file.size / 1024 / 1024).toFixed(2)} MB</small>
          <button
            type="button"
            class="link-btn"
            data-homework-remove="${index}"
          >حذف</button>
        </div>
      `).join("")
    : `<div class="list-item">لم يتم اختيار صور أو PDF بعد</div>`;

  box.querySelectorAll("[data-homework-remove]")
    .forEach(button => {
      button.addEventListener("click", () => {
        homeworkSelectedFiles.splice(
          Number(button.dataset.homeworkRemove),
          1
        );
        renderHomeworkSelectedFiles();
      });
    });
}

function isHeicHomeworkFile(file) {
  const mimeType = String(file?.type || file?.mime_type || "")
    .toLowerCase();
  const fileName = String(file?.name || file?.file_name || "")
    .toLowerCase();

  return (
    mimeType.includes("heic") ||
    mimeType.includes("heif") ||
    /\.(heic|heif)$/.test(fileName)
  );
}

function addHomeworkFiles(fileList) {
  const allowedTypes = new Set([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif"
  ]);
  const allowedNamePattern =
    /\.(pdf|jpe?g|png|webp|gif)$/i;
  const maxBytes = 15 * 1024 * 1024;

  for (const file of [...(fileList || [])]) {
    if (isHeicHomeworkFile(file)) {
      showToast(
        "صيغة HEIC لا تظهر كصورة داخل التطبيق؛ استخدم زر تصوير أو اختر صورة JPG أو PNG"
      );
      continue;
    }

    const isAllowed =
      allowedTypes.has(String(file.type || "").toLowerCase()) ||
      allowedNamePattern.test(String(file.name || ""));

    if (!isAllowed) {
      showToast(
        `الملف ${file.name} ليس صورة مدعومة أو PDF`
      );
      continue;
    }

    if (file.size > maxBytes) {
      showToast(`الملف ${file.name} أكبر من 15 MB`);
      continue;
    }

    const duplicate = homeworkSelectedFiles.some(
      item =>
        item.name === file.name &&
        item.size === file.size &&
        item.lastModified === file.lastModified
    );

    if (!duplicate) {
      homeworkSelectedFiles.push(file);
    }
  }

  renderHomeworkSelectedFiles();
}

async function loadHomeworkAdmin() {
  if (!managerHomeworkAllowed && currentAppRole !== "owner") return;

  const gradeSelect = $("homeworkGrade");
  const list = $("homeworkAdminList");

  if (!gradeSelect || !list) return;

  const previous = gradeSelect.value;
  const uniqueGrades = [];
  const seenGrades = new Set();

  for (const group of groups) {
    const gradeKey = String(group.grade || "").trim();
    if (!gradeKey || seenGrades.has(gradeKey)) continue;
    seenGrades.add(gradeKey);
    uniqueGrades.push({
      key: gradeKey,
      label: scheduleGradeName(gradeKey) || gradeKey
    });
  }

  gradeSelect.innerHTML = uniqueGrades.map(grade => `
    <option value="${escapeHtml(grade.key)}">${escapeHtml(grade.label)}</option>
  `).join("");

  if (previous && uniqueGrades.some(grade => grade.key === previous)) {
    gradeSelect.value = previous;
  }

  const gradeKey = gradeSelect.value;
  if (!gradeKey) return;

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from("homework_assignments")
      .select(`
        id,
        title,
        notes,
        homework_date,
        created_at,
        homework_files (
          id,
          file_name,
          mime_type,
          storage_path
        )
      `)
      .eq("grade_key", gradeKey)
      .eq("is_active", true)
      .order("homework_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(15);

    if (error) throw error;

    list.innerHTML = (data || []).length
      ? data.map(item => `
          <article class="list-item">
            <div>
              <strong>${escapeHtml(item.title || "واجب")}</strong>
              <span>${parentFormatDate(item.homework_date)}</span>
              ${item.notes ? `<span>${escapeHtml(item.notes)}</span>` : ""}
              <small>${(item.homework_files || []).length} مرفق</small>
            </div>
          </article>
        `).join("")
      : `<div class="list-item">لا توجد واجبات مرسلة لهذا الصف</div>`;
  } catch (error) {
    console.error("Homework admin load error:", error);
    list.innerHTML = `<div class="list-item">تعذر تحميل الواجبات</div>`;
  }
}

async function sendHomework() {
  if (!managerHomeworkAllowed && currentAppRole !== "owner") {
    showToast("لا توجد صلاحية لإرسال الواجب");
    return;
  }

  const gradeKey = $("homeworkGrade")?.value || "";
  const homeworkDate = $("homeworkDate")?.value || localDateISO();
  const title = ($("homeworkTitle")?.value || "واجب").trim() || "واجب";
  const notes = ($("homeworkNotes")?.value || "").trim();
  const button = $("sendHomeworkBtn");

  if (!gradeKey) {
    showToast("اختر الصف الدراسي");
    return;
  }

  if (!homeworkSelectedFiles.length) {
    showToast("اختر صورة أو ملف PDF واحدًا على الأقل");
    return;
  }

  button.disabled = true;
  button.textContent = "جارٍ رفع وإرسال الواجب...";

  const uploadedPaths = [];
  let assignmentId = null;

  try {
    const supabase = await getSupabase();

    const { data: assignment, error: assignmentError } = await supabase
      .from("homework_assignments")
      .insert({
        grade_key: gradeKey,
        title,
        notes: notes || null,
        homework_date: homeworkDate
      })
      .select("id")
      .single();

    if (assignmentError || !assignment) {
      throw assignmentError || new Error("Homework assignment creation failed");
    }

    assignmentId = assignment.id;

    for (const file of homeworkSelectedFiles) {
      const originalName = file.name || "homework";
      const extension = originalName.includes(".")
        ? originalName.split(".").pop().toLowerCase()
        : (file.type === "application/pdf" ? "pdf" : "jpg");
      const fileToken =
        crypto.randomUUID?.() ||
        `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const storagePath =
        `${assignmentId}/${fileToken}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("homework-files")
        .upload(storagePath, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type || undefined
        });

      if (uploadError) throw uploadError;
      uploadedPaths.push(storagePath);

      const { error: fileRowError } = await supabase
        .from("homework_files")
        .insert({
          assignment_id: assignmentId,
          storage_path: storagePath,
          file_name: originalName,
          mime_type: file.type || null,
          file_size: file.size
        });

      if (fileRowError) throw fileRowError;
    }

    const {
      data: pushData,
      error: pushError
    } = await supabase.functions.invoke(
      "send-parent-push",
      {
        body: {
          homework_assignment_id: assignmentId
        }
      }
    );

    const pushFailed =
      Boolean(pushError) || pushData?.ok === false;

    if (pushFailed) {
      console.error(
        "Homework push error:",
        pushError || pushData
      );
    }

    homeworkSelectedFiles = [];
    renderHomeworkSelectedFiles();
    if ($("homeworkTitle")) $("homeworkTitle").value = "واجب";
    if ($("homeworkNotes")) $("homeworkNotes").value = "";

    showToast(
      pushFailed
        ? "تم إرسال الواجب للصف داخل التطبيق وتعذر إشعار بعض الأجهزة"
        : "تم إرسال الواجب وإشعار أولياء أمور الصف"
    );

    await loadHomeworkAdmin();
  } catch (error) {
    console.error("Homework send error:", error);

    if (assignmentId) {
      try {
        const supabase = await getSupabase();

        if (uploadedPaths.length) {
          await supabase.storage
            .from("homework-files")
            .remove(uploadedPaths);
        }

        await supabase
          .from("homework_assignments")
          .delete()
          .eq("id", assignmentId);
      } catch (cleanupError) {
        console.error(
          "Homework cleanup error:",
          cleanupError
        );
      }
    }

    showToast(error?.message || "تعذر إرسال الواجب");
  } finally {
    button.disabled = false;
    button.textContent = "إرسال الواجب لأولياء الأمور";
  }
}

function parentHomeworkFileMarkup(file) {
  if (!file.url) {
    return `
      <span class="homework-file-error">
        تعذر فتح ${escapeHtml(file.file_name || "الملف")}
      </span>
    `;
  }

  const safeUrl = escapeHtml(file.url);
  const safeName = escapeHtml(file.file_name || "ملف الواجب");
  const mimeType = String(file.mime_type || "").toLowerCase();
  const isImage =
    mimeType.startsWith("image/") ||
    /\.(jpe?g|png|webp|gif)$/i.test(
      String(file.file_name || "")
    );
  const isHeic = isHeicHomeworkFile(file);

  if (isImage && !isHeic) {
    return `
      <a
        href="${safeUrl}"
        target="_blank"
        rel="noopener"
        class="homework-image-link"
        aria-label="فتح صورة الواجب بالحجم الكامل"
      >
        <img
          src="${safeUrl}"
          alt="${safeName}"
          loading="lazy"
          data-homework-preview
        >
        <span>اضغط لفتح الصورة</span>
      </a>
    `;
  }

  if (isHeic) {
    return `
      <a
        href="${safeUrl}"
        target="_blank"
        rel="noopener"
        class="homework-legacy-file-link"
      >
        <strong>صورة واجب قديمة بصيغة HEIC</strong>
        <small>اضغط لفتحها أو تنزيلها</small>
      </a>
    `;
  }

  return `
    <a
      href="${safeUrl}"
      target="_blank"
      rel="noopener"
      class="homework-pdf-link"
    >
      <strong>ملف PDF</strong>
      <small>${safeName}</small>
    </a>
  `;
}

function parentHomeworkAssignmentMarkup(
  assignment,
  isToday = false
) {
  const previewFiles = assignment.files.filter(
    file => !isHeicHomeworkFile(file)
  );
  const legacyHeicFiles = assignment.files.filter(
    file => isHeicHomeworkFile(file)
  );

  return `
    <article class="homework-parent-card${isToday ? " latest" : ""}">
      <div class="homework-parent-head">
        <div>
          <strong>${escapeHtml(assignment.title || "واجب")}</strong>
          <span>${parentFormatDate(assignment.homework_date)}</span>
        </div>
        ${isToday
          ? '<span class="homework-latest-badge">واجب اليوم</span>'
          : ""}
      </div>

      ${assignment.notes
        ? `<p>${escapeHtml(assignment.notes)}</p>`
        : ""}

      ${previewFiles.length
        ? `
          <div class="homework-parent-files">
            ${previewFiles
              .map(parentHomeworkFileMarkup)
              .join("")}
          </div>
        `
        : ""}

      ${legacyHeicFiles.length
        ? `
          <details class="homework-legacy-files">
            <summary>
              ${legacyHeicFiles.length}
              صورة قديمة بصيغة HEIC
            </summary>

            <div class="homework-legacy-file-list">
              ${legacyHeicFiles
                .map(parentHomeworkFileMarkup)
                .join("")}
            </div>
          </details>
        `
        : ""}

      ${!assignment.files.length
        ? '<div class="daily-report-empty">لا توجد ملفات مرفقة</div>'
        : ""}
    </article>
  `;
}

function activateParentHomeworkImageFallbacks(list) {
  list
    .querySelectorAll("[data-homework-preview]")
    .forEach(image => {
      image.addEventListener(
        "error",
        () => {
          const link = image.closest(
            ".homework-image-link"
          );

          if (!link) return;

          link.classList.add(
            "homework-preview-failed"
          );
          link.innerHTML = `
            <span class="homework-preview-error">
              تعذر عرض المصغّر
              <small>اضغط لفتح الصورة</small>
            </span>
          `;
        },
        { once: true }
      );
    });
}

async function loadParentHomework(childId) {
  const list = $("parentHomeworkList");
  if (!list || !childId) return;

  const loadVersion = ++parentHomeworkLoadVersion;
  parentHomeworkLoading = true;
  parentHomeworkStudentId = String(childId);
  parentHomeworkError = "";
  refreshOpenParentSessionDetails();

  list.innerHTML =
    '<div class="list-item">جاري تحميل الواجب...</div>';

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc(
      "get_parent_homework",
      {
        p_student_id: childId
      }
    );

    if (error) throw error;

    const rows = data || [];
    const grouped = new Map();

    for (const row of rows) {
      if (!grouped.has(row.assignment_id)) {
        grouped.set(row.assignment_id, {
          id: row.assignment_id,
          title: row.title,
          notes: row.notes,
          homework_date: row.homework_date,
          files: []
        });
      }

      if (row.file_id && row.storage_path) {
        grouped.get(row.assignment_id).files.push({
          id: row.file_id,
          file_name: row.file_name,
          mime_type: row.mime_type,
          storage_path: row.storage_path
        });
      }
    }

    const assignments = [...grouped.values()]
      .sort((first, second) => {
        const dateOrder = String(
          second.homework_date || ""
        ).localeCompare(
          String(first.homework_date || "")
        );

        if (dateOrder !== 0) return dateOrder;

        return String(second.id || "").localeCompare(
          String(first.id || "")
        );
      });

    await Promise.all(
      assignments.flatMap(assignment =>
        assignment.files.map(async file => {
          const {
            data: signed,
            error: signedError
          } = await supabase.storage
            .from("homework-files")
            .createSignedUrl(
              file.storage_path,
              3600
            );

          if (!signedError) {
            file.url = signed?.signedUrl || "";
          }
        })
      )
    );

    if (loadVersion !== parentHomeworkLoadVersion) {
      return;
    }

    parentHomeworkAssignments = assignments;

    if (!assignments.length) {
      list.innerHTML =
        '<div class="list-item">لا يوجد واجب مرسل حاليًا</div>';
      return;
    }

    const today = localDateISO();
    const todayAssignments = assignments.filter(
      assignment =>
        String(assignment.homework_date || "") === today
    );
    const previousAssignments = assignments.filter(
      assignment =>
        String(assignment.homework_date || "") !== today
    );

    list.innerHTML = `
      <div class="homework-latest-wrap">
        ${todayAssignments.length
          ? todayAssignments
              .map(assignment =>
                parentHomeworkAssignmentMarkup(
                  assignment,
                  true
                )
              )
              .join("")
          : `
            <div class="homework-today-empty">
              لا يوجد واجب جديد بتاريخ اليوم
            </div>
          `}
      </div>

      ${previousAssignments.length
        ? `
          <details class="homework-archive">
            <summary>
              <span>الواجبات السابقة</span>
              <strong>
                ${previousAssignments.length} واجب
              </strong>
            </summary>

            <div class="homework-archive-list">
              ${previousAssignments
                .map(assignment =>
                  parentHomeworkAssignmentMarkup(
                    assignment
                  )
                )
                .join("")}
            </div>
          </details>
        `
        : ""}
    `;

    activateParentHomeworkImageFallbacks(list);
  } catch (error) {
    if (loadVersion !== parentHomeworkLoadVersion) {
      return;
    }

    console.error("Parent homework load error:", error);
    parentHomeworkAssignments = [];
    parentHomeworkError = "تعذر تحميل واجب الحصة";
    list.innerHTML =
      '<div class="list-item">تعذر تحميل الواجب</div>';
  } finally {
    if (
      loadVersion === parentHomeworkLoadVersion &&
      String(parentHomeworkStudentId) === String(childId)
    ) {
      parentHomeworkLoading = false;
      refreshOpenParentSessionDetails();
    }
  }
}

function isLessonContentFeatureMissing(error) {
  const message = String(error?.message || "");

  return (
    error?.code === "PGRST202" ||
    error?.code === "42883" ||
    error?.code === "42P01" ||
    message.includes("lesson_content") ||
    message.includes("lesson_contents")
  );
}

function warnLessonContentFeatureOnce(error) {
  if (lessonContentFeatureWarningShown) return;
  lessonContentFeatureWarningShown = true;
  console.warn("Interactive lesson content is not ready:", error);
}

function normalizeLessonVocabulary(value) {
  let items = value;

  if (typeof items === "string") {
    try {
      items = JSON.parse(items);
    } catch {
      items = [];
    }
  }

  if (!Array.isArray(items)) return [];

  return items
    .map(item => ({
      english: String(item?.english || "").trim(),
      arabic: String(item?.arabic || "").trim()
    }))
    .filter(item => item.english)
    .slice(0, 300);
}

function parseLessonVocabularyInput(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const separator = line.match(/\s*(?:=|\||\t)\s*/);

      if (!separator) {
        return { english: line, arabic: "" };
      }

      const separatorIndex = separator.index ?? -1;
      const english = line.slice(0, separatorIndex).trim();
      const arabic = line
        .slice(separatorIndex + separator[0].length)
        .trim();

      return { english, arabic };
    })
    .filter(item => item.english);
}

function lessonVocabularyInputValue(items) {
  return normalizeLessonVocabulary(items)
    .map(item =>
      item.arabic
        ? `${item.english} = ${item.arabic}`
        : item.english
    )
    .join("\n");
}

function loadLessonExternalScript(src, globalName) {
  if (window[globalName]) {
    return Promise.resolve(window[globalName]);
  }

  return new Promise((resolve, reject) => {
    let script = document.querySelector(
      `script[data-lesson-library="${globalName}"]`
    );

    const handleLoad = () => {
      if (window[globalName]) {
        resolve(window[globalName]);
      } else {
        script?.remove();
        reject(new Error(`LESSON_LIBRARY_NOT_AVAILABLE:${globalName}`));
      }
    };

    const handleError = () => {
      script?.remove();
      reject(new Error(`LESSON_LIBRARY_LOAD_FAILED:${globalName}`));
    };

    if (script && script.dataset.lessonLibraryState !== "loaded") {
      script.addEventListener("load", handleLoad, { once: true });
      script.addEventListener("error", handleError, { once: true });
      return;
    }

    if (script) script.remove();

    script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.dataset.lessonLibrary = globalName;
    script.dataset.lessonLibraryState = "loading";
    script.addEventListener("load", () => {
      script.dataset.lessonLibraryState = "loaded";
      handleLoad();
    }, { once: true });
    script.addEventListener("error", handleError, { once: true });
    document.head.appendChild(script);
  });
}

async function loadLessonOcrTesseract() {
  if (!lessonOcrTesseractPromise) {
    lessonOcrTesseractPromise = loadLessonExternalScript(
      LESSON_OCR_TESSERACT_URL,
      "Tesseract"
    ).catch(error => {
      lessonOcrTesseractPromise = null;
      throw error;
    });
  }

  return lessonOcrTesseractPromise;
}

async function loadLessonOcrPdfModule() {
  if (!lessonOcrPdfModulePromise) {
    lessonOcrPdfModulePromise = import(
      LESSON_OCR_PDF_URL
    ).then(pdfModule => {
      pdfModule.GlobalWorkerOptions.workerSrc =
        LESSON_OCR_PDF_WORKER_URL;
      return pdfModule;
    }).catch(error => {
      lessonOcrPdfModulePromise = null;
      throw error;
    });
  }

  return lessonOcrPdfModulePromise;
}

function setLessonOcrProgress(message, percent = 0, state = "working") {
  const wrap = $("lessonOcrProgress");
  const text = $("lessonOcrProgressText");
  const value = $("lessonOcrProgressPercent");
  const bar = $("lessonOcrProgressBar");
  const safePercent = Math.max(
    0,
    Math.min(100, Math.round(Number(percent) || 0))
  );

  wrap?.classList.remove("hidden", "success", "error");
  if (state === "success" || state === "error") {
    wrap?.classList.add(state);
  }
  if (text) text.textContent = message;
  if (value) value.textContent = `${safePercent}%`;
  if (bar) bar.value = safePercent;
}

function setLessonOcrBusy(isBusy) {
  lessonOcrRunning = isBusy;

  [
    "lessonImportFiles",
    "lessonImportPageStart",
    "lessonImportPageEnd",
    "extractLessonContentBtn",
    "applyLessonOcrBtn",
    "clearLessonOcrBtn",
    "resetLessonContentBtn"
  ].forEach(id => {
    if ($(id)) $(id).disabled = isBusy;
  });

  if ($("extractLessonContentBtn")) {
    $("extractLessonContentBtn").textContent = isBusy
      ? "جاري استخراج النص..."
      : "استخراج النص من الملفات";
  }
}

function clearLessonOcrImport() {
  if (lessonOcrRunning) return;

  lessonOcrApplied = false;
  if ($("lessonImportFiles")) $("lessonImportFiles").value = "";
  if ($("lessonOcrReview")) $("lessonOcrReview").value = "";
  if ($("applyLessonOcrBtn")) {
    $("applyLessonOcrBtn").disabled = false;
    $("applyLessonOcrBtn").textContent =
      "تنظيم وإضافة إلى خانات الحصة";
  }
  $("lessonOcrReviewWrap")?.classList.add("hidden");
  $("lessonOcrActions")?.classList.add("hidden");
  $("lessonOcrProgress")?.classList.add("hidden");
  $("lessonOcrProgress")?.classList.remove("success", "error");
  if ($("lessonOcrProgressBar")) $("lessonOcrProgressBar").value = 0;
  if ($("lessonOcrProgressPercent")) {
    $("lessonOcrProgressPercent").textContent = "0%";
  }
}

function restoreLessonOcrDraftUI() {
  const restoredText = $("lessonOcrReview")?.value.trim() || "";
  if (!restoredText) return;

  const organized = organizeLessonOcrText(restoredText);
  const vocabularyKeys = new Set(
    parseLessonVocabularyInput($("lessonVocabulary")?.value)
      .map(item => String(item.english || "")
        .trim()
        .toLocaleLowerCase("en"))
  );
  const vocabularyAlreadyApplied = organized.vocabulary.every(item =>
    vocabularyKeys.has(
      String(item.english || "").trim().toLocaleLowerCase("en")
    )
  );
  const restoredReading = $("lessonReadingText")?.value || "";
  const readingAlreadyApplied =
    !organized.readingText ||
    restoredReading.includes(organized.readingText);
  const hasOrganizedContent =
    organized.vocabulary.length > 0 || Boolean(organized.readingText);

  lessonOcrApplied =
    hasOrganizedContent &&
    vocabularyAlreadyApplied &&
    readingAlreadyApplied;
  $("lessonOcrReviewWrap")?.classList.remove("hidden");
  $("lessonOcrActions")?.classList.remove("hidden");
  $("lessonOcrProgress")?.classList.add("hidden");
  if ($("applyLessonOcrBtn")) {
    $("applyLessonOcrBtn").disabled = lessonOcrApplied;
    $("applyLessonOcrBtn").textContent =
      lessonOcrApplied
        ? "تمت الإضافة إلى الخانات"
        : "تنظيم وإضافة إلى خانات الحصة";
  }
}

function isLessonPdfFile(file) {
  return (
    file?.type === "application/pdf" ||
    /\.pdf$/i.test(String(file?.name || ""))
  );
}

function isLessonImageFile(file) {
  return (
    String(file?.type || "").startsWith("image/") ||
    /\.(?:png|jpe?g|webp|bmp|gif)$/i.test(
      String(file?.name || "")
    )
  );
}

async function lessonOcrImageCanvas(file) {
  if (typeof createImageBitmap !== "function") return file;

  try {
    const bitmap = await createImageBitmap(file);
    const maximumSide = 2600;
    const scale = Math.min(
      1,
      maximumSide / Math.max(bitmap.width, bitmap.height)
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas;
  } catch (error) {
    console.warn("Image preparation fallback:", error);
    return file;
  }
}

async function lessonOcrPdfPageCanvas(pdfDocument, pageNumber) {
  const page = await pdfDocument.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(
    2.4,
    2500 / Math.max(baseViewport.width, baseViewport.height)
  );
  const viewport = page.getViewport({ scale: Math.max(1.5, scale) });
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: context,
    viewport
  }).promise;

  page.cleanup();
  return canvas;
}

async function lessonOcrPdfPageText(pdfDocument, pageNumber) {
  const page = await pdfDocument.getPage(pageNumber);

  try {
    const textContent = await page.getTextContent();
    return cleanLessonOcrText(
      (textContent?.items || [])
        .map(item => {
          const text = String(item?.str || "").trim();
          if (!text) return item?.hasEOL ? "\n" : "";
          return `${text}${item?.hasEOL ? "\n" : " "}`;
        })
        .join("")
    );
  } finally {
    page.cleanup();
  }
}

function lessonOcrHasUsefulPdfText(value) {
  return (String(value || "").match(/[A-Za-z]/g) || []).length >= 20;
}

function lessonOcrStatusLabel(status) {
  const labels = {
    "loading tesseract core": "تحميل محرك قراءة الصور",
    "initializing tesseract": "تجهيز محرك القراءة",
    "loading language traineddata": "تحميل اللغة الإنجليزية والعربية",
    "initializing api": "تجهيز اللغة",
    "recognizing text": "قراءة الكلمات والجمل"
  };

  return labels[String(status || "").toLowerCase()] ||
    "استخراج النص";
}

function cleanLessonOcrText(value) {
  return String(value || "")
    .replace(/\r/g, "")
    .replace(/[\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function lessonOcrEnglishPart(line) {
  return String(line || "")
    .replace(/[\u0600-\u06ff\u0750-\u077f]+/g, " ")
    .replace(/[^A-Za-z0-9'’“”\".,!?;:()&%+\-/–— ]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\d\s.,:;\-–—]+/, "")
    .trim();
}

function lessonOcrArabicPart(line) {
  return (
    String(line || "").match(
      /[\u0600-\u06ff\u0750-\u077f][\u0600-\u06ff\u0750-\u077f\s،؛؟ـ]*/g
    ) || []
  )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function organizeLessonOcrText(value) {
  const lines = cleanLessonOcrText(value)
    .split(/\n+/)
    .map(line => line.trim())
    .filter(Boolean);
  const vocabulary = [];
  const readingLines = [];
  const seenVocabulary = new Set();

  lines.forEach(line => {
    const english = lessonOcrEnglishPart(line);
    const arabic = lessonOcrArabicPart(line);
    const words = english.match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g) || [];

    if (!english || words.join("").length < 2) return;

    const looksLikeShortEntry =
      words.length <= 7 &&
      english.length <= 100 &&
      !/[.!?]$/.test(english);
    const looksLikeTranslatedEntry =
      Boolean(arabic) &&
      words.length <= 12 &&
      english.length <= 180;

    if (looksLikeShortEntry || looksLikeTranslatedEntry) {
      const key = english.toLocaleLowerCase("en");

      if (!seenVocabulary.has(key)) {
        seenVocabulary.add(key);
        vocabulary.push({ english, arabic });
      }
      return;
    }

    readingLines.push(english);
  });

  return {
    vocabulary: vocabulary.slice(0, 300),
    readingText: readingLines.join("\n").slice(0, 50000)
  };
}

function lessonOcrDefaultTitle() {
  const file = $("lessonImportFiles")?.files?.[0];
  return String(file?.name || "")
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .slice(0, 160);
}

function applyLessonOcrText() {
  if (lessonOcrApplied) {
    showToast("تمت إضافة هذا النص بالفعل");
    return;
  }

  const rawText = $("lessonOcrReview")?.value.trim() || "";

  if (!rawText) {
    showToast("راجع النص المستخرج أولًا");
    return;
  }

  const organized = organizeLessonOcrText(rawText);

  if (!organized.vocabulary.length && !organized.readingText) {
    showToast("لم أجد نصًا إنجليزيًا واضحًا؛ صحح النص المستخرج ثم حاول مجددًا");
    return;
  }

  const existingVocabulary = parseLessonVocabularyInput(
    $("lessonVocabulary")?.value
  );
  const mergedVocabulary = [];
  const seen = new Set();

  [...existingVocabulary, ...organized.vocabulary].forEach(item => {
    const key = String(item.english || "")
      .trim()
      .toLocaleLowerCase("en");
    if (!key || seen.has(key) || mergedVocabulary.length >= 300) return;
    seen.add(key);
    mergedVocabulary.push(item);
  });

  if ($("lessonVocabulary")) {
    $("lessonVocabulary").value = lessonVocabularyInputValue(
      mergedVocabulary
    );
  }

  const existingReading = $("lessonReadingText")?.value.trim() || "";
  const combinedReading = [existingReading, organized.readingText]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 50000);

  if ($("lessonReadingText")) {
    $("lessonReadingText").value = combinedReading;
  }

  if ($("lessonContentTitle") && !$("lessonContentTitle").value.trim()) {
    $("lessonContentTitle").value = lessonOcrDefaultTitle();
  }

  const sentenceCount = lessonSplitSentences(
    organized.readingText
  ).length;
  showToast(
    `تمت إضافة ${organized.vocabulary.length} كلمة أو عبارة و${sentenceCount} جملة للمراجعة`
  );
  lessonOcrApplied = true;
  if ($("applyLessonOcrBtn")) {
    $("applyLessonOcrBtn").disabled = true;
    $("applyLessonOcrBtn").textContent = "تمت الإضافة إلى الخانات";
  }
  scheduleWorkspaceDraftSave();
}

async function extractLessonContentFromFiles() {
  if (lessonOcrRunning) return;

  const files = Array.from($("lessonImportFiles")?.files || []);

  if (!files.length) {
    showToast("اختر صور الحصة أو ملف PDF أولًا");
    return;
  }

  const pdfFiles = files.filter(isLessonPdfFile);
  const invalidFiles = files.filter(file =>
    !isLessonPdfFile(file) && !isLessonImageFile(file)
  );

  if (invalidFiles.length) {
    showToast("الملفات المدعومة صور أو PDF فقط");
    return;
  }

  if (pdfFiles.length && files.length !== 1) {
    showToast("اختر ملف PDF واحدًا فقط، أو اختر حتى 5 صور");
    return;
  }

  if (!pdfFiles.length && files.length > LESSON_OCR_MAX_IMAGES) {
    showToast(`الحد الأقصى ${LESSON_OCR_MAX_IMAGES} صور في المرة الواحدة`);
    return;
  }

  if (
    pdfFiles[0] &&
    Number(pdfFiles[0].size || 0) > LESSON_OCR_MAX_PDF_BYTES
  ) {
    showToast("حجم PDF أكبر من 220 ميجابايت؛ استخدم صور صفحات الحصة");
    return;
  }

  setLessonOcrBusy(true);
  lessonOcrApplied = false;
  if ($("lessonOcrReview")) $("lessonOcrReview").value = "";
  if ($("applyLessonOcrBtn")) {
    $("applyLessonOcrBtn").textContent =
      "تنظيم وإضافة إلى خانات الحصة";
  }
  setLessonOcrProgress("تجهيز الملفات على جهازك...", 1);

  let worker = null;
  let pdfDocument = null;
  let pageNumbers = [];
  const extractedSections = [];
  let completedUnits = 0;
  let totalUnits = files.length;

  const ensureOcrWorker = async () => {
    if (worker) return worker;

    const Tesseract = await loadLessonOcrTesseract();
    worker = await Tesseract.createWorker(
      ["eng", "ara"],
      1,
      {
        logger: event => {
          const withinUnit = Number(event?.progress || 0);
          const overall = totalUnits
            ? ((completedUnits + withinUnit) / totalUnits) * 100
            : withinUnit * 100;
          setLessonOcrProgress(
            lessonOcrStatusLabel(event?.status),
            Math.max(4, overall)
          );
        }
      }
    );
    return worker;
  };

  try {
    if (pdfFiles.length) {
      const pdfModule = await loadLessonOcrPdfModule();
      setLessonOcrProgress("فتح ملف PDF على جهازك...", 3);
      const bytes = new Uint8Array(await pdfFiles[0].arrayBuffer());
      pdfDocument = await pdfModule.getDocument({ data: bytes }).promise;
      const startPage = Math.max(
        1,
        Math.trunc(Number($("lessonImportPageStart")?.value || 1))
      );
      const requestedEnd = Math.max(
        startPage,
        Math.trunc(
          Number($("lessonImportPageEnd")?.value || startPage)
        )
      );
      const endPage = Math.min(pdfDocument.numPages, requestedEnd);

      if (startPage > pdfDocument.numPages) {
        throw new Error(`الملف يحتوي على ${pdfDocument.numPages} صفحة فقط`);
      }

      if (endPage - startPage + 1 > LESSON_OCR_MAX_PDF_PAGES) {
        throw new Error(
          `اختر بحد أقصى ${LESSON_OCR_MAX_PDF_PAGES} صفحات في المرة الواحدة`
        );
      }

      pageNumbers = Array.from(
        { length: endPage - startPage + 1 },
        (_, index) => startPage + index
      );
      totalUnits = pageNumbers.length;
    }

    if (pdfDocument) {
      for (const pageNumber of pageNumbers) {
        setLessonOcrProgress(
          `قراءة صفحة ${pageNumber} من ملف PDF...`,
          (completedUnits / totalUnits) * 100
        );
        const directText = await lessonOcrPdfPageText(
          pdfDocument,
          pageNumber
        );

        if (lessonOcrHasUsefulPdfText(directText)) {
          extractedSections.push(`صفحة ${pageNumber}\n${directText}`);
          completedUnits += 1;
          setLessonOcrProgress(
            `تمت قراءة صفحة ${pageNumber} مباشرة`,
            (completedUnits / totalUnits) * 100
          );
          continue;
        }

        const activeWorker = await ensureOcrWorker();
        const canvas = await lessonOcrPdfPageCanvas(
          pdfDocument,
          pageNumber
        );
        const result = await activeWorker.recognize(canvas);
        extractedSections.push(
          `صفحة ${pageNumber}\n${result?.data?.text || ""}`
        );
        completedUnits += 1;
        canvas.width = 1;
        canvas.height = 1;
      }
    } else {
      const activeWorker = await ensureOcrWorker();
      for (let index = 0; index < files.length; index += 1) {
        setLessonOcrProgress(
          `تجهيز صورة ${index + 1} من ${files.length}...`,
          (completedUnits / totalUnits) * 100
        );
        const source = await lessonOcrImageCanvas(files[index]);
        const result = await activeWorker.recognize(source);
        extractedSections.push(
          `صورة ${index + 1}\n${result?.data?.text || ""}`
        );
        completedUnits += 1;
        if (source instanceof HTMLCanvasElement) {
          source.width = 1;
          source.height = 1;
        }
      }
    }

    const extractedText = cleanLessonOcrText(
      extractedSections.join("\n\n")
    );

    if (!extractedText) {
      throw new Error(
        "لم يتم العثور على نص واضح؛ جرّب صورة أقرب وأكثر وضوحًا"
      );
    }

    $("lessonOcrReview").value = extractedText;
    $("lessonOcrReviewWrap")?.classList.remove("hidden");
    $("lessonOcrActions")?.classList.remove("hidden");
    setLessonOcrProgress(
      "اكتمل الاستخراج — راجع النص قبل إضافته",
      100,
      "success"
    );
    showToast("تم استخراج النص؛ راجعه ثم اضغط تنظيم وإضافة");
    scheduleWorkspaceDraftSave();
  } catch (error) {
    console.error("Lesson OCR extraction error:", error);
    const message = String(error?.message || "");
    const friendlyMessage =
      message.startsWith("LESSON_LIBRARY") ||
      message.includes("Failed to fetch") ||
      message.includes("dynamically imported module")
        ? "تعذر تحميل أداة القراءة؛ تأكد من الإنترنت وحاول مرة أخرى"
        : message || "تعذر استخراج النص من الملفات";

    setLessonOcrProgress(friendlyMessage, 0, "error");
    showToast(friendlyMessage);
  } finally {
    try {
      await worker?.terminate();
    } catch (terminateError) {
      console.warn("OCR worker termination error:", terminateError);
    }
    try {
      await pdfDocument?.destroy();
    } catch (pdfDestroyError) {
      console.warn("PDF cleanup error:", pdfDestroyError);
    }
    setLessonOcrBusy(false);
  }
}

function lessonSplitSentences(value) {
  const text = String(value || "")
    .replace(/\r/g, "")
    .trim();

  if (!text) return [];

  return text
    .split(/\n+/)
    .flatMap(paragraph =>
      paragraph.match(/[^.!?]+(?:[.!?]+|$)/g) || []
    )
    .map(sentence => sentence.trim())
    .filter(Boolean)
    .slice(0, 300);
}

function lessonInteractiveSentenceMarkup(sentence) {
  return String(sentence || "")
    .split(/([A-Za-z]+(?:['’\-][A-Za-z]+)*)/g)
    .map(part => {
      if (!part) return "";

      if (/^[A-Za-z]+(?:['’\-][A-Za-z]+)*$/.test(part)) {
        return `
          <button
            type="button"
            class="lesson-inline-word"
            data-lesson-speak="${escapeHtml(part)}"
            title="اضغط لسماع الكلمة"
          >${escapeHtml(part)}</button>
        `;
      }

      return escapeHtml(part);
    })
    .join("");
}

function lessonSpeechVoice() {
  if (!("speechSynthesis" in window)) return null;

  const voices = window.speechSynthesis.getVoices();

  return voices.find(voice =>
    /^en-GB$/i.test(voice.lang)
  ) || voices.find(voice =>
    /^en-/i.test(voice.lang)
  ) || null;
}

function stopLessonSpeech() {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }

  activeLessonSpeechButton?.classList.remove("speaking");
  activeLessonSpeechButton = null;
}

function speakLessonText(value, button = null) {
  const text = String(value || "").trim();

  if (!text) return;

  if (
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance !== "function"
  ) {
    showToast("النطق غير مدعوم على هذا الجهاز");
    return;
  }

  stopLessonSpeech();

  const utterance = new SpeechSynthesisUtterance(text);
  const voice = lessonSpeechVoice();

  utterance.lang = voice?.lang || "en-GB";
  utterance.rate = lessonSpeechRate;
  utterance.pitch = 1;

  if (voice) utterance.voice = voice;

  activeLessonSpeechButton = button;
  activeLessonSpeechButton?.classList.add("speaking");

  const clearSpeakingState = () => {
    if (activeLessonSpeechButton === button) {
      activeLessonSpeechButton?.classList.remove("speaking");
      activeLessonSpeechButton = null;
    }
  };

  utterance.onend = clearSpeakingState;
  utterance.onerror = clearSpeakingState;
  window.speechSynthesis.speak(utterance);
}

function setLessonSpeechRate(rate) {
  const nextRate = Number(rate);

  if (!Number.isFinite(nextRate) || nextRate <= 0) return;

  lessonSpeechRate = nextRate;
  stopLessonSpeech();

  document
    .querySelectorAll("[data-lesson-rate]")
    .forEach(button => {
      button.classList.toggle(
        "active",
        Number(button.dataset.lessonRate) === nextRate
      );
    });
}

function lessonFullSpeechText(lesson) {
  const vocabulary = normalizeLessonVocabulary(
    lesson?.vocabulary
  ).map(item => item.english);
  const sentences = lessonSplitSentences(
    lesson?.reading_text
  );

  return [...vocabulary, ...sentences].join(". ");
}

function parentLessonCardMarkup(lesson, badgeLabel = "") {
  const vocabulary = normalizeLessonVocabulary(
    lesson.vocabulary
  );
  const sentences = lessonSplitSentences(
    lesson.reading_text
  );
  const hasSpeechContent =
    vocabulary.length || sentences.length;

  return `
    <article
      class="lesson-parent-card${badgeLabel ? " latest" : ""}"
      data-lesson-card="${escapeHtml(lesson.id)}"
    >
      <div class="lesson-parent-head">
        <div>
          <strong>${escapeHtml(lesson.title || "محتوى الحصة")}</strong>
          <span>${parentFormatDate(lesson.lesson_date)}</span>
        </div>
        ${badgeLabel
          ? `<span class="lesson-latest-badge">${escapeHtml(badgeLabel)}</span>`
          : ""}
      </div>

      ${lesson.notes
        ? `<p class="lesson-parent-note">${escapeHtml(lesson.notes)}</p>`
        : ""}

      ${vocabulary.length
        ? `
          <section class="lesson-content-section">
            <h3>الكلمات والعبارات</h3>
            <div class="lesson-vocabulary-grid">
              ${vocabulary.map(item => `
                <button
                  type="button"
                  class="lesson-speak-item lesson-word-card"
                  data-lesson-speak="${escapeHtml(item.english)}"
                >
                  <span class="lesson-speaker-icon" aria-hidden="true">🔊</span>
                  <strong lang="en">${escapeHtml(item.english)}</strong>
                  ${item.arabic
                    ? `<small>${escapeHtml(item.arabic)}</small>`
                    : ""}
                </button>
              `).join("")}
            </div>
          </section>
        `
        : ""}

      ${sentences.length
        ? `
          <section class="lesson-content-section">
            <h3>الجمل والنص</h3>
            <div class="lesson-sentence-list">
              ${sentences.map(sentence => `
                <div class="lesson-sentence-card">
                  <button
                    type="button"
                    class="lesson-sentence-play"
                    data-lesson-speak="${escapeHtml(sentence)}"
                    aria-label="تشغيل الجملة كاملة"
                    title="تشغيل الجملة كاملة"
                  >🔊</button>
                  <p class="lesson-sentence-text" lang="en" dir="ltr">
                    ${lessonInteractiveSentenceMarkup(sentence)}
                  </p>
                </div>
              `).join("")}
            </div>
          </section>
        `
        : ""}

      ${hasSpeechContent
        ? `
          <button
            type="button"
            class="lesson-read-all-btn"
            data-lesson-read-all="${escapeHtml(lesson.id)}"
          >تشغيل محتوى الدرس كاملًا</button>
        `
        : '<div class="daily-report-empty">لا يوجد نص مسموع داخل هذا الدرس</div>'}
    </article>
  `;
}

function activateLessonSpeechButtons(root, lessons) {
  if (!root) return;

  const lessonById = new Map(
    (lessons || []).map(lesson => [String(lesson.id), lesson])
  );

  root.querySelectorAll("[data-lesson-speak]")
    .forEach(button => {
      button.addEventListener("click", () => {
        speakLessonText(button.dataset.lessonSpeak, button);
      });
    });

  root.querySelectorAll("[data-lesson-read-all]")
    .forEach(button => {
      button.addEventListener("click", () => {
        const lesson = lessonById.get(
          String(button.dataset.lessonReadAll)
        );
        speakLessonText(lessonFullSpeechText(lesson), button);
      });
    });
}

async function loadParentLessonContent(childId) {
  const list = $("parentLessonContentList");
  if (!list || !childId) return;

  const loadVersion = ++lessonContentLoadVersion;
  parentLessonContentLoading = true;
  parentLessonContentStudentId = String(childId);
  parentLessonContentError = "";
  stopLessonSpeech();
  refreshOpenParentSessionDetails();
  list.innerHTML =
    '<div class="list-item">جاري تحميل محتوى الحصة...</div>';

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc(
      "get_parent_lesson_contents",
      { p_student_id: childId }
    );

    if (error) throw error;
    if (loadVersion !== lessonContentLoadVersion) return;

    const lessons = Array.isArray(data) ? data : [];
    parentLessonContents = lessons;
    const today = localDateISO();
    const featuredLesson = lessons.find(lesson =>
      String(lesson.lesson_date || "") === today
    ) || lessons[0];
    const archiveLessons = lessons.filter(lesson =>
      String(lesson.id) !== String(featuredLesson?.id)
    );
    const featuredBadge = featuredLesson
      ? String(featuredLesson.lesson_date || "") === today
        ? "حصة اليوم"
        : "آخر حصة"
      : "";

    list.innerHTML = `
      <div class="lesson-latest-wrap">
        ${featuredLesson
          ? parentLessonCardMarkup(featuredLesson, featuredBadge)
          : `
            <div class="lesson-today-empty">
              لا يوجد محتوى للحصص حتى الآن
            </div>
          `}
      </div>

      ${archiveLessons.length
        ? `
          <details class="lesson-archive">
            <summary>
              <span>محتوى الحصص السابقة</span>
              <strong>${archiveLessons.length} درس</strong>
            </summary>
            <div class="lesson-archive-list">
              ${archiveLessons
                .map(lesson => parentLessonCardMarkup(lesson))
                .join("")}
            </div>
          </details>
        `
        : ""}
    `;

    activateLessonSpeechButtons(list, lessons);
  } catch (error) {
    if (loadVersion !== lessonContentLoadVersion) return;

    if (isLessonContentFeatureMissing(error)) {
      warnLessonContentFeatureOnce(error);
      parentLessonContents = [];
      parentLessonContentError =
        "ميزة محتوى الحصة غير متاحة حاليًا";
      list.innerHTML = `
        <div class="lesson-today-empty">
          ميزة محتوى الحصة لم تُفعّل بعد
        </div>
      `;
      return;
    }

    console.error("Parent lesson content load error:", error);
    parentLessonContents = [];
    parentLessonContentError = "تعذر تحميل محتوى الحصة";
    list.innerHTML = `
      <div class="lesson-today-empty lesson-content-error">
        تعذر تحميل محتوى الحصة
      </div>
    `;
  } finally {
    if (
      loadVersion === lessonContentLoadVersion &&
      String(parentLessonContentStudentId) === String(childId)
    ) {
      parentLessonContentLoading = false;
      refreshOpenParentSessionDetails();
    }
  }
}

function populateLessonContentGroups() {
  const select = $("lessonContentGroup");
  if (!select) return;

  const previous = select.value;
  const availableGroups = groups.filter(group => group.dbId);

  select.innerHTML = availableGroups.length
    ? availableGroups.map(group => `
        <option value="${escapeHtml(group.dbId)}">
          ${escapeHtml(group.name)}
        </option>
      `).join("")
    : '<option value="">لا توجد مجموعات</option>';

  if (
    previous &&
    availableGroups.some(group => String(group.dbId) === previous)
  ) {
    select.value = previous;
  }
}

function clearLessonContentForm({ keepDate = false } = {}) {
  lessonContentCurrentId = "";
  clearLessonOcrImport();

  if (!keepDate && $("lessonContentDate")) {
    $("lessonContentDate").value = localDateISO();
  }

  if ($("lessonContentTitle")) $("lessonContentTitle").value = "";
  if ($("lessonVocabulary")) $("lessonVocabulary").value = "";
  if ($("lessonReadingText")) $("lessonReadingText").value = "";
  if ($("lessonContentNotes")) $("lessonContentNotes").value = "";

  const saveButton = $("saveLessonContentBtn");
  if (saveButton) saveButton.textContent = "حفظ ونشر محتوى الحصة";
}

function editLessonContent(contentId) {
  const lesson = lessonContentAdminItems.find(item =>
    String(item.id) === String(contentId)
  );

  if (!lesson) return;

  clearLessonOcrImport();
  lessonContentCurrentId = String(lesson.id);
  $("lessonContentDate").value = lesson.lesson_date || localDateISO();
  $("lessonContentTitle").value = lesson.title || "";
  $("lessonVocabulary").value = lessonVocabularyInputValue(
    lesson.vocabulary
  );
  $("lessonReadingText").value = lesson.reading_text || "";
  $("lessonContentNotes").value = lesson.notes || "";
  $("saveLessonContentBtn").textContent = "حفظ تعديلات المحتوى";

  $("lessonContent")?.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

function renderLessonContentAdminList() {
  const list = $("lessonContentAdminList");
  if (!list) return;

  list.innerHTML = lessonContentAdminItems.length
    ? lessonContentAdminItems.map(lesson => {
        const vocabularyCount = normalizeLessonVocabulary(
          lesson.vocabulary
        ).length;
        const sentenceCount = lessonSplitSentences(
          lesson.reading_text
        ).length;

        return `
          <article class="lesson-admin-card">
            <div>
              <strong>${escapeHtml(lesson.title || "محتوى الحصة")}</strong>
              <span>${parentFormatDate(lesson.lesson_date)}</span>
              <small>
                ${vocabularyCount} كلمة أو عبارة - ${sentenceCount} جملة
              </small>
            </div>
            <div class="lesson-admin-card-actions">
              <button
                type="button"
                class="secondary-btn"
                data-lesson-edit="${escapeHtml(lesson.id)}"
              >عرض وتعديل</button>
              <button
                type="button"
                class="lesson-hide-btn"
                data-lesson-hide="${escapeHtml(lesson.id)}"
              >إخفاء</button>
            </div>
          </article>
        `;
      }).join("")
    : '<div class="list-item">لا يوجد محتوى لهذه المجموعة</div>';

  list.querySelectorAll("[data-lesson-edit]")
    .forEach(button => {
      button.addEventListener("click", () => {
        editLessonContent(button.dataset.lessonEdit);
      });
    });

  list.querySelectorAll("[data-lesson-hide]")
    .forEach(button => {
      button.addEventListener("click", () => {
        hideLessonContent(button.dataset.lessonHide);
      });
    });
}

async function loadLessonContentAdmin() {
  if (!managerLessonContentAllowed && currentAppRole !== "owner") return;

  populateLessonContentGroups();

  const groupId = $("lessonContentGroup")?.value || "";
  const list = $("lessonContentAdminList");

  if (!list || !groupId) return;

  list.innerHTML =
    '<div class="list-item">جاري تحميل محتوى المجموعة...</div>';

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc(
      "get_lesson_contents_for_admin",
      { p_group_id: groupId }
    );

    if (error) throw error;

    lessonContentAdminItems = Array.isArray(data) ? data : [];
    renderLessonContentAdminList();
  } catch (error) {
    lessonContentAdminItems = [];

    if (isLessonContentFeatureMissing(error)) {
      warnLessonContentFeatureOnce(error);
      list.innerHTML = `
        <div class="lesson-today-empty">
          يلزم تطبيق تحديث قاعدة البيانات الخاص بمحتوى الحصة أولًا
        </div>
      `;
      return;
    }

    console.error("Lesson content admin load error:", error);
    list.innerHTML = `
      <div class="lesson-today-empty lesson-content-error">
        تعذر تحميل محتوى المجموعة
      </div>
    `;
  }
}

async function saveLessonContent() {
  if (!managerLessonContentAllowed && currentAppRole !== "owner") {
    showToast("لا توجد صلاحية لإضافة محتوى الحصة");
    return;
  }

  const groupId = $("lessonContentGroup")?.value || "";
  const lessonDate = $("lessonContentDate")?.value || "";
  const title = $("lessonContentTitle")?.value.trim() || "";
  const vocabulary = parseLessonVocabularyInput(
    $("lessonVocabulary")?.value
  );
  const readingText = $("lessonReadingText")?.value.trim() || "";
  const notes = $("lessonContentNotes")?.value.trim() || "";
  const saveButton = $("saveLessonContentBtn");

  if (!groupId || !lessonDate || !title) {
    showToast("اختر المجموعة والتاريخ واكتب عنوان الدرس");
    return;
  }

  if (!vocabulary.length && !readingText) {
    showToast("أضف كلمة واحدة أو جملة واحدة على الأقل");
    return;
  }

  if (vocabulary.length > 300) {
    showToast("الحد الأقصى 300 كلمة أو عبارة في الدرس الواحد");
    return;
  }

  try {
    saveButton.disabled = true;
    saveButton.textContent = "جاري الحفظ...";

    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc(
      "save_lesson_content",
      {
        p_content_id: lessonContentCurrentId || null,
        p_group_id: groupId,
        p_lesson_date: lessonDate,
        p_title: title,
        p_vocabulary: vocabulary,
        p_reading_text: readingText || null,
        p_notes: notes || null
      }
    );

    if (error) throw error;

    lessonContentCurrentId = String(data?.id || "");
    showToast("تم حفظ محتوى الحصة وسيظهر للطالب في تاريخه");
    await loadLessonContentAdmin();
    editLessonContent(lessonContentCurrentId);
  } catch (error) {
    console.error("Lesson content save error:", error);

    const message = isLessonContentFeatureMissing(error)
      ? "يلزم تطبيق تحديث قاعدة البيانات الخاص بمحتوى الحصة أولًا"
      : error?.message || "تعذر حفظ محتوى الحصة";

    showToast(message);
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = lessonContentCurrentId
      ? "حفظ تعديلات المحتوى"
      : "حفظ ونشر محتوى الحصة";
  }
}

async function hideLessonContent(contentId) {
  const lesson = lessonContentAdminItems.find(item =>
    String(item.id) === String(contentId)
  );

  if (!lesson) return;

  const confirmed = window.confirm(
    `إخفاء محتوى الحصة من ولي الأمر؟\n${lesson.title}\n` +
    "يمكنك إنشاء محتوى جديد لنفس المجموعة والتاريخ بعد ذلك."
  );

  if (!confirmed) return;

  try {
    const supabase = await getSupabase();
    const { error } = await supabase.rpc(
      "set_lesson_content_active",
      {
        p_content_id: lesson.id,
        p_is_active: false
      }
    );

    if (error) throw error;

    if (lessonContentCurrentId === String(lesson.id)) {
      clearLessonContentForm();
    }

    showToast("تم إخفاء محتوى الحصة");
    await loadLessonContentAdmin();
  } catch (error) {
    console.error("Lesson content hide error:", error);
    showToast(error?.message || "تعذر إخفاء محتوى الحصة");
  }
}


function workspaceHomePage() {
  if (currentAppRole === "owner") return "dashboard";
  if (currentAppRole === "manager") return managerAllowedPages.values().next().value;
}

function keepAcademyBackInside() {
  if (window.history.state?.academyBack === true) return;
  // Reuse one entry across inner pages so Back returns straight to the home view.
  window.history.pushState({ ...window.history.state, academyBack: true }, "");
}

window.addEventListener("popstate", event => {
  if (event.state?.academyBack === true) return;

  if (currentAppRole === "parent" && !$("parentPortal").classList.contains("hidden")) {
    if ($("parentSessionDetailsDialog")?.open) {
      closeParentSessionDetails();
    } else if ($("parentMessages")?.hidden === false) {
      window.academyChat?.reset();
    }
    return;
  }

  const home = workspaceHomePage();
  if (!pageIsAvailable(home) || $("appShell").classList.contains("hidden")) return;
  if (activeWorkspacePageId() !== home) navigate(home);
  document.querySelector(".sidebar").classList.add("open");
});

function navigate(page, options = {}){
  if (!pageIsAvailable(page)) return;
  const {
    skipWorkspaceSave = false,
    skipPageLoad = false
  } = options;

  if (!skipWorkspaceSave) {
    saveWorkspaceDraftNow();
  }

  if (page !== "academyInbox" && $("academyInbox")?.classList.contains("active-page")) {
    window.academyChat?.reset();
  }
  document.querySelectorAll(".page").forEach(p=>p.classList.remove("active-page"));
  document.querySelectorAll("#navMenu button").forEach(b=>b.classList.toggle("active",b.dataset.page===page));
  $(page).classList.add("active-page");
  const home = workspaceHomePage();
  if (home && page !== home) keepAcademyBackInside();
  const pageButton = document.querySelector(`#navMenu button[data-page="${page}"]`);
  if (pageButton) {
    $("pageTitle").textContent = pageButton.textContent.replace(/^[^\s]+\s/,"");
  }
  document.querySelector(".sidebar").classList.remove("open");
  renderAll();

  if (page === "academyInbox") window.academyChat?.openInbox();

  if (!skipPageLoad && page === "attendance") {
    loadAttendance();
  }

  if (!skipPageLoad && page === "homework") {
    loadHomeworkAdmin();
  }

  if (!skipPageLoad && page === "lessonContent") {
    loadLessonContentAdmin();
  }

  if (!skipWorkspaceSave) {
    scheduleWorkspaceDraftSave();
  }
}

function renderAll(){
  if ($("dashboard")?.classList.contains("active-page")) {
    renderDashboard();
  }
  populateSelects();
  renderStudents();
  if (pageIsAvailable("payments")) renderPayments();
  renderLeaderboard();
  renderSchedule();
  renderParent();
}

function dayNameForDate(dateValue = localDateISO()) {
  const match = String(dateValue || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();

  return ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"][date.getDay()];
}

function studentInGroup(student, group, date = localDateISO()) {
  if (!group || (group.oneOffDate && group.oneOffDate !== date)) return false;
  return String(student.group) === String(group.id) || (student.memberships || []).some(membership =>
    membership.group_id === group.dbId && membership.starts_on <= date &&
    (!membership.ends_on || date < membership.ends_on));
}

function attendanceScheduledStartTime(group, sessionDate) {
  if (group?.oneOffDate) return group.oneOffDate === sessionDate ? group.time : "";
  if (!sessionDate || !Array.isArray(group?.schedules)) return "";
  const targetDay = dayNameForDate(sessionDate);
  return group.schedules.find(slot =>
    slot?.is_active !== false && slot?.day_name === targetDay
  )?.start_time || "";
}

function groupSessionStartTime(group, sessionDate = localDateISO()) {
  return attendanceScheduledStartTime(group, sessionDate) || group?.time || "";
}

function dayName(){
  return dayNameForDate(localDateISO());
}
async function loadStudentsFromSupabase(startupAttempt) {
  const supabase = await getSupabase();

  const { data, error } = await supabase
    .from("students")
    .select(`
      id,
      full_name,
      created_at,
      school_name,
     
      parent_phone,
      points_balance,
      due_sessions_count,
      due_amount,
      group_id, school_grade,
      student_group_memberships(group_id,starts_on,ends_on),
      groups!students_group_id_fkey (
        code, name
      )
    `)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (startupAttempt !== undefined && startupAttempt !== workspaceAuthAttempt) return false;
  if (error) {
    showToast("تعذر تحميل الطلاب");
    return false;
  }

  students = (data || []).map(student => ({
    id: student.id,
    name: student.full_name,
    createdAt: student.created_at,
    group: student.groups?.code || "",
    groupId: student.group_id,
    groupName: student.groups?.name,
    schoolGrade: student.school_grade || "",
    memberships: student.student_group_memberships || [],
    school: student.school_name || "غير محدد",
    phone: student.parent_phone || "",
    points: Number(student.points_balance || 0),
    dueSessions: Number(student.due_sessions_count || 0),
    dueAmount: Number(student.due_amount || 0),
    packageSessions: 0,
    packageFirstValidDate: "",
    packageFirstPurchasedAt: "",
    present: 0,
    absent: 0,
    late: 0
  }));

  const studentsForAwards = students;
  const updateAwards = async () => {
    await refreshStudentMilestoneLevels(studentsForAwards);
    if (students !== studentsForAwards ||
        (startupAttempt !== undefined && startupAttempt !== workspaceAuthAttempt)) return;
    if ($("students")?.classList.contains("active-page")) renderStudents();
    void dispatchMilestonePush();
  };
  if (startupAttempt === undefined) await updateAwards();
  else void updateAwards();

  await Promise.allSettled([
    loadStudentSessionPackageBalances(startupAttempt),
    loadSessionPackageSettings(startupAttempt)
  ]);
  return true;
}

async function refreshStudentSnapshotLive(options = {}) {
  if (
    studentSnapshotSyncBusy ||
    document.hidden ||
    !currentAuthenticatedUserId ||
    !["owner", "manager"].includes(currentAppRole) ||
    $("appShell")?.classList.contains("hidden") ||
    $("saveAttendanceBtn")?.dataset.saving === "true" ||
    managerPointsSaving
  ) {
    return false;
  }

  studentSnapshotSyncBusy = true;

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from("students")
      .select(`
        id,
        full_name,
        created_at,
        school_name,
        parent_phone,
        points_balance,
        due_sessions_count,
        due_amount,
        group_id, school_grade,
        student_group_memberships(group_id,starts_on,ends_on),
        groups!students_group_id_fkey (code, name)
      `)
      .eq("is_active", true)
      .order("created_at", { ascending: true });

    if (error) throw error;

    const previousById = new Map(
      students.map(student => [String(student.id), student])
    );
    const previousSignature = JSON.stringify(
      students.map(student => [
        String(student.id),
        student.name,
        student.group,
        student.groupId,
        student.groupName,
        student.schoolGrade || "",
        student.memberships || [],
        student.school,
        student.phone,
        Number(student.points || 0),
        Number(student.dueSessions || 0),
        Number(student.dueAmount || 0)
      ])
    );

    const freshStudents = (data || []).map(student => {
      const previous = previousById.get(String(student.id));

      return {
        id: student.id,
        name: student.full_name,
        createdAt: student.created_at,
        group: student.groups?.code || "",
        groupId: student.group_id,
        groupName: student.groups?.name,
        schoolGrade: student.school_grade || "",
        memberships: student.student_group_memberships || [],
        school: student.school_name || "غير محدد",
        phone: student.parent_phone || "",
        points: Number(student.points_balance || 0),
        rewardStars: previous?.rewardStars || 0,
        rewardMilestones: previous?.rewardMilestones || [],
        dueSessions: Number(student.due_sessions_count || 0),
        dueAmount: Number(student.due_amount || 0),
        packageSessions: Number(previous?.packageSessions || 0),
        packageWasDepleted: previous?.packageWasDepleted === true,
        packageFirstValidDate: previous?.packageFirstValidDate || "",
        packageFirstPurchasedAt: previous?.packageFirstPurchasedAt || "",
        present: Number(previous?.present || 0),
        absent: Number(previous?.absent || 0),
        late: Number(previous?.late || 0)
      };
    });

    const freshSignature = JSON.stringify(
      freshStudents.map(student => [
        String(student.id),
        student.name,
        student.group,
        student.groupId,
        student.groupName,
        student.schoolGrade || "",
        student.memberships || [],
        student.school,
        student.phone,
        Number(student.points || 0),
        Number(student.dueSessions || 0),
        Number(student.dueAmount || 0)
      ])
    );

    if (
      previousSignature === freshSignature &&
      options.forceRender !== true
    ) {
      return false;
    }

    await refreshStudentMilestoneLevels(freshStudents);
    students = freshStudents;
    populateSelects();

    if ($("students")?.classList.contains("active-page")) {
      renderStudents();
    }

    if ($("points")?.classList.contains("active-page")) {
      if ($("managerPointsWorkspace")) {
        saveManagerPointsDraft();
        renderManagerPointsStudents();
      } else {
        renderLeaderboard();
      }
    }

    if ($("dashboard")?.classList.contains("active-page")) {
      renderDashboard();
    }

    if ($("attendance")?.classList.contains("active-page")) {
      const currentGroupId = $("groupSelect")?.value || "";
      const currentDate = $("sessionDate")?.value || "";
      const draftKey = `${currentGroupId}::${currentDate}`;
      const renderedRows = [
        ...document.querySelectorAll("#attendanceBody tr[data-id]")
      ];

      // Always refresh visible balances, without touching attendance/payment inputs.
      renderedRows.forEach(row => {
        const student = students.find(item =>
          String(item.id) === String(row.dataset.id)
        );
        const balance = row.querySelector(".attendance-points-balance b");
        if (student && balance) {
          balance.textContent = String(Number(student.points || 0));
        }
        if (student) updateAttendanceArrearsRow(student.id);
      });

      // Membership is only auto-refreshed for today's working session.
      // Historical attendance is intentionally left tied to its stored rows.
      const roster = $("attendanceBody")?.dataset;
      if (currentDate === localDateISO() && roster?.workspaceDraftKey === draftKey &&
          roster.rosterCompleted !== "true") {
        const renderedIds = new Set(
          renderedRows.map(row => String(row.dataset.id || ""))
        );
        const retainedIds = new Set((roster.rosterRetainedIds || "").split(",").filter(Boolean));
        const expectedIds = new Set(students.filter(student =>
          retainedIds.has(String(student.id)) ||
          (studentInGroup(student, groupById(currentGroupId), currentDate) &&
            studentBelongsToAttendanceRoster(student, currentDate, roster.rosterStartTime))
        ).map(student => String(student.id)));
        const membershipChanged =
          renderedIds.size !== expectedIds.size ||
          [...renderedIds].some(id => !expectedIds.has(id));

        if (
          membershipChanged &&
          !attendanceWorkspaceDirtyKeys.has(draftKey)
        ) {
          attendanceMembershipRefreshNotified = false;
          await loadAttendance();
        } else if (
          membershipChanged &&
          !attendanceMembershipRefreshNotified
        ) {
          attendanceMembershipRefreshNotified = true;
          showToast(
            "تغيرت قائمة المجموعة من جهاز آخر؛ لن يتم مسح تعديلات الحصة الحالية، وسيتم تحديث القائمة بعد الحفظ"
          );
        } else if (!membershipChanged) {
          attendanceMembershipRefreshNotified = false;
        }
      }
    }

    return true;
  } catch (error) {
    console.warn("Student live refresh error:", error);
    return false;
  } finally {
    studentSnapshotSyncBusy = false;
  }
}

async function loadScheduleDataFromSupabase(startupAttempt) {
  try {
    const supabase = await getSupabase();

    const [groupsResult, schedulesResult] = await Promise.all([
      supabase.from("groups")
        .select("id, code, name, stage, grade, meeting_days, start_time, session_price, is_active, one_off_date, one_off_billing")
        .eq("is_active", true)
        .order("stage", { ascending: true })
        .order("grade", { ascending: true })
        .order("name", { ascending: true }),
      supabase.from("group_schedules")
        .select("id, group_id, day_name, start_time, is_active")
        .eq("is_active", true)
        .order("start_time", { ascending: true })
    ]);

    if (startupAttempt !== undefined && startupAttempt !== workspaceAuthAttempt) return false;
    if (groupsResult.error) throw groupsResult.error;
    if (schedulesResult.error) throw schedulesResult.error;

    const groupsData = groupsResult.data;
    const schedulesData = schedulesResult.data;
    scheduleGroups = groupsData || [];
    groupSchedules = schedulesData || [];
    groups.length = 0;

groups.push(
  ...scheduleGroups.map((group) => {
    const schedules = groupSchedules.filter(
      (schedule) =>
        schedule.group_id === group.id &&
        schedule.is_active !== false
    );

    return {
      id: group.code,
      dbId: group.id,
      code: group.code,
      name: group.name,
      stage: group.stage,
      grade: group.grade,
      oneOffDate: group.one_off_date,
      oneOffBilling: group.one_off_billing,
      days: group.one_off_date ? [] : schedules.map((schedule) => schedule.day_name),
      schedules: schedules.map(schedule => ({
        day_name: schedule.day_name,
        start_time: schedule.start_time,
        is_active: schedule.is_active !== false
      })),
      time: schedules[0]?.start_time || group.start_time || "",
      price: Number(group.session_price || 0)
    };
  })
);

    syncStagePriceInputs();

    return true;
  } catch (error) {
    if (startupAttempt !== undefined && startupAttempt !== workspaceAuthAttempt) return false;
    console.error("Schedule load error:", error);
    scheduleGroups = [];
    groupSchedules = [];
    showToast("تعذر تحميل بيانات الجدول");
    return false;
  }
}
async function loadDashboardTodayStats(supabase, isOwner) {
  const today = localDateISO();
  let presentToday = null;
  let collectedToday = null;

  try {
    const { data: todaySessions, error: sessionsError } = await supabase
      .from("sessions")
      .select("id")
      .eq("session_date", today);

    if (sessionsError) throw sessionsError;

    const sessionIds = (todaySessions || []).map(session => session.id);

    if (!sessionIds.length) {
      presentToday = 0;
    } else {
      const { count, error: attendanceError } = await supabase
        .from("attendance")
        .select("id", { count: "exact", head: true })
        .in("session_id", sessionIds)
        .in("attendance_status", ["present", "late"]);

      if (attendanceError) throw attendanceError;
      presentToday = Number(count || 0);
    }
  } catch (error) {
    console.error("Dashboard attendance summary error:", error);
  }

  if (isOwner) {
    try {
      const { data, error } = await supabase.rpc(
        "get_owner_daily_payment_report_v2",
        { p_date: today }
      );

      if (error) throw error;
      collectedToday = Number(data?.paid_total || 0);
    } catch (error) {
      console.error("Dashboard payment summary error:", error);
    }
  }

  return { presentToday, collectedToday };
}

async function renderDashboard(){
  if (!pageIsAvailable("dashboard")) return;
  const authAttempt = workspaceAuthAttempt;
  const supabase = await getSupabase();
  if (authAttempt !== workspaceAuthAttempt || !pageIsAvailable("dashboard")) return;
  const isOwner = currentAppRole === "owner";

  const ownerOnlyWords = [
  "مدخولات اليوم",
  "الطلاب الذين دفعوا",
  "الطلاب اللي دفعوا",
  "إجمالي التحصيل",
  "المبالغ المحصلة",
  "تم تحصيلها"
];

document
  .querySelectorAll("#dashboard .stat-card, #dashboard article")
  .forEach(card => {
    const isFinancialCard = ownerOnlyWords.some(word =>
      card.textContent.includes(word)
    );

    if (isFinancialCard) {
      card.style.display = isOwner ? "" : "none";
    }
  });
  const totalDueSessions = students.reduce((a,s)=>a+s.dueSessions,0);
  const totalPoints = students.reduce((a,s)=>a+s.points,0);
  const todaysGroups = groups.filter(g => {
  const days = Array.isArray(g.days)
    ? g.days
    : Array.isArray(g.meeting_days)
      ? g.meeting_days
      : [];

  return days.includes(dayName());
});
  const todayStudentCount = students.filter(s=>todaysGroups.some(g=>g.id===s.group)).length;

  $("statDueSessions").textContent = totalDueSessions;
  $("statPoints").textContent = totalPoints;
  $("statGroups").textContent = groups.length;
  $("statPresent").textContent = "...";
  $("statCollected").textContent = isOwner ? "..." : "—";
  $("statTodayStudents").textContent = todayStudentCount;

  const { presentToday, collectedToday } =
    await loadDashboardTodayStats(supabase, isOwner);

  if (authAttempt !== workspaceAuthAttempt || !pageIsAvailable("dashboard")) return;

  $("statPresent").textContent =
    presentToday === null ? "—" : presentToday;

  if (isOwner) {
    $("statCollected").textContent =
      collectedToday === null
        ? "—"
        : `${collectedToday.toFixed(2)} ج`;
  }

  $("todayGroups").innerHTML = todaysGroups.length ? todaysGroups.map(g=>`
    <div class="list-item">
      <div><strong>${g.name}</strong><span>${g.time} — مدة الحصة ساعة</span></div>
      <span class="badge">${students.filter(s=>s.group===g.id).length} طالب</span>
    </div>`).join("") : `<div class="list-item"><div><strong>لا توجد حصص اليوم</strong><span>يمكن مراجعة الجدول من الإعدادات</span></div></div>`;

  const alerts = students.filter(s=>s.dueSessions>=2).sort((a,b)=>b.dueSessions-a.dueSessions);
  $("alertsList").innerHTML = alerts.length ? alerts.map(s=>`
    <div class="list-item">
      <div><strong>${s.name}</strong><span>${groupById(s.group).name} — مستحق ${s.dueAmount} جنيه</span></div>
      <span class="badge ${s.dueSessions>=3?"red":"gold"}">${s.dueSessions} حصص</span>
    </div>`).join("") : `<div class="list-item"><div><strong>لا توجد تنبيهات</strong><span>كل الحسابات منتظمة</span></div></div>`;
}

function populateSelects(){
  const groupOptions = list => list.map(g =>
    `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} — ${escapeHtml(g.oneOffDate || g.time)}</option>`
  ).join("");
  const studentGroupFilter = $("studentGroupFilter");

if (studentGroupFilter) {
  const currentValue = studentGroupFilter.value;

  studentGroupFilter.innerHTML = `
    <option value="">كل المجموعات</option>
    ${groups.map(g => `
      <option value="${g.id}">${g.name}</option>
    `).join("")}
  `;

  studentGroupFilter.value = currentValue;
}
  ["groupSelect", "newGroup", "manageGroupSelect"].forEach(id => {
    const element = $(id);
    if (!element) return;

    const previousValue = element.value;
    element.innerHTML = groupOptions(id === "groupSelect" ? groups : groups.filter(group => !group.oneOffDate));

    if (previousValue && [...element.options].some(
      option => String(option.value) === String(previousValue)
    )) {
      element.value = previousValue;
    }
  });
  const selectedGroup = groupById($("manageGroupSelect")?.value);

if (selectedGroup) {
  $("manageGroupName").value = selectedGroup.name || "";
  $("manageGroupTime").value = selectedGroup.time || "";
}
  const studentOptions = students.map(s=>`<option value="${s.id}">${s.name} — ${groupById(s.group).name}</option>`).join("");
  ["paymentStudent","pointsStudent","parentStudent"].forEach(id=>{
    const el=$(id); if(el){const old=el.value; el.innerHTML=studentOptions; if(old) el.value=old;}
  });

  filterAttendancePaymentStudents();
  filterPackagePaymentStudents();
}

function filterAttendancePaymentStudents() {
  const gradeSelect = $("attendancePaymentGrade");
  const studentSelect = $("attendancePaymentStudent");

  if (!gradeSelect || !studentSelect) return;

  const selectedGrade = gradeSelect.value;
  const oldStudentId = studentSelect.value;

  const filteredStudents = selectedGrade
    ? students.filter(student => groupById(student.group)?.grade === selectedGrade)
    : [];

  if (!selectedGrade) {
    studentSelect.innerHTML = `<option value="">اختر الصف أولًا</option>`;
    $("attendanceDueAmount").textContent = "0.00 جنيه";
    return;
  }

  if (!filteredStudents.length) {
    studentSelect.innerHTML = `<option value="">لا يوجد طلاب في هذا الصف</option>`;
    $("attendanceDueAmount").textContent = "0.00 جنيه";
    return;
  }

  studentSelect.innerHTML = filteredStudents
    .map(student => `<option value="${student.id}">${student.name} — ${groupById(student.group)?.name || "غير محدد"}</option>`)
    .join("");

  if (
    oldStudentId &&
    filteredStudents.some(student => String(student.id) === String(oldStudentId))
  ) {
    studentSelect.value = oldStudentId;
  }
}

function filterPackagePaymentStudents() {
  const gradeSelect = $("packagePaymentGrade");
  const studentSelect = $("packagePaymentStudent");

  if (!gradeSelect || !studentSelect) return;

  const selectedGrade = gradeSelect.value;
  const oldStudentId = studentSelect.value;
  const filteredStudents = selectedGrade
    ? students.filter(
        student =>
          groupById(student.group)?.grade === selectedGrade
      )
    : [];

  if (!selectedGrade) {
    studentSelect.innerHTML =
      '<option value="">اختر الصف أولًا</option>';
    updateSessionPackageSummary();
    return;
  }

  if (!filteredStudents.length) {
    studentSelect.innerHTML =
      '<option value="">لا يوجد طلاب في هذا الصف</option>';
    updateSessionPackageSummary();
    return;
  }

  studentSelect.innerHTML = filteredStudents
    .map(student => {
      const groupName =
        groupById(student.group)?.name || "غير محدد";
      return `<option value="${student.id}">${student.name} — ${groupName}</option>`;
    })
    .join("");

  if (
    oldStudentId &&
    filteredStudents.some(
      student => String(student.id) === String(oldStudentId)
    )
  ) {
    studentSelect.value = oldStudentId;
  }

  updateSessionPackageSummary();
}

function packagePurchaseSessionCount() {
  const input = $("packagePaymentSessions");
  const value = Number(input?.value || 0);

  if (!Number.isInteger(value) || value < 1 || value > 100) {
    return 0;
  }

  return value;
}

function resetPackagePurchaseSessionCount() {
  const input = $("packagePaymentSessions");
  if (!input) return;

  input.value = "";
  delete input.dataset.userEdited;
  sessionPackageRequestToken = "";
  sessionPackageRequestStudentId = "";
  sessionPackageRequestSessions = 0;
}

function updateSessionPackageSummary() {
  ensurePackageCorrectionButton();
  const studentId = $("packagePaymentStudent")?.value || "";
  const student = students.find(
    item => String(item.id) === String(studentId)
  );
  const group = student ? groupById(student.group) : null;
  const sessions = packagePurchaseSessionCount();
  const unitPrice = Number(group?.price || 0);
  const totalAmount = sessions * unitPrice;

  if ($("packageCurrentBalance")) {
    $("packageCurrentBalance").textContent =
      `${Number(student?.packageSessions || 0)} حصة`;
  }

  if ($("packageSessionsSummary")) {
    $("packageSessionsSummary").textContent = sessions
      ? `${sessions} حصص`
      : "اختر عددًا من 1 إلى 100";
  }

  if ($("packageUnitPrice")) {
    $("packageUnitPrice").textContent =
      `${unitPrice.toFixed(2)} جنيه`;
  }

  if ($("packageTotalAmount")) {
    $("packageTotalAmount").textContent = sessions
      ? `${totalAmount.toFixed(2)} جنيه`
      : "—";
  }

  const button = $("registerSessionPackageBtn");
  if (button && !sessionPackageSaving) {
    button.disabled = packageCorrectionSaving || !student || unitPrice <= 0 || sessions <= 0 || Number(student.dueAmount || 0) > 0;
    button.title = Number(student?.dueAmount || 0) > 0 ? "يجب سداد المتأخرات أولًا" : "";
    let hint = $("packageArrearsHint");
    if (!hint) { hint = document.createElement("p"); hint.id = "packageArrearsHint"; button.before(hint); }
    hint.textContent = Number(student?.dueAmount || 0) > 0
      ? `يجب سداد المتأخرات أولًا: ${Number(student.dueAmount).toFixed(2)} جنيه` : "";
  }
}

function createPackageRequestToken() {
  if (crypto.randomUUID) return crypto.randomUUID();

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const value = [...bytes]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");

  return [
    value.slice(0, 8),
    value.slice(8, 12),
    value.slice(12, 16),
    value.slice(16, 20),
    value.slice(20)
  ].join("-");
}

async function registerStudentSessionPackage() {
  if (sessionPackageSaving || packageCorrectionSaving) return;

  if (
    currentAppRole !== "owner" &&
    !attendanceAccountEditAllowed
  ) {
    showToast("ليس لديك صلاحية لتسجيل الباقة");
    return;
  }

  const studentId = $("packagePaymentStudent")?.value || "";
  const student = students.find(
    item => String(item.id) === String(studentId)
  );
  const group = student ? groupById(student.group) : null;
  const method = $("packagePaymentMethod")?.value || "cash";
  const sessions = packagePurchaseSessionCount();
  const amount = sessions * Number(group?.price || 0);

  if (!sessions) {
    showToast("اختر عدد حصص صحيحًا من 1 إلى 100");
    return;
  }

  if (!student || !group) {
    showToast("اختر الصف والطالب أولًا");
    return;
  }

  if (Number(student.dueAmount || 0) > 0) {
    showToast("يجب سداد المتأخرات أولًا قبل شراء الباقة");
    return;
  }
  // A money amount mistakenly typed into the session-count field can create a large false receipt.
  // Require a deliberate typed confirmation for quantities above the configured normal package.
  if (sessions > Number(defaultPackageSessions || 8)) {
    const typed = window.prompt(
      `تحذير: أنت على وشك تسجيل ${sessions} حصة للطالب ${student.name} بقيمة ${amount.toFixed(2)} جنيه.\nهذه الخانة لعدد الحصص وليست للمبلغ المدفوع.\nإذا كان هذا العدد مقصودًا، اكتب عدد الحصص (${sessions}) للتأكيد:`,
      ""
    );
    if (typed === null) return;
    if (typed.trim() !== String(sessions)) {
      showToast("لم يتم تسجيل الباقة: عدد الحصص المؤكد غير مطابق");
      return;
    }
  }
  if (!window.confirm(`تأكيد باقة ${student.name}: ${sessions} حصة × ${Number(group.price).toFixed(2)} جنيه = ${amount.toFixed(2)} جنيه؟`)) return;

  if (amount <= 0) {
    showToast("سعر حصة مجموعة الطالب غير محدد");
    return;
  }

  if (
    Number(student.packageSessions || 0) > 0 &&
    !window.confirm(
      `لدى ${student.name} رصيد ${student.packageSessions} حصة. ستُضاف الباقة الجديدة إلى الرصيد الحالي. هل تريد المتابعة؟`
    )
  ) {
    return;
  }

  const button = $("registerSessionPackageBtn");

  if (
    (sessionPackageRequestStudentId &&
      sessionPackageRequestStudentId !== String(student.id)) ||
    (sessionPackageRequestSessions &&
      sessionPackageRequestSessions !== sessions)
  ) {
    sessionPackageRequestToken = "";
  }

  sessionPackageRequestStudentId = String(student.id);
  sessionPackageRequestSessions = sessions;
  sessionPackageRequestToken =
    sessionPackageRequestToken || createPackageRequestToken();

  try {
    sessionPackageSaving = true;

    if (button) {
      button.disabled = true;
      button.textContent = "جاري تسجيل الباقة...";
    }

    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc(
      "purchase_student_session_package_custom",
      {
        p_student_id: student.id,
        p_payment_method: method,
        p_request_token: sessionPackageRequestToken,
        p_sessions: sessions
      }
    );

    if (error) throw error;

    student.packageSessions = Number(
      data?.remaining_sessions || 0
    );
    student.packageFirstValidDate =
      data?.starts_on ||
      student.packageFirstValidDate ||
      localDateISO();

    if (!data?.duplicate_request) {
      payments.unshift({
        studentId: student.id,
        amount: Number(data?.amount_paid || amount),
        method: `باقة ${Number(data?.sessions_added || sessions)} حصص — ${dailyReportMethodName(method)}`,
        date: new Date().toISOString()
      });
    }

    sessionPackageRequestToken = "";
    sessionPackageRequestStudentId = "";
    sessionPackageRequestSessions = 0;
    resetPackagePurchaseSessionCount();

    await loadStudentSessionPackageBalances();
    renderStudents();
    renderPayments();
    updateSessionPackageSummary();
    refreshAttendanceRowPackageState(student.id);

    showToast(
      `تم تسجيل باقة ${Number(data?.sessions_added || sessions)} حصص للطالب ${student.name} بقيمة ${Number(data?.amount_paid || amount).toFixed(2)} جنيه`
    );
  } catch (error) {
    console.error("Session package purchase error:", error);
    showToast(
      isPackageFeatureMissing(error)
        ? "خاصية الباقات تحتاج تفعيل قاعدة البيانات أولًا"
        : error?.message || "تعذر تسجيل الباقة"
    );
  } finally {
    sessionPackageSaving = false;

    if (button) {
      button.textContent = "تسجيل دفع الباقة";
    }

    updateSessionPackageSummary();
  }
}

async function refreshWalaaSessionAccessControl() {
  const box = $("walaaSessionAccessBox");
  const button = $("walaaSessionAccessBtn");
  const text = $("walaaSessionAccessText");

  if (!box || !button || !text) return null;

  const canControl =
    currentAppRole === "owner" || attendanceAccountEditAllowed;

  if (!canControl) {
    box.classList.add("hidden");
    return null;
  }

  const group = groupById($("groupSelect")?.value || "");
  const sessionDate = $("sessionDate")?.value;

  if (!group?.dbId || !sessionDate) {
    box.classList.add("hidden");
    return null;
  }

  const isCurrent = () => groupById($("groupSelect")?.value || "")?.dbId === group.dbId &&
    $("sessionDate")?.value === sessionDate && (currentAppRole === "owner" || attendanceAccountEditAllowed);
  box.classList.remove("hidden");
  button.disabled = true;
  text.textContent = "جارٍ التحقق من صلاحية ولاء...";

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc(
      "get_manager_points_session_access",
      {
        p_group_id: group.dbId,
        p_session_date: sessionDate
      }
    );

    if (!isCurrent()) return null;
    if (error) throw error;

    const isOpen = data?.is_open === true && data?.session_exists !== true;

    box.dataset.isOpen = isOpen ? "true" : "false";

    if (data?.session_exists) {
      text.textContent = "الحصة مسجلة — مغلقة تمامًا عند ولاء";
      button.textContent = "مغلقة عند ولاء";
      button.disabled = true;
    } else if (isOpen) {
      text.textContent = "ولاء مسموح لها بتسجيل نقاط هذه الحصة";
      button.textContent = "إغلاق الحصة عند ولاء";
      button.disabled = false;
    } else {
      text.textContent = "ولاء لا تستطيع فتح أو تسجيل نقاط هذه الحصة";
      button.textContent = "فتح الحصة عند ولاء";
      button.disabled = false;
    }

    return data;
  } catch (error) {
    if (!isCurrent()) return null;
    console.error("Walaa access load error:", error);
    text.textContent = "تعذر التحقق من صلاحية ولاء";
    button.textContent = "إعادة المحاولة";
    button.disabled = false;
    return null;
  }
}

async function toggleWalaaSessionAccess() {
  const group = groupById($("groupSelect")?.value || "");
  const sessionDate = $("sessionDate")?.value;
  const box = $("walaaSessionAccessBox");

  if (!group?.dbId || !sessionDate || !box) {
    showToast("اختر المجموعة والتاريخ أولًا");
    return;
  }

  if (sessionDate !== localDateISO()) {
    showToast(
      "فتح الحصة عند ولاء متاح لحصة اليوم فقط — غيّر التاريخ إلى اليوم أولًا"
    );
    return;
  }

  const shouldOpen = box.dataset.isOpen !== "true";

  try {
    const supabase = await getSupabase();
    let { data, error } = await supabase.rpc(
      "set_manager_points_session_access_for_attendance_editor",
      {
        p_group_id: group.dbId,
        p_session_date: sessionDate,
        p_is_open: shouldOpen
      }
    );

    const missingEditorRpc = error && (
      error.code === "PGRST202" ||
      /set_manager_points_session_access_for_attendance_editor/i.test(String(error.message || ""))
    );

    if (missingEditorRpc) {
      ({ data, error } = await supabase.rpc(
        "set_manager_points_session_access",
        {
          p_group_id: group.dbId,
          p_session_date: sessionDate,
          p_is_open: shouldOpen
        }
      ));
    }

    if (error) throw error;

    if (data?.ok === false) {
      showToast(data?.message || "تعذر تغيير صلاحية ولاء");
    } else {
      showToast(
        shouldOpen
          ? "تم فتح الحصة عند ولاء"
          : "تم إغلاق الحصة عند ولاء"
      );
    }

    await refreshWalaaSessionAccessControl();
  } catch (error) {
    console.error("Walaa access update error:", error);
    showToast("تعذر تغيير صلاحية ولاء");
  }
}

function canonicalPendingPointReason(point) {
  return String(point?.reason_text || point?.reason_key || "نقاط")
    .replace(/^تراجع عن:\s*/u, "")
    .trim() || "نقاط";
}

function aggregatePendingPointRows(rows = []) {
  const result = [];
  const boardGroups = new Map();

  for (const point of rows) {
    const pointStatus = String(point?.status || "pending");
    const isBoardPoint =
      ["pending", "approved"].includes(pointStatus) &&
      /^teacher_board_/i.test(String(point?.reason_key || ""));

    if (!isBoardPoint) {
      result.push(point);
      continue;
    }

    const reasonText = canonicalPendingPointReason(point);
    const key = `${String(point.student_id || "")}::${reasonText}`;
    let aggregate = boardGroups.get(key);

    if (!aggregate) {
      aggregate = {
        ...point,
        id: `teacher-board:${String(point.student_id || "")}:${encodeURIComponent(reasonText)}`,
        points: 0,
        reason_key: `teacher_board_reason_${encodeURIComponent(reasonText)}`,
        reason_text: reasonText,
        source_ids: [],
        source_rows: [],
        approved_points: 0,
        record_count: 0,
        aggregated: true
      };
      boardGroups.set(key, aggregate);
      result.push(aggregate);
    }

    aggregate.points += Number(point.points || 0);
    aggregate.source_ids.push(String(point.id || ""));
    aggregate.source_rows.push({
      id: String(point.id || ""),
      points: Number(point.points || 0),
      status: pointStatus
    });
    if (pointStatus === "approved") {
      aggregate.approved_points += Number(point.points || 0);
    }
    aggregate.record_count += 1;
    aggregate.status = aggregate.source_rows.every(
      source => source.status === "approved"
    ) ? "approved" : "pending";
  }

  return result;
}

function pendingPointItemSignature(point) {
  const sourceSignature = Array.isArray(point?.source_rows)
    ? point.source_rows
        .map(source => [source.id, source.points, source.status].join(":"))
        .join(",")
    : "";

  return [
    Number(point?.points || 0),
    String(point?.status || "pending"),
    String(point?.reason_text || "نقاط"),
    Number(point?.record_count || 1),
    sourceSignature
  ].join("|");
}

function pendingPointReviewPlan(sourceRows = [], desiredTotal = 0) {
  const sources = sourceRows.map(source => ({
    id: String(source?.id || ""),
    points: Number(source?.points || 0),
    status: String(source?.status || "pending")
  })).filter(source => source.id);
  const approvedTotal = sources
    .filter(source => source.status === "approved")
    .reduce((total, source) => total + source.points, 0);
  const pendingSources = sources.filter(
    source => source.status !== "approved"
  );

  if (!pendingSources.length) return [];

  if (Number(desiredTotal) === 0 && approvedTotal === 0) {
    return pendingSources.map(source => ({
      id: source.id,
      action: "delete",
      points: null
    }));
  }

  const currentPendingTotal = pendingSources.reduce(
    (total, source) => total + source.points,
    0
  );
  const targetPendingTotal = Number(desiredTotal) - approvedTotal;
  const correction = targetPendingTotal - currentPendingTotal;

  return pendingSources.map((source, index) => {
    const points = source.points + (index === 0 ? correction : 0);
    return points === 0
      ? { id: source.id, action: "delete", points: null }
      : { id: source.id, action: "approve", points };
  });
}

function pendingPointItemHtml(point) {
  const reasonText = String(point.reason_text || "نقاط");
  const safeReason = escapeHtml(reasonText);
  const safeId = escapeHtml(String(point.id || ""));
  const signature = escapeHtml(pendingPointItemSignature(point));
  const sourceRows = Array.isArray(point.source_rows)
    ? point.source_rows
    : [{
        id: String(point.id || ""),
        points: Number(point.points || 0),
        status: String(point.status || "pending")
      }];
  const encodedSources = escapeHtml(
    encodeURIComponent(JSON.stringify(sourceRows))
  );
  const recordLabel = point.aggregated && Number(point.record_count || 0) > 1
    ? ` (${Number(point.record_count)} تسجيلات)`
    : "";

  return `
    <div
      class="pending-point-item"
      data-pending-id="${safeId}"
      data-pending-signature="${signature}"
      data-pending-status="${escapeHtml(point.status || "pending")}"
      data-pending-reason="${safeReason}"
      data-pending-sources="${encodedSources}"
      data-pending-aggregated="${point.aggregated ? "true" : "false"}"
      style="
        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:5px;
        margin-bottom:3px;
        min-height:28px;
      "
    >
      <span
        style="
          font-size:12px;
          white-space:nowrap;
          overflow:hidden;
          text-overflow:ellipsis;
          flex:1;
        "
        title="${safeReason}${recordLabel}"
      >
        ${Number(point.points || 0) < 0 ? "خصم — " : ""}${safeReason}${recordLabel}
      </span>

      <input
        class="pending-point-value"
        dir="ltr"
        type="number"
        step="1"
        value="${Number(point.points || 0)}"
        ${point.status === "approved" ? "disabled" : ""}
        style="
          width:52px;
          height:27px;
          padding:1px 4px;
          text-align:center;
          flex:none;
        "
      >
    </div>
  `;
}

async function syncPendingPointItemsFromServer(
  supabase,
  group,
  sessionDate
) {
  const { data, error } = await supabase.rpc(
    "get_owner_pending_session_points",
    {
      p_group_id: group.dbId,
      p_session_date: sessionDate
    }
  );

  if (error) {
    console.error("Pending points refresh error:", error);
    return { added: 0, orphan: 0, error };
  }

  const sourceRows = data || [];
  const rows = aggregatePendingPointRows(sourceRows);
  const existingItems = new Map(
    [...document.querySelectorAll("#attendanceBody .pending-point-item")]
      .map(item => [String(item.dataset.pendingId || ""), item])
  );

  let added = 0;
  let updated = 0;
  let orphan = 0;

  for (const point of rows) {
    const studentRow = document.querySelector(
      `#attendanceBody tr[data-id="${point.student_id}"]`
    );
    const list = studentRow?.querySelector(
      ".pending-points-list"
    );

    if (!list) {
      orphan += 1;
      continue;
    }

    const pointId = String(point.id || "");
    const existing = existingItems.get(pointId);
    const signature = pendingPointItemSignature(point);
    if (existing) {
      if (String(existing.dataset.pendingSignature || "") !== signature) {
        existing.outerHTML = pendingPointItemHtml(point);
        updated += 1;
      }
      continue;
    }

    list.insertAdjacentHTML(
      "beforeend",
      pendingPointItemHtml(point)
    );
    existingItems.set(pointId, list.lastElementChild);
    added += 1;
  }

  return { added, updated, changed: added + updated, orphan, rows, sourceRows };
}

async function refreshManagerPointsAccessLive() {
  if (
    managerPointsLiveSyncBusy ||
    managerPointsSaving ||
    managerPointsAccessLoading ||
    document.hidden ||
    !$("points")?.classList.contains("active-page") ||
    !$("managerPointsWorkspace")
  ) {
    return;
  }

  const group = groupById($("managerPointsGroup")?.value || "");
  if (!group?.dbId) return;

  managerPointsLiveSyncBusy = true;

  try {
    await refreshManagerPointsAccess({silent: true});
  } finally {
    managerPointsLiveSyncBusy = false;
  }
}

async function refreshAttendancePendingPointsLive() {
  if (
    attendancePendingPointsLiveSyncBusy ||
    document.hidden ||
    !$("attendance")?.classList.contains("active-page") ||
    $("saveAttendanceBtn")?.dataset.saving === "true"
  ) {
    return;
  }

  const canEditAccount =
    currentAppRole === "owner" || attendanceAccountEditAllowed;
  if (!canEditAccount) return;

  const sessionDate = $("sessionDate")?.value || "";
  if (!sessionDate || sessionDate !== localDateISO()) return;

  const group = groupById($("groupSelect")?.value || "");
  const attendanceBody = $("attendanceBody");
  if (!group?.dbId || !attendanceBody) return;

  const expectedDraftKey = `${group.id}::${sessionDate}`;
  if (
    attendanceBody.dataset.workspaceDraftKey !== expectedDraftKey ||
    !attendanceBody.querySelector("tr[data-id]")
  ) {
    return;
  }

  attendancePendingPointsLiveSyncBusy = true;

  try {
    const supabase = await getSupabase();
    const result = await syncPendingPointItemsFromServer(
      supabase,
      group,
      sessionDate
    );

    if (result?.error) throw result.error;

    if (Number(result?.orphan || 0) > 0) {
      console.warn(
        "Pending points exist for students not rendered in this attendance view"
      );
    }

    if (Number(result?.changed || 0) > 0) {
      scheduleWorkspaceDraftSave();
      showToast(
        `تم تحديث ${Number(result.changed)} إجمالي نقاط من السبورة`
      );
    }
  } catch (error) {
    console.warn("Live pending points refresh error:", error);
  } finally {
    attendancePendingPointsLiveSyncBusy = false;
  }
}

async function refreshAttendanceDateAfterDayChange() {
  const currentLocalDay = localDateISO();
  const previousLocalDay = attendanceObservedLocalDay || currentLocalDay;
  const dayChanged = currentLocalDay !== previousLocalDay;

  if (dayChanged) {
    const todayText = $("todayText");
    if (todayText) {
      todayText.textContent = new Date().toLocaleDateString(
        "ar-EG",
        { weekday: "long", year: "numeric", month: "long", day: "numeric" }
      );
    }
  }

  const dateInput = $("sessionDate");
  const canManageAttendance =
    currentAppRole === "owner" || attendanceAccountEditAllowed === true;
  const selectedDate = String(dateInput?.value || "");
  const shouldFollowToday =
    attendanceDateAutoFollowToday ||
    !selectedDate ||
    (dayChanged && selectedDate === previousLocalDay);

  attendanceObservedLocalDay = currentLocalDay;

  if (
    !dateInput ||
    !canManageAttendance ||
    attendanceDateRolloverBusy ||
    !shouldFollowToday ||
    selectedDate === currentLocalDay
  ) {
    return false;
  }

  attendanceDateRolloverBusy = true;

  try {
    // Save unsaved rows under the old date first, then immediately
    // persist the new date so a crash/refresh cannot restore yesterday.
    saveWorkspaceDraftNow();
    dateInput.value = currentLocalDay;
    attendanceDateAutoFollowToday = true;
    saveWorkspaceDraftNow();

    if ($("attendance")?.classList.contains("active-page")) {
      await loadAttendance();
    }

    scheduleWorkspaceDraftSave();
    return true;
  } catch (error) {
    console.error("Attendance date rollover error:", error);
    return false;
  } finally {
    attendanceDateRolloverBusy = false;
  }
}

async function runAttendanceLiveSync() {
  const dateRolledOver = await refreshAttendanceDateAfterDayChange();

  if (dateRolledOver) return;

  await Promise.allSettled([
    refreshManagerPointsAccessLive(),
    refreshAttendancePendingPointsLive()
  ]);
}

let attendanceArrearsPaymentStudentId = "";
let attendanceArrearsPaymentSaving = false;

function updateAttendanceArrearsAmountPreview() {
  const student = students.find(
    item =>
      String(item.id) ===
      String(attendanceArrearsPaymentStudentId)
  );
  const input = $("attendanceArrearsAmount");
  const amount = Number(input?.value || 0);
  const currentDue = Number(student?.dueAmount || 0);
  const valid =
    Number.isFinite(amount) &&
    amount > 0 &&
    amount <= currentDue;
  const amountPreview = $("attendanceArrearsAmountPreview");
  const remainingPreview = $("attendanceArrearsRemainingPreview");
  const confirmButton = $("attendanceArrearsConfirmBtn");

  if (amountPreview) {
    amountPreview.textContent = valid
      ? `${amount.toFixed(2)} جنيه`
      : "اكتب المبلغ أولًا";
  }

  if (remainingPreview) {
    remainingPreview.textContent = valid
      ? `المتبقي بعد السداد: ${Math.max(
          currentDue - amount,
          0
        ).toFixed(2)} جنيه`
      : `إجمالي المتأخر الحالي: ${currentDue.toFixed(2)} جنيه`;
  }

  if (confirmButton && !attendanceArrearsPaymentSaving) {
    confirmButton.disabled = !valid;
    confirmButton.textContent = valid
      ? `تأكيد سداد ${amount.toFixed(2)} جنيه`
      : "تأكيد السداد";
  }
}

function updateAttendanceArrearsRow(studentId) {
  const student = students.find(
    item => String(item.id) === String(studentId)
  );
  const row = document.querySelector(
    `#attendanceBody tr[data-id="${studentId}"]`
  );

  if (!student || !row) return;

  const dueAmount = Number(student.dueAmount || 0);
  const dueCount = row.querySelector(".attendance-due-count");
  const dueAmountText = row.querySelector(".attendance-due-amount");
  const payButton = row.querySelector(".attendance-pay-arrears-btn");

  if (dueCount) {
    dueCount.textContent = `${Number(student.dueSessions || 0)} / 3`;
    dueCount.classList.toggle(
      "red",
      Number(student.dueSessions || 0) >= 3
    );
  }

  if (dueAmountText) {
    dueAmountText.textContent = `${dueAmount.toFixed(2)} ج`;
  }

  if (payButton) {
    payButton.disabled = dueAmount <= 0;
    payButton.textContent =
      dueAmount > 0 ? "سداد المتأخر" : "لا يوجد متأخر";
  }
}

function closeAttendanceArrearsDialog() {
  if (attendanceArrearsPaymentSaving) return;

  attendanceArrearsPaymentStudentId = "";
  $("attendanceArrearsDialog")?.close();
}

function openAttendanceArrearsDialog(studentId) {
  const canEditAccount =
    currentAppRole === "owner" ||
    attendanceAccountEditAllowed;

  if (!canEditAccount) {
    showToast("ليس لديك صلاحية لتسجيل السداد");
    return;
  }

  const student = students.find(
    item => String(item.id) === String(studentId)
  );

  if (!student) {
    showToast("تعذر العثور على الطالب");
    return;
  }

  const dueAmount = Number(student.dueAmount || 0);

  if (dueAmount <= 0) {
    showToast("لا توجد متأخرات على الطالب");
    updateAttendanceArrearsRow(student.id);
    return;
  }

  attendanceArrearsPaymentStudentId = String(student.id);

  $("attendanceArrearsStudentName").textContent =
    student.name || "الطالب";
  $("attendanceArrearsCurrentDue").textContent =
    `${dueAmount.toFixed(2)} جنيه`;

  const amountInput = $("attendanceArrearsAmount");
  amountInput.value = "";
  amountInput.max = dueAmount.toFixed(2);
  amountInput.placeholder =
    `اكتب المبلغ المستلم — بحد أقصى ${dueAmount.toFixed(2)} جنيه`;

  $("attendanceArrearsMethod").value = "cash";
  updateAttendanceArrearsAmountPreview();
  $("attendanceArrearsDialog")?.showModal();

  requestAnimationFrame(() => {
    amountInput.focus();
  });
}

async function registerAttendanceRowArrearsPayment() {
  if (attendanceArrearsPaymentSaving) return;

  const student = students.find(
    item =>
      String(item.id) ===
      String(attendanceArrearsPaymentStudentId)
  );

  if (!student) {
    showToast("تعذر العثور على الطالب");
    return;
  }

  const currentDue = Number(student.dueAmount || 0);
  const amount = Number($("attendanceArrearsAmount")?.value || 0);
  const method = $("attendanceArrearsMethod")?.value || "cash";

  if (!Number.isFinite(amount) || amount <= 0) {
    showToast("أدخل مبلغًا صحيحًا");
    return;
  }

  if (amount > currentDue) {
    showToast(
      `المبلغ أكبر من المتأخر الحالي (${currentDue.toFixed(2)} جنيه)`
    );
    return;
  }

  const confirmButton = $("attendanceArrearsConfirmBtn");

  try {
    attendanceArrearsPaymentSaving = true;

    if (confirmButton) {
      confirmButton.disabled = true;
      confirmButton.textContent = "جاري تسجيل السداد...";
    }

    const supabase = await getSupabase();

    const {
      data: freshBalance,
      error: balanceError
    } = await supabase.rpc(
      "get_student_due_balance",
      { p_student_id: student.id }
    );

    if (balanceError) throw balanceError;

    const freshDue = Number(freshBalance?.due_amount || 0);
    const balanceGroup = groupById(student.group);

    student.dueAmount = freshDue;
    student.dueSessions =
      balanceGroup?.price
        ? Math.ceil(freshDue / Number(balanceGroup.price))
        : 0;
    updateAttendanceArrearsRow(student.id);

    if (freshDue <= 0) {
      attendanceArrearsPaymentStudentId = "";
      $("attendanceArrearsDialog")?.close();
      showToast("تم سداد المتأخرات بالفعل ولا يوجد مبلغ مستحق");
      return;
    }

    if (amount > freshDue) {
      $("attendanceArrearsAmount").max = freshDue.toFixed(2);
      $("attendanceArrearsAmount").value = "";
      $("attendanceArrearsCurrentDue").textContent =
        `${freshDue.toFixed(2)} جنيه`;
      updateAttendanceArrearsAmountPreview();
      showToast(
        "تغير المتأخر من جهاز آخر؛ راجع المبلغ ثم أكد مرة أخرى"
      );
      return;
    }

    const remainingAfterPayment = Math.max(
      freshDue - amount,
      0
    );
    const confirmed = window.confirm(
      `تأكيد العملية:\n` +
      `سيتم تسجيل سداد ${amount.toFixed(2)} جنيه للطالبة/الطالب ${student.name}.\n` +
      `إجمالي المتأخر: ${freshDue.toFixed(2)} جنيه.\n` +
      `المتبقي بعد السداد: ${remainingAfterPayment.toFixed(2)} جنيه.`
    );

    if (!confirmed) return;

    const { data, error } = await supabase.rpc(
      "pay_student_due_balance",
      {
        p_student_id: student.id,
        p_amount: amount,
        p_payment_method: method
      }
    );

    if (error) throw error;

    const remainingDue = Number(data?.remaining_due || 0);
    const group = groupById(student.group);

    student.dueAmount = remainingDue;
    student.dueSessions =
      group?.price
        ? Math.ceil(remainingDue / Number(group.price))
        : 0;

    updateAttendanceArrearsRow(student.id);

    if (
      String($("attendancePaymentStudent")?.value || "") ===
      String(student.id)
    ) {
      $("attendanceDueAmount").textContent =
        `${remainingDue.toFixed(2)} جنيه`;
    }

    attendanceArrearsPaymentStudentId = "";
    $("attendanceArrearsDialog")?.close();

    const receiptText = data?.receipt_number
      ? ` — إيصال رقم ${data.receipt_number}`
      : "";

    showToast(
      `تم سداد ${amount.toFixed(2)} جنيه، المتبقي ${remainingDue.toFixed(2)} جنيه${receiptText}`
    );
  } catch (error) {
    console.error("Attendance row arrears payment error:", error);
    showToast(error?.message || "تعذر تسجيل سداد المتأخر");
  } finally {
    attendanceArrearsPaymentSaving = false;
    updateAttendanceArrearsAmountPreview();
  }
}

function attendanceRowExpectsPackage(
  student,
  savedAttendance,
  sessionDate,
  billing
) {
  if (billing === "free" || billing === "separate") return false;
  if (savedAttendance?.package_consumed === true) {
    return true;
  }

  if (
    savedAttendance &&
    ["paid", "free"].includes(savedAttendance.payment_status)
  ) {
    return false;
  }

  return studentPackageEligibleForDate(student, sessionDate);
}

function attendancePaymentControlMarkup(
  student,
  savedAttendance,
  sessionDate,
  billing
) {
  if (billing === "free") return '<strong>حصة مجانية</strong><input type="hidden" class="payment-status" value="free">';
  const packageConsumed =
    savedAttendance?.package_consumed === true;
  const expectsPackage = attendanceRowExpectsPackage(
    student,
    savedAttendance,
    sessionDate, billing
  );

  if (billing === "package" && !expectsPackage) return '<strong>تحتاج باقة سارية</strong><input type="hidden" class="payment-status" value="paid">';
  if (expectsPackage) {
    const remaining = Number(student.packageSessions || 0);
    return `
      <div class="attendance-package-payment">
        <strong>
          ${packageConsumed
            ? "تم الخصم من الباقة"
            : "من الباقة عند الحفظ"}
        </strong>
        <small>
          ${packageConsumed
            ? `المتبقي الآن: ${remaining} حصة`
            : `الرصيد قبل الحصة: ${remaining} حصة`}
        </small>
        <input
          type="hidden"
          class="payment-status"
          value="paid"
        >
      </div>
    `;
  }

  return `
    <div class="attendance-standard-payment">
      ${!billing && student.packageWasDepleted && Number(student.packageSessions || 0) === 0
        ? "<small>رصيد الباقة السابقة خلص</small>" : ""}
      <select class="payment-status">
        <option value="paid">دفع الآن</option>
        <option value="due">إضافة للحساب</option>
        <option value="free">حصة مجانية</option>
      </select>
      ${billing === "separate" ? "" : `<button
        type="button"
        class="attendance-open-package-btn"
        data-student-id="${student.id}"
      >
        تسجيل باقة
      </button>`}
    </div>
  `;
}

function openSessionPackageForStudent(studentId) {
  const student = students.find(
    item => String(item.id) === String(studentId)
  );
  const group = student ? groupById(student.group) : null;

  if (!student || !group) {
    showToast("تعذر العثور على بيانات الطالب");
    return;
  }

  $("packagePaymentGrade").value = group.grade || "";
  filterPackagePaymentStudents();
  $("packagePaymentStudent").value = String(student.id);
  resetPackagePurchaseSessionCount();
  updateSessionPackageSummary();
  $("sessionPackagePanel")?.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

function refreshAttendanceRowPackageState(studentId) {
  const student = students.find(
    item => String(item.id) === String(studentId)
  );
  const row = document.querySelector(
    `#attendanceBody tr[data-id="${studentId}"]`
  );
  const sessionDate = $("sessionDate")?.value || "";
  const group = groupById($("groupSelect")?.value || "");
  const existingPaymentStatus =
    row?.dataset.existingPaymentStatus || "";

  if (
    !student ||
    !row ||
    ["separate", "free"].includes(group?.oneOffBilling) ||
    ["paid", "free"].includes(existingPaymentStatus) ||
    !studentPackageEligibleForDate(student, sessionDate)
  ) {
    return;
  }

  row.dataset.packageExpected = "true";
  const paymentCell = row.querySelector(".payment-cell");

  if (paymentCell) {
    paymentCell.innerHTML = attendancePaymentControlMarkup(
      student,
      null,
      sessionDate, group?.oneOffBilling
    );
  }
}

const cairoRosterClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
});

function studentBelongsToAttendanceRoster(student, sessionDate, startTime) {
  if (!student.createdAt || !startTime) return true;
  const created = new Date(student.createdAt);
  if (Number.isNaN(created.getTime())) return true;
  const parts = Object.fromEntries(cairoRosterClock.formatToParts(created)
    .map(({type, value}) => [type, value]));
  const createdInCairo = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  const sessionStart = `${sessionDate}T${startTime}`;
  if (createdInCairo !== sessionStart) return createdInCairo < sessionStart;
  // Postgres stores sub-second precision, so an exact-second cutoff excludes
  // students created even a fraction of a second after that cutoff.
  return !/\.[0-9]*[1-9][0-9]*(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(student.createdAt);
}

let attendanceExclusionSaving = 0;

async function changeAttendanceExclusion(select, supabase, group, date) {
  const row = select.closest("tr");
  const wasExcluded = row.dataset.attendanceExcluded === "true";
  const excluded = select.value === "not_required";
  if (wasExcluded === excluded) return;
  const revert = () => { select.value = wasExcluded ? "not_required" : (row.dataset.lastAttendanceStatus || "present"); };
  select.disabled = true;
  attendanceExclusionSaving++;
  try {
    const args = { p_group_id: group.dbId, p_session_date: date, p_student_id: row.dataset.id, p_excluded: excluded };
    let response = await supabase.rpc("set_session_attendance_exclusion", args);
    if (response.error?.message === "EXCLUSION_HAS_PENDING_POINTS") {
      if (!window.confirm("فيه نقاط مسجلة للطالب في الحصة دي. تأكيد الاستبعاد وإلغاء نقاط الحصة دي؟")) {
        revert();
        return;
      }
      response = await supabase.rpc("set_session_attendance_exclusion", { ...args, p_cancel_pending: true });
    }
    if (response.error) throw response.error;
    row.dataset.attendanceExcluded = String(excluded);
    if (excluded) row.querySelector(".pending-points-list")?.replaceChildren();
    window.teacherReader?.refreshRoster?.();
    saveWorkspaceDraftNow();
    showToast(excluded ? "الطالب غير مطلوب حضوره في الحصة دي" : "الطالب رجع لكشف الحصة");
  } catch (error) {
    revert();
    showToast(error?.message === "ATTENDANCE_ALREADY_SAVED" ? "الحضور محفوظ بالفعل؛ لا يمكن استبعاد الطالب من هذه الحصة" :
      error?.message === "SESSION_NOT_ON_SCHEDULE" ? "الحصة غير موجودة في الجدول في التاريخ المختار" : "تعذر تعديل كشف الحصة");
  } finally {
    select.disabled = false;
    attendanceExclusionSaving--;
  }
}

let attendanceFollowupRequest = 0;

async function loadAttendanceFollowup(supabase) {
  const panel = $("attendanceFollowup");
  if (!panel || !$("attendance")?.classList.contains("active-page")) return;
  const request = ++attendanceFollowupRequest;
  const userId = currentAuthenticatedUserId;
  const current = () => request === attendanceFollowupRequest && userId === currentAuthenticatedUserId;
  try {
    const { data, error } = await supabase.rpc("get_attendance_sessions_to_finish");
    if (error) throw error;
    if (!current()) return;
    const rows = (data || []).flatMap(item => {
      const group = groups.find(candidate => candidate.dbId === item.group_id);
      return group ? [{group, date: item.session_date, count: item.students_with_points}] : [];
    });
    const list = $("attendanceFollowupList");
    list.replaceChildren();
    for (const row of rows) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary-btn";
      button.textContent = `${row.group.name} · ${row.date} · ${row.count} طالب له نقاط`;
      button.addEventListener("click", () => {
        if (attendanceCloseInProgress || attendanceExclusionSaving) {
          showToast("انتظر اكتمال حفظ التعديلات الحالية");
          return;
        }
        saveWorkspaceDraftNow();
        $("groupSelect").value = row.group.id;
        $("sessionDate").value = row.date;
        void loadAttendance();
      });
      list.append(button);
    }
    $("attendanceFollowupTitle").textContent = `حصص فيها نقاط ولسه ما اتقفلتش (${rows.length})`;
    panel.hidden = !rows.length;
  } catch {
    if (current()) panel.hidden = true;
  }
}

async function loadAttendance(){
  const loadVersion = ++attendanceLoadVersion;
  const groupId = $("groupSelect")?.value || "";
  const selectedSessionDateAtStart = $("sessionDate")?.value || "";
  const group = groupById(groupId);
  if (!group || !selectedSessionDateAtStart) return;
  if (group.oneOffDate && group.oneOffDate !== selectedSessionDateAtStart) {
    $("attendanceBody").innerHTML = `<tr><td colspan="6">ميعاد الحصة الإضافية يوم ${escapeHtml(group.oneOffDate)}</td></tr>`;
    return;
  }

  const isCurrentAttendanceLoad = () =>
    loadVersion === attendanceLoadVersion &&
    String($("groupSelect")?.value || "") === String(groupId) &&
    String($("sessionDate")?.value || "") === String(selectedSessionDateAtStart);

  const supabase = await getSupabase();
  if (!isCurrentAttendanceLoad()) return;
  void loadAttendanceFollowup(supabase);

const isOwner = currentAppRole === "owner";

if (!isCurrentAttendanceLoad()) return;
const canEditAccount =
  isOwner || attendanceAccountEditAllowed;

$("sessionPackagePanel")?.classList.toggle(
  "hidden",
  !canEditAccount
);

void refreshWalaaSessionAccessControl();

  $("selectedPrice").innerHTML = isOwner
  ? `سعر الحصة: <b>${group.price} جنيه</b>`
  : "";

// لو الحصة موجودة بالفعل، نحمل بيانات الحضور والحساب المحفوظة
// قبل عرض الصفوف حتى لا تعود القيم الافتراضية (حاضر / دفع الآن)
// وتكتب فوق البيانات الحقيقية عند استكمال حصة معلقة.
let existingSessionForLoad = null;
let existingAttendanceByStudent = new Map();
let excludedStudents = new Set();

try {
  const sessionDate = selectedSessionDateAtStart;
  const startTime = normalizeSessionStartTime(
    groupSessionStartTime(group, sessionDate)
  );

  if (group.dbId && sessionDate) {
    const { session: sessionData } = await findSessionForGroupDate(
      supabase,
      group.dbId,
      sessionDate,
      startTime,
      "id, status, start_time"
    );

    if (!isCurrentAttendanceLoad()) return;
    existingSessionForLoad = sessionData || null;
    const { data: exclusions, error: exclusionError } = await supabase.rpc("get_session_attendance_exclusions", {
      p_group_id: group.dbId, p_session_date: sessionDate
    });
    if (!isCurrentAttendanceLoad()) return;
    if (exclusionError) throw exclusionError;
    excludedStudents = new Set((exclusions || []).map(String));

    if (existingSessionForLoad?.id) {
      const { data: attendanceData, error: attendanceLoadError } = await supabase.rpc(
        "get_attendance_workspace_rows", { p_session_id: existingSessionForLoad.id }
      );

      if (!isCurrentAttendanceLoad()) return;
      if (attendanceLoadError) throw attendanceLoadError;

      existingAttendanceByStudent = new Map(
        (attendanceData || []).map(item => [String(item.student_id), item])
      );
    }
  }
} catch (error) {
  console.error("Existing attendance restore error:", error);
  showToast("تعذر تحميل بيانات الحصة المحفوظة");
  return;
}

let pendingManagerPoints = [];
if (canEditAccount && existingSessionForLoad?.status !== "completed") {
  // Points enrich the roster. A slow/unavailable points request should not hide student names.
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 2000);
  try {
    const { data, error } = await supabase.rpc("get_owner_pending_session_points", {
      p_group_id: group.dbId,
      p_session_date: selectedSessionDateAtStart
    }).abortSignal(controller.signal);
    if (error) throw error;
    pendingManagerPoints = aggregatePendingPointRows(data || []);
  } catch (error) {
    console.warn("Pending points unavailable while opening attendance:", error);
  } finally {
    window.clearTimeout(timeout);
  }
  if (!isCurrentAttendanceLoad()) return;
}

const selectedSessionDate = selectedSessionDateAtStart;

const expectedSessionTime = normalizeSessionStartTime(
  existingSessionForLoad
    ? existingSessionForLoad.start_time || "00:00:00"
    : groupSessionStartTime(group, selectedSessionDate)
);

const currentGroupStudents = students.filter(student =>
  studentInGroup(student, group, selectedSessionDate) &&
  studentBelongsToAttendanceRoster(student, selectedSessionDate, expectedSessionTime)
);

// عضوية الحصة Snapshot وليست عضوية المجموعة الحالية فقط.
// لو الطالب اتنقل بعد بدء/انتهاء الحصة وقبل إغلاقها، نحتفظ به في
// شاشة الحصة إذا كان له حضور محفوظ أو نقاط معلقة على نفس الحصة.
const sessionStudentIds = new Set([
  ...existingAttendanceByStudent.keys(),
  ...pendingManagerPoints.map(point => String(point.student_id || ""))
].filter(Boolean));

const sessionSnapshotStudents = students.filter(student =>
  sessionStudentIds.has(String(student.id))
);

const listById = new Map(
  currentGroupStudents.map(student => [String(student.id), student])
);

sessionSnapshotStudents.forEach(student => {
  listById.set(String(student.id), student);
});

const list = rankStudentsByPoints(existingSessionForLoad?.status === "completed"
  ? [...listById.values()].filter(student => existingAttendanceByStudent.has(String(student.id)))
  : [...listById.values()]);

  if (!isCurrentAttendanceLoad()) return;

  const attendanceBody = $("attendanceBody");
  attendanceBody.dataset.workspaceDraftKey = `${groupId}::${selectedSessionDate}`;
  attendanceBody.dataset.rosterStartTime = expectedSessionTime || "";
  attendanceBody.dataset.rosterRetainedIds = [...sessionStudentIds].join(",");
  attendanceBody.dataset.rosterCompleted = String(existingSessionForLoad?.status === "completed");
  $("attendanceBody").innerHTML = list.length ? list.map(s=>`
    <tr
      data-id="${s.id}"
      data-attendance-excluded="${excludedStudents.has(String(s.id))}"
      data-package-expected="${attendanceRowExpectsPackage(
        s,
        existingAttendanceByStudent.get(String(s.id)),
        selectedSessionDate, group.oneOffBilling
      )}"
      data-package-consumed="${existingAttendanceByStudent.get(String(s.id))?.package_consumed === true}"
      data-existing-payment-status="${existingAttendanceByStudent.get(String(s.id))?.payment_status || ""}"
    >
      <td class="attendance-student-cell"><div class="student-name">${s.name}</div><div class="student-sub">${s.school}</div></td>
      <td data-label="الحضور">
        <select class="attendance-status">
          <option value="present">حاضر</option>
          <option value="late">متأخر</option>
          <option value="very_late">متأخر جدًا</option>
          <option value="absent">غائب</option>
          <option value="excused">غائب بعذر</option>
          ${canEditAccount && !existingAttendanceByStudent.has(String(s.id)) ? '<option value="not_required">غير مطلوب حضوره</option>' : ""}
        </select>
      </td>
      ${canEditAccount ? `
  <td class="payment-cell" data-label="الحساب">
    ${attendancePaymentControlMarkup(
      s,
      existingAttendanceByStudent.get(String(s.id)),
      selectedSessionDate, group.oneOffBilling
    )}
  </td>

  <td data-label="المتأخر">
    <div class="attendance-arrears-cell">
      <span class="badge attendance-due-count ${s.dueSessions >= 3 ? "red" : ""}">
        ${s.dueSessions} / 3
      </span>
      <small class="attendance-due-amount">
        ${Number(s.dueAmount || 0).toFixed(2)} ج
      </small>
      <button
        type="button"
        class="attendance-pay-arrears-btn"
        data-student-id="${escapeHtml(s.id)}"
        ${Number(s.dueAmount || 0) <= 0 ? "disabled" : ""}
      >
        ${Number(s.dueAmount || 0) > 0 ? "سداد المتأخر" : "لا يوجد متأخر"}
      </button>
    </div>
  </td>
` : `
  <td class="attendance-empty-mobile"></td>
  <td class="attendance-empty-mobile"></td>
`}
      <td data-label="رصيد النقاط" class="attendance-points-balance"><b>${s.points}</b></td>
    <td data-label="نقاط الحصة" class="attendance-session-points-cell">
  
    <div class="session-points-box">

  <strong class="mobile-points-student-name">
    ${s.name}
  </strong>

  <div
    style="
      display:flex;
      align-items:center;
      gap:6px;
      margin-bottom:5px;
    "
  >
    <strong
      style="
        font-size:13px;
        white-space:nowrap;
      "
    >
      النقاط
    </strong>

    <input
      class="session-manual-points"
      dir="ltr"
      aria-label="النقاط اليدوية. العدد السالب خصم"
      type="number"
      step="1"
      value="0"
      style="
        width:55px;
        height:30px;
        padding:2px 5px;
        text-align:center;
      "
    >
  </div>

  <div
    class="pending-points-list"
    style="
      max-height:82px;
      overflow-y:auto;
      overflow-x:hidden;
      padding-left:2px;
    "
  >
    ${
      pendingManagerPoints.filter(
        point =>
          String(point.student_id) ===
          String(s.id)
      ).length

        ? pendingManagerPoints
            .filter(
              point =>
                String(point.student_id) ===
                String(s.id)
            )
            .map(point => pendingPointItemHtml(point))
            .join("")

        : ""
    }
  </div>

</div>
</td>
      <td class="attendance-whatsapp-cell"><button class="whatsapp-btn" onclick="sendWhatsApp('${s.id}')">واتساب</button></td>
    </tr>`).join("") : `<tr><td colspan="6">لا يوجد طلاب في هذه المجموعة بعد.</td></tr>`;
    document
  .querySelectorAll("#attendanceBody .attendance-pay-arrears-btn")
  .forEach(button => {
    button.addEventListener("click", () => {
      openAttendanceArrearsDialog(button.dataset.studentId);
    });
  });

    document
  .querySelectorAll("#attendanceBody .attendance-open-package-btn")
  .forEach(button => {
    button.addEventListener("click", () => {
      openSessionPackageForStudent(button.dataset.studentId);
    });
  });

    document
  .querySelectorAll("#attendanceBody .attendance-status")
  .forEach(select => {

    const row = select.closest("tr");
    const savedAttendance = row
      ? existingAttendanceByStudent.get(String(row.dataset.id))
      : null;

    if (savedAttendance) {
      const savedDetails = Array.isArray(savedAttendance.points_details)
        ? savedAttendance.points_details
        : [];

      const wasVeryLate =
        savedAttendance.attendance_status === "late" &&
        savedDetails.some(detail =>
          String(detail?.reason || "") === "very_late"
        );

      select.value = wasVeryLate
        ? "very_late"
        : (savedAttendance.attendance_status || "present");

      const paymentSelect = row?.querySelector(".payment-status");
      if (paymentSelect && savedAttendance.payment_status) {
        paymentSelect.value = savedAttendance.payment_status;
      }

      const manualPointsInput = row?.querySelector(".session-manual-points");
      if (manualPointsInput) {
        const savedManualPoints = savedDetails
          .filter(detail => String(detail?.reason || "") === "manual")
          .reduce((sum, detail) => sum + Number(detail?.value || 0), 0);
        manualPointsInput.value = String(savedManualPoints);
      }
    }

    const updatePaymentVisibility = () => {
      const excluded = row.dataset.attendanceExcluded === "true";
      const paymentCell = row.querySelector(".payment-cell");
      if (paymentCell) paymentCell.style.display = excluded || ["absent","excused"].includes(select.value) ? "none" : "";
      const pointsInput = row.querySelector(".session-manual-points");
      if (pointsInput) pointsInput.disabled = excluded;
    };

    select.addEventListener("change", async () => {
      if (canEditAccount && !savedAttendance) await changeAttendanceExclusion(select, supabase, group, selectedSessionDate);
      if (select.value !== "not_required") row.dataset.lastAttendanceStatus = select.value;
      updatePaymentVisibility();
    });
    row.dataset.lastAttendanceStatus = select.value;
    if (row.dataset.attendanceExcluded === "true" && canEditAccount) select.value = "not_required";
    if (row.dataset.attendanceExcluded === "true" && !canEditAccount) {
      select.disabled = true;
      select.add(new Option("غير مطلوب حضوره", "not_required", true, true));
    }
    updatePaymentVisibility();
  });

  restoreAttendanceWorkspaceDraft(
    existingSessionForLoad?.status || ""
  );
}



async function sendParentPushForSession(
  supabase,
  sessionId
) {
  try {
    const { data, error } =
      await supabase.functions.invoke(
        "send-parent-push",
        {
          body: {
            session_id: sessionId
          }
        }
      );

    if (error) {
      console.error(
        "Parent push invoke error:",
        error
      );
      return null;
    }

    if (data?.ok === false) {
      console.error(
        "Parent push returned error:",
        data
      );
      return data;
    }

    console.log(
      "Parent push result:",
      data
    );

    return data;
  } catch (error) {
    console.error(
      "Parent push error:",
      error
    );

    return null;
  }
}

// Pending points are RPC-only. A direct SELECT/HEAD is forbidden even for
// the owner; use the existing authorized read API and fail closed on bad data.
async function verifySavedSessionCompletion(supabase, sessionId, groupId, sessionDate) {
  const {data: session,error: sessionError} = await supabase
    .from("sessions").select("status").eq("id",sessionId).single();
  const {data: pending,error: pointsError} = await supabase.rpc(
    "get_owner_pending_session_points",
    {p_group_id:groupId,p_session_date:sessionDate}
  );
  const verified = !sessionError && !pointsError &&
    session?.status === "completed" && Array.isArray(pending) && pending.length === 0;
  if (!verified) console.error("Session completion verification failed",{
    sessionError,pointsError,session,pending
  });
  return verified;
}

let attendanceCloseInProgress = false;
function attendancePointDeductions(rows) {
  return rows.flatMap(row => {
    const studentName = row.querySelector(".student-name")?.textContent.trim() || "طالب";
    const studentId = row.dataset.id;
    const result = [];
    const manualPoints = Number(row.querySelector(".session-manual-points")?.value || 0);
    if (manualPoints < 0) result.push({ studentId, studentName, points: manualPoints, reasonText: "النقاط اليدوية" });

    for (const item of row.querySelectorAll(".pending-point-item")) {
      const points = Number(item.querySelector(".pending-point-value")?.value || 0);
      if (points >= 0 || !Number.isFinite(points)) continue;
      // Automatic attendance deductions and explicit board taps keep their usual behavior.
      if (item.dataset.pendingAggregated === "true" && item.dataset.pendingStatus === "approved") continue;
      result.push({ studentId, studentName, points, reasonText: item.dataset.pendingReason || "نقاط الحصة" });
    }
    return result;
  });
}

async function saveAttendance(){
  if (attendanceExclusionSaving) {
    showToast("انتظر تأكيد تعديل كشف الحصة");
    return;
  }
  if (attendanceCloseInProgress) {
    showToast("جارٍ حفظ الحصة بالفعل — انتظر حتى يكتمل الحفظ");
    return;
  }
  attendanceCloseInProgress = true;
  try {
  const allRows = [...document.querySelectorAll("#attendanceBody tr[data-id]")];
  const rows = allRows.filter(row => row.dataset.attendanceExcluded !== "true");
  if (!allRows.length) { showToast("اختر مجموعة بها طلاب أولًا"); return; }
  if (!rows.length) { showToast("لا يوجد طالب مطلوب حضوره في هذه الحصة"); return; }

  const selectedSessionDateForWarning = $("sessionDate")?.value || "";
  const todayForAttendanceSave = localDateISO();

  if (
    selectedSessionDateForWarning &&
    selectedSessionDateForWarning !== todayForAttendanceSave &&
    !window.confirm(
      "تنبيه مهم: تاريخ الحصة المختار ليس تاريخ اليوم.\n\n" +
      `التاريخ المختار: ${selectedSessionDateForWarning}\n` +
      `تاريخ اليوم: ${todayForAttendanceSave}\n\n` +
      "إذا كنت تسجل حصة قديمة عمدًا اضغط موافق، وإلا اضغط إلغاء وصحح التاريخ."
    )
  ) {
    showToast("تم إلغاء الحفظ — راجع تاريخ الحصة");
    return;
  }

  // Historical sessions must not silently create a new batch of cash receipts.
  // This confirmation is additional to the existing date warning.
  if (selectedSessionDateForWarning && selectedSessionDateForWarning !== todayForAttendanceSave) {
    const historicalPaidRows = rows.filter(row => {
      const status = row.querySelector(".attendance-status")?.value;
      const payment = row.querySelector(".payment-status")?.value;
      return ["present", "late", "very_late"].includes(status) && payment === "paid";
    });
    if (historicalPaidRows.length > 0 && !window.confirm(
      "تحذير مالي: أنت تحفظ حصة بتاريخ سابق، وهناك " +
      historicalPaidRows.length +
      " طالبًا محددًا لهم «مدفوع».\n\n" +
      "قد يؤدي ذلك إلى تسجيل إيصالات جديدة بتاريخ اليوم حتى لو كانت الحصة قديمة.\n" +
      "لا تتابع إلا بعد مراجعة التحصيل الفعلي والتأكد من عدم تسجيل هذه المدفوعات سابقًا.\n\n" +
      "هل تؤكد تسجيل هذه المدفوعات؟"
    )) {
      showToast("تم إلغاء الحفظ لحماية التحصيل — راجع حالة الدفع");
      return;
    }
  }

  const override = $("adminOverride").checked;
  const group = groupById($("groupSelect").value);
  if (!group?.dbId) { showToast("اختر مجموعة صحيحة أولًا"); return; }
  const supabase = await getSupabase();

  const isOwner = currentAppRole === "owner";
  const canEditAccount =
  isOwner || attendanceAccountEditAllowed;

  const { data: groupRow, error: groupError } = await supabase
  .from("groups")
  .select("id")
  .eq("id", group.dbId)
  .single();

if (groupError || !groupRow) {
  showToast("تعذر العثور على المجموعة");
  return;
}
const sessionDate = $("sessionDate").value;
const scheduledStartTime = normalizeSessionStartTime(attendanceScheduledStartTime(group, sessionDate));
const startTime = scheduledStartTime || normalizeSessionStartTime(groupSessionStartTime(group, sessionDate));

let existingSession = null;

try {
  const resolvedSession = await findSessionForGroupDate(
    supabase,
    groupRow.id,
    sessionDate,
    startTime,
    "id, status, start_time"
  );

  existingSession = resolvedSession.session || null;
} catch (existingSessionError) {
  console.error(
    "Session check error:",
    existingSessionError
  );
  showToast(
    existingSessionError?.code === "AMBIGUOUS_SESSION_DATE"
      ? existingSessionError.message
      : "تعذر التحقق من الحصة"
  );
  return;
}

if (existingSession?.status === "completed") {
  // Recover notification delivery after an interrupted/denied verification.
  // This branch performs no attendance, payment, package or points writes.
  if (!await verifySavedSessionCompletion(supabase,existingSession.id,group.dbId,sessionDate)) {
    showToast("الحصة محفوظة؛ تعذر التحقق من النقاط الآن. لا تعِد تسجيل التحصيل");
    return;
  }
  const delivery = await sendParentPushForSession(supabase,existingSession.id);
  await refreshWalaaSessionAccessControl();
  showToast(delivery?.ok === true
    ? "الحصة مغلقة بالفعل وتمت معالجة الإشعارات دون إعادة التحصيل"
    : "الحصة مغلقة بالفعل؛ تعذر إرسال الإشعارات. اضغط حفظ لاحقًا لإعادة الإرسال فقط");
  return;
}

if (!isOwner && !scheduledStartTime) {
  showToast("الحصة غير موجودة في الجدول في التاريخ المختار");
  return;
}
if (!existingSession && !startTime) {
  showToast("تعذر تحديد وقت الحصة");
  return;
}

const confirmedDeductions = attendancePointDeductions(rows);
if (!confirmPointDeductions(confirmedDeductions)) return;

let sessionRow = existingSession || null;

if (!sessionRow) {
  const {
    data: insertedSession,
    error: sessionError
  } = await supabase
    .from("sessions")
    .insert({
      group_id: groupRow.id,
      session_date: sessionDate,
      start_time: startTime,
      price: group.price,
      status: "scheduled"
    })
    .select("id, status")
    .single();

  if (sessionError?.message === "SESSION_NOT_ON_SCHEDULE") {
    showToast("الحصة غير موجودة في الجدول في التاريخ المختار");
    return;
  }

  if (sessionError?.code === "23505") {
    showToast("تم إنشاء الحصة من جهاز آخر — اضغط حفظ مرة أخرى");
    await refreshWalaaSessionAccessControl();
    return;
  }

  if (sessionError || !insertedSession) {
    console.error(
      "Session save error:",
      sessionError
    );
    showToast("تعذر حفظ الحصة");
    return;
  }

  sessionRow = insertedSession;
}

void refreshWalaaSessionAccessControl();

const freshPendingBeforeSave =
  await syncPendingPointItemsFromServer(
    supabase,
    group,
    sessionDate
  );

if (freshPendingBeforeSave.error) {
  showToast("تعذر تحديث نقاط ولاء قبل الحفظ");
  return;
}

if (freshPendingBeforeSave.orphan > 0) {
  showToast("توجد نقاط لطالب غير ظاهر في الحصة — راجع بيانات المجموعة");
  return;
}

if (freshPendingBeforeSave.changed > 0) {
  showToast("وصلت نقاط جديدة من ولاء — راجعها ثم اضغط حفظ مرة أخرى");
  return;
}
if (JSON.stringify(attendancePointDeductions(rows)) !== JSON.stringify(confirmedDeductions)) {
  showToast("قيم الخصم اتغيرت أثناء الحفظ. راجعها واضغط حفظ مرة تانية.");
  return;
}

const {
  data: existingAttendanceRows,
  error: existingAttendanceError
} = await supabase
  .from("attendance")
  .select("student_id")
  .eq("session_id", sessionRow.id);

if (existingAttendanceError) {
  console.error("Existing attendance load error:", existingAttendanceError);
  showToast("تعذر استكمال الحصة المحفوظة");
  return;
}

const existingAttendanceStudentIds = new Set(
  (existingAttendanceRows || []).map(row => String(row.student_id))
);

// Validate the entire visible roster before starting any per-student RPC.
// A bad points value or missing student must not leave a partly saved class.
for (const row of rows) {
  const student = students.find(x => x.id === row.dataset.id);
  if (!student) {
    showToast("تغيرت قائمة الطلاب؛ أعد تحميل المجموعة قبل حفظ الحصة");
    return;
  }
  const points = Number(row.querySelector(".session-manual-points")?.value || 0);
  if (!Number.isInteger(points)) {
    showToast("يجب أن تكون نقاط جميع الطلاب أعدادًا صحيحة قبل حفظ الحصة");
    return;
  }
  const status = row.querySelector(".attendance-status")?.value;
  const payment = row.querySelector(".payment-status")?.value || "due";
  if (!["present", "late", "very_late", "absent", "excused"].includes(status) ||
      (canEditAccount && !["paid", "due", "free"].includes(payment))) {
    showToast("يوجد حضور أو حالة دفع غير صحيحة؛ راجع الطلاب قبل الحفظ");
    return;
  }
}

  // Atomic path for a fresh or safely resumable partial session when the
  // current user may edit accounts.
  // The database independently verifies owner/authorized-manager permissions.
  // Sessions with unreviewed points pause for review before using this path.
  const pendingReviewItems = [...document.querySelectorAll(
    "#attendanceBody .pending-point-item"
  )];
  // Already-approved board/Walaa entries require no operator edit.
  // The atomic RPC's completion step applies them in the SAME transaction
  // as attendance, money and packages. Only unreviewed items need the
  // legacy review UI before the atomic batch can safely run.
  const hasUnreviewedPendingPoints = pendingReviewItems.some(
    item => item.dataset.pendingStatus !== "approved"
  );
  // Keep the transactional save path reusable after pending-point review.
  // Never fall back to per-student writes merely because reviews were pending
  // at the beginning of the operator's save action.
  const saveSessionAtomically = async () => {
    const batchRows = [];
    for (const row of rows) {
      const student = students.find(x => x.id === row.dataset.id);
      if (!student) {
        showToast("تغيرت قائمة الطلاب؛ أعد تحميل المجموعة");
        return;
      }
      const rawStatus = row.querySelector(".attendance-status")?.value;
      const attendanceStatus = rawStatus === "very_late" ? "late" : rawStatus;
      const paymentStatus = ["absent", "excused"].includes(rawStatus)
        ? "free" : (row.querySelector(".payment-status")?.value || "due");
      const manual = Number(row.querySelector(".session-manual-points")?.value || 0);
      if (!Number.isInteger(manual)) {
        showToast("يجب أن تكون نقاط الطلاب أعدادًا صحيحة");
        return;
      }
      const attendanceDetails = rawStatus === "present"
        ? [{value:3,reason:"attendance",reason_label:"الحضور"}]
        : rawStatus === "very_late"
          ? [{value:-2,reason:"very_late",reason_label:"متأخر جدًا"}]
          : rawStatus === "absent"
            ? [{value:-10,reason:"absence",reason_label:"الغياب"}]
            : [];
      const pointsDetails = manual === 0 ? attendanceDetails
        : [...attendanceDetails,{value:manual,reason:"manual",reason_label:"النقاط"}];
      batchRows.push({
        student_id: student.id,
        attendance_status: attendanceStatus,
        payment_status: paymentStatus,
        points_change: pointsDetails.reduce((sum,x)=>sum+Number(x.value),0),
        points_details: pointsDetails
      });
    }
    const {data: batchResult,error: batchError} = await supabase.rpc(
      "save_attendance_batch_atomic",
      {p_session_id:sessionRow.id,p_rows:batchRows}
    );
    if (batchError) {
      if (batchError.message === "NO_PACKAGE_FOR_EXTRA_CLASS") {
        showToast("تعذر حفظ الحصة: يوجد طالب حاضر بلا باقة سارية");
        return;
      }
      if (batchError.message === "SESSION_NOT_ON_SCHEDULE") {
        showToast("الحصة غير موجودة في الجدول في التاريخ المختار");
        return;
      }
      console.error("Atomic attendance save error:",batchError);
      const {data: latestSession,error: statusError} = await supabase
        .from("sessions").select("status").eq("id",sessionRow.id).single();
      if (!statusError && latestSession?.status === "completed") {
        showToast("الحصة محفوظة ومغلقة بالفعل — لن يتم تكرار التحصيل");
      } else {
        showToast("لم يتم تأكيد حفظ الحصة؛ راجع الاتصال وحالة الحصة قبل إعادة المحاولة");
      }
      return;
    }
    if (batchResult?.conflict) {
      console.error("Atomic attendance conflict", batchResult);
      if (batchResult.code === "ROSTER_CHANGED_OR_INCOMPLETE") saveWorkspaceDraftNow();
      const conflictMessages = {
        ROSTER_CHANGED_OR_INCOMPLETE:
          "تغيرت قائمة طلاب الحصة؛ أعد تحميل الحصة وراجع الطلاب قبل الحفظ",
        EXISTING_ATTENDANCE_CONFLICT:
          "تختلف بيانات طالب محفوظة عن البيانات الحالية؛ تم إيقاف الحفظ لحماية الحسابات",
        PAYMENT_RECEIPT_STATE_CONFLICT:
          "يوجد تعارض في إيصال دفع محفوظ؛ تم إيقاف الحفظ دون أي تحصيل جديد",
        PACKAGE_FINANCIAL_STATE_CONFLICT:
          "يوجد تعارض في استهلاك الباقة؛ تم إيقاف الحفظ دون خصم جديد",
        ATTENDANCE_FINANCIAL_STATE_CONFLICT:
          "يوجد تعارض في حساب الحضور؛ تم إيقاف الحفظ دون تعديل مالي",
        COMPLETED_SESSION_HAS_UNAPPLIED_POINTS:
          "الحصة مغلقة لكن توجد نقاط غير مطبقة؛ يلزم مراجعة الحصة قبل أي تعديل"
      };
      showToast(
        conflictMessages[batchResult.code] ||
        "تعذر استكمال الحصة بأمان بسبب تعارض في البيانات؛ لم يتم إجراء تعديلات جديدة"
      );
      return;
    }
    if (!batchResult?.completed) {
      showToast("لم تؤكد قاعدة البيانات اكتمال الحصة");
      return;
    }
    if (!await verifySavedSessionCompletion(supabase,sessionRow.id,group.dbId,sessionDate)) {
      showToast("الحصة محفوظة؛ تعذر التحقق من اكتمال النقاط. اضغط حفظ لاحقًا دون إعادة تسجيل التحصيل");
      return;
    }
    const delivery = await sendParentPushForSession(supabase,sessionRow.id);
    clearAttendanceWorkspaceDraft($("groupSelect").value,$("sessionDate").value);
    if ($("adminOverride")) $("adminOverride").checked=false;
    await loadStudentsFromSupabase();
    const selectedGroup = $("groupSelect").value;
    renderAll();
    $("groupSelect").value=selectedGroup;
    loadAttendance();
    showToast(delivery?.ok !== true
      ? "الحصة محفوظة ومغلقة؛ تعذر إرسال الإشعارات. اضغط حفظ لاحقًا لإعادة الإرسال فقط"
      : batchResult.already_completed
      ? "الحصة محفوظة ومغلقة بالفعل"
      : batchResult.resumed_partial
        ? "تم استكمال الحصة المحفوظة جزئيًا دون تكرار الحسابات أو النقاط"
        : "تم حفظ وإغلاق الحصة وتحديث الحسابات والنقاط");
    return;
  };
  if (canEditAccount && !hasUnreviewedPendingPoints) {
    return await saveSessionAtomically();
  }

  // Review and reconcile pending points BEFORE any per-student attendance or financial writes.
  // A review failure must not leave a newly partial class.
const pendingItems = [
  ...document.querySelectorAll(
    "#attendanceBody .pending-point-item"
  )
];

for (const item of pendingItems) {
  const pendingId = item.dataset.pendingId;
  const pendingStatus = item.dataset.pendingStatus || "pending";

  if (pendingStatus === "approved") {
    continue;
  }

  const points = Number(
    item.querySelector(".pending-point-value")?.value || 0
  );

  if (!pendingId) continue;

  if (!Number.isFinite(points)) {
    showToast("يوجد رقم غير صحيح في النقاط");
    return;
  }

  let sourceRows;
  try {
    sourceRows = JSON.parse(
      decodeURIComponent(item.dataset.pendingSources || "")
    );
  } catch {
    sourceRows = [{ id: pendingId, points, status: pendingStatus }];
  }

  const reviewPlan = pendingPointReviewPlan(sourceRows, points);
  const reviewedSources = sourceRows
    .filter(source => String(source?.status || "") === "approved")
    .map(source => ({
      id: String(source.id),
      points: Number(source.points || 0),
      status: "approved"
    }));

  for (const operation of reviewPlan) {
    const {
      data: reviewData,
      error: reviewError
    } = await supabase.rpc(
      "review_pending_session_point",
      {
        p_pending_id: operation.id,
        p_action: operation.action,
        p_points: operation.points
      }
    );

    if (reviewData?.blocked && !reviewData?.success) {
      showToast("المتأخرات تمنع زيادة النقاط. راجع القيمة وسجّل النقاط الأصلية.");
      return;
    }

    if (reviewError || !reviewData?.success) {
      console.error(
        "Pending points review error:",
        reviewError
      );

      showToast("تعذر اعتماد النقاط");
      return;
    }

    if (operation.action === "approve" && !reviewData?.blocked) {
      reviewedSources.push({
        id: operation.id,
        points: Number(operation.points || 0),
        status: "approved"
      });
    }
  }

  if (!reviewedSources.length) {
    item.remove();
  } else {
    item.outerHTML = pendingPointItemHtml({
      id: pendingId,
      points,
      reason_text: item.dataset.pendingReason || "نقاط",
      status: "approved",
      source_rows: reviewedSources,
      source_ids: reviewedSources.map(source => source.id),
      record_count: reviewedSources.length,
      aggregated: item.dataset.pendingAggregated === "true"
    });
  }
}

const freshPendingAfterReview =
  await syncPendingPointItemsFromServer(
    supabase,
    group,
    sessionDate
  );

if (freshPendingAfterReview.error) {
  showToast("تعذر التأكد من نقاط ولاء قبل إغلاق الحصة");
  return;
}

if (freshPendingAfterReview.orphan > 0) {
  showToast("توجد نقاط معلقة لطالب غير ظاهر — لن يتم إغلاق الحصة");
  return;
}

if (freshPendingAfterReview.changed > 0) {
  showToast("وصلت نقاط جديدة أثناء الحفظ — راجعها ثم اضغط حفظ مرة أخرى");
  return;
}


  // Review completed: route fresh and partial sessions through the single
  // database transaction, not the legacy per-student loop. Approved pending
  // points are applied by complete_session_with_pending_points in that RPC.
  if (canEditAccount) {
    return await saveSessionAtomically();
  }

  let blocked = 0;
  for (const row of rows) {
    const s = students.find(x => x.id === row.dataset.id);
    const status = row.querySelector(".attendance-status").value;
    const persistedStatus = status === "very_late" ? "late" : status;
    const isChargeableAttendance =
      status === "present" || status === "late" || status === "very_late";
 const payStatus =
  status === "absent" || status === "excused"
    ? "free"
    : canEditAccount
      ? row.querySelector(".payment-status")?.value || "due"
      : "due";

   
  const manualPoints = Number(
  row.querySelector(".session-manual-points")?.value || 0
);

if (!Number.isFinite(manualPoints)) {
  showToast("أدخل قيمة صحيحة للنقاط");
  return;
}

const attendancePointDetails =
  status === "present"
    ? [
        {
          value: 3,
          reason: "attendance",
          reason_label: "الحضور"
        }
      ]
    : status === "very_late"
      ? [
          {
            value: -2,
            reason: "very_late",
            reason_label: "متأخر جدًا"
          }
        ]
      : status === "absent"
        ? [
            {
              value: -10,
              reason: "absence",
              reason_label: "الغياب"
            }
          ]
        : [];

const attendancePoints = attendancePointDetails.reduce(
  (sum, detail) => sum + Number(detail.value || 0),
  0
);

const sessionPoints = attendancePoints + manualPoints;

const pointsDetails = [
  ...attendancePointDetails,
  ...(manualPoints !== 0
    ? [
        {
          value: manualPoints,
          reason: "manual",
          reason_label: "النقاط"
        }
      ]
    : [])
];

    if (!s) return;

    const packageExpected =
      row.dataset.packageExpected === "true";
    const packageAlreadyConsumed =
      row.dataset.packageConsumed === "true";

    // اسأل قاعدة البيانات عن الباقة عند كل حضور قابل للحساب، حتى لو
    // اشترى الطالب باقته من جهاز آخر بعد فتح هذه الصفحة.
    if (
      canEditAccount &&
      (
        packageAlreadyConsumed ||
        (isChargeableAttendance && payStatus !== "free")
      )
    ) {
      const {
        data: packageAttendanceResult,
        error: packageAttendanceError
      } = await supabase.rpc(
        "save_package_attendance_if_available",
        {
          p_session_id: sessionRow.id,
          p_student_id: s.id,
          p_attendance_status: persistedStatus,
          p_requested_payment_status: payStatus,
          p_points_change: sessionPoints,
          p_points_details: pointsDetails,
          p_notes: null
        }
      );

      if (packageAttendanceError) {
        console.error(
          "Package attendance save error:",
          packageAttendanceError
        );
        showToast("تعذر خصم حصة الباقة؛ لم يتم إغلاق الحصة");
        return;
      }

      if (packageAttendanceResult?.handled) {
        s.packageSessions = Number(
          packageAttendanceResult.remaining_sessions || 0
        );
        sessionAttendance[s.id] = {
          status,
          payStatus: packageAttendanceResult.used_package
            ? "package"
            : payStatus,
          date: $("sessionDate").value
        };
        continue;
      }

      if (packageExpected && isChargeableAttendance) {
        await loadStudentSessionPackageBalances();
        showToast(
          "تغير رصيد باقة أحد الطلاب من جهاز آخر؛ اعرض الطلاب ثم احفظ مرة أخرى"
        );
        return;
      }
    }

    if (existingAttendanceStudentIds.has(String(s.id))) {
      const existingAttendanceSaveResult = canEditAccount
        ? await supabase.rpc("save_safe_attendance_with_account", {
            p_session_id: sessionRow.id,
            p_student_id: s.id,
            p_attendance_status: persistedStatus,
            p_payment_status: payStatus,
            p_points_change: sessionPoints,
            p_points_details: pointsDetails,
            p_notes: null
          })
        : await supabase.rpc("save_safe_attendance", {
            p_session_id: sessionRow.id,
            p_student_id: s.id,
            p_attendance_status: persistedStatus,
            p_points_change: sessionPoints,
            p_points_details: pointsDetails,
            p_notes: null
          });

      if (existingAttendanceSaveResult.error) {
        console.error(
          "Existing attendance update error:",
          existingAttendanceSaveResult.error
        );
        showToast("تعذر تحديث الحضور المحفوظ قبل إغلاق الحصة");
        return;
      }

      continue;
    }


    const attendanceSaveResult = canEditAccount
      ? await supabase.rpc("save_safe_attendance_with_account", {
          p_session_id: sessionRow.id,
          p_student_id: s.id,
          p_attendance_status: persistedStatus,
          p_payment_status: payStatus,
          p_points_change: sessionPoints,
          p_points_details: pointsDetails,
          p_notes: null
        })
      : await supabase.rpc("save_safe_attendance", {
          p_session_id: sessionRow.id,
          p_student_id: s.id,
          p_attendance_status: persistedStatus,
          p_points_change: sessionPoints,
          p_points_details: pointsDetails,
          p_notes: null
        });

    if (attendanceSaveResult.error) {
      console.error(
        "Safe attendance error:",
        attendanceSaveResult.error
      );
      showToast("تعذر حفظ حضور الطالب؛ لم يتم إغلاق الحصة");
      return;
    }

    // عرض محلي فقط بعد نجاح الحفظ الآمن في قاعدة البيانات.
    // تسجيل الدفع الفعلي يتم داخل RPC نفسه حتى لا يتكرر عند إعادة المحاولة.
    if (
      isOwner &&
      isChargeableAttendance &&
      payStatus === "paid"
    ) {
      payments.unshift({
        studentId: s.id,
        amount: group.price,
        method: "نقدي",
        date: new Date().toISOString()
      });
    }

    sessionAttendance[s.id] = {
      status,
      payStatus,
      date: $("sessionDate").value
    };
  }

  const {
  data: completionData,
  error: completionError
} = await supabase.rpc(
  "complete_session_with_pending_points",
  {
    p_session_id: sessionRow.id
  }
);

if (completionError) {
  console.error(
    "Session completion error:",
    completionError
  );

  await refreshWalaaSessionAccessControl();

  if (
    String(completionError.message || "")
      .includes("PENDING_POINTS_REQUIRE_REVIEW")
  ) {
    await syncPendingPointItemsFromServer(
      supabase,
      group,
      sessionDate
    );
    showToast("وصلت نقاط جديدة وتحتاج مراجعة — اضغط حفظ مرة أخرى بعد مراجعتها");
  } else {
    showToast(
      "تم حفظ بيانات الحصة، لكن تعذر اعتماد وإغلاق الحصة"
    );
  }

  return;
}

if (!await verifySavedSessionCompletion(supabase,sessionRow.id,group.dbId,sessionDate)) {
  showToast("الحصة محفوظة؛ تعذر التحقق من النقاط الآن. لا تعِد تسجيل الحضور أو الدفع");
  return;
}

const sessionDelivery = await sendParentPushForSession(supabase,sessionRow.id);

clearAttendanceWorkspaceDraft(
  $("groupSelect").value,
  $("sessionDate").value
);

if ($("adminOverride")) {
  $("adminOverride").checked = false;
}

await loadStudentsFromSupabase();

const attendanceGroupId = $("groupSelect").value;

renderAll();

$("groupSelect").value = attendanceGroupId;
loadAttendance();

const appliedPending =
  Number(
    completionData?.applied_count || 0
  );

let completionMessage =
  blocked
    ? `تم اعتماد وإغلاق الحصة، وتم منع تراكم إضافي لـ ${blocked} طالب`
    : "تم اعتماد وإغلاق الحصة وتحديث الحسابات والنقاط";

if (appliedPending > 0) {
  completionMessage +=
    ` — وتم اعتماد ${appliedPending} تسجيل نقاط معلّق`;
}

showToast(sessionDelivery?.ok === true ? completionMessage
  : "الحصة محفوظة ومغلقة؛ تعذر إرسال الإشعارات. اضغط حفظ لاحقًا لإعادة الإرسال فقط");

  } finally {
    attendanceCloseInProgress = false;
  }
}

function rankStudentsByPoints(list) {
  return [...list].sort((first, second) =>
    Number(second.points || 0) - Number(first.points || 0) ||
    String(first.name || "").localeCompare(String(second.name || ""), "ar") ||
    String(first.id).localeCompare(String(second.id))
  );
}

function renderStudents() {
  const q = ($("studentSearch")?.value || "").trim().toLowerCase();
  const selectedGroupId = $("studentGroupFilter")?.value || "";
  const list = rankStudentsByPoints(students.filter((s) => {
    const group = groupById(s.group);
    const matchesName = String(s.name || "").toLowerCase().includes(q);
    const matchesGroup =
      !selectedGroupId ||
      String(s.group) === String(selectedGroupId) ||
      String(group?.id) === String(selectedGroupId) ||
      String(group?.code) === String(selectedGroupId) ||
      (s.memberships?.length && studentInGroup(s, groupById(selectedGroupId), localDateISO()));
    return matchesName && matchesGroup;
  }));

  $("studentsTotalCount").textContent = students.length;
  $("studentsVisibleCount").textContent = list.length;

  const selectedGroup = groupById(selectedGroupId);
  $("studentsCurrentGroup").textContent =
    selectedGroup ? selectedGroup.name : "كل المجموعات";

  const ownerToolsEnabled = currentAppRole === "owner";

  $("studentsGrid").innerHTML = list.map(s => `
    <article class="student-card">
      <div class="student-card-head">
        <div class="avatar">${s.name.trim()[0]}</div>
        <div>
          <h4>${s.name}</h4>
          <p>${groupById(s.group)?.name || "غير محدد"} — ${s.school}</p>
        </div>
      </div>
      <div class="student-metrics">
        <div class="metric"><strong>${s.points}</strong><span>Points</span></div>
        <div class="metric"><strong>${s.dueSessions}</strong><span>حصص متراكمة</span></div>
        <div class="metric"><strong>${s.dueAmount} ج</strong><span>المستحق</span></div>
        <div class="metric package-metric"><strong>${Number(s.packageSessions || 0)}</strong><span>حصص الباقة</span></div>
      </div>
      ${ownerToolsEnabled ? `
        <div class="student-owner-actions">
          <button
            type="button"
            class="primary-btn student-edit-btn"
            data-student-id="${escapeHtml(s.id)}"
          >عرض وتعديل البيانات</button>
          <button
            type="button"
            class="secondary-btn student-move-group-btn"
            data-student-id="${s.id}"
          >نقل لمجموعة أخرى</button>
          <button
            type="button"
            class="student-danger-btn student-delete-btn"
            data-student-id="${s.id}"
          >حذف من القوائم</button>
        </div>
      ` : ""}
    </article>`).join("");

  if (!ownerToolsEnabled) return;

  $("studentsGrid")
    .querySelectorAll(".student-edit-btn")
    .forEach(button => {
      button.onclick = () =>
        openStudentEditDialog(button.dataset.studentId);
    });

  $("studentsGrid")
    .querySelectorAll(".student-move-group-btn")
    .forEach(button => {
      button.onclick = () => moveStudentToGroup(button.dataset.studentId);
    });

  $("studentsGrid")
    .querySelectorAll(".student-delete-btn")
    .forEach(button => {
      button.onclick = () => deleteStudentSafely(button.dataset.studentId);
    });
}

let editingStudentId = "";
let studentEditSaving = false;

function populateEditStudentGroupOptions(selectedGroupId = "") {
  const grade = $("editStudentGrade")?.value || "";
  const groupSelect = $("editStudentGroup");
  if (!groupSelect) return;

  const gradeGroups = groups.filter(
    group =>
      group?.dbId && !group.oneOffDate &&
      String(group.grade || "") === String(grade)
  );

  groupSelect.innerHTML = gradeGroups.length
    ? gradeGroups
        .map(group => `
          <option value="${escapeHtml(group.id)}">
            ${escapeHtml(group.name)}
          </option>
        `)
        .join("")
    : `<option value="">لا توجد مجموعات في هذا الصف</option>`;

  if (
    selectedGroupId &&
    gradeGroups.some(
      group => String(group.id) === String(selectedGroupId)
    )
  ) {
    groupSelect.value = String(selectedGroupId);
  }
}

function closeStudentEditDialog() {
  if (studentEditSaving) return;
  editingStudentId = "";
  $("studentEditDialog")?.close();
}

function openStudentEditDialog(studentId) {
  if (currentAppRole !== "owner") {
    showToast("تعديل بيانات الطالب متاح للمالك فقط");
    return;
  }

  const student = students.find(
    item => String(item.id) === String(studentId)
  );

  if (!student) {
    showToast("تعذر العثور على الطالب");
    return;
  }

  const currentGroup = groupById(student.group);
  const grades = [];
  const seenGrades = new Set();

  groups.forEach(group => {
    if (group.oneOffDate) return;
    const grade = String(group.grade || "");
    if (!grade || seenGrades.has(grade)) return;
    seenGrades.add(grade);
    grades.push(grade);
  });

  if (
    currentGroup?.grade &&
    !seenGrades.has(String(currentGroup.grade))
  ) {
    grades.push(String(currentGroup.grade));
  }

  editingStudentId = String(student.id);

  $("editStudentName").value = student.name || "";
  $("editStudentSchool").value =
    student.school === "غير محدد" ? "" : (student.school || "");
  $("editStudentPhone").value = student.phone || "";

  $("editStudentGrade").innerHTML = grades
    .map(grade => `
      <option value="${escapeHtml(grade)}">
        ${escapeHtml(scheduleGradeName(grade))}
      </option>
    `)
    .join("");

  $("editStudentGrade").value =
    String(currentGroup?.grade || grades[0] || "");

  populateEditStudentGroupOptions(student.group);
  const schoolGrades = ["kg", ...Array.from({ length: 6 }, (_, i) => "primary_" + (i + 1)),
    ...Array.from({ length: 3 }, (_, i) => "prep_" + (i + 1)),
    ...Array.from({ length: 3 }, (_, i) => "secondary_" + (i + 1))];
  $("editStudentSchoolGrade").innerHTML = '<option value="">حسب المجموعة الأساسية</option>' +
    schoolGrades.map(grade => `<option value="${grade}">${escapeHtml(scheduleGradeName(grade))}</option>`).join("");
  $("editStudentSchoolGrade").value = student.schoolGrade || "";
  const date = localDateISO();
  $("editStudentAdditionalGroups").innerHTML = groups.filter(group => !group.oneOffDate && group.id !== student.group)
    .map(group => `<label><input type="checkbox" value="${escapeHtml(group.dbId)}" ${studentInGroup(student, group, date) ? "checked" : ""}>
      ${escapeHtml(group.name)}</label>`).join("");

  $("editStudentInfo").innerHTML = `
    <div>
      <span>المجموعة الحالية</span>
      <strong>${escapeHtml(currentGroup?.name || "غير محدد")}</strong>
    </div>
    <div>
      <span>الرصيد</span>
      <strong>${Number(student.points || 0)} نقطة</strong>
    </div>
    <div>
      <span>المستحق</span>
      <strong>${Number(student.dueAmount || 0).toFixed(2)} جنيه</strong>
    </div>
  `;

  $("studentEditDialog")?.showModal();
  requestAnimationFrame(() => $("editStudentName")?.focus());
}

function normalizeEgyptianParentPhone(value) {
  let phone = String(value || "").replace(/\D/g, "");

  if (phone.startsWith("0020") && phone.length === 14) {
    phone = "0" + phone.slice(4);
  } else if (phone.startsWith("20") && phone.length === 12) {
    phone = "0" + phone.slice(2);
  }

  return phone;
}

async function saveStudentEdits() {
  if (studentEditSaving) return;
  if (!(await confirmOwnerStudentAction())) return;

  const student = students.find(
    item => String(item.id) === String(editingStudentId)
  );

  if (!student) {
    showToast("تعذر العثور على الطالب");
    return;
  }

  const name = ($("editStudentName")?.value || "").trim();
  const school = ($("editStudentSchool")?.value || "").trim();
  const phone = normalizeEgyptianParentPhone(
    $("editStudentPhone")?.value
  );
  const targetGroup = groupById(
    $("editStudentGroup")?.value || ""
  );

  if (!name) {
    showToast("اسم الطالب مطلوب");
    return;
  }

  if (phone && !/^01[0125]\d{8}$/.test(phone)) {
    showToast("اكتب رقم ولي أمر مصري صحيح أو اتركه فارغًا");
    return;
  }

  if (!targetGroup?.dbId) {
    showToast("اختر مجموعة صحيحة للطالب");
    return;
  }

  const saveButton = $("saveStudentEditBtn");

  try {
    studentEditSaving = true;

    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = "جاري حفظ التعديل...";
    }

    const supabase = await getSupabase();
    const additionalGroups = [...$("editStudentAdditionalGroups").querySelectorAll("input:checked")].map(input => input.value);
    const { error } = await supabase.rpc("save_student_group_profile", {
      p_student: student.id, p_name: name, p_school: school || null, p_phone: phone,
      p_primary_group: targetGroup.dbId, p_school_grade: $("editStudentSchoolGrade").value || null,
      p_additional_groups: additionalGroups
    });
    if (error) throw error;

    await loadStudentsFromSupabase();

    editingStudentId = "";
    $("studentEditDialog")?.close();
    renderAll();

    showToast(`تم تحديث بيانات ${name} بنجاح`);
  } catch (error) {
    console.error("Student edit error:", error);
    showToast(error?.message || "تعذر تعديل بيانات الطالب");
  } finally {
    studentEditSaving = false;

    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = "حفظ التعديلات";
    }
  }
}

async function confirmOwnerStudentAction() {
  if (currentAppRole !== "owner") {
    showToast("هذه العملية متاحة للمالك فقط");
    return false;
  }

  try {
    const supabase = await getSupabase();
    const { data: isOwner, error } = await supabase.rpc("is_owner");

    if (error || isOwner !== true) {
      if (error) console.error("Owner verification error:", error);
      showToast("تعذر التحقق من صلاحية المالك");
      return false;
    }

    return true;
  } catch (error) {
    console.error("Owner verification error:", error);
    showToast("تعذر التحقق من صلاحية المالك");
    return false;
  }
}

async function moveStudentToGroup(studentId) {
  if (!(await confirmOwnerStudentAction())) return;

  const student = students.find(
    item => String(item.id) === String(studentId)
  );

  if (!student) {
    showToast("تعذر العثور على الطالب");
    return;
  }

  const currentGroup = groupById(student.group);
  const availableGroups = groups.filter(group =>
    group?.dbId && String(group.id) !== String(student.group)
  );

  if (!availableGroups.length) {
    showToast("لا توجد مجموعة أخرى متاحة للنقل");
    return;
  }

  const choices = availableGroups
    .map((group, index) => `${index + 1} - ${group.name}`)
    .join("\n");

  const answer = window.prompt(
    `نقل الطالب: ${student.name}\n` +
    `من: ${currentGroup?.name || "غير محدد"}\n\n` +
    `اختر رقم المجموعة الجديدة:\n${choices}`
  );

  if (answer === null || String(answer).trim() === "") return;

  const selectedIndex = Number(String(answer).trim()) - 1;
  const targetGroup = availableGroups[selectedIndex];

  if (!targetGroup) {
    showToast("اختيار المجموعة غير صحيح");
    return;
  }

  const confirmed = window.confirm(
    `تأكيد نقل ${student.name}\n` +
    `إلى مجموعة: ${targetGroup.name}\n\n` +
    `لن يتم تغيير أي حضور أو نقاط أو حسابات سابقة.`
  );

  if (!confirmed) return;

  try {
    const supabase = await getSupabase();

    const { data, error } = await supabase
      .from("students")
      .update({ group_id: targetGroup.dbId })
      .eq("id", studentId)
      .select("id")
      .maybeSingle();

    if (error) throw error;
    if (!data?.id) throw new Error("لم يتم تحديث الطالب");

    await loadStudentsFromSupabase();
    renderAll();

    showToast(`تم نقل ${student.name} إلى ${targetGroup.name}`);
  } catch (error) {
    console.error("Move student error:", error);
    showToast(error?.message || "تعذر نقل الطالب");
  }
}

async function deleteStudentSafely(studentId) {
  if (!(await confirmOwnerStudentAction())) return;
  if (currentAppRole !== "owner") {
    showToast("هذا الإجراء متاح للمالك فقط");
    return;
  }

  const student = students.find(item => String(item.id) === String(studentId));
  if (!student) {
    showToast("تعذر العثور على الطالب");
    return;
  }

  // Do not silently remove unpaid debts from active financial reports.
  if (Number(student.dueAmount || 0) > 0 || Number(student.dueSessions || 0) > 0) {
    showToast("يجب تسوية المتأخرات قبل إخفاء الطالب من القوائم");
    return;
  }

  // Soft-delete only: never delete attendance, payments, packages or points.
  const confirmation = window.prompt(
    `سيتم إخفاء الطالب من القوائم والحضور الجديد مع الاحتفاظ بجميع سجلاته السابقة.\n\n` +
    `الطالب: ${student.name}\n\nللتأكيد اكتب كلمة: أرشفة`
  );
  if (String(confirmation || "").trim() !== "أرشفة") {
    if (confirmation !== null) showToast("تم إلغاء الإجراء");
    return;
  }

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from("students")
      .update({ is_active: false })
      .eq("id", studentId)
      .eq("is_active", true)
      .select("id")
      .maybeSingle();

    if (error) throw error;
    if (!data?.id) throw new Error("تعذر إخفاء الطالب أو أنه مؤرشف بالفعل");

    await loadStudentsFromSupabase();
    renderAll();
    showToast(`تم إخفاء ${student.name} مع الاحتفاظ بسجلاته`);
  } catch (error) {
    console.error("Archive student error:", error);
    showToast(error?.message || "تعذر إخفاء الطالب");
  }
}

async function addStudent(){
  const name=$("newStudentName").value.trim();
  const groupId=$("newGroup").value;
  const supabase = await getSupabase();
const rawGroupCode = String(groupId || "").trim();
const groupCode = /^[PMS]\d[AB]$/i.test(rawGroupCode)
  ? rawGroupCode.toUpperCase().replace(/^([PMS]\d)([AB])$/, "$1-$2")
  : rawGroupCode;
const { data: groupRow, error: groupError } = await supabase
  .from("groups")
  .select("id")
  .eq("code", groupCode)
  .single();
  if (groupError || !groupRow) {
  showToast("تعذر العثور على المجموعة");
  return false;
}
  if(!name){showToast("أدخل اسم الطالب");return false;}
  const { data: newStudent, error: studentError } = await supabase
  .from("students")
  .insert({
    full_name: name,
    group_id: groupRow.id,
    school_name: $("newSchool").value.trim() || null,
   
    parent_phone: $("newPhone").value.trim() || null,
    points_balance: 0,
    due_sessions_count: 0,
    due_amount: 0,
    is_active: true
  })
  .select()
  .single();

if (studentError) {
  showToast("تعذر حفظ الطالب");
  return false;
}
  students.push({
  id: newStudent.id,
  name: newStudent.full_name,
  createdAt: newStudent.created_at,
  group: groupId,
  school: newStudent.school_name || "غير محدد",
  phone: newStudent.parent_phone || "",
  points: Number(newStudent.points_balance || 0),
  dueSessions: Number(newStudent.due_sessions_count || 0),
  dueAmount: Number(newStudent.due_amount || 0),
  packageSessions: 0,
  packageFirstValidDate: "",
  packageFirstPurchasedAt: "",
  present: 0,
  absent: 0,
  late: 0
});

renderAll();
showToast("تمت إضافة الطالب بنجاح");
  $("studentDialog").close();
  $("studentForm").reset();
  return true;
}
async function loadSelectedStudentDue() {
  const studentId = $("paymentStudent")?.value;
  const dueElement = $("studentDueAmount");

  if (!studentId || !dueElement) return;

  try {
    const supabase = await getSupabase();

    const { data, error } = await supabase.rpc(
      "get_student_due_balance",
      {
        p_student_id: studentId
      }
    );

    if (error) {
      console.error("Student due error:", error);
      dueElement.textContent = "تعذر تحميل المتأخر";
      return;
    }

    dueElement.textContent =
      `${Number(data?.due_amount || 0).toFixed(2)} جنيه`;

  } catch (error) {
    console.error("Student due error:", error);
  }
}

async function loadAttendanceStudentDue() {
  const studentId = $("attendancePaymentStudent")?.value;
  const dueElement = $("attendanceDueAmount");

  if (!studentId || !dueElement) return;

  try {
    const supabase = await getSupabase();

    const { data, error } = await supabase.rpc(
      "get_student_due_balance",
      {
        p_student_id: studentId
      }
    );

    if (error) {
      console.error("Attendance student due error:", error);
      dueElement.textContent = "تعذر تحميل المتأخر";
      return;
    }

    dueElement.textContent =
      `${Number(data?.due_amount || 0).toFixed(2)} جنيه`;

  } catch (error) {
    console.error("Attendance student due error:", error);
  }
}
async function registerAttendancePayment() {
  const studentId = $("attendancePaymentStudent")?.value;
  const amount = Number($("attendancePaymentAmount")?.value || 0);
  const method = $("attendancePaymentMethod")?.value || "cash";

  if (!studentId) {
    showToast("اختر الطالب");
    return;
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    showToast("ادخل مبلغاً صحيحاً");
    return;
  }

  try {
    const supabase = await getSupabase();

    const { data, error } = await supabase.rpc(
      "pay_student_due_balance",
      {
        p_student_id: studentId,
        p_amount: amount,
        p_payment_method: method
      }
    );

    if (error) {
      throw error;
    }

    const remainingDue =
      Number(data?.remaining_due || 0);

    const student = students.find(
      item => String(item.id) === String(studentId)
    );

    if (student) {
      student.dueAmount = remainingDue;

      const group = groupById(student.group);

      student.dueSessions =
        group?.price
          ? Math.ceil(
              remainingDue / Number(group.price)
            )
          : 0;
    }

    $("attendancePaymentAmount").value = "";

    showToast(
      `تم تسجيل سداد ${amount} جنيه بنجاح`
    );

  } catch (error) {
    console.error(
      "Attendance payment error:",
      error
    );

    showToast(
      error?.message || "تعذر تسجيل السداد"
    );
  }
}
async function registerPayment() {
  if (!pageIsAvailable("payments")) return;
  const authAttempt = workspaceAuthAttempt;
  const studentId = $("paymentStudent")?.value;
  const amount = Number($("paymentAmount")?.value || 0);
  const method = $("paymentMethod")?.value || "نقدي";

  if (!studentId) {
    showToast("اختر الطالب");
    return;
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    showToast("ادخل مبلغاً صحيحاً");
    return;
  }

  try {
    const supabase = await getSupabase();
    if (authAttempt !== workspaceAuthAttempt || !pageIsAvailable("payments")) return;

    const { data, error } = await supabase.rpc(
      "pay_student_due_balance",
      {
        p_student_id: studentId,
        p_amount: amount,
        p_payment_method: method
      }
    );

    if (authAttempt !== workspaceAuthAttempt) return;
    if (error) {
      throw error;
    }

    const remainingDue =
      Number(data?.remaining_due || 0);

    const student = students.find(
      item => String(item.id) === String(studentId)
    );

    if (student) {
      student.dueAmount = remainingDue;

      const group = groupById(student.group);

      student.dueSessions =
        group?.price
          ? Math.ceil(
              remainingDue / Number(group.price)
            )
          : 0;
    }

    payments.unshift({
      studentId,
      amount,
      method,
      date: new Date().toISOString(),
      receiptNumber: data?.receipt_number
    });

    $("paymentAmount").value = "";

    await loadSelectedStudentDue();

    renderPayments();

    showToast(
      `تم سداد ${amount} جنيه - المتبقي ${remainingDue.toFixed(2)} جنيه - إيصال رقم ${data?.receipt_number}`
    );

  } catch (error) {
    console.error(
      "Payment error:",
      error
    );

    showToast(
      error?.message || "تعذر تسجيل السداد"
    );
  }
}

function renderPayments(){
  if (!pageIsAvailable("payments") || !$("payments")?.classList.contains("active-page")) return;
  renderRecentPaymentLog();
  void refreshRecentOwnerPayments();
  void loadDailyPaymentSummary();
}

function renderRecentPaymentLog() {
  $("paymentLog").innerHTML=payments.length?payments.slice(0,8).map(p=>{
    const s=students.find(x=>x.id===p.studentId);
    return `<div class="list-item"><div><strong>${escapeHtml(s?.name || "طالب")}</strong><span>${escapeHtml(p.method)} — ${new Date(p.date).toLocaleString("ar-EG")}</span></div><span class="badge">${p.amount} ج</span></div>`;
  }).join(""):`<div class="list-item"><div><strong>لا توجد مدفوعات بعد</strong><span>سجل أول عملية دفع من النموذج</span></div></div>`;
}

async function refreshRecentOwnerPayments() {
  const authAttempt = workspaceAuthAttempt;
  try {
    const supabase = await getSupabase();
    if (authAttempt !== workspaceAuthAttempt || currentAppRole !== "owner") return;
    const { data, error } = await supabase.from("payments")
      .select("student_id,amount,payment_method,paid_at,payment_source,package_sessions")
      .order("paid_at", { ascending: false }).limit(8);
    if (authAttempt !== workspaceAuthAttempt || currentAppRole !== "owner" ||
        !$("payments")?.classList.contains("active-page")) return;
    if (error) throw error;
    payments = (data || []).map(payment => ({
      studentId: payment.student_id,
      amount: Number(payment.amount),
      date: payment.paid_at,
      method: (payment.payment_source === "session_package" ? `باقة ${payment.package_sessions} حصص — ` : "") +
        dailyReportMethodName(payment.payment_method)
    }));
    renderRecentPaymentLog();
  } catch (error) {
    console.error("Recent owner payments unavailable:", error);
  }
}

function dailyReportMoney(value) {
  return `${Number(value || 0).toFixed(2)} جنيه`;
}

function dailyReportMethodName(method) {
  return {
    cash: "نقدي",
    instapay: "انستاباي",
    vodafone_cash: "فودافون كاش",
    bank_transfer: "تحويل بنكي"
  }[method] || method || "";
}

const archivedDailyReportStudents = new Map();

function dailyReportStudentById(studentId) {
  return students.find(
    student => String(student.id) === String(studentId)
  ) || archivedDailyReportStudents.get(String(studentId));
}

function dailyReportItemGroup(student, session) {
  if (session?.group_id) {
    const group = groups.find(group => String(group.dbId) === String(session.group_id));
    return {
      groupKey: session.group_id,
      groupName: session.group?.name || group?.name || "مجموعة غير محددة"
    };
  }

  const group = groupById(student?.group);
  return {
    groupKey: student?.groupId || group?.dbId || student?.group || "",
    groupName: group?.name || student?.groupName || "مجموعة غير محددة"
  };
}

function renderDailyAmountDetails(
  targetId,
  items,
  emptyText
) {
  const target = $(targetId);

  if (!target) return;

  if (!items.length) {
    target.innerHTML =
      `<div class="daily-report-empty">${escapeHtml(emptyText)}</div>`;
    return;
  }

  const groupedItems = new Map();

  items.forEach(item => {
    const groupKey = item.groupKey;

    if (!groupedItems.has(groupKey)) {
      groupedItems.set(groupKey, {
        title: item.groupName,
        items: []
      });
    }

    groupedItems.get(groupKey).items.push(item);
  });

  target.innerHTML = [...groupedItems.values()]
    .map(group => {
      const groupTotal = group.items.reduce(
        (total, item) => total + Number(item.amount || 0),
        0
      );

      return `
        <section class="daily-report-grade">
          <div class="daily-report-grade-head">
            <strong>${escapeHtml(group.title)}</strong>
            <span>${dailyReportMoney(groupTotal)}</span>
          </div>

          <div class="daily-report-rows">
            ${group.items
              .map(item => `
                <div class="daily-report-row">
                  <div class="daily-report-student">
                    <strong>${escapeHtml(item.studentName)}</strong>
                    ${item.note ? `<small>${escapeHtml(item.note)}</small>` : ""}
                  </div>

                  <strong class="daily-report-amount">
                    ${dailyReportMoney(item.amount)}
                  </strong>
                </div>
              `)
              .join("")}
          </div>
        </section>
      `;
    })
    .join("");
}

function renderDailyFreeStudents(freeStudents) {
  const target = $("dailyFreeStudents");

  if (!target) return;

  if (!freeStudents.length) {
    target.innerHTML =
      '<div class="daily-report-empty">لا يوجد طلاب معفيون اليوم</div>';
    return;
  }

  const groupedStudents = new Map();

  freeStudents.forEach(student => {
    const groupName =
      student.group_name || "مجموعة غير محددة";

    if (!groupedStudents.has(groupName)) {
      groupedStudents.set(groupName, []);
    }

    groupedStudents.get(groupName).push(student);
  });

  target.innerHTML = [...groupedStudents.entries()]
    .map(([groupName, groupStudents]) => `
      <section class="daily-report-grade">
        <div class="daily-report-grade-head">
          <strong>${escapeHtml(groupName)}</strong>
          <span>${groupStudents.length} طالب</span>
        </div>

        <div class="daily-report-name-list">
          ${groupStudents
            .map(student =>
              `<span>${escapeHtml(student.student_name || "طالب")}</span>`
            )
            .join("")}
        </div>
      </section>
    `)
    .join("");
}

function setDailyReportLoadingState() {
  [
    ["dailyPaidDetails", "جاري تحميل تفاصيل التحصيل..."],
    ["dailyOtherPaidDetails", "جاري تحميل الدفعات الأخرى..."],
    ["dailyDeferredDetails", "جاري تحميل بيانات الآجل..."],
    ["currentArrearsDetails", "جاري تحميل المتأخرات..."],
    ["dailyFreeStudents", "جاري تحميل أسماء المعفيين..."]
  ].forEach(([targetId, message]) => {
    const target = $(targetId);

    if (target) {
      target.innerHTML =
        `<div class="daily-report-empty">${message}</div>`;
    }
  });
}

async function loadDailyPaymentSummary() {
  const authAttempt = workspaceAuthAttempt;
  const reportIsCurrent = () => authAttempt === workspaceAuthAttempt &&
    pageIsAvailable("payments") && $("payments")?.classList.contains("active-page");
  if (!reportIsCurrent()) return;

  setDailyReportLoadingState();

  const reportDate = localDateISO();
  const dayStart = new Date(`${reportDate}T00:00:00`);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  try {
    const supabase = await getSupabase();
    if (!reportIsCurrent()) return;

    const [
      reportResult,
      sessionsResult,
      paymentsResult
    ] = await Promise.all([
      supabase.rpc(
        "get_owner_daily_payment_report_v2",
        { p_date: reportDate }
      ),
      supabase
        .from("sessions")
        .select("id, group_id, group:groups!sessions_group_id_fkey(name)")
        .eq("session_date", reportDate),
      supabase
        .from("payments")
        .select(
          "student_id, amount, payment_method, paid_at, payment_source, package_sessions, " +
          "attendance:attendance!payments_attendance_id_fkey(" +
            "session:sessions!attendance_session_id_fkey(session_date, group_id, group:groups!sessions_group_id_fkey(name)))"
        )
        .gte("paid_at", dayStart.toISOString())
        .lt("paid_at", dayEnd.toISOString())
        .order("paid_at", { ascending: true })
    ]);

    if (!reportIsCurrent()) return;
    if (reportResult.error) {
      console.error(
        "Daily payment report error:",
        reportResult.error
      );
    }

    // Read archived student names for historical reports without reactivating them.
    // This is read-only and does not alter attendance or financial records.
    archivedDailyReportStudents.clear();
    const archivedIds = [...new Set(
      (paymentsResult.data || [])
        .map(row => String(row.student_id || ""))
        .filter(Boolean)
    )].filter(id => !students.some(student => String(student.id) === id));
    if (archivedIds.length) {
      const { data: archivedRows, error: archivedError } = await supabase
        .from("students")
        .select("id, full_name, group_id, groups!students_group_id_fkey(code, name)")
        .in("id", archivedIds);
      if (!reportIsCurrent()) return;
      if (archivedError) {
        console.warn("Archived student report lookup failed:", archivedError);
      } else {
        (archivedRows || []).forEach(row => {
          archivedDailyReportStudents.set(String(row.id), {
            id: row.id,
            name: row.full_name,
            group: row.groups?.code || "",
            groupId: row.group_id,
            groupName: row.groups?.name
          });
        });
      }
    }

    const reportData = reportResult.data || {};

    $("dailyPaidTotal").textContent =
      reportResult.error
        ? "—"
        : dailyReportMoney(reportData.paid_total);

    $("dailyDeferredTotal").textContent =
      reportResult.error
        ? "—"
        : dailyReportMoney(reportData.deferred_total);

    $("dailyFreeCount").textContent =
      reportResult.error
        ? "—"
        : Number(reportData.free_count || 0);

    const freeStudents =
      Array.isArray(reportData.free_students)
        ? reportData.free_students
        : [];

    if (reportResult.error) {
      $("dailyFreeStudents").innerHTML =
        '<div class="daily-report-empty daily-report-error">تعذر تحميل أسماء المعفيين الآن</div>';
    } else {
      renderDailyFreeStudents(freeStudents);
    }

    const currentArrearsItems = students
      .filter(student => Number(student.dueAmount || 0) > 0)
      .map(student => {
        const groupInfo =
          dailyReportItemGroup(student);

        return {
          studentName: student.name || "طالب",
          amount: Number(student.dueAmount || 0),
          ...groupInfo
        };
      });

    const currentArrearsTotal = currentArrearsItems.reduce(
      (total, item) => total + Number(item.amount || 0),
      0
    );

    $("currentArrearsTotal").textContent =
      dailyReportMoney(currentArrearsTotal);

    $("currentArrearsStudentsCount").textContent =
      `${currentArrearsItems.length} طالب`;

    renderDailyAmountDetails(
      "currentArrearsDetails",
      currentArrearsItems,
      "لا توجد متأخرات حالية على الطلاب"
    );

    let paidItems = [];

    if (paymentsResult.error) {
      console.error(
        "Daily payments details error:",
        paymentsResult.error
      );
    } else {
      paidItems = (paymentsResult.data || [])
        .map(payment => {
          const student =
            dailyReportStudentById(payment.student_id);
          const session = payment.attendance?.session;
          const groupInfo = dailyReportItemGroup(student, session);

          return {
            studentName: student?.name || "طالب غير ظاهر",
            amount: Number(payment.amount || 0),
            sessionDate: session?.session_date,
            note: [
              session?.session_date
                ? `حصة ${session.session_date}`
                : "دفعة مستقلة",
              payment.payment_source === "session_package"
                ? `باقة ${Number(payment.package_sessions || 0)} حصص`
                : "",
              dailyReportMethodName(
                payment.payment_method
              ),
              payment.paid_at
                ? new Date(payment.paid_at).toLocaleTimeString(
                    "ar-EG",
                    {
                      hour: "2-digit",
                      minute: "2-digit"
                    }
                  )
                : ""
            ].filter(Boolean).join(" — "),
            ...groupInfo
          };
        })
        .filter(item => item.amount > 0);
    }

    let attendanceRows = [];
    let attendanceDetailsFailed =
      Boolean(sessionsResult.error);
    const sessionRows = sessionsResult.data || [];

    if (sessionsResult.error) {
      console.error(
        "Daily sessions details error:",
        sessionsResult.error
      );
    } else if (sessionRows.length) {
      const attendanceResult = await supabase
        .from("attendance")
        .select(
          "student_id, session_id, payment_status, charge_amount, paid_amount, package_consumed"
        )
        .in(
          "session_id",
          sessionRows.map(session => session.id)
        );

      if (!reportIsCurrent()) return;
      if (attendanceResult.error) {
        attendanceDetailsFailed = true;
        console.error(
          "Daily attendance details error:",
          attendanceResult.error
        );
      } else {
        attendanceRows = attendanceResult.data || [];
      }
    }

    const sessionById = new Map(
      sessionRows.map(session => [
        String(session.id),
        session
      ])
    );

    const attendancePaidItems = attendanceRows
      .filter(
        row =>
          row.payment_status === "paid" &&
          row.package_consumed !== true
      )
      .map(row => {
        const student =
          dailyReportStudentById(row.student_id);
        const session =
          sessionById.get(String(row.session_id));
        const groupInfo = dailyReportItemGroup(student, session);

        return {
          studentName: student?.name || "طالب غير ظاهر",
          amount: Number(row.charge_amount || 0),
          note: "حصة اليوم",
          sessionDate: reportDate,
          ...groupInfo
        };
      })
      .filter(item => item.amount > 0);

    const paidTotalFromSummary =
      Number(reportData.paid_total || 0);
    const paidPaymentsTotal = paidItems.reduce(
      (total, item) => total + Number(item.amount || 0),
      0
    );
    const paidAttendanceTotal = attendancePaidItems.reduce(
      (total, item) => total + Number(item.amount || 0),
      0
    );

    if (
      attendancePaidItems.length &&
      !reportResult.error &&
      Math.abs(
        paidAttendanceTotal - paidTotalFromSummary
      ) < 0.01 &&
      Math.abs(
        paidPaymentsTotal - paidTotalFromSummary
      ) >= 0.01
    ) {
      paidItems = attendancePaidItems;
    } else if (
      !paidItems.length &&
      attendancePaidItems.length
    ) {
      paidItems = attendancePaidItems;
    }

    if (
      paymentsResult.error &&
      attendanceDetailsFailed
    ) {
      for (const [countId, detailsId] of [
        ["dailyPaidStudentsCount", "dailyPaidDetails"],
        ["dailyOtherPaidCount", "dailyOtherPaidDetails"]
      ]) {
        $(countId).textContent = "—";
        $(detailsId).innerHTML =
          '<div class="daily-report-empty daily-report-error">تعذر تحميل تفاصيل التحصيل الآن</div>';
      }
    } else {
      const todaySessionItems = paidItems.filter(item => item.sessionDate === reportDate);
      const otherPaidItems = paidItems.filter(item => item.sessionDate !== reportDate);
      $("dailyPaidStudentsCount").textContent = `${todaySessionItems.length} عملية`;
      $("dailyOtherPaidCount").textContent = paymentsResult.error ? "—" : `${otherPaidItems.length} عملية`;

      renderDailyAmountDetails(
        "dailyPaidDetails",
        todaySessionItems,
        "لا يوجد تحصيل مرتبط بحصص اليوم"
      );
      renderDailyAmountDetails(
        "dailyOtherPaidDetails",
        otherPaidItems,
        paymentsResult.error ? "تعذر تحميل الدفعات الأخرى" : "لا توجد دفعات أخرى مسجلة اليوم"
      );
    }

    const deferredItems = attendanceRows
      .filter(row => row.payment_status === "due")
      .map(row => {
        const student =
          dailyReportStudentById(row.student_id);
        const session =
          sessionById.get(String(row.session_id));
        const groupInfo = dailyReportItemGroup(student, session);
        const dueAmount = Math.max(
          Number(row.charge_amount || 0) -
            Number(row.paid_amount || 0),
          0
        );

        return {
          studentName: student?.name || "طالب غير ظاهر",
          amount: dueAmount,
          ...groupInfo
        };
      })
      .filter(item => item.amount > 0);

    if (attendanceDetailsFailed) {
      $("dailyDeferredStudentsCount").textContent = "—";
      $("dailyDeferredDetails").innerHTML =
        '<div class="daily-report-empty daily-report-error">تعذر تحميل تفاصيل الآجل الآن</div>';
    } else {
      $("dailyDeferredStudentsCount").textContent =
        `${deferredItems.length} طالب`;

      renderDailyAmountDetails(
        "dailyDeferredDetails",
        deferredItems,
        "لا يوجد آجل مسجل اليوم"
      );
    }

  } catch (error) {
    if (!reportIsCurrent()) return;
    console.error(
      "Daily payment details error:",
      error
    );

    [
      "dailyPaidDetails",
      "dailyOtherPaidDetails",
      "dailyDeferredDetails",
      "dailyFreeStudents"
    ].forEach(targetId => {
      const target = $(targetId);

      if (target) {
        target.innerHTML =
          '<div class="daily-report-empty daily-report-error">تعذر تحميل التفاصيل الآن</div>';
      }
    });
  }
}

function pointsValue(){
  const reason=$("pointsReason").value;
  if(reason==="participation") return Math.min(10,Math.max(1,Number($("participationValue").value)||1));
  if(reason==="exam"){
    const score=Math.max(0,Number($("examScore").value)||0);
    const max=Math.max(1,Number($("examMax").value)||1);
    return Math.round((score/max)*20*10)/10;
  }
  return Number(reason);
}

function selectedPointReasonMeta() {
  const reasonSelect = $("pointsReason");
  const selectedValue = String(reasonSelect?.value || "");
  const reasonText =
    reasonSelect?.options[reasonSelect.selectedIndex]?.text ||
    "نقاط";

  const reasonTypeByValue = {
    "3": "attendance",
    "-10": "absence",
    "-2": "very_late",
    "5": "homework",
    participation: "participation",
    exam: "exam"
  };

  return {
    reasonType: reasonTypeByValue[selectedValue] || "manual",
    reasonText
  };
}

async function applyPoints() {
  const studentId = $("pointsStudent")?.value || "";
  const student = students.find(
    item => String(item.id) === String(studentId)
  );

  if (!student) {
    showToast("اختر الطالب أولًا");
    return;
  }

  const manualInput = $("manualPointsValue");
  const manualText = String(manualInput?.value ?? "").trim();
  const value = manualText !== ""
    ? Number(manualText)
    : pointsValue();

  if (!Number.isFinite(value) || value === 0) {
    showToast("أدخل عدد نقاط صحيح، موجبًا أو سالبًا");
    return;
  }

  const { reasonType, reasonText } =
    selectedPointReasonMeta();

  const applyButton = $("applyPointsBtn");
  if (applyButton) applyButton.disabled = true;

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc(
      "add_points_only",
      {
        p_student_id: student.id,
        p_points: value,
        p_reason_type: reasonType,
        p_reason_text: reasonText
      }
    );

    if (error) throw error;

    if (data?.ok === false) {
      showToast(data?.message || "تعذر تحديث النقاط");
      return;
    }

    await loadStudentsFromSupabase();
    renderAll();

    if ($("pointsStudent")) {
      $("pointsStudent").value = student.id;
    }

    if (manualInput) manualInput.value = "";

    showToast(
      `${value > 0 ? "تمت إضافة" : "تم خصم"} ${Math.abs(value)} نقطة — السبب: ${reasonText}`
    );
  } catch (error) {
    console.error("Apply points error:", error);
    showToast(error?.message || "تعذر تحديث النقاط");
  } finally {
    if (applyButton) applyButton.disabled = false;
  }
}

function pointsStudentGradeKey(student) {
  if (student.schoolGrade) return student.schoolGrade;
  const group = groupById(student.group);

  if (group?.grade) {
    return group.grade;
  }

  const groupId = String(student.group || "").toLowerCase();

  if (groupId.startsWith("kg")) return "kg";
  if (groupId.startsWith("p1")) return "primary_1";
  if (groupId.startsWith("p2")) return "primary_2";
  if (groupId.startsWith("p3")) return "primary_3";
  if (groupId.startsWith("p4")) return "primary_4";
  if (groupId.startsWith("p5")) return "primary_5";
  if (groupId.startsWith("p6")) return "primary_6";

  if (groupId.startsWith("m1")) return "prep_1";
  if (groupId.startsWith("m2")) return "prep_2";
  if (groupId.startsWith("m3")) return "prep_3";

  if (groupId.startsWith("s1")) return "secondary_1";
  if (groupId.startsWith("s2")) return "secondary_2";

  return "";
}

function renderLeaderboard() {
  const leaderboard = $("leaderboard");

  if (!leaderboard) return;

  const selectedGrade =
    $("pointsGradeFilter")?.value || "";

  const rankedStudents = students
    .filter(student => {
      if (!selectedGrade) return true;

      return (
        pointsStudentGradeKey(student) ===
        selectedGrade
      );
    })
    .sort(
      (firstStudent, secondStudent) =>
        Number(secondStudent.points || 0) -
        Number(firstStudent.points || 0)
    );

  leaderboard.innerHTML = rankedStudents.length
    ? rankedStudents
        .map(
          (student, index) => `
            <div class="list-item">
              <div>
                <strong>
                  ${index + 1}. ${student.name}
                </strong>

                <span>
                  ${groupById(student.group)?.name || ""}
                </span>
              </div>

              <span class="badge">
                ${Number(student.points || 0)} نقطة
              </span>
            </div>
          `
        )
        .join("")
    : `
        <div class="list-item">
          لا يوجد طلاب في هذا الصف
        </div>
      `;
}
function scheduleStageName(stage) {
  return {
    primary: "ابتدائي",
    prep: "إعدادي",
    secondary: "ثانوي"
  }[stage] || stage || "غير محدد";
}

function scheduleGradeName(grade) {
  return {
    kg: "KG",
    primary_foundation_a: "تأسيس A",
    primary_foundation_b: "تأسيس B",
    primary_foundation_c: "تأسيس C",
    primary_1: "الصف الأول الابتدائي",
    primary_2: "الصف الثاني الابتدائي",
    primary_3: "الصف الثالث الابتدائي",
    primary_4: "الصف الرابع الابتدائي",
    primary_5: "الصف الخامس الابتدائي",
    primary_6: "الصف السادس الابتدائي",
    prep_1: "الصف الأول الإعدادي",
    prep_2: "الصف الثاني الإعدادي",
    prep_3: "الصف الثالث الإعدادي",
    secondary_1: "الصف الأول الثانوي",
    secondary_2: "الصف الثاني الثانوي",
    secondary_3: "الصف الثالث الثانوي"
  }[grade] || grade || "غير محدد";
}

function scheduleFormatTime(timeValue) {
  if (!timeValue) return "—";

  const [hourText, minuteText = "00"] = String(timeValue).split(":");
  const hour24 = Number(hourText);

  if (!Number.isFinite(hour24)) return String(timeValue);

  const hour12 = hour24 % 12 || 12;
  const period = hour24 >= 12 ? "مساءً" : "صباحًا";

  return `${hour12}:${minuteText.slice(0, 2)} ${period}`;
}
function scheduleTimeToMinutes(timeValue) {
  if (!timeValue) return 0;

  const [hours = "0", minutes = "0"] = String(timeValue).split(":");

  return Number(hours) * 60 + Number(minutes);
}

function scheduleMinutesToLabel(totalMinutes) {
  const hour24 = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const hour12 = hour24 % 12 || 12;
  const period = hour24 >= 12 ? "مساءً" : "صباحًا";

  return `${hour12}:${String(minutes).padStart(2, "0")} ${period}`;
}

function scheduleEscapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function populateNewGroupGradeOptions() {
  const stageSelect = $("newGroupStage");
  const gradeSelect = $("newGroupGrade");

  if (!stageSelect || !gradeSelect) return;

  const gradesByStage = {
    primary: [
      ["kg", "KG"],
      ["primary_foundation_a", "تأسيس A"],
      ["primary_foundation_b", "تأسيس B"],
      ["primary_foundation_c", "تأسيس C"],
      ["primary_1", "الصف الأول الابتدائي"],
      ["primary_2", "الصف الثاني الابتدائي"],
      ["primary_3", "الصف الثالث الابتدائي"],
      ["primary_4", "الصف الرابع الابتدائي"],
      ["primary_5", "الصف الخامس الابتدائي"],
      ["primary_6", "الصف السادس الابتدائي"]
    ],

    prep: [
      ["prep_1", "الصف الأول الإعدادي"],
      ["prep_2", "الصف الثاني الإعدادي"],
      ["prep_3", "الصف الثالث الإعدادي"]
    ],

    secondary: [
      ["secondary_1", "الصف الأول الثانوي"],
      ["secondary_2", "الصف الثاني الثانوي"],
      ["secondary_3", "الصف الثالث الثانوي"]
    ]
  };

  const grades = gradesByStage[stageSelect.value] || [];

  gradeSelect.innerHTML = `
    <option value="">اختر الصف</option>
    ${grades
      .map(
        ([value, label]) =>
          `<option value="${value}">${label}</option>`
      )
      .join("")}
  `;
}

populateNewGroupGradeOptions();

function openQuickScheduleDialog(day, currentMinutes) {
  const dialog = $("quickScheduleDialog");
  const quickGroupSelect = $("quickScheduleGroupSelect");
  const originalGroupSelect = $("scheduleGroupSelect");
  const slotText = $("quickScheduleSlotText");
  const title = dialog?.querySelector("h3");
  const confirmButton = $("confirmQuickScheduleBtn");

  if (
    !dialog ||
    !quickGroupSelect ||
    !originalGroupSelect
  ) {
    return;
  }

  quickGroupSelect.innerHTML =
    originalGroupSelect.innerHTML;

  quickGroupSelect.value = "";

  dialog.dataset.mode = "add";
  dialog.dataset.scheduleId = "";
  dialog.dataset.day = day;
  dialog.dataset.minutes = String(currentMinutes);

  if (title) {
    title.textContent = "اختيار المجموعة";
  }

  if (confirmButton) {
    confirmButton.textContent = "حفظ الموعد";
  }

  if (slotText) {
    slotText.textContent =
      `${day} — ${scheduleMinutesToLabel(currentMinutes)}`;
  }

  dialog.showModal();
}

function openQuickScheduleEditDialog(scheduleId) {
  const schedule = groupSchedules.find(
    item => String(item.id) === String(scheduleId)
  );

  if (!schedule) {
    showToast("تعذر العثور على الموعد");
    return;
  }

  const dialog = $("quickScheduleDialog");
  const quickGroupSelect = $("quickScheduleGroupSelect");
  const originalGroupSelect = $("scheduleGroupSelect");
  const slotText = $("quickScheduleSlotText");
  const title = dialog?.querySelector("h3");
  const confirmButton = $("confirmQuickScheduleBtn");

  if (
    !dialog ||
    !quickGroupSelect ||
    !originalGroupSelect
  ) {
    showToast("تعذر فتح تعديل الموعد");
    return;
  }

  quickGroupSelect.innerHTML =
    originalGroupSelect.innerHTML;

  quickGroupSelect.value = schedule.group_id;

  dialog.dataset.mode = "edit";
  dialog.dataset.scheduleId = schedule.id;

  if (title) {
    title.textContent = "تعديل المجموعة";
  }

  if (confirmButton) {
    confirmButton.textContent = "حفظ التعديل";
  }

  if (slotText) {
    slotText.textContent =
      `${schedule.day_name} — ${scheduleFormatTime(schedule.start_time)}`;
  }

  dialog.showModal();
}

async function saveQuickSchedule() {
  const dialog = $("quickScheduleDialog");
  const quickGroupSelect = $("quickScheduleGroupSelect");

  if (!dialog || !quickGroupSelect) return;

  const groupId = quickGroupSelect.value;
  const mode = dialog.dataset.mode || "add";

  if (!groupId) {
    showToast("اختر المجموعة");
    return;
  }

  if (mode === "edit") {
    const scheduleId = dialog.dataset.scheduleId || "";

    if (!scheduleId) {
      showToast("تعذر تحديد الموعد");
      return;
    }

    try {
      const supabase = await getSupabase();

      const { error } = await supabase
        .from("group_schedules")
        .update({
          group_id: groupId
        })
        .eq("id", scheduleId);

      if (error) {
        throw error;
      }

      await loadScheduleDataFromSupabase();
      renderSchedule();

      dialog.close();
      showToast("تم تعديل المجموعة بنجاح");
    } catch (error) {
      console.error(
        "Quick schedule edit error:",
        error
      );

      if (error?.code === "23505") {
        showToast("هذا الموعد مسجل بالفعل لنفس المجموعة");
        return;
      }

      showToast(
        error?.message || "تعذر تعديل المجموعة"
      );
    }

    return;
  }

  const day = dialog.dataset.day || "";
  const totalMinutes = Number(dialog.dataset.minutes);

  if (!day || !Number.isFinite(totalMinutes)) {
    showToast("تعذر تحديد اليوم أو الوقت");
    return;
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  const timeValue =
    `${String(hours).padStart(2, "0")}:` +
    `${String(minutes).padStart(2, "0")}`;

  $("scheduleEditId").value = "";
  $("scheduleGroupSelect").value = groupId;
  $("scheduleDaySelect").value = day;
  $("scheduleTimeInput").value = timeValue;

  $("scheduleGroupSelect").dispatchEvent(
    new Event("change")
  );

  $("scheduleFormTitle").textContent =
    "إضافة موعد جديد";

  $("saveScheduleBtn").textContent =
    "حفظ الموعد";

  $("cancelScheduleEditBtn").classList.add(
    "hidden"
  );

  await saveSchedule();

  dialog.close();
}

function renderScheduleGrid(scheduleItems, selectedDay = "") {
  const grid = $("scheduleGrid");

  if (!grid) return;

  const allDays = [
    "السبت",
    "الأحد",
    "الاثنين",
    "الثلاثاء",
    "الأربعاء",
    "الخميس",
    "الجمعة"
  ];

  const visibleDays = selectedDay
    ? allDays.filter(day => day === selectedDay)
    : allDays;

  const currentDayName = dayName();
  const currentDayIndex =
    visibleDays.indexOf(currentDayName);

  const mobileDays =
    !selectedDay && currentDayIndex > 0
      ? [
          ...visibleDays.slice(currentDayIndex),
          ...visibleDays.slice(0, currentDayIndex)
        ]
      : visibleDays;

  const startMinutes = 8 * 60;
  const endMinutes = 22 * 60;
  const stepMinutes = 60;

  const timeRows = [];

  for (
    let currentMinutes = startMinutes;
    currentMinutes < endMinutes;
    currentMinutes += stepMinutes
  ) {
    timeRows.push(currentMinutes);
  }

  const schedulesForSlot = (day, currentMinutes) =>
    scheduleItems.filter(item => {
      if (item.day_name !== day) return false;

      return (
        scheduleTimeToMinutes(item.start_time) ===
        currentMinutes
      );
    });

  const sessionMarkup = item => `
    <div class="schedule-grid-session">
      <strong>${scheduleEscapeHtml(
        item.group?.name || ""
      )}</strong>
      <button
        type="button"
        class="schedule-grid-edit-btn"
        data-schedule-id="${scheduleEscapeHtml(item.id)}"
      >
        تعديل
      </button>
      <button
        type="button"
        class="schedule-grid-delete-btn"
        data-schedule-id="${scheduleEscapeHtml(item.id)}"
        aria-label="إزالة المجموعة من هذا الموعد"
      >إزالة</button>
    </div>
  `;

  const header = `
    <thead>
      <tr>
        <th class="schedule-time-column">الوقت</th>
        ${visibleDays
          .map(
            day =>
              `<th>${scheduleEscapeHtml(day)}</th>`
          )
          .join("")}
      </tr>
    </thead>
  `;

  const body = timeRows
    .map(currentMinutes => {
      const cells = visibleDays
        .map(day => {
          const matchingSchedules =
            schedulesForSlot(
              day,
              currentMinutes
            );

          if (!matchingSchedules.length) {
            return `
              <td
                class="schedule-slot schedule-slot-free"
                data-day="${scheduleEscapeHtml(day)}"
                data-minutes="${currentMinutes}"
              >
                <span>متاح</span>
              </td>
            `;
          }

          return `
            <td class="schedule-slot schedule-slot-busy">
              ${matchingSchedules
                .map(sessionMarkup)
                .join("")}
            </td>
          `;
        })
        .join("");

      return `
        <tr>
          <th class="schedule-time-column">
            ${scheduleMinutesToLabel(
              currentMinutes
            )}
          </th>
          ${cells}
        </tr>
      `;
    })
    .join("");

  const mobileSchedule = mobileDays
    .map((day, dayIndex) => {
      const dayScheduleCount = scheduleItems.filter(
        item => item.day_name === day
      ).length;
      const isCurrentDay = day === currentDayName;
      const shouldOpen =
        selectedDay ||
        isCurrentDay ||
        (
          currentDayIndex === -1 &&
          dayIndex === 0
        );

      const slots = timeRows
        .map(currentMinutes => {
          const matchingSchedules =
            schedulesForSlot(
              day,
              currentMinutes
            );
          const timeLabel =
            scheduleMinutesToLabel(
              currentMinutes
            );

          if (!matchingSchedules.length) {
            return `
              <div
                class="schedule-mobile-slot schedule-slot-free"
                data-day="${scheduleEscapeHtml(day)}"
                data-minutes="${currentMinutes}"
              >
                <strong class="schedule-mobile-time">
                  ${timeLabel}
                </strong>
                <span class="schedule-mobile-available">
                  متاح
                </span>
              </div>
            `;
          }

          return `
            <div class="schedule-mobile-slot schedule-mobile-slot-busy">
              <strong class="schedule-mobile-time">
                ${timeLabel}
              </strong>
              <div class="schedule-mobile-sessions">
                ${matchingSchedules
                  .map(sessionMarkup)
                  .join("")}
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <details
          class="schedule-mobile-day"
          ${shouldOpen ? "open" : ""}
        >
          <summary>
            <span class="schedule-mobile-day-name">
              ${scheduleEscapeHtml(day)}
              ${isCurrentDay
                ? '<small>اليوم</small>'
                : ""}
            </span>
            <strong>
              ${dayScheduleCount
                ? `${dayScheduleCount} موعد`
                : "لا توجد مواعيد"}
            </strong>
          </summary>

          <div class="schedule-mobile-slots">
            ${slots}
          </div>
        </details>
      `;
    })
    .join("");

  grid.innerHTML = `
    <div class="schedule-desktop-week">
      <div class="table-wrap schedule-week-table-wrap">
        <table class="schedule-week-table">
          ${header}
          <tbody>${body}</tbody>
        </table>
      </div>
    </div>

    <div class="schedule-mobile-week">
      ${mobileSchedule}
    </div>
  `;

  const isScheduleReadonly =
    $("schedule")?.classList.contains(
      "schedule-readonly"
    );

  grid
    .querySelectorAll(".schedule-grid-edit-btn")
    .forEach(button => {
      if (isScheduleReadonly) {
        button.remove();
        return;
      }

      button.onclick = event => {
        event.stopPropagation();
        openQuickScheduleEditDialog(
          button.dataset.scheduleId
        );
      };
    });

  grid
    .querySelectorAll(".schedule-grid-delete-btn")
    .forEach(button => {
      if (isScheduleReadonly) {
        button.remove();
        return;
      }
      button.onclick = event => {
        event.stopPropagation();
        deleteSchedule(button.dataset.scheduleId);
      };
    });

  grid
    .querySelectorAll(".schedule-slot-free")
    .forEach(cell => {
      if (isScheduleReadonly) {
        cell.onclick = null;

        if (cell.classList.contains(
          "schedule-mobile-slot"
        )) {
          cell.removeAttribute("role");
          cell.removeAttribute("tabindex");
        }

        return;
      }

      if (cell.classList.contains(
        "schedule-mobile-slot"
      )) {
        cell.setAttribute("role", "button");
        cell.setAttribute("tabindex", "0");
      }

      const openSlot = () => {
        openQuickScheduleDialog(
          cell.dataset.day,
          Number(cell.dataset.minutes)
        );
      };

      cell.onclick = openSlot;

      cell.onkeydown = event => {
        if (
          event.key === "Enter" ||
          event.key === " "
        ) {
          event.preventDefault();
          openSlot();
        }
      };
    });
}

let oneOffClassAttempt = null;

function openOneOffClass() {
  if (currentAppRole !== "owner" || $("saveOneOffClassBtn").disabled) return;
  const dialog = $("oneOffClassDialog");
  dialog.querySelector("form").reset();
  oneOffClassAttempt = null;
  $("oneOffClassDate").min = localDateISO();
  $("oneOffClassDate").value = localDateISO();
  $("oneOffGroupPicker").innerHTML = '<option value="">اختر المجموعة</option>' +
    groups.filter(group => !group.oneOffDate).map(group =>
      `<option value="${escapeHtml(group.id)}">${escapeHtml(group.name)}</option>`).join("");
  $("oneOffStudentPicker").innerHTML = [...students].sort((a, b) => a.name.localeCompare(b.name, "ar")).map(student =>
    `<label class="list-item"><input type="checkbox" value="${escapeHtml(student.id)}">
      ${escapeHtml(student.name)} — ${escapeHtml(groupById(student.group)?.name || "")}</label>`).join("");
  updateOneOffBilling();
  dialog.showModal();
}

function updateOneOffBilling() {
  const separate = $("oneOffClassBilling").value === "separate";
  $("oneOffPriceField").hidden = !separate;
  $("oneOffClassPrice").required = separate;
}

function selectOneOffGroup() {
  const group = groupById($("oneOffGroupPicker").value);
  const date = $("oneOffClassDate").value;
  const ids = new Set(students.filter(student => studentInGroup(student, group, date)).map(student => student.id));
  $("oneOffStudentPicker").querySelectorAll("input").forEach(input => {
    if (ids.has(input.value)) input.checked = true;
  });
}

function filterOneOffStudents() {
  const term = $("oneOffStudentSearch").value.trim().toLocaleLowerCase("ar");
  $("oneOffStudentPicker").querySelectorAll("label").forEach(label => {
    label.classList.toggle("hidden", !label.textContent.toLocaleLowerCase("ar").includes(term));
  });
}

async function saveOneOffClass(event) {
  event.preventDefault();
  const button = $("saveOneOffClassBtn");
  if (currentAppRole !== "owner" || button.disabled) return;
  const request = {
    p_name: $("oneOffClassName").value.trim(), p_date: $("oneOffClassDate").value,
    p_time: $("oneOffClassTime").value, p_billing: $("oneOffClassBilling").value,
    p_price: $("oneOffClassBilling").value === "separate" ? Number($("oneOffClassPrice").value) : 0,
    p_students: [...$("oneOffStudentPicker").querySelectorAll("input:checked")].map(input => input.value).sort()
  };
  if (!request.p_name) return showToast("اكتب اسم الحصة");
  if (!request.p_students.length) return showToast("اختر طالبًا واحدًا على الأقل");
  const key = JSON.stringify(request);
  if (oneOffClassAttempt?.key !== key) oneOffClassAttempt = { key, id: crypto.randomUUID() };
  button.disabled = true;
  try {
    const db = await getSupabase();
    const { error } = await db.rpc("create_one_off_class", { ...request, p_id: oneOffClassAttempt.id });
    if (error) throw error;
    $("oneOffClassDialog").close();
    const loaded = await loadScheduleDataFromSupabase();
    if (loaded !== false) renderAll();
    showToast("تم تسجيل الحصة الإضافية في الجدول");
  } catch (error) {
    console.error("Extra class save failed:", error);
    showToast(error?.message === "INVALID_ONE_OFF_ROSTER" ?
      "راجع الطلاب وموعد الحصة. لازم يكونوا مسجلين قبل بدايتها." : "تعذر حفظ الحصة الإضافية");
  } finally {
    button.disabled = false;
  }
}

function renderSchedule() {
  const groupSelect = $("scheduleGroupSelect");
  const groupInfo = $("scheduleGroupInfo");
  const stageFilter = $("scheduleFilterStage");
  const gradeFilter = $("scheduleFilterGrade");
  const groupFilter = $("scheduleFilterGroup");
  const dayFilter = $("scheduleFilterDay");
  const tableBody = $("scheduleTableBody");

  if (
    !groupSelect ||
    !groupInfo ||
    !stageFilter ||
    !gradeFilter ||
    !groupFilter ||
    !dayFilter ||
    !tableBody
  ) {
    return;
  }
  $("openOneOffClassBtn")?.classList.toggle("hidden", currentAppRole !== "owner");
  const extraList = $("oneOffScheduleList");
  if (extraList) extraList.innerHTML = scheduleGroups.filter(group => group.one_off_date && group.one_off_date >= localDateISO())
    .sort((a, b) => a.one_off_date.localeCompare(b.one_off_date) || a.start_time.localeCompare(b.start_time))
    .map(group => `<div class="list-item"><strong>${escapeHtml(group.name)}</strong>
      <span>${escapeHtml(group.one_off_date)} · ${escapeHtml(scheduleFormatTime(group.start_time))}</span></div>`).join("");
  const selectedFormGroup = groupSelect.value;
  const selectedStage = stageFilter.value;
  const selectedGrade = gradeFilter.value;
  const selectedGroup = groupFilter.value;

  const sortedGroups = scheduleGroups.filter(group => !group.one_off_date).sort((a, b) => {
    const stageCompare = String(a.stage || "").localeCompare(
      String(b.stage || ""),
      "ar"
    );

    if (stageCompare !== 0) return stageCompare;

    const gradeCompare = String(a.grade || "").localeCompare(
      String(b.grade || ""),
      "ar"
    );

    if (gradeCompare !== 0) return gradeCompare;

    return String(a.name || "").localeCompare(String(b.name || ""), "ar");
  });

  groupSelect.innerHTML = `
    <option value="">اختر المجموعة</option>
    ${sortedGroups
      .map(
        group => `
          <option value="${group.id}">
            ${scheduleGradeName(group.grade)} — ${group.name}
          </option>
        `
      )
      .join("")}
  `;

  if (
    selectedFormGroup &&
    sortedGroups.some(group => group.id === selectedFormGroup)
  ) {
    groupSelect.value = selectedFormGroup;
  }

  const formGroup = sortedGroups.find(
    group => group.id === groupSelect.value
  );

  groupInfo.textContent = formGroup
    ? `المرحلة: ${scheduleStageName(formGroup.stage)} — الصف: ${scheduleGradeName(formGroup.grade)}`
    : "اختر المجموعة لعرض المرحلة والصف الدراسي.";

  const availableGrades = [
    ...new Set(
      sortedGroups
        .filter(group => !selectedStage || group.stage === selectedStage)
        .map(group => group.grade)
        .filter(Boolean)
    )
  ];

  gradeFilter.innerHTML = `
    <option value="">كل الصفوف</option>
    ${availableGrades
      .map(
        grade => `
          <option value="${grade}">
            ${scheduleGradeName(grade)}
          </option>
        `
      )
      .join("")}
  `;

  if (
    selectedGrade &&
    availableGrades.includes(selectedGrade)
  ) {
    gradeFilter.value = selectedGrade;
  }

  const groupsForFilter = sortedGroups.filter(group => {
    const stageMatches =
      !stageFilter.value || group.stage === stageFilter.value;

    const gradeMatches =
      !gradeFilter.value || group.grade === gradeFilter.value;

    return stageMatches && gradeMatches;
  });

  groupFilter.innerHTML = `
    <option value="">كل المجموعات</option>
    ${groupsForFilter
      .map(
        group => `
          <option value="${group.id}">
            ${group.name}
          </option>
        `
      )
      .join("")}
  `;

  if (
    selectedGroup &&
    groupsForFilter.some(group => group.id === selectedGroup)
  ) {
    groupFilter.value = selectedGroup;
  }

  const dayOrder = {
    السبت: 1,
    الأحد: 2,
    الاثنين: 3,
    الثلاثاء: 4,
    الأربعاء: 5,
    الخميس: 6,
    الجمعة: 7
  };

  const filteredSchedules = groupSchedules
    .map(schedule => ({
      ...schedule,
      group: sortedGroups.find(
        group => group.id === schedule.group_id
      )
    }))
    .filter(item => item.group)
    .filter(item => {
      const stageMatches =
        !stageFilter.value ||
        item.group.stage === stageFilter.value;

      const gradeMatches =
        !gradeFilter.value ||
        item.group.grade === gradeFilter.value;

      const groupMatches =
        !groupFilter.value ||
        item.group_id === groupFilter.value;

      const dayMatches =
        !dayFilter.value ||
        item.day_name === dayFilter.value;

      return (
        stageMatches &&
        gradeMatches &&
        groupMatches &&
        dayMatches
      );
    })
    .sort((a, b) => {
      const dayDifference =
        (dayOrder[a.day_name] || 99) -
        (dayOrder[b.day_name] || 99);

      if (dayDifference !== 0) return dayDifference;

      return String(a.start_time || "").localeCompare(
        String(b.start_time || "")
      );
    });

    renderScheduleGrid(
  filteredSchedules,
  dayFilter.value
);

  tableBody.innerHTML = filteredSchedules.length
    ? filteredSchedules
        .map(
          item => `
            <tr>
              <td>${item.day_name}</td>
              <td>${scheduleFormatTime(item.start_time)}</td>
              <td>${scheduleStageName(item.group.stage)}</td>
              <td>${scheduleGradeName(item.group.grade)}</td>
              <td>${item.group.name}</td>
              <td>
                <div class="inline-fields">
                  <button
                    type="button"
                    class="secondary-btn schedule-edit-btn"
                    data-schedule-id="${item.id}"
                  >
                    تعديل
                  </button>

                  <button
                    type="button"
                    class="secondary-btn schedule-delete-btn"
                    data-schedule-id="${item.id}"
                  >
                    حذف
                  </button>
                </div>
              </td>
            </tr>
          `
        )
        .join("")
    : `
        <tr>
          <td colspan="6">لا توجد مواعيد مسجلة بهذه الاختيارات.</td>
        </tr>
      `;

  stageFilter.onchange = () => {
    gradeFilter.value = "";
    groupFilter.value = "";
    renderSchedule();
  };

  gradeFilter.onchange = () => {
    groupFilter.value = "";
    renderSchedule();
  };

  groupFilter.onchange = renderSchedule;
  dayFilter.onchange = renderSchedule;
  groupSelect.onchange = renderSchedule;

  document
    .querySelectorAll(".schedule-edit-btn")
    .forEach(button => {
      button.onclick = () =>
        editSchedule(button.dataset.scheduleId);
    });

  document
    .querySelectorAll(".schedule-delete-btn")
    .forEach(button => {
      button.onclick = () =>
        deleteSchedule(button.dataset.scheduleId);
    });
    const saveScheduleButton = $("saveScheduleBtn");
  if (saveScheduleButton) {
    saveScheduleButton.onclick = saveSchedule;
  }

  const cancelScheduleButton = $("cancelScheduleEditBtn");
  if (cancelScheduleButton) {
    cancelScheduleButton.onclick = resetScheduleForm;
  }

  if ($("schedule")?.classList.contains("schedule-readonly")) {
  document
    .querySelectorAll(".schedule-edit-btn, .schedule-delete-btn")
    .forEach(button => {
      button.style.display = "none";
    });
}
}
function resetScheduleForm() {
  const editId = $("scheduleEditId");
  const groupSelect = $("scheduleGroupSelect");
  const daySelect = $("scheduleDaySelect");
  const timeInput = $("scheduleTimeInput");
  const formTitle = $("scheduleFormTitle");
  const saveButton = $("saveScheduleBtn");
  const cancelButton = $("cancelScheduleEditBtn");

  if (editId) editId.value = "";
  if (groupSelect) groupSelect.value = "";
  if (daySelect) daySelect.value = "";
  if (timeInput) timeInput.value = "";

  if (formTitle) {
    formTitle.textContent = "إضافة موعد جديد";
  }

  if (saveButton) {
    saveButton.textContent = "حفظ الموعد";
  }

  if (cancelButton) {
    cancelButton.classList.add("hidden");
  }

  renderSchedule();
}

async function saveSchedule() {
  const editId = $("scheduleEditId")?.value || "";
  const groupId = $("scheduleGroupSelect")?.value || "";
  const dayName = $("scheduleDaySelect")?.value || "";
  const startTime = $("scheduleTimeInput")?.value || "";

  if (!groupId) {
    showToast("اختر المجموعة");
    return;
  }

  if (!dayName) {
    showToast("اختر يوم الحصة");
    return;
  }

  if (!startTime) {
    showToast("حدد وقت الحصة");
    return;
  }

  const wasEditing = Boolean(editId);

  try {
    const supabase = await getSupabase();

    let result;

    if (wasEditing) {
      result = await supabase
        .from("group_schedules")
        .update({
          group_id: groupId,
          day_name: dayName,
          start_time: startTime,
          is_active: true
        })
        .eq("id", editId);
    } else {
      result = await supabase
        .from("group_schedules")
        .insert({
          group_id: groupId,
          day_name: dayName,
          start_time: startTime,
          is_active: true
        });
    }

    if (result.error) {
      throw result.error;
    }

    await loadScheduleDataFromSupabase();

    resetScheduleForm();
    renderDashboard();

    showToast(
      wasEditing
        ? "تم تعديل الموعد بنجاح"
        : "تم إضافة الموعد بنجاح"
    );
  } catch (error) {
    console.error("Schedule save error:", error);

    if (error.code === "23505") {
      showToast("هذا الموعد مسجل بالفعل لنفس المجموعة");
      return;
    }

    showToast(error.message || "تعذر حفظ الموعد");
  }
}

function editSchedule(scheduleId) {
  const schedule = groupSchedules.find(
    item => String(item.id) === String(scheduleId)
  );

  if (!schedule) {
    showToast("تعذر العثور على الموعد");
    return;
  }

  $("scheduleEditId").value = schedule.id;
  $("scheduleGroupSelect").value = schedule.group_id;

  renderSchedule();

  $("scheduleDaySelect").value = schedule.day_name;
  $("scheduleTimeInput").value = String(
    schedule.start_time || ""
  ).slice(0, 5);

  $("scheduleFormTitle").textContent = "تعديل الموعد";
  $("saveScheduleBtn").textContent = "حفظ التعديل";
  $("cancelScheduleEditBtn").classList.remove("hidden");

  $("scheduleFormTitle")?.scrollIntoView({
    behavior: "smooth",
    block: "center"
  });
}

async function deleteSchedule(scheduleId) {
  const schedule = groupSchedules.find(
    item => String(item.id) === String(scheduleId)
  );

  if (!schedule) {
    showToast("تعذر العثور على الموعد");
    return;
  }

  const group = scheduleGroups.find(
    item => item.id === schedule.group_id
  );

  const confirmed = window.confirm(
    `هل تريد إزالة المجموعة من خانة الجدول؟ سيصبح الموعد متاحًا، ولن يتم حذف المجموعة أو الطلاب أو سجلات الحصص السابقة.\n\n${group?.name || "المجموعة"} — ${schedule.day_name} — ${scheduleFormatTime(schedule.start_time)}`
  );

  if (!confirmed) {
    return;
  }

  try {
    const supabase = await getSupabase();

    const { error } = await supabase
      .from("group_schedules")
      .delete()
      .eq("id", scheduleId);

    if (error) {
      throw error;
    }

    await loadScheduleDataFromSupabase();

    if ($("scheduleEditId")?.value === scheduleId) {
      resetScheduleForm();
    } else {
      renderSchedule();
    }

    renderDashboard();
    showToast("تم إخلاء الموعد وأصبح متاحًا");
  } catch (error) {
    console.error("Schedule delete error:", error);
    showToast(error.message || "تعذر حذف الموعد");
  }
}
function renderParent(){
  const id=String($("parentStudent").value||students[0]?.id||"");
  const s=students.find(x=>String(x.id)===id);
  if(!s){$("parentCard").innerHTML="";return;}
  $("parentCard").innerHTML=`
    <div class="parent-content">
      <div class="parent-hero">
        <h3>${s.name}</h3>
        ${Number(s.rewardStars || 0) > 0 ? `<p class="student-reward-stars" aria-label="نجوم الإنجاز">${'<span class="milestone-earned-star" aria-hidden="true"></span>'.repeat(s.rewardStars)}</p>` : ""}
        <p>${groupById(s.group).name} — ${s.school}</p>
        <div class="parent-summary">
          <div class="metric"><strong>${s.points}</strong><span>Points</span></div>
          <div class="metric"><strong>${s.dueSessions}/3</strong><span>حصص متراكمة</span></div>
          <div class="metric"><strong>${s.dueAmount} ج</strong><span>المستحق</span></div>
          <div class="metric"><strong>${Number(s.packageSessions || 0)}</strong><span>حصص الباقة</span></div>
        </div>
      </div>
      <div class="timeline">
        <div class="timeline-item"><strong>الحضور</strong><span>حضر ${s.present} — غاب ${s.absent} — تأخر ${s.late}</span></div>
        <div class="timeline-item"><strong>آخر تحديث للنقاط</strong><span>يظهر سبب كل إضافة أو خصم وتاريخها في النسخة الكاملة.</span></div>
        <div class="timeline-item"><strong>الإشعارات</strong><span>ستصل داخل التطبيق وعلى واتساب بعد ربط الخدمة.</span></div>
        <button class="whatsapp-btn" onclick="sendWhatsApp('${s.id}')">فتح رسالة واتساب جاهزة</button>
      </div>
    </div>`;
}

function sendWhatsApp(id){
  const s=students.find(x=>x.id===id);
  const message=`Mr Mohamed Mahmoud%0Aالطالب: ${encodeURIComponent(s.name)}%0Aالمجموعة: ${encodeURIComponent(groupById(s.group).name)}%0Aالحصص المتراكمة: ${s.dueSessions} من 3%0Aإجمالي المستحق: ${s.dueAmount} جنيه%0ARصيد Points: ${s.points}`;
  window.open(`https://wa.me/${s.phone}?text=${message}`,"_blank");
}

async function saveSettings(){
  const p=Number($("primaryPrice").value), m=Number($("prepPrice").value), s=Number($("secondaryPrice").value);
  const packageSessions = Number(
    $("defaultPackageSessions")?.value || 8
  );

  if (
    !Number.isInteger(packageSessions) ||
    packageSessions < 1 ||
    packageSessions > 100
  ) {
    showToast("عدد حصص الباقة يجب أن يكون رقمًا صحيحًا من 1 إلى 100");
    return;
  }

  if (
    ![p, m, s].every(
      price => Number.isFinite(price) && price > 0 && price <= 10000
    )
  ) {
    showToast("اكتب أسعار حصص صحيحة أكبر من صفر");
    return;
  }

  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc(
      "set_academy_billing_settings",
      {
        p_default_package_sessions: packageSessions,
        p_primary_price: p,
        p_prep_price: m,
        p_secondary_price: s
      }
    );

    if (error) throw error;

    defaultPackageSessions = Number(
      data?.default_package_sessions || packageSessions
    );
    groups.forEach(group => {
      if (group.stage === "primary") group.price = p;
      if (group.stage === "prep") group.price = m;
      if (group.stage === "secondary") group.price = s;
    });
    updateSessionPackageSummary();
    showToast("تم حفظ أسعار الحصص وعدد حصص الباقة");
    loadAttendance();
  } catch (error) {
    console.error("Package settings save error:", error);
    showToast(
      isPackageFeatureMissing(error)
        ? "خاصية الباقات تحتاج تفعيل قاعدة البيانات أولًا"
        : error?.message || "تعذر حفظ إعدادات الأسعار والباقة"
    );
  }
}
async function changePassword() {
  const currentPassword = $("currentPassword").value;
  const newPassword = $("newPassword").value;
  const confirmNewPassword = $("confirmNewPassword").value;

  if (!currentPassword || !newPassword || !confirmNewPassword) {
    showToast("من فضلك أكمل جميع خانات كلمة المرور");
    return;
  }

  if (newPassword !== confirmNewPassword) {
    showToast("كلمة المرور الجديدة وتأكيدها غير متطابقين");
    return;
  }

  if (currentPassword === newPassword) {
    showToast("كلمة المرور الجديدة يجب أن تكون مختلفة عن الحالية");
    return;
  }

  try {
    const supabase = await getSupabase();

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) throw userError || new Error("لا يوجد مستخدم مسجل");

    const user = userData.user;

    const credentials = user.email
      ? { email: user.email, password: currentPassword }
      : { phone: user.phone, password: currentPassword };

    const { error: verifyError } = await supabase.auth.signInWithPassword(credentials);

    if (verifyError) {
      showToast("كلمة المرور الحالية غير صحيحة");
      return;
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword
    });

    if (updateError) throw updateError;

    $("currentPassword").value = "";
    $("newPassword").value = "";
    $("confirmNewPassword").value = "";

    showToast("تم تغيير كلمة المرور بنجاح");
  } catch (error) {
    console.error("Change password error:", error);
    showToast("تعذر تغيير كلمة المرور");
  }
}
async function adminResetPassword() {
  let phone = $("resetPasswordPhone")?.value.trim().replace(/\D/g, "") || "";
  const newPassword = $("resetPasswordNew")?.value || "";
  const confirmPassword = $("resetPasswordConfirm")?.value || "";

  if (phone.startsWith("20") && phone.length === 12) {
    phone = "0" + phone.slice(2);
  }

  if (!/^01[0125]\d{8}$/.test(phone)) {
    showToast("اكتب رقم هاتف مصري صحيح");
    return;
  }

  if (newPassword.length < 6) {
    showToast("كلمة المرور الجديدة يجب ألا تقل عن 6 أحرف");
    return;
  }

  if (newPassword !== confirmPassword) {
    showToast("كلمة المرور الجديدة وتأكيدها غير متطابقين");
    return;
  }

  const button = $("adminResetPasswordBtn");

  try {
    if (button) {
      button.disabled = true;
      button.textContent = "جاري إعادة التعيين...";
    }

    const supabase = await getSupabase();

    const { data, error } = await supabase.functions.invoke(
      "admin-password-reset",
      {
        body: {
          phone,
          new_password: newPassword
        }
      }
    );

    if (error) {
  let errorBody = null;

  try {
    errorBody = await error.context?.json();
  } catch {}

  if (errorBody?.error === "User not found") {
    showToast("لم يتم العثور على حساب بهذا الرقم");
    return;
  }

  if (errorBody?.error === "Owner only") {
    showToast("إعادة تعيين كلمة المرور متاحة للمالك فقط");
    return;
  }

  if (errorBody?.error === "Unauthorized") {
    showToast("انتهت الجلسة، سجل الدخول مرة أخرى");
    return;
  }

  throw error;
}

    if (!data?.ok) {
      if (data?.error === "User not found") {
        showToast("لم يتم العثور على حساب بهذا الرقم");
        return;
      }

      if (data?.error === "Owner only") {
        showToast("إعادة تعيين كلمة المرور متاحة للمالك فقط");
        return;
      }

      throw new Error(data?.error || "Password reset failed");
    }

    $("resetPasswordPhone").value = "";
    $("resetPasswordNew").value = "";
    $("resetPasswordConfirm").value = "";

    showToast("تم إعادة تعيين كلمة المرور بنجاح");
  } catch (error) {
    console.error("Admin reset password error:", error);
    showToast("تعذر إعادة تعيين كلمة المرور");
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = "إعادة تعيين كلمة المرور";
    }
  }
}
function togglePointsFields(){
  const v=$("pointsReason").value;
  $("participationFields").classList.toggle("hidden",v!=="participation");
  $("examFields").classList.toggle("hidden",v!=="exam");
}
async function updateGroup() {
 const groupCode = $("manageGroupSelect").value;
  const name = $("manageGroupName").value.trim();
 const timeText = $("manageGroupTime").value.trim();
const timeMatch = timeText.match(/(\d{1,2}):(\d{2})/);

let hours = timeMatch ? Number(timeMatch[1]) : 0;
const minutes = timeMatch ? timeMatch[2] : "00";

if (timeText.includes("مساء") && hours < 12) hours += 12;
if (timeText.includes("صباح") && hours === 12) hours = 0;

const time = `${String(hours).padStart(2, "0")}:${minutes}:00`;

 if (!groupCode || !name || !time) {
    showToast("أدخل اسم ووقت المجموعة");
    return;
  }

  const supabase = await getSupabase();

  const { error } = await supabase
    .from("groups")
    .update({
  name,
  start_time: time
})
  
.eq("id", groupById(groupCode)?.dbId);
  if (error) {
    console.error(error);
    showToast("تعذر تعديل المجموعة");
    return;
  }

  const group = groupById(groupCode);
  if (group) {
    group.name = name;
    group.time = time;
  }

  populateSelects();
  renderAll();
  showToast("تم تعديل المجموعة بنجاح");
}

function addScheduleRow() {
  const row = document.createElement("div");
  row.className = "schedule-row";

  row.innerHTML = `
    <select class="schedule-day">
      <option value="saturday">السبت</option>
      <option value="sunday">الأحد</option>
      <option value="monday">الاثنين</option>
      <option value="tuesday">الثلاثاء</option>
      <option value="wednesday">الأربعاء</option>
      <option value="thursday">الخميس</option>
      <option value="friday">الجمعة</option>
    </select>

    <input class="schedule-time" type="time">

    <button type="button" class="remove-schedule-row">حذف</button>
  `;

  row.querySelector(".remove-schedule-row").addEventListener("click", () => {
    row.remove();
  });

  $("scheduleRows").appendChild(row);
}
window.addEventListener("beforeinstallprompt",e=>{
  e.preventDefault(); deferredPrompt=e; $("installBtn").classList.remove("hidden");
});
$("installBtn").addEventListener("click",async()=>{
  if(!deferredPrompt)return;
  deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt=null; $("installBtn").classList.add("hidden");
});

$("loginBtn").addEventListener("click",login);
$("showParentSignupBtn")?.addEventListener("click", showParentSignup);
$("backToLoginBtn")?.addEventListener("click", hideParentSignup);
$("parentSignupBtn")?.addEventListener("click", createParentAccount);
$("logoutBtn")?.addEventListener("click", logout);
$("parentLogoutBtn")?.addEventListener("click", logout);
$("teacherReaderScreenLogout")?.addEventListener("click", logout);
$("parentEnableNotificationsBtn")?.addEventListener(
  "click",
  enableParentNotifications
);
$("togglePassword")?.addEventListener("click", event => {
  event.preventDefault();

  const passwordInput = $("loginPassword");

  if (!passwordInput) return;

  passwordInput.type =
    passwordInput.type === "password"
      ? "text"
      : "password";
});
$("menuBtn").addEventListener("click",()=>document.querySelector(".sidebar").classList.toggle("open"));
document.querySelectorAll("#navMenu button").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));
$("loadGroupBtn").addEventListener("click",loadAttendance);
$("manageGroupSelect").addEventListener("change", async () => {
  const groupId = $("manageGroupSelect").value;
  const group = groupById(groupId);
  const schedulesBox = $("manageGroupSchedules");

  if (!group) {
    schedulesBox.innerHTML = "";
    return;
  }

  $("manageGroupName").value = group.name || "";
  $("manageGroupTime").value = group.time || "";

  if ($("manageGroupStage")) {
    $("manageGroupStage").value = group.stage || "primary";
  }

  schedulesBox.innerHTML = "<p>جاري تحميل المواعيد...</p>";

  const supabase = await getSupabase();

  const { data: schedules, error } = await supabase
    .from("group_schedules")
    .select("id, day_name, start_time")
    .eq("group_id", group.dbId)
    .order("created_at", { ascending: true });

  if (error) {
    console.error(error);
    schedulesBox.innerHTML = "<p>تعذر تحميل مواعيد المجموعة</p>";
    return;
  }

  if (!schedules || schedules.length === 0) {
    schedulesBox.innerHTML = "<p>لا توجد مواعيد مسجلة لهذه المجموعة</p>";
    return;
  }

  const dayNames = {
    saturday: "السبت",
    sunday: "الأحد",
    monday: "الاثنين",
    tuesday: "الثلاثاء",
    wednesday: "الأربعاء",
    thursday: "الخميس",
    friday: "الجمعة"
  };

  schedulesBox.innerHTML = schedules
    .map((schedule) => {
      const time = String(schedule.start_time || "").slice(0, 5);

      return `
        <div class="group-schedule-item">
          <strong>${dayNames[schedule.day_name] || schedule.day_name}</strong>
          <span>${time}</span>
        </div>
      `;
    })
    .join("");
});
async function saveNewGroupWithSchedules(event) {
  event.preventDefault();

  const stage = $("newGroupStage")?.value || "";
  const grade = $("newGroupGrade")?.value || "";
  const name = $("newGroupName")?.value.trim() || "";

  if (!stage) {
    showToast("اختر المرحلة");
    return;
  }

  if (!grade) {
    showToast("اختر الصف");
    return;
  }

  if (!name) {
    showToast("اكتب اسم المجموعة");
    return;
  }

  try {
    const supabase = await getSupabase();
    const sessionPrice = stage === "primary" ? 15 : 20;
    const groupCode = `group-${Date.now()}`;

    const { data: newGroup, error: groupError } = await supabase
      .from("groups")
      .insert({
        code: groupCode,
        name,
        stage,
        grade,
        meeting_days: [],
        start_time: null,
        session_price: sessionPrice
      })
      .select()
      .single();

    if (groupError) {
      throw groupError;
    }

    groups.push({
      id: newGroup.code,
      code: newGroup.code,
      databaseId: newGroup.id,
      groupId: newGroup.id,
      name: newGroup.name,
      stage: newGroup.stage,
      grade: newGroup.grade,
      days: [],
      meeting_days: [],
      time: "",
      start_time: null,
      price: Number(newGroup.session_price || sessionPrice)
    });

    $("addGroupForm")?.reset();
    populateNewGroupGradeOptions();
    $("addGroupDialog")?.close();

    await loadScheduleDataFromSupabase();
    renderAll();

    showToast(
      "تمت إضافة المجموعة ويمكنك تحديد موعدها من صفحة الجدول"
    );
  } catch (error) {
    console.error("Add group error:", error);
    showToast(error.message || "تعذر إضافة المجموعة");
  }
}
$("saveAttendanceBtn").addEventListener("click", async () => {
  const button = $("saveAttendanceBtn");
  if (!button || button.dataset.saving === "true") return;

  button.dataset.saving = "true";
  try {
    await saveAttendance();
  } finally {
    button.dataset.saving = "false";
  }
});
$("walaaSessionAccessBtn")?.addEventListener("click", toggleWalaaSessionAccess);
$("sendHomeworkBtn")?.addEventListener("click", sendHomework);
$("homeworkGrade")?.addEventListener("change", loadHomeworkAdmin);
$("saveLessonContentBtn")?.addEventListener("click", saveLessonContent);
$("resetLessonContentBtn")?.addEventListener("click", () => {
  clearLessonContentForm();
});
$("extractLessonContentBtn")?.addEventListener(
  "click",
  extractLessonContentFromFiles
);
$("applyLessonOcrBtn")?.addEventListener("click", applyLessonOcrText);
$("clearLessonOcrBtn")?.addEventListener("click", clearLessonOcrImport);
$("lessonImportFiles")?.addEventListener("change", event => {
  const files = Array.from(event.target.files || []);
  const firstFile = files[0];

  lessonOcrApplied = false;
  if ($("lessonOcrReview")) $("lessonOcrReview").value = "";
  if ($("applyLessonOcrBtn")) {
    $("applyLessonOcrBtn").disabled = false;
    $("applyLessonOcrBtn").textContent =
      "تنظيم وإضافة إلى خانات الحصة";
  }

  if (
    firstFile &&
    $("lessonContentTitle") &&
    !$("lessonContentTitle").value.trim()
  ) {
    $("lessonContentTitle").value = lessonOcrDefaultTitle();
  }

  $("lessonOcrReviewWrap")?.classList.add("hidden");
  $("lessonOcrActions")?.classList.add("hidden");
  $("lessonOcrProgress")?.classList.add("hidden");
});
$("lessonContentGroup")?.addEventListener("change", async () => {
  clearLessonContentForm({ keepDate: true });
  await loadLessonContentAdmin();
});
$("lessonContentDate")?.addEventListener("change", event => {
  const selectedDate = event.target.value;
  const existing = lessonContentAdminItems.find(item =>
    String(item.lesson_date || "") === selectedDate
  );

  if (existing) {
    editLessonContent(existing.id);
    return;
  }

  clearLessonContentForm({ keepDate: true });
  $("lessonContentDate").value = selectedDate;
});
document.querySelectorAll("[data-lesson-rate]").forEach(button => {
  button.addEventListener("click", () => {
    setLessonSpeechRate(button.dataset.lessonRate);
  });
});
$("stopLessonSpeechBtn")?.addEventListener("click", stopLessonSpeech);
$("homeworkCameraInput")?.addEventListener("change", event => {
  addHomeworkFiles(event.target.files);
  event.target.value = "";
});
$("homeworkFileInput")?.addEventListener("change", event => {
  addHomeworkFiles(event.target.files);
  event.target.value = "";
});
$("studentSearch").addEventListener("input",e=>renderStudents(e.target.value));
$("studentGroupFilter").addEventListener("change", renderStudents);
$("addStudentBtn").addEventListener("click",()=>$("studentDialog").showModal());
$("addStudentFromAttendanceBtn").addEventListener("click", () => $("studentDialog").showModal());
$("saveStudentBtn").addEventListener("click",e=>{e.preventDefault();addStudent();});
$("studentEditForm")?.addEventListener("submit", event => {
  event.preventDefault();
  saveStudentEdits();
});
$("editStudentGrade")?.addEventListener("change", () => {
  populateEditStudentGroupOptions();
});
$("studentEditCancelBtn")?.addEventListener(
  "click",
  closeStudentEditDialog
);
$("registerPaymentBtn").addEventListener("click",registerPayment);
$("paymentStudent")?.addEventListener("change", loadSelectedStudentDue);
$("attendancePaymentGrade")?.addEventListener("change", () => {
  filterAttendancePaymentStudents();
  loadAttendanceStudentDue();
});
$("attendancePaymentStudent")?.addEventListener("change", loadAttendanceStudentDue);
$("attendanceRegisterPaymentBtn")?.addEventListener("click", registerAttendancePayment);
$("packagePaymentGrade")?.addEventListener(
  "change",
  filterPackagePaymentStudents
);
$("packagePaymentStudent")?.addEventListener(
  "change",
  () => {
    resetPackagePurchaseSessionCount();
    updateSessionPackageSummary();
  }
);
$("packagePaymentSessions")?.addEventListener("input", event => {
  event.target.dataset.userEdited = "true";
  sessionPackageRequestToken = "";
  sessionPackageRequestSessions = 0;
  updateSessionPackageSummary();
});
$("registerSessionPackageBtn")?.addEventListener(
  "click",
  registerStudentSessionPackage
);
$("attendanceArrearsForm")?.addEventListener("submit", event => {
  event.preventDefault();
  registerAttendanceRowArrearsPayment();
});
$("attendanceArrearsAmount")?.addEventListener(
  "input",
  updateAttendanceArrearsAmountPreview
);
$("attendanceArrearsCancelBtn")?.addEventListener(
  "click",
  closeAttendanceArrearsDialog
);
$("pointsReason").addEventListener("change",togglePointsFields);
$("applyPointsBtn").addEventListener("click",applyPoints);
$("parentStudent").addEventListener("change",renderParent);
$("parentChildSelect")?.addEventListener("change", (e) => {
  parentScheduleSessionVersion += 1;
  renderParentChild(e.target.value);
});
$("parentSessionDetailsCloseBtn")?.addEventListener(
  "click",
  closeParentSessionDetails
);
$("parentSessionDetailsBackBtn")?.addEventListener(
  "click",
  closeParentSessionDetails
);
$("parentSessionStopSpeechBtn")?.addEventListener(
  "click",
  stopLessonSpeech
);
$("parentSessionDetailsDialog")?.addEventListener("close", () => {
  stopLessonSpeech();
  parentSessionDetailsDate = "";
  parentSessionDetailsId = "";
  parentSessionDetailsChildId = "";
});
$("parentSessionDetailsDialog")?.addEventListener("click", event => {
  if (event.target === event.currentTarget) {
    closeParentSessionDetails();
  }
});

document.addEventListener("input", event => {
  markAttendanceWorkspaceDirty(event.target);
  if (
    isPersistableWorkspaceField(event.target) ||
    event.target?.closest?.("#attendanceBody")
  ) {
    scheduleWorkspaceDraftSave();
  }
});

document.addEventListener("change", event => {
  markAttendanceWorkspaceDirty(event.target);
  if (
    isPersistableWorkspaceField(event.target) ||
    event.target?.closest?.("#attendanceBody")
  ) {
    scheduleWorkspaceDraftSave();
  }
});

document.addEventListener("click", () => {
  setTimeout(() => {
    if (safeOpenDialogDraft()) scheduleWorkspaceDraftSave();
  }, 0);
});

document.querySelectorAll("dialog").forEach(dialog => {
  dialog.addEventListener("close", scheduleWorkspaceDraftSave);
});

window.addEventListener("scroll", scheduleWorkspaceDraftSave, {
  passive: true
});

window.addEventListener("beforeunload", saveWorkspaceDraftNow);
window.addEventListener("pagehide", saveWorkspaceDraftNow);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    saveWorkspaceDraftNow();
  }
});
$("saveSettingsBtn").addEventListener("click",saveSettings);
$("changePasswordBtn")?.addEventListener("click", changePassword);
$("adminResetPasswordBtn")?.addEventListener("click", adminResetPassword);
$("updateGroupBtn").addEventListener("click", updateGroup);
$("addGroupBtn").addEventListener("click", () => {
 
  $("addGroupDialog").showModal();
});
$("addGroupForm").addEventListener("submit", saveNewGroupWithSchedules);
  
$("newStage").addEventListener("change",()=>{
  const stage=$("newStage").value;
  $("newGroup").innerHTML=groups.filter(g=>g.stage===stage).map(g=>`<option value="${g.id}">${g.name}</option>`).join("");
});

$("confirmQuickScheduleBtn")?.addEventListener(
  "click",
  saveQuickSchedule
);

$("cancelQuickScheduleBtn")?.addEventListener(
  "click",
  () => {
    $("quickScheduleDialog")?.close();
  }
);
$("pointsGradeFilter")?.addEventListener(
  "change",
  renderLeaderboard
);

const attendanceLiveSyncTimer = setInterval(
  runAttendanceLiveSync,
  ATTENDANCE_LIVE_SYNC_INTERVAL_MS
);
const studentSnapshotSyncTimer = setInterval(
  refreshStudentSnapshotLive,
  STUDENT_SNAPSHOT_SYNC_INTERVAL_MS
);
const parentDashboardSyncTimer = setInterval(
  refreshParentDashboardLive,
  PARENT_DASHBOARD_SYNC_INTERVAL_MS
);

async function runAppLiveSync(options = {}) {
  const parentResources = options.parentResources === true;

  await Promise.allSettled([
    runAttendanceLiveSync(),
    refreshStudentSnapshotLive({ forceRender: true }),
    refreshParentDashboardLive({ reloadResources: parentResources })
  ]);
}

window.addEventListener("focus", () => {
  runAppLiveSync({ parentResources: true });
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    runAppLiveSync({ parentResources: true });
  }
});
window.addEventListener("pageshow", event => {
  if (event.persisted) {
    runAppLiveSync({ parentResources: true });
  }
});

setToday();
populateSelects();
$("groupSelect")?.addEventListener("change", event => {
  const group = groupById(event.target.value);
  if (group?.oneOffDate) $("sessionDate").value = group.oneOffDate;
  loadAttendance();
});
$("sessionDate")?.addEventListener("change", event => {
  attendanceDateAutoFollowToday =
    String(event.target?.value || "") === localDateISO();
  loadAttendance();
});
if ($("homeworkDate")) $("homeworkDate").value = localDateISO();
if ($("lessonContentDate")) {
  $("lessonContentDate").value = localDateISO();
}
renderHomeworkSelectedFiles();
loadAttendance();
togglePointsFields();
if("serviceWorker" in navigator){window.addEventListener("load",()=>navigator.serviceWorker.register("service-worker.js").catch(()=>{}));}

checkSession();

function ensurePackageCorrectionButton() {
  const purchase = $("registerSessionPackageBtn");
  if (!purchase) return;
  let button = $("correctSessionPackageBtn");
  if (!button) {
    button = document.createElement("button");
    button.id = "correctSessionPackageBtn";
    button.type = "button";
    button.className = "secondary-btn wide";
    button.textContent = "تصحيح باقة مسجلة — للمالك";
    button.onclick = correctStudentSessionPackage;
    purchase.after(button);
  }
  button.hidden = currentAppRole !== "owner";
  button.disabled = packageCorrectionSaving || sessionPackageSaving;
}
async function correctStudentSessionPackage() {
  if (currentAppRole !== "owner" || packageCorrectionSaving || sessionPackageSaving) return;
  const student = students.find(item => String(item.id) === String($("packagePaymentStudent")?.value));
  if (!student) return showToast("اختر الطالب أولًا");
  packageCorrectionSaving = true;
  updateSessionPackageSummary();
  let correctionCommitted = false;
  try {
    const supabase = await getSupabase();
    const { data: history, error } = await supabase.rpc("get_student_package_purchase_history", { p_student_id: student.id });
    if (error) throw error;
    if (!history?.length) return showToast("لا توجد باقات قابلة للتصحيح");
    const choice = window.prompt("اختر رقم الباقة المسجلة للطالب " + student.name + "\n" +
      history.map((p, i) => (i + 1) + ": " + p.sessions_total + " حصة، المتبقي " + p.sessions_remaining +
        "، المبلغ " + p.amount_paid + " جنيه، " + new Date(p.purchased_at).toLocaleDateString("ar-EG")).join("\n"));
    if (choice === null) return;
    const index = Number(choice) - 1;
    if (!Number.isInteger(index) || !history[index]) return showToast("رقم الباقة غير صحيح");
    const item = history[index];
    const value = window.prompt("عدد الحصص الصحيح للباقة كاملة (شامل الحصص المستهلكة):", String(item.sessions_total));
    if (value === null) return;
    const sessions = Number(value);
    const used = item.sessions_total - item.sessions_remaining;
    if (!Number.isInteger(sessions) || sessions < Math.max(1, used) || sessions > 100)
      return showToast("العدد يجب أن يكون من 1 إلى 100 ولا يقل عن الحصص المستهلكة: " + used);
    if (sessions === item.sessions_total) return;
    const reason = window.prompt("اكتب سبب تصحيح الباقة:");
    if (!reason?.trim()) return;
    if (reason.trim().length > 1000) return showToast("سبب التصحيح طويل جدًا");
    const amount = Number((sessions * Number(item.unit_price)).toFixed(2));
    if (!window.confirm("تصحيح باقة " + student.name + " من " + item.sessions_total + " إلى " + sessions +
      " حصة. سيتغير المبلغ المسجل من " + item.amount_paid + " إلى " + amount +
      " جنيه، والمتبقي إلى " + (sessions - used) + ". هذا تصحيح تسجيل وليس تحصيلًا أو رد أموال. تأكيد؟")) return;
    const { error: correctionError } = await supabase.rpc("correct_student_session_package", {
      p_package_id: item.id, p_expected_total: item.sessions_total,
      p_expected_remaining: item.sessions_remaining, p_sessions: sessions, p_reason: reason.trim()
    });
    if (correctionError) throw correctionError;
    correctionCommitted = true;
    await loadStudentSessionPackageBalances();
    refreshAttendanceRowPackageState(student.id);
    // Fetch authoritative recent receipts: local history can contain the original wrong amount.
    const { data: receipts, error: receiptsError } = await supabase.from("payments")
      .select("id,student_id,amount,payment_method,paid_at,payment_source,package_sessions")
      .order("paid_at", {ascending: false}).limit(8);
    if (receiptsError) throw receiptsError;
    payments = (receipts || []).map(payment => ({
      studentId: payment.student_id, amount: Number(payment.amount), date: payment.paid_at,
      method: (payment.payment_source === "session_package" ? `باقة ${payment.package_sessions} حصص — ` : "") + dailyReportMethodName(payment.payment_method)
    }));
    renderPayments();
    updateSessionPackageSummary();
    renderStudents();
    showToast("تم تصحيح الباقة وتحديث رصيد الحصص والمدفوعات");
  } catch (error) {
    showToast(correctionCommitted
      ? "تم التصحيح في قاعدة البيانات، لكن تعذر تحديث العرض؛ حدّث الصفحة"
      : error?.message || "تعذر تصحيح الباقة؛ تحقق من تطبيق تحديث قاعدة البيانات");
  } finally { packageCorrectionSaving = false; updateSessionPackageSummary(); }
}


/* Permanent awards are read from the server, never inferred from current points. */
let parentMilestoneRenderVersion = 0;
let milestoneLinkBusy = false;
const milestoneOpenRequests = new Map();
let parentMilestonePresentationBusy = false;

async function renderParentMilestoneRewards(child) {
  const version = ++parentMilestoneRenderVersion;
  let node = document.getElementById("parentMilestoneRewards");
  if (!node) {
    node = document.createElement("div");
    node.id = "parentMilestoneRewards";
    $("parentChildName").parentElement?.append(node);
  }
  if (node.dataset.studentId !== String(child.id)) {
    node.replaceChildren();
    node.removeAttribute("role");
    node.removeAttribute("aria-label");
    node.dataset.studentId = String(child.id);
  }
  try {
    const db = await getSupabase();
    const { data, error } = await db.rpc("get_parent_milestone_rewards", { p_student_id: child.id });
    if (error) throw error;
    if (version !== parentMilestoneRenderVersion || currentAppRole !== "parent") return;
    const awards = data || [];
    node.replaceChildren();
    if (!awards.length) return;
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", "نجوم الإنجاز: " + awards.length);
    for (const award of awards) {
      const star = document.createElement("span");
      star.className = "milestone-earned-star";
      star.setAttribute("aria-hidden", "true");
      node.append(star);
    }
    // Deliver missed celebrations inside the app, even without a push subscription.
    void presentPendingParentMilestone(child, awards);
  } catch (error) {
    if (version !== parentMilestoneRenderVersion || currentAppRole !== "parent") return;
    node.textContent = "تعذر تحميل نجوم الإنجاز. ";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "إعادة المحاولة";
    retry.onclick = () => renderParentMilestoneRewards(child);
    node.append(retry);
    console.warn("Parent milestones unavailable", error);
  }
}

async function presentPendingParentMilestone(child, awards) {
  if (parentMilestonePresentationBusy || milestoneLinkBusy || currentAppRole !== "parent" ||
      document.getElementById("studentMilestoneCelebration") ||
      new URL(window.location.href).searchParams.has("milestone") ||
      String($("parentChildSelect")?.value || child.id) !== String(child.id)) return;
  const pending = awards.filter(a => !a.opened_at).sort((a,b) => a.milestone_points-b.milestone_points)[0];
  if (!pending) return;
  parentMilestonePresentationBusy = true;
  try { await openParentMilestone(child.id, pending.milestone_points); }
  catch (error) { console.warn("Milestone celebration deferred", error); }
  finally { parentMilestonePresentationBusy = false; }
}

async function openParentMilestone(studentId, milestone) {
  if (currentAppRole !== "parent" || !Number.isInteger(milestone) || milestone < 200 || milestone % 200) return false;
  const key = String(studentId) + ":" + milestone;
  if (milestoneOpenRequests.has(key)) return milestoneOpenRequests.get(key);
  const task = (async () => {
    const child = parentDashboardData.children?.find(c => String(c.id) === String(studentId));
    if (!child) return false;
    const db = await getSupabase();
    const { data: awards, error } = await db.rpc("get_parent_milestone_rewards", { p_student_id: child.id });
    if (error) throw error;
    if (!awards?.some(a => a.milestone_points === milestone)) return false;
    const { data: firstOpen, error: openError } = await db.rpc("open_parent_milestone", { p_student_id: child.id, p_milestone: milestone });
    if (openError) throw openError;
    // Re-check account/child after network awaits; logging out must discard stale results.
    if (currentAppRole !== "parent" || !parentDashboardData.children?.includes(child)) return false;
    if (firstOpen) showParentMilestoneCelebration(child, milestone, () => {
      if (currentAppRole === "parent" && parentDashboardData.children?.includes(child) &&
          String($("parentChildSelect")?.value || child.id) === String(child.id)) {
        void renderParentMilestoneRewards(child);
      }
    });
    return true;
  })();
  milestoneOpenRequests.set(key, task);
  try { return await task; } finally { milestoneOpenRequests.delete(key); }
}

async function openMilestoneFromNotification() {
  if (milestoneLinkBusy || currentAppRole !== "parent") return;
  const original = new URL(window.location.href);
  const studentId = original.searchParams.get("student_id");
  const milestone = Number(original.searchParams.get("milestone"));
  if (!studentId || !Number.isInteger(milestone) || milestone < 200 || milestone % 200) return;
  milestoneLinkBusy = true;
  try {
    const handled = await openParentMilestone(studentId, milestone);
    if (handled && window.location.href === original.href) {
      original.searchParams.delete("milestone");
      original.searchParams.delete("student_id");
      window.history.replaceState(window.history.state, "", original.pathname + original.search + original.hash);
      const child = parentDashboardData.children?.find(c => String(c.id) === studentId);
      if (child) {
        if ($("parentChildSelect")) $("parentChildSelect").value = studentId;
        renderParentChild(studentId);
      }
    }
  } catch (error) {
    // Retain the link for an explicit retry or the next online event.
    showToast("تعذر فتح إشعار الإنجاز. أعد المحاولة عند عودة الاتصال.");
  } finally { milestoneLinkBusy = false; }
}
if (typeof window !== "undefined") {
  window.addEventListener("load", openMilestoneFromNotification);
  window.addEventListener("online", openMilestoneFromNotification);
}

function showStudentMilestoneCelebration(studentId, milestone) {
  const student = students.find(c => String(c.id) === String(studentId));
  if (!student || !student.rewardMilestones?.includes(milestone)) return;
  showParentMilestoneCelebration(student, milestone);
}

function showParentMilestoneCelebration(child, milestone, onDismiss) {
  if (!child || !Number.isInteger(milestone) || milestone < 200 || milestone % 200) return;
  document.getElementById("studentMilestoneCelebration")?.dismissMilestone?.(false);
  const previousFocus = document.activeElement;
  const overlay = document.createElement("div");
  overlay.id = "studentMilestoneCelebration";
  overlay.className = "milestone-celebration";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "احتفال إنجاز الطالب");
  const panel = document.createElement("div");
  panel.className = "milestone-celebration-panel";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "milestone-celebration-close";
  close.textContent = "إغلاق ×";
  const dismiss = (advance = true) => {
    window.clearTimeout(dismissTimer);
    if (!overlay.isConnected) return;
    overlay.remove();
    if (previousFocus?.isConnected) previousFocus.focus();
    if (advance) onDismiss?.();
  };
  overlay.dismissMilestone = dismiss;
  const dismissTimer = window.setTimeout(dismiss, 8000);
  close.onclick = () => dismiss();
  const level = document.createElement("div");
  level.className = "milestone-level-badge";
  level.textContent = "LEVEL " + (milestone / 200);
  const title = document.createElement("h2");
  title.dir = "ltr";
  title.textContent = "LEVEL COMPLETED!";
  const subtitle = document.createElement("p");
  subtitle.className = "milestone-level-unlocked";
  subtitle.textContent = "أحسنت! اجتزت مرحلة جديدة";
  const aura = document.createElement("div");
  aura.className = "milestone-star-aura";
  const star = document.createElement("div");
  star.className = "milestone-celebration-star";
  star.setAttribute("aria-label", "نجمة ذهبية");
  aura.append(star);
  const points = document.createElement("h3");
  points.dir = "ltr";
  points.textContent = milestone + " POINTS!";
  const message = document.createElement("p");
  message.textContent = "مبروك يا " + child.name + "! استحققت جائزة " + milestone + " نقطة والنجمة رقم " + (milestone / 200) + ".";
  const brand = document.createElement("small");
  brand.textContent = "Mr Mohamed Mahmoud";
  const progress = document.createElement("div");
  progress.className = "milestone-dismiss-progress";
  progress.setAttribute("aria-hidden", "true");
  panel.append(close, level, title, subtitle, aura, points, message, brand, progress);
  overlay.append(panel);
  for (let i = 0; i < 30; i++) {
    const confetti = document.createElement("span");
    confetti.className = "milestone-confetti";
    confetti.style.left = ((i * 37) % 100) + "%";
    confetti.style.animationDelay = ((i * 11) % 19 / 10) + "s";
    overlay.append(confetti);
  }
  overlay.addEventListener("click", event => { if (event.target === overlay) dismiss(); });
  overlay.addEventListener("keydown", event => {
    if (event.key === "Escape") dismiss();
    if (event.key === "Tab") { event.preventDefault(); close.focus(); }
  });
  document.body.append(overlay);
  close.focus();
}

async function refreshStudentMilestoneLevels(targetStudents) {
  try {
    const db = await getSupabase();
    const levels = new Map();
    // Supabase caps row results; count all awards instead of silently truncating stars.
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db.from("student_milestone_rewards")
        .select("student_id,milestone_points").order("student_id").order("milestone_points")
        .range(offset, offset + 999);
      if (error) throw error;
      for (const reward of data || []) {
        const key = String(reward.student_id);
        if (!levels.has(key)) levels.set(key, []);
        levels.get(key).push(reward.milestone_points);
      }
      if ((data || []).length < 1000) break;
    }
    for (const student of targetStudents) {
      student.rewardMilestones = levels.get(String(student.id)) || [];
      student.rewardStars = student.rewardMilestones.length;
    }
  } catch (error) { console.warn("Reward stars unavailable", error); }
}

// A visible owner session drains the queue; production also needs a scheduled
// invocation to deliver/retry when every staff device is closed (rollout gate).
let milestonePushBusy = false;
let milestonePushLastAttempt = 0;
async function dispatchMilestonePush() {
  if (currentAppRole !== "owner" || document.hidden || milestonePushBusy || Date.now() - milestonePushLastAttempt < 60000) return;
  milestonePushBusy = true;
  milestonePushLastAttempt = Date.now();
  try {
    const db = await getSupabase();
    const { error } = await db.functions.invoke("send-milestone-push", { body: {} });
    if (error) console.warn("Milestone push deferred", error);
  } catch (error) { console.warn("Milestone push deferred", error); }
  finally { milestonePushBusy = false; }
}
if (typeof window !== "undefined") {
  window.setInterval(dispatchMilestonePush, 60000);
  window.addEventListener("online", dispatchMilestonePush);
}
