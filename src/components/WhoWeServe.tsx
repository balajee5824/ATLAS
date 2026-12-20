import React from 'react';
import { Chip } from './Chip';
import { Reveal } from './Reveal';

export const WhoWeServe: React.FC = () => {
  const industries = [
    {
      id: 'fintech',
      num: 1,
      name: 'Engineering & IT',
      description: 'Find 1CloudHub architecture runbooks, incident post-mortems, and Confluence specs alongside Slack engineering threads.',
      svg: (
        <svg
          className="w-full h-auto max-h-36 text-black transition-colors"
          viewBox="0 0 181 154"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        >
          <path d="M100.7 99.8C103.5 99.8 106 101.2 107.5 103.5L119.5 122.4C121.1 125 121.1 128.3 119.5 131L107.5 149.8C106 152.1 103.5 153.5 100.7 153.5L81 153.5C78.3 153.5 75.8 152.1 74.3 149.9L61.7 130.4C59.9 127.7 59.9 124.2 61.8 121.5L74.3 103.3C75.8 101.1 78.3 99.8 80.9 99.8L100.7 99.8Z" />
          <path d="M108.3 72C111 72 113.6 73.4 115.1 75.7L135.9 108.5C137.6 111.1 137.6 114.4 135.9 117.1C128.2 129.2 122.9 137.5 115.1 149.8C113.6 152.1 111 153.5 108.3 153.5L73.9 153.5C71.2 153.5 68.7 152.1 67.2 149.9L45.2 116.2C43.4 113.5 43.5 109.9 45.3 107.3L67.2 75.5C68.7 73.3 71.2 72 73.8 72L108.3 72Z" />
          <path d="M117.5 38.4C120.2 38.4 122.8 39.8 124.2 42.1L155.8 91.7C157.4 94.3 157.4 97.6 155.8 100.2L124.2 149.8C122.8 152.1 120.2 153.5 117.5 153.5L65.3 153.5C62.6 153.5 60.1 152.1 58.6 149.9L25.3 98.9C23.6 96.2 23.6 92.7 25.5 90L58.6 41.9C60.1 39.7 62.6 38.4 65.2 38.4L117.5 38.4Z" />
          <path
            strokeDasharray="4 4"
            className="text-neutral-400"
            d="M127.8 .5C130.6 .5 133.1 1.9 134.6 4.2L178.2 72.7C179.9 75.3 179.9 78.7 178.2 81.3L134.6 149.8C133.1 152.1 130.6 153.5 127.8 153.5L55.6 153.5C52.9 153.5 50.4 152.1 48.9 149.9L2.9 79.5C1.2 76.8 1.2 73.2 3 70.6L48.9 4C50.4 1.8 52.8 .5 55.5 .5L127.8 .5Z"
          />
        </svg>
      ),
    },
    {
      id: 'financial',
      num: 2,
      name: 'Legal & Compliance',
      description: 'Maintain audited internal policy versions, scheduled regulatory reviews, and strictly scoped confidentiality access.',
      svg: (
        <svg
          className="w-full h-auto max-h-36 text-black transition-colors"
          viewBox="0 0 156 152"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        >
          <path d="M.5 74.4C.5 73.3 1.1 72.3 2.1 71.8C6.1 69.8 8.8 68.4 12.9 66.4C13.7 66 14.6 66 15.5 66.4L26.3 71.8C27.2 72.3 27.8 73.3 27.8 74.4C27.8 104.3 27.8 112.9 27.8 142.8C27.8 143.9 27.2 144.9 26.3 145.4L15.2 151.1C14.3 151.6 13.3 151.5 12.5 151.1L2 145.4C1.1 144.9 .5 144 .5 142.9V74.4Z" />
          <path d="M32.2 39.4C32.2 38.4 32.7 37.5 33.5 37L44.3 30.1C45.2 29.5 46.4 29.5 47.4 30.1L58.2 37C59 37.5 59.5 38.4 59.5 39.4V140.7C59.5 141.7 59 142.6 58.2 143.1L47.1 150.4C46.1 151 44.8 151 43.9 150.4L33.4 143.1C32.6 142.6 32.2 141.7 32.2 140.8V39.4Z" />
          <path d="M63.8 109.4C63.8 108.4 64.3 107.5 65.2 107L76 100.1C76.9 99.5 78.1 99.5 79 100.1L89.8 107C90.7 107.5 91.2 108.4 91.2 109.4V140.7C91.2 141.7 90.7 142.6 89.9 143.1L78.8 150.4C77.8 151 76.5 151 75.6 150.4L65.1 143.1C64.3 142.6 63.8 141.7 63.8 140.8L63.8 109.4Z" />
          <path
            strokeDasharray="4 4"
            className="text-neutral-400"
            d="M63.8 68.6C63.8 68.2 64 67.9 64.3 67.7L77 59.7C77.3 59.5 77.7 59.5 78 59.7L90.7 67.7C91 67.9 91.2 68.2 91.2 68.6V100.7C91.2 101.5 90.3 102 89.6 101.5L77.7 94C77.4 93.8 76.9 93.8 76.6 94L65.4 101.5C64.7 101.9 63.8 101.4 63.8 100.6L63.8 68.6Z"
          />
          <path d="M95.5 11.3C95.5 10.3 95.9 9.5 96.7 8.9L107.5 1.2C108.5 .5 109.8 .5 110.8 1.2L121.6 8.9C122.4 9.5 122.8 10.3 122.8 11.3V139.7C122.8 140.6 122.4 141.5 121.7 142L110.6 150.2C109.5 150.9 108.1 150.9 107.1 150.1L96.6 142C95.9 141.5 95.5 140.6 95.5 139.7V11.3Z" />
          <path d="M127.5 74.4C127.5 73.3 128.1 72.3 129.1 71.8C133.1 69.8 135.8 68.4 139.9 66.4C140.7 66 141.7 66 142.5 66.4L153.3 71.8C154.2 72.3 154.8 73.3 154.8 74.4C154.8 104.3 154.8 112.9 154.8 142.8C154.8 143.9 154.2 144.9 153.3 145.4L142.2 151.1C141.3 151.6 140.3 151.5 139.5 151.1L129 145.4C128.1 144.9 127.5 144 127.5 142.9V74.4Z" />
        </svg>
      ),
    },
    {
      id: 'telecom',
      num: 3,
      name: 'Operations & PMO',
      description: 'Coordinate regional SOPs, internal onboarding playbooks, and cross-functional decisions across 1CloudHub offices.',
      svg: (
        <svg
          className="w-full h-auto max-h-36 text-black transition-colors"
          viewBox="0 0 210 210"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        >
          <path
            strokeDasharray="4 4"
            className="text-neutral-400"
            d="M149.1 159.4C150.7 160.9 150.7 163.5 149 164.9C143.5 169.8 137.1 173.8 130.3 176.7C122.2 180 113.5 181.7 104.7 181.7C95.9 181.7 87.2 180 79.1 176.7C72.3 173.8 65.9 169.8 60.4 164.9C58.7 163.5 58.7 160.9 60.3 159.4L101.9 117.8C103.4 116.2 106 116.2 107.5 117.8L149.1 159.4Z"
          />
          <circle cx="104.7" cy="107.5" r="17.4" />
          <circle cx="104.7" cy="107.5" r="37.8" />
          <circle cx="104.7" cy="107.5" r="57.6" />
          <path d="M32.1 119.1C34.8 132.5 41.1 144.9 50.3 154.9C51.4 156.1 53.3 156.1 54.5 154.9L102.6 106.8C103.8 105.7 105.7 105.7 106.8 106.8L154.9 154.9C156.1 156.1 158 156.1 159.1 154.9C168.4 144.9 174.7 132.5 177.3 119.1C180.2 104.8 178.7 89.9 173.1 76.4C167.5 62.8 158 51.3 145.8 43.1C133.7 35 119.3 30.7 104.7 30.7C90.1 30.7 75.7 35 63.6 43.1C51.4 51.3 41.9 62.8 36.3 76.4C30.7 89.9 29.2 104.8 32.1 119.1Z" />
        </svg>
      ),
    },
    {
      id: 'insurance',
      num: 4,
      name: 'Sales & Solutions',
      description: 'Prepare accurate proposals, security responses, and regional briefs directly from approved 1CloudHub records.',
      svg: (
        <svg
          className="w-full h-auto max-h-36 text-black transition-colors"
          viewBox="0 0 158 152"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        >
          <path d="M95.7 75.5C95.7 78.2 94.3 80.6 92 82.1L51.8 107.7C49.2 109.4 45.9 109.4 43.3 107.8L4.3 83.9C1.9 82.4 .4 79.7 .5 76.9L1.3 36.5C1.4 33.8 2.7 31.4 4.9 29.9L46.3 2.9C49 1.1 52.5 1.2 55.2 2.9L93 28.1C95.3 29.6 96.6 32.2 96.5 34.9L95.7 75.5Z" />
          <path
            strokeDasharray="4 4"
            className="text-neutral-400"
            d="M156.2 117.1C156.1 119.8 154.8 122.2 152.5 123.7L112.2 149.3C109.6 151 106.3 151 103.7 149.4L64.8 125.5C62.4 124 60.9 121.3 61 118.5L61.8 78.1C61.8 75.4 63.2 73 65.4 71.5L106.8 44.5C109.5 42.7 112.9 42.8 115.6 44.5L153.4 69.7C155.7 71.2 157.1 73.8 157 76.5L156.2 117.1Z"
          />
        </svg>
      ),
    },
    {
      id: 'government',
      num: 5,
      name: 'People & Leadership',
      description: 'Speed up employee onboarding, spot recurring internal knowledge gaps, and monitor company content health.',
      svg: (
        <svg
          className="w-full h-auto max-h-36 text-black transition-colors"
          viewBox="0 0 152 149"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        >
          <path d="M74.5 41C75.3 41.4 76.1 41.4 76.9 41L96.2 30.8C97 30.3 97.5 29.5 97.5 28.6V3C97.5 1.6 96.4 .5 95 .5C82.6 .5 68.8 .5 56.3 .5C55 .5 53.9 1.6 53.9 3V28.6C53.9 29.5 54.4 30.3 55.2 30.8L74.5 41Z" />
          <path d="M104.1 56.7C104.1 57.6 104.6 58.3 105.3 58.8L123.8 70.4C124.6 70.9 125.6 70.9 126.4 70.4L148.5 57.7C149.7 57 150.1 55.4 149.4 54.2C143.2 43.4 136.3 31.5 130.1 20.7C129.4 19.5 127.9 19.1 126.7 19.8L104.6 32.6C103.8 33.1 103.3 33.9 103.3 34.9L104.1 56.7Z" />
          <path d="M105.3 90.2C104.6 90.7 104.1 91.4 104.1 92.2L103.3 114.1C103.3 115 103.7 115.9 104.5 116.4L126.7 129.2C127.9 129.8 129.4 129.4 130.1 128.2C136.3 117.4 143.2 105.5 149.4 94.7C150.1 93.5 149.7 92 148.5 91.3L126.4 78.5C125.6 78.1 124.6 78.1 123.8 78.6L105.3 90.2Z" />
          <path d="M74.5 108C75.3 107.6 76.1 107.6 76.9 108L96.2 118.2C97 118.7 97.5 119.5 97.5 120.4V146C97.5 147.4 96.4 148.5 95 148.5H56.4C55 148.5 53.9 147.4 53.9 146V120.4C53.9 119.5 54.4 118.7 55.2 118.2L74.5 108Z" />
          <path d="M46.1 90.2C46.8 90.7 47.2 91.4 47.3 92.2L48.1 114.1C48.1 115 47.6 115.9 46.8 116.4L24.7 129.2C23.5 129.9 22 129.4 21.3 128.2L1.9 94.7C1.2 93.5 1.7 92 2.8 91.3L25 78.5C25.8 78.1 26.8 78.1 27.6 78.6L46.1 90.2Z" />
          <path d="M47.3 56.7C47.2 57.6 46.8 58.3 46.1 58.8L27.6 70.4C26.8 70.9 25.8 70.9 25 70.4L2.8 57.7C1.7 57 1.2 55.4 1.9 54.2L21.3 20.7C22 19.5 23.5 19.1 24.7 19.8L46.8 32.6C47.6 33.1 48.1 33.9 48.1 34.9L47.3 56.7Z" />
          <path
            strokeDasharray="4 4"
            className="text-neutral-400"
            d="M77.1 45.9L93.7 37.1C95.4 36.2 98.1 37.4 98.1 39.7L98.1 59.8C98.1 61 98.7 61.9 99.7 62.5L116.1 71.4C118 72.4 118 75.6 116.1 76.6L99.7 85.5C98.7 86 98.1 87.1 98.1 88.2L98.1 108.5C98.1 110.8 95.4 112 93.7 111.1L77.1 102.3C76.2 101.8 75.2 101.8 74.3 102.3L57.7 111.1C56 112 53.3 110.8 53.3 108.5L53.3 89C53.3 87.9 52.7 87 51.8 86.4L34.9 76.7C33.2 75.7 33.2 72.5 34.9 71.5L51.8 61.8C52.7 61.2 53.3 60.2 53.3 59.2L53.3 39.7C53.3 37.4 56 36.2 57.7 37.1L74.3 45.9C75.2 46.3 76.2 46.3 77.1 45.9Z"
          />
        </svg>
      ),
    },
  ];

  const cardAccents = [
    {
      border: 'border-black/10 hover:border-[#4FC3E8]',
      svg: 'text-[#0284C7]',
      chip: 'text-[#0284C7]',
      topBar: 'bg-[#4FC3E8]',
    },
    {
      border: 'border-black/10 hover:border-[#B5842E]',
      svg: 'text-[#9A6E22]',
      chip: 'text-[#8F651D]',
      topBar: 'bg-[#B5842E]',
    },
    {
      border: 'border-black/10 hover:border-[#7AC143]',
      svg: 'text-[#4E8B22]',
      chip: 'text-[#4E8B22]',
      topBar: 'bg-[#7AC143]',
    },
    {
      border: 'border-black/10 hover:border-[#F7941E]',
      svg: 'text-[#DF7E0D]',
      chip: 'text-[#DF7E0D]',
      topBar: 'bg-[#F7941E]',
    },
    {
      border: 'border-black/10 hover:border-[#4FC3E8]',
      svg: 'text-[#0284C7]',
      chip: 'text-[#0284C7]',
      topBar: 'bg-[#4FC3E8]',
    },
  ];

  return (
    <section id="who-we-serve" className="py-20 md:py-32 bg-[#f1eeee] border-t border-black/10 scroll-mt-24">
      <div className="max-w-[1440px] mx-auto px-4 md:px-8">
        {/* Header */}
        <Reveal className="mb-12 md:mb-16">
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-normal tracking-[-0.025em] text-black">
            Built for 1CloudHub teams
          </h2>
        </Reveal>

        {/* 5 Industry Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6">
          {industries.map((ind, idx) => {
            const accent = cardAccents[idx % cardAccents.length];
            return (
              <Reveal
                key={ind.id}
                delayMs={idx * 70}
                y={22}
                className={`group relative overflow-hidden flex flex-col justify-between bg-white rounded-2xl p-6 border transition-colors duration-200 ${accent.border}`}
              >
                <div className={`absolute inset-x-0 top-0 h-[3px] ${accent.topBar}`} />
                {/* Illustration Canvas */}
                <div className={`w-full aspect-[4/3] flex items-center justify-center p-2 mb-6 transition-transform duration-500 ease-out group-hover:-translate-y-1 group-hover:scale-[1.03] [&_svg]:text-current ${accent.svg}`}>
                  {ind.svg}
                </div>

                {/* Number and Label */}
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <Chip variant="right-side" className={accent.chip}>{ind.num}</Chip>
                    <h3 className="font-medium text-base text-black">
                      {ind.name}
                    </h3>
                  </div>
                  <p className="text-xs text-neutral-600 font-normal leading-relaxed mt-2">
                    {ind.description}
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
