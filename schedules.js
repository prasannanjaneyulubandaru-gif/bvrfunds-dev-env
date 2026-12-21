// Schedules page — enter a strategy automatically (time / index level / index range) and optionally
// exit it automatically (time and/or index leaving a range, e.g. the breakevens).
// Strikes are resolved on the server when the entry fires. A schedule is for one trading day.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : 'https://bvrfunds.top';
    const $ = id => document.getElementById(id);
    const uid = () => sessionStorage.getItem('user_id');
    const call = (path, method, body) => fetch(`${API}/api/${path}`, { method: method || 'GET',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() }, body: body ? JSON.stringify(body) : undefined }).then(r => r.json());
    const STEP = { NIFTY: 50, BANKNIFTY: 100, SENSEX: 100 };
    // strategy distances are kept per underlying, so one underlying's values never carry over to another
    // stocks list monthly contracts only — their expiry rule is locked to Monthly
    const IDXS = ['NIFTY', 'BANKNIFTY', 'SENSEX'];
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
    const DEFP = { NIFTY: { wing: 200, hedge: 500, in: 50, out: 100 }, BANKNIFTY: { wing: 500, hedge: 2500, in: 100, out: 200 }, SENSEX: { wing: 600, hedge: 2500, in: 100, out: 300 } };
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
        if (S.adjKey !== S.key + S.index) { S.adj = []; S.adjKey = S.key + S.index; }
        return st.legs(0, p).map(([side, type, k, mult, tag], i) => [side, type, k == null ? null : typeof k === 'number' ? k + (S.adj[i] || 0) * STEP[S.index] : k, mult || 1, tag || '']);
    }
    window.scShift = (i, dir) => { S.adj[i] = (S.adj[i] || 0) + dir; preview(); };
    function form() {
        return { index: S.index, expiry: $('scExp').value, lots: +$('scLots').value || 1, product: $('scProd').value,
                 name: (pool()[S.key] || {}).name, legs: relLegs(), params: P() };
    }

    function render() {
        const box = $('schedulesPage');
        if (!box || box.dataset.built === '3') return;
        box.dataset.built = '3';
        box.innerHTML = `
        <div class="sc-head"><h2 class="text-lg font-bold">Schedules</h2>
            <div class="text-xs text-gray-400">Enter a strategy automatically, and optionally exit it automatically. Each schedule is for one trading day — made after 15:30 it's for the next one.</div></div>
        <div class="sc-row sc-mt">${seg('scMode', [['strategy', '🧩 Strategy'], ['short', '🔻 Option selling']], 'strategy')}</div>
        <div class="sc-card sc-mt sc-hvcard" id="hvCardBox">
            <div class="sc-row" style="display:none">${seg('hvKind', [['candle', '🕯️ Candle harvest'], ['hybrid', '🪽 Wing harvest'], ['short', '🔻 Option selling']], 'candle')}</div>
            <div class="sc-row"><span id="hvTitle" class="sc-sec0 m-0">🪽 Wing harvest</span>
                <span id="hvVerTxt" class="text-xs text-gray-400">each leg's own P&amp;L as % of your Kite funds: arm, step the trigger up, book the leg one step below its best; the other leg then trails — plus a stop-loss, and optional profit lock and replacement</span></div>
            <div class="sc-row" id="hvSrcRow">${seg('hvSrc', [['new', 'New straddle / strangle'], ['pos', 'My open positions']], 'new')}</div>
            <div id="hvPosBox" class="hidden"></div>
            <div class="sc-row" id="hvNewRow">
                ${seg('hvStrat', [['straddle', 'Long Straddle'], ['strangle', 'Long Strangle'], ['sstraddle', 'Short Straddle'], ['sstrangle', 'Short Strangle']], 'straddle')}
                <span id="hvWidthW" class="sc-inline hidden"><label>Strikes ±</label><input id="hvWidth" type="number" min="50" step="50" value="100" style="width:80px"></span>
                ${seg('hvIdx', [['NIFTY', 'NIFTY'], ['BANKNIFTY', 'BANKNIFTY'], ['SENSEX', 'SENSEX']], 'NIFTY')}
                <label>Expiry</label><select id="hvExp"></select>
                <label>Lots</label><input id="hvLots" type="number" min="1" value="3" style="width:64px">
                <label>Product</label><select id="hvProd"><option>NRML</option><option selected>MIS</option></select></div>
            <div class="sc-row">
                <span id="hvEntryW" class="sc-inline"><label>Entry at</label><span class="hv-tw"><input id="hvAt" type="text" inputmode="numeric" maxlength="8" min="09:15" max="15:29" value="09:15:30" onkeydown="hvTKey(event)" onblur="hvTFix(this)"><span class="hv-tsp"><button type="button" tabindex="-1" onclick="hvT(\'hvAt\',15)">▴</button><button type="button" tabindex="-1" onclick="hvT(\'hvAt\',-15)">▾</button></span></span>
</span>
                <label class="sc-chk" id="hvExChkW" style="display:none"><input type="checkbox" id="hvExOn"></label><span id="hvExAW" class="sc-inline"><label>Exit after</label><input id="hvExAfter" type="number" min="1" max="375" step="15" value="58" style="width:76px"><span>min</span></span>
                <span id="hvExAtW" class="sc-inline" style="display:none"><label>Exit at</label><input id="hvSExAt" type="text" inputmode="numeric" maxlength="5" value="15:00" style="width:76px"><span class="text-xs text-gray-400">every entry is held until then unless a rule exits first</span></span>
                <span class="sc-sep">·</span>
                <span id="hvWingW" class="sc-inline"><span class="text-xs text-gray-400">capital = today's Kite funds ·</span>
                <label>Leg arms at</label><input id="hvWArm" type="number" min="0.1" step="0.5" value="4" style="width:66px"><span>%</span>
                <label>step</label><input id="hvWStep" type="number" min="0.05" step="0.1" value="1" style="width:66px"><span>%</span>
                <span id="hvWLossW" class="sc-inline"><label>trail the other leg by</label><input id="hvWLoss" type="number" min="0.05" step="0.25" value="1" style="width:66px"><span>%</span></span>
                <label>stop-loss</label><input id="hvWSL" type="number" min="0.1" step="0.25" value="2" style="width:66px"><span>%</span>
                <span id="hvHybW" class="sc-inline" style="display:none"><span class="text-xs text-gray-400">· after the first booking: base = net then, stop base − stop-loss %,</span>
                <label class="sc-chk"><input type="checkbox" id="hvHStpOn" checked> step the base every</label><input id="hvHStp" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>% (stop follows, base − stop-loss)</span>
                <label class="sc-chk"><input type="checkbox" id="hvHGiveOn"> once net ≥ base +</label><input id="hvHTgt" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>%, give back</span>
                <input id="hvHGive" type="number" min="1" max="99" step="5" value="50" style="width:56px"><span>% of the best · whichever stop is higher</span></span></span>
                <span id="hvTrendW" class="sc-inline" style="display:none"><span class="text-xs text-gray-400">buy the straddle ·</span>
                <label>pick a side when a leg is up</label><input id="hvTPick" type="number" min="0.1" step="0.25" value="0.75" style="width:56px"><span>% → cut the other ·</span>
                <label>ride it with a stop</label><input id="hvTTsl" type="number" min="0.1" step="0.25" value="1.5" style="width:56px"><span>% behind ·</span>
                <label>stop-loss</label><input id="hvTSL" type="number" min="0.1" step="0.25" value="1" style="width:56px"><span>% of capital</span>
                <label class="sc-chk"><input type="checkbox" id="hvTStpOn" checked> step every</label><input id="hvTStp" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>%</span>
                <label class="sc-chk"><input type="checkbox" id="hvTGiveOn"> once net ≥ +</label><input id="hvTTgt" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>%, give back</span>
                <input id="hvTGive" type="number" min="1" max="99" step="5" value="30" style="width:56px"><span>% of the best</span>
                <label class="sc-chk"><input type="checkbox" id="hvTAddOn"> add</label><input id="hvTAdd" type="number" min="1" value="1" style="width:48px"><span>lot(s) at each step, at most</span>
                <input id="hvTAddMax" type="number" min="0" max="10" value="2" style="width:48px"><span>times</span></span>
                <span id="hvQuickW" class="sc-inline" style="display:none"><span class="text-xs text-gray-400">a long straddle held for the Exit after minutes (5 or 10) ·</span>
                <label class="sc-chk"><input type="checkbox" id="hvQTgtOn" checked> exit at net +</label><input id="hvQTgt" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>% ·</span>
                <label>stop-loss</label><input id="hvOSL" type="number" min="0.1" step="0.25" value="1" style="width:56px"><span>% of capital</span>
                <label class="sc-chk"><input type="checkbox" id="hvOStpOn" checked> step every</label><input id="hvOStp" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>%</span>
                <label class="sc-chk"><input type="checkbox" id="hvOGiveOn"> once net ≥ +</label><input id="hvOTgt" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>%, give back</span>
                <input id="hvOGive" type="number" min="1" max="99" step="5" value="30" style="width:56px"><span>% of the best · untick the exit to let the trail run</span></span>
                <span id="hvShortW" class="sc-inline" style="display:none"><span class="text-xs text-gray-400">always hedged ·</span>
                <label>hedges</label><input id="hvSHedge" type="number" min="50" step="50" value="500" style="width:72px"><span>pts beyond each sold strike ·</span>
                <label>kill switch</label><input id="hvSKill" type="number" min="0.1" step="0.25" value="1.5" style="width:62px"><span>% of capital (beats every rule)</span>
                <span id="hvSStrdW" class="sc-inline"><span class="sc-sep">·</span><label class="sc-chk"><input type="checkbox" id="hvSSlOn" onchange="hvSUi()"> stop each sold leg at +</label>
                <select id="hvSSl"><option value="30" selected>30</option><option value="40">40</option></select><span>% of its fill</span>
                <span id="hvSBeTxt" class="text-xs text-gray-400" style="display:none">unticked: exit everything when the index touches a breakeven (strike ± net credit)</span></span>
                <span id="hvSStrgW" class="sc-inline" style="display:none"><span class="sc-sep">·</span><label>roll the winning leg when it is ≤</label><input id="hvSRTrig" type="number" min="10" max="95" step="5" value="60" style="width:56px"><span>% of the losing leg, to a strike priced ~</span>
                <input id="hvSRTo" type="number" min="10" max="100" step="5" value="75" style="width:56px"><span>% of it · at most</span><input id="hvSRMax" type="number" min="0" max="10" value="4" style="width:48px"><span>rolls · once it is a straddle, exit when one leg is</span>
                <input id="hvSRatio" type="number" min="1.1" max="10" step="0.1" value="2" style="width:56px"><span>× the other</span></span>
                <span id="hvSSlW" class="sc-inline"><span class="sc-sep">·</span><span id="hvSTrTxt" class="text-xs text-gray-400"></span>
                <label class="sc-chk"><input type="checkbox" id="hvSStpOn" checked> profit trail: every</label><input id="hvSStp" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>% the net gains, the stop rises that much · stop sits</span>
                <input id="hvSSL" type="number" min="0.1" step="0.25" value="1" style="width:56px"><span>% below the step</span>
                <label class="sc-chk"><input type="checkbox" id="hvSGiveOn"> once net ≥ base +</label><input id="hvSTgt" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>%, give back</span>
                <input id="hvSGive" type="number" min="1" max="99" step="5" value="50" style="width:56px"><span>% of the best (leg-stop straddle only)</span></span></span>
                <span id="hvCandleW" class="sc-inline" style="display:none"><label>candle</label><select id="hvCFrame" onchange="hvCFrameUi()"><option value="15">15 min</option><option value="30">30 min</option><option value="60" selected>1 hour</option></select>
                <label>book at each</label><input id="hvCWin" type="number" min="1" max="60" value="10" style="width:52px"><span>min after entry, then every that many min: the leg furthest up, flat ·</span>
                <label>min gain</label><input id="hvCMin" type="number" min="0" step="0.5" value="0" style="width:56px"><span>% (0 = any)</span>
                <label>stop-loss</label><input id="hvCSL" type="number" min="0.1" step="0.25" value="1" style="width:62px"><span>% of capital on the net,</span>
<span class="text-xs text-gray-400">· after the booking: base = net then, stop base − that %,</span>
                <label class="sc-chk"><input type="checkbox" id="hvCStpOn" checked> step the base every</label><input id="hvCStp" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>% (stop follows, base − stop-loss)</span>
                <label class="sc-chk"><input type="checkbox" id="hvCGiveOn"> once net ≥ base +</label><input id="hvCTgt" type="number" min="0.05" step="0.25" value="1" style="width:56px"><span>%, give back</span>
                <input id="hvCGive" type="number" min="1" max="99" step="5" value="50" style="width:56px"><span>% of the best · whichever stop is higher</span>
                <input id="hvCStep" type="hidden" value="50">
                <input id="hvCTrail" type="hidden" value="50"></span>
            </div>
            <div class="sc-row" id="hvLRRow"><label class="sc-chk"><input type="checkbox" id="hvLockOn" onchange="hvOpt()"> 🔒 Protect profit</label>
                <span id="hvLockW" class="sc-inline sc-dim"><label>total lock arm</label><input id="hvWTArm" type="number" min="0.05" step="0.05" value="1" style="width:66px"><span>%</span>
                <label>step</label><input id="hvWTStep" type="number" min="0.01" step="0.05" value="0.5" style="width:66px"><span>%</span></span>
                <span class="sc-sep">·</span>
                <label class="sc-chk"><input type="checkbox" id="hvReplOn" onchange="hvOpt()"> ♻️ Replacement</label>
                <span id="hvReplW" class="sc-inline sc-dim"><label>wait</label><input id="hvWWait" type="number" min="0" max="120" value="3" style="width:56px"><span>min</span>
                <label>replace</label><input id="hvDist" type="number" min="50" max="500" step="50" value="200" style="width:72px"><span>pts OTM</span>
                <label>max rolls / leg</label><input id="hvMax" type="number" min="0" max="10" value="2" style="width:56px"></span>
            </div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="hvBalOn" checked> ⚖️ Balanced entry: at the entry time watch 5 strikes (balanced ATM ±2), enter the first whose CE and PE are within</label>
                <input id="hvBalPts" type="number" min="0.5" step="1" value="10" style="width:60px"><span>pts · wait up to</span>
                <input id="hvBalWait" type="number" min="1" max="60" value="2" style="width:56px"><span>min, then enter the closest-priced strike anyway</span></div>
            <div class="sc-row"><label>⏱ Live acts on prices every</label><select id="hvTick">${[1, 5, 10, 15, 20, 30, 40, 45, 50, 55, 60].map(v => `<option value="${v}"${v === 30 ? ' selected' : ''}>${v === 1 ? 'every tick (off)' : v + ' s'}</option>`).join('')}</select>
                <span class="text-xs text-gray-400">bookings, trails, give-back and rolls are checked this often on live runs (ignores tick noise) · the stop-loss before the first booking and the kill switch still act every second · paper: everything every second · ✋ Book acts at once</span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="hvCapOn" checked onchange="hvCapUi(true, true)"> 💰 Use my own capital</label>
                <span id="hvCapW" class="sc-inline"><label>₹</label><input id="hvCap" type="number" min="1000" step="10000" value="138506" style="width:120px" oninput="hvCapUi()" onchange="hvCapUi(true)">
                <b id="hvCapTxt" class="text-yellow-300"></b></span>
                <span class="text-xs text-gray-400">every % rule (arm, step, trail, stop-loss, target) is measured on this · unticked = today's Kite opening balance</span></div>
            <div id="hvPv" class="sc-pv">…</div>
<div class="sc-row sc-actbtns" id="hvActBtns"><button id="hvNowBtn" class="sc-go sc-half" onclick="hvAct('now')">⚡ Deploy now</button><button id="hvSchedBtn" class="sc-go sc-half sc-go2" onclick="hvAct('sched')">🗓 Schedule</button></div>
            <div id="hvActW" class="hidden"><div class="sc-row sc-rep"><label class="sc-chk"><input type="checkbox" id="hvRep" checked onchange="repUi('hv')"> 🔁 Repeat on</label>
                <span id="hvRepW" class="sc-inline sc-dim">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d, i) => `<label class="sc-chk"><input type="checkbox" class="hvDay" value="${i}" checked> ${d}</label>`).join('')}
                <label>at times</label><input id="hvTimes" type="text" value="09:15:30, 10:15, 14:15" placeholder="09:15:30, 11:00, 13:30" style="width:230px">
                <label>expiry</label><select id="hvExpRule"><option value="nearx">Nearest weekly — next weekly on expiry day</option><option value="near">Nearest weekly</option><option value="next">Next weekly</option><option value="month">Monthly</option><option value="date">The date picked above</option></select>
                <span class="text-xs text-gray-500">each time is its own entry · the expiry rule is kept every day until you Edit it</span></span></div>
            <div class="sc-row">${seg('hvMode', [['paper', '📝 Paper'], ['live', '⚡ Live']], 'live')}
                <span id="hvMsg" class="text-xs"></span>
                <button id="hvGo" class="sc-go">🪽 Schedule harvest</button></div></div>
        </div>
        <div class="sc-card sc-mt" id="hvBtBox"><div class="sc-title">Backtest</div>
            <div class="sc-row"><span class="sc-sec0 m-0">📦 Backtest expiry</span>
                <select id="hvBtExp"><option value="pick">the expiry picked above</option><option value="nearx" selected>nearest weekly — next weekly on expiry day</option><option value="near">nearest weekly each day</option><option value="next">next weekly each day</option></select>
                <span id="hvArchTxt" class="text-xs text-gray-400"></span>
                <button class="sc-sim" type="button" style="margin-left:auto" onclick="hvNotifyTest(this)">🔔 Test Telegram alert</button></div>
            <div class="sc-row hv-btrow"><span class="sc-sec0 m-0">One day</span>
                <input id="hvBtDay" type="date" max="${new Date().toISOString().slice(0, 10)}" value="${new Date(Date.now() - 864e5).toISOString().slice(0, 10)}">
                <label>deploy at</label><span class="hv-tw"><input id="hvBtAt" type="text" inputmode="numeric" maxlength="8" min="09:15" max="15:29" value="09:16" onkeydown="hvTKey(event)" onblur="hvTFix(this)"><span class="hv-tsp"><button type="button" tabindex="-1" onclick="hvT(\'hvBtAt\',15)">▴</button><button type="button" tabindex="-1" onclick="hvT(\'hvBtAt\',-15)">▾</button></span></span><label>exit at</label><span class="hv-tw"><input id="hvBtEx" readonly title="deploy + Exit after (from the card)" type="text" inputmode="numeric" maxlength="8" min="09:16" max="15:29" value="15:15" onkeydown="hvTKey(event)" onblur="hvTFix(this)"><span class="hv-tsp"><button type="button" tabindex="-1" onclick="hvT(\'hvBtEx\',15)">▴</button><button type="button" tabindex="-1" onclick="hvT(\'hvBtEx\',-15)">▾</button></span></span>
                <button id="hvBtGo" class="sc-sim" type="button">Run backtest</button><span id="hvBtMsg" class="text-xs text-gray-400">past day only — uses the strategy, expiry, lots and every rule above, minute by minute; nothing is placed</span></div>
            <div class="sc-row"><span class="sc-sec0 m-0">📅 Range</span>
                <label>from</label><input id="hvBrFrom" type="date" value="${new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)}">
                <label>to</label><input id="hvBrTo" type="date" value="${new Date().toISOString().slice(0, 10)}">
                <label>at times</label><input id="hvBrTimes" type="text" value="09:16, 10:15, 11:15, 12:15, 13:15, 14:15" style="width:280px">
                <button id="hvBrGo" class="sc-sim" type="button">Run backtest range</button><span id="hvBrMsg" class="text-xs text-gray-400">weekdays up to the expiry · each run exits after the card's Exit after</span></div>
            <div id="hvBtOut"></div>
        </div>
        <div class="sc-card sc-mt scStratBox" style="display:none">
            <div class="sc-row"><button id="scStrat" class="sc-pick" type="button"></button>
                ${seg('scIdx', [['NIFTY', 'NIFTY'], ['BANKNIFTY', 'BANKNIFTY'], ['SENSEX', 'SENSEX']], 'NIFTY')}
                <label>Expiry</label><select id="scExp"></select>
                <label>Lots</label><input id="scLots" type="number" min="1" value="1" style="width:64px">
                <label>Product</label><select id="scProd"><option>NRML</option><option>MIS</option></select>
                <span id="scParams" class="sc-inline"></span></div>
            <div id="scDesc" class="sc-desc"></div>
            <div id="scPreview" class="sc-pv">…</div>
        </div>
        <div class="scStratBox" style="display:none">
          <div class="sc-card sc-mt">
            <div class="sc-sec0">Entry</div>
            <div class="sc-row">${seg('scTrig', [['time', 'At a time'], ['price', 'At index price']], 'time')}</div>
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
            <div class="sc-sec0">Exit <span class="text-gray-500 font-normal text-xs">optional — whichever comes first</span></div>
            ${ExitRules.html('sc', { und: 'NIFTY' })}
            <div id="scBeNow" class="text-xs text-gray-400"></div>
          </div>
        </div>
        <div class="sc-card sc-mt scStratBox" style="display:none">
            <div class="sc-row">${seg('scPaper', [['paper', '📝 Paper'], ['live', '⚡ Live']], 'paper')}</div>
            <div class="sc-row sc-actbtns"><button id="scNow" class="sc-go sc-half" title="enter right now (market hours) with the same strategy, lots, Paper/Live and exit rules">⚡ Deploy now</button><button id="scGo" class="sc-go sc-half sc-go2">🗓 Schedule</button></div>
            <div id="scMsg" class="text-xs"></div>
        </div>
        <div class="sc-card sc-mt scStratBox" style="display:none">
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
        <div class="sc-card sc-mt"><details id="prBox" ontoggle="if(this.open)prLoad()"><summary class="sc-title" style="cursor:pointer">📊 Results</summary>
            <div class="sc-row" id="prTabs"></div>
            <div class="sc-row"><input id="prFrom" type="hidden" value="${new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 8)}01"><input id="prTo" type="hidden" value="${new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10)}">
                ${seg('prIdx', [['', 'All'], ['NIFTY', 'NIFTY'], ['BANKNIFTY', 'BANKNIFTY'], ['SENSEX', 'SENSEX']], '')}
                <span class="rp-wrap"><button type="button" id="prRange" class="rp-btn" onclick="rpOpen()">📅 <span id="prRangeTxt">Trading month</span> ▾</button><div id="rpPop" class="rp-pop hidden"></div></span>
                <span style="flex:1"></span>
                <button type="button" class="sc-sim" onclick="prLoad()">↻ Refresh</button></div>
            <div class="text-xs text-gray-400" id="prSum"></div>
            <div id="prOut" class="text-sm text-gray-400">Loading…</div></details></div>`;

        const segClick = (id, fn) => { $(id)._fn = fn; $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return;
            [...$(id).children].forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset.v); }; };
        $('scStrat').onclick = picker;
        segClick('scIdx', v => { S.index = v; expRuleUi(v, ['scExpRule', 'sbExpRule']); document.querySelectorAll('.scIdxName').forEach(e => e.textContent = v); paramsUi(); loadExpiries(); });
        segClick('scTrig', v => { $('scTimeRow').classList.toggle('hidden', v !== 'time'); $('scPriceRow').classList.toggle('hidden', v !== 'price'); });
        $('scOp').onchange = () => $('scHighWrap').classList.toggle('hidden', $('scOp').value !== 'between');
        ExitRules.wire('sc');
        $('prIdx').onclick = e => { const b = e.target.closest('button'); if (!b) return; [...$('prIdx').children].forEach(x => x.classList.toggle('on', x === b)); PR_UND = b.dataset.v; prDraw(); };
        window.bvrStockSel && window.bvrStockSel('prIdx', v => { PR_UND = v; prDraw(); });
        $('scExpRule').addEventListener('change', () => $('scExpRuleWarn').classList.toggle('hidden', $('scExpRule').value !== 'mix'));
        $('scExRng').addEventListener('change', () => { if ($('scExRng').value === 'custom' && S.spot && !$('scExLo').value && !$('scExHi').value) { const r = Math.round(S.spot / 5) * 5; $('scExLo').value = r - 100; $('scExHi').value = r + 100; } });
        ['scExp', 'scLots', 'scProd'].forEach(id => $(id).addEventListener('change', preview));
        $('scGo').onclick = () => submit(false);
        $('scNow').onclick = () => submit(true);
        segClick('hvStrat', v => { $('hvWidthW').classList.toggle('hidden', !/strangle/.test(v)); H.adj = { CE: 0, PE: 0 }; hvSUi(); hvPreview(); });
        segClick('hvIdx', v => { H.index = v; expRuleUi(v, ['hvExpRule', 'hvBtExp']); H.adj = { CE: 0, PE: 0 }; $('hvWidth').step = STEP[v]; $('hvWidth').value = H.kind === 'short' ? DEFP[v].wing : v === 'BANKNIFTY' ? 200 : v === 'SENSEX' ? 300 : 100;
            if (H.kind === 'short') $('hvSHedge').value = v === 'NIFTY' ? 700 : DEFP[v].hedge; hvExpiries(); });
        $('hvWidth').addEventListener('change', () => { H.adj = { CE: 0, PE: 0 }; });
        hvEntryMin();
        segClick('hvMode', () => {});
        ['hvExp', 'hvLots', 'hvProd', 'hvWidth'].forEach(id => $(id).addEventListener('change', hvPreview));
        $('hvLots').addEventListener('input', () => hvCapUi(false, true));
        $('hvDist').onchange = () => { const v = Math.round(+$('hvDist').value / 50) * 50; $('hvDist').value = Math.max(50, Math.min(500, v || 100)); };
        $('hvBtGo').onclick = hvBacktest; $('hvBrGo').onclick = hvBtRange; hvOpt();
        $('hvGo').onclick = () => segVal('hvSrc') === 'pos' ? hvPosSubmit() : hvSubmit();
        hvCapLoad(); repUi('hv');
        fetch(`${API}/api/schedules/archive`).then(r => r.json()).then(d => { const ds = (d.days || []).map(x => x.day);
            $('hvArchTxt').textContent = ds.length ? `📦 archived: ${ds.length} day(s), ${dayTxt(ds[0])} → ${dayTxt(ds[ds.length - 1])} · archived days replay from the saved candles (expired contracts too); other days from Kite (live contracts only)`
                : 'no days archived yet — saved every weekday after 15:40';
            const sv = Object.entries(d.saved || {});
            if (sv.length) $('hvArchTxt').textContent += ` · 📦 downloaded: ${sv.map(([k, v]) => `${k} ${v.length}d`).join(', ')}`;
            $('hvArchTxt').textContent += ' · the daily 15:40 download is off — a range backtest offers to download what it needs'; }).catch(() => {});
        H.defMsg = { hvBtMsg: $('hvBtMsg').innerHTML, hvBrMsg: $('hvBrMsg').innerHTML };
        segClick('hvKind', v => hvKind(v)); clickSeg('hvKind', 'candle');
        segClick('scMode', v => scMode(v)); scMode('strategy');
        // NIFTY 50 stock F&O: Stocks ▾ after the index buttons (strike gap from the server; distances in strikes)
        const stk = (v, g) => { STEP[v] = g; DEFP[v] = { in: g, out: 2 * g, wing: 4 * g, hedge: 8 * g, rbuy: 0, rsell: 4 * g }; };
        window.bvrStockSel && window.bvrStockSel('scIdx', (v, g) => { stk(v, g); $('scIdx')._fn(v); });
        window.bvrStockSel && window.bvrStockSel('hvIdx', (v, g) => { stk(v, g); $('hvIdx')._fn(v); });
        segClick('scPaper', () => {});
        $('sbGo').onclick = () => sbRun(false); $('sbRGo').onclick = () => sbRun(true);
        { const d = new Date(Date.now() - 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
          $('sbDate').value = d; $('sbTo').value = d; $('sbFrom').value = new Date(Date.now() - 7 * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10); }
        ['hvAt', 'hvTimes', 'hvBtAt', 'hvBrTimes'].forEach(id => $(id).addEventListener('blur', () => { if (isCandle()) cFix(id); }));
        segClick('hvSrc', v => { const pos = v === 'pos';
            ['hvNewRow', 'hvPv'].forEach(id => $(id).classList.toggle('hidden', pos));
            $('hvEntryW').style.display = pos ? 'none' : ''; $('hvExChkW').style.display = pos ? '' : 'none';
            $('hvPosBox').classList.toggle('hidden', !pos); if (pos) hvPositions();
            // my positions start now: no Deploy now / Schedule choice, no repeat — one Start button
            $('hvActBtns').style.display = pos ? 'none' : '';
            if (pos) { $('hvActW').classList.remove('hidden'); $('hvActW').querySelector('.sc-rep').style.display = 'none'; $('hvGo').textContent = '🌾 Start on my positions'; hvPosCap(); }
            else if (H.act) hvAct(H.act); else $('hvActW').classList.add('hidden'); });
        // capital follows the ticked positions: lots × ₹50,000 (lots from their quantity)
        window.hvPosCap = () => { const LOT = { NIFTY: 65, BANKNIFTY: 30 };
            const pick = [...$('hvPosBox').querySelectorAll('input[type=checkbox]:checked')].map(c => (H.pos || [])[+c.dataset.i]).filter(Boolean);
            if (!pick.length) return;
            $('hvLots').value = Math.max(...pick.map(p => Math.max(1, Math.round(Math.abs(p.quantity) / (LOT[(p.tradingsymbol.match(/^[A-Z]+/) || [''])[0]] || 1)))));
            hvCapUi(false, true); };
        $('hvPosBox').addEventListener('change', () => hvPosCap());
        hvExpiries();
        S.key = S.key || (pool().short_straddle ? 'short_straddle' : Object.keys(pool())[0]);
        paramsUi();
        loadExpiries();
    }

    // ── Wing harvest card ──
    const H = { index: 'NIFTY', adj: { CE: 0, PE: 0 }, kind: 'wing', keep: {}, act: null };
    // ⚡ Deploy now / 🗓 Schedule: the Repeat and Paper/Live options show only after you pick one
    window.hvAct = a => { H.act = a; $('hvActW').classList.remove('hidden');
        $('hvActW').querySelector('.sc-rep').style.display = a === 'now' ? 'none' : '';
        if (a === 'now') { $('hvEntryW').style.display = 'none'; } else repUi('hv');
        $('hvNowBtn').classList.toggle('on', a === 'now'); $('hvSchedBtn').classList.toggle('on', a === 'sched');
        if (!H.editId) $('hvGo').textContent = a === 'now' ? '⚡ Deploy now' : ({ hybrid: '🪽 Schedule wing harvest', short: '🔻 Schedule option selling' }[H.kind] || '🕯️ Schedule candle harvest');
        $('hvGo').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
    // Candle harvest: entries only at a candle close (15 min: 09:30 … 15:15 · 1 hour: 10:15 … 15:15)
    const cFrame = () => +($('hvCFrame') ? $('hvCFrame').value : 15) || 15;
    const cWins = () => { const f = cFrame(), a = []; for (let m = 9 * 60 + 15 + f; m <= 15 * 60 + 15; m += f) a.push(`${String(m / 60 | 0).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); return a; };
    window.hvCFrameUi = () => { const f = cFrame(); $('hvCWin').value = { 15: 5, 30: 10, 60: 10 }[f]; $('hvExAfter').value = f - 2;   // out 2 min before the next candle closes
        ['hvAt', 'hvTimes', 'hvBtAt', 'hvBrTimes'].forEach(cFix); };
    const S_DEF = { hvProd: 'MIS', hvLots: 4, hvAt: '10:15', hvExAfter: 58, hvTimes: '10:15, 11:15, 12:15, 13:15, 14:15', hvBtAt: '10:15', hvBrTimes: '10:15, 11:15, 12:15, 13:15, 14:15' };   // option selling: hourly   // option selling: one entry a day
    const isShort = () => H.kind === 'short';   // option selling: hourly entries, all held to the Exit at time (15:15)
    const exAt = (at, after) => isShort() ? $('hvSExAt').value : tfmt(Math.min(tsec('15:29'), tsec(at) + 60 * after));
    const C_DEF = { hvProd: 'NRML', hvAt: '12:15', hvExAfter: 58, hvTimes: '12:15, 13:15, 14:15', hvBtAt: '12:15', hvBrTimes: '12:15, 13:15, 14:15' };
    const isCandle = () => H.kind === 'candle';
    // a typed time (10:45, 9:30, 14:15 …) snaps to the nearest window (10:44:30 …)
    const cSnap = t => { let x = tsec(t); if (x >= 3600 && x < 4 * 3600) x += 12 * 3600; x = Math.max(tsec('09:15'), Math.min(tsec('15:29'), x)); return tfmt(x); };
    function cFix(id) { const el = $(id); if (!el || !el.value.trim()) return [];
        const v = [...new Set(el.value.split(/[,\s]+/).filter(Boolean).map(cSnap))].sort(); el.value = v.join(', '); return v; }
    function cBad() { return ''; }   // any entry time is allowed
    // 🧩 Strategy tab: the strategy-pool schedule (entry at a time / index price; exit at a time, at the breakevens
    // or outside your own index range, trailing — every exit rule optional). Harvest tabs drive the hidden hvKind seg.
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
            exit: x.at || '15:29', exp_rule: $('sbExpRule').value === 'pick' ? null : $('sbExpRule').value, harvest: { mode: 'rules', rules: x } });
        if (!d.success) throw new Error(d.error);
        const e = [...d.events].reverse().find(v => /🏁/.test(v.msg));
        return { date, at, d, why: e ? e.msg.replace(/^🏁\s*/, '').replace(/ · P&L.*$/, '') : (x.at ? `time ${x.at}` : 'day end (15:29)') };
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
        if (!range) runs = [[$('sbDate').value, $('sbAt').value]];
        else {
            const times = [...new Set($('sbTimes').value.split(/[\s,]+/).filter(t => /^\d{1,2}:\d{2}(:\d{2})?$/.test(t)).map(t => t.padStart(t.length > 5 ? 8 : 5, '0')))].sort();
            let a = $('sbFrom').value, z = $('sbTo').value; if (a > z) [a, z] = [z, a];
            for (let d = new Date(a + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= z; d = new Date(+d + 86400000)) {
                const ds = d.toISOString().slice(0, 10);
                if (d.getUTCDay() % 6 === 0 || ds > today || (rule === 'pick' && ds > f.expiry)) continue;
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
        const ok = rows.filter(r => r.d), ds = ok.map(r => r.d), sum = ds.reduce((a, d) => a + d.final, 0);
        const W2 = [['result', d => d.final], ['best', d => d.max]];
        const wr = (v, fn) => v.length ? Math.round(v.filter(d => fn(d) > 0).length / v.length * 100) : 0;
        const byTime = {}; ok.forEach(r => { (byTime[r.at] = byTime[r.at] || []).push(r.d); });
        $('sbOut').innerHTML = `<div class="sc-res sc-mt">${esc(f.name)} · ${f.index} · ${f.lots} lot</div>
            <div class="lb-cards sc-mt">
                <div class="sc-card"><div class="lb-k">Total · ${ok.length} run(s)</div><div class="lb-v">${rs(sum)}</div><div class="lb-s">avg ${rs(ok.length ? sum / ok.length : 0)} per run${rows.length < total ? ` · ${total - rows.length} to go` : ''}</div></div>
                ${W2.map(([l, fn]) => { const up = ds.filter(d => fn(d) > 0).length; return `<div class="sc-card"><div class="lb-k">Win rate · ${l}</div><div class="lb-v">${wr(ds, fn)}%</div><div class="lb-s">${up} up · ${ds.length - up} down</div></div>`; }).join('')}
                <div class="sc-card"><div class="lb-k">Best run</div><div class="lb-v">${rs(ds.length ? Math.max(...ds.map(d => d.final)) : null)}</div></div>
                <div class="sc-card"><div class="lb-k">Worst run</div><div class="lb-v">${rs(ds.length ? Math.min(...ds.map(d => d.final)) : null)}</div></div>
            </div>
            ${Object.keys(byTime).length > 1 ? `<div class="sc-card sc-mt bt-mtable"><div class="sc-title">By time of day</div><table><tr><th>Time</th><th>Runs</th><th>Total</th><th>Avg</th>${W2.map(([l]) => `<th>Win · ${l}</th>`).join('')}</tr>
                ${Object.keys(byTime).sort().map(t => { const v = byTime[t], s2 = v.reduce((a, d) => a + d.final, 0);
                    return `<tr><td>${t}</td><td>${v.length}</td><td>${rs(s2)}</td><td>${rs(s2 / v.length)}</td>${W2.map(([, fn]) => `<td>${wr(v, fn)}%</td>`).join('')}</tr>`; }).join('')}</table></div>` : ''}
            <div class="sc-card sc-mt bt-mtable"><table>
                <tr><th>Day</th><th>Time</th><th>${f.index} at entry</th><th>ATM</th><th>Result</th><th>Best</th><th>Worst</th><th>Legs</th><th>Ended by</th></tr>
                ${rows.map(r => r.err ? `<tr><td>${dayTxt(r.date)}</td><td>${r.at}</td><td colspan="7" class="text-gray-500">${esc(r.err)}</td></tr>`
                    : `<tr class="hv-brrow" style="cursor:pointer" onclick="sbOpen(${rows.indexOf(r)})"><td>${dayTxt(r.date)}</td><td>${r.d.at.slice(11, 16)}</td><td>${(+r.d.spot).toFixed(1)}</td><td>${r.d.atm} <span class="text-xs text-gray-500">${(r.d.expiry || '').slice(5)}${r.d.source === 'archive' ? ' 📦' : ''}</span></td>
                        <td><b>${rs(r.d.final)}</b></td><td>${rs(r.d.max)}</td><td>${rs(r.d.min)}</td><td>${r.d.legs.length}</td><td class="text-gray-400">${esc(r.why)}</td></tr>`).join('')}
            </table></div>
            <div class="text-xs text-gray-500" style="margin-top:4px">📦 = replayed from the saved archive (expired contracts too); otherwise Kite minute data (live contracts only). Fills at the minute close, no slippage or charges. Click a row for its minute chart.</div>`;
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
            chart = `<div class="lb-legend"><span><i style="background:#14b8a6"></i>Net P&amp;L (left)</span><span><i style="background:#22d3ee"></i>CE P&amp;L</span><span><i style="background:#f472b6"></i>PE P&amp;L</span><span><i style="background:#f59e0b"></i>${f.index} (right)</span><span><i style="background:#ef4444"></i>exit</span></div>
                <div class="lb-wrap" id="sbC" style="position:relative" onmousemove="sbHover(event)" onmouseleave="sbHover(null)" ontouchmove="sbHover(event)">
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
            <div class="sc-card sc-mt">${chart}</div>
            <div class="sc-card sc-mt bt-mtable"><table><tr><th>Leg</th><th>Qty</th><th>Entry</th><th>Exit</th><th>P&amp;L</th></tr>
                ${d.legs.map(l => { const sg = l.side === 'SELL' ? -1 : 1, ex = l.exit ?? null;
                    return `<tr><td>${l.side === 'SELL' ? 'S' : 'B'} ${esc(l.symbol)}</td><td>${l.qty}</td><td>${(+l.entry).toFixed(2)}</td><td>${ex != null ? (+ex).toFixed(2) : '—'}</td><td>${ex != null ? rs(sg * (ex - l.entry) * l.qty) : '—'}</td></tr>`; }).join('')}</table></div>
            <div class="sc-card sc-mt"><div class="sc-title">What happened</div>${(d.events || []).map(e => `<div class="text-xs"><span class="text-gray-500">${e.t.slice(0, 5)}</span> ${esc(e.msg)}</div>`).join('')}</div>`;
        if (!single) $('sbOut').scrollIntoView({ behavior: 'smooth', block: 'start' });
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
    window.scMode = v => {
        const st = v === 'strategy';
        document.querySelectorAll('#scMode button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
        $('hvCardBox').style.display = $('hvBtBox').style.display = st ? 'none' : '';
        document.querySelectorAll('.scStratBox').forEach(e => { e.style.display = st ? '' : 'none'; });
        if (!st) clickSeg('hvKind', v);
    };
    window.hvKind = v => {
        if (v === H.kind) return;
        H.keep[H.kind] = Object.fromEntries(Object.keys(C_DEF).map(k => [k, $(k).value]));
        const R0 = RES[H.kind]; R0.m = Object.assign(R0.m || {}, { hvBtMsg: $('hvBtMsg').innerHTML, hvBrMsg: $('hvBrMsg').innerHTML });
        H.kind = v; const c = v === 'candle', hy = v === 'hybrid', tr = v === 'trend', qk = v === 'quick', wg = v === 'wing', sh = v === 'short';
        const Q_DEF = Object.assign({}, H.keep.wing || {}, { hvExAfter: 10 });
        Object.entries(H.keep[v] || (c ? C_DEF : sh ? S_DEF : qk ? Q_DEF : (hy || tr) ? (H.keep.wing || {}) : {})).forEach(([k, x]) => { $(k).value = x; });
        $('hvTitle').textContent = { candle: '🕯️ Candle harvest', hybrid: '🪽 Wing harvest', trend: '🚀 Trend harvest', quick: '⚡ Quick straddles', short: '🔻 Option selling' }[v] || '🪽 Wing harvest';
        $('hvVerTxt').textContent = sh ? 'hedged short straddle / strangle (strikes like the strategy pool) · straddle: stop each sold leg at +30/40% then trail the net, or exit at the breakevens · strangle: roll the winner in, exit a straddle at 2× · kill switch on the net'
            : tr ? 'buy the straddle; when one leg is up by the pick-a-side %, cut the other and ride the winner with a stepped stop — optional add-ons as it runs'
            : qk ? 'a long straddle / strangle held for a few minutes (Exit after, e.g. 5 or 10) · exit at net +1%, at −1%, or at the time · optional stepped trail and give-back'
            : c ? 'long straddle / strangle at any time · every N minutes after the entry the leg furthest up is booked · net stop-loss, then stepped base and give-back'
            : hy ? "Wing's leg ladder until the first leg is booked (arm, step, book one step below its best; stop-loss on the net) — then Candle's net rules: base, stop base − SL, target base + %, give back % of the best"
            : "each leg's own P&L as % of your Kite funds: arm, step the trigger up, book the leg one step below its best; the other leg then trails — plus a stop-loss, and optional profit lock and replacement";
        const show = (id, on) => { if ($(id)) $(id).style.display = on ? '' : 'none'; };
        show('hvWingW', wg || hy); show('hvCandleW', c); show('hvTrendW', tr); show('hvQuickW', qk); show('hvShortW', sh); show('hvExAW', !sh); show('hvExAtW', sh); hvCapUi(false, true);
        $('hvTick').value = sh ? '1' : '30'; $('hvBalOn').checked = !sh;
        show('hvWLossW', wg); show('hvHybW', hy); show('hvLRRow', wg); show('hvSrcRow', wg || hy || c);
        if (!(wg || hy || c) && segVal('hvSrc') === 'pos') clickSeg('hvSrc', 'new');
        const longOnly = c || tr || qk;
        [...$('hvStrat').children].forEach(b => { const ss = /^ss/.test(b.dataset.v); b.style.display = (ss && longOnly) || (!ss && sh) ? 'none' : ''; });
        if (longOnly && /^ss/.test(segVal('hvStrat'))) clickSeg('hvStrat', segVal('hvStrat') === 'sstrangle' ? 'strangle' : 'straddle');
        if (sh && !/^ss/.test(segVal('hvStrat'))) clickSeg('hvStrat', segVal('hvStrat') === 'strangle' ? 'sstrangle' : 'sstraddle');
        if (sh) { $('hvSHedge').value = H.index === 'NIFTY' ? 700 : DEFP[H.index].hedge; hvSUi(); }
        if (!H.editId && H.act !== 'now') $('hvGo').textContent = { candle: '🕯️ Schedule candle harvest', hybrid: '🪽 Schedule wing harvest', short: '🔻 Schedule option selling', trend: '🚀 Schedule trend harvest', quick: '⚡ Schedule quick straddle' }[v] || '🪽 Schedule harvest';
        const R = RES[v]; $('hvBtOut').innerHTML = ''; if (R.view) R.view();
        ['hvBtMsg', 'hvBrMsg'].forEach(id => { $(id).innerHTML = (R.m && R.m[id]) || H.defMsg[id]; });
        $('hvBrGo').textContent = !B_RUN.on ? 'Run backtest range' : B_RUN.kind === v ? '■ Stop' : `⏳ ${B_RUN.kind} range running — tap to stop`;
    };
    // results kept per mode for this session (switching modes doesn't lose or mix them)
    const RES = { wing: {}, candle: {}, hybrid: {}, trend: {}, quick: {}, short: {} };
    window.hvSUi = () => { if (H.kind !== 'short') return; const g = segVal('hvStrat') === 'sstrangle', on = $('hvSSlOn').checked;
        $('hvSStrdW').style.display = g ? 'none' : ''; $('hvSStrgW').style.display = g ? '' : 'none';
        $('hvSBeTxt').style.display = on || g ? 'none' : '';
        $('hvSTrTxt').textContent = !g && on ? '(Kite SL 5% wider as backup) after a leg stop: base = net then ·' : 'from the entry (+1% → stop 0%, +2% → +1% …) ·';
        if (g && !H.sWide) { $('hvWidth').value = DEFP[H.index].wing; H.sWide = true; } };
    const setMsg = (kind, id, html) => { const R = RES[kind]; R.m = R.m || {}; R.m[id] = html; if (kind === H.kind) $(id).innerHTML = html; };
    // strikes are offsets from the ATM at fire time; ◂ ▸ move a leg one strike
    function hvOff() {
        const strangle = /strangle/.test(segVal('hvStrat')), w = strangle ? (+$('hvWidth').value || 100) : 0;
        return { CE: w + H.adj.CE, PE: -w + H.adj.PE };
    }
    function hvBody() {
        const o = hvOff(), sg = v => (v > 0 ? '+' : '') + v;
        const v = segVal('hvStrat'), side = v.startsWith('ss') ? 'SELL' : 'BUY';
        const name = { straddle: 'Long Straddle', strangle: 'Long Strangle', sstraddle: 'Short Straddle', sstrangle: 'Short Strangle' }[v];
        return { index: H.index, expiry: $('hvExp').value, lots: +$('hvLots').value || 1, product: $('hvProd').value,
                 name: H.kind === 'short' ? `🔻 ${name} · hedged ±${+$('hvSHedge').value || DEFP[H.index].hedge}${o.CE || o.PE ? ` (CE ATM${o.CE ? sg(o.CE) : ''}, PE ATM${o.PE ? sg(o.PE) : ''})` : ''}` : H.kind === 'quick' ? `Quick ${name.replace('Long ', '').toLowerCase()}` : `${{ candle: 'Candle', hybrid: 'Wing', trend: 'Trend' }[H.kind] || 'Wing'} harvest · ${name}${o.CE || o.PE ? ` (CE ATM${o.CE ? sg(o.CE) : ''}, PE ATM${o.PE ? sg(o.PE) : ''})` : ''}`,
                 legs: H.kind === 'short' ? (hg => [['BUY', 'CE', o.CE + hg, 1, ''], ['BUY', 'PE', o.PE - hg, 1, ''], ['SELL', 'CE', o.CE, 1, ''], ['SELL', 'PE', o.PE, 1, '']])(+$('hvSHedge').value || DEFP[H.index].hedge)
                     : [[side, 'CE', o.CE, 1, ''], [side, 'PE', o.PE, 1, '']], params: {} };
    }
    window.hvOpt = () => { ['Lock', 'Repl'].forEach(k => { const on = $(`hv${k}On`).checked;
        $(`hv${k}W`).classList.toggle('sc-dim', !on); $(`hv${k}W`).querySelectorAll('input').forEach(i => { i.disabled = !on; }); }); };
    // ₹1,38,506 → "₹1.39 L" · ₹50,000 → "₹50 k" · ₹1,20,00,000 → "₹1.2 Cr" — so an extra zero stands out
    const inLk = v => !v ? '' : v >= 1e7 ? `₹${+(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${+(v / 1e5).toFixed(2)} L` : `₹${+(v / 1e3).toFixed(1)} k`;
    window.hvNotifyTest = async btn => { btn.disabled = true;
        try { const d = await call('schedules/notify-test', 'POST', {}); btn.textContent = d.success ? '✓ sent — check Telegram' : '⚠️ ' + d.error; }
        catch (e) { btn.textContent = '⚠️ ' + e.message; }
        setTimeout(() => { btn.disabled = false; btn.textContent = '🔔 Test Telegram alert'; }, 6000); };
    window.hvCapUi = (save, fromLots) => { const on = $('hvCapOn').checked;
        // lots × ₹50,000 (option selling × ₹1.2 L) when the lots or the tab change — then type your own figure if you like
        if (on && fromLots) $('hvCap').value = (+$('hvLots').value || 1) * (H.kind === 'short' ? 120000 : 50000);
        const v = +$('hvCap').value || 0;
        $('hvCap').disabled = !on; $('hvCapW').classList.toggle('sc-dim', !on);
        $('hvCapTxt').textContent = on ? (v >= 1000 ? `= ${inLk(v)}` : 'enter at least ₹1,000') : '';
        if (save && !H.editId) { const val = { on, v };     // kept until you change it — on this device and across sign-ins
            try { localStorage.setItem('bvr_hv_cap', JSON.stringify(val)); } catch (e) { /* */ }
            if (uid()) fetch(`${API}/api/prefs`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() }, body: JSON.stringify({ key: 'hv_cap', value: val }) }).catch(() => {}); } };
    function hvCapLoad() {
        const put = c => { if (!c || typeof c.v !== 'number') return; $('hvCapOn').checked = !!c.on; $('hvCap').value = c.v; hvCapUi(); };
        try { put(JSON.parse(localStorage.getItem('bvr_hv_cap') || 'null')); } catch (e) { /* */ }
        hvCapUi();
        if (uid()) fetch(`${API}/api/prefs`, { headers: { 'X-User-ID': uid() } }).then(r => r.json()).then(d => put((d.prefs || {}).hv_cap)).catch(() => {});
    }
    const hvCap = () => $('hvCapOn').checked && +$('hvCap').value >= 1000 ? +$('hvCap').value : 0;
    function hvRules() { return Object.assign(hvRules0(), { cap: hvCap(), tick: +$('hvTick').value || 30,
        bal_on: $('hvBalOn').checked, bal_pts: +$('hvBalPts').value || 10, bal_wait: +$('hvBalWait').value || 2 }); }
    const netOf = X => ({ wsl: +$(`hv${X}SL`).value, cstp_on: $(`hv${X}StpOn`).checked, cstp: +$(`hv${X}Stp`).value,
        cgive_on: $(`hv${X}GiveOn`).checked, ctgt: +$(`hv${X}Tgt`).value, cgive: +$(`hv${X}Give`).value });
    function hvRules0() {
        if (H.kind === 'short') return Object.assign({ mode: 'short', kind: segVal('hvStrat') === 'sstrangle' ? 'strangle' : 'straddle', sl_on: $('hvSSlOn').checked, sl: +$('hvSSl').value,
            kill: +$('hvSKill').value, rtrig: +$('hvSRTrig').value, rto: +$('hvSRTo').value, rmax: +$('hvSRMax').value, ratio: +$('hvSRatio').value }, netOf('S'));
        if (H.kind === 'trend') return Object.assign({ mode: 'trend', tpick: +$('hvTPick').value, tsl: +$('hvTTsl').value,
            padd_on: $('hvTAddOn').checked, padd: +$('hvTAdd').value, pmax: +$('hvTAddMax').value }, netOf('T'));
        if (H.kind === 'quick') return Object.assign({ mode: 'quick', qtgt_on: $('hvQTgtOn').checked, qtgt: +$('hvQTgt').value }, netOf('O'));
        if (H.kind === 'hybrid') return { mode: 'hybrid', warm: +$('hvWArm').value, wstep: +$('hvWStep').value, wsl: +$('hvWSL').value, ctgt: +$('hvHTgt').value, cgive: +$('hvHGive').value, cgive_on: $('hvHGiveOn').checked, cstp_on: $('hvHStpOn').checked, cstp: +$('hvHStp').value };
        if (isCandle()) return { mode: 'candle', cframe: cFrame(), cwin: +$('hvCWin').value || 5, cmin: +$('hvCMin').value, ctrail: +$('hvCTrail').value, cstep: +$('hvCStep').value, wsl: +$('hvCSL').value, ctgt: +$('hvCTgt').value, cgive: +$('hvCGive').value, cgive_on: $('hvCGiveOn').checked, cstp_on: $('hvCStpOn').checked, cstp: +$('hvCStp').value };
        const base = { dist: +$('hvDist').value, maxr: +$('hvMax').value };
        return Object.assign(base, { mode: 'wing', warm: +$('hvWArm').value, wstep: +$('hvWStep').value, wait: +$('hvWWait').value,
            wloss: +$('hvWLoss').value, wsl: +$('hvWSL').value, tparm: +$('hvWTArm').value, tpstep: +$('hvWTStep').value,
            lock_on: $('hvLockOn').checked, repl_on: $('hvReplOn').checked });
    }
    function hvRuleTxt(h) {
        const capTxt = `Capital = ${h.cap ? `₹${(+h.cap).toLocaleString('en-IN')} (your figure)` : "today's Kite funds"}. `;
        const netTxt = (T, from) => `stop ${from} − ${T}%` + ((h.cstp_on ?? true) ? `, raised by ${h.cstp}% every ${h.cstp}% the best net gains` : '') +
            ((h.cgive_on ?? false) ? `; once net ≥ +${h.ctgt}%, it can also be ${h.cgive}% below the best` : '') + '. Exit time closes whatever is left.';
        if (h.mode === 'short') return capTxt + `Hedges are bought first, then the sold legs. Net ≤ −${h.kill}% of capital → close everything (sold legs first), whatever else is going on. ` +
            (h.kind === 'strangle' ? `Strangle: when the winning sold leg is ≤ ${h.rtrig}% of the losing one, it is bought back and the same type is sold closer, at a strike priced ~${h.rto}% of the loser (never past it; at most ${h.rmax} rolls, one a minute). Once both sit on one strike, one leg ≥ ${h.ratio}× the other → close everything.`
            : h.sl_on ? `Straddle: each sold leg is stopped at +${h.sl}% of its fill (a Kite SL order sits ${h.slpad ?? 5}% wider as a backup). After that: base = the net then; ` + netTxt(h.wsl, 'base')
            : `Straddle: no leg stops — close everything when the index touches a breakeven (strike ± net credit).`) + ' Exit time closes whatever is left.';
        if (h.mode === 'trend') return capTxt + `Buy the straddle; net ≤ −${h.wsl}% before a side is picked → close everything. ` +
            `When one leg is up ${h.tpick}% of capital, the other leg is cut and the winner is ridden: base = the net then; ` + netTxt(h.tsl, 'base') +
            (h.padd_on ? ` Add-on: ${h.padd} more lot(s) of the winner at each step, at most ${h.pmax} times.` : '');
        if (h.mode === 'quick') return capTxt + `A quick long straddle / strangle, out by the exit time. ` + ((h.qtgt_on ?? true) ? `Net ≥ +${h.qtgt}% → close everything. ` : '') + netTxt(h.wsl, '0');
        if (h.mode === 'hybrid') return `Capital = ${h.cap ? `₹${(+h.cap).toLocaleString('en-IN')} (your figure)` : "today's Kite funds"}. ` +
            `Until the first booking (Wing): a leg arms when its own P&L reaches ${h.warm}% of capital, its trigger steps up every ${h.wstep}%, and it is booked ${h.wstep}% below its highest step; net ≤ −${h.wsl}% → close everything. ` +
`After the booking, every second: base = the net then; stop at base − ${h.wsl}%` +
            ((h.cstp_on ?? false) ? `; every +${h.cstp}% the best net gains over the base lifts the base (and the stop) by ${h.cstp}%` : '') +
            ((h.cgive_on ?? true) ? `; once the net reaches base + ${h.ctgt}%, the stop can also be ${h.cgive}% below the best net` : '') +
            `. The highest stop applies; net at it → close everything. Exit time closes whatever is left.`;
        if (h.mode === 'candle') return `Capital = ${h.cap ? `₹${(+h.cap).toLocaleString('en-IN')} (your figure)` : "today's Kite funds"}. Every ${h.cwin || 5} minutes counted from the entry, the leg furthest up is booked flat${+h.cmin ? ` (if it is at least +${h.cmin}%, else at the next 5-minute close)` : ''}; the other leg is left unprotected. ` +
            `Before that: net ≤ −${h.wsl}% of capital → close everything. ` + `After the booking, every second: base = the net then; stop at base − ${h.wsl}%` +
            ((h.cstp_on ?? false) ? `; every +${h.cstp}% the best net gains over the base lifts the base (and the stop) by ${h.cstp}%` : '') +
            ((h.cgive_on ?? true) ? `; once the net reaches base + ${h.ctgt}%, the stop can also be ${h.cgive}% below the best net` : '') +
            `. The highest stop applies; net at it → close everything. Exit time closes whatever is left.`;
        const r = `replace ${h.dist} pts OTM, max ${h.maxr} roll(s) per leg`;
        if (h.mode === 'wing') {
            const lock = h.lock_on ?? true, repl = h.repl_on ?? true;
            return `Capital = ${h.cap ? `₹${(+h.cap).toLocaleString('en-IN')} (your figure)` : "today's Kite funds"}. A leg arms when its own P&L reaches ${h.warm}% of capital; the trigger steps up every ${h.wstep}% and the leg is booked ${h.wstep}% below its highest step. ` +
                `Then the other leg trails: it is closed if its P&L falls ${h.wloss}% of capital below its best since the booking (a recovery raises the stop). ` +
                (repl ? `Replacement ON: after ${h.wait} min, ${r}. ` : 'Replacement OFF. ') +
                (lock ? `Protect profit ON: total lock arms at ${h.tparm}%, floor rises every ${h.tpstep}%; back at the floor → close everything. ` : 'Protect profit OFF. ') +
                `Any time: total ≤ −${h.wsl ?? 2}% of capital → close everything, stop.`;
        }
        return '';
    }
    // ── Wing harvest backtest: same rules, one past day, minute by minute ──
    async function hvBacktest() {
        const day = $('hvBtDay').value, exp = $('hvExp').value;
        if (!exp) { $('hvBtMsg').innerHTML = '<span class="text-red-400">Expiry list not loaded — refresh the page</span>'; return; }
        const xr = $('hvBtExp').value;
        if (!day || (xr === 'pick' && day > exp)) { $('hvBtMsg').innerHTML = '<span class="text-red-400">Pick a day on or before the expiry (or a per-day expiry rule)</span>'; return; }
        hvTFix($('hvBtAt')); if (isCandle()) cFix('hvBtAt');
        // exit = deploy + the card's "Exit after" minutes (capped at 15:29), exactly like the live schedule
        $('hvBtEx').value = exAt($('hvBtAt').value, +$('hvExAfter').value || 30);
        if ($('hvBtEx').value <= $('hvBtAt').value) { $('hvBtMsg').innerHTML = '<span class="text-red-400">Exit must be after deploy</span>'; return; }
        if (isCandle() && cBad([$('hvBtAt').value])) { $('hvBtMsg').innerHTML = `<span class="text-red-400">${esc(cBad([$('hvBtAt').value]))}</span>`; return; }
        const body = Object.assign(hvBody(), { day, at: $('hvBtAt').value, exit: $('hvBtEx').value, exp_rule: xr === 'pick' ? null : xr,
                                               harvest: Object.assign({ on: true }, hvRules()) });
        const kind = H.kind;
        setMsg(kind, 'hvBtMsg', 'Replaying minute candles… (a few seconds; each new strike is fetched once)');
        $('hvBtGo').disabled = true;
        try {
            const d = await call('schedules/wing-backtest', 'POST', body);
            if (!d.success) throw new Error(d.error);
            setMsg(kind, 'hvBtMsg', esc(`${dayTxt(d.day)} · entry ${d.at.slice(11, 16)} at ${H.index} ${(+d.spot).toFixed(1)} (ATM ${d.atm}, expiry ${d.expiry || ''}${d.source === 'archive' ? ', 📦 from the archive' : ''}) · capital ₹${Math.round(d.cap).toLocaleString('en-IN')}`));
            hvBtDraw(d, kind);
        } catch (e) { setMsg(kind, 'hvBtMsg', `<span class="text-red-400">${esc(e.message)}</span>`); }
        $('hvBtGo').disabled = false;
    }
    // ── range: every weekday × every time, one run each (same rules), results in a table ──
    async function hvBtRange() {
        if (B_RUN.on) { B_RUN.stop = true; return; }
        const exp = $('hvExp').value, today = new Date().toISOString().slice(0, 10);
        if (!exp) { $('hvBrMsg').innerHTML = '<span class="text-red-400">Expiry list not loaded — refresh the page</span>'; return; }
        let a = $('hvBrFrom').value, z = $('hvBrTo').value; if (a > z) [a, z] = [z, a];
        const norm = v => { const q = v.split(':').map(Number); if (q[0] >= 1 && q[0] <= 3) q[0] += 12;   // 1:15–3:30 = afternoon
        return `${String(q[0]).padStart(2, '0')}:${String(q[1] || 0).padStart(2, '0')}` + (q[2] ? `:${String(q[2]).padStart(2, '0')}` : ''); };
        if (isCandle()) cFix('hvBrTimes');
        const times = [...new Set($('hvBrTimes').value.split(/[,\s]+/).filter(Boolean).map(norm))].sort();
        const days = [], xr = $('hvBtExp').value;
        for (let d = new Date(a + 'T12:00:00'); d.toISOString().slice(0, 10) <= z; d.setDate(d.getDate() + 1)) {
            const iso = d.toISOString().slice(0, 10);
            if (d.getDay() % 6 && (xr !== 'pick' || iso <= exp) && iso <= today) days.push(iso);
        }
        if (isCandle() && cBad(times)) { $('hvBrMsg').innerHTML = `<span class="text-red-400">${esc(cBad(times))}</span>`; return; }
        if (!days.length || !times.length) { $('hvBrMsg').innerHTML = '<span class="text-red-400">No weekdays (on or before the expiry) or no times</span>'; return; }
        await dlAsk(H.index, days, exp, xr, h => { $('hvBrMsg').innerHTML = h; }, (() => { try { return legReach(hvBody().legs); } catch (e) { return 0; } })());
        const after = +$('hvExAfter').value || 30, rules = Object.assign({ on: true }, hvRules()), base = hvBody();
        const rows = [], total = days.length * times.length, kind = H.kind;
        B_RUN.on = true; B_RUN.stop = false; B_RUN.kind = kind; $('hvBrGo').textContent = '■ Stop';
        hvBrDraw(rows, total, kind);
        for (const day of days) for (const at of times) {
            if (B_RUN.stop) break;
            const ex = exAt(at, after);
            setMsg(kind, 'hvBrMsg', `running ${rows.length + 1} of ${total} · ${day} ${at}…`);
            try {
                const d = await call('schedules/wing-backtest', 'POST', Object.assign({}, base, { day, at, exit: ex, harvest: rules, exp_rule: xr === 'pick' ? null : xr }));
                rows.push(d.success ? { day, at, d } : { day, at, err: d.error });
            } catch (e) { rows.push({ day, at, err: e.message }); }
            hvBrDraw(rows, total, kind);
        }
        B_RUN.on = false; $('hvBrGo').textContent = 'Run backtest range';
        setMsg(kind, 'hvBrMsg', `${rows.length} run(s) done${B_RUN.stop ? ' (stopped)' : ''} · click a row to open it as a full backtest`);
    }
    const B_RUN = { on: false, stop: false };
    function hvBrDraw(rows, total, kind = H.kind) {
        Object.assign(RES[kind], { rows, view: () => hvBrDraw(rows, total, kind) });
        if (kind !== H.kind) return;
        const rs = v => v == null ? '—' : `<span class="${v >= 0 ? 'text-green-400' : 'text-red-400'}">${v >= 0 ? '+' : '-'}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</span>`;
        const ok = rows.filter(r => r.d), sum = ok.reduce((a, r) => a + r.d.final, 0), wins = ok.filter(r => r.d.final > 0).length;
        const why = d => { const e = [...d.events].reverse().find(x => /🏁|closed .*\(|stop-loss|floor/.test(x.msg)); if (!e) return '—';
            const m = e.msg; return /stop-loss/.test(m) ? 'stop-loss' : /floor/.test(m) ? 'profit lock' : /trailing stop/.test(m) ? 'trailing stop' : /exit time/.test(m) ? 'exit time' : /all legs closed/.test(m) ? 'all legs closed' : m.slice(0, 40); };
        const byTime = {}; ok.forEach(r => { (byTime[r.at] = byTime[r.at] || []).push(r.d); });
        // three ways to count a win: the result; the best P&L reached; the best less 0.25% of capital (a realistic exit off the peak)
        const W3 = [['result', d => d.final], ['best', d => d.max], ['best − 0.25%', d => d.max - d.cap * 0.0025]];
        const wr = (ds, f) => ds.length ? Math.round(ds.filter(d => f(d) > 0).length / ds.length * 100) : 0;
        const ds = ok.map(r => r.d);
        const pc = (v, d) => `${(v / d.cap * 100).toFixed(2)}%`;
        $('hvBtOut').innerHTML = `
            <div class="lb-cards sc-mt">
                <div class="sc-card"><div class="lb-k">Total · ${ok.length} run(s)</div><div class="lb-v">${rs(sum)}</div><div class="lb-s">avg ${rs(ok.length ? sum / ok.length : 0)} per run</div></div>
                ${W3.map(([l, f], k) => { const up = ds.filter(d => f(d) > 0).length;
                    return `<div class="sc-card"><div class="lb-k">Win rate · ${l}</div><div class="lb-v">${wr(ds, f)}%</div><div class="lb-s">${up} up · ${ds.length - up} down${!k && rows.length < total ? ` · ${total - rows.length} to go` : ''}</div></div>`; }).join('')}
                <div class="sc-card"><div class="lb-k">Best run</div><div class="lb-v">${rs(ok.length ? Math.max(...ok.map(r => r.d.final)) : null)}</div></div>
                <div class="sc-card"><div class="lb-k">Worst run</div><div class="lb-v">${rs(ok.length ? Math.min(...ok.map(r => r.d.final)) : null)}</div></div>
            </div>
            <div class="sc-card sc-mt bt-mtable"><div class="sc-title">By time of day</div><table><tr><th>Time</th><th>Runs</th><th>Total</th><th>Avg</th>${W3.map(([l]) => `<th>Win · ${l}</th>`).join('')}</tr>
                ${Object.keys(byTime).sort().map(t => { const v = byTime[t], s2 = v.reduce((a, d) => a + d.final, 0);
                    return `<tr><td>${t}</td><td>${v.length}</td><td>${rs(s2)}</td><td>${rs(s2 / v.length)}</td>${W3.map(([, f]) => `<td>${wr(v, f)}%</td>`).join('')}</tr>`; }).join('')}</table></div>
            <div class="sc-card sc-mt bt-mtable"><table>
                <tr><th>Day</th><th>Time</th><th>${H.index} at entry</th><th>ATM</th><th>Result</th><th>%</th><th>Best</th><th>Worst</th><th>Legs</th><th>Repl.</th><th>Ended by</th></tr>
                ${rows.map((r, i) => r.err ? `<tr><td>${dayTxt(r.day)}</td><td>${r.at}</td><td colspan="9" class="text-gray-500">${esc(r.err)}</td></tr>` : `<tr class="hv-brrow" onclick="hvBrOpen(${i})">
                    <td>${dayTxt(r.day)}</td><td>${r.at}</td><td>${(+r.d.spot).toFixed(1)}</td><td>${r.d.atm} <span class="text-xs text-gray-500">${(r.d.expiry || '').slice(5)}${r.d.source === 'archive' ? ' 📦' : ''}</span></td>
                    <td><b>${rs(r.d.final)}</b></td><td>${pc(r.d.final, r.d)}</td><td>${rs(r.d.max)}</td><td>${rs(r.d.min)}</td>
                    <td>${r.d.legs.length}</td><td>${r.d.legs.filter(l => l.rolls).length}</td><td class="text-gray-400">${why(r.d)}</td></tr>`).join('')}
            </table></div>`;
    }
    window.hvBrOpen = i => { const kind = H.kind, r = (RES[kind].rows || [])[i]; if (!r || !r.d) return;
        $('hvBtDay').value = r.day; $('hvBtAt').value = r.at;
        $('hvBtMsg').textContent = `${dayTxt(r.d.day)} · entry ${r.d.at.slice(11, 16)} at ${H.index} ${(+r.d.spot).toFixed(1)} (ATM ${r.d.atm}) · capital ₹${Math.round(r.d.cap).toLocaleString('en-IN')}`;
        const open = () => { hvBtDraw(r.d, kind, true); $('hvBtOut').insertAdjacentHTML('afterbegin', '<div class="sc-row"><button class="sc-sim" type="button" onclick="hvBrDraw2()">← back to the range table</button></div>'); };
        open(); RES[kind].view = open;
        $('hvBtOut').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    window.hvBrDraw2 = () => { const R = RES[H.kind]; hvBrDraw(R.rows || [], (R.rows || []).length); };
    function hvBtDraw(d, kind = H.kind, keep) {
        if (!keep) RES[kind].view = () => hvBtDraw(d, kind, true);
        if (kind !== H.kind) return;
        const rs = v => `<b class="${v >= 0 ? 'text-green-400' : 'text-red-400'}">${v >= 0 ? '+' : '-'}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</b>`;
        const pc = v => `${(v / d.cap * 100).toFixed(2)}%`;
        const ser = d.series, W = 1000, H2 = 260, pl = 64, pr = 56, n = ser.length;
        let chart = '<div class="text-xs text-gray-500">no minutes after entry</div>';
        if (n) {
            const P = ser.map(x => x[1]), S = ser.map(x => x[2]).filter(v => v != null), CE = ser.map(x => x[3] ?? null), PE = ser.map(x => x[4] ?? null);
            const all = P.concat(CE, PE).filter(v => v != null);
            let a = Math.min(0, ...all), b = Math.max(0, ...all); const mg = (b - a || 1) * .08; a -= mg; b += mg;
            let sa = Math.min(...S), sb = Math.max(...S); const sm = (sb - sa || 1) * .08; sa -= sm; sb += sm;
            const X = i => pl + (W - pl - pr) * i / Math.max(1, n - 1), Y = v => 8 + (H2 - 30) * (1 - (v - a) / (b - a)), YS = v => 8 + (H2 - 30) * (1 - (v - sa) / (sb - sa));
            const path = (arr, y) => arr.map((v, i) => v == null ? '' : `${i ? 'L' : 'M'}${X(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
            const idx = {}; ser.forEach((x, i) => { idx[x[0]] = i; });
            const marks = d.events.filter(e => /booked|bought|closed|armed|🏁/.test(e.msg) && idx[e.t.slice(0, 5)] != null && !/^bought \dL/.test(e.msg))
                .map(e => { const i = idx[e.t.slice(0, 5)], c = /closed|🏁/.test(e.msg) ? '#ef4444' : /booked/.test(e.msg) ? '#22c55e' : /armed/.test(e.msg) ? '#facc15' : '#60a5fa';
                    return `<circle cx="${X(i)}" cy="${Y(P[i])}" r="4" fill="${c}"><title>${e.t.slice(0, 5)} ${esc(e.msg)}</title></circle>`; }).join('');
            const ticks = [a, 0, b].map(v => `<text x="2" y="${Y(v) + 4}" font-size="11" fill="#14b8a6">${v < 0 ? '-' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}</text>`).join('')
                + [sa, sb].map(v => `<text x="${W - 2}" y="${YS(v) + 4}" font-size="11" text-anchor="end" fill="#f59e0b">${Math.round(v)}</text>`).join('');
            const hrs = ser.map((x, i) => x[0].endsWith(':00') ? `<text x="${X(i)}" y="${H2 - 6}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".6">${x[0]}</text>` : '').join('');
            const lines = [[d.hv.wsl, '#ef4444', 'stop'], ...((d.hv.lock_on ?? true) ? [[d.hv.tparm, '#22c55e', 'lock arm']] : [])].map(([v, c, l]) => { const yv = Y((l === 'stop' ? -v : v) * d.cap / 100);
                return yv > 4 && yv < H2 - 22 ? `<line x1="${pl}" x2="${W - pr}" y1="${yv}" y2="${yv}" stroke="${c}" stroke-dasharray="4 4" opacity=".5"/><text x="${pl + 4}" y="${yv - 3}" font-size="10" fill="${c}">${l} ${l === 'stop' ? '−' : ''}${v}%</text>` : ''; }).join('');
            chart = `<div class="lb-legend"><span><i style="background:#14b8a6"></i>Net P&amp;L (left)</span><span><i style="background:#22d3ee"></i>CE P&amp;L</span><span><i style="background:#f472b6"></i>PE P&amp;L</span><span><i style="background:#f59e0b"></i>${H.index} (right)</span>
                <span><i style="background:#facc15"></i>armed</span><span><i style="background:#22c55e"></i>booked</span><span><i style="background:#60a5fa"></i>replacement</span><span><i style="background:#ef4444"></i>closed</span></div>
                <div class="lb-wrap" id="hvBtC"><svg viewBox="0 0 ${W} ${H2}" class="lb-svg" preserveAspectRatio="none">${ticks}
                <line x1="${pl}" x2="${W - pr}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" opacity=".3"/>${lines}
                <path d="${path(ser.map(x => x[2]), YS)}" fill="none" stroke="#f59e0b" stroke-width="1.1" opacity=".6"/>
                <path d="${path(CE, Y)}" fill="none" stroke="#22d3ee" stroke-width="1.3" opacity=".9"/>
                <path d="${path(PE, Y)}" fill="none" stroke="#f472b6" stroke-width="1.3" opacity=".9"/>
                <path d="${path(P, Y)}" fill="none" stroke="#14b8a6" stroke-width="2.2"/>${marks}${hrs}
                <line class="lb-guide" y1="4" y2="${H2 - 20}" stroke="currentColor" opacity=".35" style="display:none"/></svg><div class="lb-tip"></div></div>`;
            setTimeout(() => { const w = $('hvBtC'); if (!w) return; const svg = w.querySelector('svg'), tip = w.querySelector('.lb-tip'), g = svg.querySelector('.lb-guide');
                svg.onmousemove = e => { const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width * W - pl) / (W - pl - pr) * (n - 1))));
                    g.setAttribute('x1', X(i)); g.setAttribute('x2', X(i)); g.style.display = '';
                    const ev = d.events.filter(x => x.t.slice(0, 5) === ser[i][0]);
                    tip.innerHTML = `<b>${ser[i][0]}</b><div>Net P&amp;L ${rs(ser[i][1])} (${pc(ser[i][1])})</div>${ser[i][3] != null ? `<div>CE ${rs(ser[i][3])} · PE ${rs(ser[i][4])}</div>` : ''}<div>${H.index} ${ser[i][2] != null ? (+ser[i][2]).toFixed(1) : '—'}</div>${ev.map(x => `<div>• ${esc(x.msg)}</div>`).join('')}`;
                    tip.style.display = 'block'; tip.style.left = Math.min(X(i) / W * r.width + 12, r.width - tip.offsetWidth) + 'px'; tip.style.top = '8px'; };
                svg.onmouseleave = () => { tip.style.display = 'none'; g.style.display = 'none'; }; }, 0);
        }
        const legs = d.legs.map(l => `<tr><td class="mono"><span class="${l.side === 'SELL' ? 'text-red-400' : 'text-green-400'}">${l.side === 'SELL' ? 'S' : 'B'}</span> ${esc(l.symbol)}</td><td>${l.qty}</td><td>${(+l.entry).toFixed(2)}</td><td>${l.exit != null ? (+l.exit).toFixed(2) : '—'}</td>
            <td>${l.exit != null ? rs((l.side === 'SELL' ? -1 : 1) * (l.exit - l.entry) * l.qty) : '—'}</td><td class="text-gray-400">${l.status}${l.rolls ? ` · roll ${l.rolls}` : ''}</td></tr>`).join('');
        $('hvBtOut').innerHTML = `
            <div class="lb-cards sc-mt">
                <div class="sc-card"><div class="lb-k">Result</div><div class="lb-v">${rs(d.final)}</div><div class="lb-s">${pc(d.final)} of capital</div></div>
                <div class="sc-card"><div class="lb-k">Best during the day</div><div class="lb-v">${rs(d.max)}</div><div class="lb-s">${pc(d.max)}</div></div>
                <div class="sc-card"><div class="lb-k">Worst during the day</div><div class="lb-v">${rs(d.min)}</div><div class="lb-s">${pc(d.min)}</div></div>
                <div class="sc-card"><div class="lb-k">Legs traded</div><div class="lb-v">${d.legs.length}</div><div class="lb-s">${d.legs.filter(l => l.rolls).length} replacement(s)</div></div>
            </div>
            <div class="sc-card sc-mt">${chart}</div>
            <div class="sc-card sc-mt bt-mtable"><table><tr><th>Leg</th><th>Qty</th><th>Entry</th><th>Exit</th><th>P&amp;L</th><th></th></tr>${legs}</table></div>
            <div class="sc-card sc-mt"><div class="sc-title">Timeline</div><div class="sc-hv-ev" style="max-height:none">${d.events.map(e => `<div><span class="text-gray-500">${e.t.slice(0, 5)}</span> ${esc(e.msg)}</div>`).join('')}</div></div>`;
    }
    window.hvShift = (t, dir) => { H.adj[t] += dir * STEP[H.index]; hvPreview(); };
    // time boxes: − / + move 15 minutes, or type any minute
    const tmin = v => { const [h, m] = v.split(':').map(Number); return h * 60 + m; };
    const tstr = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    // seconds-aware: 0916 / 9:16 → 09:16 · 091530 / 9:15:30 → 09:15:30
    const tsec = v => { const p = String(v).split(':').map(Number); return (p[0] || 0) * 3600 + (p[1] || 0) * 60 + (p[2] || 0); };
    const tfmt = n => { const h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60), x = n % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` + (x ? `:${String(x).padStart(2, '0')}` : ''); };
    window.hvTFix = el => { const raw = String(el.value).trim(); let n;
        if (raw.includes(':')) { n = tsec(raw); if (n >= 3600 && n < 4 * 3600) n += 12 * 3600; }   // 1:15–3:30 = afternoon
        else { const g = raw.replace(/[^0-9]/g, ''); const q = g.length > 4 ? g.padStart(6, '0').slice(-6) : g.padStart(4, '0').slice(-4) + '00';
            n = +q.slice(0, 2) * 3600 + +q.slice(2, 4) * 60 + +q.slice(4, 6); }
        if (!isFinite(n)) n = tsec(el.min || '09:15');
        el.value = tfmt(Math.max(tsec(el.min || '09:15'), Math.min(tsec(el.max || '15:29') + 59, n))); };
    window.hvTKey = e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); hvTFix(e.target); hvT(e.target.id, e.key === 'ArrowUp' ? 15 : -15); }
        if (e.key === 'Enter') e.target.blur(); };
    window.hvT = (id, d) => { const el = $(id); let n = tsec(el.value || '09:15') + d * 60;
        n = Math.max(tsec(el.min || '09:15'), Math.min(tsec(el.max || '15:29'), n)); el.value = tfmt(n); };
    // entry can't be earlier than 09:15, or earlier than now if the schedule is for today
    function hvEntryMin() {
        const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
        const n = now.getHours() * 60 + now.getMinutes() + 1, wk = now.getDay() % 6 !== 0;
        const min = wk && n > tmin('09:15') && n <= tmin('15:29') ? tstr(n) : '09:15';
        $('hvAt').min = '09:15';
    }
    async function hvExpiries() {
        try {
            const d = await call('simulate/strikes', 'POST', { instrument: H.index });
            if (d.success) $('hvExp').innerHTML = d.expiries.slice(0, 8).map(e => `<option>${e}</option>`).join('');
            if (H.wantExp) { $('hvExp').value = H.wantExp; H.wantExp = null; }
        } catch (e) { /* */ }
        hvPreview();
    }
    function hvPreview() {
        clearTimeout(H.t);
        H.t = setTimeout(async () => {
            if (!$('hvExp') || !$('hvExp').value) return;
            $('hvPv').innerHTML = '<span class="text-gray-500">Working out legs…</span>';
            try {
                const d = await call('schedules/preview', 'POST', hvBody());
                if (!d.success) throw new Error(d.error);
                const f = v => v == null ? '—' : '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 });
                const off = hvOff(), sg = v => v ? ` <small>ATM${v > 0 ? '+' : ''}${v}</small>` : ' <small>ATM</small>';
                $('hvPv').innerHTML = `<div class="bt-legs">${d.orders.map(o => `<div class="bt-leg ${o.transaction_type === 'SELL' ? 'bk-sell' : 'bk-buy'}"><span class="bk-side">${o.transaction_type === 'SELL' ? 'S' : 'B'}</span>
                    <b>${o.strike} ${o.type}</b>${sg(o.strike - d.atm)}${H.kind === 'short' && o.transaction_type === 'BUY' ? ' <small>⛨ hedge</small>' : ''}<small>${esc(o.tradingsymbol)}</small>
                    <span class="bt-px">${o.ltp != null ? '@ ' + (+o.ltp).toFixed(2) : '—'}</span>
                    <span class="tp-stepper"><button type="button" onclick="hvShift('${o.type}',-1)">◂</button><button type="button" onclick="hvShift('${o.type}',1)">▸</button></span>
                    ${o.lots > 1 ? `<small>${o.lots} lots</small>` : ''}</div>`).join('')}</div>
                    <div class="sc-pv-m">At ${H.index} ${(+d.spot).toFixed(1)} (ATM ${d.atm}) · Required <b>${f(d.required)}</b> · Available <b>${f(d.available)}</b>
                    <span class="${d.sufficient ? 'text-green-400' : 'text-red-400'}">${d.sufficient ? '✓ Sufficient' : '✗ Insufficient'}</span> · for <b>${dayTxt(d.day)}</b></div>`;
            } catch (e) { $('hvPv').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
        }, 250);
    }
    // ── harvest positions you already hold (start = your average) ──
    async function hvPositions() {
        $('hvPosBox').innerHTML = '<div class="text-xs text-gray-500">Loading positions…</div>';
        try {
            const r = await fetch(`${API}/api/positions`, { headers: { 'X-User-ID': uid() } }).then(r => r.json());
            const nfo = (r.positions || []).filter(p => p.exchange === 'NFO' && p.quantity && /^(NIFTY|BANKNIFTY)\d/.test(p.tradingsymbol));
            H.pos = nfo; setTimeout(() => window.hvPosCap && hvPosCap(), 0);
            const row = (p, i) => { const ok = p.quantity !== 0 && /(CE|PE)$/.test(p.tradingsymbol);
                const ltp = p.last_price, up = p.average_price ? (ltp / p.average_price - 1) * 100 : 0;
                return `<label class="hv-prow${ok ? '' : ' sc-dim'}"><input type="checkbox" data-i="${i}" ${ok ? 'checked' : 'disabled'}>
                    <b class="mono">${esc(p.tradingsymbol)}</b> <span>${p.quantity > 0 ? 'long' : 'short'} ${Math.abs(p.quantity)}</span> <span class="text-gray-400">${p.product}</span>
                    <span>avg <b>${(+p.average_price).toFixed(2)}</b> · LTP <b>${(+ltp).toFixed(2)}</b>
                    <span class="${up >= 0 ? 'text-green-400' : 'text-red-400'}">${up >= 0 ? '+' : ''}${up.toFixed(1)}%</span></span>
                    <span class="text-xs text-gray-400">${!ok ? 'future — close before harvesting'
                        : p.quantity < 0 ? 'short — P&L = average − price; booking buys it back, a replacement is sold' : 'P&L measured from your average'}</span></label>`; };
            $('hvPosBox').innerHTML = nfo.length ? `<div class="hv-plist">${nfo.map(row).join('')}</div>
                <div class="text-xs text-gray-500">Start price = your Kite average. Untick any leg you don't want harvested. Without an exit time the positions stay open after the rolls stop.</div>`
                : '<div class="text-xs text-gray-400">No open NIFTY / BANKNIFTY F&amp;O positions.</div>';
        } catch (e) { $('hvPosBox').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    }
    async function hvPosSubmit() {
        const pick = [...$('hvPosBox').querySelectorAll('input[type=checkbox]:checked')].map(c => H.pos[+c.dataset.i]);
        if (!pick.length) { $('hvMsg').innerHTML = '<span class="text-red-400">Tick at least one option position</span>'; return; }
        const prods = [...new Set(pick.map(p => p.product))];
        if (prods.length > 1) { $('hvMsg').innerHTML = '<span class="text-red-400">Pick legs with one product (NRML or MIS)</span>'; return; }
        const paper = segVal('hvMode') !== 'live', exitAfter = $('hvExOn').checked ? +$('hvExAfter').value : null, exit = exitAfter ? `${exitAfter} min after the start` : null;
        const body = Object.assign({ legs: pick.map(p => ({ symbol: p.tradingsymbol, qty: p.quantity, avg: p.average_price })), product: prods[0], paper, exit_after: exitAfter }, hvRules());
        if (!confirm(`Wing harvest on ${pick.length} position(s):\n${pick.map(p => `  ${p.tradingsymbol} × ${p.quantity} avg ${(+p.average_price).toFixed(2)}`).join('\n')}\n\n` +
            `${hvRuleTxt(body)}\n` +
            `Exit: ${exit ? 'all harvested legs at ' + exit : 'none — positions stay open'}.\n\n` +
            (paper ? '📝 PAPER — nothing is sent to Kite.' : '⚡ LIVE — real MARKET orders will be placed.'))) return;
        try {
            const d = await call('schedules/harvest-positions', 'POST', body);
            if (!d.success) throw new Error(d.error);
            $('hvMsg').innerHTML = `<span class="text-green-400">✓ ${paper ? 'Paper' : 'Live'} harvest on your positions from ${dayTxt(d.day)} ${d.at}</span>`;
            list(d.schedules);
        } catch (e) { $('hvMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    }
    async function hvSubmit() {
        hvEntryMin();
        if (!$('hvExp').value) { $('hvMsg').innerHTML = '<span class="text-red-400">Expiry list not loaded — refresh the page</span>'; return; }
        if (isCandle()) { cFix('hvAt'); cFix('hvTimes'); }
        const body = hvBody(), paper = segVal('hvMode') !== 'live';
        const now = H.act === 'now' && !H.editId;
        body.trigger = { kind: 'time', at: now ? 'now' : $('hvAt').value };
        if (isCandle() && !now) { const rp = repGet('hv'), e = cBad(rp ? rp.times : [body.trigger.at]); if (e) { $('hvMsg').innerHTML = `<span class="text-red-400">${esc(e)}</span>`; return; } }
        body.exit = isShort() ? { at: $('hvSExAt').value } : { after: +$('hvExAfter').value || 30 };
        body.repeat = now ? null : repGet('hv');
        body.trail = { on: false };
        body.harvest = Object.assign({ on: true, paper }, hvRules());
        const h = body.harvest;
        if (!confirm(`${body.name} (${H.index} ${body.expiry}, ${body.lots} lot, ${body.product})\n${now ? '⚡ Entry NOW' : body.repeat ? `🔁 ${repTxt(body.repeat)}` : `Entry ${body.trigger.at}`} · ${body.exit.at ? `exit at ${body.exit.at}` : `exit ${body.exit.after} min after each entry`}\n\n` +
            `${hvRuleTxt(h)}\n\n` +
            (paper ? '📝 PAPER — fills recorded at the live price, nothing is sent to Kite.' : '⚡ LIVE — real MARKET orders will be placed.'))) return;
        try {
            if (H.editId) body.replace_id = H.editId;
            const d = await call('schedules', 'POST', body);
            if (!d.success) throw new Error(d.error);
            $('hvMsg').innerHTML = `<span class="text-green-400">✓ ${H.editId ? 'Saved changes — ' : ''}${paper ? 'Paper' : 'Live'} harvest ${now ? 'deploying now — see Live/Paper below' : `scheduled for ${dayTxt(d.day)} at ${body.trigger.at}`}</span>`;
            H.editId = null; hvAct(H.act || 'sched');
            list(d.schedules);
        } catch (e) { $('hvMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    }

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
            $('scPreview').innerHTML = '<span class="text-gray-500">Working out legs and margin…</span>';
            try {
                const d = await call('schedules/preview', 'POST', form());
                if (!d.success) throw new Error(d.error);
                const f = v => v == null ? '—' : '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 });
                const be = d.breakevens || [];
                const r = v => v == null ? '—' : Math.round(v);
                S.lastOrders = d.orders; S.req = d.required || null; ExitRules.setCap('sc', S.req);
                $('scPreview').innerHTML = `
                    <div class="bt-legs">${d.orders.map((o, i) => { const k = (relLegs()[i] || [])[2], sell = o.transaction_type === 'SELL';
                        return `<div class="bt-leg ${sell ? 'bk-sell' : 'bk-buy'}"><span class="bk-side">${sell ? 'S' : 'B'}</span>
                        <b>${o.type === 'FUT' ? 'FUT' : o.strike + ' ' + o.type}</b>${typeof k === 'number' && o.type !== 'FUT' ? ` <small>ATM${k ? (k > 0 ? '+' : '') + k : ''}</small>` : ''}${o.hedge ? ' <small>⛨ hedge</small>' : ''}
                        <small>${esc(o.tradingsymbol)}</small><span class="bt-px">${o.ltp != null ? '@ ' + (+o.ltp).toFixed(2) : '—'}</span>
                        ${typeof k === 'number' && o.type !== 'FUT' ? `<span class="tp-stepper"><button type="button" onclick="scShift(${i},-1)">◂</button><button type="button" onclick="scShift(${i},1)">▸</button></span>` : ''}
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
        else if ($('scOp').value === 'between') body.trigger = { kind, op: 'between', low: +$('scLevel').value, high: +$('scHigh').value };
        else body.trigger = { kind, op: $('scOp').value, level: +$('scLevel').value };
        body.repeat = !now && kind === 'time' ? repGet('sc') : null;
        try { body.exit = ExitRules.get('sc'); } catch (e) { $('scMsg').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; return; }
        body.trail = { on: false };
        const t = body.trigger;
        const when = now ? 'NOW' : body.repeat ? repTxt(body.repeat) : t.kind === 'time' ? `at ${t.at}` : t.op === 'between' ? `when ${S.index} is between ${t.low} and ${t.high}`
            : `when ${S.index} is ${t.op === 'gte' ? 'at or above' : 'at or below'} ${t.level}`;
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
    let PR_UND = '';        // results: '' = every underlying, else NIFTY / BANKNIFTY / SENSEX / a stock
    window.prLoad = async () => {
        const o = $('prOut'); if (!o) return; o.textContent = 'Loading…';
        try { const d = await call('schedules/paper-history'); if (!d.success) throw new Error(d.error);
            PR = (d.runs || []).map(r => Object.assign(r, { mode: r.mode || 'paper' })); PR.from = d.from; prDraw();
        } catch (e) { o.innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };
    window.prMode = m => { PR_MODE = m; try { localStorage.setItem('pr_mode', m); } catch (e) {} prDraw(); };
    // From after To (or To before From) moves the other one along, so the range never goes empty
    window.prDate = w => { const f = $('prFrom'), t = $('prTo');
        if (f.value && t.value && f.value > t.value) { if (w === 'f') t.value = f.value; else f.value = t.value; } prDraw(); };
    window.prAll = () => { rpSet('', ''); };
    // ── single range picker: presets + a two-month calendar (click start, then end) ──
    const RP = { a: null, view: null };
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
        if (!r.legs || !r.legs.length) return `<div class="text-xs text-gray-500" style="margin:6px 0 10px">No leg detail saved for this day — only the total${r.why ? ' · ' + esc(r.why) : ''}</div>`;
        const sg = l => l.side === 'SELL' ? -1 : 1;
        return `<div class="text-xs text-gray-400" style="margin:6px 0">${r.expiry ? 'expiry ' + esc(r.expiry) + ' · ' : ''}${r.entered ? 'entered ' + esc(r.entered) + ' → ' : ''}closed ${esc(r.time || '')}${r.why ? ' — ' + esc(r.why) : ''}${r.mode === 'live' ? ' · exit prices are the LTP at the exit (your Kite fills may differ slightly)' : ''}</div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px">${r.legs.map(l => {
            const pm = l.exit != null && l.entry ? sg(l) * (l.exit - l.entry) / l.entry * 100 : null;
            const sym = esc(l.symbol.replace(/^[A-Z&-]+?\d{2}(?:[A-Z]{3}|[1-9OND]\d{2})/, ''));
            return `<div class="hv-card hv-done${l.pnl == null ? '' : l.pnl >= 0 ? ' hv-up' : ' hv-dn'}">
                <div class="hv-c1"><b>${sym}</b> <span class="hv-tag">${l.side === 'SELL' ? 'S' : 'B'} ${l.qty}</span></div>
                <div class="hv-c2">${(+l.entry).toFixed(2)} → <b>${l.exit != null ? (+l.exit).toFixed(2) : '—'}</b></div>
                <div class="hv-c3">${l.pnl == null ? '—' : prRs(l.pnl)}</div>
                <div class="hv-c4">premium ${pm == null ? '—' : (pm >= 0 ? '+' : '') + pm.toFixed(1) + '%'}</div></div>`; }).join('')}</div>`;
    }
    window.prDraw = () => {
        const o = $('prOut'); if (!o) return;
        const f = $('prFrom').value, t = $('prTo').value, cnt = m => PR.filter(r => r.mode === m).length;
        $('prTabs').innerHTML = [['live', '⚡ Live'], ['paper', '📝 Paper']].map(([m, l]) =>
            `<button type="button" class="sc-x ${PR_MODE === m ? 'sc-ed' : ''}" style="flex:1;padding:8px;font-weight:700;${PR_MODE === m ? 'border-color:#14b8a6;background:#134e4a' : ''}" onclick="prMode('${m}')">${l} <small class="text-gray-400">${cnt(m)}</small></button>`).join('');
        const R = PR.filter(r => r.mode === PR_MODE && (!f || r.day >= f) && (!t || r.day <= t) && (!PR_UND || r.index === PR_UND));
        if (!R.length) { o.innerHTML = `<div class="text-gray-400" style="padding:10px 0">No finished ${PR_MODE} runs${PR_UND ? ' for ' + esc(PR_UND) : ''}${f || t ? ' in these dates' : ' yet'}.</div>`; $('prSum').textContent = ''; return; }
        const tot = R.reduce((a, r) => a + r.pnl, 0), w = R.filter(r => r.pnl > 0).length;
        $('prSum').innerHTML = `${f || t ? `${f || PR.from} → ${t || 'today'}` : 'From ' + (PR.from || '')} · ${R.length} run${R.length > 1 ? 's' : ''} · ${w} won · total ${prRs(tot)}`;
        const days = {}; R.forEach((r, i) => (days[r.day] = days[r.day] || []).push([r, i]));
        o.innerHTML = Object.keys(days).sort().reverse().map(day => {
            const rows = days[day], dt = rows.reduce((a, [r]) => a + r.pnl, 0);
            return `<div style="border-top:1px solid #1f3a4d;padding:10px 0">
                <div class="sc-row" style="margin:0"><b>${dayTxt(day)}</b><span style="flex:1"></span>${prRs(dt)}</div>
                ${rows.map(([r, i]) => { const k = prKey(r, i), on = !PR_SHUT.has(k);
                    return `<div onclick="prTog('${k}')" style="cursor:pointer;display:flex;gap:10px;align-items:center;padding:7px 10px;margin-top:6px;border-radius:8px;background:#0f1b2d;border:1px solid #1f3a4d">
                        <span>${on ? '▾' : '▸'}</span><b>${esc(r.index || '')}</b><span class="text-gray-300">${esc(r.name || '')}</span><span style="flex:1"></span>${prRs(r.pnl)}</div>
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
    function list(items) {
        const el = $('scList');
        if (!el) return;
        S.items = items || [];
        const sel = window.getSelection && window.getSelection();      // don't redraw while you are selecting text in the list
        if (sel && !sel.isCollapsed && sel.anchorNode && el.contains(sel.anchorNode)) return;
        if (!items || !items.length) { el.innerHTML = 'None yet.'; return; }
        const trig = t => t.kind === 'time' ? `⏰ ${t.at}` : t.op === 'between' ? `📈 ${t.low}–${t.high}` : `📈 ${t.op === 'gte' ? '≥' : '≤'} ${t.level}`;
        const exitTxt = (x, r) => !x ? 'manual exit' : [x.after && !x.at && `⏱ ${x.after} min after entry`, x.at && `⏰ ${x.at}`, x.range === 'breakeven' && `outside BE${r && r.breakevens ? ` ${r.breakevens.map(v => v == null ? '—' : Math.round(v)).join('/')}` : ''}`,
            x.range === 'custom' && `outside ${x.low ?? '—'}–${x.high ?? '—'}`, x.range === 'points' && `entry −${x.down ?? '—'} / +${x.up ?? '—'} pts`,
            x.pnl_hi != null && `P&L ≥ ₹${x.pnl_hi}`, x.pnl_lo != null && `P&L ≤ ₹${x.pnl_lo}`,
            x.lock_arm != null && `🔒 ₹${x.lock_arm}→₹${x.lock_floor}`, x.lock_pct_arm != null && `🔒 ${x.lock_pct_arm}%→${x.lock_pct_floor}%`, x.kill_pct != null && `🛑 −${x.kill_pct}%`,
            x.tl_arm != null && `📈 ${x.tl_arm}%/${x.tl_lock}% +${x.tl_step}%`].filter(Boolean).join(' · ');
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
        el.innerHTML = tabs + bulk + ordered.map(([s]) => `<div class="sc-item">
            <div class="sc-item-top"><b>${esc(s.name)}</b> <span class="text-gray-400">${s.index} ${s.repeat ? `${(!IDXS.includes(s.index) && ['near', 'nearx', 'next', 'month'].includes(s.repeat.exp_rule) ? 'monthly (next month on expiry day)' : s.repeat.exp_rule === 'nextm' ? 'next monthly' : s.repeat.exp_rule === 'mix' ? 'hedges this month · sells next month' : ({ nearx: 'nearest weekly (next on expiry day)', near: 'nearest weekly', next: 'next weekly', month: 'monthly', date: 'expiry ' + s.expiry })[s.repeat.exp_rule]) || `expiry #${(s.repeat.exp_pos || 0) + 1}`}` : s.expiry} · ${s.lots} lot · ${s.product} · ${s.repeat ? repTxt(s.repeat) : dayTxt(s.day)}${s.parent ? ' · 🔁' : ''}</span>
                <span class="sc-badge ${s.paused ? 'sc-b-c' : badge[s.status] || ''}">${s.paused ? '⏸️ paused' : label[s.status] || s.status}</span>
                <span class="sc-acts">${s.status === 'repeat' ? `<button class="sc-x sc-ed" onclick="scNow('${s.id}')" title="Enter once right now with this schedule's settings and exits">⚡ Deploy now</button>` : ''}
                ${['pending', 'repeat'].includes(s.status) ? `<button class="sc-x sc-ed" onclick="scPause('${s.id}', ${!s.paused})">${s.paused ? '▶️ Resume' : '⏸️ Pause'}</button>` : ''}
                ${s.status === 'open' ? `<button class="sc-x sc-ed" onclick="scExitNow('${s.id}')" title="Exit every leg this schedule holds now (smart exit when it is on)">🚪 Exit now</button>` : ''}
                ${['pending', 'open', 'repeat'].includes(s.status) ? `${s.result && s.result.atm == null && (s.result.filled || []).length ? '' : `<button class="sc-x sc-ed" onclick="scEdit('${s.id}')">✏️ Edit</button>`}<button class="sc-x" onclick="scCancel('${s.id}', '${s.status}')">${s.status === 'repeat' ? 'Stop' : s.status === 'open' ? '⏹ Stop watching' : 'Cancel'}</button>`
                  : !['firing', 'closing'].includes(s.status) ? `<button class="sc-x sc-del" title="Remove from the list" onclick="scDelete('${s.id}')">🗑 Delete</button>` : ''}</span></div>
            <div class="sc-item-r">${(s.harvest || {}).on ? '' : `<span class="sc-badge ${s.paper ? 'sc-b-c' : 'sc-b-x'}">${s.paper ? '📝 PAPER' : '⚡ LIVE'}</span> `}${s.result && s.result.atm == null && (s.result.filled || []).length && !s.repeat
                ? `👀 Watches ${dayTxt(s.day)} ${(s.day === new Date().toISOString().slice(0, 10) && s.trigger.at > '09:15') ? 'from ' + s.trigger.at.slice(0, 5) : 'from 09:15'} to 15:30 (that day only)` : `Entry ${s.repeat ? '🔁 ' + s.repeat.times.join(', ') : trig(s.trigger)}`} → Exit ${exitTxt(s.exit, s.result)} · Trail ${s.trail && s.trail.on ? `${s.trail.trail_points} pts${s.trail.hedges ? ' +hedges' : ''}` : 'off'}
                ${s.last_price && ['pending', 'open'].includes(s.status) ? `<span class="text-gray-500">(index ${(+s.last_price).toFixed(1)})</span>` : ''}</div>
            ${s.result ? `<div class="sc-res">${s.result.error ? `❌ ${esc(s.result.error)}` :
                s.result.atm == null ? `Watching from ${s.index} ${(+s.result.spot).toFixed(1)} · ` + (s.result.filled || []).map(l => `${l.side === 'BUY' ? 'L' : 'S'} ${l.qty} ${esc(l.symbol)} @ ${l.avg}`).join(' · ') :
                `Entered at ATM ${s.result.atm} · ${s.result.placed} placed${s.result.failed ? `, ${s.result.failed} failed` : ''}${s.result.trails != null ? ` · ${s.result.trails} trail(s)` : ''}` +
                (!(s.harvest || {}).on && (s.result.filled || []).length && !(s.result.legs || []).some(l => l.error) ? '' :     // the cards show the fills
                '<br>' + (s.result.legs || []).map(l => `${esc(l.symbol)} ${l.status}${l.avg ? ' @ ' + l.avg : ''}${l.error ? ' — ' + esc(l.error) : ''}`).join(' · '))}</div>` : ''}
            ${s.lock && !s.basket && s.status === 'pending' ? `<div class="sc-res">⚖️ since ${esc(s.lock.since)} watching ${(s.lock.strikes || [s.lock.atm]).join(' · ')} · enters the first within ${s.harvest.bal_pts} pts${s.lock.px ? ` · closest now ${s.lock.best || s.lock.atm}: ${(+s.lock.px[0]).toFixed(2)} / ${(+s.lock.px[1]).toFixed(2)} (gap ${Math.abs(s.lock.px[0] - s.lock.px[1]).toFixed(2)})` : ''} · enters anyway at ${esc(String(s.lock.until).slice(11, 19))}</div>` : ''}
            ${s.harvest && s.harvest.on ? hvBlock(s) : stBlock(s)}
            ${s.exit_result ? `<div class="sc-res">Exit (${esc(s.exit_result.why)}): ${s.exit_result.exited} leg(s) exited${s.exit_result.failed ? `, ${s.exit_result.failed} failed` : ''}${s.exit_result.paper_pnl != null ? ` · 📝 paper P&L ₹${(+s.exit_result.paper_pnl).toLocaleString('en-IN')}` : ''}</div>` : ''}
            ${s.note ? `<div class="sc-res">${esc(s.note)}</div>` : ''}
            <div id="sced_${s.id}" class="sc-res sc-edbox hidden"></div>
        </div>`).join('');
    }
    // Strategy / basket / position runs: the same leg cards as Option selling — entry → live price, P&L, % of capital.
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
        let tot = 0, have = 0;
        const legs = L.map(l => {
            const gone = !live || l.out, p = gone ? (l.exit != null ? +l.exit : null) : LTP[l.symbol], avg = +l.avg;
            const pnl = p != null ? sg(l) * (p - avg) * l.qty : null, pm = p != null && avg ? sg(l) * (p - avg) / avg * 100 : null;
            if (pnl != null) { tot += pnl; have++; }
            const sym = esc(String(l.symbol).replace(/^[A-Z&-]+?\d{2}(?:[A-Z]{3}|[1-9OND]\d{2})/, ''));
            const st = l.exit_status ? (l.out ? `<span class="hv-tag">✂️ ${esc(l.exit_t || '')} ${l.exit_status === 'PAPER' ? 'paper' : 'filled'}</span>`
                : `<div class="text-xs text-red-400">❌ exit ${esc(l.exit_status)}</div>`) : '';
            const btn = live && !l.out ? `<button class="sc-x sc-ed hv-book" onclick="scExitLeg('${s.id}', '${esc(l.symbol)}')">🚪 Exit</button>` : '';
            return `<div class="hv-card${gone ? ' hv-done' : ''}${pnl == null ? '' : pnl >= 0 ? ' hv-up' : ' hv-dn'}">
                <div class="hv-c1"><b>${sym}</b> <span class="hv-tag">${l.side === 'SELL' ? 'S' : 'B'} ${l.qty}</span>${l.out ? ' ' + st : ''}</div>
                <div class="hv-c2">${avg.toFixed(2)} → <b>${p != null ? p.toFixed(2) : '—'}</b></div>
                <div class="hv-c3">${pnl == null ? '—' : rs(pnl)}${capv && pnl != null ? ` <small>${(pnl / capv * 100 >= 0 ? '+' : '') + (pnl / capv * 100).toFixed(2)}% of capital</small>` : ''}</div>
                <div class="hv-c4">premium ${pm == null ? '—' : (pm >= 0 ? '+' : '') + pm.toFixed(1) + '%'}</div>${l.out ? '' : st}${btn}</div>`; }).join('');
        return `<div class="sc-res sc-hv">
            <div class="sc-hv-pnl">P&amp;L ${have === L.length ? rs(tot) : '…'}${capv && have === L.length ? ` <small class="text-gray-400">${(tot / capv * 100 >= 0 ? '+' : '') + (tot / capv * 100).toFixed(2)}%</small>` : ''} <span class="text-gray-500">${live ? 'open · live prices every 5 s' : 'closed · entry → exit'}</span></div>
            <div class="sc-hv-legs">${legs}</div></div>`;
    }
    function hvBlock(s) {
        const h = s.harvest, st = (s.result || {}).hv;
        const sh = h.mode === 'short', pr = h.mode === 'profit', tr = h.mode === 'trend', qk = h.mode === 'quick', cd = h.mode === 'candle' || tr || qk, hy = h.mode === 'hybrid', wg = h.mode === 'wing' || hy;
        const head = `<span class="sc-badge ${h.paper ? 'sc-b-c' : 'sc-b-x'}">${h.paper ? '📝 PAPER' : '⚡ LIVE'}</span> ` + (h.paper || h.tick === 1 ? '' : s.status === 'open' && st && (st.won || (st.legs || []).some(l => l.status !== 'open'))
            ? `⏱ <select class="sc-tick" onchange="scTick('${s.id}', this)">${[1, 5, 10, 15, 20, 30, 40, 45, 50, 55, 60].map(v => `<option value="${v}"${v === (h.tick || 30) ? ' selected' : ''}>${v === 1 ? 'tick' : v + 's'}</option>`).join('')}</select> · `
            : `⏱ ${h.tick || 30}s · `) + (pr ? `💰 ${st && st.cap ? `funds ₹${Math.round(st.cap).toLocaleString('en-IN')} · ` : ''}arm ${h.parm}% · +${h.pstep}% steps · wait ${h.wait}m · stop ${h.pfloor}% · give back ${h.give}% · replace ${h.dist} pts OTM` : '') + (wg ? `🪽 leg ${h.warm}% +${h.wstep}% · ${hy ? `after booking: stop base − ${h.wsl}%${h.cstp_on ? `, step the base every ${h.cstp}%` : ''}${h.cgive_on ? ` · target base +${h.ctgt}%, give back ${h.cgive}%` : ' · give-back off'}` : `trail ${h.wloss}%`}${h.wsl ? ` · stop-loss −${h.wsl}%` : ''}${!hy && (h.lock_on ?? true) ? ` · 🔒 lock ${h.tparm}% +${h.tpstep}%` : ''}${!hy && (h.repl_on ?? true) ? ` · ♻️ ${h.dist} pts OTM after ${h.wait}m` : ''}${st && st.cap ? ` · funds ₹${Math.round(st.cap).toLocaleString('en-IN')}` : ''}` : '') + (tr ? `🚀 pick a side at +${h.tpick}% · ride with stop ${h.tsl}%${h.cstp_on ? `, step ${h.cstp}%` : ''}${h.padd_on ? ` · add ${h.padd}L × ${h.pmax}` : ''} · stop-loss −${h.wsl}%` : '') +
            (qk ? `⚡ quick · ${(h.qtgt_on ?? true) ? `exit at +${h.qtgt}% · ` : ''}stop −${h.wsl}%${h.cstp_on ? `, step ${h.cstp}%` : ''}${h.cgive_on ? ` · give back ${h.cgive}%` : ''}` : '') +
            (h.mode === 'candle' ? `🕯️ book the leg up every ${h.cwin || 5} min from entry${+h.cmin ? ` (≥ +${h.cmin}%)` : ''} · stop −${h.wsl}%${h.cstp_on ? ` · then step the base every ${h.cstp}%` : ''}${(h.cgive_on ?? true) ? ` · target base +${h.ctgt ?? 1}%, give back ${h.cgive ?? 30}% of the best` : ' · give-back off'}${st && st.cap ? ` · funds ₹${Math.round(st.cap).toLocaleString('en-IN')}` : ''}` : '') + (sh ? `🔻 ${h.kind === 'strangle' ? `strangle · roll at ${h.rtrig}% → ${h.rto}% (max ${h.rmax}) · exit straddle at ${h.ratio}×` : h.sl_on ? `straddle · leg stop +${h.sl}% · then base − ${h.wsl}%${h.cstp_on ? `, step ${h.cstp}%` : ''}` : 'straddle · exit at the breakevens'} · kill −${h.kill}%` : '') + (sh || pr || wg || cd ? '' : `🌾 arm +${h.arm}% / ${h.trail}% off peak${h.lock ? ` · 🔒 lock ${h.lock.parm}% +${h.lock.pstep}% ${st && st.cap ? ` on ₹${Math.round(st.cap).toLocaleString('en-IN')}` : ''}` : ''} · replace ${h.dist} pts OTM · max ${h.maxr} roll(s) · until ${h.cutoff}`);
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
            return `<div class="hv-card${on ? '' : ' hv-done'}${pnl == null ? '' : pnl >= 0 ? ' hv-up' : ' hv-dn'}">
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
    const clickSeg = (id, v) => { const b = $(id) && $(id).querySelector(`[data-v="${v}"]`); if (b) b.click(); };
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
        if (s.harvest && s.harvest.on) {
            const ce = L.find(l => l[1] === 'CE' && l[0] === 'SELL') || L.find(l => l[1] === 'CE') || [], pe = L.find(l => l[1] === 'PE' && l[0] === 'SELL') || L.find(l => l[1] === 'PE') || [], short = (ce[0] || 'BUY') === 'SELL';
            const kc = +ce[2] || 0, kp = +pe[2] || 0, strangle = kc > 0 && kp === -kc;
            scMode(['candle', 'hybrid', 'short'].includes(s.harvest.mode) ? s.harvest.mode : 'candle');
            clickSeg('hvKind', ['candle', 'hybrid', 'trend', 'quick', 'short'].includes(s.harvest.mode) ? s.harvest.mode : 'wing');
            if (s.harvest.mode === 'short') { const h = s.harvest; $('hvSSlOn').checked = h.sl_on ?? true; $('hvSSl').value = String(h.sl || 30); $('hvSKill').value = h.kill;
                $('hvSRTrig').value = h.rtrig; $('hvSRTo').value = h.rto; $('hvSRMax').value = h.rmax; $('hvSRatio').value = h.ratio;
                $('hvSSL').value = h.wsl; $('hvSStpOn').checked = !!h.cstp_on; $('hvSStp').value = h.cstp; $('hvSGiveOn').checked = !!h.cgive_on; $('hvSTgt').value = h.ctgt; $('hvSGive').value = h.cgive;
            }
            [['T', 'trend'], ['O', 'quick']].forEach(([X, md]) => { if (s.harvest.mode !== md) return; const h = s.harvest;
                $(`hv${X}SL`).value = h.wsl; $(`hv${X}StpOn`).checked = !!h.cstp_on; $(`hv${X}Stp`).value = h.cstp; $(`hv${X}GiveOn`).checked = !!h.cgive_on; $(`hv${X}Tgt`).value = h.ctgt; $(`hv${X}Give`).value = h.cgive; });
            if (s.harvest.mode === 'trend') { const h = s.harvest; $('hvTPick').value = h.tpick; $('hvTTsl').value = h.tsl; $('hvTAddOn').checked = !!h.padd_on; $('hvTAdd').value = h.padd; $('hvTAddMax').value = h.pmax; }
            if (s.harvest.mode === 'quick') { $('hvQTgtOn').checked = s.harvest.qtgt_on ?? true; $('hvQTgt').value = s.harvest.qtgt ?? 1; }
            $('hvTick').value = String(s.harvest.tick || 30); $('hvBalOn').checked = !!s.harvest.bal_on; $('hvBalPts').value = s.harvest.bal_pts ?? 10; $('hvBalWait').value = s.harvest.bal_wait ?? 2; H.editId = id; $('hvCapOn').checked = !!s.harvest.cap; if (s.harvest.cap) $('hvCap').value = s.harvest.cap; hvCapUi();
            if (s.harvest.mode === 'candle') { $('hvCFrame').value = s.harvest.cframe || 15; $('hvCWin').value = s.harvest.cwin || 5; }
            clickSeg('hvSrc', 'new'); H.wantExp = s.expiry;
            if (!await window.bvrPickUnder('hvIdx', s.index)) { $('hvMsg').innerHTML = `<span class="text-red-400">${esc(s.index)} is not in the list any more — can't edit this one</span>`; return; }
            if (s.harvest.mode === 'short') { const sc = L.find(l => l[1] === 'CE' && l[0] === 'SELL'), bc = L.find(l => l[1] === 'CE' && l[0] === 'BUY');
                if (sc && bc) $('hvSHedge').value = (+bc[2] || 0) - (+sc[2] || 0); }
            clickSeg('hvStrat', (short ? 's' : '') + (strangle ? 'strangle' : 'straddle'));
            if (strangle) $('hvWidth').value = kc; else H.adj = { CE: kc, PE: kp };
            $('hvLots').value = s.lots; $('hvProd').value = s.product;
            $('hvAt').value = s.trigger.at; $('hvExAfter').value = (s.exit || {}).after || 30; if ((s.exit || {}).at) $('hvSExAt').value = s.exit.at.slice(0, 5); repSet('hv', s.repeat, s.trigger.at);
            const h = s.harvest, ids = { warm: 'hvWArm', wstep: 'hvWStep', wait: 'hvWWait', wloss: 'hvWLoss', wsl: 'hvWSL', tparm: 'hvWTArm', tpstep: 'hvWTStep', dist: 'hvDist', maxr: 'hvMax' };
            [['H', 'hybrid'], ['C', 'candle']].forEach(([X, md]) => { if (h.mode === md) { $(`hv${X}StpOn`).checked = h.cstp_on ?? false; $(`hv${X}GiveOn`).checked = h.cgive_on ?? true; if (h.cstp) $(`hv${X}Stp`).value = h.cstp; } });
            Object.entries(h.mode === 'hybrid' ? { warm: 'hvWArm', wstep: 'hvWStep', wsl: 'hvWSL', ctgt: 'hvHTgt', cgive: 'hvHGive' } : h.mode === 'candle' ? { cmin: 'hvCMin', ctrail: 'hvCTrail', cstep: 'hvCStep', wsl: 'hvCSL', ctgt: 'hvCTgt', cgive: 'hvCGive' } : ids).forEach(([k, i]) => { if (h[k] != null && $(i)) $(i).value = h[k]; });
            $('hvLockOn').checked = h.lock_on ?? true; $('hvReplOn').checked = h.repl_on ?? true; hvOpt();
            clickSeg('hvMode', h.paper ? 'paper' : 'live');
            hvAct('sched'); H.editId = id; $('hvGo').textContent = '💾 Save changes (replaces the schedule)';
            $('hvMsg').innerHTML = `<span class="text-yellow-400">Editing ${esc(s.name)} — change anything, then Save</span>`;
            hvPreview(); $('hvGo').scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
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
    function scEditInline(s) {
        const box = $('sced_' + s.id); if (!box) return;
        if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
        const h = s.harvest && s.harvest.on ? s.harvest : null;
        box.innerHTML = `<div class="sc-row"><label>Exit at</label><input id="sce_x_${s.id}" type="time" step="1" value="${(s.exit || {}).at || ''}">
            ${h ? rulesOf(h).map(([k, l]) => /_on$/.test(k) ? `<label class="sc-chk"><input id="sce_${k}_${s.id}" type="checkbox" ${(h[k] ?? true) ? 'checked' : ''}> ${l}</label>`
                : `<label>${l}</label><input id="sce_${k}_${s.id}" type="number" step="any" value="${h[k] ?? ''}" style="width:70px">`).join('') : ''}
            <button class="sc-sim" type="button" onclick="scEditSave('${s.id}')">💾 Save</button><span id="sce_m_${s.id}" class="text-xs"></span></div>
            <div class="text-xs text-gray-500">${s.status === 'open' ? 'Running — the strikes stay as they are; the new exit time and rules apply from the next second.' : 'Positions harvest — exit time and rules can be changed.'}</div>`;
        box.classList.remove('hidden');
    }
    window.scEditSave = async id => {
        const s = (S.items || []).find(x => x.id === id); if (!s) return;
        const body = { id, exit_at: $('sce_x_' + id).value || null };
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
    window.repUi = p => { const on = $(p + 'Rep').checked, tb = $(p === 'hv' ? 'hvAt' : 'scAt');
        $(p + 'RepW').classList.toggle('sc-dim', !on);
        const row = p === 'hv' ? $('hvEntryW') : $('scTimeRow'); if (row) row.style.display = on ? 'none' : '';
        if (on && !$(p + 'Times').value.trim()) $(p + 'Times').value = tb.value; };
    const DN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    function repGet(p) {
        if (!$(p + 'Rep') || !$(p + 'Rep').checked) return null;
        const days = [...document.querySelectorAll('.' + p + 'Day:checked')].map(c => +c.value);
        const norm = v => { const q = v.split(':').map(Number); if (q[0] >= 1 && q[0] <= 3) q[0] += 12;   // 1:15–3:30 = afternoon
        return `${String(q[0]).padStart(2, '0')}:${String(q[1] || 0).padStart(2, '0')}` + (q[2] ? `:${String(q[2]).padStart(2, '0')}` : ''); };
        const times = [...new Set($(p + 'Times').value.split(/[,\s]+/).filter(Boolean).map(norm))].sort();
        if (!times.length) times.push(norm($(p === 'hv' ? 'hvAt' : 'scAt').value));
        $(p === 'hv' ? 'hvAt' : 'scAt').value = times[0];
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
            if (row) { S.key = row.dataset.k; S.pmap = {}; pop.remove(); paramsUi(); }
        });
        document.addEventListener('keydown', function esc_(e) { if (e.key === 'Escape') { pop.remove(); document.removeEventListener('keydown', esc_); } });
        document.body.appendChild(pop);
    }

    window.initSchedules = () => {
        render();
        refresh();
        clearInterval(S.timer);
        S.timer = setInterval(() => { if ($('schedulesPage').classList.contains('hidden')) return;     // every second while a run is open, else every 5 s
            S.tk = (S.tk || 0) + 1; if ((S.items || []).some(x => ['open', 'firing', 'closing'].includes(x.status)) || S.tk % 5 === 0) refresh(); }, 1000);
        clearInterval(S.pvTimer);
        S.pvTimer = setInterval(() => { if (!$('schedulesPage').classList.contains('hidden')) preview(); }, 30000);
    };
})();
