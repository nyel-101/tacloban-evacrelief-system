import React, { useState } from 'react';
import { Plus, Truck } from 'lucide-react';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { apiRequest } from '../api/client';

export default function NeedsPage({ needs, centers, resources, user, onRefresh, onNotify }) {
  const canReport = ['admin', 'center_coordinator', 'relief_coordinator'].includes(user.role);
  const canDispatch = ['admin', 'relief_coordinator'].includes(user.role);

  const [reportOpen, setReportOpen] = useState(false);
  const [form, setForm] = useState({
    center_id: '',
    resource_id: '',
    quantity_needed: 30,
    priority: 'High',
    remarks: '',
  });

  const [fulfillNeed, setFulfillNeed] = useState(null);
  const [dispatchQty, setDispatchQty] = useState('');
  const [recipientGroup, setRecipientGroup] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleReportSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/api/needs', {
        method: 'POST',
        body: JSON.stringify({
          center_id: parseInt(form.center_id, 10),
          resource_id: parseInt(form.resource_id, 10),
          quantity_needed: parseInt(form.quantity_needed, 10),
          priority: form.priority,
          remarks: form.remarks,
        }),
      });
      onNotify('Community need logged and broadcasted to Relief Coordinators.', 'success');
      setReportOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function openFulfill(need) {
    const remaining = Math.max(1, need.quantity_needed - need.quantity_fulfilled);
    setFulfillNeed(need);
    setDispatchQty(String(Math.min(remaining, need.available_stock || remaining)));
    setRecipientGroup(`Registered Evacuees — ${need.center_name}`);
  }

  async function handleFulfillSubmit(e) {
    e.preventDefault();
    if (!fulfillNeed) return;
    setSubmitting(true);
    try {
      await apiRequest('/api/distributions', {
        method: 'POST',
        body: JSON.stringify({
          center_id: fulfillNeed.center_id,
          resource_id: fulfillNeed.resource_id,
          quantity: parseInt(dispatchQty, 10),
          recipient_group: recipientGroup,
          need_id: fulfillNeed.id,
          notes: `Fulfillment for Need #${fulfillNeed.id}`,
        }),
      });
      onNotify('Relief dispatched! Inventory deducted, need status updated, and immutable audit log recorded.', 'success');
      setFulfillNeed(null);
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Supply Requests (Community Needs)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track shelter supply requests. Fulfilling a need automatically deducts inventory and appends an immutable distribution record.
          </p>
        </div>
        {canReport && (
          <button
            type="button"
            onClick={() => {
              setForm({
                center_id: centers[0]?.id || '',
                resource_id: resources[0]?.id || '',
                quantity_needed: 30,
                priority: 'High',
                remarks: '',
              });
              setReportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] shadow-sm"
          >
            <Plus className="w-4 h-4" />
            New Supply Request
          </button>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Evacuation Center</th>
                <th className="px-4 py-3">Requested Supply</th>
                <th className="px-4 py-3 text-center">Fulfillment Progress</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Remarks</th>
                {canDispatch && <th className="px-4 py-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {needs.map((n) => {
                const pct = Math.min(100, Math.round((n.quantity_fulfilled / n.quantity_needed) * 100));
                return (
                  <tr key={n.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{n.center_name}</div>
                      <div className="text-[11px] text-slate-500">{n.center_barangay}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{n.resource_name}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        Depot Stock: {n.available_stock} {n.resource_unit}
                      </div>
                    </td>
                    <td className="px-4 py-3 min-w-[160px]">
                      <div className="flex justify-between text-[11px] font-semibold tabular-nums mb-1">
                        <span>
                          {n.quantity_fulfilled} / {n.quantity_needed} {n.resource_unit}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div className={`h-full ${pct >= 100 ? 'bg-emerald-600' : 'bg-blue-600'}`} style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={n.priority} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={n.status} />
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs">{n.remarks || '—'}</td>
                    {canDispatch && (
                      <td className="px-4 py-3 text-right">
                        {n.status !== 'Fulfilled' ? (
                          <button
                            type="button"
                            onClick={() => openFulfill(n)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            Dispatch Relief
                          </button>
                        ) : (
                          <span className="text-[11px] text-emerald-700 font-semibold">Completed</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        title="Log Identified Community Need"
        subtitle="Submitted requests immediately appear on the dashboard and Relief Coordinator queue."
      >
        <form onSubmit={handleReportSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Evacuation Center *</label>
            <select
              required
              value={form.center_id}
              onChange={(e) => setForm({ ...form, center_id: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            >
              {centers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.barangay})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Needed Relief Resource *</label>
            <select
              required
              value={form.resource_id}
              onChange={(e) => setForm({ ...form, resource_id: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            >
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} (Available: {r.quantity} {r.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity Needed *</label>
              <input
                type="number"
                required
                min="1"
                value={form.quantity_needed}
                onChange={(e) => setForm({ ...form, quantity_needed: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Priority Level *</label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Operational Remarks</label>
            <textarea
              rows="2"
              value={form.remarks}
              onChange={(e) => setForm({ ...form, remarks: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReportOpen(false)}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
            >
              {submitting ? 'Submitting...' : 'Submit Need Request'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(fulfillNeed)}
        onClose={() => setFulfillNeed(null)}
        title="Fulfill Need via Relief Dispatch"
        subtitle="Atomically deducts depot stock, updates need progress, and writes an immutable audit log."
        maxWidth="max-w-md"
      >
        {fulfillNeed && (
          <form onSubmit={handleFulfillSubmit} className="space-y-4">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div><strong>Center:</strong> {fulfillNeed.center_name}</div>
              <div><strong>Resource:</strong> {fulfillNeed.resource_name}</div>
              <div>
                <strong>Remaining Needed:</strong> {Math.max(0, fulfillNeed.quantity_needed - fulfillNeed.quantity_fulfilled)} {fulfillNeed.resource_unit}
              </div>
              <div>
                <strong>Available in Depot:</strong> {fulfillNeed.available_stock} {fulfillNeed.resource_unit}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Quantity to Dispatch ({fulfillNeed.resource_unit}) *
              </label>
              <input
                type="number"
                required
                min="1"
                max={fulfillNeed.available_stock}
                value={dispatchQty}
                onChange={(e) => setDispatchQty(e.target.value)}
                className="w-full px-3 py-2 text-sm font-semibold border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Recipient Group *</label>
              <input
                type="text"
                required
                value={recipientGroup}
                onChange={(e) => setRecipientGroup(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFulfillNeed(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || fulfillNeed.available_stock <= 0}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] disabled:bg-slate-400"
              >
                {submitting ? 'Dispatching...' : 'Confirm & Lock Audit Log'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
