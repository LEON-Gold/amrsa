// «تنظیمات وظایف» (phase 3a, T3-8): labels (name + colour), categories (name + order) and task templates with a field
// builder. Everyone sees the lists; edit buttons follow API-3a: labels by their creator, the CEO or an admin; categories
// and templates by the CEO, a manager or an admin. Everything from the server is text: escaped.
import { api } from "../api.js";
import { esc, $, $$, icon, toast, dialog, confirmBox } from "../ui.js";
import { fa } from "../jalali.js";
import { state, setTitle } from "../app.js";
import { COLORS, COLOR_NAMES, labelChip, colorOf } from "../labels.js";

export const FIELD_TYPES = [["text", "متن کوتاه"], ["textarea", "متن بلند"], ["number", "عدد"], ["amount", "مبلغ (ریال)"], ["datetime", "تاریخ و ساعت"], ["date", "تاریخ"],
  ["user", "یک همکار"], ["choice", "یک گزینه"], ["multi", "چند گزینه"], ["checkbox", "تیک"], ["toggle", "روشن / خاموش"], ["rating", "امتیاز"],
  ["phone", "تلفن"], ["email", "ایمیل"], ["url", "نشانی وب"], ["national_id", "کد ملی"]];
const TYPE_NAME = Object.fromEntries(FIELD_TYPES);
const KEY_RX = /^[a-z0-9_]{1,30}$/;

const me = () => state.me || {};
const boss = () => me().role === "ceo" || me().role === "manager" || !!me().is_admin;
const canLabel = l => me().role === "ceo" || !!me().is_admin || (l && l.created_by != null && l.created_by === me().id);

const colorPick = cur => `<div class="lb-pick" role="radiogroup" aria-label="رنگ">${COLORS.map(c => `<label class="lb-sw lb-${c}"><input type="radio" name="color" value="${c}"${c === colorOf(cur) ? " checked" : ""}><span>${COLOR_NAMES[c]}</span></label>`).join("")}</div>`;

export async function taskMetaView(page) {
  setTitle("تنظیمات وظایف");
  const [{ labels }, { categories }, { templates }] = await Promise.all([api("/api/labels"), api("/api/categories"), api("/api/task-templates")]);
  const cats = categories.slice().sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0) || a.id - b.id);
  const again = () => taskMetaView(page);
  page.innerHTML = `<div class="tm">
    <section class="card"><div class="card-h"><h2>برچسب‌ها</h2><button class="btn small" id="tm-nl">${icon("plus")}<span>برچسب تازه</span></button></div>
      <div class="card-b">${labels.length ? `<ul class="tm-list">${labels.map(l => `<li><span class="grow">${labelChip(l)}</span><span class="dim">${fa(l.count || 0)} وظیفه</span>
        ${canLabel(l) ? `<button class="btn small ghost" data-el="${l.id}">ویرایش</button><button class="btn small ghost danger" data-dl="${l.id}" aria-label="حذف ${esc(l.name)}">${icon("x")}</button>` : ""}</li>`).join("")}</ul>`
        : '<p class="empty">هنوز برچسبی نیست. با برچسب، کارها را رنگی دسته کن (مثلاً «مشتری مهم»).</p>'}</div></section>

    <section class="card"><div class="card-h"><h2>دسته‌ها</h2>${boss() ? `<button class="btn small" id="tm-nc">${icon("plus")}<span>دسته‌ی تازه</span></button>` : ""}</div>
      <div class="card-b">${cats.length ? `<ul class="tm-list">${cats.map((c, i) => `<li><b class="grow">${esc(c.name)}</b><span class="dim">${fa(c.count || 0)} وظیفه</span>
        ${boss() ? `<button class="btn small ghost" data-up="${c.id}" aria-label="بالاتر"${i ? "" : " disabled"}>↑</button><button class="btn small ghost" data-down="${c.id}" aria-label="پایین‌تر"${i < cats.length - 1 ? "" : " disabled"}>↓</button>
          <button class="btn small ghost" data-ec="${c.id}">ویرایش</button><button class="btn small ghost danger" data-dc="${c.id}" aria-label="حذف ${esc(c.name)}">${icon("x")}</button>` : ""}</li>`).join("")}</ul>`
        : '<p class="empty">هنوز دسته‌ای نیست.</p>'}</div></section>

    <section class="card"><div class="card-h"><h2>الگوهای وظیفه</h2>${boss() ? `<button class="btn small" id="tm-nt">${icon("plus")}<span>الگوی تازه</span></button>` : ""}</div>
      <div class="card-b">${templates.length ? `<ul class="tm-list">${templates.map(t => `<li><div class="grow"><b>${esc(t.name)}</b><div class="dim">${fa((t.fields || []).length)} فیلد${(t.fields || []).length ? ": " + t.fields.slice(0, 4).map(f => esc(f.label)).join("، ") + (t.fields.length > 4 ? "…" : "") : ""}</div></div>
        ${boss() ? `<button class="btn small ghost" data-et="${t.id}">ویرایش</button><button class="btn small ghost danger" data-dt="${t.id}" aria-label="حذف ${esc(t.name)}">${icon("x")}</button>` : ""}</li>`).join("")}</ul>`
        : '<p class="empty">هنوز الگویی نیست. الگو برای کارهای تکراری است: عنوان و شرح آماده و فیلدهایی که باید پر شوند.</p>'}</div></section>
  </div>`;

  // labels
  const labelDlg = l => dialog({ title: l ? "ویرایش برچسب" : "برچسب تازه", ok: "ذخیره",
    body: `<label class="f">نام</label><input class="in" name="name" maxlength="40" required value="${esc(l ? l.name : "")}"><label class="f">رنگ</label>${colorPick(l && l.color)}`,
    onOk: async f => { const name = f.name.value.trim(); if (!name) return "نام برچسب را بنویس";
      await api(l ? `/api/labels/${l.id}` : "/api/labels", { method: l ? "PATCH" : "POST", body: { name, color: f.color.value } }); toast("ذخیره شد"); again(); } });
  $("#tm-nl", page).onclick = () => labelDlg(null);
  $$("[data-el]", page).forEach(b => b.onclick = () => labelDlg(labels.find(x => x.id === +b.dataset.el)));
  $$("[data-dl]", page).forEach(b => b.onclick = async () => { const l = labels.find(x => x.id === +b.dataset.dl);
    if (await confirmBox("حذف برچسب", `برچسب «${l.name}» از همه‌ی وظیفه‌ها برداشته می‌شود.`, "حذف")) { await api(`/api/labels/${l.id}`, { method: "DELETE" }); toast("حذف شد"); again(); } });

  // categories
  const catDlg = c => dialog({ title: c ? "ویرایش دسته" : "دسته‌ی تازه", ok: "ذخیره",
    body: `<label class="f">نام</label><input class="in" name="name" maxlength="60" required value="${esc(c ? c.name : "")}">`,
    onOk: async f => { const name = f.name.value.trim(); if (!name) return "نام دسته را بنویس";
      await api(c ? `/api/categories/${c.id}` : "/api/categories", { method: c ? "PATCH" : "POST", body: c ? { name } : { name, pos: cats.length ? Math.max(...cats.map(x => x.pos ?? 0)) + 1 : 0 } }); toast("ذخیره شد"); again(); } });
  const nc = $("#tm-nc", page); if (nc) nc.onclick = () => catDlg(null);
  $$("[data-ec]", page).forEach(b => b.onclick = () => catDlg(cats.find(x => x.id === +b.dataset.ec)));
  $$("[data-dc]", page).forEach(b => b.onclick = async () => { const c = cats.find(x => x.id === +b.dataset.dc);
    if (await confirmBox("حذف دسته", `دسته‌ی «${c.name}» حذف می‌شود و وظیفه‌هایش بدون دسته می‌مانند.`, "حذف")) { await api(`/api/categories/${c.id}`, { method: "DELETE" }); toast("حذف شد"); again(); } });
  const move = async (id, d) => { const i = cats.findIndex(x => x.id === id), j = i + d; if (j < 0 || j >= cats.length) return;
    const order = cats.slice(); [order[i], order[j]] = [order[j], order[i]];
    // renumber the whole list 0..n-1, sending only the rows whose place changed
    for (const [k, c] of order.entries()) if ((c.pos ?? 0) !== k) await api(`/api/categories/${c.id}`, { method: "PATCH", body: { pos: k } });
    again(); };
  $$("[data-up]", page).forEach(b => b.onclick = () => move(+b.dataset.up, -1));
  $$("[data-down]", page).forEach(b => b.onclick = () => move(+b.dataset.down, 1));

  // templates
  const nt = $("#tm-nt", page); if (nt) nt.onclick = () => templateDialog(null, again);
  $$("[data-et]", page).forEach(b => b.onclick = () => templateDialog(templates.find(x => x.id === +b.dataset.et), again));
  $$("[data-dt]", page).forEach(b => b.onclick = async () => { const t = templates.find(x => x.id === +b.dataset.dt);
    if (await confirmBox("حذف الگو", `الگوی «${t.name}» حذف می‌شود. وظیفه‌هایی که با آن ساخته شده‌اند می‌مانند.`, "حذف")) { await api(`/api/task-templates/${t.id}`, { method: "DELETE" }); toast("حذف شد"); again(); } });
}

// ---------- the template builder ----------
const fieldRow = (f = {}) => `<fieldset class="tm-field">
  <div class="row"><div class="grow"><label class="f">برچسب فیلد</label><input class="in" data-k="label" maxlength="60" value="${esc(f.label || "")}" placeholder="مثلاً: مبلغ قرارداد"></div>
    <div class="grow"><label class="f">کلید (انگلیسی)</label><input class="in" data-k="key" dir="ltr" maxlength="30" autocapitalize="off" spellcheck="false" value="${esc(f.key || "")}" placeholder="amount"></div></div>
  <div class="row"><div class="grow"><label class="f">نوع</label><select class="in" data-k="type">${FIELD_TYPES.map(([k, n]) => `<option value="${k}"${k === (f.type || "text") ? " selected" : ""}>${n}</option>`).join("")}</select></div>
    <label class="check tm-req"><input type="checkbox" data-k="required"${f.required ? " checked" : ""}> لازم</label></div>
  <div class="tm-opts"><label class="f">گزینه‌ها (هر کدام در یک خط)</label><textarea class="in" data-k="options" rows="3">${esc((f.options || []).join("\n"))}</textarea></div>
  <div class="tm-max"><label class="f">بیشترین امتیاز</label><select class="in" data-k="max">${[3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option value="${n}"${n === (f.max || 5) ? " selected" : ""}>${fa(n)}</option>`).join("")}</select></div>
  <div class="row tm-fact"><button type="button" class="btn small ghost" data-fup aria-label="بالاتر">↑</button><button type="button" class="btn small ghost" data-fdown aria-label="پایین‌تر">↓</button>
    <span class="grow"></span><button type="button" class="btn small ghost danger" data-frm>حذف فیلد</button></div></fieldset>`;

// reads the builder; returns {fields} or {error}
export function readFields(box) {
  const out = [], seen = new Set();
  for (const [i, fs] of $$(".tm-field", box).entries()) {
    const v = k => fs.querySelector(`[data-k="${k}"]`), n = fa(i + 1);
    const label = v("label").value.trim(), key = v("key").value.trim(), type = v("type").value;
    if (!label) return { error: `برچسب فیلد ${n} را بنویس` };
    if (!KEY_RX.test(key)) return { error: `کلید فیلد ${n} فقط حروف کوچک انگلیسی، عدد و _ (تا ۳۰ حرف)` };
    if (seen.has(key)) return { error: `کلید «${key}» تکراری است` }; seen.add(key);
    const f = { key, label, type, required: v("required").checked };
    if (type === "choice" || type === "multi") { f.options = [...new Set(v("options").value.split("\n").map(s => s.trim()).filter(Boolean))];
      if (f.options.length < 2) return { error: `فیلد «${label}» دست‌کم دو گزینه می‌خواهد` }; }
    if (type === "rating") f.max = +v("max").value;
    out.push(f);
  }
  if (out.length > 30) return { error: "حداکثر ۳۰ فیلد" };
  return { fields: out };
}

function templateDialog(t, done) {
  dialog({ title: t ? "ویرایش الگو" : "الگوی تازه", ok: "ذخیره",
    body: `<label class="f">نام الگو</label><input class="in" name="name" maxlength="80" required value="${esc(t ? t.name : "")}" placeholder="مثلاً: پیگیری قرارداد پخش">
      <label class="f">عنوان پیش‌فرض وظیفه</label><input class="in" name="title" maxlength="200" value="${esc(t ? t.title || "" : "")}">
      <label class="f">شرح پیش‌فرض</label><textarea class="in" name="description" rows="3">${esc(t ? t.description || "" : "")}</textarea>
      <div class="card-h tm-fh"><h2>فیلدها</h2><span class="dim" id="tm-fn"></span></div>
      <div id="tm-fields">${(t ? t.fields || [] : []).map(fieldRow).join("")}</div>
      <button type="button" class="btn small" id="tm-af">${icon("plus")}<span>افزودن فیلد</span></button>`,
    onOpen: d => {
      const box = $("#tm-fields", d), count = () => { $("#tm-fn", d).textContent = fa($$(".tm-field", box).length) + " از ۳۰"; $("#tm-af", d).disabled = $$(".tm-field", box).length >= 30; };
      const show = fs => { const ty = fs.querySelector('[data-k="type"]').value; fs.querySelector(".tm-opts").hidden = ty !== "choice" && ty !== "multi"; fs.querySelector(".tm-max").hidden = ty !== "rating"; };
      $$(".tm-field", box).forEach(show); count();
      $("#tm-af", d).onclick = () => { box.insertAdjacentHTML("beforeend", fieldRow()); const fs = box.lastElementChild; show(fs); count(); fs.querySelector('[data-k="label"]').focus(); };
      box.addEventListener("change", e => { if (e.target.dataset.k === "type") show(e.target.closest(".tm-field")); });
      box.addEventListener("click", e => { const fs = e.target.closest(".tm-field"); if (!fs) return;
        if (e.target.closest("[data-frm]")) { fs.remove(); count(); }
        else if (e.target.closest("[data-fup]") && fs.previousElementSibling) fs.previousElementSibling.before(fs);
        else if (e.target.closest("[data-fdown]") && fs.nextElementSibling) fs.nextElementSibling.after(fs); });
    },
    onOk: async (f, d) => { const name = f.name.value.trim(); if (!name) return "نام الگو را بنویس";
      const r = readFields($("#tm-fields", d)); if (r.error) return r.error;
      await api(t ? `/api/task-templates/${t.id}` : "/api/task-templates", { method: t ? "PATCH" : "POST", body: { name, title: f.title.value.trim(), description: f.description.value, fields: r.fields } });
      toast("الگو ذخیره شد"); done(); } });
}
