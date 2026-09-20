import React, { useEffect, useRef, useState } from 'react';
import { 
  Settings, 
  Bell, 
  Copy, 
  Check, 
  Key, 
  Wand2, 
  Route, 
  CheckCircle, 
  Search, 
  X, 
  Sparkles, 
  Shield, 
  Zap, 
  Users 
} from 'lucide-react';

export default function Landing({ onEnterDashboard, onOpenDocs, onOpenPrivacy, onOpenTerms }) {
  const [copied, setCopied] = useState(false);
  const [showPricingModal, setShowPricingModal] = useState(false);
  const observerRef = useRef(null);

  const codeString = `const client = new OpenAI({
  baseURL: "https://api.saascheck.software/v1",
  apiKey: "sk-sc-dev-..."
});`;

  const handleCopy = () => {
    navigator.clipboard.writeText(codeString);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDocsClick = (e) => {
    e?.preventDefault();
    if (onOpenDocs) {
      onOpenDocs();
    } else {
      window.location.hash = '#/docs';
    }
  };

  const handlePrivacyClick = (e) => {
    e?.preventDefault();
    if (onOpenPrivacy) {
      onOpenPrivacy();
    } else {
      window.location.hash = '#/privacy';
    }
  };

  const handleTermsClick = (e) => {
    e?.preventDefault();
    if (onOpenTerms) {
      onOpenTerms();
    } else {
      window.location.hash = '#/terms';
    }
  };

  const handleAboutClick = (e) => {
    e?.preventDefault();
    const el = document.getElementById('about');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
      window.history.replaceState(null, '', '#about');
    }
  };

  const handlePricingClick = (e) => {
    e?.preventDefault();
    setShowPricingModal(true);
  };

  useEffect(() => {
    if (window.location.hash === '#about') {
      setTimeout(() => {
        const el = document.getElementById('about');
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 250);
    } else if (window.location.hash === '#pricing') {
      setShowPricingModal(true);
    }
  }, []);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
        } else {
          entry.target.classList.remove('in-view');
        }
      });
    }, {
      threshold: 0.1,
      rootMargin: '0px 0px -40px 0px'
    });

    const elements = document.querySelectorAll('.scroll-blur-reveal');
    elements.forEach(el => observer.observe(el));

    return () => observer.disconnect();
  }, []);

  return (
    <div className="scholaris-theme dark font-body-md antialiased min-h-screen flex flex-col relative overflow-x-hidden text-on-surface bg-[#0A0A0A]">
      {/* Full-bleed Background Wrapper for Header & Hero */}
      <div 
        className="w-full relative bg-cover bg-top bg-no-repeat"
        style={{
          backgroundImage: `linear-gradient(to bottom, rgba(10, 10, 10, 0.15) 0%, rgba(10, 10, 10, 0.25) 40%, rgba(10, 10, 10, 0.75) 75%, #0A0A0A 100%), url('https://lh3.googleusercontent.com/aida-public/AB6AXuAVz0OKA6vuwICvZe-G1L2gH1MBk1r9c6Yv3FYrjC-k43s7W7dCwHO1RLkJFsC9gr1HWQ91xIoUvHCZ_kWJ53yXDVmue_Hyk6BxcA8uM5GCtFB56qKQkZUx-mQkoAAdXBAhAVItp1R70aWFW2ogjLjAaXVvxh1ryk2gKI0OJ8zIGf2POh5p5RIV3S2azYJ9bqaJkFwpbTmMVVeQ1MOQVrOcGtXC460sLQDGKVY3o3Mc-Z0EOjCMKZSAyA4QVCSYeVYOaqE')`
        }}
      >
        {/* Top Navigation */}
        <nav className="relative z-50 flex justify-between items-center w-full px-gutter max-w-container-max mx-auto py-6 bg-transparent">
          <div className="flex items-center gap-10">
            <span 
              className="font-headline-md text-headline-md font-bold text-white tracking-tight cursor-pointer text-2xl" 
              onClick={onEnterDashboard}
            >
              SaaSCheck
            </span>
            <div className="hidden md:flex gap-7">
              <a 
                className="font-body-md text-body-md text-gray-300 hover:text-white transition-colors duration-200 cursor-pointer" 
                href="#about"
                onClick={handleAboutClick}
              >
                About Us
              </a>
              <a 
                className="font-body-md text-body-md text-gray-300 hover:text-white transition-colors duration-200 cursor-pointer" 
                href="#pricing"
                onClick={handlePricingClick}
              >
                Pricing
              </a>
              <a 
                className="font-body-md text-body-md text-gray-300 hover:text-white transition-colors duration-200 cursor-pointer" 
                href="#docs"
                onClick={handleDocsClick}
              >
                Docs
              </a>
            </div>
          </div>
          
          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-md bg-white/5 border border-white/10 text-sm text-gray-400 focus-within:border-white/30 transition-colors">
              <Search size={14} className="text-gray-400" />
              <input 
                type="text" 
                placeholder="Search..." 
                className="bg-transparent border-none outline-none text-xs text-white placeholder-gray-400 w-24 focus:w-36 transition-all"
              />
            </div>
            <button 
              onClick={onEnterDashboard}
              className="bg-white text-black font-semibold text-xs tracking-wider uppercase px-5 py-2.5 rounded hover:bg-gray-100 transition-colors duration-200 cursor-pointer shadow-sm"
            >
              ENTER DASHBOARD
            </button>
          </div>
        </nav>

        {/* Hero Section */}
        <section className="relative z-10 w-full max-w-container-max mx-auto px-gutter pt-28 pb-36 text-center flex flex-col items-center scroll-blur-reveal in-view">
          <h1 className="font-display-xl text-4xl sm:text-5xl md:text-6xl lg:text-7xl text-white mb-6 max-w-4xl tracking-tight leading-[1.15] font-normal drop-shadow-md">
            The Intelligent AI Proxy<br className="hidden sm:inline" /> for Developers.
          </h1>
          <p className="font-body-lg text-lg md:text-xl text-gray-300 mb-10 max-w-3xl leading-relaxed">
            BYOK. Zero Markup. 20-25% Verifiable Savings. Integrate in seconds by swapping your SDK base_url.
          </p>
          <div className="flex flex-col sm:flex-row gap-5 justify-center items-center">
            <button 
              onClick={onEnterDashboard} 
              className="bg-white hover:bg-gray-100 text-black font-label-sm uppercase tracking-widest px-8 py-4 rounded transition-colors duration-200 font-semibold shadow-lg cursor-pointer"
            >
              GET YOUR VIRTUAL KEY
            </button>
            <button 
              onClick={handleDocsClick}
              className="bg-black/40 border border-white/20 hover:bg-white/10 hover:border-white/40 text-white font-label-sm uppercase tracking-widest px-8 py-4 rounded transition-all duration-200 backdrop-blur-md cursor-pointer"
            >
              VIEW DOCS
            </button>
          </div>
        </section>
      </div>

      {/* Main Content Area */}
      <main className="flex-grow w-full relative z-20 -mt-10">
        <div className="w-full max-w-container-max mx-auto px-gutter pb-section-gap relative">
          <div className="glow-accent top-10 left-20"></div>
          <div className="glow-accent bottom-20 right-20" style={{background: 'radial-gradient(circle, rgba(168,85,247,0.1) 0%, rgba(0,0,0,0) 70%)'}}></div>
          
          {/* Quick Integration Code Snippet */}
          <section className="mb-section-gap max-w-4xl mx-auto scroll-blur-reveal">
            <div className="rounded-xl p-8 relative overflow-hidden bg-[#121212] border border-[#262626] shadow-2xl">
              <div className="flex items-center justify-between mb-5">
                <span className="font-mono text-xs font-semibold text-gray-300 uppercase tracking-widest">QUICK INTEGRATION</span>
                <button 
                  onClick={handleCopy}
                  className="text-gray-400 hover:text-white transition-colors p-1 cursor-pointer"
                  title="Copy snippet"
                >
                  {copied ? (
                    <Check size={16} className="text-green-400" />
                  ) : (
                    <Copy size={16} />
                  )}
                </button>
              </div>
              <pre className="font-mono text-sm overflow-x-auto leading-relaxed text-white"><code><span className="text-[#60a5fa]">const</span> client = <span className="text-[#818cf8]">new</span> OpenAI({'{'}{'\n'}
  baseURL: <span className="text-[#4ade80]">"https://api.saascheck.software/v1"</span>,{'\n'}
  apiKey: <span className="text-[#4ade80]">"sk-sc-dev-..."</span>{'\n'}
{'}'});</code></pre>
            </div>
          </section>

          {/* Value Prop Grid */}
          <section className="mb-section-gap grid grid-cols-1 md:grid-cols-2 gap-8 scroll-blur-reveal">
            <div className="bg-[#121212] border border-[#262626] p-8 rounded-xl hover:border-[#404040] transition-all duration-300 hover:shadow-xl hover:shadow-black/40">
              <Key className="text-white mb-4" size={32} />
              <h3 className="font-headline-md text-headline-md text-white mb-2 text-2xl">BYOK Model</h3>
              <p className="font-body-md text-body-md text-gray-400 leading-relaxed">
                Use your own keys from Anthropic, OpenAI, and more. Total control over your vendor relationships.
              </p>
            </div>
            <div className="bg-[#121212] border border-[#262626] p-8 rounded-xl hover:border-[#404040] transition-all duration-300 hover:shadow-xl hover:shadow-black/40">
              <Wand2 className="text-white mb-4" size={32} />
              <h3 className="font-headline-md text-headline-md text-white mb-2 text-2xl">Automatic Optimization</h3>
              <p className="font-body-md text-body-md text-gray-400 leading-relaxed">
                Cache-Breakpoint and Diff-Based Context reconstruction built-in to slash redundant token usage.
              </p>
            </div>
            <div className="bg-[#121212] border border-[#262626] p-8 rounded-xl hover:border-[#404040] transition-all duration-300 hover:shadow-xl hover:shadow-black/40">
              <Route className="text-white mb-4" size={32} />
              <h3 className="font-headline-md text-headline-md text-white mb-2 text-2xl">Model Auto-Routing</h3>
              <p className="font-body-md text-body-md text-gray-400 leading-relaxed">
                Smart task classification routes queries to the cheapest model that clears your defined quality floor.
              </p>
            </div>
            <div className="bg-[#121212] border border-[#262626] p-8 rounded-xl hover:border-[#404040] transition-all duration-300 hover:shadow-xl hover:shadow-black/40">
              <CheckCircle className="text-white mb-4" size={32} />
              <h3 className="font-headline-md text-headline-md text-white mb-2 text-2xl">Verified Savings</h3>
              <p className="font-body-md text-body-md text-gray-400 leading-relaxed">
                Real instrumentation proving 20-25% reduction in production token spend with transparent dashboards.
              </p>
            </div>
          </section>

          {/* Shadow Routing Section */}
          <section className="mb-section-gap scroll-blur-reveal">
            <div className="glass-panel rounded-xl p-8 md:p-12 text-center md:text-left flex flex-col md:flex-row items-center gap-8 md:gap-12 shadow-2xl bg-[#121212]/90 border border-[#262626]">
              <div className="flex-1">
                <h2 className="font-headline-lg text-headline-lg text-white mb-4">Shadow Routing</h2>
                <p className="font-body-lg text-body-lg text-gray-400 mb-6 leading-relaxed">
                  See what you'd save without switching. Simulate our proxy optimizations against your live traffic before routing a single real request.
                </p>
                <button 
                  onClick={onEnterDashboard}
                  className="border border-[#262626] bg-transparent text-white font-label-sm text-label-sm uppercase tracking-widest px-6 py-3 rounded hover:border-[#404040] transition-colors cursor-pointer"
                >
                  START SIMULATION
                </button>
              </div>
              <div className="flex-1 w-full bg-[#0e0e0e] border border-[#262626] rounded-lg p-6 relative overflow-hidden">
                <div className="absolute inset-0 opacity-20 pointer-events-none" style={{backgroundImage: 'radial-gradient(#404040 1px, transparent 1px)', backgroundSize: '20px 20px'}}></div>
                <div className="flex justify-between items-end mb-4 border-b border-[#262626] pb-2 relative z-10">
                  <span className="font-label-sm text-label-sm text-gray-400 uppercase tracking-wider">CURRENT SPEND</span>
                  <span className="font-headline-md text-white text-xl font-mono">$1,240</span>
                </div>
                <div className="flex justify-between items-end mb-2 relative z-10">
                  <span 
                    className="font-label-sm text-label-sm uppercase tracking-wider font-semibold text-indigo-300"
                    style={{
                      backgroundImage: 'linear-gradient(135deg, #818cf8 0%, #a855f7 100%)',
                      WebkitBackgroundClip: 'text',
                      WebkitTextFillColor: 'transparent',
                      display: 'inline-block'
                    }}
                  >
                    PROJECTED SAVINGS (23%)
                  </span>
                  <span className="font-headline-md text-xl text-green-400 font-mono font-medium">-$285</span>
                </div>
              </div>
            </div>
          </section>

          {/* About Us Section */}
          <section id="about" className="mb-section-gap max-w-5xl mx-auto scroll-blur-reveal scroll-mt-24">
            <div className="text-center mb-12">
              <span className="font-mono text-xs font-semibold text-indigo-400 uppercase tracking-widest px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20">
                ABOUT SAASCHECK
              </span>
              <h2 className="font-headline-lg text-3xl sm:text-4xl text-white mt-4 mb-4 font-bold tracking-tight">
                Built for Engineering Teams Running on AI
              </h2>
              <p className="font-body-lg text-base sm:text-lg text-gray-300 max-w-2xl mx-auto leading-relaxed">
                SaaSCheck is an intelligent reverse proxy designed to eliminate wasted token spend, maximize prompt caching efficiency, and give development teams total visibility over their AI infrastructure without vendor lock-in.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-[#121212] border border-[#262626] p-7 rounded-2xl flex flex-col justify-between hover:border-indigo-500/40 transition-all duration-300 shadow-xl">
                <div>
                  <div className="w-12 h-12 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-5">
                    <Key size={24} />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2.5">Zero-Markup BYOK</h3>
                  <p className="text-xs text-gray-400 leading-relaxed">
                    We never charge a markup on upstream token prices or act as a billing middleman. You bring your own API keys (Anthropic, OpenAI, Gemini, Bedrock) and pay exact provider rates directly.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-white/5 text-[11px] font-mono text-indigo-300">
                  100% Pass-Through Pricing
                </div>
              </div>

              <div className="bg-[#121212] border border-[#262626] p-7 rounded-2xl flex flex-col justify-between hover:border-emerald-500/40 transition-all duration-300 shadow-xl">
                <div>
                  <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 mb-5">
                    <Wand2 size={24} />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2.5">Automated Optimizations</h3>
                  <p className="text-xs text-gray-400 leading-relaxed">
                    Automatic 4-block cache breakpoint alignment, diff-based multi-turn deduplication, and task-complexity auto-routing cut redundant context by 20–25% before reaching upstream models.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-white/5 text-[11px] font-mono text-emerald-300">
                  Zero Quality Degradation
                </div>
              </div>

              <div className="bg-[#121212] border border-[#262626] p-7 rounded-2xl flex flex-col justify-between hover:border-sky-500/40 transition-all duration-300 shadow-xl">
                <div>
                  <div className="w-12 h-12 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400 mb-5">
                    <Shield size={24} />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2.5">Strict Privacy & Security</h3>
                  <p className="text-xs text-gray-400 leading-relaxed">
                    Enterprise-grade security with AES-256 encrypted credentials at rest and ephemeral in-memory proxy execution. We never train on your prompts or store unencrypted keys.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-white/5 text-[11px] font-mono text-sky-300">
                  SOC-2 Ready Architecture
                </div>
              </div>
            </div>
          </section>

        </div>
      </main>

      {/* Frequently Asked Questions */}
      <section className="mb-section-gap max-w-4xl mx-auto px-gutter scroll-blur-reveal">
        <h2 className="font-headline-lg text-headline-lg text-white mb-8 text-center">Frequently Asked Questions</h2>
        <div className="grid gap-6">
          <div className="bg-[#121212] border border-[#262626] p-6 rounded-xl hover:border-[#404040] transition-colors">
            <h4 className="font-headline-md text-xl text-white mb-2">Do you offer an SLA?</h4>
            <p className="font-body-md text-gray-400 leading-relaxed">
              We're in free public preview, running on infrastructure with continuous uptime monitoring. Formal SLA guarantees are coming with Team and Enterprise plans — reach out if uptime commitments are a requirement for your team today.
            </p>
          </div>
          <div className="bg-[#121212] border border-[#262626] p-6 rounded-xl hover:border-[#404040] transition-colors">
            <h4 className="font-headline-md text-xl text-white mb-2">How secure is BYOK?</h4>
            <p className="font-body-md text-gray-400 leading-relaxed">
              Your keys are encrypted at rest using AES-256 and are only decrypted in memory during the request lifecycle. We never store your raw API keys.
            </p>
          </div>
          <div className="bg-[#121212] border border-[#262626] p-6 rounded-xl hover:border-[#404040] transition-colors">
            <h4 className="font-headline-md text-xl text-white mb-2">How long does integration take?</h4>
            <p className="font-body-md text-gray-400 leading-relaxed">
              Integration typically takes less than 2 minutes. You only need to update the baseURL and apiKey in your existing LLM client configuration.
            </p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="w-full px-gutter max-w-container-max mx-auto flex flex-col md:flex-row justify-between items-start md:items-center py-section-gap border-t border-[#262626] bg-[#141313]">
        <div className="flex flex-col gap-2 mb-6 md:mb-0">
          <span className="font-headline-md text-headline-md text-white text-xl font-bold">SaaSCheck</span>
          <p className="font-body-md text-gray-400 text-sm">© 2026 SaaSCheck AI. All rights reserved.</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-6 mb-6 md:mb-0">
          <a 
            className="font-body-md text-body-md text-gray-400 hover:text-white transition-colors cursor-pointer" 
            href="#docs"
            onClick={handleDocsClick}
          >
            Documentation
          </a>
          <a 
            className="font-body-md text-body-md text-gray-400 hover:text-white transition-colors cursor-pointer" 
            href="#privacy"
            onClick={handlePrivacyClick}
          >
            Privacy
          </a>
          <a 
            className="font-body-md text-body-md text-gray-400 hover:text-white transition-colors cursor-pointer" 
            href="#terms"
            onClick={handleTermsClick}
          >
            Terms
          </a>
        </div>

        <div className="flex flex-col gap-1.5 text-sm text-gray-400">
          <span className="font-label-sm uppercase tracking-widest text-white font-semibold">Contact Us</span>
          <p>Technical: <a className="hover:text-white transition-colors font-mono" href="tel:9315665593">9315665593</a></p>
          <p>Non-Technical: <a className="hover:text-white transition-colors font-mono" href="tel:9306610865">9306610865</a></p>
        </div>
      </footer>

      {/* Pricing Modal - Coming Soon */}
      {showPricingModal && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
          onClick={() => setShowPricingModal(false)}
        >
          <div 
            className="relative w-full max-w-md bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8 shadow-2xl shadow-black/80 space-y-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              onClick={() => setShowPricingModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>

            {/* Icon & Badge */}
            <div className="flex flex-col items-center gap-3">
              <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shadow-inner">
                <Sparkles size={28} className="animate-pulse" />
              </div>
              <span className="px-3 py-1 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                Coming Soon
              </span>
            </div>

            {/* Headline & Copy */}
            <div className="space-y-2">
              <h3 className="text-2xl font-bold text-white tracking-tight">
                Transparent Pricing Plans
              </h3>
              <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
                SaaSCheck is currently in <strong className="text-white">Free Developer Preview</strong> with <strong className="text-emerald-400">0% markup</strong>. You only pay your upstream model providers directly via BYOK.
              </p>
            </div>

            {/* Preview Feature List */}
            <div className="bg-black/40 border border-white/5 rounded-xl p-4 text-left space-y-2.5 text-xs text-gray-300">
              <div className="flex items-center gap-2">
                <Check size={14} className="text-emerald-400 flex-shrink-0" />
                <span>Free Community Tier: Unlimited virtual dev keys</span>
              </div>
              <div className="flex items-center gap-2">
                <Check size={14} className="text-emerald-400 flex-shrink-0" />
                <span>Zero token markups (pass-through pricing)</span>
              </div>
              <div className="flex items-center gap-2 text-gray-400">
                <Sparkles size={14} className="text-indigo-400 flex-shrink-0" />
                <span>Team & Enterprise SLAs launching soon</span>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
              <button
                onClick={() => setShowPricingModal(false)}
                className="w-full sm:flex-1 py-2.5 px-4 rounded-xl border border-[#333] hover:bg-white/5 text-gray-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Got It
              </button>
              <button
                onClick={() => {
                  setShowPricingModal(false);
                  if (onEnterDashboard) onEnterDashboard();
                }}
                className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-white text-black hover:bg-gray-200 text-xs font-bold transition-colors cursor-pointer shadow-md"
              >
                Enter Dashboard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
