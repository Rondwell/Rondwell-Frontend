<script lang="ts">
	import { adminRbac, resolveModuleForPath } from '$lib/stores/adminRbac.store';

	export let currentPath: string = '';

	$: state = $adminRbac;
	$: matchedModule = resolveModuleForPath(state.modules, currentPath);
	$: blocked = state.loaded && matchedModule !== null && !matchedModule.accessible;
</script>

{#if blocked && matchedModule}
	<div class="mx-auto my-12 max-w-lg rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm">
		<div
			class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full
				{matchedModule.blockReason === 'missing_permission'
				? 'bg-red-50 text-red-600'
				: 'bg-amber-50 text-amber-600'}"
		>
			{#if matchedModule.blockReason === 'missing_permission'}
				<svg width="26" height="26" viewBox="0 0 24 24" fill="none">
					<path
						d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
					/>
				</svg>
			{:else}
				<svg width="26" height="26" viewBox="0 0 24 24" fill="none">
					<path
						d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
			{/if}
		</div>

		<h2 class="text-xl font-semibold text-gray-900">
			{#if matchedModule.blockReason === 'missing_permission'}
				Access Restricted
			{:else if matchedModule.blockReason === 'module_maintenance'}
				Module Under Maintenance
			{:else}
				Module Disabled
			{/if}
		</h2>

		<p class="mt-2 text-sm text-gray-600">
			{#if matchedModule.blockReason === 'missing_permission'}
				Your role (<strong>{state.admin?.roleName || 'Admin'}</strong>) does not have permission to access
				<strong>{matchedModule.name}</strong>.
			{:else if matchedModule.maintenanceMessage}
				{matchedModule.maintenanceMessage}
			{:else}
				The <strong>{matchedModule.name}</strong> module is currently unavailable ({matchedModule.blockReason.replace(/_/g, ' ')}).
			{/if}
		</p>

		{#if matchedModule.blockReason === 'missing_permission' && matchedModule.requiredPermissions.length > 0}
			<div class="mt-4 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500">
				Required permission:
				<code class="font-mono text-gray-700">{matchedModule.requiredPermissions.join(', ')}</code>
			</div>
		{/if}

		<div class="mt-6 flex justify-center gap-3">
			<a
				href="/hq"
				class="rounded-xl bg-black px-5 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800"
			>
				Return to Dashboard
			</a>
			<a
				href="/hq/settings"
				class="rounded-xl border border-gray-200 bg-white px-5 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
			>
				View My Permissions
			</a>
		</div>
	</div>
{:else}
	<slot />
{/if}
