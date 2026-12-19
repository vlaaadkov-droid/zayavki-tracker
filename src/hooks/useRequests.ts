import { useCallback, useMemo, useRef, useState } from 'react';
import type { InspectedWorkbook, ParsedExcelResult } from '../services/excelParser';
import { addRequestComment, notifyOrgRequestEvent } from '../services/commentService';
import {
  deleteExcelSourceFile,
  deleteInvoiceFile,
  openInvoiceFileInNewTab,
  saveExcelSourceFile,
  saveInvoiceFile,
} from '../services/invoiceFileStore';
import { getCurrentUserId } from '../services/supabaseClient';
import {
  applyItemReceiptToggle,
  applyItemReceivedQuantity,
  applyToggleAllItemsReceived,
  changeRequestStatus,
  exportRequestsJson,
  getActiveOrgContext,
  getLocalStorageRequestsCount,
  migrateLocalStorageToSupabase,
  normalizeRequest,
  parseRequestsJson,
  storageService,
} from '../services/storageService';
import { getCurrentBudgetMonth } from '../utils/budget';
import type {
  ProcurementRequest,
  RequestInvoice,
  RequestItem,
  RequestStatus,
  RequestUrgency,
} from '../types/procurement';
import { buildDemoRequests } from '../utils/demoData';
import { computeItemsTotal, createUuid, formatCurrency, roundMoney } from '../utils/formatters';
import { applyInvoicePriceToItem } from '../utils/priceComparison';
import { formatDeliveryEtaSummary } from '../utils/roleGuides';

interface UseRequestsOptions {
  onShowToast: (
    message: string,
    tone?: 'info' | 'success' | 'error',
    action?: { label: string; onClick: () => void },
    durationMs?: number
  ) => void;
  onUpsertCatalogFromItems: (items: RequestItem[], createdAt?: string) => Promise<void>;
  onSyncCatalogFromRequests: (requests: ProcurementRequest[]) => Promise<void>;
  onAfterExcelImport?: () => void;
  onReloadAll: () => Promise<void>;
}

export interface PendingExcelImport {
  parsed: ParsedExcelResult;
  fileName: string;
  file: File | null;
}

export interface ConfirmExcelImportOptions {
  title: string;
  siteId?: string | null;
  workshopId?: string | null;
  urgency: RequestUrgency;
  assignedBuyerId?: string | null;
  assignedBuyerName?: string;
  openEmailAfter?: boolean;
  onOpenEmailAfter?: (request: ProcurementRequest) => void;
}

export function useRequests({
  onShowToast,
  onUpsertCatalogFromItems,
  onSyncCatalogFromRequests,
  onAfterExcelImport,
  onReloadAll,
}: UseRequestsOptions) {
  const [requests, setRequests] = useState<ProcurementRequest[]>([]);
  const [isLoadingRequests, setIsLoadingRequests] = useState(true);
  const [offlineRequestsInfo, setOfflineRequestsInfo] = useState<{
    active: boolean;
    cachedAt?: string;
  }>({ active: false });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [isParsingExcel, setIsParsingExcel] = useState(false);
  const [isParsingInvoice, setIsParsingInvoice] = useState(false);
  const [invoicePromptRequestId, setInvoicePromptRequestId] = useState<string | null>(null);
  const [invoiceParseWarning, setInvoiceParseWarning] = useState<{
    requestId: string;
    text: string;
  } | null>(null);
  const [inspectedWorkbook, setInspectedWorkbook] = useState<InspectedWorkbook | null>(null);
  const [pendingExcelImport, setPendingExcelImport] = useState<PendingExcelImport | null>(null);

  // Ревизии для защиты от race condition при быстром наборе текста в полях заявки
  const metaRevisionRef = useRef<Map<string, number>>(new Map());
  const pendingExcelFileRef = useRef<File | null>(null);
  const loadGenRef = useRef(0);
  const requestsRef = useRef<ProcurementRequest[]>(requests);
  requestsRef.current = requests;

  const selectedRequest = useMemo(
    () => requests.find((r) => r.id === selectedId) ?? null,
    [requests, selectedId]
  );

  const loadRequests = useCallback(async () => {
    const gen = ++loadGenRef.current;
    if (requestsRef.current.length === 0) {
      setIsLoadingRequests(true);
    }
    try {
      const result = await storageService.getAllWithMeta();
      if (gen !== loadGenRef.current) return;
      setRequests(result.requests);
      setOfflineRequestsInfo({
        active: result.fromOfflineCache,
        cachedAt: result.cachedAt,
      });
    } catch (err) {
      if (gen !== loadGenRef.current) return;
      onShowToast(
        err instanceof Error ? err.message : 'Ошибка загрузки заявок',
        'error'
      );
    } finally {
      if (gen === loadGenRef.current) {
        setIsLoadingRequests(false);
      }
    }
  }, [onShowToast]);

  const loadRequestsSilent = useCallback(async () => {
    const gen = ++loadGenRef.current;
    try {
      const result = await storageService.getAllWithMeta();
      if (gen !== loadGenRef.current) return;
      setRequests(result.requests);
      setOfflineRequestsInfo({
        active: result.fromOfflineCache,
        cachedAt: result.cachedAt,
      });
    } catch {
      // Тихое фоновое обновление не должно мешать работе пользователя
    }
  }, []);

  const resetRequestsState = useCallback(() => {
    setRequests([]);
    setSelectedId(null);
    setOfflineRequestsInfo({ active: false });
    setIsLoadingRequests(false);
  }, []);

  const handleUpdateRequestMeta = useCallback(
    async (
      updated: ProcurementRequest,
      options?: { skipStatusNotify?: boolean }
    ) => {
      const prevReq = requestsRef.current.find((r) => r.id === updated.id);
      const prevEta = (prevReq?.expectedDeliveryDate ?? '').trim();
      const nextEta = (updated.expectedDeliveryDate ?? '').trim();
      const prevStatus = prevReq?.status;

      const rev = (metaRevisionRef.current.get(updated.id) ?? 0) + 1;
      metaRevisionRef.current.set(updated.id, rev);

      const normalizedLocal = normalizeRequest(updated);
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? normalizedLocal : r)));

      try {
        const saved = await storageService.updateMeta(normalizedLocal);
        if (metaRevisionRef.current.get(updated.id) === rev) {
          setRequests((prev) => prev.map((r) => (r.id === saved.id ? saved : r)));
        }
        const ownerId = saved.ownerId || (await getCurrentUserId()) || '';
        if (saved.orgId && ownerId && nextEta && nextEta !== prevEta) {
          const summary = formatDeliveryEtaSummary(nextEta);
          void notifyOrgRequestEvent(ownerId, saved.id, 'delivery_eta_set', summary);
          onShowToast('Срок поставки сохранён — команде отправлено уведомление', 'success');
        }
        if (
          saved.orgId &&
          ownerId &&
          prevStatus !== undefined &&
          prevStatus !== saved.status &&
          !options?.skipStatusNotify
        ) {
          if (prevStatus === 'draft' && saved.status === 'waiting_invoice') {
            void notifyOrgRequestEvent(ownerId, saved.id, 'sent_to_supply');
          } else if (saved.status === 'waiting_approval') {
            void notifyOrgRequestEvent(
              ownerId,
              saved.id,
              'sent_for_approval',
              saved.invoiceNumber ? `Счёт № ${saved.invoiceNumber}` : ''
            );
          } else if (prevStatus === 'waiting_approval' && saved.status === 'in_delivery') {
            void notifyOrgRequestEvent(ownerId, saved.id, 'status_approved');
          } else if (
            saved.status === 'rejected' ||
            (prevStatus === 'waiting_approval' && saved.status === 'waiting_invoice')
          ) {
            void notifyOrgRequestEvent(ownerId, saved.id, 'status_rejected');
          } else if (saved.status === 'partial') {
            void notifyOrgRequestEvent(ownerId, saved.id, 'status_partial');
          } else if (saved.status === 'completed') {
            void notifyOrgRequestEvent(ownerId, saved.id, 'request_completed');
          }
        }
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : 'Ошибка сохранения', 'error');
      }
    },
    [onShowToast]
  );

  const handleUpdateRequest = useCallback(
    async (updated: ProcurementRequest) => {
      const prevReq = requestsRef.current.find((r) => r.id === updated.id);
      const prevStatus = prevReq?.status;

      const rev = (metaRevisionRef.current.get(updated.id) ?? 0) + 1;
      metaRevisionRef.current.set(updated.id, rev);

      const normalizedLocal = normalizeRequest(updated);
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? normalizedLocal : r)));
      try {
        const saved = await storageService.update(normalizedLocal);
        if (metaRevisionRef.current.get(updated.id) === rev) {
          setRequests((prev) => prev.map((r) => (r.id === saved.id ? saved : r)));
        }
        if (saved.orgId && prevStatus !== undefined && prevStatus !== saved.status) {
          const ownerId = saved.ownerId || (await getCurrentUserId()) || '';
          if (ownerId) {
            if (saved.status === 'partial') {
              void notifyOrgRequestEvent(ownerId, saved.id, 'status_partial');
            } else if (saved.status === 'completed') {
              void notifyOrgRequestEvent(ownerId, saved.id, 'request_completed');
            }
          }
        }
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : 'Ошибка сохранения', 'error');
      }
    },
    [onShowToast]
  );

  const syncItemsToCatalog = useCallback(
    async (items: RequestItem[], orderedAt?: string, rethrowOnError = false) => {
      const validItems = items.filter((item) => item.name.trim().length > 0);
      if (validItems.length === 0) return;
      try {
        await onUpsertCatalogFromItems(validItems, orderedAt);
      } catch (err) {
        if (rethrowOnError) throw err;
        onShowToast(
          err instanceof Error
            ? `Каталог не обновлён: ${err.message}`
            : 'Не удалось автоматически пополнить каталог',
          'info'
        );
      }
    },
    [onShowToast, onUpsertCatalogFromItems]
  );

  const handleSyncRequestInvoices = useCallback(
    async (
      request: ProcurementRequest,
      nextInvoices: RequestInvoice[],
      silentErrorToast = false
    ): Promise<ProcurementRequest> => {
      const rev = (metaRevisionRef.current.get(request.id) ?? 0) + 1;
      metaRevisionRef.current.set(request.id, rev);
      const prevRequest = request;

      const draft = normalizeRequest({
        ...request,
        invoices: nextInvoices,
      });
      setRequests((prev) => prev.map((r) => (r.id === request.id ? draft : r)));

      try {
        const saved = await storageService.syncInvoices(draft);
        if (metaRevisionRef.current.get(request.id) === rev) {
          setRequests((prev) => prev.map((r) => (r.id === saved.id ? saved : r)));
        }
        return saved;
      } catch (err) {
        if (metaRevisionRef.current.get(request.id) === rev) {
          setRequests((prev) => prev.map((r) => (r.id === request.id ? prevRequest : r)));
        }
        if (!silentErrorToast) {
          onShowToast(
            err instanceof Error ? err.message : 'Ошибка сохранения счёта',
            'error'
          );
        }
        throw err;
      }
    },
    [onShowToast]
  );

  const handleAttachInvoiceFile = useCallback(
    async (request: ProcurementRequest, file: File, targetInvoiceId?: string) => {
      setIsParsingInvoice(true);
      setInvoiceParseWarning(null);
      try {
        let parsed: {
          invoiceNumber?: string;
          invoiceAmount?: number;
          hasTextLayer: boolean;
          parseError?: string;
        } = {
          invoiceNumber: undefined,
          invoiceAmount: undefined,
          hasTextLayer: false,
        };
        try {
          const { parseInvoiceFile } = await import('../services/invoiceParser');
          parsed = await parseInvoiceFile(file);
        } catch {
          parsed = {
            invoiceNumber: undefined,
            invoiceAmount: undefined,
            hasTextLayer: false,
            parseError:
              'Не удалось запустить авто-распознавание PDF — файл прикреплён, заполните номер и сумму вручную.',
          };
        }

        const existingInvoices = request.invoices ?? [];
        const existingTarget = targetInvoiceId
          ? existingInvoices.find((inv) => inv.id === targetInvoiceId)
          : undefined;
        const invoiceId = existingTarget?.id ?? targetInvoiceId ?? createUuid();

        // 1. Сначала загружаем файл в Storage (при ошибке исключение прерывает цепочку)
        const storagePath = await saveInvoiceFile(
          request.id,
          file,
          invoiceId,
          request.ownerId
        );

        const nextInvoice: RequestInvoice = {
          id: invoiceId,
          number: parsed.invoiceNumber ?? existingTarget?.number ?? '',
          supplier: existingTarget?.supplier ?? '',
          amount: parsed.invoiceAmount ?? existingTarget?.amount,
          fileName: file.name,
          storagePath: storagePath ?? existingTarget?.storagePath,
          paymentStatus: existingTarget?.paymentStatus ?? 'unpaid',
          createdAt: existingTarget?.createdAt ?? new Date().toISOString(),
        };

        const nextInvoices = existingTarget
          ? existingInvoices.map((inv) => (inv.id === invoiceId ? nextInvoice : inv))
          : [...existingInvoices, nextInvoice];

        // 2. Сохраняем метаданные счёта в БД (при ошибке откат + исключение, без уведомления).
        // Если в заявке 1 позиция и сумма счёта распознана — автоматически проставляем цену по счёту.
        if (
          parsed.invoiceAmount !== undefined &&
          parsed.invoiceAmount > 0 &&
          request.items.length === 1 &&
          request.items[0].quantity > 0
        ) {
          const unitInvoicePrice = roundMoney(parsed.invoiceAmount / request.items[0].quantity);
          const nextItems = [applyInvoicePriceToItem(request.items[0], unitInvoicePrice)];
          const draftWithItems = normalizeRequest({
            ...request,
            items: nextItems,
            totalAmount: computeItemsTotal(nextItems),
            invoices: nextInvoices,
          });
          const rev = (metaRevisionRef.current.get(request.id) ?? 0) + 1;
          metaRevisionRef.current.set(request.id, rev);
          setRequests((prev) => prev.map((r) => (r.id === request.id ? draftWithItems : r)));
          try {
            const saved = await storageService.update(draftWithItems);
            if (metaRevisionRef.current.get(request.id) === rev) {
              setRequests((prev) => prev.map((r) => (r.id === saved.id ? saved : r)));
            }
          } catch (syncErr) {
            if (metaRevisionRef.current.get(request.id) === rev) {
              setRequests((prev) => prev.map((r) => (r.id === request.id ? request : r)));
            }
            throw syncErr;
          }
        } else {
          await handleSyncRequestInvoices(request, nextInvoices, true);
        }
        setSelectedId(request.id);

        if (request.status === 'waiting_invoice' || request.status === 'draft') {
          setInvoicePromptRequestId(request.id);
        }

        // 3. Отправляем уведомление строго после успешного сохранения файла и записи в БД
        if (request.orgId && request.status !== 'draft') {
          const ownerId = request.ownerId ?? (await getCurrentUserId()) ?? '';
          const invParts: string[] = [];
          if (nextInvoice.number) invParts.push(`№ ${nextInvoice.number}`);
          if (nextInvoice.amount !== undefined) invParts.push(formatCurrency(nextInvoice.amount));
          if (ownerId) {
            void notifyOrgRequestEvent(
              ownerId,
              request.id,
              'invoice_uploaded',
              invParts.join(' на ') || file.name
            );
          }
        }

        if (parsed.parseError) {
          setInvoiceParseWarning({
            requestId: request.id,
            text: parsed.parseError,
          });
        } else if (!parsed.hasTextLayer) {
          setInvoiceParseWarning({
            requestId: request.id,
            text: 'PDF похож на скан без текстового слоя — файл прикреплён, заполните номер и сумму вручную.',
          });
        } else if (parsed.invoiceNumber === undefined || parsed.invoiceAmount === undefined) {
          setInvoiceParseWarning({
            requestId: request.id,
            text: 'Не все реквизиты удалось распознать автоматически — проверьте номер и сумму счёта.',
          });
        }

        if (parsed.invoiceNumber && parsed.invoiceAmount !== undefined) {
          onShowToast(
            `Счёт № ${parsed.invoiceNumber} на ${formatCurrency(parsed.invoiceAmount)} распознан и прикреплён`
          );
        } else if (parsed.invoiceNumber) {
          onShowToast(`Распознан счёт № ${parsed.invoiceNumber} (проверьте сумму)`);
        } else if (parsed.invoiceAmount !== undefined) {
          onShowToast(
            `Распознана сумма счёта ${formatCurrency(parsed.invoiceAmount)} (проверьте номер)`
          );
        } else {
          onShowToast('Файл счёта прикреплён — заполните номер и сумму', 'info');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Не удалось обработать файл счёта';
        setInvoiceParseWarning({
          requestId: request.id,
          text: `Ошибка загрузки файла счёта: ${msg}`,
        });
        onShowToast(msg, 'error');
      } finally {
        setIsParsingInvoice(false);
      }
    },
    [handleSyncRequestInvoices, onShowToast]
  );

  const handleAddManualInvoice = useCallback(
    async (request: ProcurementRequest) => {
      const nextInvoice: RequestInvoice = {
        id: createUuid(),
        number: '',
        supplier: '',
        amount: undefined,
        paymentStatus: 'unpaid',
        createdAt: new Date().toISOString(),
      };
      const nextInvoices = [...(request.invoices ?? []), nextInvoice];
      try {
        await handleSyncRequestInvoices(request, nextInvoices);
      } catch {
        // toast уже показан в handleSyncRequestInvoices
      }
    },
    [handleSyncRequestInvoices]
  );

  const handleUpdateInvoice = useCallback(
    async (
      request: ProcurementRequest,
      invoiceId: string,
      patch: Partial<RequestInvoice>
    ) => {
      const current = request.invoices ?? [];
      const nextInvoices = current.map((inv) =>
        inv.id === invoiceId ? { ...inv, ...patch } : inv
      );
      try {
        await handleSyncRequestInvoices(request, nextInvoices);
      } catch {
        // toast уже показан в handleSyncRequestInvoices
      }
    },
    [handleSyncRequestInvoices]
  );

  const handleDeleteInvoice = useCallback(
    async (request: ProcurementRequest, invoiceId: string) => {
      const current = request.invoices ?? [];
      const target = current.find((inv) => inv.id === invoiceId);
      if (target) {
        await deleteInvoiceFile(
          request.id,
          target.id,
          target.storagePath,
          request.ownerId
        ).catch(() => {});
      }
      const nextInvoices = current.filter((inv) => inv.id !== invoiceId);
      try {
        await handleSyncRequestInvoices(request, nextInvoices);
      } catch {
        // toast уже показан в handleSyncRequestInvoices
      }
      setInvoiceParseWarning(null);
      onShowToast('Счёт удалён из заявки', 'info');
    },
    [handleSyncRequestInvoices, onShowToast]
  );

  const handleOpenInvoiceFile = useCallback(
    async (
      requestId: string,
      invoiceId?: string,
      storagePath?: string,
      ownerId?: string
    ) => {
      const resolvedOwnerId =
        ownerId ?? requests.find((r) => r.id === requestId)?.ownerId;
      const opened = await openInvoiceFileInNewTab(
        requestId,
        invoiceId,
        storagePath,
        resolvedOwnerId
      );
      if (!opened) {
        onShowToast(
          'PDF не найден (возможно, был загружен в другом браузере без облака) — прикрепите файл заново',
          'info'
        );
      }
    },
    [onShowToast, requests]
  );

  const handleChangeStatus = useCallback(
    async (
      request: ProcurementRequest,
      nextStatus: RequestStatus,
      options?: { skipStatusNotify?: boolean }
    ) => {
      const updatedBase = changeRequestStatus(request, nextStatus);
      const updated =
        nextStatus === 'waiting_approval' && !updatedBase.budgetMonth
          ? { ...updatedBase, budgetMonth: getCurrentBudgetMonth() }
          : updatedBase;
      await handleUpdateRequestMeta(updated, options);
      if (invoicePromptRequestId === request.id && nextStatus !== 'waiting_invoice') {
        setInvoicePromptRequestId(null);
      }
    },
    [handleUpdateRequestMeta, invoicePromptRequestId]
  );

  const handleUpdateItemReceivedQuantity = useCallback(
    async (request: ProcurementRequest, itemId: string, receivedQuantity: number) => {
      const prevStatus = request.status;
      const { updatedRequest } = applyItemReceivedQuantity(
        request,
        itemId,
        receivedQuantity
      );
      await handleUpdateRequest(updatedRequest);
      if (prevStatus !== 'partial' && updatedRequest.status === 'partial') {
        onShowToast('Статус автоматически обновлён: «Частично получено»', 'info');
      }
    },
    [handleUpdateRequest, onShowToast]
  );

  const handleToggleItemReceived = useCallback(
    async (request: ProcurementRequest, itemId: string, received: boolean) => {
      const prevStatus = request.status;
      const { updatedRequest } = applyItemReceiptToggle(request, itemId, received);
      await handleUpdateRequest(updatedRequest);
      if (prevStatus !== 'partial' && updatedRequest.status === 'partial') {
        onShowToast('Статус автоматически обновлён: «Частично получено»', 'info');
      }
    },
    [handleUpdateRequest, onShowToast]
  );

  const handleToggleAllItemsReceived = useCallback(
    async (request: ProcurementRequest, received: boolean) => {
      const snapshot = request;
      const updated = applyToggleAllItemsReceived(request, received);
      await handleUpdateRequest(updated);
      onShowToast(
        received
          ? `Отмечены все позиции (${updated.items.length})`
          : 'Отметки прихода сняты со всех позиций',
        'info',
        {
          label: 'Отменить',
          onClick: () => {
            void handleUpdateRequest(snapshot);
          },
        },
        5000
      );
    },
    [handleUpdateRequest, onShowToast]
  );

  const handleDeleteRequest = useCallback(
    async (id: string) => {
      try {
        const target = requests.find((r) => r.id === id);
        await storageService.delete(id, target?.ownerId);
        await deleteInvoiceFile(id, undefined, undefined, target?.ownerId);
        if (target?.excelStoragePath) {
          await deleteExcelSourceFile(id, target.excelStoragePath, target?.ownerId).catch(() => {});
        }
        if (target?.invoices) {
          for (const inv of target.invoices) {
            await deleteInvoiceFile(id, inv.id, inv.storagePath, target?.ownerId).catch(() => {});
          }
        }
        setRequests((prev) => prev.filter((r) => r.id !== id));
        if (selectedId === id) setSelectedId(null);
        onShowToast(`Заявка ${id} удалена`, 'info');
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : 'Ошибка удаления заявки', 'error');
      }
    },
    [onShowToast, requests, selectedId]
  );

  const finalizeExcelSheet = useCallback(
    async (inspected: InspectedWorkbook, sheetName: string) => {
      try {
        const { parseExcelSheet } = await import('../services/excelParser');
        const parsed = parseExcelSheet(inspected.workbook, sheetName, inspected.fileName);
        const sourceFile = pendingExcelFileRef.current;
        pendingExcelFileRef.current = null;
        setInspectedWorkbook(null);
        setPendingExcelImport({
          parsed,
          fileName: inspected.fileName,
          file: sourceFile,
        });
      } catch (err) {
        pendingExcelFileRef.current = null;
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось разобрать Excel-файл',
          'error'
        );
      }
    },
    [onShowToast]
  );

  const cancelPendingExcelImport = useCallback(() => {
    setPendingExcelImport(null);
  }, []);

  const confirmExcelImport = useCallback(
    async (options: ConfirmExcelImportOptions): Promise<ProcurementRequest | null> => {
      if (!pendingExcelImport) return null;
      const { parsed, fileName, file } = pendingExcelImport;
      try {
        const isInOrg = Boolean(getActiveOrgContext().orgId);
        const created = await storageService.create({
          title: options.title.trim() || parsed.title,
          status: isInOrg ? 'draft' : 'waiting_invoice',
          totalAmount: parsed.totalAmount,
          excelFileName: fileName,
          siteId: options.siteId,
          workshopId: options.workshopId,
          urgency: options.urgency,
          ...(options.assignedBuyerId
            ? {
                assignedBuyerId: options.assignedBuyerId,
                assignedBuyerName: options.assignedBuyerName ?? '',
              }
            : {}),
          notes: '',
          items: parsed.items,
        });

        let finalCreated = created;
        if (file) {
          try {
            const storagePath = await saveExcelSourceFile(
              created.id,
              file,
              created.ownerId
            );
            if (storagePath) {
              finalCreated = await storageService.updateMeta({
                ...created,
                excelFileName: file.name,
                excelStoragePath: storagePath,
              });
            }
          } catch (uploadErr) {
            onShowToast(
              uploadErr instanceof Error
                ? uploadErr.message
                : 'Заявка импортирована, но исходный Excel не загружен в облако',
              'info'
            );
          }
        }

        await syncItemsToCatalog(parsed.items, finalCreated.createdAt);
        setRequests((prev) => [finalCreated, ...prev]);
        setSelectedId(finalCreated.id);
        setPendingExcelImport(null);
        onAfterExcelImport?.();

        if (finalCreated.orgId && finalCreated.ownerId && finalCreated.status !== 'draft') {
          const details = `${finalCreated.items.length} поз. · ${formatCurrency(finalCreated.totalAmount)}`;
          void notifyOrgRequestEvent(
            finalCreated.ownerId,
            finalCreated.id,
            'request_created',
            details
          );
        }

        onShowToast(
          `Импортирована заявка ${finalCreated.id} (${finalCreated.items.length} поз., каталог обновлён)`
        );

        if (options.openEmailAfter && options.onOpenEmailAfter) {
          options.onOpenEmailAfter(finalCreated);
        }

        return finalCreated;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось создать заявку из Excel',
          'error'
        );
        return null;
      }
    },
    [onAfterExcelImport, onShowToast, onUpsertCatalogFromItems, pendingExcelImport]
  );

  const handleExcelFile = useCallback(
    async (file: File) => {
      if (!/\.(xlsx|xls)$/i.test(file.name)) {
        onShowToast('Выберите файл формата .xlsx или .xls', 'error');
        return;
      }
      setIsParsingExcel(true);
      pendingExcelFileRef.current = file;
      try {
        const { inspectExcelWorkbook } = await import('../services/excelParser');
        const buffer = await file.arrayBuffer();
        const inspected = inspectExcelWorkbook(buffer, file.name);
        if (inspected.sheets.length === 0) {
          throw new Error('В Excel-файле не найдено ни одного листа');
        }
        if (inspected.sheets.length === 1) {
          await finalizeExcelSheet(inspected, inspected.sheets[0].name);
        } else {
          setInspectedWorkbook(inspected);
        }
      } catch (err) {
        pendingExcelFileRef.current = null;
        onShowToast(
          err instanceof Error ? err.message : 'Ошибка чтения Excel-файла',
          'error'
        );
      } finally {
        setIsParsingExcel(false);
      }
    },
    [finalizeExcelSheet, onShowToast]
  );

  const handleCreateQuickDraft = useCallback(
    async (payload: {
      title: string;
      status: RequestStatus;
      notes: string;
      items: RequestItem[];
      siteId?: string | null;
      workshopId?: string | null;
      urgency?: RequestUrgency;
    }) => {
      try {
        const created = await storageService.create({
          title: payload.title,
          status: payload.status,
          notes: payload.notes,
          items: payload.items,
          ...(payload.siteId !== undefined ? { siteId: payload.siteId } : {}),
          ...(payload.workshopId !== undefined ? { workshopId: payload.workshopId } : {}),
          ...(payload.urgency ? { urgency: payload.urgency } : {}),
        });
        setRequests((prev) => [created, ...prev]);
        setSelectedId(created.id);
        await syncItemsToCatalog(created.items, created.createdAt);
        onShowToast(`Создана заявка ${created.id}`);
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : 'Ошибка создания заявки', 'error');
        throw err;
      }
    },
    [onShowToast]
  );

  const handleCreateRequestFromCatalog = useCallback(
    async (payload: {
      title: string;
      items: RequestItem[];
      siteId?: string | null;
      workshopId?: string | null;
    }) => {
      try {
        const created = await storageService.create({
          title: payload.title,
          status: 'draft',
          notes: 'Сформировано из каталога позиций',
          items: payload.items,
          ...(payload.siteId !== undefined ? { siteId: payload.siteId } : {}),
          ...(payload.workshopId !== undefined ? { workshopId: payload.workshopId } : {}),
        });
        setRequests((prev) => [created, ...prev]);
        setSelectedId(created.id);
        onAfterExcelImport?.();
        onShowToast(`Заявка ${created.id} создана из каталога (${created.items.length} поз.)`);
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : 'Ошибка сборки заявки', 'error');
      }
    },
    [onAfterExcelImport, onShowToast]
  );

  const handleSaveItemFromModal = useCallback(
    async (
      item: RequestItem,
      saveToCatalog: boolean,
      overrideRequest?: ProcurementRequest
    ) => {
      const targetRequest = overrideRequest ?? selectedRequest;
      if (!targetRequest) return;
      const prevItem = targetRequest.items.find((i) => i.id === item.id);
      const exists = Boolean(prevItem);
      const nextItems = exists
        ? targetRequest.items.map((i) => (i.id === item.id ? item : i))
        : [...targetRequest.items, item];
      const nextTotal = computeItemsTotal(nextItems);
      await handleUpdateRequest({
        ...targetRequest,
        items: nextItems,
        totalAmount: nextTotal,
      });

      if (targetRequest.orgId && targetRequest.ownerId) {
        let logText: string;
        if (!prevItem) {
          logText = `Добавлена позиция «${item.name}» (${item.quantity} ${item.unit})`;
        } else {
          const diffs: string[] = [];
          if (prevItem.quantity !== item.quantity) {
            diffs.push(`кол-во ${prevItem.quantity} → ${item.quantity} ${item.unit}`);
          }
          if (prevItem.price !== item.price) {
            diffs.push(`цена ${formatCurrency(prevItem.price)} → ${formatCurrency(item.price)}`);
          }
          if (prevItem.name !== item.name) {
            diffs.push(`название «${item.name}»`);
          }
          logText =
            diffs.length > 0
              ? `Скорректирована позиция «${item.name}»: ${diffs.join(', ')}`
              : `Обновлена позиция «${item.name}»`;
        }
        void addRequestComment(targetRequest.ownerId, targetRequest.id, logText, 'system').catch(
          () => {}
        );
      }

      if (saveToCatalog) {
        try {
          await syncItemsToCatalog([item], targetRequest.createdAt, true);
          onShowToast(
            exists
              ? 'Позиция обновлена и сохранена в каталог'
              : 'Позиция добавлена и сохранена в каталог'
          );
        } catch (err) {
          onShowToast(
            err instanceof Error ? err.message : 'Ошибка сохранения в каталог',
            'error'
          );
        }
      } else {
        await syncItemsToCatalog([item], targetRequest.createdAt);
        onShowToast(exists ? 'Позиция обновлена' : 'Позиция добавлена');
      }
    },
    [handleUpdateRequest, onShowToast, selectedRequest, syncItemsToCatalog]
  );

  const handleDeleteRequestItem = useCallback(
    async (request: ProcurementRequest, itemId: string) => {
      const removed = request.items.find((i) => i.id === itemId);
      const nextItems = request.items.filter((i) => i.id !== itemId);
      await handleUpdateRequest({
        ...request,
        items: nextItems,
        totalAmount: computeItemsTotal(nextItems),
      });
      if (removed && request.orgId && request.ownerId) {
        void addRequestComment(
          request.ownerId,
          request.id,
          `Убрана позиция «${removed.name}» (${removed.quantity} ${removed.unit})`,
          'system'
        ).catch(() => {});
      }
      if (removed) {
        onShowToast(`Позиция «${removed.name}» удалена`, 'info');
      }
    },
    [handleUpdateRequest, onShowToast]
  );

  const handleExportExcel = useCallback(
    async (request: ProcurementRequest) => {
      try {
        const { exportRequestToExcel } = await import('../services/excelExporter');
        const fileName = exportRequestToExcel(request);
        onShowToast(`Скачан файл ${fileName}`);
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : 'Ошибка выгрузки Excel', 'error');
      }
    },
    [onShowToast]
  );

  const handleExportJson = useCallback(
    (sourceRequests?: ProcurementRequest[]) => {
      const json = exportRequestsJson(sourceRequests ?? requests);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `procurement-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onShowToast('JSON-бэкап скачан');
    },
    [onShowToast, requests]
  );

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const imported = parseRequestsJson(text);
        let importedCount = 0;
        const failedErrors: string[] = [];

        for (const req of imported) {
          try {
            await storageService.create({
              ...req,
              orgId: undefined,
              siteId: undefined,
            });
            importedCount += 1;
          } catch (itemErr) {
            const msg = itemErr instanceof Error ? itemErr.message : String(itemErr);
            failedErrors.push(`${req.id}: ${msg}`);
          }
        }

        if (importedCount > 0) {
          await onReloadAll();
        }

        if (failedErrors.length === 0) {
          onShowToast(`Импортировано заявок из JSON: ${importedCount}`);
        } else if (importedCount > 0) {
          onShowToast(
            `Импортировано ${importedCount} из ${imported.length} заявок. Ошибка: ${failedErrors[0]}`,
            'error'
          );
        } else {
          onShowToast(failedErrors[0] || 'Не удалось импортировать заявки из JSON', 'error');
        }
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : 'Ошибка импорта JSON', 'error');
      }
    },
    [onReloadAll, onShowToast]
  );

  const handleMigrateLocalToSupabase = useCallback(async () => {
    try {
      const count = await migrateLocalStorageToSupabase(storageService);
      await onReloadAll();
      onShowToast(`Перенесено в Supabase: ${count} заявок`);
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Ошибка переноса в Supabase',
        'error'
      );
    }
  }, [onReloadAll, onShowToast]);

  const handleLoadDemoData = useCallback(async () => {
    try {
      const demos = buildDemoRequests();
      for (const demo of demos) {
        await storageService.create(demo);
      }
      const all = await storageService.getAll();
      await onSyncCatalogFromRequests(all);
      await onReloadAll();
      onShowToast('Добавлены 4 демо-заявки и обновлён каталог');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Ошибка загрузки демо-данных',
        'error'
      );
    }
  }, [onReloadAll, onShowToast, onSyncCatalogFromRequests]);

  const localBackupCount =
    storageService.mode === 'supabase' ? getLocalStorageRequestsCount() : 0;

  return {
    requests,
    selectedId,
    setSelectedId,
    selectedRequest,
    isLoadingRequests,
    offlineRequestsInfo,
    isParsingExcel,
    isParsingInvoice,
    invoicePromptRequestId,
    setInvoicePromptRequestId,
    invoiceParseWarning,
    setInvoiceParseWarning,
    inspectedWorkbook,
    setInspectedWorkbook,
    pendingExcelImport,
    cancelPendingExcelImport,
    confirmExcelImport,
    localBackupCount,
    loadRequests,
    loadRequestsSilent,
    resetRequestsState,
    handleUpdateRequestMeta,
    handleUpdateRequest,
    handleAttachInvoiceFile,
    handleAddManualInvoice,
    handleUpdateInvoice,
    handleDeleteInvoice,
    handleOpenInvoiceFile,
    handleChangeStatus,
    handleUpdateItemReceivedQuantity,
    handleToggleItemReceived,
    handleToggleAllItemsReceived,
    handleDeleteRequest,
    finalizeExcelSheet,
    handleExcelFile,
    handleCreateQuickDraft,
    handleCreateRequestFromCatalog,
    handleSaveItemFromModal,
    handleDeleteRequestItem,
    handleExportExcel,
    handleExportJson,
    handleImportJson,
    handleMigrateLocalToSupabase,
    handleLoadDemoData,
  };
}
