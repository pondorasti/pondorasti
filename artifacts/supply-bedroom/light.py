import numpy as np, zlib

v = np.fromfile("p.bin", "f").reshape(-1, 7)
x, y, z, nx, ny, nz, two = v.T
npz = np.load("baked.npz")
ao, sky, direct, lamps, screen = [
    npz[k] for k in ("ao", "sky", "direct", "lamps", "screen")
]


def C(value, *c):
    return np.array(c)[None, :] * value[:, None]


def sat(t):
    return np.clip(t, 0, 1)


n = ny * 0.27 + nx * 0.08 - nz * 0.075
n[two > 0] = abs(n[two > 0])
amb = (0.105 + 0.79 * ao**1.65) * (0.79 + n)
bounce = sat(1 - z / 3.9) * (0.2 + 0.8 * ao)
glow = C(lamps * 0.15, 1, 0.44, 0.092) + C(screen * 0.145, 1, 0.71, 0.41)
day = (
    C(amb, 0.77, 0.61, 0.81)
    + C(bounce, 0.36, 0.21, 0.17)
    + C(sky, 1.7, 1.13, 0.68)
    + C(direct, 2.13, 1.18, 0.39)
    + glow
)
night = C(amb, 0.195, 0.21, 0.51) + C(sky, 0.19, 0.27, 0.88) + glow * 1.42


def encode(c):
    c = np.where(
        c > 0.74,
        0.74
        + 0.54 * (1 - np.exp(-np.maximum(c - 0.74, 0) / 0.54))
        + 0.29 * np.maximum(c - 0.74, 0),
        c,
    )
    return np.clip(np.sqrt(c) * 128, 0, 255).astype("uint8")


open("lighting.bin", "wb").write(
    zlib.compress(np.hstack([encode(day), encode(night)]).tobytes(), 9)
)
