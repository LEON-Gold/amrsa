// Talking to the server: JSON in and out, the session cookie goes by itself. Errors become Persian sentences.
// Every call of the page goes through api() — the seam where demo mode swaps in the in-browser mock (ADR-017).
import { DEMO } from "./config.js";
const WORDS = {
  no_letter: "این نامه پیدا نشد یا دسترسی نداری", already_sent: "این نامه فرستاده شده و دیگر عوض نمی‌شود", no_recipient: "دست‌کم یک گیرنده لازم است",
  bad_subject: "موضوع نامه را بنویس (تا ۲۰۰ حرف)", bad_body: "متن نامه خیلی بلند است", bad_to: "گیرنده درست نیست (شاید غیرفعال شده)", bad_cc: "رونوشت درست نیست",
  bad_decision: "تأیید یا عدم تأیید را انتخاب کن", too_many_files: "یک نامه حداکثر ۱۰ پیوست دارد", bad_text: "یادداشت خیلی بلند است", bad_box: "این صندوق وجود ندارد",
  bad_login: "نام کاربری یا رمز درست نیست", too_many: "تلاش زیاد بود؛ کمی بعد دوباره امتحان کن", login: "دوباره وارد شو",
  not_allowed: "اجازه‌ی این کار را نداری", admin_only: "فقط مدیر سامانه", no_task: "این کار پیدا نشد یا دسترسی نداری",
  bad_title: "عنوان را بنویس (تا ۲۰۰ حرف)", bad_assignees: "مسئول انجام را درست انتخاب کن", bad_due: "مهلت درست نیست", bad_remind: "زمان یادآوری درست نیست",
  bad_username: "نام کاربری: ۳ تا ۳۲ حرف انگلیسی یا عدد", weak_password: "رمز دست‌کم ۸ حرف", username_taken: "این نام کاربری گرفته شده",
  bad_name: "نام را بنویس", bad_role: "نقش درست نیست", bad_team: "تیم درست نیست", team_exists: "این تیم هست", bad_old: "رمز فعلی درست نیست",
  keep_own_account: "حساب خودت را نمی‌توانی غیرفعال کنی", keep_own_admin: "مدیر بودن خودت را نمی‌توانی برداری",
  bad_type: "این نوع فایل پذیرفته نیست (عکس، PDF، ورد، اکسل، پاورپوینت، متن، zip)", too_large: "فایل بزرگ‌تر از ۱۰ مگابایت است",
  bad_comment: "متن نظر خالی است", bad_checklist: "متن مورد خالی است", too_many_files: "پیوست‌ها زیاد شده",
  owner_only: "این کار فقط با مالک سامانه است", quota: "سهم فایل شما (۵۰۰ مگابایت) پر شده", busy: "سرور شلوغ است؛ چند ثانیه بعد امتحان کن",
  bad_path: "نشانی درست نیست",
  // 3b projects (engineering/API-3b.md)
  no_project: "این پروژه پیدا نشد یا عضوش نیستی", bad_project: "پروژه درست نیست (باید عضوش باشی)", bad_list: "ستون درست نیست", bad_start: "شروع باید پیش از مهلت باشد",
  bad_pos: "جای کارت درست نیست", bad_status: "وضعیت درست نیست", bad_members: "اعضا را درست انتخاب کن", need_manager: "پروژه دست‌کم یک مدیر می‌خواهد",
  last_list: "پروژه دست‌کم یک ستون می‌خواهد", no_list: "این ستون پیدا نشد", bad_rule: "قانون درست نیست؛ «وقتی» و دست‌کم یک «آنگاه» را کامل کن", no_rule: "این قانون پیدا نشد",
  bad_button: "نام دکمه را بنویس (تا ۳۰ حرف)", no_button: "این دکمه پیدا نشد", bad_import: "ردیفی برای ورود نیست (حداکثر ۵۰۰ ردیف)",
  project_group: "گروه پروژه از خود پروژه پیروی می‌کند؛ اعضا و نام را در پروژه عوض کن", bad_end: "پایان باید بعد از شروع باشد",
  day_closed: "روز عوض شده؛ گزارش آن روز بسته شد", too_fast: "کمی آهسته‌تر؛ چند ثانیه بعد دوباره ذخیره کن", bad_day: "تاریخ درست نیست",
  bad_range: "بازه‌ی تاریخ درست نیست", range_too_long: "بازه حداکثر ۹۳ روز است", bad_days: "تعداد روزها درست نیست", no_person: "این همکار پیدا نشد یا دسترسی نداری",
  bad_label: "برچسب درست نیست (حداکثر ۱۰ برچسب)", label_exists: "این برچسب هست", bad_color: "رنگ درست نیست", no_label: "این برچسب پیدا نشد",
  bad_category: "دسته درست نیست", category_exists: "این دسته هست", no_category: "این دسته پیدا نشد", bad_weight: "وزن باید ۱ تا ۱۰ باشد",
  bad_repeat: "تکرار درست نیست (کار تکراری مهلت می‌خواهد)", bad_remind_every: "یادآوری تکراری درست نیست", bad_sort: "ترتیب درست نیست", bad_view: "این فهرست وجود ندارد",
  bad_template: "الگو درست نیست", no_template: "این الگو پیدا نشد", bad_field: "یکی از فیلدها درست نیست", field_required: "یک فیلد لازم خالی است",
  server: "خطای سرور؛ دوباره امتحان کن", offline: "اتصال برقرار نیست",
};
export const say = code => WORDS[code] || "کار انجام نشد";
export class ApiError extends Error { constructor(status, code, data) { super(say(code)); this.status = status; this.code = code; this.data = data; } }

let onLogout = () => {};
export const whenLoggedOut = fn => { onLogout = fn; };

// where a file opens: the server's guarded download, or (demo) the stored data URL
export const fileHref = f => f.url || `/api/files/${f.id}`;

let demo = null;   // js/demo/ is loaded only in demo mode, so the real app never ships its code path
export async function api(path, { method = "GET", body, raw, headers = {} } = {}) {
  if (DEMO) {
    demo ??= (await import("./demo/server.js")).handle;
    const { status, data } = await demo(path, { method, body, raw, headers });
    if (status === 401 && path !== "/api/login") { onLogout(); throw new ApiError(401, "login"); }
    if (status >= 400) throw new ApiError(status, data.error || "server", data);
    return data;
  }
  let r;
  try {
    r = await fetch(path, { method, credentials: "same-origin", headers: raw ? headers : { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  } catch { throw new ApiError(0, "offline"); }
  const data = (r.headers.get("content-type") || "").includes("json") ? await r.json().catch(() => ({})) : {};
  if (r.status === 401 && path !== "/api/login") { onLogout(); throw new ApiError(401, "login"); }
  if (!r.ok) throw new ApiError(r.status, data.error || "server", data);
  return data;
}
