import { colors as designColors } from "../theme/tokens";
import React, { useEffect, useRef, useState } from 'react';
import { AppState, FlatList, Modal, Platform, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../utils/ApiService';
import { emitNotificationUpdate, publishNotificationSnapshot, subscribeNotificationInbox, subscribeNotificationLogout, subscribeOpenNotificationInbox } from '../utils/notificationEvents';
import { startPushNotifications, clearDeliveredNotifications } from '../utils/pushNotifications';

export default function NotificationInbox({ currentUser }) {
  const [account, setAccount] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [banner, setBanner] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [markingNoticeId, setMarkingNoticeId] = useState(null);
  const [browserPermission, setBrowserPermission] = useState(
    () => Platform.OS === 'web' ? globalThis.Notification?.permission : undefined,
  );
  const refreshRef = useRef(null);
  const web = Platform.OS === 'web' && typeof window !== 'undefined';

  useEffect(() => {
    let disposed = false;
    let refreshTimer, pollTimer, reconnectTimer, stream, request;
    let refreshAgain = false, streaming = false, pushStop;
    let reconnectDelay = 2000, initialized = false;
    let latestNoticeKey = '';
    const noticeKey = (notice) => `${notice.createdAt || ''}:${notice._id}`;
    const foreground = () => web
      ? document.visibilityState !== 'hidden' || globalThis.Notification?.permission === 'granted'
      : AppState.currentState !== 'background';
    const current = () => !disposed && foreground();
    const userId = String(currentUser?._id || currentUser?.id || '');

    const stop = () => {
      disposed = true;
      clearTimeout(refreshTimer);
      clearTimeout(pollTimer);
      clearTimeout(reconnectTimer);
      stream?.abort();
      request?.abort();
      pushStop?.();
    };
    const clearAccount = () => {
      setAccount(null);
      setHistory([]);
      setUnreadCount(0);
      setBanner(null);
      setOpen(false);
      setHistoryError('');
      setHistoryLoading(false);
    };
    clearAccount();
    if (!userId) return undefined;
    setAccount(currentUser);
    setHistoryLoading(true);

    const refresh = async () => {
      if (!current()) return;
      if (request) {
        refreshAgain = true;
        return;
      }
      request = new AbortController();
      try {
        const security = ['security', 'guard'].includes(currentUser.role);
        const filters = security ? { limit: 100 } : { limit: 100, compact: 'true' };
        const result = await ApiService.getNotifications(filters, { signal: request.signal });
        if (!current() || request.signal.aborted) return;
        const rows = Array.isArray(result?.notifications) ? result.notifications : [];
        const newRows = initialized ? rows.filter((notice) => noticeKey(notice) > latestNoticeKey) : [];
        const notice = newRows.filter((row) => !row.readBy?.some((entry) => String(entry.user?._id || entry.user) === userId))
          .sort((first, second) => Number(second.severity === 'high') - Number(first.severity === 'high'))[0];
        if (rows[0] && noticeKey(rows[0]) > latestNoticeKey) latestNoticeKey = noticeKey(rows[0]);
        initialized = true;
        setHistory(rows);
        setUnreadCount(Number(result?.unreadCount) || 0);
        setHistoryError('');
        publishNotificationSnapshot(userId, result);
        if (notice) {
          setBanner(notice);
          emitNotificationUpdate(notice);
          if (web && globalThis.Notification?.permission === 'granted' && !document.hasFocus()) {
            try {
              const browserNotice = new globalThis.Notification('SafePass', {
                body: 'You have a new campus notification.', tag: String(notice._id),
              });
              browserNotice.onclick = () => { window.focus(); setOpen(true); browserNotice.close(); };
            } catch { /* Some mobile browsers require a service worker for OS notifications. */ }
          }
        }
      } catch {
        if (current() && !request.signal.aborted) {
          setHistoryError('Notifications could not be updated. Showing the last available history.');
        }
      } finally {
        request = undefined;
        if (!disposed) setHistoryLoading(false);
        if (refreshAgain) { refreshAgain = false; queueRefresh(); }
      }
    };
    const queueRefresh = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refresh, 120);
    };
    const poll = () => {
      if (current()) queueRefresh();
      clearTimeout(pollTimer);
      pollTimer = setTimeout(poll, streaming ? 60000 : 15000);
    };

    const connect = async () => {
      if (!web || !current() || stream) return;
      const controller = new AbortController();
      stream = controller;
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        await ApiService.streamNotificationUpdates({
          signal: controller.signal,
          onReady: () => {
            clearTimeout(timeout);
            streaming = true;
            reconnectDelay = 2000;
            clearTimeout(pollTimer);
            pollTimer = setTimeout(poll, 60000);
          },
          onChange: queueRefresh,
        });
      } catch {
        // The existing inbox refresh loop remains available during stream outages.
      } finally {
        clearTimeout(timeout);
        if (stream === controller) stream = undefined;
        streaming = false;
        if (current()) {
          clearTimeout(pollTimer);
          pollTimer = setTimeout(poll, 15000);
          reconnectTimer = setTimeout(connect, reconnectDelay);
          reconnectDelay = Math.min(reconnectDelay * 2, 60000);
        }
      }
    };
    const resume = () => {
      clearTimeout(reconnectTimer);
      if (current()) {
        queueRefresh();
        void connect();
      } else {
        stream?.abort();
        request?.abort();
      }
    };
    refreshRef.current = queueRefresh;
    const unsubscribeInbox = subscribeNotificationInbox(queueRefresh);
    const unsubscribeLogout = subscribeNotificationLogout(() => {
      stop();
      clearAccount();
      clearDeliveredNotifications().catch(() => {});
    });
    const subscription = AppState.addEventListener('change', resume);
    if (web) {
      document.addEventListener('visibilitychange', resume);
      window.addEventListener('online', resume);
    } else {
      startPushNotifications(ApiService, userId, (_data, opened) => {
        if (opened) setOpen(true);
        queueRefresh();
      }).then((unsubscribe) => {
        if (disposed) unsubscribe();
        else pushStop = unsubscribe;
      }).catch(() => {});
    }
    poll();
    void connect();
    return () => {
      stop();
      refreshRef.current = null;
      unsubscribeInbox();
      unsubscribeLogout();
      subscription.remove();
      if (web) {
        document.removeEventListener('visibilitychange', resume);
        window.removeEventListener('online', resume);
      }
    };
  }, [currentUser?._id, currentUser?.id, currentUser?.role, web]);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 8000);
    return () => clearTimeout(timer);
  }, [banner]);

  useEffect(() => subscribeOpenNotificationInbox(() => setOpen(true)), []);

  if (!account) return null;
  const hasHeaderTrigger = ["student", "teacher"].includes(currentUser?.role);
  const read = async (notice) => {
    if (markingNoticeId !== null) return;
    setMarkingNoticeId(notice._id);
    setHistoryError('');
    try {
      await ApiService.markNotificationAsRead(notice._id);
    } catch {
      setHistoryError('Could not mark the notification as read. Please try again.');
    } finally {
      setMarkingNoticeId(null);
    }
  };
  return <>
    {banner && <TouchableOpacity accessibilityRole="button" onPress={() => { setBanner(null); setOpen(true); }}
      style={{ position: 'absolute', top: 48, left: 16, right: 16, padding: 16, backgroundColor: designColors.runway, borderRadius: 12, elevation: 12, zIndex: 100 }}>
      <Text style={{ color: 'white', fontWeight: '700' }}>{banner.title}</Text>
      <Text numberOfLines={3} style={{ color: 'white', marginTop: 4 }}>{banner.message}</Text>
    </TouchableOpacity>}
    {!hasHeaderTrigger && <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Open notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} onPress={() => setOpen(true)}
      style={{ position: 'absolute', right: 16, bottom: 88, width: 52, height: 52, borderRadius: 26, backgroundColor: designColors.runway, alignItems: 'center', justifyContent: 'center', elevation: 6 }}>
      <Ionicons name="notifications-outline" size={24} color={designColors.surface} />
      {unreadCount ? <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 21, height: 21, borderRadius: 11, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#DC2626' }}>
        <Text style={{ color: designColors.surface, fontSize: 11, fontWeight: '800' }}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
      </View> : null}
    </TouchableOpacity>}
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.55)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ width: '100%', maxWidth: 520, maxHeight: '85%', backgroundColor: '#F8FAFC', borderRadius: 20, padding: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <View>
              <Text style={{ fontSize: 22, fontWeight: '700', color: designColors.ink }}>Notifications</Text>
              <Text style={{ color: '#64748B', marginTop: 4 }}>{unreadCount} unread</Text>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close notifications" onPress={() => setOpen(false)} style={{ padding: 10 }}>
              <Text style={{ color: designColors.runway, fontWeight: '700' }}>Close</Text>
            </TouchableOpacity>
          </View>
          {web && browserPermission === 'default' ? <TouchableOpacity accessibilityRole="button" onPress={async () => {
            try { setBrowserPermission(await globalThis.Notification.requestPermission()); } catch { /* Browser permission is optional. */ }
          }} style={{ paddingBottom: 12 }}>
            <Text style={{ color: designColors.runway }}>Enable browser alerts</Text>
          </TouchableOpacity> : null}
          {historyError ? <TouchableOpacity accessibilityRole="button" onPress={() => refreshRef.current?.()} style={{ marginBottom: 12 }}>
            <Text style={{ color: '#B42318' }}>{historyError} Retry</Text>
          </TouchableOpacity> : null}
          <FlatList
            data={history}
            keyExtractor={(notice) => String(notice._id)}
            contentContainerStyle={{ paddingBottom: 8 }}
            ListEmptyComponent={<Text style={{ color: designColors.muted }}>
              {historyLoading ? 'Loading notifications…' : historyError ? '' : 'No notifications yet.'}
            </Text>}
            renderItem={({ item: notice }) => {
              const unread = !notice.readBy?.some((entry) => String(entry.user?._id || entry.user) === String(account._id || account.id));
              return <View key={notice._id} style={{ backgroundColor: 'white', borderWidth: 1, borderColor: unread ? '#B8CFF5' : '#E2E8F0', padding: 16, borderRadius: 12, marginBottom: 10 }}>
                <Text style={{ fontWeight: '700', color: designColors.ink }}>{notice.title}</Text>
                <Text style={{ marginTop: 6, color: '#334155', lineHeight: 20 }}>{notice.message}</Text>
                {notice.createdAt ? <Text style={{ color: designColors.muted, fontSize: 12, marginTop: 6 }}>
                  {new Date(notice.createdAt).toLocaleString()}
                </Text> : null}
                {unread ? <TouchableOpacity accessibilityRole="button" accessibilityState={{ busy: markingNoticeId === notice._id }} disabled={markingNoticeId !== null} onPress={() => read(notice)} style={{ paddingTop: 12, paddingBottom: 4, opacity: markingNoticeId !== null ? 0.6 : 1 }}>
                  <Text style={{ color: designColors.runway, fontWeight: '700' }}>{markingNoticeId === notice._id ? 'Saving...' : 'Mark as read'}</Text>
                </TouchableOpacity> : <Text style={{ color: '#64748B', marginTop: 10, fontSize: 12 }}>Read</Text>}
              </View>;
            }}
          />
        </View>
      </View>
    </Modal>
  </>;
}
