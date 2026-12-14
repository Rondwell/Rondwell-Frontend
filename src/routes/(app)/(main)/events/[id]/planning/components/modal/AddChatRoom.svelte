<!--
	UNUSED — not imported anywhere.

	Despite the name, this creates an *event room* (event service) rather than a
	community chat channel (community service). Do not wire it up as-is: the
	real "add a chat channel" path is `createCommunityRoom()` in
	`$lib/services/community.services.ts`, which is what the Community planning
	tab and the public event page both use. A room's chat channel is provisioned
	through `syncRoomCommunityChannel()` in `$lib/services/roomChat.ts`.
-->
<script lang="ts">
	import { modal } from '$lib/actions/modal';
	import { createEventRoom } from '$lib/services/event.services';
	import Icon from '@iconify/svelte';
	import { createEventDispatcher } from 'svelte';

	const dispatch = createEventDispatcher();

	export let open = false;
	export let eventId = '';

	let name = '';
	let description = '';
	let saving = false;
	let error = '';

	$: if (open) { name = ''; description = ''; error = ''; }

	function close() {
		if (saving) return;
		open = false;
	}

	async function handleSave() {
		if (!name.trim()) { error = 'Room name is required'; return; }
		saving = true; error = '';
		try {
			await createEventRoom(eventId, { name: name.trim(), description: description.trim() || undefined, communityChatEnabled: true });
			dispatch('saved');
			open = false;
		} catch (e: any) { error = e.message || 'Failed to create chat room'; }
		finally { saving = false; }
	}
</script>

{#if open}
<div
	use:modal={{ onClose: close, closeOnEscape: !saving, initialFocus: '#add-chat-room-name', disabled: saving }}
	class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3"
	role="dialog"
	aria-modal="true"
	aria-labelledby="add-chat-room-title"
>
<button type="button" data-modal-backdrop tabindex="-1" class="fixed inset-0 cursor-default" aria-label="Close dialog" disabled={saving} on:click={close}></button>
<div class="relative z-10 w-full max-w-md overflow-hidden rounded-xl bg-[#F4F5F6] shadow-xl">
	<div class="space-y-5 px-6 py-6">
		<!-- Icon -->
		<div class="flex h-14 w-14 items-center justify-center rounded-lg bg-[#E0F5DF]">
			<img src="/chatroom.svg" alt="" class="h-8 w-8" />
		</div>

		<h2 id="add-chat-room-title" class="text-2xl font-semibold text-gray-900">Add New Room</h2>

		{#if error}<p class="rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</p>{/if}

		<!-- Room Name -->
		<div>
			<label for="add-chat-room-name" class="mb-1 flex items-center gap-1 text-sm font-medium text-gray-900">Room Name <Icon icon="mdi:information-outline" width="14" class="text-gray-400" /></label>
			<input id="add-chat-room-name" type="text" bind:value={name} placeholder="e.g., General Chat, Help Desk" class="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-800 placeholder-gray-400 focus:border-gray-400 focus:outline-none" />
		</div>

		<!-- Room Description -->
		<div>
			<label for="add-chat-room-description" class="mb-1 flex items-center gap-1 text-sm font-medium text-gray-900">Room Description <Icon icon="mdi:information-outline" width="14" class="text-gray-400" /></label>
			<div class="relative">
				<textarea id="add-chat-room-description" bind:value={description} placeholder="e.g., Open discussion for all topics" rows="3" maxlength="100" class="w-full resize-none rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-800 placeholder-gray-400 focus:border-gray-400 focus:outline-none"></textarea>
				<span class="absolute right-3 bottom-3 text-xs text-gray-400">{description.length}/100</span>
			</div>
			<p class="mt-1 flex items-center gap-1 text-xs text-gray-500"><Icon icon="mdi:information-outline" width="12" class="text-gray-400" /> You can describe your room briefly.</p>
		</div>

		<!-- Save Button -->
		<button type="button" on:click={handleSave} disabled={saving} class="w-full rounded-lg bg-gray-900 py-3 text-center font-medium text-white disabled:opacity-50">
			{saving ? 'Creating...' : 'Add New Room'}
		</button>
	</div>
</div>
</div>
{/if}
