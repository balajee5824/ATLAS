import React from 'react';

interface Icon3DProps {
  className?: string;
  active?: boolean;
}

/**
 * 3D-styled depth icons with gradient fills, soft drop-shadows, and embossed edge highlights
 */
export const IconHome3D: React.FC<Icon3DProps> = ({ className = 'w-5 h-5', active = false }) => (
  <svg viewBox="0 0 24 24" className={`${className} transition-transform duration-150`} aria-hidden="true" style={{ filter: active ? 'drop-shadow(0 4px 10px rgba(91,91,245,0.35))' : 'drop-shadow(0 2px 6px rgba(15,23,42,0.12))' }}>
    <defs>
      <linearGradient id="homeGrad" x1="0" y1="0" x2="0" y2="100%">
        <stop offset="0%" stopColor={active ? '#7E7EF9' : '#5B5BF5'} />
        <stop offset="100%" stopColor={active ? '#5B5BF5' : '#3A3AD8'} />
      </linearGradient>
      <linearGradient id="homeRoof" x1="0" y1="0" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#9E9EFC" />
        <stop offset="100%" stopColor="#5B5BF5" />
      </linearGradient>
    </defs>
    <path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z" fill="url(#homeGrad)" stroke="#3131C8" strokeWidth="0.8" strokeLinejoin="round" />
    <path d="M12 3l9 7.5-1.5 1.2L12 5.5 4.5 11.7 3 10.5 12 3z" fill="url(#homeRoof)" opacity="0.85" />
  </svg>
);

export const IconUsers3D: React.FC<Icon3DProps> = ({ className = 'w-5 h-5', active = false }) => (
  <svg viewBox="0 0 24 24" className={`${className} transition-transform duration-150`} aria-hidden="true" style={{ filter: active ? 'drop-shadow(0 4px 10px rgba(79,195,232,0.38))' : 'drop-shadow(0 2px 6px rgba(15,23,42,0.12))' }}>
    <defs>
      <linearGradient id="userGrad" x1="0" y1="0" x2="0" y2="100%">
        <stop offset="0%" stopColor={active ? '#7AE3F8' : '#4FC3E8'} />
        <stop offset="100%" stopColor={active ? '#2EA8D4' : '#0284C7'} />
      </linearGradient>
    </defs>
    <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" fill="url(#userGrad)" opacity="0.9" stroke="#026AA2" strokeWidth="0.8" strokeLinecap="round" />
    <circle cx="9" cy="7" r="4" fill="url(#userGrad)" stroke="#026AA2" strokeWidth="0.8" />
    <path d="M23 21v-2a4 4 0 00-3-3.87" stroke="url(#userGrad)" strokeWidth="2" strokeLinecap="round" fill="none" />
    <path d="M16 3.13a4 4 0 010 7.75" stroke="url(#userGrad)" strokeWidth="2" strokeLinecap="round" fill="none" />
  </svg>
);

export const IconCollections3D: React.FC<Icon3DProps> = ({ className = 'w-5 h-5', active = false }) => (
  <svg viewBox="0 0 24 24" className={`${className} transition-transform duration-150`} aria-hidden="true" style={{ filter: active ? 'drop-shadow(0 4px 10px rgba(247,148,30,0.38))' : 'drop-shadow(0 2px 6px rgba(15,23,42,0.12))' }}>
    <defs>
      <linearGradient id="colGrad" x1="0" y1="0" x2="100%" y2="100%">
        <stop offset="0%" stopColor={active ? '#FFAE4A' : '#F7941E'} />
        <stop offset="100%" stopColor={active ? '#D0760C' : '#B5842E'} />
      </linearGradient>
    </defs>
    <path d="M12 2l10 5.5-10 5.5L2 7.5 12 2z" fill="url(#colGrad)" stroke="#9A6E22" strokeWidth="0.8" strokeLinejoin="round" />
    <path d="M2 12l10 5.5 10-5.5" fill="none" stroke="url(#colGrad)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M2 17l10 5.5 10-5.5" fill="none" stroke="url(#colGrad)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" opacity="0.75" />
  </svg>
);

export const IconShield3D: React.FC<Icon3DProps> = ({ className = 'w-5 h-5', active = false }) => (
  <svg viewBox="0 0 24 24" className={`${className} transition-transform duration-150`} aria-hidden="true" style={{ filter: active ? 'drop-shadow(0 4px 10px rgba(122,193,67,0.38))' : 'drop-shadow(0 2px 6px rgba(15,23,42,0.12))' }}>
    <defs>
      <linearGradient id="shieldGrad" x1="0" y1="0" x2="0" y2="100%">
        <stop offset="0%" stopColor={active ? '#9BE162' : '#7AC143'} />
        <stop offset="100%" stopColor={active ? '#5FA82B' : '#4E8B22'} />
      </linearGradient>
    </defs>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="url(#shieldGrad)" stroke="#3A6C18" strokeWidth="0.9" strokeLinejoin="round" />
    <path d="M9 12l2 2 4-4" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconInsights3D: React.FC<Icon3DProps> = ({ className = 'w-5 h-5', active = false }) => (
  <svg viewBox="0 0 24 24" className={`${className} transition-transform duration-150`} aria-hidden="true" style={{ filter: active ? 'drop-shadow(0 4px 10px rgba(181,132,46,0.38))' : 'drop-shadow(0 2px 6px rgba(15,23,42,0.12))' }}>
    <defs>
      <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="100%">
        <stop offset="0%" stopColor={active ? '#DDAA55' : '#B5842E'} />
        <stop offset="100%" stopColor={active ? '#9A6E22' : '#7A5216'} />
      </linearGradient>
    </defs>
    <rect x="3" y="12" width="4" height="9" rx="1" fill="url(#chartGrad)" stroke="#5A3A0E" strokeWidth="0.7" />
    <rect x="10" y="8" width="4" height="13" rx="1" fill="url(#chartGrad)" stroke="#5A3A0E" strokeWidth="0.7" />
    <rect x="17" y="4" width="4" height="17" rx="1" fill="url(#chartGrad)" stroke="#5A3A0E" strokeWidth="0.7" />
  </svg>
);

export const IconDeckCompiler3D: React.FC<Icon3DProps> = ({ className = 'w-5 h-5', active = false }) => (
  <svg viewBox="0 0 24 24" className={`${className} transition-transform duration-150`} aria-hidden="true" style={{ filter: active ? 'drop-shadow(0 4px 10px rgba(91,91,245,0.38))' : 'drop-shadow(0 2px 6px rgba(15,23,42,0.12))' }}>
    <defs>
      <linearGradient id="deckGrad" x1="0" y1="0" x2="100%" y2="100%">
        <stop offset="0%" stopColor={active ? '#7E7EF9' : '#5B5BF5'} />
        <stop offset="100%" stopColor={active ? '#4C4CDE' : '#3730A3'} />
      </linearGradient>
    </defs>
    <rect x="2.5" y="4" width="19" height="12.5" rx="2" fill="url(#deckGrad)" stroke="#312E81" strokeWidth="0.8" />
    <rect x="5.5" y="7" width="7" height="2" rx="0.8" fill="#FFFFFF" opacity="0.95" />
    <rect x="5.5" y="10.5" width="12.5" height="1.4" rx="0.6" fill="#E0E7FF" opacity="0.85" />
    <rect x="5.5" y="13" width="9" height="1.4" rx="0.6" fill="#C7D2FE" opacity="0.75" />
    <path d="M12 16.5v4M8.5 20.5h7" stroke="#4C4CDE" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);
