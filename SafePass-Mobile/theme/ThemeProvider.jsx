import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFonts } from "expo-font";
import {
  AtkinsonHyperlegible_400Regular,
  AtkinsonHyperlegible_700Bold,
} from "@expo-google-fonts/atkinson-hyperlegible";
import {
  BarlowCondensed_500Medium,
  BarlowCondensed_600SemiBold,
  BarlowCondensed_700Bold,
} from "@expo-google-fonts/barlow-condensed";
import { palettes } from "./tokens";
import { readAppearancePreference, resolveAppearance } from "./appearance";

const PREFERENCE_KEY = "safepass:appearance";
const LEGACY_KEY = "darkModeEnabled";

const bundledFonts = {
  AtkinsonRegular: AtkinsonHyperlegible_400Regular,
  AtkinsonBold: AtkinsonHyperlegible_700Bold,
  BarlowMedium: BarlowCondensed_500Medium,
  BarlowSemibold: BarlowCondensed_600SemiBold,
  BarlowBold: BarlowCondensed_700Bold,
};

const ThemeContext = createContext(null);

export const useSafePassTheme = () => useContext(ThemeContext);

/**
 * Give one part of a screen a fixed light or dark palette. For screens that still
 * manage their own light/dark mode (the visitor dashboard), so shared components
 * placed in them match the screen around them.
 */
export function ThemeScope({ scheme, children }) {
  const parent = useContext(ThemeContext);
  if (!parent || !palettes[scheme]) return children;
  return (
    <ThemeContext.Provider value={{ ...parent, colors: palettes[scheme], scheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export default function ThemeProvider({ children }) {
  const systemScheme = useColorScheme();
  const [preference, setPreference] = useState("system");
  const [appearanceReady, setAppearanceReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts(bundledFonts);
  const [fontDeadlinePassed, setFontDeadlinePassed] = useState(false);
  const loggedFontFailure = useRef(false);
  const resolvedScheme = resolveAppearance(preference, systemScheme);

  useEffect(() => {
    let active = true;
    const loadPreference = async () => {
      try {
        const stored = await AsyncStorage.multiGet([PREFERENCE_KEY, LEGACY_KEY]);
        const values = Object.fromEntries(stored);
        if (!active) return;
        setPreference(readAppearancePreference(values[PREFERENCE_KEY], values[LEGACY_KEY]));
      } catch (error) {
        console.warn("SafePass could not load the appearance preference.", error);
      } finally {
        if (active) setAppearanceReady(true);
      }
    };
    void loadPreference();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) return undefined;
    const timer = setTimeout(() => setFontDeadlinePassed(true), 3000);
    return () => clearTimeout(timer);
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    if ((fontError || fontDeadlinePassed) && !loggedFontFailure.current) {
      loggedFontFailure.current = true;
      console.warn("SafePass is using system fonts.", fontError || "Font load timed out.");
    }
  }, [fontError, fontDeadlinePassed]);

  const changeAppearance = async (nextPreference) => {
    const nextScheme = resolveAppearance(nextPreference, systemScheme);
    await AsyncStorage.multiSet([
      [PREFERENCE_KEY, nextPreference],
      [LEGACY_KEY, String(nextScheme === "dark")],
    ]);
    setPreference(nextPreference);
  };

  return (
    <ThemeContext.Provider value={{
      colors: palettes[resolvedScheme],
      scheme: resolvedScheme,
      preference,
      appearanceReady,
      changeAppearance,
      customFonts: fontsLoaded && !fontError && !fontDeadlinePassed,
    }}>
      {children}
    </ThemeContext.Provider>
  );
}
