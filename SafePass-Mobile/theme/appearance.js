export const appearanceOptions = ["system", "light", "dark"];

export const readAppearancePreference = (saved, legacyValue) =>
  appearanceOptions.includes(saved) ? saved : legacyValue === "true" ? "dark" : "system";

export const resolveAppearance = (preference, systemScheme) =>
  preference === "system" ? systemScheme || "light" : preference;
