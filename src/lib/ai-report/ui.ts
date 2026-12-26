/**
 * Chrome shared by the AI components.
 *
 * These components drop into two visually different hosts — the organizer
 * dashboards (flat white cards, square-ish radii, solid buttons) and the
 * participant portals (translucent cards, pill controls, gradient buttons) —
 * and they have to look native in both. Collecting the class strings here is
 * what stops the two appearances drifting apart across five files.
 *
 * Accent colour cannot live here: Tailwind generates classes by scanning
 * source text, so `bg-[${accent}]` never exists at runtime. Anything
 * accent-dependent is a `var(--ai-*)` custom property from `theme.ts`, set via
 * `accentStyle()` on a component root and read by that component's scoped CSS.
 */
import type { AiAppearance } from './types';

export function cardClass(appearance: AiAppearance): string {
	return appearance === 'glass'
		? 'rounded-3xl border border-white/85 bg-white/88 p-5 shadow-xs backdrop-blur-md sm:p-6'
		: 'rounded-xl bg-white p-5 shadow-sm sm:p-6';
}

export function cardTitleClass(appearance: AiAppearance): string {
	return appearance === 'glass'
		? 'text-base font-bold text-[#17161E]'
		: 'text-lg font-medium text-gray-900';
}

export function mutedClass(appearance: AiAppearance): string {
	return appearance === 'glass' ? 'text-[#878495]' : 'text-gray-500';
}

/**
 * The primary action. `min-h-[40px]` on both: the portals' own buttons are
 * 32px tall, which is below the comfortable touch target these controls need
 * on a phone.
 */
export function primaryButtonClass(appearance: AiAppearance): string {
	const base =
		'ai-primary inline-flex min-h-[40px] items-center justify-center gap-2 font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50';
	return appearance === 'glass'
		? `${base} rounded-full px-5 py-2 text-xs`
		: `${base} rounded-lg px-4 py-2 text-sm font-medium`;
}

export function secondaryButtonClass(appearance: AiAppearance): string {
	const base =
		'ai-secondary inline-flex min-h-[40px] items-center justify-center gap-1.5 font-semibold transition disabled:cursor-not-allowed disabled:opacity-50';
	return appearance === 'glass'
		? `${base} rounded-full border border-black/10 bg-white px-4 py-2 text-xs text-[#3A3847] hover:bg-[#F7F6FA]`
		: `${base} rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50`;
}

/** The portals' near-black button — their "Ask" control. */
export function darkButtonClass(appearance: AiAppearance): string {
	const base =
		'inline-flex min-h-[40px] items-center justify-center gap-2 font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50';
	return appearance === 'glass'
		? `${base} rounded-full bg-[#17161E] px-5 py-2.5 text-xs hover:bg-[#2C2C34]`
		: `${base} rounded-lg bg-gray-900 px-4 py-2 text-sm hover:bg-black`;
}

export function inputClass(appearance: AiAppearance): string {
	return appearance === 'glass'
		? 'ai-input min-h-[44px] w-full rounded-full border border-black/10 bg-white px-4 py-2.5 text-sm text-[#17161E] placeholder:text-[#9A97A6] focus:outline-none'
		: 'ai-input min-h-[44px] w-full rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none';
}

/** Rounded corners for inner panels, matched to the host card's radius. */
export function panelClass(appearance: AiAppearance): string {
	return appearance === 'glass' ? 'rounded-2xl' : 'rounded-xl';
}
