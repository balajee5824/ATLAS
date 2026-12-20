import React, { useState, useEffect } from 'react';

interface CookieBannerProps {
  forceOpen?: boolean;
  onClose?: () => void;
}

const COOKIE_CONSENT_KEY = '1ch_atlas_cookie_consent';
const LEGACY_COOKIE_CONSENT_KEY = 'identia_cookie_consent';

export const CookieBanner: React.FC<CookieBannerProps> = ({ forceOpen = false, onClose }) => {
  const [visible, setVisible] = useState(false);
  const [manageSettings, setManageSettings] = useState(false);
  const [prefs, setPrefs] = useState({
    essential: true,
    analytics: true,
    marketing: false,
  });

  useEffect(() => {
    const consent =
      localStorage.getItem(COOKIE_CONSENT_KEY) || localStorage.getItem(LEGACY_COOKIE_CONSENT_KEY);
    if (!consent || forceOpen) {
      setVisible(true);
    }
  }, [forceOpen]);

  const persistConsent = (value: string) => {
    localStorage.setItem(COOKIE_CONSENT_KEY, value);
    localStorage.removeItem(LEGACY_COOKIE_CONSENT_KEY);
  };

  const handleAcceptAll = () => {
    persistConsent('all');
    setVisible(false);
    if (onClose) onClose();
  };

  const handleRejectAll = () => {
    persistConsent('essential_only');
    setVisible(false);
    if (onClose) onClose();
  };

  const handleSaveSettings = () => {
    persistConsent(JSON.stringify(prefs));
    setVisible(false);
    setManageSettings(false);
    if (onClose) onClose();
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-label="Cookie consent"
      className="fixed bottom-4 right-4 z-50 max-w-lg w-[calc(100%-2rem)] bg-white rounded-2xl p-5 md:p-6 shadow-2xl border border-black/10 text-black text-sm animate-in slide-in-from-bottom-4 duration-300"
    >
      {!manageSettings ? (
        <div className="space-y-4">
          <p className="text-neutral-700 leading-relaxed text-xs md:text-sm font-normal">
            1CH ATLAS uses essential session cookies for internal sign-in and optional analytics to improve 1CloudHub search quality. Click Accept all or customize in Manage settings.
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              onClick={handleAcceptAll}
              className="px-4 py-2 rounded-full bg-black text-white text-xs font-medium hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              Accept all
            </button>
            <button
              onClick={handleRejectAll}
              className="px-4 py-2 rounded-full border border-black/20 text-neutral-800 text-xs font-medium hover:bg-black/5 transition-colors cursor-pointer"
            >
              Essential only
            </button>
            <button
              onClick={() => setManageSettings(true)}
              className="px-4 py-2 rounded-full text-neutral-600 text-xs font-medium hover:text-black transition-colors cursor-pointer"
            >
              Manage settings
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-black/10 pb-2.5">
            <h4 className="font-medium text-sm text-black">Session Preferences</h4>
            <button
              onClick={() => setManageSettings(false)}
              className="text-xs text-neutral-500 hover:text-black cursor-pointer"
            >
              Back
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <span className="font-medium">Strictly Necessary</span>
                <p className="text-neutral-500 mt-0.5 leading-snug">
                  Required for 1CloudHub sign-in and workspace sessions.
                </p>
              </div>
              <input type="checkbox" checked disabled className="rounded shrink-0" />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <span className="font-medium">Search &amp; Workspace Analytics</span>
                <p className="text-neutral-500 mt-0.5 leading-snug">
                  Helps 1CloudHub Knowledge Ops improve internal search quality.
                </p>
              </div>
              <input
                type="checkbox"
                checked={prefs.analytics}
                onChange={(e) => setPrefs({ ...prefs, analytics: e.target.checked })}
                className="rounded shrink-0 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <span className="font-medium">Workspace Preferences</span>
                <p className="text-neutral-500 mt-0.5 leading-snug">
                  Remembers your office filters and preferred views.
                </p>
              </div>
              <input
                type="checkbox"
                checked={prefs.marketing}
                onChange={(e) => setPrefs({ ...prefs, marketing: e.target.checked })}
                className="rounded shrink-0 cursor-pointer"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-black/10">
            <button
              onClick={handleSaveSettings}
              className="px-4 py-1.5 rounded-full bg-black text-white text-xs font-medium hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              Save Preferences
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
