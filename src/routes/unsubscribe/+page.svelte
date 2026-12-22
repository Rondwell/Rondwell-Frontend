<!--
	Email unsubscribe landing.

	Every email's "Unsubscribe" link lands here with a signed token naming the
	address it was sent to. The token is the whole credential — most people an
	event mails have no Rondwell account, so nothing here can ask for a session.

	Unsubscribing stops OPTIONAL mail (reminders, follow-ups, invitations,
	announcements). Tickets, entry passes, receipts and security codes keep
	arriving, and the copy says so: a person who thinks they have switched off
	"all email" and then misses a ticket has been misled.

	The same link turns it back on, so there is an undo right here rather than
	a support ticket.
-->
<script lang="ts">
	import { page } from '$app/stores';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	const API_URL = import.meta.env.VITE_API_URL;

	let status: 'loading' | 'unsubscribed' | 'resubscribed' | 'error' = 'loading';
	let message = '';
	let working = false;

	$: token = $page.url.searchParams.get('token') ?? '';

	async function send(action: 'unsubscribe' | 'resubscribe') {
		const res = await fetch(`${API_URL}/api/v1/notifications/unsubscribe`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ token, action })
		});
		// A non-JSON body (e.g. a proxy error page) still carries a status code;
		// the default copy below covers the missing message.
		const data = await res.json().catch(() => ({}));
		return { ok: res.ok, message: (data?.message as string | undefined) ?? '' };
	}

	onMount(async () => {
		if (!token) {
			status = 'error';
			message =
				"This link is missing its unsubscribe token. Use the Unsubscribe link at the bottom of a recent email.";
			return;
		}
		try {
			const result = await send('unsubscribe');
			if (!result.ok) {
				status = 'error';
				message = result.message || 'We could not process that. The link may have expired.';
				return;
			}
			status = 'unsubscribed';
			message = result.message || "You've been unsubscribed from Rondwell's optional emails.";
		} catch {
			status = 'error';
			message = 'Network error. Please try the link again.';
		}
	});

	async function resubscribe() {
		working = true;
		try {
			const result = await send('resubscribe');
			if (result.ok) {
				status = 'resubscribed';
				message = result.message || "You're subscribed again.";
			} else {
				status = 'error';
				message = result.message || 'We could not process that. Please try again.';
			}
		} catch {
			status = 'error';
			message = 'Network error. Please try again.';
		} finally {
			working = false;
		}
	}
</script>

<svelte:head><title>Unsubscribe — Rondwell</title></svelte:head>

<div class="flex min-h-screen items-center justify-center bg-gradient-to-b from-pink-50 via-white to-white p-4">
	<div class="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm">
		{#if status === 'loading'}
			<div class="flex flex-col items-center text-center">
				<Icon icon="mdi:email-outline" class="text-5xl text-gray-300" />
				<p class="mt-4 text-sm text-gray-500">Processing your request…</p>
			</div>
		{:else if status === 'unsubscribed'}
			<div class="flex flex-col items-center text-center">
				<div class="flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
					<Icon icon="mdi:email-off-outline" class="text-3xl text-green-600" />
				</div>
				<h1 class="mt-4 text-xl font-semibold text-gray-900">Unsubscribed</h1>
				<p class="mt-2 text-sm text-gray-600">{message}</p>
				<p class="mt-3 text-xs text-gray-400">
					You'll still receive your tickets, entry passes, receipts and security emails.
				</p>
				<a
					href="/"
					class="mt-6 inline-flex min-h-[44px] items-center rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
				>
					Go home
				</a>
				<button
					type="button"
					on:click={resubscribe}
					disabled={working}
					class="mt-3 text-xs font-medium text-gray-500 underline hover:text-gray-700 disabled:cursor-not-allowed disabled:opacity-60"
				>
					{working ? 'One moment…' : 'Unsubscribed by mistake? Resubscribe'}
				</button>
			</div>
		{:else if status === 'resubscribed'}
			<div class="flex flex-col items-center text-center">
				<div class="flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
					<Icon icon="mdi:email-check-outline" class="text-3xl text-green-600" />
				</div>
				<h1 class="mt-4 text-xl font-semibold text-gray-900">You're subscribed again</h1>
				<p class="mt-2 text-sm text-gray-600">{message}</p>
				<a
					href="/"
					class="mt-6 inline-flex min-h-[44px] items-center rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
				>
					Go home
				</a>
			</div>
		{:else}
			<div class="flex flex-col items-center text-center">
				<div class="flex h-14 w-14 items-center justify-center rounded-full bg-red-100">
					<Icon icon="mdi:alert-circle-outline" class="text-3xl text-red-600" />
				</div>
				<h1 class="mt-4 text-xl font-semibold text-gray-900">Couldn't unsubscribe</h1>
				<p class="mt-2 text-sm text-gray-600">{message}</p>
				<a
					href="/help-center?topic=email-preferences"
					class="mt-6 inline-flex min-h-[44px] items-center rounded-md border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
				>
					Contact support
				</a>
			</div>
		{/if}
	</div>
</div>
