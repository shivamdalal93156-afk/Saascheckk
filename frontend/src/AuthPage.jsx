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
      <div className="dark font-body-md antialiased min-h-screen flex flex-col justify-center items-center px-6 py-12 bg-[#0A0A0A] text-slate-100 relative overflow-hidden">
        {/* Ambient background glow */}
        <div 
          className="absolute inset-0 pointer-events-none opacity-40" 
          style={{ background: 'radial-gradient(circle at 50% 30%, rgba(99, 102, 241, 0.12) 0%, rgba(0, 0, 0, 0) 70%)' }}
        ></div>
        
        <main className="w-full max-w-5xl mx-auto z-10 relative">
          <header className="text-center mb-14">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs text-indigo-400 font-medium mb-4">
              <span>SaaSCheck Security Gate</span>
            </div>
            <h1 className="text-3xl md:text-5xl font-extrabold text-white tracking-tight mb-4">
              Access Your Workspace
            </h1>
            <p className="text-sm md:text-base text-slate-400 max-w-xl mx-auto leading-relaxed">
              Select your portal to authenticate and enter the secure AI observability environment.
            </p>
          </header>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8">
            {/* Option 1: Individual */}
            <div 
              className="group relative p-8 md:p-10 bg-[#111113] backdrop-blur-xl border border-white/10 hover:border-indigo-500/50 rounded-2xl transition-all duration-300 cursor-pointer hover:-translate-y-1.5 shadow-2xl shadow-black/80 hover:shadow-indigo-500/10 flex flex-col h-full items-center text-center"
              onClick={() => selectAccountType('single_person')}
            >
              <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-6 group-hover:bg-indigo-500/10 group-hover:border-indigo-500/30 transition-all duration-300">
                <User className="w-8 h-8 text-slate-300 group-hover:text-indigo-400 transition-colors" />
              </div>
              <h2 className="text-xl font-bold text-white mb-2 group-hover:text-indigo-300 transition-colors">Individual</h2>
              <p className="text-sm text-slate-400 mb-8 flex-grow leading-relaxed">
                For personal accounts, indie hackers, and solo AI practitioners.
              </p>
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-widest group-hover:text-white transition-colors flex items-center gap-2">
                Continue <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform duration-300" />
              </span>
            </div>
            
            {/* Option 2: Organization */}
            <div 
              className="group relative p-8 md:p-10 bg-[#111113] backdrop-blur-xl border border-white/10 hover:border-indigo-500/50 rounded-2xl transition-all duration-300 cursor-pointer hover:-translate-y-1.5 shadow-2xl shadow-black/80 hover:shadow-indigo-500/10 flex flex-col h-full items-center text-center"
              onClick={() => selectAccountType('organisation')}
            >
              <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-6 group-hover:bg-indigo-500/10 group-hover:border-indigo-500/30 transition-all duration-300">
                <Building2 className="w-8 h-8 text-slate-300 group-hover:text-indigo-400 transition-colors" />
              </div>
              <h2 className="text-xl font-bold text-white mb-2 group-hover:text-indigo-300 transition-colors">Organization</h2>
              <p className="text-sm text-slate-400 mb-8 flex-grow leading-relaxed">
                For enterprise engineering teams, managed groups, and admins.
              </p>
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-widest group-hover:text-white transition-colors flex items-center gap-2">
                Continue <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform duration-300" />
              </span>
            </div>
            
            {/* Option 3: Developer */}
            <div 
              className="group relative p-8 md:p-10 bg-[#111113] backdrop-blur-xl border border-white/10 hover:border-indigo-500/50 rounded-2xl transition-all duration-300 cursor-pointer hover:-translate-y-1.5 shadow-2xl shadow-black/80 hover:shadow-indigo-500/10 flex flex-col h-full items-center text-center"
              onClick={() => selectAccountType('developer')}
            >
              <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-6 group-hover:bg-indigo-500/10 group-hover:border-indigo-500/30 transition-all duration-300">
                <Code2 className="w-8 h-8 text-slate-300 group-hover:text-indigo-400 transition-colors" />
              </div>
              <h2 className="text-xl font-bold text-white mb-2 group-hover:text-indigo-300 transition-colors">Developer</h2>
              <p className="text-sm text-slate-400 mb-8 flex-grow leading-relaxed">
                Access developer proxy keys, LLM telemetry, and documentation.
              </p>
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-widest group-hover:text-white transition-colors flex items-center gap-2">
                Continue <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform duration-300" />
              </span>
            </div>
          </div>
          
          <footer className="mt-16 text-center">
            <button 
              type="button" 
              className="text-xs text-slate-500 tracking-widest uppercase cursor-pointer hover:text-slate-300 transition-colors bg-transparent border-0" 
              onClick={onBackToLanding}
            >
              ← Back to SaaSCheck Home
            </button>
          </footer>
        </main>
      </div>
    );
  }

  return (
    <div className="dark font-body-md antialiased min-h-screen flex flex-col justify-center items-center px-4 py-12 bg-[#0A0A0A] text-slate-100 relative overflow-hidden">
      {/* Ambient background glow */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-40" 
        style={{ background: 'radial-gradient(circle at 50% 30%, rgba(99, 102, 241, 0.12) 0%, rgba(0, 0, 0, 0) 70%)' }}
      ></div>

      {/* Main Auth Card */}
      <main className="w-full max-w-[500px] bg-[#111113] rounded-2xl relative overflow-hidden shadow-2xl shadow-black/90 border border-white/10 z-10">
        {/* Subtle Top Highlight */}
        <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-white/5 to-transparent pointer-events-none"></div>
        
        <div className="relative z-10 flex flex-col p-8 md:p-10">
          
          <button
            type="button"
            onClick={handleBack}
            className="self-start text-slate-400 hover:text-white transition-colors flex items-center gap-2 mb-6 text-xs font-medium cursor-pointer bg-transparent border-0"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Account Types
          </button>

          {/* Header Section */}
          <header className="flex flex-col items-center text-center mb-8">
            <div className="text-xl font-bold tracking-tight text-white mb-2">
              SaaSCheck
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-white tracking-tight mb-2">
              {accountType === 'developer'
                ? 'Developer Access'
                : mode === 'login' ? 'Access your workspace' : 'Create your workspace'}
            </h1>
            <p className="text-xs text-slate-400 max-w-sm">
              {accountType === 'developer' 
                ? 'Sign in with the Google email address where you received your invite.' 
                : 'Enter your details below to set up your team environment.'}
            </p>
          </header>

          {/* Auth Error Banner */}
          {error && (
            <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 px-4 py-3 rounded-xl mb-6 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-rose-400" />
              <span className="text-xs font-medium leading-relaxed">{error}</span>
            </div>
          )}

          <div className="flex flex-col gap-5">
            {/* Google Auth Button */}
            <button 
              type="button" 
              onClick={handleGoogleOAuth}
              disabled={googleLoading}
              className="w-full flex items-center justify-center gap-3 py-3 px-4 bg-white/5 border border-white/10 hover:border-white/20 rounded-xl text-white hover:bg-white/10 transition-colors cursor-pointer text-sm font-medium"
            >
              {googleLoading ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : (
                <svg width="18" height="18" viewBox="0 0 18 18">
                  <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.616z" />
                  <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" />
                  <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" />
                  <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" />
                </svg>
              )}
              <span>Continue with Google</span>
            </button>

            {accountType !== 'developer' && (
              <>
                {/* Divider */}
                <div className="flex items-center gap-4 w-full my-1">
                  <div className="h-[1px] flex-1 bg-white/10"></div>
                  <span className="text-[10px] text-slate-500 uppercase tracking-widest font-semibold">Or continue with email</span>
                  <div className="h-[1px] flex-1 bg-white/10"></div>
                </div>

                {/* Form Fields */}
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                  {mode === 'signup' && (
                    <div className="flex flex-col gap-1.5">
                      <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider" htmlFor="fullName">Full Name</label>
                      <input 
                        required
                        className="bg-black/40 border border-white/10 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-600 transition-colors w-full outline-none" 
                        id="fullName" 
                        placeholder="Jane Doe" 
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                  )}
                  
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider" htmlFor="email">Email Address</label>
                    <input 
                      required
                      className="bg-black/40 border border-white/10 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-600 transition-colors w-full outline-none" 
                      id="email" 
                      placeholder="jane@company.com" 
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider" htmlFor="password">Password</label>
                    <input 
                      required
                      className="bg-black/40 border border-white/10 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-600 transition-colors w-full outline-none" 
                      id="password" 
                      placeholder="••••••••" 
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>

                  {mode === 'signup' && accountType === 'organisation' && (
                    <div className="flex flex-col gap-1.5">
                      <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider" htmlFor="orgName">Organization Name</label>
                      <input 
                        required
                        className="bg-black/40 border border-white/10 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-600 transition-colors w-full outline-none" 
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
                    className="w-full mt-2 py-3 px-6 bg-white text-black font-bold rounded-xl hover:bg-slate-200 transition-colors flex items-center justify-center gap-2 group cursor-pointer text-sm shadow-lg shadow-white/5" 
                    type="submit"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin text-black" /> : (
                      <>
                        <span className="tracking-wide uppercase text-xs">{mode === 'login' ? 'Sign In' : 'Create Workspace'}</span>
                        <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1" />
                      </>
                    )}
                  </button>
                </form>

                <div className="text-center mt-4">
                  {mode === 'login' ? (
                    <p className="text-xs text-slate-400">
                      Don't have an account? <span className="text-white font-semibold hover:underline cursor-pointer" onClick={() => setMode('signup')}>Sign up</span>
                    </p>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Already have an account? <span className="text-white font-semibold hover:underline cursor-pointer" onClick={() => setMode('login')}>Sign in</span>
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
