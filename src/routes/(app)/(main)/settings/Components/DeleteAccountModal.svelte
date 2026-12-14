<script lang="ts">
	/**
	 * Account deletion — OTP-confirmed, immediate.
	 *
	 * Flow:
	 *   1. Intro screen with the consequences.
	 *   2. "Send confirmation code" → backend emails a 6-digit OTP.
	 *   3. User enters the OTP → account is closed immediately, the user is
	 *      signed out everywhere, local auth is cleared and we redirect to /auth.
	 *
	 * Backend reference:
	 *   POST /api/v1/profile/me/deletion/request   → emails OTP
	 *   POST /api/v1/profile/me/deletion/confirm   → verifies OTP + deletes
	 */
	import { confirmAccountDeletion, requestAccountDeletion } from '$lib/services/wallet.services';
	import { clearUser } from '$lib/stores/auth.store';
	import { goto } from '$app/navigation';
	import { modal } from '$lib/actions/modal';
	import { portal } from '$lib/utils/portal';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher } from 'svelte';
	import { fade, scale } from 'svelte/transition';

	export let open = false;

	// Kept for API compatibility with the parent (Account.svelte); emitted as
	// null on close and after deletion completes.
	const dispatch = createEventDispatcher<{ statusChange: { scheduledFor: string | null } }>();

	let reason = '';
	let otp = '';
	let maskedEmail = '';
	let submitting = false;
	let error = '';
	let mode: 'intro' | 'otp' | 'done' = 'intro';

	async function handleRequest() {
		submitting = true;
		error = '';
		try {
			const result = await requestAccountDeletion(reason);
			maskedEmail = result.email;
			mode = 'otp';
		} catch (e: any) {
			error = e?.message ?? 'Failed to send confirmation code. Please try again.';
		} finally {
			submitting = false;
		}
	}

	async function handleConfirm() {
		if (otp.trim().length < 6) {
			error = 'Enter the 6-digit code from your email.';
			return;
		}
		submitting = true;
		error = '';
		try {
			await confirmAccountDeletion(otp.trim());
			mode = 'done';
			dispatch('statusChange', { scheduledFor: null });
			// Kick the user out: clear local auth and send them to the auth screen.
			clearUser();
			setTimeout(() => goto('/auth'), 1500);
		} catch (e: any) {
			error = e?.message ?? 'Invalid or expired code. Please try again.';
		} finally {
			submitting = false;
		}
	}

	async function resendCode() {
		submitting = true;
		error = '';
		try {
			const result = await requestAccountDeletion(reason);
			maskedEmail = result.email;
		} catch (e: any) {
			error = e?.message ?? 'Failed to resend code.';
		} finally {
			submitting = false;
		}
	}

	function close() {
		if (mode === 'done') return; // deletion in progress — don't allow dismiss
		if (submitting) return; // a request is in flight
		open = false;
		reason = '';
		otp = '';
		error = '';
		mode = 'intro';
	}
</script>

{#if open}
	<div
		use:portal
		use:modal={{ onClose: close, closeOnEscape: !submitting && mode !== 'done', disabled: submitting }}
		class="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-labelledby="delete-account-title"
		transition:fade={{ duration: 140 }}
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={submitting || mode === 'done'}
			on:click={close}
		></button>
		<div
			class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-gray-200/80 bg-white p-5 shadow-2xl sm:p-6"
			transition:scale={{ duration: 160, start: 0.97 }}
		>
			{#if mode !== 'done'}
				<button
					type="button"
					on:click={close}
					disabled={submitting}
					aria-label="Close"
					class="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
				>
					<Icon icon="mdi:close" class="text-lg" />
				</button>
			{/if}

			{#if mode === 'done'}
				<!-- Deletion complete — brief confirmation before redirect. -->
				<div class="flex flex-col items-center py-6 text-center">
					<div class="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50">
						<Icon icon="mdi:check-circle-outline" class="text-3xl text-emerald-600" />
					</div>
					<h2 id="delete-account-title" class="text-lg font-bold tracking-tight text-[#17161E]">Account deleted</h2>
					<p class="mt-2 text-xs text-[#6B6878] sm:text-sm">
						You've been signed out. Redirecting you now…
					</p>
				</div>
			{:else if mode === 'otp'}
				<!-- OTP confirmation step. -->
				<div class="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-red-50">
					<Icon icon="mdi:email-lock-outline" class="text-2xl text-red-600" />
				</div>
				<h2 id="delete-account-title" class="text-lg font-bold tracking-tight text-[#17161E]">Enter confirmation code</h2>
				<p class="mt-1.5 text-xs leading-relaxed text-[#6B6878] sm:text-sm">
					We sent a 6-digit code to <strong class="text-[#17161E]">{maskedEmail || 'your email'}</strong>. Enter it below to
					permanently delete your account. This cannot be undone.
				</p>

				<input
					bind:value={otp}
					aria-label="6-digit confirmation code"
					autocomplete="one-time-code"
					disabled={submitting}
					inputmode="numeric"
					maxlength="6"
					placeholder="______"
					class="mt-4 w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.5em] text-[#17161E] outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100"
				/>

				{#if error}
					<p class="mt-3 rounded-xl bg-red-50 p-2.5 text-xs font-medium text-red-700">{error}</p>
				{/if}

				<div class="mt-3 text-xs text-[#6B6878]">
					Didn't get it?
					<button
						type="button"
						on:click={resendCode}
						disabled={submitting}
						class="font-semibold text-red-600 underline disabled:opacity-50"
					>
						Resend code
					</button>
				</div>

				<div class="mt-5 flex flex-col gap-2 sm:flex-row">
					<button
						type="button"
						on:click={close}
						class="min-h-[44px] flex-1 rounded-xl border border-gray-200 bg-white py-2.5 text-sm font-semibold text-[#17161E] transition hover:bg-gray-50"
					>
						Cancel
					</button>
					<button
						type="button"
						on:click={handleConfirm}
						disabled={submitting}
						class="min-h-[44px] flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
					>
						{submitting ? 'Deleting…' : 'Delete my account'}
					</button>
				</div>
			{:else}
				<!-- Intro / consequences. -->
				<div class="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-red-50">
					<Icon icon="mdi:trash-can-outline" class="text-2xl text-red-600" />
				</div>
				<h2 id="delete-account-title" class="text-lg font-bold tracking-tight text-[#17161E]">Delete your account</h2>
				<p class="mt-1.5 text-xs leading-relaxed text-[#6B6878] sm:text-sm">
					We'll email you a confirmation code. Once you confirm, your account is closed
					immediately and you're signed out on all devices.
				</p>
				<ul class="mt-3.5 space-y-2 rounded-xl border border-gray-100 bg-[#FAFAFC] p-3 text-xs text-[#3C3B47] sm:text-sm">
					<li class="flex items-start gap-2">
						<Icon icon="mdi:alert-circle-outline" class="mt-0.5 flex-shrink-0 text-base text-red-500" />
						<span>This is permanent and cannot be undone.</span>
					</li>
					<li class="flex items-start gap-2">
						<Icon icon="mdi:shield-check-outline" class="mt-0.5 flex-shrink-0 text-base text-emerald-600" />
						<span>Your personal data is anonymised; financial records are kept for 7 years to meet regulatory requirements.</span>
					</li>
					<li class="flex items-start gap-2">
						<Icon icon="mdi:email-check-outline" class="mt-0.5 flex-shrink-0 text-base text-emerald-600" />
						<span>You can sign up again later with this same email.</span>
					</li>
				</ul>

				<label class="mt-4 block">
					<span class="text-xs font-semibold text-[#3C3B47]">Reason (optional)</span>
					<textarea
						bind:value={reason}
						rows="3"
						placeholder="Let us know how we could improve..."
						class="mt-1.5 w-full resize-none rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
					></textarea>
				</label>

				{#if error}
					<p class="mt-3 rounded-xl bg-red-50 p-2.5 text-xs font-medium text-red-700">{error}</p>
				{/if}

				<div class="mt-5 flex flex-col gap-2 sm:flex-row">
					<button
						type="button"
						on:click={close}
						class="min-h-[44px] flex-1 rounded-xl border border-gray-200 bg-white py-2.5 text-sm font-semibold text-[#17161E] transition hover:bg-gray-50"
					>
						Cancel
					</button>
					<button
						type="button"
						on:click={handleRequest}
						disabled={submitting}
						class="min-h-[44px] flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
					>
						{submitting ? 'Sending…' : 'Send confirmation code'}
					</button>
				</div>
			{/if}
		</div>
	</div>
{/if}
