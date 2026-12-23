// ==UserScript==
// @name        Jigidi Auto Solver (experimentell)
// @namespace   to.soon.userjs.jigidi.auto
// @match       https://www.jigidi.com/solve*
// @match       https://www.jigidi.com/s/*
// @match       https://www.jigidi.com/*/solve*
// @match       https://www.jigidi.com/*/s/*
// @grant       none
// @run-at      document-start
// @version     2.1
// @description Loest Jigidi-Puzzles automatisch: erkennt Teile und bereits verbundene Bloecke aus den Zeichenaufrufen und zieht sie per simulierter Maus zusammen.
// @license     MIT
// @homepageURL https://github.com/smo0601-collab/Jigidi-Solver-automatic-Tampermonkey
// @downloadURL https://raw.githubusercontent.com/smo0601-collab/Jigidi-Solver-automatic-Tampermonkey/main/jigidi-auto-solver.user.js
// @updateURL   https://raw.githubusercontent.com/smo0601-collab/Jigidi-Solver-automatic-Tampermonkey/main/jigidi-auto-solver.user.js
// ==/UserScript==

// WICHTIG: Den "Jigidi Bingo Solver" und die Diagnose-Scripts fuer diese Seite deaktivieren.
// Laeuft mit @grant none direkt im Seitenkontext (noetig fuer Firefox), Einstellungen liegen in localStorage.
//
// Ablauf: 1. Zeichenaufrufe mitlesen -> Position jedes Teils.  2. Verbundene Teile zu Bloecken zusammenfassen und
// daraus das genaue Raster messen.  3. Immer den naechsten Block an den Hauptblock ziehen, Ziel relativ zum direkten
// Nachbarteil.  4. Ruettelprobe: Hauptblock bewegen; was nicht mitkommt, haengt nicht fest und wird neu gezogen.

(function () {
    'use strict';

    const VERSION = '2.1';

    // Wartezeiten je Zug in Bildern: ueber dem Teil, nach dem Druecken, Zwischenschritte, am Ziel, nach dem Loslassen
    const LEVELS = [
        { hover: 0, down: 0, steps: 1, hold: 0, after: 1 },
        { hover: 0, down: 1, steps: 1, hold: 1, after: 1 },
        { hover: 1, down: 1, steps: 2, hold: 1, after: 1 },
        { hover: 2, down: 2, steps: 5, hold: 3, after: 3 }
    ];
    // start = Anfangsstufe, min = schnellste erlaubte Stufe. Das Tempo passt sich an: Erfolg = schneller, Fehlgriff = langsamer
    const MODES = {
        vorsichtig: { start: 3, min: 3 },
        auto: { start: 2, min: 1 },
        turbo: { start: 1, min: 0 }
    };

    const store = {
        get(k, d) { try { const v = localStorage.getItem('jas_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
        set(k, v) { try { localStorage.setItem('jas_' + k, JSON.stringify(v)); } catch (e) { /* Speicher gesperrt oder voll */ } }
    };

    // ---------- Mitlesen der Zeichenaufrufe ----------
    // total: Anzahl putImageData-Aufrufe (= Teilebilder in Loesungsreihenfolge); piece: Teil-Canvas -> Daten des Teils
    const rec = { total: 0, buf: new WeakMap(), piece: new WeakMap(), list: [], seq: 0 };

    (function hook() {
        const proto = CanvasRenderingContext2D.prototype;
        const oPut = proto.putImageData, oDraw = proto.drawImage;

        proto.putImageData = function (img) {
            try { rec.buf.set(this.canvas, { raw: rec.total++, w: img.width, h: img.height }); } catch (e) { /* ignore */ }
            return oPut.apply(this, arguments);
        };
        proto.drawImage = function (src, a1, a2, a3, a4, a5, a6) {
            try {
                const cv = this.canvas;
                const p = rec.piece.get(src);
                if (p !== undefined) {
                    if (cv.isConnected) {
                        const m = this.getTransform();
                        const long = arguments.length >= 9;
                        p.x = m.e; p.y = m.f; p.s = Math.hypot(m.a, m.b); p.rot = m.b;
                        p.ox = long ? a5 : a1; p.oy = long ? a6 : a2;
                        p.cv = cv; p.t = ++rec.seq;
                    }
                } else if (!cv.isConnected) {
                    const b = rec.buf.get(src);
                    // Zwischenpuffer wird in das eigene Canvas des Teils kopiert
                    if (b && cv.width === b.w && cv.height === b.h) {
                        const q = { raw: b.raw, w: b.w, h: b.h, x: 0, y: 0, s: 0, rot: 0, ox: 0, oy: 0, cv: null, t: 0 };
                        rec.piece.set(cv, q);
                        rec.list[b.raw] = q;
                    }
                }
            } catch (e) { /* das Spiel darf nie an uns scheitern */ }
            return oDraw.apply(this, arguments);
        };
    })();

    // ---------- Warten, Stoppen, eigene Maus sperren ----------
    let running = false, stopRequested = false, held = null;
    const perf = { frames: 0, ms: 0 };

    const frame = () => new Promise((resolve, reject) => {
        const t = performance.now();
        const fin = () => {
            if (stopRequested) return reject(new Error('STOP'));
            // Im Hintergrund zeichnet der Browser nicht: pausieren, statt blind zu ziehen
            if (document.hidden) return setTimeout(fin, 300);
            perf.frames++; perf.ms += performance.now() - t;
            resolve();
        };
        if (document.hidden) setTimeout(fin, 300); else {
            let done = false;
            const once = () => { if (!done) { done = true; fin(); } };
            requestAnimationFrame(once);
            setTimeout(once, 400);
        }
    });
    const frames = async n => { for (let i = 0; i < n; i++) await frame(); };
    const sleep = ms => new Promise((resolve, reject) => setTimeout(() => stopRequested ? reject(new Error('STOP')) : resolve(), ms));

    // Waehrend des Laufs wuerde jede echte Mausbewegung das gezogene Teil mitreissen
    for (const type of ['mousemove', 'mousedown', 'mouseup', 'touchstart', 'touchmove', 'touchend', 'mousewheel', 'wheel']) {
        window.addEventListener(type, e => {
            if (!running || !e.isTrusted) return;
            const onCanvas = e.target && e.target.tagName === 'CANVAS';
            if (onCanvas || type === 'mousemove' || type === 'mouseup') e.stopImmediatePropagation();
        }, { capture: true, passive: true });
    }

    // ---------- Protokoll ----------
    let T0 = Date.now();
    let logLines = [], onLog = () => {};
    const trace = t => {
        const line = `[${((Date.now() - T0) / 1000).toFixed(1).padStart(6)}s] ${t}`;
        logLines.push(line);
        console.log('[AutoSolver]', line);
        onLog(line);
    };

    // ---------- Maus simulieren ----------
    function fire(cv, type, cx, cy, buttons) {
        cv.dispatchEvent(new MouseEvent('mouse' + type, {
            bubbles: true, cancelable: true, view: window,
            clientX: cx, clientY: cy, screenX: cx, screenY: cy, button: 0, buttons
        }));
    }
    function release() {
        if (held) { fire(held.cv, 'up', held.x, held.y, 0); held = null; }
    }

    // Zieht vom Canvas-Punkt (x, y) um (dx, dy). Browser runden Mauspositionen, deshalb wird hier bewusst selbst gerundet.
    async function drag(cv, x, y, dx, dy, L) {
        const r = cv.getBoundingClientRect();
        const kx = r.width / cv.width, ky = r.height / cv.height;
        const sx = Math.round(r.left + x * kx), sy = Math.round(r.top + y * ky);
        const ex = sx + Math.round(dx * kx), ey = sy + Math.round(dy * ky);
        fire(cv, 'move', sx - 2, sy - 1, 0);
        fire(cv, 'move', sx, sy, 0);
        await frames(L.hover);
        fire(cv, 'down', sx, sy, 1);
        held = { cv, x: sx, y: sy };
        await frames(L.down);
        for (let i = 1; i <= L.steps; i++) {
            held.x = Math.round(sx + (ex - sx) * i / L.steps);
            held.y = Math.round(sy + (ey - sy) * i / L.steps);
            fire(cv, 'move', held.x, held.y, 1);
            if (i < L.steps) await frame();
        }
        await frames(L.hold);
        release();
        await frames(L.after);
    }

    // ---------- Loesen ----------
    const median = a => { const b = [...a].sort((p, q) => p - q); return b[b.length >> 1]; };
    const bodyClass = () => (document.getElementById('body') || document.body).className.replace(/\s+/g, ' ').trim();

    async function solve(cols, rows, ui) {
        const N = cols * rows;
        const mode = MODES[ui.mode] || MODES.auto;
        trace(`Auto Solver v${VERSION}, ${cols}x${rows} = ${N} Teile, Tempo ${ui.mode}`);

        // 1) Warten, bis alle Teile erzeugt, gezeichnet und das Spiel gestartet ist
        let P = null, why = '';
        for (let i = 0; i < 240 && !P; i++) {
            const base = rec.total - N; // nach einem Neustart im Spiel zaehlt der letzte Satz Teile
            const set = rec.list.slice(Math.max(0, base), base + N);
            const drawn = set.filter(p => p && p.t > 0).length;
            if (/game-loading|mode-init/.test(bodyClass())) why = 'Warte auf Spielstart (falls noetig im Spiel auf Start klicken)';
            else if (rec.total < N || rec.total % N !== 0) why = `Teile erzeugt: ${rec.total}, erwartet: ${N}`;
            else if (drawn < N) why = `Teile sichtbar: ${drawn}/${N} (evtl. herauszoomen)`;
            else { P = set; break; }
            ui.status(why + ' ...');
            // Jigidi zeichnet nur bei Aenderungen: kleine Mausbewegung stoesst ein neues Bild an
            const c = document.querySelector('canvas');
            if (c && i % 4 === 3) { fire(c, 'move', 5 + i % 3, 5, 0); }
            await sleep(250);
        }
        if (!P) throw new Error('Abbruch nach 60 s. ' + why);
        const cv = P[0].cv;
        if (P.some(p => Math.abs(p.rot) > 1e-6)) throw new Error('Gedrehte Teile werden nicht unterstuetzt.');
        const wasActive = /game-active/.test(bodyClass());
        const finished = () => wasActive && !/game-active/.test(bodyClass());

        const col = id => id % cols, row = id => Math.floor(id / cols);
        const neighbours = id => {
            const c = col(id), r = row(id), o = [];
            if (c > 0) o.push(id - 1);
            if (c < cols - 1) o.push(id + 1);
            if (r > 0) o.push(id - cols);
            if (r < rows - 1) o.push(id + cols);
            return o;
        };

        // 2) Raster: erst grob aus dem Teilebild, dann genau aus Teilen, die schon verbunden sind
        const s = P[0].s;
        const cell = {
            x: 2 * s * (Math.min(...P.map(p => Math.abs(p.ox))) - 1),
            y: 2 * s * (Math.min(...P.map(p => Math.abs(p.oy))) - 1)
        };
        const calibrate = () => {
            const tol = 0.08, dxs = [], dys = [];
            for (let id = 0; id < N; id++) {
                const p = P[id];
                if (col(id) < cols - 1) {
                    const q = P[id + 1], dx = q.x - p.x;
                    if (Math.abs(q.y - p.y) < 0.06 * cell.y && Math.abs(dx - cell.x) < tol * cell.x) dxs.push(dx);
                }
                if (row(id) < rows - 1) {
                    const q = P[id + cols], dy = q.y - p.y;
                    if (Math.abs(q.x - p.x) < 0.06 * cell.x && Math.abs(dy - cell.y) < tol * cell.y) dys.push(dy);
                }
            }
            if (dxs.length > 2) cell.x = median(dxs);
            if (dys.length > 2) cell.y = median(dys);
            return dxs.length + dys.length;
        };
        const rough = `${cell.x.toFixed(2)}x${cell.y.toFixed(2)}`;
        const pairs = calibrate();
        const pitch = Math.min(cell.x, cell.y);
        trace(`Massstab ${s.toFixed(3)}, Raster geschaetzt ${rough}px, gemessen ${cell.x.toFixed(2)}x${cell.y.toFixed(2)}px (${pairs} verbundene Paare)`);

        // 3) Bloecke. grp[id] = Blocknummer, members = Blocknummer -> Teile
        const grp = new Int32Array(N);
        const members = new Map();
        let nextG = 0;
        const setGroup = ids => {
            const g = nextG++;
            for (const id of ids) {
                const old = members.get(grp[id]);
                if (old) { old.delete(id); if (!old.size) members.delete(grp[id]); }
                grp[id] = g;
            }
            members.set(g, new Set(ids));
            return g;
        };
        const join = (a, b) => {
            if (a === b) return a;
            let A = members.get(a), B = members.get(b);
            if (A.size < B.size) { [a, b] = [b, a]; [A, B] = [B, A]; }
            for (const id of B) { grp[id] = a; A.add(id); }
            members.delete(b);
            return a;
        };
        const fits = (a, b, tol) => Math.abs(P[b].x - P[a].x - (col(b) - col(a)) * cell.x) < tol &&
                                    Math.abs(P[b].y - P[a].y - (row(b) - row(a)) * cell.y) < tol;
        grp.fill(-1);
        for (let id = 0; id < N; id++) setGroup([id]);
        const startTol = Math.max(0.15, 0.03 * pitch);
        for (let id = 0; id < N; id++) for (const n of neighbours(id)) if (n > id && fits(id, n, startTol)) join(grp[id], grp[n]);

        const biggest = () => { let b = -1, n = 0; for (const [g, m] of members) if (m.size > n) { n = m.size; b = g; } return b; };
        let mainId; // ein Teil des Hauptblocks, der Block selbst ist immer grp[mainId]
        if (members.get(biggest()).size > 1) mainId = members.get(biggest()).values().next().value;
        else mainId = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
        const main = () => grp[mainId];
        trace(`Start: ${members.size} Bloecke, groesster hat ${members.get(main()).size} Teile -> mindestens ${members.size - 1} Zuege noetig`);

        // Greifpunkt eines Teils, der von keinem spaeter gezeichneten (obenliegenden) fremden Teil verdeckt ist
        const PTS = [[0, 0], [0.22, 0], [-0.22, 0], [0, 0.22], [0, -0.22], [0.22, 0.22], [-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22]];
        const grip = id => {
            const p = P[id];
            const near = P.filter(q => q.t > p.t && grp[q.raw % N] !== grp[id] && Math.abs(q.x - p.x) < 2 * cell.x && Math.abs(q.y - p.y) < 2 * cell.y);
            for (const [ox, oy] of PTS) {
                const x = p.x + ox * cell.x, y = p.y + oy * cell.y;
                if (x < 2 || y < 2 || x > cv.width - 2 || y > cv.height - 2) continue;
                if (!near.some(q => {
                    const l = q.x + q.ox * q.s, t = q.y + q.oy * q.s;
                    return x > l && x < l + q.w * q.s && y > t && y < t + q.h * q.s;
                })) return { id, x, y };
            }
            return null;
        };
        const gripBlock = g => {
            let i = 0;
            for (const id of members.get(g)) {
                const h = grip(id);
                if (h) return h;
                if (++i > 60) break;
            }
            return null;
        };

        // 4) Ein Zug: Block am Greifpunkt h um (dx, dy) ziehen und aus der Bewegung lernen, was wirklich zusammenhaengt
        const X = new Float64Array(N), Y = new Float64Array(N);
        const stat = { moves: 0, miss: 0, off: 0, wrong: 0, pan: 0 };
        let level = mode.start, streak = 0;
        const banned = [0, 0, 0, 0];
        const good = () => { if (++streak >= 10 && level > mode.min && banned[level - 1] < 2) { level--; streak = 0; } };
        const bad = () => { streak = 0; banned[level]++; if (level < LEVELS.length - 1) level++; };

        const panBack = async (dx, dy) => {
            for (let y = 20; y < cv.height; y += Math.ceil(cell.y)) for (let x = 20; x < cv.width; x += Math.ceil(cell.x)) {
                if (P.some(q => Math.abs(q.x - x) < cell.x && Math.abs(q.y - y) < cell.y)) continue;
                await drag(cv, x, y, dx, dy, LEVELS[3]);
                await frames(2);
                return;
            }
        };
        const moveBlock = async (h, dx, dy) => {
            for (let i = 0; i < N; i++) { X[i] = P[i].x; Y[i] = P[i].y; }
            const believed = new Set(members.get(grp[h.id]));
            await drag(cv, h.x, h.y, dx, dy, LEVELS[level]);
            stat.moves++;
            const reached = () => Math.abs(P[h.id].x - X[h.id] - dx) < tolDrop && Math.abs(P[h.id].y - Y[h.id] - dy) < tolDrop;
            for (let i = 0; i < 12 && !reached() && !finished(); i++) await frame();
            if (finished()) return 'fertig';

            const moved = [];
            for (let i = 0; i < N; i++) if (Math.hypot(P[i].x - X[i], P[i].y - Y[i]) > 0.75) moved.push(i);
            if (Math.hypot(dx, dy) > 2) {
                if (moved.length === N && believed.size < N) { // Hintergrund erwischt: Ansicht zurueckschieben
                    stat.pan++;
                    await panBack(X[0] - P[0].x, Y[0] - P[0].y);
                    return 'verfehlt';
                }
                if (!moved.includes(h.id)) {
                    if (moved.length) { stat.wrong++; setGroup(moved); return 'falsches Teil'; }
                    stat.miss++;
                    return 'verfehlt';
                }
                // Bewegt wurde genau ein echter Block: Annahmen korrigieren
                if (moved.length !== believed.size || moved.some(i => !believed.has(i))) {
                    setGroup(moved);
                    for (const id of believed) if (P[id].x === X[id] && P[id].y === Y[id] && grp[id] !== grp[h.id]) setGroup([id]);
                }
            }
            if (!reached()) { stat.off++; return 'daneben'; }
            return 'ok';
        };
        const tolDrop = Math.max(1.5, 0.15 * pitch);

        // Brett muss auf den Canvas passen: ggf. Hauptblock (oder erstes Teil) verschieben
        const placeMain = async () => {
            const p = P[mainId];
            const l = p.x - (col(mainId) + 0.7) * cell.x, t = p.y - (row(mainId) + 0.7) * cell.y;
            const w = (cols + 0.4) * cell.x, h = (rows + 0.4) * cell.y;
            const shift = (a, len, max) => len > max ? (max - len) / 2 - a : a < 0 ? -a : a + len > max ? max - len - a : 0;
            const dx = shift(l, w, cv.width), dy = shift(t, h, cv.height);
            if (w > cv.width || h > cv.height) trace('Hinweis: Das fertige Puzzle ist groesser als der sichtbare Bereich, bitte herauszoomen.');
            if (Math.hypot(dx, dy) < 3) return;
            const g = gripBlock(main());
            if (g) trace(`Hauptblock in den sichtbaren Bereich schieben: ${await moveBlock(g, dx, dy)}`);
        };

        const fails = new Map(); // Teil -> Fehlversuche
        const t0 = Date.now();
        const report = () => {
            const have = members.get(main()).size, left = members.size - 1;
            const done = Math.max(1, stat.moves);
            const eta = stat.moves > 4 ? `, noch ca. ${Math.max(1, Math.round((Date.now() - t0) / done * left / 1000))} s` : '';
            ui.progress(have / N);
            ui.status(`${have}/${N} Teile verbunden, ${left} Bloecke uebrig${eta}`);
        };

        // Kleinster Weg, der das Teil id unter dem Hauptblock freilegt
        const uncover = async id => {
            // Liegt ein loser Block obenauf? Dann den obersten davon an seinen Platz im Raster legen
            const over = P.filter(q => {
                const o = q.raw % N;
                return q.t > P[id].t && grp[o] !== grp[id] && Math.abs(q.x - P[id].x) < 1.3 * cell.x && Math.abs(q.y - P[id].y) < 1.3 * cell.y;
            }).sort((a, b) => b.t - a.t).map(q => q.raw % N);
            for (const o of over) {
                if (grp[o] === main()) continue;
                const h = grip(o) || gripBlock(grp[o]);
                if (!h) continue;
                const tx = P[mainId].x + (col(h.id) - col(mainId)) * cell.x, ty = P[mainId].y + (row(h.id) - row(mainId)) * cell.y;
                if (Math.hypot(tx - P[h.id].x, ty - P[h.id].y) < 3) continue;
                const res = await moveBlock(h, tx - P[h.id].x, ty - P[h.id].y);
                trace(`Teil ${id} ist von Teil ${o} verdeckt, dieses an seinen Platz gelegt: ${res}`);
                return res !== 'verfehlt';
            }
            if (!over.some(o => grp[o] === main())) return false;
            let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
            for (const m of members.get(main())) { l = Math.min(l, P[m].x); r = Math.max(r, P[m].x); t = Math.min(t, P[m].y); b = Math.max(b, P[m].y); }
            const p = P[id], mx = 1.6 * cell.x, my = 1.6 * cell.y;
            const opts = [[p.x + mx - l, 0], [p.x - mx - r, 0], [0, p.y + my - t], [0, p.y - my - b]]
                .filter(([dx, dy]) => l + dx > cell.x && r + dx < cv.width - cell.x && t + dy > cell.y && b + dy < cv.height - cell.y)
                .sort((a, c) => Math.hypot(...a) - Math.hypot(...c));
            const g = gripBlock(main());
            if (!opts.length || !g) return false;
            const res = await moveBlock(g, opts[0][0], opts[0][1]);
            trace(`Teil ${id} liegt unter dem Hauptblock, Block beiseite geschoben: ${res}`);
            return res === 'ok';
        };

        // Verbindet alle Bloecke mit dem Hauptblock
        const assemble = async () => {
            let sinceCal = 0, uncovered = 0;
            while (members.size > 1) {
                if (finished()) return;
                report();
                // Kandidaten: fremde Teile direkt neben dem Hauptblock, wenigste Fehlversuche zuerst
                let best = null, covered = null;
                const seen = new Set();
                for (const m of members.get(main())) for (const n of neighbours(m)) {
                    if (grp[n] === main() || seen.has(n)) continue;
                    seen.add(n);
                    const f = fails.get(n) || 0;
                    if (f >= 8) continue;
                    if (best && f >= best.f) continue;
                    const h = grip(n) || gripBlock(grp[n]);
                    if (h) { best = { h, n, m, f }; if (!f) break; } else if (covered === null) covered = n;
                }
                if (!best) {
                    if (covered !== null && uncovered++ < 40 && await uncover(covered)) continue;
                    return;
                }
                const { h, m, n, f } = best;
                // Ziel relativ zum direkten Nachbarn im Hauptblock; bei Wiederholung um 1 px versetzt
                const jit = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [0, 0]][f % 8];
                const dx = P[m].x + (col(h.id) - col(m)) * cell.x - P[h.id].x + jit[0];
                const dy = P[m].y + (row(h.id) - row(m)) * cell.y - P[h.id].y + jit[1];
                const size = members.get(grp[h.id]).size, lv = level;
                const res = await moveBlock(h, dx, dy);
                if (res === 'fertig') return;
                if (res === 'ok') {
                    if (fits(m, h.id, tolDrop + 1)) join(main(), grp[h.id]);
                    good();
                    if (++sinceCal === 8 || sinceCal % 60 === 0) calibrate();
                } else {
                    fails.set(n, f + 1);
                    bad();
                }
                if (res !== 'ok' || size > 1 || stat.moves <= 5 || stat.moves % 50 === 0) {
                    trace(`Zug ${stat.moves}: Teil ${h.id} (Block ${size}) neben ${m}: ${res} [Stufe ${lv}]`);
                }
            }
        };

        // Ruettelprobe: Hauptblock ein Stueck ziehen. Nur was mitkommt, haengt wirklich fest.
        const shake = async () => {
            const g = gripBlock(main());
            if (!g) return 0;
            const before = members.get(main()).size;
            const dir = P[mainId].x > cv.width / 2 ? -1 : 1;
            for (let i = 0; i < 3; i++) {
                const res = await moveBlock(g, dir * Math.max(4, Math.round(0.5 * cell.x)), 0);
                if (res === 'fertig') return 0;
                if (res === 'ok' || members.get(grp[g.id]).size !== before) break;
                bad();
            }
            mainId = g.id;
            if (members.get(main()).size < members.get(biggest()).size) mainId = members.get(biggest()).values().next().value;
            return before - members.get(main()).size;
        };

        await placeMain();
        for (let pass = 1; pass <= 6; pass++) {
            await assemble();
            await frames(6);
            if (finished()) break;
            const loose = await shake();
            if (finished()) break;
            trace(`Ruettelprobe ${pass}: ${loose} Teile hingen nicht fest, ${members.size} Bloecke`);
            if (members.size === 1) { await frames(10); break; }
            if (pass > 1) fails.clear();
        }

        const ok = finished() || members.size === 1;
        const have = ok ? N : members.get(main()).size;
        ui.progress(have / N);
        const sec = (Date.now() - t0) / 1000;
        trace(`Zusammenfassung: ${have}/${N} Teile verbunden in ${sec.toFixed(1)} s, ${stat.moves} Zuege (${(sec * 1000 / Math.max(1, stat.moves)).toFixed(0)} ms pro Zug), ` +
            `${stat.miss} verfehlt, ${stat.wrong} falsches Teil, ${stat.off} daneben, ${stat.pan} Hintergrund, Endstufe ${level}, Bilddauer ${(perf.ms / Math.max(1, perf.frames)).toFixed(0)} ms`);
        trace(`Spielstatus: ${bodyClass()}`);
        return { ok, have, N, sec };
    }

    // ---------- Protokolldatei ----------
    function saveLog(reason) {
        let text = store.get('lastlog', '');
        if (logLines.length) {
            text = [`Jigidi Auto Solver v${VERSION} - Protokoll (${reason})`, `Zeit: ${new Date().toISOString()}`,
                `Seite: ${location.href}`, `Browser: ${navigator.userAgent}`, ''].concat(logLines).join('\n') + '\n';
            store.set('lastlog', text);
        }
        return text;
    }
    function download(text) {
        const name = `jigidi-protokoll-${new Date().toLocaleString('sv').replace(/[-:]/g, '').replace(' ', '-')}.txt`;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
        return name;
    }

    // ---------- Bedienfeld ----------
    function start() {
        const info = document.getElementById('tool-info-panel');
        const dim = info && info.textContent.match(/(\d+)\s*[×x]\s*(\d+)/);
        if (!dim) return;
        const cols = +dim[1], rows = +dim[2];

        const box = document.createElement('div');
        box.id = 'jigidi-auto-solver';
        box.innerHTML = `
            <hr>
            <strong>Auto Solver ${VERSION}</strong>
            <div style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:.5rem 0">
                <button type="button" class="btn em" id="jas-go">Auto-Solve</button>
                <label style="font-size:.85rem">Tempo
                    <select id="jas-mode" style="color:#000;background:#fff">
                        <option value="vorsichtig">vorsichtig</option>
                        <option value="auto">auto</option>
                        <option value="turbo">turbo</option>
                    </select></label>
            </div>
            <div style="height:6px;background:#8884;border-radius:3px;overflow:hidden"><div id="jas-bar" style="height:100%;width:0;background:#2e9e4f"></div></div>
            <div id="jas-status" role="status" style="font-size:.85rem;margin:.4rem 0"></div>
            <details style="font-size:.85rem"><summary>Protokoll</summary>
                <pre id="jas-log" style="font-size:.7rem;max-height:14rem;overflow:auto;white-space:pre-wrap;user-select:all;margin:.4rem 0"></pre>
                <button type="button" class="btn" id="jas-save">Speichern (.txt)</button>
                <label><input type="checkbox" id="jas-auto" style="display:inline-block;width:auto"> automatisch nach jedem Lauf speichern</label>
            </details>
            <hr>`;
        info.after(box);
        const $ = id => document.getElementById(id);
        const go = $('jas-go'), mode = $('jas-mode'), auto = $('jas-auto'), logBox = $('jas-log');
        const status = t => { $('jas-status').textContent = t; };
        mode.value = MODES[store.get('mode', 'auto')] ? store.get('mode', 'auto') : 'auto';
        auto.checked = store.get('autosave', false);
        mode.addEventListener('change', () => store.set('mode', mode.value));
        auto.addEventListener('change', () => store.set('autosave', auto.checked));
        onLog = line => { logBox.append(line + '\n'); logBox.scrollTop = logBox.scrollHeight; };

        const signedIn = /(^|;\s*)access-token=/.test(document.cookie);
        const hints = [];
        if (!signedIn) hints.push('Nicht eingeloggt: Der Fortschritt geht beim Neuladen verloren.');
        if (!/no-clock/.test(bodyClass())) hints.push('Zen Mode ist aus: Die Zeit koennte in der Bestenliste landen.');
        status(hints.join(' ') || 'Bereit.');

        const stop = () => { if (running && !stopRequested) { stopRequested = true; status('Stoppe ...'); } };
        const run = async () => {
            running = true; stopRequested = false;
            logLines = []; logBox.textContent = ''; T0 = Date.now(); perf.frames = perf.ms = 0;
            go.textContent = 'Stop (Esc)'; mode.disabled = true;
            let reason = 'fertig', msg;
            try {
                const r = await solve(cols, rows, { mode: mode.value, status, progress: f => { $('jas-bar').style.width = (f * 100).toFixed(1) + '%'; } });
                msg = r.ok ? `Geloest: ${r.N} Teile in ${Math.round(r.sec)} s.`
                    : `${r.have}/${r.N} Teile verbunden, der Rest liess sich nicht greifen. Nochmal starten setzt dort fort.`;
                if (!r.ok) reason = 'unvollstaendig';
            } catch (e) {
                if (e.message === 'STOP') { reason = 'gestoppt'; msg = 'Gestoppt. Auto-Solve macht an dieser Stelle weiter.'; trace('Vom Benutzer gestoppt.'); }
                else { reason = 'fehler'; msg = 'Fehler: ' + e.message; console.error('[AutoSolver]', e); trace(msg); }
            } finally {
                release(); // nie ein Teil an der Maus haengen lassen
                running = false; stopRequested = false;
                go.textContent = 'Auto-Solve'; mode.disabled = false;
            }
            const text = saveLog(reason);
            status(msg + (auto.checked ? ' Protokoll: ' + download(text) : ''));
        };
        go.addEventListener('click', () => { if (running) stop(); else run(); });
        window.addEventListener('keydown', e => { if (e.key === 'Escape' && running) { e.stopImmediatePropagation(); stop(); } }, true);
        $('jas-save').addEventListener('click', () => { const t = saveLog('manuell'); status(t ? 'Protokoll gespeichert: ' + download(t) : 'Noch kein Protokoll vorhanden.'); });
    }

    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start);
})();
