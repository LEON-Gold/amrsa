// Task labels (phase 3a, T3-8): the eight colours and the chips every list, card and print uses.
// A label's name comes from people: always escaped. An unknown colour falls back to gray.
import { esc } from "./ui.js";

export const COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "gray"];
export const COLOR_NAMES = { red: "قرمز", orange: "نارنجی", yellow: "زرد", green: "سبز", teal: "فیروزه‌ای", blue: "آبی", purple: "بنفش", gray: "خاکستری" };
export const colorOf = c => COLORS.includes(c) ? c : "gray";

export const labelChip = l => `<span class="lb lb-${colorOf(l && l.color)}">${esc(l && l.name)}</span>`;
export const labelChips = labels => Array.isArray(labels) && labels.length ? `<span class="lbs">${labels.map(labelChip).join("")}</span>` : "";
