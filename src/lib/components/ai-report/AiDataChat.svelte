<!--
	Ask one question about your analytics.

	Deliberately NOT a threaded chat. Each request sends the entity's analytics
	and the question and nothing else — the server keeps no conversation — so a
	transcript would imply the assistant remembers the previous turn when it
	does not, and users would write follow-ups like "and for VIP?" that cannot
	work. One question and its answer at a time is the honest shape.
-->
<script lang="ts">
	import Icon from '@iconify/svelte';
	import { untrack } from 'svelte';
	import { toast } from '$lib/stores/toast.store';
	import { accentStyle } from '$lib/ai-report/theme';
	import { copyReport } from '$lib/ai-report/reportActions';
	import {
		AI_CHAT_QUESTION_MAX,
		type AiAccent,
		type AiAppearance,
		type AiEntityType,
		type AiReportsApi
	} from '$lib/ai-report/types';
	import { aiReportsApi } from '$lib/services/aiReports.services';
	import {
		cardClass,
		cardTitleClass,
		darkButtonClass,
		inputClass,
		mutedClass,
		panelClass,
		secondaryButtonClass
	} from '$lib/ai-report/ui';
	import AiReportDocument from './AiReportDocument.svelte';

	interface Props {
		entityType: AiEntityType;
		entityId: string;
		appearance?: AiAppearance;
		accent?: AiAccent;
		title?: string;
		placeholder?: string;
		api?: AiReportsApi;
	}

	let {
		entityType,
		entityId,
		appearance = 'classic',
		accent = 'blue',
		title = 'Chat with Your Data',
		placeholder = '',
		api = aiReportsApi
	}: Props = $props();

	const SUGGESTIONS: Record<AiEntityType, string[]> = {
		event: [
			'What is my check-in rate?',
			'Which ticket type is selling best?',
			'Where are my registrations coming from?'
		],
		collection: [
			'How fast are subscribers growing?',
			'Which event performed best?',
			'What is my subscriber churn rate?'
		],
		vendor: [
			'Which product earns the most?',
			'How many orders are still pending?',
			'Which events drive my sales?'
		],
		exhibitor: [
			'How many leads did I capture?',
			'Which event gave the best booth traffic?',
			'What is my cost per lead?'
		],
		speaker: [
			'How many events have I spoken at?',
			'What is my audience reach?',
			'Which sessions drew the biggest crowd?'
		]
	};

	const PLACEHOLDERS: Record<AiEntityType, string> = {
		event: 'Ask a question about your event analytics...',
		collection: 'Ask about your collection analytics...',
		vendor: 'Ask about your vendor analytics...',
		exhibitor: 'Ask about your exhibitor analytics...',
		speaker: 'Ask about your speaking analytics...'
	};

	let question = $state('');
	let askedQuestion = $state('');
	let answer = $state('');
	let loading = $state(false);
	let error = $state('');
	let requestToken = $state(0);

	const fieldId = $props.id();
	const currentKey = $derived(`${entityType}:${entityId}`);
	const canAsk = $derived(!!entityId && !loading && question.trim().length > 0);

	// A question asked about one entity must never show as an answer about
	// another — the portals resolve their profile id asynchronously and the
	// organizer pages are reused across event ids.
	$effect(() => {
		const key = currentKey;
		untrack(() => {
			requestToken += 1;
			question = '';
			askedQuestion = '';
			answer = '';
			error = '';
			loading = false;
		});
		return () => {
			void key;
		};
	});

	async function ask(text: string) {
		const trimmed = text.trim();
		if (!trimmed || loading || !entityId) return;
		const token = requestToken;
		loading = true;
		error = '';
		askedQuestion = trimmed;

		const result = await api.ask(entityType, entityId, trimmed.slice(0, AI_CHAT_QUESTION_MAX));
		if (token !== requestToken) return;
		loading = false;

		if (!result.ok) {
			// Never assigned to `answer`: an error rendered as an answer is how
			// the old pages told users the AI had "replied" with "Please sign in".
			error = result.error;
			return;
		}
		answer = result.data.answer;
		question = '';
	}

	async function copyAnswer() {
		const how = await copyReport(answer);
		if (how === 'failed') toast.error("The answer couldn't be copied.");
		else toast.success('Answer copied');
	}
</script>

<div class="ai-chat {cardClass(appearance)}" style={accentStyle(accent)}>
	<h3 class="{cardTitleClass(appearance)} mb-3">{title}</h3>

	<form
		class="flex flex-wrap gap-2"
		onsubmit={(e) => {
			e.preventDefault();
			void ask(question);
		}}
	>
		<label class="sr-only" for={fieldId}>Ask a question about your analytics</label>
		<input
			id={fieldId}
			type="text"
			bind:value={question}
			maxlength={AI_CHAT_QUESTION_MAX}
			placeholder={placeholder || PLACEHOLDERS[entityType]}
			class="{inputClass(appearance)} min-w-0 flex-1"
			disabled={!entityId}
		/>
		<button type="submit" class={darkButtonClass(appearance)} disabled={!canAsk} aria-busy={loading}>
			{#if loading}
				<span class="spinner" aria-hidden="true"></span>
				Asking…
			{:else}
				Ask
			{/if}
		</button>
	</form>

	{#if !answer && !loading && !error}
		<div class="mt-3 flex flex-wrap gap-2">
			{#each SUGGESTIONS[entityType] as suggestion (suggestion)}
				<button
					type="button"
					class="chip"
					disabled={!entityId}
					onclick={() => {
						question = suggestion;
						void ask(suggestion);
					}}
				>
					{suggestion}
				</button>
			{/each}
		</div>
	{/if}

	{#if loading}
		<div class="mt-4 {panelClass(appearance)} answer-panel" aria-hidden="true">
			<div class="sk sk-line"></div>
			<div class="sk sk-line"></div>
			<div class="sk sk-line short"></div>
		</div>
		<p class="sr-only" role="status">Looking at your data…</p>
	{:else if error}
		<div
			role="alert"
			class="mt-4 flex items-start gap-2 {panelClass(
				appearance
			)} border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
		>
			<Icon icon="solar:danger-triangle-bold" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
			<span>
				{error}
				{#if askedQuestion}
					<button type="button" class="ml-1 underline" onclick={() => void ask(askedQuestion)}>
						Try again
					</button>
				{/if}
			</span>
		</div>
	{:else if answer}
		<div class="mt-4">
			{#if askedQuestion}
				<!-- The input is cleared on success, so the question is repeated here
				     or the answer loses its context. -->
				<p class="asked">
					<Icon icon="solar:question-circle-bold" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<span>{askedQuestion}</span>
				</p>
			{/if}
			<div class="{panelClass(appearance)} answer-panel">
				<AiReportDocument content={answer} variant="plain" {accent} />
			</div>
			<div class="mt-2 flex justify-end">
				<button type="button" class={secondaryButtonClass(appearance)} onclick={() => void copyAnswer()}>
					<Icon icon="solar:copy-bold" class="h-3.5 w-3.5" aria-hidden="true" />
					Copy
				</button>
			</div>
		</div>
	{:else if !entityId}
		<p class="mt-3 text-xs {mutedClass(appearance)}">
			Your analytics are still loading. Questions will be available in a moment.
		</p>
	{/if}
</div>

<style>
	:global(.ai-chat .ai-input:focus) {
		border-color: var(--ai-accent);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--ai-accent) 18%, transparent);
	}

	:global(.ai-chat .ai-secondary:focus-visible) {
		outline: 2px solid var(--ai-accent);
		outline-offset: 2px;
	}

	.chip {
		min-height: 36px;
		border-radius: 999px;
		border: 1px solid var(--ai-accent-line);
		background: var(--ai-accent-soft);
		padding: 6px 12px;
		font-size: 12px;
		font-weight: 500;
		color: var(--ai-accent-ink);
		transition: filter 140ms ease;
	}

	.chip:hover:not(:disabled) {
		filter: brightness(0.97);
	}

	.chip:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.chip:focus-visible {
		outline: 2px solid var(--ai-accent);
		outline-offset: 2px;
	}

	.asked {
		display: flex;
		align-items: flex-start;
		gap: 6px;
		margin: 0 0 8px;
		font-size: 12.5px;
		font-weight: 600;
		color: #5f5c6d;
	}

	.answer-panel {
		background: #faf9fc;
		border: 1px solid #efedf5;
		padding: 16px 18px;
	}

	.spinner {
		width: 13px;
		height: 13px;
		border: 2px solid rgba(255, 255, 255, 0.45);
		border-top-color: #ffffff;
		border-radius: 50%;
		animation: ai-chat-spin 0.7s linear infinite;
	}

	@keyframes ai-chat-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.sk {
		height: 12px;
		margin-bottom: 10px;
		border-radius: 6px;
		background: linear-gradient(90deg, #f1eff6 25%, #e7e4f0 37%, #f1eff6 63%);
		background-size: 400% 100%;
		animation: ai-chat-shimmer 1.4s ease infinite;
	}

	.sk:last-child {
		margin-bottom: 0;
	}

	.sk-line.short {
		width: 64%;
	}

	@keyframes ai-chat-shimmer {
		0% {
			background-position: 100% 50%;
		}
		100% {
			background-position: 0 50%;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.sk,
		.spinner {
			animation: none;
		}
	}
</style>
