# 第二步：从母版拆出眼睛各层（眼白底、虹膜、高光、上睫毛线、闭眼弧线）和眉毛
import json, numpy as np
from PIL import Image
from scipy import ndimage
from face_lib import *
O=np.asarray(Image.open('open_src.png').convert('RGB')).astype(float)
Cm=np.asarray(Image.open('closed_src.png').convert('RGB')).astype(float)
SKIN=np.load('skin.npy').astype(float)
zone_d,arc_d,brow_d=np.load('masks.npy')
geo=json.load(open('geo.json'))
LO,LC,LS=lum(O),lum(Cm),lum(SKIN)
H=W=1254
YY,XX=np.mgrid[0:H,0:W]
layers={}
def unpremul(src, bg, a):
    a3=np.maximum(a,1e-3)[...,None]
    return np.clip((src-(1-a[...,None])*bg)/a3,0,255)
for s in 'lr':
    g=geo[s]; x0,x1=g['x0'],g['x1']; U=np.array(g['U']); B=np.array(g['B']); C=np.array(g['C'])
    cx,cy,R=g['iris']
    xi=np.clip(XX-x0,0,len(U)-1)
    inx=(XX>=x0)&(XX<=x1)
    Uf=np.where(inx,U[xi],1e9); Bf=np.where(inx,B[xi],-1e9)
    opening=(YY>Uf)&(YY<Bf)
    dist=np.hypot(XX-cx,YY-cy)
    # —— 虹膜：圆盘，顶部被睫毛挡住的部分按同一半径、最近的可见角度补齐
    vis=(dist<=R+1)&(YY>Uf+3)
    ang=np.arctan2(YY-cy,XX-cx)
    iris=O.copy()
    hid=(dist<=R+2)&~vis
    # 每个半径环：把不可见像素映射到可见范围内最近的角度
    hy,hx=np.nonzero(hid)
    vy,vx=np.nonzero(vis)
    va=np.arctan2(vy-cy,vx-cx); vr=np.hypot(vx-cx,vy-cy)
    ha=np.arctan2(hy-cy,hx-cx); hr=np.hypot(hx-cx,hy-cy)
    # 可见角度范围：顶部不可见，按半径分桶求每个桶的可见角度极值
    for rb in range(0,int(R)+4,3):
        m=(hr>=rb)&(hr<rb+3); mv=(vr>=rb-1)&(vr<rb+4)
        if not m.any() or not mv.any(): continue
        # 顶部是 -pi/2 附近；可见角在 [-pi/2+d1 ...] 两侧。把隐藏像素映射到同侧最近可见角
        aa=va[mv]; left=aa[aa<-np.pi/2]; right=aa[aa>=-np.pi/2]
        lim_l=left.max() if len(left) else -np.pi; lim_r=right.min() if len(right) else 0
        a=ha[m]
        tgt=np.where(a<-np.pi/2, np.minimum(a,lim_l), np.maximum(a,lim_r))
        sx=np.clip(np.round(cx+hr[m]*np.cos(tgt)).astype(int),0,W-1); sy=np.clip(np.round(cy+hr[m]*np.sin(tgt)).astype(int),0,H-1)
        iris[hy[m],hx[m]]=O[sy,sx]
    disc=dist<=R+2
    # 高光：虹膜内很亮的小块，单独一层
    hl=disc&(O.min(2)>238)&(dist<R-4)
    hl=ndimage.binary_dilation(hl,iterations=2)
    iris_clean=inpaint(iris,hl)
    a_hl=np.clip((lum(O)-lum(iris_clean))/120,0,1)*hl
    hl_rgb=unpremul(O,iris_clean,a_hl)
    a_iris=np.clip(R+1.5-dist,0,1)
    # —— 眼白底：虹膜区域用周围眼白补齐（顶部睫毛线的暗色会自然形成眼皮阴影）
    sm=ndimage.binary_dilation(disc,iterations=3)&opening
    bg_mask=ndimage.binary_dilation(opening,iterations=6)
    eye_bg=inpaint(O,sm)
    # 眼白补齐后加一点上方阴影（与原图眼白顶部一致的渐变）
    # —— 上睫毛线：U 以上 70px 内、和底图不同的暗部（含睫毛），U 往下 2px 截止
    band=(YY>Uf-75)&(YY<=Uf+2)&inx
    # 外眼角睫毛可能伸出 x 范围：左右各扩 40px
    ext=np.zeros_like(band)
    for xx in range(x0-45,x0):
        ext[int(U[0])-75:int(U[0])+25,xx]=True
    for xx in range(x1+1,x1+46):
        ext[int(U[-1])-75:int(U[-1])+25,xx]=True
    region=(band|ext)&ndimage.binary_dilation(zone_d,iterations=4)
    a_l=np.clip((LS-LO)/np.maximum(LS-25,1),0,1)
    a_l=np.where(region,a_l,0)
    a_l[(YY>Uf-6)&(YY<=Uf+2)&inx]=1  # 线本体不透明
    a_l=a_l*np.clip(Uf+3-YY,0,1)  # 底边 1px 软边
    a_l=ndimage.gaussian_filter(a_l,0.6)*(region|((YY>Uf-6)&(YY<=Uf+2)&inx))
    a_l[a_l<0.03]=0
    lash_rgb=unpremul(O,SKIN,a_l)
    # —— 闭眼弧线：闭眼母版里比底图暗的部分
    a_c=np.clip((LS-LC)/np.maximum(LS-25,1),0,1)*ndimage.binary_dilation(arc_d,iterations=2)
    a_c=a_c*(XX>=x0-60)*(XX<=x1+60)
    a_c[a_c<0.03]=0
    arc_rgb=unpremul(Cm,SKIN,a_c)
    layers[s]=dict(iris=(iris_clean,a_iris),hl=(hl_rgb,a_hl),bg=(eye_bg,opening.astype(float)),lash=(lash_rgb,a_l),arc=(arc_rgb,a_c))
# —— 眉毛
a_b=np.clip((SKIN[...,2]-O[...,2])/np.maximum(SKIN[...,2]-85,1),0,1)*brow_d
a_b[a_b<0.04]=0
brow_rgb=unpremul(O,SKIN,a_b)
np.save('layers.npy',{'layers':layers,'brow':(brow_rgb,a_b)},allow_pickle=True)
# 检查：底图 + 全部睁眼层 应 ≈ 母版
def over(dst,rgb,a): return dst*(1-a[...,None])+rgb*a[...,None]
rec=SKIN.copy()
for s in 'lr':
    L=layers[s]
    op=L['bg'][1]
    rec=over(rec,L['bg'][0],op)
    rec=over(rec,L['iris'][0],L['iris'][1]*op)
    rec=over(rec,L['hl'][0],L['hl'][1]*op)
    rec=over(rec,L['lash'][0],L['lash'][1])
rec=over(rec,brow_rgb,a_b)
d=np.abs(rec-O).max(2)
print('reconstruct open: mean',d.mean().round(2),'px>20',(d>20).sum(),'px>40',(d>40).sum())
recC=SKIN.copy()
for s in 'lr': recC=over(recC,layers[s]['arc'][0],layers[s]['arc'][1])
recC=over(recC,brow_rgb,a_b)
dc=np.abs(recC-Cm).max(2); dc[~zone_d]=0
print('reconstruct closed (eye zone): mean',dc[zone_d].mean().round(2),'px>20',(dc>20).sum())
Image.fromarray(np.clip(rec,0,255).astype('uint8')).crop((250,400,1010,880)).save('rec_open.png')
Image.fromarray(np.clip(np.abs(rec-O)*4,0,255).astype('uint8')).crop((250,400,1010,880)).save('rec_diff.png')
Image.fromarray(np.clip(recC,0,255).astype('uint8')).crop((250,400,1010,880)).save('rec_closed.png')
