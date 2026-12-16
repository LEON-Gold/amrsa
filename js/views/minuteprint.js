// Print a minute (phase 3d, API-3d): one A4 RTL sheet of GET /api/minutes/:id in the letters print style (.print-sheet,
// --paper tokens, white in dark mode too; the app frame is hidden by @media print). Attendees get a signature column:
// the recorded sign-off date, or an empty line for a wet signature.
import { api } from "../api.js";
import { esc, $, icon } from "../ui.js";
import { fmtTime, fmtLong, fmtDate, fa } from "../jalali.js";
import { setTitle } from "../app.js";
import { ATT, heldText } from "./minutes.js";

export async function minutePrint(page, id) {
  const { minute: m } = await api("/api/minutes/" + +id);
  setTitle("چاپ صورتجلسه", `<button class="btn primary" id="doprint">${icon("print")}<span>چاپ</span></button><a class="btn ghost" href="#/minutes/${m.id}">بازگشت</a>`);
  const simple = !!m.simple, people = m.people || [], decs = m.decisions || [];
  const agenda = String(m.agenda || "").split("\n").map(s => s.trim()).filter(Boolean);
  const row = (k, v) => v ? `<tr><th>${k}</th><td>${v}</td></tr>` : "";
  page.innerHTML = `<div class="print-sheet mp-sheet">
    <header class="ps-head"><div><b>سام آرای افق</b><div>صورتجلسه</div></div>
      <div class="ps-no">شماره: ${fa(m.id)}<br>وضعیت: ${m.status === "final" ? "نهایی" : "پیش‌نویس"}${m.finalized_at ? `<br>نهایی: ${esc(fmtDate(m.finalized_at, true))}` : ""}</div></header>
    <h2 class="mp-title">${esc(m.title)}</h2>
    <table class="ps-meta">
      ${row("زمان جلسه", esc(heldText(m.held_at)))}
      ${simple ? "" : row("مکان", esc(m.place))}
      ${row("نویسنده", esc(m.created_by_name))}
      ${row("حاضران", `${fa(m.present_n ?? 0)} نفر از ${fa(people.length)} نفر`)}
    </table>
    ${!simple && agenda.length ? `<h3>دستور جلسه</h3><ol class="mp-agenda">${agenda.map(a => `<li>${esc(a)}</li>`).join("")}</ol>` : ""}
    <h3>${simple ? "متن صورتجلسه" : "شرح مذاکرات"}</h3><div class="ps-body mp-body" id="mpbody"></div>
    <h3>مصوبه‌ها</h3>
    ${decs.length ? `<table class="ps-tl mp-decs"><thead><tr><th>ردیف</th><th>مصوبه</th><th>مسئول</th><th>مهلت</th></tr></thead><tbody>${decs.map((d, i) => `<tr>
      <td>${fa(i + 1)}</td><td>${esc(d.text)}${d.task_id ? `<div class="mp-sub">کار شماره‌ی ${fa(d.task_id)}</div>` : ""}</td><td>${esc(d.assignee_name || "—")}</td><td>${d.due_at ? esc(fmtDate(d.due_at, true)) : "—"}</td></tr>`).join("")}</tbody></table>` : "<p>مصوبه‌ای ثبت نشده.</p>"}
    <h3>حاضران و امضا</h3>
    <table class="ps-tl mp-sign"><thead><tr><th>ردیف</th><th>نام</th><th>حضور</th><th>امضا</th></tr></thead><tbody>${people.map((p, i) => `<tr>
      <td>${fa(i + 1)}</td><td>${esc(p.name)}${p.user_id ? "" : " (مهمان)"}</td><td>${ATT[p.attendance] || esc(p.attendance)}</td>
      <td class="mp-sig">${p.signed_at ? `امضای سامانه: ${esc(fmtDate(p.signed_at, true))}، ${esc(fmtTime(p.signed_at))}` : p.attendance === "absent" || p.attendance === "excused" ? "—" : ""}</td></tr>`).join("")}</tbody></table>
    ${!simple && (m.files || []).length ? `<p class="ps-files">پیوست‌ها: ${m.files.map(f => esc(f.name)).join("، ")}</p>` : ""}
    <footer class="ps-foot">چاپ: ${esc(fmtLong(Date.now()))}${m.status === "final" ? "" : " · این نسخه پیش‌نویس است"}</footer></div>`;
  $("#mpbody").textContent = m.body || "—";
  $("#doprint").onclick = () => print();
}
