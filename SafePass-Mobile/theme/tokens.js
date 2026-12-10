export const colors = {
  night: "#041E42",
  runway: "#0A3D91",
  beacon: "#FFD400",
  paper: "#F4F8FC",
  surface: "#FFFFFF",
  ink: "#0F172A",
  muted: "#475569",
  line: "#DCE5F1",
  lineSoft: "#E8EEF6",
  onNight: "#FFFFFF",
  onNightMuted: "#B7C9E6",
  darkSurface: "#0B2A55",
};

export const statusColors = {
  success: { ink: "#065F46", surface: "#D1FAE5" },
  warning: { ink: "#92400E", surface: "#FEF3C7" },
  danger: { ink: "#B91C1C", surface: "#FFFFFF", border: "#F3C1C1" },
  info: { ink: colors.runway, surface: "#E6EEFA" },
};

export const palettes = {
  light: colors,
  dark: {
    ...colors,
    paper: colors.night,
    surface: colors.darkSurface,
    ink: colors.surface,
    muted: colors.onNightMuted,
    line: colors.onNightMuted,
    lineSoft: colors.darkSurface,
  },
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };
export const radii = { small: 10, medium: 14, large: 20, pill: 999 };
export const type = { caption: 12, detail: 13, body: 15, lead: 17, section: 19, title: 26, heading: 30, destination: 40, arrival: 52 };

export const brandColors = {
  navy: colors.night,
  blue: colors.runway,
  sky: "#1C6DD0",
  gold: colors.beacon,
  background: colors.paper,
  surface: colors.surface,
  surfaceSoft: "#F8FBFE",
  blueSoft: "#EEF5FF",
  blueBorder: "#B7D5F6",
  text: colors.ink,
  textMuted: "#64748B",
  border: "#E6EDF7",
  success: "#10B981",
  warning: "#F59E0B",
  danger: "#EF4444",
};

export const sapphireGradient = [
  brandColors.navy,
  brandColors.blue,
  brandColors.sky,
];
