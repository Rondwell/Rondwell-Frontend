<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { cancelCollaboration, getCollaboration, resendInvoiceEmail, sendCollaborationQuote, updateCollaborationStatus, uploadCollaborationDeliverable, uploadVendorMedia } from '$lib/services/vendor.services';
	import { downloadInvoice, downloadReceipt } from '$lib/services/invoice.services';
	import { toast } from '$lib/stores/toast.store';
	import { formatMoney, majorToKobo } from '$lib/utils/money';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';

	// FE-P1-01: every monetary string here routes through `formatMoney`. We
	// carry the collaboration's `currency` (or `budgetCurrency`) from the
	// inbound payload — never assume NGN. Quote-side amounts use
	// `quotedCurrency` from the quote envelope.
	function formatCollabBudget(c: any): string {
		if (!c?.budget) return '—';
		const ccy = c.currency || c.budgetCurrency || 'NGN';
		return formatMoney(majorToKobo(Number(c.budget), ccy), ccy);
	}
	function formatQuoteAmount(quote: any): string {
		if (!quote?.quotedAmount) return '—';
		const ccy = quote.quotedCurrency || 'NGN';
		return formatMoney(majorToKobo(Number(quote.quotedAmount), ccy), ccy);
	}

	export let open = false;
	export let collaborationId = '';
	export let initialData: any = null;
	export let onStatusChanged: () => void = () => {};

	let loading = true;
	let loadError = false;
	let collab: any = null;
	let actionLoading = '';
	let statusDropdownOpen = false;
	let fileInput: HTMLInputElement;
	let uploading = false;
	let showInvoiceConfirm = false;
	let invoiceSending = false;
	let invoiceSentSuccess = false;
	let resendingInvoice = false;
	let resendMessage = '';

	// Invoice form. The amount is EDITABLE — collaborations created from an
	// organizer invitation have no pre-set budget, which previously left the
	// vendor with no way to bill at all. Pre-filled from budget when present.
	let invoiceAmount: number | string = '';
	let invoiceCurrency = 'NGN';
	let invoiceMessage = '';
	let invoiceError = '';

	$: if (open && collaborationId) loadDetail();
	$: if (!open) { showInvoiceConfirm = false; invoiceSentSuccess = false; }

	// Requests in flight keep the drawer open (Escape, backdrop and close button).
	$: busy = invoiceSending || uploading || resendingInvoice || !!actionLoading;
	function close() { if (!busy) open = false; }

	// Dynamic status options based on current collaboration status
	$: validStatusOptions = getValidStatusOptions(collab?.status);

	function getValidStatusOptions(currentStatus: string): { label: string; value: string; color: string }[] {
		switch (currentStatus) {
			case 'ACCEPTED':
				return [{ label: 'Cancel Collaboration', value: 'CANCELLED', color: 'text-red-600' }];
			case 'PAYMENT_PENDING':
				return [{ label: 'Cancel Collaboration', value: 'CANCELLED', color: 'text-red-600' }];
			case 'CONFIRMED':
				return [{ label: 'Cancel Collaboration', value: 'CANCELLED', color: 'text-red-600' }];
			default:
				return [{ label: 'Cancel Collaboration', value: 'CANCELLED', color: 'text-red-600' }];
		}
	}

	function getStatusLabel(s: string): string {
		const map: Record<string, string> = {
			ACCEPTED: 'Accepted',
			PAYMENT_PENDING: 'Invoice Sent — Awaiting Payment',
			CONFIRMED: 'Paid & Confirmed',
			CANCELLED: 'Cancelled',
		};
		return map[s] || s;
	}

	async function loadDetail() {
		collab = initialData;
		loading = true;
		loadError = false;
		try { collab = await getCollaboration(collaborationId); }
		catch (e) {
			// Fall back to the list row, but say so: it lacks invoice/payment detail.
			loadError = true;
			reportNonFatal('vendor-collab:accepted-detail', e, { collaborationId });
		}
		finally {
			loading = false;
			// Pre-fill the invoice form from the RFQ budget (if the organizer
			// selected a product at invite time) — otherwise leave blank for the
			// vendor to enter their own price.
			if (collab && (invoiceAmount === '' || invoiceAmount === undefined)) {
				invoiceAmount = collab.budget || '';
				invoiceCurrency = collab.currency || collab.budgetCurrency || 'NGN';
			}
		}
	}

	async function handleStatusUpdate(status: string) {
		actionLoading = status;
		statusDropdownOpen = false;
		try {
			await updateCollaborationStatus(collaborationId, status);
			if (status === 'CANCELLED') toast.success('Collaboration cancelled.');
			onStatusChanged();
			await loadDetail();
		} catch (e: any) {
			toast.error(e?.message || "Couldn't update this collaboration. Please try again.");
		}
		finally { actionLoading = ''; }
	}

	async function handleSendInvoice() {
		const amount = Number(invoiceAmount);
		if (!amount || amount <= 0) { invoiceError = 'Enter a valid amount greater than 0'; return; }
		invoiceSending = true;
		invoiceError = '';
		try {
			await sendCollaborationQuote(collaborationId, {
				quotedAmount: amount,
				quotedCurrency: invoiceCurrency || 'NGN',
				message: invoiceMessage || `Invoice for ${collab.title || 'service'} — ${collab.eventName || 'event'}`,
			});
			showInvoiceConfirm = false;
			invoiceSentSuccess = true;
			setTimeout(() => { invoiceSentSuccess = false; }, 4000);
			onStatusChanged();
			await loadDetail();
		} catch (e: any) { invoiceError = e?.message || 'Failed to send invoice'; }
		finally { invoiceSending = false; }
	}

	async function handleResendInvoice() {
		if (resendingInvoice) return;
		resendingInvoice = true;
		resendMessage = '';
		try {
			const result = await resendInvoiceEmail(collaborationId);
			resendMessage = result.message || 'Invoice email resent!';
			setTimeout(() => (resendMessage = ''), 4000);
		} catch (e: any) {
			resendMessage = e.message || 'Failed to resend';
			setTimeout(() => (resendMessage = ''), 4000);
		} finally {
			resendingInvoice = false;
		}
	}

	// Mirrors the products-service upload middleware (`/vendor/upload`): 5 MB,
	// JPEG/PNG/WEBP/PDF/MP4. Checking here saves a doomed upload.
	const DELIVERABLE_MAX_BYTES = 5 * 1024 * 1024;
	const DELIVERABLE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'video/mp4'];

	async function uploadDeliverable(file: File) {
		if (!DELIVERABLE_TYPES.includes(file.type)) {
			toast.error(`${file.name} isn't supported. Upload a JPEG, PNG, WEBP, PDF or MP4 file.`);
			return;
		}
		if (file.size > DELIVERABLE_MAX_BYTES) {
			toast.error(`${file.name} is larger than 5 MB. Please upload a smaller file.`);
			return;
		}
		uploading = true;
		try {
			const url = await uploadVendorMedia(file);
			// The deliverables endpoint's validator requires `name` (and strips
			// `type`), although the service typing only declares `{ url, type }`.
			const deliverable = { name: file.name, url, type: file.type.startsWith('image') ? 'IMAGE' : 'DOCUMENT' };
			await uploadCollaborationDeliverable(collaborationId, deliverable);
			toast.success(`${file.name} uploaded.`);
			await loadDetail();
		} catch (e: any) {
			toast.error(e?.message || `Couldn't upload ${file.name}. Please try again.`);
		}
		finally { uploading = false; }
	}

	function handleFileUpload(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		// Reset so picking the same file again still fires `change`.
		input.value = '';
		if (file) uploadDeliverable(file);
	}

	function handleDrop(e: DragEvent) {
		const file = e.dataTransfer?.files?.[0];
		if (file && !uploading) uploadDeliverable(file);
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
			case 'DECLINED': case 'CANCELLED': return 'bg-[#FDEAEA] text-[#E53935]';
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
	aria-label="Accepted collaboration details"
>
	<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={busy} on:click={close}></button>
	<div class="relative z-10 flex h-full w-full max-w-xl flex-col rounded-xl bg-[#F4F5F6] shadow-xl lg:max-w-lg lg:rounded-none">

		<!-- Header -->
		<div class="flex items-center justify-between border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
			<div class="flex items-center gap-2">
				<button type="button" aria-label="Close" disabled={busy} class="disabled:opacity-50" on:click={close}><Icon icon="mdi:chevron-double-right" class="text-lg text-gray-500" aria-hidden="true" /></button>
			</div>
			<div class="flex items-center gap-1.5 sm:gap-2">
				{#if collab?.quote?.invoiceNumber}
					<button type="button" on:click={() => downloadInvoice(collaborationId, collab.quote.invoiceNumber)} class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-gray-700 shadow-sm hover:bg-gray-50 sm:text-xs">
						<Icon icon="mdi:download-outline" class="h-3 w-3" aria-hidden="true" /> Invoice
					</button>
					{#if collab.quote.quoteStatus === 'PAID' && collab.quote.paymentReference}
						<button type="button" on:click={() => downloadReceipt(String(collab.quote.paymentReference))} class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-green-700 shadow-sm hover:bg-green-50 sm:text-xs">
							<Icon icon="mdi:receipt-text-check-outline" class="h-3 w-3" aria-hidden="true" /> Receipt
						</button>
					{/if}
					{#if collab.quote.quoteStatus !== 'PAID'}
						<button type="button" on:click={handleResendInvoice} disabled={resendingInvoice} class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-blue-600 shadow-sm hover:bg-blue-50 sm:text-xs disabled:opacity-50">
							<Icon icon="mdi:email-fast-outline" class="h-3 w-3" aria-hidden="true" /> {resendingInvoice ? 'Sending...' : 'Resend Invoice'}
						</button>
					{/if}
				{:else if collab?.status === 'ACCEPTED'}
					<button type="button" on:click={() => (showInvoiceConfirm = true)} class="flex items-center gap-1 rounded-md bg-white px-2.5 py-1.5 text-[10px] font-medium text-gray-700 shadow-sm hover:bg-gray-50 sm:text-xs">
						<Icon icon="mdi:receipt-text-outline" class="h-3 w-3" aria-hidden="true" /> Issue Invoice
					</button>
				{/if}
			</div>
		</div>

		<!-- Content -->
		<div class="custom-scrollbar flex-1 overflow-y-auto px-4 pt-4 pb-6 sm:px-6 sm:pt-5">
			{#if loading && !collab}
				<div class="animate-pulse space-y-4"><div class="h-44 w-full rounded-xl bg-gray-200"></div><div class="h-6 w-48 rounded bg-gray-200"></div><div class="h-32 w-full rounded-lg bg-gray-100"></div></div>
			{:else if loadError && !collab}
				<InlineRetry
					message="Couldn't load this collaboration."
					detail="Check your connection and try again."
					onRetry={loadDetail}
				/>
			{:else if collab}
				{#if loadError}
					<InlineRetry
						class="mb-4"
						message="Showing the summary from your list."
						detail="The latest invoice and payment details couldn't be loaded."
						onRetry={loadDetail}
					/>
				{/if}

				<!-- Success Toast -->
				{#if invoiceSentSuccess}
					<div class="mb-4 flex items-center gap-2 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-700">
						<svg class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" /></svg>
						Invoice sent! The organizer will receive an email with payment details.
					</div>
				{/if}
				{#if resendMessage}
					<div class="mb-4 flex items-center gap-2 rounded-lg px-4 py-3 text-sm {resendMessage.includes('Failed') || resendMessage.includes('limit') ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}">
						{resendMessage}
					</div>
				{/if}

				<!-- Invoice Form -->
				{#if showInvoiceConfirm}
					<div class="mb-5 rounded-xl border-2 border-[#DB3EC6]/20 bg-purple-50 p-5">
						<div class="mb-3 flex items-center gap-2">
							<Icon icon="mdi:receipt-text-check-outline" class="h-5 w-5 text-[#DB3EC6]" />
							<h3 class="text-sm font-bold text-gray-900">Issue Invoice</h3>
						</div>
						<p class="mb-4 text-xs text-gray-600">
							Send an invoice to <strong>{collab.organizerName || 'the organizer'}</strong> for
							<strong>{collab.title || collab.description || 'your service'}</strong>{#if collab.eventName} — {collab.eventName}{/if}.
						</p>

						{#if invoiceError}
							<p role="alert" class="mb-3 text-xs text-red-500">{invoiceError}</p>
						{/if}

						<div class="mb-4 space-y-3 rounded-lg bg-white p-3">
							<div class="flex gap-2">
								<div class="w-28">
									<label for="inv-ccy" class="mb-1 block text-[10px] font-medium text-gray-500">Currency</label>
									<select id="inv-ccy" bind:value={invoiceCurrency} class="w-full rounded-md border border-gray-200 px-2 py-2 text-xs text-gray-900 focus:outline-none">
										<option value="NGN">NGN ₦</option>
										<option value="USD">USD $</option>
										<option value="GBP">GBP £</option>
									</select>
								</div>
								<div class="flex-1">
									<label for="inv-amt" class="mb-1 block text-[10px] font-medium text-gray-500">Amount <span class="text-[#DB3EC6]">*</span></label>
									<input id="inv-amt" type="number" min="0" step="0.01" bind:value={invoiceAmount} placeholder="0.00" class="w-full rounded-md border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-900 focus:outline-none" />
								</div>
							</div>
							<div>
								<label for="inv-msg" class="mb-1 block text-[10px] font-medium text-gray-500">Message <span class="text-gray-400">(Optional)</span></label>
								<textarea id="inv-msg" bind:value={invoiceMessage} rows="2" maxlength="500" placeholder="Add a note for the organizer..." class="w-full resize-none rounded-md border border-gray-200 px-3 py-2 text-xs text-gray-900 focus:outline-none"></textarea>
							</div>
						</div>

						<div class="flex gap-2">
							<button type="button" on:click={() => { showInvoiceConfirm = false; invoiceError = ''; }} disabled={invoiceSending} class="flex-1 rounded-lg border border-gray-200 px-4 py-2.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">
								Cancel
							</button>
							<button type="button" on:click={handleSendInvoice} disabled={invoiceSending} class="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#131517] px-4 py-2.5 text-xs font-bold text-white hover:bg-gray-800 disabled:opacity-50">
								{#if invoiceSending}
									<div class="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white"></div>
									Sending...
								{:else}
									<Icon icon="mdi:send" class="h-3 w-3" />
									Send Invoice
								{/if}
							</button>
						</div>
					</div>
				{/if}

				<!-- Hero -->
				<div class="mb-5 flex h-44 w-full items-center justify-center rounded-xl bg-gradient-to-br from-green-100 to-teal-100 sm:h-52">
					<Icon icon="mdi:check-decagram" class="h-20 w-20 text-green-300" />
				</div>

				<div class="mb-1 flex items-center gap-2">
					<span class="rounded bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-400">Product/Service Name</span>
				</div>
				<h2 class="text-lg font-bold text-gray-900 leading-tight sm:text-xl">{collab.title || collab.description || 'Collaboration'}</h2>

				<!-- Status & Payment Info -->
				<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
					<div class="flex items-start gap-2 mb-3">
						<Icon icon="mdi:swap-vertical" class="mt-0.5 h-4 w-4 shrink-0 text-gray-500" />
						<div>
							<p class="text-[10px] text-gray-400">Order Status</p>
							<span class="mt-0.5 inline-block rounded px-2 py-0.5 text-[10px] font-medium {getStatusClass(collab.status)}">{getStatusLabel(collab.status)}</span>
						</div>
					</div>
					{#if collab.startDate}
						<div class="flex items-start gap-2 mb-3">
							<div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[9px] font-bold text-blue-600">
								{new Date(collab.startDate).toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}<br/>{new Date(collab.startDate).getDate()}
							</div>
							<p class="text-xs font-medium text-gray-800">{formatDateTime(collab.startDate)}</p>
						</div>
					{/if}
					<div class="flex items-start gap-2">
						<Icon icon="mdi:cash" class="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
						<div><p class="text-[10px] text-gray-400">Product Price</p><p class="text-sm font-bold text-gray-900">{collab.budget ? formatCollabBudget(collab) : '—'}</p></div>
					</div>
				</div>

				<!-- Invoice Details (if invoice has been sent) -->
				{#if collab.quote?.invoiceNumber}
					<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
						<h3 class="mb-3 text-sm font-bold text-gray-900">Invoice Details</h3>
						<div class="space-y-2">
							<div class="flex items-center justify-between">
								<span class="text-xs text-gray-400">Invoice #</span>
								<span class="text-xs font-medium text-gray-800">{collab.quote.invoiceNumber}</span>
							</div>
							<div class="flex items-center justify-between">
								<span class="text-xs text-gray-400">Amount</span>
								<span class="text-sm font-bold text-gray-900">{formatQuoteAmount(collab.quote)}</span>
							</div>
							<div class="flex items-center justify-between">
								<span class="text-xs text-gray-400">Payment Status</span>
								<span class="rounded px-2 py-0.5 text-[10px] font-medium {collab.quote.quoteStatus === 'PAID' ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-600'}">{collab.quote.quoteStatus === 'PAID' ? 'Paid' : 'Awaiting Payment'}</span>
							</div>
							{#if collab.quote.paidAt}
								<div class="flex items-center justify-between">
									<span class="text-xs text-gray-400">Paid on</span>
									<span class="text-xs text-gray-800">{formatDate(collab.quote.paidAt)}</span>
								</div>
							{/if}
						</div>
					</div>
				{/if}

				<!-- Upload Deliverables -->
				<div class="mt-5 rounded-xl border border-gray-200 bg-white p-4">
					<h3 class="mb-3 text-sm font-bold text-gray-900">Upload Deliverables</h3>
					<div class="flex min-h-[120px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 bg-gray-50 p-4 text-center"
						on:drop|preventDefault={handleDrop}
						on:dragover|preventDefault
						role="region" aria-label="Upload area">
						<Icon icon="mdi:cloud-upload-outline" class="mb-1 h-6 w-6 text-gray-400" aria-hidden="true" />
						<p class="text-xs text-gray-600">Choose a file or drag & drop it here.</p>
						<p class="text-[10px] text-gray-400">JPEG, PNG, WEBP, PDF or MP4, up to 5 MB.</p>
						<button type="button" on:click={() => fileInput?.click()} disabled={uploading} class="mt-2 rounded-lg border border-gray-300 px-4 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">
							{uploading ? 'Uploading...' : 'Browse File'}
						</button>
						<input bind:this={fileInput} type="file" class="hidden" accept=".jpg,.jpeg,.png,.webp,.pdf,.mp4" aria-label="Choose a deliverable file" on:change={handleFileUpload} />
					</div>
				</div>

				<!-- ═══ Conversation History ═══
				     Read-only by design. The box that used to sit here was a textarea
				     with no send button: `handleSendMessage` existed but nothing in the
				     markup ever called it, so anything typed was silently discarded.
				     It was removed rather than wired, because a working vendor→organizer
				     reply needs its own design pass (threading, delivery state, the
				     notification the organizer gets). The products-service bug that
				     stored replies empty is now fixed, so that work is unblocked. -->
			{/if}
		</div>

		<!-- Footer -->
		<div class="flex items-center justify-between border-t border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
			<span class="text-[10px] text-gray-400 sm:text-xs">{collab?.updatedAt ? `Updated ${formatDate(collab.updatedAt)}` : ''}</span>
			<div class="flex items-center gap-2">
				{#if collab && collab.status !== 'CANCELLED' && collab.status !== 'CONFIRMED'}
					<button type="button" on:click={() => handleStatusUpdate('CANCELLED')} disabled={!!actionLoading} class="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">
						<Icon icon={actionLoading === 'CANCELLED' ? 'mdi:loading' : 'mdi:close'} class="h-3.5 w-3.5 {actionLoading === 'CANCELLED' ? 'animate-spin' : ''}" aria-hidden="true" /> {actionLoading === 'CANCELLED' ? 'Cancelling...' : 'Cancel'}
					</button>
				{/if}
				{#if collab?.status === 'ACCEPTED' && !collab?.quote?.invoiceNumber}
					<button type="button" on:click={() => (showInvoiceConfirm = true)} disabled={invoiceSending} class="flex items-center gap-1.5 rounded-lg bg-black px-4 py-2 text-xs font-bold text-white hover:bg-gray-800 disabled:opacity-50">
						<Icon icon="mdi:receipt-text-outline" class="h-3.5 w-3.5" aria-hidden="true" /> Issue Invoice
					</button>
				{:else if collab?.status === 'CONFIRMED'}
					<span class="flex items-center gap-1.5 rounded-lg bg-green-100 px-4 py-2 text-xs font-bold text-green-700">
						<Icon icon="mdi:check" class="h-3.5 w-3.5" /> Paid & Confirmed
					</span>
				{:else if collab?.status === 'PAYMENT_PENDING'}
					<span class="flex items-center gap-1.5 rounded-lg bg-orange-100 px-4 py-2 text-xs font-medium text-orange-700">
						<Icon icon="mdi:clock-outline" class="h-3.5 w-3.5" /> Awaiting Payment
					</span>
				{/if}
			</div>
		</div>
	</div>
</div>
{/if}

<style>
	.custom-scrollbar::-webkit-scrollbar { width: 4px; }
	.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
	.custom-scrollbar::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 9999px; }
</style>