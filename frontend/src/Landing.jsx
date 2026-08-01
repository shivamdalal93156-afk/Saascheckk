import React, { useState } from 'react';
import { ChevronUp, X, LogIn } from 'lucide-react';
import './landing.css';

export default function Landing({ onEnterDashboard }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeModal, setActiveModal] = useState(null); // 'terms' | 'about' | 'contact'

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

      {/* FOOTER */}
      <footer className="landing-footer">
        <div className="landing-footer-container">
          
          <div className="landing-footer-brand">
            <a href="#" className="landing-logo">
              SaaSCheck<sup>®</sup>
            </a>
            <p className="landing-footer-tagline">
              Real-time cost governance on demand. Uncover LLM cost loops, manage API quotas, and monitor cloud billing on your own timeline.
            </p>
          </div>

          <div className="landing-footer-grid">
            <div className="landing-footer-col">
              <h4>Platform</h4>
              <a href="#features">Projects</a>
              <a href="#plans">Plans</a>
              <a href="#team">Team</a>
              <a href="#faqs">FAQs</a>
            </div>

            <div className="landing-footer-col">
              <h4>Company</h4>
              <button onClick={() => setActiveModal('about')} className="landing-footer-btn-link">About Us</button>
              <button onClick={() => setActiveModal('contact')} className="landing-footer-btn-link">Contact Us</button>
            </div>

            <div className="landing-footer-col">
              <h4>Legal</h4>
              <button onClick={() => setActiveModal('terms')} className="landing-footer-btn-link">Terms & Conditions</button>
            </div>

            <div className="landing-footer-col">
              <h4>Contact</h4>
              <p className="contact-item">Phone: <a href="tel:9306610865">+91 93066 10865</a></p>
              <p className="contact-item">Phone: <a href="tel:9315665593">+91 93156 65593</a></p>
              <p className="contact-item">Email: <a href="mailto:info@saascheck.com">info@saascheck.com</a></p>
            </div>
          </div>

        </div>

        <div className="landing-footer-bottom">
          <div className="landing-footer-bottom-container">
            <p>© 2026 SaaSCheck. All rights reserved.</p>
            <div className="landing-footer-socials">
              <a href="https://www.linkedin.com/company/saascheck/" target="_blank" rel="noopener noreferrer" className="social-link" title="LinkedIn">
                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
                </svg>
              </a>
              <a href="https://instagram.com/saascheck" target="_blank" rel="noopener noreferrer" className="social-link" title="Instagram">
                <svg className="w-5 h-5 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                  <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                  <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                </svg>
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Modal Overlays */}
      {activeModal && (
        <div className="landing-modal-overlay" onClick={() => setActiveModal(null)}>
          <div className="landing-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="landing-modal-header">
              <h3>
                {activeModal === 'terms' && 'Terms & Conditions'}
                {activeModal === 'about' && 'About SaaSCheck'}
                {activeModal === 'contact' && 'Contact Us'}
              </h3>
              <button className="landing-modal-close" onClick={() => setActiveModal(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="landing-modal-body">
              {activeModal === 'terms' && (
                <div className="terms-content">
                  <p className="terms-update">Last Updated: August 1, 2026</p>
                  
                  <h4>1. Agreement to Terms</h4>
                  <p>By accessing or using SaaSCheck, you agree to be bound by these Terms and Conditions. If you disagree with any part of the terms, you may not access our services.</p>

                  <h4>2. Pass-Through Proxy & Billing Liability</h4>
                  <p>SaaSCheck provides a pass-through proxy layer for tracking and optimizing your LLM usage. We are NOT responsible for billing charges, overages, or disputes between you and your upstream API providers (e.g., OpenAI, Anthropic, Vercel, Datadog). You remain solely responsible for paying all fees incurred directly with those providers.</p>

                  <h4>3. Loop Detection & Limits</h4>
                  <p>While our systems include features for automatically flagging or halting potential runaway cost loops, SaaSCheck does not guarantee 100% loop prevention. It is your responsibility to set hard limits, quotas, and alerts directly on your provider developer accounts to prevent excessive costs.</p>

                  <h4>4. Security & API Keys</h4>
                  <p>You must securely store and manage access to your developer proxy keys and virtual keys. SaaSCheck encrypts your stored upstream credentials, but we are not liable for security breaches, leakages, or unauthorized access resulting from client-side credentials exposure or weak secrets management.</p>

                  <h4>5. Data Collection & Privacy</h4>
                  <p>We log request metadata (token counts, prompt size, durations, cost rates, error rates) to power your cost governance dashboard. SaaSCheck does not store raw prompt inputs or outputs unless you explicitly toggle full-payload request logging. All processed logs are subject to standard enterprise data retention policies.</p>

                  <h4>6. Service Availability & Warranties</h4>
                  <p>Our cost control engine is provided on an "as-is" and "as-available" basis without warranty of any kind. We reserve the right to limit proxy traffic, enforce rate limits, or suspend accounts violating fair-use policies.</p>
                </div>
              )}

              {activeModal === 'about' && (
                <div className="about-content">
                  <p className="serif-italic" style={{ fontSize: '20px', lineHeight: '1.4', margin: '0 0 16px 0', color: 'var(--text)' }}>
                    "Empowering engineering and finance teams with instant, real-time cost governance."
                  </p>
                  <p>SaaSCheck was built to solve the transparency problem in modern AI and cloud setups. As development teams rapidly integrate multiple LLM providers and cloud platforms, managing API keys, preventing runaway cost loops, and attributing token expenditure becomes complex and error-prone.</p>
                  <p>We provide a next-generation developer proxy layer that fits seamlessly into your tech stack. With SaaSCheck, you can generate virtual proxy keys, set team-level and member-level budget caps, and monitor every single prompt request in real time.</p>
                  <p>Our goal is to give startups and enterprise engineering teams total peace of mind: build fast, deploy confidently, and control costs automatically.</p>
                </div>
              )}

              {activeModal === 'contact' && (
                <div className="contact-modal-content">
                  <div className="contact-info-grid">
                    <div className="contact-info-card">
                      <span className="contact-label">Call Support (General & Billing)</span>
                      <span className="contact-value"><a href="tel:9306610865">+91 93066 10865</a></span>
                    </div>
                    <div className="contact-info-card">
                      <span className="contact-label">Technical Escalations</span>
                      <span className="contact-value"><a href="tel:9315665593">+91 93156 65593</a></span>
                    </div>
                  </div>

                  <div className="contact-divider" />

                  <h4>Send us a message</h4>
                  <p className="contact-form-desc">Have a question or custom feature request? Fill out the form below and our team will get back to you within 24 hours.</p>
                  
                  <form onSubmit={(e) => { e.preventDefault(); alert("Thank you for your message! We will get in touch soon."); setActiveModal(null); }} className="contact-form">
                    <div className="form-group">
                      <label>Email Address</label>
                      <input type="email" required placeholder="name@company.com" className="form-input" />
                    </div>
                    <div className="form-group">
                      <label>Message</label>
                      <textarea required placeholder="How can we help you?" className="form-textarea" rows={3}></textarea>
                    </div>
                    <button type="submit" className="contact-submit-btn">Send Message</button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
