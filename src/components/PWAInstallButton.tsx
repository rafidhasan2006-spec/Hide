import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#141920] font-medium text-[#E6EDF3] transition hover:bg-[#1E2530] active:scale-[0.98] whitespace-nowrap shrink-0 ${
          compact ? 'px-3 text-xs' : 'px-4 text-sm'
        }`}
      >
        <Download className="h-4 w-4 text-[#10B981]" />
        {compact ? 'Install' : 'Install App'}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#141920] font-medium text-[#E6EDF3] transition hover:bg-[#1E2530] whitespace-nowrap shrink-0 ${
            compact ? 'px-3 text-xs' : 'px-4 text-sm'
          }`}
        >
          <Download className="h-4 w-4 text-[#10B981]" />
          {compact ? 'Install' : 'Install on iOS'}
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/75 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center">
            <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#141920] p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-display text-2xl font-bold tracking-wide text-white">
                  Install Sector Zero
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-[#9BA7B4] hover:bg-white/5 hover:text-white"
                  aria-label="Close guide"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#9BA7B4]">
                1. Tap the <strong className="text-white">Share</strong> button in Safari.
                <br />
                2. Select <strong className="text-white">Add to Home Screen</strong> for full-screen outdoor GPS play.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 min-h-[44px] w-full rounded-xl bg-[#10B981] font-semibold text-[#0B0E11] transition hover:bg-[#16CC90]"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
