import type { CSSProperties } from 'react';

export type BrandMarkSize = 'sm' | 'md' | 'lg';

interface BrandLogoOrbitProps {
  size?: BrandMarkSize;
  className?: string;
}

const LOGO_SIZE_CONFIG: Record<
  BrandMarkSize,
  { box: string; ringPadding: string; glowBlur: string }
> = {
  sm: {
    box: 'h-8 w-8 sm:h-10 sm:w-10',
    ringPadding: 'p-[2px]',
    glowBlur: 'blur-[6px]',
  },
  md: {
    box: 'h-14 w-14',
    ringPadding: 'p-[2.5px]',
    glowBlur: 'blur-[7px]',
  },
  lg: {
    box: 'h-16 w-16',
    ringPadding: 'p-[3px]',
    glowBlur: 'blur-[8px]',
  },
};

export function BrandLogoOrbit({ size = 'sm', className = '' }: BrandLogoOrbitProps) {
  const cfg = LOGO_SIZE_CONFIG[size];

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center ${cfg.box} ${className}`.trim()}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -inset-1 overflow-hidden rounded-full opacity-75 ${cfg.glowBlur}`}
      >
        <div className="brand-orbit-rotor brand-orbit-duo" />
      </div>

      <div
        className={`relative flex h-full w-full items-center justify-center overflow-hidden rounded-full shadow-md ${cfg.ringPadding}`}
      >
        <div className="brand-orbit-rotor brand-orbit-duo" />
        <div className="relative h-full w-full overflow-hidden rounded-full bg-[#ECF3FF] ring-1 ring-white/80 dark:ring-black/35">
          <img
            src="./icons/icon-192.png"
            alt="Логотип Трекер заявок"
            className="h-full w-full object-cover"
          />
        </div>
      </div>
    </div>
  );
}

interface BrandWordmarkProps {
  size?: BrandMarkSize;
  as?: 'h1' | 'h2' | 'div';
  id?: string;
  className?: string;
  style?: CSSProperties;
}

const WORDMARK_SIZE_CONFIG: Record<
  BrandMarkSize,
  { shell: string; primaryWord: string; badgeWord: string }
> = {
  sm: {
    shell: 'min-h-[34px] gap-1.5 px-2.5 py-1.5 sm:min-h-[38px] sm:gap-2 sm:px-3 sm:py-1.5',
    primaryWord: 'pl-0.5 text-[12px] leading-none sm:text-[14.5px]',
    badgeWord: 'px-2 py-1 text-[10.5px] leading-none sm:px-2.5 sm:py-1 sm:text-[12.5px]',
  },
  md: {
    shell: 'min-h-[44px] gap-2 px-4 py-2',
    primaryWord: 'pl-1 text-[18px] leading-none',
    badgeWord: 'px-3 py-1 text-[16px] leading-none',
  },
  lg: {
    shell: 'min-h-[50px] gap-2.5 px-4.5 py-2.5',
    primaryWord: 'pl-1 text-[21px] leading-none sm:text-[23px]',
    badgeWord: 'px-3.5 py-1 text-[19px] leading-none sm:text-[21px]',
  },
};

export function BrandWordmark({
  size = 'sm',
  as = 'div',
  id,
  className = '',
  style,
}: BrandWordmarkProps) {
  const Tag = as;
  const cfg = WORDMARK_SIZE_CONFIG[size];

  return (
    <Tag
      id={id}
      style={style}
      className={`inline-flex max-w-full items-center whitespace-nowrap rounded-full border border-[#007AFF]/20 bg-gradient-to-b from-white/95 to-[#ECF3FF]/85 shadow-[0_6px_18px_-10px_rgba(0,98,204,0.22),inset_0_1px_0_rgba(255,255,255,1)] dark:border-white/[0.16] dark:from-white/[0.12] dark:to-white/[0.04] dark:shadow-[0_10px_24px_-12px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.24)] ${cfg.shell} ${className}`.trim()}
    >
      <span
        className={`font-bold tracking-[-0.025em] text-[#1C1C1E] dark:text-[#F5F5F7] ${cfg.primaryWord}`}
      >
        Трекер
      </span>
      <span
        className={`rounded-full bg-gradient-to-b from-[#1A88FF] to-[#0062CC] font-bold tracking-[-0.02em] text-white shadow-[0_3px_10px_rgba(0,98,204,0.3)] dark:from-[#3395FF] dark:to-[#0A84FF] dark:shadow-[0_4px_12px_rgba(10,132,255,0.45)] ${cfg.badgeWord}`}
      >
        заявок
      </span>
    </Tag>
  );
}
