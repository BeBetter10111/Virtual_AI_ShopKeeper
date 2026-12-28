using UnityEngine;

namespace Shopkeeper
{
    public class ProductInteractable : MonoBehaviour
    {
        private static readonly int BaseColor = Shader.PropertyToID("_Color");
        private readonly MaterialPropertyBlock block = new();
        private Renderer display;
        public string ProductId { get; private set; }

        public void Initialize(string productId)
        {
            ProductId = productId;
            display = GetComponent<Renderer>();
        }

        public void Inspect(WebGLBridgeController bridge) =>
            bridge.Emit("ON_PRODUCT_INSPECT_CLICKED", new ProductEvent { product_id = ProductId });

        public void SetHighlighted(bool enabled)
        {
            block.Clear();
            if (enabled) block.SetColor(BaseColor, new Color(1f, 0.71f, 0.19f));
            display.SetPropertyBlock(block);
        }
    }
}
