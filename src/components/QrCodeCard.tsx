import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { generateQrDataUrl } from '../lib/qr';

interface QrCodeCardProps {
  title: string;
  subtitle: string;
  value: string;
  codeLabel?: string;
  codeValue?: string;
  accent?: 'amber' | 'violet' | 'sky';
  onRotate?: () => void;
}

export function QrCodeCard({
  title,
  subtitle,
  value,
  codeLabel,
  codeValue,
  accent = 'amber',
  onRotate,
}: QrCodeCardProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    void generateQrDataUrl(value).then((url) => {
      if (active) setQrUrl(url);
    });
    return () => {
      active = false;
    };
  }, [value]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const accentBorder =
    accent === 'violet'
      ? 'border-[#10F5B8]/45 bg-[#10F5B8]/5'
      : accent === 'sky'
      ? 'border-[#00D1FF]/45 bg-[#00D1FF]/5'
      : 'border-[#FF4655]/45 bg-[#FF4655]/5';

  const cornerColor =
    accent === 'violet'
      ? 'border-[#10F5B8]'
      : accent === 'sky'
      ? 'border-[#00D1FF]'
      : 'border-[#FF4655]';

  return (
    <div className={`border p-4 ${accentBorder}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="font-hud text-sm font-bold uppercase tracking-wider text-[#ECE8E1]">
            {title}
          </h4>
          <p className="mt-0.5 text-xs text-[#8B9BB4]">{subtitle}</p>
        </div>
        {onRotate && (
          <button
            type="button"
            onClick={onRotate}
            title="Regenerar token QR"
            className="border border-[#ECE8E1]/15 bg-[#0A1017] p-1.5 text-[#8B9BB4] hover:border-[#10F5B8] hover:text-[#10F5B8]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-4 flex flex-col items-center">
        <div className="relative p-2">
          <span className={`absolute left-0 top-0 h-3.5 w-3.5 border-l-2 border-t-2 ${cornerColor}`} />
          <span className={`absolute right-0 top-0 h-3.5 w-3.5 border-r-2 border-t-2 ${cornerColor}`} />
          <span className={`absolute bottom-0 left-0 h-3.5 w-3.5 border-b-2 border-l-2 ${cornerColor}`} />
          <span className={`absolute bottom-0 right-0 h-3.5 w-3.5 border-b-2 border-r-2 ${cornerColor}`} />
          <div className="bg-white p-2.5 shadow-xl shadow-black/50">
            {qrUrl ? (
              <img
                src={qrUrl}
                alt={title}
                className="h-48 w-48 select-none sm:h-52 sm:w-52"
              />
            ) : (
              <div className="flex h-48 w-48 items-center justify-center text-xs text-slate-500">
                Generando QR...
              </div>
            )}
          </div>
        </div>

        {codeValue && (
          <div className="mt-3 flex items-center gap-2 border border-[#ECE8E1]/15 bg-[#0A1017] px-3.5 py-1.5">
            {codeLabel && (
              <span className="font-mono-tech text-[10px] uppercase text-[#8B9BB4]">
                {codeLabel} //
              </span>
            )}
            <span className="font-mono-tech text-base font-bold tracking-[0.22em] text-[#F5B731]">
              {codeValue}
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={handleCopy}
          className="font-hud mt-2.5 inline-flex items-center gap-1.5 border border-[#ECE8E1]/15 bg-[#0A1017] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#ECE8E1] transition hover:border-[#00D1FF] hover:text-[#00D1FF]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#10F5B8]" />
              LINK COPIADO
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              COPIAR LINK
            </>
          )}
        </button>
      </div>
    </div>
  );
}
