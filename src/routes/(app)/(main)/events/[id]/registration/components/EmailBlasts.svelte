<script lang="ts">
	import { cancelEventBlast, getBlastQuota, getEventBlasts, sendBlastNow, updateEvent, type EmailQuota } from '$lib/services/event.services';
	import {
		getEventEmailSettings,
		type EventEmailSettings,
		type FeedbackSummary
	} from '$lib/services/eventEmailSettings.services';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import SendPostModal from '../../components/SendPostModal.svelte';
	import EventEmailsModal from './modal/EventEmailsModal.svelte';
	import PostEventFeedbackModal from './modal/PostEventFeedbackModal.svelte';

	export let eventId = '';
	export let eventData: any = null;

	let showSendPostModal = false;
	let blasts: any[] = [];
	let blastsLoading = true;
	/**
	 * Plan-resolved email allowance. `limit: -1` means unlimited. Starts null so
	 * the widget shows "—" instead of a guessed FREE allowance while loading.
	 */
	let quota: EmailQuota | null = null;
	/** Load failures are kept apart so neither reads as "no blasts" / "checking…" forever. */
	let blastsError = '';
	let quotaError = false;
	let actionLoading = '';

	$: eventTitle = eventData?.title ?? 'Untitled Event';
	$: isUnlimited = quota?.unlimited === true;
	$: emailsRemaining = quota
		? isUnlimited
			? Number.POSITIVE_INFINITY
			: Math.max(0, quota.limit - quota.used)
		: null;
	$: usedPercent = quota && !isUnlimited && quota.limit > 0
		? Math.min((quota.used / quota.limit) * 100, 100)
		: 0;
	$: scheduledBlasts = blasts.filter((b) => b.status === 'SCHEDULED');
	$: sentBlasts = blasts.filter((b) => b.status === 'SENT');
	$: sendingBlasts = blasts.filter((b) => b.status === 'SENDING');
	$: failedBlasts = blasts.filter((b) => b.status === 'FAILED');

	onMount(() => { loadData(); loadEmailSettings(); });

	async function loadData() {
		blastsLoading = true;
		blastsError = '';
		quotaError = false;
		// Settled separately: a quota hiccup should not hide the blast history,
		// and a failed history must not render as the "Send Marketings" empty state.
		const [blastResult, quotaResult] = await Promise.allSettled([
			getEventBlasts(eventId, { limit: '50' }),
			getBlastQuota(eventId),
		]);
		if (blastResult.status === 'fulfilled') {
			blasts = blastResult.value.blasts || [];
		} else {
			reportNonFatal('email-blasts:list', blastResult.reason, { eventId });
			blastsError = blastResult.reason?.message || 'Could not load your blasts.';
		}
		if (quotaResult.status === 'fulfilled') {
			// An unresolved plan is "unknown", not a guessed FREE allowance.
			quota = quotaResult.value.resolved ? quotaResult.value : null;
		} else {
			reportNonFatal('email-blasts:quota', quotaResult.reason, { eventId });
			quota = null;
			quotaError = true;
		}
		blastsLoading = false;
	}

	async function handleCancel(blastId: string) {
		actionLoading = blastId;
		try { await cancelEventBlast(eventId, blastId); loadData(); }
		catch (e: any) {
			console.error(e);
			toast.error(e?.message || 'Could not cancel that blast.');
		}
		finally { actionLoading = ''; }
	}

	async function handleSendNow(blastId: string) {
		actionLoading = blastId;
		try { await sendBlastNow(eventId, blastId); loadData(); }
		catch (e: any) {
			console.error(e);
			toast.error(e?.message || 'Could not send that blast.');
		}
		finally { actionLoading = ''; }
	}

	function getStatusClass(status: string): string {
		switch (status) {
			case 'SENT': return 'bg-[#E3F4E1] text-[#3CBD2C]';
			case 'SCHEDULED': return 'bg-[#E2E8FC] text-[#146AEB]';
			case 'SENDING': return 'bg-[#FFF8E1] text-[#EAAB26]';
			case 'FAILED': return 'bg-[#FDEAEA] text-[#E53935]';
			case 'CANCELLED': return 'bg-[#EBECED] text-[#616265]';
			default: return 'bg-[#EBECED] text-[#616265]';
		}
	}

	function formatDate(d: string): string {
		if (!d) return '';
		return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
	}

	// ── System messages ──────────────────────────────────────────────────
	//
	// The registration toggle previously flipped a local variable and nothing
	// else — the switch moved, the setting did not. It now writes through to
	// the event like the identical control on the Tickets tab.
	//
	// It is also derived from the prop rather than seeded once from it: the field
	// was absent from the event serializer until recently, so the `?? true`
	// fallback was the only value the switch ever showed and it read "on" while
	// the server held `false`. `notifyChoice` holds the organizer's own click so
	// a parent refetch landing mid-save cannot snap the switch back under them.
	let notifyChoice: boolean | null = null;
	$: notifyOnRegistration = notifyChoice ?? eventData?.notifyOrganizerOnRegistration ?? true;
	let notifySaving = false;

	async function toggleRegistrationNotice() {
		if (notifySaving) return;
		const next = !notifyOnRegistration;
		notifyChoice = next;
		notifySaving = true;
		try {
			await updateEvent(eventId, { notifyOrganizerOnRegistration: next });
			if (eventData) eventData.notifyOrganizerOnRegistration = next;
		} catch (e: any) {
			// Put the switch back where the server still has it rather than lie
			// about the state, and say why it moved back.
			notifyChoice = null;
			toast.error(e?.message || 'Could not update the registration notification.');
		} finally {
			notifySaving = false;
		}
	}

	// Automated email settings — loaded lazily so this tab stays cheap for the
	// organizers who never open either panel.
	let showEventEmailsModal = false;
	let showFeedbackModal = false;
	let emailSettings: EventEmailSettings | null = null;
	let feedbackSummary: FeedbackSummary | null = null;
	let emailSettingsError = false;
	let emailSettingsLoading = false;

	async function loadEmailSettings() {
		emailSettingsLoading = true;
		try {
			const data = await getEventEmailSettings(eventId);
			emailSettings = data.settings;
			feedbackSummary = data.feedbackSummary;
			emailSettingsError = false;
		} catch (e) {
			// Never block the tab, but don't let the generic copy pass for the
			// real state either: "Schedule" on a feedback email that already
			// went out would be wrong. Both panels load their own settings.
			reportNonFatal('email-blasts:email-settings', e, { eventId });
			emailSettingsError = true;
		} finally {
			emailSettingsLoading = false;
		}
	}

	/** "3 reminders on · thank-you on" — the state, not a restatement of the title. */
	$: reminderSummary = (() => {
		if (!emailSettings) return 'Reminders before the event and a thank-you after it.';
		const active = emailSettings.remindersEnabled
			? emailSettings.reminders.filter((r) => r.enabled).length
			: 0;
		const parts = [
			active === 0 ? 'No reminders' : `${active} reminder${active === 1 ? '' : 's'} on`,
			emailSettings.thankYou?.enabled ? 'thank-you on' : 'thank-you off'
		];
		return parts.join(' · ');
	})();

	$: feedbackStatus = (() => {
		if (feedbackSummary && feedbackSummary.total > 0) {
			const avg = feedbackSummary.averageRating?.toFixed(1) ?? '—';
			return `${feedbackSummary.total} response${feedbackSummary.total === 1 ? '' : 's'} · ${avg}/5 average`;
		}
		if (emailSettings?.feedback?.sentAt) return 'Sent — waiting on responses.';
		if (emailSettings?.feedback?.enabled && emailSettings.feedback.scheduledAt) {
			return `Scheduled for ${formatDate(emailSettings.feedback.scheduledAt)}`;
		}
		return 'Schedule a feedback email after the event.';
	})();

	/**
	 * The create-time "Post Event Feedback" card only sets a flag on the event,
	 * and nothing reads it: the survey goes out solely from
	 * `EventEmailSettings.feedback`, which this screen is the only writer of, and
	 * which needs a send time in the future. So an organizer who asked for
	 * feedback at creation gets none unless they also pick a date here — and
	 * once the event is long over the responses are unrecoverable. Say so while
	 * a date can still be chosen.
	 */
	$: feedbackUnscheduled =
		eventData?.postEventFeedbackEnabled === true &&
		!emailSettingsError &&
		!!emailSettings &&
		!emailSettings.feedback?.enabled &&
		!emailSettings.feedback?.sentAt;

	$: eventHasEnded = eventData?.endDateTime
		? new Date(eventData.endDateTime).getTime() < Date.now()
		: false;

	$: feedbackActionLabel = emailSettings?.feedback?.sentAt
		? 'View'
		: emailSettings?.feedback?.enabled
			? 'Edit'
			: emailSettingsError
				? 'Open'
				: feedbackUnscheduled
					? 'Pick a date'
					: 'Schedule';
</script>

<div class="max-w-4xl">
	<!-- Send Marketing Input -->
	<button type="button" aria-haspopup="dialog" on:click={() => (showSendPostModal = true)} class="mb-6 flex w-full items-center gap-3 rounded-xl bg-[#FDFDFD] px-4 py-3.5 shadow-sm transition hover:bg-[#F9F9F9]">
		<div class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-[#DB3EC6] to-[#513BE2]">
			<Icon icon="mdi:send-variant" class="h-4 w-4 text-white" />
		</div>
		<span class="text-sm text-[#B9BABA]">Send a Marketing to your attendees...</span>
	</button>

	<!-- Quota Bar — blasts, newsletters and attendee invitations share this pool -->
	<div class="mb-6 rounded-xl border border-gray-100 bg-[#FDFDFD] p-4 shadow-sm">
		<div class="flex items-center justify-between text-xs">
			<div class="flex items-center gap-1.5">
				<Icon icon="mdi:email-outline" class="text-sm text-[#A5A6A6]" />
				<span class="text-[#666769]">Monthly email limit{quota ? ` (${quota.tier})` : ''}</span>
			</div>
			<span class="font-medium text-gray-800">
				{#if !quota}
					—
				{:else if isUnlimited}
					{quota.used.toLocaleString()} used · Unlimited
				{:else}
					{quota.used.toLocaleString()} / {quota.limit.toLocaleString()} used
				{/if}
			</span>
		</div>
		{#if quota && !isUnlimited}
			<div class="mt-2 h-1.5 w-full rounded-full bg-gray-200">
				<div
					class="h-1.5 rounded-full transition-all {(emailsRemaining ?? 0) > 50
						? 'bg-green-400'
						: (emailsRemaining ?? 0) > 10
							? 'bg-yellow-400'
							: 'bg-red-400'}"
					style="width: {usedPercent}%;"
				></div>
			</div>
		{/if}
		<div class="mt-1.5 flex items-center justify-between text-xs text-[#A5A6A6]">
			<span>
				{#if quotaError}
					<InlineRetry compact message="Allowance unavailable" retrying={blastsLoading} onRetry={loadData} />
				{:else if !quota}
					{blastsLoading ? 'Checking your allowance…' : "Your allowance isn't available right now."}
				{:else if isUnlimited}
					Unlimited emails on your plan
				{:else}
					{(emailsRemaining ?? 0).toLocaleString()} emails remaining
				{/if}
			</span>
			{#if quota?.tier === 'FREE'}<a href="/subscription" class="text-pink-600 hover:underline">Upgrade Plan</a>{/if}
		</div>
	</div>

	{#if blastsError && !blastsLoading}
		<!-- Shown instead of the lists: stale rows (or the "Send Marketings"
		     empty state) would misreport what has been scheduled or sent. -->
		<InlineRetry
			class="mb-6"
			message="Couldn't load your blasts"
			detail={blastsError}
			onRetry={loadData}
		/>
	{:else}
	<!-- Scheduled Blasts -->
	{#if scheduledBlasts.length > 0}
		<div class="mb-6">
			<h2 class="mb-3 flex items-center gap-2 text-lg font-medium text-gray-900">
				<Icon icon="mdi:clock-outline" class="text-[#146AEB]" /> Scheduled
				<span class="rounded-full bg-[#E2E8FC] px-2 py-0.5 text-xs text-[#146AEB]">{scheduledBlasts.length}</span>
			</h2>
			<div class="space-y-2">
				{#each scheduledBlasts as blast}
					<div class="flex items-center gap-3 rounded-xl bg-[#FDFDFD] px-4 py-3 shadow-sm">
						<div class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#E2E8FC]">
							<Icon icon="mdi:clock-outline" class="h-4 w-4 text-[#146AEB]" />
						</div>
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm font-medium text-gray-800">{blast.subject}</p>
							<p class="text-xs text-gray-400">{blast.recipientCount} recipients · Scheduled for {formatDate(blast.scheduledAt)}</p>
						</div>
						<div class="flex flex-shrink-0 items-center gap-2">
							<button type="button" on:click={() => handleSendNow(blast._id)} disabled={actionLoading === blast._id}
								class="relative rounded-lg bg-gray-800 px-3 py-1.5 text-[10px] font-medium text-white transition hover:bg-gray-700 disabled:opacity-50 after:absolute after:inset-x-0 after:-inset-y-2">
								{actionLoading === blast._id ? '...' : 'Send Now'}
							</button>
							<button type="button" on:click={() => handleCancel(blast._id)} disabled={actionLoading === blast._id}
								class="relative rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[10px] font-medium text-gray-600 transition hover:bg-gray-50 disabled:opacity-50 after:absolute after:inset-x-0 after:-inset-y-2">
								Cancel
							</button>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Sending Blasts -->
	{#if sendingBlasts.length > 0}
		<div class="mb-6">
			{#each sendingBlasts as blast}
				<div class="flex items-center gap-3 rounded-xl bg-[#FFF8E1] px-4 py-3">
					<Icon icon="mdi:loading" class="h-5 w-5 animate-spin text-[#EAAB26]" />
					<div class="min-w-0 flex-1">
						<p class="truncate text-sm font-medium text-gray-800">{blast.subject}</p>
						<p class="text-xs text-[#EAAB26]">Sending to {blast.recipientCount} recipients...</p>
					</div>
				</div>
			{/each}
		</div>
	{/if}

	<!-- Send Marketings Card (empty state) -->
	{#if blasts.length === 0 && !blastsLoading}
		<div class="mb-8 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-gray-200 bg-[#FDFDFD] px-6 py-8 text-center">
			<h3 class="text-lg font-medium text-gray-800">Send Marketings</h3>
			<p class="max-w-md text-sm text-[#B9BABA]">Share updates with your attendees via email, SMS, and push notifications.</p>
			<div class="mt-2 flex -space-x-2">
				<div class="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#E2E8FC]"><Icon icon="mdi:send" class="h-4 w-4 text-[#146AEB]" /></div>
				<div class="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#F2E4F8]"><Icon icon="mdi:account-group" class="h-4 w-4 text-[#AB46DD]" /></div>
				<div class="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#FDEAEA]"><Icon icon="mdi:star-four-points" class="h-4 w-4 text-[#E53935]" /></div>
			</div>
		</div>
	{/if}

	<!-- Sent Blasts -->
	{#if sentBlasts.length > 0 || failedBlasts.length > 0}
		<div class="mb-6">
			<h2 class="mb-3 text-lg font-medium text-gray-900">Sent Blasts</h2>
			<div class="space-y-2">
				{#each [...sentBlasts, ...failedBlasts] as blast}
					<div class="flex items-center gap-3 rounded-xl bg-[#FDFDFD] px-4 py-3 shadow-sm">
						<div class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full {blast.status === 'SENT' ? 'bg-[#E3F4E1]' : 'bg-[#FDEAEA]'}">
							<Icon icon={blast.status === 'SENT' ? 'mdi:check-circle' : 'mdi:alert-circle'} class="h-4 w-4 {blast.status === 'SENT' ? 'text-[#3CBD2C]' : 'text-[#E53935]'}" />
						</div>
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm font-medium text-gray-800">{blast.subject}</p>
							<p class="text-xs text-gray-400">
								{blast.recipientCount} recipients · {formatDate(blast.sentAt || blast.createdAt)}
								{#if blast.openCount > 0}
									<span class="ml-1 text-[#146AEB]">· {blast.openCount} opens</span>
								{/if}
							</p>
						</div>
						<span class="flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium {getStatusClass(blast.status)}">{blast.status}</span>
					</div>
				{/each}
			</div>
		</div>
	{/if}
	{/if}

	<!-- Loading -->
	{#if blastsLoading}
		<div class="space-y-3">
			{#each Array(3) as _}
				<div class="flex animate-pulse items-center gap-3 rounded-xl bg-[#FDFDFD] px-4 py-3">
					<div class="h-9 w-9 rounded-full bg-gray-200"></div>
					<div class="flex-1"><div class="h-4 w-48 rounded bg-gray-200"></div><div class="mt-1 h-3 w-32 rounded bg-gray-200"></div></div>
				</div>
			{/each}
		</div>
	{/if}

	<!-- System Messages -->
	<div class="mt-8 border-t border-gray-200 pt-6">
		<h2 class="mb-1 text-xl font-medium text-gray-900">System Messages</h2>
		<p class="mb-4 text-xs text-[#B9BABA]">
			Emails Rondwell sends for you, automatically. Nothing here needs you to press send.
		</p>
		<div class="space-y-3">
			<!-- Registration notification -->
			<div class="flex items-center gap-3 rounded-xl bg-[#FDFDFD] px-4 py-3.5 shadow-sm sm:gap-4">
				<div class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#E2E8FC]">
					<Icon icon="mdi:email-check-outline" class="h-5 w-5 text-[#146AEB]" />
				</div>
				<div class="min-w-0 flex-1">
					<p class="text-sm font-medium text-gray-800">Attendee Registration Notification</p>
					<p class="text-xs text-[#B9BABA]">Email sent to you when an attendee registers.</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={notifyOnRegistration}
					aria-label="Attendee registration notification"
					aria-busy={notifySaving}
					on:click={toggleRegistrationNotice}
					class="relative h-6 w-10 flex-shrink-0 cursor-pointer rounded-full transition-colors duration-300 after:absolute after:-inset-2.5 {notifySaving ? 'opacity-60' : ''}"
					class:bg-gray-300={!notifyOnRegistration}
					class:bg-[#131517]={notifyOnRegistration}
				>
					<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300" class:translate-x-4={notifyOnRegistration}></span>
				</button>
			</div>

			<!-- Event emails: countdown reminders + post-event thank-you -->
			<div class="flex items-center gap-3 rounded-xl bg-[#FDFDFD] px-4 py-3.5 shadow-sm sm:gap-4">
				<div class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#F2E4F8]">
					<Icon icon="mdi:bell-ring-outline" class="h-5 w-5 text-[#AB46DD]" />
				</div>
				<div class="min-w-0 flex-1">
					<p class="text-sm font-medium text-gray-800">Event Emails</p>
					{#if emailSettingsError}
						<InlineRetry
							compact
							message="Current status unavailable"
							retrying={emailSettingsLoading}
							onRetry={loadEmailSettings}
						/>
					{:else}
						<p class="truncate text-xs text-[#B9BABA]">{reminderSummary}</p>
					{/if}
				</div>
				<button
					type="button"
					aria-haspopup="dialog"
					on:click={() => (showEventEmailsModal = true)}
					class="relative flex-shrink-0 rounded-lg bg-[#F0EFF1] px-3 py-1.5 text-xs font-medium text-[#616265] transition hover:bg-[#E4E3E6] after:absolute after:inset-x-0 after:-inset-y-2"
				>
					Manage
				</button>
			</div>

			<!-- Post-event feedback -->
			<div
				class="flex items-center gap-3 rounded-xl px-4 py-3.5 shadow-sm sm:gap-4 {feedbackUnscheduled
					? 'bg-[#FFFCF3] ring-1 ring-[#EBC97A]'
					: 'bg-[#FDFDFD]'}"
			>
				<div class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#FFF7D8]">
					<Icon icon={feedbackUnscheduled ? 'mdi:calendar-alert' : 'mdi:message-star-outline'} class="h-5 w-5 text-[#D79917]" />
				</div>
				<div class="min-w-0 flex-1">
					<p class="text-sm font-medium text-gray-800">Post-Event Feedback</p>
					{#if emailSettingsError}
						<InlineRetry
							compact
							message="Current status unavailable"
							retrying={emailSettingsLoading}
							onRetry={loadEmailSettings}
						/>
					{:else if feedbackUnscheduled}
						<p class="text-xs leading-snug font-medium text-[#946710]">
							You asked for post-event feedback when you created this event — pick a send date.
							{#if eventHasEnded}
								Your event has ended, and attendees answer best within a few days of it.
							{/if}
						</p>
					{:else}
						<p class="truncate text-xs text-[#B9BABA]">{feedbackStatus}</p>
					{/if}
				</div>
				<button
					type="button"
					aria-haspopup="dialog"
					on:click={() => (showFeedbackModal = true)}
					class="relative flex-shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition after:absolute after:inset-x-0 after:-inset-y-2 {feedbackUnscheduled
						? 'bg-gray-900 text-white hover:bg-gray-800'
						: 'bg-[#F0EFF1] text-[#616265] hover:bg-[#E4E3E6]'}"
				>
					{feedbackActionLabel}
				</button>
			</div>
		</div>
	</div>
</div>

<SendPostModal bind:open={showSendPostModal} eventTitle={eventTitle} {quota} onBlastSent={loadData} />

<EventEmailsModal
	bind:open={showEventEmailsModal}
	{eventId}
	{eventTitle}
	eventStart={eventData?.startDateTime ?? null}
	on:saved={(e) => {
		emailSettings = e.detail;
		emailSettingsError = false;
	}}
/>

<PostEventFeedbackModal
	bind:open={showFeedbackModal}
	{eventId}
	{eventTitle}
	eventEnd={eventData?.endDateTime ?? null}
	on:saved={(e) => {
		emailSettings = e.detail;
		loadEmailSettings();
	}}
	on:eventFlagSynced={(e) => {
		// Keeps the prompt above from reappearing after the organizer has
		// deliberately cancelled the survey: the event flag goes false with it.
		if (eventData) eventData.postEventFeedbackEnabled = e.detail;
	}}
/>
