// 📡 Pulse (Option Lab) — is today calm enough to sell a straddle? One row per underlying: today's move and range
// against its last 20 sessions (range compared with what is normal by this time of day) and what the ATM straddle
// prices in per day. 🟢 calm · 🟡 slightly volatile · 🔴 volatile. Refreshes every minute while the tab is open.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : 'https://bvrfunds.top';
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
            P.data = d; draw();
            if (d.loading) setTimeout(pulseLoad, 4000);      // first load of the day: 20-session history still coming in
        } catch (e) { if ($('puOut')) $('puOut').innerHTML = `<span class="text-red-400">${esc(e.message)}</span>`; }
    };

    function draw() {
        const d = P.data; if (!d || !$('puOut')) return;
        const v = d.vix || {};
        $('puVix').innerHTML = v.ltp ? `INDIA VIX <b>${(+v.ltp).toFixed(2)}</b> <span class="${col(v.chg)}">${pct(v.chg, true)}</span>` : '';
        $('puAt').textContent = `${d.open ? 'live' : 'market closed — last session'} · ${d.at}${d.loading ? ` · history ${d.have}/${d.total}…` : ''}`;
        let rows = d.rows.filter(r => P.filter === 'all' || (P.filter === 'idx' ? r.index : P.filter === 'stk' ? !r.index : r.signal === 'green'));
        if (P.sort === 'signal') rows = [...rows].sort((a, b) => (RANK[a.signal] ?? 3) - (RANK[b.signal] ?? 3) || (a.range_x ?? 9) - (b.range_x ?? 9));
        if (P.sort === 'rich') rows = [...rows].sort((a, b) => (b.rich ?? -1) - (a.rich ?? -1));
        const n = c => d.rows.filter(r => r.signal === c).length;
        $('puOut').innerHTML = `<div class="text-xs text-gray-400" style="margin-bottom:6px">🟢 ${n('green')} · 🟡 ${n('yellow')} · 🔴 ${n('red')}</div>
            <div style="overflow-x:auto"><table class="bt-mtable" style="width:100%;border-collapse:collapse">
            <tr class="text-gray-400 text-xs" style="text-align:left"><th></th><th>Underlying</th><th>Today</th><th>Range so far</th><th>Avg daily move</th><th>Implied move / day</th><th>Premium</th><th>Why</th></tr>
            ${rows.map(r => `<tr style="border-top:1px solid #1f3a4d">
                <td style="padding:6px 4px">${DOT[r.signal] || '⏳'}</td>
                <td><b>${esc(r.sym)}</b> <small class="text-gray-500">${r.ltp ? (+r.ltp).toFixed(r.ltp > 1000 ? 1 : 2) : ''}</small></td>
                <td class="${col(r.today)}">${pct(r.today, true)}</td>
                <td>${pct(r.range)}${r.range_x != null ? ` <small class="text-gray-400">${r.range_x.toFixed(1)}×</small>` : ''}</td>
                <td>${pct(r.avg_move)} <small class="text-gray-500">range ${pct(r.avg_range)}</small></td>
                <td>${pct(r.implied)}${r.expiry ? ` <small class="text-gray-500">${esc(r.expiry.slice(5))}</small>` : ''}</td>
                <td class="${r.rich == null ? '' : r.rich >= 1 ? 'text-green-400' : 'text-yellow-400'}">${r.rich != null ? r.rich.toFixed(2) + '×' : '—'}</td>
                <td class="text-xs text-gray-400">${esc((r.why || []).join(' · '))}</td></tr>`).join('')}</table></div>
            <div class="text-xs text-gray-500" style="margin-top:6px">Averages = the last 20 sessions. Implied move = ATM straddle ÷ price ÷ √(trading days to expiry), nearest expiry (monthly for BANKNIFTY and stocks; the next one on expiry day). A signal, not advice — check the chart before entering.</div>`;
    }
})();
