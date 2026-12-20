import React from 'react';

interface ChipProps {
  children: React.ReactNode;
  variant?: 'both-sides' | 'right-side' | 'tag';
  className?: string;
}

export const Chip: React.FC<ChipProps> = ({ children, variant = 'both-sides', className = '' }) => {
  return (
    <div className={`inline-flex items-center text-[11px] uppercase tracking-wider font-mono-identia ${className}`}>
      {variant === 'both-sides' && (
        <svg
          viewBox="0 0 10 24"
          fill="none"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="h-[22px] w-[9px] text-current stroke-current"
        >
          <path
            d="M0 0.5H1.16614C2.60828 0.5 3.93878 1.2763 4.64839 2.53177L8.88752 10.0318C9.57785 11.2531 9.57785 12.7469 8.88752 13.9682L4.64839 21.4682C3.93878 22.7237 2.60828 23.5 1.16614 23.5H0"
            stroke="currentColor"
            strokeWidth="1"
          />
        </svg>
      )}

      <div className={`h-[22px] flex items-center px-2 border-y border-current text-[11px] font-medium leading-none whitespace-nowrap ${variant === 'right-side' ? 'border-l' : ''}`}>
        {children}
      </div>

      <svg
        viewBox="0 0 10 24"
        fill="none"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="h-[22px] w-[9px] text-current stroke-current"
      >
        <path
          d="M0 0.5H1.16614C2.60828 0.5 3.93878 1.2763 4.64839 2.53177L8.88752 10.0318C9.57785 11.2531 9.57785 12.7469 8.88752 13.9682L4.64839 21.4682C3.93878 22.7237 2.60828 23.5 1.16614 23.5H0"
          stroke="currentColor"
          strokeWidth="1"
        />
      </svg>
    </div>
  );
};
