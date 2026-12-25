// 🪜 Ladder Lab (Option Lab) — pick one ladder, step the ITM / OTM range with − / +, and get one plain table of
// every combination at live prices: debit, max loss, middle-zone P&L, breakevens, P&L at expiry moves, odds. Not a forecast.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const $ = id => document.getElementById(id);
    const STEP = { NIFTY: 50, BANKNIFTY: 100, SENSEX: 100, BANKEX: 100 };
    const DEF = { NIFTY: [50, 200, 100, 400], BANKNIFTY: [100, 400, 200, 800], SENSEX: [100, 400, 200, 800], BANKEX: [100, 400, 200, 800] };
    const NAMES = { bear: 'Bear Put Ladder', bull: 'Bull Call Ladder', pair: 'Both ladders' };
    const BEYOND = { bear: 'grows below OTM put', bull: 'grows above OTM call', pair: 'grows beyond either OTM' };
    const S = { index: 'NIFTY', kind: 'bear', d: null, sort: 'itm', dir: 1, r: null };
    const rs = v => v == null ? '—' : `${v < 0 ? '−' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}`;
    const pl = v => `<span class="${v < 0 ? 'text-red-400' : 'text-green-400'}">${rs(v)}</span>`;
    const lots = () => Math.max(1, +$('ldLots').value || 1);
    function css() {
        if ($('ldCss')) return;
        const s = document.createElement('style'); s.id = 'ldCss';
        s.textContent = `.ld-wrap { overflow-x: auto; } .ld-t { width: 100%; border-collapse: collapse; font-size: 13px; white-space: nowrap; }
        .ld-t th, .ld-t td { padding: 6px 8px; text-align: right; border-bottom: 1px solid rgba(148,163,184,.12); }
        .ld-t th { color: #94a3b8; font-weight: 600; cursor: pointer; position: sticky; top: 0; background: var(--card-bg, #111827); }
        .ld-t th.on { color: var(--k-14b8a6, #14b8a6); } .ld-t tr:hover td { background: rgba(var(--kr-20-184-166, 20,184,166),.06); }
        .ld-t td.l, .ld-t th.l { text-align: left; } .ld-step { display: inline-flex; align-items: center; gap: 4px; }
        .ld-step button { width: 26px; height: 26px; border: 1px solid var(--border); border-radius: 6px; }
        .ld-step b { min-width: 34px; text-align: center; } .ld-note { font-size: 12px; color: #94a3b8; margin-top: 8px; }
        .ld-sim { font-size: 12px; padding: 2px 8px; border: 1px solid var(--k-14b8a6, #14b8a6); border-radius: 6px; color: var(--k-14b8a6, #14b8a6); }`;
        document.head.appendChild(s);
    }
    const call = (u, b) => fetch(`${API}/api/${u}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') }, body: JSON.stringify(b) })
        .then(async r => { const t = await r.text(); try { return JSON.parse(t); } catch (e) { throw new Error(r.status === 404 ? 'Server has no Ladder Lab yet — deploy the backend and restart bvrfunds' : `Server error ${r.status}`); } });
    const stepper = (id, lbl) => `<label>${lbl}</label><span class="ld-step"><button data-id="${id}" data-d="-1">−</button><b id="${id}"></b><button data-id="${id}" data-d="1">+</button></span>`;

    window.initLadder = function (box) {
        css();
        if (box.dataset.built) return;
        box.dataset.built = '1';
        box.innerHTML = `<div class="sc-head"><h3 class="font-bold">🪜 Ladder Lab</h3>
            <div class="text-xs text-gray-400">Pick a ladder and an ITM / OTM range; every combination is priced at live LTPs around the balanced ATM. Values are at expiry for the lots you set. Click a column to sort.</div></div>
            <div class="sc-card sc-mt"><div class="sc-row">
                <div class="sc-seg" id="ldKind"><button class="on" data-v="bear">Bear Put Ladder</button><button data-v="bull">Bull Call Ladder</button><button data-v="pair">Both ladders</button></div></div>
              <div class="sc-row sc-mt">
                <div class="sc-seg" id="ldIdx"><button class="on" data-v="NIFTY">NIFTY</button><button data-v="BANKNIFTY">BANKNIFTY</button><button data-v="SENSEX">SENSEX</button><button data-v="BANKEX">BANKEX</button></div>
                <label>Expiry</label><select id="ldExp"></select>
                <label>Lots</label><input id="ldLots" type="number" min="1" value="1" style="width:60px"></div>
              <div class="sc-row sc-mt">${stepper('ldI0', 'ITM from')}${stepper('ldI1', 'to')}<span style="width:16px"></span>${stepper('ldO0', 'OTM from')}${stepper('ldO1', 'to')}
                <button id="ldGo" class="sc-sim">Compare</button><span id="ldMsg" class="text-xs text-gray-400"></span></div></div>
            <div id="ldOut2"></div>`;
        const seg = (id, fn) => { $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$(id).children].forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset.v); }; };
        seg('ldKind', v => { S.kind = v; if (S.d) draw(); });
        seg('ldIdx', v => { S.index = v; S.d = null; $('ldOut2').innerHTML = ''; defaults(); expiries(); });
        window.bvrStockSel && window.bvrStockSel('ldIdx', (v, g) => { STEP[v] = g; DEF[v] = [g, 4 * g, 2 * g, 8 * g];
            S.index = v; S.d = null; $('ldOut2').innerHTML = ''; defaults(); expiries(); });
        box.querySelectorAll('.ld-step button').forEach(b => b.onclick = () => {
            const st = STEP[S.index], k = b.dataset.id, v = Math.max(st, +$(k).textContent + st * +b.dataset.d);
            $(k).textContent = v;
            const fix = (lo, hi) => { if (+$(lo).textContent > +$(hi).textContent) $(k === lo ? hi : lo).textContent = v; };
            fix('ldI0', 'ldI1'); fix('ldO0', 'ldO1');
        });
        $('ldGo').onclick = run;
        $('ldLots').oninput = () => { if (S.d) draw(); };
        defaults(); expiries();
    };
    function defaults() { const d = DEF[S.index]; ['ldI0', 'ldI1', 'ldO0', 'ldO1'].forEach((k, j) => { $(k).textContent = d[j]; }); }
    async function expiries() {
        const d = await call('simulate/strikes', { instrument: S.index });
        if (d.success) $('ldExp').innerHTML = d.expiries.slice(0, 6).map(e => `<option>${e}</option>`).join('');
    }
    const range = (a, b) => { const st = STEP[S.index], out = []; for (let x = +a; x <= +b && out.length < 12; x += st) out.push(x); return out; };
    async function run() {
        $('ldMsg').textContent = 'Pricing…';
        try {
            const d = await call('lab/ladders', { index: S.index, expiry: $('ldExp').value,
                ins: range($('ldI0').textContent, $('ldI1').textContent), outs: range($('ldO0').textContent, $('ldO1').textContent) });
            if (!d.success) throw new Error(d.error);
            S.d = d;
            $('ldMsg').textContent = `${d.index} ${d.spot.toFixed(1)} · ATM ${d.atm} · straddle ${d.straddle.toFixed(1)} (≈ ±${d.move_1sd_pct}%) · lot ${d.lot}`;
            draw();
        } catch (e) { $('ldMsg').innerHTML = `<span class="text-red-400">${e.message}</span>`; }
    }
    function draw() {
        const d = S.d, L = lots(), mv = [-3, -2, -1, -0.5, 0.5, 1, 2, 3];
        const cols = [
            ['itm', 'ITM – OTM', r => r.itm, (v, r) => `${r.itm} – ${r.otm}`, 'l'],
            ['debit', 'Debit', r => r.debit * L, rs], ['loss', 'Max loss', r => r.max_loss * L, pl],
            ['mid', 'P&L in middle zone', r => r.mid * L, pl],
            ['be', 'Breakeven', r => r.be_pct.length ? Math.min(...r.be_pct.map(Math.abs)) : 99, (v, r) => r.be.map((b, j) => `${b} (${r.be_pct[j] > 0 ? '+' : ''}${r.be_pct[j]}%)`).join(' / ') || '—'],
            ...mv.map(m => [`m${m}`, `${m > 0 ? '+' : ''}${m}%`, r => r.at[String(m)] * L, pl]),
            ['pop', 'P(profit)', r => r.pop, v => `${v}%`], ['ev', 'Expected P&L', r => r.ev * L, pl],
        ];
        const c = cols.find(x => x[0] === S.sort) || cols[0];
        const rows = [...d.grid[S.kind]].sort((a, b) => (c[2](a) - c[2](b)) * S.dir || a.itm - b.itm || a.otm - b.otm);
        $('ldOut2').innerHTML = `<div class="sc-card sc-mt"><div class="font-bold mb-2">${NAMES[S.kind]} · ${rows.length} combinations · ${L} lot${L > 1 ? 's' : ''} · profit ${BEYOND[S.kind]}</div>
            <div class="ld-wrap"><table class="ld-t"><tr>${cols.map(x => `<th data-s="${x[0]}" class="${x[4] || ''}${x[0] === S.sort ? ' on' : ''}">${x[1]}${x[0] === S.sort ? (S.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}<th></th></tr>
            ${rows.map((r, j) => `<tr>${cols.map(x => `<td class="${x[4] || ''}">${x[3](x[2](r), r)}</td>`).join('')}<td><button class="ld-sim" data-j="${j}">Simulate</button></td></tr>`).join('')}</table></div>
            <div class="ld-note">ITM / OTM = points from the ATM strike (${d.atm}). Middle zone = P&L when the index expires between the ATM and OTM strikes. % columns = P&L at expiry if the index moves that much from ${d.spot.toFixed(0)}. From LTPs, no slippage or charges. P(profit) / Expected P&L use the ATM straddle's expected move and ignore skew — use them to compare rows, not as promises. Nothing is placed.</div></div>`;
        $('ldOut2').querySelectorAll('th[data-s]').forEach(h => h.onclick = () => { S.dir = S.sort === h.dataset.s ? -S.dir : (['itm', 'otm', 'be', 'debit'].includes(h.dataset.s) ? 1 : -1); S.sort = h.dataset.s; draw(); });
        $('ldOut2').querySelectorAll('.ld-sim').forEach(b => b.onclick = () => {
            const r = rows[+b.dataset.j];
            if (window.simulateRows) window.simulateRows(r.legs.map(l => ({ symbol: l.symbol, sign: l.sign, lots: L })));
        });
    }
})();
