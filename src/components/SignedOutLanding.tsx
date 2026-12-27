import React, { useState } from 'react';
import {
  Receipt,
  Truck,
  FileSpreadsheet,
  Languages,
  MapPin,
  ShieldCheck,
  Phone,
  Lock,
  UserPlus,
  LogIn,
  KeyRound,
} from 'lucide-react';
import { setPhoneSessionToken } from '../lib/firebase';

interface SignedOutLandingProps {
  onSignIn: () => void;
  onPhoneAuthenticated: () => Promise<void>;
  isSigningIn: boolean;
  notice: string | null;
}

const FEATURES = [
  {
    icon: Receipt,
    title: 'Quick Billing & Credit Alerts',
    desc: 'Wholesale and retail pricing, pieces/crates toggle, ₹5,000 limit alerts, 3-inch thermal & A4 print.',
  },
  {
    icon: Truck,
    title: 'Van Stock Loader & Excel Sync',
    desc: 'Track driver Load Qty − Return Qty = Net Sold with CSV templates, bulk import, and .xlsx/.doc exports.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Google Sheets, Docs, Gmail & Drive',
    desc: 'Push live sales tabs, generate report docs, email customer receipts, and store JSON backups securely.',
  },
  {
    icon: MapPin,
    title: 'Customer Route Map',
    desc: 'Pin delivery shops across routes on Google Maps and jump straight to customer balances.',
  },
  {
    icon: Languages,
    title: 'Tamil ↔ English Live Voice Translation',
    desc: 'Hands-free real-time speech-to-speech translation for staff and customer counters.',
  },
  {
    icon: ShieldCheck,
    title: 'Admin & Staff Role Security',
    desc: 'Admin-only controls for bank details, pricing, backups, and staff access management.',
  },
];

export default function SignedOutLanding({
  onSignIn,
  onPhoneAuthenticated,
  isSigningIn,
  notice,
}: SignedOutLandingProps) {
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');

  // Login state
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register state
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regOtp, setRegOtp] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formInfo, setFormInfo] = useState<string | null>(null);

  const handlePhoneLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormInfo(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: loginPhone.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sign-in failed.');
      setPhoneSessionToken(data.token);
      await onPhoneAuthenticated();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtp = async () => {
    setFormError(null);
    setFormInfo(null);
    setPreviewOtp(null);
    if (!regPhone.trim()) {
      setFormError('Enter your 10-digit mobile number first.');
      return;
    }
    setSendingOtp(true);
    try {
      const res = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: regPhone.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send OTP.');
      setOtpSent(true);
      if (data.smsConfigured) {
        setFormInfo('OTP sent to your mobile number. Valid for 5 minutes.');
      } else if (data.previewOtp) {
        setPreviewOtp(String(data.previewOtp));
        setFormInfo(
          'SMS gateway is not connected yet. Use the verification code shown below (valid for 5 minutes).',
        );
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not send OTP.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormInfo(null);
    if (regPassword !== regConfirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName.trim(),
          phone: regPhone.trim(),
          otp: regOtp.trim(),
          password: regPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      setPhoneSessionToken(data.token);
      await onPhoneAuthenticated();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Left Hero Visual Column */}
      <div className="relative lg:w-[50%] min-h-[260px] lg:min-h-screen bg-slate-900 overflow-hidden flex flex-col justify-end">
        <img
          src="/src/assets/images/nellai_signin_banner_1798198452963.jpg"
          alt="Nellai Fresh Dairy wholesale depot with neatly stacked milk crates in morning sunlight"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/20" />
        <div className="relative z-10 p-8 lg:p-14 max-w-2xl">
          <div className="flex items-center gap-3.5 mb-5">
            <img
              src="/assets/aistudio/image_67dba9b6.png"
              alt="Nellai Fresh Dairy official logo"
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-full object-cover bg-white border-2 border-nellai-gold shadow-md shrink-0"
            />
            <span className="font-display text-2xl lg:text-3xl font-bold tracking-tight text-nellai-gold">
              Nellai Fresh Dairy
            </span>
          </div>
          <h1 className="font-display text-3xl lg:text-5xl font-bold text-white leading-tight [text-wrap:balance]">
            Wholesale billing, van stock, and credit tracking on every phone.
          </h1>
          <p className="mt-4 text-sm lg:text-base text-slate-200 leading-relaxed max-w-xl">
            Milk &amp; Curd Branch — Coimbatore · Customer Care: 9025202976
          </p>
        </div>
      </div>

      {/* Right Sign-In & Registration Column */}
      <div className="flex-1 flex flex-col justify-center px-6 py-8 sm:px-10 lg:px-14 bg-white border-t lg:border-t-0 lg:border-l border-slate-200">
        <div className="w-full max-w-md mx-auto">
          <img
            src="/assets/aistudio/image_35ea3b03.png"
            alt="Nellai Fresh Dairy — Pure & Natural"
            referrerPolicy="no-referrer"
            className="w-full h-auto rounded-lg border-2 border-nellai-gold shadow-sm mb-5"
          />

          {/* Mode Tabs: Phone Login | New Register */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-5">
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                setFormError(null);
                setFormInfo(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                authTab === 'login'
                  ? 'bg-nellai-blue text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              Login
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('register');
                setFormError(null);
                setFormInfo(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                authTab === 'register'
                  ? 'bg-nellai-blue text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              New Register
            </button>
          </div>

          {formError && (
            <div className="mb-4 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
              {formError}
            </div>
          )}
          {formInfo && (
            <div className="mb-4 p-3 rounded-md bg-blue-50 border border-blue-200 text-xs text-nellai-blue-dark">
              <p>{formInfo}</p>
              {previewOtp && (
                <p className="mt-1.5 font-mono text-base font-bold tracking-[0.25em] text-nellai-blue text-center bg-white border border-blue-200 rounded py-1.5">
                  {previewOtp}
                </p>
              )}
            </div>
          )}

          {authTab === 'login' ? (
            <form onSubmit={handlePhoneLogin} className="space-y-3.5">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Phone Number</span>
                <div className="mt-1 relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="tel"
                    required
                    inputMode="numeric"
                    placeholder="10-digit mobile number"
                    value={loginPhone}
                    onChange={(e) => setLoginPhone(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
                  />
                </div>
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Password</span>
                <div className="mt-1 relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="password"
                    required
                    placeholder="Enter your password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
                  />
                </div>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50 border-b-2 border-nellai-gold transition-colors"
              >
                {submitting ? 'Signing in...' : 'Login with Phone & Password'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Full Name</span>
                <input
                  type="text"
                  required
                  placeholder="Staff / Member name"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Phone Number</span>
                <div className="mt-1 flex gap-2">
                  <input
                    type="tel"
                    required
                    inputMode="numeric"
                    placeholder="10-digit mobile number"
                    value={regPhone}
                    onChange={(e) => {
                      setRegPhone(e.target.value);
                      setOtpSent(false);
                      setPreviewOtp(null);
                    }}
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
                  />
                  <button
                    type="button"
                    disabled={sendingOtp}
                    onClick={handleSendOtp}
                    className="px-3.5 py-2 text-xs font-semibold text-nellai-blue bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap disabled:opacity-50"
                  >
                    {sendingOtp ? 'Sending...' : otpSent ? 'Resend OTP' : 'Send OTP'}
                  </button>
                </div>
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">6-Digit OTP</span>
                <div className="mt-1 relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Enter 6-digit OTP"
                    value={regOtp}
                    onChange={(e) => setRegOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono tracking-widest border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
                  />
                </div>
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Password</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Min 6 chars"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Confirm</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Repeat password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50 border-b-2 border-nellai-gold transition-colors"
              >
                {submitting ? 'Creating Account...' : 'Create New Account'}
              </button>
              <p className="text-[11px] text-slate-500 text-center">
                New accounts start with Staff billing access. Admin can grant full access inside Admin Settings.
              </p>
            </form>
          )}

          <div className="my-5 flex items-center gap-3 text-[11px] text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            <span>Admin / Google Workspace</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="gsi-material-button w-full"
          >
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="w-5 h-5 shrink-0"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>

          {notice && (
            <div className="mt-4 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
              {notice}
            </div>
          )}

          <div className="mt-7 pt-6 border-t border-slate-200 space-y-3">
            {FEATURES.slice(0, 3).map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="flex items-start gap-2.5">
                  <Icon className="w-4 h-4 text-nellai-blue mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-slate-900">{f.title}</p>
                    <p className="text-[11px] text-slate-500 leading-snug">{f.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
