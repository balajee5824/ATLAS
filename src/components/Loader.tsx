import React, { useEffect, useState } from 'react';
import { AtlasFullLogo } from '../hub/components/GleanBrand';

interface LoaderProps {
  onComplete: () => void;
}

export const Loader: React.FC<LoaderProps> = ({ onComplete }) => {
  const [step, setStep] = useState(0);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    // Check if user has ?autostart=1 or already saw loader in session
    const searchParams = new URLSearchParams(window.location.search);
    if (
      searchParams.get('autostart') === '1' ||
      sessionStorage.getItem('1ch_atlas_loader_seen') === '1' ||
      sessionStorage.getItem('identia_loader_seen') === '1'
    ) {
      onComplete();
      return;
    }

    const t1 = setTimeout(() => setStep(1), 150); // Resolving
    const t2 = setTimeout(() => setStep(2), 650); // Dot
    const t3 = setTimeout(() => setStep(3), 1050); // Stem
    const t4 = setTimeout(() => setStep(4), 1450); // D
    const t5 = setTimeout(() => setStep(5), 1850); // Identity
    const t6 = setTimeout(() => setExiting(true), 2500); // Dissolve out
    const t7 = setTimeout(() => {
      sessionStorage.setItem('1ch_atlas_loader_seen', '1');
      sessionStorage.removeItem('identia_loader_seen');
      onComplete();
    }, 3100);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
      clearTimeout(t5);
      clearTimeout(t6);
      clearTimeout(t7);
    };
  }, [onComplete]);

  const handleSkip = () => {
    sessionStorage.setItem('1ch_atlas_loader_seen', '1');
    sessionStorage.removeItem('identia_loader_seen');
    setExiting(true);
    setTimeout(onComplete, 400);
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-between px-8 md:px-16 bg-[#f1eeee] text-[#000000] transition-opacity duration-700 ease-out select-none ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Left Label */}
      <div className="w-1/4 flex justify-start">
        <span
          className={`font-mono-identia text-xs md:text-sm tracking-widest uppercase transition-all duration-700 ${
            step >= 1 ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-4'
          }`}
        >
          Unifying
        </span>
      </div>

      {/* Center Logo Mark */}
      <div className="flex flex-col items-center">
        <div
          className={`transition-all duration-500 ease-out ${
            step >= 2 ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
          }`}
        >
          <AtlasFullLogo heightClass="h-16 md:h-24" surface="light" alt="1CH ATLAS" />
        </div>

        <button
          onClick={handleSkip}
          className="mt-6 text-xs text-neutral-500 hover:text-black transition-colors underline cursor-pointer"
        >
          Skip intro
        </button>
      </div>

      {/* Right Label */}
      <div className="w-1/4 flex justify-end">
        <span
          className={`font-mono-identia text-xs md:text-sm tracking-widest uppercase transition-all duration-700 ${
            step >= 5 ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-4'
          }`}
        >
          1CH ATLAS
        </span>
      </div>
    </div>
  );
};
