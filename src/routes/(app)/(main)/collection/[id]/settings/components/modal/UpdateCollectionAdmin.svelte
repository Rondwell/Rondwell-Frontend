<script lang="ts">
	import { COLLECTION_ADMIN_ROLES } from '$lib/constants/collection-admin-roles';
	import {
		removeCollectionAdmin,
		resendCollectionAdminInvite,
		updateCollectionAdminPermissions
	} from '$lib/services/collectionAdmin.services';
	import { getUserSubscriptionInfo } from '$lib/services/wallet.services';
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher, onMount } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open = false;
	export let collectionId = '';
	export let admin: any = null;

	let showOnCollectionPage = true;
	let selectedRole = '';
	let saving = false;
	let resending = false;
	let error = '';
	let resendSuccess = '';
	let tier: string = 'FREE';

	// Remove-admin confirmation (replaces the native confirm/alert pair).
	let confirmRemoveOpen = false;
	let removing = false;
	let removeError = '';

	$: busy = saving || resending || removing;
	$: adminName = admin?.displayName || admin?.email || '';

	$: if (open && admin) {
		selectedRole = admin.role || 'COLLECTION_MANAGER';
		showOnCollectionPage = admin.showOnCollectionPage ?? true;
		error = '';
		resendSuccess = '';
	}

	onMount(async () => {
		try {
			const sub = await getUserSubscriptionInfo();
			tier = sub.tier || 'FREE';
		} catch (e) {
			// The service already falls back to FREE on network errors, and the
			// server re-checks Plus-only roles on save.
			reportNonFatal('collection-admin:update-tier', e);
			tier = 'FREE';
		}
	});

	function close() {
		if (busy) return;
		open = false;
	}

	function isRoleAllowed(role: { requiresPlus?: boolean }): boolean {
		if (!role.requiresPlus) return true;
		return tier === 'PLUS';
	}

	function selectRole(role: (typeof COLLECTION_ADMIN_ROLES)[number]) {
		if (!isRoleAllowed(role)) {
			error = `The "${role.label}" role requires Rondwell Plus.`;
			return;
		}
		selectedRole = role.value;
		error = '';
	}

	async function handleUpdate() {
		if (!admin?.id) return;
		const def = COLLECTION_ADMIN_ROLES.find((r) => r.value === selectedRole);
		if (def && !isRoleAllowed(def)) {
			error = `The "${def.label}" role requires Rondwell Plus.`;
			return;
		}
		saving = true;
		error = '';
		try {
			await updateCollectionAdminPermissions(collectionId, admin.id, {
				role: selectedRole,
				showOnCollectionPage
			});
			dispatch('saved');
			open = false;
		} catch (e: any) {
			error = e.message || 'Failed to update admin';
		} finally {
			saving = false;
		}
	}

	/**
	 * Removal is a hard delete server-side (`CollectionAdminService.removeAdmin`
	 * deletes the CollectionAdmin record). Access ends immediately, a pending
	 * invite link stops resolving, and the person is not emailed. Bringing them
	 * back takes a new invite. The dialog copy below says exactly that.
	 */
	function requestRemove() {
		if (!admin?.id || busy) return;
		removeError = '';
		confirmRemoveOpen = true;
	}

	function cancelRemove() {
		if (removing) return;
		confirmRemoveOpen = false;
		removeError = '';
	}

	async function confirmRemove() {
		if (!admin?.id || removing) return;
		removing = true;
		removeError = '';
		const who = adminName;
		try {
			await removeCollectionAdmin(collectionId, admin.id);
			confirmRemoveOpen = false;
			open = false;
			toast.success(who ? `${who} is no longer an admin of this collection.` : 'Admin removed.');
			dispatch('saved');
		} catch (e: any) {
			removeError = e?.message || 'Failed to remove admin.';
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
			await resendCollectionAdminInvite(collectionId, admin.id);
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
		aria-labelledby="update-collection-admin-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={busy}
			on:click={close}
		></button>
		<div class="relative z-10 w-full max-w-md overflow-hidden rounded-xl bg-[#F4F5F6] shadow-xl">
			<div class="custom-scrollbar max-h-[80vh] overflow-y-auto px-6 py-6">
				<div class="mb-1 flex items-center justify-between">
					<div class="flex h-12 w-12 items-center justify-center rounded-lg bg-gray-100">
						<Icon icon="mdi:account-cog-outline" class="text-2xl text-gray-500" />
					</div>
					<button
						type="button"
						aria-label="Close"
						class="-mr-3 flex min-h-[44px] min-w-[44px] items-center justify-center disabled:opacity-50"
						disabled={busy}
						on:click={close}
					>
						<Icon icon="mdi:close" class="text-xl text-gray-400" />
					</button>
				</div>

				<h2 id="update-collection-admin-title" class="mt-3 text-xl font-semibold">Update Admin</h2>
				<div class="mt-2 flex items-center gap-2">
					<div
						class="flex h-8 w-8 items-center justify-center rounded-full bg-green-100 text-xs"
						aria-hidden="true"
					>
						😊
					</div>
					<div>
						<p class="text-sm font-medium">{admin.displayName || admin.email || 'Admin'}</p>
						<p class="text-xs text-gray-400">{admin.email || admin.userId}</p>
					</div>
				</div>

				{#if error}
					<p class="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-600" role="alert">{error}</p>
				{/if}
				{#if resendSuccess}
					<p class="mt-3 rounded-md bg-green-50 p-3 text-sm text-green-600" role="status">
						{resendSuccess}
					</p>
				{/if}

				<!-- Resend Invitation (only for pending admins) -->
				{#if admin.status === 'PENDING'}
					<div
						class="mt-4 flex items-center justify-between rounded-lg border border-orange-200 bg-orange-50 p-4"
					>
						<div>
							<p class="text-sm font-medium text-orange-800">Invitation Pending</p>
							<p class="text-xs text-orange-600">This admin hasn't accepted the invite yet.</p>
						</div>
						<button
							type="button"
							on:click={handleResendInvite}
							disabled={busy}
							class="min-h-[44px] flex-shrink-0 rounded-lg bg-orange-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
						>
							{resending ? 'Sending…' : 'Resend Invite'}
						</button>
					</div>
				{/if}

				<!-- Show on Collection Page -->
				<div class="mt-4 flex items-center justify-between">
					<span id="update-collection-admin-visibility" class="text-sm font-medium text-gray-900"
						>Show on the Collection Page</span
					>
					<button
						type="button"
						role="switch"
						aria-checked={showOnCollectionPage}
						aria-labelledby="update-collection-admin-visibility"
						on:click={() => (showOnCollectionPage = !showOnCollectionPage)}
						class="relative h-6 w-10 rounded-full transition-colors duration-300"
						class:bg-gray-300={!showOnCollectionPage}
						class:bg-gray-800={showOnCollectionPage}
					>
						<span
							class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
							class:translate-x-4={showOnCollectionPage}
						></span>
					</button>
				</div>

				<!-- Access Control -->
				<p id="update-collection-admin-roles" class="mt-5 text-xs text-gray-400">Access Control</p>
				<div class="mt-2 space-y-2" role="group" aria-labelledby="update-collection-admin-roles">
					{#each COLLECTION_ADMIN_ROLES as role}
						{@const allowed = isRoleAllowed(role)}
						<button
							type="button"
							aria-pressed={selectedRole === role.value}
							on:click={() => selectRole(role)}
							class="flex w-full items-center justify-between rounded-lg border p-3 text-left transition {selectedRole ===
							role.value
								? 'border-gray-800'
								: 'border-gray-200'} {!allowed ? 'opacity-60' : ''}"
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
								class="flex h-5 w-5 items-center justify-center rounded {selectedRole === role.value
									? 'bg-gray-800'
									: 'border border-gray-300'}"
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
						on:click={requestRemove}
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
	open={confirmRemoveOpen}
	title={adminName ? `Remove ${adminName}?` : 'Remove this admin?'}
	message={admin?.status === 'PENDING'
		? 'Their invitation is cancelled straight away, so the link in their email stops working.'
		: 'They lose access to manage this collection straight away.'}
	detail="Their admin record is deleted and they are not emailed about it. To bring them back, send a new invite from Add Admin."
	confirmLabel={removing ? 'Removing…' : 'Remove admin'}
	cancelLabel="Keep admin"
	danger
	busy={removing}
	errorMessage={removeError || null}
	onConfirm={confirmRemove}
	onCancel={cancelRemove}
/>
