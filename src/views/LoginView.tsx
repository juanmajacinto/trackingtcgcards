import { useState } from 'react';
import { signInWithPopup, signInWithRedirect } from 'firebase/auth';
import { Camera, Gavel, ShieldCheck, Timer } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

interface LoginViewProps {
  pendingBanner?: string | null;
}

export function LoginView({ pendingBanner }: LoginViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    const ua = navigator.userAgent || '';
    const isIosBrowser =
      /iPad|iPhone|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    try {
      // On iOS Safari, same-origin redirect (authDomain = trackingtcgcards.web.app)
      // avoids iOS popup blocking and ITP cross-site storage issues.
      if (isIosBrowser) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/internal-error'
      ) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        setError(
          `El dominio "${window.location.hostname}" todavía no está autorizado. En Firebase Console → Authentication → pestaña Configuración → Dominios autorizados → Agregar dominio → ${window.location.hostname}`
        );
      } else if (code !== 'auth/popup-closed-by-user') {
        setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.');
      }
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      {/* Subtle vertical HUD coordinate rail */}
      <div className="pointer-events-none fixed left-3 top-6 hidden select-none flex-col gap-2 font-mono-tech text-[10px] tracking-[0.25em] text-[#ECE8E1]/20 sm:flex">
        <span>SYS // TACTICAL ARENA</span>
        <span>VER 1.0 // SPARK-LIVE</span>
      </div>

      <div className="relative w-full max-w-md">
        {/* Corner tactical brackets */}
        <span className="pointer-events-none absolute -left-1.5 -top-1.5 h-5 w-5 border-l-2 border-t-2 border-[#FF4655]" />
        <span className="pointer-events-none absolute -right-1.5 -top-1.5 h-5 w-5 border-r-2 border-t-2 border-[#ECE8E1]/50" />
        <span className="pointer-events-none absolute -bottom-1.5 -left-1.5 h-5 w-5 border-b-2 border-l-2 border-[#ECE8E1]/50" />
        <span className="pointer-events-none absolute -bottom-1.5 -right-1.5 h-5 w-5 border-b-2 border-r-2 border-[#10F5B8]" />

        <div className="clip-chamfer hud-surface p-7 shadow-2xl shadow-black/70">
          {/* Header tag */}
          <div className="flex items-center justify-between border-b border-[#ECE8E1]/10 pb-3">
            <span className="font-mono-tech text-[10px] font-bold uppercase tracking-[0.22em] text-[#FF4655]">
              00 // ARENA ACCESS
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono-tech text-[10px] uppercase tracking-widest text-[#10F5B8]">
              <span className="h-1.5 w-1.5 animate-pulse bg-[#10F5B8]" />
              ONLINE
            </span>
          </div>

          <div className="mt-5 flex flex-col items-center text-center">
            <img
              src="/favicon.svg"
              alt="K. Tracking TCG"
              className="h-16 w-16 shadow-lg shadow-[#FF4655]/20"
            />

            <h1 className="font-display mt-4 text-4xl font-black uppercase tracking-wider text-[#ECE8E1]">
              TRACKING <span className="text-[#FF4655]">TCG</span> CARDS
            </h1>
            <p className="font-hud mt-1 text-xs uppercase tracking-[0.18em] text-[#8B9BB4]">
              LIVE VISION ASSISTANT · CHESS CLOCK · AI JUDGE
            </p>
          </div>

          {pendingBanner && (
            <div className="mt-5 border-l-2 border-[#F5B731] bg-[#F5B731]/10 px-3.5 py-2.5 text-xs font-medium text-[#ECE8E1]">
              {pendingBanner}
            </div>
          )}

          <div className="mt-6 space-y-2 text-xs text-[#8B9BB4]">
            <div className="hud-panel flex items-center gap-3 p-3">
              <Camera className="h-5 w-5 shrink-0 text-[#10F5B8]" />
              <span>
                <strong className="font-hud uppercase tracking-wide text-[#ECE8E1]">
                  3er Celular Asistente (Cámara + Voz):
                </strong>{' '}
                escaneo automático o por voz (&quot;Invoco...&quot; / &quot;Activo...&quot;) sincronizado a ambos jugadores.
              </span>
            </div>
            <div className="hud-panel flex items-center gap-3 p-3">
              <Timer className="h-5 w-5 shrink-0 text-[#00D1FF]" />
              <span>
                <strong className="font-hud uppercase tracking-wide text-[#ECE8E1]">
                  Reloj de Turnos & LP:
                </strong>{' '}
                control estilo ajedrez y registro automático de cada jugada y daño.
              </span>
            </div>
            <div className="hud-panel flex items-center gap-3 p-3">
              <Gavel className="h-5 w-5 shrink-0 text-[#F5B731]" />
              <span>
                <strong className="font-hud uppercase tracking-wide text-[#ECE8E1]">
                  Juez Oficial IA:
                </strong>{' '}
                reglas y explicaciones en español basadas en textos PSCT reales.
              </span>
            </div>
          </div>

          {error && (
            <div className="mt-4 border-l-2 border-[#FF4655] bg-[#FF4655]/15 p-3 text-xs leading-relaxed text-[#ECE8E1]">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleSignIn()}
            className="clip-chamfer-sm font-hud mt-6 flex w-full items-center justify-center gap-3 bg-[#FF4655] px-5 py-3.5 text-sm font-bold uppercase tracking-widest text-[#ECE8E1] shadow-lg shadow-[#FF4655]/25 transition hover:bg-[#ff5b68] active:scale-[0.98] disabled:opacity-60"
          >
            <svg className="h-4 w-4 rounded-sm bg-white p-0.5" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
              />
            </svg>
            {loading ? 'CONECTANDO...' : 'INGRESAR CON GOOGLE'}
          </button>

          <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-[#8B9BB4]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#10F5B8]" />
            <span>Compatible con misma cuenta en el 3er celular Asistente</span>
          </div>
        </div>
      </div>
    </div>
  );
}
