import React, { useState } from 'react';

interface AsasLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  subtitle?: string;
}

export const AsasLogo: React.FC<AsasLogoProps> = ({
  size = 'md',
  showSubtitle = true,
  subtitle = 'Aplikasi Simpel Asesmen Sekolah',
}) => {
  const [imgError, setImgError] = useState(false);

  const dim =
    size === 'lg' ? 'h-20 w-20' : size === 'sm' ? 'h-9 w-9' : 'h-12 w-12';
  const titleSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-lg';

  return (
    <div className="flex items-center gap-3">
      <div
        className={`${dim} shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-0.5 shadow-xs`}
      >
        {!imgError ? (
          <img
            src="/assets/aistudio/IMG-20261201-WA0020_7e2f9517.jpg"
            alt="Logo ASAS SMP Negeri 10 Paguyaman"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="h-full w-full rounded-lg object-contain"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center rounded-lg bg-blue-700 text-xs font-extrabold tracking-tight text-white">
            ASAS
          </div>
        )}
      </div>
      <div className="min-w-0">
        <div className={`${titleSize} font-extrabold tracking-tight text-slate-900 leading-tight`}>
          ASAS
        </div>
        {showSubtitle && (
          <p className="text-xs text-slate-600 truncate">{subtitle}</p>
        )}
      </div>
    </div>
  );
};
