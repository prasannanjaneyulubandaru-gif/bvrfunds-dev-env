// Option Lab → Backtest: deploy a strategy at a past moment (expiry + date + time), then replay it
// minute by minute with steps of 1 / 5 / 10 / 15 / 60 minutes. Never places orders.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : 'https://bvrfunds.top';
    const $ = id => document.getElementById(id);
    const call = (path, body) => fetch(`${API}/api/${path}`, { method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') }, body: body ? JSON.stringify(body) : undefined }).then(r => r.json());
    const STEP = { NIFTY: 50, BANKNIFTY: 100 };
    const DEFP = { NIFTY: { wing: 200, hedge: 500, in: 50, out: 100 }, BANKNIFTY: { wing: 500, hedge: 800, in: 100, out: 200 } };
    const LBL = { wing: 'Wings ±', hedge: 'Hedge +', in: 'ITM', out: 'OTM' };
    const DIR = { up: '▲ Bullish', down: '▼ Bearish', flat: '◆ Neutral', move: '⇕ Big move' };
    const B = { index: 'NIFTY', key: null, params: {}, legs: [], data: null, i: 0, exits: {} };
    const pool = () => window.STRAT_POOL || {};
    const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const f1 = v => v == null ? '—' : (+v).toFixed(1);
    const f2 = v => v == null ? '—' : (+v).toFixed(2);
    const rs = v => v == null ? '—' : `<span class="${v < 0 ? 'text-red-400' : 'text-green-400'}">${v > 0 ? '+' : ''}₹${Math.round(v).toLocaleString('en-IN')}</span>`;

    // ── Black-Scholes ──
    const N = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
        const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
    const R = 0.065;
    function bs(type, S, K, T, v) {
        if (type === 'FUT') return S;
        if (T <= 0 || v <= 0) return Math.max(type === 'CE' ? S - K : K - S, 0);
        const sq = Math.sqrt(T), d1 = (Math.log(S / K) + (R + v * v / 2) * T) / (v * sq), d2 = d1 - v * sq;
        return type === 'CE' ? S * N(d1) - K * Math.exp(-R * T) * N(d2) : K * Math.exp(-R * T) * N(-d2) - S * N(-d1);
    }
    function iv(type, S, K, T, px) {
        if (type === 'FUT' || T <= 0 || px == null || px <= Math.max(type === 'CE' ? S - K : K - S, 0) + 0.05) return null;
        let lo = 0.01, hi = 3; for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (bs(type, S, K, T, m) > px) hi = m; else lo = m; } return (lo + hi) / 2;
    }
    const years = (t, leg) => { const c = (B.data.expiry_close || {})[leg.expiry] || '15:30';
        return Math.max(0, (new Date(`${leg.expiry}T${c}:00+05:30`) - new Date(`${t}:00+05:30`)) / (365 * 864e5)); };
    const qty = l => (l.side === 'BUY' ? 1 : -1) * l.lots * l.lot_size;

    function shell(box) {
        if (box.dataset.built) return;
        box.dataset.built = '1';
        const d = new Date(); const today = d.toISOString().slice(0, 10);
        box.innerHTML = `
        <div class="sc-card sc-mt">
            <div class="sc-row">
                <div class="sc-seg" id="btIdx"><button class="on" data-v="NIFTY">NIFTY</button><button data-v="BANKNIFTY">BANKNIFTY</button></div>
                <label>Expiry</label><select id="btExp"></select>
                <label>Entry</label><input id="btDate" type="date" max="${today}" value="${today}"><input id="btTime" type="time" min="09:15" max="15:39" value="09:20">
                <label>Lots</label><input id="btLots" type="number" min="1" value="1" style="width:60px">
            </div>
            <div class="sc-row"><button id="btStrat" class="sc-pick" type="button">Choose a strategy ▾</button><span id="btParams" class="sc-inline"></span>
                <button id="btResolve" class="sc-sim">Get strikes at entry</button><span id="btMsg" class="text-xs text-gray-400"></span></div>
            <div id="btLegs"></div>
            <div class="sc-row bt-multi"><b class="text-sm">Every day</b>
                <label>From</label><input id="btM1" type="date" max="${today}" value="${new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)}">
                <label>To</label><input id="btM2" type="date" max="${today}" value="${today}">
                <label>Exit at</label><input id="btMx" type="time" min="09:16" max="15:39" value="15:20">
                <button id="btMgo" class="sc-sim">Get strikes for every day</button><span id="btMmsg" class="text-xs text-gray-400"></span></div>
            <div class="text-xs text-gray-500">Strikes are re-picked at each day's own ATM at the entry time (editable per day below). Shows P&amp;L at the exit time and at the next day's open.</div>
            <div id="btMplan"></div>
        </div>
        <div id="btOut"></div>`;
        $('btIdx').onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$('btIdx').children].forEach(x => x.classList.toggle('on', x === b)); B.index = b.dataset.v; B.params = {}; params(); expiries(); };
        $('btStrat').onclick = picker;
        $('btResolve').onclick = resolve;
        $('btMgo').onclick = multi;
        expiries();
    }
    async function expiries() {
        const d = await call('simulate/strikes', { instrument: B.index });
        if (d.success) $('btExp').innerHTML = d.expiries.slice(0, 8).map(e => `<option>${e}</option>`).join('');
    }
    function params() {
        const st = pool()[B.key];
        if (!st) return;
        $('btStrat').innerHTML = `<b>${esc(st.name)}</b> <span class="st-dir st-dir-${st.dir}">${DIR[st.dir]}</span><span class="sc-pick-ch">Change ▾</span>`;
        const uses = (st.uses || []).filter(f => f !== 'sk');
        $('btParams').innerHTML = uses.map(f => `<label>${LBL[f]}</label><input type="number" step="${STEP[B.index]}" value="${B.params[f] || DEFP[B.index][f]}" data-f="${f}" style="width:80px">`).join('');
        $('btParams').querySelectorAll('input').forEach(i => i.onchange = () => { B.params[i.dataset.f] = +i.value; });
    }
    function relLegs() {
        const st = pool()[B.key];
        const p = Object.assign({}, DEFP[B.index], B.params, { sk: 'R500' });
        return st.legs(0, p).map(([side, type, k, mult, tag]) => [side, type, k == null ? null : k, (mult || 1) * (+$('btLots').value || 1), tag || '']);
    }
    async function resolve() {
        if (!B.key) { $('btMsg').textContent = 'Choose a strategy first'; return; }
        $('btMsg').textContent = 'Finding strikes at that moment…';
        try {
            const d = await call('lab/bt/resolve', { index: B.index, expiry: $('btExp').value, at: `${$('btDate').value}T${$('btTime').value}`, legs: relLegs() });
            if (!d.success) throw new Error(d.error);
            B.legs = d.legs; B.entry = d;
            $('btMsg').textContent = `${B.index} ${f2(d.spot)} at ${d.at.replace('T', ' ')} · ATM ${d.atm}`;
            legsUi();
        } catch (e) { $('btMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    }
    function legsUi() {
        $('btLegs').innerHTML = `<div class="bt-legs">${B.legs.map((l, j) => `<div class="bt-leg ${l.side === 'BUY' ? 'bk-buy' : 'bk-sell'}">
            <span class="bk-side">${l.side === 'BUY' ? 'B' : 'S'}</span><b>${l.type === 'FUT' ? 'FUT' : l.strike + ' ' + l.type}</b>
            <small>${l.expiry}</small><span class="bt-px">${l.price != null ? '@ ' + f2(l.price) : '—'}</span>
            ${l.type !== 'FUT' ? `<span class="tp-stepper"><button onclick="btShift(${j},-1)">◂</button><button onclick="btShift(${j},1)">▸</button></span>` : ''}
            <input type="number" min="1" value="${l.lots}" style="width:52px" onchange="btLots(${j}, this.value)"> lot
            <button class="sc-x" onclick="btDrop(${j})">✕</button></div>`).join('')}</div>
            <div class="sc-row">${netLine()}<button id="btGo" class="sc-go" style="width:auto;margin:0 0 0 auto;padding:8px 24px">▶ Deploy at ${$('btTime').value} and load replay</button></div>`;
        $('btGo').onclick = load;
    }
    function netLine() {
        if (B.legs.some(l => l.price == null)) return '';
        const net = B.legs.reduce((a, l) => a + (l.side === 'SELL' ? 1 : -1) * l.price * l.lots * l.lot_size, 0);
        const pts = B.legs.reduce((a, l) => a + (l.side === 'SELL' ? 1 : -1) * l.price * l.lots, 0);
        return `<span class="bt-net">Net at entry: <b class="${net >= 0 ? 'text-green-400' : 'text-red-400'}">${net >= 0 ? 'credit' : 'debit'} ${Math.abs(pts).toFixed(2)} pts · ₹${Math.round(Math.abs(net)).toLocaleString('en-IN')}</b></span>`;
    }
    window.btShift = async (j, dir) => {
        const d = await call('lab/bt/shift', { index: B.index, leg: B.legs[j], dir, at: B.entry && B.entry.at });
        if (d.success) { B.legs[j] = d.leg; legsUi(); }
    };
    window.btLots = (j, v) => { B.legs[j].lots = Math.max(1, +v || 1); legsUi(); };
    window.btDrop = j => { B.legs.splice(j, 1); legsUi(); };

    async function load() {
        $('btOut').innerHTML = '<div class="sc-card sc-mt text-xs text-gray-400">Loading minute candles for every leg…</div>';
        try {
            const d = await call('lab/bt/data', { index: B.index, at: B.entry.at, legs: B.legs });
            if (!d.success) throw new Error(d.error);
            if (!d.times.length) throw new Error('no candles after the entry time');
            B.data = d; B.i = 0; B.exits = {};
            // entry price = first available price of each leg
            B.entryPx = d.prices.map(p => p.find(v => v != null));
            render();
        } catch (e) { $('btOut').innerHTML = `<div class="sc-card sc-mt text-red-400 text-sm">${esc(e.message)}</div>`; }
    }

    function pnlAt(i) {
        let t = 0;
        B.legs.forEach((l, j) => {
            const ex = B.exits[j], px = ex && i >= ex.i ? ex.px : B.data.prices[j][i];
            if (px != null && B.entryPx[j] != null) t += qty(l) * (px - B.entryPx[j]);
        });
        return t;
    }

    function render() {
        const d = B.data, i = B.i, t = d.times[i], S = d.spot[i];
        const path = d.times.map((_, k) => pnlAt(k));
        const upto = path.slice(0, i + 1);
        const steps = [[-60, '−1h'], [-15, '−15m'], [-10, '−10m'], [-5, '−5m'], [-1, '−1m'], [1, '+1m'], [5, '+5m'], [10, '+10m'], [15, '+15m'], [60, '+1h']];
        $('btOut').innerHTML = `
        <div class="sc-card sc-mt bt-ctrl">
            <div class="bt-time"><b>${new Date(t + ':00+05:30').toLocaleString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</b>
                <span>${B.index} ${f2(S)} (${S - d.spot[0] >= 0 ? '+' : ''}${(S - d.spot[0]).toFixed(1)} since entry)</span></div>
            <div class="bt-steps">${steps.map(([n, l]) => `<button onclick="btStep(${n})">${l}</button>`).join('')}</div>
            <input type="range" min="0" max="${d.times.length - 1}" value="${i}" oninput="btJump(this.value)" class="bt-slider">
        </div>
        <div class="lb-cards sc-mt" style="grid-template-columns:repeat(4,1fr)">
            <div class="sc-card"><div class="lb-k">P&L now</div><div class="lb-v">${rs(path[i])}</div><div class="lb-s">entry ${B.entry.at.replace('T', ' ')}</div></div>
            <div class="sc-card"><div class="lb-k">Best so far</div><div class="lb-v">${rs(Math.max(...upto))}</div><div class="lb-s">at ${d.times[upto.indexOf(Math.max(...upto))].replace('T', ' ')}</div></div>
            <div class="sc-card"><div class="lb-k">Worst so far</div><div class="lb-v">${rs(Math.min(...upto))}</div><div class="lb-s">at ${d.times[upto.indexOf(Math.min(...upto))].replace('T', ' ')}</div></div>
            <div class="sc-card"><div class="lb-k">Greeks now (position)</div><div class="lb-v" style="font-size:15px">${greeks(i)}</div></div>
        </div>
        <div class="sc-card sc-mt"><div class="sc-title">P&L vs NIFTY move <span class="text-xs text-gray-400 font-normal">every minute · hover for prices · click to jump</span></div>
            ${overlay(path, i)}</div>
        <div class="sc-card sc-mt"><table class="lb-t"><tr><th>Leg</th><th>Side</th><th>Qty</th><th>Entry</th><th>Now</th><th>IV</th><th>P&L</th><th></th></tr>${
            B.legs.map((l, j) => { const ex = B.exits[j], live = d.prices[j][i], px = ex && i >= ex.i ? ex.px : live;
                const v = l.type === 'FUT' ? null : iv(l.type, S, l.strike, years(t, l), live);
                return `<tr><td>${esc(l.symbol)}</td><td class="${l.side === 'BUY' ? 'text-green-400' : 'text-red-400'}">${l.side}</td><td>${l.lots}×${l.lot_size}</td>
                    <td>${f2(B.entryPx[j])}</td><td>${f2(live)}</td><td>${v ? (v * 100).toFixed(1) + '%' : '—'}</td>
                    <td>${px != null && B.entryPx[j] != null ? rs(qty(l) * (px - B.entryPx[j])) : '—'}</td>
                    <td>${ex && i >= ex.i ? `<span class="sim-tag sim-tag-x">EXITED @ ${f2(ex.px)} · ${d.times[ex.i].slice(11)}</span> <button class="sim-link" onclick="btUnexit(${j})">Undo</button>`
                        : `<button class="sim-exit" onclick="btExit(${j})">Exit here</button>`}</td></tr>`; }).join('')}</table>
            <div class="lb-s mt-1">"Exit here" closes that leg at this replay minute's price; stepping on keeps its P&L fixed.</div></div>`;
        hoverLine();
    }
    window.btStep = n => { B.i = Math.max(0, Math.min(B.data.times.length - 1, B.i + n)); render(); };
    window.btJump = v => { B.i = +v; render(); };
    window.btExit = j => { const px = B.data.prices[j][B.i]; if (px != null) { B.exits[j] = { i: B.i, px }; render(); } };
    window.btUnexit = j => { delete B.exits[j]; render(); };

    function greeks(i) {
        const d = B.data, t = d.times[i], S = d.spot[i];
        let de = 0, th = 0, ve = 0;
        B.legs.forEach((l, j) => {
            const ex = B.exits[j]; if (ex && i >= ex.i) return;
            const q = qty(l);
            if (l.type === 'FUT') { de += q; return; }
            const T = years(t, l), v = iv(l.type, S, l.strike, T, d.prices[j][i]); if (!v || T <= 0) return;
            const h = S * 0.001, dt = 1 / 365;
            de += q * (bs(l.type, S + h, l.strike, T, v) - bs(l.type, S - h, l.strike, T, v)) / (2 * h);
            th += q * (bs(l.type, S, l.strike, Math.max(T - dt, 0), v) - bs(l.type, S, l.strike, T, v));
            ve += q * (bs(l.type, S, l.strike, T, v + 0.01) - bs(l.type, S, l.strike, T, v));
        });
        return `Δ ${de.toFixed(0)} · Θ/day ₹${Math.round(th).toLocaleString('en-IN')} · Vega ₹${Math.round(ve).toLocaleString('en-IN')}`;
    }

    // line chart on 5-minute points; cursor at the replay minute; hover shows P&L, NIFTY and leg prices
    function sampleIdx() {
        const t = B.data.times, keep = [];
        t.forEach((x, k) => { const m = +x.slice(14, 16), last = !t[k + 1] || t[k + 1].slice(0, 10) !== x.slice(0, 10);
            keep.push(k); });   // every minute (the chart is large enough)
        return keep;
    }
    function tipAt(k) {
        const d = B.data;
        return `<b>${new Date(d.times[k] + ':00+05:30').toLocaleString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</b>
            <div>P&L <b>${'₹' + Math.round(pnlAt(k)).toLocaleString('en-IN')}</b></div>
            <div>${B.index} <b>${f2(d.spot[k])}</b></div>` +
            B.legs.map((l, j) => `<div><i style="background:${l.side === 'BUY' ? '#4ade80' : '#f87171'}"></i>${l.type === 'FUT' ? 'FUT' : l.strike + ' ' + l.type} <b>${f2(d.prices[j][k])}</b> <span style="opacity:.6">(entry ${f2(B.entryPx[j])})</span></div>`).join('');
    }
    function line(vals, color, i, fmt, H, main) {
        const W = 1000, pad = 70, idx = sampleIdx(), sv = idx.map(k => vals[k]), ok = sv.filter(v => v != null);
        if (!ok.length) return '';
        let a = Math.min(...ok), b = Math.max(...ok); if (main) { a = Math.min(a, 0); b = Math.max(b, 0); } const m = (b - a || 1) * 0.08; a -= m; b += m;
        const X = p => pad + (W - pad - 10) * p / Math.max(1, idx.length - 1), Y = v => 8 + (H - 30) * (1 - (v - a) / (b - a));
        let dpath = '', pen = false; sv.forEach((v, p) => { if (v == null) { pen = false; return; } dpath += `${pen ? 'L' : 'M'}${X(p).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; });
        const t = B.data.times, breaks = idx.map((k, p) => p && t[k].slice(0, 10) !== t[idx[p - 1]].slice(0, 10) ? p : null).filter(p => p != null);
        const days = [0, ...breaks].map((p, q, arr) => { const e = arr[q + 1] ?? idx.length;
            return `<text x="${(X(p) + X(e - 1)) / 2}" y="${H - 6}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${new Date(t[idx[p]].slice(0, 10)).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}</text>`; }).join('');
        const cur = idx.indexOf(i);
        const id = 'btl' + Math.random().toString(36).slice(2, 7);
        (B.hov = B.hov || {})[id] = { X, n: idx.length, W, idx, text: p => tipAt(idx[p]) };
        const grid = [a, (a + b) / 2, b].map(v => `<text x="2" y="${Y(v) + 4}" font-size="11" fill="currentColor" opacity=".55">${fmt(v)}</text><line x1="${pad}" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".07"/>`).join('');
        return `<div class="lb-wrap" id="${id}"><svg viewBox="0 0 ${W} ${H}" class="lb-svg" preserveAspectRatio="none">${grid}
            ${main ? `<line x1="${pad}" x2="${W - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" opacity=".3"/>` : ''}
            ${breaks.map(p => `<line x1="${X(p)}" x2="${X(p)}" y1="4" y2="${H - 22}" stroke="#f59e0b" stroke-dasharray="3 3" opacity=".6"/>`).join('')}
            <path d="${dpath}" fill="none" stroke="${color}" stroke-width="1.4"/>
            ${cur >= 0 ? `<line x1="${X(cur)}" x2="${X(cur)}" y1="4" y2="${H - 22}" stroke="#f8fafc" stroke-width="1.5"/>` : ''}
            ${days}<line class="lb-guide" y1="4" y2="${H - 22}" stroke="currentColor" opacity=".35" style="display:none"/></svg><div class="lb-tip"></div></div>`;
    }
    function overlay(path, i) {
        const d = B.data, W = 1000, H = 400, padL = 76, padR = 64, base = d.spot[0];
        const mv = d.spot.map(v => v == null ? null : v - base);
        const hi = [], lo = []; let h = 0, l = 0;
        mv.forEach(v => { if (v != null) { h = Math.max(h, v); l = Math.min(l, v); } hi.push(h); lo.push(l); });
        const n = d.times.length, X = k => padL + (W - padL - padR) * k / Math.max(1, n - 1);
        const rng = (arr, zero) => { const ok = arr.filter(v => v != null); let a = Math.min(...ok, zero ? 0 : Infinity), b = Math.max(...ok, zero ? 0 : -Infinity);
            const m = (b - a || 1) * 0.08; return [a - m, b + m]; };
        // each line gets its own tight scale (forcing the zero lines together squashed one of them flat)
        const [pa, pb] = rng(path, false), [na, nb] = rng(mv.concat(hi, lo), false);
        const top = 10, bot = H - 30;
        const YP = v => top + (bot - top) * (1 - (v - pa) / (pb - pa)), YN = v => top + (bot - top) * (1 - (v - na) / (nb - na));
        const pathOf = (arr, Y, from, to) => { let s = '', pen = false; for (let k = from; k <= to; k++) { const v = arr[k];
            if (v == null) { pen = false; continue; } s += `${pen ? 'L' : 'M'}${X(k).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; } return s; };
        const t = d.times, breaks = t.map((x, k) => k && x.slice(0, 10) !== t[k - 1].slice(0, 10) ? k : null).filter(k => k != null);
        const days = [0, ...breaks].map((k, q, arr) => { const e = (arr[q + 1] ?? n) - 1;
            return `<text x="${(X(k) + X(e)) / 2}" y="${H - 8}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${new Date(t[k].slice(0, 10)).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}</text>`; }).join('');
        const rupee = v => '₹' + Math.round(v).toLocaleString('en-IN');
        const pts = v => (v > 0 ? '+' : '') + Math.round(v);
        const lt = [pa, (pa + pb) / 2, pb].map(v => `<text x="2" y="${YP(v) + 4}" font-size="11" fill="#14b8a6">${rupee(v)}</text>`).join('');
        const rt = [na, 0, nb].map(v => `<text x="${W - 2}" y="${YN(v) + 4}" font-size="11" text-anchor="end" fill="#f59e0b">${pts(v)}</text>`).join('');
        const id = 'btov';
        (B.hov = B.hov || {})[id] = { X: k => X(k), n, W, idx: d.times.map((_, k) => k), text: k => tipAt(k) +
            `<div style="margin-top:4px;opacity:.85">NIFTY move <b>${pts(mv[k] ?? 0)}</b> · max up <b>${pts(hi[k])}</b> · max down <b>${pts(lo[k])}</b></div>` };
        return `<div class="lb-legend"><span><i style="background:#14b8a6"></i>P&L (left, ₹)</span><span><i style="background:#f59e0b"></i>${B.index} move since entry (right, pts)</span>
                <span><i style="background:#f59e0b;opacity:.35"></i>highest / lowest move so far</span>
                <span style="margin-left:auto">At cursor: max up <b class="text-green-400">${pts(hi[i])}</b> · max down <b class="text-red-400">${pts(lo[i])}</b> · now <b>${pts(mv[i] ?? 0)}</b></span></div>
            <div class="lb-wrap" id="${id}"><svg viewBox="0 0 ${W} ${H}" class="lb-svg" preserveAspectRatio="none">${lt}${rt}
            ${pa < 0 && pb > 0 ? `<line x1="${padL}" x2="${W - padR}" y1="${YP(0)}" y2="${YP(0)}" stroke="#14b8a6" opacity=".35"/>` : ''}
            ${na < 0 && nb > 0 ? `<line x1="${padL}" x2="${W - padR}" y1="${YN(0)}" y2="${YN(0)}" stroke="#f59e0b" stroke-dasharray="2 4" opacity=".4"/>` : ''}
            ${breaks.map(k => `<line x1="${X(k)}" x2="${X(k)}" y1="${top}" y2="${bot}" stroke="currentColor" stroke-dasharray="3 3" opacity=".25"/>`).join('')}
            <path d="${pathOf(hi, YN, 0, i)}" fill="none" stroke="#f59e0b" stroke-width="1" stroke-dasharray="4 3" opacity=".55"/>
            <path d="${pathOf(lo, YN, 0, i)}" fill="none" stroke="#f59e0b" stroke-width="1" stroke-dasharray="4 3" opacity=".55"/>
            <path d="${pathOf(mv, YN, i, n - 1)}" fill="none" stroke="#f59e0b" stroke-width="1.2" opacity=".2"/>
            <path d="${pathOf(path, YP, i, n - 1)}" fill="none" stroke="#14b8a6" stroke-width="1.2" opacity=".2"/>
            <path d="${pathOf(mv, YN, 0, i)}" fill="none" stroke="#f59e0b" stroke-width="1.6"/>
            <path d="${pathOf(path, YP, 0, i)}" fill="none" stroke="#14b8a6" stroke-width="1.8"/>
            <line x1="${X(i)}" x2="${X(i)}" y1="${top}" y2="${bot}" stroke="#f8fafc" stroke-width="1.5"/>
            <circle cx="${X(i)}" cy="${YP(path[i])}" r="4" fill="#14b8a6"/><circle cx="${X(i)}" cy="${YN(mv[i] ?? 0)}" r="4" fill="#f59e0b"/>
            ${days}<line class="lb-guide" y1="${top}" y2="${bot}" stroke="currentColor" opacity=".35" style="display:none"/></svg><div class="lb-tip"></div></div>`;
    }

    function hoverLine() {
        Object.entries(B.hov || {}).forEach(([id, h]) => {
            const wrap = $(id); if (!wrap) { delete B.hov[id]; return; }
            const svg = wrap.querySelector('svg'), tip = wrap.querySelector('.lb-tip'), g = svg.querySelector('.lb-guide');
            svg.onmousemove = e => { const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * h.W;
                let k = 0, bd = 1e9; for (let q = 0; q < h.n; q++) { const dd = Math.abs(h.X(q) - vx); if (dd < bd) { bd = dd; k = q; } }
                g.setAttribute('x1', h.X(k)); g.setAttribute('x2', h.X(k)); g.style.display = '';
                tip.innerHTML = h.text(k); tip.style.display = 'block'; tip.style.left = Math.min(h.X(k) / h.W * r.width + 12, r.width - tip.offsetWidth) + 'px'; tip.style.top = '8px'; };
            svg.onmouseleave = () => { tip.style.display = 'none'; g.style.display = 'none'; };
            svg.onclick = e => { const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * h.W;
                let k = 0, bd = 1e9; for (let q = 0; q < h.n; q++) { const dd = Math.abs(h.X(q) - vx); if (dd < bd) { bd = dd; k = q; } } B.i = h.idx[k]; render(); };
        });
    }

    // ── multi-day: same entry time on every day in a range, one request per day (each takes a few seconds) ──
    const PAL = ['#14b8a6', '#f59e0b', '#a78bfa', '#f472b6', '#60a5fa', '#34d399', '#fb7185', '#facc15', '#38bdf8', '#c084fc', '#4ade80', '#fb923c', '#e879f9', '#2dd4bf', '#fda4af'];
    // step 1: resolve every day's strikes at that day's ATM and show them as editable rows
    async function multi() {
        if (!pool()[B.key]) { $('btMmsg').textContent = 'choose a strategy first'; return; }
        let a = $('btM1').value, z = $('btM2').value; if (a > z) [a, z] = [z, a];
        const exp = $('btExp').value, days = [];
        for (let d = new Date(a + 'T12:00:00'); d.toISOString().slice(0, 10) <= z && d.toISOString().slice(0, 10) <= exp; d.setDate(d.getDate() + 1))
            if (d.getDay() % 6) days.push(d.toISOString().slice(0, 10));
        if (!days.length) { $('btMmsg').textContent = 'no weekdays in range before the expiry'; return; }
        const legs = relLegs(), P = { time: $('btTime').value, exp, days: [] };
        B.plan = P; $('btMgo').disabled = true; $('btMplan').innerHTML = '';
        for (const [k, day] of days.slice(-15).entries()) {
            $('btMmsg').textContent = `strikes for day ${k + 1} of ${Math.min(days.length, 15)} · ${day}…`;
            const d = await call('lab/bt/resolve', { index: B.index, expiry: exp, at: `${day}T${P.time}`, legs }).catch(e => ({ error: e.message }));
            if (d.success) P.days.push({ day, entry: d, legs: d.legs, on: true });
            else if (!/no .* candles|holiday/.test(d.error || '')) P.days.push({ day, error: d.error });
            if (B.plan === P) planUi();
        }
        $('btMgo').disabled = false;
        $('btMmsg').textContent = `${P.days.filter(x => !x.error).length} trading day(s) — check / edit strikes, then run`;
    }
    function planNet(legs) {
        if (legs.some(l => l.price == null)) return '';
        const net = legs.reduce((a, l) => a + (l.side === 'SELL' ? 1 : -1) * l.price * l.lots * l.lot_size, 0);
        const pts = legs.reduce((a, l) => a + (l.side === 'SELL' ? 1 : -1) * l.price * l.lots, 0);
        return `<b class="${net >= 0 ? 'text-green-400' : 'text-red-400'}">${net >= 0 ? 'credit' : 'debit'} ${Math.abs(pts).toFixed(2)} pts · ₹${Math.round(Math.abs(net)).toLocaleString('en-IN')}</b>`;
    }
    function planUi() {
        const P = B.plan;
        $('btMplan').innerHTML = P.days.map((p, i) => p.error ? `<div class="bt-pday text-xs text-red-400">${p.day}: ${esc(p.error)}</div>` : `<div class="bt-pday${p.on ? '' : ' bt-off'}">
            <div class="bt-pday-h"><label><input type="checkbox" ${p.on ? 'checked' : ''} onchange="btPlanOn(${i}, this.checked)"> <b>${new Date(p.day).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}</b></label>
                <span class="text-xs text-gray-400">${B.index} ${f2(p.entry.spot)} at ${p.entry.at.slice(11, 16)} · ATM ${p.entry.atm}</span><span class="bt-pnet">${planNet(p.legs)}</span></div>
            <div class="bt-legs">${p.legs.map((l, j) => `<div class="bt-leg ${l.side === 'BUY' ? 'bk-buy' : 'bk-sell'}">
                <span class="bk-side">${l.side === 'BUY' ? 'B' : 'S'}</span><b>${l.type === 'FUT' ? 'FUT' : l.strike + ' ' + l.type}</b>
                <span class="bt-px">${l.price != null ? '@ ' + f2(l.price) : '—'}</span>
                ${l.type !== 'FUT' ? `<span class="tp-stepper"><button onclick="btPlanShift(${i},${j},-1)">◂</button><button onclick="btPlanShift(${i},${j},1)">▸</button></span>` : ''}
                <input type="number" min="1" value="${l.lots}" style="width:52px" onchange="btPlanLots(${i},${j},this.value)"> lot</div>`).join('')}</div></div>`).join('')
            + (P.days.some(p => !p.error) ? `<div class="sc-row"><button id="btMrun" class="sc-go" style="width:auto;margin:0 0 0 auto;padding:8px 24px">▶ Run ${P.days.filter(p => p.on && !p.error).length} day(s) · exit ${$('btMx').value}</button></div>` : '');
        const r = $('btMrun'); if (r) r.onclick = runPlan;
    }
    window.btPlanOn = (i, v) => { B.plan.days[i].on = v; planUi(); };
    window.btPlanLots = (i, j, v) => { B.plan.days[i].legs[j].lots = Math.max(1, +v || 1); planUi(); };
    window.btPlanShift = async (i, j, dir) => {
        const p = B.plan.days[i];
        const d = await call('lab/bt/shift', { index: B.index, leg: p.legs[j], dir, at: p.entry.at });
        if (d.success) { p.legs[j] = d.leg; planUi(); }
    };
    // step 2: replay each day with exactly the strikes shown
    async function runPlan() {
        const P = B.plan, todo = P.days.filter(p => p.on && !p.error);
        const M = { rows: [], exit: $('btMx').value, time: P.time };
        B.multi = M; $('btMrun').disabled = true;
        for (const [k, p] of todo.entries()) {
            $('btMmsg').textContent = `running day ${k + 1} of ${todo.length} · ${p.day}…`;
            try {
                const d = await call('lab/bt/multi', { index: B.index, expiry: P.exp, from: p.day, to: p.day, time: P.time, exit: M.exit,
                    resolved: { at: p.entry.at, atm: p.entry.atm, spot: p.entry.spot, legs: p.legs } });
                if (d.success) M.rows.push(...d.days); else M.rows.push({ day: p.day, error: d.error });
            } catch (e) { M.rows.push({ day: p.day, error: e.message }); }
            if (B.multi === M) multiDraw(M);
        }
        if ($('btMrun')) $('btMrun').disabled = false;
        $('btMmsg').textContent = `${M.rows.filter(r => !r.error).length} day(s) done`;
    }
    const tm = t => t ? `${t.slice(8, 10)}/${t.slice(5, 7)} ${t.slice(11, 16)}` : '—';
    function multiDraw(M) {
        const ok = M.rows.filter(r => !r.error), sum = f => ok.reduce((a, r) => a + (f(r) || 0), 0);
        const nx = ok.filter(r => r.next_open), wins = ok.filter(r => r.exit.pnl > 0).length;
        const mv = v => `<span class="${v < 0 ? 'text-red-400' : 'text-green-400'}">${v > 0 ? '+' : ''}${f1(v)}</span>`;
        $('btOut').innerHTML = `
        <div class="lb-cards sc-mt">
            <div class="sc-card"><div class="lb-k">Total · exit at ${M.exit}</div><div class="lb-v">${rs(sum(r => r.exit.pnl))}</div><div class="lb-s">${ok.length} day(s) · avg ${rs(ok.length ? sum(r => r.exit.pnl) / ok.length : 0)}</div></div>
            <div class="sc-card"><div class="lb-k">Total · hold to next open</div><div class="lb-v">${nx.length ? rs(sum(r => r.next_open && r.next_open.pnl)) : '—'}</div><div class="lb-s">${nx.length} day(s) with a next session</div></div>
            <div class="sc-card"><div class="lb-k">Win rate (exit at ${M.exit})</div><div class="lb-v">${ok.length ? Math.round(wins / ok.length * 100) : 0}%</div><div class="lb-s">${wins} up · ${ok.length - wins} down</div></div>
            <div class="sc-card"><div class="lb-k">Avg best / worst in day</div><div class="lb-v">${rs(ok.length ? sum(r => r.best.pnl) / ok.length : 0)}</div><div class="lb-s">worst avg ${rs(ok.length ? sum(r => r.worst.pnl) / ok.length : 0)}</div></div>
        </div>
        <div class="sc-card sc-mt"><div class="sc-title">P&amp;L through the day — one line per day <span class="text-xs text-gray-400">entry ${M.time} · exit ${M.exit} · hover for values</span></div>${multiChart(ok)}</div>
        <div class="sc-card sc-mt bt-mtable"><table>
            <tr><th>Day</th><th>NIFTY at entry</th><th>ATM</th><th>Entry prices</th><th>Net</th><th>Exit ${M.exit}</th><th>Next open</th><th>Best</th><th>Worst</th><th>NIFTY move (hi / lo / exit)</th></tr>
            ${M.rows.map(r => r.error ? `<tr><td>${r.day}</td><td colspan="9" class="text-gray-500">${esc(r.error)}</td></tr>` : `<tr>
                <td><i style="background:${PAL[ok.indexOf(r) % PAL.length]}"></i>${new Date(r.day).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}</td>
                <td>${f1(r.spot)}</td><td>${r.atm}</td>
                <td>${r.legs.map(l => `<span class="${l.side === 'BUY' ? 'text-green-400' : 'text-red-400'}">${l.side[0]}</span> ${esc(l.symbol.replace(/^(NIFTY|BANKNIFTY)\d+\w{3}/, '').replace(/^(NIFTY|BANKNIFTY)/, ''))} ${f2(l.price)}`).join('<br>')}</td>
                <td>${r.debit > 0 ? `debit ₹${r.debit.toLocaleString('en-IN')}` : `credit ₹${(-r.debit).toLocaleString('en-IN')}`}</td>
                <td><b>${rs(r.exit.pnl)}</b></td><td>${r.next_open ? `${rs(r.next_open.pnl)}<div class="text-xs text-gray-500">${tm(r.next_open.t)}</div>` : '—'}</td>
                <td>${rs(r.best.pnl)}<div class="text-xs text-gray-500">${r.best.t.slice(11, 16)}</div></td><td>${rs(r.worst.pnl)}<div class="text-xs text-gray-500">${r.worst.t.slice(11, 16)}</div></td>
                <td>${mv(r.hi)} / ${mv(r.lo)} / ${mv(r.exit.spot - r.spot)}</td></tr>`).join('')}
        </table></div>`;
        const w = $('btMc'); if (w) multiHover(w, ok);
    }
    const hmMin = h => +h.slice(0, 2) * 60 + +h.slice(3, 5);
    function multiChart(ok) {
        if (!ok.length) return '<div class="text-xs text-gray-500">no data yet</div>';
        const W = 1000, H = 300, pl = 60, pr = 10, t0 = hmMin(ok[0].curve[0][0]), t1 = Math.max(...ok.map(r => hmMin(r.curve[r.curve.length - 1][0])), t0 + 1);
        const all = ok.flatMap(r => r.curve.map(c => c[1])).concat(0);
        let lo = Math.min(...all), hi = Math.max(...all); const m = (hi - lo || 1) * 0.08; lo -= m; hi += m;
        const x = h => pl + (W - pl - pr) * (hmMin(h) - t0) / (t1 - t0), y = v => 8 + (H - 30) * (1 - (v - lo) / (hi - lo));
        multiChart.g = { x, y, t0, t1, W, pl, pr };
        const lines = ok.map((r, k) => `<path d="${r.curve.map((c, i) => `${i ? 'L' : 'M'}${x(c[0]).toFixed(1)},${y(c[1]).toFixed(1)}`).join('')}" fill="none" stroke="${PAL[k % PAL.length]}" stroke-width="1.5" opacity=".9"/>`).join('');
        const ticks = [0, .25, .5, .75, 1].map(f => lo + (hi - lo) * f).map(v => `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".08"/><text x="2" y="${y(v) + 4}" font-size="11" fill="currentColor" opacity=".6">₹${Math.round(v).toLocaleString('en-IN')}</text>`).join('');
        const hrs = []; for (let h = Math.ceil(t0 / 60) * 60; h <= t1; h += 60) hrs.push(h);
        const xl = hrs.map(h => { const hh = `${String(h / 60).padStart(2, '0')}:00`; return `<text x="${x(hh)}" y="${H - 6}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${hh}</text>`; }).join('');
        const leg = ok.map((r, k) => `<span><i style="background:${PAL[k % PAL.length]}"></i>${r.day.slice(8, 10)}/${r.day.slice(5, 7)}</span>`).join('');
        return `<div class="lb-legend">${leg}</div><div class="lb-wrap" id="btMc"><svg viewBox="0 0 ${W} ${H}" class="lb-svg" preserveAspectRatio="none">${ticks}
            <line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" opacity=".45" stroke-dasharray="4 3"/>${lines}${xl}
            <line class="lb-guide" y1="4" y2="${H - 20}" stroke="currentColor" opacity=".35" style="display:none"/></svg><div class="lb-tip"></div></div>`;
    }
    function multiHover(wrap, ok) {
        const svg = wrap.querySelector('svg'), tip = wrap.querySelector('.lb-tip'), guide = svg.querySelector('.lb-guide'), g = multiChart.g;
        svg.addEventListener('mousemove', e => {
            const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * g.W;
            const mins = Math.round(g.t0 + (vx - g.pl) / (g.W - g.pl - g.pr) * (g.t1 - g.t0));
            const hh = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
            guide.setAttribute('x1', g.x(hh)); guide.setAttribute('x2', g.x(hh)); guide.style.display = '';
            tip.innerHTML = `<b>${hh}</b>` + ok.map((d, k) => { const c = [...d.curve].reverse().find(c => c[0] <= hh);
                return `<div><i style="background:${PAL[k % PAL.length]}"></i>${d.day.slice(8, 10)}/${d.day.slice(5, 7)}: <b>${c ? rs(c[1]) : '—'}</b></div>`; }).join('');
            tip.style.display = 'block';
            const px = (e.clientX - r.left);
            tip.style.left = Math.min(Math.max(px + 12, 0), r.width - tip.offsetWidth) + 'px'; tip.style.top = '24px';
        });
        svg.addEventListener('mouseleave', () => { tip.style.display = 'none'; guide.style.display = 'none'; });
    }

    function picker() {
        document.getElementById('btPickPop')?.remove();
        const pop = document.createElement('div');
        pop.id = 'btPickPop'; pop.className = 'st-pop';
        let tab = 'down';
        const all = Object.entries(pool()).map(([k, st], i) => ({ k, st, rank: i + 1 }));
        const col = (title, cls, dirs, t) => `<div class="st-pcol" data-col="${t}"><div class="st-pcol-h ${cls}" data-tab="${t}">${title}</div>${
            all.filter(x => dirs.includes(x.st.dir)).map(({ k, st, rank }) => `
            <div class="st-prow st-${st.dir} sc-prow${k === B.key ? ' sc-on' : ''}" data-k="${k}" role="button">
                <div class="st-prow-top"><span class="st-rank">#${rank}</span><span class="st-pname">${esc(st.name)}</span>${k === B.key ? '<span class="sc-sel">✓ Selected</span>' : ''}</div>
                <div class="st-tag">${esc(st.tag)} · ${esc(st.cat)}</div><div class="st-sub">${esc(st.sub)}</div></div>`).join('')}</div>`;
        const draw = () => { pop.innerHTML = `<div class="st-pool" role="dialog">
            <div class="st-pool-h"><b>Choose a strategy to backtest</b><span>${all.length} strategies</span><button class="st-mbtn st-mx" data-x="1">Close</button></div>
            <div class="st-mtabs">${[['down', '▼ Bearish', 'st-dir-down'], ['flat', '◆ Neutral', 'st-dir-flat'], ['up', '▲ Bullish', 'st-dir-up']]
                .map(([d, l, c]) => `<div class="st-pcol-h ${c}${tab === d ? ' on' : ''}" data-tab="${d}">${l}</div>`).join('')}</div>
            <div class="st-pcols" data-tab="${tab}">${col('▼ Bearish', 'st-dir-down', ['down'], 'down')}${col('◆ Neutral', 'st-dir-flat', ['flat', 'move'], 'flat')}${col('▲ Bullish', 'st-dir-up', ['up'], 'up')}</div></div>`; };
        draw();
        pop.addEventListener('click', e => {
            const h = e.target.closest('.st-pcol-h'); if (h) { tab = h.dataset.tab; draw(); return; }
            const b = e.target.closest('button'); if (e.target === pop || (b && b.dataset.x)) return pop.remove();
            const row = e.target.closest('.sc-prow'); if (row) { B.key = row.dataset.k; B.params = {}; pop.remove(); params(); }
        });
        document.body.appendChild(pop);
    }

    window.initBacktest = shell;
})();
