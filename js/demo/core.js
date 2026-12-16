// The demo mock's shared core: the localStorage state, the clock/env, errors and input checks, people, the route table and the live events.
// Every feature module (people, tasks, chat, letters, reporting, taskmeta, projects, dashboard) builds on it; server.js is the router.
import { seedChat } from "./seed-chat.js";
import { seedLetters } from "./seed-letters.js";
import { seedReports } from "./seed-reports.js";
import { seed } from "./seed.js";
import { SEED_V, busyAll, busyPeople } from "./seed-busy.js";
import { welcomeAll } from "./welcome.js";

export const KEY = "amrsa-demo-v1", SKEY = "amrsa-demo-session";
export const TEHRAN = 3.5 * 3600e3, dayStart = t => Math.floor((t + TEHRAN) / 864e5) * 864e5 - TEHRAN;
export const ROLES = ["ceo", "manager", "secretary", "member"], STATUSES = ["todo", "doing", "done"], PRIORITIES = ["low", "normal", "high"];
export const OWNER_ROLES = ["ceo", "secretary", "manager"];
export const MAX_FILE = 2 << 20;   // localStorage is small: 2 MB per file in the demo (10 MB on the real server)

export let db = null;
// read from localStorage on every call: other tabs of this browser may have changed it
// a fresh demo (none saved, or saved before the busy demo of seed version SEED_V) gets the busy company (seed-busy.js);
// a state made by seed() alone («plain») or by the tests' own rows (no demo «owner») keeps its rows as they are
export const load = () => { try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; } let fresh = false;
  if (!db?.users || (db.seedv != null ? db.seedv < SEED_V : !db.plain && db.users.some(u => u.username === "owner"))) { db = seed(Date.now()); busyPeople(db, Date.now()); fresh = true; } if (!db.convs) { seedChat(db, Date.now()); save(); } if (!db.letters) { seedLetters(db, Date.now()); save(); }
  if (!db.snaps) { seedReports(db, Date.now(), env); save(); }
  if (!db.labels) { db.labels = []; db.categories = []; db.templates = []; db.taskLabels = []; }   // 3a
  if (!db.projects) { db.projects = []; db.pmembers = []; db.plists = []; db.prules = []; db.pbuttons = []; db.pruns = []; }   // 3b
  if (!db.polls) { db.polls = []; db.pollOptions = []; db.pollVotes = []; db.pollTemplates = []; db.mentions = [];   // 3c (once, like migration 9)
    for (const a of db.assignees) if (a.seen_at === undefined) a.seen_at = db.tasks.find(t => t.id === a.task_id)?.created_at ?? 0;
    welcomeAll(db); }
  if (!db.minutes) { db.minutes = []; db.mpeople = []; db.mdecisions = []; db.mevents = []; db.mynotes = []; }   // 3d (like migration 10)
  if (fresh) { busyAll(db, Date.now()); save(); }
  for (const x of db.snapTasks || []) if (x.private == null) x.private = 0;
  for (const t of db.tasks) if (t.weight == null) Object.assign(t, { category_id: null, weight: 1, private: 0, repeat: null, repeat_of: null, remind_every: null, template_id: null, fields: {} });
  return db; };
// phase 1d: the reports read this clock and these settings (tests fix them, like the server's createApp({ clock, env }))
export let clock = Date.now, env = {};
export const configure = (o = {}) => { if ("clock" in o) clock = o.clock || Date.now; if ("env" in o) env = o.env || {}; };
export const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { throw err(413, "too_large"); } };
export const resetDemo = () => { localStorage.removeItem(KEY); localStorage.removeItem(SKEY); db = null; };

export class Fail { constructor(status, error, extra) { this.status = status; this.data = { error, ...extra }; } }
const err = (s, e, x) => new Fail(s, e, x);
export const fail = (s, e, x) => { throw err(s, e, x); };
export const next = k => (db.seq[k] = (db.seq[k] || 0) + 1);
export const int = (v, code = "bad_id") => { const n = Number(v); if (!Number.isSafeInteger(n) || n <= 0) fail(400, code); return n; };
export const str = (v, max, code) => { if (typeof v !== "string") fail(400, code); const s = v.trim(); if (!s || s.length > max) fail(400, code); return s; };
export const optStr = (v, max, code) => { if (v == null || v === "") return ""; if (typeof v !== "string" || v.length > max) fail(400, code); return v.trim(); };
export const time = (v, code) => { if (v === null || v === undefined || v === "") return null; const n = Number(v);
  if (!Number.isSafeInteger(n) || n < Date.UTC(2020, 0, 1) || n > Date.UTC(2100, 0, 1)) fail(400, code); return n; };
export const latin = s => String(s ?? "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
export const userKey = s => latin(s).trim().toLowerCase();

// ---- people ----
export const pub = u => u && ({ id: u.id, username: u.username, name: u.name, role: u.role, team_id: u.team_id, is_admin: !!u.is_admin, is_owner: !!u.is_owner, active: !!u.active, last_seen: u.last_seen });
export const user = id => db.users.find(u => u.id === id);
export const nameOf = id => user(id)?.name;
export const meNow = () => { const id = Number(localStorage.getItem(SKEY)); const u = id && user(id); return u && u.active ? u : null; };

export const readFile = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(err(400, "empty")); r.readAsDataURL(blob); });

// ---- the routes ----
export const R = [];
export const on = (method, path, fn, open) => R.push({ method, re: new RegExp("^" + path.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"), fn, open });

export const admin = me => { if (!me.is_admin) fail(403, "admin_only"); };

// live in the demo: this tab and the other tabs of this browser (all signed in as the same person)
const chan = typeof window !== "undefined" && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("amrsa-demo") : null;   // browser only (Node has one too and it would keep a test alive)
// events wait until the change is saved: a page that reacts at once must read the new state, not the old one
let pending = [];
export const emit = (to, type, data) => { const me = meNow(); if (me && to.includes(me.id)) pending.push({ type, data }); };
export const flush = () => { const evs = pending; pending = [];
  for (const ev of evs) {   // the channel also reaches this tab (another BroadcastChannel object), so only one of the two
    if (chan) chan.postMessage(ev);
    else if (typeof dispatchEvent === "function" && typeof CustomEvent === "function") dispatchEvent(new CustomEvent("amrsa:demo", { detail: ev }));
  } };
// a failed or unfinished call: forget the unsaved state and its events (the next load() reads the last saved state)
export const drop = () => { db = null; pending = []; };
