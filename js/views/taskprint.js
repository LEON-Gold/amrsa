// Print a task (phase 3a, T3-9): one A4 RTL sheet of GET /api/tasks/:id, in the letters print style (.print-sheet;
// the app's own frame is hidden by @media print). A private task seen by someone outside it prints only what the
// server sent: the hidden title, no talk.
import { api } from "../api.js";
import { esc, $, icon } from "../ui.js";
import { fmtTime, fmtLong, fmtDate, fa, WEEKDAYS } from "../jalali.js";
import { setTitle, personName } from "../app.js";
import { labelChips } from "../labels.js";

const STATUS = { todo: "انجام نشده", doing: "در حال انجام", done: "انجام شده" };
const PRI = { high: "مهم", normal: "عادی", low: "کم" };
const when = ms => ms ? `${fmtDate(ms, true)}، ساعت ${fmtTime(ms)}` : "—";
const faN = n => Number(n).toLocaleString("fa-IR");

export function repeatText(r) {
  if (!r || !r.every) return "";
  const n = +r.n || 1;
  if (r.every === "day") return n === 1 ? "هر روز" : n === 2 ? "یک‌روزدرمیان" : `هر ${fa(n)} روز`;
  if (r.every === "week") { const d = Array.isArray(r.days) && r.days.length ? " · " + r.days.slice().sort((a, b) => ((a + 1) % 7) - ((b + 1) % 7)).map(x => WEEKDAYS[x]).join("، ") : "";
    return (n === 1 ? "هر هفته" : `هر ${fa(n)} هفته`) + d; }
  if (r.every === "month") { const day = r.day === "first" ? "اول ماه" : r.day === "last" ? "آخر ماه" : r.day ? `روز ${fa(r.day)}` : "";
    return (n === 3 ? "فصلی" : n === 1 ? "هر ماه" : `هر ${fa(n)} ماه`) + (day ? " · " + day : ""); }
  if (r.every === "year") return "هر سال";
  return "";
}

// one custom field's value as text, by its template type
export function fieldValue(f, v) {
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return "—";
  switch (f.type) {
    case "amount": return `${faN(v)} ریال`;
    case "number": return faN(v);
    case "date": return fmtDate(+v, true);
    case "datetime": return when(+v);
    case "user": return personName(+v) || "—";
    case "multi": return (Array.isArray(v) ? v : [v]).join("، ");
    case "checkbox": case "toggle": return v ? "بله" : "خیر";
    case "rating": return `${fa(v)} از ${fa(f.max || 5)}`;
    default: return String(v);
  }
}
const LTR = new Set(["phone", "email", "url", "national_id"]);

export async function taskPrint(page, id) {
  const { task: t } = await api(`/api/tasks/${id}`);
  setTitle("چاپ وظیفه", `<button class="btn primary" id="doprint">${icon("print")}<span>چاپ</span></button><a class="btn ghost" href="#/task/${t.id}">بازگشت</a>`);
  const tf = t.template && Array.isArray(t.template.fields) ? t.template.fields : [], vals = t.fields || {};
  const fields = tf.length ? tf : Object.keys(vals).map(k => ({ key: k, label: k, type: "text" }));
  const items = t.checklist_items || [], comments = t.comment_list || [];
  const row = (k, v) => v ? `<tr><th>${k}</th><td>${v}</td></tr>` : "";
  page.innerHTML = `<div class="print-sheet tp-sheet">
    <header class="ps-head"><div><b>سام آرای افق</b><div>برگه‌ی وظیفه</div></div><div class="ps-no">شماره: ${fa(t.id)}<br>وضعیت: ${STATUS[t.status] || esc(t.status)}${t.overdue ? "<br>دارای تأخیر" : ""}</div></header>
    <h2 class="tp-title">${esc(t.title)}</h2>
    ${t.hidden_title ? '<p class="tp-note">این کار خصوصی است؛ فقط وضعیت، تاریخ‌ها و افراد آن نشان داده می‌شود.</p>' : ""}
    <table class="ps-meta">
      ${row("ثبت‌کننده", esc(t.created_by_name || personName(t.created_by)))}
      ${row("مسئول انجام", (t.assignees || []).map(a => esc(a.name)).join("، ") || "—")}
      ${row("ثبت", esc(when(t.created_at)))}
      ${row("مهلت", t.due_at ? esc(when(t.due_at)) : "بدون مهلت")}
      ${t.done_at ? row("انجام", esc(when(t.done_at))) : ""}
      ${row("تکرار", esc(repeatText(t.repeat)))}
      ${row("اهمیت", PRI[t.priority] ? PRI[t.priority] + (t.weight > 1 ? ` · وزن ${fa(t.weight)}` : "") : "")}
      ${row("دسته", t.category ? esc(t.category.name) : "")}
      ${row("برچسب‌ها", labelChips(t.labels))}
      ${row("پیشرفت", t.status === "done" ? "" : `${fa(t.progress || 0)}٪`)}
      ${t.template ? row("الگو", esc(t.template.name)) : ""}
    </table>
    <div class="ps-body tp-desc" id="tpdesc"></div>
    ${fields.length ? `<h3>اطلاعات وظیفه</h3><table class="ps-meta tp-fields">${fields.map(f => `<tr><th>${esc(f.label)}</th><td${LTR.has(f.type) ? ' dir="ltr"' : ""}>${esc(fieldValue(f, vals[f.key]))}</td></tr>`).join("")}</table>` : ""}
    ${items.length ? `<h3>چک‌لیست (${fa(items.filter(c => c.done).length)} از ${fa(items.length)})</h3><ul class="tp-check">${items.map(c => `<li class="${c.done ? "done" : ""}"><span class="tp-box" aria-hidden="true">${c.done ? "✓" : ""}</span>${esc(c.text)}</li>`).join("")}</ul>` : ""}
    ${(t.files || []).length ? `<p class="ps-files">پیوست‌ها: ${t.files.map(f => esc(f.name)).join("، ")}</p>` : ""}
    ${comments.length ? `<h3>گفتگو</h3><table class="ps-tl"><thead><tr><th>تاریخ</th><th>نام</th><th>متن</th></tr></thead><tbody>${comments.map(c => `<tr>
      <td>${esc(fmtDate(c.created_at, true))} ${esc(fmtTime(c.created_at))}</td><td>${esc(c.user_name)}</td><td class="tp-cm">${esc(c.body)}</td></tr>`).join("")}</tbody></table>` : ""}
    <footer class="ps-foot">چاپ: ${esc(fmtLong(Date.now()))}</footer></div>`;
  $("#tpdesc").textContent = t.hidden_title ? "" : (t.description || "");
  $("#doprint").onclick = () => print();
}
