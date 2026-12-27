// The guide's "← Nazaj v aplikacijo" (web/vodic.html): the guide opened from the app (Nastavitve → Navodila, the
// window "i") is its own window, so going back closes it and the app is there as it was; the guide opened on its own
// (or its opener is gone) goes to the app's page. A file, not an inline handler: the page's CSP allows only
// scripts from this server (app/server.py CSP, 2026-12-14 review).
// The size of the text is the app's (the button Aa, web/shell/uisize.js): from the window that opened it, else as it was kept.
const sized = (k) => {
  if (!(k >= 0.8 && k <= 2) || k === 1) return;
  document.documentElement.style.zoom = String(k);
  if (location.hash.length > 1) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
};
let app = null;
try { app = window.opener && !window.opener.closed ? window.opener.document.documentElement : null; } catch { /* a page of somebody else */ }
if (app) sized(Number(app.style.zoom || 1));
else fetch("/api/store/ui/state").then((r) => (r.ok ? r.json() : null)).then((s) => sized((s?.settings?.ui?.textSize ?? 100) / 100)).catch(() => {});

const back = document.getElementById("vodic-back");
back?.addEventListener("click", (e) => {
  if (window.opener && !window.opener.closed) {
    e.preventDefault();
    window.opener.focus?.();
    window.close();
  }
});
