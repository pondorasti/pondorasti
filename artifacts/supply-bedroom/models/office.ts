import { type Mesh, type Point } from "./mesh"

const black = 0x24242c,
  graphite = 0x484953,
  white = 0xf8f6f4,
  steel = 0xaaaab1,
  wood = 0xbc7953
const sides = [-1, 1]

function chair(m: Mesh, lounge: boolean) {
  m.yaw = -0.63
  m.pitch = 0.29
  m.rod(black, [0, -1.6, 0], [0, -0.43, 0], 0.115)
  m.rod(steel, [0, -1, 0], [0, -0.55, 0], 0.081)
  for (let i = 0; i < 5; i++) {
    const t = i * 1.257,
      x = Math.sin(t) * 1.05,
      z = Math.cos(t) * 1.05
    m.rod(graphite, [0, -1.31, 0], [x, -1.51, z], 0.13, 0.062, 6)
    if (!lounge) m.rod(black, [x - 0.09, -1.65, z], [x + 0.09, -1.65, z], 0.139)
  }
  if (lounge) {
    m.yaw = 0.85
    m.pitch = 0.38
    // Separate plywood shells, upholstered pads and the matching footstool.
    for (const [x, y, z, w, d] of [
      [0, -0.39, 0, 1.25, 1.04],
      [0.46, -0.48, 2.47, 1.01, 0.72]
    ]) {
      m.box(wood, x, y - 0.18, z, w * 2, 0.16, d * 2, 0.31)
      m.box(black, x, y, z, w * 2 - 0.04, 0.29, d * 2, 0.27)
      m.ball(0x35343a, x, y + 0.093, z, w, 0.237, d, 14)
      for (const side of sides) m.ball(black, x + side * 0.48, y + 0.31, z, 0.059, 0.02, 0.065)
    }
    for (const [y, z] of [
      [0.41, -0.94],
      [1.35, -1.237]
    ]) {
      m.box(wood, 0, y, z - 0.14, 2.24, 0.92, 0.26, 0.116)
      m.box(black, 0, y, z, 2.156, 0.926, 0.38, 0.168)
      m.ball(0x38373e, 0, y, z + 0.145, 1.074, 0.464, 0.22, 16)
      for (const side of sides) m.ball(black, side * 0.44, y, z + 0.345, 0.055, 0.053, 0.022)
    }
    m.rod(black, [0.46, -0.62, 2.47], [0.46, -1.32, 2.47], 0.107)
    for (const s of sides) {
      m.rod(steel, [s * 0.61, -0.5, -0.81], [s * 0.61, 1.48, -1.505], 0.065)
      m.box(wood, s * 1.13, -0.08, -0.02, 0.12, 0.61, 1.26, 0.045)
      m.box(black, s * 1.13, 0.196, 0, 0.528, 0.212, 1.58, 0.15)
      m.ball(0x323138, s * 1.13, 0.27, 0, 0.27, 0.14, 0.797)
      for (const t of sides)
        m.rod(graphite, [0.46, -1.22, 2.47], [0.46 + s * 0.64, -1.51, 2.47 + t * 0.42], 0.09, 0.052)
    }
    return
  }
  m.box(black, 0, -0.63, 0, 1.12, 0.29, 0.83, 0.12)
  m.ball(graphite, 0, -0.37, 0.06, 1.02, 0.17, 0.97)
  const outline: Point[] = [
    [-0.52, -0.28, -0.72],
    [-0.76, 0.19, -0.8],
    [-0.99, 1.29, -0.91],
    [-0.88, 1.52, -0.94],
    [-0.58, 1.6, -0.98],
    [0.58, 1.6, -0.98],
    [0.88, 1.52, -0.94],
    [0.99, 1.29, -0.91],
    [0.76, 0.19, -0.8],
    [0.52, -0.28, -0.72]
  ]
  m.face(0x585866, ...outline)
  m.path(black, 0.086, ...outline, outline[0])
  for (let i = 0; i < 30; i++) {
    const y = i * 0.054,
      w = 0.73 + 0.188 * y - 0.87 * Math.max(0, y - 1.29)
    m.rod(0x323239, [-w, y, -0.73 - y * 0.113], [w, y, -0.73 - y * 0.113], 0.018, 0.018, 4)
    m.rod(black, [-0.82, -0.218, 0.025 * i], [0.82, -0.218, 0.025 * i], 0.009, 0.009, 4)
  }
  m.path(graphite, 0.091, [0, -0.62, 0], [0, -0.5, -0.94], [0, 1.13, -1.12])
  for (const s of sides) {
    m.path(
      black,
      0.079,
      [s * 0.25, -0.65, 0.1],
      [s * 0.98, -0.44, -0.49],
      [s * 1.06, 0.25, -0.39],
      [s * 1.06, 0.35, -0.16]
    )
    m.box(black, s * 1.06, 0.37, 0.05, 0.32, 0.16, 0.91, 0.12)
    m.rod(graphite, [s * 0.96, -0.35, -0.47], [s * 0.87, -0.4, 0.87], 0.103, 0.13)
    m.rod(graphite, [0, 0.35, -1.06], [s * 0.83, 0.82, -1.03], 0.073)
  }
  m.rod(black, [-0.87, -0.4, 0.87], [0.87, -0.4, 0.87], 0.116)
}

export function office(m: Mesh, id: string) {
  if (id.includes("chair")) chair(m, id.includes("eames"))
  else if (id.includes("dresser")) {
    m.box(0x473132, 0, 0, 0, 2.3, 3.5, 1.32, 0.12)
    for (let j = -2; j < 3; j++) {
      m.box(0xa26d54, 0, j * 0.68, 0.69, 2.22, 0.636, 0.16, 0.05)
      m.box(black, 0, j * 0.68 + 0.13, 0.81, 0.63, 0.08, 0.11)
    }
  } else if (id.includes("trackpad")) {
    m.pitch = 0.61
    m.box(steel, 0, 0, 0, 3, 0.11, 2.12, 0.12)
    m.box(0x404046, 0, 0.061, 0, 3, 0.02, 2.12, 0.12)
  } else if (id.includes("screenbar")) {
    m.rod(graphite, [-2, 0, 0], [2, 0, 0], 0.125)
    m.box(white, 0, -0.1, 0.05, 3.69, 0.06, 0.09)
    m.box(black, 0, 0, -0.36, 0.6, 0.41, 0.65)
    m.turn(graphite, [
      [-0.58, 0.345, 0.345, 0, 0.6],
      [-0.45, 0.345, 0.345, 0, 0.6]
    ])
  } else if (id.includes("purifier")) {
    m.turn(steel, [
      [-2, 0.58, 0.58],
      [-0.43, 0.58, 0.58]
    ])
    for (let j = 0; j < 20; j++)
      m.turn(0x858595, [
        [-1.87 + j * 0.07, 0.585, 0.585],
        [-1.84 + j * 0.07, 0.585, 0.585]
      ])
    m.turn(white, [
      [-0.48, 0.586, 0.586],
      [-0.12, 0.586, 0.586]
    ])
    m.ball(black, 0, -0.31, 0.57, 0.154)
    for (const side of sides) m.rod(white, [side * 0.464, 0.19, 0], [side * 0.464, 1.5, 0], 0.156)
    for (const y of [0.19, 1.5]) {
      const point = (i: number): Point => [
        0.464 * Math.cos(i * 0.262),
        y + (y > 1 ? 1 : -1) * 0.464 * Math.sin(i * 0.262),
        0
      ]
      for (let j = 0; j < 12; j++) m.rod(white, point(j), point(j + 1), 0.16)
    }
  } else if (id.includes("ergotron")) {
    m.box(white, -1.06, -1, 0, 0.64, 0.26, 0.81)
    m.path(
      white,
      id.includes("hx-") ? 0.19 : 0.14,
      [-1.06, -1, 0],
      [-1.06, 0.2, 0],
      [0.24, 0.2, -0.36],
      [0.97, 1, 0.18]
    )
    m.box(black, 1.03, 1, 0.31, 0.81, 0.81, 0.11)
    m.rod(steel, [0.22, -0.02, -0.36], [0.99, 0.77, 0.18], 0.05)
  } else if (id.includes("standing-desk")) {
    m.box(0xe7a25b, 0, 0.93, 0, 3.8, 0.144, 1.96, 0.17)
    for (const s of sides) {
      m.box(black, s * 1.49, 0, 0, 0.23, 1.9, 0.3)
      m.box(graphite, s * 1.49, -0.92, 0, 0.24, 0.13, 1.75)
    }
    m.box(black, 0.94, 0.81, 0.94, 0.52, 0.13, 0.19)
  } else if (id.includes("nest-mini")) {
    m.ball(0xe4dfdd, 0, 0, 0, 1.1, 0.51, 1.1, 16)
    for (let j = 0; j < 4; j++) m.ball(white, (j - 1.5) * 0.22, 0.493, 0, 0.056)
    m.pitch = 0.65
  } else if (id.includes("lamp")) {
    m.turn(black, [
      [-1.65, 0.56, 0.56],
      [-1.57, 0.56, 0.56]
    ])
    m.rod(black, [0, -1.6, 0], [0, 1.8, 0], 0.054)
    ;[0x8558fc, 0x4cbafe, 0x65fbd9, 0xffc748, 0xff445e].forEach((c, i) =>
      m.rod(c, [0, -1.57 + 0.665 * i, 0.04], [0, -0.905 + 0.665 * i, 0.04], 0.033)
    )
  } else if (id.includes("bookshelf")) {
    for (let j = -2; j <= 2; j++) m.box(wood, 0, j * 0.87, 0, 2.12, 0.12, 1.1 - j * 0.14)
    for (const x of sides)
      for (const z of sides)
        m.rod(black, [x * 1.02, -2, z * 0.65], [x * 1.02, 1.88, z * 0.36], 0.067, 0.067, 4)
  } else if (id.includes("kinesis")) {
    m.pitch = 0.83
    m.yaw = 0.2
    for (const s of sides) {
      m.box(graphite, s * 1.13, 0, 0, 1.96, 0.37, 2.13, 0.23)
      m.box(black, s * 1.13, 0.19, 0.71, 1.59, 0.08, 0.64, 0.09)
      for (let row = 0; row < 5; row++)
        for (let key = 0; key < 6; key++)
          m.box(
            key === 0 ? 0x586378 : 0x32313e,
            s * (0.46 + key * 0.27),
            0.25 + 0.04 * (row - 2) ** 2 + 0.022 * (key - 2) ** 2,
            -0.85 + row * 0.26,
            0.24,
            0.22,
            0.23,
            0.04
          )
    }
  } else if (id.includes("stand")) {
    m.box(black, 0, -1, 0, 1.62, 0.12, 1.52, 0.1)
    m.rod(graphite, [0, -1, -0.12], [0, 1, -0.4], 0.112)
    m.box(graphite, 0, 0.74, -0.19, 1.1, 1.25, 0.39, 0.17)
    m.rod(black, [0, 0.75, 0], [0, 0.75, 0.09], 0.5)
  } else if (id.includes("humidifier")) {
    m.box(white, 0, -0.8, 0, 2, 0.84, 1.88, 0.32)
    m.box(0x9eaabe, 0, 0.35, 0, 2, 1.46, 1.88, 0.32)
    m.box(white, 0, 1.15, 0, 2, 0.14, 1.88, 0.32)
    m.box(black, 0, -0.78, 0.951, 0.75, 0.47, 0.03)
    m.rod(white, [0.41, 1.17, 0], [0.41, 1.29, 0], 0.34)
  } else if (id.includes("ultrawide")) {
    const w = id.includes("40-") ? 2.57 : 2.21
    m.rod(steel, [0, -1.38, -0.31], [0, 0.3, -0.31], 0.104)
    m.rod(steel, [-0.89, -1.39, 0], [0.89, -1.39, 0], 0.075)
    m.box(black, 0, 0.25, 0, w * 2, 1.93, 0.26, 0.09)
    m.face(
      ([x, y]) => [0.5 + (0.47 * x) / w, 0.323 - (y - 0.25) * 0.32],
      [-w + 0.05, -0.62, 0.135],
      [w - 0.05, -0.62, 0.135],
      [w - 0.05, 1.16, 0.135],
      [-w + 0.05, 1.16, 0.135]
    )
  } else return false
}
