import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafePassTheme } from "../../theme/ThemeProvider";
import { radii, spacing, statusColors, type } from "../../theme/tokens";

export function Button({ label, onPress, variant = "primary", disabled = false, selected }) {
  const { colors, customFonts } = useSafePassTheme();
  const backgroundColor = variant === "action" ? colors.beacon : variant === "secondary" ? colors.surface : colors.runway;
  const color = variant === "action" ? colors.night : variant === "secondary" ? colors.ink : colors.onNight;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor, borderColor: variant === "secondary" ? colors.line : backgroundColor },
        (pressed || disabled) && styles.dimmed,
      ]}
    >
      <Text style={{ color, fontSize: type.body, fontFamily: customFonts ? "AtkinsonBold" : undefined }}>{label}</Text>
    </Pressable>
  );
}

export function StatusPill({ label, tone = "info" }) {
  const { customFonts } = useSafePassTheme();
  const palette = statusColors[tone] || statusColors.info;
  return (
    <View style={[styles.pill, { backgroundColor: palette.surface }]}>
      <Text style={{ color: palette.ink, fontSize: type.detail, fontFamily: customFonts ? "AtkinsonBold" : undefined }}>{label}</Text>
    </View>
  );
}

export function RecordTime({ children, style }) {
  const { customFonts } = useSafePassTheme();
  return (
    <Text style={[style, { fontVariant: ["tabular-nums"] }, customFonts && { fontFamily: "BarlowSemibold" }]}>
      {children}
    </Text>
  );
}

export function ScreenHeader({ title, subtitle, action }) {
  const { colors, customFonts } = useSafePassTheme();
  return (
    <View style={[styles.header, { backgroundColor: colors.night }]}>
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={{ color: colors.onNight, fontSize: type.heading, fontFamily: customFonts ? "AtkinsonBold" : undefined }}>{title}</Text>
        {subtitle ? <Text style={{ color: colors.onNightMuted, fontSize: type.body, fontFamily: customFonts ? "AtkinsonRegular" : undefined }}>{subtitle}</Text> : null}
      </View>
      {action}
    </View>
  );
}

export function ListRow({ title, detail, action }) {
  const { colors, customFonts } = useSafePassTheme();
  return (
    <View style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.lineSoft }]}>
      <View style={styles.copy}>
        <Text style={{ color: colors.ink, fontSize: type.body, fontFamily: customFonts ? "AtkinsonBold" : undefined }}>{title}</Text>
        {detail ? <Text style={{ color: colors.muted, fontSize: type.detail, fontFamily: customFonts ? "AtkinsonRegular" : undefined }}>{detail}</Text> : null}
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: "center", justifyContent: "center", minHeight: 44, padding: spacing.md, borderRadius: radii.small, borderWidth: 1 },
  dimmed: { opacity: 0.65 },
  pill: { alignSelf: "flex-start", paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.pill },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.xl },
  copy: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, borderBottomWidth: 1 },
});
