<script lang="ts">
	import { page } from '$app/stores';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import { CommunityRoomModal, ConfirmModal } from '$lib/components/community';
	import {
		appointRoomModerator,
		createCommunityRoom,
		deleteCommunityRoom,
		getEventOverview,
		muteRoomUser,
		setCommunityEnabled,
		updateCommunityRoom,
		type CommunityRoom,
		type CommunitySettings
	} from '$lib/services/community.services';
	import {
		enableEventCommunity,
		getEventAdmins,
		getEventAttendees,
		updateCommunitySettings,
		updateEvent
	} from '$lib/services/event.services';
	import { invalidateEventCache } from '$lib/stores/eventCache.store';
	import { toast } from '$lib/stores/toast.store';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	export let eventTitle = '';
	$: eventId = $page.params.id ?? '';

	let community: any = null;
	let rooms: CommunityRoom[] = [];
	let overviewStats = { activeUsers: 0, totalPosts: 0, chatRooms: 0 };
	let loading = true;
	let showBanner = true;
	let saving = false;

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
		if (!eventId) return;
		loading = true;
		try {
			const overview = await getEventOverview(eventId);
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
			toast.error(e?.message || 'Failed to load community');
		} finally {
			loading = false;
		}
	}

	async function loadCandidates() {
		if (!eventId) return;
		try {
			const [admins, attendees] = await Promise.all([
				getEventAdmins(eventId).catch(() => []),
				getEventAttendees(eventId).catch(() => [])
			]);
			const map = new Map<string, { userId: string; label: string }>();
			for (const a of Array.isArray(admins) ? admins : []) {
				const uid = a.userId || a.user?._id || a.user?.id;
				if (uid) {
					map.set(String(uid), {
						userId: String(uid),
						label: `${a.displayName || a.name || a.email || uid} (Admin)`
					});
				}
			}
			for (const att of Array.isArray(attendees) ? attendees : []) {
				const uid = att.userId || att.attendeeId?._id || att.user?._id;
				if (uid && !map.has(String(uid))) {
					const name =
						att.fullName ||
						[att.firstName, att.lastName].filter(Boolean).join(' ') ||
						att.email ||
						uid;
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

	$: chatRooms = rooms;

	async function toggleCommunity() {
		const previous = communityEnabled;
		const next = !previous;
		communityEnabled = next;
		loading = true;
		try {
			if (next) {
				await Promise.all([
					updateEvent(eventId, { communityEnabled: true }),
					enableEventCommunity(eventId)
				]);
				await setCommunityEnabled(eventId, true).catch(() => {});
				toast.success('Event community enabled');
			} else {
				await Promise.all([
					updateEvent(eventId, { communityEnabled: false }),
					setCommunityEnabled(eventId, false)
				]);
				toast.success('Event community disabled');
			}
			invalidateEventCache(eventId);
			await loadData();
		} catch (e: any) {
			communityEnabled = previous;
			toast.error(e?.message || 'Failed to update community state');
			loading = false;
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
			toast.warning('Community is still being set up. Try again in a moment.');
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
			toast.success('Community settings saved');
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
				await createCommunityRoom(eventId, payload);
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
			toast.warning('Select a team member or enter a user ID.');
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
		window.open(`/event-page/${eventId}/community`, '_blank');
	}

	$: filteredChatRooms = chatRooms.filter(
		(r) => !searchQuery || r.name.toLowerCase().includes(searchQuery.toLowerCase())
	);

	$: candidateOptions = [
		{ value: '', label: 'Choose admin or attendee…', icon: 'mdi:account-search-outline' },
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
	{#if showBanner}
		<div class="mb-4 rounded-lg border p-4">
			<div class="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
				<div class="flex flex-col items-start gap-2 md:flex-row md:items-center">
					<div class="flex -space-x-3">
						<img src="/rondwell-attendee.png" alt="" class="h-8 w-8 rounded-full border" />
						<img src="/face-2.svg" alt="" class="h-8 w-8 rounded-full border" />
						<img src="/face.svg" alt="" class="h-8 w-8 rounded-full border" />
						<p class="mx-2 flex h-8 w-8 items-center justify-center rounded-full text-gray-600">+ 4</p>
					</div>
					<p class="flex flex-col gap-1 text-sm text-gray-600">
						<span class="font-medium text-black">See what's happening</span>
					</p>
				</div>
				<div class="flex w-full items-center gap-2 md:w-fit">
					<button
						on:click={viewLiveCommunity}
						class="flex w-full items-center justify-center gap-1 rounded-md bg-gray-900 px-3 py-2 text-xs font-medium text-white hover:bg-gray-800 md:w-fit md:text-sm"
					>
						<img src="/link-2.svg" alt="" class="brightness-0 invert" /> View Live Community
					</button>
					<button aria-label="Dismiss banner" on:click={() => (showBanner = false)}>
						<Icon icon="mdi:close" class="h-4 w-4 text-gray-600" />
					</button>
				</div>
			</div>
		</div>
	{/if}

	<!-- Header -->
	<div class="my-6 flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
		<div class="min-w-0">
			<h1 class="text-xl font-semibold sm:text-2xl">Event Community for {eventTitle || 'Event'}</h1>
			<p class="text-sm text-gray-500">
				Manage your event's community forums, chats, and engagement features.
			</p>
		</div>
		<div class="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-fit lg:shrink-0">
			<div class="flex w-full items-center justify-between gap-3 rounded-xl bg-[#EBECED] px-3.5 py-2.5 text-sm text-[#5D646F] lg:w-fit">
				<span class="font-medium">Event-Wide Community Forum</span>
				<button
					aria-label="Toggle community"
					aria-pressed={communityEnabled}
					on:click={toggleCommunity}
					class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
					class:bg-gray-300={!communityEnabled}
					class:bg-gray-800={communityEnabled}
				>
					<span
						class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform duration-300"
						class:translate-x-4={communityEnabled}
					></span>
				</button>
			</div>
		</div>
	</div>

	{#if loading}
		<div class="space-y-4">
			{#each [1, 2, 3] as _}
				<div class="h-16 animate-pulse rounded-xl bg-gray-100"></div>
			{/each}
		</div>
	{:else if !communityEnabled}
		<!-- Disabled State -->
		<div class="flex h-70 flex-col items-center justify-center">
			<Icon icon="mdi:forum-outline" class="mb-3 text-6xl text-gray-300" />
			<p class="text-lg font-medium text-[#A2ACB2]">Community is disabled</p>
			<p class="mt-1 text-sm text-gray-400">
				Toggle the Event-Wide Community Forum switch above to activate
			</p>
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
					<p class="text-xs text-[#8E9297]">Active Users</p>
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
					<p class="text-xs text-[#8E9297]">Chat Rooms</p>
				</div>
			</div>
		</div>

		<!-- Community Settings -->
		<div class="mt-6">
			<h2 class="text-lg font-semibold">Community Settings</h2>
			<div class="mt-4 space-y-4 rounded-2xl bg-white p-4 shadow-sm md:p-6">
				<h3 class="border-b pb-3 font-semibold">General Community Settings</h3>
				<p class="text-xs text-gray-400">
					Changes apply to the live event page community in real time.
				</p>
				<div class="rounded-xl border p-4">
					<div class="flex items-center justify-between gap-3 border-b pb-4">
						<span class="min-w-0 text-sm">Allow Attendees to Create Posts</span>
						<button
							aria-label="Toggle posts"
							on:click={() => (allowPosts = !allowPosts)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowPosts}
							class:bg-gray-800={allowPosts}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowPosts}
							></span>
						</button>
					</div>
					<div class="mt-4 flex items-center justify-between gap-3 border-b pb-4">
						<span class="min-w-0 text-sm">Allow Comments on Posts</span>
						<button
							aria-label="Toggle comments"
							on:click={() => (allowComments = !allowComments)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowComments}
							class:bg-gray-800={allowComments}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowComments}
							></span>
						</button>
					</div>
					<div class="mt-4 flex items-center justify-between gap-3 border-b pb-4">
						<span class="min-w-0 text-sm">Allow Reactions (Likes) on Posts</span>
						<button
							aria-label="Toggle reactions"
							on:click={() => (allowReactions = !allowReactions)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowReactions}
							class:bg-gray-800={allowReactions}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowReactions}
							></span>
						</button>
					</div>
					<div class="mt-4 flex items-center justify-between gap-3 border-b pb-4">
						<span class="min-w-0 text-sm">Allow Attendees to Create Public Polls</span>
						<button
							aria-label="Toggle polls"
							on:click={() => (allowPolls = !allowPolls)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowPolls}
							class:bg-gray-800={allowPolls}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowPolls}
							></span>
						</button>
					</div>
					<div class="mt-4 flex items-center justify-between gap-3 border-b pb-4">
						<span class="min-w-0 text-sm">Allow Attendees to Initiate Private Chats</span>
						<button
							aria-label="Toggle private chats"
							on:click={() => (allowPrivateChat = !allowPrivateChat)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowPrivateChat}
							class:bg-gray-800={allowPrivateChat}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowPrivateChat}
							></span>
						</button>
					</div>
					<div class="mt-4 flex items-center justify-between gap-3 border-b pb-4">
						<span class="min-w-0 text-sm">Allow File Sharing in Public Chats</span>
						<button
							aria-label="Toggle file sharing"
							on:click={() => (allowFileSharing = !allowFileSharing)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowFileSharing}
							class:bg-gray-800={allowFileSharing}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowFileSharing}
							></span>
						</button>
					</div>
					<div class="mt-4 flex items-center justify-between gap-3">
						<span class="min-w-0 text-sm">Enable Upvote/Downvote on Posts</span>
						<button
							aria-label="Toggle upvote"
							on:click={() => (allowUpvoteDownvote = !allowUpvoteDownvote)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowUpvoteDownvote}
							class:bg-gray-800={allowUpvoteDownvote}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowUpvoteDownvote}
							></span>
						</button>
					</div>
				</div>

				<!-- Profanity Filter -->
				<div>
					<div class="flex items-center justify-between gap-3">
						<p class="flex items-center gap-1 text-sm font-medium">
							Enable Profanity Filter
							<Icon icon="mdi:information-outline" width="14" class="text-gray-400" />
						</p>
						<button
							aria-label="Toggle profanity filter"
							on:click={() => (profanityFilterEnabled = !profanityFilterEnabled)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!profanityFilterEnabled}
							class:bg-gray-800={profanityFilterEnabled}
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
						placeholder="e.g., damn, crap, idiot"
					></textarea>
					<p class="mt-1 flex items-center gap-1 text-xs text-gray-500">
						<Icon icon="mdi:information-outline" width="12" class="shrink-0 text-gray-400" />
						Comma-separated words to auto-filter from community posts and comments.
					</p>
				</div>

				<!-- Save -->
				<button
					on:click={saveSettings}
					disabled={saving}
					class="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-gray-900 px-5 py-3 text-sm font-medium text-white disabled:opacity-50 sm:w-auto"
				>
					<Icon icon="mdi:content-save-check-outline" class="text-lg" />
					{saving ? 'Saving...' : 'Save Community Settings'}
				</button>
			</div>
		</div>

		<!-- Chat Rooms -->
		<div class="mt-8">
			<h2 class="mb-4 text-lg font-semibold">Chat Rooms</h2>
			<div class="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
				<div class="relative w-full max-w-xl">
					<input
						type="text"
						bind:value={searchQuery}
						placeholder="Search room name"
						class="h-[43px] w-full rounded-lg border border-gray-200 bg-white py-2 pr-4 pl-10 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:ring-0 focus:outline-none"
					/>
					<span class="absolute top-2.5 left-3">
						<img src="/search-favorite.png" alt="" class="h-5 w-5" />
					</span>
				</div>
				<button
					on:click={openAddRoom}
					class="flex items-center gap-2 rounded-md bg-black px-4 py-2 font-medium text-white hover:bg-gray-800 sm:w-fit"
				>
					<Icon icon="mdi:plus" class="text-xl" /> Add New Room
				</button>
			</div>

			{#if filteredChatRooms.length > 0}
				<div class="overflow-visible rounded-xl bg-white shadow-sm">
					{#each filteredChatRooms as room (room._id)}
						<div
							class="flex flex-col justify-between gap-3 border-b px-4 py-3 last:border-none md:flex-row md:items-center"
						>
							<div
								class="flex min-w-0 w-full flex-col justify-between gap-2 md:w-[68%] md:flex-row md:items-center"
							>
								<div class="flex min-w-0 items-center gap-3">
									<span class="flex h-7 w-7 shrink-0 items-center justify-center text-lg">
										{room.emoji || '💬'}
									</span>
									<div class="flex min-w-0 flex-wrap items-center gap-2">
										<span class="truncate font-medium text-gray-900">{room.name}</span>
										{#if room.isDefault}
											<span
												class="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500"
											>
												Default
											</span>
										{/if}
										{#if room.visibility === 'PRIVATE'}
											<span
												class="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700"
											>
												<Icon icon="mdi:lock-outline" width="11" /> Private
											</span>
										{:else}
											<span
												class="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700"
											>
												Public
											</span>
										{/if}
									</div>
								</div>
								<div class="min-w-0 truncate text-sm text-gray-500">
									{room.description || 'No description'}
								</div>
							</div>
							<div class="flex flex-wrap items-center gap-2 md:shrink-0">
								<span class="mr-1 flex items-center gap-1 text-xs text-gray-400">
									<Icon icon="mdi:message-text-outline" width="14" />
									{room.postCount ?? 0}
								</span>
								<button
									on:click={() =>
										(moderatingRoom = moderatingRoom?._id === room._id ? null : room)}
									class="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50"
									aria-label="Manage moderation for {room.name}"
								>
									<Icon icon="mdi:shield-account-outline" width="15" />
									Moderators
								</button>
								<button
									on:click={() => startEditRoom(room)}
									class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800"
									aria-label="Edit room"
								>
									<Icon icon="mdi:pencil-outline" class="text-lg" />
								</button>
								{#if !room.isDefault}
									<button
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
				<div class="flex h-40 flex-col items-center justify-center rounded-xl bg-white">
					<Icon icon="mdi:chat-outline" class="mb-2 text-4xl text-gray-300" />
					<p class="text-sm text-gray-400">No chat rooms yet. Add one to get started.</p>
				</div>
			{/if}

			<!-- Moderation & Moderators Drawer -->
			{#if moderatingRoom}
				<div class="mt-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
					<div class="mb-4 flex items-center justify-between">
						<div>
							<h3 class="text-sm font-semibold text-gray-900">
								Moderation for {moderatingRoom.emoji || '💬'} {moderatingRoom.name}
							</h3>
							<p class="text-xs text-gray-500">
								Assign room moderators or mute disruptive participants.
							</p>
						</div>
						<button
							on:click={() => (moderatingRoom = null)}
							class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full bg-gray-100 text-gray-500"
							aria-label="Close moderation panel"
						>
							<Icon icon="mdi:close" width="16" />
						</button>
					</div>

					<div class="grid grid-cols-1 gap-6 md:grid-cols-2">
						<!-- Assign moderators -->
						<div>
							<p class="mb-2 text-xs font-semibold text-gray-700">Room Moderators</p>
							{#if (moderatingRoom.settings?.moderatorIds ?? []).length > 0}
								<div class="mb-3 flex flex-wrap gap-2">
									{#each moderatingRoom.settings?.moderatorIds ?? [] as modId}
										<span
											class="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700"
										>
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
											placeholder="Choose admin or attendee…"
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

						<!-- Mute participant -->
						<div>
							<p class="mb-2 text-xs font-semibold text-gray-700">Mute / Unmute User</p>
							<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
								{#if memberCandidates.length > 0}
									<div class="min-w-0 flex-1">
										<CustomSelect
											size="sm"
											bind:value={muteTargetUserId}
											options={candidateOptions}
											placeholder="Select attendee…"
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
