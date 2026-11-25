import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Database,
  FileText,
  Download,
  RefreshCw,
  Unlock,
  KeyRound,
  Server,
  Search,
  CheckCircle2,
  AlertTriangle,
  Cloud,
  UploadCloud,
} from 'lucide-react';
import StatusBadge from '../components/StatusBadge';
import { apiDownloadBackup, apiRequest } from '../api/client';

export default function SecurityCenterPage({ onNotify }) {
  const [activeTab, setActiveTab] = useState('audit');
  const [overview, setOverview] = useState(null);
  const [auditData, setAuditData] = useState({ logs: [], integrity: null });
  const [encProof, setEncProof] = useState([]);
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [syncingFirebase, setSyncingFirebase] = useState(false);

  const loadSecurityData = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, logsRes, proofRes] = await Promise.all([
        apiRequest('/api/security/overview'),
        apiRequest(`/api/security/audit-logs?severity=${severityFilter}&search=${encodeURIComponent(search)}`),
        apiRequest('/api/security/encryption-proof'),
      ]);
      setOverview(ov);
      setAuditData(logsRes);
      setEncProof(proofRes);
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [severityFilter, search, onNotify]);

  useEffect(() => {
    loadSecurityData();
  }, [loadSecurityData]);

  async function handleUnlock(userId, username) {
    try {
      await apiRequest(`/api/security/users/${userId}/unlock`, { method: 'POST' });
      onNotify(`Account "${username}" unlocked successfully.`, 'success');
      loadSecurityData();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleExportAuditCsv() {
    try {
      const csv = await apiRequest('/api/security/audit-logs/export/csv');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tacloban_ias_security_audit_logs.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify('Immutable security audit trail exported to CSV.', 'success');
      loadSecurityData();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleDownloadBackup() {
    setDownloadingBackup(true);
    try {
      const { blob, filename, sha256 } = await apiDownloadBackup('/api/security/backup');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify(`Disaster Recovery backup downloaded (${filename}). SHA-256: ${sha256.slice(0, 16)}...`, 'success');
      loadSecurityData();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setDownloadingBackup(false);
    }
  }

  async function handleFirebaseSyncAll() {
    setSyncingFirebase(true);
    try {
      const res = await apiRequest('/api/integrations/firebase/sync-all', { method: 'POST' });
      if (res.synced) {
        onNotify(res.message, 'success');
      } else {
        onNotify(res.message, 'error');
      }
      loadSecurityData();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSyncingFirebase(false);
    }
  }

  const cia = overview?.cia_posture;
  const fb = overview?.firebase_status;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Security, Privacy &amp; Audit Center
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live verification of CIA Triad (Confidentiality, Integrity, Availability), AAA Controls, OWASP Hardening &amp; RA 10173 Compliance
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={downloadingBackup}
            onClick={handleDownloadBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] disabled:bg-slate-500"
          >
            <Database className="w-3.5 h-3.5" />
            {downloadingBackup ? 'Snapshotting DB...' : 'Download Verified DB Backup'}
          </button>
          <button
            type="button"
            onClick={loadSecurityData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Re-Verify Integrity
          </button>
        </div>
      </div>

      {/* CIA Triad + AAA Posture Cards */}
      {cia && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Confidentiality (RA 10173)
              </span>
              <StatusBadge value={cia.confidentiality.status} />
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">
              {cia.confidentiality.encrypted_evacuee_records} / {cia.confidentiality.total_evacuee_records} Encrypted
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Field-level Encrypt-then-MAC (SHA-256-CTR + HMAC-SHA256) on evacuee PII + role-based masking.
            </p>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Integrity &amp; Non-Repudiation
              </span>
              <StatusBadge value={cia.integrity.status} />
            </div>
            <div className="text-xl font-bold text-emerald-700">Dual SHA-256 Intact</div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {cia.integrity.sqlite_triggers_active} SQLite immutability triggers blocking UPDATE/DELETE across all audit ledgers.
            </p>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Authentication &amp; AAA
              </span>
              <KeyRound className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">
              {cia.access_control.totp_2fa_enabled_users} / {cia.access_control.total_users} 2FA Active
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              PBKDF2-SHA256 (120k), JWT revocation ({cia.access_control.active_revoked_tokens} revoked), {cia.access_control.locked_accounts_count} locked account(s).
            </p>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Availability &amp; Resilience
              </span>
              <StatusBadge value={cia.availability.status} />
            </div>
            <div className="text-xl font-bold text-slate-900">WAL + Rate Limit</div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {cia.availability.rate_limiting} · Online DB backup &amp; offline API fallback enabled.
            </p>
          </div>
        </div>
      )}

      {/* Firebase Cloud Firestore Hybrid Sync Panel */}
      {fb && (
        <div
          className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            fb.enabled
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-3 text-xs">
            <Cloud className={`w-5 h-5 shrink-0 mt-0.5 ${fb.enabled ? 'text-emerald-600' : 'text-amber-600'}`} />
            <div>
              <div className="font-bold flex items-center gap-2 flex-wrap">
                <span>
                  Firebase Cloud Firestore Database Sync:{' '}
                  {fb.enabled ? `CONNECTED (${fb.project_id})` : 'STANDBY (Local SQLite Active)'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    fb.enabled ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'
                  }`}
                >
                  {fb.enabled ? 'HYBRID CLOUD ACTIVE' : 'WAITING FOR KEY'}
                </span>
              </div>
              <p className="mt-0.5 opacity-90">
                {fb.enabled
                  ? `Live real-time mirroring active (Evacuee PII remains encrypted ENC:v1 in Firestore). Last sync: ${fb.last_sync_at || 'On startup'}`
                  : fb.last_error || 'Drop your Firebase serviceAccountKey.json into backend/ to activate live Cloud Firestore mirroring.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={syncingFirebase}
            onClick={handleFirebaseSyncAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] disabled:bg-blue-400 shrink-0"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            {syncingFirebase ? 'Syncing to Firebase...' : 'Sync All Data to Firebase Now'}
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 pt-3 border-b border-slate-200 flex flex-wrap gap-2 bg-slate-50/70">
          {[
            { id: 'audit', label: 'Immutable Security Audit Trail', icon: FileText },
            { id: 'encryption', label: 'RA 10173 Encryption-at-Rest Proof', icon: Lock },
            { id: 'controls', label: 'Lockouts, OWASP Headers & Recovery', icon: Server },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-2 ${
                  activeTab === t.id
                    ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: IMMUTABLE SECURITY AUDIT TRAIL */}
        {activeTab === 'audit' && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search actor, action, details..."
                    className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <select
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                >
                  <option value="ALL">All Severities</option>
                  <option value="INFO">INFO</option>
                  <option value="WARNING">WARNING</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                {auditData.integrity && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border ${
                      auditData.integrity.valid
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {auditData.integrity.valid ? 'SHA-256 Chain Intact' : 'Chain Error'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleExportAuditCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" /> Export Audit CSV
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">ID</th>
                    <th className="px-4 py-2.5">Timestamp (PHT)</th>
                    <th className="px-4 py-2.5">Severity</th>
                    <th className="px-4 py-2.5">Actor / Role</th>
                    <th className="px-4 py-2.5">Security Action</th>
                    <th className="px-4 py-2.5">IP</th>
                    <th className="px-4 py-2.5">Forensic Details</th>
                    <th className="px-4 py-2.5">SHA-256 Proof</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditData.logs.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-bold text-slate-600 tabular-nums">#{ev.id}</td>
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap tabular-nums">{ev.created_at}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge value={ev.severity} />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{ev.actor_username}</div>
                        <div className="text-[10px] text-slate-500">{ev.actor_role}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-slate-800">{ev.action}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{ev.ip_address}</td>
                      <td className="px-4 py-2.5 text-slate-700 max-w-sm">{ev.details}</td>
                      <td className="px-4 py-2.5">
                        <span
                          title={ev.record_hash}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]"
                        >
                          <Lock className="w-2.5 h-2.5 text-emerald-600" />
                          {ev.record_hash.slice(0, 10)}...
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: RA 10173 ENCRYPTION-AT-REST LIVE PROOF */}
        {activeTab === 'encryption' && (
          <div className="p-5 space-y-4">
            <div className="p-4 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-950">
              <div className="font-bold flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-blue-600" />
                Live Database Confidentiality Proof (Encrypt-then-MAC: SHA-256-CTR + HMAC-SHA256)
              </div>
              <p className="mt-1 text-blue-900">
                Even if an attacker steals the raw SQLite file (`evac_relief.db`), evacuee contact numbers and medical notes are unreadable authenticated ciphertext (`ENC:v1:...`). Authorized roles decrypt on-the-fly, while read-only responders receive masked PII per Republic Act No. 10173.
              </p>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Record</th>
                    <th className="px-4 py-2.5">Raw Ciphertext Stored in SQLite (Disk)</th>
                    <th className="px-4 py-2.5">Authorized View (Admin/Center)</th>
                    <th className="px-4 py-2.5">Masked View (Responder)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {encProof.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        #{row.id} {row.full_name}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[10px] text-emerald-800 bg-emerald-50/40 max-w-xs break-all">
                        {row.encrypted_in_sqlite.slice(0, 62)}...
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                        {row.authorized_decrypted}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap">
                        {row.masked_for_responder}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: LOCKOUTS, OWASP HEADERS & DISASTER RECOVERY */}
        {activeTab === 'controls' && overview && (
          <div className="p-5 space-y-6">
            {/* Active Brute-Force Lockouts */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Active Brute-Force Account Lockouts (5 Failed Attempts = 15-Min Lock)
              </h3>
              {overview.locked_accounts.length === 0 ? (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  No accounts are currently locked. (Test in demo: enter wrong password 5 times on any account to watch automatic lockout trigger.)
                </div>
              ) : (
                <div className="space-y-2">
                  {overview.locked_accounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-rose-900">
                          {acc.username} ({acc.full_name})
                        </div>
                        <div className="text-rose-700">
                          {acc.failed_login_attempts} failed attempts · {acc.minutes_remaining} minute(s) remaining
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnlock(acc.id, acc.username)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                      >
                        <Unlock className="w-3.5 h-3.5" /> Unlock Account
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Active OWASP HTTP Security Headers */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">Active OWASP HTTP Security Headers &amp; Middleware</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {overview.owasp_headers.map((h) => (
                  <div key={h.header} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900">{h.header}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono text-[10px] font-semibold">
                        {h.value}
                      </span>
                    </div>
                    <p className="text-slate-600 mt-1">{h.purpose}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
