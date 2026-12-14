import { circle, type Mesh, type Point } from "./mesh"

const graphite = 0x484850,
  steel = 0xbcc2cc,
  black = 0x181823,
  white = 0xf7f9ff

function laptop(m: Mesh) {
  m.yaw = 0.58
  m.pitch = 0.39
  m.box(graphite, 0, 0, 0, 3.2, 0.14, 2.16, 0.13)
  m.box(0x73717b, 0, 0.075, 0, 3.19, 0.026, 2.15, 0.1)
  m.box(0x585861, 0, 0.093, 0.59, 1.28, 0.012, 0.81, 0.04)
  m.box(black, 0, 0.094, -0.37, 2.72, 0.016, 1.04, 0.03)
  for (let row = 0; row < 6; row++)
    for (let key = 0; key < 14; key++) {
      if (row === 5 && key >= 5 && key <= 9) continue
      const wide = row === 5 && key === 4
      m.box(
        0x363640,
        (key - 6.5 + (wide ? 2.5 : 0)) * 0.19,
        0.117,
        -0.79 + row * 0.168,
        wide ? 1.118 : 0.165,
        0.034,
        0.14,
        0.014
      )
    }
  for (const side of [-1, 1]) {
    for (let j = 0; j < 12; j++)
      m.box(graphite, side * 1.47, 0.092, -0.83 + j * 0.085, 0.12, 0.008, 0.017)
    for (let j = 0; j < 3; j++) m.box(black, side * 1.6, 0, -0.76 + j * 0.26, 0.01, 0.052, 0.14)
  }
  m.box(0x373740, 0, 0.049, 1.08, 0.48, 0.038, 0.01)
  const panel = (x: number, y: number, z: number): Point => [
    x,
    0.08 + y - z * 0.19,
    -0.99 + z + y * -0.19
  ]
  function patch(color: number, x: number, y: number, x2: number, y2: number, z: number) {
    m.face(color, panel(x, y, z), panel(x2, y, z), panel(x2, y2, z), panel(x, y2, z))
  }
  m.loft(
    0x383846,
    [-0.09, 0].map((z) => [
      panel(-1.59, 0, z),
      panel(1.59, 0, z),
      panel(1.59, 2, z),
      panel(1.51, 2.08, z),
      panel(-1.51, 2.08, z),
      panel(-1.59, 2, z)
    ])
  )
  patch(0x10101b, -1.56, 0.015, 1.56, 2.025, 0.005)
  // Sunset and layers of mountains on the open display.
  const sky = [
    0x45296e, 0x983e83, 0xeb6978, 0xff9d62, 0xffb65e, 0xff906b, 0xfb747c, 0xed6689, 0xe5619d,
    0xc05ba4, 0xa056aa, 0x7950b3, 0x5848a6, 0x373887, 0x30247a, 0x221b5a
  ]
  sky.forEach((c, i) => patch(c, -1.515, 0.09 + i * 0.119, 1.515, 0.09 + (i + 1) * 0.119, 0.01))
  m.face(
    0xffeb94,
    ...circle(18, (t) => panel(0.37 + Math.cos(t) * 0.358, 0.88 + Math.sin(t) * 0.358, 0.015))
  )
  for (let i = 0; i < 3; i++) patch(0xff895a, -0.02, 0.68 + i * 0.07, 0.76, 0.697 + i * 0.07, 0.018)
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 42; j++) {
      const x = -1.51 + j * 0.072
      const h = (k: number) =>
        0.24 +
        Math.abs(k - 0.4) * 0.42 +
        Math.sin(k * 6 + i) * 0.12 +
        Math.cos(k * 15 + 4 * i) * 0.04 -
        i * 0.16
      patch(
        [0x984484, 0x592f80, 0x221c54][i],
        x,
        0.09,
        x + 0.073,
        Math.max(0.1, h(x) + 0.27),
        0.02 + i * 0.006
      )
    }
  for (let i = 0; i < 28; i++) {
    const x = Math.sin(i * 791) * 1.42,
      y = 1.36 + 0.55 * Math.abs(Math.sin(i * 478))
    patch(0xffedc9, x, y, x + 0.018, y + 0.017, 0.022)
  }
  patch(0x10101b, -0.15, 1.92, 0.15, 2, 0.04)
  m.ball(black, 0, 1.12, -1.304, 0.18, 0.2, 0.05)
  m.rod(black, [0, 1.34, -1.33], [0.09, 1.43, -1.35], 0.04)
}

function watch(m: Mesh, round: boolean) {
  m.yaw = -0.62
  m.pitch = 0.32
  for (let j = 0; j < 32; j++) {
    const t = (j * Math.PI) / 16,
      q = ((j + 1) * Math.PI) / 16
    const edge = (a: number, x: number): Point => [x, Math.sin(a) * 1.38, Math.cos(a) * 1.23]
    const strap = round ? 0xb3b8bf : j % 2 ? 0x57535a : 0x464349
    m.loft(
      strap,
      [t, q].map((a) => [
        edge(a, -0.58),
        edge(a, 0.58),
        [0.58, Math.sin(a) * 1.29, Math.cos(a) * 1.14],
        [-0.58, Math.sin(a) * 1.29, Math.cos(a) * 1.14]
      ])
    )
    if (!round)
      for (let i = -5; i <= 5; i++)
        m.rod(0x85808a, edge(t, i * 0.1), edge(q, i * 0.1 + 0.03), 0.012, 0.012, 4)
  }
  if (round) m.rod(steel, [0, 0, 1], [0, 0, 1.42], 1.12, 1.12, 24)
  else {
    const rim = (z: number, r: number) =>
      circle(24, (a) => [
        Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.5 * r,
        Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.5 * r * 1.16,
        z
      ])
    m.loft(0x777582, [rim(0.91, 0.82), rim(0.98, 0.94), rim(1.4, 0.94), rim(1.49, 0.87)])
    m.loft(black, [rim(1.49, 0.88), rim(1.53, 0.82)])
    m.rod(graphite, [0.85, 0.48, 1.19], [1.08, 0.48, 1.19], 0.19)
    m.rod(0xeeeeff, [1.08, 0.48, 1.19], [1.09, 0.48, 1.19], 0.11)
  }
  const z = round ? 1.43 : 1.54
  m.rod(black, [0, 0, z - 0.015], [0, 0, z], round ? 1.02 : 0.77, round ? 1.02 : 0.77, 24)
  if (round) {
    for (let j = 0; j < 60; j++) {
      const tick = (r: number): Point => [
        Math.sin((Math.PI * j) / 30) * r,
        Math.cos((Math.PI * j) / 30) * r,
        z + 0.017
      ]
      m.rod(white, tick(0.986), tick(j % 5 ? 0.934 : 0.869), j % 5 ? 0.009 : 0.018)
    }
    m.rod(white, [0, 0, z + 0.025], [0.636, 0.58, z + 0.025], 0.046, 0.017)
    for (let i = 0; i < 3; i++) {
      const x = [0.11, -0.41, 0.46][i],
        y = [0.52, -0.17, -0.28][i]
      m.rod(graphite, [x, y, z], [x, y, z + 0.04], 0.3)
      m.rod(
        0xffd634,
        [x, y, z + 0.058],
        [x + Math.cos(4 + i * 2) * 0.231, y + Math.sin(4 + i * 2) * 0.231, z + 0.058],
        0.027
      )
      for (let j = 0; j < 12; j++)
        m.ball(
          steel,
          x + Math.sin((Math.PI * j) / 6) * 0.251,
          y + Math.cos((Math.PI * j) / 6) * 0.251,
          z + 0.041,
          0.014
        )
    }
  } else
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 39 - i * 5; j++) {
        const pos = (k: number): Point => [
          Math.sin(k * 0.145) * (0.68 - i * 0.18),
          Math.cos(k * 0.145) * (0.68 - i * 0.18),
          z + 0.02
        ]
        m.rod([0xff2150, 0xb8ff15, 0x10eaff][i], pos(j), pos(j + 1), 0.074, 0.074, 6)
      }
}
function phone(m: Mesh, caseOnly: boolean) {
  m.yaw = 0.55
  m.pitch = 0.24
  const body = (z: number) =>
    circle(32, (t) => [
      Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.28,
      Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** 0.2 * 2.04,
      z
    ])
  m.loft(steel, [body(-0.13), body(0.13)])
  m.face(white, ...body(0.132))
  m.face(caseOnly ? 0xececf6 : 0x15152a, ...body(-0.14))
  m.box(caseOnly ? 0xc5c4ce : 0xe0e2f0, -0.36, 1.36, 0.2, 1.04, 1.07, 0.14, 0.09)
  if (!caseOnly) {
    for (const [x, y] of [
      [-0.6, 1.63],
      [-0.6, 1.07],
      [-0.13, 1.35]
    ]) {
      m.rod(0x94929e, [x, y, 0.27], [x, y, 0.37], 0.235)
      m.rod(black, [x, y, 0.37], [x, y, 0.38], 0.204)
      m.rod(0x3d4064, [x, y, 0.38], [x, y, 0.39], 0.11)
      m.ball(0x828ab0, x - 0.04, y + 0.05, 0.4, 0.04)
    }
    m.ball(steel, 0, 0, 0.14, 0.23, 0.26, 0.015)
    m.rod(steel, [0, 0.28, 0.15], [0.12, 0.4, 0.15], 0.046)
    m.ball(0x39429b, 0, 0.94, -0.145, 0.94, 0.96, 0.01)
    m.ball(0x8b78cd, 0, -0.97, -0.145, 0.94, 0.93, 0.01)
  }
  m.box(0x898693, -1, 0.65, 0, 0.06, 0.48, 0.09)
}
export function technology(m: Mesh, id: string) {
  if (id.includes("macbook")) return laptop(m)
  if (id.includes("watch") || id.startsWith("ressence")) return watch(m, id.startsWith("ressence"))
  if (id.includes("iphone")) return phone(m, id.startsWith("jetech"))
  if (id.includes("airpods")) {
    m.turn(white, [
      [-1.1, 0.78, 0.21],
      [-1, 1.1, 0.42],
      [-0.8, 1.24, 0.52],
      [0.14, 1.24, 0.52]
    ])
    m.turn(0xb4b7c7, [
      [0.14, 1.18, 0.47],
      [0.17, 1.18, 0.47]
    ])
    m.turn(white, [
      [0.17, 1.25, 0.5, 0, -0.63],
      [0.61, 1.17, 0.47, 0, -0.78],
      [0.74, 0.92, 0.37, 0, -0.84]
    ])
    m.ball(0x48ec69, 0, -0.28, 0.522, 0.042)
    for (const s of [-1, 1]) {
      m.rod(white, [s * 0.46, 0.05, 0], [s * 0.73, 1.14, 0.18], 0.15, 0.18)
      m.ball(white, s * 0.63, 1.12, 0.18, 0.44, 0.39, 0.37)
      m.ball(0xd8dce5, s * 0.32, 1.03, 0.34, 0.24, 0.24, 0.24)
      m.ball(black, s * 0.77, 1.18, 0.531, 0.13, 0.056, 0.03)
      m.ball(black, s * 0.25, 1.03, 0.55, 0.083, 0.098, 0.041)
    }
  } else if (id.includes("cable")) {
    for (let j = 0; j < 4; j++) {
      const pt = (i: number): Point => [
        1.24 * Math.sin((i * Math.PI) / 12),
        1.24 * Math.cos((i * Math.PI) / 12),
        j * 0.135
      ]
      for (let i = 0; i < 24; i++) m.rod(graphite, pt(i), pt(i + 1), 0.074)
    }
    for (let i = -1; i <= 1; i++) {
      m.rod(graphite, [0, -1.2, 0.47], [i * 0.69, 0.21, 0.53], 0.075)
      m.box(black, i * 0.69, 0.46, 0.53, 0.32, 0.55, 0.23, 0.05)
      m.box(steel, i * 0.69, 0.86, 0.53, 0.26, 0.24, 0.12)
    }
  } else if (id.includes("charger")) {
    m.box(0x737686, 0, 0, 0, 1.65, 2, 1.52, 0.13)
    m.box(black, 0, 0, 0.76, 1.5, 1.86, 0.04)
    for (let i = -1; i <= 1; i++)
      m.box(0x4981cf, 0, i * 0.5, 0.79, i === -1 ? 0.79 : 0.51, 0.19, 0.05)
    for (const s of [-1, 1]) m.box(steel, s * 0.35, 0, -1.06, 0.12, 0.33, 0.61)
  } else if (id.includes("mic-mini")) {
    for (const s of [-1, 1]) {
      m.box(graphite, s * 0.65, s * 0.34, 0, 1.07, 1.12, 0.71, 0.1)
      m.box(black, s * 0.65, s * 0.34, -0.42, 0.91, 0.98, 0.22, 0.04)
      m.ball(0xff493a, s * 0.65 + 0.3, s * 0.34 + 0.32, 0.36, 0.066)
      for (let j = -2; j < 3; j++)
        m.box(black, s * 0.65 + j * 0.15, s * 0.34 + 0.56, 0, 0.084, 0.02, 0.37)
    }
  } else if (id.includes("roborock")) {
    m.box(black, 0, 0, -0.2, 2.65, 3.3, 1.95, 0.18)
    m.box(0x383647, 0, 0.5, 0.81, 2.52, 2.16, 0.07)
    m.box(0xa09eac, 0, -0.39, 0.86, 1.6, 0.048, 0.04)
    m.turn(
      graphite,
      [
        [-1.62, 1.23, 1.23, 0, 1.43],
        [-1.12, 1.23, 1.23, 0, 1.43]
      ],
      20
    )
    m.ball(black, 0, -1.11, 1.48, 0.52, 0.12, 0.52)
  } else if (id.includes("zojirushi")) {
    m.pitch = 0.5
    m.turn(0xb4a39c, [
      [-0.87, 1.1, 1.36],
      [-0.7, 1.38, 1.56],
      [0.47, 1.38, 1.56]
    ])
    m.turn(0x584646, [
      [0.47, 1.41, 1.6],
      [0.73, 1.38, 1.57],
      [1, 1.14, 1.25]
    ])
    m.box(0xf4dfbf, 0, 0.52, 1.42, 1.35, 0.66, 0.28, 0.12)
    m.box(0x968957, 0, 0.54, 1.57, 0.63, 0.35, 0.02)
    for (const s of [-1, 1]) m.ball(0xcf763c, s * 0.48, 0.5, 1.57, 0.13, 0.13, 0.03)
    m.ball(black, 0, 1, -0.53, 0.35, 0.06, 0.35)
  } else if (id.includes("dyson-v15")) {
    m.path(0xd5b532, 0.075, [0, -1.5, 0], [0.48, 1.17, 0])
    m.box(graphite, 0, -1.63, 0, 1.42, 0.31, 0.61)
    m.rod(0x67629b, [-0.67, -1.61, 0.31], [0.67, -1.61, 0.31], 0.13)
    m.rod(steel, [0.39, 0.86, 0], [0.61, 1.65, 0], 0.33)
    m.rod(0x8040ab, [0.5, 1.42, 0.52], [0.5, 1.42, -0.52], 0.22)
    m.box(graphite, 0.91, 1, 0, 0.3, 0.81, 0.47)
  } else if (id.includes("sunday-light")) {
    m.pitch = -0.4
    m.turn(
      white,
      [
        [-0.04, 1.7, 1.7],
        [0.04, 1.7, 1.7]
      ],
      24
    )
    for (const s of [-1, 1]) m.rod(steel, [s * 1.39, 0, 0], [s * 0.27, 1.27, 0], 0.015)
    m.box(steel, 0, 1.3, 0, 0.64, 0.1, 0.37)
  } else return false
}
