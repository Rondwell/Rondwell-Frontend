<script module lang="ts">
	let instanceCount = 0;
</script>

<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { updateSpeakerDetails } from '$lib/services/event.services';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open = false;
	export let participant = 'Speaker';
	export let speakerData: any = null;
	export let eventId = '';
	participant = participant.charAt(0).toUpperCase() + participant.slice(1);

	const uid = `profile-detail-${++instanceCount}`;

	// Collaboration-added participants: the organizer must not rewrite the
	// collaborator's own name/bio. Public visibility is a different matter — it
	// is a decision about the organizer's own event page, so it stays editable
	// for every participant. Previously the whole Save button was hidden here,
	// which meant a collaboration-sourced speaker could not be hidden at all.
	$: isCollaborationAdded = speakerData?.source === 'COLLABORATION' || speakerData?.status === 'APPLIED' || speakerData?.status === 'APPROVED' && speakerData?.applicationDetails?.additionalInfo?.collaborationId;
	$: isEditable = !isCollaborationAdded;

	/**
	 * Statuses that make a participant eligible for the public event page.
	 * Must stay in step with PUBLICLY_VISIBLE_PARTICIPANT_STATUSES in
	 * `services/event/src/services/event-participant.service.ts`.
	 */
	const PUBLIC_STATUSES = ['APPROVED', 'ACCEPTED', 'CONFIRMED', 'MANUAL_ADD'];
	$: statusAllowsPublic = PUBLIC_STATUSES.includes(speakerData?.status);
	$: willAppearPublicly = editIsPublic && statusAllowsPublic;

	let editDisplayName = '';
	let editBio = '';
	let editIsPublic = true;
	let isSaving = false;
	let saveError = '';

	/**
	 * GAP 8 — planner access bridge.
	 *
	 * Only meaningful for VENDORS booked through a collaboration: the flag
	 * lives on the Collaboration row and is applied when the booking is
	 * CONFIRMED (i.e. paid). It is off by default, and only the ORGANIZER may
	 * set it — the server 403s anyone else.
	 */
	$: collaborationId =
		speakerData?.applicationDetails?.additionalInfo?.collaborationId ||
		speakerData?.collaborationId ||
		'';
	$: canGrantEventAccess = participant === 'Vendor' && !!collaborationId;
	let grantEventAccess = false;
	let grantSaving = false;
	let grantNote = '';

	// Hydrate on the closed -> open transition only, so editing a field can
	// never trigger a re-initialisation that discards what was just typed.
	let wasOpen = false;
	$: if (open !== wasOpen) {
		wasOpen = open;
		if (open && speakerData) {
			editDisplayName = speakerData.displayName || '';
			editBio = speakerData.bio || '';
			editIsPublic = speakerData.isPublic ?? true;
			saveError = '';
			grantEventAccess =
				speakerData.grantEventAccess === true ||
				speakerData?.applicationDetails?.additionalInfo?.grantEventAccess === true;
			grantNote = '';
		}
	}

	async function toggleEventAccess() {
		if (grantSaving || !collaborationId) return;
		const next = !grantEventAccess;
		grantSaving = true;
		grantNote = '';
		try {
			const { setCollaborationEventAccess } = await import('$lib/services/vendor.services');
			const res = await setCollaborationEventAccess(collaborationId, next);
			grantEventAccess = res.grantEventAccess;
			grantNote = res.grantEventAccess
				? res.appliesOnConfirmation
					? 'Access will be granted automatically once you pay their invoice.'
					: 'Access granted. You can revoke it any time from Planning → Team.'
				: 'This vendor will not be given event access. Any access already granted is removed from Planning → Team.';
		} catch (e: any) {
			grantNote = e?.message || 'Could not update event access.';
		} finally {
			grantSaving = false;
		}
	}

	function closeModal() {
		if (isSaving) return;
		open = false;
		dispatch('close');
	}

	async function saveChanges() {
		if (isSaving || !speakerData?.id || !eventId) return;
		isSaving = true;
		saveError = '';
		try {
			// Visibility is always ours to set; identity fields only when this
			// participant wasn't added through a collaboration request.
			const payload: Record<string, any> = { isPublic: editIsPublic };
			if (isEditable) {
				payload.displayName = editDisplayName;
				payload.bio = editBio;
			}
			await updateSpeakerDetails(eventId, speakerData.id, payload);
			dispatch('save');
			isSaving = false;
			closeModal();
		} catch (e: any) {
			saveError = e.message || 'Failed to save changes';
		} finally {
			isSaving = false;
		}
	}

	function statusLabel(status: string): string {
		if (status === 'INVITED') return 'invitation not accepted yet';
		if (status === 'APPLIED' || status === 'PENDING_APPROVAL') return 'application not approved yet';
		if (status === 'DECLINED') return 'invitation declined';
		if (status === 'INACTIVE') return 'marked inactive';
		return (status || '').toLowerCase();
	}

	function getDisplayName(): string {
		return speakerData?.displayName || speakerData?.applicationDetails?.contactEmail || `Unknown ${participant}`;
	}

	function getEmail(): string {
		return speakerData?.applicationDetails?.contactEmail || 'Not provided';
	}

	function getSessions(): any[] {
		return (speakerData?.assignedSessions || []).map((id: string, i: number) => ({
			id, title: `Session ${i + 1}`
		}));
	}
</script>

{#if open && speakerData}
	<div
		use:modal={{ onClose: closeModal, closeOnEscape: !isSaving, disabled: isSaving }}
		class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 px-3 py-10"
		role="dialog"
		aria-modal="true"
		aria-labelledby="{uid}-title {uid}-name"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={isSaving}
			on:click={closeModal}
		></button>
		<div class="relative z-10 h-155 w-full max-w-xl rounded-xl overflow-hidden bg-[#F4F5F6] shadow-xl">
			<!-- Header -->
			<div class="flex items-start md:items-center justify-between border-b border-gray-200 px-6 py-4">
				<div class="flex flex-col gap-3 md:flex-row md:items-center">
					<div class="flex items-center gap-3">
						<button
							type="button"
							aria-label="Close"
							disabled={isSaving}
							on:click={closeModal}
							class="-m-3 flex h-11 w-11 items-center justify-center disabled:opacity-50"
						>
							<svg width="16" height="15" viewBox="0 0 16 15" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
								<rect y="12.8203" width="9.9258" height="1.96151" rx="0.980754" transform="rotate(-45 0 12.8203)" fill="#68696B"/>
								<rect x="1.38867" width="10.0318" height="1.96151" rx="0.980754" transform="rotate(45 1.38867 0)" fill="#68696B"/>
								<rect x="7.10547" y="12.8203" width="9.9258" height="1.96151" rx="0.980754" transform="rotate(-45 7.10547 12.8203)" fill="#68696B"/>
								<rect x="8.49414" width="10.0318" height="1.96151" rx="0.980754" transform="rotate(45 8.49414 0)" fill="#68696B"/>
							</svg>
						</button>
						<p id="{uid}-title">{participant} Details</p>
					</div>
					<div class="flex items-center gap-3">
						<button type="button" on:click={saveChanges} disabled={isSaving} class="flex items-center gap-1 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
							{isSaving ? 'Saving...' : isEditable ? 'Save Changes' : 'Save Visibility'}
						</button>
						{#if !isEditable}
							<span class="rounded-lg bg-yellow-50 px-3 py-1.5 text-xs font-medium text-yellow-700">Added via Collaboration</span>
						{/if}
						<button type="button" on:click={closeModal} disabled={isSaving} class="flex items-center gap-1 rounded-lg bg-[#F0F1F1] px-3 py-1.5 text-sm font-medium text-[#727375] disabled:opacity-50">
							Close
						</button>
					</div>
				</div>
			</div>

			<!-- Content -->
			<div class="custom-scrollbar h-134 space-y-6 overflow-hidden overflow-y-auto px-4 md:px-6 py-6">
				{#if saveError}
					<p class="text-sm text-red-500" role="alert">{saveError}</p>
				{/if}

				<!-- Speaker Avatar and Name -->
				<div class="flex flex-col items-start space-x-4 border-b pb-2">
					{#if speakerData.profilePictureUrl}
						<img src={speakerData.profilePictureUrl} alt="" class="h-18 w-18 rounded-full object-cover" />
					{:else}
						<div class="flex h-18 w-18 items-center justify-center rounded-full bg-purple-100 text-2xl font-medium text-purple-600" aria-hidden="true">
							{getDisplayName().charAt(0).toUpperCase()}
						</div>
					{/if}
					<div>
						<h1 id="{uid}-name" class="mt-3 text-xl font-bold">{getDisplayName()}</h1>
					</div>
				</div>

				<!-- Editable Display Name -->
				<div class="rounded-lg bg-gray-50 p-4">
					<h3 class="mb-6 text-2xl font-medium">{participant} profile details</h3>

					<div class="mb-4">
						<label class="mb-1 block font-medium" for="{uid}-display-name">Display Name</label>
						<input id="{uid}-display-name" type="text" bind:value={editDisplayName} disabled={!isEditable} placeholder="{participant}'s display name for this event" class="w-full rounded-md border border-gray-300 px-3 py-2 text-gray-800 focus:border-transparent focus:ring-2 focus:ring-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500" />
					</div>

					<!-- Contact Details (Read-only) -->
					<div class="mt-6">
						<div class="mb-4 flex items-start gap-2">
							<Icon icon="mdi:email-outline" width="22" class="text-[#919293]" />
							<div>
								<p class="font-medium">Email Address</p>
								<p class="text-[#919293]">{getEmail()}</p>
							</div>
						</div>

						{#if speakerData.socialLinks}
							<div class="mt-3 flex items-center gap-4">
								{#if speakerData.socialLinks.twitter}
									<a href="https://x.com/{speakerData.socialLinks.twitter}" target="_blank" rel="noopener noreferrer" aria-label="{getDisplayName()} on X (opens in a new tab)">
										<Icon icon="simple-icons:x" width="24" class="cursor-pointer text-black" />
									</a>
								{/if}
								{#if speakerData.socialLinks.linkedin}
									<a href="https://linkedin.com/in/{speakerData.socialLinks.linkedin}" target="_blank" rel="noopener noreferrer" aria-label="{getDisplayName()} on LinkedIn (opens in a new tab)">
										<Icon icon="simple-icons:linkedin" width="24" class="cursor-pointer text-black" />
									</a>
								{/if}
								{#if speakerData.socialLinks.website}
									<a href={speakerData.socialLinks.website.startsWith('http') ? speakerData.socialLinks.website : `https://${speakerData.socialLinks.website}`} target="_blank" rel="noopener noreferrer" aria-label="{getDisplayName()}'s website (opens in a new tab)">
										<Icon icon="mdi:web" width="24" class="cursor-pointer text-black" />
									</a>
								{/if}
							</div>
						{/if}
					</div>
				</div>

				<!-- Speaker Bio Section (Editable) -->
				<div class="space-y-6 rounded-lg bg-gray-50 p-4">
					<div>
						<div class="flex items-center gap-1">
							<h3 id="{uid}-bio-label" class="font-medium">{participant} Bio</h3>
							{#if isEditable}
								<span class="text-sm text-gray-400">(Editable for this event)</span>
							{:else}
								<span class="text-sm text-yellow-600">(Read-only — added via collaboration)</span>
							{/if}
						</div>
						<div class="relative">
							<textarea aria-labelledby="{uid}-bio-label" bind:value={editBio} rows="3" maxlength="2000" disabled={!isEditable} placeholder="{participant} bio for this event..." class="mt-2 w-full resize-none rounded-md border border-gray-300 px-3 py-2 text-gray-800 focus:border-transparent focus:ring-2 focus:ring-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500"></textarea>
							<div class="absolute right-2 bottom-3 text-xs text-gray-500">
								{editBio.length}/2000
							</div>
						</div>
					</div>

					<!-- Assigned Sessions -->
					<div>
						<div class="mb-2 flex items-center gap-1">
							<h3 class="font-medium">Assigned Sessions</h3>
							<Icon icon="mdi:information-outline" width="14" class="text-gray-400" />
						</div>
						{#if getSessions().length > 0}
							<div class="overflow-hidden rounded-lg border border-gray-200">
								{#each getSessions() as session, i}
									<div class="flex items-center justify-between border p-4 text-sm" class:bg-[#EFEFEF]={i === 0} class:bg-white={i !== 0}>
										<span>{session.title}</span>
									</div>
								{/each}
							</div>
							<!-- The old per-row "Manage Sessions" button had no handler; point to the real control instead. -->
							{#if participant === 'Speaker'}
								<p class="mt-2 text-xs text-gray-400">To change sessions, use Assign Session in this speaker's row menu (⋯).</p>
							{/if}
						{:else}
							<p class="text-sm text-gray-400">No sessions assigned yet.</p>
						{/if}
					</div>

					<!-- Public Visibility -->
					<div class="flex items-start justify-between gap-3">
						<div>
							<div class="mb-1 flex items-center gap-1">
								<h3 class="font-medium">Public Visibility</h3>
								<Icon icon="mdi:information-outline" width="14" class="text-gray-400" />
							</div>
							<p id="{uid}-public-label" class="mb-2 text-xs font-light text-gray-700">Show on Public Event Page</p>
							<!--
								Two independent conditions decide whether someone is listed
								publicly: this toggle AND their acceptance status. Spelling
								that out here prevents the "I turned it off/on and nothing
								changed" confusion.
							-->
							{#if willAppearPublicly}
								<p id="{uid}-public-status" class="flex items-center gap-1 text-xs text-green-600">
									<Icon icon="mdi:eye-outline" width="14" />
									Listed on the public event page.
								</p>
							{:else if !editIsPublic}
								<p id="{uid}-public-status" class="flex items-center gap-1 text-xs text-gray-500">
									<Icon icon="mdi:eye-off-outline" width="14" />
									Hidden from the public event page.
								</p>
							{:else}
								<p id="{uid}-public-status" class="flex items-start gap-1 text-xs text-amber-600">
									<Icon icon="mdi:alert-outline" width="14" class="mt-0.5 flex-shrink-0" />
									<span>Not listed yet — {statusLabel(speakerData.status)}. They appear automatically once that changes.</span>
								</p>
							{/if}
						</div>
						<div class="relative inline-flex items-center">
							<button
								type="button"
								role="switch"
								aria-checked={editIsPublic}
								aria-labelledby="{uid}-public-label"
								aria-describedby="{uid}-public-status"
								class="relative h-6 w-10 flex-shrink-0 rounded-full transition-colors duration-300"
								class:bg-gray-300={!editIsPublic}
								class:bg-gray-800={editIsPublic}
								on:click={() => (editIsPublic = !editIsPublic)}
							>
								<span class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300" class:translate-x-4={editIsPublic}></span>
							</button>
						</div>
					</div>

					<!--
						GAP 8 — planner access.

						Deliberately spells out what the vendor CAN and CANNOT do.
						"Give them access" with no detail is how an organizer ends up
						surprised that a contractor could email their whole guest list.
					-->
					{#if canGrantEventAccess}
						<div class="mt-3 rounded-lg border border-gray-200 p-3">
							<div class="flex items-start justify-between gap-3">
								<div>
									<p id="{uid}-access-label" class="text-sm font-medium text-gray-900">
										Let this vendor help manage the event
									</p>
									<p id="{uid}-access-hint" class="mt-0.5 text-xs text-gray-500">
										Granted automatically when you pay their invoice, and it expires on its own
										a week after the engagement ends.
									</p>
								</div>
								<button
									type="button"
									role="switch"
									aria-checked={grantEventAccess}
									aria-labelledby="{uid}-access-label"
									aria-describedby="{uid}-access-hint"
									disabled={grantSaving}
									class="relative h-6 w-10 flex-shrink-0 rounded-full transition-colors duration-300 disabled:opacity-50"
									class:bg-gray-300={!grantEventAccess}
									class:bg-gray-800={grantEventAccess}
									on:click={toggleEventAccess}
								>
									<span
										class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
										class:translate-x-4={grantEventAccess}
									></span>
								</button>
							</div>

							{#if grantEventAccess}
								<div class="mt-3 grid gap-2 text-xs sm:grid-cols-2">
									<div>
										<p class="mb-1 font-medium text-green-700">They can</p>
										<ul class="space-y-0.5 text-gray-600">
											<li>· Edit the agenda, sessions and rooms</li>
											<li>· See and manage the guest list, and check people in</li>
											<li>· Manage tickets, seating and media</li>
											<li>· Send blasts and see insights</li>
											<li>· See and edit the budget</li>
										</ul>
									</div>
									<div>
										<p class="mb-1 font-medium text-red-700">They cannot</p>
										<ul class="space-y-0.5 text-gray-600">
											<li>· Touch payout, refund or resale settings</li>
											<li>· Add or remove other admins</li>
											<li>· Cancel or delete the event</li>
											<li>· Withdraw any money</li>
										</ul>
									</div>
								</div>
							{/if}

							{#if grantNote}
								<p class="mt-2 rounded bg-[#F6F6F6] p-2 text-xs text-[#5D646F]" role="status">{grantNote}</p>
							{/if}
						</div>
					{/if}
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	::-webkit-scrollbar { width: 6px; }
	::-webkit-scrollbar-thumb { background: rgba(107, 114, 128, 0.5); border-radius: 3px; }
	::-webkit-scrollbar-thumb:hover { background: rgba(107, 114, 128, 0.8); }
</style>
