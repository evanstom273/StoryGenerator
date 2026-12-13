import { useEffect } from "react";
import { cn } from "../../utils/cn";
import { SKIN_KEYS, skins, type SkinDefinition, type SkinKey } from "../../app/theming/skins";

const PREVIEW_FONT_LINK_ID = "story-engine-skin-preview-fonts";

/** Loads every skin's fonts once so the preview cards show their real type. */
function usePreviewFonts() {
  useEffect(() => {
    if (typeof document === "undefined" || document.getElementById(PREVIEW_FONT_LINK_ID)) return;
    const families = SKIN_KEYS.flatMap((key) => skins[key].googleFonts ?? []);
    const unique = Array.from(new Set(families));
    if (!unique.length) return;
    const link = document.createElement("link");
    link.id = PREVIEW_FONT_LINK_ID;
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?${unique.map((family) => `family=${family}`).join("&")}&display=swap`;
    document.head.appendChild(link);
  }, []);
}

/** A tiny two-line transcript in the skin's own colours and fonts. */
function SkinPreview({ skin }: { skin: SkinDefinition }) {
  const [bg, surface, accent, text] = skin.swatch;
  const display = skin.fonts?.display ?? "Inter, sans-serif";
  const story = skin.fonts?.story ?? "Inter, sans-serif";
  const square = skin.key === "caseFile" || skin.key === "retro";
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden"
      style={{ background: bg, borderRadius: square ? 2 : 8, padding: 8, height: 74 }}
    >
      <div
        style={{
          background: skin.key === "retro" ? "#fff" : surface,
          border: skin.key === "retro" ? "2px solid" : "none",
          borderColor: "#404040 #fff #fff #404040",
          borderRadius: square ? 0 : 6,
          padding: "6px 8px",
          height: "100%",
          overflow: "hidden",
          color: skin.key === "retro" ? "#000" : text,
          fontFamily: story,
          fontSize: 11,
          lineHeight: 1.35,
        }}
      >
        <div style={{ fontFamily: display, color: accent, fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", fontWeight: 700 }}>
          {skin.key === "starship" ? "Log 4.01" : skin.key === "caseFile" ? "Report IV" : "Chapter IV"}
        </div>
        <div style={{ marginTop: 3 }}>
          <span style={{ fontFamily: display, color: accent, fontWeight: 700 }}>Jake</span>
          {skin.key === "retro" ? " says: " : skin.key === "manuscript" || skin.key === "grimoire" ? " — " : ": "}
          “The survivors return.”
        </div>
      </div>
    </div>
  );
}

type SkinPickerProps = {
  selectedKey: SkinKey | null;
  onSelect: (key: SkinKey | null) => void;
  /** Story settings: offer "Follow the app" as the first option. */
  allowAppDefault?: boolean;
  appSkinKey?: SkinKey;
};

export function SkinPicker({ selectedKey, onSelect, allowAppDefault, appSkinKey }: SkinPickerProps) {
  usePreviewFonts();
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Skin">
      {allowAppDefault ? (
        <button
          type="button"
          role="radio"
          aria-checked={selectedKey === null}
          onClick={() => onSelect(null)}
          className={cn(
            "flex flex-col justify-between rounded-[10px] border p-2.5 text-left transition",
            selectedKey === null ? "border-accent bg-accent/10" : "border-divider hover:border-accent/40",
          )}
        >
          <div className="flex h-[74px] items-center justify-center rounded-[8px] border border-dashed border-divider text-xs text-ink-muted">
            Same as app
          </div>
          <div className="mt-2 text-sm font-semibold text-ink">App skin</div>
          <div className="text-xs text-ink-muted">Currently {skins[appSkinKey ?? "default"].name}</div>
        </button>
      ) : null}
      {SKIN_KEYS.map((key) => {
        const skin = skins[key];
        const selected = selectedKey === key;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(key)}
            className={cn(
              "flex flex-col rounded-[10px] border p-2.5 text-left transition",
              selected ? "border-accent bg-accent/10" : "border-divider hover:border-accent/40",
            )}
          >
            <SkinPreview skin={skin} />
            <div className="mt-2 text-sm font-semibold text-ink">{skin.name}</div>
            <div className="text-xs leading-5 text-ink-muted">{skin.description}</div>
          </button>
        );
      })}
    </div>
  );
}
