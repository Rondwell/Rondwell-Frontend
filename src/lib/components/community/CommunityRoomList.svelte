<script lang="ts">
	import type { CommunityRoom } from '$lib/services/community.services';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';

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

	function toggleMenu(roomId: string, e: Event) {
		e.stopPropagation();
		openMenuRoomId = openMenuRoomId === roomId ? null : roomId;
	}
</script>

<!-- Mobile horizontal pill bar -->
<div class="mb-4 md:hidden">
	<div class="mb-2 flex items-center justify-between">
		<span class="text-xs font-semibold tracking-wide uppercase" style="color: {themeColor.lightText};">
			Rooms ({rooms.length})
		</span>
		{#if canManage && onCreateRoom}
			<button
				type="button"
				onclick={() => onCreateRoom?.()}
				class="inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
			>
				<Icon icon="mdi:plus" width="15" /> New Room
			</button>
		{/if}
	</div>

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
					class="flex min-h-[40px] items-center gap-2 px-3 py-2 text-left text-xs font-medium"
					style="color: {themeColor.text};"
				>
					<span>{room.emoji || '💬'}</span>
					<span class="max-w-[140px] truncate">{room.name}</span>
					{#if room.visibility === 'PRIVATE'}
						<Icon icon="mdi:lock-outline" width="13" class="opacity-70" />
					{/if}
					<span
						class="rounded-full px-1.5 py-0.5 text-[10px]"
						style="background-color: {themeColor.bg}; color: {themeColor.lightText};"
					>
						{room.postCount ?? 0}
					</span>
				</button>
				{#if canManage}
					<div class="relative flex items-center pr-1">
						<button
							type="button"
							aria-label="Room actions for {room.name}"
							onclick={(e) => toggleMenu(room._id, e)}
							class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg"
							style="color: {themeColor.lightText};"
						>
							<Icon icon="mdi:dots-vertical" width="16" />
						</button>
						{#if openMenuRoomId === room._id}
							<div
								class="absolute right-0 top-full z-40 mt-1 w-36 rounded-xl border p-1 shadow-lg"
								style="background-color: {themeColor.bg}; border-color: {themeColor.toggle};"
							>
								<button
									type="button"
									onclick={() => {
										openMenuRoomId = null;
										onEditRoom?.(room);
									}}
									class="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium hover:opacity-80"
									style="color: {themeColor.text};"
								>
									<Icon icon="mdi:pencil-outline" width="14" /> Edit
								</button>
								{#if !room.isDefault}
									<button
										type="button"
										onclick={() => {
											openMenuRoomId = null;
											onDeleteRoom?.(room);
										}}
										class="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-red-600 hover:bg-red-50"
									>
										<Icon icon="mdi:trash-can-outline" width="14" /> Delete
									</button>
								{/if}
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/each}
	</div>
</div>

<!-- Desktop vertical room sidebar -->
<aside
	class="hidden w-full flex-col rounded-2xl p-3 md:flex md:w-64 md:flex-shrink-0 lg:w-72"
	style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
>
	<div class="mb-3 flex items-center justify-between px-1">
		<h2 class="text-xs font-semibold tracking-wider uppercase" style="color: {themeColor.lightText};">
			Rooms ({rooms.length})
		</h2>
		{#if canManage && onCreateRoom}
			<button
				type="button"
				onclick={() => onCreateRoom?.()}
				class="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-90"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
			>
				<Icon icon="mdi:plus" width="14" /> New
			</button>
		{/if}
	</div>

	{#if rooms.length === 0}
		<div class="rounded-xl p-4 text-center text-xs" style="color: {themeColor.lightText};">
			No rooms available yet.
		</div>
	{:else}
		<div class="flex flex-col gap-1.5">
			{#each rooms as room (room._id)}
				{@const isSelected = selectedRoomId === room._id}
				<div
					class="relative flex items-center justify-between gap-1 rounded-xl border transition-all"
					style="background-color: {isSelected ? themeColor.smallCover : 'transparent'}; border-color: {isSelected
						? themeColor.button
						: 'transparent'};"
				>
					<button
						type="button"
						onclick={() => onSelectRoom?.(room)}
						class="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left"
					>
						<span class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-base"
							style="background-color: {themeColor.bg};"
						>
							{room.emoji || '💬'}
						</span>
						<div class="min-w-0 flex-1">
							<div class="flex items-center gap-1.5">
								<span class="truncate text-sm font-medium" style="color: {themeColor.text};">
									{room.name}
								</span>
								{#if room.visibility === 'PRIVATE'}
									<span
										title="Private room"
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
						<div class="relative flex-shrink-0 pr-1">
							<button
								type="button"
								aria-label="Room actions for {room.name}"
								onclick={(e) => toggleMenu(room._id, e)}
								class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg transition-colors hover:bg-black/5"
								style="color: {themeColor.lightText};"
							>
								<Icon icon="mdi:dots-horizontal" width="18" />
							</button>
							{#if openMenuRoomId === room._id}
								<div
									class="absolute right-0 top-full z-40 mt-1 w-36 rounded-xl border p-1 shadow-xl"
									style="background-color: {themeColor.bg}; border-color: {themeColor.toggle};"
								>
									<button
										type="button"
										onclick={() => {
											openMenuRoomId = null;
											onEditRoom?.(room);
										}}
										class="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium hover:bg-black/5"
										style="color: {themeColor.text};"
									>
										<Icon icon="mdi:pencil-outline" width="15" /> Edit room
									</button>
									{#if !room.isDefault}
										<button
											type="button"
											onclick={() => {
												openMenuRoomId = null;
												onDeleteRoom?.(room);
											}}
											class="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-red-600 hover:bg-red-50"
										>
											<Icon icon="mdi:trash-can-outline" width="15" /> Delete room
										</button>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</aside>
