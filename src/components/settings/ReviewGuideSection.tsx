import { useEffect, useRef, useState } from "react";
import { getReviewGuide, saveReviewGuide, type ReviewGuideStatus } from "../../lib/sync/aiConnection";
import { Button } from "../ui/Button";

/**
 * Settings → Cloud → Review guide: how ChatGPT or Claude reviews a story through the AI
 * connection (its review_story tool sends this). Kept in the cloud, so every connected
 * AI uses the latest version. Saves when you click away.
 */
export function ReviewGuideSection() {
	const [guide, setGuide] = useState<ReviewGuideStatus | null>(null);
	const [text, setText] = useState("");
	const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
	const [error, setError] = useState<string | null>(null);
	const saved = useRef("");

	useEffect(() => {
		getReviewGuide()
			.then((loaded) => {
				setGuide(loaded);
				setText(loaded.text);
				saved.current = loaded.text;
			})
			.catch((caught) => setError(caught instanceof Error ? caught.message : "Couldn't load the review guide."));
	}, []);

	async function save(next: string) {
		if (next === saved.current) return;
		setState("saving");
		setError(null);
		try {
			const result = await saveReviewGuide(next);
			setGuide(result);
			setText(result.text);
			saved.current = result.text;
			setState("saved");
			window.setTimeout(() => setState("idle"), 2000);
		} catch (caught) {
			setState("idle");
			setError(caught instanceof Error ? caught.message : "Couldn't save the review guide.");
		}
	}

	return (
		<div className="mt-4">
			<div className="flex items-center justify-between gap-2">
				<label className="text-[11px] font-semibold text-ink" htmlFor="review-guide">
					Review guide
				</label>
				<span className="text-[11px] text-ink-muted">
					{state === "saving" ? "Saving…" : state === "saved" ? "Saved" : guide?.isDefault ? "Default" : guide ? "Yours" : ""}
				</span>
			</div>
			<p className="mt-1 text-[11px] leading-5 text-ink-muted">
				How ChatGPT or Claude reviews your stories. Ask it to review a story and it follows this. Saves when you click
				away; clear it to go back to the default.
			</p>
			<textarea
				id="review-guide"
				value={text}
				disabled={!guide}
				onChange={(event) => setText(event.target.value)}
				onBlur={() => void save(text)}
				rows={12}
				className="mt-2 w-full rounded-[8px] border border-divider bg-panel-muted/50 px-2.5 py-2 font-mono text-[11px] leading-5 text-ink"
			/>
			{guide && !guide.isDefault ? (
				<Button
					type="button"
					size="sm"
					variant="ghost"
					disabled={state === "saving"}
					onClick={() => {
						if (window.confirm("Go back to the default review guide? Your version is replaced.")) void save("");
					}}
				>
					Back to default
				</Button>
			) : null}
			{error ? <p className="mt-2 text-[12px] text-rose-200">{error}</p> : null}
		</div>
	);
}
