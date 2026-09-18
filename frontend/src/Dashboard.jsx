import { useState, useEffect, useMemo } from 'react';
import { jsPDF } from 'jspdf';
import {
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  Minus,
  Sparkles,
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
  Clock,
  Server
} from 'lucide-react';
import { cachedFetch, getCachedData, invalidateClientCache } from './utils/cache.js';

function formatUsd(n) {
  return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

export default function Dashboard({ token, refreshKey }) {
  const [timeframe, setTimeframe] = useState('week'); // Default view: "This Week" (sweet spot)
  const rollupUrl = `/api/dashboard/rollup?timeframe=${timeframe}`;
  const teamsUrl = '/api/teams/spend-summary';
  const insightsUrl = '/api/organization/weekly-insights';

  const [rollup, setRollup] = useState(() => getCachedData(rollupUrl));
  const [teamsSpend, setTeamsSpend] = useState(() => getCachedData(teamsUrl) || []);
  const [weeklyInsights, setWeeklyInsights] = useState(() => getCachedData(insightsUrl));

  const [loadingRollup, setLoadingRollup] = useState(() => !getCachedData(rollupUrl));
  const [loadingTeams, setLoadingTeams] = useState(() => !getCachedData(teamsUrl));
  const [loadingInsights, setLoadingInsights] = useState(() => !getCachedData(insightsUrl));

  const [wasteSummary, setWasteSummary] = useState(null);
  const [showRoutingDetails, setShowRoutingDetails] = useState(false);
  const [isTeamUsageExpanded, setIsTeamUsageExpanded] = useState(true);
  const [error, setError] = useState(null);
  const [hoveredCard, setHoveredCard] = useState(null);

  const isCardActive = (cardId) => {
    return hoveredCard === cardId;
  };

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    // Invalidate client cache on explicit refresh trigger to ensure fresh data
    if (refreshKey) {
      invalidateClientCache();
    }

    setError(null);

    async function fetchRollup() {
      const cached = getCachedData(rollupUrl);
      if (!cached || refreshKey) setLoadingRollup(true);
      try {
        const data = await cachedFetch(
          rollupUrl,
          token,
          refreshKey ? 0 : 60000,
          (fresh) => { if (!cancelled) setRollup(fresh); }
        );
        if (!cancelled) setRollup(data);
      } catch (e) {
        if (!cancelled) setError('Could not pull live cost stats from backend.');
      } finally {
        if (!cancelled) setLoadingRollup(false);
      }
    }

    async function fetchTeams() {
      const cached = getCachedData(teamsUrl);
      if (!cached || refreshKey) setLoadingTeams(true);
      try {
        const data = await cachedFetch(
          teamsUrl,
          token,
          refreshKey ? 0 : 60000,
          (fresh) => { if (!cancelled) setTeamsSpend(fresh || []); }
        );
        if (!cancelled) setTeamsSpend(data || []);
      } catch (e) {
        // non-blocking
      } finally {
        if (!cancelled) setLoadingTeams(false);
      }
    }

    async function fetchInsights() {
      const cached = getCachedData(insightsUrl);
      if (!cached || refreshKey) setLoadingInsights(true);
      try {
        const data = await cachedFetch(
          insightsUrl,
          token,
          refreshKey ? 0 : 60000,
          (fresh) => { if (!cancelled) setWeeklyInsights(fresh); }
        );
        if (!cancelled) setWeeklyInsights(data);
      } catch (e) {
        // non-blocking
      } finally {
        if (!cancelled) setLoadingInsights(false);
      }
    }

    fetchRollup();
    fetchTeams();
    fetchInsights();

    return () => {
      cancelled = true;
    };
  }, [token, refreshKey, timeframe, rollupUrl]);

  // PDF Generation Handler: Weekly Spend Summary Report
  const handleDownloadPDF = async () => {
    try {
      const res = await fetch('/api/organization/daily-digest', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const report = await res.json();
      const spend = report.spend_breakdown || {};
      const providers = spend.providers || [];
      const rSummary = report.model_routing_summary;

      const doc = new jsPDF();
      const weekDate = report.week_start_date || new Date().toISOString().split('T')[0];

      // Document Header
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.setTextColor(20, 184, 166); // Emerald / Teal
      doc.text('SaaSCheck — Weekly Spend Summary', 14, 20);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(100, 100, 100);

      const totalSpendStr = formatUsd(spend.total_spend_usd || 0);
      const totalReqsStr = (spend.total_requests || 0).toLocaleString();
      let trendStr = '0% WoW';
      if (spend.wow_trend === 'increase') trendStr = `+${spend.wow_change_pct}% WoW (Increased)`;
      else if (spend.wow_trend === 'decrease') trendStr = `${spend.wow_change_pct}% WoW (Decreased)`;
      else if (spend.wow_trend === 'new') trendStr = 'New Activity';
      else if (spend.wow_trend === 'steady') trendStr = `Steady (${spend.wow_change_pct > 0 ? '+' : ''}${spend.wow_change_pct}% WoW)`;
      else if (spend.wow_trend === 'zero') trendStr = '$0.00 (Zero Traffic)';

      doc.text(`Week of: ${weekDate}  |  Total Spend: ${totalSpendStr}  |  Total Requests: ${totalReqsStr}  |  Trend: ${trendStr}`, 14, 27);

      doc.setLineWidth(0.5);
      doc.setDrawColor(220, 220, 220);
      doc.line(14, 31, 196, 31);

      let yPos = 38;

      // Model Auto-Routing & Cost Savings Summary Block (if active)
      if (rSummary && rSummary.total_evaluations > 0) {
        doc.setFillColor(240, 249, 255);
        doc.setDrawColor(186, 230, 253);
        doc.roundedRect(14, yPos, 182, 20, 2, 2, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(3, 105, 161);
        doc.text('MODEL AUTO-ROUTING ENGINE TELEMETRY', 18, yPos + 6);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(30, 58, 138);
        const savingsStr = formatUsd(rSummary.aggregate_routing_savings_usd || 0);
        doc.text(`Evaluated: ${rSummary.total_evaluations} reqs  |  Auto-Routed: ${rSummary.total_auto_routed}  |  Est. Savings: ${savingsStr}  |  Passthrough: ${rSummary.total_passthrough || 0}`, 18, yPos + 13);

        yPos += 26;
      }

      // Executive Summary Narrative Box
      if (report.narrative_summary) {
        doc.setFillColor(240, 253, 244); // Soft emerald/green
        doc.setDrawColor(187, 247, 208);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(21, 128, 61);

        const narrativeLines = doc.splitTextToSize(report.narrative_summary, 172);
        const boxHeight = Math.max(18, narrativeLines.length * 4.5 + 10);

        doc.roundedRect(14, yPos, 182, boxHeight, 2, 2, 'FD');
        doc.text('EXECUTIVE SUMMARY NARRATIVE', 18, yPos + 6);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(51, 65, 85);
        doc.text(narrativeLines, 18, yPos + 12);

        yPos += boxHeight + 8;
      }

      // Spend Breakdown Section Header
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42); // Slate 900
      doc.text('Weekly Spend Breakdown by Provider & Model', 14, yPos);
      yPos += 6;

      if (providers.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text('No API model spend recorded for this week.', 14, yPos + 4);
      } else {
        const totalWeekSpend = spend.total_spend_usd || 1;

        providers.forEach((pGroup) => {
          if (yPos > 240) {
            doc.addPage();
            yPos = 20;
          }

          const providerShare = Math.round(((pGroup.total_spend_usd || 0) / (totalWeekSpend || 1)) * 100);
          const models = pGroup.models || [];
          const groupHeight = 14 + (models.length * 8) + 4;

          // Provider Group Box
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(226, 232, 240);
          doc.roundedRect(14, yPos, 182, groupHeight, 2, 2, 'FD');

          // Provider Header Row
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(15, 23, 42);
          doc.text(pGroup.provider.toUpperCase(), 18, yPos + 7);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          doc.text(`(${pGroup.total_requests || 0} reqs)`, 55, yPos + 7);

          const providerSpendText = `${formatUsd(pGroup.total_spend_usd || 0)}  (${providerShare}% share)`;
          doc.setFont('helvetica', 'bold');
          doc.text(providerSpendText, 190 - doc.getTextWidth(providerSpendText), yPos + 7);

          // Divider inside group box
          doc.setLineWidth(0.2);
          doc.setDrawColor(226, 232, 240);
          doc.line(18, yPos + 10, 192, yPos + 10);

          // Models rows
          let modelY = yPos + 16;
          models.forEach((m) => {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.setTextColor(30, 41, 59);
            doc.text(m.model, 20, modelY);

            if (m.primary_project) {
              doc.setFont('helvetica', 'normal');
              doc.setFontSize(7.5);
              doc.setTextColor(148, 163, 184);
              doc.text(`• ${m.primary_project}`, 22 + doc.getTextWidth(m.model) + 3, modelY);
            }

            const modelDetailText = `${m.requests} req${m.requests === 1 ? '' : 's'}   |   ${formatUsd(m.spend_usd)}`;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(30, 41, 59);
            doc.text(modelDetailText, 190 - doc.getTextWidth(modelDetailText), modelY);

            modelY += 8;
          });

          yPos += groupHeight + 6;
        });
      }

      // Footer
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text('Generated by SaaSCheck Weekly Spend Summary Engine — Confidential', 14, 285);

      doc.save(`SaaSCheck_Weekly_Spend_Summary_${weekDate}.pdf`);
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

  const totalSpend = rollup?.total_spend || 0;
  const saasSpend = rollup?.saas_spend || 0;
  const apiSpend = rollup?.api_spend || 0;

  return (
    <div className="space-y-6">

      {error && (
        <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
          {error}
        </div>
      )}

      {/* TOP ROW: 3 Primary Stat Boxes */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {loadingRollup ? (
          [1, 2, 3].map((k) => (
            <div key={k} className="p-5 rounded-xl bg-card border border-border shadow-md space-y-3 animate-pulse">
              <div className="flex justify-between items-start mb-3">
                <div className="h-3.5 w-24 bg-secondary/80 rounded" />
                <div className="w-8 h-8 rounded-lg bg-secondary/80" />
              </div>
              <div className="h-9 w-36 bg-secondary/80 rounded-lg" />
              <div className="h-3.5 w-52 bg-secondary/60 rounded" />
            </div>
          ))
        ) : (
          <>
            {/* Stat Box 1: Total Spend (Primary Card) */}
            <div
              onMouseEnter={() => setHoveredCard('total')}
              onMouseLeave={() => setHoveredCard(null)}
              className={`p-5 rounded-xl transition-all duration-300 hover:scale-[1.01] cursor-pointer group ${isCardActive('total')
                  ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30'
                  : 'bg-card text-foreground border border-border shadow-md hover:shadow-xl'
                }`}
            >
              <div className="flex justify-between items-start mb-3">
                <span className={`text-xs font-bold tracking-wider uppercase ${isCardActive('total') ? 'opacity-90' : 'text-muted-foreground'}`}>Total Spend</span>
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-transform duration-300 group-hover:rotate-45 ${isCardActive('total') ? 'bg-primary-foreground/20' : 'bg-secondary'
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
              className={`p-5 rounded-xl transition-all duration-300 hover:scale-[1.01] cursor-pointer group ${isCardActive('saas')
                  ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30'
                  : 'bg-card text-foreground border border-border shadow-md hover:shadow-xl'
                }`}
            >
              <div className="flex justify-between items-start mb-3">
                <span className={`text-xs font-bold tracking-wider uppercase ${isCardActive('saas') ? 'opacity-90' : 'text-muted-foreground'}`}>SaaS Spend</span>
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-transform duration-300 group-hover:rotate-12 ${isCardActive('saas') ? 'bg-primary-foreground/20' : 'bg-secondary'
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
              className={`p-5 rounded-xl transition-all duration-300 hover:scale-[1.01] cursor-pointer group ${isCardActive('api')
                  ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30'
                  : 'bg-card text-foreground border border-border shadow-md hover:shadow-xl'
                }`}
            >
              <div className="flex justify-between items-start mb-3">
                <span className={`text-xs font-bold tracking-wider uppercase ${isCardActive('api') ? 'opacity-90' : 'text-muted-foreground'}`}>API Spend</span>
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-transform duration-300 group-hover:rotate-12 ${isCardActive('api') ? 'bg-primary-foreground/20' : 'bg-secondary'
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
          </>
        )}
      </div>

      {/* Timeframe Filter Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border rounded-xl p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-primary" />
          <span className="text-xs font-bold text-foreground uppercase tracking-wider">Audit Timeframe</span>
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
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${timeframe === t.key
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
        {loadingRollup ? (
          <>
            {/* SKELETON: Model Auto-Routing Savings */}
            <div className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-4 animate-pulse">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 rounded bg-secondary/80" />
                  <div className="h-3.5 w-36 bg-secondary/80 rounded" />
                </div>
                <div className="h-5 w-24 rounded-full bg-secondary/80" />
              </div>
              <div className="space-y-2">
                <div className="h-9 w-36 bg-secondary/80 rounded-lg" />
                <div className="h-3 w-64 bg-secondary/60 rounded" />
              </div>
            </div>

            {/* SKELETON: Total Saved */}
            <div className="px-5 py-3.5 rounded-xl bg-card border border-border shadow-sm space-y-2.5 self-start animate-pulse">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 rounded bg-secondary/80" />
                  <div className="h-3.5 w-28 bg-secondary/80 rounded" />
                </div>
                <div className="h-5 w-24 rounded-full bg-secondary/80" />
              </div>
              <div className="space-y-1.5">
                <div className="h-8 w-32 bg-secondary/80 rounded-lg" />
                <div className="h-3 w-48 bg-secondary/60 rounded" />
              </div>
            </div>
          </>
        ) : (
          <>
            {/* CARD 1: Model Auto-Routing Savings (Flagship Verified Savings Card) */}
            <div
              onMouseEnter={() => setHoveredCard('routing')}
              onMouseLeave={() => setHoveredCard(null)}
              className={`p-5 rounded-xl flex flex-col justify-between space-y-3 transition-all duration-200 hover:shadow-md relative ${isCardActive('routing')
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
                <div className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${isCardActive('routing')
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

              {/* Expandable Drill-Down Toggle */}
              <div className={`pt-2 border-t ${isCardActive('routing') ? 'border-primary-foreground/30' : 'border-border/60'}`}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowRoutingDetails(!showRoutingDetails);
                  }}
                  className={`flex items-center justify-between w-full text-xs font-semibold transition-colors cursor-pointer ${isCardActive('routing')
                      ? 'text-primary-foreground/90 hover:text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                    }`}
                >
                  <span>{showRoutingDetails ? 'Hide Details' : 'View Details'}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${showRoutingDetails ? 'rotate-180' : ''}`} />
                </button>

                {/* Expanded Drill-Down Details */}
                {showRoutingDetails && (
                  <div className="pt-2.5 space-y-2 text-xs">
                    {/* Row 1: Requests Checked for Savings */}
                    <div className="flex justify-between items-center">
                      <span className={isCardActive('routing') ? 'text-primary-foreground/80' : 'text-muted-foreground'}>
                        Requests Checked for Savings
                      </span>
                      <span className={`font-mono font-bold ${isCardActive('routing') ? 'text-primary-foreground' : 'text-foreground'}`}>
                        {rollup?.model_routing_summary?.total_evaluations || 0}
                      </span>
                    </div>

                    {/* Row 2: Sent to Cheaper Model / Kept on Original Model */}
                    <div className="flex justify-between items-center">
                      <span className={isCardActive('routing') ? 'text-primary-foreground/80' : 'text-muted-foreground'}>
                        Sent to Cheaper / Kept on Original
                      </span>
                      <span className={`font-mono font-semibold ${isCardActive('routing') ? 'text-primary-foreground' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {rollup?.model_routing_summary?.total_auto_routed || 0} sent / {rollup?.model_routing_summary?.total_passthrough || 0} kept
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* CARD 3: Total Saved (Real Verified Multi-Optimizer Impact) */}
            <div
              onMouseEnter={() => setHoveredCard('total_saved')}
              onMouseLeave={() => setHoveredCard(null)}
              className={`px-5 py-3.5 rounded-xl flex flex-col space-y-2.5 self-start transition-all duration-200 hover:shadow-md ${isCardActive('total_saved')
                  ? 'bg-primary text-primary-foreground shadow-lg hover:shadow-primary/30 border border-primary'
                  : 'bg-card border border-emerald-200/80 dark:border-emerald-900/60 shadow-sm'
                }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className={`w-4 h-4 ${isCardActive('total_saved') ? 'text-primary-foreground' : 'text-emerald-600 dark:text-emerald-400'}`} />
                  <span className={`text-xs font-bold uppercase tracking-wider ${isCardActive('total_saved') ? 'text-primary-foreground/90' : 'text-muted-foreground'}`}>Total Saved</span>
                </div>
                <div className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${isCardActive('total_saved') ? 'bg-primary-foreground/20 border border-primary-foreground/30 text-primary-foreground' : 'bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  }`}>
                  Verified Impact
                </div>
              </div>

              <div>
                <div className={`text-3xl font-black font-mono tracking-tight ${isCardActive('total_saved') ? 'text-primary-foreground' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {formatUsd(rollup?.total_saved?.total_saved_usd || 0)}
                </div>
                <p className={`text-[11px] mt-1 ${isCardActive('total_saved') ? 'text-primary-foreground/80' : 'text-muted-foreground font-medium'}`}>
                  {(!rollup?.total_saved?.request_count && !(rollup?.total_saved?.total_saved_usd > 0))
                    ? '$0.00 · No traffic yet'
                    : `${rollup?.total_saved?.total_saved_pct || 0}% of unoptimized spend (${formatUsd(rollup?.total_saved?.baseline_spend_usd || 0)})`}
                </p>
              </div>
            </div>
          </>
        )}
      </div>

      {/* TEAM USAGE CHART */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md transition-all duration-300">
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isTeamUsageExpanded}
          onClick={() => setIsTeamUsageExpanded((prev) => !prev)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsTeamUsageExpanded((prev) => !prev);
            }
          }}
          className="flex items-center justify-between cursor-pointer select-none group"
        >
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" />
              <span>Team Usage & Spend Breakdown</span>
              <ChevronDown
                className={`w-4 h-4 text-muted-foreground transition-transform duration-300 group-hover:text-foreground ${
                  isTeamUsageExpanded ? 'rotate-0' : '-rotate-90'
                }`}
              />
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">Combined SaaS subscription + API usage costs aggregated per team</p>
          </div>
          {loadingTeams ? (
            <div className="h-6 w-20 bg-secondary/80 rounded-md animate-pulse" />
          ) : (
            <span className="text-xs font-medium px-2.5 py-1 rounded-md bg-secondary text-muted-foreground border border-border">
              {teamsSpend.length} Teams
            </span>
          )}
        </div>

        <div
          className={`grid transition-[grid-template-rows,opacity,filter] duration-300 ease-in-out ${
            isTeamUsageExpanded
              ? 'grid-rows-[1fr] opacity-100 blur-none'
              : 'grid-rows-[0fr] opacity-0 blur-sm pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            <div className="pt-4 space-y-4">
              {loadingTeams ? (
                <div className="space-y-4">
                  {[1, 2, 3].map((k) => (
                    <div key={k} className="space-y-2.5 p-3 rounded-lg bg-secondary/30 border border-border/50 animate-pulse">
                      <div className="flex items-center justify-between">
                        <div className="h-4 w-28 bg-secondary/80 rounded" />
                        <div className="flex items-center gap-3">
                          <div className="h-3.5 w-20 bg-secondary/80 rounded" />
                          <div className="h-3.5 w-20 bg-secondary/80 rounded" />
                          <div className="h-5 w-24 bg-secondary/80 rounded" />
                        </div>
                      </div>
                      <div className="w-full h-3 bg-secondary rounded-full overflow-hidden" />
                    </div>
                  ))}
                </div>
              ) : teamsSpend.length === 0 ? (
                <div className="py-12 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border">
                  No team spend data available yet. Provision developer keys or log SaaS subscriptions assigned to teams.
                </div>
              ) : (
                <div className="space-y-4">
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
          </div>
        </div>
      </div>

      {/* WEEKLY INSIGHTS & AI DIGEST */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-bold text-foreground">Weekly Insights & AI Digest</h3>
          </div>
          <div className="flex items-center gap-2">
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

        {loadingInsights ? (
          <div className="space-y-4 pt-1">
            {/* Skeleton Executive Summary */}
            <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-2.5 animate-pulse">
              <div className="h-3.5 w-44 bg-secondary/80 rounded" />
              <div className="h-3 w-full bg-secondary/60 rounded" />
              <div className="h-3 w-3/4 bg-secondary/60 rounded" />
            </div>
            {/* Skeleton Spend Breakdown */}
            <div className="p-4 rounded-lg bg-secondary/30 border border-border/60 space-y-3 animate-pulse">
              <div className="h-4 w-40 bg-secondary/80 rounded" />
              <div className="h-10 w-full bg-secondary/50 rounded" />
            </div>
          </div>
        ) : !weeklyInsights ? (
          <div className="py-8 text-center text-xs text-muted-foreground bg-secondary/20 rounded-lg border border-dashed border-border p-4">
            <p className="font-semibold text-foreground mb-1">No weekly digest generated yet.</p>
            <p className="text-muted-foreground">Weekly digests and grounding audits will appear here once telemetry is processed.</p>
          </div>
        ) : (
          <>
            {/* Executive Summary Narrative Callout Block */}
            {weeklyInsights?.narrative_summary && (
              <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-1.5 shadow-2xs">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-500" />
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 font-mono">
                    Executive Summary Narrative
                  </span>
                </div>
                <p className="text-xs text-foreground font-medium leading-relaxed">
                  {weeklyInsights.narrative_summary}
                </p>
              </div>
            )}

            {/* WEEKLY SPEND BREAKDOWN REPORT */}
            <div className="p-4 rounded-lg bg-secondary/20 border border-border/70 space-y-3.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Server className="w-3.5 h-3.5 text-primary" />
                    Weekly Spend Breakdown by Provider & Model
                  </h4>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Real API traffic aggregated from prompt logs with week-over-week comparison
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="text-right">
                    <div className="text-xs font-mono font-bold text-foreground">
                      {formatUsd(weeklyInsights.spend_breakdown?.total_spend_usd || 0)}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {weeklyInsights.spend_breakdown?.total_requests || 0} total requests
                    </div>
                  </div>
                  {weeklyInsights.spend_breakdown?.wow_trend === 'increase' && (
                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 flex items-center gap-1">
                      <TrendingUp className="w-3 h-3" />
                      +{weeklyInsights.spend_breakdown.wow_change_pct}% WoW
                    </span>
                  )}
                  {weeklyInsights.spend_breakdown?.wow_trend === 'decrease' && (
                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                      <TrendingDown className="w-3 h-3" />
                      {weeklyInsights.spend_breakdown.wow_change_pct}% WoW
                    </span>
                  )}
                  {weeklyInsights.spend_breakdown?.wow_trend === 'steady' && (
                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-secondary text-muted-foreground border border-border flex items-center gap-1">
                      <Minus className="w-3 h-3" />
                      Steady ({weeklyInsights.spend_breakdown.wow_change_pct > 0 ? `+${weeklyInsights.spend_breakdown.wow_change_pct}` : weeklyInsights.spend_breakdown.wow_change_pct}% WoW)
                    </span>
                  )}
                  {weeklyInsights.spend_breakdown?.wow_trend === 'new' && (
                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-primary/10 text-primary border border-primary/20 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      New Activity
                    </span>
                  )}
                  {weeklyInsights.spend_breakdown?.wow_trend === 'zero' && (
                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-secondary text-muted-foreground border border-border">
                      $0.00
                    </span>
                  )}
                </div>
              </div>

              {(!weeklyInsights.spend_breakdown?.providers || weeklyInsights.spend_breakdown.providers.length === 0) ? (
                <div className="py-6 text-center text-xs text-muted-foreground bg-background/50 rounded-lg border border-dashed border-border p-3">
                  No API model spend logged for this week.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {weeklyInsights.spend_breakdown.providers.map((pGroup, pIdx) => {
                    const totalWeekSpend = weeklyInsights.spend_breakdown?.total_spend_usd || 1;
                    const providerShare = Math.round((pGroup.total_spend_usd / (totalWeekSpend || 1)) * 100);

                    return (
                      <div key={pIdx} className="bg-background/60 border border-border/80 rounded-lg p-3 space-y-2.5 shadow-2xs">
                        <div className="flex items-center justify-between border-b border-border/60 pb-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-extrabold uppercase tracking-wide text-foreground">
                              {pGroup.provider}
                            </span>
                            <span className="text-[10px] text-muted-foreground">
                              ({pGroup.total_requests} reqs)
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                              {providerShare}% share
                            </span>
                            <span className="text-xs font-mono font-bold text-foreground">
                              {formatUsd(pGroup.total_spend_usd)}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          {pGroup.models.map((m, mIdx) => (
                            <div key={mIdx} className="flex items-center justify-between text-xs py-1 px-1.5 rounded bg-secondary/30 hover:bg-secondary/60 transition-colors">
                              <div className="flex items-center gap-2 truncate pr-2">
                                <span className="font-mono text-[11px] font-bold text-foreground truncate">
                                  {m.model}
                                </span>
                                {m.primary_project && (
                                  <span className="text-[10px] text-muted-foreground truncate hidden sm:inline">
                                    • {m.primary_project}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                                <span className="text-muted-foreground text-[10px]">
                                  {m.requests} req{m.requests === 1 ? '' : 's'}
                                </span>
                                <span className="font-bold text-foreground">
                                  {formatUsd(m.spend_usd)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>

    </div>
  );
}
