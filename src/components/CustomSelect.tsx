import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

interface CustomSelectProps<T extends string = string> {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  variant?: 'pill' | 'field' | 'compact';
  align?: 'left' | 'right';
  className?: string;
  buttonClassName?: string;
}

const VARIANT_CLASSES: Record<'pill' | 'field' | 'compact', string> = {
  pill: 'h-9 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-50 focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:hover:bg-zinc-800 dark:focus:border-[#0A84FF]',
  field:
    'h-9 w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-50 focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:hover:bg-zinc-800 dark:focus:border-[#0A84FF]',
  compact:
    'h-6 rounded-full border border-slate-900/[0.1] bg-black/[0.04] px-2.5 text-[11px] font-medium text-[#6E6E73] transition hover:bg-black/[0.08] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.1] dark:bg-zinc-900 dark:text-[#98989D] dark:hover:bg-zinc-800',
};

export function CustomSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  variant = 'pill',
  align = 'left',
  className,
  buttonClassName,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const selectedOption = options.find((opt) => opt.value === value) ?? options[0];
  const selectedLabel = selectedOption ? selectedOption.label : '';

  const menuWidthClass =
    variant === 'field' ? 'w-full' : 'w-max min-w-[180px] max-w-[280px]';
  const alignClass = align === 'right' ? 'right-0' : 'left-0';
  const iconSizeClass = variant === 'compact' ? 'h-3 w-3' : 'h-3.5 w-3.5';

  return (
    <div ref={containerRef} className={`relative ${className ?? ''}`}>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className={`ios-pill-btn inline-flex items-center justify-between gap-2 ${VARIANT_CLASSES[variant]} ${buttonClassName ?? ''}`}
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown
          className={`${iconSizeClass} shrink-0 text-[#6E6E73] transition-transform duration-150 dark:text-[#98989D] ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`ios-sheet absolute top-full z-50 mt-1.5 max-h-64 overflow-y-auto rounded-2xl p-1.5 shadow-xl ${menuWidthClass} ${alignClass}`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`ios-pill-btn flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                  isSelected
                    ? 'bg-[#0062CC]/10 font-semibold text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]'
                    : 'font-medium text-[#1C1C1E] hover:bg-slate-900/[0.06] dark:text-[#F5F5F7] dark:hover:bg-white/[0.1]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
