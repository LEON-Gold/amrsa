// Made-up "busy company" data for the demo (browser only, a fresh demo): more people and teams, labels, projects with boards,
// tasks in every state, chat rooms with real threads, letters in every box. All names and topics are fictional and internal;
// no prices, figures or outside claims. The contract test seeds with seed.js etc. directly, so none of this reaches it.
import { DEFAULT_LISTS } from "../projectrules.js";
import { dayKey } from "./reports.js";
import { seedMinutes } from "./seed-minutes.js";

export const SEED_V = 3;   // bump to reseed demos already saved in a browser
const H = 3600e3, D = 864e5, M = 60e3, TEHRAN = 3.5 * H;
const nx = (db, k) => (db.seq[k] = (db.seq[k] || 0) + 1);
const ids = db => Object.fromEntries(db.users.map(u => [u.username, u.id]));
const txt = s => "data:text/plain;charset=utf-8," + encodeURIComponent(s);

// before the chat/letters/reports seeds: the extra teams and people, real-looking (made-up) names for everyone
export function busyPeople(db, now) {
  const NAMES = { owner: "مدیر سامانه", ceo: "کامران رحیمی", secretary: "نگار صالحی", "sales.mgr": "بهزاد کریمی", sales1: "سارا محمدی", sales2: "امید جعفری",
    "recv.mgr": "مریم احمدی", recv1: "رضا نوری", "fin.mgr": "علی حسینی", fin1: "زهرا کاظمی" };
  for (const u of db.users) if (NAMES[u.username]) u.name = NAMES[u.username];
  const team = name => { const id = nx(db, "teams"); db.teams.push({ id, name, created_at: now - 60 * D }); return id; };
  const T = { tech: team("فنی"), sup: team("پشتیبانی"), adm: team("اداری") };
  const add = (username, name, role, team_id, seen) => db.users.push({ id: nx(db, "users"), username, name, password: "demo-pass-1", role, team_id, is_admin: 0, is_owner: 0, active: 1, created_at: now - 60 * D, last_seen: seen == null ? null : now - seen });
  add("tech.mgr", "حمید یزدانی", "manager", T.tech, 5 * M); add("tech1", "نیما قاسمی", "member", T.tech, 2 * M); add("tech2", "الهام رضایی", "member", T.tech, 3 * H);
  add("sup.mgr", "فرزانه موسوی", "manager", T.sup, 20 * M); add("sup1", "مهدی صادقی", "member", T.sup, 1 * M);
  add("adm.mgr", "لیلا عباسی", "manager", T.adm, 40 * M); add("adm1", "حسن مرادی", "member", T.adm, null);
  for (const u of db.users) if (u.last_seen == null && ["owner", "secretary", "fin.mgr", "recv.mgr"].includes(u.username)) u.last_seen = now - 15 * M;
  db.seedv = SEED_V; delete db.plain;
}

// after everything else: labels, projects, tasks, chat, letters
export function busyAll(db, now) {
  const U = ids(db), d0 = Math.floor((now + TEHRAN) / D) * D - TEHRAN, at = (n, h = 12) => d0 + n * D + h * H;
  const me = U.owner;

  // ---- labels and categories ----
  const L = {};
  for (const [k, name, color] of [["urgent", "فوری", "red"], ["fin", "مالی", "green"], ["doc", "اسناد", "gray"], ["meet", "جلسه", "purple"], ["buy", "خرید", "orange"],
    ["web", "وب‌سایت", "blue"], ["hr", "منابع انسانی", "teal"], ["follow", "پیگیری", "yellow"]]) {
    L[k] = Math.max(0, ...db.labels.map(x => x.id)) + 1; db.labels.push({ id: L[k], name, color, created_by: U.ceo, created_at: now - 30 * D }); }
  const C = {}; for (const [k, name] of [["gen", "عمومی"], ["adm", "اداری"], ["tech", "فنی"], ["fin", "مالی"]]) { C[k] = nx(db, "categories"); db.categories.push({ id: C[k], name, pos: C[k] }); }

  // ---- one task with everything it may carry ----
  const task = (by, to, title, x = {}) => {
    const id = nx(db, "tasks"), st = x.status || "todo", made = x.made ?? now - 3 * D, doneAt = st === "done" ? (x.doneAt ?? now - 5 * H) : null;
    const t = { id, title, description: x.desc || "", status: st, priority: x.pri || "normal", progress: st === "done" ? 100 : x.progress ?? (st === "doing" ? 40 : 0),
      due_at: x.due ?? null, remind_at: null, reminded: 0, created_by: U[by], created_at: made, updated_at: doneAt ?? now - 2 * H, done_at: doneAt, deleted_at: null,
      category_id: x.cat ? C[x.cat] : null, weight: x.weight || 1, private: x.private ? 1 : 0, repeat: x.repeat || null, repeat_of: null, remind_every: null, template_id: null, fields: {},
      project_id: null, list_id: null, pos: null, start_at: x.start ?? null, letter_id: null, from_message_id: null };
    if (x.project) { const ls = db.plists.filter(l => l.project_id === x.project.id), l = ls.find(l => l.name === x.list) || ls.find(l => l.status === st);
      Object.assign(t, { project_id: x.project.id, list_id: l.id, pos: db.tasks.filter(o => o.list_id === l.id).length + 1 }); }
    db.tasks.push(t);
    for (const k of to) db.assignees.push({ task_id: id, user_id: U[k], seen_at: x.unseen ? null : made + H });
    db.events.push({ id: nx(db, "events"), task_id: id, user_id: U[by], kind: "created", data: { title }, at: made });
    if (st !== "todo") db.events.push({ id: nx(db, "events"), task_id: id, user_id: U[to[0] || by], kind: "status", data: { from: "todo", to: st }, at: doneAt ?? made + 6 * H });
    for (const k of x.labels || []) db.taskLabels.push({ task_id: id, label_id: L[k] });
    (x.check || []).forEach(([text, done], pos) => db.checklist.push({ id: nx(db, "checklist"), task_id: id, text, done: done || st === "done" ? 1 : 0, pos }));
    for (const [who, body, ago] of x.comments || []) { const c = { id: nx(db, "comments"), task_id: id, user_id: U[who], body, created_at: now - ago }; db.comments.push(c);
      db.events.push({ id: nx(db, "events"), task_id: id, user_id: U[who], kind: "comment", data: {}, at: c.created_at }); }
    for (const [name, type, size, who] of x.files || []) db.files.push({ id: nx(db, "files"), task_id: id, name, type, size, url: txt("فایل نمونه‌ی دمو: " + name), uploaded_by: U[who || by], created_at: made + 2 * H });
    return t;
  };

  // ---- projects (top priority for the demo) ----
  const proj = (by, name, description, color, start, end, members, extraLists = [], status = "active") => {
    const p = { id: nx(db, "projects"), name, description, color, status, start_at: start, end_at: end, archived_at: null, conversation_id: null, created_by: U[by], created_at: start - D, updated_at: now - 30 * M };
    db.projects.push(p);
    for (const [k, r] of members) db.pmembers.push({ project_id: p.id, user_id: U[k], role: r, added_at: p.created_at });
    const lists = [...DEFAULT_LISTS]; for (const [n, s, i] of extraLists) lists.splice(i, 0, [n, s]);
    lists.forEach(([n, s], i) => db.plists.push({ id: nx(db, "plists"), project_id: p.id, name: n, pos: i, status: s }));
    const c = { id: nx(db, "convs"), kind: "group", title: name, team_id: null, direct_key: null, created_by: U[by], created_at: p.created_at, last_message_id: 0, last_message_at: null, channel: 0, open: 0, about: "", system: null, project_id: p.id };
    db.convs.push(c); p.conversation_id = c.id;
    for (const [k, r] of members) db.members.push({ conversation_id: c.id, user_id: U[k], role: r === "manager" ? "admin" : "member", source: "manual", joined_at: p.created_at, last_read_id: 0, last_read_at: null, muted: 0 });
    return p;
  };
  const listId = (p, name) => db.plists.find(l => l.project_id === p.id && l.name === name).id;

  const web = proj("tech.mgr", "بازطراحی وب‌سایت شرکت", "به‌روز کردن ظاهر و محتوای وب‌سایت، صفحه‌ی تماس تازه و نسخه‌ی موبایل.", "blue", at(-21, 9), at(24, 17),
    [["tech.mgr", "manager"], ["owner", "manager"], ["tech1", "member"], ["tech2", "member"], ["sales.mgr", "member"], ["sup.mgr", "member"]], [["بازبینی", null, 2]]);
  const move = proj("adm.mgr", "جابه‌جایی دفتر مرکزی", "انتقال واحدها به ساختمان تازه: چیدمان، شبکه، اثاثیه و اطلاع‌رسانی.", "orange", at(-12, 9), at(30, 17),
    [["adm.mgr", "manager"], ["owner", "member"], ["adm1", "member"], ["secretary", "member"], ["tech1", "member"], ["fin1", "member"]]);
  const hire = proj("sup.mgr", "استخدام کارشناس پشتیبانی", "دو نفر برای واحد پشتیبانی: آگهی، غربال، مصاحبه و آموزش ورود.", "green", at(-16, 9), at(9, 17),
    [["sup.mgr", "manager"], ["adm.mgr", "member"], ["sup1", "member"], ["ceo", "member"]], [["مصاحبه", "doing", 1]]);
  const train = proj("ceo", "دوره‌ی آموزشی کارکنان", "دوره‌ی آموزش کار با سامانه‌ی اَمرسا و نامه‌نگاری اداری برای همه‌ی واحدها.", "purple", at(-6, 9), at(18, 17),
    [["ceo", "manager"], ["secretary", "manager"], ["tech.mgr", "member"], ["sales1", "member"], ["recv1", "member"], ["sup1", "member"]]);
  const contracts = proj("fin.mgr", "بازبینی قراردادهای پیمانکاران", "بازخوانی قراردادهای جاری، تمدید یا بستن هر کدام و بایگانی نسخه‌ی امضاشده.", "red", at(-32, 9), at(-2, 17),
    [["fin.mgr", "manager"], ["owner", "member"], ["fin1", "member"], ["recv.mgr", "member"], ["secretary", "member"]]);
  const printer = proj("adm.mgr", "خرید تجهیزات اداری", "خرید چاپگر، دو مانیتور و صندلی‌های اتاق جلسات.", "teal", at(-40, 9), at(-8, 17),
    [["adm.mgr", "manager"], ["adm1", "member"], ["fin1", "member"]], [], "done");

  const P = (p, list, by, to, title, x) => task(by, to, title, { project: p, list, ...x });
  // website
  P(web, "انجام شد", "tech.mgr", ["tech2"], "فهرست صفحه‌های فعلی و محتوای هر کدام", { status: "done", start: at(-20, 9), due: at(-16, 17), doneAt: at(-16, 11), labels: ["web", "doc"], cat: "tech" });
  P(web, "انجام شد", "tech.mgr", ["tech1", "tech2"], "طرح اولیه‌ی صفحه‌ی اصلی", { status: "done", start: at(-15, 9), due: at(-9, 17), doneAt: at(-8, 10), labels: ["web"], cat: "tech", comments: [["owner", "رنگ‌ها خوب است؛ فقط سربرگ کمی شلوغ است.", 9 * D], ["tech2", "اصلاح شد، نسخه‌ی دوم پیوست است.", 8 * D]], files: [["طرح-صفحه-اصلی-نسخه۲.pdf", "application/pdf", 482000, "tech2"]] });
  P(web, "بازبینی", "tech.mgr", ["tech2"], "نسخه‌ی موبایل صفحه‌ها", { status: "doing", progress: 80, start: at(-7, 9), due: at(0, 16), pri: "high", labels: ["web"], cat: "tech", check: [["صفحه‌ی اصلی", 1], ["درباره‌ی ما", 1], ["تماس با ما"], ["آزمون روی گوشی‌های مختلف"]], comments: [["tech.mgr", "امروز عصر با هم مرور کنیم.", 3 * H]] });
  P(web, "در حال انجام", "tech.mgr", ["tech1"], "فرم تماس و اتصال به صندوق پشتیبانی", { status: "doing", progress: 50, start: at(-4, 9), due: at(2, 17), labels: ["web"], cat: "tech", check: [["طراحی فرم", 1], ["ارسال به صندوق پشتیبانی"], ["پیام تأیید برای فرستنده"]] });
  P(web, "در حال انجام", "tech.mgr", ["sales.mgr"], "متن تازه‌ی صفحه‌ی خدمات", { status: "doing", progress: 30, start: at(-5, 9), due: at(-1, 17), labels: ["web", "doc"], comments: [["sales.mgr", "پیش‌نویس تا فردا آماده می‌شود، کمی عقبم.", 5 * H]] });
  P(web, "برای انجام", "tech.mgr", ["sup.mgr"], "پرسش‌های پرتکرار برای صفحه‌ی پشتیبانی", { start: at(1, 9), due: at(6, 17), labels: ["web"] });
  P(web, "برای انجام", "tech.mgr", ["tech1"], "آزمون سرعت و رفع اشکال‌ها", { start: at(10, 9), due: at(18, 17), cat: "tech", check: [["آزمون روی شبکه‌ی کند"], ["فشرده‌سازی تصویرها"]] });
  P(web, "برای انجام", "owner", ["tech.mgr"], "تأیید نهایی و انتشار", { start: at(20, 9), due: at(24, 12), pri: "high", labels: ["web", "meet"] });
  // office move
  P(move, "انجام شد", "adm.mgr", ["adm1"], "بازدید از ساختمان تازه و نقشه‌ی طبقه‌ها", { status: "done", start: at(-11, 9), due: at(-9, 17), doneAt: at(-9, 15), cat: "adm", files: [["نقشه-طبقه-دوم.pdf", "application/pdf", 910000, "adm1"]] });
  P(move, "در حال انجام", "adm.mgr", ["tech1"], "کشیدن شبکه و جای سرور", { status: "doing", progress: 45, start: at(-6, 9), due: at(4, 17), pri: "high", labels: ["urgent"], cat: "tech", check: [["فهرست کابل و پریز", 1], ["هماهنگی با پیمانکار شبکه", 1], ["نصب رک"], ["آزمون اینترنت هر اتاق"]] });
  P(move, "در حال انجام", "adm.mgr", ["adm.mgr", "secretary"], "چیدمان میزها به تفکیک واحد", { status: "doing", progress: 60, start: at(-5, 9), due: at(1, 13), labels: ["meet"], comments: [["secretary", "واحد پشتیبانی کنار پذیرش باشد بهتر است.", 26 * H], ["adm.mgr", "موافقم، در نقشه اعمال شد.", 24 * H]] });
  P(move, "برای انجام", "adm.mgr", ["fin1"], "استعلام شرکت‌های باربری", { start: at(-3, 9), due: at(-1, 12), labels: ["buy", "follow"], cat: "fin" });
  P(move, "برای انجام", "adm.mgr", ["adm1"], "بسته‌بندی بایگانی و اسناد", { start: at(7, 9), due: at(14, 17), labels: ["doc"], check: [["برچسب‌گذاری کارتن‌ها"], ["فهرست پرونده‌ها"]] });
  P(move, "برای انجام", "adm.mgr", ["secretary"], "اطلاع‌رسانی نشانی تازه به همه", { start: at(25, 9), due: at(28, 12) });
  // hiring
  P(hire, "انجام شد", "sup.mgr", ["adm.mgr"], "شرح شغل و آگهی استخدام", { status: "done", start: at(-15, 9), due: at(-13, 17), doneAt: at(-13, 12), labels: ["hr", "doc"] });
  P(hire, "انجام شد", "sup.mgr", ["sup.mgr"], "غربال رزومه‌های رسیده", { status: "done", start: at(-12, 9), due: at(-6, 17), doneAt: at(-5, 16), labels: ["hr"] });
  P(hire, "مصاحبه", "sup.mgr", ["sup.mgr", "sup1"], "مصاحبه‌ی مرحله‌ی دوم با سه نفر", { status: "doing", progress: 66, start: at(-3, 9), due: at(0, 18), labels: ["hr", "meet"], check: [["نفر اول", 1], ["نفر دوم", 1], ["نفر سوم"]] });
  P(hire, "برای انجام", "sup.mgr", ["ceo"], "تأیید نهایی استخدام", { start: at(2, 9), due: at(3, 12), pri: "high", labels: ["hr"] });
  P(hire, "برای انجام", "sup.mgr", ["sup1"], "برنامه‌ی آموزش هفته‌ی اول", { start: at(4, 9), due: at(8, 17), labels: ["hr", "doc"] });
  // training
  P(train, "انجام شد", "ceo", ["secretary"], "رزرو سالن و تجهیزات نمایش", { status: "done", start: at(-5, 9), due: at(-3, 12), doneAt: at(-3, 10), labels: ["meet"] });
  P(train, "در حال انجام", "ceo", ["tech.mgr"], "اسلایدهای آموزش اَمرسا", { status: "doing", progress: 70, start: at(-4, 9), due: at(1, 17), files: [["آموزش-امرسا-پیش‌نویس.pdf", "application/pdf", 1250000, "tech.mgr"]] });
  P(train, "برای انجام", "ceo", ["sales1", "recv1", "sup1"], "تمرین عملی برای هر واحد", { start: at(5, 9), due: at(9, 17), check: [["فروش"], ["مطالبات"], ["پشتیبانی"]] });
  P(train, "برای انجام", "secretary", ["secretary"], "فرم نظرسنجی پایان دوره", { start: at(12, 9), due: at(16, 12) });
  // contracts (late project)
  P(contracts, "انجام شد", "fin.mgr", ["fin1"], "فهرست قراردادهای جاری", { status: "done", start: at(-31, 9), due: at(-27, 17), doneAt: at(-27, 13), labels: ["doc", "fin"], cat: "fin" });
  P(contracts, "انجام شد", "fin.mgr", ["recv.mgr"], "بازخوانی قرارداد پیمانکار نظافت", { status: "done", start: at(-25, 9), due: at(-18, 17), doneAt: at(-15, 11), labels: ["doc"], cat: "fin" });
  P(contracts, "در حال انجام", "fin.mgr", ["fin1"], "تمدید قرارداد نگهداری تأسیسات", { status: "doing", progress: 40, start: at(-14, 9), due: at(-4, 17), pri: "high", labels: ["fin", "urgent"], cat: "fin", comments: [["fin1", "پیمانکار هنوز پیش‌نویس اصلاح‌شده را نفرستاده.", 2 * D], ["owner", "تا پایان هفته پیگیری شود.", D]] });
  P(contracts, "برای انجام", "fin.mgr", ["secretary"], "بایگانی نسخه‌های امضاشده", { start: at(-8, 9), due: at(-2, 17), labels: ["doc", "follow"], cat: "adm" });
  P(contracts, "برای انجام", "fin.mgr", ["owner"], "جمع‌بندی و گزارش برای مدیرعامل", { start: at(-5, 9), due: at(-1, 17), pri: "high", labels: ["fin"], unseen: true });
  // purchase (done)
  for (const [title, by, to, s, e] of [["استعلام از سه فروشنده‌ی چاپگر", "adm.mgr", ["adm1"], -39, -35], ["تأیید خرید از واحد مالی", "adm.mgr", ["fin1"], -34, -30], ["تحویل و نصب چاپگر", "adm.mgr", ["adm1"], -28, -25], ["خرید صندلی‌های اتاق جلسات", "adm.mgr", ["adm1"], -20, -9]])
    P(printer, "انجام شد", by, to, title, { status: "done", start: at(s, 9), due: at(e, 17), doneAt: at(e, 12), labels: ["buy"], cat: "adm" });

  // automation: rules and buttons
  const rule = (p, name, when, then) => db.prules.push({ id: nx(db, "prules"), project_id: p.id, name, when, then, active: 1, created_by: p.created_by, created_at: now - 5 * D, armed_at: now - 5 * D });
  rule(web, "آماده‌ی بازبینی → خبر در گروه", { on: "list", list_id: listId(web, "بازبینی") }, [{ do: "message", text: "یک کار برای بازبینی آماده است" }]);
  rule(web, "تأخیر → مهم", { on: "overdue" }, [{ do: "priority", priority: "high" }]);
  rule(move, "برچسب فوری → مسئول شبکه", { on: "label", label_id: L.urgent }, [{ do: "assign", user_id: U.tech1 }]);
  rule(contracts, "تأخیر → برچسب پیگیری", { on: "overdue" }, [{ do: "label", label_id: L.follow }]);
  const button = (p, name, color, actions) => db.pbuttons.push({ id: nx(db, "pbuttons"), project_id: p.id, name, color, actions, pos: db.pbuttons.filter(b => b.project_id === p.id).length });
  button(web, "فوری", "red", [{ do: "priority", priority: "high" }, { do: "label", label_id: L.urgent }]);
  button(web, "بفرست برای بازبینی", "blue", [{ do: "move", list_id: listId(web, "بازبینی") }]);
  button(move, "انجام شد", "green", [{ do: "status", status: "done" }]);

  busyMore(db, now, { U, d0, at, me, L, task, projects: { web, move, hire, train, contracts } });
  seedMinutes(db, now, { U, at, task });   // 3d: minutes (with their decision tasks) and the owner's notes
}

// ---- the rest: tasks off the projects, chat, letters ----
function busyMore(db, now, { U, d0, at, me, task, projects }) {
  const ago = n => now - n;
  // the owner's own day: new, late, today, tomorrow, the day after, later, no due, done; and work given to others
  task("ceo", ["owner"], "بررسی گزارش عملکرد واحدها", { unseen: true, due: at(0, 18), pri: "high", labels: ["doc"], desc: "گزارش هفتگی واحدها را بخوان و نکته‌های مهم را برای جلسه‌ی شنبه یادداشت کن.", check: [["فروش"], ["مالی"], ["پشتیبانی"], ["فنی"]] });
  task("secretary", ["owner"], "امضای نامه‌های اداری این هفته", { unseen: true, due: at(1, 11), labels: ["doc"] });
  task("adm.mgr", ["owner"], "تأیید چیدمان طبقه‌ی دوم", { unseen: true, due: at(2, 12), labels: ["meet"], files: [["چیدمان-طبقه-دوم.pdf", "application/pdf", 640000]] });
  task("ceo", ["owner", "fin.mgr"], "برنامه‌ی کاری سه‌ماهه‌ی بعد", { status: "doing", progress: 35, due: at(-2, 17), pri: "high", labels: ["meet"], comments: [["fin.mgr", "بخش مالی را تا فردا اضافه می‌کنم.", 20 * H]] });
  task("owner", ["owner"], "بازبینی دسترسی کاربران سامانه", { due: at(-1, 16), cat: "tech", check: [["حساب‌های غیرفعال", 1], ["نقش مدیران"], ["گزارش برای مدیرعامل"]] });
  task("owner", ["owner"], "پشتیبان‌گیری هفتگی سامانه", { due: at(0, 15), repeat: { every: "week", n: 1, days: [3] }, cat: "tech" });
  task("ceo", ["owner"], "جلسه با واحد فنی درباره‌ی سامانه", { due: at(0, 11), labels: ["meet"] });
  task("owner", ["owner"], "یادداشت شخصی: پیشنهادها برای سال بعد", { private: true, due: at(5, 12) });
  task("owner", ["owner"], "به‌روزرسانی راهنمای کار با سامانه", { due: at(1, 17), status: "doing", progress: 20, cat: "tech" });
  task("owner", ["owner"], "مرور فهرست کارهای انجام‌نشده‌ی واحدها", { due: at(2, 10), repeat: { every: "day", n: 1 } });
  task("owner", ["owner"], "ایده‌ها برای جلسه‌ی ماهانه", {});
  task("owner", ["owner"], "ثبت کاربران واحد اداری", { status: "done", due: at(0, 10), doneAt: ago(2 * H) });
  task("owner", ["owner"], "تنظیم تعطیلی‌های رسمی در سامانه", { status: "done", due: at(-1, 17), doneAt: ago(26 * H) });
  task("owner", ["tech1"], "نصب نسخه‌ی تازه‌ی سامانه روی رایانه‌ی پذیرش", { due: at(-1, 12), pri: "high", labels: ["urgent"] });
  task("owner", ["adm1"], "خرید کارتریج برای چاپگر طبقه‌ی اول", { due: at(0, 16), labels: ["buy"], cat: "adm" });
  task("owner", ["sup.mgr", "sup1"], "فهرست درخواست‌های پشتیبانی بی‌پاسخ", { status: "doing", progress: 50, due: at(1, 12), labels: ["follow"] });
  task("owner", ["secretary"], "هماهنگی وقت جلسه با واحد فنی", { due: at(3, 10), labels: ["meet"] });
  task("owner", ["fin1"], "فهرست اسناد ناقص بایگانی", { due: at(6, 17), labels: ["doc"] });
  // the owner's past weeks, so the calendar is full across the month (all done)
  for (const [n, title] of [[-22, "راه‌اندازی حساب‌های واحد فنی"], [-19, "تنظیم نقش مدیران واحدها"], [-17, "آموزش کوتاه نامه‌نگاری به منشی"], [-15, "بررسی گزارش‌های روزانه‌ی هفته"],
    [-12, "پشتیبان‌گیری هفتگی سامانه (هفته‌ی پیش)"], [-10, "ثبت تیم‌های پشتیبانی و اداری"], [-8, "رفع مشکل ورود یکی از همکاران"], [-5, "هماهنگی با واحد فنی درباره‌ی شبکه"], [-3, "بازبینی برچسب‌ها و دسته‌ها"]])
    task("owner", ["owner"], title, { status: "done", due: at(n, 15), doneAt: at(n, 13), made: at(n - 3, 10) });
  for (const [n, title] of [[4, "جلسه‌ی ماهانه‌ی واحدها"], [8, "بازبینی پشتیبان‌گیری‌ها"], [11, "آماده‌سازی حساب همکاران تازه"]]) task("ceo", ["owner"], title, { due: at(n, 10), labels: ["meet"] });
  // across the company
  const rows = [
    ["ceo", ["sales.mgr", "sales1"], "برنامه‌ی جلسه‌ی ماهانه‌ی فروش", { due: at(3, 10), labels: ["meet"] }],
    ["sales.mgr", ["sales2"], "پیگیری درخواست‌های بی‌پاسخ هفته", { status: "doing", progress: 30, due: at(-3, 17), labels: ["follow"] }],
    ["sales.mgr", ["sales1"], "به‌روز کردن فهرست تماس پخش‌کننده‌ها", { due: at(7, 17), labels: ["doc"] }],
    ["fin.mgr", ["fin1"], "تطبیق اسناد هزینه‌ی آذر", { status: "doing", progress: 65, due: at(1, 15), labels: ["fin"], cat: "fin" }],
    ["fin.mgr", ["fin1"], "بستن دفاتر ماه", { due: at(12, 17), repeat: { every: "month", n: 1, day: "last" }, labels: ["fin"], cat: "fin" }],
    ["recv.mgr", ["recv1"], "پیگیری اسناد دریافتی معوق", { due: at(-5, 12), pri: "high", labels: ["follow", "fin"] }],
    ["recv.mgr", ["recv1"], "تنظیم گزارش ماهانه‌ی مطالبات", { due: at(9, 12), labels: ["doc"] }],
    ["tech.mgr", ["tech2"], "به‌روزرسانی ضدویروس همه‌ی رایانه‌ها", { status: "done", due: at(-2, 17), doneAt: ago(30 * H), cat: "tech" }],
    ["tech.mgr", ["tech1"], "جایگزینی موس و صفحه‌کلیدهای خراب", { due: at(4, 12), labels: ["buy"], cat: "tech" }],
    ["sup.mgr", ["sup1"], "پاسخ به درخواست‌های امروز", { due: at(0, 17), status: "doing", progress: 55, repeat: { every: "day", n: 1 } }],
    ["sup.mgr", ["sup1"], "دسته‌بندی درخواست‌های ماه گذشته", { status: "done", due: at(-4, 17), doneAt: at(-4, 15), labels: ["doc"] }],
    ["adm.mgr", ["adm1"], "تمدید بیمه‌ی ساختمان", { due: at(-2, 12), pri: "high", labels: ["urgent", "doc"], cat: "adm" }],
    ["adm.mgr", ["adm1"], "سفارش آب‌آشامیدنی و پذیرایی", { due: at(1, 10), repeat: { every: "week", n: 1, days: [0] }, labels: ["buy"] }],
    ["secretary", ["secretary"], "تنظیم صورت‌جلسه‌ی هیئت‌مدیره", { due: at(2, 16), labels: ["meet", "doc"] }],
    ["ceo", ["adm.mgr"], "فهرست کارهای نگهداری ساختمان فعلی", { status: "done", due: at(-6, 17), doneAt: at(-6, 16) }],
    ["ceo", ["tech.mgr", "fin.mgr"], "بررسی نیاز به رایانه‌های تازه", { due: at(10, 12), labels: ["buy"] }],
    ["ceo", ["sup.mgr"], "یادداشت محرمانه: ارزیابی واحد", { private: true, due: at(8, 12) }],
  ];
  for (const [by, to, title, x] of rows) task(by, to, title, x);

  // ---- chat ----
  const conv = (kind, title, x = {}) => { const c = { id: nx(db, "convs"), kind, title, team_id: null, direct_key: null, created_by: null, created_at: ago(20 * D), last_message_id: 0, last_message_at: null, channel: 0, open: 0, about: "", system: null, ...x }; db.convs.push(c); return c; };
  const join = (c, k, role = "member") => { if (!db.members.some(m => m.conversation_id === c.id && m.user_id === U[k])) db.members.push({ conversation_id: c.id, user_id: U[k], role, source: "manual", joined_at: c.created_at, last_read_id: 0, last_read_at: null, muted: 0 }); };
  const say = (c, k, body, t, x = {}) => { const m = { id: nx(db, "messages"), conversation_id: c.id, user_id: k ? U[k] : null, kind: k ? "text" : "system", body, reply_to: null, created_at: now - t, edited_at: null, deleted_at: null,
      poll_id: null, task_id: null, forward_of: null, forward_name: null, pinned_at: null, pinned_by: null, ...x };
    db.messages.push(m); if (m.created_at > (c.last_message_at ?? 0)) { c.last_message_id = m.id; c.last_message_at = m.created_at; }
    const mm = k && db.members.find(x => x.conversation_id === c.id && x.user_id === U[k]); if (mm && m.id > mm.last_read_id) { mm.last_read_id = m.id; mm.last_read_at = m.created_at; }
    for (const u of x.at || []) db.mentions.push({ message_id: m.id, user_id: U[u] }); delete m.at;
    return m; };
  const file = (c, k, name, type, size, t) => { const m = say(c, k, name, t, { kind: "file" });
    db.files.push({ id: nx(db, "files"), task_id: null, message_id: m.id, name, type, size, url: txt("فایل نمونه‌ی دمو: " + name), uploaded_by: U[k], created_at: m.created_at }); return m; };
  const poll = (c, k, question, opts, t, x = {}, votes = []) => { const p = { id: nx(db, "polls"), conversation_id: c.id, message_id: null, question, multi: 0, anonymous: 0, closes_at: null, closed_at: null, closed_by: null, created_by: U[k], created_at: now - t, ...x };
    db.polls.push(p); const o = opts.map((text, pos) => { const id = nx(db, "pollOptions"); db.pollOptions.push({ id, poll_id: p.id, text, pos }); return id; });
    const m = say(c, k, question, t, { poll_id: p.id }); p.message_id = m.id;
    for (const [u, i] of votes) db.pollVotes.push({ poll_id: p.id, option_id: o[i], user_id: U[u], at: now - t + 20 * M }); return m; };
  const pin = (m, k) => Object.assign(m, { pinned_at: m.created_at + 5 * M, pinned_by: U[k] });
  const unread = (c, n) => { const mm = db.members.find(x => x.conversation_id === c.id && x.user_id === me), ms = db.messages.filter(x => x.conversation_id === c.id).sort((a, b) => a.id - b.id);
    if (mm && ms.length > n) { const r = ms[ms.length - n - 1]; mm.last_read_id = r.id; mm.last_read_at = r.created_at; } };
  const teamConv = name => db.convs.find(c => c.kind === "team" && c.title === name);
  const tid = title => db.tasks.find(t => t.title === title)?.id ?? null;

  const mg = teamConv("مدیریت");
  for (const [k, b, t, x] of [["ceo", "سلام، صبح همه بخیر 🌤", 30 * H], ["secretary", "صبح بخیر. دستور جلسه‌ی شنبه را در گروه می‌گذارم.", 29.5 * H],
    ["ceo", "@مدیر سامانه گزارش واحدها از امروز در اَمرسا ثبت می‌شود؟", 28 * H, { at: ["owner"] }], ["owner", "بله، از امروز همه گزارش روزانه را همین‌جا می‌نویسند.", 27.5 * H],
    ["ceo", "عالی 👏", 27.4 * H], ["secretary", "دستور جلسه: ۱) جابه‌جایی دفتر ۲) استخدام پشتیبانی ۳) دوره‌ی آموزشی", 8 * H], ["ceo", "مورد چهارم: بازبینی قراردادها که عقب افتاده.", 7.5 * H],
    ["owner", "کارش را به اسم واحد مالی ثبت کردم.", 7 * H, { task_id: tid("تمدید قرارداد نگهداری تأسیسات") }], ["ceo", "ممنون، پیگیری کنید لطفاً 🙏", 6.8 * H]]) say(mg, k, b, t, x);
  pin(db.messages.find(m => m.conversation_id === mg.id && m.body.startsWith("دستور جلسه")), "secretary");
  file(mg, "secretary", "دستور-جلسه-شنبه.pdf", "application/pdf", 182000, 6.5 * H);
  poll(mg, "ceo", "جلسه‌ی ماهانه ساعت چند باشد؟", ["۹ صبح", "۱۰ صبح", "۱۱ صبح"], 6 * H, {}, [["secretary", 1], ["owner", 1], ["ceo", 0]]);
  say(mg, "secretary", "من ۱۰ را ترجیح می‌دهم چون اتاق جلسات آزاد است.", 5.5 * H);
  unread(mg, 3);

  const sales = teamConv("فروش");
  for (const [k, b, t] of [["sales.mgr", "برنامه‌ی تماس‌های این هفته را تقسیم کنیم.", 50 * H], ["sales1", "من پخش‌کننده‌های شمال و غرب.", 49 * H], ["sales2", "من هم شرق و جنوب 👍", 48.5 * H],
    ["sales.mgr", "متن صفحه‌ی خدمات وب‌سایت را هم من می‌نویسم؛ اگر پیشنهادی دارید بگویید.", 22 * H], ["sales1", "بخش پرسش‌های پرتکرار را هم بگذاریم خوب است.", 21 * H], ["sales2", "موافقم ✅", 20.5 * H]]) say(sales, k, b, t);
  unread(sales, 2);

  const fin = teamConv("مالی");
  for (const [k, b, t] of [["fin.mgr", "اسناد هزینه‌ی آذر تا پنجشنبه تطبیق شود.", 40 * H], ["fin1", "تا الان دو سوم کار انجام شده.", 39 * H], ["fin.mgr", "خوب است. قرارداد تأسیسات چه شد؟", 10 * H], ["fin1", "هنوز جواب نداده‌اند، فردا دوباره تماس می‌گیرم.", 9 * H]]) say(fin, k, b, t);
  file(fin, "fin1", "فهرست-اسناد-آذر.txt", "text/plain", 4200, 8 * H);

  const tech = teamConv("فنی");
  for (const [k, b, t] of [["tech.mgr", "پیمانکار شبکه فردا ساعت ۹ در ساختمان تازه است.", 26 * H], ["tech1", "من می‌روم، فهرست پریزها را هم می‌برم 🔌", 25.5 * H],
    ["tech2", "نسخه‌ی موبایل صفحه‌ی اصلی آماده است، لطفاً روی گوشی خودتان ببینید.", 4 * H], ["tech.mgr", "روی آیفون عالی است. فقط منو کمی بزرگ‌تر شود.", 3.5 * H], ["tech2", "باشد، تا عصر.", 3.4 * H]]) say(tech, k, b, t);
  file(tech, "tech2", "نمای-موبایل.png", "image/png", 356000, 3.3 * H);
  const sup = teamConv("پشتیبانی");
  for (const [k, b, t] of [["sup.mgr", "مصاحبه‌ی نفر سوم امروز ساعت ۱۶ است.", 5 * H], ["sup1", "اتاق کوچک را رزرو کردم.", 4.8 * H], ["sup.mgr", "ممنون 🙏", 4.7 * H]]) say(sup, k, b, t);
  const adm = teamConv("اداری");
  for (const [k, b, t] of [["adm.mgr", "سه استعلام باربری تا فردا لازم داریم.", 30 * H], ["adm1", "دو تا گرفتم، سومی امروز.", 6 * H]]) say(adm, k, b, t);
  const recv = teamConv("مطالبات");
  for (const [k, b, t] of [["recv.mgr", "گزارش ماهانه را از هفته‌ی بعد شروع می‌کنیم.", 33 * H], ["recv1", "چشم.", 32 * H]]) say(recv, k, b, t);

  const ann = db.convs.find(c => c.kind === "announce");
  const a1 = say(ann, "ceo", "📢 دوره‌ی آموزشی اَمرسا برای همه‌ی واحدها از هفته‌ی آینده برگزار می‌شود. برنامه به‌زودی اعلام می‌شود.", 3 * D);
  say(ann, "ceo", "📢 از اول ماه بعد واحدها به تدریج به دفتر تازه منتقل می‌شوند. زمان هر واحد را مدیرش اعلام می‌کند.", 2 * D);
  pin(say(ann, "ceo", "📢 یادآوری: گزارش روزانه تا ساعت ۱۷ در اَمرسا ثبت شود.", 9 * H), "ceo");
  unread(ann, 1);

  // the channel made by seed-chat: more posts, an anonymous poll, a closed poll with results
  const chn = db.convs.find(c => c.kind === "group" && c.channel);
  for (const k of ["owner", "secretary", "fin.mgr", "tech.mgr", "tech1", "sup.mgr", "sup1", "adm.mgr", "adm1", "recv1", "fin1", "sales2"]) join(chn, k);
  say(chn, "ceo", "🎉 به همکاران تازه‌ی واحد اداری خوش آمد می‌گوییم.", 4 * D);
  poll(chn, "ceo", "بیشتر کدام موضوع در دوره‌ی آموزشی باشد؟", ["کار با اَمرسا", "نامه‌نگاری اداری", "مدیریت زمان"], 2.5 * D, { closed_at: ago(D), closed_by: U.ceo },
    [["owner", 0], ["secretary", 1], ["fin.mgr", 0], ["tech.mgr", 0], ["sup.mgr", 2], ["adm.mgr", 1], ["tech1", 0], ["sup1", 0], ["fin1", 2]]);
  say(chn, null, "نظرسنجی بسته شد", D);
  poll(chn, "ceo", "از جای تازه‌ی دفتر چقدر راضی هستید؟ (بی‌نام)", ["خیلی راضی", "راضی", "نظری ندارم", "ناراضی"], 7 * H, { anonymous: 1, closes_at: at(3, 17) },
    [["secretary", 0], ["tech1", 1], ["sup1", 0], ["fin1", 2], ["adm1", 1]]);
  say(chn, "ceo", a1.body, 6 * H, { forward_of: a1.id, forward_name: "کامران رحیمی" });
  unread(chn, 2);

  // direct chats with the owner and a couple between others
  const dm = (a, b) => { const c = conv("direct", null, { direct_key: [U[a], U[b]].sort((x, y) => x - y).join(":"), created_by: U[a] }); join(c, a); join(c, b); return c; };
  const d1 = dm("ceo", "owner");
  for (const [k, b, t, xx] of [["ceo", "سلام، وقت داری امروز درباره‌ی دسترسی‌ها صحبت کنیم؟", 6 * H], ["owner", "سلام، بله ساعت ۱۱ خوب است؟", 5.8 * H], ["ceo", "عالی 👍", 5.7 * H],
    ["ceo", "یک چیز دیگر: حساب کاربری همکاران تازه‌ی پشتیبانی را هم آماده کن.", 2 * H], ["ceo", "@مدیر سامانه فهرست کاربران غیرفعال را هم بفرست.", 1.5 * H, { at: ["owner"] }]]) say(d1, k, b, t, xx);
  unread(d1, 2);
  const d2 = dm("tech.mgr", "owner");
  const q = say(d2, "tech.mgr", "نسخه‌ی تازه‌ی سامانه را روی رایانه‌ی پذیرش نصب کنیم یا صبر کنیم تا جابه‌جایی؟", 26 * H);
  say(d2, "owner", "همین هفته نصب کنید.", 25 * H, { reply_to: q.id });
  say(d2, "tech.mgr", "باشد، کارش را ثبت کردی؟", 24.5 * H);
  say(d2, "owner", "بله، این است:", 24 * H, { task_id: tid("نصب نسخه‌ی تازه‌ی سامانه روی رایانه‌ی پذیرش") });
  say(d2, "tech.mgr", "دیروز نشد، امروز عصر انجامش می‌دهیم 🙏", 40 * M); unread(d2, 1);
  const d3 = dm("secretary", "owner");
  for (const [k, b, t] of [["secretary", "نامه‌های این هفته برای امضا آماده است.", 4 * H], ["owner", "ممنون، تا فردا صبح امضا می‌کنم.", 3.9 * H]]) say(d3, k, b, t);
  file(d3, "secretary", "فهرست-نامه‌ها.txt", "text/plain", 2100, 3.8 * H);
  const d4 = dm("adm.mgr", "owner");
  say(d4, "adm.mgr", "نقشه‌ی چیدمان طبقه‌ی دوم را برایت فرستادم، لطفاً تأیید کن.", 3 * H); unread(d4, 1);
  const d5 = dm("sales1", "sales2"); say(d5, "sales1", "فهرست تماس‌ها را فرستادی؟", 3 * H); say(d5, "sales2", "آره، در گروه فروش.", 2.9 * H);
  const d6 = dm("fin.mgr", "owner"); say(d6, "fin.mgr", "دسترسی واحد مالی به گزارش‌ها درست است، ممنون.", 2 * D); say(d6, "owner", "خواهش می‌کنم 🌷", 2 * D - 10 * M);

  // a work group (not a team) and a task made from a chat message
  const g = conv("group", "هماهنگی جلسه‌ی ماهانه", { created_by: U.secretary });
  for (const [k, r] of [["secretary", "admin"], ["owner", "member"], ["ceo", "member"], ["sales.mgr", "member"], ["fin.mgr", "member"], ["tech.mgr", "member"], ["sup.mgr", "member"], ["adm.mgr", "member"]]) join(g, k, r);
  const gm = [];
  for (const [k, b, t, xx] of [["secretary", "هر واحد تا چهارشنبه گزارش یک‌صفحه‌ای بفرستد.", 28 * H], ["sales.mgr", "فروش آماده است.", 27 * H], ["fin.mgr", "مالی فردا.", 26 * H],
    ["tech.mgr", "فنی هم پنجشنبه صبح. وضعیت وب‌سایت و شبکه‌ی دفتر تازه را می‌گذارم.", 25 * H], ["sup.mgr", "@نگار صالحی گزارش پشتیبانی را با آمار مصاحبه‌ها می‌فرستم.", 5 * H, { at: ["secretary"] }],
    ["adm.mgr", "پذیرایی جلسه را هم من هماهنگ می‌کنم ☕", 2 * H]]) gm.push(say(g, k, b, t, xx));
  say(g, "secretary", "پاسخ به آقای یزدانی: ممنون، کافی است.", 24 * H, { reply_to: gm[3].id });
  const ft = task("secretary", ["secretary"], "جمع کردن گزارش یک‌صفحه‌ای واحدها", { due: at(2, 12), labels: ["meet", "doc"] }); ft.from_message_id = gm[0].id;
  say(g, "secretary", "این را کار کردم که یادم نرود 📝", 27.9 * H, { task_id: ft.id });
  unread(g, 3);
  for (const p of Object.values(projects)) { const c = db.convs.find(x => x.id === p.conversation_id);
    say(c, null, `${db.users.find(u => u.id === p.created_by).name} پروژه‌ی «${p.name}» را ساخت`, now - p.created_at); }
  const pw = db.convs.find(c => c.id === projects.web.conversation_id);
  say(pw, "tech.mgr", "طرح اولیه تأیید شد، فاز بعد نسخه‌ی موبایل است 🚀", 8 * D); say(pw, null, "یک کار برای بازبینی آماده است — نسخه‌ی موبایل صفحه‌ها", 4 * H);
  say(pw, "owner", "من امروز نگاه می‌کنم.", 3 * H); unread(pw, 1);
  const pm = db.convs.find(c => c.id === projects.move.conversation_id);
  say(pm, "adm.mgr", "زمان‌بندی انتقال هر واحد در نقشه‌ی پیوست است.", 3 * D); say(pm, "tech1", "شبکه طبقه‌ی دوم تا آخر هفته تمام می‌شود.", 20 * H);

  // ---- letters ----
  const letter = (from, subject, body, to, cc = [], t = 0, x = {}) => {
    const sent = x.draft ? null : now - t, l = { id: nx(db, "letters"), subject, body, priority: x.pri || "normal", reply_to: null, created_by: U[from], created_at: now - t, updated_at: now - t, sent_at: sent, state: x.closed ? "closed" : "open", closed_at: x.closed ? now - t / 2 : null, deleted_at: null };
    db.letters.push(l);
    for (const [list, kind] of [[to, "to"], [cc, "cc"]]) for (const u of list) db.lrec.push({ letter_id: l.id, user_id: U[u], kind, via_action: null, added_at: now - t, read_at: x.read?.includes(u) ? now - t + H : null, archived_at: null });
    for (const [name, type, size] of x.files || []) db.files.push({ id: nx(db, "files"), task_id: null, message_id: null, letter_id: l.id, name, type, size, url: txt("پیوست نمونه‌ی دمو: " + name), uploaded_by: U[from], created_at: now - t });
    for (const [k, decision, text, dt] of x.paraph || []) db.lact.push({ id: nx(db, "lact"), letter_id: l.id, user_id: U[k], kind: "paraph", decision, text, targets: [], due_at: null, task_id: null, at: now - t + dt });
    return l;
  };
  letter("adm.mgr", "درخواست تأیید چیدمان دفتر تازه", "با سلام\nنقشه‌ی چیدمان طبقه‌ی دوم برای بررسی و تأیید پیوست است.\nبا احترام", ["owner"], ["ceo"], 3 * H, { pri: "urgent", files: [["چیدمان-طبقه-دوم.pdf", "application/pdf", 640000]] });
  letter("secretary", "دعوت به جلسه‌ی ماهانه‌ی واحدها", "با سلام\nجلسه‌ی ماهانه شنبه ساعت ۱۰ در اتاق جلسات برگزار می‌شود. لطفاً گزارش واحد خود را همراه داشته باشید.", ["owner", "sales.mgr", "fin.mgr", "tech.mgr", "sup.mgr", "adm.mgr", "recv.mgr"], ["ceo"], 26 * H, { read: ["sales.mgr", "fin.mgr"] });
  letter("tech.mgr", "گزارش پیشرفت بازطراحی وب‌سایت", "با سلام\nطرح صفحه‌ی اصلی تأیید شده و نسخه‌ی موبایل در حال بازبینی است. جزئیات در پروژه ثبت است.", ["owner", "ceo"], [], 2 * D, { read: ["owner"], paraph: [["ceo", "approve", "ادامه دهید.", 5 * H]] });
  letter("fin.mgr", "درخواست بازبینی قرارداد نگهداری تأسیسات", "با سلام\nپیش‌نویس تمدید قرارداد برای بررسی حقوقی و تأیید پیوست است.", ["ceo"], ["owner"], 4 * D, { files: [["پیش‌نویس-قرارداد-تأسیسات.pdf", "application/pdf", 820000]], paraph: [["ceo", "reject", "بند زمان‌بندی دوباره نوشته شود.", 20 * H]], read: ["ceo", "owner"] });
  letter("sup.mgr", "معرفی نامزدهای مرحله‌ی نهایی استخدام", "با سلام\nسه نامزد مرحله‌ی دوم را گذرانده‌اند؛ خلاصه‌ی مصاحبه‌ها پیوست است.", ["ceo"], ["adm.mgr"], 8 * H, { files: [["خلاصه-مصاحبه‌ها.pdf", "application/pdf", 210000]] });
  letter("owner", "راهنمای ثبت گزارش روزانه در اَمرسا", "با سلام\nاز این هفته گزارش روزانه‌ی هر نفر تا ساعت ۱۷ در بخش «گزارش‌ها» ثبت شود. راهنمای کوتاه پیوست است.", ["sales.mgr", "fin.mgr", "tech.mgr", "sup.mgr", "adm.mgr", "recv.mgr"], ["ceo"], 3 * D, { read: ["sales.mgr", "fin.mgr", "tech.mgr", "sup.mgr"], files: [["راهنمای-گزارش-روزانه.txt", "text/plain", 3400]], paraph: [["tech.mgr", "approve", "به واحد ابلاغ شد.", 4 * H]] });
  letter("owner", "درخواست خرید کارتریج چاپگر", "با سلام\nبرای چاپگر طبقه‌ی اول دو کارتریج لازم است. لطفاً موافقت فرمایید.", ["adm.mgr"], ["fin1"], 30 * H, { read: ["adm.mgr"], paraph: [["adm.mgr", "approve", "موافقت شد.", 3 * H]], closed: true });
  letter("owner", "پیشنهاد زمان دوره‌ی آموزشی", "پیش‌نویس: دوره در دو نوبت صبح برگزار شود تا کار واحدها نخوابد…", ["ceo"], [], 2 * H, { draft: true });
  letter("owner", "گزارش دسترسی‌های سامانه", "پیش‌نویس: فهرست حساب‌های غیرفعال و نقش‌ها…", ["ceo"], ["secretary"], 50 * M, { draft: true });
  letter("recv.mgr", "گزارش اسناد دریافتی معوق", "با سلام\nفهرست اسناد معوق و وضعیت پیگیری هر کدام پیوست است.", ["fin.mgr"], ["owner"], 5 * D, { read: ["fin.mgr", "owner"], closed: true });
  // a referral in progress: the CEO sent a letter on to the owner with a due date and a task
  const rl = letter("adm.mgr", "برنامه‌ی زمان‌بندی جابه‌جایی واحدها", "با سلام\nزمان‌بندی پیشنهادی انتقال هر واحد پیوست است.", ["ceo"], [], 2 * D, { read: ["ceo"], files: [["زمان‌بندی-انتقال.pdf", "application/pdf", 300000]] });
  const rt = task("ceo", ["owner"], "ارجاع نامه: برنامه‌ی زمان‌بندی جابه‌جایی واحدها", { due: at(1, 12), unseen: true }); rt.letter_id = rl.id;
  const ra = { id: nx(db, "lact"), letter_id: rl.id, user_id: U.ceo, kind: "referral", decision: null, text: "بررسی و هماهنگی دسترسی‌ها پس از انتقال", targets: [U.owner], due_at: at(1, 12), task_id: rt.id, at: now - 30 * H };
  db.lact.push(ra); db.lrec.push({ letter_id: rl.id, user_id: U.owner, kind: "referral", via_action: ra.id, added_at: ra.at, read_at: null, archived_at: null });

  // today's daily reports from a few more people (once the work day has started)
  if (now - d0 > 9 * H) for (const [k, body] of [["owner", "دسترسی کاربران واحد اداری ثبت شد، با واحد فنی درباره‌ی نصب نسخه‌ی تازه جلسه داشتم."], ["tech1", "شبکه‌ی طبقه‌ی دوم: کابل‌کشی دو اتاق تمام شد."],
    ["sup1", "پاسخ به درخواست‌های امروز و هماهنگی مصاحبه‌ی نفر سوم."], ["fin1", "تطبیق اسناد هزینه‌ی آذر تا دو سوم جلو رفت."], ["adm.mgr", "استعلام دوم باربری رسید؛ نقشه‌ی چیدمان برای تأیید فرستاده شد."]]) {
    const day = dayKey(now), t = Math.min(now - 20 * M, d0 + 16 * H); if (!db.daily.some(r => r.user_id === U[k] && r.day === day)) db.daily.push({ id: nx(db, "daily"), user_id: U[k], day, body, created_at: t, updated_at: t }); }
  // the bell: a few unread notes for the owner
  const note = (kind, text, t, x = {}) => db.notes.push({ id: nx(db, "notes"), user_id: me, task_id: null, letter_id: null, report_day: null, kind, text, at: now - t, read_at: null, ...x });
  note("assigned", "کار تازه: بررسی گزارش عملکرد واحدها", 2 * H, { task_id: tid("بررسی گزارش عملکرد واحدها") });
  note("assigned", "کار تازه: تأیید چیدمان طبقه‌ی دوم", 3 * H, { task_id: tid("تأیید چیدمان طبقه‌ی دوم") });
  note("letter", "نامه‌ی تازه: درخواست تأیید چیدمان دفتر تازه", 3 * H, { letter_id: db.letters.find(l => l.subject === "درخواست تأیید چیدمان دفتر تازه").id });
  note("mention", "«کامران رحیمی» شما را نام برد", 1.5 * H, { conversation_id: d1.id });
}
