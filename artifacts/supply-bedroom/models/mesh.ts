/** Model coordinates are right-handed. +Y is up, +Z faces the viewer. */
export type Point = [number, number, number]
export type UV = [number, number]
export type Paint = number | ((point: Point) => UV)
export type Texture = Pick<ImageData, "width" | "height" | "data">
type Vertex = [...Point, ...UV]
export type Ring = [y: number, radiusX: number, radiusZ: number, x?: number, z?: number]

export const circle = (n: number, fn: (angle: number, index: number) => Point) =>
  Array.from({ length: n }, (_, i) => fn((i * 2 * Math.PI) / n, i))

export function sample(map: Texture, u: number, v: number) {
  return (
    (Math.max(0, Math.min(map.height - 1, Math.floor(v * map.height))) * map.width +
      Math.max(0, Math.min(map.width - 1, Math.floor(u * map.width)))) *
    4
  )
}

export class Mesh {
  vertices: Vertex[] = []
  // Negative material IDs sample the item's texture using the vertex UVs.
  triangles: [number, number, number, number][] = []
  yaw = -0.48
  pitch = 0.23
  constructor(readonly map: Texture) {}
  color(u: number, v: number, fallback = 0x37343e) {
    const i = sample(this.map, u, v),
      { data } = this.map
    return data[i + 3] < 90 ? fallback : (data[i] << 16) + (data[i + 1] << 8) + data[i + 2]
  }
  face(paint: Paint, ...points: Point[]) {
    const first = this.vertices.length
    for (const point of points) {
      const uv: UV = typeof paint === "number" ? [0, 0] : paint(point)
      this.vertices.push([...point, ...uv])
    }
    for (let i = 2; i < points.length; i++)
      this.triangles.push([first, first + i - 1, first + i, typeof paint === "number" ? paint : -1])
  }
  join(paint: Paint, a: Point[], b: Point[]) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length
      this.face(paint, a[i], a[j], b[j], b[i])
    }
  }
  loft(paint: Paint, rings: Point[][]) {
    this.face(paint, ...rings[0])
    for (let i = 1; i < rings.length; i++) this.join(paint, rings[i - 1], rings[i])
    this.face(paint, ...rings[rings.length - 1])
  }
  turn(paint: Paint, profile: Ring[], segments = 12) {
    this.loft(
      paint,
      profile.map(([y, w, d, x = 0, z = 0]) =>
        circle(segments, (a) => [x + w * Math.sin(a), y, z + d * Math.cos(a)])
      )
    )
  }
  box(paint: Paint, x: number, y: number, z: number, w: number, h: number, d: number, bevel = 0) {
    const a = w / 2,
      b = d / 2,
      k = Math.min(bevel, a * 0.95, b * 0.95)
    const ring = (v: number): Point[] =>
      k
        ? [
            [x - a + k, v, z + b],
            [x + a - k, v, z + b],
            [x + a, v, z + b - k],
            [x + a, v, z - b + k],
            [x + a - k, v, z - b],
            [x - a + k, v, z - b],
            [x - a, v, z - b + k],
            [x - a, v, z + b - k]
          ]
        : [
            [x - a, v, z + b],
            [x + a, v, z + b],
            [x + a, v, z - b],
            [x - a, v, z - b]
          ]
    this.loft(paint, [ring(y - h / 2), ring(y + h / 2)])
  }
  ball(paint: Paint, x: number, y: number, z: number, w: number, h = w, d = w, n = 10) {
    this.turn(
      paint,
      [-1.53, -1, -0.52, 0, 0.52, 1, 1.53].map((t) => [
        y + h * Math.sin(t),
        w * Math.cos(t),
        d * Math.cos(t),
        x,
        z
      ]),
      n
    )
  }
  rod(paint: Paint, a: Point, b: Point, r: number, end = r, n = 8) {
    const [dx, dy, dz] = b.map((v, i) => v - a[i])
    const length = Math.hypot(dx, dy, dz)
    if (!length) return
    const az = Math.atan2(dz, dx),
      s = Math.sin(az),
      c = Math.cos(az)
    const ring = (p: Point, radius: number) =>
      circle(n, (t) => {
        const u = radius * Math.cos(t),
          v = (radius * Math.sin(t)) / length
        return [p[0] - s * u + c * dy * v, p[1] - Math.hypot(dx, dz) * v, p[2] + c * u + s * dy * v]
      })
    this.loft(paint, [ring(a, r), ring(b, end)])
  }
  path(paint: Paint, r: number, ...points: Point[]) {
    for (let i = 1; i < points.length; i++) this.rod(paint, points[i - 1], points[i], r)
  }
}
