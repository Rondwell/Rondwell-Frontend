<script lang="ts">
	import { createEventDispatcher, onMount, tick } from 'svelte';
	import { toast } from '$lib/stores/toast.store';
	import { resendSpeakerInvitation, updateSpeakerDetails } from '$lib/services/event.services';
	import { downloadInvoice, downloadReceipt } from '$lib/services/invoice.services';
	import ApproveParticipant from './ApproveParticipant.svelte';
	import Assign from './Assign.svelte';
	import CreateOrder from './CreateOrder.svelte';
	import DeclineParticipant from './DeclineParticipant.svelte';
	import ManageContribution from './ManageContribution.svelte';
	import IssueExhibitorInvoice from './IssueExhibitorInvoice.svelte';
	import ProfileDetail from './ProfileDetail.svelte';
	import RemoveParticipant from './RemoveParticipant.svelte';
	import SendMail from './SendMail.svelte';
	import SendReminder from './SendReminder.svelte';

	/**
	 * Row action menu for one participant. Anchored to the `relative` wrapper
	 * the parent renders around its ⋯ trigger; the parent passes `open` and
	 * resets its own state on `close`.
	 */
	const dispatch = createEventDispatcher();

	export let open = false;
	export let participant = 'speaker';
	export let speakerData: any = null;
	export let eventId = '';
	export let eventTitle = '';

	interface MenuItem {
		label: string;
		icon: string;
	}

	let dropdownEl: HTMLElement;
	let positionAbove = false;
	/** Whatever had focus when the menu opened (the ⋯ trigger for keyboard users). */
	let returnFocusTo: HTMLElement | null = null;

	let visibility = speakerData?.isPublic ?? true;
	let savingVisibility = false;
	let showEmailTemplate = false;
	let showRemoveParticipant = false;
	let showProfile = false;
	let showAssign = false;
	let showSendReminder = false;
	let showApproveParticipant = false;
	let showDeclineParticipant = false;
	let showManageContribution = false;
	let showCreateOrder = false;
	let showIssueInvoice = false;

	$: {
		visibility = speakerData?.isPublic ?? true;
	}

	// Check if participant was added via collaboration (not manually)
	$: isCollaborationAdded =
		speakerData?.source === 'COLLABORATION' || !!speakerData?.applicationDetails?.additionalInfo?.collaborationId;

	// Money/document context for invoice + receipt + pay actions.
	$: collaborationId = speakerData?.applicationDetails?.additionalInfo?.collaborationId || '';
	$: invoiceNumber = speakerData?.paymentDetails?.invoiceNumber || '';
	$: paymentReference = speakerData?.paymentDetails?.paymentReference || '';
	$: isPaid = speakerData?.paymentDetails?.paymentStatus === 'COMPLETED';
	// The organizer can pay a vendor/speaker once they've issued an invoice
	// (collaboration exists) and it isn't already settled.
	$: canPayInvoice = (participant === 'vendor' || participant === 'speaker') && !!collaborationId && !isPaid;
	$: canDownloadInvoice = !!(collaborationId && invoiceNumber);
	$: canDownloadReceipt = !!(isPaid && paymentReference);

	/**
	 * Audit P2-15: this used to be an unassigned `let items: any[]` filled once
	 * at mount, so the menu went stale whenever the list reloaded a participant
	 * in place (e.g. "Approve Application" stayed after approval). It is now a
	 * pure function of the role and the participant's current fields, re-run
	 * by the reactive statement below whenever any of them change.
	 */
	function buildMenu(
		role: string,
		data: any,
		flags: { collaborationAdded: boolean; canPay: boolean; canDownloadInvoice: boolean; canDownloadReceipt: boolean }
	): MenuItem[] {
		const status = data?.status;
		const invitedOrApplied = status === 'INVITED' || status === 'APPLIED';
		const canRemind = status === 'INVITED' || status === 'ACCEPTED';
		let entries: Array<MenuItem | false> = [];

		if (role === 'speaker') {
			entries = [
				{ label: 'View/Edit Details', icon: '/eye.svg' },
				{ label: 'Assign Session', icon: '/profile.svg' },
				{ label: 'Manage Visibility', icon: '' },
				{ label: 'Send Message', icon: '/message-text.svg' },
				canRemind && { label: 'Send Reminder', icon: '/clock.svg' },
				status === 'INVITED' && { label: 'Resend Invitation', icon: '/send-2.svg' },
				{ label: 'Remove Speaker', icon: '/delete-icon.svg' }
			];
		} else if (role === 'exhibitor') {
			entries = [
				{ label: 'View/Edit Details', icon: '/eye.svg' },
				invitedOrApplied && { label: 'Approve Application', icon: '/clipboard-tick.svg' },
				invitedOrApplied && { label: 'Decline Invitation', icon: '/clipboard-close.svg' },
				(status === 'APPROVED' || status === 'PENDING_APPROVAL') && { label: 'Manage Contribution/Payment', icon: '/setting.svg' },
				['APPROVED', 'ACCEPTED', 'CONFIRMED', 'PENDING_APPROVAL'].includes(status) && { label: 'Booth Invoice & Payment', icon: '/setting.svg' },
				{ label: 'Manage Visibility', icon: '' },
				{ label: 'Send Message', icon: '/message-text.svg' },
				canRemind && { label: 'Send Reminder', icon: '/clock.svg' },
				status === 'INVITED' && { label: 'Resend Invitation', icon: '/send-3.svg' },
				(data?.boothStatus === 'PUBLISHED' || data?.boothStatus === 'SET_UP') && { label: 'View Digital Booth', icon: '/eye-2.svg' },
				{ label: 'Remove Exhibitor', icon: '/delete-icon.svg' }
			];
		} else if (role === 'vendor') {
			entries = [
				{ label: flags.collaborationAdded ? 'View Details' : 'View/Edit Details', icon: '/eye.svg' },
				(status === 'APPROVED' || status === 'CONFIRMED') && { label: 'Create Order', icon: '/box-tick.svg' },
				{ label: 'View All Orders', icon: '/document-search.svg' },
				invitedOrApplied && { label: 'Approve Application', icon: '/clipboard-tick.svg' },
				invitedOrApplied && { label: 'Decline Invitation', icon: '/clipboard-close.svg' },
				{ label: 'Manage Visibility', icon: '' },
				{ label: 'Send Message', icon: '/message-text.svg' },
				canRemind && { label: 'Send Reminder', icon: '/clock.svg' },
				{ label: 'Remove Vendor', icon: '/delete-icon.svg' }
			];
		}

		// Shared money/document actions appended to every role's menu.
		entries.push(
			flags.canPay && { label: 'Pay Invoice', icon: '/setting.svg' },
			flags.canDownloadInvoice && { label: 'Download Invoice', icon: '/download-icon.svg' },
			flags.canDownloadReceipt && { label: 'Download Receipt', icon: '/download-icon.svg' }
		);

		return entries.filter((item): item is MenuItem => item !== false);
	}

	$: menuItems = buildMenu(participant, speakerData, {
		collaborationAdded: isCollaborationAdded,
		canPay: canPayInvoice,
		canDownloadInvoice,
		canDownloadReceipt
	});

	async function handleDownloadInvoice() {
		const r = await downloadInvoice(collaborationId, invoiceNumber);
		if (!r.ok) toast.error(r.message || 'Invoice not available yet');
	}
	async function handleDownloadReceipt() {
		const r = await downloadReceipt(String(paymentReference));
		if (!r.ok) toast.error(r.message || 'Receipt not available yet');
	}
	function handlePayInvoice() {
		const type = participant === 'speaker' ? 'speaker' : 'vendor';
		window.open(`/pay-invoice?collaborationId=${encodeURIComponent(collaborationId)}&type=${type}`, '_blank');
	}
	async function handleResendInvitation() {
		if (!speakerData?.id || !eventId) return;
		try {
			await resendSpeakerInvitation(eventId, speakerData.id);
			toast.success('Invitation resent successfully');
			dispatch('updated');
		} catch (e: any) {
			toast.error(e?.message || 'Failed to resend invitation');
		}
	}

	/**
	 * The switch reflects the saved state: it flips immediately, and flips back
	 * with an error toast if the server rejects the change (it used to stay
	 * flipped after a failure that only reached the console).
	 */
	async function toggleVisibility() {
		if (savingVisibility || !speakerData?.id || !eventId) return;
		const next = !visibility;
		visibility = next;
		savingVisibility = true;
		try {
			await updateSpeakerDetails(eventId, speakerData.id, { isPublic: next });
			toast.success(next ? 'Visibility turned on' : 'Visibility turned off');
			dispatch('updated');
		} catch (e: any) {
			visibility = !next;
			toast.error(e?.message || "Couldn't update visibility. Please try again.");
		} finally {
			savingVisibility = false;
		}
	}

	function closeMenu() {
		open = false;
		dispatch('close');
	}

	function handleItemClick(label: string) {
		// Park focus on the trigger before this item unmounts: a dialog opened
		// below hands focus back to whatever was focused when it opened.
		returnFocusTo?.focus();
		if (label.includes('Send Message')) {
			showEmailTemplate = true;
		} else if (label.startsWith('Remove')) {
			showRemoveParticipant = true;
		} else if (label.startsWith('View/Edit Details') || label.startsWith('View Details')) {
			showProfile = true;
		} else if (label.startsWith('Edit Details')) {
			showProfile = true;
		} else if (label.startsWith('Assign Session')) {
			showAssign = true;
		} else if (label.startsWith('Send Reminder')) {
			showSendReminder = true;
		} else if (label.startsWith('Resend Invitation')) {
			handleResendInvitation();
		} else if (label.startsWith('Approve Application')) {
			showApproveParticipant = true;
		} else if (label.startsWith('Decline Invitation')) {
			showDeclineParticipant = true;
		} else if (label.startsWith('Manage Contribution/Payment')) {
			showManageContribution = true;
		} else if (label.startsWith('Booth Invoice & Payment')) {
			showIssueInvoice = true;
		} else if (label.startsWith('View Digital Booth')) {
			// Open booth preview in new tab
			if (speakerData?.id && eventId) {
				window.open(`/event-page/${eventId}/booth/${speakerData.id}`, '_blank');
			}
		} else if (label.startsWith('Create Order')) {
			showCreateOrder = true;
		} else if (label.startsWith('View All Orders')) {
			// Open the participant profile which surfaces their order/payment
			// history (contribution + invoice status).
			showProfile = true;
		} else if (label.startsWith('Pay Invoice')) {
			handlePayInvoice();
		} else if (label.startsWith('Download Invoice')) {
			handleDownloadInvoice();
		} else if (label.startsWith('Download Receipt')) {
			handleDownloadReceipt();
		}
		closeMenu();
	}

	// Anchored menu, not a dialog: Escape closes it and returns focus to the trigger.
	function handleWindowKeydown(event: KeyboardEvent) {
		if (!open || event.key !== 'Escape' || event.defaultPrevented) return;
		event.preventDefault();
		closeMenu();
		returnFocusTo?.focus();
	}

	$: if (open && typeof document !== 'undefined') {
		const active = document.activeElement;
		returnFocusTo = active instanceof HTMLElement && active !== document.body ? active : null;
	}

	/**
	 * Flip the menu above its trigger when there's no room below. Measured from
	 * this menu's own anchor (the parent's `relative` wrapper): the parents used
	 * to pass one `bind:this` shared by every row, i.e. always the last row.
	 */
	function updateDropdownPosition() {
		const anchor = dropdownEl?.parentElement;
		if (!dropdownEl || !anchor) return;
		const anchorRect = anchor.getBoundingClientRect();
		const dropdownHeight = dropdownEl.offsetHeight + 250;
		const spaceBelow = window.innerHeight - anchorRect.bottom;
		const spaceAbove = anchorRect.top;
		positionAbove = spaceBelow < dropdownHeight && spaceAbove > dropdownHeight;
	}

	$: if (open) {
		tick().then(updateDropdownPosition);
	}

	onMount(() => {
		window.addEventListener('resize', updateDropdownPosition);
		window.addEventListener('scroll', updateDropdownPosition, true);
		return () => {
			window.removeEventListener('resize', updateDropdownPosition);
			window.removeEventListener('scroll', updateDropdownPosition, true);
		};
	});
</script>

<svelte:window on:keydown={handleWindowKeydown} />

{#if open}
	<div
		bind:this={dropdownEl}
		class="custom-scrollbar absolute right-0 z-50 flex max-h-80 w-72 flex-col overflow-hidden overflow-y-auto rounded-xl bg-white p-2 text-[15px] text-[#768387] shadow-lg transition-all"
		class:bottom-full={positionAbove}
		class:top-full={!positionAbove}
		style="margin-top: 8px; margin-bottom: 8px;"
	>
		{#each menuItems as item (item.label)}
			{#if item.label === 'Manage Visibility'}
				<button
					type="button"
					role="switch"
					aria-checked={visibility}
					disabled={savingVisibility}
					on:click={toggleVisibility}
					class="flex min-h-[44px] w-full cursor-pointer items-center justify-between p-2 text-left hover:bg-[#EBECED] disabled:cursor-wait disabled:opacity-60"
				>
					<span>{item.label}<span class="sr-only"> (show on the public event page)</span></span>
					<span
						class="flex h-5 w-8 items-center rounded-full p-1 transition-all"
						class:bg-gray-300={!visibility}
						class:bg-black={visibility}
						aria-hidden="true"
					>
						<span class="h-4 w-4 transform rounded-full bg-white shadow-md transition-all" class:translate-x-2={visibility}></span>
					</span>
				</button>
			{:else}
				<button
					type="button"
					on:click={() => handleItemClick(item.label)}
					class="flex min-h-[44px] w-full cursor-pointer items-center justify-between p-2 text-left hover:bg-[#EBECED]"
				>
					<span>{item.label}</span>
					<img src={item.icon} alt="" class="h-5 w-5" />
				</button>
			{/if}
		{/each}
	</div>
{/if}

<SendMail bind:open={showEmailTemplate} {speakerData} {eventId} {eventTitle} on:sent={() => dispatch('updated')} />
<RemoveParticipant bind:open={showRemoveParticipant} {participant} {speakerData} {eventId} on:removed={() => dispatch('updated')} />
<ProfileDetail bind:open={showProfile} {participant} {speakerData} {eventId} on:save={() => dispatch('updated')} on:close={() => (showProfile = false)} />
<Assign bind:open={showAssign} {speakerData} {eventId} on:assigned={() => dispatch('updated')} />
<SendReminder bind:open={showSendReminder} {participant} {speakerData} {eventId} on:sent={() => dispatch('updated')} />
<ApproveParticipant bind:open={showApproveParticipant} {participant} {speakerData} {eventId} on:approved={() => dispatch('updated')} />
<DeclineParticipant bind:open={showDeclineParticipant} {participant} {speakerData} {eventId} on:declined={() => dispatch('updated')} />
<ManageContribution bind:open={showManageContribution} {participant} {speakerData} {eventId} on:updated={() => dispatch('updated')} />
<CreateOrder bind:open={showCreateOrder} {speakerData} {eventId} on:ordered={() => dispatch('updated')} />
{#if participant === 'exhibitor'}
	<IssueExhibitorInvoice bind:open={showIssueInvoice} {speakerData} {eventId} {eventTitle} on:issued={() => dispatch('updated')} />
{/if}
