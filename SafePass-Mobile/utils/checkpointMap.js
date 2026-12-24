const normalizeCheckpoint = (value) =>
  String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function getMapCoordinates(coordinates) {
  const { x, y } = coordinates || {};
  if ([x, y].some((value) => !["number", "string"].includes(typeof value) || String(value).trim() === "" || !Number.isFinite(Number(value)))) {
    return null;
  }
  if ([x, y].some((value) => Number(value) < 0 || Number(value) > 100)) return null;
  return { x: Number(x), y: Number(y) };
}

export function resolveRecordedCheckpoint(location, rooms, positions) {
  const { checkpointId, office, coordinates, source, lastSeenAt } = location || {};
  if (/estimate|assigned_office|simulat/i.test(source || "")) return null;
  const checkpoint = normalizeCheckpoint(checkpointId);
  const name = normalizeCheckpoint(office);
  const roomAliases = {
    lobby: ["lobby", "entrancelobby", "maingate"],
    registrar: ["registrarsoffice", "registraroffice", "registrarreader", "regreader"],
  };
  const matchesRoomName = (room) => {
    const roomName = normalizeCheckpoint(room.name);
    return roomName === name || roomAliases[roomName]?.some((alias) => alias === name || alias === checkpoint);
  };
  if (!checkpoint && !name) return null;
  if (!checkpoint && !lastSeenAt) return null;
  const floorKey = (value) => value === "mezzanine" ? "first" : value;
  const matchingRooms = name ? rooms.filter((item) => matchesRoomName(item) &&
    (!location.floor || floorKey(item.floor) === floorKey(location.floor))) : [];
  const room = (checkpoint && rooms.find((item) => normalizeCheckpoint(item.id) === checkpoint)) ||
    (matchingRooms.length === 1 ? matchingRooms[0] : null);
  const position = getMapCoordinates(room && positions?.[room.id]) || getMapCoordinates(coordinates);
  const floor = room?.floor || location.floor;
  if (!position || !floor) return null;
  return { ...location, floor, office: room?.name || office || checkpointId, coordinates: position };
}

export function getVisitorCheckpointTimeline(visitor, liveVisitor) {
  const history = [
    ...(visitor?.locationHistory || []),
    ...(liveVisitor?.locationHistory || []),
    liveVisitor?.currentLocation || visitor?.currentLocation,
  ];
  const actions = {
    check_in: "Checked in",
    location_update: "Tapped at",
    office_location_update: "Tapped at",
    wrong_location: "Tapped at unassigned checkpoint",
    office_departure: "Left",
    check_out: "Checked out",
  };
  const events = new Map();
  for (const entry of history) {
    const timestamp = entry?.tappedAt || entry?.lastSeenAt;
    const time = timestamp ? new Date(timestamp).getTime() : NaN;
    const label = actions[entry?.action];
    if (!label || !entry.office || !Number.isFinite(time)) continue;
    const key = `${time}:${entry.action}:${entry.checkpointId || entry.office}`;
    events.set(key, { key, time, action: entry.action, label: `${label} · ${entry.office}`, timestamp });
  }
  return [...events.values()].sort((left, right) => left.time - right.time);
}

export function layoutCheckpointLabels(labels, { width, height, zoom, markerCoordinates = [] }) {
  const markers = markerCoordinates.map(getMapCoordinates).filter(Boolean).map(({ x, y }) => ({
    x: x * width * zoom / 100,
    y: y * height * zoom / 100,
  }));
  const prioritized = labels.map((label, index) => ({
    label,
    index,
    priority: label.emphasis || /gate|entrance|exit|lobby|security|registrar|conference/i.test(label.text) ? 1 : 0,
  })).sort((left, right) => right.priority - left.priority || left.index - right.index);
  const positioned = [];
  const seenIds = new Set();
  const scaledWidth = width * zoom;
  const scaledHeight = height * zoom;
  const fontSize = Math.round(Math.max(10, Math.min(18, 12 * Math.sqrt(zoom))));
  const lineHeight = Math.ceil(fontSize * 1.2);
  for (const { label } of prioritized) {
    if (label.id && seenIds.has(label.id)) continue;
    const lines = String(label.text || "").split("\n").flatMap((line) => {
      const wrapped = [""];
      for (const word of line.split(/\s+/)) {
        const current = wrapped[wrapped.length - 1];
        const candidate = current ? `${current} ${word}` : word;
        if (current && candidate.length > 18) wrapped.push(word);
        else wrapped[wrapped.length - 1] = candidate;
      }
      return wrapped;
    });
    const labelWidth = Math.max(26, Math.ceil(Math.max(...lines.map((line) => line.length)) * fontSize * 0.65) + 8);
    const labelHeight = lines.length * lineHeight + 2;
    const center = Number.parseFloat(label.x) * scaledWidth / 100;
    const top = Number.parseFloat(label.y) * scaledHeight / 100;
    if (!Number.isFinite(center) || !Number.isFinite(top) ||
        labelWidth > scaledWidth || labelHeight > scaledHeight) continue;

    const left = Math.max(0, Math.min(center - labelWidth / 2, scaledWidth - labelWidth));
    const initialTop = Math.max(0, Math.min(top, scaledHeight - labelHeight));
    const overlapsMarker = (box, marker) => {
      const clearance = 18;
      return marker.x + clearance > box.left && marker.x - clearance < box.right &&
        marker.y + clearance > box.top && marker.y - clearance < box.bottom;
    };
    const marker = markers.find((item) => overlapsMarker(
      { left, right: left + labelWidth, top: initialTop, bottom: initialTop + labelHeight }, item,
    ));
    const candidateTops = marker
      ? [marker.y + 18, marker.y - 18 - labelHeight]
      : [initialTop];
    const box = candidateTops.map((y) => ({
      left, right: left + labelWidth, top: y, bottom: y + labelHeight,
    })).find((candidate) => candidate.top >= 0 && candidate.bottom <= scaledHeight &&
      !markers.some((item) => overlapsMarker(candidate, item)));
    if (!box) continue;
    if (positioned.some(({ box: other }) =>
      box.left < other.right + 3 && box.right + 3 > other.left &&
      box.top < other.bottom + 3 && box.bottom + 3 > other.top,
    )) continue;
    if (label.id) seenIds.add(label.id);
    positioned.push({
      label, box, fontSize, lineHeight, labelWidth, labelHeight,
      text: lines.join("\n"), lineCount: lines.length,
      offsetX: box.left - center, offsetY: box.top - top,
    });
  }
  return positioned;
}

export function getMapZoomOffset(point, { width, height }) {
  return { x: (point.x / 100 - 0.5) * width, y: (point.y / 100 - 0.5) * height };
}

/**
 * Decide whether a wheel event over the map zooms it, and by how much.
 * Plain scrolling over the embedded map returns null so the page keeps scrolling.
 * Trackpad pinches arrive as wheel events with ctrlKey set, so pinch and
 * Ctrl/Cmd + wheel zoom; in full screen there is no page to scroll, so any wheel zooms.
 * @returns {number|null} the scale multiplier, or null to leave the event alone.
 */
export function getWheelZoomFactor(event, { fullscreen = false, pageHeight = 800 } = {}) {
  const deltaY = Number(event?.deltaY) || 0;
  if (!deltaY) return null;
  if (!fullscreen && !event.ctrlKey && !event.metaKey) return null;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pageHeight : 1;
  return Math.exp(-deltaY * unit * 0.002);
}

export function getAnchoredMapPan(startScale, nextScale, pan, startAnchor, nextAnchor) {
  const ratio = nextScale / startScale;
  return {
    x: nextAnchor.x - (startAnchor.x - pan.x) * ratio,
    y: nextAnchor.y - (startAnchor.y - pan.y) * ratio,
  };
}
