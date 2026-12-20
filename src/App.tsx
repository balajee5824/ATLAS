/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useState } from 'react';
import { Loader } from './components/Loader';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { TrustedPartners } from './components/TrustedPartners';
import { GraphIntelligence } from './components/GraphIntelligence';
import { Capabilities } from './components/Capabilities';
import { UseCases } from './components/UseCases';
import { Footer } from './components/Footer';
import { CookieBanner } from './components/CookieBanner';
import { ContactModal } from './components/ContactModal';
import { ErrorBoundary } from './hub/components/ErrorBoundary';
import type { HubScreen } from './hub/types';

const WorkspaceShell = React.lazy(() =>
  import('./hub/WorkspaceShell').then((mod) => ({ default: mod.WorkspaceShell })),
);

const VALID_SCREENS: HubScreen[] = [
  'home',
  'library',
  'upload',
  'search',
  'assistant',
  'doc-preview',
  'doc-details',
  'connectors',
  'connector-config',
  'connector-logs',
  'connector-migration',
  'governance',
  'approvals',
  'calendar',
  'localization',
  'versions',
  'verification',
  'collections',
  'analytics',
  'admin',
  'admin-users',
  'admin-taxonomy',
  'admin-rollout',
  'directory',
  'deck-compiler',
];

function getInitialRouteState(): {
  view: 'landing' | 'app';
  screen: HubScreen;
  preview: boolean;
} {
  if (typeof window === 'undefined') {
    return { view: 'landing', screen: 'home', preview: false };
  }
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view') === 'app' ? 'app' : 'landing';
  const rawScreen = params.get('screen') as HubScreen | null;
  const screen = rawScreen && VALID_SCREENS.includes(rawScreen) ? rawScreen : 'home';
  const preview = params.get('preview') === '1';
  return { view, screen, preview };
}

export default function App() {
  const initial = getInitialRouteState();
  const [view, setView] = useState<'landing' | 'app'>(initial.view);
  const [initialScreen, setInitialScreen] = useState<HubScreen>(initial.screen);
  const [initialPreview, setInitialPreview] = useState<boolean>(initial.preview);
  const [loaderComplete, setLoaderComplete] = useState(initial.view === 'app');
  const [contactOpen, setContactOpen] = useState(false);
  const [cookiePrefsOpen, setCookiePrefsOpen] = useState(false);

  const openWorkspace = (targetScreen: HubScreen = 'home', preview = false) => {
    setInitialScreen(targetScreen);
    setInitialPreview(preview);
    setView('app');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleSelectUseCase = (title: string) => {
    const lower = title.toLowerCase();
    if (lower.includes('search')) openWorkspace('search');
    else if (lower.includes('assistant')) openWorkspace('assistant');
    else if (lower.includes('connector')) openWorkspace('connectors');
    else if (lower.includes('governance')) openWorkspace('governance');
    else openWorkspace('library');
  };

  if (view === 'app') {
    return (
      <ErrorBoundary>
        <Suspense
          fallback={
            <div className="min-h-screen min-h-[100dvh] flex items-center justify-center bg-[#f1eeee] text-sm text-neutral-600">
              Loading 1CH ATLAS Workspace...
            </div>
          }
        >
          <WorkspaceShell
            initialScreen={initialScreen}
            initialPreviewMode={initialPreview}
            onExitToLanding={() => {
              setView('landing');
              setLoaderComplete(true);
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen min-h-[100dvh] overflow-x-clip bg-[#f1eeee] text-black selection:bg-black selection:text-white relative">
      {/* Brand Intro Loader */}
      {!loaderComplete && (
        <Loader onComplete={() => setLoaderComplete(true)} />
      )}

      {/* Persistent Navigation Header */}
      <Navbar
        onOpenContact={() => setContactOpen(true)}
        onOpenDemo={() => openWorkspace('home')}
      />

      {/* Main Content Area */}
      <main id="main">
        {/* Hero Section */}
        <Hero onOpenContact={() => openWorkspace('home')} loaderComplete={loaderComplete} />

        {/* Connected Ecosystem and Statistics */}
        <TrustedPartners />

        {/* Enterprise Knowledge Graph Dark Section */}
        <GraphIntelligence />

        {/* Three Pillars One Platform */}
        <Capabilities onOpenContact={() => openWorkspace('home')} />

        {/* Core Modules */}
        <UseCases onSelectUseCase={handleSelectUseCase} />
      </main>

      {/* WebGL Glow Persistent Footer */}
      <Footer
        onOpenContact={() => setContactOpen(true)}
        onOpenDemo={() => openWorkspace('home')}
        onOpenCookiePrefs={() => setCookiePrefsOpen(true)}
      />

      {/* Interactive Modals and Cookie Consent */}
      <CookieBanner
        forceOpen={cookiePrefsOpen}
        onClose={() => setCookiePrefsOpen(false)}
      />
      <ContactModal
        isOpen={contactOpen}
        onClose={() => setContactOpen(false)}
      />
      </div>
    </ErrorBoundary>
  );
}
