<script lang="ts">
	/**
	 * Exhibitor → Settings → Notifications (audit P0-3).
	 *
	 * The previous version had no persistence and a Save button with no
	 * handler, and it initialised its state with Speaker keys while rendering
	 * Vendor rows, so every switch started off. It now uses the account-wide
	 * preferences API through the shared component.
	 */
	import NotificationSettings from '$lib/components/settings/NotificationSettings.svelte';
</script>

<div class="w-full max-w-5xl">
	<NotificationSettings
		audiences={['EXHIBITOR', 'GENERAL']}
		heading="Notification Preferences"
		description="Choose how Rondwell tells you about exhibitor invitations, organizer messages and platform news."
	/>
</div>
