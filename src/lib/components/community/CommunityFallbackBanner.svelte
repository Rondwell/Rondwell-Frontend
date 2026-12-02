<script lang="ts">
	export let name: string;
	export let category: string = 'Community';
	export let themeColor: string = 'Default';
	export let variant: 'hero' | 'card' = 'hero';
	export let showTitle: boolean = true;

	interface BannerPalette {
		bg: string;
		orbA: string;
		orbB: string;
		accent: string;
	}

	const PALETTES: Record<string, BannerPalette> = {
		default: {
			bg: 'linear-gradient(135deg, #130B32 0%, #311D84 52%, #7625A8 100%)',
			orbA: '#DB3EC6',
			orbB: '#513BE2',
			accent: '#C4B5FD'
		},
		orchid: {
			bg: 'linear-gradient(135deg, #240A32 0%, #611E8E 52%, #C42B76 100%)',
			orbA: '#F472B6',
			orbB: '#513BE2',
			accent: '#F5D0FE'
		},
		'sky blue': {
			bg: 'linear-gradient(135deg, #0B1F48 0%, #1E40AF 52%, #0284C7 100%)',
			orbA: '#38BDF8',
			orbB: '#3B82F6',
			accent: '#BAE6FD'
		},
		'pale green': {
			bg: 'linear-gradient(135deg, #06281D 0%, #065F46 54%, #16A34A 100%)',
			orbA: '#34D399',
			orbB: '#10B981',
			accent: '#A7F3D0'
		},
		'light rose': {
			bg: 'linear-gradient(135deg, #3D0D1A 0%, #9F1239 54%, #DC2626 100%)',
			orbA: '#FB7185',
			orbB: '#F43F5E',
			accent: '#FECDD3'
		},
		'pale pink': {
			bg: 'linear-gradient(135deg, #350B26 0%, #9D174D 54%, #DB2777 100%)',
			orbA: '#F472B6',
			orbB: '#A855F7',
			accent: '#FBCFE8'
		},
		'light apricot': {
			bg: 'linear-gradient(135deg, #321606 0%, #9A3412 54%, #EA580C 100%)',
			orbA: '#FDBA74',
			orbB: '#F97316',
			accent: '#FED7AA'
		},
		'pastel purple': {
			bg: 'linear-gradient(135deg, #1E0F3D 0%, #5B21B6 54%, #9333EA 100%)',
			orbA: '#E879F9',
			orbB: '#7C3AED',
			accent: '#DDD6FE'
		},
		'coffee brown': {
			bg: 'linear-gradient(135deg, #211104 0%, #4A2E13 54%, #92400E 100%)',
			orbA: '#F59E0B',
			orbB: '#D97706',
			accent: '#FDE68A'
		}
	};

	const uid = Math.random().toString(36).slice(2, 8);
	$: cleanName = (name || 'Rondwell Community').trim();
	$: monogram = cleanName.charAt(0).toUpperCase() || 'C';
	$: palette = PALETTES[(themeColor || 'default').trim().toLowerCase()] ?? PALETTES.default;
</script>

<div
	class="relative h-full w-full overflow-hidden select-none"
	style={`background: ${palette.bg};`}
	data-community-fallback-banner={variant}
>
	<!-- Soft aurora light fields -->
	<div
		class="pointer-events-none absolute -top-12 -right-8 h-48 w-48 rounded-full opacity-45 blur-3xl sm:h-64 sm:w-64"
		style={`background: ${palette.orbA};`}
	></div>
	<div
		class="pointer-events-none absolute -bottom-16 -left-8 h-44 w-44 rounded-full opacity-40 blur-3xl sm:h-56 sm:w-56"
		style={`background: ${palette.orbB};`}
	></div>

	<!-- Precision dot grid -->
	<div
		class="pointer-events-none absolute inset-0 opacity-20"
		style="background-image: radial-gradient(rgba(255,255,255,0.8) 1px, transparent 1px); background-size: 16px 16px;"
	></div>

	<!-- Connected Community Vector Illustration (right side) -->
	<svg
		viewBox="0 0 420 220"
		preserveAspectRatio="xMidYMid meet"
		aria-hidden="true"
		class={variant === 'hero'
			? 'pointer-events-none absolute -right-16 bottom-0 h-full w-auto opacity-45 sm:right-4 sm:h-[112%] sm:opacity-90'
			: 'pointer-events-none absolute -right-12 top-0 h-full w-auto opacity-45 sm:-right-4 sm:opacity-85'}
	>
		<defs>
			<linearGradient id={`cb-glass-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
				<stop offset="0%" stop-color="rgba(255,255,255,0.24)" />
				<stop offset="100%" stop-color="rgba(255,255,255,0.06)" />
			</linearGradient>
			<linearGradient id={`cb-pill-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
				<stop offset="0%" stop-color={palette.orbB} />
				<stop offset="100%" stop-color={palette.orbA} />
			</linearGradient>
		</defs>

		<!-- Concentric orbital rings -->
		<circle
			cx="255"
			cy="115"
			r="98"
			fill="none"
			stroke="rgba(255,255,255,0.12)"
			stroke-width="1.2"
			stroke-dasharray="5 5"
		/>
		<circle cx="255" cy="115" r="68" fill="none" stroke="rgba(255,255,255,0.15)" stroke-width="1" />

		<!-- Dashed connector lines -->
		<path
			d="M 192 84 C 170 72, 158 64, 148 54"
			fill="none"
			stroke="rgba(255,255,255,0.28)"
			stroke-width="1.5"
			stroke-dasharray="4 4"
		/>
		<path
			d="M 318 82 C 338 68, 350 60, 360 52"
			fill="none"
			stroke="rgba(255,255,255,0.28)"
			stroke-width="1.5"
			stroke-dasharray="4 4"
		/>
		<path
			d="M 316 146 C 336 160, 348 168, 360 176"
			fill="none"
			stroke="rgba(255,255,255,0.28)"
			stroke-width="1.5"
			stroke-dasharray="4 4"
		/>

		<!-- Central Hub Glass Card -->
		<g transform="translate(184, 52)">
			<rect
				width="144"
				height="126"
				rx="16"
				fill={`url(#cb-glass-${uid})`}
				stroke="rgba(255,255,255,0.34)"
				stroke-width="1.2"
			/>
			<rect x="12" y="12" width="28" height="28" rx="8" fill={`url(#cb-pill-${uid})`} />
			<text
				x="26"
				y="31"
				text-anchor="middle"
				font-size="14"
				font-weight="700"
				fill="#FFFFFF"
				font-family="system-ui, -apple-system, sans-serif"
			>
				{monogram}
			</text>
			<rect x="48" y="16" width="60" height="7" rx="3.5" fill="rgba(255,255,255,0.85)" />
			<rect x="48" y="28" width="42" height="5" rx="2.5" fill="rgba(255,255,255,0.45)" />

			<!-- Member portrait circles -->
			<g transform="translate(12, 50)">
				<circle cx="10" cy="10" r="10" fill="#F472B6" stroke="#FFFFFF" stroke-width="1.4" />
				<circle cx="10" cy="8" r="3" fill="#FFFFFF" />
				<path d="M 5 16 C 5 12.5, 15 12.5, 15 16" fill="#FFFFFF" />

				<circle cx="24" cy="10" r="10" fill="#60A5FA" stroke="#FFFFFF" stroke-width="1.4" />
				<circle cx="24" cy="8" r="3" fill="#FFFFFF" />
				<path d="M 19 16 C 19 12.5, 29 12.5, 29 16" fill="#FFFFFF" />

				<circle cx="38" cy="10" r="10" fill="#34D399" stroke="#FFFFFF" stroke-width="1.4" />
				<circle cx="38" cy="8" r="3" fill="#FFFFFF" />
				<path d="M 33 16 C 33 12.5, 43 12.5, 43 16" fill="#FFFFFF" />

				<rect x="56" y="5" width="64" height="10" rx="5" fill="rgba(255,255,255,0.18)" />
			</g>

			<!-- Stylized rich post preview block -->
			<rect
				x="12"
				y="78"
				width="120"
				height="36"
				rx="9"
				fill="rgba(14,11,30,0.34)"
				stroke="rgba(255,255,255,0.16)"
				stroke-width="0.9"
			/>
			<rect x="20" y="85" width="24" height="22" rx="5" fill={`url(#cb-pill-${uid})`} />
			<rect x="52" y="88" width="68" height="5.5" rx="2.75" fill="rgba(255,255,255,0.85)" />
			<rect x="52" y="98" width="50" height="4.5" rx="2.25" fill="rgba(255,255,255,0.45)" />
		</g>

		<!-- Top-Left Calendar Satellite -->
		<g transform="translate(106, 22)">
			<rect
				width="58"
				height="44"
				rx="10"
				fill={`url(#cb-glass-${uid})`}
				stroke="rgba(255,255,255,0.28)"
				stroke-width="1"
			/>
			<rect x="10" y="10" width="20" height="20" rx="5" fill="rgba(255,255,255,0.18)" />
			<rect x="10" y="10" width="20" height="6" rx="2.5" fill={palette.orbA} />
			<rect x="36" y="13" width="14" height="4.5" rx="2" fill="rgba(255,255,255,0.8)" />
			<rect x="36" y="21" width="10" height="4" rx="2" fill="rgba(255,255,255,0.45)" />
		</g>

		<!-- Top-Right Chat Satellite -->
		<g transform="translate(336, 20)">
			<rect
				width="66"
				height="48"
				rx="10"
				fill={`url(#cb-glass-${uid})`}
				stroke="rgba(255,255,255,0.28)"
				stroke-width="1"
			/>
			<rect x="10" y="10" width="38" height="12" rx="6" fill="rgba(255,255,255,0.24)" />
			<rect x="18" y="26" width="38" height="12" rx="6" fill={`url(#cb-pill-${uid})`} />
		</g>

		<!-- Bottom-Right Poll Bars Satellite -->
		<g transform="translate(334, 152)">
			<rect
				width="70"
				height="48"
				rx="10"
				fill={`url(#cb-glass-${uid})`}
				stroke="rgba(255,255,255,0.28)"
				stroke-width="1"
			/>
			<rect x="10" y="11" width="44" height="6" rx="3" fill={palette.accent} />
			<rect x="10" y="21" width="30" height="6" rx="3" fill={palette.orbA} />
			<rect x="10" y="31" width="20" height="6" rx="3" fill="#34D399" />
		</g>
	</svg>

	<!-- Community Name Overlay Typography (left side) -->
	{#if showTitle}
		<div
			class={variant === 'hero'
				? 'relative z-10 flex h-full max-w-[62%] flex-col justify-start px-5 pt-4 pb-8 sm:max-w-[60%] sm:px-8 sm:pt-7'
				: 'relative z-10 flex h-full max-w-[62%] flex-col justify-center px-4 pb-5'}
		>
			<div class="inline-flex w-fit items-center gap-1.5 rounded-full border border-white/25 bg-white/12 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-white/95 uppercase backdrop-blur-xs">
				<span class="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
				{category || 'Community'}
			</div>
			<p
				class={variant === 'hero'
					? 'mt-2 line-clamp-2 text-lg font-extrabold tracking-tight text-white drop-shadow-sm sm:text-2xl'
					: 'mt-1.5 line-clamp-2 text-sm font-extrabold tracking-tight text-white drop-shadow-sm'}
			>
				{cleanName}
			</p>
		</div>
	{/if}
</div>
