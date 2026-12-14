<script lang="ts">
	import { page } from '$app/stores';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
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
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	export let eventTitle = '';
	$: eventId = $page.params.id ?? '';

	let community: any = null;
	let rooms: CommunityRoom[] = [];
	let overviewStats = { activeUsers: 0, totalPosts: 0, chatRooms: 0 };
	let loading = true;
	/** The overview failed; showing "Launch your community" would claim it is off. */
	let loadError = '';
	/** Admins or attendees failed to load, so the moderator picker is incomplete. */
	let candidatesError = false;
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
		loadError = '';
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
			reportNonFatal('event-community:overview', e, { eventId });
			loadError = e?.message || 'Failed to load community';
		} finally {
			loading = false;
		}
	}

	async function loadCandidates() {
		if (!eventId) return;
		candidatesError = false;
		try {
			// Either list failing still leaves the other usable (and the manual
			// user-ID field when both fail), but the picker says it is incomplete.
			const [admins, attendees] = await Promise.all([
				getEventAdmins(eventId).catch((e) => {
					reportNonFatal('event-community:candidate-admins', e, { eventId });
					candidatesError = true;
					return [];
				}),
				getEventAttendees(eventId).catch((e) => {
					reportNonFatal('event-community:candidate-attendees', e, { eventId });
					candidatesError = true;
					return [];
				})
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
		} catch (e) {
			reportNonFatal('event-community:candidates', e, { eventId });
			memberCandidates = [];
			candidatesError = true;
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
				// The community service may still be creating the community that
				// `enable-community` asked for, so its own switch can fail briefly.
				// Not fatal: the reload below reports the real state either way.
				await setCommunityEnabled(eventId, true).catch((e) =>
					reportNonFatal('event-community:toggle-on', e, { eventId })
				);
			} else {
				await Promise.all([
					updateEvent(eventId, { communityEnabled: false }),
					setCommunityEnabled(eventId, false)
				]);
			}
			invalidateEventCache(eventId);
			await loadData();
			// Confirm what the server now says, not what was requested.
			if (loadError) {
				toast.warning(`Community ${next ? 'enabled' : 'disabled'}, but the page could not reload to confirm it.`);
			} else if (communityEnabled === next) {
				toast.success(next ? 'Event community enabled' : 'Event community disabled');
			} else if (next) {
				toast.warning('The community is still being set up. Try again in a moment if it does not go live.');
			} else {
				toast.warning('The community still shows as on. Try switching it off again in a moment.');
			}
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

	let studioTab: 'rooms' | 'permissions' = 'rooms';
	let copiedCommunityLink = false;

	function copyCommunityLink() {
		if (typeof window === 'undefined') return;
		const url = `${window.location.origin}/event-page/${eventId}/community`;
		navigator.clipboard?.writeText(url);
		copiedCommunityLink = true;
		toast.success('Event community link copied');
		setTimeout(() => (copiedCommunityLink = false), 2200);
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
	<!-- Editorial Live Preview Banner -->
	{#if showBanner}
		<div class="relative mb-5 overflow-hidden rounded-2xl border border-[#E5E3EE] bg-gradient-to-r from-[#F9F8FF] via-white to-[#FFF4FA] p-4 shadow-xs">
			<div class="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
				<div class="flex min-w-0 items-center gap-3">
					<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#513BE2] to-[#DB3EC6] text-white shadow-sm">
						<Icon icon="mdi:forum-outline" width="22" />
					</div>
					<div class="min-w-0">
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-sm font-bold text-gray-900">Event Community Studio</span>
							{#if communityEnabled}
								<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
									<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span> Live
								</span>
							{/if}
						</div>
						<p class="mt-0.5 text-xs text-gray-500">
							Spaces, polls, moderation, and live attendee chat live on your event page.
						</p>
					</div>
				</div>
				<div class="flex flex-wrap items-center gap-2 sm:shrink-0">
					<button
						type="button"
						on:click={copyCommunityLink}
						class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
					>
						<Icon icon={copiedCommunityLink ? 'mdi:check' : 'mdi:content-copy'} width="14" />
						{copiedCommunityLink ? 'Copied Link' : 'Copy Link'}
					</button>
					<button
						type="button"
						on:click={viewLiveCommunity}
						class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gray-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-gray-800"
					>
						<Icon icon="mdi:open-in-new" width="14" /> View Live Community
					</button>
					<button
						type="button"
						aria-label="Dismiss banner"
						on:click={() => (showBanner = false)}
						class="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 hover:bg-black/5 hover:text-gray-700"
					>
						<Icon icon="mdi:close" width="16" />
					</button>
				</div>
			</div>
		</div>
	{/if}

	<!-- Header -->
	<div class="my-5 flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
		<div class="min-w-0">
			<h1 class="text-xl font-bold text-gray-900 sm:text-2xl">Event Community for {eventTitle || 'Event'}</h1>
			<p class="mt-0.5 text-sm text-gray-500">
				Configure spaces, engagement permissions, and moderation controls.
			</p>
		</div>
		<div class="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-fit lg:shrink-0">
			<div class="flex w-full items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-700 shadow-xs lg:w-fit">
				<span class="font-semibold">Event-Wide Community Forum</span>
				<button
					type="button"
					aria-label="Toggle community"
					aria-pressed={communityEnabled}
					on:click={toggleCommunity}
					class="relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300"
					class:bg-gray-300={!communityEnabled}
					class:bg-gray-900={communityEnabled}
				>
					<span
						class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
						class:translate-x-5={communityEnabled}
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
	{:else if loadError}
		<InlineRetry
			message="The event community couldn't be loaded."
			detail="Its spaces, settings and on/off state are unknown until it loads."
			onRetry={loadData}
		/>
	{:else if !communityEnabled}
		<!-- Disabled Onboarding Showcase -->
		<div class="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-center shadow-xs sm:p-10">
			<div class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#513BE2]/10 text-[#513BE2]">
				<Icon icon="mdi:forum-outline" width="28" />
			</div>
			<h2 class="mt-3 text-lg font-bold text-gray-900">Launch Your Event Community</h2>
			<p class="mx-auto mt-1 max-w-md text-xs text-gray-500 sm:text-sm">
				Turn your event page into a lively hub where attendees network before, during, and after sessions.
			</p>
			<div class="mx-auto mt-6 grid max-w-2xl grid-cols-2 gap-3 text-left sm:grid-cols-4">
				{#each [
					{ icon: 'mdi:message-text-outline', title: 'Discussion Spaces', desc: 'Focused threads & topics' },
					{ icon: 'mdi:poll', title: 'Live Polls', desc: 'Gauge audience sentiment' },
					{ icon: 'mdi:shield-account-outline', title: 'Moderation', desc: 'Assign mods & profanity guard' },
					{ icon: 'mdi:chat-processing-outline', title: 'Real-Time Chat', desc: 'Instant rooms & private DMs' }
				] as perk (perk.title)}
					<div class="rounded-xl border border-gray-100 bg-gray-50/70 p-3">
						<Icon icon={perk.icon} width="18" class="text-[#513BE2]" />
						<p class="mt-1.5 text-xs font-semibold text-gray-900">{perk.title}</p>
						<p class="mt-0.5 text-[11px] text-gray-500">{perk.desc}</p>
					</div>
				{/each}
			</div>
			<button
				type="button"
				on:click={toggleCommunity}
				class="mt-6 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gray-900 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-gray-800"
			>
				<Icon icon="mdi:rocket-launch-outline" width="16" /> Activate Event Community
			</button>
		</div>
	{:else}
		<!-- Stats Cards -->
		<div class="mb-6 grid w-full grid-cols-1 gap-3 sm:grid-cols-3">
			<div class="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4 text-sm font-medium shadow-xs">
				<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#DBF4DA]">
					<Icon icon="mdi:account-group" class="text-2xl text-[#3CBD2C]" />
				</div>
				<div class="min-w-0">
					<p class="text-lg font-bold text-gray-900">{overviewStats.activeUsers}</p>
					<p class="text-xs text-gray-500">Active Members</p>
				</div>
			</div>
			<div class="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4 text-sm font-medium shadow-xs">
				<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F8E8E0]">
					<Icon icon="mdi:message-text" class="text-2xl text-[#F87937]" />
				</div>
				<div class="min-w-0">
					<p class="text-lg font-bold text-gray-900">{overviewStats.totalPosts}</p>
					<p class="text-xs text-gray-500">Total Posts</p>
				</div>
			</div>
			<div class="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4 text-sm font-medium shadow-xs">
				<div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E4E0FF]">
					<Icon icon="mdi:chat-processing-outline" class="text-2xl text-[#7762F6]" />
				</div>
				<div class="min-w-0">
					<p class="text-lg font-bold text-gray-900">{overviewStats.chatRooms}</p>
					<p class="text-xs text-gray-500">Spaces</p>
				</div>
			</div>
		</div>

		<!-- Segmented Studio Switcher -->
		<div class="mb-5 flex w-full items-center gap-1.5 rounded-2xl border border-gray-200 bg-gray-100/80 p-1 sm:w-fit">
			<button
				type="button"
				on:click={() => (studioTab = 'rooms')}
				class="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold transition sm:flex-initial {studioTab === 'rooms'
					? 'bg-white text-gray-900 shadow-xs'
					: 'text-gray-600 hover:text-gray-900'}"
			>
				<Icon icon="mdi:chat-outline" width="15" />
				Spaces &amp; Moderation ({chatRooms.length})
			</button>
			<button
				type="button"
				on:click={() => (studioTab = 'permissions')}
				class="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold transition sm:flex-initial {studioTab === 'permissions'
					? 'bg-white text-gray-900 shadow-xs'
					: 'text-gray-600 hover:text-gray-900'}"
			>
				<Icon icon="mdi:tune-variant" width="15" />
				Permissions &amp; Safety
			</button>
		</div>

		{#if studioTab === 'permissions'}
		<!-- Community Settings -->
		<div>
			<div class="space-y-5 rounded-2xl border border-gray-100 bg-white p-4 shadow-xs md:p-6">
				<div class="border-b border-gray-100 pb-3">
					<h2 class="text-base font-bold text-gray-900">Member Permissions &amp; Engagement</h2>
					<p class="mt-0.5 text-xs text-gray-500">
						Changes apply to the live event page community in real time.
					</p>
				</div>
				<div class="divide-y divide-gray-100 rounded-xl border border-gray-200 px-4">
					<div class="flex items-center justify-between gap-3 py-3.5">
						<div class="flex min-w-0 items-center gap-3">
							<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#513BE2]/10 text-[#513BE2]">
								<Icon icon="solar:pen-new-square-linear" width="16" />
							</span>
							<div class="min-w-0">
								<p class="text-sm font-medium text-gray-900">Allow Attendees to Create Posts</p>
								<p class="text-xs text-gray-500">Members can start threads and discussions in public spaces.</p>
							</div>
						</div>
						<button
							type="button"
							aria-label="Toggle posts"
							on:click={() => (allowPosts = !allowPosts)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowPosts}
							class:bg-gray-900={allowPosts}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowPosts}
							></span>
						</button>
					</div>
					<div class="flex items-center justify-between gap-3 py-3.5">
						<div class="flex min-w-0 items-center gap-3">
							<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
								<Icon icon="mdi:comment-outline" width="16" />
							</span>
							<div class="min-w-0">
								<p class="text-sm font-medium text-gray-900">Allow Comments on Posts</p>
								<p class="text-xs text-gray-500">Enable threaded replies beneath posts and announcements.</p>
							</div>
						</div>
						<button
							type="button"
							aria-label="Toggle comments"
							on:click={() => (allowComments = !allowComments)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowComments}
							class:bg-gray-900={allowComments}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowComments}
							></span>
						</button>
					</div>
					<div class="flex items-center justify-between gap-3 py-3.5">
						<div class="flex min-w-0 items-center gap-3">
							<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
								<Icon icon="mdi:heart-outline" width="16" />
							</span>
							<div class="min-w-0">
								<p class="text-sm font-medium text-gray-900">Allow Reactions (Likes) on Posts</p>
								<p class="text-xs text-gray-500">Let participants react quickly with likes.</p>
							</div>
						</div>
						<button
							type="button"
							aria-label="Toggle reactions"
							on:click={() => (allowReactions = !allowReactions)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowReactions}
							class:bg-gray-900={allowReactions}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowReactions}
							></span>
						</button>
					</div>
					<div class="flex items-center justify-between gap-3 py-3.5">
						<div class="flex min-w-0 items-center gap-3">
							<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
								<Icon icon="mdi:poll" width="16" />
							</span>
							<div class="min-w-0">
								<p class="text-sm font-medium text-gray-900">Allow Attendees to Create Public Polls</p>
								<p class="text-xs text-gray-500">Organizers and moderators can always create polls.</p>
							</div>
						</div>
						<button
							type="button"
							aria-label="Toggle polls"
							on:click={() => (allowPolls = !allowPolls)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowPolls}
							class:bg-gray-900={allowPolls}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowPolls}
							></span>
						</button>
					</div>
					<div class="flex items-center justify-between gap-3 py-3.5">
						<div class="flex min-w-0 items-center gap-3">
							<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
								<Icon icon="mdi:message-lock-outline" width="16" />
							</span>
							<div class="min-w-0">
								<p class="text-sm font-medium text-gray-900">Allow Attendees to Initiate Private Chats</p>
								<p class="text-xs text-gray-500">Enable 1-on-1 direct messaging inside chat lounges.</p>
							</div>
						</div>
						<button
							type="button"
							aria-label="Toggle private chats"
							on:click={() => (allowPrivateChat = !allowPrivateChat)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowPrivateChat}
							class:bg-gray-900={allowPrivateChat}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowPrivateChat}
							></span>
						</button>
					</div>
					<div class="flex items-center justify-between gap-3 py-3.5">
						<div class="flex min-w-0 items-center gap-3">
							<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-600">
								<Icon icon="mdi:paperclip" width="16" />
							</span>
							<div class="min-w-0">
								<p class="text-sm font-medium text-gray-900">Allow File Sharing in Public Chats</p>
								<p class="text-xs text-gray-500">Members can attach slides, images, and PDFs.</p>
							</div>
						</div>
						<button
							type="button"
							aria-label="Toggle file sharing"
							on:click={() => (allowFileSharing = !allowFileSharing)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowFileSharing}
							class:bg-gray-900={allowFileSharing}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowFileSharing}
							></span>
						</button>
					</div>
					<div class="flex items-center justify-between gap-3 py-3.5">
						<div class="flex min-w-0 items-center gap-3">
							<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
								<Icon icon="mdi:arrow-up-bold-circle-outline" width="16" />
							</span>
							<div class="min-w-0">
								<p class="text-sm font-medium text-gray-900">Enable Upvote/Downvote on Posts</p>
								<p class="text-xs text-gray-500">Great for Q&amp;A topics and speaker question queues.</p>
							</div>
						</div>
						<button
							type="button"
							aria-label="Toggle upvote"
							on:click={() => (allowUpvoteDownvote = !allowUpvoteDownvote)}
							class="relative h-6 w-10 shrink-0 rounded-full transition-colors duration-300"
							class:bg-gray-200={!allowUpvoteDownvote}
							class:bg-gray-900={allowUpvoteDownvote}
						>
							<span
								class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300"
								class:translate-x-4={allowUpvoteDownvote}
							></span>
						</button>
					</div>
				</div>

				<!-- Profanity Filter -->
				<div class="rounded-xl border border-gray-200 bg-gray-50/50 p-4">
					<div class="flex items-center justify-between gap-3">
						<p class="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
							<Icon icon="mdi:shield-check-outline" width="16" class="text-[#513BE2]" />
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
						class="mt-3 h-20 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 focus:border-[#513BE2] focus:outline-none disabled:bg-gray-100 disabled:opacity-60"
						placeholder="e.g., spam, promo, inappropriate"
					></textarea>
					<p class="mt-1.5 flex items-center gap-1 text-xs text-gray-500">
						<Icon icon="mdi:information-outline" width="13" class="shrink-0 text-gray-400" />
						Comma-separated words to auto-filter from community posts and comments.
					</p>
				</div>

				<!-- Save -->
				<button
					type="button"
					on:click={saveSettings}
					disabled={saving}
					class="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-gray-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-gray-800 disabled:opacity-50 sm:w-auto"
				>
					<Icon icon="mdi:content-save-check-outline" class="text-lg" />
					{saving ? 'Saving...' : 'Save Community Settings'}
				</button>
			</div>
		</div>
		{:else}
		<!-- Chat Rooms / Spaces -->
		<div>
			<div class="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
				<div class="relative w-full max-w-xl">
					<Icon icon="mdi:magnify" width="18" class="pointer-events-none absolute top-3 left-3.5 text-gray-400" />
					<input
						type="text"
						bind:value={searchQuery}
						placeholder="Search spaces by name..."
						class="h-[42px] w-full rounded-xl border border-gray-200 bg-white py-2 pr-4 pl-10 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#513BE2] focus:ring-0 focus:outline-none"
					/>
				</div>
				<button
					type="button"
					on:click={openAddRoom}
					class="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-gray-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-gray-800 sm:w-fit"
				>
					<Icon icon="mdi:plus" width="16" /> Add New Room
				</button>
			</div>

			{#if filteredChatRooms.length > 0}
				<div class="overflow-visible rounded-2xl border border-gray-100 bg-white shadow-xs">
					{#each filteredChatRooms as room (room._id)}
						<div
							class="flex flex-col justify-between gap-3 border-b border-gray-100 px-4 py-3.5 last:border-none md:flex-row md:items-center"
						>
							<div
								class="flex w-full min-w-0 flex-col justify-between gap-2 md:w-[68%] md:flex-row md:items-center"
							>
								<div class="flex min-w-0 items-center gap-3">
									<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gray-50 text-lg">
										{room.emoji || '💬'}
									</span>
									<div class="flex min-w-0 flex-wrap items-center gap-2">
										<span class="truncate font-semibold text-gray-900">{room.name}</span>
										{#if room.isDefault}
											<span
												class="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-500"
											>
												Default
											</span>
										{/if}
										{#if room.visibility === 'PRIVATE'}
											<span
												class="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700"
											>
												<Icon icon="mdi:lock-outline" width="11" /> Private
											</span>
										{:else}
											<span
												class="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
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
									type="button"
									on:click={() =>
										(moderatingRoom = moderatingRoom?._id === room._id ? null : room)}
									class="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
									aria-label="Manage moderation for {room.name}"
								>
									<Icon icon="mdi:shield-account-outline" width="15" />
									Moderators
								</button>
								<button
									type="button"
									on:click={() => startEditRoom(room)}
									class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 hover:text-gray-800"
									aria-label="Edit room"
								>
									<Icon icon="mdi:pencil-outline" class="text-lg" />
								</button>
								{#if !room.isDefault}
									<button
										type="button"
										on:click={() => promptDeleteRoom(room)}
										class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-gray-500 hover:bg-red-50 hover:text-red-500"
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
				<div class="flex h-40 flex-col items-center justify-center rounded-2xl border border-gray-100 bg-white">
					<Icon icon="mdi:chat-outline" class="mb-2 text-4xl text-gray-300" />
					<p class="text-sm text-gray-400">No spaces yet. Add one to get started.</p>
				</div>
			{/if}

			<!-- Moderation & Moderators Drawer -->
			{#if moderatingRoom}
				<div class="mt-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
					<div class="mb-4 flex items-center justify-between">
						<div>
							<h3 class="text-sm font-bold text-gray-900">
								Moderation for {moderatingRoom.emoji || '💬'} {moderatingRoom.name}
							</h3>
							<p class="text-xs text-gray-500">
								Assign room moderators or mute disruptive participants.
							</p>
						</div>
						<button
							type="button"
							on:click={() => (moderatingRoom = null)}
							class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full bg-gray-100 text-gray-500 hover:bg-gray-200"
							aria-label="Close moderation panel"
						>
							<Icon icon="mdi:close" width="16" />
						</button>
					</div>

					{#if candidatesError}
						<InlineRetry
							compact
							class="mb-3"
							message="Some admins or attendees couldn't be loaded, so this list may be incomplete."
							onRetry={loadCandidates}
						/>
					{/if}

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
