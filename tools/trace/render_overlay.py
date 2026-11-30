import cv2, numpy as np, sys
sys.path.insert(0,'.')
from routes_draft import ROUTES
S=1.5
SP='/tmp/claude-0/-home-user-vice-city-transit-app/4d4dfbbb-5271-5779-8fe1-c827116904f2/scratchpad/'
a=cv2.imread(SP+'fused15.png')
a=(a*0.75+255*0.25).astype(np.uint8)
def hx(c): c=c.lstrip('#'); return (int(c[4:6],16),int(c[2:4],16),int(c[0:2],16))
for k,r in ROUTES.items():
    p=(np.array(r['pts'],np.float32)*S).astype(np.int32)
    cv2.polylines(a,[p],False,hx(r['color']),3,cv2.LINE_AA)
    cv2.putText(a,k,tuple(p[len(p)//2]+[4,-4]),cv2.FONT_HERSHEY_SIMPLEX,0.5,(0,0,0),2)
    cv2.putText(a,k,tuple(p[len(p)//2]+[4,-4]),cv2.FONT_HERSHEY_SIMPLEX,0.5,hx(r['color']),1)
cv2.imwrite(SP+'overlay.png',a)
x0,y0,x1,y1=map(int,sys.argv[1:5]) if len(sys.argv)>4 else (0,0,840,1020)
cv2.imwrite(SP+'overlay_crop.png',a[int(y0*S):int(y1*S),int(x0*S):int(x1*S)])
