// Made-up letters for the demo: one waiting for the sales manager, one to the CEO with a paraph, one draft.
import { welcomeLetter } from "./welcome.js";
// Also adds letters to a demo saved before letters existed.
export function seedLetters(db, now) {
  if (db.letters) return db;
  Object.assign(db, { letters: [], lrec: [], lact: [] });
  const next = k => (db.seq[k] = (db.seq[k] || 0) + 1);
  const U = Object.fromEntries(db.users.map(u => [u.username, u.id]));
  const letter = (from, subject, body, to, cc = [], ago = 0, sent = true, priority = "normal") => {
    const t = now - ago, l = { id: next("letters"), subject, body, priority, reply_to: null, created_by: U[from], created_at: t, updated_at: t, sent_at: sent ? t : null, state: "open", closed_at: null, deleted_at: null };
    db.letters.push(l);
    for (const u of to) db.lrec.push({ letter_id: l.id, user_id: U[u], kind: "to", via_action: null, added_at: t, read_at: null, archived_at: null });
    for (const u of cc) db.lrec.push({ letter_id: l.id, user_id: U[u], kind: "cc", via_action: null, added_at: t, read_at: null, archived_at: null });
    return l;
  };
  letter("sales1", "درخواست نمونه‌ی محصول برای نمایشگاه", "با سلام\nبرای غرفه‌ی نمایشگاه ماه آینده، ۲۰ بسته نمونه لازم است. لطفاً موافقت فرمایید.", ["sales.mgr"], ["fin1"], 6 * 3600e3, true, "urgent");
  const b = letter("sales.mgr", "گزارش فروش فصل پاییز", "گزارش پیوست برای بررسی و تأیید تقدیم می‌شود.", ["ceo"], [], 26 * 3600e3);
  db.lrec.find(r => r.letter_id === b.id && r.user_id === U.ceo).read_at = now - 20 * 3600e3;
  db.lact.push({ id: next("lact"), letter_id: b.id, user_id: U.ceo, kind: "paraph", decision: "approve", text: "تأیید شد؛ در جلسه‌ی ماهانه مطرح شود.", targets: [], due_at: null, task_id: null, at: now - 19 * 3600e3 });
  letter("secretary", "هماهنگی جلسه‌ی هیئت‌مدیره", "پیش‌نویس دعوت‌نامه…", ["ceo"], [], 3600e3, false);
  for (const u of db.users.filter(x => x.active)) welcomeLetter(db, u.id, now - 3 * 864e5);   // 3c: one welcome letter each
  return db;
}
