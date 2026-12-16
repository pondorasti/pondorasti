import * as T from "three"
import { room, meshes, catalog, V, W, L, H } from "./scene"
import art from "./art.json"
import lighting from "./lighting.bin"
const $ = (q) => document.querySelector(q),
  $$ = (q) => [...document.querySelectorAll(q)]
const { PI, sin, cos, min, max, abs } = Math,
  clamp = T.MathUtils.clamp
const world = $("#world"),
  scene = new T.Scene(),
  cam = new T.PerspectiveCamera(67, 1, 0.011, 65)
const gpu = new T.WebGLRenderer({
  canvas: world,
  antialias: true,
  alpha: false,
  powerPreference: "high-performance"
})
const batches = new T.Group()
scene.add(batches)
function batchRoom() {
  const groups = new Map()
  for (let o of meshes) {
    const key = o.userData.map || "solid"
    let id = o.material.transparent ? "glass" : key
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(o)
  }
  for (let group of groups.values()) {
    let first = group[0],
      mat = first.material.clone()
    mat.vertexColors = true
    mat.color.set(0xffffff)
    let vertices = 0,
      count = 0
    for (let o of group) {
      let n = o.geometry.attributes.position.count
      vertices += n
      count += o.geometry.index?.count ?? n
    }
    let geo = new T.BufferGeometry(),
      pos = new Float32Array(vertices * 3),
      uv = new Float32Array(vertices * 2),
      col = new Float32Array(vertices * 3),
      ix = new Uint32Array(count)
    let offset = 0,
      idx = 0
    for (let o of group) {
      let g = o.geometry,
        a = g.attributes,
        v = a.position.clone().applyMatrix4(o.matrixWorld)
      pos.set(v.array, offset * 3)
      uv.set(a.uv.array, offset * 2)
      const c = o.material.color.toArray()
      for (let i = 0; i < v.count; i++)
        for (let j = 0; j < 3; j++)
          col[(offset + i) * 3 + j] = (a.color?.array[3 * i + j] ?? 1) * c[j]
      for (let j = 0; j < (g.index?.count ?? v.count); j++)
        ix[idx++] = (g.index?.array[j] ?? j) + offset
      offset += v.count
    }
    geo.setAttribute("position", new T.BufferAttribute(pos, 3))
    geo.setAttribute("uv", new T.BufferAttribute(uv, 2))
    geo.setAttribute("color", new T.BufferAttribute(col, 3))
    geo.setIndex(new T.BufferAttribute(ix, 1))
    batches.add(new T.Mesh(geo, mat))
  }
}
function updateBatches() {
  for (let o of batches.children) {
    o.geometry.dispose()
    o.material.dispose()
  }
  batches.clear()
  batchRoom()
}
scene.background = new T.Color(0xb38adc)
cam.rotation.order = "YXZ"
let seed = 21456
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
let dirty = true,
  night = false,
  buf,
  sky,
  city,
  stars,
  preview,
  spin,
  inspectIndex = null
const textures = {},
  pixels = (w, h, draw, sharp = false) => {
    let cv = document.createElement("canvas")
    cv.width = w
    cv.height = h
    let c = cv.getContext("2d")
    draw(c, w, h)
    let t = new T.CanvasTexture(cv)
    t.colorSpace = T.SRGBColorSpace
    t.anisotropy = 4
    if (sharp) t.magFilter = T.NearestFilter
    return t
  }
const paint = (c, color, x, y, w, h) => {
  c.fillStyle = color
  c.fillRect(x, y, w, h)
}
function customize() {
  textures.wood = pixels(
    512,
    96,
    (c, w, h) => {
      paint(c, "#fff", 0, 0, w, h)
      for (let i = 0; i < 440; i++)
        paint(
          c,
          "rgba(121,69,63," + rnd() * 0.145 + ")",
          Math.floor(rnd() * 585) - 75,
          Math.floor(rnd() * h),
          Math.floor(6 + rnd() * 74),
          1
        )
      for (let i = 0; i < 7; i++) paint(c, "#ae654519", 0, rnd() * h, 512, rnd() * 7)
    },
    true
  )
  for (let i = 0; i < 9; i++)
    textures["note" + i] = pixels(
      160,
      160,
      (c) => {
        paint(c, "white", 0, 0, 160, 160)
        for (let j = 0; j < 2 + (i % 4); j++) {
          c.beginPath()
          c.moveTo(17, 37 + 21 * j)
          c.strokeStyle = "#68503b"
          c.lineWidth = 2.2
          for (let x = 18; x < 137 - rnd() * 27; x += 3 + rnd() * 4)
            c.lineTo(x, 38 + 21 * j - rnd() * 13 + sin(x * 1.2) * 3)
          c.stroke()
        }
      },
      true
    )
  textures.code = pixels(
    164,
    364,
    (c) => {
      paint(c, "#211d3d", 0, 0, 164, 364)
      paint(c, "#30284f", 0, 0, 19, 364)
      for (let i = 0; i < 3; i++) paint(c, ["#ef7280", "#ebbe55", "#70dabd"][i], 4 + i * 6, 5, 4, 4)
      for (let j = 0; j < 54; j++) {
        let x = 27 + Math.floor(rnd() * 4) * 6,
          y = 17 + 6 * j
        paint(c, "#7e71ae", 8, y, 5, 2)
        if (rnd() < 0.15) continue
        for (let i = 0; i < rnd() * 5 + 1; i++) {
          let w = Math.floor(7 + rnd() * 20)
          paint(
            c,
            ["#ce91eb", "#ffa380", "#75dfd1", "#8484c7", "#f5edcd"][Math.floor(5 * rnd())],
            x,
            y,
            w,
            2
          )
          x += w + 4
        }
      }
    },
    true
  )
  textures.fish = pixels(420, 300, (c, w, h) => {
    paint(c, "#fff6df", 0, 0, w, h)
    paint(c, "#ece7d9", 36, 23, 348, 254)
    c.lineWidth = 3
    c.strokeStyle = "#403852"
    const path = (p) => {
      c.beginPath()
      for (let [x, y] of p) c.lineTo(x, y)
      c.stroke()
    }
    path([
      [76, 148],
      [137, 114],
      [229, 107],
      [298, 131],
      [337, 94],
      [333, 165],
      [345, 194],
      [292, 162],
      [240, 178],
      [139, 176],
      [75, 149],
      [105, 145]
    ])
    path([
      [159, 113],
      [184, 89],
      [208, 86],
      [240, 110]
    ])
    path([
      [166, 176],
      [186, 201],
      [205, 179]
    ])
    path([
      [133, 125],
      [141, 148],
      [133, 172]
    ])
    paint(c, "#262338", 110, 137, 7, 7)
    for (let i = 0; i < 24; i++) paint(c, "#7b7383", 151 + rnd() * 117, 128 + rnd() * 35, 4, 3)
    c.font = "14px serif"
    c.fillStyle = "#51414d"
    c.fillText("Fig. 01", 176, 246)
  })
  for (let entry of catalog.filter((p) => p.book)) {
    const { id, name, col } = entry,
      base = "#" + col.toString(16).padStart(6, "0"),
      color = new T.Color(col).getHSL({}).l > 0.4 ? "#241e32" : "#fff4d0"
    textures["spine" + id] = pixels(84, 600, (c) => {
      paint(c, base, 0, 0, 84, 600)
      c.translate(42, 300)
      c.rotate(PI / 2)
      c.fillStyle = color
      c.textAlign = "center"
      c.font = "bold 40px sans-serif"
      if (!name.startsWith("Print ")) c.fillText(name, 0, 14, 460)
      paint(c, color, 248, -12, 13, 24)
      paint(c, color, -269, -35, 3, 70)
    })
    if (!art["book" + id])
      textures["book" + id] = pixels(258, 380, (c) => {
        paint(c, base, 0, 0, 258, 380)
        c.fillStyle = color
        c.textAlign = "center"
        c.font = "bold 24px sans-serif"
        c.fillText(name, 129, 102, 216)
        paint(c, color, 35, 138, 188, 3)
      })
  }
}
function outside() {
  sky = new T.Mesh(new T.PlaneGeometry(58, 31), new T.MeshBasicMaterial({ map: textures.sky }))
  sky.position.set(-2.5, 2.05, -22)
  scene.add(sky)
  const dummy = new T.Object3D(),
    buildings = []
  function block(x, y, z, w, h, d, c) {
    dummy.position.set(x, y, z)
    dummy.scale.set(w, h, d)
    dummy.updateMatrix()
    buildings.push([dummy.matrix.clone(), new T.Color(c)])
  }
  for (let i = 0; i < 27; i++) {
    let x = -19 + i * 1.55,
      z = -6 - rnd() * 5,
      y = -0.6 + rnd() * 2.0
    let col = [0x494366, 0x756196, 0xab7894, 0x58436c, 0xc68181][i % 5]
    block(x, y - 5, z, 1.56, 10, 1.3, col)
    block(x, y, z, 1.62, 0.1, 1.38, 0x403654)
    block(x - 0.4, y + 0.18, z, 0.42, 0.37, 0.65, 0x61526f)
    if (i % 3 === 0) block(x - 0.4, y + 0.46, z, 0.04, 0.64, 0.04, 0x4d4360)
    for (let j = 0; j < 10; j++)
      for (let k = -2; k <= 2; k++)
        block(
          x + k * 0.28,
          y - 0.3 - j * 0.45,
          z + 0.666,
          0.159,
          0.242,
          0.024,
          rnd() < 0.31 ? 0xffce8e : 0x443961
        )
  }
  city = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), buildings.length)
  buildings.forEach(([m, col], i) => {
    city.setMatrixAt(i, m)
    city.setColorAt(i, col)
  })
  scene.add(city)
  const dots = []
  for (let i = 0; i < 190; i++) dots.push(rnd() * 3.2, rnd() * 2.65, rnd() * 3.28)
  const geo = new T.BufferGeometry()
  geo.setAttribute("position", new T.Float32BufferAttribute(dots, 3))
  stars = new T.Points(
    geo,
    new T.PointsMaterial({
      size: 0.0035,
      color: 0xffe7a2,
      transparent: true,
      opacity: 0.53,
      depthWrite: false,
      blending: T.AdditiveBlending
    })
  )
  scene.add(stars)
}
function illuminate() {
  let k = night ? 3 : 0
  for (let m of meshes) {
    let geo = m.geometry,
      n = geo.attributes.position.count
    if (!m.userData.lit) {
      k += 6 * n
      continue
    }
    let col = geo.attributes.color ?? new T.BufferAttribute(new Float32Array(n * 3), 3),
      base = geo.attributes.base?.array
    for (let i = 0; i < n; i++, k += 6)
      for (let j = 0; j < 3; j++) {
        let b = base ? base[i * 3 + j] : 1
        col.array[i * 3 + j] = b * (buf[k + j] / 128) ** 2
      }
    geo.setAttribute("color", col)
    col.needsUpdate = true
  }
  if (k - (night ? 3 : 0) !== buf.length) throw Error("Lighting needs a rebuild")
  updateBatches()
  sky.material.color.set(night ? 0x6060aa : 0xffffff)
  city.material.color.set(night ? 0x8072ac : 0xffffff)
  $("#light").innerHTML = icon(night ? "sun" : "moon")
  $("#light").title = night ? "Switch to day (L)" : "Switch to night (L)"
  dirty = true
}
const icons = {
  Room: "M3 10 12 3 21 10 V21 H15 V14 H9 V21 H3 Z",
  Desk: "M3 4H21V16H3ZM12 16V20M7 20H17",
  Shelf: "M4 3V21M8 3V21M12 4V21M15 4L20 20",
  Bed: "M2 5V20M22 11V20M2 16H22M2 10H18Q22 10 22 14M5 10V7H10V10",
  Notes: "M4 3H20V14L13 21H4ZM13 21V14H20",
  cube: "M12 2 21 7V17L12 22 3 17V7ZM3 7 12 12 21 7M12 12V22",
  moon: "M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z",
  sun: "M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12M12 1V3M1 12H3M12 21V23M21 12H23M4 4 5.5 5.5M18.5 18.5 20 20M4 20 5.5 18.5M18.5 5.5 20 4",
  full: "M9 4H4V9M15 4H20V9M4 15V20H9M15 20H20V15",
  help: "M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M9.4 9A2.7 2.7 0 1 1 13.4 11.5Q12 12 12 14M12 17H12.01",
  x: "M6 6 18 18M6 18 18 6",
  prev: "M15 5 8 12 15 19",
  next: "M9 5 16 12 9 19",
  items: "M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z"
}
const icon = (i) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[i] + '"/></svg>'
let focusItem = null
let active = "Room",
  travel,
  zoom = 67,
  zoomGoal = 67,
  last = performance.now()
const presets = {
  Room: [1.42, 1.48, 2.795, 1.65, 1.02, 0.55, 67],
  Desk: [1.33, 1.3, 1.546, 0.815, 0.987, 0.396, 60],
  Shelf: [1.5, 1.125, 1.53, 1.51, 1.02, 3.27, 82],
  Bed: [1.087, 1.39, 2.4, 2.52, 0.76, 0.925, 58],
  Notes: [1.58, 1.61, 1.71, 0.02, 1.27, 1.788, 68]
}
const responsive = (f) => min(106, f + max(0, 1.25 - innerWidth / innerHeight) * 47)
const ease = (t) => t * t * (3 - 2 * t)
function moveTo(p, instant = false) {
  let dest = V(...p.slice(0, 3)),
    delta = V(...p.slice(3, 6))
      .sub(dest)
      .normalize()
  let yaw = Math.atan2(-delta.x, -delta.z),
    pitch = Math.asin(delta.y)
  zoomGoal = responsive(p[6])
  if (instant) {
    cam.position.copy(dest)
    cam.rotation.set(pitch, yaw, 0, "YXZ")
    zoom = zoomGoal
    cam.fov = zoom
    cam.updateProjectionMatrix()
    dirty = true
    return
  }
  let start = cam.rotation.y
  travel = {
    p: cam.position.clone(),
    dest,
    from: cam.rotation.x,
    pitch,
    start,
    angle: Math.atan2(sin(yaw - start), cos(yaw - start)),
    t: performance.now()
  }
}
function select(name = "", instant = false) {
  active = name
  focusItem = null
  $("#mark").hidden = true
  if (name && !instant) $("#hint").style.opacity = 0
  for (let b of $$("nav button")) {
    b.classList.toggle("on", b.dataset.place === name)
    b.setAttribute("aria-pressed", b.classList.contains("on"))
  }
  if (name) moveTo(presets[name], instant)
}
const keys = new Set(),
  stick = [0, 0],
  pointers = new Map()
function walk(dt, t) {
  if (travel) {
    let a = clamp((t - travel.t) / 840, 0, 1),
      f = ease(a)
    cam.position.lerpVectors(travel.p, travel.dest, f)
    cam.rotation.set(
      T.MathUtils.lerp(travel.from, travel.pitch, f),
      travel.start + f * travel.angle,
      0,
      "YXZ"
    )
    if (a === 1) travel = null
    dirty = true
  }
  if (abs(zoom - zoomGoal) > 0.001) {
    zoom += (zoomGoal - zoom) * (1 - Math.exp(-dt * 13))
    cam.fov = zoom
    cam.updateProjectionMatrix()
    dirty = true
  }
  const pressed = (a, b) => Number(keys.has(a)) - Number(keys.has(b))
  let x = pressed("d", "a") + stick[0],
    z = pressed("s", "w") + stick[1],
    y = pressed("e", "q"),
    dy = pressed("arrowleft", "arrowright"),
    dp = pressed("arrowup", "arrowdown")
  if (x || z || y || dy || dp) {
    manual()
    cam.rotation.y += dy * dt * 1.65
    cam.rotation.x = clamp(cam.rotation.x + dp * dt * 1.46, -1.52, 1.52)
    let d = V(x, y, z)
      .applyAxisAngle(V(0, 1, 0), cam.rotation.y)
      .clampLength(0, 1)
      .multiplyScalar(dt * (keys.has("shift") ? 2.0 : 1.04))
    const p = cam.position
    p.y = clamp(p.y + d.y, 0.32, H - 0.16)
    for (let axis of ["x", "z"]) {
      let v = p.clone()
      v[axis] += d[axis]
      let blocked = (q) =>
        q.x < 0.127 ||
        q.x > W - 0.127 ||
        q.z < 0.135 ||
        q.z > L - 0.135 ||
        (q.x > 1.63 && q.z < 2.19) ||
        (q.x < 1.72 && q.z < 0.946) ||
        (q.x < 0.565 && q.z > 1.35 && q.z < 2.39) ||
        Math.hypot(q.x - 0.858, q.z - 1.109) < 0.43 ||
        (q.x > 1.048 && q.x < 1.98 && q.z > 2.82) ||
        (q.x > 2.747 && q.z > 2.57)
      if (!blocked(v) || blocked(p)) p.copy(v)
    }
  }
}
function manual() {
  travel = null
  if (active || focusItem) select("")
  dirty = true
  $("#hint").style.opacity = 0
  $("#tip").hidden = true
}
function reset() {
  keys.clear()
  stick.fill(0)
  pointers.clear()
  $("#joy b").style.transform = ""
}
const ray = new T.Raycaster(),
  tip = $("#tip")
function pick(x, y) {
  ray.setFromCamera({ x: (2 * x) / innerWidth - 1, y: 1 - (2 * y) / innerHeight }, cam)
  const hit = ray.intersectObjects(meshes, false)[0]
  let o = hit?.object
  while (o) {
    if (o.userData.index != null) return o.userData.index
    o = o.parent
  }
  return null
}
function tooltip(index, x, y) {
  tip.hidden = index === null
  if (tip.hidden) return
  tip.textContent = catalog[index].name
  tip.style.left = clamp(x + 16, 12, innerWidth - tip.offsetWidth - 12) + "px"
  tip.style.top = clamp(y + 16, 10, innerHeight - tip.offsetHeight - 12) + "px"
}
let drag, pinch, hover
world.onpointerdown = (e) => {
  travel = null
  hover = null
  tip.hidden = true
  world.setPointerCapture(e.pointerId)
  world.style.cursor = "grabbing"
  pointers.set(e.pointerId, e)
  drag = {
    x: e.clientX,
    y: e.clientY,
    a: cam.rotation.y,
    b: cam.rotation.x,
    moved: pointers.size > 1
  }
  if (pointers.size === 2) pinch = [spacing(), zoomGoal]
}
function spacing() {
  let [a, b] = [...pointers.values()]
  return max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
}
world.onpointermove = (e) => {
  let x = e.clientX,
    y = e.clientY
  if (!pointers.has(e.pointerId)) {
    if (!e.buttons && e.pointerType === "mouse") hover = [x, y]
    return
  }
  pointers.set(e.pointerId, e)
  if (pointers.size === 2) {
    zoomGoal = clamp((pinch[1] * pinch[0]) / spacing(), 18, 108)
    manual()
    return
  }
  if (!drag || pointers.size !== 1) return
  let dx = x - drag.x,
    dy = y - drag.y
  if (Math.hypot(dx, dy) > 4) drag.moved = true
  if (drag.moved) {
    manual()
    let s = (zoom * 0.018) / Math.min(560, innerHeight * 0.66)
    cam.rotation.y = drag.a + dx * s * 1.65
    cam.rotation.x = clamp(drag.b + dy * s * 1.65, -1.52, 1.52)
  }
}
world.onpointerup = (e) => {
  pointers.delete(e.pointerId)
  world.style.cursor = "grab"
  if (drag && !drag.moved) {
    let i = pick(e.clientX, e.clientY)
    if (i !== null) inspect(i)
  }
  drag = null
}
world.onpointercancel = () => {
  drag = null
  reset()
}
world.onpointerleave = () => {
  hover = null
  tip.hidden = true
}
world.onwheel = (e) => {
  e.preventDefault()
  manual()
  zoomGoal = clamp(zoomGoal + e.deltaY * 0.047, 18, 108)
}
const joy = $("#joy")
joy.onpointerdown = (e) => {
  joy.setPointerCapture(e.pointerId)
  joy.onpointermove(e)
}
joy.onpointermove = (e) => {
  if (!joy.hasPointerCapture(e.pointerId)) return
  let b = joy.getBoundingClientRect(),
    x = e.clientX - b.x - 51,
    y = e.clientY - b.y - 51,
    m = max(34, Math.hypot(x, y))
  stick[0] = x / m
  stick[1] = y / m
  $("#joy b").style.transform = "translate(" + (x * 34) / m + "px," + (y * 34) / m + "px)"
}
joy.onpointerup = joy.onpointercancel = () => {
  stick.fill(0)
  $("#joy b").style.transform = ""
}

const veil = $("#veil"),
  detail = $("#detail"),
  object = $("#object")
let pane = null,
  category = "All",
  slide,
  detailSpin = true,
  fromList = false
function open(p) {
  reset()
  travel = null
  hover = null
  tip.hidden = true
  veil.hidden = !p
  for (let w of $$("section,aside")) w.hidden = w !== p
  pane = p
  focusItem = null
  $("#mark").hidden = true
  if (p !== detail) {
    inspectIndex = null
    slide = null
  }
  if (p) $("nav").inert = true
  else $("nav").inert = false
  $("header").inert = !!p
}
function dismiss() {
  if (pane === detail && fromList) {
    open($("aside"))
    return
  }
  open(null)
}
function inspect(i, list = false) {
  fromList = list
  inspectIndex = i
  open(detail)
  let p = catalog[i]
  $("#byline").textContent = p.brand || p.area
  $("#info h2").textContent = p.name
  $("#descr").textContent = [
    p.area,
    p.book ? "Tier " + p.tier : "",
    p.book ? p.pub : p.variant,
    p.pages ? p.pages + " pages" : ""
  ]
    .filter(Boolean)
    .join("  ·  ")
  $("#source").hidden = !p.slug
  if (p.slug) $("#source").href = "https://supply-low-poly.alexandru.so/items/" + p.slug
  if (!preview) {
    const r = new T.WebGLRenderer({ alpha: true, antialias: true }),
      s = new T.Scene(),
      eye = new T.PerspectiveCamera(32, 1, 0.001, 50)
    object.append(r.domElement)
    s.add(new T.HemisphereLight(0xfff7e7, 0xb4a7ec, 1.75))
    let light = new T.DirectionalLight(0xfff5dc, 2)
    light.position.set(2, 3, 4)
    s.add(light)
    preview = { r, s, eye }
  }
  let { r, s, eye } = preview
  if (spin) {
    s.remove(spin)
    spin.traverse((o) => {
      if (o.isMesh) {
        o.material.dispose()
        if (o.userData.cloned) o.geometry.dispose()
      }
    })
  }
  spin = new T.Group()
  s.add(spin)
  let clone = p.g.clone(true)
  clone.traverse((o) => {
    if (!o.isMesh) return
    let a = o.material,
      geo = o.geometry,
      base = geo.attributes.base
    o.material = new T.MeshLambertMaterial({
      map: a.map,
      color: a.color,
      vertexColors: !!base,
      flatShading: true,
      side: T.DoubleSide,
      transparent: a.transparent,
      opacity: a.opacity
    })
    if (base) {
      let copy = geo.clone()
      copy.setAttribute("color", base)
      o.geometry = copy
      o.userData.cloned = true
    }
  })
  clone.position.set(0, 0, 0)
  clone.rotation.set(0, 0, 0)
  spin.add(clone)
  let bb = new T.Box3().setFromObject(clone),
    size = bb.getSize(V())
  clone.position.sub(bb.getCenter(V()))
  spin.rotation.order = "YXZ"
  spin.rotation.set(p.book ? 0.1 : 0.24, p.book ? 1.25 : -0.53, 0, "YXZ")
  let aspect = object.clientWidth / object.clientHeight
  r.setSize(
    object.clientWidth * min(devicePixelRatio, 2),
    object.clientHeight * min(devicePixelRatio, 2),
    false
  )
  eye.aspect = aspect
  eye.position.set(0, 0, (max(size.x, size.y, size.z) * 2.58) / min(1, aspect))
  eye.updateProjectionMatrix()
  detailSpin = true
  drawInspect()
}
function drawInspect() {
  let { r, s, eye } = preview
  r.render(s, eye)
}
object.onpointerdown = (e) => {
  detailSpin = false
  object.setPointerCapture(e.pointerId)
  slide = [e.clientX, e.clientY, spin.rotation.y, spin.rotation.x]
}
object.onpointermove = (e) => {
  if (slide) {
    spin.rotation.y = slide[2] + (e.clientX - slide[0]) * 0.012
    spin.rotation.x = clamp(slide[3] + (e.clientY - slide[1]) * 0.012, -1.56, 1.56)
    drawInspect()
  }
}
object.onpointerup = object.onpointercancel = () => (slide = null)
object.onwheel = (e) => {
  e.preventDefault()
  preview.eye.zoom = clamp(preview.eye.zoom * Math.exp(-e.deltaY * 0.002), 0.65, 3)
  preview.eye.updateProjectionMatrix()
  drawInspect()
}
function cycle(d) {
  if (pane === detail) inspect((inspectIndex + d + catalog.length) % catalog.length, fromList)
}
function locate() {
  let i = inspectIndex,
    p = catalog[i],
    box = new T.Box3().setFromObject(p.g),
    q = box.getCenter(V()),
    sz = box.getSize(V())
  open(null)
  select("")
  let dest
  if (p.book) {
    const spine = p.g.children.find((o) => o.userData.map === "spine" + p.id)
    if (spine) spine.getWorldPosition(q)
  }
  if (p.area === "Shelf")
    dest = [
      p.book ? q.x : 1.51,
      clamp(q.y + 0.04, 0.42, 1.96),
      p.book ? 2.793 : sz.y > 0.85 ? 1.66 : 2.615
    ]
  if (p.area === "Desk") dest = [1.228, max(q.y + 0.38, 1.24), 1.448]
  if (p.area === "Desk" && q.z < 0.11) dest = [1.55, 1.71, 1.003]
  if (p.name === "Aeron Chair") dest = [1.245, 1.16, 2.33]
  if (p.area === "Bed") dest = [1.398, max(1.15, q.y + 0.62), 1.636]
  if (p.area === "Notes") dest = [1.325, q.y + 0.1, 1.826]
  dest ??= [2.22, 0.879, 2.544]
  let fov = clamp(
    (2 * Math.atan((max(sz.x, sz.y, sz.z) * 0.71) / V(...dest).distanceTo(q)) * 180) / PI,
    17,
    85
  )
  moveTo([...dest, ...q.toArray(), fov])
  focusItem = { name: p.name, until: performance.now() + 4300 }
  $("#mark").textContent = p.name
  $("#hint").style.opacity = 0
}
function renderList() {
  let query = $("#search").value.trim().toLowerCase(),
    results = $("#results")
  results.replaceChildren()
  for (let [i, p] of catalog.entries()) {
    if (category !== "All" && (category === "Books" ? !p.book : category !== p.area || p.book))
      continue
    if (!(p.name + " " + p.brand + " " + p.area).toLowerCase().includes(query)) continue
    let b = document.createElement("button"),
      img = art["book" + p.id] || art["t" + p.slug]
    let label = document.createElement("div"),
      bold = document.createElement("b"),
      small = document.createElement("small")
    bold.textContent = p.name
    small.textContent = p.brand || p.area
    label.append(bold, small)
    b.innerHTML = img
      ? '<img alt="" src="' + img + '">'
      : '<span class="thumb">' + icon(p.book ? "Shelf" : p.area) + "</span>"
    b.append(label)
    b.onclick = () => inspect(i, true)
    results.append(b)
  }
  if (!results.childElementCount) results.textContent = "No matching items."
  results.scrollTop = 0
}
function browse() {
  open($("aside"))
  renderList()
  if (matchMedia("(pointer:fine)").matches) $("#search").focus()
}
for (let k of ["All", "Desk", "Bed", "Books", "Shelf", "Notes", "Room"]) {
  let b = document.createElement("button")
  b.textContent = k === "Room" ? "Other" : k
  b.onclick = () => {
    category = k
    for (let j of $$("#filters button")) j.classList.toggle("on", b === j)
    renderList()
  }
  b.classList.toggle("on", k === category)
  $("#filters").append(b)
}
for (let k of Object.keys(presets)) {
  let b = document.createElement("button")
  b.innerHTML = icon(k) + k
  b.dataset.place = k
  b.onclick = () => select(k)
  $("nav").append(b)
}
$("#browse").innerHTML = icon("items") + " Items <span>" + catalog.length + "</span>"
$("#browse").onclick = browse
$("#search").oninput = renderList
$("#guide").innerHTML = icon("help")
$("#guide").onclick = () => open($("#help"))
$("#light").onclick = () => {
  night = !night
  illuminate()
}
$("#full").innerHTML = icon("full")
$("#full").onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen()
if (!document.fullscreenEnabled) $("#full").hidden = true
for (let b of $$(".close")) {
  b.innerHTML = icon("x")
  b.onclick = dismiss
}
veil.onclick = () => open(null)
$("#locate").onclick = locate
for (let k of ["prev", "next"]) {
  $("#" + k).innerHTML = icon(k)
  $("#" + k).onclick = () => cycle(k === "prev" ? -1 : 1)
}
window.onkeydown = (e) => {
  let k = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (k === "escape") {
    dismiss()
    return
  }
  if (pane) {
    if (pane === detail && (k === "arrowright" || k === "arrowleft"))
      cycle(k === "arrowleft" ? -1 : 1)
    return
  }
  if (
    [
      "w",
      "a",
      "s",
      "d",
      "shift",
      "e",
      "q",
      "arrowleft",
      "arrowright",
      "arrowup",
      "arrowdown"
    ].includes(k)
  ) {
    e.preventDefault()
    keys.add(k)
    return
  }
  if (e.repeat) return
  if (k === "b") {
    e.preventDefault()
    browse()
  }
  if (k === "l") $("#light").click()
  if (k === "f") $("#full").click()
  if (k === "?") open($("#help"))
  if (/^[1-5]$/.test(k)) select(Object.keys(presets)[Number(k) - 1])
}
window.onkeyup = (e) => keys.delete(e.key.toLowerCase())
window.onblur = reset
window.onresize = () => {
  gpu.setPixelRatio(min(devicePixelRatio, 1.65, 2160 / innerWidth))
  gpu.setSize(innerWidth, innerHeight, false)
  cam.aspect = innerWidth / innerHeight
  cam.updateProjectionMatrix()
  dirty = true
  if (active) zoomGoal = responsive(presets[active][6])
  if (pane === detail) inspect(inspectIndex, fromList)
}
let lastDraw = 0
function tick(t) {
  const dt = min(0.05, (t - last) / 1000)
  last = t
  if (!pane) {
    walk(dt, t)
    if (focusItem && !travel) {
      $("#mark").hidden = t >= focusItem.until
      if (t >= focusItem.until) focusItem = null
    }
    if (hover && !travel) {
      const [x, y] = hover
      hover = null
      let i = pick(x, y)
      tooltip(i, x, y)
      world.style.cursor = i === null ? "grab" : "pointer"
    }
    if (dirty || t - lastDraw > 65) {
      stars.position.set(sin(t * 0.00031) * 0.032, cos(t * 0.00046) * 0.043, 0)
      gpu.render(scene, cam)
      lastDraw = t
      dirty = false
    }
  } else if (pane === detail && detailSpin) {
    spin.rotation.y += dt * (catalog[inspectIndex].book ? 0.125 : 0.29)
    drawInspect()
  }
  requestAnimationFrame(tick)
}
async function start() {
  let loader = new T.TextureLoader()
  const stream = new Blob([lighting]).stream().pipeThrough(new DecompressionStream("deflate"))
  buf = new Uint8Array(await new Response(stream).arrayBuffer())
  await Promise.all(
    Object.entries(art)
      .filter(([k]) => !["pixel", "sans", "logo"].includes(k) && !k.startsWith("t"))
      .map(async ([k, url]) => {
        const t = await loader.loadAsync(url)
        t.colorSpace = T.SRGBColorSpace
        t.anisotropy = 4
        if (k === "sky") t.magFilter = T.NearestFilter
        textures[k] = t
      })
  )
  textures.screen = textures.sky
  customize()
  for (let o of meshes) {
    let m = o.userData.map
    if (m) o.material.map = textures[m]
  }
  outside()
  illuminate()
  window.onresize()
  select("Room", true)
  gpu.render(scene, cam)
  $("#loading").hidden = true
  requestAnimationFrame(tick)
}
start().catch((e) => {
  $("#loading").textContent = "Could not load the room. " + e.message
  console.error(e)
})
