import { meshes } from "./scene"
import fs from "node:fs"
const verts = [],
  ix = []
let count = 0
for (let o of meshes) {
  let geo = o.geometry.clone().applyMatrix4(o.matrixWorld),
    { position, normal } = geo.attributes
  if (!o.material.transparent && o.userData.lit)
    for (let id of geo.index?.array || Array.from({ length: position.count }, (_, i) => i))
      ix.push(id + count)
  for (let i = 0; i < position.count; i++)
    verts.push(
      position.getX(i),
      position.getY(i),
      position.getZ(i),
      normal.getX(i),
      normal.getY(i),
      normal.getZ(i),
      o.userData.supply ? 1 : 0
    )
  count += position.count
}
console.log(count, ix.length / 3)
fs.writeFileSync("p.bin", Buffer.from(new Float32Array(verts).buffer))
fs.writeFileSync("i.bin", Buffer.from(new Int32Array(ix).buffer))
