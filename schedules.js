// Schedules page — enter a strategy automatically (time / index level / index range) and optionally
// exit it automatically (time and/or index leaving a range, e.g. the breakevens).
// Strikes are resolved on the server when the entry fires. A schedule is for one trading day.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : 'https://bvrfunds.top';
    const $ = id => document.getElementById(id);
    const uid = () => sessionStorage.getItem('user_id');
    const call = (path, method, body) => fetch(`${API}/api/${path}`, { method: method || 'GET',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() }, body: body ? JSON.stringify(body) : undefined }).then(r => r.json());
    const STEP = { NIFTY: 50, BANKNIFTY: 100 };
    const DEFP = { NIFTY: { wing: 200, hedge: 500, in: 50, out: 100 }, BANKNIFTY: { wing: 500, hedge: 800, in: 100, out: 200 } };
    const LBL = { wing: 'Wings ±', hedge: 'Hedge +', in: 'ITM', out: 'OTM' };
    const DIR = { up: '▲ Bullish', down: '▼ Bearish', flat: '◆ Neutral', move: '⇕ Big move' };
    const S = { index: 'NIFTY', key: null, params: {}, spot: null };
    const pool = () => window.STRAT_POOL || {};
    const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const seg = (id, opts, on) => `<div class="sc-seg" id="${id}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === on ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const segVal = id => ($(id).querySelector('.on') || {}).dataset?.v;
    const dayTxt = iso => new Date(iso + 'T00:00:00+05:30').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });

    function relLegs() {
        const st = pool()[S.key];
        if (!st) return [];
        const p = Object.assign({}, DEFP[S.index], S.params, { sk: 'R500' });
        return st.legs(0, p).map(([side, type, k, mult, tag]) => [side, type, k == null ? null : k, mult || 1, tag || '']);
    }
    function form() {
        return { index: S.index, expiry: $('scExp').value, lots: +$('scLots').value || 1, product: $('scProd').value,
                 name: (pool()[S.key] || {}).name, legs: relLegs(), params: S.params };
    }

    function render() {
        const box = $('schedulesPage');
        if (!box || box.dataset.built === '3') return;
        box.dataset.built = '3';
        box.innerHTML = `
        <div class="sc-head"><h2 class="text-lg font-bold">Schedules</h2>
            <div class="text-xs text-gray-400">Enter a strategy automatically, and optionally exit it automatically. Each schedule is for one trading day — made after 15:30 it's for the next one.</div></div>
        <div class="sc-card sc-mt">
            <div class="sc-row"><button id="scStrat" class="sc-pick" type="button"></button>
                ${seg('scIdx', [['NIFTY', 'NIFTY'], ['BANKNIFTY', 'BANKNIFTY']], 'NIFTY')}
                <label>Expiry</label><select id="scExp"></select>
                <label>Lots</label><input id="scLots" type="number" min="1" value="1" style="width:64px">
                <label>Product</label><select id="scProd"><option>NRML</option><option>MIS</option></select>
                <span id="scParams" class="sc-inline"></span></div>
            <div id="scDesc" class="sc-desc"></div>
            <div id="scPreview" class="sc-pv">…</div>
        </div>
        <div class="sc-two">
          <div class="sc-card">
            <div class="sc-sec0">Entry</div>
            <div class="sc-row">${seg('scTrig', [['time', 'At a time'], ['price', 'At index price']], 'time')}</div>
            <div class="sc-row" id="scTimeRow"><label>Time</label><input id="scAt" type="time" min="09:15" max="15:29" value="09:20"></div>
            <div class="sc-row hidden" id="scPriceRow"><label>When <span class="scIdxName">NIFTY</span></label>
                <select id="scOp"><option value="gte">is at or above</option><option value="lte">is at or below</option><option value="between">is between</option></select>
                <input id="scLevel" type="number" step="5" style="width:100px">
                <span id="scHighWrap" class="hidden">and <input id="scHigh" type="number" step="5" style="width:100px"></span>
                <span class="scNow text-xs text-gray-400"></span></div>
          </div>
          <div class="sc-card">
            <div class="sc-sec0">Exit <span class="text-gray-500 font-normal text-xs">optional — whichever comes first</span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="scExAtOn"> At time</label>
                <input id="scExAt" type="time" min="09:15" max="15:29" value="15:15" disabled></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="scExRngOn"> If <span class="scIdxName">NIFTY</span> goes outside</label>
                <select id="scExRng" disabled><option value="breakeven">the breakevens (from actual fills)</option><option value="custom">my own range</option></select>
                <span id="scExCustom" class="hidden"><input id="scExLo" type="number" step="5" placeholder="low" style="width:90px"> –
                    <input id="scExHi" type="number" step="5" placeholder="high" style="width:90px"></span></div>
            <div id="scBeNow" class="text-xs text-gray-400"></div>
          </div>
        </div>
        <div class="sc-card sc-mt">
            <div class="sc-row"><span class="sc-sec0 m-0">Trailing</span>
                <label class="sc-chk"><input type="checkbox" id="scTrail" checked> Auto Trail every leg after it fills</label>
                <label class="sc-chk"><input type="checkbox" id="scTrailHedge"> include hedges</label>
                <span id="scTrailRow" class="sc-inline"><label>Points</label><input id="scTp" type="number" min="1" value="40" style="width:72px">
                <label>Step %</label><input id="scTs" type="number" min="10" max="200" value="50" style="width:64px">
                <label>SL</label><select id="scSl"><option value="SL-M">SL-M</option><option value="SL">SL-L</option></select></span>
                <button id="scGo" class="sc-go">🗓️ Schedule</button></div>
            <div id="scMsg" class="text-xs"></div>
        </div>
        <div class="sc-card sc-mt"><div class="sc-title">Schedules</div><div id="scList" class="text-sm text-gray-400">None yet.</div></div>`;

        const segClick = (id, fn) => $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$(id).children].forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset.v); };
        $('scStrat').onclick = picker;
        segClick('scIdx', v => { S.index = v; document.querySelectorAll('.scIdxName').forEach(e => e.textContent = v); S.params = {}; paramsUi(); loadExpiries(); });
        segClick('scTrig', v => { $('scTimeRow').classList.toggle('hidden', v !== 'time'); $('scPriceRow').classList.toggle('hidden', v !== 'price'); });
        $('scOp').onchange = () => $('scHighWrap').classList.toggle('hidden', $('scOp').value !== 'between');
        $('scExAtOn').onchange = () => { $('scExAt').disabled = !$('scExAtOn').checked; };
        $('scExRngOn').onchange = () => { $('scExRng').disabled = !$('scExRngOn').checked; custom(); };
        const custom = () => $('scExCustom').classList.toggle('hidden', !($('scExRngOn').checked && $('scExRng').value === 'custom'));
        $('scExRng').onchange = custom;
        const trailUi = () => { const on = $('scTrail').checked; $('scTrailRow').classList.toggle('sc-dim', !on); $('scTrailHedge').disabled = !on; };
        $('scTrail').onchange = trailUi;
        ['scExp', 'scLots', 'scProd'].forEach(id => $(id).addEventListener('change', preview));
        $('scGo').onclick = submit;
        S.key = S.key || Object.keys(pool())[0];
        paramsUi();
        loadExpiries();
    }

    function paramsUi() {
        const st = pool()[S.key] || {};
        const rank = Object.keys(pool()).indexOf(S.key) + 1;
        $('scStrat').innerHTML = st.name ? `<span class="st-rank">#${rank}</span> <b>${esc(st.name)}</b>
            <span class="st-dir st-dir-${st.dir}">${DIR[st.dir]}</span><span class="sc-pick-ch">Change ▾</span>` : 'Choose a strategy';
        $('scDesc').textContent = st.sub || '';
        const uses = (st.uses || []).filter(f => f !== 'sk');
        $('scParams').innerHTML = uses.length ? uses.map(f => `<label>${LBL[f]}</label><input type="number" step="${STEP[S.index]}" min="${STEP[S.index]}"
            value="${S.params[f] || DEFP[S.index][f]}" data-f="${f}" style="width:90px">`).join('') : '';
        $('scParams').querySelectorAll('input').forEach(i => i.onchange = () => { S.params[i.dataset.f] = Math.round(+i.value / STEP[S.index]) * STEP[S.index]; preview(); });
        preview();
    }

    async function loadExpiries() {
        try {
            const d = await call('simulate/strikes', 'POST', { instrument: S.index });
            if (!d.success) throw new Error(d.error);
            $('scExp').innerHTML = d.expiries.slice(0, 8).map(e => `<option>${e}</option>`).join('');
            S.spot = d.spot;
            document.querySelectorAll('.scNow').forEach(e => e.textContent = d.spot ? `now ${(+d.spot).toFixed(2)}` : '');
            if (d.spot) { const r = Math.round(d.spot / 5) * 5; $('scLevel').value = r; $('scHigh').value = r + 100; }
        } catch (e) { $('scPreview').textContent = 'Could not load expiries: ' + e.message; }
        preview();
    }

    function preview() {
        clearTimeout(S.pvT);
        S.pvT = setTimeout(async () => {
            if (!$('scExp') || !$('scExp').value) return;
            $('scPreview').innerHTML = '<span class="text-gray-500">Working out legs and margin…</span>';
            try {
                const d = await call('schedules/preview', 'POST', form());
                if (!d.success) throw new Error(d.error);
                const f = v => v == null ? '—' : '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 });
                const be = d.breakevens || [];
                const r = v => v == null ? '—' : Math.round(v);
                S.lastOrders = d.orders;
                $('scPreview').innerHTML = `
                    <div class="sc-pv-legs">${d.orders.map(o => `<span class="${o.transaction_type === 'BUY' ? 'st-b' : 'st-s'}" title="${o.hedge ? 'hedge' : ''}">${o.transaction_type === 'BUY' ? 'B' : 'S'}${o.lots > 1 ? ' ' + o.lots + '×' : ''} ${esc(o.tradingsymbol.replace(/^(NIFTY|BANKNIFTY)/, ''))}${o.hedge ? ' ⛨' : ''}</span>`).join('')}</div>
                    <div class="sc-pv-m">At ${S.index} ${(+d.spot).toFixed(1)} (ATM ${d.atm}) · Required <b>${f(d.required)}</b> · Available <b>${f(d.available)}</b>
                        <span class="${d.sufficient ? 'text-green-400' : 'text-red-400'}">${d.sufficient ? '✓ Sufficient' : '✗ Insufficient'}</span>
                        · for <b>${dayTxt(d.day)}</b>
                        <button class="sc-sim" type="button" onclick="scSimulate()">📈 Simulate</button></div>`;
                $('scBeNow').innerHTML = `Breakevens at current prices: <b class="text-gray-200">${r(be[0])} – ${r(be[1])}</b> · the exit uses the ones from the actual fills.`;
            } catch (e) { $('scPreview').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
        }, 250);
    }

    async function submit() {
        const body = form();
        const kind = segVal('scTrig');
        if (kind === 'time') body.trigger = { kind, at: $('scAt').value };
        else if ($('scOp').value === 'between') body.trigger = { kind, op: 'between', low: +$('scLevel').value, high: +$('scHigh').value };
        else body.trigger = { kind, op: $('scOp').value, level: +$('scLevel').value };
        body.exit = {};
        if ($('scExAtOn').checked) body.exit.at = $('scExAt').value;
        if ($('scExRngOn').checked) {
            body.exit.range = $('scExRng').value;
            if (body.exit.range === 'custom') { body.exit.low = $('scExLo').value || null; body.exit.high = $('scExHi').value || null; }
        }
        body.trail = $('scTrail').checked ? { on: true, hedges: $('scTrailHedge').checked, trail_points: +$('scTp').value,
            trail_step_percent: +$('scTs').value, sl_order_type: $('scSl').value, buffer_percent: 0.005, market_protection: -1 } : { on: false };
        const t = body.trigger;
        const when = t.kind === 'time' ? `at ${t.at}` : t.op === 'between' ? `when ${S.index} is between ${t.low} and ${t.high}`
            : `when ${S.index} is ${t.op === 'gte' ? 'at or above' : 'at or below'} ${t.level}`;
        const ex = [body.exit.at && `at ${body.exit.at}`, body.exit.range && (body.exit.range === 'breakeven' ? 'outside the breakevens' : `outside ${body.exit.low || '—'}–${body.exit.high || '—'}`)].filter(Boolean).join(' or ');
        if (!confirm(`Enter ${body.name} (${S.index} ${body.expiry}, ${body.lots} lot, ${body.product}) ${when}.\n` +
            `Exit: ${ex || 'manual'}.\nTrailing: ${body.trail.on ? `${body.trail.trail_points} pts ${body.trail.sl_order_type}${body.trail.hedges ? ' incl. hedges' : ', hedges excluded'}` : 'off'}.\n\nOrders are placed automatically at MARKET.`)) return;
        try {
            const d = await call('schedules', 'POST', body);
            if (!d.success) throw new Error(d.error);
            $('scMsg').innerHTML = `<span class="text-green-400">✓ Scheduled ${esc(body.name)} ${esc(when)}${ex ? ' · exit ' + esc(ex) : ''}</span>`;
            list(d.schedules);
        } catch (e) { $('scMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    }

    function list(items) {
        const el = $('scList');
        if (!el) return;
        if (!items || !items.length) { el.innerHTML = 'None yet.'; return; }
        const trig = t => t.kind === 'time' ? `⏰ ${t.at}` : t.op === 'between' ? `📈 ${t.low}–${t.high}` : `📈 ${t.op === 'gte' ? '≥' : '≤'} ${t.level}`;
        const exitTxt = (x, r) => !x ? 'manual exit' : [x.at && `⏰ ${x.at}`, x.range === 'breakeven' && `outside BE${r && r.breakevens ? ` ${r.breakevens.map(v => v == null ? '—' : Math.round(v)).join('/')}` : ''}`,
            x.range === 'custom' && `outside ${x.low ?? '—'}–${x.high ?? '—'}`].filter(Boolean).join(' · ');
        const badge = { pending: 'sc-b-p', firing: 'sc-b-f', open: 'sc-b-o', closing: 'sc-b-f', closed: 'sc-b-d', done: 'sc-b-d', failed: 'sc-b-x', cancelled: 'sc-b-c', expired: 'sc-b-c' };
        const label = { open: 'open · watching exit' };
        el.innerHTML = items.slice().reverse().map(s => `<div class="sc-item">
            <div class="sc-item-top"><b>${esc(s.name)}</b> <span class="text-gray-400">${s.index} ${s.expiry} · ${s.lots} lot · ${s.product} · ${dayTxt(s.day)}</span>
                <span class="sc-badge ${badge[s.status] || ''}">${label[s.status] || s.status}</span>
                ${['pending', 'open'].includes(s.status) ? `<button class="sc-x" onclick="scCancel('${s.id}', '${s.status}')">Cancel</button>`
                  : !['firing', 'closing'].includes(s.status) ? `<button class="sc-x sc-del" title="Remove from the list" onclick="scDelete('${s.id}')">🗑 Delete</button>` : ''}</div>
            <div class="sc-item-r">Entry ${trig(s.trigger)} → Exit ${exitTxt(s.exit, s.result)} · Trail ${s.trail && s.trail.on ? `${s.trail.trail_points} pts${s.trail.hedges ? ' +hedges' : ''}` : 'off'}
                ${s.last_price && ['pending', 'open'].includes(s.status) ? `<span class="text-gray-500">(index ${(+s.last_price).toFixed(1)})</span>` : ''}</div>
            ${s.result ? `<div class="sc-res">${s.result.error ? `❌ ${esc(s.result.error)}` :
                `Entered at ATM ${s.result.atm} · ${s.result.placed} placed${s.result.failed ? `, ${s.result.failed} failed` : ''}${s.result.trails != null ? ` · ${s.result.trails} trail(s)` : ''}<br>` +
                (s.result.legs || []).map(l => `${esc(l.symbol)} ${l.status}${l.avg ? ' @ ' + l.avg : ''}${l.error ? ' — ' + esc(l.error) : ''}`).join(' · ')}</div>` : ''}
            ${s.exit_result ? `<div class="sc-res">Exit (${esc(s.exit_result.why)}): ${s.exit_result.exited} leg(s) exited${s.exit_result.failed ? `, ${s.exit_result.failed} failed` : ''}</div>` : ''}
            ${s.note ? `<div class="sc-res">${esc(s.note)}</div>` : ''}
        </div>`).join('');
    }
    async function refresh() { try { const d = await call('schedules'); if (d.success) list(d.schedules); } catch (e) { /* */ } }
    window.scSimulate = () => {
        const rows = (S.lastOrders || []).map(o => ({ symbol: o.tradingsymbol, sign: o.transaction_type === 'SELL' ? -1 : 1, lots: o.lots }));
        if (!rows.length) return;
        if (typeof window.simulateRows === 'function') window.simulateRows(rows);
    };
    window.scDelete = async id => {
        if (!confirm('Remove this schedule from the list?')) return;
        const d = await call('schedules', 'DELETE', { id, remove: true }); if (d.success) list(d.schedules);
    };
    window.scCancel = async (id, st) => {
        if (!confirm(st === 'open' ? 'Stop watching the exit? The positions stay open and you manage them yourself.' : 'Cancel this schedule?')) return;
        const d = await call('schedules', 'DELETE', { id }); if (d.success) list(d.schedules);
    };

    function picker() {
        document.getElementById('scPickPop')?.remove();
        const pop = document.createElement('div');
        pop.id = 'scPickPop'; pop.className = 'st-pop';
        const cur = (pool()[S.key] || {}).dir;
        let tab = cur === 'up' ? 'up' : cur === 'down' ? 'down' : 'flat';
        const all = Object.entries(pool()).map(([k, st], i) => ({ k, st, rank: i + 1 }));
        const col = (title, cls, dirs, t) => `<div class="st-pcol" data-col="${t}"><div class="st-pcol-h ${cls}" data-tab="${t}">${title}</div>${
            all.filter(x => dirs.includes(x.st.dir)).map(({ k, st, rank }) => `
            <div class="st-prow st-${st.dir} sc-prow${k === S.key ? ' sc-on' : ''}" data-k="${k}" role="button" tabindex="0">
                <div class="st-prow-top"><span class="st-rank">#${rank}</span><span class="st-pname">${esc(st.name)}</span>
                    ${st.dir === 'move' ? '<span class="st-dir st-dir-move">⇕ Big move</span>' : ''}${k === S.key ? '<span class="sc-sel">✓ Selected</span>' : ''}</div>
                <div class="st-tag">${esc(st.tag)} · ${esc(st.cat)}</div>
                <div class="st-sub">${esc(st.sub)}</div>
            </div>`).join('')}</div>`;
        const draw = () => {
            pop.innerHTML = `<div class="st-pool" role="dialog">
                <div class="st-pool-h"><b>Choose a strategy to schedule</b><span>${all.length} strategies, ranked</span>
                    <button class="st-mbtn st-mx" data-x="1">Close</button></div>
                <div class="st-mtabs">${[['down', '▼ Bearish', 'st-dir-down'], ['flat', '◆ Neutral', 'st-dir-flat'], ['up', '▲ Bullish', 'st-dir-up']]
                    .map(([d, l, c]) => `<div class="st-pcol-h ${c}${tab === d ? ' on' : ''}" data-tab="${d}">${l}</div>`).join('')}</div>
                <div class="st-pcols" data-tab="${tab}">
                    ${col('▼ Bearish', 'st-dir-down', ['down'], 'down')}
                    ${col('◆ Neutral', 'st-dir-flat', ['flat', 'move'], 'flat')}
                    ${col('▲ Bullish', 'st-dir-up', ['up'], 'up')}
                </div></div>`;
        };
        draw();
        pop.addEventListener('click', e => {
            const h = e.target.closest('.st-pcol-h');
            if (h) { tab = h.dataset.tab; draw(); return; }
            const b = e.target.closest('button');
            if (e.target === pop || (b && b.dataset.x)) return pop.remove();
            const row = e.target.closest('.sc-prow');
            if (row) { S.key = row.dataset.k; S.params = {}; pop.remove(); paramsUi(); }
        });
        document.addEventListener('keydown', function esc_(e) { if (e.key === 'Escape') { pop.remove(); document.removeEventListener('keydown', esc_); } });
        document.body.appendChild(pop);
    }

    window.initSchedules = () => {
        render();
        refresh();
        clearInterval(S.timer);
        S.timer = setInterval(() => { if (!$('schedulesPage').classList.contains('hidden')) refresh(); }, 5000);
        clearInterval(S.pvTimer);
        S.pvTimer = setInterval(() => { if (!$('schedulesPage').classList.contains('hidden')) preview(); }, 30000);
    };
})();
