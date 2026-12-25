// 📡 Pulse (Option Lab) — is today calm enough to sell a straddle? One row per underlying: today's move and range
// against its last 20 sessions (range compared with what is normal by this time of day) and what the ATM straddle
// prices in per day. 🟢 calm · 🟡 slightly volatile · 🔴 volatile. Refreshes every minute while the tab is open.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const $ = id => document.getElementById(id);
    const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const P = { box: null, timer: null, data: null, filter: 'all', sort: 'signal' };
    const DOT = { green: '🟢', yellow: '🟡', red: '🔴' };
    const RANK = { green: 0, yellow: 1, red: 2 };
    const pct = (v, sign) => v == null ? '—' : `${sign && v > 0 ? '+' : ''}${(+v).toFixed(2)}%`;
    const col = v => v == null ? '' : v > 0 ? 'text-green-400' : v < 0 ? 'text-red-400' : '';

    window.initPulse = box => {
        P.box = box;
        if (!box.dataset.built) {
            box.dataset.built = '1';
            box.innerHTML = `
            <div class="sc-card sc-mt">
                <div class="sc-row"><div class="sc-seg" id="puF"><button class="on" data-v="all">All</button><button data-v="idx">Indices</button><button data-v="stk">Stocks</button><button data-v="green">🟢 only</button></div>
                    <label>Sort</label><select id="puSort"><option value="signal">Calmest first</option><option value="rich">Richest premium</option><option value="name">List order</option></select>
                    <span id="puVix" class="text-sm"></span><span style="flex:1"></span>
                    <span id="puAt" class="text-xs text-gray-400"></span><button type="button" class="sc-sim" onclick="pulseLoad()">↻ Refresh</button></div>
                <style>.pu-h{text-align:center;font-size:11px}.pu-c{text-align:center;font-size:12px;font-weight:700;color:#f1f5f9;text-shadow:0 1px 2px rgba(0,0,0,.55);padding:6px 4px;min-width:46px;border-left:1px solid #13213a}.pu-ld{padding:1px 6px;border:1px solid #1f3a4d;border-radius:6px;font-size:13px;line-height:1.4;opacity:.8}.pu-ld:hover{opacity:1;border-color:var(--k-14b8a6, #14b8a6)}.pu-g{text-align:center;font-size:11px;color:var(--k-5eead4, #5eead4);border-bottom:1px solid #1f3a4d}</style>
                <div class="text-xs text-gray-400">🟢 calm — good to sell a straddle · 🟡 slightly volatile · 🔴 volatile, stay out. Range is judged against what is normal <b>by this time of day</b>;
                    premium = what the ATM straddle prices in per day ÷ what it has actually moved (above 1 = rich for sellers).</div>
                <div id="puOut" class="text-sm text-gray-400" style="margin-top:8px">Loading…</div></div>`;
            $('puF').onclick = e => { const b = e.target.closest('button'); if (!b) return; [...$('puF').children].forEach(x => x.classList.toggle('on', x === b)); P.filter = b.dataset.v; draw(); };
            $('puSort').onchange = () => { P.sort = $('puSort').value; draw(); };
        }
        pulseLoad();
        clearInterval(P.timer);
        P.timer = setInterval(() => { if (P.box && P.box.offsetParent) pulseLoad(); else clearInterval(P.timer); }, 60000);
    };

    window.pulseLoad = async () => {
        try {
            const r = await fetch(`${API}/api/lab/pulse`, { headers: { 'X-User-ID': sessionStorage.getItem('user_id') } });
            const d = await r.json(); if (!d.success) throw new Error(d.error);
            // keep any stock decay loaded on request across refreshes
            (P.prev || []).forEach(o => { const r = d.rows.find(x => x.sym === o.sym); if (r && !r.decay && o.decay) r.decay = o.decay; });
            P.prev = d.rows;
            P.data = d; draw();
            if (d.loading) setTimeout(pulseLoad, 4000);      // first load of the day: 20-session history still coming in
        } catch (e) { if ($('puOut')) $('puOut').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };

    // hourly ATM-straddle change (points) for the latest session — red = lost value, like Straddle Lab
    const HRS = ['09:15', '10:15', '11:15', '12:15', '13:15', '14:15', '15:15'];
    function cell(v, base) {
        if (v == null) return '<td class="pu-c">—</td>';
        let a = Math.min(0.55, 0.1 + Math.abs(v) / (base || 1) * 100 / 8); if (['krishna','ironman'].includes(document.documentElement.getAttribute('data-theme'))) a = 0.5 + (a - 0.1) / 0.45 * 0.5;   // bright cells, white numbers
        return `<td class="pu-c" style="background:${v < 0 ? `rgba(${getComputedStyle(document.documentElement).getPropertyValue('--th-dn-rgb').trim() || '220,70,85'},${a})` : `${(getComputedStyle(document.documentElement).getPropertyValue('--th-up-rgb').trim()) ? `rgba(${getComputedStyle(document.documentElement).getPropertyValue('--th-up-rgb').trim()},${a})` : `rgba(30,160,100,${a})`}`}">${v > 0 ? '+' : ''}${(+v).toFixed(Math.abs(v) < 10 ? 1 : 0)}</td>`;
    }
    function decay(r) {
        const d = r.decay;
        if (!d) return `<td colspan="${HRS.length + 1}"></td><td class="pu-c">${r.index ? (P.data && P.data.loading ? '⏳' : '—')
            : r.expiry ? `<button type="button" class="pu-ld" title="load ${esc(r.sym)}'s hourly decay" onclick="pulseDecay('${esc(r.sym)}', this)">⏬</button>` : '—'}</td>`;
        if (d.err) return `<td class="pu-c text-gray-500" colspan="${HRS.length + 2}" title="${esc(d.err)}">—</td>`;
        const h = Object.fromEntries(d.hours);
        return cell(d.over, d.open) + HRS.map(t => cell(h[t], d.open)).join('') +
            `<td class="pu-c ${d.total < 0 ? 'text-red-400' : 'text-green-400'}" title="straddle ${d.open} → ${d.close} on ${esc(d.day)}"><b>${d.total > 0 ? '+' : ''}${(+d.total).toFixed(1)}</b></td>`;
    }
    const decDay = () => { const r = (P.data.rows || []).find(x => x.decay && x.decay.day);
        return r ? new Date(r.decay.day + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : 'latest session'; };
    window.pulseDecay = async (sym, btn) => {
        btn.disabled = true; btn.textContent = '⏳';
        try {
            const r = await fetch(`${API}/api/lab/pulse/decay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') }, body: JSON.stringify({ sym }) });
            const d = await r.json(); if (!d.success) throw new Error(d.error);
            const row = P.data.rows.find(x => x.sym === sym); if (row) row.decay = d.decay; draw();
        } catch (e) { btn.disabled = false; btn.textContent = '⚠️'; btn.title = e.message; }
    };
    function draw() {
        const d = P.data; if (!d || !$('puOut')) return;
        const v = d.vix || {};
        $('puVix').innerHTML = v.ltp ? `INDIA VIX <b>${(+v.ltp).toFixed(2)}</b> <span class="${col(v.chg)}">${pct(v.chg, true)}</span>` : '';
        $('puAt').textContent = `${d.open ? 'live' : 'market closed — last session'} · ${d.at}${d.loading ? ` · loading history ${d.have}/${d.total} · hourly ${d.dec_have || 0}/${d.dec_total || 0}…` : ''}`;
        let rows = d.rows.filter(r => P.filter === 'all' || (P.filter === 'idx' ? r.index : P.filter === 'stk' ? !r.index : !r.index && r.signal === 'green'));
        const by = P.sort === 'signal' ? (a, b) => (RANK[a.signal] ?? 3) - (RANK[b.signal] ?? 3) || (a.range_x ?? 9) - (b.range_x ?? 9)
            : P.sort === 'rich' ? (a, b) => (b.rich ?? -1) - (a.rich ?? -1) : null;
        if (by) rows = [...rows].sort(by);
        rows = [...rows.filter(r => r.index), ...rows.filter(r => !r.index)];      // indices always on top
        const n = c => d.rows.filter(r => !r.index && r.signal === c).length;
        $('puOut').innerHTML = `<div class="text-xs text-gray-400" style="margin-bottom:6px">stocks: 🟢 ${n('green')} · 🟡 ${n('yellow')} · 🔴 ${n('red')}</div>
            <div style="overflow-x:auto"><table class="bt-mtable" style="width:100%;border-collapse:collapse">
            <tr class="text-xs"><th colspan="7"></th><th class="pu-g" colspan="${HRS.length + 2}">Hourly ATM-straddle decay · ${decDay()} <span class="text-gray-500">(points · red = lost value)</span></th></tr>
            <tr class="text-gray-400 text-xs" style="text-align:left"><th></th><th>Underlying</th><th>Today</th><th>Range so far</th><th>Avg daily move</th><th>Implied move / day</th><th>Premium</th><th class="pu-h">Overnight</th>${HRS.map(h => `<th class="pu-h">${h}</th>`).join('')}<th class="pu-h">Day</th></tr>
            ${rows.map(r => `<tr style="border-top:1px solid #1f3a4d">
                <td style="padding:6px 4px;cursor:help" title="${r.index ? '' : esc((r.why || []).join(' · '))}">${r.index ? '' : DOT[r.signal] || '⏳'}</td>
                <td><b>${esc(r.sym)}</b> <small class="text-gray-500">${r.ltp ? (+r.ltp).toFixed(r.ltp > 1000 ? 1 : 2) : ''}</small></td>
                <td class="${col(r.today)}">${pct(r.today, true)}</td>
                <td>${pct(r.range)}${r.range_x != null ? ` <small class="text-gray-400">${r.range_x.toFixed(1)}×</small>` : ''}</td>
                <td>${pct(r.avg_move)} <small class="text-gray-500">range ${pct(r.avg_range)}</small></td>
                <td>${pct(r.implied)}${r.expiry ? ` <small class="text-gray-500">${esc(r.expiry.slice(5))}</small>` : ''}</td>
                <td class="${r.rich == null ? '' : r.rich >= 1 ? 'text-green-400' : 'text-yellow-400'}">${r.rich != null ? r.rich.toFixed(2) + '×' : '—'}</td>
                ${decay(r)}</tr>`).join('')}</table></div>
            <div class="text-xs text-gray-500" style="margin-top:6px">Hours = the ATM straddle's change in points each hour of the latest session (red = lost value — good for a seller); Overnight = previous close → open; strike = the ATM now. Hover 🟢🟡🔴 for the reasons. Averages = the last 20 sessions. Implied move = ATM straddle ÷ price ÷ √(trading days to expiry), nearest expiry (monthly for BANKNIFTY and stocks; the next one on expiry day). A signal, not advice — check the chart before entering.</div>`;
    }
})();
