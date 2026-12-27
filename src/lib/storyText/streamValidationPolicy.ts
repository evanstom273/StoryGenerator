/**
 * Maximum number of provider generations used to produce one valid streamed
 * transcript. The initial response is attempt one; validation retries may use
 * the remaining attempts. Each provider retry should be a fresh generation
 * from the original story context, never a rewrite of the rejected candidate.
 */
export const STREAM_VALIDATION_MAX_ATTEMPTS = 10;

/** The initial generation consumes one of the total provider attempts. */
export const STREAM_VALIDATION_MAX_REWRITES =
	STREAM_VALIDATION_MAX_ATTEMPTS - 1; // Legacy name: these are fresh retry generations.

/**
 * Safety bound for deterministic, local repair passes applied to one provider
 * candidate. Callers may choose a smaller, candidate-derived bound.
 */
export const STREAM_VALIDATION_MAX_LOCAL_REPAIR_PASSES = 8;

/**
 * Callers may explicitly disable fresh provider validation retries. When they
 * do, only the already-produced initial response counts.
 *
 * The option retains its legacy name for compatibility; StoryEngine's normal
 * story path now uses fresh generations rather than provider rewrites.
 */
export function getStreamValidationAttemptLimit(args?: {
	allowProviderRewrites?: boolean;
	requestedMaxAttempts?: number;
}): number {
	if (args?.allowProviderRewrites === false) return 1;

	const requested = args?.requestedMaxAttempts ?? STREAM_VALIDATION_MAX_ATTEMPTS;
	if (!Number.isFinite(requested)) return STREAM_VALIDATION_MAX_ATTEMPTS;

	return Math.max(
		1,
		Math.min(STREAM_VALIDATION_MAX_ATTEMPTS, Math.floor(requested)),
	);
}

/**
 * Attempts that may be thrown away for repeating the player's turn. It's a matter of style, not
 * a broken reply, so after this the reply is kept: it must never cost the user their turn.
 */
export const MAX_RENARRATION_ATTEMPTS = 2;

export function shouldSkipSceneStateCheck(providerAttempt: number, skip?: boolean): boolean {
	return Boolean(skip) || providerAttempt > MAX_RENARRATION_ATTEMPTS;
}
