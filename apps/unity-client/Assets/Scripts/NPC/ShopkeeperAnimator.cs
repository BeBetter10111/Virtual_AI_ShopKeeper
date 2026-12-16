using System.Collections.Generic;
using UnityEngine;

namespace Shopkeeper
{
    public class ShopkeeperAnimator : MonoBehaviour
    {
        private readonly Dictionary<Color, Material> materials = new();
        private readonly Color jacket = new(0.15f, 0.48f, 0.4f);
        private readonly Color skin = new(0.76f, 0.49f, 0.32f);
        private readonly Color hair = new(0.14f, 0.11f, 0.07f);
        private Transform leftArm;
        private Transform rightArm;
        private Transform head;
        private string gesture = "IDLE";
        private float gestureStarted;

        public void Initialize(VisemeLipSync lipSync)
        {
            Shape("Jacket", transform, PrimitiveType.Capsule, new Vector3(0, 1.15f, 0), new Vector3(0.57f, 0.42f, 0.34f), jacket);
            Shape("Left leg", transform, PrimitiveType.Capsule, new Vector3(-0.16f, 0.47f, 0), new Vector3(0.22f, 0.36f, 0.24f), hair);
            Shape("Right leg", transform, PrimitiveType.Capsule, new Vector3(0.16f, 0.47f, 0), new Vector3(0.22f, 0.36f, 0.24f), hair);
            leftArm = Arm(-0.36f);
            rightArm = Arm(0.36f);
            head = Pivot("Head", transform, new Vector3(0, 1.69f, 0));
            Shape("Face", head, PrimitiveType.Sphere, Vector3.zero, new Vector3(0.39f, 0.46f, 0.38f), skin);
            Shape("Hair", head, PrimitiveType.Sphere, new Vector3(0, 0.148f, -0.016f), new Vector3(0.4f, 0.22f, 0.39f), hair);
            Shape("Left eye", head, PrimitiveType.Sphere, new Vector3(-0.078f, 0.045f, 0.17f), Vector3.one * 0.031f, hair);
            Shape("Right eye", head, PrimitiveType.Sphere, new Vector3(0.078f, 0.045f, 0.17f), Vector3.one * 0.031f, hair);
            lipSync.Initialize(Pivot("Mouth", head, new Vector3(0, -0.065f, 0.184f)), materials[hair]);
        }

        public void Play(string animation)
        {
            gesture = animation ?? "IDLE";
            gestureStarted = Time.time;
        }

        private void Update()
        {
            if (!head) return;
            var elapsed = Time.time - gestureStarted;
            if (elapsed > 2.8f) gesture = "IDLE";
            var sway = Mathf.Sin(elapsed * 7);
            var left = 10f;
            var right = -10f;
            var tilt = 0f;
            var nod = 0f;
            switch (gesture)
            {
                case "WAVE": right = -125 + sway * 25; break;
                case "NOD": nod = sway * 12; break;
                case "POINT_LEFT": left = 88; break;
                case "POINT_RIGHT": right = -88; break;
                case "GESTURE_GUIDE": right = -68 + sway * 10; break;
                case "SHRUG": left = 38; right = -38; tilt = 10; break;
                case "THINKING": tilt = -12; right = -48; break;
            }
            var blend = Mathf.Clamp01(Time.deltaTime * 9);
            leftArm.localRotation = Quaternion.Slerp(leftArm.localRotation, Quaternion.Euler(0, 0, -left), blend);
            rightArm.localRotation = Quaternion.Slerp(rightArm.localRotation, Quaternion.Euler(0, 0, -right), blend);
            head.localRotation = Quaternion.Slerp(head.localRotation, Quaternion.Euler(nod, 0, tilt), blend);
        }

        private Transform Arm(float x)
        {
            var pivot = Pivot("Shoulder", transform, new Vector3(x, 1.43f, 0));
            Shape("Sleeve", pivot, PrimitiveType.Capsule, new Vector3(0, -0.22f, 0), new Vector3(0.18f, 0.29f, 0.18f), jacket);
            Shape("Hand", pivot, PrimitiveType.Sphere, new Vector3(0, -0.53f, 0), new Vector3(0.135f, 0.16f, 0.12f), skin);
            return pivot;
        }

        private static Transform Pivot(string name, Transform parent, Vector3 position)
        {
            var pivot = new GameObject(name).transform;
            pivot.SetParent(parent, false);
            pivot.localPosition = position;
            return pivot;
        }

        private void Shape(string name, Transform parent, PrimitiveType type, Vector3 position, Vector3 scale, Color color)
        {
            var shape = GameObject.CreatePrimitive(type);
            shape.name = name;
            shape.layer = 2;
            shape.transform.SetParent(parent, false);
            shape.transform.localPosition = position;
            shape.transform.localScale = scale;
            Destroy(shape.GetComponent<Collider>());
            var renderer = shape.GetComponent<Renderer>();
            if (!materials.TryGetValue(color, out var material))
            {
                material = new Material(renderer.sharedMaterial) { color = color };
                materials[color] = material;
            }
            renderer.sharedMaterial = material;
        }

        private void OnDestroy()
        {
            foreach (var material in materials.Values) Destroy(material);
        }
    }
}
