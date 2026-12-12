import { clamp, ease } from './easing';

// 两眼共用仿真时钟。四格由左至右蓄满，再一起淡回第一格；它们不代表硬件剩余电量。
export const CHARGE_PERIOD = 2400;

export function drawChargingEye(
  ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, amount: number, elapsed: number,
) {
  if (amount < 0.001) return;
  const phase = elapsed % CHARGE_PERIOD;
  const ramp = (from: number, to: number) => ease('easeInOutSine', (phase - from) / (to - from));
  const full = ramp(1350, 1690) * (1-ramp(1860, 2240));
  const reset = 1-ramp(2050, 2380);
  const alpha = ctx.globalAlpha * clamp(amount, 0, 1);
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(radius/28, radius/28);
  ctx.beginPath();
  ctx.arc(0, 0, 27.7, 0, Math.PI*2);
  ctx.clip();

  // 保留原虹膜边缘的纹理和反光，中心留出深色瞳孔，衬托浅色电池。
  const iris = ctx.createRadialGradient(0, 1, 3, 0, 0, 27.7);
  iris.addColorStop(0, '#041733');
  iris.addColorStop(.48, '#052846');
  iris.addColorStop(.7, '#067179c9');
  iris.addColorStop(.88, '#0affc580');
  iris.addColorStop(1, '#19dbd500');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = iris;
  ctx.fillRect(-28,-28,56,56);

  const scale = .76 + .24*ease('easeOutBack', amount);
  ctx.scale(scale, scale);
  const box = (x:number,y:number,w:number,h:number,r:number) => {
    ctx.beginPath();
    ctx.roundRect(x,y,w,h,r);
  };
  // 圆角电池外壳、右侧正极及逐格点亮的绿芯。
  ctx.shadowColor = '#29ffcd';
  ctx.shadowBlur = 4 + 5*full;
  ctx.fillStyle = '#b4fff2';
  box(16.6,-4,3.6,8,1.6);
  ctx.fill();
  box(-18.2,-9.6,33.6,19.2,4.1);
  ctx.fillStyle = '#06243d';
  ctx.fill();
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = '#d8fff7';
  ctx.stroke();
  ctx.shadowBlur = 0;
  const light = ctx.createLinearGradient(0,-6.7,0,6.7);
  light.addColorStop(0,'#ceffb6');
  light.addColorStop(.36,'#6dffae');
  light.addColorStop(1,'#10ebba');
  for (let i=0; i<4; i++) {
    box(-15.3+i*7.25,-6.5,6,13,1.4);
    ctx.globalAlpha=alpha;
    ctx.fillStyle='#205065';
    ctx.fill();
    const power=i===0?1:ramp(i*420,i*420+220)*reset;
    ctx.globalAlpha=alpha*power;
    ctx.fillStyle=light;
    ctx.fill();
  }

  // 金色闪电穿过电池轮廓，深色描边在满格时仍能分辨。
  ctx.globalAlpha=alpha;
  ctx.save();
  ctx.translate(-1.4,0);
  ctx.scale(.88+full*.06,.94+full*.06);
  ctx.beginPath();
  ctx.moveTo(2,-14.2);
  ctx.lineTo(-7,1.5);
  ctx.lineTo(-1.2,1.5);
  ctx.lineTo(-3.9,14.2);
  ctx.lineTo(7.4,-2.2);
  ctx.lineTo(1.8,-2.2);
  ctx.lineTo(5.8,-14.2);
  ctx.closePath();
  ctx.lineJoin='round';
  ctx.lineWidth=2.5;
  ctx.strokeStyle='#08334a';
  ctx.stroke();
  const bolt=ctx.createLinearGradient(0,-13,0,13);
  bolt.addColorStop(0,'#fffde2');
  bolt.addColorStop(.46,'#ffec64');
  bolt.addColorStop(1,'#ffb32e');
  ctx.fillStyle=bolt;
  ctx.fill();
  ctx.restore();

  // 满格时两点星芒依次亮起，保留上眼睑附近的自然高光。
  function gleam(dx:number,dy:number,r:number) {
    ctx.beginPath();
    ctx.moveTo(dx,dy-r);
    ctx.quadraticCurveTo(dx,dy,dx+r*.8,dy);
    ctx.quadraticCurveTo(dx,dy,dx,dy+r);
    ctx.quadraticCurveTo(dx,dy,dx-r*.8,dy);
    ctx.quadraticCurveTo(dx,dy,dx,dy-r);
    ctx.fillStyle='#eefff9';
    ctx.fill();
  }
  gleam(-11,-15.4,2.1+2.3*full);
  gleam(10.4,15.8,1.7+3*ramp(1520,1830)*(1-ramp(1890,2330)));
  ctx.restore();
}
