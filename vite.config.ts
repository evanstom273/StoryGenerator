import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
	worker: { format: "es" },
	plugins: [
		react(),
		VitePWA({
			registerType: "autoUpdate",
			includeAssets: [
				"favicon.svg",
				"apple-touch-icon.png",
				"mask-icon.svg",
				"pwa-192x192.png",
				"pwa-512x512.png",
				"pwa-maskable-192x192.png",
				"pwa-maskable-512x512.png",
				"ios-splash/*.png",
			],
			manifest: {
				id: "/",
				name: "Story Engine",
				short_name: "Story Engine",
				description:
					"Story Engine is a storytelling platform for original characters, fictional universes, and long-term continuity.",
				theme_color: "#0A0A0A",
				background_color: "#0A0A0A",
				display: "standalone",
				scope: "/",
				start_url: "/",
				orientation: "portrait-primary",
				icons: [
					{
						src: "pwa-192x192.png",
						sizes: "192x192",
						type: "image/png",
						purpose: "any",
					},
					{
						src: "pwa-512x512.png",
						sizes: "512x512",
						type: "image/png",
						purpose: "any",
					},
					{
						src: "pwa-maskable-192x192.png",
						sizes: "192x192",
						type: "image/png",
						purpose: "maskable",
					},
					{
						src: "pwa-maskable-512x512.png",
						sizes: "512x512",
						type: "image/png",
						purpose: "maskable",
					},
				],
			},
			workbox: {
				globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
				// The audiobook voice engine only downloads when someone uses Listen.
				globIgnores: ["**/kokoroWorker-*.js", "**/*.wasm"],
				navigateFallback: "/index.html",
				navigateFallbackDenylist: [/^\/api\//],
				cleanupOutdatedCaches: true,
				// The main bundle passed workbox's 2 MiB default; without this it isn't
				// precached for offline use and the PWA plugin fails the build.
				maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
				// Skin fonts come from Google Fonts; keep them for offline use.
				runtimeCaching: [
					{
						urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
						handler: "CacheFirst",
						options: {
							cacheName: "skin-fonts",
							expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 365 },
							cacheableResponse: { statuses: [0, 200] },
						},
					},
				],
			},
			devOptions: {
				enabled: true,
			},
		}),
	],
});
