# 第二步：做“没有眼睛和眉毛”的底图：眼区取闭眼母版（抹掉闭眼弧线后无缝贴入），眉毛位置用周围毛色补齐
import json, numpy as np
from PIL import Image
from scipy import ndimage
from face_lib import *
O=np.asarray(Image.open('open_src.png').convert('RGB')).astype(float)
Cm=np.asarray(Image.open('closed_src.png').convert('RGB')).astype(float)
G=json.load(open('geom_raw.json'))
LO, LC = lum(O), lum(Cm)
H=W=1254
geo={}
for s in 'lr':
    g=G[s]
    xs=[int(k) for k in g['top']]; x0,x1=min(xs),max(xs)
    Cc,_=polyfit_curve(g['C'],4,(x0,x1)); Uc,_=polyfit_curve(g['U'],4,(x0,x1))
    bot=ndimage.median_filter(np.array([g['bot'][str(x)] for x in range(x0,x1+1)],float),9)
    bot=ndimage.gaussian_filter1d(bot,4)
    geo[s]=dict(x0=x0,x1=x1,C=Cc,U=Uc,B=bot)
# 眼区：差异区（睁/闭不同）外扩
zone=np.zeros((H,W),bool)
for s in 'lr':
    zone|=np.asarray(Image.open(f'zone0_{s}.png'))>0
zone_d=ndimage.binary_dilation(zone,iterations=12)
# 闭眼弧线（含睫毛）：闭眼母版里明显暗的像素，连通到弧线中心带
bgC=ndimage.median_filter(LC,31)
arc=np.zeros((H,W),bool)
for s in 'lr':
    g=geo[s]; band=np.zeros((H,W),bool)
    for i,x in enumerate(range(g['x0'],g['x1']+1)):
        c=int(round(g['C'][i])); band[c-6:c+7,x]=True
    dark=((LC<205)|(bgC-LC>12))&zone_d
    near=ndimage.binary_dilation(band,iterations=30)
    lab,n=ndimage.label(dark); keep=np.unique(lab[near&dark]); keep=keep[keep>0]
    arc|=np.isin(lab,keep)
arc_d=ndimage.binary_dilation(arc,iterations=4)
# 弧线的淡影也去掉：补齐后仍比补齐结果暗 5 以上、且挨着弧线的像素并入，迭代两次
for _ in range(3):
    est=inpaint(Cm,arc_d)
    darker=(np.abs(lum(est)-LC)>5)&ndimage.binary_dilation(arc_d,iterations=8)&zone_d
    arc_d=ndimage.binary_dilation(arc_d|darker,iterations=1)
skin_c=inpaint(Cm,arc_d)
# 补一点毛发纹理（取弧线上方 30px 的高频）
hp=np.clip(highpass(Cm),-8,8)*~ndimage.binary_dilation(arc_d,iterations=8)[...,None]
tex=np.roll(hp,-45,axis=0)
skin_c=skin_c+tex*arc_d[...,None]*0.8
# 眉毛
brow=np.zeros((H,W),bool)
BB={'l':(360,420,520,530),'r':(730,420,890,530)}
for s,(a,b,c,d) in BB.items():
    m=np.zeros((H,W),bool); m[b:d,a:c]=True
    cand=m&((O[...,0]-O[...,2])>28)&(LO<228)
    lab,n=ndimage.label(cand); sz=ndimage.sum(cand,lab,range(1,n+1)); k=1+int(np.argmax(sz))
    brow|=lab==k
brow_d=ndimage.binary_dilation(brow,iterations=5)
skin_o=inpaint(O,brow_d)+np.roll(np.clip(highpass(O),-8,8),25,axis=0)*brow_d[...,None]*0.8
# 合成底图：眼区用闭眼母版（去掉弧线），其余用睁眼母版（去掉眉毛）
# 无缝贴入：闭眼皮肤 + 一个调和修正场，使眼区边界处与睁眼母版完全一致（不留接缝）
Zs=ndimage.binary_dilation(zone_d,iterations=10)
corr=inpaint(np.where(Zs[...,None],0,skin_o-skin_c),Zs)
SKIN=np.where(Zs[...,None],skin_c+corr,skin_o)
SKIN=np.clip(SKIN,0,255)
np.save('skin.npy',SKIN.astype(np.float32))
np.save('masks.npy',np.stack([zone_d,arc_d,brow_d]))
json.dump({s:{k:(v.tolist() if hasattr(v,'tolist') else v) for k,v in geo[s].items()} for s in geo},open('geo.json','w'))
Image.fromarray(SKIN.astype('uint8')).save('skin.png')
Image.fromarray(SKIN.astype('uint8')).crop((250,400,1010,880)).save('skin_crop.png')
print('arc px',arc.sum(),'brow px',brow.sum())
# —— 虹膜圆（拟合左右和下方的边界，顶部被睫毛挡住不用）
mx_,mn_=O.max(2),O.min(2)
geo=json.load(open('geo.json'))
YY_,XX_=np.mgrid[0:H,0:W]
for s in 'lr':
    g=geo[s]; x0,x1=g['x0'],g['x1']
    op=np.zeros(LO.shape,bool)
    for i,x in enumerate(range(x0,x1+1)):
        op[int(g['U'][i])+2:int(g['B'][i])-1,x]=True
    sclera=ndimage.binary_opening((LO>165)&((mx_-mn_)<48)&op,iterations=2)
    iris=ndimage.binary_opening(op&~sclera,iterations=3)
    lab,n=ndimage.label(iris); sz=ndimage.sum(iris,lab,range(1,n+1)); iris=ndimage.binary_fill_holes(lab==1+int(np.argmax(sz)))
    edge=iris&~ndimage.binary_erosion(iris)
    ys,xs=np.nonzero(edge)
    U=np.array(g['U']); B=np.array(g['B'])
    keep=(ys>U[np.clip(xs-x0,0,len(U)-1)]+8)&(ys<B[np.clip(xs-x0,0,len(B)-1)]-6)
    ys,xs=ys[keep],xs[keep]
    A=np.c_[2*xs,2*ys,np.ones_like(xs)]
    cx,cy,c=np.linalg.lstsq(A,xs**2+ys**2,rcond=None)[0]
    g['iris']=[float(cx),float(cy),float(np.sqrt(c+cx**2+cy**2))]
    print(s,'虹膜',[round(v,1) for v in g['iris']])
json.dump(geo,open('geo.json','w'))
