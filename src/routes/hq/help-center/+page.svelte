<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import Icon from '@iconify/svelte';
	import {
		archiveHelpArticle,
		createHelpArticle,
		deleteHelpArticle,
		getHelpArticle,
		getHelpOverview,
		listHelpArticles,
		publishHelpArticle,
		seedBuiltInArticles,
		unpublishHelpArticle,
		updateHelpArticle,
		uploadHelpImage,
		HELP_CATEGORIES,
		type HelpArticleItem,
		type HelpArticleLink,
		type HelpArticlesPage,
		type HelpLinkKind,
		type HelpOverview
	} from '$lib/services/adminHelpCenter.services';
	import { adminRbac, hasAdminPermission } from '$lib/stores/adminRbac.store';
	import { toast } from '$lib/stores/toast.store';
	import { cleanErrorMessage } from '$lib/utils/errorMessage';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import ModuleGuard from '$lib/components/hq/ModuleGuard.svelte';
	import CustomSelect, { type SelectOption } from '$lib/components/CustomSelect.svelte';
	import RichTextEditor from '$lib/components/RichTextEditor.svelte';

	type ViewKey = 'list' | 'editor';

	const PAGE_SIZE = 20;
	const MAX_EXCERPT = 400;
	const MAX_LINKS = 8;
	const MAX_SEO_DESCRIPTION = 180;
	const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
	const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];

	const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

	/* ── Option lists (every dropdown on this page is a CustomSelect) ─────── */

	const statusFilterOptions: SelectOption[] = [
		{ value: 'ALL', label: 'All statuses' },
		{ value: 'PUBLISHED', label: 'Published' },
		{ value: 'DRAFT', label: 'Draft' },
		{ value: 'ARCHIVED', label: 'Archived' }
	];

	const categoryFilterOptions: SelectOption[] = [
		{ value: 'ALL', label: 'All categories' },
		...HELP_CATEGORIES.map((c) => ({ value: c, label: c }))
	];

	const categoryEditorOptions: SelectOption[] = HELP_CATEGORIES.map((c) => ({
		value: c,
		label: c
	}));

	const linkKindOptions: SelectOption[] = [
		{
			value: 'STATIC',
			label: 'Static link',
			description: 'A fixed app path, e.g. /pricing or /discover'
		},
		{
			value: 'LATEST_EVENT',
			label: 'Latest event',
			description: "Resolves to the reader's most recent event"
		},
		{
			value: 'LATEST_COLLECTION',
			label: 'Latest collection',
			description: "Resolves to the reader's most recent collection"
		},
		{
			value: 'CREATE_EVENT',
			label: 'Create event',
			description: 'Always opens /create-event — no path needed'
		}
	];

	/** Verified suffixes, surfaced as helper text so authors do not guess. */
	const EVENT_SUFFIX_HINTS =
		'/registration · /attendees · /check-in · /participants · /planning · /insights · /earnings · /settings · /gifts · /comp-codes · /refunds · /edit';
	const COLLECTION_SUFFIX_HINTS = '/events · /people · /engage · /insight · /settings';

	/* ── Permissions ──────────────────────────────────────────────────────── */

	$: canCreate = hasAdminPermission($adminRbac, 'help_center.create');
	$: canPublish = hasAdminPermission($adminRbac, 'help_center.publish');
	$: canDelete = hasAdminPermission($adminRbac, 'help_center.delete');

	/* ── View state ───────────────────────────────────────────────────────── */

	let view: ViewKey = 'list';

	// List
	let overview: HelpOverview | null = null;
	let overviewLoading = true;
	let overviewError = '';

	let articlesPage: HelpArticlesPage | null = null;
	let listLoading = true;
	let listError = '';
	let currentPage = 1;

	let searchQuery = '';
	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let filterStatus = 'ALL';
	let filterCategory = 'ALL';

	let rowBusyId = '';
	let seeding = false;

	// Editor
	let editingId: string | null = null;
	let editingArticle: HelpArticleItem | null = null;
	let editorLoading = false;
	let editorLoadError = '';
	let editorKey = 0; // forces the rich text editor to remount per article
	let saving = false;
	let publishing = false;
	let uploadingCover = false;
	let formError = '';
	let fieldErrors: Record<string, string> = {};

	let fTitle = '';
	let fSlug = '';
	let fExcerpt = '';
	let fCategory: string = HELP_CATEGORIES[0];
	let fIcon = '';
	let fTags: string[] = [];
	let fTagInput = '';
	let fOrder = 100;
	let fCoverImageUrl = '';
	let fSeoTitle = '';
	let fSeoDescription = '';
	let fBodyHtml = '';
	let fLinks: HelpArticleLink[] = [];

	let slugTouched = false;
	let baselineSnapshot = '';
	let coverInputEl: HTMLInputElement | null = null;

	// Dialogs
	let seedConfirmOpen = false;
	let seedError = '';

	let deleteTarget: HelpArticleItem | null = null;
	let deleting = false;
	let deleteError = '';

	let archiveTarget: HelpArticleItem | null = null;
	let archiving = false;
	let archiveError = '';

	let discardConfirmOpen = false;

	/* ── Derived ──────────────────────────────────────────────────────────── */

	$: currentSnapshot = JSON.stringify({
		title: fTitle,
		slug: fSlug,
		excerpt: fExcerpt,
		category: fCategory,
		icon: fIcon,
		tags: fTags,
		order: fOrder,
		coverImageUrl: fCoverImageUrl,
		seoTitle: fSeoTitle,
		seoDescription: fSeoDescription,
		bodyHtml: fBodyHtml,
		relatedLinks: fLinks
	});
	$: isDirty = view === 'editor' && currentSnapshot !== baselineSnapshot;
	$: editorBusy = saving || publishing || uploadingCover;
	$: isPublished = editingArticle?.status === 'PUBLISHED';
	$: previewHref = fSlug ? `/help-center/${fSlug}` : '';
	$: categoryBreakdown = overview?.byCategory ?? [];
	$: categoryBreakdownMax = Math.max(1, ...categoryBreakdown.map((c) => Number(c.count) || 0));

	// Auto-derive the slug while composing a NEW article, until the author
	// edits it by hand. Existing articles keep their published slug.
	$: if (view === 'editor' && !editingId && !slugTouched) {
		fSlug = slugify(fTitle);
	}

	onMount(() => {
		void loadOverview();
		void loadArticles(1);

		const deepLinkId = $page.url.searchParams.get('id');
		if (deepLinkId) {
			void openEditorById(deepLinkId);
		} else if ($page.url.searchParams.get('new') === '1') {
			startNewArticle();
		}
	});

	/* ── Loaders ──────────────────────────────────────────────────────────── */

	async function loadOverview() {
		overviewLoading = true;
		overviewError = '';
		try {
			overview = await getHelpOverview();
		} catch (e: any) {
			overviewError = cleanErrorMessage(e?.message || 'Failed to load help centre stats');
			overview = null;
		} finally {
			overviewLoading = false;
		}
	}

	async function loadArticles(pageNum = 1) {
		listLoading = true;
		listError = '';
		currentPage = pageNum;
		try {
			articlesPage = await listHelpArticles({
				page: currentPage,
				limit: PAGE_SIZE,
				search: searchQuery,
				status: filterStatus,
				category: filterCategory
			});
		} catch (e: any) {
			listError = cleanErrorMessage(e?.message || 'Failed to load help articles');
			articlesPage = null;
		} finally {
			listLoading = false;
		}
	}

	function retryArticles() {
		return loadArticles(currentPage);
	}

	function handleSearchInput() {
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			void loadArticles(1);
		}, 300);
	}

	function resetFilters() {
		searchQuery = '';
		filterStatus = 'ALL';
		filterCategory = 'ALL';
		void loadArticles(1);
	}

	function jumpToStatus(status: string) {
		filterStatus = status;
		filterCategory = 'ALL';
		void loadArticles(1);
	}

	function jumpToCategory(category: string) {
		filterCategory = category;
		filterStatus = 'ALL';
		void loadArticles(1);
	}

	/* ── Editor plumbing ──────────────────────────────────────────────────── */

	function slugify(value: string): string {
		return String(value || '')
			.toLowerCase()
			.normalize('NFKD')
			.replace(/[\u0300-\u036f]/g, '')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 80)
			.replace(/-+$/g, '');
	}

	function snapshotNow(): string {
		return JSON.stringify({
			title: fTitle,
			slug: fSlug,
			excerpt: fExcerpt,
			category: fCategory,
			icon: fIcon,
			tags: fTags,
			order: fOrder,
			coverImageUrl: fCoverImageUrl,
			seoTitle: fSeoTitle,
			seoDescription: fSeoDescription,
			bodyHtml: fBodyHtml,
			relatedLinks: fLinks
		});
	}

	function resetForm() {
		fTitle = '';
		fSlug = '';
		fExcerpt = '';
		fCategory = HELP_CATEGORIES[0];
		fIcon = '';
		fTags = [];
		fTagInput = '';
		fOrder = 100;
		fCoverImageUrl = '';
		fSeoTitle = '';
		fSeoDescription = '';
		fBodyHtml = '';
		fLinks = [];
		slugTouched = false;
		formError = '';
		fieldErrors = {};
	}

	function startNewArticle() {
		if (!canCreate) {
			toast.error('You do not have permission to create help articles.');
			return;
		}
		editingId = null;
		editingArticle = null;
		editorLoadError = '';
		resetForm();
		editorKey += 1;
		baselineSnapshot = snapshotNow();
		view = 'editor';
	}

	function hydrateForm(article: HelpArticleItem) {
		editingId = article._id;
		editingArticle = article;
		fTitle = article.title || '';
		fSlug = article.slug || '';
		fExcerpt = article.excerpt || '';
		fCategory = HELP_CATEGORIES.includes(article.category as any)
			? article.category
			: HELP_CATEGORIES[0];
		fIcon = article.icon || '';
		fTags = Array.isArray(article.tags) ? [...article.tags] : [];
		fTagInput = '';
		fOrder = Number.isFinite(Number(article.order)) ? Number(article.order) : 100;
		fCoverImageUrl = article.coverImageUrl || '';
		fSeoTitle = article.seoTitle || '';
		fSeoDescription = article.seoDescription || '';
		fBodyHtml = article.bodyHtml || '';
		fLinks = Array.isArray(article.relatedLinks)
			? article.relatedLinks.map((l) => ({
					kind: (l?.kind || 'STATIC') as HelpLinkKind,
					label: l?.label || '',
					path: l?.path || '',
					description: l?.description || ''
				}))
			: [];
		slugTouched = true;
		formError = '';
		fieldErrors = {};
		editorKey += 1;
		baselineSnapshot = snapshotNow();
	}

	async function openEditor(item: HelpArticleItem) {
		view = 'editor';
		editorLoadError = '';
		editorLoading = true;
		try {
			// The list payload may be projected; always load the full record so
			// the body and revisions are complete before editing.
			const full = await getHelpArticle(item._id);
			hydrateForm(full);
		} catch (e: any) {
			editorLoadError = cleanErrorMessage(e?.message || 'Failed to load this help article');
			editingId = item._id;
			editingArticle = null;
		} finally {
			editorLoading = false;
		}
	}

	async function openEditorById(id: string) {
		view = 'editor';
		editorLoadError = '';
		editorLoading = true;
		try {
			const full = await getHelpArticle(id);
			hydrateForm(full);
		} catch (e: any) {
			editorLoadError = cleanErrorMessage(e?.message || 'Failed to load this help article');
			editingId = id;
			editingArticle = null;
		} finally {
			editorLoading = false;
		}
	}

	function retryEditorLoad() {
		if (!editingId) return Promise.resolve();
		return openEditorById(editingId);
	}

	function requestBackToList() {
		if (editorBusy) return;
		if (isDirty) {
			discardConfirmOpen = true;
			return;
		}
		goBackToList();
	}

	function goBackToList() {
		discardConfirmOpen = false;
		view = 'list';
		editingId = null;
		editingArticle = null;
		editorLoadError = '';
		resetForm();
		baselineSnapshot = '';
	}

	function regenerateSlug() {
		fSlug = slugify(fTitle);
		slugTouched = false;
		fieldErrors = { ...fieldErrors, slug: '' };
	}

	function handleSlugInput(event: Event) {
		const target = event.currentTarget as HTMLInputElement;
		slugTouched = true;
		fSlug = target.value.toLowerCase().replace(/\s+/g, '-');
	}

	/* ── Tags ─────────────────────────────────────────────────────────────── */

	function addTag() {
		const raw = fTagInput.trim().replace(/,+$/, '').trim();
		if (!raw) return;
		const next = raw.toLowerCase().slice(0, 32);
		if (!fTags.includes(next)) {
			if (fTags.length >= 12) {
				toast.error('A guide can carry at most 12 tags.');
				return;
			}
			fTags = [...fTags, next];
		}
		fTagInput = '';
	}

	function handleTagKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' || event.key === ',') {
			event.preventDefault();
			addTag();
		} else if (event.key === 'Backspace' && !fTagInput && fTags.length > 0) {
			fTags = fTags.slice(0, -1);
		}
	}

	function removeTag(tag: string) {
		fTags = fTags.filter((t) => t !== tag);
	}

	/* ── Related links ────────────────────────────────────────────────────── */

	function addLink() {
		if (fLinks.length >= MAX_LINKS) return;
		fLinks = [...fLinks, { kind: 'STATIC', label: '', path: '', description: '' }];
	}

	function removeLink(index: number) {
		fLinks = fLinks.filter((_, i) => i !== index);
	}

	function updateLink(index: number, field: keyof HelpArticleLink, value: string) {
		fLinks = fLinks.map((l, i) => (i === index ? { ...l, [field]: value } : l));
	}

	function setLinkKind(index: number, kind: string) {
		fLinks = fLinks.map((l, i) =>
			i === index
				? { ...l, kind: kind as HelpLinkKind, path: kind === 'CREATE_EVENT' ? '' : l.path }
				: l
		);
	}

	function linkPathPlaceholder(kind: HelpLinkKind): string {
		switch (kind) {
			case 'LATEST_EVENT':
				return '/registration';
			case 'LATEST_COLLECTION':
				return '/people';
			case 'CREATE_EVENT':
				return 'Not used for this link type';
			default:
				return '/pricing';
		}
	}

	function linkPathHint(kind: HelpLinkKind): string {
		switch (kind) {
			case 'LATEST_EVENT':
				return `Suffix only — it is appended after the resolved event id, so "/registration" becomes /events/<id>/registration. Verified suffixes: ${EVENT_SUFFIX_HINTS}. Leave blank to open the event overview.`;
			case 'LATEST_COLLECTION':
				return `Suffix only — it is appended after the resolved collection id, so "/people" becomes /collection/<id>/people. Verified suffixes: ${COLLECTION_SUFFIX_HINTS}.`;
			case 'CREATE_EVENT':
				return 'No path needed — this link always opens /create-event.';
			default:
				return 'A full app path starting with a slash, e.g. /pricing, /discover, /account, /settings, /subscription, /promotions, /overview or /notifications.';
		}
	}

	/* ── Cover image ──────────────────────────────────────────────────────── */

	function validateImageFile(file: File): string | null {
		if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
			return 'Please choose a PNG, JPEG, GIF, or WebP image.';
		}
		if (file.size > MAX_IMAGE_BYTES) {
			return 'Images must be 5MB or smaller.';
		}
		return null;
	}

	async function handleCoverSelected(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		// Reset immediately so re-picking the same file still fires `change`.
		input.value = '';
		if (!file) return;

		const invalid = validateImageFile(file);
		if (invalid) {
			toast.error(invalid);
			return;
		}

		uploadingCover = true;
		try {
			fCoverImageUrl = await uploadHelpImage(file);
			toast.success('Cover image uploaded.');
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Failed to upload the cover image'));
		} finally {
			uploadingCover = false;
		}
	}

	function removeCover() {
		fCoverImageUrl = '';
	}

	/* ── Validation + save ────────────────────────────────────────────────── */

	function htmlIsEmpty(html: string): boolean {
		return (
			String(html || '')
				.replace(/<[^>]*>/g, '')
				.replace(/&nbsp;/g, ' ')
				.trim().length === 0 && !/<img\b/i.test(String(html || ''))
		);
	}

	function validateForm(): boolean {
		const errors: Record<string, string> = {};

		if (fTitle.trim().length < 3) {
			errors.title = 'Give the guide a title of at least 3 characters.';
		}
		if (!fSlug.trim()) {
			errors.slug = 'A slug is required — it is the public URL of this guide.';
		} else if (!SLUG_PATTERN.test(fSlug.trim())) {
			errors.slug = 'Use lowercase letters, numbers and single hyphens only (e.g. create-a-ticket).';
		}
		if (!fCategory) {
			errors.category = 'Pick a category so the guide is filed correctly.';
		}
		if (fExcerpt.length > MAX_EXCERPT) {
			errors.excerpt = `The summary must be ${MAX_EXCERPT} characters or fewer.`;
		}
		if (htmlIsEmpty(fBodyHtml)) {
			errors.bodyHtml = 'The guide body cannot be empty.';
		}
		if (!Number.isFinite(Number(fOrder))) {
			errors.order = 'Order must be a number.';
		}

		fLinks.forEach((link, i) => {
			if (!link.label.trim()) {
				errors[`link-${i}`] = 'Every related link needs a label.';
				return;
			}
			if (link.kind === 'STATIC' && !link.path.trim().startsWith('/')) {
				errors[`link-${i}`] = 'A static link path must start with a slash, e.g. /pricing.';
				return;
			}
			if (
				(link.kind === 'LATEST_EVENT' || link.kind === 'LATEST_COLLECTION') &&
				link.path.trim() &&
				!link.path.trim().startsWith('/')
			) {
				errors[`link-${i}`] = 'The suffix must start with a slash, e.g. /registration.';
			}
		});

		fieldErrors = errors;
		const keys = Object.keys(errors).filter((k) => errors[k]);
		if (keys.length > 0) {
			formError = 'Fix the highlighted fields before saving.';
			return false;
		}
		formError = '';
		return true;
	}

	function buildPayload() {
		return {
			title: fTitle.trim(),
			slug: fSlug.trim(),
			excerpt: fExcerpt.trim(),
			category: fCategory,
			bodyHtml: fBodyHtml,
			coverImageUrl: fCoverImageUrl.trim(),
			icon: fIcon.trim(),
			tags: fTags,
			order: Number(fOrder) || 0,
			relatedLinks: fLinks.map((l) => ({
				kind: l.kind,
				label: l.label.trim(),
				path: l.kind === 'CREATE_EVENT' ? '' : l.path.trim(),
				description: (l.description || '').trim()
			})),
			seoTitle: fSeoTitle.trim(),
			seoDescription: fSeoDescription.trim()
		};
	}

	/** Returns the saved article, or null when the save failed/was rejected. */
	async function persist(): Promise<HelpArticleItem | null> {
		if (!canCreate) {
			toast.error('You do not have permission to edit help articles.');
			return null;
		}
		if (!validateForm()) return null;

		saving = true;
		try {
			const payload = buildPayload();
			const saved = editingId
				? await updateHelpArticle(editingId, payload)
				: await createHelpArticle(payload);
			editingId = saved._id;
			editingArticle = saved;
			// Re-sync from the server copy so slug normalisation etc. is reflected,
			// but keep the editor instance alive (no remount, no caret loss).
			fSlug = saved.slug || fSlug;
			slugTouched = true;
			baselineSnapshot = snapshotNow();
			return saved;
		} catch (e: any) {
			const msg = cleanErrorMessage(e?.message || 'Failed to save the article');
			formError = msg;
			toast.error(msg);
			return null;
		} finally {
			saving = false;
		}
	}

	async function handleSaveDraft() {
		if (editorBusy) return;
		const saved = await persist();
		if (!saved) return;
		toast.success(
			saved.status === 'PUBLISHED' ? 'Changes saved to the live guide.' : 'Draft saved.'
		);
		void loadOverview();
		void loadArticles(currentPage);
	}

	async function handlePublishFromEditor() {
		if (editorBusy || !canPublish) return;
		const saved = await persist();
		if (!saved) return;

		publishing = true;
		try {
			const published = await publishHelpArticle(saved._id);
			editingArticle = published;
			fSlug = published.slug || fSlug;
			baselineSnapshot = snapshotNow();
			toast.success('Guide published — it is live in the help centre now.');
			void loadOverview();
			void loadArticles(currentPage);
		} catch (e: any) {
			const msg = cleanErrorMessage(e?.message || 'Failed to publish the article');
			formError = msg;
			toast.error(msg);
		} finally {
			publishing = false;
		}
	}

	/* ── Row actions ──────────────────────────────────────────────────────── */

	function applyRowUpdate(updated: HelpArticleItem) {
		if (articlesPage) {
			articlesPage = {
				...articlesPage,
				items: articlesPage.items.map((a) => (a._id === updated._id ? updated : a))
			};
		}
		if (editingId === updated._id) {
			editingArticle = updated;
		}
	}

	async function togglePublish(item: HelpArticleItem) {
		if (!canPublish || rowBusyId) return;
		rowBusyId = item._id;
		try {
			const updated =
				item.status === 'PUBLISHED'
					? await unpublishHelpArticle(item._id)
					: await publishHelpArticle(item._id);
			applyRowUpdate(updated);
			toast.success(
				updated.status === 'PUBLISHED'
					? `"${updated.title}" is live.`
					: `"${updated.title}" moved back to draft.`
			);
			void loadOverview();
		} catch (e: any) {
			toast.error(cleanErrorMessage(e?.message || 'Failed to change the publish state'));
		} finally {
			rowBusyId = '';
		}
	}

	async function confirmArchive() {
		if (!archiveTarget || !canPublish) return;
		archiving = true;
		archiveError = '';
		try {
			const updated = await archiveHelpArticle(archiveTarget._id);
			applyRowUpdate(updated);
			archiveTarget = null;
			toast.success('Guide archived — it no longer appears in the help centre.');
			void loadOverview();
		} catch (e: any) {
			archiveError = cleanErrorMessage(e?.message || 'Failed to archive the article');
		} finally {
			archiving = false;
		}
	}

	async function confirmDelete() {
		if (!deleteTarget || !canDelete) return;
		deleting = true;
		deleteError = '';
		try {
			await deleteHelpArticle(deleteTarget._id);
			const deletedId = deleteTarget._id;
			deleteTarget = null;
			toast.success('Guide deleted.');
			if (editingId === deletedId) goBackToList();
			void loadOverview();
			// Step back a page when the last row on this page just disappeared.
			const remaining = (articlesPage?.items.length ?? 1) - 1;
			void loadArticles(remaining <= 0 && currentPage > 1 ? currentPage - 1 : currentPage);
		} catch (e: any) {
			deleteError = cleanErrorMessage(e?.message || 'Failed to delete the article');
		} finally {
			deleting = false;
		}
	}

	async function confirmSeed() {
		if (!canPublish || seeding) return;
		seeding = true;
		seedError = '';
		try {
			const result = await seedBuiltInArticles();
			seedConfirmOpen = false;
			toast.success(
				`Built-in library seeded — ${result.created} created, ${result.skipped} already existed.`
			);
			void loadOverview();
			void loadArticles(1);
		} catch (e: any) {
			seedError = cleanErrorMessage(e?.message || 'Failed to seed the built-in library');
		} finally {
			seeding = false;
		}
	}

	/* ── Formatting ───────────────────────────────────────────────────────── */

	function statusLabel(status: string): string {
		switch (status) {
			case 'PUBLISHED':
				return 'Published';
			case 'DRAFT':
				return 'Draft';
			case 'ARCHIVED':
				return 'Archived';
			default:
				return status || '—';
		}
	}

	function statusPillClass(status: string): string {
		switch (status) {
			case 'PUBLISHED':
				return 'bg-emerald-50 text-emerald-700';
			case 'DRAFT':
				return 'bg-amber-50 text-amber-800';
			case 'ARCHIVED':
				return 'bg-gray-100 text-gray-500';
			default:
				return 'bg-gray-100 text-gray-600';
		}
	}

	function formatDate(iso?: string | null): string {
		if (!iso) return '—';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '—';
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	}

	function formatRelative(iso?: string | null): string {
		if (!iso) return '—';
		const t = new Date(iso).getTime();
		if (Number.isNaN(t)) return '—';
		const mins = Math.floor((Date.now() - t) / 60000);
		if (mins < 1) return 'Just now';
		if (mins < 60) return `${mins}m ago`;
		const hours = Math.floor(mins / 60);
		if (hours < 24) return `${hours}h ago`;
		const days = Math.floor(hours / 24);
		if (days < 14) return `${days}d ago`;
		return formatDate(iso);
	}

	function pct(part: number, whole: number): number {
		if (!whole) return 0;
		return Math.round((part / whole) * 100);
	}
</script>

<svelte:head>
	<title>Help Center | Rondwell HQ</title>
</svelte:head>

<ModuleGuard currentPath={$page.url.pathname}>
	<div class="w-full min-w-0 space-y-6">
		<!-- ─────────────── HEADER ─────────────── -->
		<div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
			<div class="min-w-0">
				<h1 class="text-2xl font-semibold text-[#17161E] sm:text-3xl">Help Center</h1>
				<p class="mt-1 text-xs text-[#5F5C6D] sm:text-sm">
					{#if view === 'list'}
						Write, publish and maintain the guides organizers read at
						<span class="font-mono text-[#3D3A49]">/help-center</span>.
					{:else}
						{editingId ? 'Editing an existing guide.' : 'Composing a new guide.'} Drafts stay private
						until you publish them.
					{/if}
				</p>
			</div>

			{#if view === 'list'}
				<div class="flex flex-wrap items-center gap-2">
					{#if canPublish}
						<button
							type="button"
							disabled={seeding}
							on:click={() => {
								seedError = '';
								seedConfirmOpen = true;
							}}
							class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-[#3D3A49] shadow-2xs transition hover:bg-gray-50 disabled:opacity-50"
						>
							<svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true">
								<path
									d="M10 3v5.5M10 8.5L7.5 6M10 8.5L12.5 6M4 11.5v3.5a1.5 1.5 0 001.5 1.5h9a1.5 1.5 0 001.5-1.5v-3.5"
									stroke="currentColor"
									stroke-width="1.6"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							</svg>
							{seeding ? 'Seeding…' : 'Seed built-in library'}
						</button>
					{/if}

					{#if canCreate}
						<button
							type="button"
							on:click={startNewArticle}
							class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#DB3E6C] via-[#AB46DD] to-[#513BE2] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
						>
							<svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true">
								<path
									d="M10 4.5v11M4.5 10h11"
									stroke="currentColor"
									stroke-width="1.8"
									stroke-linecap="round"
								/>
							</svg>
							New article
						</button>
					{/if}
				</div>
			{/if}
		</div>

		{#if view === 'list'}
			<!-- ─────────────── VIEW A: LIST ─────────────── -->

			<!-- Stat cards -->
			{#if overviewLoading}
				<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
					{#each Array(4) as _unused}
						<div class="h-24 animate-pulse rounded-2xl bg-white"></div>
					{/each}
				</div>
			{:else if !overview}
				<InlineRetry
					message="Help centre stats unavailable"
					detail={overviewError}
					onRetry={loadOverview}
				/>
			{:else}
				<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
					<button
						type="button"
						on:click={() => jumpToStatus('ALL')}
						class="rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-2xs transition hover:bg-gray-50"
					>
						<p class="text-xs text-[#5F5C6D]">Total articles</p>
						<p class="mt-1 text-2xl font-bold text-[#17161E]">{overview.total.toLocaleString()}</p>
						<p class="mt-1 text-[11px] text-[#7A7787]">Across every status</p>
					</button>

					<button
						type="button"
						on:click={() => jumpToStatus('PUBLISHED')}
						class="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4 text-left transition hover:bg-emerald-50"
					>
						<p class="text-xs font-medium text-emerald-700">Published</p>
						<p class="mt-1 text-2xl font-bold text-emerald-700">
							{overview.published.toLocaleString()}
						</p>
						<p class="mt-1 text-[11px] text-emerald-600/80">Live for organizers →</p>
					</button>

					<button
						type="button"
						on:click={() => jumpToStatus('DRAFT')}
						class="rounded-2xl border border-amber-100 bg-amber-50/40 p-4 text-left transition hover:bg-amber-50"
					>
						<p class="text-xs font-medium text-amber-800">Drafts</p>
						<p class="mt-1 text-2xl font-bold text-amber-800">{overview.draft.toLocaleString()}</p>
						<p class="mt-1 text-[11px] text-amber-700/80">Not visible publicly</p>
					</button>

					<button
						type="button"
						on:click={() => jumpToStatus('ARCHIVED')}
						class="rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-2xs transition hover:bg-gray-50"
					>
						<p class="text-xs text-[#5F5C6D]">Archived</p>
						<p class="mt-1 text-2xl font-bold text-[#17161E]">
							{overview.archived.toLocaleString()}
						</p>
						<p class="mt-1 text-[11px] text-[#7A7787]">Retired guides</p>
					</button>
				</div>

				<!-- Category breakdown -->
				<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div>
							<h2 class="text-sm font-semibold text-[#17161E]">Coverage by category</h2>
							<p class="text-xs text-[#7A7787]">
								Where the library is thick, and where organizers have no guide yet
							</p>
						</div>
						<span class="text-xs text-[#7A7787]">{categoryBreakdown.length} categories in use</span>
					</div>

					{#if categoryBreakdown.length > 0}
						<ul class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
							{#each categoryBreakdown as cat (cat.category)}
								<li>
									<button
										type="button"
										on:click={() => jumpToCategory(String(cat.category))}
										class="w-full rounded-xl border border-gray-100 px-3 py-2.5 text-left transition hover:bg-gray-50"
									>
										<div class="flex items-center justify-between gap-2 text-xs">
											<span class="truncate font-medium text-[#3D3A49]">{cat.category}</span>
											<span class="flex-shrink-0 font-bold text-[#17161E]">{cat.count}</span>
										</div>
										<div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
											<div
												class="h-full rounded-full bg-gradient-to-r from-[#DB3E6C] via-[#AB46DD] to-[#513BE2]"
												style="width: {pct(Number(cat.count) || 0, categoryBreakdownMax)}%;"
											></div>
										</div>
									</button>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="py-8 text-center text-xs text-[#7A7787]">
							No articles yet. Seed the built-in library, or write the first guide.
						</p>
					{/if}
				</div>
			{/if}

			<!-- Filter bar -->
			<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
				<div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
					<div class="w-full lg:max-w-sm">
						<label for="help-search" class="block text-xs font-medium text-[#3D3A49]">Search</label>
						<input
							id="help-search"
							type="search"
							bind:value={searchQuery}
							on:input={handleSearchInput}
							placeholder="Title, slug, excerpt or tag…"
							class="mt-1 min-h-[44px] w-full rounded-xl border border-gray-200 bg-[#FAF9FC] px-3.5 py-2 text-base text-[#17161E] placeholder-[#7A7787] focus:border-[#513BE2] focus:bg-white focus:outline-none md:text-sm"
						/>
					</div>

					<button
						type="button"
						on:click={resetFilters}
						class="min-h-[44px] self-start rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-[#3D3A49] transition hover:bg-gray-50 lg:self-auto"
					>
						Reset filters
					</button>
				</div>

				<div class="mt-3 grid grid-cols-1 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-2">
					<div>
						<span class="block text-xs font-medium text-[#3D3A49]">Status</span>
						<div class="mt-1">
							<CustomSelect
								id="help-filter-status"
								bind:value={filterStatus}
								options={statusFilterOptions}
								ariaLabel="Filter articles by status"
								triggerClass="w-full"
								on:change={() => void loadArticles(1)}
							/>
						</div>
					</div>

					<div>
						<span class="block text-xs font-medium text-[#3D3A49]">Category</span>
						<div class="mt-1">
							<CustomSelect
								id="help-filter-category"
								bind:value={filterCategory}
								options={categoryFilterOptions}
								ariaLabel="Filter articles by category"
								triggerClass="w-full"
								on:change={() => void loadArticles(1)}
							/>
						</div>
					</div>
				</div>
			</div>

			<!-- Results -->
			{#if listLoading}
				<div class="space-y-3 rounded-2xl bg-white p-6">
					{#each Array(6) as _unused}
						<div class="h-14 animate-pulse rounded-xl bg-gray-100"></div>
					{/each}
				</div>
			{:else if listError}
				<InlineRetry
					message="Help articles unavailable"
					detail={listError}
					onRetry={retryArticles}
				/>
			{:else if articlesPage && articlesPage.items.length > 0}
				<!-- Desktop table -->
				<div
					class="hidden overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xs sm:block"
				>
					<div class="overflow-x-auto">
						<table class="w-full text-left text-xs">
							<thead
								class="border-b border-gray-100 bg-gray-50/70 text-[11px] font-semibold tracking-wider text-[#5F5C6D] uppercase"
							>
								<tr>
									<th class="px-4 py-3">Title</th>
									<th class="px-4 py-3">Category</th>
									<th class="px-4 py-3">Status</th>
									<th class="px-4 py-3 text-right">Views</th>
									<th class="px-4 py-3 text-right">Last updated</th>
									<th class="px-4 py-3 text-right">Actions</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-gray-100">
								{#each articlesPage.items as item (item._id)}
									<tr class="transition hover:bg-gray-50/80">
										<td class="px-4 py-3.5 align-top">
											<button
												type="button"
												on:click={() => openEditor(item)}
												class="block max-w-[320px] truncate text-left text-xs font-semibold text-[#17161E] hover:text-[#513BE2] hover:underline"
											>
												{item.title}
											</button>
											<p class="mt-0.5 truncate font-mono text-[11px] text-[#7A7787]">
												/{item.slug}
											</p>
											{#if item.isSystem}
												<span
													class="mt-1 inline-block rounded-full bg-[#513BE2]/10 px-2 py-0.5 text-[10px] font-semibold text-[#513BE2]"
												>
													Built-in
												</span>
											{/if}
										</td>
										<td class="px-4 py-3.5 align-top text-[#3D3A49]">{item.category}</td>
										<td class="px-4 py-3.5 align-top">
											<span
												class="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold {statusPillClass(
													item.status
												)}"
											>
												{statusLabel(item.status)}
											</span>
										</td>
										<td class="px-4 py-3.5 text-right align-top text-[#3D3A49]">
											{(item.viewCount || 0).toLocaleString()}
										</td>
										<td class="px-4 py-3.5 text-right align-top text-[#7A7787]">
											{formatRelative(item.updatedAt)}
											{#if item.lastEditedByName}
												<p class="truncate text-[11px] text-[#9B98A8]">{item.lastEditedByName}</p>
											{/if}
										</td>
										<td class="px-4 py-3.5 align-top">
											<div class="flex flex-wrap items-center justify-end gap-1.5">
												{#if canCreate}
													<button
														type="button"
														on:click={() => openEditor(item)}
														class="min-h-[36px] rounded-lg border border-gray-200 px-2.5 py-1 text-[11px] font-medium text-[#3D3A49] transition hover:bg-gray-50"
													>
														Edit
													</button>
												{/if}

												{#if canPublish}
													<button
														type="button"
														disabled={rowBusyId === item._id}
														on:click={() => togglePublish(item)}
														class="min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50
															{item.status === 'PUBLISHED'
															? 'border-gray-200 text-[#3D3A49] hover:bg-gray-50'
															: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}"
													>
														{#if rowBusyId === item._id}
															Working…
														{:else}
															{item.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
														{/if}
													</button>

													{#if item.status !== 'ARCHIVED'}
														<button
															type="button"
															on:click={() => {
																archiveError = '';
																archiveTarget = item;
															}}
															class="min-h-[36px] rounded-lg border border-gray-200 px-2.5 py-1 text-[11px] font-medium text-[#5F5C6D] transition hover:bg-gray-50"
														>
															Archive
														</button>
													{/if}
												{/if}

												{#if canDelete}
													{#if item.isSystem}
														<span
															class="inline-flex min-h-[36px] items-center rounded-lg border border-dashed border-gray-200 px-2.5 py-1 text-[11px] text-[#9B98A8]"
															title="Built-in guides ship with the product and cannot be deleted. Archive it instead."
														>
															Delete locked (built-in)
														</span>
													{:else}
														<button
															type="button"
															on:click={() => {
																deleteError = '';
																deleteTarget = item;
															}}
															class="min-h-[36px] rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 transition hover:bg-rose-50"
														>
															Delete
														</button>
													{/if}
												{/if}
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				</div>

				<!-- Mobile cards -->
				<div class="space-y-3 sm:hidden">
					{#each articlesPage.items as item (item._id)}
						<div class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs">
							<div class="flex items-start justify-between gap-3">
								<div class="min-w-0">
									<button
										type="button"
										on:click={() => openEditor(item)}
										class="block w-full truncate text-left text-sm font-semibold text-[#17161E]"
									>
										{item.title}
									</button>
									<p class="truncate font-mono text-[11px] text-[#7A7787]">/{item.slug}</p>
								</div>
								<span
									class="flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold {statusPillClass(
										item.status
									)}"
								>
									{statusLabel(item.status)}
								</span>
							</div>

							{#if item.excerpt}
								<p class="mt-2 line-clamp-2 text-xs text-[#3D3A49]">{item.excerpt}</p>
							{/if}

							<div
								class="mt-3 flex items-center justify-between border-t border-gray-100 pt-2 text-[11px] text-[#7A7787]"
							>
								<span>{item.category}</span>
								<span>
									{(item.viewCount || 0).toLocaleString()} views · {formatRelative(item.updatedAt)}
								</span>
							</div>

							<div class="mt-3 flex flex-wrap gap-1.5">
								{#if canCreate}
									<button
										type="button"
										on:click={() => openEditor(item)}
										class="min-h-[44px] flex-1 rounded-xl border border-gray-200 px-3 py-2 text-xs font-medium text-[#3D3A49]"
									>
										Edit
									</button>
								{/if}
								{#if canPublish}
									<button
										type="button"
										disabled={rowBusyId === item._id}
										on:click={() => togglePublish(item)}
										class="min-h-[44px] flex-1 rounded-xl border px-3 py-2 text-xs font-medium transition disabled:opacity-50
											{item.status === 'PUBLISHED'
											? 'border-gray-200 text-[#3D3A49]'
											: 'border-emerald-200 bg-emerald-50 text-emerald-700'}"
									>
										{#if rowBusyId === item._id}
											Working…
										{:else}
											{item.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
										{/if}
									</button>
									{#if item.status !== 'ARCHIVED'}
										<button
											type="button"
											on:click={() => {
												archiveError = '';
												archiveTarget = item;
											}}
											class="min-h-[44px] flex-1 rounded-xl border border-gray-200 px-3 py-2 text-xs font-medium text-[#5F5C6D]"
										>
											Archive
										</button>
									{/if}
								{/if}
								{#if canDelete}
									{#if item.isSystem}
										<p
											class="w-full rounded-xl border border-dashed border-gray-200 px-3 py-2 text-[11px] text-[#9B98A8]"
										>
											Built-in guide — delete is locked. Archive it instead.
										</p>
									{:else}
										<button
											type="button"
											on:click={() => {
												deleteError = '';
												deleteTarget = item;
											}}
											class="min-h-[44px] flex-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700"
										>
											Delete
										</button>
									{/if}
								{/if}
							</div>
						</div>
					{/each}
				</div>

				<!-- Pagination -->
				{#if articlesPage.totalPages > 1}
					<div
						class="flex flex-col gap-3 rounded-xl bg-white px-4 py-3 text-xs text-[#5F5C6D] sm:flex-row sm:items-center sm:justify-between"
					>
						<span>
							Page {articlesPage.page} of {articlesPage.totalPages} ({articlesPage.total.toLocaleString()}
							total)
						</span>
						<div class="flex items-center gap-2">
							<button
								type="button"
								disabled={currentPage <= 1}
								on:click={() => void loadArticles(currentPage - 1)}
								class="min-h-[44px] rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-[#3D3A49] disabled:opacity-40"
							>
								Previous
							</button>
							<button
								type="button"
								disabled={currentPage >= articlesPage.totalPages}
								on:click={() => void loadArticles(currentPage + 1)}
								class="min-h-[44px] rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-[#3D3A49] disabled:opacity-40"
							>
								Next
							</button>
						</div>
					</div>
				{/if}
			{:else}
				<div class="rounded-2xl border border-gray-100 bg-white py-14 text-center">
					<p class="text-sm font-medium text-[#3D3A49]">No matching articles</p>
					<p class="mt-1 text-xs text-[#7A7787]">
						{#if searchQuery || filterStatus !== 'ALL' || filterCategory !== 'ALL'}
							Try clearing the filters.
						{:else}
							Seed the built-in library to publish the starter guides, or write the first one
							yourself.
						{/if}
					</p>
					<div class="mt-4 flex flex-wrap items-center justify-center gap-2">
						{#if canPublish}
							<button
								type="button"
								on:click={() => {
									seedError = '';
									seedConfirmOpen = true;
								}}
								class="min-h-[44px] rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-medium text-[#3D3A49] transition hover:bg-gray-50"
							>
								Seed built-in library
							</button>
						{/if}
						{#if canCreate}
							<button
								type="button"
								on:click={startNewArticle}
								class="min-h-[44px] rounded-xl bg-[#17161E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#14131A]"
							>
								New article
							</button>
						{/if}
					</div>
				</div>
			{/if}
		{:else}
			<!-- ─────────────── VIEW B: EDITOR ─────────────── -->
			{#if editorLoading}
				<div class="space-y-4">
					<div class="h-28 animate-pulse rounded-2xl bg-white"></div>
					<div class="h-[420px] animate-pulse rounded-2xl bg-white"></div>
				</div>
			{:else if editorLoadError}
				<InlineRetry
					message="That help article could not be loaded"
					detail={editorLoadError}
					onRetry={retryEditorLoad}
				/>
				<button
					type="button"
					on:click={goBackToList}
					class="min-h-[44px] rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-medium text-[#3D3A49] transition hover:bg-gray-50"
				>
					Back to list
				</button>
			{:else}
				<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
					<!-- Main column -->
					<div class="space-y-4 lg:col-span-8">
						<!-- Title + slug -->
						<div class="space-y-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
							<div>
								<label for="help-title" class="block text-xs font-semibold text-[#3D3A49]">
									Title <span class="text-[#DB3E6C]">*</span>
								</label>
								<input
									id="help-title"
									type="text"
									bind:value={fTitle}
									maxlength="140"
									disabled={editorBusy}
									placeholder="How to create and price a ticket"
									class="mt-1 min-h-[44px] w-full rounded-xl border px-3.5 py-2 text-base font-semibold text-[#17161E] placeholder-[#9B98A8] focus:outline-none disabled:opacity-50 md:text-sm
										{fieldErrors.title ? 'border-rose-300 focus:border-rose-400' : 'border-gray-200 focus:border-[#513BE2]'}"
								/>
								{#if fieldErrors.title}
									<p class="mt-1 text-[11px] text-rose-600" role="alert">{fieldErrors.title}</p>
								{/if}
							</div>

							<div>
								<label for="help-slug" class="block text-xs font-semibold text-[#3D3A49]">
									Slug <span class="text-[#DB3E6C]">*</span>
								</label>
								<div class="mt-1 flex items-stretch gap-2">
									<div
										class="flex min-w-0 flex-1 items-center rounded-xl border bg-[#FAF9FC] px-3
											{fieldErrors.slug ? 'border-rose-300' : 'border-gray-200'}"
									>
										<span class="flex-shrink-0 font-mono text-[11px] text-[#9B98A8]">
											/help-center/
										</span>
										<input
											id="help-slug"
											type="text"
											value={fSlug}
											on:input={handleSlugInput}
											maxlength="90"
											disabled={editorBusy}
											spellcheck="false"
											autocomplete="off"
											placeholder="create-and-price-a-ticket"
											class="min-h-[44px] w-full min-w-0 border-0 bg-transparent px-1 py-2 font-mono text-base text-[#17161E] placeholder-[#9B98A8] focus:outline-none disabled:opacity-50 md:text-sm"
										/>
									</div>
									<button
										type="button"
										on:click={regenerateSlug}
										disabled={editorBusy || !fTitle.trim()}
										aria-label="Regenerate the slug from the title"
										title="Regenerate the slug from the title"
										class="flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-[#5F5C6D] transition hover:bg-gray-50 hover:text-[#17161E] disabled:opacity-40"
									>
										<svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
											<path
												d="M16 10a6 6 0 01-10.2 4.3M4 10a6 6 0 0110.2-4.3M4 5.5V9h3.5M16 14.5V11h-3.5"
												stroke="currentColor"
												stroke-width="1.6"
												stroke-linecap="round"
												stroke-linejoin="round"
											/>
										</svg>
									</button>
								</div>
								{#if fieldErrors.slug}
									<p class="mt-1 text-[11px] text-rose-600" role="alert">{fieldErrors.slug}</p>
								{:else}
									<p class="mt-1 text-[11px] text-[#7A7787]">
										Auto-derived from the title until you edit it. Changing a published slug breaks
										existing links to this guide.
									</p>
								{/if}
							</div>

							<div>
								<label for="help-excerpt" class="block text-xs font-semibold text-[#3D3A49]">
									Summary
								</label>
								<textarea
									id="help-excerpt"
									rows="3"
									bind:value={fExcerpt}
									maxlength={MAX_EXCERPT}
									disabled={editorBusy}
									placeholder="One or two sentences shown on the help centre index and in search results."
									class="mt-1 w-full rounded-xl border px-3.5 py-2 text-base text-[#17161E] placeholder-[#9B98A8] focus:outline-none disabled:opacity-50 md:text-sm
										{fieldErrors.excerpt ? 'border-rose-300 focus:border-rose-400' : 'border-gray-200 focus:border-[#513BE2]'}"
								></textarea>
								<div class="mt-1 flex items-center justify-between gap-2">
									{#if fieldErrors.excerpt}
										<p class="text-[11px] text-rose-600" role="alert">{fieldErrors.excerpt}</p>
									{:else}
										<p class="text-[11px] text-[#7A7787]">Plain text — no formatting.</p>
									{/if}
									<span
										class="flex-shrink-0 text-[11px] tabular-nums
											{fExcerpt.length > MAX_EXCERPT - 40 ? 'font-semibold text-[#DB3E6C]' : 'text-[#9B98A8]'}"
									>
										{fExcerpt.length}/{MAX_EXCERPT}
									</span>
								</div>
							</div>
						</div>

						<!-- Body -->
						<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
							<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
								<div>
									<h2 class="text-sm font-semibold text-[#17161E]">Guide body</h2>
									<p class="text-xs text-[#7A7787]">
										Headings, lists, links, quotes and images. Drag an image in, or use the toolbar —
										uploads go straight to the help centre media store.
									</p>
								</div>
							</div>

							<div
								class="overflow-hidden rounded-xl {fieldErrors.bodyHtml
									? 'ring-1 ring-rose-300'
									: ''}"
							>
								{#key editorKey}
									<RichTextEditor
										content={fBodyHtml}
										onChange={(html) => (fBodyHtml = html)}
										onImageUpload={uploadHelpImage}
										minHeight="420px"
										placeholder="Open with what the organizer is trying to do, then walk through it step by step…"
									/>
								{/key}
							</div>

							{#if fieldErrors.bodyHtml}
								<p class="mt-2 text-[11px] text-rose-600" role="alert">{fieldErrors.bodyHtml}</p>
							{/if}
						</div>

						<!-- Related links -->
						<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
							<div class="flex flex-wrap items-start justify-between gap-2">
								<div class="min-w-0">
									<h2 class="text-sm font-semibold text-[#17161E]">Take-me-there links</h2>
									<p class="mt-0.5 text-xs text-[#7A7787]">
										Up to {MAX_LINKS} contextual links rendered under the guide, so a reader can jump
										straight to the screen it describes.
									</p>
								</div>
								<button
									type="button"
									on:click={addLink}
									disabled={editorBusy || fLinks.length >= MAX_LINKS}
									class="min-h-[44px] flex-shrink-0 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#3D3A49] transition hover:bg-gray-50 disabled:opacity-40"
								>
									Add link
								</button>
							</div>

							<div
								class="mt-3 rounded-xl bg-[#FAF9FC] px-3.5 py-3 text-[11px] leading-relaxed text-[#5F5C6D]"
							>
								<strong class="text-[#3D3A49]">How the link kinds resolve.</strong>
								<span class="font-semibold">Latest event</span> resolves at read time to the reader's
								most recent event, and <span class="font-semibold">Latest collection</span> to their
								most recent collection — so the same guide sends every organizer to their own data. For
								both of those, the path field is <strong>only the suffix after the id</strong>, for
								example
								<span class="font-mono">/registration</span>
								becomes <span class="font-mono">/events/&lt;id&gt;/registration</span>.
								<span class="font-semibold">Static link</span> takes a complete app path such as
								<span class="font-mono">/pricing</span>, and
								<span class="font-semibold">Create event</span> always opens
								<span class="font-mono">/create-event</span> with no path at all.
							</div>

							{#if fLinks.length === 0}
								<p
									class="mt-3 rounded-xl border border-dashed border-gray-200 py-6 text-center text-xs text-[#7A7787]"
								>
									No links yet. A guide about ticket creation should link to the ticket tab of the
									reader's latest event.
								</p>
							{:else}
								<div class="mt-3 space-y-3">
									{#each fLinks as link, i}
										<div class="rounded-xl border border-gray-100 p-3.5">
											<div class="flex items-center justify-between gap-2">
												<span class="text-[11px] font-semibold tracking-wider text-[#9B98A8] uppercase">
													Link {i + 1}
												</span>
												<button
													type="button"
													on:click={() => removeLink(i)}
													disabled={editorBusy}
													aria-label="Remove link {i + 1}"
													class="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#9B98A8] transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
												>
													<svg
														width="16"
														height="16"
														viewBox="0 0 20 20"
														fill="none"
														aria-hidden="true"
													>
														<path
															d="M5 5l10 10M15 5L5 15"
															stroke="currentColor"
															stroke-width="1.8"
															stroke-linecap="round"
														/>
													</svg>
												</button>
											</div>

											<div class="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
												<div>
													<span class="block text-xs font-medium text-[#3D3A49]">Kind</span>
													<div class="mt-1">
														<CustomSelect
															id="help-link-kind-{i}"
															value={link.kind}
															options={linkKindOptions}
															disabled={editorBusy}
															ariaLabel="Link {i + 1} kind"
															triggerClass="w-full"
															onChange={(v) => setLinkKind(i, String(v))}
														/>
													</div>
												</div>

												<div>
													<label
														for="help-link-label-{i}"
														class="block text-xs font-medium text-[#3D3A49]"
													>
														Label <span class="text-[#DB3E6C]">*</span>
													</label>
													<input
														id="help-link-label-{i}"
														type="text"
														value={link.label}
														on:input={(e) => updateLink(i, 'label', e.currentTarget.value)}
														maxlength="80"
														disabled={editorBusy}
														placeholder="Open my ticket settings"
														class="mt-1 min-h-[44px] w-full rounded-xl border border-gray-200 px-3 py-2 text-base text-[#17161E] placeholder-[#9B98A8] focus:border-[#513BE2] focus:outline-none disabled:opacity-50 md:text-sm"
													/>
												</div>
											</div>

											<div class="mt-3">
												<label
													for="help-link-path-{i}"
													class="block text-xs font-medium text-[#3D3A49]"
												>
													{link.kind === 'LATEST_EVENT' || link.kind === 'LATEST_COLLECTION'
														? 'Path suffix'
														: 'Path'}
												</label>
												<input
													id="help-link-path-{i}"
													type="text"
													value={link.path}
													on:input={(e) => updateLink(i, 'path', e.currentTarget.value)}
													maxlength="160"
													spellcheck="false"
													autocomplete="off"
													disabled={editorBusy || link.kind === 'CREATE_EVENT'}
													placeholder={linkPathPlaceholder(link.kind)}
													class="mt-1 min-h-[44px] w-full rounded-xl border border-gray-200 px-3 py-2 font-mono text-base text-[#17161E] placeholder-[#9B98A8] focus:border-[#513BE2] focus:outline-none disabled:bg-gray-50 disabled:opacity-60 md:text-sm"
												/>
												<p class="mt-1 text-[11px] leading-relaxed text-[#7A7787]">
													{linkPathHint(link.kind)}
												</p>
											</div>

											<div class="mt-3">
												<label
													for="help-link-desc-{i}"
													class="block text-xs font-medium text-[#3D3A49]"
												>
													Description (optional)
												</label>
												<input
													id="help-link-desc-{i}"
													type="text"
													value={link.description || ''}
													on:input={(e) => updateLink(i, 'description', e.currentTarget.value)}
													maxlength="160"
													disabled={editorBusy}
													placeholder="Shown as a second line under the link label"
													class="mt-1 min-h-[44px] w-full rounded-xl border border-gray-200 px-3 py-2 text-base text-[#17161E] placeholder-[#9B98A8] focus:border-[#513BE2] focus:outline-none disabled:opacity-50 md:text-sm"
												/>
											</div>

											{#if fieldErrors[`link-${i}`]}
												<p class="mt-2 text-[11px] text-rose-600" role="alert">
													{fieldErrors[`link-${i}`]}
												</p>
											{/if}
										</div>
									{/each}
								</div>
							{/if}
						</div>
					</div>

					<!-- Sidebar column -->
					<div class="space-y-4 lg:col-span-4">
						<!-- Status card -->
						<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
							<div class="flex items-center justify-between gap-2">
								<h2 class="text-sm font-semibold text-[#17161E]">Status</h2>
								<span
									class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold {statusPillClass(
										editingArticle?.status || 'DRAFT'
									)}"
								>
									{statusLabel(editingArticle?.status || 'DRAFT')}
								</span>
							</div>
							<dl class="mt-3 space-y-2 text-[11px]">
								<div class="flex items-center justify-between gap-2">
									<dt class="text-[#7A7787]">Published</dt>
									<dd class="font-medium text-[#3D3A49]">
										{formatDate(editingArticle?.publishedAt)}
									</dd>
								</div>
								<div class="flex items-center justify-between gap-2">
									<dt class="text-[#7A7787]">Views</dt>
									<dd class="font-medium text-[#3D3A49]">
										{(editingArticle?.viewCount || 0).toLocaleString()}
									</dd>
								</div>
								<div class="flex items-center justify-between gap-2">
									<dt class="text-[#7A7787]">Author</dt>
									<dd class="truncate font-medium text-[#3D3A49]">
										{editingArticle?.authorName || '—'}
									</dd>
								</div>
								<div class="flex items-center justify-between gap-2">
									<dt class="text-[#7A7787]">Last edited by</dt>
									<dd class="truncate font-medium text-[#3D3A49]">
										{editingArticle?.lastEditedByName || '—'}
									</dd>
								</div>
								{#if editingArticle?.isSystem}
									<div class="rounded-lg bg-[#513BE2]/8 px-2.5 py-2 text-[11px] text-[#513BE2]">
										Built-in guide. Edits are kept, but it cannot be deleted — archive it instead.
									</div>
								{/if}
							</dl>
						</div>

						<!-- Filing -->
						<div class="space-y-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
							<h2 class="text-sm font-semibold text-[#17161E]">Filing</h2>

							<div>
								<span class="block text-xs font-semibold text-[#3D3A49]">
									Category <span class="text-[#DB3E6C]">*</span>
								</span>
								<div class="mt-1">
									<CustomSelect
										id="help-category"
										bind:value={fCategory}
										options={categoryEditorOptions}
										disabled={editorBusy}
										ariaLabel="Article category"
										triggerClass="w-full"
									/>
								</div>
								{#if fieldErrors.category}
									<p class="mt-1 text-[11px] text-rose-600" role="alert">{fieldErrors.category}</p>
								{/if}
							</div>

							<div>
								<label for="help-icon" class="block text-xs font-semibold text-[#3D3A49]">Icon</label>
								<div class="mt-1 flex items-center gap-2">
									<div
										class="flex h-[44px] w-[44px] flex-shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-[#FAF9FC] text-[#513BE2]"
									>
										{#if fIcon.trim()}
											<Icon icon={fIcon.trim()} width="20" />
										{:else}
											<svg
												width="18"
												height="18"
												viewBox="0 0 20 20"
												fill="none"
												aria-hidden="true"
												class="text-[#C7C4D2]"
											>
												<path
													d="M4 4h12v12H4z"
													stroke="currentColor"
													stroke-width="1.5"
													stroke-linejoin="round"
												/>
											</svg>
										{/if}
									</div>
									<input
										id="help-icon"
										type="text"
										bind:value={fIcon}
										maxlength="60"
										spellcheck="false"
										autocomplete="off"
										disabled={editorBusy}
										placeholder="solar:ticket-bold"
										class="min-h-[44px] w-full min-w-0 rounded-xl border border-gray-200 px-3 py-2 font-mono text-base text-[#17161E] placeholder-[#9B98A8] focus:border-[#513BE2] focus:outline-none disabled:opacity-50 md:text-sm"
									/>
								</div>
								<p class="mt-1 text-[11px] text-[#7A7787]">
									An Iconify name, e.g. <span class="font-mono">solar:ticket-bold</span> or
									<span class="font-mono">mdi:account-group</span>. The preview on the left confirms
									the name resolves.
								</p>
							</div>

							<div>
								<label for="help-tags" class="block text-xs font-semibold text-[#3D3A49]">Tags</label>
								<div
									class="mt-1 flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-2 py-1.5 focus-within:border-[#513BE2]"
								>
									{#each fTags as tag (tag)}
										<span
											class="inline-flex items-center gap-1 rounded-full bg-[#513BE2]/10 py-1 pr-1 pl-2.5 text-[11px] font-medium text-[#513BE2]"
										>
											{tag}
											<button
												type="button"
												on:click={() => removeTag(tag)}
												disabled={editorBusy}
												aria-label="Remove tag {tag}"
												class="flex h-5 w-5 items-center justify-center rounded-full transition hover:bg-[#513BE2]/20 disabled:opacity-40"
											>
												<svg
													width="10"
													height="10"
													viewBox="0 0 20 20"
													fill="none"
													aria-hidden="true"
												>
													<path
														d="M5 5l10 10M15 5L5 15"
														stroke="currentColor"
														stroke-width="2.4"
														stroke-linecap="round"
													/>
												</svg>
											</button>
										</span>
									{/each}
									<input
										id="help-tags"
										type="text"
										bind:value={fTagInput}
										on:keydown={handleTagKeydown}
										on:blur={addTag}
										maxlength="32"
										disabled={editorBusy}
										placeholder={fTags.length ? 'Add another…' : 'tickets, pricing, refunds…'}
										class="min-h-[32px] flex-1 border-0 bg-transparent px-1 py-1 text-base text-[#17161E] placeholder-[#9B98A8] focus:outline-none disabled:opacity-50 md:text-sm"
									/>
								</div>
								<p class="mt-1 text-[11px] text-[#7A7787]">
									Press Enter or comma to add a tag. Backspace on an empty field removes the last one.
								</p>
							</div>

							<div>
								<label for="help-order" class="block text-xs font-semibold text-[#3D3A49]">
									Order
								</label>
								<input
									id="help-order"
									type="number"
									bind:value={fOrder}
									min="0"
									max="9999"
									step="1"
									disabled={editorBusy}
									class="mt-1 min-h-[44px] w-full rounded-xl border px-3 py-2 text-base text-[#17161E] focus:outline-none disabled:opacity-50 md:text-sm
										{fieldErrors.order ? 'border-rose-300' : 'border-gray-200 focus:border-[#513BE2]'}"
								/>
								<p class="mt-1 text-[11px] text-[#7A7787]">
									Lower sorts first inside the category. Leave at 100 unless this guide should lead.
								</p>
								{#if fieldErrors.order}
									<p class="mt-1 text-[11px] text-rose-600" role="alert">{fieldErrors.order}</p>
								{/if}
							</div>
						</div>

						<!-- Cover image -->
						<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
							<h2 class="text-sm font-semibold text-[#17161E]">Cover image</h2>
							<p class="mt-0.5 text-xs text-[#7A7787]">
								Shown at the top of the guide and on social cards. PNG, JPEG, GIF or WebP, up to 5MB.
							</p>

							<input
								bind:this={coverInputEl}
								type="file"
								accept="image/png,image/jpeg,image/jpg,image/gif,image/webp"
								class="hidden"
								on:change={handleCoverSelected}
							/>

							{#if fCoverImageUrl}
								<div class="mt-3 overflow-hidden rounded-xl border border-gray-100">
									<img
										src={fCoverImageUrl}
										alt="Cover image preview for {fTitle || 'this guide'}"
										class="h-36 w-full object-cover"
									/>
								</div>
								<div class="mt-2 flex flex-wrap gap-2">
									<button
										type="button"
										on:click={() => coverInputEl?.click()}
										disabled={editorBusy}
										class="min-h-[44px] flex-1 rounded-xl border border-gray-200 px-3 py-2 text-xs font-medium text-[#3D3A49] transition hover:bg-gray-50 disabled:opacity-50"
									>
										{uploadingCover ? 'Uploading…' : 'Replace'}
									</button>
									<button
										type="button"
										on:click={removeCover}
										disabled={editorBusy}
										class="min-h-[44px] flex-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
									>
										Remove
									</button>
								</div>
							{:else}
								<button
									type="button"
									on:click={() => coverInputEl?.click()}
									disabled={editorBusy}
									class="mt-3 flex min-h-[96px] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-gray-300 bg-[#FAF9FC] px-3 py-4 text-xs font-medium text-[#5F5C6D] transition hover:border-[#513BE2] hover:text-[#513BE2] disabled:opacity-50"
								>
									<svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
										<path
											d="M10 13.5V4.5M10 4.5L6.5 8M10 4.5L13.5 8M3.5 14v1.5A1.5 1.5 0 005 17h10a1.5 1.5 0 001.5-1.5V14"
											stroke="currentColor"
											stroke-width="1.6"
											stroke-linecap="round"
											stroke-linejoin="round"
										/>
									</svg>
									{uploadingCover ? 'Uploading…' : 'Upload a cover image'}
								</button>
							{/if}
						</div>

						<!-- SEO -->
						<div class="space-y-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
							<div>
								<h2 class="text-sm font-semibold text-[#17161E]">Search listing</h2>
								<p class="mt-0.5 text-xs text-[#7A7787]">
									Overrides the title and summary used by search engines and link previews.
								</p>
							</div>

							<div>
								<label for="help-seo-title" class="block text-xs font-semibold text-[#3D3A49]">
									SEO title
								</label>
								<input
									id="help-seo-title"
									type="text"
									bind:value={fSeoTitle}
									maxlength="70"
									disabled={editorBusy}
									placeholder={fTitle || 'Defaults to the article title'}
									class="mt-1 min-h-[44px] w-full rounded-xl border border-gray-200 px-3 py-2 text-base text-[#17161E] placeholder-[#9B98A8] focus:border-[#513BE2] focus:outline-none disabled:opacity-50 md:text-sm"
								/>
							</div>

							<div>
								<label for="help-seo-desc" class="block text-xs font-semibold text-[#3D3A49]">
									SEO description
								</label>
								<textarea
									id="help-seo-desc"
									rows="3"
									bind:value={fSeoDescription}
									maxlength={MAX_SEO_DESCRIPTION}
									disabled={editorBusy}
									placeholder="Defaults to the summary above."
									class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-base text-[#17161E] placeholder-[#9B98A8] focus:border-[#513BE2] focus:outline-none disabled:opacity-50 md:text-sm"
								></textarea>
								<div class="mt-1 text-right">
									<span class="text-[11px] tabular-nums text-[#9B98A8]">
										{fSeoDescription.length}/{MAX_SEO_DESCRIPTION}
									</span>
								</div>
							</div>
						</div>

						{#if editingArticle && editingArticle.revisions && editingArticle.revisions.length > 0}
							<div class="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xs">
								<h2 class="text-sm font-semibold text-[#17161E]">
									Revisions ({editingArticle.revisions.length})
								</h2>
								<p class="mt-0.5 text-xs text-[#7A7787]">The last 10 saves are kept server-side.</p>
								<ul class="mt-3 space-y-2">
									{#each editingArticle.revisions.slice(0, 10) as rev, i (rev._id || i)}
										<li class="rounded-xl border border-gray-100 px-3 py-2">
											<p class="truncate text-[11px] font-medium text-[#3D3A49]">{rev.title}</p>
											<p class="mt-0.5 text-[11px] text-[#9B98A8]">
												{rev.editedByName || 'Admin'} · {formatRelative(rev.editedAt)}
											</p>
										</li>
									{/each}
								</ul>
							</div>
						{/if}
					</div>
				</div>

				<!-- Sticky action bar -->
				<div
					class="sticky bottom-0 z-20 rounded-2xl border border-gray-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(23,22,30,0.06)] backdrop-blur sm:px-5"
				>
					{#if formError}
						<p class="mb-2.5 rounded-xl bg-rose-50 px-3 py-2 text-[11px] text-rose-700" role="alert">
							{formError}
						</p>
					{/if}

					<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<div class="flex min-w-0 items-center gap-2">
							{#if isDirty}
								<span
									class="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800"
									role="status"
								>
									<span class="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true"></span>
									Unsaved changes
								</span>
							{:else}
								<span class="text-[11px] text-[#7A7787]" role="status">
									{editingId ? 'All changes saved' : 'Nothing written yet'}
								</span>
							{/if}
						</div>

						<div class="flex flex-wrap items-center gap-2">
							<button
								type="button"
								on:click={requestBackToList}
								disabled={editorBusy}
								class="min-h-[44px] rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-[#3D3A49] transition hover:bg-gray-50 disabled:opacity-50"
							>
								Back to list
							</button>

							{#if isPublished && previewHref}
								<a
									href={previewHref}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-[#3D3A49] transition hover:bg-gray-50"
								>
									Preview
									<svg width="13" height="13" viewBox="0 0 20 20" fill="none" aria-hidden="true">
										<path
											d="M8 4.5h7.5V12M15.5 4.5L9 11M13 12.5v3H4.5v-9h3"
											stroke="currentColor"
											stroke-width="1.6"
											stroke-linecap="round"
											stroke-linejoin="round"
										/>
									</svg>
								</a>
							{:else}
								<button
									type="button"
									disabled
									title="Publish the guide first — preview opens the live public page."
									class="inline-flex min-h-[44px] cursor-not-allowed items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-[#9B98A8] opacity-70"
								>
									Preview
								</button>
							{/if}

							{#if canCreate}
								<button
									type="button"
									on:click={handleSaveDraft}
									disabled={editorBusy}
									class="min-h-[44px] rounded-xl border border-[#17161E] bg-white px-4 py-2 text-xs font-semibold text-[#17161E] transition hover:bg-gray-50 disabled:opacity-50"
								>
									{saving ? 'Saving…' : isPublished ? 'Save changes' : 'Save draft'}
								</button>
							{/if}

							{#if canPublish}
								<button
									type="button"
									on:click={handlePublishFromEditor}
									disabled={editorBusy}
									class="min-h-[44px] rounded-xl bg-gradient-to-r from-[#DB3E6C] via-[#AB46DD] to-[#513BE2] px-5 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
								>
									{#if publishing}
										Publishing…
									{:else if isPublished}
										Save &amp; republish
									{:else}
										Publish
									{/if}
								</button>
							{/if}
						</div>
					</div>

					{#if !isPublished}
						<p class="mt-2 text-[11px] text-[#7A7787]">
							Preview opens the live public page, so it unlocks once this guide is published.
						</p>
					{/if}
				</div>
			{/if}
		{/if}
	</div>

	<!-- ─────────────── DIALOGS ─────────────── -->

	<ConfirmModal
		open={seedConfirmOpen}
		title="Seed the built-in library?"
		message="This publishes Rondwell's built-in starter guides into the help centre."
		detail="The seed is idempotent: any slug that already exists is skipped, never overwritten, so nothing you have written or edited is touched. Run it as many times as you like."
		confirmLabel="Seed library"
		busy={seeding}
		errorMessage={seedError || null}
		onConfirm={confirmSeed}
		onCancel={() => {
			if (!seeding) {
				seedConfirmOpen = false;
				seedError = '';
			}
		}}
	/>

	<ConfirmModal
		open={archiveTarget !== null}
		title="Archive this guide?"
		message="{archiveTarget?.title ||
			'This guide'} disappears from the public help centre immediately."
		detail="Archiving is reversible — publish it again at any time. Existing links to it will 404 while archived."
		tone="warning"
		confirmLabel="Archive"
		busy={archiving}
		errorMessage={archiveError || null}
		onConfirm={confirmArchive}
		onCancel={() => {
			if (!archiving) {
				archiveTarget = null;
				archiveError = '';
			}
		}}
	/>

	<ConfirmModal
		open={deleteTarget !== null}
		title="Delete this guide permanently?"
		message="{deleteTarget?.title || 'This guide'} and its revision history are removed for good."
		detail="This cannot be undone. If you only want it off the public site, archive it instead."
		danger
		confirmPhrase="DELETE"
		confirmLabel="Delete forever"
		busy={deleting}
		errorMessage={deleteError || null}
		onConfirm={confirmDelete}
		onCancel={() => {
			if (!deleting) {
				deleteTarget = null;
				deleteError = '';
			}
		}}
	/>

	<ConfirmModal
		open={discardConfirmOpen}
		title="Discard unsaved changes?"
		message="This guide has edits that have not been saved yet."
		detail="Going back to the list throws them away."
		tone="warning"
		confirmLabel="Discard changes"
		cancelLabel="Keep editing"
		onConfirm={goBackToList}
		onCancel={() => (discardConfirmOpen = false)}
	/>
</ModuleGuard>
