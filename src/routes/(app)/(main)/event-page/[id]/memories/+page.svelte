<!--
	GAP 10 — the public Memories tab.

	Unlike Gifts, this page is NOT open to everyone by default. The feed is
	gated server-side: when the organizer left `visibility` at the default
	(ATTENDEES_ONLY) only people who actually attended can read it, and the
	server answers 403 with a code rather than quietly returning an empty
	grid. Both states are rendered honestly here — an empty gallery and "you
	weren't at this event" are different messages and must not look the same.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import Icon from '@iconify/svelte';
	import MediaViewer from '$lib/components/MediaViewer.svelte';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import PromptModal from '$lib/components/PromptModal.svelte';
	import { getEventTheme } from '$lib/stores/eventTheme';
	import { toast } from '$lib/stores/toast.store';
	import { colors, type Color } from '$lib/utils/colors';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import {
		likeMemory,
		memoryErrorCopy,
		reportMemory,
		uploadMemory,
		deleteMemory,
		type Memory
	} from '$lib/services/memories.services';

	$: eventId = $page.params.id ?? '';
	let themeColor: Color = colors[0];
	$: if (eventId) themeColor = getEventTheme(eventId);

	let memories: Memory[] = [];
	let loading = true;
	/** Set when the server refuses the feed — carries WHY, not just "no". */
	let gate: { message: string; code: string } | null = null;
	/**
	 * Set when the feed could not be fetched at all (5xx, network). Kept apart
	 * from an empty gallery: "be the first to share" is the wrong thing to tell
	 * someone whose photos are there but did not load.
	 */
	let loadError = '';

	let uploading = false;
	let uploadError = '';
	let uploadNotice = '';
	let fileInput: HTMLInputElement;

	let viewerOpen = false;
	let viewerIndex = 0;

	/**
	 * Reporting and removing used to share one shape — a `confirm()` — even
	 * though they are not the same act. Reporting sends someone else's photo to
	 * the host for review and the API stores a reason, so it asks for one.
	 * Removing deletes your own photo for everyone, so it is a danger confirm.
	 */
	let reportTarget: Memory | null = null;
	let reporting = false;
	let reportError = '';

	let removeTarget: Memory | null = null;
	let removing = false;
	let removeError = '';

	const REPORT_REASONS = [
		'Inappropriate content',
		'Not from this event',
		"I'm in this photo",
		'Copyright',
		'Spam'
	];

	$: viewerItems = memories.map((m) => ({ url: m.url, type: m.type, title: m.title }));

	async function load() {
		loading = true;
		gate = null;
		loadError = '';
		try {
			const res = await fetchFeed();
			memories = res;
		} catch (err) {
			memories = [];
			// Not `memoryErrorCopy`: its fallback echoes `err.message`, which for a
			// failed fetch is transport detail no guest should read.
			console.warn('[memories] feed failed to load', err);
			loadError = "We couldn't load this event's photos. Check your connection and try again.";
		} finally {
			loading = false;
		}
	}

	/**
	 * The service swallows non-OK responses into an empty list, which is right
	 * for a grid but wrong here — a 403 has to be told apart from "no photos
	 * yet". So the gate is probed directly and the service is used for the
	 * happy path.
	 */
	async function fetchFeed(): Promise<Memory[]> {
		const EVENT_URL = import.meta.env.VITE_EVENT_API_URL;
		const token = localStorage.getItem('auth_token');
		try {
			const res = await fetch(`${EVENT_URL}/api/v1/events/${eventId}/memories?limit=100`, {
				headers: token ? { Authorization: `Bearer ${token}` } : {}
			});
			if (res.status === 403 || res.status === 401) {
				const body = await res.json().catch(() => ({}));
				gate = {
					message: body?.message ?? 'These photos are only shared with the people who were there.',
					code: body?.code ?? 'ATTENDEES_ONLY'
				};
				return [];
			}
			if (!res.ok) {
				// A 5xx is neither a permission answer nor an empty gallery.
				// Surface it so the page can offer a retry.
				throw new Error(`Memories feed returned ${res.status}`);
			}
			const json = await res.json();
			return json?.data ?? [];
		} catch (err) {
			// A network failure is neither a permission answer nor an empty
			// gallery. `getMemories` is deliberately NOT used as a fallback here:
			// it folds every failure into `[]`, which would put "be the first to
			// share a memory" in front of a guest whose photos simply didn't load.
			throw err;
		}
	}

	onMount(load);

	async function handleFiles(event: Event) {
		const input = event.target as HTMLInputElement;
		const files = Array.from(input.files ?? []);
		if (files.length === 0) return;

		uploading = true;
		uploadError = '';
		uploadNotice = '';
		let uploaded = 0;
		let pendingApproval = false;

		// Sequential, not parallel: the server caps uploads per attendee, and a
		// parallel burst would race past the cap check and then fail some of
		// them halfway through with no clear message.
		for (const file of files) {
			try {
				const res = await uploadMemory(eventId, file);
				uploaded++;
				pendingApproval = pendingApproval || res.pendingApproval;
			} catch (err) {
				uploadError = memoryErrorCopy(err);
				break;
			}
		}

		if (uploaded > 0) {
			uploadNotice = pendingApproval
				? `Thanks! ${uploaded} photo${uploaded === 1 ? '' : 's'} sent — the host will review ${uploaded === 1 ? 'it' : 'them'} shortly.`
				: `Added ${uploaded} photo${uploaded === 1 ? '' : 's'} 🎉`;
			await load();
		}

		uploading = false;
		input.value = '';
	}

	async function toggleLike(memory: Memory) {
		try {
			const res = await likeMemory(eventId, memory.id);
			memories = memories.map((m) =>
				m.id === memory.id ? { ...m, likedByMe: res.liked, likeCount: res.likeCount } : m
			);
		} catch (err) {
			toast.error(memoryErrorCopy(err, 'Could not like this photo.'));
		}
	}

	/** Who took the photo, for dialog copy and image alt text. */
	function creditOf(memory: Memory): string {
		return memory.uploaderName?.trim() || 'a guest';
	}

	function describePhoto(memory: Memory): string {
		const noun = memory.type === 'VIDEO' ? 'Video' : 'Photo';
		return memory.title?.trim() ? `${noun}: ${memory.title.trim()}` : `${noun} by ${creditOf(memory)}`;
	}

	function askReport(memory: Memory) {
		reportTarget = memory;
		reportError = '';
	}

	function cancelReport() {
		if (reporting) return;
		reportTarget = null;
		reportError = '';
	}

	async function submitReport(reason: string) {
		const memory = reportTarget;
		if (!memory || reporting) return;
		reporting = true;
		reportError = '';
		try {
			const res = await reportMemory(eventId, memory.id, reason);
			reportTarget = null;
			if (res.alreadyReported) {
				toast.info('You already reported this photo — the host has it.');
			} else {
				toast.success('Thanks — the host has been notified.');
			}
			// A report can tip the photo over the auto-hide threshold; refetch so
			// the grid matches what everyone else now sees.
			if (res.hidden) await load();
		} catch (err) {
			// Keep the dialog open with the typed reason intact.
			reportError = memoryErrorCopy(err, 'Could not report this photo.');
		} finally {
			reporting = false;
		}
	}

	function askRemove(memory: Memory) {
		removeTarget = memory;
		removeError = '';
	}

	function cancelRemove() {
		if (removing) return;
		removeTarget = null;
		removeError = '';
	}

	async function confirmRemove() {
		const memory = removeTarget;
		if (!memory || removing) return;
		removing = true;
		removeError = '';
		try {
			await deleteMemory(eventId, memory.id);
			memories = memories.filter((m) => m.id !== memory.id);
			removeTarget = null;
			toast.success('Photo removed.');
		} catch (err) {
			removeError = memoryErrorCopy(err, 'Could not remove the photo.');
		} finally {
			removing = false;
		}
	}
</script>

<svelte:head>
	<title>Memories · Rondwell</title>
</svelte:head>

<div>
	<div class="mb-6 flex flex-wrap items-start justify-between gap-3">
		<div>
			<h2 class="text-xl font-semibold" style="color: {themeColor.text};">Memories</h2>
			<p class="mt-1 text-sm" style="color: {themeColor.lightText};">
				Photos from the people who were there.
			</p>
		</div>

		{#if !gate && $isAuthenticated}
			<button
				type="button"
				on:click={() => fileInput?.click()}
				disabled={uploading}
				class="flex min-h-[44px] items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
			>
				<Icon icon={uploading ? 'mdi:loading' : 'mdi:camera-plus-outline'} class="h-4 w-4 {uploading ? 'animate-spin' : ''}" />
				{uploading ? 'Adding…' : 'Add your photos'}
			</button>
			<input
				bind:this={fileInput}
				type="file"
				accept="image/*,video/*"
				multiple
				class="hidden"
				on:change={handleFiles}
			/>
		{/if}
	</div>

	{#if uploadNotice}
		<div
			class="mb-4 flex items-center gap-2 rounded-xl px-4 py-3 text-sm"
			style="background-color: {themeColor.cover}; color: {themeColor.text};"
		>
			<Icon icon="mdi:check-circle-outline" class="h-4 w-4 flex-shrink-0" />
			<span>{uploadNotice}</span>
		</div>
	{/if}
	{#if uploadError}
		<div class="mb-4 flex items-start gap-2 rounded-xl bg-[#FDECEC] px-4 py-3 text-sm text-[#D92D20]">
			<Icon icon="mdi:alert-circle-outline" class="mt-0.5 h-4 w-4 flex-shrink-0" />
			<span>{uploadError}</span>
		</div>
	{/if}

	{#if loading}
		<div class="columns-2 gap-3 sm:columns-3 lg:columns-4">
			{#each Array(8) as _}
				<div
					class="mb-3 h-40 animate-pulse rounded-2xl"
					style="background-color: {themeColor.cover};"
				></div>
			{/each}
		</div>
	{:else if gate}
		<!-- Not an error: a deliberate privacy decision by the host, explained. -->
		<div
			class="rounded-2xl p-10 text-center"
			style="background-color: {themeColor.cover};"
		>
			<div
				class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full"
				style="background-color: {themeColor.smallCover};"
			>
				<Icon icon="mdi:lock-outline" class="h-7 w-7" style="color: {themeColor.text};" />
			</div>
			<h3 class="mb-1 text-lg font-semibold" style="color: {themeColor.text};">
				{gate.code === 'MEMORIES_DISABLED' ? 'No shared photos here' : 'Guests only'}
			</h3>
			<p class="mx-auto max-w-sm text-sm" style="color: {themeColor.lightText};">
				{gate.message}
			</p>
			{#if gate.code === 'ATTENDEES_ONLY' || gate.code === 'AUTH_REQUIRED'}
				<a
					href="/event-page/{eventId}"
					class="mt-5 inline-flex rounded-full px-5 py-2 text-sm font-medium transition-opacity hover:opacity-90"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
				>
					{gate.code === 'AUTH_REQUIRED' ? 'Sign in' : 'Register for this event'}
				</a>
			{/if}
		</div>
	{:else if loadError}
		<div class="rounded-2xl p-10 text-center" style="background-color: {themeColor.cover};" role="alert">
			<div
				class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full"
				style="background-color: {themeColor.smallCover};"
			>
				<Icon icon="mdi:cloud-alert-outline" class="h-7 w-7" style="color: {themeColor.text};" />
			</div>
			<h3 class="mb-1 text-lg font-semibold" style="color: {themeColor.text};">
				Photos are unavailable right now
			</h3>
			<p class="mx-auto max-w-sm text-sm" style="color: {themeColor.lightText};">{loadError}</p>
			<button
				type="button"
				on:click={load}
				class="mt-5 inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-5 py-2 text-sm font-medium transition-opacity hover:opacity-90"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
			>
				<Icon icon="mdi:refresh" class="h-4 w-4" /> Try again
			</button>
		</div>
	{:else if memories.length === 0}
		<div class="rounded-2xl p-10 text-center" style="background-color: {themeColor.cover};">
			<div
				class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full"
				style="background-color: {themeColor.smallCover};"
			>
				<Icon icon="mdi:camera-outline" class="h-7 w-7" style="color: {themeColor.text};" />
			</div>
			<h3 class="mb-1 text-lg font-semibold" style="color: {themeColor.text};">
				Be the first to share a memory
			</h3>
			<p class="mx-auto max-w-sm text-sm" style="color: {themeColor.lightText};">
				Got photos from the day? Add them here so everyone gets the moments they missed.
			</p>
		</div>
	{:else}
		<!-- Masonry via CSS columns — no JS layout pass, and it reflows for free. -->
		<div class="columns-2 gap-3 sm:columns-3 lg:columns-4">
			{#each memories as memory, i (memory.id)}
				<div class="group relative mb-3 break-inside-avoid overflow-hidden rounded-2xl">
					<button
						type="button"
						class="block w-full"
						aria-label="Open {describePhoto(memory)}"
						on:click={() => {
							viewerIndex = i;
							viewerOpen = true;
						}}
					>
						{#if memory.type === 'VIDEO'}
							<div
								class="flex h-40 w-full items-center justify-center"
								style="background-color: {themeColor.smallCover};"
							>
								<Icon icon="mdi:play-circle-outline" class="h-10 w-10" style="color: {themeColor.text};" />
							</div>
						{:else}
							<img
								src={memory.thumbnailUrl || memory.url}
								alt={memory.title || `Photo by ${memory.uploaderName}`}
								class="w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
								loading="lazy"
							/>
						{/if}
					</button>

					{#if memory.moderationStatus === 'PENDING'}
						<!-- Only the uploader ever sees this — the feed hides other
						     people's pending items server-side. -->
						<span class="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
							Awaiting review
						</span>
					{/if}

					<div class="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2.5">
						<div class="pointer-events-auto flex items-center gap-2">
							{#if memory.uploaderAvatarUrl}
								<img src={memory.uploaderAvatarUrl} alt="" class="h-6 w-6 rounded-full object-cover" />
							{:else}
								<span class="flex h-6 w-6 items-center justify-center rounded-full bg-white/25 text-[10px] font-medium text-white">
									{(memory.uploaderName || 'G').charAt(0).toUpperCase()}
								</span>
							{/if}
							<span class="flex-1 truncate text-xs font-medium text-white">{memory.uploaderName}</span>

							<button
								type="button"
								on:click|stopPropagation={() => toggleLike(memory)}
								class="flex min-h-[32px] items-center gap-1 rounded-full bg-white/20 px-2 py-1 text-[11px] text-white backdrop-blur-sm transition-colors hover:bg-white/30"
								aria-label={memory.likedByMe ? 'Unlike this photo' : 'Like this photo'}
								aria-pressed={memory.likedByMe}
							>
								<Icon
									icon={memory.likedByMe ? 'mdi:heart' : 'mdi:heart-outline'}
									class="h-3.5 w-3.5 {memory.likedByMe ? 'text-[#FF4D6D]' : ''}"
								/>
								{memory.likeCount || ''}
							</button>

							{#if memory.isMine}
								<button
									type="button"
									on:click|stopPropagation={() => askRemove(memory)}
									class="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-sm transition-colors hover:bg-white/30"
									aria-label="Remove my photo"
								>
									<Icon icon="mdi:trash-can-outline" class="h-3.5 w-3.5" />
								</button>
							{:else}
								<!-- Visible on touch screens and on keyboard focus too — a
								     hover-only control is unreachable for both. -->
								<button
									type="button"
									on:click|stopPropagation={() => askReport(memory)}
									class="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-sm transition-all hover:bg-white/30 focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
									aria-label="Report this photo"
								>
									<Icon icon="mdi:flag-outline" class="h-3.5 w-3.5" />
								</button>
							{/if}
						</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

<MediaViewer
	bind:open={viewerOpen}
	bind:index={viewerIndex}
	items={viewerItems}
	theme={themeColor}
	on:close={() => (viewerOpen = false)}
/>

<!-- One dialog of each kind for the whole grid, driven by its target. -->
<PromptModal
	open={reportTarget !== null}
	title="Report this photo?"
	message={reportTarget
		? `The host will review this ${reportTarget.type === 'VIDEO' ? 'video' : 'photo'} from ${creditOf(reportTarget)}. They won't see that the report came from you.`
		: ''}
	label="What's wrong with it?"
	placeholder="Tell the host what's wrong…"
	presets={REPORT_REASONS}
	required
	maxLength={300}
	confirmLabel={reporting ? 'Reporting…' : 'Send report'}
	busy={reporting}
	{themeColor}
	errorMessage={reportError || null}
	onSubmit={submitReport}
	onCancel={cancelReport}
/>

<ConfirmModal
	open={removeTarget !== null}
	title="Remove your photo?"
	message="It disappears from this event's gallery for everyone, including any likes it had."
	detail="This cannot be undone. You can upload it again while uploads are open."
	confirmLabel={removing ? 'Removing…' : 'Remove photo'}
	cancelLabel="Keep it"
	danger
	busy={removing}
	{themeColor}
	errorMessage={removeError || null}
	onConfirm={confirmRemove}
	onCancel={cancelRemove}
/>
