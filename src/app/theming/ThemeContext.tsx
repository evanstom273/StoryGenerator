import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { themes, type ThemeDefinition, type ThemeKey, type AccentThemeKey, isAccentThemeKey } from "./themes";
import { googleFontsHref, isSkinKey, resolveEffectiveSkin, skins, type SkinDefinition, type SkinKey } from "./skins";

const STORAGE_KEY = "story-engine:theme";
const CUSTOM_ACCENT_KEY = "story-engine:theme:customAccent";
const SKIN_KEY = "story-engine:skin";
const SKIN_ACCENT_KEY = "story-engine:skin:accent";

/** "skin": skins use their own accent. "theme": they take your accent theme. */
export type SkinAccentMode = "skin" | "theme";

export type StoryThemeOverride = {
  themeKey: AccentThemeKey;
  customAccent?: string;
};

type ThemeContextValue = {
  themeKey: ThemeKey;
  theme: ThemeDefinition & {
    accentSecondary: string;
    accentSoft: string;
    accentHover: string;
    accentMuted: string;
    accentBorder: string;
    accentGlow: string;
    accentSurface: string;
    accentGradientStart: string;
    accentGradientEnd: string;
  };
  customAccent: string;
  setThemeKey: (next: ThemeKey) => void;
  setCustomAccent: (next: string) => boolean;
  storyThemeOverride: StoryThemeOverride | null;
  setStoryThemeOverride: (override: StoryThemeOverride | null) => void;
  effectiveThemeKey: ThemeKey;
  /** The app-wide skin chosen in Settings. */
  skinKey: SkinKey;
  setSkinKey: (next: SkinKey) => void;
  /** A story's own skin, set while that story is open. */
  storySkinOverride: SkinKey | null;
  setStorySkinOverride: (next: SkinKey | null) => void;
  effectiveSkinKey: SkinKey;
  skin: SkinDefinition;
  skinAccentMode: SkinAccentMode;
  setSkinAccentMode: (next: SkinAccentMode) => void;
  /** True when the accent theme (app or story) is what's colouring the current skin. */
  usingThemeAccentOnSkin: boolean;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function clampByte(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function isValidHexColor(hex: string) {
  return /^#?[0-9a-fA-F]{6}$/.test(hex.trim());
}

export function getAccentContrastHint(accentHex: string): "good" | "fair" | "poor" {
  const accentRgb = hexToRgbTriplet(accentHex);
  if (!accentRgb) {
    return "poor";
  }

  const accentLum = relativeLuminance(accentRgb);
  const onWhite = contrastRatio(accentLum, 1);
  const onDark = contrastRatio(accentLum, relativeLuminance({ r: 10, g: 10, b: 10 }));
  const minRatio = Math.min(onWhite, onDark);

  if (minRatio >= 4.5) {
    return "good";
  }
  if (minRatio >= 3) {
    return "fair";
  }
  return "poor";
}

function resolveEffectiveTheme(
  globalThemeKey: ThemeKey,
  globalCustomAccent: string,
  storyOverride: StoryThemeOverride | null,
) {
  if (!storyOverride || !isAccentThemeKey(storyOverride.themeKey)) {
    return {
      themeKey: globalThemeKey,
      customAccent: globalCustomAccent,
    };
  }

  if (storyOverride.themeKey === "custom") {
    return {
      themeKey: "custom" as ThemeKey,
      customAccent: storyOverride.customAccent?.trim() || globalCustomAccent,
    };
  }

  return {
    themeKey: storyOverride.themeKey,
    customAccent: globalCustomAccent,
  };
}

function normalizeHexColor(hex: string) {
  const trimmed = hex.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  return withHash.toUpperCase();
}

function hexToRgbTriplet(hex: string) {
  if (!isValidHexColor(hex)) {
    return null;
  }
  const normalized = normalizeHexColor(hex).replace(/^#/, "");
  const value = Number.parseInt(normalized, 16);
  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255,
  };
}

function mixRgb(left: { r: number; g: number; b: number }, right: { r: number; g: number; b: number }, ratioRight: number) {
  const t = Math.max(0, Math.min(1, ratioRight));
  return {
    r: clampByte(left.r * (1 - t) + right.r * t),
    g: clampByte(left.g * (1 - t) + right.g * t),
    b: clampByte(left.b * (1 - t) + right.b * t),
  };
}

function toCssRgbTriplet(value: { r: number; g: number; b: number }) {
  return `${value.r} ${value.g} ${value.b}`;
}

function toCssRgba(value: { r: number; g: number; b: number }, alpha: number) {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${value.r}, ${value.g}, ${value.b}, ${a})`;
}

function srgbToLinear(channel: number) {
  const v = channel / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function relativeLuminance(rgb: { r: number; g: number; b: number }) {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: number, b: number) {
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

function getContrastingTextRgb(accentRgb: { r: number; g: number; b: number }) {
  const lum = relativeLuminance(accentRgb);
  const whiteLum = 1;
  const blackLum = 0;
  const whiteRatio = contrastRatio(lum, whiteLum);
  const blackRatio = contrastRatio(lum, blackLum);
  return blackRatio >= whiteRatio ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
}

function deriveAccentVariants(accentRgb: { r: number; g: number; b: number }, tone: "dark" | "light" = "dark") {
  // Softer accents are lighter on dark backgrounds; on paper they need to go darker.
  const towards = tone === "light" ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  const accentSecondary = mixRgb(accentRgb, towards, tone === "light" ? 0.12 : 0.32);
  const accentSoft = mixRgb(accentRgb, towards, tone === "light" ? 0.22 : 0.62);
  const accentHover = mixRgb(accentRgb, towards, 0.18);

  return {
    accentSecondary,
    accentSoft,
    accentHover,
    accentMuted: toCssRgba(accentRgb, 0.15),
    accentBorder: toCssRgba(accentRgb, 0.35),
    accentGlow: toCssRgba(accentRgb, 0.4),
    accentSurface: toCssRgba(accentRgb, 0.08),
    accentGradientStart: toCssRgba(accentRgb, 0.22),
    accentGradientEnd: toCssRgba(accentRgb, 0.05),
  };
}

function migrateThemeKey(value: string | null): ThemeKey {
  if (!value) {
    return "amethyst";
  }

  if (value === "purple") {
    return "amethyst";
  }

  if (value === "gold") {
    return "copper";
  }

  if (value in themes) {
    return value as ThemeKey;
  }

  return "amethyst";
}

function readStoredCustomAccent() {
  try {
    const stored = localStorage.getItem(CUSTOM_ACCENT_KEY);
    if (!stored) {
      return null;
    }
    if (!isValidHexColor(stored)) {
      return null;
    }
    return normalizeHexColor(stored);
  } catch {
    return null;
  }
}

/**
 * Nudges an accent towards the skin's text colour until it reads against the
 * skin's background, so Topaz on Manuscript paper or Crimson on Starship navy
 * stay legible. Accents that already read are returned unchanged.
 */
export function readableAccentOn(accentHex: string, bgHex: string, tone: "dark" | "light", minRatio = 3.6) {
  const accent = hexToRgbTriplet(accentHex);
  const bg = hexToRgbTriplet(bgHex);
  if (!accent || !bg) return accentHex;
  const towards = tone === "light" ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  const bgLum = relativeLuminance(bg);
  let current = accent;
  for (let step = 0; step < 12 && contrastRatio(relativeLuminance(current), bgLum) < minRatio; step += 1) {
    current = mixRgb(current, towards, 0.12);
  }
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  return `#${hex(current.r)}${hex(current.g)}${hex(current.b)}`.toUpperCase();
}

/**
 * The accent in effect. A skin uses its own accent unless the person chose to
 * bring their accent theme along (or the story picked an accent), in which
 * case the theme's accent is used, made readable on the skin.
 */
export function resolveAccentHex(params: { themeKey: ThemeKey; customAccent: string; skinKey?: SkinKey; useThemeAccent?: boolean }) {
  const skin = params.skinKey ? skins[params.skinKey] : undefined;
  const themeAccent = params.themeKey === "custom" ? params.customAccent : themes[params.themeKey].accent;
  if (!skin?.palette) return themeAccent;
  if (!params.useThemeAccent) return skin.palette.accent;
  return readableAccentOn(themeAccent, skin.palette.bg, skin.tone);
}

export function buildThemeCssVariables(params: { themeKey: ThemeKey; customAccent: string; skinKey?: SkinKey; useThemeAccent?: boolean }) {
  const skinPalette = params.skinKey ? skins[params.skinKey]?.palette : undefined;
  const base = skinPalette ?? themes[params.themeKey];
  const accent = resolveAccentHex(params);

  const accentRgb = hexToRgbTriplet(accent) ?? { r: 124, g: 58, b: 237 };
  const accentForegroundRgb = getContrastingTextRgb(accentRgb);
  const bgRgb = hexToRgbTriplet(base.bg) ?? { r: 10, g: 10, b: 10 };
  const bgElevatedRgb = hexToRgbTriplet(base.bgElevated) ?? { r: 18, g: 18, b: 18 };
  const surfaceRgb = hexToRgbTriplet(base.surface) ?? { r: 26, g: 26, b: 26 };
  const surfaceMutedRgb = hexToRgbTriplet(base.surfaceMuted) ?? { r: 20, g: 20, b: 20 };
  const surfaceStrongRgb = hexToRgbTriplet(base.surfaceStrong) ?? { r: 32, g: 32, b: 32 };
  const borderRgb = hexToRgbTriplet(base.border) ?? { r: 42, g: 42, b: 42 };
  const textRgb = hexToRgbTriplet(base.text) ?? { r: 248, g: 250, b: 252 };
  const textSoftRgb = hexToRgbTriplet(base.textSoft) ?? { r: 219, g: 228, b: 240 };
  const textMutedRgb = hexToRgbTriplet(base.textMuted) ?? { r: 148, g: 163, b: 184 };

  const derived = deriveAccentVariants(accentRgb, params.skinKey ? skins[params.skinKey]?.tone : "dark");

  return {
    "--app-rgb": toCssRgbTriplet(bgRgb),
    "--app-elevated-rgb": toCssRgbTriplet(bgElevatedRgb),
    "--panel-rgb": toCssRgbTriplet(surfaceRgb),
    "--panel-muted-rgb": toCssRgbTriplet(surfaceMutedRgb),
    "--panel-strong-rgb": toCssRgbTriplet(surfaceStrongRgb),
    "--divider-rgb": toCssRgbTriplet(borderRgb),
    "--ink-rgb": toCssRgbTriplet(textRgb),
    "--ink-soft-rgb": toCssRgbTriplet(textSoftRgb),
    "--ink-muted-rgb": toCssRgbTriplet(textMutedRgb),
    "--accent-rgb": toCssRgbTriplet(accentRgb),
    "--accent-foreground-rgb": toCssRgbTriplet(accentForegroundRgb),
    "--accent-secondary-rgb": toCssRgbTriplet(derived.accentSecondary),
    "--accent-soft-rgb": toCssRgbTriplet(derived.accentSoft),
    "--accent-hover-rgb": toCssRgbTriplet(derived.accentHover),
    "--accent-muted": derived.accentMuted,
    "--accent-border": derived.accentBorder,
    "--accent-glow": derived.accentGlow,
    "--accent-surface": derived.accentSurface,
    "--accent-gradient-start": derived.accentGradientStart,
    "--accent-gradient-end": derived.accentGradientEnd,
    "--theme-primary-rgb": toCssRgbTriplet(accentRgb),
    "--theme-secondary-rgb": toCssRgbTriplet(derived.accentSecondary),
    "--theme-glow-rgb": toCssRgbTriplet(derived.accentSoft),
    "--theme-primary-hover-rgb": toCssRgbTriplet(derived.accentHover),
  } as const;
}

const SKIN_FONT_LINK_ID = "story-engine-skin-fonts";

/** Puts the skin's hooks on <html>: data attributes, font variables and its web fonts. */
export function applySkinToDocument(skin: SkinDefinition) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.skin = skin.key;
  root.dataset.tone = skin.tone;
  root.style.colorScheme = skin.tone;
  root.style.backgroundColor = skin.palette?.bg ?? "";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", skin.palette?.bg ?? "#0A0A0A");
  if (skin.fonts) {
    root.style.setProperty("--font-body", skin.fonts.body);
    root.style.setProperty("--font-display", skin.fonts.display);
    root.style.setProperty("--font-story", skin.fonts.story);
  } else {
    root.style.removeProperty("--font-body");
    root.style.removeProperty("--font-display");
    root.style.removeProperty("--font-story");
  }
  const href = googleFontsHref(skin);
  const existing = document.getElementById(SKIN_FONT_LINK_ID) as HTMLLinkElement | null;
  if (!href) {
    existing?.remove();
    return;
  }
  if (existing) {
    if (existing.href !== href) existing.href = href;
    return;
  }
  const link = document.createElement("link");
  link.id = SKIN_FONT_LINK_ID;
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themeKey, setThemeKeyState] = useState<ThemeKey>(() => {
    try {
      return migrateThemeKey(localStorage.getItem(STORAGE_KEY));
    } catch {}
    return "amethyst";
  });

  const [customAccent, setCustomAccentState] = useState<string>(() => {
    return readStoredCustomAccent() ?? themes.custom.accent;
  });

  const [storyThemeOverride, setStoryThemeOverrideState] = useState<StoryThemeOverride | null>(null);

  const [skinKey, setSkinKeyState] = useState<SkinKey>(() => {
    try {
      const stored = localStorage.getItem(SKIN_KEY);
      if (isSkinKey(stored)) return stored;
    } catch {}
    return "default";
  });
  const [storySkinOverride, setStorySkinOverrideState] = useState<SkinKey | null>(null);
  const [skinAccentMode, setSkinAccentModeState] = useState<SkinAccentMode>(() => {
    try {
      return localStorage.getItem(SKIN_ACCENT_KEY) === "theme" ? "theme" : "skin";
    } catch {}
    return "skin";
  });
  // A story that picked its own accent always gets it, whatever the skin.
  const useThemeAccent = skinAccentMode === "theme" || storyThemeOverride !== null;
  const effectiveSkinKey = resolveEffectiveSkin(skinKey, storySkinOverride);
  const skin = skins[effectiveSkinKey];

  const effectiveTheme = useMemo(
    () => resolveEffectiveTheme(themeKey, customAccent, storyThemeOverride),
    [customAccent, storyThemeOverride, themeKey],
  );

  const theme = useMemo(() => {
    const themeBase = themes[effectiveTheme.themeKey];
    const base = skin.palette ? { ...themeBase, ...skin.palette, name: skin.name, description: skin.description } : themeBase;
    const accent = resolveAccentHex({
      themeKey: effectiveTheme.themeKey,
      customAccent: effectiveTheme.customAccent,
      skinKey: effectiveSkinKey,
      useThemeAccent,
    });
    const accentRgb = hexToRgbTriplet(accent) ?? { r: 124, g: 58, b: 237 };
    const derived = deriveAccentVariants(accentRgb, skin.tone);

    return {
      ...base,
      accent,
      accentSecondary: `rgb(${toCssRgbTriplet(derived.accentSecondary)})`,
      accentSoft: `rgb(${toCssRgbTriplet(derived.accentSoft)})`,
      accentHover: `rgb(${toCssRgbTriplet(derived.accentHover)})`,
      accentMuted: derived.accentMuted,
      accentBorder: derived.accentBorder,
      accentGlow: derived.accentGlow,
      accentSurface: derived.accentSurface,
      accentGradientStart: derived.accentGradientStart,
      accentGradientEnd: derived.accentGradientEnd,
    };
  }, [effectiveSkinKey, effectiveTheme.customAccent, effectiveTheme.themeKey, skin, useThemeAccent]);

  useEffect(() => {
    const root = document.documentElement;
    const cssVars = buildThemeCssVariables({
      themeKey: effectiveTheme.themeKey,
      customAccent: effectiveTheme.customAccent,
      skinKey: effectiveSkinKey,
      useThemeAccent,
    });
    Object.entries(cssVars).forEach(([key, value]) => {
      root.style.setProperty(key, value);
    });
    applySkinToDocument(skins[effectiveSkinKey]);
    root.dataset.accent = skins[effectiveSkinKey].palette && useThemeAccent ? "theme" : "skin";

    try {
      localStorage.setItem(STORAGE_KEY, themeKey);
    } catch {}
  }, [customAccent, effectiveSkinKey, effectiveTheme.customAccent, effectiveTheme.themeKey, themeKey, useThemeAccent]);

  const setSkinAccentMode = useCallback((next: SkinAccentMode) => {
    setSkinAccentModeState(next);
    try {
      localStorage.setItem(SKIN_ACCENT_KEY, next);
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SKIN_KEY, skinKey);
    } catch {}
  }, [skinKey]);

  const setSkinKey = useCallback((next: SkinKey) => {
    setSkinKeyState(isSkinKey(next) ? next : "default");
  }, []);

  const setStorySkinOverride = useCallback((next: SkinKey | null) => {
    setStorySkinOverrideState(isSkinKey(next) ? next : null);
  }, []);

  const setThemeKey = useCallback((next: ThemeKey) => {
    setThemeKeyState(next);
  }, []);

  const setCustomAccent = useCallback((next: string) => {
    if (!isValidHexColor(next)) {
      return false;
    }

    const normalized = normalizeHexColor(next);
    setCustomAccentState(normalized);
    try {
      localStorage.setItem(CUSTOM_ACCENT_KEY, normalized);
    } catch {}
    return true;
  }, []);

  const setStoryThemeOverride = useCallback((override: StoryThemeOverride | null) => {
    setStoryThemeOverrideState(override);
  }, []);

  const value = useMemo(
    () => ({
      themeKey,
      theme,
      customAccent,
      setThemeKey,
      setCustomAccent,
      storyThemeOverride,
      setStoryThemeOverride,
      effectiveThemeKey: effectiveTheme.themeKey,
      skinKey,
      setSkinKey,
      storySkinOverride,
      setStorySkinOverride,
      effectiveSkinKey,
      skin,
      skinAccentMode,
      setSkinAccentMode,
      usingThemeAccentOnSkin: Boolean(skin.palette) && useThemeAccent,
    }),
    [
      skinAccentMode,
      setSkinAccentMode,
      useThemeAccent,
      effectiveSkinKey,
      setSkinKey,
      setStorySkinOverride,
      skin,
      skinKey,
      storySkinOverride,
      customAccent,
      effectiveTheme.themeKey,
      setCustomAccent,
      setStoryThemeOverride,
      setThemeKey,
      storyThemeOverride,
      theme,
      themeKey,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used inside ThemeProvider.");
  }
  return context;
}

/** The skin in effect, or "default" outside a ThemeProvider (tests, previews). */
export function useEffectiveSkinKey(): SkinKey {
  return useContext(ThemeContext)?.effectiveSkinKey ?? "default";
}
