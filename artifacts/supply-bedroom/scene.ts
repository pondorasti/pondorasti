import * as T from "three"
import { model } from "./models/index"
import data from "./info.json"
import notes from "./notes.json"
const { sin, cos, PI, ceil, max, min, abs } = Math
const V = (...p) => new T.Vector3(...p),
  S = [-1, 1],
  W = 3.26,
  L = 3.38,
  H = 2.86
const ink = 0x282334,
  black = 0x171629,
  white = 0xfff4e6,
  metal = 0x9893ab,
  wood = 0x9e593a,
  oak = 0x985537
const room = new T.Group(),
  catalog = [],
  meshes = []
let seed = 851
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
function group(parent, x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0) {
  const g = new T.Group()
  parent.add(g)
  g.position.set(x, y, z)
  g.rotation.set(pitch, yaw, roll, "YXZ")
  return g
}
function tag(g, key, area, brand = "", extra = {}) {
  const p = data.cat.find((i) => i.slug.startsWith(key))
  let info = { name: key, brand, ...p, area, ...extra }
  g.userData.index = catalog.length
  catalog.push({ g, ...info })
  return g
}
function mesh(g, geo, col, x = 0, y = 0, z = 0, map = "", lit = true) {
  const mat = new T.MeshBasicMaterial({ color: col, side: T.DoubleSide, vertexColors: lit })
  const o = new T.Mesh(geo, mat)
  o.position.set(x, y, z)
  g.add(o)
  o.userData = { map, lit }
  meshes.push(o)
  return o
}
const div = (w, step) => (w > step * 1.6 ? ceil(w / step) : 1)
function box(g, col, x, y, z, w, h, d, step = 0.048) {
  return mesh(g, new T.BoxGeometry(w, h, d, div(w, step), div(h, step), div(d, step)), col, x, y, z)
}
function panel(g, col, x, y, z, w, h, tex = "", lit = true, step = 0.036) {
  return mesh(g, new T.PlaneGeometry(w, h, div(w, step), div(h, step)), col, x, y, z, tex, lit)
}
function ball(g, col, x, y, z, w, h = w, d = w, n = 10) {
  let geo = new T.SphereGeometry(0.5, n, Math.ceil(n * 0.65)).scale(w, h, d).toNonIndexed()
  geo.computeVertexNormals()
  return mesh(g, geo, col, x, y, z)
}
function cyl(g, col, x, y, z, r, h, bt = r, n = 12) {
  return mesh(g, new T.CylinderGeometry(r, bt, h, n, div(h, 0.055)), col, x, y, z)
}
function rod(g, col, a, b, r, r2 = r, n = 8) {
  let v = V(...a),
    q = V(...b),
    p = v.clone().lerp(q, 0.5),
    o = cyl(g, col, p.x, p.y, p.z, r2, v.distanceTo(q), r, n)
  o.quaternion.setFromUnitVectors(V(0, 1, 0), q.sub(v).normalize())
  return o
}
function path(g, c, pts, r = 0.0025) {
  for (let i = 1; i < pts.length; i++) rod(g, c, pts[i - 1], pts[i], r)
}
function grid(g, c, m, n, f, tex = "", lit = true, flat = false) {
  let geo = new T.PlaneGeometry(1, 1, m, n),
    { position: p, uv } = geo.attributes
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...f(uv.getX(i), uv.getY(i)))
  if (flat) geo = geo.toNonIndexed()
  geo.computeVertexNormals()
  return mesh(g, geo, c, 0, 0, 0, tex, lit)
}
function supply(g, key, area, x, y, z, w, h, d, yaw = 0) {
  let p = data.cat.find((i) => i.slug.startsWith(key)),
    o = tag(group(g, x, y, z, yaw), key, area)
  let m = model(p, { data: new Uint8ClampedArray(4), width: 1, height: 1 })
  let bounds = new T.Box3().setFromPoints(m.vertices.map((p) => V(...p.slice(0, 3)))),
    mid = bounds.getCenter(V()),
    size = bounds.getSize(V())
  for (let tex of [false, true]) {
    let pos = [],
      colors = [],
      uv = []
    for (let [a, b, c, k] of m.triangles) {
      if (tex !== k < 0) continue
      let col = new T.Color(tex ? 0xffffff : k)
      for (let j of [a, b, c]) {
        let [X, Y, Z, u, v] = m.vertices[j]
        pos.push(
          ((X - mid.x) * w) / size.x,
          ((Y - bounds.min.y) * h) / size.y,
          ((Z - mid.z) * d) / size.z
        )
        colors.push(col.r, col.g, col.b)
        uv.push(u, 1 - v)
      }
    }
    if (!pos.length) continue
    let geo = new T.BufferGeometry()
    for (let [k, arr, n] of [
      ["position", pos, 3],
      ["base", colors, 3],
      ["uv", uv, 2]
    ])
      geo.setAttribute(k, new T.Float32BufferAttribute(arr, n))
    geo.computeVertexNormals()
    let ob = mesh(o, geo, 0xffffff, 0, 0, 0, tex ? p.slug : "")
    ob.userData.supply = true
  }
  return o
}
const back = group(room, 0, 0, L, PI),
  left = group(room, 0, 0, 0, PI / 2),
  right = group(room, W, 0, 0, -PI / 2)
for (let [g, x, w] of [
  [back, -W / 2, W],
  [left, -L / 2, L],
  [right, L / 2, L]
]) {
  panel(g, 0xffeddb, x, H / 2, 0, w, H, "", true, 0.032)
  box(g, white, x, 0.058, 0.009, w, 0.116, 0.018)
  box(g, 0xefe2dc, x, 0.12, 0.009, w, 0.011, 0.015)
}
panel(room, white, W / 2, H, L / 2, W, L).rotation.x = PI / 2
for (let [x, y, w, h] of [
  [0.25, H / 2, 0.5, H],
  [3.115, H / 2, 0.29, H],
  [1.735, 0.35, 2.47, 0.7],
  [1.735, 2.7, 2.47, 0.32]
])
  panel(room, 0xffeed7, x, y, 0, w, h)
box(room, white, 1.735, 0.707, -0.092, 2.5, 0.034, 0.26)
for (let x of [0.486, 2.984]) box(room, white, x, 1.62, -0.11, 0.028, 1.84, 0.22)
box(room, white, 1.735, 2.488, -0.06, 2.47, 0.105, 0.117)
for (let x of [0.532, 1.32, 2.938]) box(room, 0x928696, x, 1.597, -0.188, 0.064, 1.75, 0.07)
for (let y of [0.754, 1.125, 2.452]) box(room, 0xb3a4a2, 1.735, y, -0.187, 2.46, 0.06, 0.077)
for (let x of [0.57, 1.282]) box(room, ink, x, 1.787, -0.17, 0.025, 1.265, 0.042)
for (let y of [1.17, 2.405]) box(room, metal, 0.927, y, -0.17, 0.721, 0.03, 0.055)
box(room, metal, 1.17, 1.193, -0.129, 0.071, 0.024, 0.046)
path(
  room,
  metal,
  [
    [1.19, 1.195, -0.122],
    [1.19, 1.222, -0.099],
    [1.09, 1.217, -0.092]
  ],
  0.008
)
for (let x of [2.95, 2.932]) rod(room, white, [x, 0.89, -0.04], [x, 2.46, -0.04], 0.002)
ball(room, white, 2.94, 0.87, -0.04, 0.029, 0.055, 0.022)
for (let i = 0; i < 19; i++) {
  let z = ((i + 0.5) * L) / 19,
    x = -((i * 1.014) % 1.46)
  while (x < W) {
    let a = max(x, 0),
      b = min(W, x + 1.46)
    let p = panel(
      room,
      [0xb78267, 0xcf9770, 0xc7916f, 0xb07d62, 0xc78b64][Math.floor(rnd() * 5)],
      (a + b) / 2,
      0,
      z,
      b - a - 0.0013,
      L / 19 - 0.001,
      "wood",
      true,
      0.025
    )
    p.rotation.x = -PI / 2
    x += 1.46
  }
}
panel(room, 0x603c3c, W / 2, -0.003, L / 2, W, L, "", false, 0.6).rotation.x = -PI / 2
for (let vent of [false, true]) {
  let g = group(back, vent ? -2.423 : -0.578, 0, 0.013)
  box(g, ink, 0, 1.016, 0, 0.924, 2.04, 0.018)
  box(g, 0xf3e8de, 0, 1.019, 0.009, 0.913, 2.024, 0.019)
  for (let s of S) {
    box(g, white, 0.485 * s, 1.045, 0.015, 0.046, 2.09, 0.028)
    for (let h of [0.24, 1.016, 1.805]) cyl(g, metal, (vent ? -1 : 1) * 0.458, h, 0.03, 0.007, 0.1)
  }
  box(g, white, 0, 2.065, 0.015, 0.98, 0.049, 0.028)
  if (vent) {
    for (let [h, count] of [
      [0.26, 12],
      [0.974, 18]
    ]) {
      box(g, 0x968888, 0, h + 0.024 * count, 0.021, 0.635, 0.048 * count, 0.006)
      for (let i = 0; i < count; i++)
        box(g, 0xf5ede2, 0, h + 0.025 + i * 0.048, 0.03, 0.636, 0.052, 0.007).rotation.x = -0.36
    }
  } else {
    rod(g, black, [-0.455, 0.035, 0.067], [0.455, 0.035, 0.067], 0.034)
    for (let s of S) ball(g, ink, s * 0.433, 0.041, 0.065, 0.066, 0.088, 0.08)
  }
  let s = vent ? 1 : -1
  rod(g, metal, [s * 0.388, 0.91, 0.018], [s * 0.388, 0.91, 0.031], 0.037)
  rod(g, metal, [s * 0.388, 0.91, 0.032], [s * 0.388, 0.91, 0.088], 0.016)
  box(g, metal, s * 0.337, 0.91, 0.093, 0.125, 0.021, 0.018)
}
box(back, white, -1.159, 1.023, 0.008, 0.073, 0.113, 0.014)
box(back, 0xdbd4ca, -1.159, 1.023, 0.02, 0.036, 0.068, 0.012).rotation.x = -0.1
for (let [g, x] of [
  [back, -1.51],
  [right, 2.84]
]) {
  box(g, white, x, 0.36, 0.009, 0.122, 0.072, 0.016)
  for (let dx of [-0.027, 0.027])
    for (let s of S) box(g, ink, x + dx + s * 0.007, 0.36, 0.02, 0.003, 0.014, 0.002)
}
const dresser = tag(group(room, 0.225, 0, 1.87, PI / 2), "aitjunz", "Notes")
box(dresser, 0x603331, 0, 0.553, 0, 0.734, 1.097, 0.353)
for (let s of S) box(dresser, wood, 0.363 * s, 0.558, 0, 0.024, 1.116, 0.395)
box(dresser, wood, 0, 1.132, 0, 0.746, 0.036, 0.395)
box(dresser, wood, 0, 0.033, 0, 0.71, 0.066, 0.39)
for (let j = 0; j < 5; j++) {
  let y = 1.006 - j * 0.208
  box(dresser, wood, 0, y, 0.176, 0.695, 0.196, 0.039)
  panel(dresser, [0xb36b44, 0xaa6442][j % 2], 0, y, 0.196, 0.69, 0.193, "wood")
  box(dresser, 0x693d34, 0, y + 0.065, 0.198, 0.34, 0.007, 0.008)
}
const noteWall = tag(group(left), "Sticky notes", "Notes", "32 notes")
const write = (x, y, i) => {
  let g = group(noteWall, x, y, 0.004 + (i % 4) * 0.00065, 0, 0, (rnd() - 0.5) * 0.08)
  const curl = 0.004 + rnd() * 0.011
  grid(
    g,
    [0xffed6b, 0xffdd53, 0xfff495, 0xffeb81][i % 4],
    3,
    5,
    (u, v) => [(u - 0.5) * 0.0762, (v - 0.5) * 0.0762, curl * (1 - v) ** 2 * (0.8 + 0.4 * u)],
    "note" + (i % 9)
  )
}
notes.forEach(([a, b, c, d], i) =>
  write(-1.84 + ((a + c) / 2 - 215) * 0.00171, 1.628 + (354 - (b + d) / 2) * 0.00171, i)
)
;[
  [347, 361, 399, 411],
  [401, 362, 453, 412],
  [456, 364, 505, 413],
  [404, 307, 455, 356]
].forEach(([a, b, c, d], i) =>
  write(-2.797 + ((a + c) / 2 - 427) * 0.00142, 1.602 + (387 - (b + d) / 2) * 0.00142, i + 28)
)

const desk = group(room, 0.846, 0.715, 0.086)
const table = tag(group(desk), "fully", "Desk")
const dep = (x) => 0.762 - 0.103 * max(0, 1 - (x / 0.565) ** 2)
grid(
  table,
  0xefad64,
  66,
  36,
  (u, v) => [(u - 0.5) * 1.524, 0, (1 - v) * dep((u - 0.5) * 1.524)],
  "wood"
)
grid(table, 0xd18c49, 66, 2, (u, v) => [(u - 0.5) * 1.524, (v - 1) * 0.029, dep((u - 0.5) * 1.524)])
box(table, wood, 0, -0.017, 0.33, 1.52, 0.018, 0.651)
for (let s of S) {
  box(table, 0xc4844d, 0.76 * s, -0.014, 0.381, 0.004, 0.028, 0.762)
  box(table, ink, s * 0.653, -0.045, 0.375, 0.069, 0.038, 0.612)
  box(table, black, s * 0.653, -0.193, 0.375, 0.077, 0.32, 0.1)
  box(table, ink, s * 0.653, -0.45, 0.375, 0.068, 0.47, 0.09)
  box(table, black, s * 0.653, -0.687, 0.375, 0.082, 0.04, 0.702)
  for (let z of [0.07, 0.68]) cyl(table, ink, s * 0.653, -0.71, z, 0.033, 0.009)
}
box(table, ink, 0, -0.056, 0.32, 1.29, 0.056, 0.05)
box(table, black, 0.588, -0.042, 0.704, 0.151, 0.034, 0.056).rotation.x = -0.38
for (let i = 0; i < 6; i++) box(table, metal, 0.564 + 0.016 * i, -0.041, 0.736, 0.011, 0.012, 0.004)
panel(table, 0x94ffff, 0.538, -0.041, 0.736, 0.032, 0.012, "", false)
box(left, white, -0.439, 0.42, 0.032, 0.746, 0.416, 0.059)
for (let i = 0; i < 36; i++) box(left, metal, -0.756 + 0.018 * i, 0.587, 0.063, 0.006, 0.038, 0.002)
cyl(room, 0x557055, 1.671, 0.132, 0.208, 0.119, 0.26, 0.087)
cyl(room, ink, 1.671, 0.256, 0.208, 0.11, 0.02)
for (let i = 0; i < 2; i++) {
  let x = i ? -0.557 : 0.044,
    y = i ? 0.42 : 0.306,
    z = i ? 0.378 : 0.317,
    w = i ? 0.36 : 0.946,
    h = i ? 0.826 : 0.411
  let g = tag(group(desk, x, y, z, i ? 0.652 : 0), i ? "lg-34" : "lg-40", "Desk")
  let screen = (u, v, d) => [(u - 0.5) * w, (v - 0.5) * h, 0.033 * (2 * (i ? v : u) - 1) ** 2 + d]
  grid(g, ink, 28, 24, (u, v) => screen(u, v, 0))
  grid(g, i ? ink : white, 28, 24, (u, v) => screen(1 - u, v, -0.026))
  for (let s of [0, 1]) {
    grid(g, black, 28, 2, (u, v) => screen(u, s, (v - 1) * 0.026))
    grid(g, ink, 2, 28, (u, v) => screen(s, v, (u - 1) * 0.026))
  }
  grid(
    g,
    0xffffff,
    32,
    32,
    (u, v) => screen(0.013 + 0.974 * u, 0.026 + 0.957 * v, 0.002),
    i ? "code" : "screen",
    false
  )
  let arm = tag(group(desk), i ? "ergotron-lx" : "ergotron-hx", "Desk"),
    xx = i ? -0.33 : -0.115
  box(arm, white, xx, 0.009, 0.064, 0.12, 0.018, 0.106)
  cyl(arm, white, xx, 0.061, 0.064, 0.035, 0.092)
  let p = i ? [-0.595, 0.26, 0.107] : [0.06, 0.201, 0.105],
    q = i ? [-0.535, 0.417, 0.267] : [0.044, 0.304, 0.267]
  rod(arm, white, [xx, 0.065, 0.064], p, 0.032)
  rod(arm, white, p, q, 0.037, 0.029)
  cyl(arm, white, ...p, 0.037, 0.068)
  box(arm, white, ...q, 0.095, 0.096, 0.091)
  path(
    arm,
    white,
    [
      q,
      [xx + 0.04, 0.18, 0.067],
      [xx, 0.06, 0.079],
      [xx - 0.04, 0.038, 0.006],
      [xx - 0.013, -0.042, -0.065]
    ],
    0.004
  )
}
let bar = tag(group(desk, 0.044, 0.532, 0.365), "benq", "Desk")
rod(bar, ink, [-0.25, 0, 0], [0.25, 0, 0], 0.011)
panel(bar, 0xffe39b, 0, -0.007, 0.009, 0.477, 0.004, "", false)
box(bar, ink, 0, 0.003, -0.041, 0.053, 0.036, 0.095)
cyl(desk, ink, 0.587, 0.014, 0.308, 0.039, 0.027)
cyl(desk, metal, 0.587, 0.029, 0.308, 0.035, 0.005)
supply(desk, "kinesis", "Desk", 0.044, 0.001, 0.423, 0.544, 0.085, 0.216)
supply(desk, "apple-magic", "Desk", 0.044, 0.001, 0.485, 0.146, 0.01, 0.105)
supply(room, "herman", "Desk", 0.858, 0.003, 1.109, 0.686, 1.035, 0.68, PI - 0.13)
supply(room, "dyson-pur", "Room", 3.022, 0.003, 2.826, 0.248, 0.765, 0.244, -2.6)
supply(room, "levoit", "Room", 3.077, 0.003, 3.165, 0.24, 0.384, 0.235, PI)
let pad = tag(group(desk, 0.526, 0, 0.094, -0.025), "Notebooks", "Desk", "Three volumes")
for (let i = 0; i < 3; i++) {
  box(
    pad,
    [ink, 0x161e37, 0x213688][i],
    0,
    0.008 + i * 0.015,
    0,
    0.186 - 0.017 * i,
    0.014,
    0.141 - i * 0.013
  )
  box(pad, white, 0, 0.008 + i * 0.015, 0.003, 0.182 - 0.017 * i, 0.009, 0.139 - i * 0.013)
}
cyl(desk, white, 0.642, 0.005, 0.556, 0.056, 0.009)
panel(desk, 0xffdd65, -0.705, 0.001, 0.68, 0.076, 0.076, "note6").rotation.x = -PI / 2
for (let j = 0; j < 2; j++) {
  let x = 0.736 + 0.312 * j
  box(room, 0xe9aa61, x, 0.851, -0.059, 0.302, 0.014, 0.196)
  for (let s of S) {
    for (let t of S) box(room, black, x + s * 0.136, 0.79, -0.059 + t * 0.085, 0.012, 0.132, 0.012)
    box(room, black, x + s * 0.136, 0.73, -0.059, 0.014, 0.012, 0.179)
  }
}
box(room, ink, 0.745, 0.745, -0.061, 0.283, 0.044, 0.116)
for (let i = 0; i < 4; i++)
  box(room, i % 2 ? white : black, 0.63 + i * 0.068, 0.791, -0.049, 0.051, 0.047, 0.069)
supply(room, "google-nest", "Desk", 1.061, 0.725, -0.043, 0.099, 0.048, 0.099)
supply(room, "lab22", "Desk", 1.343, 0.725, -0.043, 0.107, 0.179, 0.11)
box(room, 0x41b8b9, 1.06, 0.915, -0.046, 0.225, 0.112, 0.116)
grid(room, white, 10, 3, (u, v) => [
  1.048 + (u - 0.5) * (0.086 + 0.032 * v) + 0.031 * v,
  0.968 + 0.098 * v + 0.009 * sin(u * 13),
  -0.05 + 0.017 * sin(u * 11 + v * 3)
])
let fan = tag(group(room, 0.724, 1.036, -0.057, 0.12, -0.13), "Desk fan", "Desk", "Windowsill")
cyl(fan, ink, 0, -0.154, 0, 0.089, 0.046)
ball(fan, black, 0, 0, -0.024, 0.263, 0.263, 0.121)
mesh(fan, new T.TorusGeometry(0.122, 0.012, 6, 30), ink)
rod(fan, ink, [0, 0, 0.017], [0, 0, 0.04], 0.036)
for (let i = 0; i < 24; i++) {
  let a = (i * PI) / 12
  path(
    fan,
    0x625865,
    [
      [0.032 * sin(a), 0.032 * cos(a), 0.036],
      [0.071 * sin(a + 0.31), 0.071 * cos(a + 0.31), 0.033],
      [0.118 * sin(a + 0.64), 0.118 * cos(a + 0.64), 0]
    ],
    0.002
  )
}
const bed = group(room, 2.528, 0, 1.04)
let frame = tag(group(bed), "zinus", "Bed")
for (let s of S) {
  box(frame, black, s * 0.644, 0.336, 0, 0.032, 0.039, 1.897)
  box(frame, black, 0, 0.336, s * 0.929, 1.314, 0.039, 0.032)
  for (let z of [-0.929, 0, 0.929]) box(frame, black, s * 0.642, 0.161, z, 0.033, 0.322, 0.038)
}
tag(box(bed, white, 0, 0.483, 0, 1.338, 0.246, 1.846), "linenspa", "Bed")
function puff(parent, c, x, y, z, w, h, d, angle, r = 0) {
  let p = group(parent, x, y, z, angle, 0, r)
  for (let s of S)
    grid(
      p,
      c,
      14,
      9,
      (u, v) => {
        let a = (2 * u - 1) * s,
          b = 2 * v - 1,
          f = max(0, (1 - a * a) * (1 - b * b)) ** 0.48
        return [
          a * w * 0.5 * (0.95 + 0.05 * b * b),
          s * h * 0.5 * f + 0.009 * sin(a * 4 + b) + 0.004 * sin(18 * a + b * 4),
          -b * d * 0.5 * (0.94 + 0.06 * a * a)
        ]
      },
      "",
      true,
      true
    )
  return p
}
tag(puff(bed, white, -0.32, 0.691, -0.776, 0.726, 0.21, 0.49, 0.14), "casper", "Bed")
tag(
  puff(bed, 0xffede2, 0.341, 0.7, -0.791, 0.706, 0.21, 0.462, -0.07, 0.1),
  "brooklinen-marlow",
  "Bed"
)
const duvet = tag(group(bed), "brooklinen-luxe-sateen-duvet", "Bed")
function cloth(u, v) {
  let a = (u - 0.5) * 2.24,
    b = 1.407 - 2.033 * v + 0.042 * sin(a * 8) * v ** 7
  let l = max(0, -a - 0.57),
    r = max(0, a - 0.56),
    ft = max(0, b - 0.8),
    drop = Math.hypot(l, r, ft)
  let phi = min(PI / 2, drop / 0.134),
    k = 0.182 * sin(phi) + max(0, drop - 0.251) * 0.076
  let dx = (r - l) / (drop + 0.00001),
    dz = ft / (drop + 0.00001)
  let f =
    0.011 * sin(7 * a + 3 * b) +
    0.012 * sin(b * 8 - 3 * a) +
    0.006 * sin(13 * a + 6 * b) +
    0.012 * sin(20 * a + 11 * b) * min(1, drop * 4) +
    0.012 * sin(23 * b + sin(7 * a)) * min(1, l * 5)
  f +=
    0.043 * Math.exp(-(((a + 0.39 + 0.11 * cos(3 * b)) / 0.07) ** 2)) +
    0.075 * v ** 12 +
    0.038 * Math.exp(-(((b + 0.39 + 0.07 * sin(a * 8)) / 0.056) ** 2))
  let y =
    0.698 -
    0.16 * (1 - cos(phi)) -
    max(0, drop - 0.253) * 0.95 +
    f * cos(phi) +
    0.061 * sin(6 * a - 3 * b) * min(1, drop * 3.3)
  let X = a + l - r + dx * (k + f * sin(phi)),
    Z = b - ft + dz * (k + f * sin(phi))
  if (drop > 0.17) {
    if (l > 0.09) X = min(-0.694, X)
    if (ft > 0.09) Z = max(0.954, Z)
  }
  return [min(0.713, X), max(0.062, y), Z]
}
grid(duvet, 0xfff4eb, 46, 42, cloth, "", true, true)
grid(
  duvet,
  0xfffdfa,
  39,
  6,
  (u, v) => {
    let [x, y, z] = cloth(u, 0.87 + 0.13 * v)
    return [x - 0.009, y + 0.018 + sin(v * PI) * 0.024, z]
  },
  "",
  true,
  true
)
puff(bed, 0x66505b, -0.162, 0.724, 0.043, 0.423, 0.12, 0.41, -0.54)
const soft = tag(group(bed, -0.162, 0.782, -0.015, -0.702), "Sage plush", "Bed", "Soft toys")
ball(soft, 0xb88352, 0, 0.082, -0.044, 0.264, 0.183, 0.347)
ball(soft, 0xf2d18e, 0, 0.135, 0.041, 0.293, 0.124, 0.148)
ball(soft, 0x8ab89a, 0, 0.24, 0.095, 0.255, 0.194, 0.194, 12)
for (let s of S) {
  ball(soft, 0x83ad92, s * 0.108, 0.31, 0.061, 0.084, 0.088, 0.075)
  rod(soft, 0xbc8a60, [s * 0.089, 0.095, 0.009], [s * 0.128, 0.07, 0.125], 0.056, 0.049)
  ball(soft, 0xf2d18e, s * 0.128, 0.07, 0.11, 0.111, 0.107, 0.065)
  ball(soft, 0x96c9a4, s * 0.13, 0.069, 0.139, 0.082, 0.09, 0.092)
  ball(soft, black, s * 0.055, 0.246, 0.177, 0.036, 0.045, 0.023)
  ball(soft, white, s * 0.055 - 0.005, 0.256, 0.188, 0.011)
  ball(soft, 0xe19883, s * 0.081, 0.219, 0.163, 0.034, 0.016, 0.01)
}
ball(soft, ink, 0, 0.22, 0.191, 0.02, 0.012, 0.012)

const rack = group(back, -1.51, 0, 0.044),
  levels = [0.148, 0.554, 0.956, 1.36, 1.764],
  depths = [0.37, 0.333, 0.29, 0.249, 0.208]
let shelf = tag(group(rack), "ironck", "Shelf"),
  lamps = tag(group(rack), "govee", "Shelf")
for (let i = 0; i < 5; i++) {
  let y = levels[i],
    d = depths[i]
  box(shelf, 0x895235, 0, y - 0.008, d / 2, 0.602, 0.016, d, 0.027)
  panel(shelf, 0x9d6247, 0, y - 0.008, d + 0.0006, 0.602, 0.016, "wood")
  for (let s of S) {
    box(shelf, oak, s * 0.294, y + 0.028, d * 0.5, 0.012, 0.056, d - 0.015)
    box(shelf, ink, s * 0.306, y + 0.082, d * 0.5, 0.018, 0.017, d - 0.004)
    for (let z of [0.016, d - 0.013])
      ball(shelf, metal, s * 0.316, y - 0.008, z, 0.004, 0.009, 0.009, 6)
  }
  if (i < 4) box(shelf, oak, 0, y + 0.026, 0.009, 0.58, 0.052, 0.012)
}
for (let s of S) {
  box(shelf, black, 0.306 * s, 0.95, 0.01, 0.019, 1.9, 0.02)
  box(shelf, black, 0.306 * s, 0.95, 0.286, 0.019, 1.916, 0.02).rotation.x = -0.101
  cyl(lamps, black, 0.34 * s, 0.012, 0.053, 0.098, 0.024)
  cyl(lamps, black, 0.34 * s, 0.716, 0.044, 0.009, 1.404)
  panel(lamps, 0xffdc84, s * 0.34, 0.711, 0.043, 0.013, 1.36, "", false).rotation.y = (-s * PI) / 2
}
const colors = [
  0xcccaca,
  0xf4f0e8,
  0x258875,
  ink,
  0x639eab,
  0x6650ac,
  white,
  white,
  0xd1b36e,
  0xdca637,
  0xe04817,
  ink,
  0xdcb180,
  0x2f88ad,
  ink,
  0xd24738,
  0x38bdbf,
  0xac5338,
  white,
  0x6e2942,
  ink,
  ink,
  0x373240
]
const middle = [
  0xffffff, 0xb84634, 0xeee2cb, 0x287699, 0xd4ae67, 0x344951, 0x202139, 0x369aa2, 0xdee5e9,
  0xcab99a, 0x414c64, 0x45423e, 0xf2efe4, 0x2b4937, 0xffc624
]
for (let p of data.books.slice(26)) {
  const { lo, hi, id, name, author, tier } = p
  const center = lo.map((v, i) => (hi[i] + v) / 2)
  const [w, d, h] = p.size.split(" × ").map((n) => Number(n) * 0.001)
  let g = group(rack, ...center, 0, 0, -p.rot[1])
  const col =
    colors[id - 26] ??
    middle[id - 61] ??
    (id < 88
      ? 0xe7e1de
      : [0x32638e, 0x9d313b, 0xeeb434, 0x408e89, 0x543d57, 0xe3dad5, 0x222239, 0xffdf91][id % 8])
  let extra = { book: true, tier, name, slug: p.slug, author, pages: p.pages, pub: p.sub, id, col }
  tag(g, name, "Shelf", author || p.sub, extra)
  let t = min(0.0016, w * 0.19)
  box(g, 0xeddec6, 0, 0, 0, w * 0.93, h - 0.002, d - 0.003, 0.045)
  for (let s of S) box(g, col, (s * (w - t)) / 2, 0, 0, t, h, d, 0.056)
  box(g, col, 0, 0, d / 2 - 0.001, w, h, 0.003, 0.044)
  panel(g, 0xffffff, 0, 0, d / 2 + 0.0008, w, h, "spine" + id, true, 0.033)
  panel(g, 0xffffff, -w / 2 - 0.0003, 0, 0, d, h, "book" + id, true, 0.05).rotation.y = -PI / 2
}
const toys = group(rack, 0, 0.956, 0)
let flag = tag(group(toys, -0.214, 0.304, 0.04, 0, 0, -0.35), "Romanian flag", "Shelf", "Keepsakes")
for (let i = 0; i < 3; i++)
  grid(flag, [0x283d99, 0xffba0c, 0xd72139][i], 5, 6, (u, v) => [
    (u + i) * 0.072,
    (v - 1) * 0.142,
    0.011 * sin((u + i) * 3 + v)
  ])
let tawny = 0xce9164
function face(p, y, z, r, mask = false) {
  for (let s of S) {
    ball(p, ink, s * r * 0.245, y, z, r * 0.11, r * 0.132, r * 0.076)
    ball(p, white, s * r * 0.245 - 0.011 * r, y + 0.022 * r, z + 0.038 * r, r * 0.034)
  }
  if (mask) ball(p, 0xffdbaf, 0, y - r * 0.108, z, r * 0.47, r * 0.26, r * 0.15)
  ball(p, ink, 0, y - r * 0.058, z + (mask ? 0.08 : 0.04) * r, 0.09 * r, 0.064 * r, 0.05 * r)
}
for (let [id, x, y, z, w, h, col] of [
  [3, -0.238, 0, 0.223, 0.115, 0.2, 0x92624b],
  [4, -0.132, 0.048, 0.097, 0.16, 0.17, 0x824229],
  [5, -0.116, 0, 0.21, 0.1, 0.12, 0x796360],
  [6, -0.029, 0, 0.077, 0.087, 0.196, 0x333037],
  [7, -0.029, 0.004, 0.174, 0.132, 0.084, 0xaba0a0],
  [8, 0.146, 0, 0.122, 0.282, 0.202, tawny],
  [9, 0.239, 0, 0.233, 0.09, 0.072, 0x429ace]
]) {
  let p = data.books[id],
    g = tag(group(toys, x, y, z), p.name, "Shelf", p.sub)
  let cat = id >= 7,
    hh = cat ? h : h * 0.55,
    yy = h - hh * 0.5,
    d = cat ? w * 0.68 : w * 0.83
  if (!cat) {
    ball(g, id === 6 ? white : col, 0, h * 0.32, 0, w * 0.89, h * 0.62, w * 0.76)
    for (let s of S) {
      ball(g, col, s * w * 0.29, h * 0.15, w * 0.28, w * 0.34, h * 0.3, w * 0.47)
      ball(g, col, s * w * 0.43, h * 0.42, 0, w * 0.24, h * 0.37, w * 0.23)
    }
  }
  if (id === 4) ball(g, 0x633623, 0, yy - 0.01, -0.017, w * 1.18, hh * 1.48, d)
  ball(g, col, 0, yy, 0, w, hh, d, 12)
  for (let s of S) {
    if (cat && id !== 9)
      cyl(g, col, s * w * 0.335, h * 0.907, 0.021, 0.002, h * 0.25, w * 0.108, 5).rotation.z =
        -s * 0.32
    else ball(g, col, s * w * 0.392, yy + hh * 0.339, 0.01, w * 0.204, w * 0.205, w * 0.176)
  }
  face(g, yy - 0.025 * h, d * 0.462, w * 0.75, !cat)
  if (id === 8 || id === 7)
    for (let i = -1; i <= 1; i++)
      path(
        g,
        0x73462f,
        [
          [i * w * 0.12, yy + hh * 0.44, d * 0.19],
          [i * w * 0.12, yy + hh * 0.31, d * 0.37],
          [i * w * 0.12, yy + hh * 0.195, d * 0.456]
        ],
        w * 0.017
      )
  if (id === 3) {
    ball(g, 0xc43437, -0.034, 0.196, 0, 0.079, 0.046, 0.079)
    for (let j = 0; j < 14; j++)
      ball(
        g,
        j % 2 ? white : 0xe82c3d,
        0.05 * sin(j * 0.45),
        0.1,
        0.051 * cos(j * 0.45),
        0.025,
        0.016,
        0.022
      )
  }
}
supply(toys, "aranet", "Shelf", 0.132, 0.001, 0.252, 0.07, 0.07, 0.022)
tag(
  box(toys, black, 0.008, 0.015, 0.247, 0.155, 0.03, 0.067),
  "Oliver Peoples",
  "Shelf",
  "Glasses case"
)
let display = group(rack, 0, 0.554, 0)
let fish = tag(
  group(display, -0.023, 0.13, 0.053, 0, -0.08),
  "Framed fish print",
  "Shelf",
  "Illustration"
)
box(fish, black, 0, 0, 0, 0.323, 0.26, 0.017)
panel(fish, white, 0, 0, 0.009, 0.296, 0.231, "fish")
let plane = tag(
  group(display, -0.004, 0.072, 0.226, 0.55, 0.17, -0.11),
  "Bush plane",
  "Shelf",
  "Model aircraft"
)
box(plane, 0xf6bd27, 0, 0, 0, 0.044, 0.044, 0.143)
box(plane, 0xf1e7c5, 0, 0.021, 0.012, 0.245, 0.009, 0.04)
box(plane, ink, 0, 0.009, 0.038, 0.046, 0.026, 0.025)
box(plane, white, 0, 0.003, -0.073, 0.089, 0.008, 0.033)
box(plane, 0xf0a222, 0, 0.018, -0.075, 0.009, 0.039, 0.023)
box(plane, ink, 0, 0, 0.082, 0.009, 0.101, 0.006).rotation.z = 0.75
for (let s of S) {
  rod(plane, black, [0.028 * s, -0.045, 0.024], [0.05 * s, -0.045, 0.024], 0.021)
  rod(plane, ink, [0.04 * s, -0.045, 0.024], [0, 0, 0], 0.004)
  rod(plane, ink, [0.1 * s, 0.02, 0.02], [0.022 * s, -0.019, 0.012], 0.002)
}
let globe = tag(group(rack, -0.205, 0.148, 0.117), "Snow globe", "Shelf", "Keepsakes")
for (let i = 0; i < 4; i++) cyl(globe, 0xc72a3f, 0, 0.007 + 0.01 * i, 0, 0.042 - i * 0.002, 0.012)
ball(globe, white, 0, 0.045, 0, 0.078, 0.015, 0.078)
for (let i = 0; i < 3; i++)
  cyl(globe, 0x297357, 0, 0.064 + i * 0.015, 0, 0.001, 0.035, 0.027 - i * 0.006, 7)
let glass = ball(globe, 0xd2ecff, 0, 0.081, 0, 0.088, 0.088, 0.088, 12)
glass.material.transparent = true
glass.material.opacity = 0.18
glass.material.depthWrite = false
for (let i of [15, 16, 17, 18, 19, 20, 21, 22, 23, 25]) {
  let { name, sub, lo, hi } = data.books[i],
    dims = lo.map((v, j) => hi[j] - v),
    g = tag(group(rack, ...lo.map((v, j) => (hi[j] + v) / 2)), name, "Shelf", sub)
  let col = {
    15: 0xdca562,
    16: 0xc1dde5,
    17: white,
    18: ink,
    19: metal,
    20: ink,
    21: 0x989dae,
    22: 0x35779a,
    23: 0xcb7046,
    25: 0xd43227
  }[i]
  let [w, h, d] = dims
  if ([15, 22, 23, 25].includes(i)) box(g, col, 0, 0, 0, w, h, d)
  else if (i === 16) cyl(g, col, 0, 0, 0, w / 2, h, w * 0.38)
  else {
    ball(g, col, 0, 0, 0, w, h, d)
    if (i !== 21) face(g, 0.003, d * 0.47, w * 0.66)
  }
}
room.updateMatrixWorld(true)
export { room, meshes, catalog, V, W, L, H }
