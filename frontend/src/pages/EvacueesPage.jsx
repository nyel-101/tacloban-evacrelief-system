import React, { useState } from 'react';
import { UserPlus, Search, ArrowRightLeft, LogOut, ShieldCheck, Lock, UserX } from 'lucide-react';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { apiRequest } from '../api/client';

const EMPTY_FORM = {
  full_name: '',
  family_size: 1,
  age_group: 'Adult',
  vulnerability: 'None',
  contact_number: '',
  origin_barangay: '',
  center_id: '',
  privacy_consent: false,
  notes: '',
};

export default function EvacueesPage({ evacuees, centers, user, onRefresh, onNotify }) {
  const canManage = ['admin', 'center_coordinator'].includes(user.role);
  const [search, setSearch] = useState('');
  const [centerFilter, setCenterFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [registerOpen, setRegisterOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState(null);
  const [targetCenterId, setTargetCenterId] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);

  const openCenters = centers.filter((c) => c.status !== 'Closed');

  const filtered = evacuees.filter((e) => {
    if (centerFilter && String(e.center_id) !== String(centerFilter)) return false;
    if (statusFilter && e.status !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        e.full_name.toLowerCase().includes(q) ||
        e.origin_barangay.toLowerCase().includes(q) ||
        e.center_name.toLowerCase().includes(q)
      );
    }
    return true;
  });

  function openRegister() {
    setForm({ ...EMPTY_FORM, center_id: openCenters[0]?.id || '' });
    setRegisterOpen(true);
  }

  async function handleRegister(e) {
    e.preventDefault();
    if (!form.privacy_consent) {
      onNotify('Please confirm RA 10173 Data Privacy consent before registering.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/evacuees', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          family_size: parseInt(form.family_size, 10),
          center_id: parseInt(form.center_id, 10),
        }),
      });
      onNotify('Evacuee registered with encrypted PII at rest. Occupancy auto-updated.', 'success');
      setRegisterOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCheckout(evac) {
    if (!window.confirm(`Mark "${evac.full_name}" (${evac.family_size} pax) as Checked Out?`)) return;
    try {
      await apiRequest(`/api/evacuees/${evac.id}/checkout`, { method: 'PATCH' });
      onNotify('Evacuee checked out. Center slots freed automatically.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleAnonymize(evac) {
    if (
      !window.confirm(
        `RA 10173 Right to Erasure: Permanently anonymize personal identifiers (Name, Contact, Notes) for checked-out record #${evac.id}? Aggregate headcount statistics will be preserved.`
      )
    ) {
      return;
    }
    try {
      await apiRequest(`/api/evacuees/${evac.id}/anonymize`, { method: 'POST' });
      onNotify(`Record #${evac.id} anonymized per RA 10173 Data Privacy Act.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleTransferSubmit(e) {
    e.preventDefault();
    if (!transferTarget || !targetCenterId) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/evacuees/${transferTarget.id}/transfer`, {
        method: 'PATCH',
        body: JSON.stringify({ target_center_id: parseInt(targetCenterId, 10) }),
      });
      onNotify('Evacuee transferred and both centers synchronized automatically.', 'success');
      setTransferTarget(null);
      setTargetCenterId('');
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
          <h2 className="text-xl font-bold text-slate-900">Evacuee Registry</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Sensitive PII (contact &amp; notes) is encrypted at rest in SQLite under RA 10173. Non-center roles see masked contacts automatically.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openRegister}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] shadow-sm"
          >
            <UserPlus className="w-4 h-4" />
            Register Evacuee / Family
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by family head, origin barangay, or center..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={centerFilter}
          onChange={(e) => setCenterFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
        >
          <option value="">All Evacuation Centers</option>
          {centers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.current_occupancy}/{c.capacity})
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
        >
          <option value="">All Statuses</option>
          <option value="Checked In">Checked In</option>
          <option value="Checked Out">Checked Out</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Family Head / Evacuee</th>
                <th className="px-4 py-3 text-center">Members</th>
                <th className="px-4 py-3">Vulnerability</th>
                <th className="px-4 py-3">Origin Barangay</th>
                <th className="px-4 py-3">Assigned Center</th>
                <th className="px-4 py-3">Contact (Encrypted at Rest)</th>
                <th className="px-4 py-3">Status</th>
                {canManage && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 8 : 7} className="px-4 py-8 text-center text-slate-500">
                    No matching evacuee records found.
                  </td>
                </tr>
              ) : (
                filtered.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{ev.full_name}</div>
                      <div className="text-[11px] text-slate-500">
                        {ev.age_group} · Check-in: {ev.checked_in_at}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center font-bold text-slate-900 tabular-nums">{ev.family_size}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${
                          ev.vulnerability === 'None'
                            ? 'bg-slate-100 text-slate-600'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {ev.vulnerability}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{ev.origin_barangay}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{ev.center_name}</td>
                    <td className="px-4 py-3 text-slate-600 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        {ev.pii_encrypted_at_rest && (
                          <Lock className="w-3 h-3 text-emerald-600 shrink-0" title="Encrypted in SQLite (Encrypt-then-MAC)" />
                        )}
                        {ev.contact_number}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={ev.status} />
                    </td>
                    {canManage && (
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        {ev.status === 'Checked In' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setTransferTarget(ev);
                                setTargetCenterId('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100"
                            >
                              <ArrowRightLeft className="w-3 h-3" /> Transfer
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCheckout(ev)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200"
                            >
                              <LogOut className="w-3 h-3" /> Check Out
                            </button>
                          </>
                        )}
                        {ev.status === 'Checked Out' && user.role === 'admin' && !ev.anonymized && (
                          <button
                            type="button"
                            onClick={() => handleAnonymize(ev)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200"
                          >
                            <UserX className="w-3 h-3" /> Anonymize PII
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Register Modal */}
      <Modal
        isOpen={registerOpen}
        onClose={() => setRegisterOpen(false)}
        title="Register Evacuee / Affected Family"
        subtitle="Contact numbers and notes are automatically encrypted before storage under RA 10173."
      >
        <form onSubmit={handleRegister} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name / Family Head *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                placeholder="e.g., Juan Dela Cruz (Family)"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Family / Group Size *</label>
              <input
                type="number"
                required
                min="1"
                max="200"
                value={form.family_size}
                onChange={(e) => setForm({ ...form, family_size: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Age Group</label>
              <select
                value={form.age_group}
                onChange={(e) => setForm({ ...form, age_group: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="Adult">Adult</option>
                <option value="Mixed">Mixed Family</option>
                <option value="Senior">Senior Citizen</option>
                <option value="Minor">Minor / Youth</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Vulnerability Tag</label>
              <select
                value={form.vulnerability}
                onChange={(e) => setForm({ ...form, vulnerability: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="None">None</option>
                <option value="Senior Citizen">Senior Citizen</option>
                <option value="PWD">Person with Disability (PWD)</option>
                <option value="Pregnant">Pregnant / Lactating</option>
                <option value="Infant/Toddler">Infant / Toddler</option>
                <option value="Medical Priority">Medical Priority</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Number (Encrypted) *</label>
              <input
                type="text"
                required
                value={form.contact_number}
                onChange={(e) => setForm({ ...form, contact_number: e.target.value })}
                placeholder="09XX-XXX-XXXX"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Origin Barangay *</label>
              <input
                type="text"
                required
                value={form.origin_barangay}
                onChange={(e) => setForm({ ...form, origin_barangay: e.target.value })}
                placeholder="e.g., Brgy. 88 San Jose"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Evacuation Center *</label>
              <select
                required
                value={form.center_id}
                onChange={(e) => setForm({ ...form, center_id: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="">Select center...</option>
                {openCenters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.available_slots} slots free
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Special Notes (Encrypted, Optional)</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Medical needs, allergies, or shelter bay assignment"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-lg bg-blue-50 border border-blue-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.privacy_consent}
              onChange={(e) => setForm({ ...form, privacy_consent: e.target.checked })}
              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span className="text-[11px] text-slate-700 leading-relaxed">
              <strong className="text-blue-950 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600" /> RA 10173 Data Privacy Consent Confirmed
              </strong>
              Personal information is encrypted at rest and collected solely for legitimate disaster-response coordination.
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRegisterOpen(false)}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] disabled:bg-blue-400"
            >
              {submitting ? 'Registering...' : 'Confirm Check-In'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal
        isOpen={Boolean(transferTarget)}
        onClose={() => setTransferTarget(null)}
        title="Transfer Evacuee to Another Center"
        subtitle={
          transferTarget
            ? `Moving ${transferTarget.full_name} (${transferTarget.family_size} pax) from ${transferTarget.center_name}`
            : ''
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleTransferSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Target Evacuation Center *</label>
            <select
              required
              value={targetCenterId}
              onChange={(e) => setTargetCenterId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            >
              <option value="">Choose destination center...</option>
              {openCenters
                .filter((c) => transferTarget && c.id !== transferTarget.center_id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.available_slots} slots available)
                  </option>
                ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTransferTarget(null)}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
            >
              {submitting ? 'Transferring...' : 'Confirm Transfer'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
