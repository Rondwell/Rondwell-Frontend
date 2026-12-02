<script lang="ts">
	import {
		connectRoomSocket,
		deleteRoomMessage,
		getRoomMessages,
		sendRoomMessage,
		uploadCommunityAttachment,
		type CommunityMessage,
		type CommunitySettings,
		type FeedConnectionStatus,
		type RoomSocketController
	} from '$lib/services/community.services';
	import { authState } from '$lib/stores/auth.store';
	import { toast } from '$lib/stores/toast.store';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';
	import { onDestroy } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import CustomSelect, { type SelectOption } from '../CustomSelect.svelte';
	import CommunityLiveBadge from './CommunityLiveBadge.svelte';

	interface ParticipantOption {
		id: string;
		name: string;
		avatar?: string;
	}

	interface Props {
		roomId: string;
		roomName?: string;
		settings?: CommunitySettings;
		currentUserId?: string;
		isAuthenticated?: boolean;
		canModerate?: boolean;
		participants?: ParticipantOption[];
		themeColor?: Color;
		authRedirectUrl?: string;
		onMuteUser?: (userId: string, name: string) => void;
		onReportMessage?: (messageId: string, preview: string) => void;
	}

	let {
		roomId,
		roomName = '',
		settings = {
			allowPosts: true,
			allowComments: true,
			allowReactions: true,
			allowPolls: false,
			allowPrivateChat: false,
			allowFileSharing: false,
			allowUpvoteDownvote: false
		},
		currentUserId = '',
		isAuthenticated = false,
		canModerate = false,
		participants = [],
		themeColor = DEFAULT_THEME,
		authRedirectUrl = '/auth',
		onMuteUser,
		onReportMessage
	}: Props = $props();

	let messages = $state<CommunityMessage[]>([]);
	let loading = $state(false);
	let loadingMore = $state(false);
	let hasMore = $state(false);
	let nextCursor = $state<string | undefined>(undefined);
	let wsStatus = $state<FeedConnectionStatus>('offline');

	let draft = $state('');
	let sending = $state(false);
	let uploading = $state(false);
	let replyTarget = $state<CommunityMessage | null>(null);
	let privateRecipientId = $state<string>('');
	let typingUsers = $state<Record<string, boolean>>({});
	let fileInput = $state<HTMLInputElement | undefined>(undefined);

	let socketController: RoomSocketController | null = null;
	let socketReady = $state(false);
	let typingTimer: ReturnType<typeof setTimeout> | null = null;

	const dmRecipients = $derived.by(() => {
		const map = new SvelteMap<string, ParticipantOption>();
		for (const p of participants) {
			if (p.id && p.id !== currentUserId) map.set(p.id, p);
		}
		for (const m of messages) {
			if (m.senderId && m.senderId !== currentUserId && !map.has(m.senderId)) {
				map.set(m.senderId, {
					id: m.senderId,
					name: m.senderDisplayName || 'Member',
					avatar: m.senderAvatar
				});
			}
		}
		return Array.from(map.values());
	});

	const dmOptions = $derived<SelectOption[]>([
		{
			value: '',
			label: 'Public room chat',
			icon: 'mdi:forum-outline',
			description: 'Visible to everyone in this room'
		},
		...dmRecipients.map((person) => ({
			value: person.id,
			label: `Private DM: ${person.name}`,
			icon: 'mdi:lock-outline',
			description: 'Private 1-on-1 message'
		}))
	]);

	const visibleMessages = $derived.by(() => {
		if (!settings.allowPrivateChat || !privateRecipientId) {
			return messages;
		}
		return messages.filter(
			(m) =>
				(m.senderId === currentUserId && m.privateChatRecipientId === privateRecipientId) ||
				(m.senderId === privateRecipientId && m.privateChatRecipientId === currentUserId)
		);
	});

	const typingCount = $derived(Object.values(typingUsers).filter(Boolean).length);

	async function loadInitial(targetRoomId: string) {
		if (!targetRoomId || !isAuthenticated) {
			messages = [];
			return;
		}
		loading = true;
		try {
			const res = await getRoomMessages(targetRoomId, { limit: 30, cursor: '' });
			messages = [...res.messages].reverse();
			hasMore = res.hasMore;
			nextCursor = res.nextCursor;
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Could not load room chat');
		} finally {
			loading = false;
		}
	}

	async function loadOlder() {
		if (!roomId || !hasMore || loadingMore) return;
		loadingMore = true;
		try {
			const res = await getRoomMessages(roomId, { limit: 30, cursor: nextCursor });
			const existingIds = new Set(messages.map((m) => m._id));
			const older = [...res.messages].reverse().filter((m) => !existingIds.has(m._id));
			messages = [...older, ...messages];
			hasMore = res.hasMore;
			nextCursor = res.nextCursor;
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Could not load older messages');
		} finally {
			loadingMore = false;
		}
	}

	$effect(() => {
		const targetRoom = roomId;
		const authed = isAuthenticated;
		const token = $authState.token;

		socketController?.close();
		socketController = null;
		socketReady = false;
		replyTarget = null;
		privateRecipientId = '';
		typingUsers = {};

		if (!targetRoom || !authed) {
			wsStatus = 'offline';
			messages = [];
			return;
		}

		loadInitial(targetRoom);

		if (token) {
			socketController = connectRoomSocket(targetRoom, token, {
				onStatusChange: (s) => {
					wsStatus = s;
					socketReady = s === 'live';
				},
				onMessage: (msg) => {
					if (!msg?._id) return;
					if (!messages.some((m) => m._id === msg._id)) {
						messages = [...messages, msg];
					}
				},
				onMessageUpdated: (payload) => {
					messages = messages.map((m) => {
						if (m._id !== payload.messageId) return m;
						return {
							...m,
							upvotes: Array.from({ length: payload.upvotes ?? 0 }, (_, i) => String(i)),
							downvotes: Array.from({ length: payload.downvotes ?? 0 }, (_, i) => String(i))
						};
					});
				},
				onMessageDeleted: ({ messageId }) => {
					messages = messages.filter((m) => m._id !== messageId);
				},
				onTyping: ({ userId, isTyping }) => {
					if (!userId || userId === currentUserId) return;
					typingUsers = { ...typingUsers, [userId]: isTyping };
				},
				onError: (msg) => {
					toast.error(msg);
				}
			});
		}

		return () => {
			socketController?.close();
			socketController = null;
		};
	});

	onDestroy(() => {
		if (typingTimer) clearTimeout(typingTimer);
		socketController?.close();
	});

	function handleTyping() {
		if (!socketController) return;
		socketController.sendTyping(true);
		if (typingTimer) clearTimeout(typingTimer);
		typingTimer = setTimeout(() => {
			socketController?.sendTyping(false);
		}, 1500);
	}

	async function handleSend() {
		const text = draft.trim();
		if (!text || sending || !isAuthenticated) return;
		sending = true;
		try {
			const recipient = settings.allowPrivateChat && privateRecipientId ? privateRecipientId : undefined;
			const created = await sendRoomMessage(roomId, {
				content: text,
				repliesTo: replyTarget?._id,
				privateChatRecipientId: recipient
			});
			if (created?._id && !messages.some((m) => m._id === created._id)) {
				messages = [...messages, created];
			}
			draft = '';
			replyTarget = null;
			socketController?.sendTyping(false);
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to send message');
		} finally {
			sending = false;
		}
	}

	async function handleFileSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		if (file.size > 5 * 1024 * 1024) {
			toast.error('File must be 5MB or smaller.');
			input.value = '';
			return;
		}
		uploading = true;
		try {
			const uploaded = await uploadCommunityAttachment(file);
			const recipient = settings.allowPrivateChat && privateRecipientId ? privateRecipientId : undefined;
			const created = await sendRoomMessage(roomId, {
				content: draft.trim() || uploaded.fileName,
				fileUrl: uploaded.url,
				fileName: uploaded.fileName,
				fileMimeType: uploaded.fileMimeType,
				privateChatRecipientId: recipient
			});
			if (created?._id && !messages.some((m) => m._id === created._id)) {
				messages = [...messages, created];
			}
			draft = '';
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to share file');
		} finally {
			uploading = false;
			input.value = '';
		}
	}

	async function handleDelete(msg: CommunityMessage) {
		try {
			await deleteRoomMessage(msg._id);
			messages = messages.filter((m) => m._id !== msg._id);
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : 'Failed to delete message');
		}
	}

	function formatTime(dateStr: string): string {
		if (!dateStr) return '';
		try {
			return new Date(dateStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
		} catch {
			return '';
		}
	}

	function findRepliedMessage(id?: string): CommunityMessage | undefined {
		if (!id) return undefined;
		return messages.find((m) => m._id === id);
	}
</script>

<div
	class="flex min-w-0 flex-col overflow-hidden rounded-2xl"
	style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
>
	<!-- Chat Header -->
	<div
		class="flex flex-col gap-2.5 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
		style="border-color: {themeColor.toggle};"
	>
		<div class="flex min-w-0 items-center gap-2">
			<Icon icon="mdi:chat-processing-outline" width="18" class="shrink-0" style="color: {themeColor.button};" />
			<span class="truncate text-sm font-semibold" style="color: {themeColor.text};">
				{roomName ? `${roomName} Chat` : 'Room Chat'}
			</span>
			<CommunityLiveBadge status={wsStatus} {themeColor} />
		</div>

		{#if isAuthenticated && settings.allowPrivateChat}
			<div class="flex items-center gap-2 sm:w-56">
				<CustomSelect
					id="dm-recipient"
					size="sm"
					bind:value={privateRecipientId}
					options={dmOptions}
					ariaLabel="Chat channel"
					minWidth={220}
					align="end"
					triggerClass="w-full"
				/>
			</div>
		{/if}
	</div>

	{#if !isAuthenticated}
		<div class="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
			<Icon icon="mdi:lock-outline" width="28" style="color: {themeColor.button};" />
			<p class="text-sm font-medium" style="color: {themeColor.text};">Sign in to join room chat</p>
			<p class="max-w-sm text-xs" style="color: {themeColor.lightText};">
				Live chat and private messages are available to signed-in participants.
			</p>
			<a
				href={authRedirectUrl}
				class="mt-1 inline-flex min-h-[40px] items-center rounded-xl px-5 py-2 text-xs font-semibold no-underline"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
			>
				Sign In
			</a>
		</div>
	{:else}
		<!-- Messages viewport -->
		<div class="max-h-[420px] min-h-[240px] space-y-3 overflow-y-auto p-4">
			{#if hasMore}
				<div class="flex justify-center">
					<button
						type="button"
						disabled={loadingMore}
						onclick={loadOlder}
						class="min-h-[34px] rounded-lg px-3 py-1 text-xs font-medium hover:opacity-80"
						style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					>
						{loadingMore ? 'Loading…' : 'Load earlier messages'}
					</button>
				</div>
			{/if}

			{#if loading}
				<div class="space-y-2.5">
					{#each [1, 2, 3] as n (n)}
						<div
							class="h-14 animate-pulse rounded-xl"
							style="background-color: {themeColor.bg};"
						></div>
					{/each}
				</div>
			{:else if visibleMessages.length === 0}
				<div class="py-10 text-center text-xs" style="color: {themeColor.lightText};">
					{privateRecipientId
						? 'No private messages with this participant yet.'
						: 'No messages yet. Say hello!'}
				</div>
			{:else}
				{#each visibleMessages as msg (msg._id)}
					{@const isMine = msg.senderId === currentUserId}
					{@const parent = findRepliedMessage(msg.repliesTo)}
					<div class="flex w-full {isMine ? 'justify-end' : 'justify-start'}">
						<div
							class="w-fit rounded-2xl p-3 shadow-xs {isMine
								? 'ml-auto max-w-[88%] rounded-br-sm sm:max-w-[78%]'
								: 'mr-auto max-w-[92%] rounded-bl-sm sm:max-w-[80%]'}"
							style="background-color: {isMine ? themeColor.smallCover : themeColor.bg}; border: 1px solid {msg.privateChatRecipientId || isMine
								? themeColor.button
								: themeColor.toggle};"
						>
							{#if parent}
								<div
									class="mb-2 truncate rounded-lg border-l-2 px-2.5 py-1 text-[11px]"
									style="background-color: {themeColor.cover}; border-color: {themeColor.button}; color: {themeColor.lightText};"
								>
									Replying to <span class="font-semibold">{parent.senderDisplayName}</span>:
									{parent.content}
								</div>
							{/if}

							<div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
								<div class="min-w-0 flex-1">
									<div class="flex flex-wrap items-center gap-1.5">
										<span
											class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
											style="background-color: {isMine ? themeColor.button : themeColor.smallCover}; color: {isMine ? themeColor.buttonText : themeColor.button};"
										>
											{(msg.senderDisplayName || 'A').charAt(0).toUpperCase()}
										</span>
										<span class="text-xs font-semibold" style="color: {themeColor.text};">
											{isMine ? 'You' : msg.senderDisplayName || 'Attendee'}
										</span>
										{#if msg.privateChatRecipientId}
											<span
												class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
												style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
											>
												Private DM
											</span>
										{/if}
										<span class="text-[11px]" style="color: {themeColor.lightText};">
											{formatTime(msg.createdAt)}
										</span>
									</div>

									{#if msg.content}
										<p class="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed" style="color: {themeColor.text};">
											{msg.content}
										</p>
									{/if}

									{#if msg.fileUrl}
										<a
											href={msg.fileUrl}
											target="_blank"
											rel="noopener noreferrer"
											class="mt-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium"
											style="background-color: {themeColor.cover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
										>
											<Icon icon="mdi:paperclip" width="14" />
											<span class="max-w-[200px] truncate">{msg.fileName || 'Attachment'}</span>
										</a>
									{/if}
								</div>

								<div class="flex flex-shrink-0 items-center gap-1 border-t pt-1.5 sm:border-0 sm:pt-0" style="border-color: {themeColor.toggle};">
									{#if settings.allowUpvoteDownvote && !isMine && socketReady}
										<button
											type="button"
											aria-label="Upvote message"
											onclick={() => socketController?.upvoteMessage(msg._id)}
											class="flex min-h-[32px] items-center gap-0.5 rounded-lg px-1.5 text-[11px] hover:bg-black/5"
											style="color: {themeColor.lightText};"
										>
											<Icon icon="mdi:arrow-up" width="14" />
											{msg.upvotes?.length ?? 0}
										</button>
									{/if}
									<button
										type="button"
										aria-label="Reply to message"
										onclick={() => (replyTarget = msg)}
										class="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg hover:bg-black/5"
										style="color: {themeColor.lightText};"
									>
										<Icon icon="mdi:reply" width="15" />
									</button>
									{#if !isMine && onReportMessage}
										<button
											type="button"
											aria-label="Report message"
											onclick={() => onReportMessage?.(msg._id, msg.content || 'message')}
											class="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg hover:bg-black/5"
											style="color: {themeColor.lightText};"
										>
											<Icon icon="mdi:flag-outline" width="14" />
										</button>
									{/if}
									{#if canModerate && !isMine && onMuteUser}
										<button
											type="button"
											aria-label="Mute sender"
											onclick={() => onMuteUser?.(msg.senderId, msg.senderDisplayName)}
											class="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-amber-600 hover:bg-amber-50"
										>
											<Icon icon="mdi:volume-off" width="14" />
										</button>
									{/if}
									{#if isMine || canModerate}
										<button
											type="button"
											aria-label="Delete message"
											onclick={() => handleDelete(msg)}
											class="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-red-500 hover:bg-red-50"
										>
											<Icon icon="mdi:trash-can-outline" width="14" />
										</button>
									{/if}
								</div>
							</div>
						</div>
					</div>
				{/each}
			{/if}
		</div>

		{#if typingCount > 0}
			<p class="px-4 pb-1 text-[11px] italic" style="color: {themeColor.lightText};">
				Someone is typing…
			</p>
		{/if}

		<!-- Reply banner -->
		{#if replyTarget}
			<div
				class="flex items-center justify-between gap-2 border-t px-4 py-2 text-xs"
				style="background-color: {themeColor.smallCover}; border-color: {themeColor.toggle}; color: {themeColor.text};"
			>
				<span class="truncate">
					Replying to <strong>{replyTarget.senderDisplayName}</strong>: {replyTarget.content}
				</span>
				<button
					type="button"
					aria-label="Cancel reply"
					onclick={() => (replyTarget = null)}
					class="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-full"
				>
					<Icon icon="mdi:close" width="14" />
				</button>
			</div>
		{/if}

		<!-- Composer -->
		<div
			class="flex items-center gap-2 border-t p-3"
			style="border-color: {themeColor.toggle};"
		>
			{#if settings.allowFileSharing}
				<button
					type="button"
					aria-label="Attach file"
					disabled={uploading}
					onclick={() => fileInput?.click()}
					class="flex min-h-[40px] min-w-[40px] flex-shrink-0 items-center justify-center rounded-xl border transition-opacity hover:opacity-80 disabled:opacity-50"
					style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
				>
					{#if uploading}
						<Icon icon="mdi:loading" class="animate-spin" width="18" />
					{:else}
						<Icon icon="mdi:paperclip" width="18" />
					{/if}
				</button>
				<input type="file" class="hidden" bind:this={fileInput} onchange={handleFileSelect} />
			{/if}

			<input
				bind:value={draft}
				oninput={handleTyping}
				onkeydown={(e) => e.key === 'Enter' && !e.shiftKey && handleSend()}
				placeholder={privateRecipientId ? 'Send a private message…' : 'Message this room…'}
				class="min-h-[42px] min-w-0 flex-1 rounded-xl border px-3.5 py-2 text-sm outline-none"
				style="background-color: {themeColor.bg}; border-color: {themeColor.toggle}; color: {themeColor.text};"
			/>

			<button
				type="button"
				disabled={sending || !draft.trim()}
				onclick={handleSend}
				class="flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
				style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
			>
				{#if sending}
					<Icon icon="mdi:loading" class="animate-spin" width="15" />
				{:else}
					<Icon icon="mdi:send" width="15" />
				{/if}
				<span class="hidden sm:inline">Send</span>
			</button>
		</div>
	{/if}
</div>
