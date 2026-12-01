import { FileSpreadsheet, Layers, X } from 'lucide-react';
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
  if (!inspected) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-md">
      <div className="ios-sheet w-full max-w-lg rounded-3xl">
        <div className="flex items-center justify-between border-b border-black/[0.07] px-5 py-3.5 dark:border-white/[0.09]">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="h-4 w-4 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
            <h2 className="truncate text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Выберите лист для импорта
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-[#8E8E93] hover:bg-black/[0.06] hover:text-[#1C1C1E] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
            В файле <span className="font-mono font-semibold">{inspected.fileName}</span>{' '}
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
                      ? 'border-[#007AFF]/35 bg-[#007AFF]/[0.06] hover:bg-[#007AFF]/[0.12] dark:border-[#0A84FF]/40 dark:bg-[#0A84FF]/10'
                      : 'border-black/[0.08] hover:bg-black/[0.04] dark:border-white/[0.1] dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#6E6E73] dark:text-[#98989D]" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {sheet.name}
                      </div>
                      <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                        Совпало колонок: {sheet.matchedColumns} · Строк данных: ~
                        {sheet.estimatedRows}
                      </div>
                    </div>
                  </div>
                  {isRecommended && (
                    <span className="ios-btn-blue shrink-0 rounded-full px-2.5 py-0.5 text-[11px]">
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
}
