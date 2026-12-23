"""Compare public embedded figures against their composited answer/question pages.

Run from repository root with opencv-python-headless and numpy installed.
Candidates only. Verify each crop visually before publishing any replacement.
"""
import concurrent.futures as cf
import json, os, subprocess, sys, time
from collections import Counter
from pathlib import Path
import cv2 as cv
import numpy as np

start = time.monotonic()
cv.setNumThreads(1)
# Read only file references, never question text or user content.
source = r"""
const bank=require('./tools/review-worker/start.cjs').load();
const out=[];
for(const side of ['a','q'])for(const [key,q] of bank){
  const answer=side==='a', files=answer?q.images_a:q.images;
  if(!files?.length)continue;
  const regions=answer?q.sourceAnswerPages:q.sourcePages;
  const docs=globalThis.DAPCHIGI.sourceDocuments[q.sourceDocument]?.pages||[];
  for(const [i,src] of files.entries()){
    const p=Number(src.match(/-figure-(\d+)-/)?.[1])||(answer?q.sourceAnswerStartPage:q.pdfPage)||q.pdfPage;
    const pages=regions?.[0]?.rect ? regions : [{src:docs[p-1],page:p}];
    out.push([key,side,i,src,pages.filter(v=>v.src).map(v=>[v.src,v.page,v.rect?.map((n,j)=>n/v.size[j%2])])]);
  }
}
console.log(JSON.stringify(out));
"""
rows = json.loads(subprocess.check_output(["node", "-e", source]))
print("Overlay inventory", len(rows), Counter(r[1] for r in rows), flush=True)
deadline = int(os.getenv("SCH_SCAN_SECONDS", "205"))
def load(src):
    if not src.startswith("assets/") or ".." in src or not Path(src).is_file():
        return None
    return cv.imread(src)
def features(img, side=490):
    scale = min(1., side/max(img.shape[:2]))
    gray = cv.cvtColor(img,cv.COLOR_BGR2GRAY)
    if scale<1:
        gray = cv.resize(gray,None,fx=scale,fy=scale,interpolation=cv.INTER_AREA)
    points, descriptors = cv.SIFT_create(nfeatures=440,nOctaveLayers=2,contrastThreshold=.027).detectAndCompute(gray,None)
    return np.float32([p.pt for p in points])/scale,descriptors

def colour(img):
    # Opponent colours tolerate JPEG and WebP chroma subsampling.
    b,g,r = cv.split(img)
    return cv.merge([cv.subtract(r,cv.max(b,g)),cv.subtract(b,r),cv.subtract(g,cv.max(b,r)),cv.subtract(cv.min(g,r),b)])
def inspect(row):
    key,side,index,src,regions = row
    if time.monotonic()-start>deadline:return "timeout",None
    if not regions:return "page-missing",None
    fig = None
    colored=False
    matched=False
    candidates=[]
    for path,num,rect in regions:
        p=load(path)
        if p is None:continue
        H,W=p.shape[:2]
        x0,y0,x1,y1=np.rint(np.array(rect or [0,0,1,1])*[W,H,W,H]).astype(int).clip(0)
        page=p[y0:y1,x0:x1]
        if page.size<100:continue
        col=colour(page)
        if cv.countNonZero(cv.inRange(col,(0,0,0,0),(52,52,52,52)))>page.size//3-45:continue
        colored=True
        if fig is None:
            fig=load(src)
            if fig is None:return "figure-missing",None
            h,w=fig.shape[:2]
            if min(h,w)<26:return "tiny",None
            a,ad=features(fig)
            if len(a)<8:return "feature-poor",None
        b,bd=features(page,630)
        if len(b)<8:continue
        good=[u for u,v in cv.BFMatcher().knnMatch(ad,bd,k=2) if u.distance<.79*v.distance]
        if len(good)<7:continue
        srcPts=np.array([a[m.queryIdx] for m in good])
        dstPts=np.array([b[m.trainIdx] for m in good])
        mat,inliers=cv.estimateAffine2D(srcPts,dstPts,ransacReprojThreshold=3,maxIters=700)
        if mat is None or inliers.sum()<7:continue
        pts=srcPts[inliers.ravel()==1]
        if np.ptp(pts[:,0])<w*.13 or np.ptp(pts[:,1])<h*.13:continue
        if min(mat[0,0],mat[1,1])<.04 or max(abs(mat[0,1])*h,abs(mat[1,0])*w)>9:continue
        # PDF artwork is normally axis-aligned. Fit the two axes independently.
        box=[]
        tgt=dstPts[inliers.ravel()==1]
        for axis,n in enumerate([w,h]):
            m,c=np.polyfit(pts[:,axis],tgt[:,axis],1)
            box.extend([round(c),round(c+n*m)])
        l,r,t,d=box
        if l< -5 or t< -5 or r>page.shape[1]+5 or d>page.shape[0]+5 or min(r-l,d-t)<36:continue
        l,r,t,d=max(0,l),min(page.shape[1],r),max(0,t),min(page.shape[0],d)
        region=page[t:d,l:r]
        ref=cv.resize(fig,(r-l,d-t),interpolation=cv.INTER_AREA)
        sim=float(cv.matchTemplate(cv.cvtColor(region,cv.COLOR_BGR2GRAY),cv.cvtColor(ref,cv.COLOR_BGR2GRAY),cv.TM_CCOEFF_NORMED)[0,0])
        if sim<.58:continue
        matched=True
        diff=cv.subtract(col[t:d,l:r],cv.dilate(colour(ref),np.ones((9,9),np.uint8)))
        mask=(diff.max(axis=2)>52).astype(np.uint8)
        n=cv.countNonZero(mask)
        if n<36:continue
        spot=cv.dilate(mask,np.ones((4,4),np.uint8))
        stats=cv.connectedComponentsWithStats(spot)[2][1:]
        if not len(stats):continue
        span=int(max(stats[:,2].max(),stats[:,3].max()))
        if span<17:continue
        absbox=[max(x0,l+x0-4),max(y0,t+y0-4),min(x1,r+x0+4,W),min(y1,d+y0+4,H)]
        candidates.append([key,side,index,num,list(map(int,absbox)),[W,H],n,span,round(sim,3),int(inliers.sum())])
    if candidates:return 'candidate',max(candidates,key=lambda c:c[-2])
    return ('matched' if matched else 'unmatched' if colored else 'no-colour'),None

def run(row):
    try:return inspect(row)
    except Exception as e:
        return 'error-'+type(e).__name__,None

counts=Counter()
with cf.ThreadPoolExecutor(max_workers=min(4,os.cpu_count() or 2)) as pool:
    for i,(status,candidate) in enumerate(pool.map(run,rows)):
        counts[status]+=1
        if candidate:print('MARK',json.dumps(candidate,separators=(',',':')),flush=True)
        if i%750==749:print('Overlay progress',i+1,round(time.monotonic()-start,1),dict(counts),flush=True)
print('Overlay end',len(rows),round(time.monotonic()-start,1),dict(counts),flush=True)
