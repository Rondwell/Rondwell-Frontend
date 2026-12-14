<script lang="ts">
	import { modal } from '$lib/actions/modal';

	export let open = false;
	export let email = '';

	function close() {
		open = false;
	}
</script>

{#if open}
	<!--
		No fake sends: there is no endpoint that re-sends an attendee's
		confirmation email, so this dialog says so. It used to log to the
		console and close as if it had sent. The attendee modals no longer open
		it; wire a real "Resend" here once the backend supports one.
	-->
	<div
		use:modal={{ onClose: close }}
		class="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-3"
		role="dialog"
		aria-modal="true"
		aria-labelledby="resend-email-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			on:click={close}
		></button>
		<div class="relative z-10 w-full max-w-md overflow-hidden rounded-xl bg-[#F4F5F6] shadow-xl">
			<div class="space-y-4 px-6 py-6">
				<!-- Icon -->
				<div class="flex h-14 w-14 items-center justify-center rounded-full bg-[#EFF0F0]">
					<img src="/resend email.svg" alt="" class="h-9 w-9" />
				</div>

				<h2 id="resend-email-title" class="text-xl font-semibold text-gray-900">Resend Confirmation Email</h2>
				<p class="text-sm leading-snug text-[#8E8E90]">
					Resending the confirmation email from the dashboard isn't available yet.
					{#if email}
						To reach this guest now, email them directly at <span class="font-medium text-gray-700">{email}</span>.
					{/if}
				</p>

				<div class="flex gap-3">
					<button
						type="button"
						class="min-h-[44px] flex-1 rounded-lg bg-[#F0F1F1] py-3 text-center font-medium text-[#727375] transition hover:bg-gray-200"
						on:click={close}
					>
						Close
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
