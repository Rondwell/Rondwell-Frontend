<script lang="ts">
	/**
	 * Account-wide notification preferences (audit P0-2 / P0-3).
	 *
	 * Backed by GET / PUT /api/v1/notifications/preferences in the notification
	 * service, which also enforces them at send time. One set of preferences
	 * per Rondwell account: each screen passes the audiences it cares about and
	 * only those topics are shown, but saving here changes them for every
	 * profile. Edits stay local until Save, and "saved" is only reported once
	 * the server has confirmed.
	 *
	 * There is no SMS section: the notification service only sends SMS for
	 * sign-up and sign-in codes, so an SMS switch here would control nothing.
	 */
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import {
		getNotificationPreferences,
		updateNotificationPreferences,
		type NotificationAudience,
		type NotificationPreferenceChannel,
		type NotificationPreferences,
		type NotificationPreferencesPatch,
		type NotificationPreferenceTopic
	} from '$lib/services/notification.services';
	import { authState } from '$lib/stores/auth.store';
	import { toast } from '$lib/stores/toast.store';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	interface Props {
		/** Which topics to show, in group order. Use 'GENERAL' for Rondwell-wide mail. */
		audiences: NotificationAudience[];
		heading?: string;
		description?: string;
	}

	let {
		audiences,
		heading = 'Notifications',
		description = 'Choose which updates Rondwell sends you, and where.'
	}: Props = $props();

	const uid = $props.id();

	const GROUP_LABELS: Record<NotificationAudience, string> = {
		ATTENDEE: 'Events you attend',
		ORGANIZER: 'Events you host',
		SPEAKER: 'Speaking',
		VENDOR: 'Vendor work',
		EXHIBITOR: 'Exhibiting',
		GENERAL: 'From Rondwell'
	};

	type TopicDraft = { email: boolean | null; inApp: boolean | null };
	type SwitchOptions = {
		on: boolean;
		onToggle: () => void;
		label?: string;
		labelledby?: string;
		describedby?: string;
		disabled?: boolean;
	};

	/** Last state confirmed by the server. */
	let saved = $state<NotificationPreferences | null>(null);
	let loading = $state(true);
	let loadError = $state('');
	let saving = $state(false);
	let saveError = $state('');
	let draftInApp = $state(true);
	let draftTopics = $state<Record<string, TopicDraft>>({});

	const accountEmail = $derived($authState.user?.email ?? '');

	const visibleTopics = $derived(
		saved ? saved.topics.filter((t) => t.audiences.some((a) => audiences.includes(a))) : []
	);

	/** Each topic is listed once, under the first requested audience it belongs to. */
	const groups = $derived.by(() => {
		const placed = new Set<string>();
		const out: { audience: NotificationAudience; topics: NotificationPreferenceTopic[] }[] = [];
		for (const audience of audiences) {
			const topics = visibleTopics.filter((t) => !placed.has(t.key) && t.audiences.includes(audience));
			for (const t of topics) placed.add(t.key);
			if (topics.length > 0) out.push({ audience, topics });
		}
		return out;
	});

	/** Only what changed on this screen, so other screens' topics are never touched. */
	const patch = $derived.by((): NotificationPreferencesPatch => {
		const next: NotificationPreferencesPatch = {};
		if (!saved) return next;
		if (draftInApp !== saved.inAppEnabled) next.inAppEnabled = draftInApp;
		const topics: NonNullable<NotificationPreferencesPatch['topics']> = {};
		for (const topic of visibleTopics) {
			const draft = draftTopics[topic.key];
			if (!draft) continue;
			const change: Partial<Record<NotificationPreferenceChannel, boolean>> = {};
			if (topic.email !== null && draft.email !== null && draft.email !== topic.email) {
				change.email = draft.email;
			}
			if (topic.inApp !== null && draft.inApp !== null && draft.inApp !== topic.inApp) {
				change.inApp = draft.inApp;
			}
			if (Object.keys(change).length > 0) topics[topic.key] = change;
		}
		if (Object.keys(topics).length > 0) next.topics = topics;
		return next;
	});

	const dirty = $derived(patch.inAppEnabled !== undefined || patch.topics !== undefined);

	onMount(() => {
		void load();
	});

	async function load() {
		loading = true;
		loadError = '';
		try {
			applyServerState(await getNotificationPreferences());
		} catch (e) {
			loadError = e instanceof Error ? e.message : 'Please try again.';
		} finally {
			loading = false;
		}
	}

	function applyServerState(prefs: NotificationPreferences) {
		saved = prefs;
		resetDraft();
	}

	function resetDraft() {
		if (!saved) return;
		draftInApp = saved.inAppEnabled;
		draftTopics = Object.fromEntries(
			saved.topics.map((t) => [t.key, { email: t.email, inApp: t.inApp }])
		);
		saveError = '';
	}

	function toggleTopic(key: string, channel: NotificationPreferenceChannel) {
		const draft = draftTopics[key];
		if (!draft || draft[channel] === null) return;
		draft[channel] = !draft[channel];
	}

	async function save() {
		if (!dirty || saving) return;
		saving = true;
		saveError = '';
		try {
			applyServerState(await updateNotificationPreferences(patch));
			toast.success('Notification preferences saved.');
		} catch (e) {
			saveError = e instanceof Error ? e.message : 'Could not save your preferences.';
			toast.error(saveError);
		} finally {
			saving = false;
		}
	}
</script>

{#snippet toggle(opts: SwitchOptions)}
	<button
		type="button"
		role="switch"
		aria-checked={opts.on}
		aria-label={opts.label}
		aria-labelledby={opts.labelledby}
		aria-describedby={opts.describedby}
		disabled={opts.disabled}
		onclick={opts.onToggle}
		class="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"
	>
		<span
			class="relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 {opts.on
				? 'bg-[#513BE2]'
				: 'bg-gray-300'}"
			aria-hidden="true"
		>
			<span
				class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 {opts.on
					? 'translate-x-6'
					: 'translate-x-1'}"
			></span>
		</span>
	</button>
{/snippet}

<section
	class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6"
	aria-labelledby="{uid}-title"
>
	<div class="mb-5 flex items-start gap-3">
		<div
			class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 sm:h-10 sm:w-10"
		>
			<Icon icon="mdi:bell-ring-outline" class="text-xl" />
		</div>
		<div class="min-w-0 flex-1">
			<h2 id="{uid}-title" class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">
				{heading}
			</h2>
			<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">{description}</p>
			<p class="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-[#6B6878] sm:text-xs">
				<Icon icon="mdi:account-multiple-outline" class="mt-px shrink-0 text-sm" />
				<span>
					These settings apply to your whole Rondwell account, across all of your profiles.
					{#if accountEmail}Email choices cover mail sent to {accountEmail}.{/if}
				</span>
			</p>
		</div>
	</div>

	{#if loading}
		<p class="sr-only" role="status">Loading notification preferences…</p>
		<div class="space-y-3" aria-hidden="true">
			<div class="h-[68px] animate-pulse rounded-xl bg-gray-100"></div>
			{#each [1, 2, 3] as row (row)}
				<div class="flex animate-pulse items-center justify-between gap-3 rounded-xl border border-gray-100 p-3.5">
					<div class="min-w-0 flex-1 space-y-1.5">
						<div class="h-3.5 w-40 max-w-full rounded bg-gray-200"></div>
						<div class="h-3 w-64 max-w-full rounded bg-gray-100"></div>
					</div>
					<div class="h-6 w-11 shrink-0 rounded-full bg-gray-200"></div>
					<div class="h-6 w-11 shrink-0 rounded-full bg-gray-200"></div>
				</div>
			{/each}
		</div>
	{:else if loadError || !saved}
		<InlineRetry
			message="We couldn't load your notification preferences."
			detail={loadError}
			onRetry={load}
		/>
	{:else}
		<!-- In-app master switch -->
		<div
			class="flex items-center justify-between gap-3 rounded-xl border border-gray-200/80 bg-[#FAFAFC] py-1.5 pr-1.5 pl-3.5"
		>
			<div class="min-w-0 py-1.5">
				<p id="{uid}-inapp-label" class="text-sm font-semibold text-[#17161E]">In-app notifications</p>
				<p id="{uid}-inapp-desc" class="mt-0.5 text-xs text-[#6B6878]">
					Show updates in your Rondwell notifications feed. Turning this off does not stop email.
				</p>
			</div>
			{@render toggle({
				on: draftInApp,
				onToggle: () => (draftInApp = !draftInApp),
				labelledby: `${uid}-inapp-label`,
				describedby: `${uid}-inapp-desc`,
				disabled: saving
			})}
		</div>

		{#if !draftInApp}
			<p id="{uid}-inapp-off" class="mt-2 text-xs text-[#6B6878]">
				In-app notifications are off. Turn them on to choose which topics appear in your feed.
			</p>
		{/if}

		{#if groups.length === 0}
			<p class="mt-5 text-sm text-[#6B6878]">There are no optional notifications for this profile.</p>
		{/if}

		{#each groups as group (group.audience)}
			<div class="mt-6">
				<div class="mb-2 flex items-end justify-between gap-3">
					<h3 class="text-xs font-semibold tracking-wider text-[#6B6878] uppercase">
						{GROUP_LABELS[group.audience]}
					</h3>
					<div
						class="hidden w-[112px] shrink-0 grid-cols-2 text-center text-[11px] font-semibold text-[#6B6878] sm:grid"
						aria-hidden="true"
					>
						<span>Email</span>
						<span>In-app</span>
					</div>
				</div>
				<ul class="divide-y divide-gray-100 rounded-xl border border-gray-200/80">
					{#each group.topics as topic (topic.key)}
						{@const draft = draftTopics[topic.key]}
						<li
							class="flex flex-col gap-1 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
						>
							<div class="min-w-0 sm:py-1">
								<p class="text-sm font-medium text-[#17161E]">{topic.label}</p>
								<p class="mt-0.5 text-xs text-[#6B6878]">{topic.description}</p>
							</div>
							<div class="grid w-full grid-cols-2 gap-2 sm:w-[112px] sm:shrink-0 sm:gap-0">
								<div class="flex items-center gap-1 sm:justify-center">
									<span class="text-xs text-[#6B6878] sm:hidden">Email</span>
									{#if draft && draft.email !== null}
										{@render toggle({
											on: draft.email,
											onToggle: () => toggleTopic(topic.key, 'email'),
											label: `${topic.label}: email`,
											disabled: saving
										})}
									{:else}
										<span class="flex min-h-[44px] items-center text-[11px] text-[#9A97A8]">In-app only</span>
									{/if}
								</div>
								<div class="flex items-center gap-1 sm:justify-center">
									<span class="text-xs text-[#6B6878] sm:hidden">In-app</span>
									{#if draft && draft.inApp !== null}
										{@render toggle({
											on: draft.inApp,
											onToggle: () => toggleTopic(topic.key, 'inApp'),
											label: `${topic.label}: in-app`,
											describedby: draftInApp ? undefined : `${uid}-inapp-off`,
											disabled: saving || !draftInApp
										})}
									{:else}
										<span class="flex min-h-[44px] items-center text-[11px] text-[#9A97A8]">Email only</span>
									{/if}
								</div>
							</div>
						</li>
					{/each}
				</ul>
			</div>
		{/each}

		<!-- Mandatory mail: read-only -->
		<div class="mt-6 rounded-xl border border-dashed border-gray-200 bg-[#FAFAFC] p-3.5 sm:p-4">
			<h3 class="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-[#6B6878] uppercase">
				<Icon icon="mdi:lock-outline" class="text-sm" />
				Always sent
			</h3>
			<p class="mt-1 text-xs leading-relaxed text-[#6B6878]">
				Rondwell always emails you about these, whatever you choose above. Some also appear in your
				notifications feed while in-app notifications are on; sign-in and security codes are only
				ever sent by email.
			</p>
			<ul class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
				{#each saved.alwaysOn as item (item.label)}
					<li class="rounded-lg bg-white px-3 py-2.5 ring-1 ring-gray-200/70">
						<p class="text-sm font-medium text-[#17161E]">{item.label}</p>
						<p class="mt-0.5 text-[11px] leading-relaxed text-[#6B6878]">{item.description}</p>
					</li>
				{/each}
			</ul>
		</div>

		<!-- Save / discard -->
		<div class="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
			<p class="min-h-[1rem] text-xs sm:mr-auto" aria-live="polite">
				{#if saveError}
					<span class="font-medium text-red-600">{saveError}</span>
				{:else if dirty}
					<span class="text-[#6B6878]">You have unsaved changes.</span>
				{/if}
			</p>
			<button
				type="button"
				onclick={resetDraft}
				disabled={!dirty || saving}
				class="min-h-[44px] rounded-xl bg-gray-100 px-4 py-2.5 text-sm font-medium text-[#17161E] transition hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-50"
			>
				Discard changes
			</button>
			<button
				type="button"
				onclick={save}
				disabled={!dirty || saving}
				class="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#17161E] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:cursor-not-allowed disabled:opacity-50"
			>
				{#if saving}
					<Icon icon="mdi:loading" class="animate-spin text-base" />
					Saving...
				{:else}
					Save preferences
				{/if}
			</button>
		</div>
	{/if}
</section>
