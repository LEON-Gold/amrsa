// Made-up minutes and notes for the busy demo (phase 3d). Fictional internal topics only: no prices, figures or outside claims.
// Called at the end of busyAll (seed-busy.js) with its helpers; decision tasks are made with busyAll's task() so they look like any other.
const H = 3600e3, D = 864e5, M = 60e3;
const nx = (db, k) => (db.seq[k] = (db.seq[k] || 0) + 1);
// a small picture for a note (SVG, drawn here; the demo keeps files as data: URLs)
const board = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270"><rect width="480" height="270" fill="#eaf1fb"/>
<rect x="30" y="30" width="130" height="210" rx="12" fill="#fff" stroke="#9db8e0"/><rect x="175" y="30" width="130" height="210" rx="12" fill="#fff" stroke="#9db8e0"/><rect x="320" y="30" width="130" height="210" rx="12" fill="#fff" stroke="#9db8e0"/>
<rect x="45" y="50" width="100" height="34" rx="6" fill="#ffd66b"/><rect x="45" y="96" width="100" height="34" rx="6" fill="#ffd66b"/><rect x="190" y="50" width="100" height="34" rx="6" fill="#8fd3a8"/>
<rect x="335" y="50" width="100" height="34" rx="6" fill="#9ec5ff"/><rect x="335" y="96" width="100" height="34" rx="6" fill="#9ec5ff"/><rect x="335" y="142" width="100" height="34" rx="6" fill="#9ec5ff"/></svg>`);

export function seedMinutes(db, now, { U, at, task }) {
  const conv = db.convs.find(c => c.kind === "team" && c.team_id === db.users.find(u => u.id === U["sales.mgr"])?.team_id) ?? null;
  const minute = (by, title, x) => {
    const id = nx(db, "minutes"), made = x.made ?? (x.held ?? now) - 2 * H, final = x.final != null;
    const m = { id, title, place: x.place || "", held_at: x.held ?? null, agenda: x.agenda || "", body: x.body || "", simple: x.simple ? 1 : 0, conversation_id: x.conv ?? null,
      status: final ? "final" : "draft", created_by: U[by], created_at: made, updated_at: final ? x.final : made + H, finalized_at: final ? x.final : null, deleted_at: null };
    db.minutes.push(m);
    const ev = (who, kind, t, data = {}) => db.mevents.push({ id: nx(db, "mevents"), minute_id: id, user_id: U[who], kind, data, at: t });
    ev(by, "created", made, { title });
    if (x.edited) ev(by, "edited", made + 40 * M, { fields: ["body", "decisions"] });
    (x.people || []).forEach(([who, attendance = "present", signed], pos) => db.mpeople.push({ id: nx(db, "mpeople"), minute_id: id, user_id: who.startsWith("~") ? null : U[who],
      name: who.startsWith("~") ? who.slice(1) : "", attendance, signed_at: final && signed ? x.final + (pos + 1) * 25 * M : null, pos }));
    (x.decisions || []).forEach(([text, who, due], pos) => {
      let task_id = null;
      if (final && who) { const t = task(by, [who], text, { made: x.final, due: due ?? null, desc: `از صورتجلسه «${title}»`, status: x.done?.includes(pos) ? "done" : undefined }); t.minute_id = id; task_id = t.id; }
      db.mdecisions.push({ id: nx(db, "mdecisions"), minute_id: id, text, assignee_id: who ? U[who] : null, due_at: due ?? null, task_id, pos });
    });
    for (const [name, type, size] of x.files || []) db.files.push({ id: nx(db, "files"), task_id: null, minute_id: id, name, type, size,
      url: "data:text/plain;charset=utf-8," + encodeURIComponent("فایل نمونه‌ی دمو: " + name), uploaded_by: U[by], created_at: made + 30 * M });
    if (final) { ev(by, "final", x.final, { tasks: db.mdecisions.filter(d => d.minute_id === id && d.task_id).length });
      for (const p of db.mpeople.filter(p => p.minute_id === id && p.signed_at)) db.mevents.push({ id: nx(db, "mevents"), minute_id: id, user_id: p.user_id, kind: "signed", data: {}, at: p.signed_at }); }
    return m;
  };

  const weekly = minute("ceo", "جلسه‌ی هفتگی مدیران", { held: at(-1, 9.5), final: at(-1, 12), place: "اتاق جلسات طبقه‌ی سوم", edited: true,
    agenda: "۱. مرور کارهای هفته‌ی گذشته\n۲. برنامه‌ی جابه‌جایی دفتر\n۳. نیروی تازه‌ی واحد پشتیبانی\n۴. موارد دیگر",
    body: "کارهای عقب‌افتاده‌ی هر واحد مرور شد. برای جابه‌جایی دفتر قرار شد واحد اداری زمان‌بندی نهایی را آماده کند. درخواست نیروی تازه‌ی پشتیبانی تأیید شد.",
    people: [["ceo", "present", 1], ["owner", "present"], ["sales.mgr", "present", 1], ["fin.mgr", "late", 1], ["tech.mgr", "present"], ["sup.mgr", "excused"], ["adm.mgr", "present", 1], ["secretary", "present", 1]],
    decisions: [["زمان‌بندی نهایی جابه‌جایی دفتر", "adm.mgr", at(3, 14)], ["آگهی استخدام کارشناس پشتیبانی", "sup.mgr", at(5, 14)],
      ["گزارش کارهای عقب‌افتاده‌ی واحد فنی", "tech.mgr", at(1, 16)], ["هماهنگی جلسه‌ی بعد با همه‌ی مدیران", "secretary", at(6, 10)], ["بررسی دوباره‌ی فهرست تجهیزات در جلسه‌ی بعد"]],
    files: [["دستور جلسه.pdf", "application/pdf", 182000]] });
  minute("adm.mgr", "هماهنگی جابه‌جایی دفتر", { held: at(-4, 10), final: at(-4, 13), place: "دفتر واحد اداری",
    agenda: "چیدمان طبقه‌ی دوم، باربری، دسترسی‌ها", body: "نقشه‌ی چیدمان تازه بررسی شد. دو استعلام باربری گرفته می‌شود. دسترسی کاربران پس از انتقال با واحد فنی هماهنگ می‌شود.",
    people: [["adm.mgr", "present", 1], ["owner", "present", 1], ["tech.mgr", "present", 1], ["adm1", "present", 1], ["~نماینده‌ی ساختمان", "present"]],
    decisions: [["دریافت دو استعلام باربری", "adm1", at(-1, 14)], ["هماهنگی دسترسی‌ها پس از انتقال", "tech.mgr", at(4, 12)], ["نقشه‌ی چیدمان برای تأیید مدیرعامل", "adm.mgr", at(0, 17)]], done: [0],
    files: [["نقشه‌ی چیدمان.png", "image/png", 420000], ["فهرست اتاق‌ها.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", 36000]] });
  minute("sales.mgr", "جلسه‌ی تیم فروش", { held: at(-2, 15), final: at(-2, 17), place: "اتاق فروش", conv: conv?.id ?? null,
    agenda: "پیگیری مشتریان این ماه و تقسیم کار", body: "فهرست مشتریانی که پاسخ نداده‌اند مرور و بین اعضای تیم تقسیم شد.",
    people: [["sales.mgr", "present", 1], ["sales1", "present", 1], ["sales2", "late"], ["owner", "late"]],
    decisions: [["تماس دوباره با مشتریان بی‌پاسخ", "sales1", at(1, 12)], ["به‌روزرسانی فهرست مشتریان", "sales2", at(2, 12)]] });
  minute("sup.mgr", "جلسه‌ی کوتاه پشتیبانی", { held: at(0, 9), final: at(0, 9.5), simple: true,
    body: "درخواست‌های باز دیروز مرور شد. دو درخواست به واحد فنی سپرده شد.",
    people: [["sup.mgr", "present", 1], ["sup1", "present", 1], ["owner", "absent"]],
    decisions: [["پاسخ به درخواست‌های باز تا پایان روز", "sup1", at(0, 17)]] });
  minute("owner", "بازبینی نسخه‌ی تازه‌ی وب‌سایت", { held: at(1, 11), place: "اتاق جلسات طبقه‌ی سوم",
    agenda: "۱. صفحه‌های تازه\n۲. فرم تماس\n۳. زمان انتشار", body: "",
    people: [["owner", "present"], ["tech.mgr", "present"], ["tech1", "present"], ["tech2", "present"], ["sales.mgr", "present"]],
    decisions: [["فهرست ایرادهای صفحه‌ی اصلی", "tech1", at(3, 12)], ["متن صفحه‌ی درباره‌ی ما", "sales.mgr", at(4, 12)]] });
  minute("adm.mgr", "برنامه‌ریزی آموزش کارکنان تازه", { held: at(2, 10), place: "اتاق آموزش",
    agenda: "برنامه‌ی هفته‌ی اول، معرفی واحدها، راهنمای سامانه",
    people: [["adm.mgr", "present"], ["owner", "present"], ["sup.mgr", "present"], ["~مربی آموزش", "present"]],
    decisions: [["تهیه‌ی راهنمای هفته‌ی اول", "adm1", at(5, 12)]] });
  // the bell: the owner is asked to sign the weekly minute
  db.notes.push({ id: nx(db, "notes"), user_id: U.owner, task_id: null, letter_id: null, report_day: null, minute_id: weekly.id, kind: "minute",
    text: `${db.users.find(u => u.id === U.ceo).name}: لطفاً صورتجلسه «${weekly.title}» را امضا کنید`, at: now - 20 * H, read_at: null });

  // ---- «یادداشت‌های من» for the owner ----
  const note = (x, ago) => { const id = nx(db, "mynotes"), t = now - ago;
    db.mynotes.push({ id, user_id: U.owner, title: x.title || "", body: x.body || "", items: x.items || [], color: x.color || "default", pinned: x.pinned ? 1 : 0, archived: x.archived ? 1 : 0,
      labels: x.labels || [], trashed_at: x.trash ? now - 2 * D : null, created_at: t - D, updated_at: t });
    if (x.image) db.files.push({ id: nx(db, "files"), task_id: null, note_id: id, name: x.image, type: "image/svg+xml", size: board.length, url: "data:image/svg+xml;charset=utf-8," + board, uploaded_by: U.owner, created_at: t });
  };
  note({ title: "کارهای امروز", items: [{ text: "امضای صورتجلسه‌ی هفتگی", done: false }, { text: "پاسخ به نامه‌ی واحد اداری", done: true }, { text: "تأیید چیدمان طبقه‌ی دوم", done: false }, { text: "تماس با واحد فنی", done: true }], color: "yellow", pinned: true, labels: ["کار"] }, 20 * M);
  note({ title: "ایده‌های جلسه‌ی بعد", body: "یک بخش ثابت برای مرور کارهای عقب‌افتاده.\nهر واحد فقط سه مورد مهم بیاورد.\nجلسه سر ساعت تمام شود.", color: "blue", pinned: true, labels: ["جلسه", "ایده"] }, 2 * H);
  note({ title: "چیدمان پیشنهادی تخته‌ی کارها", body: "ستون‌ها: در صف، در حال انجام، انجام شد.", image: "تخته.svg", color: "teal", labels: ["ایده"] }, 5 * H);
  note({ title: "خرید اداری", items: [{ text: "کاغذ چاپگر", done: false }, { text: "پوشه‌ی بایگانی", done: false }, { text: "باتری کنترل اتاق جلسات", done: true }], color: "orange", labels: ["خرید"] }, 9 * H);
  note({ title: "شماره‌های داخلی تازه", body: "پس از جابه‌جایی دفتر شماره‌های داخلی عوض می‌شود؛ فهرست تازه را از واحد اداری بگیرم.", color: "green", labels: ["کار"] }, D);
  note({ body: "قبل از انتشار نسخه‌ی تازه‌ی وب‌سایت، فرم تماس را خودم یک بار امتحان کنم.", color: "red", labels: ["وب‌سایت"] }, 1.3 * D);
  note({ title: "کتاب‌هایی که باید بخوانم", items: [{ text: "مدیریت زمان", done: true }, { text: "ارتباط مؤثر در تیم", done: false }, { text: "تصمیم‌گیری در جلسه", done: false }], color: "purple", labels: ["شخصی"] }, 2 * D);
  note({ title: "پرسش‌های مصاحبه‌ی پشتیبانی", items: [{ text: "تجربه‌ی کار با مشتری ناراضی", done: false }, { text: "کار در شیفت عصر", done: false }, { text: "آشنایی با سامانه‌های تیکت", done: false }], color: "pink", labels: ["جلسه"] }, 2.5 * D);
  note({ title: "یادآوری", body: "پنجشنبه: مرور گزارش‌های روزانه‌ی هفته.", color: "gray" }, 3 * D);
  note({ title: "نکته‌های آموزش کارکنان تازه", body: "روز اول: معرفی واحدها و ساخت حساب در اَمرسا.\nروز دوم: آشنایی با وظایف و گفتگو.", labels: ["کار"] }, 4 * D);
  note({ title: "فهرست جلسه‌های پاییز", body: "جلسه‌های فصل گذشته بایگانی شد.", color: "default", archived: true, labels: ["جلسه"] }, 12 * D);
  note({ title: "پیش‌نویس قدیمی", body: "این یادداشت دیگر لازم نیست.", trash: true }, 6 * D);
}
