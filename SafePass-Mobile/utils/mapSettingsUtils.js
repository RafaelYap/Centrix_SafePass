import {
  CAMPUS_PLAN_COORDINATE_SPACE,
  MONITORING_MAP_LABELS,
  MONITORING_MAP_OFFICES,
  MONITORING_MAP_OFFICE_POSITIONS,
} from "./monitoringMapConfig";
import { resolveRecordedCheckpoint } from "./checkpointMap";

const defaultRoomNames = new Map(MONITORING_MAP_OFFICES.map(({ id, name }) => [id, name]));
const defaultLabelNames = new Map(
  Object.values(MONITORING_MAP_LABELS).flat().map(({ id, text }) => [id, text]),
);

export const formatRoomMapLabelText = (roomId, roomName) => {
  const labelText = String(roomName || "").trim();
  return labelText === defaultRoomNames.get(roomId)
    ? defaultLabelNames.get(roomId) || labelText
    : labelText;
};

export const normalizeMapRooms = (rooms = [], { includeDefaultMissing = false } = {}) => {
  const parsedRooms = Array.isArray(rooms) ? rooms : [];
  const validRooms = parsedRooms
    .map((room) => ({
      id: String(room?.id || "").trim(),
      name: String(room?.name || "").trim(),
      floor: String(room?.floor || "").trim(),
      icon: String(room?.icon || "business-outline").trim() || "business-outline",
    }))
    .filter((room) => room.id && room.name && room.floor);

  if (validRooms.length === 0) {
    return MONITORING_MAP_OFFICES;
  }

  if (!includeDefaultMissing) {
    return validRooms;
  }

  const savedRoomIds = new Set(validRooms.map((room) => room.id));
  const newDefaultRooms = MONITORING_MAP_OFFICES.filter((room) => !savedRoomIds.has(room.id));
  return [...validRooms, ...newDefaultRooms];
};

export const normalizeMapRoomPositions = (positions = {}, { includeDefaultMissing = false } = {}) => {
  const source = positions && typeof positions === "object" ? positions : {};
  const normalizedPositions = Object.entries(source).reduce((nextPositions, [roomId, position]) => {
    const x = Number(position?.x);
    const y = Number(position?.y);
    if (roomId && Number.isFinite(x) && Number.isFinite(y)) {
      nextPositions[roomId] = {
        x: Math.max(0, Math.min(100, Math.round(x * 10) / 10)),
        y: Math.max(0, Math.min(100, Math.round(y * 10) / 10)),
      };
    }
    return nextPositions;
  }, {});

  if (!includeDefaultMissing) {
    return normalizedPositions;
  }

  return {
    ...MONITORING_MAP_OFFICE_POSITIONS,
    ...normalizedPositions,
  };
};

export const normalizeMapSettingsPayload = (payload = {}) => {
  const source = payload?.mapSettings || payload?.settings || payload || {};
  const hasSavedRooms = Array.isArray(source.rooms) && source.rooms.length > 0;
  // Saved coordinates without a drawing identifier belong to the previous artwork.
  const savedPositions = source.coordinateSpace === CAMPUS_PLAN_COORDINATE_SPACE
    ? source.roomPositions || source.positions
    : {};
  return {
    rooms: normalizeMapRooms(source.rooms, { includeDefaultMissing: !hasSavedRooms }),
    roomPositions: normalizeMapRoomPositions(savedPositions, { includeDefaultMissing: true }),
  };
};

const normalizeFloor = (floor) => floor === "mezzanine" ? "first" : floor;
const key = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const roomAliasesByFloor = {
  ground: {
    maingate: "ground-lobby",
    entrancelobby: "ground-lobby",
    registrarsoffice: "ground-registrar",
    registraroffice: "ground-registrar",
    register: "ground-registrar",
    accountingoffice: "ground-accounting",
    administration: "ground-offices",
  },
  first: { fireexit: "mezzanine-fire-exit", cr: "mezzanine-cr" },
};

export const resolveCampusCheckpoint = (location, rooms, positions) => {
  if (!location) return null;
  const floor = normalizeFloor(location.floor);
  const office = key(location.office);
  const currentRooms = rooms || MONITORING_MAP_OFFICES;
  const calibratedRooms = currentRooms.filter((room) => normalizeFloor(room.floor) === floor);
  const builtInRooms = MONITORING_MAP_OFFICES.filter((room) => normalizeFloor(room.floor) === floor);
  const matchingId = calibratedRooms.find((room) => key(room.id) === key(location.checkpointId))?.id ||
    builtInRooms.find((room) => key(room.id) === key(location.checkpointId))?.id;
  const aliases = roomAliasesByFloor[floor] || {};
  const distinctBuiltInNames = builtInRooms.filter((room) => key(room.name) === office);
  const namedClassroom = /^(second|third)$/.test(floor) && /^classroom[1-8]$/.test(office)
    ? `${floor}-classroom-${office.slice(-1)}` : "";
  const roomId = matchingId || aliases[office] || namedClassroom ||
    (distinctBuiltInNames.length === 1 ? distinctBuiltInNames[0].id : "");

  // The tap still belongs in the timeline, but its previous drawing's x/y
  // are not valid locations on the architectural sheets.
  const checkpoint = resolveRecordedCheckpoint(
    { ...location, floor, checkpointId: roomId || location.checkpointId, coordinates: null },
    [...calibratedRooms, ...builtInRooms.filter(({ id }) => id === roomId && !calibratedRooms.some((room) => room.id === id))],
    positions || MONITORING_MAP_OFFICE_POSITIONS,
  );
  return checkpoint && { ...checkpoint, checkpointId: location.checkpointId };
};

export const buildManagedMapLabels = (rooms = MONITORING_MAP_OFFICES, roomPositions = MONITORING_MAP_OFFICE_POSITIONS) => {
  const roomNameById = normalizeMapRooms(rooms).reduce((lookup, room) => {
    if (room?.id && room?.name) {
      lookup[room.id] = formatRoomMapLabelText(room.id, room.name);
    }
    return lookup;
  }, {});

  return Object.entries(MONITORING_MAP_LABELS).reduce((nextLabels, [floorId, labels]) => {
    nextLabels[floorId] = labels.map((label) => {
      const renamedText = roomNameById[label.id];
      const position = roomPositions?.[label.id];
      return {
        ...label,
        ...(renamedText ? { text: renamedText } : null),
        ...(position
          ? {
              x: Number(position.x),
              y: Number(position.y),
            }
          : null),
      };
    });
    return nextLabels;
  }, {});
};
