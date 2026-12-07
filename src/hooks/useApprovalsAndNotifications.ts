import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  archiveAllMyNotifications,
  claimPendingApprovals,
  decideOrgRequestDirectly,
  decideRequestApproval,
  fetchIncomingApprovals,
  fetchNotifications,
  fetchOutgoingApprovals,
  markAllNotificationsRead,
  markNotificationRead,
  sendRequestForApproval,
} from '../services/approvalService';
import {
  getPushDiagnostics,
  getPushSubscriptionState,
  getPushSupportStatus,
  sendTestPushNotification,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  type PushDiagnosticsReport,
} from '../services/pushService';
import { isSupabaseConfigured } from '../services/supabaseClient';
import type {
  AppNotification,
  ApprovalTargetType,
  IncomingApprovalItem,
  RequestApproval,
} from '../types/procurement';
import { normalizeLoginId } from '../utils/loginId';

interface UseApprovalsAndNotificationsOptions {
  authUserId: string | null;
  onShowToast: (
    message: string,
    tone?: 'info' | 'success' | 'error'
  ) => void;
  onRequestsChanged?: () => Promise<void>;
}

const POLL_INTERVAL_MS = 45_000;

export function useApprovalsAndNotifications({
  authUserId,
  onShowToast,
  onRequestsChanged,
}: UseApprovalsAndNotificationsOptions) {
  const [outgoingApprovals, setOutgoingApprovals] = useState<RequestApproval[]>([]);
  const [incomingApprovals, setIncomingApprovals] = useState<IncomingApprovalItem[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isLoadingApprovals, setIsLoadingApprovals] = useState(false);

  const pushSupport = getPushSupportStatus();
  const [isPushSubscribed, setIsPushSubscribed] = useState(false);
  const [isPushBusy, setIsPushBusy] = useState(false);
  const [isTestingPush, setIsTestingPush] = useState(false);
  const [pushDiagnostics, setPushDiagnostics] = useState<PushDiagnosticsReport | null>(null);

  const refreshPushState = useCallback(async () => {
    const state = await getPushSubscriptionState();
    setIsPushSubscribed(state.subscribed);
  }, []);

  const refreshPushDiagnostics = useCallback(async () => {
    try {
      const report = await getPushDiagnostics();
      setPushDiagnostics((prev) => ({
        ...report,
        lastTestSent: prev?.lastTestSent,
        lastTestRemoved: prev?.lastTestRemoved,
        lastTestResults: prev?.lastTestResults,
        lastError: prev?.lastError,
      }));
      setIsPushSubscribed(report.localSubscribed);
      return report;
    } catch {
      return null;
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (!authUserId || !isSupabaseConfigured) {
      setOutgoingApprovals([]);
      setIncomingApprovals([]);
      setNotifications([]);
      return;
    }

    setIsLoadingApprovals(true);
    try {
      await claimPendingApprovals();
      const [outgoing, incoming, notifs] = await Promise.all([
        fetchOutgoingApprovals(),
        fetchIncomingApprovals(),
        fetchNotifications(),
      ]);
      setOutgoingApprovals(outgoing);
      setIncomingApprovals(incoming);
      setNotifications(notifs);
    } catch {
      // Если миграция ещё не накачена, не мешаем работе остального приложения
    } finally {
      setIsLoadingApprovals(false);
    }
  }, [authUserId]);

  useEffect(() => {
    if (!authUserId || !isSupabaseConfigured) {
      setOutgoingApprovals([]);
      setIncomingApprovals([]);
      setNotifications([]);
      setIsPushSubscribed(false);
      return;
    }

    void refreshAll();
    void refreshPushState();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshAll();
        void refreshPushState();
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshAll();
      }
    }, POLL_INTERVAL_MS);

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [authUserId, refreshAll, refreshPushState]);

  const pendingIncomingCount = useMemo(
    () => incomingApprovals.filter((item) => item.approval.status === 'pending').length,
    [incomingApprovals]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.archivedAt && !n.readAt).length,
    [notifications]
  );

  const handleSendForApproval = useCallback(
    async (
      requestId: string,
      target: string,
      comment: string,
      targetType: ApprovalTargetType = 'email',
      requestOwnerId?: string | null
    ) => {
      try {
        const res = await sendRequestForApproval(
          requestId,
          target,
          comment,
          targetType,
          undefined,
          requestOwnerId
        );
        await Promise.all([refreshAll(), onRequestsChanged?.()]);
        const formattedTarget =
          targetType === 'login'
            ? `@${normalizeLoginId(target)}`
            : target.trim().toLowerCase();
        onShowToast(
          res.approverRegistered
            ? `Заявка отправлена на согласование (${formattedTarget})`
            : `Заявка закреплена за ${formattedTarget} — руководитель увидит её сразу после настройки аккаунта`,
          'success'
        );
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось отправить заявку',
          'error'
        );
        return false;
      }
    },
    [onRequestsChanged, onShowToast, refreshAll]
  );

  const handleDecideApproval = useCallback(
    async (
      approvalId: string,
      decision: 'approved' | 'changes_requested',
      comment: string
    ) => {
      try {
        await decideRequestApproval(approvalId, decision, comment);
        await Promise.all([refreshAll(), onRequestsChanged?.()]);
        onShowToast(
          decision === 'approved'
            ? 'Заявка согласована — автору отправлено уведомление'
            : 'Комментарий отправлен автору на доработку',
          'success'
        );
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось зафиксировать решение',
          'error'
        );
        return false;
      }
    },
    [onRequestsChanged, onShowToast, refreshAll]
  );

  const handleDirectDecideApproval = useCallback(
    async (
      requestOwnerId: string,
      requestId: string,
      decision: 'approved' | 'changes_requested',
      comment: string
    ) => {
      try {
        await decideOrgRequestDirectly(requestOwnerId, requestId, decision, comment);
        await Promise.all([refreshAll(), onRequestsChanged?.()]);
        onShowToast(
          decision === 'approved'
            ? 'Заявка согласована — уведомление отправлено коллегам'
            : 'Заявка возвращена на доработку',
          'success'
        );
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось зафиксировать решение',
          'error'
        );
        return false;
      }
    },
    [onRequestsChanged, onShowToast, refreshAll]
  );

  const handleMarkNotificationRead = useCallback(async (notificationId: string) => {
    setNotifications((prev) =>
      prev.map((n) =>
        n.id === notificationId && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n
      )
    );
    await markNotificationRead(notificationId).catch(() => {});
  }, []);

  const handleMarkAllNotificationsRead = useCallback(async () => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) => (!n.archivedAt && !n.readAt ? { ...n, readAt: nowIso } : n))
    );
    await markAllNotificationsRead().catch(() => {});
  }, []);

  const handleArchiveAllNotifications = useCallback(async () => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) => ({
        ...n,
        readAt: n.readAt ?? nowIso,
        archivedAt: n.archivedAt ?? nowIso,
      }))
    );
    try {
      await archiveAllMyNotifications();
      onShowToast('Уведомления перенесены в архив', 'info');
    } catch {
      // Если БД недоступна — состояние уже обновлено локально
    }
  }, [onShowToast]);

  const handleTogglePush = useCallback(async () => {
    setIsPushBusy(true);
    try {
      if (isPushSubscribed) {
        await unsubscribeFromWebPush();
        setIsPushSubscribed(false);
        await refreshPushDiagnostics();
        onShowToast('Push-уведомления на этом устройстве отключены', 'info');
      } else {
        await subscribeToWebPush();
        setIsPushSubscribed(true);
        await refreshPushDiagnostics();
        onShowToast('Push-уведомления включены на этом устройстве!', 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось переключить Push-уведомления';
      setPushDiagnostics((prev) =>
        prev ? { ...prev, lastError: msg, checkedAt: new Date().toISOString() } : prev
      );
      onShowToast(msg, 'error');
    } finally {
      setIsPushBusy(false);
    }
  }, [isPushSubscribed, onShowToast, refreshPushDiagnostics]);

  const handleSendTestPush = useCallback(async () => {
    setIsTestingPush(true);
    try {
      const diagBefore = await getPushDiagnostics().catch(() => null);
      const { sent, removed, results } = await sendTestPushNotification();
      const diagAfter = await getPushDiagnostics().catch(() => diagBefore);
      if (diagAfter) {
        setPushDiagnostics({
          ...diagAfter,
          lastTestSent: sent,
          lastTestRemoved: removed,
          lastTestResults: results,
          lastError: undefined,
        });
      }
      await refreshAll();
      if (sent > 0) {
        onShowToast(`Тестовый Push отправлен (доставлено устройств: ${sent})`, 'success');
      } else {
        onShowToast(
          'Сервер вернул 0 доставок — проверьте диагностику Push в Настройках',
          'info'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось отправить тестовый Push';
      const diag = await getPushDiagnostics().catch(() => null);
      if (diag) {
        setPushDiagnostics({ ...diag, lastError: msg });
      }
      onShowToast(msg, 'error');
    } finally {
      setIsTestingPush(false);
    }
  }, [onShowToast, refreshAll]);

  return {
    outgoingApprovals,
    incomingApprovals,
    notifications,
    pendingIncomingCount,
    unreadCount,
    isLoadingApprovals,
    pushSupported: pushSupport.supported,
    needsIosPwaInstall: pushSupport.needsIosPwaInstall,
    isPushSubscribed,
    isPushBusy,
    isTestingPush,
    pushDiagnostics,
    refreshApprovalsAndNotifications: refreshAll,
    refreshPushDiagnostics,
    handleSendForApproval,
    handleDecideApproval,
    handleDirectDecideApproval,
    handleMarkNotificationRead,
    handleMarkAllNotificationsRead,
    handleArchiveAllNotifications,
    handleTogglePush,
    handleSendTestPush,
  };
}
