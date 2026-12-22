import React, { useEffect, useRef, useState } from 'react';
import { GleanLogoMark } from '../hub/components/GleanBrand';
import { CheckCircle2, ShieldCheck, Sparkles } from 'lucide-react';
import {
  ConfluenceLogo,
  JiraLogo,
  OneDriveLogo,
  OutlookLogo,
  SharePointLogo,
  SlackLogo,
} from '../hub/sourceMeta';
import { Reveal } from './Reveal';

interface GraphStage {
  id: string;
  step: string;
  label: string;
  topBadge: string;
  accent: string;
}

const STAGES: GraphStage[] = [
  {
    id: 'connect',
    step: '01',
    label: 'Connect Sources',
    topBadge: 'CONNECTED SOURCES · 6',
    accent: '#4FC3E8',
  },
  {
    id: 'link',
    step: '02',
    label: 'Link Knowledge',
    topBadge: 'KNOWLEDGE CLUSTER · 6',
    accent: '#F7941E',
  },
  {
    id: 'govern',
    step: '03',
    label: 'Verify & Govern',
    topBadge: 'APPROVED · v2.4 VERIFIED',
    accent: '#7AC143',
  },
  {
    id: 'cite',
    step: '04',
    label: 'Cite & Answer',
    topBadge: 'GROUNDED ANSWER · 98% MATCH',
    accent: '#4FC3E8',
  },
];

/** Flat-top rounded hexagon SVG path centered at (cx, cy) with circumradius r */
function flatHexPath(cx: number, cy: number, r: number, corner = 5): string {
  const pts = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
  let d = '';
  for (let i = 0; i < 6; i++) {
    const prev = pts[(i + 5) % 6];
    const curr = pts[i];
    const next = pts[(i + 1) % 6];
    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const l1 = Math.hypot(v1x, v1y);
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const l2 = Math.hypot(v2x, v2y);
    const p1x = curr.x + (v1x / l1) * corner;
    const p1y = curr.y + (v1y / l1) * corner;
    const p2x = curr.x + (v2x / l2) * corner;
    const p2y = curr.y + (v2y / l2) * corner;
    d += i === 0 ? `M ${p1x.toFixed(1)} ${p1y.toFixed(1)}` : ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)}`;
    d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }
  return `${d} Z`;
}

/** Chamfered hexagonal-ended pill path */
function chamferPillPath(x: number, y: number, w: number, h: number, bevel = 9): string {
  const midY = y + h / 2;
  return [
    `M ${(x + bevel).toFixed(1)} ${y.toFixed(1)}`,
    `L ${(x + w - bevel).toFixed(1)} ${y.toFixed(1)}`,
    `L ${(x + w).toFixed(1)} ${midY.toFixed(1)}`,
    `L ${(x + w - bevel).toFixed(1)} ${(y + h).toFixed(1)}`,
    `L ${(x + bevel).toFixed(1)} ${(y + h).toFixed(1)}`,
    `L ${x.toFixed(1)} ${midY.toFixed(1)}`,
    'Z',
  ].join(' ');
}

const STAGE_DURATION_MS = 3800;

export const GraphIntelligence: React.FC = () => {
  const sectionRef = useRef<HTMLDivElement>(null);
  const [stageIdx, setStageIdx] = useState(1);
  const [inView, setInView] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: '120px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || reducedMotion) return;
    const id = window.setInterval(() => {
      setStageIdx((prev) => (prev + 1) % STAGES.length);
    }, STAGE_DURATION_MS);
    return () => window.clearInterval(id);
  }, [inView, reducedMotion, stageIdx]);

  const activeStage = STAGES[stageIdx];
  const highlightConnect = stageIdx === 0;
  const highlightLink = stageIdx === 1;
  const highlightGovern = stageIdx === 2;
  const highlightCite = stageIdx === 3;

  // Node coordinates on 1120x610 graph canvas
  const center = { x: 560, y: 318 };
  const sp = { x: 345, y: 162 };
  const conf = { x: 736, y: 222 };
  const drive = { x: 262, y: 338 };
  const gmail = { x: 484, y: 486 };
  const slack = { x: 792, y: 430 };

  const jira = { x: 162, y: 218 };
  const approved = { x: 632, y: 116 };
  const assistant = { x: 946, y: 326 };
  const rbac = { x: 682, y: 526 };

  return (
    <section id="graph" className="relative bg-black text-white py-20 md:py-32 overflow-hidden scroll-mt-16">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
        style={{
          background:
            'linear-gradient(90deg, #4FC3E8 0%, #F7941E 35%, #7AC143 70%, #B5842E 100%)',
        }}
      />
      <div className="max-w-[1440px] mx-auto px-4 md:px-8">
        {/* Header Grid */}
        <Reveal className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start mb-12 md:mb-16">
          <div className="lg:col-span-7">
            <h2 className="text-3xl sm:text-4xl md:text-5xl lg:text-[3.5rem] font-normal leading-[1.12] tracking-[-0.025em] text-white">
              1CloudHub knowledge graph. <br />
              <strong className="text-[#4FC3E8] font-normal">Every document, verified and governed.</strong>
            </h2>
          </div>

          <div className="lg:col-span-5 lg:pl-8 space-y-6">
            <p className="text-base sm:text-lg text-neutral-300 leading-relaxed font-normal">
              1CH ATLAS connects 1CloudHub&apos;s approved documents, Outlook threads, OneDrive and SharePoint files, Teams and Slack discussions, Jira tickets, and Confluence pages. Every answer carries a verified source, version, and owner.
            </p>

            <div>
              <a
                href="#capabilities"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-[10px] bg-[#4FC3E8]/15 hover:bg-[#4FC3E8]/25 text-[#4FC3E8] text-sm font-medium border border-[#4FC3E8]/40 transition-colors cursor-pointer"
              >
                <span>How it works</span>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M3.63003 4.28823C3.63003 3.92583 3.92365 3.63228 4.28604 3.63223L11.6955 3.63223C11.8684 3.62821 12.0427 3.69091 12.1747 3.82281C12.2268 3.87496 12.2653 3.93556 12.2962 3.99821C12.3024 4.01075 12.3101 4.02252 12.3156 4.0355C12.349 4.11592 12.3666 4.20112 12.3667 4.28685L12.3667 11.7129C12.3665 12.0752 12.073 12.3689 11.7107 12.3689C11.3484 12.3688 11.0548 12.0751 11.0546 11.7129V6.92716C11.0546 6.53738 10.5834 6.34219 10.3078 6.6178L4.75007 12.1755C4.49379 12.4318 4.07828 12.4318 3.822 12.1755C3.56591 11.9192 3.56578 11.5037 3.822 11.2474L9.37833 5.6911C9.65394 5.41549 9.45874 4.94424 9.06897 4.94424L4.28604 4.94424C3.92374 4.94419 3.63019 4.6505 3.63003 4.28823Z" />
                </svg>
              </a>
            </div>
          </div>
        </Reveal>

        {/* Custom 1CH ATLAS Animated Knowledge Graph */}
        <Reveal y={24} className="relative w-full max-w-[1160px] mx-auto">
          <div
            ref={sectionRef}
            data-testid="identity-graph-lottie"
            className="relative z-10 w-full flex flex-col items-center"
            aria-label="1CH ATLAS knowledge graph showing connected 1CloudHub tools, governance verification, and grounded AI citations"
          >
            {/* Subtle ambient glow behind graph */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-6 bottom-16 rounded-full opacity-25 blur-3xl"
              style={{
                background:
                  'radial-gradient(circle at 50% 85%, rgba(247, 148, 30, 0.32), transparent 55%), radial-gradient(circle at 35% 45%, rgba(79, 195, 232, 0.22), transparent 52%)',
              }}
            />

            <svg
              viewBox="0 0 1120 606"
              className="relative z-10 w-full h-auto select-none overflow-visible"
              role="img"
              aria-label="1CH ATLAS connected knowledge graph diagram"
            >
              <defs>
                {/* Golden-orange lower stadium glow gradient */}
                <linearGradient id="atlas-bottom-arc-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#F7941E" stopOpacity="0" />
                  <stop offset="16%" stopColor="#F7941E" stopOpacity="0.85" />
                  <stop offset="50%" stopColor="#F8C864" stopOpacity="1" />
                  <stop offset="84%" stopColor="#F7941E" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#F7941E" stopOpacity="0" />
                </linearGradient>

                <linearGradient id="atlas-center-bg" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#142330" />
                  <stop offset="52%" stopColor="#0E141B" />
                  <stop offset="100%" stopColor="#2A1D0D" />
                </linearGradient>

                <linearGradient id="atlas-orange-edge" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#F7941E" />
                  <stop offset="100%" stopColor="#FFB85C" />
                </linearGradient>

                <linearGradient id="atlas-sky-edge" x1="0%" y1="50%" x2="100%" y2="50%">
                  <stop offset="0%" stopColor="#4FC3E8" />
                  <stop offset="100%" stopColor="#7AC143" />
                </linearGradient>

                {/* Reusable path definitions for animated signal dots */}
                <path id="edge-sp-center" d={`M ${sp.x} ${sp.y} L ${center.x} ${center.y}`} />
                <path id="edge-drive-center" d={`M ${drive.x} ${drive.y} L ${center.x} ${center.y}`} />
                <path id="edge-gmail-center" d={`M ${gmail.x} ${gmail.y} L ${center.x} ${center.y}`} />
                <path id="edge-slack-center" d={`M ${slack.x} ${slack.y} L ${center.x} ${center.y}`} />
                <path id="edge-center-conf" d={`M ${center.x} ${center.y} L ${conf.x} ${conf.y}`} />
                <path id="edge-conf-approved" d={`M ${conf.x} ${conf.y} L ${approved.x} ${approved.y}`} />
                <path id="edge-conf-assistant" d={`M ${conf.x} ${conf.y} L ${assistant.x} ${assistant.y}`} />
                <path id="edge-slack-assistant" d={`M ${slack.x} ${slack.y} L ${assistant.x} ${assistant.y}`} />
                <path id="edge-gmail-rbac" d={`M ${gmail.x} ${gmail.y} L ${rbac.x} ${rbac.y}`} />
              </defs>

              {/* Outer Dashed Stadium Enclosure */}
              <rect
                x="36"
                y="48"
                width="1048"
                height="520"
                rx="260"
                fill="rgba(10, 12, 16, 0.55)"
                stroke="rgba(255, 255, 255, 0.22)"
                strokeWidth="1.25"
                strokeDasharray="6 8"
              />

              {/* Bottom Glowing Amber-Gold Sweep Arc (layered lightweight glow) */}
              <path
                d="M 41 356 A 260 260 0 0 0 296 568 L 824 568 A 260 260 0 0 0 1079 356"
                fill="none"
                stroke="url(#atlas-bottom-arc-grad)"
                strokeWidth="8"
                strokeOpacity="0.22"
                strokeLinecap="round"
              />
              <path
                d="M 41 356 A 260 260 0 0 0 296 568 L 824 568 A 260 260 0 0 0 1079 356"
                fill="none"
                stroke="url(#atlas-bottom-arc-grad)"
                strokeWidth="2.4"
                strokeLinecap="round"
              />

              {/* Top-Center White Chamfered Status Pill */}
              <g className="transition-all duration-500">
                <path
                  d={chamferPillPath(412, 31, 296, 34, 11)}
                  fill="#FFFFFF"
                />
                <text
                  x="560"
                  y="52"
                  textAnchor="middle"
                  fill="#0A0A0C"
                  fontSize="12"
                  fontWeight="600"
                  letterSpacing="0.1em"
                  className="font-mono-identia"
                >
                  {activeStage.topBadge}
                </text>
              </g>

              {/* ============ GRAPH EDGES ============ */}
              {/* Dashed Outer Ring Connections */}
              <g
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1.2"
                strokeDasharray="4 6"
                fill="none"
              >
                <line x1={jira.x} y1={jira.y} x2={sp.x} y2={sp.y} />
                <line
                  x1={conf.x}
                  y1={conf.y}
                  x2={approved.x}
                  y2={approved.y}
                  stroke={highlightGovern || highlightLink ? '#F7941E' : 'rgba(255,255,255,0.25)'}
                  strokeOpacity={highlightGovern || highlightLink ? 0.85 : 1}
                  className="transition-colors duration-500"
                />
                <line
                  x1={conf.x}
                  y1={conf.y}
                  x2={assistant.x}
                  y2={assistant.y}
                  stroke={highlightCite ? '#4FC3E8' : 'rgba(255,255,255,0.22)'}
                  strokeOpacity={highlightCite ? 0.9 : 1}
                  className="transition-colors duration-500"
                />
                <line
                  x1={slack.x}
                  y1={slack.y}
                  x2={assistant.x}
                  y2={assistant.y}
                  stroke={highlightCite ? '#4FC3E8' : 'rgba(255,255,255,0.22)'}
                  strokeOpacity={highlightCite ? 0.85 : 1}
                  className="transition-colors duration-500"
                />
                <line
                  x1={gmail.x}
                  y1={gmail.y}
                  x2={rbac.x}
                  y2={rbac.y}
                  stroke={highlightGovern ? '#7AC143' : 'rgba(255,255,255,0.22)'}
                  strokeOpacity={highlightGovern ? 0.9 : 1}
                  className="transition-colors duration-500"
                />
              </g>

              {/* Solid Inner Spokes to Center */}
              <g fill="none" strokeWidth="1.35">
                <line
                  x1={sp.x}
                  y1={sp.y}
                  x2={center.x}
                  y2={center.y}
                  stroke={highlightConnect ? '#4FC3E8' : 'rgba(255,255,255,0.22)'}
                  className="transition-colors duration-500"
                />
                <line
                  x1={drive.x}
                  y1={drive.y}
                  x2={center.x}
                  y2={center.y}
                  stroke={highlightConnect ? '#4FC3E8' : 'rgba(255,255,255,0.22)'}
                  className="transition-colors duration-500"
                />
                <line
                  x1={gmail.x}
                  y1={gmail.y}
                  x2={center.x}
                  y2={center.y}
                  stroke={highlightConnect || highlightGovern ? '#7AC143' : 'rgba(255,255,255,0.22)'}
                  className="transition-colors duration-500"
                />
                <line
                  x1={slack.x}
                  y1={slack.y}
                  x2={center.x}
                  y2={center.y}
                  stroke={highlightConnect || highlightCite ? '#4FC3E8' : 'rgba(255,255,255,0.22)'}
                  className="transition-colors duration-500"
                />
                {/* Primary Highlighted Orange Edge (Center -> Confluence) matching reference */}
                <line
                  x1={center.x}
                  y1={center.y}
                  x2={conf.x}
                  y2={conf.y}
                  stroke="#F7941E"
                  strokeOpacity="0.28"
                  strokeWidth="6"
                />
                <line
                  x1={center.x}
                  y1={center.y}
                  x2={conf.x}
                  y2={conf.y}
                  stroke="url(#atlas-orange-edge)"
                  strokeWidth="2"
                />
              </g>

              {/* Animated Signal Pulses gliding along active edges */}
              {!reducedMotion && inView && (
                <g>
                  <circle r="3.5" fill="#F7941E">
                    <animateMotion dur="2.1s" repeatCount="indefinite">
                      <mpath href="#edge-center-conf" />
                    </animateMotion>
                  </circle>
                  <circle r="3" fill="#4FC3E8" opacity={highlightConnect ? 1 : 0.55}>
                    <animateMotion dur="2.6s" repeatCount="indefinite" begin="0.2s">
                      <mpath href="#edge-sp-center" />
                    </animateMotion>
                  </circle>
                  <circle r="3" fill="#4FC3E8" opacity={highlightConnect ? 1 : 0.45}>
                    <animateMotion dur="2.9s" repeatCount="indefinite" begin="0.7s">
                      <mpath href="#edge-drive-center" />
                    </animateMotion>
                  </circle>
                  <circle r="3" fill="#7AC143" opacity={highlightGovern ? 1 : 0.5}>
                    <animateMotion dur="2.4s" repeatCount="indefinite" begin="0.4s">
                      <mpath href="#edge-conf-approved" />
                    </animateMotion>
                  </circle>
                  <circle r="3.5" fill="#4FC3E8" opacity={highlightCite ? 1 : 0.55}>
                    <animateMotion dur="2.2s" repeatCount="indefinite" begin="0.1s">
                      <mpath href="#edge-conf-assistant" />
                    </animateMotion>
                  </circle>
                  <circle r="3" fill="#7AC143" opacity={highlightGovern ? 1 : 0.45}>
                    <animateMotion dur="2.5s" repeatCount="indefinite" begin="0.9s">
                      <mpath href="#edge-gmail-rbac" />
                    </animateMotion>
                  </circle>
                </g>
              )}

              {/* ============ INNER SPOKE NODES ============ */}

              {/* 1. Top-Left Spoke: SharePoint */}
              <g>
                <path
                  d={flatHexPath(sp.x, sp.y, 21, 4)}
                  fill="#181A1F"
                  stroke={highlightConnect ? '#4FC3E8' : 'rgba(255,255,255,0.22)'}
                  strokeWidth="1.25"
                />
                <foreignObject x={sp.x - 10} y={sp.y - 10} width="20" height="20">
                  <div className="w-full h-full flex items-center justify-center">
                    <SharePointLogo className="w-4 h-4" />
                  </div>
                </foreignObject>
                <path
                  d={chamferPillPath(sp.x + 28, sp.y - 16, 186, 32, 9)}
                  fill="#0A0C0F"
                  stroke={highlightConnect ? 'rgba(79,195,232,0.55)' : 'rgba(255,255,255,0.16)'}
                  strokeWidth="1"
                />
                <text
                  x={sp.x + 121}
                  y={sp.y + 4}
                  textAnchor="middle"
                  fill={highlightConnect ? '#E0F5FC' : '#A3A3A3'}
                  fontSize="11"
                  letterSpacing="0.08em"
                  className="font-mono-identia"
                >
                  SHAREPOINT · DECKS
                </text>
              </g>

              {/* 2. Top-Right Spoke (Highlighted Orange): Confluence */}
              <g>
                {!reducedMotion && inView && (highlightLink || highlightGovern) && (
                  <path
                    d={flatHexPath(conf.x, conf.y, 28, 5)}
                    fill="none"
                    stroke="#F7941E"
                    strokeWidth="1.2"
                  >
                    <animate attributeName="opacity" values="0.7;0" dur="1.8s" repeatCount="indefinite" />
                  </path>
                )}
                <path
                  d={flatHexPath(conf.x, conf.y, 21, 4)}
                  fill="#2B1B10"
                  stroke="#F7941E"
                  strokeWidth="1.5"
                />
                <foreignObject x={conf.x - 10} y={conf.y - 10} width="20" height="20">
                  <div className="w-full h-full flex items-center justify-center">
                    <ConfluenceLogo className="w-4 h-4" />
                  </div>
                </foreignObject>
                <path
                  d={chamferPillPath(conf.x + 28, conf.y - 16, 206, 32, 9)}
                  fill="#0D0C0B"
                  stroke="rgba(247,148,30,0.45)"
                  strokeWidth="1"
                />
                <text
                  x={conf.x + 131}
                  y={conf.y + 4}
                  textAnchor="middle"
                  fill="#FDE6C4"
                  fontSize="11"
                  letterSpacing="0.08em"
                  className="font-mono-identia"
                >
                  CONFLUENCE · RUNBOOK
                </text>
              </g>

              {/* 3. Mid-Left Spoke: OneDrive */}
              <g>
                <path
                  d={flatHexPath(drive.x, drive.y, 21, 4)}
                  fill="#181A1F"
                  stroke={highlightConnect ? '#4FC3E8' : 'rgba(255,255,255,0.22)'}
                  strokeWidth="1.25"
                />
                <foreignObject x={drive.x - 10} y={drive.y - 10} width="20" height="20">
                  <div className="w-full h-full flex items-center justify-center">
                    <OneDriveLogo className="w-4 h-4" />
                  </div>
                </foreignObject>
                <path
                  d={chamferPillPath(drive.x - 208, drive.y - 16, 180, 32, 9)}
                  fill="#0A0C0F"
                  stroke={highlightConnect ? 'rgba(79,195,232,0.55)' : 'rgba(255,255,255,0.16)'}
                  strokeWidth="1"
                />
                <text
                  x={drive.x - 118}
                  y={drive.y + 4}
                  textAnchor="middle"
                  fill={highlightConnect ? '#E0F5FC' : '#A3A3A3'}
                  fontSize="11"
                  letterSpacing="0.08em"
                  className="font-mono-identia"
                >
                  ONEDRIVE · Q4 OKRS
                </text>
              </g>

              {/* 4. Bottom-Left Spoke: Outlook */}
              <g>
                <path
                  d={flatHexPath(gmail.x, gmail.y, 21, 4)}
                  fill="#181A1F"
                  stroke={highlightGovern ? '#7AC143' : 'rgba(255,255,255,0.22)'}
                  strokeWidth="1.25"
                />
                <foreignObject x={gmail.x - 10} y={gmail.y - 10} width="20" height="20">
                  <div className="w-full h-full flex items-center justify-center">
                    <OutlookLogo className="w-4 h-4" />
                  </div>
                </foreignObject>
                <path
                  d={chamferPillPath(gmail.x - 222, gmail.y - 16, 194, 32, 9)}
                  fill="#0A0C0F"
                  stroke={highlightGovern ? 'rgba(122,193,67,0.5)' : 'rgba(255,255,255,0.16)'}
                  strokeWidth="1"
                />
                <text
                  x={gmail.x - 125}
                  y={gmail.y + 4}
                  textAnchor="middle"
                  fill={highlightGovern ? '#DCF5C6' : '#A3A3A3'}
                  fontSize="11"
                  letterSpacing="0.08em"
                  className="font-mono-identia"
                >
                  OUTLOOK · ENG THREADS
                </text>
              </g>

              {/* 5. Bottom-Right Spoke: Slack */}
              <g>
                <path
                  d={flatHexPath(slack.x, slack.y, 21, 4)}
                  fill="#181A1F"
                  stroke={highlightCite ? '#4FC3E8' : 'rgba(255,255,255,0.22)'}
                  strokeWidth="1.25"
                />
                <foreignObject x={slack.x - 10} y={slack.y - 10} width="20" height="20">
                  <div className="w-full h-full flex items-center justify-center">
                    <SlackLogo className="w-4 h-4" />
                  </div>
                </foreignObject>
                <path
                  d={chamferPillPath(slack.x + 28, slack.y - 16, 178, 32, 9)}
                  fill="#0A0C0F"
                  stroke={highlightCite ? 'rgba(79,195,232,0.55)' : 'rgba(255,255,255,0.16)'}
                  strokeWidth="1"
                />
                <text
                  x={slack.x + 117}
                  y={slack.y + 4}
                  textAnchor="middle"
                  fill={highlightCite ? '#E0F5FC' : '#A3A3A3'}
                  fontSize="11"
                  letterSpacing="0.08em"
                  className="font-mono-identia"
                >
                  SLACK · #DELIVERY
                </text>
              </g>

              {/* ============ OUTER RING NODES ============ */}

              {/* Outer Top-Left: Jira */}
              <g>
                <path
                  d={flatHexPath(jira.x, jira.y, 21, 4)}
                  fill="#121A26"
                  stroke="rgba(79,195,232,0.45)"
                  strokeWidth="1.4"
                />
                <foreignObject x={jira.x - 10} y={jira.y - 10} width="20" height="20">
                  <div className="w-full h-full flex items-center justify-center">
                    <JiraLogo className="w-4 h-4" />
                  </div>
                </foreignObject>
                <text
                  x={jira.x}
                  y={jira.y + 34}
                  textAnchor="middle"
                  fill="#737373"
                  fontSize="10"
                  letterSpacing="0.1em"
                  className="font-mono-identia"
                >
                  JIRA
                </text>
              </g>

              {/* Outer Top-Right: Verified Governance Approval */}
              <g>
                {!reducedMotion && inView && highlightGovern && (
                  <path
                    d={flatHexPath(approved.x, approved.y, 30, 5)}
                    fill="none"
                    stroke="#7AC143"
                    strokeWidth="1.4"
                  >
                    <animate attributeName="opacity" values="0.8;0" dur="1.7s" repeatCount="indefinite" />
                  </path>
                )}
                <path
                  d={flatHexPath(approved.x, approved.y, 20, 4)}
                  fill="#172411"
                  stroke="#7AC143"
                  strokeWidth="1.5"
                />
                <foreignObject x={approved.x - 10} y={approved.y - 10} width="20" height="20">
                  <div className="w-full h-full flex items-center justify-center text-[#9BE162]">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                </foreignObject>
                <path
                  d={chamferPillPath(approved.x + 26, approved.y - 16, 174, 32, 9)}
                  fill="#0A0C0F"
                  stroke={highlightGovern ? 'rgba(122,193,67,0.65)' : 'rgba(255,255,255,0.18)'}
                  strokeWidth="1"
                />
                <text
                  x={approved.x + 113}
                  y={approved.y + 4}
                  textAnchor="middle"
                  fill={highlightGovern ? '#C6F2A2' : '#B5B5B5'}
                  fontSize="11"
                  letterSpacing="0.08em"
                  className="font-mono-identia"
                >
                  APPROVED · v2.4
                </text>
              </g>

              {/* Outer Far-Right: Grounded AI Assistant */}
              <g>
                {!reducedMotion && inView && highlightCite && (
                  <path
                    d={flatHexPath(assistant.x, assistant.y, 40, 7)}
                    fill="none"
                    stroke="#4FC3E8"
                    strokeWidth="1.5"
                  >
                    <animate attributeName="opacity" values="0.85;0" dur="1.6s" repeatCount="indefinite" />
                  </path>
                )}
                <path
                  d={flatHexPath(assistant.x, assistant.y, 29, 5)}
                  fill="#0A0C0F"
                  stroke={highlightCite ? '#4FC3E8' : '#FFFFFF'}
                  strokeWidth="1.6"
                />
                <path
                  d={flatHexPath(assistant.x, assistant.y, 22, 4)}
                  fill={highlightCite ? '#0F2530' : '#FFFFFF'}
                  className="transition-colors duration-500"
                />
                <foreignObject x={assistant.x - 11} y={assistant.y - 11} width="22" height="22">
                  <div
                    className={`w-full h-full flex items-center justify-center transition-colors duration-500 ${
                      highlightCite ? 'text-[#4FC3E8]' : 'text-black'
                    }`}
                  >
                    <Sparkles className="w-4 h-4" />
                  </div>
                </foreignObject>
                <text
                  x={assistant.x}
                  y={assistant.y + 44}
                  textAnchor="middle"
                  fill={highlightCite ? '#7AD3F0' : '#8A8A8A'}
                  fontSize="10"
                  letterSpacing="0.1em"
                  className="font-mono-identia"
                >
                  AI ASSISTANT
                </text>
              </g>

              {/* Outer Bottom: RBAC Scoped Permissions */}
              <g>
                {!reducedMotion && inView && highlightGovern && (
                  <path
                    d={flatHexPath(rbac.x, rbac.y, 35, 6)}
                    fill="none"
                    stroke="#7AC143"
                    strokeWidth="1.4"
                  >
                    <animate attributeName="opacity" values="0.85;0" dur="1.6s" repeatCount="indefinite" />
                  </path>
                )}
                <path
                  d={flatHexPath(rbac.x, rbac.y, 26, 5)}
                  fill="#0A0C0F"
                  stroke={highlightGovern ? '#7AC143' : '#FFFFFF'}
                  strokeWidth="1.6"
                />
                <path
                  d={flatHexPath(rbac.x, rbac.y, 19, 4)}
                  fill={highlightGovern ? '#162810' : '#FFFFFF'}
                  className="transition-colors duration-500"
                />
                <foreignObject x={rbac.x - 10} y={rbac.y - 10} width="20" height="20">
                  <div
                    className={`w-full h-full flex items-center justify-center transition-colors duration-500 ${
                      highlightGovern ? 'text-[#9BE162]' : 'text-black'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                </foreignObject>
                <text
                  x={rbac.x + 38}
                  y={rbac.y + 4}
                  textAnchor="start"
                  fill={highlightGovern ? '#9BE162' : '#8A8A8A'}
                  fontSize="10"
                  letterSpacing="0.1em"
                  className="font-mono-identia"
                >
                  RBAC · SCOPED
                </text>
              </g>

              {/* ============ CENTER CORE HERO NODE ============ */}
              <g>
                {/* Soft Animated Ripple Ring around Core */}
                {!reducedMotion && inView && (
                  <path
                    d={flatHexPath(center.x, center.y, 78, 12)}
                    fill="none"
                    stroke={activeStage.accent}
                    strokeWidth="1.2"
                  >
                    <animate attributeName="opacity" values="0.55;0" dur="2.6s" repeatCount="indefinite" />
                  </path>
                )}

                {/* Outer White Chamfered Hexagon */}
                <path
                  d={flatHexPath(center.x, center.y, 67, 10)}
                  fill="#090B0E"
                  stroke="#FFFFFF"
                  strokeWidth="2.2"
                />

                {/* Inner Gradient Hexagon Backdrop */}
                <path
                  d={flatHexPath(center.x, center.y, 58, 8)}
                  fill="url(#atlas-center-bg)"
                  stroke="rgba(79,195,232,0.35)"
                  strokeWidth="1"
                />

                {/* Official ATLAS Cloud Mark centered inside the hero hexagon */}
                <foreignObject x={center.x - 38} y={center.y - 34} width="76" height="68">
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1">
                    <div
                      data-atlas-logo-tile="hex"
                      className="group/logo-tile w-12 h-12 rounded-xl border border-transparent bg-white/95 p-1.5 flex items-center justify-center shadow-[0_6px_20px_rgba(79,195,232,0.28)] transition-[background-color,border-color,box-shadow] duration-200 ease-out hover:bg-transparent hover:border-transparent hover:shadow-none cursor-pointer"
                    >
                      <GleanLogoMark className="w-full h-full" alt="1CH ATLAS" darkRevealOnHover />
                    </div>
                  </div>
                </foreignObject>

                {/* Center Label Pill below Hexagon */}
                <path
                  d={chamferPillPath(center.x - 102, center.y + 78, 204, 30, 9)}
                  fill="#080A0D"
                  stroke="rgba(255,255,255,0.75)"
                  strokeWidth="1.2"
                />
                <text
                  x={center.x}
                  y={center.y + 97}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="11.5"
                  fontWeight="500"
                  letterSpacing="0.1em"
                  className="font-mono-identia"
                >
                  1CH ATLAS · INDEX
                </text>
              </g>
            </svg>

            {/* Bottom 4-Stage Interactive Timeline Scrubber (matches original Lottie progress rail) */}
            <style>{`
              @keyframes atlasStageFill {
                from { transform: scaleX(0); }
                to { transform: scaleX(1); }
              }
            `}</style>
            <div className="relative z-10 w-full max-w-[920px] grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 mt-4 px-2">
              {STAGES.map((stage, idx) => {
                const isActive = idx === stageIdx;
                const isComplete = idx < stageIdx;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setStageIdx(idx)}
                    className="group text-left cursor-pointer focus:outline-none"
                  >
                    <div className="h-[2px] w-full bg-white/15 rounded-full overflow-hidden mb-2.5">
                      <div
                        key={isActive ? `active-${stageIdx}` : `idle-${idx}`}
                        className="h-full w-full rounded-full origin-left"
                        style={{
                          backgroundColor: stage.accent,
                          transform: isComplete || (isActive && reducedMotion) ? 'scaleX(1)' : 'scaleX(0)',
                          animation:
                            isActive && inView && !reducedMotion
                              ? `atlasStageFill ${STAGE_DURATION_MS}ms linear forwards`
                              : 'none',
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-mono-identia uppercase tracking-wider">
                      <span
                        className="transition-colors"
                        style={{ color: isActive ? stage.accent : 'rgba(255,255,255,0.4)' }}
                      >
                        {stage.step}
                      </span>
                      <span
                        className={`truncate transition-colors ${
                          isActive ? 'text-white' : 'text-neutral-400 group-hover:text-neutral-200'
                        }`}
                      >
                        {stage.label}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
};
