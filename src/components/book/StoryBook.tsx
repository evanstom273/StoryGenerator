import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { StoryChapter, StoryMessage } from "../../types/models";
import type { SkinKey } from "../../app/theming/skins";
import { BookProse } from "./BookProse";
import { BookListenPanel } from "./BookListenPanel";
import { useBookAudiobook } from "./useBookAudiobook";
import type { StoryAudiobookSettings } from "../../lib/audiobook/script";
import type { VoiceGender } from "../../lib/audiobook/voices";
import {
  BOOK_FONT_MAX,
  BOOK_FONT_MIN,
  bookGeometry,
  buildBookSections,
  columnCount,
  fractionToView,
  loadBookFontSize,
  loadBookPlace,
  saveBookFontSize,
  saveBookPlace,
  viewCount,
  viewOffset,
  viewToFraction,
  type BookGeometry,
} from "../../lib/book/bookLayout";

type StoryBookProps = {
  storyId: string;
  title: string;
  universeName?: string;
  playerName: string;
  /** Shown on the title page ("starring …"). */
  playerFullName?: string;
  playerNames?: string[];
  messages: StoryMessage[];
  chapters?: StoryChapter[];
  skin: SkinKey;
  onClose: () => void;
  audiobook?: StoryAudiobookSettings;
  onAudiobookChange: (next: StoryAudiobookSettings) => void;
  /** For picking voices: a character's gender from their sheet, if known. */
  genderOf: (name: string) => VoiceGender;
};

type Turn = { dir: "next" | "prev"; oldLayer: HTMLElement };

const TURN_MS = 680;
const BOOK_SERIF_LINK_ID = "story-engine-book-serif";

/** The default skin's book is set in a serif; load it only when needed. */
function useBookSerif(enabled: boolean) {
  useEffect(() => {
    if (!enabled || document.getElementById(BOOK_SERIF_LINK_ID)) return;
    const link = document.createElement("link");
    link.id = BOOK_SERIF_LINK_ID;
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400&display=swap";
    document.head.appendChild(link);
  }, [enabled]);
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** One page of a cloned spread, cut out at page p and shifted so it shows that page. */
function pageSlice(layer: HTMLElement, p: number, geometry: BookGeometry): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "se-book-slice";
  Object.assign(wrap.style, {
    position: "absolute",
    inset: "0",
    overflow: "hidden",
  } satisfies Partial<CSSStyleDeclaration>);
  const inner = layer.cloneNode(true) as HTMLElement;
  Object.assign(inner.style, {
    position: "absolute",
    top: "0",
    left: `${-p * geometry.pageW}px`,
    width: `${geometry.width}px`,
    height: `${geometry.height}px`,
  } satisfies Partial<CSSStyleDeclaration>);
  wrap.appendChild(inner);
  return wrap;
}

function placeAt(element: HTMLElement, p: number, geometry: BookGeometry) {
  Object.assign(element.style, {
    position: "absolute",
    top: "0",
    left: `${p * geometry.pageW}px`,
    width: `${geometry.pageW}px`,
    height: `${geometry.height}px`,
  } satisfies Partial<CSSStyleDeclaration>);
  return element;
}

/**
 * A page lifting at the spine and turning over: front and back faces on a
 * card that rotates around the spine edge, with shading as it curls.
 */
function makeLeaf(front: HTMLElement, back: HTMLElement | null, p: number, origin: "left" | "right", geometry: BookGeometry) {
  const leaf = placeAt(document.createElement("div"), p, geometry);
  leaf.className = "se-book-leaf";
  leaf.style.transformStyle = "preserve-3d";
  leaf.style.transformOrigin = `${origin} center`;
  const frontFace = document.createElement("div");
  frontFace.className = "se-book-face";
  frontFace.appendChild(front);
  const shade = document.createElement("div");
  shade.className = `se-book-shade se-book-shade-${origin}`;
  frontFace.appendChild(shade);
  leaf.appendChild(frontFace);
  const backFace = document.createElement("div");
  backFace.className = "se-book-face se-book-face-back";
  if (back) backFace.appendChild(back);
  else backFace.classList.add("se-book-paper-back");
  const backShade = document.createElement("div");
  backShade.className = `se-book-shade se-book-shade-${origin === "left" ? "right" : "left"}`;
  backFace.appendChild(backShade);
  leaf.appendChild(backFace);
  return { leaf, shades: [shade, backShade] };
}

function animateTurn(overlay: HTMLElement, turn: Turn, newLayer: HTMLElement, geometry: BookGeometry, done: () => void) {
  const { oldLayer, dir } = turn;
  overlay.replaceChildren();
  const animations: Animation[] = [];
  const timing: KeyframeAnimationOptions = { duration: TURN_MS, easing: "cubic-bezier(0.45, 0.05, 0.25, 1)", fill: "forwards" };
  const shadeFrames: Keyframe[] = [{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }];

  if (geometry.pages === 1) {
    if (dir === "next") {
      const { leaf, shades } = makeLeaf(pageSlice(oldLayer, 0, geometry), null, 0, "left", geometry);
      overlay.appendChild(leaf);
      animations.push(leaf.animate([{ transform: "rotateY(0deg)" }, { transform: "rotateY(-180deg)" }], timing));
      shades.forEach((shade) => animations.push(shade.animate(shadeFrames, timing)));
    } else {
      overlay.appendChild(placeAt(pageSlice(oldLayer, 0, geometry), 0, geometry));
      const { leaf, shades } = makeLeaf(pageSlice(newLayer, 0, geometry), null, 0, "left", geometry);
      overlay.appendChild(leaf);
      animations.push(leaf.animate([{ transform: "rotateY(-180deg)" }, { transform: "rotateY(0deg)" }], timing));
      shades.forEach((shade) => animations.push(shade.animate(shadeFrames, timing)));
    }
  } else if (dir === "next") {
    // The right-hand page turns over the spine and becomes the new left-hand page.
    overlay.appendChild(placeAt(pageSlice(oldLayer, 0, geometry), 0, geometry));
    const { leaf, shades } = makeLeaf(pageSlice(oldLayer, 1, geometry), pageSlice(newLayer, 0, geometry), 1, "left", geometry);
    overlay.appendChild(leaf);
    animations.push(leaf.animate([{ transform: "rotateY(0deg)" }, { transform: "rotateY(-180deg)" }], timing));
    shades.forEach((shade) => animations.push(shade.animate(shadeFrames, timing)));
  } else {
    overlay.appendChild(placeAt(pageSlice(oldLayer, 1, geometry), 1, geometry));
    const { leaf, shades } = makeLeaf(pageSlice(oldLayer, 0, geometry), pageSlice(newLayer, 1, geometry), 0, "right", geometry);
    overlay.appendChild(leaf);
    animations.push(leaf.animate([{ transform: "rotateY(0deg)" }, { transform: "rotateY(180deg)" }], timing));
    shades.forEach((shade) => animations.push(shade.animate(shadeFrames, timing)));
  }

  const main = animations[0];
  const finish = () => {
    overlay.replaceChildren();
    done();
  };
  if (main) main.onfinish = finish;
  else finish();
}

export function StoryBook({ storyId, title, universeName, playerName, playerFullName, messages, chapters, skin, onClose, audiobook, onAudiobookChange, genderOf }: StoryBookProps) {
  useBookSerif(skin === "default");
  const sections = useMemo(() => buildBookSections(messages, chapters), [chapters, messages]);
  const chapterSections = sections.filter((section) => section.kind === "chapter");

  const viewportRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  const [available, setAvailable] = useState({ w: 0, h: 0 });
  const geometry = useMemo(() => (available.w ? bookGeometry(available.w, available.h) : null), [available]);
  const [fontSize, setFontSize] = useState(loadBookFontSize);

  const initialPlace = useMemo(() => loadBookPlace(storyId), [storyId]);
  const [sectionIndex, setSectionIndex] = useState(() => {
    const index = initialPlace ? sections.findIndex((section) => section.key === initialPlace.section) : -1;
    return index >= 0 ? index : 0;
  });
  const [view, setView] = useState(0);
  const [views, setViews] = useState(1);
  const [columns, setColumns] = useState(1);
  const [chromeOpen, setChromeOpen] = useState(false);
  const [ribbon] = useState(() => (initialPlace ? { section: initialPlace.section, fraction: initialPlace.fraction } : null));
  const [ribbonView, setRibbonView] = useState<number | null>(null);

  // Where to land once a section has been measured: a saved fraction, or its last page.
  const pendingRef = useRef<{ fraction: number } | { end: true } | null>(initialPlace ? { fraction: initialPlace.fraction } : null);
  const turnRef = useRef<Turn | null>(null);
  /** A paragraph to land on once a newly opened chapter has been laid out (the audiobook follows along). */
  const pendingParaRef = useRef<number | null>(null);
  const animatingRef = useRef(false);
  const section = sections[Math.min(sectionIndex, sections.length - 1)]!;

  // Measure the space for the book.
  useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const update = () => setAvailable({ w: element.clientWidth, h: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** Which view (page or spread) a paragraph starts on, from where the columns put it. */
  const viewForParagraph = useCallback(
    (para: number, totalViews: number) => {
      const element = stripRef.current?.querySelector<HTMLElement>(`[data-para="${para}"]`);
      if (!element || !geometry) return 0;
      const column = Math.floor((element.offsetLeft + 2) / (geometry.contentW + geometry.gap));
      return Math.max(0, Math.min(totalViews - 1, Math.floor(column / geometry.pages)));
    },
    [geometry],
  );

  const measure = useCallback(() => {
    const strip = stripRef.current;
    if (!strip || !geometry) return;
    const cols = columnCount(strip.scrollWidth, geometry);
    const nextViews = viewCount(cols, geometry.pages);
    setColumns(cols);
    setViews(nextViews);
    const pendingPara = pendingParaRef.current;
    if (pendingPara !== null) {
      pendingParaRef.current = null;
      pendingRef.current = null;
      setView(viewForParagraph(pendingPara, nextViews));
      return;
    }
    const pending = pendingRef.current;
    if (pending) {
      pendingRef.current = null;
      const target = "end" in pending ? nextViews - 1 : fractionToView(pending.fraction, nextViews);
      setView(target);
      if (ribbon && ribbon.section === section.key && ribbonView === null && !("end" in pending)) setRibbonView(target);
    } else {
      setView((current) => Math.min(current, nextViews - 1));
    }
  }, [geometry, ribbon, ribbonView, section.key, viewForParagraph]);

  // Re-measure whenever the section, size or text size changes, and once web fonts arrive.
  useLayoutEffect(() => {
    measure();
  }, [measure, sectionIndex, fontSize, messages]);
  useEffect(() => {
    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) measure();
    });
    return () => {
      cancelled = true;
    };
  }, [measure, skin]);

  // Run a page turn once the new page is on screen.
  useLayoutEffect(() => {
    const turn = turnRef.current;
    const overlay = overlayRef.current;
    const layer = layerRef.current;
    if (!turn || pendingRef.current || !overlay || !layer || !geometry) return;
    turnRef.current = null;
    if (prefersReducedMotion()) {
      animatingRef.current = false;
      return;
    }
    animateTurn(overlay, turn, layer, geometry, () => {
      animatingRef.current = false;
    });
  });

  // Remember the place.
  useEffect(() => {
    saveBookPlace(storyId, { section: section.key, fraction: viewToFraction(view, views) });
  }, [section.key, storyId, view, views]);

  const goTo = useCallback(
    (nextSection: number, target: number | "end", dir: "next" | "prev" | null) => {
      if (animatingRef.current) return;
      const layer = layerRef.current;
      if (dir && layer) {
        animatingRef.current = true;
        turnRef.current = { dir, oldLayer: layer.cloneNode(true) as HTMLElement };
      }
      if (nextSection !== sectionIndex) {
        pendingRef.current = target === "end" ? { end: true } : null;
        setSectionIndex(nextSection);
        setView(target === "end" ? 0 : target);
      } else {
        setView(target === "end" ? views - 1 : target);
      }
    },
    [sectionIndex, views],
  );

  const next = useCallback(() => {
    if (view < views - 1) goTo(sectionIndex, view + 1, "next");
    else if (sectionIndex < sections.length - 1) goTo(sectionIndex + 1, 0, "next");
  }, [goTo, sectionIndex, sections.length, view, views]);

  const prev = useCallback(() => {
    if (view > 0) goTo(sectionIndex, view - 1, "prev");
    else if (sectionIndex > 0) goTo(sectionIndex - 1, "end", "prev");
  }, [goTo, sectionIndex, view]);

  const jumpToSection = useCallback(
    (key: string) => {
      const index = sections.findIndex((candidate) => candidate.key === key);
      if (index >= 0) goTo(index, 0, index > sectionIndex ? "next" : index < sectionIndex ? "prev" : null);
      setChromeOpen(false);
    },
    [goTo, sectionIndex, sections],
  );

  const [listenOpen, setListenOpen] = useState(false);
  const follow = useCallback(
    (sectionKey: string, para: number) => {
      if (animatingRef.current) return;
      if (sectionKey !== section.key) {
        const index = sections.findIndex((candidate) => candidate.key === sectionKey);
        if (index < 0) return;
        pendingParaRef.current = para;
        goTo(index, 0, "next");
        return;
      }
      const target = viewForParagraph(para, views);
      if (target !== view) goTo(sectionIndex, target, target > view ? "next" : "prev");
    },
    [goTo, section.key, sectionIndex, sections, view, viewForParagraph, views],
  );
  const audio = useBookAudiobook({
    storyId,
    storyTitle: title,
    sections,
    currentSectionKey: section.key,
    playerName,
    settings: audiobook,
    onSettingsChange: onAudiobookChange,
    genderOf,
    follow,
  });
  /** First paragraph on the page you're looking at, so Play starts where you are. */
  const firstParagraphOnView = () => {
    const strip = stripRef.current;
    if (!strip || !geometry) return undefined;
    const pitch = geometry.contentW + geometry.gap;
    const onView = Array.from(strip.querySelectorAll<HTMLElement>("[data-para]")).find(
      (element) => Math.floor(Math.floor((element.offsetLeft + 2) / pitch) / geometry.pages) === view,
    );
    return onView ? Number(onView.dataset.para) : undefined;
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select")) return;
      if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
        event.preventDefault();
        next();
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        prev();
      } else if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, onClose, prev]);

  // Swipe to turn; tap the outer edges to turn, the middle for the menu.
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (event: ReactPointerEvent) => {
    pointerRef.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: ReactPointerEvent) => {
    const start = pointerRef.current;
    pointerRef.current = null;
    if (!start) return;
    if ((event.target as HTMLElement).closest("button, a, input, select")) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) next();
      else prev();
      return;
    }
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return;
    const bounds = viewportRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const x = (event.clientX - bounds.left) / bounds.width;
    if (x < 0.3) prev();
    else if (x > 0.7) next();
    else setChromeOpen((open) => !open);
  };

  const changeFont = (delta: number) => {
    setFontSize((current) => {
      const nextSize = Math.min(BOOK_FONT_MAX, Math.max(BOOK_FONT_MIN, current + delta));
      saveBookFontSize(nextSize);
      // Keep roughly the same place in the chapter at the new size.
      pendingRef.current = { fraction: viewToFraction(view, views) };
      return nextSize;
    });
  };

  const chapterNumber = section.kind === "chapter" ? chapterSections.indexOf(section) + 1 : 0;
  const progress = sections.length > 1 ? (sectionIndex + viewToFraction(view, views)) / (sections.length - 1) : 0;

  const runningHead = (p: number) => {
    // Like a printed book: no running head on a chapter's opening page.
    if (section.kind !== "chapter" || view * (geometry?.pages ?? 1) + p === 0) return "";
    if (geometry?.pages === 2 && p === 0) return title;
    return section.label;
  };

  return (
    <div className={audio.player.playing ? "se-book is-playing" : "se-book"} data-skin={skin} role="dialog" aria-modal="true" aria-label={`${title}, reading mode`}>
      <div
        ref={viewportRef}
        className="se-book-desk"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
      >
        {geometry ? (
          <div
            className="se-book-volume"
            data-spread={geometry.spread ? "true" : "false"}
            style={
              {
                width: geometry.width,
                height: geometry.height,
                "--book-font-size": `${fontSize}px`,
                "--book-content-h": `${geometry.contentH}px`,
              } as CSSProperties
            }
          >
            <div ref={layerRef} className="se-book-layer">
              {Array.from({ length: geometry.pages }, (_, p) => {
                const column = view * geometry.pages + p;
                const hasPage = column < columns;
                return (
                  <div
                    key={p}
                    className="se-book-page"
                    data-side={geometry.pages === 2 ? (p === 0 ? "left" : "right") : "single"}
                    style={{ left: p * geometry.pageW, width: geometry.pageW, height: geometry.height }}
                  >
                    <div className="se-book-head" style={{ height: geometry.padTop, paddingInline: geometry.padX }}>
                      {hasPage ? runningHead(p) : ""}
                    </div>
                    <div className="se-book-folio" style={{ height: geometry.padBottom }}>
                      {hasPage && section.kind === "chapter" ? column + 1 : ""}
                    </div>
                    {ribbonView === view && ribbon?.section === section.key && p === geometry.pages - 1 ? (
                      <div className="se-book-ribbon" aria-label="Your place" />
                    ) : null}
                  </div>
                );
              })}
              <div
                className="se-book-clip"
                style={{ left: geometry.padX, top: geometry.padTop, width: geometry.width - geometry.padX * 2, height: geometry.contentH }}
              >
                <div
                  ref={stripRef}
                  className="se-book-strip"
                  style={{
                    width: geometry.pages * geometry.contentW + (geometry.pages - 1) * geometry.gap,
                    height: geometry.contentH,
                    columnWidth: geometry.contentW,
                    columnGap: geometry.gap,
                    transform: `translateX(${-viewOffset(view, geometry)}px)`,
                  }}
                >
                  {section.kind === "title" ? (
                    <div className="se-book-title-page" style={{ height: geometry.contentH }}>
                      <div className="se-book-title-ornament" aria-hidden="true" />
                      <h1 className="se-book-title">{title}</h1>
                      {universeName ? <div className="se-book-subtitle">A {universeName} story</div> : null}
                      <div className="se-book-starring">starring</div>
                      <div className="se-book-player">{playerFullName || playerName}</div>
                      <div className="se-book-title-hint">Tap the right edge or swipe to begin</div>
                    </div>
                  ) : section.kind === "contents" ? (
                    <div className="se-book-contents">
                      <h2 className="se-book-contents-title">Contents</h2>
                      <ol>
                        {chapterSections.map((chapter) => (
                          <li key={chapter.key}>
                            <button type="button" onClick={() => jumpToSection(chapter.key)}>
                              <span>{chapter.label}</span>
                            </button>
                          </li>
                        ))}
                      </ol>
                      {!chapterSections.length ? <p className="se-book-empty">Nothing written yet.</p> : null}
                    </div>
                  ) : (
                    <BookProse
                      messages={section.messages}
                      playerName={playerName}
                      activeParagraph={audio.player.playing?.chapterKey === section.key ? audio.player.para : null}
                    />
                  )}
                </div>
              </div>
              {geometry.spread ? <div className="se-book-spine" style={{ left: geometry.pageW }} aria-hidden="true" /> : null}
            </div>
            <div ref={overlayRef} className="se-book-overlay" aria-hidden="true" />
          </div>
        ) : null}
      </div>

      <div className={chromeOpen ? "se-book-chrome is-open" : "se-book-chrome"}>
        <div className="se-book-bar se-book-bar-top">
          <button type="button" onClick={onClose} aria-label="Close the book">
            Close
          </button>
          <div className="se-book-bar-title">{title}</div>
          <div className="se-book-bar-actions">
            <button
              type="button"
              onClick={() => {
                setListenOpen(true);
                setChromeOpen(false);
              }}
            >
              Listen
            </button>
            <button type="button" onClick={() => jumpToSection("contents")}>
              Contents
            </button>
            <button type="button" aria-label="Smaller text" onClick={() => changeFont(-1)} disabled={fontSize <= BOOK_FONT_MIN}>
              A−
            </button>
            <button type="button" aria-label="Larger text" onClick={() => changeFont(1)} disabled={fontSize >= BOOK_FONT_MAX}>
              A+
            </button>
          </div>
        </div>
        <div className="se-book-bar se-book-bar-bottom">
          <div className="se-book-progress" aria-hidden="true">
            <div style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <div className="se-book-where">
            {section.kind === "chapter"
              ? `${section.label} · page ${view * (geometry?.pages ?? 1) + 1} of ${columns}${chapterNumber ? ` · chapter ${chapterNumber} of ${chapterSections.length}` : ""}`
              : section.label}
          </div>
        </div>
      </div>

      {listenOpen ? (
        <BookListenPanel
          storyId={storyId}
          settings={audio.settings}
          onChange={onAudiobookChange}
          voices={audio.voices}
          voicesError={audio.voicesError}
          narrator={audio.narrator}
          cast={audio.cast}
          speakers={audio.speakers}
          hasElevenKey={audio.hasElevenKey}
          elevenModels={audio.elevenModels}
          elevenModel={audio.elevenModel}
          elevenCredits={audio.elevenCredits}
          chapterLabel={audio.currentChapter?.label ?? null}
          chapterStatus={audio.chapterStatus}
          chapterManifest={audio.chapterManifest}
          bookPending={audio.pendingCount}
          estimate={audio.estimate}
          job={audio.job}
          onDownloadChapter={audio.downloadChapter}
          onDownloadBook={audio.downloadBook}
          onCancel={audio.cancel}
          onPlay={() => {
            if (audio.currentChapter) audio.player.play(audio.currentChapter.key, firstParagraphOnView());
            setListenOpen(false);
          }}
          onDelete={() => void audio.deleteChapter()}
          onClose={() => setListenOpen(false)}
        />
      ) : null}

      {audio.player.playing ? (
        <div className="se-book-player" role="region" aria-label="Audiobook player">
          <div className="se-book-player-title">{audio.player.playing.manifest.chapterLabel}</div>
          <button type="button" aria-label="Back a paragraph" onClick={() => audio.player.skip(-1)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 6h2v12H6zM9.5 12l8.5 6V6z" /></svg>
          </button>
          <button type="button" className="se-book-player-main" aria-label={audio.player.paused ? "Play" : "Pause"} onClick={audio.player.toggle}>
            {audio.player.paused ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
            )}
          </button>
          <button type="button" aria-label="Forward a paragraph" onClick={() => audio.player.skip(1)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z" /></svg>
          </button>
          <button type="button" className="se-book-player-rate" aria-label="Playback speed" onClick={audio.player.cycleRate}>
            {audio.player.rate}×
          </button>
          <div className="se-book-player-time">
            {Math.floor(audio.player.time / 60)}:{String(Math.floor(audio.player.time % 60)).padStart(2, "0")} /{" "}
            {Math.floor(audio.player.playing.manifest.duration / 60)}:{String(Math.round(audio.player.playing.manifest.duration % 60)).padStart(2, "0")}
          </div>
          <button type="button" aria-label="Stop listening" onClick={audio.player.stop}>
            ✕
          </button>
        </div>
      ) : null}
    </div>
  );
}
