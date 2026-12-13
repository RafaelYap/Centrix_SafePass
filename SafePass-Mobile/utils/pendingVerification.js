// The sign-in step between the password and the verification code.
//
// On the web it is also kept in this tab's sessionStorage for up to 10 minutes, so a
// page reload (or the browser's Back/Forward) on the code screen doesn't lose the
// sign-in and fail with "Please authenticate". It is cleared once sign-in finishes.
const STORAGE_KEY = "safepass:pendingVerification";
const MAX_AGE_MS = 10 * 60 * 1000;

let pendingVerification = null;

const getSessionStorage = () => {
  try {
    return typeof window !== "undefined" && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

export const setPendingVerification = (details) => {
  pendingVerification = details;
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    if (details?.tempToken) storage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), details }));
    else storage.removeItem(STORAGE_KEY);
  } catch {
    // Storage full or blocked: the in-memory copy still works until a reload.
  }
};

export const getPendingVerification = () => {
  if (pendingVerification) return pendingVerification;
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    const saved = JSON.parse(storage.getItem(STORAGE_KEY) || "null");
    const age = Date.now() - Number(saved?.savedAt);
    if (saved?.details?.tempToken && age >= 0 && age < MAX_AGE_MS) {
      pendingVerification = saved.details;
      return pendingVerification;
    }
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Unreadable entry: treat as no pending sign-in.
  }
  return null;
};

export const clearPendingVerification = () => {
  pendingVerification = null;
  try {
    getSessionStorage()?.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
};
