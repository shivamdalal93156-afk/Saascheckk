import React, { useState, useEffect } from 'react';
import { ShieldAlert, Loader2, ArrowRight, ArrowLeft, Building2, User, Code2 } from 'lucide-react';
import { supabase } from './supabaseClient';
import './auth.css';

export default function AuthPage({ onEnterDashboard, onBackToLanding }) {
  // Step state: 1 (Account Type Selection) | 2 (Auth Action Form / Developer OAuth Only)
  const [step, setStep] = useState(() => {
    if (window.history.state?.step) return window.history.state.step;
    return sessionStorage.getItem('saascheck_invite_token') ? 2 : 1;
  });

  // 'organisation' | 'single_person' | 'developer'
  const [accountType, setAccountType] = useState(() => {
    if (window.history.state?.accountType) return window.history.state.accountType;
    return sessionStorage.getItem('saascheck_oauth_intent') || 'organisation';
  });

  // Synchronize browser history for Step 1 <-> Step 2 navigation
  useEffect(() => {
    const handleAuthPopState = (e) => {
      if (e.state?.view === 'auth') {
        if (e.state.step === 1) {
          setStep(1);
          setError('');
        } else if (e.state.step === 2) {
          setStep(2);
          if (e.state.accountType) setAccountType(e.state.accountType);
        }
      } else if (!e.state || e.state.view === 'landing') {
        if (onBackToLanding) {
          onBackToLanding();
        }
      }
    };

    window.addEventListener('popstate', handleAuthPopState);
    return () => window.removeEventListener('popstate', handleAuthPopState);
  }, [onBackToLanding]);
  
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
    window.history.pushState({ view: 'auth', step: 2, accountType: type }, '', `#/auth/${type}`);
  };

  const handleBack = () => {
    if (step === 2) {
      if (window.history.state?.step === 2) {
        window.history.back();
      } else {
        setStep(1);
        setError('');
        window.history.pushState({ view: 'auth', step: 1 }, '', '#/auth');
      }
    } else {
      if (onBackToLanding) {
        onBackToLanding();
      }
    }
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

  if (step === 1) {
    return (
      <div className="font-body-md min-h-screen flex flex-col justify-center items-center p-gutter bg-[var(--color-surface-deep)] text-[var(--color-on-background)] relative overflow-hidden">
        {/* Ambient background effect */}
        <div className="absolute inset-0 pointer-events-none opacity-20" style={{background: 'radial-gradient(circle at center, rgba(255,255,255,0.05) 0%, transparent 70%)'}}></div>
        
        <main className="w-full max-w-4xl mx-auto z-10 relative">
          <header className="text-center mb-16">
            <h1 className="font-headline-lg text-headline-lg text-white mb-4">Access Your Workspace</h1>
            <p className="font-body-lg text-body-lg text-on-surface-variant max-w-xl mx-auto">Select your portal to authenticate and enter the secure environment.</p>
          </header>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {/* Option 1: Individual */}
            <a className="group block relative p-10 bg-surface-card/40 backdrop-blur-xl border border-border-subtle rounded-2xl hover:border-white/30 hover:bg-surface-card/60 transition-all duration-500 cursor-pointer hover:-translate-y-2 shadow-2xl shadow-black/50" onClick={(e) => { e.preventDefault(); selectAccountType('single_person'); }}>
              <div className="absolute inset-0 bg-[var(--color-accent-gradient)] opacity-0 group-hover:opacity-5 rounded-2xl transition-opacity duration-500 pointer-events-none"></div>
              <div className="flex flex-col h-full items-center text-center relative z-10">
                <div className="w-16 h-16 rounded-full bg-surface-bright/20 border border-border-subtle flex items-center justify-center mb-6 group-hover:bg-white/10 group-hover:border-white/30 transition-all duration-500">
                  <User className="w-8 h-8 text-on-surface-variant group-hover:text-white transition-colors duration-500" />
                </div>
                <h2 className="font-headline-md text-headline-md text-white mb-3">Individual</h2>
                <p className="font-body-md text-body-md text-on-surface-variant mb-8 flex-grow leading-relaxed">For personal accounts and solo practitioners.</p>
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-widest group-hover:text-white transition-colors flex items-center gap-2">
                  Login <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform duration-300" />
                </span>
              </div>
            </a>
            
            {/* Option 2: Organization */}
            <a className="group block relative p-10 bg-surface-card/40 backdrop-blur-xl border border-border-subtle rounded-2xl hover:border-white/30 hover:bg-surface-card/60 transition-all duration-500 cursor-pointer hover:-translate-y-2 shadow-2xl shadow-black/50" onClick={(e) => { e.preventDefault(); selectAccountType('organisation'); }}>
              <div className="absolute inset-0 bg-[var(--color-accent-gradient)] opacity-0 group-hover:opacity-5 rounded-2xl transition-opacity duration-500 pointer-events-none"></div>
              <div className="flex flex-col h-full items-center text-center relative z-10">
                <div className="w-16 h-16 rounded-full bg-surface-bright/20 border border-border-subtle flex items-center justify-center mb-6 group-hover:bg-white/10 group-hover:border-white/30 transition-all duration-500">
                  <Building2 className="w-8 h-8 text-on-surface-variant group-hover:text-white transition-colors duration-500" />
                </div>
                <h2 className="font-headline-md text-headline-md text-white mb-3">Organization</h2>
                <p className="font-body-md text-body-md text-on-surface-variant mb-8 flex-grow leading-relaxed">For enterprise teams and managed groups.</p>
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-widest group-hover:text-white transition-colors flex items-center gap-2">
                  Login <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform duration-300" />
                </span>
              </div>
            </a>
            
            {/* Option 3: Developer */}
            <a className="group block relative p-10 bg-surface-card/40 backdrop-blur-xl border border-border-subtle rounded-2xl hover:border-white/30 hover:bg-surface-card/60 transition-all duration-500 cursor-pointer hover:-translate-y-2 shadow-2xl shadow-black/50" onClick={(e) => { e.preventDefault(); selectAccountType('developer'); }}>
              <div className="absolute inset-0 bg-[var(--color-accent-gradient)] opacity-0 group-hover:opacity-5 rounded-2xl transition-opacity duration-500 pointer-events-none"></div>
              <div className="flex flex-col h-full items-center text-center relative z-10">
                <div className="w-16 h-16 rounded-full bg-surface-bright/20 border border-border-subtle flex items-center justify-center mb-6 group-hover:bg-white/10 group-hover:border-white/30 transition-all duration-500">
                  <Code2 className="w-8 h-8 text-on-surface-variant group-hover:text-white transition-colors duration-500" />
                </div>
                <h2 className="font-headline-md text-headline-md text-white mb-3">Developer</h2>
                <p className="font-body-md text-body-md text-on-surface-variant mb-8 flex-grow leading-relaxed">Access API keys, webhooks, and documentation.</p>
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-widest group-hover:text-white transition-colors flex items-center gap-2">
                  Login <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform duration-300" />
                </span>
              </div>
            </a>
          </div>
          
          <footer className="mt-24 text-center">
            <p className="font-label-sm text-label-sm text-on-surface-variant tracking-widest uppercase cursor-pointer hover:text-white transition-colors" onClick={onBackToLanding}>
                SaaSCheck Identity Portal
            </p>
          </footer>
        </main>
      </div>
    );
  }
  return (
    <div className="font-body-md min-h-screen flex flex-col justify-center items-center p-gutter bg-[var(--color-surface-deep)] text-[var(--color-on-background)] relative overflow-hidden">
      {/* Ambient background effect */}
      <div className="absolute inset-0 pointer-events-none opacity-20" style={{background: 'radial-gradient(circle at center, rgba(255,255,255,0.05) 0%, transparent 70%)'}}></div>

      {/* Main Signup Card */}
      <main className="w-full max-w-[560px] bg-[#171717] rounded-[24px] relative overflow-hidden shadow-2xl shadow-black/60 border border-[#262626] z-10">
        {/* Subtle Top Gradient (Catch-light) */}
        <div className="absolute inset-x-0 top-0 h-40 pointer-events-none" style={{background: 'linear-gradient(180deg, rgba(38,38,38,0.4) 0%, rgba(23,23,23,0) 100%)'}}></div>
        
        <div className="relative z-10 flex flex-col p-8 md:p-12">
          
          <button
            onClick={handleBack}
            className="self-start text-on-surface-variant hover:text-white transition-colors flex items-center gap-2 mb-8 text-sm cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Account Types
          </button>

          {/* Header Section */}
          <header className="flex flex-col items-center text-center mb-10">
            <div className="font-headline-lg text-headline-lg text-white mb-4 flex items-center gap-2 text-xl font-bold tracking-tight">
              SaaSCheck
            </div>
            <h1 className="font-headline-lg-mobile text-headline-lg-mobile md:font-display-lg md:text-display-lg text-white mb-2 font-normal">
              {accountType === 'developer'
                ? 'Developer Access'
                : mode === 'login' ? 'Access your workspace' : `Create your workspace`}
            </h1>
            <p className="font-body-md text-body-md text-on-surface-variant mt-2">
              {accountType === 'developer' ? 'Sign in with the Google email address where you received your invite.' : 'Enter your details below to set up your team environment.'}
            </p>
          </header>

          {/* Auth Error Banner */}
          {error && (
            <div className="bg-[#93000a]/20 border border-[#93000a] text-[#ffb4ab] px-4 py-3 rounded-lg mb-6 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <span className="text-sm font-medium">{error}</span>
            </div>
          )}

          <div className="flex flex-col gap-6">
            {/* Secondary Button: Google Auth */}
            <button 
              type="button" 
              onClick={handleGoogleOAuth}
              disabled={googleLoading}
              className="w-full flex items-center justify-center gap-3 py-3 px-6 bg-transparent border border-[#404040] rounded-lg text-white hover:bg-[#262626] transition-colors duration-200 cursor-pointer"
            >
              {googleLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : (
                <svg width="20" height="20" viewBox="0 0 18 18">
                  <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.616z" />
                  <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" />
                  <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" />
                  <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" />
                </svg>
              )}
              <span className="font-title-md text-title-md font-medium">Continue with Google</span>
            </button>

            {accountType !== 'developer' && (
              <>
                {/* Divider */}
                <div className="flex items-center gap-4 w-full">
                  <div className="h-[1px] flex-1 bg-[#262626]"></div>
                  <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-widest text-[10px]">Or continue with email</span>
                  <div className="h-[1px] flex-1 bg-[#262626]"></div>
                </div>

                {/* Form Fields */}
                <form className="flex flex-col gap-6" onSubmit={handleSubmit}>
                  {mode === 'signup' && (
                    <div className="flex flex-col gap-2">
                      <label className="font-label-sm text-[12px] font-medium text-on-surface-variant uppercase tracking-widest" htmlFor="fullName">Full Name</label>
                      <input 
                        required
                        className="bg-[#121212] border-b border-t-0 border-l-0 border-r-0 border-[#404040] rounded-lg px-4 py-3 font-body-md text-body-md text-white placeholder:text-[#404040] focus:border-white focus:ring-0 transition-colors w-full" 
                        id="fullName" 
                        placeholder="Jane Doe" 
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                  )}
                  
                  <div className="flex flex-col gap-2">
                    <label className="font-label-sm text-[12px] font-medium text-on-surface-variant uppercase tracking-widest" htmlFor="email">Email Address</label>
                    <input 
                      required
                      className="bg-[#121212] border-b border-t-0 border-l-0 border-r-0 border-[#404040] rounded-lg px-4 py-3 font-body-md text-body-md text-white placeholder:text-[#404040] focus:border-white focus:ring-0 transition-colors w-full" 
                      id="email" 
                      placeholder="jane@company.com" 
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>

                  <div className="flex flex-col gap-2">
                    <label className="font-label-sm text-[12px] font-medium text-on-surface-variant uppercase tracking-widest" htmlFor="password">Password</label>
                    <div className="relative">
                      <input 
                        required
                        className="bg-[#121212] border-b border-t-0 border-l-0 border-r-0 border-[#404040] rounded-lg w-full px-4 py-3 pr-12 font-body-md text-body-md text-white placeholder:text-[#404040] focus:border-white focus:ring-0 transition-colors" 
                        id="password" 
                        placeholder="••••••••" 
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  </div>

                  {mode === 'signup' && accountType === 'organisation' && (
                    <div className="flex flex-col gap-2">
                      <label className="font-label-sm text-[12px] font-medium text-on-surface-variant uppercase tracking-widest" htmlFor="orgName">Organization Name</label>
                      <input 
                        required
                        className="bg-[#121212] border-b border-t-0 border-l-0 border-r-0 border-[#404040] rounded-lg px-4 py-3 font-body-md text-body-md text-white placeholder:text-[#404040] focus:border-white focus:ring-0 transition-colors w-full" 
                        id="orgName" 
                        placeholder="Acme Corp" 
                        type="text"
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                      />
                    </div>
                  )}

                  {/* Primary Action Button */}
                  <button 
                    disabled={loading}
                    className="w-full mt-4 py-4 px-6 bg-white text-black rounded-lg hover:bg-gray-200 transition-colors duration-200 flex items-center justify-center gap-2 group font-semibold cursor-pointer" 
                    type="submit"
                  >
                    {loading ? <Loader2 className="w-5 h-5 animate-spin text-black" /> : (
                      <>
                        <span className="font-title-md text-title-md tracking-wider uppercase">{mode === 'login' ? 'SIGN IN' : 'CREATE WORKSPACE'}</span>
                        <ArrowRight className="w-5 h-5 transition-transform duration-200 group-hover:translate-x-1" />
                      </>
                    )}
                  </button>
                </form>

                <div className="text-center mt-6">
                  {mode === 'login' ? (
                    <p className="font-body-md text-sm text-on-surface-variant">
                      Don't have an account? <span className="text-white font-medium hover:underline underline-offset-4 transition-all cursor-pointer" onClick={() => setMode('signup')}>Sign up</span>
                    </p>
                  ) : (
                    <p className="font-body-md text-sm text-on-surface-variant">
                      Already have an account? <span className="text-white font-medium hover:underline underline-offset-4 transition-all cursor-pointer" onClick={() => setMode('login')}>Sign in</span>
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
