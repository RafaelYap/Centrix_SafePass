const test = require("node:test");
const assert = require("node:assert/strict");
const VisitorModel = require("../models/Visitor");
const { sendCheckpointAlerts } = require("../services/checkpointWatch");

const start = new Date("2026-12-27T02:00:00.000Z");
const minutesAfter = (minutes) => new Date(start.getTime() + minutes * 60_000);

test("only a different recorded NFC area restarts the checkpoint watch", () => {
  const visitor = new VisitorModel({ status: "checked_in" });
  const lobby = { floor: "ground", office: "Lobby", checkpointId: "lobby" };
  visitor.updateCurrentLocation(lobby, { action: "check_in" });
  const beginning = visitor.checkpointWatch.since;
  visitor.checkpointWatch.visitorReminded = true;
  visitor.updateCurrentLocation({ ...lobby, checkpointId: "lobby_reader" }, { checkpointTap: true });
  visitor.updateCurrentLocation({ ...lobby, office: "Phone GPS", source: "phone_gps" });
  assert.equal(visitor.checkpointWatch.since, beginning);
  assert.equal(visitor.checkpointWatch.visitorReminded, true);
  visitor.updateCurrentLocation({ floor: "ground", office: "Registrar", checkpointId: "registrar" }, { checkpointTap: true });
  assert.equal(visitor.checkpointWatch.office, "Registrar");
  assert.equal(visitor.checkpointWatch.visitorReminded, false);
  assert.equal(visitor.checkpointWatch.securityAlerted, false);
});

test("sends the visitor a private reminder at 30 minutes and Security an alert at 60, once per area", async () => {
  const visit = {
    _id: "visit", fullName: "Test visitor", email: "test@example.test",
    status: "checked_in", checkedOutAt: null,
    checkpointWatch: { area: "ground:lobby", office: "Lobby", floor: "ground", since: start, visitorReminded: false, securityAlerted: false },
  };
  const value = (key) => key.split(".").reduce((obj, part) => obj?.[part], visit);
  const matches = (filter) => Object.entries(filter).every(([key, expected]) =>
    expected?.$lte ? value(key) <= expected.$lte : value(key) === expected,
  );
  const notifications = [];
  const Visitor = {
    find: filter => ({ sort: () => ({ lean: async () => matches(filter) ? [visit] : [] }) }),
    exists: async filter => matches(filter),
    updateOne: async (_filter, update) => {
      for (const [key, flag] of Object.entries(update.$set)) {
        visit.checkpointWatch[key.split(".")[1]] = flag;
      }
    },
  };
  const User = { findOne: () => ({ select: () => ({ lean: async () => ({ _id: "visitor-account" }) }) }) };
  const run = (minute) => sendCheckpointAlerts({
    Visitor, User, now: minutesAfter(minute),
    sendNotification: async notification => { notifications.push(notification); return true; },
  });
  await run(29);
  assert.equal(notifications.length, 0);
  await run(30);
  await run(59);
  assert.deepEqual(notifications.map(({ targetRole, targetUser }) => [targetRole, targetUser]), [["visitor", "visitor-account"]]);
  await run(60);
  await run(61);
  assert.equal(notifications.length, 2);
  assert.equal(notifications[1].targetRole, "security");
  assert.notEqual(notifications[0].eventKey, notifications[1].eventKey);

  visit.status = "checked_out";
  visit.checkpointWatch.securityAlerted = false;
  await run(90);
  assert.equal(notifications.length, 2);
});
