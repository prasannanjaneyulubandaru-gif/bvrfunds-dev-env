// V2 · broker choice on the login page: Kite (existing redirect flow) or Angel One (key + client code + PIN + TOTP).
// After an Angel One login this shows a read-only check (name, funds, positions); the rest of the app is still Kite-only.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const $ = id => document.getElementById(id);
    const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rs = v => v == null || v === '' ? '—' : '₹' + Math.round(+v).toLocaleString('en-IN');

    function pick(b) {
        document.querySelectorAll('#brokerPick button').forEach(x => {
            const on = x.dataset.broker === b;
            x.style.background = on ? 'var(--primary)' : ''; x.style.color = on ? '#fff' : 'var(--primary)';
        });
        $('loginForm').classList.toggle('hidden', b !== 'kite');
        $('angelForm').classList.toggle('hidden', b !== 'angel');
        const note = $('loginForm').closest('.bg-white').querySelector('.bg-blue-50');
        if (note) note.classList.toggle('hidden', b !== 'kite');
        try { localStorage.setItem('bvr_broker', b); } catch (e) {}
        // theme follows the broker you click (only when the theme is on Auto)
        let ch = 'auto'; try { ch = localStorage.getItem('bvr_theme_' + b) || 'auto'; } catch (e) {}
        if (['burgundy','kesari','ironkrishna'].includes(ch)) ch = 'auto';
        if (ch === 'auto') ch = b === 'angel' ? 'ironman' : 'krishna';
        document.documentElement.classList.toggle('ik', ch === 'ironkrishna'); if (ch === 'ironkrishna') ch = 'dark';
        if (ch === 'light') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', ch);
        document.title = (b === 'angel' ? 'Angel One' : 'Kite') + ' · BVR Funds';
    }

    function err(m) { const e = $('errorMessage'); if (!e) return alert(m); e.querySelector('p').textContent = m; e.classList.remove('hidden'); }

    async function login(e) {
        e.preventDefault();
        $('errorMessage') && $('errorMessage').classList.add('hidden');
        const body = { api_key: $('agKey').value.trim(), client_code: $('agClient').value.trim().toUpperCase(),
                       pin: $('agPin').value, totp: $('agTotp').value.trim() };
        if (!body.api_key || !body.client_code || !body.pin || !/^\d{6}$/.test(body.totp)) return err('Fill in all four — the TOTP is 6 digits');
        const btn = $('angelForm').querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Logging in…';
        try {
            const r = await fetch(`${API}/api/angel/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            const d = await r.json();
            if (!d.success) throw new Error(d.error);
            $('agPin').value = ''; $('agTotp').value = '';
            try { localStorage.setItem('bvr_angel_key', body.api_key); localStorage.setItem('bvr_angel_client', body.client_code); } catch (x) {}
            // open the app itself: the same session keys the Kite login sets, plus broker = angel
            sessionStorage.setItem('user_id', d.user_id);
            sessionStorage.setItem('access_token', 'angel');
            sessionStorage.setItem('broker', 'angel');
            try { window.bvrRemember && bvrRemember(); } catch (e) { /* */ }
            window.location.reload();
        } catch (x) { err('Angel One: ' + x.message); }
        finally { btn.disabled = false; btn.textContent = 'Login with Angel One'; }
    }

    async function show(d) {
        $('angelForm').classList.add('hidden'); $('brokerPick').classList.add('hidden');
        const p = d.profile || {};
        $('angelPanel').classList.remove('hidden');
        $('angelPanel').innerHTML = `<div class="p-4 rounded-lg border-2 border-green-200 bg-green-50 text-green-800 text-sm">
                ✓ Connected to <b>Angel One</b> as <b>${esc(p.name || p.client_code)}</b> (${esc(p.client_code)})</div>
            <div id="agSum" class="text-sm text-gray-600">Loading funds and positions…</div>
            <p class="text-xs text-gray-500">V2 test: only this check works with Angel One so far — the trading pages are still Kite-only.</p>
            <button type="button" id="agOut" class="w-full py-3 rounded-lg text-sm font-semibold border-2" style="border-color:var(--primary);color:var(--primary)">Log out of Angel One</button>`;
        $('agOut').onclick = logout;
        try {
            const r = await fetch(`${API}/api/angel/summary`, { headers: { 'X-User-ID': d.user_id } });
            const s = await r.json(); if (!s.success) throw new Error(s.error);
            const f = s.funds || {};
            $('agSum').innerHTML = `<div class="grid grid-cols-3 gap-2 mb-3">${[['Net', f.net], ['Available cash', f.cash], ['Used', f.used]]
                .map(([l, v]) => `<div class="p-3 rounded-lg border-2 border-gray-200"><div class="text-xs text-gray-500">${l}</div><b>${rs(v)}</b></div>`).join('')}</div>
                ${s.positions.length ? `<table class="w-full text-xs"><tr class="text-gray-500"><th class="text-left">Symbol</th><th>Qty</th><th>Avg</th><th>LTP</th><th>P&amp;L</th></tr>${s.positions.map(x =>
                    `<tr><td>${esc(x.symbol)}</td><td class="text-center">${esc(x.qty)}</td><td class="text-center">${esc(x.avg)}</td><td class="text-center">${esc(x.ltp)}</td><td class="text-center">${rs(x.pnl)}</td></tr>`).join('')}</table>`
                    : '<div class="text-xs text-gray-500">No open positions.</div>'}`;
        } catch (x) { $('agSum').innerHTML = `<span class="text-red-600">Could not load funds: ${esc(x.message)}</span>`; }
    }

    async function logout() {
        const uid = sessionStorage.getItem('angel_user_id');
        try { await fetch(`${API}/api/angel/logout`, { method: 'POST', headers: { 'X-User-ID': uid || '' } }); } catch (x) {}
        sessionStorage.removeItem('angel_user_id');
        $('angelPanel').classList.add('hidden'); $('brokerPick').classList.remove('hidden'); pick('angel');
    }

    // Angel One in V2: every page and every order button (Angel One accepts orders only from the registered static IP)
    const ANGEL_PAGES = ['insights', 'dashboard', 'trading', 'manage-positions', 'simulate', 'schedules', 'lab'];
    function angelMode() {
        if (sessionStorage.getItem('broker') !== 'angel') return;
        document.querySelectorAll('.menu-item[data-page]').forEach(m => { if (!ANGEL_PAGES.includes(m.dataset.page)) m.style.display = 'none'; });
        if (!document.getElementById('angelBadge')) {
            const n = document.querySelector('#sidebar .logo-text');
            if (n) n.insertAdjacentHTML('afterend', '<div id="angelBadge" class="text-xs" style="color:var(--primary)">Angel One</div>');
        }
    }
    window.bvrAngelMode = angelMode;
    // shortcuts (Option+1…7) and links go through showPage — keep them on the four Angel One pages too
    function guardPages() {
        if (sessionStorage.getItem('broker') !== 'angel' || typeof window.showPage !== 'function' || window.showPage._angel) return;
        const orig = window.showPage;
        const g = function (page, ...r) { return orig(ANGEL_PAGES.includes(page) ? page : 'dashboard', ...r); };
        g._angel = true;
        window.showPage = g;
    }

    window.addEventListener('load', () => {
        angelMode(); guardPages(); setTimeout(() => { angelMode(); guardPages(); }, 1500);
        if (!$('brokerPick')) return;
        $('brokerPick').onclick = e => { const b = e.target.closest('button'); if (b) pick(b.dataset.broker); };
        $('angelForm').addEventListener('submit', login);
        try { $('agKey').value = localStorage.getItem('bvr_angel_key') || ''; $('agClient').value = localStorage.getItem('bvr_angel_client') || ''; } catch (x) {}
        let b = 'kite'; try { b = localStorage.getItem('bvr_broker') || 'kite'; } catch (x) {}
        pick(b);
    });
})();
