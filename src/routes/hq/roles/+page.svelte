<script lang="ts">
	import PermissionGate from '$lib/components/hq/PermissionGate.svelte';
	import {
		createAdminRole,
		deleteAdminRole,
		duplicateAdminRole,
		getPermissionCatalog,
		listAdminRoles,
		resetAdminRoles,
		seedAdminRoles,
		updateAdminRole
	} from '$lib/services/adminRbac.services';
	import { hydrateAdminRbac } from '$lib/stores/adminRbac.store';
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { onMount } from 'svelte';

	let loading = true;
	let roles: any[] = [];
	let permGroups: Array<{ group: string; module: string; permissions: any[] }> = [];
	let allPermsCount = 0;

	let toast = '';
	let toastType: 'success' | 'error' = 'success';
	function showToast(msg: string, type: 'success' | 'error' = 'success') {
		toast = msg;
		toastType = type;
		setTimeout(() => (toast = ''), 3500);
	}

	// Create / Edit Role Modal
	let showRoleModal = false;
	let editingRole: any = null;
	let roleForm = {
		name: '',
		slug: '',
		description: '',
		color: '#513BE2',
		priority: 50,
		permissions: [] as string[]
	};
	let permSearch = '';
	let savingRole = false;

	// Seed / Reset modal
	let showResetModal = false;
	let resetMode: 'system_only' | 'all' = 'system_only';
	let resetting = false;

	// Delete confirmation — one dialog for the whole grid, driven by `deletingRole`.
	let deletingRole: any = null;
	let reassignRoleId = '';
	let deleting = false;
	let deleteError: string | null = null;

	const colorSwatches = ['#513BE2', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#64748B', '#EF4444'];

	async function loadData() {
		loading = true;
		try {
			const [rolesRes, catalogRes] = await Promise.all([listAdminRoles(), getPermissionCatalog()]);
			roles = rolesRes || [];
			permGroups = catalogRes?.groups || [];
			allPermsCount = catalogRes?.all?.length || 0;
		} catch (e: any) {
			showToast(e?.message || 'Failed to load roles', 'error');
		} finally {
			loading = false;
		}
	}

	onMount(loadData);

	function openCreateModal() {
		editingRole = null;
		permSearch = '';
		roleForm = {
			name: '',
			slug: '',
			description: '',
			color: '#513BE2',
			priority: 50,
			permissions: ['dashboard.view']
		};
		showRoleModal = true;
	}

	function openEditModal(role: any) {
		editingRole = role;
		permSearch = '';
		roleForm = {
			name: role.name,
			slug: role.slug,
			description: role.description || '',
			color: role.color || '#513BE2',
			priority: role.priority ?? 50,
			permissions: [...(role.permissions || [])]
		};
		showRoleModal = true;
	}

	function togglePermission(key: string) {
		if (roleForm.permissions.includes(key)) {
			roleForm.permissions = roleForm.permissions.filter((p) => p !== key);
		} else {
			roleForm.permissions = [...roleForm.permissions, key];
		}
	}

	function toggleGroup(perms: any[]) {
		const keys = perms.map((p) => p.key);
		const allSelected = keys.every((k) => roleForm.permissions.includes(k));
		if (allSelected) {
			roleForm.permissions = roleForm.permissions.filter((k) => !keys.includes(k));
		} else {
			roleForm.permissions = [...new Set([...roleForm.permissions, ...keys])];
		}
	}

	async function handleSaveRole() {
		if (!roleForm.name.trim()) {
			showToast('Role name is required', 'error');
			return;
		}
		savingRole = true;
		try {
			if (editingRole) {
				await updateAdminRole(editingRole.id, {
					name: roleForm.name,
					description: roleForm.description,
					color: roleForm.color,
					priority: roleForm.priority,
					permissions: roleForm.permissions
				});
				showToast('Role updated');
			} else {
				await createAdminRole(roleForm);
				showToast('Custom role created');
			}
			showRoleModal = false;
			await hydrateAdminRbac(true);
			await loadData();
		} catch (e: any) {
			showToast(e?.message || 'Failed to save role', 'error');
		} finally {
			savingRole = false;
		}
	}

	// Dialog close paths (Escape, backdrop, ✕, Cancel) stay shut while a request is in flight.
	function closeRoleModal() {
		if (savingRole) return;
		showRoleModal = false;
	}

	function closeResetModal() {
		if (resetting) return;
		showResetModal = false;
	}

	function closeDeleteModal() {
		if (deleting) return;
		// Clear the target too, so the next confirm can never act on a stale role.
		deletingRole = null;
		reassignRoleId = '';
		deleteError = null;
	}

	async function handleDuplicate(role: any) {
		try {
			await duplicateAdminRole(role.id, { name: `${role.name} Copy` });
			showToast(`Duplicated "${role.name}"`);
			await loadData();
		} catch (e: any) {
			showToast(e?.message || 'Failed to duplicate role', 'error');
		}
	}

	async function handleSeedMissing() {
		try {
			const res = await seedAdminRoles();
			showToast(res.message || 'Default roles seeded');
			await loadData();
		} catch (e: any) {
			showToast(e?.message || 'Failed to seed roles', 'error');
		}
	}

	async function handleResetRoles() {
		resetting = true;
		try {
			const res = await resetAdminRoles(resetMode);
			showToast(res.message || 'System roles reset to defaults');
			showResetModal = false;
			await hydrateAdminRbac(true);
			await loadData();
		} catch (e: any) {
			showToast(e?.message || 'Failed to reset roles', 'error');
		} finally {
			resetting = false;
		}
	}

	/** Opens the confirmation. Deliberately performs no mutation. */
	function askDeleteRole(role: any) {
		deletingRole = role;
		reassignRoleId = '';
		deleteError = null;
	}

	/**
	 * Deleting a custom role hard-deletes it. Staff holding it are transferred to
	 * the replacement role and get their tokens bumped, i.e. signed out of HQ.
	 */
	function roleDeleteMessage(role: any): string {
		if (!role) return '';
		const held = role.staffCount || 0;
		if (held > 0) {
			const who = held === 1 ? '1 staff member currently holds' : `${held} staff members currently hold`;
			return `${who} "${role.name}". They are transferred to the replacement role you pick below and signed out of HQ, so the new permissions apply from their next sign-in. The "${role.name}" role is then deleted.`;
		}
		const perms = role.permissions?.length || 0;
		return `No staff currently hold "${role.name}", so nobody loses access. The role and its ${perms} selected permission${perms === 1 ? '' : 's'} are removed from the roles list.`;
	}

	async function confirmDeleteRole() {
		const role = deletingRole;
		if (!role || deleting) return;
		// The API rejects this too (409); catching it here saves a pointless round trip.
		if ((role.staffCount || 0) > 0 && !reassignRoleId) {
			deleteError = 'Pick the role these staff members should move to before deleting.';
			return;
		}
		deleting = true;
		deleteError = null;
		try {
			const res = await deleteAdminRole(role.id, reassignRoleId || undefined);
			showToast(res.message || `Role "${role.name}" deleted`);
			deletingRole = null;
			reassignRoleId = '';
			await loadData();
		} catch (e: any) {
			// Stay open with the reason attached so the replacement role can be changed.
			deleteError = e?.message || 'Failed to delete role. Nothing was changed.';
		} finally {
			deleting = false;
		}
	}

	$: filteredGroups = permGroups
		.map((g) => ({
			...g,
			permissions: g.permissions.filter(
				(p) =>
					!permSearch.trim() ||
					p.label.toLowerCase().includes(permSearch.toLowerCase()) ||
					p.key.toLowerCase().includes(permSearch.toLowerCase()) ||
					p.description.toLowerCase().includes(permSearch.toLowerCase())
			)
		}))
		.filter((g) => g.permissions.length > 0);
</script>

<svelte:head><title>Roles &amp; RBAC | Rondwell HQ</title></svelte:head>

{#if toast}
	<div class="fixed top-6 right-6 z-50 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg {toastType === 'success' ? 'bg-emerald-600' : 'bg-red-600'}">
		{toast}
	</div>
{/if}

<div class="space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold text-gray-900 md:text-3xl">Roles &amp; Permissions</h1>
			<p class="mt-1 text-sm text-gray-500">Define custom RBAC roles, configure granular permissions, or seed/reset system defaults.</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<PermissionGate permission="roles.seed_reset">
				<button on:click={handleSeedMissing} class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
					Seed Missing Roles
				</button>
				<button on:click={() => { resetMode = 'system_only'; showResetModal = true; }} class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100">
					Reset System Roles
				</button>
			</PermissionGate>
			<PermissionGate permission="roles.create">
				<button on:click={openCreateModal} class="rounded-xl bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800">
					+ Create Custom Role
				</button>
			</PermissionGate>
		</div>
	</div>

	{#if loading}
		<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
			{#each Array(6) as _}<div class="h-44 animate-pulse rounded-2xl bg-gray-100"></div>{/each}
		</div>
	{:else}
		<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
			{#each roles as role}
				<div class="flex flex-col justify-between rounded-2xl border border-gray-100 bg-white p-5 shadow-xs">
					<div>
						<div class="flex items-start justify-between gap-2">
							<div class="flex items-center gap-2.5">
								<span class="h-3.5 w-3.5 rounded-full" style="background-color: {role.color || '#513BE2'};"></span>
								<h3 class="text-base font-semibold text-gray-900">{role.name}</h3>
							</div>
							<div class="flex items-center gap-1">
								{#if role.isSystem}
									<span class="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">SYSTEM</span>
								{:else}
									<span class="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600">CUSTOM</span>
								{/if}
							</div>
						</div>
						<p class="mt-1 font-mono text-[11px] text-gray-400">{role.slug} · priority {role.priority}</p>
						<p class="mt-2.5 text-xs leading-relaxed text-gray-600">{role.description || 'No description provided.'}</p>
					</div>

					<div class="mt-4 border-t border-gray-100 pt-3">
						<div class="flex items-center justify-between text-xs text-gray-500">
							<span>
								{#if role.isSuperAdmin}
									<strong class="text-[#513BE2]">All permissions (*)</strong>
								{:else}
									<strong>{role.permissions?.length || 0}</strong> / {allPermsCount} permissions
								{/if}
							</span>
							<span><strong>{role.staffCount || 0}</strong> staff</span>
						</div>

						<div class="mt-3 flex flex-wrap gap-1.5">
							{#if !role.isSuperAdmin}
								<PermissionGate permission="roles.update">
									<button on:click={() => openEditModal(role)} class="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50">
										Edit Permissions
									</button>
								</PermissionGate>
							{:else}
								<span class="rounded-lg bg-gray-50 px-2.5 py-1 text-[11px] text-gray-400">Immutable Super Admin</span>
							{/if}
							<PermissionGate permission="roles.create">
								<button on:click={() => handleDuplicate(role)} class="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50">
									Clone
								</button>
							</PermissionGate>
							{#if !role.isSystem && !role.isSuperAdmin}
								<PermissionGate permission="roles.delete">
									<button on:click={() => askDeleteRole(role)} class="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50">
										Delete
									</button>
								</PermissionGate>
							{/if}
						</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

<!-- Create / Edit Role Modal -->
{#if showRoleModal}
	<div
		use:modal={{ onClose: closeRoleModal, closeOnEscape: !savingRole, disabled: savingRole, initialFocus: '#r-name' }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="roles-edit-title"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={savingRole} on:click={closeRoleModal}></button>
		<div class="relative z-10 max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
			<div class="mb-4 flex items-center justify-between">
				<h2 id="roles-edit-title" class="text-lg font-semibold text-gray-900">{editingRole ? `Edit Role: ${editingRole.name}` : 'Create Custom Role'}</h2>
				<button type="button" on:click={closeRoleModal} disabled={savingRole} aria-label="Close" class="-m-2 flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-400 hover:text-gray-700">✕</button>
			</div>

			<div class="space-y-4">
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
					<div class="sm:col-span-2">
						<label for="r-name" class="mb-1 block text-xs font-medium text-gray-600">Role Name *</label>
						<input id="r-name" type="text" bind:value={roleForm.name} placeholder="e.g. Regional Ops Lead" class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
					<div>
						<label for="r-prio" class="mb-1 block text-xs font-medium text-gray-600">Priority (1-99)</label>
						<input id="r-prio" type="number" min="1" max="99" bind:value={roleForm.priority} class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
				</div>

				{#if !editingRole}
					<div>
						<label for="r-slug" class="mb-1 block text-xs font-medium text-gray-600">Slug (optional — auto-generated from name)</label>
						<input id="r-slug" type="text" bind:value={roleForm.slug} placeholder="regional_ops_lead" class="h-10 w-full rounded-xl border border-gray-200 px-3 font-mono text-xs" />
					</div>
				{/if}

				<div>
					<label for="r-desc" class="mb-1 block text-xs font-medium text-gray-600">Description</label>
					<input id="r-desc" type="text" bind:value={roleForm.description} placeholder="What this role owns..." class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
				</div>

				<div>
					<span class="mb-1.5 block text-xs font-medium text-gray-600">Badge Color</span>
					<div class="flex flex-wrap gap-2">
						{#each colorSwatches as c}
							<button
								type="button"
								on:click={() => (roleForm.color = c)}
								aria-label="Select color {c}"
								class="h-7 w-7 rounded-full border-2 transition {roleForm.color === c ? 'scale-110 border-black' : 'border-transparent'}"
								style="background-color: {c};"
							></button>
						{/each}
					</div>
				</div>

				<!-- Permission Matrix -->
				<div class="rounded-xl border border-gray-200 p-4">
					<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
						<div>
							<h3 class="text-xs font-semibold uppercase tracking-wide text-gray-700">Permission Matrix ({roleForm.permissions.length} selected)</h3>
						</div>
						<input type="text" bind:value={permSearch} placeholder="Filter permissions..." aria-label="Filter permissions" class="h-8 rounded-lg border border-gray-200 px-2.5 text-xs" />
					</div>

					<div class="max-h-72 space-y-4 overflow-y-auto pr-1">
						{#each filteredGroups as grp}
							<div class="rounded-xl bg-gray-50/70 p-3">
								<div class="mb-2 flex items-center justify-between">
									<span class="text-xs font-semibold text-gray-900">{grp.group}</span>
									<button type="button" on:click={() => toggleGroup(grp.permissions)} class="text-[11px] font-medium text-[#513BE2] hover:underline">
										{grp.permissions.every((p) => roleForm.permissions.includes(p.key)) ? 'Clear group' : 'Select all'}
									</button>
								</div>
								<div class="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
									{#each grp.permissions as p}
										<label class="flex cursor-pointer items-start gap-2 rounded-lg bg-white p-2 text-xs shadow-2xs">
											<input type="checkbox" checked={roleForm.permissions.includes(p.key)} on:change={() => togglePermission(p.key)} class="mt-0.5 rounded" />
											<div class="min-w-0">
												<div class="font-medium text-gray-800">
													{p.label}
													{#if p.highPrivilege}
														<span class="ml-1 rounded bg-red-50 px-1 py-0.5 text-[9px] font-bold text-red-600">HIGH</span>
													{/if}
												</div>
												<div class="truncate font-mono text-[10px] text-gray-400">{p.key}</div>
											</div>
										</label>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				</div>

				<div class="flex justify-end gap-2 pt-2">
					<button type="button" on:click={closeRoleModal} disabled={savingRole} class="rounded-xl border border-gray-200 px-4 py-2 text-sm">Cancel</button>
					<button type="button" on:click={handleSaveRole} disabled={savingRole} class="rounded-xl bg-black px-5 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60">
						{savingRole ? 'Saving...' : editingRole ? 'Update Role' : 'Create Role'}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<!-- Reset System Roles Modal -->
{#if showResetModal}
	<div
		use:modal={{ onClose: closeResetModal, closeOnEscape: !resetting, disabled: resetting }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="roles-reset-title"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={resetting} on:click={closeResetModal}></button>
		<div class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
			<h2 id="roles-reset-title" class="text-lg font-semibold text-gray-900">Reset Default Roles</h2>
			<p class="mt-1 text-xs text-gray-600">Restore built-in Rondwell HQ roles to factory permissions. Super Admin access is always preserved.</p>
			<div class="mt-4 space-y-2.5 text-xs">
				<label class="flex cursor-pointer items-start gap-2 rounded-xl border border-gray-200 p-3">
					<input type="radio" bind:group={resetMode} value="system_only" class="mt-0.5" />
					<span><strong>System Roles Only (Recommended)</strong><br />Restores default permissions on built-in roles; keeps your custom roles intact.</span>
				</label>
				<label class="flex cursor-pointer items-start gap-2 rounded-xl border border-red-200 bg-red-50/40 p-3">
					<input type="radio" bind:group={resetMode} value="all" class="mt-0.5" />
					<span><strong>Reset All Roles &amp; Purge Custom Roles</strong><br />Restores system defaults, removes all custom roles, and reassigns affected staff to Operations Admin.</span>
				</label>
			</div>
			<div class="mt-5 flex justify-end gap-2">
				<button type="button" on:click={closeResetModal} disabled={resetting} class="rounded-xl border border-gray-200 px-4 py-2 text-sm">Cancel</button>
				<button type="button" on:click={handleResetRoles} disabled={resetting} class="rounded-xl bg-amber-600 px-5 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-60">
					{resetting ? 'Resetting...' : 'Confirm Reset'}
				</button>
			</div>
		</div>
	</div>
{/if}

<!--
	One dialog for the whole grid, driven by `deletingRole` — a ConfirmModal per
	card would mount a focus trap per role.
-->
<!--
	`confirmPhrase` falls back to the id: ConfirmModal treats an empty phrase as
	"no phrase required", so a nameless role would skip the gate entirely.
-->
<ConfirmModal
	open={deletingRole !== null}
	title={deletingRole ? `Delete the role "${deletingRole.name}"?` : 'Delete role?'}
	message={roleDeleteMessage(deletingRole)}
	detail="Deleting a role cannot be undone. You can create a new custom role with the same name and permissions afterwards, but it will be a new role. System roles are not affected."
	confirmLabel={deleting ? 'Deleting...' : 'Delete role'}
	cancelLabel="Keep role"
	danger
	busy={deleting}
	errorMessage={deleteError}
	confirmPhrase={(deletingRole?.name || '').trim() || String(deletingRole?.id ?? '')}
	onConfirm={confirmDeleteRole}
	onCancel={closeDeleteModal}
>
	{#if deletingRole && deletingRole.staffCount > 0}
		<div>
			<label for="reassign-select" class="mb-1 block text-xs font-medium text-gray-700">
				Move {deletingRole.staffCount} assigned staff member{deletingRole.staffCount === 1 ? '' : 's'} to:
			</label>
			<select id="reassign-select" bind:value={reassignRoleId} disabled={deleting} class="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm disabled:opacity-60">
				<option value="">Select replacement role...</option>
				{#each roles.filter((r) => r.id !== deletingRole.id) as r}
					<option value={r.id}>{r.name}</option>
				{/each}
			</select>
		</div>
	{/if}
</ConfirmModal>
