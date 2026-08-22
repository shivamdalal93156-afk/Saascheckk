import { useState, useEffect, useMemo } from 'react';
import { jsPDF } from 'jspdf';
import {
  ArrowUpRight,
  TrendingUp,
  Sparkles,
  Loader2,
  DollarSign,
  Cpu,
  CreditCard,
  Users,
  Percent,
  AlertTriangle,
  Layers,
  Zap,
  ChevronDown,
  ChevronUp,
  Repeat,
  FileText,
  Info,
  BookOpen,
  Download,
  Clock
} from 'lucide-react';
import { cachedFetch, invalidateClientCache } from './utils/cache.js';

function formatUsd(n) {
  return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

export default function Dashboard({ token, refreshKey }) {
  const [loading, setLoading] = useState(true);
  const [rollup, setRollup] = useState(null);
  const [teamsSpend, setTeamsSpend] = useState([]);
  const [wasteSummary, setWasteSummary] = useState(null);
  const [weeklyInsights, setWeeklyInsights] = useState(null);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [timeframe, setTimeframe] = useState('week'); // Default view: "This Week" (sweet spot)
  const [error, setError] = useState(null);
  const [hoveredCard, setHoveredCard] = useState(null);

  const isCardActive = (cardId) => {
    if (hoveredCard !== null) {
      return hoveredCard === cardId;
    }
    return cardId === 'total';
  };

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    async function load() {
      // Invalidate client cache on explicit refresh trigger to ensure fresh data
      if (refreshKey) {
        invalidateClientCache();
      }

      setLoading(true);
      setError(null);
      try {
        const [rollupData, teamsData, wasteData, insightsData] = await Promise.all([
          cachedFetch(`/api/dashboard/rollup?timeframe=${timeframe}`, token, refreshKey ? 0 : 60000, (data) => { if (!cancelled) setRollup(data); }),
          cachedFetch('/api/teams/spend-summary', token, refreshKey ? 0 : 60000, (data) => { if (!cancelled) setTeamsSpend(data); }),
          cachedFetch(`/api/organization/waste-summary?timeframe=${timeframe}`, token, refreshKey ? 0 : 60000, (data) => { if (!cancelled) setWasteSummary(data); }),
          cachedFetch('/api/organization/weekly-insights', token, refreshKey ? 0 : 60000, (data) => { if (!cancelled) setWeeklyInsights(data); })
        ]);

        if (!cancelled) {
          setRollup(rollupData);
          setTeamsSpend(teamsData);
          setWasteSummary(wasteData);
          setWeeklyInsights(insightsData);
        }
      } catch (e) {
        if (!cancelled) setError('Could not pull live cost stats from backend.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();

    return () => {
      cancelled = true;
    };
  }, [token, refreshKey, timeframe]);

  // PDF Generation Handler: Daily Before/After Prompt-Comparison Report
  const handleDownloadPDF = async () => {
    try {
      const res = await fetch('/api/organization/daily-digest', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const report = await res.json();
      const incidents = report.incidents || [];

      const doc = new jsPDF();
      const dateStr = report.date || new Date().toISOString().split('T')[0];

      // Document Header
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.setTextColor(20, 184, 166); // Emerald / Teal
      doc.text('SaaSCheck — Daily Prompt-Comparison Report', 14, 20);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(100, 100, 100);
      doc.text(`Date: ${dateStr} | Total Daily Waste: $${Number(report.total_daily_waste_usd || 0).toFixed(4)} | Scope: ${report.recipient_scope || 'founder_aggregate'}`, 14, 27);

      doc.setLineWidth(0.5);
      doc.setDrawColor(220, 220, 220);
      doc.line(14, 31, 196, 31);

      let yPos = 38;

      // Model Auto-Routing & Cost Savings Summary Block
      const rSummary = report.model_routing_summary;
      if (rSummary && rSummary.total_evaluations > 0) {
        doc.setFillColor(240, 249, 255);
        doc.setDrawColor(186, 230, 253);
        doc.roundedRect(14, yPos, 182, 22, 2, 2, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(3, 105, 161);
        doc.text('MODEL AUTO-ROUTING ENGINE TELEMETRY', 18, yPos + 6);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(30, 58, 138);
        doc.text(`Evaluated: ${rSummary.total_evaluations} | Auto-Routed: ${rSummary.total_auto_routed} | Est. Savings: $${Number(rSummary.aggregate_routing_savings_usd || 0).toFixed(4)}`, 18, yPos + 12);

        const escCount = rSummary.cascade_escalations?.count || 0;
        const escCost = Number(rSummary.cascade_escalations?.wasted_cost_usd || 0).toFixed(4);
        const avgScore = Number(rSummary.complexity_metrics?.avg_score || 0).toFixed(2);
        doc.text(`Cascade Escalations: ${escCount} ($${escCost} wasted cheap) | Avg Complexity Score: ${avgScore}/5`, 18, yPos + 17);

        yPos += 28;
      }

      if (incidents.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(10);
        doc.setTextColor(100, 100, 100);
        doc.text('No prompt waste incidents flagged for today. All developer prompt sessions operating efficiently!', 14, yPos);
      } else {
        incidents.forEach((inc, idx) => {
          if (yPos > 230) {
            doc.addPage();
            yPos = 20;
          }

          let cardHeight = 45;
          if (inc.coaching_note) {
            cardHeight = 56;
          }

          // Incident Header Box
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(226, 232, 240);
          doc.roundedRect(14, yPos, 182, cardHeight, 2, 2, 'FD');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(225, 29, 72); // Rose/Red
          doc.text(`INCIDENT #${idx + 1}: ${inc.waste_type.toUpperCase()} ($${inc.waste_cost_usd})`, 18, yPos + 7);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          doc.text(`Developer: ${inc.developer_name} | Project: ${inc.project_name} | Session: ${inc.session_id.slice(0, 12)}...`, 18, yPos + 12);

          // 2-Column Comparison Layout
          // Column 1: What you did (Left)
          doc.setFillColor(254, 242, 242); // Soft red
          doc.setDrawColor(254, 202, 202);
          doc.roundedRect(18, yPos + 16, 86, 24, 1, 1, 'FD');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(185, 28, 28);
          doc.text('WHAT YOU DID (Wasted Sequence)', 22, yPos + 21);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(51, 65, 85);
          const whatDidText = doc.splitTextToSize(inc.what_you_did, 78);
          doc.text(whatDidText.slice(0, 3), 22, yPos + 26);

          // Column 2: What you should have done instead (Right)
          doc.setFillColor(240, 253, 244); // Soft green
          doc.setDrawColor(187, 247, 208);
          doc.roundedRect(106, yPos + 16, 86, 24, 1, 1, 'FD');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(21, 128, 61);
          doc.text('SHOULD HAVE DONE INSTEAD (Optimized)', 110, yPos + 21);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(51, 65, 85);
          const shouldDoneText = doc.splitTextToSize(inc.what_you_should_have_done, 78);
          doc.text(shouldDoneText.slice(0, 3), 110, yPos + 26);

          // Optional Coaching Note
          if (inc.coaching_note) {
            doc.setFillColor(240, 249, 255); // Soft blue
            doc.setDrawColor(186, 230, 253);
            doc.roundedRect(18, yPos + 42, 174, 11, 1, 1, 'FD');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(3, 105, 161);
            doc.text('Skill Coaching Note:', 22, yPos + 48);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7);
            doc.setTextColor(30, 58, 138);
            const coachingText = doc.splitTextToSize(inc.coaching_note, 135);
            doc.text(coachingText[0], 55, yPos + 48);
          }

          yPos += cardHeight + 6;
        });
      }

      // Footer
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text('Generated by SaaSCheck Daily Prompt Comparison Engine — Confidential', 14, 285);

      doc.save(`SaaSCheck_Daily_Prompt_Comparison_${dateStr}.pdf`);
    } catch (err) {
      console.error('Failed to generate PDF:', err);
      alert('Failed to generate PDF digest. Please try again.');
    }
  };

  // Find max team spend for scale calculation
  const maxTeamSpend = useMemo(() => {
    if (!teamsSpend || teamsSpend.length === 0) return 1;
    return Math.max(...teamsSpend.map(t => Number(t.total_spend || 0)), 1);
  }, [teamsSpend]);

  if (loading) {
    return (
      <div className="h-64 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <span className="text-xs text-muted-foreground">Loading workspace analytics...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
        {error}
      </div>
    );
  }

  const totalSpend = rollup?.total_spend || 0;
  const saasSpend = rollup?.saas_spend || 0;
  const apiSpend = rollup?.api_spend || 0;

  return (
    <div className="space-y-6">

      {/* TOP ROW: 3 Primary Stat Boxes (Existing, Unchanged) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

        {/* Stat Box 1: Total Spend (Primary Card) */}
        <div 
          onMouseEnter={() => setHoveredCard('total')}
          onMouseLeave={() => setHoveredCard(null)}
          className={`p-5 rounded-xl transition-all duration-300 hover:scale-[1.01] cursor-pointer group ${
            isCardActive('total') 
              ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30' 
              : 'bg-card text-foreground border border-border shadow-md hover:shadow-xl'
          }`}
        >
          <div className="flex justify-between items-start mb-3">
            <span className={`text-xs font-bold tracking-wider uppercase ${isCardActive('total') ? 'opacity-90' : 'text-muted-foreground'}`}>Total Spend</span>
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-transform duration-300 group-hover:rotate-45 ${
              isCardActive('total') ? 'bg-primary-foreground/20' : 'bg-secondary'
            }`}>
              <DollarSign className={`w-4 h-4 ${isCardActive('total') ? 'text-primary-foreground' : 'text-primary'}`} />
            </div>
          </div>
          <div className="text-3xl font-extrabold tracking-tight mb-2">
            {formatUsd(totalSpend)}
          </div>
          <div className={`flex items-center gap-1.5 text-xs ${isCardActive('total') ? 'opacity-85' : 'text-muted-foreground'}`}>
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Combined SaaS subscriptions + AI API key spend</span>
          </div>
        </div>

        {/* Stat Box 2: SaaS Spend */}
        <div 
          onMouseEnter={() => setHoveredCard('saas')}
          onMouseLeave={() => setHoveredCard(null)}
          className={`p-5 rounded-xl transition-all duration-300 hover:scale-[1.01] cursor-pointer group ${
            isCardActive('saas') 
              ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30' 
              : 'bg-card text-foreground border border-border shadow-md hover:shadow-xl'
          }`}
        >
          <div className="flex justify-between items-start mb-3">
            <span className={`text-xs font-bold tracking-wider uppercase ${isCardActive('saas') ? 'opacity-90' : 'text-muted-foreground'}`}>SaaS Spend</span>
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-transform duration-300 group-hover:rotate-12 ${
              isCardActive('saas') ? 'bg-primary-foreground/20' : 'bg-secondary'
            }`}>
              <CreditCard className={`w-4 h-4 ${isCardActive('saas') ? 'text-primary-foreground' : 'text-primary'}`} />
            </div>
          </div>
          <div className="text-3xl font-extrabold tracking-tight mb-2">
            {formatUsd(saasSpend)}
          </div>
          <div className={`flex items-center gap-1.5 text-xs ${isCardActive('saas') ? 'opacity-85' : 'text-muted-foreground'}`}>
            <span className={`font-semibold ${isCardActive('saas') ? 'text-primary-foreground' : 'text-primary'}`}>Manual Logs:</span>
            <span>Subscription software costs</span>
          </div>
        </div>

        {/* Stat Box 3: API Spend */}
        <div 
          onMouseEnter={() => setHoveredCard('api')}
          onMouseLeave={() => setHoveredCard(null)}
          className={`p-5 rounded-xl transition-all duration-300 hover:scale-[1.01] cursor-pointer group ${
            isCardActive('api') 
              ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30' 
              : 'bg-card text-foreground border border-border shadow-md hover:shadow-xl'
          }`}
        >
          <div className="flex justify-between items-start mb-3">
            <span className={`text-xs font-bold tracking-wider uppercase ${isCardActive('api') ? 'opacity-90' : 'text-muted-foreground'}`}>API Spend</span>
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-transform duration-300 group-hover:rotate-12 ${
              isCardActive('api') ? 'bg-primary-foreground/20' : 'bg-secondary'
            }`}>
              <Cpu className={`w-4 h-4 ${isCardActive('api') ? 'text-primary-foreground' : 'text-primary'}`} />
            </div>
          </div>
          <div className="text-3xl font-extrabold tracking-tight mb-2">
            {formatUsd(apiSpend)}
          </div>
          <div className={`flex items-center gap-1.5 text-xs ${isCardActive('api') ? 'opacity-85' : 'text-muted-foreground'}`}>
            <span className={`font-semibold ${isCardActive('api') ? 'text-primary-foreground' : 'text-emerald-500 dark:text-sky-400'}`}>Proxy Gateway:</span>
            <span>AI model inference token usage</span>
          </div>
        </div>

      </div>

      {/* Timeframe Filter Toggle (Cumulative Ledger Audit Trail preserved) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border rounded-xl p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-primary" />
          <span className="text-xs font-bold text-foreground uppercase tracking-wider">Audit Timeframe</span>
          <span className="text-[11px] text-muted-foreground hidden sm:inline">(Cumulative ledger audit trail preserved)</span>
        </div>
        <div className="inline-flex p-1 bg-secondary/80 border border-border rounded-lg gap-1">
          {[
            { key: 'today', label: 'Today' },
            { key: 'week', label: 'This Week' },
            { key: 'month', label: 'This Month' },
            { key: 'all', label: 'All Time' }
          ].map(t => (
            <button
              key={t.key}
              onClick={() => setTimeframe(t.key)}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                timeframe === t.key
                  ? 'bg-primary text-primary-foreground shadow-sm font-bold'
                  : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECONDARY ROW: Primary Savings & Audit Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

        {/* CARD 1: Model Auto-Routing Savings (Flagship Verified Savings Card) */}
        <div 
          onMouseEnter={() => setHoveredCard('routing')}
          onMouseLeave={() => setHoveredCard(null)}
          className={`p-5 rounded-xl flex flex-col justify-between space-y-3 transition-all duration-200 hover:shadow-md relative ${
            isCardActive('routing')
              ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30 border border-primary'
              : 'bg-card border border-emerald-500/40 dark:border-sky-500/40 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className={`w-4 h-4 ${isCardActive('routing') ? 'text-primary-foreground' : 'text-emerald-500 dark:text-sky-400'}`} />
              <span className={`text-xs font-bold uppercase tracking-wider ${isCardActive('routing') ? 'text-primary-foreground/90' : 'text-muted-foreground'}`}>
                Auto-Routing Savings
              </span>
            </div>
            <div className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
              isCardActive('routing') 
                ? 'bg-primary-foreground/20 border border-primary-foreground/30 text-primary-foreground' 
                : 'bg-emerald-500/10 dark:bg-sky-500/10 border border-emerald-500/30 dark:border-sky-500/30 text-emerald-600 dark:text-sky-400'
            }`}>
              Verified Impact
            </div>
          </div>

          <div>
            {(rollup?.model_routing_summary?.total_evaluations || 0) > 0 ? (
              <>
                <div className={`text-3xl font-black font-mono tracking-tight ${isCardActive('routing') ? 'text-primary-foreground' : 'text-emerald-500 dark:text-sky-400'}`}>
                  {formatUsd(rollup?.model_routing_summary?.aggregate_routing_savings_usd || 0)}
                </div>
                <p className={`text-[11px] mt-1 ${isCardActive('routing') ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                  Aggregate dollar savings achieved by routing simpler prompts to lightweight models.
                </p>
              </>
            ) : (
              <>
                <div className={`text-2xl font-bold tracking-tight ${isCardActive('routing') ? 'text-primary-foreground/90' : 'text-muted-foreground'}`}>
                  Not Yet Used
                </div>
                <p className={`text-[11px] mt-1 ${isCardActive('routing') ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                  No auto-routed requests this period. Proxy inference traffic will evaluate routing automatically.
                </p>
              </>
            )}
          </div>

          {/* Telemetry Detail Grid */}
          <div className={`pt-2 border-t space-y-1.5 ${isCardActive('routing') ? 'border-primary-foreground/30' : 'border-border/60'}`}>
            <div className="flex justify-between items-center text-xs">
              <span className={isCardActive('routing') ? 'text-primary-foreground/80' : 'text-muted-foreground'}>Evaluated Requests</span>
              <span className={`font-mono font-bold ${isCardActive('routing') ? 'text-primary-foreground' : 'text-foreground'}`}>
                {rollup?.model_routing_summary?.total_evaluations || 0}
              </span>
            </div>

            <div className="flex justify-between items-center text-xs">
              <span className={isCardActive('routing') ? 'text-primary-foreground/80' : 'text-muted-foreground'}>Routed vs Passthrough</span>
              <span className={`font-mono font-semibold ${isCardActive('routing') ? 'text-primary-foreground' : 'text-emerald-600 dark:text-emerald-400'}`}>
                {rollup?.model_routing_summary?.total_auto_routed || 0} routed / {rollup?.model_routing_summary?.total_passthrough || 0} pass
              </span>
            </div>

            <div className="flex justify-between items-center text-xs">
              <span className={isCardActive('routing') ? 'text-primary-foreground/80' : 'text-muted-foreground'}>Cascade Escalations</span>
              <span className={`font-mono text-[11px] ${
                (rollup?.model_routing_summary?.cascade_escalations?.count || 0) > 0 
                  ? (isCardActive('routing') ? 'text-amber-200 font-bold' : 'text-amber-600 dark:text-amber-400 font-bold')
                  : (isCardActive('routing') ? 'text-primary-foreground/70' : 'text-muted-foreground')
              }`}>
                {(rollup?.model_routing_summary?.cascade_escalations?.count || 0) > 0 
                  ? `${rollup.model_routing_summary.cascade_escalations.count} (${formatUsd(rollup.model_routing_summary.cascade_escalations.wasted_cost_usd)})` 
                  : '0 escalations'}
              </span>
            </div>
          </div>
        </div>

        {/* CARD 2: Waste Detected (Headline Audit Bucket - Disabled) */}
        {false && (
          <div 
            onMouseEnter={() => setHoveredCard('waste')}
            onMouseLeave={() => setHoveredCard(null)}
            className={`p-5 rounded-xl flex flex-col justify-between space-y-3 transition-all duration-200 hover:shadow-md relative ${
              isCardActive('waste')
                ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30 border border-primary'
                : 'bg-card border border-amber-200/80 shadow-sm'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className={`w-4 h-4 ${isCardActive('waste') ? 'text-primary-foreground' : 'text-amber-600'}`} />
                <span className={`text-xs font-bold uppercase tracking-wider ${isCardActive('waste') ? 'text-primary-foreground/90' : 'text-muted-foreground'}`}>Waste Detected</span>
              </div>
              <div className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                isCardActive('waste') ? 'bg-primary-foreground/20 border border-primary-foreground/30 text-primary-foreground' : 'bg-amber-50 border border-amber-200 text-amber-700'
              }`}>
                Audit-Grade Fact
              </div>
            </div>

            <div>
              <div className={`text-3xl font-black font-mono tracking-tight ${isCardActive('waste') ? 'text-primary-foreground' : 'text-amber-600'}`}>
                {formatUsd(wasteSummary?.waste_detected_usd || 0)}
              </div>
              <p className={`text-[11px] mt-1 ${isCardActive('waste') ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                Direct dollar loss from loops, missed cache hits, and discarded prompt outputs.
              </p>
            </div>

            {/* Interactive Sub-Breakdown Toggle */}
            <div className={`pt-2 border-t ${isCardActive('waste') ? 'border-primary-foreground/30' : 'border-border/60'}`}>
              <button
                onClick={() => setShowBreakdown(!showBreakdown)}
                className={`w-full flex items-center justify-between text-xs font-semibold transition-colors py-1 ${
                  isCardActive('waste') ? 'text-primary-foreground hover:text-primary-foreground/90' : 'text-amber-700 hover:text-amber-800'
                }`}
              >
                <span>Sub-Signal Breakdown ({formatUsd(wasteSummary?.waste_detected_usd || 0)})</span>
                {showBreakdown ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showBreakdown && (
                <div className="mt-2 p-3 rounded-lg bg-amber-50/60 border border-amber-200/60 space-y-2 animate-fade-in">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <Repeat className="w-3 h-3 text-amber-600" /> Loop Repeat Waste
                    </span>
                    <span className="font-mono font-bold text-foreground">
                      {formatUsd(wasteSummary?.waste_breakdown?.loop_waste_usd || 0)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <Sparkles className="w-3 h-3 text-amber-600" /> Missed Cache Savings
                    </span>
                    <span className="font-mono font-bold text-foreground">
                      {formatUsd(wasteSummary?.waste_breakdown?.missed_cache_savings_usd || 0)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <FileText className="w-3 h-3 text-amber-600" /> Discarded Prompt Output
                    </span>
                    <span className="font-mono font-bold text-foreground">
                      {formatUsd(wasteSummary?.waste_breakdown?.discarded_output_usd || 0)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs pt-1 border-t border-amber-200/40">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <Cpu className="w-3 h-3 text-indigo-600" /> Reasoning-Mode Overhead
                    </span>
                    <span className="font-mono font-bold text-foreground">
                      {formatUsd(wasteSummary?.reasoning_mode_overhead_usd || 0)}
                    </span>
                  </div>
                  <div className="text-[10px] text-muted-foreground italic px-1 pt-0.5">
                    Cost delta on extended thinking mode on simple prompts. Flagged for review, not a verdict.
                  </div>
                  <div className="flex justify-between items-center text-xs pt-1 border-t border-amber-200/40">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <Info className="w-3 h-3 text-muted-foreground" /> Unused File Bloat
                    </span>
                    <span className="font-mono text-muted-foreground text-[11px]">
                      $0.00 (Parked)
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* CARD 3: Total Saved (Real Verified Multi-Optimizer Impact) */}
        <div 
          onMouseEnter={() => setHoveredCard('total_saved')}
          onMouseLeave={() => setHoveredCard(null)}
          className={`p-5 rounded-xl flex flex-col justify-between space-y-3 transition-all duration-200 hover:shadow-md ${
            isCardActive('total_saved')
              ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30 border border-primary'
              : 'bg-card border border-emerald-200/80 dark:border-emerald-900/60 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap className={`w-4 h-4 ${isCardActive('total_saved') ? 'text-primary-foreground' : 'text-emerald-600 dark:text-emerald-400'}`} />
              <span className={`text-xs font-bold uppercase tracking-wider ${isCardActive('total_saved') ? 'text-primary-foreground/90' : 'text-muted-foreground'}`}>Total Saved</span>
            </div>
            <div className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
              isCardActive('total_saved') ? 'bg-primary-foreground/20 border border-primary-foreground/30 text-primary-foreground' : 'bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
            }`}>
              Verified Impact
            </div>
          </div>

          <div>
            <div className={`text-3xl font-black font-mono tracking-tight ${isCardActive('total_saved') ? 'text-primary-foreground' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {formatUsd(wasteSummary?.total_saved?.total_saved_usd || 0)}
            </div>
            <p className={`text-[11px] mt-1 ${isCardActive('total_saved') ? 'text-primary-foreground/80' : 'text-muted-foreground font-medium'}`}>
              {(!wasteSummary?.total_saved?.request_count && !(wasteSummary?.total_saved?.total_saved_usd > 0))
                ? '$0.00 · No traffic yet'
                : `${wasteSummary?.total_saved?.total_saved_pct || 0}% of unoptimized spend (${formatUsd(wasteSummary?.total_saved?.baseline_spend_usd || 0)})`}
            </p>
          </div>

          <div className={`p-2.5 rounded-lg text-[11px] flex items-start gap-2 ${
            isCardActive('total_saved') ? 'bg-primary-foreground/10 border border-primary-foreground/20 text-primary-foreground/95' : 'bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-900/40 text-emerald-900 dark:text-emerald-200'
          }`}>
            <Sparkles className={`w-4 h-4 shrink-0 mt-0.5 ${isCardActive('total_saved') ? 'text-primary-foreground/80' : 'text-emerald-600 dark:text-emerald-400'}`} />
            <div className="flex flex-col gap-0.5">
              <span className="font-semibold">Actual measured savings:</span>
              <span className="font-mono text-[10.5px] opacity-90">
                Routing ${Number(wasteSummary?.total_saved?.breakdown?.auto_routing_usd || 0).toFixed(2)} · Caching ${Number(wasteSummary?.total_saved?.breakdown?.cache_breakpoint_usd || 0).toFixed(2)} · Diff ${Number(wasteSummary?.total_saved?.breakdown?.diff_context_usd || 0).toFixed(2)} · Compaction ${Number(wasteSummary?.total_saved?.breakdown?.context_compaction_usd || 0).toFixed(2)}
              </span>
            </div>
          </div>
        </div>

      </div>

      {/* SECONDARY INFORMATIONAL PANEL: Relocated Structural Overhead Detail (Disabled) */}
      {false && (
        <div className="bg-secondary/40 border border-border/70 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4 text-muted-foreground" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-foreground uppercase tracking-wider text-[11px]">Secondary Context: Structural Overhead</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-200/60 dark:bg-slate-800 text-muted-foreground font-semibold">
                  Informational • Excluded from Waste
                </span>
              </div>
              <p className="text-muted-foreground text-[11px] mt-0.5">
                Unavoidable cost of resending conversation context below provider discount thresholds ({formatUsd(wasteSummary?.structural_overhead_usd || 0)} calculated).
              </p>
            </div>
          </div>
          <div className="font-mono font-bold text-foreground text-sm self-start sm:self-center px-3 py-1 bg-background rounded-md border border-border shrink-0">
            {formatUsd(wasteSummary?.structural_overhead_usd || 0)}
          </div>
        </div>
      )}

      {/* TEAM USAGE CHART */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" />
              <span>Team Usage & Spend Breakdown</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">Combined SaaS subscription + API usage costs aggregated per team</p>
          </div>
          <span className="text-xs font-medium px-2.5 py-1 rounded-md bg-secondary text-muted-foreground border border-border">
            {teamsSpend.length} Teams
          </span>
        </div>

        {teamsSpend.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border">
            No team spend data available yet. Provision developer keys or log SaaS subscriptions assigned to teams.
          </div>
        ) : (
          <div className="space-y-4 pt-2">
            {teamsSpend.map((team) => {
              const apiPct = maxTeamSpend > 0 ? (team.api_spend / maxTeamSpend) * 100 : 0;
              const saasPct = maxTeamSpend > 0 ? (team.saas_spend / maxTeamSpend) * 100 : 0;
              const totalPct = Math.min(100, Math.max(8, ((team.total_spend / maxTeamSpend) * 100)));

              return (
                <div key={team.team_id} className="space-y-1.5 p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-all border border-border/50">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-foreground">{team.team_name}</span>
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-emerald-400 font-semibold">API: {formatUsd(team.api_spend)}</span>
                      <span className="text-primary font-semibold">SaaS: {formatUsd(team.saas_spend)}</span>
                      <span className="font-extrabold text-foreground bg-background px-2 py-0.5 rounded border border-border">
                        Total: {formatUsd(team.total_spend)}
                      </span>
                    </div>
                  </div>

                  {/* Visual Progress Bar */}
                  <div className="w-full h-3 bg-secondary rounded-full overflow-hidden flex">
                    {team.api_spend > 0 && (
                      <div
                        className="h-full bg-emerald-500 transition-all duration-500"
                        style={{ width: `${Math.max(4, (team.api_spend / (team.total_spend || 1)) * totalPct)}%` }}
                        title={`API Spend: ${formatUsd(team.api_spend)}`}
                      />
                    )}
                    {team.saas_spend > 0 && (
                      <div
                        className="h-full bg-primary transition-all duration-500"
                        style={{ width: `${Math.max(4, (team.saas_spend / (team.total_spend || 1)) * totalPct)}%` }}
                        title={`SaaS Spend: ${formatUsd(team.saas_spend)}`}
                      />
                    )}
                    {team.total_spend === 0 && (
                      <div className="h-full bg-muted-foreground/20 w-full" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* WEEKLY INSIGHTS & AI DIGEST (SCHEMA-GROUNDED) */}
      {false && (
        <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-bold text-foreground">Weekly Insights & AI Digest</h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-teal-200 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-emerald-600" /> Non-LLM Grounded
              </span>
              {weeklyInsights?.week_start_date && (
                <span className="text-xs text-muted-foreground font-mono">
                  Week of {weeklyInsights.week_start_date}
                </span>
              )}
              <button
                onClick={handleDownloadPDF}
                type="button"
                className="px-2.5 py-1 text-xs font-semibold rounded-md bg-secondary hover:bg-secondary/80 text-foreground border border-border flex items-center gap-1.5 transition ml-2 shadow-xs cursor-pointer"
                title="Export Digest as PDF"
              >
                <Download className="w-3.5 h-3.5 text-primary" />
                Download PDF
              </button>
            </div>
          </div>

          {/* Executive Summary Narrative Callout Block */}
          {weeklyInsights?.narrative_summary && (
            <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-1.5 shadow-2xs">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-500" />
                <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-600 font-mono">
                  Executive Summary Narrative
                </span>
              </div>
              <p className="text-xs text-foreground font-medium leading-relaxed">
                {weeklyInsights.narrative_summary}
              </p>
            </div>
          )}

          {(!weeklyInsights?.grounded_claims_json || weeklyInsights.grounded_claims_json.length === 0) ? (
            <div className="py-8 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border p-4">
              <p className="font-semibold text-foreground mb-1">No AI waste patterns flagged this week.</p>
              <p className="text-muted-foreground">All logged sessions met grounding safety & efficiency thresholds.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {weeklyInsights.grounded_claims_json.map((claim, idx) => (
                <div key={idx} className="p-3.5 rounded-lg bg-secondary/30 border border-border/60 space-y-1.5 hover:bg-secondary/50 transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                      {claim.category_enum}
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-600 font-mono flex items-center gap-1">
                      ✓ {Math.round((claim.grounding_ratio || 1) * 100)}% Verbatim Grounded
                    </span>
                  </div>
                  <p className="text-xs text-foreground font-medium leading-relaxed">
                    {claim.claim}
                  </p>
                  <div className="text-[10px] text-muted-foreground font-mono">
                    Cited Session(s): {Array.isArray(claim.evidence_row_ids) ? claim.evidence_row_ids.join(', ') : claim.evidence_row_ids}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

    </div>
  );
}
