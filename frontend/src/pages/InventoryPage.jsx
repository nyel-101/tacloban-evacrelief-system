import React, { useState } from 'react';
import { Package, Plus, PlusCircle, ShieldCheck, History, Lock } from 'lucide-react';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { apiRequest } from '../api/client';

const EMPTY_NEW_ITEM = {
  name: '',
  category: 'Food & Nutrition',
  unit: 'packs',
  initial_quantity: 50,
  reorder_level: 20,
  donor_source: 'CDRRMO Tacloban Depot',
  reference_no: '',
};

export default function InventoryPage({ resources, stockInLogs, user, onRefresh, onNotify }) {
  const canManage = ['admin', 'relief_coordinator'].includes(user.role);
  const [newItemOpen, setNewItemOpen] = useState(false);
  const [newForm, setNewForm] = useState(EMPTY_NEW_ITEM);

  const [restockTarget, setRestockTarget] = useState(null);
  const [addedQty, setAddedQty] = useState('50');
  const [donorSource, setDonorSource] = useState('DSWD Region VIII Augmentation');
  const [refNo, setRefNo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function blockNonPositiveKeys(e) {
    if (['-', '+', 'e', 'E', '.'].includes(e.key)) {
      e.preventDefault();
    }
  }

  async function handleCreateItem(e) {
    e.preventDefault();
    const qty = parseInt(newForm.initial_quantity, 10);
    if (!qty || qty <= 0) {
      onNotify('Initial quantity must be a positive whole number greater than 0.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/resources', {
        method: 'POST',
        body: JSON.stringify({
          ...newForm,
          initial_quantity: qty,
          reorder_level: Math.max(0, parseInt(newForm.reorder_level || '0', 10)),
        }),
      });
      onNotify(`New relief item "${newForm.name}" added to inventory.`, 'success');
      setNewItemOpen(false);
      setNewForm(EMPTY_NEW_ITEM);
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRestockSubmit(e) {
    e.preventDefault();
    if (!restockTarget) return;
    const qty = parseInt(addedQty, 10);
    if (!qty || qty <= 0) {
      onNotify('Quantity to add must be a positive integer (> 0). Subtraction is disabled.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/resources/${restockTarget.id}/restock`, {
        method: 'POST',
        body: JSON.stringify({
          added_quantity: qty,
          donor_source: donorSource,
          reference_no: refNo,
        }),
      });
      onNotify(
        `Auto-added +${res.added_quantity} to ${res.resource_name}. New total: ${res.new_quantity} (synced across all terminals).`,
        'success'
      );
      setRestockTarget(null);
      setAddedQty('50');
      setRefNo('');
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const parsedAdd = Math.max(0, parseInt(addedQty || '0', 10) || 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Relief Supply Inventory</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatic additive stock engine — enter incoming supplies and the system calculates totals automatically with zero manual math.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setNewItemOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Register New Relief Item
          </button>
        )}
      </div>

      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start gap-3 text-xs text-emerald-900">
        <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">Automated Positive-Only Restocking &amp; Non-Negative Stock Guard Active</div>
          <p className="text-emerald-800 mt-0.5">
            Restocking only accepts positive incoming quantities and adds them automatically to existing stock. Stock reductions occur exclusively through verified, immutable relief distributions.
          </p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
              <tr>
                <th className="px-5 py-3">Relief Item</th>
                <th className="px-5 py-3">Category</th>
                <th className="px-5 py-3 text-right">Available Stock</th>
                <th className="px-5 py-3 text-right">Reorder Threshold</th>
                <th className="px-5 py-3">Stock Status</th>
                <th className="px-5 py-3">Last Updated</th>
                {canManage && <th className="px-5 py-3 text-right">Auto-Restock</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {resources.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5 font-semibold text-slate-900 flex items-center gap-2">
                    <Package className="w-4 h-4 text-slate-400 shrink-0" />
                    {r.name}
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">{r.category}</td>
                  <td className="px-5 py-3.5 text-right font-bold text-slate-900 tabular-nums text-sm">
                    {r.quantity.toLocaleString()} <span className="text-xs font-normal text-slate-500">{r.unit}</span>
                  </td>
                  <td className="px-5 py-3.5 text-right text-slate-600 tabular-nums">
                    {r.reorder_level} {r.unit}
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge value={r.stock_status} />
                  </td>
                  <td className="px-5 py-3.5 text-slate-500 tabular-nums">{r.updated_at}</td>
                  {canManage && (
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setRestockTarget(r);
                          setAddedQty('50');
                          setDonorSource('DSWD Region VIII Augmentation');
                          setRefNo('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        Add Stock
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-900">Stock-In Audit History (Append-Only)</h3>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
            <Lock className="w-3 h-3" /> Read-Only Ledger
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
              <tr>
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-5 py-3">Item</th>
                <th className="px-5 py-3 text-right">Previous</th>
                <th className="px-5 py-3 text-right">Auto-Added</th>
                <th className="px-5 py-3 text-right">New Total</th>
                <th className="px-5 py-3">Donor / Source</th>
                <th className="px-5 py-3">Recorded By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stockInLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3 text-slate-500 whitespace-nowrap tabular-nums">{log.recorded_at}</td>
                  <td className="px-5 py-3 font-medium text-slate-900">{log.resource_name}</td>
                  <td className="px-5 py-3 text-right text-slate-500 tabular-nums">{log.previous_quantity}</td>
                  <td className="px-5 py-3 text-right font-bold text-emerald-700 tabular-nums">+{log.added_quantity}</td>
                  <td className="px-5 py-3 text-right font-bold text-slate-900 tabular-nums">{log.new_quantity}</td>
                  <td className="px-5 py-3 text-slate-600">
                    {log.donor_source} {log.reference_no ? `(${log.reference_no})` : ''}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{log.recorded_by}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        isOpen={Boolean(restockTarget)}
        onClose={() => setRestockTarget(null)}
        title="Add Incoming Relief Stock (Auto-Compute)"
        subtitle={
          restockTarget
            ? `Adding incoming supply to ${restockTarget.name}. Negative values and subtraction are strictly blocked.`
            : ''
        }
        maxWidth="max-w-md"
      >
        {restockTarget && (
          <form onSubmit={handleRestockSubmit} className="space-y-4">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
              <span className="text-slate-600">Current Stock in Depot</span>
              <span className="text-base font-bold text-slate-900 tabular-nums">
                {restockTarget.quantity} {restockTarget.unit}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Incoming Quantity to Add (+) *</label>
              <input
                type="number"
                required
                min="1"
                step="1"
                onKeyDown={blockNonPositiveKeys}
                value={addedQty}
                onChange={(e) => setAddedQty(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="Enter positive whole number"
                className="w-full px-3 py-2.5 text-sm font-semibold border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs">
              <div className="text-emerald-800 font-semibold">Automatic Total Calculation Preview</div>
              <div className="mt-1 text-base font-bold text-emerald-950 tabular-nums">
                {restockTarget.quantity} + {parsedAdd} = {restockTarget.quantity + parsedAdd} {restockTarget.unit}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Donor / Supply Source *</label>
              <input
                type="text"
                required
                value={donorSource}
                onChange={(e) => setDonorSource(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Delivery / Receipt Reference #</label>
              <input
                type="text"
                value={refNo}
                onChange={(e) => setRefNo(e.target.value)}
                placeholder="e.g., DR-2026-1125"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || parsedAdd <= 0}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300"
              >
                {submitting ? 'Adding...' : `Confirm +${parsedAdd} ${restockTarget.unit}`}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={newItemOpen}
        onClose={() => setNewItemOpen(false)}
        title="Register New Relief Resource Category"
        subtitle="Creates a new supply item and logs its initial batch in the immutable stock-in ledger."
      >
        <form onSubmit={handleCreateItem} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Resource Name *</label>
              <input
                type="text"
                required
                value={newForm.name}
                onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
                placeholder="e.g., Solar Emergency Lanterns"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category *</label>
              <select
                value={newForm.category}
                onChange={(e) => setNewForm({ ...newForm, category: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="Food & Nutrition">Food &amp; Nutrition</option>
                <option value="Water & Sanitation">Water &amp; Sanitation</option>
                <option value="Medical Supplies">Medical Supplies</option>
                <option value="Shelter & Bedding">Shelter &amp; Bedding</option>
                <option value="Child Care">Child Care</option>
                <option value="Emergency Gear">Emergency Gear</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Unit *</label>
              <input
                type="text"
                required
                value={newForm.unit}
                onChange={(e) => setNewForm({ ...newForm, unit: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Quantity (&gt; 0) *</label>
              <input
                type="number"
                required
                min="1"
                step="1"
                onKeyDown={blockNonPositiveKeys}
                value={newForm.initial_quantity}
                onChange={(e) => setNewForm({ ...newForm, initial_quantity: e.target.value.replace(/[^0-9]/g, '') })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Low-Stock Alert Threshold</label>
              <input
                type="number"
                required
                min="0"
                step="1"
                onKeyDown={blockNonPositiveKeys}
                value={newForm.reorder_level}
                onChange={(e) => setNewForm({ ...newForm, reorder_level: e.target.value.replace(/[^0-9]/g, '') })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Supply Source *</label>
              <input
                type="text"
                required
                value={newForm.donor_source}
                onChange={(e) => setNewForm({ ...newForm, donor_source: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewItemOpen(false)}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
            >
              {submitting ? 'Saving...' : 'Register Supply Item'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
