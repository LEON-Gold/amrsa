// Chat search (3c, T3c-9; contract: engineering/API-3c.md «GET /api/chat/search»).
// searchDialog({ conv, people, onPick }): conv = one room (the search inside it) or null (all my chats, from the list);
// people = who to offer in «فرستنده» (the room's members; all colleagues when null); onPick(conversation id, message id).
// Words, writer, type and a Jalali date range; hits are marked with <mark> on escaped text (fa.js snippet, like letters).
import { api } from "../api.js";
import { esc, $, $$, icon } from "../ui.js";
import { fmtDate, fmtTime, dayStart } from "../jalali.js";
import { dueHtml, dueField } from "../datefield.js";
import { searchWords, snippet } from "../fa.js";
import { state } from "../app.js";

const TYPES = [["", "همه‌ی پیام‌ها"], ["text", "متن"], ["file", "فایل"], ["image", "عکس"], ["link", "پیوند"], ["poll", "نظرسنجی"], ["task", "کار"]];
const WORDS = { bad_search: "دست‌کم دو حرف بنویس یا یک فیلتر انتخاب کن", no_conversation: "این گفتگو پیدا نشد" };
const marked = s => String(s).split("\u0002").map((part, i) => { if (!i) return esc(part); const [hit, rest = ""] = part.split("\u0003"); return `<mark>${esc(hit)}</mark>${esc(rest)}`; }).join("");

// the text a hit is shown with: the body, or what a poll / task card / file says
const textOf = m => m.poll ? m.poll.question : m.task && !m.task.gone ? (m.task.hidden_title ? "کار خصوصی" : m.task.title) : m.file ? m.file.name : m.body || "";
const typeIcon = m => m.poll ? "list" : m.task ? "tasks" : m.kind === "file" ? "clip" : "";

export function searchDialog({ conv = null, people = null, onPick }) {
  const who = (people || state.people).slice().sort((a, b) => a.name.localeCompare(b.name, "fa"));
  const d = document.createElement("dialog");
  d.className = "ch-sdlg";
  d.innerHTML = `<form novalidate><div class="dlg-h"><h2>${conv ? `جستجو در «${esc(conv.title)}»` : "جستجو در همه‌ی گفتگوها"}</h2>
      <button type="button" class="btn ghost small" data-x aria-label="بستن">${icon("x")}</button></div>
    <div class="ch-sf">
      <div class="row"><input class="in grow" name="q" type="search" maxlength="100" placeholder="چه بنویسم؟" aria-label="واژه‌ها" enterkeyhint="search">
        <button class="btn primary" type="submit">جستجو</button>
        <button type="button" class="btn ghost small" data-more-f aria-expanded="false">فیلترها</button></div>
      <div class="ch-sf-x" hidden>
        <div class="row"><div class="grow"><label class="f" for="cs-u">فرستنده</label><select class="in" id="cs-u" name="user"><option value="">همه</option>
            ${who.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div>
          <div class="grow"><label class="f" for="cs-t">نوع</label><select class="in" id="cs-t" name="type">${TYPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></div></div>
        <label class="f">از تاریخ</label>${dueHtml("sfrom", null)}
        <label class="f">تا تاریخ</label>${dueHtml("sto", null)}
      </div></div>
    <div class="ch-sr-wrap" aria-live="polite"><p class="dim pad center" id="cs-hint">واژه‌ای بنویس یا فیلتری انتخاب کن</p><ul class="ch-srs" id="cs-res"></ul>
      <button type="button" class="btn ghost small older" id="cs-more" hidden>نتیجه‌های قدیمی‌تر</button></div></form>`;
  document.body.append(d);
  const f = $("form", d), res = $("#cs-res", d), hint = $("#cs-hint", d), more = $("#cs-more", d), extra = $(".ch-sf-x", d);
  // the shared date field is a deadline picker: keep «امروز» and «تاریخ دیگر», call «بدون مهلت» «هر زمان»
  $$(".duef", d).forEach(b => { $$('[data-k="1"], [data-k="2"]', b).forEach(c => c.remove()); const n = $('[data-k="none"]', b); if (n) n.textContent = "هر زمان"; });
  const getFrom = dueField(d, "sfrom", null), getTo = dueField(d, "sto", null);
  const close = () => { d.close(); d.remove(); };
  $$("[data-x]", d).forEach(b => b.addEventListener("click", close));
  d.addEventListener("cancel", e => { e.preventDefault(); close(); });
  $("[data-more-f]", d).addEventListener("click", e => { extra.hidden = !extra.hidden; e.currentTarget.setAttribute("aria-expanded", String(!extra.hidden)); });

  let words = [], params = null, last = null, busy = false, seq = 0;
  const query = () => {
    const p = new URLSearchParams(), q = f.q.value.trim();
    if (q) p.set("q", q);
    if (conv) p.set("conversation", conv.id);
    if (f.user.value) p.set("user", f.user.value);
    if (f.type.value) p.set("type", f.type.value);
    const a = getFrom(), b = getTo();
    if (a != null) p.set("from", dayStart(a));
    if (b != null) p.set("to", dayStart(b) + 864e5 - 1);
    if (a != null && b != null && dayStart(a) > dayStart(b)) return "«از تاریخ» باید پیش از «تا تاریخ» باشد";
    if (q.length < 2 && [...p.keys()].every(k => k === "conversation" || k === "q")) return WORDS.bad_search;
    return p;
  };
  const run = async (append) => {
    if (busy && append) return;
    const p = append ? new URLSearchParams(params) : query();
    if (typeof p === "string") { res.innerHTML = ""; more.hidden = true; hint.hidden = false; hint.textContent = p; return; }
    if (append) p.set("before", last); else { params = p.toString(); words = searchWords(f.q.value); }
    const my = ++seq; busy = true;
    let r; try { r = await api("/api/chat/search?" + p); }
    catch (x) { if (my === seq) { hint.hidden = false; hint.textContent = WORDS[x.code] || x.message; } return; }
    finally { busy = false; }
    if (my !== seq || !d.isConnected) return;
    const rows = r.results.map(row).join("");
    if (append) res.insertAdjacentHTML("beforeend", rows); else res.innerHTML = rows;
    last = r.results.at(-1)?.message.id ?? last; more.hidden = !r.more;
    hint.hidden = !!res.children.length; if (!res.children.length) hint.textContent = "چیزی پیدا نشد";
  };
  const row = ({ message: m, conversation: c }) => {
    const t = textOf(m), snip = words.length ? snippet([t], words) : "";
    const body = snip ? marked(snip) : esc(t.length > 140 ? t.slice(0, 140) + "…" : t);
    return `<li><button type="button" class="ch-sr" data-cid="${c.id}" data-mid="${m.id}">
      <span class="ch-sr-h">${conv ? "" : `<b>${esc(c.title)}</b>`}<span>${esc(m.user_name || "")}</span><span class="dim">${fmtDate(m.created_at, true)} · ${fmtTime(m.created_at)}</span></span>
      <span class="ch-sr-b">${typeIcon(m) ? icon(typeIcon(m)) : ""}${body || '<span class="dim">پیام</span>'}</span></button></li>`;
  };
  f.addEventListener("submit", e => { e.preventDefault(); run(false); });
  let t; f.q.addEventListener("input", () => { clearTimeout(t); if (f.q.value.trim().length >= 2) t = setTimeout(() => run(false), 400); });
  more.addEventListener("click", () => run(true));
  res.addEventListener("click", e => {
    const b = e.target.closest("[data-mid]"); if (!b) return;
    close(); onPick?.(+b.dataset.cid, +b.dataset.mid);
  });
  d.showModal(); f.q.focus();
  return { close };
}
