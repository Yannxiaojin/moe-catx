# 第三步：导出预览/设备用的素材（2× = 720 分辨率）和几何数据（360 坐标）
import json, os, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage
from scipy.optimize import least_squares
from face_lib import inpaint
OUT=os.environ.get('FACE_OUT','out_face')
os.makedirs(OUT,exist_ok=True)
K=1254/360.0       # 母版像素 / 屏幕像素
S2=720/1254.0      # 母版 → 2× 素材
SKIN=np.load('skin.npy').astype(float)
D=np.load('layers.npy',allow_pickle=True).item()
MO=np.load('mouths.npy',allow_pickle=True).item()
geo=json.load(open('geo.json'))
O_SRC=np.asarray(Image.open('open_src.png').convert('RGB')).astype(float)
VAR=np.load('variants.npy',allow_pickle=True).item() if os.path.exists('variants.npy') else {}
meta={'scale':2,'note':'素材为 2×（720）分辨率；坐标均为 360 屏幕坐标','eyes':{},'brows':{},'mouths':{}}
def save_rgba(name,rgb,a,box):
    """box=(x0,y0,x1,y1) 母版坐标，导出该范围的 2× 图，返回 360 坐标的位置和大小。"""
    x0,y0,x1,y1=box
    # 对齐到 360 网格的整数像素边界，方便设备端
    X0,Y0=int(np.floor(x0/K)),int(np.floor(y0/K)); X1,Y1=int(np.ceil(x1/K)),int(np.ceil(y1/K))
    bx0,by0,bx1,by1=[int(round(v*K)) for v in (X0,Y0,X1,Y1)]
    w2,h2=(X1-X0)*2,(Y1-Y0)*2
    # 预乘后按浮点逐通道缩放（不用 RGBA 模式：PIL 会再预乘一次，半透明的软边颜色被量化成接近黑色，软边外圈出现一道暗线）
    a_=a[by0:by1,bx0:bx1]; pre=[rgb[by0:by1,bx0:bx1,c]*a_ for c in range(3)]+[a_]
    rs=lambda ch: np.asarray(Image.fromarray(ch.astype(np.float32),'F').resize((w2,h2),Image.LANCZOS)).astype(float)
    p=np.dstack([rs(ch) for ch in pre]); al=np.clip(p[...,3:4],0,1); p[...,3]=al[...,0]*255
    rgbo=np.where(al>0.004,np.clip(p[...,:3],0,None)/np.maximum(al,1e-3),0)
    Image.fromarray(np.dstack([np.clip(rgbo,0,255),p[...,3]]).astype('uint8'),'RGBA').save(f'{OUT}/{name}.png',optimize=True)
    return {'file':f'{name}.png','x':X0,'y':Y0,'w':X1-X0,'h':Y1-Y0}
def bbox(a,pad=4):
    ys,xs=np.nonzero(a>0.004); return (xs.min()-pad,ys.min()-pad,xs.max()+pad+1,ys.max()+pad+1)
# 底图
# 底图直接导出 360（与 master_360.png 同样的缩放方式，身体逐像素和母版一致）
sk=np.asarray(Image.fromarray(np.clip(SKIN,0,255).astype('uint8')).resize((360,360),Image.LANCZOS)).astype(float)
# 脸部（眼区、眉毛）以外直接用 step02 的 master_360.png，保证身体、耳朵、轮廓和母版逐像素相同
M360=np.asarray(Image.open(os.environ.get('MASTER360','../../../../../../mnt/project-files/paopao/step02/master_360.png')).convert('RGB')).astype(float)
zone_d,arc_d,brow_d=np.load('masks.npy')
zm=np.asarray(Image.fromarray(((zone_d|brow_d)*255).astype('uint8')).resize((360,360),Image.BILINEAR)).astype(float)/255
zm=np.clip(ndimage.maximum_filter(zm,5),0,1); zm=ndimage.gaussian_filter(zm,1.2)[...,None]
Image.fromarray(np.clip(sk*zm+M360*(1-zm),0,255).astype('uint8')).save(f'{OUT}/skin.png',optimize=True)
meta['skin']={'file':'skin.png'}
def radial_warp(rgb,a,cx,cy,R,rp,kp):
    """瞳孔放大/缩小：半径 rp 处映射到 rp*kp，外圈线性压缩，虹膜外沿不动。"""
    H,W=a.shape; YY,XX=np.mgrid[0:H,0:W].astype(float)
    r=np.hypot(XX-cx,YY-cy)+1e-6
    rpk=rp*kp
    rin=np.where(r<rpk,r/kp,rp+(r-rpk)*(R-rp)/(R-rpk))
    rin=np.where(r>R,r,rin)
    sx=cx+(XX-cx)*rin/r; sy=cy+(YY-cy)*rin/r
    a2=ndimage.map_coordinates(a,[sy,sx],order=1)
    r2=np.stack([ndimage.map_coordinates(rgb[...,c],[sy,sx],order=1) for c in range(3)],-1)
    return r2,a2
TH=np.deg2rad(np.arange(0,360,0.5))
def iris_edge(g):
    """眼珠真实外沿（含外圈深色描边）：每个方向离 geo 圆心多远。眼珠不是正圆（偏高的椭圆），
    原来按 geo 正圆切，有的方向切进了眼白、有的方向把描边留在了眼白上，眼珠一动就和描边分开（2026-10-16 yann）。
    看得见的方向用实测的描边外沿，被眼皮挡住的方向用拟合的椭圆。"""
    cx,cy,R=g['iris']; U=np.array(g['U']); B=np.array(g['B']); x0=g['x0']
    rs=np.arange(R-25,R+16,0.5)
    X=cx+np.cos(TH)[:,None]*rs; Y=cy+np.sin(TH)[:,None]*rs
    px=np.stack([ndimage.map_coordinates(O_SRC[...,c],[Y,X],order=1) for c in range(3)],-1)
    irisy=(px.max(-1)-px.min(-1)>45)|(px.mean(-1)<130)   # 虹膜（颜色饱和）或描边（暗）
    xi=np.clip(np.round(X-x0).astype(int),0,len(U)-1)
    inside=(X>=x0)&(X<x0+len(U))&(Y>U[xi]+3)&(Y<B[xi]-3)
    meas=np.full(len(TH),np.nan)
    for i in range(len(TH)):
        for k in range(6,len(rs)-7):
            if irisy[i,k-6:k+1].all() and inside[i,k:k+7].all() and not irisy[i,k+1:k+7].any():
                meas[i]=rs[k]+0.5; break
    ok=~np.isnan(meas); P=np.c_[cx+np.cos(TH[ok])*meas[ok],cy+np.sin(TH[ok])*meas[ok]]
    def res(p):
        xc,yc,a,b=p; return (np.hypot((P[:,0]-xc)/a,(P[:,1]-yc)/b)-1)*min(a,b)
    xe,ye,a,b=least_squares(res,[cx,cy,R,R],loss='soft_l1',f_scale=1.5).x
    ux,uy=np.cos(TH)/a,np.sin(TH)/b; ox,oy=(cx-xe)/a,(cy-ye)/b
    A_=ux*ux+uy*uy; B_=2*(ox*ux+oy*uy); C_=ox*ox+oy*oy-1
    model=(-B_+np.sqrt(B_*B_-4*A_*C_))/(2*A_)
    # 看得见的方向按实测修正（离群的不要），修正量往看不见的方向平滑减到 0
    d=meas-model; good=ok&(np.abs(d)<4)
    kern=np.exp(-0.5*(np.arange(-60,61)/12.0)**2)
    conv=lambda v: ndimage.convolve1d(v,kern,mode='wrap')
    re=model+conv(np.where(good,d,0))/(conv(good.astype(float))+0.3)
    print(f"  eye edge: ellipse c=({xe:.1f},{ye:.1f}) a={a:.1f} b={b:.1f}; measured {good.sum()}/{len(TH)} dirs; re-R {np.min(re-R):+.1f}..{np.max(re-R):+.1f}")
    return re
def polar(g,re,shape=(1254,1254)):
    cx,cy,_=g['iris']; H,W=shape; YY,XX=np.mgrid[0:H,0:W].astype(float)
    r=np.hypot(XX-cx,YY-cy); ang=np.mod(np.arctan2(YY-cy,XX-cx),2*np.pi)
    return r,ang,np.interp(ang,np.r_[TH,2*np.pi],np.r_[re,re[0]])
def eyeball(src,g,re,margin=4,keep=1,opening=None):
    """整颗眼珠：被眼皮挡住的部分，按“同一相对半径（到外沿的比例）”在两侧看得见的方向之间插值补齐，
    外圈描边也一起补完整。眼珠往哪边移，露出来的都是完整的眼珠，不会带着眼白或眼皮。看得见的像素保持原样。"""
    cx,cy,R=g['iris']; U=np.array(g['U']); B=np.array(g['B']); x0=g['x0']; n=len(TH)
    H,W=src.shape[:2]; YY,XX=np.mgrid[0:H,0:W].astype(float)
    xi=np.clip(XX.astype(int)-x0,0,len(U)-1); inx=(XX>=x0)&(XX<x0+len(U))
    # 看得见 = 在睁眼开口里、离眼眶边至少 margin 像素（按真实距离算，内外眼角那种陡的眼眶边也不会把眼线算进来）
    # opening：表情图自己的眼睛开口（眼皮位置和母版不同时传进来），默认用母版的上下眼线
    dist_in=ndimage.distance_transform_edt((YY>U[xi])&(YY<B[xi])&inx if opening is None else opening)
    seen_m=dist_in>margin
    STEP=0.004; rho=np.arange(0,1.08,STEP)
    X=cx+np.cos(TH)[:,None]*re[:,None]*rho; Y=cy+np.sin(TH)[:,None]*re[:,None]*rho
    vis=ndimage.map_coordinates(seen_m.astype(float),[Y,X],order=1)>0.99
    P=np.stack([ndimage.map_coordinates(src[...,c],[Y,X],order=1) for c in range(3)],-1)
    last=None
    for j in range(len(rho)):
        v=vis[:,j]
        if not v.any():
            if last is not None: P[:,j]=P[:,last]
            continue
        last=j
        if v.all(): continue
        idx=np.nonzero(v)[0]; ext=np.r_[idx-n,idx,idx+n]
        for c in range(3): P[:,j,c]=np.interp(np.arange(n),ext,np.tile(P[idx,j,c],3))
    # 补出来的外沿（看不见的方向）用描边本身的颜色一直延伸出去，软边只靠透明度，不带进外面的眼白或眼皮颜色
    j_in=np.searchsorted(rho,1-2.0/re.mean()); P[:,j_in+1:]=P[:,j_in:j_in+1]
    P=np.concatenate([P,P[:1]],0)
    r,ang,rei=polar(g,re,src.shape[:2])
    region=r<rei+3; out=src.copy()
    ti=ang[region]/np.deg2rad(0.5); rj=(r[region]/rei[region])/STEP
    fill=np.stack([ndimage.map_coordinates(P[...,c],[ti,rj],order=1,mode='nearest') for c in range(3)],-1)
    # 原样保留的像素：开口里离眼眶边超过 keep 像素（补图取样用更保守的 margin），睁眼不动时和母版一致
    out[region]=np.where((dist_in>keep)[region][:,None],src[region],fill)
    return out,np.clip(rei+1-r,0,1)
OWN_FIT={}  # 左眼量出的特效眼珠（横, 竖, 倾斜），右眼拿来约束
def own_iris(img,g,opening=None,prior=None,red=False,purple=False):
    """表情图里自己的眼珠（大小、位置都和母版不同，如发呆：小一圈、看向右上）。
    按颜色圈出眼珠（偏蓝紫或很暗、不是棕色睫毛），拟合外沿（可以斜的椭圆），被睫毛挡住的部分用 eyeball 补齐，
    再平移到母版眼珠中心。返回 (rgb, a, 偏移)，偏移 = 图里眼珠中心 - 母版眼珠中心（母版像素）。"""
    cx,cy,R=g['iris']; H,W=img.shape[:2]; YY,XX=np.mgrid[0:H,0:W].astype(float)
    lum=img.mean(2); bgc=img[...,2]-img[...,1]; rb=img[...,0]-img[...,2]
    irisy=(bgc>18)|((lum<90)&(rb<10))
    if red:  # 红眼珠（低电量）：开口里很红或很暗的都算眼珠。先限在开口里：黑睫毛在眼角连着下眼线，圈成一圈会把眼白也填进来
        irisy=((img[...,1]/np.maximum(img[...,0],1)<0.45)|(lum<60))&(opening if opening is not None else True)
    near=np.hypot(XX-cx,YY-cy)<R*(1.15 if red else 1.6)   # 红眼珠和母版一样大；内眼角的深红眼线也是暗的，离远了会被当成眼珠
    if purple:  # 紫粉色螺旋眼珠（眩晕）：腮红也偏蓝（B-G 约 24），右眼眼珠下沿和腮红连成一片。眼珠里蓝不比红少，腮红红明显多于蓝
        irisy&=rb<15
    lab,k=ndimage.label(irisy&near); sz=ndimage.sum(np.ones_like(lum),lab,range(1,k+1))
    m=ndimage.binary_fill_holes(lab==int(np.argmax(sz))+1)
    # 眼睛开口 = 眼珠 + 和它连着的眼白（浅、不偏粉）
    sclera=(lum>140)&(bgc<18)&(rb<30)&near
    op_given=opening is not None
    if op_given: m&=opening; op_in=ndimage.binary_erosion(opening,iterations=5)   # 眼珠只算开口里的（睫毛线下面的暗色不是眼珠）
    else:
        lab2,_=ndimage.label(ndimage.binary_closing(m|sclera,iterations=2))
        opening=ndimage.binary_fill_holes(lab2==lab2[int(cy),int(cx)] if lab2[int(cy),int(cx)] else m)
    ys,xs=np.nonzero(m); c0=(xs.mean(),ys.mean())
    def edge(c):
        rs=np.arange(10,R*1.6,0.5)
        X=c[0]+np.cos(TH)[:,None]*rs; Y=c[1]+np.sin(TH)[:,None]*rs
        inside=ndimage.map_coordinates(m.astype(float),[Y,X],order=0)>0.5
        last=np.array([np.nonzero(row)[0].max() if row.any() else 0 for row in inside])
        r=rs[last]+0.5
        # 外面 5px 是眼白（亮）＝真的外沿；是睫毛（暗）＝被挡住。
        # 给了开口时还要在开口里（困困：眼皮压得低、睫毛线细，眼珠顶上 5px 外已经是白毛，只看亮度会当成外沿，拟合出扁的眼珠）
        bx=c[0]+np.cos(TH)*(r+5); by=c[1]+np.sin(TH)*(r+5)
        if op_given:  # 开口按睫毛线给出时：外面 5px 还在开口里、又不是眼珠＝眼白（眼皮下的眼白有阴影，不一定亮）
            # 开口先往里收 5px：困困右眼眼珠右上角和睫毛线之间有一窄条既不算眼珠也不算睫毛，斜着射出去落在这条里会当成看得见的边，拟合出扁的眼珠
            true=(ndimage.map_coordinates(op_in.astype(float),[by,bx],order=1)>0.5)&(ndimage.map_coordinates(m.astype(float),[by,bx],order=0)<0.5)
        else: true=ndimage.map_coordinates(lum,[by,bx],order=1)>150
        return r,true
    r0,t0=edge(c0)
    P=np.c_[c0[0]+np.cos(TH)*r0,c0[1]+np.sin(TH)*r0]
    def res(p):
        xc,yc,a,b,t=p; ct,st=np.cos(t),np.sin(t)
        u=(P[:,0]-xc)*ct+(P[:,1]-yc)*st; v=-(P[:,0]-xc)*st+(P[:,1]-yc)*ct
        e=(np.hypot(u/a,v/b)-1)*min(a,b)
        # 被睫毛挡住的地方：眼珠至少到看得见的边（椭圆只能比它大，不能切进看得见的眼珠）
        out=np.where(t0,e,np.maximum(e,0)*3)
        # prior=(横, 竖, 倾斜)：只看得见一两段边时（困困右眼：上面被睫毛挡、下面被下眼睑挡）椭圆大小形状定不下来，按另一只眼的眼珠约束（画里两只眼珠一样大）
        return out if prior is None else np.append(out,[(a-prior[0])*30,(b-prior[1])*30,np.sin(t-prior[2])*300])
    xe,ye,a,b,t=least_squares(res,[c0[0],c0[1],R*0.85,R*0.85,0] if prior is None else [c0[0],c0[1],*prior],loss='soft_l1',f_scale=1.5).x
    model=1/np.sqrt((np.cos(TH-t)/a)**2+(np.sin(TH-t)/b)**2)
    meas,true=edge((xe,ye))
    d=meas-model; good=true&(np.abs(d)<4)
    kern=np.exp(-0.5*(np.arange(-60,61)/12.0)**2)
    conv=lambda v: ndimage.convolve1d(v,kern,mode='wrap')
    re=model+conv(np.where(good,d,0))/(conv(good.astype(float))+0.3)
    re=np.where(true,re,np.maximum(re,meas))
    print(f"  own iris: c=({xe:.1f},{ye:.1f}) a={a:.1f} b={b:.1f} tilt={np.degrees(t)%180:.0f}; edge seen {good.sum()}/{len(TH)}; offset ({xe-cx:+.1f},{ye-cy:+.1f})")
    own_iris.last=(a,b,t)
    g4=dict(g); g4['iris']=[xe,ye,(a+b)/2]
    ball,a_img=eyeball(img,g4,re,opening=opening)
    sh=(cy-ye,cx-xe)
    ball=np.stack([ndimage.shift(ball[...,c],sh,order=1,mode='nearest') for c in range(3)],-1)
    ball_a=np.clip(ndimage.shift(a_img,sh,order=1),0,1)
    return ball,ball_a,(xe-cx,ye-cy),a_img,float(re.mean()),opening,re
def clean_sclera(rgb,a,g,re):
    """眼珠后面的眼白：按“离上眼线多远”取周围可见眼白的颜色重画，去掉补图时带进来的暗斑和原来眼珠的描边（眼珠移开或变爱心时会露出来）。"""
    x0=g['x0']; n=len(g['U']); U=np.array(g['U']); B=np.array(g['B'])
    H,W=a.shape; YY,XX=np.mgrid[0:H,0:W].astype(float)
    xi=np.clip(XX.astype(int)-x0,0,n-1); inx=(XX>=x0)&(XX<x0+n)
    t=(YY-U[xi])/np.maximum(B[xi]-U[xi],1)
    r,_,rei=polar(g,re,a.shape)
    vis=(a>0.9)&inx&(t>0)&(t<1)&(r>rei+4)
    nb=48; bi=np.clip((t*nb).astype(int),0,nb-1); idx=np.arange(nb)
    prof=np.full((nb,3),np.nan)
    for k in range(nb):
        m=vis&(bi==k)
        if m.sum()>20: prof[k]=np.median(rgb[m],0)
    for c in range(3):
        ok=~np.isnan(prof[:,c]); prof[:,c]=np.interp(idx,idx[ok],prof[ok,c])
    prof=ndimage.gaussian_filter1d(prof,1.5,axis=0,mode='nearest')
    base=np.stack([np.interp(np.clip(t,0,1)*nb-0.5,idx,prof[:,c]) for c in range(3)],-1)
    # 横向的明暗变化（外侧更白）：可见眼白减去纵向曲线后的残差，用加权模糊从两边补进来
    res=(rgb-base)*vis[...,None]; wv=vis.astype(float)
    num=np.stack([ndimage.gaussian_filter(res[...,c],40) for c in range(3)],-1); den=ndimage.gaussian_filter(wv,40)[...,None]
    fill=base+num/np.maximum(den,1e-3)*np.clip(den/0.02,0,1)
    # 眼珠（真实外沿外 3.5px 以内）后面的眼白：用四周看得见的眼白平滑插值（拉普拉斯），眼眶以外当作按高度的眼白色。
    # 补出来的眼白和旁边的眼白颜色接得上，眼珠移开后不会露出一块灰色或原来眼珠的描边（2026-10-16 yann）
    opening=(t>0)&(t<1)&inx
    hole=(r<rei+3.5)&ndimage.binary_dilation(opening,iterations=3)
    ys,xs=np.nonzero(hole); y0,y1,x0_,x1_=ys.min()-2,ys.max()+3,xs.min()-2,xs.max()+3
    Sc=np.where(opening[...,None],rgb,fill)[y0:y1,x0_:x1_]
    out=rgb.copy(); out[y0:y1,x0_:x1_]=np.where(hole[y0:y1,x0_:x1_,None],inpaint(Sc,hole[y0:y1,x0_:x1_]),rgb[y0:y1,x0_:x1_])
    return out
def lash_defringe(lr,la,bgl,bot,x0,U):
    bg,ba=bgl; lr=lr.copy(); la=la.copy(); lum=lr.mean(2); allk=[]
    ks={}
    for i in range(len(bot)):
        if np.isnan(bot[i]): continue
        x=int(round(x0+i)); ya=max(int(U[i])-30,0); yb=int(bot[i])+1
        core=(la[ya:yb,x]>0.9)&(lum[ya:yb,x]<80)
        if core.sum()>=2: ks[i]=np.median(lr[ya:yb,x][core],0); allk.append(ks[i])
    kg=np.median(np.array(allk),0)
    for i in range(len(bot)):
        if np.isnan(bot[i]): continue
        x=int(round(x0+i)); k=ks.get(i,kg)
        for y in range(int(bot[i])+1,min(int(bot[i])+14,la.shape[0])):
            a=la[y,x]
            if a<=0 or ba[y,x]<0.5: continue   # 下面不是眼白层（眼角外的皮毛）：不动
            p=lr[y,x]; q=bg[y,x]; kq=k-q; den=float((kq*kq).sum())
            a2=a*float(((p-q)*kq).sum())/den if den>1 else a
            lr[y,x]=k; la[y,x]=float(np.clip(a2,0,a))
    return lr,la
PUPIL={30:0.8,33:0.9,36:1.0,39:1.12,42:1.25}
for s in 'lr':
    g=geo[s]; L=D['layers'][s]
    x0,x1=g['x0'],g['x1']; n=len(g['U'])
    cx,cy,R=g['iris']
    e={}
    # 上睫毛：只留深色睫毛线。母版里睫毛线和眼珠之间有一道浅色眼白边（约 2px），它和眼珠顶上的描边原来都在睫毛层里，
    # 眼皮压下或眼珠转动时会和眼珠分开（2026-10-16 yann：害羞时眼白盖住眼珠；眼珠转动时边缘分离）。
    # 现在睫毛线以下都算眼睛开口：眼白边进眼白层、描边进眼珠层，跟着各自的层走。
    # G = 每列睫毛线下沿到上眼线 U 的距离（最粗那段深色的下沿）；预览里开口上沿 = 睫毛线下沿。
    lr,la=L['lash']; lum_=lr.mean(2); U=np.array(g['U']); B=np.array(g['B']); bot=np.full(n,np.nan)
    for i in range(n):
        x=int(round(x0+i)); ya=max(int(U[i])-30,0); yb=int(U[i])+3
        dark=(la[ya:yb,x]>0.4)&(lum_[ya:yb,x]<80)
        lab,k=ndimage.label(dark)
        if k:
            sz=ndimage.sum(dark,lab,range(1,k+1)); j=int(np.argmax(sz))+1
            if sz[j-1]>=4: bot[i]=ya+np.nonzero(lab==j)[0].max()
    G=np.where(np.isnan(bot),0,np.clip(U-bot,0,8))
    G=ndimage.gaussian_filter1d(ndimage.median_filter(G,9,mode='nearest'),3,mode='nearest')
    rim_w=np.zeros_like(la)
    for i in range(n):
        x=int(round(x0+i))
        if G[i]>0.3: rim_w[:,x]=np.clip((np.arange(la.shape[0])-(U[i]-G[i])-0.5)/2,0,1)
    # 睫毛线下沿那圈软边原来带着下面浅色眼白边的颜色（偏灰粉），眼皮压下、睫毛线落到深色眼珠上时成了一道浅线（2026-10-17 yann 发呆）。
    # 按下面眼白层的颜色反推：颜色换成这列睫毛线的深棕，透明度按混合比例算，睁眼不动时叠出来和原来一样
    lr,la=lash_defringe(lr,la*(1-rim_w),L['bg'],bot,x0,U)
    e['lash']=save_rgba(f'eye_{s}_lash',lr,la,bbox(L['lash'][1]))
    # b：每列睫毛层最低那个像素（360 坐标）。表情图把眼皮压得比下眼皮还低时（困困眼角），预览把压出下眼皮的那段剪掉
    la2=np.asarray(Image.open(f"{OUT}/{e['lash']['file']}"))[...,3]
    e['lash']['b']=[round(e['lash']['y']+(np.nonzero(c>12)[0].max()+1)/2,2) if (c:=la2[:,2*j:2*j+2].max(1)).max()>12 else e['lash']['y'] for j in range(e['lash']['w'])]
    # 开口上沿提到睫毛线下沿（g2）：眼白层、眼珠层都从这里开始
    g2=dict(g); g2['U']=(U-G).tolist()
    YY_,XX_=np.mgrid[0:1254,0:1254]; xi_=np.clip(XX_-x0,0,n-1); inx_=(XX_>=x0)&(XX_<x0+n)
    op=((YY_>np.array(g2['U'])[xi_])&(YY_<B[xi_])&inx_).astype(float)
    ob=bbox(op,8)
    re=iris_edge(g2)
    src=L['iris'][0].copy(); band=(YY_>np.array(g2['U'])[xi_]-1)&(YY_<=U[xi_]+4)&inx_
    src[band]=O_SRC[band]   # 睫毛线下面这一条用母版原图（拆层时这里被当成看不见补过）
    ball,ball_a=eyeball(src,g2,re)
    e['bg']=save_rgba(f'eye_{s}_bg',clean_sclera(L['bg'][0],op,g2,re),ndimage.binary_dilation(op>0,iterations=8).astype(float),ob)
    ib=bbox(ball_a,3)   # 整颗眼珠的范围（眼珠是偏高的椭圆，比 geo 圆略大）
    e['iris']={}
    for pv,kp in PUPIL.items():
        r2,a2=radial_warp(ball,ball_a,cx,cy,R,36.0,kp)
        e['iris'][str(pv)]=save_rgba(f'eye_{s}_iris_{pv}',r2,a2,ib)
    # 高光分两张：眼珠上半那颗大白点（连同旁边的小点）hl_top，可以按表情单独往下挪（生气：眼皮压低时图里的高光画低了 4–6px）；其余小亮点 hl
    hr_,ha_=L['hl']; lab_,k_=ndimage.label(ha_>0.02)
    top_ids=[j+1 for j,c in enumerate(ndimage.center_of_mass(ha_>0.02,lab_,range(1,k_+1))) if c[0]<cy-10]
    top_m=ndimage.binary_dilation(np.isin(lab_,top_ids),iterations=3)
    # 两张用同一个范围导出（缩放的取样位置一样），叠回去和原来那张高光逐像素一致
    e['hl']=save_rgba(f'eye_{s}_hl',hr_,ha_*~top_m,bbox(ha_))
    e['hl_top']=save_rgba(f'eye_{s}_hl_top',hr_,ha_*top_m,bbox(ha_))
    e['hl_off']={name:[round(v['hl_shift'][s][0]/K,2),round(v['hl_shift'][s][1]/K,2)] for name,v in VAR.items() if 'hl_shift' in v}
    # 特效眼的眼珠（星星眼、爱心眼，取自 yann 给的整张表情图）；那两张图的眼皮位置和母版略有不同，眼眶边多留几像素当作看不见
    e['iris_fx']={name:save_rgba(f'eye_{s}_iris_{name}',eyeball(v['iris'][s][0],g2,re,margin=7,keep=7)[0],ball_a,ib) for name,v in VAR.items() if s in v['iris']}
    # 大小、位置和母版不同的眼珠（发呆）：存成以母版眼珠为中心的图，外加偏移（360 像素），预览里按特效强度移过去
    e['iris_off']={}
    for name,v in VAR.items():  # 眼珠用母版的，只按表情图里的位置偏一点（生气：略往鼻梁靠）：[dx, dy, 1]（360 像素）
        if 'iris_shift' in v: e['iris_off'][name]=[round(v['iris_shift'][s][0]/K,2),round(v['iris_shift'][s][1]/K,2),1]
    for name,v in VAR.items():
        if v.get('iris_own'):
            img=np.asarray(Image.open(v['src']).convert('RGB')).astype(float)
            # 右眼按左眼量出的眼珠形状约束（左右镜像）
            pr=OWN_FIT.get(name) if s=='r' and v.get('iris_aniso') else None
            if v.get('iris_red'):  # 红眼珠（低电量）上半被压低的眼皮挡住、内侧贴着深色眼线，看得见的边只有外侧一段，椭圆定不下来：大小形状按母版眼珠约束，只拟合位置
                pr=((re[0]+re[len(TH)//2])/2,(re[len(TH)//4]+re[3*len(TH)//4])/2,0.0)
            rgb_o,a_o,off,a_img,r_own,op_img,re_own=own_iris(img,g2,v.get('opening',{}).get(s),pr,v.get('iris_red',False),v.get('iris_purple',False))
            if s=='l': a_,b_,t_=own_iris.last; OWN_FIT[name]=(a_,b_,-t_)
            e['iris_fx'][name]=save_rgba(f'eye_{s}_iris_{name}',rgb_o,a_o,bbox(a_o,3))
            # [dx, dy, 大小]：大小 = 图里眼珠平均半径 / 母版眼珠平均半径（换表情时两颗眼珠按同一大小变过去，不会看到一大一小两颗）
            e['iris_off'][name]=[round(off[0]/K,2),round(off[1]/K,2),round(r_own/float(re.mean()),3)]
            if v.get('iris_aniso'):
                # 横竖分开缩放（困困：图里只露出下半、眼珠显得扁）：[dx, dy, 横, 竖]，母版眼珠按这个变过去，上沿跟着眼皮一起往下，中途不露出眼白
                ext=lambda r_: ((r_[0]+r_[len(TH)//2])/2,(r_[len(TH)//4]+r_[3*len(TH)//4])/2)
                (ho,vo),(hm,vm)=ext(re_own),ext(re)
                e['iris_off'][name]=[round(off[0]/K,2),round(off[1]/K,2),round(ho/hm,3),round(vo/vm,3)]
            # 眼白也用图里的：眼珠小了、挪开了，母版眼珠后面补出来的眼白（偏暗偏粉）会露出来；
            # 图里眼珠的位置用四周眼白平滑补上，图里的下眼睑（比母版高几像素）也一起带进来
            # 只补图里开口里面的眼珠：被睫毛挡住的那部分眼珠上面本来就是睫毛，保持原样。
            # 以前连睫毛一起补成了眼白，开口比图里高一点时，睫毛和眼珠之间就露出一道浅色（2026-10-17 yann 发呆）
            hole=ndimage.binary_dilation(a_img>0.01,iterations=3)&ndimage.binary_dilation(op_img,iterations=3)
            x0b,y0b,x1b,y1b=ob; sub=img[y0b:y1b,x0b:x1b]; hb=hole[y0b:y1b,x0b:x1b]
            # 眼珠贴着睫毛、眼角深色眼线的地方，补的时候边界先当成眼白，免得把深色抹进眼白里（深色像素本身保留）
            ring=ndimage.binary_dilation(hb,iterations=2)&~hb; lum_=sub.mean(2)
            ref=np.median(sub[(lum_>200)&ndimage.binary_dilation(hb,iterations=25)&~hb],0)
            sub2=sub.copy()
            # 低电量的红眼珠上面紧贴着压低的眼皮投下的暗影，本来就是暗的：边界照原样补，不当成眼白（不然眼珠和睫毛之间露出一道白缝）
            if not v.get('iris_red'): sub2[ring&(lum_<170)]=ref
            bgi=img.copy(); bgi[y0b:y1b,x0b:x1b]=np.where(hb[...,None],inpaint(sub2,hb),sub)
            # 范围比母版眼白大一圈：图里上眼皮有的地方比母版高（眼睛开得大），开口往上扩时下面也是图里的内容
            bga=ndimage.binary_dilation(op>0,iterations=30).astype(float)
            if v.get('opening',{}).get(s) is not None:
                # 开口按图里睫毛线量的（困困）：眼白只取开口里面。图里的睫毛线和上面的毛不要，
                # 不然换表情途中眼皮还没压下来时，它们半透明地叠在母版眼白上，成了一道灰线（2026-10-17）
                # 不往外扩：开口上沿紧贴图里睫毛线的软边，扩出去就把睫毛带进来，换表情途中眼白里一道斜的深线（2026-10-17 困困右眼外侧）
                bga=np.clip(ndimage.gaussian_filter(op_img.astype(float),1.0),0,1)*bga
            e.setdefault('bg_fx',{})[name]=save_rgba(f'eye_{s}_bg_{name}',bgi,bga,bbox(bga))
            if v.get('lid_img') and v.get('opening',{}).get(s) is not None:
                # 上眼皮整块用图里的：睫毛线（细、平）、外眼角那几根往外甩的睫毛、上面那道双眼皮褶。
                # 母版睫毛线粗、两头上翘，挪到图里的位置也不像（2026-10-17 yann：困困的睫毛和眼皮细节和图有差距）。
                # 范围：图里开口上沿往上 ~75px（盖过两道褶），左右各超出开口一截（外眼角睫毛），下到开口中线；开口里面不要。
                # top：每列图里开口上沿（360 坐标），预览把开口上沿提到不低于它，贴片和眼白之间不会露出一道皮肤
                lab_,k_=ndimage.label(op_img.any(0)); run=max(range(1,k_+1),key=lambda j:(lab_==j).sum())   # 只要连着的那一段（右眼外侧有一列零星的）
                cols=np.nonzero(lab_==run)[0]; ot=np.array([np.nonzero(op_img[:,x])[0].min() for x in cols],float)
                ob_=np.array([np.nonzero(op_img[:,x])[0].max() for x in cols],float)
                outer_l=s=='l'; pl,pr_=(45,15) if outer_l else (15,45)
                xa,xb=cols.min()-pl,cols.max()+pr_; xs_=np.arange(xa,xb+1)
                topc=np.interp(xs_,cols,ot); midc=np.interp(xs_,cols,(ot+ob_)/2)
                topS=ndimage.gaussian_filter1d(topc,25,mode='nearest')   # 上边界跟着开口上沿走，但抹得很平
                yA=int(topS.min())-110; yB=int(ob_.max())+4
                sub=img[yA:yB,xa:xb+1]; YYs=np.arange(yA,yB)[:,None]
                a_top=np.clip((YYs-(topS-80))/22,0,1); a_bot=np.clip((midc+6-YYs)/8,0,1)
                XXs=xs_[None,:]; a_side=np.clip((XXs-xa)/14,0,1)*np.clip((xb-XXs)/14,0,1)
                # 下沿往开口里多盖 4px：眼珠在开口边上 4px 是补出来的（eyeball margin），贴片软边和眼珠软边叠在一处时下面补出的眼白也会透出来，
                # 睫毛线下沿、眼角成了一道浅边。这 4px（屏幕上约 1px）用图里的
                op_dn=ndimage.binary_erosion(op_img,iterations=4)
                op_s=np.clip(ndimage.gaussian_filter(op_dn.astype(float),1.0),0,1)[yA:yB,xa:xb+1]
                la_=a_top*a_bot*a_side*(1-op_s)
                # 开口是按母版眼角量的，比图里的眼睛宽：两头开口里其实是图里的眼角——红棕色眼线和外面的毛。
                # 眼珠（按椭圆补全）会伸到这里，眼线补眼白时也被补掉了，眼角露出一点眼珠（2026-10-17 困困右眼内眼角）。
                # 两头 30px 里、从开口两端连过来的偏红像素（毛、眼线；眼珠偏蓝紫、眼白不红）也放进贴片，盖在眼珠上面
                rb=sub[...,0]-sub[...,2]; opz=op_img[yA:yB,xa:xb+1]
                zone=np.broadcast_to((XXs<cols.min()+30)|(XXs>cols.max()-30),opz.shape)
                cand=opz&zone&(rb>25); lab_c,_=ndimage.label(cand)
                ends=np.broadcast_to((XXs<cols.min()+4)|(XXs>cols.max()-4),opz.shape)
                corner=np.isin(lab_c,np.unique(lab_c[cand&ends&(lab_c>0)]))
                # 眼线和眼珠之间那道黑边也算眼角（不然眼珠软边叠在补出的眼白上成了一道灰边）；
                # 开口外面也带一圈图里的毛：预览开口在眼角按列插值，会多开出一丝露出眼珠
                corner|=ndimage.binary_dilation(corner,iterations=4)&opz&(sub.mean(2)<80)
                corner|=ndimage.binary_dilation(corner,iterations=6)&~opz
                la_=np.maximum(la_,np.clip(ndimage.gaussian_filter(corner.astype(float),0.7)*1.4,0,1))
                # 图里这块毛色和母版（预览底图）差一点（右眼偏白偏蓝 ~10），上沿软边处按母版毛色校正，越往睫毛越不改
                band=(YYs<topS-60)&(YYs>=topS-110)
                dlt=(sub-SKIN[yA:yB,xa:xb+1])*band[...,None]
                cnt=np.maximum(band.sum(0),1)[:,None]; corr=ndimage.gaussian_filter1d(dlt.sum(0)/cnt,20,axis=0,mode='nearest')
                w_=np.clip((topS-30-YYs)/40,0,1)[...,None]
                rgb_=np.zeros_like(img); a_full=np.zeros(img.shape[:2])
                rgb_[yA:yB,xa:xb+1]=sub-corr[None]*w_; a_full[yA:yB,xa:xb+1]=la_
                li=save_rgba(f'eye_{s}_lid_{name}',rgb_,a_full,bbox(a_full,2))
                X0_,X1_=li['x'],li['x']+li['w']
                li['top']=[round(float(np.interp(X*K,cols,ot))/K,2) for X in range(X0_,X1_)]
                e.setdefault('lid_img',{})[name]=li
    # 委屈图里取出的眼下那汪泪（半透明贴片，眼珠在它下面转动）
    e['tear_fx']={name:save_rgba(f'eye_{s}_tear_{name}',*v['tears'][s],bbox(v['tears'][s][1],2)) for name,v in VAR.items() if 'tears' in v}
    e['arc']=save_rgba(f'eye_{s}_arc',L['arc'][0],L['arc'][1],bbox(L['arc'][1]))
    # 睡觉：图里闭着的眼整块取出（平的睫毛线、垂下来的睫毛、外眼角甩出去的几根、上面的眼皮褶和鼓起的眼皮），
    # 闭眼时代替闭眼母版的 ^ 弧线（2026-10-17 yann）。范围：睫毛带上沿往上 100px（眼皮褶，并盖住底图里闭眼母版那道眼皮褶）到下沿往下 22px，
    # 两头按 geo 的眼角，再加上伸出去的睫毛尖。整块的毛色按底图校正（色差膜），深浅照图
    for name,v in VAR.items():
        if s not in v.get('close',{}): continue   # 眨眼：只有闭着的那只眼有
        Sc=np.asarray(Image.open(v['src']).convert('RGB')).astype(float)
        top,bot=v['close_band'][s]
        xa,xb=x0-60,x0+n+60; xs_=np.arange(xa,xb); gx=np.arange(x0,x0+n)
        tS=ndimage.gaussian_filter1d(np.interp(xs_,gx,top),15,mode='nearest'); bc=np.interp(xs_,gx,bot)
        yA=int(tS.min())-170; yB=int(bc.max())+50
        YYs=np.arange(yA,yB)[:,None]; XXs=xs_[None,:]
        sub=Sc[yA:yB,xa:xb]; sk=SKIN[yA:yB,xa:xb]
        a_top=np.clip((YYs-(tS-130))/28,0,1); a_bot=np.clip((bc+22-YYs)/10,0,1)
        a_side=np.clip((XXs-(x0-4))/14,0,1)*np.clip((x0+n+4-XXs)/14,0,1)
        dk=((sk.mean(2)-sub.mean(2))>25)&(YYs>tS-30)&(YYs<bc+25)
        tips=np.clip(ndimage.gaussian_filter(ndimage.binary_dilation(dk,iterations=3).astype(float),1.0)*1.4,0,1)
        a_=np.maximum(a_top*a_bot*a_side,tips)
        # 图里这块的毛色整体和底图差一点（偏亮偏粉几个色阶）：按贴片外面一圈的色差补一张平滑的“色差膜”（边上等于外面的色差、
        # 里面平滑过渡），整块减掉。边上和底图一样、看不出方框，里面的眼皮褶、睫毛和图里的深浅关系不变
        dl=np.stack([ndimage.gaussian_filter((sub-sk)[...,c],4) for c in range(3)],-1)
        D_=inpaint(dl,ndimage.binary_dilation(a_>0.01,iterations=3))
        D_=np.stack([ndimage.gaussian_filter(D_[...,c],6) for c in range(3)],-1)
        rgb_=np.zeros_like(Sc); a_full=np.zeros(Sc.shape[:2])
        rgb_[yA:yB,xa:xb]=sub-D_; a_full[yA:yB,xa:xb]=a_
        e.setdefault('closed_img',{})[name]=save_rgba(f'eye_{s}_closed_{name}',rgb_,a_full,bbox(a_full,2))
        # 只有睫毛的那一层（比底图暗的像素）：整块画在眼睛底下，睫毛这一层像闭眼弧线一样画在最上面，
        # 合眼最后一段母版睫毛线淡出时由它接上，不然母版睫毛半透明叠在浅色皮肤上发灰
        lm=np.clip(ndimage.gaussian_filter(ndimage.binary_dilation(dk,iterations=1).astype(float),0.8)*1.3,0,1)
        a_l=np.zeros(Sc.shape[:2]); a_l[yA:yB,xa:xb]=lm*a_
        e.setdefault('closed_lash',{})[name]=save_rgba(f'eye_{s}_closedlash_{name}',rgb_,a_l,bbox(a_l,2))
    # 曲线：360 屏幕列
    X0,X1=int(np.ceil(x0/K)),int(np.floor(x1/K))
    xs=np.arange(X0,X1+1)*K
    samp=lambda arr: (np.interp(xs,np.arange(x0,x0+n),np.array(arr))/K).round(2).tolist()
    e['x0']=X0; e['U']=samp(g['U']); e['C']=samp(g['C']); e['B']=samp(g['B']); e['G']=samp(G)
    e['lid_fx']={name:samp(v['lid'][s]) for name,v in VAR.items() if 'lid' in v}   # 上眼皮每列再往下压多少（委屈）
    e['lid_fx_b']={name:samp(v['lid_b'][s]) for name,v in VAR.items() if 'lid_b' in v}
    e['close_fx']={name:samp(v['close'][s]) for name,v in VAR.items() if s in v.get('close',{})}   # 闭眼时眼皮合到哪（睡觉：图里平的睫毛线），代替闭眼弧线 C   # 下眼皮每列再往上抬多少（开心笑：脸颊把下眼皮推上来）
    for name,v in VAR.items():
        if 'lid_b' not in v: continue
        # 下眼皮也用图里的：图里眼珠下沿那圈深色描边就画在下眼皮线上，眼珠只露到这里（不是被挡住一截）。
        # 母版眼珠更大，下眼皮抬上来只会把眼珠截平、没有描边（2026-10-17 yann 开心笑）。
        # 范围：下眼皮线往上 5px（描边）、往下 ~25px（眼睑线和下面的毛），每列跟着下眼皮走；眼珠在它下面转
        dx,dy=v['shift'][f'eye_{s}']; Sa=np.roll(np.roll(np.asarray(Image.open(v['src']).convert('RGB')).astype(float),-dy,0),-dx,1)
        lb=np.array(v['lid_b'][s]); edge=B-lb
        xa,xb=x0-12,x0+n+12; xs_=np.arange(xa,xb); ec=np.interp(xs_,np.arange(x0,x0+n),edge)
        yA=int(ec.min())-10; yB=int(ec.max())+34; YYs=np.arange(yA,yB)[:,None]; XXs=xs_[None,:]
        a_top=np.clip((YYs-(ec-7))/3,0,1); a_bot=np.clip((ec+30-YYs)/12,0,1)
        a_side=np.clip((XXs-xa)/12,0,1)*np.clip((xb-1-XXs)/12,0,1)
        sub=Sa[yA:yB,xa:xb]
        # 下沿软边处毛色按母版底图校正（图里脸颊腮红深一点），越往眼睛越不改
        band=(YYs>ec+22)&(YYs<ec+34)
        dlt=(sub-SKIN[yA:yB,xa:xb])*band[...,None]; cnt=np.maximum(band.sum(0),1)[:,None]
        corr=ndimage.gaussian_filter1d(dlt.sum(0)/cnt,20,axis=0,mode='nearest'); w_=np.clip((YYs-(ec+8))/14,0,1)[...,None]
        rgb_=np.zeros_like(Sa); a_full=np.zeros(Sa.shape[:2])
        rgb_[yA:yB,xa:xb]=sub-corr[None]*w_; a_full[yA:yB,xa:xb]=a_top*a_bot*a_side
        e.setdefault('lid_img_b',{})[name]=save_rgba(f'eye_{s}_lidb_{name}',rgb_,a_full,bbox(a_full,2))
    e['iris_c']=[round(cx/K,2),round(cy/K,2)]; e['iris_r']=round(R/K,2)
    # 眼睛正中间：睁眼开口（上眼线 U 到下眼线 B 之间）的面积重心，爱心眼画在这里
    Uc,Bc=np.array(e['U']),np.array(e['B']); w=np.clip(Bc-Uc,0,None); xc=X0+np.arange(len(Uc))
    e['center']=[round(float((xc*w).sum()/w.sum()),2),round(float(((Uc+Bc)/2*w).sum()/w.sum()),2)]
    meta['eyes'][s]=e
# 眉毛
br,ba=D['brow']
for s,(a0,a1) in (('l',(330,560)),('r',(700,930))):
    m=np.zeros_like(ba); m[:,a0:a1]=1; a=ba*m
    ys,xs=np.nonzero(a>0.05)
    b=save_rgba(f'brow_{s}',br,a,bbox(a,6))
    b['pivot']=[round(xs.mean()/K,2),round(ys.mean()/K,2)]
    meta['brows'][s]=b
# 嘴
bx0,by0,bx1,by1=MO['box']
for name,(rgb,a) in MO['m'].items():
    full_rgb=np.zeros_like(SKIN); full_a=np.zeros(SKIN.shape[:2])
    full_rgb[by0:by1,bx0:bx1]=rgb; full_a[by0:by1,bx0:bx1]=a
    meta['mouths'][name]=save_rgba(f'mouth_{name}',full_rgb,full_a,bbox(full_a,2))
# 表情图里取出的眉毛（害羞、委屈）、腮红斜线（害羞），位置和眼睛一致
meta['brow_fx']={name:{s:save_rgba(f'brow_{s}_{name}',*v['brows'][s],bbox(v['brows'][s][1],2)) for s in 'lr'} for name,v in VAR.items() if 'brows' in v}
meta['cheek_fx']={name:{s:save_rgba(f'cheek_{s}_{name}',*v['lines'][s],bbox(v['lines'][s][1],2)) for s in 'lr'} for name,v in VAR.items() if 'lines' in v}
for name,v in VAR.items():  # 表情图里取出的嘴（星星眼吐舌笑、爱心眼张嘴笑、害羞小笑嘴、委屈撇嘴）
    if 'mouth' not in v: continue
    meta['mouths'][v['mouth_name']]=save_rgba(f"mouth_{v['mouth_name']}",*v['mouth'],bbox(v['mouth'][1],2))
# 爱心眼、星星眼（2× 尺寸，按虹膜大小画）
HEART_DY=0.07     # 外接圆圆心在心形包围盒中心上方 0.07×尺寸处
HEART_FIT=0.478   # 外接圆半径 / 图尺寸
def heart_sprite(size):
    SS=4; N=size*SS
    im=Image.new('RGBA',(N,N),(0,0,0,0))
    t=np.linspace(0,2*np.pi,400)
    hx=16*np.sin(t)**3; hy=-(13*np.cos(t)-5*np.cos(2*t)-2*np.cos(3*t)-np.cos(4*t))
    # 心形的最小外接圆圆心放在图中心：画在眼珠中心时，整颗心离眼珠边缘一样远
    hy=hy-(hy.max()+hy.min())/2+HEART_DY*34/0.96
    hx=(hx/34+0.5)*N*0.96+N*0.02; hy=(hy/34+0.5)*N*0.96+N*0.02
    m=Image.new('L',(N,N),0); ImageDraw.Draw(m).polygon(list(zip(hx,hy)),fill=255)
    m=np.asarray(m.resize((size,size),Image.LANCZOS)).astype(float)/255
    YY,XX=np.mgrid[0:size,0:size]/size
    d=np.hypot(XX-0.42,YY-0.38)
    # 鲜艳的红色（2026-10-16 yann）
    col=np.array([255,58,78.])*(1-np.clip(d*1.1,0,1)[...,None])+np.array([222,10,40.])*np.clip(d*1.1,0,1)[...,None]
    rim=np.clip(m-ndimage.uniform_filter(m,size//14),0,1)*1.8
    col=col*(1-np.clip(rim,0,0.6)[...,None])+np.array([146,0,22.])*np.clip(rim,0,0.6)[...,None]
    hl=np.clip(1-np.hypot((XX-0.32)/0.13,(YY-0.3)/0.08),0,1)**0.6*0.9
    hl2=np.clip(1-np.hypot((XX-0.6)/0.04,(YY-0.24)/0.04),0,1)*0.9
    h=np.clip(hl+hl2,0,1)*m
    col=col*(1-h[...,None])+255*h[...,None]
    return np.dstack([col,m*255]).astype('uint8')
def star_sprite(size):
    SS=4; N=size*SS
    pts=[]
    for i in range(10):
        r=(0.48 if i%2==0 else 0.22)*N; th=-np.pi/2+i*np.pi/5
        pts.append((N/2+r*np.cos(th),N/2+r*np.sin(th)*1.0+N*0.03))
    m=Image.new('L',(N,N),0); ImageDraw.Draw(m).polygon(pts,fill=255)
    m=m.filter(ImageFilter.GaussianBlur(SS*0.6))
    m=np.asarray(m.resize((size,size),Image.LANCZOS)).astype(float)/255
    YY,XX=np.mgrid[0:size,0:size]/size
    d=np.hypot(XX-0.5,YY-0.5)
    col=np.array([255,246,170.])*(1-np.clip(d*2.2,0,1)[...,None])+np.array([255,196,40.])*np.clip(d*2.2,0,1)[...,None]
    glow=np.clip(ndimage.gaussian_filter(m,size/18)*1.3,0,1)
    a=np.maximum(m,glow*0.45)
    col=col*m[...,None]+np.array([255,236,140.])*(1-m[...,None])
    hl=np.clip(1-np.hypot((XX-0.42)/0.07,(YY-0.36)/0.05),0,1)*m
    col=col*(1-hl[...,None])+255*hl[...,None]
    return np.dstack([col,a*255]).astype('uint8')
R2=int(round(geo['l']['iris'][2]*S2))
# 爱心只在眼珠里：外接圆半径 = 眼珠半径的 86%，心跳和弹出时也不超出眼珠（2026-10-16 yann）
R360=min(geo[s]['iris'][2] for s in 'lr')/K
HS=int(round(2*R360*0.86/HEART_FIT))
Image.fromarray(heart_sprite(HS),'RGBA').save(f'{OUT}/fx_heart.png')
Image.fromarray(star_sprite(int(R2*1.5)),'RGBA').save(f'{OUT}/fx_star.png')
meta['fx']={'heart':{'file':'fx_heart.png','size':HS/2},'star':{'file':'fx_star.png','size':int(R2*1.5)/2}}
# 腮红中心（360 坐标，按母版腮红最红处）
meta['cheeks']={'l':[103,231],'r':[257,231],'r':[257,231]}
meta['cheeks']={'l':[103,231],'r':[257,231],'radius':30}
json.dump(meta,open(f'{OUT}/face.json','w'),ensure_ascii=False,indent=1)
print('files',len(os.listdir(OUT)),'size KB',sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT))//1024)
