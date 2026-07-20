import React, { useState } from 'react';
import { ChevronUp, X, LogIn } from 'lucide-react';
import './landing.css';

export default function Landing({ onEnterDashboard }) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Curved lines helper
  const lineIndices = Array.from({ length: 20 }, (_, i) => i);

  // Ticker items
  const tickerItems = [
    "LLM Cost Governance",
    "Loop Resolution",
    "Real-Time Proxy",
    "Token Optimization",
    "Cloud Billing Analytics"
  ];
  const duplicatedTicker = [...tickerItems, ...tickerItems, ...tickerItems, ...tickerItems];

  // Company logos for trusted section
  const companyLogos = [
    { name: 'Airbnb', className: 'logo-airbnb' },
    { name: 'Shopify', className: 'logo-shopify' },
    { name: 'Notion', className: 'logo-notion' },
    { name: 'Linear', className: 'logo-linear' },
    { name: 'Webflow', className: 'logo-webflow' },
    { name: 'Figma', className: 'logo-figma' },
    { name: 'Slack', className: 'logo-slack' },
    { name: 'Stripe', className: 'logo-stripe' },
    { name: 'Vercel', className: 'logo-vercel' },
    { name: 'Framer', className: 'logo-framer' }
  ];
  const duplicatedLogos = [...companyLogos, ...companyLogos, ...companyLogos];

  return (
    <div className="landing-wrapper">
      
      {/* fixed top Navbar */}
      <nav className="landing-nav">
        <div className="landing-nav-container">
          <a href="#" className="landing-logo">
            SaaSCheck<sup>®</sup>
          </a>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button 
              className="landing-menu-btn" 
              style={{ backgroundColor: 'transparent', color: 'var(--text)', border: '1px solid var(--border-soft)' }}
              onClick={onEnterDashboard}
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In</span>
            </button>
            <button className="landing-menu-btn" onClick={() => setDrawerOpen(true)}>
              <span>Menu</span>
              <ChevronUp className="w-4 h-4" />
            </button>
          </div>
        </div>
      </nav>

      {/* Full-screen Drawer Overlay */}
      <div className={`landing-drawer ${drawerOpen ? 'active' : ''}`}>
        <div className="landing-drawer-header">
          <a href="#" className="landing-logo">
            SaaSCheck<sup>®</sup>
          </a>
          <button 
            className="landing-menu-btn" 
            onClick={() => setDrawerOpen(false)}
            style={{ backgroundColor: 'transparent', color: 'var(--text)', border: '1px solid var(--border-soft)' }}
          >
            <span>Close</span>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="landing-drawer-links">
          <a href="#features" className="landing-drawer-link" onClick={() => setDrawerOpen(false)}>Projects</a>
          <a href="#plans" className="landing-drawer-link" onClick={() => setDrawerOpen(false)}>Plans</a>
          <a href="#team" className="landing-drawer-link" onClick={() => setDrawerOpen(false)}>Team</a>
          <a href="#faqs" className="landing-drawer-link" onClick={() => setDrawerOpen(false)}>FAQs</a>
          <a href="#contact" className="landing-drawer-link" onClick={() => setDrawerOpen(false)}>Get in Touch</a>
        </div>

        <div className="landing-drawer-footer">
          <p>© 2026 SaaSCheck Corp. All rights reserved.</p>
          <p>Real-Time Cost Control</p>
        </div>
      </div>



      {/* Hero Section */}
      <section className="landing-hero">
        
        {/* Animated Curved Lines on Left */}
        <div className="line-container-left">
          {lineIndices.map((i) => (
            <div 
              key={`left-${i}`}
              className="curved-line"
              style={{
                width: `${60 + i * 10}px`,
                animationDelay: `${i * 0.25}s`,
              }}
            />
          ))}
        </div>

        {/* Animated Curved Lines on Right */}
        <div className="line-container-right">
          {lineIndices.map((i) => (
            <div 
              key={`right-${i}`}
              className="curved-line"
              style={{
                width: `${60 + i * 10}px`,
                animationDelay: `${i * 0.25}s`,
              }}
            />
          ))}
        </div>

        {/* Animated Horizontal lines for mobile viewports */}
        <div className="line-container-top">
          {lineIndices.map((i) => (
            <div 
              key={`top-${i}`}
              className="horizontal-line"
              style={{
                height: `${40 + i * 10}px`,
                animationDelay: `${i * 0.25}s`,
              }}
            />
          ))}
        </div>

        <div className="landing-hero-content">
          
          {/* Horizontal Scrolling Ticker */}
          <div className="ticker-wrapper">
            <div className="ticker-track">
              {duplicatedTicker.map((item, idx) => (
                <span key={idx} className="ticker-item">{item}</span>
              ))}
            </div>
          </div>

          {/* Heading Title */}
          <h1 className="landing-hero-title">
            Real-time cost governance <span className="serif-italic">saascheck</span><sup>®</sup> on demand.
          </h1>

          {/* Subtitle */}
          <p className="landing-hero-subtitle">
            A flexible cost optimization engine for engineering, finance, and product teams who want LLM & cloud waste resolved on their timeline.
          </p>

          {/* CTA Row */}
          <div className="landing-cta-row">
            <button 
              onClick={onEnterDashboard}
              className="landing-primary-btn"
            >
              Enter Dashboard
            </button>
          </div>

        </div>

        {/* Bottom Progressive Blur overlay */}
        <div className="landing-progressive-blur" />
      </section>

      {/* Trusted By Section */}
      <section className="landing-trusted">
        <div className="landing-trusted-container">
          <div className="landing-trusted-label">
            Partnered with top-tier companies globally
          </div>
          
          <div className="landing-trusted-marquee">
            <div className="landing-trusted-track">
              {duplicatedLogos.map((logo, idx) => (
                <span key={idx} className={`logo-item ${logo.className}`}>
                  {logo.name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

    </div>
  );
}
