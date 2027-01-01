// Option Lab → Backtest: deploy a strategy at a past moment (expiry + date + time), then replay it
// minute by minute with steps of 1 / 5 / 10 / 15 / 60 minutes. Never places orders.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const $ = id => document.getElementById(id);
    const call = (path, body) => fetch(`${API}/api/${path}`, { method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') }, body: body ? JSON.stringify(body) : undefined }).then(r => r.json());
    const STEP = { NIFTY: 50, BANKNIFTY: 100, SENSEX: 100, BANKEX: 100 };
    // distances kept per underlying (never carried from one underlying to another)
    const BP = () => ((B.pmap = B.pmap || {})[B.index] = B.pmap[B.index] || {});
    const DEFP = { NIFTY: { wing: 200, hedge: 500, in: 50, out: 100 }, BANKNIFTY: { wing: 500, hedge: 2500, in: 100, out: 200 }, SENSEX: { wing: 600, hedge: 2500, in: 100, out: 300 }, BANKEX: { wing: 500, hedge: 2500, in: 100, out: 200 } };
    Object.values(DEFP).forEach(d => { d.rbuy = 0; d.rsell = d.in * 4; });   // rockets: buy at ATM, sell 4 ITM steps
    const LBL = { wing: 'Wings ±', hedge: 'Hedge +', in: 'ITM', out: 'OTM', rbuy: 'Buy OTM', rsell: 'Sell ITM' };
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
    // ✂️ partial exits: B.exits[j] = [{ i, px, lots }] — each closes `lots` at `px` from minute i on
    const exOf = j => Array.isArray(B.exits[j]) ? B.exits[j] : [];
    const remLots = (j, i) => (B.legs[j].addAt != null && i < B.legs[j].addAt) ? 0 : B.legs[j].lots - exOf(j).filter(e => i >= e.i).reduce((a, e) => a + e.lots, 0);
    function legPnl(j, i) {
        const l = B.legs[j], e0 = B.entryPx[j], live = B.data.prices[j][i]; if (e0 == null) return null;
        if (l.addAt != null && i < l.addAt) return 0;          // ➕ added later in the replay: nothing before that minute
        const per = (l.side === 'BUY' ? 1 : -1) * l.lot_size, done = exOf(j).filter(e => i >= e.i), rem = remLots(j, i);
        if (rem > 0 && live == null) return null;
        return per * (done.reduce((a, e) => a + e.lots * (e.px - e0), 0) + (rem > 0 ? rem * (live - e0) : 0));
    }

    function shell(box) {
        if (box.dataset.built) return;
        box.dataset.built = '1';
        const d = new Date(); const today = d.toISOString().slice(0, 10);
        box.innerHTML = `
        <div class="sc-card sc-mt">
            <div class="sc-row">
                <div class="sc-seg" id="btIdx"><button class="on" data-v="NIFTY">NIFTY</button><button data-v="BANKNIFTY">BANKNIFTY</button><button data-v="SENSEX">SENSEX</button></div>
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
            [...$('btIdx').children].forEach(x => x.classList.toggle('on', x === b)); B.index = b.dataset.v; params(); expiries(); };
        window.bvrStockSel && window.bvrStockSel('btIdx', (v, g) => { STEP[v] = g; DEFP[v] = { in: g, out: 2 * g, wing: 4 * g, hedge: 8 * g, rbuy: 0, rsell: 4 * g };
            B.index = v; params(); expiries(); });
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
        $('btParams').innerHTML = uses.map(f => `<label>${LBL[f]}</label><input type="number" step="${STEP[B.index]}" value="${BP()[f] ?? DEFP[B.index][f]}" data-f="${f}" style="width:80px">`).join('');
        $('btParams').querySelectorAll('input').forEach(i => i.onchange = () => { BP()[i.dataset.f] = Math.round(+i.value / STEP[B.index]) * STEP[B.index] || +i.value; });
    }
    function relLegs() {
        const st = pool()[B.key];
        const p = Object.assign({}, DEFP[B.index], BP(), { sk: 'R500' });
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
            B.data = d; B.i = 0; B.exits = {}; B.ovF = null; B.sel = null;   // chart range follows each new deploy (entry day → end)
            // entry price = first available price of each leg
            B.entryPx = d.prices.map(p => p.find(v => v != null));
            render();
        } catch (e) { $('btOut').innerHTML = `<div class="sc-card sc-mt text-red-400 text-sm">${esc(e.message)}</div>`; }
    }

    function pnlAt(i, typ) {
        let t = 0;
        B.legs.forEach((l, j) => {
            if (typ && l.type !== typ) return;
            const v = legPnl(j, i); if (v != null) t += v;
        });
        return t;
    }

    // 📐 at expiry from minute i: locked P&L of exited lots + intrinsic value of the lots still open
    function atExpiry(i) {
        const S0 = B.data.spot[i], lo = S0 * 0.92, hi = S0 * 1.08, N = 400;
        // a future outlives the options: at the options' expiry it still trades above the index by the carry left
        const ms = e => new Date(e + 'T15:30:00+05:30').getTime(), now = new Date(B.data.times[i] + ':00+05:30').getTime();
        const optE = Math.min(...B.legs.filter(l => l.type !== 'FUT').map(l => ms(l.expiry)));
        const basis = j => { const l = B.legs[j]; if (l.type !== 'FUT' || !isFinite(optE)) return 0;
            // fixed from the leg's entry minute so the max loss doesn't wobble with the futures premium each minute
            const k = l.addAt != null ? l.addAt : B.data.prices[j].findIndex(v => v != null), f = B.data.prices[j][k], sp = B.data.spot[k];
            if (k < 0 || f == null || sp == null) return 0;
            const t0 = new Date(B.data.times[k] + ':00+05:30').getTime(), fe = ms(l.expiry);
            return fe <= t0 ? 0 : (f - sp) * Math.max(0, Math.min(1, (fe - optE) / (fe - t0))); };
        const bs0 = B.legs.map((_, j) => basis(j));
        const f = S => B.legs.reduce((a, l, j) => {
            const e0 = B.entryPx[j]; if (e0 == null) return a;
            const per = (l.side === 'BUY' ? 1 : -1) * l.lot_size, rem = remLots(j, i);
            const locked = exOf(j).filter(e => i >= e.i).reduce((x, e) => x + e.lots * (e.px - e0), 0);
            const v = l.type === 'FUT' ? S + bs0[j] : l.type === 'CE' ? Math.max(0, S - l.strike) : Math.max(0, l.strike - S);
            return a + per * (locked + rem * (v - e0));
        }, 0);
        const xs = Array.from({ length: N + 1 }, (_, k) => lo + (hi - lo) * k / N), ys = xs.map(f);
        const be = []; for (let k = 1; k <= N; k++) if ((ys[k - 1] < 0) !== (ys[k] < 0)) be.push(Math.round(xs[k]));
        const up = ys[N] - ys[N - 1] > 1e-6, dn = ys[0] - ys[1] > 1e-6;
        return { max: up || dn ? null : Math.max(...ys), min: Math.min(...ys), be };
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
        ${(() => { const X = atExpiry(i); return `<div class="lb-cards sc-mt" style="grid-template-columns:repeat(3,1fr)">
            <div class="sc-card"><div class="lb-k">Max profit at expiry</div><div class="lb-v">${X.max == null ? '<b class="text-green-400">Unlimited</b>' : rs(X.max)}</div><div class="lb-s">from this minute, with the exits so far</div></div>
            <div class="sc-card"><div class="lb-k">Max loss at expiry</div><div class="lb-v">${rs(X.min)}</div><div class="lb-s">within ±8% of ${B.index} now</div></div>
            <div class="sc-card"><div class="lb-k">Breakeven (expiry)</div><div class="lb-v" style="font-size:16px">${X.be.length ? X.be.join(' · ') : '—'}</div><div class="lb-s">${B.index} now ${f2(S)}</div></div></div>`; })()}
        <div class="sc-card sc-mt"><div class="lb-fbar"><div class="sc-title" style="margin:0">P&L vs NIFTY move <span class="text-xs text-gray-400 font-normal">hover for prices · click to jump</span></div>${ovFilters()}</div>
            ${overlay(path, i)}</div>
        <div class="sc-card sc-mt"><table class="lb-t"><tr><th>Leg</th><th>Side</th><th>Qty</th><th>Entry</th><th>Now</th><th>IV</th><th>P&L</th><th></th></tr>${
            B.legs.map((l, j) => { const live = d.prices[j][i], rem = remLots(j, i), done = exOf(j).filter(e => i >= e.i);
                const per = (l.side === 'BUY' ? 1 : -1) * l.lot_size, e0 = B.entryPx[j], lp = rem > 0 && live != null && e0 != null ? per * rem * (live - e0) : (rem > 0 ? null : 0);
                const v = l.type === 'FUT' ? null : iv(l.type, S, l.strike, years(t, l), live);
                const tag = l.addAt != null ? ` <span class="sim-tag">➕ added @ ${d.times[l.addAt].slice(11)}</span>${j === B.legs.length - 1 ? ` <button class="sim-link" onclick="btUnadd()">Remove</button>` : ''}` : '';
                return (rem <= 0 && done.length ? '' : `<tr><td>${esc(l.symbol)}${l.addAt != null ? ` <span class="sim-tag">➕ added @ ${d.times[l.addAt].slice(11)}</span>${j === B.legs.length - 1 ? ` <button class="sim-link" onclick="btUnadd()">Remove</button>` : ''}` : ''}</td><td class="${l.side === 'BUY' ? 'text-green-400' : 'text-red-400'}">${l.side}</td><td>${rem}×${l.lot_size}</td>
                    <td>${f2(B.entryPx[j])}</td><td>${f2(live)}</td><td>${v ? (v * 100).toFixed(1) + '%' : '—'}</td>
                    <td>${lp != null ? rs(lp) : '—'}</td>
                    <td>${rem > 0 && live != null ? `<span style="white-space:nowrap"><input id="btXl${j}" type="number" min="1" max="${rem}" value="${rem}" style="width:52px" title="lots to exit"> lots @
                        <input id="btXp${j}" type="number" step="0.05" value="${live.toFixed(2)}" style="width:92px" title="exit price (default: this minute's price)">
                        <button class="sim-exit" onclick="btExit(${j})">Exit here</button></span>` : rem <= 0 ? '<span class="text-xs text-gray-500">all exited</span>' : ''}</td></tr>`)
                    + done.map((e, q) => `<tr style="background:rgba(166,124,0,.06)"><td>${esc(l.symbol)}${q === 0 && rem <= 0 ? tag : ''}</td><td class="${l.side === 'BUY' ? 'text-green-400' : 'text-red-400'}">${l.side}</td><td>${e.lots}×${l.lot_size}</td>
                        <td>${f2(e0)}</td><td>${f2(e.px)}</td><td>—</td><td>${e0 != null ? rs(per * e.lots * (e.px - e0)) : '—'}</td>
                        <td><span class="sim-tag sim-tag-x">EXITED @ ${f2(e.px)} · ${d.times[e.i].slice(11)}</span> <button class="sim-link" onclick="btUnexit(${j},${exOf(j).indexOf(e)})">Undo</button></td></tr>`).join(''); }).join('')}</table>
            <div class="sc-row mt-1" style="gap:6px;flex-wrap:wrap"><button class="sim-exit" style="color:var(--primary);border-color:var(--primary)" onclick="btChain()">➕ Add a leg at this minute</button>
                <label>lots</label><input id="btAl" type="number" min="1" value="${B.addLots || 1}" style="width:56px" onchange="B.addLots=+this.value||1"><span id="btAm" class="text-xs"></span></div>
            <div id="btChainBox">${B.chain && B.chain.i === i ? chainHtml() : ''}</div>
            <div class="lb-s mt-1">"Exit here" closes the lots you set at the price you set (default: all that's left, at this minute's price); stepping on keeps their P&L fixed. Undo removes one exit.</div></div>`;
        hoverLine();
    }
    window.btStep = n => { B.i = Math.max(0, Math.min(B.data.times.length - 1, B.i + n)); render(); };
    window.btJump = v => { B.i = +v; render(); };
    window.btExit = j => {
        const rem = remLots(j, B.i), n = Math.round(+($('btXl' + j) || {}).value || rem), px = +($('btXp' + j) || {}).value || B.data.prices[j][B.i];
        if (!(n >= 1 && n <= rem) || !(px > 0)) return alert(`Lots must be 1–${rem}, price above 0`);
        B.exits[j] = exOf(j).concat([{ i: B.i, px, lots: n }]); render(); };
    // ➕ option chain at the replay minute: CE · strike · PE with B / S, like Simulate's "Add a leg"
    const STP = { NIFTY: 50, BANKNIFTY: 100, SENSEX: 100, BANKEX: 100 };
    function chainHtml() {
        const C = B.chain, f = v => v == null ? '—' : (+v).toFixed(2), bs = (q, t) => `<button class="sim-ab sim-ab-b" onclick="btPick(${q},'${t}','BUY')">B</button><button class="sim-ab sim-ab-s" onclick="btPick(${q},'${t}','SELL')">S</button>`;
        return `<div class="sim-add-wrap sc-mt" style="max-height:360px;overflow:auto"><table class="sim-add-t" style="width:100%"><thead><tr><th>CE @ ${B.data.times[C.i].slice(11)}</th><th></th><th>Strike</th><th></th><th>PE @ ${B.data.times[C.i].slice(11)}</th></tr></thead><tbody>${
            C.rows.map((r, q) => `<tr class="${r.k === C.atm ? 'sim-add-atm' : ''}"${r.k === C.atm ? ' style="background:var(--surface-2,#eef2f7)"' : ''}><td><b>${f(r.ce && r.ce.price)}</b></td><td>${r.ce ? bs(q, 'ce') : ''}</td>
                <td class="sim-add-k"><b>${r.k}</b>${r.k === C.atm ? ' <span class="sim-sub">ATM</span>' : ''}</td><td>${r.pe ? bs(q, 'pe') : ''}</td><td><b>${f(r.pe && r.pe.price)}</b></td></tr>`).join('')}</tbody></table></div>`;
    }
    window.btChain = async () => {
        const d = B.data, i = B.i, at = d.times[i], m = $('btAm'), S = STP[B.index] || 50;
        const exp = (B.legs.find(l => l.type !== 'FUT') || B.legs[0]).expiry, key = exp + '|' + at;
        B.chainC = B.chainC || {};
        if (B.chainC[key]) { B.chain = Object.assign({}, B.chainC[key], { i }); render(); return; }   // same minute and expiry: no reload
        m.textContent = 'loading the chain at this minute (about 10 s)…';
        try {
            const legs = []; for (let n = -5; n <= 5; n++) { legs.push(['BUY', 'CE', n * S, 1, '']); legs.push(['BUY', 'PE', n * S, 1, '']); }
            const r = await call('lab/bt/resolve', { index: B.index, expiry: exp, at, legs });
            if (!r.success) throw new Error(r.error);
            const rows = []; for (let q = 0; q < r.legs.length; q += 2) rows.push({ k: +r.legs[q].strike, ce: r.legs[q], pe: r.legs[q + 1] });
            B.chain = { i, atm: +r.atm, rows }; B.chainC[key] = B.chain; m.textContent = ''; render();
            const w = document.querySelector('#btChainBox .sim-add-wrap'), a = document.querySelector('#btChainBox .sim-add-atm');
            if (w && a) w.scrollTop += a.getBoundingClientRect().top - w.getBoundingClientRect().top - (w.clientHeight - a.offsetHeight) / 2;
        } catch (e) { m.innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    window.btPick = (q, t, side) => { const r = B.chain.rows[q], leg = Object.assign({}, r[t], { side, lots: Math.max(1, B.addLots || +($('btAl') || {}).value || 1) }); btAdd(leg); };
    window.btAdd = async leg0 => {             // ➕ a new leg priced at the replay minute, its P&L counted from there on
        const d = B.data, i = B.i, m = $('btAm');
        m.textContent = 'loading its minutes…';
        try {
            let leg = leg0;
            const dd = await call('lab/bt/data', { index: B.index, at: B.entry.at, legs: [leg] });
            if (!dd.success) throw new Error(dd.error);
            const map = {}; dd.times.forEach((t, q) => { map[t] = dd.prices[0][q]; });
            let last = null; const arr = d.times.map(t => { if (map[t] != null) last = map[t]; return last; });
            if (arr[i] == null) throw new Error('no price for that contract at this minute');
            delete leg.price; leg.addAt = i; B.legs.push(leg); d.prices.push(arr); B.entryPx.push(arr[i]); B.exits[B.legs.length - 1] = [];
            render();
        } catch (e) { m.innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    window.btUnadd = () => { const j = B.legs.length - 1; if (B.legs[j].addAt == null) return; B.legs.pop(); B.data.prices.pop(); B.entryPx.pop(); delete B.exits[j]; render(); };
    window.btUnexit = (j, k) => { const a = exOf(j).slice(); a.splice(k, 1); B.exits[j] = a; render(); };

    function greeks(i) {
        const d = B.data, t = d.times[i], S = d.spot[i];
        let de = 0, th = 0, ve = 0;
        B.legs.forEach((l, j) => {
            const rem = remLots(j, i); if (rem <= 0) return;
            const q = qty(l) * rem / l.lots;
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
    // date range + interval for the overlay chart (defaults: whole replay, every minute)
    function ovDays() { return [...new Set(B.data.times.map(x => x.slice(0, 10)))]; }
    function ovF() {
        const ds = ovDays(), F = B.ovF = B.ovF || {};
        if (!ds.includes(F.from)) F.from = ds[0];
        if (!ds.includes(F.to)) F.to = ds[ds.length - 1];
        if (F.from > F.to) [F.from, F.to] = [F.to, F.from];
        F.iv = F.iv || 1; return F;
    }
    function ovFilters() {
        const ds = ovDays(), F = ovF();
        return `<label>From <input type="date" value="${F.from}" min="${ds[0]}" max="${ds[ds.length - 1]}" onchange="btOvF('from', this.value)"></label>
            <label>To <input type="date" value="${F.to}" min="${ds[0]}" max="${ds[ds.length - 1]}" onchange="btOvF('to', this.value)"></label>
            <select onchange="btOvF('iv', +this.value)">${[[1, '1 min'], [5, '5 min'], [10, '10 min'], [15, '15 min'], [60, '1 hour']].map(([v, l]) => `<option value="${v}"${v === F.iv ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    }
    window.btOvF = (k, v) => { ovF()[k] = v; render(); };
    function overlay(path, i) {
        const has = typ => B.legs.some(l => l.type === typ);
        const ce = has('CE') ? B.data.times.map((_, k) => pnlAt(k, 'CE')) : null, pe = has('PE') ? B.data.times.map((_, k) => pnlAt(k, 'PE')) : null;
        const d = B.data, W = 1000, H = 400, padL = 76, padR = 64, base = d.spot[0], F = ovF();
        const mv = d.spot.map(v => v == null ? null : v - base);
        const hi = [], lo = []; let h = 0, l = 0;
        mv.forEach(v => { if (v != null) { h = Math.max(h, v); l = Math.min(l, v); } hi.push(h); lo.push(l); });
        const t = d.times, mins = x => +x.slice(11, 13) * 60 + +x.slice(14, 16) - 555;
        const vis = t.map((x, k) => k).filter(k => { const day = t[k].slice(0, 10); if (day < F.from || day > F.to) return false;
            return k === 0 || k === i || mins(t[k]) % F.iv === 0 || !t[k + 1] || t[k + 1].slice(0, 10) !== day; });
        if (!vis.length) return '<div class="text-xs text-gray-500">no data in this range</div>';
        const pos = {}; vis.forEach((k, q) => { pos[k] = q; });
        const n = vis.length, X = k => padL + (W - padL - padR) * (pos[k] ?? 0) / Math.max(1, n - 1);
        const rng = arr => { const ok = vis.map(k => arr[k]).filter(v => v != null); let a = Math.min(...ok), b = Math.max(...ok);
            const m = (b - a || 1) * 0.08; return [a - m, b + m]; };
        const pr0 = [path, ce, pe].filter(Boolean).map(rng), [pa, pb] = [Math.min(...pr0.map(r => r[0])), Math.max(...pr0.map(r => r[1]))], nb0 = rng(mv), [na, nb] = [Math.min(nb0[0], ...vis.map(k => lo[k])), Math.max(nb0[1], ...vis.map(k => hi[k]))];
        const top = 10, bot = H - 30;
        const YP = v => top + (bot - top) * (1 - (v - pa) / (pb - pa)), YN = v => top + (bot - top) * (1 - (v - na) / (nb - na));
        // draw only the visible indices between two raw indices (inclusive)
        const pathOf = (arr, Y, from, to) => { let s = '', pen = false; for (const k of vis) { if (k < from || k > to) continue; const v = arr[k];
            if (v == null) { pen = false; continue; } s += `${pen ? 'L' : 'M'}${X(k).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; } return s; };
        const breaks = vis.filter((k, q) => q && t[k].slice(0, 10) !== t[vis[q - 1]].slice(0, 10));
        const starts = [vis[0], ...breaks];
        const days = starts.map((k, q) => { const e = q + 1 < starts.length ? vis[pos[starts[q + 1]] - 1] : vis[n - 1];
            return `<text x="${(X(k) + X(e)) / 2}" y="${H - 8}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${new Date(t[k].slice(0, 10)).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}</text>`; }).join('');
        const rupee = v => '₹' + Math.round(v).toLocaleString('en-IN');
        const pts = v => (v > 0 ? '+' : '') + Math.round(v);
        const lt = [pa, (pa + pb) / 2, pb].map(v => `<text x="2" y="${YP(v) + 4}" font-size="11" fill="#14b8a6">${rupee(v)}</text>`).join('');
        const rt = [na, (na + nb) / 2, nb].map(v => `<text x="${W - 2}" y="${YN(v) + 4}" font-size="11" text-anchor="end" fill="#f59e0b">${pts(v)}</text>`).join('');
        const id = 'btov', inView = pos[i] != null;
        (B.hov = B.hov || {})[id] = { X: q => X(vis[q]), n, W, idx: vis, text: q => { const k = vis[q]; return tipAt(k) +
            (ce || pe ? `<div>${ce ? `CE <b>${rupee(ce[k])}</b>` : ''}${ce && pe ? ' · ' : ''}${pe ? `PE <b>${rupee(pe[k])}</b>` : ''}</div>` : '') +
            `<div style="margin-top:4px;opacity:.85">NIFTY move <b>${pts(mv[k] ?? 0)}</b> · max up <b>${pts(hi[k])}</b> · max down <b>${pts(lo[k])}</b></div>`; } };
        return `<div class="lb-legend"><span><i style="background:var(--k-14b8a6, #14b8a6)"></i>Net P&L (left, ₹)</span>${ce ? '<span><i style="background:#22d3ee"></i>CE P&L</span>' : ''}${pe ? '<span><i style="background:#f472b6"></i>PE P&L</span>' : ''}<span><i style="background:#f59e0b"></i>${B.index} move since entry (right, pts)</span>
                <span><i style="background:#f59e0b;opacity:.35"></i>highest / lowest move so far</span>
                <span style="margin-left:auto">At cursor: max up <b class="text-green-400">${pts(hi[i])}</b> · max down <b class="text-red-400">${pts(lo[i])}</b> · now <b>${pts(mv[i] ?? 0)}</b></span></div>
            <div class="lb-wrap" id="${id}"><svg viewBox="0 0 ${W} ${H}" class="lb-svg" preserveAspectRatio="none">${lt}${rt}
            ${pa < 0 && pb > 0 ? `<line x1="${padL}" x2="${W - padR}" y1="${YP(0)}" y2="${YP(0)}" stroke="#14b8a6" opacity=".35"/>` : ''}
            ${na < 0 && nb > 0 ? `<line x1="${padL}" x2="${W - padR}" y1="${YN(0)}" y2="${YN(0)}" stroke="#f59e0b" stroke-dasharray="2 4" opacity=".4"/>` : ''}
            ${breaks.map(k => `<line x1="${X(k)}" x2="${X(k)}" y1="${top}" y2="${bot}" stroke="currentColor" stroke-dasharray="3 3" opacity=".25"/>`).join('')}
            <path d="${pathOf(hi, YN, 0, i)}" fill="none" stroke="#f59e0b" stroke-width="1" stroke-dasharray="4 3" opacity=".55"/>
            <path d="${pathOf(lo, YN, 0, i)}" fill="none" stroke="#f59e0b" stroke-width="1" stroke-dasharray="4 3" opacity=".55"/>
            <path d="${pathOf(mv, YN, i, Infinity)}" fill="none" stroke="#f59e0b" stroke-width="1.2" opacity=".2"/>
            <path d="${pathOf(path, YP, i, Infinity)}" fill="none" stroke="#14b8a6" stroke-width="1.2" opacity=".2"/>
            <path d="${pathOf(mv, YN, 0, i)}" fill="none" stroke="#f59e0b" stroke-width="1.6"/>
            ${ce ? `<path d="${pathOf(ce, YP, i, Infinity)}" fill="none" stroke="#22d3ee" stroke-width="1" opacity=".2"/><path d="${pathOf(ce, YP, 0, i)}" fill="none" stroke="#22d3ee" stroke-width="1.3"/>` : ''}
            ${pe ? `<path d="${pathOf(pe, YP, i, Infinity)}" fill="none" stroke="#f472b6" stroke-width="1" opacity=".2"/><path d="${pathOf(pe, YP, 0, i)}" fill="none" stroke="#f472b6" stroke-width="1.3"/>` : ''}
            <path d="${pathOf(path, YP, 0, i)}" fill="none" stroke="#14b8a6" stroke-width="2.2"/>
            ${inView ? `<line x1="${X(i)}" x2="${X(i)}" y1="${top}" y2="${bot}" stroke="#f8fafc" stroke-width="1.5"/>
            <circle cx="${X(i)}" cy="${YP(path[i])}" r="4" fill="#14b8a6"/><circle cx="${X(i)}" cy="${YN(mv[i] ?? 0)}" r="4" fill="#f59e0b"/>` : ''}
            ${B.sel && pos[B.sel.a] != null && pos[B.sel.b] != null ? `<rect x="${X(B.sel.a)}" y="${top}" width="${Math.max(1, X(B.sel.b) - X(B.sel.a))}" height="${bot - top}" fill="rgba(59,130,246,.12)" stroke="rgba(59,130,246,.6)"/>` : ''}
            <rect class="lb-drag" y="${top}" height="${bot - top}" fill="rgba(59,130,246,.12)" style="display:none"/>
            ${days}<line class="lb-guide" y1="${top}" y2="${bot}" stroke="currentColor" opacity=".35" style="display:none"/></svg><div class="lb-tip"></div></div>
            <div class="text-xs text-gray-500" style="margin-top:6px">${selTxt(path, ce, pe)}</div>`;
    }
    // 📏 drag-selected stretch: high / low / range of the index and each P&L line (minute closes)
    function selTxt(path, ce, pe) {
        if (!B.sel) return 'drag across the chart to see the high and low of that stretch · click (no drag) still jumps the replay';
        const d = B.data, { a, b } = B.sel, ks = []; for (let k = a; k <= b; k++) ks.push(k);
        const ext = (arr, money) => { const v = ks.map(k => [arr[k], k]).filter(x => x[0] != null); if (!v.length) return null;
            const mx = v.reduce((m, x) => x[0] > m[0] ? x : m), mn = v.reduce((m, x) => x[0] < m[0] ? x : m), tm = k => d.times[k].slice(5).replace('T', ' ');
            const f = n => money ? `${n < 0 ? '-' : '+'}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}` : f2(n);
            return `high <b>${f(mx[0])}</b> @ ${tm(mx[1])} · low <b>${f(mn[0])}</b> @ ${tm(mn[1])} · range <b>${money ? '₹' + Math.round(mx[0] - mn[0]).toLocaleString('en-IN') : (mx[0] - mn[0]).toFixed(2) + ' pts'}</b>`; };
        const rows = [[B.index, ext(d.spot, false)], ['Net P&amp;L', ext(path, true)], ['CE P&amp;L', ce && ext(ce, true)], ['PE P&amp;L', pe && ext(pe, true)]].filter(r => r[1]);
        return `<b>${d.times[a].slice(5).replace('T', ' ')} → ${d.times[b].slice(5).replace('T', ' ')}</b> (${ks.length} min, minute closes) <a href="#" onclick="event.preventDefault();btSel(null)">✕ clear</a>`
            + rows.map(([k, t]) => `<div><span style="display:inline-block;min-width:90px">${k}</span> ${t}</div>`).join('');
    }
    window.btSel = v => { B.sel = v; render(); };


    function hoverLine() {
        Object.entries(B.hov || {}).forEach(([id, h]) => {
            const wrap = $(id); if (!wrap) { delete B.hov[id]; return; }
            const svg = wrap.querySelector('svg'), tip = wrap.querySelector('.lb-tip'), g = svg.querySelector('.lb-guide');
            svg.onmousemove = e => { const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * h.W;
                let k = 0, bd = 1e9; for (let q = 0; q < h.n; q++) { const dd = Math.abs(h.X(q) - vx); if (dd < bd) { bd = dd; k = q; } }
                g.setAttribute('x1', h.X(k)); g.setAttribute('x2', h.X(k)); g.style.display = '';
                tip.innerHTML = h.text(k); tip.style.display = 'block'; tip.style.left = Math.min(h.X(k) / h.W * r.width + 12, r.width - tip.offsetWidth) + 'px'; tip.style.top = '8px'; };
            svg.onmouseleave = () => { tip.style.display = 'none'; g.style.display = 'none'; };
            const near = e => { const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * h.W;
                let k = 0, bd = 1e9; for (let q = 0; q < h.n; q++) { const dd = Math.abs(h.X(q) - vx); if (dd < bd) { bd = dd; k = q; } } return k; };
            const dr = svg.querySelector('.lb-drag');
            if (dr) {                          // main chart: drag to select a stretch
                svg.onmousedown = e => { h.d0 = near(e); e.preventDefault(); };
                svg.addEventListener('mousemove', e => { if (h.d0 == null) return; const q = near(e), x0 = h.X(Math.min(h.d0, q)), x1 = h.X(Math.max(h.d0, q));
                    dr.setAttribute('x', x0); dr.setAttribute('width', Math.max(1, x1 - x0)); dr.style.display = q === h.d0 ? 'none' : ''; });
                svg.onmouseup = e => { const q = near(e), q0 = h.d0; h.d0 = null;
                    if (q0 != null && q !== q0) { B.noClick = true; B.sel = { a: h.idx[Math.min(q0, q)], b: h.idx[Math.max(q0, q)] }; render(); } };
            }
            svg.onclick = e => { if (B.noClick) { B.noClick = false; return; } B.i = h.idx[near(e)]; render(); };
        });
    }

    function picker() {
        document.getElementById('btPickPop')?.remove();
        const pop = document.createElement('div');
        pop.id = 'btPickPop'; pop.className = 'st-pop';
        let tab = 'down';
        const P0 = pool(), TOP = ['spread_pair', 'bear_call', 'bull_put', 'ladder_pair', 'bear_put_ladder', 'bull_call_ladder', 'rocket_pair', 'put_rocket', 'call_rocket', 'rocket_pair_itm', 'put_rocket_itm', 'call_rocket_itm'];
        const all = [...TOP.filter(k => P0[k]), ...Object.keys(P0).filter(k => !TOP.includes(k))].map((k, i) => ({ k, st: P0[k], rank: i + 1 }));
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
            const row = e.target.closest('.sc-prow'); if (row) { B.key = row.dataset.k; B.pmap = {}; pop.remove(); params(); }
        });
        document.body.appendChild(pop);
    }

    window.initBacktest = shell;
})();
