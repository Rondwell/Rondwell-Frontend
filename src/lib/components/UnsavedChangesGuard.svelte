<script lang="ts">
	/**
	 * Drop-in guard against losing work on long forms.
	 *
	 *   <UnsavedChangesGuard dirty={isDirty} onDiscard={() => draft.clear()} />
	 *
	 * Covers both ways work disappears:
	 *   - In-app SvelteKit navigation (sidebar tap, back button, `goto`) is
	 *     intercepted with `beforeNavigate` and routed through an in-app modal
	 *     rather than a browser `confirm()`.
	 *   - Tab close / reload / external link is covered by `beforeunload`,
	 *     which can only ever show the browser's own generic prompt.
	 *
	 * Browser back deserves a note: `beforeNavigate` can cancel a popstate, and
	 * SvelteKit restores the URL for us, so the user stays put with the modal up.
	 */
	import { beforeNavigate, goto } from '$app/navigation';
	import { DEFAULT_THEME, type Color } from '$lib/utils/colors';
	import { portal } from '$lib/utils/portal';
	import { modal } from '$lib/actions/modal';
	import Icon from '@iconify/svelte';

	interface Props {
		/** True while the form holds work that isn't persisted server-side. */
		dirty?: boolean;
		/** Turn the whole guard off (e.g. mid-submit, or after a successful save). */
		enabled?: boolean;
		title?: string;
		message?: string;
		stayLabel?: string;
		leaveLabel?: string;
		themeColor?: Color;
		/** Fired when the user confirms leaving — clear drafts here if desired. */
		onDiscard?: () => void;
		/** Fired when the user chooses to stay. */
		onStay?: () => void;
	}

	let {
		dirty = false,
		enabled = true,
		title = 'Leave without saving?',
		message = 'You have unsaved changes on this page. If you leave now, your progress here will be lost.',
		stayLabel = 'Keep editing',
		leaveLabel = 'Discard & leave',
		themeColor = DEFAULT_THEME,
		onDiscard,
		onStay,
	}: Props = $props();

	let open = $state(false);
	/** Destination captured from the cancelled navigation, replayed on confirm. */
	let pendingUrl = $state<string | null>(null);
	/** Set while we replay the navigation the user just approved. */
	let bypass = $state(false);

	const active = $derived(enabled && dirty);

	beforeNavigate((nav) => {
		if (bypass) {
			bypass = false;
			return;
		}
		if (!active) return;
		// A full page unload is beforeunload's job — it cannot be modal-ed.
		if (nav.type === 'leave') return;
		if (!nav.to?.url) return;

		nav.cancel();
		pendingUrl = nav.to.url.href;
		open = true;
	});

	function stay() {
		open = false;
		pendingUrl = null;
		onStay?.();
	}

	async function leave() {
		const target = pendingUrl;
		open = false;
		pendingUrl = null;
		onDiscard?.();
		bypass = true;
		if (target) {
			await goto(target);
		} else {
			history.back();
		}
		// If the navigation was itself cancelled upstream, don't strand the flag.
		bypass = false;
	}

	function handleBeforeUnload(event: BeforeUnloadEvent) {
		if (!active) return;
		event.preventDefault();
		// Legacy browsers key off returnValue; modern ones show their own copy.
		event.returnValue = '';
		return '';
	}
</script>

<svelte:window onbeforeunload={handleBeforeUnload} />

{#if open}
	<div
		use:portal
		use:modal={{ onClose: stay, initialFocus: '[data-guard-stay]' }}
		class="fixed inset-0 z-[980] flex items-end justify-center p-0 sm:items-center sm:p-4"
		role="alertdialog"
		aria-modal="true"
		aria-labelledby="unsaved-guard-title"
		aria-describedby="unsaved-guard-message"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			class="absolute inset-0 bg-black/50 backdrop-blur-sm"
			aria-label="Keep editing"
			onclick={stay}
		></button>

		<div
			class="relative z-10 w-full max-w-md overflow-hidden rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-[26px] sm:p-6"
			style="background-color: {themeColor.bg}; border: 1px solid {themeColor.toggle}; color: {themeColor.text};"
		>
			<div class="mx-auto mb-3 h-1 w-10 rounded-full bg-black/15 sm:hidden" aria-hidden="true"></div>

			<div class="mb-3 flex items-center gap-3">
				<div
					class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600"
				>
					<Icon icon="mdi:content-save-alert-outline" width="22" />
				</div>
				<h3 id="unsaved-guard-title" class="text-base font-semibold" style="color: {themeColor.text};">
					{title}
				</h3>
			</div>

			<p id="unsaved-guard-message" class="text-sm leading-relaxed" style="color: {themeColor.lightText};">
				{message}
			</p>

			<div class="mt-6 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end">
				<button
					type="button"
					data-guard-stay
					class="min-h-[44px] rounded-xl px-5 py-2 text-base font-semibold transition-opacity hover:opacity-90 sm:text-sm"
					style="background-color: {themeColor.button}; color: {themeColor.buttonText};"
					onclick={stay}
				>
					{stayLabel}
				</button>
				<button
					type="button"
					class="min-h-[44px] rounded-xl px-4 py-2 text-base font-medium transition-opacity hover:opacity-80 sm:text-sm sm:order-first"
					style="background-color: {themeColor.smallCover}; color: {themeColor.text};"
					onclick={leave}
				>
					{leaveLabel}
				</button>
			</div>
		</div>
	</div>
{/if}
