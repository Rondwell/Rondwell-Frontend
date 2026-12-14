<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getCollaboration, sendCollaborationQuote, updateCollaborationStatus } from '$lib/services/vendor.services';
	import { toast } from '$lib/stores/toast.store';
	import { formatMoney, majorToKobo } from '$lib/utils/money';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';

	function formatCollabBudget(c: any): string {
		if (!c?.budget) return '—';
		const ccy = c.currency || c.budgetCurrency || 'NGN';
		return formatMoney(majorToKobo(Number(c.budget), ccy), ccy);
	}

	export let open = false;
	export let collaborationId = '';
	export let initialData: any = null;
	export let onStatusChanged: () => void = () => {};

	let loading = true;
	let loadError = false;
	let collab: any = null;
	let actionLoading = '';
	let showQuoteForm = false;
	let quoteAmount = '';
	let quoteCurrency = 'NGN';
	let quoteMessage = '';
	let quoteSending = false;
	let quoteError = '';
	let quoteSentSuccess = false;

	$: if (open && collaborationId) { loadDetail(); }
	$: if (!open) { showQuoteForm = false; quoteAmount = ''; quoteMessage = ''; quoteError = ''; }

	// Requests in flight keep the drawer open (Escape, backdrop and close button).
	$: busy = quoteSending || !!actionLoading;
	function close() { if (!busy) open = false; }

	async function loadDetail() {
		collab = initialData;
		loading = true;
		loadError = false;
		try {
			const detail = await getCollaboration(collaborationId);
			collab = detail;
		} catch (e) {
			// Fall back to the list row, but say so: it lacks attachments and messages.
			loadError = true;
			reportNonFatal('vendor-collab:inbound-detail', e, { collaborationId });
		}
		finally { loading = false; }
	}

	async function handleAction(status: string) {
		actionLoading = status;
		try {
			await updateCollaborationStatus(collaborationId, status);
			toast.success(status === 'ACCEPTED' ? 'Request accepted.' : status === 'DECLINED' ? 'Request declined.' : 'Request updated.');
			onStatusChanged();
			if (status === 'DECLINED' || status === 'CANCELLED') open = false;
			else await loadDetail();
		} catch (e: any) {
			toast.error(e?.message || "Couldn't update this request. Please try again.");
		}
		finally { actionLoading = ''; }
	}

	async function handleSendQuote() {
		if (!quoteAmount) return;
		quoteSending = true;
		quoteError = '';
		try {
			await sendCollaborationQuote(collaborationId, { quotedAmount: parseFloat(quoteAmount), quotedCurrency: quoteCurrency, message: quoteMessage });
			showQuoteForm = false;
			quoteAmount = ''; quoteMessage = '';
			quoteSentSuccess = true;
			setTimeout(() => { quoteSentSuccess = false; }, 3000);
			onStatusChanged();
			await loadDetail();
		} catch (e: any) {
			quoteError = e?.message || "Couldn't send the quote. Please try again.";
		}
		finally { quoteSending = false; }
	}

	/** Attachments only carry a URL; show its last path segment as the name. */
	function attachmentName(url: string): string {
		try {
			const last = new URL(url).pathname.split('/').filter(Boolean).pop();
			return last ? decodeURIComponent(last) : 'Attachment';
		} catch {
			// Not an absolute URL: a generic label is the honest fallback.
			return 'Attachment';
		}
	}

	function attachmentBadge(url: string): string {
		const name = attachmentName(url);
		const ext = name.includes('.') ? (name.split('.').pop() || '').toUpperCase() : '';
		return ext && ext.length <= 4 ? ext : 'FILE';
	}

	function formatDate(d: string) { return d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }
	function formatDateTime(d: string) {
		if (!d) return '';
		const dt = new Date(d);
		return dt.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) + ' · ' + dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	}
	function getStatusClass(s: string) {
		switch (s) {
			case 'ACCEPTED': case 'CONFIRMED': return 'bg-[#E3F4E1] text-[#3CBD2C]';
			case 'PENDING': case 'REVIEWING': return 'bg-[#FFF8E1] text-[#EAAB26]';
			case 'DECLINED': case 'REJECTED': case 'CANCELLED': return 'bg-[#FDEAEA] text-[#E53935]';
			case 'PAYMENT_PENDING': return 'bg-orange-100 text-orange-600';
			default: return 'bg-[#EBECED] text-[#616265]';
		}
	}
</script>

{#if open}
<div
	use:modal={{ onClose: close, closeOnEscape: !busy, disabled: busy }}
	class="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 p-3 backdrop-blur-sm sm:p-5 lg:justify-end lg:p-0 lg:pr-10"
	role="dialog"
	aria-modal="true"
	aria-label="Inbound request details"
>
	<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={busy} on:click={close}></button>
	<div class="relative z-10 flex h-full w-full max-w-xl flex-col rounded-xl bg-[#F4F5F6] shadow-xl lg:max-w-lg lg:rounded-none">

		<!-- Header -->
		<div class="flex items-center justify-between border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
			<div class="flex items-center gap-2">
				<button type="button" aria-label="Close" disabled={busy} class="disabled:opacity-50" on:click={close}>
					<Icon icon="mdi:chevron-double-right" class="text-lg text-gray-500" aria-hidden="true" />
				</button>
			</div>
			<div class="flex items-center gap-1.5 sm:gap-2 overflow-x-auto">
				{#if collab?.status === 'PENDING'}
					<button type="button" on:click={() => handleAction('ACCEPTED')} disabled={!!actionLoading} class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-gray-700 shadow-sm hover:bg-gray-50 sm:text-xs disabled:opacity-50">
						<Icon icon="mdi:check" class="h-3 w-3 text-green-600" aria-hidden="true" /> Accept Order
					</button>
					<button type="button" on:click={() => handleAction('DECLINED')} disabled={!!actionLoading} class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-gray-700 shadow-sm hover:bg-gray-50 sm:text-xs disabled:opacity-50">
						<Icon icon="mdi:close" class="h-3 w-3 text-red-500" aria-hidden="true" /> Decline
					</button>
					<button type="button" on:click={() => (showQuoteForm = !showQuoteForm)} aria-expanded={showQuoteForm} aria-controls="inbound-quote-form" class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-gray-700 shadow-sm hover:bg-gray-50 sm:text-xs">
						<Icon icon="mdi:currency-usd" class="h-3 w-3" aria-hidden="true" /> Quote
					</button>
				{/if}
			</div>
		</div>

		<!-- Content -->
		<div class="custom-scrollbar flex-1 overflow-y-auto px-4 pt-4 pb-6 sm:px-6 sm:pt-5">
			{#if loading && !collab}
				<div class="animate-pulse space-y-4">
					<div class="h-44 w-full rounded-xl bg-gray-200"></div>
					<div class="h-6 w-48 rounded bg-gray-200"></div>
					<div class="h-4 w-64 rounded bg-gray-100"></div>
					<div class="h-32 w-full rounded-lg bg-gray-100"></div>
				</div>
			{:else if loadError && !collab}
				<InlineRetry
					message="Couldn't load this request."
					detail="Check your connection and try again."
					onRetry={loadDetail}
				/>
			{:else if collab}
				{#if loadError}
					<InlineRetry
						class="mb-4"
						message="Showing the summary from your list."
						detail="Attachments and messages couldn't be loaded."
						onRetry={loadDetail}
					/>
				{/if}
				{#if quoteSentSuccess}
					<div class="mb-4 flex items-center gap-2 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-700">
						<svg class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" /></svg>
						Quote sent successfully! The organizer will receive an email with payment details.
					</div>
				{/if}

				<!-- Hero Image -->
				<div class="mb-5 flex h-44 w-full items-center justify-center rounded-xl bg-gradient-to-br from-purple-100 to-blue-100 sm:h-52">
					<Icon icon="mdi:handshake-outline" class="h-20 w-20 text-purple-300" />
				</div>

				<!-- Title -->
				<div class="mb-1 flex items-center gap-2">
					<span class="rounded bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-400">Inbound Request</span>
					<span class="rounded-full px-2 py-0.5 text-[10px] font-medium {getStatusClass(collab.status)}">{collab.status}</span>
				</div>
				<h2 class="text-lg font-bold text-gray-900 leading-tight sm:text-xl">
					Order Request from {collab.organizerName || collab.creatorId?.username || 'Organizer'}
				</h2>
				{#if collab.title}<p class="mt-0.5 text-sm text-gray-500">{collab.title}</p>{/if}

				<!-- ═══ Organizer & Event Info ═══ -->
				<div class="mt-6 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Organizer and event info</h3>
					<div class="space-y-3">
						<div class="flex items-center gap-3">
							<img src={collab.organizerProfilePicture || collab.creatorId?.avatar || '/rondwell-attendee.png'} alt="" class="h-9 w-9 rounded-full object-cover" />
							<div>
								<div class="flex items-center gap-1.5">
									<span class="text-sm font-medium text-gray-900">{collab.organizerName || collab.creatorId?.username || 'Organizer'}</span>
									<span class="rounded bg-green-100 px-1.5 py-0.5 text-[9px] font-medium text-green-600">Organizer</span>
								</div>
								<p class="text-xs text-gray-400">{collab.organizerEmail || collab.creatorId?.email || ''}</p>
							</div>
						</div>
						<div class="grid grid-cols-2 gap-3">
							<div class="flex items-start gap-2">
								<Icon icon="mdi:email-outline" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
								<div><p class="text-[10px] text-gray-400">Email Address</p><p class="text-xs font-medium text-gray-800">{collab.organizerEmail || collab.creatorId?.email || '—'}</p></div>
							</div>
							<div class="flex items-start gap-2">
								<Icon icon="mdi:phone-outline" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
								<div><p class="text-[10px] text-gray-400">Phone Number</p><p class="text-xs font-medium text-gray-800">—</p></div>
							</div>
						</div>
						{#if collab.startDate || collab.endDate}
							<div class="flex items-start gap-2">
								<div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[9px] font-bold text-blue-600">
									{new Date(collab.startDate || collab.createdAt).toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}<br/>{new Date(collab.startDate || collab.createdAt).getDate()}
								</div>
								<div><p class="text-xs font-medium text-gray-800">{formatDateTime(collab.startDate || collab.createdAt)}</p></div>
							</div>
						{/if}
						{#if collab.venue}
							<div class="flex items-start gap-2">
								<Icon icon="mdi:map-marker-outline" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
								<p class="text-xs font-medium text-gray-800">{collab.venue}</p>
							</div>
						{/if}
					</div>
				</div>

				<!-- ═══ Requested Service/Product ═══ -->
				<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Requested Service/Product</h3>
					<div class="space-y-3">
						<div class="flex items-start gap-2">
							<Icon icon="mdi:package-variant-closed" class="mt-0.5 h-4 w-4 shrink-0 text-purple-500" />
							<div><p class="text-[10px] text-gray-400">Product/Service Name</p><p class="text-xs font-medium text-gray-800">{collab.title || collab.description || 'Not specified'}</p></div>
						</div>
						{#if collab.duration}
							<div class="flex items-start gap-2">
								<Icon icon="mdi:clock-outline" class="mt-0.5 h-4 w-4 shrink-0 text-orange-500" />
								<div><p class="text-[10px] text-gray-400">Requested Quantity/Duration</p><p class="text-xs font-medium text-gray-800">{collab.duration} minutes</p></div>
							</div>
						{/if}
						{#if collab.proposal}
							<div class="flex items-start gap-2">
								<Icon icon="mdi:note-text-outline" class="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
								<div><p class="text-[10px] text-gray-400">Specific Notes/Requirements</p><p class="text-xs font-medium text-gray-800">{collab.proposal}</p></div>
							</div>
						{/if}
					</div>
				</div>

				<!-- ═══ Pricing & Payment ═══ -->
				<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Pricing & Payment (if applicable)</h3>
					<div class="space-y-3">
						<div class="flex items-start gap-2">
							<Icon icon="mdi:cash" class="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
							<div><p class="text-[10px] text-gray-400">Product Price</p><p class="text-xs font-bold text-gray-900">{collab.budget ? formatCollabBudget(collab) : '—'}</p></div>
						</div>
						<div class="flex items-start gap-2">
							<Icon icon="mdi:tag-outline" class="mt-0.5 h-4 w-4 shrink-0 text-yellow-600" />
							<div>
								<p class="text-[10px] text-gray-400">Product Status</p>
								<span class="mt-0.5 inline-block rounded px-2 py-0.5 text-[10px] font-medium {getStatusClass(collab.status)}">{collab.status === 'PENDING' ? 'Awaiting your Quote' : collab.status}</span>
							</div>
						</div>
						{#if collab.category}
							<div class="flex items-start gap-2">
								<Icon icon="mdi:shape-outline" class="mt-0.5 h-4 w-4 shrink-0 text-gray-500" />
								<div><p class="text-[10px] text-gray-400">Package and price</p><p class="text-xs font-medium text-gray-800">{collab.category}</p></div>
							</div>
						{/if}
					</div>

					<!-- Files: name taken from the stored URL; each opens the file. -->
					{#if collab.deliverables?.length > 0}
						<div class="mt-3 border-t border-gray-100 pt-3">
							<p class="mb-2 text-[10px] text-gray-400">Files/Attachments</p>
							<div class="space-y-2">
								{#each collab.deliverables as file}
									<a
										href={file.url}
										target="_blank"
										rel="noopener noreferrer"
										class="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 p-2 hover:bg-gray-100"
									>
										<span class="flex items-center gap-2 min-w-0">
											<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-red-50 text-[8px] font-bold text-red-500" aria-hidden="true">{attachmentBadge(file.url)}</span>
											<span class="min-w-0">
												<span class="block truncate text-xs font-medium text-gray-800">{attachmentName(file.url)}</span>
												<span class="block text-[10px] text-gray-400">{file.timestamp ? `Uploaded ${formatDate(file.timestamp)}` : 'Uploaded'}</span>
											</span>
										</span>
										<Icon icon="mdi:open-in-new" class="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
										<span class="sr-only">(opens in a new tab)</span>
									</a>
								{/each}
							</div>
						</div>
					{/if}
				</div>

				<!-- ═══ Conversation History ═══
				     Read-only by design. The box that used to sit here was a textarea
				     with no send button: `handleSendMessage` existed but nothing in the
				     markup ever called it, so anything typed was silently discarded.
				     It was removed rather than wired, because a working vendor→organizer
				     reply needs its own design pass (threading, delivery state, the
				     notification the organizer gets). The products-service bug that
				     stored replies empty is now fixed, so that work is unblocked. -->
				<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Conversation History</h3>
					{#if collab.messages?.length > 0}
						<div class="max-h-40 space-y-2 overflow-y-auto">
							{#each collab.messages as msg}
								<div class="rounded-lg bg-gray-50 p-2">
									<p class="text-xs font-medium text-gray-700">{msg.senderId}</p>
									<p class="text-xs text-gray-600">{msg.content}</p>
									<p class="mt-0.5 text-[9px] text-gray-400">{formatDate(msg.timestamp)}</p>
								</div>
							{/each}
						</div>
					{:else}
						<p class="text-xs text-gray-400">No messages on this request yet.</p>
					{/if}
				</div>

				<!-- ═══ Send Quote Form ═══ -->
				{#if showQuoteForm}
					<div id="inbound-quote-form" class="mt-5 rounded-xl border-2 border-dashed border-purple-200 bg-purple-50 p-4">
						<h3 class="mb-3 text-sm font-bold text-gray-900">Send Quote</h3>
						{#if quoteError}
							<p role="alert" class="mb-3 text-xs text-red-500">{quoteError}</p>
						{/if}
						<div class="space-y-3">
							<div class="grid grid-cols-2 gap-3">
								<div>
									<label for="inbound-quote-amount" class="mb-1 block text-xs font-medium text-gray-700">Amount</label>
									<input id="inbound-quote-amount" type="number" bind:value={quoteAmount} placeholder="0.00" class="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-gray-400 focus:outline-none" />
								</div>
								<div>
									<label for="inbound-quote-currency" class="mb-1 block text-xs font-medium text-gray-700">Currency</label>
									<select id="inbound-quote-currency" bind:value={quoteCurrency} class="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none">
										<option value="NGN">NGN (₦)</option>
										<option value="USD">USD ($)</option>
									</select>
								</div>
							</div>
							<div>
								<label for="inbound-quote-message" class="mb-1 block text-xs font-medium text-gray-700">Message</label>
								<textarea id="inbound-quote-message" bind:value={quoteMessage} rows="2" placeholder="Add a note..." class="w-full resize-none rounded-lg border border-gray-200 px-3 py-2 text-xs focus:outline-none"></textarea>
							</div>
							<div class="flex gap-2">
								<button type="button" on:click={() => { showQuoteForm = false; quoteError = ''; }} disabled={quoteSending} class="rounded-lg border border-gray-200 px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">Cancel</button>
								<button type="button" on:click={handleSendQuote} disabled={quoteSending || !quoteAmount} class="rounded-lg bg-black px-4 py-2 text-xs font-bold text-white hover:bg-gray-800 disabled:opacity-50">
									{quoteSending ? 'Sending...' : 'Send Quote'}
								</button>
							</div>
						</div>
					</div>
				{/if}
			{/if}
		</div>

		<!-- Footer -->
		<div class="flex items-center justify-between border-t border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
			<span class="text-[10px] text-gray-400 sm:text-xs">{collab?.createdAt ? `Received ${formatDate(collab.createdAt)}` : ''}</span>
			{#if collab?.status === 'PENDING'}
				<button type="button" on:click={() => (showQuoteForm = !showQuoteForm)} aria-expanded={showQuoteForm} aria-controls="inbound-quote-form" class="flex items-center gap-1.5 rounded-lg bg-black px-4 py-2 text-xs font-bold text-white hover:bg-gray-800">
					<Icon icon="mdi:currency-usd" class="h-3.5 w-3.5" aria-hidden="true" /> Send Quote
				</button>
			{/if}
		</div>
	</div>
</div>
{/if}

<style>
	.custom-scrollbar::-webkit-scrollbar { width: 4px; }
	.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
	.custom-scrollbar::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 9999px; }
</style>
