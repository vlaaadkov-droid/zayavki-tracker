import { FileSpreadsheet, Layers, X } from 'lucide-react';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { InspectedWorkbook } from '../services/excelParser';

interface SheetPickerModalProps {
  inspected: InspectedWorkbook | null;
  onSelectSheet: (sheetName: string) => void;
  onClose: () => void;
}

export function SheetPickerModal({
  inspected,
  onSelectSheet,
  onClose,
}: SheetPickerModalProps) {
  useEffect(() => {
    if (!inspected) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [inspected, onClose]);

  if (!inspected) return null;

  const modalNode = (
    <div className="ios-modal-top fixed inset-0 z-[70] flex items-end justify-center bg-black/45 sm:items-center sm:p-4 backdrop-blur-md">
      <div className="ios-sheet flex max-h-full sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-900/[0.1] px-4 py-3.5 sm:px-5 dark:border-white/[0.09]">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
            <h2 className="truncate text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
              Выберите лист для импорта
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть выбор листа"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#0F172A] hover:bg-slate-100 dark:hover:bg-white/[0.14] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="safe-bottom min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
            В файле <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F5F5F7]">{inspected.fileName}</span>{' '}
            найдено несколько листов ({inspected.sheets.length}). Выберите нужный:
          </p>

          <div className="mt-3 space-y-2">
            {inspected.sheets.map((sheet) => {
              const isRecommended = sheet.matchedColumns >= 3 && sheet.estimatedRows > 0;
              return (
                <button
                  key={sheet.name}
                  type="button"
                  onClick={() => onSelectSheet(sheet.name)}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                    isRecommended
                      ? 'border-[#0062CC]/35 bg-[#0062CC]/[0.06] hover:bg-[#0062CC]/[0.12] dark:border-[#0A84FF]/40 dark:bg-[#0A84FF]/10'
                      : 'border-slate-900/[0.14] bg-white hover:bg-slate-50 dark:border-white/[0.1] dark:bg-transparent dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#475569] dark:text-[#CBD5E1]" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                        {sheet.name}
                      </div>
                      <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                        Совпало колонок: {sheet.matchedColumns} · Строк данных: ~
                        {sheet.estimatedRows}
                      </div>
                    </div>
                  </div>
                  {isRecommended && (
                    <span className="ios-btn-blue shrink-0 rounded-full px-2.5 py-0.5 text-xs">
                      Подходит
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
