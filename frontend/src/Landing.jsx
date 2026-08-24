import React, { useEffect, useRef } from 'react';
import { Settings, Bell, Copy, Key, Wand2, Route, CheckCircle } from 'lucide-react';

export default function Landing({ onEnterDashboard }) {
  const observerRef = useRef(null);

  useEffect(() => {
    observerRef.current = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
        } else {
          entry.target.classList.remove('is-revealed');
        }
      });
    }, {
      threshold: 0.1,
      rootMargin: '0px 0px -50px 0px'
    });

    const elements = document.querySelectorAll('.reveal-on-scroll');
    elements.forEach(el => observerRef.current.observe(el));

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, []);

  return (
    <div className="font-body-md antialiased min-h-screen flex flex-col relative overflow-x-hidden text-on-surface bg-surface-deep">
      {/* Full-bleed Background Section */}
      <div 
        className="w-full relative" 
        style={{
          backgroundImage: 'linear-gradient(to bottom, rgba(10,10,10,0.1) 0%, rgba(10,10,10,0.3) 75%, var(--color-surface-deep) 100%), url("/background.jpg")',
          backgroundSize: 'cover',
          backgroundPosition: 'center top',
          backgroundRepeat: 'no-repeat'
        }}
      >
        {/* Top Navigation */}
        <nav className="flex justify-between items-center w-full px-gutter max-w-container-max mx-auto py-6">
          <div className="flex items-center gap-10">
            <span className="font-headline-md text-headline-md font-bold text-primary dark:text-primary tracking-tight">SaaSCheck</span>
            <div className="hidden md:flex gap-8">
              <a className="font-label-sm text-label-sm text-on-surface-variant dark:text-on-surface-variant hover:text-primary transition-colors duration-200" href="#">About Us</a>
              <a className="font-label-sm text-label-sm text-on-surface-variant dark:text-on-surface-variant hover:text-primary transition-colors duration-200" href="#">Pricing</a>
              <a className="font-label-sm text-label-sm text-on-surface-variant dark:text-on-surface-variant hover:text-primary transition-colors duration-200" href="#">Docs</a>
            </div>
          </div>
          <div className="flex items-center gap-6">
            <div className="hidden md:flex items-center gap-2 text-on-surface-variant">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
              <input type="text" placeholder="Search..." className="bg-transparent border-none outline-none text-sm w-24 text-on-surface-variant placeholder-on-surface-variant focus:w-32 transition-all" />
            </div>
            <button onClick={onEnterDashboard} className="bg-primary text-on-primary font-label-sm text-label-sm uppercase tracking-widest px-6 py-2.5 rounded hover:opacity-90 transition-opacity cursor-pointer">Enter Dashboard</button>
          </div>
        </nav>
        
        {/* Hero Section */}
        <section className="text-center max-w-3xl mx-auto pt-24 pb-32 px-4 reveal-on-scroll">
          <h1 className="font-display-xl text-display-xl text-primary mb-6">The Intelligent AI Proxy for Developers.</h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant mb-10 max-w-2xl mx-auto">BYOK. Zero Markup. 20-25% Verifiable Savings. Integrate in seconds by swapping your SDK base_url.</p>
          <div className="flex flex-col sm:flex-row justify-center gap-4">
            <button onClick={onEnterDashboard} className="bg-primary text-on-primary font-label-sm text-label-sm uppercase tracking-widest px-8 py-4 rounded hover:opacity-90 transition-opacity cursor-pointer">Get Your Virtual Key</button>
            <button className="border border-border-subtle text-primary font-label-sm text-label-sm uppercase tracking-widest px-8 py-4 rounded hover:border-border-active transition-colors">View Docs</button>
          </div>
        </section>
      </div>

      <main className="flex-grow w-full max-w-container-max mx-auto px-gutter pb-section-gap relative">
        <div className="glow-accent top-20 left-20"></div>
        <div className="glow-accent bottom-20 right-20" style={{background: 'radial-gradient(circle, rgba(168,85,247,0.1) 0%, rgba(0,0,0,0) 70%)'}}></div>

        {/* Code Snippet */}
        <section className="mb-section-gap max-w-4xl mx-auto reveal-on-scroll">
          <div className="glass-panel rounded-xl p-8 relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-[var(--color-accent-gradient)]"></div>
            <div className="flex items-center justify-between mb-4">
              <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">Quick Integration</span>
              <button className="text-on-surface-variant hover:text-primary"><Copy size={16} /></button>
            </div>
            <pre className="font-mono text-sm text-primary overflow-x-auto"><code><span className="text-indigo-400">const</span> client = <span className="text-indigo-400">new</span> OpenAI({'{'}{'\n'}
  baseURL: <span className="text-green-400">"https://api.saascheck.software/v1"</span>,{'\n'}
  apiKey: <span className="text-green-400">"sk-sc-dev-..."</span>{'\n'}
{'}'});</code></pre>
          </div>
        </section>

        {/* Value Prop Grid */}
        <section className="mb-section-gap grid grid-cols-1 md:grid-cols-2 gap-8 reveal-on-scroll">
          <div className="bg-surface-card border border-border-subtle p-8 rounded-xl hover:border-border-active transition-colors">
            <Key className="text-primary mb-4" size={32} />
            <h3 className="font-headline-md text-headline-md text-primary mb-2 text-2xl">BYOK Model</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">Use your own keys from Anthropic, OpenAI, and more. Total control over your vendor relationships.</p>
          </div>
          <div className="bg-surface-card border border-border-subtle p-8 rounded-xl hover:border-border-active transition-colors">
            <Wand2 className="text-primary mb-4" size={32} />
            <h3 className="font-headline-md text-headline-md text-primary mb-2 text-2xl">Automatic Optimization</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">Cache-Breakpoint and Diff-Based Context reconstruction built-in to slash redundant token usage.</p>
          </div>
          <div className="bg-surface-card border border-border-subtle p-8 rounded-xl hover:border-border-active transition-colors">
            <Route className="text-primary mb-4" size={32} />
            <h3 className="font-headline-md text-headline-md text-primary mb-2 text-2xl">Model Auto-Routing</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">Smart task classification routes queries to the cheapest model that clears your defined quality floor.</p>
          </div>
          <div className="bg-surface-card border border-border-subtle p-8 rounded-xl hover:border-border-active transition-colors">
            <CheckCircle className="text-primary mb-4" size={32} />
            <h3 className="font-headline-md text-headline-md text-primary mb-2 text-2xl">Verified Savings</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">Real instrumentation proving 20-25% reduction in production token spend with transparent dashboards.</p>
          </div>
        </section>

        {/* Shadow Routing Section */}
        <section className="mb-section-gap reveal-on-scroll">
          <div className="glass-panel rounded-xl p-12 text-center md:text-left flex flex-col md:flex-row items-center gap-12">
            <div className="flex-1">
              <h2 className="font-headline-lg text-headline-lg text-primary mb-4">Shadow Routing</h2>
              <p className="font-body-lg text-body-lg text-on-surface-variant mb-6">See what you'd save without switching. Simulate our proxy optimizations against your live traffic before routing a single real request.</p>
              <button className="border border-border-subtle text-primary font-label-sm text-label-sm uppercase tracking-widest px-6 py-3 rounded hover:border-border-active transition-colors">Start Simulation</button>
            </div>
            <div className="flex-1 w-full bg-surface-container-lowest border border-border-subtle rounded-lg p-6 relative overflow-hidden">
              <div className="absolute inset-0 opacity-20 pointer-events-none" style={{backgroundImage: 'radial-gradient(#404040 1px, transparent 1px)', backgroundSize: '20px 20px'}}></div>
              <div className="flex justify-between items-end mb-4 border-b border-border-subtle pb-2 relative z-10">
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">Current Spend</span>
                <span className="font-headline-md text-primary text-xl">$1,240</span>
              </div>
              <div className="flex justify-between items-end mb-2 relative z-10">
                <span className="font-label-sm text-label-sm" style={{backgroundImage: 'var(--color-accent-gradient)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent'}}>Projected Savings (23%)</span>
                <span className="font-headline-md text-primary text-xl text-green-400">-$285</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <section className="mb-section-gap max-w-4xl mx-auto px-gutter reveal-on-scroll">
        <h2 className="font-headline-lg text-headline-lg text-primary mb-8 text-center">Frequently Asked Questions</h2>
        <div className="grid gap-6">
          <div className="bg-surface-card border border-border-subtle p-6 rounded-xl">
            <h4 className="font-headline-md text-xl text-primary mb-2">What is the guaranteed uptime?</h4>
            <p className="font-body-md text-on-surface-variant">We maintain a 99.99% SLA uptime, backed by globally distributed edge nodes to ensure your AI requests never fail.</p>
          </div>
          <div className="bg-surface-card border border-border-subtle p-6 rounded-xl">
            <h4 className="font-headline-md text-xl text-primary mb-2">How secure is BYOK?</h4>
            <p className="font-body-md text-on-surface-variant">Your keys are encrypted at rest using AES-256 and are only decrypted in memory during the request lifecycle. We never store your raw API keys.</p>
          </div>
          <div className="bg-surface-card border border-border-subtle p-6 rounded-xl">
            <h4 className="font-headline-md text-xl text-primary mb-2">How long does integration take?</h4>
            <p className="font-body-md text-on-surface-variant">Integration typically takes less than 2 minutes. You only need to update the baseURL and apiKey in your existing LLM client configuration.</p>
          </div>
        </div>
      </section>
      <footer className="w-full px-gutter max-w-container-max mx-auto flex flex-col md:flex-row justify-between items-center py-section-gap border-t border-border-subtle dark:border-border-subtle bg-surface-dim dark:bg-surface-dim">
        <span className="font-headline-md text-headline-md text-primary mb-4 md:mb-0 text-xl">SaaSCheck</span>
        <div className="flex gap-6 mb-4 md:mb-0">
          <a className="font-body-md text-body-md text-on-surface-variant hover:text-primary transition-colors" href="#">Documentation</a>
          <a className="font-body-md text-body-md text-on-surface-variant hover:text-primary transition-colors" href="#">Privacy</a>
          <a className="font-body-md text-body-md text-on-surface-variant hover:text-primary transition-colors" href="#">Terms</a>
          <a className="font-body-md text-body-md text-on-surface-variant hover:text-primary transition-colors" href="#">API Status</a>
        </div>
        <div className="flex flex-col gap-2 text-sm text-on-surface-variant">
          <span className="font-label-sm uppercase tracking-widest text-primary">Contact Us</span>
          <p>Technical: <a href="tel:9315665593" className="hover:text-primary transition-colors">9315665593</a></p>
          <p>Non-Technical: <a href="tel:9306610865" className="hover:text-primary transition-colors">9306610865</a></p>
        </div>
        <p className="font-body-md text-body-md text-on-surface-variant dark:text-on-surface-variant text-sm mt-4 md:mt-0">© 2024 SaaSCheck AI. System Status: Operational.</p>
      </footer>
    </div>
  );
}
