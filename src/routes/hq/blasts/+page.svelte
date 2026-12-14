<!--
	Platform broadcasts — Rondwell's own marketing and announcement emails.

	Distinct from the organizer-owned event blast and the collection newsletter:
	these go out under Rondwell's name to Rondwell's users, so they use the
	platform's own template and draw on no organizer allowance.

	The composer reuses the TipTap setup from the collection newsletter modal
	(same extensions, same toolbar, same ProseMirror styling) and adds the two
	things a marketing send needs on top: a configurable call-to-action button
	and an audience picker that shows the reach before anything is sent.
-->
<script lang="ts">
	import {
		AUDIENCE_OPTIONS,
		BLAST_STATUS_STYLES,
		cancelBlast,
		createBlast,
		deleteBlast,
		getBlast,
		listBlasts,
		previewAudience,
		sendBlast,
		sendTestBlast,
		updateBlast,
		uploadAdminBlastImage,
		type AudienceCounts,
		type BlastAudience,
		type BlastPayload,
		type EmailBlast
	} from '$lib/services/adminBlast.services';
	import { sanitizeHtml } from '$lib/security/sanitizeHtml';
	import { adminRbac, hasAdminPermission } from '$lib/stores/adminRbac.store';
	import { toast } from '$lib/stores/toast.store';
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import Select from '$lib/components/hq/PlanSelect.svelte';
	// The same date/time pickers the organizer-facing platform uses, so a
	// scheduled broadcast is picked exactly the way a scheduled event is.
	import DatePickerModal from '../../(app)/create-event/components/DatePickerModal.svelte';
	import TimeModal from '../../(app)/create-event/components/TimeModal.svelte';
	import { clickOutside } from '$lib/utils/constant';
	import Icon from '@iconify/svelte';
	import Image from '@tiptap/extension-image';
	import Link from '@tiptap/extension-link';
	import PlaceholderExtension from '@tiptap/extension-placeholder';
	import StarterKit from '@tiptap/starter-kit';
	import { onDestroy, onMount } from 'svelte';
	import { createEditor, Editor, EditorContent } from 'svelte-tiptap';
	import type { Readable } from 'svelte/store';

	// ── List ─────────────────────────────────────────────────────────────
	let blasts: EmailBlast[] = [];
	let total = 0;
	let loading = true;
	let listError = '';
	let statusFilter = '';
	let refreshTimer: ReturnType<typeof setInterval> | null = null;

	// ── Composer ─────────────────────────────────────────────────────────
	let showComposer = false;
	let editingId: string | null = null;
	let subject = '';
	let heading = '';
	let previewText = '';
	let htmlContent = '';
	let heroImageUrl = '';

	// CTA
	let ctaEnabled = false;
	let ctaText = '';
	let ctaUrl = '';
	let ctaColor = '#513BE2';
	let ctaTextColor = '#FFFFFF';
	let ctaStyle: 'solid' | 'outline' = 'solid';

	// Audience
	let audience: BlastAudience = 'ALL';
	let customEmailsRaw = '';
	let counts: AudienceCounts | null = null;
	let countsLoading = false;
	let countsError = '';
	let countsTimer: ReturnType<typeof setTimeout>;

	// Channels
	let channelEmail = true;
	let channelInApp = false;
	let inAppTitle = '';
	let inAppBody = '';

	// Scheduling
	let mode: 'now' | 'schedule' | 'draft' = 'now';
	let scheduledDate: Date | null = null;
	/** 12-hour label from TimeModal, e.g. "7:30 PM". */
	let scheduledTime = '';
	let showDatePicker = false;
	let showTimePicker = false;

	const STATUS_OPTIONS = [
		{ value: '', label: 'All statuses' },
		{ value: 'DRAFT', label: 'Draft' },
		{ value: 'SCHEDULED', label: 'Scheduled' },
		{ value: 'SENDING', label: 'Sending' },
		{ value: 'SENT', label: 'Sent' },
		{ value: 'PARTIALLY_SENT', label: 'Partially sent' },
		{ value: 'FAILED', label: 'Failed' },
		{ value: 'CANCELLED', label: 'Cancelled' }
	];

	/**
	 * Fold the picked date and 12-hour time label into one local Date.
	 * Returns null until both halves are chosen — a date with no time would
	 * silently schedule the send for midnight.
	 */
	function scheduledAtDate(): Date | null {
		if (!scheduledDate || !scheduledTime) return null;
		const [clock, meridiem] = scheduledTime.trim().split(' ');
		const [rawHours, rawMinutes] = clock.split(':').map(Number);
		if (Number.isNaN(rawHours) || Number.isNaN(rawMinutes)) return null;
		let hours = rawHours % 12;
		if (meridiem?.toUpperCase() === 'PM') hours += 12;
		const dt = new Date(scheduledDate);
		dt.setHours(hours, rawMinutes, 0, 0);
		return dt;
	}

	$: scheduledAt = scheduledDate && scheduledTime ? scheduledAtDate() : null;
	$: scheduleInPast = Boolean(scheduledAt && scheduledAt.getTime() < Date.now());

	// Flow
	let saving = false;
	let composerError = '';
	let successMsg = '';
	let testing = false;
	let confirmSend = false;
	let showPreview = false;
	/** Composer content as last loaded/saved; Escape or a backdrop click never silently discards edits. */
	let composerBaseline = '';
	let discardConfirmOpen = false;

	// ── List actions (one ConfirmModal for the whole list) ───────────────
	type BlastAction = 'send' | 'cancel' | 'delete';
	let pendingAction: { kind: BlastAction; blast: EmailBlast } | null = null;
	let actionBusy = false;
	let actionError = '';

	/**
	 * Sends from the list need the operator to type SEND when the broadcast
	 * targets everyone or at least this many recipients. At that size a
	 * mistaken send is a platform-wide incident: it cannot be recalled, and the
	 * unsubscribes and spam complaints it draws hurt deliverability for every
	 * Rondwell email. Smaller custom and test lists keep a one-step confirm.
	 */
	const TYPED_CONFIRM_MIN_RECIPIENTS = 1000;

	let emailEditor: Readable<Editor>;
	let showLinkInput = false;
	let linkUrl = '';
	let showImageUrlInput = false;
	let imageUrlInput = '';
	let heroUploading = false;
	let inlineUploading = false;
	let isDraggingImage = false;
	let heroImageInput: HTMLInputElement;
	let inlineImageInput: HTMLInputElement;

	const ALLOWED_BLAST_IMAGE_TYPES = new Set([
		'image/jpeg',
		'image/jpg',
		'image/png',
		'image/gif',
		'image/webp'
	]);

	$: canCreate = hasAdminPermission($adminRbac, 'blasts.create');
	$: canSend = hasAdminPermission($adminRbac, 'blasts.send');
	$: canDelete = hasAdminPermission($adminRbac, 'blasts.delete');
	$: isReadOnly = !canCreate && !canSend && !canDelete;

	$: customEmails = customEmailsRaw
		.split(/[\s,;]+/)
		.map((e) => e.trim().toLowerCase())
		.filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

	// `deliverable` is what actually gets sent — `withEmail` still counts users
	// who opted out of marketing, whom the dispatcher drops.
	$: reach =
		audience === 'CUSTOM' ? customEmails.length : (counts?.deliverable ?? counts?.withEmail ?? null);

	$: hasUsableBody =
		htmlContent.replace(/<[^>]*>/g, '').trim().length >= 10 || /<img\b/i.test(htmlContent);

	$: canSubmit =
		subject.trim().length >= 3 &&
		hasUsableBody &&
		(channelEmail || channelInApp) &&
		(audience !== 'CUSTOM' || customEmails.length > 0) &&
		(!ctaEnabled || (ctaText.trim() && /^https?:\/\//i.test(ctaUrl.trim()))) &&
		(mode !== 'schedule' || (Boolean(scheduledAt) && !scheduleInPast)) &&
		!saving &&
		!heroUploading &&
		!inlineUploading;

	onMount(() => {
		load();
		// A send runs in the background on the server, so the list needs to keep
		// itself current while a blast is in flight.
		refreshTimer = setInterval(() => {
			if (!showComposer && blasts.some((b) => b.status === 'SENDING')) load(true);
		}, 5000);
	});

	onDestroy(() => {
		if (refreshTimer) clearInterval(refreshTimer);
		$emailEditor?.destroy();
	});

	async function load(silent = false) {
		if (!silent) loading = true;
		listError = '';
		try {
			const result = await listBlasts({ limit: 30, status: statusFilter || undefined });
			blasts = result.blasts;
			total = result.total;
		} catch (e: any) {
			listError = e?.message || 'Failed to load broadcasts';
		} finally {
			loading = false;
		}
	}

	function validateBlastImageFile(file: File): string | null {
		const mime = String(file.type || '').toLowerCase();
		if (!ALLOWED_BLAST_IMAGE_TYPES.has(mime)) {
			return 'Please choose a PNG, JPEG, GIF, or WebP image.';
		}
		if (file.size > 5 * 1024 * 1024) {
			return 'Images must be 5MB or smaller.';
		}
		return null;
	}

	async function uploadEditorImages(files: FileList | File[]) {
		const list = Array.from(files || []).filter(Boolean);
		if (list.length === 0) return;
		composerError = '';
		inlineUploading = true;
		try {
			for (const file of list) {
				const err = validateBlastImageFile(file);
				if (err) {
					composerError = err;
					continue;
				}
				const url = await uploadAdminBlastImage(file);
				$emailEditor?.chain().focus().setImage({ src: url, alt: file.name.replace(/\.[^/.]+$/, '') }).run();
			}
		} catch (err: any) {
			composerError = err?.message || 'Failed to upload image';
		} finally {
			inlineUploading = false;
			isDraggingImage = false;
		}
	}

	function initEditor(initialHtml = '') {
		emailEditor = createEditor({
			extensions: [
				StarterKit.configure({
					link: false,
					heading: { levels: [1, 2, 3] }
				}),
				PlaceholderExtension.configure({ placeholder: 'Write your announcement or drag & drop images here…' }),
				Image.configure({ inline: false, allowBase64: false }),
				Link.configure({
					openOnClick: false,
					HTMLAttributes: { class: 'text-blue-600 underline cursor-pointer' }
				})
			],
			editorProps: {
				handleDrop: (_view, event) => {
					isDraggingImage = false;
					const files = event?.dataTransfer?.files;
					if (!files || files.length === 0) return false;
					const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
					if (imageFiles.length === 0) return false;
					event.preventDefault();
					void uploadEditorImages(imageFiles);
					return true;
				},
				handlePaste: (_view, event) => {
					const items = event?.clipboardData?.items;
					if (!items) return false;
					const pastedImages: File[] = [];
					for (const item of Array.from(items)) {
						if (item.kind === 'file' && item.type.startsWith('image/')) {
							const f = item.getAsFile();
							if (f) pastedImages.push(f);
						}
					}
					if (pastedImages.length === 0) return false;
					event.preventDefault();
					void uploadEditorImages(pastedImages);
					return true;
				}
			},
			content: initialHtml,
			onUpdate: ({ editor }) => {
				htmlContent = editor.getHTML();
			}
		});
		htmlContent = initialHtml;
	}

	function resetComposer() {
		editingId = null;
		subject = '';
		heading = '';
		previewText = '';
		htmlContent = '';
		heroImageUrl = '';
		ctaEnabled = false;
		ctaText = '';
		ctaUrl = '';
		ctaColor = '#513BE2';
		ctaTextColor = '#FFFFFF';
		ctaStyle = 'solid';
		audience = 'ALL';
		customEmailsRaw = '';
		counts = null;
		countsError = '';
		channelEmail = true;
		channelInApp = false;
		inAppTitle = '';
		inAppBody = '';
		mode = canSend ? 'now' : 'draft';
		scheduledDate = null;
		scheduledTime = '';
		showDatePicker = false;
		showTimePicker = false;
		composerError = '';
		successMsg = '';
		confirmSend = false;
		showPreview = false;
	}

	/** Everything the operator can type or pick; the send mode alone is not content. */
	function composerFingerprint(): string {
		return JSON.stringify([
			subject,
			heading,
			previewText,
			htmlContent,
			heroImageUrl,
			ctaEnabled,
			ctaText,
			ctaUrl,
			ctaColor,
			ctaTextColor,
			ctaStyle,
			audience,
			customEmailsRaw,
			channelEmail,
			channelInApp,
			inAppTitle,
			inAppBody,
			scheduledDate?.getTime() ?? null,
			scheduledTime
		]);
	}

	function markComposerPristine() {
		composerBaseline = composerFingerprint();
	}

	function openComposer() {
		resetComposer();
		showComposer = true;
		initEditor('');
		markComposerPristine();
		refreshCounts();
	}

	async function openForEdit(id: string) {
		resetComposer();
		showComposer = true;
		markComposerPristine();
		try {
			const b = await getBlast(id);
			editingId = b._id;
			subject = b.subject;
			heading = b.heading ?? '';
			previewText = b.previewText ?? '';
			heroImageUrl = b.heroImageUrl ?? '';
			if (b.cta) {
				ctaEnabled = true;
				ctaText = b.cta.text;
				ctaUrl = b.cta.url;
				ctaColor = b.cta.color;
				ctaTextColor = b.cta.textColor;
				ctaStyle = b.cta.style;
			}
			audience = b.audience;
			customEmailsRaw = (b.filters?.emails ?? []).join('\n');
			channelEmail = b.channels?.email ?? true;
			channelInApp = b.channels?.inApp ?? false;
			inAppTitle = b.inAppTitle ?? '';
			inAppBody = b.inAppBody ?? '';
			if (b.scheduledAt) {
				mode = 'schedule';
				// Split the stored instant back into the two controls. TimeModal
				// works in 30-minute steps, so a time saved off-step is rounded
				// down to the nearest option it can actually show as selected.
				const d = new Date(b.scheduledAt);
				scheduledDate = d;
				const hour12 = d.getHours() % 12 === 0 ? 12 : d.getHours() % 12;
				const meridiem = d.getHours() < 12 ? 'AM' : 'PM';
				scheduledTime = `${hour12}:${d.getMinutes() < 30 ? '00' : '30'} ${meridiem}`;
			} else {
				mode = 'draft';
			}
			initEditor(b.htmlContent);
			markComposerPristine();
			refreshCounts();
		} catch (e: any) {
			composerError = e?.message || 'Could not load that broadcast';
			initEditor('');
			markComposerPristine();
		}
	}

	function closeComposer() {
		discardConfirmOpen = false;
		showComposer = false;
		$emailEditor?.destroy();
		load();
	}

	/**
	 * Escape and backdrop clicks: collapse an open picker/popover first, and
	 * ask before throwing away unsaved content (closing destroys the editor).
	 */
	function requestCloseComposer() {
		if (saving || testing) return;
		if (showDatePicker || showTimePicker || showLinkInput || showImageUrlInput) {
			showDatePicker = false;
			showTimePicker = false;
			showLinkInput = false;
			showImageUrlInput = false;
			return;
		}
		if (composerFingerprint() !== composerBaseline) {
			discardConfirmOpen = true;
			return;
		}
		closeComposer();
	}

	function refreshCounts() {
		if (audience === 'CUSTOM') {
			counts = null;
			return;
		}
		clearTimeout(countsTimer);
		countsTimer = setTimeout(async () => {
			countsLoading = true;
			countsError = '';
			try {
				counts = await previewAudience(audience, { respectOptOut: true });
			} catch (e: any) {
				countsError = e?.message || 'Could not size this audience';
				counts = null;
			} finally {
				countsLoading = false;
			}
		}, 250);
	}

	function insertLink() {
		if (!linkUrl.trim()) return;
		$emailEditor
			?.chain()
			.focus()
			.setLink({ href: linkUrl.startsWith('http') ? linkUrl : `https://${linkUrl}` })
			.run();
		linkUrl = '';
		showLinkInput = false;
	}

	function triggerHeroUpload() {
		heroImageInput?.click();
	}

	async function handleHeroUpload(e: Event) {
		const target = e.target as HTMLInputElement;
		const file = target.files?.[0];
		target.value = '';
		if (!file) return;
		const err = validateBlastImageFile(file);
		if (err) {
			composerError = err;
			return;
		}
		heroUploading = true;
		composerError = '';
		try {
			heroImageUrl = await uploadAdminBlastImage(file);
		} catch (e: any) {
			composerError = e?.message || 'Failed to upload hero image';
		} finally {
			heroUploading = false;
		}
	}

	function triggerInlineImageUpload() {
		inlineImageInput?.click();
	}

	async function handleInlineImageSelect(e: Event) {
		const target = e.target as HTMLInputElement;
		const files = target.files;
		if (files && files.length > 0) {
			await uploadEditorImages(files);
		}
		target.value = '';
	}

	function insertImageFromUrl() {
		const url = imageUrlInput.trim();
		if (!url) return;
		if (!/^https?:\/\//i.test(url)) {
			composerError = 'Images must use a full http:// or https:// URL';
			return;
		}
		$emailEditor?.chain().focus().setImage({ src: url }).run();
		imageUrlInput = '';
		showImageUrlInput = false;
	}

	function buildPayload(sendNow: boolean): BlastPayload {
		return {
			subject: subject.trim(),
			heading: heading.trim() || undefined,
			previewText: previewText.trim() || undefined,
			htmlContent,
			heroImageUrl: heroImageUrl.trim() || null,
			cta: ctaEnabled
				? {
						text: ctaText.trim(),
						url: ctaUrl.trim(),
						color: ctaColor,
						textColor: ctaTextColor,
						style: ctaStyle
					}
				: null,
			audience,
			filters: {
				status: ['ACTIVE'],
				emails: audience === 'CUSTOM' ? customEmails : [],
				respectOptOut: true
			},
			channels: { email: channelEmail, inApp: channelInApp },
			inAppTitle: inAppTitle.trim() || undefined,
			inAppBody: inAppBody.trim() || undefined,
			scheduledAt: mode === 'schedule' ? (scheduledAt?.toISOString() ?? null) : null,
			sendNow
		};
	}

	async function handleSave() {
		// A send-to-everyone is irreversible and instantaneous. One deliberate
		// confirmation beats an undo that cannot exist.
		if (mode === 'now' && !confirmSend) {
			confirmSend = true;
			return;
		}

		saving = true;
		composerError = '';
		try {
			const payload = buildPayload(mode === 'now');
			const saved = editingId
				? await updateBlast(editingId, payload)
				: await createBlast(payload);
			editingId = saved._id;

			// An edit that switches to "send now" saves first, then sends.
			if (mode === 'now' && saved.status !== 'SENDING') {
				await sendBlast(saved._id);
			}

			markComposerPristine();
			successMsg =
				mode === 'now'
					? 'Your broadcast is going out now.'
					: mode === 'schedule'
						? 'Broadcast scheduled.'
						: 'Draft saved.';
			setTimeout(closeComposer, 1400);
		} catch (e: any) {
			composerError = e?.message || 'Could not save this broadcast';
			confirmSend = false;
		} finally {
			saving = false;
		}
	}

	async function handleTest() {
		testing = true;
		composerError = '';
		try {
			// A test needs a saved record to render from, so an unsaved composer
			// is persisted as a draft first.
			let id = editingId;
			if (!id) {
				const draft = await createBlast({ ...buildPayload(false), scheduledAt: null });
				id = draft._id;
				editingId = id;
			} else {
				await updateBlast(id, { ...buildPayload(false), scheduledAt: null });
			}
			successMsg = await sendTestBlast(id!);
			setTimeout(() => (successMsg = ''), 4000);
		} catch (e: any) {
			composerError = e?.message || 'Could not send the test email';
		} finally {
			testing = false;
		}
	}

	function requestBlastAction(kind: BlastAction, blast: EmailBlast) {
		actionError = '';
		pendingAction = { kind, blast };
	}

	function closeBlastAction() {
		if (actionBusy) return;
		pendingAction = null;
		actionError = '';
	}

	function channelLabel(b: EmailBlast): string {
		if (b.channels?.email && b.channels?.inApp) return 'email and in-app notification';
		return b.channels?.inApp ? 'in-app notification' : 'email';
	}

	function people(n: number): string {
		return `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'}`;
	}

	type ActionCopy = {
		title: string;
		message: string;
		detail: string;
		confirmLabel: string;
		cancelLabel: string;
		tone: 'danger' | 'warning';
		phrase: string;
	};

	// Copy mirrors admin-service: send/cancel only apply to DRAFT or SCHEDULED,
	// cancel keeps the record as CANCELLED (never sendable again), and delete
	// is a hard `deleteOne`.
	function blastActionCopy(kind: BlastAction, b: EmailBlast): ActionCopy {
		const scheduled = b.status === 'SCHEDULED' && b.scheduledAt ? fmtDate(b.scheduledAt) : '';
		if (kind === 'send') {
			const large =
				b.audience === 'ALL' || (b.recipientCount ?? 0) >= TYPED_CONFIRM_MIN_RECIPIENTS;
			// The dispatcher drops marketing opt-outs unless the blast explicitly disables that.
			const optOutNote =
				b.filters?.respectOptOut === false ? '' : ' Users who opted out of marketing are skipped.';
			return {
				title: 'Send this broadcast now?',
				message: `"${b.subject}" goes out immediately to about ${people(b.recipientCount ?? 0)} by ${channelLabel(b)}.`,
				detail: `${scheduled ? `It was scheduled for ${scheduled}; this sends it now instead. ` : ''}A sent broadcast cannot be recalled.${optOutNote}`,
				confirmLabel: 'Send now',
				cancelLabel: 'Not yet',
				tone: 'warning',
				phrase: large ? 'SEND' : ''
			};
		}
		if (kind === 'cancel') {
			return {
				title: 'Cancel this broadcast?',
				message: `"${b.subject}" will not be sent${scheduled ? ` on ${scheduled}` : ''}.`,
				detail: 'It stays in the list as Cancelled for the record and cannot be edited or sent again.',
				confirmLabel: 'Cancel broadcast',
				cancelLabel: 'Keep it',
				tone: 'warning',
				phrase: ''
			};
		}
		return {
			title: 'Delete this broadcast?',
			message: `"${b.subject}" will be permanently deleted. This cannot be undone.`,
			detail: scheduled ? `Its scheduled send on ${scheduled} is removed with it.` : '',
			confirmLabel: 'Delete',
			cancelLabel: 'Keep it',
			tone: 'danger',
			phrase: ''
		};
	}

	$: actionCopy = pendingAction ? blastActionCopy(pendingAction.kind, pendingAction.blast) : null;

	async function runBlastAction() {
		const current = pendingAction;
		if (!current || actionBusy) return;
		actionBusy = true;
		actionError = '';
		try {
			if (current.kind === 'send') {
				await sendBlast(current.blast._id);
				toast.success(`"${current.blast.subject}" is going out now.`);
			} else if (current.kind === 'cancel') {
				await cancelBlast(current.blast._id);
				toast.success(`"${current.blast.subject}" cancelled.`);
			} else {
				await deleteBlast(current.blast._id);
				toast.success(`"${current.blast.subject}" deleted.`);
			}
			pendingAction = null;
			load();
		} catch (e: any) {
			actionError =
				e?.message ||
				(current.kind === 'send'
					? 'Could not send that broadcast'
					: current.kind === 'cancel'
						? 'Could not cancel that broadcast'
						: 'Could not delete that broadcast');
		} finally {
			actionBusy = false;
		}
	}

	function fmtDate(iso?: string | null): string {
		if (!iso) return '—';
		try {
			return new Date(iso).toLocaleString('en-GB', {
				day: 'numeric',
				month: 'short',
				year: 'numeric',
				hour: '2-digit',
				minute: '2-digit'
			});
		} catch {
			return String(iso);
		}
	}

	const PRESET_COLORS = ['#513BE2', '#DB3EC6', '#131517', '#16A34A', '#EA580C', '#2563EB'];
</script>

<svelte:head><title>Broadcasts — Rondwell HQ</title></svelte:head>

<div>
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold text-gray-900">Broadcasts</h1>
			<p class="mt-1 max-w-2xl text-sm text-gray-500">
				Send announcements and marketing emails to the platform, from Rondwell. Choose an
				audience, compose with images and a call-to-action button, and send now or schedule it.
			</p>
		</div>
		{#if canCreate}
			<button
				on:click={openComposer}
				class="inline-flex items-center gap-2 rounded-lg bg-gray-900 px-4 py-2 text-xs font-medium text-white hover:bg-gray-800"
			>
				<Icon icon="mdi:bullhorn-variant-outline" /> New broadcast
			</button>
		{/if}
	</div>

	{#if isReadOnly}
		<div class="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
			<Icon icon="mdi:shield-lock-outline" class="mt-0.5 shrink-0 text-lg text-amber-600" />
			<div>
				<p class="text-sm font-semibold text-amber-900">Read-only access</p>
				<p class="mt-0.5 text-xs text-amber-800">
					You can review what has been sent, but composing or sending broadcasts requires
					broadcast permissions (<code class="font-mono">blasts.create</code> / <code class="font-mono">blasts.send</code>).
				</p>
			</div>
		</div>
	{/if}

	<!-- Filter -->
	<div class="mt-5 flex flex-wrap items-center gap-3">
		<div class="w-full max-w-[200px] sm:w-[200px]">
			<Select
				bind:value={statusFilter}
				options={STATUS_OPTIONS}
				on:change={() => load()}
			/>
		</div>
		<span class="text-xs text-gray-400">{total.toLocaleString()} total</span>
	</div>

	{#if listError}
		<div class="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{listError}</div>
	{/if}

	<!-- List -->
	<div class="mt-5 space-y-2">
		{#if loading}
			{#each Array(3) as _}
				<div class="h-[96px] animate-pulse rounded-xl border border-gray-200 bg-white"></div>
			{/each}
		{:else if blasts.length === 0}
			<div class="rounded-xl border border-dashed border-gray-200 bg-white p-10 text-center">
				<Icon icon="mdi:bullhorn-outline" class="mx-auto text-3xl text-gray-300" />
				<p class="mt-2 text-sm font-medium text-gray-700">No broadcasts yet</p>
				<p class="mt-1 text-xs text-gray-400">
					Product announcements and marketing emails you send will be listed here.
				</p>
			</div>
		{:else}
			{#each blasts as b (b._id)}
				<div class="rounded-xl border border-gray-200 bg-white p-4">
					<div class="flex flex-wrap items-start justify-between gap-3">
						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-center gap-2">
								<h3 class="truncate text-sm font-semibold text-gray-900">{b.subject}</h3>
								<span
									class="rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset {BLAST_STATUS_STYLES[
										b.status
									]?.class ?? 'bg-gray-100 text-gray-600 ring-gray-200'}"
								>
									{BLAST_STATUS_STYLES[b.status]?.label ?? b.status}
								</span>
								<span class="rounded-full bg-gray-50 px-2 py-0.5 text-[11px] text-gray-500">
									{AUDIENCE_OPTIONS.find((a) => a.value === b.audience)?.label ?? b.audience}
								</span>
								{#if b.channels?.inApp}
									<span
										class="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-[11px] text-purple-700"
									>
										<Icon icon="mdi:bell-outline" class="text-xs" /> In-app
									</span>
								{/if}
							</div>
							{#if b.excerpt}
								<p class="mt-1 line-clamp-2 text-xs text-gray-500">{b.excerpt}</p>
							{/if}
							<p class="mt-1.5 text-[11px] text-gray-400">
								{#if b.status === 'SENT' || b.status === 'PARTIALLY_SENT'}
									{b.publishedCount.toLocaleString()} sent
									{#if b.failedCount > 0}· <span class="text-red-500"
											>{b.failedCount.toLocaleString()} failed</span
										>{/if}
									· {fmtDate(b.sentAt)}
								{:else if b.status === 'SENDING'}
									<span class="inline-flex items-center gap-1 text-blue-600">
										<Icon icon="mdi:loading" class="animate-spin text-xs" />
										{b.publishedCount.toLocaleString()} of ~{b.recipientCount.toLocaleString()} queued
									</span>
								{:else if b.status === 'SCHEDULED'}
									Scheduled for {fmtDate(b.scheduledAt)} · ~{b.recipientCount.toLocaleString()} recipients
								{:else}
									~{b.recipientCount.toLocaleString()} recipients · by {b.createdByAdminEmail}
								{/if}
							</p>
							{#if b.failureReason}
								<p class="mt-1 text-[11px] text-red-500">{b.failureReason}</p>
							{/if}
						</div>

						{#if canCreate || canSend || canDelete}
							<div class="flex shrink-0 items-center gap-1">
								{#if ['DRAFT', 'SCHEDULED'].includes(b.status)}
									{#if canCreate}
										<button
											type="button"
											on:click={() => openForEdit(b._id)}
											class="rounded-lg p-2 text-gray-400 hover:bg-gray-50 hover:text-gray-700"
											aria-label="Edit broadcast"
										>
											<Icon icon="mdi:pencil-outline" class="text-base" />
										</button>
									{/if}
									{#if canSend}
										<button
											type="button"
											on:click={() => requestBlastAction('send', b)}
											class="rounded-lg p-2 text-gray-400 hover:bg-gray-50 hover:text-green-600"
											aria-label="Send broadcast now"
										>
											<Icon icon="mdi:send-outline" class="text-base" />
										</button>
										<button
											type="button"
											on:click={() => requestBlastAction('cancel', b)}
											class="rounded-lg p-2 text-gray-400 hover:bg-gray-50 hover:text-amber-600"
											aria-label="Cancel broadcast"
										>
											<Icon icon="mdi:cancel" class="text-base" />
										</button>
									{/if}
									{#if canDelete}
										<button
											type="button"
											on:click={() => requestBlastAction('delete', b)}
											class="rounded-lg p-2 text-gray-400 hover:bg-gray-50 hover:text-red-600"
											aria-label="Delete broadcast"
										>
											<Icon icon="mdi:trash-can-outline" class="text-base" />
										</button>
									{/if}
								{/if}
							</div>
						{/if}
					</div>
				</div>
			{/each}
		{/if}
	</div>
</div>

<!-- ─── Composer ──────────────────────────────────────────────────────── -->
<input
	type="file"
	accept="image/png,image/jpeg,image/webp,image/gif"
	class="hidden"
	bind:this={heroImageInput}
	on:change={handleHeroUpload}
/>
<input
	type="file"
	accept="image/png,image/jpeg,image/webp,image/gif"
	multiple
	class="hidden"
	bind:this={inlineImageInput}
	on:change={handleInlineImageSelect}
/>

{#if showComposer}
	<!--
		Full-bleed sheet on phones, centred dialog from `sm` up. `100dvh` rather
		than `100vh` so the browser's collapsing address bar cannot push the
		footer actions below the fold on mobile Safari/Chrome.
	-->
	<div
		use:modal={{
			onClose: requestCloseComposer,
			closeOnEscape: !saving && !testing,
			disabled: saving
		}}
		class="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:px-3 sm:py-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="blast-composer-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close composer"
			class="fixed inset-0 cursor-default"
			disabled={saving || testing}
			on:click={requestCloseComposer}
		></button>
		<div
			class="relative z-10 flex h-[100dvh] w-full flex-col bg-white shadow-xl sm:h-full sm:max-h-[94vh] sm:max-w-3xl sm:rounded-xl"
		>
			<!-- Header -->
			<div
				class="flex items-center justify-between gap-2 border-b border-gray-200 px-4 py-3 sm:px-5"
			>
				<div class="flex min-w-0 items-center gap-3">
					<div
						class="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-r from-[#DB3EC6] to-[#513BE2] sm:flex"
					>
						<Icon icon="mdi:bullhorn-variant-outline" class="h-5 w-5 text-white" />
					</div>
					<div class="min-w-0">
						<h2 id="blast-composer-title" class="truncate font-semibold text-gray-800">
							{editingId ? 'Edit broadcast' : 'New broadcast'}
						</h2>
						<p class="truncate text-xs text-[#A5A6A6]">Sent from Rondwell to your users</p>
					</div>
				</div>
				<div class="flex shrink-0 items-center gap-2 sm:gap-3">
					<div class="flex rounded-lg border border-gray-200 bg-[#F8F8F9] p-0.5">
						<button
							type="button"
							on:click={() => (showPreview = false)}
							class="rounded-md px-2.5 py-1 text-xs font-medium transition {!showPreview
								? 'bg-white text-gray-900 shadow-xs'
								: 'text-gray-500 hover:text-gray-800'}"
						>
							Compose
						</button>
						<button
							type="button"
							on:click={() => (showPreview = true)}
							class="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition {showPreview
								? 'bg-white text-[#513BE2] shadow-xs'
								: 'text-gray-500 hover:text-gray-800'}"
						>
							<Icon icon="mdi:eye-outline" class="text-sm" />
							<span class="hidden sm:inline">Email preview</span>
							<span class="sm:hidden">Preview</span>
						</button>
					</div>
					{#if reach !== null}
						<span
							class="hidden items-center gap-1.5 rounded-full border-2 border-[#E5E6E6] px-3 py-1 sm:flex"
						>
							<Icon icon="mdi:account-group-outline" class="text-sm text-gray-400" />
							<span class="text-xs whitespace-nowrap text-[#A8A9A9]">
								{countsLoading ? '…' : `${reach.toLocaleString()} recipients`}
							</span>
						</span>
					{/if}
					<button
						type="button"
						class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EBECED] disabled:opacity-50"
						on:click={closeComposer}
						disabled={saving}
						aria-label="Close"
					>
						<Icon icon="mdi:close" class="text-lg text-gray-700" />
					</button>
				</div>
			</div>

			<div class="custom-scrollbar flex-1 overflow-y-auto px-4 py-4 sm:px-5">
				{#if showPreview}
					<!-- Faithful live preview of ADMIN_EMAIL_BLAST.tsx -->
					<div class="mx-auto max-w-[620px] overflow-hidden rounded-[20px] border border-[#E7E7EF] bg-white shadow-sm">
						<div
							class="h-1 w-full"
							style="background: linear-gradient(90deg, #DB3EC6 0%, #963DD4 52%, #513BE2 100%);"
						></div>
						<div class="border-b border-[#ECECF1] px-6 py-6 text-center">
							<img
								src="https://rondwell-project.s3.us-east-1.amazonaws.com/email/rondwell-logo.png"
								alt="Rondwell"
								class="mx-auto h-8 w-auto"
							/>
							{#if subject.trim()}
								<p class="mt-2 text-xs font-medium text-[#8A8B95]">{subject}</p>
							{/if}
						</div>

						{#if heroImageUrl.trim()}
							<div class="px-6 pt-6 sm:px-10">
								<img
									src={heroImageUrl.trim()}
									alt="Broadcast hero"
									class="w-full rounded-[16px] object-cover"
								/>
							</div>
						{/if}

						<div class="px-6 py-7 sm:px-10 sm:py-9">
							<p class="mb-3 text-[15px] font-medium text-[#3C3D45]">Hi Ada,</p>
							{#if heading.trim()}
								<h2 class="mb-4 text-2xl font-bold tracking-tight text-[#14151A]">{heading}</h2>
							{/if}

							{#if htmlContent && htmlContent !== '<p></p>'}
								<div class="hq-email-preview">
									{@html sanitizeHtml(htmlContent)}
								</div>
							{:else}
								<p class="text-sm italic text-gray-400">
									Write your announcement or upload an image in Compose mode to preview it here.
								</p>
							{/if}

							{#if ctaEnabled && ctaText.trim()}
								<div class="mt-8 border-t border-[#ECECF1] pt-7 text-center">
									<span
										class="inline-block rounded-xl px-9 py-3.5 text-sm font-semibold"
										style="background-color: {ctaStyle === 'outline'
											? '#FFFFFF'
											: ctaColor}; color: {ctaStyle === 'outline'
											? ctaColor
											: ctaTextColor}; border: 1.5px solid {ctaColor};"
									>
										{ctaText}
									</span>
								</div>
							{/if}
						</div>

						<div class="border-t border-[#ECECF1] bg-[#FBFBFD] px-6 py-6 text-center text-xs text-[#8A8B95]">
							<p class="font-semibold text-[#6E6F7A]">Rondwell</p>
							<p class="mt-1">Events, collections and everything in between.</p>
						</div>
					</div>
				{:else}
				<!-- Audience -->
				<div class="mb-4">
					<span class="mb-1.5 block text-xs font-medium text-[#666769]">Send to</span>
					<div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
						{#each AUDIENCE_OPTIONS as opt (opt.value)}
							<button
								on:click={() => {
									audience = opt.value;
									refreshCounts();
								}}
								class="rounded-lg border p-2.5 text-left transition {audience === opt.value
									? 'border-gray-800 bg-gray-50'
									: 'border-gray-200 hover:border-gray-300'}"
							>
								<div class="flex items-center gap-1.5">
									<span
										class="h-2 w-2 shrink-0 rounded-full"
										style="background-color: {opt.color}"
									></span>
									<span class="truncate text-xs font-medium text-gray-800">{opt.label}</span>
								</div>
								<p class="mt-0.5 line-clamp-2 text-[10px] text-gray-400">{opt.description}</p>
							</button>
						{/each}
					</div>

					{#if audience === 'CUSTOM'}
						<textarea
							bind:value={customEmailsRaw}
							rows="3"
							placeholder="Paste email addresses, separated by commas, spaces or new lines"
							class="mt-2 w-full resize-none rounded-lg border border-gray-200 bg-[#F8F8F9] px-3 py-2 text-sm focus:border-gray-400 focus:outline-none"
						></textarea>
						<p class="mt-1 text-[11px] text-gray-400">
							{customEmails.length} valid address{customEmails.length === 1 ? '' : 'es'} detected
						</p>
					{:else if countsError}
						<p class="mt-2 text-xs text-red-500">{countsError}</p>
					{:else if countsLoading}
						<p class="mt-2 text-[11px] text-gray-400">Sizing this audience…</p>
					{:else if counts}
						{@const deliverable = counts.deliverable ?? counts.withEmail}
						<p class="mt-2 text-[11px] text-gray-500">
							<span class="font-medium text-gray-700"
								>{deliverable.toLocaleString()} will receive this</span
							>
							{#if counts.total > 0}
								· out of {counts.total.toLocaleString()} in this segment
							{/if}
							{#if counts.total > counts.withEmail}
								· {(counts.total - counts.withEmail).toLocaleString()} have no email on file
							{/if}
							{#if counts.optedOut > 0}
								· {counts.optedOut.toLocaleString()} opted out of marketing
							{/if}
						</p>
						{#if deliverable === 0}
							<p class="mt-1 text-[11px] text-amber-600">
								Nobody matches this audience right now — nothing would be sent.
							</p>
						{/if}
					{/if}
				</div>

				<!-- Channels -->
				<div class="mb-4">
					<span class="mb-1.5 block text-xs font-medium text-[#666769]">Deliver via</span>
					<div class="flex flex-wrap gap-2">
						<button
							on:click={() => (channelEmail = !channelEmail)}
							class="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition {channelEmail
								? 'border-gray-800 bg-gray-50 text-gray-900'
								: 'border-gray-200 text-gray-500'}"
						>
							<Icon icon={channelEmail ? 'mdi:checkbox-marked' : 'mdi:checkbox-blank-outline'} />
							Email
						</button>
						<button
							on:click={() => (channelInApp = !channelInApp)}
							class="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition {channelInApp
								? 'border-gray-800 bg-gray-50 text-gray-900'
								: 'border-gray-200 text-gray-500'}"
						>
							<Icon icon={channelInApp ? 'mdi:checkbox-marked' : 'mdi:checkbox-blank-outline'} />
							In-app notification
						</button>
					</div>
					{#if channelInApp}
						<!-- The email body is rich HTML and would render as markup in a
						     notification row, so the in-app copy is written separately. -->
						<div class="mt-2 grid gap-2 rounded-lg border border-gray-100 bg-[#F8F8F9] p-3 sm:grid-cols-2">
							<input
								type="text"
								bind:value={inAppTitle}
								maxlength="120"
								placeholder="In-app title (defaults to the subject)"
								class="h-[36px] rounded-lg border border-gray-200 bg-white px-3 text-xs focus:border-gray-400 focus:outline-none"
							/>
							<input
								type="text"
								bind:value={inAppBody}
								maxlength="300"
								placeholder="In-app message (defaults to the opening line)"
								class="h-[36px] rounded-lg border border-gray-200 bg-white px-3 text-xs focus:border-gray-400 focus:outline-none"
							/>
						</div>
					{/if}
				</div>

				<!-- Subject / heading -->
				<div class="mb-4 grid gap-3 sm:grid-cols-2">
					<div>
						<label for="bl-subject" class="mb-1.5 block text-xs font-medium text-[#666769]">
							Subject line
						</label>
						<input
							id="bl-subject"
							type="text"
							bind:value={subject}
							maxlength="200"
							placeholder="What lands in the inbox"
							class="h-[38px] w-full rounded-lg border border-gray-200 bg-[#F8F8F9] px-3 text-sm focus:border-gray-400 focus:outline-none"
						/>
					</div>
					<div>
						<label for="bl-heading" class="mb-1.5 block text-xs font-medium text-[#666769]">
							Headline <span class="font-normal text-gray-400">(optional)</span>
						</label>
						<input
							id="bl-heading"
							type="text"
							bind:value={heading}
							maxlength="200"
							placeholder="Large text at the top of the email"
							class="h-[38px] w-full rounded-lg border border-gray-200 bg-[#F8F8F9] px-3 text-sm focus:border-gray-400 focus:outline-none"
						/>
					</div>
				</div>

				<div class="mb-4 grid gap-3 sm:grid-cols-2">
					<div>
						<label for="bl-preview" class="mb-1.5 block text-xs font-medium text-[#666769]">
							Preview text <span class="font-normal text-gray-400">(optional)</span>
						</label>
						<input
							id="bl-preview"
							type="text"
							bind:value={previewText}
							maxlength="200"
							placeholder="The grey line shown after the subject"
							class="h-[38px] w-full rounded-lg border border-gray-200 bg-[#F8F8F9] px-3 text-sm focus:border-gray-400 focus:outline-none"
						/>
					</div>
					<div>
						<label for="bl-hero" class="mb-1.5 block text-xs font-medium text-[#666769]">
							Hero image <span class="font-normal text-gray-400">(optional — upload or paste URL)</span>
						</label>
						<div class="flex items-center gap-2">
							<button
								type="button"
								on:click={triggerHeroUpload}
								disabled={heroUploading}
								class="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 shadow-2xs transition hover:border-[#513BE2]/40 hover:bg-[#513BE2]/5 hover:text-[#513BE2] disabled:opacity-50"
							>
								{#if heroUploading}
									<Icon icon="mdi:loading" class="animate-spin text-sm" />
									Uploading…
								{:else}
									<Icon icon="mdi:cloud-upload-outline" class="text-sm" />
									Upload image
								{/if}
							</button>
							<input
								id="bl-hero"
								type="url"
								bind:value={heroImageUrl}
								placeholder="or paste https://…"
								class="h-[38px] min-w-0 flex-1 rounded-lg border border-gray-200 bg-[#F8F8F9] px-3 text-sm focus:border-gray-400 focus:outline-none"
							/>
						</div>
					</div>
				</div>

				{#if heroImageUrl.trim()}
					<div class="relative mb-4 overflow-hidden rounded-xl border border-gray-200 bg-[#F8F8F9]">
						<img
							src={heroImageUrl.trim()}
							alt="Hero preview"
							class="max-h-44 w-full object-cover"
						/>
						<div class="absolute right-2.5 bottom-2.5 flex items-center gap-1.5">
							<button
								type="button"
								on:click={triggerHeroUpload}
								disabled={heroUploading}
								class="inline-flex items-center gap-1 rounded-lg bg-black/70 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-xs hover:bg-black/85"
							>
								<Icon icon="mdi:image-edit-outline" class="text-sm" /> Replace
							</button>
							<button
								type="button"
								on:click={() => (heroImageUrl = '')}
								aria-label="Remove hero image"
								class="inline-flex items-center gap-1 rounded-lg bg-black/70 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-xs hover:bg-red-600"
							>
								<Icon icon="mdi:close" class="text-sm" /> Remove
							</button>
						</div>
					</div>
				{/if}

				<!-- Editor -->
				<div class="mb-4">
					<div class="mb-1.5 flex flex-wrap items-center justify-between gap-2">
						<span class="block text-xs font-medium text-[#666769]">Message</span>
						<span class="text-[11px] text-gray-400">Tip: Drag &amp; drop or paste images directly into the editor</span>
					</div>
					<div
						role="region"
						aria-label="Broadcast message editor"
						on:dragover={(e) => {
							if (e.dataTransfer?.types?.includes('Files')) {
								e.preventDefault();
								isDraggingImage = true;
							}
						}}
						on:dragleave={() => (isDraggingImage = false)}
						class="overflow-hidden rounded-lg border transition {isDraggingImage
							? 'border-[#513BE2] ring-2 ring-[#513BE2]/20'
							: 'border-gray-200'}"
					>
						<div
							class="flex flex-wrap items-center gap-0.5 border-b border-gray-100 bg-[#F8F9FA] px-3 py-1.5"
						>
							{#if $emailEditor}
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleBold().run()}
									class="rounded px-2 py-1 text-sm font-bold hover:bg-gray-200 {$emailEditor.isActive(
										'bold'
									)
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}">B</button
								>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleItalic().run()}
									class="rounded px-2 py-1 text-sm italic hover:bg-gray-200 {$emailEditor.isActive(
										'italic'
									)
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}">I</button
								>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleUnderline().run()}
									class="rounded px-2 py-1 text-sm underline hover:bg-gray-200 {$emailEditor.isActive(
										'underline'
									)
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}">U</button
								>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleStrike().run()}
									class="rounded px-2 py-1 text-sm line-through hover:bg-gray-200 {$emailEditor.isActive(
										'strike'
									)
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}">S</button
								>
								<div class="mx-1 h-4 w-px bg-gray-300"></div>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleHeading({ level: 1 }).run()}
									class="rounded px-2 py-1 text-xs font-semibold hover:bg-gray-200 {$emailEditor.isActive(
										'heading',
										{ level: 1 }
									)
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}">H1</button
								>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleHeading({ level: 2 }).run()}
									class="rounded px-2 py-1 text-xs font-semibold hover:bg-gray-200 {$emailEditor.isActive(
										'heading',
										{ level: 2 }
									)
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}">H2</button
								>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleHeading({ level: 3 }).run()}
									class="rounded px-2 py-1 text-xs font-semibold hover:bg-gray-200 {$emailEditor.isActive(
										'heading',
										{ level: 3 }
									)
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}">H3</button
								>
								<div class="mx-1 h-4 w-px bg-gray-300"></div>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleBulletList().run()}
									class="rounded px-2 py-1 hover:bg-gray-200 {$emailEditor.isActive('bulletList')
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}"
									aria-label="Bullet list"
									><Icon icon="mdi:format-list-bulleted" class="text-base" /></button
								>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleOrderedList().run()}
									class="rounded px-2 py-1 hover:bg-gray-200 {$emailEditor.isActive('orderedList')
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}"
									aria-label="Numbered list"
									><Icon icon="mdi:format-list-numbered" class="text-base" /></button
								>
								<div class="mx-1 h-4 w-px bg-gray-300"></div>
								<div class="relative" use:clickOutside={() => (showLinkInput = false)}>
									<button
										type="button"
										on:click={() => {
											if ($emailEditor.isActive('link'))
												$emailEditor.chain().focus().unsetLink().run();
											else {
												showImageUrlInput = false;
												showLinkInput = !showLinkInput;
											}
										}}
										class="rounded px-2 py-1 hover:bg-gray-200 {$emailEditor.isActive('link')
											? 'bg-gray-800 text-white'
											: 'text-gray-700'}"
										aria-label="Link"><Icon icon="mdi:link-variant" class="text-base" /></button
									>
									{#if showLinkInput}
										<div
											class="absolute top-full left-0 z-20 mt-1 flex items-center gap-1 rounded-lg border bg-white p-2 shadow-lg"
										>
											<input
												type="url"
												bind:value={linkUrl}
												placeholder="https://…"
												class="w-48 rounded border px-2 py-1 text-xs focus:outline-none"
												on:keydown={(e) => e.key === 'Enter' && insertLink()}
											/>
											<button
												type="button"
												on:click={insertLink}
												class="rounded bg-gray-800 px-2 py-1 text-xs text-white">Add</button
											>
										</div>
									{/if}
								</div>

								<!-- Upload image into editor -->
								<button
									type="button"
									on:click={triggerInlineImageUpload}
									disabled={inlineUploading}
									title="Upload image"
									aria-label="Upload image"
									class="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"
								>
									{#if inlineUploading}
										<Icon icon="mdi:loading" class="animate-spin text-base text-[#513BE2]" />
									{:else}
										<Icon icon="mdi:image-plus-outline" class="text-base" />
									{/if}
									<span class="hidden sm:inline">Upload image</span>
								</button>

								<!-- Paste external image URL -->
								<div class="relative" use:clickOutside={() => (showImageUrlInput = false)}>
									<button
										type="button"
										on:click={() => {
											showLinkInput = false;
											showImageUrlInput = !showImageUrlInput;
										}}
										title="Insert image from URL"
										aria-label="Image URL"
										class="rounded px-2 py-1 text-gray-600 hover:bg-gray-200"
									>
										<Icon icon="mdi:image-outline" class="text-base" />
									</button>
									{#if showImageUrlInput}
										<div
											class="absolute top-full right-0 z-20 mt-1 flex items-center gap-1 rounded-lg border bg-white p-2 shadow-lg sm:left-0 sm:right-auto"
										>
											<input
												type="url"
												bind:value={imageUrlInput}
												placeholder="https://image-url…"
												class="w-48 rounded border px-2 py-1 text-xs focus:outline-none"
												on:keydown={(e) => e.key === 'Enter' && insertImageFromUrl()}
											/>
											<button
												type="button"
												on:click={insertImageFromUrl}
												class="rounded bg-gray-800 px-2 py-1 text-xs text-white">Insert</button
											>
										</div>
									{/if}
								</div>

								<div class="mx-1 h-4 w-px bg-gray-300"></div>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().toggleBlockquote().run()}
									class="rounded px-2 py-1 hover:bg-gray-200 {$emailEditor.isActive('blockquote')
										? 'bg-gray-800 text-white'
										: 'text-gray-700'}"
									aria-label="Quote"
									><Icon icon="mdi:format-quote-close" class="text-base" /></button
								>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().setHorizontalRule().run()}
									class="rounded px-2 py-1 text-gray-700 hover:bg-gray-200"
									aria-label="Divider"><Icon icon="mdi:minus" class="text-base" /></button
								>
								<div class="mx-1 h-4 w-px bg-gray-300"></div>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().undo().run()}
									class="rounded px-2 py-1 text-gray-700 hover:bg-gray-200">↩</button
								>
								<button
									type="button"
									on:click={() => $emailEditor.chain().focus().redo().run()}
									class="rounded px-2 py-1 text-gray-700 hover:bg-gray-200">↪</button
								>
							{/if}
						</div>
						{#if inlineUploading}
							<div class="flex items-center gap-2 border-b border-[#513BE2]/15 bg-[#F4F3FF] px-4 py-2 text-xs font-medium text-[#513BE2]">
								<Icon icon="mdi:loading" class="animate-spin text-sm" /> Uploading image to cloud storage…
							</div>
						{/if}
						<div class="max-h-[340px] min-h-[210px] overflow-y-auto p-4 text-sm text-gray-800">
							<EditorContent editor={$emailEditor} />
						</div>
					</div>
				</div>

				<!-- CTA builder -->
				<div class="mb-4 rounded-lg border border-gray-100 bg-[#F8F8F9] p-3">
					<button
						on:click={() => (ctaEnabled = !ctaEnabled)}
						class="flex w-full items-center justify-between text-left"
					>
						<span class="flex items-center gap-2 text-xs font-medium text-[#666769]">
							<Icon
								icon={ctaEnabled ? 'mdi:checkbox-marked' : 'mdi:checkbox-blank-outline'}
								class="text-base"
							/>
							Add a call-to-action button
						</span>
						<Icon
							icon="mdi:chevron-down"
							class="text-lg text-gray-400 transition-transform {ctaEnabled ? 'rotate-180' : ''}"
						/>
					</button>

					{#if ctaEnabled}
						<div class="mt-3 space-y-3">
							<div class="grid gap-2 sm:grid-cols-2">
								<input
									type="text"
									bind:value={ctaText}
									maxlength="60"
									placeholder="Button label, e.g. Browse events"
									class="h-[36px] rounded-lg border border-gray-200 bg-white px-3 text-xs focus:border-gray-400 focus:outline-none"
								/>
								<input
									type="url"
									bind:value={ctaUrl}
									placeholder="https://rondwell.com/…"
									class="h-[36px] rounded-lg border border-gray-200 bg-white px-3 text-xs focus:border-gray-400 focus:outline-none"
								/>
							</div>

							<div class="flex flex-wrap items-center gap-4">
								<div>
									<span class="mb-1 block text-[11px] text-gray-500">Button colour</span>
									<div class="flex items-center gap-1.5">
										{#each PRESET_COLORS as preset}
											<button
												on:click={() => (ctaColor = preset)}
												aria-label="Use {preset}"
												class="h-6 w-6 rounded-full ring-2 ring-offset-1 transition {ctaColor ===
												preset
													? 'ring-gray-800'
													: 'ring-transparent'}"
												style="background-color: {preset}"
											></button>
										{/each}
										<input
											type="color"
											bind:value={ctaColor}
											aria-label="Custom button colour"
											class="h-6 w-6 cursor-pointer rounded-full border-0 bg-transparent p-0"
										/>
									</div>
								</div>

								<div>
									<span class="mb-1 block text-[11px] text-gray-500">Label colour</span>
									<div class="flex items-center gap-1.5">
										{#each ['#FFFFFF', '#131517'] as preset}
											<button
												on:click={() => (ctaTextColor = preset)}
												aria-label="Use {preset}"
												class="h-6 w-6 rounded-full border border-gray-300 ring-2 ring-offset-1 transition {ctaTextColor ===
												preset
													? 'ring-gray-800'
													: 'ring-transparent'}"
												style="background-color: {preset}"
											></button>
										{/each}
									</div>
								</div>

								<div>
									<span class="mb-1 block text-[11px] text-gray-500">Style</span>
									<div class="flex gap-1">
										{#each ['solid', 'outline'] as s}
											<button
												on:click={() => (ctaStyle = s as 'solid' | 'outline')}
												class="rounded-lg px-2.5 py-1 text-[11px] capitalize transition {ctaStyle ===
												s
													? 'bg-gray-800 text-white'
													: 'bg-white text-gray-600 ring-1 ring-gray-200'}">{s}</button
											>
										{/each}
									</div>
								</div>
							</div>

							<!-- Live button preview: exactly what renders in the email -->
							<div class="rounded-lg border border-dashed border-gray-200 bg-white p-4 text-center">
								<p class="mb-2 text-[10px] tracking-wide text-gray-400 uppercase">Preview</p>
								<span
									class="inline-block rounded-[10px] px-9 py-3.5 text-sm font-semibold"
									style="background-color: {ctaStyle === 'outline'
										? 'transparent'
										: ctaColor}; color: {ctaStyle === 'outline'
										? ctaColor
										: ctaTextColor}; border: {ctaStyle === 'outline'
										? `2px solid ${ctaColor}`
										: 'none'};"
								>
									{ctaText || 'Button label'}
								</span>
							</div>

							{#if ctaUrl && !/^https?:\/\//i.test(ctaUrl.trim())}
								<p class="text-xs text-red-500">
									The button link must be a full http:// or https:// URL.
								</p>
							{/if}
						</div>
					{/if}
				</div>

				<!--
					Scheduling. The pickers anchor below their trigger, and this card
					sits at the bottom of a scrolling body — so while one is open the
					card grows by roughly the popover's height. Without that the panel
					is clipped by the scroll container and the calendar is unusable.
					(On phones both pickers centre themselves in the viewport instead,
					so the extra room costs nothing there.)
				-->
				<div
					class="mb-4 rounded-lg border border-gray-100 bg-[#F8F8F9] p-3 transition-[padding] {showDatePicker ||
					showTimePicker
						? 'pb-[300px] sm:pb-[320px]'
						: ''}"
				>
					<div class="flex flex-wrap items-center gap-2">
						{#each [
							...(canSend ? [{ v: 'now', icon: 'mdi:send', label: 'Send now' }] : []),
							{ v: 'schedule', icon: 'mdi:clock-outline', label: 'Schedule' },
							{ v: 'draft', icon: 'mdi:content-save-outline', label: 'Save as draft' }
						] as opt}
							<button
								on:click={() => {
									mode = opt.v as typeof mode;
									confirmSend = false;
								}}
								class="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition {mode ===
								opt.v
									? 'bg-gray-800 text-white'
									: 'bg-white text-gray-600 shadow-sm'}"
							>
								<Icon icon={opt.icon} class="text-sm" />
								{opt.label}
							</button>
						{/each}
					</div>
					{#if mode === 'schedule'}
						<div class="mt-3 flex flex-wrap items-center gap-2">
							<!-- Date -->
							<div class="relative" use:clickOutside={() => (showDatePicker = false)}>
								<button
									type="button"
									on:click={() => {
										showDatePicker = !showDatePicker;
										showTimePicker = false;
									}}
									class="flex h-[38px] items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 transition hover:border-gray-300"
								>
									<Icon icon="mdi:calendar-blank-outline" class="text-sm text-gray-400" />
									{scheduledDate
										? scheduledDate.toLocaleDateString('en-US', {
												month: 'short',
												day: 'numeric',
												year: 'numeric'
											})
										: 'Pick a date'}
								</button>
								<DatePickerModal
									bind:open={showDatePicker}
									bind:selectedDate={scheduledDate}
									minDate={new Date()}
									on:select={() => (showDatePicker = false)}
								/>
							</div>

							<!-- Time -->
							<div class="relative" use:clickOutside={() => (showTimePicker = false)}>
								<button
									type="button"
									on:click={() => {
										showTimePicker = !showTimePicker;
										showDatePicker = false;
									}}
									class="flex h-[38px] items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 transition hover:border-gray-300"
								>
									<Icon icon="mdi:clock-outline" class="text-sm text-gray-400" />
									{scheduledTime || 'Pick a time'}
								</button>
								<TimeModal bind:open={showTimePicker} bind:selectedTime={scheduledTime} />
							</div>
						</div>

						{#if scheduleInPast}
							<p class="mt-2 text-[11px] text-red-500">
								That time has already passed — pick a later one.
							</p>
						{:else if scheduledAt}
							<p class="mt-2 text-[11px] text-gray-500">
								Goes out <span class="font-medium text-gray-700"
									>{scheduledAt.toLocaleString('en-GB', {
										weekday: 'short',
										day: 'numeric',
										month: 'short',
										hour: '2-digit',
										minute: '2-digit'
									})}</span
								> your local time.
							</p>
						{:else}
							<p class="mt-2 text-[11px] text-gray-400">
								Pick both a date and a time. Broadcasts go out within a minute of the scheduled
								time.
							</p>
						{/if}
					{/if}
				</div>
				{/if}

				{#if composerError}
					<p class="mb-3 text-sm text-red-500">{composerError}</p>
				{/if}
				{#if successMsg}
					<div
						class="mb-3 flex items-center gap-2 rounded-lg bg-[#E3F4E1] px-4 py-3 text-sm text-[#3CBD2C]"
					>
						<Icon icon="mdi:check-circle" class="text-lg" />
						{successMsg}
					</div>
				{/if}
			</div>

			<!-- Footer -->
			<div
				class="border-t border-gray-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5"
			>
				{#if confirmSend && mode === 'now'}
					<!--
						Last stop before an irreversible send. The recipient count is
						restated here because it is the number that matters and the
						operator may have changed the audience since they last looked.
					-->
					<div class="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
						<Icon icon="mdi:alert-outline" class="mt-0.5 shrink-0 text-lg text-amber-600" />
						<p class="text-xs text-amber-900">
							This sends immediately to
							<span class="font-semibold">{(reach ?? 0).toLocaleString()} people</span> and cannot
							be recalled. Send a test to yourself first if you haven't.
						</p>
					</div>
				{/if}

				<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
					<span class="text-xs text-[#B9BABA]">
						{#if reach !== null}
							Reaching <span class="font-medium text-gray-700">{reach.toLocaleString()}</span>
							{reach === 1 ? 'person' : 'people'}
						{:else}
							Audience not sized yet
						{/if}
					</span>
					{#if canSend}
						<button
							on:click={handleTest}
							disabled={testing || !canSubmit}
							class="flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#626365] transition hover:bg-gray-50 disabled:opacity-40"
						>
							{#if testing}
								<Icon icon="mdi:loading" class="animate-spin text-sm" /> Sending…
							{:else}
								<!-- Goes to every Rondwell inbox, not just the acting admin. -->
								<Icon icon="mdi:email-fast-outline" class="text-sm" /> Send test to the team
							{/if}
						</button>
					{/if}
				</div>

				<div class="flex items-center gap-2">
					<button
						on:click={confirmSend ? () => (confirmSend = false) : closeComposer}
						class="flex-1 rounded-lg border bg-gray-100 py-2.5 text-sm text-[#626365]"
					>
						{confirmSend ? 'Back' : 'Cancel'}
					</button>
					<button
						on:click={handleSave}
						disabled={!canSubmit}
						class="flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium text-white transition {canSubmit
							? 'bg-gray-800 hover:bg-gray-700'
							: 'cursor-not-allowed bg-[#969798]'}"
					>
						{#if saving}
							<Icon icon="mdi:loading" class="animate-spin text-base" /> Working…
						{:else if mode === 'now'}
							<Icon icon="mdi:send" class="text-base" />
							{confirmSend ? 'Yes, send it now' : 'Send now'}
						{:else if mode === 'schedule'}
							<Icon icon="mdi:clock-outline" class="text-base" /> Schedule
						{:else}
							<Icon icon="mdi:content-save-outline" class="text-base" /> Save draft
						{/if}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<!-- P1-6 — list send / cancel / delete (replaces the native browser confirms). -->
<ConfirmModal
	open={pendingAction !== null}
	title={actionCopy?.title ?? ''}
	message={actionCopy?.message ?? ''}
	detail={actionCopy?.detail ?? ''}
	confirmLabel={actionCopy?.confirmLabel ?? 'Confirm'}
	cancelLabel={actionCopy?.cancelLabel ?? 'Cancel'}
	tone={actionCopy?.tone ?? 'warning'}
	confirmPhrase={actionCopy?.phrase ?? ''}
	busy={actionBusy}
	errorMessage={actionError || null}
	onConfirm={runBlastAction}
	onCancel={closeBlastAction}
/>

<!-- Escape / backdrop on a composer with unsaved edits. -->
<ConfirmModal
	open={discardConfirmOpen}
	title="Discard this broadcast?"
	message="Your unsaved changes will be lost. Save it as a draft first if you want to come back to it."
	confirmLabel="Discard"
	cancelLabel="Keep editing"
	tone="warning"
	onConfirm={closeComposer}
	onCancel={() => (discardConfirmOpen = false)}
/>

<style>
	:global(.ProseMirror) {
		outline: none;
		min-height: 120px;
		line-height: 1.6;
	}
	:global(.ProseMirror p.is-editor-empty:first-child::before) {
		content: attr(data-placeholder);
		color: #9ca3af;
		pointer-events: none;
		float: left;
		height: 0;
	}
	:global(.ProseMirror h1) {
		font-size: 1.5rem;
		font-weight: 700;
		margin-bottom: 0.5rem;
	}
	:global(.ProseMirror h2) {
		font-size: 1.2rem;
		font-weight: 600;
		margin-bottom: 0.4rem;
	}
	:global(.ProseMirror h3),
	:global(.hq-email-preview h3) {
		font-size: 1.05rem;
		font-weight: 600;
		margin-bottom: 0.35rem;
	}
	:global(.ProseMirror p),
	:global(.hq-email-preview p) {
		min-height: 1em;
		margin-bottom: 0.7rem;
		line-height: 1.7;
	}
	:global(.ProseMirror ul),
	:global(.hq-email-preview ul) {
		list-style: disc;
		padding-left: 1.5rem;
		margin-bottom: 0.7rem;
	}
	:global(.ProseMirror ol),
	:global(.hq-email-preview ol) {
		list-style: decimal;
		padding-left: 1.5rem;
		margin-bottom: 0.7rem;
	}
	:global(.ProseMirror blockquote),
	:global(.hq-email-preview blockquote) {
		border-left: 3px solid #db3ec6;
		background: #fdfafe;
		border-radius: 0 0.75rem 0.75rem 0;
		padding: 0.75rem 1rem;
		margin: 0.75rem 0;
		color: #4a4b55;
	}
	:global(.ProseMirror a),
	:global(.hq-email-preview a) {
		color: #513be2;
		text-decoration: underline;
	}
	:global(.ProseMirror img),
	:global(.hq-email-preview img) {
		display: block;
		max-width: 100%;
		height: auto;
		border-radius: 0.875rem;
		margin: 1rem 0;
	}
	:global(.ProseMirror hr),
	:global(.hq-email-preview hr) {
		border: none;
		border-top: 1px solid #ececf1;
		margin: 1.25rem 0;
	}
	:global(.hq-email-preview) {
		color: #3c3d45;
		font-size: 15.5px;
		line-height: 1.75;
	}
	:global(.hq-email-preview h1) {
		font-size: 1.6rem;
		font-weight: 700;
		color: #14151a;
		margin: 1.25rem 0 0.6rem;
	}
	:global(.hq-email-preview h2) {
		font-size: 1.25rem;
		font-weight: 700;
		color: #14151a;
		margin: 1.1rem 0 0.5rem;
	}
</style>
