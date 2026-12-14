import { useEffect, useRef, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { HEAT_MEANING, MAX_HEAT, clampHeat } from "../../lib/storyDice";
import type { Story } from "../../types/models";
import { cn } from "../../utils/cn";

function Star({ filled }: { filled: boolean }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden className={filled ? "text-amber-300" : "text-white/20"}>
      <path
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        d="M12 2.8l2.8 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17.1 6.4 20l1.1-6.2L2.9 9.4l6.3-.9z"
      />
    </svg>
  );
}

/** Bottom-bar wanted stars. Tap to see why and to set them by hand. */
export function StoryHeatBar({ story }: { story: Story }) {
  const { setStoryHeatLevel } = useStoryEngine();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const level = clampHeat(story.heat?.level ?? 0);
  const recent = (story.heat?.history ?? []).filter((entry) => !entry.undoneAt).slice(0, 4);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (!story.experiments?.heat) return null;

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-label={`Heat ${level} of ${MAX_HEAT}`}
        title="Police heat"
        onClick={() => setOpen((value) => !value)}
        className={cn("flex items-center gap-0.5 rounded-[6px] px-1.5 py-1.5 transition hover:bg-white/[0.05]", level >= 3 && "animate-pulse")}
      >
        {Array.from({ length: MAX_HEAT }, (_, i) => (
          <Star key={i} filled={i < level} />
        ))}
      </button>
      {open ? (
        <div className="absolute bottom-full left-0 z-50 mb-2 w-64 rounded-[10px] border border-divider bg-app-elevated p-3 shadow-hero">
          <div className="text-[9px] font-bold uppercase tracking-[0.2em] text-accent-soft">Heat · experimental</div>
          <div className="mt-1 text-[12px] text-ink">{HEAT_MEANING[level]}</div>
          <div className="mt-2 flex gap-1">
            {Array.from({ length: MAX_HEAT + 1 }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => void setStoryHeatLevel(story.id, i)}
                className={cn(
                  "h-7 flex-1 rounded-[6px] border text-[12px] font-semibold transition",
                  i === level ? "border-amber-300/60 bg-amber-300/20 text-ink" : "border-divider/60 text-ink-muted hover:text-ink",
                )}
              >
                {i}
              </button>
            ))}
          </div>
          {recent.length ? (
            <ul className="mt-2 space-y-1 border-t border-divider/30 pt-2 text-[11px] text-ink-muted">
              {recent.map((entry) => (
                <li key={entry.at}>
                  <span className={entry.to > entry.from ? "text-rose-300" : "text-emerald-300"}>
                    {entry.to > entry.from ? "▲" : "▼"} {entry.from}→{entry.to}
                  </span>{" "}
                  {entry.reason}
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-2 text-[11px] text-ink-muted">Crimes and chases raise it; laying low, a Pay 'n' Spray or paying someone off brings it down.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}
