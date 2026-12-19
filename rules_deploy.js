// 🎯 Deploy with rules — places the basket now, exactly as it is, and watches it with optional exit rules:
// the shared Exit panel (exit_rules.js): time, index range, P&L ≥ / ≤, kill switch, profit lock, trailing lock.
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
        m.innerHTML = `<div style="background:#13213a;border:1px solid #1f3a4d;border-radius:12px;padding:16px 18px;max-width:780px;width:100%;color:#e2e8f0;font-size:14px;max-height:92vh;overflow:auto">
            <div style="display:flex;justify-content:space-between;align-items:center"><b>🎯 Deploy with rules · ${orders.length} leg${orders.length > 1 ? 's' : ''}</b>
                <button onclick="document.getElementById('rdModal').remove()" style="background:none;border:0;color:#94a3b8;font-size:18px;cursor:pointer">✕</button></div>
            <div style="color:#94a3b8;font-size:12px;margin-top:4px;font-family:monospace">${orders.map(o => `${o.transaction_type === 'BUY' ? 'B' : 'S'} ${o.lots}L ${o.tradingsymbol}`).join(' · ')}</div>
            <div style="color:#94a3b8;font-size:12px;margin-top:6px">Places the basket now at MARKET (buys first, margin checked). Every exit rule is optional — whichever comes first closes what it placed (never more than you hold).</div>
            <div id="rdFrom" style="color:#5eead4;font-size:12px;margin-top:6px"></div>
            <div data-exit style="margin-top:6px">${ExitRules.html('rd', { und })}</div>
            <div id="rdMsg" style="font-size:12px;margin-top:8px"></div>
            <button id="rdGo" onclick="rdGo()" style="margin-top:12px;width:100%;background:#2563eb;color:#fff;font-weight:800;border:0;border-radius:9px;padding:10px;cursor:pointer">🎯 Deploy now with these rules</button></div>`;
        m.onclick = e => { if (e.target === m) m.remove(); };
        document.body.appendChild(m);
        ExitRules.wire('rd');
        const pf = window.rdPrefill;      // opened from a schedule's ⚡ Deploy now: its exits, if the basket is still that underlying
        if (pf && (pf.index === und || !und)) { ExitRules.set('rd', pf.exit); const h = $('rdFrom'); if (h) h.textContent = `Exits from the schedule: ${pf.name}`; }
        ExitRules.fetchCap('rd', orders.map(o => ({ symbol: o.tradingsymbol, side: o.transaction_type, lots: +o.lots, product: o.product })));
    };
    window.rdGo = async () => {
        if (done) { $('rdModal').remove(); return; }
        if (busy) return;
        const orders = window.BasketManager ? window.BasketManager.getOrders() : [];
        let ex; try { ex = ExitRules.get('rd'); } catch (e) { $('rdMsg').innerHTML = `<span style="color:#f87171">${e.message}</span>`; return; }
        const rules = ExitRules.text(ex, 'index').join(' or ');
        if (!confirm(`Place ${orders.length} leg(s) now with REAL MARKET orders?\n\nExit: ${rules || 'none — manual'}.`)) return;
        busy = true; $('rdMsg').textContent = 'Deploying…';
        try {
            const r = await fetch(`${API}/api/schedules/basket-rules`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') },
                body: JSON.stringify({ product: orders[0].product, exit: ex, name: (pf => pf && orders[0].tradingsymbol.startsWith(pf.index) ? pf.name : undefined)(window.rdPrefill), orders: orders.map(o => ({ tradingsymbol: o.tradingsymbol, transaction_type: o.transaction_type, lots: +o.lots, product: o.product })) }) });
            const t = await r.text(); let d;
            try { d = JSON.parse(t); } catch (e) { throw new Error(r.status === 404 ? 'Server does not have Deploy with rules yet — pull the backend and restart bvrfunds' : `Server error ${r.status}`); }
            if (!d.success) throw new Error(d.error || 'failed');
            done = true; window.rdPrefill = null;
            $('rdMsg').innerHTML = '<span style="color:#4ade80">✓ Deploying in ~2 s — follow it under Schedules → ⚡ Live (🚪 Exit now / ⏹ Stop watching there).</span>';
            const b = $('rdGo'); b.textContent = '✓ Deployed — close'; b.style.background = '#15803d';
        } catch (e) { $('rdMsg').innerHTML = `<span style="color:#f87171">${e.message}</span>`; }
        finally { busy = false; }
    };
})();
