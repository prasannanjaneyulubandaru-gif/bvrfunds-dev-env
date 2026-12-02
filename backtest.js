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
        </div>
        <div id="btOut"></div>`;
        $('btIdx').onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$('btIdx').children].forEach(x => x.classList.toggle('on', x === b)); B.index = b.dataset.v; B.params = {}; params(); expiries(); };
        $('btStrat').onclick = picker;
        $('btResolve').onclick = resolve;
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
            <small>${l.expiry}</small>
            ${l.type !== 'FUT' ? `<span class="tp-stepper"><button onclick="btShift(${j},-1)">◂</button><button onclick="btShift(${j},1)">▸</button></span>` : ''}
            <input type="number" min="1" value="${l.lots}" style="width:52px" onchange="btLots(${j}, this.value)"> lot
            <button class="sc-x" onclick="btDrop(${j})">✕</button></div>`).join('')}</div>
            <div class="sc-row"><button id="btGo" class="sc-go" style="width:auto;margin:0 0 0 auto;padding:8px 24px">▶ Deploy at ${$('btTime').value} and load replay</button></div>`;
        $('btGo').onclick = load;
    }
    window.btShift = async (j, dir) => {
        const d = await call('lab/bt/shift', { index: B.index, leg: B.legs[j], dir });
        if (d.success) { B.legs[j] = d.leg; legsUi(); }
    };
    window.btLots = (j, v) => { B.legs[j].lots = Math.max(1, +v || 1); };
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
        <div class="lb-two">
            <div class="sc-card"><div class="sc-title">P&L over time</div>${line(path, '#14b8a6', i, v => '₹' + Math.round(v).toLocaleString('en-IN'), 200, true)}
                ${line(d.spot, '#64748b', i, v => v.toFixed(0), 90, false)}</div>
            <div class="sc-card"><div class="sc-title">Payoff at this moment</div>${payoff(i)}</div>
        </div>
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

    function payoff(i) {
        const d = B.data, t = d.times[i], S0 = d.spot[i], W = 1000, H = 260, pad = 56;
        const lo = S0 * 0.96, hi = S0 * 1.04, n = 80;
        const xs = Array.from({ length: n + 1 }, (_, k) => lo + (hi - lo) * k / n);
        const ivs = B.legs.map((l, j) => l.type === 'FUT' ? null : iv(l.type, S0, l.strike, years(t, l), d.prices[j][i]) || 0.15);
        const val = (S, atExpiry) => { let s = 0; B.legs.forEach((l, j) => {
            const ex = B.exits[j]; if (B.entryPx[j] == null) return;
            if (ex && i >= ex.i) { s += qty(l) * (ex.px - B.entryPx[j]); return; }
            const T = atExpiry ? 0 : years(t, l);
            s += qty(l) * (bs(l.type, S, l.strike, T, ivs[j]) - B.entryPx[j]); }); return s; };
        const now = xs.map(S => val(S, false)), exp = xs.map(S => val(S, true));
        const all = now.concat(exp); let a = Math.min(...all), b = Math.max(...all); const m = (b - a || 1) * 0.08; a -= m; b += m;
        const X = S => pad + (W - pad - 10) * (S - lo) / (hi - lo), Y = v => 10 + (H - 40) * (1 - (v - a) / (b - a));
        const p = arr => arr.map((v, k) => `${k ? 'L' : 'M'}${X(xs[k]).toFixed(1)},${Y(v).toFixed(1)}`).join('');
        const ticks = [a, (a + b) / 2, b].map(v => `<text x="2" y="${Y(v) + 4}" font-size="11" fill="currentColor" opacity=".55">₹${Math.round(v / 1000)}k</text>`).join('');
        const xt = [lo, S0, hi].map(S => `<text x="${X(S)}" y="${H - 8}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${S.toFixed(0)}</text>`).join('');
        return `<div class="lb-legend"><span><i style="background:#60a5fa"></i>now (IV of each leg at this minute)</span><span><i style="background:#14b8a6"></i>at expiry</span></div>
            <svg viewBox="0 0 ${W} ${H}" class="lb-svg">${ticks}${xt}
            <line x1="${pad}" x2="${W - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" opacity=".25"/>
            <line x1="${X(S0)}" x2="${X(S0)}" y1="6" y2="${H - 24}" stroke="#f59e0b" stroke-dasharray="4 3"/>
            <path d="${p(exp)}" fill="none" stroke="#14b8a6" stroke-width="2"/><path d="${p(now)}" fill="none" stroke="#60a5fa" stroke-width="2"/></svg>`;
    }

    // line chart with a cursor at the replay minute; hover shows the value
    function line(vals, color, i, fmt, H, main) {
        const W = 1000, pad = 60, ok = vals.filter(v => v != null);
        if (!ok.length) return '';
        let a = Math.min(...ok), b = Math.max(...ok); if (main) { a = Math.min(a, 0); b = Math.max(b, 0); } const m = (b - a || 1) * 0.08; a -= m; b += m;
        const X = k => pad + (W - pad - 10) * k / Math.max(1, vals.length - 1), Y = v => 6 + (H - 26) * (1 - (v - a) / (b - a));
        let dpath = '', pen = false; vals.forEach((v, k) => { if (v == null) { pen = false; return; } dpath += `${pen ? 'L' : 'M'}${X(k).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; });
        const t = B.data.times, breaks = t.map((x, k) => k && x.slice(0, 10) !== t[k - 1].slice(0, 10) ? k : null).filter(k => k != null);
        const id = 'btl' + Math.random().toString(36).slice(2, 7);
        (B.hov = B.hov || {})[id] = { X, n: vals.length, W, text: k => `<b>${t[k].replace('T', ' ')}</b><div>${fmt(vals[k] ?? 0)}</div>` };
        return `<div class="lb-wrap" id="${id}"><svg viewBox="0 0 ${W} ${H}" class="lb-svg" preserveAspectRatio="none">
            ${[a, b].map(v => `<text x="2" y="${Y(v) + 4}" font-size="11" fill="currentColor" opacity=".55">${fmt(v)}</text>`).join('')}
            ${main ? `<line x1="${pad}" x2="${W - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" opacity=".25"/>` : ''}
            ${breaks.map(k => `<line x1="${X(k)}" x2="${X(k)}" y1="4" y2="${H - 18}" stroke="#f59e0b" stroke-dasharray="3 3" opacity=".6"/>`).join('')}
            <path d="${dpath}" fill="none" stroke="${color}" stroke-width="1.6" opacity=".9"/>
            <line x1="${X(i)}" x2="${X(i)}" y1="4" y2="${H - 18}" stroke="#f8fafc" stroke-width="1.5"/>
            <line class="lb-guide" y1="4" y2="${H - 18}" stroke="currentColor" opacity=".35" style="display:none"/></svg><div class="lb-tip"></div></div>`;
    }
    function hoverLine() {
        Object.entries(B.hov || {}).forEach(([id, h]) => {
            const wrap = $(id); if (!wrap) { delete B.hov[id]; return; }
            const svg = wrap.querySelector('svg'), tip = wrap.querySelector('.lb-tip'), g = svg.querySelector('.lb-guide');
            svg.onmousemove = e => { const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * h.W;
                let k = 0, bd = 1e9; for (let q = 0; q < h.n; q += Math.max(1, Math.floor(h.n / 400))) { const dd = Math.abs(h.X(q) - vx); if (dd < bd) { bd = dd; k = q; } }
                g.setAttribute('x1', h.X(k)); g.setAttribute('x2', h.X(k)); g.style.display = '';
                tip.innerHTML = h.text(k); tip.style.display = 'block'; tip.style.left = Math.min(h.X(k) / h.W * r.width + 12, r.width - tip.offsetWidth) + 'px'; tip.style.top = '8px'; };
            svg.onmouseleave = () => { tip.style.display = 'none'; g.style.display = 'none'; };
            svg.onclick = e => { const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * h.W;
                let k = 0, bd = 1e9; for (let q = 0; q < h.n; q++) { const dd = Math.abs(h.X(q) - vx); if (dd < bd) { bd = dd; k = q; } } B.i = k; render(); };
        });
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
