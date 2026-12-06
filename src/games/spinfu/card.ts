// Tiny animated 230×100 Canvas 2D arcade picker card for Spin-Fu (no renderer/three imports).

export function drawCard(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  color: string,
): void {
  g.save();
  g.scale(w / 230, h / 100);

  // Game-show radial sunburst background!
  g.fillStyle = '#2c1458';
  g.fillRect(0, 0, 230, 100);

  const cx = 115;
  const cy = 54;
  const rays = 14;
  for (let i = 0; i < rays; i++) {
    const a0 = t * 0.45 + (i * Math.PI * 2) / rays;
    const a1 = a0 + Math.PI / rays;
    g.fillStyle = i % 2 === 0 ? 'rgba(255, 73, 209, 0.28)' : 'rgba(255, 216, 54, 0.18)';
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, 150, a0, a1);
    g.closePath();
    g.fill();
  }

  // Striped game-show turntable ellipse
  g.save();
  g.translate(cx, cy + 4);
  g.scale(1, 0.54);
  g.fillStyle = '#fff3fa';
  g.beginPath();
  g.arc(0, 0, 56, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = '#ffd836';
  g.stroke();

  // Spinning weapon arms (orbiting hammer + glove + tack!)
  const spin = t * 3.2;
  g.strokeStyle = '#ff3b7d';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(0, 0, 38, 0, Math.PI * 2);
  g.stroke();

  for (let i = 0; i < 3; i++) {
    const a = spin + (i * Math.PI * 2) / 3;
    const wx = Math.cos(a) * 38;
    const wy = Math.sin(a) * 38;
    g.strokeStyle = '#ffd836';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(wx, wy);
    g.stroke();

    // Chunky weapon head dot
    g.fillStyle = i === 0 ? '#ff2438' : i === 1 ? '#ffe01b' : '#4bc6ff';
    g.beginPath();
    g.arc(wx, wy, 9.5, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#1d0d36';
    g.stroke();
  }
  g.restore();

  // Center rider hub
  g.fillStyle = color || '#ff4a7e';
  g.beginPath();
  g.arc(cx, cy, 10, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 2.5;
  g.strokeStyle = '#ffffff';
  g.stroke();

  // Floating confetti dots
  const dots = ['#ff3b6b', '#ffd836', '#2de2a6', '#4bc6ff'];
  for (let i = 0; i < 8; i++) {
    const a = t * 0.9 + i * 0.8;
    const rx = 115 + Math.cos(a) * (72 + (i % 3) * 14);
    const ry = 48 + Math.sin(a * 1.3) * 34;
    g.fillStyle = dots[i % dots.length]!;
    g.fillRect(rx - 2.5, ry - 2.5, 5, 5);
  }

  g.restore();
}
