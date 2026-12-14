<script lang="ts">
	import PermissionGate from '$lib/components/hq/PermissionGate.svelte';
	import {
		deleteAdminStaff,
		getAdminStaffStats,
		getPermissionCatalog,
		inviteAdminStaff,
		listAdminRoles,
		listAdminStaff,
		resendAdminInvite,
		resetAdminStaffPassword,
		revokeAdminInvite,
		updateAdminStaff,
		updateAdminStaffStatus
	} from '$lib/services/adminRbac.services';
	import { adminRbac, hydrateAdminRbac } from '$lib/stores/adminRbac.store';
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { onMount } from 'svelte';

	let loading = true;
	let staffList: any[] = [];
	let stats: any = { total: 0, active: 0, invited: 0, suspended: 0, superAdmins: 0, rolesCount: 0 };
	let roles: any[] = [];
	let permGroups: Array<{ group: string; module: string; permissions: any[] }> = [];
	let pagination = { page: 1, limit: 25, total: 0, totalPages: 1 };

	let search = '';
	let statusFilter = '';
	let roleFilter = '';

	let toast = '';
	let toastType: 'success' | 'error' = 'success';
	function showToast(msg: string, type: 'success' | 'error' = 'success') {
		toast = msg;
		toastType = type;
		setTimeout(() => (toast = ''), 4000);
	}

	// Invite modal
	let showInviteModal = false;
	let inviteForm = {
		name: '',
		email: '',
		roleId: '',
		department: '',
		title: '',
		phone: '',
		sendEmail: true,
		customPermissions: [] as string[],
		deniedPermissions: [] as string[]
	};
	let inviting = false;
	let lastGeneratedLink = '';

	// Edit modal
	let editingStaff: any = null;
	let editForm = {
		name: '',
		department: '',
		title: '',
		phone: '',
		roleId: '',
		customPermissions: [] as string[],
		deniedPermissions: [] as string[]
	};
	let savingEdit = false;

	// Reset password modal
	let resetTarget: any = null;
	let resetMode: 'email_link' | 'temporary_password' = 'email_link';
	let tempPasswordInput = '';
	let revokeSessions = true;
	let resettingPw = false;
	let resetResult: { mode: string; resetUrl?: string; temporaryPassword?: string; emailSent?: boolean } | null = null;

	// One confirmation dialog serves both destructive row actions (remove staff,
	// revoke a pending invite); `confirmAction` + `confirmTarget` say which row.
	let confirmAction: 'delete' | 'revoke' | null = null;
	let confirmTarget: any = null;
	let permanentDelete = false;
	let confirmBusy = false;
	let confirmError: string | null = null;

	$: currentAdminId = $adminRbac.admin?.id || '';
	$: isCurrentSuper = $adminRbac.isSuperAdmin;

	async function loadAll() {
		loading = true;
		try {
			const [staffRes, statsRes, rolesRes, permsRes] = await Promise.all([
				listAdminStaff({
					page: pagination.page,
					limit: pagination.limit,
					search: search.trim(),
					status: statusFilter,
					roleSlug: roleFilter
				}),
				getAdminStaffStats(),
				listAdminRoles(),
				getPermissionCatalog()
			]);
			staffList = staffRes.items || [];
			pagination = staffRes.pagination || pagination;
			stats = statsRes || stats;
			roles = rolesRes || [];
			permGroups = permsRes?.groups || [];
			if (!inviteForm.roleId && roles.length > 0) {
				const def = roles.find((r) => r.slug === 'operations_admin') || roles.find((r) => !r.isSuperAdmin) || roles[0];
				inviteForm.roleId = def?.id || '';
			}
		} catch (e: any) {
			showToast(e?.message || 'Failed to load staff directory', 'error');
		} finally {
			loading = false;
		}
	}

	onMount(loadAll);

	function applyFilters() {
		pagination.page = 1;
		void loadAll();
	}

	function openInvite() {
		lastGeneratedLink = '';
		const def = roles.find((r) => r.slug === 'operations_admin') || roles.find((r) => !r.isSuperAdmin) || roles[0];
		inviteForm = {
			name: '',
			email: '',
			roleId: def?.id || '',
			department: '',
			title: '',
			phone: '',
			sendEmail: true,
			customPermissions: [],
			deniedPermissions: []
		};
		showInviteModal = true;
	}

	async function handleInvite() {
		if (!inviteForm.name.trim() || !inviteForm.email.trim()) {
			showToast('Name and email are required', 'error');
			return;
		}
		inviting = true;
		try {
			const res = await inviteAdminStaff(inviteForm);
			lastGeneratedLink = res.data?.inviteUrl || '';
			showToast(res.message || 'Invitation sent');
			await loadAll();
			if (!lastGeneratedLink || res.data?.emailSent) {
				showInviteModal = false;
			}
		} catch (e: any) {
			showToast(e?.message || 'Failed to invite staff', 'error');
		} finally {
			inviting = false;
		}
	}

	async function handleResendInvite(staff: any) {
		try {
			const res = await resendAdminInvite(staff.id);
			if (res.data?.inviteUrl) lastGeneratedLink = res.data.inviteUrl;
			showToast(res.message || 'Invitation resent');
			await loadAll();
		} catch (e: any) {
			showToast(e?.message || 'Failed to resend invite', 'error');
		}
	}

	/** Opens the confirmation. Deliberately performs no mutation. */
	function askRevokeInvite(staff: any) {
		confirmAction = 'revoke';
		confirmTarget = staff;
		permanentDelete = false;
		confirmError = null;
	}

	function openEdit(staff: any) {
		editingStaff = staff;
		editForm = {
			name: staff.name || '',
			department: staff.department || '',
			title: staff.title || '',
			phone: staff.phone || '',
			roleId: staff.roleId || '',
			customPermissions: [...(staff.customPermissions || [])],
			deniedPermissions: [...(staff.deniedPermissions || [])]
		};
	}

	function toggleCustomPerm(list: 'customPermissions' | 'deniedPermissions', key: string) {
		const target = editForm[list];
		if (target.includes(key)) {
			editForm[list] = target.filter((p) => p !== key);
		} else {
			editForm[list] = [...target, key];
			const other = list === 'customPermissions' ? 'deniedPermissions' : 'customPermissions';
			editForm[other] = editForm[other].filter((p) => p !== key);
		}
	}

	async function handleSaveEdit() {
		if (!editingStaff) return;
		savingEdit = true;
		try {
			await updateAdminStaff(editingStaff.id, editForm);
			showToast('Staff permissions and profile updated');
			if (editingStaff.id === currentAdminId) {
				await hydrateAdminRbac(true);
			}
			editingStaff = null;
			await loadAll();
		} catch (e: any) {
			showToast(e?.message || 'Failed to update staff', 'error');
		} finally {
			savingEdit = false;
		}
	}

	async function handleStatusAction(staff: any, action: 'suspend' | 'activate' | 'unlock') {
		try {
			const res = await updateAdminStaffStatus(staff.id, action);
			showToast(res.message || 'Status updated');
			await loadAll();
		} catch (e: any) {
			showToast(e?.message || 'Failed to update status', 'error');
		}
	}

	function openResetModal(staff: any) {
		resetTarget = staff;
		resetMode = 'email_link';
		tempPasswordInput = '';
		revokeSessions = true;
		resetResult = null;
	}

	async function handleResetPassword() {
		if (!resetTarget) return;
		resettingPw = true;
		try {
			const res = await resetAdminStaffPassword(resetTarget.id, {
				mode: resetMode,
				temporaryPassword: tempPasswordInput.trim() || undefined,
				revokeSessions
			});
			resetResult = res.data;
			showToast(res.message || 'Password reset complete');
		} catch (e: any) {
			showToast(e?.message || 'Failed to reset password', 'error');
		} finally {
			resettingPw = false;
		}
	}

	/**
	 * Runs whichever destructive action the dialog was opened for. Both calls
	 * are confirmed first; neither runs on the row click.
	 */
	async function runConfirmedAction() {
		const member = confirmTarget;
		const action = confirmAction;
		if (!member || !action || confirmBusy) return;
		confirmBusy = true;
		confirmError = null;
		try {
			if (action === 'revoke') {
				const res = await revokeAdminInvite(member.id);
				showToast(res.message || `Invitation for ${member.email} revoked`);
			} else {
				const res = await deleteAdminStaff(member.id, permanentDelete);
				showToast(res.message || `${member.name} no longer has HQ access`);
			}
			// Close only once the request has actually settled.
			confirmAction = null;
			confirmTarget = null;
			permanentDelete = false;
			await loadAll();
		} catch (e: any) {
			// Stay open with the reason attached so it can be retried.
			confirmError =
				e?.message ||
				(action === 'revoke' ? 'Failed to revoke the invitation.' : 'Failed to remove this staff member.');
		} finally {
			confirmBusy = false;
		}
	}

	async function copyText(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			showToast('Copied to clipboard');
		} catch {
			// Clipboard API missing or permission denied; the value stays on screen to copy by hand.
			showToast('Could not copy. Select the text and copy it manually.', 'error');
		}
	}

	// Dialog close paths (Escape, backdrop, ✕, Cancel) stay shut while a request is in flight.
	function closeInvite() {
		if (inviting) return;
		showInviteModal = false;
	}

	function closeEdit() {
		if (savingEdit) return;
		editingStaff = null;
	}

	function closeReset() {
		if (resettingPw) return;
		resetTarget = null;
	}

	function closeConfirm() {
		if (confirmBusy) return;
		// Clear the target too, so the next confirm can never act on a stale row.
		confirmAction = null;
		confirmTarget = null;
		permanentDelete = false;
		confirmError = null;
	}

	/** Opens the confirmation. Deliberately performs no mutation. */
	function askDelete(member: any) {
		confirmAction = 'delete';
		confirmTarget = member;
		permanentDelete = false;
		confirmError = null;
	}

	function confirmTitle(action: typeof confirmAction, member: any): string {
		if (!member) return 'Confirm action';
		return action === 'revoke'
			? `Revoke the invitation for ${member.email}?`
			: `Remove ${member.name}'s HQ admin access?`;
	}

	/**
	 * Both messages describe what the API actually does: revoking deletes the
	 * pending record (re-invitable), removing soft-deletes the account, bumps
	 * the token version (signs every session out) and emails the person.
	 */
	function confirmMessage(action: typeof confirmAction, member: any): string {
		if (!member) return '';
		if (action === 'revoke') {
			return `The invite link sent to ${member.email} stops working immediately and the pending entry for ${member.name} leaves this directory. Nobody loses access they already have — this invitation was never accepted.`;
		}
		return `${member.name} (${member.email}) is signed out of Rondwell HQ immediately and loses the "${member.roleName}" role. Any pending invite or password-reset link for them stops working, and Rondwell emails them that their admin access was removed.`;
	}

	function confirmDetail(action: typeof confirmAction, member: any, permanent: boolean): string {
		if (!member) return '';
		if (action === 'revoke') {
			return `You can invite ${member.email} again at any time with "+ Invite Staff"; that issues a fresh link and email.`;
		}
		return permanent
			? 'Permanent delete erases the account record from the database outright. That cannot be undone, and the audit log will point at an account that no longer exists.'
			: 'The account record is kept and marked deleted for audit history. Giving them access again means inviting them as a new staff member — it is not a reversible toggle.';
	}

	function lastLoginLabel(member: any): string {
		if (member.lastLogin) return new Date(member.lastLogin).toLocaleString();
		return member.status === 'INVITED' ? 'Pending invite' : 'Never';
	}

	function statusBadgeClass(status: string): string {
		switch (status) {
			case 'ACTIVE':
				return 'bg-emerald-50 text-emerald-700 border-emerald-200';
			case 'INVITED':
				return 'bg-amber-50 text-amber-700 border-amber-200';
			case 'SUSPENDED':
				return 'bg-red-50 text-red-700 border-red-200';
			default:
				return 'bg-gray-100 text-gray-600 border-gray-200';
		}
	}
</script>

<svelte:head><title>Admin Staff | Rondwell HQ</title></svelte:head>

{#if toast}
	<div class="fixed top-6 right-6 z-50 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg {toastType === 'success' ? 'bg-emerald-600' : 'bg-red-600'}">
		{toast}
	</div>
{/if}

<div class="space-y-6">
	<!-- Header -->
	<div class="flex flex-wrap items-center justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold text-gray-900 md:text-3xl">Admin Staff &amp; Access</h1>
			<p class="mt-1 text-sm text-gray-500">Invite staff, assign RBAC roles, reset passwords, and manage access lifecycle.</p>
		</div>
		<PermissionGate permission="staff.invite">
			<button
				on:click={openInvite}
				class="inline-flex items-center gap-2 rounded-xl bg-black px-4 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800"
			>
				<span>+ Invite Staff</span>
			</button>
		</PermissionGate>
	</div>

	<!-- KPI Cards -->
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
		<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-xs">
			<p class="text-xs text-gray-500">Total Staff</p>
			<p class="mt-1 text-2xl font-bold text-gray-900">{stats.total}</p>
		</div>
		<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-xs">
			<p class="text-xs text-gray-500">Active</p>
			<p class="mt-1 text-2xl font-bold text-emerald-600">{stats.active}</p>
		</div>
		<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-xs">
			<p class="text-xs text-gray-500">Pending Invites</p>
			<p class="mt-1 text-2xl font-bold text-amber-600">{stats.invited}</p>
		</div>
		<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-xs">
			<p class="text-xs text-gray-500">Suspended</p>
			<p class="mt-1 text-2xl font-bold text-red-600">{stats.suspended}</p>
		</div>
		<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-xs">
			<p class="text-xs text-gray-500">Super Admins</p>
			<p class="mt-1 text-2xl font-bold text-[#513BE2]">{stats.superAdmins}</p>
		</div>
	</div>

	<!-- Hand-off banner when invite link was generated -->
	{#if lastGeneratedLink}
		<div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900">
			<div class="min-w-0 flex-1">
				<span class="font-semibold">Latest Invite Link:</span>
				<span class="ml-1 font-mono break-all">{lastGeneratedLink}</span>
			</div>
			<div class="flex gap-2">
				<button on:click={() => copyText(lastGeneratedLink)} class="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700">Copy Link</button>
				<button on:click={() => (lastGeneratedLink = '')} class="rounded-lg px-2 py-1 text-indigo-700 hover:bg-indigo-100">Dismiss</button>
			</div>
		</div>
	{/if}

	<!-- Filters -->
	<div class="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4">
		<input
			type="text"
			bind:value={search}
			on:keydown={(e) => e.key === 'Enter' && applyFilters()}
			placeholder="Search name, email, department..."
			class="h-10 min-w-[220px] flex-1 rounded-xl border border-gray-200 px-3 text-sm focus:border-[#513BE2] focus:outline-none"
		/>
		<select bind:value={statusFilter} on:change={applyFilters} class="h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm">
			<option value="">All Statuses</option>
			<option value="ACTIVE">Active</option>
			<option value="INVITED">Invited</option>
			<option value="SUSPENDED">Suspended</option>
		</select>
		<select bind:value={roleFilter} on:change={applyFilters} class="h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm">
			<option value="">All Roles</option>
			{#each roles as r}
				<option value={r.slug}>{r.name}</option>
			{/each}
		</select>
		<button on:click={applyFilters} class="h-10 rounded-xl bg-gray-900 px-4 text-sm font-medium text-white hover:bg-gray-800">
			Filter
		</button>
	</div>

	<!-- Row actions, shared by the phone cards and the desktop table. -->
	{#snippet staffActions(member: any)}
		{#if member.status === 'INVITED'}
			<PermissionGate permission="staff.invite">
				<button type="button" on:click={() => handleResendInvite(member)} class="min-h-[44px] rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 md:min-h-0">Resend</button>
				<button type="button" on:click={() => askRevokeInvite(member)} class="min-h-[44px] rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 md:min-h-0">Revoke</button>
			</PermissionGate>
		{:else}
			<PermissionGate permission="staff.update">
				<button type="button" on:click={() => openEdit(member)} class="min-h-[44px] rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 md:min-h-0">Edit</button>
			</PermissionGate>
			<PermissionGate permission="staff.reset_password">
				<button type="button" on:click={() => openResetModal(member)} class="min-h-[44px] rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 md:min-h-0">Reset PW</button>
			</PermissionGate>
			<PermissionGate permission="staff.suspend">
				{#if member.isLocked}
					<button type="button" on:click={() => handleStatusAction(member, 'unlock')} class="min-h-[44px] rounded-lg border border-amber-200 px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-50 md:min-h-0">Unlock</button>
				{/if}
				{#if member.status === 'ACTIVE' && member.id !== currentAdminId}
					<button type="button" on:click={() => handleStatusAction(member, 'suspend')} class="min-h-[44px] rounded-lg border border-amber-200 px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-50 md:min-h-0">Suspend</button>
				{:else if member.status === 'SUSPENDED'}
					<button type="button" on:click={() => handleStatusAction(member, 'activate')} class="min-h-[44px] rounded-lg border border-emerald-200 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50 md:min-h-0">Activate</button>
				{/if}
			</PermissionGate>
		{/if}
		{#if member.id !== currentAdminId}
			<PermissionGate permission="staff.delete">
				<button type="button" on:click={() => askDelete(member)} class="min-h-[44px] rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 md:min-h-0">Delete</button>
			</PermissionGate>
		{/if}
	{/snippet}

	<!-- Staff Table -->
	<div class="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-xs">
		{#if loading}
			<div class="space-y-3 p-6">
				{#each Array(4) as _}<div class="h-12 animate-pulse rounded-xl bg-gray-100"></div>{/each}
			</div>
		{:else if staffList.length === 0}
			<div class="p-10 text-center text-sm text-gray-500">No admin staff match the current filter.</div>
		{:else}
			<!-- P2-12 — phones get stacked cards with the same fields and actions as the table. -->
			<ul class="divide-y divide-gray-100 md:hidden">
				{#each staffList as member}
					<li class="p-4">
						<div class="flex items-start gap-3">
							<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#513BE2]/10 font-semibold text-[#513BE2]">
								{member.name?.charAt(0)?.toUpperCase() || 'A'}
							</div>
							<div class="min-w-0 flex-1">
								<p class="font-medium text-gray-900">
									{member.name}
									{#if member.id === currentAdminId}
										<span class="ml-1 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600">You</span>
									{/if}
								</p>
								<p class="truncate text-xs text-gray-500">{member.email}</p>
								<div class="mt-2 flex flex-wrap items-center gap-1.5">
									<span
										class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
										style="background-color: {member.roleColor || '#513BE2'};"
									>
										{member.roleName}
									</span>
									<span class="inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {statusBadgeClass(member.status)}">
										{member.status}
									</span>
									{#if member.isLocked}
										<span class="inline-block rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">LOCKED</span>
									{/if}
								</div>
								{#if member.customPermissions?.length || member.deniedPermissions?.length}
									<p class="mt-1 text-[11px] text-gray-500">
										{#if member.customPermissions?.length}<span class="text-emerald-600">+{member.customPermissions.length} extra</span>{/if}
										{#if member.deniedPermissions?.length}<span class="ml-1 text-red-500">-{member.deniedPermissions.length} denied</span>{/if}
									</p>
								{/if}
								<dl class="mt-2 grid grid-cols-2 gap-2 text-xs">
									<div>
										<dt class="text-gray-400">Department</dt>
										<dd class="text-gray-700">
											{member.department || '—'}{#if member.title}<span class="block text-gray-400">{member.title}</span>{/if}
										</dd>
									</div>
									<div>
										<dt class="text-gray-400">Last login</dt>
										<dd class="text-gray-700">{lastLoginLabel(member)}</dd>
									</div>
								</dl>
							</div>
						</div>
						<div class="mt-3 flex flex-wrap gap-1.5">
							{@render staffActions(member)}
						</div>
					</li>
				{/each}
			</ul>

			<div class="table-scroll hidden md:block">
			<table class="w-full min-w-[820px] text-left text-sm">
				<thead class="border-b border-gray-100 bg-gray-50/60 text-xs font-semibold text-gray-500 uppercase">
					<tr>
						<th class="px-5 py-3.5">Staff Member</th>
						<th class="px-4 py-3.5">Role &amp; Overrides</th>
						<th class="px-4 py-3.5">Department</th>
						<th class="px-4 py-3.5">Status</th>
						<th class="px-4 py-3.5">Last Login</th>
						<th class="px-5 py-3.5 text-right">Actions</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-gray-100">
					{#each staffList as member}
						<tr class="hover:bg-gray-50/70">
							<td class="px-5 py-3.5">
								<div class="flex items-center gap-3">
									<div class="flex h-9 w-9 items-center justify-center rounded-full bg-[#513BE2]/10 font-semibold text-[#513BE2]">
										{member.name?.charAt(0)?.toUpperCase() || 'A'}
									</div>
									<div>
										<div class="font-medium text-gray-900">
											{member.name}
											{#if member.id === currentAdminId}
												<span class="ml-1 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600">You</span>
											{/if}
										</div>
										<div class="text-xs text-gray-500">{member.email}</div>
									</div>
								</div>
							</td>
							<td class="px-4 py-3.5">
								<span
									class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
									style="background-color: {member.roleColor || '#513BE2'};"
								>
									{member.roleName}
								</span>
								{#if member.customPermissions?.length || member.deniedPermissions?.length}
									<div class="mt-1 text-[11px] text-gray-500">
										{#if member.customPermissions?.length}<span class="text-emerald-600">+{member.customPermissions.length} extra</span>{/if}
										{#if member.deniedPermissions?.length}<span class="ml-1 text-red-500">-{member.deniedPermissions.length} denied</span>{/if}
									</div>
								{/if}
							</td>
							<td class="px-4 py-3.5 text-xs text-gray-600">
								<div>{member.department || '—'}</div>
								{#if member.title}<div class="text-gray-400">{member.title}</div>{/if}
							</td>
							<td class="px-4 py-3.5">
								<span class="inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {statusBadgeClass(member.status)}">
									{member.status}
								</span>
								{#if member.isLocked}
									<span class="ml-1 inline-block rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">LOCKED</span>
								{/if}
							</td>
							<td class="px-4 py-3.5 text-xs text-gray-500">
								{lastLoginLabel(member)}
							</td>
							<td class="px-5 py-3.5 text-right">
								<div class="inline-flex flex-wrap justify-end gap-1.5">
									{@render staffActions(member)}
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
			</div>
		{/if}
	</div>
</div>

<!-- Invite Modal -->
{#if showInviteModal}
	<div
		use:modal={{ onClose: closeInvite, closeOnEscape: !inviting, disabled: inviting, initialFocus: '#inv-name-in' }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="staff-invite-title"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={inviting} on:click={closeInvite}></button>
		<div class="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
			<div class="mb-4 flex items-center justify-between">
				<h2 id="staff-invite-title" class="text-lg font-semibold text-gray-900">Invite Admin Staff</h2>
				<button type="button" on:click={closeInvite} disabled={inviting} aria-label="Close" class="-m-2 flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-400 hover:text-gray-700">✕</button>
			</div>
			<div class="space-y-4">
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="inv-name-in" class="mb-1 block text-xs font-medium text-gray-600">Full Name *</label>
						<input id="inv-name-in" type="text" bind:value={inviteForm.name} placeholder="Jane Doe" class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
					<div>
						<label for="inv-email-in" class="mb-1 block text-xs font-medium text-gray-600">Work Email *</label>
						<input id="inv-email-in" type="email" bind:value={inviteForm.email} placeholder="jane@rondwell.com" class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
				</div>
				<div>
					<label for="inv-role-in" class="mb-1 block text-xs font-medium text-gray-600">Assigned Role *</label>
					<select id="inv-role-in" bind:value={inviteForm.roleId} class="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
						{#each roles as r}
							{#if !r.isSuperAdmin || isCurrentSuper}
								<option value={r.id}>{r.name} ({r.isSuperAdmin ? 'Unrestricted' : `${r.permissions?.length || 0} perms`})</option>
							{/if}
						{/each}
					</select>
				</div>
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="inv-dept-in" class="mb-1 block text-xs font-medium text-gray-600">Department</label>
						<input id="inv-dept-in" type="text" bind:value={inviteForm.department} placeholder="Finance / Ops / Compliance" class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
					<div>
						<label for="inv-title-in" class="mb-1 block text-xs font-medium text-gray-600">Job Title</label>
						<input id="inv-title-in" type="text" bind:value={inviteForm.title} placeholder="Risk Analyst" class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
				</div>
				<label class="flex items-center gap-2 text-xs text-gray-700">
					<input type="checkbox" bind:checked={inviteForm.sendEmail} class="rounded" />
					Send branded onboarding invitation email immediately (72h expiry)
				</label>

				{#if lastGeneratedLink}
					<div class="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs">
						<p class="font-semibold text-indigo-900">Invite Link Ready:</p>
						<p class="mt-1 font-mono break-all text-indigo-800">{lastGeneratedLink}</p>
						<button type="button" on:click={() => copyText(lastGeneratedLink)} class="mt-2 rounded-lg bg-indigo-600 px-3 py-1 text-white">Copy Invite URL</button>
					</div>
				{/if}

				<div class="flex justify-end gap-2 pt-2">
					<button type="button" on:click={closeInvite} disabled={inviting} class="rounded-xl border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700">Close</button>
					<button type="button" on:click={handleInvite} disabled={inviting} class="rounded-xl bg-black px-5 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60">
						{inviting ? 'Sending Invite...' : 'Send Invitation'}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<!-- Edit Staff & Per-User Permission Overrides Modal -->
{#if editingStaff}
	<div
		use:modal={{ onClose: closeEdit, closeOnEscape: !savingEdit, disabled: savingEdit, initialFocus: '#ed-name' }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="staff-edit-title"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={savingEdit} on:click={closeEdit}></button>
		<div class="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
			<div class="mb-4 flex items-center justify-between">
				<div>
					<h2 id="staff-edit-title" class="text-lg font-semibold text-gray-900">Edit Staff: {editingStaff.name}</h2>
					<p class="text-xs text-gray-500">{editingStaff.email}</p>
				</div>
				<button type="button" on:click={closeEdit} disabled={savingEdit} aria-label="Close" class="-m-2 flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-400 hover:text-gray-700">✕</button>
			</div>

			<div class="space-y-4">
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="ed-name" class="mb-1 block text-xs font-medium text-gray-600">Full Name</label>
						<input id="ed-name" type="text" bind:value={editForm.name} class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
					<div>
						<label for="ed-role" class="mb-1 block text-xs font-medium text-gray-600">Role</label>
						<select id="ed-role" bind:value={editForm.roleId} class="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
							{#each roles as r}
								{#if !r.isSuperAdmin || isCurrentSuper}
									<option value={r.id}>{r.name}</option>
								{/if}
							{/each}
						</select>
					</div>
					<div>
						<label for="ed-dept" class="mb-1 block text-xs font-medium text-gray-600">Department</label>
						<input id="ed-dept" type="text" bind:value={editForm.department} class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
					<div>
						<label for="ed-title" class="mb-1 block text-xs font-medium text-gray-600">Title</label>
						<input id="ed-title" type="text" bind:value={editForm.title} class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
				</div>

				<!-- Per-user custom/denied permission overrides -->
				<div class="rounded-xl border border-gray-200 p-4">
					<h3 class="text-xs font-semibold uppercase tracking-wide text-gray-700">Per-User Permission Overrides</h3>
					<p class="mt-0.5 text-xs text-gray-500">Grant extra permissions or explicitly deny specific role permissions for this staff member.</p>
					<div class="mt-3 max-h-60 space-y-3 overflow-y-auto pr-1">
						{#each permGroups as grp}
							<div>
								<div class="mb-1 text-xs font-semibold text-gray-800">{grp.group}</div>
								<div class="grid grid-cols-1 gap-1 sm:grid-cols-2">
									{#each grp.permissions as p}
										<div class="flex items-center justify-between rounded-lg bg-gray-50 px-2.5 py-1.5 text-xs">
											<span class="truncate pr-2 text-gray-700" title={p.description}>{p.label}</span>
											<div class="flex flex-shrink-0 gap-1">
												<button
													type="button"
													on:click={() => toggleCustomPerm('customPermissions', p.key)}
													aria-pressed={editForm.customPermissions.includes(p.key)}
													aria-label="Allow {p.label}"
													class="rounded px-1.5 py-0.5 text-[10px] font-semibold {editForm.customPermissions.includes(p.key) ? 'bg-emerald-600 text-white' : 'bg-white text-gray-500 border border-gray-200'}"
												>
													+Allow
												</button>
												<button
													type="button"
													on:click={() => toggleCustomPerm('deniedPermissions', p.key)}
													aria-pressed={editForm.deniedPermissions.includes(p.key)}
													aria-label="Deny {p.label}"
													class="rounded px-1.5 py-0.5 text-[10px] font-semibold {editForm.deniedPermissions.includes(p.key) ? 'bg-red-600 text-white' : 'bg-white text-gray-500 border border-gray-200'}"
												>
													-Deny
												</button>
											</div>
										</div>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				</div>

				<div class="flex justify-end gap-2 pt-2">
					<button type="button" on:click={closeEdit} disabled={savingEdit} class="rounded-xl border border-gray-200 px-4 py-2 text-sm">Cancel</button>
					<button type="button" on:click={handleSaveEdit} disabled={savingEdit} class="rounded-xl bg-black px-5 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60">
						{savingEdit ? 'Saving...' : 'Save Changes'}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<!-- Reset Password Modal -->
{#if resetTarget}
	<div
		use:modal={{ onClose: closeReset, closeOnEscape: !resettingPw, disabled: resettingPw }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="staff-reset-title"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={resettingPw} on:click={closeReset}></button>
		<div class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
			<div class="mb-4 flex items-center justify-between">
				<h2 id="staff-reset-title" class="text-lg font-semibold text-gray-900">Reset Password</h2>
				<button type="button" on:click={closeReset} disabled={resettingPw} aria-label="Close" class="-m-2 flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-400 hover:text-gray-700">✕</button>
			</div>
			<p class="mb-4 text-xs text-gray-600">Reset credentials for <strong>{resetTarget.name}</strong> ({resetTarget.email}).</p>

			{#if resetResult}
				<div class="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs">
					<p class="font-semibold text-emerald-900">Password reset completed</p>
					{#if resetResult.temporaryPassword}
						<div>
							<span class="text-emerald-800">Temporary Password:</span>
							<div class="mt-1 flex items-center justify-between rounded bg-white px-2.5 py-1.5 font-mono text-sm font-bold text-gray-900">
								<span>{resetResult.temporaryPassword}</span>
								<button type="button" on:click={() => copyText(resetResult?.temporaryPassword || '')} class="text-xs font-semibold text-[#513BE2]">Copy</button>
							</div>
						</div>
					{/if}
					{#if resetResult.resetUrl}
						<div>
							<span class="text-emerald-800">Reset Link:</span>
							<p class="mt-1 font-mono break-all text-emerald-900">{resetResult.resetUrl}</p>
							<button type="button" on:click={() => copyText(resetResult?.resetUrl || '')} class="mt-1 rounded bg-emerald-700 px-2.5 py-1 text-white">Copy Link</button>
						</div>
					{/if}
				</div>
				<div class="mt-4 flex justify-end">
					<button type="button" on:click={closeReset} class="rounded-xl bg-black px-4 py-2 text-sm text-white">Done</button>
				</div>
			{:else}
				<div class="space-y-3">
					<label class="flex cursor-pointer items-start gap-2 rounded-xl border border-gray-200 p-3 text-xs">
						<input type="radio" bind:group={resetMode} value="email_link" class="mt-0.5" />
						<span><strong>Send Password Reset Link</strong><br />Emails a 60-minute single-use reset link.</span>
					</label>
					<label class="flex cursor-pointer items-start gap-2 rounded-xl border border-gray-200 p-3 text-xs">
						<input type="radio" bind:group={resetMode} value="temporary_password" class="mt-0.5" />
						<span><strong>Issue Temporary Password</strong><br />Generates a strong one-time password and forces change on next login.</span>
					</label>
					{#if resetMode === 'temporary_password'}
						<input type="text" bind:value={tempPasswordInput} placeholder="Leave blank to auto-generate 16-char password"
							aria-label="Temporary password (optional)"
							autocomplete="off"
							class="h-10 w-full rounded-xl border border-gray-200 px-3 text-xs" />
					{/if}
					<label class="flex items-center gap-2 text-xs text-gray-700">
						<input type="checkbox" bind:checked={revokeSessions} />
						Sign out all active sessions immediately
					</label>
					<div class="flex justify-end gap-2 pt-2">
						<button type="button" on:click={closeReset} disabled={resettingPw} class="rounded-xl border border-gray-200 px-4 py-2 text-sm">Cancel</button>
						<button type="button" on:click={handleResetPassword} disabled={resettingPw} class="rounded-xl bg-black px-5 py-2 text-sm font-medium text-white disabled:opacity-60">
							{resettingPw ? 'Resetting...' : 'Confirm Reset'}
						</button>
					</div>
				</div>
			{/if}
		</div>
	</div>
{/if}

<!--
	One dialog for both destructive row actions, driven by `confirmAction` +
	`confirmTarget` — a ConfirmModal per row would mount a focus trap per member.
-->
<!--
	`confirmPhrase` falls back past the display name (to the email, then the id).
	ConfirmModal treats an EMPTY phrase as "no phrase required"
	(`phraseSatisfied = !confirmPhrase || ...`), so a row with a blank name would
	silently lose the type-to-confirm gate — on exactly the rows where a mis-tap
	is most likely.
-->
<ConfirmModal
	open={confirmTarget !== null}
	title={confirmTitle(confirmAction, confirmTarget)}
	message={confirmMessage(confirmAction, confirmTarget)}
	detail={confirmDetail(confirmAction, confirmTarget, permanentDelete)}
	confirmLabel={confirmAction === 'revoke'
		? confirmBusy
			? 'Revoking...'
			: 'Revoke invitation'
		: confirmBusy
			? 'Removing...'
			: 'Remove access'}
	cancelLabel={confirmAction === 'revoke' ? 'Keep invitation' : 'Keep access'}
	danger
	busy={confirmBusy}
	errorMessage={confirmError}
	confirmPhrase={confirmAction === 'delete'
		? (confirmTarget?.name || '').trim() ||
			(confirmTarget?.email || '').trim() ||
			String(confirmTarget?.id ?? '')
		: ''}
	onConfirm={runConfirmedAction}
	onCancel={closeConfirm}
>
	{#if confirmAction === 'delete' && isCurrentSuper}
		<label class="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
			<input type="checkbox" bind:checked={permanentDelete} disabled={confirmBusy} />
			Permanently delete the database record (unrecoverable)
		</label>
	{/if}
</ConfirmModal>
