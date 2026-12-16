// The one place that hears about changes made elsewhere (ADR-008).
// Server mode: Server-Sent Events from /api/stream (the browser reconnects by itself; on reconnect we re-sync by REST).
// Demo mode: no server; a timer + tab focus for now (B-7: BroadcastChannel between tabs + a scripted colleague).
// Views subscribe with onChange(fn); fn gets { type, data } — type "task" / "note" / "letter" / "report" / "sync" / "tick".
import { DEMO } from "./config.js";

const subs = new Set();
export const onChange = fn => (subs.add(fn), () => subs.delete(fn));
const fire = (type, data = {}) => { for (const fn of subs) fn({ type, data }); };
let es = null, timer = null, chan = null, demoEvents = null;

export function startLive() {
  stopLive();
  if (!DEMO && "EventSource" in window) {
    es = new EventSource("/api/stream");
    let first = true;
    es.addEventListener("hello", () => { if (!first) fire("sync"); first = false; });   // back after a drop: catch up
    for (const type of ["task", "note", "chat", "letter", "report", "meta", "project", "minute", "notes"]) es.addEventListener(type, e => { try { fire(type, JSON.parse(e.data)); } catch {} });
    es.addEventListener("bye", e => {   // the session ended (logout elsewhere, new password), or newer tabs took this tab's place
      stopLive(); let why = ""; try { why = JSON.parse(e.data).reason; } catch {}
      if (why === "replaced") fire("replaced");
    });
  }
  if (DEMO) {   // the mock tells us itself, and other tabs of this browser tell us through a BroadcastChannel
    const take = ev => ev && fire(ev.type, ev.data);
    demoEvents = e => take(e.detail); addEventListener("amrsa:demo", demoEvents);
    if ("BroadcastChannel" in window) { chan = new BroadcastChannel("amrsa-demo"); chan.onmessage = e => take(e.data); }
  }
  timer = setInterval(() => { if (!document.hidden) fire("tick"); }, es ? 300e3 : 60e3);
  addEventListener("visibilitychange", onFocus);
}
const onFocus = () => { if (!document.hidden) fire("sync"); };
export function stopLive() {
  es?.close(); es = null; clearInterval(timer); timer = null;
  chan?.close(); chan = null; if (demoEvents) removeEventListener("amrsa:demo", demoEvents); demoEvents = null;
  removeEventListener("visibilitychange", onFocus);
}
