import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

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
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const updateCoords = () => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const desiredMinWidth = variant === 'field' ? rect.width : Math.max(rect.width, 210);
    const width = Math.min(
      variant === 'field' ? rect.width : Math.min(300, Math.max(desiredMinWidth, rect.width)),
      viewportWidth - 16
    );

    let left = align === 'right' ? rect.right - width : rect.left;
    if (left + width > viewportWidth - 8) {
      left = Math.max(8, viewportWidth - width - 8);
    }
    if (left < 8) {
      left = 8;
    }

    const spaceBelow = viewportHeight - rect.bottom - 12;
    const maxHeight = Math.max(140, Math.min(384, spaceBelow));
    const top = rect.bottom + 6;

    setCoords({ top, left, width, maxHeight });
  };

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updateCoords();
  }, [open, variant, align]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };

    const handleReposition = () => updateCoords();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  const selectedOption = options.find((opt) => opt.value === value) ?? options[0];
  const selectedLabel = selectedOption ? selectedOption.label : '';

  const menuNode =
    open && coords ? (
      <div
        ref={menuRef}
        role="listbox"
        aria-label={ariaLabel}
        style={{
          position: 'fixed',
          top: `${coords.top}px`,
          left: `${coords.left}px`,
          minWidth: `${coords.width}px`,
          maxWidth: `${Math.max(coords.width, 300)}px`,
          maxHeight: `${coords.maxHeight}px`,
        }}
        className="z-[85] overflow-y-auto rounded-2xl border border-slate-900/[0.16] bg-white p-1.5 shadow-xl dark:border-white/[0.14] dark:bg-[#1C1C1E]"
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
    ) : null;

  return (
    <div ref={containerRef} className={`relative ${className ?? ''}`}>
      <button
        ref={buttonRef}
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

      {menuNode &&
        (typeof document !== 'undefined' ? createPortal(menuNode, document.body) : menuNode)}
    </div>
  );
}
