import React, { useState } from 'react';
import { ShieldAlert, Loader2, ArrowRight, ArrowLeft } from 'lucide-react';
import './auth.css';

export default function AuthPage({ onEnterDashboard, onBackToLanding }) {
  // 'org' = Organization Account, 'personal' = Personal Sandbox Account
  const [accountType, setAccountType] = useState('org');
  // 'login' | 'signup'
  const [mode, setMode] = useState('login');

  // Input states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Handle Submission
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const payload = {
      email: email.trim(),
      password
    };

    if (mode === 'signup' && accountType === 'org' && orgName.trim() !== '') {
      payload.org_name = orgName.trim();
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
      if (data.token && data.orgId) {
        onEnterDashboard(data.orgId, data.token);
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
            color: 'var(--muted)',
            fontSize: '12px',
            fontWeight: 600,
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
            {mode === 'login' ? 'Access your cost sandbox' : 'Provision a new optimizer'}
          </p>
        </div>

        {/* Options Switcher: Organization vs Personal */}
        <div className="auth-options">
          <button 
            type="button"
            className={`auth-opt-btn ${accountType === 'org' ? 'active' : ''}`}
            onClick={() => {
              setAccountType('org');
              setError('');
            }}
          >
            Organization Workspace
          </button>
          <button 
            type="button"
            className={`auth-opt-btn ${accountType === 'personal' ? 'active' : ''}`}
            onClick={() => {
              setAccountType('personal');
              setError('');
            }}
          >
            Personal Sandbox
          </button>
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

          {/* Org name field shown only for Org Signups */}
          {mode === 'signup' && accountType === 'org' && (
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
