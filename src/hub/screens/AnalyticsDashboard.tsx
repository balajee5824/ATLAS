import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  BarChart3,
  Bookmark,
  CheckCircle2,
  Download,
  FolderOpen,
  Globe,
  Layers,
  Search,
  ShieldCheck,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react';
import type { HubAnalytics } from '../types';
import {
  StatusIndicator,
  formatDateTime,
  getSourceMeta,
  inferSourceAppFromName,
} from '../sourceMeta';
import { buildCsvDocument, triggerCsvDownload } from '../../utils/csvExport';
import { useRevealOnScroll, useScrollElevated } from '../lib/useScrollDepth';

interface AnalyticsDashboardProps {
  analytics: HubAnalytics | null;
  accessDenied?: boolean;
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
  onOpenDeckCompiler?: (seedQuery?: string) => void;
}

const CHART_PALETTE = ['#0284C7', '#F7941E', '#7AC143', '#B5842E', '#5B5BF5', '#0F766E'];

function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

export const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({
  analytics,
  accessDenied = false,
  onOpenDocument,
  onOpenDeckCompiler,
}) => {
  const kpiReveal = useRevealOnScroll<HTMLDivElement>(0);
  const chartsReveal = useRevealOnScroll<HTMLDivElement>(60);
  const headerScrolled = useScrollElevated(12);

  if (accessDenied) {
    return (
      <div className="bg-white rounded-2xl border border-amber-200 p-10 text-center space-y-2">
        <ShieldCheck className="w-8 h-8 text-amber-600 mx-auto" />
        <h2 className="text-base font-semibold text-slate-900">Insights Access Restricted</h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
          Your account currently does not have Insights dashboard access enabled. Contact your 1CH ATLAS Administrator if you need reporting access.
        </p>
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="bg-white rounded-2xl border border-black/10 p-10 text-center text-sm text-neutral-500">
        Loading enterprise governance &amp; usage analytics...
      </div>
    );
  }

  const { totals, managementKpis } = analytics;

  const kpiCards = [
    {
      label: 'Time to find the right deck',
      value: formatDurationSeconds(managementKpis.avgTimeToFindSeconds),
      target: 'Target < 2 min',
      onTarget: managementKpis.avgTimeToFindSeconds < 120,
      accent: '#0284C7',
    },
    {
      label: 'Published versions per asset',
      value: String(managementKpis.maxOfficialVersionsPerAsset),
      target: 'Target 1',
      onTarget: managementKpis.maxOfficialVersionsPerAsset <= 1,
      accent: '#7AC143',
    },
    {
      label: '% of assets with an accountable owner',
      value: `${managementKpis.ownerCoveragePct}%`,
      target: 'Target 100%',
      onTarget: managementKpis.ownerCoveragePct === 100,
      accent: '#B5842E',
    },
    {
      label: 'Unapproved edits this quarter',
      value: String(managementKpis.unapprovedEditsQuarter),
      target: 'Target 0',
      onTarget: managementKpis.unapprovedEditsQuarter === 0,
      accent: '#F7941E',
    },
    {
      label: 'Unauthorized local/country versions',
      value: String(managementKpis.unauthorizedLocalVersions),
      target: 'Target 0',
      onTarget: managementKpis.unauthorizedLocalVersions === 0,
      accent: '#F7941E',
    },
    {
      label: 'Searches via the hub (adoption)',
      value: `${managementKpis.hubSearchAdoptionPct}%`,
      target: 'Target 90%+',
      onTarget: managementKpis.hubSearchAdoptionPct >= 90,
      accent: '#0284C7',
    },
  ];

  const onTrackCount = kpiCards.filter((c) => c.onTarget).length;

  const canonicalOrder = [
    { match: 'Company Pitch Deck', label: 'A. Company' },
    { match: 'Solution Pitch Decks', label: 'B. Solution' },
    { match: 'Industry Pitch Decks', label: 'C. Industry' },
    { match: 'Country Pitch Decks', label: 'D. Country' },
    { match: 'Case Studies', label: 'E. Case Studies' },
    { match: 'NDAs & Quote Templates', label: 'F. NDAs & Quotes' },
  ];
  const byCatMap = new Map((analytics.documentsByCategory ?? []).map((i) => [i.category, i.count]));
  const canonicalNames = new Set(canonicalOrder.map((c) => c.match));
  const otherLegacyCount = (analytics.documentsByCategory ?? [])
    .filter((i) => !canonicalNames.has(i.category))
    .reduce((acc, i) => acc + i.count, 0);

  const categoryChartData = [
    ...canonicalOrder.map((c) => ({
      name: c.label,
      count: byCatMap.get(c.match) ?? 0,
    })),
    ...(otherLegacyCount > 0 ? [{ name: 'Legacy Other', count: otherLegacyCount }] : []),
  ];

  const searchDeptChartData = (analytics.searchActivityByDepartment ?? []).map((item) => ({
    name: item.department,
    count: item.count,
  }));

  const searchTrendData = analytics.searchTrendWeekly ?? [];

  const countryAdoptionData = analytics.adoptionByCountry ?? [];

  const deckStats = analytics.deckAssembly ?? {
    totalDecksAssembled: 0,
    totalDrafts: 0,
    sharedTemplates: 0,
    totalBookmarks: 0,
    topReusedDecks: [],
    topReusedSlides: [],
    topContentGaps: [],
  };

  const handleExportCsv = () => {
    const rows: Array<Array<unknown>> = [];
    for (const card of kpiCards) {
      rows.push(['Governance KPI', card.label, card.value, card.target, card.onTarget ? 'On-track' : 'At-risk']);
    }
    for (const row of analytics.countryAvailability ?? []) {
      rows.push([
        'Country Readiness',
        row.country,
        `${row.publishedCount} published / ${row.inReviewCount} in review`,
        row.hasOfficialDeck ? 'Official Deck Ready' : 'Localization Pending',
        '',
      ]);
    }
    for (const deck of deckStats.topReusedDecks) {
      rows.push(['Top Reused Deck', deck.fileName, deck.count, 'Deck Assembly references', '']);
    }
    for (const slide of deckStats.topReusedSlides) {
      rows.push(['Top Reused Slide', slide.title, slide.count, slide.fileName, slide.slideType]);
    }
    for (const gap of deckStats.topContentGaps) {
      rows.push(['Content Gap', gap.topic, gap.count, gap.reason, gap.lastRequestedAt]);
    }
    for (const fq of analytics.failedQueries ?? []) {
      rows.push(['Zero-Result Search', fq.query, fq.count, 'No matching document', '']);
    }
    const csv = buildCsvDocument(['Section', 'Item', 'Metric', 'Context', 'Status / Timestamp'], rows);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`1ch-atlas-insights-${stamp}.csv`, csv);
  };

  return (
    <div className="space-y-6">
      <div
        data-scrolled={headerScrolled ? 'true' : 'false'}
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sticky top-[52px] z-10 -mx-4 md:-mx-7 px-4 md:px-7 py-2.5 atlas-sticky-section border-b border-transparent data-[scrolled=true]:border-slate-200/70"
      >
        <div>
          <p className="font-mono-identia text-[11px] uppercase tracking-wider text-neutral-500">
            Module 6 · Management Governance KPIs, Search &amp; Content Health
          </p>
          <h1 className="text-2xl font-normal tracking-[-0.02em] text-black mt-0.5">
            Governance &amp; Adoption Insights
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs text-neutral-500 tabular-nums">
            {totals.publishedDocuments} official / {totals.documents} total assets ·{' '}
            {totals.outdatedDocuments} overdue reviews
          </div>
          <button
            type="button"
            data-testid="analytics-export-csv-btn"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200/90 atlas-btn-secondary text-xs font-medium text-slate-700 cursor-pointer shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* 6 Management Governance KPI Scorecard */}
      <div
        ref={kpiReveal.ref}
        {...kpiReveal.revealProps}
        className="bg-white rounded-2xl border border-slate-200/80 atlas-surface-raised p-5 space-y-4 atlas-reveal"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0284C7]" />
            <h2 className="text-sm font-semibold text-slate-900">
              1CloudHub Governance Metrics Scorecard
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-[#1E9E5A] border border-emerald-200 text-[11px] leading-none font-semibold whitespace-nowrap shrink-0">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>{onTrackCount}/6 On-track</span>
            </span>
            <span className="font-mono-identia text-[10px] uppercase tracking-wider text-slate-400">
              Q3–Q4 Live Telemetry
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {kpiCards.map((card) => (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200/80 bg-[#FAFBFD] p-4 flex flex-col justify-between gap-3 relative overflow-hidden atlas-card-lift"
            >
              <div
                className="absolute top-0 left-0 right-0 h-[3px]"
                style={{ backgroundColor: card.onTarget ? '#7AC143' : '#F7941E' }}
              />
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] font-medium text-slate-600 leading-snug">{card.label}</p>
              </div>
              <p className="text-2xl font-semibold text-slate-900 tabular-nums tracking-tight">
                {card.value}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-slate-200/70">
                <span className="font-mono-identia text-[10px] text-slate-500">{card.target}</span>
                {card.onTarget ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 text-[#1E9E5A] border border-emerald-200 text-[10px] leading-none font-semibold whitespace-nowrap shrink-0">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    <span>On-track</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-orange-50 text-[#C26D0A] border border-orange-200 text-[10px] leading-none font-semibold whitespace-nowrap shrink-0">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>At-risk</span>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2-Quarter Hub Search Adoption Trend & Regional Adoption */}
      <div
        ref={chartsReveal.ref}
        {...chartsReveal.revealProps}
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 atlas-reveal"
      >
        <div className="lg:col-span-7 min-w-0 bg-white rounded-2xl border border-slate-200/80 atlas-surface-raised p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#0284C7]" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Searches via the Hub — 2-Quarter Adoption Trend
                </h2>
                <p className="text-[11px] text-slate-500">
                  Weekly % of enterprise searches routed through 1CH ATLAS (target 90%+)
                </p>
              </div>
            </div>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-sky-50 text-[#0284C7] border border-sky-200 text-[11px] leading-none font-semibold tabular-nums whitespace-nowrap shrink-0">
              {searchTrendData.length > 0
                ? `${searchTrendData[searchTrendData.length - 1].adoptionPct}% latest week`
                : 'No weekly data'}
            </span>
          </div>
          <div className="h-64 w-full">
            {searchTrendData.length === 0 ? (
              <div className="h-full flex items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
                No search logs recorded yet — run searches in Enterprise Search to build weekly adoption trends.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={searchTrendData} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                  <defs>
                    <linearGradient id="atlasAdoptionGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4FC3E8" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#0284C7" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(15,23,42,0.06)" />
                  <XAxis dataKey="week" tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <Tooltip
                    formatter={(value, name) =>
                      name === 'adoptionPct'
                        ? [`${value ?? 0}%`, 'Resolved Search Rate']
                        : [String(value ?? ''), String(name ?? '')]
                    }
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid rgba(15,23,42,0.1)',
                      fontSize: 12,
                    }}
                  />
                  <ReferenceLine
                    y={90}
                    stroke="#7AC143"
                    strokeDasharray="4 4"
                    label={{
                      value: '90% Target',
                      position: 'insideTopRight',
                      fill: '#4E8B22',
                      fontSize: 10,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="adoptionPct"
                    stroke="#0284C7"
                    strokeWidth={2.5}
                    fill="url(#atlasAdoptionGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 atlas-surface-raised p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#7AC143]" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Verified Asset Readiness by Country (APAC)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Verified &amp; published asset share across Singapore, India &amp; ASEAN hubs
                </p>
              </div>
            </div>
          </div>
          <div className="h-64 w-full">
            {countryAdoptionData.length === 0 ? (
              <div className="h-full flex items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
                No regional asset data available yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={countryAdoptionData}
                  margin={{ top: 10, right: 12, left: 0, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(15,23,42,0.06)" />
                  <XAxis dataKey="country" tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <Tooltip
                    formatter={(value) => [`${value ?? 0}%`, 'Verified & Published Share']}
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid rgba(15,23,42,0.1)',
                      fontSize: 12,
                    }}
                  />
                  <ReferenceLine y={90} stroke="#7AC143" strokeDasharray="4 4" />
                  <Bar dataKey="adoptionPct" radius={[6, 6, 0, 0]}>
                    {countryAdoptionData.map((_, idx) => (
                      <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Charts Row: Category Distribution & Search Activity by Department */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 atlas-surface-raised p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-black" />
              <h2 className="text-sm font-medium text-black">
                Assets by 1CloudHub Taxonomy Category (A–F)
              </h2>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryChartData}
                margin={{ top: 8, right: 16, left: 4, bottom: 32 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.06)" />
                <XAxis
                  dataKey="name"
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                  height={56}
                  tick={{ fontSize: 10, fill: '#525252' }}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#525252' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(0,0,0,0.1)',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {categoryChartData.map((_, idx) => (
                    <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-black/10 p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-black" />
              <h2 className="text-sm font-medium text-black">Search Activity by Department</h2>
            </div>
            <span className="text-xs text-neutral-500 tabular-nums">
              {totals.totalSearches} total queries
            </span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={searchDeptChartData}
                layout="vertical"
                margin={{ top: 8, right: 16, left: 20, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.06)" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#525252' }} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={120}
                  tick={{ fontSize: 11, fill: '#141212' }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(0,0,0,0.1)',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" fill="#141212" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Middle Row: Country Availability & Search Success vs Failed Queries */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 min-w-0 bg-white rounded-2xl border border-black/10 overflow-hidden">
          <div className="px-6 py-4 border-b border-black/10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-black" />
              <h2 className="text-sm font-medium text-black">
                Country-Wise Content Availability
              </h2>
            </div>
            <span className="text-xs text-neutral-500">5 APAC Priority Markets</span>
          </div>
          <div className="divide-y divide-black/10">
            {(analytics.countryAvailability ?? []).map((row) => (
              <div
                key={row.country}
                className="px-6 py-3.5 flex items-center justify-between gap-4 text-xs"
              >
                <div>
                  <p className="font-medium text-black">{row.country}</p>
                  <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                    {row.publishedCount} official published · {row.inReviewCount} in review
                  </p>
                </div>
                <span
                  className={`text-[11px] font-medium ${
                    row.hasOfficialDeck ? 'text-emerald-700' : 'text-[#ea7a3c]'
                  }`}
                >
                  {row.hasOfficialDeck ? 'Official Deck Ready' : 'Localization Pending'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 min-w-0 bg-white rounded-2xl border border-black/10 p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-black">Search Success vs Failed Queries</h2>
            <span className="font-mono-identia text-xs text-emerald-700 tabular-nums">
              {totals.searchSuccessRate}% success
            </span>
          </div>

          <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2 sm:gap-3 text-center">
            <div className="p-3 rounded-xl bg-[#f8f6f5] border border-black/10">
              <p className="text-lg font-normal text-black tabular-nums">
                {totals.successfulSearches}
              </p>
              <p className="text-[11px] text-neutral-500">Matched</p>
            </div>
            <div className="p-3 rounded-xl bg-[#f8f6f5] border border-black/10">
              <p className="text-lg font-normal text-[#ea7a3c] tabular-nums">
                {totals.failedSearches}
              </p>
              <p className="text-[11px] text-neutral-500">Zero-Result</p>
            </div>
            <div className="p-3 rounded-xl bg-[#f8f6f5] border border-black/10">
              <p className="text-lg font-normal text-black tabular-nums">
                {totals.verifiedCitationRate}%
              </p>
              <p className="text-[11px] text-neutral-500">AI Cited</p>
            </div>
          </div>

          <div className="pt-2 border-t border-black/10 space-y-2">
            <p className="font-mono-identia text-[10px] uppercase tracking-wider text-neutral-500">
              Zero-Result Content Gaps
            </p>
            {(analytics.failedQueries ?? []).length > 0 ? (
              analytics.failedQueries.map((fq) => (
                <div
                  key={fq.query}
                  className="flex items-center justify-between gap-3 text-xs text-neutral-700"
                >
                  <span className="truncate min-w-0">&ldquo;{fq.query}&rdquo;</span>
                  <span className="font-mono-identia text-[11px] text-[#ea7a3c] tabular-nums shrink-0">
                    {fq.count}×
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-neutral-500">
                No zero-result search queries recorded.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Deck Assembly Reuse & Content Gap Reporting */}
      <div
        data-testid="analytics-deck-reuse-section"
        className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#4C4CDE]" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Deck Reuse &amp; Content Gap Report
              </h2>
              <p className="text-[11px] text-slate-500">
                Tracks assembled presentations, reusable templates, bookmarked slides, and unmet deck requests.
              </p>
            </div>
          </div>
          {onOpenDeckCompiler && (
            <button
              type="button"
              onClick={() => onOpenDeckCompiler()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF0FF] hover:bg-[#E1E5FF] text-[#4C4CDE] text-xs font-medium cursor-pointer shrink-0"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Open Assemble Deck</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-[#FAFBFD] p-3.5">
            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#4C4CDE]" />
              Decks Assembled
            </p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
              {deckStats.totalDecksAssembled}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#FAFBFD] p-3.5">
            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <FolderOpen className="w-3.5 h-3.5 text-sky-600" />
              Saved Drafts
            </p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
              {deckStats.totalDrafts}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#FAFBFD] p-3.5">
            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Shared Templates
            </p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
              {deckStats.sharedTemplates}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#FAFBFD] p-3.5">
            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <Bookmark className="w-3.5 h-3.5 text-amber-600" />
              Slide Bookmarks
            </p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
              {deckStats.totalBookmarks}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-slate-100">
          <div className="space-y-2.5">
            <p className="font-mono-identia text-[10px] uppercase tracking-wider text-slate-500">
              Top Reused Slides &amp; Source Decks
            </p>
            {deckStats.topReusedSlides.length > 0 ? (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {deckStats.topReusedSlides.map((slide) => (
                  <div
                    key={slide.candidateId}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{slide.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {slide.fileName} · {slide.slideType}
                      </p>
                    </div>
                    <span className="font-mono-identia text-[11px] font-semibold text-[#4C4CDE] tabular-nums shrink-0">
                      {slide.count}× used
                    </span>
                  </div>
                ))}
              </div>
            ) : deckStats.topReusedDecks.length > 0 ? (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {deckStats.topReusedDecks.map((deck) => (
                  <div
                    key={`${deck.documentId}:${deck.fileName}`}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white"
                  >
                    <span className="font-medium text-slate-900 truncate">{deck.fileName}</span>
                    <span className="font-mono-identia text-[11px] font-semibold text-[#4C4CDE] tabular-nums shrink-0">
                      {deck.count}× cited
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-4 px-3 rounded-xl bg-slate-50 border border-slate-200">
                Save deck drafts or compile presentations to see your team&apos;s most reused slides and source decks here.
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <p className="font-mono-identia text-[10px] uppercase tracking-wider text-slate-500">
              Most Requested Content Gaps
            </p>
            {deckStats.topContentGaps.length > 0 ? (
              <div className="divide-y divide-slate-100 border border-amber-200 rounded-xl overflow-hidden">
                {deckStats.topContentGaps.map((gap) => (
                  <div
                    key={gap.topic}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-amber-50/40"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-amber-950 truncate">{gap.topic}</p>
                      <p className="text-[11px] text-amber-800 truncate">{gap.reason}</p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono-identia text-[11px] font-semibold text-amber-700 tabular-nums">
                        {gap.count}×
                      </span>
                      {onOpenDeckCompiler && (
                        <button
                          type="button"
                          onClick={() => onOpenDeckCompiler(gap.topic)}
                          className="text-[11px] font-medium text-[#4C4CDE] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Search
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-4 px-3 rounded-xl bg-slate-50 border border-slate-200">
                No missing-slide content gaps logged from deck assembly requests yet.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Most Accessed Assets, Top Queries & Connector Health */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-black/10 overflow-hidden">
          <div className="px-6 py-4 border-b border-black/10">
            <h2 className="text-sm font-medium text-black">Most Frequently Accessed Assets</h2>
          </div>
          <div className="divide-y divide-black/10">
            {analytics.mostUsedDocuments.map((doc) => {
              const src = getSourceMeta(doc.sourceApp);
              const SrcIcon = src.icon;
              return (
                <div
                  key={doc.id}
                  className="px-6 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="w-7 h-7 rounded-lg bg-white border border-slate-200/90 flex items-center justify-center shrink-0">
                      <SrcIcon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                        className="font-medium text-black hover:underline text-left truncate block w-full cursor-pointer"
                      >
                        {doc.title}
                      </button>
                      <p className="text-[11px] text-neutral-500 mt-0.5 truncate">
                        {src.shortLabel} · {doc.department}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-3">
                    <StatusIndicator status={doc.status} />
                    <span className="font-mono-identia text-[11px] text-neutral-600 tabular-nums whitespace-nowrap">
                      {doc.viewCount} views · {doc.downloadCount} dl
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
            <div className="px-6 py-4 border-b border-black/10 flex items-center gap-2">
              <Search className="w-4 h-4 text-black" />
              <h2 className="text-sm font-medium text-black">Top Enterprise Search Queries</h2>
            </div>
            <div className="divide-y divide-black/10">
              {analytics.topQueries.map((q) => (
                <div
                  key={q.query}
                  className="px-6 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="text-black font-medium truncate">{q.query}</span>
                  <span className="font-mono-identia text-[11px] text-neutral-500 tabular-nums whitespace-nowrap">
                    {q.count}× · {q.avgLatencyMs} ms
                  </span>
                </div>
              ))}
              {analytics.topQueries.length === 0 && (
                <div className="px-6 py-6 text-xs text-neutral-500 text-center">
                  No search queries logged yet.
                </div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
            <div className="px-6 py-4 border-b border-black/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-black" />
                <h2 className="text-sm font-medium text-black">Connector Sync Health</h2>
              </div>
              <span className="text-xs text-neutral-500 tabular-nums">
                {totals.configuredConnectors}/{totals.totalConnectors} active
              </span>
            </div>
            <div className="divide-y divide-black/10">
              {(analytics.recentSyncLogs ?? []).slice(0, 4).map((log) => {
                const logSrc = getSourceMeta(inferSourceAppFromName(log.connectorName));
                const LogIcon = logSrc.icon;
                return (
                  <div
                    key={log.id}
                    className="px-6 py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-white border border-slate-200/90 flex items-center justify-center shrink-0">
                        <LogIcon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium text-black truncate">{log.connectorName}</p>
                        <p className="text-[11px] text-neutral-500 truncate">{log.message}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <StatusIndicator status={log.status} />
                      <p className="text-[10px] text-neutral-400 tabular-nums mt-0.5">
                        {formatDateTime(log.createdAt)}
                      </p>
                    </div>
                  </div>
                );
              })}
              {(analytics.recentSyncLogs ?? []).length === 0 && (
                <div className="px-6 py-6 text-xs text-neutral-500 text-center">
                  No connector sync logs yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
