import numpy as np, sys, time
from embreex.rtcore_scene import EmbreeScene
from embreex.mesh_construction import TriangleMesh

F = np.float32
v = np.fromfile("p.bin", F).reshape(-1, 7)
p = v[:, :3].copy()
norm = v[:, 3:6].copy()
two = v[:, 6] > 0
tri = np.fromfile("i.bin", np.int32).reshape(-1, 3)
s = EmbreeScene()
m = TriangleMesh(s, p, tri)


def dist(a, b):
    return s.run(
        np.ascontiguousarray(a, dtype=F),
        np.ascontiguousarray(b, dtype=F),
        query="DISTANCE",
    )


def length(a):
    return np.sqrt(np.sum(a * a, axis=1)).clip(0.0001)


def dot(a, b):
    return np.sum(a * b, axis=1)


def sat(v):
    return np.clip(v, 0, 1)


N = int(sys.argv[1]) if len(sys.argv) > 1 else 48
a = p + norm * 0.0012
n = len(p)
ao = np.zeros(n, F)
sky = np.zeros(n, F)
direct = np.zeros(n, F)
lamps = np.zeros(n, F)
screen = np.zeros(n, F)
blue = np.zeros(n, F)


def ldot(d):
    r = dot(norm, d)
    return np.where(two, np.abs(r), sat(r))


start = time.time()
for i in range(N):
    u = (i + 0.5) / N
    t = i * 2.39996323
    dy = u * 2 - 1
    x, z = np.sqrt(1 - dy * dy) * np.array([np.sin(t), np.cos(t)])
    d = np.array([x, dy, z], F)
    f = d * norm
    f = d + norm * np.where(np.sum(f, axis=1) > 0, 1, -1).astype(F)[:, None]
    f /= length(f)[:, None]
    hit = dist(a, f)
    ao += sat(hit / (hit + 0.29))
    q = np.array([0.56 + 2.34 * u, 0.745 + 1.67 * ((i * 0.618034) % 1), -0.3], F) - p
    r = length(q)
    d = q / r[:, None]
    sky += ldot(d) * (dist(a, d) >= r - 0.001) / (1 + 0.65 * r * r)
    if i % 2 == 0:
        d = np.array([-0.54 + 0.045 * x, 0.49 + 0.042 * dy, -1], F)
        d = d / np.linalg.norm(d)
        dr = np.broadcast_to(d, p.shape)
        direct += ldot(dr) * (dist(a, dr) > 10)
    if i % 2 == 1:
        for cx in [1.168, 1.852]:
            q = np.array([cx + 0.022 * x, 0.052 + 1.34 * u, 3.30 + 0.022 * z], F) - p
            r = length(q)
            d = q / r[:, None]
            lamps += (
                (0.11 + 0.89 * ldot(d))
                * (0.20 + 0.80 * (dist(a, d) > r - 0.003))
                / (0.014 + r * r)
            )
        q = np.array([0.66 + u * 0.46, 1.23, 0.49 + 0.026 * z], F) - p
        r = length(q)
        d = q / r[:, None]
        screen += (
            (0.1 + 0.9 * ldot(d))
            * (0.11 + 0.89 * (dist(a, d) > r - 0.001))
            / (0.033 + r * r)
        )
    if i % 16 == 0:
        print(i, time.time() - start, flush=True)
ao = np.clip(ao / N * 1.26, 0, 1)
sky /= N
direct *= 2 / N
lamps *= 2 / N
screen *= 2 / N
ao[two] = np.maximum(ao[two], 0.49)
np.savez("baked.npz", ao=ao, sky=sky, direct=direct, lamps=lamps, screen=screen)
print("finished", time.time() - start)
