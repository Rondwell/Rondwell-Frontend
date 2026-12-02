<script lang="ts">
	import type { CommunityRoom } from '$lib/services/community.services';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';
	import GlassPopover from '../GlassPopover.svelte';

	interface Props {
		rooms?: CommunityRoom[];
		selectedRoomId?: string | null;
		canManage?: boolean;
		themeColor?: Color;
		onSelectRoom?: (room: CommunityRoom) => void;
		onCreateRoom?: () => void;
		onEditRoom?: (room: CommunityRoom) => void;
		onDeleteRoom?: (room: CommunityRoom) => void;
	}

	let {
		rooms = [],
		selectedRoomId = null,
		canManage = false,
		themeColor = DEFAULT_THEME,
		onSelectRoom,
		onCreateRoom,
		onEditRoom,
		onDeleteRoom
	}: Props = $props();

	let openMenuRoomId = $state<string | null>(null);
	let menuAnchorEl = $state<HTMLElement | null>(null);
	let showMobileDrawer = $state(false);
	let mobileDrawerAnchorEl = $state<HTMLElement | null>(null);

	const activeMenuRoom = $derived(rooms.find((r) => r._id === openMenuRoomId) ?? null);
	const activeRoom = $derived(rooms.find((r) => r._id === selectedRoomId) ?? rooms[0] ?? null);

	const groupedRooms = $derived.by(() => {
		const groups: Array<{ key: string; label: string; items: CommunityRoom[] }> = [
			{
				key: 'ANNOUNCEMENT',
				label: 'Announcements',
				items: rooms.filter((r) => r.roomType === 'ANNOUNCEMENT')
			},
			{
				key: 'FORUM',
				label: 'Forum Spaces',
				items: rooms.filter((r) => !r.roomType || r.roomType === 'FORUM')
			},
			{
				key: 'CHAT',
				label: 'Chat Lounges',
				items: rooms.filter((r) => r.roomType === 'CHAT')
			}
		];
		return groups.filter((g) => g.items.length > 0);
	});

	const hasMixedRoomTypes = $derived(groupedRooms.length > 1);

	function roomTypeBadge(room: CommunityRoom): string {
		if (room.roomType === 'ANNOUNCEMENT') return 'Announcements';
		if (room.roomType === 'CHAT') return 'Live Chat';
		return 'Forum';
	}

	function toggleMenu(roomId: string, e: MouseEvent) {
		e.stopPropagation();
		if (openMenuRoomId === roomId) {
			openMenuRoomId = null;
			return;
		}
		menuAnchorEl = e.currentTarget as HTMLElement;
		openMenuRoomId = roomId;
	}

	function toggleMobileDrawer(e: MouseEvent) {
		e.stopPropagation();
		mobileDrawerAnchorEl = e.currentTarget as HTMLElement;
		showMobileDrawer = !showMobileDrawer;
	}
</script>

<!-- Mobile Space Selector Bar + Quick-Switch Pills -->
<div class="mb-3 w-full min-w-0 space-y-2 md:hidden">
	<div
		class="flex items-center justify-between gap-2 rounded-2xl border p-2.5 shadow-xs"
		style="background-color: {themeColor.cover}; border-color: {themeColor.toggle};"
	>
		<button
			type="button"
			onclick={toggleMobileDrawer}
			aria-expanded={showMobileDrawer}
			class="flex min-h-[42px] min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-1 text-left transition hover:bg-black/5"
		>
			<span
				class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl text-base shadow-xs"
				style="background-color: {themeColor.smallCover};"
			>
				{activeRoom?.emoji || '💬'}
			</span>
			<div class="min-w-0 flex-1">
				<div class="flex items-center gap-1.5">
					<span class="truncate text-sm font-bold" style="color: {themeColor.text};">
						{activeRoom?.name || 'Select a space'}
					</span>
					{#if activeRoom?.visibility === 'PRIVATE'}
						<Icon icon="mdi:lock-outline" width="13" style="color: {themeColor.lightText};" />
					{/if}
				</div>
				<p class="truncate text-[11px]" style="color: {themeColor.lightText};">
					{activeRoom ? roomTypeBadge(activeRoom) : 'Spaces'} · {activeRoom?.postCount ?? 0} {(activeRoom?.postCount ?? 0) === 1 ? 'post' : 'posts'}
				</p>
			</div>
			<span
				class="inline-flex flex-shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
				style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
			>
				All ({rooms.length})
				<Icon icon={showMobileDrawer ? 'mdi:chevron-up' : 'mdi:chevron-down'} width="14" />
			</span>
		</button>

		{#if canManage && onCreateRoom}
			<button
				type="button"
				onclick={() => onCreateRoom?.()}
				aria-label="New space"
				class="inline-flex min-h-[40px] flex-shrink-0 items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
			>
				<Icon icon="mdi:plus" width="15" /> New Room
			</button>
		{/if}
	</div>

	{#if rooms.length > 0}
		<div class="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
			{#each rooms as room (room._id)}
				{@const isSelected = selectedRoomId === room._id}
				<div
					class="flex flex-shrink-0 items-center rounded-xl border transition-all"
					style="background-color: {isSelected ? themeColor.smallCover : themeColor.cover}; border-color: {isSelected
						? themeColor.button
						: themeColor.toggle};"
				>
					<button
						type="button"
						onclick={() => onSelectRoom?.(room)}
						class="flex min-h-[38px] items-center gap-1.5 px-3 py-1.5 text-left text-xs font-medium"
						style="color: {themeColor.text};"
					>
						<span>{room.emoji || '💬'}</span>
						<span class="max-w-[130px] truncate">{room.name}</span>
						{#if room.visibility === 'PRIVATE'}
							<Icon icon="mdi:lock-outline" width="12" class="opacity-70" />
						{/if}
						<span
							class="rounded-full px-1.5 py-0.5 text-[10px]"
							style="background-color: {themeColor.bg}; color: {themeColor.lightText};"
						>
							{room.postCount ?? 0}
						</span>
					</button>
					{#if canManage}
						<div class="flex items-center pr-0.5">
							<button
								type="button"
								aria-label="Room actions for {room.name}"
								aria-expanded={openMenuRoomId === room._id}
								onclick={(e) => toggleMenu(room._id, e)}
								class="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg hover:bg-black/5"
								style="color: {themeColor.lightText};"
							>
								<Icon icon="mdi:dots-vertical" width="15" />
							</button>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>

<!-- Mobile Space Drawer Popover -->
<GlassPopover
	open={showMobileDrawer}
	anchor={mobileDrawerAnchorEl}
	align="start"
	minWidth={280}
	maxWidth={340}
	offset={8}
	label="Switch space"
	onClose={() => (showMobileDrawer = false)}
>
	<div class="relative z-10 p-2">
		<div class="mb-1 flex items-center justify-between px-2 py-1">
			<span class="text-[11px] font-bold tracking-wider text-[#6B6878] uppercase">
				Spaces ({rooms.length})
			</span>
			{#if canManage && onCreateRoom}
				<button
					type="button"
					onclick={() => {
						showMobileDrawer = false;
						onCreateRoom?.();
					}}
					class="text-xs font-semibold text-[#513BE2]"
				>
					+ Create Space
				</button>
			{/if}
		</div>
		<div class="max-h-[55vh] space-y-1 overflow-y-auto">
			{#each rooms as room (room._id)}
				{@const isSelected = selectedRoomId === room._id}
				<button
					type="button"
					onclick={() => {
						onSelectRoom?.(room);
						showMobileDrawer = false;
					}}
					class="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition {isSelected
						? 'bg-[#513BE2]/10'
						: 'hover:bg-black/5'}"
				>
					<span class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-white text-sm shadow-xs">
						{room.emoji || '💬'}
					</span>
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5">
							<span class="truncate text-xs font-semibold text-[#17161E]">{room.name}</span>
							{#if room.visibility === 'PRIVATE'}
								<Icon icon="mdi:lock-outline" width="12" class="text-[#6B6878]" />
							{/if}
						</div>
						<p class="truncate text-[10px] text-[#6B6878]">
							{roomTypeBadge(room)} · {room.postCount ?? 0} {(room.postCount ?? 0) === 1 ? 'post' : 'posts'}
						</p>
					</div>
					{#if isSelected}
						<Icon icon="mdi:check-circle" width="16" class="flex-shrink-0 text-[#513BE2]" />
					{/if}
				</button>
			{/each}
		</div>
	</div>
</GlassPopover>

<!-- Desktop vertical space sidebar -->
<aside
	class="hidden w-full flex-col rounded-2xl p-3.5 md:flex md:w-64 md:flex-shrink-0 lg:w-72"
	style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
>
	<div class="mb-3 flex items-center justify-between px-1">
		<div>
			<h2 class="text-xs font-bold tracking-wider uppercase" style="color: {themeColor.lightText};">
				Spaces ({rooms.length})
			</h2>
		</div>
		{#if canManage && onCreateRoom}
			<button
				type="button"
				onclick={() => onCreateRoom?.()}
				class="inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold transition-opacity hover:opacity-90"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
			>
				<Icon icon="mdi:plus" width="14" /> New
			</button>
		{/if}
	</div>

	{#if rooms.length === 0}
		<div class="rounded-xl p-4 text-center text-xs" style="color: {themeColor.lightText};">
			No spaces available yet.
		</div>
	{:else}
		<div class="flex flex-col gap-3">
			{#each groupedRooms as group (group.key)}
				<div>
					{#if hasMixedRoomTypes}
						<p class="mb-1.5 px-2 text-[10px] font-bold tracking-wider uppercase opacity-75" style="color: {themeColor.lightText};">
							{group.label}
						</p>
					{/if}
					<div class="flex flex-col gap-1">
						{#each group.items as room (room._id)}
							{@const isSelected = selectedRoomId === room._id}
							<div
								class="relative flex items-center justify-between gap-1 overflow-hidden rounded-xl border transition-all"
								style="background-color: {isSelected ? themeColor.smallCover : 'transparent'}; border-color: {isSelected
									? themeColor.button
									: 'transparent'};"
							>
								{#if isSelected}
									<span
										class="absolute top-2 bottom-2 left-0 w-1 rounded-r-full"
										style="background-color: {themeColor.button};"
									></span>
								{/if}
								<button
									type="button"
									onclick={() => onSelectRoom?.(room)}
									class="flex min-h-[46px] min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left"
								>
									<span
										class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl text-base shadow-xs"
										style="background-color: {themeColor.bg};"
									>
										{room.emoji || '💬'}
									</span>
									<div class="min-w-0 flex-1">
										<div class="flex items-center gap-1.5">
											<span class="truncate text-sm font-semibold" style="color: {themeColor.text};">
												{room.name}
											</span>
											{#if room.visibility === 'PRIVATE'}
												<span
													title="Private space"
													class="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-semibold"
													style="background-color: {themeColor.bg}; color: {themeColor.lightText};"
												>
													<Icon icon="mdi:lock-outline" width="11" />
												</span>
											{/if}
										</div>
										<p class="truncate text-[11px]" style="color: {themeColor.lightText};">
											{room.postCount ?? 0} {(room.postCount ?? 0) === 1 ? 'post' : 'posts'}
											{#if room.isDefault} · Default{/if}
										</p>
									</div>
								</button>

								{#if canManage}
									<div class="flex-shrink-0 pr-1">
										<button
											type="button"
											aria-label="Room actions for {room.name}"
											aria-expanded={openMenuRoomId === room._id}
											onclick={(e) => toggleMenu(room._id, e)}
											class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg transition-colors hover:bg-black/5"
											style="color: {themeColor.lightText};"
										>
											<Icon icon="mdi:dots-horizontal" width="18" />
										</button>
									</div>
								{/if}
							</div>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	{/if}
</aside>

<GlassPopover
	open={Boolean(activeMenuRoom)}
	anchor={menuAnchorEl}
	align="end"
	minWidth={176}
	maxWidth={220}
	offset={6}
	label={activeMenuRoom ? `Actions for ${activeMenuRoom.name}` : 'Room actions'}
	onClose={() => (openMenuRoomId = null)}
>
	{#if activeMenuRoom}
		{@const targetRoom = activeMenuRoom}
		<div class="relative z-10 p-1.5">
			<div class="px-2.5 py-1.5 text-[11px] font-semibold tracking-wide text-[#6B6878] uppercase">
				{targetRoom.emoji || '💬'} {targetRoom.name}
			</div>
			<button
				type="button"
				onclick={() => {
					openMenuRoomId = null;
					onEditRoom?.(targetRoom);
				}}
				class="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#17161E] transition hover:bg-black/5"
			>
				<Icon icon="mdi:pencil-outline" width="16" class="text-[#513BE2]" />
				Edit room
			</button>
			{#if !targetRoom.isDefault}
				<button
					type="button"
					onclick={() => {
						openMenuRoomId = null;
						onDeleteRoom?.(targetRoom);
					}}
					class="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-600 transition hover:bg-red-50"
				>
					<Icon icon="mdi:trash-can-outline" width="16" />
					Delete room
				</button>
			{/if}
		</div>
	{/if}
</GlassPopover>
