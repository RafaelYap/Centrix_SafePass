const MAX_STREAMS_PER_ACCOUNT = 4;

function createNotificationStream(canAccess) {
  const streams = new Map();

  const publish = (notification, accountId) => {
    for (const [id, clients] of streams) {
      if (accountId && id !== String(accountId)) continue;
      for (const { user, send } of clients) {
        if (!notification || canAccess(notification, user)) send();
      }
    }
  };

  const connect = (user, res) => {
    const id = String(user._id);
    const clients = streams.get(id) || new Set();
    if (clients.size >= MAX_STREAMS_PER_ACCOUNT) return false;

    const client = {
      user,
      send: () => {
        if (!res.writableEnded && !res.destroyed && !res.writableNeedDrain) {
          res.write("event: notifications\ndata: changed\n\n");
        }
      },
    };
    clients.add(client);
    streams.set(id, clients);

    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed && !res.writableNeedDrain) {
        res.write(": heartbeat\n\n");
      }
    }, 15000);
    // Reauthenticate periodically and recover from process or network changes.
    const expiration = setTimeout(() => res.end(), 120000);
    res.once("close", () => {
      clearInterval(heartbeat);
      clearTimeout(expiration);
      clients.delete(client);
      if (!clients.size) streams.delete(id);
    });
    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    client.send();
    return true;
  };

  return { connect, publish };
}

module.exports = { createNotificationStream };
