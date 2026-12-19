import type { GameModule } from '../../contracts';
import { createSim } from './sim/game';

export const module: GameModule = {
  id: 'ripcord',
  title: 'RIPCORD',
  accent: '#ff405e',
  tags: ['intervals', 'sprint'],
  blurb:
    '12 minutes to slay the Archbishop. Pedal to slash, rig your soul wheel with the paddles and unleash your giant shadow with A.',
  createSim,
  async loadRenderer() {
    const { Renderer } = await import('./render/renderer');
    return new Renderer();
  },
  drawCard(g, w, h, t) {
    g.save();
    g.fillStyle = '#250f31';
    g.fillRect(0, 0, w, h);
    g.translate(w / 2, h / 2);
    g.scale(h, h);
    g.fillStyle = '#ff3d56';
    g.beginPath();
    g.arc(0, 0, 0.44, 0, 7);
    g.fill();
    g.strokeStyle = '#ffcc78';
    g.lineWidth = 0.012;
    for (let i = 0; i < 12; i++) {
      g.save();
      g.rotate((i * Math.PI) / 6 + t * 0.3);
      g.strokeRect(-0.025, 0.38, 0.05, 0.12);
      g.restore();
    }
    g.fillStyle = '#fff1cd';
    g.beginPath();
    g.moveTo(-0.26, 0.39);
    g.lineTo(-0.04, -0.36);
    g.lineTo(0.31, 0.16);
    g.fill();
    g.fillStyle = '#160c23';
    g.beginPath();
    g.moveTo(-0.11, 0.33);
    g.lineTo(0.066, -0.12);
    g.lineTo(0.24, 0.17);
    g.fill();
    g.fillStyle = '#ff375b';
    g.fillRect(0.03, 0.065, 0.17, 0.035);
    g.restore();
  },
};
