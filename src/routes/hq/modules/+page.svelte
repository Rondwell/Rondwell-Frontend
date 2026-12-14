<script lang="ts">
	import PermissionGate from '$lib/components/hq/PermissionGate.svelte';
	import {
		createAdminModule,
		deleteAdminModule,
		listAdminModules,
		listFeatureFlags,
		reorderAdminModules,
		seedAdminModules,
		toggleAdminModule,
		updateAdminModule
	} from '$lib/services/adminRbac.services';
	import { hydrateAdminRbac } from '$lib/stores/adminRbac.store';
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import { onMount } from 'svelte';

	let loading = true;
	let activeCategory: 'hq_console' | 'platform' = 'hq_console';
	let modules: any[] = [];
	let availableFlags: any[] = [];
	/** Module list failed to load: say so instead of rendering an empty list. */
	let loadError = '';
	/** Flag picker options failed to load: the picker says so instead of looking empty. */
	let flagsError = '';

	let toast = '';
	let toastType: 'success' | 'error' = 'success';
	function showToast(msg: string, type: 'success' | 'error' = 'success') {
		toast = msg;
		toastType = type;
		setTimeout(() => (toast = ''), 3500);
	}

	let showEditModal = false;
	let editingMod: any = null;
	let modForm = {
		key: '',
		name: '',
		description: '',
		category: 'hq_console',
		section: 'operations',
		routePath: '',
		icon: 'module',
		order: 150,
		status: 'ACTIVE',
		enabled: true,
		lazyLoad: true,
		featureFlagKey: '',
		maintenanceMessage: '',
		requiredPermissionsCsv: '',
		dependenciesCsv: ''
	};
	let saving = false;

	// Delete confirmation — one dialog for the whole list, driven by `deletingMod`.
	let deletingMod: any = null;
	let deletingModule = false;
	let deleteError: string | null = null;

	/** Options for the "Linked Feature Flag" picker. Never throws: a failure only degrades the picker. */
	async function loadFlagOptions() {
		flagsError = '';
		try {
			availableFlags = (await listFeatureFlags()) || [];
		} catch (e: any) {
			reportNonFatal('hq-modules:feature-flags', e);
			flagsError = e?.message || 'Feature flags unavailable';
		}
	}

	async function loadData() {
		loading = true;
		loadError = '';
		try {
			const [modsRes] = await Promise.all([listAdminModules(), loadFlagOptions()]);
			modules = modsRes || [];
		} catch (e: any) {
			loadError = e?.message || 'Failed to load modules';
			showToast(loadError, 'error');
		} finally {
			loading = false;
		}
	}

	function closeEditModal() {
		if (saving) return;
		showEditModal = false;
	}

	onMount(loadData);

	$: filteredModules = modules
		.filter((m) => m.category === activeCategory)
		.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));

	async function handleToggle(mod: any) {
		try {
			const res = await toggleAdminModule(mod.key, !mod.enabled, false);
			showToast(res.message || 'Module updated');
			await hydrateAdminRbac(true);
			await loadData();
		} catch (e: any) {
			showToast(e?.message || 'Failed to toggle module', 'error');
		}
	}

	async function handleMove(mod: any, direction: -1 | 1) {
		const list = [...filteredModules];
		const idx = list.findIndex((m) => m.key === mod.key);
		const swapIdx = idx + direction;
		if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;

		const a = list[idx];
		const b = list[swapIdx];
		try {
			await reorderAdminModules([
				{ key: a.key, order: b.order },
				{ key: b.key, order: a.order }
			]);
			showToast('Module order updated');
			await hydrateAdminRbac(true);
			await loadData();
		} catch (e: any) {
			showToast(e?.message || 'Reorder failed', 'error');
		}
	}

	function openCreate() {
		editingMod = null;
		modForm = {
			key: '',
			name: '',
			description: '',
			category: activeCategory,
			section: activeCategory === 'platform' ? 'platform' : 'operations',
			routePath: '',
			icon: 'module',
			order: 150,
			status: 'ACTIVE',
			enabled: true,
			lazyLoad: true,
			featureFlagKey: '',
			maintenanceMessage: '',
			requiredPermissionsCsv: '',
			dependenciesCsv: ''
		};
		showEditModal = true;
	}

	function openEdit(m: any) {
		editingMod = m;
		modForm = {
			key: m.key,
			name: m.name,
			description: m.description || '',
			category: m.category,
			section: m.section || 'operations',
			routePath: m.routePath || '',
			icon: m.icon || 'module',
			order: m.order ?? 100,
			status: m.status || 'ACTIVE',
			enabled: Boolean(m.enabled),
			lazyLoad: Boolean(m.lazyLoad),
			featureFlagKey: m.featureFlagKey || '',
			maintenanceMessage: m.maintenanceMessage || '',
			requiredPermissionsCsv: (m.requiredPermissions || []).join(', '),
			dependenciesCsv: (m.dependencies || []).join(', ')
		};
		showEditModal = true;
	}

	async function handleSave() {
		saving = true;
		const payload = {
			key: modForm.key,
			name: modForm.name,
			description: modForm.description,
			category: modForm.category,
			section: modForm.section,
			routePath: modForm.routePath,
			icon: modForm.icon,
			order: Number(modForm.order),
			status: modForm.status,
			enabled: modForm.enabled,
			lazyLoad: modForm.lazyLoad,
			featureFlagKey: modForm.featureFlagKey,
			maintenanceMessage: modForm.maintenanceMessage,
			requiredPermissions: modForm.requiredPermissionsCsv
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean),
			dependencies: modForm.dependenciesCsv
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
		};

		try {
			if (editingMod) {
				await updateAdminModule(editingMod.key, payload);
				showToast(`Updated "${modForm.name}"`);
			} else {
				await createAdminModule(payload);
				showToast(`Registered "${modForm.name}"`);
			}
			showEditModal = false;
			await hydrateAdminRbac(true);
			await loadData();
		} catch (e: any) {
			showToast(e?.message || 'Failed to save module', 'error');
		} finally {
			saving = false;
		}
	}

	async function handleSeed(reset = false) {
		try {
			const res = await seedAdminModules(reset);
			showToast(res.message || 'Modules seeded');
			await hydrateAdminRbac(true);
			await loadData();
		} catch (e: any) {
			showToast(e?.message || 'Failed to seed modules', 'error');
		}
	}

	/** Opens the confirmation. Deliberately performs no mutation. */
	function askDelete(mod: any) {
		deletingMod = mod;
		deleteError = null;
	}

	function closeDeleteModal() {
		if (deletingModule) return;
		// Clear the target too, so the next confirm can never act on a stale module.
		deletingMod = null;
		deleteError = null;
	}

	/**
	 * Deleting a module unregisters it: the sidebar entry and the ModuleGuard
	 * config (required permissions, dependencies, flag binding, maintenance
	 * notice, order) go with it. The SvelteKit route itself is not removed.
	 */
	function moduleDeleteMessage(mod: any): string {
		if (!mod) return '';
		const perms = mod.requiredPermissions?.length || 0;
		const bits = [`${perms} required permission${perms === 1 ? '' : 's'}`];
		if (mod.dependencies?.length) bits.push(`${mod.dependencies.length} dependency link(s)`);
		if (mod.featureFlagKey) bits.push(`the "${mod.featureFlagKey}" flag binding`);
		if (mod.maintenanceMessage) bits.push('the maintenance notice');
		return `"${mod.name}" (${mod.key}) is unregistered for every HQ admin: it disappears from the sidebar, and its ${bits.join(', ')} and sidebar order are deleted with it.`;
	}

	function moduleDeleteDetail(mod: any): string {
		const restore =
			'"Seed Missing" re-creates built-in modules with factory settings; a module registered by hand has to be registered again.';
		if (!mod?.routePath) return restore;
		return `${mod.routePath} stays reachable by direct URL — without this record the page is no longer hidden or gated by the module loader, though server-side permission checks still apply. ${restore}`;
	}

	async function confirmDeleteModule() {
		const mod = deletingMod;
		if (!mod || deletingModule) return;
		deletingModule = true;
		deleteError = null;
		try {
			await deleteAdminModule(mod.key);
			showToast(`Deleted "${mod.name}"`);
			deletingMod = null;
			await hydrateAdminRbac(true);
			await loadData();
		} catch (e: any) {
			// Stay open with the reason attached so it can be retried.
			deleteError = e?.message || 'Failed to delete module. Nothing was changed.';
		} finally {
			deletingModule = false;
		}
	}

	function statusPill(status: string) {
		switch (status) {
			case 'ACTIVE':
				return 'bg-emerald-50 text-emerald-700';
			case 'BETA':
				return 'bg-indigo-50 text-indigo-700';
			case 'MAINTENANCE':
				return 'bg-amber-50 text-amber-700';
			default:
				return 'bg-gray-100 text-gray-500';
		}
	}
</script>

<svelte:head><title>Module Loader | Rondwell HQ</title></svelte:head>

{#if toast}
	<div class="fixed top-6 right-6 z-50 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg {toastType === 'success' ? 'bg-emerald-600' : 'bg-red-600'}">
		{toast}
	</div>
{/if}

<div class="space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold text-gray-900 md:text-3xl">Dynamic Module Loader</h1>
			<p class="mt-1 text-sm text-gray-500">Control live module loading, maintenance windows, dependencies, feature-flag bindings, and sidebar order.</p>
		</div>
		<PermissionGate permission="modules.manage">
			<div class="flex flex-wrap gap-2">
				<button on:click={() => handleSeed(false)} class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
					Seed Missing
				</button>
				<button on:click={openCreate} class="rounded-xl bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800">
					+ Register Module
				</button>
			</div>
		</PermissionGate>
	</div>

	<!-- Category Tabs -->
	<div class="flex gap-2 border-b border-gray-200">
		<button
			on:click={() => (activeCategory = 'hq_console')}
			class="border-b-2 px-4 pb-3 text-sm font-medium transition {activeCategory === 'hq_console' ? 'border-[#DB3EC6] text-[#DB3EC6]' : 'border-transparent text-gray-500'}"
		>
			HQ Console Modules ({modules.filter((m) => m.category === 'hq_console').length})
		</button>
		<button
			on:click={() => (activeCategory = 'platform')}
			class="border-b-2 px-4 pb-3 text-sm font-medium transition {activeCategory === 'platform' ? 'border-[#DB3EC6] text-[#DB3EC6]' : 'border-transparent text-gray-500'}"
		>
			Platform Product Modules ({modules.filter((m) => m.category === 'platform').length})
		</button>
	</div>

	<div class="space-y-3">
		{#if loading}
			{#each Array(5) as _}<div class="h-20 animate-pulse rounded-2xl bg-gray-100"></div>{/each}
		{:else if loadError && modules.length === 0}
			<InlineRetry message="Modules unavailable" detail={loadError} onRetry={loadData} />
		{:else}
			{#each filteredModules as mod, i}
				<div class="flex flex-col justify-between gap-4 rounded-2xl border border-gray-100 bg-white p-4 shadow-xs md:flex-row md:items-center">
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							<h3 class="text-sm font-semibold text-gray-900">{mod.name}</h3>
							<code class="rounded bg-gray-100 px-2 py-0.5 text-[11px] text-gray-700">{mod.key}</code>
							<span class="rounded-full px-2 py-0.5 text-[10px] font-semibold {statusPill(mod.status)}">{mod.status}</span>
							{#if mod.isCore}
								<span class="rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-700">CORE</span>
							{/if}
							{#if mod.lazyLoad}
								<span class="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">LAZY</span>
							{/if}
						</div>
						<p class="mt-1 text-xs text-gray-500">{mod.description}</p>
						<div class="mt-2 flex flex-wrap gap-3 text-[11px] text-gray-400">
							{#if mod.routePath}<span>Route: <code class="text-gray-600">{mod.routePath}</code></span>{/if}
							{#if mod.featureFlagKey}<span>Flag: <code class="text-indigo-600">{mod.featureFlagKey}</code></span>{/if}
							{#if mod.dependencies?.length}<span>Depends on: <code class="text-gray-600">{mod.dependencies.join(', ')}</code></span>{/if}
							<span>Order: {mod.order}</span>
						</div>
					</div>

					<div class="flex flex-shrink-0 flex-wrap items-center gap-2">
						<PermissionGate permission="modules.manage">
							<button type="button" on:click={() => handleMove(mod, -1)} disabled={i === 0} class="rounded-lg border border-gray-200 px-2 py-1 text-xs text-gray-600 disabled:opacity-30" title="Move up" aria-label="Move {mod.name} up">↑</button>
							<button type="button" on:click={() => handleMove(mod, 1)} disabled={i === filteredModules.length - 1} class="rounded-lg border border-gray-200 px-2 py-1 text-xs text-gray-600 disabled:opacity-30" title="Move down" aria-label="Move {mod.name} down">↓</button>
							<button type="button" on:click={() => openEdit(mod)} class="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
								Configure
							</button>
							{#if !mod.isCore}
								<button type="button" on:click={() => askDelete(mod)} class="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">
									Delete
								</button>
							{/if}
							<button
								type="button"
								role="switch"
								aria-checked={Boolean(mod.enabled)}
								disabled={mod.isCore && mod.enabled}
								on:click={() => handleToggle(mod)}
								aria-label="Enable module {mod.key}"
								class="relative inline-flex h-6 w-11 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 {mod.enabled ? 'bg-[#513BE2]' : 'bg-gray-300'}"
							>
								<span class="inline-block h-4 w-4 transform rounded-full bg-white transition {mod.enabled ? 'translate-x-6' : 'translate-x-1'}"></span>
							</button>
						</PermissionGate>
					</div>
				</div>
			{/each}
		{/if}
	</div>
</div>

<!-- Configure / Register Module Modal -->
{#if showEditModal}
	<div
		use:modal={{ onClose: closeEditModal, closeOnEscape: !saving, disabled: saving, initialFocus: editingMod ? '#m-name' : '#m-key' }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="modules-edit-title"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={saving} on:click={closeEditModal}></button>
		<div class="relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
			<div class="mb-4 flex items-center justify-between">
				<h2 id="modules-edit-title" class="text-lg font-semibold text-gray-900">{editingMod ? `Configure: ${editingMod.name}` : 'Register Module'}</h2>
				<button type="button" on:click={closeEditModal} disabled={saving} aria-label="Close" class="-m-2 flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-400 hover:text-gray-700">✕</button>
			</div>

			<div class="space-y-3 text-sm">
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="m-key" class="mb-1 block text-xs font-medium text-gray-600">Module Key *</label>
						<input id="m-key" type="text" bind:value={modForm.key} disabled={!!editingMod} class="h-10 w-full rounded-xl border border-gray-200 px-3 font-mono text-xs disabled:bg-gray-100" />
					</div>
					<div>
						<label for="m-name" class="mb-1 block text-xs font-medium text-gray-600">Name *</label>
						<input id="m-name" type="text" bind:value={modForm.name} class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
				</div>

				<div>
					<label for="m-desc" class="mb-1 block text-xs font-medium text-gray-600">Description</label>
					<input id="m-desc" type="text" bind:value={modForm.description} class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
				</div>

				<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
					<div>
						<label for="m-status" class="mb-1 block text-xs font-medium text-gray-600">Status</label>
						<select id="m-status" bind:value={modForm.status} class="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
							<option value="ACTIVE">ACTIVE</option>
							<option value="BETA">BETA</option>
							<option value="MAINTENANCE">MAINTENANCE</option>
							{#if !editingMod?.isCore}<option value="DISABLED">DISABLED</option>{/if}
						</select>
					</div>
					<div>
						<label for="m-route" class="mb-1 block text-xs font-medium text-gray-600">Route Path</label>
						<input id="m-route" type="text" bind:value={modForm.routePath} class="h-10 w-full rounded-xl border border-gray-200 px-3 font-mono text-xs" />
					</div>
					<div>
						<label for="m-order" class="mb-1 block text-xs font-medium text-gray-600">Order</label>
						<input id="m-order" type="number" bind:value={modForm.order} class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
				</div>

				<div>
					<label for="m-flag" class="mb-1 block text-xs font-medium text-gray-600">Linked Feature Flag (optional)</label>
					<select id="m-flag" bind:value={modForm.featureFlagKey} class="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
						<option value="">None (always follow module toggle)</option>
						{#if modForm.featureFlagKey && !availableFlags.some((fl) => fl.key === modForm.featureFlagKey)}
							<!-- Keep the current link visible when it is missing from the options (e.g. the flag list failed to load). -->
							<option value={modForm.featureFlagKey}>{modForm.featureFlagKey} (current)</option>
						{/if}
						{#each availableFlags as fl}
							<option value={fl.key}>{fl.key} ({fl.enabled ? 'ON' : 'OFF'})</option>
						{/each}
					</select>
					{#if flagsError}
						<InlineRetry
							compact
							class="mt-1"
							message="Feature flags couldn't be loaded, so this list is incomplete."
							onRetry={loadFlagOptions}
						/>
					{/if}
				</div>

				<div>
					<label for="m-maint" class="mb-1 block text-xs font-medium text-gray-600">Maintenance / Disabled Notice</label>
					<input id="m-maint" type="text" bind:value={modForm.maintenanceMessage} placeholder="Shown to staff when module is paused or in maintenance" class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
				</div>

				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="m-perms" class="mb-1 block text-xs font-medium text-gray-600">Required Permissions (CSV)</label>
						<input id="m-perms" type="text" bind:value={modForm.requiredPermissionsCsv} class="h-9 w-full rounded-xl border border-gray-200 px-3 font-mono text-xs" />
					</div>
					<div>
						<label for="m-deps" class="mb-1 block text-xs font-medium text-gray-600">Dependencies (CSV)</label>
						<input id="m-deps" type="text" bind:value={modForm.dependenciesCsv} class="h-9 w-full rounded-xl border border-gray-200 px-3 font-mono text-xs" />
					</div>
				</div>

				<label class="flex items-center gap-2 text-xs text-gray-700">
					<input type="checkbox" bind:checked={modForm.lazyLoad} />
					Lazy-load module resources on demand
				</label>

				<div class="flex justify-end gap-2 pt-2">
					<button type="button" on:click={closeEditModal} disabled={saving} class="rounded-xl border border-gray-200 px-4 py-2 text-sm">Cancel</button>
					<button type="button" on:click={handleSave} disabled={saving} class="rounded-xl bg-black px-5 py-2 text-sm font-medium text-white disabled:opacity-60">
						{saving ? 'Saving...' : 'Save Module'}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<!--
	One dialog for the whole list, driven by `deletingMod` — a ConfirmModal per
	row would mount a focus trap per module.
-->
<ConfirmModal
	open={deletingMod !== null}
	title={deletingMod ? `Delete the "${deletingMod.name}" module?` : 'Delete module?'}
	message={moduleDeleteMessage(deletingMod)}
	detail={moduleDeleteDetail(deletingMod)}
	confirmLabel={deletingModule ? 'Deleting...' : 'Delete module'}
	cancelLabel="Keep module"
	danger
	busy={deletingModule}
	errorMessage={deleteError}
	onConfirm={confirmDeleteModule}
	onCancel={closeDeleteModal}
/>
