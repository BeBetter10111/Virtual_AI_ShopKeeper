using UnityEngine;

namespace Shopkeeper
{
    public class FirstPersonController : MonoBehaviour
    {
        private readonly PlayerTelemetry telemetry = new();
        private WebGLBridgeController bridge;
        private StoreLayoutLoader store;
        private NavMeshAutoWalker walker;
        private CharacterController controller;
        private Transform view;
        private float pitch;
        private float nextTelemetry;

        public void Initialize(WebGLBridgeController events, StoreLayoutLoader layout,
            NavMeshAutoWalker autoWalker, CharacterController movement)
        {
            bridge = events;
            store = layout;
            walker = autoWalker;
            controller = movement;
            var eyes = new GameObject("Store Camera", typeof(Camera));
            view = eyes.transform;
            view.SetParent(transform, false);
            view.localPosition = new Vector3(0, 1.62f, 0);
            var camera = eyes.GetComponent<Camera>();
            camera.fieldOfView = 65;
            camera.farClipPlane = 100;
            camera.backgroundColor = new Color(0.32f, 0.43f, 0.42f);
            camera.clearFlags = CameraClearFlags.SolidColor;
        }

        private void Update()
        {
            if (!view) return;
            var move = new Vector2(Input.GetAxisRaw("Horizontal"), Input.GetAxisRaw("Vertical"));
            var turn = Vector2.zero;
            if (Input.GetKeyDown(KeyCode.Escape)) Cursor.lockState = CursorLockMode.None;
            var click = Input.GetMouseButtonDown(0) && Input.touchCount == 0;
            var locked = Cursor.lockState == CursorLockMode.Locked;
            if (click && !locked) Cursor.lockState = CursorLockMode.Locked;
            if (locked) turn = new Vector2(Input.GetAxisRaw("Mouse X"), Input.GetAxisRaw("Mouse Y")) * 2;
            var inspect = Input.GetKeyDown(KeyCode.E) || (click && locked);
            for (var index = 0; index < Input.touchCount; index++)
            {
                var touch = Input.GetTouch(index);
                if (touch.position.x < Screen.width * 0.5f && touch.phase == TouchPhase.Moved)
                    move += touch.deltaPosition * 0.08f;
                else if (touch.phase == TouchPhase.Moved)
                    turn += touch.deltaPosition * 0.13f;
                else if (touch.phase == TouchPhase.Ended && touch.deltaPosition.sqrMagnitude < 4)
                    inspect = true;
            }
            if (move.sqrMagnitude > 0)
            {
                walker.Cancel();
                var direction = transform.right * move.x + transform.forward * move.y;
                controller.Move(direction.normalized * (3.6f * Time.deltaTime));
            }
            controller.Move(Vector3.down * (5 * Time.deltaTime));
            transform.Rotate(0, turn.x, 0);
            pitch = Mathf.Clamp(pitch - turn.y, -75, 75);
            view.localRotation = Quaternion.Euler(pitch, 0, 0);

            var product = Physics.Raycast(view.position, view.forward, out var hit, 5, 1)
                ? hit.collider.GetComponent<ProductInteractable>()
                : null;
            if (inspect && product) product.Inspect(bridge);
            if (Time.unscaledTime < nextTelemetry) return;
            nextTelemetry = Time.unscaledTime + 0.2f;
            telemetry.position = transform.position;
            telemetry.yaw = transform.eulerAngles.y;
            telemetry.pitch = pitch;
            telemetry.current_aisle = store.FindAisle(transform.position);
            telemetry.gaze_target_product_id = product ? product.ProductId : string.Empty;
            bridge.Emit("ON_PLAYER_MOVED", telemetry);
        }
    }
}
