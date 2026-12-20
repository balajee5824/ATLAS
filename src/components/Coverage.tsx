import React from 'react';
import { Chip } from './Chip';
import { Reveal } from './Reveal';

const fivePointStar = (cx: number, cy: number, outerR: number, innerR: number): string => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
};

const nPointStar = (
  cx: number,
  cy: number,
  points: number,
  outerR: number,
  innerR: number
): string => {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
};

const SingaporeFlag: React.FC = () => {
  const starAngles = [0, 72, 144, 216, 288];
  return (
    <svg viewBox="0 0 180 120" role="img" aria-label="Flag of Singapore" className="w-full h-full">
      <rect width="180" height="60" fill="#EF3340" />
      <rect y="60" width="180" height="60" fill="#FFFFFF" />
      {/* Crescent moon */}
      <circle cx="44" cy="30" r="19" fill="#FFFFFF" />
      <circle cx="51" cy="30" r="17.5" fill="#EF3340" />
      {/* Five stars in a circle */}
      {starAngles.map((deg) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        const sx = 63 + 11.5 * Math.cos(rad);
        const sy = 30.5 + 11.5 * Math.sin(rad);
        return (
          <polygon
            key={deg}
            points={fivePointStar(sx, sy, 4.1, 1.65)}
            fill="#FFFFFF"
          />
        );
      })}
    </svg>
  );
};

const PhilippinesFlag: React.FC = () => {
  const rays = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <svg viewBox="0 0 180 120" role="img" aria-label="Flag of Philippines" className="w-full h-full">
      <rect width="180" height="60" fill="#0038A8" />
      <rect y="60" width="180" height="60" fill="#CE1126" />
      <polygon points="0,0 86,60 0,120" fill="#FFFFFF" />
      {/* Golden 8-ray sun */}
      <g transform="translate(30, 60)">
        {rays.map((deg) => (
          <polygon
            key={deg}
            points="-2.2,-10 0,-21 2.2,-10"
            fill="#FCD116"
            transform={`rotate(${deg})`}
          />
        ))}
        <circle r="10.5" fill="#FCD116" />
      </g>
      {/* Three five-pointed stars */}
      <polygon points={fivePointStar(11, 17, 5.2, 2.1)} fill="#FCD116" />
      <polygon points={fivePointStar(11, 103, 5.2, 2.1)} fill="#FCD116" />
      <polygon points={fivePointStar(69, 60, 5.2, 2.1)} fill="#FCD116" />
    </svg>
  );
};

const MalaysiaFlag: React.FC = () => {
  const stripeH = 120 / 14;
  return (
    <svg viewBox="0 0 180 120" role="img" aria-label="Flag of Malaysia" className="w-full h-full">
      {Array.from({ length: 14 }).map((_, i) => (
        <rect
          key={i}
          y={i * stripeH}
          width="180"
          height={stripeH + 0.4}
          fill={i % 2 === 0 ? '#CC0001' : '#FFFFFF'}
        />
      ))}
      {/* Navy canton covering top 8 stripes */}
      <rect width="92" height={stripeH * 8} fill="#010066" />
      {/* Golden crescent */}
      <circle cx="38" cy={stripeH * 4} r="21" fill="#FFCC00" />
      <circle cx="44" cy={stripeH * 4} r="18.5" fill="#010066" />
      {/* 14-point Federal Star */}
      <polygon
        points={nPointStar(63, stripeH * 4, 14, 15.5, 6.8)}
        fill="#FFCC00"
      />
    </svg>
  );
};

const IndonesiaFlag: React.FC = () => (
  <svg viewBox="0 0 180 120" role="img" aria-label="Flag of Indonesia" className="w-full h-full">
    <rect width="180" height="60" fill="#CE1126" />
    <rect y="60" width="180" height="60" fill="#FFFFFF" />
  </svg>
);

const IndiaFlag: React.FC = () => {
  const spokes = Array.from({ length: 24 }, (_, i) => i * 15);
  return (
    <svg viewBox="0 0 180 120" role="img" aria-label="Flag of India" className="w-full h-full">
      <rect width="180" height="40" fill="#FF9933" />
      <rect y="40" width="180" height="40" fill="#FFFFFF" />
      <rect y="80" width="180" height="40" fill="#138808" />
      {/* Ashoka Chakra (24 spokes) */}
      <g transform="translate(90, 60)">
        <circle r="15.5" fill="none" stroke="#000080" strokeWidth="2.1" />
        <circle r="2.6" fill="#000080" />
        {spokes.map((deg) => (
          <line
            key={deg}
            x1="0"
            y1="0"
            x2="0"
            y2="-14.8"
            stroke="#000080"
            strokeWidth="1.05"
            transform={`rotate(${deg})`}
          />
        ))}
      </g>
    </svg>
  );
};

interface CountryFlagTile {
  id: string;
  name: string;
  accentHex: string;
  border: string;
  chip: string;
  Flag: React.FC;
}

const OPERATING_COUNTRIES: CountryFlagTile[] = [
  {
    id: 'singapore',
    name: 'Singapore',
    accentHex: '#4FC3E8',
    border: 'border-[#4FC3E8]/30 hover:border-[#4FC3E8]',
    chip: 'text-[#4FC3E8]',
    Flag: SingaporeFlag,
  },
  {
    id: 'philippines',
    name: 'Philippines',
    accentHex: '#7AC143',
    border: 'border-[#7AC143]/30 hover:border-[#7AC143]',
    chip: 'text-[#7AC143]',
    Flag: PhilippinesFlag,
  },
  {
    id: 'malaysia',
    name: 'Malaysia',
    accentHex: '#F7941E',
    border: 'border-[#F7941E]/30 hover:border-[#F7941E]',
    chip: 'text-[#F7941E]',
    Flag: MalaysiaFlag,
  },
  {
    id: 'indonesia',
    name: 'Indonesia',
    accentHex: '#D4A146',
    border: 'border-[#B5842E]/35 hover:border-[#D4A146]',
    chip: 'text-[#D4A146]',
    Flag: IndonesiaFlag,
  },
  {
    id: 'india',
    name: 'India',
    accentHex: '#4FC3E8',
    border: 'border-[#4FC3E8]/30 hover:border-[#4FC3E8]',
    chip: 'text-[#4FC3E8]',
    Flag: IndiaFlag,
  },
];

export const Coverage: React.FC = () => {
  return (
    <section id="coverage" className="bg-black text-white py-20 md:py-32 border-t border-[#7AC143]/20 scroll-mt-16">
      <div className="max-w-[1440px] mx-auto px-4 md:px-8">
        {/* Header */}
        <Reveal className="flex flex-col md:flex-row md:items-end justify-between mb-16 md:mb-24 gap-8">
          <div className="max-w-2xl">
            <h2 className="text-3xl sm:text-4xl md:text-5xl lg:text-[3.25rem] font-normal leading-[1.12] tracking-[-0.025em]">
              Built for 1CloudHub teams. <br />
              <strong className="text-[#F7941E] font-normal">
                Office-aware knowledge governance across every regional hub.
              </strong>
            </h2>
          </div>

          <div>
            <a
              href="#use-cases"
              className="inline-flex items-center px-5 py-3 rounded-[10px] bg-[#F7941E] text-black text-sm font-medium hover:bg-[#FFA63D] transition-colors cursor-pointer whitespace-nowrap"
            >
              Explore modules
            </a>
          </div>
        </Reveal>

        {/* 5 Country Flag Grid Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 md:gap-6">
          {OPERATING_COUNTRIES.map((country, idx) => {
            const Flag = country.Flag;
            const dotId = `flag-dots-${country.id}`;
            return (
              <Reveal
                key={country.name}
                delayMs={idx * 70}
                y={22}
                className={`group relative flex flex-col items-center bg-neutral-950/80 rounded-2xl p-4 md:p-6 border transition-colors duration-300 ${country.border}`}
              >
                {/* Flag Visual Container */}
                <div className="relative w-full aspect-square flex items-center justify-center overflow-hidden mb-6">
                  {/* Subtle Background Coordinate Dot Grid */}
                  <svg
                    viewBox="0 0 200 200"
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full opacity-40 group-hover:opacity-75 transition-opacity duration-500"
                  >
                    <defs>
                      <pattern id={dotId} width="14" height="14" patternUnits="userSpaceOnUse">
                        <circle cx="7" cy="7" r="1" fill={country.accentHex} fillOpacity="0.45" />
                      </pattern>
                      <radialGradient id={`${dotId}-mask`} cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="white" stopOpacity="1" />
                        <stop offset="72%" stopColor="white" stopOpacity="0.5" />
                        <stop offset="100%" stopColor="white" stopOpacity="0" />
                      </radialGradient>
                      <mask id={`${dotId}-fade`}>
                        <rect width="200" height="200" fill={`url(#${dotId}-mask)`} />
                      </mask>
                    </defs>
                    <rect
                      width="200"
                      height="200"
                      fill={`url(#${dotId})`}
                      mask={`url(#${dotId}-fade)`}
                    />
                  </svg>

                  {/* Soft ambient color glow behind flag */}
                  <div
                    aria-hidden="true"
                    className="absolute w-32 h-24 rounded-full blur-2xl opacity-25 group-hover:opacity-45 transition-opacity duration-500"
                    style={{ backgroundColor: country.accentHex }}
                  />

                  {/* Crisp National Flag Emblem */}
                  <div
                    style={{ animationDelay: `${idx * 0.45}s` }}
                    className="relative z-10 w-[82%] aspect-[3/2] rounded-xl overflow-hidden border border-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.6)] breathe-map group-hover:scale-105 transition-transform duration-500"
                  >
                    <Flag />
                    {/* Subtle diagonal satin sheen */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(135deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0) 48%, rgba(0,0,0,0.14) 100%)',
                      }}
                    />
                  </div>
                </div>

                {/* Country Name Chip */}
                <div className={country.chip}>
                  <Chip variant="both-sides">{country.name}</Chip>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
};
