import React, { useState } from "react";
import {
  sendPasswordResetEmail,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
} from "firebase/auth";
import { auth } from "../../firebase";
import {
  Shield,
  Lock,
  User,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  Smartphone,
  ArrowLeft,
  Building2,
  UserCheck,
} from "lucide-react";
import { apiRequest, saveAuth } from "../api/client";

export default function LoginPage({ onLoginSuccess }) {
  const [mode, setMode] = useState("login"); // 'login' | 'register'

  // Login form state
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [needs2FA, setNeeds2FA] = useState(false);

  // Forgot Password (Firebase) state
  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotMsg, setForgotMsg] = useState({ type: "", text: "" });
  const [forgotLoading, setForgotLoading] = useState(false);

  // Register form state
  const [regForm, setRegForm] = useState({
    full_name: "",
    office_barangay: "",
    role: "responder",
    username: "",
    email: "",
    password: "",
    confirm_password: "",
    privacy_agreed: false,
  });
  const [showRegPw, setShowRegPw] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null); // { type: 'success'|'pending', text: string }
  const [loading, setLoading] = useState(false);

  const pwChecks = [
    { label: "8+ chars", ok: regForm.password.length >= 8 },
    { label: "Uppercase", ok: /[A-Z]/.test(regForm.password) },
    { label: "Lowercase", ok: /[a-z]/.test(regForm.password) },
    { label: "Number", ok: /\d/.test(regForm.password) },
    { label: "Symbol", ok: /[^A-Za-z0-9]/.test(regForm.password) },
  ];
  const pwStrong = pwChecks.every((c) => c.ok);
  const pwMatch =
    regForm.password.length > 0 &&
    regForm.password === regForm.confirm_password;

  async function handleLoginSubmit(e) {
    e.preventDefault();
    setError("");
    setNotice(null);
    setLoading(true);
    try {
      const identifier = username.trim();

      // Kon Gmail an gin-input, i-verify anay ha Firebase (para gumana an bag-o nga reset password)
      if (identifier.includes("@") && !needs2FA) {
        const cred = await signInWithEmailAndPassword(
          auth,
          identifier,
          password
        );
        const idToken = await cred.user.getIdToken();

        const data = await apiRequest("/api/auth/firebase-login", {
          method: "POST",
          body: JSON.stringify({ id_token: idToken, new_password: password }),
        });

        saveAuth(data.access_token, data.user);
        onLoginSuccess(data.user);
        return;
      }

      // Normal Username login
      const payload = { username: identifier, password };
      if (needs2FA) {
        payload.totp_code = totpCode;
      }
      const data = await apiRequest("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (data.requires_2fa) {
        setNeeds2FA(true);
        setTotpCode("");
      } else {
        saveAuth(data.access_token, data.user);
        onLoginSuccess(data.user);
      }
    } catch (err) {
      setError(err.message || "Unable to sign in. Check your credentials.");
    } finally {
      setLoading(false);
    }
  }

  async function handleFirebaseReset(e) {
    e.preventDefault();
    setForgotLoading(true);
    setForgotMsg({ type: "", text: "" });
    try {
      await sendPasswordResetEmail(auth, forgotEmail.trim());
      setForgotMsg({
        type: "success",
        text: "Password reset link sent! Check your Gmail inbox or spam folder.",
      });
    } catch (err) {
      setForgotMsg({
        type: "error",
        text: err.message || "Failed to send reset email.",
      });
    } finally {
      setForgotLoading(false);
    }
  }

  async function handleRegisterSubmit(e) {
    e.preventDefault();
    setError("");
    setNotice(null);

    if (!pwStrong) {
      setError(
        "Password must meet all strength requirements (8+ chars, uppercase, lowercase, number, and symbol)."
      );
      return;
    }
    if (!pwMatch) {
      setError("Passwords do not match.");
      return;
    }
    if (!regForm.privacy_agreed) {
      setError(
        "Please confirm the RA 10173 Data Privacy and Acceptable Use agreement."
      );
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          username: regForm.username.trim(),
          email: regForm.email.trim(),
          full_name: regForm.full_name.trim(),
          office_barangay: regForm.office_barangay.trim(),
          role: regForm.role,
          password: regForm.password,
          privacy_agreed: true,
        }),
      });

      // Auto-register Gmail in Firebase Auth for Forgot Password support
      try {
        await createUserWithEmailAndPassword(
          auth,
          regForm.email.trim(),
          regForm.password
        );
      } catch (fbErr) {
        console.warn("Firebase Auth sync:", fbErr.message);
      }

      setUsername(res.username);
      setPassword("");
      setRegForm({
        full_name: "",
        office_barangay: "",
        role: "responder",
        username: "",
        email: "",
        password: "",
        confirm_password: "",
        privacy_agreed: false,
      });
      setMode("login");
      setNotice({
        type: res.status === "Active" ? "success" : "pending",
        text: res.message,
      });
    } catch (err) {
      setError(err.message || "Registration failed.");
    } finally {
      setLoading(false);
    }
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setError("");
    setNotice(null);
    setNeeds2FA(false);
  }

  return (
    <div
      className="min-h-screen flex flex-col bg-cover bg-center bg-no-repeat transition-all duration-300"
      style={{
        backgroundImage: `linear-gradient(rgba(15, 41, 66, 0.65), rgba(15, 41, 66, 0.65)), url('${
          mode === "register" ? "/register-bg.jpg" : "/login-bg.jpg"
        }')`,
      }}
    >
      {/* Subtle Top Institutional Strip */}
      <div className="bg-[#0F2942] text-white border-b border-[#1B3B5A]">
        <div className="max-w-5xl mx-auto px-6 py-3 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2.5">
            <Shield className="w-4 h-4 text-teal-400" />
            <span className="font-semibold tracking-tight">
              City Government of Tacloban
            </span>
            <span className="text-slate-400 hidden sm:inline">|</span>
            <span className="text-slate-300 hidden sm:inline">
              City Disaster Risk Reduction and Management Office
            </span>
          </div>
          <span className="text-slate-300 text-[11px]">
            RA 10121 · RA 10173
          </span>
        </div>
      </div>

      {/* Main Centered Auth Card */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div
          className={`w-full ${
            mode === "register" ? "max-w-lg" : "max-w-md"
          } bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden`}
        >
          {/* Top Accent Bar */}
          <div className="h-1 bg-[#0F2942]" />

          <div className="p-7 sm:p-8">
            {/* Portal Heading */}
            <div className="text-center mb-6">
              <div className="w-11 h-11 rounded-md bg-[#0F2942] text-white flex items-center justify-center mx-auto mb-3">
                <Shield className="w-5 h-5" />
              </div>
              <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                Evacuation &amp; Relief Operations Portal
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Tacloban City Community Disaster Response System
              </p>
            </div>

            {/* Real Sign In / Register Switcher */}
            {!needs2FA && (
              <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-md mb-6 border border-slate-200/80">
                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  className={`py-2 text-xs font-semibold rounded transition-colors ${
                    mode === "login"
                      ? "bg-white text-[#0F2942] shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode("register")}
                  className={`py-2 text-xs font-semibold rounded transition-colors ${
                    mode === "register"
                      ? "bg-white text-[#0F2942] shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            {/* Alerts */}
            {error && (
              <div className="mb-4 p-3 rounded-md bg-rose-50 border border-rose-200 flex items-start gap-2 text-xs text-rose-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div
                className={`mb-4 p-3 rounded-md border flex items-start gap-2 text-xs ${
                  notice.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : "bg-amber-50 border-amber-200 text-amber-900"
                }`}
              >
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    notice.type === "success"
                      ? "text-emerald-600"
                      : "text-amber-600"
                  }`}
                />
                <span>{notice.text}</span>
              </div>
            )}

            {/* LOGIN FORM */}
            {mode === "login" && (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                {!needs2FA ? (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Username or Gmail
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          autoComplete="username"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="Enter your username or Gmail"
                          className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-semibold text-slate-700">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setShowForgot(true);
                            setForgotEmail("");
                            setForgotMsg({ type: "", text: "" });
                          }}
                          className="text-xs font-medium text-[#0F2942] hover:underline"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showLoginPw ? "text" : "password"}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowLoginPw((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                          aria-label="Toggle password visibility"
                        >
                          {showLoginPw ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex items-center gap-2.5 text-xs text-slate-700">
                      <Smartphone className="w-4 h-4 text-[#0F2942] shrink-0" />
                      <span>
                        Two-Factor Authentication required for{" "}
                        <strong>{username}</strong>. Enter the 6-digit code from
                        your authenticator app.
                      </span>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Verification Code
                      </label>
                      <input
                        type="text"
                        required
                        autoFocus
                        maxLength={6}
                        value={totpCode}
                        onChange={(e) =>
                          setTotpCode(e.target.value.replace(/[^0-9]/g, ""))
                        }
                        placeholder="000000"
                        className="w-full px-3 py-3 text-center font-mono text-lg tracking-[0.4em] border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNeeds2FA(false);
                        setTotpCode("");
                        setError("");
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || (needs2FA && totpCode.length !== 6)}
                  className="w-full py-2.5 px-4 bg-[#0F2942] hover:bg-[#163A5C] disabled:bg-slate-400 text-white text-sm font-semibold rounded-md transition-colors"
                >
                  {loading
                    ? "Signing in..."
                    : needs2FA
                      ? "Verify Code & Sign In"
                      : "Sign In"}
                </button>

                {!needs2FA && (
                  <p className="text-center text-xs text-slate-500 pt-2">
                    Need personnel access?{" "}
                    <button
                      type="button"
                      onClick={() => switchMode("register")}
                      className="font-semibold text-[#0F2942] hover:underline"
                    >
                      Create an account
                    </button>
                  </p>
                )}
              </form>
            )}

            {/* REGISTER FORM */}
            {mode === "register" && (
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={regForm.full_name}
                      onChange={(e) =>
                        setRegForm({ ...regForm, full_name: e.target.value })
                      }
                      placeholder="e.g., Juan Dela Cruz"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Office / Barangay *
                    </label>
                    <div className="relative">
                      <Building2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={regForm.office_barangay}
                        onChange={(e) =>
                          setRegForm({
                            ...regForm,
                            office_barangay: e.target.value,
                          })
                        }
                        placeholder="e.g., Brgy. 88 San Jose"
                        className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Assigned Role *
                  </label>
                  <div className="relative">
                    <UserCheck className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <select
                      value={regForm.role}
                      onChange={(e) =>
                        setRegForm({ ...regForm, role: e.target.value })
                      }
                      className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    >
                      <option value="responder">
                        Field Responder — Live Monitoring (Immediate Access)
                      </option>
                      <option value="center_coordinator">
                        Evacuation-Center Coordinator (Admin Approval Required)
                      </option>
                      <option value="relief_coordinator">
                        Relief Supply Coordinator (Admin Approval Required)
                      </option>
                    </select>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {regForm.role === "responder"
                      ? "Read-only monitoring access activates immediately upon registration."
                      : "Coordinator accounts require System Administrator verification before sign-in."}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Username *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={regForm.username}
                      onChange={(e) =>
                        setRegForm({
                          ...regForm,
                          username: e.target.value.replace(
                            /[^a-zA-Z0-9._-]/g,
                            ""
                          ),
                        })
                      }
                      placeholder="e.g., j.delacruz"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Gmail Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={regForm.email}
                      onChange={(e) =>
                        setRegForm({ ...regForm, email: e.target.value })
                      }
                      placeholder="e.g., juandelacruz@gmail.com"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Password *
                    </label>
                    <div className="relative">
                      <input
                        type={showRegPw ? "text" : "password"}
                        required
                        minLength={8}
                        value={regForm.password}
                        onChange={(e) =>
                          setRegForm({ ...regForm, password: e.target.value })
                        }
                        placeholder="Create strong password"
                        className="w-full pl-3 pr-9 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPw((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showRegPw ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Confirm Password *
                    </label>
                    <input
                      type={showRegPw ? "text" : "password"}
                      required
                      minLength={8}
                      value={regForm.confirm_password}
                      onChange={(e) =>
                        setRegForm({
                          ...regForm,
                          confirm_password: e.target.value,
                        })
                      }
                      placeholder="Re-enter password"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                    />
                  </div>
                </div>

                {/* Compact Password Requirements */}
                <div className="flex flex-wrap gap-1.5">
                  {pwChecks.map((c) => (
                    <span
                      key={c.label}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
                        c.ok
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-50 text-slate-500 border-slate-200"
                      }`}
                    >
                      {c.label}
                    </span>
                  ))}
                  {regForm.confirm_password && (
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
                        pwMatch
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-rose-50 text-rose-700 border-rose-200"
                      }`}
                    >
                      {pwMatch ? "Match" : "Mismatch"}
                    </span>
                  )}
                </div>

                <label className="flex items-start gap-2.5 p-2.5 rounded-md bg-slate-50 border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={regForm.privacy_agreed}
                    onChange={(e) =>
                      setRegForm({
                        ...regForm,
                        privacy_agreed: e.target.checked,
                      })
                    }
                    className="mt-0.5 rounded border-slate-300 text-[#0F2942]"
                  />
                  <span className="text-[11px] text-slate-600 leading-relaxed">
                    I agree to handle all evacuation and relief records strictly
                    for official disaster-response duties under Republic Act No.
                    10173 (Data Privacy Act of 2012).
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#0F2942] hover:bg-[#163A5C] disabled:bg-slate-400 text-white text-sm font-semibold rounded-md transition-colors"
                >
                  {loading ? "Creating Account..." : "Create Account"}
                </button>

                <p className="text-center text-xs text-slate-500 pt-1">
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="font-semibold text-[#0F2942] hover:underline"
                  >
                    Sign in
                  </button>
                </p>
              </form>
            )}
          </div>
        </div>
      </div>

      <footer className="py-4 text-center text-[11px] text-white/80">
        Tacloban City Disaster Risk Reduction and Management Operations ·
        Authorized Personnel Only
      </footer>

      {/* Forgot Password Modal (Firebase) */}
      {showForgot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl border border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">
              Reset Password
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Enter your registered Gmail address and Firebase will send you a
              password reset link.
            </p>

            {forgotMsg.text && (
              <div
                className={`mt-3 rounded-md p-2.5 text-xs ${
                  forgotMsg.type === "error"
                    ? "bg-rose-50 text-rose-700 border border-rose-200"
                    : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                }`}
              >
                {forgotMsg.text}
              </div>
            )}

            <form onSubmit={handleFirebaseReset} className="mt-4 space-y-3">
              <input
                type="email"
                required
                placeholder="Enter your Gmail address"
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
              <button
                type="submit"
                disabled={forgotLoading}
                className="w-full rounded-md bg-[#0F2942] py-2 text-sm font-semibold text-white hover:bg-[#163A5C] disabled:bg-slate-400"
              >
                {forgotLoading ? "Sending..." : "Send Reset Link"}
              </button>
            </form>

            <button
              type="button"
              onClick={() => setShowForgot(false)}
              className="mt-3 w-full rounded-md border border-slate-300 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}