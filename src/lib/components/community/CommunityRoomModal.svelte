<script lang="ts">
	import type {
		CommunityRoom,
		CommunityRoomType,
		CommunitySettings
	} from '$lib/services/community.services';
	import { modal } from '$lib/actions/modal';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import { portal } from '$lib/utils/portal';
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

	const quickEmojis = ['💬', '📢', '💡', '🎉', '🤝', '❓', '🎨', '🚀'];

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

	function close() {
		if (busy) return;
		onClose?.();
	}
</script>

{#if open}
	<div
		use:portal
		use:modal={{ onClose: close, closeOnEscape: !busy, disabled: busy, initialFocus: '#room-modal-name' }}
		class="fixed inset-0 z-[900] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="room-modal-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Close"
			disabled={busy}
			onclick={close}
		></button>
		<div
			class="relative z-10 flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] shadow-2xl sm:rounded-[26px]"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mx-auto mt-2.5 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<div class="flex items-center justify-between border-b px-5 py-4" style="border-color: {themeColor.toggle};">
				<h2 id="room-modal-title" class="text-base font-semibold" style="color: {themeColor.text};">
					{room ? 'Edit Room' : 'New Room'}
				</h2>
				<button
					type="button"
					class="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full"
					style="background-color: {themeColor.smallCover}; color: {themeColor.lightText};"
					aria-label="Close"
					disabled={busy}
					onclick={close}
				>
					<Icon icon="mdi:close" width="18" />
				</button>
			</div>

			<div class="flex-1 overflow-y-auto p-5">
				<div class="mb-2 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
					{#each quickEmojis as qe}
						<button
							type="button"
							aria-label="Use {qe} as room emoji"
							aria-pressed={emoji === qe}
							onclick={() => (emoji = qe)}
							class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-base transition {emoji === qe
								? 'scale-105'
								: 'opacity-70 hover:opacity-100'}"
							style="background-color: {emoji === qe ? themeColor.smallCover : themeColor.cover}; border-color: {emoji === qe
								? themeColor.button
								: themeColor.toggle};"
						>
							{qe}
						</button>
					{/each}
				</div>

				<div class="flex items-center gap-2">
					<input
						bind:value={emoji}
						maxlength="2"
						aria-label="Room emoji"
						class="min-h-[42px] w-14 shrink-0 rounded-xl border px-3 py-2 text-center text-lg outline-none"
						style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					/>
					<input
						id="room-modal-name"
						bind:value={name}
						placeholder="Room name"
						aria-label="Room name"
						maxlength="60"
						class="min-h-[42px] min-w-0 flex-1 rounded-xl border px-4 py-2.5 text-sm outline-none"
						style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
					/>
				</div>

				<textarea
					bind:value={description}
					placeholder="What's this room about? (optional)"
					aria-label="Room description"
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
					<p class="mt-1.5 text-[11px]" style="color: {themeColor.lightText};">
						{visibility === 'PRIVATE'
							? 'Only confirmed members/attendees and organizers can view or join.'
							: 'Visible to everyone who can access this community.'}
					</p>
				</div>

				<button
					type="button"
					onclick={() => (showAdvanced = !showAdvanced)}
					class="mt-4 flex min-h-[36px] items-center gap-1.5 text-xs font-semibold"
					style="color: {themeColor.button};"
				>
					<Icon icon={showAdvanced ? 'mdi:chevron-up' : 'mdi:chevron-down'} width="16" />
					{showAdvanced ? 'Hide room permissions' : 'Customize room permissions'}
				</button>

				{#if showAdvanced}
					<div
						class="mt-2 divide-y rounded-xl border px-3 py-1 text-xs"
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
							{@const checked = item.get()}
							<div class="flex min-h-[42px] items-center justify-between gap-3 py-2" style="border-color: {themeColor.toggle};">
								<span>{item.label}</span>
								<button
									type="button"
									role="switch"
									aria-checked={checked}
									aria-label={item.label}
									onclick={() => item.set(!checked)}
									class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200"
									style="background-color: {checked ? themeColor.button : themeColor.toggle};"
								>
									<span
										class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 {checked
											? 'translate-x-4'
											: ''}"
									></span>
								</button>
							</div>
						{/each}
					</div>
				{/if}

				{#if room?.isDefault}
					<p class="mt-3 text-xs" style="color: {themeColor.lightText};">
						This is the default room — you can edit it, but it cannot be deleted.
					</p>
				{/if}
			</div>

			<div
				class="grid grid-cols-2 gap-2 border-t px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex sm:items-center sm:justify-end"
				style="border-color: {themeColor.toggle};"
			>
				<button
					type="button"
					class="min-h-[42px] rounded-xl px-4 py-2 text-sm font-medium"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					disabled={busy}
					onclick={() => onClose?.()}
				>
					Cancel
				</button>
				<button
					type="button"
					class="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold disabled:opacity-50"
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
