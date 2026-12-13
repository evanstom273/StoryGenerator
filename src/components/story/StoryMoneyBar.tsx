import { useEffect, useRef, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { formatMoney, playerWallet } from "../../lib/storyMoney";
import type { Story } from "../../types/models";
import { cn } from "../../utils/cn";

/**
 * Bottom-bar money chip: the player's balance (tap for the money drawer) and a payday
 * button. With one regular payment it pays straight away; with several it opens a menu.
 */
export function StoryMoneyBar({ story, onOpen, disabled }: { story: Story; onOpen: () => void; disabled?: boolean }) {
  const { payStoryRecurring } = useStoryEngine();
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const money = story.money;

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen]);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 2500);
    return () => window.clearTimeout(timer);
  }, [flash]);

  if (!money?.enabled) return null;
  const wallet = playerWallet(money);
  const sym = money;

  const pay = async (recurringId: string) => {
    const recurring = money.recurring.find((r) => r.id === recurringId);
    setMenuOpen(false);
    setBusy(true);
    try {
      await payStoryRecurring(story.id, recurringId);
      if (recurring) setFlash(`${recurring.label} ${formatMoney(recurring.amount, sym, { signed: true })}`);
    } finally {
      setBusy(false);
    }
  };

  const onPayday = () => {
    if (!money.recurring.length) {
      onOpen();
      return;
    }
    if (money.recurring.length === 1) {
      void pay(money.recurring[0]!.id);
      return;
    }
    setMenuOpen((open) => !open);
  };

  return (
    <div ref={menuRef} className="relative flex min-w-0 items-center gap-1">
      <button
        type="button"
        onClick={onOpen}
        title={`${wallet?.name ?? "Wallet"}: ${formatMoney(wallet?.balance ?? 0, sym)} (open money)`}
        className={cn(
          "min-w-0 truncate rounded-full border border-divider/40 bg-panel-muted/40 px-2.5 py-1 text-[12px] font-semibold tabular-nums transition hover:bg-panel-muted/70",
          (wallet?.balance ?? 0) < 0 ? "text-rose-300" : "text-ink",
        )}
      >
        {flash ? <span className="text-emerald-300">{flash}</span> : formatMoney(wallet?.balance ?? 0, sym, { compact: true })}
      </button>
      <button
        type="button"
        onClick={onPayday}
        disabled={busy || disabled}
        title={money.recurring.length ? "Payday" : "Set up regular payments"}
        aria-label="Payday"
        aria-expanded={menuOpen}
        className="rounded-[6px] p-[7px] text-white/40 transition hover:bg-white/[0.05] hover:text-white/70 disabled:opacity-40"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2.5" y="6" width="19" height="12" rx="2" />
          <circle cx="12" cy="12" r="2.5" />
          <path d="M6 9.5v5M18 9.5v5" />
        </svg>
      </button>
      {menuOpen ? (
        <div className="absolute bottom-full left-0 z-50 mb-2 w-60 overflow-hidden rounded-[10px] border border-divider/50 bg-app-elevated p-1.5 shadow-hero">
          <div className="px-2.5 pb-1 pt-1 text-[9px] font-bold uppercase tracking-[0.2em] text-ink-muted">Payday</div>
          {money.recurring.map((recurring) => {
            const target = money.wallets.find((w) => w.id === recurring.walletId);
            return (
              <button
                key={recurring.id}
                type="button"
                onClick={() => void pay(recurring.id)}
                className="flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-2 text-left text-xs text-ink-soft transition hover:bg-panel-muted/50"
              >
                <span className="min-w-0 truncate">
                  {recurring.label}
                  {target ? <span className="text-ink-muted"> · {target.name}</span> : null}
                </span>
                <span className={cn("shrink-0 tabular-nums", recurring.amount >= 0 ? "text-emerald-300" : "text-rose-300")}>
                  {formatMoney(recurring.amount, sym, { signed: true })}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
