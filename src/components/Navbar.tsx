import React, { useState, useEffect, useRef } from 'react';
import { AtlasFullLogo } from '../hub/components/GleanBrand';
import type { HubScreen } from '../hub/types';

interface NavbarProps {
  onOpenContact: () => void;
  onOpenDemo: () => void;
  onSelectModule?: (screen: HubScreen) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenContact, onOpenDemo, onSelectModule }) => {
  const [activeDropdown, setActiveDropdown] = useState<'use-cases' | 'resources' | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [darkNav, setDarkNav] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
      const darkIds = ['graph', 'capabilities'];
      const probeY = 76;
      const inDark = darkIds.some((id) => {
        const el = document.getElementById(id);
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        return rect.top <= probeY && rect.bottom > probeY;
      });
      setDarkNav(inDark);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Dismiss dropdowns and mobile drawer on Escape / outside click, and lock body scroll while drawer open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveDropdown(null);
        setMobileMenuOpen(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setActiveDropdown(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  const handleMouseEnter = (menu: 'use-cases' | 'resources') => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setActiveDropdown(menu);
  };

  const handleMouseLeave = () => {
    timeoutRef.current = setTimeout(() => {
      setActiveDropdown(null);
    }, 250);
  };

  const toggleDropdown = (menu: 'use-cases' | 'resources') => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setActiveDropdown((prev) => (prev === menu ? null : menu));
  };

  const launchModule = (screen: HubScreen) => {
    setActiveDropdown(null);
    setMobileMenuOpen(false);
    if (onSelectModule) {
      onSelectModule(screen);
    } else {
      onOpenDemo();
    }
  };

  return (
    <header
      ref={navRef}
      className={`fixed top-0 left-0 right-0 z-40 pt-[env(safe-area-inset-top)] transition-colors duration-300 ${
        darkNav
          ? 'backdrop-blur-md bg-black/90 text-white border-b border-white/10'
          : scrolled
            ? 'backdrop-blur-md bg-[#f1eeee]/92 text-black'
            : 'bg-[#f1eeee] text-black'
      }`}
    >
      {/* Top Banner skip link for a11y */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-black focus:text-white focus:px-3 focus:py-1 focus:rounded-md text-xs"
      >
        Skip to main content
      </a>

      {/* Main Bar */}
      <div className="mx-auto max-w-[1440px] px-3 sm:px-4 md:px-8 py-3 sm:py-4">
        <div className="flex items-center justify-between gap-2">
          {/* Logo */}
          <a
            href="#hero"
            aria-label="1CH ATLAS home"
            className="flex items-center shrink-0 hover:opacity-90 transition-all"
          >
            <AtlasFullLogo
              heightClass="h-8 min-[400px]:h-9 md:h-11"
              surface={darkNav ? 'dark' : 'light'}
              alt="1CH ATLAS"
            />
          </a>

          {/* Desktop Nav Links */}
          <nav aria-label="Main" className="hidden lg:flex items-center gap-1 xl:gap-2">
            <a
              href="#capabilities"
              className={`px-3.5 py-1.5 text-sm font-medium rounded-full transition-all ${
                darkNav
                  ? 'text-white/80 hover:text-[#4FC3E8] hover:bg-[#4FC3E8]/10'
                  : 'text-black/80 hover:text-[#0284C7] hover:bg-[#4FC3E8]/10'
              }`}
            >
              Platform
            </a>

            {/* Modules with dropdown */}
            <div
              className="relative"
              onMouseEnter={() => handleMouseEnter('use-cases')}
              onMouseLeave={handleMouseLeave}
            >
              <button
                type="button"
                onClick={() => toggleDropdown('use-cases')}
                className={`px-3.5 py-1.5 text-sm font-medium rounded-full flex items-center gap-1.5 transition-all cursor-pointer ${
                  activeDropdown === 'use-cases'
                    ? darkNav
                      ? 'text-[#4FC3E8] bg-[#4FC3E8]/15'
                      : 'text-[#0284C7] bg-[#4FC3E8]/15'
                    : darkNav
                      ? 'text-white/80 hover:text-[#4FC3E8] hover:bg-[#4FC3E8]/10'
                      : 'text-black/80 hover:text-[#0284C7] hover:bg-[#4FC3E8]/10'
                }`}
                aria-expanded={activeDropdown === 'use-cases'}
              >
                <span>Modules</span>
                <span className="text-xs transition-transform duration-200">
                  {activeDropdown === 'use-cases' ? '−' : '+'}
                </span>
              </button>

              {/* Modules Mega Menu */}
              {activeDropdown === 'use-cases' && (
                <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-[min(720px,calc(100vw-2rem))] bg-white rounded-2xl shadow-xl border border-[#4FC3E8]/25 p-6 z-50 text-black">
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => launchModule('search')}
                      className="group p-3 rounded-xl hover:bg-[#4FC3E8]/8 transition-colors flex items-start gap-3 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[#4FC3E8]/15 text-[#0284C7] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <circle cx="11" cy="11" r="8" />
                          <line x1="21" y1="21" x2="16.65" y2="16.65" />
                        </svg>
                      </div>
                      <div>
                        <div className="font-medium text-sm text-black">AI Enterprise Search</div>
                        <div className="text-xs text-neutral-500 mt-0.5">Unified semantic search across every connected tool and file.</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => launchModule('assistant')}
                      className="group p-3 rounded-xl hover:bg-[#F7941E]/8 transition-colors flex items-start gap-3 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[#F7941E]/15 text-[#D97706] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <rect x="3" y="11" width="18" height="10" rx="2" />
                          <circle cx="12" cy="5" r="2" />
                          <path d="M12 7v4" />
                          <line x1="8" y1="16" x2="8" y2="16" />
                          <line x1="16" y1="16" x2="16" y2="16" />
                        </svg>
                      </div>
                      <div>
                        <div className="font-medium text-sm text-black">AI Knowledge Assistant</div>
                        <div className="text-xs text-neutral-500 mt-0.5">Cited answers grounded strictly in approved company records.</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => launchModule('deck-compiler')}
                      className="group p-3 rounded-xl hover:bg-[#0284C7]/8 transition-colors flex items-start gap-3 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[#0284C7]/12 text-[#0284C7] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <rect x="2" y="3" width="20" height="14" rx="2" />
                          <line x1="8" y1="21" x2="16" y2="21" />
                          <line x1="12" y1="17" x2="12" y2="21" />
                        </svg>
                      </div>
                      <div>
                        <div className="font-medium text-sm text-black">Assemble Deck</div>
                        <div className="text-xs text-neutral-500 mt-0.5">Compile client-ready presentations from approved slides and PDFs.</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => launchModule('connectors')}
                      className="group p-3 rounded-xl hover:bg-[#7AC143]/10 transition-colors flex items-start gap-3 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[#7AC143]/15 text-[#4E8B22] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <circle cx="12" cy="12" r="3" />
                          <circle cx="19" cy="12" r="2" />
                          <circle cx="5" cy="12" r="2" />
                          <path d="M12 9V5" />
                          <path d="M12 19v-4" />
                        </svg>
                      </div>
                      <div>
                        <div className="font-medium text-sm text-black">Connectors & Integrations</div>
                        <div className="text-xs text-neutral-500 mt-0.5">Sync Outlook, SharePoint, OneDrive, Teams, Slack, Jira, and Confluence.</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => launchModule('governance')}
                      className="group p-3 rounded-xl hover:bg-[#B5842E]/10 transition-colors flex items-start gap-3 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[#B5842E]/15 text-[#8F651D] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        </svg>
                      </div>
                      <div>
                        <div className="font-medium text-sm text-black">Content Governance</div>
                        <div className="text-xs text-neutral-500 mt-0.5">Structured Draft-to-Publish approvals, versions, and review cycles.</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => launchModule('library')}
                      className="group p-3 rounded-xl hover:bg-[#4FC3E8]/8 transition-colors flex items-start gap-3 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[#4FC3E8]/15 text-[#0284C7] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                        </svg>
                      </div>
                      <div>
                        <div className="font-medium text-sm text-black">Knowledge Library</div>
                        <div className="text-xs text-neutral-500 mt-0.5">Central repository with AI auto-tagging, RBAC permissions, and audit history.</div>
                      </div>
                    </button>
                  </div>

                  {/* Dropdown footer bar */}
                  <div className="mt-4 pt-4 border-t border-black/10 flex flex-wrap items-center gap-2 text-[11px] text-neutral-500 font-mono-identia">
                    <span>Built for global teams across:</span>
                    <span className="text-[#0284C7] font-sans font-medium">Engineering</span>
                    <span className="text-[#4FC3E8]">•</span>
                    <span className="text-[#8F651D] font-sans font-medium">Legal & Compliance</span>
                    <span className="text-[#B5842E]">•</span>
                    <span className="text-[#4E8B22] font-sans font-medium">Operations</span>
                    <span className="text-[#7AC143]">•</span>
                    <span className="text-[#D97706] font-sans font-medium">Sales</span>
                    <span className="text-[#F7941E]">•</span>
                    <span className="text-black font-sans font-medium">Leadership</span>
                  </div>
                </div>
              )}
            </div>

            {/* Resources with dropdown */}
            <div
              className="relative"
              onMouseEnter={() => handleMouseEnter('resources')}
              onMouseLeave={handleMouseLeave}
            >
              <button
                type="button"
                onClick={() => toggleDropdown('resources')}
                className={`px-3.5 py-1.5 text-sm font-medium rounded-full flex items-center gap-1.5 transition-all cursor-pointer ${
                  activeDropdown === 'resources'
                    ? darkNav
                      ? 'text-[#F7941E] bg-[#F7941E]/15'
                      : 'text-[#D97706] bg-[#F7941E]/15'
                    : darkNav
                      ? 'text-white/80 hover:text-[#F7941E] hover:bg-[#F7941E]/10'
                      : 'text-black/80 hover:text-[#D97706] hover:bg-[#F7941E]/10'
                }`}
                aria-expanded={activeDropdown === 'resources'}
              >
                <span>Resources</span>
                <span className="text-xs transition-transform duration-200">
                  {activeDropdown === 'resources' ? '−' : '+'}
                </span>
              </button>

              {activeDropdown === 'resources' && (
                <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-[min(340px,calc(100vw-2rem))] bg-white rounded-2xl shadow-xl border border-[#F7941E]/25 p-4 z-50 text-black">
                  <div className="space-y-1">
                    <a
                      href="#use-cases"
                      onClick={() => setActiveDropdown(null)}
                      className="p-2.5 rounded-xl hover:bg-[#B5842E]/10 transition-colors block"
                    >
                      <div className="font-medium text-sm text-black">Governance Playbook</div>
                      <div className="text-xs text-neutral-500">Draft, review, approval, and periodic audit workflows</div>
                    </a>
                    <a
                      href="#capabilities"
                      onClick={() => setActiveDropdown(null)}
                      className="p-2.5 rounded-xl hover:bg-[#4FC3E8]/10 transition-colors block"
                    >
                      <div className="font-medium text-sm text-black">Architecture Overview</div>
                      <div className="text-xs text-neutral-500">Permission-aware indexing and grounded AI retrieval</div>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveDropdown(null);
                        onOpenDemo();
                      }}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-[#7AC143]/12 transition-colors block cursor-pointer"
                    >
                      <div className="font-medium text-sm text-[#0284C7] flex items-center justify-between">
                        <span>Sign in to 1CH ATLAS</span>
                        <span className="text-xs">↗</span>
                      </div>
                      <div className="text-xs text-neutral-500">Access the internal 1CloudHub workspace</div>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </nav>

          {/* Action buttons matching merged chamfered pair */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenDemo}
              className={`sm:btn-merge-right rounded-full sm:rounded-none px-3.5 py-2 sm:pl-4 sm:pr-5 text-xs md:text-sm font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                darkNav
                  ? 'bg-[#4FC3E8]/20 text-[#4FC3E8] hover:bg-[#4FC3E8]/30'
                  : 'bg-[#DFF4FC] text-[#0369A1] hover:bg-[#C7EBFA]'
              }`}
            >
              <span>Sign in</span>
              <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor" className="shrink-0">
                <path d="M3.63003 4.28823C3.63003 3.92583 3.92365 3.63228 4.28604 3.63223L11.6955 3.63223C11.8684 3.62821 12.0427 3.69091 12.1747 3.82281C12.2268 3.87496 12.2653 3.93556 12.2962 3.99821C12.3024 4.01075 12.3101 4.02252 12.3156 4.0355C12.349 4.11592 12.3666 4.20112 12.3667 4.28685L12.3667 11.7129C12.3665 12.0752 12.073 12.3689 11.7107 12.3689C11.3484 12.3688 11.0548 12.0751 11.0546 11.7129V6.92716C11.0546 6.53738 10.5834 6.34219 10.3078 6.6178L4.75007 12.1755C4.49379 12.4318 4.07828 12.4318 3.822 12.1755C3.56591 11.9192 3.56578 11.5037 3.822 11.2474L9.37833 5.6911C9.65394 5.41549 9.45874 4.94424 9.06897 4.94424L4.28604 4.94424C3.92374 4.94419 3.63019 4.6505 3.63003 4.28823Z" />
              </svg>
            </button>

            <button
              type="button"
              onClick={onOpenContact}
              className={`hidden sm:inline-flex btn-merge-left -ml-1 pl-5 pr-4 py-2 text-xs md:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                darkNav
                  ? 'bg-[#F7941E] text-black hover:bg-[#FFA63D]'
                  : 'bg-[#F7941E] text-white hover:bg-[#DF7E0D]'
              }`}
            >
              IT Support
            </button>

            {/* Mobile / Tablet Hamburger Button (44x44 touch target) */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className={`lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full cursor-pointer ml-1 transition-colors ${
                darkNav ? 'text-white hover:bg-white/10' : 'text-black hover:bg-black/5'
              }`}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                {mobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile / Tablet Drawer (anchored dynamically below header; safe-area & orientation safe) */}
      {mobileMenuOpen && (
        <div className="lg:hidden absolute inset-x-0 top-full h-[calc(100vh-100%)] h-[calc(100dvh-100%)] bg-[#f1eeee] z-40 overflow-y-auto px-5 sm:px-6 pt-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] border-t border-black/10 text-black">
          <div className="flex flex-col gap-4 text-base font-medium">
            <a
              href="#capabilities"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2 border-b border-black/5"
            >
              Platform
            </a>
            <div>
              <div className="text-xs uppercase tracking-wider text-neutral-500 font-mono-identia mb-2">Modules</div>
              <div className="pl-2 space-y-2.5">
                <button type="button" onClick={() => launchModule('search')} className="block w-full text-left text-sm text-neutral-800 cursor-pointer">
                  AI Enterprise Search
                </button>
                <button type="button" onClick={() => launchModule('assistant')} className="block w-full text-left text-sm text-neutral-800 cursor-pointer">
                  AI Knowledge Assistant
                </button>
                <button type="button" onClick={() => launchModule('deck-compiler')} className="block w-full text-left text-sm text-neutral-800 cursor-pointer">
                  Assemble Deck
                </button>
                <button type="button" onClick={() => launchModule('connectors')} className="block w-full text-left text-sm text-neutral-800 cursor-pointer">
                  Connectors & Integrations
                </button>
                <button type="button" onClick={() => launchModule('governance')} className="block w-full text-left text-sm text-neutral-800 cursor-pointer">
                  Content Governance
                </button>
                <button type="button" onClick={() => launchModule('library')} className="block w-full text-left text-sm text-neutral-800 cursor-pointer">
                  Knowledge Library
                </button>
              </div>
            </div>
            <a
              href="#footer"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2 border-b border-black/5"
            >
              About
            </a>

            <div className="pt-4 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenDemo();
                }}
                className="w-full py-3 rounded-full border border-black/20 text-center font-medium bg-white cursor-pointer"
              >
                Sign in to 1CH ATLAS ↗
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenContact();
                }}
                className="w-full py-3 rounded-full bg-black text-white text-center font-medium cursor-pointer"
              >
                IT Support
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
