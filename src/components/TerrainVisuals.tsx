import React, { useEffect, useRef } from 'react';

function hash2(x: number, y: number, seed = 0): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 4, seed = 0): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * valueNoise(x * freq, y * freq, seed + i * 13);
    freq *= 2.04;
    amp *= 0.5;
  }
  return val;
}

/**
 * Signature split relief visual (dark granite left + neon-emerald topographic wireframe right + glowing ridge route)
 * rendered cleanly on Canvas inside the floating detail card.
 */
export const HeroWireframePeak: React.FC<{ seed?: number; accentColor?: string }> = React.memo(
  ({ seed = 9, accentColor = '#e4f74c' }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = 286;
      const H = 148;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);

      const peakX = W * 0.52;
      const peakY = 16;

      const ridgeY = (x: number) => {
        const dx = (x - peakX) / (W * 0.46);
        const mainCone = Math.exp(-dx * dx * 2.55) * (H - peakY - 4);
        const shoulderL = Math.exp(-Math.pow((x - W * 0.24) / 48, 2)) * 30;
        const shoulderR = Math.exp(-Math.pow((x - W * 0.79) / 54, 2)) * 36;
        const crag = (fbm(x * 0.038, seed * 0.5, 4, seed) - 0.5) * 20;
        return Math.max(peakY - 3, H - (mainCone + shoulderL + shoulderR + crag));
      };

      const spineXAtY = (y: number) => {
        const t = Math.max(0, (y - peakY) / (H - peakY));
        return peakX - Math.sin(t * 4.2) * 12 * t - t * 22;
      };

      // Left sculpted granite terrain face
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= peakX + 8; x += 2) ctx.lineTo(x, ridgeY(x));
      for (let y = peakY; y <= H; y += 3) ctx.lineTo(spineXAtY(y), y);
      ctx.closePath();
      ctx.clip();

      const rockGrad = ctx.createLinearGradient(16, peakY, peakX, H);
      rockGrad.addColorStop(0, '#5a6369');
      rockGrad.addColorStop(0.4, '#434d54');
      rockGrad.addColorStop(0.75, '#2b353c');
      rockGrad.addColorStop(1, '#1c262b');
      ctx.fillStyle = rockGrad;
      ctx.fillRect(0, 0, W, H);

      for (let i = 0; i < 36; i++) {
        const t = i / 36;
        const sx = peakX - t * 140 + (hash2(i, 1, seed) - 0.5) * 16;
        const sy = peakY + t * 112;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - 24 - hash2(i, 2, seed) * 28, sy + 24 + hash2(i, 3, seed) * 30);
        ctx.lineTo(sx + 8, sy + 36);
        ctx.closePath();
        const isLight = hash2(i, 4, seed) > 0.58;
        ctx.fillStyle = isLight
          ? `rgba(234, 240, 244, ${0.2 + hash2(i, 5, seed) * 0.44})`
          : `rgba(18, 24, 28, ${0.25 + hash2(i, 6, seed) * 0.35})`;
        ctx.fill();
      }
      ctx.restore();

      // Right 3D topographic wireframe mesh
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(spineXAtY(H), H);
      for (let y = H; y >= peakY; y -= 3) ctx.lineTo(spineXAtY(y), y);
      for (let x = peakX; x <= W; x += 2) ctx.lineTo(x, ridgeY(x));
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.clip();

      const wireFill = ctx.createLinearGradient(peakX, peakY, W * 0.92, H);
      wireFill.addColorStop(0, 'rgba(38, 198, 134, 0.88)');
      wireFill.addColorStop(0.45, 'rgba(66, 214, 138, 0.62)');
      wireFill.addColorStop(1, 'rgba(130, 228, 178, 0.36)');
      ctx.fillStyle = wireFill;
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(205, 255, 218, 0.56)';
      ctx.lineWidth = 0.65;

      for (let i = 0; i <= 22; i++) {
        const frac = i / 22;
        ctx.beginPath();
        for (let step = 0; step <= 20; step++) {
          const v = step / 20;
          const x = peakX + frac * (W - peakX + 34) * Math.pow(v, 0.78) - (1 - frac) * 16 * v;
          const y = peakY + v * (H - peakY + 10) + Math.sin(frac * 9 + v * 6) * 4.5 * v;
          if (step === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      for (let r = 1; r <= 16; r++) {
        const v = r / 16;
        ctx.beginPath();
        for (let c = 0; c <= 22; c++) {
          const frac = c / 22;
          const x = peakX - 20 * v + frac * (W - peakX + 52) * Math.pow(v, 0.85);
          const y =
            peakY + v * (H - peakY + 12) + Math.sin(frac * 7 + v * 5) * 5.2 * v + frac * 9 * v;
          if (c === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Luminous lime-yellow ridge corridor path
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(peakX, peakY + 1);
      for (let y = peakY + 1; y <= H; y += 3) ctx.lineTo(spineXAtY(y), y);
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2;
      ctx.shadowColor = accentColor;
      ctx.shadowBlur = 9;
      ctx.stroke();
      ctx.restore();
    }, [seed, accentColor]);

    return (
      <canvas
        ref={canvasRef}
        className="absolute left-0 bottom-0 w-full h-[148px] pointer-events-none z-[2]"
        aria-hidden="true"
      />
    );
  },
);

HeroWireframePeak.displayName = 'HeroWireframePeak';

/**
 * Isolated subtle topographic peak silhouette for the bottom frosted glass cards.
 */
export const CardReliefPeak: React.FC<{ variant: 'emerald' | 'snow' | 'granite' }> = React.memo(
  ({ variant }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = 225;
      const H = 92;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);

      const peakX = W * 0.5;
      const peakY = 8;
      const seed = variant === 'emerald' ? 12 : variant === 'snow' ? 27 : 41;

      const profileY = (x: number) => {
        const dx = (x - peakX) / (W * 0.36);
        const base =
          variant === 'snow'
            ? Math.exp(-dx * dx * 1.95) * (H - peakY + 5)
            : variant === 'granite'
              ? Math.exp(-Math.abs(dx) * 2.15) * (H - peakY + 6)
              : Math.exp(-dx * dx * 2.35) * (H - peakY + 3);
        const jag = (fbm(x * 0.055, seed, 4, seed) - 0.5) * (variant === 'granite' ? 20 : 12);
        return Math.max(peakY, H - (base + jag));
      };

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 2) ctx.lineTo(x, profileY(x));
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.clip();

      if (variant === 'emerald') {
        const g = ctx.createLinearGradient(peakX - 65, peakY, peakX + 75, H);
        g.addColorStop(0, '#3a4b3f');
        g.addColorStop(0.5, '#25332a');
        g.addColorStop(1, '#141c17');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);

        for (let i = 0; i < 30; i++) {
          const side = i % 2 === 0 ? 1 : -1;
          const t = i / 30;
          const x0 = peakX + side * t * 60;
          const y0 = peakY + t * 56;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + side * 34, y0 + 40);
          ctx.lineTo(x0 - side * 12, y0 + 44);
          ctx.closePath();
          ctx.fillStyle =
            side > 0
              ? `rgba(112, 134, 114, ${0.18 + hash2(i, 2, seed) * 0.28})`
              : `rgba(12, 18, 15, ${0.32 + hash2(i, 3, seed) * 0.36})`;
          ctx.fill();
        }
      } else if (variant === 'snow') {
        const g = ctx.createLinearGradient(peakX, peakY, peakX, H);
        g.addColorStop(0, '#eef1f3');
        g.addColorStop(0.45, '#8c8a86');
        g.addColorStop(1, '#3e3834');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);

        for (let i = 0; i < 24; i++) {
          const frac = (i / 24) * 2 - 1;
          ctx.beginPath();
          ctx.moveTo(peakX + frac * 12, peakY + 4);
          ctx.lineTo(peakX + frac * 108, H + 4);
          ctx.lineTo(peakX + frac * 108 + 11, H + 4);
          ctx.closePath();
          ctx.fillStyle =
            frac < 0
              ? `rgba(42, 36, 32, ${0.35 + hash2(i, 5, seed) * 0.42})`
              : `rgba(74, 68, 62, ${0.22 + hash2(i, 6, seed) * 0.25})`;
          ctx.fill();
        }
      } else {
        const g = ctx.createLinearGradient(peakX - 55, peakY, peakX + 55, H);
        g.addColorStop(0, '#5a6065');
        g.addColorStop(0.5, '#2b343d');
        g.addColorStop(1, '#19222b');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);

        for (let i = 0; i < 32; i++) {
          const side = i % 2 === 0 ? 1 : -1;
          const t = i / 32;
          const x0 = peakX + (hash2(i, 1, seed) - 0.5) * 82 * t;
          const y0 = peakY + t * 58;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + side * 24, y0 + 32);
          ctx.lineTo(x0 - side * 10, y0 + 34);
          ctx.closePath();
          ctx.fillStyle =
            side > 0
              ? `rgba(218, 198, 168, ${0.22 + hash2(i, 3, seed) * 0.35})`
              : `rgba(18, 26, 36, ${0.38 + hash2(i, 4, seed) * 0.42})`;
          ctx.fill();
        }
      }
      ctx.restore();
    }, [variant]);

    return (
      <canvas
        ref={canvasRef}
        className="absolute left-1/2 bottom-0 -translate-x-1/2 w-[220px] h-[92px] pointer-events-none z-[1] opacity-95"
        aria-hidden="true"
      />
    );
  },
);

CardReliefPeak.displayName = 'CardReliefPeak';
