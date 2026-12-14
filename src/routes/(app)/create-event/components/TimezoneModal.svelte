<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { createEventDispatcher } from 'svelte';

	export let open = false;
	export let selectedTimezone = '';
	export let selectedLocationName = '';
	export let align: 'left' | 'right' = 'right';

	const dispatch = createEventDispatcher<{
		select: { iana: string; offset: string; city: string; label: string };
	}>();

	let search = '';
	let searchInput: HTMLInputElement;

	// Below `sm` the picker is a bottom sheet over a dimmed page, so it gets the
	// full modal treatment. From `sm` up it is a popover anchored to its field:
	// Escape still closes it, but scroll and focus stay free so a click
	// elsewhere in the form lands where the organizer clicked.
	let isSheet = false;
	let opener: HTMLElement | null = null;
	let wasOpen = false;

	$: syncOpenState(open);

	function syncOpenState(isOpen: boolean) {
		if (isOpen === wasOpen) return;
		wasOpen = isOpen;
		if (!isOpen || typeof window === 'undefined') return;
		isSheet = window.matchMedia('(max-width: 639px)').matches;
		opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	}

	function close() {
		open = false;
	}

	/** Escape. The sheet's modal action restores focus itself; the popover hands it back here. */
	function dismiss() {
		const target = opener;
		close();
		if (!isSheet && target?.isConnected) {
			requestAnimationFrame(() => target.focus({ preventScroll: true }));
		}
	}

	interface TzEntry {
		iana: string;
		label: string;
		city: string;
		offset: string;
	}

	const popularIana = [
		'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
		'America/Toronto', 'America/Sao_Paulo', 'Europe/London', 'Europe/Paris', 'Europe/Berlin',
		'Africa/Lagos', 'Africa/Nairobi', 'Africa/Johannesburg', 'Africa/Cairo',
		'Asia/Dubai', 'Asia/Kolkata', 'Asia/Shanghai', 'Asia/Tokyo', 'Asia/Singapore',
		'Australia/Sydney', 'Pacific/Auckland', 'UTC'
	];

	function getOffset(iana: string): string {
		if (iana === 'UTC') return 'GMT+00:00';
		try {
			const now = new Date();
			const fmt = new Intl.DateTimeFormat('en-US', { timeZone: iana, timeZoneName: 'shortOffset' });
			const parts = fmt.formatToParts(now);
			const tzPart = parts.find(p => p.type === 'timeZoneName')?.value || '';
			if (!tzPart || tzPart === 'GMT' || tzPart === 'UTC') return 'GMT+00:00';
			const match = tzPart.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
			if (!match) return tzPart;
			return `GMT${match[1]}${match[2].padStart(2, '0')}:${(match[3] || '00').padStart(2, '0')}`;
		} catch { return ''; }
	}

	function getCity(iana: string): string {
		if (iana === 'UTC') return 'UTC';
		return iana.split('/').pop()?.replace(/_/g, ' ') || iana;
	}

	function getRegion(iana: string): string {
		const parts = iana.split('/');
		if (parts.length < 2) return 'Global';
		return parts[0].replace(/_/g, ' ');
	}

	function buildEntry(iana: string): TzEntry {
		const offset = getOffset(iana);
		const city = getCity(iana);
		const region = getRegion(iana);
		return {
			iana,
			label: iana === 'UTC' ? 'UTC — Coordinated Universal Time' : `${region} – ${city}`,
			city,
			offset
		};
	}

	// Get all IANA timezones from the browser
	function getAllTimezones(): string[] {
		try {
			const vals: string[] = (Intl as any).supportedValuesOf('timeZone');
			return vals.includes('UTC') ? vals : ['UTC', ...vals];
		} catch {
			return popularIana;
		}
	}

	const allTimezones = getAllTimezones();
	const popularEntries = popularIana.map(buildEntry);
	const allEntries = allTimezones.map(buildEntry);

	$: filteredEntries = search.trim()
		? allEntries.filter(e =>
			e.label.toLowerCase().includes(search.toLowerCase()) ||
			e.iana.toLowerCase().includes(search.toLowerCase()) ||
			e.offset.toLowerCase().includes(search.toLowerCase()) ||
			e.city.toLowerCase().includes(search.toLowerCase())
		)
		: [];

	$: showPopular = !search.trim();

	$: if (open && searchInput && typeof window !== 'undefined' && window.innerWidth >= 768) {
		setTimeout(() => searchInput?.focus(), 50);
	}

	function isSelected(entry: TzEntry): boolean {
		const cur = (selectedTimezone || '').trim();
		if (!cur) return false;
		if (cur === entry.iana || cur === entry.offset) return true;
		// Handle short offsets like GMT+1 vs GMT+01:00
		return cur.replace(/^GMT([+-])(\d)$/, 'GMT$10$2:00').replace(/^GMT([+-]\d{1,2})$/, (_, s) => {
			const sign = s[0];
			const h = s.slice(1).padStart(2, '0');
			return `GMT${sign}${h}:00`;
		}) === entry.offset;
	}

	function selectTimezone(entry: TzEntry) {
		selectedTimezone = entry.iana;
		selectedLocationName = entry.city;
		dispatch('select', {
			iana: entry.iana,
			offset: entry.offset,
			city: entry.city,
			label: `${entry.city} (${entry.offset})`
		});
		open = false;
		search = '';
	}
</script>

{#if open}
	<!-- Mobile backdrop -->
	<button
		type="button"
		data-modal-backdrop
		tabindex="-1"
		aria-label="Close timezone selector"
		class="fixed inset-0 z-40 cursor-default bg-black/35 backdrop-blur-[1px] sm:hidden"
		on:click={close}
	></button>

	<div
		id="timezone"
		use:modal={{ onClose: dismiss, lockScroll: isSheet, trapFocus: isSheet, restoreFocus: isSheet }}
		role="dialog"
		aria-modal={isSheet ? 'true' : 'false'}
		aria-label="Select timezone"
		class="fixed inset-x-3 bottom-4 z-50 mx-auto max-w-[400px] sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:z-40 sm:mt-2 sm:w-[340px] {align === 'left' ? 'sm:left-0 sm:right-auto' : 'sm:left-auto sm:right-0'}"
	>
		<div class="relative overflow-hidden rounded-2xl border border-gray-200/80 bg-[#FFFCFC] shadow-2xl">
			<!-- Mobile header -->
			<div class="flex items-center justify-between border-b border-gray-100 px-4 py-2.5 sm:hidden">
				<span class="text-xs font-bold uppercase tracking-wider text-gray-500">Select Timezone</span>
				<button
					type="button"
					aria-label="Close timezone selector"
					class="flex h-7 w-7 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-600"
					on:click={close}
				>
					✕
				</button>
			</div>

			<!-- Search -->
			<div class="border-b border-gray-100 px-4 py-3">
				<input
					bind:this={searchInput}
					bind:value={search}
					type="text"
					placeholder="Search city, country or GMT offset…"
					aria-label="Search timezones"
					class="w-full bg-transparent text-sm text-gray-800 placeholder-gray-400 focus:outline-none"
				/>
			</div>

			<!-- List -->
			<div class="custom-scrollbar max-h-[55vh] overflow-y-auto sm:max-h-[320px]">
				{#if showPopular}
					<p class="px-4 pt-3 pb-1 text-xs font-medium text-gray-400">Popular Timezones</p>
					{#each popularEntries as tz}
						<button
							type="button"
							class="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-gray-50 {isSelected(tz) ? 'bg-[#513BE2]/[0.06]' : ''}"
							on:click={() => selectTimezone(tz)}
						>
							<img src="/globe-icon.svg" alt="" class="h-5 w-5 opacity-45" />
							<span class="min-w-0 flex-1 truncate text-sm font-medium {isSelected(tz) ? 'text-[#513BE2]' : 'text-gray-800'}">{tz.label}</span>
							<span class="shrink-0 text-xs font-medium {isSelected(tz) ? 'text-[#513BE2]' : 'text-gray-400'}">{tz.offset}</span>
						</button>
					{/each}

					<p class="px-4 pt-4 pb-1 text-xs font-medium text-gray-400">All Timezones</p>
					{#each allEntries as tz}
						<button
							type="button"
							class="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-gray-50 {isSelected(tz) ? 'bg-[#513BE2]/[0.06]' : ''}"
							on:click={() => selectTimezone(tz)}
						>
							<img src="/globe-icon.svg" alt="" class="h-5 w-5 opacity-45" />
							<span class="min-w-0 flex-1 truncate text-sm font-medium {isSelected(tz) ? 'text-[#513BE2]' : 'text-gray-800'}">{tz.label}</span>
							<span class="shrink-0 text-xs font-medium {isSelected(tz) ? 'text-[#513BE2]' : 'text-gray-400'}">{tz.offset}</span>
						</button>
					{/each}
				{:else if filteredEntries.length === 0}
					<div class="flex flex-col items-center gap-2 py-8">
						<p class="text-sm text-gray-400">No timezones found</p>
					</div>
				{:else}
					<p class="px-4 pt-3 pb-1 text-xs font-medium text-gray-400">Results ({filteredEntries.length})</p>
					{#each filteredEntries as tz}
						<button
							type="button"
							class="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-gray-50 {isSelected(tz) ? 'bg-[#513BE2]/[0.06]' : ''}"
							on:click={() => selectTimezone(tz)}
						>
							<img src="/globe-icon.svg" alt="" class="h-5 w-5 opacity-45" />
							<span class="min-w-0 flex-1 truncate text-sm font-medium {isSelected(tz) ? 'text-[#513BE2]' : 'text-gray-800'}">{tz.label}</span>
							<span class="shrink-0 text-xs font-medium {isSelected(tz) ? 'text-[#513BE2]' : 'text-gray-400'}">{tz.offset}</span>
						</button>
					{/each}
				{/if}
			</div>
		</div>
	</div>
{/if}
