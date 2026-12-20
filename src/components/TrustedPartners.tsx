import React from 'react';
import {
  ConfluenceLogo,
  FigmaLogo,
  GmailLogo,
  GoogleDriveLogo,
  JiraLogo,
  SharePointLogo,
  SlackLogo,
  TeamsLogo,
} from '../hub/sourceMeta';

export const TrustedPartners: React.FC = () => {
  const integrations: Array<{
    name: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { name: 'Microsoft SharePoint', Icon: SharePointLogo },
    { name: 'Slack', Icon: SlackLogo },
    { name: 'Google Drive', Icon: GoogleDriveLogo },
    { name: 'Gmail', Icon: GmailLogo },
    { name: 'Confluence', Icon: ConfluenceLogo },
    { name: 'Jira', Icon: JiraLogo },
    { name: 'Microsoft Teams', Icon: TeamsLogo },
    { name: 'Figma', Icon: FigmaLogo },
  ];

  const stats = [
    { value: '11+', label1: 'Connected', label2: '1CloudHub tools', colorClass: 'text-[#0284C7]', barClass: 'bg-[#4FC3E8]' },
    { value: '100%', label1: 'Permission-aware', label2: 'search index', colorClass: 'text-[#4E8B22]', barClass: 'bg-[#7AC143]' },
    { value: '<250ms', label1: 'Semantic', label2: 'retrieval', colorClass: 'text-[#DF7E0D]', barClass: 'bg-[#F7941E]' },
    { value: '5-Stage', label1: 'Document review', label2: 'lifecycle', colorClass: 'text-[#9A6E22]', barClass: 'bg-[#B5842E]' },
  ];

  return (
    <section className="py-12 md:py-16 overflow-hidden">
      <div className="max-w-[1440px] mx-auto px-4 md:px-8">
        {/* Section Title */}
        <h2 className="text-center text-xs md:text-sm uppercase tracking-widest text-[#0284C7] font-mono-identia mb-8">
          Connects the Tools You Already Use
        </h2>

        {/* Marquee Row */}
        <div className="relative w-full overflow-hidden">
          <div className="flex w-max items-center gap-14 md:gap-20 animate-marquee py-3">
            {[...integrations, ...integrations, ...integrations].map((tool, idx) => {
              const Icon = tool.Icon;
              return (
                <div
                  key={`${tool.name}-${idx}`}
                  className="group flex items-center gap-2.5 h-8 md:h-10 opacity-75 hover:opacity-100 transition-opacity duration-300 select-none shrink-0"
                >
                  <Icon className="w-6 h-6 md:w-7 md:h-7 shrink-0 grayscale opacity-85 group-hover:grayscale-0 group-hover:opacity-100 transition-all duration-300" />
                  <span className="text-base md:text-lg font-medium tracking-[-0.02em] text-neutral-800 whitespace-nowrap">
                    {tool.name}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Stats Grid */}
        <div className="mt-16 md:mt-24 pt-12 border-t border-black/10">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-6">
            {stats.map((stat, idx) => (
              <div
                key={idx}
                className="flex flex-col justify-between py-2"
              >
                <div className={`w-10 h-1 rounded-full mb-4 ${stat.barClass}`} />
                <div className={`text-4xl md:text-5xl lg:text-6xl font-normal tracking-tight ${stat.colorClass}`}>
                  {stat.value}
                </div>
                <div className="mt-3 text-base md:text-lg text-neutral-600 font-normal leading-snug">
                  <div>{stat.label1}</div>
                  <div>{stat.label2}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
