using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;

namespace DevTrace.Editor
{
    internal sealed class Watcher : AssetPostprocessor
    {
        private const string Index = Collector.Folder + "/scripts";
        internal static void Baseline()
        {
            foreach (string guid in AssetDatabase.FindAssets("t:MonoScript", new[] { "Assets" }))
                Inspect(AssetDatabase.GUIDToAssetPath(guid), false);
        }

        private static void Inspect(string path, bool notify)
        {
            if (!path.StartsWith("Assets/", StringComparison.Ordinal) ||
                !path.EndsWith(".cs", StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) return;
            if (!Guid.TryParse(AssetDatabase.AssetPathToGUID(path), out var asset)) return;
            string guid = asset.ToString("N");
            var scripts = Collector.Data.scripts;
            int index = scripts.FindIndex(script => script?.guid == guid);
            var saved = index < 0 ? null : scripts[index];
            string legacyPath = Path.Combine(Index, guid);
            string legacyDigest = notify && saved == null && File.Exists(legacyPath) ? File.ReadAllText(legacyPath) : null;
            string digest = FileDigest(path);
            var observation = ScriptObservation.Observe(guid, digest, saved, legacyDigest, !notify, out bool changed, out bool revisited);
            if (observation == saved) return;
            if (!notify) {
                if (index < 0) scripts.Add(observation);
                else scripts[index] = observation;
                return;
            }
            var events = changed
                ? EventBatch.ScriptEvents(observation.assetRef, revisited, DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture))
                : Array.Empty<Collector.Entry>();
            Collector.Data.RecordScript(index, observation, events, Collector.Save);
        }

        internal static string FileDigest(string path)
        {
            using var stream = File.OpenRead(path);
            using var sha = SHA256.Create();
            return Convert.ToBase64String(sha.ComputeHash(stream));
        }

        private static void OnPostprocessAllAssets(string[] imported, string[] deleted, string[] moved, string[] from)
        {
            if (!Collector.Data.enabled) return;
            int count = 0;
            var checkedScripts = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string path in imported) {
                if (!path.StartsWith("Assets/", StringComparison.Ordinal)) continue;
                if (path.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)) {
                    if (checkedScripts.Add(path)) Inspect(path, true);
                }
                else count++;
            }
            foreach (var path in moved) if (checkedScripts.Add(path)) Inspect(path, true);
            foreach (var paths in new[] { deleted, moved })
                foreach (var path in paths) if (path.StartsWith("Assets/", StringComparison.Ordinal)) count++;
            if (count > 0) Local("asset activity " + count);
        }

        internal static void Local(string text)
        {
            if (!Collector.Data.enabled) return;
            Collector.Data.local = text + " " + DateTime.UtcNow.ToString("O");
            Collector.Data.activity.Add(Collector.Data.local);
            if (Collector.Data.activity.Count > 100) Collector.Data.activity.RemoveAt(0);
            Collector.Save();
        }
    }

    internal sealed class BuildWatcher : IPreprocessBuildWithReport, IPostprocessBuildWithReport
    {
        public int callbackOrder => 0;
        public void OnPreprocessBuild(BuildReport report) => Watcher.Local("build started; result unconfirmed");
        public void OnPostprocessBuild(BuildReport report) => Watcher.Local("build " + report.summary.result);
    }
}
