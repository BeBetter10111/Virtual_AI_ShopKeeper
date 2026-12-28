using UnityEngine;
using UnityEngine.AI;

namespace Shopkeeper
{
    public class NavMeshAutoWalker : MonoBehaviour
    {
        private readonly NavMeshPath path = new();
        private WebGLBridgeController bridge;
        private StoreLayoutLoader store;
        private CharacterController mover;
        private Vector3[] corners;
        private string waypoint;
        private int nextCorner;
        private float stopDistance;
        private float blockedTime;

        public void Initialize(WebGLBridgeController events, StoreLayoutLoader layout,
            CharacterController controller)
        {
            bridge = events;
            store = layout;
            mover = controller;
        }

        public void Navigate(string waypointId, float distance)
        {
            Cancel();
            if (!store.TryGetWaypoint(waypointId, out var destination))
            {
                Fail(waypointId, "UNKNOWN_WAYPOINT");
                return;
            }
            if (!NavMesh.SamplePosition(transform.position, out var from, 2, NavMesh.AllAreas) ||
                !NavMesh.SamplePosition(destination, out var to, 1, NavMesh.AllAreas) ||
                !NavMesh.CalculatePath(from.position, to.position, NavMesh.AllAreas, path) ||
                path.status != NavMeshPathStatus.PathComplete)
            {
                Fail(waypointId, "UNREACHABLE");
                return;
            }
            corners = path.corners;
            waypoint = waypointId;
            nextCorner = 0;
            stopDistance = Mathf.Max(0.15f, distance);
            blockedTime = 0;
        }

        public void Cancel()
        {
            if (waypoint != null) Fail(waypoint, "CANCELLED");
        }

        private void Update()
        {
            if (waypoint == null) return;
            if (nextCorner == corners.Length)
            {
                bridge.Emit("ON_WAYPOINT_ARRIVED", new WaypointEvent { waypoint_id = waypoint });
                waypoint = null;
                return;
            }
            var offset = corners[nextCorner] - transform.position;
            offset.y = 0;
            var threshold = nextCorner == corners.Length - 1 ? stopDistance : 0.16f;
            var distance = offset.magnitude;
            if (distance <= threshold)
            {
                nextCorner++;
                return;
            }

            var delta = Time.deltaTime;
            transform.rotation = Quaternion.Slerp(transform.rotation, Quaternion.LookRotation(offset), delta * 7);
            var before = transform.position;
            mover.Move(offset / distance * Mathf.Min(distance, 3 * delta));
            blockedTime = (transform.position - before).sqrMagnitude < 0.000001f ? blockedTime + delta : 0;
            if (blockedTime > 1.5f) Fail(waypoint, "UNREACHABLE");
        }

        private void Fail(string waypointId, string reason)
        {
            waypoint = null;
            bridge.Emit("ON_NAVIGATION_FAILED", new NavigationFailure
            {
                waypoint_id = waypointId ?? string.Empty,
                reason = reason,
            });
        }
    }
}
