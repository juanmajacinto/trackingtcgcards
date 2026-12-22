import { useRef, useState, type ReactNode } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';

interface PullToRefreshProps {
  onRefresh: () => Promise<void>;
  children: ReactNode;
}

const TRIGGER_PX = 68;
const MAX_PULL_PX = 104;

export function PullToRefresh({ onRefresh, children }: PullToRefreshProps) {
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef<number | null>(null);
  const pullingRef = useRef(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (refreshing) return;
    if (window.scrollY <= 2 && e.touches.length === 1) {
      startYRef.current = e.touches[0].clientY;
      pullingRef.current = true;
    } else {
      startYRef.current = null;
      pullingRef.current = false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!pullingRef.current || startYRef.current === null || refreshing) return;
    if (window.scrollY > 2) {
      pullingRef.current = false;
      setPullPx(0);
      return;
    }
    const delta = e.touches[0].clientY - startYRef.current;
    if (delta > 0) {
      // Smooth damped resistance curve
      const damped = Math.min(MAX_PULL_PX, delta * 0.52);
      setPullPx(damped);
    } else {
      setPullPx(0);
    }
  };

  const handleTouchEnd = async () => {
    if (!pullingRef.current || refreshing) {
      setPullPx(0);
      startYRef.current = null;
      return;
    }
    pullingRef.current = false;
    startYRef.current = null;

    if (pullPx >= TRIGGER_PX) {
      setRefreshing(true);
      setPullPx(54);
      try {
        await onRefresh();
      } finally {
        setRefreshing(false);
        setPullPx(0);
      }
    } else {
      setPullPx(0);
    }
  };

  const ready = pullPx >= TRIGGER_PX;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void handleTouchEnd()}
      onTouchCancel={() => {
        pullingRef.current = false;
        setPullPx(0);
      }}
      className="relative min-h-screen"
    >
      {/* Pull Indicator */}
      <div
        style={{
          height: `${pullPx}px`,
          transition: pullingRef.current ? 'none' : 'height 180ms ease-out',
        }}
        className="flex items-center justify-center overflow-hidden"
      >
        {pullPx > 12 && (
          <div className="flex items-center gap-2 border border-[#ECE8E1]/15 bg-[#0F1923]/95 px-3 py-1.5 font-mono-tech text-[10px] font-bold uppercase tracking-widest text-[#ECE8E1]">
            {refreshing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF4655]" />
                SINCRONIZANDO BD...
              </>
            ) : (
              <>
                <RefreshCw
                  className={`h-3.5 w-3.5 transition-transform ${
                    ready ? 'rotate-180 text-[#10F5B8]' : 'text-[#8B9BB4]'
                  }`}
                />
                {ready ? 'SOLTÁ PARA ACTUALIZAR' : 'DESLIZÁ PARA ACTUALIZAR'}
              </>
            )}
          </div>
        )}
      </div>

      {children}
    </div>
  );
}
