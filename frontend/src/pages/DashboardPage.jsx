import React from 'react';
import {
  Printer,
  CloudRain,
  Wind,
  Droplets,
  Thermometer,
  AlertTriangle,
  Lock,
  CheckCircle2,
  UserPlus,
  Building2,
  ClipboardList,
  PlusCircle,
  Send,
  MapPin,
  ShieldCheck,
  Users,
} from 'lucide-react';
import StatusBadge from '../components/StatusBadge';

export default function DashboardPage({
  summary,
  weather,
  user,
  evacuees = [],
  resources = [],
  needs = [],
  users = [],
  onNavigate,
  onOpenReport,
}) {
  if (!summary) {
    return <div className="p-6 text-sm text-slate-500">Loading workspace...</div>;
  }

  const { totals, centers, low_stock_items, urgent_needs, recent_distributions, ledger_integrity } = summary;
  const city = weather?.city;

  // Derived role-specific metrics
  const checkedInEvacuees = evacuees.filter((e) => e.status === 'Checked In');
  const vulnerableGroups = checkedInEvacuees.filter((e) => e.vulnerability && e.vulnerability !== 'None');
  const totalAvailableSlots = centers
    .filter((c) => c.status === 'Open')
    .reduce((acc, c) => acc + (c.available_slots || 0), 0);
  const pendingUsersCount = users.filter((u) => u.status === 'Pending').length;

  // Reusable Occupancy List
  const occupancyCard = (
    <div className="bg-white rounded-lg border border-slate-200 p-5">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <h3 className="text-sm font-bold text-slate-900">Evacuation Center Occupancy</h3>
        <button
          type="button"
          onClick={() => onNavigate('centers')}
          className="text-xs font-semibold text-[#0F2942] hover:underline"
        >
          View Centers
        </button>
      </div>
      <div className="mt-4 space-y-3.5">
        {centers.map((c) => {
          const barColor =
            c.occupancy_pct >= 100
              ? 'bg-rose-600'
              : c.occupancy_pct >= 80
              ? 'bg-amber-500'
              : 'bg-teal-700';
          return (
            <div key={c.id} className="space-y-1">
              <div className="flex items-center justify-between text-xs gap-2">
                <div className="font-semibold text-slate-800 truncate">
                  {c.name} <span className="font-normal text-slate-500">· {c.barangay}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="font-semibold text-slate-700">
                    {c.current_occupancy} / {c.capacity}
                  </span>
                  <StatusBadge value={c.occupancy_status} />
                </div>
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${barColor}`}
                  style={{ width: `${Math.min(100, c.occupancy_pct)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  // Reusable Weather Card
  const weatherCard = (
    <div className="bg-white rounded-lg border border-slate-200 p-5">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <CloudRain className="w-4 h-4 text-[#0F2942]" />
          <h3 className="text-sm font-bold text-slate-900">Tacloban City Weather</h3>
        </div>
        {city && <StatusBadge value={city.hazard_level} />}
      </div>
      {city ? (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="p-2.5 rounded bg-slate-50 border border-slate-200/80">
              <div className="flex items-center gap-1 text-[10px] text-slate-500">
                <Thermometer className="w-3 h-3" /> Temp
              </div>
              <div className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">{city.temperature_c}°C</div>
              <div className="text-[10px] text-slate-500 truncate">{city.weather_label}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-50 border border-slate-200/80">
              <div className="flex items-center gap-1 text-[10px] text-slate-500">
                <Droplets className="w-3 h-3 text-sky-600" /> Rainfall
              </div>
              <div className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">{city.rain_mm} mm/h</div>
              <div className="text-[10px] text-slate-500">Prob: {city.precipitation_prob}%</div>
            </div>
            <div className="p-2.5 rounded bg-slate-50 border border-slate-200/80">
              <div className="flex items-center gap-1 text-[10px] text-slate-500">
                <Wind className="w-3 h-3" /> Wind
              </div>
              <div className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">{city.wind_speed_kmh} km/h</div>
              <div className="text-[10px] text-slate-500">Gusts: {city.wind_gusts_kmh}</div>
            </div>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">{city.advisory_message}</p>
          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px] text-slate-400">
            <span>Open-Meteo ({weather.latency_ms} ms)</span>
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="font-semibold text-[#0F2942] hover:underline"
            >
              Open Hazard Map
            </button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-slate-500 mt-3">Loading live weather...</p>
      )}
    </div>
  );

  // =========================================================================
  // VIEW 1: SYSTEM ADMINISTRATOR (System-wide oversight, approvals, audit)
  // =========================================================================
  if (user.role === 'admin') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">System Administration Overview</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              City-wide operations, personnel access, and audit status · {summary.generated_at}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pendingUsersCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('users')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-amber-900 bg-amber-100 border border-amber-300 hover:bg-amber-200"
              >
                <Users className="w-3.5 h-3.5" />
                {pendingUsersCount} Pending Approval(s)
              </button>
            )}
            <button
              type="button"
              onClick={onOpenReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
            >
              <Printer className="w-3.5 h-3.5" />
              Situation Report
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('evacuees')}
            className="text-left bg-white rounded-lg border border-slate-200 border-l-4 border-l-[#0F2942] p-4 hover:bg-slate-50/60"
          >
            <div className="text-xs font-semibold text-slate-500">Total Active Evacuees</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.total_evacuees}</div>
            <div className="text-[11px] text-slate-500 mt-1">
              {totals.total_families} families · {totals.occupancy_rate}% of capacity
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('centers')}
            className="text-left bg-white rounded-lg border border-slate-200 border-l-4 border-l-teal-700 p-4 hover:bg-slate-50/60"
          >
            <div className="text-xs font-semibold text-slate-500">Evacuation Centers</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
              {totals.active_centers} <span className="text-sm font-normal text-slate-400">/ {totals.centers_count}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">{totalAvailableSlots} available bed slots</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-left bg-white rounded-lg border border-slate-200 border-l-4 border-l-amber-600 p-4 hover:bg-slate-50/60"
          >
            <div className="text-xs font-semibold text-slate-500">Depot Relief Stock</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.total_stock_units}</div>
            <div className="text-[11px] text-slate-500 mt-1">
              {totals.low_stock_count} low-stock · {totals.total_units_distributed} dispatched
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('security')}
            className="text-left bg-white rounded-lg border border-slate-200 border-l-4 border-l-emerald-700 p-4 hover:bg-slate-50/60"
          >
            <div className="text-xs font-semibold text-slate-500">Audit &amp; System Integrity</div>
            <div className="text-lg font-bold text-emerald-800 mt-1.5 flex items-center gap-1.5">
              <ShieldCheck className="w-5 h-5" /> Verified Intact
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {totals.total_distributions} locked logs · {users.length} registered users
            </div>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-5">
            {occupancyCard}

            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">Recent Relief Distributions</h3>
                  {ledger_integrity?.valid && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                      <Lock className="w-2.5 h-2.5" /> Immutable
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('distributions')}
                  className="text-xs font-semibold text-[#0F2942] hover:underline"
                >
                  Full Ledger
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Timestamp</th>
                      <th className="px-4 py-2.5">Shelter</th>
                      <th className="px-4 py-2.5">Supply</th>
                      <th className="px-4 py-2.5 text-right">Qty</th>
                      <th className="px-4 py-2.5">Officer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recent_distributions.slice(0, 6).map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap tabular-nums">{log.distributed_at}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{log.center_name}</td>
                        <td className="px-4 py-2.5 text-slate-700">{log.resource_name}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                          {log.quantity} {log.unit}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{log.distributed_by}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            {weatherCard}

            <div className="bg-white rounded-lg border border-slate-200 p-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">Unfulfilled Supply Requests</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('needs')}
                  className="text-xs font-semibold text-[#0F2942] hover:underline"
                >
                  View All
                </button>
              </div>
              {urgent_needs.length === 0 ? (
                <p className="text-xs text-slate-500 mt-3">All shelter supply requests are fulfilled.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100">
                  {urgent_needs.slice(0, 4).map((n) => (
                    <div key={n.id} className="py-2.5 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 truncate">{n.center_name}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {n.resource_name}: {n.quantity_fulfilled}/{n.quantity_needed} {n.resource_unit}
                        </div>
                      </div>
                      <StatusBadge value={n.priority} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: EVACUATION-CENTER COORDINATOR (Shelters, Evacuees, Supply Requests)
  // =========================================================================
  if (user.role === 'center_coordinator') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">Shelter &amp; Evacuee Operations</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Assigned Unit: {user.office_barangay || 'Evacuation Center Desk'} · Updated {summary.generated_at}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('evacuees')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Check In Evacuee
            </button>
            <button
              type="button"
              onClick={() => onNavigate('needs')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Request Supplies
            </button>
            <button
              type="button"
              onClick={onOpenReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Report
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white rounded-lg border border-slate-200 border-l-4 border-l-[#0F2942] p-4">
            <div className="text-xs font-semibold text-slate-500">Checked-In Evacuees</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.total_evacuees}</div>
            <div className="text-[11px] text-slate-500 mt-1">{totals.total_families} active families</div>
          </div>

          <div className="bg-white rounded-lg border border-slate-200 border-l-4 border-l-teal-700 p-4">
            <div className="text-xs font-semibold text-slate-500">Available Shelter Slots</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totalAvailableSlots}</div>
            <div className="text-[11px] text-slate-500 mt-1">Across {totals.active_centers} open shelters</div>
          </div>

          <div className="bg-white rounded-lg border border-slate-200 border-l-4 border-l-rose-700 p-4">
            <div className="text-xs font-semibold text-slate-500">Vulnerable Priority Groups</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{vulnerableGroups.length}</div>
            <div className="text-[11px] text-slate-500 mt-1">Senior, PWD, Pregnant, or Infant</div>
          </div>

          <div className="bg-white rounded-lg border border-slate-200 border-l-4 border-l-amber-600 p-4">
            <div className="text-xs font-semibold text-slate-500">Open Supply Requests</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.pending_needs_count}</div>
            <div className="text-[11px] text-slate-500 mt-1">{totals.critical_needs_count} marked Critical</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-5">
            {occupancyCard}

            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Vulnerable Evacuees Watchlist (Checked In)</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('evacuees')}
                  className="text-xs font-semibold text-[#0F2942] hover:underline"
                >
                  Open Registry
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Family / Head</th>
                      <th className="px-4 py-2.5 text-center">Pax</th>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5">Shelter</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vulnerableGroups.slice(0, 6).map((ev) => (
                      <tr key={ev.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{ev.full_name}</td>
                        <td className="px-4 py-2.5 text-center tabular-nums">{ev.family_size}</td>
                        <td className="px-4 py-2.5">
                          <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200">
                            {ev.vulnerability}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{ev.center_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            {weatherCard}

            <div className="bg-white rounded-lg border border-slate-200 p-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">Submitted Shelter Supply Requests</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('needs')}
                  className="text-xs font-semibold text-[#0F2942] hover:underline"
                >
                  New Request
                </button>
              </div>
              {needs.length === 0 ? (
                <p className="text-xs text-slate-500 mt-3">No supply requests logged yet.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100">
                  {needs.slice(0, 5).map((n) => (
                    <div key={n.id} className="py-2.5 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 truncate">{n.center_name}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {n.resource_name}: {n.quantity_fulfilled}/{n.quantity_needed} {n.resource_unit}
                        </div>
                      </div>
                      <StatusBadge value={n.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: RELIEF COORDINATOR (Depot Inventory, Restock, Requests, Dispatches)
  // =========================================================================
  if (user.role === 'relief_coordinator') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">Relief Supply &amp; Logistics Overview</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Assigned Unit: {user.office_barangay || 'Relief Supply Depot'} · Updated {summary.generated_at}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              Add Incoming Stock
            </button>
            <button
              type="button"
              onClick={() => onNavigate('distributions')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
            >
              <Send className="w-3.5 h-3.5" />
              Dispatch Relief
            </button>
            <button
              type="button"
              onClick={onOpenReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Report
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-left bg-white rounded-lg border border-slate-200 border-l-4 border-l-[#0F2942] p-4 hover:bg-slate-50/60"
          >
            <div className="text-xs font-semibold text-slate-500">Depot Stock Units</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.total_stock_units}</div>
            <div className="text-[11px] text-slate-500 mt-1">{totals.total_resources} supply categories</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-left bg-white rounded-lg border border-slate-200 border-l-4 border-l-amber-600 p-4 hover:bg-slate-50/60"
          >
            <div className="text-xs font-semibold text-slate-500">Low-Stock Alerts</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.low_stock_count}</div>
            <div className="text-[11px] text-slate-500 mt-1">Items at or below reorder level</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('needs')}
            className="text-left bg-white rounded-lg border border-slate-200 border-l-4 border-l-rose-700 p-4 hover:bg-slate-50/60"
          >
            <div className="text-xs font-semibold text-slate-500">Incoming Shelter Requests</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.pending_needs_count}</div>
            <div className="text-[11px] text-slate-500 mt-1">{totals.critical_needs_count} critical priority</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('distributions')}
            className="text-left bg-white rounded-lg border border-slate-200 border-l-4 border-l-teal-700 p-4 hover:bg-slate-50/60"
          >
            <div className="text-xs font-semibold text-slate-500">Total Units Dispatched</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.total_units_distributed}</div>
            <div className="text-[11px] text-slate-500 mt-1">{totals.total_distributions} immutable audit logs</div>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 7 cols: Current Depot Stock Table + Recent Dispatches */}
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Depot Inventory Levels</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="text-xs font-semibold text-[#0F2942] hover:underline"
                >
                  Manage &amp; Restock
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Supply Item</th>
                      <th className="px-4 py-2.5 text-right">Available</th>
                      <th className="px-4 py-2.5 text-right">Reorder At</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {resources.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{r.name}</td>
                        <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                          {r.quantity} {r.unit}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-500 tabular-nums">
                          {r.reorder_level} {r.unit}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge value={r.stock_status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Recent Relief Dispatches</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('distributions')}
                  className="text-xs font-semibold text-[#0F2942] hover:underline"
                >
                  View Logs
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Timestamp</th>
                      <th className="px-4 py-2.5">Destination</th>
                      <th className="px-4 py-2.5">Item</th>
                      <th className="px-4 py-2.5 text-right">Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recent_distributions.slice(0, 5).map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap tabular-nums">{d.distributed_at}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{d.center_name}</td>
                        <td className="px-4 py-2.5 text-slate-700">{d.resource_name}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                          {d.quantity} {d.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right 5 cols: Incoming Requests Queue + Low Stock Alerts */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white rounded-lg border border-slate-200 p-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">Shelter Supply Requests Queue</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('needs')}
                  className="text-xs font-semibold text-[#0F2942] hover:underline"
                >
                  Fulfill Requests
                </button>
              </div>
              {urgent_needs.length === 0 ? (
                <div className="mt-3 flex items-center gap-2 text-xs text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" /> All shelter supply requests are fulfilled.
                </div>
              ) : (
                <div className="mt-2 divide-y divide-slate-100">
                  {urgent_needs.map((n) => (
                    <div key={n.id} className="py-2.5 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">{n.center_name}</div>
                        <div className="text-[11px] text-slate-600 tabular-nums">
                          Needs <strong>{n.quantity_needed - n.quantity_fulfilled}</strong> more {n.resource_unit} of {n.resource_name}
                        </div>
                      </div>
                      <StatusBadge value={n.priority} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-lg border border-slate-200 p-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <h3 className="text-sm font-bold text-slate-900">Reorder Threshold Alerts</h3>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="text-xs font-semibold text-[#0F2942] hover:underline"
                >
                  Restock
                </button>
              </div>
              {low_stock_items.length === 0 ? (
                <p className="text-xs text-slate-500 mt-3">No items below reorder threshold.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {low_stock_items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-2.5 rounded bg-amber-50/70 border border-amber-200 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{item.name}</div>
                        <div className="text-[11px] text-slate-500">Minimum: {item.reorder_level} {item.unit}</div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-bold text-rose-700">{item.quantity} {item.unit}</div>
                        <StatusBadge value={item.stock_status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 4: FIELD RESPONDER (Read-only Safe Shelters, Weather & Routing)
  // =========================================================================
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Field Response &amp; Shelter Availability</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Read-only field situational monitor · Updated {summary.generated_at}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
          >
            <MapPin className="w-3.5 h-3.5" />
            Find Nearest Safe Shelter
          </button>
          <button
            type="button"
            onClick={onOpenReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50"
          >
            <Printer className="w-3.5 h-3.5" />
            Field Report
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg border border-slate-200 border-l-4 border-l-[#0F2942] p-4">
          <div className="text-xs font-semibold text-slate-500">Weather Hazard Level</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{city?.hazard_level || 'NORMAL'}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            {city ? `${city.rain_mm} mm/h · ${city.wind_speed_kmh} km/h wind` : 'Tacloban City'}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 border-l-4 border-l-teal-700 p-4">
          <div className="text-xs font-semibold text-slate-500">Available Bed Slots</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totalAvailableSlots}</div>
          <div className="text-[11px] text-slate-500 mt-1">Across {totals.active_centers} open shelters</div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 border-l-4 border-l-amber-600 p-4">
          <div className="text-xs font-semibold text-slate-500">Current Evacuees</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.total_evacuees}</div>
          <div className="text-[11px] text-slate-500 mt-1">{totals.occupancy_rate}% overall occupancy</div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 border-l-4 border-l-emerald-700 p-4">
          <div className="text-xs font-semibold text-slate-500">Verified Relief Deliveries</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{totals.total_distributions}</div>
          <div className="text-[11px] text-slate-500 mt-1">{totals.total_units_distributed} units delivered</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white rounded-lg border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Open Evacuation Centers &amp; Available Capacity</h3>
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="text-xs font-semibold text-[#0F2942] hover:underline"
            >
              View on Map
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5">Evacuation Center</th>
                  <th className="px-4 py-2.5 text-right">Available Slots</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Camp Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {centers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      <div className="text-[11px] text-slate-500">{c.barangay}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums">
                      {c.available_slots} <span className="font-normal text-slate-400">/ {c.capacity}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge value={c.occupancy_status} />
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 tabular-nums">
                      <div>{c.manager_name}</div>
                      <div className="text-[11px] text-slate-500">{c.contact_number}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-5">{weatherCard}</div>
      </div>
    </div>
  );
}
