import React, { useState } from 'react';
import { ShieldAlert, Loader2, ArrowRight, ArrowLeft } from 'lucide-react';
import { supabase } from './supabaseClient';
import './auth.css';

export default function AuthPage({ onEnterDashboard, onBackToLanding }) {
  // 'organisation' | 'developer' | 'single_person'
  const [accountType, setAccountType] = useState('organisation');
  // 'login' | 'signup'
  const [mode, setMode] = useState('login');

  // Input states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  const [inviteToken, setInviteToken] = useState('');

  // UI state
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGoogleOAuth = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      if (inviteToken.trim()) {
        sessionStorage.setItem('saascheck_invite_token', inviteToken.trim());
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`
        }
      });
      if (error) throw error;
    } catch (err) {
      setError(err.message || 'Google OAuth failed.');
      setGoogleLoading(false);
    }
  };

  // Handle Submission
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

      {/* Decorative Curving Background Lines */}
      <div className="auth-lines">
        <div className="auth-bg-line" />
        <div className="auth-bg-line-right" />
      </div>

      {/* Main card */}
      <div className="auth-card">

        {/* Back Link */}
        <button
          onClick={onBackToLanding}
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
            alignSelf: 'flex-start',
            padding: 0
          }}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Home</span>
        </button>

        {/* Logo and title */}
        <div className="auth-logo-header">
          <a href="#" className="auth-logo" onClick={(e) => { e.preventDefault(); onBackToLanding(); }}>
            SaaSCheck<sup>®</sup>
          </a>
          <p className="auth-subtitle">
            {mode === 'login' ? 'Access your cost sandbox' : 'Provision a new workspace account'}
          </p>
        </div>

        {/* Options Switcher: Organisation vs Developer vs Single Person */}
        {mode === 'signup' && (
          <div className="auth-options" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '4px' }}>
            <button
              type="button"
              className={`auth-opt-btn ${accountType === 'organisation' ? 'active' : ''}`}
              onClick={() => { setAccountType('organisation'); setError(''); }}
              style={{ fontSize: '10px', padding: '6px 4px' }}
            >
              Organisation
            </button>
            <button
              type="button"
              className={`auth-opt-btn ${accountType === 'developer' ? 'active' : ''}`}
              onClick={() => { setAccountType('developer'); setError(''); }}
              style={{ fontSize: '10px', padding: '6px 4px' }}
            >
              Developer
            </button>
            <button
              type="button"
              className={`auth-opt-btn ${accountType === 'single_person' ? 'active' : ''}`}
              onClick={() => { setAccountType('single_person'); setError(''); }}
              style={{ fontSize: '10px', padding: '6px 4px' }}
            >
              Single Person
            </button>
          </div>
        )}

        {/* Google OAuth Button */}
        <button
          type="button"
          onClick={handleGoogleOAuth}
          disabled={googleLoading}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
            width: '100%',
            height: '42px',
            borderRadius: '8px',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            background: 'rgba(255, 255, 255, 0.05)',
            color: '#F8FAFC',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
            marginTop: '12px',
            marginBottom: '12px',
            transition: 'all 0.2s ease'
          }}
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

        <div style={{ display: 'flex', alignItems: 'center', margin: '12px 0', gap: '8px' }}>
          <div style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.1)' }} />
          <span style={{ fontSize: '10px', textTransform: 'uppercase', color: '#64748B', fontWeight: 700 }}>OR</span>
          <div style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.1)' }} />
        </div>

        {/* Auth Error Display */}
        {error && (
          <div className="auth-error-box">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="auth-form">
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

          {/* Invite Token field for Developer Signups */}
          {mode === 'signup' && accountType === 'developer' && (
            <div className="auth-input-group">
              <label className="auth-input-label">Developer Invite Token</label>
              <input
                type="text"
                required
                placeholder="Paste your invite token..."
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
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

        {/* Toggle Mode */}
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

      </div>

    </div>
  );
}
