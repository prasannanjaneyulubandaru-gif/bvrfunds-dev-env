// Schedules page — place a strategy automatically at a time or when the index crosses a level.
// Strikes are resolved on the server when the schedule fires (ATM at that moment + these distances).
// Schedules last for today only.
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
    const S = { index: 'NIFTY', key: null, params: {}, expiries: [], timer: null, pv: null };
    const pool = () => window.STRAT_POOL || {};
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function relLegs() {
        const st = pool()[S.key];
        if (!st) return [];
        const p = Object.assign({}, DEFP[S.index], S.params, { sk: 'R500' });
        return st.legs(0, p).map(([side, type, k, mult, tag]) => [side, type, k == null ? null : k, mult || 1, tag || '']);
    }
    function form() {
        return {
            index: S.index, expiry: $('scExp').value, lots: +$('scLots').value || 1,
            product: $('scProd').value, name: (pool()[S.key] || {}).name, legs: relLegs(), params: S.params,
        };
    }

    function render() {
        const box = $('schedulesPage');
        if (!box || box.dataset.built) return;
        box.dataset.built = '1';
        const groups = [['down', 'Bearish'], ['flat', 'Neutral'], ['move', 'Big move'], ['up', 'Bullish']];
        box.innerHTML = `
        <div class="sc-head"><div><h2 class="text-lg font-bold">Schedules</h2>
            <div class="text-xs text-gray-400">Place a strategy automatically at a time, or when the index crosses a level. Today only — anything not fired by 15:30 expires.</div></div></div>
        <div class="sc-grid">
          <div class="sc-card">
            <div class="sc-row"><label>Strategy</label><button id="scStrat" class="sc-pick" type="button"></button></div>
            <div id="scDesc" class="sc-desc"></div>
            <div class="sc-row"><label>Index</label><div class="sc-seg" id="scIdx"><button data-i="NIFTY" class="on">NIFTY</button><button data-i="BANKNIFTY">BANKNIFTY</button></div>
                <label>Expiry</label><select id="scExp"></select></div>
            <div class="sc-row"><label>Lots</label><input id="scLots" type="number" min="1" value="1" style="width:70px">
                <label>Product</label><select id="scProd"><option>NRML</option><option>MIS</option></select></div>
            <div class="sc-row" id="scParams"></div>
            <div class="sc-sep"></div>
            <div class="sc-row"><label>Trigger</label>
                <div class="sc-seg" id="scTrig"><button data-t="time" class="on">At a time</button><button data-t="price">At index price</button></div></div>
            <div class="sc-row" id="scTimeRow"><label>Time</label><input id="scAt" type="time" min="09:15" max="15:29" value="09:20"></div>
            <div class="sc-row hidden" id="scPriceRow"><label>When ${'<span id="scIdxName">NIFTY</span>'}</label>
                <select id="scOp"><option value="gte">is at or above</option><option value="lte">is at or below</option></select>
                <input id="scLevel" type="number" step="5" style="width:110px"><span id="scSpot" class="text-xs text-gray-400"></span></div>
            <div class="sc-sep"></div>
            <div class="sc-row"><label><input type="checkbox" id="scTrail"> Start Auto Trail on each leg after it fills</label></div>
            <div class="sc-row hidden" id="scTrailRow">
                <label>Points</label><input id="scTp" type="number" min="1" value="40" style="width:80px">
                <label>Step %</label><input id="scTs" type="number" min="10" max="200" value="50" style="width:70px">
                <label>SL</label><select id="scSl"><option value="SL-M">SL-M</option><option value="SL">SL-L</option></select></div>
            <button id="scGo" class="sc-go">🗓️ Schedule</button>
            <div id="scMsg" class="text-xs mt-2"></div>
          </div>
          <div class="sc-card">
            <div class="sc-title">If it fired now</div>
            <div id="scPreview" class="text-sm text-gray-400">…</div>
          </div>
        </div>
        <div class="sc-card mt-3"><div class="sc-title">Today's schedules</div><div id="scList" class="text-sm text-gray-400">None yet.</div></div>`;

        $('scStrat').onclick = picker;
        $('scIdx').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.index = b.dataset.i;
            [...$('scIdx').children].forEach(x => x.classList.toggle('on', x === b)); $('scIdxName').textContent = S.index; S.params = {}; paramsUi(); loadExpiries(); };
        $('scTrig').onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$('scTrig').children].forEach(x => x.classList.toggle('on', x === b));
            $('scTimeRow').classList.toggle('hidden', b.dataset.t !== 'time'); $('scPriceRow').classList.toggle('hidden', b.dataset.t !== 'price'); };
        $('scTrail').onchange = () => $('scTrailRow').classList.toggle('hidden', !$('scTrail').checked);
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
        $('scDesc').innerHTML = st.name ? `<span class="st-dir st-dir-${st.dir}">${DIR[st.dir]}</span> ${esc(st.sub)}` : '';
        const uses = (st.uses || []).filter(f => f !== 'sk');
        $('scParams').innerHTML = uses.length ? uses.map(f => `<label>${LBL[f]}</label><input type="number" step="${STEP[S.index]}" min="${STEP[S.index]}"
            value="${S.params[f] || DEFP[S.index][f]}" data-f="${f}" style="width:90px">`).join('') : '<span class="text-xs text-gray-500">No settings for this strategy.</span>';
        $('scParams').querySelectorAll('input').forEach(i => i.onchange = () => { S.params[i.dataset.f] = Math.round(+i.value / STEP[S.index]) * STEP[S.index]; preview(); });
    }

    async function loadExpiries() {
        try {
            const d = await call('simulate/strikes', 'POST', { instrument: S.index });
            if (!d.success) throw new Error(d.error);
            $('scExp').innerHTML = d.expiries.slice(0, 8).map(e => `<option>${e}</option>`).join('');
            $('scSpot').textContent = d.spot ? `now ${(+d.spot).toFixed(2)}` : '';
            if (!$('scLevel').value && d.spot) $('scLevel').value = Math.round(d.spot / 5) * 5;
        } catch (e) { $('scPreview').textContent = 'Could not load expiries: ' + e.message; }
        preview();
    }

    async function preview() {
        clearTimeout(S.pvT);
        S.pvT = setTimeout(async () => {
            if (!$('scExp').value) return;
            $('scPreview').innerHTML = '<span class="text-gray-500">Working out legs and margin…</span>';
            try {
                const d = await call('schedules/preview', 'POST', form());
                if (!d.success) throw new Error(d.error);
                const f = v => v == null ? '—' : '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 });
                $('scPreview').innerHTML = `
                    <div class="text-xs text-gray-400 mb-2">${S.index} ${(+d.spot).toFixed(2)} · ATM ${d.atm} · strikes are re-worked from the ATM when it fires</div>
                    ${d.orders.map(o => `<div class="sc-leg"><span class="${o.transaction_type === 'BUY' ? 'st-b' : 'st-s'}">${o.transaction_type === 'BUY' ? 'B' : 'S'}</span>
                        ${esc(o.tradingsymbol)} <span class="text-gray-500">× ${o.lots} lot</span></div>`).join('')}
                    <div class="sc-margin"><div>Required <b>${f(d.required)}</b></div><div>Available <b>${f(d.available)}</b></div>
                        <div class="${d.sufficient ? 'text-green-400' : 'text-red-400'}">${d.sufficient ? '✓ Sufficient' : '✗ Insufficient'}</div></div>`;
            } catch (e) { $('scPreview').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
        }, 250);
    }

    async function submit() {
        const kind = $('scTrig').querySelector('.on').dataset.t;
        const body = form();
        body.trigger = kind === 'time' ? { kind, at: $('scAt').value } : { kind, op: $('scOp').value, level: +$('scLevel').value };
        if ($('scTrail').checked) body.trail = { trail_points: +$('scTp').value, trail_step_percent: +$('scTs').value,
            sl_order_type: $('scSl').value, buffer_percent: 0.005, market_protection: -1 };
        const msg = $('scMsg');
        const when = kind === 'time' ? `at ${body.trigger.at}` : `when ${S.index} is ${body.trigger.op === 'gte' ? 'at or above' : 'at or below'} ${body.trigger.level}`;
        if (!confirm(`Schedule ${body.name} (${S.index} ${body.expiry}, ${body.lots} lot, ${body.product}) ${when}?\n\nOrders will be placed automatically at MARKET when it fires.`)) return;
        try {
            const d = await call('schedules', 'POST', body);
            if (!d.success) throw new Error(d.error);
            msg.innerHTML = `<span class="text-green-400">✓ Scheduled ${esc(body.name)} ${esc(when)}</span>`;
            list(d.schedules);
        } catch (e) { msg.innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    }

    function list(items) {
        const el = $('scList');
        if (!el) return;
        if (!items || !items.length) { el.innerHTML = 'None yet.'; return; }
        const trig = t => t.kind === 'time' ? `⏰ ${t.at}` : `📈 ${t.op === 'gte' ? '≥' : '≤'} ${t.level}`;
        const badge = { pending: 'sc-b-p', firing: 'sc-b-f', done: 'sc-b-d', failed: 'sc-b-x', cancelled: 'sc-b-c', expired: 'sc-b-c' };
        el.innerHTML = items.slice().reverse().map(s => `<div class="sc-item">
            <div><b>${esc(s.name)}</b> <span class="text-gray-400">${s.index} ${s.expiry} · ${s.lots} lot · ${s.product}</span>
                ${s.trail ? `<span class="text-gray-400">· trail ${s.trail.trail_points} pts</span>` : ''}</div>
            <div class="sc-item-r"><span>${trig(s.trigger)}${s.last_price && s.status === 'pending' ? ` <span class="text-gray-500">(now ${(+s.last_price).toFixed(1)})</span>` : ''}</span>
                <span class="sc-badge ${badge[s.status] || ''}">${s.status}</span>
                ${s.status === 'pending' ? `<button class="sc-x" onclick="scCancel('${s.id}')">Cancel</button>` : ''}</div>
            ${s.result ? `<div class="sc-res">${s.result.error ? `❌ ${esc(s.result.error)}` :
                `ATM ${s.result.atm} · ${s.result.placed} placed${s.result.failed ? `, ${s.result.failed} failed` : ''}${s.result.trails != null ? ` · ${s.result.trails} trail(s)` : ''}<br>` +
                (s.result.legs || []).map(l => `${esc(l.symbol)} ${l.status}${l.avg ? ' @ ' + l.avg : ''}${l.error ? ' — ' + esc(l.error) : ''}`).join(' · ')}</div>` : ''}
        </div>`).join('');
    }
    async function refresh() { try { const d = await call('schedules'); if (d.success) list(d.schedules); } catch (e) { /* */ } }
    window.scCancel = async id => { if (!confirm('Cancel this schedule?')) return; const d = await call('schedules', 'DELETE', { id }); if (d.success) list(d.schedules); };

    function picker() {
        document.getElementById('scPickPop')?.remove();
        const pop = document.createElement('div');
        pop.id = 'scPickPop'; pop.className = 'st-pop';
        let tab = (pool()[S.key] || {}).dir === 'up' ? 'up' : (pool()[S.key] || {}).dir === 'down' ? 'down' : 'flat';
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
            if (row) { S.key = row.dataset.k; S.params = {}; pop.remove(); paramsUi(); preview(); }
        });
        document.addEventListener('keydown', function esc_(e) { if (e.key === 'Escape') { pop.remove(); document.removeEventListener('keydown', esc_); } });
        document.body.appendChild(pop);
    }

    window.initSchedules = () => {
        render();
        refresh();
        clearInterval(S.timer);
        S.timer = setInterval(() => { if (!$('schedulesPage').classList.contains('hidden')) { refresh(); } }, 5000);
        clearInterval(S.pvTimer);
        S.pvTimer = setInterval(() => { if (!$('schedulesPage').classList.contains('hidden')) preview(); }, 30000);
    };
})();
