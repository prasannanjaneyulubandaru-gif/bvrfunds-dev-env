// Straddle Lab — how the ATM straddle decays and when it's cheapest to buy. Read-only.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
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
        <div class="sc-head ol-head"><h2 class="text-lg font-bold">Option Lab</h2>
            <div class="sc-seg" id="olTabs"><button class="on" data-t="str">Straddle Lab</button><button data-t="pl">📡 Pulse</button><button data-t="bt">Backtest</button><button data-t="zn">📐 Zones</button></div></div>
        <div id="olPl" class="hidden"></div><div id="olBt" class="hidden"></div><div id="olZn" class="hidden"></div>
        <div id="olStr">
        <div class="sc-card sc-mt"><div class="sc-row">
            <div class="sc-seg" id="lbIdx"><button class="on" data-v="NIFTY">NIFTY</button><button data-v="BANKNIFTY">BANKNIFTY</button><button data-v="SENSEX">SENSEX</button></div>
            <label>Expiry</label><select id="lbExp"></select>
            <label>Period</label><select id="lbRec"><option value="5">1 week</option><option value="10" selected>2 weeks</option><option value="15">3 weeks</option><option value="22">1 month</option></select>
            <button id="lbGo" class="sc-sim">Analyse</button><span id="lbMsg" class="text-xs text-gray-400"></span></div></div>
        <div id="lbOut"></div></div>`;
        $('olTabs').onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$('olTabs').children].forEach(x => x.classList.toggle('on', x === b));
            $('olStr').classList.toggle('hidden', b.dataset.t !== 'str'); $('olBt').classList.toggle('hidden', b.dataset.t !== 'bt'); $('olPl').classList.toggle('hidden', b.dataset.t !== 'pl'); $('olZn').classList.toggle('hidden', b.dataset.t !== 'zn');
            if (b.dataset.t === 'zn' && window.initZones) window.initZones($('olZn'));
            if (b.dataset.t === 'pl' && window.initPulse) window.initPulse($('olPl'));
            if (b.dataset.t === 'bt' && window.initBacktest) window.initBacktest($('olBt')); };
        $('lbIdx').onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$('lbIdx').children].forEach(x => x.classList.toggle('on', x === b)); S.index = b.dataset.v; expiries(); };
        window.bvrStockSel && window.bvrStockSel('lbIdx', v => { S.index = v; expiries(); });
        $('lbGo').onclick = run;
        expiries();
    }

    async function expiries() {
        const d = await call('simulate/strikes', { instrument: S.index });
        if (d.success) $('lbExp').innerHTML = d.expiries.slice(0, 6).map(e => `<option>${e}</option>`).join('');
    }

    async function run() {
        $('lbMsg').textContent = 'Fetching candles… first load of a long period can take ~20 s, then it is saved';
        $('lbOut').innerHTML = '';
        S.an = null;     // a new underlying / expiry: the tiles show their own numbers until this analysis lands
        recent();
        try {
            const d = await call('lab/straddle', { index: S.index, expiry: $('lbExp').value, days: +$('lbRec').value });
            if (!d.success) throw new Error(d.error);
            S.data = d; $('lbMsg').textContent = `${d.series.length} minutes over ${d.days.length} day(s)`;
            draw(d);
            hoverAll();
        } catch (e) { $('lbMsg').innerHTML = `<span class="text-red-400">${e.message}</span>`; }
    }

    // ── hover: a vertical guide + tooltip; each chart registers (x positions, text per index) ──
    const HOV = {};
    let hovN = 0;
    function hover(id) {
        const wrap = document.getElementById(id), h = HOV[id];
        if (!wrap || !h) return;
        const svg = wrap.querySelector('svg'), tip = wrap.querySelector('.lb-tip'), guide = svg.querySelector('.lb-guide');
        const move = e => {
            const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * h.W;
            let best = 0, bd = 1e9;
            h.xs.forEach((x, i) => { const d = Math.abs(x - vx); if (d < bd) { bd = d; best = i; } });
            guide.setAttribute('x1', h.xs[best]); guide.setAttribute('x2', h.xs[best]); guide.style.display = '';
            tip.innerHTML = h.text(best); tip.style.display = 'block';
            const px = h.xs[best] / h.W * r.width;
            tip.style.left = Math.min(Math.max(px + 12, 0), r.width - tip.offsetWidth) + 'px';
            tip.style.top = '24px';
        };
        svg.addEventListener('mousemove', move);
        svg.addEventListener('mouseleave', () => { tip.style.display = 'none'; guide.style.display = 'none'; });
    }
    const hoverAll = () => Object.keys(HOV).forEach(hover);

    // simple SVG line chart: series = [{vals, color, label}], x labels per point, day breaks
    function chart(points, series, h, fmt) {
        const id = 'lbc' + (++hovN);
        const W = 1000, H = h, pad = 34;
        const L = series.filter(s => s.axis !== 'r'), R = series.filter(s => s.axis === 'r'), pr = R.length ? 44 : 8;
        const all = L.flatMap(s => s.vals).filter(v => v != null);
        const rall = R.flatMap(s => s.vals).filter(v => v != null);
        let rlo = Math.min(...rall), rhi = Math.max(...rall); if (rhi === rlo) rhi = rlo + 0.5; const rm = (rhi - rlo) * 0.08; rlo -= rm; rhi += rm;
        if (!all.length) return '<div class="text-xs text-gray-500">no data</div>';
        let lo = Math.min(...all), hi = Math.max(...all); if (hi === lo) hi = lo + 1;
        const m = (hi - lo) * 0.08; lo -= m; hi += m;
        const x = i => pad + (W - pad - pr) * i / Math.max(1, points.length - 1);
        const yr = v => 8 + (H - 30) * (1 - (v - rlo) / (rhi - rlo));
        const y = v => 8 + (H - 30) * (1 - (v - lo) / (hi - lo));
        const lines = series.map(s => { let d = '', pen = false;
            s.vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${(s.axis === 'r' ? yr : y)(v).toFixed(1)}`; pen = true; });
            return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="1.6"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`; }).join('');
        const rgrid = R.length ? [0, .25, .5, .75, 1].map(f => { const v = rlo + (rhi - rlo) * f;
            return `<text x="${W - 2}" y="${yr(v) + 4}" font-size="11" text-anchor="end" fill="${R[0].color}" opacity=".8">${R[0].fmt ? R[0].fmt(v) : v.toFixed(1)}</text>`; }).join('') : '';
        const breaks = points.map((p, i) => i && p.slice(0, 10) !== points[i - 1].slice(0, 10) ? i : null).filter(i => i != null);
        const span = hi - lo, stepV = span > 400 ? 100 : span > 150 ? 50 : span > 60 ? 20 : span > 20 ? 5 : span > 6 ? 1 : 0.5;
        const ticks = []; for (let v = Math.ceil(lo / stepV) * stepV; v <= hi; v += stepV) ticks.push(v);
        const grid = ticks.map(v => {
            return `<line x1="${pad}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".08"/><text x="2" y="${y(v) + 4}" font-size="11" fill="currentColor" opacity=".55">${fmt(v)}</text>`; }).join('');
        const days = [0, ...breaks].map((i, k, a) => { const j = a[k + 1] ?? points.length;
            return `<text x="${(x(i) + x(j - 1)) / 2}" y="${H - 6}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${new Date(points[i].slice(0, 10)).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}</text>`; }).join('');
        const brk = breaks.map(i => `<line x1="${x(i) - 1}" x2="${x(i) - 1}" y1="4" y2="${H - 20}" stroke="#f59e0b" stroke-dasharray="3 3" opacity=".7"/>`).join('');
        const legend = series.map(s => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('');
        HOV[id] = { W, xs: points.map((_, i) => x(i)), text: i => `<b>${new Date(points[i]).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} ${points[i].slice(11, 16)}</b>` +
            series.map(s => `<div><i style="background:${s.color}"></i>${s.label}: <b>${s.vals[i] == null ? '—' : s.fmt ? s.fmt(s.vals[i], true) : fmt(s.vals[i], true)}</b></div>`).join('') };
        return `<div class="lb-legend">${legend}</div><div class="lb-wrap" id="${id}"><svg viewBox="0 0 ${W} ${H}" class="lb-svg" preserveAspectRatio="none">${grid}${rgrid}${brk}${lines}${days}<line class="lb-guide" y1="4" y2="${H - 20}" stroke="currentColor" opacity=".35" style="display:none"/></svg><div class="lb-tip"></div></div>`;
    }

    function draw(d) {
        S.an = d; setTimeout(syncToday, 0);
        const n = d.now, lot = d.lot, pts = d.series.map(r => r.t);
        const winner = d.best[0];
        const lastR = d.realised[d.realised.length - 1] || {};
        $('lbOut').innerHTML = `
        <div class="lb-cards sc-mt">
            <div class="sc-card"><div class="lb-k">ATM straddle (${n.atm})</div><div class="lb-v">${f2(n.straddle)}</div><div class="lb-s">${rs(n.straddle * lot)} / lot · CE ${f2(n.ce)} + PE ${f2(n.pe)}</div></div>
            <div class="sc-card"><div class="lb-k">Implied vol</div><div class="lb-v">${f2(n.iv)}%</div><div class="lb-s">realised today ${f2(lastR.rv)}%</div></div>
            <div class="sc-card"><div class="lb-k">Theta / day</div><div class="lb-v text-red-400">${f1(n.theta)} pts</div><div class="lb-s">${rs(n.theta * lot)} / lot</div></div>
            <div class="sc-card"><div class="lb-k">Breakeven move / day</div><div class="lb-v">${f1(n.be_move)} pts</div><div class="lb-s">${S.index} must move this much a day to cover theta</div></div>
            <div class="sc-card"><div class="lb-k">Implied vs actual</div><div class="lb-v">±${f1(n.imp_move)}</div><div class="lb-s">implied move/day · today's range ${f1(lastR.range)}</div></div>
            <div class="sc-card"><div class="lb-k">Overnight decay (avg)</div><div class="lb-v">${d.overnight.length ? sg(d.overnight.reduce((a, o) => a + o.total, 0) / d.overnight.length) : '—'}</div>
                <div class="lb-s">${d.overnight.length ? `time ${f1(d.overnight.reduce((a, o) => a + o.time, 0) / d.overnight.length)} · IV ${f1(d.overnight.reduce((a, o) => a + o.iv, 0) / d.overnight.length)} pts over ${d.overnight.length} night(s)` : 'needs 2+ days'}</div></div>
            <div class="sc-card"><div class="lb-k">Cheapest window</div><div class="lb-v">${winner ? winner.window : '—'}</div><div class="lb-s">${winner ? `lowest avg IV ${f2(winner.avg_iv)}% over ${winner.days} day(s)` : ''}</div></div>
        </div>
        <div class="sc-card sc-mt"><div class="lb-fbar"><div class="sc-title" style="margin:0">Straddle (rolling ATM)</div>
            <label>From <input type="date" id="lbF1" value="${d.days[0]}" min="${d.days[0]}" max="${d.days[d.days.length - 1]}"></label>
            <label>To <input type="date" id="lbF2" value="${d.days[d.days.length - 1]}" min="${d.days[0]}" max="${d.days[d.days.length - 1]}"></label>
            <select id="lbFi">${[[1, '1 min'], [5, '5 min'], [10, '10 min'], [15, '15 min'], [60, '1 hour']].map(([v, l]) => `<option value="${v}"${v === (S.ival || 60) ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
            <div id="lbSc"></div></div>
        <div class="sc-card sc-mt"><div class="sc-title">Decay every hour — straddle change in points (red = lost value)</div>${heat(d)}
            <div class="lb-s mt-1">Overnight = previous close → 09:15. Best entry = the hour with the lowest average IV that day (cheapest to buy). Hover any cell for the split into time / IV / ${S.index} move and the IV.</div></div>
        <div class="sc-card sc-mt"><div class="sc-title">Projected decay to ${d.expiry} (${S.index} and IV unchanged)</div>
            <div class="lb-proj">${d.projection.map(p => `<div><b>${f1(p.value)}</b><span>${new Date(p.day).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit' })}</span><span>${rs(p.value * lot)}</span></div>`).join('') || '<span class="text-xs text-gray-500">expires today</span>'}</div></div>`;
        ['lbF1', 'lbF2', 'lbFi'].forEach(k => $(k).onchange = () => strChart(d));
        strChart(d);
    }

    // straddle line chart for the chosen date range and candle interval (start and end days included)
    function strChart(d) {
        let f1 = $('lbF1').value, f2 = $('lbF2').value; if (f1 > f2) [f1, f2] = [f2, f1];
        const iv = S.ival = +$('lbFi').value;
        const rows = d.series.filter(r => { const day = r.t.slice(0, 10); return day >= f1 && day <= f2; });
        const mins = t => +t.slice(11, 13) * 60 + +t.slice(14, 16) - 555;   // minutes since 09:15
        const ser = rows.filter((r, i, a) => mins(r.t) % iv === 0 || !a[i + 1] || a[i + 1].t.slice(0, 10) !== r.t.slice(0, 10));
        if (!ser.length) { $('lbSc').innerHTML = '<div class="text-xs text-gray-500 mt-2">no data in this range</div>'; return; }
        const f0 = ser[0];
        const theory = ser.map(r => f0.iv ? bsStraddle(f0.spot, f0.atm, yearsTo(r.t, d.expiry), f0.iv / 100) : null);
        $('lbSc').innerHTML = chart(ser.map(r => r.t), [{ vals: ser.map(r => r.straddle), color: '#14b8a6', label: 'Straddle (pts)' }, { vals: theory, color: '#94a3b8', label: 'Time decay only' }, { vals: ser.map(r => r.iv), color: '#f59e0b', label: 'IV % (right axis)', axis: 'r', dash: '4 3', fmt: (v, t) => v.toFixed(t ? 2 : 1) + '%' }], 220, (v, t) => v.toFixed(t ? 2 : 0));
        const w = $('lbSc').querySelector('.lb-wrap'); if (w) hover(w.id);
    }

    // after Analyse, the 1-day and today tiles take the table's numbers (same minute data, same rolling ATM),
    // so overnight + intraday on the tiles = the table's Overnight + Intraday = Total
    function syncToday() {
        const d = S.an, a = $('lbT1d'), b = $('lbTToday'); if (!d || !a || !b || !d.hourly || !d.hourly.length) return;
        const day = d.hourly[d.hourly.length - 1].day, hs = d.hourly.filter(h => h.day === day);
        const o = d.overnight.find(x => x.to.slice(0, 10) === day);
        const intra = hs.reduce((t, h) => t + h.total, 0), open = hs[0].s1, now = hs[hs.length - 1].s2, lot = S.lot || 1;
        const tag = '<span class="text-xs text-gray-500" title="from the minute data in the table below (rolling ATM)"> · as in the table</span>';
        b.innerHTML = `<div class="lb-k">${b.dataset.live === '1' ? 'Today so far (open → now)' : 'Last session (open → close)'}${tag}</div><div class="lb-v">${sg(intra)}</div>
            <div class="lb-s">${f1(open)} → ${f1(now)} · overnight ${o ? sg(o.total) : '—'} · ${rs(intra * lot)}/lot</div>`;
        if (o) { const tot = o.total + intra, prev = o.s1;
            a.innerHTML = `<div class="lb-k">Straddle change · 1 day${tag}</div><div class="lb-v">${sg(tot)}</div>
                <div class="lb-s">${prev ? `${tot / prev * 100 > 0 ? '+' : ''}${(tot / prev * 100).toFixed(2)}% · ` : ''}${f1(prev)} → ${f1(now)} · ${rs(tot * lot)}/lot</div>`; }
    }
    async function recent() {
        let el = $('lbRecOut');
        if (!el) { el = document.createElement('div'); el.id = 'lbRecOut'; $('lbOut').parentNode.insertBefore(el, $('lbOut')); }
        el.innerHTML = '<div class="sc-card sc-mt text-xs text-gray-400">Loading recency…</div>';
        try {
            const d = await call('lab/recency', { index: S.index, expiry: $('lbExp').value, days: +$('lbRec').value });
            if (!d.success) throw new Error(d.error);
            S.lot = d.lot;
            const c = (k, l) => { const x = d.chg[k]; return `<div class="sc-card"${k === '1d' ? ' id="lbT1d"' : ''}><div class="lb-k">${l}</div><div class="lb-v">${x ? sg(x.pts) : '—'}</div>
                <div class="lb-s">${x ? `${x.pct > 0 ? '+' : ''}${x.pct}% · since ${x.from} · ${rs(x.pts * d.lot)}/lot` : 'not enough history for this expiry'}</div></div>`; };
                        const av = d.avg || {}, td = d.today || {};
            el.innerHTML = `<div class="lb-rec sc-mt">${c('1d', 'Straddle change · 1 day')}${c('1w', 'Straddle change · 1 week')}${c('2w', 'Straddle change · 2 weeks')}
                <div class="sc-card"><div class="lb-k">Average decay / day · ${av.days} day(s)</div><div class="lb-v">${sg(av.total)}</div>
                    <div class="lb-s">overnight ${sg(av.overnight)} · intraday ${sg(av.intraday)} · ${rs((av.total || 0) * d.lot)}/lot</div></div>
                <div class="sc-card" id="lbTToday" data-live="${td.live ? 1 : 0}"><div class="lb-k">${td.live ? 'Today so far (open → now)' : 'Last session (open → close)'}</div><div class="lb-v">${sg(td.chg)}</div>
                    <div class="lb-s"><span title="${td.note || 'open = day candle open'}">${f1(td.open)}</span> → ${f1(td.now)} · overnight ${sg(td.overnight)} · ${rs((td.chg || 0) * d.lot)}/lot</div></div></div>`;
            syncToday();
        } catch (e) { el.innerHTML = `<div class="sc-card sc-mt text-xs text-red-400">Recency: ${e.message}</div>`; }
    }
    function dayChart(rows) {
        if (!rows.length) return '';
        const W = 1000, H = 230, pad = 44;
        const vals = rows.flatMap(r => [r.open, r.close, r.theory, r.close - (r.total ?? 0)]).filter(v => v != null && isFinite(v));
        let lo = Math.min(...vals), hi = Math.max(...vals); const m = (hi - lo || 1) * 0.08; lo -= m; hi += m;
        const step = (W - pad - 20) / rows.length;
        const x = i => pad + step * (i + 0.5);
        const y = v => 10 + (H - 44) * (1 - (v - lo) / (hi - lo));
        const bw = Math.min(step * 0.28, 22);
        const bars = rows.map((r, i) => {
            const prev = r.close - (r.total ?? 0);
            const on = r.overnight == null ? '' : `<rect x="${x(i) - bw - 1}" y="${Math.min(y(prev), y(r.open))}" width="${bw}" height="${Math.max(2, Math.abs(y(prev) - y(r.open)))}" fill="#f59e0b" opacity=".75"/>`;
            const id = r.intraday == null ? '' : `<rect x="${x(i) + 1}" y="${Math.min(y(r.open), y(r.close))}" width="${bw}" height="${Math.max(2, Math.abs(y(r.open) - y(r.close)))}" fill="${r.intraday < 0 ? '#f87171' : '#4ade80'}" opacity=".8"/>`;
            return on + id;
        }).join('');
        const line = rows.map((r, i) => `${i ? 'L' : 'M'}${x(i)},${y(r.close)}`).join('');
        const theo = rows.filter(r => r.theory != null).map((r, i, a) => `${i ? 'L' : 'M'}${x(rows.indexOf(r))},${y(r.theory)}`).join('');
        const dots = rows.map((r, i) => `<circle cx="${x(i)}" cy="${y(r.close)}" r="3.5" fill="#14b8a6"/>`).join('');
        const labels = rows.map((r, i) => `<text x="${x(i)}" y="${H - 12}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${r.day.slice(8)}/${r.day.slice(5, 7)}</text>`).join('');
        const grid = [0, .25, .5, .75, 1].map(f => { const v = lo + (hi - lo) * f; return `<text x="2" y="${y(v) + 4}" font-size="11" fill="currentColor" opacity=".55">${v.toFixed(0)}</text><line x1="${pad}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".08"/>`; }).join('');
        HOV.lbDay = { W, xs: rows.map((_, i) => x(i)), text: i => { const r = rows[i];
            return `<b>${new Date(r.day).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}</b>
                <div>Straddle <b>${f1(r.open)} → ${f1(r.close)}</b> (ATM ${r.atm})</div>
                <div><i style="background:#f59e0b"></i>Overnight <b>${sg(r.overnight)}</b></div>
                <div><i style="background:${(r.intraday || 0) < 0 ? '#f87171' : '#4ade80'}"></i>Intraday <b>${sg(r.intraday)}</b></div>
                <div>Day total <b>${sg(r.total)}</b> · ${rs((r.total || 0) * (S.lot || 1))}/lot</div>
                <div>Theory (time only) <b>${f1(r.theory)}</b></div>
                <div>${S.index} ${f1(r.spot_open)} → ${f1(r.spot_close)} · IV ${f2(r.iv)}% · ${f1(r.days_left)} days left</div>`; } };
        return `<div class="lb-legend"><span><i style="background:var(--k-14b8a6, #14b8a6)"></i>close</span><span><i style="background:#f59e0b"></i>overnight</span>
                <span><i style="background:#f87171"></i>intraday down</span><span><i style="background:var(--k-4ade80, #4ade80)"></i>intraday up</span>
                <span><i style="background:#94a3b8"></i>theory (time decay only, dashed)</span></div>
            <div class="lb-wrap" id="lbDay"><svg viewBox="0 0 ${W} ${H}" class="lb-svg">${grid}${bars}
                <path d="${theo}" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="5 4"/>
                <path d="${line}" fill="none" stroke="#14b8a6" stroke-width="2"/>${dots}${labels}
                <line class="lb-guide" y1="6" y2="${H - 26}" stroke="currentColor" opacity=".35" style="display:none"/></svg><div class="lb-tip"></div></div>`;
    }

    function heat(d) {
        const slots = [...new Set(d.hourly.map(h => h.slot.slice(0, 5)))].sort();
        const days = d.days;
        const esc = t => String(t).replace(/"/g, '&quot;');
        const paint = v => { const a = Math.min(Math.abs(v) / 25, 1); if (['krishna','ironman'].includes(document.documentElement.getAttribute('data-theme'))) return v < 0 ? `rgba(200,24,36,${0.5 + a * 0.5})` : `rgba(${getComputedStyle(document.documentElement).getPropertyValue('--th-up-rgb').trim()},${0.5 + a * 0.5})`; return v < 0 ? `rgba(248,113,113,${0.15 + a * 0.55})` : `rgba(var(--kr-74-222-128, 74,222,128),${0.15 + a * 0.55})`; };
        const cell = h => { if (!h) return '<td></td>';
            const tip = `${h.day} ${h.slot}\nStraddle ${h.s1} → ${h.s2} (${h.total > 0 ? '+' : ''}${h.total})\nTime ${h.time ?? '—'} · IV ${h.iv ?? '—'} · Move ${h.move ?? '—'}\n${S.index} ${h.spot1} → ${h.spot2} · avg IV ${h.avg_iv ?? '—'}%`;
            return `<td class="lb-hc" style="background:${paint(h.total)}" title="${esc(tip)}">${h.total > 0 ? '+' : ''}${h.total.toFixed(1)}</td>`; };
        const night = {}; d.overnight.forEach(o => { night[o.to.slice(0, 10)] = o; });
        const ncell = o => { if (!o) return '<td class="lb-on">—</td>';
            const tip = `${o.frm.slice(0, 10)} close → ${o.to.slice(0, 10)} open\nStraddle ${o.s1} → ${o.s2} (${o.total > 0 ? '+' : ''}${o.total})\nTime ${o.time} · IV ${o.iv} · Move ${o.move}\n${S.index} ${o.spot1} → ${o.spot2} · IV ${o.iv1}% → ${o.iv2}%`;
            return `<td class="lb-hc lb-on" style="background:${paint(o.total)}" title="${esc(tip)}">${o.total > 0 ? '+' : ''}${o.total.toFixed(1)}</td>`; };
        const by = {}; d.hourly.forEach(h => { by[h.day + h.slot.slice(0, 5)] = h; });
        const bestOf = list => { const ok = list.filter(h => h && h.avg_iv != null); return ok.length ? ok.reduce((a, b) => b.avg_iv < a.avg_iv ? b : a) : null; };
        const bcell = h => h ? `<td class="lb-best" title="lowest average IV that day: ${h.avg_iv}%">${h.slot.slice(0, 5)}<span>${h.avg_iv}%</span></td>` : '<td></td>';
        const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
        const avg = s => mean(d.hourly.filter(h => h.slot.startsWith(s)).map(h => h.total));
        const tavg = s => mean(d.hourly.filter(h => h.slot.startsWith(s) && h.time != null).map(h => h.time));
        const ivavg = s => mean(d.hourly.filter(h => h.slot.startsWith(s) && h.avg_iv != null).map(h => h.avg_iv));
        // best hour across the whole period = lowest average IV for that slot
        const weekBest = slots.map(sl => ({ sl, iv: ivavg(sl) })).filter(x => x.iv != null).sort((a, b) => a.iv - b.iv)[0];
        const oAvg = mean(d.overnight.map(o => o.total)), oTime = mean(d.overnight.map(o => o.time));
        return `<table class="lb-t lb-heat"><tr><th>Day</th><th class="lb-on">Overnight</th>${slots.map(s => `<th>${s}</th>`).join('')}<th>Best entry</th><th title="sum of the hours (open → close)">Intraday</th><th title="overnight + intraday = change from the previous close">Total</th></tr>${
            days.map(day => { const tot = d.hourly.filter(h => h.day === day).reduce((a, h) => a + h.total, 0);
                return `<tr><td>${new Date(day).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}</td>${ncell(night[day])}${
                    slots.map(s => cell(by[day + s])).join('')}${bcell(bestOf(slots.map(s => by[day + s])))}<td><b>${sg(tot)}</b></td><td><b>${night[day] ? sg(tot + night[day].total) : '—'}</b></td></tr>`; }).join('')}
            <tr class="lb-avg"><td>Average</td><td class="lb-on">${sg(oAvg)}</td>${slots.map(s => `<td>${sg(avg(s))}</td>`).join('')}
                <td class="lb-best lb-wk" title="lowest average IV across the period">${weekBest ? `${weekBest.sl}<span>${weekBest.iv.toFixed(2)}%</span>` : '—'}</td><td></td><td></td></tr>
            <tr class="lb-avg"><td>of which time</td><td class="lb-on">${sg(oTime)}</td>${slots.map(s => `<td>${sg(tavg(s))}</td>`).join('')}<td></td><td></td><td></td></tr>
            <tr class="lb-avg lb-ivrow"><td>avg IV %</td><td class="lb-on"></td>${slots.map(s => `<td>${f2(ivavg(s))}</td>`).join('')}<td></td><td></td><td></td></tr></table>`;
    }
    // Black-Scholes straddle for the "time decay only" line (same maths as the server)
    const N = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
        const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
    function bsStraddle(S, K, T, v) { if (T <= 0) return Math.abs(S - K); const r = 0.065, sq = Math.sqrt(T);
        const d1 = (Math.log(S / K) + (r + v * v / 2) * T) / (v * sq), d2 = d1 - v * sq;
        return S * N(d1) - K * Math.exp(-r * T) * N(d2) + K * Math.exp(-r * T) * N(-d2) - S * N(-d1); }
    function yearsTo(t, expiry) {
        const close = expiry >= '2026-12-07' ? '15:30' : '15:40';
        return Math.max(0, (new Date(`${expiry}T${close}:00+05:30`) - new Date(`${t}:00+05:30`)) / (365 * 864e5));
    }

    window.initLab = shell;
})();
