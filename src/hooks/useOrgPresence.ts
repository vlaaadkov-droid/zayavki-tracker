import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabaseClient } from '../services/supabaseClient';

export function useOrgPresence(
  orgId?: string | null,
  currentUserId?: string | null
): Set<string> {
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(() =>
    currentUserId ? new Set([currentUserId]) : new Set()
  );

  useEffect(() => {
    if (!currentUserId || !orgId || !isSupabaseConfigured || !supabaseClient) {
      setOnlineUserIds(currentUserId ? new Set([currentUserId]) : new Set());
      return;
    }

    const client = supabaseClient;
    const channel = client.channel(`org-presence:${orgId}`, {
      config: { presence: { key: currentUserId } },
    });

    const syncState = () => {
      const state = channel.presenceState();
      const next = new Set<string>([currentUserId]);
      for (const [key, entries] of Object.entries(state)) {
        if (key) next.add(key);
        if (Array.isArray(entries)) {
          for (const entry of entries as Array<{ userId?: string }>) {
            if (entry?.userId) next.add(entry.userId);
          }
        }
      }
      setOnlineUserIds(next);
    };

    channel
      .on('presence', { event: 'sync' }, syncState)
      .on('presence', { event: 'join' }, syncState)
      .on('presence', { event: 'leave' }, syncState)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void channel.track({
            userId: currentUserId,
            onlineAt: new Date().toISOString(),
          });
        }
      });

    return () => {
      void client.removeChannel(channel);
    };
  }, [currentUserId, orgId]);

  return onlineUserIds;
}
