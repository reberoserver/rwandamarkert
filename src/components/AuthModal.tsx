import { useEffect, useRef, useState } from 'react';
import { X, ShieldCheck, KeyRound } from 'lucide-react';
import type { CountryCode, CountryRegion, PublicUser, UserRole } from '../../shared/types.ts';
import { getViewsCopy, type StorefrontLanguage } from '../utils/i18n.ts';
import { getCountryName } from '../utils/format.ts';
import { useDialogFocus } from '../utils/useDialogFocus.ts';

interface AuthModalProps {
  isOpen: boolean;
  initialTab?: 'login' | 'register' | 'admin';
  countries?: CountryRegion[];
  defaultCountry?: CountryCode | '';
  language?: StorefrontLanguage;
  onClose: () => void;
  onAuthSuccess: (token: string, user: PublicUser) => void;
}

interface AdminStatus {
  hasEnvPasscode: boolean;
  hasClaimedPassword: boolean;
  canClaim: boolean;
  demoAccountsEnabled?: boolean;
}

export function AuthModal({
  isOpen,
  initialTab = 'login',
  countries = [],
  defaultCountry = 'RW',
  language = 'en',
  onClose,
  onAuthSuccess,
}: AuthModalProps) {
  const vc = getViewsCopy(language);
  const dialogCardRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState<'login' | 'register' | 'admin'>(initialTab);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('customer');
  const [countryCode, setCountryCode] = useState<CountryCode>(defaultCountry || 'RW');
  const [adminStatus, setAdminStatus] = useState<AdminStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useDialogFocus({
    isOpen,
    onClose,
    containerRef: dialogCardRef,
    initialFocusRef: closeBtnRef,
  });

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setCountryCode(defaultCountry || 'RW');
    setError(null);
    fetch('/api/auth/admin-status')
      .then((r) => r.json())
      .then((data) => setAdminStatus(data))
      .catch(() => setAdminStatus(null));
  }, [isOpen, initialTab, defaultCountry]);

  if (!isOpen) return null;

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError(vc.authEmailPasswordRequired);
      return;
    }
    setSubmitting(true);
    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || vc.authSignInFailed);
      onAuthSuccess(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : vc.authSignInFailed);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2 || !email.includes('@') || password.length < 8) {
      setError(vc.authRegistrationValidation);
      return;
    }
    setSubmitting(true);
    try {
      const resp = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, fullName, role, countryCode }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || vc.authRegistrationFailed);
      onAuthSuccess(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : vc.authRegistrationFailed);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const isClaim = Boolean(adminStatus?.canClaim);
    if (isClaim && (!email.includes('@') || password.length < 8)) {
      setError(vc.authAdminClaimValidation);
      return;
    }
    if (!isClaim && !password) {
      setError(vc.authAdminPasscodeRequired);
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = isClaim ? '/api/auth/claim-admin' : '/api/auth/admin-login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, fullName }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || vc.authAdminFailed);
      onAuthSuccess(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : vc.authAdminFailed);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemoRole(demoRole: 'customer' | 'vendor' | 'market_researcher') {
    setError(null);
    setSubmitting(true);
    try {
      const resp = await fetch('/api/auth/demo-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: demoRole }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || vc.authDemoSessionFailed);
      onAuthSuccess(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : vc.authDemoSessionFailed);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogCardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="auth-modal-title" className="text-lg font-semibold text-slate-900">
            {vc.authModalTitle}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={vc.closeSignInDialog}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'login'}
              onClick={() => { setTab('login'); setError(null); }}
              className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {vc.authTabSignIn}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'register'}
              onClick={() => { setTab('register'); setError(null); }}
              className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {vc.authTabRegister}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'admin'}
              onClick={() => { setTab('admin'); setError(null); }}
              className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'admin' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {vc.authTabAdmin}
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {error ? (
            <div className="p-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg" role="alert">
              {error}
            </div>
          ) : null}

          {tab === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-3">
              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1">
                  {vc.emailAddressLabel}
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.rw"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1">
                  {vc.passwordLabel}
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={vc.passwordMinPlaceholder}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors"
              >
                {submitting ? vc.signingInBtn : vc.authTabSignIn}
              </button>
            </form>
          ) : null}

          {tab === 'register' ? (
            <form onSubmit={handleRegister} className="space-y-3">
              <div>
                <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 mb-1">
                  {vc.fullNameLabel}
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aline Uwase"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                  {vc.emailAddressLabel}
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.rw"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label htmlFor="reg-role" className="block text-xs font-medium text-slate-700 mb-1">
                  {vc.accountRoleLabel}
                </label>
                <select
                  id="reg-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  <option value="customer">{vc.roleCustomerOpt}</option>
                  <option value="vendor">{vc.roleVendorOpt}</option>
                  <option value="market_researcher">{vc.roleResearcherOpt}</option>
                </select>
              </div>
              <div>
                <label htmlFor="reg-country" className="block text-xs font-medium text-slate-700 mb-1">
                  {vc.primaryCountryMarketLabel}
                </label>
                <select
                  id="reg-country"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value as CountryCode)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {(countries.length > 0
                    ? countries.filter((c) => c.isEnabled)
                    : [
                        { code: 'RW' as CountryCode, name: 'Rwanda' },
                        { code: 'KE' as CountryCode, name: 'Kenya' },
                        { code: 'UG' as CountryCode, name: 'Uganda' },
                        { code: 'TZ' as CountryCode, name: 'Tanzania' },
                        { code: 'BI' as CountryCode, name: 'Burundi' },
                        { code: 'CD' as CountryCode, name: 'Democratic Republic of Congo' },
                      ]
                  ).map((c) => (
                    <option key={c.code} value={c.code}>
                      {countries.length > 0 ? getCountryName(c.code as CountryCode, countries, language) : c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 mb-1">
                  {vc.passwordMinEightLabel}
                </label>
                <input
                  id="reg-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors"
              >
                {submitting ? vc.creatingAccountBtn : vc.createAccountBtn}
              </button>
            </form>
          ) : null}

          {tab === 'admin' ? (
            <form onSubmit={handleAdminSubmit} className="space-y-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex gap-2.5">
                {adminStatus?.canClaim ? (
                  <KeyRound className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                )}
                <span>
                  {adminStatus?.canClaim
                    ? vc.adminFirstRunSetup
                    : adminStatus?.hasEnvPasscode
                      ? vc.adminEnvPasscodeActive
                      : vc.adminClaimedPrompt}
                </span>
              </div>

              {(adminStatus?.canClaim || !adminStatus?.hasEnvPasscode) ? (
                <div>
                  <label htmlFor="admin-email" className="block text-xs font-medium text-slate-700 mb-1">
                    {vc.adminEmailLabel}
                  </label>
                  <input
                    id="admin-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@rwandamarkethub.rw"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              ) : null}

              <div>
                <label htmlFor="admin-pass" className="block text-xs font-medium text-slate-700 mb-1">
                  {adminStatus?.canClaim ? vc.chooseAdminPasswordLabel : vc.adminPasswordPasscodeLabel}
                </label>
                <input
                  id="admin-pass"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors"
              >
                {submitting
                  ? vc.verifyingBtn
                  : adminStatus?.canClaim
                    ? vc.claimSuperAdminBtn
                    : vc.signInSuperAdminBtn}
              </button>
            </form>
          ) : null}

          {adminStatus?.demoAccountsEnabled ? (
            <div className="pt-4 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-500 mb-2">
                {vc.exploreDemoAccountsLabel}
              </p>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoRole('customer')}
                  className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {vc.demoCustomerBtn}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoRole('vendor')}
                  className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {vc.demoVendorBtn}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoRole('market_researcher')}
                  className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {vc.demoResearcherBtn}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
