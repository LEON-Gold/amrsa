// Phase 3b (engineering/API-3b.md): the pure parts of projects, shared by the server and the demo mock —
// checks for rules / buttons, the status a list gives, stats, and reading imported rows (Jalali dates, names).
import { fromParts, monthLength } from "./jalali.js";

export const PROJECT_STATUS = ["active", "paused", "done"];
export const LIST_STATUS = ["todo", "doing", "done"];
export const DEFAULT_LISTS = [["برای انجام", "todo"], ["در حال انجام", "doing"], ["انجام شد", "done"]];
export const WHEN = ["list", "label", "file", "overdue"];
export const ACTIONS = ["move", "label", "assign", "status", "priority", "message"];
const PRI = { high: "high", normal: "normal", low: "low", "مهم": "high", "عادی": "normal", "کم": "low" };
const latin = s => String(s ?? "").replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x06F0).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x0660);

// the fields a status change sets (the same as a PATCH {status}): done → done_at + 100 %, reopened → 0 %
export function statusSet(t, status, now) {
  if (status === t.status) return {};
  const set = { status, done_at: status === "done" ? now : null };
  if (status === "done") set.progress = 100; else if (t.status === "done") set.progress = 0;
  return set;
}

// ctx: { list(id) → bool, label(id) → bool, member(id) → bool }
export function checkWhen(w, ctx, fail) {
  if (!w || typeof w !== "object" || !WHEN.includes(w.on)) fail(400, "bad_rule");
  if (w.on === "list") { if (!Number.isSafeInteger(w.list_id) || !ctx.list(w.list_id)) fail(400, "bad_rule"); return { on: "list", list_id: w.list_id }; }
  if (w.on === "label") { if (!Number.isSafeInteger(w.label_id) || !ctx.label(w.label_id)) fail(400, "bad_rule"); return { on: "label", label_id: w.label_id }; }
  return { on: w.on };
}
export function checkActions(list, ctx, fail) {
  if (!Array.isArray(list) || !list.length || list.length > 5) fail(400, "bad_rule");
  return list.map(a => {
    if (!a || typeof a !== "object" || !ACTIONS.includes(a.do)) fail(400, "bad_rule");
    const id = k => { if (!Number.isSafeInteger(a[k])) fail(400, "bad_rule"); return a[k]; };
    switch (a.do) {
      case "move": { const v = id("list_id"); if (!ctx.list(v)) fail(400, "bad_rule"); return { do: "move", list_id: v }; }
      case "label": { const v = id("label_id"); if (!ctx.label(v)) fail(400, "bad_rule"); return { do: "label", label_id: v }; }
      case "assign": { const v = id("user_id"); if (!ctx.member(v)) fail(400, "bad_rule"); return { do: "assign", user_id: v }; }
      case "status": if (!LIST_STATUS.includes(a.status)) fail(400, "bad_rule"); return { do: "status", status: a.status };
      case "priority": if (!["low", "normal", "high"].includes(a.priority)) fail(400, "bad_rule"); return { do: "priority", priority: a.priority };
      default: { const text = typeof a.text === "string" ? a.text.trim() : ""; if (!text || text.length > 300) fail(400, "bad_rule"); return { do: "message", text }; }
    }
  });
}

// project stats over its (not deleted) tasks; insider(t) = I may see its title — only numbers are used here anyway
export function statsOf(tasks, me, assigneesOf, now) {
  const S = () => ({ total: 0, done: 0, overdue: 0, open_with_due: 0, open_no_due: 0 });
  const add = (s, t) => { s.total++; if (t.status === "done") s.done++; else if (t.due_at == null) s.open_no_due++; else { s.open_with_due++; if (t.due_at < now) s.overdue++; } };
  const mine = S(), others = S(), all = S(), lists = new Map(), people = new Map(), weight = { done: 0, total: 0 };
  for (const t of tasks) {
    const who = assigneesOf(t.id); add(all, t); add(who.includes(me.id) ? mine : others, t);
    if (t.list_id != null) lists.set(t.list_id, (lists.get(t.list_id) || 0) + 1);
    for (const u of who) { const p = people.get(u) || { user_id: u, open: 0, done: 0, overdue: 0 }; if (t.status === "done") p.done++; else { p.open++; if (t.due_at != null && t.due_at < now) p.overdue++; } people.set(u, p); }
    weight.total += t.weight || 1; if (t.status === "done") weight.done += t.weight || 1;
  }
  return { mine, others, all, by_list: [...lists].map(([list_id, n]) => ({ list_id, n })).sort((a, b) => a.list_id - b.list_id),
    by_person: [...people.values()].sort((a, b) => a.user_id - b.user_id), weight };
}

// "1405-09-25" or "۱۴۰۵/۰۹/۲۵ 14:30" → ms (Tehran); no time = end of that day (23:59) like the app's own date field
export function jalaliMs(s) {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(latin(s).trim());
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]], h = m[4] != null ? +m[4] : 23, mi = m[5] != null ? +m[5] : 59;
  if (y < 1390 || y > 1480 || mo < 1 || mo > 12 || d < 1 || d > monthLength(y, mo) || h > 23 || mi > 59) return null;
  return fromParts(y, mo, d, h, mi);
}

// imported rows → { ok: [{ i, task }], errors: [{ row, error }] }; ctx: { person(text) → id|null (project member),
// list(name) → id|null, label(name) → id|null, firstList }. row numbers start at 1 (the first data row)
export function readImport(rows, ctx, fail) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) fail(400, "bad_import");
  const ok = [], errors = [];
  rows.forEach((r, i) => {
    const row = i + 1, bad = error => errors.push({ row, error });
    if (!r || typeof r !== "object") return bad("bad_row");
    const s = k => typeof r[k] === "string" ? r[k].trim() : r[k] == null ? "" : String(r[k]).trim();
    const title = s("title"); if (!title || title.length > 200) return bad("bad_title");
    const description = s("description"); if (description.length > 20000) return bad("bad_description");
    let assignee = null; if (s("assignee")) { assignee = ctx.person(s("assignee")); if (assignee == null) return bad("bad_assignee"); }
    const due = s("due") ? jalaliMs(s("due")) : null; if (s("due") && due == null) return bad("bad_due");
    const start = s("start") ? jalaliMs(s("start").includes(":") ? s("start") : s("start") + " 00:00") : null; if (s("start") && start == null) return bad("bad_start");
    if (start != null && due != null && start > due) return bad("bad_start");
    let list = ctx.firstList; if (s("list")) { list = ctx.list(s("list")); if (list == null) return bad("bad_list"); }
    const labels = [];
    for (const n of s("labels").split(/[,،;]/).map(x => x.trim()).filter(Boolean)) { const id = ctx.label(n); if (id == null) return bad("bad_label"); if (!labels.includes(id)) labels.push(id); }
    if (labels.length > 10) return bad("bad_label");
    const pr = s("priority"); let priority = "normal"; if (pr) { priority = PRI[pr.toLowerCase()]; if (!priority) return bad("bad_priority"); }
    ok.push({ i: row, task: { title, description, assignee, due_at: due, start_at: start, list_id: list, labels, priority } });
  });
  return { ok, errors };
}
