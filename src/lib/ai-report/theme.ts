/**
 * Accent colours for the AI report components.
 *
 * The components are shared by five dashboards that do not share a primary
 * colour, and Tailwind cannot build a class name from a prop (`bg-[${x}]` is
 * never generated). So a component puts `style={accentStyle(accent)}` on its
 * root and its scoped CSS reads the custom properties below.
 *
 * Inline `style` attributes are permitted by the app's CSP (`style-src`
 * carries `unsafe-inline` precisely because Svelte needs them); these values
 * are compile-time constants, never user input.
 */
import type { AiAccent } from './types';

export interface AiAccentTokens {
	/** Gradient start — the primary button's left edge. */
	from: string;
	/** Gradient end. Equal to `from` for a flat colour. */
	to: string;
	/** Single representative colour: markers, focus rings, icon tiles. */
	solid: string;
	/** Text/icon colour that is AA-legible on white. */
	ink: string;
	/** Very light tint for chips and panels. */
	soft: string;
	/** Hairline border that sits on `soft`. */
	line: string;
}

export const AI_ACCENTS: Record<AiAccent, AiAccentTokens> = {
	// Events and collections — matches `bg-blue-600`.
	blue: {
		from: '#2563EB',
		to: '#2563EB',
		solid: '#2563EB',
		ink: '#1D4ED8',
		soft: '#EFF5FF',
		line: '#D6E4FF'
	},
	// Vendor portal — matches `from-[#146AEB] to-[#513BE2]`.
	azure: {
		from: '#146AEB',
		to: '#513BE2',
		solid: '#2E5BE8',
		ink: '#1F4FD1',
		soft: '#EEF3FF',
		line: '#D5E0FE'
	},
	// Speaker portal — matches `from-[#AB46DD] to-[#513BE2]`.
	violet: {
		from: '#AB46DD',
		to: '#513BE2',
		solid: '#7C3AED',
		ink: '#6D28D9',
		soft: '#F5F0FF',
		line: '#E4D9FD'
	},
	// Exhibitor portal — matches `from-[#DB3E6C] to-[#513BE2]`.
	rose: {
		from: '#DB3E6C',
		to: '#513BE2',
		solid: '#C8336B',
		ink: '#B4285C',
		soft: '#FDF0F5',
		line: '#F9D7E3'
	}
};

/**
 * CSS custom properties for an accent, ready for a `style` attribute.
 *
 *   <section class="studio" style={accentStyle(accent)}>
 *
 *   .studio .primary { background: linear-gradient(90deg, var(--ai-from), var(--ai-to)); }
 */
export function accentStyle(accent: AiAccent = 'blue'): string {
	const t = AI_ACCENTS[accent] ?? AI_ACCENTS.blue;
	return [
		`--ai-from:${t.from}`,
		`--ai-to:${t.to}`,
		`--ai-accent:${t.solid}`,
		`--ai-accent-ink:${t.ink}`,
		`--ai-accent-soft:${t.soft}`,
		`--ai-accent-line:${t.line}`
	].join(';');
}
