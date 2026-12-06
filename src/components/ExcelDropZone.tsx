import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';

interface ExcelDropZoneProps {
  onFileSelected: (file: File) => void;
  onTriggerClick: () => void;
  onDownloadTemplate?: () => void;
  isProcessing: boolean;
}

export function ExcelDropZone({
  onFileSelected,
  onTriggerClick,
  onDownloadTemplate,
  isProcessing,
}: ExcelDropZoneProps) {
  const [isLocalOver, setIsLocalOver] = useState(false);
  const [isWindowDrag, setIsWindowDrag] = useState(false);

  useEffect(() => {
    let dragCounter = 0;

    const handleDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter += 1;
        setIsWindowDrag(true);
      }
    };

    const handleDragLeave = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter = Math.max(0, dragCounter - 1);
        if (dragCounter === 0) setIsWindowDrag(false);
      }
    };

    const handleDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };

    const handleDrop = (e: DragEvent) => {
      dragCounter = 0;
      setIsWindowDrag(false);
      const file = e.dataTransfer?.files?.[0];
      if (file && /\.(xlsx|xls)$/i.test(file.name)) {
        e.preventDefault();
        onFileSelected(file);
      }
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);

    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, [onFileSelected]);

  return (
    <>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsLocalOver(true);
        }}
        onDragLeave={() => setIsLocalOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsLocalOver(false);
          setIsWindowDrag(false);
          const file = e.dataTransfer.files?.[0];
          if (file) onFileSelected(file);
        }}
        onClick={onTriggerClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onTriggerClick();
          }
        }}
        className={`ios-card hidden md:flex cursor-pointer items-center justify-between gap-4 rounded-2xl px-4 py-3 transition ${
          isLocalOver
            ? '!border-[#007AFF] bg-[#007AFF]/10 dark:!border-[#0A84FF] dark:bg-[#0A84FF]/15'
            : 'hover:border-black/15 dark:hover:border-white/20'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-900/[0.14] bg-slate-100 text-[#1E293B] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]">
            <FileSpreadsheet className="h-4 w-4" />
          </div>
          <div className="min-w-0 text-xs">
            <span className="font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
              {isProcessing
                ? 'Разбираем Excel-файл...'
                : 'Перетащите .xlsx заявку сюда или нажмите «Загрузить Excel»'}
            </span>
            <p className="truncate text-[13px] text-[#475569] dark:text-[#CBD5E1]">
              Автоматически извлекаются разделы, длинные артикулы и гиперссылки из «Ссылка/фото»
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onDownloadTemplate && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDownloadTemplate();
              }}
              title="Скачать пустой корпоративный шаблон заявки (.xlsx)"
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3 py-1 text-xs font-medium text-[#1E293B] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              <Download className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
              <span>Шаблон .xlsx</span>
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-900/[0.16] bg-slate-100 px-3 py-1 text-xs font-medium text-[#1E293B] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]">
            <Upload className="h-3.5 w-3.5 text-[#475569] dark:text-[#CBD5E1]" />
            <span>Выбрать .xlsx</span>
          </span>
        </div>
      </div>

      {isWindowDrag && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md">
          <div className="ios-sheet mx-4 flex max-w-md flex-col items-center rounded-3xl px-8 py-8 text-center">
            <FileSpreadsheet className="h-10 w-10 text-[#007AFF] dark:text-[#0A84FF]" />
            <p className="mt-3 text-base font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Отпустите .xlsx файл для импорта заявки
            </p>
            <p className="mt-1 text-[13px] text-[#475569] dark:text-[#CBD5E1]">
              Ссылки из «Ссылка/фото», артикулы и разделы загрузятся автоматически
            </p>
          </div>
        </div>
      )}
    </>
  );
}
