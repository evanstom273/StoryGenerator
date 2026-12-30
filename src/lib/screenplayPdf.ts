import { jsPDF } from "jspdf";
import type { Screenplay, ScreenplayElementType } from "./screenplay";

const LINE = 12;
const TOP = 72;
/** Left edge and width in points, on A4: the usual script layout, in 12pt Courier. */
const LAYOUT: Record<ScreenplayElementType, { left: number; width: number; before: number }> = {
	chapter: { left: 0, width: 0, before: 2 },
	end: { left: 0, width: 0, before: 2 },
	scene: { left: 108, width: 415, before: 2 },
	action: { left: 108, width: 415, before: 1 },
	character: { left: 252, width: 270, before: 1 },
	parenthetical: { left: 209, width: 173, before: 0 },
	dialogue: { left: 180, width: 252, before: 0 },
};

/** The built-in PDF fonts only cover Western European characters. */
function printable(text: string) {
	return text.normalize("NFC").replace(/[^\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac\u2122\u0152\u0153\u0160\u0161\u0178\u017d\u017e]/g, "").replace(/ {2,}/g, " ");
}

export function serializeScreenplayPdf(script: Screenplay): ArrayBuffer {
	const doc = new jsPDF({ unit: "pt", format: "a4" });
	const pageW = doc.internal.pageSize.getWidth();
	const bottom = doc.internal.pageSize.getHeight() - 72;
	const write = (text: string, y: number, bold = false) => {
		doc.setFont("courier", bold ? "bold" : "normal");
		doc.text(text, pageW / 2, y, { align: "center" });
	};

	doc.setFontSize(12);
	let y = 280;
	doc.setFont("courier", "bold");
	for (const line of doc.splitTextToSize(printable(script.title.toUpperCase()), 380) as string[]) { write(line, y, true); y += LINE * 1.5; }
	y += LINE;
	if (script.part) { write(printable(script.part), y); y += LINE * 2; }
	write(printable(script.source), y);
	if (script.cast.length) {
		y += LINE * 5;
		write("CAST", y, true);
		y += LINE * 2;
		for (const name of script.cast) {
			if (y > bottom) { doc.addPage(); y = TOP; }
			write(printable(name), y);
			y += LINE;
		}
	}

	let page = 0;
	const nextPage = () => {
		doc.addPage();
		page += 1;
		doc.setFont("courier", "normal");
		if (page > 1) doc.text(`${page}.`, pageW - 72, 42, { align: "right" });
		y = TOP;
	};
	nextPage();

	const linesOf = (index: number) => {
		const element = script.elements[index];
		if (!element) return [];
		const bold = element.type === "scene" || element.type === "chapter";
		doc.setFont("courier", bold ? "bold" : "normal");
		return doc.splitTextToSize(printable(element.text), LAYOUT[element.type].width || 380) as string[];
	};

	let cue = "";
	script.elements.forEach((element, index) => {
		const layout = LAYOUT[element.type];
		const lines = linesOf(index);
		if (element.type === "character") cue = printable(element.text).replace(/ \(CONT'D\)$/, "");
		if (element.type === "chapter" && y > TOP) nextPage();
		if (y > TOP) y += layout.before * LINE;
		// A heading or a name never sits alone at the foot of a page.
		const follow = element.type === "scene" || element.type === "chapter" ? 3 : element.type === "character" ? 2 : element.type === "parenthetical" ? 1 : 0;
		if (y + (Math.min(lines.length, 2) - 1 + follow) * LINE > bottom) nextPage();
		for (const line of lines) {
			if (y > bottom) {
				if (element.type === "dialogue") doc.text("(MORE)", LAYOUT.character.left, y);
				nextPage();
				if (element.type === "dialogue") { doc.text(`${cue} (CONT'D)`, LAYOUT.character.left, y); y += LINE; }
			}
			const bold = element.type === "scene" || element.type === "chapter";
			if (!layout.width) write(line, y, bold);
			else {
				doc.setFont("courier", bold ? "bold" : "normal");
				doc.text(line, layout.left, y);
			}
			y += LINE;
		}
	});

	return doc.output("arraybuffer") as ArrayBuffer;
}
