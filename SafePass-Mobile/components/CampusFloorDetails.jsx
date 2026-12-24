import React from "react";
import { StyleSheet, View } from "react-native";

// Positions use the original 940 × 280 artwork. Furniture is illustrative.
const BLUEPRINT_WIDTH = 940;
const BLUEPRINT_HEIGHT = 280;

const classroom = (x, y) => [
  [x, y, 24, 5, "counter"],
  ...[0, 1, 2].flatMap((column) =>
    [0, 1].flatMap((row) => {
      const deskX = x + 2 + column * 15;
      const deskY = y + 12 + row * 10;
      return [[deskX, deskY, 9, 5, "desk"], [deskX + 3, deskY + 6, 4, 3, "chair"]];
    }),
  ),
];

const details = {
  ground: [
    [48, 69, 40, 8, "counter"], [81, 77, 7, 10, "counter"],
    [58, 81, 7, 6, "chair"], [53, 141, 12, 7, "seat"],
    [67, 141, 12, 7, "seat"], [81, 141, 12, 7, "seat"],
    [65, 129, 13, 6, "table"],
    [118, 71, 39, 8, "counter"], [184, 143, 28, 6, "desk"],
    [231, 143, 16, 6, "desk"], [236, 136, 6, 5, "chair"],
    [253, 142, 12, 7, "counter"],
    [282, 143, 46, 6, "storage"], [837, 119, 51, 7, "counter"],
  ],
  first: [
    [43, 83, 45, 26, "table"], [49, 75, 32, 5, "seat"], [49, 113, 32, 5, "seat"],
    [132, 128, 40, 8, "desk"], [208, 128, 51, 8, "desk"],
    [313, 128, 48, 8, "desk"], [405, 128, 54, 8, "desk"],
    [529, 127, 81, 8, "table"], [683, 124, 55, 8, "desk"],
  ],
  second: [
    ...[275, 402, 529].flatMap((x) => classroom(x, 88)),
    ...[278, 405, 532, 660].flatMap((x) => classroom(x, 211)),
    [657, 95, 71, 7, "counter"], [680, 124, 62, 8, "table"],
    [143, 124, 68, 7, "storage"], [143, 240, 79, 7, "table"],
    [784, 45, 65, 8, "counter"],
  ],
  third: [
    ...[285, 410, 530, 650].flatMap((x) => classroom(x, 100)),
    ...classroom(291, 232),
    [160, 58, 82, 8, "counter"], [164, 170, 57, 12, "table"],
    [539, 213, 106, 7, "storage"], [539, 255, 106, 7, "storage"],
    [558, 230, 22, 10, "table"], [563, 224, 5, 4, "chair"],
    [570, 242, 5, 4, "chair"], [604, 230, 22, 10, "table"],
    [609, 224, 5, 4, "chair"], [616, 242, 5, 4, "chair"],
    [678, 213, 46, 7, "seat"], [756, 55, 89, 8, "seat"],
  ],
};

export default function CampusFloorDetails({ floor }) {
  const fixtures = details[floor === "mezzanine" ? "first" : floor] || [];
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      {fixtures.map(([x, y, width, height, kind]) => (
        <View
          key={`${x}-${y}`}
          style={[
            styles.fixture,
            styles[kind],
            {
              left: `${x / BLUEPRINT_WIDTH * 100}%`,
              top: `${y / BLUEPRINT_HEIGHT * 100}%`,
              width: `${width / BLUEPRINT_WIDTH * 100}%`,
              height: `${height / BLUEPRINT_HEIGHT * 100}%`,
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fixture: {
    position: "absolute",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(42, 55, 57, 0.44)",
    borderBottomColor: "rgba(42, 55, 57, 0.65)",
    borderRadius: 1,
  },
  counter: { backgroundColor: "rgba(120, 95, 70, 0.36)" },
  chair: { borderRadius: 2, backgroundColor: "rgba(63, 106, 103, 0.43)" },
  desk: { backgroundColor: "rgba(124, 96, 64, 0.29)" },
  table: { backgroundColor: "rgba(122, 103, 82, 0.31)" },
  seat: { backgroundColor: "rgba(63, 106, 103, 0.35)" },
  storage: { backgroundColor: "rgba(67, 87, 100, 0.34)" },
});
