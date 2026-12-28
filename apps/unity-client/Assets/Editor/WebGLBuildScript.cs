using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Shopkeeper.Editor
{
    public static class WebGLBuildScript
    {
        [Serializable]
        private class Manifest
        {
            public string loaderUrl;
            public string dataUrl;
            public string frameworkUrl;
            public string codeUrl;
        }

        [MenuItem("Shopkeeper/Build WebGL")]
        public static void Build()
        {
            var output = Path.GetFullPath(Path.Combine(Application.dataPath, "../../web/public/webgl-build"));
            Directory.CreateDirectory(output);
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Brotli;
            PlayerSettings.WebGL.decompressionFallback = false;
            PlayerSettings.WebGL.initialMemorySize = 64;
            PlayerSettings.productName = "Virtual AI Shopkeeper";

            var result = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { "Assets/Scenes/StoreMain.unity" },
                locationPathName = output,
                target = BuildTarget.WebGL,
                options = BuildOptions.StrictMode,
            });
            if (result.summary.result != BuildResult.Succeeded)
                throw new BuildFailedException($"WebGL build failed: {result.summary.result}");

            string Find(string pattern)
            {
                var file = Directory.GetFiles(Path.Combine(output, "Build"), pattern).Single();
                return "Build/" + Path.GetFileName(file);
            }

            var manifest = new Manifest
            {
                loaderUrl = Find("*.loader.js"),
                dataUrl = Find("*.data.br"),
                frameworkUrl = Find("*.framework.js.br"),
                codeUrl = Find("*.wasm.br"),
            };
            File.WriteAllText(Path.Combine(output, "build.json"), JsonUtility.ToJson(manifest, true));
        }
    }
}
