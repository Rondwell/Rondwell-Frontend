<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { EVENT_ADMIN_ROLES } from '$lib/constants/event-admin-roles';
	import {
		removeEventAdmin,
		resendAdminInvite,
		updateEventAdminPermissions
	} from '$lib/services/event.services';
	import { getUserSubscriptionInfo } from '$lib/services/wallet.services';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher, onMount } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open = false;
	export let eventId = '';
	export let admin: any = null;

	let showOnEventPage = true;
	let selectedRole = '';
	let saving = false;
	let resending = false;
	let error = '';
	let resendSuccess = '';
	let tier: string = 'FREE';
	/** The plan lookup failed, so Plus-only roles are locked without proof. */
	let tierUnknown = false;

	// Remove confirmation (replaces the native confirm + alert pair).
	let confirmRemoveOpen = false;
	let removing = false;
	let removeError = '';

	$: busy = saving || resending || removing;
	$: adminName = admin?.displayName || admin?.email || 'this admin';

	$: if (open && admin) {
		selectedRole = admin.role || 'EVENT_MANAGER';
		showOnEventPage = admin.showOnEventPage ?? true;
		error = '';
		resendSuccess = '';
		confirmRemoveOpen = false;
		removeError = '';
	}

	async function loadTier() {
		try {
			const sub = await getUserSubscriptionInfo();
			tier = sub.tier || 'FREE';
			tierUnknown = false;
		} catch (e) {
			// Fail closed (the server enforces the plan anyway), but remember why
			// so a Plus organizer is not told they need Plus.
			reportNonFatal('event-admins:update-plan', e);
			tier = 'FREE';
			tierUnknown = true;
		}
	}

	onMount(loadTier);

	function isRoleAllowed(role: { requiresPlus?: boolean }): boolean {
		if (!role.requiresPlus) return true;
		return tier === 'PLUS';
	}

	function lockedRoleMessage(label: string): string {
		return tierUnknown
			? `We couldn't confirm your Rondwell Plus plan, so "${label}" is locked for now. Try again in a moment.`
			: `The "${label}" role requires Rondwell Plus.`;
	}

	async function selectRole(role: (typeof EVENT_ADMIN_ROLES)[number]) {
		// A failed plan lookup gets another try before the role is refused.
		if (!isRoleAllowed(role) && tierUnknown) await loadTier();
		if (!isRoleAllowed(role)) {
			error = lockedRoleMessage(role.label);
			return;
		}
		selectedRole = role.value;
		error = '';
	}

	async function handleUpdate() {
		if (!admin?.id) return;
		const def = EVENT_ADMIN_ROLES.find((r) => r.value === selectedRole);
		if (def && !isRoleAllowed(def)) {
			error = lockedRoleMessage(def.label);
			return;
		}
		saving = true;
		error = '';
		try {
			await updateEventAdminPermissions(eventId, admin.id, {
				role: selectedRole,
				showOnEventPage
			});
			dispatch('saved');
			open = false;
		} catch (e: any) {
			error = e.message || 'Failed to update admin';
		} finally {
			saving = false;
		}
	}

	function close() {
		if (busy) return;
		open = false;
	}

	function askRemove() {
		if (!admin?.id || busy) return;
		removeError = '';
		confirmRemoveOpen = true;
	}

	function cancelRemove() {
		if (removing) return;
		confirmRemoveOpen = false;
		removeError = '';
	}

	/**
	 * The server deletes the admin record outright rather than marking it
	 * revoked: a pending invite link stops working and an accepted admin loses
	 * access at once. It refuses to remove the caller themselves.
	 */
	function removeMessage(a: any): string {
		if (!a) return '';
		if (a.status === 'PENDING') {
			return 'Their invitation is withdrawn and the link in their email stops working.';
		}
		if (a.status === 'DECLINED' || a.status === 'REVOKED') {
			return 'They have no access to this event now. This takes them off the admin list.';
		}
		return "They lose access to manage this event straight away. To give it back, you'll need to invite them again.";
	}

	async function confirmRemove() {
		if (!admin?.id || removing) return;
		const name = adminName;
		removing = true;
		removeError = '';
		try {
			await removeEventAdmin(eventId, admin.id);
			confirmRemoveOpen = false;
			toast.success(`${name} was removed as an admin.`);
			dispatch('saved');
			open = false;
		} catch (e: any) {
			// Stays in the dialog (e.g. "Cannot remove yourself as admin").
			removeError = e?.message || 'Could not remove this admin.';
		} finally {
			removing = false;
		}
	}

	async function handleResendInvite() {
		if (!admin?.id) return;
		resending = true;
		resendSuccess = '';
		error = '';
		try {
			await resendAdminInvite(eventId, admin.id);
			resendSuccess = 'Invitation resent successfully';
		} catch (e: any) {
			error = e.message || 'Failed to resend invitation';
		} finally {
			resending = false;
		}
	}
</script>

{#if open && admin}
	<div
		use:modal={{ onClose: close, closeOnEscape: !busy, disabled: busy }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3"
		role="dialog"
		aria-modal="true"
		aria-labelledby="update-admin-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="fixed inset-0 cursor-default"
			aria-label="Close dialog"
			disabled={busy}
			on:click={close}
		></button>
		<div class="relative z-10 w-full max-w-md overflow-hidden rounded-xl bg-[#F4F5F6] shadow-xl">
			<div class="custom-scrollbar max-h-[80vh] overflow-y-auto px-6 py-6">
				<div class="mb-1 flex items-center justify-between">
					<div class="flex h-12 w-12 items-center justify-center rounded-lg bg-gray-100">
						<img src="/add admin.svg" alt="" class="h-10 w-10" />
					</div>
					<button
						type="button"
						on:click={close}
						disabled={busy}
						aria-label="Close"
						class="flex min-h-[44px] min-w-[44px] items-center justify-end disabled:opacity-50"
					>
						<Icon icon="mdi:close" class="text-xl text-gray-400" />
					</button>
				</div>

				<h2 id="update-admin-title" class="mt-3 text-xl font-semibold">Update Admin</h2>
				<div class="mt-2 flex items-center gap-2">
					<div class="flex h-8 w-8 items-center justify-center rounded-full bg-green-100 text-xs" aria-hidden="true">
						😊
					</div>
					<div>
						<p class="text-sm font-medium">{admin.displayName || admin.email || 'Admin'}</p>
						<p class="text-xs text-gray-400">{admin.email || admin.userId}</p>
					</div>
				</div>

				{#if error}
					<p class="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</p>
				{/if}
				{#if resendSuccess}
					<p class="mt-3 rounded-md bg-green-50 p-3 text-sm text-green-600">{resendSuccess}</p>
				{/if}

				<!-- Resend Invitation (only for pending admins) -->
				{#if admin.status === 'PENDING'}
					<div class="mt-4 flex items-center justify-between rounded-lg border border-orange-200 bg-orange-50 p-4">
						<div>
							<p class="text-sm font-medium text-orange-800">Invitation Pending</p>
							<p class="text-xs text-orange-600">This admin hasn't accepted the invite yet.</p>
						</div>
						<button
							type="button"
							on:click={handleResendInvite}
							disabled={busy}
							class="flex-shrink-0 rounded-lg bg-orange-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
						>
							{resending ? 'Sending…' : 'Resend Invite'}
						</button>
					</div>
				{/if}

				<!-- Show on Event Page -->
				<div class="mt-4 flex items-center justify-between">
					<span id="update-admin-show-label" class="text-sm font-medium text-gray-900">Show on the Event Page</span>
					<button
						type="button"
						role="switch"
						aria-checked={showOnEventPage}
						aria-labelledby="update-admin-show-label"
						on:click={() => (showOnEventPage = !showOnEventPage)}
						class="relative h-6 w-10 rounded-full transition-colors duration-300"
						class:bg-gray-300={!showOnEventPage}
						class:bg-gray-800={showOnEventPage}
					>
						<span
							class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
							class:translate-x-4={showOnEventPage}
						></span>
					</button>
				</div>

				<!-- Access Control -->
				<p class="mt-5 text-xs text-gray-400">Access Control</p>
				<div class="mt-2 space-y-2">
					{#each EVENT_ADMIN_ROLES as role}
						{@const allowed = isRoleAllowed(role)}
						<button
							type="button"
							aria-pressed={selectedRole === role.value}
							on:click={() => selectRole(role)}
							class="flex w-full items-center justify-between rounded-lg border p-3 text-left transition {selectedRole === role.value ? 'border-gray-800' : 'border-gray-200'} {!allowed ? 'opacity-60' : ''}"
						>
							<div class="flex items-center gap-2">
								<Icon icon={role.icon} class="text-xl text-gray-500" />
								<div>
									<p class="text-sm font-medium">{role.label}</p>
									<p class="text-xs text-gray-400">{role.description}</p>
									{#if role.requiresPlus}
										<p class="text-xs text-pink-500">
											{allowed ? 'Rondwell Plus only' : 'Requires Rondwell Plus'}
										</p>
									{/if}
								</div>
							</div>
							<div
								class="flex h-5 w-5 items-center justify-center rounded {selectedRole === role.value ? 'bg-gray-800' : 'border border-gray-300'}"
							>
								{#if selectedRole === role.value}
									<Icon icon="mdi:check" class="text-sm text-white" />
								{/if}
							</div>
						</button>
					{/each}
				</div>

				<!-- Actions -->
				<div class="mt-5 flex items-center gap-3">
					<button
						type="button"
						on:click={handleUpdate}
						disabled={busy}
						class="flex-1 rounded-lg bg-gray-900 py-3 text-center font-medium text-white disabled:opacity-50"
					>
						{saving ? 'Updating…' : 'Update Admin'}
					</button>
					<button
						type="button"
						on:click={askRemove}
						disabled={busy}
						class="rounded-lg border border-red-300 px-4 py-3 text-sm font-medium text-red-500 hover:bg-red-50 disabled:opacity-50"
					>
						Remove Admin
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<ConfirmModal
	open={confirmRemoveOpen && !!admin}
	title={`Remove ${adminName}?`}
	message={removeMessage(admin)}
	confirmLabel={removing ? 'Removing…' : 'Remove admin'}
	cancelLabel="Keep admin"
	danger
	busy={removing}
	errorMessage={removeError || null}
	onConfirm={confirmRemove}
	onCancel={cancelRemove}
/>
