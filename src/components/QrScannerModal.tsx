import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, X } from 'lucide-react';
import { parseQrPayload, type ParsedQrAction } from '../lib/qr';

interface QrScannerModalProps {
  title?: string;
  onDetected: (action: NonNullable<ParsedQrAction>) => void;
  onClose: () => void;
}

export function QrScannerModal({
  title = 'ESCANEAR QR DE SALA / ASISTENTE',
  onDetected,
  onClose,
}: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handledRef = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let rafId = 0;
    let active = true;

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();

        const tick = () => {
          if (!active || handledRef.current) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
            const w = Math.min(640, video.videoWidth || 640);
            const h = Math.round((w / (video.videoWidth || 640)) * (video.videoHeight || 480));
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, w, h);
              const imgData = ctx.getImageData(0, 0, w, h);
              const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
              if (decoded?.data) {
                const parsed = parseQrPayload(decoded.data);
                if (parsed) {
                  handledRef.current = true;
                  onDetected(parsed);
                  return;
                }
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch (err) {
        setError(
          err instanceof Error
            ? `No se pudo abrir la cámara (${err.message}). También podés escanear el QR directo con la cámara nativa de tu celular.`
            : 'No se pudo acceder a la cámara.'
        );
      }
    };

    void startCamera();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [onDetected]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1017]/90 p-4 backdrop-blur-sm">
      <div className="clip-chamfer hud-surface w-full max-w-md overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#ECE8E1]/12 px-4 py-3">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-[#00D1FF]" />
            <h3 className="font-hud text-xs font-bold uppercase tracking-widest text-[#ECE8E1]">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-[#ECE8E1]/15 p-1 text-[#8B9BB4] hover:border-[#FF4655] hover:text-[#ECE8E1]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4">
          {error ? (
            <div className="border-l-2 border-[#FF4655] bg-[#FF4655]/15 p-4 text-xs text-[#ECE8E1]">
              {error}
            </div>
          ) : (
            <div className="relative overflow-hidden border border-[#ECE8E1]/15 bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="aspect-square w-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative h-56 w-56 shadow-[0_0_0_9999px_rgba(10,16,23,0.55)]">
                  <span className="absolute left-0 top-0 h-6 w-6 border-l-2 border-t-2 border-[#00D1FF]" />
                  <span className="absolute right-0 top-0 h-6 w-6 border-r-2 border-t-2 border-[#00D1FF]" />
                  <span className="absolute bottom-0 left-0 h-6 w-6 border-b-2 border-l-2 border-[#10F5B8]" />
                  <span className="absolute bottom-0 right-0 h-6 w-6 border-b-2 border-r-2 border-[#10F5B8]" />
                </div>
              </div>
            </div>
          )}
          <p className="mt-3 text-center text-xs text-[#8B9BB4]">
            Apuntá al QR de Jugador 2 o de Asistente desde el celular del Host.
          </p>
        </div>
      </div>
    </div>
  );
}
