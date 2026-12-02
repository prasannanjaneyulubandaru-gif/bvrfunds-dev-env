// Straddle Lab — how the ATM straddle decays and when it's cheapest to buy. Read-only.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : 'https://bvrfunds.top';
    const $ = id => document.getElementById(id);
    const call = (path, body) => fetch(`${API}/api/${path}`, { method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') }, body: body ? JSON.stringify(body) : undefined }).then(r => r.json());
    const S = { index: 'NIFTY', data: null };
    const f1 = v => v == null ? '—' : (+v).toFixed(1);
    const f2 = v => v == null ? '—' : (+v).toFixed(2);
    const rs = v => v == null ? '—' : '₹' + Math.round(v).toLocaleString('en-IN');
    const sg = v => v == null ? '—' : `<span class="${v < 0 ? 'text-red-400' : 'text-green-400'}">${v > 0 ? '+' : ''}${(+v).toFixed(1)}</span>`;

    function shell() {
        const box = $('labPage');
        if (!box || box.dataset.built) return;
        box.dataset.built = '1';
        box.innerHTML = `
        <div class="sc-head"><h2 class="text-lg font-bold">Straddle Lab</h2>
            <div class="text-xs text-gray-400">How the ATM straddle (CE + PE) decays minute by minute, overnight, and by time of day — and whether NIFTY is moving enough to pay for it. Rolling ATM, Black-Scholes IV.</div></div>
        <div class="sc-card sc-mt"><div class="sc-row">
            <div class="sc-seg" id="lbIdx"><button class="on" data-v="NIFTY">NIFTY</button><button data-v="BANKNIFTY">BANKNIFTY</button></div>
            <label>Expiry</label><select id="lbExp"></select>
            <label>Days</label><select id="lbDays"><option>2</option><option>3</option><option selected>5</option><option>7</option></select>
            <button id="lbGo" class="sc-sim">Analyse</button><span id="lbMsg" class="text-xs text-gray-400"></span></div></div>
        <div id="lbOut"></div>`;
        $('lbIdx').onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$('lbIdx').children].forEach(x => x.classList.toggle('on', x === b)); S.index = b.dataset.v; expiries(); };
        $('lbGo').onclick = run;
        expiries();
    }

    async function expiries() {
        const d = await call('simulate/strikes', { instrument: S.index });
        if (d.success) $('lbExp').innerHTML = d.expiries.slice(0, 6).map(e => `<option>${e}</option>`).join('');
    }

    async function run() {
        $('lbMsg').textContent = 'Fetching minute candles… (a few seconds)';
        $('lbOut').innerHTML = '';
        try {
            const d = await call('lab/straddle', { index: S.index, expiry: $('lbExp').value, days: +$('lbDays').value });
            if (!d.success) throw new Error(d.error);
            S.data = d; $('lbMsg').textContent = `${d.series.length} minutes over ${d.days.length} day(s)`;
            draw(d);
        } catch (e) { $('lbMsg').innerHTML = `<span class="text-red-400">${e.message}</span>`; }
    }

    // simple SVG line chart: series = [{vals, color, label}], x labels per point, day breaks
    function chart(points, series, h, fmt) {
        const W = 1000, H = h, pad = 34;
        const all = series.flatMap(s => s.vals).filter(v => v != null);
        if (!all.length) return '<div class="text-xs text-gray-500">no data</div>';
        let lo = Math.min(...all), hi = Math.max(...all); if (hi === lo) hi = lo + 1;
        const m = (hi - lo) * 0.08; lo -= m; hi += m;
        const x = i => pad + (W - pad - 8) * i / Math.max(1, points.length - 1);
        const y = v => 8 + (H - 30) * (1 - (v - lo) / (hi - lo));
        const lines = series.map(s => { let d = '', pen = false;
            s.vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
            return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="1.6"/>`; }).join('');
        const breaks = points.map((p, i) => i && p.slice(0, 10) !== points[i - 1].slice(0, 10) ? i : null).filter(i => i != null);
        const grid = [0, 0.25, 0.5, 0.75, 1].map(f => { const v = lo + (hi - lo) * f;
            return `<line x1="${pad}" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".08"/><text x="2" y="${y(v) + 4}" font-size="11" fill="currentColor" opacity=".55">${fmt(v)}</text>`; }).join('');
        const days = [0, ...breaks].map((i, k, a) => { const j = a[k + 1] ?? points.length;
            return `<text x="${(x(i) + x(j - 1)) / 2}" y="${H - 6}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${new Date(points[i].slice(0, 10)).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}</text>`; }).join('');
        const brk = breaks.map(i => `<line x1="${x(i) - 1}" x2="${x(i) - 1}" y1="4" y2="${H - 20}" stroke="#f59e0b" stroke-dasharray="3 3" opacity=".7"/>`).join('');
        const legend = series.map(s => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('');
        return `<div class="lb-legend">${legend}</div><svg viewBox="0 0 ${W} ${H}" class="lb-svg" preserveAspectRatio="none">${grid}${brk}${lines}${days}</svg>`;
    }

    function draw(d) {
        const n = d.now, lot = d.lot, pts = d.series.map(r => r.t);
        const winner = d.best[0];
        const lastR = d.realised[d.realised.length - 1] || {};
        $('lbOut').innerHTML = `
        <div class="lb-cards sc-mt">
            <div class="sc-card"><div class="lb-k">ATM straddle (${n.atm})</div><div class="lb-v">${f2(n.straddle)}</div><div class="lb-s">${rs(n.straddle * lot)} / lot · CE ${f2(n.ce)} + PE ${f2(n.pe)}</div></div>
            <div class="sc-card"><div class="lb-k">Implied vol</div><div class="lb-v">${f2(n.iv)}%</div><div class="lb-s">realised today ${f2(lastR.rv)}%</div></div>
            <div class="sc-card"><div class="lb-k">Theta / day</div><div class="lb-v text-red-400">${f1(n.theta)} pts</div><div class="lb-s">${rs(n.theta * lot)} / lot</div></div>
            <div class="sc-card"><div class="lb-k">Breakeven move / day</div><div class="lb-v">${f1(n.be_move)} pts</div><div class="lb-s">NIFTY must move this much a day to cover theta</div></div>
            <div class="sc-card"><div class="lb-k">Implied vs actual</div><div class="lb-v">±${f1(n.imp_move)}</div><div class="lb-s">implied move/day · today's range ${f1(lastR.range)}</div></div>
            <div class="sc-card"><div class="lb-k">Cheapest window</div><div class="lb-v">${winner ? winner.window : '—'}</div><div class="lb-s">${winner ? `lowest avg IV ${f2(winner.avg_iv)}% over ${winner.days} day(s)` : ''}</div></div>
        </div>
        <div class="sc-card sc-mt"><div class="sc-title">Straddle premium (rolling ATM) and NIFTY</div>
            ${chart(pts, [{ vals: d.series.map(r => r.straddle), color: '#14b8a6', label: 'Straddle (pts)' }], 220, v => v.toFixed(0))}
            ${chart(pts, [{ vals: d.series.map(r => r.spot), color: '#64748b', label: d.index }], 110, v => v.toFixed(0))}</div>
        <div class="lb-two">
            <div class="sc-card"><div class="sc-title">Implied volatility through the day</div>
                ${chart(pts, [{ vals: d.series.map(r => r.iv), color: '#a855f7', label: 'IV %' }], 170, v => v.toFixed(1))}</div>
            <div class="sc-card"><div class="sc-title">Move needed vs implied move (per day)</div>
                ${chart(pts, [{ vals: d.series.map(r => r.be_move), color: '#f87171', label: 'Breakeven move/day' }, { vals: d.series.map(r => r.imp_move), color: '#60a5fa', label: 'Implied move/day' }], 170, v => v.toFixed(0))}</div>
        </div>
        <div class="lb-two">
            <div class="sc-card"><div class="sc-title">Overnight decay</div>${d.overnight.length ? `<table class="lb-t"><tr><th>From → to</th><th>Straddle</th><th>Change</th><th>Time</th><th>IV</th><th>Move</th><th>IV %</th></tr>${
                d.overnight.map(o => `<tr><td>${o.frm.slice(5, 10)} close → ${o.to.slice(5, 10)} open</td><td>${f1(o.s1)} → ${f1(o.s2)}</td><td>${sg(o.total)}</td><td>${sg(o.time)}</td><td>${sg(o.iv)}</td><td>${sg(o.move)}</td><td>${f1(o.iv1)} → ${f1(o.iv2)}</td></tr>`).join('')}</table>
                <div class="lb-s mt-1">Points per unit. Time = pure theta; IV = vol change; Move = NIFTY gap + strike re-centring.</div>` : '<div class="text-xs text-gray-500">Needs at least two days.</div>'}</div>
            <div class="sc-card"><div class="sc-title">Best entry window (lowest average IV)</div><table class="lb-t"><tr><th>Window</th><th>Avg IV %</th><th>Days</th></tr>${
                d.best.map((b, i) => `<tr class="${i === 0 ? 'lb-win' : ''}"><td>${b.window}</td><td>${f2(b.avg_iv)}</td><td>${b.days}</td></tr>`).join('')}</table>
                <div class="sc-title mt-3">Days</div><table class="lb-t"><tr><th>Day</th><th>Range</th><th>Net move</th><th>Realised vol</th><th>Avg IV</th></tr>${
                d.realised.map(r => `<tr><td>${r.day}</td><td>${f1(r.range)}</td><td>${sg(r.move)}</td><td>${f2(r.rv)}%</td><td>${f2(r.avg_iv)}%</td></tr>`).join('')}</table>
                <div class="lb-s mt-1">A long straddle wins when realised vol beats IV.</div></div>
        </div>
        <div class="sc-card sc-mt"><div class="sc-title">Decay by time of day</div><table class="lb-t"><tr><th>Day</th><th>Window</th><th>Straddle</th><th>Change</th><th>Time</th><th>IV</th><th>Move</th><th>Time / hr</th><th>Avg IV %</th><th>NIFTY range</th></tr>${
            d.windows.map(w => `<tr><td>${w.day.slice(5)}</td><td>${w.window}</td><td>${f1(w.s1)} → ${f1(w.s2)}</td><td>${sg(w.total)}</td><td>${sg(w.time)}</td><td>${sg(w.iv)}</td><td>${sg(w.move)}</td><td>${sg(w.time_per_hr)}</td><td>${f2(w.avg_iv)}</td><td>${f1(w.spot_range)}</td></tr>`).join('')}</table></div>
        <div class="sc-card sc-mt"><div class="sc-title">Projected decay to ${d.expiry} (NIFTY and IV unchanged)</div>
            <div class="lb-proj">${d.projection.map(p => `<div><b>${f1(p.value)}</b><span>${new Date(p.day).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit' })}</span><span>${rs(p.value * lot)}</span></div>`).join('') || '<span class="text-xs text-gray-500">expires today</span>'}</div></div>`;
    }

    window.initLab = shell;
})();
