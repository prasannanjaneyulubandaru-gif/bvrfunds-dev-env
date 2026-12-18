// 🎯 Deploy with rules — places the basket now, exactly as it is, and watches it with optional exit rules:
// a time, the index leaving a range (± points from the entry / breakevens / your own low-high), the total P&L ≥ / ≤.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : 'https://bvrfunds.top';
    const $ = id => document.getElementById(id);
    let busy = false, done = false;
    window.rdOpen = function () {
        const orders = window.BasketManager ? window.BasketManager.getOrders() : [];
        if (!orders.length) { alert('The basket is empty'); return; }
        const und = (orders[0].tradingsymbol.match(/^[A-Z&-]+?(?=\d{2}[A-Z0-9])/) || [''])[0] || 'index';
        done = false;
        $('rdModal')?.remove();
        const m = document.createElement('div'); m.id = 'rdModal';
        m.style.cssText = 'position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:12px';
        const inp = 'background:#0b1424;border:1px solid #1f3a4d;color:#e2e8f0;border-radius:6px;padding:5px 8px';
        const row = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px';
        m.innerHTML = `<div style="background:#13213a;border:1px solid #1f3a4d;border-radius:12px;padding:16px 18px;max-width:660px;width:100%;color:#e2e8f0;font-size:14px">
            <div style="display:flex;justify-content:space-between;align-items:center"><b>🎯 Deploy with rules · ${orders.length} leg${orders.length > 1 ? 's' : ''}</b>
                <button onclick="document.getElementById('rdModal').remove()" style="background:none;border:0;color:#94a3b8;font-size:18px;cursor:pointer">✕</button></div>
            <div style="color:#94a3b8;font-size:12px;margin-top:4px;font-family:monospace">${orders.map(o => `${o.transaction_type === 'BUY' ? 'B' : 'S'} ${o.lots}L ${o.tradingsymbol}`).join(' · ')}</div>
            <div style="color:#94a3b8;font-size:12px;margin-top:6px">Places the basket now at MARKET (buys first, margin checked). Every exit rule is optional — whichever comes first closes what it placed (never more than you hold).</div>
            <div style="${row}"><label><input type="checkbox" id="rdAtOn"> At time</label><input id="rdAt" type="time" step="1" value="15:15" style="${inp}"></div>
            <div style="${row}"><label><input type="checkbox" id="rdRngOn"> If ${und} goes outside</label>
                <select id="rdRng" style="${inp}" onchange="rdRngUi()"><option value="points">± points from the entry</option><option value="breakeven">the breakevens (from actual fills)</option><option value="custom">my own range</option></select>
                <span id="rdPts">− <input id="rdDn" type="number" min="1" step="5" value="100" style="${inp};width:80px"> / + <input id="rdUp" type="number" min="1" step="5" value="100" style="${inp};width:80px"></span>
                <span id="rdCus" style="display:none"><input id="rdLo" type="number" step="5" placeholder="low" style="${inp};width:95px"> – <input id="rdHi" type="number" step="5" placeholder="high" style="${inp};width:95px"></span></div>
            <div style="${row}"><label><input type="checkbox" id="rdPHiOn"> If P&amp;L is at or above ₹</label><input id="rdPHi" type="number" step="100" value="1000" style="${inp};width:100px">
                <label><input type="checkbox" id="rdPLoOn"> at or below ₹</label><input id="rdPLo" type="number" step="100" value="-1000" style="${inp};width:100px"></div>
            <div style="${row}"><label><input type="checkbox" id="rdLkOn"> 🔒 Profit lock: once P&amp;L reaches ₹</label><input id="rdLkA" type="number" step="100" value="2000" style="${inp};width:100px">
                <span>exit if it falls back to ₹</span><input id="rdLkF" type="number" step="100" value="1000" style="${inp};width:100px"></div>
            <div style="color:#94a3b8;font-size:12px;margin-top:4px">P&amp;L = total of the legs it filled (any value, negative or 0 too). No rule ticked = it just deploys.</div>
            <div id="rdMsg" style="font-size:12px;margin-top:8px"></div>
            <button id="rdGo" onclick="rdGo()" style="margin-top:12px;width:100%;background:#2563eb;color:#fff;font-weight:800;border:0;border-radius:9px;padding:10px;cursor:pointer">🎯 Deploy now with these rules</button></div>`;
        m.onclick = e => { if (e.target === m) m.remove(); };
        document.body.appendChild(m);
    };
    window.rdRngUi = () => { const v = $('rdRng').value; $('rdPts').style.display = v === 'points' ? '' : 'none'; $('rdCus').style.display = v === 'custom' ? '' : 'none'; };
    window.rdGo = async () => {
        if (done) { $('rdModal').remove(); return; }
        if (busy) return;
        const orders = window.BasketManager ? window.BasketManager.getOrders() : [], ex = {};
        if (['rdPHi', 'rdPLo'].some(k => $(k + 'On').checked && $(k).value.trim() === '')) { $('rdMsg').innerHTML = '<span style="color:#f87171">Fill in the P&amp;L amount you ticked (0 is allowed)</span>'; return; }
        if ($('rdAtOn').checked) ex.at = $('rdAt').value;
        if ($('rdRngOn').checked) {
            ex.range = $('rdRng').value;
            if (ex.range === 'points') { ex.down = $('rdDn').value || null; ex.up = $('rdUp').value || null; }
            if (ex.range === 'custom') { ex.low = $('rdLo').value || null; ex.high = $('rdHi').value || null; }
        }
        if ($('rdPHiOn').checked) ex.pnl_hi = +$('rdPHi').value;
        if ($('rdPLoOn').checked) ex.pnl_lo = +$('rdPLo').value;
        if ($('rdLkOn').checked) {
            if ($('rdLkA').value.trim() === '' || $('rdLkF').value.trim() === '' || +$('rdLkF').value >= +$('rdLkA').value) { $('rdMsg').innerHTML = '<span style="color:#f87171">Profit lock: fill both amounts, exit level below the arming level</span>'; return; }
            ex.lock_arm = +$('rdLkA').value; ex.lock_floor = +$('rdLkF').value;
        }
        const rules = [ex.at && `at ${ex.at}`, ex.range && (ex.range === 'points' ? `${ex.down ? '−' + ex.down : ''}/${ex.up ? '+' + ex.up : ''} pts` : ex.range === 'breakeven' ? 'outside the breakevens' : `outside ${ex.low || '—'}–${ex.high || '—'}`),
            ex.pnl_hi != null && `P&L ≥ ₹${ex.pnl_hi}`, ex.pnl_lo != null && `P&L ≤ ₹${ex.pnl_lo}`, ex.lock_arm != null && `🔒 back to ₹${ex.lock_floor} after ₹${ex.lock_arm}`].filter(Boolean).join(' or ');
        if (!confirm(`Place ${orders.length} leg(s) now with REAL MARKET orders?\n\nExit: ${rules || 'none — manual'}.`)) return;
        busy = true; $('rdMsg').textContent = 'Deploying…';
        try {
            const r = await fetch(`${API}/api/schedules/basket-rules`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') },
                body: JSON.stringify({ product: orders[0].product, exit: ex, orders: orders.map(o => ({ tradingsymbol: o.tradingsymbol, transaction_type: o.transaction_type, lots: +o.lots, product: o.product })) }) });
            const t = await r.text(); let d;
            try { d = JSON.parse(t); } catch (e) { throw new Error(r.status === 404 ? 'Server does not have Deploy with rules yet — pull the backend and restart bvrfunds' : `Server error ${r.status}`); }
            if (!d.success) throw new Error(d.error || 'failed');
            done = true;
            $('rdMsg').innerHTML = '<span style="color:#4ade80">✓ Deploying in ~2 s — follow it under Schedules → ⚡ Live (🚪 Exit now / ⏹ Stop watching there).</span>';
            const b = $('rdGo'); b.textContent = '✓ Deployed — close'; b.style.background = '#15803d';
        } catch (e) { $('rdMsg').innerHTML = `<span style="color:#f87171">${e.message}</span>`; }
        finally { busy = false; }
    };
})();
