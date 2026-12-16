// ---- «یادداشت‌های من»: the same rules as server/notes.mjs (API-3d.md); db.mynotes (db.notes is the bell) ----
import { db, emit, fail, int, next, on } from "./core.js";
import { fileHooks } from "./tasks.js";
import { upload } from "./minutes.js";

export const COLORS = ["default", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "gray"];
const MAX_IMAGES = 6, MAX_NOTES = 500, TRASH_DAYS = 30;
const text = (v, max, code) => { if (typeof v !== "string" || v.length > max) fail(400, code); return v.trim(); };
const itemsOf = v => { if (!Array.isArray(v) || v.length > 100) fail(400, "bad_items");
  return v.map(x => { if (!x || typeof x !== "object" || typeof x.text !== "string" || x.text.length > 300) fail(400, "bad_items"); return { text: x.text.trim(), done: !!x.done }; }).filter(x => x.text); };
const labelsOf = v => { if (!Array.isArray(v) || v.length > 10) fail(400, "bad_label");
  return [...new Set(v.map(x => { if (typeof x !== "string" || !x.trim() || x.trim().length > 30) fail(400, "bad_label"); return x.trim(); }))]; };
const flag = (v, code) => { if (typeof v !== "boolean") fail(400, code); return v ? 1 : 0; };
function fieldsOf(b) {
  const f = {};
  if (b.title !== undefined) f.title = text(b.title, 200, "bad_title");
  if (b.body !== undefined) f.body = text(b.body, 20000, "bad_body");
  if (b.items !== undefined) f.items = itemsOf(b.items);
  if (b.color !== undefined) { if (!COLORS.includes(b.color)) fail(400, "bad_color"); f.color = b.color; }
  if (b.pinned !== undefined) f.pinned = flag(b.pinned, "bad_note");
  if (b.archived !== undefined) f.archived = flag(b.archived, "bad_note");
  if (b.labels !== undefined) f.labels = labelsOf(b.labels);
  return f;
}
const view = n => ({ id: n.id, title: n.title, body: n.body, items: n.items.map(i => ({ ...i })), color: n.color, pinned: !!n.pinned, archived: !!n.archived,
  labels: n.labels.slice(), trashed_at: n.trashed_at,
  files: db.files.filter(f => f.note_id === n.id).sort((a, b) => a.id - b.id).map(f => ({ id: f.id, name: f.name, type: f.type, size: f.size, created_at: f.created_at, url: f.url })),
  created_at: n.created_at, updated_at: n.updated_at });
const mine = (me, id) => db.mynotes.find(n => n.id === id && n.user_id === me.id) || fail(404, "no_note");
const tell = (me, id) => emit([me.id], "notes", { id });
const forever = n => { db.files = db.files.filter(f => f.note_id !== n.id); db.mynotes = db.mynotes.filter(x => x !== n); };

export function routes() {
  const prev = fileHooks.del;
  fileHooks.del = (me, f) => {
    if (f.note_id == null) return prev(me, f);
    const n = db.mynotes.find(x => x.id === f.note_id && x.user_id === me.id); if (!n) fail(404, "no_file");
    db.files = db.files.filter(x => x !== f); n.updated_at = Date.now(); return { ok: true };
  };

  on("GET", "/api/notes", ({ me, q: Q }) => {
    const v = Q.get("view") || "active", q = (Q.get("q") || "").trim().slice(0, 100), label = Q.get("label");
    if (!["active", "archive", "trash"].includes(v)) fail(400, "bad_view");
    const limit = Q.get("limit") != null ? int(Q.get("limit"), "bad_view") : 100; if (limit > 100) fail(400, "bad_view");
    for (const n of db.mynotes.filter(x => x.user_id === me.id && x.trashed_at != null && x.trashed_at < Date.now() - TRASH_DAYS * 864e5)) forever(n);
    const all = db.mynotes.filter(n => n.user_id === me.id);
    let list = all.filter(n => v === "trash" ? n.trashed_at != null : n.trashed_at == null && !!n.archived === (v === "archive"));
    if (label) list = list.filter(n => n.labels.includes(label));
    if (q) list = list.filter(n => n.title.includes(q) || n.body.includes(q) || n.items.some(i => i.text.includes(q)));
    list.sort(v === "trash" ? (a, b) => b.trashed_at - a.trashed_at || b.id - a.id : (a, b) => b.pinned - a.pinned || b.updated_at - a.updated_at || b.id - a.id);
    return { notes: list.slice(0, limit).map(view), labels: [...new Set(all.filter(n => n.trashed_at == null).flatMap(n => n.labels))].sort() };
  });

  on("POST", "/api/notes", ({ me, body: b }) => {
    const f = fieldsOf(b);
    if (!f.title && !f.body && !f.items?.length) fail(400, "empty_note");
    if (db.mynotes.filter(n => n.user_id === me.id).length >= MAX_NOTES) fail(400, "too_many");
    const now = Date.now(), n = { id: next("mynotes"), user_id: me.id, title: "", body: "", items: [], color: "default", pinned: 0, archived: 0, labels: [], ...f, trashed_at: null, created_at: now, updated_at: now };
    db.mynotes.push(n); tell(me, n.id);
    return [201, { note: view(n) }];
  });

  on("DELETE", "/api/notes/trash", ({ me }) => {
    const list = db.mynotes.filter(n => n.user_id === me.id && n.trashed_at != null);
    for (const n of list) forever(n);
    tell(me, null);
    return { ok: true, n: list.length };
  });

  on("PATCH", "/api/notes/:id", ({ me, body: b, p }) => {
    const n = mine(me, int(p.id, "no_note")), f = fieldsOf(b);
    if (n.trashed_at != null) fail(409, "trashed");
    Object.assign(n, f, { updated_at: Date.now() }); tell(me, n.id);
    return { note: view(n) };
  });

  on("DELETE", "/api/notes/:id", ({ me, p, q }) => {
    const n = mine(me, int(p.id, "no_note"));
    if (q.get("forever") === "1") { if (n.trashed_at == null) fail(409, "not_in_trash"); forever(n); }
    else if (n.trashed_at == null) Object.assign(n, { trashed_at: Date.now(), pinned: 0 });
    tell(me, n.id);
    return { ok: true };
  });

  on("POST", "/api/notes/:id/restore", ({ me, p }) => {
    const n = mine(me, int(p.id, "no_note"));
    if (n.trashed_at == null) fail(409, "not_in_trash");
    Object.assign(n, { trashed_at: null, updated_at: Date.now() }); tell(me, n.id);
    return { note: view(n) };
  });

  on("POST", "/api/notes/:id/files", async ({ me, raw, headers, p }) => {
    const n = mine(me, int(p.id, "no_note"));
    if (n.trashed_at != null) fail(409, "trashed");
    if (!/^image\/(jpeg|png|gif|webp)$/.test(String(headers["Content-Type"] || raw?.type || "").split(";")[0].trim().toLowerCase())) fail(415, "bad_type");
    if (db.files.filter(f => f.note_id === n.id).length >= MAX_IMAGES) fail(400, "too_many");
    const up = await upload(me, raw, headers);
    db.files.push({ id: next("files"), task_id: null, note_id: n.id, ...up, uploaded_by: me.id, created_at: Date.now() });
    n.updated_at = Date.now(); tell(me, n.id);
    return [201, { note: view(n) }];
  });
}
