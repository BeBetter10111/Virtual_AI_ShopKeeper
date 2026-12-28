using System;
using System.Runtime.InteropServices;
using UnityEngine;

namespace Shopkeeper
{
    public class WebGLBridgeController : MonoBehaviour
    {
        [SerializeField] private GameObject shopkeeperPrefab = null;
        private StoreLayoutLoader store;
        private ShopkeeperAnimator shopkeeper;
        private VisemeLipSync lipSync;
        private NavMeshAutoWalker walker;
        private PerformanceMonitor performanceMonitor;
        private ProductHighlighter highlighter;
        private string cartLabel = "Cart: 0";

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void NotifyBrowser(string eventName, string payload);
#endif

        private void Awake()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            WebGLInput.captureAllKeyboardInput = false;
#endif
            gameObject.name = "WebGLBridgeController";
            store = gameObject.AddComponent<StoreLayoutLoader>();
            highlighter = gameObject.AddComponent<ProductHighlighter>();
            performanceMonitor = gameObject.AddComponent<PerformanceMonitor>();
            performanceMonitor.Initialize(this);

            var player = new GameObject("Player");
            player.layer = 2;
            player.transform.SetPositionAndRotation(new Vector3(0, 0, 4), Quaternion.Euler(0, 180, 0));
            var controller = player.AddComponent<CharacterController>();
            controller.center = new Vector3(0, 0.9f, 0);
            controller.height = 1.8f;
            controller.radius = 0.28f;
            walker = player.AddComponent<NavMeshAutoWalker>();
            walker.Initialize(this, store, controller);
            var firstPerson = player.AddComponent<FirstPersonController>();
            firstPerson.Initialize(this, store, walker, controller);

            var avatar = shopkeeperPrefab
                ? Instantiate(shopkeeperPrefab, new Vector3(1.6f, 0, 1.5f), Quaternion.identity)
                : new GameObject("Shopkeeper");
            avatar.transform.position = new Vector3(1.6f, 0, 1.5f);
            shopkeeper = avatar.GetComponent<ShopkeeperAnimator>() ?? avatar.AddComponent<ShopkeeperAnimator>();
            lipSync = avatar.GetComponent<VisemeLipSync>() ?? avatar.AddComponent<VisemeLipSync>();
            shopkeeper.Initialize(lipSync);
            var gaze = avatar.GetComponent<NpcLookAtPlayer>() ?? avatar.AddComponent<NpcLookAtPlayer>();
            gaze.Target = player.transform;
        }

        public void DispatchCommand(string json)
        {
            var command = new BridgeCommand();
            try
            {
                JsonUtility.FromJsonOverwrite(json, command);
            }
            catch (ArgumentException)
            {
                Debug.LogWarning("Invalid browser command JSON");
                return;
            }
            if (command.payload == null) return;
            var payload = command.payload;
            switch (command.action)
            {
                case "INIT_STORE_LAYOUT":
                    if (store.Build(payload, this)) Emit("ON_STORE_READY", new EmptyEvent());
                    break;
                case "NAVIGATE_TO_WAYPOINT":
                    walker.Navigate(payload.waypoint_id, payload.stop_distance_m);
                    break;
                case "CANCEL_NAVIGATION":
                    walker.Cancel();
                    break;
                case "HIGHLIGHT_PRODUCTS":
                    highlighter.Highlight(store, payload.product_ids, payload.duration_ms);
                    break;
                case "PLAY_AVATAR_ANIMATION":
                    shopkeeper.Play(payload.animation);
                    break;
                case "FEED_VISEME_DATA":
                    lipSync.Feed(payload);
                    break;
                case "STOP_SPEAKING":
                    if (lipSync.Stop(payload.response_id)) shopkeeper.Play("IDLE");
                    break;
                case "SET_GRAPHICS_QUALITY":
                    performanceMonitor.Apply(payload.level);
                    break;
                case "UPDATE_CART_BADGE":
                    cartLabel = $"Cart: {payload.item_count:N0}  |  {payload.total_amount:N0} VND";
                    break;
                default:
                    Debug.LogWarning($"Unknown browser command: {command.action}");
                    break;
            }
        }

        public void Emit(string eventName, object payload)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            NotifyBrowser(eventName, JsonUtility.ToJson(payload));
#endif
        }

        private void OnGUI()
        {
            GUI.Label(new Rect(18, 12, 250, 25), cartLabel);
            GUI.Label(new Rect(Screen.width / 2f - 5, Screen.height / 2f - 10, 15, 20), "+");
        }
    }
}
