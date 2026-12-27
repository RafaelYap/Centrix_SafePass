const MINUTE_MS = 60_000;
const normalize = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function recordCheckpoint(visit, location, now, { checkIn = false } = {}) {
  const floor = location.floor === "mezzanine" ? "first" : normalize(location.floor);
  const checkpoint = normalize(location.office || location.checkpointId);
  if (!checkpoint || visit.status !== "checked_in") return;
  const area = `${floor}:${checkpoint}`;
  if (!checkIn && visit.checkpointWatch?.area === area) return;
  visit.checkpointWatch = {
    area,
    office: location.office || location.checkpointId,
    floor: location.floor,
    since: now,
    visitorReminded: false,
    securityAlerted: false,
  };
}

async function sendCheckpointAlerts({ Visitor, User, sendNotification, now = new Date() }) {
  const activeVisit = { status: "checked_in", checkedOutAt: null };
  for (const rule of [
    { minutes: 30, role: "visitor", flag: "visitorReminded" },
    { minutes: 60, role: "security", flag: "securityAlerted" },
  ]) {
    const flag = `checkpointWatch.${rule.flag}`;
    const due = {
      ...activeVisit,
      "checkpointWatch.since": { $lte: new Date(now.getTime() - rule.minutes * MINUTE_MS) },
      [flag]: false,
    };
    const visits = await Visitor.find(due).sort({ "checkpointWatch.since": 1 }).lean();
    for (const visit of visits) {
      const { area, office, floor, since } = visit.checkpointWatch;
      const visitor = rule.role === "visitor"
        ? await User.findOne({ email: visit.email, role: "visitor" }).select("_id").lean()
        : null;
      if (rule.role === "visitor" && !visitor) continue;
      const currentWatch = { ...activeVisit, _id: visit._id, "checkpointWatch.area": area, "checkpointWatch.since": since, [flag]: false };
      if (!(await Visitor.exists(currentWatch))) continue;
      const sent = await sendNotification({
        title: rule.role === "visitor" ? "Checkpoint reminder" : "Visitor checkpoint overdue",
        message: rule.role === "visitor"
          ? `No new checkpoint has recorded your card since ${office} 30 minutes ago or more. Stay in your designated area and ask staff or Security if you need help.`
          : `${visit.fullName} has no new checkpoint tap for at least 60 minutes. Last recorded area: ${office}. Please verify their location.`,
        targetRole: rule.role,
        targetUser: visitor?._id || null,
        relatedVisitor: visit._id,
        type: rule.role === "visitor" ? "warning" : "alert",
        severity: rule.role === "visitor" ? "medium" : "high",
        eventKey: `checkpoint-watch:${visit._id}:${+new Date(since)}:${rule.role}`,
        metadata: {
          activityType: rule.role === "visitor" ? "visitor_checkpoint_reminder" : "visitor_checkpoint_overdue",
          office, floor, since, thresholdMinutes: rule.minutes,
        },
      });
      if (sent) await Visitor.updateOne(currentWatch, { $set: { [flag]: true } });
    }
  }
}

module.exports = { recordCheckpoint, sendCheckpointAlerts };
