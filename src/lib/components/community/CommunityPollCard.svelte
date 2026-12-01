<script lang="ts">
	import type { CommunityPoll } from '$lib/services/community.services';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import Icon from '@iconify/svelte';

	interface Props {
		poll: CommunityPoll;
		currentUserId?: string;
		isAuthenticated?: boolean;
		canManage?: boolean;
		themeColor?: Color;
		onVote?: (pollId: string, optionId: string) => void | Promise<void>;
		onDelete?: (pollId: string) => void | Promise<void>;
	}

	let {
		poll,
		currentUserId = '',
		isAuthenticated = false,
		canManage = false,
		themeColor = DEFAULT_THEME,
		onVote,
		onDelete
	}: Props = $props();

	let votingOptionId = $state<string | null>(null);

	const totalVotes = $derived.by(() => {
		if (typeof poll.totalVotes === 'number') return poll.totalVotes;
		if (Array.isArray(poll.votes)) return poll.votes.length;
		return (poll.options ?? []).reduce((sum, o) => sum + (o.voteCount || 0), 0);
	});

	const isExpired = $derived(
		poll.isActive === false || (!!poll.endsAt && new Date(poll.endsAt).getTime() <= Date.now())
	);

	const userVotedOptionId = $derived.by(() => {
		if (poll.userVote) return poll.userVote;
		if (currentUserId && Array.isArray(poll.votes)) {
			return poll.votes.find((v) => String(v.userId) === String(currentUserId))?.optionId ?? null;
		}
		return null;
	});

	const canVote = $derived(isAuthenticated && !isExpired && !userVotedOptionId);

	async function handleVote(optionId: string) {
		if (!canVote || votingOptionId) return;
		votingOptionId = optionId;
		try {
			await onVote?.(poll._id, optionId);
		} finally {
			votingOptionId = null;
		}
	}
</script>

<div
	class="rounded-2xl p-4"
	style="background-color: {themeColor.cover}; border: 1px solid {themeColor.toggle};"
>
	<div class="mb-3 flex items-start justify-between gap-2">
		<div class="flex items-start gap-2">
			<span
				class="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg"
				style="background-color: {themeColor.smallCover}; color: {themeColor.button};"
			>
				<Icon icon="mdi:poll" width="16" />
			</span>
			<div>
				<h4 class="text-sm font-semibold" style="color: {themeColor.text};">{poll.question}</h4>
				<p class="mt-0.5 text-[11px]" style="color: {themeColor.lightText};">
					{totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
					·
					{#if isExpired}
						Closed
					{:else if poll.endsAt}
						Closes {new Date(poll.endsAt).toLocaleDateString()}
					{:else}
						Active poll
					{/if}
				</p>
			</div>
		</div>

		{#if canManage && onDelete}
			<button
				type="button"
				aria-label="Delete poll"
				onclick={() => onDelete?.(poll._id)}
				class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-red-500 hover:bg-red-50"
			>
				<Icon icon="mdi:trash-can-outline" width="16" />
			</button>
		{/if}
	</div>

	<div class="space-y-2">
		{#each poll.options ?? [] as option (option._id)}
			{@const pct = totalVotes > 0 ? Math.round(((option.voteCount || 0) / totalVotes) * 100) : 0}
			{@const isMyVote = userVotedOptionId === option._id}
			<button
				type="button"
				disabled={!canVote || votingOptionId !== null}
				onclick={() => handleVote(option._id)}
				class="relative flex min-h-[42px] w-full items-center justify-between overflow-hidden rounded-xl border px-3.5 py-2 text-left text-xs transition-all disabled:cursor-default"
				style="border-color: {isMyVote ? themeColor.button : themeColor.toggle}; background-color: {themeColor.bg}; color: {themeColor.text};"
			>
				<div
					class="pointer-events-none absolute inset-y-0 left-0 transition-all duration-300"
					style="width: {pct}%; background-color: {themeColor.button}; opacity: {isMyVote ? 0.2 : 0.1};"
				></div>
				<span class="relative z-10 flex items-center gap-2 font-medium">
					{#if isMyVote}
						<Icon icon="mdi:check-circle" width="15" style="color: {themeColor.button};" />
					{:else if votingOptionId === option._id}
						<Icon icon="mdi:loading" class="animate-spin" width="15" />
					{/if}
					{option.text}
				</span>
				<span class="relative z-10 text-[11px] font-semibold" style="color: {themeColor.lightText};">
					{option.voteCount ?? 0} ({pct}%)
				</span>
			</button>
		{/each}
	</div>

	{#if !isAuthenticated && !isExpired}
		<p class="mt-2.5 text-[11px]" style="color: {themeColor.lightText};">
			Sign in to cast your vote.
		</p>
	{/if}
</div>
