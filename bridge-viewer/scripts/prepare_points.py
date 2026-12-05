"""Find the bridge in the LiDAR, measure its real centreline, and pack the points for the page.

Usage: python scripts/prepare_points.py [data/lidar_raw.npy]
Writes data/centerline.json and data/points.bin (int16 cm x,y,z + uint8 class + uint8 intensity per point).

The SEED polyline is a rough hand trace of bridge C-01-039 (local metres from the NBI point);
it is refined automatically from the LiDAR "bridge deck" points (ASPRS class 17).
For another bridge, plot the class-17 points and trace a new seed.
"""
import sys, json, numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import uniform_filter1d

SEED = [(-97, -3), (-60, -2), (-20, -1), (0, 0), (20, 1), (40, 4), (50, 10), (55, 20), (58, 32), (60, 42)]
src = sys.argv[1] if len(sys.argv) > 1 else 'data/lidar_raw.npy'
P = np.load(src); cls = P[:, 3].astype(int)

def dense(c, step=1.0):
    out = [c[0]]
    for a, b in zip(c[:-1], c[1:]):
        n = max(1, int(np.hypot(*(b - a)) / step))
        for t in np.linspace(0, 1, n + 1)[1:]: out.append(a + (b - a) * t)
    return np.array(out)

C = dense(np.array(SEED, float))
b = P[cls == 17]
for _ in range(3):  # pull the centreline onto the middle of the deck points, then smooth
    d, i = cKDTree(C).query(b[:, :2]); m = d < 7
    newC = C.copy()
    for k in range(len(C)):
        s = b[m & (i == k)]
        if len(s) > 20: newC[k] = s[:, :2].mean(0)
    C = np.c_[uniform_filter1d(newC[:, 0], 9, mode='nearest'), uniform_filter1d(newC[:, 1], 9, mode='nearest')]
d, i = cKDTree(C).query(b[:, :2]); m = d < 7.5
T = b[m]
s = np.r_[0, np.cumsum(np.hypot(*np.diff(C, axis=0).T))]
cnt = np.bincount(i[m], minlength=len(C)); ok = np.where(cnt > 15)[0]; a, e = ok.min(), ok.max()
C = C[a:e + 1]; s = s[a:e + 1] - s[a]
zc = np.array([np.median(T[i[m] == k, 2]) if (i[m] == k).sum() > 5 else np.nan for k in range(a, e + 1)])
zc = np.interp(np.arange(len(zc)), np.where(~np.isnan(zc))[0], zc[~np.isnan(zc)])
json.dump({"cl": np.round(C, 2).tolist(), "s": np.round(s, 2).tolist(), "z": np.round(zc, 2).tolist()}, open('data/centerline.json', 'w'))
print(f"bridge length in LiDAR: {s[-1]:.1f} m, deck elevation {zc.min():.2f}-{zc.max():.2f} m")

cls2 = cls.copy(); cls2[np.where(cls == 17)[0][m]] = 117   # 117 = the inspected bridge
box = (P[:, 0] > -200) & (P[:, 0] < 200) & (P[:, 1] > -140) & (P[:, 1] < 180)
keep = cls2 == 117
for c, v in [(17, .6), (2, .7), (6, .8), (5, .8), (3, .5), (4, .6), (1, .4), (9, .6), (20, .3)]:  # voxel thinning (m)
    w = np.where((cls2 == c) & box)[0]
    key = np.floor(P[w, 0] / v).astype(np.int64) * 100000 + np.floor(P[w, 1] / v).astype(np.int64)
    if c not in (9, 2): key = key * 1000 + np.floor(P[w, 2] / v).astype(np.int64)
    keep[w[np.unique(key, return_index=True)[1]]] = True
keep &= box
Q = P[keep]; c = cls2[keep]
lo, hi = np.percentile(Q[:, 4], [2, 98])
buf = np.zeros(len(Q), dtype=[('x', '<i2'), ('y', '<i2'), ('z', '<i2'), ('c', 'u1'), ('i', 'u1')])
xyz = np.round(Q[:, :3] * 100).astype(np.int16)
buf['x'], buf['y'], buf['z'] = xyz[:, 0], xyz[:, 1], xyz[:, 2]
buf['c'] = c; buf['i'] = np.clip((Q[:, 4] - lo) / (hi - lo) * 255, 0, 255).astype(np.uint8)
buf.tofile('data/points.bin'); print(f"packed {len(Q):,} points -> data/points.bin")
