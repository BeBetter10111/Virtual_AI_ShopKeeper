using System.Collections.Generic;
using UnityEngine;
using UnityEngine.AI;

namespace Shopkeeper
{
    public class StoreLayoutLoader : MonoBehaviour
    {
        private static readonly Color Wall = new(0.86f, 0.83f, 0.73f);
        private static readonly Color Oak = new(0.49f, 0.32f, 0.18f);
        private static readonly Color Teal = new(0.06f, 0.3f, 0.27f);
        private static readonly Color[] ProductColors =
        {
            new(0.15f, 0.32f, 0.53f), new(0.92f, 0.91f, 0.84f), new(0.65f, 0.22f, 0.15f),
            new(0.35f, 0.41f, 0.51f), new(0.23f, 0.25f, 0.24f), new(0.72f, 0.62f, 0.46f),
        };
        private readonly Dictionary<string, Vector3> waypoints = new();
        private readonly Dictionary<string, ProductInteractable> products = new();
        private readonly Dictionary<Color, Material> materials = new();
        private ShelfData[] shelves;
        private GameObject environment;
        private NavMeshData navData;
        private NavMeshDataInstance navInstance;

        public bool Build(BridgePayload layout, WebGLBridgeController bridge)
        {
            if (layout.shelves == null || string.IsNullOrEmpty(layout.checkout_waypoint_id)) return false;
            Clear();
            shelves = layout.shelves;
            environment = new GameObject("Store Layout");
            environment.transform.SetParent(transform, false);
            var lightObject = new GameObject("Store Light", typeof(Light));
            lightObject.transform.SetParent(environment.transform, false);
            lightObject.transform.rotation = Quaternion.Euler(46, -35, 0);
            var light = lightObject.GetComponent<Light>();
            light.type = LightType.Directional;
            light.intensity = 1.3f;
            light.shadows = LightShadows.Hard;
            RenderSettings.ambientLight = new Color(0.74f, 0.76f, 0.71f);

            var limits = new Bounds(new Vector3(0, 1, -4), new Vector3(34, 4, 27));
            foreach (var shelf in shelves) limits.Encapsulate(shelf.position);
            limits.Expand(new Vector3(7, 1, 8));
            var width = limits.size.x;
            var depth = limits.size.z;
            var center = limits.center;
            Box("Oak floor", new Vector3(center.x, -0.1f, center.z), new Vector3(width, 0.2f, depth), Oak);
            Box("Back wall", new Vector3(center.x, 2, limits.min.z), new Vector3(width, 4, 0.2f), Wall);
            Box("Left wall", new Vector3(limits.min.x, 2, center.z), new Vector3(0.2f, 4, depth), Wall);
            Box("Right wall", new Vector3(limits.max.x, 2, center.z), new Vector3(0.2f, 4, depth), Wall);

            foreach (var shelf in shelves) BuildShelf(shelf);
            var checkout = new Vector3(-7, 0, 3);
            waypoints[layout.checkout_waypoint_id] = checkout;
            Box("Checkout counter", checkout + new Vector3(0, 0.55f, -2.1f), new Vector3(3, 1.1f, 0.85f), Teal);
            Label("CHECKOUT", checkout + new Vector3(-0.9f, 1.35f, -1.6f), Color.white);
            var trigger = new GameObject("Checkout Zone");
            trigger.transform.SetParent(environment.transform, false);
            trigger.transform.position = checkout + Vector3.up;
            trigger.layer = 2;
            trigger.AddComponent<CheckoutCounterTrigger>().Initialize(bridge);
            Box("Reception", new Vector3(1.6f, 0.45f, 0.5f), new Vector3(2.6f, 0.9f, 0.7f), Teal);

            Physics.SyncTransforms();
            var sources = new List<NavMeshBuildSource>();
            NavMeshBuilder.CollectSources(environment.transform, 1, NavMeshCollectGeometry.PhysicsColliders,
                0, new List<NavMeshBuildMarkup>(), sources);
            navData = NavMeshBuilder.BuildNavMeshData(
                NavMesh.GetSettingsByIndex(0), sources, limits, Vector3.zero, Quaternion.identity);
            if (!navData) return false;
            navInstance = NavMesh.AddNavMeshData(navData);
            return navInstance.valid;
        }

        private void BuildShelf(ShelfData shelf)
        {
            if (string.IsNullOrEmpty(shelf.waypoint_id)) return;
            waypoints[shelf.waypoint_id] = shelf.position;
            var items = shelf.products ?? System.Array.Empty<ShelfProduct>();
            var width = Mathf.Max(3.25f, items.Length * 1.15f);
            var origin = shelf.position + new Vector3(0, 0, -2.6f);
            Box("Display base", origin + Vector3.up * 0.46f, new Vector3(width, 0.92f, 0.95f), Teal);
            Box("Display top", origin + Vector3.up, new Vector3(width + 0.1f, 0.12f, 1), Oak);
            Box("Aisle sign", origin + Vector3.up * 2.42f, new Vector3(width, 0.42f, 0.16f), Teal);
            Label("AISLE " + shelf.aisle_code, origin + new Vector3(-0.78f, 2.57f, 0.1f), Color.white);
            for (var index = 0; index < items.Length; index++)
            {
                var item = items[index];
                if (string.IsNullOrEmpty(item.product_id)) continue;
                var x = (index - (items.Length - 1) * 0.5f) * 1.12f;
                var position = origin + new Vector3(x, 1.35f, 0);
                var display = Box(item.name, position, new Vector3(0.75f, 0.52f, 0.5f),
                    ProductColors[Mathf.Abs(item.product_id.GetHashCode() % ProductColors.Length)]);
                var interactable = display.AddComponent<ProductInteractable>();
                interactable.Initialize(item.product_id);
                products[item.product_id] = interactable;
                Label(item.name, position + new Vector3(-0.4f, -0.39f, 0.52f), Color.white, 0.027f);
            }
        }

        private GameObject Box(string name, Vector3 position, Vector3 scale, Color color)
        {
            var box = GameObject.CreatePrimitive(PrimitiveType.Cube);
            box.name = name;
            box.transform.SetParent(environment.transform, false);
            box.transform.position = position;
            box.transform.localScale = scale;
            var renderer = box.GetComponent<Renderer>();
            if (!materials.TryGetValue(color, out var material))
            {
                material = new Material(renderer.sharedMaterial) { color = color };
                materials[color] = material;
            }
            renderer.sharedMaterial = material;
            return box;
        }

        private void Label(string text, Vector3 position, Color color, float size = 0.075f)
        {
            var label = new GameObject(text, typeof(TextMesh));
            label.layer = 2;
            label.transform.SetParent(environment.transform, false);
            label.transform.SetPositionAndRotation(position, Quaternion.Euler(0, 180, 0));
            var mesh = label.GetComponent<TextMesh>();
            mesh.text = text;
            mesh.anchor = TextAnchor.UpperRight;
            mesh.color = color;
            mesh.characterSize = size;
            mesh.fontSize = 50;
        }

        public bool TryGetWaypoint(string id, out Vector3 position) =>
            waypoints.TryGetValue(id ?? string.Empty, out position);

        public bool TryGetProduct(string id, out ProductInteractable product) =>
            products.TryGetValue(id ?? string.Empty, out product);

        public string FindAisle(Vector3 position)
        {
            if (shelves == null) return string.Empty;
            var distance = 16f;
            var aisle = string.Empty;
            foreach (var shelf in shelves)
            {
                var squaredDistance = (shelf.position - position).sqrMagnitude;
                if (squaredDistance >= distance) continue;
                distance = squaredDistance;
                aisle = shelf.aisle_code;
            }
            return aisle;
        }

        private void Clear()
        {
            if (navInstance.valid) navInstance.Remove();
            if (navData) Destroy(navData);
            if (environment)
            {
                environment.SetActive(false);
                Destroy(environment);
            }
            products.Clear();
            waypoints.Clear();
        }

        private void OnDestroy()
        {
            Clear();
            foreach (var material in materials.Values) Destroy(material);
        }
    }
}
