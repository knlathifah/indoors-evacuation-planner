/* Earthquake Evacuation Planner — ArcGIS Indoors "building safety and security" use case (fictional demo data). */
require([
  "esri/Map", "esri/views/MapView", "esri/layers/GraphicsLayer", "esri/Graphic", "esri/geometry/Polygon",
  "esri/geometry/Point", "esri/geometry/Polyline", "esri/Basemap", "esri/layers/VectorTileLayer"
], (Map, MapView, GraphicsLayer, Graphic, Polygon, Point, Polyline, Basemap, VectorTileLayer) => {
  const $ = (id) => document.getElementById(id);
  const USE_FILL = {
    Office: [44, 58, 80], Meeting: [58, 54, 88], Training: [58, 54, 88], Hall: [70, 52, 86], Lobby: [40, 70, 72],
    Service: [40, 70, 72], Canteen: [74, 62, 40], Prayer: [52, 74, 58], Stairs: [28, 96, 150], Elevator: [60, 60, 66],
    Storage: [46, 50, 56], Utility: [46, 50, 56], Security: [52, 74, 58], Restroom: [42, 46, 52], Pantry: [42, 46, 52]
  };
  const EQUIP_SYM = {
    APAR: { style: "square", color: "#ef5050", size: 8, label: "Fire extinguisher (APAR)" },
    HYD: { style: "circle", color: "#ff7a7a", size: 9, label: "Hydrant box" },
    P3K: { style: "cross", color: "#3cc48a", size: 11, label: "First aid (P3K)" },
    MCP: { style: "diamond", color: "#f2c14e", size: 9, label: "Manual call point" },
    REF: { style: "triangle", color: "#5aa2ff", size: 11, label: "Refuge area" }
  };
  const HEADWAY = { stairdoor: 0.9, exit: 0.55 };   // s per person: door / stair capacity
  const state = { level: "GSO.L2", blocked: new Set(), scenario: "normal", running: false, simT: 0, speed: 10, people: [], done: false };
  let G, toLL, adj, edgeIx, nodeIx;

  // ---------- geometry helpers ----------
  const R = 20037508.342789244;
  const merc = ([lon, lat]) => [lon * R / 180, Math.log(Math.tan((90 + lat) * Math.PI / 360)) / (Math.PI / 180) * R / 180];
  function initTransform(m) {
    const r = m.rotation_deg * Math.PI / 180, [lon0, lat0] = m.origin, [mx, my] = m.m_per_deg;
    toLL = (x, y) => [lon0 + (x * Math.cos(r) - y * Math.sin(r)) / mx, lat0 + (x * Math.sin(r) + y * Math.cos(r)) / my];
  }
  const P = (x, y) => { const [lon, lat] = toLL(x, y); return new Point({ longitude: lon, latitude: lat }); };
  const ring = (b) => new Polygon({ rings: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]].map(([x, y]) => toLL(x, y))], spatialReference: { wkid: 4326 } });
  const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const short = (lid) => G.meta.levels.find(l => l.id === lid)?.short || "Outside";
  function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }

  // ---------- map ----------
  const map = new Map({ basemap: new Basemap({ baseLayers: [new VectorTileLayer({ portalItem: { id: "5e9b3685f4c24d8781073dd928ebda50" } })] }) });
  const view = new MapView({ container: "viewDiv", map, zoom: 19, rotation: 8, popupEnabled: false,
    constraints: { maxZoom: 22, snapToZoom: false }, ui: { components: ["zoom", "compass", "attribution"] } });
  view.ui.move(["zoom", "compass"], "top-right");
  const L = {
    out: new GraphicsLayer(), foot: new GraphicsLayer(), units: new GraphicsLayer(), segs: new GraphicsLayer(),
    labels: new GraphicsLayer(), names: new GraphicsLayer(), routes: new GraphicsLayer(), safety: new GraphicsLayer(), exits: new GraphicsLayer()
  };
  map.addMany([L.out, L.foot, L.units, L.segs, L.routes, L.labels, L.names, L.safety, L.exits]);

  const files = ["graph.json", "units.geojson", "corridor_segments.geojson", "safety_equipment.geojson", "assembly_points.geojson", "exits.geojson"];
  Promise.all(files.map(f => fetch("data/" + f).then(r => r.json()))).then(([graph, units, segs, safety, aps, exits]) => {
    G = graph; initTransform(G.meta);
    nodeIx = Object.fromEntries(G.nodes.map(n => [n.id, n]));
    edgeIx = {};
    G.edges.forEach(e => { edgeIx[e.a + ">" + e.b] = e; edgeIx[e.b + ">" + e.a] = e; });
    buildLayers(units, segs, safety, aps, exits);
    makePeople();
    buildUI();
    setScenario("normal");
    setLevel(state.level);
    view.center = toLL(45, 20); view.zoom = 19;
    view.when(() => view.goTo(ring([-8, -36, 126, 70]).extent).then(() => { L.names.minScale = view.scale * 0.72; }).catch(() => {}));
    requestAnimationFrame(loop);
  });

  function buildLayers(units, segs, safety, aps, exits) {
    G.meta.levels.forEach(l => L.foot.add(new Graphic({ geometry: ring([0, 0, 90, 40]), attributes: { level: l.id },
      symbol: { type: "simple-fill", color: [18, 20, 24, 0.95], outline: { color: [150, 160, 175, 1], width: 2 } } })));
    units.features.forEach(f => {
      const p = f.properties, b = G.rooms[p.UNIT_ID]?.box;
      if (!b) return;
      L.units.add(new Graphic({ geometry: ring(b), attributes: { ...p, kind: "unit" } }));
      if (p.USE_TYPE !== "Restroom" && p.USE_TYPE !== "Pantry") {
        const text = p.USE_TYPE === "Stairs" ? p.NAME.replace("Tangga Darurat", "Tangga") : p.USE_TYPE === "Elevator" ? "Lift ✕" : p.NAME;
        L.names.add(new Graphic({ geometry: P((b[0] + b[2]) / 2, (b[1] + b[3]) / 2 + (p.OCCUPANCY ? 1.6 : 0)), attributes: { level: p.LEVEL_ID },
          symbol: { type: "text", text, color: [225, 230, 238, 0.95], haloColor: [15, 17, 20, 0.9], haloSize: 1, font: { size: 9, weight: "bold" } } }));
        if (p.OCCUPANCY) L.labels.add(new Graphic({ geometry: P((b[0] + b[2]) / 2, (b[1] + b[3]) / 2 - 1.8), attributes: { level: p.LEVEL_ID },
          symbol: { type: "text", text: `${p.OCCUPANCY}`, color: [170, 180, 195, 0.95], haloColor: [15, 17, 20, 0.9], haloSize: 1, font: { size: 9, weight: "bold" } } }));
      }
    });
    segs.features.forEach(f => {
      const p = f.properties;
      L.segs.add(new Graphic({ geometry: ring([p.X0, 17, p.X1, 23]), attributes: { ...p, kind: "seg" } }));
    });
    safety.features.forEach(f => {
      const p = f.properties, s = EQUIP_SYM[p.CODE];
      L.safety.add(new Graphic({ geometry: { type: "point", longitude: f.geometry.coordinates[0], latitude: f.geometry.coordinates[1] },
        attributes: { level: p.LEVEL_ID }, symbol: { type: "simple-marker", style: s.style, color: s.color, size: s.size, outline: { color: [15, 17, 20, 1], width: 1 } } }));
    });
    aps.features.forEach(f => {
      const [lon, lat] = f.geometry.coordinates, p = f.properties;
      L.out.add(new Graphic({ geometry: { type: "point", longitude: lon, latitude: lat },
        symbol: { type: "simple-marker", style: "circle", size: 54, color: [60, 196, 138, 0.16], outline: { color: [60, 196, 138, 1], width: 2, style: "dash" } } }));
      L.out.add(new Graphic({ geometry: { type: "point", longitude: lon, latitude: lat },
        symbol: { type: "text", text: p.AP_ID, color: "#3cc48a", haloColor: "#0f1114", haloSize: 1.5, yoffset: -38, font: { size: 11, weight: "bold" } } }));
    });
    exits.features.forEach(f => {
      const [lon, lat] = f.geometry.coordinates, p = f.properties;
      L.exits.add(new Graphic({ geometry: { type: "point", longitude: lon, latitude: lat }, attributes: { ...p, kind: "exit" } }));
    });
    view.on("click", onClick);
    view.on("pointer-move", (e) => view.hitTest(e, { include: [L.segs, L.units, L.exits] }).then(r => {
      const ok = r.results.some(h => isBlockable(h.graphic)); view.container.style.cursor = ok ? "pointer" : "";
    }));
  }

  // ---------- blockable features ----------
  function blockIdOf(g) {
    const a = g?.attributes || {};
    if (a.kind === "seg") return a.SEG_ID;
    if (a.kind === "unit" && a.USE_TYPE === "Stairs") return "STAIR." + a.UNIT_ID.slice(-1);
    if (a.kind === "exit" && a.EXIT_ID === "EX-U") return "EXIT.MAIN";
    return null;
  }
  const isBlockable = (g) => !!blockIdOf(g) && (g.attributes.kind !== "seg" || g.attributes.LEVEL_ID === state.level) &&
    (g.attributes.kind !== "unit" || g.attributes.LEVEL_ID === state.level);
  function onClick(e) {
    view.hitTest(e, { include: [L.segs, L.units, L.exits] }).then(r => {
      const hit = r.results.find(h => isBlockable(h.graphic));
      if (!hit) return;
      if (state.running || state.simT > 0) { flash("Reset the drill before changing the scenario"); return; }
      const id = blockIdOf(hit.graphic);
      state.blocked.has(id) ? state.blocked.delete(id) : state.blocked.add(id);
      state.scenario = "custom";
      recompute();
    });
  }

  // ---------- routing: multi-source Dijkstra from the assembly points ----------
  function solve() {
    adj = {};
    G.edges.forEach(e => {
      if (e.block && state.blocked.has(e.block)) return;
      (adj[e.a] ||= []).push([e.b, e.t]); (adj[e.b] ||= []).push([e.a, e.t]);
    });
    const dist = {}, nxt = {}, heap = [];
    const push = (d, n) => { heap.push([d, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    Object.values(G.meta.assembly).forEach(a => { dist[a.node] = 0; push(0, a.node); });
    while (heap.length) {
      const [d, u] = pop();
      if (d > dist[u]) continue;
      (adj[u] || []).forEach(([v, t]) => { if (d + t < (dist[v] ?? Infinity)) { dist[v] = d + t; nxt[v] = u; push(d + t, v); } });
    }
    return { dist, nxt };
  }

  // ---------- occupants ----------
  function makePeople() {
    const rnd = rng(20261220);
    const impairedSlots = new Set(["GSO.L2.RKD#3", "GSO.L3.RKA#5", "GSO.L3.DKL#1", "GSO.L4.AUL#12", "GSO.L4.AUL#40", "GSO.L2.RKB#8"]);
    Object.entries(G.rooms).forEach(([uid, r]) => {
      for (let i = 0; i < r.occ; i++) {
        const b = r.box, m = 1.3;
        state.people.push({ id: state.people.length, room: uid, level: r.level,
          sx: b[0] + m + rnd() * (b[2] - b[0] - 2 * m), sy: b[1] + m + rnd() * (b[3] - b[1] - 2 * m),
          pre: 20 + rnd() * 70, spd: 0.8 + rnd() * 0.45, impaired: impairedSlots.has(`${uid}#${i}`), jx: (rnd() - 0.5) * 16, jy: (rnd() - 0.5) * 16 });
      }
    });
  }

  function schedule() {
    const { dist, nxt } = solve();
    state.sol = { dist, nxt };
    const free = {}, heap = [];
    const people = state.people;
    people.forEach(p => {
      const start = G.rooms[p.room].node;
      p.wp = [[0, p.sx, p.sy, p.level], [p.pre, p.sx, p.sy, p.level]];
      p.path = []; p.status = "ok"; p.ap = null; p.end = null; p.cur = 0; p.leaveRoom = null;
      if (dist[start] === undefined) { p.status = "trapped"; p.wp = [[0, p.sx, p.sy, p.level]]; return; }
      let u = start; p.path.push(u);
      while (nxt[u]) {
        u = nxt[u]; p.path.push(u);
        if (p.impaired && p.level !== "GSO.L1" && nodeIx[u].kind === "stair") { p.status = "refuge"; break; }
      }
      if (p.status === "ok") p.ap = nodeIx[u].ref;
      p.step = 0; p.t = p.pre;
      heap.push([p.pre, p.id]);
    });
    heap.sort((a, b) => a[0] - b[0]);
    // event loop (small n; sorted insertion is fine)
    const insert = (item) => { let lo = 0, hi = heap.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (heap[mid][0] < item[0]) lo = mid + 1; else hi = mid; } heap.splice(lo, 0, item); };
    while (heap.length) {
      const [t, id] = heap.shift();
      const p = people[id];
      if (p.step >= p.path.length - 1) {
        if (p.status === "ok") { const n = nodeIx[p.path[p.path.length - 1]]; p.end = t + 6; p.wp.push([p.end, n.x + p.jx, n.y + p.jy, "OUT"]); }
        else p.end = t;
        continue;
      }
      const a = p.path[p.step], b = p.path[p.step + 1], e = edgeIx[a + ">" + b];
      const na = nodeIx[a], nb = nodeIx[b];
      let start = t;
      const dir = e.kind === "stairdoor" ? (na.kind === "stair" ? null : "SD|" + nb.id) : e.kind === "exit" ? "EX|" + nb.id : null;
      if (dir) { start = Math.max(t, free[dir] || 0); free[dir] = start + HEADWAY[e.kind]; if (start > t + 0.05) p.wp.push([start, na.x, na.y, na.level]); }
      const travel = e.kind === "stair" ? e.t / Math.min(1, p.spd) : e.t / p.spd;
      const arr = start + travel;
      p.wp.push([arr, nb.x, nb.y, nb.level]);
      if (p.leaveRoom === null && na.kind === "room") p.leaveRoom = arr;
      p.step++;
      insert([arr, id]);
    }
    // route usage per directed edge (for arrows)
    state.usage = {};
    people.forEach(p => { for (let i = 0; i < p.path.length - 1; i++) { const k = p.path[i] + ">" + p.path[i + 1]; state.usage[k] = (state.usage[k] || 0) + 1; } });
  }

  function recompute() {
    state.simT = 0; state.running = false; state.done = false;
    schedule();
    drawBlocks(); drawRoutes(); renderStatic(); renderDynamic();
    $("runBtn").textContent = "▶ Start evacuation"; $("banner").hidden = true;
  }

  // ---------- drawing ----------
  function setLevel(id) {
    state.level = id;
    [L.foot, L.units, L.segs, L.labels, L.names, L.safety].forEach(layer => layer.graphics.forEach(g => {
      const lv = g.attributes?.level || g.attributes?.LEVEL_ID; g.visible = !lv || lv === id;
    }));
    L.safety.visible = $("showSafety").checked;
    document.querySelectorAll(".floors button").forEach(b => b.classList.toggle("on", b.dataset.id === id));
    drawBlocks(); drawRoutes(); renderDynamic();
  }

  function drawBlocks() {
    L.units.graphics.forEach(g => {
      const a = g.attributes, c = USE_FILL[a.USE_TYPE] || [48, 52, 60];
      const blocked = a.USE_TYPE === "Stairs" && state.blocked.has("STAIR." + a.UNIT_ID.slice(-1));
      g.symbol = blocked
        ? { type: "simple-fill", style: "diagonal-cross", color: [239, 80, 80, 1], outline: { color: [239, 80, 80, 1], width: 2 } }
        : { type: "simple-fill", color: [...c, 0.95], outline: { color: [120, 130, 145, 0.75], width: 0.8 } };
    });
    L.segs.graphics.forEach(g => {
      const b = state.blocked.has(g.attributes.SEG_ID);
      g.symbol = b ? { type: "simple-fill", style: "diagonal-cross", color: [239, 80, 80, 1], outline: { color: [239, 80, 80, 1], width: 1.5 } }
                   : { type: "simple-fill", color: [30, 34, 40, 0.98], outline: { color: [60, 66, 76, 0.6], width: 0.5 } };
    });
    L.exits.graphics.forEach(g => {
      const closed = g.attributes.EXIT_ID === "EX-U" && state.blocked.has("EXIT.MAIN");
      g.symbol = { type: "simple-marker", style: closed ? "x" : "square", size: closed ? 16 : 12,
        color: closed ? [239, 80, 80, 1] : [60, 196, 138, 1], outline: { color: closed ? [239, 80, 80, 1] : [15, 17, 20, 1], width: closed ? 3 : 1.5 } };
    });
    $("blocked").innerHTML = [...state.blocked].sort().map(b => `<span>${labelBlock(b)}</span>`).join("");
  }
  function labelBlock(b) {
    if (b.startsWith("STAIR.")) return "Tangga " + b.slice(-1) + " (all floors)";
    if (b === "EXIT.MAIN") return "Main lobby exit";
    const s = b.split(".");
    return `${s[1]} corridor ${s[2].replace("SEG", "#")}`;
  }

  function drawRoutes() {
    L.routes.removeAll();
    if (!state.usage) return;
    const max = Math.max(...Object.values(state.usage));
    Object.entries(state.usage).forEach(([k, n]) => {
      const [a, b] = k.split(">"), na = nodeIx[a], nb = nodeIx[b];
      if (na.level !== nb.level) return;
      if (na.level !== state.level && na.level !== "OUT") return;
      if (na.kind === "room") return;           // keep rooms uncluttered
      const w = na.level === "OUT" ? 2.5 : 1.2 + 3.8 * Math.sqrt(n / max);
      L.routes.add(new Graphic({
        geometry: new Polyline({ paths: [[toLL(na.x, na.y), toLL(nb.x, nb.y)]], spatialReference: { wkid: 4326 } }),
        symbol: { type: "simple-line", color: na.level === "OUT" ? [60, 196, 138, 0.55] : [242, 140, 40, 0.85], width: w, cap: "round",
          marker: { style: "arrow", placement: "end", color: na.level === "OUT" ? [60, 196, 138, 0.9] : [242, 140, 40, 1] } }
      }));
    });
  }

  // people canvas
  const canvas = $("people"), ctx = canvas.getContext("2d");
  function resizeCanvas() {
    const r = canvas.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(r.width * d)) { canvas.width = Math.round(r.width * d); canvas.height = Math.round(r.height * d); }
    ctx.setTransform(d, 0, 0, d, 0, 0);
  }
  function affine() {
    const s = (x, y) => { const [mx, my] = merc(toLL(x, y)); return view.toScreen(new Point({ x: mx, y: my, spatialReference: { wkid: 3857 } })); };
    const o = s(0, 0), ax = s(100, 0), ay = s(0, 100);
    if (!o || !ax || !ay) return null;
    return (x, y) => [o.x + (ax.x - o.x) * x / 100 + (ay.x - o.x) * y / 100, o.y + (ax.y - o.y) * x / 100 + (ay.y - o.y) * y / 100];
  }
  function posAt(p, t) {
    const w = p.wp;
    while (p.cur < w.length - 2 && w[p.cur + 1][0] <= t) p.cur++;
    const a = w[p.cur], b = w[Math.min(p.cur + 1, w.length - 1)];
    if (t <= a[0] || a === b) return { x: a[1], y: a[2], lv: a[3], moving: false, wait: false };
    if (t >= b[0]) return { x: b[1], y: b[2], lv: b[3], moving: false, wait: false };
    const f = (t - a[0]) / (b[0] - a[0]);
    const same = a[1] === b[1] && a[2] === b[2];
    return { x: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f, lv: a[3] === b[3] ? a[3] : "STAIR", moving: !same, wait: same && t > p.pre };
  }
  function draw() {
    resizeCanvas();
    const r = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, r.width, r.height);
    if (!view.ready || !state.people.length) return;
    const f = affine(); if (!f) return;
    const pxPerM = Math.hypot(...[0, 1].map(i => f(1, 0)[i] - f(0, 0)[i]));
    const rad = Math.max(1.6, Math.min(3.6, pxPerM * 0.35));
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 250);
    state.people.forEach(p => {
      const q = posAt(p, state.simT);
      if (q.lv !== state.level && q.lv !== "OUT") return;
      const [sx, sy] = f(q.x, q.y);
      let col = "#c9d3e0";
      if (p.status === "trapped") col = "#ef5050";
      else if (q.lv === "OUT") col = "#3cc48a";
      else if (p.status === "refuge" && p.end !== null && state.simT >= p.end) col = `rgba(239,80,80,${0.5 + pulse / 2})`;
      else if (q.wait) col = "#f2c14e";
      else if (q.moving) col = "#ffffff";
      ctx.beginPath(); ctx.arc(sx, sy, p.impaired ? rad * 1.6 : rad, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
      if (p.impaired) { ctx.lineWidth = 1.5; ctx.strokeStyle = "#ef5050"; ctx.stroke(); }
    });
  }

  let last = performance.now(), lastUi = 0;
  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (state.running) {
      state.simT += dt * state.speed;
      if (state.simT >= state.tEnd) { state.simT = state.tEnd; state.running = false; state.done = true; finish(); }
      if (now - lastUi > 250) { renderDynamic(); lastUi = now; }
    }
    draw();
    requestAnimationFrame(loop);
  }

  // ---------- panels ----------
  function buildUI() {
    const lv = $("floors");
    [...G.meta.levels].sort((a, b) => b.order - a.order).forEach(l => {
      const b = document.createElement("button"); b.dataset.id = l.id; b.textContent = l.short; b.title = l.name;
      b.onclick = () => setLevel(l.id); lv.appendChild(b);
    });
    const scen = [
      ["normal", "Normal: all routes open"],
      ["stairB", "Earthquake: Tangga B damaged"],
      ["fire", "Earthquake + fire: L2 east corridor and lobby exit closed"],
      ["severe", "Severe: Tangga A and B damaged (only C left)"]
    ];
    $("scenarios").innerHTML = scen.map(([k, t]) => `<button data-k="${k}">${t}</button>`).join("");
    $("scenarios").querySelectorAll("button").forEach(b => b.onclick = () => { if (state.running) return flash("Reset the drill first"); setScenario(b.dataset.k); });
    $("runBtn").onclick = () => {
      if (state.done) recompute();
      state.running = !state.running;
      $("runBtn").textContent = state.running ? "❚❚ Pause" : "▶ Resume";
    };
    $("resetBtn").onclick = recompute;
    $("speed").onchange = (e) => state.speed = +e.target.value;
    $("showSafety").onchange = (e) => L.safety.visible = e.target.checked;
    $("aboutBtn").onclick = () => $("about").showModal();
    $("legend").innerHTML = [
      ["#ffffff", "Moving", "50%"], ["#f2c14e", "Queueing / not yet moving", "50%"], ["#3cc48a", "Outside", "50%"], ["#ef5050", "Waiting for rescue / no route", "50%"],
      ["#f28c28", "Evacuation route", "2px"]
    ].map(([c, t, r]) => `<span><i style="background:${c};border-radius:${r}"></i>${t}</span>`).join("") +
      Object.values(EQUIP_SYM).map(s => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join("");
    if (window.AGOL_MAP_URL) { $("agolLink").href = window.AGOL_MAP_URL; $("agolLink").hidden = false; }
  }

  function setScenario(k) {
    state.scenario = k; state.blocked = new Set();
    if (k === "stairB") state.blocked.add("STAIR.B");
    if (k === "fire") { state.blocked.add("EXIT.MAIN"); L.segs.graphics.forEach(g => { const a = g.attributes; if (a.LEVEL_ID === "GSO.L2" && a.X0 >= 45) state.blocked.add(a.SEG_ID); }); }
    if (k === "severe") { state.blocked.add("STAIR.A"); state.blocked.add("STAIR.B"); }
    document.querySelectorAll("#scenarios button").forEach(b => b.classList.toggle("on", b.dataset.k === k));
    recompute();
  }

  function renderStatic() {
    const evac = state.people.filter(p => p.status === "ok");
    state.tEnd = Math.max(...state.people.map(p => p.end || 0)) + 2;
    const tAll = evac.length ? Math.max(...evac.map(p => p.end)) : 0;
    $("estTotal").textContent = mmss(tAll);
    const byRoom = {};
    evac.forEach(p => byRoom[p.room] = Math.max(byRoom[p.room] || 0, p.end));
    const slow = Object.entries(byRoom).sort((a, b) => b[1] - a[1])[0];
    $("estSlow").textContent = slow ? `${G.rooms[slow[0]].name} (${short(G.rooms[slow[0]].level)}) · ${mmss(slow[1])}` : "–";
    $("estSlow").title = $("estSlow").textContent;
    document.querySelectorAll("#scenarios button").forEach(b => b.classList.toggle("on", b.dataset.k === state.scenario));
  }

  function renderDynamic() {
    const t = state.simT, ppl = state.people;
    $("simTime").textContent = mmss(t);
    $("phase").textContent = state.done ? "Complete" : state.running ? "Evacuating" : t > 0 ? "Paused" : "Ready";
    const out = ppl.filter(p => p.status === "ok" && p.end <= t).length;
    const assist = ppl.filter(p => p.status !== "ok");
    const inside = ppl.length - out - assist.filter(p => p.status === "trapped").length;
    $("kpis").innerHTML = [["Occupants", ppl.length], ["Outside", out], ["Inside", inside], ["Assist", assist.length]]
      .map(([l, n], i) => `<div class="kpi"><b class="${i === 3 && n ? "bad" : i === 1 && out === ppl.length - assist.length && t > 0 ? "ok" : ""}">${n}</b><span>${l}</span></div>`).join("");

    // assembly points
    const apCap = { "TK-1": 500, "TK-2": 300, "TK-3": 300 };
    $("aps").innerHTML = Object.entries(G.meta.assembly).map(([k, a]) => {
      const n = ppl.filter(p => p.ap === k && p.end <= t).length, planned = ppl.filter(p => p.ap === k).length;
      return `<li><div class="lbl"><span>${a.name}</span><b>${n}<span class="muted"> / ${planned}</span></b></div><div class="bar"><i style="width:${Math.min(100, n / apCap[k] * 100)}%"></i></div></li>`;
    }).join("");
    // stair load
    $("stairs").innerHTML = ["A", "B", "C"].map(s => {
      const closed = state.blocked.has("STAIR." + s);
      const n = ppl.filter(p => p.path.some(id => nodeIx[id].kind === "stair" && nodeIx[id].ref === s)).length;
      return `<li><div class="lbl"><span>Tangga ${s}</span><b class="${closed ? "bad" : ""}">${closed ? "closed" : n + " people"}</b></div><div class="bar stair ${closed ? "closed" : ""}"><i style="width:${Math.min(100, n / 400 * 100)}%"></i></div></li>`;
    }).join("");

    // floor table + badges
    const rows = [...G.meta.levels].sort((a, b) => b.order - a.order).map(l => {
      const on = ppl.filter(p => p.level === l.id);
      const still = on.filter(p => p.status === "trapped" || (p.leaveRoom === null || p.leaveRoom > t) && !(p.status === "refuge" && p.end <= t)).length;
      const refuge = on.filter(p => p.status === "refuge").length;
      const rooms = new Set(on.filter(p => p.status === "trapped" || p.leaveRoom === null || p.leaveRoom > t).map(p => p.room)).size;
      const btn = document.querySelector(`.floors button[data-id="${l.id}"]`);
      if (btn) { btn.querySelector(".badge")?.remove(); if (still) { const s = document.createElement("span"); s.className = "badge"; s.textContent = still; btn.appendChild(s); } }
      return `<tr class="${l.id === state.level ? "cur" : ""}"><td>${l.name}</td><td class="r">${on.length}</td><td class="r ${still ? "warn" : "ok"}">${still}</td><td class="r">${rooms ? rooms : '<span class="ok">✓</span>'}</td><td class="r ${refuge ? "bad" : ""}">${refuge}</td></tr>`;
    }).join("");
    $("floorTbl").innerHTML = `<tr><th>Floor</th><th class="r">People</th><th class="r">In rooms</th><th class="r">Rooms left</th><th class="r">Refuge</th></tr>${rows}`;

    // needs assistance
    $("assistCount").textContent = `(${assist.length})`;
    $("assist").innerHTML = assist.map(p => {
      const r = G.rooms[p.room];
      if (p.status === "trapped") return `<li><span>No route out<small>${r.name} · ${short(r.level)}</small></span><b class="bad">✕</b></li>`;
      const st = nodeIx[p.path[p.path.length - 1]];
      const waiting = p.end <= t;
      return `<li><span>Limited mobility${waiting ? " · at refuge" : " · moving"}<small>From ${r.name} → Tangga ${st.ref} refuge, ${short(st.level)}</small></span><b class="${waiting ? "bad" : "warn"}">${waiting ? mmss(t - p.end) : "…"}</b></li>`;
    }).join("") || `<li class="muted">Nobody yet.</li>`;

    // rooms on this floor
    const rm = Object.entries(G.rooms).filter(([, r]) => r.level === state.level && r.occ > 0).map(([uid, r]) => {
      const on = ppl.filter(p => p.room === uid);
      const trapped = on.some(p => p.status === "trapped");
      const left = on.filter(p => p.leaveRoom === null || p.leaveRoom > t).length;
      const status = trapped ? '<b class="bad">no route</b>' : left === 0 ? '<b class="ok">clear ✓</b>' : t === 0 ? `<b class="muted">${left}</b>` : `<b class="warn">${left} left</b>`;
      return `<li><span>${r.name}<small>${r.occ} people</small></span>${status}</li>`;
    });
    $("rooms").innerHTML = rm.join("");
  }

  function finish() {
    renderDynamic();
    const ref = state.people.filter(p => p.status === "refuge").length, tr = state.people.filter(p => p.status === "trapped").length;
    const b = $("banner");
    b.className = "banner done";
    b.textContent = `Everyone who can self-evacuate is outside after ${mmss(Math.max(...state.people.filter(p => p.status === "ok").map(p => p.end)))}.` +
      (ref ? ` ${ref} waiting at refuge areas for the rescue team.` : "") + (tr ? ` ${tr} with no route out.` : "");
    b.hidden = false;
    $("runBtn").textContent = "↺ Run again";
  }
  let flashT;
  function flash(msg) {
    const b = $("banner"); b.className = "banner"; b.textContent = msg; b.hidden = false;
    clearTimeout(flashT); flashT = setTimeout(() => { if (!state.done) b.hidden = true; }, 2200);
  }
});
