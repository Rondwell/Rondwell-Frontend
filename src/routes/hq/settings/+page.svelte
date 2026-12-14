<script lang="ts">
	import { page } from '$app/stores';
	import {
		changeAdminPassword,
		getAdminProfile,
		getAdminUser,
		setAdminAuth,
		updateAdminProfile
	} from '$lib/services/admin.services';
	import { adminRbac, hydrateAdminRbac } from '$lib/stores/adminRbac.store';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import { onMount } from 'svelte';

	let activeTab = 'profile';
	let profile: any = {
		name: '',
		email: '',
		role: '',
		roleName: '',
		department: '',
		title: '',
		lastLogin: '',
		permissions: [] as string[],
		isSuperAdmin: false
	};
	let loading = true;
	/** Live profile fetch failed; the form shows the sign-in copy (or nothing) and says so. */
	let profileError = '';
	let profileFromCache = false;

	let nameInput = '';
	let emailInput = '';
	let titleInput = '';
	let saving = false;

	let currentPassword = '';
	let newPassword = '';
	let confirmPassword = '';
	let changingPassword = false;

	let toast = '';
	let toastType: 'success' | 'error' = 'success';

	function showToast(msg: string, type: 'success' | 'error' = 'success') {
		toast = msg;
		toastType = type;
		setTimeout(() => (toast = ''), 3500);
	}

	onMount(() => {
		const tabParam = $page.url.searchParams.get('tab');
		if (tabParam && ['profile', 'security', 'permissions'].includes(tabParam)) {
			activeTab = tabParam;
		}
		void loadProfile();
	});

	async function loadProfile() {
		profileError = '';
		profileFromCache = false;
		try {
			const data = await getAdminProfile();
			profile = data;
			nameInput = data.name || '';
			emailInput = data.email || '';
			titleInput = data.title || '';
		} catch (e: any) {
			reportNonFatal('hq-settings:profile', e);
			profileError = e?.message || 'Could not load your profile.';
			const cached = getAdminUser();
			if (cached) {
				profileFromCache = true;
				profile = cached;
				nameInput = cached.name || '';
				emailInput = cached.email || '';
				titleInput = cached.title || '';
			}
		} finally {
			loading = false;
		}
	}

	async function handleSaveProfile() {
		saving = true;
		try {
			const updated = await updateAdminProfile({ name: nameInput, email: emailInput });
			profile = { ...profile, ...updated };
			await hydrateAdminRbac(true);
			showToast('Profile updated');
		} catch (e: any) {
			showToast(e.message, 'error');
		} finally {
			saving = false;
		}
	}

	async function handleChangePassword() {
		if (!currentPassword || !newPassword) {
			showToast('Fill in all fields', 'error');
			return;
		}
		if (newPassword !== confirmPassword) {
			showToast('Passwords do not match', 'error');
			return;
		}
		if (newPassword.length < 12) {
			showToast('Password must be at least 12 characters', 'error');
			return;
		}
		changingPassword = true;
		try {
			const res = await changeAdminPassword(currentPassword, newPassword);
			if (res?.data?.token) {
				await setAdminAuth(res.data.token, { ...profile, mustChangePassword: false });
			}
			await hydrateAdminRbac(true);
			showToast('Password changed and session refreshed');
			currentPassword = '';
			newPassword = '';
			confirmPassword = '';
		} catch (e: any) {
			showToast(e.message, 'error');
		} finally {
			changingPassword = false;
		}
	}

	const tabs = [
		{ id: 'profile', label: 'Profile' },
		{ id: 'security', label: 'Security' },
		{ id: 'permissions', label: 'My Permissions' }
	];

	$: effectivePerms = $adminRbac.loaded
		? $adminRbac.permissions
		: profile.permissions || [];
</script>

<svelte:head><title>Settings | Rondwell HQ</title></svelte:head>

{#if toast}
	<div class="fixed top-6 right-6 z-50 rounded-lg px-4 py-3 text-sm text-white shadow-lg {toastType === 'success' ? 'bg-green-600' : 'bg-red-600'}">
		{toast}
	</div>
{/if}

<div class="max-w-3xl">
	<div class="mb-6">
		<h1 class="text-3xl font-semibold text-gray-900">Settings</h1>
		<p class="mt-1 text-sm text-gray-500">Manage your admin profile, credentials, and inspect your RBAC permissions.</p>
	</div>

	<div class="mb-8">
		<nav class="flex gap-1 border-b border-gray-200">
			{#each tabs as tab}
				<button
					on:click={() => (activeTab = tab.id)}
					class="border-b-2 px-4 pb-3 text-sm font-medium transition {activeTab === tab.id ? 'border-[#DB3EC6] text-[#DB3EC6]' : 'border-transparent text-gray-500 hover:text-gray-700'}"
				>
					{tab.label}
				</button>
			{/each}
		</nav>
	</div>

	{#if loading}
		<div class="animate-pulse space-y-4">
			{#each Array(4) as _}<div class="h-12 w-full rounded-lg bg-gray-200"></div>{/each}
		</div>
	{:else if activeTab === 'profile'}
		<div class="space-y-8">
			<div>
				<h2 class="mb-1 text-xl font-medium text-gray-900">Admin Profile</h2>
				<p class="mb-6 text-sm text-[#8C8F93]">Update your admin account details.</p>

				{#if profileError}
					<InlineRetry
						class="mb-6"
						message={profileFromCache ? 'Showing the profile saved at sign-in' : 'Profile unavailable'}
						detail={profileError}
						onRetry={loadProfile}
					/>
				{/if}

				<div class="mb-6 flex items-center gap-4">
					<div class="flex h-16 w-16 items-center justify-center rounded-full bg-[#513BE2]/10 text-xl font-semibold text-[#513BE2]">
						{profile.name?.charAt(0) || 'A'}
					</div>
					<div>
						<p class="font-medium text-gray-800">{profile.name}</p>
						<div class="mt-1 flex flex-wrap items-center gap-2">
							<span class="rounded-full bg-[#513BE2]/10 px-2.5 py-0.5 text-xs font-semibold text-[#513BE2]">
								{profile.roleName || (profile.role === 'super_admin' ? 'Super Admin' : 'Admin')}
							</span>
							{#if profile.department}
								<span class="text-xs text-gray-500">· {profile.department}</span>
							{/if}
						</div>
					</div>
				</div>

				<div class="space-y-4">
					<div>
						<label for="admin-name" class="mb-1 block text-sm font-medium text-[#84857A]">Name</label>
						<input id="admin-name" type="text" bind:value={nameInput}
							class="h-[44px] w-full rounded-lg bg-white px-4 shadow-sm focus:ring-1 focus:ring-[#513BE2] focus:outline-none" />
					</div>
					<div>
						<label for="admin-email-setting" class="mb-1 block text-sm font-medium text-[#84857A]">Email</label>
						<input id="admin-email-setting" type="email" bind:value={emailInput}
							class="h-[44px] w-full rounded-lg bg-white px-4 shadow-sm focus:ring-1 focus:ring-[#513BE2] focus:outline-none" />
					</div>
				</div>

				<!-- Without any loaded profile the inputs are blank; saving them would overwrite real values. -->
				<button on:click={handleSaveProfile} disabled={saving || (!!profileError && !profileFromCache)}
					class="mt-6 rounded-lg bg-black px-6 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50">
					{saving ? 'Saving...' : 'Save Changes'}
				</button>
			</div>

			{#if profile.lastLogin}
				<div class="border-t border-gray-200 pt-6">
					<p class="text-xs text-gray-400">Last login: {new Date(profile.lastLogin).toLocaleString()}</p>
				</div>
			{/if}
		</div>
	{:else if activeTab === 'security'}
		<div>
			{#if $page.url.searchParams.get('forcePasswordChange') === '1' || profile.mustChangePassword}
				<div class="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
					<strong>Temporary Password Active:</strong> Please change your password to a permanent 12+ character password.
				</div>
			{/if}
			<h2 class="mb-1 text-xl font-medium text-gray-900">Change Password</h2>
			<p class="mb-6 text-sm text-[#8C8F93]">Update your admin password (minimum 12 characters). All other active sessions will be signed out.</p>

			<div class="space-y-4">
				<div>
					<label for="current-pw" class="mb-1 block text-sm font-medium text-[#84857A]">Current Password</label>
					<input id="current-pw" type="password" bind:value={currentPassword}
						class="h-[44px] w-full rounded-lg bg-white px-4 shadow-sm focus:ring-1 focus:ring-[#513BE2] focus:outline-none" />
				</div>
				<div>
					<label for="new-pw" class="mb-1 block text-sm font-medium text-[#84857A]">New Password</label>
					<input id="new-pw" type="password" bind:value={newPassword} placeholder="Min 12 characters"
						class="h-[44px] w-full rounded-lg bg-white px-4 shadow-sm focus:ring-1 focus:ring-[#513BE2] focus:outline-none" />
				</div>
				<div>
					<label for="confirm-pw" class="mb-1 block text-sm font-medium text-[#84857A]">Confirm New Password</label>
					<input id="confirm-pw" type="password" bind:value={confirmPassword}
						class="h-[44px] w-full rounded-lg bg-white px-4 shadow-sm focus:ring-1 focus:ring-[#513BE2] focus:outline-none" />
				</div>
			</div>

			<button on:click={handleChangePassword} disabled={changingPassword}
				class="mt-6 rounded-lg bg-black px-6 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50">
				{changingPassword ? 'Changing...' : 'Change Password'}
			</button>
		</div>
	{:else if activeTab === 'permissions'}
		<div class="space-y-4">
			<div class="rounded-2xl border border-gray-100 bg-white p-5">
				<h2 class="text-lg font-semibold text-gray-900">Effective Access Matrix</h2>
				<p class="mt-1 text-xs text-gray-500">
					Role: <strong>{profile.roleName || profile.roleSlug}</strong>
					{#if $adminRbac.isSuperAdmin || profile.isSuperAdmin}
						<span class="ml-2 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">Unrestricted Super Admin (*)</span>
					{/if}
				</p>
				<div class="mt-4 flex flex-wrap gap-2">
					{#each effectivePerms as perm}
						<code class="rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs text-gray-700">{perm}</code>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</div>
