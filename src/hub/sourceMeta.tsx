import React from 'react';

export interface SourceDisplay {
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeBg: string;
  badgeText: string;
}

export const SlackLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M5.6 14.5a2 2 0 1 1-2-2h2v2zm1 0a2 2 0 0 1 4 0v5a2 2 0 1 1-4 0v-5z"
      fill="#36C5F0"
    />
    <path
      d="M9.5 5.6a2 2 0 1 1 2-2v2h-2zm0 1a2 2 0 0 1 0 4h-5a2 2 0 1 1 0-4h5z"
      fill="#2EB67D"
    />
    <path
      d="M18.4 9.5a2 2 0 1 1 2 2h-2v-2zm-1 0a2 2 0 0 1-4 0v-5a2 2 0 1 1 4 0v5z"
      fill="#ECB22E"
    />
    <path
      d="M14.5 18.4a2 2 0 1 1-2 2v-2h2zm0-1a2 2 0 0 1 0-4h5a2 2 0 1 1 0 4h-5z"
      fill="#E01E5A"
    />
  </svg>
);

export const GoogleDriveLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M8.7 3.5 2.5 14.2l3.3 5.8 6.2-10.7L8.7 3.5z" fill="#00AC47" />
    <path d="M15.3 3.5H8.7l6.2 10.7h6.6L15.3 3.5z" fill="#FFBA00" />
    <path d="M5.8 20h12.4l3.3-5.8H9.1L5.8 20z" fill="#2684FC" />
    <path d="M9.1 14.2 5.8 20l2.9-5.1.4-.7z" fill="#0066DA" />
    <path d="M14.9 14.2h6.6l-3.3 5.8-3.3-5.8z" fill="#00832D" opacity="0.2" />
  </svg>
);

export const JiraLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="jira-grad-a" x1="88%" y1="15%" x2="34%" y2="68%">
        <stop offset="0%" stopColor="#0052CC" />
        <stop offset="100%" stopColor="#2684FF" />
      </linearGradient>
      <linearGradient id="jira-grad-b" x1="12%" y1="85%" x2="66%" y2="32%">
        <stop offset="0%" stopColor="#0052CC" />
        <stop offset="100%" stopColor="#2684FF" />
      </linearGradient>
    </defs>
    <path
      d="M21.2 11.4 12.6 2.8 11.8 2 5.4 8.4l-2.6 2.6a.9.9 0 0 0 0 1.3l5.8 5.8 3.2 3.2 6.4-6.4.3-.3 2.7-2.7a.9.9 0 0 0 0-.5zM11.8 14.6 9.2 12l2.6-2.6L14.4 12l-2.6 2.6z"
      fill="#2684FF"
    />
    <path
      d="M11.8 9.4A4.4 4.4 0 0 1 11.8 3.2L6.1 8.9l3.1 3.1 2.6-2.6z"
      fill="url(#jira-grad-a)"
    />
    <path
      d="M14.4 12l-2.6 2.6a4.4 4.4 0 0 1 0 6.2l5.8-5.8L14.4 12z"
      fill="url(#jira-grad-b)"
    />
  </svg>
);

export const ConfluenceLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="conf-grad-a" x1="92%" y1="88%" x2="26%" y2="48%">
        <stop offset="0%" stopColor="#0052CC" />
        <stop offset="100%" stopColor="#2684FF" />
      </linearGradient>
      <linearGradient id="conf-grad-b" x1="8%" y1="12%" x2="74%" y2="52%">
        <stop offset="0%" stopColor="#0052CC" />
        <stop offset="100%" stopColor="#2684FF" />
      </linearGradient>
    </defs>
    <path
      d="M3.3 17.7c-.3.5-.6 1.1-.8 1.5a.7.7 0 0 0 .3 1l4 2.4a.7.7 0 0 0 1-.2c.2-.4.5-.9.9-1.5 1.8-2.9 3.6-2.5 7-.9l3.9 1.8a.7.7 0 0 0 1-.4l1.8-4.1a.7.7 0 0 0-.4-.9c-1.2-.5-3.4-1.6-5.2-2.5-5.9-2.8-10.3-1.9-13.5 3.8z"
      fill="url(#conf-grad-a)"
    />
    <path
      d="M20.7 6.3c.3-.5.6-1.1.8-1.5a.7.7 0 0 0-.3-1l-4-2.4a.7.7 0 0 0-1 .2c-.2.4-.5.9-.9 1.5-1.8 2.9-3.6 2.5-7 .9L4.4 2.2a.7.7 0 0 0-1 .4L1.6 6.7a.7.7 0 0 0 .4.9c1.2.5 3.4 1.6 5.2 2.5 5.9 2.8 10.3 1.9 13.5-3.8z"
      fill="url(#conf-grad-b)"
    />
  </svg>
);

export const SharePointLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="13" cy="7.8" r="5.3" fill="#036C70" />
    <circle cx="17.2" cy="12.5" r="4.2" fill="#1A9BA1" />
    <circle cx="14.2" cy="17.2" r="3.4" fill="#37C6D0" />
    <rect x="2.5" y="7" width="10.2" height="10.2" rx="1.8" fill="#038387" />
    <path
      d="M9.6 10.4c-.4-.3-.9-.5-1.6-.5-.8 0-1.3.3-1.3.8 0 .5.4.7 1.4 1 1.4.4 2 .9 2 2 0 1.2-1 2-2.5 2-.9 0-1.7-.2-2.2-.6l.4-1c.5.3 1.1.5 1.8.5.8 0 1.3-.3 1.3-.8s-.4-.7-1.4-1c-1.4-.4-2-.9-2-1.9 0-1.1.9-1.9 2.4-1.9.8 0 1.5.2 2 .5l-.3.9z"
      fill="#FFFFFF"
    />
  </svg>
);

export const GitHubLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#181717"
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2C6.475 2 2 6.475 2 12a10.01 10.01 0 0 0 6.838 9.488c.5.087.687-.213.687-.476 0-.237-.013-1.024-.013-1.862-2.512.463-3.162-.612-3.362-1.175-.113-.287-.6-1.175-1.025-1.412-.35-.188-.85-.65-.013-.663.788-.012 1.35.725 1.538 1.025.9 1.512 2.337 1.087 2.912.825.088-.65.35-1.088.638-1.338-2.225-.25-4.55-1.112-4.55-4.937 0-1.088.387-1.988 1.025-2.688-.1-.25-.45-1.275.1-2.65 0 0 .837-.262 2.75 1.025a9.42 9.42 0 0 1 5 0c1.912-1.3 2.75-1.025 2.75-1.025.55 1.375.2 2.4.1 2.65.637.7 1.025 1.588 1.025 2.688 0 3.837-2.338 4.687-4.562 4.937.362.313.675.913.675 1.85 0 1.338-.013 2.413-.013 2.75 0 .263.188.575.688.475A10.015 10.015 0 0 0 22 12c0-5.525-4.475-10-10-10z"
    />
  </svg>
);

export const SalesforceLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M10 6.2a4.1 4.1 0 0 1 3.7-2.3c1.8 0 3.4 1.1 4 2.7a3.6 3.6 0 0 1 1.4-.3 3.7 3.7 0 0 1 .4 7.4 3.2 3.2 0 0 1-3 2.1h-.4a3.3 3.3 0 0 1-2.9 1.7c-1 0-1.9-.5-2.5-1.2a3.4 3.4 0 0 1-5.2-1.8A3.6 3.6 0 0 1 2 11a3.6 3.6 0 0 1 3.8-3.6c.4 0 .8.1 1.2.2A4.1 4.1 0 0 1 10 6.2z"
      fill="#00A1E0"
    />
    <path
      d="M7.6 12.2c.3.2.7.3 1.1.3.7 0 1.2-.4 1.2-.9s-.4-.8-1.1-1c-.8-.2-1.1-.5-1.1-1 0-.6.5-1 1.3-1 .4 0 .8.1 1.1.3l-.2.6a1.7 1.7 0 0 0-.9-.2c-.4 0-.6.2-.6.4 0 .2.2.4.9.6.8.2 1.2.5 1.2 1.1 0 .7-.6 1.1-1.5 1.1-.5 0-1-.1-1.4-.3l.1-.6z"
      fill="#FFFFFF"
    />
  </svg>
);

export const TeamsLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="18.2" cy="7.2" r="2.1" fill="#7B83EB" />
    <path d="M15.5 10.2h4.4a1.6 1.6 0 0 1 1.6 1.6v4.1a3 3 0 0 1-3 3h-1.4a2.8 2.8 0 0 1-1.6-.5v-8.2z" fill="#5059C9" />
    <circle cx="13.5" cy="6.2" r="2.7" fill="#7B83EB" />
    <path d="M9.8 9.8h6.7a1.8 1.8 0 0 1 1.8 1.8v5.1a4 4 0 0 1-4 4h-1.8a3.8 3.8 0 0 1-2.7-1.1V9.8z" fill="#7B83EB" />
    <rect x="2.2" y="7.4" width="10.2" height="10.2" rx="1.8" fill="#4B53BC" />
    <path d="M4.6 10.1h5.4v1.2H8v4.3H6.6v-4.3H4.6v-1.2z" fill="#FFFFFF" />
  </svg>
);

export const OneDriveLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M14.6 8.3a5.1 5.1 0 0 0-9.6 1.6A3.7 3.7 0 0 0 5.7 17h12.6a3.4 3.4 0 0 0 .5-6.8 4.4 4.4 0 0 0-4.2-1.9z"
      fill="#0364B8"
    />
    <path
      d="M9.6 9.1a4.7 4.7 0 0 0-4.6.8A3.7 3.7 0 0 0 5.7 17h7.8L9.6 9.1z"
      fill="#0078D4"
    />
    <path
      d="M14.7 10.1a4.3 4.3 0 0 0-2.6.8l3.7 6.1h2.5a3.4 3.4 0 0 0 .5-6.8 4.4 4.4 0 0 0-4.1-.1z"
      fill="#1490DF"
    />
    <path d="M9.2 13.8 5.7 17h12.6l-3.4-3.2a4.3 4.3 0 0 0-5.7 0z" fill="#28A8EA" />
  </svg>
);

export const OutlookLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="8.5" y="4" width="12.5" height="9" rx="1.2" fill="#0364B8" />
    <path d="M9.5 7h10.5v2H9.5z" fill="#28A8EA" opacity="0.55" />
    <path d="M9.5 10h10.5v2H9.5z" fill="#50D9FF" opacity="0.35" />
    <rect x="8.5" y="10.2" width="12.5" height="9.3" rx="1.4" fill="#1490DF" />
    <path d="M8.5 11.2 14.8 15l6.2-3.8v8.3H8.5v-8.3z" fill="#28A8EA" />
    <rect x="2.2" y="7.2" width="10" height="10" rx="1.8" fill="#0078D4" />
    <circle cx="7.2" cy="12.2" r="2.7" fill="none" stroke="#FFFFFF" strokeWidth="1.35" />
  </svg>
);

export const GmailLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M2.5 8.5v9.8c0 .8.7 1.5 1.5 1.5h2.5v-7.5L2.5 8.5z" fill="#4285F4" />
    <path d="M21.5 8.5v9.8c0 .8-.7 1.5-1.5 1.5h-2.5v-7.5l4-3.8z" fill="#34A853" />
    <path d="M17.5 12.3V6.1l2.8-2.1a1.5 1.5 0 0 1 2.2 1.2v3.3l-5 3.8z" fill="#FBBC04" />
    <path d="M6.5 12.3V6.1L12 10.3l5.5-4.2v6.2L12 16.5l-5.5-4.2z" fill="#EA4335" />
    <path d="M1.5 5.2a1.5 1.5 0 0 1 2.2-1.2l2.8 2.1v6.2l-5-3.8V5.2z" fill="#C5221F" />
  </svg>
);

export const NotionLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M4.2 5.4 15.8 4.4c1-.1 1.4 0 2 .5l2.7 1.9c.4.3.5.5.5 1v11.6c0 .8-.3 1.3-1.2 1.4l-12.5.7c-.7 0-1.1-.1-1.5-.6L3.4 17.8c-.4-.5-.6-.9-.6-1.5V6.6c0-.7.3-1.1 1.4-1.2z"
      fill="#FFFFFF"
      stroke="#111827"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path
      d="M6.2 7.5 19.8 6.6M6.2 7.5v13.8"
      stroke="#111827"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
    <path d="M9.6 17.8V10.6h1.5l3.3 4.8v-4.8h1.4v7.2h-1.4l-3.4-5v5H9.6z" fill="#111827" />
  </svg>
);

export const DropboxLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M7.3 4.2 2 7.6l5.3 3.4 5.3-3.4-5.3-3.4z" fill="#0061FF" />
    <path d="M16.7 4.2 11.4 7.6l5.3 3.4L22 7.6l-5.3-3.4z" fill="#0061FF" />
    <path d="M2 14.4l5.3 3.4 5.3-3.4-5.3-3.4L2 14.4z" fill="#0061FF" />
    <path d="M16.7 11l-5.3 3.4 5.3 3.4 5.3-3.4-5.3-3.4z" fill="#0061FF" />
    <path d="M7.3 18.6 12 21.6l4.7-3-4.7-3-4.7 3z" fill="#0061FF" />
  </svg>
);

export const KnowledgeLibraryLogo: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="#2F55FA" />
    <circle cx="8.6" cy="12" r="3" fill="none" stroke="#FFFFFF" strokeWidth="1.9" />
    <path
      d="M14.5 7.8 18 12l-3.5 4.2M11.6 12H18"
      fill="none"
      stroke="#FFFFFF"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const GenericPlatformLogo: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="5" fill="#E2E8F0" />
    <path d="M8 9h8M8 12h6M8 15h4" stroke="#475569" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const FigmaLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M8.5 3h3.5v6H8.5a3 3 0 1 1 0-6z" fill="#F24E1E" />
    <path d="M12 3h3.5a3 3 0 1 1 0 6H12V3z" fill="#FF7262" />
    <path d="M8.5 9H12v6H8.5a3 3 0 1 1 0-6z" fill="#A259FF" />
    <circle cx="15" cy="12" r="3" fill="#1ABCFE" />
    <path d="M8.5 15H12v3a3 3 0 1 1-3.5-3z" fill="#0ACF83" />
  </svg>
);

export const GoogleCalendarLogo: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="3" fill="#FFFFFF" stroke="#E2E8F0" />
    <path d="M3 7h18V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v2z" fill="#4285F4" />
    <path d="M16 17l5-5v7a2 2 0 0 1-2 2h-3v-4z" fill="#34A853" />
    <path d="M3 17h13v4H5a2 2 0 0 1-2-2v-2z" fill="#1967D2" />
    <text x="12" y="15.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="#1E293B">
      31
    </text>
  </svg>
);

/* ====== AUTHENTIC DOCUMENT FILE-TYPE SVG ICONS (PPT, EXCEL, PDF, WORD, IMAGE, GDOC) ====== */

export const PowerPointDeckIcon: React.FC<{ className?: string }> = ({
  className = 'w-5 h-5',
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="6" y="2.5" width="15" height="19" rx="2" fill="#FDE6DF" stroke="#F4B29D" strokeWidth="1" />
    <circle cx="15.5" cy="12" r="4.5" fill="#F26C47" />
    <path d="M15.5 7.5A4.5 4.5 0 0 1 20 12h-4.5V7.5z" fill="#F99F84" />
    <rect x="2" y="6.2" width="11.2" height="11.6" rx="2" fill="#D24726" />
    <path
      d="M5.4 15.2V8.8h2.6c1.5 0 2.4.8 2.4 2.1 0 1.3-.9 2.1-2.4 2.1H6.9v2.2H5.4zm1.5-3.4h1c.7 0 1.1-.3 1.1-.9s-.4-.9-1.1-.9h-1v1.8z"
      fill="#FFFFFF"
    />
  </svg>
);

export const ExcelSheetIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="6" y="2.5" width="15" height="19" rx="2" fill="#E6F4EC" stroke="#9AD5B3" strokeWidth="1" />
    <path d="M12 7h7M12 11h7M12 15h7M15.5 7v10" stroke="#21A366" strokeWidth="1.3" opacity="0.65" />
    <rect x="2" y="6.2" width="11.2" height="11.6" rx="2" fill="#107C41" />
    <path
      d="M5.1 9l2.4 3L5 15h1.7l1.5-2.1L9.7 15h1.7L9 12l2.3-3H9.6L8.2 11 6.8 9H5.1z"
      fill="#FFFFFF"
    />
  </svg>
);

export const WordDocIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="6" y="2.5" width="15" height="19" rx="2" fill="#E8F1FD" stroke="#9DC2F7" strokeWidth="1" />
    <path d="M13 7.5h5.5M13 11h5.5M13 14.5h5.5M13 18h4" stroke="#2B7CD3" strokeWidth="1.4" strokeLinecap="round" />
    <rect x="2" y="6.2" width="11.2" height="11.6" rx="2" fill="#185ABD" />
    <path
      d="M4.2 9h1.4l1 4.2L7.7 9h1.1l1.1 4.2L10.9 9h1.4l-1.6 6.2H9.3l-1-3.9-1 3.9H5.9L4.2 9z"
      fill="#FFFFFF"
    />
  </svg>
);

export const PdfDocIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M5 2.5h9.8L19.5 7.2V20a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 20V4A1.5 1.5 0 0 1 5 2.5z"
      fill="#FFFFFF"
      stroke="#E2E8F0"
      strokeWidth="1.2"
    />
    <path d="M14.5 2.5V7.5h5" fill="#FEE2E2" />
    <rect x="3.5" y="13.2" width="16" height="6.3" rx="1.2" fill="#DC2626" />
    <text
      x="11.5"
      y="17.8"
      textAnchor="middle"
      fontSize="5.4"
      fontWeight="800"
      fill="#FFFFFF"
      fontFamily="sans-serif"
    >
      PDF
    </text>
    <path
      d="M9.5 7.2c.6 1.8 2.4 3.4 4.2 3.8-.9.2-2.6.1-3.9-.8-1.1.7-2 1.2-2.3.9-.3-.3.5-1.1 1.4-1.7.4-.9.6-1.8.6-2.2z"
      fill="#DC2626"
    />
  </svg>
);

export const ImageFileIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="3" y="3.5" width="18" height="17" rx="3" fill="#EEF2FF" stroke="#818CF8" strokeWidth="1.2" />
    <circle cx="8.5" cy="9" r="2" fill="#F59E0B" />
    <path d="M4.5 18.5l5.2-5.6a1 1 0 0 1 1.5 0l3.1 3.4 2.2-2.2a1 1 0 0 1 1.4 0l2.1 2.4v2H4.5v0z" fill="#5B5BF5" />
  </svg>
);

export const GoogleDocsIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M5.5 2.5h9l5 5v13a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4.5 20.5V4A1.5 1.5 0 0 1 5.5 2.5z"
      fill="#4285F4"
    />
    <path d="M14.5 2.5V7.5h5L14.5 2.5z" fill="#A1C2FA" />
    <path d="M7.5 11.5h9M7.5 14.5h9M7.5 17.5h6" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const GoogleSlidesIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M5.5 2.5h9l5 5v13a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4.5 20.5V4A1.5 1.5 0 0 1 5.5 2.5z"
      fill="#F4B400"
    />
    <path d="M14.5 2.5V7.5h5L14.5 2.5z" fill="#FCE293" />
    <rect x="7.5" y="11" width="9" height="6.2" rx="1" fill="none" stroke="#FFFFFF" strokeWidth="1.6" />
  </svg>
);

export const GoogleSheetsIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M5.5 2.5h9l5 5v13a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4.5 20.5V4A1.5 1.5 0 0 1 5.5 2.5z"
      fill="#0F9D58"
    />
    <path d="M14.5 2.5V7.5h5L14.5 2.5z" fill="#87CEAC" />
    <rect x="7.5" y="11" width="9" height="6.5" rx="0.8" fill="none" stroke="#FFFFFF" strokeWidth="1.4" />
    <path d="M7.5 14.2h9M12 11v6.5" stroke="#FFFFFF" strokeWidth="1.3" />
  </svg>
);

import { resolveDocumentFileType } from '../utils/knowledgeEngine';

export function getDocumentFileTypeDisplay(doc: {
  fileName?: string | null;
  mimeType?: string | null;
  sourceApp?: string | null;
  docType?: string | null;
}): {
  key: string;
  label: string;
  extLabel: string;
  icon: React.ComponentType<{ className?: string }>;
} {
  const key = resolveDocumentFileType(doc);
  switch (key) {
    case 'ppt':
      return { key, label: 'PowerPoint', extLabel: 'PPTX', icon: PowerPointDeckIcon };
    case 'excel':
      return { key, label: 'Excel', extLabel: 'XLSX', icon: ExcelSheetIcon };
    case 'pdf':
      return { key, label: 'PDF', extLabel: 'PDF', icon: PdfDocIcon };
    case 'word':
      return { key, label: 'Word', extLabel: 'DOCX', icon: WordDocIcon };
    case 'image':
      return { key, label: 'Image', extLabel: 'IMG', icon: ImageFileIcon };
    case 'gslides':
      return { key, label: 'Google Slides', extLabel: 'SLIDES', icon: GoogleSlidesIcon };
    case 'gsheet':
      return { key, label: 'Google Sheets', extLabel: 'SHEETS', icon: GoogleSheetsIcon };
    case 'gdoc':
      return { key, label: 'Google Docs', extLabel: 'GDOC', icon: GoogleDocsIcon };
    case 'slack':
      return { key, label: 'Slack', extLabel: 'SLACK', icon: SlackLogo };
    case 'jira':
      return { key, label: 'Jira', extLabel: 'JIRA', icon: JiraLogo };
    case 'confluence':
      return { key, label: 'Confluence', extLabel: 'WIKI', icon: ConfluenceLogo };
    case 'gmail':
      return { key, label: 'Gmail', extLabel: 'MAIL', icon: GmailLogo };
    case 'outlook':
      return { key, label: 'Outlook', extLabel: 'MAIL', icon: OutlookLogo };
    case 'figma':
      return { key, label: 'Figma', extLabel: 'FIG', icon: FigmaLogo };
    default:
      return { key, label: 'Document', extLabel: 'DOC', icon: GenericPlatformLogo };
  }
}

export const DocumentFileIcon: React.FC<{
  doc: {
    fileName?: string | null;
    mimeType?: string | null;
    sourceApp?: string | null;
    docType?: string | null;
  };
  className?: string;
  showSourceBadge?: boolean;
}> = ({ doc, className = 'w-5 h-5', showSourceBadge = false }) => {
  const fileMeta = getDocumentFileTypeDisplay(doc);
  const FileIcon = fileMeta.icon;
  const srcMeta = getSourceMeta(doc.sourceApp || 'knowledge_library');
  const SrcIcon = srcMeta.icon;
  const isDifferentSource =
    doc.sourceApp &&
    !['slack', 'jira', 'confluence', 'gmail', 'outlook', 'figma'].includes(fileMeta.key);

  if (!showSourceBadge || !isDifferentSource) {
    return <FileIcon className={className} />;
  }

  return (
    <span className="relative inline-flex items-center justify-center shrink-0">
      <FileIcon className={className} />
      <span
        className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-white border border-slate-200 flex items-center justify-center shadow-2xs"
        title={srcMeta.label}
      >
        <SrcIcon className="w-2.5 h-2.5" />
      </span>
    </span>
  );
};

export const SOURCE_META: Record<string, SourceDisplay> = {
  knowledge_library: {
    label: 'Knowledge Library',
    shortLabel: 'Library',
    icon: KnowledgeLibraryLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#2F55FA]',
  },
  sharepoint: {
    label: 'Microsoft SharePoint',
    shortLabel: 'SharePoint',
    icon: SharePointLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#038387]',
  },
  teams: {
    label: 'Microsoft Teams',
    shortLabel: 'Teams',
    icon: TeamsLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#4B53BC]',
  },
  onedrive: {
    label: 'Microsoft OneDrive',
    shortLabel: 'OneDrive',
    icon: OneDriveLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#0078D4]',
  },
  outlook: {
    label: 'Microsoft Outlook',
    shortLabel: 'Outlook',
    icon: OutlookLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#0078D4]',
  },
  slack: {
    label: 'Slack',
    shortLabel: 'Slack',
    icon: SlackLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-slate-900',
  },
  google_drive: {
    label: 'Google Drive',
    shortLabel: 'Google Drive',
    icon: GoogleDriveLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-slate-900',
  },
  gmail: {
    label: 'Gmail',
    shortLabel: 'Gmail',
    icon: GmailLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#EA4335]',
  },
  confluence: {
    label: 'Confluence',
    shortLabel: 'Confluence',
    icon: ConfluenceLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#2684FF]',
  },
  jira: {
    label: 'Jira',
    shortLabel: 'Jira',
    icon: JiraLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#2684FF]',
  },
  github: {
    label: 'GitHub',
    shortLabel: 'GitHub',
    icon: GitHubLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#181717]',
  },
  salesforce: {
    label: 'Salesforce',
    shortLabel: 'Salesforce',
    icon: SalesforceLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#00A1E0]',
  },
  notion: {
    label: 'Notion',
    shortLabel: 'Notion',
    icon: NotionLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-slate-900',
  },
  dropbox: {
    label: 'Dropbox',
    shortLabel: 'Dropbox',
    icon: DropboxLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#0061FF]',
  },
  figma: {
    label: 'Figma',
    shortLabel: 'Figma',
    icon: FigmaLogo,
    badgeBg: 'bg-white border border-slate-200/90',
    badgeText: 'text-[#A259FF]',
  },
};

export const HOME_SEARCH_PRIMARY_SOURCES = [
  'slack',
  'google_drive',
  'jira',
  'confluence',
  'sharepoint',
  'github',
  'salesforce',
] as const;

export const HOME_SEARCH_EXTRA_SOURCES = [
  'teams',
  'onedrive',
  'outlook',
  'gmail',
  'figma',
  'notion',
  'dropbox',
  'knowledge_library',
] as const;

export function inferSourceAppFromName(nameOrProvider: string): string {
  const lower = (nameOrProvider || '').toLowerCase();
  if (lower in SOURCE_META) return lower;
  if (lower.includes('sharepoint')) return 'sharepoint';
  if (lower.includes('teams')) return 'teams';
  if (lower.includes('onedrive')) return 'onedrive';
  if (lower.includes('outlook')) return 'outlook';
  if (lower.includes('slack')) return 'slack';
  if (lower.includes('drive')) return 'google_drive';
  if (lower.includes('gmail')) return 'gmail';
  if (lower.includes('confluence')) return 'confluence';
  if (lower.includes('jira')) return 'jira';
  if (lower.includes('github')) return 'github';
  if (lower.includes('salesforce')) return 'salesforce';
  if (lower.includes('figma')) return 'figma';
  if (lower.includes('notion')) return 'notion';
  if (lower.includes('dropbox')) return 'dropbox';
  if (lower.includes('knowledge') || lower.includes('library')) return 'knowledge_library';
  return nameOrProvider;
}

export function getSourceMeta(sourceApp: string): SourceDisplay {
  const key = inferSourceAppFromName(sourceApp);
  return (
    SOURCE_META[key] ?? {
      label: sourceApp.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      shortLabel: sourceApp,
      icon: GenericPlatformLogo,
      badgeBg: 'bg-white border border-slate-200/90',
      badgeText: 'text-slate-700',
    }
  );
}

export function StatusIndicator({ status }: { status: string }) {
  const map: Record<string, { dot: string; label: string }> = {
    published: { dot: 'bg-emerald-600', label: 'Published' },
    approved: { dot: 'bg-sky-600', label: 'Approved' },
    in_review: { dot: 'bg-[#ea7a3c]', label: 'In Review' },
    draft: { dot: 'bg-neutral-400', label: 'Draft' },
    rejected: { dot: 'bg-red-600', label: 'Rejected' },
    archived: { dot: 'bg-neutral-500', label: 'Archived' },
    connected: { dot: 'bg-emerald-600', label: 'Connected' },
    configured: { dot: 'bg-sky-600', label: 'Configured' },
    paused: { dot: 'bg-amber-500', label: 'Paused' },
    not_configured: { dot: 'bg-neutral-400', label: 'Not Configured' },
    blocked_unconfigured: { dot: 'bg-amber-600', label: 'Awaiting Credentials' },
    success: { dot: 'bg-emerald-600', label: 'Succeeded' },
    error: { dot: 'bg-red-600', label: 'Error' },
    active: { dot: 'bg-emerald-600', label: 'Active' },
    invited: { dot: 'bg-[#5B5BF5]', label: 'Invited' },
    pending: { dot: 'bg-amber-500', label: 'Pending Approval' },
    deactivated: { dot: 'bg-red-500', label: 'Deactivated' },
    inactive: { dot: 'bg-red-500', label: 'Deactivated' },
  };
  const item = map[status] ?? {
    dot: 'bg-neutral-400',
    label: status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
  };
  return (
    <span className="inline-flex items-center gap-1.5 text-xs leading-none text-neutral-700 font-medium whitespace-nowrap shrink-0">
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${item.dot}`} />
      <span>{item.label}</span>
    </span>
  );
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatRelativeAge(iso?: string | null): string {
  if (!iso) return 'recently';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'recently';
  const diffDays = Math.max(0, Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24)));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return '1 day ago';
  if (diffDays < 30) return `${diffDays} days ago`;
  const months = Math.floor(diffDays / 30);
  if (months < 12) return `${months} mo ago`;
  return `${Math.floor(months / 12)} yr ago`;
}

export function isLiveExternalSourceUrl(url?: string | null): boolean {
  const raw = String(url || '').trim();
  if (!raw || raw === '#' || raw.startsWith('/')) return false;
  if (!/^https?:\/\//i.test(raw)) return false;
  // Filter seeded fictional demo URLs so clicking them doesn't open dead 404/403 pages
  if (
    /\/1ch-[a-z0-9-]+/i.test(raw) ||
    /\/\/1cloudhub\.slack\.com\//i.test(raw) ||
    /\/\/hub\.1cloudhub\.com\//i.test(raw) ||
    /sharepoint\.com\/sites\/1cloudhub/i.test(raw) ||
    /\/d\/1ch-/i.test(raw)
  ) {
    return false;
  }
  return true;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
