// 检查视图：在设备画面的副本上画出每个模块的区域框、支点、z 值、视线向量和脏区。
// 设备画面本身（左边的圆屏）上不画任何调试内容。
import type { AssetStore } from '../engine/assets';
import type { Renderer } from '../engine/renderer';
import type { AvatarState, RigModule } from '../engine/types';

export interface InspectorOptions { regions: boolean; pivots: boolean; dirty: boolean; dim: boolean }

export function moduleReadiness(store: AssetStore, m: RigModule) {
  const names = new Set(m.sprites.map((s) => s.name));
  const files = store.manifest.filter((f) => names.has(f.sprite));
  const ready = files.filter((f) => store.has(f.sprite, f.frame)).length;
  return { ready, total: files.length };
}

export function drawInspector(ctx: CanvasRenderingContext2D, device: HTMLCanvasElement, r: Renderer, st: AvatarState, opt: InspectorOptions) {
  const S = ctx.canvas.width / 360;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.globalAlpha = opt.dim ? 0.45 : 1;
  ctx.drawImage(device, 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#444';
  ctx.beginPath();
  ctx.arc(180 * S, 180 * S, 180 * S - 0.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = `${Math.round(5 * S)}px ui-monospace, Menlo, monospace`;
  ctx.lineWidth = 1;

  if (opt.regions) {
    for (const m of r.store.rig.modules) {
      const { ready, total } = moduleReadiness(r.store, m);
      const color = r.store.mode === 'master' ? '#888' : ready === 0 ? '#888' : ready < total ? '#e0a030' : '#38c172';
      const [x0, y0, x1, y1] = m.region;
      ctx.strokeStyle = color;
      ctx.setLineDash(ready === 0 || r.store.mode === 'master' ? [3, 3] : []);
      ctx.strokeRect(x0 * S + 0.5, y0 * S + 0.5, (x1 - x0) * S, (y1 - y0) * S);
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillText(`z${m.z} ${m.name}${m.sublayer ? '/' + m.sublayer : ''}`, x0 * S + 2, y0 * S + 5 * S);
    }
  }
  if (opt.pivots) {
    ctx.strokeStyle = '#ff4fd8';
    for (const m of r.store.rig.modules) {
      const [px, py] = m.pivot;
      ctx.beginPath();
      ctx.moveTo(px * S - 4, py * S); ctx.lineTo(px * S + 4, py * S);
      ctx.moveTo(px * S, py * S - 4); ctx.lineTo(px * S, py * S + 4);
      ctx.stroke();
    }
    // 视线向量（从虹膜中心出发，放大 4 倍便于观察）
    const A = r.spec.anchors, gx = st.num['eye.gx'] ?? 0, gy = st.num['eye.gy'] ?? 0;
    ctx.strokeStyle = '#4fc3ff';
    ctx.lineWidth = 2;
    for (const k of ['EYE_L_IRIS', 'EYE_R_IRIS']) {
      const [cx, cy] = A[k].center;
      ctx.beginPath();
      ctx.moveTo(cx * S, cy * S);
      ctx.lineTo((cx + gx * 4) * S, (cy + gy * 4) * S);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }
  if (opt.dirty) {
    ctx.strokeStyle = '#ff3b3b';
    ctx.fillStyle = 'rgba(255,59,59,0.12)';
    for (const b of r.stats.dirty) {
      ctx.fillRect(b[0] * S, b[1] * S, (b[2] - b[0]) * S, (b[3] - b[1]) * S);
      ctx.strokeRect(b[0] * S + 0.5, b[1] * S + 0.5, (b[2] - b[0]) * S, (b[3] - b[1]) * S);
    }
  }
  ctx.restore();
}
