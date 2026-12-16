// Chat (phase 1b, completed in 3c): the conversation list and one conversation. Desktop: both side by side; phone: one at a time.
// Live: events "chat" from live.js are applied in place (no full re-render, so what you are typing stays).
// Read receipts are sent only while the conversation is on screen and the window has focus (debounced 1 s).
// 3c (API-3c.md, ADR-026): message menu (⋯, right-click, long-press on a phone): reply, forward, pin, copy, edit, delete,
// «ساخت کار», «ساخت نظرسنجی», a hidden «صورتجلسه» slot for 3d; reply bar + quotes that jump; the pinned bar; forwarded label;
// `#/chat/:id?m=` jumps with around=; @ mentions + emoji in the composer; search (chatsearch.js); polls (poll.js); task cards;
// help-room cards; read-only composers for «اطلاعیه‌ها», channels and the help room. Rights come from the server's `can`.
import { api, fileHref } from "../api.js";
import { esc, $, $$, icon, avatar, toast, dialog, confirmBox } from "../ui.js";
import { fmtTime, fmtLong, fmtDue, ago, fa } from "../jalali.js";
import { normalize } from "../fa.js";
import { state, setTitle } from "../app.js";
import { onChange } from "../live.js";
import { statusPill, newTaskDialog } from "./tasks.js";
import { pollCard, wirePolls, refreshPollCard, pollDialog, applyWidths } from "./poll.js";
import { searchDialog } from "./chatsearch.js";
import { newChatDialog, convInfoDialog, channelsDialog } from "./chatadmin.js";
import { pickConversations } from "./share.js";
import { emojiPicker, insertAtCursor, closeEmoji } from "../emoji.js";

const EDIT_WINDOW = 24 * 3600e3, PAGE_AFTER = 24;
const SVG = {   // small icons only this screen uses (ui.js keeps the shared set)
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 16v5"/>',
  reply: '<path d="M10 7 4 12l6 5"/><path d="M4 12h10a6 6 0 0 1 6 6"/>',
  fwd: '<path d="m14 7 6 5-6 5"/><path d="M20 12H10a6 6 0 0 0-6 6"/>',
  smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>',
  poll: '<path d="M6 20V11M12 20V5M18 20v-6"/>',
  mega: '<path d="M4 10v4h3l6 4V6L7 10z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.6M12 16.5h.01"/>',
  hash: '<path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
};
const ico = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${SVG[n]}</svg>`;
// 3c error words (api.js has the older ones)
const WORDS = {
  not_forwardable: "این پیام هدایت‌شدنی نیست", too_many_pins: "حداکثر ۱۰ پیام سنجاق می‌شود؛ یکی را بردار", bad_mention: "فقط اعضای همین گفتگو را می‌شود نام برد",
  no_message: "این پیام پیدا نشد", help_room: "راهنما فقط‌خواندنی است", bad_message: "از این پیام کار ساخته نمی‌شود",
};
const err = x => WORDS[x?.code] || x?.message || "کار انجام نشد";

let view = null;   // the open chat screen: { page, cid, conv, messages, reads, pins, more, newer, reply, mentions, off }
// is this chat screen still the one on screen? (#page is reused by every route, so look for the chat's own parts)
const alive = v => !!v && view === v && !!$("#room", v.page);

export async function chatView(page, cid = null, q = null) {
  view?.off?.(); closeEmoji();
  const m = +(q?.get?.("m") || new URLSearchParams(location.hash.split("?")[1] || "").get("m") || 0) || null;
  view = { page, cid, conv: null, messages: [], reads: [], pins: [], pinAt: 0, more: false, newer: false, reply: null, mentions: new Map() };
  setTitle("گفتگو", `<button class="btn primary small" id="newchat">${icon("plus")}<span>گفتگوی تازه</span></button>`);
  page.innerHTML = `<div class="chat${cid ? " open" : ""}">
    <aside class="chat-list card" aria-label="گفتگوها">
      <div class="ch-lh"><button type="button" class="ch-lsearch" id="chsearch">${ico("search")}<span>جستجو در گفتگوها</span></button>
        <button type="button" class="btn ghost small" id="chchan" aria-label="کانال‌ها" title="کانال‌ها">${ico("hash")}</button>
        <button type="button" class="btn ghost small" id="chhelp" aria-label="راهنما" title="راهنما">${ico("help")}</button></div>
      <ul id="convs" class="convs"><li class="dim pad">…</li></ul></aside>
    <section class="chat-room card" id="room" aria-live="polite">${cid ? '<div class="dim pad">…</div>' : `<div class="empty">${icon("chat")}<p>یک گفتگو را از فهرست باز کن</p></div>`}</section></div>`;
  $("#newchat").onclick = () => newChatDialog();
  $("#chchan").onclick = () => channelsDialog();
  $("#chhelp").onclick = openHelp;
  $("#chsearch").onclick = () => searchDialog({ conv: null, onPick: pick });
  const v = view;
  v.off = onChange(ev => { if (!alive(v)) { v.off(); if (view === v) view = null; return; } live(ev); });
  await loadList();
  if (cid) await openRoom(cid, m);
}

async function openHelp() {
  try { const c = (await api("/api/chat/help", { method: "POST" })).conversation; location.hash = "#/chat/" + c.id; } catch (x) { toast(err(x)); }
}
// a search hit / a pin / a quote: in this room jump in place, otherwise open that room at the message
function pick(cid, mid) {
  if (view?.conv?.id === cid) jump(mid);
  else location.hash = `#/chat/${cid}?m=${mid}`;
}

// ---------- the list ----------
const roomIcon = c => c.kind === "direct" ? avatar(c.title)
  : `<span class="avatar grp ch-k-${esc(c.kind)}">${c.kind === "announce" ? icon("bell") : c.kind === "channel" ? ico("mega") : c.kind === "help" ? ico("help") : icon("users")}</span>`;
function lastText(last) {
  if (!last) return '<span class="dim">هنوز پیامی نیست</span>';
  if (last.deleted) return "این پیام حذف شد";
  if (last.poll) return `${ico("poll")} ${esc(last.poll.question)}`;
  if (last.task) return `${icon("tasks")} ${last.task.gone ? "کار" : esc(last.task.hidden_title ? "کار خصوصی" : last.task.title)}`;
  if (last.kind === "file") return `${icon("clip")} ${esc(last.body)}`;
  return esc(last.body);
}
async function loadList() {
  const v = view, r = await api("/api/chat/conversations");
  if (view !== v) return;
  const ul = $("#convs", v.page); if (!ul) return;
  ul.innerHTML = r.conversations.map(c => {
    const last = c.last, who = last && last.user_id && c.kind !== "direct" && c.kind !== "help" ? (last.user_id === state.me.id ? "شما: " : esc(last.user_name) + ": ") : "";
    return `<li><a href="#/chat/${c.id}" class="conv${c.id === v.cid ? " on" : ""}">${roomIcon(c)}
      <span class="conv-b"><b>${esc(c.title)}</b><span class="conv-last">${who}${lastText(last)}</span></span>
      <span class="conv-r">${c.last_message_at ? `<span class="dim">${ago(c.last_message_at)}</span>` : ""}${c.unread ? `<span class="badge">${fa(c.unread)}</span>` : ""}</span></a></li>`;
  }).join("") || '<li class="dim pad">گفتگویی نیست؛ «گفتگوی تازه» را بزن</li>';
}

// ---------- one conversation ----------
const RO = { announce: "در این گفتگو فقط مدیرعامل پیام می‌گذارد.", channel: "در این کانال فقط مدیران کانال می‌نویسند؛ می‌توانی بخوانی و رأی بدهی.",
  help: "این راهنمای اَمرسا است؛ اینجا پیامی فرستاده نمی‌شود." };
function subLine(c) {
  if (c.kind === "direct") return c.with?.last_seen && Date.now() - c.with.last_seen < 120e3 ? "آنلاین" : c.with?.last_seen ? "آخرین بازدید " + ago(c.with.last_seen) : "";
  if (c.kind === "announce") return "فقط مدیرعامل می‌نویسد";
  if (c.kind === "help") return "پیام‌های راهنما، فقط برای خواندن";
  return `${c.kind === "channel" ? "کانال · " : ""}${fa(c.members)} عضو`;
}

// around = a message id to open at (search, pin, reply, mention); null = the newest page
async function openRoom(cid, around = null) {
  const v = view;
  let r; try { r = await api(`/api/chat/conversations/${cid}/messages${around ? "?around=" + around : ""}`); }
  catch (x) { if (around && x.status === 404 && x.code === "no_message") { toast(err(x)); return openRoom(cid); } throw x; }
  if (view !== v) return;
  const after = around ? r.messages.filter(m => m.id > around).length : 0;
  Object.assign(v, { conv: r.conversation, messages: r.messages, reads: r.reads, more: r.more, pins: r.pins || [], newer: after >= PAGE_AFTER, missed: 0 });
  v.pinAt = Math.min(v.pinAt, Math.max(0, v.pins.length - 1));
  const c = v.conv, room = $("#room", v.page); if (!room) return;
  const draft = $("#composer textarea", room)?.value || "";   // a re-open (rename, members) keeps what was being typed
  const info = c.kind !== "direct" && c.kind !== "help";
  room.innerHTML = `<header class="room-h"><a href="#/chat" class="btn ghost small back" aria-label="بازگشت به فهرست">→</a>
      <div class="room-t"><b>${esc(c.title)}</b><span class="dim">${esc(subLine(c))}</span></div>
      <button class="btn ghost small" id="rsearch" aria-label="جستجو در این گفتگو">${ico("search")}</button>
      ${info ? `<button class="btn ghost small" id="info" aria-label="درباره‌ی گفتگو">${icon("users")}<span class="hide-phone">${c.kind === "channel" ? "کانال" : "اعضا"}</span></button>` : ""}</header>
    <div id="pinbar"></div>
    <div class="msgs${c.kind === "help" ? " ch-helproom" : ""}" id="msgs">${v.more ? '<button class="btn ghost small older" id="older">پیام‌های قبلی</button>' : ""}<div id="mlist"></div>
      <button class="btn ghost small older ch-newer" id="newer" hidden>پیام‌های بعدی</button></div>
    ${c.can.post ? `<div class="ch-compose">
      <div class="ch-replybar" id="replybar" hidden></div>
      <ul class="ch-mention" id="mention" role="listbox" aria-label="نام بردن" hidden></ul>
      <form class="composer" id="composer" autocomplete="off">
        <label class="btn ghost small attach" aria-label="فایل">${icon("clip")}<input type="file" id="cfile" hidden></label>
        ${c.can.poll ? `<button type="button" class="btn ghost small attach" id="cpoll" aria-label="نظرسنجی تازه">${ico("poll")}</button>` : ""}
        <textarea class="in" name="body" rows="1" maxlength="5000" placeholder="پیام…" title="برای نام بردن یک همکار @ بزن" aria-label="پیام؛ برای نام بردن @ بزن" aria-autocomplete="list" aria-controls="mention"></textarea>
        <button type="button" class="btn ghost small attach" id="cemoji" aria-label="شکلک">${ico("smile")}</button>
        <button class="btn primary" type="submit" aria-label="ارسال">ارسال</button></form></div>`
      : `<p class="dim composer ro">${RO[c.kind] || "در این گفتگو نمی‌توانی پیام بگذاری."}</p>`}`;
  renderPins(); renderMessages(!around && c.kind !== "help"); syncNewer();   // the help room opens at its first card
  $("#older", room)?.addEventListener("click", older);
  $("#newer", room).addEventListener("click", newer);
  $("#rsearch", room).addEventListener("click", () => searchDialog({ conv: c, people: v.reads.map(x => ({ id: x.user_id, name: x.name })), onPick: pick }));
  $("#info", room)?.addEventListener("click", () => convInfoDialog(c, { onChange: () => alive(v) && openRoom(c.id) }));
  $("#pinbar", room).addEventListener("click", onPinBar);
  if (c.can.post) wireComposer(v, draft);
  const list = $("#mlist", room);
  list.addEventListener("click", onMessageClick);
  list.addEventListener("contextmenu", e => { const el = e.target.closest(".msg[data-id]"); if (!el || e.target.closest("a, input, label")) return; e.preventDefault(); menuFor(+el.dataset.id, el, e); });
  wireLongPress(list);
  wirePolls(list, { find: id => v.messages.find(x => x.id === id), conv: () => v.conv });
  if (around) flash(around, true);
  markRead();
}

// ---------- composer: send, file, reply bar, @ mention, emoji, poll ----------
function wireComposer(v, draft) {
  const room = $("#room", v.page), f = $("#composer", room), ta = f.body, c = v.conv;
  const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 160) + "px"; };
  if (draft) { ta.value = draft; grow(); }
  renderReply();
  ta.addEventListener("input", () => { grow(); mentionLookup(); });
  ta.addEventListener("click", mentionLookup);
  ta.addEventListener("keydown", e => {
    if (mentionKey(e)) return;
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); }
    if (e.key === "Escape" && v.reply) { setReply(null); }
  });
  ta.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== ta) hideMention(); }, 150));
  f.addEventListener("submit", async e => {
    e.preventDefault(); const body = ta.value.trim(); if (!body) return;
    const mentions = [...v.mentions].filter(([name]) => body.includes("@" + name)).map(([, id]) => id).slice(0, 20);
    const reply = v.reply, sent = { body };
    if (mentions.length) sent.mentions = mentions;
    if (reply) sent.reply_to = reply.id;
    ta.value = ""; grow(); hideMention(); closeEmoji();
    try {
      const m = (await api(`/api/chat/conversations/${c.id}/messages`, { method: "POST", body: sent })).message;
      v.mentions.clear(); setReply(null);
      if (v.newer) await openRoom(c.id); else add(m);
    } catch (x) { ta.value = body; grow(); toast(err(x)); }
  });
  $("#cfile", f).addEventListener("change", async e => {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    toast("در حال فرستادن…");
    try { const m = (await api(`/api/chat/conversations/${c.id}/files`, { method: "POST", raw: file, headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) } })).message;
      if (v.newer) await openRoom(c.id); else add(m); }
    catch (x) { toast(x.message); }
  });
  $("#cemoji", f).addEventListener("click", e => emojiPicker(e.currentTarget, em => insertAtCursor(ta, em)));
  $("#cpoll", f)?.addEventListener("click", () => makePoll(null));
  $("#replybar", room).addEventListener("click", e => {
    if (e.target.closest("[data-unreply]")) { setReply(null); ta.focus(); }
    else if (e.target.closest("[data-jump]")) jump(v.reply?.id);
  });
  $("#mention", room).addEventListener("pointerdown", e => e.preventDefault());   // keep the cursor and the phone keyboard
  $("#mention", room).addEventListener("click", e => { const li = e.target.closest("[data-uid]"); if (li) chooseMention(+li.dataset.uid); });
  if (matchMedia("(min-width: 861px)").matches) ta.focus();
}

const shortText = m => m.deleted ? "این پیام حذف شد" : m.poll ? "نظرسنجی: " + m.poll.question : m.task ? "کار: " + (m.task.gone ? "…" : m.task.hidden_title ? "کار خصوصی" : m.task.title)
  : m.kind === "file" && m.file ? "فایل: " + m.file.name : String(m.body || "");
function setReply(m) {
  const v = view; v.reply = m ? { id: m.id, user_name: m.user_name, text: shortText(m).slice(0, 120) } : null; renderReply();
  if (m) $("#composer textarea", v.page)?.focus();
}
function renderReply() {
  const v = view, bar = $("#replybar", v.page); if (!bar) return;
  bar.hidden = !v.reply;
  bar.innerHTML = v.reply ? `${ico("reply")}<button type="button" class="ch-rb-t" data-jump><b>پاسخ به ${esc(v.reply.user_name || "")}</b><span>${esc(v.reply.text)}</span></button>
    <button type="button" class="btn ghost small" data-unreply aria-label="لغو پاسخ">${icon("x")}</button>` : "";
}

// @ mention: the room's members (not me), matched on the typed start of any name word, Persian letters folded
let mstate = null;   // { start, items, at }
function mentionLookup() {
  const v = view, ta = $("#composer textarea", v.page); if (!ta) return;
  const pos = ta.selectionStart, before = ta.value.slice(0, pos), hit = before.match(/(?:^|\s)@([^\s@]{0,30})$/u);
  if (!hit) return hideMention();
  const q = normalize(hit[1]);
  const items = v.reads.filter(r => r.user_id !== state.me.id)
    .filter(r => !q || normalize(r.name).split(/\s+/).some(w => w.startsWith(q)) || normalize(r.name).startsWith(q)).slice(0, 8);
  if (!items.length) return hideMention();
  mstate = { start: pos - hit[1].length - 1, end: pos, items, at: 0 };
  drawMention();
}
function drawMention() {
  const ul = $("#mention", view.page); if (!ul || !mstate) return;
  ul.hidden = false;
  ul.innerHTML = mstate.items.map((r, i) => `<li role="option" id="mn-${r.user_id}" data-uid="${r.user_id}" aria-selected="${i === mstate.at}" class="${i === mstate.at ? "on" : ""}">${avatar(r.name, "s")}<span>${esc(r.name)}</span></li>`).join("");
  $("#composer textarea", view.page)?.setAttribute("aria-activedescendant", "mn-" + mstate.items[mstate.at].user_id);
}
function hideMention() { mstate = null; const ul = view && $("#mention", view.page); if (ul) { ul.hidden = true; ul.innerHTML = ""; } $("#composer textarea", view?.page)?.removeAttribute("aria-activedescendant"); }
function mentionKey(e) {
  if (!mstate) return false;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = mstate.items.length; mstate.at = (mstate.at + (e.key === "ArrowDown" ? 1 : n - 1)) % n; drawMention(); return true; }
  if ((e.key === "Enter" || e.key === "Tab") && !e.isComposing) { e.preventDefault(); chooseMention(mstate.items[mstate.at].user_id); return true; }
  if (e.key === "Escape") { e.preventDefault(); hideMention(); return true; }
  return false;
}
function chooseMention(uid) {
  const v = view, ta = $("#composer textarea", v.page), r = v.reads.find(x => x.user_id === uid); if (!ta || !r || !mstate) return;
  ta.setRangeText("@" + r.name + " ", mstate.start, mstate.end, "end");
  v.mentions.set(r.name, uid); hideMention();
  ta.dispatchEvent(new Event("input")); ta.focus();
}

async function makePoll(from) {
  const v = view, c = v.conv;
  const m = await pollDialog(c, from ? { question: String(from.body || "").slice(0, 300), reply_to: from.id } : {});
  if (m && alive(v)) { if (v.newer) openRoom(c.id); else add(m); }
}

// ---------- messages ----------
const dayKey = t => fmtLong(t);
function renderMessages(toBottom) {
  const v = view, list = $("#mlist", v.page); if (!list) return;
  const box = $("#msgs", v.page), near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  let day = "";
  list.innerHTML = v.messages.map(m => { const d = dayKey(m.created_at), sep = d !== day ? `<div class="day"><span>${d}</span></div>` : ""; day = d; return sep + bubble(m); }).join("")
    || `<p class="dim pad center">${v.conv.can.post ? "اولین پیام را بنویس" : "هنوز پیامی نیست"}</p>`;
  applyWidths(list);
  if (toBottom || (near && !v.newer)) box.scrollTop = box.scrollHeight;
}

// escaped text → links and @mentions marked (both made from the escaped text, so nothing from the server becomes HTML)
function richText(m) {
  let h = esc(String(m.body || "").replace(/[\u0001-\u0003]/g, "")).replace(/https?:\/\/[^\s<>"']+/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer" dir="ltr">${u}</a>`);
  const ms = (m.mentions || []).slice().sort((a, b) => b.name.length - a.name.length);
  for (const p of ms) { const t = esc("@" + p.name); if (t.length > 1) h = h.split(t).join(`\u0001${p.id}\u0002${p.name.length}\u0003`); }
  h = h.replace(/\u0001(\d+)\u0002\d+\u0003/g, (_, id) => { const p = ms.find(x => x.id === +id); if (!p) return ""; return `<span class="ch-at${+id === state.me.id ? " me" : ""}">${esc("@" + p.name)}</span>`; });
  return h.replace(/\n/g, "<br>");
}

function taskCard(t) {
  if (t.gone) return `<div class="ch-task gone">${icon("lock")}<span>به این کار دسترسی ندارید</span></div>`;
  const title = t.hidden_title ? "کار خصوصی" : t.title;
  return `<a class="ch-task" href="#/task/${t.id}"><span class="ch-task-k">${icon("tasks")} کار</span><b>${esc(title)}</b>
    <span class="ch-task-m">${t.status ? statusPill(t.status) : ""}${t.due_at ? `<span class="dim">${icon("clock")} ${esc(fmtDue(t.due_at))}</span>` : ""}</span>
    ${t.progress != null ? `<span class="ch-task-p" data-w="${+t.progress || 0}" aria-label="پیشرفت ${fa(+t.progress || 0)}٪"><i></i></span>` : ""}
    ${t.assignees?.length ? `<span class="ch-task-a dim">${t.assignees.map(a => esc(a.name)).join("، ")}</span>` : ""}</a>`;
}

function bubble(m) {
  const v = view, c = v.conv;
  if (c.kind === "help") return `<div class="ch-help" data-id="${m.id}"><div>${richText(m)}</div><span class="dim">${fmtTime(m.created_at)}</span></div>`;
  if (m.kind === "system") return `<div class="sys" data-id="${m.id}">${esc(m.body)}</div>`;
  const mine = m.user_id === state.me.id;
  let body;
  if (m.deleted) body = '<i class="dim">این پیام حذف شد</i>';
  else if (m.poll) body = pollCard(m, c);
  else if (m.kind === "file" && m.file) body = `<a class="mfile" href="${esc(fileHref(m.file))}" target="_blank" rel="noopener">${icon("clip")}<span>${esc(m.file.name)}</span><small>${size(m.file.size)}</small></a>`;
  else body = m.body ? richText(m) : "";
  if (!m.deleted && m.task) body = (body ? `<div class="ch-note">${body}</div>` : "") + taskCard(m.task);
  const fwd = !m.deleted && m.forward ? `<span class="ch-fwd">${ico("fwd")} هدایت‌شده از ${esc(m.forward.from_name || "")}</span>` : "";
  const rp = m.reply ? `<button type="button" class="ch-quote" data-jump="${m.reply.id}"><b>${esc(m.reply.user_name || "")}</b><span>${m.reply.deleted ? "این پیام حذف شد" : esc(m.reply.body || "")}</span></button>` : "";
  let ticks = "";
  if (mine && !m.deleted) {
    const others = v.reads.filter(r => r.user_id !== state.me.id), seen = others.filter(r => r.last_read_id >= m.id).length;
    ticks = c.kind === "direct" ? `<span class="tick${seen ? " seen" : ""}" title="${seen ? "دیده شد" : "ارسال شد"}">${seen ? "✓✓" : "✓"}</span>`
      : `<button class="seen-n" data-seen="${m.id}">${seen ? `دیده شده: ${fa(seen)}` : "ارسال شد"}</button>`;
  }
  const atMe = (m.mentions || []).some(p => p.id === state.me.id);
  return `<div class="msg${mine ? " mine" : ""}${m.poll || m.task ? " ch-wide" : ""}${atMe ? " ch-atme" : ""}${v.hl?.id === m.id && Date.now() < v.hl.until ? " ch-hl" : ""}" data-id="${m.id}">
    ${!mine && c.kind !== "direct" ? `<span class="who">${esc(m.user_name)}</span>` : ""}
    <div class="mb">${fwd}${rp}${body}</div>
    <div class="mm">${m.pinned_at && !m.deleted ? `<span class="ch-pinned" title="سنجاق‌شده">${ico("pin")}</span>` : ""}${m.edited_at && !m.deleted ? '<span class="dim">ویرایش‌شده</span>' : ""}<span class="dim">${fmtTime(m.created_at)}</span>${ticks}
      ${m.deleted ? "" : `<button class="mmenu" data-menu="${m.id}" aria-label="کارهای پیام" aria-haspopup="menu">⋯</button>`}</div></div>`;
}
const size = n => n < 1024 * 1024 ? fa(Math.max(1, Math.round(n / 1024))) + " کیلوبایت" : fa((n / 1048576).toFixed(1)) + " مگابایت";

function add(m) {
  const v = view; if (!v.conv || m.conversation_id !== v.conv.id) return;
  if (v.messages.some(x => x.id === m.id)) return;
  if (v.newer) { v.missed = (v.missed || 0) + 1; syncNewer(); return; }   // an older page is on screen: don't leave a gap
  v.messages.push(m); v.messages.sort((a, b) => a.id - b.id);
  // whoever writes has read everything before it (the server moves their pointer too)
  const w = v.reads.find(x => x.user_id === m.user_id); if (w && w.last_read_id < m.id) w.last_read_id = m.id;
  renderMessages(m.user_id === state.me.id); markRead();
}
function replace(m) {
  const v = view, i = v.messages.findIndex(x => x.id === m.id); if (i >= 0) { v.messages[i] = m; renderMessages(false); }
  if (v.pins.some(p => p.id === m.id)) { if (m.deleted || !m.pinned_at) v.pins = v.pins.filter(p => p.id !== m.id); else v.pins = v.pins.map(p => p.id === m.id ? m : p); renderPins(); }
}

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
// after a jump: the pages between the message and the newest one
async function newer() {
  const v = view, last = v.messages.at(-1); if (!last || v.loadingNewer) return;
  v.loadingNewer = true;
  let r; try { r = await api(`/api/chat/conversations/${v.conv.id}/messages?after=${last.id}`); } catch (e) { toast(e.message); return; } finally { v.loadingNewer = false; }
  if (!alive(v)) return;
  const have = new Set(v.messages.map(m => m.id));
  v.messages = [...v.messages, ...r.messages.filter(m => !have.has(m.id))]; v.newer = !!r.more; if (!v.newer) v.missed = 0;
  renderMessages(false); syncNewer(); markRead();
}
function syncNewer() {
  const b = $("#newer", view.page); if (!b) return;
  b.hidden = !view.newer; b.textContent = view.missed ? `پیام‌های بعدی (${fa(view.missed)} تازه)` : "پیام‌های بعدی";
}

// jump to a message: in place when it is loaded, otherwise the page around it
async function jump(mid) {
  const v = view; if (!mid || !v?.conv) return;
  if (v.messages.some(m => m.id === mid)) return flash(mid, true);
  await openRoom(v.conv.id, mid);
}
function flash(mid, scroll) {
  const el = $(`#mlist [data-id="${mid}"]`, view.page); if (!el) return;
  if (scroll) {   // scroll only the message list (scrollIntoView would move the whole page on a phone)
    const box = $("#msgs", view.page), off = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTo({ top: box.scrollTop + off - (box.clientHeight - el.offsetHeight) / 2, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  const v = view; v.hl = { id: mid, until: Date.now() + 2500 }; el.classList.add("ch-hl");   // kept through a re-render (live reads redraw the list)
  setTimeout(() => { if (v.hl?.id === mid) v.hl = null; $(`#mlist [data-id="${mid}"]`, v.page)?.classList.remove("ch-hl"); }, 2500);
}

// ---------- pinned bar ----------
function renderPins() {
  const v = view, bar = $("#pinbar", v.page); if (!bar) return;
  if (!v.pins.length) { bar.innerHTML = ""; bar.className = ""; return; }
  v.pinAt = Math.min(v.pinAt, v.pins.length - 1);
  const p = v.pins[v.pinAt];
  bar.className = "ch-pinbar";
  bar.innerHTML = `<button type="button" class="ch-pb-go" data-pgo="${p.id}" aria-label="رفتن به پیام سنجاق‌شده">${ico("pin")}
      <span class="ch-pb-t"><b>پیام سنجاق‌شده${v.pins.length > 1 ? ` ${fa(v.pinAt + 1)} از ${fa(v.pins.length)}` : ""}</b><span>${esc(shortText(p))}</span></span></button>
    ${v.pins.length > 1 ? `<button type="button" class="btn ghost small" data-pall>همه</button>` : ""}`;
}
function onPinBar(e) {
  const v = view;
  const go = e.target.closest("[data-pgo]");
  if (go) { const id = +go.dataset.pgo; v.pinAt = (v.pinAt + 1) % v.pins.length; jump(id).then(() => alive(v) && renderPins()); return; }
  if (e.target.closest("[data-pall]")) {
    const c = v.conv;
    const { el, close } = dialog({ title: `سنجاق‌شده‌ها (${fa(v.pins.length)})`, ok: "بستن", onOk: () => {},
      body: `<ul class="ch-pins">${v.pins.map(p => `<li><button type="button" class="ch-pl" data-pj="${p.id}"><b>${esc(p.user_name || "")}</b><span>${esc(shortText(p))}</span>
        <small class="dim">${p.pinned_by_name ? "سنجاق: " + esc(p.pinned_by_name) : ""}</small></button>
        ${c.can.pin ? `<button type="button" class="btn ghost small" data-pu="${p.id}">برداشتن</button>` : ""}</li>`).join("")}</ul>` });
    el.addEventListener("click", async ev => {
      const j = ev.target.closest("[data-pj]"); if (j) { close(); jump(+j.dataset.pj); return; }
      const u = ev.target.closest("[data-pu]"); if (u) { await pin(+u.dataset.pu, false); u.closest("li").remove(); }
    });
  }
}
async function pin(id, on) {
  try { const m = (await api(`/api/chat/messages/${id}/pin`, { method: on ? "POST" : "DELETE" })).message; applyPin(m); toast(on ? "سنجاق شد" : "سنجاق برداشته شد"); }
  catch (x) { toast(err(x)); }
}
function applyPin(m) {
  const v = view; if (!v.conv || m.conversation_id !== v.conv.id) return;
  const i = v.messages.findIndex(x => x.id === m.id); if (i >= 0) v.messages[i] = m;
  v.pins = v.pins.filter(p => p.id !== m.id);
  if (m.pinned_at && !m.deleted) { v.pins.unshift(m); v.pins.sort((a, b) => b.pinned_at - a.pinned_at); v.pins = v.pins.slice(0, 10); v.pinAt = 0; }
  renderPins(); if (i >= 0) renderMessages(false);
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
  else if (data.type === "pin") applyPin(data.message);
  else if (data.type === "poll") { const m = v.messages.find(x => x.id === data.message_id); if (m) { m.poll = data.poll; refreshPollCard($("#mlist", v.page), m, v.conv); } }
  else if (data.type === "read") { const r = v.reads.find(x => x.user_id === data.user_id); if (r) { r.last_read_id = data.up_to; renderMessages(false); } }
  else if (data.type === "conversation") openRoom(v.conv.id);
  else if (data.type === "removed") { toast("از این گفتگو بیرون رفتی"); location.hash = "#/chat"; }
}
// back after a drop: fetch what was missed; with no messages yet, or more than one page missed, simply re-open the newest page
async function catchUp() {
  const v = view, last = v.messages.at(-1);
  if (!last || v.newer) return openRoom(v.conv.id);
  try { const r = await api(`/api/chat/conversations/${v.conv.id}/messages?after=${last.id}`); if (!alive(v)) return;
    if (r.more) return openRoom(v.conv.id);
    r.messages.forEach(add); v.reads = r.reads; if (r.pins) { v.pins = r.pins; renderPins(); } renderMessages(false); }
  catch (e) { if (e.status === 404) location.hash = "#/chat"; }
}
export const refreshBadge = () => window.dispatchEvent(new Event("amrsa:chat-unread"));

// ---------- the message menu (⋯, right-click, long-press), seen-by ----------
let suppressClick = 0;
function onMessageClick(e) {
  if (Date.now() < suppressClick) { e.preventDefault(); return; }
  const s = e.target.closest("[data-seen]"); if (s) return seenBy(+s.dataset.seen);
  const j = e.target.closest("[data-jump]"); if (j) return jump(+j.dataset.jump);
  const b = e.target.closest("[data-menu]"); if (b) return menuFor(+b.dataset.menu, b);
}
// a finger held ~0.45 s on a bubble opens the menu (moving or lifting cancels; the click that follows is swallowed)
function wireLongPress(list) {
  let t = 0, x0 = 0, y0 = 0;
  const cancel = () => { clearTimeout(t); t = 0; };
  list.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse") return;
    const el = e.target.closest(".msg[data-id]"); if (!el || e.target.closest("button, a, input, label")) return;
    x0 = e.clientX; y0 = e.clientY; cancel();
    t = setTimeout(() => { t = 0; suppressClick = Date.now() + 600; navigator.vibrate?.(10); menuFor(+el.dataset.id, el); }, 450);
  });
  list.addEventListener("pointermove", e => { if (t && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) cancel(); });
  ["pointerup", "pointercancel", "pointerleave"].forEach(n => list.addEventListener(n, cancel));
  $("#msgs", view.page).addEventListener("scroll", cancel, { passive: true });
}

function menuFor(id, anchor, ev) {
  const v = view, c = v.conv, m = v.messages.find(x => x.id === id); if (!m || m.deleted || m.kind === "system") return;
  const mine = m.user_id === state.me.id;
  const canEdit = mine && m.kind === "text" && !m.poll && !m.task && Date.now() - m.created_at < EDIT_WINDOW;
  const hasText = !!(m.body && m.kind === "text" && !m.poll);
  const items = [
    c.can.post && ["reply", "reply", "پاسخ"],
    !m.poll && ["fwd", "fwd", "هدایت به گفتگوی دیگر"],
    hasText && ["copy", "copy", "رونوشت متن"],
    c.can.pin && (m.pinned_at ? ["unpin", "pin", "برداشتن سنجاق"] : ["pin", "pin", "سنجاق کردن"]),
    ["task", "tasks", "ساخت کار از این پیام"],
    c.can.poll && hasText && ["poll", "poll", "ساخت نظرسنجی از این پیام"],
    c.can.post && c.kind !== "help" && ["minutes", "report", "صورتجلسه از این گفتگو"],   // 3d: a new minute for this room, its members as attendees
    canEdit && ["edit", "edit", "ویرایش"],
    (mine || c.can.admin) && ["del", "x", "حذف پیام"],
  ].filter(Boolean);
  const d = document.createElement("dialog");
  d.className = "ch-menu"; d.setAttribute("aria-label", "کارهای پیام");
  d.innerHTML = `<div class="ch-menu-p">${esc(shortText(m).slice(0, 80))}</div><div role="menu">${items.map(([a, i, t, hide]) =>
    `<button type="button" role="menuitem" class="ch-mi${a === "del" ? " danger" : ""}" data-a="${a}"${hide ? " hidden" : ""}>${SVG[i] ? ico(i) : icon(i)}<span>${t}</span></button>`).join("")}</div>`;
  document.body.append(d);
  const close = () => { d.close(); d.remove(); };
  d.addEventListener("cancel", e => { e.preventDefault(); close(); });
  d.addEventListener("click", e => { if (e.target === d) close(); });   // the backdrop
  d.showModal();
  if (!matchMedia("(max-width: 860px)").matches) {   // a popover next to the bubble; a bottom sheet on a phone (CSS)
    const r = ev?.clientX ? { left: ev.clientX, right: ev.clientX, top: ev.clientY, bottom: ev.clientY } : anchor.getBoundingClientRect();
    const w = d.offsetWidth, h = d.offsetHeight;
    d.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
    d.style.top = Math.max(8, Math.min(innerHeight - h - 8, r.bottom + 4)) + "px";
  }
  $(".ch-mi:not([hidden])", d)?.focus();
  d.addEventListener("keydown", e => {   // arrow keys move inside the menu
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault(); const bs = $$(".ch-mi:not([hidden])", d), i = bs.indexOf(document.activeElement);
    bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus();
  });
  d.addEventListener("click", async e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    close();
    await act(a, m);
  });
}

async function act(a, m) {
  const v = view, c = v.conv;
  if (a === "reply") return setReply(m);
  if (a === "copy") { try { await navigator.clipboard.writeText(m.body); toast("رونوشت شد"); } catch { toast("رونوشت نشد"); } return; }
  if (a === "pin" || a === "unpin") return pin(m.id, a === "pin");
  if (a === "fwd") {
    const ids = await pickConversations({ title: "هدایت پیام", ok: "هدایت", filter: x => !!x.can?.post });
    if (!ids.length) return;
    try { const r = await api(`/api/chat/messages/${m.id}/forward`, { method: "POST", body: { to: ids } });
      (r.messages || []).forEach(x => alive(v) && add(x)); toast(ids.length > 1 ? `به ${fa(ids.length)} گفتگو هدایت شد` : "هدایت شد"); }
    catch (x) { toast(err(x)); }
    return;
  }
  if (a === "task") {
    const text = m.kind === "file" && m.file ? m.file.name : String(m.body || "");
    return newTaskDialog({ title: text.split("\n")[0].slice(0, 200), description: text, from_message: m.id });
  }
  if (a === "poll") return makePoll(m);
  if (a === "minutes") {   // 3d: minutes.js reads the seed once (the message text becomes the agenda) and adds the room's members
    try { sessionStorage.setItem("amrsa:minute-seed", JSON.stringify({ room: c.id, text: m.kind === "file" && m.file ? m.file.name : String(m.body || "") })); } catch {}
    location.hash = `#/minutes/new?room=${c.id}`; return;
  }
  if (a === "edit") return dialog({ title: "ویرایش پیام", ok: "ذخیره", body: `<textarea class="in" name="body" rows="4" maxlength="5000">${esc(m.body)}</textarea>`,
    onOk: async f => { replace((await api(`/api/chat/messages/${m.id}`, { method: "PATCH", body: { body: f.body.value } })).message); } });
  if (a === "del" && await confirmBox("حذف پیام", m.poll ? "این نظرسنجی بسته و پیامش برای همه «حذف شد» نشان داده می‌شود." : "این پیام برای همه «حذف شد» نشان داده می‌شود.", "حذف")) {
    try { replace((await api(`/api/chat/messages/${m.id}`, { method: "DELETE" })).message); } catch (x) { toast(err(x)); }
  }
}

async function seenBy(id) {
  const r = await api(`/api/chat/messages/${id}/seen`);
  dialog({ title: `دیده شده: ${fa(r.seen.length)} از ${fa(r.total)}`, ok: "بستن",
    body: `<ul class="people-list">${r.seen.map(p => `<li>${avatar(p.name, "s")}<span>${esc(p.name)}</span><span class="dim">${p.last_read_at ? ago(p.last_read_at) : ""}</span></li>`).join("") || '<li class="dim">هنوز کسی ندیده</li>'}</ul>`, onOk: () => {} });
}
