// Strategy presets for the Option Chain page: one click loads the legs into the
// basket (buys/hedges first — lower margin) for the index / expiry / lots chosen
// at the top of the page. Nothing is placed until you press Deploy All.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const STEP = { NIFTY: 50, BANKNIFTY: 100, SENSEX: 100, BANKEX: 100 };
    const IDX_TOKEN = { NIFTY: 256265, BANKNIFTY: 260105, SENSEX: 265, BANKEX: 274441 };
    const DEF = { NIFTY: { wing: 200, hedge: 500, in: 50, out: 100 }, BANKNIFTY: { wing: 500, hedge: 800, in: 100, out: 200 }, SENSEX: { wing: 600, hedge: 1500, in: 100, out: 300 }, BANKEX: { wing: 500, hedge: 800, in: 100, out: 200 } };
    const ROUND0 = 500;   // collars default to the next strike divisible by 500 (better liquidity)
    // Stocks: strike gap = the listed spacing around ATM; distances default to 1 / 2 / 4 / 8 strikes; collars round to 5 strikes
    const isStk = () => !STEP[inst()];
    function step() {
        if (STEP[inst()]) return STEP[inst()];
        const d = TS().optionChainData, ks = d && d.rows ? [...new Set(d.rows.map(r => +r.strike))].sort((a, b) => a - b) : [];
        const a = d && d.atm_strike, near = ks.sort((x, y) => Math.abs(x - a) - Math.abs(y - a)).slice(0, 7).sort((x, y) => x - y);
        const gaps = near.slice(1).map((k, i) => +(k - near[i]).toFixed(2)).filter(g => g > 0).sort((x, y) => x - y);
        return gaps.length ? gaps[0] : 1;
    }
    const ROUNDv = () => isStk() ? step() * 5 : ROUND0;
    const defs = () => DEF[inst()] || (st => ({ in: st, out: 2 * st, wing: 4 * st, hedge: 8 * st }))(step());
    const $ = id => document.getElementById(id);
    const uid = () => sessionStorage.getItem('user_id');
    const TS = () => (typeof TradingState !== 'undefined' ? TradingState : {});
    const inst = () => TS().instrument || 'NIFTY';
    const post = (path, body) => fetch(`${API}/api/simulate/${path}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() }, body: JSON.stringify(body) }).then(r => r.json());

    // ── Strategy pool (ranked). Pick which ones show on the panel via "Strategy pool". ──
    // Leg: [side, type, strike, lots ×, expiry tag]  ·  tags: (none) selected expiry, 'm' monthly, 'n' next expiry,
    //       'near'/'next' futures.  p.in / p.out = butterfly ITM / OTM distances.
    const STRATS = {
        spread_pair: { name: 'Bull Put + Bear Call Spread', dir: 'flat', cat: 'Vertical spreads', tag: 'credit · capped loss · 1:3 hedges',
            sub: 'Both credit spreads in one click: sell ATM call + put, buy as hedges the OTM call and put priced at ~⅓ of the ATM premium (₹100 against ₹300) — profits if the market holds',
            legs: a => [['BUY', 'CE', 'third'], ['BUY', 'PE', 'third'], ['SELL', 'CE', a], ['SELL', 'PE', a]] },
        // options-only versions of Shield + Fly: same payoff at expiry, margin ≈ the premium paid (no future)
        bear_put_ladder: { uses: ['in', 'out'], name: 'Bear Put Ladder', dir: 'down', cat: 'Spreads', tag: 'options only · margin ≈ premium',
            sub: 'Same payoff as Bear Shield + Put Fly without the future: buy ITM put, sell 1 ATM put, buy OTM put — profit grows below the OTM strike, loss capped at the debit',
            legs: (a, p) => [['BUY', 'PE', a + p.in], ['BUY', 'PE', a - p.out], ['SELL', 'PE', a]] },
        bull_call_ladder: { uses: ['in', 'out'], name: 'Bull Call Ladder', dir: 'up', cat: 'Spreads', tag: 'options only · margin ≈ premium',
            sub: 'Same payoff as Bull Shield + Call Fly without the future: buy ITM call, sell 1 ATM call, buy OTM call — profit grows above the OTM strike, loss capped at the debit',
            legs: (a, p) => [['BUY', 'CE', a - p.in], ['BUY', 'CE', a + p.out], ['SELL', 'CE', a]] },
        ladder_pair: { uses: ['in', 'out'], name: 'Bear Put Ladder + Bull Call Ladder', dir: 'move', cat: 'Spreads', tag: 'either way · options only',
            sub: 'Both ladders in one click (no futures): profits on a big move either side, loss capped at the two debits — the options-only version of both Shield + Fly trades together',
            legs: (a, p) => [['BUY', 'PE', a + p.in], ['BUY', 'PE', a - p.out], ['BUY', 'CE', a - p.in], ['BUY', 'CE', a + p.out], ['SELL', 'PE', a], ['SELL', 'CE', a]] },
        call_rocket: { name: 'Call Rocket 1×2 · OTM buy', dir: 'up', cat: 'Ratio spreads', tag: 'breakout · no downside risk', sub: 'Sell 1 ATM call, buy 2 OTM calls at ~half its premium',
            legs: a => [['BUY', 'CE', 'half', 2], ['SELL', 'CE', a]] },
        put_rocket: { name: 'Put Rocket 1×2 · OTM buy', dir: 'down', cat: 'Ratio spreads', tag: 'crash · no upside risk', sub: 'Sell 1 ATM put, buy 2 OTM puts at ~half its premium',
            legs: a => [['BUY', 'PE', 'half', 2], ['SELL', 'PE', a]] },
        rocket_pair: { name: 'Call + Put Rocket · OTM buy', dir: 'move', cat: 'Ratio spreads', tag: 'either way · options only',
            sub: 'Both OTM-buy rockets in one click: sell 1 ATM call + 1 ATM put, buy 2 OTM calls + 2 OTM puts at ~half the ATM premium each',
            legs: a => [['BUY', 'CE', 'half', 2], ['BUY', 'PE', 'half', 2], ['SELL', 'CE', a], ['SELL', 'PE', a]] },
        call_rocket_itm: { name: 'Call Rocket 2×1 · ITM sell', dir: 'up', cat: 'Ratio spreads', tag: 'breakout · ATM buy',
            sub: 'Buy 2 ATM calls, sell 1 ITM call priced at ~2× the ATM premium (it pays for both)',
            legs: a => [['BUY', 'CE', a, 2], ['SELL', 'CE', 'double']] },
        put_rocket_itm: { name: 'Put Rocket 2×1 · ITM sell', dir: 'down', cat: 'Ratio spreads', tag: 'crash · ATM buy',
            sub: 'Buy 2 ATM puts, sell 1 ITM put priced at ~2× the ATM premium (it pays for both)',
            legs: a => [['BUY', 'PE', a, 2], ['SELL', 'PE', 'double']] },
        rocket_pair_itm: { name: 'Call + Put Rocket · ITM sell', dir: 'move', cat: 'Ratio spreads', tag: 'either way · ATM buy',
            sub: 'Both ITM-sell rockets in one click: buy 2 ATM calls + 2 ATM puts, sell 1 ITM call + 1 ITM put at ~2× the ATM premium each',
            legs: a => [['BUY', 'CE', a, 2], ['BUY', 'PE', a, 2], ['SELL', 'CE', 'double'], ['SELL', 'PE', 'double']] },
        bear_shield_bwb: { uses: ['in', 'out'], name: 'Bear Shield + Put Fly', dir: 'down', cat: 'Futures', tag: '⚠️ involves a future · expensive (≈ ₹1.4 L margin)',
            sub: 'INVOLVES A FUTURE — margin is far higher. Bear Shield (sell future + buy ATM call) plus a put fly: sell 2 ATM puts, buy 1 ITM + 1 OTM put. Same expiry payoff as Bear Put Ladder, which needs only the premium',
            legs: (a, p) => [['BUY', 'CE', a], ['BUY', 'PE', a + p.in], ['BUY', 'PE', a - p.out], ['SELL', 'FUT'], ['SELL', 'PE', a, 2]] },
        bull_shield_bwb: { uses: ['in', 'out'], name: 'Bull Shield + Call Fly', dir: 'up', cat: 'Futures', tag: '⚠️ involves a future · expensive (≈ ₹1.5 L margin)',
            sub: 'INVOLVES A FUTURE — margin is far higher. Bull Shield (buy future + buy ATM put) plus a call fly: sell 2 ATM calls, buy 1 ITM + 1 OTM call. Same expiry payoff as Bull Call Ladder, which needs only the premium',
            legs: (a, p) => [['BUY', 'PE', a], ['BUY', 'CE', a - p.in], ['BUY', 'CE', a + p.out], ['BUY', 'FUT'], ['SELL', 'CE', a, 2]] },
        put_bwb: { uses: ['in', 'out'], name: 'Put Fly', dir: 'flat', cat: 'Butterflies', tag: 'broken-wing · pin near ATM',
            sub: 'Sell 2 ATM puts, buy 1 ITM put (ATM + ITM) and 1 OTM put (ATM − OTM)',
            legs: (a, p) => [['BUY', 'PE', a + p.in], ['BUY', 'PE', a - p.out], ['SELL', 'PE', a, 2]] },
        call_bwb: { uses: ['in', 'out'], name: 'Call Fly', dir: 'flat', cat: 'Butterflies', tag: 'broken-wing · pin near ATM',
            sub: 'Sell 2 ATM calls, buy 1 ITM call (ATM − ITM) and 1 OTM call (ATM + OTM)',
            legs: (a, p) => [['BUY', 'CE', a - p.in], ['BUY', 'CE', a + p.out], ['SELL', 'CE', a, 2]] },
        straddle_calendar: { name: 'Straddle Future Spread', dir: 'move', cat: 'Futures', tag: 'either way · futures spread', sub: 'Buy ATM CE + PE, buy current-month future, sell next-month future',
            legs: a => [['BUY', 'CE', a], ['BUY', 'PE', a], ['BUY', 'FUT', null, 1, 'near'], ['SELL', 'FUT', null, 1, 'next']] },
        bull_collar: { name: 'Bull Collar', dir: 'up', cat: 'Futures', tag: 'cost-funded', sub: 'Buy future + ATM put, sell a monthly OTM call (round 500 strike) to fund the put',
            legs: (a, p) => [['BUY', 'PE', a], ['BUY', 'FUT'], ['SELL', 'CE', p.sk, 1, 'm']] },
        bear_collar: { name: 'Bear Collar', dir: 'down', cat: 'Futures', tag: 'cost-funded', sub: 'Sell future + buy ATM call, sell a monthly OTM put (round 500 strike) to fund the call',
            legs: (a, p) => [['BUY', 'CE', a], ['SELL', 'FUT'], ['SELL', 'PE', p.sk, 1, 'm']] },
        bull_shield: { name: 'Bull Shield', dir: 'up', cat: 'Futures', tag: 'capped loss', sub: 'Buy future + buy ATM put (synthetic long call)',
            legs: a => [['BUY', 'PE', a], ['BUY', 'FUT']] },
        bear_shield: { name: 'Bear Shield', dir: 'down', cat: 'Futures', tag: 'capped loss', sub: 'Sell future + buy ATM call (synthetic long put)',
            legs: a => [['BUY', 'CE', a], ['SELL', 'FUT']] },
        bull_shield_2x: { name: 'Bull Shield 2×', dir: 'up', cat: 'Futures', tag: 'capped loss · extra put', sub: 'Buy future + buy 2 ATM puts — the second put profits on a fall too',
            legs: a => [['BUY', 'PE', a, 2], ['BUY', 'FUT']] },
        bear_shield_2x: { name: 'Bear Shield 2×', dir: 'down', cat: 'Futures', tag: 'capped loss · extra call', sub: 'Sell future + buy 2 ATM calls — the second call profits on a rise too',
            legs: a => [['BUY', 'CE', a, 2], ['SELL', 'FUT']] },
        short_straddle: { uses: ['hedge'], name: 'Short Straddle', dir: 'flat', cat: 'Premium selling', tag: 'hedged · a.k.a. iron fly', sub: 'Sell ATM CE + PE, buy hedges beyond',
            legs: (a, p) => [['BUY', 'CE', a + p.hedge], ['BUY', 'PE', a - p.hedge], ['SELL', 'CE', a], ['SELL', 'PE', a]] },
        short_strangle: { uses: ['wing', 'hedge'], name: 'Short Strangle', dir: 'flat', cat: 'Premium selling', tag: 'hedged · a.k.a. iron condor', sub: 'Sell OTM CE + PE, buy hedges further out',
            legs: (a, p) => [['BUY', 'CE', a + p.wing + p.hedge], ['BUY', 'PE', a - p.wing - p.hedge], ['SELL', 'CE', a + p.wing], ['SELL', 'PE', a - p.wing]] },
        bull_put: { name: 'Bull Put Spread', dir: 'up', cat: 'Vertical spreads', tag: 'credit · capped loss · 1:3 hedge', sub: 'Sell ATM put, buy as hedge the lower put priced at ~⅓ of its premium — profits if the market holds or rises',
            legs: a => [['BUY', 'PE', 'third'], ['SELL', 'PE', a]] },
        bear_call: { name: 'Bear Call Spread', dir: 'down', cat: 'Vertical spreads', tag: 'credit · capped loss · 1:3 hedge', sub: 'Sell ATM call, buy as hedge the higher call priced at ~⅓ of its premium — profits if the market holds or falls',
            legs: a => [['BUY', 'CE', 'third'], ['SELL', 'CE', a]] },
        bull_call: { uses: ['hedge'], name: 'Bull Call Spread', dir: 'up', cat: 'Vertical spreads', tag: 'debit · capped both ways', sub: 'Buy ATM call, sell a higher call to cut the cost',
            legs: (a, p) => [['BUY', 'CE', a], ['SELL', 'CE', a + p.hedge]] },
        bear_put: { uses: ['hedge'], name: 'Bear Put Spread', dir: 'down', cat: 'Vertical spreads', tag: 'debit · capped both ways', sub: 'Buy ATM put, sell a lower put to cut the cost',
            legs: (a, p) => [['BUY', 'PE', a], ['SELL', 'PE', a - p.hedge]] },
        call_ratio: { uses: ['wing'], name: 'Call Ratio Spread 1×2', dir: 'flat', cat: 'Ratio spreads', tag: 'mild up · risk above', sub: 'Buy 1 ATM call, sell 2 OTM calls (wing) — open risk on a sharp rally',
            legs: (a, p) => [['BUY', 'CE', a], ['SELL', 'CE', a + p.wing, 2]] },
        put_ratio: { uses: ['wing'], name: 'Put Ratio Spread 1×2', dir: 'flat', cat: 'Ratio spreads', tag: 'mild down · risk below', sub: 'Buy 1 ATM put, sell 2 OTM puts (wing) — open risk on a sharp fall',
            legs: (a, p) => [['BUY', 'PE', a], ['SELL', 'PE', a - p.wing, 2]] },
        call_fly: { uses: ['wing'], name: 'Long Call Butterfly', dir: 'flat', cat: 'Butterflies', tag: 'cheap · pin at ATM', sub: 'Buy call ATM − wing, sell 2 ATM calls, buy call ATM + wing',
            legs: (a, p) => [['BUY', 'CE', a - p.wing], ['BUY', 'CE', a + p.wing], ['SELL', 'CE', a, 2]] },
        put_fly: { uses: ['wing'], name: 'Long Put Butterfly', dir: 'flat', cat: 'Butterflies', tag: 'cheap · pin at ATM', sub: 'Buy put ATM + wing, sell 2 ATM puts, buy put ATM − wing',
            legs: (a, p) => [['BUY', 'PE', a + p.wing], ['BUY', 'PE', a - p.wing], ['SELL', 'PE', a, 2]] },
        jade_lizard: { uses: ['wing', 'hedge'], name: 'Jade Lizard', dir: 'up', cat: 'Premium selling', tag: 'no upside risk if credit > call width', sub: 'Sell OTM put, sell OTM call, buy a call further out',
            legs: (a, p) => [['BUY', 'CE', a + p.wing + p.hedge], ['SELL', 'PE', a - p.wing], ['SELL', 'CE', a + p.wing]] },
        reverse_jade: { uses: ['wing', 'hedge'], name: 'Reverse Jade Lizard', dir: 'down', cat: 'Premium selling', tag: 'no downside risk if credit > put width', sub: 'Sell OTM call, sell OTM put, buy a put further out',
            legs: (a, p) => [['BUY', 'PE', a - p.wing - p.hedge], ['SELL', 'CE', a + p.wing], ['SELL', 'PE', a - p.wing]] },
        calendar_straddle: { name: 'Calendar Straddle', dir: 'flat', cat: 'Calendars', tag: 'theta · near expiry decays faster', sub: 'Sell ATM CE + PE on the selected expiry, buy ATM CE + PE on the next expiry',
            legs: a => [['BUY', 'CE', a, 1, 'n'], ['BUY', 'PE', a, 1, 'n'], ['SELL', 'CE', a], ['SELL', 'PE', a]] },
        call_calendar: { name: 'Call Calendar', dir: 'flat', cat: 'Calendars', tag: 'theta · mild up bias', sub: 'Sell ATM call on the selected expiry, buy ATM call on the next expiry',
            legs: a => [['BUY', 'CE', a, 1, 'n'], ['SELL', 'CE', a]] },
        put_calendar: { name: 'Put Calendar', dir: 'flat', cat: 'Calendars', tag: 'theta · mild down bias', sub: 'Sell ATM put on the selected expiry, buy ATM put on the next expiry',
            legs: a => [['BUY', 'PE', a, 1, 'n'], ['SELL', 'PE', a]] },
        synth_long: { name: 'Synthetic Long', dir: 'up', cat: 'Directional', tag: 'behaves like a long future', sub: 'Buy ATM call, sell ATM put',
            legs: a => [['BUY', 'CE', a], ['SELL', 'PE', a]] },
        synth_short: { name: 'Synthetic Short', dir: 'down', cat: 'Directional', tag: 'behaves like a short future', sub: 'Buy ATM put, sell ATM call',
            legs: a => [['BUY', 'PE', a], ['SELL', 'CE', a]] },
        long_straddle: { name: 'Long Straddle', dir: 'move', cat: 'Directional', tag: 'either way', sub: 'Buy ATM CE + PE',
            legs: a => [['BUY', 'CE', a], ['BUY', 'PE', a]] },
        long_strangle: { uses: ['wing'], name: 'Long Strangle', dir: 'move', cat: 'Directional', tag: 'either way', sub: 'Buy OTM CE + PE',
            legs: (a, p) => [['BUY', 'CE', a + p.wing], ['BUY', 'PE', a - p.wing]] },
    };
    // What the panel shows (kept in this browser until you change it)
    const PANEL_KEY = 'bvr_strat_panel';
    const DEFAULT_PANEL = ['spread_pair', 'ladder_pair', 'bear_put_ladder', 'bull_call_ladder', 'call_rocket', 'put_rocket', 'rocket_pair', 'call_rocket_itm', 'put_rocket_itm', 'rocket_pair_itm', 'straddle_calendar', 'bull_collar', 'bear_collar', 'bull_shield', 'bear_shield',
        'short_straddle', 'short_strangle', 'bull_put', 'bear_call'];
    function panel() {
        try { const v = JSON.parse(localStorage.getItem(PANEL_KEY));
            if (Array.isArray(v)) {
                if (localStorage.getItem('bvr_rockets_pinned') && !localStorage.getItem('bvr_rockets2_pinned')) {   // add the ITM-sell rockets after the others
                    localStorage.setItem('bvr_rockets2_pinned', '1');
                    const R2 = ['call_rocket_itm', 'put_rocket_itm', 'rocket_pair_itm'], rest = v.filter(k => !R2.includes(k));
                    const at = Math.max(...['call_rocket', 'put_rocket', 'rocket_pair', 'ladder_pair'].map(k => rest.indexOf(k))) + 1;
                    const nv = rest.slice(0, at).concat(R2, rest.slice(at));
                    localStorage.setItem(PANEL_KEY, JSON.stringify(nv)); savePref('strat_panel', nv); return nv.filter(k => STRATS[k]);
                }
                if (!localStorage.getItem('bvr_rockets_pinned')) {     // one time: rockets right after the ladders
                    localStorage.setItem('bvr_rockets_pinned', '1');
                    localStorage.setItem('bvr_rockets2_pinned', '1');
                    const R = ['call_rocket', 'put_rocket', 'rocket_pair', 'call_rocket_itm', 'put_rocket_itm', 'rocket_pair_itm'], rest = v.filter(k => !R.includes(k));
                    const at = Math.max(...['ladder_pair', 'bear_put_ladder', 'bull_call_ladder'].map(k => rest.indexOf(k))) + 1;
                    const nv = rest.slice(0, at).concat(R, rest.slice(at));
                    localStorage.setItem(PANEL_KEY, JSON.stringify(nv)); savePref('strat_panel', nv); return nv.filter(k => STRATS[k]);
                }
                if (!localStorage.getItem('bvr_ladders_pinned')) {      // one time: put the new options-only ladders on the panel
                    localStorage.setItem('bvr_ladders_pinned', '1');
                    const add = ['ladder_pair', 'bear_put_ladder', 'bull_call_ladder'].filter(k => !v.includes(k));
                    if (add.length) { const nv = add.concat(v); localStorage.setItem(PANEL_KEY, JSON.stringify(nv)); savePref('strat_panel', nv); return nv.filter(k => STRATS[k]); }
                }
                return v.filter(k => STRATS[k]);
            } } catch (e) { /* */ }
        return DEFAULT_PANEL.slice();
    }
    function setPanel(list) { try { localStorage.setItem(PANEL_KEY, JSON.stringify(list)); } catch (e) { /* */ } savePref('strat_panel', list); render(); }

    // ── Server sync: the panel and the distances follow you across devices ──
    function savePref(key, value) {
        if (!uid()) return;
        fetch(`${API}/api/prefs`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() },
            body: JSON.stringify({ key, value }) }).catch(() => {});
    }
    function allParams() {
        const out = {};
        try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
            if (k && k.startsWith('bvr_strat2_')) out[k] = JSON.parse(localStorage.getItem(k)); } } catch (e) { /* */ }
        return out;
    }
    let _synced = false;
    async function syncPrefs() {
        if (_synced || !uid()) return;
        try {
            const d = await fetch(`${API}/api/prefs`, { headers: { 'X-User-ID': uid() } }).then(r => r.json());
            if (!d.success) return;
            _synced = true;
            const p = d.prefs || {};
            if (Array.isArray(p.strat_panel)) localStorage.setItem(PANEL_KEY, JSON.stringify(p.strat_panel));
            else { let local = null; try { local = JSON.parse(localStorage.getItem(PANEL_KEY)); } catch (e) { /* */ }
                   if (Array.isArray(local)) savePref('strat_panel', local); }   // first device: upload what it has
            if (p.strat_params && typeof p.strat_params === 'object')
                Object.entries(p.strat_params).forEach(([k, v]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* */ } });
            else if (Object.keys(allParams()).length) savePref('strat_params', allParams());
            render();
        } catch (e) { /* offline: keep local */ }
    }
    const DIR = { up: '▲ Bullish', down: '▼ Bearish', flat: '◆ Neutral', move: '⇕ Big move' };

    // Distances are kept per strategy and per index (e.g. collar wing ≠ strangle wing)
    const LBL = { wing: () => 'Wings ±', hedge: () => 'Hedge +', sk: () => 'Sell strike', in: () => 'ITM', out: () => 'OTM', rbuy: () => 'Buy OTM', rsell: () => 'Sell ITM' };
    const SK = {};   // collar sell strike for this session (per index) — defaults to the next round-500 strike above ATM
    function params(k) {
        let p = {};
        try { p = JSON.parse(localStorage.getItem(`bvr_strat2_${inst()}_${k}`) || '{}'); } catch (e) { /* */ }
        const a = atm() || 0;
        // collars: nearest round-500 strike on the OTM side, at least half a round (250) away
        const ROUND = ROUNDv(); const sk = k === 'bear_collar' ? Math.floor((a - ROUND / 2) / ROUND) * ROUND : Math.ceil((a + ROUND / 2) / ROUND) * ROUND;
        const D = defs();
        return { wing: +p.wing || D.wing, hedge: +p.hedge || D.hedge, in: +p.in || D.in, out: +p.out || D.out, sk,
                 rbuy: p.rbuy != null ? +p.rbuy : 0, rsell: p.rsell != null ? +p.rsell : D.in * 4 };
    }
    function saveParam(k, field, v) {
        if (field === 'sk') { SK[`${inst()}_${k}`] = Math.round((+v || 0) / step()) * step() || 0; render(); return; }
        const p = params(k);
        p[field] = ['rbuy', 'rsell'].includes(field) ? Math.round((+v || 0) / step()) * step()      // rockets: 0 = ATM, negative = the other side
            : Math.max(step(), Math.round((+v || 0) / step()) * step());
        try { localStorage.setItem(`bvr_strat2_${inst()}_${k}`, JSON.stringify(p)); } catch (e) { /* */ }
        savePref('strat_params', allParams());
        render();
    }
    function spot() { const d = TS().optionChainData; return d && ((TS().ltpMap || {})[IDX_TOKEN[inst()] || d.spot_token] || d.spot); }
    // ATM = strike where CE and PE premiums are closest (server checks ±3 strikes); nearest strike until it answers
    const BAL = { key: '', atm: null, at: 0, busy: false };
    function atm() {
        const s = spot(), d = TS().optionChainData;
        if (!s) return null;
        if (isStk()) return d && d.atm_strike;          // stocks: nearest listed strike (no balanced-ATM check yet)
        const key = `${inst()}|${d && d.expiry}`;
        if (d && d.expiry && !BAL.busy && (BAL.key !== key || Date.now() - BAL.at > 20000)) {
            BAL.busy = true;
            fetch(`${API}/api/lab/atm`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': uid() },
                body: JSON.stringify({ index: inst(), expiry: d.expiry }) }).then(r => r.json())
                .then(j => { if (j.success) { const changed = BAL.atm !== j.atm || BAL.key !== key; Object.assign(BAL, { key, atm: j.atm, at: Date.now() }); if (changed) render(); } })
                .catch(() => {}).finally(() => { BAL.busy = false; });
        }
        return BAL.key === key && BAL.atm ? BAL.atm : Math.round(s / step()) * step();
    }
    const futs = () => ((TS().futuresPanelData || {}).futures || []);
    const nearFut = () => futs()[0];

    function preview(k) {
        const a = atm();
        if (!a) return '';
        return STRATS[k].legs(a, params(k)).map(([t, ty, k2, x, e]) => {
            const what = ty === 'FUT' ? (e === 'next' ? 'FUT (next)' : e === 'near' ? 'FUT (curr)' : 'FUT') : `${k2 === 'half' ? '½-prem' : k2 === 'third' ? '⅓-prem' : k2 === 'double' ? '2×-prem ITM' : k2} ${ty}${e === 'm' ? ' (M)' : e === 'n' ? ' (next)' : ''}`;
            return `<span class="${t === 'BUY' ? 'st-b' : 'st-s'}">${(x || 1) > 1 ? x + '× ' : ''}${t === 'BUY' ? 'B' : 'S'} ${what}</span>`;
        }).join('');
    }

    function render() {
        const box = $('tp-strategies-body');
        if (!box) return;
        if (!_synced) syncPrefs();
        if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;   // don't wipe while typing
        const keepMsg = ($('stMsg') || {}).innerHTML || '';
        const i = inst(), d = TS().optionChainData;
        box.innerHTML = `
            <div class="st-top">
                <div class="st-ctx">${i} · expiry <b>${(d && d.expiry) || '—'}</b> · ${TS().lots || 1} lot(s) · ATM <b>${atm() || '—'}</b> <span style="opacity:.6">${isStk() ? '(nearest strike · gap ' + step() + ')' : '<span title="Strike where CE and PE premiums are closest">(balanced)</span>'}</span></div>
                <button class="st-mbtn st-poolbtn" onclick="stPool()">☰ Strategy pool</button>
                <div id="stMsg" class="st-msg">${keepMsg}</div>
            </div>
            <div class="st-list">${panel().length ? panel().map(k => [k, STRATS[k]]).map(([k, s]) => `
                <div class="st-card st-${s.dir}" role="button" tabindex="0" onclick="stLoad('${k}')" onkeydown="if(event.key==='Enter')stLoad('${k}')">
                    <div class="st-head"><span class="st-name">${s.name}</span><span class="st-dir st-dir-${s.dir}">${DIR[s.dir]}</span>
                        <button class="st-rm" title="Remove from panel (stays in the pool)" onclick="event.stopPropagation();stUnpin('${k}')">✕</button></div>
                    <div class="st-tagrow"><span class="st-tag">${s.tag}</span>
                    ${(s.uses || []).length ? `<span class="st-opts" onclick="event.stopPropagation()">${s.uses.map(f =>
                        `<label>${LBL[f](k)}<input type="number" step="${step()}" ${['rbuy', 'rsell'].includes(f) ? '' : `min="${step()}"`} value="${params(k)[f]}"
                            onchange="stSetParam('${k}','${f}',this.value)"></label>`).join('')}</span>` : ''}</div>
                    <div class="st-sub">${s.sub}</div>
                    <div class="st-legs">${preview(k)}</div>
                </div>`).join('') : `<div class="st-empty">No strategies on the panel. Open <b>Strategy pool</b> to add some.</div>`}</div>`;
    }

    async function chainFor(expiry) {
        const ch = await post('strikes', { instrument: inst(), expiry });
        if (!ch.success) throw new Error(ch.error);
        if (expiry && ch.expiry !== expiry) throw new Error(`no ${inst()} options for expiry ${expiry}`);
        return ch;
    }
    function pick(ch, k, ty) {   // nearest listed strike
        const ks = ch.strikes.filter(s => ch.symbols[`${s}${ty}`]);
        const best = ks.reduce((b, s) => Math.abs(s - k) < Math.abs(b - k) ? s : b, ks[0]);
        const sym = ch.symbols[`${best}${ty}`];
        return { strike: best, symbol: sym, token: ch.tokens ? ch.tokens[sym] : undefined };
    }

    async function load(key, how) {
        const msg = t => { const m = $('stMsg'); if (m) m.textContent = t; };
        const d = TS().optionChainData;
        if (!d || !d.expiry) { msg('Option chain not loaded yet'); return; }
        const S = STRATS[key], a = atm(), lots = TS().lots || 1, BM = window.BasketManager;
        const spec = S.legs(a, params(key));
        if (BM.getCount() && !how) {   // basket has legs: ask whether to combine or start over
            document.getElementById('stPop')?.remove();
            const pop = document.createElement('div');
            pop.id = 'stPop'; pop.className = 'st-pop';
            const close = () => pop.remove();
            pop.innerHTML = `<div class="st-pop-box" role="dialog">
                <div class="st-pop-h">${S.name}</div>
                <div class="st-pop-t">The basket already has ${BM.getCount()} leg(s)${(() => { try { const l = sessionStorage.getItem('bvr_basket_strategy'); return l ? ` (${l})` : ''; } catch (e) { return ''; } })()}.</div>
                <div class="st-pop-b">
                    <button class="st-mbtn st-pri" data-h="add">Add to basket</button>
                    <button class="st-mbtn" data-h="replace">Replace</button>
                    <button class="st-mbtn st-mx" data-h="">Cancel</button>
                </div></div>`;
            pop.addEventListener('click', e => {
                const b = e.target.closest('button');
                if (e.target === pop || (b && !b.dataset.h)) return close();
                if (b) { close(); load(key, b.dataset.h); }
            });
            document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
            document.body.appendChild(pop);
            return;
        }
        msg(`Loading ${S.name}…`);
        try {
            const fut = nearFut();
            if (spec.some(l => l[1] === 'FUT') && !fut) throw new Error('futures not loaded yet');
            const chW = await chainFor(d.expiry);
            const chM = spec.some(l => l[4] === 'm') ? await chainFor(fut.expiry) : null;
            let chN = null;
            if (spec.some(l => l[4] === 'n')) {
                const nx = (chW.expiries || []).find(x => x > d.expiry);
                if (!nx) throw new Error('no next expiry listed');
                chN = await chainFor(nx);
            }
            const out = [];
            for (const [txn, ty, k, mult, e] of spec) {
                if (ty === 'FUT') {
                    const f = e === 'next' ? futs()[1] : fut;
                    if (!f) throw new Error('next-month future not available');
                    out.push({ txn, symbol: f.symbol, token: f.token, strike: null, lots, ltp: f.ltp }); continue;
                }
                const ch = e === 'm' ? chM : e === 'n' ? chN : chW;
                if (k === 'half' || k === 'third' || k === 'double') {
                    // ratio leg: half = OTM strike at ~½ the ATM premium · double = ITM strike at ~2× the ATM premium
                    const atmLeg = pick(ch, a, ty), so = (ty === 'CE') === (k !== 'double'), fct = k === 'half' ? 0.5 : k === 'third' ? 1 / 3 : 2;
                    const otm = ch.strikes.filter(s => (so ? s > a : s < a) && ch.symbols[`${s}${ty}`])
                        .sort((x, y) => Math.abs(x - a) - Math.abs(y - a)).slice(0, 40);
                    const q = await post('quote', { symbols: [atmLeg.symbol, ...otm.map(s => ch.symbols[`${s}${ty}`])] });
                    const atmPx = (q.legs[atmLeg.symbol] || {}).ltp;
                    if (!atmPx) throw new Error('no ATM price');
                    const best = otm.map(s => ({ s, px: (q.legs[ch.symbols[`${s}${ty}`]] || {}).ltp }))
                        .filter(o => o.px > 0).reduce((b, o) => !b || Math.abs(o.px - atmPx * fct) < Math.abs(b.px - atmPx * fct) ? o : b, null);
                    if (!best) throw new Error(`no ${k === 'double' ? 'ITM' : 'OTM'} prices`);
                    out.push({ txn, ...pick(ch, best.s, ty), lots: lots * (mult || 1), ltp: best.px });
                    continue;
                }
                out.push({ txn, ...pick(ch, k, ty), lots: lots * (mult || 1) });
            }
            const need = out.filter(o => o.ltp == null).map(o => o.symbol);
            if (need.length) {
                const q = await post('quote', { symbols: need });
                out.forEach(o => { if (o.ltp == null && q.legs && q.legs[o.symbol]) o.ltp = q.legs[o.symbol].ltp; });
            }
            const wave = o => /FUT$/.test(o.symbol) ? 1 : o.txn === 'BUY' ? 0 : 2;
            out.sort((x, y) => wave(x) - wave(y));   // option buys → futures → option sells (margin benefit)
            const prod = (document.querySelector('#tp-bulk-product button.active') || {}).dataset?.product || 'NRML';
            const adding = how === 'add' && BM.getCount();
            let label = S.name;
            try { const prev = sessionStorage.getItem('bvr_basket_strategy'); if (adding) label = (prev || 'Custom') + ' + ' + S.name; } catch (e) { /* */ }
            if (!adding) BM.clearBasket();
            try { sessionStorage.setItem('bvr_basket_strategy', label);
                  const pd = sessionStorage.getItem('bvr_basket_dir');      // mixing two directions = a big-move basket
                  sessionStorage.setItem('bvr_basket_dir', adding && pd && pd !== S.dir ? 'move' : S.dir); } catch (e) { /* */ }
            out.forEach(o => {
                const ex = adding && BM.getOrders().find(x => x.tradingsymbol === o.symbol && x.transaction_type === o.txn);
                if (ex) o.lots += +ex.lots || 0;   // same leg already there → add lots
            });
            out.forEach(o => BM.addOrder({
                exchange: window.segOf(o.symbol), tradingsymbol: o.symbol, transaction_type: o.txn, lots: o.lots, product: prod,
                order_type: 'MARKET', variety: 'regular', market_protection: -1,
                token: o.token, strike: o.strike ?? undefined, last_price: o.ltp,
            }));
            if (adding && BM.move) [...out].reverse().filter(o => o.txn === 'BUY').forEach(o => BM.move(o.symbol, 'BUY', 'top'));   // buys stay first
            if (typeof renderBasket === 'function') renderBasket();
            if (typeof _collectTokens === 'function') _collectTokens();
            if (typeof updateBasketCountDisplay === 'function') updateBasketCountDisplay();
            msg(`${S.name} ${adding ? 'added' : 'loaded'} — ${out.length} legs, buys first. Adjust in the basket, then Deploy.`);
        } catch (e) { msg(`Could not load ${S.name}: ${e.message}`); }
    }

    function pool() {
        document.getElementById('stPoolPop')?.remove();
        const pop = document.createElement('div');
        pop.id = 'stPoolPop'; pop.className = 'st-pop';
        let tab = 'down';   // phones show one column at a time; the headings act as tabs
        const draw = () => {
            const on = new Set(panel());
            // your order: spreads, then ladders, then rockets — each row bearish · both · bullish
            const TOP = ['spread_pair', 'bear_call', 'bull_put', 'ladder_pair', 'bear_put_ladder', 'bull_call_ladder',
                'rocket_pair', 'put_rocket', 'call_rocket', 'rocket_pair_itm', 'put_rocket_itm', 'call_rocket_itm'];
            const keys = [...TOP.filter(k => STRATS[k]), ...Object.keys(STRATS).filter(k => !TOP.includes(k))];
            const all = keys.map((k, i) => ({ k, st: STRATS[k], rank: i + 1 }));
            const col = (title, cls, dirs, tab) => `<div class="st-pcol" data-col="${tab}"><div class="st-pcol-h ${cls}" data-tab="${tab}">${title}</div>${all.filter(x => dirs.includes(x.st.dir)).map(({ k, st, rank }) => `
                    <div class="st-prow st-${st.dir}">
                        <div class="st-prow-top">
                            <span class="st-rank">#${rank}</span>
                            <span class="st-pname">${st.name}</span>
                            ${st.dir === 'move' ? '<span class="st-dir st-dir-move">⇕ Big move</span>' : ''}
                            <button class="st-mbtn ${on.has(k) ? '' : 'st-pri'}" data-k="${k}">${on.has(k) ? '✓ On panel' : '+ Add'}</button>
                        </div>
                        <div class="st-tag">${st.tag} · ${st.cat}</div>
                        <div class="st-sub">${st.sub}</div>
                        <div class="st-legs">${preview(k)}</div>
                    </div>`).join('')}</div>`;
            pop.innerHTML = `<div class="st-pool" role="dialog">
                <div class="st-pool-h"><b>Strategy pool</b><span>${all.length} strategies, ranked · ${on.size} on the panel</span>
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
            if (b && b.dataset.k) {
                const list = panel(), k = b.dataset.k;
                setPanel(list.includes(k) ? list.filter(x => x !== k) : [...list, k]);
                draw();
            }
        });
        document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { pop.remove(); document.removeEventListener('keydown', esc); } });
        document.body.appendChild(pop);
    }
    window.stPool = pool;
    window.stUnpin = k => setPanel(panel().filter(x => x !== k));
    window.STRAT_POOL = STRATS;   // shared with the Schedules page
    window.stLoad = load;
    window.stSetParam = saveParam;
    window.renderStrategies = render;
})();
