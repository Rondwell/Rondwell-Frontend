<script lang="ts">
	import { page } from '$app/stores';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import { CommunityRoomModal, ConfirmModal } from '$lib/components/community';
	import {
		appointRoomModerator,
		createCommunityRoom,
		deleteCommunityRoom,
		getCollectionOverview,
		muteRoomUser,
		setContextCommunityEnabled,
		updateCommunityRoom,
		type CommunityRoom,
		type CommunitySettings
	} from '$lib/services/community.services';
	import { getCollectionSubscribers } from '$lib/services/collection.services';
	import { getCollectionAdmins } from '$lib/services/collectionAdmin.services';
	import { enableCollectionCommunity, updateCommunitySettings } from '$lib/services/event.services';
	import { toast } from '$lib/stores/toast.store';
	import Icon from '@iconify/svelte';
	import { getContext, onMount } from 'svelte';
	import type { Writable } from 'svelte/store';

	export let collectionTitle = '';
	export let collectionSlug = '';

	const collectionCtx = getContext<Writable<any> | undefined>('collection');

	$: collectionId = $page.params.id ?? '';
	$: resolvedTitle = collectionTitle || $collectionCtx?.name || 'Collection';
	$: resolvedSlug = collectionSlug || $collectionCtx?.slug || '';

	let community: any = null;
	let rooms: CommunityRoom[] = [];
	let overviewStats = { activeUsers: 0, totalPosts: 0, chatRooms: 0 };
	let loading = true;
	let showBanner = true;
	let saving = false;
	let toggling = false;

	// Create / edit room modal
	let showAddRoomModal = false;
	let creatingRoom = false;
	let editingRoom: CommunityRoom | null = null;

	// Confirm modal state
	let confirmOpen = false;
	let confirmTitle = '';
	let confirmMessage = '';
	let confirmLabel = 'Confirm';
	let confirmDanger = true;
	let confirmBusy = false;
	let pendingConfirmAction: (() => Promise<void>) | null = null;

	// Moderation modal / panel state
	let moderatingRoom: CommunityRoom | null = null;
	let memberCandidates: Array<{ userId: string; label: string }> = [];
	let selectedCandidateId = '';
	let manualModeratorId = '';
	let modBusy = false;
	let muteTargetUserId = '';
	let muteDurationSec = 3600;

	// Community settings
	let communityEnabled = false;
	let allowPosts = true;
	let allowComments = true;
	let allowReactions = true;
	let allowPolls = false;
	let allowPrivateChat = false;
	let allowFileSharing = false;
	let allowUpvoteDownvote = false;
	let profanityFilterEnabled = false;
	let profanityKeywords = '';
	let searchQuery = '';

	async function loadData() {
		if (!collectionId) return;
		loading = true;
		try {
			const overview = await getCollectionOverview(collectionId);
			community = overview.community;
			rooms = overview.rooms;
			overviewStats = overview.stats;
			communityEnabled = overview.enabled;
			if (community) {
				const s = community.settings || {};
				allowPosts = s.allowPosts ?? true;
				allowComments = s.allowComments ?? true;
				allowReactions = s.allowReactions ?? true;
				allowPolls = s.allowPolls ?? false;
				allowPrivateChat = s.allowPrivateChat ?? false;
				allowFileSharing = s.allowFileSharing ?? false;
				allowUpvoteDownvote = s.allowUpvoteDownvote ?? false;
				profanityFilterEnabled = s.profanityFilterEnabled ?? false;
				profanityKeywords = Array.isArray(s.profanityKeywords)
					? s.profanityKeywords.join(', ')
					: (s.profanityKeywords ?? '');
			}
		} catch (e: any) {
			toast.error(e?.message || 'Failed to load collection community');
		} finally {
			loading = false;
		}
	}

	async function loadCandidates() {
		if (!collectionId) return;
		try {
			const [adminsRes, subsRes] = await Promise.all([
				getCollectionAdmins(collectionId).catch(() => []),
				getCollectionSubscribers(collectionId, { limit: 100 }).catch(() => ({ subscribers: [] }))
			]);
			const map = new Map<string, { userId: string; label: string }>();
			const admins = Array.isArray(adminsRes) ? adminsRes : (adminsRes as any)?.admins ?? [];
			for (const a of admins) {
				const uid = a.userId || a.user?._id || a.user?.id;
				if (uid) {
					map.set(String(uid), {
						userId: String(uid),
						label: `${a.displayName || a.name || a.email || uid} (Admin)`
					});
				}
			}
			const subs = Array.isArray(subsRes) ? subsRes : subsRes?.subscribers ?? [];
			for (const sub of subs) {
				const uid = sub.userId;
				if (uid && !map.has(String(uid))) {
					const name =
						[sub.firstName, sub.lastName].filter(Boolean).join(' ') || sub.email || uid;
					map.set(String(uid), { userId: String(uid), label: name });
				}
			}
			memberCandidates = Array.from(map.values());
		} catch {
			memberCandidates = [];
		}
	}

	onMount(() => {
		loadData();
		loadCandidates();
	});

	async function toggleCommunity() {
		if (toggling) return;
		const previous = communityEnabled;
		const next = !previous;
		communityEnabled = next;
		toggling = true;
		loading = true;
		try {
			if (next) {
				await enableCollectionCommunity(collectionId).catch(() => null);
				await setContextCommunityEnabled('COLLECTION', collectionId, true);
				toast.success('Collection community deployed & enabled');
			} else {
				await setContextCommunityEnabled('COLLECTION', collectionId, false);
				toast.success('Collection community disabled');
			}
			collectionCtx?.update((c: any) => (c ? { ...c, communityEnabled: next } : c));
			await loadData();
		} catch (e: any) {
			communityEnabled = previous;
			toast.error(e?.message || 'Failed to update collection community state');
			loading = false;
		} finally {
			toggling = false;
		}
	}

	function parseKeywords(input: string): string[] {
		return input
			.split(',')
			.map((w) => w.trim())
			.filter(Boolean);
	}

	async function saveSettings() {
		const communityId = community?._id || community?.id;
		if (!communityId) {
			toast.warning('Enable the collection community first to configure settings.');
			return;
		}
		saving = true;
		try {
			await updateCommunitySettings(communityId, {
				allowPosts,
				allowComments,
				allowReactions,
				allowPolls,
				allowPrivateChat,
				allowFileSharing,
				allowUpvoteDownvote,
				profanityFilterEnabled,
				profanityKeywords: parseKeywords(profanityKeywords)
			});
			toast.success('Collection community settings saved');
			await loadData();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to save settings');
		} finally {
			saving = false;
		}
	}

	async function handleSaveRoom(payload: {
		name: string;
		description?: string;
		emoji?: string;
		visibility: 'PUBLIC' | 'PRIVATE';
		settings?: Partial<CommunitySettings>;
	}) {
		creatingRoom = true;
		try {
			if (editingRoom) {
				await updateCommunityRoom(editingRoom._id, payload);
				toast.success('Room updated');
			} else {
				await createCommunityRoom(collectionId, payload, 'COLLECTION');
				toast.success('Room created');
			}
			closeRoomModal();
			await loadData();
		} catch (e: any) {
			toast.error(e?.message || 'Failed to save room');
		} finally {
			creatingRoom = false;
		}
	}

	function openAddRoom() {
		editingRoom = null;
		showAddRoomModal = true;
	}

	function startEditRoom(room: CommunityRoom) {
		editingRoom = room;
		showAddRoomModal = true;
	}

	function closeRoomModal() {
		showAddRoomModal = false;
		editingRoom = null;
	}

	function promptDeleteRoom(room: CommunityRoom) {
		if (room.isDefault) {
			toast.warning('The default room cannot be deleted.');
			return;
		}
		confirmTitle = 'Delete Room';
		confirmMessage = `Delete "${room.name}"? All its posts and messages will be removed.`;
		confirmLabel = 'Delete Room';
		confirmDanger = true;
		pendingConfirmAction = async () => {
			await deleteCommunityRoom(room._id);
			toast.success(`Deleted "${room.name}"`);
			await loadData();
		};
		confirmOpen = true;
	}

	async function handleConfirmAction() {
		if (!pendingConfirmAction) return;
		confirmBusy = true;
		try {
			await pendingConfirmAction();
			confirmOpen = false;
			pendingConfirmAction = null;
		} catch (e: any) {
			toast.error(e?.message || 'Action failed');
		} finally {
			confirmBusy = false;
		}
	}

	async function handleAddModerator() {
		if (!moderatingRoom) return;
		const uid = (selectedCandidateId || manualModeratorId).trim();
		if (!uid) {
			toast.warning('Select a subscriber/admin or enter a user ID.');
			return;
		}
		modBusy = true;
		try {
			const res = await appointRoomModerator(moderatingRoom._id, uid, 'ADD');
			const nextIds = res.moderatorIds ?? [...(moderatingRoom.settings?.moderatorIds ?? []), uid];
			moderatingRoom = {
				...moderatingRoom,
				settings: { ...(moderatingRoom.settings ?? ({} as CommunitySettings)), moderatorIds: nextIds }
			};
			rooms = rooms.map((r) => (r._id === moderatingRoom?._id ? moderatingRoom : r));
			selectedCandidateId = '';
			manualModeratorId = '';
			toast.success('Moderator assigned');
		} catch (e: any) {
			toast.error(e?.message || 'Failed to assign moderator');
		} finally {
			modBusy = false;
		}
	}

	async function handleRemoveModerator(uid: string) {
		if (!moderatingRoom) return;
		modBusy = true;
		try {
			const res = await appointRoomModerator(moderatingRoom._id, uid, 'REMOVE');
			const nextIds =
				res.moderatorIds ??
				(moderatingRoom.settings?.moderatorIds ?? []).filter((id) => id !== uid);
			moderatingRoom = {
				...moderatingRoom,
				settings: { ...(moderatingRoom.settings ?? ({} as CommunitySettings)), moderatorIds: nextIds }
			};
			rooms = rooms.map((r) => (r._id === moderatingRoom?._id ? moderatingRoom : r));
			toast.success('Moderator removed');
		} catch (e: any) {
			toast.error(e?.message || 'Failed to remove moderator');
		} finally {
			modBusy = false;
		}
	}

	async function handleMuteUser() {
		if (!moderatingRoom) return;
		const uid = muteTargetUserId.trim();
		if (!uid) {
			toast.warning('Select or enter a user ID to mute.');
			return;
		}
		modBusy = true;
		try {
			await muteRoomUser(moderatingRoom._id, uid, muteDurationSec);
			toast.success(muteDurationSec === 0 ? 'User unmuted' : 'User muted');
			muteTargetUserId = '';
		} catch (e: any) {
			toast.error(e?.message || 'Failed to update mute status');
		} finally {
			modBusy = false;
		}
	}

	function resolveMemberName(uid: string): string {
		return memberCandidates.find((c) => c.userId === uid)?.label || uid;
	}

	function viewLiveCommunity() {
		const slugOrId = resolvedSlug || collectionId;
		window.open(`/c/${slugOrId}?tab=community`, '_blank');
	}

	$: filteredRooms = rooms.filter(
		(r) => !searchQuery || r.name.toLowerCase().includes(searchQuery.toLowerCase())
	);

	$: candidateOptions = [
		{ value: '', label: 'Choose admin or subscriber…', icon: 'mdi:account-search-outline' },
		...memberCandidates.map((cand) => ({
			value: cand.userId,
			label: cand.label,
			icon: cand.label.includes('(Admin)') ? 'mdi:shield-account-outline' : 'mdi:account-outline'
		}))
	] satisfies SelectOption[];

	const muteDurationOptions: SelectOption[] = [
		{ value: 900, label: '15 mins', icon: 'mdi:clock-fast', description: 'Short cool-down' },
		{ value: 3600, label: '1 hour', icon: 'mdi:clock-outline', description: 'Standard 1h timeout' },
		{ value: 86400, label: '24 hours', icon: 'mdi:calendar-today-outline', description: 'Full-day mute' },
		{ value: 0, label: 'Unmute', icon: 'mdi:volume-high', description: 'Restore chat privileges' }
	];
</script>

<div class="w-full min-w-0">
	<!-- Live View Banner -->
	{#if showBanner && communityEnabled}
		<div class="mb-4 rounded-2xl border border-gray-200 bg-white/90 p-4 shadow-sm">
			<div class="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
				<div class="flex min-w-0 items-center gap-3">
					<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
						<Icon icon="mdi:forum-outline" width="20" />
					</span>
					<div class="min-w-0">
						<p class="text-sm font-semibold text-gray-900">Collection Community is Live</p>
						<p class="text-xs text-gray-500">
							All subscribers and event attendees across this collection stay connected year-round, even after events end.
						</p>
					</div>
				</div>
				<div class="flex w-full items-center gap-2 md:w-fit md:shrink-0">
					<button
						type="button"
						on:click={viewLiveCommunity}
						class="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-gray-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-gray-800 md:w-fit md:flex-initial md:text-sm"
					>
						<Icon icon="mdi:open-in-new" width="15" />
						View Live Collection Community
					</button>
					<button
						type="button"
						aria-label="Dismiss banner"
						on:click={() => (showBanner = false)}
						class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600"
					>
						<Icon icon="mdi:close" class="h-4 w-4" />
					</button>
				</div>
			</div>
		</div>
	{/if}

	<!-- Header -->
	<div class="my-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
		<div class="min-w-0">
			<h2 class="text-xl font-semibold text-gray-900">
				Collection Community — {resolvedTitle}
			</h2>
			<p class="text-sm text-gray-500">
				Deploy an evergreen community space for all subscribers and attendees across your collection's events.
			</p>
		</div>
		<div class="flex w-full items-center justify-between gap-3 rounded-xl bg-[#EBECED] px-3.5 py-2.5 text-sm text-[#5D646F] lg:w-fit lg:shrink-0">
			<span class="font-medium">Collection Community Forum</span>
			<button
				type="button"
				aria-label="Toggle collection community"
				aria-pressed={communityEnabled}
				disabled={toggling}
				on:click={toggleCommunity}
				class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300 disabled:opacity-60"
				class:bg-gray-300={!communityEnabled}
				class:bg-gray-900={communityEnabled}
			>
				<span
					class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
					class:translate-x-4={communityEnabled}
				></span>
			</button>
		</div>
	</div>

	{#if loading}
		<div class="space-y-4 py-4">
			{#each [1, 2, 3] as _}
				<div class="h-16 animate-pulse rounded-xl bg-gray-100"></div>
			{/each}
		</div>
	{:else if !communityEnabled}
		<div class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white/60 px-6 py-14 text-center">
			<div class="mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
				<Icon icon="mdi:account-group-outline" width="34" />
			</div>
			<h3 class="text-lg font-semibold text-gray-900">Collection Community is Disabled</h3>
			<p class="mt-1 max-w-md text-sm text-gray-500">
				Activate a persistent community hub on your collection page where subscribers and attendees from every event in this collection can interact even after individual events end.
			</p>
			<button
				type="button"
				disabled={toggling}
				on:click={toggleCommunity}
				class="mt-5 inline-flex items-center gap-2 rounded-xl bg-gray-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-60"
			>
				<Icon icon="mdi:rocket-launch-outline" width="18" />
				Deploy Collection Community
			</button>
		</div>
	{:else}
		<!-- Stats Cards -->
		<div class="mb-6 grid w-full grid-cols-1 gap-3 sm:grid-cols-3">
			<div class="flex items-center gap-3 rounded-2xl bg-[#FDFDFD] p-3.5 text-sm font-medium shadow-sm">
				<div class="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-[#DBF4DA]">
					<Icon icon="mdi:account-group" class="text-2xl text-[#3CBD2C]" />
				</div>
				<div class="min-w-0">
					<p class="text-base font-bold text-gray-900">{overviewStats.activeUsers}</p>
					<p class="text-xs text-[#8E9297]">Active Participants</p>
				</div>
			</div>
			<div class="flex items-center gap-3 rounded-2xl bg-[#FDFDFD] p-3.5 text-sm font-medium shadow-sm">
				<div class="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-[#F8E8E0]">
					<Icon icon="mdi:message-text" class="text-2xl text-[#F87937]" />
				</div>
				<div class="min-w-0">
					<p class="text-base font-bold text-gray-900">{overviewStats.totalPosts}</p>
					<p class="text-xs text-[#8E9297]">Total Posts</p>
				</div>
			</div>
			<div class="flex items-center gap-3 rounded-2xl bg-[#FDFDFD] p-3.5 text-sm font-medium shadow-sm">
				<div class="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-[#E4E0FF]">
					<Icon icon="mdi:chat-processing-outline" class="text-2xl text-[#7762F6]" />
				</div>
				<div class="min-w-0">
					<p class="text-base font-bold text-gray-900">{overviewStats.chatRooms}</p>
					<p class="text-xs text-[#8E9297]">Active Rooms</p>
				</div>
			</div>
		</div>

		<!-- Community Settings -->
		<div class="mt-6">
			<h3 class="text-lg font-semibold">Community Permissions &amp; Capabilities</h3>
			<div class="mt-3 space-y-4 rounded-2xl bg-white p-4 shadow-sm md:p-6">
				<p class="text-xs text-gray-500">
					Changes apply to the collection community tab on <code class="rounded bg-gray-100 px-1.5 py-0.5">/c/{resolvedSlug || collectionId}</code> in real time.
				</p>
				<div class="rounded-xl border border-gray-200 p-4">
					{#each [
						{ label: 'Allow Subscribers & Attendees to Create Posts', value: allowPosts, toggle: () => (allowPosts = !allowPosts), aria: 'Toggle posts' },
						{ label: 'Allow Comments on Posts', value: allowComments, toggle: () => (allowComments = !allowComments), aria: 'Toggle comments' },
						{ label: 'Allow Reactions (Likes) on Posts', value: allowReactions, toggle: () => (allowReactions = !allowReactions), aria: 'Toggle reactions' },
						{ label: 'Allow Polls', value: allowPolls, toggle: () => (allowPolls = !allowPolls), aria: 'Toggle polls' },
						{ label: 'Allow Private 1-on-1 Chats', value: allowPrivateChat, toggle: () => (allowPrivateChat = !allowPrivateChat), aria: 'Toggle private chat' },
						{ label: 'Allow File Sharing', value: allowFileSharing, toggle: () => (allowFileSharing = !allowFileSharing), aria: 'Toggle file sharing' },
						{ label: 'Enable Upvote / Downvote on Posts', value: allowUpvoteDownvote, toggle: () => (allowUpvoteDownvote = !allowUpvoteDownvote), aria: 'Toggle upvote' }
					] as item, idx}
						<div class="flex items-center justify-between gap-3 py-3 {idx < 6 ? 'border-b border-gray-100' : ''}">
							<span class="min-w-0 text-sm text-gray-800">{item.label}</span>
							<button
								type="button"
								aria-label={item.aria}
								on:click={item.toggle}
								class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
								class:bg-gray-200={!item.value}
								class:bg-gray-900={item.value}
							>
								<span
									class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
									class:translate-x-4={item.value}
								></span>
							</button>
						</div>
					{/each}
				</div>

				<!-- Profanity Filter -->
				<div>
					<div class="flex items-center justify-between gap-3">
						<p class="flex items-center gap-1 text-sm font-medium">
							Enable Profanity Filter
						</p>
						<button
							type="button"
							aria-label="Toggle profanity filter"
							on:click={() => (profanityFilterEnabled = !profanityFilterEnabled)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!profanityFilterEnabled}
							class:bg-gray-900={profanityFilterEnabled}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={profanityFilterEnabled}
							></span>
						</button>
					</div>
					<textarea
						bind:value={profanityKeywords}
						disabled={!profanityFilterEnabled}
						class="mt-2 h-20 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:border-gray-400 focus:outline-none disabled:bg-gray-50 disabled:opacity-60"
						placeholder="Comma-separated blocked words"
					></textarea>
				</div>

				<button
					type="button"
					on:click={saveSettings}
					disabled={saving}
					class="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-gray-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50 sm:w-auto"
				>
					<Icon icon="mdi:content-save-check-outline" class="text-lg" />
					{saving ? 'Saving...' : 'Save Collection Community Settings'}
				</button>
			</div>
		</div>

		<!-- Rooms -->
		<div class="mt-8">
			<h3 class="mb-3 text-lg font-semibold">Collection Community Rooms</h3>
			<div class="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
				<div class="relative w-full max-w-xl">
					<input
						type="text"
						bind:value={searchQuery}
						placeholder="Search room name"
						class="h-[43px] w-full rounded-lg border border-gray-200 bg-white py-2 pr-4 pl-10 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none"
					/>
					<Icon icon="mdi:magnify" class="absolute top-3 left-3 text-gray-400" width="20" />
				</div>
				<button
					type="button"
					on:click={openAddRoom}
					class="flex items-center justify-center gap-2 rounded-lg bg-black px-4 py-2.5 text-sm font-medium text-white hover:bg-gray-800 sm:w-fit"
				>
					<Icon icon="mdi:plus" class="text-lg" /> Add Collection Room
				</button>
			</div>

			{#if filteredRooms.length > 0}
				<div class="overflow-visible rounded-xl bg-white shadow-sm">
					{#each filteredRooms as room (room._id)}
						<div class="flex flex-col justify-between gap-3 border-b px-4 py-3 last:border-none md:flex-row md:items-center">
							<div class="flex min-w-0 w-full flex-col justify-between gap-2 md:w-[68%] md:flex-row md:items-center">
								<div class="flex min-w-0 items-center gap-3">
									<span class="flex h-7 w-7 shrink-0 items-center justify-center text-lg">{room.emoji || '💬'}</span>
									<div class="flex min-w-0 flex-wrap items-center gap-2">
										<span class="truncate font-medium text-gray-900">{room.name}</span>
										{#if room.isDefault}
											<span class="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">Default</span>
										{/if}
										{#if room.visibility === 'PRIVATE'}
											<span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
												<Icon icon="mdi:lock-outline" width="11" /> Subscribers Only
											</span>
										{:else}
											<span class="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">Public</span>
										{/if}
									</div>
								</div>
								<div class="min-w-0 truncate text-sm text-gray-500">{room.description || 'No description'}</div>
							</div>
							<div class="flex flex-wrap items-center gap-2 md:shrink-0">
								<span class="mr-1 flex items-center gap-1 text-xs text-gray-400">
									<Icon icon="mdi:message-text-outline" width="14" />
									{room.postCount ?? 0}
								</span>
								<button
									type="button"
									on:click={() => (moderatingRoom = moderatingRoom?._id === room._id ? null : room)}
									class="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50"
								>
									<Icon icon="mdi:shield-account-outline" width="15" />
									Moderators
								</button>
								<button
									type="button"
									on:click={() => startEditRoom(room)}
									class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800"
									aria-label="Edit room"
								>
									<Icon icon="mdi:pencil-outline" class="text-lg" />
								</button>
								{#if !room.isDefault}
									<button
										type="button"
										on:click={() => promptDeleteRoom(room)}
										class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-500"
										aria-label="Delete room"
									>
										<Icon icon="mdi:trash-can-outline" class="text-lg" />
									</button>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<div class="flex h-36 flex-col items-center justify-center rounded-xl bg-white text-center">
					<Icon icon="mdi:chat-outline" class="mb-2 text-4xl text-gray-300" />
					<p class="text-sm text-gray-400">No rooms match your search.</p>
				</div>
			{/if}

			{#if moderatingRoom}
				<div class="mt-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
					<div class="mb-4 flex items-center justify-between">
						<div>
							<h4 class="text-sm font-semibold text-gray-900">
								Moderation for {moderatingRoom.emoji || '💬'} {moderatingRoom.name}
							</h4>
							<p class="text-xs text-gray-500">Assign moderators or mute disruptive participants.</p>
						</div>
						<button
							type="button"
							on:click={() => (moderatingRoom = null)}
							class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full bg-gray-100 text-gray-500"
							aria-label="Close moderation panel"
						>
							<Icon icon="mdi:close" width="16" />
						</button>
					</div>

					<div class="grid grid-cols-1 gap-6 md:grid-cols-2">
						<div>
							<p class="mb-2 text-xs font-semibold text-gray-700">Room Moderators</p>
							{#if (moderatingRoom.settings?.moderatorIds ?? []).length > 0}
								<div class="mb-3 flex flex-wrap gap-2">
									{#each moderatingRoom.settings?.moderatorIds ?? [] as modId}
										<span class="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
											{resolveMemberName(modId)}
											<button
												type="button"
												disabled={modBusy}
												on:click={() => handleRemoveModerator(modId)}
												aria-label="Remove moderator"
												class="hover:text-red-600"
											>
												<Icon icon="mdi:close" width="13" />
											</button>
										</span>
									{/each}
								</div>
							{:else}
								<p class="mb-3 text-xs text-gray-400">No extra moderators assigned yet.</p>
							{/if}

							<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
								{#if memberCandidates.length > 0}
									<div class="min-w-0 flex-1">
										<CustomSelect
											size="sm"
											bind:value={selectedCandidateId}
											options={candidateOptions}
											placeholder="Choose admin or subscriber…"
											ariaLabel="Choose moderator candidate"
											minWidth={220}
										/>
									</div>
								{:else}
									<input
										bind:value={manualModeratorId}
										placeholder="Enter user ID"
										class="min-h-[38px] min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-800 outline-none focus:border-[#513BE2]"
									/>
								{/if}
								<button
									type="button"
									disabled={modBusy}
									on:click={handleAddModerator}
									class="min-h-[38px] w-full shrink-0 rounded-xl bg-gray-900 px-4 py-2 text-xs font-medium text-white disabled:opacity-50 sm:w-auto"
								>
									Assign
								</button>
							</div>
						</div>

						<div>
							<p class="mb-2 text-xs font-semibold text-gray-700">Mute / Unmute User</p>
							<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
								{#if memberCandidates.length > 0}
									<div class="min-w-0 flex-1">
										<CustomSelect
											size="sm"
											bind:value={muteTargetUserId}
											options={candidateOptions}
											placeholder="Select subscriber…"
											ariaLabel="Select user to mute"
											minWidth={220}
										/>
									</div>
								{:else}
									<input
										bind:value={muteTargetUserId}
										placeholder="Enter user ID"
										class="min-h-[38px] min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-800 outline-none focus:border-[#513BE2]"
									/>
								{/if}
								<div class="w-full sm:w-32">
									<CustomSelect
										size="sm"
										bind:value={muteDurationSec}
										options={muteDurationOptions}
										ariaLabel="Mute duration"
										minWidth={180}
										align="end"
									/>
								</div>
								<button
									type="button"
									disabled={modBusy}
									on:click={handleMuteUser}
									class="min-h-[38px] w-full shrink-0 rounded-xl bg-amber-600 px-4 py-2 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50 sm:w-auto"
								>
									Apply
								</button>
							</div>
						</div>
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>

<CommunityRoomModal
	open={showAddRoomModal}
	room={editingRoom}
	busy={creatingRoom}
	onSubmit={handleSaveRoom}
	onClose={closeRoomModal}
/>

<ConfirmModal
	open={confirmOpen}
	title={confirmTitle}
	message={confirmMessage}
	{confirmLabel}
	danger={confirmDanger}
	busy={confirmBusy}
	onConfirm={handleConfirmAction}
	onCancel={() => {
		confirmOpen = false;
		pendingConfirmAction = null;
	}}
/>
