import React, { useEffect, useRef } from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { GoogleDocsIcon, SharePointLogo } from '../hub/sourceMeta';
import { Reveal } from './Reveal';

interface CapabilitiesProps {
  onOpenContact?: () => void;
}

interface CapabilityVideoSource {
  src: string;
  type: string;
}

interface CapabilityItem {
  id: string;
  title: string;
  description: string;
  sources?: CapabilityVideoSource[];
  poster?: string;
  customVisual?: 'ai-assistant';
}

const AiAssistantCardMockup: React.FC = () => (
  <div
    data-testid="capability-mockup-ai-assistant"
    className="w-full h-full bg-[#090D12] relative flex flex-col justify-between p-3.5 sm:p-4 select-none overflow-hidden"
    style={{
      backgroundImage:
        'radial-gradient(circle at 85% 15%, rgba(122, 193, 67, 0.16), transparent 46%), radial-gradient(circle at 15% 88%, rgba(79, 195, 232, 0.14), transparent 50%)',
    }}
  >
    {/* Compact top bar */}
    <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="w-5 h-5 rounded-md bg-[#7AC143]/15 border border-[#7AC143]/40 flex items-center justify-center shrink-0">
          <Sparkles className="w-3 h-3 text-[#7AC143]" />
        </span>
        <span className="text-[11px] font-mono-identia uppercase tracking-wider text-white/85 truncate">
          1CH ATLAS Assistant
        </span>
      </div>
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#7AC143]/15 border border-[#7AC143]/35 text-[10px] font-medium text-[#9BE162] shrink-0">
        <CheckCircle2 className="w-2.5 h-2.5" />
        Grounded
      </span>
    </div>

    {/* Chat Exchange */}
    <div className="flex flex-col gap-2.5 my-auto py-1.5">
      {/* User Question */}
      <div className="flex justify-end">
        <div className="max-w-[88%] rounded-xl rounded-br-sm bg-[#4FC3E8]/15 border border-[#4FC3E8]/35 px-3 py-1.5 text-[11px] sm:text-xs text-white/95 leading-snug">
          What&apos;s our Q4 1CH ATLAS adoption target?
        </div>
      </div>

      {/* Grounded AI Answer */}
      <div className="rounded-xl rounded-tl-sm bg-white/[0.06] border border-white/12 px-3 py-2.5 space-y-2">
        <p className="text-[11px] sm:text-[11.5px] text-neutral-200 leading-relaxed">
          Our Q4 2026 target is{' '}
          <strong className="text-white font-semibold">&ge; 90% internal adoption</strong>{' '}
          across 1CloudHub{' '}
          <span className="inline-flex items-center justify-center px-1 py-0.2 rounded bg-[#4FC3E8]/20 text-[#7AD3F0] font-mono-identia text-[9px] align-baseline">
            [1]
          </span>
          . Regional hubs are tracking at{' '}
          <strong className="text-[#9BE162] font-semibold">91%</strong> across Singapore,
          Malaysia, and Philippines{' '}
          <span className="inline-flex items-center justify-center px-1 py-0.2 rounded bg-[#7AC143]/20 text-[#9BE162] font-mono-identia text-[9px] align-baseline">
            [2]
          </span>
          .
        </p>

        {/* Inline Citation Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/10">
          <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-black/55 border border-white/12 text-[10px] text-neutral-200 max-w-full">
            <GoogleDocsIcon className="w-3 h-3 shrink-0" />
            <span className="truncate font-medium">1CloudHub Quarterly Goals Q4 2026 OKRs</span>
            <span className="text-[#9BE162] shrink-0">· Updated Today</span>
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-black/55 border border-white/12 text-[10px] text-neutral-300">
            <SharePointLogo className="w-3 h-3 shrink-0" />
            <span className="truncate">Internal Governance Scorecard</span>
          </span>
        </div>
      </div>
    </div>
  </div>
);

export const Capabilities: React.FC<CapabilitiesProps> = () => {
  const sectionRef = useRef<HTMLElement>(null);

  const capabilities: CapabilityItem[] = [
    {
      id: 'graph',
      title: 'Unified Internal Search',
      description:
        'Search naturally across 1CloudHub’s SharePoint, Teams, Slack, Google Drive, Gmail, Jira, Confluence, and Knowledge Library with permission-aware ranking.',
      sources: [
        { src: '/videos/graph-intelligence.h264.mp4', type: 'video/mp4' },
        { src: '/videos/graph-intelligence.av1.mp4', type: 'video/mp4; codecs="av01.0.09M.10"' },
      ],
      poster:
        'https://cdn.prod.website-files.com/6ad09f50c697a8023a2fd3b1/6af193e7aeb146375c42bec4_identia-graph-intelligence-1920.webp',
    },
    {
      id: 'profile',
      title: 'AI Knowledge Assistant',
      description:
        'Ask internal questions and receive verified answers with inline citations, policy comparisons, and meeting summaries — grounded strictly in approved 1CloudHub records.',
      customVisual: 'ai-assistant',
    },
    {
      id: 'match',
      title: 'Content Governance',
      description:
        'Maintain clear document ownership, Draft-to-Publish approvals, full version history, periodic review schedules, and complete internal audit trails.',
      sources: [{ src: '/videos/match-intelligence.mp4', type: 'video/mp4' }],
      poster:
        'https://cdn.prod.website-files.com/6ad09f50c697a8023a2fd3b1/6af320c53a54a437037f92b8_identia-match-intelligence-1014.webp',
    },
  ];

  // Ensure capability videos play smoothly whenever visible in viewport
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;

    const videos = Array.from(section.querySelectorAll('video'));
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(({ target, isIntersecting }) => {
          const v = target as HTMLVideoElement;
          if (isIntersecting) {
            v.muted = true;
            v.play().catch(() => {});
          } else {
            v.pause();
          }
        });
      },
      { rootMargin: '250px 0px' }
    );

    videos.forEach((v) => observer.observe(v));
    return () => observer.disconnect();
  }, []);

  const cardAccents = [
    {
      border: 'border-[#4FC3E8]/35 group-hover:border-[#4FC3E8]',
      bar: 'bg-[#4FC3E8]',
      titleHover: 'group-hover:text-[#4FC3E8]',
    },
    {
      border: 'border-[#7AC143]/35 group-hover:border-[#7AC143]',
      bar: 'bg-[#7AC143]',
      titleHover: 'group-hover:text-[#7AC143]',
    },
    {
      border: 'border-[#F7941E]/35 group-hover:border-[#F7941E]',
      bar: 'bg-gradient-to-r from-[#F7941E] to-[#B5842E]',
      titleHover: 'group-hover:text-[#F7941E]',
    },
  ];

  return (
    <section ref={sectionRef} id="capabilities" className="bg-black text-white py-20 md:py-32 border-t border-[#4FC3E8]/20 scroll-mt-16">
      <div className="max-w-[1440px] mx-auto px-4 md:px-8">
        {/* Section Header */}
        <Reveal className="flex flex-col md:flex-row md:items-end justify-between mb-16 md:mb-24 gap-8">
          <div className="max-w-3xl">
            <h2 className="text-3xl sm:text-4xl md:text-5xl lg:text-[3.25rem] font-normal leading-[1.12] tracking-[-0.025em]">
              Three pillars. One internal platform. <br />
              <strong className="text-[#7AC143] font-normal">
                All running on 1CloudHub&apos;s unified knowledge index.
              </strong>
            </h2>
          </div>

          <div>
            <a
              href="#use-cases"
              className="inline-flex items-center px-5 py-3 rounded-[10px] bg-[#4FC3E8] text-black text-sm font-medium hover:bg-[#7AD3F0] transition-colors cursor-pointer whitespace-nowrap"
            >
              Explore modules
            </a>
          </div>
        </Reveal>

        {/* 3 Feature Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 lg:gap-10">
          {capabilities.map((cap, idx) => {
            const accent = cardAccents[idx % cardAccents.length];
            return (
              <Reveal key={cap.id} delayMs={idx * 90} y={24} className="group flex flex-col">
                {/* Visual Frame */}
                <div className={`relative aspect-[16/10] rounded-2xl overflow-hidden bg-black border transition-colors duration-300 mb-6 ${accent.border}`}>
                  <div className={`absolute inset-x-0 top-0 h-[3px] z-10 ${accent.bar}`} />
                  {cap.customVisual === 'ai-assistant' ? (
                    <AiAssistantCardMockup />
                  ) : (
                    <video
                      data-testid={`capability-video-${cap.id}`}
                      autoPlay
                      loop
                      muted
                      playsInline
                      preload="auto"
                      poster={cap.poster}
                      className="w-full h-full object-cover"
                    >
                      {(cap.sources || []).map((s) => (
                        <source key={s.src} src={s.src} type={s.type} />
                      ))}
                    </video>
                  )}
                </div>

                {/* Card Text */}
                <div className="space-y-2.5">
                  <div className={`w-8 h-[3px] rounded-full ${accent.bar}`} />
                  <h3 className={`text-xl md:text-2xl font-normal text-white transition-colors ${accent.titleHover}`}>
                    {cap.title}
                  </h3>
                  <p className="text-sm md:text-base text-neutral-300 leading-relaxed font-normal">
                    {cap.description}
                  </p>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
};
