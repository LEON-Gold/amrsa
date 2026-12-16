// Phase 3a (T3-5): the extra part of the new / edit task dialogs — labels, category, weight, private, repeat (+ quick
// «زوج» / «فرد» weeks), the repeat reminder, and a template's custom fields (16 types). API: engineering/API-3a.md.
import { api } from "../api.js";
import { esc, $, $$ } from "../ui.js";
import { fa, WEEKDAYS } from "../jalali.js";
import { state } from "../app.js";
import { labelChip } from "../labels.js";
import { dueHtml, dueField } from "../datefield.js";

export const loadMeta = async () => {
  const [l, c, t] = await Promise.all([api("/api/labels"), api("/api/categories"), api("/api/task-templates")]);
  return { labels: l.labels, categories: c.categories, templates: t.templates };
};
const EVERY = [["", "بی‌تکرار"], ["day", "روزانه"], ["week", "هفتگی"], ["month", "ماهانه"], ["quarter", "فصلی (هر ۳ ماه)"], ["year", "سالانه"]];
const UNIT = { day: "روز", week: "هفته", month: "ماه" }, MAXN = { day: 30, week: 4, month: 12 };
const WEEK = [6, 0, 1, 2, 3, 4, 5];   // Saturday first
const EVEN = [6, 1, 3], ODD = [0, 2, 4];   // «زوج»: Sat Mon Wed · «فرد»: Sun Tue Thu
const REMIND = [["", "یک بار"], ["60", "هر ساعت تا انجام"], ["180", "هر ۳ ساعت تا انجام"], ["1440", "هر روز تا انجام"], ["10080", "هر هفته تا انجام"]];
const latin = s => String(s ?? "").replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x06F0).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x0660);
const opt = (v, t, cur) => `<option value="${esc(v)}"${String(v) === String(cur ?? "") ? " selected" : ""}>${esc(t)}</option>`;

// one custom field's input
function fieldHtml(f, v) {
  const id = "cf-" + f.key, req = f.required ? ' <span class="req">*</span>' : "", lab = `<label class="f" for="${id}">${esc(f.label)}${req}</label>`;
  const inp = (type, extra = "") => `${lab}<input class="in" id="${id}" data-fk="${esc(f.key)}" type="${type}" value="${esc(v ?? "")}" ${extra}>`;
  switch (f.type) {
    case "textarea": return `${lab}<textarea class="in" id="${id}" data-fk="${esc(f.key)}" rows="3" maxlength="5000">${esc(v ?? "")}</textarea>`;
    case "number": return inp("text", 'inputmode="decimal" dir="ltr"');
    case "amount": return inp("text", 'inputmode="numeric" dir="ltr" placeholder="ریال"');
    case "phone": return inp("tel", 'dir="ltr" placeholder="09…"');
    case "email": return inp("email", 'dir="ltr"');
    case "url": return inp("url", 'dir="ltr" placeholder="https://"');
    case "national_id": return inp("text", 'inputmode="numeric" dir="ltr" maxlength="10"');
    case "date": case "datetime": return `<label class="f">${esc(f.label)}${req}</label>${dueHtml("cf_" + f.key, v ?? null)}`;
    // a value that is no longer offered (a person left, an option was removed) stays shown and kept
    case "user": return `${lab}<select class="in" id="${id}" data-fk="${esc(f.key)}">${opt("", "—", v)}${state.people.map(p => opt(p.id, p.name, v)).join("")}${v != null && v !== "" && !state.people.some(p => p.id === +v) ? opt(v, "(غیرفعال)", v) : ""}</select>`;
    case "choice": return `${lab}<select class="in" id="${id}" data-fk="${esc(f.key)}">${opt("", "—", v)}${[...f.options, ...(v && !f.options.includes(v) ? [v] : [])].map(o => opt(o, o, v)).join("")}</select>`;
    case "multi": return `<label class="f">${esc(f.label)}${req}</label><div class="chips" role="group" data-fk="${esc(f.key)}">${[...new Set([...f.options, ...(v || [])])].map(o => `<button type="button" class="chip ${(v || []).includes(o) ? "on" : ""}" data-o="${esc(o)}">${esc(o)}</button>`).join("")}</div>`;
    case "checkbox": case "toggle": return `<label class="chk"><input type="checkbox" id="${id}" data-fk="${esc(f.key)}" ${v ? "checked" : ""}> ${esc(f.label)}${req}</label>`;
    case "rating": return `${lab}<select class="in" id="${id}" data-fk="${esc(f.key)}">${opt("", "—", v)}${Array.from({ length: f.max || 5 }, (_, i) => opt(i + 1, "★".repeat(i + 1) + " " + fa(i + 1), v)).join("")}</select>`;
    default: return inp("text", 'maxlength="300"');
  }
}

// the section's HTML; t = the task being edited (or {} / { due_at } for a new one)
export function metaHtml(meta, t = {}) {
  const r = t.repeat || null, kind = r ? (r.every === "month" && r.n === 3 ? "quarter" : r.every) : "";
  const has = (t.labels || []).map(l => l.id), tpls = [...meta.templates];
  if (t.template && !tpls.some(x => x.id === t.template.id)) tpls.push(t.template);   // a deleted template stays on its old tasks
  const open = has.length || t.category || (t.weight && t.weight !== 1) || t.private || r || t.remind_every || t.template;
  return `<details class="tf-more"${open ? " open" : ""}><summary>برچسب، دسته، تکرار، فیلدها…</summary>
    <label class="f">برچسب‌ها</label>
    <div class="chips tf-labels" role="group" aria-label="برچسب‌ها">${meta.labels.map(l => `<button type="button" class="chip tf-lb ${has.includes(l.id) ? "on" : ""}" data-lb="${l.id}">${labelChip(l)}</button>`).join("")
      || '<span class="dim">برچسبی نیست؛ از «برچسب‌ها و الگوها» بساز</span>'}</div>
    <div class="row"><div class="grow"><label class="f" for="tf-cat">دسته</label><select class="in" id="tf-cat">${opt("", "بدون دسته", t.category?.id)}${meta.categories.map(c => opt(c.id, c.name, t.category?.id)).join("")}</select></div>
      <div class="grow"><label class="f" for="tf-w">وزن (۱ تا ۱۰)</label><select class="in" id="tf-w">${Array.from({ length: 10 }, (_, i) => opt(i + 1, fa(i + 1), t.weight || 1)).join("")}</select></div></div>
    <label class="chk"><input type="checkbox" id="tf-priv" ${t.private ? "checked" : ""}> خصوصی — دیگران فقط «کار خصوصی» می‌بینند</label>
    <div class="row"><div class="grow"><label class="f" for="tf-rep">تکرار</label><select class="in" id="tf-rep">${EVERY.map(([v, n]) => opt(v, n, kind)).join("")}</select></div>
      <div class="grow tf-n"><label class="f" for="tf-n">هر چند</label><select class="in" id="tf-n"></select></div></div>
    <div class="tf-week"><div class="chips" role="group" aria-label="روزهای هفته">${WEEK.map(d => `<button type="button" class="chip ${r?.days?.includes(d) ? "on" : ""}" data-wd="${d}">${WEEKDAYS[d]}</button>`).join("")}</div>
      <div class="row"><button type="button" class="btn ghost small" data-set="even">روزهای زوج</button><button type="button" class="btn ghost small" data-set="odd">روزهای فرد</button></div></div>
    <div class="tf-mday"><label class="f" for="tf-md">روز ماه</label><select class="in" id="tf-md">${opt("first", "اول ماه", r?.day)}${Array.from({ length: 31 }, (_, i) => opt(i + 1, fa(i + 1), r?.day)).join("")}${opt("last", "آخر ماه", r?.day)}</select></div>
    <label class="f" for="tf-re">یادآوری تکراری</label><select class="in" id="tf-re">${REMIND.map(([v, n]) => opt(v, n, t.remind_every ?? "")).join("")}</select>
    <label class="f" for="tf-tpl">الگو و فیلدهای سفارشی</label><select class="in" id="tf-tpl">${opt("", "بدون الگو", t.template?.id)}${tpls.map(x => opt(x.id, x.name, t.template?.id)).join("")}</select>
    <div class="tf-fields"></div></details>`;
}

// wire it; returns get() → { body } | { error }
export function wireMeta(d, meta, t = {}) {
  const rep = $("#tf-rep", d), n = $("#tf-n", d), tplSel = $("#tf-tpl", d), box = $(".tf-fields", d);
  const tpls = [...meta.templates, ...(t.template && !meta.templates.some(x => x.id === t.template.id) ? [t.template] : [])];
  let dates = {};
  $$(".tf-lb", d).forEach(c => c.addEventListener("click", () => c.classList.toggle("on")));
  $$("[data-wd]", d).forEach(c => c.addEventListener("click", () => c.classList.toggle("on")));
  $$("[data-set]", d).forEach(b => b.addEventListener("click", () => { const set = b.dataset.set === "even" ? EVEN : ODD; $$("[data-wd]", d).forEach(c => c.classList.toggle("on", set.includes(+c.dataset.wd))); }));
  const shape = () => {
    const k = rep.value, unit = UNIT[k];
    $(".tf-n", d).hidden = !unit; $(".tf-week", d).hidden = k !== "week"; $(".tf-mday", d).hidden = k !== "month" && k !== "quarter";
    if (unit) { const cur = +n.value || (t.repeat?.every === k ? t.repeat.n : 1);
      n.innerHTML = Array.from({ length: MAXN[k] }, (_, i) => opt(i + 1, i === 0 ? "هر " + unit : `هر ${fa(i + 1)} ${unit}`, Math.min(cur, MAXN[k]))).join(""); }
  };
  rep.addEventListener("change", shape); shape();
  const draw = () => {
    const tp = tpls.find(x => x.id === +tplSel.value), vals = tp && t.template?.id === tp.id ? t.fields || {} : {};
    box.innerHTML = tp ? tp.fields.map(f => `<div class="tf-f">${fieldHtml(f, vals[f.key])}</div>`).join("") : "";
    dates = {}; for (const f of tp?.fields || []) if (f.type === "date" || f.type === "datetime") dates[f.key] = dueField(box, "cf_" + f.key, vals[f.key] ?? null);
    $$(".chips[data-fk] .chip", box).forEach(c => c.addEventListener("click", () => c.classList.toggle("on")));
  };
  tplSel.addEventListener("change", draw); draw();

  return due => {
    const k = rep.value; let repeat = null;
    if (k === "day") repeat = { every: "day", n: +n.value };
    else if (k === "week") { const days = $$("[data-wd].on", d).map(c => +c.dataset.wd); if (!days.length) return { error: "روزهای تکرار هفتگی را انتخاب کن" }; repeat = { every: "week", n: +n.value, days }; }
    else if (k === "month" || k === "quarter") { const v = $("#tf-md", d).value; repeat = { every: "month", n: k === "quarter" ? 3 : +n.value, day: /^\d+$/.test(v) ? +v : v }; }
    else if (k === "year") repeat = { every: "year", n: 1 };
    if (repeat && !due) return { error: "کار تکراری مهلت می‌خواهد؛ اول مهلت را بگذار" };
    const tp = tpls.find(x => x.id === +tplSel.value), fields = {};
    for (const f of tp?.fields || []) {
      const el = box.querySelector(`[data-fk="${CSS.escape(f.key)}"]`); let v;
      if (f.type === "date" || f.type === "datetime") v = dates[f.key]?.() ?? null;
      else if (f.type === "multi") v = $$(".chip.on", el).map(c => c.dataset.o);
      else if (f.type === "checkbox" || f.type === "toggle") v = el.checked;
      else if (["user", "rating"].includes(f.type)) v = el.value ? +el.value : null;
      else if (f.type === "number" || f.type === "amount") { const s = latin(el.value).replace(/[,٬\s]/g, "").replace("٫", "."); v = s === "" ? null : Number(s); if (Number.isNaN(v)) return { error: `«${f.label}» باید عدد باشد` }; }
      else v = el.value;
      if (f.required && (v == null || v === "" || (Array.isArray(v) && !v.length) || v === false)) return { error: `«${f.label}» را پر کن` };
      if (v != null && v !== "" && !(Array.isArray(v) && !v.length) && !(v === false && !f.required)) fields[f.key] = v;
    }
    return { body: { labels: $$(".tf-lb.on", d).map(c => +c.dataset.lb), category_id: $("#tf-cat", d).value ? +$("#tf-cat", d).value : null, weight: +$("#tf-w", d).value,
      private: $("#tf-priv", d).checked, repeat, remind_every: $("#tf-re", d).value ? +$("#tf-re", d).value : null,
      ...(tp ? { template_id: tp.id, fields } : { template_id: null, fields: {} }) } };
  };
}

// a server error about one custom field → a sentence that names it
export function fieldError(x, meta) {
  const key = x.data?.field; if (!key) return x.message;
  const f = meta.templates.flatMap(t => t.fields).find(f => f.key === key), name = f ? `«${f.label}»` : "یک فیلد";
  return x.code === "field_required" ? `${name} را پر کن` : `${name} درست نیست`;
}

// ---- Phase 3b (T3b-7): a task's project, its list (kanban column) and its start date (the gantt bar's start). API: engineering/API-3b.md
// my active projects, for the dialog's select (the ones I may add tasks to: member or CEO)
export const loadProjects = () => api("/api/projects?status=all").then(r => r.projects).catch(() => []);
const startHtml = v => dueHtml("start", v).replace('data-k="none">بدون مهلت<', 'data-k="none">بی‌تاریخ<');
// t = the task (or { project, list_id, start_at } for a new one); fixed = the project can't be changed here (opened from a project page)
export function projectHtml(projects, t = {}, { fixed = false } = {}) {
  const cur = t.project?.id ?? null, list = [...projects];
  if (t.project && !list.some(p => p.id === cur)) list.push({ id: cur, name: t.project.name });   // archived, or not shown in the list
  if (!list.length && !cur) return '<div class="tf-proj" hidden></div>';
  return `<div class="tf-proj"><div class="row"><div class="grow"><label class="f" for="tf-pj">پروژه</label>
      <select class="in" id="tf-pj"${fixed ? " disabled" : ""}>${opt("", "بدون پروژه", cur)}${list.map(p => opt(p.id, p.name, cur)).join("")}</select></div>
    <div class="grow tf-list"><label class="f" for="tf-pl">ستون</label><select class="in" id="tf-pl"></select></div></div>
    <label class="f">شروع (برای گانت)</label>${startHtml(t.start_at ?? null)}</div>`;
}
// wire it; returns get() → { project_id, list_id, start_at } (only what this task may send; nothing when there is no project select)
export function wireProject(d, t = {}) {
  const box = $(".tf-proj", d); if (!box || box.hidden) return () => ({});
  const pj = $("#tf-pj", d), pl = $("#tf-pl", d), getStart = dueField(d, "start", t.start_at ?? null), lists = new Map();
  const fill = async () => {
    const pid = +pj.value || null; $(".tf-list", d).hidden = !pid; if (!pid) return;
    if (!lists.has(pid)) lists.set(pid, await api(`/api/projects/${pid}`).then(r => r.project.lists).catch(() => []));
    const ls = lists.get(pid), want = pid === (t.project?.id ?? null) ? t.list_id : null;
    pl.innerHTML = ls.map(l => opt(l.id, l.name, want ?? ls[0]?.id)).join("");
  };
  pj.addEventListener("change", fill); fill();
  return () => {
    // B-77: saved before the lists arrived (quick «+» on a column) → the preset list, not the first one
    const project_id = +pj.value || null, start_at = getStart();
    const list_id = !project_id ? null : +pl.value || (project_id === (t.project?.id ?? null) ? t.list_id ?? null : null);
    return { project_id, ...(project_id && list_id ? { list_id } : {}), start_at };
  };
}
