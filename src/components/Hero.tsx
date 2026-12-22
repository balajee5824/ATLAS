import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import {
  ConfluenceLogo,
  JiraLogo,
  OneDriveLogo,
  OutlookLogo,
  PowerPointDeckIcon,
  SharePointLogo,
  SlackLogo,
  TeamsLogo,
  WordDocIcon,
} from '../hub/sourceMeta';

const HERO_TOOL_ICONS = [
  { label: 'Outlook', Icon: OutlookLogo },
  { label: 'SharePoint', Icon: SharePointLogo },
  { label: 'OneDrive', Icon: OneDriveLogo },
  { label: 'Teams', Icon: TeamsLogo },
  { label: 'Slack', Icon: SlackLogo },
  { label: 'Jira', Icon: JiraLogo },
  { label: 'Confluence', Icon: ConfluenceLogo },
];

interface HeroProps {
  onOpenContact: () => void;
  loaderComplete: boolean;
}

const DESKTOP_POSTER = '/assets/hero-desktop-clean.webp';
const MOBILE_POSTER = '/assets/hero-mobile-clean.webp';

export const Hero: React.FC<HeroProps> = ({ onOpenContact, loaderComplete }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [facetsActive, setFacetsActive] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches);
      setVideoPlaying(false);
    };
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Sync 3D render video playback with loader completion & viewport visibility
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !loaderComplete) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;

    video.muted = true;
    let isVisible = true;

    const tryPlay = () => {
      if (!isVisible) return;
      const p = video.play();
      if (p !== undefined) {
        p.catch(() => {
          video.addEventListener(
            'canplay',
            () => {
              if (isVisible) video.play().catch(() => {});
            },
            { once: true }
          );
        });
      }
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting;
        if (isVisible) {
          if (video.readyState >= 2) {
            tryPlay();
          } else {
            video.addEventListener('canplay', tryPlay, { once: true });
            video.load();
          }
        } else {
          video.pause();
        }
      },
      { rootMargin: '150px 0px' }
    );

    observer.observe(video);
    return () => observer.disconnect();
  }, [loaderComplete, isMobile]);

  const videoSrc = isMobile
    ? '/videos/hero-mobile-clean.mp4'
    : '/videos/hero-desktop-clean.mp4';

  return (
    <section id="hero" className="pt-[64px] md:pt-[70px] pb-4 md:pb-6 px-2 md:px-3 overflow-x-clip">
      <div className="relative mx-auto w-full max-w-[1600px] rounded-[20px] md:rounded-[24px] overflow-hidden min-h-[78vh] min-h-[78svh] md:h-[calc(100vh-88px)] md:h-[calc(100svh-88px)] md:min-h-[620px] lg:min-h-[680px] md:max-h-[940px] flex bg-gradient-to-tr from-[#f6d9c3] via-[#f2e8e2] to-[#cdecf8]">
        {/* Official 3D Render Background Video (Identity Tags Cleanly Removed) + Seamless Poster Layer */}
        <div className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none select-none">
          <video
            key={videoSrc}
            ref={videoRef}
            data-testid="hero-video"
            autoPlay={loaderComplete}
            loop
            muted
            playsInline
            preload="auto"
            aria-hidden="true"
            onPlaying={() => setVideoPlaying(true)}
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              if (!videoPlaying && t > 0) {
                setVideoPlaying(true);
              }
              const active = t >= 3.4;
              if (active !== facetsActive) {
                setFacetsActive(active);
              }
            }}
            className="w-full h-full object-cover object-[50%_-1px] md:object-[50%_0%]"
          >
            <source src={videoSrc} type="video/mp4" />
          </video>

          {/* Clean WebP poster overlaid until first video frame renders */}
          <picture
            aria-hidden="true"
            className={`absolute inset-0 w-full h-full transition-opacity duration-500 ease-out pointer-events-none ${
              videoPlaying ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <source media="(max-width: 767px)" srcSet={MOBILE_POSTER} />
            <img
              src={DESKTOP_POSTER}
              alt=""
              loading="eager"
              fetchPriority="high"
              className="w-full h-full object-cover object-[50%_-1px] md:object-[50%_0%]"
            />
          </picture>

          {/* 1CloudHub atmospheric tint blending warm peach/orange toward sky blue */}
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(125deg, rgba(79, 195, 232, 0.34) 0%, rgba(79, 195, 232, 0.14) 36%, rgba(247, 148, 30, 0.12) 72%, rgba(181, 132, 46, 0.14) 100%)',
            }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-[3px] pointer-events-none"
            style={{
              background:
                'linear-gradient(90deg, #4FC3E8 0%, #F7941E 36%, #7AC143 68%, #B5842E 100%)',
            }}
          />
        </div>

        {/* Floating Enterprise Knowledge Search Tags positioned inside the 3D Voronoi facets */}
        <div
          aria-hidden="true"
          data-testid="hero-search-tags"
          style={{
            transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
            transitionDelay: '200ms',
          }}
          className={`hidden lg:block absolute inset-0 z-10 pointer-events-none select-none transition-all duration-700 ${
            loaderComplete ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
          }`}
        >
          {/* Upper-Center 3D Facet: Word Document · 1CH · Company Deck */}
          <div
            className={`absolute top-[15.5%] left-[51.5%] flex items-end transition-all duration-500 ${
              facetsActive ? 'scale-100 opacity-100' : 'scale-[0.98] opacity-90'
            }`}
          >
            <div className="flex flex-col items-center -mb-5">
              <div className="w-[1px] h-7 bg-gradient-to-t from-black/45 to-white/90 rotate-[24deg] origin-bottom" />
              <span className="w-2 h-2 rounded-full bg-[#4FC3E8] ring-4 ring-white/55 shadow-sm" />
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/88 backdrop-blur-md border border-black/15 shadow-[0_8px_24px_rgba(15,23,42,0.10)] mb-1 ml-1">
              <WordDocIcon className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-mono-identia uppercase tracking-wider text-slate-900 font-medium whitespace-nowrap">
                1CH <span className="text-slate-400 mx-0.5">·</span> Company Deck
              </span>
            </div>
          </div>

          {/* Right 3D Facet: PowerPoint · #Industry Case Study */}
          <div
            className={`absolute top-[37.5%] left-[69%] lg:left-[70%] flex items-center transition-all duration-500 ${
              facetsActive ? 'scale-100 opacity-100' : 'scale-[0.98] opacity-90'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-[#F7941E] ring-4 ring-white/55 shadow-sm shrink-0" />
            <div className="h-[1px] w-7 lg:w-10 bg-gradient-to-r from-black/35 via-white/80 to-white/95" />
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/88 backdrop-blur-md border border-black/15 shadow-[0_8px_24px_rgba(15,23,42,0.10)]">
              <PowerPointDeckIcon className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-mono-identia uppercase tracking-wider text-slate-900 font-medium whitespace-nowrap">
                #Industry Case Study
              </span>
            </div>
          </div>

          {/* Left-Center Facet: SharePoint · SOLUTION DECK */}
          <div
            className={`absolute top-[52%] right-[57%] lg:right-[58%] flex items-center transition-all duration-500 ${
              facetsActive ? 'scale-100 opacity-100' : 'scale-[0.98] opacity-90'
            }`}
          >
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/88 backdrop-blur-md border border-black/15 shadow-[0_8px_24px_rgba(15,23,42,0.10)]">
              <SharePointLogo className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-mono-identia uppercase tracking-wider text-slate-900 font-medium whitespace-nowrap">
                SHAREPOINT <span className="text-slate-400 mx-0.5">·</span> SOLUTION DECK
              </span>
            </div>
            <div className="h-[1px] w-7 lg:w-10 bg-gradient-to-l from-black/35 via-white/80 to-white/95" />
            <span className="w-2 h-2 rounded-full bg-[#7AC143] ring-4 ring-white/55 shadow-sm shrink-0" />
          </div>

          {/* Lower-Right 3D Facet: Verified | 94% match */}
          <div
            className={`absolute bottom-[16%] left-[67%] lg:left-[68%] flex items-center transition-all duration-500 ${
              facetsActive ? 'scale-100 opacity-100' : 'scale-[0.98] opacity-90'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-[#7AC143] ring-4 ring-white/55 shadow-sm shrink-0" />
            <div className="h-[1px] w-7 lg:w-9 bg-gradient-to-r from-black/35 via-white/80 to-white/95" />
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/90 backdrop-blur-md border border-black/15 shadow-[0_8px_24px_rgba(15,23,42,0.12)]">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#4E8B22] shrink-0" />
              <span className="text-[11px] font-mono-identia uppercase tracking-wider text-[#2F6311] font-semibold whitespace-nowrap">
                Verified
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-[11px] font-mono-identia font-semibold text-[#0284C7] whitespace-nowrap">
                94% match
              </span>
            </div>
          </div>
        </div>

        {/* Hero Typography & CTA Overlay matching existing layout */}
        <div className="relative z-20 w-full h-full px-5 sm:px-8 md:px-10 py-8 sm:py-12 md:py-14 flex flex-col justify-between">
          {/* Top-Left Headline */}
          <div
            style={{ transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
            className={`max-w-[780px] pt-2 sm:pt-4 md:pt-8 transition-all duration-700 ${
              loaderComplete ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-5'
            }`}
          >
            <h1 className="text-[1.9rem] min-[380px]:text-[2.25rem] sm:text-5xl md:text-[3.1rem] lg:text-[3.35rem] xl:text-[3.65rem] font-normal leading-[1.06] tracking-[-0.03em] text-black">
              One governed source <br className="hidden min-[340px]:inline" />
              of truth for <br />
              1CloudHub.
            </h1>
          </div>

          {/* Bottom-Left Subheadline & Primary CTA */}
          <div
            style={{
              transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
              transitionDelay: '140ms',
            }}
            className={`max-w-[320px] sm:max-w-[380px] mt-auto pt-8 sm:pt-12 space-y-4 sm:space-y-5 transition-all duration-700 ${
              loaderComplete ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-5'
            }`}
          >
            <p className="text-[14px] min-[380px]:text-[15px] sm:text-base md:text-[17px] text-black/85 leading-[1.4] font-normal">
              Our internal platform that brings approved documents and knowledge from across 1CloudHub&apos;s tools — Outlook, SharePoint, OneDrive, Teams, Slack, Jira, and Confluence — into one governed, searchable workspace.
            </p>

            <div className="flex flex-wrap items-center gap-2" aria-label="Connected 1CloudHub tools">
              {HERO_TOOL_ICONS.map(({ label, Icon }) => (
                <span
                  key={label}
                  title={label}
                  aria-label={label}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/85 backdrop-blur-md border border-black/10 shadow-[0_4px_12px_rgba(15,23,42,0.08)]"
                >
                  <Icon className="w-4 h-4 shrink-0" />
                </span>
              ))}
            </div>

            <div>
              <button
                onClick={onOpenContact}
                className="px-5 py-3 rounded-[10px] bg-[#0284C7] text-white text-sm font-medium hover:bg-[#0369A1] shadow-sm active:scale-[0.98] transition-all cursor-pointer inline-flex items-center justify-center"
              >
                <span>Sign in to 1CH ATLAS</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
