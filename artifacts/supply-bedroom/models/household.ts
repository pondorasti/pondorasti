import { type Mesh, type Ring, type Point, type Paint, sample } from "./mesh"

const white = 0xf8f7f2,
  black = 0x242532,
  steel = 0xb5b6be
const sides = [-1, 1]

/** Follow the alpha silhouette of the product shot to form a faceted lathe.
 * Oval sections give flat pump bottles and refill pouches their shallower sides. */
export function packageModel(m: Mesh, id: string) {
  const pouch = /micro-ingredients|earplugs|10-lb/.test(id)
  const flat = /cerave|cremo|listerine|jack-black|perwoll|milk-baobab|dove/.test(id)
  const tube = /cream-20|foam-1|sun-|sunscreen|joseon/.test(id)
  const { width, height, data } = m.map
  const aspect = width / height
  const pump = /cremo|cerave-(daily|foaming|hydrating)|dove|innisfree|milk-baobab/.test(id)
  const start = pump ? 0.226 : 0
  const profile: Ring[] = []
  for (let j = 0; j <= 32; j++) {
    const v = start + ((0.995 - start) * j) / 32
    let left = 1,
      right = 0
    for (let col = 0; col < width; col++)
      if (data[sample(m.map, col / width, v) + 3] > 140) {
        left = Math.min(col / width, left)
        right = Math.max(col / width, right)
      }
    if (right <= left) continue
    const r = aspect * (right - left) * 1.46
    const depth = pouch ? 0.19 + v * 0.29 : flat ? 0.6 : tube ? Math.min(1, v * 2 + 0.08) : 1
    profile.push([1.5 - v * 3, r, r * depth, 3 * aspect * ((left + right) * 0.5 - 0.5)])
  }
  const paint: Paint = ([x, y]) => [0.5 + x / (aspect * 3), 0.5 - y / 3]
  const rings = profile.map(([y, w, d, x = 0]) =>
    Array.from({ length: 14 }, (_, j): Point => {
      const a = ((j + 0.5) * Math.PI) / 7
      const shape = (v: number) => Math.sign(v) * Math.abs(v) ** (pouch || flat ? 0.57 : 1)
      return [x + w * shape(Math.sin(a)), y, d * shape(Math.cos(a))]
    })
  )
  m.face(m.color(0.5, start + 0.034, white), ...rings[0])
  for (let j = 1; j < rings.length; j++) {
    const a = rings[j - 1],
      b = rings[j]
    for (let k = 0; k < a.length; k++) {
      const l = (k + 1) % a.length
      const mid = (a[k][1] + b[k][1]) / 2
      m.face(
        a[k][2] + a[l][2] < 0 ? m.color(0.34, 0.5 - mid / 3, white) : paint,
        a[k],
        a[l],
        b[l],
        b[k]
      )
    }
  }
  m.face(m.color(0.5, 0.953, white), ...rings[rings.length - 1])
  if (pump) {
    const c = /cerave/.test(id) ? white : black
    const cap = m.color(0.5, 0.2, c)
    m.rod(cap, [0, 0.76, 0], [0, 1.12, 0], 0.221)
    m.rod(c, [0, 1.09, 0], [0, 1.39, 0], 0.099)
    m.box(c, 0.18, 1.412, 0, 0.69, 0.132, 0.209, 0.043)
  }
  m.yaw = -0.36
  m.pitch = 0.167
}

export function book(m: Mesh, pages: number) {
  m.yaw = -0.56
  m.pitch = 0.24
  const w = (m.map.width / m.map.height) * 3,
    d = 0.11 + Math.min(0.66, pages * 0.00086),
    cover = m.color(0.04, 0.41)
  m.box(0xf8edda, 0, 0, 0, w - 0.05, 2.94, d)
  for (let j = 0; j < 17; j++) m.box(0xd8c6b9, 0, 0, d * (j / 17 - 0.5), w - 0.043, 2.945, 0.005)
  m.box(cover, 0, 0, -d / 2, w, 3, 0.056)
  m.box(cover, 0, 0, d / 2, w, 3, 0.056)
  m.box(cover, -w / 2 + 0.014, 0, 0, 0.079, 3, d + 0.058, 0.024)
  m.face(
    ([x, y]) => [0.5 + x / w, 0.5 - y / 3],
    [-w / 2, -1.5, d / 2 + 0.03],
    [w / 2, -1.5, d / 2 + 0.03],
    [w / 2, 1.5, d / 2 + 0.03],
    [-w / 2, 1.5, d / 2 + 0.03]
  )
  m.box(white, w * 0.23, -1.15, -d / 2 - 0.034, 0.42, 0.28, 0.015)
  for (let i = 0; i < 10; i++)
    m.box(
      black,
      w * 0.23 - 0.17 + i * 0.037,
      -1.15,
      -d / 2 - 0.044,
      i % 3 ? 0.014 : 0.023,
      0.216,
      0.01
    )
}

export function linens(m: Mesh, id: string) {
  const towels = id.includes("towel") || id.includes("bath-sheets"),
    pillow = id.includes("pillow")
  const cloth = towels ? 0x555360 : 0xfaf7f4
  const count = pillow && !id.includes("case") ? 1 : /comforter|throw|core/.test(id) ? 3 : 2
  const h = pillow ? 0.36 : id.includes("throw") ? 0.27 : id.includes("comforter") ? 0.255 : 0.178
  const w = id.includes("hand-towels") ? 1.04 : 1.52
  if (id.includes("casper")) {
    for (const s of sides) m.box(cloth, 0, 0.16 * s, 0, 3, 0.29, 1.87, 0.31)
    m.box(0xc6c4c4, 0, 0, 0, 3.01, 0.056, 1.88, 0.31)
    m.box(0x444d68, -0.93, 0, 0.95, 0.28, 0.12, 0.02)
    return
  }
  if (id.includes("marlow")) {
    m.box(0x4ca792, 1.525, 0, 0, 0.185, 0.02, 0.24)
    for (const x of sides)
      for (const z of sides)
        m.rod(cloth, [x * 0.84, 0, z * 0.46], [x * 1.44, 0, z * 0.96], 0.27, 0.055)
  }
  if (id.includes("checkered")) {
    for (let x = -3; x <= 3; x++)
      for (let z = -2; z <= 2; z++) {
        m.box(
          (x + z) % 2 ? 0xf6f0de : 0xe1d9cf,
          x * 0.414,
          h * 5.1,
          z * 0.396,
          0.404,
          0.087,
          0.396,
          0.055
        )
      }
  }
  for (let i = 0; i < count; i++) {
    if (pillow) m.ball(cloth, 0, i * 0.63, 0, w, 0.44, 1, 12)
    else {
      m.box(cloth, 0, i * h * 2.06, 0, w * 2, h * 2, 2.14, 0.147)
      m.rod(cloth, [-w + 0.13, i * h * 2.06, 1], [w - 0.13, i * h * 2.06, 1], h)
      if (towels)
        for (let j = 0; j < 3; j++)
          m.box(0x383844, w - 0.28 + j * 0.067, i * h * 2.06 + h, 0, 0.034, 0.017, 2.09)
    }
  }
}

export function household(m: Mesh, id: string) {
  if (/aranet|scale|floss|tessan/.test(id)) {
    const scale = id.includes("scale"),
      d = scale ? 0.115 : 0.54
    if (scale) m.pitch = 0.61
    m.box(scale ? black : white, 0, 0, 0, 2.3, 2.3, d, 0.147)
    const half = 1.042,
      z = d / 2 + 0.004
    m.face(
      ([x, y]) => [0.5 + x * 0.44, 0.5 - y * 0.44],
      [-half, -half, z],
      [half, -half, z],
      [half, half, z],
      [-half, half, z]
    )
    if (id.includes("tessan"))
      for (const s of sides) m.box(steel, s * 0.34, 0, -0.56, 0.12, 0.32, 0.62)
  } else if (id.includes("razor") || id.includes("bodygroom") || id.includes("toothbrush")) {
    const brush = id.includes("toothbrush"),
      r = brush ? 0.195 : 0.34
    m.turn(black, [
      [-1.6, r * 0.71, r * 0.71],
      [-1.49, r, r],
      [-0.59, r * 0.75, r * 0.77],
      [0.316, r * 1.09, r],
      [0.85, r * 0.84, r * 0.88]
    ])
    m.rod(steel, [0, 0.85, 0], [0, 1.39, 0], r * 0.83, r * 0.54)
    m.ball(steel, 0, 0.13, r, 0.099)
    if (id.includes("braun")) {
      m.ball(steel, 0, 0.35, 0.26, 0.274, 0.565, 0.112)
      m.ball(black, 0, 0.32, 0.358, 0.172, 0.31, 0.047)
      m.turn(black, [
        [-1.61, 0.667, 0.667, 1.24],
        [-1.39, 0.718, 0.718, 1.24],
        [-0.09, 0.583, 0.583, 1.24],
        [0.16, 0.469, 0.469, 1.24]
      ])
      m.turn(steel, [
        [-0.34, 0.617, 0.617, 1.24],
        [-0.266, 0.617, 0.617, 1.24]
      ])
      m.ball(0x545868, 1.24, 0.153, 0, 0.321, 0.052, 0.321)
      m.ball(0x7cc9ef, 1.24, -0.719, 0.691, 0.053)
    }
    if (brush) m.rod(white, [0, 1.39, 0], [0, 1.39, 0.29], 0.14)
    else {
      m.box(black, 0, 1.28, 0, 1.04, 0.54, 0.58, 0.116)
      for (let i = -1; i <= 1; i++)
        m.rod(steel, [-0.51, 1.54, i * 0.178], [0.51, 1.54, i * 0.178], 0.081)
    }
  } else if (id.includes("tongue-scraper")) {
    m.path(
      steel,
      0.049,
      [-0.81, -1.46, 0],
      [-0.26, 1.23, 0],
      [-0.14, 1.38, 0],
      [0.14, 1.38, 0],
      [0.26, 1.23, 0],
      [0.81, -1.46, 0]
    )
  } else if (id.includes("quicksand")) {
    m.pitch = 0.4
    const ceramic = 0xeee7db
    m.turn(
      ceramic,
      [
        [-0.53, 0.98, 0.98],
        [-0.47, 1, 1],
        [0.44, 1, 1],
        [0.45, 0.887, 0.887],
        [0.623, 0.883, 0.883]
      ],
      16
    )
    m.rod(0xc9ad83, [0, 0.62, 0], [0, 0.627, 0], 0.799, 0.799, 16)
    m.rod(0xe4dabd, [0, 0.63, 0], [0, 0.671, 0], 0.758, 0.758, 16)
    m.rod(ceramic, [-0.51, 0.36, -0.36], [-0.51, 0.697, -0.53], 1, 1, 16)
    const label: Paint = ([x, y]) => [0.715 + x * 0.242, 0.792 - y * 0.337]
    for (let j = -5; j < 5; j++) {
      const edge = (i: number, y: number): Point => [
        Math.sin(i * 0.16) * 1.01,
        y,
        Math.cos(i * 0.16) * 1.01
      ]
      m.face(label, edge(j, -0.295), edge(j + 1, -0.295), edge(j + 1, 0.242), edge(j, 0.242))
    }
  } else if (id.includes("zima")) {
    m.turn(white, [
      [-0.69, 1, 1],
      [-0.49, 1.22, 1.22],
      [0.44, 1.03, 1.03],
      [0.6, 0.911, 0.911]
    ])
    m.turn(steel, [
      [0.6, 0.92, 0.92],
      [0.63, 0.92, 0.92]
    ])
    m.turn(white, [
      [0.63, 0.92, 0.92],
      [0.72, 0.87, 0.87]
    ])
    m.ball(0x8898cb, 0, 0.01, 1.128, 0.12, 0.12, 0.02)
  } else if (id.includes("waterpik")) {
    m.box(white, 0, -0.61, 0, 1.9, 1.4, 1.5, 0.29)
    m.box(0xa6c5df, 0, 0.7, 0, 1.96, 1.18, 1.49, 0.28)
    m.box(white, 0, 1.31, 0, 2, 0.12, 1.51, 0.29)
    m.rod(steel, [0, -0.54, 0.7], [0, -0.54, 0.92], 0.413)
    m.rod(white, [1.16, -0.83, 0], [1.16, 0.99, 0], 0.148)
    m.path(steel, 0.044, [1.16, 0.97, 0], [1.16, 1.56, 0], [1.37, 1.64, 0])
  } else if (id.includes("ironing-board")) {
    m.box(0x888694, 0, 0.61, 0, 3.83, 0.147, 1.03, 0.431)
    for (const s of sides)
      for (const t of sides)
        m.rod(black, [s * 1.24, 0.58, t * 0.29], [-s * 1.24, -1.05, t * 0.29], 0.046)
  } else if (id.includes("steam-compact")) {
    m.turn(steel, [
      [-0.5, 1.52, 0.72],
      [-0.37, 1.52, 0.72]
    ])
    m.turn(0x618294, [
      [-0.37, 1.5, 0.71],
      [-0.01, 1.1, 0.54, 0.21],
      [0.28, 0.78, 0.47, 0.53]
    ])
    m.path(white, 0.14, [-0.44, 0.06, 0], [0.02, 0.71, 0], [1.22, 0.71, 0], [1.31, -0.01, 0])
  } else if (id.includes("joseph")) {
    m.box(0xd5c6ad, 0, 0, 0, 2.2, 2.82, 1.5, 0.21)
    m.box(white, 0, 1.43, 0, 2.23, 0.12, 1.54, 0.2)
    for (const s of sides) m.ball(black, s * 0.518, 1.501, 0, 0.429, 0.018, 0.481)
  } else if (id.includes("laundry-bags")) {
    for (let i = 0; i < 3; i++) {
      m.box(white, (i - 1) * 0.67, 0.346 * i, -i * 0.33, 1.62, 2.08, 0.27, 0.081)
      m.box(0xbdada3, (i - 1) * 0.67, 0.346 * i + 0.732, -i * 0.33, 1.62, 0.239, 0.29)
    }
  } else if (id.includes("mask")) {
    for (const s of sides) m.ball(black, s * 0.657, 0, 0, 0.809, 0.651, 0.298)
    m.path(black, 0.131, [-1.4, 0, 0], [-1, 0, -1.21], [1, 0, -1.21], [1.4, 0, 0])
  } else if (id.includes("plush")) {
    m.ball(0xbd875c, 0, 0, -0.65, 0.78, 0.654, 1.04)
    m.ball(0x85b7a3, 0, 0.14, 0.61, 0.94, 0.74, 0.811)
    for (const s of sides) {
      m.rod(0x85b7a3, [s * 0.74, 0.29, 0.56], [s * 1.81, 0.75, 0.4], 0.39, 0.035)
      m.rod(0x453e52, [s * 0.21, 0.132, 1.41], [s * 0.53, 0.24, 1.3], 0.045)
      m.ball(0x85b7a3, s * 0.817, -0.27, 0.13, 0.221)
    }
  } else if (id.includes("mattress")) {
    m.box(white, 0, 0, 0, 2.3, 0.643, 3.42, 0.154)
    m.box(0x3879ac, 0, -0.24, 0, 2.32, 0.112, 3.44, 0.154)
  } else if (id.includes("bed-frame")) {
    for (const s of sides) {
      m.box(black, s * 1.1, 0, 0, 0.1, 0.18, 3.5)
      for (let j = -1; j <= 1; j++) m.box(black, s * 1.1, -0.34, j * 1.7, 0.094, 0.72, 0.1)
    }
    for (let i = -5; i <= 5; i++) m.box(black, 0, 0, i * 0.339, 2.22, 0.091, 0.091)
  } else return false
}
