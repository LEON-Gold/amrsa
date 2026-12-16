// Projects list (phase 3b, T3b-10): cards with colour, status, done/total, my open, last done, members; filters by status,
// «بایگانی», search; «پروژه‌ی تازه» for the CEO, managers and admins. Everything from the server is text: escaped.
import { api } from "../api.js";
import { esc, $, $$, icon, toast, dialog } from "../ui.js";
import { fa, ago } from "../jalali.js";
import { state, setTitle } from "../app.js";
import { COLORS, COLOR_NAMES, colorOf } from "../labels.js";
import { dueHtml, dueField } from "../datefield.js";

export const PSTATUS = { active: "فعال", paused: "متوقف", done: "تمام‌شده" };
const FILTERS = [["active", "فعال"], ["paused", "متوقف"], ["done", "تمام‌شده"], ["all", "همه"]];
// 3b error codes api.js does not word yet (its «too_many» means too many logins); used by projects.js and project.js
const PJ_ERR = { bad_name: "نام پروژه لازم است (تا ۸۰ حرف)", bad_description: "شرح خیلی بلند است", bad_status: "وضعیت درست نیست", bad_end: "پایان پیش از شروع است",
  bad_members: "فهرست اعضا درست نیست", need_manager: "دست‌کم یک مدیر پروژه لازم است", no_project: "این پروژه پیدا نشد یا عضوش نیستی",
  bad_list: "فهرست درست نیست (نام تا ۴۰ حرف)", last_list: "پروژه دست‌کم یک فهرست می‌خواهد", no_list: "این فهرست پیدا نشد",
  bad_rule: "قانون کامل نیست (نام، «وقتی» و ۱ تا ۵ کار)", no_rule: "این قانون پیدا نشد", bad_button: "دکمه کامل نیست (نام تا ۳۰ حرف و ۱ تا ۵ کار)",
  no_button: "این دکمه پیدا نشد", bad_import: "ردیف‌ها خالی است یا بیشتر از ۵۰۰ تاست", too_many: "به سقف رسیده (۲۰ فهرست، ۲۰ قانون، ۱۰ دکمه)",
  not_allowed: "این کار با مدیر پروژه یا مدیرعامل است" };
// a project's start / end: the shared date field, but «بی‌تاریخ» instead of «بدون مهلت» (it is not a deadline)
export const dateHtml = (name, value) => dueHtml(name, value).replace('data-k="none">بدون مهلت<', 'data-k="none">بی‌تاریخ<');
export const pjErr = x => PJ_ERR[x?.code] || x?.message || "کار انجام نشد";
export const canCreateProject = () => { const m = state.me || {}; return m.role === "ceo" || m.role === "manager" || !!m.is_admin; };

export const colorPickHtml = cur => `<div class="lb-pick" role="radiogroup" aria-label="رنگ">${COLORS.map(c => `<label class="lb-sw lb-${c}"><input type="radio" name="color" value="${c}"${c === colorOf(cur) ? " checked" : ""}><span>${COLOR_NAMES[c]}</span></label>`).join("")}</div>`;

// people with a role each: «عضو» / «مدیر پروژه» (the form keeps them in data-role on each chip)
export const memberPickHtml = (members = []) => { const R = Object.fromEntries(members.map(m => [m.user_id ?? m.id, m.role]));
  return `<div class="pj-members">${state.people.filter(p => p.active !== false).map(p => `<div class="pj-mem" data-uid="${p.id}" data-role="${R[p.id] || ""}">
    <span class="grow">${esc(p.name)}</span><select class="in small-in" aria-label="نقش ${esc(p.name)}"><option value="">—</option><option value="member"${R[p.id] === "member" ? " selected" : ""}>عضو</option><option value="manager"${R[p.id] === "manager" ? " selected" : ""}>مدیر پروژه</option></select></div>`).join("")}</div>`; };
export const readMembers = root => $$(".pj-mem", root).map(el => ({ user_id: +el.dataset.uid, role: el.querySelector("select").value })).filter(m => m.role);

export function projectCard(p) {
  const c = p.counts || { total: 0, done: 0, overdue: 0, mine_open: 0 };
  return `<a class="card pj-card pj-${colorOf(p.color)}" href="#/project/${p.id}">
    <div class="pj-top"><b class="pj-name">${esc(p.name)}</b><span class="pill ${p.status === "active" ? "doing" : p.status === "done" ? "done" : ""}">${PSTATUS[p.status] || esc(p.status)}</span>${p.archived_at ? '<span class="pill">بایگانی</span>' : ""}</div>
    <div class="pj-prog"><progress class="prog" max="${Math.max(1, c.total)}" value="${c.done}" aria-label="پیشرفت"></progress><span class="dim">${fa(c.done)} از ${fa(c.total)} انجام شده</span></div>
    <div class="pj-meta">${c.mine_open ? `<span class="pill soon">${fa(c.mine_open)} کار باز من</span>` : ""}${c.overdue ? `<span class="pill late">${fa(c.overdue)} دارای تأخیر</span>` : ""}
      <span class="dim">${icon("users")} ${fa(p.members || 0)} عضو</span></div>
    <div class="pj-last dim">${p.last_done ? `آخرین کار انجام‌شده: ${esc(p.last_done.title)} · ${ago(p.last_done.at)}` : "هنوز کاری انجام نشده"}</div></a>`;
}

export async function projectsView(page, q = new URLSearchParams()) {
  const status = FILTERS.some(f => f[0] === q.get("status")) ? q.get("status") : "active", arch = q.get("archived") === "1";
  setTitle("پروژه‌ها", canCreateProject() ? `<button class="btn primary" id="npj">${icon("plus")}<span class="hide-phone">پروژه‌ی تازه</span></button>` : "");
  const link = (s, a) => `#/projects?status=${s}${a ? "&archived=1" : ""}`;
  page.innerHTML = `<div class="pj-bar"><nav class="tabs" aria-label="وضعیت">${FILTERS.map(([k, n]) => `<a href="${link(k, arch)}"${k === status ? ' class="on" aria-current="page"' : ""}>${n}</a>`).join("")}
      <a href="${link(status, !arch)}" class="${arch ? "on" : ""}"${arch ? ' aria-current="true"' : ""}>بایگانی</a></nav>
    <input class="in" id="pjq" type="search" placeholder="جستجوی پروژه" aria-label="جستجوی پروژه" value="${esc(q.get("q") || "")}"></div>
    <div id="pjlist" class="pj-grid"><p class="empty">در حال آوردن…</p></div>`;
  const load = async () => {
    const qs = new URLSearchParams({ status, archived: arch ? "1" : "0" }); const s = $("#pjq").value.trim(); if (s) qs.set("q", s);
    const { projects } = await api("/api/projects?" + qs);
    $("#pjlist").innerHTML = projects.length ? projects.map(projectCard).join("")
      : `<p class="empty">${s ? "پروژه‌ای با این جستجو نیست." : arch ? "پروژه‌ی بایگانی‌شده‌ای نیست." : canCreateProject() ? "هنوز پروژه‌ای نیست. با «پروژه‌ی تازه» کارهای یک هدف را کنار هم بگذار." : "هنوز عضو پروژه‌ای نیستی."}</p>`;
  };
  let tm; $("#pjq").addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => load().catch(x => toast(pjErr(x))), 250); });
  const nb = $("#npj"); if (nb) nb.onclick = () => newProjectDialog();
  try { await load(); } catch (x) { $("#pjlist").innerHTML = `<p class="empty">${esc(pjErr(x))}</p>`; }
}

export function newProjectDialog() {
  let getStart, getEnd;
  dialog({ title: "پروژه‌ی تازه", ok: "ساختن پروژه",
    body: `<label class="f" for="pj-n">نام</label><input class="in" id="pj-n" name="name" maxlength="80" required placeholder="مثلاً: نمایشگاه بهار">
      <label class="f" for="pj-d">شرح</label><textarea class="in" id="pj-d" name="description" maxlength="5000" rows="3"></textarea>
      <label class="f">رنگ</label>${colorPickHtml("teal")}
      <div class="row"><div class="grow"><label class="f">شروع</label>${dateHtml("pstart", null)}</div><div class="grow"><label class="f">پایان</label>${dateHtml("pend", null)}</div></div>
      <label class="f">اعضا (تو خودت مدیر پروژه‌ای)</label>${memberPickHtml([{ user_id: state.me.id, role: "manager" }])}`,
    onOpen: d => { getStart = dueField(d, "pstart", null); getEnd = dueField(d, "pend", null); $("#pj-n", d).focus(); },
    onOk: async (f, d) => {
      const name = f.name.value.trim(); if (!name) return "نام پروژه را بنویس";
      const start_at = getStart() ?? null, end_at = getEnd() ?? null; if (start_at && end_at && end_at < start_at) return "پایان پیش از شروع است";
      const members = readMembers(d); if (!members.some(m => m.role === "manager")) return "دست‌کم یک مدیر پروژه لازم است";
      let project; try { ({ project } = await api("/api/projects", { method: "POST", body: { name, description: f.description.value, color: f.color.value, start_at, end_at, members } })); }
      catch (x) { return pjErr(x); }
      toast("پروژه ساخته شد"); location.hash = "#/project/" + project.id; } });
}
