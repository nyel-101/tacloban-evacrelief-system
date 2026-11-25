import React, { useState } from 'react';
import { Lock, ShieldCheck, Send, Download, Search, AlertCircle } from 'lucide-react';
import Modal from '../components/Modal';
import { apiRequest } from '../api/client';

export default function DistributionsPage({ distributionsData, centers, resources, needs, user, onRefresh, onNotify }) {
  const canDispatch = ['admin', 'relief_coordinator'].includes(user.role);
  const logs = distributionsData?.logs || [];
  const integrity = distributionsData?.integrity;

  const [search, setSearch] = useState('');
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [form, setForm] = useState({
    center_id: '',
    resource_id: '',
    quantity: 10,
    recipient_group: '',
    need_id: '',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const selectedResource = resources.find((r) => String(r.id) === String(form.resource_id));
  const pendingNeeds = needs.filter((n) => n.status !== 'Fulfilled');

  const filteredLogs = logs.filter((l) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      l.center_name.toLowerCase().includes(q) ||
      l.resource_name.toLowerCase().includes(q) ||
      l.recipient_group.toLowerCase().includes(q) ||
      l.distributed_by.toLowerCase().includes(q)
    );
  });

  function openDispatchModal() {
    setForm({
      center_id: centers[0]?.id || '',
      resource_id: resources[0]?.id || '',
      quantity: 10,
      recipient_group: '',
      need_id: '',
      notes: '',
    });
    setDispatchOpen(true);
  }

  async function handleDispatchSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/api/distributions', {
        method: 'POST',
        body: JSON.stringify({
          center_id: parseInt(form.center_id, 10),
          resource_id: parseInt(form.resource_id, 10),
          quantity: parseInt(form.quantity, 10),
          recipient_group: form.recipient_group,
          need_id: form.need_id ? parseInt(form.need_id, 10) : null,
          notes: form.notes,
        }),
      });
      onNotify('Distribution logged permanently. Inventory deducted and synced in real time.', 'success');
      setDispatchOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExportCsv() {
    try {
      const csvText = await apiRequest('/api/distributions/export/csv');
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tacloban_distribution_audit_logs.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify('Immutable distribution ledger exported to CSV.', 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Relief Distribution Logs</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Append-only operational logs protected by SHA-256 cryptographic chaining and database-level immutability triggers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {canDispatch && (
            <button
              type="button"
              onClick={openDispatchModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] shadow-sm"
            >
              <Send className="w-3.5 h-3.5" />
              Dispatch Relief
            </button>
          )}
        </div>
      </div>

      <div
        className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
          integrity?.valid
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}
      >
        <div className="flex items-start gap-3 text-xs">
          {integrity?.valid ? (
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="font-bold">
              {integrity?.valid
                ? 'Audit Ledger Integrity Verified — Read-Only (Non-Editable / Non-Deletable)'
                : 'Audit Chain Tampering Alert'}
            </div>
            <p className="mt-0.5 opacity-90">{integrity?.message}</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/80 border border-emerald-300 text-[11px] font-bold text-emerald-800">
          <Lock className="w-3 h-3" /> Append-Only Enforced
        </span>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter logs by center, relief item, recipient, or officer..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Log #</th>
                <th className="px-4 py-3">Timestamp (PHT)</th>
                <th className="px-4 py-3">Evacuation Center</th>
                <th className="px-4 py-3">Relief Item</th>
                <th className="px-4 py-3 text-right">Dispatched</th>
                <th className="px-4 py-3 text-right">Post-Stock</th>
                <th className="px-4 py-3">Recipient Group</th>
                <th className="px-4 py-3">Dispatched By</th>
                <th className="px-4 py-3">SHA-256 Proof</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-bold text-slate-700 tabular-nums">#{log.id}</td>
                  <td className="px-4 py-3 text-slate-600 whitespace-nowrap tabular-nums">{log.distributed_at}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900">{log.center_name}</td>
                  <td className="px-4 py-3 text-slate-800">{log.resource_name}</td>
                  <td className="px-4 py-3 text-right font-bold text-blue-700 tabular-nums">
                    -{log.quantity} {log.unit}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-600 tabular-nums">
                    {log.remaining_stock} {log.unit}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <div>{log.recipient_group}</div>
                    {log.notes && <div className="text-[11px] text-slate-400">{log.notes}</div>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{log.distributed_by}</td>
                  <td className="px-4 py-3">
                    <span
                      title={log.record_hash}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]"
                    >
                      <Lock className="w-2.5 h-2.5 text-emerald-600" />
                      {log.record_hash.slice(0, 12)}...
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        isOpen={dispatchOpen}
        onClose={() => setDispatchOpen(false)}
        title="Dispatch Relief Supplies"
        subtitle="Warning: Once confirmed, this distribution log is permanently locked and cannot be edited or deleted."
      >
        <form onSubmit={handleDispatchSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Destination Evacuation Center *</label>
            <select
              required
              value={form.center_id}
              onChange={(e) => setForm({ ...form, center_id: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            >
              {centers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.current_occupancy} active evacuees)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Relief Resource *</label>
            <select
              required
              value={form.resource_id}
              onChange={(e) => setForm({ ...form, resource_id: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            >
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} — Available: {r.quantity} {r.unit}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Quantity to Dispatch {selectedResource ? `(${selectedResource.unit})` : ''} *
              </label>
              <input
                type="number"
                required
                min="1"
                max={selectedResource?.quantity || 1}
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                className="w-full px-3 py-2 text-sm font-semibold border border-slate-300 rounded-lg"
              />
              {selectedResource && (
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  Auto post-dispatch stock:{' '}
                  <strong>{Math.max(0, selectedResource.quantity - (parseInt(form.quantity || '0', 10) || 0))}</strong>{' '}
                  {selectedResource.unit}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Link to Pending Need (Optional)</label>
              <select
                value={form.need_id}
                onChange={(e) => setForm({ ...form, need_id: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="">Standalone dispatch</option>
                {pendingNeeds.map((n) => (
                  <option key={n.id} value={n.id}>
                    #{n.id}: {n.center_name} ({n.resource_name})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Recipient Group / Batch *</label>
            <input
              type="text"
              required
              value={form.recipient_group}
              onChange={(e) => setForm({ ...form, recipient_group: e.target.value })}
              placeholder="e.g., Bay A Families (35 Households)"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Dispatch Remarks</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Vehicle plate, handover officer, or batch reference"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDispatchOpen(false)}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedResource || selectedResource.quantity <= 0}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] disabled:bg-slate-400"
            >
              {submitting ? 'Recording...' : 'Confirm & Lock Distribution Log'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
