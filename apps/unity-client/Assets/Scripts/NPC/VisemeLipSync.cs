using System;
using System.Collections.Generic;
using UnityEngine;

namespace Shopkeeper
{
    public class VisemeLipSync : MonoBehaviour
    {
        private static readonly string[] Visemes =
            { "sil", "PP", "FF", "TH", "DD", "kk", "CH", "SS", "nn", "RR", "aa", "E", "ih", "oh", "ou" };
        private static readonly float[] Widths = { 1f, .95f, 1f, .85f, .95f, 1.05f, .7f, 1.22f, .95f, .85f, 1.18f, 1.28f, 1.12f, .79f, .58f };
        private static readonly float[] Heights = { 1f, 1f, 1.5f, 2.9f, 2.5f, 3.4f, 3f, 1.6f, 2f, 2.2f, 4.5f, 3.2f, 2.4f, 4.4f, 3f };
        private readonly Queue<string> stopped = new();
        private Mesh mesh;
        private SkinnedMeshRenderer mouth;
        private string response;
        private VisemeFrame[] frames = Array.Empty<VisemeFrame>();
        private int sequence = -1;
        private int frameIndex;
        private float startsAt;

        public void Initialize(Transform root, Material material)
        {
            mesh = new Mesh { name = "Shopkeeper visemes" };
            var vertices = new Vector3[13];
            var triangle = new int[36];
            for (var index = 0; index < 12; index++)
            {
                var angle = index * Mathf.PI / 6;
                vertices[index + 1] = new Vector3(Mathf.Cos(angle) * .065f, Mathf.Sin(angle) * .006f, 0);
                triangle[index * 3] = 0;
                triangle[index * 3 + 1] = (index + 1) % 12 + 1;
                triangle[index * 3 + 2] = index + 1;
            }
            mesh.vertices = vertices;
            mesh.triangles = triangle;
            mesh.RecalculateNormals();
            for (var shape = 0; shape < Visemes.Length; shape++)
            {
                var delta = new Vector3[vertices.Length];
                for (var index = 1; index < vertices.Length; index++)
                {
                    var vertex = vertices[index];
                    delta[index] = new Vector3(vertex.x * (Widths[shape] - 1), vertex.y * (Heights[shape] - 1), 0);
                }
                mesh.AddBlendShapeFrame(Visemes[shape], 100, delta, null, null);
            }
            mouth = root.gameObject.AddComponent<SkinnedMeshRenderer>();
            mouth.sharedMesh = mesh;
            mouth.localBounds = new Bounds(Vector3.zero, new Vector3(.25f, .15f, .02f));
            mouth.sharedMaterial = material;
        }

        public void Feed(BridgePayload payload)
        {
            if (string.IsNullOrEmpty(payload.response_id) || stopped.Contains(payload.response_id)) return;
            if (response == payload.response_id && payload.chunk_seq <= sequence) return;
            response = payload.response_id;
            sequence = payload.chunk_seq;
            frames = payload.visemes ?? Array.Empty<VisemeFrame>();
            frameIndex = 0;
            startsAt = Time.unscaledTime + Mathf.Max(0, payload.playback_latency_ms) / 1000;
        }

        public bool Stop(string id)
        {
            if (string.IsNullOrEmpty(id)) return false;
            if (!stopped.Contains(id)) stopped.Enqueue(id);
            if (stopped.Count > 64) stopped.Dequeue();
            if (response != null && response != id) return false;
            response = null;
            frames = Array.Empty<VisemeFrame>();
            return true;
        }

        private void Update()
        {
            if (!mouth) return;
            var target = 0;
            var time = (Time.unscaledTime - startsAt) * 1000;
            if (frames.Length > 0 && time >= frames[0].time_ms)
            {
                while (frameIndex + 1 < frames.Length && frames[frameIndex + 1].time_ms <= time) frameIndex++;
                if (frameIndex + 1 < frames.Length || time - frames[frameIndex].time_ms < 140)
                    target = Mathf.Max(0, Array.IndexOf(Visemes, frames[frameIndex].viseme));
            }
            for (var index = 1; index < Visemes.Length; index++)
                mouth.SetBlendShapeWeight(index, Mathf.MoveTowards(mouth.GetBlendShapeWeight(index),
                    index == target ? 100 : 0, Time.unscaledDeltaTime * 2800));
        }

        private void OnDestroy()
        {
            if (mesh) Destroy(mesh);
        }
    }
}
