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
"""Lifts the subject out of each image with BiRefNet and crops it to the subject plus a thin
transparent border. Images that are already cut out are only cropped, without loading the model.
Used by scripts/images.ts; run through uv, which installs the locked dependencies
(cutout.py.lock) on first use.

    uv run --locked --script scripts/cutout.py <out-dir> <image>...

Writes <out-dir>/<n>.png for the nth image that changed and prints "<n>\t<image>\t<action>"
for it, where <action> is "lifted" when a background was removed and "cropped" otherwise.

The model is BiRefNet (MIT, https://github.com/ZhengPeng7/BiRefNet) at 1024x1024, pinned to a
Hugging Face revision and downloaded to the Hugging Face cache on first use (about 450 MB). It
runs on Apple silicon (MPS), CUDA, or the CPU (much slower). Its soft mask is kept as the alpha,
narrowed back to the model's own edge width after scaling up from 1024x1024, and the colour of
each edge pixel is carried out from the pixels the model is sure belong to the subject (pymatting's
multilevel foreground estimation), so no background shows through it. Edges stay clean on light
and dark cards, even for a white subject on a white or grey background. A pale pouch whose bottom
melts into a pure white backdrop has its bottom edge refitted to its seam (refit_bottom).
"""

import math
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MODEL = "ZhengPeng7/BiRefNet"
REVISION = "e2bf8e4460fc8fa32bba5ea4d94b3233d367b0e4"
SIZE = 1024
# Alpha at or below this counts as background when finding the subject's bounds.
CLEAR = 8
# The transparent border left around the subject, as a share of its longer side.
BORDER_SHARE = 0.01
# Alpha at or above this is the subject itself; softer pixels take their colour from it.
SOLID = 0.98
# Enclosed holes (see enclosed_background): how far, out of 255 in any channel, a pixel may be from
# the background colour to count as background, ...
HOLE_TOLERANCE = 2
# ... the smallest hole, as a share of the image, ...
HOLE_MIN_SHARE = 0.002
# ... and how far, out of 255, the pixels just around a hole must be from the background colour, so
# only a flat patch of backdrop behind a crisp rim counts, not a highlight fading into a white
# subject.
HOLE_RIM = 12
# Bottom refit (see refit_bottom): the bottom share of the subject that's looked at, ...
SEAM_BAND = 0.12
# ... how far, out of 255 in any channel, a pixel may be from a white backdrop to count as
# backdrop-coloured, and how far it must be to count as certainly the subject, ...
SEAM_BACKDROP = 1
SEAM_EVIDENCE = 6
# ... and how many backdrop-coloured pixels per column the mask must cover there before the bottom
# is refitted. Subjects the model cuts cleanly cover well under one.
SEAM_OVERREACH = 4


def edge(a: np.ndarray) -> np.ndarray:
    return np.concatenate([a[0], a[-1], a[1:-1, 0], a[1:-1, -1]])


def has_background(alpha: np.ndarray) -> bool:
    """Most of the outer edge is opaque. Images already cut out only touch the edge where the
    subject runs off it."""
    e = edge(alpha)
    return (e > CLEAR).sum() * 2 > e.size


def subject_bounds(alpha: np.ndarray):
    """The smallest (x0, y0, x1, y1) box holding every pixel that isn't background."""
    ys, xs = np.nonzero(alpha > CLEAR)
    if not len(xs):
        return None
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


class Matte:
    """BiRefNet, loaded on first use so runs with nothing to cut out stay fast."""

    def __init__(self):
        self.model = None

    def __call__(self, rgb: np.ndarray) -> np.ndarray:
        import torch
        import torch.nn.functional as F

        if self.model is None:
            from transformers import AutoModelForImageSegmentation

            self.device = (
                "mps" if torch.backends.mps.is_available()
                else "cuda" if torch.cuda.is_available()
                else "cpu"
            )
            self.dtype = torch.float32 if self.device == "cpu" else torch.float16
            self.model = AutoModelForImageSegmentation.from_pretrained(
                MODEL, revision=REVISION, trust_remote_code=True
            )
            self.model.to(self.device, self.dtype).eval()
        h, w = rgb.shape[:2]
        x = torch.from_numpy(rgb).permute(2, 0, 1)[None].float()
        x = F.interpolate(x, size=(SIZE, SIZE), mode="bilinear", align_corners=False, antialias=True)
        mean = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1)
        std = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1)
        x = ((x - mean) / std).to(self.device, self.dtype)
        with torch.no_grad():
            pred = self.model(x)[-1].sigmoid().float()
        pred = F.interpolate(pred, size=(h, w), mode="bilinear", align_corners=False)
        return pred[0, 0].clamp(0, 1).cpu().numpy().astype(np.float64)


def sharpen(alpha: np.ndarray) -> np.ndarray:
    """Scaling the model's mask up from SIZE widens every edge by the same factor, so a crisp edge
    fades out over several pixels, with background around it. Steepens the ramp by that factor
    around its midpoint, which is where the edge lies, so edges are as wide as the model drew them."""
    factor = max(alpha.shape) / SIZE
    if factor <= 1:
        return alpha
    return np.clip((alpha - 0.5) * factor + 0.5, 0, 1)


def decontaminate(rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """The subject's own colour at its edges, carried out from the pixels the model is sure belong
    to it. Solving each edge pixel for its own colour instead trusts the soft alpha, and where that
    is off, the background shows through: a grey fringe, or a bright rim around a white subject."""
    from pymatting import estimate_foreground_ml

    solid = alpha >= SOLID
    return np.clip(estimate_foreground_ml(rgb, solid.astype(np.float64) if solid.any() else alpha), 0, 1)


def enclosed_background(rgb: np.ndarray, alpha: np.ndarray):
    """The model sometimes keeps the backdrop seen through an opening in the subject (the loop of
    a Dyson fan) as part of the subject. Finds each such hole: a patch, not touching the image's
    edges, of the backdrop's colour (the colour of a plain, uniform outer edge), large,
    behind a crisp rim, and kept as subject by the model. Returns the alpha to multiply the mask
    by, 0 in the holes and ramping up over their rims by how far each pixel is from the backdrop's
    colour, or None when there are none, so every other cut-out is left exactly as it was."""
    from scipy import ndimage

    image = rgb * 255
    border = edge(image)
    backdrop = np.median(border, axis=0)
    if (np.abs(border - backdrop).max(-1) <= HOLE_TOLERANCE).mean() < 0.9:
        return None
    distance = np.abs(image - backdrop).max(-1)
    labels, _ = ndimage.label(distance <= HOLE_TOLERANCE)
    outside = set(np.unique(edge(labels)))
    keep = np.ones_like(alpha)
    found = False
    for label, (rows, cols) in enumerate(ndimage.find_objects(labels), 1):
        if label in outside:
            continue
        # Room for the rim around the hole, which may reach past its bounding box.
        rows = slice(max(rows.start - 3, 0), rows.stop + 3)
        cols = slice(max(cols.start - 3, 0), cols.stop + 3)
        hole = labels[rows, cols] == label
        if hole.sum() < HOLE_MIN_SHARE * alpha.size or alpha[rows, cols][hole].mean() < 0.5:
            continue
        rim = ndimage.binary_dilation(hole, iterations=3) & ~ndimage.binary_dilation(hole)
        contrast = np.median(distance[rows, cols][rim])
        if contrast < HOLE_RIM:
            continue
        found = True
        # Compression leaves specks and edge pixels a little off the backdrop's colour: grow the
        # hole through pixels much closer to the backdrop than to its rim, and fill it in.
        grown, _ = ndimage.label(distance[rows, cols] < contrast / 3)
        hole = ndimage.binary_fill_holes(grown == grown[hole][0])
        near = ndimage.binary_dilation(hole, iterations=2) & ~hole
        patch = keep[rows, cols]
        patch[hole] = 0
        patch[near] = np.minimum(patch[near], np.clip(distance[rows, cols][near] / contrast, 0, 1))
    return keep if found else None


def refit_bottom(rgb: np.ndarray, alpha: np.ndarray):
    """A white pouch on a pure white backdrop (Micro Ingredients' bags) has a bottom gusset only a
    level or two off the backdrop, closed by a thin seam line. The model can't see where it ends:
    its mask runs past the bag over plain backdrop in places and bites into the bag in others, so
    the bottom edge comes out wavy. When the mask covers plenty of backdrop-coloured pixels
    connected to the image's edges along the subject's bottom, finds the lowest pixel in each
    column that is certainly the subject (the seam, or the bag above a gap in it), fits a smooth
    curve along their lower envelope, and returns the alpha with the bottom cut along that curve,
    anti-aliased. Returns None otherwise, so every other cut-out is left exactly as it was."""
    from scipy import ndimage

    image = rgb * 255
    border = edge(image)
    backdrop = np.median(border, axis=0)
    if backdrop.min() < 250 or (np.abs(border - backdrop).max(-1) <= HOLE_TOLERANCE).mean() < 0.9:
        return None
    solid = alpha >= 0.5
    rows = np.nonzero(solid.any(1))[0]
    if not len(rows):
        return None
    top = int(rows.max() - SEAM_BAND * (rows.max() - rows.min()))
    distance = np.abs(image - backdrop).max(-1)
    labels, _ = ndimage.label(distance <= SEAM_BACKDROP)
    outside = np.isin(labels, np.setdiff1d(np.unique(edge(labels)), [0]))
    columns = np.nonzero(solid[top:].any(0))[0]
    if (solid & outside)[top:].sum() < SEAM_OVERREACH * len(columns):
        return None
    # The lowest certain subject pixel in each column, near the model's own edge (not specks).
    sure = (distance >= SEAM_EVIDENCE) & ndimage.binary_dilation(solid, iterations=40)
    sure[:top] = False
    xs, bottoms = [], []
    for x in columns:
        ys = np.nonzero(sure[:, x])[0]
        if len(ys):
            xs.append(x)
            bottoms.append(ys.max() + 1.0)
    if len(xs) < 10:
        return None
    xs, bottoms = np.array(xs), np.array(bottoms)

    def fit(keep):
        return ndimage.gaussian_filter1d(np.interp(xs, xs[keep], bottoms[keep]), 20, mode="nearest")

    # The seam is the lowest thing along every stretch of columns: start from that lower envelope
    # (dropping columns where a gap in the seam shows only the bag above it), then refine.
    envelope = ndimage.gaussian_filter1d(
        ndimage.maximum_filter1d(bottoms, 81, mode="nearest"), 20, mode="nearest"
    )
    keep = bottoms - envelope > -8
    for _ in range(6):
        residual = bottoms - fit(keep)
        keep = (residual > -3) & (residual < 6)
    curve = fit(keep)
    # Coverage of the area above the curve, rendered at 8x and averaged down.
    h, w = alpha.shape
    scale = 8
    x = np.arange(xs[0], xs[-1] + 1)
    y = np.interp(x, xs, curve)
    x0, y0 = xs[0], max(top - 2, 0)
    big_h, big_w = (h - y0) * scale, (x[-1] + 1 - x0) * scale
    yy = (np.arange(big_h) + 0.5) / scale + y0
    xx = (np.arange(big_w) + 0.5) / scale + x0
    above = yy[:, None] < np.interp(xx, x + 0.5, y)[None, :]
    coverage = np.zeros_like(alpha)
    coverage[:y0] = 1
    coverage[y0:, x0:x[-1] + 1] = above.reshape(h - y0, scale, -1, scale).mean((1, 3))
    # Below the band's top, the model still decides the sides: fill each row between its
    # leftmost and rightmost solid pixel, keep its soft values outside them.
    sides = alpha.copy()
    for row in range(y0, h):
        cols = np.nonzero(solid[row])[0]
        if len(cols):
            sides[row, cols[0]:cols[-1] + 1] = 1
    out = alpha.copy()
    out[y0:] = np.minimum(sides[y0:], coverage[y0:])
    return out


def clear_white_background(rgba: np.ndarray):
    """Fallback when the model finds no subject: clears the near-white background connected to
    the image's edges."""
    from scipy import ndimage

    white = (rgba[..., :3] >= 235).all(-1)
    if edge(white).sum() * 2 <= edge(white).size:
        return None
    labels, _ = ndimage.label(white)
    touching = np.unique(edge(labels))
    background = np.isin(labels, touching[touching > 0])
    out = rgba.copy()
    out[background] = 0
    return out


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        print("usage: cutout.py <out-dir> <image>...", file=sys.stderr)
        sys.exit(2)
    out_dir, paths = Path(args[0]), args[1:]
    matte = Matte()
    for index, path in enumerate(paths):
        try:
            original = np.asarray(Image.open(path).convert("RGBA"))
        except OSError:
            print(f"{path}: can't read", file=sys.stderr)
            continue
        image = original
        if has_background(original[..., 3]):
            rgb = original[..., :3].astype(np.float64) / 255
            alpha = matte(rgb)
            if (alpha * 255 > CLEAR).any():
                if (holes := enclosed_background(rgb, alpha)) is None:
                    fg = decontaminate(rgb, alpha)
                    alpha = sharpen(alpha)
                else:
                    print(f"{path}: cleared the backdrop seen through the subject", file=sys.stderr)
                    fg = decontaminate(rgb, alpha * holes)
                    alpha = sharpen(alpha) * holes
                if (refit := refit_bottom(rgb, alpha)) is not None:
                    print(f"{path}: refitted the bottom edge to the seam", file=sys.stderr)
                    alpha = refit
                    fg = decontaminate(rgb, alpha)
                image = (np.dstack([fg, alpha]) * 255).round().astype(np.uint8)
            elif (cleared := clear_white_background(original)) is not None:
                print(f"{path}: no subject found, cleared the white background instead", file=sys.stderr)
                image = cleared
            else:
                print(f"{path}: no subject found, left as is", file=sys.stderr)
                continue
        bounds = subject_bounds(image[..., 3])
        if bounds is None:
            continue
        x0, y0, x1, y1 = bounds
        h, w = image.shape[:2]
        # A thin transparent border keeps the edges clear, so a cropped boxy subject doesn't read
        # as a background on the next run, and an image that already has one is left alone.
        border = max(2, math.floor(max(x1 - x0, y1 - y0) * BORDER_SHARE + 0.5))
        gaps = [x0, y0, w - x1, h - y1]
        if image is original and all(1 <= g <= border + 2 for g in gaps):
            continue
        crop = image[y0:y1, x0:x1]
        canvas = np.zeros((y1 - y0 + border * 2, x1 - x0 + border * 2, 4), np.uint8)
        canvas[border:border + crop.shape[0], border:border + crop.shape[1]] = crop
        Image.fromarray(canvas, "RGBA").save(out_dir / f"{index}.png")
        action = "cropped" if image is original else "lifted"
        print(f"{index}\t{path}\t{action}", flush=True)


if __name__ == "__main__":
    os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
    main()
