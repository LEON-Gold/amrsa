// The emoji picker (3c, T3c-8): a built-in list, no network, no images (the phone's own emoji font draws them).
// emojiPicker(anchor, onPick): opens a small panel next to anchor (a bottom sheet on a phone); onPick(emoji) per tap.
// insertAtCursor(textarea, text): puts text where the cursor is and keeps the cursor after it.
import { esc } from "./ui.js";

const GROUPS = [
  ["چهره‌ها", "😀 😃 😄 😁 😆 😅 😂 🙂 😉 😊 😇 🥰 😍 😘 😋 😜 🤗 🤔 🤨 😐 😑 😶 🙄 😏 😌 😔 😴 😷 🤒 😎 🤓 😕 😟 🙁 😮 😲 😳 🥺 😢 😭 😤 😠 😡 🤯 😱 😓 🥳 🤝"],
  ["دست‌ها", "👍 👎 👌 ✌️ 🤞 👏 🙌 🙏 💪 👋 ✋ 👉 👈 👆 👇 ☝️ ✍️ 🫡"],
  ["کار", "✅ ☑️ ❌ ⭕ ❗ ❓ ⚠️ 📌 📍 📎 📝 📄 📁 📂 📅 📆 ⏰ ⏳ 📊 📈 📉 💼 🗂️ 🖊️ ✏️ 📞 📱 💻 🖨️ 📦 🚚 🏭 🔧 🔒 🔑 💡 🔔 📣 🎯 🚀 🏁"],
  ["نمادها", "❤️ 💚 💙 💛 🧡 💜 🤍 ⭐ 🌟 ✨ 🔥 💯 🎉 🎊 🎁 🌹 🌷 🌸 ☀️ 🌙 ☕ 🍵 🍰 🏆 🥇 👀 💬 ➕ ➖ ✔️ 🔴 🟢 🟡 🔵"],
];
const LIST = GROUPS.map(([name, s]) => [name, s.split(" ")]);

let open = null;   // the one open panel: { el, done }
export function closeEmoji() { if (!open) return; const o = open; open = null; o.el.remove(); removeEventListener("pointerdown", o.away, true); removeEventListener("keydown", o.key, true); }

export function emojiPicker(anchor, onPick) {
  if (open) { const same = open.anchor === anchor; closeEmoji(); if (same) return; }
  const el = document.createElement("div");
  el.className = "ch-emoji"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "شکلک‌ها");
  el.innerHTML = `<div class="ch-emoji-tabs" role="tablist">${LIST.map(([n], i) => `<button type="button" role="tab" class="chip${i ? "" : " on"}" data-g="${i}">${esc(n)}</button>`).join("")}</div>
    <div class="ch-emoji-grid">${grid(0)}</div>`;
  document.body.append(el);
  place(el, anchor);
  el.addEventListener("pointerdown", e => e.preventDefault());   // keep the textarea's cursor and the phone keyboard
  el.addEventListener("click", e => {
    const t = e.target.closest("[data-g]");
    if (t) { el.querySelectorAll("[data-g]").forEach(b => b.classList.toggle("on", b === t)); el.querySelector(".ch-emoji-grid").innerHTML = grid(+t.dataset.g); return; }
    const b = e.target.closest("[data-e]"); if (b) onPick(b.dataset.e);
  });
  const away = e => { if (!el.contains(e.target) && !anchor.contains(e.target)) closeEmoji(); };
  const key = e => { if (e.key === "Escape") { e.stopPropagation(); closeEmoji(); anchor.focus(); } };
  addEventListener("pointerdown", away, true); addEventListener("keydown", key, true);
  open = { el, anchor, away, key };
}
const grid = g => LIST[g][1].map(e => `<button type="button" class="ch-em" data-e="${e}" aria-label="${e}">${e}</button>`).join("");

// above the anchor on a wide screen; a sheet at the bottom on a phone (CSS)
function place(el, anchor) {
  if (matchMedia("(max-width: 860px)").matches) return;
  const r = anchor.getBoundingClientRect(), w = 320;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
  el.style.bottom = (innerHeight - r.top + 6) + "px";
}

export function insertAtCursor(ta, text) {
  const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
  ta.setRangeText(text, a, b, "end");
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  ta.focus({ preventScroll: true });
}
