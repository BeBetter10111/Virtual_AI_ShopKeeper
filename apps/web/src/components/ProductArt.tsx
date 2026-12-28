import { productColor, type ProductKind } from "../utils/productLook";

const LINE = { fill: "none", stroke: "#10231e", strokeOpacity: 0.45, strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const SHADE = { fill: "#000", fillOpacity: 0.16 } as const;

function shape() {
  return <>
    <path d="M46 20h28l22 12 10 24-15 7-7-11v46H36V52l-7 11-15-7 10-24z" />
    <path d="M46 20l14 13 14-13 4 3-10 18-8-8-8 8-10-18z" {...SHADE} />
    <path d="M46 20h28l22 12 10 24-15 7-7-11v46H36V52l-7 11-15-7 10-24zM60 33v65M46 20l14 13 14-13M42 23l10 18 8-8 8 8 10-18M66 54h11v12H66z" {...LINE} />
    {[50, 64, 78, 90].map((y) => <circle key={y} cx="60" cy={y} r="1.3" fill="#10231e" fillOpacity={0.55} />)}
  </>;
}

/** Decorative: the product name is always written next to it. */
export function ProductArt({ name }: { name: string; kind: ProductKind | null }) {
  return <span className="product-art" aria-hidden="true">
    <svg viewBox="0 0 120 120" fill={productColor(name)}>{shape()}</svg>
  </span>;
}
