// Header index ticker (NIFTY 50 / NIFTY BANK) with day change, green/red like Kite.
// Also adds the change to the spot chip on the Option Chain page. Read-only.
(function () {
    const API = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:5050' : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top');
    const LABEL = { NIFTY: 'NIFTY 50', BANKNIFTY: 'NIFTY BANK', SENSEX: 'SENSEX', BANKEX: 'BANKEX', FINNIFTY: 'FINNIFTY', MIDCPNIFTY: 'MIDCPNIFTY', NIFTYNXT50: 'NIFTY NEXT 50' };
    window.IDX = window.IDX || {};
    // header pins: which indices / stocks show in the top bar (Settings → Header), saved in this browser
    const DEF_PINS = ['NIFTY', 'BANKNIFTY', 'SENSEX'];
    function pins() { try { const p = JSON.parse(localStorage.getItem('bvr_pins') || 'null'); return Array.isArray(p) ? p : DEF_PINS; } catch (e) { return DEF_PINS; } }
    window.bvrPins = pins;
    window.bvrSetPins = p => { try { localStorage.setItem('bvr_pins', JSON.stringify(p)); } catch (e) { /* */ } tick(); paint(); };
    const f2 = v => Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    function piece(name, d, short) {
        if (!d || d.ltp == null) return '';
        const up = (d.change || 0) >= 0, cls = d.change == null ? '' : up ? 'idx-up' : 'idx-dn';
        const chg = d.change == null ? '' : `<span class="idx-chg ${cls}">${up ? '+' : ''}${f2(d.change)} (${up ? '+' : ''}${d.change_pct.toFixed(2)}%)</span>`;
        return `<span class="idx-item"><span class="idx-name">${short ? name : (LABEL[name] || name)}</span> <span class="idx-ltp ${cls}">${f2(d.ltp)}</span> ${chg}${!short && window.bvrZoneBadge ? bvrZoneBadge(name) : ''}</span>`;
    }
    function paint() {
        const el = document.getElementById('idxTicker');
        const chip = document.getElementById('tp-spot-price');
        const inst = (typeof TradingState !== 'undefined') && TradingState.instrument;
        if (chip && inst && IDX[inst]) chip.innerHTML = piece(inst, IDX[inst], true);
        if (el) el.innerHTML = pins().map(n => piece(n, IDX[n])).join('');
    }
    async function tick() {
        const uid = sessionStorage.getItem('user_id');
        if (!uid || document.hidden) return;
        try {
            const extra = pins().filter(n => !LABEL[n]).join(',');
            const r = await fetch(`${API}/api/trading/index-ticker${extra ? '?extra=' + encodeURIComponent(extra) : ''}`, { headers: { 'X-User-ID': uid } });
            const j = await r.json();
            if (j.success) { Object.assign(IDX, j.indices); paint(); }
        } catch (e) { /* keep last */ }
    }
    window.paintIndexTicker = paint;
    window.bvrTickNow = tick;
    setInterval(tick, 2000);
    document.addEventListener('DOMContentLoaded', () => setTimeout(tick, 800));

    // Collapsible sidebar (desktop) — more room for the pages
    window.toggleSidebar = () => {
        const on = !document.body.classList.contains('sb-collapsed');
        document.body.classList.toggle('sb-collapsed', on);
        try { localStorage.setItem('bvr_sb_collapsed', on ? '1' : ''); } catch (e) { /* private mode */ }
        window.dispatchEvent(new Event('resize'));
    };
    try { localStorage.removeItem('bvr_sb_collapsed'); } catch (e) { /* sidebar toggle removed */ }
})();
