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
  pill: 'h-9 md:h-10 rounded-full border border-slate-900/[0.18] bg-white px-3.5 text-[13px] font-medium text-[#0F172A] shadow-xs transition hover:bg-slate-50 focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:hover:bg-zinc-800 dark:focus:border-[#0A84FF]',
  field:
    'h-10 w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 text-[13px] font-medium text-[#0F172A] transition hover:bg-slate-50 focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:hover:bg-zinc-800 dark:focus:border-[#0A84FF]',
  compact:
    'h-8 rounded-full border border-slate-900/[0.18] bg-slate-100 px-3 text-[13px] font-medium text-[#0F172A] transition hover:bg-slate-200 focus:border-[#0062CC] focus:outline-none dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#E5E5EA] dark:hover:bg-white/[0.14] dark:focus:border-[#0A84FF]',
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
    variant === 'field' ? 'w-full' : 'w-max min-w-[210px] max-w-[300px]';
  const alignClass = align === 'right' ? 'right-0' : 'left-0';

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
        <span className="truncate leading-snug">{selectedLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#475569] transition-transform duration-150 dark:text-[#CBD5E1] ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute top-full z-[80] mt-1.5 max-h-96 overflow-y-auto rounded-2xl border border-slate-900/[0.16] bg-white p-1.5 shadow-xl dark:border-white/[0.14] dark:bg-[#1C1C1E] ${menuWidthClass} ${alignClass}`}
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
                className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[13px] leading-snug whitespace-nowrap transition ${
                  isSelected
                    ? 'bg-[#0062CC]/10 font-semibold text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]'
                    : 'font-medium text-[#0F172A] hover:bg-slate-100 dark:text-[#F5F5F7] dark:hover:bg-white/[0.1]'
                }`}
              >
                <span>{opt.label}</span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
