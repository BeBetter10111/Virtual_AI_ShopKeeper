using System;
using UnityEngine;

namespace Shopkeeper
{
    [Serializable]
    public class BridgeCommand
    {
        public string action;
        public BridgePayload payload = new();
    }

    [Serializable]
    public class BridgePayload
    {
        public ShelfData[] shelves;
        public string checkout_waypoint_id;
        public string waypoint_id;
        public float stop_distance_m = 1.5f;
        public string[] product_ids;
        public int duration_ms = 5000;
        public string animation;
        public string response_id;
        public int chunk_seq;
        public float playback_latency_ms;
        public VisemeFrame[] visemes;
        public string level;
        public int item_count;
        public int total_amount;
    }

    [Serializable]
    public class ShelfData
    {
        public string waypoint_id;
        public string aisle_code;
        public Vector3 position;
        public ShelfProduct[] products;
    }

    [Serializable]
    public class ShelfProduct
    {
        public string product_id;
        public string unity_prefab_id;
        public string glb_model_url;
        public string name;
        public int base_price;
    }

    [Serializable]
    public class VisemeFrame
    {
        public string viseme;
        public float time_ms;
    }

    [Serializable]
    public class PlayerTelemetry
    {
        public Vector3 position;
        public float yaw;
        public float pitch;
        public string current_aisle;
        public string gaze_target_product_id;
    }

    [Serializable] public class EmptyEvent { }
    [Serializable] public class ProductEvent { public string product_id; }
    [Serializable] public class WaypointEvent { public string waypoint_id; }
    [Serializable] public class NavigationFailure { public string waypoint_id; public string reason; }
    [Serializable]
    public class FpsDropEvent
    {
        public float fps;
        public int duration_ms;
        public string applied_quality;
    }
}
