<!-- Notification preferences section. Rendered as a section inside the Account tab. -->
<script lang="ts">
	/**
	 * The toggles here used to change component state only: nothing was saved
	 * and nothing reached the notification service. The section now uses the
	 * account-wide preferences API through the shared component. Old switches
	 * the service cannot honour are gone: SMS reminders (SMS is only used for
	 * sign-in codes), new sessions, feedback responses, new subscribers and
	 * event submissions (no such notifications exist), and event marketing
	 * (organizer blasts carry no template or user id to match a preference).
	 */
	import NotificationSettings from '$lib/components/settings/NotificationSettings.svelte';
</script>

<NotificationSettings
	audiences={['ATTENDEE', 'ORGANIZER', 'GENERAL']}
	heading="Notifications & Reminders"
	description="Choose which reminders and updates Rondwell sends you about the events you attend and host."
/>
