import { describeRoll, OUTCOME_LABEL } from "../../lib/storyDice";
import type { StoryRoll } from "../../types/models";
import { cn } from "../../utils/cn";

const TONE: Record<StoryRoll["outcome"], string> = {
  hit: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  mixed: "border-amber-400/40 bg-amber-400/10 text-amber-100",
  miss: "border-rose-400/40 bg-rose-400/10 text-rose-200",
};

function Die({ value }: { value: number }) {
  return (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border border-current/40 bg-black/20 text-[12px] font-bold tabular-nums">
      {value}
    </span>
  );
}

/** The dice result for a risky attempt, shown under the turn that made it. */
export function StoryRollCard({ roll, className }: { roll: StoryRoll; className?: string }) {
  return (
    <div className={cn("se-roll-card mx-auto flex max-w-md items-center gap-3 rounded-[12px] border px-3 py-2", TONE[roll.outcome], className)}>
      <div className="flex shrink-0 gap-1" aria-hidden>
        <Die value={roll.dice[0]} />
        <Die value={roll.dice[1]} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-semibold leading-snug">{roll.attempt}</div>
        <div className="text-[11px] opacity-80">
          {describeRoll(roll)}
          {roll.reason ? ` · ${roll.reason}` : ""}
        </div>
        {roll.damage ? (
          <div className="text-[11px] font-semibold opacity-90">
            −{roll.damage.amount} health{roll.damage.armour ? ` (armour took ${roll.damage.armour})` : ""}
          </div>
        ) : null}
      </div>
      <div className="shrink-0 text-right text-[11px] font-bold uppercase tracking-wider">{OUTCOME_LABEL[roll.outcome]}</div>
    </div>
  );
}
