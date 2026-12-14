<script lang="ts">
	/**
	 * Speaker → Settings → Notifications (audit P0-2).
	 *
	 * This screen used to save to localStorage only, so the backend never saw a
	 * change and the choices were lost on any other device. It now uses the
	 * account-wide preferences API through the shared component.
	 *
	 * The SMS section was removed on purpose: the notification service sends
	 * SMS only for sign-up and sign-in codes (WELCOME_SMS, REGISTRATION_OTP,
	 * LOGIN_OTP), so no speaker notification can be delivered by text message.
	 */
	import NotificationSettings from '$lib/components/settings/NotificationSettings.svelte';
</script>

<div class="w-full max-w-5xl">
	<NotificationSettings
		audiences={['SPEAKER', 'GENERAL']}
		heading="Notification Preferences"
		description="Choose how Rondwell tells you about speaking invitations, organizer messages and platform news."
	/>
</div>
