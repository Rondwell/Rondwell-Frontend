<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { setAdminAuth } from '$lib/services/admin.services';
	import { acceptAdminInvite, verifyAdminInvite } from '$lib/services/adminRbac.services';
	import { hydrateAdminRbac } from '$lib/stores/adminRbac.store';
	import { onMount } from 'svelte';

	let token = '';
	let verifying = true;
	let inviteError = '';
	let inviteInfo: {
		name: string;
		email: string;
		department: string;
		title: string;
		roleName: string;
		roleDescription: string;
		roleColor: string;
		inviterName: string;
		expiresAt: string;
	} | null = null;

	let nameInput = '';
	let password = '';
	let confirmPassword = '';
	let showPassword = false;
	let submitting = false;
	let submitError = '';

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
			inviteError = 'Missing invitation token. Please use the link sent to your email.';
			verifying = false;
			return;
		}
		try {
			inviteInfo = await verifyAdminInvite(token);
			nameInput = inviteInfo?.name || '';
		} catch (e: any) {
			inviteError = e?.message || 'This invitation link is invalid or has expired.';
		} finally {
			verifying = false;
		}
	});

	async function handleAccept() {
		submitError = '';
		if (!pwValid) {
			submitError = 'Please satisfy all password complexity requirements.';
			return;
		}
		if (password !== confirmPassword) {
			submitError = 'Passwords do not match.';
			return;
		}
		submitting = true;
		try {
			const res = await acceptAdminInvite({ token, password, name: nameInput.trim() || undefined });
			await setAdminAuth(res.token, res.admin);
			await hydrateAdminRbac(true);
			await goto('/hq');
		} catch (e: any) {
			submitError = e?.message || 'Failed to activate account.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Accept Staff Invitation | Rondwell HQ</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main class="bg flex h-full min-h-screen flex-col items-stretch">
	<div class="relative w-full border-b border-[#AAA19F]">
		<header class="relative z-20 mx-auto flex max-w-screen-2xl items-center justify-between px-6 py-3 md:px-10">
			<a href="/" class="flex items-center gap-2">
				<img src="/logo.svg" alt="Rondwell Logo" class="h-8 w-auto" />
			</a>
			<span class="rounded-full bg-[#513BE2]/10 px-3 py-1 text-xs font-semibold text-[#513BE2]">
				Admin Staff Onboarding
			</span>
		</header>
	</div>

	<div class="h-full flex-1 px-4 py-12">
		<div class="mx-auto w-full max-w-[440px] rounded-[14px] bg-[#FDFCFB] p-6 shadow-sm">
			{#if verifying}
				<div class="space-y-3 py-8 text-center">
					<div class="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#513BE2] border-t-transparent"></div>
					<p class="text-sm text-gray-500">Verifying your staff invitation...</p>
				</div>
			{:else if inviteError}
				<div class="space-y-4 py-4 text-center">
					<div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-500">
						<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 9v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
					</div>
					<h2 class="text-xl font-semibold text-gray-900">Invitation Unavailable</h2>
					<p class="text-sm text-gray-600">{inviteError}</p>
					<a href="/hq/login" class="inline-block rounded-lg bg-black px-5 py-2.5 text-sm font-medium text-white hover:bg-gray-800">
						Go to HQ Login
					</a>
				</div>
			{:else if inviteInfo}
				<div class="mb-5 space-y-2">
					<h2 class="text-2xl font-semibold text-gray-900">
						Join <span class="gradient-text">Rondwell</span> HQ
					</h2>
					<p class="text-sm text-[#6B7280]">
						Invited by <strong>{inviteInfo.inviterName}</strong> as
						<span class="font-semibold text-[#513BE2]">{inviteInfo.roleName}</span>
					</p>
					{#if inviteInfo.roleDescription}
						<p class="rounded-lg bg-[#513BE2]/5 p-2.5 text-xs text-gray-600">{inviteInfo.roleDescription}</p>
					{/if}
				</div>

				<div class="space-y-4">
					<div>
						<label for="inv-email" class="mb-1 block text-xs font-medium text-gray-500">Email</label>
						<input id="inv-email" type="email" value={inviteInfo.email} disabled
							class="h-[40px] w-full rounded-md border border-gray-200 bg-gray-100 px-3 text-sm text-gray-600" />
					</div>

					<div>
						<label for="inv-name" class="mb-1 block text-xs font-medium text-gray-700">Full Name</label>
						<input id="inv-name" type="text" bind:value={nameInput}
							class="h-[40px] w-full rounded-md border border-gray-300 px-3 text-sm focus:ring-2 focus:ring-black focus:outline-none" />
					</div>

					<div>
						<label for="inv-pw" class="mb-1 block text-xs font-medium text-gray-700">Create Password</label>
						<div class="relative">
							<input id="inv-pw" type={showPassword ? 'text' : 'password'} bind:value={password}
								placeholder="Min 12 characters"
								class="h-[40px] w-full rounded-md border border-gray-300 px-3 pr-10 text-sm focus:ring-2 focus:ring-black focus:outline-none" />
							<button type="button" on:click={() => (showPassword = !showPassword)}
								class="absolute top-1/2 right-3 -translate-y-1/2 text-xs text-gray-500 hover:text-gray-800">
								{showPassword ? 'Hide' : 'Show'}
							</button>
						</div>
					</div>

					<div class="grid grid-cols-2 gap-1.5 rounded-lg bg-gray-50 p-2.5 text-[11px]">
						<span class={pwChecks.length ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ 12+ characters</span>
						<span class={pwChecks.upper ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ Uppercase letter</span>
						<span class={pwChecks.lower ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ Lowercase letter</span>
						<span class={pwChecks.number ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ Number</span>
						<span class={pwChecks.special ? 'text-green-600 font-medium' : 'text-gray-400'}>✓ Special character</span>
					</div>

					<div>
						<label for="inv-confirm" class="mb-1 block text-xs font-medium text-gray-700">Confirm Password</label>
						<input id="inv-confirm" type="password" bind:value={confirmPassword}
							class="h-[40px] w-full rounded-md border border-gray-300 px-3 text-sm focus:ring-2 focus:ring-black focus:outline-none" />
					</div>

					{#if submitError}
						<p class="text-sm text-red-500">{submitError}</p>
					{/if}

					<button on:click={handleAccept} disabled={submitting}
						class="w-full rounded-md bg-black py-2.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60">
						{submitting ? 'Activating Account...' : 'Activate Account & Sign In'}
					</button>
				</div>
			{/if}
		</div>
	</div>
</main>

<style>
	.gradient-text {
		background: linear-gradient(90deg, #db3ec6 0%, #513be2 100%);
		-webkit-background-clip: text;
		-webkit-text-fill-color: transparent;
		background-clip: text;
	}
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
