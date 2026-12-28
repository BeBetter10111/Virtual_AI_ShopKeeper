import { Bounds, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import type { ProductDetail } from "@contracts";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import type { Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { useText } from "../i18n";
import { api, describeError } from "../services/apiClient";
import { useStore } from "../store/useStore";
import { productColor, productKind } from "../utils/productLook";
import { disposeModel } from "../utils/resourceDisposer";

class PreviewBoundary extends Component<{ children: ReactNode; message: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="status">{this.props.message}</p> : this.props.children;
  }
}

function Model({ product }: { product: ProductDetail }) {
  const { t } = useText();
  const low = useStore((state) => state.performanceMode === "low");
  const url = product.glb_model_url;
  const [model, setModel] = useState<Object3D | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url) return;
    const signal = new AbortController();
    let scene: Object3D | undefined;
    async function load(path: string) {
      try {
        const absolute = new URL(path, location.href);
        const response = await fetch(absolute, { signal: signal.signal });
        if (!response.ok) throw new Error("Model download failed");
        const { scene: loaded } = await new GLTFLoader().parseAsync(
          await response.arrayBuffer(), new URL(".", absolute).href,
        );
        if (signal.signal.aborted) disposeModel(loaded);
        else {
          scene = loaded;
          setModel(loaded);
        }
      } catch {
        if (!signal.signal.aborted) setFailed(true);
      }
    }
    void load(url);
    return () => {
      signal.abort();
      if (scene) disposeModel(scene);
    };
  }, [url]);

  if (failed) return <p role="status">{t.previewFailed}</p>;
  if (url && !model) return <p role="status">{t.previewLoading}</p>;
  const fallbackColor = productColor(product.name);
  const kind = productKind(product.waypoint_id);
  const shoes = kind === "shoes";
  const pants = kind === "pants";
  return <div className="product-preview">
    <Canvas camera={{ position: [2.5, 1.4, 3], fov: 40 }} dpr={low ? 1 : [1, 1.5]} frameloop="demand"
      fallback={<p>{t.previewFailed}</p>}>
      <color attach="background" args={["#e3e9de"]} />
      <hemisphereLight intensity={2.2} color="#fff8ed" groundColor="#a19b89" />
      <directionalLight position={[3, 4, 2]} intensity={2.5} />
      <Bounds fit clip observe margin={1.4}>
        {model ? <primitive object={model} dispose={null} /> : <group>
          <mesh position={[0, 0.25, 0]}>
            <boxGeometry args={shoes ? [0.88, 0.27, 0.64] : [0.75, pants ? 0.35 : 0.95, 0.22]} />
            <meshStandardMaterial color={fallbackColor} roughness={0.85} />
          </mesh>
          {!shoes && [-1, 1].map((side) => <mesh key={side}
            position={[side * (pants ? 0.2 : 0.47), pants ? -0.35 : 0.43, 0]}
            rotation={[0, 0, pants ? 0 : side * 0.65]}>
            <boxGeometry args={[pants ? 0.32 : 0.24, pants ? 0.93 : 0.56, 0.19]} />
            <meshStandardMaterial color={fallbackColor} roughness={0.9} />
          </mesh>)}
        </group>}
      </Bounds>
      <OrbitControls makeDefault enablePan={false} />
    </Canvas>
    {model && <p>{t.previewNote}</p>}
  </div>;
}

export function ProductInspector3D({ productId }: { productId: string }) {
  const { t, price } = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [variant, setVariant] = useState("");
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const close = useStore((state) => state.closeInspector);

  useEffect(() => {
    const element = dialog.current;
    if (document.pointerLockElement) document.exitPointerLock();
    element?.showModal();
    let current = true;
    void api.getProduct(productId).then((value) => {
      if (!current) return;
      setProduct(value);
      setVariant(value.variants.find((item) => item.stock_qty > 0)?.variant_id ?? "");
    }).catch(() => {
      if (current) setLoadFailed(true);
    });
    return () => {
      current = false;
      element?.close();
    };
  }, [productId]);

  async function add() {
    if (!variant) return;
    setAdding(true);
    setError("");
    try {
      await api.addToCart(variant);
      useStore.getState().notify(t.added, "success");
      close();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setAdding(false);
    }
  }

  const selected = product?.variants.find((item) => item.variant_id === variant);
  return <dialog ref={dialog} aria-labelledby="product-title" onCancel={(event) => {
    event.preventDefault();
    close();
  }}>
    <div className="modal-heading">
      <h2 id="product-title">{product?.name ?? t.productDetails}</h2>
      <button onClick={close}>{t.close}</button>
    </div>
    {loadFailed && <p className="alert" role="alert">{t.productFailed}</p>}
    {!product && !loadFailed && <p role="status">{t.productLoading}</p>}
    {product && <>
      <PreviewBoundary message={t.previewFailed}><Model product={product} /></PreviewBoundary>
      <p>{product.description}</p>
      <p className="price"><strong>{price(product.base_price + (selected?.price_delta ?? 0))}</strong></p>
      <fieldset className="sizes">
        <legend>{t.size}{selected ? <span className="hint"> · {t.color}: {selected.color_name}</span> : null}</legend>
        {product.variants.map((item) => <label key={item.variant_id} title={item.stock_qty ? undefined : t.outOfStock}>
          <input type="radio" name="variant" value={item.variant_id} checked={variant === item.variant_id}
            disabled={!item.stock_qty} onChange={() => setVariant(item.variant_id)} />
          <span>{item.size}{!item.stock_qty && <span className="sr-only"> ({t.outOfStock})</span>}</span>
        </label>)}
      </fieldset>
      {!product.variants.some((item) => item.stock_qty > 0) && <p className="notice">{t.allSoldOut}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="primary wide" disabled={!variant || adding} onClick={() => void add()}>{adding ? t.adding : t.addToCart}</button>
    </>}
  </dialog>;
}
