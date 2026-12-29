import jsQR from 'jsqr';

let activeStream = null;
let rafId = null;
let activeSessionId = 0;

const scanCanvas = document.createElement('canvas');
const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });

function stopStreamTracks(stream) {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // Ignore track stop errors.
    }
  });
}

function getCameraErrorMessage(error) {
  if (!window.isSecureContext) {
    return 'Camera access requires HTTPS.';
  }
  if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
    return 'Camera permission denied. Please allow camera access to scan the QR code.';
  }
  if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') {
    return 'No camera found on this device.';
  }
  if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') {
    return 'Camera is currently in use by another application.';
  }
  return 'Unable to start camera. Please check permissions and try again.';
}

function decodeSquareRegion(videoEl, boxEl) {
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  if (!vw || !vh || !scanCtx) return null;

  const videoRect = videoEl.getBoundingClientRect();
  const boxRect = boxEl.getBoundingClientRect();
  if (!videoRect.width || !videoRect.height || !boxRect.width || !boxRect.height) {
    return null;
  }

  // Map the centered green box onto the object-fit: cover video frame.
  const scale = Math.max(videoRect.width / vw, videoRect.height / vh);
  const displayedWidth = vw * scale;
  const displayedHeight = vh * scale;
  const offsetX = (videoRect.width - displayedWidth) / 2;
  const offsetY = (videoRect.height - displayedHeight) / 2;

  const relX = boxRect.left - videoRect.left;
  const relY = boxRect.top - videoRect.top;

  const sx = Math.max(0, (relX - offsetX) / scale);
  const sy = Math.max(0, (relY - offsetY) / scale);
  const sw = Math.min(vw - sx, boxRect.width / scale);
  const sh = Math.min(vh - sy, boxRect.height / scale);
  if (sw <= 0 || sh <= 0) return null;

  const targetSize = Math.min(360, Math.max(180, Math.round(Math.min(sw, sh))));
  if (scanCanvas.width !== targetSize || scanCanvas.height !== targetSize) {
    scanCanvas.width = targetSize;
    scanCanvas.height = targetSize;
  }

  scanCtx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, targetSize, targetSize);
  const imageData = scanCtx.getImageData(0, 0, targetSize, targetSize);
  return jsQR(imageData.data, targetSize, targetSize, {
    inversionAttempts: 'attemptBoth'
  });
}

export function stopScanner(videoEl) {
  activeSessionId += 1;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  stopStreamTracks(activeStream);
  activeStream = null;
  if (videoEl) {
    videoEl.pause();
    videoEl.srcObject = null;
  }
}

export async function startScanner({ videoEl, boxEl, canScan, onDetected, onError }) {
  stopScanner(videoEl);
  const sessionId = activeSessionId;

  if (typeof canScan === 'function' && !canScan()) {
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    onError?.(getCameraErrorMessage({ name: 'NotSupportedError' }));
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    });

    if (sessionId !== activeSessionId || (typeof canScan === 'function' && !canScan())) {
      stopStreamTracks(stream);
      return;
    }

    activeStream = stream;
    videoEl.srcObject = stream;
    await videoEl.play();

    const scanFrame = () => {
      if (sessionId !== activeSessionId) return;

      if (videoEl.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        const result = decodeSquareRegion(videoEl, boxEl);
        if (result?.data) {
          stopScanner(videoEl);
          onDetected?.(result.data);
          return;
        }
      }

      rafId = requestAnimationFrame(scanFrame);
    };

    rafId = requestAnimationFrame(scanFrame);
  } catch (error) {
    if (sessionId !== activeSessionId) return;
    stopScanner(videoEl);
    onError?.(getCameraErrorMessage(error));
  }
}
