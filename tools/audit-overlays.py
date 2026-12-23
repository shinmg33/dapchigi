"""Compare public embedded figures against their composited answer/question pages.

Run from repository root with opencv-python-headless and numpy installed.
Candidates only. Verify each crop visually before publishing any replacement.
"""
import concurrent.futures as cf
import json, os, subprocess, time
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
deadline = int(os.getenv("SCH_SCAN_SECONDS", "0"))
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
def locate_by_template(fig,page):
    # A fallback for low-texture diagrams and loss of features in small crops.
    h,w=fig.shape[:2]
    scale=min(1,270/max(page.shape[:2]))
    src=cv.resize(cv.cvtColor(page,cv.COLOR_BGR2GRAY),None,fx=scale,fy=scale,interpolation=cv.INTER_AREA)
    src=cv.GaussianBlur(src,(3,3),.7)
    target=cv.cvtColor(fig,cv.COLOR_BGR2GRAY)
    H,W=src.shape
    top=min(H/h,W/w)
    best=.58
    answer=None
    for ratio in (top*np.geomspace(1,.21,38)):
        x,y=min(W,round(w*ratio)),min(H,round(h*ratio))
        if min(x,y)<20:break
        small=cv.resize(target,(x,y),interpolation=cv.INTER_AREA)
        if small.std()<12:break
        small=cv.GaussianBlur(small,(3,3),.7)
        _,v,_,(l,t)=cv.minMaxLoc(cv.matchTemplate(src,small,cv.TM_CCOEFF_NORMED))
        if v>best:
            best=v
            answer=[round(k/scale) for k in (l,l+x,t,t+y)]
    return answer

def match_sift(fig,page,a,ad):
    h,w=fig.shape[:2]
    if len(a)<8:return None
    b,bd=features(page,630)
    if len(b)<8:return None
    good=[u for u,v in cv.BFMatcher().knnMatch(ad,bd,k=2) if u.distance<.79*v.distance]
    if len(good)<7:return None
    srcPts=np.array([a[m.queryIdx] for m in good])
    dstPts=np.array([b[m.trainIdx] for m in good])
    mat,inliers=cv.estimateAffine2D(srcPts,dstPts,ransacReprojThreshold=3,maxIters=700)
    if mat is None or inliers.sum()<7:return None
    pts=srcPts[inliers.ravel()==1]
    if np.ptp(pts[:,0])<w*.13 or np.ptp(pts[:,1])<h*.13:return None
    if min(mat[0,0],mat[1,1])<.04 or max(abs(mat[0,1])*h,abs(mat[1,0])*w)>9:return None
    box=[]
    tgt=dstPts[inliers.ravel()==1]
    for axis,n in enumerate([w,h]):
        m,c=np.polyfit(pts[:,axis],tgt[:,axis],1)
        box.extend([round(c),round(c+n*m)])
    return box

def inspect(row):
    key,side,index,src,regions = row
    if deadline and time.monotonic()-start>deadline:return "timeout",None
    if not regions:return "page-missing",None
    fig = None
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
        if fig is None:
            fig=load(src)
            if fig is None:return "figure-missing",None
            h,w=fig.shape[:2]
            if min(h,w)<26:return "tiny",None
            a,ad=features(fig)
        box=match_sift(fig,page,a,ad)
        fallback=False
        if not box:
            fallback=True
            box=locate_by_template(fig,page)
        if not box: continue
        l,r,t,d=box
        if l< -5 or t< -5 or r>page.shape[1]+5 or d>page.shape[0]+5 or min(r-l,d-t)<36:continue
        l,r,t,d=max(0,l),min(page.shape[1],r),max(0,t),min(page.shape[0],d)
        region=page[t:d,l:r]
        ref=cv.resize(fig,(r-l,d-t),interpolation=cv.INTER_AREA)
        sim=float(cv.matchTemplate(cv.cvtColor(region,cv.COLOR_BGR2GRAY),cv.cvtColor(ref,cv.COLOR_BGR2GRAY),cv.TM_CCOEFF_NORMED)[0,0])
        if sim<.58:continue
        matched=True
        diff=cv.subtract(col[t:d,l:r],cv.dilate(colour(ref),np.ones((9,9),np.uint8)))
        # Include monochrome pen strokes on previously clear paper.
        gray=cv.cvtColor(region,cv.COLOR_BGR2GRAY)
        old=cv.cvtColor(ref,cv.COLOR_BGR2GRAY)
        added=(gray<115)&(cv.erode(old,np.ones((9,9),np.uint8))>200)
        mask=((diff.max(axis=2)>52)|added).astype(np.uint8)
        if cv.countNonZero(added.astype(np.uint8))>gray.size*.08:continue
        n=cv.countNonZero(mask)
        if n<36:continue
        spot=cv.dilate(mask,np.ones((4,4),np.uint8))
        stats=cv.connectedComponentsWithStats(spot)[2][1:]
        if not len(stats):continue
        span=int(max(stats[:,2].max(),stats[:,3].max()))
        if span<17:continue
        absbox=[max(x0,l+x0-4),max(y0,t+y0-4),min(x1,r+x0+4,W),min(y1,d+y0+4,H)]
        candidates.append([key,side,index,num,list(map(int,absbox)),[W,H],n,span,round(sim,3),int(fallback)])
    if candidates:return 'candidate',max(candidates,key=lambda c:c[-2])
    return ('matched' if matched else 'unmatched'),None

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
if any(k.startswith('error-') or k=='timeout' for k in counts):
    raise SystemExit("Incomplete scan. Review the status counts before using candidates.")
