import { type Mesh, type Point, sample } from "./mesh"

// A small orthographic software renderer. Each model gets a depth buffer, without
// allocating a WebGL context per object or keeping an animation loop running.
export function renderer(mesh: Mesh, frame: Pick<ImageData, "width" | "height" | "data">) {
  const { width: w, height: h, data } = frame
  const depth = new Float32Array(w * h)
  const points = mesh.vertices.map(() => [0, 0, 0] as Point)
  const center = [0, 1, 2].map((axis) => {
    let low = Infinity,
      high = -Infinity
    for (const point of mesh.vertices) {
      low = Math.min(low, point[axis])
      high = Math.max(high, point[axis])
    }
    return (low + high) / 2
  })
  function project(yaw: number, pitch: number) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      u = Math.cos(pitch),
      v = Math.sin(pitch)
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity
    for (let i = 0; i < points.length; i++) {
      const p = mesh.vertices[i],
        q = points[i]
      const x = p[0] - center[0],
        y = p[1] - center[1],
        z = p[2] - center[2]
      const d = z * c - x * s
      q[0] = x * c + z * s
      q[1] = d * v - y * u
      q[2] = d * u + y * v
      left = Math.min(left, q[0])
      right = Math.max(right, q[0])
      top = Math.min(top, q[1])
      bottom = Math.max(bottom, q[1])
    }
    return {
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      scale: Math.min((w * 0.82) / (right - left), (h * 0.76) / (bottom - top))
    }
  }
  const home = project(mesh.yaw, mesh.pitch)
  return (yaw: number, pitch: number, zoom = 1) => {
    const { x, y, scale } = project(yaw, pitch)
    const size = Math.min(home.scale, scale * 1.08) * zoom
    for (const q of points) {
      q[0] = (q[0] - x) * size + w * 0.5
      q[1] = (q[1] - y) * size + h * 0.49
      q[2] *= size
    }
    depth.fill(-Infinity)
    data.fill(0)
    const tex = mesh.map.data
    for (const [i, j, k, color] of mesh.triangles) {
      const a = points[i],
        b = points[j],
        c = points[k]
      const bx = b[0] - a[0],
        by = b[1] - a[1],
        bz = b[2] - a[2],
        cx = c[0] - a[0],
        cy = c[1] - a[1],
        cz = c[2] - a[2]
      const det = bx * cy - by * cx
      if (Math.abs(det) < 0.001) continue
      const nx = by * cz - bz * cy,
        ny = bz * cx - bx * cz
      const light =
        ((-0.54 * nx - 0.78 * ny + 0.52 * det) * Math.sign(det)) / Math.hypot(nx, ny, det)
      const shade = 0.72 + 0.39 * light
      const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0])))
      const x1 = Math.min(w - 1, Math.floor(Math.max(a[0], b[0], c[0])))
      const y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1])))
      const y1 = Math.min(h - 1, Math.floor(Math.max(a[1], b[1], c[1])))
      const t = mesh.vertices[i],
        u = mesh.vertices[j],
        v = mesh.vertices[k]
      for (let row = y0; row <= y1; row++)
        for (let col = x0; col <= x1; col++) {
          const dx = col - a[0],
            dy = row - a[1]
          const l = (dx * cy - dy * cx) / det,
            m = (dy * bx - dx * by) / det
          if (l < -0.00001 || m < -0.00001 || l + m > 1.00001) continue
          const z = a[2] + l * bz + m * cz,
            pixel = row * w + col
          if (z < depth[pixel]) continue
          depth[pixel] = z
          let r = color >> 16,
            g = (color >> 8) & 255,
            b = color & 255
          if (color === -1) {
            const at = sample(
              mesh.map,
              t[3] + l * (u[3] - t[3]) + m * (v[3] - t[3]),
              t[4] + l * (u[4] - t[4]) + m * (v[4] - t[4])
            )
            r = tex[at]
            g = tex[at + 1]
            b = tex[at + 2]
          }
          const grain = (((col * 13 + row * 7 + (col ^ row) * 3) % 11) - 5) * 0.95
          data[pixel * 4] = r * shade + grain
          data[pixel * 4 + 1] = g * shade + grain
          data[pixel * 4 + 2] = b * shade + grain + (1 - shade) * 12
          data[pixel * 4 + 3] = 255
        }
    }
  }
}
