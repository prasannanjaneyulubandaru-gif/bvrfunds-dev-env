/**
 * BVR Funds — Trading Page V2.1
 * Fixes:
 *  1. Equal 3-column layout (each 33.33%) — zoom proportional
 *  2. BUY/SELL opens basket_manager showDeployModal (order params + trail config)
 *  3. Options trail default OFF, Futures trail default ON (auto)
 *  4. LTP via server-side KiteTicker poll (/api/get-ltp-ws), REST fallback every 15s
 *  5. Max 6 expiry dates
 */

const TRADING_CONFIG = {
    backendUrl: window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
        ? 'http://localhost:5050'
        : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top')
};

const TradingState = {
    instrument: 'NIFTY',
    bias: 'BULLISH',
    play: 'THETA',   // THETA = sell mode (futures+hedge), DELTA = buy mode (pure option buy)
    lots: (() => { try { return Math.max(1, parseInt(localStorage.getItem('tp_lots')) || 1); } catch (e) { return 1; } })(),   // remembered across sessions and days
    expiryIndex: 0,
    optionChainData: null,
    futuresPanelData: null,
    chainRefreshTimer: null,
    futuresRefreshTimer: null,
    ltpPollTimer: null,
    ltpMap: {},
    subscribedTokens: [],
    _initialized: false,
    _sessionDead: false,   // circuit breaker — stops all polling on 401
};

/** Called on any 401 from trading APIs. Kills all timers and redirects to login. */
function _handleSessionExpired() {
    if (TradingState._sessionDead) return;
    TradingState._sessionDead = true;
    console.warn('[TradingPage] 401 received — stopping all polling, clearing session');
    tpStopAutoRefresh();
    sessionStorage.clear();
    setTimeout(() => window.location.reload(), 500);
}

const INDEX_TOKENS = { NIFTY: 256265, BANKNIFTY: 260105, SENSEX: 265, BANKEX: 274441 };   // SENSEX: BSE index, options on BFO
// spot token of the current underlying: index token, or the stock's NSE token (sent with the option chain)
const spotTok = () => INDEX_TOKENS[TradingState.instrument] || (TradingState.optionChainData || {}).spot_token;
const isStock = () => !INDEX_TOKENS[TradingState.instrument];
const MAX_EXPIRIES = 6;
// NFO / BFO toggle state: indices fixed by exchange, stocks follow the B: alias
function _syncExch() {
    const inst = String(TradingState.instrument || ''), info = (TradingState.stockInfo || {})[TradingState.stockBase] || {};
    const stock = isStock() && !info.index;           // other indices from the list are fixed like the buttons
    const ex = window.segOf(stock ? (inst.startsWith('B:') ? 'B:x' : 'x') : inst + '0');
    document.querySelectorAll('[data-exch]').forEach(b => {
        b.classList.toggle('tp-toggle-active', b.dataset.exch === ex);
        b.disabled = !stock || (b.dataset.exch === 'BFO' && !(((TradingState.stockInfo || {})[TradingState.stockBase] || {}).bse));
    });
}

// ─── INIT ─────────────────────────────────────────────────────
function initTradingPage() {
    if (TradingState._initialized) {
        fetchFuturesPanel();
        fetchOptionChain();
        fetchMargins();
        if (!TradingState.ltpPollTimer) tpStartAutoRefresh();
        return;
    }
    TradingState._initialized = true;
    console.log('[TradingPage] Init');
    bindTopBarControls();
    _syncFuturesPanelVisibility();
    renderBasket();
    fetchFuturesPanel();
    fetchOptionChain();
    fetchMargins();
    tpStartAutoRefresh();
}

// Navigating away — stop JS timers only.
// KiteTicker stays alive server-side until logout.
function destroyTradingPage() {
    tpStopAutoRefresh();
    TradingState._initialized = false;
}

// ─── TOP BAR ──────────────────────────────────────────────────
function bindTopBarControls() {
    document.querySelectorAll('[data-instrument]').forEach(btn => {
        btn.addEventListener('click', () => {
            TradingState.instrument = btn.dataset.instrument;
            TradingState.stockBase = null;
            document.querySelectorAll('[data-instrument]').forEach(b =>
                b.classList.toggle('tp-toggle-active', b === btn));
            const sel = document.getElementById('tpStock'); if (sel) { sel.value = ''; sel.classList.remove('tp-stock-on'); }
            const lotsInput = document.getElementById('tp-lots-input');
    if (lotsInput) {
        lotsInput.value = TradingState.lots;
        lotsInput.addEventListener('change', () => {
            TradingState.lots = Math.max(1, parseInt(lotsInput.value) || 1);
            lotsInput.value = TradingState.lots;
            try { localStorage.setItem('tp_lots', TradingState.lots); } catch (e) { /* */ }
        });
    }
    _syncExch();
            onStateChange();
        });
    });
    // NFO / BFO: fixed for indices; for a stock it picks NSE (RELIANCE) or BSE (B:RELIANCE) F&O
    document.querySelectorAll('[data-exch]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.disabled || !TradingState.stockBase) return;
            const base = TradingState.stockBase, info = (TradingState.stockInfo || {})[base] || {};
            if (btn.dataset.exch === 'BFO' && !info.bse) { alert(`${base} has no F&O on BSE`); return; }
            TradingState.instrument = (btn.dataset.exch === 'BFO' ? 'B:' : '') + base;
            _syncExch();
            onStateChange();
        });
    });
    // NIFTY 50 stock F&O — one dropdown (liquidity order from the server)
    const sel = document.getElementById('tpStock');
    if (sel) {
        sel.addEventListener('change', () => {
            if (!sel.value) return;
            TradingState.stockBase = sel.value;
            const keepBse = String(TradingState.instrument || '').startsWith('B:') && ((TradingState.stockInfo || {})[sel.value] || {}).bse;
            TradingState.instrument = (keepBse ? 'B:' : '') + sel.value;
            _syncExch();
            document.querySelectorAll('[data-instrument]').forEach(b => b.classList.remove('tp-toggle-active'));
            sel.classList.add('tp-stock-on');
            onStateChange();
        });
        fetch(`${TRADING_CONFIG.backendUrl}/api/trading/stock-list`, { headers: { 'X-User-ID': sessionStorage.getItem('user_id') } })
            .then(r => r.json()).then(d => {
                if (!d.success) return;
                TradingState.stockInfo = Object.fromEntries(d.stocks.map(x => [x.symbol, x]));
                sel.innerHTML = '<option value="">Stocks ▾</option>' + d.stocks.map(x => `<option value="${x.symbol}">${x.symbol}${x.index ? ' (index)' : ''} · lot ${x.lot}</option>`).join('');
            }).catch(() => {});
    }

    document.querySelectorAll('[data-bias]').forEach(btn => {
        btn.addEventListener('click', () => {
            TradingState.bias = btn.dataset.bias;
            document.querySelectorAll('[data-bias]').forEach(b =>
                b.classList.toggle('tp-toggle-active', b === btn));
            onStateChange();
        });
    });

    document.querySelectorAll('[data-play]').forEach(btn => {
        btn.addEventListener('click', () => {
            TradingState.play = btn.dataset.play;
            document.querySelectorAll('[data-play]').forEach(b =>
                b.classList.toggle('tp-toggle-active', b === btn));
            _syncFuturesPanelVisibility();
            onStateChange();
        });
    });

    _syncExch();

    const expirySelect = document.getElementById('tp-expiry-select');
    if (expirySelect) {
        expirySelect.addEventListener('change', () => {
            TradingState.expiryIndex = parseInt(expirySelect.value) || 0;
            fetchOptionChain();
        });
    }

}

/** THETA: hide the futures panel so Basket Manager spans both the futures
 *  column and its own (grid handled by the .tp-theta class in CSS).
 *  DELTA: show all three equal panels. Only the LAYOUT differs by play —
 *  the basket's functionality is identical in both. */
function _syncFuturesPanelVisibility() {
    // Futures now live at the top of the option chain; the middle column is
    // the Strategies panel in both THETA and DELTA.
    const tpMain = document.querySelector('#tradingPage .tp-main');
    if (tpMain) { tpMain.classList.remove('tp-theta'); tpMain.style.gridTemplateColumns = ''; }
    if (window.renderStrategies) window.renderStrategies();
}

function onStateChange() {
    TradingState.expiryIndex = 0;
    // Clear stale data so background fetches show loading spinner for the new instrument
    TradingState.optionChainData = null;
    TradingState.futuresPanelData = null;
    fetchOptionChain();
    fetchFuturesPanel();
}

// ─── LTP — SERVER-SIDE KITE TICKER ───────────────────────────

/** Tell the backend to subscribe these tokens on the shared KiteTicker.
 *  Starts the ticker if not running. Idempotent. */
async function subscribeTokens(tokens) {
    if (!tokens || !tokens.length) return;
    if (TradingState._sessionDead) return;  // circuit breaker
    try {
        const userId = sessionStorage.getItem('user_id');
        const resp = await fetch(`${TRADING_CONFIG.backendUrl}/api/trading/subscribe-tokens`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-ID': userId },
            body: JSON.stringify({ tokens })
        });
        if (resp.status === 401) { _handleSessionExpired(); return; }
        if (!resp.ok) return;
        const data = await resp.json();
        if (data.ticker_status) _updateTickerDot(data.ticker_status);
    } catch (_) { /* silent */ }
}

function _updateTickerDot(status) {
    const dot = document.getElementById('tp-ticker-dot');
    if (!dot) return;
    dot.className = 'tp-ticker-dot';
    if (status === 'connected') dot.classList.add('connected');
    else if (status === 'connecting') dot.classList.add('connecting');
    else if (status === 'error') dot.classList.add('error');
}

let _ltpInflight = false;
async function pollLTP() {
    if (TradingState._sessionDead) return;  // circuit breaker
    if (_ltpInflight || document.hidden) return;   // one request at a time; pause in background tabs
    const tokens = TradingState.subscribedTokens;
    if (!tokens.length) return;
    _ltpInflight = true;
    try {
        const userId = sessionStorage.getItem('user_id');
        const resp = await fetch(`${TRADING_CONFIG.backendUrl}/api/trading/ltp-ws`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-ID': userId },
            body: JSON.stringify({ tokens })
        });
        if (resp.status === 401) { _handleSessionExpired(); return; }
        if (!resp.ok) return;
        const data = await resp.json();
        if (!data.success) return;
        if (data.ticker_status) _updateTickerDot(data.ticker_status);
        // If ticker dropped (e.g. server restart), re-subscribe to reconnect
        if (data.ticker_status === 'disconnected') {
            subscribeTokens(tokens);
            return;
        }
        if (!data.ltp) return;
        Object.assign(TradingState.ltpMap, data.ltp);
        _patchChainLTP();
        _patchFuturesLTP();
        _patchBasketLTP();
        const spotToken = spotTok();
        if (TradingState.ltpMap[spotToken]) {
            updateSpotDisplay(TradingState.ltpMap[spotToken], TradingState.instrument);
        }
    } catch (_) { /* silent */ } finally { _ltpInflight = false; }
}

function _patchChainLTP() {
    document.querySelectorAll('.tp-chain-row').forEach(row => {
        const token = parseInt(row.dataset.token);
        const ltp = TradingState.ltpMap[token];
        if (ltp == null) return;
        if (+row.dataset.ltp === ltp && row.dataset.painted) return;
        row.dataset.ltp = ltp; row.dataset.painted = 1;
        const close = parseFloat(row.dataset.close);
        const nums = row.querySelector('.oc-nums');
        if (nums) nums.innerHTML = _ocNums(ltp, close);
        const c = _ocChg(ltp, close), nm = row.querySelector('.oc-name');
        if (nm) nm.className = `oc-name ${c.cls}`;
    });
}

function _patchFuturesLTP() {
    document.querySelectorAll('.tp-future-card[data-token]').forEach(card => {
        const ltp = TradingState.ltpMap[parseInt(card.dataset.token)];
        if (ltp == null || +card.dataset.ltp === ltp) return;
        card.dataset.ltp = ltp;
        const close = parseFloat(card.dataset.close), nums = card.querySelector('.oc-nums'), nm = card.querySelector('.oc-name');
        if (nums) nums.innerHTML = _ocNums(ltp, close);
        if (nm) nm.className = `oc-name ${_ocChg(ltp, close).cls}`;
    });
}

/** Live-patch each basket leg's LTP from the shared ticker map. Same data the
 *  option chain uses, so basket prices stay in lock-step with the chain. */
function _patchBasketLTP() {
    document.querySelectorAll('.tp-basket-ltp-val[data-token]').forEach(el => {
        const token = parseInt(el.dataset.token);
        if (!token) return;
        const ltp = TradingState.ltpMap[token];
        if (ltp == null) return;
        const newText = `₹${formatPrice(ltp)}`;
        if (el.textContent !== newText) el.textContent = newText;
    });
}

function _collectTokens() {
    const tokens = new Set([spotTok()].filter(Boolean));
    if (TradingState.optionChainData) TradingState.optionChainData.rows.forEach(r => tokens.add(r.token));
    if (TradingState.futuresPanelData) TradingState.futuresPanelData.futures.forEach(f => tokens.add(f.token));
    // Basket legs may sit on a different expiry/strike than the visible chain —
    // include their tokens so their LTP keeps ticking regardless of the view.
    if (window.BasketManager) {
        window.BasketManager.getOrders().forEach(o => { if (o.token) tokens.add(o.token); });
    }
    TradingState.subscribedTokens = [...tokens];
    // Register with shared server-side KiteTicker — starts it if needed, idempotent
    subscribeTokens(TradingState.subscribedTokens);
}

// ─── OPTION CHAIN ─────────────────────────────────────────────
async function fetchOptionChain() {
    if (TradingState._sessionDead) return;  // circuit breaker
    const panel = document.getElementById('tp-option-chain-body');
    if (!panel) return;
    // Only show loading placeholder on first load — not on background refresh
    if (!TradingState.optionChainData) {
        panel.innerHTML = '<tr><td colspan="4" class="tp-loading">Loading chain…</td></tr>';
    }

    try {
        const userId = sessionStorage.getItem('user_id');
        const resp = await fetch(`${TRADING_CONFIG.backendUrl}/api/trading/option-chain`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-ID': userId },
            body: JSON.stringify({
                instrument: TradingState.instrument,
                // THETA (sell): Bullish→PE, Bearish→CE  |  DELTA (buy): Bullish→CE, Bearish→PE
                option_type: (TradingState.play === 'DELTA')
                    ? (TradingState.bias === 'BULLISH' ? 'CE' : 'PE')
                    : (TradingState.bias === 'BULLISH' ? 'PE' : 'CE'),
                expiry_index: TradingState.expiryIndex,
                itm_strikes: 5,
                otm_strikes: TradingState.instrument === 'NIFTY' || TradingState.instrument === 'SENSEX' ? 45 : isStock() ? 30 : 80
            })
        });
        if (resp.status === 401) { _handleSessionExpired(); return; }
        const data = await resp.json();
        if (!data.success) throw new Error(data.error);
        TradingState.optionChainData = data;
        updateExpirySelector(data.available_expiries, data.expiry);
        updateSpotDisplay(data.spot, data.instrument);
        renderOptionChain(data);
        _collectTokens();
        if (window.renderStrategies) window.renderStrategies();
    } catch (err) {
        // Only replace content with error if there's nothing displayed yet
        if (!TradingState.optionChainData) {
            panel.innerHTML = `<tr><td colspan="4" class="tp-error">Error: ${err.message}</td></tr>`;
        }
    }
}

function updateExpirySelector(expiries, currentExpiry) {
    const sel = document.getElementById('tp-expiry-select');
    if (!sel) return;
    sel.innerHTML = '';
    expiries.slice(0, MAX_EXPIRIES).forEach((exp, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = formatExpiry(exp);
        if (exp === currentExpiry) opt.selected = true;
        sel.appendChild(opt);
    });
}

function formatExpiry(dateStr) {
    try {
        return new Date(dateStr).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
    } catch { return dateStr; }
}

function updateSpotDisplay(spot, instrument) {
    const el = document.getElementById('tp-spot-price');
    if (el) el.textContent = `${instrument} ₹${formatPrice(spot)}`;
    if (window.paintIndexTicker) window.paintIndexTicker();   // adds day change when known
}

// Kite-watchlist style row: strike · change · %change ▲▼ · LTP (green/red by day change).
// B / S appear on hover (tap on touch screens).
function _ocChg(ltp, close) {
    if (!(close > 0) || ltp == null) return { cls: '', abs: '', pct: '', arrow: '' };
    const d = ltp - close, up = d >= 0;
    return { cls: up ? 'oc-up' : 'oc-dn', abs: d.toFixed(1), pct: (100 * d / close).toFixed(1) + '%', arrow: up ? '⌃' : '⌄' };
}
function _ocNums(ltp, close) {
    const c = _ocChg(ltp, close);
    return `<span class="oc-abs">${c.abs}</span><span class="oc-pct">${c.pct}</span><span class="oc-arrow ${c.cls}">${c.arrow}</span>` +
           `<span class="oc-ltp ${c.cls || (ltp > 0 ? '' : 'oc-zero')}">${formatPrice(ltp)}</span>`;
}
function renderOptionChain(data) {
    const panel = document.getElementById('tp-option-chain-body');
    if (!panel) return;
    const optionType = data.option_type;
    panel.innerHTML = data.rows.map(row => {
        const ltp = TradingState.ltpMap[row.token] ?? row.ltp;
        const c = _ocChg(ltp, row.close);
        return `
        <tr class="tp-chain-row ${row.is_atm ? 'tp-row-atm' : ''} ${row.is_itm ? 'tp-row-itm' : 'tp-row-otm'}"
            data-symbol="${row.symbol}" data-token="${row.token}" data-close="${row.close ?? ''}"
            data-exchange="${row.exchange}" data-strike="${row.strike}" data-ltp="${ltp}"
            onclick="this.classList.toggle('oc-tap')">
            <td colspan="4"><div class="oc-row">
                <div class="oc-name ${c.cls}">
                    ${row.is_atm ? '<span class="tp-atm-badge">ATM</span>' : ''}
                    <span class="tp-strike-val">${row.strike.toLocaleString('en-IN')}</span>
                    <span class="oc-type">${optionType}</span>
                </div>
                <div class="oc-nums">${_ocNums(ltp, row.close)}</div>
                <div class="oc-act">
                    <button class="oc-b" title="Buy" onclick="event.stopPropagation();openOrderModal('${row.symbol}',${row.token},'${row.exchange}','BUY',+this.closest('tr').dataset.ltp,'${row.strike} ${optionType}',false)">B</button>
                    <button class="oc-s" title="Sell" onclick="event.stopPropagation();openOrderModal('${row.symbol}',${row.token},'${row.exchange}','SELL',+this.closest('tr').dataset.ltp,'${row.strike} ${optionType}',true)">S</button>
                    <button class="oc-d" title="Market depth" onclick="event.stopPropagation();MarketDepth.toggleRow(this.closest('tr'),'${row.strike} ${optionType}')">≡</button>
                </div>
            </div></td>
        </tr>`;
    }).join('') || '<tr><td colspan="4" class="tp-empty">No strikes found</td></tr>';
    if (window.MarketDepth) window.MarketDepth.reattach();   // keep an open depth panel across refreshes
}
// toggleChainRowAction removed — B/S buttons are now always visible inline

// ─── ORDER PARAMS MODAL ───────────────────────────────────────
function openOrderModal(symbol, token, exchange, txnType, ltp, label, trailDefaultOn) {
    if (!window.BasketManager || !window.BasketManager.showDeployModal) {
        console.warn('[TradingPage] BasketManager not ready');
        return;
    }

    // label is "<strike> CE/PE" for options, or a futures label like
    // "Current Month" — parseFloat yields the strike for options, NaN for futures.
    const parsedStrike = parseFloat(label);

    window.BasketManager.showDeployModal([{
        symbol,
        token,
        exchange,
        transaction_type: txnType,
        lots: TradingState.lots,
        last_price: ltp,
        label,
        strike: Number.isNaN(parsedStrike) ? null : parsedStrike,
    }], label);

    // Apply trail defaults after modal DOM renders
    setTimeout(() => _applyTrailDefaults(0, trailDefaultOn), 100);
}

function _applyTrailDefaults(index, defaultOn) {
    const checkbox = document.getElementById(`trailEnabled_${index}`);
    if (!checkbox) return;
    checkbox.checked = defaultOn;
    // Trigger the onchange handler defined in basket_manager.js
    checkbox.dispatchEvent(new Event('change'));
    if (defaultOn && window.selectTrailMode) {
        selectTrailMode(index, 'auto');
    }
}

// ─── FUTURES PANEL ────────────────────────────────────────────
async function fetchFuturesPanel() {
    if (TradingState._sessionDead) return;  // circuit breaker
    const panel = document.getElementById('tp-futures-body');
    if (!panel) return;
    if (!TradingState.futuresPanelData) {
        panel.innerHTML = '<div class="tp-loading">Loading futures…</div>';
    }

    try {
        const userId = sessionStorage.getItem('user_id');
        const resp = await fetch(`${TRADING_CONFIG.backendUrl}/api/trading/futures-panel`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-ID': userId },
            body: JSON.stringify({ instrument: TradingState.instrument })
        });
        if (resp.status === 401) { _handleSessionExpired(); return; }
        const data = await resp.json();
        if (!data.success) throw new Error(data.error);
        TradingState.futuresPanelData = data;
        renderFuturesPanel(data);
        _collectTokens();
    } catch (err) {
        if (!TradingState.futuresPanelData) {
            panel.innerHTML = `<div class="tp-error">Error: ${err.message}</div>`;
        }
    }
}

// Futures sit at the top of the option chain. Default side follows the bias:
// Bullish → BUY, Bearish → SELL.
function renderFuturesPanel(data) {
    const panel = document.getElementById('tp-futures-body');
    if (!panel) return;
    const defaultTxn = TradingState.bias === 'BULLISH' ? 'BUY' : 'SELL';
    const short = { 'Current Month': 'Near', 'Next Month': 'Next', 'Next-to-Next Month': 'Far' };
    panel.innerHTML = (data.futures || []).map(fut => {
        const ltp = TradingState.ltpMap[fut.token] ?? fut.ltp;
        const c = _ocChg(ltp, fut.close);
        return `
        <div class="tp-future-card oc-fut" data-token="${fut.token}" data-ltp="${ltp}" data-close="${fut.close ?? ''}"
             onclick="this.classList.toggle('oc-tap')">
            <div class="oc-row">
                <div class="oc-name ${c.cls}"><span class="tp-strike-val">${window.symTxt(fut.symbol)}</span>${window.exTag(fut.symbol)}
                    <span class="oc-type" title="${formatExpiry(fut.expiry)}">FUT · ${short[fut.label] || fut.label}</span></div>
                <div class="oc-nums">${_ocNums(ltp, fut.close)}</div>
                <div class="oc-act">
                    <button class="${defaultTxn === 'BUY' ? 'oc-b' : 'oc-s'}" title="${defaultTxn}"
                        onclick="event.stopPropagation();openOrderModal('${fut.symbol}',${fut.token},'${fut.exchange}','${defaultTxn}',+this.closest('.tp-future-card').dataset.ltp,'${fut.symbol}',true)">${defaultTxn === 'BUY' ? 'B' : 'S'}</button>
                    <button class="oc-d" title="Market depth" onclick="event.stopPropagation();MarketDepth.toggleCard(this.closest('.tp-future-card'),'${fut.symbol}','${fut.exchange}','${fut.symbol}')">≡</button>
                </div>
            </div>
        </div>`;
    }).join('');
    if (window.MarketDepth) window.MarketDepth.reattach();   // keep an open depth panel across refreshes
}

// ─── BASKET RIGHT PANEL ───────────────────────────────────────
// Mirrors BasketManager state — synced every 500ms
function renderBasket() {
    const container = document.getElementById('tp-basket-items');
    const emptyMsg  = document.getElementById('tp-basket-empty');
    const deployBtn = document.getElementById('tp-deploy-btn');
    const clearBtn  = document.getElementById('tp-clear-basket-btn');
    if (!container) return;

    const orders = window.BasketManager ? window.BasketManager.getOrders() : [];

    if (!orders.length) {
        container.innerHTML = '';
        try { sessionStorage.removeItem('bvr_basket_strategy'); sessionStorage.removeItem('bvr_basket_dir'); } catch (e) { /* */ }
        if (emptyMsg) emptyMsg.classList.remove('hidden');
        if (deployBtn) deployBtn.disabled = true;
        if (clearBtn)  clearBtn.disabled  = true;
        clearMarginDisplay();
        return;
    }

    if (emptyMsg) emptyMsg.classList.add('hidden');
    // Deploy stays disabled until margin check confirms sufficient funds.
    // fetchBasketMargin → _updateInsufficientBanner(false) will re-enable it.
    if (deployBtn) { deployBtn.disabled = true; deployBtn.style.opacity = '0.4'; }
    if (clearBtn)  clearBtn.disabled  = false;

    let stratName = '';
    try { stratName = sessionStorage.getItem('bvr_basket_strategy') || ''; } catch (e) { /* */ }
    let stratDir = '';
    try { stratDir = sessionStorage.getItem('bvr_basket_dir') || ''; } catch (e) { /* */ }
    container.innerHTML = (stratName ? `<div class="bk-strat${stratDir ? ' bk-strat-' + stratDir : ''}">Strategy · <b>${stratName}</b>
            <button title="Forget label" onclick="sessionStorage.removeItem('bvr_basket_strategy');sessionStorage.removeItem('bvr_basket_dir');renderBasket()">✕</button></div>` : '')
        + orders.map((item, pos) => {
        const sym  = item.tradingsymbol;
        const txn  = item.transaction_type;
        const isOption = /(?:CE|PE)$/.test(sym);
        const isBuy = txn === 'BUY';
        const under = (sym.match(/^[A-Z]+/) || [sym])[0];
        const kind = isOption ? sym.slice(-2) : 'FUT';
        const strikeTxt = (item.strike != null) ? Number(item.strike).toLocaleString('en-IN') : '';
        // Hedge legs: moving towards ITM narrows the wing → less margin (shown as a tooltip)
        const tip = (isOption && isBuy) ? ` · towards ITM = less margin (${sym.endsWith('PE') ? '►' : '◄'})` : '';
        const liveLtp = (item.token != null && TradingState.ltpMap[item.token] != null)
            ? TradingState.ltpMap[item.token] : item.last_price;
        const ltpTxt = (liveLtp != null && liveLtp !== '') ? `\u20b9${formatPrice(liveLtp)}` : '—';
        const strikeCtl = isOption ? `
                <div class="tp-stepper bk-strike" title="Strike${tip}">
                    <button onclick="tpShiftStrike('${sym}','${txn}',-1)">◂</button>
                    <span class="tp-stepper-val" data-sk-key="${sym}|${txn}">${strikeTxt}</span>
                    <button onclick="tpShiftStrike('${sym}','${txn}',1)">▸</button>
                </div>` : '';

        return `
        <div class="tp-basket-item bk ${isBuy ? 'bk-buy' : 'bk-sell'}" oncontextmenu="return tpLegMenu(event,'${sym}','${txn}')">
            <div class="bk-top">
                <span class="bk-side">${isBuy ? 'B' : 'S'}</span>
                <span class="bk-name" title="${sym} · leg ${pos + 1} in deploy order · right-click to move">
                    ${isOption ? `<b>${strikeTxt}</b> ${kind}` : `<b>${window.symTxt(under)}</b> FUT`}
                    <small>${window.symTxt(isOption ? under : sym)}</small>${window.exTag(sym)}</span>
                <span class="tp-basket-ltp-val bk-ltp" data-token="${item.token || ''}">${ltpTxt}</span>
                <button class="tp-basket-remove" title="Remove" onclick="tpRemoveBasketItem('${sym}','${txn}')">✕</button>
            </div>
            <div class="bk-bot">
                <div class="tp-stepper bk-lots" title="Lots">
                    <button onclick="tpStepLots('${sym}','${txn}',-1)">−</button>
                    <input class="tp-stepper-input" type="number" min="1" value="${item.lots}"
                           onchange="tpSetLots('${sym}','${txn}',this.value)" />
                    <button onclick="tpStepLots('${sym}','${txn}',1)">+</button>
                </div>
                ${strikeCtl}
                <span class="bk-meta">${item.product} · ${item.order_type === 'MARKET' ? 'MKT' : item.order_type}</span>
                <span class="bk-move">
                    <button title="Deploy earlier" ${pos === 0 ? 'disabled' : ''} onclick="tpMoveLeg('${sym}','${txn}','up')">▴</button>
                    <button title="Deploy later" ${pos === orders.length - 1 ? 'disabled' : ''} onclick="tpMoveLeg('${sym}','${txn}','down')">▾</button>
                </span>
            </div>
            ${(isOption && isBuy) ? `<div class="bk-hint">${sym.endsWith('PE') ? '▸' : '◂'} towards ITM · less margin</div>` : ''}
            ${item._trailConfig ? `<div class="tp-basket-label">🎯 ${item._trailConfig.mode} · ${item._trailConfig.trailPoints}pts</div>` : ''}
        </div>`;
    }).join('');

    _syncBulkBar(orders);
    scheduleMarginRefresh();
}

// ── Leg order (deploy sequence) ───────────────────────────────
function tpMoveLeg(symbol, txnType, where) {
    _closeLegMenu();
    if (window.BasketManager && window.BasketManager.move(symbol, txnType, where)) renderBasket();
}

function _closeLegMenu() {
    const m = document.getElementById('tp-leg-menu');
    if (m) m.remove();
}

function tpLegMenu(ev, symbol, txnType) {
    ev.preventDefault();
    _closeLegMenu();
    const orders = window.BasketManager ? window.BasketManager.getOrders() : [];
    const i = orders.findIndex(o => o.tradingsymbol === symbol && o.transaction_type === txnType);
    const last = orders.length - 1;
    const item = (label, where, off) =>
        `<button ${off ? 'disabled' : ''} onclick="tpMoveLeg('${symbol}','${txnType}','${where}')">${label}</button>`;
    const m = document.createElement('div');
    m.id = 'tp-leg-menu';
    m.className = 'tp-leg-menu';
    m.innerHTML = `<div class="tp-leg-menu-h">${symbol} · ${txnType}</div>`
        + item('Move to top', 'top', i <= 0) + item('Move up', 'up', i <= 0)
        + item('Move down', 'down', i >= last) + item('Move to bottom', 'bottom', i >= last);
    m.style.left = Math.min(ev.clientX, window.innerWidth - 200) + 'px';
    m.style.top = Math.min(ev.clientY, window.innerHeight - 170) + 'px';
    document.body.appendChild(m);
    return false;
}
document.addEventListener('click', e => { if (!e.target.closest || !e.target.closest('#tp-leg-menu')) _closeLegMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') _closeLegMenu(); });
window.tpMoveLeg = tpMoveLeg;
window.tpDeployConfirmed = tpDeployConfirmed;
window.tpLegMenu = tpLegMenu;

// ── Lots editing ──────────────────────────────────────────────
function tpStepLots(symbol, txnType, delta) {
    if (!window.BasketManager) return;
    const o = window.BasketManager.getOrder(symbol, txnType);
    if (!o) return;
    window.BasketManager.updateLots(symbol, txnType, (parseInt(o.lots) || 1) + delta);
    renderBasket();
}

function tpSetLots(symbol, txnType, value) {
    if (!window.BasketManager) return;
    window.BasketManager.updateLots(symbol, txnType, value);
    renderBasket();
}

// ── Bulk lots + bulk product (every leg at once) ──────────────
function _syncBulkBar(orders) {
    const bar = document.getElementById('tp-basket-bulk');
    if (!bar) return;
    // Basket-level controls (lots + MIS/NRML) are useful from the first leg.
    if (!orders || orders.length < 1) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');

    const input = document.getElementById('tp-bulk-lots');
    if (input && document.activeElement !== input) {
        const lotsSet = new Set(orders.map(o => parseInt(o.lots) || 1));
        const sets = window.BasketManager.sets ? window.BasketManager.sets() : [...lotsSet][0];
        input.value = sets;                       // mixed lots (ratios): the number of sets, e.g. 1 : 1 : 2 × 3
        const lbl = document.querySelector('#tp-basket-bulk .tp-bulk-lots-group .tp-bulk-label');
        if (lbl) lbl.textContent = lotsSet.size === 1 ? 'All legs · lots' : `All legs · sets (${orders.map(o => (parseInt(o.lots) || 1) / sets).join(':')})`;
    }

    // Highlight the active product. If legs are mixed, neither button is active.
    const prodSet = new Set(orders.map(o => o.product));
    const active = prodSet.size === 1 ? [...prodSet][0] : null;
    document.querySelectorAll('#tp-bulk-product button').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.product === active);
    });
}

/** Flip every leg in the basket to MIS (intraday) or NRML (overnight). */
function tpBulkSetProduct(product) {
    if (!window.BasketManager) return;
    window.BasketManager.setAllProduct(product);
    renderBasket();   // re-renders per-leg "PRODUCT · TYPE" tags + re-checks margin
}

function tpBulkStepLots(delta) {
    if (!window.BasketManager) return;
    window.BasketManager.stepAllLots(delta);
    renderBasket();
}

function tpBulkSetLots(value) {
    if (!window.BasketManager) return;
    const n = parseInt(value);
    if (!n || n < 1) return;
    window.BasketManager.setAllLots(n);
    renderBasket();
}

// ── Strike shifting (in place, re-checks margin) ──────────────
const _shiftInFlight = new Set();
async function tpShiftStrike(symbol, txnType, steps) {
    if (!window.BasketManager) return;
    const key = `${symbol}|${txnType}`;
    if (_shiftInFlight.has(key)) return;          // guard double-clicks
    _shiftInFlight.add(key);

    // Disable this leg's strike buttons while resolving
    document.querySelectorAll(`[data-sk-key="${key}"]`).forEach(el => {
        const stepper = el.closest('.tp-stepper');
        if (stepper) stepper.querySelectorAll('button').forEach(b => b.disabled = true);
        el.textContent = '…';
    });

    try {
        const userId = sessionStorage.getItem('user_id');
        const resp = await fetch(`${TRADING_CONFIG.backendUrl}/api/strategy/shift-strike`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-ID': userId },
            body: JSON.stringify({ tradingsymbol: symbol, steps })
        });
        if (resp.status === 401) { _handleSessionExpired(); return; }
        const data = await resp.json();
        if (!data.success) {
            _tpToast(data.error || 'Could not shift strike', 'error');
            renderBasket();
            return;
        }
        const res = window.BasketManager.replaceSymbol(symbol, txnType, {
            tradingsymbol: data.tradingsymbol,
            token: data.token,
            strike: data.strike,
            last_price: data.last_price
        });
        if (!res.ok) {
            _tpToast(res.error || 'Could not update leg', 'error');
        }
        // Re-subscribe the new token for live LTP, refresh UI + margin.
        if (data.token) subscribeTokens([data.token]);
        renderBasket();
        updateBasketCountDisplay();
    } catch (e) {
        _tpToast('Strike shift error: ' + e.message, 'error');
        renderBasket();
    } finally {
        _shiftInFlight.delete(key);
    }
}

function _tpToast(msg, type) {
    if (window.BasketManager && window.BasketManager.showToast) {
        window.BasketManager.showToast(msg, type);
    } else {
        console.warn('[TradingPage]', msg);
    }
}

function tpRemoveBasketItem(symbol, txnType) {
    if (window.BasketManager) window.BasketManager.removeOrder(symbol, txnType);
    renderBasket(); updateBasketCountDisplay();
}

function tpClearBasket() {
    if (window.BasketManager) window.BasketManager.clearBasket();
    renderBasket(); updateBasketCountDisplay();
}

function _startBasketSync() {
    setInterval(() => {
        const newCount = window.BasketManager ? window.BasketManager.getCount() : 0;
        const displayed = document.querySelectorAll('#tp-basket-items .tp-basket-item').length;
        if (newCount !== displayed) { renderBasket(); updateBasketCountDisplay(); }
    }, 500);
}

// ─── MARGIN ───────────────────────────────────────────────────
let _marginTimer = null;
function scheduleMarginRefresh() {
    clearTimeout(_marginTimer);
    _marginTimer = setTimeout(fetchBasketMargin, 700);
}

async function fetchBasketMargin() {
    const orders = window.BasketManager ? window.BasketManager.getOrders() : [];
    if (!orders.length) { clearMarginDisplay(); return; }
    const marginEl = document.getElementById('tp-margin-required');
    const availEl  = document.getElementById('tp-margin-available');
    const statusEl = document.getElementById('tp-margin-status');
    if (marginEl) marginEl.textContent = '…';
    try {
        const userId = sessionStorage.getItem('user_id');
        const resp = await fetch(`${TRADING_CONFIG.backendUrl}/api/strategy/check-basket-margin`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-ID': userId },
            body: JSON.stringify({ orders })
        });
        const data = await resp.json();
        if (data.success) {
            if (marginEl) marginEl.textContent = `₹${formatPrice(data.total_required)}`;
            if (availEl)  availEl.textContent  = `₹${formatPrice(data.available_balance)}`;
            if (statusEl) {
                statusEl.textContent  = data.sufficient ? '✓ Sufficient' : '✗ Insufficient';
                statusEl.className    = `tp-margin-status ${data.sufficient ? 'tp-margin-ok' : 'tp-margin-nok'}`;
            }
            _updateInsufficientBanner(!data.sufficient);
        }
    } catch (_) { if (marginEl) marginEl.textContent = 'Error'; }
}

/** Show or hide the red insufficient-funds banner above the Deploy button */
function _updateInsufficientBanner(show) {
    const bannerId = 'tp-insufficient-banner';
    let banner = document.getElementById(bannerId);
    const deployBtn = document.getElementById('tp-deploy-btn');

    if (show) {
        if (!banner) {
            banner = document.createElement('div');
            banner.id = bannerId;
            banner.style.cssText = `
                background:#dc2626;color:#fff;font-size:12px;font-weight:700;
                text-align:center;padding:8px 12px;border-radius:6px;margin-bottom:6px;
                letter-spacing:.02em;`;
            banner.textContent = '✗ Insufficient funds — add margin before deploying';
            if (deployBtn && deployBtn.parentNode) {
                deployBtn.parentNode.insertBefore(banner, deployBtn);
            }
        }
        // Always keep deploy locked when insufficient
        if (deployBtn) { deployBtn.disabled = true; deployBtn.style.opacity = '0.4'; }
    } else {
        if (banner) banner.remove();
        // Only unlock if basket has items — margin check confirmed sufficient
        const orders = window.BasketManager ? window.BasketManager.getOrders() : [];
        if (deployBtn && orders.length > 0) {
            deployBtn.disabled = false;
            deployBtn.style.opacity = '';
        }
    }
}

async function fetchMargins() {
    try {
        const userId = sessionStorage.getItem('user_id');
        const resp = await fetch(`${TRADING_CONFIG.backendUrl}/api/trading/margins`, {
            headers: { 'X-User-ID': userId }
        });
        const data = await resp.json();
        const availEl = document.getElementById('tp-margin-available');
        if (data.success && availEl) availEl.textContent = `₹${formatPrice(data.available)}`;
    } catch (_) {}
}

function clearMarginDisplay() {
    const marginEl = document.getElementById('tp-margin-required');
    const statusEl = document.getElementById('tp-margin-status');
    if (marginEl) marginEl.textContent = '—';
    if (statusEl) { statusEl.textContent = ''; statusEl.className = 'tp-margin-status'; }
    _updateInsufficientBanner(false);
}

// ─── DEPLOY ───────────────────────────────────────────────────
function tpCancelDeploy() {
    const c = document.getElementById('tp-deploy-confirm');
    if (c) c.remove();
    const btn = document.getElementById('tp-deploy-btn');
    if (btn) btn.style.display = '';
}
window.tpCancelDeploy = tpCancelDeploy;

// Deploy All never fires on one click: it opens a confirm box listing the legs.
function tpDeployBasket() {
    if (!window.BasketManager) return;
    const orders = window.BasketManager.getOrders();
    if (!orders.length) return;
    tpCancelDeploy();
    const btn = document.getElementById('tp-deploy-btn');
    const box = document.createElement('div');
    box.id = 'tp-deploy-confirm';
    box.className = 'bk-confirm';
    box.innerHTML = `<div class="bk-confirm-h">Place ${orders.length} order${orders.length > 1 ? 's' : ''} at market?</div>`
        + orders.map(o => `<div class="bk-confirm-row"><span class="${o.transaction_type === 'BUY' ? 'tp-ltp-buy' : 'tp-ltp-sell'}">${o.transaction_type}</span>
            <span>${o.tradingsymbol}</span><span>${o.lots} lot${o.lots > 1 ? 's' : ''}</span></div>`).join('')
        + `<div class="bk-confirm-btns"><button class="tp-clear-btn" onclick="tpCancelDeploy()">Cancel</button>
            <button class="tp-deploy-btn" onclick="tpCancelDeploy();tpDeployConfirmed()">Confirm deploy</button></div>`;
    btn.style.display = 'none';
    btn.parentNode.insertBefore(box, btn);
}

async function tpDeployConfirmed() {
    if (!window.BasketManager) return;
    const orders = window.BasketManager.getOrders();
    if (!orders.length) return;

    const btn   = document.getElementById('tp-deploy-btn');
    const panel = document.getElementById('tp-deploy-result');
    if (btn) { btn.disabled = true; btn.textContent = 'Deploying…'; }

    // Delegate entirely to BasketManager.deploy() so that _trailConfig on each
    // order is read and auto/manual trailing is started after placement.
    // The old raw fetch bypassed this and ignored all trail settings.
    await window.BasketManager.deploy(
        // onProgress
        (msg) => {
            if (panel) panel.innerHTML = `<div class="tp-deploy-summary">${msg}</div>`;
        },
        // onComplete
        (summary) => {
            if (panel) {
                panel.innerHTML = `
                    <div class="tp-deploy-summary">
                        <span>✓ ${summary.successful} placed</span>
                        ${summary.failed > 0 ? `<span class="tp-fail-count">✗ ${summary.failed} failed</span>` : ''}
                        ${summary.trailResults && summary.trailResults.autoStarted.length > 0
                            ? `<span class="tp-trail-ok">🤖 ${summary.trailResults.autoStarted.length} auto-trail started</span>`
                            : ''}
                        ${summary.trailResults && summary.trailResults.manualStarted.length > 0
                            ? `<span class="tp-trail-ok">🎯 ${summary.trailResults.manualStarted.length} manual SL placed</span>`
                            : ''}
                    </div>
                    ${(summary.results || []).map(r => `
                        <div class="tp-result-row ${r.success ? 'tp-result-ok' : 'tp-result-fail'}">
                            <span>${r.symbol}</span><span>${r.status}</span>
                            ${r.order_id ? `<span class="tp-order-id">#${r.order_id}</span>` : ''}
                            ${r.error ? `<span>${r.error}</span>` : ''}
                        </div>`).join('')}`;
                setTimeout(() => { if (panel) panel.innerHTML = ''; }, 8000);
            }
            // BasketManager.deploy() clears the basket internally — just re-render
            renderBasket();
            updateBasketCountDisplay();
        },
        // onError
        (errMsg) => {
            if (panel) panel.innerHTML = `<div class="tp-deploy-error">${errMsg}</div>`;
        }
    );

    if (btn) { btn.disabled = false; btn.textContent = 'Deploy All'; }
}

// ─── AUTO-REFRESH ─────────────────────────────────────────────
// Named tp* so they can't clash with dashboard.js's startAutoRefresh/stopAutoRefresh
// (same global names used to override the Dashboard's and stack timers on every visit).
function tpStartAutoRefresh() {
    tpStopAutoRefresh();   // never run two sets of timers
    _startBasketSync();
    // Prices come from the server's live-feed cache (no Kite call), so read it
    // every 0.4 s — effectively streaming. Option list itself refreshes every 15 s.
    TradingState.ltpPollTimer        = setInterval(pollLTP, 400);
    TradingState.chainRefreshTimer   = setInterval(() => { if (TradingState.optionChainData) fetchOptionChain(); }, 15000);
    TradingState.futuresRefreshTimer = setInterval(fetchFuturesPanel, 10000);
    TradingState.marginsTimer        = setInterval(fetchMargins, 30000);
}

function tpStopAutoRefresh() {
    clearInterval(TradingState.ltpPollTimer);
    clearInterval(TradingState.chainRefreshTimer);
    clearInterval(TradingState.futuresRefreshTimer);
    clearInterval(TradingState.marginsTimer);
    TradingState.ltpPollTimer = TradingState.chainRefreshTimer =
        TradingState.futuresRefreshTimer = TradingState.marginsTimer = null;
}

// ─── HELPERS ──────────────────────────────────────────────────
function formatPrice(val) {
    if (val == null || val === 0) return '0.00';
    return parseFloat(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ─── EXPOSE ───────────────────────────────────────────────────
window.TradingPage          = { init: initTradingPage, destroy: destroyTradingPage };
window.openOrderModal       = openOrderModal;
window.tpRemoveBasketItem   = tpRemoveBasketItem;
window.tpClearBasket        = tpClearBasket;
window.tpDeployBasket       = tpDeployBasket;
window.tpStepLots           = tpStepLots;
window.tpSetLots            = tpSetLots;
window.tpBulkStepLots       = tpBulkStepLots;
window.tpBulkSetLots        = tpBulkSetLots;
window.tpBulkSetProduct     = tpBulkSetProduct;
window.tpShiftStrike        = tpShiftStrike;

console.log('[TradingPage] v2.1 loaded');

// ── Keep each panel's scroll position across live re-renders ──────────────
// Option chain, strategies and basket are rebuilt every few hundred ms; a rebuild
// can momentarily shorten the content and snap the panel back to the top.
// Only the user's own scrolling (wheel / touch / keys / drag) moves the saved position.
(function () {
    let userAt = 0;
    const mark = () => { userAt = Date.now(); };
    ['wheel', 'touchmove', 'keydown', 'pointerdown'].forEach(ev => document.addEventListener(ev, mark, { passive: true, capture: true }));
    const userRecent = () => Date.now() - userAt < 900;
    function guard(el) {
        if (el._keepScroll) return;
        el._keepScroll = true;
        el._keep = el.scrollTop;
        el.addEventListener('scroll', () => { if (userRecent()) el._keep = el.scrollTop; }, { passive: true });
        const restore = () => { if (!userRecent() && Math.abs(el.scrollTop - el._keep) > 1) el.scrollTop = el._keep; };
        new MutationObserver(() => { restore(); requestAnimationFrame(restore); })
            .observe(el, { childList: true, subtree: true });
    }
    function scan() { document.querySelectorAll('.tp-panel-scroll, .tp-basket-scroll').forEach(guard); }
    document.addEventListener('DOMContentLoaded', scan);
    setInterval(scan, 2000);
})();
