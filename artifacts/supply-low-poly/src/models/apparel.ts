import type { ProductSummary } from "../lib/product"
import { circle, type Mesh, type Ring, type Point, type Paint } from "./mesh"

const sides = [-1, 1]
const seam = 0x242430
function coat(m: Mesh, id: string) {
  const orange = id.includes("orange")
  const cloth = orange ? 0xff692d : 0x353541
  const edge = orange ? 0xb4311b : seam
  const baffle = (x: number, y: number, w: number, d: number, h: number, shift = 0) => {
    m.turn(
      cloth,
      [
        [-0.5, 0.94],
        [-0.32, 1],
        [0.14, 1.018],
        [0.4, 0.99],
        [0.5, 0.94]
      ].map(([v, r]) => [y + v * h, w * r, d * r, x + shift * v]),
      12
    )
  }
  for (let i = 0; i < 10; i++) {
    const y = -1.29 + i * 0.243
    baffle(0, y, 0.905 + 0.048 * Math.sin(i * 0.32), 0.526, 0.244)
    for (const s of sides)
      baffle(s * (1.36 - 0.042 * i), y, 0.219 + 0.008 * i, 0.292, 0.244, -s * 0.042)
  }
  baffle(0, 1.052, 0.833, 0.454, 0.268)
  m.turn(cloth, [
    [0.82, 0.62, 0.45, 0, -0.12],
    [1.32, 0.707, 0.52, 0, -0.15],
    [1.61, 0.61, 0.44, 0, -0.19],
    [1.76, 0.36, 0.28, 0, -0.19],
    [1.78, 0.15, 0.17, 0, -0.19]
  ])
  m.ball(0x464350, 0, 1.366, 0.15, 0.53, 0.371, 0.285)
  for (const s of sides) {
    m.path(
      edge,
      0.023,
      [0, 1.06, 0.55],
      [s * 0.54, 1.4, 0.286],
      [s * 0.51, 1.6, 0.168],
      [0, 1.767, 0.05]
    )
    m.rod(edge, [s * 0.52, -1.18, 0.455], [s * 0.72, -0.53, 0.361], 0.024)
    m.rod(cloth, [s * 0.46, 1.32, 0.35], [s * 0.085, 1.1, 0.45], 0.092)
    m.rod(edge, [s * 1.35, -1.42, 0], [s * 1.36, -1.35, 0], 0.217)
  }
  m.rod(edge, [0, -1.41, 0.537], [0, 1.12, 0.537], 0.033)
  m.rod(0xedd5a7, [0, -1.38, 0.564], [0, 1.12, 0.564], 0.011)
  m.box(seam, 0.47, 0.724, 0.495, 0.32, 0.147, 0.048)
  m.box(0xc7c3e6, 0.47, 0.745, 0.522, 0.255, 0.03, 0.012)
  m.box(0xf55943, 0.47, 0.71, 0.522, 0.255, 0.02, 0.012)
  m.yaw = 0.435
  m.pitch = 0.158
}

function shoe(m: Mesh, id: string) {
  m.pitch = 0.305
  const boot = id.includes("boot"),
    nike = id.includes("nike"),
    asics = id.includes("asics")
  const dress = id.includes("oxford") || id.includes("moccasin")
  const heelLeft = nike || id.includes("oxford") || id.includes("cloudtilt") || boot
  m.yaw = heelLeft ? -0.5 : 0.5
  const length = 3.85,
    height = (length * m.map.height) / m.map.width
  const upper = asics ? 0xe2e1db : nike ? 0xff692a : m.color(0.37, 0.58),
    sole = m.color(0.6, 0.86, 0xf8efde)
  const profile: Point[][] = []
  for (let j = 0; j <= 22; j++) {
    const u = 0.022 + (0.954 * j) / 22
    let top = 1,
      bottom = 0
    for (let k = 0; k < 120; k++)
      if (
        m.map.data[
          (Math.floor((k / 120) * m.map.height) * m.map.width + Math.floor(u * m.map.width)) * 4 + 3
        ] > 124
      ) {
        top = Math.min(k / 120, top)
        bottom = k / 120
      }
    if (top >= bottom) continue
    const x = length * (u - 0.5),
      y = height * (0.5 - top),
      b = height * (0.5 - bottom)
    const w =
      (0.27 +
        0.255 * Math.sin(Math.PI * u) +
        (heelLeft ? -0.08 : 0.08) * Math.sin(u * 2 * Math.PI)) *
      (j === 0 || j === 22 ? 0.52 : 1)
    profile.push([
      [x, b, -w * 0.84],
      [x, b, w * 0.84],
      [x, b + 0.13, w],
      [x, b + (y - b) * 0.5, w],
      [x, y - (y - b) * 0.17, w * 0.82],
      [x, y, w * 0.47],
      [x, y, -w * 0.47],
      [x, y - (y - b) * 0.17, -w * 0.82],
      [x, b + (y - b) * 0.5, -w],
      [x, b + 0.13, -w]
    ])
  }
  const side: Paint = ([x, y]) => [0.5 + x / length, 0.5 - y / height]
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1],
      b = profile[i]
    for (let k = 0; k < a.length; k++) {
      const l = (k + 1) % a.length
      const opening = heelLeft ? i < 8 : i > 14
      const paint = k === 0 ? sole : k === 5 ? (opening ? seam : upper) : side
      m.face(paint, a[k], a[l], b[l], b[k])
    }
    if (!boot && !id.includes("moccasin") && i > 6 && i < 14) {
      const [x, y, z] = b[5]
      const lace = nike ? 0xff9028 : dress ? seam : 0xfff9ef
      m.path(
        lace,
        0.033,
        [x, y - 0.057, -z * 1.42],
        [x, y + 0.037, -z * 0.73],
        [x, y + 0.037, z * 0.73],
        [x, y - 0.057, z * 1.42]
      )
    }
  }
  m.face(upper, ...profile[0])
  m.face(upper, ...profile[profile.length - 1])
  if (!dress)
    for (let i = 2; i < profile.length - 2; i++) {
      const [x, y, z] = profile[i][0]
      m.rod(i % 3 === 1 ? sole : seam, [x, y, z], [x, y, -z], 0.038, 0.038, 6)
    }
}

function garment(m: Mesh, { slug: id, group }: ProductSummary) {
  const folded = id.startsWith("bigotti")
  if (folded) {
    m.box(m.color(0.25, 0.45), 0, 0, 0, 2, 2.88, 0.6, 0.09)
    m.face(
      ([x, y]) => [0.5 + x * 0.46, 0.5 - y * 0.33],
      [-0.97, -1.44, 0.31],
      [0.97, -1.44, 0.31],
      [0.97, 1.44, 0.31],
      [-0.97, 1.44, 0.31]
    )
    return
  }
  const hoodie = /hood|jacket/.test(id),
    tee = group === "tees"
  const col = m.color(0.39, 0.6),
    height = tee ? 2.87 : 3.25
  const print: Paint = ([x, y, z]) => [
    0.5 + x / (tee ? 3.76 : 3.49),
    0.51 - y / height + (z < 0 ? 0.018 : 0)
  ]
  const torso: Ring[] = [
    [-1.4, 0.948, 0.469],
    [-1.27, 0.96, 0.49],
    [-0.44, 0.893, 0.47],
    [0.52, 0.99, 0.54],
    [0.93, 1.022, 0.5],
    [1.15, 0.847, 0.43],
    [1.31, 0.457, 0.31]
  ]
  m.turn(print, torso)
  if (hoodie) m.ball(col, 0, 1.25, -0.145, 0.71, 0.537, 0.58)
  m.turn(col, [
    [1.26, 0.52, 0.37],
    [1.42, 0.473, 0.35]
  ])
  m.turn(seam, [
    [1.42, 0.417, 0.31],
    [1.435, 0.41, 0.31]
  ])
  for (const s of sides) {
    const sleeve: Ring[] = tee
      ? [
          [0.093, 0.31, 0.375, s * 1.445],
          [0.69, 0.341, 0.437, s * 1.22],
          [1.127, 0.215, 0.283, s * 0.882]
        ]
      : [
          [-1.38, 0.18, 0.24, s * 1.4],
          [-1.19, 0.221, 0.27, s * 1.39],
          [0.04, 0.263, 0.36, s * 1.23],
          [0.89, 0.313, 0.406, s * 1.01],
          [1.1, 0.22, 0.34, s * 0.878]
        ]
    m.turn(col, sleeve, 9)
    if (group === "shirts")
      m.face(col, [0, 1.14, 0.49], [s * 0.47, 1.41, 0.31], [s * 0.625, 0.828, 0.52])
  }
  if (id.includes("zip") || id.includes("jacket"))
    m.rod(seam, [0, -1.4, 0.504], [0, 1.21, 0.528], 0.018)
  if (group === "shirts")
    for (let i = 0; i < 7; i++) m.ball(0xeee9e2, 0, -1.19 + i * 0.364, 0.537, 0.033)
}

export function apparel(m: Mesh, p: ProductSummary) {
  const { slug: id, group } = p
  if (group === "shoes") shoe(m, id)
  else if (id.includes("down-sweater") || id.includes("micro-puff")) coat(m, id)
  else if (group === "sunglasses") {
    for (const s of sides) {
      m.ball(0x7cbde8, s * 0.78, 0, 0, 0.675, 0.617, 0.091)
      const rim = circle(16, (t) => [s * 0.78 + 0.687 * Math.cos(t), 0.62 * Math.sin(t), 0])
      m.path(0xeae6da, 0.062, ...rim, rim[0])
      m.path(
        0xeae6da,
        0.05,
        [s * 1.46, 0.245, 0],
        [s * 1.52, 0.245, -1.59],
        [s * 1.43, -0.13, -2.1]
      )
    }
    m.rod(0xf2efee, [-0.22, 0.21, 0], [0.22, 0.21, 0], 0.065)
  } else if (group === "accessories") {
    m.pitch = 0.55
    const leather = id.includes("dark") ? 0x71392c : 0xb95d32
    for (let i = 0; i < 2; i++) {
      const a = circle(24, (t) => [
        Math.cos(t) * (1.43 - i * 0.24),
        -0.31,
        Math.sin(t) * (1.43 - i * 0.24)
      ])
      m.join(
        leather,
        a,
        a.map(([x, , z]) => [x, 0.31, z])
      )
    }
    m.path(
      0xcfcbd6,
      0.067,
      [-0.45, 0.33, 1.45],
      [0.45, 0.33, 1.45],
      [0.45, -0.33, 1.45],
      [-0.45, -0.33, 1.45],
      [-0.45, 0.33, 1.45]
    )
  } else if (id.includes("socks")) {
    for (const s of sides) {
      m.rod(0xa2a3b4, [s * 0.474, -0.92, 0], [s * 0.474, 1.28, 0], 0.37, 0.415)
      m.rod(0x898ba0, [s * 0.474, -0.92, 0], [s * 0.474, -0.994, 1.06], 0.37)
      m.ball(seam, s * 0.474, -0.994, 1.06, 0.36)
      for (let i = 0; i < 3; i++)
        m.rod(seam, [s * 0.474, 0.68 + i * 0.17, 0], [s * 0.474, 0.75 + i * 0.17, 0], 0.418)
    }
  } else if (group === "bottoms" || group === "basics") {
    const shorts = /short|brief/.test(id),
      bottom = shorts ? (id.endsWith("-xs") ? -0.84 : -0.91) : -2.32,
      col = m.color(0.29, 0.32)
    m.turn(col, [
      [0.02, 1, 0.45],
      [0.96, 0.92, 0.42]
    ])
    m.turn(group === "basics" ? seam : col, [
      [0.94, 0.93, 0.44],
      [1.17, 0.922, 0.435]
    ])
    for (const s of sides) {
      m.turn(col, [
        [bottom, shorts ? 0.49 : 0.29, 0.31, s * 0.613],
        [bottom + 0.137, shorts ? 0.49 : 0.3, 0.325, s * 0.612],
        [0.36, 0.511, 0.43, s * 0.51]
      ])
      m.rod(seam, [s * 0.48, 0.81, 0.39], [s * 0.81, 0.45, 0.29], 0.017)
      if (/jogger|short/.test(id))
        m.rod(0xded7d0, [s * 0.052, 1.04, 0.447], [s * 0.117, 0.46, 0.48], 0.017)
    }
  } else garment(m, p)
}

export function carry(m: Mesh, id: string) {
  const color = id.includes("bone")
    ? 0xeee2ce
    : id.includes("black")
      ? 0x252530
      : id.includes("ocean")
        ? 0x377294
        : id.includes("eclipse")
          ? 0x993539
          : id.includes("coyote")
            ? 0x977144
            : id.includes("sage")
              ? 0x909582
              : id.includes("ash")
                ? 0xd6c9b7
                : id.includes("cloud")
                  ? 0xf4efe9
                  : 0x545361
  const pack = id.includes("everyday"),
    tote = id.includes("tote"),
    roller = id.includes("roller")
  const wallet = /wallet|cardprotector/.test(id),
    cube = id.includes("cube")
  const w = pack || roller || tote ? 1 : 1.5,
    h = pack || roller ? 1.45 : wallet || tote ? 1 : cube ? 0.51 : 0.79,
    d = wallet ? 0.12 : tote ? 0.314 : id.includes("cube-medium") ? 1.5 : 0.71
  const body = id.includes("secrid") ? 0xd7373e : color
  if (id.includes("wash-pouch")) {
    const small = id.includes("small")
    m.pitch = 0.43
    m.turn(body, [
      [-0.81, 1.32, 0.55],
      [-0.67, 1.52, 0.74],
      [0.46, 1.56, 0.67],
      [0.74, 1.3, 0.575]
    ])
    m.turn(seam, [
      [0.72, 1.31, 0.591],
      [0.78, 1.31, 0.591]
    ])
    if (!small) {
      const lining = id.includes("ocean") || id.includes("eclipse") ? 0xffc587 : 0x36313f
      for (const s of sides) {
        m.rod(lining, [-1.23, 0.74, 0.39 * s], [1.23, 0.74, 0.39 * s], 0.066)
        m.rod(body, [-1.29, 0.79, 0.5 * s], [1.29, 0.79, 0.5 * s], 0.061)
      }
      m.box(lining, 0, 0.78, 0, 2.29, 0.04, 0.18, 0.08)
    }
    m.box(seam, 0, 0.15, 0.719, 0.32, 0.27, 0.05)
    m.box(0xefe4d0, 0, 0.15, 0.75, 0.15, 0.047, 0.015)
    m.path(seam, 0.054, [1.41, 0.52, 0], [1.77, 0.77, 0], [1.82, 0.37, 0], [1.46, 0.18, 0])
    return
  }
  if (!pack) {
    if (id.includes("duffel") || tote) {
      m.turn(body, [
        [-h, w * 0.81, d * 0.74],
        [-h * 0.74, w, d],
        [h * 0.72, w, d],
        [h, w * 0.85, d * 0.72]
      ])
    } else m.box(body, 0, 0, 0, w * 2, h * 2, d * 2, d * 0.32)
    m.box(seam, 0, h * 0.74, 0, 2 * w + 0.03, 0.061, d * 2 + 0.02, d * 0.32)
    if (!wallet) m.box(0xbf805a, 0.64 * w, h * 0.658, d + 0.036, 0.103, 0.253, 0.057)
    if (cube) {
      m.box(body, 0, h + 0.023, 0, w * 1.89, 0.08, d * 1.82, 0.22)
      for (const s of sides)
        m.path(
          seam,
          0.043,
          [s * 0.44, h, d],
          [s * 0.44, h - 0.23, d + 0.063],
          [0, h - 0.23, d + 0.063]
        )
    }
    if (roller) for (let i = -3; i <= 3; i++) m.box(0x383746, i * 0.243, 0, d, 0.061, 2.05, 0.079)
    if (id.includes("secrid")) {
      for (let i = -16; i <= 16; i++) m.box(0xb72231, i * 0.084, 0, d, 0.019, 1.94, 0.012)
      for (let i = 0; i < 3; i++)
        m.box(
          [0xf3af4e, 0x6990ad, 0xd2c2a8][i],
          0.41 - i * 0.15,
          0,
          -0.09 + i * 0.09,
          2.94,
          1.84,
          0.045
        )
    }
  }
  if (pack) {
    m.turn(body, [
      [-1.45, 0.857, 0.65],
      [-1.21, 1.064, 0.75],
      [0.534, 1.09, 0.75],
      [1.29, 1.05, 0.74],
      [1.51, 0.817, 0.61]
    ])
    m.turn(seam, [
      [-1.46, 0.857, 0.65],
      [-1.25, 1.06, 0.754]
    ])
    m.turn(seam, [
      [0.69, 1.121, 0.78],
      [0.76, 1.121, 0.78]
    ])
    m.turn(body, [
      [0.76, 1.131, 0.801],
      [1.27, 1.09, 0.76],
      [1.56, 0.83, 0.621]
    ])
    for (const s of sides) {
      m.path(
        seam,
        0.121,
        [s * 0.49, 1.34, -d],
        [s * 0.52, 1, -1.24],
        [s * 0.62, -0.4, -1.21],
        [s * 0.76, -1.14, -d]
      )
      m.box(body, s * 0.973, -0.677, 0, 0.286, 1.26, 0.953, 0.11)
      m.path(seam, 0.035, [s * 0.73, -1.22, 0.6], [s * 0.837, -0.15, 0.56], [s * 0.751, 0.69, 0.59])
      m.rod(seam, [s * 0.918, -0.014, 0.419], [s * 1.1, -0.05, -0.4], 0.056)
      m.box(0xc58650, s * 0.812, 0.376, 0.621, 0.073, 0.241, 0.05)
    }
    m.box(0x36343f, 0, 0.55, 0.742, 0.27, 0.95, 0.12, 0.04)
    for (let j = 0; j < 4; j++) m.box(0x918078, 0, 0.123 + 0.183 * j, 0.82, 0.23, 0.041, 0.062)
    m.loft(body, [
      [
        [-0.86, 0.656, 0.53],
        [0, 0.46, 0.849],
        [0.86, 0.656, 0.53],
        [0, 0.56, -0.33]
      ],
      [
        [-0.94, 1.38, 0.51],
        [0, 1.54, 0.81],
        [0.94, 1.38, 0.51],
        [0, 1.54, -0.5]
      ]
    ])
    m.box(0xb1a997, 0, 0.473, 0.9, 0.26, 0.17, 0.113)
    m.path(seam, 0.033, [-0.894, 0.672, 0.542], [0, 0.466, 0.876], [0.894, 0.672, 0.542])
    m.box(0xb2794f, 0.52, 1.201, 0.739, 0.254, 0.122, 0.031)
  }
  if (pack || tote || roller || id.includes("duffel")) {
    const rise = roller ? 1.46 : pack && !tote ? 0.31 : 0.98
    for (const s of sides)
      m.path(
        seam,
        0.073,
        [-0.55, h, s * d * 0.56],
        [-0.49, h + rise, s * d * 0.56],
        [0.49, h + rise, s * d * 0.56],
        [0.55, h, s * d * 0.56]
      )
  }
  if (roller)
    for (const s of sides) for (const t of sides) m.ball(seam, s * 0.79, -1.59, t * 0.51, 0.205)
  if (id.includes("field-pouch"))
    m.path(seam, 0.06, [-1.42, 0.62, 0], [-1.06, 2.09, 0], [0.65, 2.39, 0], [1.44, 0.62, 0])
}
