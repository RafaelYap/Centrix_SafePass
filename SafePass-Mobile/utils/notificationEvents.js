const listeners = new Set();
const sessionListeners = new Set();
export const subscribeNotificationLogout = (listener) => {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
};
export const emitNotificationLogout = () => sessionListeners.forEach((listener) => listener());
export const subscribeNotificationUpdates = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const emitNotificationUpdate = () => {
  listeners.forEach((listener) => listener());
};

const inboxListeners = new Set();
export const subscribeNotificationInbox = (listener) => {
  inboxListeners.add(listener);
  return () => inboxListeners.delete(listener);
};
export const invalidateNotificationInbox = () => inboxListeners.forEach((listener) => listener());

const snapshotListeners = new Set();
let snapshot = null;
subscribeNotificationLogout(() => { snapshot = null; });
export const publishNotificationSnapshot = (accountId, response) => {
  snapshot = { accountId: String(accountId), response };
  snapshotListeners.forEach((listener) => listener(snapshot));
};
export const subscribeNotificationSnapshot = (listener) => {
  snapshotListeners.add(listener);
  if (snapshot) listener(snapshot);
  return () => snapshotListeners.delete(listener);
};


const openInboxListeners = new Set();
export const subscribeOpenNotificationInbox = (listener) => {
  openInboxListeners.add(listener);
  return () => openInboxListeners.delete(listener);
};
export const openNotificationInbox = () => openInboxListeners.forEach((listener) => listener());
