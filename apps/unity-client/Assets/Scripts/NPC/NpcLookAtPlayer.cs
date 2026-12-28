using UnityEngine;

namespace Shopkeeper
{
    public class NpcLookAtPlayer : MonoBehaviour
    {
        public Transform Target { get; set; }

        private void LateUpdate()
        {
            if (!Target) return;
            var offset = Target.position - transform.position;
            offset.y = 0;
            if (offset.sqrMagnitude < 0.1f || offset.sqrMagnitude > 100) return;
            transform.rotation = Quaternion.RotateTowards(transform.rotation, Quaternion.LookRotation(offset),
                Time.deltaTime * 140);
        }
    }
}
