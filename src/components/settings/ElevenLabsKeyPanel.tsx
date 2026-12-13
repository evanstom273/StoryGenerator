import { useState } from "react";
import { Panel } from "../ui/Panel";
import { Button } from "../ui/Button";
import { elevenLabsCredits, readElevenLabsKey, saveElevenLabsKey } from "../../lib/audiobook/elevenLabs";

/** The optional ElevenLabs key for audiobooks. Kept on this device only. */
export function ElevenLabsKeyPanel() {
  const [hasKey, setHasKey] = useState(() => Boolean(readElevenLabsKey()));
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const check = async (key: string) => {
    setBusy(true);
    setStatus(null);
    try {
      const credits = await elevenLabsCredits(key);
      setStatus(`Connected. ${credits.remaining.toLocaleString()} of ${credits.limit.toLocaleString()} credits left this month.`);
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel variant="flat">
      <div className="text-[9px] font-bold uppercase tracking-[0.22em] text-accent-soft">Audiobook voices · ElevenLabs</div>
      <p className="mt-2 text-sm text-ink-muted">
        Optional. The book's Listen menu uses Kokoro for free; add an ElevenLabs key to use your ElevenLabs credits for chapters you want to sound their best. The key stays on this device: it's never synced or backed up.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          type="password"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-[8px] border border-divider bg-panel-muted/50 px-3 py-2.5 text-sm text-ink"
          placeholder={hasKey ? "Key saved. Paste a new one to replace it" : "ElevenLabs API key"}
          value={input}
          onChange={(event) => setInput(event.target.value)}
        />
        <Button
          size="sm"
          disabled={busy || !input.trim()}
          onClick={async () => {
            if (await check(input.trim())) {
              saveElevenLabsKey(input);
              setHasKey(true);
              setInput("");
            }
          }}
        >
          Save key
        </Button>
        {hasKey ? (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void check(readElevenLabsKey())}>
              Check credits
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                saveElevenLabsKey("");
                setHasKey(false);
                setStatus("Key removed from this device.");
              }}
            >
              Remove
            </Button>
          </>
        ) : null}
      </div>
      {status ? <p className="mt-2 text-sm text-ink-soft">{status}</p> : null}
    </Panel>
  );
}
