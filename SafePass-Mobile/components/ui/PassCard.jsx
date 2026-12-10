import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafePassTheme } from "../../theme/ThemeProvider";
import { radii, spacing, type } from "../../theme/tokens";
import { StatusPill } from "./Primitives";

export default function PassCard({ title, status, tone, destination, date, time, floor, name, passId, tapHint, children }) {
  const { colors, customFonts } = useSafePassTheme();
  const bodyText = { color: colors.onNight, fontFamily: customFonts ? "AtkinsonRegular" : undefined };
  const metaText = { ...bodyText, color: colors.onNightMuted, fontSize: type.detail };
  const tabularText = { ...bodyText, fontFamily: customFonts ? "BarlowSemibold" : undefined, fontVariant: ["tabular-nums"] };
  const details = [["Date", date], ["Time", time], ["Floor", floor]].filter(([, value]) => value != null && value !== "");

  return (
    <View style={[styles.pass, { backgroundColor: colors.night }]}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[bodyText, styles.title]}>{title}</Text>
        {status ? <StatusPill label={status} tone={tone} /> : null}
      </View>
      {destination ? <View>
        <Text style={metaText}>From Main gate → To</Text>
        <Text style={[tabularText, { color: colors.beacon, fontSize: type.destination }]}>{destination}</Text>
      </View> : null}
      {details.length > 0 ? <View style={styles.details}>
        {details.map(([label, value]) => (
          <View key={label} style={styles.detail}>
            <Text style={metaText}>{label}</Text>
            <Text style={[tabularText, styles.value]}>{value}</Text>
          </View>
        ))}
      </View> : null}
      <View style={[styles.tear, { borderColor: colors.onNightMuted }]}>
        <View style={[styles.notch, styles.leftNotch, { backgroundColor: colors.paper }]} />
        <View style={[styles.notch, styles.rightNotch, { backgroundColor: colors.paper }]} />
      </View>
      <Text style={[bodyText, styles.title]}>{name}</Text>
      {passId ? <Text style={[tabularText, styles.passId]}>{passId}</Text> : null}
      {tapHint ? <View style={styles.hint}>
        <Ionicons name="radio-outline" size={18} color={colors.onNightMuted} />
        <Text style={[metaText, styles.hintText]}>{tapHint}</Text>
      </View> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  pass: { borderRadius: radii.large, padding: spacing.xl, gap: spacing.md, overflow: "hidden" },
  header: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: spacing.sm },
  title: { fontSize: type.section },
  details: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg },
  detail: { flexGrow: 1 },
  value: { fontSize: type.lead },
  tear: { borderTopWidth: 1, borderStyle: "dashed" },
  notch: { position: "absolute", top: -8, width: 16, height: 16, borderRadius: radii.pill },
  leftNotch: { left: -28 },
  rightNotch: { right: -28 },
  passId: { fontSize: type.section, letterSpacing: 1 },
  hint: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  hintText: { flex: 1 },
});
