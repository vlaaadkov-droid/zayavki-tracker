import { ArrowRightLeft, Database, Download, HardDrive, Sparkles, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { StorageMode } from '../types/procurement';

interface StorageMenuModalProps {
  isOpen: boolean;
  onClose: () => void;
  storageMode: StorageMode;
  requestsCount: number;
  localBackupCount: number;
  onExportJson: () => void;
  onImportJson: (file: File) => Promise<void>;
  onMigrateLocalToSupabase: () => Promise<void>;
  onLoadDemoData: () => Promise<void>;
}

export function StorageMenuModal({
  isOpen,
  onClose,
  storageMode,
  requestsCount,
  localBackupCount,
  onExportJson,
  onImportJson,
  onMigrateLocalToSupabase,
  onLoadDemoData,
}: StorageMenuModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await onImportJson(file);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-md">
      <div className="ios-sheet w-full max-w-md rounded-3xl">
        <div className="flex items-center justify-between border-b border-black/[0.07] px-5 py-3.5 dark:border-white/[0.09]">
          <div className="flex items-center gap-2">
            {storageMode === 'supabase' ? (
              <Database className="h-4 w-4 text-[#34C759] dark:text-[#30D158]" />
            ) : (
              <HardDrive className="h-4 w-4 text-[#6E6E73] dark:text-[#98989D]" />
            )}
            <h2 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Хранение, бэкап и синхронизация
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

        <div className="space-y-3 p-5 text-xs">
          <div className="rounded-2xl border border-black/[0.07] bg-black/[0.03] p-3.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
            <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Активный режим:{' '}
              <span className="font-mono text-[#007AFF] dark:text-[#0A84FF]">
                {storageMode === 'supabase' ? 'Supabase (PostgreSQL)' : 'localStorage (локально)'}
              </span>
            </div>
            <p className="mt-1 text-[#6E6E73] dark:text-[#98989D]">
              {storageMode === 'supabase'
                ? 'Данные синхронизируются между ПК и телефоном через ваш проект Supabase.'
                : 'Для синхронизации между ПК и телефоном добавьте VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в .env и выполните supabase/schema.sql.'}
            </p>
            <div className="mt-1.5 font-mono text-[11px] text-[#8E8E93]">
              Заявок в текущем хранилище: {requestsCount}
            </div>
          </div>

          {storageMode === 'supabase' && localBackupCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onMigrateLocalToSupabase();
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
              className="ios-btn-blue flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-[13px]"
            >
              <span className="flex items-center gap-2">
                <ArrowRightLeft className="h-4 w-4" />
                <span>Перенести локальные заявки в Supabase ({localBackupCount})</span>
              </span>
            </button>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={onExportJson}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-black/[0.08] bg-black/[0.04] px-3 py-2 font-medium text-[#1C1C1E] hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              <Download className="h-4 w-4 text-[#6E6E73] dark:text-[#98989D]" />
              <span>Скачать JSON-бэкап</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-black/[0.08] bg-black/[0.04] px-3 py-2 font-medium text-[#1C1C1E] hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              <Upload className="h-4 w-4 text-[#6E6E73] dark:text-[#98989D]" />
              <span>Загрузить из JSON</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                void handleFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onLoadDemoData();
                onClose();
              } finally {
                setBusy(false);
              }
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-full border border-dashed border-black/15 px-3 py-2 font-medium text-[#6E6E73] hover:border-[#007AFF] hover:text-[#007AFF] dark:border-white/20 dark:text-[#98989D] dark:hover:border-[#0A84FF] dark:hover:text-[#0A84FF]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Добавить 4 демо-заявки для проверки интерфейса</span>
          </button>
        </div>
      </div>
    </div>
  );
}
