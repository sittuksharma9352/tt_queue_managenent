import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button';

/** Minimal typing for the native BarcodeDetector (Chrome / Android / Edge). */
interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: {
      new (opts: { formats: string[] }): BarcodeDetectorLike;
      getSupportedFormats?: () => Promise<string[]>;
    };
  }
}

type Phase = 'idle' | 'starting' | 'scanning' | 'error';

interface Props {
  /** Called with each decoded text; return true to stop scanning. */
  onDecode: (text: string) => boolean;
  paused?: boolean;
  /** Open the camera as soon as the scanner shows (the browser asks for permission the first time). */
  autoStart?: boolean;
}

function cameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera permission was denied. Allow camera access for this site in your browser settings and try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device.';
  if (name === 'NotReadableError') return 'The camera is being used by another app. Close it and try again.';
  return 'Could not start the camera.';
}

/**
 * Camera QR scanner. Uses the native BarcodeDetector when available and falls back to jsQR
 * (loaded on demand) everywhere else, e.g. iOS Safari. Frames are sampled ~6 times a second.
 * The camera starts right away when autoStart is set (the Scan page), otherwise on a tap.
 */
export function QrScanner({ onDecode, paused, autoStart = false }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  // Bumped on every stop, so a camera that finishes opening after the page was left is closed at once.
  const genRef = useRef(0);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onDecodeRef = useRef(onDecode);
  onDecodeRef.current = onDecode;
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    genRef.current += 1;
    if (loopRef.current) window.clearTimeout(loopRef.current);
    loopRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  // Always release the camera when leaving the page.
  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    setError(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setPhase('error');
      setError('The in-app camera needs a secure (https) connection. Use your phone camera app to scan the code instead.');
      return;
    }
    setPhase('starting');
    const gen = genRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (gen !== genRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();

      let detector: BarcodeDetectorLike | null = null;
      try {
        const formats = (await window.BarcodeDetector?.getSupportedFormats?.()) ?? [];
        if (window.BarcodeDetector && formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        detector = null;
      }
      const jsQR = detector ? null : (await import('jsqr')).default;
      canvasRef.current ??= document.createElement('canvas');
      setPhase('scanning');

      const tick = async () => {
        if (!streamRef.current) return;
        if (!busyRef.current && !pausedRef.current && video.readyState >= 2 && video.videoWidth > 0) {
          busyRef.current = true;
          try {
            let text: string | null = null;
            if (detector) {
              text = (await detector.detect(video))[0]?.rawValue ?? null;
            } else if (jsQR) {
              const canvas = canvasRef.current!;
              const scale = Math.min(1, 640 / video.videoWidth);
              canvas.width = Math.round(video.videoWidth * scale);
              canvas.height = Math.round(video.videoHeight * scale);
              const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              text = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
            }
            if (text && onDecodeRef.current(text)) {
              stop();
              setPhase('idle');
              return;
            }
          } catch {
            /* a bad frame – keep scanning */
          } finally {
            busyRef.current = false;
          }
        }
        loopRef.current = window.setTimeout(() => void tick(), 160);
      };
      void tick();
    } catch (err) {
      stop();
      setPhase('error');
      setError(cameraError(err));
    }
  }, [stop]);

  useEffect(() => {
    if (autoStart) void start();
  }, [autoStart, start]);

  return (
    <div className="space-y-3">
      <div className="relative mx-auto aspect-square w-full max-w-sm overflow-hidden rounded-2xl bg-brand-950">
        <video ref={videoRef} playsInline muted className={`size-full object-cover ${phase === 'scanning' ? '' : 'hidden'}`} />
        {phase === 'scanning' && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="size-2/3 rounded-2xl border-4 border-accent-300 shadow-[0_0_0_9999px_rgba(5,46,22,0.45)]" />
          </div>
        )}
        {phase !== 'scanning' && (
          <div className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center text-white">
            <span className="text-5xl" aria-hidden="true">
              📷
            </span>
            <p className="text-sm text-white/80">{phase === 'starting' ? 'Starting camera…' : 'Point your camera at the QR code on the table display.'}</p>
          </div>
        )}
        {paused && phase === 'scanning' && (
          <div className="absolute inset-0 flex items-center justify-center bg-brand-950/70 text-sm font-semibold text-white">Joining…</div>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
          {error}
        </p>
      )}
      {phase === 'scanning' ? (
        <Button
          variant="secondary"
          block
          onClick={() => {
            stop();
            setPhase('idle');
          }}
        >
          Stop camera
        </Button>
      ) : (
        <Button block size="lg" loading={phase === 'starting'} onClick={() => void start()}>
          {phase === 'error' ? 'Try again' : 'Scan QR code'}
        </Button>
      )}
    </div>
  );
}
