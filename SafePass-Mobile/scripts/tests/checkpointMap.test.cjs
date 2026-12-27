const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../../utils/checkpointMap.js"), "utf8");
const checkpointMap = import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);

test("map coordinates preserve zero and reject missing or out-of-range points", async () => {
  const { getMapCoordinates } = await checkpointMap;
  assert.deepEqual(getMapCoordinates({ x: 0, y: "100" }), { x: 0, y: 100 });
  for (const x of [undefined, null, "", true, -1, 101]) {
    assert.equal(getMapCoordinates({ x, y: 25 }), null);
  }
});

test("map uses the recorded checkpoint and excludes estimated or unverified locations", async () => {
  const { resolveRecordedCheckpoint } = await checkpointMap;
  const rooms = [{ id: "registrar", name: "Registrar", floor: "ground" }];
  const positions = { registrar: { x: 30, y: 60 } };
  const event = { checkpointId: "registrar", office: "Old name", source: "nfc_tap" };
  assert.deepEqual(resolveRecordedCheckpoint(event, rooms, positions), {
    ...event, office: "Registrar", floor: "ground", coordinates: { x: 30, y: 60 },
  });
  assert.equal(resolveRecordedCheckpoint({ ...event, source: "system_estimate" }, rooms, positions), null);
  assert.equal(resolveRecordedCheckpoint({ office: "Registrar" }, rooms, positions), null);
  assert.equal(resolveRecordedCheckpoint({ checkpointId: "unknown", floor: "ground" }, rooms, positions), null);
});

test("a duplicated room name cannot pin a visitor to an arbitrary room", async () => {
  const { resolveRecordedCheckpoint } = await checkpointMap;
  const rooms = ["a", "b"].map((id) => ({ id, floor: "second", name: "Classroom" }));
  const location = { office: "Classroom", floor: "second", lastSeenAt: "2026-12-13T01:00:00Z" };
  assert.equal(resolveRecordedCheckpoint(location, rooms, { a: { x: 5, y: 5 }, b: { x: 10, y: 10 } }), null);
});

test("labels grow as zoom increases and prioritize checkpoints when crowded", async () => {
  const { layoutCheckpointLabels } = await checkpointMap;
  const labels = [{ text: "Office", x: 30, y: 20 }, { text: "Fire Exit", x: 42, y: 20 }];
  const small = layoutCheckpointLabels(labels, { width: 300, height: 200, zoom: 0.5 });
  const large = layoutCheckpointLabels(labels, { width: 300, height: 200, zoom: 3 });
  assert.deepEqual(small.map(({ label }) => label.text), ["Fire Exit"]);
  assert.equal(large.length, 2);
  assert.ok(large[0].fontSize > small[0].fontSize);
  assert.ok(large[0].labelWidth > small[0].labelWidth);
});

test("overlay anchors follow artwork coordinates at every zoom without changing their size", async () => {
  const { getMapZoomOffset } = await checkpointMap;
  const stage = { width: 940, height: 280 };
  const point = { x: 23, y: 67 };
  const offset = getMapZoomOffset(point, stage);
  for (const zoom of [0.5, 1, 1.75, 2.2, 3]) {
    const projectedX = stage.width * point.x / 100 + offset.x * (zoom - 1);
    const projectedY = stage.height * point.y / 100 + offset.y * (zoom - 1);
    assert.ok(Math.abs(projectedX - (stage.width / 2 + offset.x * zoom)) < 1e-9);
    assert.ok(Math.abs(projectedY - (stage.height / 2 + offset.y * zoom)) < 1e-9);
  }
});

test("zooming and moving a pinch preserve the map point under its center", async () => {
  const { getAnchoredMapPan } = await checkpointMap;
  const before = { x: 96, y: -57 };
  const after = { x: 124, y: -40 };
  const pan = { x: 20, y: 11 };
  const next = getAnchoredMapPan(1.25, 2.5, pan, before, after);
  assert.deepEqual(next, { x: -28, y: 96 });
  assert.deepEqual(getAnchoredMapPan(2.5, 1.25, next, after, before), pan);
});

// A plain mouse-wheel or two-finger scroll over the embedded map must scroll the page,
// not zoom: zooming on every wheel event trapped the page on the map. Browsers report
// trackpad pinches as wheel events with ctrlKey set, so pinch and Ctrl/Cmd + wheel zoom,
// and in full screen (where there is no page to scroll) every wheel event zooms.
test("plain scrolling over the embedded map scrolls the page instead of zooming", async () => {
  const { getWheelZoomFactor } = await checkpointMap;
  assert.equal(getWheelZoomFactor({ deltaY: 120 }, { fullscreen: false }), null);
  assert.equal(getWheelZoomFactor({ deltaY: -40, shiftKey: true }, { fullscreen: false }), null);
});

test("pinch, Ctrl/Cmd + wheel, and any wheel in full screen zoom the map smoothly", async () => {
  const { getWheelZoomFactor } = await checkpointMap;
  const pinchIn = getWheelZoomFactor({ deltaY: -10, ctrlKey: true }, { fullscreen: false });
  const cmdOut = getWheelZoomFactor({ deltaY: 100, metaKey: true }, { fullscreen: false });
  const fullscreen = getWheelZoomFactor({ deltaY: -100 }, { fullscreen: true });
  assert.ok(pinchIn > 1 && pinchIn < 1.1, `pinch in should zoom in a little, got ${pinchIn}`);
  assert.ok(cmdOut < 1, "wheel down with Cmd zooms out");
  assert.ok(fullscreen > 1, "full screen wheel up zooms in");
  assert.equal(getWheelZoomFactor({ deltaY: 0, ctrlKey: true }, { fullscreen: false }), null);
  // Line- and page-mode wheels are converted to pixels so one notch is not a jump.
  const lineNotch = getWheelZoomFactor({ deltaY: 3, deltaMode: 1, ctrlKey: true }, { pageHeight: 600 });
  const pixelNotch = getWheelZoomFactor({ deltaY: 48, ctrlKey: true }, { pageHeight: 600 });
  assert.ok(Math.abs(lineNotch - pixelNotch) < 1e-9);
});

test("a Registrar reader tap moves the pin and appends to the open Lobby timeline", async () => {
  const { resolveRecordedCheckpoint, getVisitorCheckpointTimeline } = await checkpointMap;
  const rooms = [
    { id: "ground-lobby", name: "Lobby", floor: "ground" },
    { id: "ground-registrar", name: "Registrar", floor: "ground" },
  ];
  const positions = {
    "ground-lobby": { x: 6.8, y: 40 },
    "ground-registrar": { x: 26.9, y: 46.8 },
  };
  const lobby = {
    checkpointId: "lobby", office: "Lobby", floor: "ground", action: "check_in",
    lastSeenAt: "2026-12-07T01:00:00Z",
  };
  const registrar = {
    checkpointId: "registrar_reader", office: "Registrar's Office", floor: "ground", action: "office_location_update",
    lastSeenAt: "2026-12-07T01:05:00Z", coordinates: { x: null, y: null },
  };
  assert.deepEqual(resolveRecordedCheckpoint(lobby, rooms, positions).coordinates, positions["ground-lobby"]);
  const currentLocation = resolveRecordedCheckpoint(registrar, rooms, positions);
  assert.deepEqual(currentLocation.coordinates, positions["ground-registrar"]);
  const timeline = getVisitorCheckpointTimeline(
    { assignedOffice: "Registrar", locationHistory: [lobby] },
    { currentLocation, locationHistory: [lobby, registrar] },
  );
  assert.deepEqual(timeline.map(({ label, timestamp }) => [label, timestamp]), [
    ["Checked in · Lobby", lobby.lastSeenAt],
    ["Tapped at · Registrar", registrar.lastSeenAt],
  ]);
});

test("configured reader taps move the pin across every floor and keep each timeline event", async () => {
  const { resolveRecordedCheckpoint, getVisitorCheckpointTimeline } = await checkpointMap;
  const checkpoints = [
    ["lobby", "Lobby", "ground", 6.8, 40],
    ["registrar_reader", "Registrar", "ground", 26.9, 46.8],
    ["it_room", "IT Room", "first", 47, 45],
    ["second_classroom_2", "Classroom 2", "second", 33, 42],
    ["third_classroom_2", "Classroom 2", "third", 33, 82],
    ["library", "Library", "third", 77, 70],
    ["cashier_reader", "Cashier", "ground", 15.2, 28.5],
  ];
  const visits = [];
  for (const [index, [checkpointId, office, floor, x, y]] of checkpoints.entries()) {
    const entry = {
      checkpointId, office, floor, coordinates: { x, y },
      source: "office_nfc_reader",
      action: index > 1 ? "wrong_location" : index ? "location_update" : "check_in",
      tappedAt: new Date(Date.UTC(2026, 11, 24, 1, index)).toISOString(),
    };
    visits.push(entry);
    const pin = resolveRecordedCheckpoint(entry, [], {});
    assert.deepEqual([pin.floor, pin.coordinates], [floor, { x, y }]);
    const timeline = getVisitorCheckpointTimeline(
      { locationHistory: visits.slice(0, -1) },
      { currentLocation: entry, locationHistory: visits },
    );
    assert.equal(timeline.length, visits.length);
    const action = index > 1 ? "Tapped at unassigned checkpoint" : index ? "Tapped at" : "Checked in";
    assert.equal(timeline.at(-1).label, `${action} · ${office}`);
  }
});

test("edge labels stay inside the map and clear pins and duplicate names at each zoom", async () => {
  const { layoutCheckpointLabels } = await checkpointMap;
  const labels = [
    { id: "lobby", text: "Lobby", x: 2, y: 12, emphasis: true },
    { id: "lobby", text: "Lobby", x: 35, y: 20 },
    { id: "registrar", text: "Registrar", x: 98, y: 92 },
    { id: "classroom-a", text: "Classroom", x: 28, y: 62 },
    { id: "classroom-b", text: "Classroom", x: 65, y: 62 },
  ];
  for (const zoom of [0.5, 1, 1.25, 2, 3]) {
    const width = 300;
    const height = 160;
    const marker = { x: 2, y: 12 };
    const results = layoutCheckpointLabels(labels, { width, height, zoom, markerCoordinates: [marker] });
    assert.equal(results.filter(({ label }) => label.id === "lobby").length, 1);
    for (const { box } of results) {
      assert.ok(box.left >= 0 && box.right <= width * zoom);
      assert.ok(box.top >= 0 && box.bottom <= height * zoom);
    }
    const lobby = results.find(({ label }) => label.id === "lobby");
    assert.ok(lobby.box.top >= marker.y * height * zoom / 100 + 18);
    if (zoom >= 1) assert.equal(results.filter(({ label }) => label.text === "Classroom").length, 2);
  }
});

test("architectural plans map old tap records to their new room anchors", async () => {
  const vm = require("node:vm");
  const loadMapModule = (name, imports = {}) => {
    const filename = path.join(__dirname, "../../utils", name);
    const { code } = require("@babel/core").transformSync(fs.readFileSync(filename, "utf8"), {
      filename, babelrc: false, configFile: false,
      plugins: [require("@babel/plugin-transform-modules-commonjs")],
    });
    const exports = {};
    vm.runInNewContext(code, { exports, require: (id) => imports[id] || id });
    return exports;
  };
  const plan = loadMapModule("monitoringMapConfig.js");
  const settings = loadMapModule("mapSettingsUtils.js", {
    "./monitoringMapConfig": plan,
    "./checkpointMap": await checkpointMap,
  });
  assert.equal(settings.normalizeMapSettingsPayload({
    roomPositions: { "ground-registrar": { x: 26.9, y: 46.8 } },
  }).roomPositions["ground-registrar"].x, 650 * 100 / 2048);
  const revised = settings.normalizeMapSettingsPayload({
    coordinateSpace: plan.CAMPUS_PLAN_COORDINATE_SPACE,
    roomPositions: { "ground-registrar": { x: 31, y: 51 } },
  });
  assert.equal(revised.roomPositions["ground-registrar"].x, 31);
  for (const [floor, id, office, x, y] of [
    ["ground", "main_gate", "Main Gate", 310, 513],
    ["ground", "registrar_reader", "Registrar's Office", 650, 586],
    ["mezzanine", "flight_operations", "Flight Operations", 695, 551],
    ["second", "second_classroom_2", "Classroom 2", 615, 498],
    ["third", "third_classroom_2", "Classroom 2", 884, 498],
    ["third", "library", "Library", 1435, 510],
  ]) {
    const result = settings.resolveCampusCheckpoint({
      floor, checkpointId: id, office, coordinates: { x: 5, y: 6 }, source: "nfc_tap",
    });
    assert.equal(result.checkpointId, id);
    assert.equal(Math.round(result.coordinates.x * 2048 / 100), x);
    assert.equal(Math.round(result.coordinates.y * 1152 / 100), y);
  }
  const backend = fs.readFileSync(path.join(__dirname, "../../backend/server.js"), "utf8");
  const defaults = backend.match(/const CHECKPOINT_LOCATIONS = (\{[\s\S]*?\n\});/)[1];
  for (const [checkpointId, location] of Object.entries(vm.runInNewContext(`(${defaults})`))) {
    if (location.office === "Clinic") continue; // The supplied sheets do not identify a clinic.
    assert.ok(settings.resolveCampusCheckpoint({ ...location, checkpointId }), checkpointId);
  }
  assert.equal(settings.resolveCampusCheckpoint({
    floor: "ground", checkpointId: "clinic_reader", office: "Clinic", coordinates: { x: 78.6, y: 32.5 },
  }), null);
});
