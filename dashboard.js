// Dashboard Module - dashboard.js (Privacy Mode - Clean Version)

const DASHBOARD_CONFIG = {
    backendUrl: window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' 
        ? 'http://localhost:5050' 
        : (location.hostname.startsWith('v2.') ? location.origin : 'https://bvrfunds.top'),
    // The server caches Kite data per user and re-prices P&L from the live
    // feed, so 1 s polling here never multiplies Kite API calls.
    positionsRefreshInterval: 1000,  // 1 second
    ordersRefreshInterval: 3000,     // 3 seconds
    pnlRefreshInterval: 1000         // 1 second
};

let dashboardState = {
    positionsInterval: null,
    ordersInterval: null,
    pnlInterval: null,
    isInitialized: false,
    privacyMode: true, // Default to ON for privacy
    originalData: {
        pnl: null,
        positions: null,
        orders: null
    }
};

function initializeDashboard() {
    console.log('✅ Initializing Dashboard module');
    
    const userId = sessionStorage.getItem('userid') || sessionStorage.getItem('userId') || sessionStorage.getItem('user_id');
    console.log('User ID:', userId);
    
    if (!userId) {
        console.warn('⚠️ User ID not found in sessionStorage!');
        showDashboardError('Please login to view dashboard');
        return;
    }
    
    // Privacy mode defaults to ON, only turn OFF if explicitly set
    const savedPrivacyMode = localStorage.getItem('dashboardPrivacyMode');
    if (savedPrivacyMode === 'false') {
        dashboardState.privacyMode = false;
    } else {
        dashboardState.privacyMode = true; // Default to ON
        if (!savedPrivacyMode) {
            localStorage.setItem('dashboardPrivacyMode', 'true');
        }
    }
    updatePrivacyButtonUI();
    
    loadPnlSummary();
    loadDashboardPositions();
    loadDashboardOrders();
    
    startAutoRefresh();
    
    dashboardState.isInitialized = true;
}

function togglePrivacyMode() {
    dashboardState.privacyMode = !dashboardState.privacyMode;
    localStorage.setItem('dashboardPrivacyMode', dashboardState.privacyMode);
    updatePrivacyButtonUI();
    
    if (dashboardState.originalData.pnl) {
        displayPnlSummary(dashboardState.originalData.pnl);
    }
    if (dashboardState.originalData.positions) {
        displayDashboardPositions(
            dashboardState.originalData.positions.net,
            dashboardState.originalData.positions.day
        );
    }
    if (dashboardState.originalData.orders) {
        displayDashboardOrders(dashboardState.originalData.orders);
    }
    
    console.log(`🔐 Privacy mode ${dashboardState.privacyMode ? 'enabled' : 'disabled'}`);
}

function updatePrivacyButtonUI() {
    const toggleBtn = document.getElementById('privacyToggleBtn');
    const icon = document.getElementById('privacyIcon');
    const text = document.getElementById('privacyText');
    
    if (!toggleBtn || !icon || !text) return;
    
    if (dashboardState.privacyMode) {
        toggleBtn.className = 'px-4 py-2 rounded-lg font-semibold text-sm shadow-lg transition-all hover:scale-105 bg-blue-600 text-white hover:bg-blue-700';
        toggleBtn.style.background = '';
        icon.textContent = '🔒';
        text.textContent = 'Private Mode ON';
    } else {
        toggleBtn.className = 'px-4 py-2 rounded-lg font-semibold text-sm shadow-lg transition-all hover:scale-105 text-white';
        toggleBtn.style.background = '#DC2626';           // 🔴 values visible
        icon.textContent = '👁️';
        text.textContent = 'Private Mode OFF';
    }
}

function maskValue(value, type = 'currency') {
    if (!dashboardState.privacyMode) return value;
    
    if (type === 'currency') {
        return '₹***.**';
    } else if (type === 'number') {
        return '****';
    } else if (type === 'symbol') {
        if (!value) return '****';
        return value.charAt(0) + '*'.repeat(Math.max(value.length - 1, 3));
    }
    
    return '****';
}

function startAutoRefresh() {
    if (dashboardState.positionsInterval) clearInterval(dashboardState.positionsInterval);
    if (dashboardState.ordersInterval) clearInterval(dashboardState.ordersInterval);
    if (dashboardState.pnlInterval) clearInterval(dashboardState.pnlInterval);
    
    dashboardState.pnlInterval = setInterval(() => loadPnlSummary(), DASHBOARD_CONFIG.pnlRefreshInterval);
    dashboardState.positionsInterval = setInterval(() => loadDashboardPositions(), DASHBOARD_CONFIG.positionsRefreshInterval);
    dashboardState.ordersInterval = setInterval(() => loadDashboardOrders(), DASHBOARD_CONFIG.ordersRefreshInterval);
    
    console.log('🔄 Auto-refresh started');
}

function stopAutoRefresh() {
    if (dashboardState.positionsInterval) clearInterval(dashboardState.positionsInterval);
    if (dashboardState.ordersInterval) clearInterval(dashboardState.ordersInterval);
    if (dashboardState.pnlInterval) clearInterval(dashboardState.pnlInterval);
    dashboardState.positionsInterval = null;
    dashboardState.ordersInterval = null;
    dashboardState.pnlInterval = null;
    console.log('⏹️ Auto-refresh stopped');
}

async function loadPnlSummary() {
    if (loadPnlSummary._busy) return;          // skip if the last call is still running
    loadPnlSummary._busy = true;
    try { return await _loadPnlSummary(); } finally { loadPnlSummary._busy = false; }
}
async function _loadPnlSummary() {
    try {
        const userId = sessionStorage.getItem('userid') || sessionStorage.getItem('userId') || sessionStorage.getItem('user_id');
        
        if (!userId) {
            showPnlError('User session not found');
            return;
        }
        
        const response = await fetch(`${DASHBOARD_CONFIG.backendUrl}/api/dashboard/pnl-summary`, {
            method: 'GET',
            headers: {
                'X-User-ID': userId,
                'Content-Type': 'application/json'
            }
        });
        
        if (response.status === 401) {
            console.warn('Session expired — redirecting to login');
            sessionStorage.clear();
            window.location.reload();
            return;
        }
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const data = await response.json();
        
        if (data.success) {
            dashboardState.originalData.pnl = data;
            displayPnlSummary(data);
        } else {
            showPnlError(data.error || 'Failed to load P&L data');
        }
    } catch (error) {
        console.error('❌ P&L Error:', error);
        showPnlError(error.message || 'Network error');
    }
}

function displayPnlSummary(data) {
    const pnlContainer = document.getElementById('dashboardPnlCards');
    if (!pnlContainer) return;
    
    const netPnlColor = data.net_pnl >= 0 ? 'text-green-600' : 'text-red-600';
    const netPnlSign = data.net_pnl >= 0 ? '+' : '';
    const roiColor = data.days_roi >= 0 ? 'text-green-600' : 'text-red-600';
    const roiSign = data.days_roi >= 0 ? '+' : '';
    
    const displayNetPnl = dashboardState.privacyMode ? maskValue(data.net_pnl, 'currency') : `${netPnlSign}₹${data.net_pnl.toFixed(2)}`;
    const displayRoi = `${roiSign}${data.days_roi.toFixed(2)}%`;
    const displayOpeningBalance = dashboardState.privacyMode ? maskValue(data.opening_balance, 'currency') : `₹${data.opening_balance.toFixed(2)}`;
    const grossPnl = data.gross_pnl || 0;
    const displayGrossPnl = dashboardState.privacyMode ? maskValue(grossPnl, 'currency') : `₹${grossPnl.toFixed(2)}`;
    const displayUnrealisedPnl = dashboardState.privacyMode ? maskValue(data.unrealised_pnl, 'currency') : `${data.unrealised_pnl >= 0 ? '+' : ''}₹${data.unrealised_pnl.toFixed(2)}`;
    const displayBrokerage = dashboardState.privacyMode ? maskValue(data.total_brokerage, 'currency') : `₹${data.total_brokerage.toFixed(2)}`;
    const displayOtherCharges = dashboardState.privacyMode ? maskValue(data.other_charges, 'currency') : `₹${data.other_charges.toFixed(2)}`;
    const displayTotalCharges = dashboardState.privacyMode ? maskValue(data.total_charges, 'currency') : `₹${data.total_charges.toFixed(2)}`;
    const displayUsedMargin = dashboardState.privacyMode ? maskValue(data.used_margin, 'currency') : `₹${(data.used_margin || 0).toFixed(2)}`;
    const availableMargin = data.available_margin || 0;
    const displayAvailableMargin = dashboardState.privacyMode ? maskValue(availableMargin, 'currency') : `₹${availableMargin.toFixed(2)}`;
    
    const T = window.T || { isDark:()=>false, cardBg:()=>'#fff', cardBorder:()=>'#e5e7eb', textPrimary:()=>'#111827', textSecondary:()=>'#4b5563', textMuted:()=>'#9ca3af', profitBg:()=>!!(getComputedStyle(document.documentElement).getPropertyValue('--th-primary').trim())?getComputedStyle(document.documentElement).getPropertyValue('--th-profit-bg').trim():'#f0fdf4', profitBorder:()=>!!(getComputedStyle(document.documentElement).getPropertyValue('--th-primary').trim())?getComputedStyle(document.documentElement).getPropertyValue('--th-profit-bd').trim():'#bbf7d0', profitText:()=>!!(getComputedStyle(document.documentElement).getPropertyValue('--th-primary').trim())?getComputedStyle(document.documentElement).getPropertyValue('--th-profit').trim():'#16a34a', lossBg:()=>'#fef2f2', lossBorder:()=>'#fecaca', lossText:()=>'#dc2626' };
    const card = (label, value, valueColor, bgColor, borderColor, sub = '', tip = '') =>
        `<div title="${tip}" style="background:${bgColor};border:1px solid ${borderColor};${!!(getComputedStyle(document.documentElement).getPropertyValue('--th-primary').trim()) ? 'border-top:3px solid var(--th-primary);' : ''}border-radius:6px;padding:6px 10px;display:flex;flex-direction:column;min-width:0;flex:1 1 0;">
            <div style="font-size:8px;color:${T.textMuted()};text-transform:uppercase;letter-spacing:.05em;">${label}</div>
            <div style="font-size:12px;font-weight:700;color:${valueColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${value}</div>
            ${sub ? `<div style="font-size:9px;color:${T.textMuted()};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${sub}</div>` : ''}
        </div>`;
    const m2m = data.day_m2m || 0;
    const m2mText = dashboardState.privacyMode ? maskValue(m2m, 'currency') : `${m2m >= 0 ? '+' : '-'}₹${Math.abs(m2m).toFixed(2)}`;

    pnlContainer.innerHTML =
        card('Net P&L',        displayNetPnl,         data.net_pnl >= 0 ? T.profitText() : T.lossText(),   data.net_pnl >= 0 ? T.profitBg() : T.lossBg(),   data.net_pnl >= 0 ? T.profitBorder() : T.lossBorder(),
             ((W => W && !dashboardState.privacyMode ? `WCS ${(v => (v >= 0 ? '+' : '-') + '₹' + Math.abs(v).toFixed(2))(data.net_pnl - (W.slip || 0))}` : '')(window.bvrWcs ? bvrWcs() : null)),
             'Worst case: Net P&L if every open position were exited now at the market depth (display only)') +
        card("Day's ROI",      displayRoi,            data.days_roi >= 0 ? T.profitText() : T.lossText(),   data.days_roi >= 0 ? T.profitBg() : T.lossBg(),   data.days_roi >= 0 ? T.profitBorder() : T.lossBorder(),
             dashboardState.privacyMode || !data.roi_base ? '' : ((f => `today's M2M on ${f(data.roi_base)}` + (data.carried_value > 0 ? ` (${f(data.opening_balance)} cash + ${f(data.carried_value)} carried)` : ''))(v => v >= 1e5 ? `₹${(v / 1e5).toFixed(2)} L` : `₹${Math.round(v / 1e3)} k`)),
             "Today's move (M2M vs yesterday's close, less today's charges) ÷ (opening cash + long positions carried overnight at yesterday's close)") +
        card('Opening Bal',    displayOpeningBalance, T.textPrimary(),   T.cardBg(),   T.cardBorder()) +
        card('Gross P&L',      displayGrossPnl,       grossPnl >= 0 ? T.profitText() : T.lossText(),        T.cardBg(),   T.cardBorder(),
             `Today's M2M ${m2mText}`,
             "Same as Kite Positions total: P&L of every position (open + closed today) vs. its entry price. Today's M2M = change vs. yesterday's close.") +
        card('Unrealised P&L', displayUnrealisedPnl,  (!!(getComputedStyle(document.documentElement).getPropertyValue('--th-primary').trim()) ? (data.unrealised_pnl >= 0 ? getComputedStyle(document.documentElement).getPropertyValue('--th-profit').trim() : T.lossText()) : (data.unrealised_pnl >= 0 ? T.infoText() : T.warnText())), T.cardBg(), T.cardBorder()) +
        card('Brokerage',      displayBrokerage,      T.lossText(),      T.cardBg(),   T.cardBorder()) +
        card('Other Charges',  displayOtherCharges,   T.lossText(),      T.cardBg(),   T.cardBorder()) +
        card('Total Charges',  displayTotalCharges,   T.lossText(),      T.lossBg(),   T.lossBorder()) +
        (!!(getComputedStyle(document.documentElement).getPropertyValue('--th-primary').trim()) ? card('Used Margin', displayUsedMargin, getComputedStyle(document.documentElement).getPropertyValue('--th-primary').trim(), T.cardBg(), T.cardBorder()) : card('Used Margin',    displayUsedMargin,     T.warnText(),      T.warnBg(),   T.warnBorder())) +
        card('Avail Margin',   displayAvailableMargin, availableMargin >= 0 ? T.infoText() : T.lossText(), availableMargin >= 0 ? T.infoBg() : T.lossBg(), availableMargin >= 0 ? T.infoBorder() : T.lossBorder());
}

function showPnlError(message) {
    const pnlContainer = document.getElementById('dashboardPnlCards');
    if (pnlContainer) {
        pnlContainer.innerHTML = `<p class="text-center text-red-600 py-6 text-sm col-span-full">Error: ${message}</p>`;
    }
}

async function loadDashboardPositions() {
    if (loadDashboardPositions._busy) return;          // skip if the last call is still running
    loadDashboardPositions._busy = true;
    try { return await _loadDashboardPositions(); } finally { loadDashboardPositions._busy = false; }
}
async function _loadDashboardPositions() {
    try {
        const userId = sessionStorage.getItem('userid') || sessionStorage.getItem('userId') || sessionStorage.getItem('user_id');
        if (!userId) return;
        
        const response = await fetch(`${DASHBOARD_CONFIG.backendUrl}/api/dashboard/positions`, {
            method: 'GET',
            headers: { 'X-User-ID': userId, 'Content-Type': 'application/json' }
        });
        
        if (response.status === 401) {
            console.warn('Session expired — redirecting to login');
            sessionStorage.clear();
            window.location.reload();
            return;
        }
        
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        
        const data = await response.json();
        
        if (data.success) {
            dashboardState.originalData.positions = { net: data.net_positions, day: data.day_positions };
            displayDashboardPositions(data.net_positions, data.day_positions);
        } else {
            showPositionsError(data.error);
        }
    } catch (error) {
        console.error('❌ Positions Error:', error);
        showPositionsError(error.message);
    }
}

function displayDashboardPositions(netPositions, dayPositions) {
    const container = document.getElementById('dashboardPositionsContainer');
    if (!container) return;
    
    const T = window.T || {};
    const tCard = T.cardBg ? T.cardBg() : '#fff';
    const tBorder = T.cardBorder ? T.cardBorder() : '#e5e7eb';
    const tText = T.textPrimary ? T.textPrimary() : '#111827';
    const tMuted = T.textMuted ? T.textMuted() : '#9ca3af';
    const tSub = T.textSecondary ? T.textSecondary() : '#4b5563';
    let html = '';

    if (netPositions && netPositions.length > 0) {
        html += `<div class="mb-4"><h3 style="font-size:10px;font-weight:700;color:${tSub};margin-bottom:6px;display:flex;align-items:center;gap:4px;"><span style="display:inline-block;width:6px;height:6px;background:${T.profitText ? T.profitText() : '#16a34a'};border-radius:50%;"></span>Active Positions</h3>`;

        netPositions.forEach(pos => {
            const pBg     = pos.pnl >= 0 ? (T.profitBg ? T.profitBg() : '#f0fdf4') : (T.lossBg ? T.lossBg() : '#fef2f2');
            const pBorder = pos.pnl >= 0 ? (T.profitBorder ? T.profitBorder() : '#bbf7d0') : (T.lossBorder ? T.lossBorder() : '#fecaca');
            const pColor  = pos.pnl >= 0 ? (T.profitText ? T.profitText() : '#16a34a') : (T.lossText ? T.lossText() : '#dc2626');
            const qtyType  = pos.quantity > 0 ? 'LONG' : 'SHORT';
            const qtyColor = pos.quantity > 0 ? (T.profitText ? T.profitText() : '#16a34a') : (T.lossText ? T.lossText() : '#dc2626');
            const qtyBg    = pos.quantity > 0 ? (T.profitBg ? T.profitBg() : '#f0fdf4') : (T.lossBg ? T.lossBg() : '#fef2f2');

            html += `
                <div style="border:1px solid ${pBorder};background:${pBg};border-radius:8px;padding:8px;margin-bottom:6px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
                        <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;">
                            <span style="padding:1px 6px;background:${qtyBg};color:${qtyColor};font-size:9px;font-weight:700;border-radius:3px;">${qtyType}</span>
                            <span style="font-family:monospace;font-size:11px;font-weight:600;color:${tText};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${dashboardState.privacyMode ? maskValue(pos.tradingsymbol, 'symbol') : pos.tradingsymbol}</span>
                        </div>
                        <div style="font-weight:700;font-size:12px;color:${pColor};text-align:right">${dashboardState.privacyMode ? maskValue(pos.pnl, 'currency') : '₹'+pos.pnl.toFixed(2)}${((w => w && pos.quantity && !dashboardState.privacyMode ? `<div style="font-size:9px;font-weight:500;color:${tSub}" title="Worst case: exit now at the market depth (display only)">WCS ₹${(pos.pnl - w.slip).toFixed(2)}${w.thin ? ' ⚠️' : ''}</div>` : '')((((window.bvrWcs ? bvrWcs() : null) || {}).legs || {})[pos.tradingsymbol]))}</div>
                    </div>
                    <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:${tSub};">
                        <div style="display:flex;align-items:center;gap:8px;">
                            <span><span style="color:${tMuted};">Qty:</span> <span style="font-weight:600;">${dashboardState.privacyMode ? maskValue(Math.abs(pos.quantity), 'number') : Math.abs(pos.quantity)}</span></span>
                            <span style="color:${tMuted};">•</span>
                            <span>${pos.product}</span>
                        </div>
                        <div style="font-family:monospace;color:${tSub};">${dashboardState.privacyMode ? maskValue(pos.last_price, 'currency') : '₹'+pos.last_price.toFixed(2)}</div>
                    </div>
                </div>
            `;
        });
        html += '</div>';
    }

    if (dayPositions && dayPositions.length > 0) {
        html += `<div><h3 style="font-size:10px;font-weight:700;color:${tMuted};margin-bottom:6px;display:flex;align-items:center;gap:4px;"><span style="display:inline-block;width:6px;height:6px;background:${tMuted};border-radius:50%;"></span>Closed Today</h3>`;
        dayPositions.forEach(pos => {
            html += `
                <div style="border:1px solid ${tBorder};background:${T.surface2 ? T.surface2() : '#f9fafb'};border-radius:8px;padding:8px;margin-bottom:6px;opacity:0.7;">
                    <div style="display:flex;align-items:center;justify-content:space-between;">
                        <div>
                            <div style="font-family:monospace;font-size:11px;font-weight:600;color:${tSub};">${dashboardState.privacyMode ? maskValue(pos.tradingsymbol, 'symbol') : pos.tradingsymbol}</div>
                            <div style="font-size:11px;color:${tMuted};">${pos.product}</div>
                        </div>
                        <div style="font-weight:700;font-size:12px;color:${tSub};">${dashboardState.privacyMode ? maskValue(pos.pnl, 'currency') : '₹'+pos.pnl.toFixed(2)}</div>
                    </div>
                </div>
            `;
        });
        html += '</div>';
    }

    if (netPositions.length === 0 && dayPositions.length === 0) {
        html = `<p style="text-align:center;color:${tMuted};padding:24px 0;font-size:13px;">No positions found</p>`;
    }
    
    container.innerHTML = html;
}

function showPositionsError(error) {
    const container = document.getElementById('dashboardPositionsContainer');
    if (container) container.innerHTML = `<p class="text-center text-red-600 py-6 text-sm">Error: ${error}</p>`;
}

async function loadDashboardOrders() {
    if (loadDashboardOrders._busy) return;          // skip if the last call is still running
    loadDashboardOrders._busy = true;
    try { return await _loadDashboardOrders(); } finally { loadDashboardOrders._busy = false; }
}
async function _loadDashboardOrders() {
    try {
        const userId = sessionStorage.getItem('userid') || sessionStorage.getItem('userId') || sessionStorage.getItem('user_id');
        if (!userId) return;
        
        const response = await fetch(`${DASHBOARD_CONFIG.backendUrl}/api/dashboard/orders`, {
            method: 'GET',
            headers: { 'X-User-ID': userId, 'Content-Type': 'application/json' }
        });
        
        if (response.status === 401) {
            console.warn('Session expired — redirecting to login');
            sessionStorage.clear();
            window.location.reload();
            return;
        }
        
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        
        const data = await response.json();
        
        if (data.success) {
            dashboardState.originalData.orders = data.orders;
            displayDashboardOrders(data.orders);
        } else {
            showOrdersError(data.error);
        }
    } catch (error) {
        console.error('❌ Orders Error:', error);
        showOrdersError(error.message);
    }
}

function displayDashboardOrders(orders) {
    const container = document.getElementById('dashboardOrdersContainer');
    if (!container) return;
    
    if (!orders || orders.length === 0) {
        const tMuted = window.T && window.T.textMuted ? window.T.textMuted() : '#9ca3af';
        container.innerHTML = `<p style="text-align:center;color:${tMuted};padding:24px 0;font-size:13px;">No orders found</p>`;
        return;
    }

    const T = window.T || {};
    const tCard   = T.cardBg ? T.cardBg() : '#fff';
    const tBorder = T.cardBorder ? T.cardBorder() : '#e5e7eb';
    const tText   = T.textPrimary ? T.textPrimary() : '#111827';
    const tSub    = T.textSecondary ? T.textSecondary() : '#4b5563';
    const tMuted  = T.textMuted ? T.textMuted() : '#9ca3af';

    let html = '';
    orders.forEach(order => {
        const statusStyle = getOrderStatusStyle(order.status);
        const buyColor  = T.profitText ? T.profitText() : '#16a34a';
        const sellColor = T.lossText  ? T.lossText()  : '#dc2626';
        const typeColor = order.transaction_type === 'BUY' ? buyColor : sellColor;
        const typeBg    = order.transaction_type === 'BUY' ? (T.profitBg ? T.profitBg() : '#f0fdf4') : (T.lossBg ? T.lossBg() : '#fef2f2');

        let timeStr = 'N/A';
        if (order.order_timestamp) {
            try { timeStr = new Date(order.order_timestamp).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }); }
            catch (e) { timeStr = order.order_timestamp; }
        }

        html += `
            <div style="border:1px solid ${tBorder};background:${tCard};border-radius:8px;padding:8px;margin-bottom:6px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
                    <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;">
                        <span style="padding:1px 5px;background:${typeBg};color:${typeColor};font-size:9px;font-weight:700;border-radius:3px;">${order.transaction_type === 'BUY' ? 'B' : 'S'}</span>
                        <span style="font-family:monospace;font-size:11px;font-weight:700;color:${tText};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${dashboardState.privacyMode ? maskValue(order.display_symbol, 'symbol') : order.display_symbol}</span>
                    </div>
                    <span style="padding:1px 6px;font-size:9px;font-weight:700;border-radius:3px;${statusStyle}">${order.status}</span>
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:${tSub};margin-bottom:2px;">
                    <div style="display:flex;align-items:center;gap:8px;">
                        <span><span style="color:${tMuted};">Qty:</span> <span style="font-weight:600;">${dashboardState.privacyMode ? maskValue(order.quantity, 'number') : order.quantity || 0}</span></span>
                        <span style="color:${tMuted};">•</span>
                        <span style="color:${T.profitText ? T.profitText() : '#16a34a'};font-weight:600;">${dashboardState.privacyMode ? maskValue(order.filled_quantity, 'number') : order.filled_quantity || 0}</span>
                    </div>
                    <div style="font-family:monospace;color:${tSub};">${dashboardState.privacyMode ? maskValue(order.average_price || order.price, 'currency') : (order.average_price ? '₹'+order.average_price : order.price ? '₹'+order.price : '-')}</div>
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;font-size:10px;color:${tMuted};">
                    <span>${order.product} • ${order.order_type}</span>
                    <span>${timeStr}</span>
                </div>
            </div>
        `;
    });
    
    container.innerHTML = html;
}

function getOrderStatusStyle(status) {
    const styles = {
        'COMPLETE':        'background:var(--k-dcfce7, #dcfce7);color:#166534;',
        'OPEN':            'background:#dbeafe;color:#1e40af;',
        'PENDING':         'background:#fef9c3;color:#854d0e;',
        'CANCELLED':       'background:#f3f4f6;color:#6b7280;',
        'REJECTED':        'background:#fee2e2;color:#991b1b;',
        'TRIGGER PENDING': 'background:#ffedd5;color:#9a3412;'
    };
    // dark-mode aware overrides
    if (window.T && window.T.isDark()) {
        const dark = {
            'COMPLETE':        'background:rgba(var(--kr-34-197-94, 34,197,94),0.2);color:var(--k-22c55e, #22c55e);',
            'OPEN':            'background:rgba(96,165,250,0.2);color:#60a5fa;',
            'PENDING':         'background:rgba(251,191,36,0.2);color:#fbbf24;',
            'CANCELLED':       'background:rgba(100,116,139,0.2);color:#94a3b8;',
            'REJECTED':        'background:rgba(248,113,113,0.2);color:#f87171;',
            'TRIGGER PENDING': 'background:rgba(251,146,60,0.2);color:#fb923c;'
        };
        return dark[status] || 'background:rgba(100,116,139,0.2);color:#94a3b8;';
    }
    return styles[status] || 'background:#f3f4f6;color:#6b7280;';
}

function showOrdersError(error) {
    const container = document.getElementById('dashboardOrdersContainer');
    if (container) container.innerHTML = `<p class="text-center text-red-600 py-6 text-sm">Error: ${error}</p>`;
}

function showDashboardError(message) {
    showPnlError(message);
    showPositionsError(message);
    showOrdersError(message);
}

document.addEventListener('DOMContentLoaded', function() {
    console.log('🚀 DOM Content Loaded');
    
    if (document.getElementById('dashboardPage')) {
        const isDashboardVisible = !document.getElementById('dashboardPage').classList.contains('hidden');
        if (isDashboardVisible) initializeDashboard();
    }
    
    const privacyBtn = document.getElementById('privacyToggleBtn');
    if (privacyBtn) privacyBtn.addEventListener('click', togglePrivacyMode);
});

document.addEventListener('click', function(e) {
    const menuItem = e.target.closest('[data-page="dashboard"]');
    if (menuItem) {
        setTimeout(() => {
            if (!dashboardState.isInitialized) initializeDashboard();
        }, 100);
    }
});

function cleanupDashboard() {
    stopAutoRefresh();
    dashboardState.isInitialized = false;
    console.log('🧹 Dashboard cleaned up');
}

window.DashboardModule = {
    initialize: initializeDashboard,
    cleanup: cleanupDashboard,
    togglePrivacy: togglePrivacyMode,
    refresh: { pnl: loadPnlSummary, positions: loadDashboardPositions, orders: loadDashboardOrders }
};