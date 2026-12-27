import React, { useEffect } from 'react';
import { Check, Info, Minus, X } from 'lucide-react';
import { computeUserInitials } from '../../utils/userInitials';

export const ATLAS_LOGO_SRC = '/assets/aistudio/image_cc99e01c.png';
const ATLAS_LOGO_CUTOUT_LIGHT = '/assets/atlas-logo-cutout.png?v=2';
const ATLAS_LOGO_CUTOUT_DARK = '/assets/atlas-logo-cutout-dark.png?v=2';
const ATLAS_MARK_CUTOUT_LIGHT = '/assets/atlas-mark-cutout.png?v=2';
const ATLAS_MARK_CUTOUT_DARK = '/assets/atlas-mark-cutout-dark.png?v=2';

/**
 * Full 1CH ATLAS horizontal lockup (squircle A mark + ATLAS + by 1CloudHub)
 * using exact alpha-transparent cutouts from the single canonical logo asset.
 * On dark surfaces, the resting white tile (bg, border, shadow) smoothly fades
 * into the page background over 200ms ease-out on hover so the logo lifts off
 * its tile and blends seamlessly into the page, reversing cleanly on mouse-out.
 */
export const AtlasFullLogo: React.FC<{
  heightClass?: string;
  surface?: 'light' | 'dark';
  className?: string;
  alt?: string;
}> = ({
  heightClass = 'h-9',
  surface = 'light',
  className = '',
  alt = 'ATLAS by 1CloudHub',
}) => {
  if (surface === 'dark') {
    return (
      <span
        data-atlas-logo-tile="dark"
        className={`group/logo-tile inline-flex items-center justify-center rounded-xl border border-transparent bg-white/95 px-3 py-1.5 shadow-sm shrink-0 transition-[background-color,border-color,box-shadow] duration-200 ease-out hover:bg-transparent hover:border-transparent hover:shadow-none ${className}`}
      >
        <span
          className={`relative block overflow-hidden shrink-0 select-none ${heightClass} aspect-[390/154]`}
        >
          <img
            src={ATLAS_LOGO_CUTOUT_LIGHT}
            alt={alt}
            draggable={false}
            className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none transition-opacity duration-200 ease-out opacity-100 group-hover/logo-tile:opacity-0"
          />
          <img
            src={ATLAS_LOGO_CUTOUT_DARK}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none transition-opacity duration-200 ease-out opacity-0 group-hover/logo-tile:opacity-100"
          />
        </span>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center shrink-0 ${className}`}>
      <span
        className={`relative block overflow-hidden shrink-0 select-none ${heightClass} aspect-[390/154]`}
      >
        <img
          src={ATLAS_LOGO_CUTOUT_LIGHT}
          alt={alt}
          draggable={false}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
        />
      </span>
    </span>
  );
};

/**
 * Compact square icon mark cropped directly from the single canonical ATLAS logo asset
 * (no wordmark or background matte) for small square/collapsed icon slots.
 */
export const GleanLogoMark: React.FC<{
  className?: string;
  color?: string;
  alt?: string;
  darkRevealOnHover?: boolean;
}> = ({
  className = 'w-7 h-7',
  alt = '',
  darkRevealOnHover = false,
}) => (
  <span
    className={`inline-flex items-center justify-center shrink-0 select-none ${className}`}
    aria-hidden={alt === '' ? true : undefined}
  >
    <span className="relative block w-full h-full aspect-square overflow-hidden">
      <img
        src={ATLAS_MARK_CUTOUT_LIGHT}
        alt={alt}
        aria-hidden={alt === '' ? true : undefined}
        draggable={false}
        className={`absolute inset-0 w-full h-full object-contain pointer-events-none select-none ${
          darkRevealOnHover
            ? 'transition-opacity duration-200 ease-out opacity-100 group-hover/logo-tile:opacity-0'
            : ''
        }`}
      />
      {darkRevealOnHover && (
        <img
          src={ATLAS_MARK_CUTOUT_DARK}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none transition-opacity duration-200 ease-out opacity-0 group-hover/logo-tile:opacity-100"
        />
      )}
    </span>
  </span>
);

export const GleanWordmark: React.FC<{
  className?: string;
  color?: string;
  sizeClass?: string;
}> = ({ className = '', color = '#FFFFFF', sizeClass = 'h-9' }) => {
  const isLightText = color.toUpperCase() === '#FFFFFF' || color.toLowerCase() === 'white';
  const heightClass = sizeClass.includes('text-4xl') || sizeClass.includes('text-5xl')
    ? 'h-12 sm:h-16'
    : sizeClass.includes('text-2xl')
      ? 'h-8 sm:h-9'
      : sizeClass.includes('h-')
        ? sizeClass
        : 'h-9';

  return (
    <AtlasFullLogo
      heightClass={heightClass}
      surface={isLightText ? 'dark' : 'light'}
      className={className}
      alt="1CH ATLAS"
    />
  );
};

const STARFIELD_POINTS = [
  { top: '12%', left: '14%', size: 12, opacity: 0.75 },
  { top: '19%', left: '78%', size: 10, opacity: 0.65 },
  { top: '28%', left: '26%', size: 7, opacity: 0.5 },
  { top: '22%', left: '54%', size: 8, opacity: 0.45 },
  { top: '38%', left: '86%', size: 13, opacity: 0.7 },
  { top: '46%', left: '10%', size: 9, opacity: 0.55 },
  { top: '62%', left: '82%', size: 11, opacity: 0.6 },
  { top: '74%', left: '19%', size: 14, opacity: 0.75 },
  { top: '79%', left: '66%', size: 9, opacity: 0.5 },
  { top: '85%', left: '42%', size: 7, opacity: 0.45 },
  { top: '15%', left: '39%', size: 6, opacity: 0.35 },
  { top: '66%', left: '32%', size: 6, opacity: 0.4 },
];

export const StarfieldOverlayLayer: React.FC = () => (
  <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
    {STARFIELD_POINTS.map((s, idx) => (
      <svg
        key={idx}
        viewBox="0 0 24 24"
        style={{
          position: 'absolute',
          top: s.top,
          left: s.left,
          width: `${s.size}px`,
          height: `${s.size}px`,
          opacity: s.opacity,
        }}
        fill="#FFFFFF"
      >
        <path d="M12 1L14.3 9.7L23 12L14.3 14.3L12 23L9.7 14.3L1 12L9.7 9.7L12 1Z" />
      </svg>
    ))}
  </div>
);

export const GleanStarfieldSplash: React.FC<{ onDismiss: () => void }> = ({ onDismiss }) => (
  <div
    onClick={onDismiss}
    role="status"
    aria-label="Loading 1CH ATLAS workspace"
    className="fixed inset-0 z-50 glean-starfield-bg flex flex-col items-center justify-center cursor-pointer transition-opacity duration-300"
  >
    <StarfieldOverlayLayer />
    <div className="relative z-10 flex flex-col items-center gap-4 glean-wordmark-glow glean-modal-enter">
      <AtlasFullLogo
        heightClass="h-14 sm:h-16"
        surface="dark"
        className="px-6 py-4 rounded-2xl shadow-xl"
        alt="1CH ATLAS"
      />
      <p className="text-xs text-white/85 font-medium tracking-wide">
        One Source of Truth. Knowledge You Can Trust.
      </p>
    </div>
  </div>
);

/**
 * Centered Modal Dialog framed against the signature starfield gradient backdrop
 * for the lifted-card depth / parallax effect.
 */
export const GleanStarfieldModal: React.FC<{
  open: boolean;
  onClose: () => void;
  maxWidthClass?: string;
  title?: string;
  children: React.ReactNode;
}> = ({ open, onClose, maxWidthClass = 'max-w-[480px]', children }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 glean-starfield-bg flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <StarfieldOverlayLayer />
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 w-full ${maxWidthClass} max-h-[90vh] overflow-y-auto my-auto atlas-glass-modal glean-modal-enter`}
      >
        {children}
      </div>
    </div>
  );
};

/**
 * Glean Verification Badge (Green Circle Checkmark or Red Deprecated Badge)
 * with hover user verification card ("Verified by ...").
 */
export const VerificationBadge: React.FC<{
  status?: string | null;
  verifiedByName?: string | null;
  verifiedUntil?: string | null;
  onClick?: () => void;
}> = ({ status, verifiedByName, verifiedUntil, onClick }) => {
  if (status !== 'verified' && status !== 'deprecated') return null;

  const isVerified = status === 'verified';
  const initials = computeUserInitials(verifiedByName || 'Governance Reviewer', 'GR');

  return (
    <span className="relative inline-flex items-center align-middle leading-none group/vbadge shrink-0">
      <span
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        onClick={(e) => {
          if (onClick) {
            e.stopPropagation();
            onClick();
          }
        }}
        onKeyDown={(e) => {
          if (onClick && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            e.stopPropagation();
            onClick();
          }
        }}
        aria-label={isVerified ? `Verified by ${verifiedByName || 'owner'}` : 'Deprecated document'}
        className={`w-[18px] h-[18px] rounded-full inline-flex items-center justify-center text-white atlas-badge-raised transition-transform hover:scale-110 ${
          onClick ? 'cursor-pointer' : ''
        } ${isVerified ? 'bg-[#1E9E5A]' : 'bg-[#E0483E]'}`}
      >
        {isVerified ? (
          <Check className="w-3 h-3 stroke-[3]" />
        ) : (
          <Minus className="w-3 h-3 stroke-[3]" />
        )}
      </span>

      {/* Hover Tooltip matching Video 2 (00:55) */}
      <span className="pointer-events-none opacity-0 group-hover/vbadge:opacity-100 transition-opacity duration-150 absolute left-1/2 -translate-x-1/2 bottom-full mb-2 z-30 w-56 atlas-glass-overlay rounded-xl border border-slate-200/80 p-2.5 text-left">
        <span className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-full bg-[#EEF0FF] text-[#5B5BF5] text-[10px] font-semibold flex items-center justify-center shrink-0 atlas-avatar-3d">
            {initials || 'GR'}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold text-slate-900 truncate">
              {isVerified ? 'Verified by' : 'Deprecated by'}{' '}
              {verifiedByName || 'Governance Reviewer'}
            </span>
            <span className="block text-[10px] text-slate-500 truncate">
              {isVerified && verifiedUntil
                ? `Valid until ${verifiedUntil}`
                : isVerified
                  ? 'Trusted official source'
                  : 'Superseded by newer version'}
            </span>
          </span>
        </span>
      </span>
    </span>
  );
};

export const GleanToastBanner: React.FC<{
  message: string | null;
  tone?: 'success' | 'error' | 'info';
  onDismiss: () => void;
}> = ({ message, tone = 'success', onDismiss }) => {
  if (!message) return null;
  return (
    <div
      role="status"
      className="fixed bottom-5 left-1/2 z-50 atlas-glass-overlay rounded-2xl border border-slate-200/80 px-4 py-2.5 flex items-center gap-3 text-xs text-slate-800 glean-toast-enter max-w-[min(92vw,540px)] shadow-lg"
    >
      <span
        className={`w-5 h-5 rounded-full flex items-center justify-center text-white shrink-0 ${
          tone === 'error'
            ? 'bg-[#E0483E]'
            : tone === 'info'
              ? 'bg-[#5B5BF5]'
              : 'bg-[#1E9E5A]'
        }`}
      >
        {tone === 'error' ? (
          <X className="w-3 h-3 stroke-[3]" />
        ) : tone === 'info' ? (
          <Info className="w-3 h-3 stroke-[2.5]" />
        ) : (
          <Check className="w-3 h-3 stroke-[3]" />
        )}
      </span>
      <span className="font-medium leading-snug break-words min-w-0 flex-1">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="p-1 rounded-full text-slate-400 hover:text-slate-800 hover:bg-slate-100 shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
