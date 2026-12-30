import { useEffect, useState } from "react";
import { useStoryEngine } from "../../app/providers/StoryEngineProvider";
import { downloadFile } from "../../lib/download";
import { createScreenplayFilename } from "../../lib/exportFilename";
import { buildScreenplay, listScreenplayChapters, serializeScreenplayFountain, type ScreenplayChapter } from "../../lib/screenplay";
import { FieldLabel } from "../forms/Fields";
import { DownloadIcon } from "../icons";
import { Button } from "../ui/Button";

/** Story Settings > Screenplay: one chapter or the whole story as a TV-style script. */
export function StoryScreenplayExport({ storyId, title }: { storyId: string; title: string }) {
	const { exportStory } = useStoryEngine();
	const [chapters, setChapters] = useState<ScreenplayChapter[]>([]);
	const [choice, setChoice] = useState("all");
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState<{ text: string; failed?: boolean } | null>(null);

	useEffect(() => {
		let current = true;
		void exportStory(storyId).then((bundle) => {
			if (current && bundle) setChapters(listScreenplayChapters(bundle));
		}).catch(() => {});
		return () => { current = false; };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [storyId]);

	async function save(format: "pdf" | "txt") {
		setBusy(true);
		setStatus(null);
		try {
			const bundle = await exportStory(storyId);
			if (!bundle) throw new Error("Unable to load this story.");
			const script = buildScreenplay(bundle, choice === "all" ? {} : { chapterIndex: Number(choice) });
			if (!script.elements.some((element) => element.type === "action" || element.type === "dialogue")) throw new Error("There's nothing written here yet.");
			const filename = createScreenplayFilename(title, script.part, format);
			if (format === "pdf") {
				const { serializeScreenplayPdf } = await import("../../lib/screenplayPdf");
				await downloadFile(filename, serializeScreenplayPdf(script), "application/pdf");
			} else await downloadFile(filename, serializeScreenplayFountain(script), "text/plain");
			setStatus({ text: "Screenplay saved." });
		} catch (error) {
			setStatus({ text: error instanceof Error ? error.message : "Unable to make the screenplay.", failed: true });
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="space-y-3">
			<label className="block space-y-2">
				<FieldLabel label="What to include" help="Uses what's already written, so there's no AI call and no cost. Your Director notes and secrets are left out." labelClassName="text-xs text-ink-muted" />
				<select className="w-full rounded-[8px] border border-divider bg-panel-muted/50 px-3 py-2.5 text-sm text-ink" value={choice} onChange={(event) => setChoice(event.target.value)}>
					<option value="all">Whole story</option>
					{chapters.map((chapter) => <option key={chapter.index} value={String(chapter.index)}>{chapter.label}</option>)}
				</select>
			</label>
			<div className="grid gap-2">
				<Button variant="secondary" disabled={busy} onClick={() => void save("pdf")}><DownloadIcon className="h-4 w-4" />Screenplay PDF</Button>
				<Button variant="secondary" disabled={busy} onClick={() => void save("txt")}><DownloadIcon className="h-4 w-4" />Editable text</Button>
			</div>
			{status ? <p role="status" className={status.failed ? "text-xs text-danger" : "text-xs text-ink-muted"}>{status.text}</p> : null}
		</div>
	);
}
