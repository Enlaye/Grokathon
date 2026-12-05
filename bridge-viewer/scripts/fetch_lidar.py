"""Download USGS 3DEP LiDAR (public, AWS) around a point and save it as local metres.

Usage: python scripts/fetch_lidar.py <dataset> <lat> <lon> [half_size_m] [out.npy]
Example (bridge C-01-039): python scripts/fetch_lidar.py MA_CentralEastern_1_2021 42.360881 -71.079839 220
Dataset names: https://s3-us-west-2.amazonaws.com/usgs-lidar-public/?delimiter=/
Output columns: x_east_m, y_north_m, z_navd88_m, classification, intensity (origin = lat/lon).
"""
import json, sys, io, os, urllib.request, math, numpy as np, laspy
from concurrent.futures import ThreadPoolExecutor
R=6378137.0
lat, lon = float(sys.argv[2]), float(sys.argv[3])
cx, cy = math.radians(lon)*R, math.log(math.tan(math.pi/4+math.radians(lat)/2))*R
half = float(sys.argv[4]) if len(sys.argv)>4 else 220  # ground metres
k = 1/math.cos(math.radians(lat))
bx = (cx-half*k, cy-half*k, cx+half*k, cy+half*k)
name = sys.argv[1]
base=f"https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{name}/"
ept=json.load(urllib.request.urlopen(base+"ept.json"))
B=ept['bounds']
print("center", cx, cy, "inside", B[0]<cx<B[3] and B[1]<cy<B[4])
def nb(key):
    d,x,y,z=map(int,key.split('-')); s=(B[3]-B[0])/2**d
    return B[0]+x*s,B[1]+y*s,B[0]+(x+1)*s,B[1]+(y+1)*s
def inter(b): return not (b[2]<bx[0] or b[0]>bx[2] or b[3]<bx[1] or b[1]>bx[3])
hier={}
def loadh(key):
    h=json.load(urllib.request.urlopen(base+f"ept-hierarchy/{key}.json")); hier.update(h)
loadh("0-0-0-0")
keys=[]; stack=["0-0-0-0"]
while stack:
    key=stack.pop()
    if key not in hier: continue
    if hier[key]==-1: loadh(key)
    if not inter(nb(key)): continue
    keys.append(key)
    d,x,y,z=map(int,key.split('-'))
    for dx in (0,1):
        for dy in (0,1):
            for dz in (0,1):
                stack.append(f"{d+1}-{2*x+dx}-{2*y+dy}-{2*z+dz}")
print(len(keys),"nodes; max depth", max(int(k.split('-')[0]) for k in keys))
def get(key):
    data=urllib.request.urlopen(base+f"ept-data/{key}.laz").read()
    las=laspy.read(io.BytesIO(data))
    m=(np.asarray(las.x)>=bx[0])&(np.asarray(las.x)<=bx[2])&(np.asarray(las.y)>=bx[1])&(np.asarray(las.y)<=bx[3])
    return np.c_[np.asarray(las.x)[m],np.asarray(las.y)[m],np.asarray(las.z)[m],np.asarray(las.classification)[m],np.asarray(las.intensity)[m]]
with ThreadPoolExecutor(16) as ex: parts=list(ex.map(get,keys))
P=np.vstack(parts)
P[:,0]=(P[:,0]-cx)/k; P[:,1]=(P[:,1]-cy)/k
out = sys.argv[5] if len(sys.argv)>5 else "data/lidar_raw.npy"
os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
np.save(out,P)
print(P.shape, "classes", np.unique(P[:,3].astype(int),return_counts=True))
print("z range", P[:,2].min(), P[:,2].max())
