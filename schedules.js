// Schedules page — enter a strategy automatically (time / index level / index range) and optionally
// exit it automatically (time and/or index leaving a range, e.g. the breakevens).
// Strikes are resolved on the server when the entry fires. A schedule is for one trading day.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const $ = id => document.getElementById(id);
    const uid = () => sessionStorage.getItem('user_id');
    const call = (path, method, body) => fetch(`${API}/api/${path}`, { method: method || 'GET',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() }, body: body ? JSON.stringify(body) : undefined }).then(r => r.json());
    const STEP = { NIFTY: 50, BANKNIFTY: 100, SENSEX: 100, BANKEX: 100 };
    // strategy distances are kept per underlying, so one underlying's values never carry over to another
    // stocks list monthly contracts only — their expiry rule is locked to Monthly
    const IDXS = ['NIFTY', 'BANKNIFTY', 'SENSEX', 'BANKEX'];
    function expRuleUi(v, ids) {
        ids.forEach(id => { const el = $(id); if (!el) return;
            if (el.dataset.orig == null) el.dataset.orig = el.innerHTML;
            if (IDXS.includes(v)) { if (el.dataset.stock) { el.innerHTML = el.dataset.orig; el.disabled = false; delete el.dataset.stock; } const w = $(id + 'Warn'); if (w) w.classList.add('hidden'); }
            else {    // stocks: monthly contracts only · the Strategy selects also offer hedges this month + sells next month
                const keep = el.value, mix = ['scExpRule', 'sbExpRule'].includes(id);
                el.innerHTML = '<option value="month">Monthly — next month on expiry day</option><option value="nextm">Next monthly</option>' +
                    (mix ? '<option value="mix">Hedges this month · sells next month</option>' : '');
                el.value = [...el.options].some(o => o.value === keep) ? keep : 'month'; el.disabled = false; el.dataset.stock = '1';
                const w = $(id + 'Warn'); if (w) w.classList.toggle('hidden', el.value !== 'mix'); } });
    }
    const P = () => ((S.pmap = S.pmap || {})[S.index] = S.pmap[S.index] || {});
    const DEFP = { NIFTY: { wing: 200, hedge: 500, in: 50, out: 100 }, BANKNIFTY: { wing: 500, hedge: 2500, in: 100, out: 200 }, SENSEX: { wing: 600, hedge: 2500, in: 100, out: 300 }, BANKEX: { wing: 500, hedge: 2500, in: 100, out: 200 } };
    Object.values(DEFP).forEach(d => { d.rbuy = 0; d.rsell = d.in * 4; });   // rockets: buy at ATM, sell 4 ITM steps
    const LBL = { wing: 'Wings ±', hedge: 'Hedge +', in: 'ITM', out: 'OTM', rbuy: 'Buy OTM', rsell: 'Sell ITM' };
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
        const p = Object.assign({}, DEFP[S.index], P(), { sk: 'R500' });
        if (S.adjKey !== S.key + S.index) { S.adj = []; S.mul = []; S.adjKey = S.key + S.index; }
        return st.legs(0, p).map(([side, type, k, mult, tag], i) => [side, type, k == null ? null : typeof k === 'number' ? k + (S.adj[i] || 0) * STEP[S.index] : k, S.mul[i] || mult || 1, tag || '']);
    }
    window.scShift = (i, dir) => { S.adj[i] = (S.adj[i] || 0) + dir; preview(); };
    window.scMul = (i, dir) => { const cur = (relLegs()[i] || [])[3] || 1; S.mul[i] = Math.max(1, Math.min(20, cur + dir)); preview(); };   // lots per leg (× the Lots box)
    function form() {
        return { index: S.index, expiry: $('scExp').value, lots: +$('scLots').value || 1, product: $('scProd').value,
                 name: (pool()[S.key] || {}).name, legs: relLegs(), params: P() };
    }

    const afKeep = () => { try { const v = JSON.parse(localStorage.getItem('bvr_exit_after') || 'null'); if (v && $('scExAfOn')) { $('scExAfOn').checked = !!v.on; $('scExAf').value = v.min || 30; ExitRules.ui('sc'); } } catch (e) { /* */ } };
    function scDefaults() { scDefaults0(); afKeep(); }
    function scDefaults0() {
        if ($('scAt')) $('scAt').value = '09:20:00';
        const nm = ((pool()[S.key] || {}).name || '').toLowerCase();
        const SP = ['spread_pair', 'bear_call', 'bull_put', 'ladder_pair', 'bear_put_ladder', 'bull_call_ladder',
            'rocket_pair', 'put_rocket', 'call_rocket', 'rocket_pair_itm', 'put_rocket_itm', 'call_rocket_itm'];
        if (SP.includes(S.key)) { try { ExitRules.set('sc', { at: '15:29:00', tp_pct: 1.5, kill_pct: 1.5 }); } catch (e) { /* */ } return; }   // spreads · ladders · rockets
        try { ExitRules.set('sc', (nm.includes('long straddle') || nm.includes('long strangle'))
            ? { at: '12:29:00', buy_sl: 10 }              // long straddle
            : { at: '15:29:00', range: 'breakeven', leg_sl: 10, tl_arm: 2, tl_lock: 1, tl_step: 0.5 }); } catch (e) { /* */ }
    }
    function scRevDefaults() { scRevDefaults0(); afKeep(); }
    function scRevDefaults0() {         // your recovery-watch defaults
        try { revSet({ kind: 'reversal', until: '14:00', at_end: 'deploy', layers: { c30: { on: true, cover: 70, cap: 150 }, c60: { on: true, cover: 70, cap: 150 }, day: { on: true, from: '11:15', pct: 50 } } }); } catch (e) { /* */ }
        try { ExitRules.set('sc', { at: '15:29:00', range: 'breakeven', kill_pct: 1.5, tl_arm: 1, tl_lock: 0.5, tl_step: 0.25 }); } catch (e) { /* */ }
    }
    function render() {
        const box = $('schedulesPage');
        if (!box || box.dataset.built === '3') return;
        box.dataset.built = '3';
        box.innerHTML = `
        <div class="sc-head"><h2 class="text-lg font-bold">Schedules · Strategies</h2>
            <div class="text-xs text-gray-400">Enter a strategy automatically, and optionally exit it automatically. Each schedule is for one trading day — made after 15:30 it's for the next one.</div></div>
        <div class="sc-card sc-mt scStratBox">
            <div class="sc-row"><button id="scStrat" class="sc-pick" type="button"></button>
                ${seg('scIdx', [['NIFTY', 'NIFTY'], ['BANKNIFTY', 'BANKNIFTY'], ['SENSEX', 'SENSEX']], 'NIFTY')}
                <label>Expiry</label><select id="scExp"></select>
                <label>Lots</label><input id="scLots" type="number" min="1" value="1" style="width:64px">
                <label>Product</label><select id="scProd"><option>NRML</option><option>MIS</option></select>
                <span id="scParams" class="sc-inline"></span></div>
            <div id="scDesc" class="sc-desc"></div>
            <div id="scPreview" class="sc-pv">…</div>
        </div>
        <div class="scStratBox">
          <div class="sc-card sc-mt">
            <div class="sc-sec0">Entry</div>
            <div class="sc-row">${seg('scTrig', [['time', 'At a time'], ['reversal', 'Recovery watch']], 'time')}</div>
            <div class="sc-row hidden" id="scRevRow"><span class="sc-badge sc-b-o">neutral</span>
                <span><b>Recovery watch</b> on <span class="scIdxName">NIFTY</span> — the first layer that fires enters, once a day</span></div>
            <div class="sc-row hidden scRevL"><label class="sc-chk"><input type="checkbox" id="scRev30" checked> ① 30-min candles</label>
                <span>a closed candle in the opposite colour takes back</span><input id="scRev30c" type="number" min="10" max="200" step="5" value="70" style="width:64px"><span>% to</span><input id="scRev30x" type="number" min="20" max="1000" step="10" value="150" style="width:70px" title="above this the second candle is a breakout, not a recovery — no deploy"><span>% of the one before</span></div>
            <div class="sc-row hidden scRevL"><label class="sc-chk"><input type="checkbox" id="scRev60" checked> ② 60-min candles</label>
                <span>same rule on hourly candles</span><input id="scRev60c" type="number" min="10" max="200" step="5" value="70" style="width:64px"><span>% to</span><input id="scRev60x" type="number" min="20" max="1000" step="10" value="150" style="width:70px" title="above this the second candle is a breakout, not a recovery — no deploy"><span>%</span></div>
            <div class="sc-row hidden scRevL"><label class="sc-chk"><input type="checkbox" id="scRevD" checked> ③ Day range</label>
                <span>from</span><input id="scRevDf" type="time" min="09:20" max="15:15" value="11:15"><span>enters the moment it is back</span>
                <input id="scRevDp" type="number" min="10" max="90" step="5" value="50" style="width:64px"><span>% of the day's range from the latest extreme (live, no candle close)</span></div>
            <div class="sc-row hidden scRevL"><span>Watch until</span><input id="scRevUntil" type="time" min="09:45" max="15:20" value="14:00"><span>then</span>
                <select id="scRevEnd"><option value="skip">skip the day</option><option value="deploy">deploy anyway</option></select>
                <span class="text-xs text-gray-500">candle layers: Telegram heads-up 5 min before a close that is on course · day range deploys at once</span></div>
            <div class="sc-row" id="scTimeRow"><label>Time</label><input id="scAt" type="time" min="09:15" max="15:29" step="1" value="09:20"><span class="text-xs text-gray-500">seconds allowed, e.g. 09:15:30</span></div>
            <div class="sc-row sc-rep"><label class="sc-chk"><input type="checkbox" id="scRep" onchange="repUi('sc')"> 🔁 Repeat on</label>
                <span id="scRepW" class="sc-inline sc-dim">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d, i) => `<label class="sc-chk"><input type="checkbox" class="scDay" value="${i}" checked> ${d}</label>`).join('')}
                <label>at times</label><input id="scTimes" type="text" placeholder="09:15:30, 11:00, 13:30" style="width:230px">
                <label>expiry</label><select id="scExpRule"><option value="nearx">Nearest weekly — next weekly on expiry day</option><option value="near">Nearest weekly</option><option value="next">Next weekly</option><option value="month">Monthly</option><option value="date">The date picked above</option></select>
                <span class="text-xs text-gray-500">each time is its own entry · the expiry rule is kept every day until you Edit it</span>
                <span id="scExpRuleWarn" class="text-xs text-yellow-400 hidden">⚠️ the hedges expire a month before the sells — after this month's expiry the sells are unhedged (bigger margin, open risk) until you exit or roll · the breakeven exit is approximate across two expiries</span></span></div>
            <div class="sc-row hidden" id="scPriceRow"><label>When <span class="scIdxName">NIFTY</span></label>
                <select id="scOp"><option value="gte">is at or above</option><option value="lte">is at or below</option><option value="between">is between</option></select>
                <input id="scLevel" type="number" step="5" style="width:100px">
                <span id="scHighWrap" class="hidden">and <input id="scHigh" type="number" step="5" style="width:100px"></span>
                <span class="scNow text-xs text-gray-400"></span>
                <span class="sc-inline"><button type="button" class="sc-pm" onclick="scSpotPm(-1)" title="spot − points">−</button><input id="scPts" type="number" min="5" step="5" value="100" style="width:72px"><button type="button" class="sc-pm" onclick="scSpotPm(1)" title="spot + points">+</button><span class="text-xs text-gray-500">sets the level to spot ∓ points (between: spot − / spot +)</span></span></div>
          </div>
          <div class="sc-card sc-mt" data-exit>
            <div class="sc-sec0" style="display:flex;align-items:center">Exit <span class="text-gray-500 font-normal text-xs" style="margin-left:6px">optional — whichever comes first</span><span style="flex:1"></span><span title="Leg stop: only that sold leg closes, its hedge stays&#10;⚖️ Other leg to breakeven: once one sold leg is stopped, the other exits if it climbs back to its own fill&#10;🧹 Exit hedges: when both sold legs are out, the bought hedges close too&#10;% rules are measured on the margin Required for these legs" style="cursor:help;font-size:22px;line-height:1;color:var(--primary)">ⓘ</span></div>
            ${ExitRules.html('sc', { und: 'NIFTY' })}
            <div id="scBeNow" class="text-xs text-gray-400"></div>
          </div>
        </div>
        <div class="sc-card sc-mt scStratBox">
            <div class="sc-row">${seg('scPaper', [['paper', '📝 Paper'], ['live', '⚡ Live']], 'paper')}</div>
            <div class="sc-row sc-actbtns"><button id="scNow" class="sc-go sc-half" title="enter right now (market hours) with the same strategy, lots, Paper/Live and exit rules">⚡ Deploy now</button><button id="scGo" class="sc-go sc-half sc-go2">🗓 Schedule</button></div>
            <div id="scMsg" class="text-xs"></div>
        </div>
        <div class="sc-card sc-mt scStratBox">
            <div class="sc-title">Backtest</div>
            <div class="sc-row"><span class="sc-sec0 m-0">One day</span><input id="sbDate" type="date">
                <label>enter at</label><input id="sbAt" type="time" min="09:15" max="15:29" value="09:20">
                <label>expiry</label><select id="sbExpRule"><option value="nearx">nearest weekly — next weekly on expiry day</option><option value="near">nearest weekly</option><option value="next">next weekly</option><option value="pick">the expiry picked above</option></select>
                <button id="sbGo" class="sc-sim" type="button">Run backtest</button>
                <span class="text-xs text-gray-400">uses the strategy, expiry, lots and the Exit rules above, minute by minute · nothing is placed</span></div>
            <div class="sc-row"><span class="sc-sec0 m-0">📅 Range</span><label>from</label><input id="sbFrom" type="date"><label>to</label><input id="sbTo" type="date">
                <label>at times</label><input id="sbTimes" type="text" value="09:20" style="width:200px">
                <button id="sbRGo" class="sc-sim" type="button">Run backtest range</button>
                <span id="sbMsg" class="text-xs text-gray-400">weekdays up to the expiry · each run exits on the first rule hit or at 15:29 (watches last one day)</span></div>
            <div id="sbOut"></div>
        </div>
        <div class="sc-card sc-mt"><div class="sc-title">Schedules</div><div id="scList" class="text-sm text-gray-400">None yet.</div></div>
        <div class="sc-card sc-mt"><details id="prBox" ontoggle="if(this.open && !window.prLoaded) $('prOut') && ($('prOut').innerHTML = '<span class=&quot;text-gray-500&quot;>Press ↻ Refresh to load results</span>')"><summary class="sc-title" style="cursor:pointer">📊 Results</summary>
            <div class="sc-row" id="prTabs"></div>
            <div class="sc-row"><input id="prFrom" type="hidden" value="${(() => { const d = new Date(Date.now() + 5.5 * 36e5); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); })()}"><input id="prTo" type="hidden" value="${new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10)}">
                ${seg('prIdx', [['', 'All'], ['NIFTY', 'NIFTY'], ['BANKNIFTY', 'BANKNIFTY'], ['SENSEX', 'SENSEX']], '')}
                <select id="prStrat" onchange="PR_STRAT = this.value; prDraw()" style="max-width:260px"><option value="">All strategies</option></select>
                <span class="rp-wrap"><button type="button" id="prRange" class="rp-btn" onclick="rpOpen()">📅 <span id="prRangeTxt">Current trading week</span> ▾</button><div id="rpPop" class="rp-pop hidden"></div></span>
                <span style="flex:1"></span>
                <button type="button" class="sc-sim" onclick="prLoad()">↻ Refresh</button></div>
            <div class="text-xs text-gray-400" id="prSum"></div>
            <div id="prCurve"></div><div id="prScore"></div>
            <div id="prOut" class="text-sm text-gray-400">Loading…</div></details></div>`;

        const segClick = (id, fn) => { $(id)._fn = fn; $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$(id).children].forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset.v); }; };
        $('scStrat').onclick = picker;
        segClick('scIdx', v => { S.index = v; expRuleUi(v, ['scExpRule', 'sbExpRule']); document.querySelectorAll('.scIdxName').forEach(e => e.textContent = v); paramsUi(); loadExpiries(); });
        segClick('scTrig', v => { if (v === 'time' && !S._prog) scDefaults(); if (v === 'reversal' && !S._prog) scRevDefaults();
            $('scTimeRow').classList.toggle('hidden', v !== 'time'); $('scPriceRow').classList.toggle('hidden', v !== 'price');
            $('scRevRow').classList.toggle('hidden', v !== 'reversal'); document.querySelectorAll('.scRevL').forEach(e => e.classList.toggle('hidden', v !== 'reversal'));
            const w = ['reversal', 'oi'].includes(v);            // a watch trigger enters once a day by itself — repeat times don't apply
            $('scTimes').classList.toggle('hidden', w); $('scTimes').previousElementSibling.classList.toggle('hidden', w); });
        $('scOp').onchange = () => $('scHighWrap').classList.toggle('hidden', $('scOp').value !== 'between');
        ExitRules.wire('sc'); ExitRules.afterPref('sc'); ExitRules.advPref('sc');
        scDefaults();                 // the form opens on At a time with your 09:20 straddle defaults
        $('prIdx').onclick = e => { const b = e.target.closest('button'); if (!b) return; [...$('prIdx').children].forEach(x => x.classList.toggle('on', x === b)); PR_UND = b.dataset.v; prDraw(); };
        window.bvrStockSel && window.bvrStockSel('prIdx', v => { PR_UND = v; prDraw(); });
        $('scExpRule').addEventListener('change', () => $('scExpRuleWarn').classList.toggle('hidden', $('scExpRule').value !== 'mix'));
        $('scExRng').addEventListener('change', () => { if ($('scExRng').value === 'custom' && S.spot && !$('scExLo').value && !$('scExHi').value) { const r = Math.round(S.spot / 5) * 5; $('scExLo').value = r - 100; $('scExHi').value = r + 100; } });
        ['scExp', 'scLots', 'scProd'].forEach(id => $(id).addEventListener('change', preview));
        $('scGo').onclick = () => submit(false);
        $('scNow').onclick = () => submit(true);
        // NIFTY 50 stock F&O: Stocks ▾ after the index buttons (strike gap from the server; distances in strikes)
        const stk = (v, g) => { STEP[v] = g; DEFP[v] = { in: g, out: 2 * g, wing: 4 * g, hedge: 8 * g, rbuy: 0, rsell: 4 * g }; };
        window.bvrStockSel && window.bvrStockSel('scIdx', (v, g) => { stk(v, g); $('scIdx')._fn(v); });
        segClick('scPaper', () => {});
        $('sbGo').onclick = () => sbRun(false); $('sbRGo').onclick = () => sbRun(true);
        { const d = new Date(Date.now() - 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
          $('sbDate').value = d; $('sbTo').value = d; $('sbFrom').value = new Date(Date.now() - 7 * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10); }
        S.key = S.key || (pool().long_straddle ? 'long_straddle' : pool().short_straddle ? 'short_straddle' : Object.keys(pool())[0]);
        if (!S._defd && !S.editId) { S._defd = true; scDefaults(); }   // once the strategy is known, so Long Straddle gets its own defaults
        paramsUi();
        loadExpiries();
    }

    // 🧩 Strategy tab: the strategy-pool schedule (entry at a time / index price; exit at a time, at the breakevens
    // or outside your own index range, trailing — every exit rule optional).
    window.scSpotPm = dir => {
        if (!S.spot) return; const p = +$('scPts').value || 0, r = Math.round(S.spot / 5) * 5;
        if ($('scOp').value === 'between') { $('scLevel').value = r - p; $('scHigh').value = r + p; }
        else $('scLevel').value = r + dir * p;
    };
    // ── 🧪 Strategy backtest: Option Lab replay data (lab/bt/resolve + lab/bt/data) + this card's exit rules ──
    function sbExit() { const x = ExitRules.get('sc'); if (x.at) x.at = x.at.slice(0, 5); return x; }
    // one run = the backend replay (📦 archive for expired contracts, else Kite) with mode 'rules'
    async function sbOne(f, x, date, at) {
        const d = await call('schedules/wing-backtest', 'POST', { index: f.index, expiry: f.expiry, lots: f.lots, legs: f.legs, day: date, at,
            exit: (() => { let e = (x.at || '15:29').slice(0, 5); if (x.after) { const [h, m] = at.split(':').map(Number), t = h * 60 + m + x.after,
                a2 = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; if (a2 < e) e = a2; } return e > '15:29' ? '15:29' : e; })(), exp_rule: $('sbExpRule').value === 'pick' ? null : $('sbExpRule').value, harvest: { mode: 'rules', rules: x }, trigger: sbTrig(), req: S.req || null });
        if (!d.success) throw new Error(d.error);
        if (d.skipped) throw new Error(((d.events || [])[0] || {}).msg || 'no entry');
        const e = [...d.events].reverse().find(v => /🏁/.test(v.msg));
        return { date, at, d, why: e ? e.msg.replace(/^🏁\s*/, '').replace(/ · P&L.*$/, '') : (x.at ? `time ${x.at}` : 'day end (15:29)') };
    }
    // the Entry card's watch trigger (opposing candles) decides the entry minute in backtests too
    function sbTrig() {
        const k = segVal('scTrig');
        if (k === 'reversal') return revGet();
        return null;
    }
    const SB = { on: false, stop: false };
    // 📦 before a range backtest: offer to download the candles it would otherwise fetch from Kite run by run
    // reach = how far from ATM the legs go (a ±2500 hedge → 2500): the download must cover it, not just the day's range
    const legReach = legs => Math.max(0, ...(legs || []).map(l => typeof l[2] === 'number' ? Math.abs(l[2]) : 0));
    async function dlAsk(index, days, expiry, rule, msg, reach) {
        const body = { index, days, expiry, exp_rule: rule === 'pick' ? null : rule, reach: reach || 0 };
        let c; try { c = await call('schedules/archive-check', 'POST', body); } catch (e) { return; }
        if (!c || !c.success || !c.missing.length) return;
        const n = c.missing.length;
        if (!confirm(`${n} of ${c.total} day(s) of ${index} candles are not downloaded${body.reach ? ` far enough (legs reach ±${body.reach} from ATM)` : ''} — each of those runs fetches them from Kite (slow).\n\n` +
            `OK = download them first (about ${Math.max(1, Math.round(n * 20 / 60))} min), then run fast. Saved for every later backtest too.\nCancel = run now from Kite.`)) return;
        const d = await call('schedules/archive-download', 'POST', body);
        if (!d.success) { msg(`<span class="text-red-400">${esc(d.error)}</span>`); return; }
        for (;;) {
            await new Promise(r => setTimeout(r, 2000));
            const j = ((await call('schedules/archive-download')) || {}).job || {};
            msg(`📦 downloading ${j.done || 0} / ${j.total || n} · ${esc(j.msg || '')} <button type="button" class="sc-x" onclick="dlStop()">■ Stop</button>`);
            if (!j.running) { if ((j.skipped || []).length) alert('Not downloaded:\n' + j.skipped.join('\n')); return; }
        }
    }
    window.dlStop = () => call('schedules/archive-download', 'DELETE');

    async function sbRun(range) {
        if (SB.on) { SB.stop = true; return; }
        let x; try { x = sbExit(); } catch (e) { $('sbMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; return; }
        const f = form(), today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), rule = $('sbExpRule').value;
        if (!f.legs.length) { $('sbMsg').textContent = 'Pick a strategy first'; return; }
        let runs = [];
        if (range && !window._HOL) { try { const h = await call('schedules/holidays'); window._HOL = new Set(h.holidays || []); } catch (e) { window._HOL = new Set(); } }
        if (!range) runs = [[$('sbDate').value, sbTrig() ? '09:16' : $('sbAt').value]];
        else {
            const times = sbTrig() ? ['09:16'] : [...new Set($('sbTimes').value.split(/[\s,]+/).filter(t => /^\d{1,2}:\d{2}(:\d{2})?$/.test(t)).map(t => t.padStart(t.length > 5 ? 8 : 5, '0')))].sort();
            let a = $('sbFrom').value, z = $('sbTo').value; if (a > z) [a, z] = [z, a];
            for (let d = new Date(a + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= z; d = new Date(+d + 86400000)) {
                const ds = d.toISOString().slice(0, 10);
                if (d.getUTCDay() % 6 === 0 || (window._HOL && window._HOL.has(ds)) || ds > today || (rule === 'pick' && ds > f.expiry)) continue;
                times.forEach(t => runs.push([ds, t]));
            }
        }
        if (!runs.length) { $('sbMsg').textContent = range && !$('sbTimes').value.trim() ? 'Add at least one time, e.g. 09:20' : 'No weekdays in that range (on or before today / the expiry), or no valid times (HH:MM or HH:MM:SS)'; return; }
        if (range) await dlAsk(f.index, [...new Set(runs.map(r => r[0]))], f.expiry, rule, h => { $('sbMsg').innerHTML = h; }, legReach(f.legs));
        const rows = [];
        SB.on = true; SB.stop = false; $('sbRGo').textContent = '■ Stop';
        for (const [k, [date, at]] of runs.entries()) {
            if (SB.stop) break;
            $('sbMsg').textContent = `running ${k + 1} of ${runs.length} · ${date} ${at}…`;
            try { rows.push(await sbOne(f, x, date, at)); } catch (e) { rows.push({ date, at, err: e.message }); }
            sbDraw(f, rows, runs.length);
        }
        SB.on = false; $('sbRGo').textContent = 'Run backtest range';
        $('sbMsg').textContent = `${rows.length} run(s) done${SB.stop ? ' (stopped)' : ''}`;
    }
    function sbDraw(f, rows, total) {
        SB.f = f; SB.rows = rows; SB.total = total;
        const rs = v => v == null ? '—' : `<span class="${v >= 0 ? 'text-green-400' : 'text-red-400'}">${v >= 0 ? '+' : '-'}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</span>`;
        rows.forEach(r => { const d = r.d; if (d && !d._net) { d._net = 1; d.gross = d.final; d.final = d.final - (d.charges || 0); } });   // 💸 every number after charges
        const ok = rows.filter(r => r.d), ds = ok.map(r => r.d), sum = ds.reduce((a, d) => a + d.final, 0), chg = ds.reduce((a, d) => a + (d.charges || 0), 0);
        const W2 = [['result', d => d.final], ['best', d => d.max]];
        const pc = (v, c) => `${v >= 0 ? '+' : ''}${(v / c * 100).toFixed(2)}%`;
        // capital a run used: buy-only (long straddle etc.) = the premium paid at entry; with sold legs = the Required margin shown above
        const runCap = d => { const L = d.legs || [], sells = L.some(l => l.side === 'SELL');
            const prem = L.filter(l => l.side !== 'SELL').reduce((a, l) => a + (+l.entry || 0) * (+l.qty || 0), 0);
            return !sells && prem > 0 ? prem : (S.req || d.cap || 0); };
        const wr = (v, fn) => v.length ? Math.round(v.filter(d => fn(d) > 0).length / v.length * 100) : 0;
        const byTime = {}; ok.forEach(r => { (byTime[r.at] = byTime[r.at] || []).push(r.d); });
        $('sbOut').innerHTML = `<div class="sc-res sc-mt">${esc(f.name)} · ${f.index} · ${f.lots} lot</div>
            <div class="lb-cards sc-mt">
                <div class="sc-card"><div class="lb-k">Total · ${ok.length} run(s)</div><div class="lb-v">${rs(sum)}</div><div class="lb-s">after ₹${Math.round(chg).toLocaleString('en-IN')} charges · avg ${rs(ok.length ? sum / ok.length : 0)} per run${rows.length < total ? ` · ${total - rows.length} to go` : ''}</div></div>
                ${W2.map(([l, fn]) => { const up = ds.filter(d => fn(d) > 0).length; return `<div class="sc-card"><div class="lb-k">Win rate · ${l}</div><div class="lb-v">${wr(ds, fn)}%</div><div class="lb-s">${up} up · ${ds.length - up} down</div></div>`; }).join('')}
                <div class="sc-card"><div class="lb-k">Best run</div><div class="lb-v">${rs(ds.length ? Math.max(...ds.map(d => d.final)) : null)}</div></div>
                <div class="sc-card"><div class="lb-k">Worst run</div><div class="lb-v">${rs(ds.length ? Math.min(...ds.map(d => d.final)) : null)}</div></div>
                <div class="sc-card"><div class="lb-k">Sum of best cases</div><div class="lb-v">${rs(ds.reduce((a, d) => a + (d.max || 0), 0))}</div><div class="lb-s">if every run had exited at its best</div></div>
                <div class="sc-card"><div class="lb-k">Sum of worst cases</div><div class="lb-v">${rs(ds.reduce((a, d) => a + (d.min || 0), 0))}</div><div class="lb-s">if every run had exited at its worst</div></div>
            </div>
            ${Object.keys(byTime).length > 1 ? `<div class="sc-card sc-mt bt-mtable"><div class="sc-title">By time of day</div><table><tr><th>Time</th><th>Runs</th><th>Total</th><th>Avg</th>${W2.map(([l]) => `<th>Win · ${l}</th>`).join('')}</tr>
                ${Object.keys(byTime).sort().map(t => { const v = byTime[t], s2 = v.reduce((a, d) => a + d.final, 0);
                    return `<tr><td>${t}</td><td>${v.length}</td><td>${rs(s2)}</td><td>${rs(s2 / v.length)}</td>${W2.map(([, fn]) => `<td>${wr(v, fn)}%</td>`).join('')}</tr>`; }).join('')}</table></div>` : ''}
            <div class="sc-card sc-mt bt-mtable"><table>
                <tr><th>Day</th><th>Time</th><th>${f.index} at entry</th><th>ATM</th><th>Result</th><th>Charges</th><th>Best</th><th>Worst</th><th>Legs</th><th>Ended by</th></tr>
                ${rows.map(r => r.err ? `<tr><td>${dayTxt(r.date)}</td><td>${r.at}</td><td colspan="8" class="text-gray-500">${esc(r.err)}</td></tr>`
                    : `<tr class="hv-brrow" style="cursor:pointer" onclick="sbOpen(${rows.indexOf(r)})"><td>${dayTxt(r.date)}</td><td>${r.d.at.slice(11, 16)}</td><td>${(+r.d.spot).toFixed(1)}</td><td>${r.d.atm} <span class="text-xs text-gray-500">${(r.d.expiry || '').slice(5)}${r.d.source === 'archive' ? ' 📦' : ''}</span></td>
                        <td><b>${rs(r.d.final)}</b></td><td class="text-gray-500">₹${Math.round(r.d.charges || 0)}</td><td>${rs(r.d.max)}</td><td>${rs(r.d.min)}</td><td>${r.d.legs.length}</td><td class="text-gray-400">${esc(r.why)}${/best /.test(r.why || '') || !runCap(r.d) ? '' : ` · best ${pc(r.d.max, runCap(r.d))} · worst ${pc(r.d.min, runCap(r.d))} <span class="text-gray-500">of ₹${Math.round(runCap(r.d)).toLocaleString('en-IN')}</span>`}</td></tr>`).join('')}
            </table></div>
            <div class="text-xs text-gray-500" style="margin-top:4px">📦 = replayed from the saved archive (expired contracts too); otherwise Kite minute data (live contracts only). Fills at the minute close, no slippage · Result is after Zerodha charges (brokerage, STT, exchange, SEBI, stamp, GST). Click a row for its minute chart.</div>`;
        if (rows.length === 1 && total === 1 && rows[0].d) sbOpen(0, true);
    }
    // one run in full: cards + minute chart (net P&L, CE / PE P&L, index) + what happened
    window.sbOpen = (i, single) => {
        const r = (SB.rows || [])[i]; if (!r || !r.d) return;
        const d = r.d, f = SB.f, ser = d.series || [];
        const rs = v => `<b class="${v >= 0 ? 'text-green-400' : 'text-red-400'}">${v >= 0 ? '+' : '-'}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</b>`;
        let chart = '<div class="text-xs text-gray-500">no minutes after entry</div>';
        if (ser.length) {
            const W = 1000, H2 = 260, pl = 64, pr = 56, n = ser.length;
            const P = ser.map(x => x[1]), S2 = ser.map(x => x[2]), CE = ser.map(x => x[3] ?? null), PE = ser.map(x => x[4] ?? null);
            const all = P.concat(CE, PE).filter(v => v != null), sv = S2.filter(v => v != null);
            let a = Math.min(0, ...all), b = Math.max(0, ...all); const mg = (b - a || 1) * .08; a -= mg; b += mg;
            let sa = Math.min(...sv), sb = Math.max(...sv); const sm = (sb - sa || 1) * .08; sa -= sm; sb += sm;
            const X = k => pl + (W - pl - pr) * k / Math.max(1, n - 1), Y = v => 8 + (H2 - 30) * (1 - (v - a) / (b - a)), YS = v => 8 + (H2 - 30) * (1 - (v - sa) / (sb - sa));
            const path = (arr, y) => arr.map((v, k) => v == null ? '' : `${k ? 'L' : 'M'}${X(k).toFixed(1)},${y(v).toFixed(1)}`).join('');
            const ticks = [a, 0, b].map(v => `<text x="2" y="${Y(v) + 4}" font-size="11" fill="#14b8a6">${v < 0 ? '-' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</text>`).join('')
                + [sa, sb].map(v => `<text x="${W - 2}" y="${YS(v) + 4}" font-size="11" text-anchor="end" fill="#f59e0b">${Math.round(v)}</text>`).join('');
            const hrs = ser.map((x, k) => x[0].endsWith(':00') ? `<text x="${X(k)}" y="${H2 - 6}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${x[0]}</text>` : '').join('');
            const x = d.hv || {}, lv = [[x.pnl_hi, '#22c55e', 'target'], [x.pnl_lo, '#ef4444', 'stop']].filter(([v]) => v != null)
                .map(([v, c, l]) => { const yv = Y(v); return yv > 4 && yv < H2 - 22 ? `<line x1="${pl}" x2="${W - pr}" y1="${yv}" y2="${yv}" stroke="${c}" stroke-dasharray="4 4" opacity=".55"/><text x="${pl + 4}" y="${yv - 3}" font-size="10" fill="${c}">${l} ₹${v}</text>` : ''; }).join('');
            const end = `<circle cx="${X(n - 1)}" cy="${Y(P[n - 1])}" r="5" fill="#ef4444"><title>${esc(r.why)}</title></circle>`;
            chart = `<div class="lb-legend"><span><i style="background:var(--k-14b8a6, #14b8a6)"></i>Net P&amp;L (left)</span><span><i style="background:#22d3ee"></i>CE P&amp;L</span><span><i style="background:#f472b6"></i>PE P&amp;L</span><span><i style="background:#f59e0b"></i>${f.index} (right)</span><span><i style="background:#ef4444"></i>exit</span></div>
                <div class="lb-wrap" id="sbC" style="position:relative" onmousemove="sbHover(event);sbDrag(event,'m')" onmouseleave="sbHover(null)" ontouchmove="sbHover(event)" onmousedown="sbDrag(event,'d')" onmouseup="sbDrag(event,'u')">
                <div id="sbSel" style="display:none;position:absolute;top:0;bottom:22px;background:rgba(59,130,246,.12);border-left:1px solid rgba(59,130,246,.6);border-right:1px solid rgba(59,130,246,.6);pointer-events:none"></div>
                <div id="sbTip" style="display:none;position:absolute;top:6px;pointer-events:none;background:#0b1424;border:1px solid #1f3a4d;border-radius:8px;padding:6px 10px;font-family:monospace;font-size:12px;white-space:nowrap;z-index:2"></div>
                <div id="sbLine" style="display:none;position:absolute;top:0;bottom:0;width:1px;background:rgba(148,163,184,.6);pointer-events:none"></div>
                <svg viewBox="0 0 ${W} ${H2}" class="lb-svg" preserveAspectRatio="none">${ticks}
                <line x1="${pl}" x2="${W - pr}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" opacity=".3"/>${lv}
                <path d="${path(S2, YS)}" fill="none" stroke="#f59e0b" stroke-width="1.1" opacity=".6"/>
                <path d="${path(CE, Y)}" fill="none" stroke="#22d3ee" stroke-width="1.3" opacity=".9"/>
                <path d="${path(PE, Y)}" fill="none" stroke="#f472b6" stroke-width="1.3" opacity=".9"/>
                <path d="${path(P, Y)}" fill="none" stroke="#14b8a6" stroke-width="2.2"/>${end}${hrs}</svg></div>`;
        }
        SB.ser = ser; SB.geo = { W: 1000, pl: 64, pr: 56 }; SB.idx = f.index;
        $('sbOut').innerHTML = `${single ? '' : '<div class="sc-row"><button class="sc-sim" type="button" onclick="sbBack()">← back to the range table</button></div>'}
            <div class="sc-res sc-mt">${dayTxt(d.day)} · entry ${d.at.slice(11, 16)} at ${f.index} ${(+d.spot).toFixed(1)} (ATM ${d.atm}, expiry ${d.expiry}${d.source === 'archive' ? ', 📦 archive' : ''}) · ended by ${esc(r.why)}</div>
            <div class="lb-cards sc-mt">
                <div class="sc-card"><div class="lb-k">Result</div><div class="lb-v">${rs(d.final)}</div></div>
                <div class="sc-card"><div class="lb-k">Best during the day</div><div class="lb-v">${rs(d.max)}</div></div>
                <div class="sc-card"><div class="lb-k">Worst during the day</div><div class="lb-v">${rs(d.min)}</div></div>
                <div class="sc-card"><div class="lb-k">Legs</div><div class="lb-v">${d.legs.length}</div></div></div>
            <div class="sc-card sc-mt">${chart}<div id="sbRng" class="text-xs text-gray-500" style="margin-top:6px">drag across the chart to see the high and low of that stretch</div></div>
            <div class="sc-card sc-mt bt-mtable"><table><tr><th>Leg</th><th>Qty</th><th>Entry</th><th>Exit</th><th>P&amp;L</th></tr>
                ${d.legs.map(l => { const sg = l.side === 'SELL' ? -1 : 1, ex = l.exit ?? null;
                    return `<tr><td>${l.side === 'SELL' ? 'S' : 'B'} ${esc(l.symbol)}</td><td>${l.qty}</td><td>${(+l.entry).toFixed(2)}</td><td>${ex != null ? (+ex).toFixed(2) : '—'}</td><td>${ex != null ? rs(sg * (ex - l.entry) * l.qty) : '—'}</td></tr>`; }).join('')}</table></div>
            <div class="sc-card sc-mt"><div class="sc-title">What happened</div>${(d.events || []).map(e => `<div class="text-xs"><span class="text-gray-500">${e.t.slice(0, 5)}</span> ${esc(e.msg)}</div>`).join('')}</div>`;
        if (!single) $('sbOut').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    // 📏 drag-select a stretch: high / low of the index and of each P&L line in it (minute closes)
    const sbK = e => { const box = $('sbC'), ser = SB.ser || [], g = SB.geo; if (!box || !ser.length) return null;
        const rc = box.getBoundingClientRect(), sx = (e.clientX - rc.left) / rc.width * g.W;
        return Math.max(0, Math.min(ser.length - 1, Math.round((sx - g.pl) / (g.W - g.pl - g.pr) * (ser.length - 1)))); };
    window.sbDrag = (e, w) => {
        if (w === 'd') { SB.d0 = sbK(e); SB.drag = true; e.preventDefault(); return; }
        if (!SB.drag) return;
        const a = SB.d0, b = sbK(e); if (a == null || b == null) return;
        const lo = Math.min(a, b), hi = Math.max(a, b), ser = SB.ser, g = SB.geo, box = $('sbC'), rc = box.getBoundingClientRect();
        const px = k => (g.pl + (g.W - g.pl - g.pr) * k / Math.max(1, ser.length - 1)) / g.W * rc.width;
        const sel = $('sbSel'); sel.style.display = ''; sel.style.left = px(lo) + 'px'; sel.style.width = Math.max(1, px(hi) - px(lo)) + 'px';
        if (w === 'u') SB.drag = false;
        if (hi === lo) { if (w === 'u') { sel.style.display = 'none'; $('sbRng').innerHTML = 'drag across the chart to see the high and low of that stretch'; } return; }
        const seg = ser.slice(lo, hi + 1);
        const ext = (i, money) => { const v = seg.map((x, k) => [x[i], x[0]]).filter(x => x[0] != null); if (!v.length) return null;
            const mx = v.reduce((m, x) => x[0] > m[0] ? x : m), mn = v.reduce((m, x) => x[0] < m[0] ? x : m);
            const f = n => money ? `${n < 0 ? '-' : '+'}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}` : (+n).toFixed(2);
            return `high <b>${f(mx[0])}</b> @ ${mx[1]} · low <b>${f(mn[0])}</b> @ ${mn[1]} · range <b>${money ? '₹' + Math.round(mx[0] - mn[0]).toLocaleString('en-IN') : (mx[0] - mn[0]).toFixed(2) + ' pts'}</b>`; };
        const rows = [[SB.idx, ext(2, false)], ['Net P&amp;L', ext(1, true)], ['CE P&amp;L', ext(3, true)], ['PE P&amp;L', ext(4, true)]].filter(r => r[1]);
        $('sbRng').innerHTML = `<b>${seg[0][0]} → ${seg[seg.length - 1][0]}</b> (${seg.length} min, minute closes)` + rows.map(([k, t]) => `<div><span style="display:inline-block;min-width:90px">${k}</span> ${t}</div>`).join('');
    };
    window.sbHover = e => {
        const box = $('sbC'), tip = $('sbTip'), ln = $('sbLine'), ser = SB.ser || [];
        if (!box || !tip) return;
        if (!e || !ser.length) { tip.style.display = ln.style.display = 'none'; return; }
        const pt = e.touches && e.touches[0] ? e.touches[0] : e, rc = box.getBoundingClientRect(), g = SB.geo;
        const sx = (pt.clientX - rc.left) / rc.width * g.W;                 // svg x (stretched to the box width)
        const k = Math.round((sx - g.pl) / (g.W - g.pl - g.pr) * (ser.length - 1));
        if (k < 0 || k >= ser.length) { tip.style.display = ln.style.display = 'none'; return; }
        const x = ser[k], px = (g.pl + (g.W - g.pl - g.pr) * k / Math.max(1, ser.length - 1)) / g.W * rc.width;
        const rv = v => v == null ? '—' : `<b style="color:${v >= 0 ? '#4ade80' : '#f87171'}">${v >= 0 ? '+' : '-'}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</b>`;
        tip.innerHTML = `<b>${x[0]}</b><br>Net P&amp;L ${rv(x[1])}<br>CE ${rv(x[3])} · PE ${rv(x[4])}<br>${SB.idx} ${x[2] != null ? (+x[2]).toFixed(1) : '—'}`;
        ln.style.left = px + 'px'; ln.style.display = 'block'; tip.style.display = 'block';
        tip.style.left = (px + tip.offsetWidth + 16 > rc.width ? px - tip.offsetWidth - 10 : px + 10) + 'px';
    };
    window.sbBack = () => sbDraw(SB.f, SB.rows || [], SB.total || (SB.rows || []).length);

    function paramsUi() {
        const st = pool()[S.key] || {};
        const rank = Object.keys(pool()).indexOf(S.key) + 1;
        $('scStrat').innerHTML = st.name ? `<span class="st-rank">#${rank}</span> <b>${esc(st.name)}</b>
            <span class="st-dir st-dir-${st.dir}">${DIR[st.dir]}</span><span class="sc-pick-ch">Change ▾</span>` : 'Choose a strategy';
        $('scDesc').textContent = st.sub || '';
        const uses = (st.uses || []).filter(f => f !== 'sk');
        $('scParams').innerHTML = uses.length ? uses.map(f => `<label>${LBL[f]}</label><input type="number" step="${STEP[S.index]}" ${['rbuy', 'rsell'].includes(f) ? '' : `min="${STEP[S.index]}"`}
            value="${P()[f] ?? DEFP[S.index][f]}" data-f="${f}" style="width:90px">`).join('') : '';
        $('scParams').querySelectorAll('input').forEach(i => i.onchange = () => { P()[i.dataset.f] = Math.round(+i.value / STEP[S.index]) * STEP[S.index]; preview(); });
        preview();
    }

    async function loadExpiries() {
        try {
            const d = await call('simulate/strikes', 'POST', { instrument: S.index });
            if (!d.success) throw new Error(d.error);
            $('scExp').innerHTML = d.expiries.slice(0, 8).map(e => `<option>${e}</option>`).join('');
            if (S.wantExp) { $('scExp').value = S.wantExp; S.wantExp = null; }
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
            if (!S.pvOk) $('scPreview').innerHTML = '<span class="text-gray-500">Working out legs and margin…</span>';   // the 30 s refresh keeps the old box till the new one is ready, so the page doesn't jump
            try {
                const d = await call('schedules/preview', 'POST', form());
                if (!d.success) throw new Error(d.error);
                const f = v => v == null ? '—' : '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 });
                const be = d.breakevens || [];
                const r = v => v == null ? '—' : Math.round(v);
                S.pvOk = true; S.lastOrders = d.orders; S.req = d.required || null; ExitRules.setCap('sc', S.req);
                $('scPreview').innerHTML = `
                    <div class="bt-legs">${d.orders.map((o, i) => { const k = (relLegs()[i] || [])[2], sell = o.transaction_type === 'SELL';
                        return `<div class="bt-leg ${sell ? 'bk-sell' : 'bk-buy'}"><span class="bk-side">${sell ? 'S' : 'B'}</span>
                        <b>${o.type === 'FUT' ? 'FUT' : o.strike + ' ' + o.type}</b>${typeof k === 'number' && o.type !== 'FUT' ? ` <small>ATM${k ? (k > 0 ? '+' : '') + k : ''}</small>` : ''}${o.hedge ? ' <small>⛨ hedge</small>' : ''}
                        <small>${esc(o.tradingsymbol)}</small><span class="bt-px">${o.ltp != null ? '@ ' + (+o.ltp).toFixed(2) : '—'}</span>
                        ${typeof k === 'number' && o.type !== 'FUT' ? `<span class="tp-stepper"><button type="button" onclick="scShift(${i},-1)">◂</button><button type="button" onclick="scShift(${i},1)">▸</button></span>` : ''}
                        <span class="tp-stepper" title="lots for this leg (× the Lots box)"><button type="button" onclick="scMul(${i},-1)">−</button><small style="padding:0 4px">×${(relLegs()[i] || [])[3] || 1}</small><button type="button" onclick="scMul(${i},1)">+</button></span>
                        ${o.lots > 1 ? `<small>${o.lots} lots</small>` : ''}</div>`; }).join('')}</div>
                    <div class="sc-pv-m">At ${S.index} ${(+d.spot).toFixed(1)} (ATM ${d.atm}) · Required <b>${f(d.required)}</b> · Available <b>${f(d.available)}</b>
                        <span class="${d.sufficient ? 'text-green-400' : 'text-red-400'}">${d.sufficient ? '✓ Sufficient' : '✗ Insufficient'}</span>
                        · for <b>${dayTxt(d.day)}</b>
                        <button class="sc-sim" type="button" onclick="scSimulate()">📈 Simulate</button></div>`;
                $('scBeNow').innerHTML = `Breakevens at current prices: <b class="text-gray-200">${r(be[0])} – ${r(be[1])}</b> · the exit uses the ones from the actual fills.`;
            } catch (e) { $('scPreview').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
        }, 250);
    }

    async function submit(now) {
        const body = form();
        const kind = now ? 'time' : segVal('scTrig');
        if (now) body.trigger = { kind, at: 'now' };
        else if (kind === 'time') body.trigger = { kind, at: $('scAt').value };
        else if (kind === 'reversal') body.trigger = revGet();
        else if ($('scOp').value === 'between') body.trigger = { kind, op: 'between', low: +$('scLevel').value, high: +$('scHigh').value };
        else body.trigger = { kind, op: $('scOp').value, level: +$('scLevel').value };
        body.repeat = !now && ['time', 'reversal', 'oi'].includes(kind) ? repGet('sc') : null;
        try { body.exit = ExitRules.get('sc'); } catch (e) { $('scMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; return; }
        body.trail = { on: false };
        const t = body.trigger;
        const when = now ? 'NOW' : (body.repeat ? (['reversal', 'oi'].includes(t.kind) ? `every ${body.repeat.days.length === 5 ? 'weekday' : body.repeat.days.map(d => DN[d]).join(', ')}, ` : repTxt(body.repeat) + ' ') : '') + (['reversal'].includes(t.kind) ? trigTxt(t, S.index) : t.kind === 'oi' ? `OI tilt at ${t.at}` : '') || (t.kind === 'time' ? `at ${t.at}` : t.op === 'between' ? `when ${S.index} is between ${t.low} and ${t.high}`
            : `when ${S.index} is ${t.op === 'gte' ? 'at or above' : 'at or below'} ${t.level}`);
        body.paper = segVal('scPaper') === 'paper';
        if (body.paper) body.trail = { on: false };
        const x = body.exit;
        const ex = ExitRules.text(x, S.index).join(' or ');
        if (now && S.editId) { $('scMsg').innerHTML = '<span class="text-red-400">Finish or cancel the edit first — Deploy now makes a new run</span>'; return; }
        if (!confirm(`Enter ${body.name} (${S.index} ${body.expiry}, ${body.lots} lot, ${body.product}) ${when}.\n` +
            `Exit: ${ex || 'manual'}.\n\n${body.paper ? '📝 PAPER — nothing is sent to Kite; fills and exits at LTP.' : '⚡ LIVE — orders are placed automatically at MARKET.'}`)) return;
        try {
            if (S.editId) body.replace_id = S.editId;
            const d = await call('schedules', 'POST', body);
            if (!d.success) throw new Error(d.error);
            $('scMsg').innerHTML = `<span class="text-green-400">✓ ${S.editId ? 'Saved changes — ' : ''}Scheduled ${esc(body.name)} ${esc(when)}${ex ? ' · exit ' + esc(ex) : ''}</span>`;
            S.editId = null; $('scGo').textContent = '🗓 Schedule';
            list(d.schedules);
        } catch (e) { $('scMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    }

    // ── 📊 Results: ⚡ Live / 📝 Paper · day → instrument · leg cards (tap a row to fold) ──
    let PR = [], PR_MODE = (() => { try { return localStorage.getItem('pr_mode') || 'paper'; } catch (e) { return 'paper'; } })();
    const PR_SHUT = new Set();
    let PR_STRAT = '';
    const ENTRY_TXT = { reversal: 'Recovery watch', time: 'At a time', price: 'At index price', oi: 'OI tilt' };
    const prStratOf = r => (r.name || '') + ((r.entry || (r.params && r.params.trigger && r.params.trigger.kind)) ? ' · ' + ENTRY_TXT[r.entry || r.params.trigger.kind] : '');
    let PR_UND = '';        // results: '' = every underlying, else NIFTY / BANKNIFTY / SENSEX / a stock
    const PR_START = '2026-12-28';      // results count from Mon 28 Dec (older runs stay in the file, just not shown)
    window.prLoad = async () => {
        const o = $('prOut'); if (!o) return; o.textContent = 'Loading…';
        try { const d = await call('schedules/paper-history'); if (!d.success) throw new Error(d.error);
            PR = (d.runs || []).filter(r => (r.day || '') >= PR_START).map(r => Object.assign(r, { mode: r.mode || 'paper', gross: r.pnl, pnl: (r.pnl || 0) - (r.charges || 0) }));   /* 💸 after charges */ PR.from = PR_START; window.prLoaded = true; prDraw();
        } catch (e) { o.innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    window.prMode = m => { PR_MODE = m; try { localStorage.setItem('pr_mode', m); } catch (e) {} prDraw(); };
    // From after To (or To before From) moves the other one along, so the range never goes empty
    window.prDate = w => { const f = $('prFrom'), t = $('prTo');
        if (f.value && t.value && f.value > t.value) { if (w === 'f') t.value = f.value; else f.value = t.value; } prDraw(); };
    window.prAll = () => { rpSet('', ''); };
    // ── single range picker: presets + a two-month calendar (click start, then end) ──
    const RP = { a: null, view: null, k: 'week' };
    const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const pd = s => new Date(s + 'T00:00:00');
    const nice = s => pd(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    function rpSet(f, t) {
        $('prFrom').value = f; $('prTo').value = t; RP.a = null;
        const nm = { week: 'Current trading week', lweek: 'Last trading week', month: 'Trading month' }[RP.k];
        $('prRangeTxt').textContent = nm ? nm : !f && !t ? 'All dates' : f === t ? pd(f).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
            : `${nice(f)} – ${nice(t)} ${t.slice(0, 4)}`;
        $('rpPop').classList.add('hidden'); prDraw();
    }
    window.rpSet = rpSet;
    window.rpPreset = k => { RP.k = k; const t = new Date(), d = new Date(t), mon = x => { x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
        if (k === 'week') return rpSet(iso(mon(d)), iso(t));
        if (k === 'lweek') { mon(d); d.setDate(d.getDate() - 7); const e = new Date(d); e.setDate(e.getDate() + 4); return rpSet(iso(d), iso(e)); }
        if (k === 'month') { d.setDate(1); return rpSet(iso(d), iso(t)); }
        RP.cal = true; RP.a = null; rpDraw(); };
    window.rpOpen = () => { const p = $('rpPop'); if (!p.classList.contains('hidden')) { p.classList.add('hidden'); return; }
        const f = $('prTo').value || iso(new Date()); RP.view = pd(f.slice(0, 7) + '-01'); RP.view.setMonth(RP.view.getMonth() - 1); RP.a = null; RP.cal = false; rpDraw(); p.classList.remove('hidden'); };
    window.rpNav = n => { RP.view.setMonth(RP.view.getMonth() + n); rpDraw(); };
    window.rpDay = s => { RP.k = null; if (!RP.a) { RP.a = s; rpDraw(); return; } const [f, t] = [RP.a, s].sort(); rpSet(f, t); };
    function rpMonth(m0) {
        const y = m0.getFullYear(), m = m0.getMonth(), first = (new Date(y, m, 1).getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate();
        const f = RP.a || $('prFrom').value, t = RP.a ? RP.a : $('prTo').value, today = iso(new Date());
        let h = `<div class="rp-m"><div class="rp-mh">${m0.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</div><div class="rp-g">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<i>${d}</i>`).join('')}`;
        for (let i = 0; i < first; i++) h += '<span></span>';
        for (let d = 1; d <= n; d++) { const s = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`, wk = [5, 6].includes((first + d - 1) % 7);
            const cls = [s === f || s === t ? 'rp-end' : f && t && s > f && s < t ? 'rp-in' : '', s === today ? 'rp-today' : '', wk ? 'rp-wk' : '', s > today ? 'rp-fut' : ''].join(' ');
            h += s > today ? `<span class="${cls}">${d}</span>` : `<button type="button" class="${cls}" onclick="rpDay('${s}')">${d}</button>`; }
        return h + '</div></div>';
    }
    function rpDraw() {
        const v2 = new Date(RP.view); v2.setMonth(v2.getMonth() + 1);
        $('rpPop').innerHTML = `<div class="rp-pre">${[['week', 'Current trading week'], ['lweek', 'Last trading week'], ['month', 'Trading month'], ['custom', 'Custom range…']]
            .map(([k, l]) => `<button type="button" class="${k === 'custom' && RP.cal ? 'on' : ''}" onclick="rpPreset('${k}')">${l}</button>`).join('')}</div>
            ${!RP.cal ? '' : `<div class="rp-cal"><div class="rp-nav"><button type="button" onclick="rpNav(-1)">◂</button><span class="text-xs text-gray-400">${RP.a ? 'now pick the end date' : 'pick the start date'}</span><button type="button" onclick="rpNav(1)">▸</button></div>
            <div class="rp-ms">${rpMonth(RP.view)}${rpMonth(v2)}</div></div>`}`;
    }
    document.addEventListener('mousedown', e => { const p = $('rpPop'); if (p && !p.classList.contains('hidden') && !e.target.closest('.rp-wrap')) p.classList.add('hidden'); });
    const prRs = v => `<b class="${v >= 0 ? 'text-green-400' : 'text-red-400'}">${v >= 0 ? '+' : '-'}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</b>`;
    const prKey = (r, i) => (r.id || `${r.day}|${r.name}|${i}`).replace(/['"\\]/g, '');
    window.prTog = k => { if (PR_SHUT.has(k)) PR_SHUT.delete(k); else PR_SHUT.add(k); prDraw(); };
    function prCards(r) {
        if (!r.legs || !r.legs.length) return `<div class="text-xs text-gray-500" style="margin:6px 0 10px"><button class="sc-x sc-ed" style="font-size:11px" onclick="event.stopPropagation();prParams(${(window._PRR = window._PRR || []).push(r) - 1})">ⓘ Params</button> No leg detail saved for this day — only the total${r.why ? ' · ' + esc(r.why) : ''}</div>`;
        const sg = l => l.side === 'SELL' ? -1 : 1;
        const pi = (window._PRR = window._PRR || []).push(r) - 1;
        return `<div class="text-xs text-gray-400" style="margin:6px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="sc-x sc-ed" style="font-size:11px" onclick="event.stopPropagation();prParams(${pi})">ⓘ Params</button><span>${r.expiry ? 'expiry ' + esc(r.expiry) + ' · ' : ''}${r.entered ? 'entered ' + esc(r.entered) + ' → ' : ''}closed ${esc(r.time || '')}${r.why ? ' — ' + esc(r.why) : ''}${r.charges ? ` · gross ${prRs(r.gross)} − ₹${Math.round(r.charges)} charges` : ''}${r.slippage != null ? ` · slippage ${prRs(-r.slippage)}` : ''}${r.mode === 'live' ? ' · exit prices are the LTP at the exit (your Kite fills may differ slightly)' : ''}</span></div>
            <div class="pr-legs" style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px">${r.legs.map(l => {
            const pm = l.exit != null && l.entry ? sg(l) * (l.exit - l.entry) / l.entry * 100 : null;
            const sym = esc(l.symbol.replace(/^[A-Z&-]+?\d{2}(?:[A-Z]{3}|[1-9OND]\d{2})/, ''));
            return `<div class="hv-card ${l.side === 'SELL' ? 'hv-short' : 'hv-long'} hv-done${l.pnl == null ? '' : l.pnl >= 0 ? ' hv-up' : ' hv-dn'}">
                <div class="hv-c1"><b>${sym}</b> <span class="hv-tag">${l.side === 'SELL' ? 'S' : 'B'} ${l.qty}</span></div>
                <div class="hv-c2">${(+l.entry).toFixed(2)} → <b>${l.exit != null ? (+l.exit).toFixed(2) : '—'}</b></div>
                <div class="hv-c3">${l.pnl == null ? '—' : prRs(l.pnl)}</div>
                <div class="hv-c4">premium ${pm == null ? '—' : (pm >= 0 ? '+' : '') + pm.toFixed(1) + '%'}</div></div>`; }).join('')}</div>`;
    }
    // 📉 running total by day + deepest dip from the peak
    function prCurve(R) {
        const byDay = {}; R.forEach(r => { byDay[r.day] = (byDay[r.day] || 0) + r.pnl; });
        const days = Object.keys(byDay).sort(); if (days.length < 2) { $('prCurve').innerHTML = ''; return; }
        let run = 0, peak = 0, dd = 0, ddDay = ''; const pts = days.map(d => { run += byDay[d]; if (run > peak) peak = run; if (peak - run > dd) { dd = peak - run; ddDay = d; } return run; });
        const W = 900, H = 120, lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), y = v => H - 8 - (v - lo) / ((hi - lo) || 1) * (H - 16), x = i => 10 + i * (W - 20) / (pts.length - 1);
        const c = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#1d4ed8';
        $('prCurve').innerHTML = `<div class="sc-card sc-mt"><div class="sc-row" style="margin:0"><b>Running total</b><span style="flex:1"></span><span class="text-xs">now ${prRs(run)} · peak ${prRs(peak)} · deepest dip <b style="color:#dc2626">−₹${Math.round(dd).toLocaleString('en-IN')}</b>${ddDay ? ' (to ' + esc(dayTxt(ddDay)) + ')' : ''}</span></div>
            <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:120px"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#9ca3af" stroke-dasharray="4 4"/>
            <polyline fill="none" stroke="${c}" stroke-width="2.5" points="${pts.map((v, i) => x(i) + ',' + y(v)).join(' ')}"/>
            ${pts.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="${byDay[days[i]] >= 0 ? c : '#dc2626'}"><title>${days[i]}: ${byDay[days[i]] >= 0 ? '+' : '−'}₹${Math.abs(Math.round(byDay[days[i]]))} · total ₹${Math.round(v)}</title></circle>`).join('')}</svg></div>`;
    }
    // 🏁 one row per strategy · entry: paper vs live side by side
    function prScore(R) {
        const f = $('prFrom').value, t = $('prTo').value;
        const all = PR.filter(r => (!f || r.day >= f) && (!t || r.day <= t) && (!PR_UND || r.index === PR_UND));
        const keys = [...new Set(all.map(prStratOf))].sort(); if (!keys.length) { $('prScore').innerHTML = ''; return; }
        const st = v => { if (!v.length) return null; const w = v.filter(r => r.pnl > 0), l = v.filter(r => r.pnl <= 0), s2 = v.reduce((a, r) => a + r.pnl, 0);
            return { n: v.length, wr: Math.round(w.length / v.length * 100), aw: w.length ? w.reduce((a, r) => a + r.pnl, 0) / w.length : 0, al: l.length ? l.reduce((a, r) => a + r.pnl, 0) / l.length : 0,
                worst: Math.min(...v.map(r => r.pnl)), tot: s2, slip: v.some(r => r.slippage != null) ? v.reduce((a, r) => a + (r.slippage || 0), 0) / v.filter(r => r.slippage != null).length : null }; };
        const cell = x => !x ? '<td colspan="6" class="text-gray-500">—</td>' : `<td>${x.n}</td><td>${x.wr}%</td><td>${prRs(x.aw)} / ${prRs(x.al)}</td><td>${prRs(x.worst)}</td><td><b>${prRs(x.tot)}</b></td><td>${x.slip == null ? '—' : prRs(-x.slip)}</td>`;
        $('prScore').innerHTML = `<div class="sc-card sc-mt bt-mtable"><div class="sc-title">Scorecard <span class="text-xs text-gray-500">after est. charges · avg win / avg loss · slippage = planned vs filled per run (live)</span></div><table>
            <tr><th rowspan="2">Strategy · entry</th><th colspan="6">📝 Paper</th><th colspan="6">⚡ Live</th></tr>
            <tr>${['Runs', 'Win', 'Avg W / L', 'Worst', 'Total', 'Slip'].map(h => `<th>${h}</th>`).join('').repeat(2)}</tr>
            ${keys.map(k => `<tr${k === PR_STRAT ? ' style="font-weight:700"' : ''}><td style="cursor:pointer" onclick="PR_STRAT='${k.replace(/'/g, "\\'")}'; prDraw()">${esc(k)}</td>${cell(st(all.filter(r => prStratOf(r) === k && r.mode === 'paper')))}${cell(st(all.filter(r => prStratOf(r) === k && r.mode === 'live')))}</tr>`).join('')}
        </table></div>`;
    }
    window.prDraw = () => {
        window._PRR = [];
        const o = $('prOut'); if (!o) return;
        const f = $('prFrom').value, t = $('prTo').value, cnt = m => PR.filter(r => r.mode === m).length;
        $('prTabs').innerHTML = [['live', '⚡ Live'], ['paper', '📝 Paper']].map(([m, l]) =>
            `<button type="button" class="pr-tab" style="flex:1;padding:8px;font-weight:700;border-radius:6px;border:1px solid ${PR_MODE === m ? 'var(--primary)' : 'var(--border)'};background:${PR_MODE === m ? 'var(--primary)' : 'transparent'};color:${PR_MODE === m ? '#fff' : 'var(--text-primary)'}" onclick="prMode('${m}')">${l} <small style="color:inherit;opacity:.8">${cnt(m)}</small></button>`).join('');
        const ss = [...new Set(PR.filter(r => r.mode === PR_MODE).map(prStratOf))].sort(), sel = $('prStrat');
        if (sel) { sel.innerHTML = '<option value="">All strategies</option>' + ss.map(x => `<option${x === PR_STRAT ? ' selected' : ''}>${esc(x)}</option>`).join(''); if (!ss.includes(PR_STRAT)) PR_STRAT = ''; }
        const R = PR.filter(r => r.mode === PR_MODE && (!PR_STRAT || prStratOf(r) === PR_STRAT) && (!f || r.day >= f) && (!t || r.day <= t) && (!PR_UND || r.index === PR_UND));
        if (!R.length) { o.innerHTML = `<div class="text-gray-400" style="padding:10px 0">No finished ${PR_MODE} runs${PR_UND ? ' for ' + esc(PR_UND) : ''}${f || t ? ' in these dates' : ' yet'}.</div>`; $('prSum').textContent = ''; return; }
        const tot = R.reduce((a, r) => a + r.pnl, 0), w = R.filter(r => r.pnl > 0).length, chg = R.reduce((a, r) => a + (r.charges || 0), 0);
        $('prSum').innerHTML = `${f || t ? `${f || PR.from} → ${t || 'today'}` : 'From ' + (PR.from || '')} · ${R.length} run${R.length > 1 ? 's' : ''} · ${w} won · total ${prRs(tot)} <span class="text-gray-500">after ₹${Math.round(chg).toLocaleString('en-IN')} est. charges</span>`;
        prCurve(R); prScore(R);
        const days = {}; R.forEach((r, i) => (days[r.day] = days[r.day] || []).push([r, i]));
        o.innerHTML = Object.keys(days).sort().reverse().map(day => {
            const rows = days[day], dt = rows.reduce((a, [r]) => a + r.pnl, 0);
            return `<div style="border-top:1px solid var(--pr-bar-b, #1f3a4d);padding:10px 0">
                <div class="sc-row" style="margin:0"><b>${dayTxt(day)}</b><span style="flex:1"></span>${prRs(dt)}</div>
                ${rows.map(([r, i]) => { const k = prKey(r, i), on = !PR_SHUT.has(k);
                    return `<div onclick="prTog('${k}')" style="cursor:pointer;display:flex;gap:10px;align-items:center;padding:7px 10px;margin-top:6px;border-radius:8px;background:var(--pr-bar, #0f1b2d);border:1px solid var(--pr-bar-b, #1f3a4d)" class="pr-bar">
                        <span>${on ? '▾' : '▸'}</span><b>${esc(r.index || '')}</b><span class="text-gray-300">${esc(prStratOf(r))}</span><span style="flex:1"></span>${prRs(r.pnl)}</div>
                        ${on ? prCards(r) : ''}`; }).join('')}</div>`; }).join('');
    };

    const OPEN_TL = new Set();
    window.scTl = d => { if (d.open) OPEN_TL.add(d.dataset.tl); else OPEN_TL.delete(d.dataset.tl); };
    window.scTlCopy = (id, btn) => { const s = (S.items || []).find(x => x.id === id), st = s && (s.result || {}).hv; if (!st) return;
        const txt = `${s.name} · ${s.day}\n` + (st.events || []).map(e => `${e.t} ${e.msg}`).join('\n');
        const done = ok => { btn.textContent = ok ? '✓ copied' : '⚠️ copy blocked'; setTimeout(() => { btn.textContent = '📋 Copy'; }, 2500); };
        try { navigator.clipboard.writeText(txt).then(() => done(true), () => done(false)); } catch (e) { done(false); } };
    let SC_TAB = (() => { try { return localStorage.getItem('sc_tab') || 'rep'; } catch (e) { return 'rep'; } })();
    window.scTab = k => { SC_TAB = k; try { localStorage.setItem('sc_tab', k); } catch (e) {} list(S.items); };
    const trig = t => !t ? '—' : trig_(t);
    const trig_ = t => t.kind === 'oi' ? `📊 OI tilt read at ${t.at}` : ['reversal'].includes(t.kind) ? '🎯 ' + trigTxt(t) : t.kind === 'time' ? `⏰ ${t.at}` : t.op === 'between' ? `📈 ${t.low}–${t.high}` : `📈 ${t.op === 'gte' ? '≥' : '≤'} ${t.level}`;
    const exitTxt = (x, r) => !x ? 'manual exit' : [x.after && !x.at && `⏱ ${x.after} min after entry`, x.at && `⏰ ${x.at}`, x.range === 'breakeven' && `outside BE${r && r.breakevens ? ` ${r.breakevens.map(v => v == null ? '—' : Math.round(v)).join('/')}` : ''}`,
            x.range === 'custom' && `outside ${x.low ?? '—'}–${x.high ?? '—'}`, x.range === 'points' && `entry −${x.down ?? '—'} / +${x.up ?? '—'} pts`,
            x.pnl_hi != null && `P&L ≥ ₹${x.pnl_hi}`, x.pnl_lo != null && `P&L ≤ ₹${x.pnl_lo}`,
            x.lock_arm != null && `🔒 ₹${x.lock_arm}→₹${x.lock_floor}`, x.lock_pct_arm != null && `🔒 ${x.lock_pct_arm}%→${x.lock_pct_floor}%`, x.kill_pct != null && `🛑 −${x.kill_pct}%`,
            x.tl_arm != null && `📈 ${x.tl_arm}%/${x.tl_lock}% +${x.tl_step}%`].filter(Boolean).join(' · ');

    // 📋 Parameters modal: a schedule's settings, or what a finished run landed and exited with
    const EXPR = { nearx: 'nearest weekly (next on expiry day)', near: 'nearest weekly', next: 'next weekly', month: 'monthly', nextm: 'next monthly', mix: 'hedges this month · sells next month', date: 'fixed date' };
    function pmShow(title, secs) {
        let m = $('pmModal'); if (m) m.remove();
        m = document.createElement('div'); m.id = 'pmModal';
        m.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px';
        m.onclick = e => { if (e.target === m) m.remove(); };
        m.innerHTML = `<div style="background:var(--bg-card,#fff);color:var(--text-primary);border:1px solid var(--border);border-top:4px solid var(--primary);border-radius:12px;max-width:760px;width:100%;max-height:86vh;overflow:auto;padding:18px 20px">
            <div class="sc-row" style="margin:0 0 10px"><b style="font-size:16px">${title}</b><span style="flex:1"></span><button class="sc-x" onclick="document.getElementById('pmModal').remove()">✕</button></div>
            ${secs.filter(x => x[1]).map(([h, b]) => `<div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:10px"><div style="font-weight:800;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--primary);margin-bottom:6px">${h}</div><div style="font-size:13px;line-height:1.6">${b}</div></div>`).join('')}</div>`;
        document.body.appendChild(m);
        document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { m.remove(); document.removeEventListener('keydown', k); } });
    }
    const kv = o => o && Object.keys(o).length ? Object.entries(o).map(([k, v]) => `${esc(k)} <b>${esc(String(v))}</b>`).join(' · ') : '';
    window.scParams = id => { const s = (S.items || []).find(x => x.id === id); if (!s) return;
        const hv = (s.harvest || {}).on ? s.harvest : null;
        pmShow(`📋 ${esc(s.name)} · ${esc(s.index)}`, [
            ['Contract', `${s.lots} lot · ${esc(s.product)} · ${s.repeat ? esc(EXPR[s.repeat.exp_rule] || ('expiry #' + ((s.repeat.exp_pos || 0) + 1))) : 'expiry ' + esc(s.expiry || '')}${s.repeat ? ' · ' + esc(repTxt(s.repeat)) : ' · ' + esc(dayTxt(s.day))}`],
            ['Mode', `${s.paper || (hv && hv.paper) ? '📝 Paper' : '⚡ Live'}${hv ? ' · engine ' + esc(hv.mode || '') : ''}`],
            ['Entry', s.repeat && !['reversal', 'oi'].includes((s.trigger || {}).kind) ? '🔁 ' + esc(s.repeat.times.join(', ')) : esc(trig(s.trigger))],
            ['Exit', esc(exitTxt(s.exit, s.result))],
            ['Trail', s.trail && s.trail.on ? `${s.trail.trail_points} pts · step ${s.trail.trail_step || '—'}%${s.trail.hedges ? ' · +hedges' : ''} · 👀 watch, exits with Smart exit` : 'off'],
            ['Strategy settings', kv(s.params)]]); };
    window.prParams = i => { const r = (window._PRR || [])[i]; if (!r) return; const p = r.params;
        if (!p) { pmShow(`📋 ${esc(r.index || '')} ${esc(r.name || '')} · ${esc(r.day)}`, [['Parameters', 'Not recorded — this run finished before parameters were saved with results.']]); return; }
        const n = v => v == null ? '—' : (+v).toFixed(2);
        pmShow(`📋 ${esc(r.index || '')} ${esc(r.name || '')} · ${esc(dayTxt(r.day))}`, [
            ['Contract', `${p.lots ?? '—'} lot · ${esc(p.product || '')} · expiry ${esc(p.expiry || r.expiry || '')}${p.exp_rule ? ' (' + esc(EXPR[p.exp_rule] || p.exp_rule) + ')' : ''}`],
            ['Landed', `${r.entered ? 'at <b>' + esc(r.entered) + '</b> · ' : ''}${p.entry_spot != null ? `${esc(r.index)} <b>${n(p.entry_spot)}</b>` : ''}${p.atm != null ? ` · ATM <b>${p.atm}</b>` : ''}${p.breakevens ? ` · breakevens <b>${p.breakevens.map(v => v == null ? '—' : Math.round(v)).join(' / ')}</b>` : ''}`],
            ['Entry rule', esc(trig(p.trigger)) + (p.trigger_note ? `<br>🎯 fired: <b>${esc(p.trigger_note)}</b>` : '')],
            ['OI tilt', p.oi ? `PE OI added <b>${(p.oi.pe_added || 0).toLocaleString('en-IN')}</b> · CE OI added <b>${(p.oi.ce_added || 0).toLocaleString('en-IN')}</b> · ratio <b>×${p.oi.ratio}</b> → <b>${esc(p.oi.side)}</b><br>ATM ${p.oi.atm_spot}: CE ${p.oi.atm_ce} / PE ${p.oi.atm_pe}${p.oi.biased ? ' — already biased → ATM straddle' : ''} · sold at <b>${p.oi.strike}</b> (shift ${p.oi.shift > 0 ? '+' : ''}${p.oi.shift})` : ''],
            ['Exited', `${p.exit_at ? 'at <b>' + esc(String(p.exit_at).slice(11, 19)) + '</b> · ' : ''}why: <b>${esc(p.exit_why || r.why || '—')}</b>${p.exit_spot != null ? ` · ${esc(r.index)} <b>${n(p.exit_spot)}</b>${p.entry_spot != null ? ` (${p.exit_spot - p.entry_spot >= 0 ? '+' : ''}${(p.exit_spot - p.entry_spot).toFixed(1)} pts)` : ''}` : ''} · P&L ${prRs(r.pnl)}`],
            ['Exit rules', esc(exitTxt(p.exit, { breakevens: p.breakevens }))],
            ['Trail', p.trail && p.trail.on ? `${p.trail.trail_points} pts${p.trail.hedges ? ' · +hedges' : ''}` : 'off'],
            ['Strategy settings', kv(p.params)],
            ['Engine log', p.events ? p.events.map(e => `${esc(e.t)} ${esc(e.msg)}`).join('<br>') : '']]); };

    function list(items) {
        const el = $('scList');
        if (!el) return;
        S.items = items || [];
        const sel = window.getSelection && window.getSelection();      // don't redraw while you are selecting text in the list
        if (sel && !sel.isCollapsed && sel.anchorNode && el.contains(sel.anchorNode)) return;
        if (!items || !items.length) { el.innerHTML = 'None yet.'; return; }
        const badge = { pending: 'sc-b-p', firing: 'sc-b-f', open: 'sc-b-o', closing: 'sc-b-f', closed: 'sc-b-d', done: 'sc-b-d', failed: 'sc-b-x', cancelled: 'sc-b-c', expired: 'sc-b-c' };
        const label = { open: 'open · watching exit', repeat: '🔁 repeating' };
        badge.repeat = 'sc-b-o'; badge.stopped = 'sc-b-c';
        // three tabs: repeating templates · live runs · paper runs
        const tmin = s => (s.repeat ? s.repeat.times[0] : (s.trigger || {}).at) || '99:99';
        const MODE = { wing: 1, hybrid: 2, trend: 3, quick: 4, candle: 5 };
        const kind = s => (s.harvest && s.harvest.on ? MODE[s.harvest.mode] || 6 : 7);
        const isTpl = s => ['repeat', 'stopped'].includes(s.status);
        const isPaper = s => !!(s.paper || (s.harvest && s.harvest.on && s.harvest.paper));
        const STAT = { open: 0, firing: 0, closing: 0, pending: 1, closed: 2, done: 2, failed: 2, cancelled: 3, expired: 3 };
        const G = {
            rep: items.filter(isTpl).sort((a, b) => (a.status === 'stopped') - (b.status === 'stopped') || isPaper(a) - isPaper(b) || kind(a) - kind(b) || tmin(a).localeCompare(tmin(b))),
            live: items.filter(x => !isTpl(x) && !isPaper(x)), paper: items.filter(x => !isTpl(x) && isPaper(x)) };
        const run = (a, b) => (STAT[a.status] ?? 4) - (STAT[b.status] ?? 4) || (a.day || '').localeCompare(b.day || '') || tmin(a).localeCompare(tmin(b)) || kind(a) - kind(b);
        G.live.sort(run); G.paper.sort(run);
        const act = g => G[g].filter(x => ['pending', 'open', 'firing', 'closing', 'repeat'].includes(x.status)).length;
        if (!G[SC_TAB]) SC_TAB = 'rep';
        const tabs = `<div class="sc-tabs">${[['rep', '🔁 Repeating'], ['live', '⚡ Live'], ['paper', '📝 Paper']].map(([k, t]) =>
            `<button class="sc-tab${SC_TAB === k ? ' on' : ''}" onclick="scTab('${k}')">${t} <span class="sc-cnt">${act(k)}/${G[k].length}</span></button>`).join('')}</div>`;
        const ordered = G[SC_TAB].map(x => [x, false]);
        if (!ordered.length) { el.innerHTML = tabs + '<div class="sc-empty">Nothing here.</div>'; return; }
        const exw = G[SC_TAB].filter(x => x.status === 'open' && x.result && x.result.atm == null && (x.result.filled || []).length);
        const B = scBulkSets(G[SC_TAB]);
        const bb = (k, t, n, cls) => n ? `<button class="sc-x ${cls || 'sc-ed'}" onclick="scBulk('${k}')">${t} (${n})</button>` : '';
        const bulk = `<div class="sc-row" style="justify-content:flex-end;gap:6px">${exw.length > 1 ? `<button class="sc-x" onclick="scStopExitWatches()">⏹ Stop all ${exw.length} exit-rule watches</button>` : ''}
            ${bb('pause', '⏸️ Pause all', B.pause.length)}${bb('resume', '▶️ Resume all', B.resume.length)}${bb('stop', '⏹ Stop all', B.stop.length, '')}${bb('del', '🗑 Delete all finished', B.del.length, 'sc-del')}</div>`;
        el.classList.toggle('sc-grid', SC_TAB === 'rep');
        el.innerHTML = tabs + bulk + ordered.map(([s]) => `<div class="sc-item">
            <div class="sc-item-top"><b>${esc(s.name)} · ${({ reversal: 'Recovery watch', time: 'At a time', price: 'At index price', oi: 'OI tilt' })[(s.trigger || {}).kind] || 'At a time'}</b> <span class="text-gray-400">${s.index} ${s.repeat ? `${(!IDXS.includes(s.index) && ['near', 'nearx', 'next', 'month'].includes(s.repeat.exp_rule) ? 'monthly (next month on expiry day)' : s.repeat.exp_rule === 'nextm' ? 'next monthly' : s.repeat.exp_rule === 'mix' ? 'hedges this month · sells next month' : ({ nearx: 'nearest weekly (next on expiry day)', near: 'nearest weekly', next: 'next weekly', month: 'monthly', date: 'expiry ' + s.expiry })[s.repeat.exp_rule]) || `expiry #${(s.repeat.exp_pos || 0) + 1}`}` : s.expiry} · ${s.lots} lot · ${s.product} · ${s.repeat ? repTxt(s.repeat) : dayTxt(s.day)}${s.parent ? ' · 🔁' : ''}</span>
                ${isTpl(s) ? `<span class="sc-acts"><button class="sc-x sc-ed" onclick="scParams('${s.id}')" title="Entry, exit, trail and strategy settings">ⓘ Params</button>
                <span class="sc-badge ${s.paused ? 'sc-b-c' : badge[s.status] || ''}">${s.paused ? '⏸️ paused' : s.wpaused ? '⏸️ open · watch paused' : label[s.status] || s.status}</span>
                ${s.status === 'repeat' ? `<button class="sc-x sc-ed" onclick="scPause('${s.id}', ${!s.paused})">${s.paused ? '▶️ Resume' : '⏸️ Pause'}</button>
                <button class="sc-x" onclick="scCancel('${s.id}', '${s.status}')">Stop</button>
                <button class="sc-x sc-ed" onclick="scEdit('${s.id}')">✏️ Edit</button>
                ${isPaper(s) && !(s.harvest || {}).on ? `<button class="sc-x sc-ed" onclick="scLive('${s.id}')" title="Open as a new LIVE schedule with the same settings">⚡ Make live</button>` : ''}
                <button class="sc-x sc-ed" onclick="scNow('${s.id}')" title="Enter once right now with this schedule's settings and exits">⚡ Deploy now</button>`
                : `<button class="sc-x sc-del" title="Remove from the list" onclick="scDelete('${s.id}')">🗑 Delete</button>`}</span>` : `
                <span class="sc-badge ${s.paused ? 'sc-b-c' : badge[s.status] || ''}">${s.paused ? '⏸️ paused' : s.wpaused ? '⏸️ open · watch paused' : label[s.status] || s.status}</span>
                <span class="sc-acts"><button class="sc-x sc-ed" onclick="scParams('${s.id}')" title="Entry, exit, trail and strategy settings">ⓘ Params</button>${s.status === 'repeat' ? `<button class="sc-x sc-ed" onclick="scNow('${s.id}')" title="Enter once right now with this schedule's settings and exits">⚡ Deploy now</button>` : ''}
                ${['pending', 'repeat'].includes(s.status) ? `<button class="sc-x sc-ed" onclick="scPause('${s.id}', ${!s.paused})">${s.paused ? '▶️ Resume' : '⏸️ Pause'}</button>` : ''}
                ${s.status === 'open' && !(s.harvest || {}).on ? (s.wpaused ? `<button class="sc-x sc-ed" onclick="scResume('${s.id}')" title="Start checking the exit rules again — original or new">▶️ Resume watching</button>`
                    : `<button class="sc-x sc-ed" onclick="scWatch('${s.id}','pause')" title="Stop checking every exit rule for now; positions and settings stay">⏸️ Pause watching</button>`) : ''}
                ${s.status === 'open' && !s.adv_done && !(s.harvest || {}).on && advOk(s) ? `<button class="sc-x sc-ed" onclick="scAdv('${s.id}','cut')" title="Cut the losing leg, sell against the winner — profit locked">🔒 Cut &amp; lock</button><button class="sc-x sc-ed" onclick="scAdv('${s.id}','bank')" title="Book the winning leg, sell against the loser — small capped loss">🏦 Bank &amp; cap</button>` : ''}
                ${s.status === 'open' ? `<button class="sc-x sc-ed" onclick="scExitNow('${s.id}')" title="Exit every leg this schedule holds now (smart exit when it is on)">🚪 Exit now</button>` : ''}
                ${['pending', 'open', 'repeat'].includes(s.status) ? `<button class="sc-x sc-ed" onclick="scEdit('${s.id}')">✏️ Edit</button><button class="sc-x" onclick="scCancel('${s.id}', '${s.status}')">${s.status === 'repeat' ? 'Stop' : s.status === 'open' ? '⏹ Stop watching' : 'Cancel'}</button>`
                  : !['firing', 'closing'].includes(s.status) ? `<button class="sc-x sc-del" title="Remove from the list" onclick="scDelete('${s.id}')">🗑 Delete</button>` : ''}</span>`}</div>
            <div class="sc-item-r">${(s.harvest || {}).on ? '' : `<span class="sc-badge ${s.paper ? 'sc-b-c' : 'sc-b-x'}">${s.paper ? '📝 PAPER' : '⚡ LIVE'}</span> `}${s.result && s.result.atm == null && (s.result.filled || []).length && !s.repeat
                ? `👀 Watches ${dayTxt(s.day)} ${(s.day === new Date().toISOString().slice(0, 10) && s.trigger.at > '09:15') ? 'from ' + s.trigger.at.slice(0, 5) : 'from 09:15'} to 15:30 (that day only)` : `Entry ${(s.trigger || {}).kind === 'reversal' ? '🎯 recovery watch' : (s.trigger || {}).kind === 'oi' ? '📊 OI tilt ' + s.trigger.at.slice(0, 5) : s.repeat ? '🔁 ' + s.repeat.times.join(', ') : trig(s.trigger)}`} → Exit ${[(s.exit || {}).at && '⏰ ' + s.exit.at, (s.exit || {}).range === 'breakeven' && 'BE', (s.exit || {}).kill_pct != null && '🛑 −' + s.exit.kill_pct + '%'].filter(Boolean).join(' · ') || (s.exit ? 'rules' : 'manual')}${s.trail && s.trail.on ? ' · 👀 trail' : ''}
                ${s.last_price && ['pending', 'open'].includes(s.status) ? `<span class="text-gray-500">(index ${(+s.last_price).toFixed(1)})</span>` : ''}</div>
            ${(s.dist || []).length ? `<div class="sc-res" style="line-height:1.55">${s.dist.map(c => `<div style="color:${c.hit ? '#ef4444' : 'inherit'};font-weight:${c.hit ? 800 : 500}">${esc(c.text)}</div>`).join('')}</div>` : ''}
            ${s.result ? `<div class="sc-res">${s.result.error ? `❌ ${esc(s.result.error)}` :
                s.result.atm == null ? `Watching from ${s.index} ${(+s.result.spot).toFixed(1)} · ` + (s.result.filled || []).map(l => `${l.side === 'BUY' ? 'L' : 'S'} ${l.qty} ${esc(l.symbol)} @ ${l.avg}`).join(' · ') :
                `Entered at ATM ${s.result.atm} · ${s.result.placed} placed${s.result.failed ? `, ${s.result.failed} failed` : ''}${s.result.trails != null ? ` · ${s.result.trails} trail(s)` : ''}` +
                (!(s.harvest || {}).on && (s.result.filled || []).length && !(s.result.legs || []).some(l => l.error) ? '' :     // the cards show the fills
                '<br>' + (s.result.legs || []).map(l => `${esc(l.symbol)} ${l.status}${l.avg ? ' @ ' + l.avg : ''}${l.error ? ' — ' + esc(l.error) : ''}`).join(' · '))}</div>` : ''}
            ${s.status === 'pending' && s.tw && s.tw.note ? `<div class="sc-res">🎯 ${esc(s.tw.note)}${s.day === new Date().toISOString().slice(0, 10) ? ` <button class="sc-x sc-ed" onclick="scFireNow('${s.id}')" title="Skip the trigger and enter now">⚡ Deploy now</button>` : ''}</div>` : ''}
            ${s.trigger_note && s.status !== 'pending' ? `<div class="sc-res">🎯 ${esc(s.trigger_note)}</div>` : ''}
            ${s.status === 'expired' && s.note ? `<div class="sc-res">⏳ ${esc(s.note)}</div>` : ''}
            ${s.lock && !s.basket && s.status === 'pending' ? `<div class="sc-res">⚖️ since ${esc(s.lock.since)} watching ${(s.lock.strikes || [s.lock.atm]).join(' · ')} · enters the first within ${s.harvest.bal_pts} pts${s.lock.px ? ` · closest now ${s.lock.best || s.lock.atm}: ${(+s.lock.px[0]).toFixed(2)} / ${(+s.lock.px[1]).toFixed(2)} (gap ${Math.abs(s.lock.px[0] - s.lock.px[1]).toFixed(2)})` : ''} · enters anyway at ${esc(String(s.lock.until).slice(11, 19))}</div>` : ''}
            ${isTpl(s) && s.status === 'repeat' ? tplNext(s) : ''}
            ${s.harvest && s.harvest.on ? hvBlock(s) : stBlock(s)}
            ${s.exit_result ? `<div class="sc-res">Exit (${esc(s.exit_result.why)}): ${s.exit_result.exited} leg(s) exited${s.exit_result.failed ? `, ${s.exit_result.failed} failed` : ''}${s.exit_result.paper_pnl != null ? ` · 📝 paper P&L ₹${(+s.exit_result.paper_pnl).toLocaleString('en-IN')}` : ''}</div>` : ''}
            ${s.note ? `<div class="sc-res">${esc(s.note)}</div>` : ''}
            <div id="sced_${s.id}" class="sc-res sc-edbox hidden"></div>
        </div>`).join('');
    }
    // Strategy / basket / position runs: leg cards — entry → live price, P&L, % of capital.
    // Prices: the LTP of each held leg, fetched every 5 s while a run is open (paper and live alike).
    const LTP = {}, LTP_AT = {};
    async function ltpFetch(syms) {
        const now = Date.now();
        for (const sym of syms) {
            if (LTP_AT[sym] && now - LTP_AT[sym] < 5000) continue;
            LTP_AT[sym] = now;
            try {
                const r = await fetch(`${API}/api/strategy/get-ltp`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() },
                    body: JSON.stringify({ exchange: window.segOf ? window.segOf(sym) : 'NFO', tradingsymbol: sym }) });
                const d = await r.json(); if (d.success && d.last_price) LTP[sym] = +d.last_price;
            } catch (e) { /* next round */ }
        }
    }
    // ✂️ exit one leg — the rest keep the same rules (time, the original breakevens, kill / locks on the total)
    window.scExitLeg = async (id, sym) => {
        const s = (S.items || []).find(x => x.id === id); if (!s) return;
        const L = (s.result || {}).filled || [], l = L.find(x => x.symbol === sym);
        const naked = l && l.side === 'BUY' && L.some(x => x !== l && !x.out && x.side === 'SELL' && x.symbol.slice(-2) === sym.slice(-2));
        if (!confirm(`Exit ${sym} now${s.paper ? ' (paper, at its LTP)' : ' with a REAL MARKET order'}?\n\nThe other legs keep this run's exit rules: ${ExitRules.text(s.exit || {}, s.index).join(' · ') || 'manual'}.` +
            (naked ? `\n\n⚠️ This is a hedge and its sold ${sym.slice(-2)} leg is still open — the sold leg becomes NAKED: margin jumps sharply, the order may be REJECTED for funds, and the risk on that side is unlimited.` : ''))) return;
        try {
            const d = await call('schedules/exit-leg', 'POST', { id, symbol: sym });
            if (!d.success) throw new Error(d.error);
            list(d.schedules);
            const f = d.fill || {};
            alert(f.status === 'COMPLETE' || f.status === 'PAPER' ? `✓ ${sym} exited @ ${(+f.price).toFixed(2)}${f.qty ? ' · qty ' + f.qty : ''}${f.order_id ? '\norder ' + f.order_id : ''}`
                : `❌ ${sym} NOT filled — ${f.status}${f.reason ? ': ' + f.reason : ''}${f.order_id ? '\norder ' + f.order_id : ''}\nThe leg is still open. Check Kite.`);
        } catch (e) { alert(e.message); }
    };
    function stBlock(s) {
        const L = (s.result || {}).filled || [];
        const live = ['open', 'closing'].includes(s.status), done = ['closed', 'done'].includes(s.status);
        if (!L.length || !(live || done)) return '';
        if (live) ltpFetch(L.filter(l => !l.out).map(l => l.symbol));
        const sg = l => l.side === 'SELL' ? -1 : 1, capv = (s.exit || {}).cap || 0;
        const rs = v => `<b class="${v >= 0 ? 'text-green-400' : 'text-red-400'}">${v >= 0 ? '+' : '-'}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</b>`;
        let tot = 0, have = 0, slip = 0, slipOk = live;
        const W = live && window.bvrWcs ? bvrWcs() : null;
        const legs = L.map(l => {
            const gone = !live || l.out, p = gone ? (l.exit != null ? +l.exit : null) : LTP[l.symbol], avg = +l.avg;
            const pnl = p != null ? sg(l) * (p - avg) * l.qty : null, pm = p != null && avg ? sg(l) * (p - avg) / avg * 100 : null;
            if (pnl != null) { tot += pnl; have++; }
            const w = live && !l.out && W && W.legs ? W.legs[l.symbol] : null;
            if (live && !l.out) { if (w) slip += w.unit * l.qty; else slipOk = false; }
            const sym = esc(String(l.symbol).replace(/^[A-Z&-]+?\d{2}(?:[A-Z]{3}|[1-9OND]\d{2})/, ''));
            const st = l.exit_status ? (l.out ? `<span class="hv-tag">✂️ ${esc(l.exit_t || '')} ${l.exit_status === 'PAPER' ? 'paper' : 'filled'}</span>`
                : `<div class="text-xs text-red-400">❌ exit ${esc(l.exit_status)}</div>`) : '';
            const X = s.exit || {}, near = [];
            if (live && !l.out && p != null && avg) {
                const lv = (k, lvl) => near.push(`${k} ${lvl.toFixed(2)} · ${Math.abs(p - lvl).toFixed(2)} pts / ₹${Math.round(Math.abs(p - lvl) * l.qty).toLocaleString('en-IN')} away`);
                if (l.sl_px != null || l.tp_px != null) { if (l.sl_px != null) lv('✏️ stop', +l.sl_px); if (l.tp_px != null) lv('🎯 target', +l.tp_px); }
                else if (l.side === 'SELL') { if (X.leg_sl != null) lv('✂️ stop', avg * (1 + X.leg_sl / 100)); if (X.sell_tp != null) lv('🎯 target', avg * (1 - X.sell_tp / 100)); }
                else { if (X.buy_sl != null) lv('🔻 stop', avg * (1 - X.buy_sl / 100)); if (X.buy_tp != null) lv('🎯 target', avg * (1 + X.buy_tp / 100)); }
            }
            const btn = live && !l.out ? `<button class="sc-x sc-ed hv-book" onclick="scRevise('${s.id}', '${esc(l.symbol)}')">✏️ Revise</button><button class="sc-x sc-ed hv-book" onclick="scExitLeg('${s.id}', '${esc(l.symbol)}')">🚪 Exit</button>` : '';
            return `<div class="hv-card ${l.side === 'SELL' ? 'hv-short' : 'hv-long'}${gone ? ' hv-done' : ''}${pnl == null ? '' : pnl >= 0 ? ' hv-up' : ' hv-dn'}">
                <div class="hv-c1"><b>${sym}</b> <span class="hv-tag">${l.side === 'SELL' ? 'S' : 'B'} ${l.qty}</span>${l.out ? ' ' + st : ''}</div>
                <div class="hv-c2">${avg.toFixed(2)} → <b>${p != null ? p.toFixed(2) : '—'}</b></div>
                <div class="hv-c3">${pnl == null ? '—' : rs(pnl)}${capv && pnl != null ? ` <small>${(pnl / capv * 100 >= 0 ? '+' : '') + (pnl / capv * 100).toFixed(2)}% of capital</small>` : ''}</div>
                ${near.map(t => `<div class="hv-c4 sc-near"${s.wpaused ? ' style="opacity:.5" title="watch paused — nothing exits until you resume"' : ''}>${s.wpaused ? '⏸️ ' : ''}${t}</div>`).join('')}
                <div class="hv-c4">premium ${pm == null ? '—' : (pm >= 0 ? '+' : '') + pm.toFixed(1) + '%'}</div>${w && pnl != null ? `<div class="hv-c4" title="Worst case: exit now at the market depth (display only)">WCS ${rs(pnl - w.unit * l.qty)}${w.thin ? ' ⚠️' : ''}</div>` : ''}${l.out ? '' : st}${btn}</div>`; }).join('');
        return `<div class="sc-res sc-hv">
            <div class="sc-hv-pnl">P&amp;L ${have === L.length ? rs(tot) : '…'}${capv && have === L.length ? ` <small class="text-gray-400">${(tot / capv * 100 >= 0 ? '+' : '') + (tot / capv * 100).toFixed(2)}%</small>` : ''} <span class="text-gray-500">${live ? 'open · live prices every 5 s' : 'closed · entry → exit'}</span>${live && slipOk && W && have === L.length ? ` <span class="text-gray-500" title="Worst case: exit every open leg now at the market depth (display only)">· WCS</span> ${rs(tot - slip)}` : ''}</div>
            ${live ? scNext(s) : ''}<div class="sc-hv-legs">${legs}</div></div>`;
    }
    // ⏳ how long until the time-based exits fire (display only)
    const mins = t => { const [h, m, x] = String(t).split(':').map(Number); return h * 60 + m + (x || 0) / 60; };
    const nowIst = () => { const d = new Date(Date.now() + 5.5 * 36e5); return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60; };
    const inTxt = m => m <= 0 ? 'now' : m < 60 ? `in ${Math.ceil(m)}m` : `in ${Math.floor(m / 60)}h ${Math.round(m % 60)}m`;
    function scNext(s) {
        const X = s.exit || {}, out = [], n = nowIst();
        if (X.at) out.push(`⏰ exit ${String(X.at).slice(0, 5)} · ${inTxt(mins(X.at) - n)}`);
        if (X.book_after != null && !s.ba_done && s.fired_at) { const t0 = mins(String(s.fired_at).slice(11, 19)); out.push(`⏱️ book better leg ${inTxt(t0 + X.book_after - n)}`); }
        return out.length ? `<div class="sc-next">${out.join(' <span class="text-gray-500">·</span> ')}</div>` : '';
    }
    function tplNext(s) {           // repeating template: next entry and what will exit it
        const r = s.repeat || {}, days = r.days || [0, 1, 2, 3, 4], times = (r.times || []).slice().sort(), n = nowIst();
        const d = new Date(Date.now() + 5.5 * 36e5), wd = d.getUTCDay();
        let nx = null;
        for (let k = 0; k < 8 && !nx; k++) { const w = ((wd + k) % 7 + 6) % 7; if (!days.includes(w)) continue;      // repeat days are Mon = 0 … Fri = 4
            const t = times.find(t => k > 0 || mins(t) > n); if (t) nx = { k, t }; }
        const ex = (() => { try { return ExitRules.text(s.exit || {}, s.index); } catch (e) { return []; } })();
        const when = !nx ? '' : nx.k === 0 ? `next entry today ${nx.t.slice(0, 5)} · ${inTxt(mins(nx.t) - n)}` : `next entry ${nx.k === 1 ? 'tomorrow' : DN[(((wd + nx.k) % 7) + 6) % 7]} ${nx.t.slice(0, 5)}`;
        return `<div class="sc-next">${s.paused ? '⏸️ paused' : when}${ex.length ? ` <span class="text-gray-500">·</span> exits on: ${ex.map(esc).join(' · ')}` : ''}</div>`;
    }
    function hvBlock(s) {
        const h = s.harvest, st = (s.result || {}).hv;
        const pr = h.mode === 'profit', tr = h.mode === 'trend', qk = h.mode === 'quick', cd = h.mode === 'candle' || tr || qk, hy = h.mode === 'hybrid', wg = h.mode === 'wing' || hy;
        const head = `<span class="sc-badge ${h.paper ? 'sc-b-c' : 'sc-b-x'}">${h.paper ? '📝 PAPER' : '⚡ LIVE'}</span> ` + (h.paper || h.tick === 1 ? '' : s.status === 'open' && st && (st.won || (st.legs || []).some(l => l.status !== 'open'))
            ? `⏱ <select class="sc-tick" onchange="scTick('${s.id}', this)">${[1, 5, 10, 15, 20, 30, 40, 45, 50, 55, 60].map(v => `<option value="${v}"${v === (h.tick || 30) ? ' selected' : ''}>${v === 1 ? 'tick' : v + 's'}</option>`).join('')}</select> · `
            : `⏱ ${h.tick || 30}s · `) + (pr ? `💰 ${st && st.cap ? `funds ₹${Math.round(st.cap).toLocaleString('en-IN')} · ` : ''}arm ${h.parm}% · +${h.pstep}% steps · wait ${h.wait}m · stop ${h.pfloor}% · give back ${h.give}% · replace ${h.dist} pts OTM` : '') + (wg ? `🪽 leg ${h.warm}% +${h.wstep}% · ${hy ? `after booking: stop base − ${h.wsl}%${h.cstp_on ? `, step the base every ${h.cstp}%` : ''}${h.cgive_on ? ` · target base +${h.ctgt}%, give back ${h.cgive}%` : ' · give-back off'}` : `trail ${h.wloss}%`}${h.wsl ? ` · stop-loss −${h.wsl}%` : ''}${!hy && (h.lock_on ?? true) ? ` · 🔒 lock ${h.tparm}% +${h.tpstep}%` : ''}${!hy && (h.repl_on ?? true) ? ` · ♻️ ${h.dist} pts OTM after ${h.wait}m` : ''}${st && st.cap ? ` · funds ₹${Math.round(st.cap).toLocaleString('en-IN')}` : ''}` : '') + (tr ? `🚀 pick a side at +${h.tpick}% · ride with stop ${h.tsl}%${h.cstp_on ? `, step ${h.cstp}%` : ''}${h.padd_on ? ` · add ${h.padd}L × ${h.pmax}` : ''} · stop-loss −${h.wsl}%` : '') +
            (qk ? `⚡ quick · ${(h.qtgt_on ?? true) ? `exit at +${h.qtgt}% · ` : ''}stop −${h.wsl}%${h.cstp_on ? `, step ${h.cstp}%` : ''}${h.cgive_on ? ` · give back ${h.cgive}%` : ''}` : '') +
            (h.mode === 'candle' ? `🕯️ book the leg up every ${h.cwin || 5} min from entry${+h.cmin ? ` (≥ +${h.cmin}%)` : ''} · stop −${h.wsl}%${h.cstp_on ? ` · then step the base every ${h.cstp}%` : ''}${(h.cgive_on ?? true) ? ` · target base +${h.ctgt ?? 1}%, give back ${h.cgive ?? 30}% of the best` : ' · give-back off'}${st && st.cap ? ` · funds ₹${Math.round(st.cap).toLocaleString('en-IN')}` : ''}` : '') + (pr || wg || cd ? '' : `🌾 arm +${h.arm}% / ${h.trail}% off peak${h.lock ? ` · 🔒 lock ${h.lock.parm}% +${h.lock.pstep}% ${st && st.cap ? ` on ₹${Math.round(st.cap).toLocaleString('en-IN')}` : ''}` : ''} · replace ${h.dist} pts OTM · max ${h.maxr} roll(s) · until ${h.cutoff}`);
        if (!st) return `<div class="sc-res">${head}</div>`;
        const mark = st.mark || {};
        const open = st.legs.filter(l => l.status === 'open');
        const sg = l => l.side === 'SELL' ? -1 : 1;
        const mtm = open.reduce((a, l) => a + sg(l) * ((mark[l.symbol] ?? l.entry) - l.entry) * l.qty, 0);
        const tot = (st.booked || 0) + mtm, rs = v => `<b class="${v >= 0 ? 'text-green-400' : 'text-red-400'}">${v >= 0 ? '+' : '-'}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</b>`;
        const capv = st.cap || h.cap || 0;
        const canBook = s.status === 'open' && (h.mode === 'candle' || hy);
        const legs = (st.legs || []).map(l => {
            const on = l.status === 'open', p = on ? mark[l.symbol] : l.exit;
            const pnl = p != null ? sg(l) * (p - l.entry) * l.qty : null, pm = p != null && l.entry ? sg(l) * (p - l.entry) / l.entry * 100 : null;
            const sym = esc(l.symbol.replace(/^(NIFTY|BANKNIFTY)\d+\w{3}|^(NIFTY|BANKNIFTY)\d{2}\w\d{2}/, ''));
            return `<div class="hv-card ${l.side === 'SELL' ? 'hv-short' : 'hv-long'}${on ? '' : ' hv-done'}${pnl == null ? '' : pnl >= 0 ? ' hv-up' : ' hv-dn'}">
                <div class="hv-c1"><b>${sym}</b> <span class="hv-tag">${l.side === 'SELL' ? 'S' : 'B'} ${l.qty}</span>${on ? '' : ` <span class="hv-tag">${esc(l.status)}</span>`}</div>
                <div class="hv-c2">${l.entry.toFixed(2)} → <b>${p != null ? (+p).toFixed(2) : '—'}</b></div>
                <div class="hv-c3">${pnl == null ? '—' : rs(pnl)}${capv && pnl != null ? ` <small>${(pnl / capv * 100 >= 0 ? '+' : '') + (pnl / capv * 100).toFixed(2)}% of capital</small>` : ''}</div>
                <div class="hv-c4">premium ${pm == null ? '—' : (pm >= 0 ? '+' : '') + pm.toFixed(1) + '%'}${l.armed || l.larmed ? ' · <span class="text-yellow-400">armed</span>' : ''}${l.rolls ? ` · roll ${l.rolls}` : ''}</div>
                ${on && canBook ? `<button class="sc-x sc-ed hv-book" onclick="scForce('${s.id}', '${l.symbol}')">✋ Book</button>` : ''}</div>`; }).join('');
        const dly = s.status === 'open' && h.mode === 'candle' && !st.won ? ` <button class="sc-x sc-ed sc-fb" onclick="scDelay('${s.id}')" title="push the next booking back one window">⏭ Delay booking${st.nextck ? ` · next ${String(st.nextck).slice(11, 19)}` : ''}</button>` : '';
        const capOf = () => st.cap || h.cap || (h.lock && h.lock.cap);
        const lad = cd || hy || !capOf() ? '' : (wg && st.cap) || pr || (h.lock && st.legs.some(l => l.status === 'booked')) ? `<div class="text-xs">${st.armed ? `${pr ? '' : '🔒 '}floor <b>${(st.floor / capOf() * 100).toFixed(2)}%</b> (₹${Math.round(st.floor).toLocaleString('en-IN')})` : `${wg ? 'total lock arms at ' + h.tparm : 'arms at ' + (pr ? h.parm : h.lock.parm)}%`}
            · now <b>${((st.total || 0) / capOf() * 100).toFixed(2)}%</b> · max ${((st.max || 0) / capOf() * 100).toFixed(2)}%${st.phase === 'wait' && !st.halted ? ` · <span class="text-yellow-400">waiting — replacement at ${new Date(st.wait_until * 1000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>` : ''}</div>` : '';
        return `<div class="sc-res sc-hv">${head}${lad}
            <div class="sc-hv-pnl">P&amp;L ${rs(tot)}${capv ? ` <small class="text-gray-400">${(tot / capv * 100 >= 0 ? '+' : '') + (tot / capv * 100).toFixed(2)}%</small>` : ''} <span class="text-gray-500">booked ${rs(st.booked || 0)} · open ${rs(mtm)}${st.mark_t ? ` · ${st.mark_t}` : ''}</span>${st.nstop != null && capv && !st.halted ? ` <span class="text-yellow-300">· stop ${(+st.nstop).toFixed(2)}% (${rs(st.nstop / 100 * capv)}, ${rs(tot - st.nstop / 100 * capv)} away)</span>` : ''}${st.halted ? ` <span class="text-red-400">⛔ stopped: ${esc(st.halted)}</span>` : ''}</div>
            ${legs || dly ? `<div class="sc-hv-legs">${legs}${dly}</div>` : ''}
            <details data-tl="${s.id}" ${OPEN_TL.has(s.id) ? 'open' : ''} ontoggle="scTl(this)"><summary>Timeline (${(st.events || []).length}) <button type="button" class="sc-x sc-ed" style="margin-left:8px" onclick="event.preventDefault(); scTlCopy('${s.id}', this)">📋 Copy</button></summary><div class="sc-hv-ev">${(st.events || []).slice().reverse().map(e => `<div><span class="text-gray-500">${e.t}</span> ${esc(e.msg)}</div>`).join('')}</div></details></div>`;
    }
    // ── edit: a pending schedule loads back into its card (Save replaces it); a running one edits exit + rules in place ──
    const clickSeg = (id, v) => { const b = $(id) && $(id).querySelector(`[data-v="${v}"]`); if (b) { S._prog = true; try { b.click(); } finally { S._prog = false; } } };
    const C_RULES = [['cwin', 'book window min'], ['cmin', 'min gain %'], ['wsl', 'stop-loss %'], ['cstp_on', '📶 step base'], ['cstp', 'step %'], ['cgive_on', '↩️ give back'], ['ctgt', 'target base + %'], ['cgive', 'give back % of best']];
    const H_RULES = [['warm', 'Leg arms %'], ['wstep', 'step %'], ['wsl', 'stop-loss %'], ['cstp_on', '📶 step base'], ['cstp', 'base step %'], ['cgive_on', '↩️ give back'], ['ctgt', 'target base + %'], ['cgive', 'give back % of best']];
    const NET_RULES = [['wsl', 'stop-loss %'], ['cstp_on', '📶 step'], ['cstp', 'step %'], ['cgive_on', '↩️ give back'], ['ctgt', 'give-back from + %'], ['cgive', 'give back % of best']];
    const T_RULES = [['tpick', 'pick a side at %'], ['tsl', 'ride stop %'], ...NET_RULES, ['padd_on', '➕ add-ons'], ['padd', 'add lots'], ['pmax', 'max adds']];
    const Q_RULES = [['qtgt_on', '🎯 exit at target'], ['qtgt', 'target %'], ...NET_RULES];
    const rulesOf = h => ({ candle: C_RULES, hybrid: H_RULES, trend: T_RULES, quick: Q_RULES })[h && h.mode] || RULES;
    const RULES = [['warm', 'Leg arms %'], ['wstep', 'step %'], ['wloss', 'trail other leg %'], ['wsl', 'stop-loss %'], ['lock_on', '🔒 protect profit'], ['repl_on', '♻️ replacement'], ['wait', 'wait min'],
                   ['tparm', 'lock arm %'], ['tpstep', 'lock step %'], ['dist', 'replace pts OTM'], ['maxr', 'max rolls']];
    window.scEdit = async id => {
        const s = (S.items || []).find(x => x.id === id); if (!s) return;
        if (!['pending', 'repeat'].includes(s.status) || s.attach) return scEditInline(s);
        const L = s.legs.map(l => (l.concat([0, 0, 0, 1, ''])).slice(0, 5));
        if (s.harvest && s.harvest.on) return scEditInline(s);   // engine runs: exit time + rules in place
        {
            const key = Object.keys(pool()).find(k => pool()[k].name === s.name);
            if (key) S.key = key;
            S.wantExp = s.expiry;
            if (!await window.bvrPickUnder('scIdx', s.index)) { $('scMsg').innerHTML = `<span class="text-red-400">${esc(s.index)} is not in the list any more — can't edit this one</span>`; return; }
            S.pmap = { [s.index]: Object.assign({}, s.params || {}) }; S.adj = []; S.adjKey = S.key + S.index;
            const base = relLegs();
            S.adj = (s.legs || []).map((l, i) => typeof l[2] === 'number' && base[i] && typeof base[i][2] === 'number' ? Math.round((l[2] - base[i][2]) / STEP[S.index]) : 0);
            paramsUi();
            $('scLots').value = s.lots; $('scProd').value = s.product;
            const t = s.trigger || {};
            clickSeg('scTrig', t.kind);
            if (t.kind === 'time') $('scAt').value = t.at;
            else if (t.kind === 'reversal') revSet(t);
            else { $('scOp').value = t.op; $('scOp').onchange(); $('scLevel').value = t.op === 'between' ? t.low : t.level; if (t.op === 'between') $('scHigh').value = t.high; }
            repSet('sc', s.repeat, t.at);
            const x = s.exit || {};
            ExitRules.set('sc', x);
            const tr = s.trail || {};
            clickSeg('scPaper', s.paper ? 'paper' : 'live');
            S.editId = id; $('scGo').textContent = '💾 Save changes';
            $('scMsg').innerHTML = `<span class="text-yellow-400">Editing ${esc(s.name)} — change anything, then Save</span>`;
            $('scGo').scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };
    window.scLive = async id => {      // ⚡ paper → live: opens the form as a NEW live schedule with the same settings
        const s = (S.items || []).find(x => x.id === id); if (!s) return;
        await scEdit(id);
        if (S.editId !== id) return;
        S.editId = null; $('scGo').textContent = '🗓 Schedule';
        clickSeg('scPaper', 'live');
        $('scMsg').innerHTML = `<span class="text-yellow-400">⚡ LIVE copy of ${esc(s.name)} (${esc(s.index)}) — check it, press 🗓 Schedule, then Stop the paper one if you no longer want it</span>`;
    };
    // ⏸️ / ▶️ exit watch of a running schedule
    window.scWatch = async (id, action, exit) => {
        if (action === 'pause' && !confirm('Pause watching? No exit rule (stops, trail, locks, time exit) is checked until you resume. Positions stay open.')) return;
        try { const d = await call('schedules/watch', 'POST', Object.assign({ id, action }, exit !== undefined ? { exit } : {}));
            if (!d.success) throw new Error(d.error); list(d.schedules); } catch (e) { alert(e.message); }
    };
    const advOk = s => { const fl = ((s.result || {}).filled || []).filter(l => !l.out); return fl.length === 2 && fl.every(l => l.side === 'BUY') && new Set(fl.map(l => l.type)).size === 2 && fl.every(l => ['CE', 'PE'].includes(l.type)); };
    window.scAdv = async (id, mode) => {
        const box = $('sced_' + id); if (!box) return; box.classList.remove('hidden'); box.classList.add('sc-modal');
        const nm = mode === 'cut' ? '🔒 Cut & lock' : '🏦 Bank & cap', s = (S.items || []).find(x => x.id === id) || {};
        box.innerHTML = `<b>${nm}</b> <span class="text-xs text-gray-500">working out the three strikes…</span>`;
        try { const d = await call('schedules/advlock', 'POST', { id, mode, check: true }); if (!d.success) throw new Error(d.error);
            const P0 = d.plan; (S.advPlan = S.advPlan || {})[id] = P0; const rs = v => `<b class="${v >= 0 ? 'text-green-400' : 'text-red-400'}">${v >= 0 ? '+' : '-'}₹${Math.abs(v).toLocaleString('en-IN')}</b>`;
            box.innerHTML = `<div><b>${nm}</b> — ${mode === 'cut' ? 'exit' : 'book'} <b>${esc(P0.book)}</b> (${rs(P0.book_pnl)} now), then sell one of these against <b>${esc(P0.pair)}</b> (${P0.qty} qty):</div>
                <table class="lb-t" style="margin-top:4px"><tr><th></th><th>Sell</th><th>LTP</th><th>Locked worst</th><th>Locked best</th><th></th></tr>${P0.cands.map((c, k) => { const top = c.worst === Math.max(...P0.cands.map(z => z.worst));
                    return `<tr><td><input type="radio" name="adv_${id}" value="${esc(c.symbol)}" ${top ? 'checked' : ''}></td><td>${esc(c.symbol)}${top ? ' <small>best worst-case</small>' : ''}</td><td>${(+c.ltp).toFixed(2)}</td><td>${rs(c.worst)}</td><td>${rs(c.best)}</td><td><button class="sc-x sc-ed" type="button" title="Open this lock in Simulate: payoff, max profit / loss, breakevens" onclick="scAdvSim('${id}',${k})">📈 Simulate</button></td></tr>`; }).join('')}</table>
                <div class="sc-row"><label>if the sell can't fill or margin is short, exit once net P&amp;L is back to ₹</label><input id="advb_${id}" type="number" step="50" value="${((s.exit || {}).adv || {}).be ?? (ExitRules.advSaved() || {}).be ?? 200}" style="width:90px">
                <label class="sc-chk"><input type="checkbox" id="advc_${id}" ${(((s.exit || {}).adv || ExitRules.advSaved() || {}).carry) ? 'checked' : ''}> carry the spread overnight (else exits 15:29)</label></div>
                <div class="sc-row"><b>Now</b> — pick a strike above, then
                <button class="sc-sim" type="button" onclick="scAdvGo('${id}','${mode}')">${s.paper ? '📝 Do it (paper)' : '⚡ Place it (LIVE)'}</button>
                <span class="text-gray-500">· or <b>later</b>, on its own when net P&amp;L reaches +</span><input id="advt_${id}" type="number" step="0.5" min="0.5" value="${((s.exit || {}).adv || ExitRules.advSaved() || {}).trig || 6}" style="width:64px"><span>%</span>
                <button class="sc-x sc-ed" type="button" onclick="scAdvArm('${id}','${mode}')">⏳ Arm</button>
                <button class="sc-x" type="button" onclick="document.getElementById('sced_${id}').classList.add('hidden')">Cancel</button></div>
                <div class="text-xs text-gray-500">Prices at expiry, from LTP now. Arm = the best worst-case of the three is sold when the % is reached. If the sell can't fill or margin is short, the leg left exits once net P&L comes back to ₹${((s.exit || {}).adv || {}).be ?? 0}.</div><div id="advm_${id}" class="text-xs"></div>`;
        } catch (e) { box.innerHTML = `<span class="text-red-400">${esc(e.message)}</span> <button class="sc-x" onclick="document.getElementById('sced_${id}').classList.add('hidden')">Close</button>`; }
    };
    window.scAdvSim = (id, k) => {          // 📈 the position as it would be after this lock, in Simulate
        const s = (S.items || []).find(x => x.id === id) || {}, P0 = (S.advPlan || {})[id]; if (!P0) return;
        const c = P0.cands[k], fl = (s.result || {}).filled || [];
        const rows = fl.map(l => { const sg = l.side === 'SELL' ? -1 : 1, r = { symbol: l.symbol, qty: sg * l.qty, entry: +l.avg };
            if (l.out && l.exit != null) r.exitPx = +l.exit;
            else if (l.symbol === P0.book) r.exitPx = +l.avg + P0.book_pnl / l.qty;      // booked now, at LTP
            return r; });
        rows.push({ symbol: c.symbol, qty: -P0.qty, entry: +c.ltp });
        document.getElementById('sced_' + id).classList.add('hidden');
        if (typeof window.simulateRows === 'function') window.simulateRows(rows);
    };
    window.scAdvGo = async (id, mode) => {
        const sym = (document.querySelector(`input[name="adv_${id}"]:checked`) || {}).value, s = (S.items || []).find(x => x.id === id) || {};
        if (!s.paper && !confirm(`LIVE: ${mode === 'cut' ? 'exit the losing leg' : 'book the winning leg'}, then SELL ${sym}. Continue?`)) return;
        $('advm_' + id).textContent = 'Placing…';
        try { const d = await call('schedules/advlock', 'POST', { id, mode, symbol: sym, carry: $('advc_' + id).checked, be: +$('advb_' + id).value || 0 }); if (!d.success) throw new Error(d.error);
            $('sced_' + id).classList.add('hidden'); list(d.schedules); alert(d.msg); } catch (e) { $('advm_' + id).innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    window.scAdvArm = async (id, mode) => {        // ⏳ arm the auto lock on a running card (keeps its other rules)
        const s = (S.items || []).find(x => x.id === id) || {}, t = +$('advt_' + id).value;
        if (!(t > 0)) { $('advm_' + id).innerHTML = '<span class="text-red-400">give a % above 0</span>'; return; }
        const ex = Object.assign({}, s.exit || {}, { adv: { mode, trig: t, be: +$('advb_' + id).value || 0, carry: $('advc_' + id).checked } });
        if (!ex.cap) ex.cap = (s.result || {}).cap || null;
        try { const d = await call('schedules/edit', 'POST', { id, exit: ex }); if (!d.success) throw new Error(d.error);
            $('sced_' + id).classList.add('hidden'); list(d.schedules); } catch (e) { $('advm_' + id).innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    // ✏️ revise one leg: stop to breakeven, or your own stop / target price (replaces the % rules for that leg)
    window.scRevise = (id, sym) => {
        const s = (S.items || []).find(x => x.id === id) || {}, l = ((s.result || {}).filled || []).find(x => x.symbol === sym) || {}, box = $('sced_' + id); if (!box) return;
        const lp = LTP[sym], sell = l.side === 'SELL';
        box.classList.remove('hidden'); box.classList.add('sc-modal');
        box.innerHTML = `<div><b>✏️ Revise ${esc(sym)}</b> <span class="text-gray-500">${sell ? 'sold' : 'bought'} ${l.qty} @ ${(+l.avg).toFixed(2)} · LTP ${lp != null ? (+lp).toFixed(2) : '—'}</span></div>
            <div class="sc-row" style="margin-top:10px"><button class="sc-sim" type="button" onclick="scReviseGo('${id}','${esc(sym)}','be')">⚖️ Stop to breakeven (${(+l.avg).toFixed(2)})</button></div>
            <div class="sc-row"><label>Stop at ₹</label><input id="rvs_${id}" type="number" step="0.05" value="${l.sl_px ?? ''}" style="width:110px" placeholder="${sell ? 'above LTP' : 'below LTP'}">
                <label>Target at ₹</label><input id="rvt_${id}" type="number" step="0.05" value="${l.tp_px ?? ''}" style="width:110px" placeholder="${sell ? 'below LTP' : 'above LTP'}">
                <button class="sc-sim" type="button" onclick="scReviseGo('${id}','${esc(sym)}','px')">Set</button></div>
            <div class="sc-row">${l.sl_px != null || l.tp_px != null ? `<button class="sc-x" type="button" onclick="scReviseGo('${id}','${esc(sym)}','clear')">↩ Back to the exit rules</button>` : ''}
                <button class="sc-x" type="button" onclick="document.getElementById('sced_${id}').classList.add('hidden')">Cancel</button></div>
            <div class="text-xs text-gray-500">Your price replaces this leg's % stop / target; the run's other rules (time, P&amp;L, locks) stay. A level already crossed exits at once.</div><div id="rvm_${id}" class="text-xs"></div>`;
    };
    window.scReviseGo = async (id, sym, how) => {
        const body = { id, symbol: sym };
        if (how === 'be') body.stop = 'be'; else if (how === 'clear') body.clear = true; else { body.stop = $('rvs_' + id).value; body.target = $('rvt_' + id).value; }
        try { const d = await call('schedules/leg-revise', 'POST', body); if (!d.success) throw new Error(d.error);
            document.getElementById('sced_' + id).classList.add('hidden'); list(d.schedules); } catch (e) { $('rvm_' + id).innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    window.scResume = id => {
        const s = (S.items || []).find(x => x.id === id), box = $('sced_' + id); if (!s || !box) return;
        box.classList.remove('hidden'); box.classList.add('sc-modal');
        box.innerHTML = `<div class="sc-row"><b>▶️ Resume watching with</b>
            <button class="sc-sim" type="button" onclick="scResumeMode('${id}','orig')">Original rules</button>
            <button class="sc-sim" type="button" onclick="scResumeMode('${id}','new')">New rules</button>
            <button class="sc-x" type="button" onclick="document.getElementById('sced_${id}').classList.add('hidden')">Cancel</button></div><div id="rsb_${id}"></div>`;
    };
    window.scResumeMode = (id, mode) => {
        const s = (S.items || []).find(x => x.id === id), b = $('rsb_' + id), p = 'rw' + id; if (!s || !b) return;
        S.rsMode = Object.assign(S.rsMode || {}, { [id]: mode });
        b.innerHTML = (mode === 'new' ? `<div class="text-xs text-gray-500">New exit rules — start from the original, change anything</div>${ExitRules.html(p, { und: s.index })}` : `<div class="text-xs text-gray-500">Original rules: ${esc(ExitRules.text(s.exit || {}, s.index).join(' · ') || 'none')}</div>`)
            + `<div class="sc-row"><button class="sc-sim" type="button" onclick="scResumeCheck('${id}')">📏 Check distances</button></div><div id="rsc_${id}" class="text-xs"></div>`;
        if (mode === 'new') { ExitRules.wire(p); const cap = (s.exit || {}).cap || (s.result || {}).cap; if (cap) ExitRules.setCap(p, cap);
            ExitRules.set(p, Object.assign({}, s.exit || {}, (s.exit || {}).at ? { at: s.exit.at.slice(0, 8) } : {})); }
        scResumeCheck(id);
    };
    window.scResumeCheck = async id => {
        const mode = (S.rsMode || {})[id], o = $('rsc_' + id); let exit;
        if (mode === 'new') { try { exit = ExitRules.get('rw' + id); } catch (e) { o.innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; return; } }
        o.textContent = 'Checking…';
        try { const d = await call('schedules/watch', 'POST', Object.assign({ id, action: 'check' }, exit !== undefined ? { exit } : {}));
            if (!d.success) throw new Error(d.error);
            const hit = (d.check || []).some(c => c.hit);
            S.rsExit = Object.assign(S.rsExit || {}, { [id]: exit });
            o.innerHTML = `<div style="margin-top:4px;padding:8px 10px;border-radius:8px;border:1px solid ${hit ? '#b91c1c' : 'var(--border)'};line-height:1.6"><b>Distance to each rule</b>
                ${(d.check || []).map(c => `<div style="color:${c.hit ? '#ef4444' : 'inherit'};font-weight:${c.hit ? 800 : 500}">${esc(c.text)}</div>`).join('') || '<div>no rule to check</div>'}
                ${hit ? '<div style="color:#ef4444;font-weight:800;margin-top:4px">⚠️ A rule is already past — resuming will exit right away.</div>' : ''}</div>
                <div class="sc-row"><button class="sc-sim" type="button" style="${hit ? 'background:#b91c1c;color:#fff' : ''}" onclick="scResumeGo('${id}')">${hit ? '⚠️ Resume anyway — exits immediately' : '✓ Looks right — resume watching'}</button></div>`;
        } catch (e) { o.innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    window.scResumeGo = id => scWatch(id, 'resume', (S.rsExit || {})[id]);
    function scEditInline(s) {
        const box = $('sced_' + s.id); if (!box) return; box.classList.remove('sc-modal');
        if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
        const h = s.harvest && s.harvest.on ? s.harvest : null;
        if (!h) {                                  // ✏️ strategy run: change or add any exit rule while it runs
            const p = 'ie' + s.id;
            box.innerHTML = `<div class="text-xs text-gray-500" style="margin-bottom:4px">✏️ Exit rules for this run — tick, untick or change anything; it applies from the next second (strikes stay as they are)</div>
                ${ExitRules.html(p, { und: s.index })}
                <div class="sc-row"><button class="sc-sim" type="button" onclick="scEditSave('${s.id}')">💾 Save exit rules</button><span id="sce_m_${s.id}" class="text-xs"></span></div>`;
            box.classList.remove('hidden');
            ExitRules.wire(p);
            const cap = (s.exit || {}).cap || (s.result || {}).cap;
            if (cap) ExitRules.setCap(p, cap);
            ExitRules.set(p, Object.assign({}, s.exit || {}, (s.exit || {}).at ? { at: s.exit.at.slice(0, 8) } : {}));
            return;
        }
        box.innerHTML = `<div class="sc-row"><label>Exit at</label><input id="sce_x_${s.id}" type="time" step="1" value="${(s.exit || {}).at || ''}">
            ${h ? rulesOf(h).map(([k, l]) => /_on$/.test(k) ? `<label class="sc-chk"><input id="sce_${k}_${s.id}" type="checkbox" ${(h[k] ?? true) ? 'checked' : ''}> ${l}</label>`
                : `<label>${l}</label><input id="sce_${k}_${s.id}" type="number" step="any" value="${h[k] ?? ''}" style="width:70px">`).join('') : ''}
            <button class="sc-sim" type="button" onclick="scEditSave('${s.id}')">💾 Save</button><span id="sce_m_${s.id}" class="text-xs"></span></div>
            <div class="text-xs text-gray-500">${s.status === 'open' ? 'Running — the strikes stay as they are; the new exit time and rules apply from the next second.' : 'Positions harvest — exit time and rules can be changed.'}</div>`;
        box.classList.remove('hidden');
    }
    window.scEditSave = async id => {
        const s = (S.items || []).find(x => x.id === id); if (!s) return;
        let body;
        if (!(s.harvest && s.harvest.on)) {
            try { body = { id, exit: ExitRules.get('ie' + id) }; } catch (e) { $('sce_m_' + id).innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; return; }
            try { const d = await call('schedules/edit', 'POST', body); if (!d.success) throw new Error(d.error); list(d.schedules); }
            catch (e) { $('sce_m_' + id).innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
            return;
        }
        body = { id, exit_at: $('sce_x_' + id).value || null };
        if (s.harvest && s.harvest.on) {
            body.harvest = {}; rulesOf(s.harvest).forEach(([k]) => { const el = $(`sce_${k}_${id}`); body.harvest[k] = /_on$/.test(k) ? el.checked : +el.value; });
        }
        try {
            const d = await call('schedules/edit', 'POST', body);
            if (!d.success) throw new Error(d.error);
            list(d.schedules);
        } catch (e) { $('sce_m_' + id).innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    // ── repeat helpers ──
    // with Repeat ticked, the times box holds ALL the times (it starts with the entry time) and the single Time box is hidden
    window.repUi = p => { const on = $(p + 'Rep').checked, tb = $('scAt');
        $(p + 'RepW').classList.toggle('sc-dim', !on);
        const row = $('scTimeRow'); if (row) row.style.display = on ? 'none' : '';
        if (on && !$(p + 'Times').value.trim()) $(p + 'Times').value = tb.value; };
    const DN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    function repGet(p) {
        if (!$(p + 'Rep') || !$(p + 'Rep').checked) return null;
        const days = [...document.querySelectorAll('.' + p + 'Day:checked')].map(c => +c.value);
        const norm = v => { const q = v.split(':').map(Number); if (q[0] >= 1 && q[0] <= 3) q[0] += 12;   // 1:15–3:30 = afternoon
        return `${String(q[0]).padStart(2, '0')}:${String(q[1] || 0).padStart(2, '0')}` + (q[2] ? `:${String(q[2]).padStart(2, '0')}` : ''); };
        const times = [...new Set($(p + 'Times').value.split(/[,\s]+/).filter(Boolean).map(norm))].sort();
        if (!times.length) times.push(norm($('scAt').value));
        $('scAt').value = times[0];
        return { days, times, exp_rule: $(p + 'ExpRule').value };
    }
    function repSet(p, r, first) {
        $(p + 'Rep').checked = !!r; repUi(p);
        document.querySelectorAll('.' + p + 'Day').forEach(c => { c.checked = !r || r.days.includes(+c.value); });
        $(p + 'Times').value = r ? r.times.join(', ') : ''; if (r && r.exp_rule && r.exp_rule !== 'pos') $(p + 'ExpRule').value = r.exp_rule; repUi(p);
    }
    const repTxt = r => `every ${r.days.length === 5 ? 'weekday' : r.days.map(d => DN[d]).join(', ')} at ${r.times.join(', ')}`;
    async function refresh() { if (document.querySelector('.sc-edbox:not(.hidden)')) return; try { const d = await call('schedules'); if (d.success) list(d.schedules); } catch (e) { /* */ } }
    window.scSimulate = () => {
        const rows = (S.lastOrders || []).map(o => ({ symbol: o.tradingsymbol, sign: o.transaction_type === 'SELL' ? -1 : 1, lots: o.lots }));
        if (!rows.length) return;
        if (typeof window.simulateRows === 'function') window.simulateRows(rows);
    };
    window.scDelete = async id => {
        if (!confirm('Remove this schedule from the list?')) return;
        const d = await call('schedules', 'DELETE', { id, remove: true }); if (d.success) list(d.schedules);
    };
    // ⚡ Deploy now (repeating): a LIVE strategy schedule opens a basket right here — today's legs at the current
    // ATM (expiry by its rule) to adjust strikes / lots / product, live margin, the shared Exit panel pre-filled
    // with its exits — then deploys through the same backend as the basket's 🎯 Deploy with rules.
    // Paper and option-selling (harvest) schedules deploy at once as before.
    window.scNow = async id => {
        const s = (S.items || []).find(x => x.id === id);
        const paper = s && (s.paper || (s.harvest && s.harvest.on && s.harvest.paper));
        if (s && !paper && !(s.harvest && s.harvest.on)) return nbOpen(s);
        if (!confirm(`Deploy ${s ? s.name : 'this schedule'} once, right now?\n\nIt uses this schedule's expiry rule, lots, exits and settings — ${paper ? 'paper, nothing is sent to Kite' : 'REAL MARKET orders'}. The repeating schedule itself is unchanged.`)) return;
        const d = await call('schedules/now', 'POST', { id });
        if (d.success) { list(d.schedules); scTab(paper ? 'paper' : 'live'); } else alert(d.error);
    };
    const NB = { legs: [], busy: false, done: false };
    async function nbOpen(s) {
        const d = await call('schedules/now-orders', 'POST', { id: s.id });
        if (!d.success) { alert(d.error); return; }
        Object.assign(NB, { s, d, legs: d.orders.map(o => ({ ...o })), product: d.orders[0] ? d.orders[0].product : 'NRML', busy: false, done: false });
        $('nbModal')?.remove();
        const m = document.createElement('div'); m.id = 'nbModal'; m.className = 'nb-wrap';
        m.innerHTML = `<div class="nb-box">
            <div class="nb-head"><b>⚡ Deploy now · ${esc(s.name)}</b> <span class="text-gray-400">${esc(d.index)} · ${esc(d.expiry)} · spot ${(+d.spot).toFixed(1)}</span>
                <button class="nb-x" onclick="nbClose()">✕</button></div>
            <div class="sc-row"><label>All legs · lots</label><span class="tp-stepper"><button type="button" onclick="nbLotsAll(-1)">−</button><button type="button" onclick="nbLotsAll(1)">+</button></span>
                <label style="margin-left:auto">Product</label>${seg('nbProd', [['MIS', 'MIS'], ['NRML', 'NRML']], NB.product)}</div>
            <div id="nbLegs"></div>
            <div id="nbMargin" class="sc-pv-m"></div>
            <div class="nb-sec">Exit <span class="text-gray-500 font-normal text-xs">from the schedule — change anything; whichever comes first</span></div>
            <div data-exit>${ExitRules.html('nb', { und: d.index })}</div>
            <div id="nbMsg" class="text-xs" style="margin-top:8px"></div>
            <button id="nbGo" class="sc-go" type="button" onclick="nbGo()">⚡ Deploy now with these exits</button>
            <div class="text-xs text-gray-500" style="margin-top:6px">REAL MARKET orders, buys first, margin checked · follow it under Schedules → ⚡ Live · the repeating schedule is unchanged</div></div>`;
        m.onclick = e => { if (e.target === m) nbClose(); };
        document.body.appendChild(m);
        $('nbProd').onclick = e => { const b = e.target.closest('button'); if (!b) return; [...$('nbProd').children].forEach(x => x.classList.toggle('on', x === b)); NB.product = b.dataset.v; nbMargin(); };
        ExitRules.wire('nb'); ExitRules.set('nb', d.exit);
        nbDraw(); nbMargin();
    }
    window.nbClose = () => { $('nbModal')?.remove(); };
    function nbDraw() {
        $('nbLegs').innerHTML = `<div class="bt-legs">${NB.legs.map((l, i) => { const sell = l.transaction_type === 'SELL';
            return `<div class="bt-leg ${sell ? 'bk-sell' : 'bk-buy'}"><span class="bk-side">${sell ? 'S' : 'B'}</span>
                <b>${l.strike != null && !/FUT$/.test(l.tradingsymbol) ? l.strike + ' ' + l.tradingsymbol.slice(-2) : 'FUT'}</b><small>${esc(l.tradingsymbol)}</small>
                <span class="bt-px">${l.last_price != null ? '@ ' + (+l.last_price).toFixed(2) : '—'}</span>
                ${/FUT$/.test(l.tradingsymbol) ? '' : `<span class="tp-stepper"><button type="button" onclick="nbShift(${i},-1)">◂</button><button type="button" onclick="nbShift(${i},1)">▸</button></span>`}
                <span class="tp-stepper"><button type="button" onclick="nbLots(${i},-1)">−</button></span><small>${l.lots} lot${l.lots > 1 ? 's' : ''}</small><span class="tp-stepper"><button type="button" onclick="nbLots(${i},1)">+</button></span></div>`; }).join('')}</div>`;
    }
    const nbOrders = () => NB.legs.map(l => ({ exchange: l.exchange, tradingsymbol: l.tradingsymbol, transaction_type: l.transaction_type, lots: l.lots, product: NB.product, order_type: 'MARKET' }));
    let nbT = null;
    function nbMargin() {
        clearTimeout(nbT); $('nbMargin').textContent = 'Checking margin…'; ExitRules.setCap('nb', null);
        nbT = setTimeout(async () => {
            try { const m = await call('strategy/check-basket-margin', 'POST', { orders: nbOrders() }); if (!m.success) throw new Error(m.error);
                const f = v => '₹' + Math.round(v).toLocaleString('en-IN');
                $('nbMargin').innerHTML = `Required <b>${f(m.total_required)}</b> · Available <b>${f(m.available_balance)}</b> <span class="${m.sufficient ? 'text-green-400' : 'text-red-400'}">${m.sufficient ? '✓ Sufficient' : '✗ Insufficient'}</span>`;
                ExitRules.setCap('nb', m.total_required);
            } catch (e) { $('nbMargin').innerHTML = `<span class="text-red-400">margin: ${esc(e.message)}</span>`; }
        }, 250);
    }
    window.nbLots = (i, dl) => { const l = NB.legs[i]; l.lots = Math.max(1, l.lots + dl); nbDraw(); nbMargin(); };
    window.nbLotsAll = dl => {       // sets keep the ratio (1:1:2 → 2:2:4)
        const gcd = (x, y) => y ? gcd(y, x % y) : x, g = NB.legs.reduce((a, l) => gcd(a, l.lots), 0) || 1, next = Math.max(1, g + dl);
        NB.legs.forEach(l => { l.lots = l.lots / g * next; }); nbDraw(); nbMargin();
    };
    window.nbShift = async (i, steps) => {
        const l = NB.legs[i];
        try { const r = await call('strategy/shift-strike', 'POST', { tradingsymbol: l.tradingsymbol, steps }); if (!r.success) throw new Error(r.error);
            Object.assign(l, { tradingsymbol: r.tradingsymbol, strike: r.strike, last_price: r.last_price }); nbDraw(); nbMargin();
        } catch (e) { $('nbMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    window.nbGo = async () => {
        if (NB.done) { nbClose(); return; }
        if (NB.busy) return;
        let ex; try { ex = ExitRules.get('nb'); } catch (e) { $('nbMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; return; }
        const legs = NB.legs.map(l => `${l.transaction_type[0]} ${l.lots}L ${l.tradingsymbol}`).join('\n');
        if (!confirm(`Place ${NB.legs.length} leg(s) now with REAL MARKET orders (${NB.product})?\n\n${legs}\n\nExit: ${ExitRules.text(ex, NB.d.index).join(' or ') || 'none — manual'}.`)) return;
        NB.busy = true; $('nbMsg').textContent = 'Deploying…';
        try {
            const d = await call('schedules/basket-rules', 'POST', { product: NB.product, exit: ex, name: NB.s.name,
                orders: NB.legs.map(l => ({ tradingsymbol: l.tradingsymbol, transaction_type: l.transaction_type, lots: l.lots, product: NB.product })) });
            if (!d.success) throw new Error(d.error || 'failed');
            NB.done = true;
            $('nbMsg').innerHTML = '<span class="text-green-400">✓ Deploying in ~2 s — follow it under Schedules → ⚡ Live.</span>';
            const b = $('nbGo'); b.textContent = '✓ Deployed — close'; b.style.background = '#15803d';
            const l = await call('schedules'); if (l && l.schedules) { list(l.schedules); scTab('live'); }
        } catch (e) { $('nbMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
        finally { NB.busy = false; }
    };
    function revGet() { return { kind: 'reversal', until: $('scRevUntil').value, at_end: $('scRevEnd').value, layers: { c30: { on: $('scRev30').checked, cover: +$('scRev30c').value, cap: +$('scRev30x').value }, c60: { on: $('scRev60').checked, cover: +$('scRev60c').value, cap: +$('scRev60x').value }, day: { on: $('scRevD').checked, from: $('scRevDf').value, pct: +$('scRevDp').value } } }; }
    function revSet(t) {
        const L = t.layers || { c30: { on: t.tf == 30, cover: t.cover }, c60: { on: t.tf == 60, cover: t.cover }, day: { on: false } };
        $('scRev30').checked = !!L.c30.on; $('scRev30c').value = L.c30.cover || 70; $('scRev30x').value = L.c30.cap || 150;
        $('scRev60').checked = !!L.c60.on; $('scRev60c').value = L.c60.cover || 70; $('scRev60x').value = L.c60.cap || 150;
        $('scRevD').checked = !!L.day.on; $('scRevDf').value = L.day.from || '11:15'; $('scRevDp').value = L.day.pct || 50;
        $('scRevUntil').value = t.until || '14:00'; $('scRevEnd').value = t.at_end || 'skip';
    }
    function trigTxt(t, idx) {
        const n = idx ? idx + ' ' : '';
        const L = t.layers || { c30: { on: t.tf == 30, cover: t.cover }, c60: { on: t.tf == 60, cover: t.cover }, day: { on: false } };
        const ls = [L.c30.on && `30-min ${L.c30.cover}%`, L.c60.on && `60-min ${L.c60.cover}%`, L.day.on && `day range ${L.day.pct}% from ${L.day.from}`].filter(Boolean);
        return `recovery watch on ${n}(${ls.join(' · ')}) until ${t.until}, then ${t.at_end === 'deploy' ? 'deploy anyway' : 'skip'}`;
    }
    window.scFireNow = async id => {
        const s = (S.items || []).find(x => x.id === id);
        if (!confirm(`Deploy ${s ? s.name : 'this schedule'} now, skipping its entry trigger?\n\n${s && s.paper ? 'Paper — nothing is sent to Kite.' : 'REAL MARKET orders.'}`)) return;
        const d = await call('schedules/fire-now', 'POST', { id });
        if (d.success) refresh(); else alert(d.error);
    };
    window.scPause = async (id, on) => {
        const d = await call('schedules/pause', 'POST', { id, paused: on });
        if (d.success) list(d.schedules); else alert(d.error);
    };
    window.scTick = async (id, sel) => {
        const d = await call('schedules/tick', 'POST', { id, tick: +sel.value });
        if (!d.success) { alert(d.error); return; }
        sel.blur();
    };
    window.scDelay = async id => {
        const d = await call('schedules/delay-book', 'POST', { id });
        if (!d.success) alert(d.error);
    };
    window.scForce = async (id, sym) => {
        const s = (S.items || []).find(x => x.id === id); if (!s) return;
        const st = (s.result || {}).hv || {}, l = (st.legs || []).find(x => x.symbol === sym) || {}, p = (st.mark || {})[sym];
        const live = !(s.harvest && s.harvest.paper);
        if (!confirm(`Book ${sym} now${p ? ` (~${(+p).toFixed(2)}, entry ${(+l.entry).toFixed(2)})` : ''}?\n\n${st.won ? 'Closes this leg.' : 'This becomes the booking: base = net now, then the stop / stepped base / give-back rules trail the rest.'}\n${live ? '⚡ LIVE — a real MARKET sell is placed.' : '📝 Paper.'}`)) return;
        const d = await call('schedules/force-book', 'POST', { id, symbol: sym });
        if (!d.success) alert(d.error);
    };
    window.scExitNow = async id => {
        const s = (S.items || []).find(x => x.id === id); if (!s) return;
        const live = !(s.harvest && s.harvest.on && s.harvest.paper);
        if (!confirm(`Exit ${s.name} now?\n\nEvery leg this schedule still holds is closed${live ? ' with real MARKET orders (smart exit when it is on)' : ' (paper — nothing is sent to Kite)'}, and it stops watching.`)) return;
        const d = await call('schedules/exit-now', 'POST', { id });
        if (d.success) list(d.schedules); else alert(d.error);
    };
    // bulk actions on the tab you are looking at
    window.scBulkSets = arr => ({
        pause: arr.filter(x => ['pending', 'repeat'].includes(x.status) && !x.paused),
        resume: arr.filter(x => ['pending', 'repeat'].includes(x.status) && x.paused),
        stop: arr.filter(x => ['pending', 'open', 'repeat'].includes(x.status)),
        del: arr.filter(x => !['pending', 'open', 'repeat', 'firing', 'closing'].includes(x.status)) });
    window.scBulk = async k => {
        const items = S.items || [];
        const isTpl = x => ['repeat', 'stopped'].includes(x.status);
        const isPaper = x => !!(x.paper || (x.harvest && x.harvest.on && x.harvest.paper));
        const tab = { rep: items.filter(isTpl), live: items.filter(x => !isTpl(x) && !isPaper(x)), paper: items.filter(x => !isTpl(x) && isPaper(x)) }[SC_TAB] || [];
        const sel = scBulkSets(tab)[k];
        const msg = { pause: `Pause all ${sel.length}?`, resume: `Resume all ${sel.length}?`,
            stop: `Stop all ${sel.length}?\n\nRepeating ones stop repeating, pending ones are cancelled, running ones stop watching — open positions STAY OPEN (nothing is exited).`,
            del: `Remove all ${sel.length} finished schedules from the list?` }[k];
        if (!sel.length || !confirm(msg)) return;
        let d;
        for (const x of sel) {
            d = k === 'pause' || k === 'resume' ? await call('schedules/pause', 'POST', { id: x.id, paused: k === 'pause' })
              : await call('schedules', 'DELETE', k === 'del' ? { id: x.id, remove: true } : { id: x.id });
        }
        if (d && d.success) list(d.schedules); else if (d) alert(d.error);
    };
    window.scStopExitWatches = async () => {
        const ids = (S.items || []).filter(x => x.status === 'open' && x.result && x.result.atm == null && (x.result.filled || []).length).map(x => x.id);
        if (!confirm(`Stop all ${ids.length} exit-rule watches?\n\nOnly the watches are removed — your positions stay open.`)) return;
        let d; for (const id of ids) d = await call('schedules', 'DELETE', { id });
        if (d && d.success) list(d.schedules);
    };
    window.scCancel = async (id, st) => {
        if (!confirm(st === 'repeat' ? 'Stop repeating? Entries already made for today stay as they are.' : st === 'open' ? 'Stop watching the exit? The positions stay open and you manage them yourself.' : 'Cancel this schedule?')) return;
        const d = await call('schedules', 'DELETE', { id }); if (d.success) list(d.schedules);
    };

    function picker() {
        document.getElementById('scPickPop')?.remove();
        const pop = document.createElement('div');
        pop.id = 'scPickPop'; pop.className = 'st-pop';
        const cur = (pool()[S.key] || {}).dir;
        let tab = cur === 'up' ? 'up' : cur === 'down' ? 'down' : 'flat';
        const P0 = pool(), TOP = ['spread_pair', 'bear_call', 'bull_put', 'ladder_pair', 'bear_put_ladder', 'bull_call_ladder', 'rocket_pair', 'put_rocket', 'call_rocket', 'rocket_pair_itm', 'put_rocket_itm', 'call_rocket_itm'];
        const all = [...TOP.filter(k => P0[k]), ...Object.keys(P0).filter(k => !TOP.includes(k))].map((k, i) => ({ k, st: P0[k], rank: i + 1 }));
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
            if (row) { S.key = row.dataset.k; S.pmap = {}; pop.remove(); paramsUi(); if (!S.editId) { const k = segVal('scTrig'); if (k === 'time') scDefaults(); else if (k === 'reversal') scRevDefaults(); } }
        });
        document.addEventListener('keydown', function esc_(e) { if (e.key === 'Escape') { pop.remove(); document.removeEventListener('keydown', esc_); } });
        document.body.appendChild(pop);
    }

    window.initSchedules = () => {
        render();
        refresh();
        clearInterval(S.timer);
        S.timer = setInterval(() => { if ($('schedulesPage').classList.contains('hidden')) return;     // every second while a run is open, else every 5 s
            S.tk = (S.tk || 0) + 1; if ((S.items || []).some(x => ['open', 'firing', 'closing'].includes(x.status)) || S.tk % 10 === 0) refresh(); }, 500);
        clearInterval(S.pvTimer);
        S.pvTimer = setInterval(() => { if (!$('schedulesPage').classList.contains('hidden')) preview(); }, 30000);
    };
})();
