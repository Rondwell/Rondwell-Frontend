<script lang="ts">
	import { downloadAuditLogsCsv, listAuditLogs } from '$lib/services/adminRbac.services';
	import { onMount } from 'svelte';

	let loading = true;
	let logs: any[] = [];
	let pagination = { page: 1, limit: 30, total: 0, totalPages: 1 };
	let expandedId = '';

	let filters = {
		search: '',
		resourceType: '',
		status: '',
		from: '',
		to: ''
	};

	let exporting = false;

	async function loadLogs() {
		loading = true;
		try {
			const res = await listAuditLogs({
				page: pagination.page,
				limit: pagination.limit,
				...filters
			});
			logs = res.items || [];
			pagination = res.pagination || pagination;
		} catch (e) {
			console.error(e);
		} finally {
			loading = false;
		}
	}

	onMount(loadLogs);

	function applyFilters() {
		pagination.page = 1;
		void loadLogs();
	}

	async function handleExport() {
		exporting = true;
		try {
			await downloadAuditLogsCsv(filters);
		} finally {
			exporting = false;
		}
	}

	function statusClass(status: string) {
		switch (status) {
			case 'SUCCESS':
				return 'bg-emerald-50 text-emerald-700';
			case 'DENIED':
				return 'bg-amber-50 text-amber-700';
			default:
				return 'bg-red-50 text-red-700';
		}
	}
</script>

<svelte:head><title>Audit Logs | Rondwell HQ</title></svelte:head>

<div class="space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold text-gray-900 md:text-3xl">Security &amp; RBAC Audit Logs</h1>
			<p class="mt-1 text-sm text-gray-500">Immutable record of staff lifecycle, role edits, feature flag toggles, and module changes.</p>
		</div>
		<button on:click={handleExport} disabled={exporting} class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">
			{exporting ? 'Exporting...' : 'Export CSV'}
		</button>
	</div>

	<!-- Filters -->
	<div class="grid grid-cols-1 gap-3 rounded-2xl border border-gray-100 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
		<input type="text" bind:value={filters.search} on:keydown={(e) => e.key === 'Enter' && applyFilters()} placeholder="Actor, action, target..."
			class="h-10 rounded-xl border border-gray-200 px-3 text-sm lg:col-span-2" />
		<select bind:value={filters.resourceType} on:change={applyFilters} class="h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm">
			<option value="">All Resources</option>
			<option value="staff">Staff</option>
			<option value="role">Roles</option>
			<option value="feature_flag">Feature Flags</option>
			<option value="module">Modules</option>
			<option value="auth">Auth</option>
			<option value="settings">Settings</option>
		</select>
		<select bind:value={filters.status} on:change={applyFilters} class="h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm">
			<option value="">All Outcomes</option>
			<option value="SUCCESS">SUCCESS</option>
			<option value="DENIED">DENIED</option>
			<option value="FAILED">FAILED</option>
		</select>
		<input type="date" bind:value={filters.from} on:change={applyFilters} class="h-10 rounded-xl border border-gray-200 px-3 text-xs" />
		<button on:click={applyFilters} class="h-10 rounded-xl bg-black px-4 text-sm font-medium text-white">Apply</button>
	</div>

	<div class="overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-xs">
		{#if loading}
			<div class="space-y-3 p-6">
				{#each Array(6) as _}<div class="h-10 animate-pulse rounded-xl bg-gray-100"></div>{/each}
			</div>
		{:else if logs.length === 0}
			<div class="p-10 text-center text-sm text-gray-500">No audit events recorded yet.</div>
		{:else}
			<table class="w-full min-w-[820px] text-left text-xs">
				<thead class="border-b border-gray-100 bg-gray-50/70 text-[11px] font-semibold text-gray-500 uppercase">
					<tr>
						<th class="px-4 py-3">Timestamp</th>
						<th class="px-4 py-3">Actor</th>
						<th class="px-4 py-3">Action</th>
						<th class="px-4 py-3">Resource</th>
						<th class="px-4 py-3">Status</th>
						<th class="px-4 py-3">IP</th>
						<th class="px-4 py-3 text-right">Details</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-gray-100">
					{#each logs as log}
						<tr class="hover:bg-gray-50/70">
							<td class="px-4 py-3 whitespace-nowrap text-gray-500">{new Date(log.createdAt).toLocaleString()}</td>
							<td class="px-4 py-3">
								<div class="font-medium text-gray-900">{log.actorEmail}</div>
								<div class="text-[10px] text-gray-400">{log.actorRoleSlug}</div>
							</td>
							<td class="px-4 py-3"><code class="rounded bg-gray-100 px-2 py-0.5 text-gray-800">{log.action}</code></td>
							<td class="px-4 py-3">
								<span class="font-medium text-gray-700">{log.resourceType}</span>
								{#if log.resourceLabel}<span class="ml-1 text-gray-500">· {log.resourceLabel}</span>{/if}
							</td>
							<td class="px-4 py-3">
								<span class="rounded-full px-2 py-0.5 text-[10px] font-semibold {statusClass(log.status)}">{log.status}</span>
							</td>
							<td class="px-4 py-3 font-mono text-[11px] text-gray-400">{log.ip || '—'}</td>
							<td class="px-4 py-3 text-right">
								<button
									on:click={() => (expandedId = expandedId === log.id ? '' : log.id)}
									class="rounded-lg border border-gray-200 px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50"
								>
									{expandedId === log.id ? 'Hide' : 'Diff'}
								</button>
							</td>
						</tr>
						{#if expandedId === log.id}
							<tr class="bg-gray-50">
								<td colspan="7" class="p-4">
									<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
										<div>
											<p class="mb-1 text-[10px] font-semibold uppercase text-gray-500">Before</p>
											<pre class="max-h-48 overflow-auto rounded-lg bg-white p-2.5 font-mono text-[11px] text-gray-700">{JSON.stringify(log.before, null, 2)}</pre>
										</div>
										<div>
											<p class="mb-1 text-[10px] font-semibold uppercase text-gray-500">After / Metadata</p>
											<pre class="max-h-48 overflow-auto rounded-lg bg-white p-2.5 font-mono text-[11px] text-gray-700">{JSON.stringify({ after: log.after, metadata: log.metadata }, null, 2)}</pre>
										</div>
									</div>
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		{/if}
	</div>

	{#if pagination.totalPages > 1}
		<div class="flex items-center justify-between text-xs text-gray-600">
			<span>Page {pagination.page} of {pagination.totalPages} ({pagination.total} events)</span>
			<div class="flex gap-2">
				<button
					disabled={pagination.page <= 1}
					on:click={() => { pagination.page -= 1; loadLogs(); }}
					class="rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
				>
					Previous
				</button>
				<button
					disabled={pagination.page >= pagination.totalPages}
					on:click={() => { pagination.page += 1; loadLogs(); }}
					class="rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
				>
					Next
				</button>
			</div>
		</div>
	{/if}
</div>
