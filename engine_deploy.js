// 🌾 Deploy with engine — places the basket now and runs Candle or Wing harvest on it.
// It then shows under Schedules → ⚡ Live (or 📝 Paper) like any other run.
(function () {
    const API = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' ? 'http://localhost:5050' : 'https://bvrfunds.top';
    const $ = id => document.getElementById(id);
    const TICKS = [1, 5, 10, 15, 20, 30, 40, 45, 50, 55, 60];
    let eng = 'candle', paper = false, SRC = null;

    function css() {
        if ($('edCss')) return;
        const st = document.createElement('style');
        st.id = 'edCss';
        st.textContent = `
        #edModal { position: fixed; inset: 0; background: rgba(0,0,0,.6); z-index: 9999; display: flex; align-items: center; justify-content: center; padding: 12px; }
        #edModal .ed-box { background: #0f1b2d; border: 1px solid #1f3a4d; border-radius: 12px; width: 100%; max-width: 820px; max-height: 92vh; overflow: auto; padding: 16px; color: #e2e8f0; font-size: 13px; }
        #edModal h3 { font-size: 15px; font-weight: 700; margin: 0 0 8px; display: flex; justify-content: space-between; align-items: center; }
        #edModal .ed-legs { font-family: ui-monospace, monospace; font-size: 12px; color: #94a3b8; margin-bottom: 10px; }
        #edModal .ed-seg { display: inline-flex; border: 1px solid #1f3a4d; border-radius: 8px; overflow: hidden; margin: 4px 0 10px; }
        #edModal .ed-seg button { padding: 7px 14px; background: transparent; color: #94a3b8; font-weight: 600; border: 0; cursor: pointer; }
        #edModal .ed-seg button.on { background: #14b8a6; color: #042f2e; }
        #edModal .ed-seg button:disabled { opacity: .35; cursor: not-allowed; }
        #edModal .ed-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin: 6px 0; }
        #edModal input[type=number], #edModal select { background: #13263b; border: 1px solid #1f3a4d; color: #e2e8f0; border-radius: 6px; padding: 4px 6px; width: 72px; }
        #edModal .ed-dim { color: #64748b; font-size: 12px; }
        #edModal .ed-go { width: 100%; margin-top: 12px; padding: 11px; border-radius: 8px; border: 0; background: #2563eb; color: #fff; font-weight: 700; font-size: 14px; cursor: pointer; }
        #edModal .ed-msg { margin-top: 8px; font-size: 12px; }
        @media (max-width: 640px) { #edModal .ed-box { padding: 12px; } #edModal input[type=number] { width: 64px; } }`;
        document.head.appendChild(st);
    }
    const num = (id, v, step, w) => `<input id="${id}" type="number" value="${v}" step="${step}" min="0"${w ? ` style="width:${w}px"` : ''}>`;

    // src: nothing = the basket · { positions: [...] } = positions you hold (P&L from your Kite average)
    window.edOpen = function (src) {
        SRC = src && src.positions ? src : null;
        const LOT = { NIFTY: 65, BANKNIFTY: 30 };
        const lotOf = sym => LOT[(sym.match(/^[A-Z]+/) || [''])[0]] || 1;
        const orders = SRC ? SRC.positions.map(p => ({ tradingsymbol: p.tradingsymbol, transaction_type: p.quantity > 0 ? 'BUY' : 'SELL',
                                                      lots: Math.max(1, Math.round(Math.abs(p.quantity) / lotOf(p.tradingsymbol))), qty: p.quantity, avg: +p.average_price, product: p.product }))
                           : (window.BasketManager ? window.BasketManager.getOrders() : []);
        if (!orders.length) { alert(SRC ? 'Select positions first' : 'The basket is empty'); return; }
        css();
        eng = 'candle';
        const lots = Math.max(...orders.map(o => +o.lots || 1));
        const m = document.createElement('div');
        m.id = 'edModal';
        m.innerHTML = `<div class="ed-box">
            <h3>🌾 Deploy with engine <button onclick="edClose()" style="background:none;border:0;color:#94a3b8;font-size:20px;cursor:pointer">×</button></h3>
            <div class="ed-legs">${SRC ? orders.map(o => `${o.qty > 0 ? 'LONG' : 'SHORT'} ${Math.abs(o.qty)} ${o.tradingsymbol} @ ${o.avg.toFixed(2)}`).join(' · ') + '<br>P&amp;L counted from your Kite averages · nothing is bought — only the exits are placed'
                : orders.map(o => `${o.transaction_type === 'SELL' ? 'S' : 'B'} ${o.lots}L ${o.tradingsymbol}`).join(' · ')}</div>
            <div class="ed-seg" id="edEng"><button data-v="candle">🕯️ Candle</button><button data-v="hybrid">🪽 Wing</button>${SRC ? '' : '<button data-v="spreads">🧩 Future spreads</button>'}</div>
            <div id="edSpreads" class="ed-row" style="display:none;flex-direction:column;align-items:flex-start">
                <div>No trailing, no stops — the basket is placed as one batch and recorded <b>strategy by strategy</b>, so you can exit each strategy on its own later (Simulate page → Strategies), today or after carrying it overnight.</div>
                <div class="ed-dim">Contracts bought in one strategy and sold in another are netted before sending · order: option buys → futures → option sells · paced under Kite's rate limit.</div>
                <div id="edSpList" class="ed-legs" style="margin:4px 0 0"></div>
                <div class="ed-seg" id="edProd"><button data-v="MIS">MIS</button><button data-v="NRML">NRML</button></div></div>
            <div id="edRules">
            <div id="edCandle" class="ed-row">every ${num('edCWin', 10, 1, 56)} min from the start, book the leg most in profit (a sold leg profits as it falls) ·</div>
            <div id="edWing" class="ed-row">a leg arms at ${num('edWArm', 4, 0.5)}% · step ${num('edWStep', 1, 0.1)}% · booked one step below its best</div>
            <div class="ed-row">stop-loss ${num('edSL', 1, 0.25)}% of capital on the net</div>
            <div class="ed-row"><span class="ed-dim">after the first booking: base = net then, stop base − stop-loss ·</span>
                <label><input type="checkbox" id="edStpOn" checked> step the base every</label>${num('edStp', 1, 0.25, 56)}%</div>
            <div class="ed-row"><label><input type="checkbox" id="edGiveOn"> once net ≥ base +</label>${num('edTgt', 1, 0.25, 56)}% give back ${num('edGive', 50, 5, 56)}% of the best</div>
            <div class="ed-row">exit after ${num('edExit', 30, 1)} min · ⏱ live acts every <select id="edTick">${TICKS.map(v => `<option value="${v}"${v === 30 ? ' selected' : ''}>${v === 1 ? 'every tick (off)' : v + ' s'}</option>`).join('')}</select></div>
            <div class="ed-row">capital ₹ ${num('edCap', lots * 50000, 10000, 110)} <span class="ed-dim">= ${lots} lot(s) × ₹50,000 · every % is measured on this</span></div>
            </div>
            <div class="ed-seg" id="edMode"><button data-v="paper">📝 Paper</button><button data-v="live">⚡ Live</button></div>
            <button class="ed-go" onclick="edDeploy()">Deploy</button>
            <div id="edMsg" class="ed-msg"></div></div>`;
        m.addEventListener('click', e => { if (e.target === m) edClose(); });
        document.body.appendChild(m);
        const seg = (id, val, fn) => { const el = $(id);
            const set = v => { [...el.children].forEach(b => b.classList.toggle('on', b.dataset.v === v)); fn(v); };
            el.onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) set(b.dataset.v); }; set(val); };
        seg('edEng', eng, v => { eng = v; $('edCandle').style.display = v === 'candle' ? '' : 'none'; $('edWing').style.display = v === 'hybrid' ? '' : 'none';
            $('edRules').style.display = v === 'spreads' ? 'none' : ''; $('edSpreads').style.display = v === 'spreads' ? 'flex' : 'none';
            if (v === 'spreads') $('edSpList').innerHTML = edStrats(orders).map(g => `<div><b>${g.name}</b>: ${g.legs.map(l => `${l.side === 'SELL' ? 'S' : 'B'} ${l.lots}L ${l.symbol}`).join(' · ')}</div>`).join('');
            $('edExit').value = 58; $('edSL').value = v === 'candle' ? 1 : 2; });
        window._edOrders = orders;
        seg('edMode', paper ? 'paper' : 'live', v => { paper = v === 'paper'; });
        seg('edProd', (orders[0] && orders[0].product) === 'MIS' ? 'MIS' : 'NRML', v => { window._edProd = v; });
    };
    async function edSpreads() {
        const strategies = edStrats(window._edOrders || []), product = window._edProd || 'NRML';
        if (!confirm(`🧩 Deploy ${strategies.length} strateg${strategies.length > 1 ? 'ies' : 'y'} as one batch (${product}):\n` +
            strategies.map(g => `  ${g.name}: ${g.legs.map(l => `${l.side[0]} ${l.lots}L ${l.symbol}`).join(', ')}`).join('\n') +
            `\n\nNetted before sending · option buys → futures → option sells\n` + (paper ? '📝 PAPER — nothing is sent to Kite.' : '⚡ LIVE — real MARKET orders will be placed now.'))) return;
        $('edMsg').innerHTML = '<span style="color:#94a3b8">Placing orders (paced)…</span>';
        try {
            const r = await fetch(`${API}/api/groups/deploy`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') },
                body: JSON.stringify({ product, paper, strategies }) });
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'failed');
            $('edMsg').innerHTML = `<span style="color:#4ade80">✓ ${d.groups.length} strateg${d.groups.length > 1 ? 'ies' : 'y'} recorded · ${d.sent.length} order(s) sent${d.netted ? ` (${d.netted} saved by netting)` : ''}${d.cancelled.length ? ` · ${d.cancelled.join(', ')} cancelled out` : ''}</span>` +
                (d.errors.length ? `<br><span style="color:#f87171">❌ ${d.errors.map(e => `${e.side} ${e.symbol}: ${e.error}`).join(' · ')}</span>` : '<br><span style="color:#94a3b8">Exit them strategy by strategy on the Simulate page.</span>');
        } catch (e) { $('edMsg').innerHTML = `<span style="color:#f87171">${String(e.message).replace(/</g, '&lt;')}</span>`; }
    }
    window.edClose = () => { const m = $('edModal'); if (m) m.remove(); };

    // basket legs → strategies, from the lots each strategy added to each leg (legs edited by hand go to "Custom")
    function edStrats(orders) {
        let label = ''; try { label = sessionStorage.getItem('bvr_basket_strategy') || ''; } catch (e) { /* */ }
        const by = {};
        orders.forEach(o => {
            const parts = Object.assign({}, o.parts || { [label.split(' + ').length === 1 && label ? label : 'Custom']: +o.lots });
            const sum = Object.values(parts).reduce((a, b) => a + b, 0), diff = (+o.lots || 0) - sum;
            if (diff > 0) parts.Custom = (parts.Custom || 0) + diff;
            if (diff < 0) { let cut = -diff; Object.keys(parts).reverse().forEach(k => { const t = Math.min(cut, parts[k]); parts[k] -= t; cut -= t; }); }
            Object.entries(parts).forEach(([name, lots]) => { if (lots > 0) (by[name] = by[name] || []).push({ symbol: o.tradingsymbol, side: o.transaction_type, lots }); });
        });
        return Object.entries(by).map(([name, legs]) => ({ name, legs }));
    }
    window.edDeploy = async function () {
        if (eng === 'spreads') return edSpreads();
        const orders = window._edOrders || [];
        const h = { mode: eng, paper, wsl: +$('edSL').value, cstp_on: $('edStpOn').checked, cstp: +$('edStp').value,
                    cgive_on: $('edGiveOn').checked, ctgt: +$('edTgt').value, cgive: +$('edGive').value,
                    tick: +$('edTick').value, cap: +$('edCap').value };
        if (eng === 'candle') Object.assign(h, { cwin: +$('edCWin').value || 10, cmin: 0, cframe: 60 });
        else Object.assign(h, { warm: +$('edWArm').value, wstep: +$('edWStep').value });
        const exit_after = +$('edExit').value || 30;
        if (!confirm(`${eng === 'candle' ? '🕯️ Candle' : '🪽 Wing'} harvest on ${orders.length} leg(s), exit after ${exit_after} min\n` +
            orders.map(o => SRC ? `  ${o.qty > 0 ? 'LONG' : 'SHORT'} ${Math.abs(o.qty)} ${o.tradingsymbol} @ ${o.avg.toFixed(2)}` : `  ${o.transaction_type} ${o.lots}L ${o.tradingsymbol}`).join('\n') + '\n\n' +
            (paper ? '📝 PAPER — nothing is sent to Kite.' : SRC ? '⚡ LIVE — the exits will be real MARKET orders on these positions.' : '⚡ LIVE — real MARKET orders will be placed now.'))) return;
        $('edMsg').innerHTML = '<span style="color:#94a3b8">Deploying…</span>';
        try {
            const prods = [...new Set(orders.map(o => o.product))];
            if (SRC && prods.length > 1) throw new Error('Pick positions with one product (all NRML or all MIS)');
            const r = SRC
                ? await fetch(`${API}/api/schedules/harvest-positions`, { method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') },
                    body: JSON.stringify(Object.assign({ legs: orders.map(o => ({ symbol: o.tradingsymbol, qty: o.qty, avg: o.avg })), product: prods[0], exit_after }, h)) })
                : await fetch(`${API}/api/schedules/basket-harvest`, { method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') },
                    body: JSON.stringify({ orders: orders.map(o => ({ tradingsymbol: o.tradingsymbol, transaction_type: o.transaction_type, lots: +o.lots, product: o.product })),
                                           product: orders[0].product, exit_after, harvest: h }) });
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'failed');
            $('edMsg').innerHTML = `<span style="color:#4ade80">✓ Deploying — follow it under Schedules → ${paper ? '📝 Paper' : '⚡ Live'}</span>`;
            if (SRC && window._engClear) window._engClear();
            setTimeout(edClose, 2500);
        } catch (e) { $('edMsg').innerHTML = `<span style="color:#f87171">${String(e.message).replace(/</g, '&lt;')}</span>`; }
    };
})();
