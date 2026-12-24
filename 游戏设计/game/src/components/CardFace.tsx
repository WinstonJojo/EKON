import React, { useEffect, useRef, useState } from 'react';
import type { CardTextureRequest } from '../scene/CardTextureCache';

/** A card just as it lies on the table: drawn by the same renderer, on a canvas instead of a texture */
export const CardFace: React.FC<{ card: CardTextureRequest; label: string }> = ({ card, label }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const key = JSON.stringify(card);
  useEffect(() => {
    let current = true;
    const request = JSON.parse(key) as CardTextureRequest;
    // Not in the first file that the site loads: the renderer comes with the table
    import('../scene/CardTextureCache')
      .then(async ({ loadCardFaceArt, renderV3CardToCanvas }) => {
        await loadCardFaceArt(request);
        if (!current || !canvas.current) return;
        renderV3CardToCanvas(canvas.current, request);
        setReady(true);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [key]);
  return <canvas ref={canvas} className="card-face" width={480} height={720} role="img" aria-label={label} data-ready={ready || undefined} />;
};
