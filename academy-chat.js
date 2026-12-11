(() => {
  "use strict";

  const bucket = "academy-chat";
  const maxSize = 15 * 1024 * 1024;
  const mediaTypes = {
    "image/jpeg": "image", "image/png": "image", "image/webp": "image", "image/gif": "image",
    "application/pdf": "pdf", "audio/webm": "audio", "audio/ogg": "audio",
    "audio/mp4": "audio", "audio/mpeg": "audio", "audio/aac": "audio", "audio/wav": "audio"
  };
  const kindLabels = { image: "صورة", pdf: "ملف PDF", audio: "رسالة صوتية" };
  const dateFormat = new Intl.DateTimeFormat("ar-EG", { dateStyle: "short", timeStyle: "short" });
  const template = document.getElementById("academyChatTemplate");
  const parentPage = document.getElementById("parentMessages");
  const staffPage = document.getElementById("academyInbox");
  if (!template || !parentPage || !staffPage) return;

  let active = null;
  const elements = [];
  const make = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  };

  function build(page, staff) {
    const root = template.content.cloneNode(true);
    const ui = { page, staff };
    root.querySelectorAll("[data-chat]").forEach(node => { ui[node.dataset.chat] = node; });
    ui.layout.classList.toggle("academy-chat-staff", staff);
    ui.inbox.hidden = !staff;
    ui.thread.hidden = staff;
    ui.heading.textContent = staff ? "" : "رسائل الأكاديمية";
    elements.push(ui);
    page.append(root);
    ui.form.addEventListener("submit", event => { event.preventDefault(); void send(ui); });
    ui.file.addEventListener("change", () => {
      const file = ui.file.files[0];
      ui.file.value = "";
      if (file) attach(ui, file);
    });
    ui.remove.addEventListener("click", () => {
      if (active?.ui !== ui || active.sending) return;
      active.attachment = null;
      showAttachment(active);
    });
    ui.voice.addEventListener("click", () => { void record(ui); });
    ui.older.addEventListener("click", () => { if (active?.ui === ui) void refreshHistory(active, true); });
    ui.refresh.addEventListener("click", () => { if (active?.ui === ui) void refresh(active); });
    ui.back.addEventListener("click", () => {
      if (active?.ui !== ui || active.sending || active.recorder || active.startingRecorder) return;
      selectThread(active, null);
    });
    return ui;
  }

  const parentUI = build(parentPage, false);
  const staffUI = build(staffPage, true);

  function visible(model) {
    return active === model && currentAuthenticatedUserId === model.user && !document.hidden &&
      (model.ui.staff ? model.ui.page.classList.contains("active-page") :
        !model.ui.page.hidden && !document.getElementById("parentPortal").classList.contains("hidden"));
  }

  function open(ui) {
    if (!currentAuthenticatedUserId || (ui.staff
      ? !pageIsAvailable("academyInbox") : currentAppRole !== "parent")) return;
    if (active?.ui === ui && active.user === currentAuthenticatedUserId) {
      void refresh(active);
      return;
    }
    reset();
    const model = {
      ui, user: currentAuthenticatedUserId, parent: null, generation: 0,
      messages: new Map(), urls: new Set(), inboxSignature: "", attachment: null, draft: null
    };
    active = model;
    selectThread(model, ui.staff ? null : { parent_id: model.user });
    void refresh(model);
  }

  function reset() {
    if (active) {
      const model = active;
      active = null;
      if (model.recorder?.state === "recording") model.recorder.stop();
      model.stream?.getTracks().forEach(track => track.stop());
      clearTimeout(model.recordTimer);
      model.urls.forEach(url => URL.revokeObjectURL(url));
    }
    for (const ui of elements) {
      ui.form.reset();
      ui.list.replaceChildren();
      ui.parents.replaceChildren();
      ui.status.textContent = "";
      ui.attachment.hidden = true;
      ui.voice.textContent = "تسجيل صوت";
      ui.send.disabled = ui.file.disabled = ui.body.disabled = ui.remove.disabled = ui.voice.disabled = false;
      ui.older.disabled = ui.older.hidden = true;
      ui.thread.hidden = ui.staff;
      ui.inbox.hidden = !ui.staff;
    }
  }

  function selectThread(model, conversation) {
    const { ui } = model;
    model.parent = conversation?.parent_id || null;
    model.generation++;
    model.messages.clear();
    model.urls.forEach(url => URL.revokeObjectURL(url));
    model.urls.clear();
    model.attachment = model.draft = null;
    model.historyRequest = null;
    ui.form.reset();
    ui.list.replaceChildren();
    ui.status.textContent = "";
    ui.older.hidden = true;
    ui.older.disabled = false;
    showAttachment(model);
    ui.thread.hidden = !model.parent;
    ui.inbox.hidden = !ui.staff || Boolean(model.parent);
    ui.back.hidden = !ui.staff;
    ui.heading.textContent = ui.staff ? conversation?.parent_name || "ولي أمر" : "رسائل الأكاديمية";
    ui.identity.textContent = ui.staff && conversation ? accountIdentity(conversation) : "";
    if (model.parent) void refreshHistory(model);
    if (ui.staff && !model.parent) void refreshInbox(model);
  }

  function accountIdentity(conversation) {
    const students = (conversation.students || []).map(student =>
      student.group ? `${student.name} (${student.group})` : student.name);
    return [
      students.length ? students.join("، ") : "",
      conversation.phone_ending ? `الهاتف ينتهي بـ ${conversation.phone_ending}` : ""
    ].filter(Boolean).join(" · ");
  }

  async function refreshInbox(model) {
    if (model.inboxLoading || !visible(model) || model.parent) return;
    model.inboxLoading = true;
    try {
      const db = await getSupabase();
      const { data, error } = await db.rpc("academy_chat_inbox_identity");
      if (error) throw error;
      if (!visible(model) || model.parent) return;
      const rows = data || [];
      const signature = JSON.stringify(rows);
      if (signature === model.inboxSignature) return;
      model.inboxSignature = signature;
      model.ui.status.textContent = "";
      model.ui.parents.replaceChildren(...rows.map(conversation => {
        const button = make("button", "", "academy-chat-conversation");
        button.type = "button";
        button.append(make("strong", conversation.parent_name || "ولي أمر"),
          make("div", accountIdentity(conversation), "academy-chat-identity"),
          make("span", conversation.last_body || kindLabels[conversation.last_kind] || ""),
          make("small", dateFormat.format(new Date(conversation.last_sent_at))));
        button.addEventListener("click", () => { if (active === model) selectThread(model, conversation); });
        return button;
      }));
      if (!rows.length) model.ui.parents.append(make("p", "لا توجد رسائل من أولياء الأمور حتى الآن"));
    } catch {
      if (visible(model) && !model.parent) model.ui.status.textContent = "تعذر تحميل الرسائل. جرّب التحديث.";
    } finally {
      model.inboxLoading = false;
    }
  }

  async function openAttachment(model, row, target) {
    if (active !== model) return;
    const generation = model.generation;
    target.disabled = true;
    const originalLabel = target.textContent;
    target.textContent = "جارٍ التحميل…";
    try {
      const db = await getSupabase();
      const { data, error } = await db.storage.from(bucket).download(row.object_path);
      if (error || !data) throw error;
      if (active !== model || model.generation !== generation) return;
      const url = URL.createObjectURL(new Blob([data], { type: row.mime }));
      model.urls.add(url);
      let viewer;
      if (row.kind === "image") {
        viewer = make("img");
        viewer.src = url;
        viewer.alt = row.file_name || "صورة مرفقة";
      } else if (row.kind === "audio") {
        viewer = make("audio");
        viewer.src = url;
        viewer.controls = true;
        viewer.preload = "metadata";
      } else {
        viewer = make("a", "تنزيل " + (row.file_name || "PDF"));
        viewer.href = url;
        viewer.download = row.file_name || "attachment.pdf";
      }
      target.replaceWith(viewer);
    } catch {
      target.textContent = originalLabel + " — حاول مرة أخرى";
      target.disabled = false;
    }
  }

  function messageNode(model, row) {
    const node = make("li", "", row.mine ? "academy-chat-message own" : "academy-chat-message");
    const meta = make("div", "", "academy-chat-message-meta");
    meta.append(make("strong", row.mine ? "أنت" : row.sender_name),
      make("time", dateFormat.format(new Date(row.sent_at))));
    node.append(meta);
    if (row.body) {
      const body = make("p", row.body);
      body.dir = "auto";
      node.append(body);
    }
    if (row.object_path) {
      const attachment = make("button", kindLabels[row.kind] + (row.kind === "pdf" ? " · " + (row.file_name || "") : ""), "secondary-btn");
      attachment.type = "button";
      attachment.addEventListener("click", () => { void openAttachment(model, row, attachment); });
      node.append(attachment);
    }
    return node;
  }

  async function refreshHistory(model, older = false) {
    if (!visible(model) || !model.parent || model.historyRequest) return;
    const { ui, generation } = model;
    const request = {};
    model.historyRequest = request;
    const first = model.messages.values().next().value;
    if (older && first) ui.older.disabled = true;
    try {
      const db = await getSupabase();
      const args = { p_parent: model.parent };
      if (older && first) Object.assign(args, { p_before_at: first.sent_at, p_before_id: first.id });
      const { data, error } = await db.rpc("academy_chat_history", args);
      if (error) throw error;
      if (!visible(model) || model.generation !== generation) return;
      const rows = [...(data || [])].reverse();
      const fresh = rows.filter(row => !model.messages.has(row.id));
      const atBottom = ui.list.scrollHeight - ui.list.clientHeight - ui.list.scrollTop < 70;
      const height = ui.list.scrollHeight;
      const fragment = document.createDocumentFragment();
      fresh.forEach(row => fragment.append(messageNode(model, row)));
      if (older) {
        model.messages = new Map([...fresh.map(row => [row.id, row]), ...model.messages]);
        ui.list.prepend(fragment);
        ui.list.scrollTop += ui.list.scrollHeight - height;
      } else {
        fresh.forEach(row => model.messages.set(row.id, row));
        ui.list.append(fragment);
        if (atBottom || fresh.some(row => row.mine)) ui.list.scrollTop = ui.list.scrollHeight;
      }
      if (!first || older) ui.older.hidden = rows.length < 40;
      if (!model.sending && !model.recorder && !model.startingRecorder && ui.status.dataset.historyError === "true") {
        ui.status.textContent = "";
        ui.status.dataset.historyError = "";
      }
    } catch {
      if (visible(model) && model.generation === generation && !model.sending && !model.recorder) {
        ui.status.textContent = "تعذر تحميل المحادثة. جرّب التحديث.";
        ui.status.dataset.historyError = "true";
      }
    } finally {
      if (model.historyRequest === request) {
        model.historyRequest = null;
        ui.older.disabled = false;
      }
    }
  }

  async function refresh(model) {
    if (!visible(model)) return;
    if (model.parent) await refreshHistory(model);
    else await refreshInbox(model);
  }

  function showAttachment(model) {
    const { ui } = model;
    ui.attachment.hidden = !model.attachment;
    ui.attachmentName.textContent = model.attachment?.name || "";
  }

  function attach(ui, file) {
    const model = active;
    if (model?.ui !== ui || model.sending || model.recorder || model.startingRecorder) return;
    const mime = file.type.split(";", 1)[0].toLowerCase();
    if (!mediaTypes[mime] || !file.size || file.size > maxSize) {
      ui.status.textContent = "اختار صورة أو PDF أو ملفًا صوتيًا حجمه أقل من أو يساوي ١٥ ميجابايت.";
      return;
    }
    model.attachment = file;
    model.draft = null;
    ui.status.textContent = "";
    showAttachment(model);
  }

  function composerDisabled(model, disabled) {
    const { ui } = model;
    for (const control of [ui.send,ui.file,ui.body,ui.remove,ui.voice,ui.back]) control.disabled = disabled;
  }

  async function record(ui) {
    const model = active;
    if (model?.ui !== ui || model.sending || model.startingRecorder) return;
    if (model.recorder?.state === "recording") {
      model.recorder.stop();
      return;
    }
    if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) {
      ui.status.textContent = "التسجيل الصوتي غير متاح هنا. تقدر ترفق ملفًا صوتيًا من زر المرفقات.";
      return;
    }
    model.startingRecorder = true;
    composerDisabled(model, true);
    ui.status.textContent = "جارٍ طلب إذن الميكروفون…";
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!visible(model)) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      model.stream = stream;
      const mime = ["audio/webm", "audio/ogg", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const parts = [];
      model.recorder = recorder;
      let recordingFailed = false;
      recorder.addEventListener("dataavailable", event => { if (event.data.size) parts.push(event.data); });
      recorder.addEventListener("error", () => { recordingFailed = true; });
      recorder.addEventListener("stop", () => {
        clearTimeout(model.recordTimer);
        stream.getTracks().forEach(track => track.stop());
        model.recorder = model.stream = null;
        if (active !== model) return;
        composerDisabled(model, false);
        ui.voice.textContent = "تسجيل صوت";
        const type = (recorder.mimeType || parts[0]?.type || "").split(";", 1)[0];
        if (recordingFailed || !parts.length || !mediaTypes[type]) {
          ui.status.textContent = "لم يكتمل التسجيل. جرّب مرة أخرى.";
          return;
        }
        const extension = { "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/webm": "webm" }[type] || "audio";
        attach(ui, new File(parts, "رسالة صوتية." + extension, { type }));
      });
      recorder.start(500);
      ui.voice.disabled = false;
      ui.voice.textContent = "إيقاف التسجيل";
      ui.status.textContent = "جارٍ التسجيل… الحد دقيقتان.";
      model.recordTimer = setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, 120000);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      model.recorder = model.stream = null;
      if (active === model) {
        composerDisabled(model, false);
        ui.status.textContent = "تعذر التسجيل. راجع إذن الميكروفون أو ارفق ملفًا صوتيًا.";
      }
    } finally {
      model.startingRecorder = false;
      if (active === model && !model.recorder) composerDisabled(model, false);
    }
  }

  async function send(ui) {
    const model = active;
    if (model?.ui !== ui || !visible(model) || !model.parent || model.sending || model.recorder || model.startingRecorder) return;
    const body = ui.body.value.trim();
    const file = model.attachment;
    if (!body && !file) return;
    if (model.draft?.body !== body || model.draft?.file !== file) {
      model.draft = { body, file, id: crypto.randomUUID() };
    }
    const { id } = model.draft;
    model.sending = true;
    composerDisabled(model, true);
    ui.status.dataset.historyError = "";
    ui.status.textContent = file ? "جارٍ رفع المرفق…" : "جارٍ الإرسال…";
    try {
      const db = await getSupabase();
      if (active !== model || currentAuthenticatedUserId !== model.user) return;
      const mime = file?.type.split(";", 1)[0].toLowerCase();
      const { data, error } = await db.rpc("academy_chat_prepare", {
        p_parent: model.parent, p_id: id, p_body: body, p_kind: file ? mediaTypes[mime] : "text",
        p_mime: mime || null, p_filename: file?.name.slice(0, 180) || null, p_size: file?.size || null
      });
      if (error) throw error;
      if (active !== model || currentAuthenticatedUserId !== model.user) return;
      if (file && !data.sent) {
        const uploaded = await db.storage.from(bucket).upload(data.path, file, { contentType: mime, upsert: false });
        // Finalize even after an upload error so a successful retry of the same draft can't create a second message.
        if (active !== model || currentAuthenticatedUserId !== model.user) return;
        const saved = await db.rpc("academy_chat_finish", { p_id: id });
        if (saved.error) throw uploaded.error || saved.error;
      }
      if (active !== model) return;
      ui.body.value = "";
      model.attachment = model.draft = null;
      showAttachment(model);
      ui.status.textContent = "تم الإرسال";
      void refresh(model);
    } catch {
      if (active === model) ui.status.textContent = "تعذر الإرسال. الرسالة لسه موجودة، اضغط إرسال للمحاولة تاني.";
    } finally {
      model.sending = false;
      if (active === model) composerDisabled(model, false);
    }
  }

  function showParentChat(show) {
    document.getElementById("parentDashboardContent").hidden = show;
    parentPage.hidden = !show;
    if (show) {
      window.keepAcademyBackInside?.();
      open(parentUI);
    } else if (active?.ui === parentUI) {
      reset();
    }
  }

  document.getElementById("parentOpenMessages").addEventListener("click", () => showParentChat(true));
  document.getElementById("parentCloseMessages").addEventListener("click", () => showParentChat(false));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && active?.recorder?.state === "recording") active.recorder.stop();
    else if (active) void refresh(active);
  });
  setInterval(() => { if (active) void refresh(active); }, 5000);
  window.academyChat = { openInbox: () => open(staffUI), reset: () => { showParentChat(false); reset(); } };
})();
