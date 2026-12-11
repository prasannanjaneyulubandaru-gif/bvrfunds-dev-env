// 📊 Stats (Option Lab) — gaps, how often the index moves 1 %, moving averages and a range cone. History, not a forecast.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : 'https://bvrfunds.top';
    const $ = id => document.getElementById(id);
    const S = { index: 'NIFTY', win: '1y', d: null };
    const p = v => v == null ? '—' : `${(+v).toFixed(1)}%`;
    const n0 = v => v == null ? '—' : Math.round(v).toLocaleString('en-IN');
    const sgn = v => v == null ? '—' : `<span class="${v < 0 ? 'text-red-400' : 'text-green-400'}">${v > 0 ? '+' : ''}${(+v).toFixed(2)}%</span>`;
    const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    const bar = (v, max, c) => `<div class="st-bar"><i style="width:${Math.min(100, (v || 0) / (max || 1) * 100)}%;background:${c || '#14b8a6'}"></i><span>${p(v)}</span></div>`;

    function css() {
        if ($('stCss')) return;
        const s = document.createElement('style'); s.id = 'stCss';
        s.textContent = `
        .st-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 10px; }
        .st-t { width: 100%; border-collapse: collapse; font-size: 12px; } .st-t th, .st-t td { padding: 4px 6px; text-align: right; border-bottom: 1px solid rgba(148,163,184,.12); }
        .st-t th:first-child, .st-t td:first-child { text-align: left; } .st-t th { color: #94a3b8; font-weight: 600; }
        .st-bar { position: relative; height: 16px; background: rgba(148,163,184,.08); border-radius: 4px; min-width: 70px; }
        .st-bar i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; opacity: .55; } .st-bar span { position: relative; padding-left: 4px; font-size: 11px; }
        .st-kpi { display: flex; flex-wrap: wrap; gap: 8px; } .st-kpi > div { flex: 1 1 140px; border: 1px solid var(--border); border-radius: 8px; padding: 6px 10px; }
        .st-kpi b { display: block; font-size: 16px; } .st-kpi small { color: #94a3b8; font-size: 11px; }
        .st-note { font-size: 12px; color: #94a3b8; margin-top: 6px; } .st-h { font-weight: 700; margin-bottom: 6px; }
        .st-svg { width: 100%; height: auto; display: block; }`;
        document.head.appendChild(s);
    }

    window.initStats = function (box) {
        css();
        if (!box.dataset.built) {
            box.dataset.built = '1';
            box.innerHTML = `<div class="sc-head"><h3 class="font-bold">📊 Stats</h3>
                <div class="text-xs text-gray-400">Gaps, how often the index moves 1 %, moving averages and a range cone — from Kite's daily candles (5 years) and 15-minute candles (~90 days). History, not a forecast.</div></div>
                <div class="sc-card sc-mt"><div class="sc-row">
                    <div class="sc-seg" id="stIdx"><button class="on" data-v="NIFTY">NIFTY</button><button data-v="BANKNIFTY">BANKNIFTY</button><button data-v="SENSEX">SENSEX</button></div>
                    <label>Period</label><div class="sc-seg" id="stWin"><button data-v="1m">1 month</button><button data-v="3m">3 months</button><button class="on" data-v="1y">1 year</button><button data-v="5y">5 years</button></div>
                    <button id="stGo" class="sc-sim">Refresh</button><span id="stMsg" class="text-xs text-gray-400"></span></div></div>
                <div id="stOut"></div>`;
            const seg = (id, fn) => { $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return;
                [...$(id).children].forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset.v); }; };
            seg('stIdx', v => { S.index = v; load(); });
            seg('stWin', v => { S.win = v; if (S.d) draw(S.d); });
            $('stGo').onclick = load;
        }
        if (!S.d) load();
    };

    async function load() {
        $('stMsg').textContent = 'Loading 5 years of candles…';
        try {
            const d = await fetch(`${API}/api/lab/stats`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': sessionStorage.getItem('user_id') },
                body: JSON.stringify({ index: S.index }) }).then(r => r.json());
            if (!d.success) throw new Error(d.error);
            S.d = d; $('stMsg').textContent = `${d.index} · last close ${n0(d.last.close)} (${d.last.date})`;
            draw(d);
        } catch (e) { $('stMsg').innerHTML = `<span class="text-red-400">${e.message}</span>`; }
    }

    function draw(d) {
        const W = d.windows[S.win], wl = { '1m': '1 month', '3m': '3 months', '1y': '1 year', '5y': '5 years' }[S.win];
        // ── 1. gaps ──
        const gr = side => W.gaps.filter(g => g.side === side).map(g => `<tr><td>${side === 'up' ? '▲' : '▼'} ${g.from}–${g.to > 50 ? '+' : g.to}%</td><td>${g.n}</td><td>${bar(g.share, 60, side === 'up' ? '#22c55e' : '#ef4444')}</td>
            <td>${p(g.fill)}</td><td>${p(g.extend)}</td><td>${g.range == null ? '—' : g.range.toFixed(2) + '%'}</td></tr>`).join('');
        const s1 = `<div class="sc-card sc-mt"><div class="st-h">1 · Gap-ups and gap-downs <span class="text-xs text-gray-400">${wl} · ${W.n} days (${W.from} → ${W.to})</span></div>
            <div class="st-kpi"><div><small>Opened higher</small><b class="text-green-400">${p(W.gap_up)}</b></div><div><small>Opened lower</small><b class="text-red-400">${p(W.gap_down)}</b></div>
                <div><small>Average gap (either way)</small><b>${W.avg.gap}%</b></div><div><small>Gaps ≥ 1 %</small><b>${p(W.moves.overnight[1])}</b></div></div>
            <table class="st-t sc-mt"><tr><th>Gap size</th><th>Days</th><th>Share of days</th><th>Filled</th><th>Extended</th><th>Avg day range</th></tr>${gr('up')}${gr('down')}</table>
            <div class="st-note">Filled = the day traded back to the previous close · Extended = it closed further in the gap's direction than it opened.</div>
            <table class="st-t sc-mt"><tr><th>Weekday (last year)</th><th>Days</th><th>Avg gap</th><th>Avg range</th><th>Range ≥ 1 %</th></tr>${d.weekday.map(w => `<tr><td>${WD[w.wd]}</td><td>${w.n}</td><td>${w.gap ?? '—'}%</td><td>${w.range ?? '—'}%</td><td>${p(w.big)}</td></tr>`).join('')}</table></div>`;

        // ── 2. how often it moves ──
        const mv = (k, c) => W.moves.th.map((t, i) => `<td>${bar(W.moves[k][i], 100, c)}</td>`).join('');
        const slots = [...new Set([...Object.keys(d.tod.high || {}), ...Object.keys(d.tod.low || {})])].sort();
        const tmax = Math.max(1, ...slots.map(s => Math.max(d.tod.high[s] || 0, d.tod.low[s] || 0)));
        const tod = d.tod.days ? `<table class="st-t sc-mt"><tr><th>Time (last ${d.tod.days} days)</th><th>Day's high made</th><th>Day's low made</th></tr>${slots.map(s =>
            `<tr><td>${s}</td><td>${bar((d.tod.high[s] || 0) / d.tod.days * 100, tmax / d.tod.days * 100, '#22c55e')}</td><td>${bar((d.tod.low[s] || 0) / d.tod.days * 100, tmax / d.tod.days * 100, '#ef4444')}</td></tr>`).join('')}</table>` : '';
        const s2 = `<div class="sc-card sc-mt"><div class="st-h">2 · How often it moves <span class="text-xs text-gray-400">${wl}</span></div>
            <table class="st-t"><tr><th>Share of days with a move of at least</th>${W.moves.th.map(t => `<th>${t}%</th>`).join('')}</tr>
                <tr><td>Intraday (high − low)</td>${mv('intraday', '#14b8a6')}</tr><tr><td>Overnight (close → next open)</td>${mv('overnight', '#a855f7')}</tr><tr><td>Close → close</td>${mv('close', '#38bdf8')}</tr></table>
            <div class="st-kpi sc-mt"><div><small>Average day range</small><b>${W.avg.range}%</b></div><div><small>Average close-to-close</small><b>${W.avg.close}%</b></div>
                <div><small>Calm days in a row now (range &lt; 1 %)</small><b>${d.calm_streak}</b></div><div><small>Any day ≥ 1 % (5 years)</small><b>${p(d.calm_base)}</b></div></div>
            <table class="st-t sc-mt"><tr><th>After this many calm days in a row (range &lt; 1 %)</th><th>Times</th><th>Next day ranged ≥ 1 %</th></tr>${d.calm.map(c =>
                `<tr${c.n_calm === Math.min(6, d.calm_streak) ? ' style="background:rgba(20,184,166,.12)"' : ''}><td>${c.n_calm}${c.n_calm === 6 ? '+' : ''}</td><td>${c.days}</td><td>${bar(c.big_next, 100, '#eab308')}</td></tr>`).join('')}</table>
            ${tod}</div>`;

        // ── 3. moving averages + range cone ──
        const m = d.ma, pt = m.pattern, st = pt.state;
        const ab = (v, n) => `<span class="${v ? 'text-green-400' : 'text-red-400'}">${v ? 'above' : 'below'} ${n}</span>`;
        const s3 = `<div class="sc-card sc-mt"><div class="st-h">3 · Moving averages and a range projection</div>
            <div class="st-kpi"><div><small>vs 20-day</small><b>${sgn(m.dist[20])}</b></div><div><small>vs 50-day</small><b>${sgn(m.dist[50])}</b></div><div><small>vs 200-day</small><b>${sgn(m.dist[200])}</b></div>
                ${m.crosses.map(c => `<div><small>Last ${c.pair} cross</small><b class="${c.kind === 'golden' ? 'text-green-400' : 'text-red-400'}">${c.kind === 'golden' ? '✦ golden' : '✕ death'}</b><small>${c.date}</small></div>`).join('')}</div>
            <div class="sc-mt">${maChart(m.chart, d.cone)}</div>
            <div class="st-note">Last 250 sessions with the 20 / 50 / 200-day averages, then the next 20 sessions: shaded bands hold the close ~50 % and ~80 % of the time,
                using ${d.cone.used === 'vix' ? `today's India VIX ${d.cone.vix} (≈ ${d.cone.daily_vix}% a day)` : 'the last 60 days'} — realised lately ≈ ${d.cone.daily_real}% a day. A range, not a direction.</div>
            <table class="st-t sc-mt"><tr><th>Sessions ahead</th>${[1, 5, 10, 20].map(t => `<th>${t}</th>`).join('')}</tr>
                <tr><td>~50 % band</td>${[1, 5, 10, 20].map(t => { const c = d.cone.steps[t - 1]; return `<td>${n0(c.p50[0])} – ${n0(c.p50[1])}</td>`; }).join('')}</tr>
                <tr><td>~80 % band</td>${[1, 5, 10, 20].map(t => { const c = d.cone.steps[t - 1]; return `<td>${n0(c.p80[0])} – ${n0(c.p80[1])}</td>`; }).join('')}</tr></table>
            <div class="st-h sc-mt">Past setups like today <span class="text-xs text-gray-400">${ab(st.above20, 20)} · ${ab(st.above50, 50)} · ${ab(st.above200, 200)} · ${sgn(st.dist20)} from the 20-day (±1 %)</span></div>
            <table class="st-t"><tr><th>What followed</th><th>Times</th><th>Up</th><th>Median</th><th>Average</th><th>Worst 10 %</th><th>Best 10 %</th></tr>${[5, 10, 20].map(k => { const f = pt.fwd[k];
                return `<tr><td>next ${k} sessions</td><td>${f.n}</td><td>${p(f.up)}</td><td>${sgn(f.median)}</td><td>${sgn(f.avg)}</td><td>${sgn(f.p10)}</td><td>${sgn(f.p90)}</td></tr>`; }).join('')}</table>
            <div class="st-note">Same side of all three averages and a similar distance from the 20-day, over the last 5 years. Few matches = weak evidence.</div></div>`;
        $('stOut').innerHTML = `${s1}${s2}${s3}`;
    }

    function maChart(c, cone) {
        const Wd = 1000, H = 300, pad = 46, fut = cone.steps.length, N = c.close.length + fut;
        const vals = [...c.close, ...c.ma20, ...c.ma50, ...c.ma200, ...cone.steps.flatMap(s => s.p80)].filter(v => v != null);
        let lo = Math.min(...vals), hi = Math.max(...vals); const mg = (hi - lo) * 0.05; lo -= mg; hi += mg;
        const x = i => pad + (Wd - pad - 8) * i / (N - 1), y = v => 8 + (H - 30) * (1 - (v - lo) / (hi - lo));
        const line = (arr, col, w, dash) => { let d = '', pen = false; arr.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
            return `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`; };
        const k0 = c.close.length - 1, c0 = c.close[k0];
        const band = (key, op) => { const up = cone.steps.map((s, i) => `${x(k0 + 1 + i).toFixed(1)},${y(s[key][1]).toFixed(1)}`), dn = cone.steps.map((s, i) => `${x(k0 + 1 + i).toFixed(1)},${y(s[key][0]).toFixed(1)}`).reverse();
            return `<polygon points="${x(k0).toFixed(1)},${y(c0).toFixed(1)} ${up.join(' ')} ${dn.join(' ')}" fill="#14b8a6" opacity="${op}"/>`; };
        const step = (hi - lo) > 4000 ? 1000 : (hi - lo) > 1500 ? 500 : (hi - lo) > 600 ? 200 : 100;
        let grid = ''; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) grid += `<line x1="${pad}" x2="${Wd - 8}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".08"/><text x="2" y="${y(v) + 4}" font-size="11" fill="currentColor" opacity=".55">${Math.round(v).toLocaleString('en-IN')}</text>`;
        const months = c.dates.map((d, i) => i && d.slice(5, 7) !== c.dates[i - 1].slice(5, 7) ? `<text x="${x(i)}" y="${H - 6}" font-size="11" text-anchor="middle" fill="currentColor" opacity=".5">${new Date(d).toLocaleDateString('en-IN', { month: 'short' })}</text>` : '').join('');
        return `<div class="lb-legend"><span><i style="background:#e2e8f0"></i>close</span><span><i style="background:#eab308"></i>20-day</span><span><i style="background:#38bdf8"></i>50-day</span><span><i style="background:#a855f7"></i>200-day</span><span><i style="background:#14b8a6"></i>next 20 sessions (50 % / 80 %)</span></div>
            <svg viewBox="0 0 ${Wd} ${H}" class="st-svg">${grid}${band('p80', 0.15)}${band('p50', 0.3)}
            <line x1="${x(k0)}" x2="${x(k0)}" y1="4" y2="${H - 20}" stroke="#f59e0b" stroke-dasharray="3 3" opacity=".6"/>
            ${line(c.ma200, '#a855f7', 1.4)}${line(c.ma50, '#38bdf8', 1.4)}${line(c.ma20, '#eab308', 1.4)}${line(c.close, '#e2e8f0', 1.6)}${months}</svg>`;
    }
})();
