<script lang="ts">
	import PermissionGate from '$lib/components/hq/PermissionGate.svelte';
	import {
		createFeatureFlag,
		deleteFeatureFlag,
		evaluateFeatureFlag,
		listFeatureFlags,
		seedFeatureFlags,
		toggleFeatureFlag,
		updateFeatureFlag
	} from '$lib/services/adminRbac.services';
	import { hydrateAdminRbac } from '$lib/stores/adminRbac.store';
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import { onMount } from 'svelte';

	let loading = true;
	let flags: any[] = [];
	let search = '';
	let categoryFilter = '';
	let scopeFilter = '';

	let toast = '';
	let toastType: 'success' | 'error' = 'success';
	function showToast(msg: string, type: 'success' | 'error' = 'success') {
		toast = msg;
		toastType = type;
		setTimeout(() => (toast = ''), 3500);
	}

	let showFlagModal = false;
	let editingFlag: any = null;
	let saving = false;
	let flagForm = {
		key: '',
		name: '',
		description: '',
		category: 'platform',
		scope: 'global',
		enabled: false,
		rolloutPercentage: 100,
		envDev: true,
		envStage: true,
		envProd: false,
		allowedUserIds: '',
		blockedUserIds: '',
		allowedRoleSlugs: '',
		allowedEmails: '',
		allowedPlans: '',
		payloadJson: '{}',
		tags: ''
	};

	// Simulator
	let simFlag: any = null;
	let simCtx = { environment: 'production', userId: '', email: '', roleSlug: '', plan: '' };
	let simResult: any = null;

	const categories = ['platform', 'payments', 'events', 'ai', 'communications', 'compliance', 'admin_hq', 'experimental'];
	const scopes = ['global', 'admin_hq', 'frontend', 'backend'];

	async function loadFlags() {
		loading = true;
		try {
			flags = await listFeatureFlags({ search: search.trim(), category: categoryFilter, scope: scopeFilter });
		} catch (e: any) {
			showToast(e?.message || 'Failed to load feature flags', 'error');
		} finally {
			loading = false;
		}
	}

	onMount(loadFlags);

	function openCreate() {
		editingFlag = null;
		flagForm = {
			key: '',
			name: '',
			description: '',
			category: 'platform',
			scope: 'global',
			enabled: false,
			rolloutPercentage: 100,
			envDev: true,
			envStage: true,
			envProd: false,
			allowedUserIds: '',
			blockedUserIds: '',
			allowedRoleSlugs: '',
			allowedEmails: '',
			allowedPlans: '',
			payloadJson: '{}',
			tags: ''
		};
		showFlagModal = true;
	}

	function openEdit(f: any) {
		editingFlag = f;
		flagForm = {
			key: f.key,
			name: f.name,
			description: f.description || '',
			category: f.category || 'platform',
			scope: f.scope || 'global',
			enabled: Boolean(f.enabled),
			rolloutPercentage: f.rolloutPercentage ?? 100,
			envDev: f.environments?.development !== false,
			envStage: f.environments?.staging !== false,
			envProd: Boolean(f.environments?.production),
			allowedUserIds: (f.targeting?.allowedUserIds || []).join(', '),
			blockedUserIds: (f.targeting?.blockedUserIds || []).join(', '),
			allowedRoleSlugs: (f.targeting?.allowedRoleSlugs || []).join(', '),
			allowedEmails: (f.targeting?.allowedEmails || []).join(', '),
			allowedPlans: (f.targeting?.allowedPlans || []).join(', '),
			payloadJson: JSON.stringify(f.payload || {}, null, 2),
			tags: (f.tags || []).join(', ')
		};
		showFlagModal = true;
	}

	function splitCsv(v: string): string[] {
		return v
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
	}

	async function handleSave() {
		let parsedPayload: Record<string, any> = {};
		try {
			parsedPayload = JSON.parse(flagForm.payloadJson || '{}');
		} catch {
			showToast('Payload must be valid JSON', 'error');
			return;
		}
		const payload = {
			key: flagForm.key,
			name: flagForm.name,
			description: flagForm.description,
			category: flagForm.category,
			scope: flagForm.scope,
			enabled: flagForm.enabled,
			rolloutPercentage: Number(flagForm.rolloutPercentage),
			environments: {
				development: flagForm.envDev,
				staging: flagForm.envStage,
				production: flagForm.envProd
			},
			targeting: {
				allowedUserIds: splitCsv(flagForm.allowedUserIds),
				blockedUserIds: splitCsv(flagForm.blockedUserIds),
				allowedRoleSlugs: splitCsv(flagForm.allowedRoleSlugs),
				allowedEmails: splitCsv(flagForm.allowedEmails),
				allowedPlans: splitCsv(flagForm.allowedPlans)
			},
			payload: parsedPayload,
			tags: splitCsv(flagForm.tags)
		};

		saving = true;
		try {
			if (editingFlag) {
				await updateFeatureFlag(editingFlag.key, payload);
				showToast(`Updated "${editingFlag.key}"`);
			} else {
				await createFeatureFlag(payload);
				showToast(`Created "${flagForm.key}"`);
			}
			showFlagModal = false;
			await hydrateAdminRbac(true);
			await loadFlags();
		} catch (e: any) {
			showToast(e?.message || 'Failed to save feature flag', 'error');
		} finally {
			saving = false;
		}
	}

	/** Performs the toggle. Throws on failure so each caller picks where the error lands. */
	async function applyToggle(f: any, enabled: boolean) {
		await toggleFeatureFlag(f.key, enabled);
		f.enabled = enabled;
		flags = [...flags];
		await hydrateAdminRbac(true);
		showToast(`${f.key} ${enabled ? 'enabled' : 'disabled'}`);
	}

	/**
	 * Switching a flag is the page's core gesture and is reversible in one click,
	 * so it stays unconfirmed — except for the one direction that takes a live
	 * capability away from production users (enabled + production env). Enabling,
	 * and flipping flags that are not live in production, remain a single click.
	 */
	function requestToggle(f: any) {
		if (f.enabled && f.environments?.production) {
			actionError = '';
			pendingAction = { kind: 'disable', flag: f };
			return;
		}
		handleToggle(f);
	}

	async function handleToggle(f: any) {
		try {
			await applyToggle(f, !f.enabled);
		} catch (e: any) {
			showToast(e?.message || 'Failed to toggle flag', 'error');
		}
	}

	async function handleSeed() {
		try {
			const res = await seedFeatureFlags(false);
			showToast(res.message || 'Default flags seeded');
			await loadFlags();
		} catch (e: any) {
			showToast(e?.message || 'Failed to seed flags', 'error');
		}
	}

	// ─── Confirmed actions (one dialog for the whole list) ──────────────────
	//
	// Deleting a flag is NOT the same as switching it off, and the difference is
	// the dangerous part: every gate in the backend reads a *registered* flag.
	// `moduleRegistry.service.ts` guards with `if (flagRes && !flagRes.enabled)`
	// and `isFeatureFlagEnabled()` ends with `if (!found) return true`, so an
	// unregistered key means "no restriction" — delete a flag and whatever it was
	// holding back is released to everyone. The dialog says exactly that.
	type FlagAction = 'delete' | 'disable';
	let pendingAction: { kind: FlagAction; flag: any } | null = null;
	let actionBusy = false;
	let actionError = '';

	function requestDelete(f: any) {
		actionError = '';
		pendingAction = { kind: 'delete', flag: f };
	}

	function closePendingAction() {
		if (actionBusy) return;
		pendingAction = null;
		actionError = '';
	}

	async function runPendingAction() {
		const current = pendingAction;
		if (!current || actionBusy) return;
		actionBusy = true;
		actionError = '';
		try {
			if (current.kind === 'delete') {
				await deleteFeatureFlag(current.flag.key);
				showToast(`Deleted "${current.flag.key}"`);
				pendingAction = null;
				await hydrateAdminRbac(true);
				await loadFlags();
			} else {
				await applyToggle(current.flag, false);
				pendingAction = null;
			}
		} catch (e: any) {
			actionError =
				e?.message ||
				(current.kind === 'delete' ? 'Failed to delete flag' : 'Failed to disable flag');
		} finally {
			actionBusy = false;
		}
	}

	function buildActionCopy(a: { kind: FlagAction; flag: any } | null) {
		if (!a) return null;
		const f = a.flag;
		const label = f.name || f.key;
		const rollout = f.rolloutPercentage ?? 100;

		if (a.kind === 'delete') {
			return {
				title: `Delete the "${label}" flag?`,
				// `enabled` alone does not mean the flag is actually letting traffic
				// through: `evaluateFlag` also returns false when the environment
				// matrix disables it or the rollout is 0%. Treating a 0%-rollout
				// flag as "on" would tell the operator the opposite of the truth,
				// so the gating case is narrowed to enabled AND a live rollout.
				// The environment matrix is per-environment and cannot be resolved
				// from here, so it is named rather than claimed either way.
				message: f.enabled && rollout > 0
					? `Deleting "${f.key}" is not the same as switching it off. Gating code treats an unregistered key as "no restriction", so the feature behind this flag goes on for everyone — its ${rollout}% rollout, environment matrix and targeting rules stop applying the moment the flag is gone, and stay gone until someone registers that key again.`
					: `"${f.key}" is currently holding its feature back${f.enabled ? ` (its rollout is ${rollout}%)` : ' (it is switched off)'}. Deleting it removes the block rather than keeping it: gating code treats an unregistered key as "no restriction", so that feature is released to every user at once.`,
				detail:
					'The flag row is deleted outright — its rollout, environment matrix, targeting lists and payload cannot be restored, only retyped from scratch. If you just want the feature off, use the switch instead: that keeps the configuration and is reversible in one click.',
				confirmLabel: 'Delete flag',
				cancelLabel: 'Keep flag',
				tone: 'danger' as const,
				phrase: f.key
			};
		}

		return {
			title: `Switch off "${label}" in production?`,
			message: `"${f.key}" is enabled and live in production. Switching it off takes this feature away from everyone it currently reaches (${rollout}% rollout), on every surface at once, within about 15 seconds.`,
			detail:
				'Nothing is deleted. The rollout, environment matrix, targeting lists and payload stay exactly as they are, and switching it back on restores the same configuration.',
			confirmLabel: 'Switch off',
			cancelLabel: 'Leave it on',
			tone: 'warning' as const,
			phrase: ''
		};
	}

	function closeFlagModal() {
		if (saving) return;
		showFlagModal = false;
	}

	function closeSim() {
		simFlag = null;
	}

	async function runSim() {
		if (!simFlag) return;
		try {
			simResult = await evaluateFeatureFlag(simFlag.key, simCtx);
		} catch (e: any) {
			showToast(e?.message || 'Simulation failed', 'error');
		}
	}

	$: enabledCount = flags.filter((f) => f.enabled).length;
	$: actionCopy = buildActionCopy(pendingAction);
</script>

<svelte:head><title>Feature Flags | Rondwell HQ</title></svelte:head>

{#if toast}
	<div class="fixed top-6 right-6 z-50 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg {toastType === 'success' ? 'bg-emerald-600' : 'bg-red-600'}">
		{toast}
	</div>
{/if}

<div class="space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold text-gray-900 md:text-3xl">Feature Flags</h1>
			<p class="mt-1 text-sm text-gray-500">Control progressive rollouts, environment toggles, and user/role targeting in real time.</p>
		</div>
		<PermissionGate permission="feature_flags.manage">
			<div class="flex gap-2">
				<button on:click={handleSeed} class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
					Seed Defaults
				</button>
				<button on:click={openCreate} class="rounded-xl bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800">
					+ New Feature Flag
				</button>
			</div>
		</PermissionGate>
	</div>

	<div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
		<div class="rounded-2xl border border-gray-100 bg-white p-4">
			<p class="text-xs text-gray-500">Total Flags</p>
			<p class="mt-1 text-2xl font-bold text-gray-900">{flags.length}</p>
		</div>
		<div class="rounded-2xl border border-gray-100 bg-white p-4">
			<p class="text-xs text-gray-500">Enabled</p>
			<p class="mt-1 text-2xl font-bold text-emerald-600">{enabledCount}</p>
		</div>
		<div class="rounded-2xl border border-gray-100 bg-white p-4">
			<p class="text-xs text-gray-500">Disabled</p>
			<p class="mt-1 text-2xl font-bold text-gray-500">{flags.length - enabledCount}</p>
		</div>
	</div>

	<div class="flex flex-wrap gap-3 rounded-2xl border border-gray-100 bg-white p-4">
		<input type="text" bind:value={search} on:keydown={(e) => e.key === 'Enter' && loadFlags()} placeholder="Search key, name, tags..."
			class="h-10 min-w-[200px] flex-1 rounded-xl border border-gray-200 px-3 text-sm" />
		<select bind:value={categoryFilter} on:change={loadFlags} class="h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm">
			<option value="">All Categories</option>
			{#each categories as c}<option value={c}>{c}</option>{/each}
		</select>
		<select bind:value={scopeFilter} on:change={loadFlags} class="h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm">
			<option value="">All Scopes</option>
			{#each scopes as s}<option value={s}>{s}</option>{/each}
		</select>
		<button on:click={loadFlags} class="h-10 rounded-xl bg-gray-900 px-4 text-sm font-medium text-white">Filter</button>
	</div>

	<div class="space-y-3">
		{#if loading}
			{#each Array(4) as _}<div class="h-24 animate-pulse rounded-2xl bg-gray-100"></div>{/each}
		{:else if flags.length === 0}
			<div class="rounded-2xl bg-white p-10 text-center text-sm text-gray-500">No feature flags match your filter.</div>
		{:else}
			{#each flags as flag}
				<div class="flex flex-col justify-between gap-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-xs md:flex-row md:items-center">
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							<h3 class="text-base font-semibold text-gray-900">{flag.name}</h3>
							<code class="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{flag.key}</code>
							<span class="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 uppercase">{flag.scope}</span>
							<span class="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600 uppercase">{flag.category}</span>
						</div>
						<p class="mt-1 text-xs text-gray-500">{flag.description}</p>
						<div class="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-gray-500">
							<span>Rollout: <strong class="text-gray-800">{flag.rolloutPercentage}%</strong></span>
							<span class="flex items-center gap-1">
								Envs:
								<span class="rounded px-1.5 py-0.5 {flag.environments?.development ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-400'}">DEV</span>
								<span class="rounded px-1.5 py-0.5 {flag.environments?.staging ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-400'}">STG</span>
								<span class="rounded px-1.5 py-0.5 {flag.environments?.production ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-400'}">PROD</span>
							</span>
						</div>
					</div>

					<div class="flex flex-shrink-0 flex-wrap items-center gap-2">
						<button
							on:click={() => { simFlag = flag; simResult = null; }}
							class="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
						>
							Test
						</button>
						<PermissionGate permission="feature_flags.manage">
							<button on:click={() => openEdit(flag)} class="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
								Configure
							</button>
							{#if !flag.isSystem}
								<button on:click={() => requestDelete(flag)} class="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">
									Delete
								</button>
							{/if}
							<button
								type="button"
								role="switch"
								aria-checked={Boolean(flag.enabled)}
								on:click={() => requestToggle(flag)}
								aria-label="Enable {flag.key}"
								class="relative inline-flex h-6 w-11 items-center rounded-full transition {flag.enabled ? 'bg-[#513BE2]' : 'bg-gray-300'}"
							>
								<span class="inline-block h-4 w-4 transform rounded-full bg-white transition {flag.enabled ? 'translate-x-6' : 'translate-x-1'}"></span>
							</button>
						</PermissionGate>
					</div>
				</div>
			{/each}
		{/if}
	</div>
</div>

<!-- Create / Configure Modal -->
{#if showFlagModal}
	<div
		use:modal={{ onClose: closeFlagModal, closeOnEscape: !saving, disabled: saving, initialFocus: editingFlag ? '#ff-name' : '#ff-key' }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="ff-modal-title"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" disabled={saving} on:click={closeFlagModal}></button>
		<div class="relative z-10 max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
			<div class="mb-4 flex items-center justify-between">
				<h2 id="ff-modal-title" class="text-lg font-semibold text-gray-900">{editingFlag ? `Configure Flag: ${editingFlag.key}` : 'Create Feature Flag'}</h2>
				<button type="button" on:click={closeFlagModal} disabled={saving} aria-label="Close" class="-m-2 flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-400 hover:text-gray-700">✕</button>
			</div>

			<div class="space-y-4 text-sm">
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="ff-key" class="mb-1 block text-xs font-medium text-gray-600">Flag Key *</label>
						<input id="ff-key" type="text" bind:value={flagForm.key} disabled={!!editingFlag} placeholder="new_checkout_flow" class="h-10 w-full rounded-xl border border-gray-200 px-3 font-mono text-xs disabled:bg-gray-100" />
					</div>
					<div>
						<label for="ff-name" class="mb-1 block text-xs font-medium text-gray-600">Display Name *</label>
						<input id="ff-name" type="text" bind:value={flagForm.name} placeholder="New Checkout Flow" class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
					</div>
				</div>

				<div>
					<label for="ff-desc" class="mb-1 block text-xs font-medium text-gray-600">Description</label>
					<input id="ff-desc" type="text" bind:value={flagForm.description} class="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm" />
				</div>

				<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
					<div>
						<label for="ff-cat" class="mb-1 block text-xs font-medium text-gray-600">Category</label>
						<select id="ff-cat" bind:value={flagForm.category} class="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
							{#each categories as c}<option value={c}>{c}</option>{/each}
						</select>
					</div>
					<div>
						<label for="ff-scope" class="mb-1 block text-xs font-medium text-gray-600">Scope</label>
						<select id="ff-scope" bind:value={flagForm.scope} class="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
							{#each scopes as s}<option value={s}>{s}</option>{/each}
						</select>
					</div>
					<div>
						<label for="ff-roll" class="mb-1 block text-xs font-medium text-gray-600">Rollout ({flagForm.rolloutPercentage}%)</label>
						<input id="ff-roll" type="range" min="0" max="100" bind:value={flagForm.rolloutPercentage} class="mt-2 w-full" />
					</div>
				</div>

				<div class="flex flex-wrap items-center gap-5 rounded-xl bg-gray-50 p-3 text-xs">
					<label class="flex items-center gap-2 font-semibold"><input type="checkbox" bind:checked={flagForm.enabled} /> Master Enabled</label>
					<label class="flex items-center gap-1.5"><input type="checkbox" bind:checked={flagForm.envDev} /> Development</label>
					<label class="flex items-center gap-1.5"><input type="checkbox" bind:checked={flagForm.envStage} /> Staging</label>
					<label class="flex items-center gap-1.5"><input type="checkbox" bind:checked={flagForm.envProd} /> Production</label>
				</div>

				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div>
						<label for="ff-uids" class="mb-1 block text-xs font-medium text-gray-600">Allowed User IDs (comma-separated)</label>
						<input id="ff-uids" type="text" bind:value={flagForm.allowedUserIds} class="h-9 w-full rounded-xl border border-gray-200 px-3 text-xs" />
					</div>
					<div>
						<label for="ff-buids" class="mb-1 block text-xs font-medium text-gray-600">Blocked User IDs</label>
						<input id="ff-buids" type="text" bind:value={flagForm.blockedUserIds} class="h-9 w-full rounded-xl border border-gray-200 px-3 text-xs" />
					</div>
					<div>
						<label for="ff-roles" class="mb-1 block text-xs font-medium text-gray-600">Allowed Role Slugs</label>
						<input id="ff-roles" type="text" bind:value={flagForm.allowedRoleSlugs} placeholder="super_admin, operations_admin" class="h-9 w-full rounded-xl border border-gray-200 px-3 text-xs" />
					</div>
					<div>
						<label for="ff-plans" class="mb-1 block text-xs font-medium text-gray-600">Allowed Plans</label>
						<input id="ff-plans" type="text" bind:value={flagForm.allowedPlans} placeholder="PLUS, FREE" class="h-9 w-full rounded-xl border border-gray-200 px-3 text-xs" />
					</div>
				</div>

				<div>
					<label for="ff-json" class="mb-1 block text-xs font-medium text-gray-600">JSON Payload</label>
					<textarea id="ff-json" rows="3" bind:value={flagForm.payloadJson} class="w-full rounded-xl border border-gray-200 p-3 font-mono text-xs"></textarea>
				</div>

				<div class="flex justify-end gap-2 pt-2">
					<button type="button" on:click={closeFlagModal} disabled={saving} class="rounded-xl border border-gray-200 px-4 py-2 text-sm">Cancel</button>
					<button type="button" on:click={handleSave} disabled={saving} class="rounded-xl bg-black px-5 py-2 text-sm font-medium text-white disabled:opacity-60">
						{saving ? 'Saving...' : 'Save Flag'}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<!-- Simulator Modal -->
{#if simFlag}
	<div
		use:modal={{ onClose: closeSim }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="ff-sim-title"
	>
		<button type="button" data-modal-backdrop tabindex="-1" aria-label="Close dialog" class="fixed inset-0 cursor-default" on:click={closeSim}></button>
		<div class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
			<div class="mb-4 flex items-center justify-between">
				<h2 id="ff-sim-title" class="text-lg font-semibold text-gray-900">Evaluate: {simFlag.key}</h2>
				<button type="button" on:click={closeSim} aria-label="Close" class="-m-2 flex min-h-[44px] min-w-[44px] items-center justify-center text-gray-400 hover:text-gray-700">✕</button>
			</div>
			<div class="space-y-3 text-xs">
				<select bind:value={simCtx.environment} aria-label="Environment" class="h-9 w-full rounded-xl border border-gray-200 bg-white px-3">
					<option value="development">development</option>
					<option value="staging">staging</option>
					<option value="production">production</option>
				</select>
				<input type="text" bind:value={simCtx.userId} placeholder="userId (optional)" aria-label="User ID (optional)" class="h-9 w-full rounded-xl border border-gray-200 px-3" />
				<input type="text" bind:value={simCtx.email} placeholder="email (optional)" aria-label="Email (optional)" class="h-9 w-full rounded-xl border border-gray-200 px-3" />
				<input type="text" bind:value={simCtx.roleSlug} placeholder="roleSlug (optional)" aria-label="Role slug (optional)" class="h-9 w-full rounded-xl border border-gray-200 px-3" />
				<input type="text" bind:value={simCtx.plan} placeholder="plan e.g. PLUS (optional)" aria-label="Plan (optional)" class="h-9 w-full rounded-xl border border-gray-200 px-3" />
				<button type="button" on:click={runSim} class="w-full rounded-xl bg-[#513BE2] py-2 font-semibold text-white">Run Evaluation</button>
				{#if simResult}
					<div role="status" class="rounded-xl border p-3 {simResult.enabled ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-gray-200 bg-gray-50 text-gray-800'}">
						<div>Result: <strong>{simResult.enabled ? 'ENABLED (true)' : 'DISABLED (false)'}</strong></div>
						<div>Reason: <code class="font-mono">{simResult.reason}</code></div>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<!--
	One dialog for the whole list, driven by `pendingAction` — never one per row.
	Delete demands the flag key typed back, because it is a hard delete that
	releases whatever the flag was gating; the production switch-off is a plain
	warning, because it is reversible and keeps the configuration.
-->
<ConfirmModal
	open={pendingAction !== null}
	title={actionCopy?.title ?? ''}
	message={actionCopy?.message ?? ''}
	detail={actionCopy?.detail ?? ''}
	confirmLabel={actionCopy?.confirmLabel ?? 'Confirm'}
	cancelLabel={actionCopy?.cancelLabel ?? 'Cancel'}
	danger={actionCopy?.tone === 'danger'}
	tone={actionCopy?.tone ?? 'warning'}
	confirmPhrase={actionCopy?.phrase ?? ''}
	busy={actionBusy}
	errorMessage={actionError || null}
	onConfirm={runPendingAction}
	onCancel={closePendingAction}
/>
