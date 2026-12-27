// Skupno delo (team work, SPEC A): host a session on the local network or join one with its code; shared markers,
// shared drawings, chat and live positions, refreshed every 2 s. Everything goes through this app's server
// (/api/map/collab/*): hosting starts a second server on all interfaces only while hosting (app/map/collab.py);
// joining asks the host's address through /api/map/collab/call. Wrong codes are locked out after 10 tries.
// A host that went silent (switched off, asleep) holds each question for 15 s in the app: the state is asked one question at a time and after
// a failure only every 5, 10, then 30 s, and »Zapusti sejo« never waits for the host.
//
// Contract: createPanel(ctx) -> panel; panel.sendPin(lat, lon, name) -> bool (false = not in a session);
//   panel.session() -> {server, code, member, name} | null
//
// The page is built once per state (hosting, in a session, neither); the refresh every 2 s only fills in what changed,
// so a half-written message, its cursor and the join form stay (2026-12-24: they were erased every 2 s).

import { h, clear } from "../shell/dom.js";

// names and colours come from other people in the session: never as HTML
const safeColor = (c, d) => (/^#[0-9a-fA-F]{3,8}$/.test(c || "") ? c : d);
const tip = (text) => h("span", {}, text);
import { makePanel, circleRing } from "./panel.js";
import { cleanFeature, okLL } from "./geoio.js";
import { Scheduler } from "../shared/net.js";

const KEY = "/api/store/map/collab", CALL = "/api/map/collab/call";
const SILENT_MS = [5000, 10000, 30000];           // the wait after a question the host did not answer, the last one repeated
const uid = () => `m_${Math.random().toString(36).slice(2, 10)}`;

export function createPanel(ctx) {
  const { L, map, t, api, view } = ctx;
  const T = (k, v) => t(`map.collab.${k}`, v);
  const layer = L.layerGroup().addTo(map);
  const panel = makePanel({ id: "collab", title: T("title") });
  let built = null, parts = null;                 // what the page was built for, and its places that the refresh fills
  let host = { hosting: false }, ses = null, snap = null, stopPoll = null, err = "", watch = null, me = { name: "", member: uid() };

  api.get(`${KEY}?missing=null`).then((d) => { if (d) me = { ...me, ...d }; if (d?.session) { ses = d.session; poll(); start(); } }).catch(() => {});
  api.get("/api/map/collab/info").then((r) => { if (r) host = r; }).catch(() => {});      // a session hosted before the page was loaded again
  const save = () => api.put(KEY, { name: me.name, member: me.member, session: ses }).catch(() => {});

  const failed = (key, v) => (e) => { if (e !== LEFT) view.toast(T(key, { ...v, error: e.status ? e.message : t("map.no_reply") }), 9000); };

  // whatever the session is asked holds at most 3 of the browser's 6 connections to the app: a click always finds a free one
  const line = new Scheduler({ max: 3 }), LEFT = new Error("left");      // LEFT: it still waited in line when the session was left
  const ask = (to, method, path, body) => api.post(CALL, { server: to.server, method, path, body: { ...body, code: to.code, member: me.member } });
  const call = (method, path, body, to = ses) => line.run(() => { if (ses !== to) throw LEFT; return ask(to, method, path, body); });

  let asking = null, again = false, silent = 0, askAt = 0;      // asking: the session whose state is being asked; silent: questions in a row without an answer
  async function poll() {
    if (!ses) return;
    if (asking === ses) { again = true; return; }     // one question at a time: once more when this one is answered
    const mine = asking = ses;
    again = false;
    try {
      const now = await call("GET", `/collab/state?code=${encodeURIComponent(mine.code)}&member=${encodeURIComponent(me.member)}`);
      if (ses !== mine) return;                       // left meanwhile
      snap = now;
      err = "";
      silent = askAt = 0;
      draw();
    } catch (e) {
      if (ses !== mine) return;
      err = e.message;
      askAt = Date.now() + SILENT_MS[Math.min(silent++, SILENT_MS.length - 1)];
    } finally { if (asking === mine) asking = null; }
    render();
    if (again) poll();
  }
  // ctx.every: the 2 s poll waits while the map is hidden
  function start() { stopPoll?.(); silent = askAt = 0; stopPoll = ctx.every(() => { if (asking !== ses && Date.now() >= askAt) poll(); }, 2000); }

  const people = L.layerGroup().addTo(map);       // apart from the pins: a member who walks does not close a pin's window
  let drawn = "";                                  // only a change is drawn: an open pin window stays open (2026-12-24)
  function draw() {
    drawPeople();
    const now = snap ? JSON.stringify([snap.pins, snap.shapes]) : "";
    if (now && now === drawn) return;
    drawn = now;
    layer.clearLayers();
    if (!snap) return;
    // these come from other people: one that cannot be drawn never hides the others
    const each = (list, fn) => { for (const x of list || []) try { fn(x); } catch (e) { console.warn("shared item not shown", x, e); } };
    each(snap.pins, (p) => {
      if (!okLL([p.lat, p.lng])) return;
      L.marker([p.lat, p.lng], { pane: "top", icon: L.divIcon({ className: "", iconSize: [18, 18], iconAnchor: [9, 9],
        html: `<div style="width:16px;height:16px;border-radius:50%;background:${safeColor(p.color, "#e11d48")};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5)"></div>` }) })
        .bindTooltip(tip(`👥 ${p.name} · ${p.by}`), { direction: "top" })
        .bindPopup(() => h("div", { class: "m-pop" }, h("b", {}, p.name), h("div", { class: "muted" }, T("by", { by: p.by })), p.note ? h("div", {}, p.note) : null,
          h("button", { type: "button", class: "m-btn danger", onclick: () => call("POST", "/collab/pin/delete", { id: p.id }).then(poll).catch(failed("not_deleted")) }, T("delete")))).addTo(layer);
    });
    each(snap.shapes, (s) => {
      const f = cleanFeature(s.feature);
      if (!f || f.type === "circle") return;
      const color = safeColor(f.color, "#7c3aed");
      const shape = f.type === "marker" ? L.circleMarker(f.coords, { radius: 7, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1, pane: "top" })
        : f.type === "line" ? L.polyline(f.coords, { color, weight: 4, dashArray: "8,5", pane: "vectors" })
          : L.polygon(f.coords, { color, weight: 3, dashArray: "8,5", fillOpacity: 0.15, pane: "vectors" });
      shape.bindTooltip(tip(`👥 ${f.name || T("drawing")} · ${s.by}`), { sticky: true }).addTo(layer);
    });
  }
  function drawPeople() {
    people.clearLayers();
    for (const m of snap?.members || []) {
      if (!okLL(m.pos) || m.id === me.member || !m.online) continue;
      L.circleMarker(m.pos, { radius: 8, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1, pane: "top" })
        .bindTooltip(tip(`📍 ${m.name}`), { permanent: true, direction: "right", offset: [8, 0] }).addTo(people);
    }
  }

  async function join(server, code, name) {
    me.name = name || me.name || T("guest");
    const mine = ses = { server: server.trim().replace(/\/$/, ""), code: code.trim().toUpperCase() };
    try {
      const now = await call("POST", "/collab/join", { name: me.name });
      if (ses !== mine) return;                       // left, or joined again meanwhile
      snap = now;
      err = "";
      save(); draw(); start();
    } catch (e) { if (ses !== mine) return; err = e.message; ses = null; snap = null; }
    render();
  }

  // at once: the host is told, but it may be gone, so nobody waits for its answer
  function leave() {
    if (ses) ask(ses, "POST", "/collab/leave").catch(() => {});
    stopPoll?.(); stopPoll = null; ses = null; snap = null; err = ""; drawn = ""; layer.clearLayers(); people.clearLayers(); shareLocation(false); save(); render();
  }

  let place = null, placing = false;                  // the newest place not sent yet; one at a time too (a device gives one every second)
  async function sendPlace() {
    if (placing) return;
    placing = true;
    while (place && ses) { const p = place; place = null; await call("POST", "/collab/position", p).catch(() => {}); }
    placing = false;
  }

  function shareLocation(on) {
    if (watch !== null) { navigator.geolocation.clearWatch(watch); watch = null; }
    place = null;
    if (on && ses && navigator.geolocation) {
      const mine = watch = navigator.geolocation.watchPosition((p) => { place = { lat: p.coords.latitude, lng: p.coords.longitude }; sendPlace(); },
        (e) => { view.toast(t("map.locate.denied")); if (e?.code === 1 && watch === mine) shareLocation(false); }, { enableHighAccuracy: true });
    }
    render();
  }

  async function shareDrawings() {
    const here = ses, d = await view.ensurePanel("draw");      // left or changed meanwhile: nothing goes to another session
    let n = 0, no = 0;
    const why = new Set();
    try {
      for (const f of d.doc.features) {
        // the session knows markers, lines and areas: a circle goes as an area of 64 points (as in an export)
        const [type, coords] = f.type === "circle" ? ["area", circleRing(f.coords, f.radius)] : [f.type, f.coords];
        if (!["marker", "line", "area"].includes(type)) continue;
        if (ses !== here) return;
        try {
          await call("POST", "/collab/shape", { feature: { id: f.id, type, coords, name: f.name, color: f.color } }); n++;
        } catch (e) {
          if (e.status !== 400 && e.status !== 413) throw e;
          no++; why.add(e.message);                  // the session refused this one (bad or too big): the others still go
        }
      }
    } catch (e) {
      if (ses !== here) return;
      failed("not_shared", { n, all: d.doc.features.length })(e);
      poll();
      return;
    }
    if (ses !== here) return;
    if (no) view.toast(T("refused", { n, no, error: [...why].join(" ") }), 9000);
    else view.toast(T("shared", { n }));
    poll();
  }

  function render() {
    if (panel.el.hidden) return;
    const b = panel.body, key = JSON.stringify([host, ses]);
    if (key === built) { fill(); return; }
    built = key;
    parts = null;
    clear(b);
    if (host.hosting) {
      b.append(h("div", { id: "m-collab-host" }, h("p", {}, h("b", {}, T("hosting", { name: host.name }))),
        h("p", { class: "m-stat" }, T("code"), " ", h("b", { id: "m-collab-code", style: "font-size:18px;letter-spacing:2px" }, host.code)),
        h("small", { class: "muted" }, T("addresses")), h("ul", { class: "m-list" }, host.addresses.map((a) => h("li", {}, a))),
        h("small", { class: "muted" }, T("firewall")),
        h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn danger", onclick: async () => {
          // the own session ends with the hosting (2026-12-14 test: the window stayed in a dead session, "URLError")
          const was = host?.local;
          try { host = await api.post("/api/map/collab/stop", {}); } catch (e) { failed("not_stopped")(e); return; }
          if (ses && (ses.server === was || ses.server === host?.local)) leave();
          render();
        } }, T("stop_host")))));
    } else if (!ses) {
      const hname = h("input", { type: "text", id: "m-collab-hname", placeholder: T("session_name"), value: T("default_name") });
      b.append(h("h4", {}, T("host_title")), h("small", { class: "muted" }, T("host_note")), hname,
        h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn primary", id: "m-collab-host-btn", onclick: async () => {
          try { host = await api.post("/api/map/collab/host", { name: hname.value }); await join(host.local, host.code, me.name || T("host_me")); }
          catch (e) { view.toast(e.message); }
          render();
        } }, T("host"))));
    }
    if (!ses) {
      const server = h("input", { type: "text", id: "m-collab-server", placeholder: "http://192.168.1.20:47800" });
      const code = h("input", { type: "text", id: "m-collab-codein", placeholder: T("code_ph"), style: "text-transform:uppercase" });
      const name = h("input", { type: "text", id: "m-collab-name", placeholder: T("my_name"), value: me.name });
      b.append(h("h4", {}, T("join_title")), server, code, name,
        h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn primary", id: "m-collab-join", onclick: () => join(server.value, code.value, name.value) }, T("join"))));
      parts = { err: h("p", { id: "m-collab-err", role: "alert", hidden: true }) };
      b.append(parts.err);
    } else {
      let sending = false;
      const msg = h("input", { type: "text", id: "m-collab-msg", placeholder: T("message_ph"), onkeydown: async (e) => {
        if (e.key !== "Enter" || !msg.value.trim() || sending) return;
        const text = msg.value;
        sending = true;
        try {
          await call("POST", "/collab/message", { text });
          if (msg.value === text) msg.value = "";         // sent; what was typed meanwhile stays
          poll();
        } catch (err2) { failed("not_sent")(err2); }
        sending = false;
      } });
      parts = { name: h("b", {}), members: h("ul", { class: "m-list", id: "m-collab-members" }), chat: h("div", { id: "m-collab-chat", style: "max-height:160px;overflow-y:auto;flex:none" }),
        share: h("button", { type: "button", class: "m-btn", onclick: () => shareLocation(watch === null) }, T("share_location")),
        err: h("p", { class: "muted", id: "m-collab-err", hidden: true }), seen: {} };
      b.append(h("p", {}, parts.name, " · ", h("span", { class: "muted" }, ses.server)),
        h("h4", {}, T("members")), parts.members,
        h("div", { class: "m-row" },
          parts.share,
          h("button", { type: "button", class: "m-btn", onclick: shareDrawings }, T("share_drawings"))),
        h("small", { class: "muted" }, T("pin_hint")),
        h("h4", {}, T("chat")), parts.chat, msg, parts.err,
        h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn danger", onclick: leave }, T("leave"))));
    }
    fill();
  }

  // the changing part of the page: members, chat, the error line; only what is different is drawn again
  function fill() {
    if (!parts) return;
    parts.err.hidden = !err;
    parts.err.textContent = err ? `⚠ ${err}` : "";
    if (!parts.chat) return;
    parts.share.classList.toggle("on", watch !== null);
    parts.name.textContent = snap?.name || "";
    const once = (k, data, paint) => { const s = JSON.stringify(data); if (parts.seen[k] !== s) { parts.seen[k] = s; paint(data); } };
    once("members", (snap?.members || []).map((m) => ({ id: m.id, name: m.name, online: !!m.online, pos: m.pos || null })), (list) => {
      clear(parts.members).append(...list.map((m) => h("li", {},
        h("span", { class: "grow" }, `${m.online ? "🟢" : "⚪"} ${m.name}${m.id === me.member ? ` (${T("you")})` : ""}`),
        m.pos ? h("button", { type: "button", onclick: () => map.setView(m.pos, 16) }, "⌖") : null)));
    });
    once("chat", (snap?.messages || []).slice(-40).map((m) => [m.by, m.text]), (list) => {
      const c = parts.chat, atEnd = c.scrollHeight - c.scrollTop - c.clientHeight < 30;
      clear(c).append(...list.map(([by, text]) => h("div", {}, h("b", {}, `${by}: `), text)));
      if (atEnd) c.scrollTop = c.scrollHeight;
    });
  }

  const origOpen = panel.open;
  panel.open = async (arg) => { origOpen(arg); render(); host = await api.get("/api/map/collab/info").catch(() => ({ hosting: false })); render(); };
  panel.sendPin = (lat, lon, name) => {
    if (!ses) return false;
    call("POST", "/collab/pin", { pin: { lat, lng: lon, name: name || T("pin") } }).then(poll).catch((e) => { if (e !== LEFT) view.toast(e.message); });
    return true;
  };
  panel.unsaved = () => (host?.hosting ? T("hosting_unsaved") : "");
  // the mod goes off: the place is no longer sent, a hosted session ends (the network stays open only while its window can be seen); a session of
  // somebody else is joined again when the mod comes back
  panel.stop = () => {
    stopPoll?.(); stopPoll = null;
    shareLocation(false);
    if (host?.hosting && ses?.server === host.local) { ses = null; save(); }
    api.post("/api/map/collab/stop", {}).catch(() => {});      // nothing happens when none is hosted
    ses = snap = null;
  };
  panel.session = () => (ses ? { ...ses, ...me } : null);
  return panel;
}
