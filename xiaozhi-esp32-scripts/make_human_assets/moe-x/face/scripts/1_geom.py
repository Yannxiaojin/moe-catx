# 第一步：量出两只眼睛的几何（眼区、上睫毛线下沿 U、闭眼弧线 C、眼睛下沿 B），写 geom_raw.json
import numpy as np, json
from PIL import Image, ImageDraw
from scipy import ndimage
O=np.asarray(Image.open('open_src.png').convert('RGB')).astype(float)
Cm=np.asarray(Image.open('closed_src.png').convert('RGB')).astype(float)
lum=lambda a: a[...,0]*0.299+a[...,1]*0.587+a[...,2]*0.114
LO, LC = lum(O), lum(Cm)
D=np.abs(O-Cm).max(2)
BOX={'l':(250,520,570,800),'r':(680,520,1010,800)}
out={}
for s,(x0,y0,x1,y1) in BOX.items():
    m=np.zeros(D.shape,bool); m[y0:y1,x0:x1]=D[y0:y1,x0:x1]>30
    m=ndimage.binary_closing(m,iterations=4); m=ndimage.binary_fill_holes(m); m=ndimage.binary_opening(m,iterations=2)
    lab,n=ndimage.label(m); sizes=ndimage.sum(m,lab,range(1,n+1)); m=lab==(1+int(np.argmax(sizes)))
    cols=np.nonzero(m.any(0))[0]
    top={int(x):int(np.nonzero(m[:,x])[0].min()) for x in cols}
    bot={int(x):int(np.nonzero(m[:,x])[0].max()) for x in cols}
    # closed arc centre: darkest row in Cm per column within band
    C={}
    for x in range(x0,x1):
        col=LC[600:770,x]; i=int(np.argmin(col))
        if col[i]<150: C[x]=600+i
    # upper lash bottom edge in O
    U={}
    for x in range(x0,x1):
        ys=None
        for y in range(530,700):
            r,g,b=O[y,x]; L=LO[y,x]
            lash = (L<150) and (r>b+12)
            if ys is None and lash: ys=y
            elif ys is not None and not lash:
                U[x]=y; break
    out[s]={'top':top,'bot':bot,'C':C,'U':U,'mask_sum':int(m.sum())}
    Image.fromarray((m*255).astype('uint8')).save(f'zone0_{s}.png')
json.dump(out,open('geom_raw.json','w'))
# visualize
im=Image.open('open_src.png').convert('RGB'); d=ImageDraw.Draw(im)
for s in out:
    for k,col in (('top',(0,255,0)),('bot',(0,255,255)),('U',(255,0,0)),('C',(255,255,0))):
        for x,y in out[s][k].items(): d.point((int(x),int(y)),fill=col)
im.crop((250,500,1010,820)).save('geom_vis.png')
for s in out: print(s, {k:(min(map(int,v.keys())),max(map(int,v.keys()))) for k,v in out[s].items() if isinstance(v,dict)})
