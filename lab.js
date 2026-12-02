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
            <label>Minute view</label><select id="lbDays"><option>2</option><option>3</option><option selected>5</option><option>7</option></select>
            <label>Recency</label><select id="lbRec"><option value="5">1 week</option><option value="10" selected>2 weeks</option><option value="15">3 weeks</option><option value="22">1 month</option></select>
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
        recent();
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
            <div class="sc-card"><div class="lb-k">Overnight decay (avg)</div><div class="lb-v">${d.overnight.length ? sg(d.overnight.reduce((a, o) => a + o.total, 0) / d.overnight.length) : '—'}</div>
                <div class="lb-s">${d.overnight.length ? `time ${f1(d.overnight.reduce((a, o) => a + o.time, 0) / d.overnight.length)} · IV ${f1(d.overnight.reduce((a, o) => a + o.iv, 0) / d.overnight.length)} pts over ${d.overnight.length} night(s)` : 'needs 2+ days'}</div></div>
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

    async function recent() {
        let el = $('lbRecOut');
        if (!el) { el = document.createElement('div'); el.id = 'lbRecOut'; $('lbOut').parentNode.insertBefore(el, $('lbOut')); }
        el.innerHTML = '<div class="sc-card sc-mt text-xs text-gray-400">Loading recency…</div>';
        try {
            const d = await call('lab/recency', { index: S.index, expiry: $('lbExp').value, days: +$('lbRec').value });
            if (!d.success) throw new Error(d.error);
            const c = (k, l) => { const x = d.chg[k]; return `<div class="sc-card"><div class="lb-k">${l}</div><div class="lb-v">${x ? sg(x.pts) : '—'}</div>
                <div class="lb-s">${x ? `${x.pct > 0 ? '+' : ''}${x.pct}% · since ${x.from} · ${rs(x.pts * d.lot)}/lot` : 'not enough history for this expiry'}</div></div>`; };
            const pts = d.rows.map(r => r.day + 'T15:30');
            el.innerHTML = `<div class="lb-rec sc-mt">${c('1d', 'Straddle change · 1 day')}${c('1w', 'Straddle change · 1 week')}${c('2w', 'Straddle change · 2 weeks')}</div>
            <div class="sc-card sc-mt"><div class="sc-title">Recency — ATM straddle each day (${d.expiry})</div>
                ${dayChart(d.rows)}
                <table class="lb-t mt-2"><tr><th>Day</th><th>${S.index} open → close</th><th>Straddle open</th><th>Straddle close</th><th>Day change</th><th>Overnight (prev close → open)</th><th>IV %</th><th>Days left</th></tr>${
                d.rows.map((r, i) => { const p = d.rows[i - 1]; return `<tr><td>${r.day.slice(5)}</td><td>${f1(r.spot_open)} → ${f1(r.spot_close)}</td><td>${f1(r.open)}</td><td>${f1(r.close)}</td>
                    <td>${r.open != null ? sg(r.close - r.open) : '—'}</td><td>${p && r.open != null ? sg(r.open - p.close) : '—'}</td><td>${f2(r.iv)}</td><td>${f1(r.days_left)}</td></tr>`; }).join('')}</table>
                <div class="lb-s mt-1">Open / close use the ATM strike at that moment (rolling ATM). Days before this expiry was listed are missing.</div></div>`;
        } catch (e) { el.innerHTML = `<div class="sc-card sc-mt text-xs text-red-400">Recency: ${e.message}</div>`; }
    }
    function dayChart(rows) {
        if (!rows.length) return '';
        const W = 1000, H = 200, pad = 40, vals = rows.flatMap(r => [r.open, r.close]).filter(v => v != null);
        let lo = Math.min(...vals), hi = Math.max(...vals); const m = (hi - lo || 1) * 0.1; lo -= m; hi += m;
        const x = i => pad + (W - pad - 20) * (rows.length === 1 ? 0.5 : i / (rows.length - 1));
        const y = v => 10 + (H - 40) * (1 - (v - lo) / (hi - lo));
        const bars = rows.map((r, i) => r.open == null ? '' : `<line x1="${x(i)}" x2="${x(i)}" y1="${y(r.open)}" y2="${y(r.close)}" stroke="${r.close < r.open ? '#f87171' : '#4ade80'}" stroke-width="10" opacity=".55"/>`).join('');
        const line = rows.map((r, i) => `${i ? 'L' : 'M'}${x(i)},${y(r.close)}`).join('');
        const dots = rows.map((r, i) => `<circle cx="${x(i)}" cy="${y(r.close)}" r="3.5" fill="#14b8a6"/>`).join('');
        const labels = rows.map((r, i) => `<text x="${x(i)}" y="${H - 8}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${r.day.slice(8)}/${r.day.slice(5, 7)}</text>`).join('');
        const grid = [0, .5, 1].map(f => { const v = lo + (hi - lo) * f; return `<text x="2" y="${y(v) + 4}" font-size="11" fill="currentColor" opacity=".55">${v.toFixed(0)}</text><line x1="${pad}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".08"/>`; }).join('');
        return `<div class="lb-legend"><span><i style="background:#14b8a6"></i>close</span><span><i style="background:#4ade80"></i>open→close (green up / red down)</span></div>
            <svg viewBox="0 0 ${W} ${H}" class="lb-svg">${grid}${bars}<path d="${line}" fill="none" stroke="#14b8a6" stroke-width="2"/>${dots}${labels}</svg>`;
    }

    window.initLab = shell;
})();
