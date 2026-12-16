import { COLORS, checkFields } from "../taskrules.js";
import { db, fail, int, next, on, str } from "./core.js";
import { dropRefs, pTold } from "./projects.js";
import { hidden, told, visible } from "./tasks.js";

// ---- 3a: labels, categories, task templates (server/taskmeta.mjs) ----
const lead = me => me.role === "ceo" || me.role === "manager" || !!me.is_admin;
const mayLead = me => { if (!lead(me)) fail(403, "not_allowed"); };
const mayLabel = (me, l) => { if (l.created_by !== me.id && me.role !== "ceo" && !me.is_admin) fail(403, "not_allowed"); };
const colorOf = v => { if (!COLORS.includes(v)) fail(400, "bad_color"); return v; };
const labelOf = id => db.labels.find(l => l.id === id) || fail(404, "no_label");
const catOf = id => db.categories.find(c => c.id === id) || fail(404, "no_category");
const tplOf = id => db.templates.find(t => t.id === id && !t.deleted_at) || fail(404, "no_template");
const tplOut = t => ({ id: t.id, name: t.name, title: t.title, description: t.description, fields: t.fields });
const alive = id => !db.tasks.find(t => t.id === id)?.deleted_at;
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id);
const seen = (me, id) => { const t = db.tasks.find(x => x.id === id); return visible(me, t) && !hidden(me, t); };

const tplText = (v, max) => typeof v === "string" ? v.trim().slice(0, max) : fail(400, "bad_template");

export function routes() {
  on("GET", "/api/labels", ({ me }) => ({ labels: [...db.labels].sort(byName).map(l => ({ id: l.id, name: l.name, color: l.color, created_by: l.created_by,
    count: db.taskLabels.filter(x => x.label_id === l.id && seen(me, x.task_id)).length })) }));
  on("POST", "/api/labels", ({ me, body: b }) => { const name = str(b.name, 40, "bad_label"), color = colorOf(b.color ?? "gray");
    if (db.labels.length >= 200) fail(400, "too_many"); if (!lead(me) && db.labels.filter(l => l.created_by === me.id).length >= 30) fail(400, "too_many"); if (db.labels.some(l => l.name === name)) fail(409, "label_exists");
    const l = { id: Math.max(0, ...db.labels.map(x => x.id)) + 1, name, color, created_by: me.id, created_at: Date.now() }; db.labels.push(l); told("labels");
    return [201, { label: { id: l.id, name, color, created_by: me.id, count: 0 } }]; });
  on("PATCH", "/api/labels/:id", ({ me, body: b, p }) => { const l = labelOf(int(p.id)); mayLabel(me, l);
    const name = b.name !== undefined ? str(b.name, 40, "bad_label") : l.name, color = b.color !== undefined ? colorOf(b.color) : l.color;
    if (name !== l.name && db.labels.some(x => x.name === name && x.id !== l.id)) fail(409, "label_exists");
    Object.assign(l, { name, color }); told("labels"); return { label: { id: l.id, name, color, created_by: l.created_by } }; });
  on("DELETE", "/api/labels/:id", ({ me, p }) => { const l = labelOf(int(p.id)); mayLabel(me, l);
    db.taskLabels = db.taskLabels.filter(x => x.label_id !== l.id); db.labels = db.labels.filter(x => x.id !== l.id); for (const pid of dropRefs("label", l.id)) pTold(pid); told("labels"); return { ok: true }; });
  on("GET", "/api/categories", ({ me }) => ({ categories: [...db.categories].sort((a, b) => a.pos - b.pos || byName(a, b))
    .map(c => ({ id: c.id, name: c.name, pos: c.pos, count: db.tasks.filter(t => t.category_id === c.id && seen(me, t.id)).length })) }));
  on("POST", "/api/categories", ({ me, body: b }) => { mayLead(me); const name = str(b.name, 60, "bad_category"), pos = Number.isInteger(b.pos) ? b.pos : 0;
    if (db.categories.length >= 100) fail(400, "too_many"); if (db.categories.some(c => c.name === name)) fail(409, "category_exists");
    const c = { id: next("categories"), name, pos }; db.categories.push(c); told("categories"); return [201, { category: { ...c, count: 0 } }]; });
  on("PATCH", "/api/categories/:id", ({ me, body: b, p }) => { mayLead(me); const c = catOf(int(p.id));
    const name = b.name !== undefined ? str(b.name, 60, "bad_category") : c.name, pos = b.pos !== undefined ? (Number.isInteger(b.pos) ? b.pos : fail(400, "bad_category")) : c.pos;
    if (name !== c.name && db.categories.some(x => x.name === name && x.id !== c.id)) fail(409, "category_exists");
    Object.assign(c, { name, pos }); told("categories"); return { category: { id: c.id, name, pos } }; });
  on("DELETE", "/api/categories/:id", ({ me, p }) => { mayLead(me); const c = catOf(int(p.id));
    for (const t of db.tasks) if (t.category_id === c.id) t.category_id = null; db.categories = db.categories.filter(x => x.id !== c.id); told("categories"); return { ok: true }; });

  on("GET", "/api/task-templates", () => ({ templates: db.templates.filter(t => !t.deleted_at).sort(byName).map(tplOut) }));
  on("POST", "/api/task-templates", ({ me, body: b }) => { mayLead(me); const name = str(b.name, 80, "bad_template");
    const title = typeof b.title === "string" ? b.title.trim().slice(0, 200) : "", description = typeof b.description === "string" ? b.description.trim().slice(0, 20000) : "";
    const fields = checkFields(b.fields ?? [], fail), now = Date.now();
    if (db.templates.filter(t => !t.deleted_at).length >= 100) fail(400, "too_many");
    const t = { id: next("templates"), name, title, description, fields, created_by: me.id, created_at: now, updated_at: now, deleted_at: null };
    db.templates.push(t); told("templates"); return [201, { template: tplOut(t) }]; });
  on("PATCH", "/api/task-templates/:id", ({ me, body: b, p }) => { mayLead(me); const t = tplOf(int(p.id)), set = {};
    if (b.name !== undefined) set.name = str(b.name, 80, "bad_template");
    if (b.title !== undefined) set.title = tplText(b.title, 200);
    if (b.description !== undefined) set.description = tplText(b.description, 20000);
    if (b.fields !== undefined) set.fields = checkFields(b.fields, fail);
    if (Object.keys(set).length) Object.assign(t, set, { updated_at: Date.now() }); told("templates"); return { template: tplOut(t) }; });
  on("DELETE", "/api/task-templates/:id", ({ me, p }) => { mayLead(me); const t = tplOf(int(p.id)); t.deleted_at = Date.now(); told("templates"); return { ok: true }; });
}
