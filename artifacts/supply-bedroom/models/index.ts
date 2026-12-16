import { household } from "./household"
import { Mesh, type Texture } from "./mesh"
import { office } from "./office"

// Only the desk equipment, appliances and air quality sensor use the catalog meshes.
function model(product: { slug: string; tag: string }, texture: Texture) {
  const mesh = new Mesh(texture)
  if (product.tag === "office") office(mesh, product.slug)
  else household(mesh, product.slug)
  return mesh
}

export { model }
