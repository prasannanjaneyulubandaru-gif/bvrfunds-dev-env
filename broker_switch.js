// 🔁 Switch broker — move this tab between broker sessions already logged in today (no re-login).
// The server keeps one session per broker side by side; a tab is "on" a broker only through its saved user id.
// This browser remembers which ids it has logged in with (localStorage bvr_known); the switch list shows those
// whose session is still alive on the server. Logins themselves are unchanged.
(function () {
    const BASE = (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? 'http://localhost:5050'
        : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const NAME = { kite: 'Kite (Zerodha)', angel: 'Angel One' };
    const known = () => { try { return JSON.parse(localStorage.getItem('bvr_known') || '{}'); } catch (e) { return {}; } };

    window.bvrRemember = function () {
        const id = sessionStorage.getItem('user_id'), b = sessionStorage.getItem('broker') || (String(id || '').startsWith('ANGEL:') ? 'angel' : 'kite');
        if (!id) return;
        const k = known(); k[id] = b;
        try { localStorage.setItem('bvr_known', JSON.stringify(k)); } catch (e) { /* */ }
    };

    async function alive(id) {
        try {
            const r = await fetch(`${BASE}/api/check-session`, { headers: { 'X-User-ID': id } });
            const d = await r.json();
            return !!(d.success && d.valid);
        } catch (e) { return false; }
    }

    window.bvrSwitchTo = async function (id, b) {
        const from = sessionStorage.getItem('user_id');
        try { await fetch(`${BASE}/api/switch-note`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': id }, body: JSON.stringify({ from }) }); } catch (e) { /* log only */ }
        sessionStorage.setItem('user_id', id);
        sessionStorage.setItem('broker', b);
        sessionStorage.setItem('access_token', b === 'angel' ? 'angel' : 'session');
        try { localStorage.setItem('bvr_broker', b); } catch (e) { /* */ }
        location.reload();
    };

    window.bvrLoginOther = function () {          // the login page, keeping every server session as it is
        ['user_id', 'access_token', 'broker'].forEach(k => sessionStorage.removeItem(k));
        location.reload();
    };

    window.bvrLogoutAll = async function () {      // 🚪 every broker this browser knows, then the login page
        if (!confirm('Log out of ALL brokers (Kite and Angel One)?\n\nEach session ends on the server, the same as pressing Logout in each.')) return;
        const ids = Object.keys(known());
        const cur = sessionStorage.getItem('user_id'); if (cur && !ids.includes(cur)) ids.push(cur);
        for (const id of ids) {
            try { await fetch(`${BASE}/api/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-ID': id }, body: JSON.stringify({ keep_running: false }) }); } catch (e) { /* next */ }
        }
        sessionStorage.clear();
        location.href = 'index.html';
    };

    window.openBrokerSwitch = async function () {
        document.getElementById('setPop')?.remove();
        document.getElementById('bsModal')?.remove();
        if (typeof closeMobileNav === 'function') { try { closeMobileNav(); } catch (e) { /* */ } }
        const cur = sessionStorage.getItem('user_id');
        const m = document.createElement('div'); m.id = 'bsModal';
        m.style.cssText = 'position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:12px';
        m.onclick = e => { if (e.target === m) m.remove(); };
        m.innerHTML = `<div style="background:var(--card-bg,#fff);color:var(--text-primary);border:1px solid var(--border);border-top:4px solid var(--primary);border-radius:12px;padding:16px 18px;max-width:440px;width:100%">
            <div style="display:flex;align-items:center;margin-bottom:10px"><b style="font-size:16px">🔁 Switch broker</b><small style="margin-left:8px;color:var(--text-muted,#6b7280)">⌥ B</small><span style="flex:1"></span><button onclick="document.getElementById('bsModal').remove()" style="border:0;background:none;font-size:18px;cursor:pointer">✕</button></div>
            <div id="bsList" style="font-size:13px">Checking sessions…</div>
            <div style="font-size:11px;color:var(--text-muted,#6b7280);margin-top:10px">Each broker needs its own login once a day (Kite until the next morning, Angel until midnight). Switching keeps every session and schedule running.</div></div>`;
        document.body.appendChild(m);
        const k = known(); if (cur && !k[cur]) { window.bvrRemember(); Object.assign(k, known()); }
        const ids = Object.keys(k);
        const rows = await Promise.all(ids.map(async id => [id, k[id], id === cur ? true : await alive(id)]));
        const btn = 'display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;margin:6px 0;border:1px solid var(--border);border-radius:8px;background:transparent;color:inherit;cursor:pointer;text-align:left';
        const has = { kite: false, angel: false };
        const html = rows.map(([id, b, ok]) => {
            if (ok) has[b] = true;
            const lbl = `<span style="font-size:18px">${b === 'angel' ? '🟥' : '🟦'}</span><span style="flex:1"><b>${NAME[b] || b}</b><br><small class="mono" style="color:var(--text-muted,#6b7280)">${id.replace(/^ANGEL:/, '')}</small></span>`;
            if (id === cur) return `<div style="${btn};cursor:default;border-color:var(--primary)">${lbl}<small style="color:var(--primary);font-weight:700">● this tab</small></div>`;
            return ok ? `<button style="${btn}" onclick="bvrSwitchTo('${id}','${b}')">${lbl}<small style="font-weight:700">Switch ›</small></button>`
                : `<div style="${btn};opacity:.55;cursor:default">${lbl}<small>not logged in today</small></div>`;
        }).join('');
        const missing = ['kite', 'angel'].filter(b => !has[b]);
        document.getElementById('bsList').innerHTML = html + (missing.length
            ? `<button style="${btn};justify-content:center;font-weight:700;color:var(--primary)" onclick="bvrLoginOther()">＋ Log in to ${missing.map(b => NAME[b]).join(' / ')}</button>` : '')
            + `<button style="${btn};justify-content:center;font-weight:700;color:#dc2626;border-color:#fecaca" onclick="bvrLogoutAll()">🚪 Log out of all brokers</button>`;
    };

    // 👁 WCS (display only): exit-now depth gap per symbol, shared by Dashboard / Schedules / Manage — one call per ~5 s
    let WCS = null, WCS_AT = 0, WCS_BUSY = false;
    window.bvrWcs = function () {
        const id = sessionStorage.getItem('user_id');
        if (id && !WCS_BUSY && Date.now() - WCS_AT > 5000) {
            WCS_BUSY = true;
            fetch(`${BASE}/api/positions/wcs`, { headers: { 'X-User-ID': id } }).then(r => r.json())
                .then(d => { if (d.success) { WCS = d; WCS_AT = Date.now(); } }).catch(() => {}).finally(() => { WCS_BUSY = false; });
        }
        return WCS;
    };
    // ⌨️ Option+B (Alt+B on Windows) opens Switch broker from any page; Esc closes it
    document.addEventListener('keydown', e => {
        if (e.code === 'KeyB' && e.altKey && !e.metaKey && !e.ctrlKey && sessionStorage.getItem('user_id')) {
            e.preventDefault();
            if (document.getElementById('bsModal')) document.getElementById('bsModal').remove(); else window.openBrokerSwitch();
        } else if (e.key === 'Escape' && document.getElementById('bsModal')) document.getElementById('bsModal').remove();
    }, true);
    // remember the session this tab is on, every time the app opens
    if (sessionStorage.getItem('user_id')) window.bvrRemember();
})();
