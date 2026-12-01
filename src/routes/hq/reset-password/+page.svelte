<script lang="ts">
	import { page } from '$app/stores';
	import { confirmAdminPasswordReset, verifyAdminResetToken } from '$lib/services/adminRbac.services';
	import { onMount } from 'svelte';

	let token = '';
	let verifying = true;
	let tokenError = '';
	let emailMasked = '';

	let password = '';
	let confirmPassword = '';
	let showPassword = false;
	let submitting = false;
	let submitError = '';
	let done = false;

	$: pwChecks = {
		length: password.length >= 12,
		upper: /[A-Z]/.test(password),
		lower: /[a-z]/.test(password),
		number: /[0-9]/.test(password),
		special: /[^A-Za-z0-9]/.test(password)
	};
	$: pwValid = Object.values(pwChecks).every(Boolean);

	onMount(async () => {
		token = $page.url.searchParams.get('token') || '';
		if (!token) {
			tokenError = 'Missing reset token.';
			verifying = false;
			return;
		}
		try {
			const res = await verifyAdminResetToken(token);
			emailMasked = res?.emailMasked || '';
		} catch (e: any) {
			tokenError = e?.message || 'This reset link is invalid or has expired.';
		} finally {
			verifying = false;
		}
	});

	async function handleReset() {
		submitError = '';
		if (!pwValid) {
			submitError = 'Please satisfy all password requirements.';
			return;
		}
		if (password !== confirmPassword) {
			submitError = 'Passwords do not match.';
			return;
		}
		submitting = true;
		try {
			await confirmAdminPasswordReset(token, password);
			done = true;
		} catch (e: any) {
			submitError = e?.message || 'Failed to reset password.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Set New Password | Rondwell HQ</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main class="bg flex h-full min-h-screen flex-col items-stretch">
	<div class="relative w-full border-b border-[#AAA19F]">
		<header class="relative z-20 mx-auto flex max-w-screen-2xl items-center justify-between px-6 py-3 md:px-10">
			<a href="/" class="flex items-center gap-2">
				<img src="/logo.svg" alt="Rondwell Logo" class="h-8 w-auto" />
			</a>
			<span class="rounded-full bg-[#513BE2]/10 px-3 py-1 text-xs font-semibold text-[#513BE2]">
				Admin Security
			</span>
		</header>
	</div>

	<div class="h-full flex-1 px-4 py-14">
		<div class="mx-auto w-full max-w-[420px] rounded-[12px] bg-[#FDFCFB] p-6 shadow-sm">
			{#if verifying}
				<div class="py-8 text-center text-sm text-gray-500">Verifying reset link...</div>
			{:else if tokenError}
				<div class="space-y-4 py-4 text-center">
					<h2 class="text-xl font-semibold text-gray-900">Link Expired or Invalid</h2>
					<p class="text-sm text-gray-600">{tokenError}</p>
					<a href="/hq/forgot-password" class="inline-block rounded-md bg-black px-5 py-2.5 text-sm font-medium text-white hover:bg-gray-800">
						Request a New Link
					</a>
				</div>
			{:else if done}
				<div class="space-y-4 py-4 text-center">
					<div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green-50 text-green-600">
						<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M5 13l4 4L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
					</div>
					<h2 class="text-xl font-semibold text-gray-900">Password Updated</h2>
					<p class="text-sm text-gray-600">Your password has been reset and previous sessions signed out.</p>
					<a href="/hq/login" class="inline-block w-full rounded-md bg-black py-2.5 text-center text-sm font-medium text-white hover:bg-gray-800">
						Sign In to Rondwell HQ
					</a>
				</div>
			{:else}
				<div class="mb-5 space-y-1">
					<h2 class="text-2xl font-semibold text-gray-900">Set New Password</h2>
					{#if emailMasked}
						<p class="text-sm text-gray-500">Resetting password for <strong>{emailMasked}</strong></p>
					{/if}
				</div>

				<div class="space-y-4">
					<div>
						<label for="rp-pw" class="mb-1 block text-xs font-medium text-gray-700">New Password</label>
						<div class="relative">
							<input id="rp-pw" type={showPassword ? 'text' : 'password'} bind:value={password}
								placeholder="Min 12 characters"
								class="h-[40px] w-full rounded-md border border-gray-300 px-3 pr-12 text-sm focus:ring-2 focus:ring-black focus:outline-none" />
							<button type="button" on:click={() => (showPassword = !showPassword)}
								class="absolute top-1/2 right-3 -translate-y-1/2 text-xs text-gray-500">
								{showPassword ? 'Hide' : 'Show'}
							</button>
						</div>
					</div>

					<div class="grid grid-cols-2 gap-1.5 rounded-lg bg-gray-50 p-2.5 text-[11px]">
						<span class={pwChecks.length ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ 12+ characters</span>
						<span class={pwChecks.upper ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ Uppercase</span>
						<span class={pwChecks.lower ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ Lowercase</span>
						<span class={pwChecks.number ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ Number</span>
						<span class={pwChecks.special ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ Symbol</span>
					</div>

					<div>
						<label for="rp-confirm" class="mb-1 block text-xs font-medium text-gray-700">Confirm New Password</label>
						<input id="rp-confirm" type="password" bind:value={confirmPassword}
							class="h-[40px] w-full rounded-md border border-gray-300 px-3 text-sm focus:ring-2 focus:ring-black focus:outline-none" />
					</div>

					{#if submitError}
						<p class="text-sm text-red-500">{submitError}</p>
					{/if}

					<button on:click={handleReset} disabled={submitting}
						class="w-full rounded-md bg-black py-2.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60">
						{submitting ? 'Updating...' : 'Reset Password'}
					</button>
				</div>
			{/if}
		</div>
	</div>
</main>

<style>
	.bg {
		background: conic-gradient(
			from 10.7deg at 50.03% 44.27%,
			rgba(242, 243, 246, 0.92) -135.02deg,
			rgba(240, 245, 245, 0.99) 34.46deg,
			#f0f5f5 75.11deg,
			#fae9fa 134.76deg,
			#ffefec 175.96deg,
			#fbebf6 184.8deg,
			rgba(250, 233, 250, 0.36) 203.89deg,
			rgba(242, 243, 246, 0.92) 224.98deg,
			rgba(240, 245, 245, 0.99) 394.46deg
		);
	}
</style>
