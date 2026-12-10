import React from 'react';
import { Check, Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export const PWAInstallButton: React.FC = () => {
  const { canInstall, isInstalled, promptInstall } = usePWAInstall();

  if (isInstalled) {
    return (
      <div className="w-full py-2 px-3 rounded-[11px] bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium inline-flex items-center justify-center gap-1.5">
        <Check className="w-3.5 h-3.5" />
        <span>Installed as Field PWA</span>
      </div>
    );
  }

  if (!canInstall) {
    return (
      <div className="w-full py-1.5 px-3 rounded-[11px] bg-black/5 text-[#555c62] text-[10.5px] text-center">
        PWA Ready · Use browser menu → Install App for offline field use
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void promptInstall()}
      className="w-full py-2 px-3 rounded-full bg-[#0b2cf2] hover:bg-[#1436ff] text-white text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
    >
      <Download className="w-3.5 h-3.5" />
      <span>Install ReliefMesh Field PWA</span>
    </button>
  );
};
