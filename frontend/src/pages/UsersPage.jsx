import React, { useState } from 'react';
import {
  UserCog,
  Plus,
  Trash2,
  CheckCircle2,
  Ban,
  Unlock,
  Smartphone,
  Clock,
  Check,
  X,
} from 'lucide-react';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { apiRequest } from '../api/client';

const ROLE_LABELS = {
  admin: 'System Administrator',
  center_coordinator: 'Evacuation-Center Coordinator',
  relief_coordinator: 'Relief Coordinator',
  responder: 'Field Responder',
};

export default function UsersPage({ users, currentUser, onRefresh, onNotify }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    username: '',
    full_name: '',
    office_barangay: 'CDRRMO Tacloban City',
    password: '',
    role: 'center_coordinator',
  });
  const [submitting, setSubmitting] = useState(false);

  const pendingUsers = users.filter((u) => u.status === 'Pending');

  async function handleCreateUser(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/api/users', { method: 'POST', body: JSON.stringify(form) });
      onNotify(`User account "${form.username}" created.`, 'success');
      setModalOpen(false);
      setForm({
        username: '',
        full_name: '',
        office_barangay: 'CDRRMO Tacloban City',
        password: '',
        role: 'center_coordinator',
      });
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function updateAccountStatus(u, nextStatus, label) {
    try {
      await apiRequest(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotify(`Account "${u.username}" ${label}.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleUnlock(u) {
    try {
      await apiRequest(`/api/security/users/${u.id}/unlock`, { method: 'POST' });
      onNotify(`Lockout cleared for "${u.username}".`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleDelete(u) {
    if (!window.confirm(`Permanently remove user "${u.username}"?`)) return;
    try {
      await apiRequest(`/api/users/${u.id}`, { method: 'DELETE' });
      onNotify(`User "${u.username}" removed.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">User Accounts &amp; Role Access</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Approve pending coordinator registrations, assign operational roles, and manage account access.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
        >
          <Plus className="w-4 h-4" />
          Add Personnel Account
        </button>
      </div>

      {/* Pending Coordinator Registrations Alert */}
      {pendingUsers.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex items-start gap-3 text-xs text-amber-950">
          <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">
              {pendingUsers.length} Pending Account Registration(s) Awaiting Verification
            </div>
            <p className="text-amber-800 mt-0.5">
              Self-registered Coordinator accounts require Administrator approval before sign-in to preserve least-privilege access.
            </p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Personnel</th>
                <th className="px-4 py-3">Office / Barangay</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">2FA</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id} className={u.status === 'Pending' ? 'bg-amber-50/30' : 'hover:bg-slate-50/70'}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 flex items-center gap-2">
                      <UserCog className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {u.full_name}
                    </div>
                    <div className="text-[11px] text-slate-500 pl-5">@{u.username}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{u.office_barangay || '—'}</td>
                  <td className="px-4 py-3 text-slate-700">{ROLE_LABELS[u.role] || u.role}</td>
                  <td className="px-4 py-3">
                    {u.totp_enabled ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        <Smartphone className="w-3 h-3" /> Active
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">Off</span>
                    )}
                  </td>
                  <td className="px-4 py-3 space-x-1">
                    <StatusBadge value={u.status} />
                    {u.is_locked && <StatusBadge value="Locked" />}
                  </td>
                  <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                    {u.is_locked && (
                      <button
                        type="button"
                        onClick={() => handleUnlock(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"
                      >
                        <Unlock className="w-3 h-3" /> Unlock
                      </button>
                    )}

                    {u.status === 'Pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => updateAccountStatus(u, 'Active', 'approved and activated')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800"
                        >
                          <Check className="w-3 h-3" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100"
                        >
                          <X className="w-3 h-3" /> Reject
                        </button>
                      </>
                    ) : u.id !== currentUser.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            updateAccountStatus(
                              u,
                              u.status === 'Active' ? 'Inactive' : 'Active',
                              u.status === 'Active' ? 'deactivated' : 'reactivated'
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200"
                        >
                          {u.status === 'Active' ? (
                            <>
                              <Ban className="w-3 h-3" /> Deactivate
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3 h-3" /> Activate
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(u)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">Current Session</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add Personnel Account"
        subtitle="Admin-created accounts are activated immediately with strong password enforcement."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateUser} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Office / Barangay *</label>
            <input
              type="text"
              required
              value={form.office_barangay}
              onChange={(e) => setForm({ ...form, office_barangay: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Username *</label>
            <input
              type="text"
              required
              minLength={3}
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Strong Password *</label>
            <input
              type="password"
              required
              minLength={8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="8+ chars, upper, lower, digit, symbol"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Role *</label>
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            >
              <option value="center_coordinator">Evacuation-Center Coordinator</option>
              <option value="relief_coordinator">Relief Coordinator</option>
              <option value="responder">Field Responder (Read-Only)</option>
              <option value="admin">System Administrator</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-md text-xs font-semibold text-slate-700 bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-md text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
            >
              {submitting ? 'Creating...' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
