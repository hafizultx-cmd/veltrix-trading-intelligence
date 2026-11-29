"use client";

import { useEffect, useState } from "react";
import MarketChart, { type FeedHealth } from "./components/market-chart";
import {
  Activity, BarChart3, Bell, BookOpen, ChevronDown, CircleHelp, Command,
  Crosshair, Gauge, Menu, PanelLeftClose, Settings2, ShieldCheck,
  Signal, SlidersHorizontal, WifiOff, X
} from "lucide-react";

const navItems = [
  { label: "Chart", icon: Activity },
  { label: "Signals", icon: Crosshair },
  { label: "Journal", icon: BookOpen },
  { label: "Analytics", icon: BarChart3 },
];

const timeframes = ["M1", "M5", "M15", "M30", "H1", "H4"];

type SystemHealth = {
  storageConfigured: boolean;
  storageReachable: boolean;
  marketTablesAvailable: boolean;
  ingestConfigured: boolean;
  publisherConnected: boolean;
  quoteFresh: boolean;
  brokerSymbol: string | null;
  lastTickUtc: string | null;
  lastSyncUtc: string | null;
  checkedAtUtc: string;
  message: string | null;
};

export default function Home() {
  const [activeNav, setActiveNav] = useState("Chart");
  const [timeframe, setTimeframe] = useState("M5");
  const [menuOpen, setMenuOpen] = useState(false);
  const [maOpen, setMaOpen] = useState(false);
  const [maPeriod, setMaPeriod] = useState(20);
  const [maShift, setMaShift] = useState(0);
  const [maMethod, setMaMethod] = useState("Exponential");
  const [maPrice, setMaPrice] = useState("Close");
  const [maTimeframe, setMaTimeframe] = useState("All timeframes");
  const [maColor, setMaColor] = useState("#d9b66d");
  const [maLineStyle, setMaLineStyle] = useState("Solid");
  const [maEnabled, setMaEnabled] = useState(true);
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/system/health", { cache: "no-store" });
        const result = await response.json() as SystemHealth;
        if (active) setSystemHealth(result);
      } catch {
        if (active) setSystemHealth(null);
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const [feedHealth, setFeedHealth] = useState<FeedHealth>({
    publisherConnected: false, quoteFresh: false, brokerSymbol: null,
    latestSpreadPoints: null, lastTickUtc: null,
    lastCompletedCandleUtc: null, lastSyncUtc: null,
    digits: null, point: null, bid: null, ask: null, liveSpreadPoints: null,
  });

  return (
    <main className="app-shell auto">
      <header className="topbar">
        <button className="brand" aria-label="SPARTAN home" onClick={() => setActiveNav("Chart")}>
          <span className="brand-mark">S</span>
          <span className="brand-copy"><strong>SPARTAN</strong><small>TRADING OS</small></span>
        </button>
        <div className="topbar-center"><span className="market-dot" /> MARKET WORKSPACE <span className="topbar-divider">/</span> XAUUSD</div>
        <div className="top-actions">
          <span className="environment-pill">DEMO SHELL</span>
          <span className="environment-pill">AUTO THEME</span>
          <button className="icon-button" aria-label="Notifications"><Bell size={17}/></button>
          <button className="avatar" aria-label="Owner profile">V</button>
        </div>
        <button className="mobile-menu icon-button" aria-label="Toggle menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={19}/> : <Menu size={19}/>}</button>
      </header>

      <div className="workspace">
        <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
          <div className="workspace-label">WORKSPACE</div>
          <nav>
            {navItems.map(({ label, icon: Icon }) => (
              <button key={label} className={`nav-item ${activeNav === label ? "active" : ""}`} onClick={() => { setActiveNav(label); setMenuOpen(false); }}>
                <Icon size={17}/><span>{label}</span>{label === "Signals" && <i className="nav-indicator"/>}
              </button>
            ))}
          </nav>
          <div className="sidebar-spacer"/>
          <div className="workspace-label">SYSTEM</div>
          <button className={`nav-item ${activeNav === "Settings" ? "active" : ""}`} onClick={() => { setActiveNav("Settings"); setMenuOpen(false); }}><Settings2 size={17}/><span>Settings</span></button>
          <div className="sidebar-footer">
            <div className="secure-icon"><ShieldCheck size={16}/></div>
            <div><strong>Owner workspace</strong><small>Administrative access</small></div>
          </div>
        </aside>

        <section className="main-content">
          <div className="page-heading">
            <div><div className="eyebrow">MARKET OVERVIEW <span>/</span> LIVE WORKSPACE</div><h1>{activeNav === "Chart" ? "Market Terminal" : activeNav}</h1><p>Structured market intelligence for XAUUSD.</p></div>
            <button className="date-control"><Gauge size={15}/> Session overview <ChevronDown size={14}/></button>
          </div>

          <div className="status-strip">
            <div className="status-item"><span className="status-icon warning"><WifiOff size={15}/></span><div><small>MARKET DATA</small><strong>{feedHealth.quoteFresh ? "Live quotes" : feedHealth.publisherConnected ? "Quotes stale" : "Not connected"}</strong></div></div>
            <div className="status-item"><span className="status-icon"><Signal size={15}/></span><div><small>FEED STATUS</small><strong>{feedHealth.publisherConnected ? "Publisher connected" : "Awaiting MT5 connector"}</strong></div></div>
            <div className="status-item"><span className="status-icon"><ShieldCheck size={15}/></span><div><small>EXECUTION</small><strong>Analysis only</strong></div></div>
            <div className="status-item status-last"><span className="status-icon"><Command size={15}/></span><div><small>STRATEGY</small><strong>H1 / M15 / M5</strong></div></div>
          </div>

          {activeNav === "Chart" ? (
            <div className="terminal-grid">
              <section className="chart-panel panel">
                <div className="chart-header">
                  <div className="instrument"><div className="instrument-symbol">Au</div><div><strong>Gold / US Dollar</strong><small>{feedHealth.brokerSymbol ?? "XAUUSD · awaiting broker symbol"}</small></div><span className="market-tag">PRIMARY</span></div>
                  <div className="chart-tools"><button className="tool-button" onClick={() => setMaOpen(!maOpen)}><SlidersHorizontal size={15}/><span>Indicators</span></button><button className="tool-button"><PanelLeftClose size={15}/></button></div>
                </div>
                {maOpen && <div className="indicator-panel"><div className="indicator-title"><strong>Moving Average</strong><label><input type="checkbox" checked={maEnabled} onChange={e => setMaEnabled(e.target.checked)}/> Enabled</label></div><div className="indicator-grid"><label>Period<input type="number" min="1" max="500" value={maPeriod} onChange={e => setMaPeriod(Math.max(1,Math.min(500,Number(e.target.value)||1)))}/></label><label>Shift<input type="number" min="-500" max="500" value={maShift} onChange={e => setMaShift(Math.max(-500,Math.min(500,Number(e.target.value)||0)))}/></label><label>Method<select value={maMethod} onChange={e => setMaMethod(e.target.value)}><option>Simple</option><option>Exponential</option><option>Smoothed</option><option>Linear Weighted</option></select></label><label>Apply to<select value={maPrice} onChange={e => setMaPrice(e.target.value)}><option>Close</option><option>Open</option><option>High</option><option>Low</option><option>Median</option><option>Typical</option><option>Weighted</option></select></label><label>Timeframe<select value={maTimeframe} onChange={e => setMaTimeframe(e.target.value)}><option>All timeframes</option>{timeframes.map(t => <option key={t}>{t}</option>)}</select></label><label>Line colour<input type="color" value={maColor} onChange={e => setMaColor(e.target.value)}/></label><label>Line style<select value={maLineStyle} onChange={e => setMaLineStyle(e.target.value)}><option>Solid</option><option>Dashed</option><option>Dotted</option></select></label></div><p className="indicator-note">MA({maPeriod}) · {maMethod} · {maPrice} · Shift {maShift}. Calculation will use verified MT5 candles when the feed is connected.</p></div>}<div className="chart-toolbar">
                  <div className="timeframes">{timeframes.map(t => <button key={t} className={timeframe === t ? "selected" : ""} onClick={() => setTimeframe(t)}>{t}</button>)}</div>
                  <div className="chart-tool-label"><Crosshair size={14}/> <span>Crosshair</span>{maEnabled && <span className="ma-chip">MA {maPeriod}</span>}</div>
                </div>
                <MarketChart timeframe={timeframe} onFeedHealth={setFeedHealth} maEnabled={maEnabled} maPeriod={maPeriod} maShift={maShift} maMethod={maMethod} maPrice={maPrice} maTimeframe={maTimeframe} maColor={maColor} maLineStyle={maLineStyle}/>
                <div className="chart-footer"><span><span className="legend-dot gold"/> Relevant structural zones</span><span><span className="legend-dot green"/> BUY</span><span><span className="legend-dot red"/> SELL</span><span className="chart-footer-note">No synthetic candles displayed</span></div>
              </section>

              <aside className="right-rail">
                <section className="panel rail-panel">
                  <div className="panel-heading"><div><span className="eyebrow">MARKET STRUCTURE</span><h3>Timeframe context</h3></div><button className="subtle-icon"><CircleHelp size={15}/></button></div>
                  {["H1","M15","M5"].map((tf, i) => <div className="context-row" key={tf}><span className="tf-badge">{tf}</span><div><strong>{["Major context","Active structure","Execution"][i]}</strong><small>Waiting for confirmed bars</small></div><span className="pending-state">PENDING</span></div>)}
                </section>
                <section className="panel rail-panel signal-panel">
                  <div className="panel-heading"><div><span className="eyebrow">SIGNAL ENGINE</span><h3>Active opportunity</h3></div><span className="live-label">IDLE</span></div>
                  <div className="signal-empty"><Crosshair size={21}/><strong>No active signal</strong><span>Signals appear after data validation and setup confirmation.</span></div>
                </section>
                <section className="panel rail-panel">
                  <div className="panel-heading"><div><span className="eyebrow">SYSTEM HEALTH</span><h3>Connection monitor</h3></div></div>
                  <div className="health-row"><span>MT5 terminal</span><strong className={feedHealth.publisherConnected ? "online-text" : "offline-text"}>{feedHealth.publisherConnected ? "Connected" : "Disconnected"}</strong></div>
                  <div className="health-row"><span>Last completed candle</span><strong>{feedHealth.lastCompletedCandleUtc ? new Date(feedHealth.lastCompletedCandleUtc).toLocaleString() : "—"}</strong></div>
                  <div className="health-row"><span>Last tick</span><strong>{feedHealth.lastTickUtc ? new Date(feedHealth.lastTickUtc).toLocaleString() : "—"}</strong></div>
                  <div className="health-row"><span>Quote freshness</span><strong className={feedHealth.quoteFresh ? "online-text" : "offline-text"}>{feedHealth.quoteFresh ? "Fresh" : "Stale / unavailable"}</strong></div>
                  <div className="health-row"><span>Broker price precision</span><strong>{feedHealth.digits === null ? "—" : `${feedHealth.digits} digits`}</strong></div>
                  <div className="health-row"><span>Broker point size</span><strong>{feedHealth.point === null ? "—" : feedHealth.point}</strong></div>
                  <div className="health-row"><span>Bid / Ask</span><strong>{feedHealth.bid === null || feedHealth.ask === null ? "—" : `${feedHealth.bid.toFixed(feedHealth.digits ?? 2)} / ${feedHealth.ask.toFixed(feedHealth.digits ?? 2)}`}</strong></div>
                  <div className="health-row"><span>Live spread</span><strong>{feedHealth.liveSpreadPoints === null ? "—" : `${feedHealth.liveSpreadPoints.toFixed(1)} points`}</strong></div>
                  <div className="health-row"><span>Last {timeframe} bar spread</span><strong>{feedHealth.latestSpreadPoints === null ? "—" : `${feedHealth.latestSpreadPoints} points`}</strong></div>
                  <div className="health-row"><span>Last sync</span><strong>{feedHealth.lastSyncUtc ? new Date(feedHealth.lastSyncUtc).toLocaleString() : "—"}</strong></div>
                </section>
              </aside>
            </div>
          ) : activeNav === "Signals" ? (
            <div className="module-stack">
              <div className="module-intro"><div><span className="eyebrow">SIGNAL CENTRE</span><h2>Signals</h2><p>Confirmed opportunities and their lifecycle. No signal is published without validated market data.</p></div><span className="module-status">LIVE ENGINE · NOT CONNECTED</span></div>
              <section className="panel module-panel"><div className="module-panel-heading"><div><h3>Active signals</h3><p>Pending entry, open positions and managed runners</p></div><span className="count-pill">0 ACTIVE</span></div><div className="module-empty"><Crosshair size={22}/><strong>No active signals</strong><span>New setups will appear here after H1/M15/M5 structure, entry confirmation and risk checks pass.</span></div></section>
              <section className="panel module-panel"><div className="module-panel-heading"><div><h3>Recent signal activity</h3><p>Immutable lifecycle events and status changes</p></div></div><div className="empty-table"><div>TIME</div><div>INSTRUMENT</div><div>SETUP</div><div>DIRECTION</div><div>GRADE</div><div>STATUS</div></div><div className="table-empty">No recorded signal activity.</div></section>
            </div>
          ) : activeNav === "Journal" ? (
            <div className="module-stack">
              <div className="module-intro"><div><span className="eyebrow">TRADE RECORDS</span><h2>Signal Journal</h2><p>Auditable entries, partial exits, realised net results and manual resolutions.</p></div><span className="module-status">DATABASE · NOT CONFIGURED</span></div>
              <section className="journal-summary-grid">{["Total signals","Wins / Losses","Win rate","Realised net pips"].map(label=><div className="panel metric-placeholder" key={label}><small>{label.toUpperCase()}</small><strong>—</strong><span>Awaiting journal records</span></div>)}</section>
              <section className="panel module-panel"><div className="module-panel-heading"><div><h3>Journal history</h3><p>Cancelled-before-entry records are kept separate from trading outcomes.</p></div><span className="count-pill">NO RECORDS</span></div><div className="empty-table journal-table"><div>DATE / TIME</div><div>PAIR</div><div>SETUP</div><div>ENTRY</div><div>EXIT</div><div>NET PIPS</div><div>OUTCOME</div></div><div className="table-empty">Journal storage is not connected. No sample trades are shown.</div></section>
            </div>
          ) : activeNav === "Analytics" ? (
            <div className="module-stack">
              <div className="module-intro"><div><span className="eyebrow">PERFORMANCE INTELLIGENCE</span><h2>Analytics</h2><p>Performance will be calculated from realised journal exits, not hypothetical signal outcomes.</p></div><span className="module-status">NO VERIFIED DATA</span></div>
              <section className="journal-summary-grid">{["Win rate","Profit factor","Expectancy","Maximum drawdown"].map(label=><div className="panel metric-placeholder" key={label}><small>{label.toUpperCase()}</small><strong>—</strong><span>Requires completed journal data</span></div>)}</section>
              <div className="analytics-grid"><section className="panel module-panel"><h3>Performance over time</h3><div className="module-empty compact"><BarChart3 size={22}/><strong>Not enough realised data</strong><span>Equity and drawdown curves will appear when verified exit records exist.</span></div></section><section className="panel module-panel"><h3>Setup breakdown</h3><div className="module-empty compact"><Activity size={22}/><strong>No setup statistics</strong><span>Breakout-retest, sweep-reclaim, reversal and continuation results will be separated.</span></div></section></div>
            </div>
          ) : activeNav === "Settings" ? (
            <div className="module-stack">
              <div className="module-intro"><div><span className="eyebrow">TERMINAL CONFIGURATION</span><h2>Settings</h2><p>Connection and strategy controls. Sensitive credentials remain server-side only.</p></div><span className="module-status">OWNER WORKSPACE</span></div>
              <section className="panel module-panel"><div className="module-panel-heading"><div><h3>Market data connection</h3><p>Read-only MetaTrader 5 publisher · diagnostics refresh every 15 seconds</p></div><span className="count-pill">{systemHealth?.publisherConnected ? "PUBLISHER ONLINE" : "NOT CONNECTED"}</span></div><div className="settings-row"><div><strong>Supabase storage</strong><small>Server-side URL and service-role configuration</small></div><span className="setting-state">{systemHealth === null ? "Checking…" : !systemHealth.storageConfigured ? "Not configured" : systemHealth.storageReachable ? "Reachable" : "Connection failed"}</span></div><div className="settings-row"><div><strong>Market data tables</strong><small>Database schema and feed-status table</small></div><span className="setting-state">{systemHealth === null ? "Checking…" : systemHealth.marketTablesAvailable ? "Available" : "Unavailable"}</span></div><div className="settings-row"><div><strong>MT5 ingestion token</strong><small>Secret presence only; token value is never returned</small></div><span className="setting-state">{systemHealth === null ? "Checking…" : systemHealth.ingestConfigured ? "Configured" : "Missing"}</span></div><div className="settings-row"><div><strong>Publisher heartbeat</strong><small>Must be refreshed within 90 seconds</small></div><span className="setting-state">{systemHealth === null ? "Checking…" : systemHealth.publisherConnected ? "Connected" : "Disconnected / stale"}</span></div><div className="settings-row"><div><strong>Quote freshness</strong><small>Broker tick timestamp, independent of terminal heartbeat</small></div><span className="setting-state">{systemHealth === null ? "Checking…" : systemHealth.quoteFresh ? "Fresh" : "Stale / market closed / unavailable"}</span></div><div className="settings-row"><div><strong>Broker symbol mapping</strong><small>Exact symbol reported by MT5; no suffix is assumed</small></div><span className="setting-state">{systemHealth?.brokerSymbol ?? "Awaiting MT5"}</span></div>{systemHealth?.message && <p className="indicator-note">{systemHealth.message}</p>}</section>
              <section className="panel module-panel"><div className="module-panel-heading"><div><h3>Strategy framework</h3><p>Current analysis model and explicit limitations</p></div></div><div className="settings-row"><div><strong>Instrument</strong><small>Primary analysis instrument</small></div><span className="setting-value">XAUUSD</span></div><div className="settings-row"><div><strong>Timeframe hierarchy</strong><small>Context / structure / execution</small></div><span className="setting-value">H1 / M15 / M5</span></div><div className="settings-row"><div><strong>Execution mode</strong><small>No broker order placement</small></div><span className="setting-value">Analysis only</span></div></section>
            </div>
          ) : (
            <section className="panel placeholder-page"><div className="placeholder-icon"><Activity size={24}/></div><h2>{activeNav}</h2><p>This module is part of the SPARTAN build roadmap. Its data services and permissions will be implemented before it is enabled.</p><span className="coming-soon">FOUNDATION PHASE</span></section>
          )}

          <footer className="app-footer"><span>SPARTAN TRADING OS <span className="footer-separator">·</span> FOUNDATION BUILD</span><span>PRECISION IN EVERY MOVE.</span></footer>
        </section>
      </div>
    </main>
  );
}
