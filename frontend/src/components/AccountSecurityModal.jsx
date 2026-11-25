import React, { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, Smartphone, CheckCircle2, XCircle, Copy } from 'lucide-react';
import Modal from './Modal';
import { apiRequest } from '../api/client';

export default function AccountSecurityModal({ isOpen, onClose, user, onNotify, onRefresh }) {
  const [tab, setTab] = useState('2fa');

  // 2FA state
  const [totpEnabled, setTotpEnabled] = useState(Boolean(user?.totp_enabled));
  const [setupData, setSetupData] = useState(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [disablePass, setDisablePass] = useState('');

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSetupData(null);
    setVerifyCode('');
    setDisablePass('');
    apiRequest('/api/auth/2fa/status')
      .then((res) => setTotpEnabled(Boolean(res.totp_enabled)))
      .catch(() => {});
  }, [isOpen]);

  const pwChecks = [
    { label: 'At least 8 characters', ok: newPassword.length >= 8 },
    { label: 'Uppercase letter (A-Z)', ok: /[A-Z]/.test(newPassword) },
    { label: 'Lowercase letter (a-z)', ok: /[a-z]/.test(newPassword) },
    { label: 'Numeric digit (0-9)', ok: /\d/.test(newPassword) },
    { label: 'Special character (@, #, $, !)', ok: /[^A-Za-z0-9]/.test(newPassword) },
  ];
  const allPwOk = pwChecks.every((c) => c.ok) && newPassword === confirmPassword && newPassword.length > 0;

  async function handleStart2FA() {
    setBusy(true);
    try {
      const data = await apiRequest('/api/auth/2fa/setup', { method: 'POST' });
      setSetupData(data);
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleEnable2FA(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/api/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ totp_code: verifyCode }),
      });
      setTotpEnabled(true);
      setSetupData(null);
      setVerifyCode('');
      onNotify(res.message, 'success');
      if (onRefresh) onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable2FA(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/api/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ current_password: disablePass }),
      });
      setTotpEnabled(false);
      setDisablePass('');
      onNotify(res.message, 'success');
      if (onRefresh) onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordSubmit(e) {
    e.preventDefault();
    if (!allPwOk) {
      onNotify('Please meet all password complexity requirements and confirm matching passwords.', 'error');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify('Password updated with PBKDF2-HMAC-SHA256 salted hash.', 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Account Security & Multi-Factor Authentication"
      subtitle={`Signed in as ${user?.username} — Protected by PBKDF2-SHA256 & RFC 6238 TOTP`}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        {/* Tabs */}
        <div className="flex border-b border-slate-200 gap-2">
          <button
            type="button"
            onClick={() => setTab('2fa')}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === '2fa' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Two-Factor Auth (2FA TOTP)
          </button>
          <button
            type="button"
            onClick={() => setTab('password')}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === 'password' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Change Password
          </button>
        </div>

        {/* 2FA Tab */}
        {tab === '2fa' && (
          <div className="space-y-4 text-xs">
            <div
              className={`p-3.5 rounded-lg border flex items-center justify-between ${
                totpEnabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <ShieldCheck className={`w-5 h-5 ${totpEnabled ? 'text-emerald-600' : 'text-slate-400'}`} />
                <div>
                  <div className="font-bold">
                    RFC 6238 TOTP 2FA is {totpEnabled ? 'ENABLED' : 'NOT ENABLED'}
                  </div>
                  <div className="text-[11px] opacity-80">
                    Compatible with Google Authenticator, Microsoft Authenticator, and Authy.
                  </div>
                </div>
              </div>
            </div>

            {!totpEnabled && !setupData && (
              <button
                type="button"
                disabled={busy}
                onClick={handleStart2FA}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold"
              >
                {busy ? 'Generating 160-bit Secret...' : 'Setup Two-Factor Authentication (2FA)'}
              </button>
            )}

            {!totpEnabled && setupData && (
              <form onSubmit={handleEnable2FA} className="space-y-3.5">
                <div className="p-3.5 rounded-lg bg-slate-900 text-slate-100 space-y-2">
                  <div className="text-[11px] text-slate-400 uppercase font-semibold">
                    Step 1: Add Secret Key to Authenticator App
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-slate-800 px-3 py-2 rounded font-mono text-xs text-sky-300">
                    <span className="break-all">{setupData.secret}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(setupData.secret);
                        onNotify('TOTP secret copied to clipboard.', 'info');
                      }}
                      className="p-1 hover:text-white shrink-0"
                      title="Copy secret"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-[11px] text-emerald-300 bg-emerald-950/60 border border-emerald-800 rounded px-2.5 py-1.5">
                    <strong>Current Live 6-Digit TOTP Code (for IAS Demo Verification):</strong>{' '}
                    <span className="font-mono text-sm font-bold tracking-widest ml-1">{setupData.demo_current_code}</span>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Step 2: Enter 6-Digit Authenticator Code to Activate *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="e.g., 123456"
                    className="w-full px-3 py-2.5 text-center font-mono text-base tracking-[0.35em] border border-slate-300 rounded-lg"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy || verifyCode.length !== 6}
                  className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white font-semibold"
                >
                  {busy ? 'Verifying Code...' : 'Verify & Activate 2FA'}
                </button>
              </form>
            )}

            {totpEnabled && (
              <form onSubmit={handleDisable2FA} className="space-y-3 pt-2 border-t border-slate-200">
                <p className="text-slate-600">
                  To disable Two-Factor Authentication, re-enter your account password:
                </p>
                <input
                  type="password"
                  required
                  value={disablePass}
                  onChange={(e) => setDisablePass(e.target.value)}
                  placeholder="Enter current password"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                >
                  {busy ? 'Disabling...' : 'Disable 2FA'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Change Password Tab */}
        {tab === 'password' && (
          <form onSubmit={handlePasswordSubmit} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Current Password *</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">New Strong Password *</label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Confirm New Password *</label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-semibold text-slate-700 mb-1">OWASP Password Complexity Policy</div>
              {pwChecks.map((c) => (
                <div key={c.label} className={`flex items-center gap-1.5 ${c.ok ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {c.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <XCircle className="w-3.5 h-3.5 text-slate-400" />}
                  <span>{c.label}</span>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={busy || !allPwOk}
              className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-semibold"
            >
              {busy ? 'Updating Password...' : 'Update Password'}
            </button>
          </form>
        )}
      </div>
    </Modal>
  );
}
