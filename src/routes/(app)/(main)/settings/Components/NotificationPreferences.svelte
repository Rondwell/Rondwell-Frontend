<!-- Notification preferences section. Rendered as a section inside the Account tab. -->
<script lang="ts">
	import Icon from '@iconify/svelte';

	type NotificationSettings = {
		emailReminders: boolean;
		smsReminders: boolean;
		newSessions: boolean;
		eventMarketing: boolean;
		feedbackRequests: boolean;
		feedbackResponses: boolean;
		newGuestRegistered: boolean;
		newSubscriber: boolean;
		eventSubmission: boolean;
		marketingEmails: boolean;
	};

	let notificationSettings: NotificationSettings = {
		emailReminders: true,
		smsReminders: true,
		newSessions: true,
		eventMarketing: true,
		feedbackRequests: true,
		feedbackResponses: true,
		newGuestRegistered: true,
		newSubscriber: true,
		eventSubmission: true,
		marketingEmails: true
	};

	const notificationGroups: {
		title: string;
		items: { key: keyof NotificationSettings; label: string }[];
	}[] = [
		{
			title: 'Events You Attend',
			items: [
				{ key: 'emailReminders', label: 'Email Reminders' },
				{ key: 'smsReminders', label: 'SMS Reminders' },
				{ key: 'newSessions', label: 'New Sessions' },
				{ key: 'eventMarketing', label: 'Event Marketing' },
				{ key: 'feedbackRequests', label: 'Feedback Request' }
			]
		},
		{
			title: 'Events You Host',
			items: [
				{ key: 'feedbackResponses', label: 'Feedback Responses' },
				{ key: 'newGuestRegistered', label: 'New Guest Registered' }
			]
		},
		{
			title: 'Collection You Manage',
			items: [
				{ key: 'newSubscriber', label: 'New Subscriber' },
				{ key: 'eventSubmission', label: 'Event Submission' }
			]
		},
		{
			title: 'Rondwell',
			items: [{ key: 'marketingEmails', label: 'Marketing Emails' }]
		}
	];

	function toggleNotification(key: keyof NotificationSettings) {
		notificationSettings[key] = !notificationSettings[key];
	}
</script>

<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
	<div class="mb-5 flex items-start gap-3">
		<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 sm:h-10 sm:w-10">
			<Icon icon="mdi:bell-ring-outline" class="text-xl" />
		</div>
		<div class="min-w-0 flex-1">
			<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Notifications & Reminders</h2>
			<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
				These preferences apply across all events, Collections, and groups you are part of.
			</p>
		</div>
	</div>

	<div class="space-y-6">
		{#each notificationGroups as group, idx}
			<div class={idx > 0 ? 'border-t border-gray-100 pt-5' : ''}>
				<h3 class="mb-3 text-xs font-semibold tracking-wider text-[#6B6878] uppercase">{group.title}</h3>
				<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
					{#each group.items as item}
						{@const enabled = notificationSettings[item.key]}
						<button
							type="button"
							role="switch"
							aria-checked={enabled}
							on:click={() => toggleNotification(item.key)}
							class="flex min-h-[46px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition {enabled ? 'border-[#513BE2]/25 bg-[#513BE2]/[0.03]' : 'border-gray-200/80 bg-[#FAFAFC] hover:bg-gray-50'}"
						>
							<span class="text-sm font-medium text-[#17161E]">{item.label}</span>
							<span
								class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 {enabled ? 'bg-[#513BE2]' : 'bg-gray-300'}"
							>
								<span
									class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 {enabled ? 'translate-x-6' : 'translate-x-1'}"
								></span>
							</span>
						</button>
					{/each}
				</div>
			</div>
		{/each}
	</div>
</section>
