// Minutes «صورتجلسه» (phase 3d, API-3d): the list (all / mine / waiting for my signature, search, status and time filters),
// one minute as an editor (the writer, while draft) or as a read view (everyone else, and every final minute), sign-off,
// history, attachments, «حالت ساده», decisions → tasks. New from chat: #/minutes/new?room=<cid> (members as attendees).
// Everything from the server is text: escaped; long text is set with textContent / pre-wrap. No inline styles (CSP).
import { api, fileHref } from "../api.js";
import { esc, $, $$, icon, avatar, toast, confirmBox } from "../ui.js";
import { fmtTime, fmtLong, fmtDate, ago, fa, parts, MONTHS } from "../jalali.js";
import { state, setTitle } from "../app.js";
import { dueField } from "../datefield.js";
import { dateHtml } from "./projects.js";
import { newTaskDialog } from "./tasks.js";

const WORDS = { no_minute: "این صورتجلسه پیدا نشد", bad_title: "موضوع جلسه را بنویس (تا ۲۰۰ حرف)", bad_place: "مکان خیلی بلند است",
  bad_time: "تاریخ جلسه درست نیست", bad_agenda: "دستور جلسه خیلی بلند است", bad_body: "متن خیلی بلند است",
  bad_people: "فهرست حاضران درست نیست (هر نفر یک بار، تا ۶۰ نفر)", bad_attendance: "وضعیت حضور درست نیست",
  bad_decision: "یکی از مصوبه‌ها درست نیست (متن تا ۵۰۰ حرف، تا ۵۰ مصوبه)", bad_room: "از این گفتگو صورتجلسه ساخته نمی‌شود",
  no_people: "برای نهایی کردن، دست‌کم یک همکار را در حاضران بیاور", not_allowed: "اجازه‌ی این کار را نداری",
  final: "این صورتجلسه نهایی شده و قفل است", not_final: "امضا بعد از نهایی شدن ممکن است", not_attendee: "فقط حاضران جلسه امضا می‌کنند",
  already_signed: "پیش‌تر امضا کرده‌ای", too_many: "بیش از ۲۰ پیوست نمی‌شود", bad_type: "این نوع پرونده پذیرفته نیست",
  too_large: "پرونده خیلی بزرگ است", quota: "فضای پرونده‌ها پر است" };
export const minuteErr = x => WORDS[x?.code] || x?.message || "کار انجام نشد";
export const ATT = { present: "حاضر", late: "با تأخیر", excused: "غایب با عذر", absent: "غایب" };
const ATT_PILL = { present: "done", late: "soon", excused: "todo", absent: "late" };
const HIST = { created: "صورتجلسه را ساخت", edited: "ویرایش کرد", final: "نهایی کرد و برای امضا فرستاد", signed: "امضا کرد",
  file: "پیوست افزود", file_remove: "پیوستی را برداشت" };
// held_at: a date with no time is stored as 23:59 by the date field, so 23:59 means «no time»
export const heldText = ms => { if (!ms) return "بی‌تاریخ"; const p = parts(ms); return fmtLong(ms) + (p.h === 23 && p.mi === 59 ? "" : `، ساعت ${fmtTime(ms)}`); };
const statusPill = m => m.status === "final" ? '<span class="pill done">نهایی</span>' : '<span class="pill doing">پیش‌نویس</span>';
const signers = m => (m.people || []).filter(p => p.user_id && (p.attendance === "present" || p.attendance === "late"));
const widths = root => $$("[data-w]", root).forEach(el => el.style.setProperty("--w", Math.max(0, Math.min(100, +el.dataset.w || 0)) + "%"));

// ---------- the list ----------
export async function minutesView(page, q) {
  const view = ["all", "mine", "sign"].includes(q.get("view")) ? q.get("view") : "all";
  setTitle("صورتجلسه‌ها", `<a class="btn primary" href="#/minutes/new">${icon("plus")}<span class="hide-phone">صورتجلسه‌ی تازه</span></a>`);
  const tabs = [["all", "همه"], ["mine", "نوشته‌ی من"], ["sign", "منتظر امضای من"]];
  page.innerHTML = `<nav class="tabs">${tabs.map(([k, t]) => `<a href="#/minutes?view=${k}" class="${k === view ? "on" : ""}">${t}</a>`).join("")}</nav>
    <div class="row mn-filters">
      <input class="in grow" id="mq" type="search" placeholder="جستجو در موضوع، مکان، متن و مصوبه‌ها…" aria-label="جستجو" value="${esc(q.get("q") || "")}">
      <select class="in" id="mst" aria-label="وضعیت"><option value="">پیش‌نویس و نهایی</option><option value="draft">پیش‌نویس</option><option value="final">نهایی</option></select>
      <select class="in" id="mdays" aria-label="زمان جلسه"><option value="">همه‌ی زمان‌ها</option><option value="7">۷ روز اخیر</option><option value="30">۳۰ روز اخیر</option><option value="90">۳ ماه اخیر</option><option value="next">جلسه‌های پیش رو</option></select>
    </div>
    <div id="mlist"><div class="empty">…</div></div>`;
  let rows = [];
  const draw = () => {
    const st = $("#mst").value, days = $("#mdays").value, now = Date.now();
    const list = rows.filter(m => (!st || m.status === st) && (!days || (days === "next" ? m.held_at > now : m.held_at && m.held_at <= now && m.held_at >= now - +days * 864e5)));
    const searching = !!$("#mq").value.trim() || st || days;
    $("#mlist").innerHTML = list.length ? `<ul class="mn-list">${list.map(row).join("")}</ul>`
      : `<div class="empty mn-empty">${icon("report")}<p>${searching ? "صورتجلسه‌ای با این جستجو پیدا نشد" : view === "sign" ? "صورتجلسه‌ای منتظر امضای تو نیست" : view === "mine" ? "هنوز صورتجلسه‌ای ننوشته‌ای" : "هنوز صورتجلسه‌ای نیست"}</p>
        ${searching || view === "sign" ? "" : `<a class="btn primary" href="#/minutes/new">${icon("plus")}<span>نوشتن اولین صورتجلسه</span></a>`}</div>`;
    widths($("#mlist"));
  };
  const load = async () => {
    const p = new URLSearchParams({ view }); const text = $("#mq").value.trim(); if (text) p.set("q", text);
    const r = await api("/api/minutes?" + p);
    if (!$("#mlist")) return;
    rows = r.minutes; draw();
  };
  let tm; $("#mq").addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => load().catch(x => toast(minuteErr(x))), 300); });
  $("#mst").addEventListener("change", draw); $("#mdays").addEventListener("change", draw);
  await load();
}
function row(m) {
  const p = m.held_at ? parts(m.held_at) : null, sn = m.status === "final" && m.present_n;
  return `<li><a class="mn-row card" href="#/minutes/${m.id}">
    <div class="mn-date${p ? "" : " none"}" aria-hidden="true">${p ? `<b>${fa(p.jd)}</b><span>${MONTHS[p.jm - 1]}</span>` : "—"}</div>
    <div class="mn-main">
      <div class="mn-t">${esc(m.title)}</div>
      <div class="mn-meta"><span>${esc(heldText(m.held_at))}</span>${m.place ? `<span>${esc(m.place)}</span>` : ""}<span>نوشته‌ی ${esc(m.created_by_name)}</span></div>
      <div class="mn-tags">${statusPill(m)}${m.simple ? '<span class="pill">ساده</span>' : ""}${m.my_sign === "need" ? '<span class="pill late">منتظر امضای تو</span>' : m.my_sign === "done" ? '<span class="pill done">امضا کردی</span>' : ""}
        <span class="mn-c" title="حاضران">${icon("users")}${fa(m.present_n)} از ${fa(m.people_n)}</span>
        ${m.decisions_n ? `<span class="mn-c" title="مصوبه‌ها">${icon("check")}${fa(m.decisions_n)} مصوبه</span>` : ""}
        ${m.files_n ? `<span class="mn-c" title="پیوست‌ها">${icon("clip")}${fa(m.files_n)}</span>` : ""}</div>
    </div>
    ${sn ? `<div class="mn-sign" title="امضاها"><span class="dim">امضا ${fa(m.signed_n)} از ${fa(m.present_n)}</span><span class="mn-bar"><i data-w="${Math.round(100 * m.signed_n / m.present_n)}"></i></span></div>` : `<div class="mn-sign dim">${m.updated_at ? "ویرایش " + esc(ago(m.updated_at)) : ""}</div>`}
  </a></li>`;
}

// ---------- one minute ----------
export async function minuteView(page, id, q = new URLSearchParams()) {
  if (id === "new") return editor(page, null, q);
  const { minute: m } = await api("/api/minutes/" + +id);
  return m.can.edit ? editor(page, m, q) : reader(page, m);
}

// a decision → a task by hand (the newTaskDialog of tasks.js); the link shows until the page is drawn again
function toTask(m, d, then) {
  return newTaskDialog({ title: String(d.text).slice(0, 200), description: `مصوبه‌ی صورتجلسه «${m.title}»${m.held_at ? "، " + heldText(m.held_at) : ""}`, due_at: d.due_at || null, ...(d.assignee_id ? { assignees: [d.assignee_id] } : {}),
    after: t => { if (t?.id) { d.task_id = t.id; then(t); } } });
}
const taskLink = id => `<a class="btn ghost small mn-task" href="#/task/${+id}">${icon("tasks")}<span>کار شماره‌ی ${fa(id)}</span></a>`;

function historyHtml(m) {
  const h = m.history || [];
  return `<section class="card mn-hist"><div class="card-h"><h2>تاریخچه</h2></div>
    ${h.length ? `<ol class="mn-tl">${h.map(e => `<li class="k-${esc(e.kind)}"><span class="dot"></span><div><b>${esc(e.by_name)}</b> ${HIST[e.kind] || esc(e.kind)}${e.data?.name ? `: <span class="mn-fn">${esc(e.data.name)}</span>` : ""}
      <div class="dim">${esc(fmtDate(e.at, true))}، ساعت ${esc(fmtTime(e.at))}</div></div></li>`).join("")}</ol>` : '<div class="empty">هنوز چیزی ثبت نشده</div>'}</section>`;
}

// ---------- read view: final minutes, and drafts for the attendees ----------
function reader(page, m) {
  setTitle("صورتجلسه", `<a class="btn ghost" href="#/minutes/${m.id}/print">${icon("print")}<span class="hide-phone">چاپ</span></a><a class="btn ghost" href="#/minutes">${icon("list")}<span class="hide-phone">همه</span></a>`);
  const sg = signers(m), signed = sg.filter(p => p.signed_at).length, simple = !!m.simple;
  const agenda = String(m.agenda || "").split("\n").map(s => s.trim()).filter(Boolean);
  page.innerHTML = `<div class="mn-grid">
    <article class="card mn-doc mn-read">
      <header class="mn-head"><div class="mn-tags">${statusPill(m)}${simple ? '<span class="pill">صورتجلسه‌ی ساده</span>' : ""}<span class="dim">شماره‌ی ${fa(m.id)}</span></div>
        <h2 class="mn-h">${esc(m.title)}</h2>
        <dl class="mn-facts"><div><dt>زمان جلسه</dt><dd>${esc(heldText(m.held_at))}</dd></div>
          ${!simple && m.place ? `<div><dt>مکان</dt><dd>${esc(m.place)}</dd></div>` : ""}
          <div><dt>نویسنده</dt><dd>${esc(m.created_by_name)}</dd></div>
          ${m.conversation_id ? `<div><dt>گفتگو</dt><dd><a href="#/chat/${+m.conversation_id}">${esc(m.conversation_title || "گفتگو")}</a></dd></div>` : ""}</dl></header>
      ${m.can.sign ? `<div class="mn-ask"><div><b>این صورتجلسه منتظر امضای توست</b><p class="dim">با امضا، تأیید می‌کنی که در جلسه بودی و متن و مصوبه‌ها درست است.</p></div><button class="btn primary" data-a="sign">${icon("check")}<span>امضا می‌کنم</span></button></div>` : ""}
      ${m.status === "draft" ? '<p class="mn-note">این صورتجلسه هنوز پیش‌نویس است؛ بعد از نهایی شدن به امضا می‌رسد.</p>' : ""}
      ${!simple && agenda.length ? `<h3 class="mn-sh">دستور جلسه</h3><ol class="mn-agenda">${agenda.map(a => `<li>${esc(a)}</li>`).join("")}</ol>` : ""}
      <h3 class="mn-sh">${simple ? "متن صورتجلسه" : "شرح مذاکرات"}</h3><div class="mn-body" id="mnbody"></div>
      <h3 class="mn-sh">مصوبه‌ها <span class="dim">${fa((m.decisions || []).length)}</span></h3>
      ${(m.decisions || []).length ? `<ol class="mn-decs">${m.decisions.map((d, i) => `<li class="mn-d" data-i="${i}"><span class="mn-num">${fa(i + 1)}</span><div class="mn-d-b">
        <p class="mn-d-t">${esc(d.text)}</p><div class="mn-d-m">${d.assignee_name ? `<span class="mn-c">${avatar(d.assignee_name, "s")}${esc(d.assignee_name)}</span>` : '<span class="dim">بدون مسئول</span>'}
        ${d.due_at ? `<span class="pill soon">${icon("clock")}مهلت ${esc(fmtDate(d.due_at, true))}</span>` : ""}</div></div>
        <div class="mn-d-a">${d.task_id ? taskLink(d.task_id) : `<button class="btn small" type="button" data-task="${i}">${icon("tasks")}<span>تبدیل به کار</span></button>`}</div></li>`).join("")}</ol>`
        : '<p class="dim">مصوبه‌ای ثبت نشده.</p>'}
      ${!simple && (m.files || []).length ? `<h3 class="mn-sh">پیوست‌ها</h3><ul class="files mn-files">${m.files.map(f => `<li>${icon("clip")}<a href="${esc(fileHref(f))}" target="_blank" rel="noopener">${esc(f.name)}</a></li>`).join("")}</ul>` : ""}
    </article>
    <aside class="mn-side">
      <section class="card"><div class="card-h"><h2>حاضران</h2><span class="dim">${fa(m.present_n ?? sg.length)} از ${fa((m.people || []).length)}</span></div>
        ${m.status === "final" && sg.length ? `<div class="mn-prog"><span>امضا ${fa(signed)} از ${fa(sg.length)}</span><span class="mn-bar"><i data-w="${Math.round(100 * signed / sg.length)}"></i></span></div>` : ""}
        <ul class="mn-ppl ro">${(m.people || []).map(p => `<li>${avatar(p.name, "s")}<div class="grow"><div class="mn-pn">${esc(p.name)}${p.user_id ? "" : ' <span class="pill">مهمان</span>'}</div>
          <div class="mn-ps"><span class="pill ${ATT_PILL[p.attendance] || ""}">${ATT[p.attendance] || esc(p.attendance)}</span>
          ${p.signed_at ? `<span class="mn-ok">${icon("check")}امضا ${esc(fmtDate(p.signed_at))}</span>` : m.status === "final" && p.user_id && (p.attendance === "present" || p.attendance === "late") ? '<span class="dim">در انتظار امضا</span>' : ""}</div></div></li>`).join("") || '<li class="dim">کسی ثبت نشده</li>'}</ul></section>
      <section class="card card-b mn-acts">
        ${m.can.sign ? `<button class="btn primary" data-a="sign">${icon("check")}<span>امضا</span></button>` : ""}
        <a class="btn" href="#/minutes/${m.id}/print">${icon("print")}<span>نسخه‌ی چاپی</span></a>
        ${m.can.delete ? `<button class="btn ghost danger-text" data-a="del">حذف صورتجلسه</button>` : ""}
      </section>
      ${historyHtml(m)}
    </aside></div>`;
  $("#mnbody").textContent = m.body || "—";
  widths(page);
  const again = () => minuteView(page, m.id);
  $$("[data-a=sign]", page).forEach(b => b.addEventListener("click", async () => {
    $$("[data-a=sign]", page).forEach(x => x.disabled = true);
    try { await api(`/api/minutes/${m.id}/sign`, { method: "POST" }); toast("امضای تو ثبت شد"); again(); }
    catch (x) { toast(minuteErr(x)); $$("[data-a=sign]", page).forEach(y => y.disabled = false); }
  }));
  $("[data-a=del]", page)?.addEventListener("click", () => remove(m));
  $$("[data-task]", page).forEach(b => b.addEventListener("click", () => toTask(m, m.decisions[+b.dataset.task], t => { b.outerHTML = taskLink(t.id); })));
}

async function remove(m) {
  if (!await confirmBox("حذف صورتجلسه", "این صورتجلسه از فهرست همه پاک می‌شود. کارهایی که از مصوبه‌هایش ساخته شده می‌مانند.", "حذف")) return;
  try { await api("/api/minutes/" + m.id, { method: "DELETE" }); toast("صورتجلسه حذف شد"); location.hash = "#/minutes"; } catch (x) { toast(minuteErr(x)); }
}

// ---------- the editor: a new minute, or the writer's draft ----------
async function editor(page, m, q) {
  const me = state.me.id, people = state.people.filter(p => p.active !== false);
  let room = null, seed = null;
  if (!m && q.get("room")) {   // from chat: the room's members are the attendees; the message's text (if any) seeds the agenda
    const cid = +q.get("room");
    const [mem, list] = await Promise.all([api(`/api/chat/conversations/${cid}/members`).catch(() => null), api("/api/chat/conversations").catch(() => null)]);
    const c = (list?.conversations || []).find(x => x.id === cid);
    room = { id: cid, title: c?.title || "گفتگو", members: mem?.members || [] };
    try { const s = JSON.parse(sessionStorage.getItem("amrsa:minute-seed") || "null"); if (s && s.room === cid) seed = s.text; sessionStorage.removeItem("amrsa:minute-seed"); } catch {}
  }
  const now = new Date(); now.setMinutes(now.getMinutes() < 30 ? 0 : 30, 0, 0);
  const v = m ? structuredClone(m) : { title: room ? `جلسه‌ی ${room.title}`.slice(0, 200) : "", place: "", held_at: now.getTime(), agenda: seed ? String(seed).slice(0, 5000) : "", body: "", simple: false,
    people: room ? room.members.map(x => ({ user_id: x.id, name: x.name, attendance: "present" })) : [{ user_id: me, name: state.me.name, attendance: "present" }],
    decisions: [], files: [], history: [], status: "draft" };
  let key = 0; v.decisions.forEach(d => d.k = ++key);
  setTitle(m ? "ویرایش صورتجلسه" : "صورتجلسه‌ی تازه", m ? `<a class="btn ghost" href="#/minutes/${m.id}/print">${icon("print")}<span class="hide-phone">پیش‌نمایش چاپ</span></a>` : "");
  const roomChip = m?.conversation_id ? `<a class="pill" href="#/chat/${+m.conversation_id}">${icon("chat")}${esc(m.conversation_title || "گفتگو")}</a>` : room ? `<span class="pill">${icon("chat")}از گفتگوی ${esc(room.title)}</span>` : "";
  page.innerHTML = `<form class="mn-ed${v.simple ? " simple" : ""}" id="mf" novalidate><div class="mn-grid">
    <section class="card mn-doc">
      <div class="mn-bar-top"><div class="mn-tags">${statusPill(v)}${m ? `<span class="dim">شماره‌ی ${fa(m.id)}</span>` : ""}${roomChip}</div>
        <label class="mn-switch"><input type="checkbox" id="msimple" role="switch"${v.simple ? " checked" : ""}><span class="mn-knob" aria-hidden="true"></span><span>حالت ساده</span></label></div>
      <label class="f" for="mt">موضوع جلسه</label>
      <input class="in mn-title" id="mt" name="title" maxlength="200" required placeholder="مثلاً: جلسه‌ی هماهنگی فروش زمستان" value="${esc(v.title)}">
      <div class="mn-two"><div><label class="f">تاریخ و ساعت جلسه</label>${dateHtml("held", v.held_at)}</div>
        <div class="mn-full"><label class="f" for="mp">مکان</label><input class="in" id="mp" name="place" maxlength="200" placeholder="مثلاً: اتاق جلسات دفتر مرکزی" value="${esc(v.place)}"></div></div>
      <div class="mn-full"><label class="f" for="ma">دستور جلسه <span class="dim">(هر خط یک بند)</span></label><textarea class="in" id="ma" name="agenda" maxlength="5000" rows="3"></textarea></div>
      <label class="f" for="mb"><span class="mn-full-i">شرح مذاکرات</span><span class="mn-simple-i">متن صورتجلسه</span></label>
      <textarea class="in mn-text" id="mb" name="body" maxlength="20000" rows="8" placeholder="آنچه در جلسه گفته شد…"></textarea>
      <div class="mn-sec-h"><h3>مصوبه‌ها</h3><span class="dim">مصوبه‌ای که مسئول دارد، با نهایی شدن صورتجلسه خودش برای مسئولش کار می‌شود.</span></div>
      <ol class="mn-decs ed" id="mdec"></ol>
      <button type="button" class="btn ghost mn-add-d" id="adddec">${icon("plus")}<span>افزودن مصوبه</span></button>
    </section>
    <aside class="mn-side">
      <section class="card"><div class="card-h"><h2>حاضران</h2><span class="dim" id="pcount"></span></div>
        <ul class="mn-ppl" id="mppl"></ul>
        <div class="card-b mn-addp"><select class="in" id="addp" aria-label="افزودن همکار"></select>
          <div class="row"><input class="in grow" id="guest" maxlength="100" placeholder="نام مهمان بیرون از سامانه" aria-label="نام مهمان"><button type="button" class="btn" id="addg">افزودن</button></div></div></section>
      <section class="card mn-full"><div class="card-h"><h2>پیوست‌ها</h2></div><div class="card-b">
        <ul class="files" id="mfiles"></ul>
        <label class="btn ghost small attach">${icon("clip")}<span>افزودن پیوست</span><input type="file" id="mfile" hidden></label></div></section>
      <section class="card card-b mn-acts">
        <div class="err" role="alert"></div>
        <button class="btn primary" type="submit">${icon("check")}<span>ذخیره</span></button>
        <button class="btn" type="button" id="mfin">نهایی کردن و فرستادن برای امضا</button>
        ${m ? `<button class="btn ghost danger-text" type="button" id="mdel">حذف</button>` : `<a class="btn ghost" href="${room ? "#/chat/" + room.id : "#/minutes"}">انصراف</a>`}
      </section>
      ${m ? historyHtml(m) : ""}
    </aside></div></form>`;
  const f = $("#mf"), err = $(".err", f);
  f.agenda.value = v.agenda || ""; f.body.value = v.body || "";
  const getHeld = dueField(f, "held", v.held_at);
  $("#msimple").addEventListener("change", e => f.classList.toggle("simple", e.target.checked));
  f.addEventListener("input", () => f.classList.add("dirty"));

  // attendees
  const drawPeople = () => {
    $("#mppl").innerHTML = v.people.map((p, i) => `<li>${avatar(p.name, "s")}<div class="grow mn-pn">${esc(p.name)}${p.user_id ? "" : ' <span class="pill">مهمان</span>'}</div>
      <select class="in mn-att" data-att="${i}" aria-label="حضور ${esc(p.name)}">${Object.entries(ATT).map(([k, t]) => `<option value="${k}"${p.attendance === k ? " selected" : ""}>${t}</option>`).join("")}</select>
      <button type="button" class="btn ghost mn-x" data-rm="${i}" aria-label="برداشتن ${esc(p.name)}">${icon("x")}</button></li>`).join("") || '<li class="dim mn-none">هنوز کسی اضافه نشده</li>';
    const ids = new Set(v.people.map(p => p.user_id).filter(Boolean)), rest = people.filter(p => !ids.has(p.id));
    $("#addp").innerHTML = `<option value="">${rest.length ? "+ افزودن همکار…" : "همه‌ی همکاران اضافه شده‌اند"}</option>${rest.length > 1 ? '<option value="all">همه‌ی همکاران</option>' : ""}${rest.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}`;
    $("#addp").disabled = !rest.length;
    $("#pcount").textContent = `${fa(v.people.filter(p => p.attendance === "present" || p.attendance === "late").length)} حاضر از ${fa(v.people.length)}`;
    $$("[data-att]", f).forEach(s => s.addEventListener("change", () => { v.people[+s.dataset.att].attendance = s.value; drawPeople(); }));
    $$("[data-rm]", f).forEach(b => b.addEventListener("click", () => { v.people.splice(+b.dataset.rm, 1); f.classList.add("dirty"); drawPeople(); drawDecs(); }));
  };
  $("#addp").addEventListener("change", e => {
    const val = e.target.value; if (!val) return;
    const ids = new Set(v.people.map(p => p.user_id));
    const add = val === "all" ? people.filter(p => !ids.has(p.id)) : people.filter(p => p.id === +val);
    v.people.push(...add.slice(0, Math.max(0, 60 - v.people.length)).map(p => ({ user_id: p.id, name: p.name, attendance: "present" })));
    f.classList.add("dirty"); drawPeople(); drawDecs();
  });
  const addGuest = () => { const n = $("#guest").value.trim(); if (!n) return $("#guest").focus();
    if (v.people.length >= 60) return toast("بیش از ۶۰ نفر نمی‌شود");
    v.people.push({ user_id: null, name: n.slice(0, 100), attendance: "present" }); $("#guest").value = ""; f.classList.add("dirty"); drawPeople(); };
  $("#addg").addEventListener("click", addGuest);
  $("#guest").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); addGuest(); } });

  // decisions: the DOM is read back into v.decisions before each redraw
  let dueGet = {};
  const readDecs = () => { $$(".mn-d", f).forEach(li => { const d = v.decisions.find(x => x.k === +li.dataset.k); if (!d) return;
    d.text = $("[data-f=text]", li).value; d.assignee_id = +$("[data-f=who]", li).value || null; d.due_at = dueGet[d.k]?.() ?? null; }); };
  const drawDecs = () => {
    if ($(".mn-d", f)) readDecs();
    const who = [...new Map([...v.people.filter(p => p.user_id).map(p => [p.user_id, p.name]), ...people.map(p => [p.id, p.name])])];   // attendees first
    $("#mdec").innerHTML = v.decisions.map((d, i) => `<li class="mn-d" data-k="${d.k}"><span class="mn-num">${fa(i + 1)}</span><div class="mn-d-b">
      <textarea class="in" data-f="text" rows="2" maxlength="500" placeholder="متن مصوبه، مثلاً: پیش‌فاکتور تا آخر هفته فرستاده شود" aria-label="متن مصوبه‌ی ${fa(i + 1)}">${esc(d.text)}</textarea>
      <div class="mn-d-m"><label class="mn-who"><span class="dim">مسئول</span><select class="in" data-f="who"${d.task_id ? " disabled" : ""}><option value="">بدون مسئول</option>${who.map(([id, n]) => `<option value="${id}"${d.assignee_id === id ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
        <div class="mn-due"><span class="dim">مهلت</span>${dateHtml("dd" + d.k, d.due_at).replace(">بی‌تاریخ<", ">بدون مهلت<")}</div></div>
      <div class="mn-d-a">${d.task_id ? taskLink(d.task_id) : `<button type="button" class="btn small" data-task="${d.k}">${icon("tasks")}<span>تبدیل به کار</span></button>`}
        <button type="button" class="btn ghost small danger-text" data-rmd="${d.k}">${icon("x")}<span>حذف مصوبه</span></button></div></div></li>`).join("")
      || '<li class="mn-none dim">هنوز مصوبه‌ای نیست. هر تصمیم جلسه را یک مصوبه بنویس.</li>';
    dueGet = {}; v.decisions.forEach(d => { dueGet[d.k] = dueField(f, "dd" + d.k, d.due_at); });
    $$("[data-rmd]", f).forEach(b => b.addEventListener("click", () => { readDecs(); v.decisions = v.decisions.filter(d => d.k !== +b.dataset.rmd); $(".mn-d", f) && $$(".mn-d", f).forEach(li => li.remove()); f.classList.add("dirty"); drawDecs(); }));
    $$("[data-task]", f).forEach(b => b.addEventListener("click", () => {
      readDecs(); const d = v.decisions.find(x => x.k === +b.dataset.task); if (!d.text.trim()) return toast("اول متن مصوبه را بنویس");
      toTask({ title: f.title.value || "بی‌عنوان", held_at: getHeld() }, d, () => { f.classList.add("dirty"); drawDecs(); toast("کار ساخته شد؛ صورتجلسه را ذخیره کن تا به این مصوبه وصل بماند"); });
    }));
  };
  $("#adddec").addEventListener("click", () => { readDecs(); if (v.decisions.length >= 50) return toast("بیش از ۵۰ مصوبه نمی‌شود");
    v.decisions.push({ k: ++key, text: "", assignee_id: null, due_at: null }); drawDecs(); $(".mn-d:last-child [data-f=text]", f)?.focus(); });

  // files (the minute must exist first, like a letter's)
  const drawFiles = () => {
    $("#mfiles").innerHTML = (v.files || []).map(x => `<li>${icon("clip")}<a href="${esc(fileHref(x))}" target="_blank" rel="noopener">${esc(x.name)}</a>
      <button type="button" class="btn ghost small" data-rmfile="${x.id}" aria-label="برداشتن ${esc(x.name)}">${icon("x")}</button></li>`).join("") || '<li class="dim">پیوستی نیست</li>';
    $$("[data-rmfile]", f).forEach(b => b.addEventListener("click", () => busy(async () => {
      await api("/api/files/" + b.dataset.rmfile, { method: "DELETE" }); v.files = v.files.filter(x => x.id !== +b.dataset.rmfile); drawFiles(); toast("پیوست برداشته شد"); })));
  };

  const body = () => { readDecs(); return {
    title: f.title.value.trim(), place: f.place.value.trim(), held_at: getHeld(), agenda: f.agenda.value, body: f.body.value, simple: $("#msimple").checked,
    people: v.people.map(p => ({ ...(p.user_id ? { user_id: p.user_id } : { name: p.name }), attendance: p.attendance })),
    decisions: v.decisions.filter(d => d.text.trim()).map(d => ({ text: d.text.trim(), assignee_id: d.assignee_id, due_at: d.due_at, ...(d.task_id ? { task_id: d.task_id } : {}) })) }; };
  const save = async () => {
    const b = body(); if (!b.title) { f.title.focus(); throw new Error("موضوع جلسه را بنویس"); }
    let r;
    try { r = m ? await api("/api/minutes/" + m.id, { method: "PATCH", body: b }) : await api("/api/minutes", { method: "POST", body: { ...b, ...(room ? { conversation_id: room.id } : {}) } }); }
    catch (x) { throw new Error(minuteErr(x)); }
    f.classList.remove("dirty");
    return r.minute;
  };
  const busy = async fn => { const els = $$("button, input, select, textarea", f); err.textContent = ""; els.forEach(b => b.disabled = true);
    try { await fn(); } catch (x) { err.textContent = minuteErr(x); toast(err.textContent); } finally { els.forEach(b => { if (b.isConnected) b.disabled = false; }); } };
  f.addEventListener("submit", e => { e.preventDefault(); busy(async () => { const n = await save(); toast("ذخیره شد");
    if (!m) history.replaceState(null, "", "#/minutes/" + n.id); minuteView(page, n.id); }); });
  $("#mfin").addEventListener("click", async () => {
    const b = body(), withTask = b.decisions.filter(d => d.assignee_id && !d.task_id).length;
    if (!b.title) { err.textContent = "موضوع جلسه را بنویس"; return f.title.focus(); }
    if (!b.people.some(p => p.user_id)) { err.textContent = WORDS.no_people; return; }
    if (!await confirmBox("نهایی کردن صورتجلسه", `بعد از نهایی شدن، صورتجلسه قفل می‌شود و برای امضای حاضران فرستاده می‌شود.${withTask ? ` ${fa(withTask)} مصوبه‌ی دارای مسئول به کار تبدیل می‌شود.` : ""}`, "نهایی کن")) return;
    busy(async () => { const n = await save(); await api(`/api/minutes/${n.id}/final`, { method: "POST" }).catch(x => { throw new Error(minuteErr(x)); });
      toast("نهایی شد و برای امضا فرستاده شد"); if (!m) history.replaceState(null, "", "#/minutes/" + n.id); minuteView(page, n.id); });
  });
  $("#mdel")?.addEventListener("click", () => remove(m));
  $("#mfile").addEventListener("change", e => { const file = e.target.files[0]; e.target.value = ""; if (!file) return; busy(async () => {
    const n = await save();
    if (!m) { history.replaceState(null, "", "#/minutes/" + n.id); m = n; }
    toast("در حال فرستادن…");
    const r = await api(`/api/minutes/${n.id}/files`, { method: "POST", raw: file, headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) } })
      .catch(x => { throw new Error(minuteErr(x)); });
    v.files = r.minute.files || []; drawFiles(); toast("پیوست شد"); }); });

  drawPeople(); drawDecs(); drawFiles();
  if (!m) f.title.select();
}
