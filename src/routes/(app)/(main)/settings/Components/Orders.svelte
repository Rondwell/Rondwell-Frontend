<!--
	Orders & Tickets tab. Surfaces entry points into the attendee/customer
	order pages. Each card routes to its dedicated /account page where the
	full list + detail views live.
-->
<script lang="ts">
	import Icon from '@iconify/svelte';
	import SettingsLinkCard from './SettingsLinkCard.svelte';
</script>

<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
	<div class="mb-5 flex items-start gap-3">
		<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pink-50 text-pink-600 sm:h-10 sm:w-10">
			<Icon icon="mdi:shopping-outline" class="text-xl" />
		</div>
		<div>
			<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Orders & Tickets</h2>
			<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
				Everything you've bought on Rondwell — event tickets and marketplace orders.
			</p>
		</div>
	</div>

	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
		<SettingsLinkCard
			icon="mdi:ticket-confirmation-outline"
			title="My Tickets"
			description="View your event tickets, transfer or resell when allowed."
			href="/account/tickets?from=orders"
			iconBg="bg-pink-50"
			iconColor="text-pink-600"
		/>
		<SettingsLinkCard
			icon="mdi:basket-outline"
			title="My Purchases"
			description="Products and bookings you've bought from vendors."
			href="/account/purchases?from=orders"
			iconBg="bg-purple-50"
			iconColor="text-purple-600"
		/>
	</div>
</section>
