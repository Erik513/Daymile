/** A short confetti burst on a full-screen canvas. No library; skipped when the system asks for reduced motion. */
import { preferences } from '../core/preferences.mjs';

const COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#db2777', '#7c3aed', '#0d9488', '#ef4444'];
const DURATION_MS = 2600;

export function celebrate() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const context = canvas.getContext('2d');
  const scale = window.devicePixelRatio || 1;
  const resize = () => {
    canvas.width = innerWidth * scale;
    canvas.height = innerHeight * scale;
    context.setTransform(scale, 0, 0, scale, 0, 0);
  };
  resize();

  // Two cannons from the lower corners plus a light rain from the top.
  const pieces = [];
  const burst = (x, y, angle, count) => {
    for (let i = 0; i < count; i++) {
      const direction = angle + (Math.random() - 0.5) * 0.9;
      const speed = 9 + Math.random() * 9;
      pieces.push({
        x, y, vx: Math.cos(direction) * speed, vy: Math.sin(direction) * speed,
        size: 6 + Math.random() * 6, rotation: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 0.35,
        color: COLORS[i % COLORS.length], shape: i % 3
      });
    }
  };
  burst(0, innerHeight, -Math.PI / 3, 70);
  burst(innerWidth, innerHeight, -Math.PI * 2 / 3, 70);
  for (let i = 0; i < 50; i++) {
    pieces.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.4, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3,
      size: 5 + Math.random() * 5, rotation: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 0.3, color: COLORS[i % COLORS.length], shape: i % 3 });
  }

  const start = performance.now();
  const frame = (time) => {
    const elapsed = time - start;
    context.clearRect(0, 0, innerWidth, innerHeight);
    context.globalAlpha = Math.max(0, 1 - Math.max(0, elapsed - DURATION_MS * 0.7) / (DURATION_MS * 0.3));
    for (const piece of pieces) {
      piece.vy += 0.32;
      piece.vx *= 0.985;
      piece.x += piece.vx;
      piece.y += piece.vy;
      piece.rotation += piece.spin;
      context.save();
      context.translate(piece.x, piece.y);
      context.rotate(piece.rotation);
      context.fillStyle = piece.color;
      if (piece.shape === 0) context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
      else if (piece.shape === 1) {
        context.beginPath();
        context.arc(0, 0, piece.size / 2.5, 0, Math.PI * 2);
        context.fill();
      } else context.fillRect(-piece.size / 4, -piece.size / 2, piece.size / 2, piece.size);
      context.restore();
    }
    if (elapsed < DURATION_MS) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
  if (preferences().vibrate) navigator.vibrate?.(60);
}
