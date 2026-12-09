using System;

namespace DevTrace.Editor
{
    [Serializable]
    internal sealed class ScriptObservation
    {
        public string guid, assetRef, latest, previous;

        internal static ScriptObservation Observe(string guid, string digest, ScriptObservation saved,
            string legacyDigest, bool baseline, out bool changed, out bool revisited)
        {
            bool valid = saved != null && Guid.TryParseExact(saved.assetRef, "D", out var reference)
                && reference != Guid.Empty && IsDigest(saved.latest)
                && (string.IsNullOrEmpty(saved.previous) || IsDigest(saved.previous));
            string latest = valid ? saved.latest : saved == null && IsDigest(legacyDigest) ? legacyDigest : null;
            changed = !baseline && latest != digest;
            revisited = changed && valid && saved.previous == digest;
            if (valid && !baseline && !changed) return saved;
            return new ScriptObservation {
                guid = guid,
                assetRef = valid ? saved.assetRef : Guid.NewGuid().ToString("D"),
                latest = digest,
                previous = !baseline && changed ? latest : null,
            };
        }

        private static bool IsDigest(string value) =>
            value != null && value.Length == 44 && Convert.TryFromBase64String(value, new byte[32], out int length) && length == 32;
    }
}
