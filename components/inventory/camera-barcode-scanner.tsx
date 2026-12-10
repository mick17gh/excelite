"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Flashlight, FlashlightOff, Loader2, RefreshCw, SwitchCamera, X } from "lucide-react";
import { cn } from "@/lib/utils";

type DetectedLike = { rawValue: string };
type DetectorLike = { detect: (source: HTMLVideoElement) => Promise<DetectedLike[]> };

type ScannerError = "insecure" | "unsupported" | "denied" | "no_camera" | "failed";

const SCAN_FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "qr_code",
] as const;

const DETECT_INTERVAL_MS = 125;
const SAME_CODE_COOLDOWN_MS = 1500;

const ERROR_COPY: Record<ScannerError, { title: string; body: string }> = {
  insecure: {
    title: "Camera needs a secure connection",
    body: "Open this page over HTTPS to use the camera. You can still type or use a barcode scanner.",
  },
  unsupported: {
    title: "Camera not supported",
    body: "This browser can't access the camera. Type the barcode or use a USB/Bluetooth scanner.",
  },
  denied: {
    title: "Camera access blocked",
    body: "Allow camera access for this site in your browser settings, then try again.",
  },
  no_camera: {
    title: "No camera found",
    body: "We couldn't find a camera on this device.",
  },
  failed: {
    title: "Couldn't start the camera",
    body: "Another app may be using it. Close other camera apps and try again.",
  },
};

async function createDetector(): Promise<DetectorLike> {
  const NativeDetector = (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector as
    | (new (opts: { formats: string[] }) => DetectorLike) & {
        getSupportedFormats?: () => Promise<string[]>;
      }
    | undefined;

  if (NativeDetector?.getSupportedFormats) {
    try {
      const supported = await NativeDetector.getSupportedFormats();
      const formats = SCAN_FORMATS.filter((f) => supported.includes(f));
      if (formats.includes("ean_13") && formats.includes("code_128")) {
        return new NativeDetector({ formats: [...formats] });
      }
    } catch {
      // fall back to WASM
    }
  }

  const { BarcodeDetector } = await import("barcode-detector/ponyfill");
  return new BarcodeDetector({ formats: [...SCAN_FORMATS] }) as unknown as DetectorLike;
}

function playBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 1320;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.14);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    osc.onended = () => void ctx.close();
  } catch {
    // audio is best-effort
  }
}

type Props = {
  /** Stops detection (camera stays on) while e.g. a quantity card is open. */
  paused?: boolean;
  onDetected: (code: string) => void;
  onClose?: () => void;
  className?: string;
};

export function CameraBarcodeScanner({ paused = false, onDetected, onClose, className }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<DetectorLike | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastDetectAtRef = useRef(0);
  const detectingRef = useRef(false);
  const lastCodeRef = useRef<{ code: string; at: number } | null>(null);
  const pausedRef = useRef(paused);
  const onDetectedRef = useRef(onDetected);

  const [status, setStatus] = useState<"starting" | "ready" | "error">("starting");
  const [error, setError] = useState<ScannerError | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [flash, setFlash] = useState(false);
  const [restartKey, setRestartKey] = useState(0);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  const stopStream = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setTorchOn(false);
  }, []);

  const detectFrame = useCallback(() => {
    const video = videoRef.current;
    const detector = detectorRef.current;
    if (!video || !detector || pausedRef.current || detectingRef.current) return;
    if (video.readyState < 2 || video.videoWidth === 0) return;

    const now = performance.now();
    if (now - lastDetectAtRef.current < DETECT_INTERVAL_MS) return;
    lastDetectAtRef.current = now;
    detectingRef.current = true;

    detector
      .detect(video)
      .then((results) => {
        const code = results.find((r) => r.rawValue?.trim())?.rawValue.trim();
        if (!code || pausedRef.current) return;
        const last = lastCodeRef.current;
        const at = Date.now();
        if (last && last.code === code && at - last.at < SAME_CODE_COOLDOWN_MS) return;
        lastCodeRef.current = { code, at };
        if ("vibrate" in navigator) navigator.vibrate?.(60);
        playBeep();
        setFlash(true);
        window.setTimeout(() => setFlash(false), 220);
        onDetectedRef.current(code);
      })
      .catch(() => {
        // transient decode failures are expected
      })
      .finally(() => {
        detectingRef.current = false;
      });
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function start() {
      setStatus("starting");
      setError(null);

      if (typeof window !== "undefined" && !window.isSecureContext) {
        setError("insecure");
        setStatus("error");
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("unsupported");
        setStatus("error");
        return;
      }

      try {
        const [stream, detector] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          }),
          detectorRef.current ? Promise.resolve(detectorRef.current) : createDetector(),
        ]);

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        detectorRef.current = detector;

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }

        const track = stream.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
        setTorchSupported(Boolean(caps.torch));

        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        setHasMultipleCameras(devices.filter((d) => d.kind === "videoinput").length > 1);

        setStatus("ready");
        const loop = () => {
          if (cancelled) return;
          detectFrame();
          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        setError(
          name === "NotAllowedError" || name === "SecurityError"
            ? "denied"
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? "no_camera"
              : "failed",
        );
        setStatus("error");
      }
    }

    void start();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [facingMode, restartKey, stopStream, detectFrame]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stopStream();
      } else if (!streamRef.current) {
        setRestartKey((k) => k + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [stopStream]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const errorCopy = error ? ERROR_COPY[error] : null;

  return (
    <div className={cn("relative overflow-hidden bg-black text-white", className)}>
      <video
        ref={videoRef}
        className={cn(
          "absolute inset-0 h-full w-full object-cover",
          facingMode === "user" && "-scale-x-100",
        )}
        playsInline
        muted
        autoPlay
      />

      {status === "ready" ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            className={cn(
              "relative h-[38%] w-[78%] max-w-md rounded-2xl transition-colors duration-200",
              "shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]",
              flash ? "bg-[#00D2FF]/25" : "bg-transparent",
            )}
          >
            <span className="absolute left-0 top-0 h-7 w-7 rounded-tl-2xl border-l-4 border-t-4 border-[#00D2FF]" />
            <span className="absolute right-0 top-0 h-7 w-7 rounded-tr-2xl border-r-4 border-t-4 border-[#00D2FF]" />
            <span className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-2xl border-b-4 border-l-4 border-[#00D2FF]" />
            <span className="absolute bottom-0 right-0 h-7 w-7 rounded-br-2xl border-b-4 border-r-4 border-[#00D2FF]" />
            {!paused ? (
              <span className="absolute inset-x-4 top-1/2 h-0.5 -translate-y-1/2 animate-pulse rounded-full bg-[#00D2FF] shadow-[0_0_12px_#00D2FF]" />
            ) : null}
          </div>
        </div>
      ) : null}

      {status === "starting" ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-white/80">
          <Loader2 className="h-7 w-7 animate-spin" />
          Starting camera…
        </div>
      ) : null}

      {status === "error" && errorCopy ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
          <Camera className="h-10 w-10 text-white/60" />
          <p className="text-base font-semibold">{errorCopy.title}</p>
          <p className="max-w-xs text-sm text-white/70">{errorCopy.body}</p>
          {error === "denied" || error === "failed" ? (
            <button
              type="button"
              onClick={() => setRestartKey((k) => k + 1)}
              className="mt-2 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#001F5C]"
            >
              <RefreshCw className="h-4 w-4" />
              Try again
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent p-3">
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 backdrop-blur"
            aria-label="Close camera"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          {torchSupported ? (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-full backdrop-blur",
                torchOn ? "bg-[#00D2FF] text-[#001F5C]" : "bg-black/40",
              )}
              aria-label={torchOn ? "Turn flashlight off" : "Turn flashlight on"}
            >
              {torchOn ? <Flashlight className="h-5 w-5" /> : <FlashlightOff className="h-5 w-5" />}
            </button>
          ) : null}
          {hasMultipleCameras ? (
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === "environment" ? "user" : "environment"))}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 backdrop-blur"
              aria-label="Switch camera"
            >
              <SwitchCamera className="h-5 w-5" />
            </button>
          ) : null}
        </div>
      </div>

      {status === "ready" ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-4 pb-4 pt-8 text-center text-sm text-white/85">
          {paused ? "Scanning paused" : "Point the camera at a barcode"}
        </p>
      ) : null}
    </div>
  );
}
