<script module lang="ts">
	let instanceCount = 0;
</script>

<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { sendSpeakerMessage } from '$lib/services/event.services';
	import { createEventDispatcher } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open: boolean = false;
	export let speakerData: any = null;
	export let eventId: string = '';
	export let eventTitle: string = '';

	const uid = `send-mail-${++instanceCount}`;
	let subject = '';
	let message = '';
	let sending = false;
	let sendError = '';
	let sendSuccess = '';

	$: if (open && speakerData) {
		subject = `Message regarding ${eventTitle || 'Event'}`;
		message = '';
		sendError = '';
		sendSuccess = '';
	}

	function getSpeakerName(): string {
		return speakerData?.displayName || speakerData?.applicationDetails?.contactEmail || 'Speaker';
	}

	function close() {
		if (sending) return;
		open = false;
	}

	async function handleSend() {
		if (!message.trim()) {
			sendError = 'Please enter a message';
			return;
		}
		if (!speakerData?.id || !eventId) return;

		sending = true;
		sendError = '';
		sendSuccess = '';
		try {
			await sendSpeakerMessage(eventId, speakerData.id, {
				subject,
				message,
				email: speakerData.applicationDetails?.contactEmail,
			});
			sendSuccess = 'Message sent successfully!';
			dispatch('sent');
			setTimeout(() => { open = false; sendSuccess = ''; }, 1500);
		} catch (e: any) {
			sendError = e.message || 'Failed to send message';
		} finally {
			sending = false;
		}
	}
</script>

{#if open}
	<div
		use:modal={{ onClose: close, closeOnEscape: !sending, disabled: sending }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-2 backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-labelledby="{uid}-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={sending}
			on:click={close}
		></button>
		<div class="relative z-10 flex h-full max-h-130 w-full max-w-lg flex-col rounded-lg bg-white shadow-lg">
			<!-- Header -->
			<div class="flex items-center justify-between border-b border-gray-200 px-6 py-4">
				<div class="flex items-center gap-3">
					<button
						type="button"
						aria-label="Close"
						disabled={sending}
						on:click={close}
						class="-m-3 flex h-11 w-11 items-center justify-center disabled:opacity-50"
					>
						<svg width="16" height="15" viewBox="0 0 16 15" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
							<rect y="12.8203" width="9.9258" height="1.96151" rx="0.980754" transform="rotate(-45 0 12.8203)" fill="#68696B"/>
							<rect x="1.38867" width="10.0318" height="1.96151" rx="0.980754" transform="rotate(45 1.38867 0)" fill="#68696B"/>
							<rect x="7.10547" y="12.8203" width="9.9258" height="1.96151" rx="0.980754" transform="rotate(-45 7.10547 12.8203)" fill="#68696B"/>
							<rect x="8.49414" width="10.0318" height="1.96151" rx="0.980754" transform="rotate(45 8.49414 0)" fill="#68696B"/>
						</svg>
					</button>
					<p id="{uid}-title" class="font-medium">Send Message to {getSpeakerName()}</p>
				</div>
			</div>

			<!-- Body -->
			<div class="custom-scrollbar flex-1 overflow-y-auto px-5 py-4">
				<h3 class="mb-1 font-semibold text-gray-800">Compose Message</h3>
				<p class="text-xs font-medium text-gray-500">This message will be sent to their email address.</p>

				{#if sendError}
					<p class="mt-2 text-sm text-red-500" role="alert">{sendError}</p>
				{/if}
				{#if sendSuccess}
					<p class="mt-2 text-sm text-green-600" role="status">{sendSuccess}</p>
				{/if}

				<div class="mt-4">
					<!-- Subject -->
					<div class="mb-3">
						<label class="mb-1 block text-sm font-medium text-gray-700" for="{uid}-subject">Subject</label>
						<input id="{uid}-subject" type="text" maxlength={200} bind:value={subject} class="w-full rounded-md border border-gray-200 bg-white p-3 text-sm font-medium text-gray-700 focus:border-gray-400 focus:outline-none" />
					</div>

					<!--
						Message body. The event service escapes it before it reaches the
						email template (only line breaks survive), so the old Bold / Italic /
						Heading / List buttons — which appended literal `<strong></strong>`
						tags — and the handler-less "More options" menu were removed.
					-->
					<label class="mb-1 block text-sm font-medium text-gray-700" for="{uid}-body">Message</label>
					<textarea id="{uid}-body" rows="8" maxlength={5000} placeholder="Write your message here..." bind:value={message} class="w-full resize-none rounded-md border border-gray-200 bg-white p-3 text-sm text-gray-700 placeholder-gray-400 focus:border-gray-400 focus:outline-none"></textarea>

					<p class="mt-1 text-xs text-gray-400">
						They'll receive this by email as plain text; line breaks are kept.
					</p>
				</div>
			</div>

			<!-- Footer -->
			<div class="mt-auto flex items-center justify-between border-t px-5 py-3">
				<button type="button" on:click={close} disabled={sending} class="min-h-[44px] text-sm font-medium text-gray-500 hover:text-gray-700 disabled:opacity-50">Cancel</button>
				<button type="button" on:click={handleSend} disabled={sending} class="flex min-h-[44px] items-center gap-2 rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50">
					{sending ? 'Sending...' : 'Send Message'}
				</button>
			</div>
		</div>
	</div>
{/if}
