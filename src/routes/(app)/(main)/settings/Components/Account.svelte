<script lang="ts">
	import { goto } from '$app/navigation';
	import { modal } from '$lib/actions/modal';
	import ConfirmModal from '$lib/components/ConfirmModal.svelte';
	import InlineRetry from '$lib/components/InlineRetry.svelte';
	import { getActiveProfile } from '$lib/services/profile.services';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import {
		begin2FASetup,
		beginPasskeyRegistration,
		changePassword,
		changePrimaryEmail,
		verifyPrimaryEmailChange,
		addAdditionalEmail,
		verifyAdditionalEmail,
		removeAdditionalEmail,
		completePasskeyRegistration,
		confirm2FASetup,
		disable2FA,
		getActiveSessions,
		getMe,
		invalidateSession,
		listPasskeys,
		removePasskey,
		regenerateBackupCodes,
		updatePersonalInfo,
		updatePhoneNumber,
		updateSocialLinks,
		uploadProfilePicture
	} from '$lib/services/settings.services';
	import { authState, clearUser, setActiveProfile } from '$lib/stores/auth.store';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import DeleteAccountModal from './DeleteAccountModal.svelte';

	// ── State ──────────────────────────────────────────────────────────────────
	let token = '';
	let profileId = '';

	let profile = { name: '', username: '', bio: '', profilePicture: '/you-rondwell.png' };
	let socialLinks: Record<string, string> = {
		instagram: '', x: '', youtube: '', tiktok: '', linkedin: '', website: ''
	};

	let userEmail = '';
	let userPhone = '';
	let phoneInput = '';
	let additionalEmails: string[] = [];
	let hasPassword = false;
	let twoFactorEnabled = false;
	let sessions: any[] = [];
	let showAllSessions = false;

	// UI state
	let saving = false;
	let savingLinks = false;
	// ── Primary email change (2-step: request OTP → verify) ──────────────────────
	let showChangeEmailInput = false;
	let newEmailInput = '';
	let changingEmail = false;
	let emailStep: 'enter' | 'verify' = 'enter';
	let emailOtpInput = '';
	let verifyingEmail = false;
	let pendingEmail = '';
	// ── Secondary email add (2-step: request OTP → verify) ───────────────────────
	let showAddEmailInput = false;
	let newSecondaryEmail = '';
	let addingSecondary = false;
	let secondaryStep: 'enter' | 'verify' = 'enter';
	let secondaryOtpInput = '';
	let verifyingSecondary = false;
	let pendingSecondaryEmail = '';
	let removingEmail = '';
	let updatingPhone = false;
	let twoFALoading = false;
	let twoFAStep: 'idle' | 'qr' | 'disable' | 'backup' = 'idle';
	let twoFAQr = '';
	let twoFACode = '';
	let twoFABackupCodes: string[] = [];
	let backupCodesContext: 'setup' | 'regenerate' = 'setup';
	let regeneratingCodes = false;
	let disableCode = '';

	let toast = '';
	let toastType: 'success' | 'error' = 'success';
	let showDeleteModal = false;

	// ── Confirmed removals (secondary email / passkey) ──────────────────────────
	// Both used to fire on the first click. They share one dialog rendered at the
	// bottom of the file, outside every `{#each}`, driven by `pendingRemoval`.
	type PendingRemoval =
		| { kind: 'email'; email: string }
		| { kind: 'passkey'; id: string; name: string };

	// `as` rather than a `: PendingRemoval | null` annotation on purpose: with a
	// bare `= null` initialiser, control-flow analysis pins the type to `null`
	// for every later read in this scope (every assignment lives inside a
	// handler), and `pendingRemoval.kind` stops compiling.
	let pendingRemoval = null as PendingRemoval | null;
	let removalBusy = false;
	let removalError = '';

	// `hasPassword` is only trustworthy once `getMe()` has answered; until then
	// the password row must not claim either state.
	let accountStatus: 'loading' | 'ready' | 'error' = 'loading';

	// ── Change password (PUT /profile/password/change) ──────────────────────────
	// Only offered when the account already has a password. There is no "set a
	// password" action: the profile setup-request route generates a link without
	// emailing it, the link targets a /set-password page that does not exist, and
	// sign-in never asks for a password — so the button could only pretend.
	let showChangePassword = false;
	let currentPasswordInput = '';
	let newPasswordInput = '';
	let confirmPasswordInput = '';
	let changingPassword = false;
	let changePasswordError = '';

	// Same rule as the user service's `validateSetPassword` (8+ chars, upper,
	// lower, digit). The change route itself does not validate, so the client
	// holds the line here.
	const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/;

	// Passkey state
	let passkeys: Array<{ id: string; name: string; createdIndex: number; createdAt: string }> = [];
	let passkeysError = false;
	let passkeyLoading = false;
	let passkeyRegistering = false;
	let passkeyNameInput = '';

	const socialLinksMeta = [
		{ key: 'instagram', icon: 'mdi:instagram', label: 'instagram.com/' },
		{ key: 'x', icon: 'ri:twitter-x-fill', label: 'x.com/' },
		{ key: 'youtube', icon: 'mdi:youtube', label: 'youtube.com/' },
		{ key: 'tiktok', icon: 'ic:baseline-tiktok', label: 'tiktok.com/@' },
		{ key: 'linkedin', icon: 'mdi:linkedin', label: 'linkedin.com/in/' },
		{ key: 'website', icon: 'mdi:web', label: null }
	];

	function showToast(msg: string, type: 'success' | 'error' = 'success') {
		toast = msg;
		toastType = type;
		setTimeout(() => (toast = ''), 3500);
	}

	// ── 2FA backup code helpers ─────────────────────────────────────────────────
	async function copyBackupCodes() {
		try {
			await navigator.clipboard.writeText(twoFABackupCodes.join('\n'));
			showToast('Backup codes copied to clipboard');
		} catch {
			showToast('Could not copy. Please copy them manually.', 'error');
		}
	}

	function downloadBackupCodes() {
		const content =
			`Rondwell two-factor backup codes\n` +
			`Generated: ${new Date().toLocaleString()}\n\n` +
			`Each code can be used once. Store them somewhere safe.\n\n` +
			twoFABackupCodes.join('\n') + '\n';
		const blob = new Blob([content], { type: 'text/plain' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'rondwell-backup-codes.txt';
		a.click();
		URL.revokeObjectURL(url);
	}

	async function handleRegenerateBackupCodes() {
		regeneratingCodes = true;
		try {
			const result = await regenerateBackupCodes();
			twoFABackupCodes = result.backupCodes;
			backupCodesContext = 'regenerate';
			twoFAStep = 'backup';
		} catch (e: any) {
			showToast(e.message, 'error');
		} finally {
			regeneratingCodes = false;
		}
	}

	// ── Primary email change handlers ────────────────────────────────────────────
	function resetEmailChange() {
		showChangeEmailInput = false;
		emailStep = 'enter';
		newEmailInput = '';
		emailOtpInput = '';
		pendingEmail = '';
	}

	async function handleRequestEmailChange() {
		if (!newEmailInput) return;
		changingEmail = true;
		try {
			await changePrimaryEmail(newEmailInput);
			pendingEmail = newEmailInput;
			emailStep = 'verify';
			showToast('Verification code sent to your new email');
		} catch (e: any) {
			showToast(e.message, 'error');
		} finally {
			changingEmail = false;
		}
	}

	async function handleVerifyEmailChange() {
		if (!emailOtpInput) return;
		verifyingEmail = true;
		try {
			const res = await verifyPrimaryEmailChange(emailOtpInput);
			userEmail = res?.data?.email ?? pendingEmail;
			showToast('Your primary email has been updated');
			resetEmailChange();
		} catch (e: any) {
			showToast(e.message, 'error');
		} finally {
			verifyingEmail = false;
		}
	}

	// ── Secondary email handlers ─────────────────────────────────────────────────
	function resetAddEmail() {
		showAddEmailInput = false;
		secondaryStep = 'enter';
		newSecondaryEmail = '';
		secondaryOtpInput = '';
		pendingSecondaryEmail = '';
	}

	async function handleRequestAddEmail() {
		if (!newSecondaryEmail) return;
		addingSecondary = true;
		try {
			await addAdditionalEmail(newSecondaryEmail);
			pendingSecondaryEmail = newSecondaryEmail;
			secondaryStep = 'verify';
			showToast('Verification code sent to that email');
		} catch (e: any) {
			showToast(e.message, 'error');
		} finally {
			addingSecondary = false;
		}
	}

	async function handleVerifyAddEmail() {
		if (!secondaryOtpInput) return;
		verifyingSecondary = true;
		try {
			const data = await verifyAdditionalEmail(secondaryOtpInput);
			additionalEmails = data?.additionalEmails ?? [...additionalEmails, pendingSecondaryEmail];
			showToast('Email added successfully');
			resetAddEmail();
		} catch (e: any) {
			showToast(e.message, 'error');
		} finally {
			verifyingSecondary = false;
		}
	}

	// ── Confirmed removals ───────────────────────────────────────────────────────
	function requestRemoveEmail(email: string) {
		pendingRemoval = { kind: 'email', email };
		removalError = '';
	}

	function requestRemovePasskey(pk: { id: string; name: string }) {
		pendingRemoval = { kind: 'passkey', id: pk.id, name: pk.name };
		removalError = '';
	}

	function closeRemoval() {
		if (removalBusy) return;
		pendingRemoval = null;
		removalError = '';
	}

	async function confirmRemoval() {
		const target = pendingRemoval;
		if (!target || removalBusy) return;
		removalBusy = true;
		removalError = '';
		try {
			if (target.kind === 'email') {
				removingEmail = target.email;
				const data = await removeAdditionalEmail(target.email);
				additionalEmails =
					data?.additionalEmails ?? additionalEmails.filter((e) => e !== target.email);
				pendingRemoval = null;
				showToast(`${target.email} removed from your account`);
			} else {
				passkeyLoading = true;
				await removePasskey(target.id);
				passkeys = passkeys.filter((p) => p.id !== target.id);
				pendingRemoval = null;
				showToast(`Passkey "${target.name}" removed`);
			}
		} catch (e: any) {
			// Keep the dialog open on failure — nothing has changed, and the user
			// still has the row in front of them to retry or back out.
			removalError = e?.message || "We couldn't complete that. Please try again.";
		} finally {
			removalBusy = false;
			removingEmail = '';
			passkeyLoading = false;
		}
	}

	// Copy for the shared dialog, driven by how many passkeys are registered.
	//
	// Deliberately does NOT offer "or your account password" as a fallback.
	// `hasPassword` exists on the user record, but a password is not a sign-in
	// method in this product: `src/routes/auth/+page.svelte` offers only a
	// one-time code (email/phone), Google, and a passkey. This same component
	// says as much further down ("You sign in with a one-time email code,
	// Google or a passkey"). Telling someone removing their LAST passkey that
	// a password will get them back in is exactly the wrong thing to be wrong
	// about, so the copy names only the path that always works.
	$: lastPasskey = pendingRemoval?.kind === 'passkey' && passkeys.length <= 1;
	$: otherPasskeys = pendingRemoval?.kind === 'passkey' ? Math.max(passkeys.length - 1, 0) : 0;

	$: removalTitle = !pendingRemoval
		? ''
		: pendingRemoval.kind === 'email'
			? `Remove ${pendingRemoval.email}?`
			: lastPasskey
				? 'Remove your only passkey?'
				: `Remove the passkey "${pendingRemoval.name}"?`;

	$: removalMessage = !pendingRemoval
		? ''
		: pendingRemoval.kind === 'email'
			? `${pendingRemoval.email} will be detached from your account. Account and event email all go to your primary address${userEmail ? ` (${userEmail})` : ''}, so what you receive does not change.`
			: lastPasskey
				? `"${pendingRemoval.name}" is the only passkey on your account. Removing it ends passwordless sign-in — no device will be able to sign you in with Face ID, Touch ID or a device PIN.`
				: `"${pendingRemoval.name}" will stop signing you in. Your other ${otherPasskeys} passkey${otherPasskeys === 1 ? '' : 's'} keep working.`;

	$: removalDetail = !pendingRemoval
		? ''
		: pendingRemoval.kind === 'email'
			? 'You can add it back any time by verifying a code sent to it. While it is off your account, another Rondwell account is free to claim that address.'
			: lastPasskey
				? `You can still sign in with a one-time code sent to ${userEmail || 'your primary email'}. Register a new passkey from this page whenever you like.`
				: 'The device that used it falls back to a one-time email code. You can register it again from this page.';

	$: removalConfirmLabel =
		pendingRemoval?.kind === 'email' ? 'Remove email' : 'Remove passkey';

	// ── Change password handlers ──────────────────────────────────────────────────
	function openChangePassword() {
		currentPasswordInput = '';
		newPasswordInput = '';
		confirmPasswordInput = '';
		changePasswordError = '';
		showChangePassword = true;
	}

	function closeChangePassword() {
		if (changingPassword) return;
		showChangePassword = false;
		currentPasswordInput = '';
		newPasswordInput = '';
		confirmPasswordInput = '';
		changePasswordError = '';
	}

	function passwordProblem(): string {
		if (!currentPasswordInput) return 'Enter your current password.';
		if (newPasswordInput.length < 8) return 'Your new password must be at least 8 characters long.';
		if (!PASSWORD_PATTERN.test(newPasswordInput)) {
			return 'Your new password needs at least one uppercase letter, one lowercase letter and one number.';
		}
		if (newPasswordInput === currentPasswordInput) return 'Choose a new password that differs from your current one.';
		if (newPasswordInput !== confirmPasswordInput) return "The new passwords don't match.";
		return '';
	}

	async function handleChangePassword() {
		if (changingPassword) return;
		const problem = passwordProblem();
		if (problem) {
			changePasswordError = problem;
			return;
		}
		changingPassword = true;
		changePasswordError = '';
		try {
			await changePassword(currentPasswordInput, newPasswordInput);
			changingPassword = false;
			closeChangePassword();
			showToast('Password changed. Your other devices have been signed out.');
			// The server ends every other session; refresh the device list to match.
			try {
				sessions = (await getActiveSessions()) ?? [];
			} catch (err) {
				reportNonFatal('settings-account:sessions-after-password-change', err);
			}
		} catch (e: any) {
			changePasswordError = e?.message || "We couldn't change your password. Please try again.";
		} finally {
			changingPassword = false;
		}
	}

	async function loadPasskeys() {
		passkeysError = false;
		try {
			passkeys = await listPasskeys();
		} catch (err) {
			// Without this the card claimed "No passkeys registered yet" on any
			// network failure, inviting a duplicate registration.
			passkeysError = true;
			reportNonFatal('settings-account:passkeys', err);
		}
	}

	onMount(async () => {
		const currentToken = get(authState).token ?? '';
		if (!currentToken) return;
		token = currentToken;
		try {
			const [user, ap, sess] = await Promise.all([
				getMe(),
				getActiveProfile(),
				getActiveSessions()
			]);
			userEmail = user.email ?? '';
			userPhone = user.phoneNumber ?? '';
			phoneInput = userPhone;
			additionalEmails = user.additionalEmails ?? [];
			// If a primary-email change is awaiting verification, resume at the OTP step.
			if (user.pendingEmail) {
				pendingEmail = user.pendingEmail;
				newEmailInput = user.pendingEmail;
				emailStep = 'verify';
				showChangeEmailInput = true;
			}
			if (user.pendingAdditionalEmail) {
				pendingSecondaryEmail = user.pendingAdditionalEmail;
				newSecondaryEmail = user.pendingAdditionalEmail;
				secondaryStep = 'verify';
				showAddEmailInput = true;
			}
			hasPassword = Boolean(user.hasPassword);
			accountStatus = 'ready';
			twoFactorEnabled = user.twoFactorEnabled;
			sessions = sess ?? [];
			profileId = ap._id;
			profile.name = ap.name ?? '';
			profile.username = (ap as any).username ?? '';
			profile.bio = (ap as any).bio ?? '';
			profile.profilePicture = ap.profilePictureUrl ?? '/you-rondwell.png';
			const sl = (ap as any).socialLinks ?? {};
			socialLinks = {
				instagram: sl.instagram ?? '',
				x: sl.x ?? '',
				youtube: sl.youtube ?? '',
				tiktok: sl.tiktok ?? '',
				linkedin: sl.linkedin ?? '',
				website: sl.website ?? ''
			};
			setActiveProfile(ap);
			await loadPasskeys();
		} catch (e) {
			console.error('Failed to load settings', e);
			if (accountStatus === 'loading') accountStatus = 'error';
			showToast('Failed to load settings data', 'error');
		}
	});
</script>

<!-- Toast -->
{#if toast}
	<div class="fixed top-4 right-4 left-4 z-[70] flex items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-xl sm:top-6 sm:right-6 sm:left-auto {toastType === 'success' ? 'bg-emerald-600' : 'bg-red-600'}">
		<Icon icon={toastType === 'success' ? 'mdi:check-circle-outline' : 'mdi:alert-circle-outline'} class="shrink-0 text-lg" />
		<span>{toast}</span>
	</div>
{/if}

<div class="space-y-6">
	<!-- Card 1: Profile & Social Links -->
	<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
		<div class="mb-6 flex items-start gap-3">
			<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#513BE2]/10 text-[#513BE2] sm:h-10 sm:w-10">
				<Icon icon="mdi:account-circle-outline" class="text-xl" />
			</div>
			<div class="min-w-0 flex-1">
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Your Profile</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">Choose how you are displayed as an organizer or attendee.</p>
			</div>
		</div>

		<!-- Avatar upload bar + Name/Username/Bio -->
		<div class="space-y-5">
			<div class="flex flex-col items-start gap-4 rounded-xl border border-gray-100 bg-[#FAFAFC] p-4 sm:flex-row sm:items-center">
				<div class="relative h-20 w-20 shrink-0">
					<img
						src={profile.profilePicture}
						alt="Profile"
						class="h-full w-full rounded-full border-2 border-white object-cover shadow-sm"
					/>
					<label
						for="profile-pic-upload"
						title="Upload profile picture"
						class="absolute -right-1 -bottom-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-[#17161E] text-white shadow-md transition hover:bg-[#513BE2]"
					>
						<input
							id="profile-pic-upload"
							type="file"
							accept="image/*"
							class="hidden"
							on:change={async (e) => {
								const file = (e.target as HTMLInputElement).files?.[0];
								if (!file || !profileId) return;
								try {
									const result = await uploadProfilePicture(profileId, file);
									profile.profilePicture = result.profilePictureUrl;
									showToast('Profile picture updated');
								} catch (err: any) { showToast(err.message, 'error'); }
							}}
						/>
						<Icon icon="mdi:camera-outline" class="text-sm" />
					</label>
				</div>
				<div class="min-w-0 flex-1">
					<p class="text-sm font-semibold text-[#17161E]">Profile Photo</p>
					<p class="mt-0.5 text-xs text-[#6B6878]">JPG, PNG or WebP. Recommended square image for organizer badges and event cards.</p>
				</div>
			</div>

			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
				<div>
					<label for="profile-name" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Full Name</label>
					<input
						id="profile-name"
						type="text"
						bind:value={profile.name}
						placeholder="Your display name"
						class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
					/>
				</div>
				<div>
					<label for="profile-username" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Username</label>
					<div class="flex items-center overflow-hidden rounded-xl border border-gray-200 bg-white transition focus-within:border-[#513BE2] focus-within:ring-2 focus-within:ring-[#513BE2]/15">
						<div class="pointer-events-none flex items-center self-stretch border-r border-gray-200 bg-gray-50 px-3 text-[#6B6878]">
							<Icon icon="mdi:at" class="h-4 w-4" />
						</div>
						<input
							id="profile-username"
							type="text"
							bind:value={profile.username}
							placeholder="username"
							class="w-full bg-transparent px-3 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none sm:text-sm"
						/>
					</div>
				</div>
			</div>

			<div>
				<label for="profile-bio" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Bio</label>
				<textarea
					id="profile-bio"
					rows="3"
					bind:value={profile.bio}
					placeholder="Share a little about your background and interests."
					class="w-full resize-none rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
				></textarea>
			</div>

			<!-- Social Links -->
			<div class="border-t border-gray-100 pt-5">
				<h3 class="mb-3 text-xs font-semibold tracking-wider text-[#6B6878] uppercase">Social Links</h3>
				<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
					{#each socialLinksMeta as { key, icon, label }}
						<div class="flex items-center overflow-hidden rounded-xl border border-gray-200 bg-white transition focus-within:border-[#513BE2] focus-within:ring-2 focus-within:ring-[#513BE2]/15">
							<div class="flex shrink-0 items-center gap-1.5 self-stretch border-r border-gray-200 bg-gray-50 px-3 text-xs text-[#6B6878]">
								<Icon {icon} class="h-4 w-4 shrink-0 text-[#513BE2]" />
								{#if label}<span class="max-w-[110px] truncate font-medium sm:max-w-[130px]">{label}</span>{/if}
							</div>
							<input
								type="text"
								bind:value={socialLinks[key]}
								placeholder={key === 'website' ? 'https://yoursite.com' : 'username'}
								class="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none sm:text-sm"
							/>
						</div>
					{/each}
				</div>
			</div>
		</div>

		<div class="mt-6 flex flex-col gap-3 border-t border-gray-100 pt-5 sm:flex-row sm:items-center sm:justify-end">
			<button
				type="button"
				on:click={async () => {
					if (!profileId) return;
					saving = true;
					try {
						await updatePersonalInfo(profileId, { name: profile.name, username: profile.username, bio: profile.bio });
						await updateSocialLinks(profileId, socialLinks);
						showToast('Changes saved');
					} catch (e: any) { showToast(e.message, 'error'); } finally { saving = false; }
				}}
				disabled={saving}
				class="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#17161E] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50 sm:w-auto"
			>
				{saving ? 'Saving...' : 'Save Profile Changes'}
			</button>
		</div>
	</section>

	<!-- Card 2: Emails & Phone -->
	<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
		<div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
			<div class="flex items-start gap-3">
				<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 sm:h-10 sm:w-10">
					<Icon icon="mdi:email-outline" class="text-xl" />
				</div>
				<div class="min-w-0">
					<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Emails & Phone</h2>
					<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">Manage primary and additional email addresses and your SMS recovery phone.</p>
				</div>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					on:click={() => { if (showChangeEmailInput) { resetEmailChange(); } else { showChangeEmailInput = true; } }}
					class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#17161E] transition hover:border-gray-300 hover:bg-gray-50 sm:text-sm"
				>
					<Icon icon="mdi:pencil-outline" class="text-base" />
					{showChangeEmailInput ? 'Cancel' : 'Change Email'}
				</button>
				<button
					type="button"
					on:click={() => { if (showAddEmailInput) { resetAddEmail(); } else { showAddEmailInput = true; } }}
					class="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#513BE2]/10 px-3.5 py-1.5 text-xs font-semibold text-[#513BE2] transition hover:bg-[#513BE2]/15 sm:text-sm"
				>
					<Icon icon="mdi:plus" class="text-base" />
					{showAddEmailInput ? 'Cancel' : 'Add Email'}
				</button>
			</div>
		</div>

		<!-- Email list -->
		<div class="space-y-2.5">
			<!-- Primary email -->
			<div class="rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-3.5">
				<div class="flex flex-wrap items-center gap-2">
					<span class="break-all text-sm font-semibold text-[#17161E]">{userEmail || 'Loading...'}</span>
					<span class="rounded-full bg-[#513BE2]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#513BE2]">Primary</span>
				</div>
				<p class="mt-1.5 text-xs text-[#6B6878]">This email will be shared with hosts when you register for their events.</p>
			</div>

			<!-- Additional emails -->
			{#each additionalEmails as email}
				<div class="flex flex-col gap-2 rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
					<div class="flex flex-wrap items-center gap-2">
						<span class="break-all text-sm font-medium text-[#17161E]">{email}</span>
						<span class="rounded-full bg-gray-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-[#3C3B47]">Additional</span>
					</div>
					<button
						type="button"
						on:click={() => requestRemoveEmail(email)}
						disabled={removingEmail === email}
						class="self-start text-xs font-semibold text-red-600 hover:underline disabled:opacity-50 sm:self-auto"
					>
						{removingEmail === email ? 'Removing...' : 'Remove'}
					</button>
				</div>
			{/each}

			<!-- Change primary email flow -->
			{#if showChangeEmailInput}
				<div class="mt-3 rounded-xl border border-[#513BE2]/25 bg-[#513BE2]/[0.03] p-4">
					{#if emailStep === 'enter'}
						<p class="mb-2 text-xs font-semibold text-[#17161E]">Enter your new primary email address</p>
						<div class="flex flex-col gap-2.5 sm:flex-row">
							<input
								type="email"
								bind:value={newEmailInput}
								placeholder="New primary email address"
								class="flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
							/>
							<button
								type="button"
								on:click={handleRequestEmailChange}
								disabled={changingEmail}
								class="min-h-[42px] rounded-xl bg-[#17161E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#513BE2] disabled:opacity-50"
							>
								{changingEmail ? 'Sending...' : 'Send Code'}
							</button>
						</div>
						<p class="mt-2 text-xs text-[#6B6878]">We'll send a verification code to the new address. Your email only changes once you confirm the code.</p>
					{:else}
						<p class="mb-2.5 text-sm text-[#3C3B47]">Enter the 6-digit code we sent to <strong class="text-[#17161E]">{pendingEmail}</strong>.</p>
						<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
							<input
								type="text"
								inputmode="numeric"
								maxlength={6}
								bind:value={emailOtpInput}
								placeholder="6-digit code"
								class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-center font-mono text-base tracking-widest text-[#17161E] outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:w-40 sm:text-sm"
							/>
							<div class="flex gap-2">
								<button
									type="button"
									on:click={handleVerifyEmailChange}
									disabled={verifyingEmail}
									class="min-h-[42px] flex-1 rounded-xl bg-[#17161E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#513BE2] disabled:opacity-50 sm:flex-none"
								>
									{verifyingEmail ? 'Verifying...' : 'Verify & Update'}
								</button>
								<button
									type="button"
									on:click={handleRequestEmailChange}
									disabled={changingEmail}
									class="min-h-[42px] rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-[#3C3B47] hover:bg-gray-50"
								>
									{changingEmail ? '...' : 'Resend'}
								</button>
							</div>
						</div>
					{/if}
				</div>
			{/if}

			<!-- Add additional email flow -->
			{#if showAddEmailInput}
				<div class="mt-3 rounded-xl border border-[#513BE2]/25 bg-[#513BE2]/[0.03] p-4">
					{#if secondaryStep === 'enter'}
						<p class="mb-2 text-xs font-semibold text-[#17161E]">Add an additional email address</p>
						<div class="flex flex-col gap-2.5 sm:flex-row">
							<input
								type="email"
								bind:value={newSecondaryEmail}
								placeholder="Additional email address"
								class="flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
							/>
							<button
								type="button"
								on:click={handleRequestAddEmail}
								disabled={addingSecondary}
								class="min-h-[42px] rounded-xl bg-[#17161E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#513BE2] disabled:opacity-50"
							>
								{addingSecondary ? 'Sending...' : 'Send Code'}
							</button>
						</div>
						<p class="mt-2 text-xs text-[#6B6878]">We'll send a verification code to confirm you own this address.</p>
					{:else}
						<p class="mb-2.5 text-sm text-[#3C3B47]">Enter the 6-digit code we sent to <strong class="text-[#17161E]">{pendingSecondaryEmail}</strong>.</p>
						<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
							<input
								type="text"
								inputmode="numeric"
								maxlength={6}
								bind:value={secondaryOtpInput}
								placeholder="6-digit code"
								class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-center font-mono text-base tracking-widest text-[#17161E] outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:w-40 sm:text-sm"
							/>
							<div class="flex gap-2">
								<button
									type="button"
									on:click={handleVerifyAddEmail}
									disabled={verifyingSecondary}
									class="min-h-[42px] flex-1 rounded-xl bg-[#17161E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#513BE2] disabled:opacity-50 sm:flex-none"
								>
									{verifyingSecondary ? 'Verifying...' : 'Verify & Add'}
								</button>
								<button
									type="button"
									on:click={handleRequestAddEmail}
									disabled={addingSecondary}
									class="min-h-[42px] rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-[#3C3B47] hover:bg-gray-50"
								>
									{addingSecondary ? '...' : 'Resend'}
								</button>
							</div>
						</div>
					{/if}
				</div>
			{/if}
		</div>

		<!-- Phone -->
		<div class="mt-6 border-t border-gray-100 pt-5">
			<label for="account-phone" class="mb-1 block text-xs font-semibold text-[#3C3B47]">Phone Number</label>
			<p class="mb-3 text-xs text-[#6B6878]">The phone number linked to your account.</p>
			<div class="flex max-w-md flex-col gap-2.5 sm:flex-row sm:items-center">
				<input
					id="account-phone"
					type="tel"
					bind:value={phoneInput}
					placeholder="+234 800 000 0000"
					class="w-full flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
				/>
				<button
					type="button"
					on:click={async () => {
						updatingPhone = true;
						try {
							await updatePhoneNumber(phoneInput);
							// The user service saves the number straight away; its SMS
							// verification step is not implemented, so don't claim a code was sent.
							userPhone = phoneInput;
							showToast('Phone number saved');
						} catch (e: any) { showToast(e.message, 'error'); } finally { updatingPhone = false; }
					}}
					disabled={updatingPhone}
					class="min-h-[42px] w-full rounded-xl border border-gray-200 bg-[#17161E] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50 sm:w-auto"
				>
					{updatingPhone ? '...' : 'Update'}
				</button>
			</div>
		</div>
	</section>

	<!-- Card 3: Password & Security -->
	<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
		<div class="mb-5 flex items-start gap-3">
			<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 sm:h-10 sm:w-10">
				<Icon icon="mdi:shield-lock-outline" class="text-xl" />
			</div>
			<div class="min-w-0 flex-1">
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Password & Security</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">Secure your account with password and two-factor authentication.</p>
			</div>
		</div>

		<div class="space-y-3">
			<!-- Account Password -->
			<div class="rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-4">
				<div class="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
					<div class="flex items-start gap-3">
						<div class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#6B6878] shadow-xs">
							<Icon icon="mdi:key-outline" class="text-base" />
						</div>
						<div>
							<h3 class="text-sm font-semibold text-[#17161E]">Account Password</h3>
							<p class="mt-0.5 text-xs text-[#6B6878]">
								{#if accountStatus === 'loading'}
									Checking your sign-in methods…
								{:else if accountStatus === 'error'}
									We couldn't load your password status. Refresh the page to try again.
								{:else if hasPassword}
									Your account has a password. Changing it signs you out on your other devices.
								{:else}
									Your account doesn't use a password. You sign in with a one-time email code, Google or a passkey.
								{/if}
							</p>
						</div>
					</div>
					{#if accountStatus === 'ready' && hasPassword}
						<button
							type="button"
							on:click={openChangePassword}
							class="min-h-[38px] w-full shrink-0 rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-[#17161E] transition hover:border-gray-300 hover:bg-gray-50 sm:w-auto sm:text-sm"
						>
							Change password
						</button>
					{/if}
				</div>
			</div>

			<!-- Two-Factor Authentication -->
			<div class="rounded-xl border border-gray-200/80 bg-[#FAFAFC] p-4">
				<div class="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
					<div class="flex items-start gap-3">
						<div class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#513BE2] shadow-xs">
							<Icon icon="mdi:two-factor-authentication" class="text-base" />
						</div>
						<div>
							<div class="flex flex-wrap items-center gap-2">
								<h3 class="text-sm font-semibold text-[#17161E]">Two-Factor Authentication</h3>
								{#if twoFactorEnabled}
									<span class="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Enabled</span>
								{/if}
							</div>
							<p class="mt-0.5 text-xs text-[#6B6878]">
								{twoFactorEnabled ? '2FA is enabled on your account.' : 'Add an extra layer of security with an authenticator app.'}
							</p>
						</div>
					</div>
					{#if !twoFactorEnabled}
						<button
							type="button"
							on:click={async () => {
								twoFALoading = true;
								try {
									const data = await begin2FASetup();
									twoFAQr = data.qrCode;
									twoFAStep = 'qr';
								} catch (e: any) { showToast(e.message, 'error'); } finally { twoFALoading = false; }
							}}
							disabled={twoFALoading}
							class="min-h-[38px] w-full shrink-0 rounded-xl bg-[#17161E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50 sm:w-auto sm:text-sm"
						>
							{twoFALoading ? '...' : 'Enable 2FA'}
						</button>
					{:else}
						<div class="flex w-full flex-wrap gap-2 sm:w-auto">
							<button
								type="button"
								on:click={handleRegenerateBackupCodes}
								disabled={regeneratingCodes}
								class="min-h-[38px] flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#17161E] hover:bg-gray-50 disabled:opacity-50 sm:flex-none"
							>
								{regeneratingCodes ? '...' : 'Backup Codes'}
							</button>
							<button
								type="button"
								on:click={() => (twoFAStep = 'disable')}
								class="min-h-[38px] flex-1 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 sm:flex-none"
							>
								Disable 2FA
							</button>
						</div>
					{/if}
				</div>

				{#if twoFAStep === 'qr'}
					<div class="mt-4 border-t border-gray-200/80 pt-4">
						<p class="mb-3 text-xs text-[#6B6878] sm:text-sm">Scan this QR code with your authenticator app, then enter the 6-digit code below.</p>
						{#if twoFAQr}
							<div class="mb-4 inline-block rounded-xl border border-gray-200 bg-white p-2 shadow-xs">
								<img src={twoFAQr} alt="2FA QR Code" class="h-36 w-36 sm:h-40 sm:w-40" />
							</div>
						{/if}
						<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
							<input
								type="text"
								inputmode="numeric"
								bind:value={twoFACode}
								placeholder="6-digit code"
								maxlength={6}
								class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-center font-mono text-base tracking-widest text-[#17161E] outline-none focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:w-40 sm:text-sm"
							/>
							<div class="flex gap-2">
								<button
									type="button"
									on:click={async () => {
										twoFALoading = true;
										try {
											const result = await confirm2FASetup(twoFACode);
											twoFABackupCodes = result.backupCodes;
											twoFactorEnabled = true;
											twoFACode = '';
											backupCodesContext = 'setup';
											twoFAStep = 'backup';
											showToast('2FA enabled successfully');
										} catch (e: any) { showToast(e.message, 'error'); } finally { twoFALoading = false; }
									}}
									disabled={twoFALoading}
									class="min-h-[42px] flex-1 rounded-xl bg-[#17161E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#513BE2] disabled:opacity-50 sm:flex-none"
								>
									{twoFALoading ? '...' : 'Verify'}
								</button>
								<button
									type="button"
									on:click={() => { twoFAStep = 'idle'; twoFACode = ''; }}
									class="min-h-[42px] rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-[#3C3B47] hover:bg-gray-50"
								>
									Cancel
								</button>
							</div>
						</div>
					</div>
				{/if}

				{#if twoFAStep === 'backup'}
					<div class="mt-4 border-t border-gray-200/80 pt-4">
						<p class="text-sm font-semibold text-[#17161E]">
							{backupCodesContext === 'setup' ? 'Two-factor authentication is on.' : 'New backup codes generated.'}
						</p>
						<p class="mt-1 mb-3 text-xs text-[#6B6878]">
							Save these backup codes somewhere safe. Each code can be used once to sign in if you lose access to your authenticator app.
							{#if backupCodesContext === 'regenerate'}Your previous backup codes are no longer valid.{/if}
						</p>
						<div class="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
							<div class="grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-xs text-[#17161E] sm:grid-cols-3 sm:text-sm">
								{#each twoFABackupCodes as code}<span>{code}</span>{/each}
							</div>
						</div>
						<div class="mt-3 flex flex-wrap gap-2">
							<button type="button" on:click={copyBackupCodes} class="min-h-[38px] rounded-xl border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#17161E] hover:bg-gray-50 sm:text-sm">Copy</button>
							<button type="button" on:click={downloadBackupCodes} class="min-h-[38px] rounded-xl border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#17161E] hover:bg-gray-50 sm:text-sm">Download</button>
							<button type="button" on:click={() => { twoFAStep = 'idle'; twoFABackupCodes = []; }} class="min-h-[38px] rounded-xl bg-[#17161E] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#513BE2] sm:text-sm">I've saved them</button>
						</div>
					</div>
				{/if}

				{#if twoFAStep === 'disable'}
					<div class="mt-4 border-t border-gray-200/80 pt-4">
						<p class="mb-2.5 text-xs text-[#6B6878] sm:text-sm">Enter your authenticator code to disable 2FA.</p>
						<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
							<input
								type="text"
								inputmode="numeric"
								bind:value={disableCode}
								placeholder="6-digit code"
								maxlength={6}
								class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-center font-mono text-base tracking-widest text-[#17161E] outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 sm:w-40 sm:text-sm"
							/>
							<div class="flex gap-2">
								<button
									type="button"
									on:click={async () => {
										twoFALoading = true;
										try {
											await disable2FA(disableCode);
											twoFactorEnabled = false; twoFAStep = 'idle'; disableCode = '';
											showToast('2FA disabled');
										} catch (e: any) { showToast(e.message, 'error'); } finally { twoFALoading = false; }
									}}
									disabled={twoFALoading}
									class="min-h-[42px] flex-1 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 sm:flex-none"
								>
									{twoFALoading ? '...' : 'Confirm Disable'}
								</button>
								<button type="button" on:click={() => (twoFAStep = 'idle')} class="min-h-[42px] rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-[#3C3B47] hover:bg-gray-50">Cancel</button>
							</div>
						</div>
					</div>
				{/if}
			</div>
		</div>
	</section>

	<!-- Card 4: Passkeys -->
	<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
		<div class="mb-5 flex items-start gap-3">
			<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-[#513BE2] sm:h-10 sm:w-10">
				<Icon icon="mdi:fingerprint" class="text-xl" />
			</div>
			<div class="min-w-0 flex-1">
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Passkeys</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">
					{passkeysError
						? 'Sign in faster with a passkey on this device.'
						: passkeys.length === 0
							? 'No passkeys registered yet. Add one to enable passwordless sign-in across devices.'
							: `${passkeys.length} passkey${passkeys.length > 1 ? 's' : ''} registered on your account.`}
				</p>
			</div>
		</div>

		{#if passkeysError}
			<InlineRetry
				class="mb-4"
				message="We couldn't load your passkeys."
				detail="Your existing passkeys still work. Retry before adding a new one."
				onRetry={loadPasskeys}
			/>
		{/if}

		<!-- Add passkey form -->
		<div class="flex flex-col gap-2.5 sm:flex-row sm:items-center">
			<input
				type="text"
				bind:value={passkeyNameInput}
				placeholder="e.g. Work Laptop, iPhone, Security Key"
				class="flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] placeholder:text-gray-400 outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 sm:text-sm"
			/>
			<button
				type="button"
				on:click={async () => {
					if (!passkeyNameInput.trim()) { showToast('Please enter a name for this passkey', 'error'); return; }
					passkeyRegistering = true;
					try {
						const options = await beginPasskeyRegistration();
						// Use WebAuthn browser API
						const publicKeyOptions = {
							...options,
							challenge: Uint8Array.from(atob(options.challenge.replace(/-/g, '+').replace(/_/g, '/')), (c: string) => c.charCodeAt(0)),
							user: { ...options.user, id: Uint8Array.from(atob(options.user.id.replace(/-/g, '+').replace(/_/g, '/')), (c: string) => c.charCodeAt(0)) },
							excludeCredentials: (options.excludeCredentials || []).map((c: any) => ({
								...c,
								id: Uint8Array.from(atob(c.id.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0)),
							})),
						};
						const credential = await navigator.credentials.create({ publicKey: publicKeyOptions });
						if (!credential) throw new Error('Passkey creation cancelled');
						const cred = credential as PublicKeyCredential;
						const response = cred.response as AuthenticatorAttestationResponse;
						// Convert ArrayBuffers to base64url for @simplewebauthn/server
						function bufferToBase64url(buffer: ArrayBuffer): string {
							const bytes = new Uint8Array(buffer);
							let binary = '';
							for (const b of bytes) binary += String.fromCharCode(b);
							return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
						}

						// C-01 — no `userId`, no `email`: the server takes both from the
						// bearer token. Sending them let an anonymous caller attach an
						// authenticator to somebody else's account.
						await completePasskeyRegistration({
							passkeyName: passkeyNameInput.trim(),
							response: {
								id: cred.id,
								rawId: bufferToBase64url(cred.rawId),
								type: cred.type,
								response: {
									attestationObject: bufferToBase64url(response.attestationObject),
									clientDataJSON: bufferToBase64url(response.clientDataJSON),
								},
								clientExtensionResults: cred.getClientExtensionResults(),
							},
						});
						passkeys = await listPasskeys();
						passkeyNameInput = '';
						showToast('Passkey registered successfully');
					} catch (e: any) {
						if (e.name !== 'NotAllowedError') showToast(e.message || 'Failed to register passkey', 'error');
					} finally { passkeyRegistering = false; }
				}}
				disabled={passkeyRegistering}
				class="min-h-[42px] w-full rounded-xl bg-[#17161E] px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-white transition hover:bg-[#513BE2] disabled:opacity-50 sm:w-auto"
			>
				{passkeyRegistering ? 'Registering...' : 'Add Passkey'}
			</button>
		</div>

		{#if passkeys.length > 0}
			<div class="mt-4 space-y-2 border-t border-gray-100 pt-4">
				{#each passkeys as pk, i}
					<div class="flex flex-col gap-2 rounded-xl border border-gray-100 bg-[#FAFAFC] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
						<div class="flex items-center gap-3">
							<div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#513BE2] shadow-xs">
								<Icon icon="mdi:key-variant" class="text-base" />
							</div>
							<div>
								<span class="text-sm font-semibold text-[#17161E]">{pk.name}</span>
								<p class="text-xs text-[#6B6878]">Added {new Date(pk.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
							</div>
						</div>
						<button
							type="button"
							on:click={() => requestRemovePasskey(pk)}
							disabled={passkeyLoading}
							class="self-start text-xs font-semibold text-red-600 hover:underline disabled:opacity-50 sm:self-auto"
						>
							Remove
						</button>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Card 5: Active Devices / Sessions -->
	<section class="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(23,22,30,0.05)] sm:p-6">
		<div class="mb-5 flex items-start gap-3">
			<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 sm:h-10 sm:w-10">
				<Icon icon="mdi:laptop" class="text-xl" />
			</div>
			<div class="min-w-0 flex-1">
				<h2 class="text-base font-bold tracking-tight text-[#17161E] sm:text-lg">Active Devices</h2>
				<p class="mt-0.5 text-xs text-[#6B6878] sm:text-sm">See the list of devices you are currently signed into Rondwell from.</p>
			</div>
		</div>

		{#if sessions.length === 0}
			<p class="rounded-xl border border-dashed border-gray-200 py-6 text-center text-xs text-[#6B6878] sm:text-sm">No active sessions found.</p>
		{:else}
			<div class="space-y-2.5">
				{#each (showAllSessions ? sessions : sessions.slice(0, 3)) as session, i}
					<div class="flex flex-col gap-2 rounded-xl border border-gray-100 bg-[#FAFAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
						<div class="flex min-w-0 items-start gap-3">
							<div class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#6B6878] shadow-xs">
								<Icon icon="mdi:monitor-cellphone" class="text-base" />
							</div>
							<div class="min-w-0">
								<div class="flex flex-wrap items-center gap-2">
									<span class="truncate text-sm font-semibold text-[#17161E]">{session.deviceInfo?.userAgent?.slice(0, 44) ?? 'Unknown device'}</span>
									{#if i === 0}
										<span class="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">This Device</span>
									{/if}
								</div>
								<div class="mt-1 text-xs text-[#6B6878]">
									{session.deviceInfo?.ipAddress ?? 'IP unavailable'} · {new Date(session.lastActivityAt).toLocaleDateString()}
								</div>
							</div>
						</div>
						{#if i !== 0}
							<button
								type="button"
								on:click={async () => {
									try {
										await invalidateSession(session._id);
										sessions = sessions.filter((_: any, idx: number) => idx !== i);
										showToast('Session removed');
									} catch (e: any) { showToast(e.message, 'error'); }
								}}
								class="self-start text-xs font-semibold text-red-600 hover:underline sm:self-auto"
							>
								Sign out
							</button>
						{/if}
					</div>
				{/each}
			</div>

			{#if sessions.length > 3}
				<button
					type="button"
					on:click={() => showAllSessions = !showAllSessions}
					class="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#513BE2] transition hover:underline sm:text-sm"
				>
					<Icon icon={showAllSessions ? 'mdi:chevron-up' : 'mdi:chevron-down'} class="text-base" />
					{showAllSessions ? 'View Less' : `Load More (${sessions.length - 3} more)`}
				</button>
			{/if}
		{/if}
	</section>

	<!-- Card 6: Danger Zone / Delete Account -->
	<section class="rounded-2xl border border-red-200/80 bg-red-50/40 p-4 shadow-[0_2px_12px_-4px_rgba(220,38,38,0.06)] sm:p-6">
		<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
			<div class="flex items-start gap-3">
				<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600 sm:h-10 sm:w-10">
					<Icon icon="mdi:alert-outline" class="text-xl" />
				</div>
				<div>
					<h2 class="text-base font-bold tracking-tight text-red-950 sm:text-lg">Delete Account</h2>
					<!--
						Self-service deletion is OTP-confirmed and immediate: the modal
						emails a code, and once confirmed the account is closed and the
						user is signed out everywhere.
					-->
					<p class="mt-1 text-xs leading-relaxed text-red-900/75 sm:text-sm">
						We'll email you a confirmation code. Once you confirm, your account is closed immediately and
						you're signed out on all devices. Your personal data is anonymised; financial records are
						retained for 7 years to meet regulatory requirements.
					</p>
				</div>
			</div>

			<button
				type="button"
				on:click={() => (showDeleteModal = true)}
				class="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-white transition hover:bg-red-700 sm:w-auto"
			>
				<Icon icon="mdi:trash-can-outline" class="text-lg" />
				Delete Account
			</button>
		</div>
	</section>
</div>

<DeleteAccountModal bind:open={showDeleteModal} />

<!--
	One dialog for both destructive removals on this page (secondary email,
	passkey). It lives outside every `{#each}` and reads the row off
	`pendingRemoval`, so a stale row can never be acted on.
-->
<ConfirmModal
	open={!!pendingRemoval}
	title={removalTitle}
	message={removalMessage}
	detail={removalDetail}
	confirmLabel={removalConfirmLabel}
	tone={pendingRemoval?.kind === 'passkey' ? 'danger' : 'warning'}
	busy={removalBusy}
	errorMessage={removalError || null}
	onConfirm={confirmRemoval}
	onCancel={closeRemoval}
/>

<!-- Change password — only reachable when the account already has a password. -->
{#if showChangePassword}
	<div
		use:modal={{
			onClose: closeChangePassword,
			closeOnEscape: !changingPassword,
			disabled: changingPassword,
			initialFocus: '#account-current-password'
		}}
		class="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-labelledby="account-change-password-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close dialog"
			class="fixed inset-0 cursor-default"
			disabled={changingPassword}
			on:click={closeChangePassword}
		></button>
		<form
			class="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-gray-200/80 bg-white p-5 shadow-2xl sm:p-6"
			novalidate
			on:submit|preventDefault={handleChangePassword}
		>
			<div class="mb-1 flex items-start justify-between gap-3">
				<h2 id="account-change-password-title" class="text-lg font-bold tracking-tight text-[#17161E]">Change password</h2>
				<button
					type="button"
					aria-label="Close"
					disabled={changingPassword}
					on:click={closeChangePassword}
					class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
				>
					<Icon icon="mdi:close" class="text-lg" />
				</button>
			</div>
			<p class="mb-5 text-xs leading-relaxed text-[#6B6878] sm:text-sm">
				Changing your password signs out every other device that is signed in to your account.
			</p>

			<div class="space-y-4">
				<div>
					<label for="account-current-password" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Current password</label>
					<input
						id="account-current-password"
						type="password"
						autocomplete="current-password"
						bind:value={currentPasswordInput}
						disabled={changingPassword}
						class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 disabled:opacity-60 sm:text-sm"
					/>
				</div>
				<div>
					<label for="account-new-password" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">New password</label>
					<input
						id="account-new-password"
						type="password"
						autocomplete="new-password"
						aria-describedby="account-new-password-hint"
						bind:value={newPasswordInput}
						disabled={changingPassword}
						class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 disabled:opacity-60 sm:text-sm"
					/>
					<p id="account-new-password-hint" class="mt-1.5 text-xs text-[#6B6878]">
						At least 8 characters, including an uppercase letter, a lowercase letter and a number.
					</p>
				</div>
				<div>
					<label for="account-confirm-password" class="mb-1.5 block text-xs font-semibold text-[#3C3B47]">Confirm new password</label>
					<input
						id="account-confirm-password"
						type="password"
						autocomplete="new-password"
						bind:value={confirmPasswordInput}
						disabled={changingPassword}
						class="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base text-[#17161E] outline-none transition focus:border-[#513BE2] focus:ring-2 focus:ring-[#513BE2]/15 disabled:opacity-60 sm:text-sm"
					/>
				</div>
			</div>

			{#if changePasswordError}
				<p class="mt-4 flex items-start gap-1.5 rounded-xl bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700" role="alert">
					<Icon icon="mdi:alert-circle-outline" class="mt-px shrink-0 text-sm" />
					<span>{changePasswordError}</span>
				</p>
			{/if}

			<div class="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
				<button
					type="button"
					disabled={changingPassword}
					on:click={closeChangePassword}
					class="min-h-[44px] rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-[#17161E] transition hover:bg-gray-50 disabled:opacity-50"
				>
					Cancel
				</button>
				<button
					type="submit"
					disabled={changingPassword}
					class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#17161E] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#513BE2] disabled:opacity-50"
				>
					{#if changingPassword}
						<Icon icon="mdi:loading" class="animate-spin text-base" />
					{/if}
					{changingPassword ? 'Changing…' : 'Change password'}
				</button>
			</div>
		</form>
	</div>
{/if}
