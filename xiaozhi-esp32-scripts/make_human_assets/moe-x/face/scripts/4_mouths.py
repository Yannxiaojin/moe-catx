# 嘴型：在母版的嘴上画出来（张嘴类保留母版的 ω 当上唇；撇嘴类先把 ω 抹掉再画）
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from face_lib import lum, inpaint, feather
O=np.asarray(Image.open('open_src.png').convert('RGB')).astype(float)
SKIN=np.load('skin.npy').astype(float)
BX=(520,780,730,945)  # 嘴部素材范围（1254 坐标）
x0,y0,x1,y1=BX
SS=4
CX=622.0
LINE=np.array([150,66,80.])
def aa_mask(draw_fn):
    im=Image.new('L',((x1-x0)*SS,(y1-y0)*SS),0); d=ImageDraw.Draw(im)
    P=lambda pts:[((x-x0)*SS,(y-y0)*SS) for x,y in pts]
    draw_fn(d,P)
    return np.asarray(im.resize((x1-x0,y1-y0),Image.LANCZOS)).astype(float)/255
def bez(p0,p1,p2,n=40):
    t=np.linspace(0,1,n)[:,None]; p0,p1,p2=map(np.array,(p0,p1,p2))
    return [tuple(v) for v in ((1-t)**2*p0+2*(1-t)*t*p1+t**2*p2)]
def omega_top(xl,xr):
    """ω 下沿（上唇线）在 [xl,xr] 上的 y：母版 ω 两瓣，中心 (622,808)，最低 (585,827)/(662,827)，两端 (543,803)/(701,803)。"""
    xs=np.linspace(xl,xr,60)
    def lobe(x):
        if x<CX: c,w=585.0,40.0
        else: c,w=662.0,40.0
        return 827-19*((x-c)/w)**2
    return [(x,lobe(x)+3) for x in xs]
def open_shape(w,depth,top_follow=True,flat=False):
    xl,xr=CX-w/2,CX+w/2
    top=omega_top(xl,xr) if top_follow else [(xl,818),(xr,818)]
    yb=max(t[1] for t in top)
    bot=bez((xr,top[-1][1]),(CX,yb+depth*(1.0 if not flat else 0.7)*2-((yb-top[-1][1]) if flat else 0)),(xl,top[0][1]))
    return top+bot
GRIN_W,GRIN_BOTTOM=128,922
def grin_shape(w,bottom):
    """张嘴笑：上沿沿着 ω 的两瓣，下沿是一个饱满的 U（比二次曲线圆）。"""
    xl,xr=CX-w/2,CX+w/2
    top=omega_top(xl,xr)
    yt=(top[0][1]+top[-1][1])/2
    th=np.linspace(0,np.pi,60)
    bot=[(CX+w/2*np.cos(a),yt+(bottom-yt)*np.sin(a)**0.75) for a in th]
    return top+bot
def interior(mask_open,tongue=True,tongue_y=0.72,rxf=0.33,ryf=0.55,tcol=(238,120,142.),midline=True):
    h,w=mask_open.shape
    ys,xs=np.nonzero(mask_open>0.5)
    if len(ys)==0: return np.zeros((h,w,3)),np.zeros((h,w))
    ty,by=ys.min(),ys.max()
    t=np.clip((np.arange(h)-ty)/max(by-ty,1),0,1)[:,None]
    top=np.array([70,16,32.]); bot=np.array([140,44,64.])
    rgb=top+(bot-top)*t[...,None]
    rgb=np.broadcast_to(rgb,(h,w,3)).copy()
    if tongue:
        cx=xs.mean(); cy=ty+(by-ty)*tongue_y+ (by-ty)*0.25
        rx=(xs.max()-xs.min())*rxf; ry=(by-ty)*ryf
        YY,XX=np.mgrid[0:h,0:w]
        tm=np.clip(1-np.sqrt(((XX-cx)/rx)**2+((YY-cy)/ry)**2),0,1)
        tm=np.clip(tm*6,0,1)
        tc=np.array(tcol)+np.clip(1-((XX-cx+rx*0.2)/rx)**2-((YY-cy+ry*0.5)/ry)**2,0,1)[...,None]*np.array([16,60,50.])
        rgb=rgb*(1-tm[...,None])+tc*tm[...,None]
        # 舌中线
        line=np.clip(1-np.abs(XX-cx)/1.5,0,1)*(YY>cy-ry*0.7)*tm*(0.35 if midline else 0.12)
        rgb=rgb*(1-line[...,None])+np.array([200,80,100.])*line[...,None]
    return rgb, mask_open
def stroke(pts,width):
    return aa_mask(lambda d,P: d.line(P(pts),fill=255,width=int(width*SS),joint='curve'))
def build():
    base=O[y0:y1,x0:x1].copy()
    # ω 抹掉后的嘴部（撇嘴类用）
    Lb=lum(base); bg=ndimage.median_filter(Lb,21)
    om=(bg-Lb>10)
    om[:,:]&=np.zeros_like(om)|True
    YY,XX=np.mgrid[y0:y1,x0:x1]
    om&=(YY>=798)&(YY<=842)&(XX>=536)&(XX<=708)
    om|=((YY>=806)&(YY<=826)&(np.abs(XX-CX)<16))  # 中间的粉色小三角
    om=ndimage.binary_dilation(om,iterations=3)
    noomega=inpaint(base,om)
    M={}
    def put(name,rgb,a): M[name]=(np.clip(rgb,0,255),np.clip(a,0,1))
    # 张嘴类
    # wide_open 按参考图里开心笑 / 爱心眼 / 星星眼的张嘴笑：ω 当上唇，下面一个深的 U 形大嘴（2026-10-16 yann）
    for name,(w,depth,tongue) in {'slight_open':(48,9,False),'open':(78,16,True),'smile_talk':(104,16,True),'wide_open':(GRIN_W,None,True)}.items():
        poly=grin_shape(w,GRIN_BOTTOM) if depth is None else open_shape(w,depth)
        m=aa_mask(lambda d,P: d.polygon(P(poly),fill=255))
        grin=depth is None
        # 张嘴笑：舌头更大更靠下，边缘不描深色线（参考图是柔和的粉色唇边）
        rgb,_=interior(m,tongue,0.62,0.4,0.62,(242,118,132.),False) if grin else interior(m,tongue)
        edge=np.clip(m-ndimage.binary_erosion(m>0.5,iterations=2),0,1)
        ek=0.25 if grin else 0.6
        rgb=rgb*(1-edge[...,None]*ek)+LINE*edge[...,None]*ek
        # 下唇的浅粉色反光
        lip=np.clip(ndimage.shift(m,(5 if grin else 3,0),order=1)-m,0,1)*(0.45 if grin else 0.35)
        out=base*(1-m[...,None])+rgb*m[...,None]
        out=out*(1-lip[...,None])+np.array([245,170,182.])*lip[...,None]
        put(name,out,np.maximum(m,lip))
    # 圆嘴类：ω 保留中间一段，下面一个椭圆
    for name,(rx,ry,cy,tongue) in {'o_round':(15,17,840,False),'surprise':(19,24,846,True),'yawn':(27,36,855,True)}.items():
        m=aa_mask(lambda d,P: d.ellipse(P([(CX-rx,cy-ry),(CX+rx,cy+ry)]),fill=255))
        rgb,_=interior(m,tongue,0.55)
        ring=aa_mask(lambda d,P: d.ellipse(P([(CX-rx-2,cy-ry-2),(CX+rx+2,cy+ry+2)]),outline=255,width=int(3*SS)))
        # 圆嘴时 ω 两瓣淡掉一半（嘴张开，嘴角上提不明显）
        soft=feather(om,4)*0.6
        b2=base*(1-soft[...,None])+noomega*soft[...,None]
        out=b2*(1-m[...,None])+rgb*m[...,None]
        out=out*(1-ring[...,None]*0.7)+LINE*ring[...,None]*0.7
        a=np.maximum(np.maximum(m,ring),soft)
        put(name,out,a)
    # 撇嘴类：母版自己的 ω 线条，中间两段不动，外侧两段以最低点为轴往下翻（嘴角朝下）
    om2=ndimage.binary_dilation(om,iterations=5)&(YY>=796)
    noomega2=inpaint(base,om2)
    # 毛发纹理按原来的 780–920 窗口取（嘴部范围加大后撇嘴类保持不变）
    b0=base[:920-y0]
    hp0=np.clip(b0-np.stack([ndimage.gaussian_filter(b0[...,c],2.5) for c in range(3)],-1),-8,8)
    hp=np.zeros_like(base); hp[:920-y0]=np.roll(hp0,30,axis=0)
    noom=noomega2+hp*om2[...,None]*0.8
    a_om=np.clip((lum(noomega2)-lum(base))/np.maximum(lum(noomega2)-110,1),0,1)*om2
    om_rgb=np.clip((base-(1-a_om[...,None])*noomega2)/np.maximum(a_om,1e-3)[...,None],0,255)
    hh,ww=a_om.shape
    Y,X=np.mgrid[0:hh,0:ww].astype(float)
    yb=827-y0
    for name,(s_,drop) in {'pout_sad':(1.0,0),'wide_flat':(1.6,0)}.items():
        xa=X+x0
        outer=((xa<585)|(xa>662)).astype(float)
        # 外侧列：输出 y' = 最低点 + s*(最低点 - y) → 输入 y = 最低点 - (y'-最低点)/s
        sy_=np.where(outer>0,yb-(Y-yb-drop)/s_,Y-drop*0)
        a2=ndimage.map_coordinates(a_om,[sy_,X],order=1)
        r2=np.stack([ndimage.map_coordinates(om_rgb[...,c],[sy_,X],order=1) for c in range(3)],-1)
        out=noom*(1-a2[...,None])+r2*a2[...,None]
        # 中间两段保持母版原样，只在外侧换；分界处 6px 渐变
        wo=np.clip(np.maximum((585+3-xa)/6,(xa-662+3)/6),0,1)
        out=base*(1-wo[...,None])+out*wo[...,None]
        a=np.maximum(feather(om2,4),a2)*wo
        put(name,out,a)
    return M
if __name__=='__main__':
    M=build()
    tiles=[]
    for name,(rgb,a) in M.items():
        base=O[y0:y1,x0:x1]
        im=base*(1-a[...,None])+rgb*a[...,None]
        t=Image.fromarray(im.astype('uint8')).resize(((x1-x0)*2,(y1-y0)*2),Image.LANCZOS)
        d=ImageDraw.Draw(t); d.text((4,4),name,fill=(0,0,0))
        tiles.append(t)
    W1,H1=tiles[0].size
    sh=Image.new('RGB',(W1*3,H1*3),(40,40,40))
    for i,t in enumerate(tiles): sh.paste(t,((i%3)*W1,(i//3)*H1))
    sh.save('mouth_test.png')
    np.save('mouths.npy',{'box':BX,'m':M},allow_pickle=True)
