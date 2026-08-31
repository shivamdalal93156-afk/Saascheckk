import React from 'react';
import { 
  Shield, 
  ArrowLeft, 
  Lock, 
  Database, 
  Server, 
  Key, 
  FileText, 
  AlertTriangle, 
  Mail, 
  Info,
  CheckCircle2
} from 'lucide-react';

export default function PrivacyPolicy({ onBack, onEnterDashboard }) {
  return (
    <div className="min-h-screen bg-[#0A0A0A] text-gray-100 p-4 sm:p-8 font-sans selection:bg-indigo-500/30">
      <div className="max-w-4xl mx-auto space-y-8">
        
        {/* Top Navigation Bar */}
        <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-[#262626]">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                onClick={onBack}
                className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-colors cursor-pointer"
                title="Back to Home"
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-xl text-white tracking-tight">SaaSCheck</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  LEGAL & PRIVACY
                </span>
              </div>
              <p className="text-xs text-gray-400">Reverse proxy data handling & privacy commitments</p>
            </div>
          </div>

          {onEnterDashboard && (
            <button
              onClick={onEnterDashboard}
              className="px-4 py-2 rounded-lg bg-white text-black font-semibold text-xs hover:bg-gray-200 transition-colors cursor-pointer shadow-sm ml-auto sm:ml-0"
            >
              Sign In / Dashboard
            </button>
          )}
        </header>

        {/* Beta Status & Last Updated Banner */}
        <div className="p-4 sm:p-5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Info className="text-indigo-400 shrink-0 mt-0.5" size={20} />
            <div className="text-xs text-gray-300 space-y-1">
              <p className="font-bold text-white">Public Beta Privacy Policy</p>
              <p>
                SaaSCheck is currently operating in free public beta. No billing or payment details are collected at this stage. These terms are beta-specific and will be formally revised when commercial subscription billing launches.
              </p>
            </div>
          </div>
          <div className="px-3 py-1 rounded-full bg-black/40 border border-white/10 text-[11px] font-mono text-gray-400 shrink-0">
            Last Updated: August 31, 2026
          </div>
        </div>

        {/* Document Header */}
        <div className="space-y-2">
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
            Privacy Policy
          </h1>
          <p className="text-sm text-gray-400 leading-relaxed">
            This Privacy Policy explains what data SaaSCheck collects, why we collect it, how your upstream API keys and prompt traffic are handled, and how your privacy is protected.
          </p>
        </div>

        {/* Main Privacy Policy Content */}
        <div className="space-y-10 text-sm text-gray-300 leading-relaxed">

          {/* 1. Who We Are */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Shield className="text-indigo-400" size={18} />
              1. Who We Are
            </h2>
            <p>
              SaaSCheck ("we," "us," "our") operates a high-performance, low-latency intelligent reverse proxy for AI developer tools (such as Cursor, Claude Code, OpenCode, and custom software applications), accessible at <code className="text-indigo-300 font-mono text-xs px-1.5 py-0.5 rounded bg-white/5">saascheck.software</code>.
            </p>
            <p>
              SaaSCheck is operated from India and provides unified AI usage analytics, model routing, token cost tracking, and automated caching optimizations for engineering teams.
            </p>
          </section>

          {/* 2. What Data We Collect */}
          <section className="space-y-4 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Database className="text-indigo-400" size={18} />
              2. What Data We Collect
            </h2>

            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <h3 className="font-semibold text-white text-xs uppercase tracking-wider text-indigo-300">
                  A. Account & Workspace Information
                </h3>
                <p className="text-xs text-gray-300">
                  When you register or sign in, we collect your email address, organization/workspace name, team member roles, and account preferences. Because SaaSCheck is currently in free public beta, we do <strong>not</strong> collect payment card numbers, bank accounts, or financial payment details.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <h3 className="font-semibold text-white text-xs uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <Key size={14} />
                  B. Upstream API Credentials (BYOK — Bring Your Own Key)
                </h3>
                <p className="text-xs text-gray-300">
                  You configure your own upstream AI provider credentials (for OpenAI, Anthropic, Google Gemini, DeepSeek, AWS Bedrock, etc.). 
                  These keys are <strong>encrypted at rest using military-grade AES-256 encryption</strong>. Upstream credentials are only decrypted in-memory during active proxy execution to authorize requests directly with your provider and are never shared or used for any other purpose.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <h3 className="font-semibold text-white text-xs uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <FileText size={14} />
                  C. Prompt and Completion Content Logging
                </h3>
                <p className="text-xs text-gray-300">
                  To provide full visibility in your API usage dashboard, compute exact per-turn token spend, and power optimization features (loop detection, context compaction, and savings telemetry), SaaSCheck logs the prompt payload text and completion responses received from upstream providers.
                </p>
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200/90 space-y-1 mt-2">
                  <p className="font-semibold text-amber-300">Automated Secret Redaction:</p>
                  <p>
                    Before persisting prompt records to the database, SaaSCheck applies automated pattern-matching filters to redact API keys, bearer tokens, passwords, and database connection URIs.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <h3 className="font-semibold text-white text-xs uppercase tracking-wider text-blue-300">
                  D. Response Caching Data
                </h3>
                <p className="text-xs text-gray-300">
                  When response caching optimizations are enabled for your workspace, matched request/response pairs may be stored temporarily (24-hour TTL) to serve repeated or semantically identical queries and reduce token costs.
                </p>
              </div>
            </div>
          </section>

          {/* 3. Subprocessors */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Server className="text-indigo-400" size={18} />
              3. Third-Party Infrastructure Subprocessors
            </h2>
            <p>We rely on trusted enterprise infrastructure subprocessors to provide our services:</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="p-3 rounded-lg bg-black/40 border border-white/5 text-xs space-y-1">
                <span className="font-bold text-white">Supabase</span>
                <p className="text-gray-400">PostgreSQL database hosting, row-level security (RLS), and authentication.</p>
              </div>
              <div className="p-3 rounded-lg bg-black/40 border border-white/5 text-xs space-y-1">
                <span className="font-bold text-white">Render & Vercel</span>
                <p className="text-gray-400">Secure backend reverse proxy execution and web client hosting.</p>
              </div>
              <div className="p-3 rounded-lg bg-black/40 border border-white/5 text-xs space-y-1">
                <span className="font-bold text-white">Google Gemini</span>
                <p className="text-gray-400">Background semantic analysis and embedding calculation for cache matching.</p>
              </div>
              <div className="p-3 rounded-lg bg-black/40 border border-white/5 text-xs space-y-1">
                <span className="font-bold text-white">Resend</span>
                <p className="text-gray-400">Transactional email delivery for workspace alerts and notifications.</p>
              </div>
            </div>
          </section>

          {/* 4. Upstream AI Providers */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Lock className="text-indigo-400" size={18} />
              4. Upstream Provider Terms & Governance
            </h2>
            <p>
              When SaaSCheck proxies your requests to third-party AI model providers (such as Anthropic, OpenAI, Google, DeepSeek, or AWS Bedrock), your data is transmitted to that provider under your own account credentials.
            </p>
            <p>
              Each upstream provider's respective privacy policy and terms of service govern your data once it reaches their API endpoints. SaaSCheck does not sell, train on, or monetize your prompt content.
            </p>
          </section>

          {/* 5. Data Retention & Cascade Deletion */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Database className="text-indigo-400" size={18} />
              5. Data Retention & Account Deletion
            </h2>
            <ul className="space-y-2 text-xs text-gray-300 list-disc list-inside">
              <li><strong>Account & Org Data:</strong> Retained for the lifetime of your active workspace.</li>
              <li><strong>Prompt & Completion Logs:</strong> Retained during the public beta to populate your analytics history. When an organization or account is deleted, all associated prompt logs and API keys are <strong>automatically cascade-deleted</strong> from the database.</li>
              <li><strong>Cached Response Data:</strong> Automatically expires and is cleared after 24 hours.</li>
            </ul>
          </section>

          {/* 6. Security Standards */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Lock className="text-emerald-400" size={18} />
              6. Security Standards
            </h2>
            <p>
              We implement industry-standard safeguards to protect your technical assets:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="flex items-center gap-2 p-3 rounded-lg bg-black/40 border border-white/5">
                <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                <span>AES-256 Encryption at rest for API keys</span>
              </div>
              <div className="flex items-center gap-2 p-3 rounded-lg bg-black/40 border border-white/5">
                <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                <span>TLS 1.2+ encryption for all data in transit</span>
              </div>
              <div className="flex items-center gap-2 p-3 rounded-lg bg-black/40 border border-white/5">
                <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                <span>PostgreSQL Row-Level Security (RLS) isolation</span>
              </div>
              <div className="flex items-center gap-2 p-3 rounded-lg bg-black/40 border border-white/5">
                <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                <span>Zero model training on customer prompts</span>
              </div>
            </div>
          </section>

          {/* 7. Contact Us */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Mail className="text-indigo-400" size={18} />
              7. Contact & Privacy Inquiries
            </h2>
            <p className="text-xs text-gray-300">
              For any questions regarding this Privacy Policy, data deletion requests, or technical security inquiries, please contact our engineering team:
            </p>
            <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-2 text-xs">
              <div className="flex items-center gap-2 text-white">
                <span className="text-gray-400">Email:</span>
                <a href="mailto:support@saascheck.software" className="text-indigo-400 hover:underline font-mono">
                  support@saascheck.software
                </a>
              </div>
              <div className="flex items-center gap-2 text-white">
                <span className="text-gray-400">Phone Support (India):</span>
                <span className="font-mono text-gray-300">+91 9315665593 / +91 9306610865</span>
              </div>
              <div className="flex items-center gap-2 text-white">
                <span className="text-gray-400">Location:</span>
                <span className="text-gray-300">Haryana, India</span>
              </div>
            </div>
          </section>

        </div>

        {/* Footer Note */}
        <footer className="pt-8 border-t border-[#262626] text-center text-xs text-gray-500">
          <p>© 2026 SaaSCheck AI. All rights reserved. Operating under the laws of India.</p>
        </footer>

      </div>
    </div>
  );
}
