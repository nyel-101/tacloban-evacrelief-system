import React from 'react';
import { Printer, Download, X, FileSpreadsheet } from 'lucide-react';

const ROLE_TITLES = {
  admin: 'System Administrator',
  center_coordinator: 'Evacuation-Center Coordinator',
  relief_coordinator: 'Relief Coordinator',
  responder: 'Field Responder',
};

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildStandaloneReportHtml({ summary, centers, resources, needs, distributions, weather, user }) {
  const totals = summary?.totals || {};
  const city = weather?.city;
  const generatedAt = summary?.generated_at || new Date().toLocaleString();

  const centerRows = (centers || [])
    .map(
      (c) => `
      <tr>
        <td><strong>${escapeHtml(c.name)}</strong><br/><span class="muted">${escapeHtml(c.barangay)}</span></td>
        <td>${escapeHtml(c.status)}</td>
        <td class="num">${c.current_occupancy} / ${c.capacity}</td>
        <td class="num">${c.available_slots}</td>
        <td class="num">${c.occupancy_pct}%</td>
        <td>${escapeHtml(c.manager_name)} (${escapeHtml(c.contact_number)})</td>
      </tr>`
    )
    .join('');

  const resourceRows = (resources || [])
    .map(
      (r) => `
      <tr>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td>${escapeHtml(r.category)}</td>
        <td class="num">${r.quantity} ${escapeHtml(r.unit)}</td>
        <td class="num">${r.reorder_level} ${escapeHtml(r.unit)}</td>
        <td>${escapeHtml(r.stock_status)}</td>
      </tr>`
    )
    .join('');

  const distRows = (distributions || [])
    .slice(0, 15)
    .map(
      (d) => `
      <tr>
        <td class="num">#${d.id}</td>
        <td>${escapeHtml(d.distributed_at)}</td>
        <td>${escapeHtml(d.center_name)}</td>
        <td>${escapeHtml(d.resource_name)}</td>
        <td class="num">${d.quantity} ${escapeHtml(d.unit)}</td>
        <td>${escapeHtml(d.recipient_group)}</td>
        <td>${escapeHtml(d.distributed_by)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Tacloban City DRRMO — Situation Report (${escapeHtml(generatedAt)})</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 28px; background: #fff; font-size: 12px; line-height: 1.45; }
    .header { border-bottom: 2px solid #0f2942; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-end; }
    .header h1 { margin: 0; font-size: 18px; color: #0f2942; text-transform: uppercase; letter-spacing: 0.4px; }
    .header p { margin: 3px 0 0; color: #475569; font-size: 11px; }
    .meta { text-align: right; font-size: 11px; color: #334155; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-left: 4px solid #0f2942; padding: 10px 12px; border-radius: 4px; }
    .kpi .lbl { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: bold; }
    .kpi .val { font-size: 18px; font-weight: bold; margin-top: 4px; color: #0f172a; }
    .kpi .sub { font-size: 10px; color: #475569; margin-top: 2px; }
    .weather-box { background: #f8fafc; border: 1px solid #cbd5e1; padding: 10px 12px; border-radius: 4px; margin-bottom: 18px; }
    h2 { font-size: 13px; text-transform: uppercase; color: #0f2942; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin: 18px 0 8px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-size: 10px; text-transform: uppercase; color: #334155; }
    .num { text-align: right; white-space: nowrap; }
    .muted { color: #64748b; font-size: 11px; }
    .footer { margin-top: 24px; padding-top: 10px; border-top: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 11px; color: #475569; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <p style="font-weight:bold;color:#0f2942;margin-bottom:2px;">REPUBLIC OF THE PHILIPPINES · CITY GOVERNMENT OF TACLOBAN</p>
      <h1>City Disaster Risk Reduction and Management Office</h1>
      <p>Official Evacuation &amp; Relief Operations Situation Report</p>
    </div>
    <div class="meta">
      <div><strong>Compiled:</strong> ${escapeHtml(generatedAt)}</div>
      <div><strong>Prepared By:</strong> ${escapeHtml(user?.full_name)} (${escapeHtml(ROLE_TITLES[user?.role] || user?.role)})</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="lbl">Active Evacuees</div>
      <div class="val">${totals.total_evacuees ?? 0}</div>
      <div class="sub">${totals.total_families ?? 0} families (${totals.occupancy_rate ?? 0}% capacity)</div>
    </div>
    <div class="kpi">
      <div class="lbl">Open Shelters</div>
      <div class="val">${totals.active_centers ?? 0} / ${totals.centers_count ?? 0}</div>
      <div class="sub">Total capacity: ${totals.total_capacity ?? 0} persons</div>
    </div>
    <div class="kpi">
      <div class="lbl">Relief Stock On Hand</div>
      <div class="val">${totals.total_stock_units ?? 0}</div>
      <div class="sub">${totals.low_stock_count ?? 0} low-stock alert(s)</div>
    </div>
    <div class="kpi">
      <div class="lbl">Total Dispatched</div>
      <div class="val">${totals.total_units_distributed ?? 0}</div>
      <div class="sub">${totals.total_distributions ?? 0} verified distributions</div>
    </div>
  </div>

  ${
    city
      ? `<div class="weather-box">
          <strong>Current Tacloban Weather Advisory (${escapeHtml(city.hazard_level)}):</strong>
          ${city.temperature_c}°C, ${escapeHtml(city.weather_label)} · Rainfall: ${city.rain_mm} mm/h · Wind: ${city.wind_speed_kmh} km/h.
          ${escapeHtml(city.advisory_message)}
        </div>`
      : ''
  }

  <h2>1. Evacuation Center Occupancy Status</h2>
  <table>
    <thead>
      <tr>
        <th>Evacuation Center</th>
        <th>Status</th>
        <th class="num">Occupancy</th>
        <th class="num">Available Slots</th>
        <th class="num">Rate</th>
        <th>Camp Manager &amp; Contact</th>
      </tr>
    </thead>
    <tbody>${centerRows}</tbody>
  </table>

  <h2>2. Relief Supply Inventory Summary</h2>
  <table>
    <thead>
      <tr>
        <th>Relief Item</th>
        <th>Category</th>
        <th class="num">Available Stock</th>
        <th class="num">Reorder Level</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>${resourceRows}</tbody>
  </table>

  <h2>3. Recent Verified Relief Distributions</h2>
  <table>
    <thead>
      <tr>
        <th class="num">Log #</th>
        <th>Timestamp</th>
        <th>Destination Shelter</th>
        <th>Relief Item</th>
        <th class="num">Quantity</th>
        <th>Recipient Group</th>
        <th>Dispatched By</th>
      </tr>
    </thead>
    <tbody>${distRows || '<tr><td colspan="7">No distributions recorded yet.</td></tr>'}</tbody>
  </table>

  <div class="footer">
    <span>Data privacy governed under Republic Act No. 10173. Audit logs protected by SHA-256 hash verification.</span>
    <span>Tacloban City DRRMO Operations Portal</span>
  </div>
</body>
</html>`;
}

export default function SituationReportModal({
  isOpen,
  onClose,
  summary,
  centers,
  resources,
  needs,
  distributions,
  weather,
  user,
  onNotify,
}) {
  if (!isOpen || !summary) return null;

  const { totals } = summary;
  const city = weather?.city;

  function handleDownloadReport() {
    const html = buildStandaloneReportHtml({
      summary,
      centers,
      resources,
      needs,
      distributions,
      weather,
      user,
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `Tacloban_DRRMO_Situation_Report_${stamp}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (onNotify) {
      onNotify('Official Situation Report downloaded. Open the downloaded file in Chrome/Edge to print or save as PDF.', 'success');
    }
  }

  function handlePrintNow() {
    const html = buildStandaloneReportHtml({
      summary,
      centers,
      resources,
      needs,
      distributions,
      weather,
      user,
    });
    const printWin = window.open('', '_blank', 'width=980,height=760');
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => {
        try {
          printWin.print();
        } catch {
          // user can press Ctrl+P in the opened window
        }
      }, 300);
    } else {
      // Fallback to in-page @media print
      window.print();
    }
  }

  function handleDownloadCsvSummary() {
    const lines = [
      ['TACLOBAN CITY DRRMO - SITUATION REPORT'],
      ['Compiled At', summary.generated_at],
      ['Prepared By', `${user.full_name} (${ROLE_TITLES[user.role] || user.role})`],
      [],
      ['EVACUATION CENTER', 'BARANGAY', 'STATUS', 'OCCUPANCY', 'CAPACITY', 'AVAILABLE SLOTS', 'OCCUPANCY %'],
      ...(centers || []).map((c) => [
        c.name,
        c.barangay,
        c.status,
        c.current_occupancy,
        c.capacity,
        c.available_slots,
        `${c.occupancy_pct}%`,
      ]),
      [],
      ['RELIEF ITEM', 'CATEGORY', 'AVAILABLE STOCK', 'UNIT', 'REORDER LEVEL', 'STATUS'],
      ...(resources || []).map((r) => [r.name, r.category, r.quantity, r.unit, r.reorder_level, r.stock_status]),
    ];
    const csv = lines
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Tacloban_DRRMO_Report_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (onNotify) onNotify('Situation Report spreadsheet (.csv) downloaded.', 'success');
  }

  return (
    <div className="print-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto">
      <div className="print-modal-card relative w-full max-w-4xl bg-white rounded-lg shadow-xl border border-slate-200 overflow-hidden my-auto">
        {/* Action Bar (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 bg-slate-100 border-b border-slate-200">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Official Situation Report Preview</h3>
            <p className="text-[11px] text-slate-500">
              Preview, print, or download a formatted report document.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsvSummary}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Download Report File
            </button>
            <button
              type="button"
              onClick={handlePrintNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-200"
              aria-label="Close report preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Official Document Body */}
        <div className="print-scroll-body p-6 sm:p-8 max-h-[80vh] overflow-y-auto space-y-6 text-xs text-slate-800">
          {/* Official Letterhead */}
          <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b-2 border-[#0F2942]">
            <div>
              <div className="text-[10px] font-bold tracking-wider uppercase text-[#0F2942]">
                Republic of the Philippines · City Government of Tacloban
              </div>
              <h1 className="text-lg font-bold text-slate-900 mt-0.5">
                City Disaster Risk Reduction and Management Office
              </h1>
              <p className="text-xs text-slate-500">Evacuation &amp; Relief Operations Situation Report</p>
            </div>
            <div className="text-right text-[11px] text-slate-600 space-y-0.5">
              <div>
                <strong>Compiled:</strong> {summary.generated_at}
              </div>
              <div>
                <strong>Prepared By:</strong> {user.full_name} ({ROLE_TITLES[user.role] || user.role})
              </div>
            </div>
          </div>

          {/* Key Totals */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded border border-slate-200 border-l-4 border-l-[#0F2942]">
              <div className="text-[10px] font-bold uppercase text-slate-500">Active Evacuees</div>
              <div className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">{totals.total_evacuees}</div>
              <div className="text-[11px] text-slate-500">
                {totals.total_families} families ({totals.occupancy_rate}%)
              </div>
            </div>
            <div className="p-3 rounded border border-slate-200 border-l-4 border-l-teal-700">
              <div className="text-[10px] font-bold uppercase text-slate-500">Open Shelters</div>
              <div className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">
                {totals.active_centers} / {totals.centers_count}
              </div>
              <div className="text-[11px] text-slate-500">{totals.total_capacity} total slots</div>
            </div>
            <div className="p-3 rounded border border-slate-200 border-l-4 border-l-amber-600">
              <div className="text-[10px] font-bold uppercase text-slate-500">Relief Stock</div>
              <div className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">{totals.total_stock_units}</div>
              <div className="text-[11px] text-slate-500">{totals.low_stock_count} low-stock item(s)</div>
            </div>
            <div className="p-3 rounded border border-slate-200 border-l-4 border-l-emerald-700">
              <div className="text-[10px] font-bold uppercase text-slate-500">Units Dispatched</div>
              <div className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">
                {totals.total_units_distributed}
              </div>
              <div className="text-[11px] text-slate-500">{totals.total_distributions} locked logs</div>
            </div>
          </div>

          {city && (
            <div className="p-3 rounded bg-slate-50 border border-slate-200 text-xs">
              <strong>Current Tacloban Weather ({city.hazard_level}):</strong> {city.temperature_c}°C,{' '}
              {city.weather_label} · Rainfall: {city.rain_mm} mm/h · Wind: {city.wind_speed_kmh} km/h.{' '}
              {city.advisory_message}
            </div>
          )}

          {/* Section 1: Shelters */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F2942] pb-1.5 border-b border-slate-200 mb-2">
              1. Evacuation Center Occupancy Breakdown
            </h4>
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-[10px] uppercase text-slate-600">
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Shelter Name</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Barangay</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-right">Occupancy</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-right">Available</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {(centers || []).map((c) => (
                  <tr key={c.id}>
                    <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">{c.name}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{c.barangay}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                      {c.current_occupancy} / {c.capacity} ({c.occupancy_pct}%)
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                      {c.available_slots}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{c.occupancy_status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Section 2: Inventory */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F2942] pb-1.5 border-b border-slate-200 mb-2">
              2. Relief Supply Inventory
            </h4>
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-[10px] uppercase text-slate-600">
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Supply Item</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Category</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-right">On Hand</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Stock Status</th>
                </tr>
              </thead>
              <tbody>
                {(resources || []).map((r) => (
                  <tr key={r.id}>
                    <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">{r.name}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{r.category}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                      {r.quantity} {r.unit}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{r.stock_status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Section 3: Recent Distributions */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F2942] pb-1.5 border-b border-slate-200 mb-2">
              3. Recent Relief Distributions
            </h4>
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-[10px] uppercase text-slate-600">
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Timestamp</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Shelter</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Supply</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-right">Dispatched</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Officer</th>
                </tr>
              </thead>
              <tbody>
                {(distributions || []).slice(0, 10).map((d) => (
                  <tr key={d.id}>
                    <td className="border border-slate-300 px-2.5 py-1.5 tabular-nums">{d.distributed_at}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">{d.center_name}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{d.resource_name}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                      {d.quantity} {d.unit}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{d.distributed_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
