<script>
	import { browser } from '$app/environment';
	import { page } from '$app/stores';
	import NpsSurveyWidget from '$lib/components/NpsSurveyWidget.svelte';
	import Toast from '$lib/components/Toast.svelte';
	import { isAuthenticated } from '$lib/stores/auth.store';
	import { handleNpsRouteChange, initNpsSession } from '$lib/stores/nps.store';
	import { syncRouteThemeColor } from '$lib/stores/themeColor';
	import '../app.css';

	$: if (browser && $page?.url?.pathname) {
		syncRouteThemeColor($page.url.pathname);
		handleNpsRouteChange($page.url.pathname);
	}

	$: if (browser && $isAuthenticated && $page?.url?.pathname) {
		void initNpsSession($page.url.pathname);
	}
</script>

<slot />
<NpsSurveyWidget />
<Toast />
