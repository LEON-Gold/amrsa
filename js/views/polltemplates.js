// «تنظیمات نظرسنجی‌ها» (phase 3c, T3c-13, #/settings/polls): company-wide poll templates (API-3c «Templates»).
// Everyone sees and adds; edit and delete only the maker, the CEO or an admin (the server checks too: 403 not_allowed).
// Live: app.js redraws this page on `meta {kind:"poll_templates"}`. Everything from the server is text: escaped.
import { api } from "../api.js";
import { esc, $, $$, icon, toast, dialog, confirmBox } from "../ui.js";
import { fa } from "../jalali.js";
import { state, setTitle, personName } from "../app.js";

const MIN = 2, MAX = 10, LIMIT = 100;   // 2..10 options, at most 100 templates
const me = () => state.me || {};
const canEdit = t => me().role === "ceo" || !!me().is_admin || (t.created_by != null && t.created_by === me().id);

export async function pollTemplatesView(page) {
  setTitle("نظرسنجی‌ها", `<button class="btn primary small" id="pt-new">${icon("plus")}<span>الگوی تازه</span></button>`);
  const { templates } = await api("/api/poll-templates");
  const again = () => pollTemplatesView(page);
  page.innerHTML = `<div class="ca-pt">
    <section class="card"><div class="card-h"><h2>الگوهای نظرسنجی</h2><span class="dim">${fa(templates.length)} الگو</span></div>
      <div class="card-b">${templates.length ? `<ul class="tm-list">${templates.map(t => `<li><div class="grow"><b>${esc(t.name)}</b>
          <div class="dim">${esc(t.question)}</div>
          <div class="ca-pt-meta"><span class="pill">${fa((t.options || []).length)} گزینه</span>${t.multi ? '<span class="pill">چندگزینه‌ای</span>' : ""}${t.anonymous ? '<span class="pill">بی‌نام</span>' : ""}${t.created_by ? `<span class="dim">${esc(personName(t.created_by))}</span>` : ""}</div></div>
        ${canEdit(t) ? `<button class="btn small ghost" data-e="${t.id}">ویرایش</button><button class="btn small ghost danger" data-d="${t.id}" aria-label="حذف ${esc(t.name)}">${icon("x")}</button>` : ""}</li>`).join("")}</ul>`
        : '<p class="empty">هنوز الگویی نیست. نظرسنجی‌هایی را که زیاد می‌پرسی (مثلاً «زمان جلسه‌ی هفتگی») اینجا الگو کن تا در گفتگو با یک انتخاب آماده شوند.</p>'}</div></section></div>`;
  $("#pt-new").addEventListener("click", () => {
    if (templates.length >= LIMIT) { toast(`حداکثر ${fa(LIMIT)} الگو`); return; }
    editTemplate(null, again);
  });
  $$("[data-e]", page).forEach(b => b.addEventListener("click", () => editTemplate(templates.find(t => t.id === +b.dataset.e), again)));
  $$("[data-d]", page).forEach(b => b.addEventListener("click", async () => {
    const t = templates.find(x => x.id === +b.dataset.d);
    if (!await confirmBox("حذف الگو", `الگوی «${t.name}» حذف شود؟ نظرسنجی‌هایی که با آن ساخته شده‌اند می‌مانند.`, "حذف")) return;
    try { await api(`/api/poll-templates/${t.id}`, { method: "DELETE" }); toast("حذف شد"); again(); } catch (x) { toast(x.message); }
  }));
}

const optRow = (v = "") => `<div class="row ca-opt"><input class="in grow" name="opt" maxlength="100" value="${esc(v)}" placeholder="گزینه" aria-label="گزینه"><button type="button" class="btn ghost small" data-rmopt aria-label="حذف گزینه">${icon("x")}</button></div>`;

function editTemplate(t, after) {
  const opts = t?.options?.length ? t.options : ["", ""];
  dialog({ title: t ? "ویرایش الگو" : "الگوی تازه", ok: "ذخیره",
    body: `<label class="f" for="pt-n">نام الگو</label><input class="in" id="pt-n" name="name" maxlength="60" value="${esc(t?.name || "")}" placeholder="مثلاً: زمان جلسه">
      <label class="f" for="pt-q">پرسش</label><textarea class="in ca-q" id="pt-q" name="question" maxlength="300" rows="2">${esc(t?.question || "")}</textarea>
      <label class="f">گزینه‌ها (${fa(MIN)} تا ${fa(MAX)})</label><div class="ca-opts">${opts.map(optRow).join("")}</div>
      <button type="button" class="btn ghost small" data-addopt>${icon("plus")}<span>گزینه‌ی دیگر</span></button>
      <label class="check"><input type="checkbox" name="multi"${t?.multi ? " checked" : ""}> چند گزینه‌ای (هر نفر چند گزینه را انتخاب کند)</label>
      <label class="check"><input type="checkbox" name="anonymous"${t?.anonymous ? " checked" : ""}> بی‌نام (کسی نمی‌بیند چه کسی به چه رأی داد)</label>`,
    onOpen: d => {
      const box = $(".ca-opts", d), add = $("[data-addopt]", d);
      const sync = () => { const n = $$('[name="opt"]', box).length; add.hidden = n >= MAX; $$("[data-rmopt]", box).forEach(b => { b.disabled = n <= MIN; }); };
      box.addEventListener("click", e => { const b = e.target.closest("[data-rmopt]"); if (b && $$('[name="opt"]', box).length > MIN) { b.closest(".ca-opt").remove(); sync(); } });
      add.addEventListener("click", () => { box.insertAdjacentHTML("beforeend", optRow()); sync(); $$('[name="opt"]', box).at(-1).focus(); });
      sync();
    },
    onOk: async f => {
      const name = f.name.value.trim(), question = f.question.value.trim();
      const options = $$('[name="opt"]', f).map(x => x.value.trim()).filter(Boolean);
      if (!name) return "نام الگو را بنویس";
      if (!question) return "پرسش را بنویس";
      if (options.length < MIN) return `دست‌کم ${fa(MIN)} گزینه بنویس`;
      if (new Set(options).size !== options.length) return "گزینه‌ی تکراری هست";
      const body = { name, question, options, multi: f.multi.checked, anonymous: f.anonymous.checked };
      await api(t ? `/api/poll-templates/${t.id}` : "/api/poll-templates", { method: t ? "PATCH" : "POST", body });
      toast("ذخیره شد"); after();
    } });
}
