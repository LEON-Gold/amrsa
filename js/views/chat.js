// Chat (phase 1b): the conversation list and one conversation. Desktop: both side by side; phone: one at a time.
// Live: events "chat" from live.js are applied in place (no full re-render, so what you are typing stays).
// Read receipts are sent only while the conversation is on screen and the window has focus (debounced 1 s).
import { api, fileHref } from "../api.js";
import { esc, $, $$, icon, avatar, toast, dialog, confirmBox } from "../ui.js";
import { fmtTime, fmtLong, ago, fa } from "../jalali.js";
import { state, setTitle, ROLE_NAMES } from "../app.js";
import { onChange } from "../live.js";

const EDIT_WINDOW = 24 * 3600e3;
let view = null;   // the open chat screen: { page, cid, conv, messages, reads, more, off }
// is this chat screen still the one on screen? (#page is reused by every route, so look for the chat's own parts)
const alive = v => !!v && view === v && !!$("#room", v.page);

export async function chatView(page, cid = null) {
  view?.off?.();
  view = { page, cid, conv: null, messages: [], reads: [], more: false };
  setTitle("گفتگو", `<button class="btn primary small" id="newchat">${icon("plus")}<span>گفتگوی تازه</span></button>`);
  page.innerHTML = `<div class="chat${cid ? " open" : ""}">
    <aside class="chat-list card" aria-label="گفتگوها"><ul id="convs" class="convs"><li class="dim pad">…</li></ul></aside>
    <section class="chat-room card" id="room" aria-live="polite">${cid ? '<div class="dim pad">…</div>' : `<div class="empty">${icon("chat")}<p>یک گفتگو را از فهرست باز کن</p></div>`}</section></div>`;
  $("#newchat").onclick = newChat;
  const v = view;
  v.off = onChange(ev => { if (!alive(v)) { v.off(); if (view === v) view = null; return; } live(ev); });
  await loadList();
  if (cid) await openRoom(cid);
}

// ---------- the list ----------
async function loadList() {
  const v = view, r = await api("/api/chat/conversations");
  if (view !== v) return;
  const ul = $("#convs", v.page); if (!ul) return;
  ul.innerHTML = r.conversations.map(c => {
    const last = c.last, who = last && last.user_id && c.kind !== "direct" ? (last.user_id === state.me.id ? "شما: " : esc(last.user_name) + ": ") : "";
    const text = !last ? '<span class="dim">هنوز پیامی نیست</span>' : last.deleted ? "این پیام حذف شد" : last.kind === "file" ? `${icon("clip")} ${esc(last.body)}` : esc(last.body);
    return `<li><a href="#/chat/${c.id}" class="conv${c.id === v.cid ? " on" : ""}">${c.kind === "direct" ? avatar(c.title) : `<span class="avatar grp">${icon(c.kind === "announce" ? "bell" : "users")}</span>`}
      <span class="conv-b"><b>${esc(c.title)}</b><span class="conv-last">${who}${text}</span></span>
      <span class="conv-r">${c.last_message_at ? `<span class="dim">${ago(c.last_message_at)}</span>` : ""}${c.unread ? `<span class="badge">${fa(c.unread)}</span>` : ""}</span></a></li>`;
  }).join("") || '<li class="dim pad">گفتگویی نیست؛ «گفتگوی تازه» را بزن</li>';
}

// ---------- one conversation ----------
async function openRoom(cid) {
  const v = view, r = await api(`/api/chat/conversations/${cid}/messages`);
  if (view !== v) return;
  Object.assign(v, { conv: r.conversation, messages: r.messages, reads: r.reads, more: r.more });
  const c = v.conv, room = $("#room", v.page); if (!room) return;
  const draft = $("#composer textarea", room)?.value || "";   // a re-open (rename, members) keeps what was being typed
  const sub = c.kind === "direct" ? (c.with?.last_seen && Date.now() - c.with.last_seen < 120e3 ? "آنلاین" : c.with?.last_seen ? "آخرین بازدید " + ago(c.with.last_seen) : "")
    : c.kind === "announce" ? "فقط مدیرعامل می‌نویسد" : `${fa(c.members)} عضو`;
  room.innerHTML = `<header class="room-h"><a href="#/chat" class="btn ghost small back" aria-label="بازگشت به فهرست">→</a>
      <div class="room-t"><b>${esc(c.title)}</b><span class="dim">${sub}</span></div>
      ${c.kind === "group" || c.kind === "team" ? `<button class="btn ghost small" id="info">${icon("users")}<span class="hide-phone">اعضا</span></button>` : ""}</header>
    <div class="msgs" id="msgs">${v.more ? '<button class="btn ghost small older" id="older">پیام‌های قبلی</button>' : ""}<div id="mlist"></div></div>
    ${c.can.post ? `<form class="composer" id="composer" autocomplete="off">
        <label class="btn ghost small attach" aria-label="فایل">${icon("clip")}<input type="file" id="cfile" hidden></label>
        <textarea class="in" name="body" rows="1" maxlength="5000" placeholder="پیام…" aria-label="پیام"></textarea>
        <button class="btn primary" type="submit" aria-label="ارسال">ارسال</button></form>`
      : '<p class="dim composer ro">در این گفتگو فقط مدیرعامل پیام می‌گذارد.</p>'}`;
  renderMessages(true);
  $("#older", room)?.addEventListener("click", older);
  $("#info", room)?.addEventListener("click", members);
  const f = $("#composer", room);
  if (f) {
    const ta = f.body;
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 160) + "px"; };
    if (draft) { ta.value = draft; grow(); }
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } });
    f.addEventListener("submit", async e => {
      e.preventDefault(); const body = ta.value.trim(); if (!body) return;
      ta.value = ""; grow();
      try { const m = (await api(`/api/chat/conversations/${c.id}/messages`, { method: "POST", body: { body } })).message; add(m); }
      catch (x) { ta.value = body; grow(); toast(x.message); }
    });
    $("#cfile", f).addEventListener("change", async e => {
      const file = e.target.files[0]; e.target.value = ""; if (!file) return;
      toast("در حال فرستادن…");
      try { add((await api(`/api/chat/conversations/${c.id}/files`, { method: "POST", raw: file, headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) } })).message); }
      catch (x) { toast(x.message); }
    });
    if (matchMedia("(min-width: 861px)").matches) ta.focus();
  }
  $("#mlist", room).addEventListener("click", onMessageClick);
  markRead();
}

const dayKey = t => fmtLong(t);
function renderMessages(toBottom) {
  const v = view, list = $("#mlist", v.page); if (!list) return;
  const box = $("#msgs", v.page), near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  let day = "";
  list.innerHTML = v.messages.map(m => { const d = dayKey(m.created_at), sep = d !== day ? `<div class="day"><span>${d}</span></div>` : ""; day = d; return sep + bubble(m); }).join("")
    || '<p class="dim pad center">اولین پیام را بنویس</p>';
  if (toBottom || near) box.scrollTop = box.scrollHeight;
}

function bubble(m) {
  if (m.kind === "system") return `<div class="sys">${esc(m.body)}</div>`;
  const v = view, mine = m.user_id === state.me.id, c = v.conv;
  const body = m.deleted ? '<i class="dim">این پیام حذف شد</i>'
    : m.kind === "file" && m.file ? `<a class="mfile" href="${esc(fileHref(m.file))}" target="_blank" rel="noopener">${icon("clip")}<span>${esc(m.file.name)}</span><small>${size(m.file.size)}</small></a>`
    : esc(m.body).replace(/\n/g, "<br>");
  let ticks = "";
  if (mine && !m.deleted) {
    const others = v.reads.filter(r => r.user_id !== state.me.id), seen = others.filter(r => r.last_read_id >= m.id).length;
    ticks = c.kind === "direct" ? `<span class="tick${seen ? " seen" : ""}" title="${seen ? "دیده شد" : "ارسال شد"}">${seen ? "✓✓" : "✓"}</span>`
      : `<button class="seen-n" data-seen="${m.id}">${seen ? `دیده شده: ${fa(seen)}` : "ارسال شد"}</button>`;
  }
  const canMenu = !m.deleted && (mine || c.can.admin);
  return `<div class="msg${mine ? " mine" : ""}" data-id="${m.id}">
    ${!mine && c.kind !== "direct" ? `<span class="who">${esc(m.user_name)}</span>` : ""}
    <div class="mb">${body}</div>
    <div class="mm">${m.edited_at && !m.deleted ? '<span class="dim">ویرایش‌شده</span>' : ""}<span class="dim">${fmtTime(m.created_at)}</span>${ticks}
      ${canMenu ? `<button class="mmenu" data-menu="${m.id}" aria-label="کارهای پیام">⋯</button>` : ""}</div></div>`;
}
const size = n => n < 1024 * 1024 ? fa(Math.max(1, Math.round(n / 1024))) + " کیلوبایت" : fa((n / 1048576).toFixed(1)) + " مگابایت";

function add(m) {
  const v = view; if (!v.conv || m.conversation_id !== v.conv.id) return;
  if (v.messages.some(x => x.id === m.id)) return;
  v.messages.push(m); v.messages.sort((a, b) => a.id - b.id);
  // whoever writes has read everything before it (the server moves their pointer too)
  const w = v.reads.find(x => x.user_id === m.user_id); if (w && w.last_read_id < m.id) w.last_read_id = m.id;
  renderMessages(m.user_id === state.me.id); markRead();
}
function replace(m) { const v = view, i = v.messages.findIndex(x => x.id === m.id); if (i >= 0) { v.messages[i] = m; renderMessages(false); } }

async function older() {
  const v = view, first = v.messages[0]; if (!first || v.loadingOlder) return;
  const box = $("#msgs", v.page), h = box.scrollHeight;
  v.loadingOlder = true;
  let r; try { r = await api(`/api/chat/conversations/${v.conv.id}/messages?before=${first.id}`); } catch (e) { toast(e.message); return; } finally { v.loadingOlder = false; }
  if (!alive(v)) return;
  const have = new Set(v.messages.map(m => m.id));
  v.messages = [...r.messages.filter(m => !have.has(m.id)), ...v.messages]; v.more = r.more;
  if (!v.more) $("#older", v.page)?.remove();
  renderMessages(false); box.scrollTop = box.scrollHeight - h;
}

// read receipts: only when this conversation is really in front of the person
let readTimer;
function markRead() {
  clearTimeout(readTimer);
  readTimer = setTimeout(async () => {
    const v = view; if (!alive(v) || !v.conv || document.hidden || !document.hasFocus()) return;
    const last = v.messages.at(-1); if (!last) return;
    const me = v.reads.find(r => r.user_id === state.me.id); if (me && me.last_read_id >= last.id) return;
    try { const r = await api(`/api/chat/conversations/${v.conv.id}/read`, { method: "POST", body: { up_to: last.id } }); if (me) me.last_read_id = r.last_read_id; loadList(); refreshBadge(); } catch {}
  }, 1000);
}
addEventListener("focus", () => alive(view) && markRead());

// ---------- live ----------
let listTimer;
function live({ type, data }) {
  const v = view;
  if (type === "sync" && v.conv) catchUp();
  if (type !== "chat" && type !== "sync") return;
  clearTimeout(listTimer); listTimer = setTimeout(loadList, 250);
  if (type !== "chat" || !v.conv || data.conversation_id !== v.conv.id) return;
  if (data.type === "message") add(data.message);
  else if (data.type === "edit" || data.type === "delete") replace(data.message);
  else if (data.type === "read") { const r = v.reads.find(x => x.user_id === data.user_id); if (r) { r.last_read_id = data.up_to; renderMessages(false); } }
  else if (data.type === "conversation") openRoom(v.conv.id);
  else if (data.type === "removed") { toast("از این گفتگو بیرون رفتی"); location.hash = "#/chat"; }
}
// back after a drop: fetch what was missed; with no messages yet, or more than one page missed, simply re-open the newest page
async function catchUp() {
  const v = view, last = v.messages.at(-1);
  if (!last) return openRoom(v.conv.id);
  try { const r = await api(`/api/chat/conversations/${v.conv.id}/messages?after=${last.id}`); if (!alive(v)) return;
    if (r.more) return openRoom(v.conv.id);
    r.messages.forEach(add); v.reads = r.reads; renderMessages(false); }
  catch (e) { if (e.status === 404) location.hash = "#/chat"; }
}
export const refreshBadge = () => window.dispatchEvent(new Event("amrsa:chat-unread"));

// ---------- message menu, seen-by ----------
function onMessageClick(e) {
  const s = e.target.closest("[data-seen]"); if (s) return seenBy(+s.dataset.seen);
  const b = e.target.closest("[data-menu]"); if (!b) return;
  const v = view, m = v.messages.find(x => x.id === +b.dataset.menu); if (!m) return;
  const mine = m.user_id === state.me.id, canEdit = mine && m.kind === "text" && Date.now() - m.created_at < EDIT_WINDOW;
  const { el, close } = dialog({ title: "پیام", ok: "بستن", body: `<div class="menu-col">${canEdit ? '<button type="button" class="btn" data-a="edit">ویرایش</button>' : ""}
      <button type="button" class="btn danger" data-a="del">حذف پیام</button></div>`, onOk: () => {} });
  el.querySelector(".menu-col").addEventListener("click", async ev => {
    const a = ev.target.closest("[data-a]")?.dataset.a; if (!a) return;
    close();
    if (a === "edit") dialog({ title: "ویرایش پیام", ok: "ذخیره", body: `<textarea class="in" name="body" rows="4" maxlength="5000">${esc(m.body)}</textarea>`,
      onOk: async f => { replace((await api(`/api/chat/messages/${m.id}`, { method: "PATCH", body: { body: f.body.value } })).message); } });
    if (a === "del" && await confirmBox("حذف پیام", "این پیام برای همه «حذف شد» نشان داده می‌شود.", "حذف")) {
      try { replace((await api(`/api/chat/messages/${m.id}`, { method: "DELETE" })).message); } catch (x) { toast(x.message); }
    }
  });
}
async function seenBy(id) {
  const r = await api(`/api/chat/messages/${id}/seen`);
  dialog({ title: `دیده شده: ${fa(r.seen.length)} از ${fa(r.total)}`, ok: "بستن",
    body: `<ul class="people-list">${r.seen.map(p => `<li>${avatar(p.name, "s")}<span>${esc(p.name)}</span><span class="dim">${p.last_read_at ? ago(p.last_read_at) : ""}</span></li>`).join("") || '<li class="dim">هنوز کسی ندیده</li>'}</ul>`, onOk: () => {} });
}

// ---------- new chat, members ----------
const others = () => state.people.filter(p => p.id !== state.me.id);
function newChat() {
  const canGroup = state.me.role === "ceo" || state.me.role === "manager";
  dialog({ title: "گفتگوی تازه", ok: canGroup ? "ساختن گروه" : "بستن",
    body: `<label class="f">گفتگوی دونفره با</label><div class="people-pick">${others().map(p => `<button type="button" class="chip" data-direct="${p.id}">${esc(p.name)}</button>`).join("")}</div>
      ${canGroup ? `<hr><label class="f">یا گروه تازه: نام گروه</label><input class="in" name="title" maxlength="80" placeholder="مثلاً: نمایشگاه بهار">
        <label class="f">اعضا</label><div class="checks">${others().map(p => `<label class="check"><input type="checkbox" name="m" value="${p.id}"> ${esc(p.name)} <span class="dim">${ROLE_NAMES[p.role]}</span></label>`).join("")}</div>` : ""}`,
    onOpen: d => $$("[data-direct]", d).forEach(b => b.addEventListener("click", async () => {
      const c = (await api("/api/chat/direct", { method: "POST", body: { user_id: +b.dataset.direct } })).conversation;
      d.querySelector("[data-x]").click(); location.hash = "#/chat/" + c.id;
    })),
    onOk: async f => {
      if (!canGroup) return;
      const members = $$('input[name="m"]:checked', f).map(x => +x.value);
      if (!f.title.value.trim()) return "نام گروه را بنویس";
      const c = (await api("/api/chat/groups", { method: "POST", body: { title: f.title.value, members } })).conversation;
      location.hash = "#/chat/" + c.id;
    } });
}
async function members() {
  const v = view, c = v.conv, inIds = new Set(v.reads.map(r => r.user_id));
  const rows = v.reads.map(r => `<li>${avatar(r.name, "s")}<span>${esc(r.name)}</span>${c.can.admin && r.user_id !== state.me.id && c.kind === "group" ? `<button type="button" class="btn ghost small" data-rm="${r.user_id}">برداشتن</button>` : ""}</li>`).join("");
  const addable = others().filter(p => !inIds.has(p.id));
  dialog({ title: c.title, ok: c.can.leave ? "بیرون رفتن از گروه" : "بستن", danger: c.can.leave,
    body: `${c.can.admin && c.kind === "group" ? `<label class="f">نام گروه</label><div class="row"><input class="in grow" name="title" maxlength="80" value="${esc(c.title)}"><button type="button" class="btn" data-rename>ذخیره</button></div>` : ""}
      <label class="f">اعضا (${fa(v.reads.length)})</label><ul class="people-list">${rows}</ul>
      ${c.can.admin && addable.length ? `<label class="f">افزودن</label><div class="row"><select class="in grow" name="add">${addable.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select><button type="button" class="btn" data-add>افزودن</button></div>` : ""}`,
    onOpen: d => {
      const done = () => { d.querySelector("[data-x]").click(); openRoom(c.id); };
      d.querySelector("[data-rename]")?.addEventListener("click", async () => { await api(`/api/chat/conversations/${c.id}`, { method: "PATCH", body: { title: d.querySelector('[name="title"]').value } }).catch(x => toast(x.message)); done(); });
      d.querySelector("[data-add]")?.addEventListener("click", async () => { await api(`/api/chat/conversations/${c.id}/members`, { method: "POST", body: { add: [+d.querySelector('[name="add"]').value] } }).catch(x => toast(x.message)); done(); });
      $$("[data-rm]", d).forEach(b => b.addEventListener("click", async () => { await api(`/api/chat/conversations/${c.id}/members`, { method: "POST", body: { remove: [+b.dataset.rm] } }).catch(x => toast(x.message)); done(); }));
    },
    onOk: async () => {
      if (!c.can.leave) return;
      if (!(await confirmBox("بیرون رفتن", `از «${c.title}» بیرون می‌روی و دیگر پیام‌هایش را نمی‌بینی.`, "بیرون رفتن"))) return "";
      await api(`/api/chat/conversations/${c.id}/leave`, { method: "POST" }); location.hash = "#/chat";
    } });
}
