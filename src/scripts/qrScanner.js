import jsQR from 'jsqr';

/**
 * Camera-based QR scanner controller.
 * Manages a single MediaStream instance, rear-camera preference,
 * torch/flashlight control, jsQR frame decoding, and full track cleanup.
 */
export class QrScannerController {
  constructor({ videoEl, onDetect, onError, onReady, onTorchSupport }) {
    this.videoEl = videoEl;
    this.onDetect = onDetect;
    this.onError = onError;
    this.onReady = onReady;
    this.onTorchSupport = onTorchSupport;

    this.stream = null;
    this.rafId = null;
    this.isStarting = false;
    this.isPaused = false;
    this.torchEnabled = false;
    this.sessionToken = 0;
    this.lastPayload = null;
    this.lastPayloadAt = 0;

    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  isRunning() {
    return Boolean(this.stream) || this.isStarting;
  }

  pause() {
    this.isPaused = true;
  }

  resume() {
    this.isPaused = false;
  }

  async start() {
    if (this.isStarting) return;
    if (this.stream) {
      this.stop();
    }

    if (!window.isSecureContext) {
      this.onError?.('Camera access requires HTTPS. Please open this app over a secure HTTPS connection.');
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      this.onError?.('Camera API is not supported in this browser. Please use Chrome, Edge, or Safari.');
      return;
    }

    this.isStarting = true;
    this.isPaused = false;
    this.torchEnabled = false;
    const token = ++this.sessionToken;

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          },
          audio: false
        });
      } catch (err) {
        if (err && err.name === 'OverconstrainedError') {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw err;
        }
      }

      // If stop() or a new start() occurred while awaiting permission, release immediately.
      if (token !== this.sessionToken) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      this.stream = stream;
      this.videoEl.srcObject = stream;
      this.videoEl.setAttribute('playsinline', '');
      this.videoEl.muted = true;

      await this.videoEl.play();

      if (token !== this.sessionToken) {
        this.stop();
        return;
      }

      const [videoTrack] = stream.getVideoTracks();
      const capabilities = videoTrack && typeof videoTrack.getCapabilities === 'function'
        ? videoTrack.getCapabilities()
        : {};
      this.onTorchSupport?.(Boolean(capabilities && capabilities.torch));
      this.onReady?.();
      this.scheduleScan();
    } catch (err) {
      this.stop();
      this.onError?.(this.formatCameraError(err));
    } finally {
      if (token === this.sessionToken) {
        this.isStarting = false;
      }
    }
  }

  stop() {
    this.sessionToken += 1;
    this.isStarting = false;
    this.isPaused = false;
    this.torchEnabled = false;
    this.lastPayload = null;
    this.lastPayloadAt = 0;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors.
        }
      });
      this.stream = null;
    }

    if (this.videoEl) {
      try {
        this.videoEl.pause();
      } catch {
        // Ignore pause errors.
      }
      this.videoEl.srcObject = null;
    }

    this.onTorchSupport?.(false);
  }

  async toggleTorch() {
    if (!this.stream) return false;
    const [videoTrack] = this.stream.getVideoTracks();
    if (!videoTrack || typeof videoTrack.applyConstraints !== 'function') {
      return false;
    }

    const nextState = !this.torchEnabled;
    try {
      await videoTrack.applyConstraints({
        advanced: [{ torch: nextState }]
      });
      this.torchEnabled = nextState;
      return this.torchEnabled;
    } catch {
      return this.torchEnabled;
    }
  }

  scheduleScan() {
    if (!this.stream) return;
    this.rafId = requestAnimationFrame(() => this.scanFrame());
  }

  scanFrame() {
    if (!this.stream) return;

    if (!this.isPaused && this.videoEl.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
      const width = this.videoEl.videoWidth;
      const height = this.videoEl.videoHeight;

      if (width > 0 && height > 0 && this.ctx) {
        if (this.canvas.width !== width || this.canvas.height !== height) {
          this.canvas.width = width;
          this.canvas.height = height;
        }
        this.ctx.drawImage(this.videoEl, 0, 0, width, height);
        const imageData = this.ctx.getImageData(0, 0, width, height);
        const decoded = jsQR(imageData.data, width, height, {
          inversionAttempts: 'dontInvert'
        });

        if (decoded && decoded.data) {
          const now = Date.now();
          const isSameRecent = decoded.data === this.lastPayload && now - this.lastPayloadAt < 2500;
          if (!isSameRecent) {
            this.lastPayload = decoded.data;
            this.lastPayloadAt = now;
            this.onDetect?.(decoded.data);
          }
        }
      }
    }

    this.scheduleScan();
  }

  formatCameraError(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Camera permission was denied. Please allow camera access in your browser settings and tap Retry.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'No camera was found on this device.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Camera is currently in use by another application. Close it and tap Retry.';
    }
    if (name === 'SecurityError') {
      return 'Camera access is blocked on insecure origins. Use HTTPS.';
    }
    return 'Unable to access camera. Please check browser permissions and try again.';
  }
}
