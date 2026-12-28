// What a drag, Ctrl+A or a click does with the text on the screen (user 27. 12. 2026: »premikanje izbere text, nato pa je tezko skriti«).
// The interface is not text to copy: shell.css (»text that can be copied«) says which text is, everything else is user-select: none. Here is what the
// style alone cannot do. Leaflet and the 3D view stop the browser's own answer to a press, so a selection stayed there after every move of the map.
//   Ctrl+A        outside a field takes only the text block pressed last, never the whole screen (A also moves the map to the left)
//   a press       in a text keeps the selection inside its own block (window, bubble …); anywhere else it takes the selection away
//   Esc           takes the selection away too; what else Esc does stays
// The black bubble with »copy« and »search« is Edge's own menu for selected text: with nothing selected it does not come.
//
// Contract: startSelecting(win) -> stop()

const BLOCK = ".leaflet-popup, .fw-win, dialog, [role=dialog], .info-card, .c-card, .fr-box, .m-panel, .mk-panel, table";
const NOT_TEXT = /^(button|checkbox|color|file|image|radio|range|reset|submit)$/;

const isField = (n) => !!n && (n.isContentEditable || n.tagName === "TEXTAREA" || (n.tagName === "INPUT" && !NOT_TEXT.test(n.type)));

export function startSelecting(win = window) {
  const doc = win.document;
  let here = null;                       // the block of text pressed last
  const copyable = (n) => !!n && win.getComputedStyle(n).userSelect !== "none";
  function blockOf(n) {
    const whole = n.closest(BLOCK);
    if (whole) return whole;
    while (copyable(n.parentElement)) n = n.parentElement;
    return /^(P|DT|DD)$/.test(n.tagName) ? n.parentElement : n;               // the paragraphs and rows beside it belong together
  }
  function keepIn(block) {
    here?.classList.remove("sel-here");
    here = block;
    here?.classList.add("sel-here");
    doc.body.classList.toggle("sel-one", !!here);
  }
  function drop() {
    if (isField(doc.activeElement)) return;               // the selection is the field's own
    const s = win.getSelection();
    if (s && s.rangeCount && !s.isCollapsed) s.removeAllRanges();
  }
  const press = (e) => {
    const n = e.target?.closest ? e.target : null;
    if (!n || isField(n)) return;
    keepIn(null);                                         // first: the styles again say what can be copied
    if (copyable(n)) keepIn(blockOf(n)); else drop();
  };
  const key = (e) => {
    if (e.key === "Escape") { drop(); return; }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "a" || isField(e.target)) return;
    e.preventDefault();
    if (here?.isConnected && here.getClientRects().length) win.getSelection().selectAllChildren(here);
  };
  win.addEventListener("pointerdown", press, true);
  win.addEventListener("keydown", key, true);
  return () => { win.removeEventListener("pointerdown", press, true); win.removeEventListener("keydown", key, true); keepIn(null); };
}
