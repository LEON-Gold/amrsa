// Pick chats and share into them (phase 3c, T3c-12, API-3c «Routes: tasks and chat»).
// pickConversations() is also used by chat.js (amrsa-builder-2) for forwarding a message.
// Only rooms where I may post are offered (`can.post`); the help room never. Everything from the server is escaped.
import { api } from "../api.js";
import { esc, $, $$, icon, avatar, toast, dialog } from "../ui.js";
import { fa } from "../jalali.js";

const MAX = 10;   // API-3c: 1..10 targets
const fold = s => String(s || "").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/‌/g, " ").trim().toLowerCase();
const KIND_ICON = { group: "users", team: "users", channel: "bell", announce: "bell", help: "chat" };
const face = c => c.kind === "direct" ? avatar(c.title, "s") : `<span class="avatar grp s">${icon(KIND_ICON[c.kind] || "users")}</span>`;
const postable = c => !!c.can?.post && c.kind !== "help";

// the shared picker; note: true adds a text box. Resolves { ids, note } or null when cancelled.
function pick({ title = "انتخاب گفتگو", ok = "ارسال", filter, note = false, noteLabel = "یادداشت (اختیاری)" } = {}) {
  return new Promise(async resolve => {
    let list;
    try { list = (await api("/api/chat/conversations")).conversations.filter(c => postable(c) && (!filter || filter(c))); }
    catch (x) { toast(x.message); resolve(null); return; }
    let result = null;
    const { el } = dialog({ title, ok,
      body: list.length ? `<input class="in sh-find" type="search" placeholder="جستجوی گفتگو…" aria-label="جستجوی گفتگو">
        <ul class="sh-list">${list.map(c => `<li data-name="${esc(c.title)}"><label class="sh-row"><input type="checkbox" name="to" value="${c.id}">${face(c)}<span class="grow">${esc(c.title)}</span></label></li>`).join("")}</ul>
        <div class="dim sh-count" aria-live="polite">هنوز گفتگویی انتخاب نشده</div>
        ${note ? `<label class="f" for="sh-note">${esc(noteLabel)}</label><textarea class="in sh-note" id="sh-note" name="note" maxlength="1000" rows="2"></textarea>` : ""}`
        : `<div class="empty">${icon("chat")}<p>گفتگویی نیست که بتوانی در آن پیام بگذاری</p></div>`,
      onOpen: d => {
        if (!list.length) d.querySelector('[value="ok"]').hidden = true;
        const find = $(".sh-find", d), count = $(".sh-count", d);
        find?.addEventListener("input", () => { const q = fold(find.value); $$(".sh-list li", d).forEach(li => { li.hidden = !!q && !fold(li.dataset.name).includes(q); }); });
        $$('input[name="to"]', d).forEach(x => x.addEventListener("change", () => {
          const n = $$('input[name="to"]:checked', d).length;
          if (n > MAX) { x.checked = false; toast(`حداکثر ${fa(MAX)} گفتگو`); return; }
          count.textContent = n ? `${fa(n)} گفتگو انتخاب شد` : "هنوز گفتگویی انتخاب نشده";
        }));
      },
      onOk: f => {
        const ids = $$('input[name="to"]:checked', f).map(x => +x.value);
        if (!ids.length) return "دست‌کم یک گفتگو را انتخاب کن";
        result = { ids, note: note ? f.note.value.trim() : "" };
      } });
    el.addEventListener("close", () => resolve(result));
  });
}

// Promise of the chosen conversation ids ([] when cancelled). filter(conv) narrows the list further.
export async function pickConversations({ title, ok, filter } = {}) {
  const r = await pick({ title, ok, filter });
  return r ? r.ids : [];
}

// «ارسال به گفتگو» on the task page: the task's card goes to the chosen rooms (all or nothing), with an optional note.
// A masked task (hidden_title) can't be shared (403 not_allowed); the button is not shown for it.
export async function shareTaskDialog(task) {
  const r = await pick({ title: "ارسال کار به گفتگو", ok: "ارسال", note: true, noteLabel: "پیام همراه (اختیاری)" });
  if (!r) return null;
  try {
    const out = await api(`/api/tasks/${task.id}/share`, { method: "POST", body: { to: r.ids, ...(r.note ? { note: r.note } : {}) } });
    toast(r.ids.length > 1 ? `به ${fa(r.ids.length)} گفتگو فرستاده شد` : "به گفتگو فرستاده شد");
    return out;
  } catch (x) { toast(x.message); return null; }
}
