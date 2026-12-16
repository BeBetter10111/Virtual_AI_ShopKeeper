import { Material, Mesh, Object3D, Texture } from "three";

export function disposeModel(model: Object3D): void {
  const disposed = new Set<object>();
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    if (!disposed.has(node.geometry)) {
      node.geometry.dispose();
      disposed.add(node.geometry);
    }
    const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (disposed.has(material)) continue;
      for (const value of Object.values(material) as unknown[]) {
        if (!(value instanceof Texture) || disposed.has(value)) continue;
        const image: unknown = value.image;
        value.dispose();
        disposed.add(value);
        if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap && !disposed.has(image)) {
          image.close();
          disposed.add(image);
        }
      }
      material.dispose();
      disposed.add(material);
    }
  });
}
