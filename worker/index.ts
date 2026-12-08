/**
 * StoryEngine's Cloudflare Worker: serves the built app exactly as before, and sends
 * /api/* to the private sync and backup APIs in ./api.ts.
 *
 * Only the default export may live here: the Workers runtime treats every named
 * export of the entry module as an entry point and refuses to start otherwise.
 */
import { handleApi, type Env } from "./api";

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname.startsWith("/api/")) {
			return handleApi(request, env, url);
		}
		return env.ASSETS.fetch(request);
	},
};
