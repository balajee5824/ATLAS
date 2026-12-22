import React, { useState } from 'react';
import {
  BookOpen,
  Bot,
  Plug,
  Presentation,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { Reveal } from './Reveal';

interface UseCasesProps {
  onSelectUseCase?: (title: string) => void;
}

export const UseCases: React.FC<UseCasesProps> = ({ onSelectUseCase }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const cases = [
    {
      title: 'Internal AI Search',
      tagline: 'One search bar across every connected 1CloudHub tool.',
      Icon: Search,
      detail: 'Combine natural-language semantic ranking with full-text search, highlighted passages, direct source links, and role-based permission filtering.',
    },
    {
      title: 'AI Knowledge Assistant',
      tagline: 'Grounded internal answers with inline citations and source verification.',
      Icon: Bot,
      detail: 'Summarize lengthy documents and email threads, compare regional policies across 1CloudHub offices, and extract decisions from Teams and Slack conversations.',
    },
    {
      title: 'Centralized Knowledge Library',
      tagline: 'Upload, organize, and auto-classify approved 1CloudHub assets.',
      Icon: BookOpen,
      detail: 'Structured A–F taxonomy folders, AI metadata extraction, inline document preview, version history, duplicate detection, and department-level access controls.',
    },
    {
      title: 'Assemble Deck',
      tagline: 'Compile client-ready PowerPoint decks from approved 1CloudHub slides.',
      Icon: Presentation,
      detail: 'Search verified slide libraries across offerings and industries, preview thumbnails, reorder slides, and export a cohesive branded PowerPoint deck in seconds.',
    },
    {
      title: 'Tool Connectors & Sync',
      tagline: 'Synchronize Outlook, SharePoint, OneDrive, Teams, Slack, Jira, and Confluence.',
      Icon: Plug,
      detail: 'Sync approved sites, channels, folders, and mailboxes on a schedule with incremental indexing and preserved 1CloudHub source permissions.',
    },
    {
      title: 'Content Governance & Compliance',
      tagline: 'Draft → Review → Approval → Publish → Periodic Review.',
      Icon: ShieldCheck,
      detail: 'Assign internal owners and approvers, track freshness and review cycles, approve or request revisions, and maintain a complete internal audit trail.',
    },
  ];

  const rowAccents = [
    {
      hoverBorder: 'border-[#4FC3E8]/60',
      hex: 'text-[#4FC3E8]/20 group-hover:text-[#4FC3E8]/35',
      iconColor: 'text-[#0284C7]',
      learn: 'text-[#0284C7]',
      arrow: 'border-[#4FC3E8]/50 text-[#0284C7] group-hover:bg-[#0284C7] group-hover:border-[#0284C7] group-hover:text-white',
    },
    {
      hoverBorder: 'border-[#F7941E]/60',
      hex: 'text-[#F7941E]/20 group-hover:text-[#F7941E]/35',
      iconColor: 'text-[#DF7E0D]',
      learn: 'text-[#DF7E0D]',
      arrow: 'border-[#F7941E]/50 text-[#DF7E0D] group-hover:bg-[#F7941E] group-hover:border-[#F7941E] group-hover:text-white',
    },
    {
      hoverBorder: 'border-[#7AC143]/60',
      hex: 'text-[#7AC143]/20 group-hover:text-[#7AC143]/35',
      iconColor: 'text-[#4E8B22]',
      learn: 'text-[#4E8B22]',
      arrow: 'border-[#7AC143]/50 text-[#4E8B22] group-hover:bg-[#7AC143] group-hover:border-[#7AC143] group-hover:text-white',
    },
    {
      hoverBorder: 'border-[#B5842E]/60',
      hex: 'text-[#B5842E]/20 group-hover:text-[#B5842E]/35',
      iconColor: 'text-[#8F651D]',
      learn: 'text-[#8F651D]',
      arrow: 'border-[#B5842E]/50 text-[#8F651D] group-hover:bg-[#B5842E] group-hover:border-[#B5842E] group-hover:text-white',
    },
    {
      hoverBorder: 'border-[#4FC3E8]/60',
      hex: 'text-[#4FC3E8]/20 group-hover:text-[#4FC3E8]/35',
      iconColor: 'text-[#0284C7]',
      learn: 'text-[#0284C7]',
      arrow: 'border-[#4FC3E8]/50 text-[#0284C7] group-hover:bg-[#0284C7] group-hover:border-[#0284C7] group-hover:text-white',
    },
    {
      hoverBorder: 'border-[#7AC143]/60',
      hex: 'text-[#7AC143]/20 group-hover:text-[#7AC143]/35',
      iconColor: 'text-[#4E8B22]',
      learn: 'text-[#4E8B22]',
      arrow: 'border-[#7AC143]/50 text-[#4E8B22] group-hover:bg-[#7AC143] group-hover:border-[#7AC143] group-hover:text-white',
    },
  ];

  return (
    <section id="use-cases" className="py-20 md:py-32 bg-[#f1eeee] border-t border-black/10 scroll-mt-24">
      <div className="max-w-[1440px] mx-auto px-4 md:px-8">
        {/* Title */}
        <Reveal className="mb-12 md:mb-16">
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-normal leading-[1.12] tracking-[-0.025em] text-black max-w-3xl">
            Core internal modules. <br />
            <strong className="text-[#0284C7] font-normal">
              Everything 1CloudHub teams need to find, verify, and govern knowledge.
            </strong>
          </h2>
        </Reveal>

        {/* Stacked Cards */}
        <div className="space-y-3">
          {cases.map((c, idx) => {
            const accent = rowAccents[idx % rowAccents.length];
            const Icon = c.Icon;
            return (
              <Reveal key={c.title} delayMs={idx * 60} y={18}>
                <button
                  type="button"
                  onClick={() => onSelectUseCase && onSelectUseCase(c.title)}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx(null)}
                  className={`group relative w-full text-left rounded-2xl p-6 md:p-8 transition-colors duration-200 cursor-pointer border ${
                    hoveredIdx === idx
                      ? `bg-white ${accent.hoverBorder}`
                      : 'bg-white/70 hover:bg-white border-black/8'
                  }`}
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-8 items-center">
                    {/* Icon & Title */}
                    <div className="md:col-span-6 flex items-center gap-4">
                      <div className="relative w-12 h-12 flex items-center justify-center shrink-0">
                        <svg
                          aria-hidden="true"
                          fill="none"
                          viewBox="0 0 48 48"
                          className={`absolute inset-0 w-full h-full transition-colors ${accent.hex}`}
                        >
                          <path
                            fill="currentColor"
                            d="M17.03 3.22H30.97Q35.47 3.22 37.65 7.16L44.77 20.06Q46.95 24 44.77 27.94L37.65 40.84Q35.47 44.78 30.97 44.78H17.03Q12.53 44.78 10.35 40.84L3.23 27.94Q1.05 24 3.23 20.06L10.35 7.16Q12.53 3.22 17.03 3.22Z"
                          />
                        </svg>
                        <Icon className={`relative z-10 w-5 h-5 ${accent.iconColor}`} strokeWidth={1.75} />
                      </div>

                      <span className="text-xl md:text-2xl font-normal text-black">
                        {c.title}
                      </span>
                    </div>

                    {/* Subtitle / Tagline */}
                    <div className="md:col-span-4">
                      <span className="block text-sm md:text-base text-neutral-600 font-normal leading-relaxed">
                        {c.tagline}
                      </span>
                    </div>

                    {/* Action Arrow */}
                    <div className="md:col-span-2 flex justify-end">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs uppercase tracking-wider font-mono-identia opacity-100 md:opacity-0 md:group-hover:opacity-100 atlas-touch-reveal transition-opacity font-medium ${accent.learn}`}>
                          Open
                        </span>
                        <div className={`w-10 h-10 rounded-full border flex items-center justify-center transition-colors ${accent.arrow}`}>
                          <svg
                            fill="none"
                            viewBox="0 0 16 16"
                            className="w-4 h-4 text-current transition-transform group-hover:translate-x-0.5"
                          >
                            <path
                              fill="currentColor"
                              d="M7.46973 1.46967C7.76262 1.17678 8.23738 1.17678 8.53027 1.46967L14.5303 7.46967C14.5787 7.51807 14.616 7.57314 14.6484 7.62983C14.664 7.65698 14.6803 7.68369 14.6924 7.71283C14.7131 7.76283 14.7279 7.81454 14.7373 7.86713C14.745 7.91027 14.75 7.95458 14.75 7.99994C14.75 8.04466 14.7448 8.08824 14.7373 8.1308C14.7279 8.18375 14.7132 8.23574 14.6924 8.28608C14.6715 8.33644 14.6451 8.38355 14.6143 8.42768C14.5893 8.46339 14.5621 8.49834 14.5303 8.53022L8.53027 14.5302C8.23739 14.8231 7.76261 14.8231 7.46973 14.5302C7.17684 14.2373 7.17686 13.7626 7.46973 13.4697L11.3359 9.6035C11.6509 9.28852 11.4278 8.74994 10.9823 8.74994H2C1.58581 8.74994 1.25003 8.41413 1.25 7.99994C1.25 7.58573 1.58579 7.24994 2 7.24994H10.9823C11.4278 7.24994 11.6509 6.71137 11.3359 6.39639L7.46973 2.53022C7.17684 2.23733 7.17686 1.76257 7.46973 1.46967Z"
                            />
                          </svg>
                        </div>
                      </div>
                    </div>
                  </div>

                  {hoveredIdx === idx && (
                    <span className="block mt-4 pt-4 border-t border-black/5 text-xs text-neutral-600">
                      {c.detail}
                    </span>
                  )}
                </button>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
};
