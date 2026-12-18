import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md';
  subtitleLayout?: 'stacked' | 'inline';
}

export const BrandLogoMark: React.FC<{ className?: string }> = ({
  className = 'h-9 w-9',
}) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="c100BgSoccer" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#172030" />
        <stop offset="100%" stopColor="#0B0E11" />
      </linearGradient>
      <linearGradient id="c100BorderSoccer" x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FACC15" />
        <stop offset="50%" stopColor="#F59E0B" />
        <stop offset="100%" stopColor="#38BDF8" />
      </linearGradient>
      <linearGradient id="c100GoldBlue" x1="10" y1="14" x2="54" y2="52" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FDE047" />
        <stop offset="45%" stopColor="#FACC15" />
        <stop offset="100%" stopColor="#38BDF8" />
      </linearGradient>
    </defs>

    {/* Card escuro + borda gradiente amarelo com azul */}
    <rect x="3" y="3" width="58" height="58" rx="15" fill="url(#c100BgSoccer)" />
    <rect
      x="3.75"
      y="3.75"
      width="56.5"
      height="56.5"
      rx="14.25"
      stroke="url(#c100BorderSoccer)"
      strokeOpacity="0.88"
      strokeWidth="2.2"
    />

    {/* Corpo da Calculadora (esquerda / fundo) */}
    <rect
      x="11"
      y="12"
      width="29"
      height="39"
      rx="6"
      fill="#0E141F"
      stroke="#FACC15"
      strokeWidth="2.3"
    />
    {/* Visor da Calculadora */}
    <rect
      x="15"
      y="16"
      width="21"
      height="8"
      rx="2.5"
      fill="#FACC15"
      fillOpacity="0.22"
      stroke="#FACC15"
      strokeWidth="1.5"
    />
    {/* Teclas da Calculadora */}
    <rect x="15.5" y="28.5" width="5" height="4.5" rx="1.2" fill="#FACC15" />
    <rect x="23" y="28.5" width="5" height="4.5" rx="1.2" fill="#FACC15" fillOpacity="0.7" />
    <rect x="15.5" y="35.5" width="5" height="4.5" rx="1.2" fill="#FACC15" fillOpacity="0.7" />
    <rect x="23" y="35.5" width="5" height="4.5" rx="1.2" fill="#38BDF8" fillOpacity="0.75" />
    <rect x="15.5" y="42.5" width="12.5" height="4" rx="1.5" fill="url(#c100GoldBlue)" />

    {/* Bola de Futebol integrada à direita/frente */}
    <circle cx="40.5" cy="39" r="14.5" fill="#0E1624" stroke="url(#c100GoldBlue)" strokeWidth="2.5" />
    {/* Pentágono central da bola */}
    <polygon
      points="40.5,32.5 45.8,36.4 43.8,42.5 37.2,42.5 35.2,36.4"
      fill="#38BDF8"
      fillOpacity="0.25"
      stroke="#38BDF8"
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
    {/* Gomos / linhas da bola conectando ao contorno */}
    <path
      d="M40.5 32.5V25M45.8 36.4L53 34M43.8 42.5L48.5 49.5M37.2 42.5L32.5 49.5M35.2 36.4L28 34"
      stroke="#38BDF8"
      strokeOpacity="0.85"
      strokeWidth="1.6"
      strokeLinecap="round"
    />

    {/* Brilho azul superior direito */}
    <path
      d="M49 13L50.3 16.5L53.8 17.8L50.3 19.1L49 22.6L47.7 19.1L44.2 17.8L47.7 16.5L49 13Z"
      fill="#38BDF8"
    />
  </svg>
);

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  subtitleLayout = 'stacked',
}) => {
  const isSmall = size === 'sm';

  return (
    <div className="flex items-center gap-2.5">
      <BrandLogoMark
        className={
          isSmall
            ? 'h-7 w-7 shrink-0 drop-shadow-[0_0_8px_rgba(56,189,248,0.28)]'
            : 'h-9 w-9 shrink-0 drop-shadow-[0_0_12px_rgba(56,189,248,0.32)]'
        }
      />
      <div className="leading-tight">
        <div className={subtitleLayout === 'inline' ? 'flex items-baseline gap-1.5' : ''}>
          <span
            className={`${
              isSmall ? 'text-sm' : 'text-lg'
            } font-black tracking-tight`}
          >
            <span className="bg-gradient-to-r from-yellow-300 via-amber-400 to-sky-400 bg-clip-text text-transparent">
              100
            </span>
            <span className="bg-gradient-to-r from-sky-300 to-blue-400 bg-clip-text text-transparent">
              Calculator
            </span>
          </span>
          {subtitleLayout === 'inline' && (
            <span className="text-[11px] font-medium text-slate-400">
              Calculadora de Surebet
            </span>
          )}
        </div>
        {subtitleLayout === 'stacked' && (
          <span className="block text-[11px] font-medium tracking-wide text-slate-400">
            Calculadora de Surebet
          </span>
        )}
      </div>
    </div>
  );
};
