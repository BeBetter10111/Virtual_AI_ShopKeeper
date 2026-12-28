import { productColor, type ProductKind } from "../utils/productLook";

const LINE = { fill: "none", stroke: "#10231e", strokeOpacity: 0.45, strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const SHADE = { fill: "#000", fillOpacity: 0.16 } as const;

function shape(kind: ProductKind, name: string) {
  if (kind === "shoes" && /boot/i.test(name)) {
    return <>
      <path d="M38 22h26v36c0 6 5 9 13 11 12 3 19 8 19 17v4H34v-4z" />
      <path d="M34 88h63v8H34z" {...SHADE} />
      <path d="M38 22h26v36c0 6 5 9 13 11 12 3 19 8 19 17v10H34V86l4-64zM34 88h62M38 32h26M53 40h9M53 48h9M53 56h9" {...LINE} />
    </>;
  }
  if (kind === "shoes") {
    return <>
      <path d="M20 48c8 6 20 5 26-4l24 20c8 5 28 4 31 16v8H18V58z" />
      <path d="M18 80h83v8H18z" {...SHADE} />
      <path d="M20 48c8 6 20 5 26-4l24 20c8 5 28 4 31 16v8H18V58zM18 80h83M50 58l8-6M57 64l8-6M64 69l7-5" {...LINE} />
    </>;
  }
  if (kind === "pants") {
    return <>
      <path d="M38 18h44l8 84H67l-7-52-7 52H30z" />
      <path d="M37 18h46l1 9H36z" {...SHADE} />
      <path d="M38 18h44l8 84H67l-7-52-7 52H30zM36 27h48M60 27v23M41 27c0 8-2 11-6 13M79 27c0 8 2 11 6 13" {...LINE} />
    </>;
  }
  if (kind === "jacket") {
    const hem = /coat/i.test(name) ? 108 : 94;
    return <>
      <path d={`M46 18h28l20 11 12 47-14 4-6-24v${hem - 56}H34V56l-6 24-14-4 12-47z`} />
      <path d="M46 18l14 28 14-28 8 5-12 28-10 6-10-6-12-28z" {...SHADE} />
      <path d={`M46 18h28l20 11 12 47-14 4-6-24v${hem - 56}H34V56l-6 24-14-4 12-47zM60 46v${hem - 46}M46 18l14 28 14-28M38 23l12 28 10 6 10-6 12-28M42 72h10M68 72h10`} {...LINE} />
    </>;
  }
  return <>
    <path d="M46 20h28l22 12 10 24-15 7-7-11v46H36V52l-7 11-15-7 10-24z" />
    <path d="M46 20l14 13 14-13 4 3-10 18-8-8-8 8-10-18z" {...SHADE} />
    <path d="M46 20h28l22 12 10 24-15 7-7-11v46H36V52l-7 11-15-7 10-24zM60 33v65M46 20l14 13 14-13M42 23l10 18 8-8 8 8 10-18M66 54h11v12H66z" {...LINE} />
    {[50, 64, 78, 90].map((y) => <circle key={y} cx="60" cy={y} r="1.3" fill="#10231e" fillOpacity={0.55} />)}
  </>;
}

/** Decorative: the product name is always written next to it. */
export function ProductArt({ name, kind }: { name: string; kind: ProductKind | null }) {
  return <span className="product-art" aria-hidden="true">
    <svg viewBox="0 0 120 120" fill={productColor(name)}>{shape(kind ?? "shirt", name)}</svg>
  </span>;
}
