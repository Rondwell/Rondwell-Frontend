<script lang="ts">
	import { requestAdminPasswordReset } from '$lib/services/adminRbac.services';

	let email = '';
	let loading = false;
	let sent = false;
	let errorMsg = '';

	async function handleSubmit() {
		errorMsg = '';
		if (!email.trim()) {
			errorMsg = 'Please enter your admin email address.';
			return;
		}
		loading = true;
		try {
			await requestAdminPasswordReset(email.trim());
			sent = true;
		} catch (e: any) {
			errorMsg = e?.message || 'Unable to process request.';
		} finally {
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>Forgot Password | Rondwell HQ</title>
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

	<div class="h-full flex-1 px-4 py-16">
		<div class="mx-auto w-full max-w-[405px] rounded-[12px] bg-[#FDFCFB] p-6 shadow-sm">
			{#if sent}
				<div class="space-y-4 text-center py-4">
					<div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green-50 text-green-600">
						<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M5 13l4 4L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
					</div>
					<h2 class="text-xl font-semibold text-gray-900">Check your inbox</h2>
					<p class="text-sm text-gray-600">
						If an active Rondwell HQ account exists for <strong>{email}</strong>, a password reset link has been sent (valid for 60 minutes).
					</p>
					<a href="/hq/login" class="inline-block w-full rounded-md bg-black py-2.5 text-center text-sm font-medium text-white hover:bg-gray-800">
						Back to Sign In
					</a>
				</div>
			{:else}
				<div class="mb-6 space-y-2">
					<h2 class="text-2xl font-semibold text-gray-900">Reset Password</h2>
					<p class="text-sm text-[#919091]">
						Enter your admin staff email and we'll send you a secure reset link.
					</p>
				</div>

				<div class="space-y-4">
					<div>
						<label for="fp-email" class="mb-1 block text-sm font-medium">Admin Email</label>
						<input
							id="fp-email"
							type="email"
							bind:value={email}
							placeholder="admin@rondwell.com"
							class="h-[41.25px] w-full rounded-md border border-gray-300 px-3 py-2 focus:ring-2 focus:ring-black focus:outline-none"
						/>
					</div>

					{#if errorMsg}
						<p class="text-sm text-red-500">{errorMsg}</p>
					{/if}

					<button
						on:click={handleSubmit}
						disabled={loading}
						class="w-full rounded-md bg-black py-2.5 font-medium text-white hover:bg-gray-800 disabled:opacity-60"
					>
						{loading ? 'Sending link...' : 'Send Reset Link'}
					</button>

					<p class="text-center text-xs text-gray-500">
						<a href="/hq/login" class="font-medium text-[#513BE2] hover:underline">← Back to HQ Login</a>
					</p>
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
