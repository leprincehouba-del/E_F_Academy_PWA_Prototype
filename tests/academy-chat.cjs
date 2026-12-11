const fs = require("node:fs");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");

const tick = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  const dom = new JSDOM(fs.readFileSync("index.html","utf8"), {
    url:"https://chat-ui.test", runScripts:"outside-only", pretendToBeVisual:true
  });
  const {window} = dom;
  const {document} = window;
  const calls = [];
  const history = [];
  const prepared = new Map();
  const browser = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "academy_chat_history") return { data: [...history].reverse() };
      if (name === "academy_chat_inbox_identity") return { data: [{
        parent_id:"parent-one", parent_name:"ولي أمر تجريبي", phone_ending:"1234", students:[{name:"طالب تجريبي",group:"رابعة"}], last_sent_at:new Date().toISOString(), last_body:"رسالة"
      }] };
      if (name === "academy_chat_prepare") {
        prepared.set(args.p_id,args);
        if (args.p_kind === "text") history.push({ id:args.p_id, body:args.p_body, kind:"text", mine:true, sent_at:new Date().toISOString() });
        return { data:{ path:args.p_parent + "/" + args.p_id, sent:args.p_kind === "text" } };
      }
      if (name === "academy_chat_finish") {
        const draft = prepared.get(args.p_id);
        history.push({
          id:args.p_id, body:draft.p_body, kind:draft.p_kind, mime:draft.p_mime,
          file_name:draft.p_filename, object_path:draft.p_parent + "/" + args.p_id, mine:true, sent_at:new Date().toISOString()
        });
        return {};
      }
      assert.fail(name);
    },
    storage:{ from:() => ({
      upload:async(path,file,options)=>{ calls.push({ name:"upload",path,file,options }); return {}; }
    }) }
  };
  window.getSupabase = async () => browser;
  window.currentAuthenticatedUserId = "parent-one";
  window.currentAppRole = "parent";
  window.pageIsAvailable = () => window.currentAppRole === "manager";
  const track = { stopped:false, stop(){ this.stopped = true; } };
  Object.defineProperty(window.navigator,"mediaDevices",{value:{getUserMedia:async()=>({getTracks:()=>[track]})}});
  window.MediaRecorder = class extends window.EventTarget {
    static isTypeSupported(type) { return type === "audio/webm"; }
    constructor() { super(); this.mimeType = "audio/webm"; }
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      const data = new window.Event("dataavailable");
      data.data = new window.Blob(["audio"],{type:this.mimeType});
      this.dispatchEvent(data);
      this.dispatchEvent(new window.Event("stop"));
    }
  };
  window.eval(fs.readFileSync("academy-chat.js","utf8"));
  const field = (root, key) => root.querySelector('[data-chat="' + key + '"]');
  const send = async root => {
    field(root,"form").dispatchEvent(new window.Event("submit",{cancelable:true}));
    await tick(); await tick();
  };
  const parent = document.getElementById("parentMessages");
  document.getElementById("parentPortal").classList.remove("hidden");
  document.getElementById("parentOpenMessages").click();
  assert.equal(parent.hidden,false);
  field(parent,"body").value = "<script>اختبار</script>";
  await send(parent);
  assert.equal(field(parent,"list").querySelector("script"),null);
  assert.match(field(parent,"list").textContent,/اختبار/);

  for (const [name,type] of [["photo.png","image/png"],["document.pdf","application/pdf"]]) {
    const input = field(parent,"file");
    Object.defineProperty(input,"files",{value:[new window.File(["sample"],name,{type})],configurable:true});
    input.dispatchEvent(new window.Event("change"));
    assert.match(field(parent,"attachmentName").textContent,new RegExp(name));
    await send(parent);
    assert.equal(calls.filter(call=>call.name==="upload").at(-1).options.contentType,type);
  }

  field(parent,"voice").click();
  await tick();
  field(parent,"voice").click();
  await tick();
  assert.equal(track.stopped,true);
  assert.match(field(parent,"attachmentName").textContent,/رسالة صوتية/);
  await send(parent);
  assert.equal(calls.filter(call=>call.name==="upload").at(-1).options.contentType,"audio/webm");
  assert.equal(history.length,4);

  window.academyChat.reset();
  assert.equal(field(parent,"list").children.length,0);
  window.currentAppRole = "manager";
  window.currentAuthenticatedUserId = "staff-user";
  const staff = document.getElementById("academyInbox");
  staff.classList.add("active-page");
  window.academyChat.openInbox();
  await tick();
  assert.match(field(staff,"parents").textContent,/ولي أمر تجريبي.*طالب تجريبي.*رابعة.*1234/);
  field(staff,"parents").querySelector("button").click();
  assert.match(field(staff,"identity").textContent,/طالب تجريبي.*1234/);
  await tick();
  field(staff,"body").value = "رد الموظف";
  await send(staff);
  assert.equal(calls.filter(call => call.name==="academy_chat_prepare").at(-1).args.p_parent,"parent-one");
  assert.match(field(staff,"list").textContent,/رد الموظف/);
  window.close();
  console.log("PASS: parent messages, image/PDF uploads, microphone recording, and staff reply flow.");
})().catch(error => { console.error(error); process.exit(1); });
