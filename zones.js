// Zone badges in the top bar + panel: today's zone strip, Fibonacci levels, and a 2-week chart to set a swing.
// Read-only: no orders. Backend: /api/zones (zone_watch.py).
(function () {
    const API = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const E = { bull: '🟢', bear: '🔴', chop: '⚪' }, W = { bull: 'Bullish', bear: 'Bearish', chop: 'Chop' };
    const C = { bull: '#16a34a', bear: '#dc2626', chop: '#cbd5e1' };
    let Z = {}, F = {};
    const uid = () => sessionStorage.getItem('user_id');
    const get = (p, o) => fetch(API + '/api/zones' + p, Object.assign({ headers: { 'X-User-ID': uid(), 'Content-Type': 'application/json' } }, o || {})).then(r => r.json());
    const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    window.bvrZoneBadge = ix => {
        const z = Z[ix]; if (!z) return '';
        const held = Math.max(0, mins(z.at) - mins(z.since) + 1);
        return ` <span class="zn-badge zn-${z.zone}" onclick="event.stopPropagation();bvrZones('${ix}')" title="Zone watch — click for details">${E[z.zone]} ${W[z.zone]} · ${held}m</span>`;
    };
    async function poll() {
        if (!uid() || document.hidden) return;
        try { const j = await get(''); if (j.success) { Z = j.zones; F = j.fibs; window.paintIndexTicker && paintIndexTicker(); if (host()) paint(); } } catch (e) { /* keep last */ }
    }
    setInterval(poll, 20000); document.addEventListener('DOMContentLoaded', () => setTimeout(poll, 1200));

    let IX = 'NIFTY', CH = null, sel = null, HOST = null;
    const host = () => document.getElementById('znBox') || (HOST && document.body.contains(HOST) ? HOST : null);
    window.initZones = el => { HOST = el; IX = IX || 'NIFTY'; CH = null; sel = null; paint(); loadChart(); };
    window.bvrZones = ix => {
        IX = ix; CH = null; sel = null;
        if (HOST && document.body.contains(HOST) && HOST.offsetParent) { paint(); loadChart(); return; }
        let m = document.getElementById('znBox');
        if (!m) { m = document.createElement('div'); m.id = 'znBox'; m.className = 'zn-modal'; m.onclick = e => { if (e.target === m) m.remove(); }; document.body.appendChild(m); }
        paint(); loadChart();
    };
    function strip(z) {
        if (!z || !z.strip.length) return '<div class="zn-mute">No candles yet today.</div>';
        const a = mins('09:15'), b = mins('15:30'), s = z.strip.concat([[z.at, null]]);
        let h = '';
        for (let i = 0; i < z.strip.length; i++) {
            const x = (mins(s[i][0]) - a) / (b - a) * 100, w = (mins(s[i + 1][0]) - mins(s[i][0]) + (i === z.strip.length - 1 ? 1 : 0)) / (b - a) * 100;
            h += `<div title="${s[i][0]} ${W[s[i][1]]}" style="left:${x}%;width:${w}%;background:${C[s[i][1]]}"></div>`;
        }
        return `<div class="zn-strip">${h}</div><div class="zn-ax"><span>09:15</span><span>12:00</span><span>15:30</span></div>
            <div class="zn-mute">${z.strip.map(x => `${x[0]} ${E[x[1]]}`).join(' · ')}</div>`;
    }
    function paint() {
        const m = host(); if (!m) return; const modal = m.id === 'znBox';
        const z = Z[IX], fibs = F[IX] || [];
        m.innerHTML = `<div class="zn-card${modal ? '' : ' zn-inline'}">
            <div class="zn-hd"><b>Zone watch</b>${['NIFTY', 'BANKNIFTY', 'SENSEX'].map(k => `<button class="zn-tab${k === IX ? ' on' : ''}" onclick="bvrZones('${k}')">${k}</button>`).join('')}
              ${modal ? `<button class="zn-x" onclick="document.getElementById('znBox').remove()">✕</button>` : ''}</div>
            ${z ? `<div class="zn-now">${E[z.zone]} <b>${W[z.zone]}</b> since ${z.since} · ${z.price.toFixed(2)} at ${z.at}</div>` : ''}
            ${strip(z)}
            <div class="zn-sec">📐 Fibonacci swings <span class="zn-mute">— alerts on Telegram when a 38.2 / 50 / 61.8% level is respected or broken (once a level a day)</span></div>
            ${fibs.length ? fibs.map(s => {
                const lv = [0.382, 0.5, 0.618].map(r => `${(r * 100).toFixed(1).replace('.0', '')}% <b>${(s.lo + r * (s.hi - s.lo)).toFixed(2)}</b>`).join(' · ');
                return `<div class="zn-fib"><span>${s.label ? `<b>${s.label}</b> ` : ''}${s.lo} → ${s.hi}<br><span class="zn-mute">${lv}</span></span><button onclick="bvrZnDel('${s.id}')">Remove</button></div>`;
            }).join('') : '<div class="zn-mute">None yet — drag across the chart below to pick a swing.</div>'}
            <div class="zn-sec">Last 2 weeks · 15 min <span class="zn-mute">— drag across the candles; the swing is their highest high and lowest low</span></div>
            <canvas id="znCv" height="260"></canvas>
            <div class="zn-pick" id="znPick"></div>
        </div>`;
        draw();
    }
    async function loadChart() {
        try { const j = await get('/chart?index=' + IX + '&days=16'); if (j.success) { CH = j.candles; draw(); } else { const p = document.getElementById('znPick'); if (p) p.textContent = j.error || 'Chart not available'; } } catch (e) { /* */ }
    }
    function draw() {
        const cv = document.getElementById('znCv'); if (!cv || !CH || !CH.length) return;
        cv.width = cv.clientWidth * 2; cv.height = 520; const g = cv.getContext('2d'), Wd = cv.width, H = cv.height, pad = 20;
        const hi = Math.max(...CH.map(c => c[2])), lo = Math.min(...CH.map(c => c[3])), y = v => pad + (hi - v) / (hi - lo) * (H - 2 * pad), bw = Wd / CH.length;
        g.clearRect(0, 0, Wd, H);
        if (sel) { const [a, b] = [Math.min(sel[0], sel[1]), Math.max(sel[0], sel[1])]; g.fillStyle = 'rgba(59,130,246,.12)'; g.fillRect(a * bw, 0, (b - a + 1) * bw, H); }
        let day = '';
        CH.forEach((c, i) => {
            const d = c[0].slice(5, 10); if (d !== day) { day = d; g.strokeStyle = '#e5e7eb'; g.beginPath(); g.moveTo(i * bw, 0); g.lineTo(i * bw, H); g.stroke(); g.fillStyle = '#94a3b8'; g.font = '18px sans-serif'; g.fillText(d.split('-').reverse().join('/'), i * bw + 3, H - 4); }
            const up = c[4] >= c[1]; g.strokeStyle = g.fillStyle = up ? '#16a34a' : '#dc2626';
            const x = i * bw + bw / 2; g.beginPath(); g.moveTo(x, y(c[2])); g.lineTo(x, y(c[3])); g.stroke();
            g.fillRect(i * bw + bw * .15, y(Math.max(c[1], c[4])), bw * .7, Math.max(1, Math.abs(y(c[1]) - y(c[4]))));
        });
        if (sel) {
            const s = pickHL(); [0, 0.382, 0.5, 0.618, 1].forEach(r => { const v = s.lo + r * (s.hi - s.lo); g.strokeStyle = r % 1 ? '#2563eb' : '#0f172a'; g.setLineDash(r % 1 ? [8, 6] : []); g.beginPath(); g.moveTo(0, y(v)); g.lineTo(Wd, y(v)); g.stroke(); g.fillStyle = '#1e3a8a'; g.fillText(`${(r * 100).toFixed(1).replace('.0', '')}% ${v.toFixed(1)}`, Wd - 190, y(v) - 4); });
            g.setLineDash([]);
        }
        if (!cv._on) {
            cv._on = 1; let down = null;
            const idx = e => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(CH.length - 1, Math.floor((e.clientX - r.left) / r.width * CH.length))); };
            cv.onmousedown = e => { down = idx(e); sel = [down, down]; draw(); };
            cv.onmousemove = e => { if (down != null) { sel = [down, idx(e)]; draw(); } };
            window.addEventListener('mouseup', () => { if (down != null) { down = null; showPick(); } });
        }
    }
    function pickHL() { const [a, b] = [Math.min(sel[0], sel[1]), Math.max(sel[0], sel[1])], s = CH.slice(a, b + 1); return { hi: Math.max(...s.map(c => c[2])), lo: Math.min(...s.map(c => c[3])), a: CH[a][0], b: CH[b][0] }; }
    function showPick() {
        const p = document.getElementById('znPick'); if (!p || !sel) return; const s = pickHL();
        const lbl = s.a.slice(0, 10) === s.b.slice(0, 10) ? `${s.a.slice(8, 10)}/${s.a.slice(5, 7)} swing` : `${s.a.slice(8, 10)}/${s.a.slice(5, 7)}–${s.b.slice(8, 10)}/${s.b.slice(5, 7)} swing`;
        p.innerHTML = `High <input id="znHi" value="${s.hi}"> Low <input id="znLo" value="${s.lo}"> Name <input id="znLb" value="${lbl}"> <button class="zn-go" onclick="bvrZnAdd()">📐 Watch this swing</button>`;
    }
    window.bvrZnAdd = async () => {
        const j = await get('/fib', { method: 'POST', body: JSON.stringify({ index: IX, hi: +document.getElementById('znHi').value, lo: +document.getElementById('znLo').value, label: document.getElementById('znLb').value }) });
        if (j.success) { F = j.fibs; sel = null; paint(); }
    };
    window.bvrZnDel = async id => { const j = await get('/fib', { method: 'POST', body: JSON.stringify({ index: IX, delete: id }) }); if (j.success) { F = j.fibs; paint(); } };
})();
