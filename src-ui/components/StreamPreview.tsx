import React, { useEffect, useRef, useState } from 'react';

export type BgMode = 'dark' | 'game' | 'green' | 'grid';

const BACKGROUND: Record<BgMode, string> = {
  dark: 'bg-[#121014]',
  green: 'bg-[#00b140]',
  game: 'bg-[linear-gradient(135deg,#2A3B55_0%,#4A3550_55%,#6B4E3D_100%)]',
  grid: 'bg-[#1c1c1c] bg-[linear-gradient(45deg,#2a2a2a_25%,transparent_25%,transparent_75%,#2a2a2a_75%),linear-gradient(45deg,#2a2a2a_25%,transparent_25%,transparent_75%,#2a2a2a_75%)] [background-size:20px_20px] [background-position:0_0,10px_10px]',
};

/**
 * The stream picture: the overlay page itself at 1920 x 1080, scaled down to fit. Nothing is drawn
 * twice, so what is seen here is what OBS shows, at the same size relative to the screen.
 */
export const StreamPreview: React.FC<{ background: BgMode; source: string; targets: string[]; title: string }> = ({ background, source, targets, title }) => {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / 1920));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={box} className={`relative w-full aspect-video rounded-2xl border-[1.5px] border-[#231F20] overflow-hidden ${BACKGROUND[background]}`}>
      <iframe
        src={`/overlay?preview=1&source=${source}&targets=${targets.join(',')}`}
        title={title}
        tabIndex={-1}
        className="absolute top-0 left-0 border-0 pointer-events-none"
        style={{ width: 1920, height: 1080, transform: `scale(${scale})`, transformOrigin: '0 0', colorScheme: 'normal' }}
      />
    </div>
  );
};
