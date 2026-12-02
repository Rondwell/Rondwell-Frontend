import { read } from '$app/server';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import wasmUrl from '@resvg/resvg-wasm/index_bg.wasm?url';
import fontBoldUrl from '$lib/assets/fonts/plus-jakarta-sans/PlusJakartaSans-Bold.ttf?url';
import fontSemiBoldUrl from '$lib/assets/fonts/plus-jakarta-sans/PlusJakartaSans-SemiBold.ttf?url';
import fontMediumUrl from '$lib/assets/fonts/plus-jakarta-sans/PlusJakartaSans-Medium.ttf?url';

export interface CommunityOgCardInput {
	name: string;
	description?: string | null;
	category?: string | null;
	visibility?: string | null;
	memberCount?: number | null;
	roomCount?: number | null;
	hashtags?: string[] | null;
	themeColor?: string | null;
	kind?: 'community' | 'event-community';
}

interface CardPalette {
	bgStart: string;
	bgMid: string;
	bgEnd: string;
	orbPrimary: string;
	orbSecondary: string;
	accent: string;
	accentSoft: string;
}

const DEFAULT_PALETTE: CardPalette = {
	bgStart: '#120B2E',
	bgMid: '#2D1B7A',
	bgEnd: '#6B21A8',
	orbPrimary: '#513BE2',
	orbSecondary: '#DB3EC6',
	accent: '#A78BFA',
	accentSoft: '#F472B6'
};

const PALETTE_BY_THEME: Record<string, CardPalette> = {
	default: DEFAULT_PALETTE,
	orchid: {
		bgStart: '#22092C',
		bgMid: '#581C87',
		bgEnd: '#BE185D',
		orbPrimary: '#DB3EC6',
		orbSecondary: '#513BE2',
		accent: '#F0ABFC',
		accentSoft: '#FB7185'
	},
	midnight: DEFAULT_PALETTE,
	'light rose': {
		bgStart: '#3B0D18',
		bgMid: '#881337',
		bgEnd: '#C53635',
		orbPrimary: '#F43F5E',
		orbSecondary: '#FB923C',
		accent: '#FDA4AF',
		accentSoft: '#FDBA74'
	},
	'sky blue': {
		bgStart: '#0B1D42',
		bgMid: '#1E3A8A',
		bgEnd: '#0284C7',
		orbPrimary: '#3B82F6',
		orbSecondary: '#38BDF8',
		accent: '#7DD3FC',
		accentSoft: '#A5B4FC'
	},
	'pale green': {
		bgStart: '#07241A',
		bgMid: '#065F46',
		bgEnd: '#15803D',
		orbPrimary: '#10B981',
		orbSecondary: '#34D399',
		accent: '#6EE7B7',
		accentSoft: '#A7F3D0'
	},
	'pale pink': {
		bgStart: '#320B24',
		bgMid: '#831843',
		bgEnd: '#C32C68',
		orbPrimary: '#EC4899',
		orbSecondary: '#A855F7',
		accent: '#F9A8D4',
		accentSoft: '#D8B4FE'
	},
	'light apricot': {
		bgStart: '#2E1505',
		bgMid: '#7C2D12',
		bgEnd: '#C2410C',
		orbPrimary: '#F97316',
		orbSecondary: '#F59E0B',
		accent: '#FDBA74',
		accentSoft: '#FDE68A'
	},
	'pastel purple': {
		bgStart: '#1D0F3A',
		bgMid: '#5B21B6',
		bgEnd: '#9051B2',
		orbPrimary: '#8B5CF6',
		orbSecondary: '#EC4899',
		accent: '#DDD6FE',
		accentSoft: '#F5D0FE'
	},
	'coffee brown': {
		bgStart: '#1F1004',
		bgMid: '#4A2E13',
		bgEnd: '#78350F',
		orbPrimary: '#D97706',
		orbSecondary: '#F59E0B',
		accent: '#FDE68A',
		accentSoft: '#FDBA74'
	}
};

function resolvePalette(themeColor?: string | null): CardPalette {
	if (!themeColor) return DEFAULT_PALETTE;
	const key = themeColor.trim().toLowerCase();
	return PALETTE_BY_THEME[key] ?? DEFAULT_PALETTE;
}

let resvgReadyPromise: Promise<Uint8Array[]> | null = null;

function ensureResvgReady(): Promise<Uint8Array[]> {
	if (!resvgReadyPromise) {
		resvgReadyPromise = (async () => {
			const [wasmBuf, boldBuf, semiBuf, medBuf] = await Promise.all([
				read(wasmUrl).arrayBuffer(),
				read(fontBoldUrl).arrayBuffer(),
				read(fontSemiBoldUrl).arrayBuffer(),
				read(fontMediumUrl).arrayBuffer()
			]);
			await initWasm(wasmBuf);
			return [new Uint8Array(boldBuf), new Uint8Array(semiBuf), new Uint8Array(medBuf)];
		})().catch((err) => {
			resvgReadyPromise = null;
			throw err;
		});
	}
	return resvgReadyPromise;
}

/**
 * Strip control chars and supplementary-plane glyphs (e.g. color emojis) so
 * Resvg's embedded Latin Plus Jakarta Sans fonts never render tofu boxes.
 */
function sanitizeSvgText(raw?: string | null): string {
	if (!raw) return '';
	return raw
		.replace(/<[^>]*>/g, ' ')
		.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE00-\uFE0F\u200D]/gu, '')
		.replace(/[\u0000-\u001F\u007F]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function escapeXml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function wrapLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
	const clean = sanitizeSvgText(text);
	if (!clean) return [];
	const words = clean.split(' ');
	const lines: string[] = [];
	let current = '';

	for (const word of words) {
		const chunk = word.length > maxCharsPerLine ? word.slice(0, maxCharsPerLine - 1) + '...' : word;
		const candidate = current ? `${current} ${chunk}` : chunk;
		if (candidate.length <= maxCharsPerLine) {
			current = candidate;
		} else {
			if (current) lines.push(current);
			current = chunk;
			if (lines.length === maxLines) break;
		}
	}

	if (lines.length < maxLines && current) {
		lines.push(current);
	} else if (lines.length === maxLines && current && !lines[maxLines - 1].endsWith('...')) {
		const last = lines[maxLines - 1];
		if (clean.length > lines.join(' ').length) {
			lines[maxLines - 1] =
				last.length >= maxCharsPerLine - 2
					? `${last.slice(0, maxCharsPerLine - 3).trim()}...`
					: `${last}...`;
		}
	}

	return lines;
}

function formatCompactCount(n?: number | null): string {
	const count = Number(n ?? 0);
	if (!Number.isFinite(count) || count <= 0) return '';
	if (count >= 1000) return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
	return String(Math.round(count));
}

function buildCommunityOgSvg(input: CommunityOgCardInput): string {
	const palette = resolvePalette(input.themeColor);
	const rawName = sanitizeSvgText(input.name) || 'Rondwell Community';
	const monogram = rawName.charAt(0).toUpperCase() || 'R';
	const isEventCommunity = input.kind === 'event-community';
	const kindLabel = isEventCommunity ? 'EVENT COMMUNITY' : 'RONDWELL COMMUNITY';

	const visibility = String(input.visibility || '').toUpperCase();
	const rawCategory = sanitizeSvgText(input.category);
	const badgeLabel =
		visibility === 'PAID'
			? 'PAID · NGN'
			: visibility === 'PRIVATE'
				? 'MEMBERS ONLY'
				: rawCategory
					? rawCategory.toUpperCase()
					: '';

	// Adaptive headline typography so short and long community titles both sit crisply
	let titleSize = 56;
	let titleLineHeight = 66;
	let titleMaxChars = 16;
	if (rawName.length > 34) {
		titleSize = 40;
		titleLineHeight = 48;
		titleMaxChars = 24;
	} else if (rawName.length > 18) {
		titleSize = 48;
		titleLineHeight = 58;
		titleMaxChars = 20;
	}

	const titleLines = wrapLines(rawName, titleMaxChars, 3);
	const titleStartY = 172;
	const titleBottomY = titleStartY + (titleLines.length - 1) * titleLineHeight + 16;

	const defaultSubtitle = isEventCommunity
		? 'Live attendee discussions, polls, Q&A, and updates on Rondwell.'
		: 'Discussions, live chat rooms, polls, and connected events on Rondwell.';
	const descText = sanitizeSvgText(input.description) || defaultSubtitle;
	const descLines = wrapLines(descText, 44, 2);
	const descStartY = Math.max(titleBottomY + 22, 260);

	// Bottom metadata pills (max 3)
	const pills: string[] = [];
	const mLabel = formatCompactCount(input.memberCount);
	if (mLabel) pills.push(`${mLabel} Members`);
	const rLabel = formatCompactCount(input.roomCount);
	if (rLabel) pills.push(`${rLabel} Spaces`);
	const cleanTag = sanitizeSvgText(input.hashtags?.[0] ?? '').replace(/^#+/, '');
	if (cleanTag && pills.length < 3) pills.push(`#${cleanTag}`);
	if (pills.length === 0) {
		pills.push(isEventCommunity ? 'Live Forum & Chat' : 'Join on Rondwell');
	}
	pills.push('rondwell.com');
	const uniquePills = pills.slice(0, 3);

	let pillCursorX = 72;
	const bottomPillsSvg = uniquePills
		.map((text, idx) => {
			const w = Math.max(122, Math.min(220, text.length * 10 + 42));
			const x = pillCursorX;
			pillCursorX += w + 12;
			const dotColor =
				idx === 0 ? '#34D399' : idx === 1 ? palette.accent : palette.accentSoft;
			return `
				<g transform="translate(${x}, 516)">
					<rect width="${w}" height="42" rx="21" fill="rgba(255,255,255,0.11)" stroke="rgba(255,255,255,0.2)" stroke-width="1" />
					<circle cx="20" cy="21" r="4.5" fill="${dotColor}" />
					<text x="34" y="26.5" font-family="Plus Jakarta Sans" font-size="16" font-weight="600" fill="#FFFFFF">${escapeXml(text)}</text>
				</g>
			`;
		})
		.join('');

	const badgeWidth = badgeLabel ? Math.max(118, badgeLabel.length * 9.5 + 34) : 0;
	const isPaid = visibility === 'PAID';
	const topBadgeSvg = badgeLabel
		? `
			<g transform="translate(308, 66)">
				<rect width="${badgeWidth}" height="36" rx="18" fill="${isPaid ? '#FBBF24' : 'rgba(255,255,255,0.14)'}" stroke="${isPaid ? '#FDE68A' : 'rgba(255,255,255,0.24)'}" stroke-width="1" />
				<text x="${Math.round(badgeWidth / 2)}" y="23" text-anchor="middle" font-family="Plus Jakarta Sans" font-size="13" font-weight="700" letter-spacing="0.8" fill="${isPaid ? '#17161E' : '#FFFFFF'}">${escapeXml(badgeLabel)}</text>
			</g>
		`
		: '';

	const titleSvg = titleLines
		.map(
			(line, idx) =>
				`<text x="72" y="${titleStartY + idx * titleLineHeight}" font-family="Plus Jakarta Sans" font-size="${titleSize}" font-weight="700" letter-spacing="-1.1" fill="#FFFFFF">${escapeXml(line)}</text>`
		)
		.join('');

	const descSvg = descLines
		.map(
			(line, idx) =>
				`<text x="72" y="${descStartY + idx * 30}" font-family="Plus Jakarta Sans" font-size="21" font-weight="500" fill="rgba(255,255,255,0.82)">${escapeXml(line)}</text>`
		)
		.join('');

	return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
	<defs>
		<linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
			<stop offset="0%" stop-color="${palette.bgStart}" />
			<stop offset="52%" stop-color="${palette.bgMid}" />
			<stop offset="100%" stop-color="${palette.bgEnd}" />
		</linearGradient>
		<radialGradient id="orbA" cx="78%" cy="24%" r="55%">
			<stop offset="0%" stop-color="${palette.orbSecondary}" stop-opacity="0.48" />
			<stop offset="100%" stop-color="${palette.orbSecondary}" stop-opacity="0" />
		</radialGradient>
		<radialGradient id="orbB" cx="22%" cy="88%" r="52%">
			<stop offset="0%" stop-color="${palette.orbPrimary}" stop-opacity="0.45" />
			<stop offset="100%" stop-color="${palette.orbPrimary}" stop-opacity="0" />
		</radialGradient>
		<linearGradient id="cardGlass" x1="0%" y1="0%" x2="100%" y2="100%">
			<stop offset="0%" stop-color="rgba(255,255,255,0.2)" />
			<stop offset="100%" stop-color="rgba(255,255,255,0.06)" />
		</linearGradient>
		<linearGradient id="brandGrad" x1="0%" y1="0%" x2="100%" y2="100%">
			<stop offset="0%" stop-color="${palette.orbPrimary}" />
			<stop offset="100%" stop-color="${palette.orbSecondary}" />
		</linearGradient>
		<pattern id="dotGrid" width="24" height="24" patternUnits="userSpaceOnUse">
			<circle cx="2" cy="2" r="1.35" fill="rgba(255,255,255,0.14)" />
		</pattern>
	</defs>

	<!-- Background & Atmospheric Aurora -->
	<rect width="1200" height="630" fill="url(#bgGrad)" />
	<rect width="1200" height="630" fill="url(#orbA)" />
	<rect width="1200" height="630" fill="url(#orbB)" />
	<rect x="650" y="0" width="550" height="630" fill="url(#dotGrid)" opacity="0.65" />

	<!-- Top Left Brand & Context Pill -->
	<g transform="translate(72, 66)">
		<rect width="222" height="36" rx="18" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.22)" stroke-width="1" />
		<circle cx="19" cy="18" r="10" fill="url(#brandGrad)" />
		<text x="19" y="22.5" text-anchor="middle" font-family="Plus Jakarta Sans" font-size="12" font-weight="700" fill="#FFFFFF">R</text>
		<text x="38" y="23" font-family="Plus Jakarta Sans" font-size="13" font-weight="700" letter-spacing="0.9" fill="#FFFFFF">${escapeXml(kindLabel)}</text>
	</g>
	${topBadgeSvg}

	<!-- Community Name Headline & Tagline -->
	${titleSvg}
	${descSvg}

	<!-- Bottom Meta Chips -->
	${bottomPillsSvg}

	<!-- Right Bespoke Community Ecosystem Illustration -->
	<g>
		<!-- Orbital Concentric Rings -->
		<circle cx="930" cy="315" r="228" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" stroke-dasharray="8 8" />
		<circle cx="930" cy="315" r="168" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1.2" />

		<!-- Connector Lines Between Hub & Satellite Nodes -->
		<path d="M 830 220 C 795 190, 775 180, 765 162" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2" stroke-dasharray="5 5" />
		<path d="M 1030 218 C 1052 194, 1068 182, 1074 162" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2" stroke-dasharray="5 5" />
		<path d="M 832 415 C 805 436, 788 446, 775 458" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2" stroke-dasharray="5 5" />
		<path d="M 1032 410 C 1052 426, 1066 436, 1076 448" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2" stroke-dasharray="5 5" />

		<!-- Central Frosted Community Hub Card -->
		<g transform="translate(792, 186)">
			<rect width="276" height="252" rx="26" fill="url(#cardGlass)" stroke="rgba(255,255,255,0.32)" stroke-width="1.5" />
			<!-- Hub Header with Monogram Emblem & Live Indicator -->
			<rect x="20" y="20" width="48" height="48" rx="14" fill="url(#brandGrad)" />
			<text x="44" y="52" text-anchor="middle" font-family="Plus Jakarta Sans" font-size="24" font-weight="700" fill="#FFFFFF">${escapeXml(monogram)}</text>
			<rect x="80" y="26" width="112" height="12" rx="6" fill="rgba(255,255,255,0.85)" />
			<rect x="80" y="46" width="76" height="9" rx="4.5" fill="rgba(255,255,255,0.45)" />
			<rect x="206" y="24" width="50" height="22" rx="11" fill="rgba(16,185,129,0.22)" stroke="rgba(52,211,153,0.65)" stroke-width="1" />
			<circle cx="218" cy="35" r="4" fill="#34D399" />
			<text x="227" y="39" font-family="Plus Jakarta Sans" font-size="10.5" font-weight="700" fill="#A7F3D0">LIVE</text>

			<!-- Stylized Member Portrait Row -->
			<g transform="translate(20, 86)">
				<circle cx="18" cy="18" r="18" fill="#F472B6" stroke="#FFFFFF" stroke-width="2" />
				<circle cx="18" cy="14" r="5.5" fill="#FFFFFF" />
				<path d="M 9 28 C 9 22, 27 22, 27 28" fill="#FFFFFF" />

				<circle cx="44" cy="18" r="18" fill="#60A5FA" stroke="#FFFFFF" stroke-width="2" />
				<circle cx="44" cy="14" r="5.5" fill="#FFFFFF" />
				<path d="M 35 28 C 35 22, 53 22, 53 28" fill="#FFFFFF" />

				<circle cx="70" cy="18" r="18" fill="#34D399" stroke="#FFFFFF" stroke-width="2" />
				<circle cx="70" cy="14" r="5.5" fill="#FFFFFF" />
				<path d="M 61 28 C 61 22, 79 22, 79 28" fill="#FFFFFF" />

				<rect x="102" y="10" width="132" height="16" rx="8" fill="rgba(255,255,255,0.16)" />
				<circle cx="114" cy="18" r="4" fill="${palette.accentSoft}" />
				<rect x="124" y="15" width="94" height="6" rx="3" fill="rgba(255,255,255,0.72)" />
			</g>

			<!-- Stylized Rich Post Card Inside Hub -->
			<g transform="translate(20, 140)">
				<rect width="236" height="90" rx="16" fill="rgba(14,11,30,0.38)" stroke="rgba(255,255,255,0.18)" stroke-width="1" />
				<rect x="14" y="14" width="66" height="62" rx="10" fill="url(#brandGrad)" opacity="0.88" />
				<circle cx="34" cy="34" r="7" fill="rgba(255,255,255,0.85)" />
				<path d="M 20 68 L 38 48 L 52 60 L 64 46 L 74 68 Z" fill="rgba(255,255,255,0.9)" />
				<rect x="92" y="20" width="124" height="10" rx="5" fill="rgba(255,255,255,0.88)" />
				<rect x="92" y="38" width="106" height="7" rx="3.5" fill="rgba(255,255,255,0.52)" />
				<rect x="92" y="52" width="84" height="7" rx="3.5" fill="rgba(255,255,255,0.38)" />
				<rect x="92" y="67" width="44" height="8" rx="4" fill="${palette.accent}" opacity="0.85" />
			</g>
		</g>

		<!-- Top-Left Connected Event Calendar Node -->
		<g transform="translate(700, 96)">
			<rect width="128" height="84" rx="18" fill="url(#cardGlass)" stroke="rgba(255,255,255,0.28)" stroke-width="1.2" />
			<rect x="16" y="16" width="36" height="36" rx="10" fill="rgba(255,255,255,0.16)" />
			<rect x="16" y="16" width="36" height="11" rx="4" fill="${palette.accentSoft}" />
			<circle cx="25" cy="38" r="2.5" fill="#FFFFFF" />
			<circle cx="34" cy="38" r="2.5" fill="#FFFFFF" />
			<circle cx="43" cy="38" r="2.5" fill="#FFFFFF" />
			<rect x="62" y="22" width="48" height="8" rx="4" fill="rgba(255,255,255,0.85)" />
			<rect x="62" y="36" width="36" height="7" rx="3.5" fill="rgba(255,255,255,0.45)" />
			<rect x="16" y="62" width="94" height="7" rx="3.5" fill="rgba(255,255,255,0.32)" />
		</g>

		<!-- Top-Right Live Chat Bubble Node -->
		<g transform="translate(1012, 86)">
			<rect width="136" height="92" rx="18" fill="url(#cardGlass)" stroke="rgba(255,255,255,0.28)" stroke-width="1.2" />
			<rect x="16" y="16" width="88" height="24" rx="12" fill="rgba(255,255,255,0.22)" />
			<circle cx="30" cy="28" r="3" fill="#FFFFFF" />
			<circle cx="41" cy="28" r="3" fill="#FFFFFF" />
			<circle cx="52" cy="28" r="3" fill="#FFFFFF" />
			<rect x="34" y="50" width="86" height="24" rx="12" fill="url(#brandGrad)" />
			<rect x="48" y="59" width="54" height="6" rx="3" fill="rgba(255,255,255,0.9)" />
		</g>

		<!-- Bottom-Left Sparkle & Member Graph Node -->
		<g transform="translate(702, 434)">
			<rect width="132" height="90" rx="18" fill="url(#cardGlass)" stroke="rgba(255,255,255,0.28)" stroke-width="1.2" />
			<path d="M 38 22 L 43 36 L 57 41 L 43 46 L 38 60 L 33 46 L 19 41 L 33 36 Z" fill="${palette.accentSoft}" />
			<circle cx="88" cy="34" r="10" fill="${palette.accent}" />
			<circle cx="106" cy="54" r="8" fill="#34D399" />
			<line x1="88" y1="34" x2="106" y2="54" stroke="rgba(255,255,255,0.7)" stroke-width="2" />
			<rect x="20" y="70" width="88" height="6" rx="3" fill="rgba(255,255,255,0.5)" />
		</g>

		<!-- Bottom-Right Poll Analytics Node -->
		<g transform="translate(1004, 428)">
			<rect width="144" height="98" rx="18" fill="url(#cardGlass)" stroke="rgba(255,255,255,0.28)" stroke-width="1.2" />
			<rect x="16" y="16" width="70" height="8" rx="4" fill="rgba(255,255,255,0.85)" />
			<rect x="16" y="34" width="112" height="12" rx="6" fill="rgba(255,255,255,0.14)" />
			<rect x="16" y="34" width="86" height="12" rx="6" fill="${palette.accent}" />
			<rect x="16" y="54" width="112" height="12" rx="6" fill="rgba(255,255,255,0.14)" />
			<rect x="16" y="54" width="60" height="12" rx="6" fill="${palette.accentSoft}" />
			<rect x="16" y="74" width="112" height="12" rx="6" fill="rgba(255,255,255,0.14)" />
			<rect x="16" y="74" width="38" height="12" rx="6" fill="#34D399" />
		</g>
	</g>
</svg>`;
}

export async function renderCommunityOgPng(input: CommunityOgCardInput): Promise<Uint8Array> {
	const fontBuffers = await ensureResvgReady();
	const svg = buildCommunityOgSvg(input);
	const resvg = new Resvg(svg, {
		fitTo: { mode: 'width', value: 1200 },
		font: {
			fontBuffers,
			loadSystemFonts: false,
			defaultFontFamily: 'Plus Jakarta Sans'
		}
	});
	const rendered = resvg.render();
	try {
		return rendered.asPng();
	} finally {
		rendered.free();
		resvg.free();
	}
}
