<script lang="ts">
	import {
		adminRbac,
		hasAdminPermission,
		hasAllAdminPermissions,
		hasAnyAdminPermission
	} from '$lib/stores/adminRbac.store';

	export let permission: string = '';
	export let anyOf: string[] = [];
	export let allOf: string[] = [];

	$: allowed = (() => {
		const state = $adminRbac;
		if (permission && !hasAdminPermission(state, permission)) return false;
		if (anyOf.length > 0 && !hasAnyAdminPermission(state, anyOf)) return false;
		if (allOf.length > 0 && !hasAllAdminPermissions(state, allOf)) return false;
		return true;
	})();
</script>

{#if allowed}
	<slot />
{:else}
	<slot name="fallback" />
{/if}
