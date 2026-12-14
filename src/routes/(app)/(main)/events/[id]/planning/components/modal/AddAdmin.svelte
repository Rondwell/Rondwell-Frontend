<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { EVENT_ADMIN_ROLES } from '$lib/constants/event-admin-roles';
	import { inviteEventAdmin } from '$lib/services/event.services';
	import { getUserSubscriptionInfo } from '$lib/services/wallet.services';
	import { isPlanLimitError, mapPlanLimit, type PlanLimitCopy } from '$lib/utils/planLimitErrors';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import PlanLimitBanner from '$lib/components/PlanLimitBanner.svelte';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher, onMount } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open = false;
	export let eventId = '';

	let step: 'search' | 'configure' = 'search';
	let emailSearch = '';
	let selectedEmail = '';
	let adminName = '';
	let personalMessage = '';
	let showOnEventPage = true;
	let selectedRole = 'EVENT_MANAGER';
	let saving = false;
	let error = '';
	let tier: string = 'FREE';
	/** The plan lookup failed, so Plus-only roles are locked without proof. */
	let tierUnknown = false;

	$: if (open) {
		step = 'search';
		emailSearch = '';
		selectedEmail = '';
		adminName = '';
		personalMessage = '';
		showOnEventPage = true;
		selectedRole = 'EVENT_MANAGER';
		error = '';
	}

	async function loadTier() {
		try {
			const sub = await getUserSubscriptionInfo();
			tier = sub.tier || 'FREE';
			tierUnknown = false;
		} catch (e) {
			// Fail closed (the server enforces the plan anyway), but remember why
			// so a Plus organizer is not told they need Plus.
			reportNonFatal('event-admins:add-plan', e);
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

	function close() {
		if (saving) return;
		open = false;
	}

	function selectEmail() {
		const v = emailSearch.trim();
		if (!v || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
			error = 'Please enter a valid email';
			return;
		}
		selectedEmail = v;
		error = '';
		step = 'configure';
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

	async function handleSendInvite() {
		if (!selectedEmail) {
			error = 'Email is required';
			return;
		}
		const def = EVENT_ADMIN_ROLES.find((r) => r.value === selectedRole);
		if (def && !isRoleAllowed(def)) {
			error = lockedRoleMessage(def.label);
			return;
		}
		saving = true;
		error = '';
		try {
			await inviteEventAdmin(eventId, {
				email: selectedEmail,
				role: selectedRole,
				displayName: adminName.trim() || undefined,
				personalMessage: personalMessage.trim() || undefined,
				showOnEventPage
			});
			dispatch('saved');
			open = false;
		} catch (e: any) {
			// FE-P3-01 — surface PLAN_LIMIT_EXCEEDED with the upgrade banner
			// instead of a generic toast.
			if (isPlanLimitError(e)) {
				planLimit = mapPlanLimit(e);
			} else {
				error = e.message || 'Failed to send invite';
			}
		} finally {
			saving = false;
		}
	}

	let planLimit: PlanLimitCopy | null = null;
</script>

{#if open}
	<div
		use:modal={{
			onClose: close,
			closeOnEscape: !saving,
			initialFocus: '#add-admin-email',
			disabled: saving
		}}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3"
		role="dialog"
		aria-modal="true"
		aria-labelledby="add-admin-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="fixed inset-0 cursor-default"
			aria-label="Close dialog"
			disabled={saving}
			on:click={close}
		></button>
		<div class="relative z-10 w-full max-w-md overflow-hidden rounded-xl bg-[#F4F5F6] shadow-xl">
			<div class="custom-scrollbar max-h-[80vh] overflow-y-auto px-6 py-6">
				{#if step === 'search'}
					<!-- Step 1: Search/Enter Email -->
					<div class="mb-1 flex items-center justify-between">
						<div class="flex h-12 w-12 items-center justify-center rounded-lg bg-gray-100">
							<img src="/add admin.svg" alt="" class="h-10 w-10" />
						</div>
						<button
							type="button"
							on:click={close}
							disabled={saving}
							aria-label="Close"
							class="flex min-h-[44px] min-w-[44px] items-center justify-end disabled:opacity-50"
						>
							<Icon icon="mdi:close" class="text-xl text-gray-400" />
						</button>
					</div>
					<h2 id="add-admin-title" class="mt-3 text-xl font-semibold">Add Event Admin</h2>
					<p class="mt-1 text-sm text-gray-500">
						Add a co-organizer to help manage this event. They'll receive an email invitation
						with the role you assign.
					</p>

					{#if planLimit}
						<div class="mt-3">
							<PlanLimitBanner copy={planLimit} on:dismiss={() => (planLimit = null)} />
						</div>
					{/if}

					{#if error}
						<p class="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</p>
					{/if}

					<div class="mt-4">
						<label for="add-admin-email" class="mb-1 text-sm font-medium text-gray-900">Enter Email</label>
						<input
							id="add-admin-email"
							type="email"
							bind:value={emailSearch}
							placeholder="Enter email address"
							on:keydown={(e) => e.key === 'Enter' && selectEmail()}
							class="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-800 placeholder-gray-400 focus:border-gray-400 focus:outline-none"
						/>
					</div>

					{#if emailSearch.includes('@')}
						<button
							type="button"
							on:click={selectEmail}
							class="mt-3 flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 text-left hover:bg-gray-50"
						>
							<Icon icon="mdi:account-circle-outline" class="text-2xl text-gray-400" />
							<div>
								<p class="text-sm font-medium">{emailSearch}</p>
								<p class="text-xs text-gray-400">Invite admin via email</p>
							</div>
						</button>
					{:else}
						<div class="mt-6 flex flex-col items-center py-4 text-center">
							<p class="text-sm font-medium text-gray-500">No Suggestions Found</p>
							<p class="text-xs text-gray-400">
								You can invite an admin by entering their email address.
							</p>
						</div>
					{/if}
				{:else}
					<!-- Step 2: Configure Admin -->
					<div class="mb-1 flex items-center justify-between">
						<div class="flex items-center gap-2">
							<button
								type="button"
								on:click={() => (step = 'search')}
								disabled={saving}
								aria-label="Back"
								class="-m-[13px] flex items-center justify-center p-[13px] disabled:opacity-50"
							>
								<Icon icon="mdi:arrow-left" class="text-lg text-gray-500" />
							</button>
							<span id="add-admin-title" class="font-medium">Configure Admin</span>
						</div>
						<button
							type="button"
							on:click={close}
							disabled={saving}
							aria-label="Close"
							class="flex min-h-[44px] min-w-[44px] items-center justify-end disabled:opacity-50"
						>
							<Icon icon="mdi:close" class="text-xl text-gray-400" />
						</button>
					</div>

					<div class="mt-3 flex items-center gap-2">
						<div
							class="flex h-8 w-8 items-center justify-center rounded-full bg-green-100 text-xs"
							aria-hidden="true"
						>
							😊
						</div>
						<div>
							<p class="text-sm font-medium">{selectedEmail}</p>
						</div>
					</div>

					{#if planLimit}
						<div class="mt-3">
							<PlanLimitBanner copy={planLimit} on:dismiss={() => (planLimit = null)} />
						</div>
					{/if}

					{#if error}
						<p class="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</p>
					{/if}

					<!-- Show on Event Page -->
					<div class="mt-4 flex items-center justify-between">
						<span id="add-admin-show-label" class="text-sm font-medium text-gray-900">Show on the Event Page</span>
						<button
							type="button"
							role="switch"
							aria-checked={showOnEventPage}
							aria-labelledby="add-admin-show-label"
							aria-describedby="add-admin-show-hint"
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
					<p id="add-admin-show-hint" class="mt-1 text-xs text-gray-400">
						Display this co-organizer on the public event page so attendees can see who's running
						the event.
					</p>

					<!-- Name -->
					<div class="mt-4 flex items-center gap-2">
						<div class="flex h-10 w-10 items-center justify-center rounded-full bg-gray-200">
							<Icon icon="mdi:account-outline" class="text-xl text-gray-400" />
						</div>
						<input
							type="text"
							bind:value={adminName}
							placeholder="Full name (optional)"
							aria-label="Full name (optional)"
							aria-describedby="add-admin-name-hint"
							maxlength="80"
							class="flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-gray-400 focus:outline-none"
						/>
					</div>
					<p id="add-admin-name-hint" class="mt-1 text-xs text-gray-400">
						This will be displayed until they update their name on their own profile.
					</p>

					<!-- Personal Message -->
					<div class="mt-4">
						<label for="add-admin-message" class="mb-1 text-xs text-gray-500">Personal message (optional)</label>
						<textarea
							id="add-admin-message"
							bind:value={personalMessage}
							maxlength="500"
							rows="3"
							placeholder="Add a personal note to the invitation email…"
							class="w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-gray-400 focus:outline-none"
						></textarea>
						<p class="mt-1 text-xs text-gray-400 text-right">{personalMessage.length}/500</p>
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

					<!-- Send Invite -->
					<button
						type="button"
						on:click={handleSendInvite}
						disabled={saving}
						class="mt-5 w-full rounded-lg bg-gray-900 py-3 text-center font-medium text-white disabled:opacity-50"
					>
						{saving ? 'Sending…' : 'Send Invite'}
					</button>
				{/if}
			</div>
		</div>
	</div>
{/if}
