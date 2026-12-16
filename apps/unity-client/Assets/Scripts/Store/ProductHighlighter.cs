using System.Collections.Generic;
using UnityEngine;

namespace Shopkeeper
{
    public class ProductHighlighter : MonoBehaviour
    {
        private readonly List<ProductInteractable> selected = new();
        private float expires;

        public void Highlight(StoreLayoutLoader store, string[] productIds, int durationMs)
        {
            Clear();
            if (productIds == null || durationMs <= 0) return;
            foreach (var id in productIds)
            {
                if (!store.TryGetProduct(id, out var product)) continue;
                selected.Add(product);
                product.SetHighlighted(true);
            }
            expires = Time.unscaledTime + durationMs / 1000f;
        }

        private void Update()
        {
            if (selected.Count > 0 && Time.unscaledTime >= expires) Clear();
        }

        private void Clear()
        {
            foreach (var product in selected)
                if (product) product.SetHighlighted(false);
            selected.Clear();
        }
    }
}
