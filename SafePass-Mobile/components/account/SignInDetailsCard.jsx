// Sign-in details: shows the email, mobile number and account ID used to sign in, and
// lets the user add, verify or change the email / mobile with a code sent to the new
// value. Shared by the Profile screen and the visitor Account tab (web and phone).
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from "react-native";
import { Button, StatusPill } from "../ui/Primitives";
import { useSafePassTheme } from "../../theme/ThemeProvider";
import { radii, spacing, statusColors, type } from "../../theme/tokens";
import ApiService from "../../utils/ApiService";

const CHANNEL_COPY = {
  email: {
    label: "Email",
    inputLabel: "Email address",
    placeholder: "you@example.com",
    keyboardType: "email-address",
    autoComplete: "email",
  },
  verificationEmail: {
    label: "Verification email",
    inputLabel: "Email for verification codes",
    placeholder: "you@example.com",
    keyboardType: "email-address",
    autoComplete: "email",
  },
  phone: {
    label: "Mobile number",
    inputLabel: "Mobile number",
    placeholder: "09171234567",
    keyboardType: "phone-pad",
    autoComplete: "tel",
  },
};

const emptyForm = { step: "enter", value: "", password: "", code: "", destination: "", resendAt: 0 };

export default function SignInDetailsCard({ onChanged }) {
  const { colors, customFonts } = useSafePassTheme();
  const bold = customFonts ? { fontFamily: "AtkinsonBold" } : { fontWeight: "700" };
  const regular = customFonts ? { fontFamily: "AtkinsonRegular" } : null;

  const [details, setDetails] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [channel, setChannel] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState({ field: "", message: "" });
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    setLoadError("");
    try {
      setDetails(await ApiService.getSignInDetails());
    } catch (loadFailure) {
      setLoadError(loadFailure?.message || "Couldn't load your sign-in details.");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Tick only while a resend countdown is showing.
  useEffect(() => {
    if (!form.resendAt || form.resendAt <= Date.now()) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [form.resendAt]);

  const startChange = (nextChannel) => {
    setChannel(nextChannel);
    // "Verify" starts from the current value; "Change" and "Add" start empty for email.
    const current = details?.[nextChannel];
    const currentVerified = nextChannel === "verificationEmail" ? Boolean(current) : details?.[`${nextChannel}Verified`];
    setForm({ ...emptyForm, value: current && !currentVerified ? current : nextChannel === "phone" ? current || "" : "" });
    setError({ field: "", message: "" });
    setNotice("");
  };

  const cancel = () => {
    setChannel(null);
    setForm(emptyForm);
    setError({ field: "", message: "" });
  };

  const sendCode = async () => {
    setBusy(true);
    setError({ field: "", message: "" });
    try {
      const response = await ApiService.requestSignInDetailChange(channel, form.value, form.password);
      setForm((current) => ({
        ...current,
        step: "code",
        code: "",
        password: "",
        destination: response?.destination || "",
        resendAt: Date.now() + (response?.resendAfterSeconds || 60) * 1000,
      }));
      setNow(Date.now());
    } catch (sendFailure) {
      setError({ field: sendFailure?.data?.field || "", message: sendFailure?.message || "Couldn't send the code." });
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError({ field: "", message: "" });
    try {
      const response = await ApiService.verifySignInDetailChange(channel, form.code);
      setDetails(response?.details || details);
      setNotice(response?.message || "Saved.");
      setChannel(null);
      setForm(emptyForm);
      if (typeof onChanged === "function") onChanged(response?.details);
    } catch (verifyFailure) {
      setError({ field: verifyFailure?.data?.field || "code", message: verifyFailure?.message || "Couldn't verify the code." });
    } finally {
      setBusy(false);
    }
  };

  const fieldStyle = (hasError) => [
    styles.input,
    regular,
    { color: colors.ink, backgroundColor: colors.surface, borderColor: hasError ? statusColors.danger.ink : colors.line },
  ];

  const renderFieldError = (field) =>
    error.message && error.field === field ? (
      <Text accessibilityLiveRegion="polite" style={[styles.error, regular]}>{error.message}</Text>
    ) : null;

  const renderRow = (rowChannel) => {
    const value = details?.[rowChannel];
    const verified = rowChannel === "verificationEmail" ? Boolean(value) : details?.[`${rowChannel}Verified`];
    const actionLabel = !value ? "Add" : verified ? "Change" : "Verify";
    return (
      <View key={rowChannel} style={[styles.row, { borderBottomColor: colors.lineSoft }]}>
        <View style={styles.rowCopy}>
          <Text style={[styles.rowLabel, regular, { color: colors.muted }]}>{CHANNEL_COPY[rowChannel].label}</Text>
          <Text style={[styles.rowValue, bold, { color: colors.ink }]} numberOfLines={1}>
            {value || "Not added"}
          </Text>
          {value ? <StatusPill label={verified ? "Verified" : "Not verified"} tone={verified ? "success" : "warning"} /> : null}
        </View>
        {channel !== rowChannel ? (
          <Button label={actionLabel} variant="secondary" onPress={() => startChange(rowChannel)} />
        ) : null}
      </View>
    );
  };

  const secondsLeft = Math.max(0, Math.ceil((form.resendAt - now) / 1000));
  const copy = channel ? CHANNEL_COPY[channel] : null;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Text accessibilityRole="header" style={[styles.title, bold, { color: colors.ink }]}>Sign-in details</Text>
      <Text style={[styles.subtitle, regular, { color: colors.muted }]}>
        Sign in with your verified email, verified mobile number, or account ID.
      </Text>

      {!details && !loadError ? <ActivityIndicator color={colors.runway} style={styles.loading} /> : null}
      {loadError ? (
        <View style={styles.formBlock}>
          <Text style={[styles.error, regular]}>{loadError}</Text>
          <Button label="Try again" variant="secondary" onPress={load} />
        </View>
      ) : null}

      {details ? (
        <>
          {!details.emailVerified && !details.phoneVerified ? (
            <Text style={[styles.nudge, regular, { color: colors.ink, backgroundColor: colors.paper }]}>
              Add a verified email or mobile number so you can sign in with it instead of your account ID.
            </Text>
          ) : null}
          {renderRow("email")}
          {renderRow("phone")}
          {renderRow("verificationEmail")}
          <Text style={[styles.rowLabel, regular, { color: colors.muted }]}>
            Receive sign-in codes at a separate verified address.
          </Text>
          <View style={[styles.row, { borderBottomColor: colors.lineSoft }]}>
            <View style={styles.rowCopy}>
              <Text style={[styles.rowLabel, regular, { color: colors.muted }]}>Account ID</Text>
              <Text style={[styles.rowValue, bold, { color: colors.ink }]}>{details.accountId || "None"}</Text>
              <Text style={[styles.rowLabel, regular, { color: colors.muted }]}>Still works for signing in.</Text>
            </View>
          </View>
        </>
      ) : null}

      {notice ? (
        <Text accessibilityLiveRegion="polite" style={[styles.notice, regular]}>{notice}</Text>
      ) : null}

      {channel && form.step === "enter" ? (
        <View style={styles.formBlock}>
          <Text nativeID={`signin-${channel}-label`} style={[styles.fieldLabel, bold, { color: colors.ink }]}>{copy.inputLabel}</Text>
          <TextInput
            accessibilityLabel={copy.inputLabel}
            accessibilityLabelledBy={`signin-${channel}-label`}
            value={form.value}
            onChangeText={(value) => setForm((current) => ({ ...current, value }))}
            placeholder={copy.placeholder}
            placeholderTextColor={colors.muted}
            keyboardType={copy.keyboardType}
            autoComplete={copy.autoComplete}
            autoCapitalize="none"
            autoCorrect={false}
            style={fieldStyle(error.field === "value")}
          />
          {renderFieldError("value")}

          <Text nativeID="signin-password-label" style={[styles.fieldLabel, bold, { color: colors.ink }]}>Current password</Text>
          <TextInput
            accessibilityLabel="Current password"
            accessibilityLabelledBy="signin-password-label"
            value={form.password}
            onChangeText={(password) => setForm((current) => ({ ...current, password }))}
            secureTextEntry
            autoComplete="current-password"
            style={fieldStyle(error.field === "currentPassword")}
          />
          {renderFieldError("currentPassword")}
          {error.message && !["value", "currentPassword"].includes(error.field) ? (
            <Text accessibilityLiveRegion="polite" style={[styles.error, regular]}>{error.message}</Text>
          ) : null}

          <View style={styles.actions}>
            <Button label={busy ? "Sending…" : "Send code"} onPress={sendCode} disabled={busy || !form.value.trim() || !form.password} />
            <Button label="Cancel" variant="secondary" onPress={cancel} disabled={busy} />
          </View>
        </View>
      ) : null}

      {channel && form.step === "code" ? (
        <View style={styles.formBlock}>
          <Text style={[styles.subtitle, regular, { color: colors.ink }]}>
            {channel === "verificationEmail"
              ? `We sent a setup code to ${form.destination}. Enter it here within 10 minutes to save this address.`
              : `We sent a 6-digit code to ${form.destination}. It expires in 10 minutes.`}
          </Text>
          <Text nativeID="signin-code-label" style={[styles.fieldLabel, bold, { color: colors.ink }]}>Code</Text>
          <TextInput
            accessibilityLabel="Six-digit code"
            accessibilityLabelledBy="signin-code-label"
            value={form.code}
            onChangeText={(code) => setForm((current) => ({ ...current, code: code.replace(/\D/g, "").slice(0, 6) }))}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            maxLength={6}
            style={fieldStyle(Boolean(error.message))}
          />
          {error.message ? <Text accessibilityLiveRegion="polite" style={[styles.error, regular]}>{error.message}</Text> : null}
          <View style={styles.actions}>
            <Button label={busy ? "Checking…" : "Verify and save"} onPress={verify} disabled={busy || form.code.length !== 6} />
            <Button
              label={secondsLeft > 0 ? `Send a new code in ${secondsLeft}s` : "Send a new code"}
              variant="secondary"
              onPress={() => setForm((current) => ({ ...current, step: "enter", code: "" }))}
              disabled={busy || secondsLeft > 0}
            />
            <Button label="Cancel" variant="secondary" onPress={cancel} disabled={busy} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radii.medium, padding: spacing.lg, gap: spacing.sm },
  title: { fontSize: type.lead },
  subtitle: { fontSize: type.detail, lineHeight: 18 },
  loading: { marginVertical: spacing.md },
  nudge: { fontSize: type.detail, lineHeight: 18, padding: spacing.md, borderRadius: radii.small },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 1, flexWrap: "wrap" },
  rowCopy: { flex: 1, minWidth: 180, gap: spacing.xs },
  rowLabel: { fontSize: type.caption },
  rowValue: { fontSize: type.body },
  formBlock: { gap: spacing.sm, paddingTop: spacing.sm },
  fieldLabel: { fontSize: type.detail },
  input: { minHeight: 44, borderWidth: 1, borderRadius: radii.small, paddingHorizontal: spacing.md, fontSize: type.body },
  // Messages sit on the status tokens' light backgrounds so they read in light and dark mode.
  error: {
    color: statusColors.danger.ink,
    backgroundColor: statusColors.danger.surface,
    borderColor: statusColors.danger.border,
    borderWidth: 1,
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: type.detail,
  },
  notice: {
    color: statusColors.success.ink,
    backgroundColor: statusColors.success.surface,
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: type.detail,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, paddingTop: spacing.xs },
});
