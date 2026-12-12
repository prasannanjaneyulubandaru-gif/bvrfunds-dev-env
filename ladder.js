// 🪜 Ladder Lab (Option Lab) — every ITM × OTM combination of Bear Put Ladder, Bull Call Ladder and both together,
// priced at live LTPs around the balanced ATM. Expiry payoff; odds from a lognormal sized by the ATM straddle. Not a forecast.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : 'https://bvrfunds.top';
    const $ = id => document.getElementById(id);
    const DEF = { NIFTY: ['50,100,150,200', '100,150,200,250,300,400'], BANKNIFTY: ['100,200,300,400', '200,300,400,500,600,800'], SENSEX: ['100,200,300,400', '200,300,400,500,600,800'] };
    const NAMES = { bear: 'Bear Put Ladder', bull: 'Bull Call Ladder', pair: 'Both ladders' };
    const S = { index: 'NIFTY', d: null, metric: 'ev' };
    const rs = v => v == null ? '—' : `${v < 0 ? '−' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}`;
    const lots = () => Math.max(1, +$('ldLots').value || 1);
    const METRICS = {
        ev: { l: 'Expected P&L', f: r => r.ev * lots(), fmt: rs, hi: true },
        pop: { l: 'Chance of profit', f: r => r.pop, fmt: v => `${v.toFixed(0)}%`, hi: true },
        rr: { l: 'EV ÷ max loss', f: r => r.max_loss ? r.ev / -r.max_loss : 0, fmt: v => v.toFixed(2), hi: true },
        debit: { l: 'Debit', f: r => r.debit * lots(), fmt: rs, hi: false },
        loss: { l: 'Max loss', f: r => r.max_loss * lots(), fmt: rs, hi: true },
        be: { l: 'Move to breakeven', f: r => r.be_pct.length ? Math.min(...r.be_pct.map(Math.abs)) : 99, fmt: v => v >= 99 ? '—' : `${v.toFixed(2)}%`, hi: false },
        m1: { l: 'P&L at 1% move', f: r => r.k === 'bull' ? r.at['1'] * lots() : r.k === 'bear' ? r.at['-1'] * lots() : Math.min(r.at['1'], r.at['-1']) * lots(), fmt: rs, hi: true },
        m2: { l: 'P&L at 2% move', f: r => r.k === 'bull' ? r.at['2'] * lots() : r.k === 'bear' ? r.at['-2'] * lots() : Math.min(r.at['2'], r.at['-2']) * lots(), fmt: rs, hi: true },
    };
    function css() {
        if ($('ldCss')) return;
        const s = document.createElement('style'); s.id = 'ldCss';
        s.textContent = `.ld-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 10px; }
        .ld-t { width: 100%; border-collapse: collapse; font-size: 12px; } .ld-t th, .ld-t td { padding: 5px 6px; text-align: right; border-bottom: 1px solid rgba(148,163,184,.12); }
        .ld-t th:first-child, .ld-t td:first-child { text-align: left; } .ld-t th { color: #94a3b8; font-weight: 600; }
        .ld-c { cursor: pointer; } .ld-c:hover { outline: 1px solid #14b8a6; } .ld-c.sel { outline: 2px solid #f59e0b; }
        .ld-in { width: 190px; } .ld-note { font-size: 12px; color: #94a3b8; margin-top: 6px; } .ld-h { font-weight: 700; margin-bottom: 6px; }
        .ld-det { font-size: 12px; } .ld-det td { padding: 3px 6px; }`;
        document.head.appendChild(s);
    }
    const call = (u, b) => fetch(`${API}/api/${u}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') }, body: JSON.stringify(b) }).then(async r => { const t = await r.text(); try { return JSON.parse(t); } catch (e) { throw new Error(r.status === 404 ? 'Server has no Ladder Lab yet — deploy the backend and restart bvrfunds' : `Server error ${r.status}`); } });

    window.initLadder = function (box) {
        css();
        if (box.dataset.built) return;
        box.dataset.built = '1';
        box.innerHTML = `<div class="sc-head"><h3 class="font-bold">🪜 Ladder Lab</h3>
            <div class="text-xs text-gray-400">Every ITM × OTM combination of the three ladders at live prices around the balanced ATM. P&L is at expiry; the odds come from the market's own expected move (ATM straddle). Click a cell to see it, or open it in Simulate.</div></div>
            <div class="sc-card sc-mt"><div class="sc-row">
                <div class="sc-seg" id="ldIdx"><button class="on" data-v="NIFTY">NIFTY</button><button data-v="BANKNIFTY">BANKNIFTY</button><button data-v="SENSEX">SENSEX</button></div>
                <label>Expiry</label><select id="ldExp"></select>
                <label>Lots</label><input id="ldLots" type="number" min="1" value="1" style="width:60px">
                <label>ITM by</label><input id="ldIn" class="ld-in">
                <label>OTM by</label><input id="ldOut" class="ld-in">
                <button id="ldGo" class="sc-sim">Compare</button><span id="ldMsg" class="text-xs text-gray-400"></span></div>
                <div class="sc-row sc-mt"><label>Colour by</label><select id="ldMet">${Object.entries(METRICS).map(([k, m]) => `<option value="${k}">${m.l}</option>`).join('')}</select></div></div>
            <div id="ldOut2"></div>`;
        $('ldIdx').onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$('ldIdx').children].forEach(x => x.classList.toggle('on', x === b)); S.index = b.dataset.v; defaults(); expiries(); };
        $('ldGo').onclick = run;
        $('ldMet').onchange = () => { S.metric = $('ldMet').value; if (S.d) draw(); };
        $('ldLots').oninput = () => { if (S.d) draw(); };
        defaults(); expiries();
    };
    function defaults() { $('ldIn').value = DEF[S.index][0]; $('ldOut').value = DEF[S.index][1]; }
    async function expiries() {
        const d = await call('simulate/strikes', { instrument: S.index });
        if (d.success) $('ldExp').innerHTML = d.expiries.slice(0, 6).map(e => `<option>${e}</option>`).join('');
    }
    const nums = v => [...new Set(v.split(/[\s,]+/).map(Number).filter(x => x > 0))].sort((a, b) => a - b);
    async function run() {
        $('ldMsg').textContent = 'Pricing combinations…';
        try {
            const d = await call('lab/ladders', { index: S.index, expiry: $('ldExp').value, ins: nums($('ldIn').value), outs: nums($('ldOut').value) });
            if (!d.success) throw new Error(d.error);
            Object.entries(d.grid).forEach(([k, g]) => g.forEach(r => { r.k = k; }));
            S.d = d; S.sel = null;
            $('ldMsg').textContent = `${d.index} ${d.spot.toFixed(1)} · ATM ${d.atm} · straddle ${d.straddle.toFixed(1)} (≈ ±${d.move_1sd_pct}% expected move) · lot ${d.lot}`;
            draw();
        } catch (e) { $('ldMsg').innerHTML = `<span class="text-red-400">${e.message}</span>`; }
    }
    function color(v, lo, hi, good) {
        if (hi === lo) return 'transparent';
        let t = (v - lo) / (hi - lo); if (!good) t = 1 - t;
        return t >= .5 ? `rgba(34,197,94,${(t - .5) * .9})` : `rgba(239,68,68,${(.5 - t) * .9})`;
    }
    function heat(k) {
        const d = S.d, g = d.grid[k], M = METRICS[S.metric];
        if (!g.length) return '';
        const ins = [...new Set(g.map(r => r.itm))], outs = [...new Set(g.map(r => r.otm))];
        const vals = g.map(M.f), lo = Math.min(...vals), hi = Math.max(...vals);
        const at = (i, o) => g.find(r => r.itm === i && r.otm === o);
        return `<div class="sc-card"><div class="ld-h">${NAMES[k]} <span class="text-xs text-gray-400">— ${M.l}</span></div>
            <table class="ld-t"><tr><th>ITM ↓ / OTM →</th>${outs.map(o => `<th>${o}</th>`).join('')}</tr>${ins.map(i => `<tr><td>${i}</td>${outs.map(o => {
                const r = at(i, o); if (!r) return '<td>—</td>'; const v = M.f(r);
                const sel = S.sel && S.sel.k === k && S.sel.itm === i && S.sel.otm === o;
                return `<td class="ld-c${sel ? ' sel' : ''}" data-k="${k}" data-i="${i}" data-o="${o}" style="background:${color(v, lo, hi, M.hi)}">${M.fmt(v)}</td>`; }).join('')}</tr>`).join('')}</table></div>`;
    }
    function top() {
        const all = Object.values(S.d.grid).flat().filter(r => r.max_loss < 0);
        const best = (f, n) => [...all].sort((a, b) => f(b) - f(a)).slice(0, n);
        const row = r => `<tr class="ld-c" data-k="${r.k}" data-i="${r.itm}" data-o="${r.otm}"><td>${NAMES[r.k]} ${r.itm}/${r.otm}</td><td>${rs(r.debit * lots())}</td><td>${rs(r.max_loss * lots())}</td><td>${r.be_pct.map(b => `${b > 0 ? '+' : ''}${b}%`).join(' / ') || '—'}</td><td>${r.pop}%</td><td>${rs(r.ev * lots())}</td></tr>`;
        const tbl = (h, rows) => `<div class="sc-card"><div class="ld-h">${h}</div><table class="ld-t"><tr><th>Combo (ITM/OTM)</th><th>Debit</th><th>Max loss</th><th>Breakeven</th><th>P(profit)</th><th>EV</th></tr>${rows.map(row).join('')}</table></div>`;
        return `<div class="ld-grid sc-mt">${tbl('Best expected P&L per ₹ risked', best(r => r.ev / -r.max_loss, 5))}${tbl('Highest chance of profit', best(r => r.pop, 5))}${tbl('Smallest max loss', best(r => r.max_loss, 5))}</div>`;
    }
    function detail() {
        const s = S.sel; if (!s) return '';
        const r = S.d.grid[s.k].find(x => x.itm === s.itm && x.otm === s.otm); if (!r) return '';
        const L = lots();
        return `<div class="sc-card sc-mt"><div class="ld-h">${NAMES[s.k]} · ITM ${r.itm} / OTM ${r.otm} · ${L} lot${L > 1 ? 's' : ''}
            <button id="ldSim" class="sc-sim" style="margin-left:8px">Open in Simulate</button></div>
            <table class="ld-det">${r.legs.map(l => `<tr><td class="${l.sign > 0 ? 'text-green-400' : 'text-red-400'}">${l.sign > 0 ? 'BUY' : 'SELL'}</td><td>${l.symbol}</td><td>${l.price.toFixed(2)}</td></tr>`).join('')}</table>
            <div class="ld-note">Debit ${rs(r.debit * L)} · max loss ${rs(r.max_loss * L)} · breakevens ${r.be.map((b, j) => `${b} (${r.be_pct[j] > 0 ? '+' : ''}${r.be_pct[j]}%)`).join(', ') || '—'} · P(profit) ${r.pop}% · EV ${rs(r.ev * L)}</div>
            <table class="ld-t sc-mt"><tr><th>Move at expiry</th>${S.d.moves.map(m => `<th>${m > 0 ? '+' : ''}${m}%</th>`).join('')}</tr>
            <tr><td>P&L</td>${S.d.moves.map(m => { const v = r.at[String(m)] * L; return `<td class="${v < 0 ? 'text-red-400' : 'text-green-400'}">${rs(v)}</td>`; }).join('')}</tr></table></div>`;
    }
    function draw() {
        $('ldOut2').innerHTML = `<div class="ld-grid sc-mt">${['bear', 'bull', 'pair'].map(heat).join('')}</div><div id="ldDet">${detail()}</div>${top()}
            <div class="ld-note">P&L at expiry from today's LTPs (no slippage or charges). P(profit) and EV assume the index ends where a lognormal sized by today's ATM straddle says — history and skew are ignored, so read them as relative rankings, not promises. Lots here only scale the numbers; nothing is placed.</div>`;
        $('ldOut2').querySelectorAll('.ld-c').forEach(c => c.onclick = () => { S.sel = { k: c.dataset.k, itm: +c.dataset.i, otm: +c.dataset.o }; draw(); $('ldDet').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
        const b = $('ldSim'); if (b) b.onclick = () => {
            const r = S.d.grid[S.sel.k].find(x => x.itm === S.sel.itm && x.otm === S.sel.otm);
            if (r && window.simulateRows) window.simulateRows(r.legs.map(l => ({ symbol: l.symbol, sign: l.sign, lots: lots() })));
        };
    }
})();
