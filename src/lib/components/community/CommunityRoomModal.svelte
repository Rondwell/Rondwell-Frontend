<script lang="ts">
	import type {
		CommunityRoom,
		CommunityRoomType,
		CommunitySettings
	} from '$lib/services/community.services';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';

	interface Props {
		open?: boolean;
		room?: CommunityRoom | null;
		busy?: boolean;
		allowRoomType?: boolean;
		themeColor?: Color;
		onSubmit?: (payload: {
			name: string;
			description?: string;
			emoji?: string;
			visibility: 'PUBLIC' | 'PRIVATE';
			roomType?: CommunityRoomType;
			settings?: Partial<CommunitySettings>;
		}) => void | Promise<void>;
		onClose?: () => void;
	}

	let {
		open = false,
		room = null,
		busy = false,
		allowRoomType = false,
		themeColor = DEFAULT_THEME,
		onSubmit,
		onClose
	}: Props = $props();

	let name = $state('');
	let description = $state('');
	let emoji = $state('💬');
	let visibility = $state<'PUBLIC' | 'PRIVATE'>('PUBLIC');
	let roomType = $state<CommunityRoomType>('CHAT');
	let showAdvanced = $state(false);

	let allowPosts = $state(true);
	let allowComments = $state(true);
	let allowReactions = $state(true);
	let allowPolls = $state(false);
	let allowPrivateChat = $state(false);
	let allowFileSharing = $state(false);
	let allowUpvoteDownvote = $state(false);

	$effect(() => {
		if (open) {
			name = room?.name ?? '';
			description = room?.description ?? '';
			emoji = room?.emoji || '💬';
			visibility = room?.visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC';
			roomType = room?.roomType ?? 'CHAT';
			showAdvanced = false;
			const s = room?.settings;
			allowPosts = s?.allowPosts ?? true;
			allowComments = s?.allowComments ?? true;
			allowReactions = s?.allowReactions ?? true;
			allowPolls = s?.allowPolls ?? false;
			allowPrivateChat = s?.allowPrivateChat ?? false;
			allowFileSharing = s?.allowFileSharing ?? false;
			allowUpvoteDownvote = s?.allowUpvoteDownvote ?? false;
		}
	});

	function handleSave() {
		if (!name.trim()) return;
		onSubmit?.({
			name: name.trim(),
			description: description.trim() || undefined,
			emoji: emoji.trim() || '💬',
			visibility,
			...(allowRoomType ? { roomType } : {}),
			...(showAdvanced || room
				? {
						settings: {
							allowPosts,
							allowComments,
							allowReactions,
							allowPolls,
							allowPrivateChat,
							allowFileSharing,
							allowUpvoteDownvote
						}
					}
				: {})
		});
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-[999] flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="room-modal-title"
	>
		<button
			type="button"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close"
			disabled={busy}
			onclick={() => !busy && onClose?.()}
		></button>
		<div
			class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl p-5 shadow-2xl"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mb-4 flex items-center justify-between">
				<h2 id="room-modal-title" class="text-base font-semibold" style="color: {themeColor.text};">
					{room ? 'Edit Room' : 'New Room'}
				</h2>
				<button
					type="button"
					class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full"
					style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
					aria-label="Close"
					disabled={busy}
					onclick={() => !busy && onClose?.()}
				>
					<Icon icon="mdi:close" width="18" />
				</button>
			</div>

			<div class="flex items-center gap-2">
				<input
					bind:value={emoji}
					maxlength="2"
					aria-label="Room emoji"
					class="w-14 rounded-xl border px-3 py-2.5 text-center text-lg outline-none"
					style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
				/>
				<input
					bind:value={name}
					placeholder="Room name"
					maxlength="60"
					class="flex-1 rounded-xl border px-4 py-2.5 text-sm outline-none"
					style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
				/>
			</div>

			<textarea
				bind:value={description}
				placeholder="What's this room about? (optional)"
				rows="2"
				class="mt-3 w-full resize-none rounded-xl border px-4 py-2.5 text-sm outline-none"
				style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
			></textarea>

			{#if allowRoomType}
				<div class="mt-4">
					<p class="mb-1.5 text-xs font-medium" style="color: {themeColor.lightText};">Room format</p>
					<div class="grid grid-cols-3 gap-2">
						{#each [
							{ id: 'CHAT', label: 'Chat', icon: 'mdi:chat-outline' },
							{ id: 'FORUM', label: 'Forum', icon: 'mdi:forum-outline' },
							{ id: 'ANNOUNCEMENT', label: 'Updates', icon: 'mdi:bullhorn-outline' }
						] as rt (rt.id)}
							<button
								type="button"
								onclick={() => (roomType = rt.id as CommunityRoomType)}
								class="flex min-h-[40px] items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-medium transition-colors"
								style="background-color: {roomType === rt.id
									? themeColor.smallCover
									: themeColor.cover}; border-color: {roomType === rt.id
									? themeColor.button
									: themeColor.toggle}; color: {themeColor.text};"
							>
								<Icon icon={rt.icon} width="14" /> {rt.label}
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<div class="mt-4">
				<p class="mb-1.5 text-xs font-medium" style="color: {themeColor.lightText};">Room visibility</p>
				<div class="grid grid-cols-2 gap-2">
					<button
						type="button"
						onclick={() => (visibility = 'PUBLIC')}
						class="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors"
						style="background-color: {visibility === 'PUBLIC'
							? themeColor.smallCover
							: themeColor.cover}; border-color: {visibility === 'PUBLIC'
							? themeColor.button
							: themeColor.toggle}; color: {themeColor.text};"
					>
						<Icon icon="mdi:earth" width="15" /> Public
					</button>
					<button
						type="button"
						onclick={() => (visibility = 'PRIVATE')}
						class="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors"
						style="background-color: {visibility === 'PRIVATE'
							? themeColor.smallCover
							: themeColor.cover}; border-color: {visibility === 'PRIVATE'
							? themeColor.button
							: themeColor.toggle}; color: {themeColor.text};"
					>
						<Icon icon="mdi:lock-outline" width="15" /> Private
					</button>
				</div>
				<p class="mt-1 text-[11px]" style="color: {themeColor.lightText};">
					{visibility === 'PRIVATE'
						? 'Only confirmed members/attendees and organizers can view or join.'
						: 'Visible to everyone who can access this community.'}
				</p>
			</div>

			<button
				type="button"
				onclick={() => (showAdvanced = !showAdvanced)}
				class="mt-4 flex min-h-[36px] items-center gap-1.5 text-xs font-medium"
				style="color: {themeColor.button};"
			>
				<Icon icon={showAdvanced ? 'mdi:chevron-up' : 'mdi:chevron-down'} width="16" />
				{showAdvanced ? 'Hide room permissions' : 'Customize room permissions'}
			</button>

			{#if showAdvanced}
				<div
					class="mt-2 space-y-2 rounded-xl border p-3 text-xs"
					style="background-color: {themeColor.cover}; border-color: {themeColor.toggle};"
				>
					{#each [
						{ label: 'Allow posts', get: () => allowPosts, set: (v: boolean) => (allowPosts = v) },
						{ label: 'Allow comments', get: () => allowComments, set: (v: boolean) => (allowComments = v) },
						{ label: 'Allow reactions', get: () => allowReactions, set: (v: boolean) => (allowReactions = v) },
						{ label: 'Allow polls', get: () => allowPolls, set: (v: boolean) => (allowPolls = v) },
						{ label: 'Allow private chat', get: () => allowPrivateChat, set: (v: boolean) => (allowPrivateChat = v) },
						{ label: 'Allow file sharing', get: () => allowFileSharing, set: (v: boolean) => (allowFileSharing = v) },
						{ label: 'Allow upvote/downvote', get: () => allowUpvoteDownvote, set: (v: boolean) => (allowUpvoteDownvote = v) }
					] as item (item.label)}
						<label class="flex min-h-[32px] cursor-pointer items-center justify-between gap-2">
							<span>{item.label}</span>
							<input
								type="checkbox"
								checked={item.get()}
								onchange={(e) => item.set(e.currentTarget.checked)}
								class="h-4 w-4 accent-[#513BE2]"
							/>
						</label>
					{/each}
				</div>
			{/if}

			{#if room?.isDefault}
				<p class="mt-3 text-xs" style="color: {themeColor.lightText};">
					This is the default room — you can edit it, but it cannot be deleted.
				</p>
			{/if}

			<div class="mt-5 flex justify-end gap-2">
				<button
					type="button"
					class="min-h-[40px] rounded-xl px-4 py-2 text-sm"
					style="color: {themeColor.lightText};"
					disabled={busy}
					onclick={() => onClose?.()}
				>
					Cancel
				</button>
				<button
					type="button"
					class="flex min-h-[40px] items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-medium disabled:opacity-50"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					disabled={busy || !name.trim()}
					onclick={handleSave}
				>
					{#if busy}
						<Icon icon="mdi:loading" class="animate-spin" width="16" />
					{/if}
					{room ? 'Save Changes' : 'Create Room'}
				</button>
			</div>
		</div>
	</div>
{/if}
