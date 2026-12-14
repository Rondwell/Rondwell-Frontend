<script lang="ts">
	import { page } from '$app/stores';
	import {
		COLLECTION_ADMIN_ROLES,
		getCollectionRoleColor,
		getCollectionRoleLabel
	} from '$lib/constants/collection-admin-roles';
	import { getCollectionAdmins } from '$lib/services/collectionAdmin.services';
	import { getActiveProfile } from '$lib/services/profile.services';
	import { getMe } from '$lib/services/settings.services';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { clickOutside } from '$lib/utils/constant';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import AddCollectionAdmin from './modal/AddCollectionAdmin.svelte';
	import UpdateCollectionAdmin from './modal/UpdateCollectionAdmin.svelte';

	$: collectionId = $page.params.id ?? '';

	let searchQuery = '';
	let showAddModal = false;
	let showUpdateModal = false;
	let editAdmin: any = null;
	let admins: any[] = [];
	let loading = true;
	/** Set when the admin list itself failed — never shown as "No admins yet". */
	let loadError = false;
	let currentUserProfile: any = null;
	let showRoleFilter = false;
	let showSortFilter = false;
	let roleFilter = 'All';
	let sortOrder = 'recent';

	const roleLabels: Record<string, { label: string; color: string }> = Object.fromEntries(
		COLLECTION_ADMIN_ROLES.map((r) => [
			r.value,
			{ label: r.label, color: `${r.color?.bg || 'bg-gray-100'} ${r.color?.text || 'text-gray-600'}` }
		])
	);

	async function loadAdmins() {
		if (!collectionId) return;
		loading = true;
		loadError = false;
		try {
			// The two profile lookups only fill in the owner's own row, so they
			// may fail without failing the list (the row then reads "You").
			const [adminList, profile, me] = await Promise.all([
				getCollectionAdmins(collectionId),
				getActiveProfile().catch((e) => {
					reportNonFatal('collection-admins:active-profile', e);
					return null;
				}),
				getMe().catch((e) => {
					reportNonFatal('collection-admins:me', e);
					return null;
				})
			]);
			currentUserProfile = profile;
			const myEmail = me?.email || '';
			const myName = profile?.name || profile?.username || '';

			admins = adminList.map((a: any) => {
				const needsEmail = !a.email || /^[a-f\d]{24}$/i.test(a.email);
				const needsName =
					!a.displayName || a.displayName === 'User' || /^[a-f\d]{24}$/i.test(a.displayName);
				const isSelfInvited = a.invitedBy === a.userId;
				if (isSelfInvited) {
					return {
						...a,
						email: needsEmail ? myEmail : a.email,
						displayName: needsName ? myName || 'You' : a.displayName
					};
				}
				if (needsName && a.email) {
					return { ...a, displayName: a.email.split('@')[0] };
				}
				return a;
			});
		} catch (e) {
			reportNonFatal('collection-admins:list', e, { collectionId });
			admins = [];
			loadError = true;
		} finally {
			loading = false;
		}
	}

	function closeFilterMenus(e: KeyboardEvent) {
		if (e.key !== 'Escape' || (!showRoleFilter && !showSortFilter)) return;
		showRoleFilter = false;
		showSortFilter = false;
	}

	onMount(() => {
		loadAdmins();
	});

	$: filteredAdmins = admins
		.filter((a) => {
			if (searchQuery) {
				const q = searchQuery.toLowerCase();
				if (
					!(a.email || '').toLowerCase().includes(q) &&
					!(a.role || '').toLowerCase().includes(q) &&
					!(a.displayName || '').toLowerCase().includes(q)
				)
					return false;
			}
			if (roleFilter !== 'All' && a.role !== roleFilter) return false;
			return true;
		})
		.sort((a, b) => {
			if (sortOrder === 'recent')
				return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
			if (sortOrder === 'oldest')
				return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
			if (sortOrder === 'name') return getAdminName(a).localeCompare(getAdminName(b));
			return 0;
		});

	function isObjectId(str: string): boolean {
		return /^[a-f\d]{24}$/i.test(str);
	}

	function getAdminName(admin: any): string {
		if (admin.displayName) return admin.displayName;
		if (admin.email && !isObjectId(admin.email)) return admin.email.split('@')[0];
		return 'Anonymous';
	}

	function getAdminEmail(admin: any): string {
		if (admin.email && !isObjectId(admin.email)) return admin.email;
		return '';
	}

	function getRoleInfo(admin: any): { label: string; color: string } {
		const c = getCollectionRoleColor(admin.role);
		return { label: getCollectionRoleLabel(admin.role), color: `${c.bg} ${c.text}` };
	}

	function formatDate(dateStr: string): string {
		if (!dateStr) return '';
		return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	}

	function timeSince(dateStr: string | undefined): string {
		if (!dateStr) return '';
		const ms = Date.now() - new Date(dateStr).getTime();
		const m = Math.floor(ms / 60000);
		if (m < 1) return 'just now';
		if (m < 60) return `${m}m ago`;
		const h = Math.floor(m / 60);
		if (h < 24) return `${h}h ago`;
		const d = Math.floor(h / 24);
		if (d < 30) return `${d}d ago`;
		const mo = Math.floor(d / 30);
		if (mo < 12) return `${mo}mo ago`;
		return `${Math.floor(mo / 12)}y ago`;
	}

	function openUpdate(admin: any) {
		editAdmin = admin;
		showUpdateModal = true;
	}
	function handleSaved() {
		showAddModal = false;
		showUpdateModal = false;
		loadAdmins();
	}
</script>

<svelte:window on:keydown={closeFilterMenus} />

<section class="px-1 py-4 sm:p-4">
	<div class="mb-3 flex flex-col justify-between gap-2 md:flex-row md:items-center">
		<span>
			<span class="flex items-center gap-1">
				<h4 class="text-lg font-medium">Admins</h4>
				<p
					class="hidden h-[22px] w-[22px] items-center justify-center rounded-full border border-black bg-[#EBECED] lg:flex"
				>
					{loadError ? '—' : admins.length}
				</p>
			</span>
			<p class="text-sm text-[#737577]">
				Admins help manage this collection and the events under it.
			</p>
		</span>
		<button
			type="button"
			on:click={() => (showAddModal = true)}
			class="flex w-full items-center justify-center gap-1 rounded-md bg-[#EBECED] px-3 py-2 text-xs font-medium text-[#616265] transition-colors hover:bg-gray-200 sm:w-fit md:text-sm"
		>
			<img src="/profile-add-2.svg" alt="" class="h-4 w-4" /> Add Admin
		</button>
	</div>

	<!-- Search -->
	<div class="mb-4 flex items-center gap-3">
		<div class="relative w-full">
			<input
				type="text"
				bind:value={searchQuery}
				placeholder="Search"
				class="h-[43px] w-full rounded-lg bg-white py-2 pl-10 pr-4 text-[#C5C6C6] focus:outline-none focus:ring-0"
			/>
			<span class="absolute left-3 top-2.5"
				><img src="/search-favorite.png" alt="" class="h-5 w-5" /></span
			>
			<span class="absolute right-0 top-2.5 border-l px-4 py-1.5 text-gray-400"
				><img src="/search-download.svg" alt="" class="h-4 w-4" /></span
			>
		</div>
	</div>

	<!-- Filters. A third "Filter" button used to sit on the left with no
	     handler at all; the role and sort menus below are the real filters. -->
	<div class="mb-4 flex items-center justify-start md:justify-end">
		<div class="flex items-center gap-3">
			<div use:clickOutside={() => (showRoleFilter = false)} class="relative">
				<button
					type="button"
					aria-haspopup="true"
					aria-expanded={showRoleFilter}
					on:click={() => (showRoleFilter = !showRoleFilter)}
					class="flex flex-shrink-0 items-center gap-2 rounded-md bg-[#EBECED] px-3 py-2 text-xs text-[#616265] md:text-sm"
				>
					<img src="/filter-edit.svg" alt="" class="h-5 w-5" />
					{roleFilter === 'All' ? 'All Admin' : roleLabels[roleFilter]?.label || roleFilter}
					<img src="/arrow-down.svg" alt="" class="h-2 w-3" />
				</button>
				{#if showRoleFilter}
					<div
						class="absolute right-0 z-50 mt-2 w-52 rounded-xl bg-white p-2 text-[15px] text-[#768387] shadow-lg"
					>
						<button type="button"
							on:click={() => {
								roleFilter = 'All';
								showRoleFilter = false;
							}}
							class="flex w-full items-center gap-2 rounded-md p-2 hover:bg-[#EBECED] {roleFilter ===
							'All'
								? 'bg-[#EBECED]'
								: ''}"><Icon icon="mdi:view-grid-outline" class="text-lg" /> All Admin</button
						>
						{#each Object.entries(roleLabels) as [key, val]}
							<button type="button"
								on:click={() => {
									roleFilter = key;
									showRoleFilter = false;
								}}
								class="flex w-full items-center gap-2 rounded-md p-2 hover:bg-[#EBECED] {roleFilter ===
								key
									? 'bg-[#EBECED]'
									: ''}"><Icon icon="mdi:account-outline" class="text-lg" /> {val.label}</button
							>
						{/each}
					</div>
				{/if}
			</div>
			<div use:clickOutside={() => (showSortFilter = false)} class="relative">
				<button
					type="button"
					aria-haspopup="true"
					aria-expanded={showSortFilter}
					on:click={() => (showSortFilter = !showSortFilter)}
					class="flex flex-shrink-0 items-center gap-2 rounded-md bg-[#EBECED] px-3 py-2 text-xs text-[#616265] md:text-sm"
				>
					<img src="/filter-edit.svg" alt="" class="h-5 w-5" />
					{sortOrder === 'recent'
						? 'Recently Joined'
						: sortOrder === 'oldest'
							? 'Oldest First'
							: 'By Name'}
					<img src="/arrow-down.svg" alt="" class="h-2 w-3" />
				</button>
				{#if showSortFilter}
					<div
						class="absolute right-0 z-50 mt-2 w-48 rounded-xl bg-white p-2 text-[15px] text-[#768387] shadow-lg"
					>
						<button type="button"
							on:click={() => {
								sortOrder = 'recent';
								showSortFilter = false;
							}}
							class="flex w-full items-center gap-2 rounded-md p-2 hover:bg-[#EBECED] {sortOrder ===
							'recent'
								? 'bg-[#EBECED]'
								: ''}"
							><Icon icon="mdi:sort-clock-descending" class="text-lg" /> Recently Joined</button
						>
						<button type="button"
							on:click={() => {
								sortOrder = 'oldest';
								showSortFilter = false;
							}}
							class="flex w-full items-center gap-2 rounded-md p-2 hover:bg-[#EBECED] {sortOrder ===
							'oldest'
								? 'bg-[#EBECED]'
								: ''}"
							><Icon icon="mdi:sort-clock-ascending" class="text-lg" /> Oldest First</button
						>
						<button type="button"
							on:click={() => {
								sortOrder = 'name';
								showSortFilter = false;
							}}
							class="flex w-full items-center gap-2 rounded-md p-2 hover:bg-[#EBECED] {sortOrder ===
							'name'
								? 'bg-[#EBECED]'
								: ''}"
							><Icon icon="mdi:sort-alphabetical-ascending" class="text-lg" /> By Name</button
						>
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Admin List -->
	{#if loading}
		<div class="flex flex-col rounded-md bg-[#FDFDFD] px-3">
			{#each [1, 2] as _}
				<div class="flex animate-pulse items-center justify-between border-b py-3 last:border-b-0">
					<div class="flex items-center gap-2">
						<div class="h-6 w-6 rounded-full bg-gray-200"></div>
						<div class="h-4 w-40 rounded bg-gray-200"></div>
					</div>
					<div class="h-4 w-16 rounded bg-gray-200"></div>
				</div>
			{/each}
		</div>
	{:else if loadError}
		<InlineRetry message="Couldn't load this collection's admins." onRetry={loadAdmins} />
	{:else if filteredAdmins.length > 0}
		<div class="flex flex-col rounded-md bg-[#FDFDFD] px-3">
			{#each filteredAdmins as admin}
				{@const roleInfo = getRoleInfo(admin)}
				<div class="flex items-center justify-between rounded-md border-b py-3 last:border-b-0">
					<div class="flex items-start gap-2">
						<img src="/you-rondwell.png" alt="" class="h-6 w-6 rounded-full" />
						<div class="flex flex-col items-start gap-1 lg:flex-row lg:items-center">
							<span class="flex items-center gap-1">
								<p class="font-medium">{getAdminName(admin)}</p>
								{#if getAdminEmail(admin)}
									<span class="text-[#3CBD2C]">●</span>
									<p class="text-sm text-gray-500">{getAdminEmail(admin)}</p>
								{/if}
							</span>
							<span class="rounded-full px-2 py-0.5 text-xs {roleInfo.color}">{roleInfo.label}</span>
							{#if admin.status === 'PENDING'}
								<span class="rounded-full bg-orange-100 px-2 py-0.5 text-xs text-orange-600">
									Pending · Invited {timeSince(admin.lastInvitedAt || admin.createdAt)}
								</span>
							{:else if admin.status === 'DECLINED'}
								<span class="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-600">Declined</span>
							{/if}
						</div>
					</div>
					<div class="flex items-center gap-2">
						<span class="text-sm text-gray-400">{formatDate(admin.createdAt)}</span>
						<button
							type="button"
							aria-label="Edit {getAdminName(admin)}"
							on:click={() => openUpdate(admin)}
							class="flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-400 hover:text-gray-600"
						>
							<Icon icon="mdi:pencil-outline" class="text-lg" />
						</button>
					</div>
				</div>
			{/each}
		</div>
	{:else}
		<div class="flex h-40 flex-col items-center justify-center rounded-md bg-[#FDFDFD]">
			<Icon icon="mdi:account-group-outline" class="mb-2 text-4xl text-gray-300" />
			<p class="text-sm text-gray-400">No admins yet. Add one to get started.</p>
		</div>
	{/if}
</section>

<AddCollectionAdmin bind:open={showAddModal} {collectionId} on:saved={handleSaved} />
<UpdateCollectionAdmin
	bind:open={showUpdateModal}
	{collectionId}
	admin={editAdmin}
	on:saved={handleSaved}
/>
