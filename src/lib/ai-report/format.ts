/**
 * Date formatting for AI reports.
 *
 * A saved report is identified to the user by when it was saved, so the stamp
 * has to be unambiguous at a glance: a spelled-out month (never `03/04`, which
 * reads differently on either side of the Atlantic) and an explicit time.
 *
 * Every helper is total: a missing or unparseable value yields an empty
 * string rather than "Invalid Date" in the UI.
 */

function toDate(value: string | number | Date | null | undefined): Date | null {
	if (value === null || value === undefined || value === '') return null;
	const d = value instanceof Date ? value : new Date(value);
	return Number.isNaN(d.getTime()) ? null : d;
}

/** `26 Dec 2026, 3:42 PM` in the viewer's locale and time zone. */
export function formatReportDateTime(value: string | number | Date | null | undefined): string {
	const d = toDate(value);
	if (!d) return '';
	return d.toLocaleString(undefined, {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});
}

/** `26 Dec 2026`. */
export function formatReportDate(value: string | number | Date | null | undefined): string {
	const d = toDate(value);
	if (!d) return '';
	return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** `3:42 PM`. */
export function formatReportTime(value: string | number | Date | null | undefined): string {
	const d = toDate(value);
	if (!d) return '';
	return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/**
 * Full, unabbreviated stamp for a `title` tooltip or `aria-label`:
 * `Saturday, 26 December 2026 at 3:42 PM`.
 */
export function formatReportDateTimeLong(value: string | number | Date | null | undefined): string {
	const d = toDate(value);
	if (!d) return '';
	return d.toLocaleString(undefined, {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});
}

/** A valid ISO string for a `<time datetime>` attribute, or `undefined`. */
export function isoDateTime(value: string | number | Date | null | undefined): string | undefined {
	return toDate(value)?.toISOString();
}

/**
 * A filesystem-safe base name for an exported report, e.g.
 * `lagos-tech-summit-ai-report-2026-12-26`.
 */
export function reportFileBase(
	subject: string | null | undefined,
	value: string | number | Date | null | undefined
): string {
	const slug = (subject ?? '')
		.normalize('NFKD')
		.replace(/[^\w\s-]/g, '')
		.trim()
		.toLowerCase()
		.replace(/[\s_]+/g, '-')
		.replace(/-+/g, '-')
		.slice(0, 60)
		.replace(/^-|-$/g, '');
	const d = toDate(value) ?? new Date();
	const day = [
		d.getFullYear(),
		String(d.getMonth() + 1).padStart(2, '0'),
		String(d.getDate()).padStart(2, '0')
	].join('-');
	return `${slug || 'rondwell'}-ai-report-${day}`;
}
