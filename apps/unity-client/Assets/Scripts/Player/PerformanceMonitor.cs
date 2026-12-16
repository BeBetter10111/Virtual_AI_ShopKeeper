using UnityEngine;

namespace Shopkeeper
{
    public class PerformanceMonitor : MonoBehaviour
    {
        private WebGLBridgeController bridge;
        private int frames;
        private float sampleTime;
        private float lowTime;
        private bool reduced;

        public void Initialize(WebGLBridgeController events)
        {
            bridge = events;
            Application.targetFrameRate = 60;
        }

        public void Apply(string level)
        {
            reduced = level == "Low";
            QualitySettings.shadows = reduced ? ShadowQuality.Disable : ShadowQuality.HardOnly;
            QualitySettings.shadowDistance = level == "High" ? 35 : 15;
            QualitySettings.antiAliasing = level == "High" ? 4 : 0;
        }

        private void Update()
        {
            sampleTime += Time.unscaledDeltaTime;
            frames++;
            if (sampleTime < 1) return;
            var fps = frames / sampleTime;
            lowTime = fps < 20 ? lowTime + sampleTime : 0;
            if (lowTime > 5 && !reduced)
            {
                Apply("Low");
                bridge.Emit("ON_FPS_DROP_DETECTED", new FpsDropEvent
                {
                    fps = fps,
                    duration_ms = Mathf.RoundToInt(lowTime * 1000),
                    applied_quality = "Low",
                });
            }
            frames = 0;
            sampleTime = 0;
        }
    }
}
