import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, RefreshCw, X } from 'lucide-react';
import jsQR from 'jsqr';

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

function extractQrTicketCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const codeParam = url.searchParams.get('code');
      if (codeParam) return codeParam.trim();
    }
  } catch {
    // ignore URL parse error and return raw string
  }
  return trimmed;
}

export function QrCameraScanner({
  active,
  onDetected,
  onClose,
  onManualEntry,
  hideHeaderClose = false,
}: {
  active: boolean;
  onDetected: (code: string) => void;
  onClose: () => void;
  onManualEntry?: () => void;
  hideHeaderClose?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const detectedRef = useRef<boolean>(false);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);

  onDetectedRef.current = onDetected;
  onCloseRef.current = onClose;

  const [status, setStatus] = useState<'starting' | 'scanning' | 'no-detector' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    detectedRef.current = false;
    setStatus('starting');
    setErrorMsg(null);

    const stopAll = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    async function startCamera() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMsg(
          'Thiết bị hoặc trình duyệt hiện tại không hỗ trợ truy cập camera. Bạn hãy nhập trực tiếp mã lượt gửi in trên vé giấy ở ô bên dưới.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;

        const detector = BarcodeDetectorCtor ? new BarcodeDetectorCtor({ formats: ['qr_code'] }) : null;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        setStatus('scanning');

        let lastScanAt = 0;
        const tick = async (ts: number) => {
          if (cancelled || detectedRef.current) return;
          if (ts - lastScanAt >= 180 && videoRef.current && videoRef.current.readyState >= 2) {
            lastScanAt = ts;
            let rawCode = '';

            if (detector) {
              try {
                const results = await detector.detect(videoRef.current);
                const hit = results.find((r) => r.rawValue && r.rawValue.trim().length > 0);
                if (hit?.rawValue) rawCode = hit.rawValue;
              } catch {
                // fallback to jsQR below
              }
            }

            if (!rawCode && ctx && videoRef.current.videoWidth > 0 && videoRef.current.videoHeight > 0) {
              const vw = videoRef.current.videoWidth;
              const vh = videoRef.current.videoHeight;
              const maxSide = 640;
              const scale = Math.min(1, maxSide / Math.max(vw, vh));
              const cw = Math.max(1, Math.round(vw * scale));
              const ch = Math.max(1, Math.round(vh * scale));
              if (canvas.width !== cw || canvas.height !== ch) {
                canvas.width = cw;
                canvas.height = ch;
              }
              ctx.drawImage(videoRef.current, 0, 0, cw, ch);
              const imgData = ctx.getImageData(0, 0, cw, ch);
              const decoded = jsQR(imgData.data, cw, ch, {
                inversionAttempts: 'attemptBoth',
              });
              if (decoded?.data) {
                rawCode = decoded.data;
              }
            }

            const cleaned = extractQrTicketCode(rawCode);
            if (cleaned) {
              detectedRef.current = true;
              stopAll();
              onDetectedRef.current(cleaned);
              onCloseRef.current();
              return;
            }
          }
          rafRef.current = window.requestAnimationFrame(tick);
        };

        rafRef.current = window.requestAnimationFrame(tick);
      } catch (err: any) {
        if (cancelled) return;
        setStatus('error');
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(
            'Bạn chưa cấp quyền sử dụng camera cho trình duyệt. Vui lòng bật quyền camera hoặc nhập mã vé thủ công bên dưới.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMsg(
            'Không tìm thấy camera trên thiết bị này. Vui lòng nhập trực tiếp mã lượt gửi in trên vé giấy ở ô bên dưới.'
          );
        } else {
          setErrorMsg(
            'Không thể khởi động camera lúc này. Bạn có thể thử lại hoặc nhập mã lượt gửi thủ công bên dưới.'
          );
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      stopAll();
    };
  }, [active, retryKey]);

  if (!active) return null;

  return (
    <div className="overflow-hidden rounded-[22px] bg-[#18202C] text-white">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold">
          <Camera className="h-4 w-4 text-[var(--action-primary)]" />
          <span>Camera quét mã QR vé giấy</span>
        </div>
        {!hideHeaderClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng camera quét mã QR"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {status === 'error' ? (
        <div className="space-y-3.5 p-5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#EF4444]/15 text-[#FCA5A5]">
            <AlertCircle className="h-6 w-6" />
          </div>
          <p className="mx-auto max-w-[36ch] text-[13.5px] leading-relaxed text-white/85">
            {errorMsg}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setRetryKey((k) => k + 1)}
              className="btn-press inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--action-primary)] px-4 text-[13px] font-semibold text-[#111827]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Thử mở lại camera
            </button>
            <button
              type="button"
              onClick={onManualEntry ?? onClose}
              className="btn-press inline-flex min-h-[40px] cursor-pointer items-center rounded-xl border border-white/15 bg-white/5 px-4 text-[13px] font-semibold text-white hover:bg-white/10"
            >
              Nhập mã thủ công
            </button>
          </div>
        </div>
      ) : (
        <div className="relative flex flex-col items-center p-4">
          <div className="relative aspect-[4/3] w-full max-w-[360px] overflow-hidden rounded-2xl bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-cover"
            />

            {/* Khung ngắm QR 4 góc vàng */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative h-44 w-44">
                <span className="absolute left-0 top-0 h-7 w-7 rounded-tl-xl border-l-[3.5px] border-t-[3.5px] border-[#FBD449]" />
                <span className="absolute right-0 top-0 h-7 w-7 rounded-tr-xl border-r-[3.5px] border-t-[3.5px] border-[#FBD449]" />
                <span className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-xl border-b-[3.5px] border-l-[3.5px] border-[#FBD449]" />
                <span className="absolute bottom-0 right-0 h-7 w-7 rounded-br-xl border-b-[3.5px] border-r-[3.5px] border-[#FBD449]" />
                {status === 'scanning' && (
                  <div className="animate-scan-beam absolute left-2 right-2 top-1/2 h-[3px] rounded-full bg-[#22C55E] shadow-[0_0_12px_3px_rgba(34,197,94,0.65)]" />
                )}
              </div>
            </div>
          </div>

          <div className="mt-3 text-center">
            {status === 'starting' && (
              <p className="text-[12.5px] text-white/75">Đang khởi động camera...</p>
            )}
            {status === 'scanning' && (
              <span className="inline-flex items-center gap-2 rounded-full bg-[#14532D] px-3.5 py-1.5 text-[12px] font-semibold text-[#86EFAC]">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#4ADE80]" />
                Đưa mã QR in trên vé giấy vào giữa khung vàng
              </span>
            )}
            {status === 'no-detector' && (
              <p className="mx-auto max-w-[40ch] rounded-xl bg-white/10 px-3.5 py-2 text-[12px] leading-relaxed text-[#FDE68A]">
                Trình duyệt hiện tại chưa hỗ trợ tự động giải mã QR qua camera. Vui lòng nhập mã lượt gửi in trên vé giấy ở ô bên dưới.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
