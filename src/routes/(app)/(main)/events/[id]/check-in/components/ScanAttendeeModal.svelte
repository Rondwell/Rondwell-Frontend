<script lang="ts">
	import { browser } from '$app/environment';
	import {
		checkinByPasscode,
		checkinByQrCode,
		verifyCheckinPasscode,
		verifyCheckinQr
	} from '$lib/services/event.services';
	import { modal } from '$lib/actions/modal';
	import { trackUserAction } from '$lib/stores/nps.store';
	import { toast } from '$lib/stores/toast.store';
	import { reportNonFatal } from '$lib/utils/reportNonFatal';
	import Icon from '@iconify/svelte';
	import jsQR from 'jsqr';
	import { createEventDispatcher, onDestroy, tick } from 'svelte';

	export let open = false;
	export let eventId = '';

	const dispatch = createEventDispatcher();

	let phase: 'scan' | 'preview' | 'success' | 'error' = 'scan';
	let scanMode: 'camera' | 'passcode' = 'camera';
	let passcode = '';
	let verifying = false;
	let checkingIn = false;
	let errorMessage = '';

	let verifiedData: any = null;
	let verifiedPasscode = '';
	let verifiedQrToken = '';

	// Native high-speed camera + dual-engine decoder state
	let videoEl: HTMLVideoElement | null = null;
	let canvasEl: HTMLCanvasElement | null = null;
	let mediaStream: MediaStream | null = null;
	let rafId: number | null = null;
	let sessionToken = 0;

	let cameraState: 'idle' | 'starting' | 'active' | 'error' = 'idle';
	let cameraErrorTitle = '';
	let cameraErrorDetail = '';
	let facingMode: 'environment' | 'user' = 'environment';
	let videoDevices: MediaDeviceInfo[] = [];
	let selectedDeviceId = '';
	let torchSupported = false;
	let torchEnabled = false;

	let barcodeDetector: any = null;
	let barcodeDetectorChecked = false;
	let lastScanAttemptMs = 0;
	let frameCounter = 0;
	let decodeBusy = false;
	/** Consecutive frames whose decode threw. A run of them means the scanner is stuck. */
	let decodeFailures = 0;
	const MAX_DECODE_FAILURES = 25; // ≈1s at the 40ms decode throttle

	let prevOpen = false;
	$: if (open !== prevOpen) {
		prevOpen = open;
		if (open) {
			void handleOpen();
		} else {
			stopCamera();
			resetState();
		}
	}

	async function handleOpen() {
		resetState();
		if (!browser) return;
		await tick();
		if (open && phase === 'scan' && scanMode === 'camera') {
			void startCamera();
		}
	}

	async function ensureBarcodeDetector() {
		if (barcodeDetectorChecked || !browser) return;
		barcodeDetectorChecked = true;
		try {
			const Detector = (window as any).BarcodeDetector;
			if (!Detector) return;
			if (typeof Detector.getSupportedFormats === 'function') {
				const formats: string[] = await Detector.getSupportedFormats();
				if (Array.isArray(formats) && !formats.includes('qr_code')) return;
			}
			barcodeDetector = new Detector({ formats: ['qr_code'] });
		} catch (err) {
			// Optional fast path only; jsQR still decodes every frame without it.
			barcodeDetector = null;
			reportNonFatal('check-in:barcode-detector', err);
		}
	}

	function mapCameraError(err: any): { title: string; detail: string } {
		const name = String(err?.name || '');
		const msg = String(err?.message || '');

		if (browser && !window.isSecureContext) {
			return {
				title: 'HTTPS Connection Required',
				detail: 'Mobile browsers only allow camera access on HTTPS (or localhost). You can still check in attendees below with their passcode.'
			};
		}
		if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
			return {
				title: 'Camera Permission Blocked',
				detail: 'Allow camera access in your browser address bar or site settings, then tap Retry Camera.'
			};
		}
		if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
			return {
				title: 'No Compatible Camera Found',
				detail: 'No camera was detected on this device or the selected lens is unavailable.'
			};
		}
		if (name === 'NotReadableError' || name === 'TrackStartError') {
			return {
				title: 'Camera Busy',
				detail: 'Another app or browser tab is currently using the camera. Close it and tap Retry Camera.'
			};
		}
		return {
			title: 'Unable to Start Camera',
			detail: msg || 'Please grant camera permission or switch to manual passcode check-in.'
		};
	}

	async function acquireStream(): Promise<MediaStream> {
		const attempts: MediaStreamConstraints[] = selectedDeviceId
			? [
					{
						audio: false,
						video: {
							deviceId: { exact: selectedDeviceId },
							width: { ideal: 1280 },
							height: { ideal: 720 }
						}
					},
					{ audio: false, video: { deviceId: { exact: selectedDeviceId } } },
					{ audio: false, video: true }
				]
			: [
					{
						audio: false,
						video: {
							facingMode: { ideal: facingMode },
							width: { ideal: 1280 },
							height: { ideal: 720 }
						}
					},
					{ audio: false, video: { facingMode } },
					{ audio: false, video: true }
				];

		let lastError: any;
		for (const constraints of attempts) {
			try {
				return await navigator.mediaDevices.getUserMedia(constraints);
			} catch (err: any) {
				lastError = err;
				// If user explicitly denied permission, don't retry lower constraints.
				if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
					throw err;
				}
			}
		}
		throw lastError || new Error('Camera unavailable');
	}

	async function startCamera() {
		if (!browser || !open || phase !== 'scan' || scanMode !== 'camera') return;
		stopCamera();

		const token = ++sessionToken;
		cameraState = 'starting';
		cameraErrorTitle = '';
		cameraErrorDetail = '';
		torchEnabled = false;
		torchSupported = false;

		if (!window.isSecureContext) {
			cameraState = 'error';
			const mapped = mapCameraError({ name: 'SecurityError' });
			cameraErrorTitle = mapped.title;
			cameraErrorDetail = mapped.detail;
			return;
		}

		if (!navigator.mediaDevices?.getUserMedia) {
			cameraState = 'error';
			cameraErrorTitle = 'Camera API Unavailable';
			cameraErrorDetail = 'This browser does not support camera capture. Use the passcode tab instead.';
			return;
		}

		try {
			await ensureBarcodeDetector();
			const stream = await acquireStream();

			// If modal closed or user switched away while awaiting permission, release immediately.
			if (token !== sessionToken || !open || phase !== 'scan' || scanMode !== 'camera') {
				stream.getTracks().forEach((t) => t.stop());
				return;
			}

			mediaStream = stream;
			await tick();

			// Closed or switched to passcode while mounting: stopCamera already cleaned up.
			if (token !== sessionToken) return;
			if (!videoEl) {
				// P1-10 — this used to end in a silent, blank black viewfinder.
				failScanner(
					'Camera View Unavailable',
					'The scanner could not attach to the camera. Tap Retry Camera, or check the guest in with their passcode.'
				);
				return;
			}

			videoEl.srcObject = stream;
			videoEl.setAttribute('playsinline', 'true');
			await videoEl.play();

			if (token !== sessionToken || !open) {
				stopCamera();
				return;
			}

			// Inspect camera capabilities (continuous autofocus + torch)
			const videoTrack = stream.getVideoTracks()[0];
			if (videoTrack) {
				// A camera that drops mid-session (unplugged, taken by another app,
				// permission revoked) used to leave a frozen "Ready to scan" frame.
				// `stop()` from our own cleanup does not fire `ended`.
				videoTrack.addEventListener('ended', () => {
					if (token !== sessionToken) return;
					failScanner(
						'Camera Disconnected',
						'The camera stopped sending video. Tap Retry Camera, or check the guest in with their passcode.'
					);
				});
				const settings = videoTrack.getSettings?.();
				if (settings?.deviceId && !selectedDeviceId) {
					selectedDeviceId = settings.deviceId;
				}
				const caps = (videoTrack.getCapabilities?.() ?? {}) as any;
				torchSupported = Boolean(caps?.torch);
				if (Array.isArray(caps?.focusMode) && caps.focusMode.includes('continuous')) {
					// Autofocus is a hint; scanning works (more slowly) without it.
					void videoTrack
						.applyConstraints({ advanced: [{ focusMode: 'continuous' } as any] })
						.catch((err) => reportNonFatal('check-in:autofocus', err));
				}
			}

			// Discover cameras after permission grant (labels & deviceIds are populated now)
			try {
				const devices = await navigator.mediaDevices.enumerateDevices();
				videoDevices = devices.filter((d) => d.kind === 'videoinput');
			} catch (err) {
				// "Flip" falls back to toggling facingMode without the device list.
				videoDevices = [];
				reportNonFatal('check-in:enumerate-cameras', err);
			}

			cameraState = 'active';
			startScanLoop(token);
		} catch (err: any) {
			if (token !== sessionToken) return;
			stopCamera();
			cameraState = 'error';
			const mapped = mapCameraError(err);
			cameraErrorTitle = mapped.title;
			cameraErrorDetail = mapped.detail;
		}
	}

	function stopCamera() {
		sessionToken++;
		if (rafId !== null) {
			cancelAnimationFrame(rafId);
			rafId = null;
		}
		decodeBusy = false;
		if (mediaStream) {
			for (const track of mediaStream.getTracks()) {
				try {
					track.stop();
				} catch {
					// stop() on an already-ended track has nothing left to release.
				}
			}
			mediaStream = null;
		}
		if (videoEl) {
			try {
				videoEl.pause();
				videoEl.srcObject = null;
			} catch {
				// Detaching a stream from a video that is being torn down; nothing to recover.
			}
		}
		torchEnabled = false;
		torchSupported = false;
		if (cameraState !== 'error') {
			cameraState = 'idle';
		}
	}

	/** Release the camera and show the viewfinder's error panel (Retry Camera / passcode). */
	function failScanner(title: string, detail: string) {
		stopCamera();
		cameraState = 'error';
		cameraErrorTitle = title;
		cameraErrorDetail = detail;
	}

	function startScanLoop(token: number) {
		if (rafId !== null) cancelAnimationFrame(rafId);
		lastScanAttemptMs = 0;
		frameCounter = 0;
		decodeFailures = 0;

		const tickFrame = async (now: number) => {
			if (
				token !== sessionToken ||
				!open ||
				phase !== 'scan' ||
				scanMode !== 'camera' ||
				cameraState !== 'active'
			) {
				return;
			}

			// Throttle decode calls to ~25 scans/sec (40ms interval) for fast detection
			// without starving mobile UI responsiveness.
			if (!decodeBusy && !verifying && videoEl && videoEl.readyState >= 2 && now - lastScanAttemptMs >= 40) {
				lastScanAttemptMs = now;
				decodeBusy = true;
				try {
					const detected = await detectQrFromVideo();
					decodeFailures = 0;
					if (detected && token === sessionToken && phase === 'scan') {
						decodeBusy = false;
						void handleQrDetected(detected);
						return;
					}
				} catch (err) {
					// P1-10 — a throw here used to end the loop silently: the camera
					// stayed on and "Ready to scan" stayed up, but no code ever read.
					decodeFailures++;
					reportNonFatal('check-in:qr-decode', err);
					if (decodeFailures >= MAX_DECODE_FAILURES && token === sessionToken) {
						failScanner(
							'Scanner Stopped Reading Codes',
							'The camera is on, but codes could not be read. Tap Retry Camera, or check the guest in with their passcode.'
						);
						return;
					}
				} finally {
					decodeBusy = false;
				}
			}

			if (token === sessionToken && open && phase === 'scan' && scanMode === 'camera') {
				rafId = requestAnimationFrame(tickFrame);
			}
		};

		rafId = requestAnimationFrame(tickFrame);
	}

	async function detectQrFromVideo(): Promise<string | null> {
		if (!videoEl || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return null;
		frameCounter++;

		// Fast path 1: Hardware-accelerated BarcodeDetector (<15ms per frame)
		if (barcodeDetector) {
			let detectorFailed = false;
			try {
				const codes = await barcodeDetector.detect(videoEl);
				const val = codes?.[0]?.rawValue?.trim();
				if (val) return val;
			} catch (err) {
				// Fall through to canvas + jsQR on THIS frame. Previously a failing
				// detector also skipped jsQR on 5 frames out of 6.
				detectorFailed = true;
				reportNonFatal('check-in:barcode-detect', err);
			}
			// Run jsQR periodically even when BarcodeDetector exists so inverted
			// (white-on-dark) QR codes still decode reliably.
			if (!detectorFailed && frameCounter % 6 !== 0) return null;
		}

		// Fast path 2: Downscaled central/full canvas frame + jsQR
		if (!canvasEl) return null;
		const ctx = canvasEl.getContext('2d', { willReadFrequently: true });
		// Thrown, not `return null`: without a 2D context jsQR can never read a
		// code, and the scan loop turns repeated throws into a visible error.
		if (!ctx) throw new Error('Canvas 2D context unavailable');

		const vw = videoEl.videoWidth;
		const vh = videoEl.videoHeight;
		const maxDim = 640;
		const scale = vw > maxDim || vh > maxDim ? Math.min(maxDim / vw, maxDim / vh) : 1;
		const tw = Math.max(160, Math.round(vw * scale));
		const th = Math.max(160, Math.round(vh * scale));

		if (canvasEl.width !== tw || canvasEl.height !== th) {
			canvasEl.width = tw;
			canvasEl.height = th;
		}

		ctx.drawImage(videoEl, 0, 0, tw, th);
		const imgData = ctx.getImageData(0, 0, tw, th);
		const qr = jsQR(imgData.data, tw, th, { inversionAttempts: 'attemptBoth' });
		const raw = qr?.data?.trim();
		return raw || null;
	}

	function playScanChime() {
		if (!browser) return;
		try {
			navigator.vibrate?.(60);
		} catch {
			// Haptics are a nicety; devices without them throw and the scan carries on.
		}
		try {
			const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
			if (!AudioCtx) return;
			const ctx = new AudioCtx();
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			osc.frequency.setValueAtTime(880, ctx.currentTime);
			osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.045);
			gain.gain.setValueAtTime(0.08, ctx.currentTime);
			gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start();
			osc.stop(ctx.currentTime + 0.15);
			setTimeout(
				() => void ctx.close().catch((err) => reportNonFatal('check-in:chime-close', err)),
				220
			);
		} catch {
			// Autoplay policy can block audio; the chime is optional feedback.
		}
	}

	async function switchCamera() {
		if (videoDevices.length > 1) {
			const idx = videoDevices.findIndex((d) => d.deviceId === selectedDeviceId);
			const next = videoDevices[(idx + 1) % videoDevices.length];
			selectedDeviceId = next.deviceId;
		} else {
			selectedDeviceId = '';
			facingMode = facingMode === 'environment' ? 'user' : 'environment';
		}
		await startCamera();
	}

	async function toggleTorch() {
		if (!mediaStream || !torchSupported) return;
		const track = mediaStream.getVideoTracks()[0];
		if (!track) return;
		const next = !torchEnabled;
		try {
			await track.applyConstraints({ advanced: [{ torch: next } as any] });
			torchEnabled = next;
		} catch (err) {
			// The lens advertised a torch it cannot drive: hide the dead control.
			torchEnabled = false;
			torchSupported = false;
			reportNonFatal('check-in:torch', err);
			toast.warning("The flashlight isn't available on this camera.");
		}
	}

	async function switchScanMode(mode: 'camera' | 'passcode') {
		if (scanMode === mode) return;
		scanMode = mode;
		if (mode === 'camera') {
			await tick();
			void startCamera();
		} else {
			stopCamera();
		}
	}

	async function handleQrDetected(rawValue: string) {
		if (verifying || phase !== 'scan') return;
		verifying = true;
		errorMessage = '';
		playScanChime();

		// Stop camera immediately to prevent duplicate scans and save battery
		stopCamera();

		try {
			/**
			 * H-29 — the QR's raw value is passed through **untouched**.
			 */
			const token = String(rawValue ?? '').trim();
			if (!token) {
				throw new Error('The scanned code was empty.');
			}

			const result = await verifyCheckinQr(eventId, token);
			verifiedData = result;
			verifiedQrToken = token;
			verifiedPasscode = '';
			phase = 'preview';
		} catch (e: any) {
			errorMessage = e?.message || 'QR verification failed';
			phase = 'error';
		} finally {
			verifying = false;
		}
	}

	function resetState() {
		phase = 'scan';
		scanMode = 'camera';
		passcode = '';
		verifiedData = null;
		verifiedPasscode = '';
		verifiedQrToken = '';
		errorMessage = '';
		verifying = false;
		checkingIn = false;
		cameraErrorTitle = '';
		cameraErrorDetail = '';
	}

	async function handleVerifyPasscode() {
		if (!passcode.trim() || verifying) return;
		verifying = true;
		errorMessage = '';
		try {
			const code = passcode.trim();
			const result = await verifyCheckinPasscode(eventId, code);
			verifiedData = result;
			verifiedPasscode = code;
			verifiedQrToken = '';
			phase = 'preview';
			stopCamera();
		} catch (e: any) {
			errorMessage = e?.message || 'Verification failed';
			phase = 'error';
		} finally {
			verifying = false;
		}
	}

	async function handleConfirmCheckin() {
		if (checkingIn) return;
		checkingIn = true;
		errorMessage = '';
		try {
			if (verifiedPasscode) {
				await checkinByPasscode(eventId, verifiedPasscode);
			} else if (verifiedQrToken) {
				await checkinByQrCode(eventId, verifiedQrToken);
			} else {
				// Never report "Check-in Successful" without a check-in request.
				throw new Error('This ticket needs to be scanned or entered again before check-in.');
			}
			phase = 'success';
			dispatch('checkedIn');
			void trackUserAction('attendee_checked_in', { delayMs: 2500 });
		} catch (e: any) {
			errorMessage = e?.message || 'Check-in failed';
			phase = 'error';
		} finally {
			checkingIn = false;
		}
	}

	function handleClose() {
		stopCamera();
		open = false;
		resetState();
	}

	async function handleScanNext() {
		stopCamera();
		resetState();
		scanMode = 'camera';
		phase = 'scan';
		await tick();
		void startCamera();
	}

	async function handleRetry() {
		stopCamera();
		resetState();
		await tick();
		if (scanMode === 'camera') {
			void startCamera();
		}
	}

	function handleVisibilityChange() {
		if (!browser || !open || phase !== 'scan' || scanMode !== 'camera') return;
		if (document.hidden) {
			stopCamera();
		} else {
			void startCamera();
		}
	}

	$: attendeeName = verifiedData
		? `${verifiedData.attendee_details?.firstName || ''} ${verifiedData.attendee_details?.lastName || ''}`.trim() || 'Attendee'
		: '';
	$: attendeeEmail = verifiedData?.attendee_details?.email || '';
	$: attendeeStatus = verifiedData?.attendee_status || '';
	$: ticketTypeName = verifiedData?.ticketTypeName || '';
	$: ticketPrice = verifiedData?.ticketPrice ?? 0;
	$: ticketCurrency = verifiedData?.ticketCurrency ?? 'NGN';
	$: isFree = verifiedData?.isFree ?? true;
	$: formattedPrice =
		isFree || ticketPrice === 0
			? 'Free'
			: new Intl.NumberFormat('en-NG', {
					style: 'currency',
					currency: ticketCurrency,
					minimumFractionDigits: 0
				}).format(ticketPrice);
	$: registeredAt = verifiedData?.registered_at
		? new Date(verifiedData.registered_at).toLocaleDateString('en-US', {
				month: 'short',
				day: 'numeric'
			}) +
			', ' +
			new Date(verifiedData.registered_at).toLocaleTimeString('en-US', {
				hour: 'numeric',
				minute: '2-digit'
			})
		: '';
	$: checkedInAt = verifiedData?.checked_in_at
		? new Date(verifiedData.checked_in_at).toLocaleDateString('en-US', {
				month: 'short',
				day: 'numeric'
			}) +
			', ' +
			new Date(verifiedData.checked_in_at).toLocaleTimeString('en-US', {
				hour: 'numeric',
				minute: '2-digit'
			})
		: '–';
	$: isAlreadyCheckedIn = attendeeStatus === 'CHECKED_IN';

	onDestroy(() => {
		stopCamera();
	});
</script>

<svelte:document on:visibilitychange={handleVisibilityChange} />

{#if open}
	<!--
		`handleClose` stops the camera, so Escape and the backdrop release it the
		same way the close button does. Focus starts on the dialog itself rather
		than a button: a USB/Bluetooth scanner types the code plus Enter, which
		must not land on "Close".
	-->
	<div
		use:modal={{ onClose: handleClose, closeOnEscape: !checkingIn, disabled: checkingIn, initialFocus: false }}
		class="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="scan-attendee-title"
	>
		<button
			type="button"
			data-modal-backdrop
			tabindex="-1"
			aria-label="Close scanner"
			class="fixed inset-0 cursor-default"
			disabled={checkingIn}
			on:click={handleClose}
		></button>
		<div
			class="animate-fadeIn relative z-10 flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-[#FDFCFB] shadow-2xl sm:rounded-2xl"
		>
			<!-- Sticky Sheet Header -->
			<div class="relative flex items-center justify-between border-b border-gray-100 px-5 pt-4 pb-3.5 sm:px-6">
				<div class="flex items-center gap-3">
					<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3F4E1] text-[#3CBD2C]">
						<Icon icon="solar:qr-code-bold-duotone" class="h-5 w-5" />
					</div>
					<div>
						<h2 id="scan-attendee-title" class="text-base font-bold text-[#17161E] sm:text-lg">Check-in Attendee</h2>
						<p class="text-xs text-gray-500">
							{#if phase === 'scan'}
								Scan ticket QR or enter guest passcode
							{:else if phase === 'preview'}
								Verify ticket details before check-in
							{:else if phase === 'success'}
								Attendee checked in cleanly
							{:else}
								Verification issue
							{/if}
						</p>
					</div>
				</div>
				<button
					type="button"
					aria-label="Close scanner"
					class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#EBECED] text-gray-700 transition hover:bg-gray-200 disabled:opacity-50"
					disabled={checkingIn}
					on:click={handleClose}
				>
					<Icon icon="mdi:close" class="text-lg" />
				</button>
			</div>

			<div class="custom-scrollbar flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
				{#if phase === 'scan'}
					<!-- Segmented Mode Switcher -->
					<div class="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-[#EFEFEF] p-1">
						<button
							type="button"
							on:click={() => switchScanMode('camera')}
							class="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition sm:text-sm {scanMode === 'camera'
								? 'bg-white text-[#17161E] shadow-xs'
								: 'text-gray-600 hover:text-gray-900'}"
						>
							<Icon icon="solar:camera-bold-duotone" class="h-4 w-4" />
							Camera Scan
						</button>
						<button
							type="button"
							on:click={() => switchScanMode('passcode')}
							class="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition sm:text-sm {scanMode === 'passcode'
								? 'bg-white text-[#17161E] shadow-xs'
								: 'text-gray-600 hover:text-gray-900'}"
						>
							<Icon icon="solar:key-square-bold-duotone" class="h-4 w-4" />
							Enter Passcode
						</button>
					</div>

					{#if scanMode === 'camera'}
						<!-- Live Camera Viewfinder -->
						<div class="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#111217] sm:aspect-[16/11]">
							<video
								bind:this={videoEl}
								playsinline
								muted
								autoplay
								class="h-full w-full object-cover {cameraState === 'active' ? 'opacity-100' : 'opacity-0'} transition-opacity duration-200"
							></video>
							<canvas bind:this={canvasEl} class="hidden"></canvas>

							{#if cameraState === 'starting'}
								<div class="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#111217] px-4 text-center text-white">
									<Icon icon="mdi:loading" class="h-8 w-8 animate-spin text-[#3CBD2C]" />
									<p class="text-sm font-medium">Opening camera…</p>
									<p class="text-xs text-gray-400">Accept the browser camera prompt if asked</p>
								</div>
							{:else if cameraState === 'error'}
								<div class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#15171E] px-5 text-center text-white">
									<div class="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/15 text-rose-400">
										<Icon icon="solar:camera-minimalistic-bold-duotone" class="h-6 w-6" />
									</div>
									<div>
										<p class="text-sm font-semibold">{cameraErrorTitle}</p>
										<p class="mt-1 max-w-xs text-xs leading-relaxed text-gray-300">{cameraErrorDetail}</p>
									</div>
									<div class="mt-1 flex flex-wrap items-center justify-center gap-2">
										<button
											type="button"
											on:click={() => void startCamera()}
											class="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#17161E] transition hover:bg-gray-100"
										>
											<Icon icon="solar:refresh-linear" class="h-4 w-4" />
											Retry Camera
										</button>
										<button
											type="button"
											on:click={() => switchScanMode('passcode')}
											class="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
										>
											Enter Passcode
										</button>
									</div>
								</div>
							{:else if cameraState === 'active'}
								<!-- Targeting frame overlay -->
								<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
									<div class="relative h-52 w-52 sm:h-56 sm:w-56">
										<span class="absolute top-0 left-0 h-7 w-7 rounded-tl-xl border-t-[3px] border-l-[3px] border-[#3CBD2C]"></span>
										<span class="absolute top-0 right-0 h-7 w-7 rounded-tr-xl border-t-[3px] border-r-[3px] border-[#3CBD2C]"></span>
										<span class="absolute bottom-0 left-0 h-7 w-7 rounded-bl-xl border-b-[3px] border-l-[3px] border-[#3CBD2C]"></span>
										<span class="absolute bottom-0 right-0 h-7 w-7 rounded-br-xl border-r-[3px] border-b-[3px] border-[#3CBD2C]"></span>
										<div class="scan-line absolute right-2 left-2 h-0.5 rounded-full bg-gradient-to-r from-transparent via-[#3CBD2C] to-transparent shadow-[0_0_10px_#3CBD2C]"></div>
									</div>
								</div>

								<!-- Top status & quick controls -->
								<div class="absolute top-3 right-3 left-3 flex items-center justify-between gap-2">
									<span class="inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
										<span class="h-2 w-2 animate-pulse rounded-full bg-[#3CBD2C]"></span>
										Ready to scan
									</span>
									<div class="flex items-center gap-1.5">
										{#if torchSupported}
											<button
												type="button"
												on:click={toggleTorch}
												aria-label={torchEnabled ? 'Turn flashlight off' : 'Turn flashlight on'}
												class="flex h-9 w-9 items-center justify-center rounded-full backdrop-blur-md transition {torchEnabled
													? 'bg-[#3CBD2C] text-white'
													: 'bg-black/55 text-white hover:bg-black/75'}"
											>
												<Icon icon="solar:flashlight-bold" class="h-4.5 w-4.5" />
											</button>
										{/if}
										{#if videoDevices.length > 1 || facingMode}
											<button
												type="button"
												on:click={switchCamera}
												aria-label="Switch camera"
												class="flex h-9 items-center gap-1 rounded-full bg-black/55 px-3 text-xs font-medium text-white backdrop-blur-md transition hover:bg-black/75"
											>
												<Icon icon="solar:camera-rotate-bold" class="h-4 w-4" />
												<span class="hidden sm:inline">Flip</span>
											</button>
										{/if}
									</div>
								</div>
							{/if}

							{#if verifying}
								<div class="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-black/65 backdrop-blur-[2px]">
									<Icon icon="mdi:loading" class="h-8 w-8 animate-spin text-white" />
									<p class="text-sm font-medium text-white">Verifying ticket…</p>
								</div>
							{/if}
						</div>

						<p class="mt-2.5 text-center text-xs text-gray-500">
							Hold the attendee's QR ticket inside the frame — detection is automatic.
						</p>
					{/if}

					<!-- Quick Passcode Entry (always visible in passcode tab, compact fallback in camera tab) -->
					<div class="mt-4 rounded-xl border border-gray-200/80 bg-white p-3.5">
						<label for="passcode-input" class="mb-1.5 block text-xs font-semibold text-gray-700">
							{scanMode === 'passcode' ? 'Enter Attendee Check-In Passcode' : 'Or enter passcode manually'}
						</label>
						<div class="flex gap-2">
							<input
								id="passcode-input"
								type="text"
								bind:value={passcode}
								placeholder="e.g. RW-4821"
								on:keydown={(e) => e.key === 'Enter' && handleVerifyPasscode()}
								class="min-w-0 flex-1 rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-[#17161E] placeholder-gray-400 focus:border-[#17161E] focus:ring-1 focus:ring-[#17161E] focus:outline-none"
							/>
							<button
								type="button"
								on:click={handleVerifyPasscode}
								disabled={!passcode.trim() || verifying}
								class="shrink-0 rounded-xl bg-[#17161E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:bg-gray-300"
							>
								{verifying ? 'Checking…' : 'Verify'}
							</button>
						</div>
					</div>

				{:else if phase === 'preview'}
					<!-- Attendee Details Preview -->
					<div class="rounded-2xl border border-[#3CBD2C]/20 bg-[#F6FBF5] p-4 sm:p-5">
						<div class="flex flex-wrap items-center justify-between gap-3">
							<div class="flex min-w-0 items-center gap-3">
								<div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-lg font-bold text-[#17161E] shadow-xs ring-1 ring-black/5">
									{(attendeeName[0] || 'A').toUpperCase()}
								</div>
								<div class="min-w-0">
									<p class="truncate text-base font-bold text-gray-900">{attendeeName}</p>
									<p class="truncate text-xs text-gray-500 sm:text-sm">{attendeeEmail}</p>
								</div>
							</div>
							<span
								class="shrink-0 rounded-full border px-3 py-1 text-xs font-semibold {isAlreadyCheckedIn
									? 'border-blue-200 bg-blue-50 text-blue-600'
									: 'border-green-200 bg-green-50 text-green-700'}"
							>
								{isAlreadyCheckedIn ? 'Already Checked In' : 'Valid Ticket ✓'}
							</span>
						</div>

						<div class="mt-4 grid grid-cols-2 gap-3 border-t border-gray-200/80 pt-4 sm:grid-cols-3">
							<div>
								<p class="text-[11px] font-medium text-gray-400">Registration Time</p>
								<p class="mt-0.5 text-xs font-semibold text-gray-900 sm:text-sm">{registeredAt || '–'}</p>
							</div>
							<div>
								<p class="text-[11px] font-medium text-gray-400">Amount Paid</p>
								<p class="mt-0.5 text-xs font-semibold text-gray-900 sm:text-sm">{formattedPrice}</p>
							</div>
							<div class="col-span-2 sm:col-span-1">
								<p class="text-[11px] font-medium text-gray-400">Checked-in Time</p>
								<p class="mt-0.5 text-xs font-semibold text-gray-900 sm:text-sm">{checkedInAt}</p>
							</div>
						</div>

						{#if ticketTypeName}
							<div class="mt-3.5 border-t border-gray-200/80 pt-3.5">
								<p class="text-[11px] font-medium text-gray-400">Ticket Type</p>
								<p class="mt-0.5 text-sm font-semibold text-gray-900">{ticketTypeName}</p>
							</div>
						{/if}
					</div>

					<div class="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center">
						<button
							type="button"
							on:click={handleScanNext}
							class="w-full rounded-xl bg-[#EBECED] px-4 py-3 text-sm font-semibold text-gray-700 transition hover:bg-gray-200 sm:flex-1"
						>
							Scan Another
						</button>
						{#if isAlreadyCheckedIn}
							<button
								type="button"
								disabled
								class="w-full cursor-not-allowed rounded-xl bg-gray-300 px-4 py-3 text-sm font-semibold text-gray-500 sm:flex-1"
							>
								Already Checked In
							</button>
						{:else}
							<button
								type="button"
								on:click={handleConfirmCheckin}
								disabled={checkingIn}
								class="w-full rounded-xl bg-[#3CBD2C] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#34a826] disabled:opacity-60 sm:flex-1"
							>
								{checkingIn ? 'Checking In…' : 'Confirm Check In'}
							</button>
						{/if}
					</div>

				{:else if phase === 'success'}
					<div class="rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-5">
						<div class="flex flex-col items-center gap-2.5 py-3 text-center">
							<div class="flex h-14 w-14 items-center justify-center rounded-full bg-[#E3F4E1]">
								<Icon icon="solar:check-circle-bold" class="h-8 w-8 text-[#3CBD2C]" />
							</div>
							<h3 class="text-lg font-bold text-gray-900">Check-in Successful</h3>
							<p class="text-sm text-gray-500">{attendeeName} has been checked in.</p>
						</div>
						<div class="mt-2 space-y-2.5 border-t border-gray-100 pt-3">
							<div class="flex items-center justify-between gap-3">
								<span class="text-xs text-gray-500 sm:text-sm">Name</span>
								<span class="truncate text-xs font-semibold text-gray-900 sm:text-sm">{attendeeName}</span>
							</div>
							<div class="flex items-center justify-between gap-3">
								<span class="text-xs text-gray-500 sm:text-sm">Email</span>
								<span class="truncate text-xs font-semibold text-gray-900 sm:text-sm">{attendeeEmail}</span>
							</div>
							<div class="flex items-center justify-between gap-3">
								<span class="text-xs text-gray-500 sm:text-sm">Status</span>
								<span class="rounded-full bg-[#E3F4E1] px-2.5 py-0.5 text-xs font-semibold text-[#3CBD2C]">Checked-In</span>
							</div>
						</div>
					</div>
					<div class="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row">
						<button
							type="button"
							on:click={handleClose}
							class="w-full rounded-xl bg-[#EBECED] px-4 py-3 text-sm font-semibold text-gray-700 transition hover:bg-gray-200 sm:flex-1"
						>
							Done
						</button>
						<button
							type="button"
							on:click={handleScanNext}
							class="flex w-full items-center justify-center gap-2 rounded-xl bg-[#3CBD2C] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#34a826] sm:flex-1"
						>
							<Icon icon="solar:qr-code-bold-duotone" class="h-4.5 w-4.5" />
							Scan Next Attendee
						</button>
					</div>

				{:else if phase === 'error'}
					<div class="rounded-2xl border border-rose-200/80 bg-rose-50/50 p-5">
						<div class="flex flex-col items-center gap-2.5 py-2 text-center">
							<div class="flex h-14 w-14 items-center justify-center rounded-full bg-[#FEF3F2]">
								<Icon icon="solar:close-circle-bold" class="h-8 w-8 text-[#D92D20]" />
							</div>
							<h3 class="text-lg font-bold text-gray-900">Check-in Failed</h3>
							<p class="max-w-sm text-sm text-gray-600">{errorMessage}</p>
						</div>
					</div>
					<div class="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row">
						<button
							type="button"
							on:click={handleClose}
							class="w-full rounded-xl bg-[#EBECED] px-4 py-3 text-sm font-semibold text-gray-700 sm:flex-1"
						>
							Close
						</button>
						<button
							type="button"
							on:click={handleRetry}
							class="w-full rounded-xl bg-[#17161E] px-4 py-3 text-sm font-semibold text-white sm:flex-1"
						>
							Try Again
						</button>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.animate-fadeIn {
		animation: fadeSlide 0.16s ease-out;
	}
	@keyframes fadeSlide {
		from {
			opacity: 0;
			transform: translateY(10px) scale(0.98);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	.scan-line {
		animation: scanSweep 1.8s ease-in-out infinite;
	}
	@keyframes scanSweep {
		0%,
		100% {
			top: 12%;
		}
		50% {
			top: 86%;
		}
	}
</style>
