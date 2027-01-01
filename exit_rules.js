// 🚪 One Exit panel for every place that watches legs: Schedules → Strategy, Basket → 🎯 Deploy with rules,
// Manage Positions → 🎯 Exit rules. Same rules, same defaults, same backend (schedules _exit_rules):
//   at time · index outside a range · P&L ≥ / ≤ ₹ · 🔒 profit lock % · 📈 trailing lock % · 🛑 kill switch % · ✂️ sold-leg stop %
// % rules are measured on the capital = the margin Required for those legs (set with ExitRules.setCap).
(function () {
    const $ = id => document.getElementById(id);
    const rs = v => '₹' + Math.round(v).toLocaleString('en-IN');
    const CAP = {};
    const DEF = { at: '15:29', range: 'breakeven', kill: 1.5 };

    // p = id prefix (ids are p + 'ExAtOn' …) · o.und = index name shown · o.from = 'the entry' | 'now'
    function html(p, o = {}) {
        const und = `<span class="${p}IdxName">${o.und || 'NIFTY'}</span>`;
        return `
            <div class="ex-sec"><div class="ex-sec-h">Basics <span>time · index range</span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExAtOn" checked> At time</label>
                <input id="${p}ExAt" type="time" min="09:15" max="15:29" step="1" value="${DEF.at}"></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExAfOn"> ⏳ After</label><input id="${p}ExAf" type="number" step="5" min="1" max="375" value="30" style="width:80px" disabled><span>min from entry</span>
                <span class="text-xs text-gray-500">(with At time too: whichever comes first · capped at 15:29)</span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExRngOn" checked> If ${und} goes outside</label>
                <select id="${p}ExRng"><option value="points">± points from ${o.from || 'the entry'}</option><option value="breakeven" selected>the breakevens (${o.from === 'now' ? 'from your averages' : 'from actual fills'})</option><option value="custom">my own range</option></select>
                <span id="${p}ExPts" class="hidden"><label>−</label><input id="${p}ExDn" type="number" min="5" step="5" value="100" style="width:80px"><label>/ +</label><input id="${p}ExUp" type="number" min="5" step="5" value="100" style="width:80px"></span>
                <span id="${p}ExCustom" class="hidden"><input id="${p}ExLo" type="number" step="5" placeholder="low" style="width:90px"> –
                    <input id="${p}ExHi" type="number" step="5" placeholder="high" style="width:90px"></span></div>
            </div>
            <div class="ex-sec"><div class="ex-sec-h">Short strategies <span>sold legs</span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExLsOn"> Leg stop: exit a sold leg when its price reaches its fill +</label><input id="${p}ExLs" type="number" step="5" min="5" max="300" value="50" style="width:80px" disabled><span>%</span><label class="sc-chk" title="once one sold leg is stopped, the other sold leg exits if it climbs back to its own fill price"><input type="checkbox" id="${p}ExLbOn" disabled> ⚖️ other leg to breakeven</label></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExStOn"> 🎯 Sold leg target: exit a sold leg when its price falls to its fill −</label><input id="${p}ExSt" type="number" step="5" min="1" max="99" value="50" style="width:80px" disabled><span>%</span><label class="sc-chk" title="once one sold leg hits its target, the other exits if it climbs back to its own fill"><input type="checkbox" id="${p}ExTbOn" disabled> ⚖️ other leg to breakeven</label></div>
            <div class="sc-row"><label class="sc-chk" title="per side: once the CE short is out (stop or target), its CE hedge exits; same for PE"><input type="checkbox" id="${p}ExLhOn"> 🧹 exit a side's hedge when its short is gone <span class="text-xs text-gray-500">(CE short out → CE hedge out · PE likewise · after a stop or a target)</span></label></div>
            </div>
            <div class="ex-sec"><div class="ex-sec-h">Long strategies <span>bought legs</span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExBsOn"> Buy leg stop: exit a bought leg when its price falls to its fill −</label><input id="${p}ExBs" type="number" step="1" min="1" max="99" value="10" style="width:80px" disabled><span>%</span><label class="sc-chk" title="once one bought leg is stopped, the other bought leg exits if it falls back to its own fill price"><input type="checkbox" id="${p}ExBbOn" disabled> ⚖️ other leg to breakeven</label></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExBtOn"> 🎯 Bought leg target: exit a bought leg when it rises to its fill +</label><input id="${p}ExBt" type="number" step="5" min="1" max="1000" value="50" style="width:80px" disabled><span>%</span><label class="sc-chk" title="once one bought leg hits its target, the other bought leg exits if it falls back to its own fill price"><input type="checkbox" id="${p}ExBtbOn" disabled> ⚖️ other leg to breakeven</label></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExBaOn"> ⏱️ Book the better bought leg (in profit or not) after</label><input id="${p}ExBa" type="number" step="5" min="1" max="375" value="10" style="width:80px" disabled><span>min from entry</span></div>
            </div>
            <div class="ex-sec"><div class="ex-sec-h">P&amp;L based <span>whole position</span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExKlOn" checked> Kill switch: exit everything if P&amp;L falls to −</label><input id="${p}ExKl" type="number" step="0.25" min="0.05" value="${DEF.kill}" style="width:80px"><span>% of capital</span>
                <span id="${p}ExKlRs" class="text-xs text-gray-500"></span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExTpOn"> 🎯 P&amp;L target: exit everything if P&amp;L reaches +</label><input id="${p}ExTp" type="number" step="0.25" min="0.05" value="1.5" style="width:80px" disabled><span>% of capital</span>
                <span id="${p}ExTpRs" class="text-xs text-gray-500"></span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExPHiOn"> If P&amp;L is at or above ₹</label><input id="${p}ExPHi" type="number" step="100" value="1000" style="width:100px" disabled>
                <label class="sc-chk"><input type="checkbox" id="${p}ExPLoOn"> at or below ₹</label><input id="${p}ExPLo" type="number" step="100" value="-1000" style="width:100px" disabled></div>
            <div class="sc-row" id="${p}ExLkRow" style="display:none"><label class="sc-chk"><input type="checkbox" id="${p}ExLkOn"> Profit lock: once P&amp;L reaches</label><input id="${p}ExLkA" type="number" step="0.25" min="0" value="1" style="width:80px" disabled><span>%</span>
                <label>exit if it falls back to</label><input id="${p}ExLkF" type="number" step="0.25" value="0.5" style="width:80px" disabled><span>%</span>
                <span id="${p}ExLkRs" class="text-xs text-gray-500"></span></div>
            <div class="sc-row" id="${p}ExTrRow"><label class="sc-chk"><input type="checkbox" id="${p}ExTrOn"> ₹ Trailing lock: once P&amp;L reaches ₹</label><input id="${p}ExTrA" type="number" step="100" value="2000" style="width:90px" disabled>
                <label>lock ₹</label><input id="${p}ExTrL" type="number" step="100" value="1000" style="width:90px" disabled>
                <label>· every further ₹</label><input id="${p}ExTrS" type="number" step="100" min="1" value="500" style="width:90px" disabled><span>raises the lock by that much</span></div>
            <div class="sc-row" id="${p}ExLrRow" style="display:none"><label class="sc-chk"><input type="checkbox" id="${p}ExLrOn"> ₹ Profit lock: once P&amp;L reaches ₹</label><input id="${p}ExLrA" type="number" step="100" value="2000" style="width:90px" disabled><label>exit if it falls back to ₹</label><input id="${p}ExLrF" type="number" step="100" value="1000" style="width:90px" disabled></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExTlOn"> Trailing lock: once P&amp;L reaches</label><input id="${p}ExTlA" type="number" step="0.25" min="0" value="1" style="width:80px" disabled><span>%</span>
                <label>lock</label><input id="${p}ExTlL" type="number" step="0.25" value="0.5" style="width:80px" disabled><span>%</span>
                <label>· every further</label><input id="${p}ExTlS" type="number" step="0.25" min="0.05" value="0.25" style="width:80px" disabled><span>% raises the lock by that much</span>
                <span id="${p}ExTlRs" class="text-xs text-gray-500"></span></div>
            </div>
            <div class="ex-sec"><div class="ex-sec-h">Advanced <span>long straddle / strangle → a locked spread</span></div>
            <div class="sc-row"><label class="sc-chk"><input type="checkbox" id="${p}ExAdOn"> Auto lock when net P&amp;L reaches +</label><input id="${p}ExAdT" type="number" step="0.5" min="0.5" value="6" style="width:70px" disabled><span>% of capital ·</span>
                <select id="${p}ExAdM" disabled><option value="cut">🔒 Cut &amp; lock — cut the loser, sell against the winner (profit locked)</option><option value="bank">🏦 Bank &amp; cap — book the winner, sell against the loser (small capped loss)</option></select></div>
            <div class="sc-row"><label>sells the best worst-case of the next 3 strikes · if the sell can't fill or margin is short, exit once net P&amp;L is back to ₹</label><input id="${p}ExAdB" type="number" step="50" value="200" style="width:90px" disabled>
                <label class="sc-chk"><input type="checkbox" id="${p}ExAdC" disabled> carry the spread overnight (else exits 15:29)</label></div>
            </div>
            <div class="text-xs text-gray-500">P&amp;L = total of ${o.from === 'now' ? 'these positions from your averages' : 'the legs it filled'} · % = of capital, the margin <b>Required</b> for these legs (<span id="${p}ExCap">—</span>)</div>`;
    }

    const NON_PNL = ['ExAtOn', 'ExAfOn', 'ExRngOn', 'ExLsOn', 'ExBsOn', 'ExStOn', 'ExTbOn', 'ExLhOn', 'ExBtOn', 'ExBaOn', 'ExLbOn', 'ExBbOn', 'ExBtbOn'];
    function advLock(p) {          // Advanced on: time / range / leg rules are switched off (the lock decides those); P&L based rules stay
        const on = $(p + 'ExAdOn') && $(p + 'ExAdOn').checked;
        NON_PNL.forEach(k => { const el = $(p + k); if (!el) return; if (on) el.checked = false; el.disabled = !!on; });
    }
    // the ₹ level (and the rest of Advanced) is remembered across refreshes and logins
    const AD_KEY = 'bvr_adv_pref';
    function advPref(p) {
        const ids = ['ExAdB', 'ExAdT', 'ExAdM', 'ExAdC'], el = k => $(p + k); if (!el('ExAdB')) return;
        try { const v = JSON.parse(localStorage.getItem(AD_KEY) || 'null'); if (v) { if (v.be != null) el('ExAdB').value = v.be; if (v.trig) el('ExAdT').value = v.trig; if (v.mode) el('ExAdM').value = v.mode; el('ExAdC').checked = !!v.carry; } } catch (e) { /* */ }
        const save = () => { try { localStorage.setItem(AD_KEY, JSON.stringify({ be: +el('ExAdB').value, trig: +el('ExAdT').value, mode: el('ExAdM').value, carry: el('ExAdC').checked })); } catch (e) { /* */ } };
        ids.forEach(k => { el(k).addEventListener('change', save); el(k).addEventListener('input', save); });
    }
    function ui(p) {
        advLock(p);
        const on = k => $(p + k).checked;
        $(p + 'ExAt').disabled = !on('ExAtOn');
        $(p + 'ExRng').disabled = !on('ExRngOn');
        const v = $(p + 'ExRng').value;
        $(p + 'ExPts').classList.toggle('hidden', !(on('ExRngOn') && v === 'points'));
        $(p + 'ExCustom').classList.toggle('hidden', !(on('ExRngOn') && v === 'custom'));
        $(p + 'ExKl').disabled = !on('ExKlOn'); if ($(p + 'ExBbOn') && !(($(p + 'ExAdOn') || {}).checked)) { $(p + 'ExBbOn').disabled = !on('ExBsOn'); $(p + 'ExBtbOn').disabled = !on('ExBtOn'); } ['ExAdT', 'ExAdM', 'ExAdB', 'ExAdC'].forEach(k => { $(p + k).disabled = !on('ExAdOn'); }); $(p + 'ExAf').disabled = !on('ExAfOn'); $(p + 'ExTp').disabled = !on('ExTpOn');
        if ($(p + 'ExLs')) $(p + 'ExLs').disabled = !on('ExLsOn'); if ($(p + 'ExBs')) $(p + 'ExBs').disabled = !on('ExBsOn'); if ($(p + 'ExSt')) $(p + 'ExSt').disabled = !on('ExStOn'); if ($(p + 'ExBt')) $(p + 'ExBt').disabled = !on('ExBtOn'); if ($(p + 'ExBa')) $(p + 'ExBa').disabled = !on('ExBaOn'); if ($(p + 'ExLbOn')) $(p + 'ExLbOn').disabled = !on('ExLsOn'); if ($(p + 'ExTbOn')) $(p + 'ExTbOn').disabled = !on('ExStOn');
        $(p + 'ExPHi').disabled = !on('ExPHiOn'); $(p + 'ExPLo').disabled = !on('ExPLoOn');
        $(p + 'ExLkA').disabled = $(p + 'ExLkF').disabled = !on('ExLkOn');
        if ($(p + 'ExLrA')) $(p + 'ExLrA').disabled = $(p + 'ExLrF').disabled = !on('ExLrOn');
        ['ExTlA', 'ExTlL', 'ExTlS'].forEach(k => { $(p + k).disabled = !on('ExTlOn'); });
        ['ExTrA', 'ExTrL', 'ExTrS'].forEach(k => { $(p + k).disabled = !on('ExTrOn'); });
        hints(p);
    }
    function hints(p) {
        const c = CAP[p], val = k => +$(p + k).value, has = (...k) => c && k.every(x => $(p + x).value !== '');
        if (!$(p + 'ExCap')) return;
        $(p + 'ExCap').textContent = c ? rs(c) : 'loading…';
        $(p + 'ExKlRs').textContent = $(p + 'ExKlOn').checked && has('ExKl') ? `≈ −${rs(c * val('ExKl') / 100)}` : '';
        $(p + 'ExTpRs').textContent = $(p + 'ExTpOn').checked && has('ExTp') ? `≈ +${rs(c * val('ExTp') / 100)}` : '';
        $(p + 'ExLkRs').textContent = $(p + 'ExLkOn').checked && has('ExLkA', 'ExLkF') ? `≈ ${rs(c * val('ExLkA') / 100)} → ${rs(c * val('ExLkF') / 100)}` : '';
        $(p + 'ExTlRs').textContent = $(p + 'ExTlOn').checked && has('ExTlA', 'ExTlL', 'ExTlS')
            ? `≈ arms ${rs(c * val('ExTlA') / 100)}, locks ${rs(c * val('ExTlL') / 100)}, +${rs(c * val('ExTlS') / 100)} steps` : '';
    }
    function wire(p) {
        const box = $(p + 'ExAtOn').closest('.sc-card, [data-exit]') || document;
        ['ExAtOn', 'ExAfOn', 'ExRngOn', 'ExRng', 'ExKlOn', 'ExTpOn', 'ExLsOn', 'ExBsOn', 'ExStOn', 'ExTbOn', 'ExLhOn', 'ExBtOn', 'ExBaOn', 'ExPHiOn', 'ExPLoOn', 'ExLkOn', 'ExLrOn', 'ExTrOn', 'ExTlOn', 'ExAdOn'].forEach(k => { $(p + k).onchange = () => ui(p); });
        ['ExKl', 'ExTp', 'ExLkA', 'ExLkF', 'ExTlA', 'ExTlL', 'ExTlS'].forEach(k => { $(p + k).oninput = () => hints(p); });
        ui(p); return box;
    }
    function setCap(p, c) { CAP[p] = c > 0 ? c : null; hints(p); }

    // read the ticked rules → the backend's exit object; throws Error(message) on a bad entry
    function get(p) {
        const on = k => $(p + k).checked, v = k => $(p + k).value.trim(), x = {};
        if (on('ExAtOn')) x.at = $(p + 'ExAt').value;
        if (on('ExAfOn')) { const a = Math.round(+v('ExAf')); if (!(a >= 1 && a <= 375)) throw new Error('Exit after: give 1–375 minutes'); x.after = a; }
        if (on('ExRngOn')) {
            x.range = $(p + 'ExRng').value;
            if (x.range === 'points') { x.down = +v('ExDn') || null; x.up = +v('ExUp') || null; if (!x.down && !x.up) throw new Error('Range: give points down and/or up'); }
            if (x.range === 'custom') { x.low = +v('ExLo') || null; x.high = +v('ExHi') || null; if (!x.low && !x.high) throw new Error('Range: give a low and/or a high'); }
        }
        if (['ExPHi', 'ExPLo'].some(k => on(k + 'On') && v(k) === '')) throw new Error('Fill in the P&L amount you ticked (0 is allowed)');
        if (on('ExPHiOn')) x.pnl_hi = +v('ExPHi');
        if (on('ExPLoOn')) x.pnl_lo = +v('ExPLo');
        if (x.pnl_hi != null && x.pnl_lo != null && x.pnl_hi <= x.pnl_lo) throw new Error('P&L target must be above the P&L stop');
        if (on('ExKlOn')) { if (!(+v('ExKl') > 0)) throw new Error('Kill switch: give a % above 0'); x.kill_pct = +v('ExKl'); }
        if (on('ExTpOn')) { if (!(+v('ExTp') > 0)) throw new Error('P&L target: give a % above 0'); x.tp_pct = +v('ExTp'); }
        if (on('ExLsOn')) { const l = +v('ExLs'); if (!(l >= 5 && l <= 300)) throw new Error('Leg stop: give 5–300 %'); x.leg_sl = l; if (on('ExLbOn')) x.leg_be = true; }
        if (on('ExLhOn')) x.leg_hx = true;
        if (on('ExBsOn')) { const b = +v('ExBs'); if (!(b >= 1 && b <= 99)) throw new Error('Buy leg stop: give 1–99 %'); x.buy_sl = b; if (on('ExBbOn')) x.buy_be = true; }
        if (on('ExStOn')) { const b = +v('ExSt'); if (!(b >= 1 && b <= 99)) throw new Error('Sold leg target: give 1–99 %'); x.sell_tp = b; if (on('ExTbOn')) x.tp_be = true; }
        if (on('ExBtOn')) { const b = +v('ExBt'); if (!(b >= 1 && b <= 1000)) throw new Error('Bought leg target: give 1–1000 %'); x.buy_tp = b; if (on('ExBtbOn')) x.btp_be = true; }
        if (on('ExBaOn')) { const b = +v('ExBa'); if (!(b >= 1 && b <= 375)) throw new Error('Book after: give 1–375 minutes'); x.book_after = b; }
        if (on('ExLkOn')) {
            if (v('ExLkA') === '' || v('ExLkF') === '') throw new Error('Fill in both profit-lock %');
            if (+v('ExLkF') >= +v('ExLkA')) throw new Error('Profit lock: the exit % must be below the % that arms it');
            x.lock_pct_arm = +v('ExLkA'); x.lock_pct_floor = +v('ExLkF');
        }
        if (on('ExLrOn')) {
            if (v('ExLrA') === '' || v('ExLrF') === '') throw new Error('Fill in both ₹ profit-lock amounts');
            if (+v('ExLrF') >= +v('ExLrA')) throw new Error('₹ Profit lock: the exit amount must be below the amount that arms it');
            x.lock_arm = +v('ExLrA'); x.lock_floor = +v('ExLrF');
        }
        if (on('ExAdOn')) { const t = +v('ExAdT'); if (!(t > 0)) throw new Error('Advanced lock: give a % above 0');
            x.adv = { mode: $(p + 'ExAdM').value, trig: t, be: +v('ExAdB') || 0, carry: $(p + 'ExAdC').checked }; }
        if (on('ExTrOn')) {
            if (['ExTrA', 'ExTrL', 'ExTrS'].some(k => v(k) === '')) throw new Error('Fill in all three ₹ trailing-lock amounts');
            if (+v('ExTrL') >= +v('ExTrA')) throw new Error('₹ Trailing lock: the lock must be below the P&L that arms it');
            if (!(+v('ExTrS') > 0)) throw new Error('₹ Trailing lock: the step must be above 0');
            x.tlr_arm = +v('ExTrA'); x.tlr_lock = +v('ExTrL'); x.tlr_step = +v('ExTrS');
        }
        if (on('ExTlOn')) {
            if (['ExTlA', 'ExTlL', 'ExTlS'].some(k => v(k) === '')) throw new Error('Fill in all three trailing-lock %');
            if (+v('ExTlL') >= +v('ExTlA')) throw new Error('Trailing lock: the lock % must be below the % that arms it');
            if (!(+v('ExTlS') > 0)) throw new Error('Trailing lock: the step must be above 0');
            x.tl_arm = +v('ExTlA'); x.tl_lock = +v('ExTlL'); x.tl_step = +v('ExTlS');
        }
        if (x.kill_pct != null || x.tp_pct != null || x.adv != null || x.lock_pct_arm != null || x.tl_arm != null) {
            if (!CAP[p]) throw new Error('Wait for the Required margin to load — the % rules are measured on it');
            x.cap = Math.round(CAP[p]);
        }
        return x;
    }

    // load a saved exit object back into the panel (₹ profit locks of older schedules shown as % of today's capital)
    function set(p, x) {
        x = x || {};
        const chk = (k, b) => { $(p + k).checked = !!b; };
        chk('ExAtOn', x.at); if (x.at) $(p + 'ExAt').value = x.at;
        chk('ExAfOn', x.after != null); if (x.after != null) $(p + 'ExAf').value = x.after;
        chk('ExRngOn', x.range); if (x.range) $(p + 'ExRng').value = x.range;
        if (x.range === 'custom') { $(p + 'ExLo').value = x.low ?? ''; $(p + 'ExHi').value = x.high ?? ''; }
        if (x.range === 'points') { $(p + 'ExDn').value = x.down ?? ''; $(p + 'ExUp').value = x.up ?? ''; }
        chk('ExPHiOn', x.pnl_hi != null); if (x.pnl_hi != null) $(p + 'ExPHi').value = x.pnl_hi;
        chk('ExPLoOn', x.pnl_lo != null); if (x.pnl_lo != null) $(p + 'ExPLo').value = x.pnl_lo;
        chk('ExKlOn', x.kill_pct != null); if (x.kill_pct != null) $(p + 'ExKl').value = x.kill_pct;
        chk('ExTpOn', x.tp_pct != null); if (x.tp_pct != null) $(p + 'ExTp').value = x.tp_pct;
        const lp = x.lock_pct_arm != null ? [x.lock_pct_arm, x.lock_pct_floor] : null;
        chk('ExLrOn', x.lock_arm != null); if (x.lock_arm != null) { $(p + 'ExLrA').value = x.lock_arm; $(p + 'ExLrF').value = x.lock_floor; }
        chk('ExLkOn', lp); if (lp) { $(p + 'ExLkA').value = lp[0]; $(p + 'ExLkF').value = lp[1]; }
        chk('ExStOn', x.sell_tp != null); if ($(p + 'ExTbOn')) chk('ExTbOn', x.tp_be); if (x.sell_tp != null) $(p + 'ExSt').value = x.sell_tp;
        chk('ExBbOn', x.buy_be); chk('ExBtbOn', x.btp_be);
        chk('ExBtOn', x.buy_tp != null); if (x.buy_tp != null) $(p + 'ExBt').value = x.buy_tp;
        chk('ExBaOn', x.book_after != null); if (x.book_after != null) $(p + 'ExBa').value = x.book_after;
        chk('ExBsOn', x.buy_sl != null); if (x.buy_sl != null) $(p + 'ExBs').value = x.buy_sl;
        chk('ExLsOn', x.leg_sl != null); if (x.leg_sl != null) $(p + 'ExLs').value = x.leg_sl; if ($(p + 'ExLbOn')) chk('ExLbOn', x.leg_be); if ($(p + 'ExLhOn')) chk('ExLhOn', x.leg_hx);
        chk('ExAdOn', !!x.adv); if (!x.adv) { const v = (() => { try { return JSON.parse(localStorage.getItem('bvr_adv_pref') || 'null'); } catch (e) { return null; } })();
            if (v) { if (v.be != null) $(p + 'ExAdB').value = v.be; if (v.trig) $(p + 'ExAdT').value = v.trig; if (v.mode) $(p + 'ExAdM').value = v.mode; $(p + 'ExAdC').checked = !!v.carry; } }
        if (x.adv) { $(p + 'ExAdT').value = x.adv.trig; $(p + 'ExAdM').value = x.adv.mode; $(p + 'ExAdB').value = x.adv.be; $(p + 'ExAdC').checked = !!x.adv.carry; }
        chk('ExTrOn', x.tlr_arm != null); if (x.tlr_arm != null) { $(p + 'ExTrA').value = x.tlr_arm; $(p + 'ExTrL').value = x.tlr_lock; $(p + 'ExTrS').value = x.tlr_step; }
        $(p + 'ExLkRow').style.display = lp ? '' : 'none'; $(p + 'ExLrRow').style.display = x.lock_arm != null ? '' : 'none';   // old lock rows: only for schedules that use them
        chk('ExTlOn', x.tl_arm != null); if (x.tl_arm != null) { $(p + 'ExTlA').value = x.tl_arm; $(p + 'ExTlL').value = x.tl_lock; $(p + 'ExTlS').value = x.tl_step; }
        ui(p);
    }

    // one-line text of an exit object (confirm boxes, lists)
    function text(x, und = 'index') {
        x = x || {};
        const r = (v, d) => v == null ? d : v;
        return [x.at && `at ${x.at}`, x.after != null && `${x.after} min after entry`,
            x.range && (x.range === 'breakeven' ? 'outside the breakevens' : x.range === 'points' ? `${und} −${r(x.down, '—')} / +${r(x.up, '—')} pts` : `outside ${r(x.low, '—')}–${r(x.high, '—')}`),
            x.kill_pct != null && `kill at P&L −${x.kill_pct}%`, x.tp_pct != null && `target at P&L +${x.tp_pct}%`,
            x.leg_sl != null && `leg stop +${x.leg_sl}%${x.leg_be ? ' → other to BE' : ''}`, x.leg_hx && 'hedges out when shorts are gone',
            x.buy_sl != null && `buy leg stop −${x.buy_sl}%${x.buy_be ? ' → other to BE' : ''}`, x.sell_tp != null && `sold leg target −${x.sell_tp}%${x.tp_be ? ' → other to BE' : ''}`, x.buy_tp != null && `bought leg target +${x.buy_tp}%${x.btp_be ? ' → other to BE' : ''}`, x.book_after != null && `book better leg after ${x.book_after} min`,
            x.pnl_hi != null && `P&L ≥ ₹${x.pnl_hi}`, x.pnl_lo != null && `P&L ≤ ₹${x.pnl_lo}`,
            x.lock_arm != null && `₹ lock: back to ₹${x.lock_floor} after ₹${x.lock_arm}`,
            x.lock_pct_arm != null && `lock back to ${x.lock_pct_floor}% after ${x.lock_pct_arm}%`,
            x.tl_arm != null && `trailing lock ${x.tl_lock}% from ${x.tl_arm}% +${x.tl_step}% steps`, x.adv && `${x.adv.mode === 'cut' ? '🔒 cut & lock' : '🏦 bank & cap'} at +${x.adv.trig}%${x.adv.carry ? ' (carry)' : ''}`, x.tlr_arm != null && `₹ trailing lock ₹${x.tlr_lock} from ₹${x.tlr_arm} +₹${x.tlr_step} steps`].filter(Boolean);
    }

    // capital for legs that are not in a strategy preview (basket / held positions): Kite margin for them, fresh
    async function fetchCap(p, legs) {
        setCap(p, null);
        try {
            const API = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
            const r = await fetch(`${API}/api/schedules/capital`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') }, body: JSON.stringify({ legs }) });
            const d = await r.json(); if (!d.success) throw new Error(d.error);
            setCap(p, d.required);
        } catch (e) { if ($(p + 'ExCap')) $(p + 'ExCap').textContent = 'could not load (' + e.message + ')'; }
    }

    // ⏳ 'exit after N min' is remembered (on/off + minutes) and survives refreshes and strategy defaults
    const AF_KEY = 'bvr_exit_after';
    function afterPref(p) {
        const on = $(p + 'ExAfOn'), box = $(p + 'ExAf'); if (!on || !box) return;
        try { const v = JSON.parse(localStorage.getItem(AF_KEY) || 'null'); if (v) { on.checked = !!v.on; box.value = v.min || 30; } } catch (e) { /* */ }
        const save = () => { try { localStorage.setItem(AF_KEY, JSON.stringify({ on: on.checked, min: +box.value || 30 })); } catch (e) { /* */ } };
        on.addEventListener('change', save); box.addEventListener('input', save);
        ui(p);
    }
    window.ExitRules = { html, wire, get, set, setCap, text, fetchCap, ui, afterPref, advPref, advSaved: () => { try { return JSON.parse(localStorage.getItem(AD_KEY) || 'null'); } catch (e) { return null; } } };
})();
