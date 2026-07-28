import React, { useState } from 'react';
import { ShieldAlert, Loader2, ArrowRight, ArrowLeft, Building2, User, Code2 } from 'lucide-react';
import { supabase } from './supabaseClient';
import './auth.css';

export default function AuthPage({ onEnterDashboard, onBackToLanding }) {
  // Step state: 1 (Account Type Selection) | 2 (Auth Action Form / Developer OAuth Only)
  const [step, setStep] = useState(() => {
    return sessionStorage.getItem('saascheck_invite_token') ? 2 : 1;
  });

  // 'organisation' | 'single_person' | 'developer'
  const [accountType, setAccountType] = useState(() => {
    return sessionStorage.getItem('saascheck_oauth_intent') || 'organisation';
  });
  
  // 'login' | 'signup'
  const [mode, setMode] = useState('signup');

  // Input states
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  const [inviteToken, setInviteToken] = useState(() => {
    return sessionStorage.getItem('saascheck_invite_token') || '';
  });

  // UI states
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');

  const selectAccountType = (type) => {
    setAccountType(type);
    setError('');
    setStep(2);
  };

  const handleGoogleOAuth = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      // Store intent in sessionStorage before OAuth redirect
      sessionStorage.setItem('saascheck_oauth_intent', accountType);
      if (inviteToken.trim()) {
        sessionStorage.setItem('saascheck_invite_token', inviteToken.trim());
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback?intent=${accountType}${inviteToken.trim() ? `&invite_token=${inviteToken.trim()}` : ''}`
        }
      });
      if (error) throw error;
    } catch (err) {
      setError(err.message || 'Google OAuth failed.');
      setGoogleLoading(false);
    }
  };

  // Handle Form Submission for Organisation & Individual (Single Person)
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const payload = {
      email: email.trim(),
      password,
      account_type: accountType
    };

    if (mode === 'signup') {
      if (!name.trim()) {
        setError('Full Name is required.');
        setLoading(false);
        return;
      }
      payload.name = name.trim();
      if (accountType === 'organisation' && orgName.trim() !== '') {
        payload.org_name = orgName.trim();
      }
      if (accountType === 'developer') {
        if (!inviteToken.trim()) {
          setError('Please paste your developer invite token.');
          setLoading(false);
          return;
        }
        payload.invite_token = inviteToken.trim();
      }
    }

    const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status} error`);
      }

      // Success
      if (onEnterDashboard) {
        onEnterDashboard(data.orgId, data.token, data.role || 'admin');
      } else {
        throw new Error('Authentication succeeded but session keys were missing.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-wrapper">

      {/* Decorative Background Lines */}
      <div className="auth-lines">
        <div className="auth-bg-line" />
        <div className="auth-bg-line-right" />
      </div>

      {/* Main Card */}
      <div className="auth-card">

        {/* Navigation Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
          <button
            onClick={() => {
              if (step === 2) {
                setStep(1);
                setError('');
              } else {
                onBackToLanding();
              }
            }}
            style={{
              background: 'none',
              border: 'none',
              color: '#0F172A',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: 0
            }}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{step === 2 ? 'Back to Account Types' : 'Back to Home'}</span>
          </button>

          {step === 2 && (
            <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748B', background: '#F1F5F9', padding: '4px 10px', borderRadius: '9999px' }}>
              {accountType === 'organisation' ? 'Organisation' : accountType === 'single_person' ? 'Individual' : 'Developer'}
            </span>
          )}
        </div>

        {/* Logo and Title Header */}
        <div className="auth-logo-header">
          <a href="#" className="auth-logo" onClick={(e) => { e.preventDefault(); onBackToLanding(); }}>
            SaaSCheck<sup>®</sup>
          </a>
          <p className="auth-subtitle">
            {step === 1 
              ? 'Select your account type to get started' 
              : accountType === 'developer'
                ? 'Developer Access (Invitation Required)'
                : mode === 'login' ? 'Access your cost sandbox' : `Create your ${accountType === 'single_person' ? 'Individual' : 'Organisation'} workspace`}
          </p>
        </div>

        {/* Auth Error Banner */}
        {error && (
          <div className="auth-error-box">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 1: ACCOUNT TYPE SELECTOR CARDS */}
        {step === 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%', marginTop: '8px' }}>
            <div className="auth-type-card" onClick={() => selectAccountType('organisation')}>
              <div className="auth-type-icon">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="auth-type-title">Organisation</h4>
                <p className="auth-type-desc">For teams & companies needing multi-user controls & shared budgets.</p>
              </div>
            </div>

            <div className="auth-type-card" onClick={() => selectAccountType('single_person')}>
              <div className="auth-type-icon">
                <User className="w-5 h-5" />
              </div>
              <div>
                <h4 className="auth-type-title">Individual / Solo</h4>
                <p className="auth-type-desc">For solo developers & founders managing personal AI spend.</p>
              </div>
            </div>

            <div className="auth-type-card" onClick={() => selectAccountType('developer')}>
              <div className="auth-type-icon">
                <Code2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="auth-type-title">Developer</h4>
                <p className="auth-type-desc">For developers joining an existing team via admin invite.</p>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2B: DEVELOPER FLOW (Google Only - No Email/Pass) */}
        {step === 2 && accountType === 'developer' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%', marginTop: '8px' }}>
            <p style={{ fontSize: '12px', color: '#64748B', textAlign: 'center', margin: '0 0 8px 0', lineHeight: 1.5 }}>
              Developer accounts are strictly locked to invitations. Sign in with the Google email address where you received your admin invite.
            </p>

            <button
              type="button"
              onClick={handleGoogleOAuth}
              disabled={googleLoading}
              className="auth-google-btn"
            >
              {googleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
              ) : (
                <svg width="18" height="18" viewBox="0 0 18 18">
                  <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.616z" />
                  <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" />
                  <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" />
                  <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" />
                </svg>
              )}
              <span>Continue with Google</span>
            </button>
          </div>
        )}

        {/* STEP 2A: ORGANISATION & INDIVIDUAL FLOW (Email/Pass + Google) */}
        {step === 2 && accountType !== 'developer' && (
          <>
            {/* Google OAuth Button */}
            <button
              type="button"
              onClick={handleGoogleOAuth}
              disabled={googleLoading}
              className="auth-google-btn"
            >
              {googleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
              ) : (
                <svg width="18" height="18" viewBox="0 0 18 18">
                  <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.616z" />
                  <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" />
                  <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" />
                  <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" />
                </svg>
              )}
              <span>Continue with Google</span>
            </button>

            <div style={{ display: 'flex', alignItems: 'center', margin: '4px 0', gap: '8px' }}>
              <div style={{ flex: 1, height: '1px', background: '#E2E8F0' }} />
              <span style={{ fontSize: '10px', textTransform: 'uppercase', color: '#64748B', fontWeight: 700 }}>OR</span>
              <div style={{ flex: 1, height: '1px', background: '#E2E8F0' }} />
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="auth-form">
              {mode === 'signup' && (
                <div className="auth-input-group">
                  <label className="auth-input-label">Full Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Shivam Dalal"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="auth-input"
                  />
                </div>
              )}

              <div className="auth-input-group">
                <label className="auth-input-label">Email Address</label>
                <input
                  type="email"
                  required
                  placeholder="e.g. name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="auth-input"
                />
              </div>

              <div className="auth-input-group">
                <label className="auth-input-label">Password</label>
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="auth-input"
                />
              </div>

              {/* Org Name field for Organisation Signups */}
              {mode === 'signup' && accountType === 'organisation' && (
                <div className="auth-input-group">
                  <label className="auth-input-label">Organization Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Acme Corp"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="auth-input"
                  />
                </div>
              )}

              <button type="submit" disabled={loading} className="auth-submit-btn">
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Authenticating...</span>
                  </>
                ) : (
                  <>
                    <span>{mode === 'login' ? 'Sign In' : 'Sign Up'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {/* Mode Toggle */}
            <div className="auth-toggle-mode">
              {mode === 'login' ? (
                <>
                  Don't have an account?{' '}
                  <span className="auth-toggle-link" onClick={() => setMode('signup')}>
                    Sign Up
                  </span>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <span className="auth-toggle-link" onClick={() => setMode('login')}>
                    Sign In
                  </span>
                </>
              )}
            </div>
          </>
        )}

      </div>

    </div>
  );
}
