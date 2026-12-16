using UnityEngine;

namespace Shopkeeper
{
    public class CheckoutCounterTrigger : MonoBehaviour
    {
        private WebGLBridgeController bridge;

        public void Initialize(WebGLBridgeController events)
        {
            bridge = events;
            var trigger = gameObject.AddComponent<BoxCollider>();
            trigger.size = new Vector3(3.5f, 2, 3.5f);
            trigger.isTrigger = true;
            var body = gameObject.AddComponent<Rigidbody>();
            body.isKinematic = true;
        }

        private void OnTriggerEnter(Collider other)
        {
            if (other.GetComponent<FirstPersonController>()) bridge.Emit("ON_CHECKOUT_COUNTER_ENTERED", new EmptyEvent());
        }
    }
}
