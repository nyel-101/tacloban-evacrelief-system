import React from 'react';
import {
  Shield,
  CloudRain,
  Wind,
  RefreshCw,
  AlertTriangle,
  Clock,
  KeyRound,
  LogOut,
  Wifi,
  WifiOff,
  Menu,
} from 'lucide-react';

const ROLE_LABELS = {
  admin: 'System Administrator',
  center_coordinator: 'Evacuation-Center Coordinator',
  relief_coordinator: 'Relief Coordinator',
  responder: 'Field Responder',
};

export default function Header({
  user,
  wsConnected,
  weather,
  onRefreshAll,
  idleSecondsLeft,
  onOpenAccountSecurity,
  onLogout,
  onToggleSidebar,
}) {
  const city = weather?.city;
  const hazardLevel = city?.hazard_level || 'NORMAL';
  const mins = Math.floor(idleSecondsLeft / 60);
  const secs = String(idleSecondsLeft % 60).padStart(2, '0');

  return (
    <header className="no-print sticky top-0 z-30">
      <div className="bg-[#0F2942] text-white border-b border-[#1A3B5C] px-4 sm:px-5 h-14 flex items-center justify-between gap-3">
        {/* Left Toggle + Brand */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onToggleSidebar}
            className="lg:hidden p-1.5 rounded hover:bg-white/10 text-slate-200"
            aria-label="Toggle navigation menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="w-8 h-8 rounded bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4 text-teal-300" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight leading-tight truncate">
              Tacloban City DRRMO
            </div>
            <div className="text-[11px] text-slate-300 leading-tight truncate">
              {ROLE_LABELS[user.role] || user.role}
            </div>
          </div>
        </div>

        {/* Center Live Weather & Connection */}
        <div className="hidden md:flex items-center gap-2.5 text-xs">
          {city && (
            <div className="flex items-center gap-2 px-3 py-1 rounded bg-white/10 border border-white/10">
              <CloudRain className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span className="font-medium text-white">
                {city.temperature_c}°C · {city.weather_label}
              </span>
              <span className="text-white/30">|</span>
              <span className="flex items-center gap-1 text-slate-200 tabular-nums">
                <Wind className="w-3.5 h-3.5 text-slate-300" />
                {city.wind_speed_kmh} km/h
              </span>
              <span
                className={`ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                  hazardLevel === 'CRITICAL'
                    ? 'bg-rose-600 text-white'
                    : hazardLevel === 'WARNING'
                    ? 'bg-amber-400 text-slate-950'
                    : hazardLevel === 'ADVISORY'
                    ? 'bg-sky-500 text-white'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                {hazardLevel}
              </span>
              {weather.mode === 'DRILL_SIMULATION' && (
                <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold">
                  DRILL
                </span>
              )}
            </div>
          )}

          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium ${
              wsConnected ? 'bg-emerald-500/15 text-emerald-200' : 'bg-amber-500/20 text-amber-200'
            }`}
            title="Real-time synchronization status"
          >
            {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {wsConnected ? 'Live' : 'Offline'}
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div
            title="Automatic session timeout for inactivity"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded bg-white/5 text-[11px] text-slate-300 tabular-nums"
          >
            <Clock className="w-3 h-3" />
            {mins}:{secs}
          </div>

          <button
            type="button"
            onClick={onRefreshAll}
            title="Refresh data"
            className="p-1.5 rounded hover:bg-white/10 text-slate-200 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenAccountSecurity}
            title="Account Security & 2FA"
            className="p-1.5 rounded hover:bg-white/10 text-slate-200 transition-colors"
          >
            <KeyRound className="w-4 h-4" />
          </button>

          <div className="hidden xl:block h-5 w-px bg-white/15 mx-1" />

          <div className="hidden xl:block text-right leading-tight">
            <div className="text-xs font-semibold text-white truncate max-w-[165px]">{user.full_name}</div>
            <div className="text-[10px] text-slate-300 truncate max-w-[165px]">{user.office_barangay || 'Tacloban City'}</div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="ml-1 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-semibold bg-white/10 hover:bg-white/20 text-white transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </div>

      {(hazardLevel === 'WARNING' || hazardLevel === 'CRITICAL') && (
        <div
          className={`px-5 py-2 flex items-center justify-between gap-3 text-xs font-medium ${
            hazardLevel === 'CRITICAL' ? 'bg-rose-700 text-white' : 'bg-amber-400 text-slate-950'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>{hazardLevel} WEATHER ALERT:</strong> {city.advisory_message} ({city.hazard_reason})
            </span>
          </div>
          <span className="text-[11px] opacity-90 shrink-0">Open-Meteo</span>
        </div>
      )}
    </header>
  );
}
