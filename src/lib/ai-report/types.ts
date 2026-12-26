/**
 * Shared contracts for AI reports — the insights summary, saved reports and
 * "chat with your data".
 *
 * Five dashboards (event, collection, vendor, exhibitor, speaker) used to carry
 * their own copy of the generate / render / chat code. They now share one set
 * of components under `$lib/components/ai-report`, and this file is the single
 * place those components, the API client and the pages agree on shapes.
 *
 * Kept free of imports on purpose: it is read by `.svelte` components and by
 * plain `tsx` verification scripts alike.
 */

/** The dashboards that can generate an AI report. Mirrors the AI service's `VALID_TYPES`. */
export type AiEntityType = 'event' | 'collection' | 'speaker' | 'vendor' | 'exhibitor';

/**
 * The visual shell the AI components sit in.
 *
 * - `classic` — the organizer dashboards (event, collection): flat white
 *   `rounded-xl` cards with a soft shadow.
 * - `glass`   — the participant portals (vendor, exhibitor, speaker):
 *   `rounded-3xl` translucent cards with pill-shaped controls.
 */
export type AiAppearance = 'classic' | 'glass';

/**
 * Accent palette. Each maps to the primary-button colour the surface already
 * uses, so the AI components look native wherever they are dropped in:
 *
 * - `blue`   — events and collections (`bg-blue-600`)
 * - `azure`  — vendor portal     (`#146AEB → #513BE2`)
 * - `violet` — speaker portal    (`#AB46DD → #513BE2`)
 * - `rose`   — exhibitor portal  (`#DB3E6C → #513BE2`)
 */
export type AiAccent = 'blue' | 'azure' | 'violet' | 'rose';

/** A report the model has just produced. Not yet saved. */
export interface GeneratedAiReport {
	/** Markdown, exactly as the model wrote it. */
	content: string;
	/** ISO-8601 timestamp of generation. */
	generatedAt: string;
	/**
	 * Id of the server-side draft this report was stored as.
	 *
	 * Saving promotes that draft, so the saved copy is byte-for-byte what the
	 * model produced — the client never uploads report text. `null` means the
	 * draft could not be stored (or the backend predates saved reports), and the
	 * report therefore cannot be saved.
	 */
	reportId: string | null;
}

/** A report the user chose to keep. */
export interface SavedAiReport {
	id: string;
	entityType: AiEntityType;
	entityId: string;
	title: string;
	/** Markdown. */
	content: string;
	/** ISO-8601 timestamp of when the model generated it. */
	generatedAt: string;
	/** ISO-8601 timestamp of when the user saved it. */
	savedAt: string;
}

/** One page of saved reports, newest first. */
export interface SavedAiReportPage {
	reports: SavedAiReport[];
	/** Pass back as `cursor` to fetch the next page; `null` when there is none. */
	nextCursor: string | null;
	/** Total saved for this entity, across all pages. */
	total: number;
	/** The most reports a user may keep for one entity. */
	maxSaved: number;
}

export interface AiChatAnswer {
	/** Markdown. */
	answer: string;
	generatedAt: string;
}

/**
 * Every AI call resolves — it never throws. A failure carries a message that
 * is safe to show the user as-is.
 */
export type AiResult<T> =
	| { ok: true; data: T }
	| { ok: false; error: string; status?: number; code?: string };

/**
 * The AI analytics API as the components see it.
 *
 * Components take this as an optional prop and default to the real
 * implementation in `$lib/services/aiReports.services`, which lets a preview
 * page or a test drive them with canned data.
 */
export interface AiReportsApi {
	generate(entityType: AiEntityType, entityId: string): Promise<AiResult<GeneratedAiReport>>;
	list(
		entityType: AiEntityType,
		entityId: string,
		opts?: { cursor?: string | null; limit?: number }
	): Promise<AiResult<SavedAiReportPage>>;
	/** Promote the draft `reportId` to a saved report. */
	save(reportId: string, title?: string): Promise<AiResult<SavedAiReport>>;
	rename(id: string, title: string): Promise<AiResult<SavedAiReport>>;
	remove(id: string): Promise<AiResult<null>>;
	ask(
		entityType: AiEntityType,
		entityId: string,
		question: string
	): Promise<AiResult<AiChatAnswer>>;
}

/** Longest title the backend accepts for a saved report. */
export const AI_REPORT_TITLE_MAX = 120;

/** Longest question the chat endpoint accepts. */
export const AI_CHAT_QUESTION_MAX = 1000;

/** Error `code` the save endpoint returns when the per-entity cap is reached. */
export const AI_SAVED_REPORT_LIMIT_CODE = 'SAVED_REPORT_LIMIT';

export const AI_ENTITY_LABEL: Record<AiEntityType, string> = {
	event: 'Event',
	collection: 'Collection',
	speaker: 'Speaker',
	vendor: 'Vendor',
	exhibitor: 'Exhibitor'
};

/** The title a report carries until the user renames it. Matches the backend default. */
export function defaultAiReportTitle(entityType: AiEntityType): string {
	return `${AI_ENTITY_LABEL[entityType]} performance summary`;
}
