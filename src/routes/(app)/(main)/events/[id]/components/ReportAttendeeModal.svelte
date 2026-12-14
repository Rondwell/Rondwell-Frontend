<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { reportAttendee } from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import { cleanErrorMessage } from '$lib/utils/errorMessage';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher } from 'svelte';

	export let open = false;
	export let eventId = '';
	export let attendeeId = '';

	/** `reported` — the server also marks the attendee DECLINED, so parents should refresh. */
	const dispatch = createEventDispatcher<{ reported: void }>();

	let notes = '';
	let block = false;
	let submitting = false;
	/** Shown in the dialog; a failed report used to do nothing visible at all. */
	let errorMessage = '';

	function toggleBlock() {
		block = !block;
	}

	function close() {
		if (submitting) return;
		open = false;
		errorMessage = '';
	}

	async function submitReport() {
		if (submitting) return;
		submitting = true;
		errorMessage = '';
		try {
			await reportAttendee(eventId, attendeeId, notes, block);
			open = false;
			// Matches the server: the report is recorded for review and the
			// attendee's status is set to Declined.
			toast.success('Report submitted. This guest is now marked Declined.');
			dispatch('reported');
			notes = '';
			block = false;
		} catch (e: any) {
			errorMessage = cleanErrorMessage(e?.message || 'Could not submit the report.');
		} finally {
			submitting = false;
		}
	}
</script>

{#if open}
	<div
		use:modal={{ onClose: close, closeOnEscape: !submitting, disabled: submitting, initialFocus: '#report-notes' }}
		class="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-3"
		role="dialog"
		aria-modal="true"
		aria-labelledby="report-attendee-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={submitting}
			on:click={close}
		></button>
		<div class="relative z-10 w-full max-w-md overflow-hidden rounded-xl bg-[#F4F5F6] shadow-xl">
			<div class="relative space-y-4 px-6 py-6">
				<!-- Close Button -->
				<button
					type="button"
					class="absolute top-4 right-4 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#EBECED] text-xl leading-none text-gray-700 disabled:opacity-50"
					on:click={close}
					disabled={submitting}
					aria-label="Close"
				>
					<Icon icon="mdi:close" class="text-lg font-bold" />
				</button>

				<!-- Icon -->
				<div class="flex h-14 w-14 items-center justify-center rounded-full bg-[#F5DCDD]">
					<img src="/report attendee.svg" alt="" class="h-9 w-9" />
				</div>

				<h2 id="report-attendee-title" class="text-xl font-semibold text-gray-900">Report Attendee</h2>
				<p class="text-sm leading-snug text-[#8E8E90]">
					Please share any information about the guest being disruptive, abusive, or otherwise a related issue.
				</p>

				<!-- Notes -->
				<div>
					<label for="report-notes" class="mb-1 block text-sm font-medium text-gray-700">Notes</label>
					<textarea
						id="report-notes"
						bind:value={notes}
						rows="4"
						placeholder="Provide any additional information that may be helpful."
						class="w-full resize-none rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-800 placeholder-gray-400 focus:border-gray-400 focus:outline-none"
					></textarea>
				</div>

				<!-- Block Toggle -->
				<div class="flex items-center justify-between">
					<span id="block-toggle-label" class="text-sm font-medium text-gray-700">Block guest for future events</span>
					<button
						type="button"
						role="switch"
						aria-checked={block}
						aria-labelledby="block-toggle-label"
						class="relative h-6 w-10 rounded-full transition-colors duration-300"
						class:bg-gray-300={!block}
						class:bg-gray-800={block}
						disabled={submitting}
						on:click={toggleBlock}
					>
						<span
							class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
							class:translate-x-4={block}
						></span>
					</button>
				</div>

				{#if errorMessage}
					<p class="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">{errorMessage}</p>
				{/if}

				<!-- Submit Button -->
				<button
					type="button"
					class="w-full rounded-lg bg-[#DE292F] py-3 text-center font-medium text-white transition hover:bg-[#C42428] disabled:opacity-60"
					disabled={submitting}
					on:click={submitReport}
				>
					{submitting ? 'Submitting…' : 'Submit Report'}
				</button>
			</div>
		</div>
	</div>
{/if}
