import React from 'react';
import { 
  FileText, 
  ArrowLeft, 
  ShieldCheck, 
  AlertCircle, 
  CreditCard, 
  Zap, 
  RefreshCw, 
  Scale, 
  Mail, 
  Info,
  CheckCircle2
} from 'lucide-react';

export default function TermsOfService({ onBack, onEnterDashboard }) {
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
                  LEGAL & TERMS
                </span>
              </div>
              <p className="text-xs text-gray-400">Reverse proxy service terms of use & beta agreement</p>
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
              <p className="font-bold text-white">Public Beta Agreement</p>
              <p>
                SaaSCheck is currently in free public beta. Use of the service is provided free of charge with zero payment credentials required. These terms will be revised prior to the launch of commercial subscription tiers.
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
            Terms of Service
          </h1>
          <p className="text-sm text-gray-400 leading-relaxed">
            Please read these Terms of Service ("Terms") carefully before using the SaaSCheck reverse proxy service at saascheck.software.
          </p>
        </div>

        {/* Main Terms Content */}
        <div className="space-y-10 text-sm text-gray-300 leading-relaxed">

          {/* 1. What SaaSCheck Is */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Zap className="text-indigo-400" size={18} />
              1. The SaaSCheck Service
            </h2>
            <p>
              SaaSCheck is an intelligent reverse proxy platform that forwards API requests from your AI developer tools (such as Cursor, Claude Code, OpenCode, and custom software) to third-party AI providers (OpenAI, Anthropic, Google Gemini, DeepSeek, etc.) using API keys that you supply ("Bring Your Own Key" / BYOK).
            </p>
            <p>
              <strong>Zero Token Markup:</strong> SaaSCheck does not mark up upstream provider token fees. You maintain your own direct billing relationship with your AI providers, and SaaSCheck facilitates routing, observability, and token caching.
            </p>
          </section>

          {/* 2. Free Public Beta & Billing Reality */}
          <section className="space-y-4 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <CreditCard className="text-emerald-400" size={18} />
              2. Free Beta Status & Payment Terms
            </h2>
            <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-2">
              <div className="flex items-center gap-2 text-emerald-400 font-semibold text-xs uppercase tracking-wider">
                <CheckCircle2 size={15} />
                <span>100% Free Public Beta — No Billing Information Collected</span>
              </div>
              <p className="text-xs text-gray-300">
                SaaSCheck is currently offered free of charge. We do <strong>not</strong> collect credit card details, bank account information, or subscription payments at this time.
              </p>
              <p className="text-xs text-gray-300">
                <strong>Future Commercial Tiers:</strong> In the future, SaaSCheck plans to introduce subscription/seat-based pricing tiers for engineering teams. Any transition to paid tiers will be announced with advance written notice, and an updated version of these Terms including specific billing, renewal, and cancellation terms will be published prior to payment collection.
              </p>
            </div>
          </section>

          {/* 3. Your Responsibilities */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <ShieldCheck className="text-indigo-400" size={18} />
              3. User Responsibilities & Conduct
            </h2>
            <ul className="space-y-2 text-xs text-gray-300 list-disc list-inside">
              <li>
                <strong>Key Validity & Authorization:</strong> You are solely responsible for ensuring you possess legal authorization to use all upstream API keys configured in your SaaSCheck workspace.
              </li>
              <li>
                <strong>Provider Terms Compliance:</strong> You agree not to use SaaSCheck to violate the Acceptable Use Policies or Terms of Service of any upstream AI provider (e.g., Anthropic, OpenAI, Google).
              </li>
              <li>
                <strong>Security of Virtual Keys:</strong> You are responsible for safeguarding the virtual proxy developer keys (<code className="font-mono text-indigo-300">sk-sc-dev-...</code>) issued by SaaSCheck to your team.
              </li>
            </ul>
          </section>

          {/* 4. Optimizations & Content Pass-Through */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <RefreshCw className="text-indigo-400" size={18} />
              4. Optimizations and Service Guarantees
            </h2>
            <p className="text-xs text-gray-300">
              SaaSCheck forwards your requests and returns model responses faithfully. When you choose to enable specific cost-optimization features (such as Prompt Caching, Context Compaction, Diff Reconstruction, or Model Routing), SaaSCheck applies the requested processing algorithms to minimize token volume and cost.
            </p>
            <p className="text-xs text-gray-300">
              <strong>Best-Effort Availability:</strong> During the free public beta, the service is provided on an "as-is" and "as-available" basis without formal enterprise uptime or latency service level agreements (SLAs).
            </p>
          </section>

          {/* 5. Termination & Data Deletion */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Scale className="text-indigo-400" size={18} />
              5. Termination
            </h2>
            <p className="text-xs text-gray-300">
              You may terminate your account and stop using SaaSCheck at any time. Upon workspace deletion, all associated API keys, routes, and prompt logs are automatically cascade-deleted from our database.
            </p>
            <p className="text-xs text-gray-300">
              We reserve the right to suspend or terminate access to any user who engages in abusive traffic patterns, automated denial-of-service attempts, or illegal activity.
            </p>
          </section>

          {/* 6. Limitation of Liability */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <AlertCircle className="text-amber-400" size={18} />
              6. Limitation of Liability
            </h2>
            <p className="text-xs text-gray-300">
              To the maximum extent permitted by applicable law, SaaSCheck, its founders, and contributors shall not be liable for any indirect, incidental, special, consequential, or punitive damages, or any loss of profits, data, or business opportunities arising out of or related to your use of or inability to use the service.
            </p>
          </section>

          {/* 7. Governing Law & Contact */}
          <section className="space-y-3 bg-[#121212] border border-[#262626] rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Mail className="text-indigo-400" size={18} />
              7. Governing Law & Contact
            </h2>
            <p className="text-xs text-gray-300">
              These Terms shall be governed by and construed in accordance with the laws of India. Any disputes arising under or in connection with these Terms shall be subject to the exclusive jurisdiction of the competent courts in India.
            </p>
            <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-2 text-xs mt-2">
              <div className="flex items-center gap-2 text-white">
                <span className="text-gray-400">Inquiries:</span>
                <a href="mailto:support@saascheck.software" className="text-indigo-400 hover:underline font-mono">
                  support@saascheck.software
                </a>
              </div>
              <div className="flex items-center gap-2 text-white">
                <span className="text-gray-400">Phone Support (India):</span>
                <span className="font-mono text-gray-300">+91 9315665593 / +91 9306610865</span>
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
