import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button, StatusPill } from "../ui/Primitives";
import { useSafePassTheme } from "../../theme/ThemeProvider";
import { radii, spacing, type } from "../../theme/tokens";

export default function NextArrivalPanel({ arrival, onScan, onCheckInByName }) {
  const { colors, customFonts } = useSafePassTheme();
  const text = { color: colors.ink, fontFamily: customFonts ? "AtkinsonRegular" : undefined };
  return (
    <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Text accessibilityRole="header" style={[text, styles.heading]}>Next arrival</Text>
      {arrival ? (
        <>
          <View style={styles.details}>
            <Text style={{
              color: colors.ink,
              fontSize: type.arrival,
              fontFamily: customFonts ? "BarlowSemibold" : undefined,
              fontVariant: ["tabular-nums"],
            }}>{arrival.time}</Text>
            <StatusPill label="Approved" tone="success" />
          </View>
          <Text style={[text, styles.name]}>{arrival.name}</Text>
          {arrival.office ? <Text style={text}>{arrival.office}</Text> : null}
          {arrival.idType ? <Text style={[text, { color: colors.muted }]}>{arrival.idType}</Text> : null}
        </>
      ) : <Text style={[text, { color: colors.muted }]}>No visitors ready for check-in.</Text>}
      <View style={styles.actions}>
        <Button label="Scan pass" variant="action" onPress={onScan} />
        {arrival ? <Button label="Check in by name" variant="secondary" onPress={onCheckInByName} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: radii.large, padding: spacing.lg, gap: spacing.sm },
  heading: { fontSize: type.section, fontWeight: "700" },
  details: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.md },
  name: { fontSize: type.lead },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.sm },
});
