// Simulate page — options strategy simulator (NIFTY / BANKNIFTY).
// Black-Scholes pricing in the browser; IV implied from each leg's live price.
// Read-only: never places orders.
(function () {
    // Slider fills: target is white at spot, green to the right (up), red to the left (down);
    // date fills green from today up to the chosen day.
    function _paintSliders() {
        const W = 'var(--sim-track, #e5e7eb)', G = getComputedStyle(document.documentElement).getPropertyValue('--th-profit').trim() || '#22c55e', R = '#ef4444';   // theme gain colour (Blue: blue, Iron Man: gold)
        const t = document.getElementById('simShift'), d = document.getElementById('simDays');
        if (t) {
            const min = +t.min, max = +t.max, v = +t.value;
            const pv = max > min ? 100 * (v - min) / (max - min) : 50, p0 = max > min ? 100 * (0 - min) / (max - min) : 50;
            const lo = Math.min(pv, p0), hi = Math.max(pv, p0), c = v > 0 ? G : v < 0 ? R : W;
            t.style.background = `linear-gradient(to right, ${W} 0%, ${W} ${lo}%, ${c} ${lo}%, ${c} ${hi}%, ${W} ${hi}%, ${W} 100%)`;
        }
        if (d) {
            const max = +d.max || 0, pv = max ? 100 * (+d.value) / max : 0;
            d.style.background = `linear-gradient(to right, ${G} 0%, ${G} ${pv}%, ${W} ${pv}%, ${W} 100%)`;
        }
    }
    document.addEventListener('input', e => { if (e.target && (e.target.id === 'simShift' || e.target.id === 'simDays')) _paintSliders(); });

    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const R = 0.065;                         // risk-free rate (approx. Indian T-bill)
    const RANGE = new Proxy({ NIFTY: 0.06, BANKNIFTY: 0.08, SENSEX: 0.06, BANKEX: 0.08, ALL: 0.06 }, { get: (o, k) => o[k] ?? 0.12 });   // stocks: ±12%
    // ALL = combined view: every index assumed to move by the SAME %. The x-axis is a synthetic
    // index at 100 (so x = 100 + % move); each leg is valued at its own index × x / 100.
    const isAll = () => S.und === 'ALL';
    const UNDS = ['NIFTY', 'BANKNIFTY', 'SENSEX'];
    const undsOn = () => [...new Set(S.legs.filter(l => l.on).map(l => l.underlying))];
    const fx = x => isAll() ? `${x >= 100 ? '+' : ''}${(x - 100).toFixed(2)}%` : (+x).toFixed(0);
    const fxLevels = x => undsOn().map(u => S.spots[u] ? `${u} ${(S.spots[u] * x / 100).toFixed(0)}` : '').filter(Boolean).join(' · ');
    const S = { und: 'NIFTY', legs: [], spots: { ALL: 100 }, shift: 0, days: 0, ivShift: 0, timer: null, chain: null, hover: null };
    const $ = id => document.getElementById(id);
    const uid = () => sessionStorage.getItem('user_id');
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const inr = (v, d = 0) => v == null || !isFinite(v) ? '—' : (v < 0 ? '-₹' : '₹') + Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: d });
    const pnlHtml = (v, d = 0) => `<span class="${v >= 0 ? 'sim-pos' : 'sim-neg'}">${v >= 0 ? '+' : ''}${inr(v, d)}</span>`;
    async function post(path, body) {
        const r = await fetch(`${API}/api/simulate/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() }, body: JSON.stringify(body) });
        const j = await r.json();
        if (!j.success) throw new Error(j.error || r.status);
        return j;
    }

    // ── Black-Scholes ────────────────────────────────────────────────
    const N = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2);
        const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
    const n = x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
    function bs(type, s, k, t, v) {
        if (t <= 1e-6 || v <= 0) {
            const iv = type === 'CE' ? Math.max(s - k, 0) : Math.max(k - s, 0);
            return { price: iv, delta: type === 'CE' ? (s > k ? 1 : 0) : (s < k ? -1 : 0), gamma: 0, theta: 0, vega: 0 };
        }
        const sq = Math.sqrt(t), d1 = (Math.log(s / k) + (R + v * v / 2) * t) / (v * sq), d2 = d1 - v * sq, df = Math.exp(-R * t);
        const call = type === 'CE';
        const price = call ? s * N(d1) - k * df * N(d2) : k * df * N(-d2) - s * N(-d1);
        const theta = (-(s * n(d1) * v) / (2 * sq) - (call ? 1 : -1) * R * k * df * N(call ? d2 : -d2)) / 365;
        return { price, delta: call ? N(d1) : N(d1) - 1, gamma: n(d1) / (s * v * sq), theta, vega: s * n(d1) * sq / 100 };
    }
    function impliedVol(type, s, k, t, px) {
        if (!(px > 0) || t <= 1e-6) return null;
        const intr = type === 'CE' ? Math.max(s - k * Math.exp(-R * t), 0) : Math.max(k * Math.exp(-R * t) - s, 0);
        if (px <= intr + 0.05) return null;
        let lo = 0.005, hi = 3;
        for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; (bs(type, s, k, t, m).price > px) ? hi = m : lo = m; }
        return (lo + hi) / 2;
    }
    const expiryMs = e => new Date(e + 'T15:30:00+05:30').getTime();
    // Futures: F = S·e^(carry·T). Carry is implied from the live futures price vs spot,
    // so the basis shrinks naturally towards expiry and moves with the spot slider.
    function futPx(l, s, t) { return s * Math.exp((l.carry ?? R) * t); }
    // Options are priced off the FUTURE (as Sensibull does): carry per underlying = ln(near future / spot) / T,
    // read live. It already holds dividends / cost of carry; BS then gets spot·e^((carry − R)·T) (= dividend yield R − carry).
    S.carry = {}; S.futSym = {};
    const cAdj = (u, t) => Math.exp(((S.carry[u] ?? R) - R) * t);
    async function loadCarry(u) {
        if (S.futSym[u] !== undefined) return; S.futSym[u] = null;
        try { const c = await post('strikes', { instrument: u }); const f = (c.futures || [])[0]; if (f) { S.futSym[u] = f; tickPrices(); } }
        catch (e) { /* keep spot-based */ }
    }
    const yearsTo = (e, atMs) => Math.max(0, (expiryMs(e) - atMs) / (365 * 86400000));

    // ── legs ─────────────────────────────────────────────────────────
    const shown = l => !(S.onlyOpen && l.kiteClosed);
    const active = () => S.legs.filter(l => l.on && shown(l) && (isAll() || l.underlying === S.und));
    const nearestExpiry = () => active().map(l => l.expiry).sort()[0];
    function fallbackIv(l) {
        const same = S.legs.filter(x => x.underlying === l.underlying && x.iv);
        return same.length ? same.reduce((a, x) => a + x.iv, 0) / same.length : (['BANKNIFTY', 'BANKEX'].includes(l.underlying) ? 0.14 : ['NIFTY', 'SENSEX'].includes(l.underlying) ? 0.12 : 0.25);
    }
    function refreshIv() {
        const now = Date.now();
        [...new Set(S.legs.map(l => l.underlying))].forEach(u => {
            const f = S.futSym[u], s = S.spots[u];
            if (f === undefined) { loadCarry(u); return; }
            if (f && f.ltp && s) { const t = yearsTo(f.expiry, now); if (t > 1e-4) S.carry[u] = Math.log(f.ltp / s) / t; }
        });
        S.legs.forEach(l => {
            const s = S.spots[l.underlying], t = yearsTo(l.expiry, now);
            if (!s || !l.ltp) return;
            if (l.option_type === 'FUT') { if (t > 1e-4) l.carry = Math.log(l.ltp / s) / t; return; }
            l.iv = impliedVol(l.option_type, s * cAdj(l.underlying, t), l.strike, t, l.ltp) || l.iv;
        });
        S.legs.forEach(l => { if (!l.iv && l.option_type !== 'FUT') l.ivEst = fallbackIv(l); });
    }
    const legIv = l => Math.max(0.01, (l.iv || l.ivEst || 0.12) + S.ivShift / 100);

    async function addSymbols(rows, source) {
        if (!rows.length) return 0;
        const q = await post('quote', { symbols: rows.map(r => r.symbol), underlyings: ['NIFTY', 'BANKNIFTY', 'SENSEX', 'BANKEX'] });
        Object.assign(S.spots, q.spots);
        let added = 0;
        rows.forEach(r => {
            const m = q.legs[r.symbol];
            // basket orders carry lots, not quantity → lots × lot size
            const qty = r.qty || (r.lots ? r.sign * r.lots * (m && m.lot_size || 0) : 0);
            if (!m || !qty) return;
            S.legs.push({ id: Math.random().toString(36).slice(2), symbol: r.symbol, ...m, qty,
                          entry: r.entry ?? m.ltp, source, on: true,
                          exitPx: r.exitPx ?? null, kiteClosed: !!r.kiteClosed });
            added++;
        });
        if (added) S.und = S.legs[S.legs.length - 1].underlying;
        if (added) refreshMargin();
        if (added && !rows.some(r => !r.kiteClosed)) S.und = S.legs[S.legs.length - 1].underlying;
        refreshIv();
        return added;
    }

    async function loadPositions(onlyOpen) {
        msg(onlyOpen ? 'Loading open positions…' : 'Loading today\'s positions…');
        try {
            const r = await fetch(`${API}/api/positions`, { headers: { 'X-User-ID': uid() } });
            const j = await r.json();
            const nfo = (j.positions || []).filter(p => /(CE|PE|FUT)$/.test(p.tradingsymbol) && ['NFO', 'BFO'].includes(p.exchange));
            const open = nfo.filter(p => p.quantity).map(p => ({ symbol: p.tradingsymbol, qty: p.quantity, entry: p.average_price }));
            // Closed today: shown as an already-exited leg so its booked P&L counts in every projection
            const closed = onlyOpen ? [] : nfo.filter(p => !p.quantity).map(p => {
                const q = p.day_buy_quantity || p.buy_quantity || p.day_sell_quantity || p.sell_quantity || 0;
                return q ? { symbol: p.tradingsymbol, qty: q, entry: (p.buy_value || 0) / q, exitPx: (p.sell_value || 0) / q, kiteClosed: true } : null;
            }).filter(Boolean);
            S.legs = S.legs.filter(l => l.source !== 'positions');
            const k = await addSymbols(open.concat(closed), 'positions');
            msg(k ? (onlyOpen ? `${open.length} open leg(s) loaded (at your Kite average)` : `${open.length} open + ${closed.length} closed-today leg(s) loaded`) : 'No F&O positions');
        } catch (e) { msg('Could not load positions: ' + e.message); }
        render();
    }
    async function loadBasket() {
        const orders = window.BasketManager ? window.BasketManager.getOrders() : [];
        const rows = orders.filter(o => /(CE|PE|FUT)$/.test(o.tradingsymbol || ''))
            .map(o => ({ symbol: o.tradingsymbol, sign: o.transaction_type === 'SELL' ? -1 : 1,
                         qty: o.quantity ? (o.transaction_type === 'SELL' ? -1 : 1) * o.quantity : 0, lots: +o.lots || 0 }));
        if (!rows.length) { msg('Basket is empty — add legs on the Option Chain page'); return; }
        try {
            S.legs = S.legs.filter(l => l.source !== 'basket');
            const k = await addSymbols(rows, 'basket');
            msg(`${k} basket leg(s) loaded at current prices`);
        } catch (e) { msg('Could not load basket: ' + e.message); }
        render();
    }
    async function refreshSpot() {
        try { const q = await post('quote', { symbols: [], underlyings: isAll() ? UNDS : [S.und] }); Object.assign(S.spots, q.spots); } catch (e) { /* keep */ }
        S.spots.ALL = 100;
    }
    // Funds needed to deploy these legs (same Kite basket-margin check as the Option Chain page)
    let _mTimer = null;
    function refreshMargin() {
        clearTimeout(_mTimer);
        _mTimer = setTimeout(async () => {
            const legs = active().filter(l => l.exitPx == null);
            if (!legs.length) { S.margin = null; S.marginErr = 'none'; render(); return; }
            const orders = [...legs].sort((a, b) => b.qty - a.qty)      // buys first → hedge benefit
                .map(l => ({ exchange: window.segOf(l.symbol), tradingsymbol: l.symbol, transaction_type: l.qty > 0 ? 'BUY' : 'SELL',
                             lots: Math.abs(l.qty) / (l.lot_size || 1), product: 'NRML', order_type: 'MARKET' }));
            try {
                const r = await fetch(`${API}/api/strategy/check-basket-margin`, { method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() }, body: JSON.stringify({ orders }) });
                const j = await r.json();
                S.margin = j.success ? j.total_required : null; S.marginErr = !j.success;
            } catch (e) { S.margin = null; S.marginErr = true; }
            render();
        }, 600);
    }
    async function tickPrices() {
        if (!S.legs.length || !visible() || S.exiting) return;
        try {
            const fs = Object.values(S.futSym).filter(Boolean);
            const q = await post('quote', { symbols: [...new Set(S.legs.map(l => l.symbol).concat(fs.map(f => f.symbol)))], underlyings: isAll() ? UNDS : [S.und] });
            Object.assign(S.spots, q.spots); S.spots.ALL = 100;
            fs.forEach(f => { const m = q.legs[f.symbol]; if (m && m.ltp != null) f.ltp = m.ltp; });
            S.legs.forEach(l => { const m = q.legs[l.symbol]; if (m && m.ltp != null) l.ltp = m.ltp; });
            refreshIv();
            render();
        } catch (e) { /* keep last */ }
    }
    const visible = () => { const p = $('simulatePage'); return p && !p.classList.contains('hidden') && !document.hidden; };
    const msg = t => { const el = $('simMsg'); if (el) el.textContent = t || ''; };

    // ── valuation ────────────────────────────────────────────────────
    function legVal(l, spot, atMs) {
        if (l.exitPx != null) return { price: l.exitPx, delta: 0, gamma: 0, theta: 0, vega: 0 };   // exited: P&L frozen
        const t = yearsTo(l.expiry, atMs);
        if (l.option_type === 'FUT') {
            const f = futPx(l, spot, t);
            return { price: f, delta: f / spot, gamma: 0, theta: 0, vega: 0 };
        }
        const a = cAdj(l.underlying, t), r = bs(l.option_type, spot * a, l.strike, t, legIv(l));
        return { price: r.price, delta: r.delta * a, gamma: r.gamma * a * a, theta: r.theta, vega: r.vega };
    }
    function value(spot, atMs, legs) {
        let pnl = 0, g = { delta: 0, gamma: 0, theta: 0, vega: 0 };
        legs.forEach(l => {
            const k = isAll() ? (S.spots[l.underlying] || 0) / 100 : 1;     // dS/dx: index points per 1 % (combined)
            const r = legVal(l, spot * k, atMs);
            pnl += l.qty * (r.price - l.entry);
            g.delta += l.qty * r.delta * k; g.gamma += l.qty * r.gamma * k * k; g.theta += l.qty * r.theta; g.vega += l.qty * r.vega;
        });
        return { pnl, ...g };
    }

    // ── render ───────────────────────────────────────────────────────
    function render() {
        if (!$('simulatePage')) return;
        Promise.resolve().then(() => { if (S.add && S.add.open) addUi(); });
        // follow the legs: one underlying shown → select it; stock underlyings get their own button
        { const us = [...new Set(S.legs.filter(l => l.on && shown(l)).map(l => l.underlying))];
          if (us.length === 1 && S.und !== us[0]) { S.und = us[0]; S.shift = 0; }
          else if (us.length > 1 && !us.includes(S.und) && S.und !== 'ALL') { S.und = 'ALL'; S.shift = 0; }
          const all = document.querySelector('.sim-und[data-und="ALL"]');
          document.querySelectorAll('.sim-und-stk').forEach(b => { if (!us.includes(b.dataset.und)) b.remove(); });
          us.filter(u => !UNDS.includes(u) && !document.querySelector(`.sim-und[data-und="${u}"]`)).forEach(u => {
              const b = document.createElement('button'); b.className = 'sim-btn sim-und sim-und-stk'; b.dataset.und = u; b.textContent = u;
              b.onclick = () => window.simSetUnd(u); if (all) all.before(b); }); }
        document.querySelectorAll('.sim-und').forEach(b => b.classList.toggle('active', b.dataset.und === S.und));
        { const c = $('simOnlyOpen'); if (c) c.checked = !!S.onlyOpen; }
        const legs = active();
        const spot = S.spots[S.und];
        const ne = nearestExpiry();
        // Date slider runs to the LAST expiry among open legs; legs that expire on the way
        // settle at intrinsic value (they follow the underlying) and stay frozen after that.
        const exps = [...new Set(legs.filter(l => l.exitPx == null).map(l => l.expiry))].sort();
        const fe = exps[exps.length - 1] || ne;
        const maxDays = fe ? Math.max(0, Math.ceil((expiryMs(fe) - Date.now()) / 86400000)) : 0;
        const ds = $('simDays');
        ds.max = maxDays; if (S.days > maxDays) S.days = maxDays; ds.value = S.days;
        const rng = RANGE[S.und] * 100;
        $('simShift').min = -rng; $('simShift').max = rng; $('simShift').value = S.shift;
        S.maxDays = maxDays;
        // a later day = that day's close (15:30 IST), like Sensibull; today = now
        const atMs = S.days >= maxDays && fe ? expiryMs(fe) : S.days > 0
            ? expiryMs(new Date(Date.now() + S.days * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10)) : Date.now();
        S.atMs = atMs;
        const simSpot = spot ? spot * (1 + S.shift / 100) : null;
        if (spot && document.activeElement !== $('simTarget')) $('simTarget').value = isAll() ? (+S.shift).toFixed(2) : simSpot.toFixed(2);
        $('simShiftLbl').textContent = spot ? `${S.shift >= 0 ? '+' : ''}${(+S.shift).toFixed(2)}%` : '';
        $('simShiftLbl').className = 'sim-pct ' + (S.shift > 0 ? 'sim-pos' : S.shift < 0 ? 'sim-neg' : '');
        $('simTargetName').textContent = isAll() ? 'Combined target (same % move)' : `${S.und} Target`;
        const nextExp = exps.find(e => expiryMs(e) >= atMs - 1000);
        const left = nextExp ? Math.max(0, (expiryMs(nextExp) - atMs) / 86400000) : 0;
        const nFmt = e => new Date(expiryMs(e)).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
        $('simDaysLbl').textContent = nextExp ? `${Math.round(left)}D to ${exps.length > 1 ? nFmt(nextExp) + ' ' : ''}expiry` : '—';
        $('simDateTxt').textContent = ne ? new Date(atMs).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';
        $('simDateFrom').textContent = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
        $('simDateTo').textContent = fe ? nFmt(fe) : '';
        // ticks on the date slider for expiries before the last one
        const ticks = $('simDateTicks');
        if (ticks) ticks.innerHTML = exps.slice(0, -1).map(e => {
            const pct = maxDays ? Math.min(100, 100 * (expiryMs(e) - Date.now()) / 86400000 / maxDays) : 0;
            return `<span class="sim-dtick" style="left:${pct}%" title="${e} expiry">${nFmt(e)}</span>`;
        }).join('');
        // start label would collide with an expiry tick sitting right at the start
        const firstPct = exps.length > 1 && maxDays ? 100 * (expiryMs(exps[0]) - Date.now()) / 86400000 / maxDays : 100;
        $('simDateFrom').style.visibility = firstPct < 12 ? 'hidden' : '';
        _paintSliders();

        $('simSpot').textContent = isAll() ? undsOn().map(u => S.spots[u] ? `${u} ${S.spots[u].toLocaleString('en-IN')}` : '').filter(Boolean).join(' · ') : spot ? `${S.und} spot ${spot.toLocaleString('en-IN')}` : '';

        // legs table
        const now = Date.now();
        $('simLegs').innerHTML = S.legs.length ? `<table class="sim-table"><thead><tr><th></th><th>Contract</th><th>Side</th><th>Qty</th><th>Entry</th><th>LTP</th><th>IV</th>
            <th>Delta</th><th>Theta/day</th><th>Vega/1%</th><th>P&L now</th><th>P&L @ target</th><th></th><th></th></tr></thead><tbody>` +
            S.legs.filter(shown).map(l => {
                const r = legVal(l, S.spots[l.underlying] || l.strike || l.ltp, now);
                const off = !isAll() && l.underlying !== S.und;
                const tgt = legVal(l, (S.spots[l.underlying] || 0) * (1 + S.shift / 100), atMs);
                const tgtPnl = l.qty * (tgt.price - l.entry);
                const exited = l.exitPx != null;
                const pnlNow = exited ? tgtPnl : (l.ltp != null ? l.qty * (l.ltp - l.entry) : null);
                const expiredAt = !exited && expiryMs(l.expiry) <= atMs;
                const act = l.kiteClosed ? '<span class="sim-tag">CLOSED</span>'
                    : expiredAt ? '<span class="sim-tag" title="Settled at intrinsic value on expiry">EXPIRED</span>'
                    : exited ? `<span class="sim-tag sim-tag-x">EXITED @ ${(+l.exitPx).toFixed(2)}</span> <button class="sim-link" onclick="simUnexit('${l.id}')">Undo</button>`
                    : S.exiting === l.id ? `<span class="sim-exitbox">${Math.abs(l.qty) / (l.lot_size || 1) > 1 ? `<input id="simExitLots" class="sim-qty" type="number" min="1" max="${Math.abs(l.qty) / (l.lot_size || 1)}" value="${Math.abs(l.qty) / (l.lot_size || 1)}" title="Lots to exit" style="width:52px"> lots ` : ''}@ <input id="simExitPx" type="number" step="0.05" value="${tgt.price.toFixed(2)}" onkeydown="if(event.key==='Enter')simExitOk('${l.id}')">
                        <button class="sim-link" onclick="simExitOk('${l.id}')">Exit</button><button class="sim-link" onclick="simExitCancel()">✕</button></span>`
                    : `<button class="sim-exit" title="Hypothetical exit — at the price this leg would have at the current target, or type your own" onclick="simExit('${l.id}')">Exit${tgt && tgt.price != null ? ` @ ${(+tgt.price).toFixed(2)}` : ''}</button>`;
                return `<tr class="${off || !l.on ? 'sim-off' : ''} ${exited ? 'sim-exited' : ''}">
                    <td><input type="checkbox" ${l.on ? 'checked' : ''} onchange="simToggle('${l.id}')"></td>
                    <td class="mono">${esc(l.symbol)}<div class="sim-sub">${l.expiry}${l.addedAt ? ` · <span class="sim-tag" title="Added in the simulation: entry = model price at that target and date">ADDED @ ${l.underlying} ${l.addedSpot.toFixed(0)} · ${new Date(l.addedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' })}</span>` : ''}</div></td>
                    <td class="${l.kiteClosed ? 'sim-sub' : l.qty > 0 ? 'sim-pos' : 'sim-neg'}">${l.kiteClosed ? `B ${(+l.entry).toFixed(2)} · S ${(+l.exitPx).toFixed(2)}` : l.qty > 0 ? 'BUY' : 'SELL'}</td>
                    <td><input class="sim-qty" type="number" value="${Math.abs(l.qty) / (l.lot_size || 1)}" min="1" onchange="simLots('${l.id}', this.value)"> <span class="sim-sub">× ${l.lot_size}</span></td>
                    <td><input class="sim-qty" style="width:100px" type="number" step="0.05" value="${(+l.entry || 0).toFixed(2)}" onchange="simEntry('${l.id}', this.value)"></td>
                    <td>${l.ltp != null ? (+l.ltp).toFixed(2) : '—'}</td>
                    <td>${exited ? '—' : l.option_type === 'FUT' ? '<span class="sim-sub">future</span>' : l.iv ? (l.iv * 100).toFixed(1) + '%' : `<span class="sim-sub" title="No usable price — using average IV">~${((l.ivEst || 0) * 100).toFixed(1)}%</span>`}</td>
                    <td>${isAll() ? inr(l.qty * r.delta * (S.spots[l.underlying] || 0) / 100) : (l.qty * r.delta).toFixed(1)}</td><td>${inr(l.qty * r.theta)}</td><td>${inr(l.qty * r.vega)}</td>
                    <td>${pnlNow != null ? pnlHtml(pnlNow) : '—'}</td>
                    <td>${pnlHtml(tgtPnl)}</td>
                    <td>${act}</td>
                    <td><button class="sim-x" title="Remove" onclick="simRemove('${l.id}')">✕</button></td></tr>`;
            }).join('') + '</tbody></table>'
            : '<div class="sim-empty">Load your open positions or basket, or add a leg below.</div>';

        if (!legs.length || !spot) { $('simChart').innerHTML = '<div class="sim-empty">No legs for ' + (isAll() ? 'any index' : S.und) + ' — use “Simulate basket” on the Option Chain page or load your positions</div>'; $('simStats').innerHTML = ''; return; }

        // curves
        const lo = spot * (1 - RANGE[S.und]), hi = spot * (1 + RANGE[S.und]), STEPS = 240;
        const xs = Array.from({ length: STEPS + 1 }, (_, i) => lo + (hi - lo) * i / STEPS);
        const expAt = expiryMs(ne);
        const expC = xs.map(x => value(x, expAt, legs).pnl);
        const tgtC = xs.map(x => value(x, atMs, legs).pnl);
        const be = [];
        for (let i = 1; i < xs.length; i++) if ((expC[i - 1] < 0) !== (expC[i] < 0)) be.push(xs[i - 1] + (xs[i] - xs[i - 1]) * (-expC[i - 1]) / (expC[i] - expC[i - 1]));
        const at = value(simSpot, atMs, legs), atExp = value(simSpot, expAt, legs);
        const mx = Math.max(...expC), mn = Math.min(...expC);
        // "Unlimited" only if the payoff keeps moving at the chart edge by ≥ half a unit per point
        // (ignores tiny slopes like a future hedged by a put, where the basis leaves a sliver)
        const k = 10, dx = xs[k] - xs[0];
        const sl = (expC[0] - expC[k]) / dx, sr = (expC[expC.length - 1] - expC[expC.length - 1 - k]) / dx;
        const unlimitedUp = sl > 0.5 || sr > 0.5, unlimitedDn = sl < -0.5 || sr < -0.5;
        const M = S.margin;
        const pct = v => M ? `<span class="sim-sub ${v >= 0 ? 'sim-pos' : 'sim-neg'}">${v >= 0 ? '+' : ''}${(100 * v / M).toFixed(2)}% of funds</span>` : '';
        const big = (k, v, sub = '') => `<div class="sim-stat sim-stat-big"><div class="sim-sub">${k}</div><div class="mono font-bold sim-big">${v}</div>${sub}</div>`;
        const sm = (k, v) => `<div class="sim-stat"><div class="sim-sub">${k}</div><div class="mono font-semibold">${v}</div></div>`;
        $('simStats').innerHTML =
            `<div class="sim-stats-main">` +
            big(`Estimated P&L · ${isAll() ? `all indices ${fx(simSpot)}` : `${S.und} ${simSpot.toFixed(0)}`} · ${$('simDateTxt').textContent}`, pnlHtml(at.pnl), pct(at.pnl)) +
            big(`P&L at expiry (${ne})`, pnlHtml(atExp.pnl), pct(atExp.pnl)) +
            big('Max profit', unlimitedUp ? '<span class="sim-pos">Unlimited</span>' : pnlHtml(mx), unlimitedUp ? '' : pct(mx)) +
            big('Max loss', unlimitedDn ? '<span class="sim-neg">Unlimited</span>' : pnlHtml(mn), unlimitedDn ? '' : pct(mn)) +
            big('Funds required', M ? inr(M) : `<span class="sim-sub">${S.marginErr === 'none' ? 'none — no open legs' : S.marginErr ? 'unavailable' : 'checking…'}</span>`, '<span class="sim-sub">Kite basket margin, NRML</span>') +
            `</div><div class="sim-stats-greeks">` +
            sm('Breakeven (expiry)', be.length ? be.map(b => isAll() ? `<span title="${fxLevels(b)}">${fx(b)}</span>` : `${b.toFixed(0)} <span class="sim-sub">(${b >= spot ? '+' : ''}${(100 * (b / spot - 1)).toFixed(1)}%)</span>`).join(', ') : '—') +
            (isAll() ? sm('Delta · ₹ per 1% move', inr(at.delta)) + sm('Gamma · ₹ per 1%²', inr(at.gamma)) : sm('Delta', at.delta.toFixed(1)) + sm('Gamma', at.gamma.toFixed(4))) + sm('Theta / day', pnlHtml(at.theta)) + sm('Vega / 1% IV', inr(at.vega)) +
            `</div>`;
        drawChart(xs, expC, tgtC, spot, simSpot, be, legs, atMs);
    }
    function renderAll() { render(); addUi(); }

    // ── add a leg at the simulated moment: chain around the TARGET's ATM, priced at target + date ──
    // Each strike keeps its current (live) IV; only NIFTY and time change. Entry = that model price,
    // so the new leg starts at 0 P&L at the target and moves from there.
    async function addLoad(exp) {
        const A = S.add = S.add || {};
        A.open = true; A.msg = 'Loading strikes…'; addUi();
        try {
            if (!exp && !A.exp) {          // first open: the expiry your legs on this underlying use (most of them), not the nearest
                const n = {}; (S.legs || []).filter(l => l.underlying === S.und && l.expiry && !/FUT$/.test(l.symbol || '')).forEach(l => { n[l.expiry] = (n[l.expiry] || 0) + 1; });
                exp = Object.keys(n).sort((a, b) => n[b] - n[a])[0] || null;
            }
            const c = await post('strikes', { instrument: S.und, expiry: exp || A.exp });
            const tgt = (c.spot || S.spots[S.und]) * (1 + S.shift / 100);
            const ks = [...c.strikes].sort((a, b) => Math.abs(a - tgt) - Math.abs(b - tgt)).slice(0, 21).sort((a, b) => a - b);
            const key = k => `${Number.isInteger(+k) ? +k : k}`;
            const syms = ks.flatMap(k => ['CE', 'PE'].map(t => c.symbols[key(k) + t]).filter(Boolean)).concat((c.futures || []).map(f => f.symbol));
            const q = await post('quote', { symbols: syms, underlyings: [S.und] });
            Object.assign(S.spots, q.spots);
            Object.assign(A, { und: S.und, exp: c.expiry, expiries: c.expiries, ks, sym: c.symbols, key, futs: c.futures || [], q: q.legs, msg: '' });
        } catch (e) { A.msg = 'Could not load strikes: ' + e.message; }
        addUi();
    }
    function addPrice(m, tgt, atMs) {
        const s = S.spots[m.underlying], now = Date.now();
        if (!m || m.ltp == null || !s) return null;
        const t0 = yearsTo(m.expiry, now), t1 = yearsTo(m.expiry, atMs);
        if (m.option_type === 'FUT') { const carry = t0 > 1e-4 ? Math.log(m.ltp / s) / t0 : R; return { live: m.ltp, tgt: tgt * Math.exp(carry * t1) }; }
        const iv = impliedVol(m.option_type, s * cAdj(m.underlying, t0), m.strike, t0, m.ltp) || fallbackIv(m);
        return { live: m.ltp, tgt: bs(m.option_type, tgt * cAdj(m.underlying, t1), m.strike, t1, iv).price, iv };
    }
    function addUi(force) {
        let box = $('simAdd');
        if (!box) { box = document.createElement('div'); box.id = 'simAdd'; $('simLegs').parentNode.insertBefore(box, $('simLegs')); }
        const A = S.add;
        if (!A || !A.open) { box.innerHTML = ''; box.dataset.sig = ''; return; }
        if (A.und && A.und !== S.und) { A.und = S.und; addLoad(null); return; }
        const spot = S.spots[S.und], tgt = spot ? spot * (1 + S.shift / 100) : null, atMs = S.atMs || Date.now();
        const when = new Date(atMs).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
        const head = `<div class="sim-add-h"><b>Add a leg at the target</b>
            <span class="sim-sub">${S.und} ${tgt ? tgt.toFixed(0) : '—'} (${S.shift >= 0 ? '+' : ''}${(+S.shift).toFixed(2)}%) · ${when}</span>
            <label class="sim-sub">Expiry <select onchange="simAddExp(this.value)">${(A.expiries || []).filter(e => expiryMs(e) > atMs).slice(0, 6).map(e => `<option${e === A.exp ? ' selected' : ''}>${e}</option>`).join('')}</select></label>
            <label class="sim-sub">Lots <input id="simAddLots" class="sim-qty" type="number" min="1" value="${A.lots || 1}" style="width:56px" onchange="S_addLots(this.value)"></label>
            <span class="sim-sub">${esc(A.msg || '')}</span><button class="sim-x" style="margin-left:auto" onclick="simAddClose()">✕</button></div>`;
        const sig = [tgt && tgt.toFixed(1), atMs, A.exp, A.msg, A.ks && A.ks.length, S.shift].join('|');
        if (!force && box.dataset.sig === sig && box.innerHTML) return;
        box.dataset.sig = sig;
        if (!A.ks || !tgt) { box.innerHTML = `<div class="sim-card sim-add">${head}</div>`; return; }
        const atm = A.ks.reduce((b, k) => Math.abs(k - tgt) < Math.abs(b - tgt) ? k : b, A.ks[0]);
        const f = v => v == null ? '—' : (+v).toFixed(2);
        const bsb = sym => sym ? `<button class="sim-ab sim-ab-b" onclick="simAddLeg('${sym}',1)">B</button><button class="sim-ab sim-ab-s" onclick="simAddLeg('${sym}',-1)">S</button>` : '';
        const rows = A.ks.map(k => {
            const ce = A.sym[A.key(k) + 'CE'], pe = A.sym[A.key(k) + 'PE'];
            const pc = ce && A.q[ce] ? addPrice(A.q[ce], tgt, atMs) : null, pp = pe && A.q[pe] ? addPrice(A.q[pe], tgt, atMs) : null;
            return `<tr class="${k === atm ? 'sim-add-atm' : ''}"><td class="sim-sub">${f(pc && pc.live)}</td><td><b>${f(pc && pc.tgt)}</b></td><td>${bsb(ce)}</td>
                <td class="sim-add-k">${k}${k === atm ? ' <span class="sim-sub">ATM</span>' : ''}</td><td>${bsb(pe)}</td><td><b>${f(pp && pp.tgt)}</b></td><td class="sim-sub">${f(pp && pp.live)}</td></tr>`;
        }).join('');
        const futs = A.futs.map(x => { const m = A.q[x.symbol], p = m ? addPrice(m, tgt, atMs) : null;
            return `<div class="sim-add-fut"><span class="mono">FUT ${x.expiry}</span><span class="sim-sub">live ${f(p && p.live)}</span><span>@ target <b>${f(p && p.tgt)}</b></span>${bsb(x.symbol)}</div>`; }).join('');
        const w0 = box.querySelector('.sim-add-wrap'), keep = w0 ? w0.scrollTop : null;    // price refreshes keep your scroll
        box.innerHTML = `<div class="sim-card sim-add">${head}
            <div class="sim-add-wrap"><table class="sim-add-t"><thead><tr><th>CE live</th><th>CE @ target</th><th></th><th>Strike</th><th></th><th>PE @ target</th><th>PE live</th></tr></thead><tbody>${rows}</tbody></table></div>
            ${futs}<div class="sim-sub" style="margin-top:6px">@ target = Black-Scholes price at ${S.und} ${tgt.toFixed(0)} on ${when}, using each strike's current IV. The added leg's entry is that price.</div></div>`;
        const w = box.querySelector('.sim-add-wrap'), r = box.querySelector('.sim-add-atm');
        if (r && !A.scrolled) {          // centre ATM once (on open / expiry change), measured inside the scroll box
            A.scrolled = true;
            w.scrollTop += r.getBoundingClientRect().top - w.getBoundingClientRect().top - (w.clientHeight - r.offsetHeight) / 2;
        } else if (keep != null) w.scrollTop = keep;
    }
    window.simAddOpen = () => { if (isAll()) { msg('Pick an index or a stock to add a leg (Combined shows the legs you already have)'); return; } if (!S.spots[S.und]) { msg('Load a leg or pick NIFTY / BANKNIFTY first'); } S.add = Object.assign(S.add || {}, { scrolled: false }); addLoad(null); };
    window.simAddClose = () => { if (S.add) S.add.open = false; addUi(); };
    window.simAddExp = e => { S.add.scrolled = false; addLoad(e); };
    window.S_addLots = v => { S.add.lots = Math.max(1, parseInt(v) || 1); };
    window.simAddLeg = (sym, sign) => {
        const A = S.add, m = A.q[sym], spot = S.spots[S.und];
        if (!m || !spot) return;
        const tgt = spot * (1 + S.shift / 100), p = addPrice(m, tgt, S.atMs || Date.now());
        if (!p) return;
        const lots = A.lots || +($('simAddLots') || {}).value || 1;
        S.legs.push({ id: Math.random().toString(36).slice(2), symbol: sym, ...m, qty: sign * lots * (m.lot_size || 1),
                      entry: Math.round(p.tgt * 20) / 20, source: 'added', on: true, exitPx: null, kiteClosed: false,
                      addedAt: S.atMs || Date.now(), addedSpot: tgt });
        refreshIv(); refreshMargin();
        msg(`${sign > 0 ? 'Bought' : 'Sold'} ${lots} lot(s) ${sym} @ ${p.tgt.toFixed(2)} at the target`);
        renderAll();
    };

    function drawChart(xs, expC, tgtC, spot, simSpot, be, legs, atMs) {
        // Draw at the real pixel width so text stays readable on phones
        const W = Math.max(300, Math.round(($('simChart').clientWidth || 1000))), mob = W < 640;
        const H = mob ? Math.round(W * 0.9) : 300, P = { l: mob ? 34 : 56, r: mob ? 2 : 8, t: 26, b: 20 };
        const all = expC.concat(tgtC);
        let yMin = Math.min(0, ...all), yMax = Math.max(0, ...all);
        const pad = (yMax - yMin) * 0.08 || 100; yMin -= pad; yMax += pad;
        const X = x => P.l + (x - xs[0]) / (xs[xs.length - 1] - xs[0]) * (W - P.l - P.r);
        const Y = y => P.t + (yMax - y) / (yMax - yMin) * (H - P.t - P.b);
        const z = Y(0), x0 = X(xs[0]), x1 = X(xs[xs.length - 1]);
        const path = c => c.map((y, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(y).toFixed(1)}`).join('');
        const area = c => `${path(c)}L${x1},${z}L${x0},${z}Z`;
        const ticksY = []; const stepY = niceStep((yMax - yMin) / 5);
        for (let v = Math.ceil(yMin / stepY) * stepY; v <= yMax; v += stepY) ticksY.push(v);
        const ticksX = []; const stepX = niceStep((xs[xs.length - 1] - xs[0]) / (mob ? 4 : 8));
        for (let v = Math.ceil(xs[0] / stepX) * stepX; v <= xs[xs.length - 1]; v += stepX) ticksX.push(v);
        const optLeg = legs.find(x => x.option_type !== 'FUT') || legs[0];
        const sd = spot * legIv(optLeg) * Math.sqrt(yearsTo(nearestExpiry(), Date.now()));
        const sdLines = [-2, -1, 1, 2].map(k => ({ k, x: spot + k * sd })).filter(o => o.x > xs[0] && o.x < xs[xs.length - 1]);
        const zf = Math.max(0, Math.min(1, (z - P.t) / (H - P.t - P.b)));   // where zero sits, 0..1 from top
        const pill = (x, txt, cls) => `<g class="${cls}"><rect x="${x - 44}" y="2" width="88" height="17" rx="8.5"/><text x="${x}" y="14" text-anchor="middle">${txt}</text></g>`;
        $('simChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="sim-svg" onmousemove="simHover(evt)" onmouseleave="simHover(null)" ontouchstart="simHover(evt)" ontouchmove="simHover(evt)">
            <defs>
              <linearGradient id="simStroke" gradientUnits="userSpaceOnUse" x1="0" y1="${P.t}" x2="0" y2="${H - P.b}">
                <stop offset="${zf}" stop-color="#10b981"/><stop offset="${zf}" stop-color="#f43f5e"/></linearGradient>
              <linearGradient id="simFill" gradientUnits="userSpaceOnUse" x1="0" y1="${P.t}" x2="0" y2="${H - P.b}">
                <stop offset="0" stop-color="#10b981" stop-opacity=".38"/><stop offset="${zf}" stop-color="#10b981" stop-opacity=".04"/>
                <stop offset="${zf}" stop-color="#f43f5e" stop-opacity=".04"/><stop offset="1" stop-color="#f43f5e" stop-opacity=".38"/></linearGradient>
            </defs>
            <rect x="${x0}" y="${P.t}" width="${x1 - x0}" height="${H - P.t - P.b}" class="sim-plot"/>
            ${ticksY.map(v => `<line x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}" class="sim-grid"/><text x="${x0 - 6}" y="${Y(v) + 3}" text-anchor="end" class="sim-ax">${fmtK(v)}</text>`).join('')}
            ${ticksX.map(v => `<text x="${X(v)}" y="${H - 7}" text-anchor="middle" class="sim-ax">${isAll() ? fx(v) : v.toFixed(0)}</text>`).join('')}
            ${sdLines.map(o => `<line x1="${X(o.x)}" x2="${X(o.x)}" y1="${P.t}" y2="${H - P.b}" class="sim-sdl"/><text x="${X(o.x)}" y="${P.t + 11}" text-anchor="middle" class="sim-sdt">${o.k > 0 ? '+' : ''}${o.k}SD</text>`).join('')}
            <path d="${area(expC)}" fill="url(#simFill)"/>
            <line x1="${x0}" x2="${x1}" y1="${z}" y2="${z}" class="sim-zero"/>
            <path d="${path(tgtC)}" class="sim-tgt"/>
            <path d="${path(expC)}" class="sim-exp" stroke="url(#simStroke)"/>
            ${be.map(b => `<circle cx="${X(b)}" cy="${z}" r="3.5" class="sim-be"/>`).join('')}
            <line x1="${X(spot)}" x2="${X(spot)}" y1="${P.t - 6}" y2="${H - P.b}" class="sim-spot"/>
            ${pill(X(spot), isAll() ? 'Now 0%' : 'Spot ' + spot.toFixed(0), 'sim-pill')}
            ${Math.abs(simSpot - spot) > 0.5 ? `<line x1="${X(simSpot)}" x2="${X(simSpot)}" y1="${P.t - 6}" y2="${H - P.b}" class="sim-sim"/>${pill(Math.min(x1 - 44, Math.max(x0 + 44, Math.abs(X(simSpot) - X(spot)) < 92 ? X(spot) + (simSpot > spot ? 92 : -92) : X(simSpot))), 'Target ' + (isAll() ? fx(simSpot) : simSpot.toFixed(0)), 'sim-pill sim-pill-t')}` : ''}
            <g id="simHoverG"></g></svg>`;
        S.hover = { xs, expC, tgtC, X, Y, P, W, H };
    }
    function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); const f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }
    function fmtK(v) { const a = Math.abs(v); return (v < 0 ? '-' : '') + (a >= 1e5 ? (a / 1e5).toFixed(1) + 'L' : a >= 1e3 ? (a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k' : a.toFixed(0)); }

    window.simHover = evt => {
        const g = $('simHoverG'); const h = S.hover; if (!g || !h) return;
        if (!evt) { g.innerHTML = ''; return; }
        const src = evt.touches && evt.touches[0] ? evt.touches[0] : evt;
        const svg = evt.currentTarget, pt = svg.createSVGPoint(); pt.x = src.clientX; pt.y = src.clientY;
        const p = pt.matrixTransform(svg.getScreenCTM().inverse());
        const frac = (p.x - h.P.l) / (h.W - h.P.l - h.P.r); if (frac < 0 || frac > 1) { g.innerHTML = ''; return; }
        const i = Math.round(frac * (h.xs.length - 1)), x = h.X(h.xs[i]);
        const tw = h.W < 640 ? 140 : 180, bx = x + 8 + tw > h.W ? x - 8 - tw : x + 8;
        g.innerHTML = `<line x1="${x}" x2="${x}" y1="${h.P.t}" y2="${h.H - h.P.b}" class="sim-cross"/>
            <circle cx="${x}" cy="${h.Y(h.expC[i])}" r="3.5" class="sim-dot-exp"/><circle cx="${x}" cy="${h.Y(h.tgtC[i])}" r="3.5" class="sim-dot-tgt"/>
            <rect x="${bx}" y="${h.P.t + 4}" width="${isAll() ? tw + 90 : tw}" height="${isAll() ? 74 : 58}" rx="6" class="sim-tip"/>
            <text x="${bx + 10}" y="${h.P.t + 22}" class="sim-tip-t">${isAll() ? fx(h.xs[i]) : `${S.und} ${h.xs[i].toFixed(0)}`}</text>
            ${isAll() ? `<text x="${bx + 10}" y="${h.P.t + 38}" class="sim-tip-t" style="font-size:10px">${fxLevels(h.xs[i])}</text>` : ''}
            <text x="${bx + 10}" y="${h.P.t + (isAll() ? 55 : 39)}" class="sim-tip-t">Expiry: ${inr(h.expC[i])}</text>
            <text x="${bx + 10}" y="${h.P.t + (isAll() ? 71 : 55)}" class="sim-tip-t">Target: ${inr(h.tgtC[i])}</text>`;
    };

    // ── controls ─────────────────────────────────────────────────────
    window.simSetUnd = async u => { if (u === 'ALL' && S.add) S.add.open = false; S.und = u; S.shift = 0; await refreshSpot(); refreshMargin(); render(); };
    window.simInput = () => { S.shift = +$('simShift').value; S.days = +$('simDays').value; render(); };
    const STEP = { NIFTY: 50, BANKNIFTY: 100, SENSEX: 100, BANKEX: 100 };
    // ± button: move the target by 0.25% of spot each click
    window.simSpotStep = dir => {
        if (!S.spots[S.und]) return;
        const lim = RANGE[S.und] * 100;
        S.shift = Math.max(-lim, Math.min(lim, Math.round((S.shift + dir * 0.25) * 100) / 100)); render();
    };
    window.simTargetInput = v => { if (isAll()) { const lim = RANGE.ALL * 100; S.shift = Math.max(-lim, Math.min(lim, +v || 0)); render(); return; } const spot = S.spots[S.und]; if (spot && +v > 0) { S.shift = 100 * (+v / spot - 1); render(); } };
    window.simDayStep = d => { S.days = Math.max(0, Math.min(S.maxDays || 0, S.days + d)); render(); };
    window.simIvStep = d => { S.ivShift = Math.max(-20, Math.min(20, S.ivShift + d)); render(); };
    window.simResetSpot = () => { S.shift = 0; render(); };
    window.simResetDate = () => { S.days = 0; render(); };
    window.simResetIv = () => { S.ivShift = 0; render(); };
    window.simToggle = id => { const l = S.legs.find(x => x.id === id); if (l) l.on = !l.on; refreshMargin(); render(); };
    window.simRemove = id => { S.legs = S.legs.filter(x => x.id !== id); refreshMargin(); render(); };
    // Hypothetical exit: freeze this leg's P&L at a price (default = model price at the current target)
    window.simExit = id => { S.exiting = id; render(); const i = $('simExitPx'); if (i) { i.focus(); i.select(); } };
    window.simExitCancel = () => { S.exiting = null; render(); };
    window.simExitOk = id => {
        const l = S.legs.find(x => x.id === id), v = parseFloat(($('simExitPx') || {}).value);
        if (l && v >= 0) {
            const ls = l.lot_size || 1, total = Math.abs(l.qty) / ls;
            const k = Math.min(total, Math.max(1, parseInt(($('simExitLots') || {}).value) || total));
            if (k < total) {   // partial exit: split off the exited lots, the rest stays open
                const part = { ...l, id: Math.random().toString(36).slice(2), qty: Math.sign(l.qty) * k * ls, exitPx: v };
                l.qty = Math.sign(l.qty) * (total - k) * ls;
                S.legs.splice(S.legs.indexOf(l) + 1, 0, part);
            } else l.exitPx = v;
        }
        S.exiting = null; refreshMargin(); render();
    };
    window.simUnexit = id => {
        const l = S.legs.find(x => x.id === id);
        if (l) {
            l.exitPx = null;
            // merge back into the open part of the same leg, if it was split
            const twin = S.legs.find(x => x !== l && x.exitPx == null && !x.kiteClosed && x.symbol === l.symbol
                                          && x.entry === l.entry && Math.sign(x.qty) === Math.sign(l.qty));
            if (twin) { twin.qty += l.qty; S.legs.splice(S.legs.indexOf(l), 1); }
        }
        refreshMargin(); render();
    };
    window.simClear = () => { S.legs = []; S.margin = null; msg(''); render(); };
    window.simLots = (id, v) => { const l = S.legs.find(x => x.id === id); const k = Math.max(1, parseInt(v) || 1); if (l) l.qty = Math.sign(l.qty) * k * (l.lot_size || 1); refreshMargin(); render(); };
    window.simEntry = (id, v) => { const l = S.legs.find(x => x.id === id); if (l && isFinite(+v)) l.entry = +v; render(); };
    window.simLoadPositions = () => loadPositions(false);
    window.simLoadOpen = () => loadPositions(true);
    try { S.onlyOpen = !!localStorage.getItem('bvr_sim_only_open'); } catch (e) { /* */ }
    window.simOnlyOpen = on => { S.onlyOpen = !!on; try { localStorage.setItem('bvr_sim_only_open', on ? '1' : ''); } catch (e) { /* */ } refreshMargin(); render(); };
    window.simLoadBasket = loadBasket;
    window.loadSimulate = async () => {
        await refreshSpot();
        if (S.fromRows) { const rows = S.fromRows; S.fromRows = null; S.legs = [];
            try { const k = await addSymbols(rows, 'schedule'); msg(`${k} leg(s) from Schedules at current prices`); } catch (e) { msg('Could not load: ' + e.message); }
            render(); }
        else if (S.fromBasket) { S.fromBasket = false; S.legs = []; await loadBasket(); }
        else if (!S.legs.length) await loadPositions(); else render();
        if (!S.timer) S.timer = setInterval(tickPrices, 3000);
    };
    // "Simulate basket" button on the Option Chain page
    window.simulateBasket = () => { S.fromBasket = true; navigateToPage('simulate'); };
    // Schedules page → Simulate with that schedule's legs
    window.simulateRows = rows => { S.fromRows = rows; navigateToPage('simulate'); };
    let _rz; window.addEventListener('resize', () => { clearTimeout(_rz); _rz = setTimeout(() => { if (visible()) render(); }, 150); });
    window._simTest = { bs, impliedVol, S, value };
})();
