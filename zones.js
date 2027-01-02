// Zone watch — top-bar badges + Option Lab "📐 Zones" tab: live index chart (Kite candles + the header feed),
// timeframes, and three drawing tools (horizontal line, channel, Fibonacci) that the backend watches and
// reports on Telegram. Read-only: no orders. Backend: /api/zones (zone_watch.py). Built here on a plain canvas.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const E = { bull: '🟢', bear: '🔴', chop: '⚪' }, W = { bull: 'Bullish', bear: 'Bearish', chop: 'Chop' };
    const C = { bull: '#16a34a', bear: '#dc2626', chop: '#cbd5e1' };
    const TF = [['minute', '1m', 1, 5], ['3minute', '3m', 3, 15], ['5minute', '5m', 5, 25], ['15minute', '15m', 15, 45], ['60minute', '1h', 60, 150], ['day', '1D', 375, 700], ['week', '1W', 1875, 0], ['month', '1M', 8000, 0]];
    const wkKey = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - (x.getUTCDay() + 6) % 7); return x.toISOString().slice(0, 10); };   // Monday of the week
    const bucketOf = d => TF[TFI][0] === 'week' ? wkKey(d) : TF[TFI][0] === 'month' ? d.slice(0, 7) + '-01' : d;
    const isDayUp = () => ['day', 'week', 'month'].includes(TF[TFI][0]);
    const RAT = [0, 0.382, 0.5, 0.618, 1];
    const MAXN = [375, 250, 225, 250, 140, 20, 52, 48], MINN = 10;
    let FREE = false; try { FREE = localStorage.getItem('bvr_zn_free') === '1'; } catch (e) { /* */ }          // widest zoom-out per timeframe (1D: ~20 days, readable)
    let SENS = 1.12; try { SENS = +localStorage.getItem('bvr_zn_sens') || 1.12; } catch (e) { /* */ }
    let TIP = true; try { TIP = localStorage.getItem('bvr_zn_tip') !== '0'; } catch (e) { /* */ }
    const PAL = ['#dc2626', '#7c3aed', '#0d9488', '#ea580c', '#2563eb', '#db2777'];
    let SUB = false, LIVEON = true;
    try { SUB = localStorage.getItem('bvr_zn_sub') === '1'; LIVEON = localStorage.getItem('bvr_zn_live') !== '0'; } catch (e) { /* */ }
    // subtle (office) palette: low contrast greys that fade out at an angle; normal palette for home
    const PC = () => SUB ? { up: '#c9ced5', dn: '#c9ced5', grid: '#f8f9fb', day: '#f0f2f5', txt: '#d0d5dc', line: '#d3d8de', last: '#dde1e6', fib: '#c8ced6', fa: .018 }
                         : { up: '#16a34a', dn: '#dc2626', grid: '#eef2f7', day: '#cbd5e1', txt: '#64748b', line: '#000000', last: '#ef4444', fib: null, fa: .10 };
    const col = () => SUB ? PC().fib : getComputedStyle(document.documentElement).getPropertyValue('--th-profit').trim() || '#2563eb';   // theme colour, like Simulate (Blue: blue, Iron Man: gold)
    const capN = n => Math.max(MINN, Math.min(FREE ? 1e9 : MAXN[TFI], CH.length, Math.round(n)));
    let Z = {}, F = {}, LN = {};
    const uid = () => sessionStorage.getItem('user_id');
    const get = (p, o) => fetch(API + '/api/zones' + p, Object.assign({ headers: { 'X-User-ID': uid(), 'Content-Type': 'application/json' } }, o || {})).then(r => r.json());
    const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const pct = r => (r * 100).toFixed(1).replace('.0', '') + '%';
    // trading-minute position (weekdays × 375 + minutes since 09:15) — same formula as the backend
    const ORD = s => { const d = new Date(s.slice(0, 10) + 'T00:00:00Z'), days = Math.round((d - Date.UTC(2020, 0, 6)) / 864e5);
        const wk = Math.floor(days / 7) * 5 + Math.min(days % 7, 5); const hm = s.length > 10 ? mins(s.slice(11, 16)) : 555; return wk * 375 + hm - 555; };

    window.bvrZoneBadge = ix => {
        const z = Z[ix]; if (!z) return '';
        const held = Math.max(0, mins(z.at) - mins(z.since) + 1);
        return ` <span class="zn-badge zn-${z.zone}" onclick="event.stopPropagation();bvrZones('${ix}')" title="Zone watch — click for details">${E[z.zone]} ${W[z.zone]} · ${held}m</span>`;
    };
    const take = j => { Z = j.zones || Z; F = j.fibs || F; LN = j.lines || LN; };
    async function poll() {
        if (!uid() || document.hidden) return;
        try { const j = await get(''); if (j.success) { take(j); window.paintIndexTicker && paintIndexTicker(); if (host()) { paintTop(); list(); } } } catch (e) { /* keep last */ }
    }
    setInterval(poll, 20000); document.addEventListener('DOMContentLoaded', () => setTimeout(poll, 1200));

    // ── state ──
    let FULL = location.hash === '#zones', IX = 'NIFTY', TFI = 0, CH = [], HOST = null, tool = 'none', draft = null, view = { n: 0, end: 0 }, hover = null, pend = null;
    try { TFI = Math.max(0, TF.findIndex(t => t[0] === localStorage.getItem('bvr_zn_tf'))); } catch (e) { /* */ }
    const host = () => document.getElementById('znBox') || (HOST && document.body.contains(HOST) ? HOST : null);
    window.initZones = el => { HOST = el; build(); };
    window.bvrZones = ix => {
        IX = ix;
        if (!(HOST && document.body.contains(HOST) && HOST.offsetParent)) {
            let m = document.getElementById('znBox');
            if (!m) { m = document.createElement('div'); m.id = 'znBox'; m.className = 'zn-modal'; m.onclick = e => { if (e.target === m) m.remove(); }; document.body.appendChild(m); }
        }
        build();
    };

    function build() {
        const m = host(); if (!m) return; const modal = m.id === 'znBox';
        m.innerHTML = `<div class="zn-card${modal ? '' : ' zn-inline'}${FULL && !modal ? ' zn-full' : ''}">
            <div class="zn-hd"><b>Zone watch</b>${['NIFTY', 'BANKNIFTY', 'SENSEX'].map(k => `<button class="zn-tab${k === IX ? ' on' : ''}" onclick="bvrZones('${k}')">${k}</button>`).join('')}
              <span class="zn-acts">${modal || location.hash === '#zones' ? '' : `<button onclick="bvrZnFull()" title="${FULL ? 'Exit full screen (Esc)' : 'Full screen'}">${FULL ? '🗗 Exit full screen' : '⛶ Full screen'}</button>`}
              <button onclick="bvrZnTab()" title="Open Zones in its own browser tab">↗ New tab</button>
              ${modal ? `<button class="zn-x" onclick="document.getElementById('znBox').remove()">✕</button>` : ''}</span></div>
            <div id="znTop"></div>
            <div class="zn-wrap${SUB ? ' zn-sub' : ''}"><canvas id="znCv"></canvas>
              <div class="zn-ov"><span class="zn-live${LIVEON ? '' : ' zn-paused'}" id="znLive">${LIVEON ? '● live' : '⏸ paused'}</span>
                <select onchange="bvrZnTool(this.value)" title="Drawing tool">${[['none', 'Default'], ['fib', '📐 Fibonacci'], ['hline', '━ Line'], ['chan', '⫽ Channel']].map(t => `<option value="${t[0]}"${tool === t[0] ? ' selected' : ''}>${t[1]}</option>`).join('')}</select>
 <label class="zn-tipt" title="Live updates for this chart"><input type="checkbox" ${LIVEON ? 'checked' : ''} onchange="bvrZnLive(this.checked)"> Live</label> <label class="zn-tipt" title="Low-contrast look for the office"><input type="checkbox" ${SUB ? 'checked' : ''} onchange="bvrZnSub(this.checked)"> Subtle</label> <label class="zn-tipt" title="Zoom out past the readable limit"><input type="checkbox" ${FREE ? 'checked' : ''} onchange="bvrZnFree(this.checked)"> Unlimited zoom</label> <label class="zn-tipt"><input type="checkbox" ${TIP ? 'checked' : ''} onchange="bvrZnTip(this.checked)"> Tooltip</label>
                <select onchange="bvrZnSens(+this.value)" title="Zoom sensitivity">${[[1.05, '🔍 Fine'], [1.12, '🔍 Normal'], [1.25, '🔍 Fast']].map(o => `<option value="${o[0]}"${o[0] === SENS ? ' selected' : ''}>${o[1]}</option>`).join('')}</select>
                <select onchange="bvrZnTf(+this.value)" title="Timeframe">${TF.map((t, i) => `<option value="${i}"${i === TFI ? ' selected' : ''}>${t[1]}</option>`).join('')}</select></div>
              <div class="zn-zoom"><button onclick="bvrZnZoom(1.25)" title="Zoom out">−</button><button onclick="bvrZnZoom(0.8)" title="Zoom in">+</button><button onclick="bvrZnZoom(0)" title="Reset">⟲</button></div>
              <div class="zn-hint" id="znHint"></div></div>
            <div class="zn-pick" id="znPick"></div>
            <div class="zn-sec">Watched on Telegram</div><div id="znList"></div>
        </div>`;
        paintTop(); list(); hint(); fit(); load();
    }
    function fit() {       // chart fills the rest of the window — no scrolling to reach its bottom
        const cv = document.getElementById('znCv'); if (!cv) return;
        const top = cv.getBoundingClientRect().top + window.scrollY, hdr = (document.querySelector('.hdr, header') || { offsetHeight: 0 }).offsetHeight;
        const below = 70;   // just the 'Watched on Telegram' heading peeks in; the list scrolls below — more watches never shrink the chart
        cv.style.height = Math.max(320, window.innerHeight - Math.max(0, top - window.scrollY) - below - 16) + 'px';
        draw();
    }
    window.addEventListener('resize', () => { if (host()) fit(); });
    function hint() {
        const h = document.getElementById('znHint'); if (!h) return;
        h.textContent = (tool === 'none' ? '' : 'drag the time axis to move · ') + { none: 'drag to move · scroll or +/− to zoom', hline: 'click a price to place a line', chan: 'drag along one edge, then move to set the width and click', fib: 'drag across a swing — its highest high and lowest low' }[tool];
    }
    window.bvrZnTf = i => { TFI = i; try { localStorage.setItem('bvr_zn_tf', TF[i][0]); } catch (e) { /* */ } build(); };
    window.bvrZnTool = t => { tool = t; draft = null; pend = null; hint(); const p = document.getElementById('znPick'); if (p) p.innerHTML = ''; draw(); };
    window.bvrZnFull = () => { if (location.hash === '#zones') return; FULL = !FULL; document.body.classList.toggle('zn-lock', FULL); build(); };
    window.bvrZnTab = () => { try { sessionStorage.setItem('bvr_zn_ix', IX); } catch (e) { /* */ } window.open(location.pathname + location.search + '#zones', '_blank'); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && FULL && location.hash !== '#zones' && host()) bvrZnFull(); });
    // own browser tab: index.html#zones opens straight into a full-screen Zones view
    if (location.hash === '#zones') document.addEventListener('DOMContentLoaded', () => {
        const go = () => { if (!uid()) return setTimeout(go, 500);
            try { IX = sessionStorage.getItem('bvr_zn_ix') || IX; } catch (e) { /* */ }
            const el = document.createElement('div'); el.id = 'znTabHost'; document.body.appendChild(el); document.body.classList.add('zn-lock');
            document.title = 'Zones · BVR Funds'; HOST = el; build(); };
        setTimeout(go, 900);
    });
    window.bvrZnFree = v => { FREE = v; try { localStorage.setItem('bvr_zn_free', v ? '1' : '0'); } catch (e) { /* */ } if (!v) view.n = capN(view.n); draw(); };
    window.bvrZnSub = v => { SUB = v; try { localStorage.setItem('bvr_zn_sub', v ? '1' : '0'); } catch (e) { /* */ } const w = document.querySelector('.zn-wrap'); if (w) w.classList.toggle('zn-sub', v); draw(); };   // keeps your zoom
    window.bvrZnLive = v => { LIVEON = v; try { localStorage.setItem('bvr_zn_live', v ? '1' : '0'); } catch (e) { /* */ } if (!v && ES) { ES.close(); ES = null; }
        const lv = document.getElementById('znLive'); if (lv) { lv.textContent = v ? '● live' : '⏸ paused'; lv.classList.toggle('zn-paused', !v); } if (v) load(); };
    window.bvrZnTip = v => { TIP = v; try { localStorage.setItem('bvr_zn_tip', v ? '1' : '0'); } catch (e) { /* */ } draw(); };
    window.bvrZnSens = v => { SENS = v; try { localStorage.setItem('bvr_zn_sens', v); } catch (e) { /* */ } };
    window.bvrZnZoom = f => { if (!CH.length) return; if (!f) view = { n: capN(MAXN[TFI]), end: CH.length }; else { view.n = capN(view.n * (f > 1 ? SENS * SENS : 1 / (SENS * SENS))); view.end = Math.max(view.end, view.n); } draw(); };

    function paintTop() {
        const el = document.getElementById('znTop'); if (!el) return; const z = Z[IX];
        if (!z || !z.strip.length) { el.innerHTML = '<div class="zn-mute">Zones start at 09:16 on a trading day.</div>'; return; }
        const a = mins('09:15'), b = mins('15:30'), s = z.strip.concat([[z.at, null]]);
        let h = '';
        for (let i = 0; i < z.strip.length; i++) {
            const x = (mins(s[i][0]) - a) / (b - a) * 100, w = (mins(s[i + 1][0]) - mins(s[i][0]) + (i === z.strip.length - 1 ? 1 : 0)) / (b - a) * 100;
            h += `<div title="${s[i][0]} ${W[s[i][1]]}" style="left:${x}%;width:${w}%;background:${C[s[i][1]]}"></div>`;
        }
        el.innerHTML = `<div class="zn-now">${E[z.zone]} <b>${W[z.zone]}</b> since ${z.since} · ${z.price.toFixed(2)} at ${z.at}</div>
            <div class="zn-strip">${h}</div><div class="zn-ax"><span>09:15</span><span>12:00</span><span>15:30</span></div>`;
    }
    function list() {
        const el = document.getElementById('znList'); if (!el) return;
        const fb = (F[IX] || []).map((s, k) => `<div class="zn-fib"><span>📐 ${s.label ? `<b>${s.label}</b> · ` : ''}${s.lo} → ${s.hi}<br><span class="zn-mute">${[0.382, 0.5, 0.618].map(r => `${pct(r)} <b>${(s.lo + r * (s.hi - s.lo)).toFixed(2)}</b>`).join(' · ')}</span></span><span><button class="zn-ren" onclick="bvrZnRen('${s.id}')">✏️ Rename</button><button onclick="bvrZnDel('fib','${s.id}')">Remove</button></span></div>`);
        const ln = (LN[IX] || []).map(l => `<div class="zn-fib"><span>${l.type === 'hline' ? `━ ${l.label ? `<b>${l.label}</b> · ` : ''}${l.px.toFixed(2)} <span class="zn-mute">— alert when a minute closes across it</span>` : `⫽ ${l.label ? `<b>${l.label}</b> · ` : ''}channel ${l.p1.toFixed(1)} → ${l.p2.toFixed(1)}, width ${Math.abs(l.w).toFixed(1)} <span class="zn-mute">— alert on a close outside it</span>`}</span><span><button class="zn-ren" onclick="bvrZnRen('${l.id}')">✏️ Rename</button><button onclick="bvrZnDel('line','${l.id}')">Remove</button></span></div>`);
        setTimeout(fit, 0);
        el.innerHTML = fb.concat(ln).join('') || '<div class="zn-mute">Nothing yet — pick a tool above and draw on the chart.</div>';
    }
    window.bvrZnRen = async id => {
        const it = (F[IX] || []).concat(LN[IX] || []).find(x => x.id === id); if (!it) return;
        const nm = prompt('Name (shown on the chart and in Telegram alerts):', it.label || ''); if (nm == null) return;
        const j = await get('/fib', { method: 'POST', body: JSON.stringify({ index: IX, rename: id, label: nm.trim() }) }); if (j.success) { take(j); list(); draw(); }
    };
    window.bvrZnDel = async (k, id) => { const j = await get('/' + k, { method: 'POST', body: JSON.stringify({ index: IX, delete: id }) }); if (j.success) { take(j); list(); draw(); } };

    // ── data: Kite candles every minute, the header feed (2 s) for the forming candle ──
    let loadT = null, liveT = null;
    async function load() {
        clearTimeout(loadT); const ix = IX, tf = TFI;
        try {
            const iv = tf >= 5 ? 'day' : TF[tf][0], j = await get(`/chart?index=${ix}&interval=${iv}&days=${[4, 10, 15, 30, 90, 1500, 1500, 1500][tf]}`);
            if (ix !== IX || tf !== TFI) return;
            if (j.success) { const same = load._k === ix + '|' + tf; load._k = ix + '|' + tf; const keep = CH.length && (same || view.end < CH.length); /* same chart reloading: keep the zoom / scroll */ CH = j.candles.map(c => ({ t: c[0], o: c[1], h: c[2], l: c[3], c: c[4] }));
                if (tf >= 6) { const A = []; CH.forEach(c => { const k = bucketOf(c.t.slice(0, 10)), L = A[A.length - 1]; if (L && L.t.slice(0, 10) === k) { L.h = Math.max(L.h, c.h); L.l = Math.min(L.l, c.l); L.c = c.c; } else A.push({ t: k + ' 00:00', o: c.o, h: c.h, l: c.l, c: c.c }); }); CH = A; } if (!keep || !view.n) view = { n: capN(MAXN[TFI]), end: CH.length }; else view.end = Math.min(view.end, CH.length); draw(); }
            else { const p = document.getElementById('znPick'); if (p) p.textContent = j.error || 'Chart not available'; }
        } catch (e) { /* */ }
        if (host() && LIVEON) loadT = setTimeout(load, 60000 - (Date.now() % 60000) + 3000);   // just after each minute closes
    }
    // live: ticks pushed from the server's Kite stream (Server-Sent Events) — every change, ~0.1 s; falls back to
    // polling the same memory every 0.5 s if the push isn't available (busy server, no feed yet)
    let ES = null, esAt = 0, LIVE = {}, pend2 = false;
    function apply(p) {
        if (!host() || !CH.length || p == null) return;
        const now = new Date(Date.now() + 5.5 * 36e5), day = now.toISOString().slice(0, 10), hm = now.toISOString().slice(11, 16);
        if (hm < '09:15' || hm > '15:30') return;
        const step = TF[TFI][2], m = mins(hm) - 555, bk = isDayUp() ? bucketOf(day) : `${day} ${String(Math.floor((555 + Math.floor(m / step) * step) / 60)).padStart(2, '0')}:${String((555 + Math.floor(m / step) * step) % 60).padStart(2, '0')}`;
        const last = CH[CH.length - 1], atEnd = view.end >= CH.length;
        if (last.t.slice(0, bk.length) === bk) { last.c = p; last.h = Math.max(last.h, p); last.l = Math.min(last.l, p); }
        else if (last.t < bk) { CH.push({ t: bk, o: p, h: p, l: p, c: p }); if (atEnd) view.end = CH.length; }
        const lv = document.getElementById('znLive'); if (lv) lv.textContent = `● live ${p.toFixed(2)}${Date.now() - esAt < 3000 ? ' ⚡' : ''}`;
        if (!pend2) { pend2 = true; requestAnimationFrame(() => { pend2 = false; draw(); }); }
    }
    function openES() {
        if (ES || !uid() || !window.EventSource) return;
        ES = new EventSource(`${API}/api/zones/stream?uid=${encodeURIComponent(uid())}`);
        ES.onmessage = e => { try { LIVE = JSON.parse(e.data); esAt = Date.now(); apply(LIVE[IX]); } catch (x) { /* */ } };
        ES.onerror = () => { if (ES && ES.readyState === 2) { ES = null; setTimeout(openES, 5000); } };   // closed for good (busy / logged out): retry later
    }
    function live() {
        clearInterval(liveT);
        liveT = setInterval(async () => {
            const on = host() && !document.hidden && LIVEON;
            if (!on) { if (ES) { ES.close(); ES = null; } return; }
            openES();
            if (Date.now() - esAt < 3000) return;                 // push is flowing
            try {                                                 // fallback: the server's memory, every 0.5 s
                const r = await fetch(`${API}/api/trading/index-ticker`, { headers: { 'X-User-ID': uid() } }), j = await r.json();
                if (j.success && j.indices[IX]) apply(+j.indices[IX].ltp);
            } catch (e) { /* */ }
        }, 500);
    }
    live();

    // ── drawing ──
    let G = null;      // geometry of the last frame
    function draw() {
        const cv = document.getElementById('znCv'); if (!cv || !CH.length) return;
        const dpr = 2, Wc = cv.clientWidth, Hc = cv.clientHeight; cv.width = Wc * dpr; cv.height = Hc * dpr;
        const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, Wc, Hc); g.font = '12px -apple-system, sans-serif';
        const n = capN(view.n), room = Math.floor(n * 0.8), end = Math.max(n, Math.min(view.end, CH.length + room)), st = end - n, vis = CH.slice(st, Math.min(end, CH.length));   // you can pull the last candle back to mid-screen
        const axisW = 70, bot = 24, pw = Wc - axisW, ph = Hc - bot;
        let hi = Math.max(...vis.map(c => c.h)), lo = Math.min(...vis.map(c => c.l)); const padv = (hi - lo) * 0.06 || 1; hi += padv; lo -= padv; const yo = view.yoff || 0; hi += yo; lo += yo;   // vertical pan
        const y = v => (hi - v) / (hi - lo) * ph, yv = py => hi - py / ph * (hi - lo), bw = pw / n, x = i => (i - st) * bw + bw / 2;
        const oi = CH.map(c => ORD(c.t)), xo = o => {            // ordinal → x, extended past the ends
            let k = oi.findIndex(v => v >= o); if (k < 0) k = oi.length - 1;
            const k0 = Math.max(0, k - 1), span = (oi[k] - oi[k0]) || TF[TFI][2];
            return x(k0) + (o - oi[k0]) / span * bw * (k === k0 ? 1 : (k - k0));
        };
        G = { st, n, bw, y, yv, x, xo, oi, pw, ph };
        // grid + axis
        const P = PC(); g.strokeStyle = P.grid; g.fillStyle = P.txt; g.textAlign = 'left';
        const stp = niceStep((hi - lo) / 8);
        for (let v = Math.ceil(lo / stp) * stp; v < hi; v += stp) { g.beginPath(); g.moveTo(0, y(v)); g.lineTo(pw, y(v)); g.stroke(); g.fillText(v.toFixed(stp < 1 ? 1 : 0), pw + 6, y(v) + 4); }
        let lastD = '', lastX = -1e9; const daily = isDayUp();
        vis.forEach((c, k) => {
            const d = c.t.slice(0, 10), xx = k * bw + (daily ? bw / 2 : 0), newDay = d !== lastD;
            if (newDay && !daily) { g.strokeStyle = P.day; g.beginPath(); g.moveTo(k * bw, 0); g.lineTo(k * bw, ph); g.stroke(); }
            lastD = d;
            if (xx - lastX < 90 && !(newDay && !daily && xx - lastX > 50)) return;
            const txt = daily ? (TF[TFI][0] === 'month' ? d.slice(5, 7) + '/' + d.slice(2, 4) : d.slice(8, 10) + '/' + d.slice(5, 7)) : newDay ? d.slice(8, 10) + '/' + d.slice(5, 7) : c.t.slice(11, 16);
            g.fillStyle = newDay && !daily ? '#334155' : '#94a3b8'; g.textAlign = daily ? 'center' : 'left'; g.fillText(txt, xx + (daily ? 0 : 3), Hc - 7); g.textAlign = 'left'; lastX = xx;
        });
        // candles
        vis.forEach((c, k) => {
            const i = st + k, up = c.c >= c.o; g.strokeStyle = g.fillStyle = up ? P.up : P.dn;
            g.beginPath(); g.moveTo(x(i), y(c.h)); g.lineTo(x(i), y(c.l)); g.stroke();
            if (SUB) { const t = Math.max(2, bw * .35); g.beginPath(); g.moveTo(x(i) - t, y(c.o)); g.lineTo(x(i), y(c.o)); g.moveTo(x(i), y(c.c)); g.lineTo(x(i) + t, y(c.c)); g.stroke(); return; }   // subtle: plain OHLC bars
            g.fillRect(x(i) - bw * .35, y(Math.max(c.o, c.c)), Math.max(1, bw * .7), Math.max(1, Math.abs(y(c.o) - y(c.c))));
        });
        // saved drawings
        (F[IX] || []).forEach((s, k) => fibDraw(g, s.lo, s.hi, col(k), s.from ? G.xo(ORD(s.from)) : 0));
        (LN[IX] || []).forEach(l => l.type === 'hline' ? hDraw(g, l.px, l.label, P.line) : chDraw(g, l, SUB ? P.line : '#0891b2'));
        // draft
        if (draft) {
            if (draft.type === 'fib' && draft.b != null) { const s = hl(draft.a, draft.b); g.fillStyle = 'rgba(59,130,246,.10)'; g.fillRect(x(Math.min(draft.a, draft.b)) - bw / 2, 0, (Math.abs(draft.b - draft.a) + 1) * bw, ph); fibDraw(g, s.lo, s.hi, '#f59e0b', x(Math.min(draft.a, draft.b)) - bw / 2); }
            if (draft.type === 'hline') hDraw(g, draft.px, 'new', '#f59e0b');
            if (draft.type === 'chan' && draft.o2 != null) chDraw(g, draft, '#f59e0b');
        }
        // last price + crosshair
        const lp = CH[CH.length - 1].c; g.fillStyle = P.last; g.fillRect(pw, y(lp) - 9, axisW, 18); g.fillStyle = '#fff'; g.fillText(lp.toFixed(2), pw + 6, y(lp) + 4);
        g.setLineDash([4, 4]); g.strokeStyle = '#ef4444'; g.beginPath(); g.moveTo(0, y(lp)); g.lineTo(pw, y(lp)); g.stroke(); g.setLineDash([]);
        if (hover && tool !== 'none') {
            g.strokeStyle = '#94a3b8'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(hover.px, 0); g.lineTo(hover.px, ph); g.moveTo(0, hover.py); g.lineTo(pw, hover.py); g.stroke(); g.setLineDash([]);
            g.fillStyle = '#334155'; g.fillRect(pw, hover.py - 9, axisW, 18); g.fillStyle = '#fff'; g.fillText(yv(hover.py).toFixed(2), pw + 6, hover.py + 4);
        }
        if (hover) {
            const c = CH[hover.i];
            if (c && TIP && hover.px <= (Math.min(end, CH.length) - st) * bw) {
                const tt = daily ? c.t.slice(8, 10) + '/' + c.t.slice(5, 7) + '/' + c.t.slice(0, 4) : c.t.slice(8, 10) + '/' + c.t.slice(5, 7) + ' ' + c.t.slice(11, 16);
                const tw = g.measureText(tt).width + 12; g.fillStyle = '#334155'; g.fillRect(Math.min(pw - tw, Math.max(0, hover.px - tw / 2)), ph, tw, 20); g.fillStyle = '#fff'; g.fillText(tt, Math.min(pw - tw, Math.max(0, hover.px - tw / 2)) + 6, ph + 14);
                const ch = c.c - c.o, lines = [tt, `O ${c.o.toFixed(2)}`, `H ${c.h.toFixed(2)}`, `L ${c.l.toFixed(2)}`, `C ${c.c.toFixed(2)}`, `${ch >= 0 ? '+' : ''}${ch.toFixed(2)} (${(ch / c.o * 100).toFixed(2)}%)`];
                const bwid = 150, bh = lines.length * 17 + 10; let bx = hover.px + 16, by = hover.py + 16; if (bx + bwid > pw) bx = hover.px - bwid - 16; if (by + bh > ph) by = hover.py - bh - 16;
                g.fillStyle = 'rgba(255,255,255,.96)'; g.strokeStyle = '#cbd5e1'; g.fillRect(bx, by, bwid, bh); g.strokeRect(bx, by, bwid, bh);
                lines.forEach((t, k) => { g.fillStyle = k === 0 ? '#0f172a' : k === 5 ? (ch >= 0 ? '#16a34a' : '#dc2626') : '#334155'; g.fillText(t, bx + 8, by + 18 + k * 17); });
            }
        }
        bind(cv);
    }
    function niceStep(r) { const p = Math.pow(10, Math.floor(Math.log10(r))); return [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= r) || p * 10; }
    function label(g, txt, yy, col) { g.fillStyle = col; g.textAlign = 'right'; g.fillText(txt, G.pw - 4, yy - 3); g.textAlign = 'left'; }
    function fibDraw(g, lo, hi, c, x0) {
        x0 = Math.max(0, Math.min(G.pw, x0 || 0));
        g.fillStyle = c; g.globalAlpha = PC().fa; g.fillRect(x0, G.y(hi), G.pw - x0, G.y(lo) - G.y(hi)); g.globalAlpha = 1;   // overlapping swings deepen
        g.strokeStyle = c; g.beginPath(); g.moveTo(x0, G.y(hi)); g.lineTo(x0, G.y(lo)); g.stroke();
        RAT.forEach(r => { const yy = G.y(lo + r * (hi - lo)); g.beginPath(); g.moveTo(x0, yy); g.lineTo(G.pw, yy); g.stroke(); g.fillStyle = c; g.textAlign = 'right'; g.fillText(pct(r), G.pw - 4, yy - 3); g.textAlign = 'left'; });
        [hi, lo].forEach(v => { g.fillStyle = '#fff'; g.beginPath(); g.arc(x0, G.y(v), 5, 0, 7); g.fill(); g.stroke(); });   // handles: drag to adjust
    }
    function hDraw(g, px, lb, col) { const yy = G.y(px); g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, yy); g.lineTo(G.pw, yy); g.stroke(); g.lineWidth = 1; label(g, `${lb ? lb + ' · ' : ''}${px.toFixed(2)}`, yy, col); }
    function chDraw(g, l, col) {
        const x1 = G.xo(l.o1), x2 = G.xo(l.o2), sl = (l.p2 - l.p1) / ((x2 - x1) || 1), at = (xx, off) => G.y(l.p1 + sl * (xx - x1) + off);
        [0, l.w || 0].forEach((off, k) => { g.strokeStyle = col; g.lineWidth = 1.5; g.setLineDash(k ? [6, 4] : []); g.beginPath(); g.moveTo(Math.min(x1, x2), at(Math.min(x1, x2), off)); g.lineTo(G.pw, at(G.pw, off)); g.stroke(); });
        g.setLineDash([]); g.lineWidth = 1; g.fillStyle = col + '14';
        g.beginPath(); g.moveTo(Math.min(x1, x2), at(Math.min(x1, x2), 0)); g.lineTo(G.pw, at(G.pw, 0)); g.lineTo(G.pw, at(G.pw, l.w || 0)); g.lineTo(Math.min(x1, x2), at(Math.min(x1, x2), l.w || 0)); g.fill();
        if (l.label) label(g, l.label, at(G.pw, Math.max(0, l.w || 0)), col);
    }
    const hl = (a, b) => { const s = CH.slice(Math.min(a, b), Math.max(a, b) + 1); return { lo: Math.min(...s.map(c => c.l)), hi: Math.max(...s.map(c => c.h)), a: CH[Math.min(a, b)].t, b: CH[Math.max(a, b)].t }; };

    // ── mouse ──
    function bind(cv) {
        if (cv._on) return; cv._on = 1; let drag = null;
        const pos = e => { const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top; return { px, py, i: Math.max(0, Math.min(CH.length - 1, G.st + Math.floor(px / G.bw))), v: G.yv(py), o: G.oi[Math.max(0, Math.min(CH.length - 1, G.st + Math.floor(px / G.bw)))] }; };
        cv.onpointerdown = e => {
            const p = pos(e); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* */ }
            if (!pend && p.py <= G.ph) {
                const hit = (F[IX] || []).map(f => { const x0 = f.from ? Math.max(0, G.xo(ORD(f.from))) : 0; if (p.px < x0 - 8) return null;
                    const dh = Math.abs(G.y(f.hi) - p.py), dl = Math.abs(G.y(f.lo) - p.py); return dh < 7 ? { f, k: 'hi' } : dl < 7 ? { f, k: 'lo' } : null; }).find(Boolean);
                if (hit) { drag = { adj: hit }; return; }
            }
            if (tool === 'none' || p.py > G.ph || pend) { drag = { x: p.px, y: p.py, end: view.end, yoff: view.yoff || 0, rng: G.yv(0) - G.yv(G.ph), pan: 1, vert: tool === 'none' && p.py <= G.ph }; return; }
            if (false) drag = 1;
            else if (tool === 'fib') { draft = { type: 'fib', a: p.i, b: p.i }; drag = 1; }
            else if (tool === 'hline') { draft = { type: 'hline', px: +p.v.toFixed(2) }; confirmBox(); }
            else if (tool === 'chan') {
                if (draft && draft.stage === 2) { confirmBox(); return; }
                draft = { type: 'chan', o1: p.o, p1: p.v, o2: null, p2: null, w: 0, stage: 1 }; drag = 1;
            }
            draw();
        };
        cv.onpointermove = e => {
            const p = pos(e); hover = p;
            if (drag && drag.adj) { drag.adj.f[drag.adj.k] = +p.v.toFixed(2); cv.style.cursor = 'ns-resize'; draw(); return; }
            cv.style.cursor = (F[IX] || []).some(f => Math.abs(G.y(f.hi) - p.py) < 7 || Math.abs(G.y(f.lo) - p.py) < 7) ? 'ns-resize' : tool === 'none' ? (drag ? 'grabbing' : 'default') : 'crosshair';
            if (drag && drag.pan && drag.vert) view.yoff = drag.yoff + (p.py - drag.y) / G.ph * drag.rng;   // drag up/down moves the price range too
            if (drag && drag.pan) { const sh = Math.round((drag.x - p.px) / G.bw); view.end = Math.max(Math.min(CH.length + Math.floor(capN(view.n) * 0.8), drag.end + sh), Math.min(view.n, CH.length)); }
            else if (drag && tool === 'fib' && draft) draft.b = p.i;
            else if (drag && tool === 'chan' && draft && draft.stage === 1) { draft.o2 = p.o; draft.p2 = p.v; }
            else if (tool === 'chan' && draft && draft.stage === 2) { const x1 = G.xo(draft.o1), x2 = G.xo(draft.o2), base = draft.p1 + (draft.p2 - draft.p1) * (p.px - x1) / ((x2 - x1) || 1); draft.w = +(p.v - base).toFixed(2); }
            draw();
        };
        cv.onpointerleave = () => { hover = null; draw(); };
        const up = () => {
            if (!drag) return; const wasPan = drag.pan, adj = drag.adj; drag = null; if (wasPan) return;
            if (adj) { const f = adj.f; get('/fib', { method: 'POST', body: JSON.stringify({ index: IX, hi: f.hi, lo: f.lo, label: f.label, from: f.from, replace: f.id }) }).then(j => { if (j.success) { take(j); list(); draw(); } }); return; }
            if (tool === 'fib' && draft && draft.b != null) confirmBox();
            if (tool === 'chan' && draft && draft.stage === 1) { if (draft.o2 == null || draft.o2 === draft.o1) draft = null; else draft.stage = 2; }
            draw();
        };
        cv.onpointerup = up; cv.onpointercancel = up;
        cv.ondblclick = () => { if (view.yoff) { view.yoff = 0; draw(); } };   // double-click: back to auto price range
        cv.onwheel = e => { e.preventDefault(); if (Math.abs(e.deltaY) < 2) return; view.n = capN(view.n * (e.deltaY > 0 ? SENS : 1 / SENS)); view.end = Math.max(view.end, view.n); draw(); };
    }

    // ── confirm: add as a new watch, or replace one of the same kind ──
    function confirmBox() {
        const p = document.getElementById('znPick'); if (!p || !draft) return; pend = draft;
        let body = '', same = [];
        if (draft.type === 'fib') { const s = hl(draft.a, draft.b); Object.assign(draft, s);
            const lb = s.a.slice(0, 10) === s.b.slice(0, 10) ? `${s.a.slice(8, 10)}/${s.a.slice(5, 7)} swing` : `${s.a.slice(8, 10)}/${s.a.slice(5, 7)}–${s.b.slice(8, 10)}/${s.b.slice(5, 7)} swing`;
            body = `📐 High <input id="znHi" value="${s.hi}"> Low <input id="znLo" value="${s.lo}"> Name <input id="znLb" value="${lb}">`; same = (F[IX] || []).map(f => [f.id, f.label || `${f.lo}→${f.hi}`]); }
        if (draft.type === 'hline') { body = `━ Price <input id="znPx" value="${draft.px}"> Name <input id="znLb" value="">`; same = (LN[IX] || []).filter(l => l.type === 'hline').map(l => [l.id, l.label || l.px.toFixed(2)]); }
        if (draft.type === 'chan') { body = `⫽ Channel, width ${Math.abs(draft.w).toFixed(1)} · Name <input id="znLb" value="">`; same = (LN[IX] || []).filter(l => l.type === 'chan').map(l => [l.id, l.label || 'channel']); }
        p.innerHTML = `<div class="zn-conf">${body}
            <button class="zn-go" onclick="bvrZnSave()">${same.length ? '➕ Add as another watch' : '➕ Watch this'}</button>
            ${same.length ? `<select id="znRep">${same.map(s => `<option value="${s[0]}">${s[1]}</option>`).join('')}</select><button class="zn-rep" onclick="bvrZnSave(document.getElementById('znRep').value)">♻️ Replace</button>` : ''}
            <button class="zn-cx" onclick="bvrZnCancel()">Cancel</button></div>`;
    }
    window.bvrZnCancel = () => { draft = null; pend = null; const p = document.getElementById('znPick'); if (p) p.innerHTML = ''; draw(); };
    window.bvrZnSave = async rep => {
        const d = pend; if (!d) return; const lb = (document.getElementById('znLb') || {}).value || '';
        let j;
        if (d.type === 'fib') j = await get('/fib', { method: 'POST', body: JSON.stringify({ index: IX, hi: +document.getElementById('znHi').value, lo: +document.getElementById('znLo').value, label: lb, replace: rep, from: d.a }) });
        else if (d.type === 'hline') j = await get('/line', { method: 'POST', body: JSON.stringify({ index: IX, replace: rep, item: { type: 'hline', px: +document.getElementById('znPx').value, label: lb } }) });
        else j = await get('/line', { method: 'POST', body: JSON.stringify({ index: IX, replace: rep, item: { type: 'chan', o1: d.o1, p1: d.p1, o2: d.o2, p2: d.p2, w: d.w, label: lb } }) });
        if (j && j.success) { take(j); bvrZnCancel(); list(); }
    };
})();
