<script>
	import { browser } from '$app/environment';
	import { page } from '$app/stores';
	import EdgePanel from '$lib/components/EdgePanel.svelte';
	import { trackPageView } from '$lib/services/track.services';
	import Footer from './components/Footer.svelte';

	// Site-wide page views for the marketing surface. Tracking from the layout
	// rather than per-page means every public route counts — including ones
	// added later — which is what makes "how many visitors" answerable.
	// Cookieless and queued/debounced in track.services; never blocks nav.
	let lastTracked = '';
	$: if (browser && $page?.url?.pathname && $page.url.pathname !== lastTracked) {
		lastTracked = $page.url.pathname;
		trackPageView(lastTracked);
	}
</script>

<div class="flex min-h-screen flex-col">
	<main class="flex-1 bg-[#F4F5F6]">
		<slot />
	</main>

	<Footer />
</div>

<!-- Contextual quick-help launcher. Scoped to the marketing site rather than
     the root layout so it never appears over /hq, /embed or the app shell. -->
<EdgePanel />
