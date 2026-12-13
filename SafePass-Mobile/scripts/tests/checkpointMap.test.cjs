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

test("labels stay the same size as zoom changes and prioritize checkpoints when crowded", async () => {
  const { layoutCheckpointLabels } = await checkpointMap;
  const labels = [{ text: "Office", x: 30, y: 20 }, { text: "Fire Exit", x: 40, y: 20 }];
  const small = layoutCheckpointLabels(labels, { width: 300, height: 200, zoom: 0.5 });
  const large = layoutCheckpointLabels(labels, { width: 300, height: 200, zoom: 3 });
  assert.deepEqual(small.map(({ label }) => label.text), ["Fire Exit"]);
  assert.equal(large.length, 2);
  assert.equal(large[0].fontSize, small[0].fontSize);
  assert.equal(large[0].labelWidth, small[0].labelWidth);
});
