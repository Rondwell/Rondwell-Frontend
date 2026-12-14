<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { onMount } from 'svelte';
	import Seo from '$lib/components/Seo.svelte';
	import ThemeBackdrop from '$lib/components/ThemeBackdrop.svelte';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { applyThemeColor } from '$lib/stores/themeColor';
	import { resolveTheme } from '$lib/utils/colors';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';

	export let data: any;

	$: slug = $page.params.slug;
	$: seo = data?.seo;
	$: theme = resolveTheme(data?.serverThemeColor);
	$: if (browser && data?.serverThemeColor) {
		applyThemeColor(theme);
	}

	let notFound = false;
	/**
	 * P1-10 — the lookup itself failed (network / 5xx / unreadable body). That
	 * is not "Event Not Found", so it gets its own state with a retry.
	 */
	let lookupFailed = false;

	/** Client-side slug lookup, used when the server load could not resolve it. */
	async function resolveSlug() {
		lookupFailed = false;
		if (!slug) { notFound = true; return; }
		const EVENT_URL = import.meta.env.VITE_EVENT_API_URL || 'http://localhost:3000';
		try {
			const res = await fetch(`${EVENT_URL}/api/v1/events/by-slug/${encodeURIComponent(slug)}`);
			if (res.status === 404) {
				notFound = true;
				return;
			}
			if (!res.ok) throw new Error(`Slug lookup failed (HTTP ${res.status})`);
			const d = await res.json();
			const eventId = d.event?._id || d.event?.id || d.eventId;
			if (!eventId) {
				notFound = true;
				return;
			}
			// Show the canonical slug in the address bar (a retired slug
			// still resolves, but we display the current one).
			const displaySlug = d.canonicalSlug || slug;
			await goto(`/event-page/${eventId}`, { replaceState: true });
			window.history.replaceState(window.history.state, '', `/e/${displaySlug}`);
		} catch (err) {
			reportNonFatal('event-slug:resolve', err, { slug });
			lookupFailed = true;
		}
	}

	onMount(async () => {
		if (data?.eventId) {
			applyThemeColor(theme);
			await goto(`/event-page/${data.eventId}`, { replaceState: true });
			window.history.replaceState(window.history.state, '', `/e/${slug}`);
			return;
		}

		// Fallback: client-side lookup if server didn't resolve
		await resolveSlug();
	});
</script>

<Seo {seo} />

{#if notFound}
	<div class="flex h-screen flex-col items-center justify-center bg-white gap-4">
		<p class="text-6xl">🎪</p>
		<h1 class="text-2xl font-semibold text-gray-900">Event Not Found</h1>
		<p class="text-sm text-gray-500">The event you're looking for doesn't exist or has been removed.</p>
		<a href="/discover" class="mt-2 rounded-lg bg-gray-900 px-6 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800">
			Discover Events
		</a>
	</div>
{:else if lookupFailed}
	<div class="relative isolate flex h-screen items-center justify-center px-4" style="background-color: {theme.bg};">
		<ThemeBackdrop {theme} behind />
		<div class="w-full max-w-md">
			<InlineRetry
				message="We couldn't open this event right now."
				detail="Check your connection and try again."
				onRetry={resolveSlug}
				themeColor={theme}
			/>
		</div>
	</div>
{:else}
	<div class="relative isolate flex h-screen items-center justify-center" style="background-color: {theme.bg};">
		<ThemeBackdrop {theme} behind />
		<div class="flex flex-col items-center gap-5">
			<!-- Animated ticket icon -->
			<div class="relative">
				<div class="flex h-20 w-20 items-center justify-center rounded-2xl border" style="background-color: {theme.cover}; border-color: {theme.toggle};">
					<svg width="36" height="36" viewBox="0 0 24 24" fill="none" class="loading-icon-bounce">
						<path d="M18.91 14.69C18.91 15.98 19.97 17.03 21.26 17.03C21.26 20.78 20.32 21.72 16.57 21.72H7.19C3.44 21.72 2.5 20.78 2.5 17.03V16.57C3.79 16.57 4.85 15.51 4.85 14.22C4.85 12.93 3.79 11.87 2.5 11.87V11.41C2.51 7.66 3.44 6.72 7.19 6.72H16.56C20.31 6.72 21.25 7.66 21.25 11.41V12.35C19.96 12.35 18.91 13.39 18.91 14.69Z" stroke="#8B3AD4" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
						<path d="M16.21 6.72H7.12L10.05 3.79C12.44 1.4 13.64 1.4 16.03 3.79L16.63 4.39C16 5.02 15.85 5.95 16.21 6.72Z" stroke="#DB3EC6" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
						<path d="M9.88 6.72V21.72" stroke="#8B3AD4" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="5 5"/>
					</svg>
				</div>
				<div class="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-gradient-to-r from-purple-500 to-pink-500 opacity-60 animate-ping"></div>
			</div>
			<!-- Loading dots -->
			<div class="flex items-center gap-2">
				<span class="inline-block h-2 w-2 rounded-full bg-[#DB3EC6] animate-[pulse-dot_1.6s_ease-in-out_infinite]"></span>
				<span class="inline-block h-2 w-2 rounded-full bg-[#8B3AD4] animate-[pulse-dot_1.6s_ease-in-out_0.2s_infinite]"></span>
				<span class="inline-block h-2 w-2 rounded-full bg-[#513BE2] animate-[pulse-dot_1.6s_ease-in-out_0.4s_infinite]"></span>
			</div>
			<p class="text-sm" style="color: {theme.lightText};">Loading event</p>
		</div>
	</div>
{/if}

<style>
	@keyframes pulse-dot {
		0%, 100% { opacity: 0.3; transform: scale(1); }
		50% { opacity: 1; transform: scale(1.4); }
	}

	.loading-icon-bounce {
		animation: gentle-bounce 2s ease-in-out infinite;
	}

	@keyframes gentle-bounce {
		0%, 100% { transform: translateY(0); }
		50% { transform: translateY(-6px); }
	}
</style>
