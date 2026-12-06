# /// script
# requires-python = "==3.12.*"
# dependencies = [
#   "einops==0.8.2",
#   "kornia==0.9.2",
#   "numpy==2.5.5",
#   "pillow==13.0.0",
#   "pymatting==1.1.16",
#   "scipy==1.18.1",
#   "timm==1.0.31",
#   "torch==2.15.0",
#   "torchvision==0.29.2",
#   "transformers==5.24.1",
# ]
# ///
"""Lifts a garment off an on-model photo, keeping its real fabric and proportions. Used when the
only photos of an item's exact colour are on a model; see the README's Images section.

    uv run --locked --script scripts/lift.py scripts/lifts/<slug>.json <out.png> [--debug <dir>]

The recipe (scripts/lifts/<slug>.json) names the photo (a URL is downloaded to
~/.cache/supply-lift) and says how to rebuild what the model hides. The result is a transparent PNG
to drop into the item's folder for `bun run images`. Steps:

1. Parse: SegFormer clothes labels (`labels`, e.g. 4 upper clothes, 6 pants) say which pixels
   are the garment, BiRefNet (cutout.py) which are the person rather than the backdrop. Where the
   garment meets skin, each pixel goes to whichever colour model (fitted to this photo) fits it.
2. Level (`level`): stretches each column so a hem the pose tilts lands on one line, keeping the
   real hem band. `rotate` levels a garment worn at a tilt; `shear` stands up sides a pose leans.
3. Lines (`lines`): edges that are ragged or hidden (by arms, hands, other clothes) are fitted
   with a line or curve to the visible edge in `box` (`fit` limits which stretch counts; `points`
   draws a line the photo hides entirely). The box is cut along it; with `add`, the `keep` side is
   garment too, within `reach` px of visible fabric.
4. Fill: what the mask holds that isn't visible fabric is filled from the garment itself: a copy
   of nearby fabric at the best-matching offset, seamed in by spreading the low-passed rim
   difference over it, or (`fill: "lama"`) LaMa, which sees only garment colours around the hole.
   `margin` also refills fabric that close to an occluder (its shadow), and `refill` polygons
   anything else spoiled; `fill_blend` below 1 carries less of the rim's shading in.
5. Neck (`neck`): fills the opening above a crew neck with a shaded patch of the garment's own
   fabric and a back rib made of the front rib's pixels, flipped.
6. Outline: the silhouette's signed distance is smoothed and redrawn with a one-pixel
   anti-aliased ramp, and edge pixels take the garment's texture mirrored from a few pixels in,
   so edges are smooth and clean on both the white and the dark card.
"""

import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
SEGFORMER = "mattmdjaga/segformer_b2_clothes"
SEGFORMER_REVISION = "584abc1e1d260e23c0fc627c5217a09b2b461046"
CACHE = Path.home() / ".cache" / "supply-lift"
LAMA_URL = "https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt"
SS = 4  # polygon supersampling


def parse(rgb: np.ndarray, cache: Path):
    if cache.exists():
        d = np.load(cache)
        return d["lab"], d["alpha"]
    import torch
    import cutout
    from transformers import AutoModelForSemanticSegmentation, SegformerImageProcessor

    proc = SegformerImageProcessor.from_pretrained(SEGFORMER, revision=SEGFORMER_REVISION)
    seg = AutoModelForSemanticSegmentation.from_pretrained(SEGFORMER, revision=SEGFORMER_REVISION).eval()
    im = Image.fromarray(rgb)
    with torch.no_grad():
        logits = seg(**proc(images=im, return_tensors="pt")).logits
    up = torch.nn.functional.interpolate(logits, size=rgb.shape[:2], mode="bilinear", align_corners=False)
    lab = up.argmax(1)[0].numpy().astype(np.uint8)
    alpha = cutout.sharpen(cutout.Matte()(rgb.astype(np.float64) / 255)).astype(np.float32)
    np.savez_compressed(cache, lab=lab, alpha=alpha)
    return lab, alpha


def raster(shape, polys) -> np.ndarray:
    h, w = shape
    big = Image.new("L", (w * SS, h * SS), 0)
    d = ImageDraw.Draw(big)
    for p in polys:
        d.polygon([(x * SS, y * SS) for x, y in p], fill=255)
    return np.asarray(big.resize((w, h), Image.BOX)).astype(np.float32) / 255


SKIN = [11, 12, 13, 14, 15]  # face/neck, legs, arms


def split_skin(rgb, lab, garment, band=24):
    """SegFormer's boundary between the garment and skin is soft; near it, gives each pixel to
    whichever of the two colour models (Gaussians fitted to sure garment and sure skin pixels of
    this photo) explains it better."""
    skin = np.isin(lab, SKIN)
    near = ndi.binary_dilation(garment, iterations=band) & ndi.binary_dilation(skin, iterations=band)
    if not near.any():
        return garment
    x = rgb.astype(np.float64)

    def model(m):
        v = x[m]
        mu = v.mean(0)
        cov = np.cov(v.T) + np.eye(3) * 4
        return mu, np.linalg.inv(cov), np.log(np.linalg.det(cov))

    sure_g = ndi.binary_erosion(garment, iterations=band) & ndi.binary_dilation(near, iterations=4 * band)
    sure_s = ndi.binary_erosion(skin, iterations=band // 2) & ndi.binary_dilation(near, iterations=4 * band)
    if sure_g.sum() < 500 or sure_s.sum() < 500:
        return garment
    score = []
    for mu, inv, logdet in (model(sure_g), model(sure_s)):
        d = x[near] - mu
        score.append(np.einsum("ij,jk,ik->i", d, inv, d) + logdet)
    g = garment.copy()
    g[near] = score[0] < score[1]
    g[near & ~(garment | skin)] = False
    # keep it one piece, without specks
    g = ndi.binary_opening(g, iterations=1)
    lbl, n = ndi.label(g)
    return lbl == (np.argmax(ndi.sum(g, lbl, range(1, n + 1))) + 1)


def fit_edges(garment, lines):
    """Straight (or gently curved) edges where the visible boundary is ragged or hidden: for each
    line, the garment's boundary inside `box` is fitted with a polynomial (degree `deg`, 1 by
    default), and the box is split along it: the `keep` side becomes garment, the other side not."""
    adds, cuts = [], []
    for ln in lines:
        x0, y0, x1, y1 = ln["box"]
        keep, deg = ln["keep"], ln.get("deg", 1)
        vertical = keep in ("above", "below")  # edge runs across columns
        g = garment[y0:y1, x0:x1]
        if not vertical:
            g = g.T
        pos, val = [], []
        for i in range(g.shape[1]):
            c = np.nonzero(g[:, i])[0]
            if len(c):
                pos.append(i)
                val.append(c.max() + 1 if keep in ("above", "left") else c.min())
        if "points" in ln and len(pos) < 2:
            pos, val = [0, 1], [0, 0]
        pos, val = np.array(pos, float), np.array(val, float)
        ok = np.ones(len(pos), bool)
        if "fit" in ln:  # fit only this stretch of the edge (absolute coordinates), extend the line
            base = x0 if vertical else y0
            ranges = ln["fit"] if isinstance(ln["fit"][0], list) else [ln["fit"]]
            ok = np.zeros(len(pos), bool)
            for lo, hi in ranges:  # one or more stretches, e.g. above and below a hand
                ok |= (pos + base >= lo) & (pos + base < hi)
        for _ in range(4):  # trim outliers (fingers, folds) and refit
            f = np.poly1d(np.polyfit(pos[ok], val[ok], deg))
            res = val - f(pos)
            ok &= np.abs(res) < max(2.0, 2.5 * np.std(res[ok]))
        f = np.poly1d(np.polyfit(pos[ok], val[ok], deg)) + ln.get("shift", 0)
        if "points" in ln:  # an edge the photo hides entirely: a straight line through two points
            (ax, ay), (bx, by) = ln["points"]
            if vertical:
                f = np.poly1d(np.polyfit([ax - x0, bx - x0], [ay - y0, by - y0], 1))
            else:
                f = np.poly1d(np.polyfit([ay - y0, by - y0], [ax - x0, bx - x0], 1))
        n = g.shape[1]
        ts = np.linspace(0, n, 100)
        if vertical:
            edge = [(x0 + t, y0 + f(t)) for t in ts]
            a, b = [(x0 + n, y0), (x0, y0)], [(x0 + n, y1), (x0, y1)]
        else:
            edge = [(x0 + f(t), y0 + t) for t in ts]
            a, b = [(x0, y0 + n), (x0, y0)], [(x1, y0 + n), (x1, y0)]
        inside, outside = (a, b) if keep in ("above", "left") else (b, a)
        if ln.get("add"):
            adds.append(edge + inside)
        cuts.append(edge + outside)
    return adds, cuts


def rotate(rgba: np.ndarray, degrees: float) -> np.ndarray:
    """Rotates the colour (extended past the edge first, so nothing from transparent pixels bleeds
    in) with cubic interpolation, and the alpha bilinearly, so its edge doesn't ring."""
    a = rgba[..., 3]
    _, (iy, ix) = ndi.distance_transform_edt(a < 128, return_indices=True)
    rgb = rgba[..., :3][iy, ix]
    out = [ndi.rotate(rgb[..., c], degrees, reshape=True, order=3, mode="nearest") for c in range(3)]
    out.append(ndi.rotate(a, degrees, reshape=True, order=1, mode="constant"))
    return np.clip(np.stack(out, -1), 0, 255)


def level(rgb, lab, person, spec):
    """Levels a hem the model's pose tilts or curves: fits the garment's bottom edge over
    spec["fit"] (columns) and stretches each column between spec["top"] and the hem, so the real
    hem lands on one line, the lowest point of the fit, with its band and stitching intact."""
    g = np.isin(lab, spec["labels"])
    x0, x1 = spec["fit"]
    xs = np.arange(x0, x1)
    ys = np.array([np.nonzero(g[:, x])[0].max() for x in xs], float)
    f = np.poly1d(np.polyfit(xs, ys, spec.get("deg", 2)))
    H, W = lab.shape
    top = spec["top"]
    target = spec.get("to", float(max(f(x0), f(x1 - 1), f((x0 + x1) / 2))))
    slope, at = spec.get("slope", 0.0), spec.get("at", x1 - 1)
    if "slope" in spec:  # a hem worn at a tilt that `rotate` levels later: keep that tilt
        target = float(f(at))
    cx0, cx1 = spec.get("span", [0, W])
    yy, xx = np.mgrid[0:H, cx0:cx1].astype(np.float64)
    hem = f(np.clip(xx, x0, x1 - 1))
    target = target + slope * (xx - at)
    # rows top..target come from top..hem; below, shifted by the same amount at the hem
    srcy = np.where(yy <= top, yy, np.where(yy <= target, top + (yy - top) * (hem - top) / (target - top), yy - (target - hem)))
    out_rgb = rgb.copy()
    for c in range(3):
        out_rgb[:, cx0:cx1, c] = np.clip(ndi.map_coordinates(rgb[..., c].astype(np.float64), [srcy, xx], order=3, mode="nearest"), 0, 255)
    out_lab = lab.copy()
    out_lab[:, cx0:cx1] = ndi.map_coordinates(lab, [srcy, xx], order=0, mode="nearest")
    out_p = person.copy()
    out_p[:, cx0:cx1] = ndi.map_coordinates(person, [srcy, xx], order=1, mode="nearest")
    print(f"level: hem {f(x0):.0f}..{f(x1 - 1):.0f} -> {target.min():.0f}..{target.max():.0f}", file=sys.stderr)
    return out_rgb.astype(np.uint8), out_lab, out_p


def shear(rgba: np.ndarray, k: float) -> np.ndarray:
    """Shears sideways, x' = x + k * y, to stand up sides the model's pose leans, without moving
    anything up or down. Colour cubic (extended past the edge first), alpha bilinear."""
    a = rgba[..., 3]
    _, (iy, ix) = ndi.distance_transform_edt(a < 128, return_indices=True)
    rgb = rgba[..., :3][iy, ix]
    H, W = a.shape
    pad = int(abs(k) * H) + 2
    off = pad if k < 0 else 0
    yy, xx = np.mgrid[0:H, 0 : W + pad].astype(np.float64)
    sx = xx - off - k * yy
    out = [ndi.map_coordinates(rgb[..., c].astype(np.float64), [yy, sx], order=3, mode="nearest") for c in range(3)]
    out.append(ndi.map_coordinates(a.astype(np.float64), [yy, sx], order=1, mode="constant"))
    return np.clip(np.stack(out, -1), 0, 255)


def lama(rgb: np.ndarray, hole: np.ndarray) -> np.ndarray:
    import torch

    path = Path(os.environ.get("LAMA_MODEL", Path.home() / ".cache/torch/hub/checkpoints/big-lama.pt"))
    if not path.exists():
        torch.hub.download_url_to_file(LAMA_URL, str(path))
    model = torch.jit.load(str(path), map_location="cpu").eval()
    h, w = hole.shape
    ph, pw = (-h) % 8, (-w) % 8
    img = np.pad(rgb.astype(np.float32) / 255, ((0, ph), (0, pw), (0, 0)), mode="reflect")
    m = np.pad(hole.astype(np.float32), ((0, ph), (0, pw)), mode="reflect")
    x = torch.from_numpy(img).permute(2, 0, 1)[None]
    mk = torch.from_numpy((m > 0).astype(np.float32))[None, None]
    with torch.no_grad():
        out = model(x, mk)[0].permute(1, 2, 0).numpy()
    return np.clip(out[:h, :w] * 255, 0, 255)


def smooth_fill(rgb: np.ndarray, known: np.ndarray) -> np.ndarray:
    """The known pixels' colour carried everywhere else, smoothly (normalised convolution over a
    pyramid of blurs), so an inpainting model sees only garment colours around a hole."""
    out = rgb.astype(np.float32).copy()
    k = known.astype(np.float32)
    filled = known.copy()
    for s in (2, 4, 8, 16, 32, 64, 128, 256):
        num = np.stack([ndi.gaussian_filter(rgb[..., c] * k, s) for c in range(3)], -1)
        den = ndi.gaussian_filter(k, s)[..., None]
        ok = (den[..., 0] > 1e-3) & ~filled
        out[ok] = (num / np.maximum(den, 1e-6))[ok]
        filled |= ok
    return out


def copy_fill(src: np.ndarray, visible: np.ndarray, hole: np.ndarray, max_shift=260, horizontal=False, band=120, blend=1.0) -> np.ndarray:
    """Fills each hidden region with real fabric: a copy of visible fabric at the offset whose
    surroundings match best, then seamed in by spreading the (low-passed) difference along the
    region's rim over it, a cheap Poisson blend, so shading carries through without a join. Tall
    regions go in bands of `band` rows, top down, each seamed to the last; `horizontal` favours
    sideways offsets, which keep a hem or rib running straight across."""
    out = src.copy()
    known = visible.copy()
    H, W = hole.shape
    parts = []
    lbl, _ = ndi.label(hole)
    for i, sl in enumerate(ndi.find_objects(lbl), 1):
        for b0 in range(sl[0].start, sl[0].stop, band):
            h = np.zeros_like(hole)
            rows = slice(b0, min(b0 + band, sl[0].stop))
            h[rows, sl[1]] = lbl[rows, sl[1]] == i
            if h.any():
                parts.append(h)
    for h in parts:
        ring = ndi.binary_dilation(h, iterations=6) & ~h & known
        ys, xs = np.nonzero(h)
        ry, rx = np.nonzero(ring)
        if not len(ry):
            continue
        best = None
        for dy in range(-max_shift, max_shift + 1, 10):
            for dx in range(-max_shift, max_shift + 1, 10):
                if abs(dx) + abs(dy) < 30:
                    continue
                sy, sx = ys + dy, xs + dx
                if sy.min() < 0 or sx.min() < 0 or sy.max() >= H or sx.max() >= W:
                    continue
                if visible[sy, sx].mean() < 0.995:
                    continue
                qy, qx = ry + dy, rx + dx
                ok = (qy >= 0) & (qx >= 0) & (qy < H) & (qx < W)
                ok[ok] &= visible[qy[ok], qx[ok]]
                if ok.mean() < 0.9:
                    continue
                d = out[ry[ok], rx[ok]] - src[qy[ok], qx[ok]]
                # match texture, not brightness (the blend fixes that), and prefer near offsets
                cost = ((d - d.mean(0)) ** 2).mean() + 0.02 * (dx * dx + dy * dy) ** 0.5
                if horizontal:
                    cost += 2.0 * abs(dy)
                if best is None or cost < best[0]:
                    best = (cost, dy, dx)
        if best is None:
            print(f"copy_fill: no source for a {h.sum()} px region", file=sys.stderr)
            continue
        _, dy, dx = best
        ys0, xs0 = ys.min(), xs.min()
        y0, y1 = max(ys0 - 40, 0), min(ys.max() + 41, H)
        x0, x1 = max(xs0 - 40, 0), min(xs.max() + 41, W)
        sub = (slice(y0, y1), slice(x0, x1))
        hh, rr = h[sub], ring[sub]
        yy, xx = np.mgrid[y0:y1, x0:x1]
        sy, sx = np.clip(yy + dy, 0, H - 1), np.clip(xx + dx, 0, W - 1)
        shifted = src[sy, sx]
        rr = rr & visible[sy, sx]  # only rim pixels whose partner is fabric too
        diff = np.where(rr[..., None], out[sub] - shifted, 0)
        k = ndi.gaussian_filter(rr.astype(np.float32), 8)
        diff = np.stack([ndi.gaussian_filter(diff[..., c], 8) for c in range(3)], -1) / np.maximum(k, 1e-6)[..., None]
        corr = smooth_fill(np.where(rr[..., None], diff, 0), rr)
        patch = out[sub]
        patch[hh] = shifted[hh] + blend * corr[hh]
        known |= h
    return out


def crop_box(mask, pad, shape):
    ys, xs = np.nonzero(mask)
    return (max(ys.min() - pad, 0), min(ys.max() + pad, shape[0]), max(xs.min() - pad, 0), min(xs.max() + pad, shape[1]))


def matte_edges(rgb, hard, band):
    """Closed-form alpha in a band of `band` px around the hard mask's edge."""
    from pymatting import estimate_alpha_cf

    fg = ndi.binary_erosion(hard, iterations=band)
    bg = ~ndi.binary_dilation(hard, iterations=band)
    tri = np.where(fg, 1.0, np.where(bg, 0.0, 0.5))
    return estimate_alpha_cf(rgb.astype(np.float64) / 255, tri).astype(np.float32)


def neck(img, alpha, garment, spec, src):
    """Fills the neck opening: back rib along an arc from corner to corner, sagging `dip` px, of
    the front rib's own pixels (flipped), and the inside back below it from a fabric patch."""
    H, W = alpha.shape
    x0, x1 = spec["x"]
    y_top = spec.get("top", 0)
    skin = ~garment  # in the neck's columns, above the front rib: face, neck, backdrop
    fe = {}
    for x in range(x0, x1 + 1):
        col = np.nonzero(skin[y_top : spec["bottom"], x])[0]
        if len(col):
            fe[x] = col.max() + y_top + 1
    xe = np.array(sorted(fe))
    ye = np.array([fe[x] for x in xe], float)
    ye = np.maximum(ye, ndi.uniform_filter1d(ye, spec.get("smooth", 25), mode="nearest"))  # covers all skin
    xl, xr = xe.min(), xe.max()
    yl, yr = ye[0], ye[-1]
    rib, dip = spec.get("rib", 20), spec.get("dip", 24)

    def t(x):
        return np.clip((x - xl) / (xr - xl), 0, 1)

    def back_top(x):
        return yl + (yr - yl) * t(x) + dip * np.sin(np.pi * t(x)) + spec.get("raise", 0)

    def rib_th(x):
        return rib * (0.45 + 0.55 * np.sin(np.pi * t(x)))

    arc = [(x, back_top(x)) for x in np.linspace(xl, xr, 200)]
    opening = raster((H, W), [arc + list(zip(xe[::-1], ye[::-1] + 2))])
    ribm = raster((H, W), [arc + [(x, back_top(x) + rib_th(x)) for x in np.linspace(xr, xl, 200)]])
    zone = np.zeros((H, W), bool)
    zone[int(min(yl, yr)) - 60 : int(ye.max()) + 4, xl - 6 : xr + 7] = True
    alpha[zone & skin] = 0
    alpha[:] = np.maximum(alpha, np.where(zone, opening, 0))
    # inside back: a real patch of the garment, tiled, darker toward the top (in shadow)
    px0, py0, px1, py1 = spec["patch"]
    patch = src[py0:py1, px0:px1]
    yy, xx = np.nonzero(opening > 0)
    tex = patch[(yy - yy.min()) % patch.shape[0], (xx - xx.min()) % patch.shape[1]]
    d = np.clip((yy - back_top(xx)) / max(spec.get("shade_len", 80), 1), 0, 1)
    lo, hi = spec.get("shade", [0.45, 0.8])
    shade = np.zeros((H, W), np.float32)
    shade[yy, xx] = lo + (hi - lo) * d
    shade = ndi.gaussian_filter(shade, spec.get("shade_blur", 4)) / np.maximum(ndi.gaussian_filter((opening > 0).astype(np.float32), spec.get("shade_blur", 4)), 1e-3)
    # feather into the real front rib: fill fully over skin, fading out over its last few pixels
    front = np.interp(xx, xe, ye) + 2
    w = np.clip((front - yy) / spec.get("feather", 6), 0, 1)
    w = np.maximum(w, skin[yy, xx])
    img[yy, xx] = w[:, None] * tex * shade[yy, xx][:, None] + (1 - w[:, None]) * img[yy, xx]
    # back rib: the front rib's pixels below each neckline point, flipped
    off = spec.get("rib_offset", 3)
    for x in (range(xl, xr + 1) if rib else []):
        if x not in fe:
            continue
        y = int(round(np.interp(x, xe, ye)))
        strip = src[y + off : y + off + rib, x][::-1] * spec.get("rib_shade", 0.85)
        t0, th = back_top(x), max(rib_th(x), 3)
        for i in range(int(t0) - 1, int(t0 + th) + 2):
            if 0 <= i < H and ribm[i, x] > 0:
                s = strip[int(np.clip((i - t0) / th * rib, 0, rib - 1))]
                img[i, x] = ribm[i, x] * s + (1 - ribm[i, x]) * img[i, x]
    return opening


def main():
    args = sys.argv[1:]
    recipe_path, out_path = Path(args[0]), Path(args[1])
    debug = Path(args[args.index("--debug") + 1]) if "--debug" in args else None
    r = json.loads(recipe_path.read_text())
    if r["photo"].startswith("https://"):
        photo = CACHE / (recipe_path.stem + ".png")
        if not photo.exists():
            import urllib.request

            CACHE.mkdir(parents=True, exist_ok=True)
            urllib.request.urlretrieve(r["photo"], photo)
    else:
        photo = recipe_path.parent / r["photo"]
    rgb = np.asarray(Image.open(photo).convert("RGB"))
    H, W = rgb.shape[:2]
    lab, person = parse(rgb, photo.with_suffix(".parse.npz"))
    if "level" in r:
        rgb, lab, person = level(rgb, lab, person, r["level"])

    garment = np.isin(lab, r["labels"]) & (person > 0.5)
    lbl, n = ndi.label(garment)
    garment = lbl == (np.argmax(ndi.sum(garment, lbl, range(1, n + 1))) + 1)
    if r.get("split_skin", True):
        garment = split_skin(rgb, lab, garment)
    if "not_garment" in r:  # e.g. an undershirt the parser takes for the garment
        garment &= raster((H, W), r["not_garment"]) < 0.5
    ladd, lcut = fit_edges(garment, r.get("lines", []))
    # a line only adds fabric near fabric that's visible: what a hand or a fold hides
    reach = ndi.binary_dilation(garment, iterations=r.get("reach", 60))
    add = np.maximum(raster((H, W), r.get("add", [])), raster((H, W), ladd) * reach)
    cut = raster((H, W), r.get("cut", []) + lcut)
    hard = ndi.binary_fill_holes((garment | (add > 0.5)) & (cut < 0.5))
    lbl, n = ndi.label(hard)
    hard = lbl == (np.argmax(ndi.sum(hard, lbl, range(1, n + 1))) + 1)
    add *= ndi.binary_dilation(hard, iterations=2)

    y0, y1, x0, x1 = crop_box(hard, 40, (H, W))
    sub = (slice(y0, y1), slice(x0, x1))
    src = rgb.astype(np.float32)

    # alpha: matted where the garment meets backdrop or skin; polygon edges where the recipe drew them
    alpha = np.zeros((H, W), np.float32)
    alpha[sub] = matte_edges(rgb[sub], hard[sub], r.get("band", 3))
    drawn = (add > 0) & (add < 1) | (cut > 0) & (cut < 1)
    poly_alpha = np.clip(np.maximum(garment.astype(np.float32), add) * (1 - cut), 0, 1)
    near_drawn = ndi.binary_dilation(drawn, iterations=4)
    alpha = np.where(near_drawn, poly_alpha, alpha)
    alpha[~ndi.binary_dilation(hard, iterations=6)] = 0

    # fill: inside the mask but not visible fabric
    visible = ndi.binary_erosion(garment & (cut < 0.5), iterations=r.get("erode", 3))
    hole = hard & ~(garment & (cut < 0.5))
    # past the occluder's own soft edge, and (with `margin`) past the shadow it casts on the fabric
    hole = ndi.binary_dilation(hole, iterations=r.get("margin", 2)) & hard
    hole |= raster((H, W), r.get("refill", [])) > 0  # visible but spoiled (a hand's shadow, a label)
    img = src.copy()
    if hole.any() and r.get("fill", "copy") == "lama":
        known = visible[sub] & ~hole[sub]
        ctx = smooth_fill(src[sub], known)
        ctx[known] = src[sub][known]
        fill = lama(ctx, ndi.binary_dilation(hole[sub], iterations=2))
        if r.get("fill_blur"):  # plain fabric: soften LaMa's patch seams
            fill = np.stack([ndi.gaussian_filter(fill[..., c], r["fill_blur"]) for c in range(3)], -1)
        img[sub][hole[sub]] = fill[hole[sub]]
    elif hole.any():
        img[sub] = copy_fill(src[sub], visible[sub], hole[sub], horizontal=r.get("fill_horizontal", False), blend=r.get("fill_blend", 1.0))
    if debug:
        debug.mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(debug / f"{out_path.stem}_filled.png")

    opening = None
    if "neck" in r:
        opening = neck(img, alpha, garment, r["neck"], src)

    # outline: a smooth contour, not the raw mask edge. The silhouette's signed distance is
    # smoothed and drawn back with a one-pixel anti-aliased ramp.
    shape = alpha > 0.5
    dist = ndi.distance_transform_edt(~shape) - ndi.distance_transform_edt(shape)
    dist = ndi.gaussian_filter(dist, r.get("smooth", 2.5))
    alpha = np.clip(0.5 - dist, 0, 1).astype(np.float32)
    # edge colour: the garment's own texture mirrored out from a few pixels in, so no backdrop or
    # skin shows on a dark or white card, and the edge keeps its weave instead of a smooth rim
    solid = ndi.binary_erosion(alpha > 0.5, iterations=r.get("edge_inset", 4))
    if opening is not None:
        solid |= opening > 0.5
    _, (qy, qx) = ndi.distance_transform_edt(~solid, return_indices=True)
    band = (alpha > 0) & ~solid
    by, bx = np.nonzero(band)
    ny, nx = qy[by, bx], qx[by, bx]
    my = np.clip(2 * ny - by, 0, H - 1)
    mx = np.clip(2 * nx - bx, 0, W - 1)
    inside = solid[my, mx]
    img[by, bx] = np.where(inside[:, None], img[my, mx], img[ny, nx])
    if debug:
        Image.fromarray((np.dstack([alpha, band, solid]) * 255).astype(np.uint8)).save(debug / f"{out_path.stem}_alpha.png")

    if debug:
        debug.mkdir(parents=True, exist_ok=True)
        vis = src * 0.5
        vis[..., 0] += 127 * hole
        vis[..., 1] += 127 * (alpha > 0.5) * ~hole
        Image.fromarray(np.clip(vis, 0, 255).astype(np.uint8)).save(debug / f"{out_path.stem}_mask.png")
    rgba = np.dstack([np.clip(img, 0, 255), alpha * 255])
    if r.get("rotate"):  # level a garment the model wore at a tilt (degrees, counter-clockwise)
        rgba = rotate(rgba, r["rotate"])
    if r.get("shear"):
        rgba = shear(rgba, r["shear"])
    H, W = rgba.shape[:2]
    img, alpha = rgba[..., :3], rgba[..., 3] / 255
    ys, xs = np.nonzero(alpha > 0.03)
    border = max(2, int(max(np.ptp(ys), np.ptp(xs)) * 0.01 + 0.5))
    cy0, cy1, cx0, cx1 = ys.min() - border, ys.max() + 1 + border, xs.min() - border, xs.max() + 1 + border
    rgba = np.clip(rgba, 0, 255).round().astype(np.uint8)
    canvas = np.zeros((cy1 - cy0, cx1 - cx0, 4), np.uint8)
    sy0, sx0 = max(cy0, 0), max(cx0, 0)
    canvas[sy0 - cy0 : min(cy1, H) - cy0, sx0 - cx0 : min(cx1, W) - cx0] = rgba[sy0 : min(cy1, H), sx0 : min(cx1, W)]
    Image.fromarray(canvas, "RGBA").save(out_path)
    print(out_path, canvas.shape)


if __name__ == "__main__":
    os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
    main()
