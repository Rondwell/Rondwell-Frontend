<script lang="ts">
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { ConfirmModal } from '$lib/components/community';
	import {
		createCommunityInvites,
		listCommunityMembers,
		updateCommunityMember,
		type StandaloneCommunity,
		type StandaloneCommunityInvite,
		type StandaloneCommunityMember
	} from '$lib/services/community.services';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import { getContext, onMount } from 'svelte';
	import type { Writable } from 'svelte/store';

	const communityStore = getContext<
		Writable<{
			community: StandaloneCommunity | null;
			viewerRole: string;
			reload: () => Promise<void>;
		}>
	>('standaloneCommunity');

	const roleOptions: SelectOption[] = [
		{ value: 'MEMBER', label: 'Member', icon: 'mdi:account-outline', description: 'Standard community participant' },
		{ value: 'MODERATOR', label: 'Moderator', icon: 'mdi:shield-account-outline', description: 'Can moderate rooms & members' },
		{ value: 'ADMIN', label: 'Admin', icon: 'mdi:crown-outline', description: 'Full settings & billing access' }
	];

	let loading = true;
	let members: StandaloneCommunityMember[] = [];
	let pendingMembers: StandaloneCommunityMember[] = [];
	let bannedMembers: StandaloneCommunityMember[] = [];
	// Per-list failure flags: a failed list must not read as "no members" / "(0)".
	let failed = { ACTIVE: false, PENDING: false, BANNED: false };
	let activeFilter: 'ACTIVE' | 'PENDING' | 'BANNED' = 'ACTIVE';
	let searchQuery = '';
	let busyMemberId = '';

	// Invites
	let inviteEmailsInput = '';
	let inviteRole: 'MEMBER' | 'MODERATOR' | 'ADMIN' = 'MEMBER';
	let sendingInvites = false;
	let generatedInvites: StandaloneCommunityInvite[] = [];
	let copiedToken = '';

	// Ban confirm modal
	let banTarget: StandaloneCommunityMember | null = null;

	$: community = $communityStore.community;
	$: viewerRole = $communityStore.viewerRole;
	$: isAdminOrOwner = viewerRole === 'OWNER' || viewerRole === 'ADMIN';
	$: isModeratorPlus = isAdminOrOwner || viewerRole === 'MODERATOR';

	async function loadMembers() {
		if (!community?._id) return;
		const communityId = community._id;
		loading = true;
		const nextFailed = { ACTIVE: false, PENDING: false, BANNED: false };
		const fetchList = (status: 'ACTIVE' | 'PENDING' | 'BANNED') =>
			listCommunityMembers(communityId, status).catch((e): StandaloneCommunityMember[] => {
				reportNonFatal(`community-members:${status.toLowerCase()}`, e, { communityId });
				nextFailed[status] = true;
				return [];
			});
		const [activeRes, pendingRes, bannedRes] = await Promise.all([
			fetchList('ACTIVE'),
			isModeratorPlus ? fetchList('PENDING') : Promise.resolve([]),
			isModeratorPlus ? fetchList('BANNED') : Promise.resolve([])
		]);
		members = activeRes ?? [];
		pendingMembers = pendingRes ?? [];
		bannedMembers = bannedRes ?? [];
		failed = nextFailed;
		loading = false;
	}

	/** Tab badge: "—" when that list failed, never a misleading 0. */
	function countLabel(list: StandaloneCommunityMember[], didFail: boolean): string {
		return didFail ? '—' : String(list.length);
	}

	onMount(loadMembers);

	$: displayedMembers = (
		activeFilter === 'PENDING'
			? pendingMembers
			: activeFilter === 'BANNED'
				? bannedMembers
				: members
	).filter((m) => {
		if (!searchQuery.trim()) return true;
		const q = searchQuery.trim().toLowerCase();
		return (
			(m.displayName || '').toLowerCase().includes(q) ||
			(m.email || '').toLowerCase().includes(q) ||
			m.role.toLowerCase().includes(q)
		);
	});

	async function handleMemberAction(
		member: StandaloneCommunityMember,
		action: 'APPROVE' | 'REJECT' | 'PROMOTE' | 'DEMOTE' | 'BAN' | 'UNBAN',
		role?: 'ADMIN' | 'MODERATOR' | 'MEMBER'
	) {
		if (!community || busyMemberId) return;
		busyMemberId = member._id;
		try {
			await updateCommunityMember(community._id, member._id, { action, role });
			const labelMap: Record<string, string> = {
				APPROVE: 'Member approved',
				REJECT: 'Request rejected',
				PROMOTE: `Updated role to ${role}`,
				DEMOTE: `Updated role to ${role}`,
				BAN: 'Member banned',
				UNBAN: 'Member unbanned'
			};
			toast.success(labelMap[action] || 'Member updated');
			await Promise.all([loadMembers(), $communityStore.reload()]);
		} catch (e: any) {
			toast.error(e?.message || 'Could not update member');
		} finally {
			busyMemberId = '';
		}
	}

	async function handleSendInvites() {
		if (!community || sendingInvites) return;
		const emails = inviteEmailsInput
			.split(/[\s,;]+/)
			.map((s) => s.trim())
			.filter(Boolean);
		if (!emails.length) {
			toast.error('Enter at least one email address to invite.');
			return;
		}
		sendingInvites = true;
		try {
			const res = await createCommunityInvites(community._id, {
				emails,
				role: isAdminOrOwner ? inviteRole : 'MEMBER'
			});
			generatedInvites = [...res, ...generatedInvites];
			inviteEmailsInput = '';
			toast.success(`Created ${res.length} community invite${res.length === 1 ? '' : 's'}!`);
		} catch (e: any) {
			toast.error(e?.message || 'Failed to send invites');
		} finally {
			sendingInvites = false;
		}
	}

	async function copyInviteUrl(token: string) {
		if (typeof window === 'undefined') return;
		const url = `${window.location.origin}/community?invite=${encodeURIComponent(token)}`;
		try {
			await navigator.clipboard.writeText(url);
			copiedToken = token;
			toast.success('Invite link copied!');
			setTimeout(() => (copiedToken = ''), 2000);
		} catch {
			toast.error('Failed to copy invite link');
		}
	}
</script>

{#if community}
	<div class="mx-auto w-full min-w-0 max-w-5xl space-y-5 pb-8">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="min-w-0">
				<h1 class="text-xl font-bold text-[#17161E] sm:text-2xl">Members &amp; Invites</h1>
				<p class="text-xs text-[#6B6878] sm:text-sm">
					Manage {community.name} roles, membership approvals, and direct invitations.
				</p>
			</div>
			<a
				href={`/community/${community._id}`}
				class="inline-flex min-h-[38px] w-fit shrink-0 items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-[#17161E] transition hover:bg-black/5"
			>
				<Icon icon="mdi:arrow-left" width="15" />
				Back to Workspace
			</a>
		</div>

		<!-- Invite Card -->
		{#if isModeratorPlus}
			<div class="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6">
				<div class="flex items-start gap-3">
					<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#513BE2]/10 text-[#513BE2]">
						<Icon icon="mdi:email-fast-outline" width="19" />
					</div>
					<div class="min-w-0">
						<h2 class="text-sm font-bold text-[#17161E]">Invite Members</h2>
						<p class="mt-0.5 text-xs text-[#6B6878]">
							Send email invitations or copy shareable invite links to welcome people directly into this community.
						</p>
					</div>
				</div>

				<div class="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
					<input
						type="text"
						bind:value={inviteEmailsInput}
						placeholder="alex@example.com, sam@example.com"
						class="min-h-[42px] min-w-0 flex-1 rounded-xl border border-black/10 bg-[#FAFAFC] px-3.5 py-2.5 text-sm text-[#17161E] outline-none transition focus:border-[#513BE2] focus:bg-white"
					/>
					{#if isAdminOrOwner}
						<div class="w-full sm:w-44">
							<CustomSelect
								bind:value={inviteRole}
								options={roleOptions}
								ariaLabel="Invite role"
								minWidth={220}
							/>
						</div>
					{/if}
					<button
						type="button"
						disabled={sendingInvites}
						on:click={handleSendInvites}
						class="min-h-[42px] w-full shrink-0 rounded-xl bg-[#17161E] px-5 py-2.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50 sm:w-auto"
					>
						{sendingInvites ? 'Sending...' : 'Send Invite'}
					</button>
				</div>

				{#if generatedInvites.length > 0}
					<div class="mt-4 space-y-2 rounded-2xl border border-[#513BE2]/15 bg-[#513BE2]/5 p-3.5">
						<p class="text-[11px] font-semibold uppercase tracking-wide text-[#513BE2]">
							Active Invite Links
						</p>
						{#each generatedInvites as inv (inv._id)}
							<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs shadow-2xs">
								<div class="min-w-0 flex-1">
									<span class="truncate font-semibold text-[#17161E]">{inv.invitedEmail || 'Invite link'}</span>
									<span class="ml-2 rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-semibold text-[#6B6878]">
										{inv.role}
									</span>
								</div>
								<button
									type="button"
									on:click={() => copyInviteUrl(inv.token)}
									class="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-[#513BE2]/10 px-2.5 py-1 text-[11px] font-semibold text-[#513BE2] hover:bg-[#513BE2]/15"
								>
									<Icon icon={copiedToken === inv.token ? 'mdi:check' : 'mdi:content-copy'} width="13" />
									{copiedToken === inv.token ? 'Copied' : 'Copy Link'}
								</button>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{/if}

		<!-- Filter Bar -->
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
				<button
					type="button"
					on:click={() => (activeFilter = 'ACTIVE')}
					class="min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition {activeFilter === 'ACTIVE'
						? 'bg-[#17161E] text-white'
						: 'border border-black/10 bg-white text-[#4B4958] hover:bg-black/5'}"
				>
					Active ({countLabel(members, failed.ACTIVE)})
				</button>
				{#if isModeratorPlus}
					<button
						type="button"
						on:click={() => (activeFilter = 'PENDING')}
						class="min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition {activeFilter === 'PENDING'
							? 'bg-[#513BE2] text-white'
							: 'border border-black/10 bg-white text-[#4B4958] hover:bg-black/5'}"
					>
						Pending Approval ({countLabel(pendingMembers, failed.PENDING)})
					</button>
					<button
						type="button"
						on:click={() => (activeFilter = 'BANNED')}
						class="min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition {activeFilter === 'BANNED'
							? 'bg-red-600 text-white'
							: 'border border-black/10 bg-white text-[#4B4958] hover:bg-black/5'}"
					>
						Banned ({countLabel(bannedMembers, failed.BANNED)})
					</button>
				{/if}
			</div>

			<div class="relative w-full min-w-0 sm:w-64">
				<Icon icon="mdi:magnify" width="16" class="absolute top-1/2 left-3 -translate-y-1/2 text-[#9A99A4]" />
				<input
					type="text"
					bind:value={searchQuery}
					placeholder="Search members..."
					class="min-h-[42px] w-full rounded-xl border border-black/10 bg-white py-2 pr-3 pl-9 text-sm text-[#17161E] outline-none focus:border-[#513BE2]"
				/>
			</div>
		</div>

		<!-- Members List -->
		<div class="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-sm sm:rounded-3xl">
			{#if loading}
				<div class="space-y-3 p-5">
					{#each [1, 2, 3, 4] as _}
						<div class="h-14 animate-pulse rounded-xl bg-[#F4F5F6]"></div>
					{/each}
				</div>
			{:else if failed[activeFilter]}
				<div class="p-4 sm:p-5">
					<InlineRetry
						message={activeFilter === 'PENDING'
							? "Couldn't load pending join requests."
							: activeFilter === 'BANNED'
								? "Couldn't load banned members."
								: "Couldn't load members."}
						onRetry={loadMembers}
					/>
				</div>
			{:else if displayedMembers.length === 0}
				<div class="p-10 text-center">
					<p class="text-sm font-semibold text-[#17161E]">No members found in this view</p>
					<p class="mt-1 text-xs text-[#6B6878]">
						{activeFilter === 'PENDING'
							? 'No pending join requests right now.'
							: activeFilter === 'BANNED'
								? 'No banned users.'
								: 'Invite members or share your community storefront link to grow.'}
					</p>
				</div>
			{:else}
				<div class="divide-y divide-black/6">
					{#each displayedMembers as member (member._id)}
						<div class="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
							<div class="flex min-w-0 items-center gap-3">
								<div class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#513BE2]/10 text-sm font-bold text-[#513BE2]">
									{#if member.avatarUrl}
										<img src={member.avatarUrl} alt={member.displayName || 'Member'} class="h-full w-full object-cover" />
									{:else}
										{(member.displayName || member.email || 'M').charAt(0).toUpperCase()}
									{/if}
								</div>
								<div class="min-w-0 flex-1">
									<div class="flex flex-wrap items-center gap-2">
										<p class="truncate text-sm font-semibold text-[#17161E]">
											{member.displayName || member.email || 'Community Member'}
										</p>
										<span
											class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold {member.role === 'OWNER'
												? 'bg-amber-100 text-amber-800'
												: member.role === 'ADMIN'
													? 'bg-[#513BE2]/12 text-[#513BE2]'
													: member.role === 'MODERATOR'
														? 'bg-emerald-100 text-emerald-800'
														: 'bg-black/6 text-[#5F5C6D]'}"
										>
											{member.role}
										</span>
									</div>
									{#if member.email}
										<p class="truncate text-xs text-[#6B6878]">{member.email}</p>
									{/if}
								</div>
							</div>

							<!-- Controls -->
							{#if member.role !== 'OWNER' && isModeratorPlus}
								<div class="flex items-center gap-2 sm:shrink-0">
									{#if member.status === 'PENDING'}
										<button
											type="button"
											disabled={busyMemberId === member._id}
											on:click={() => handleMemberAction(member, 'APPROVE')}
											class="min-h-[38px] flex-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 sm:flex-initial"
										>
											Approve
										</button>
										<button
											type="button"
											disabled={busyMemberId === member._id}
											on:click={() => handleMemberAction(member, 'REJECT')}
											class="min-h-[38px] flex-1 rounded-xl border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-100 sm:flex-initial"
										>
											Reject
										</button>
									{:else if member.status === 'BANNED'}
										<button
											type="button"
											disabled={busyMemberId === member._id}
											on:click={() => handleMemberAction(member, 'UNBAN')}
											class="min-h-[38px] rounded-xl border border-black/10 bg-white px-4 py-1.5 text-xs font-semibold text-[#17161E] hover:bg-black/5"
										>
											Unban
										</button>
									{:else}
										{#if isAdminOrOwner}
											<div class="min-w-0 flex-1 sm:w-40 sm:flex-initial">
												<CustomSelect
													size="sm"
													value={member.role}
													disabled={busyMemberId === member._id}
													options={roleOptions}
													matchAnchorWidth={false}
													minWidth={220}
													align="end"
													ariaLabel={`Role for ${member.displayName || 'member'}`}
													onChange={(nextVal) => {
														const nextRole = String(nextVal) as 'ADMIN' | 'MODERATOR' | 'MEMBER';
														if (nextRole === member.role) return;
														const action = nextRole === 'MEMBER' ? 'DEMOTE' : 'PROMOTE';
														handleMemberAction(member, action, nextRole);
													}}
												/>
											</div>
										{/if}
										<button
											type="button"
											disabled={busyMemberId === member._id}
											on:click={() => (banTarget = member)}
											class="min-h-[38px] shrink-0 rounded-xl border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-100"
										>
											Ban
										</button>
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<ConfirmModal
		open={Boolean(banTarget)}
		title="Ban community member?"
		message={`Ban ${banTarget?.displayName || banTarget?.email || 'this member'} from ${community.name}? They will immediately lose access to rooms and chat.`}
		confirmLabel="Ban Member"
		danger={true}
		onConfirm={async () => {
			if (!banTarget) return;
			const target = banTarget;
			banTarget = null;
			await handleMemberAction(target, 'BAN');
		}}
		onCancel={() => (banTarget = null)}
	/>
{/if}
