using System;
using System.IO;
using System.Linq;

namespace DevTrace.Editor
{
    internal static class LocalChecks
    {
        private static void Main()
        {
            CheckScriptObservations();
            string target = "DevTrace/test/" + Guid.NewGuid();
            string secret = Guid.NewGuid().ToString("N");
            string file = Path.GetTempFileName();
            try {
                File.WriteAllText(file, "first");
                string original = Watcher.FileDigest(file);
                File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddMinutes(-1));
                if (Watcher.FileDigest(file) != original) throw new Exception("Timestamp changed digest");
                File.WriteAllText(file, "second");
                if (Watcher.FileDigest(file) == original) throw new Exception("Edit missed");
                Console.WriteLine("PASS content digest");
                Vault.Save(target, secret);
                if (Vault.Read(target) != secret) throw new Exception("Credential round trip failed");
                if (!Vault.CredDeleteW(target, 1, 0) || Vault.Read(target) != null)
                    throw new Exception("Credential cleanup failed");
                Console.WriteLine("PASS Windows Credential Manager");
            } finally {
                Vault.CredDeleteW(target, 1, 0);
                File.Delete(file);
            }
        }

        private static void CheckScriptObservations()
        {
            string guid = Guid.NewGuid().ToString("N");
            string a = Convert.ToBase64String(new byte[32]);
            string b = Convert.ToBase64String(Enumerable.Repeat((byte)1, 32).ToArray());
            var first = ScriptObservation.Observe(guid, a, null, null, true, out bool changed, out _);
            var second = ScriptObservation.Observe(guid, b, first, null, false, out changed, out bool revisited);
            Check(changed && !revisited && second.assetRef == first.assetRef, "Initial change retains asset ID");
            var third = ScriptObservation.Observe(guid, a, second, null, false, out changed, out revisited);
            Check(changed && revisited, "A-B-A observed");
            var fourth = ScriptObservation.Observe(guid, b, third, null, false, out changed, out revisited);
            Check(changed && revisited && fourth.assetRef == first.assetRef, "Overlapping B-A-B observed");
            var unchanged = ScriptObservation.Observe(guid, b, fourth, null, false, out changed, out revisited);
            Check(unchanged == fourth && !changed && !revisited, "Reimport does not emit");
            var copy = ScriptObservation.Observe(Guid.NewGuid().ToString("N"), b, null, null, false, out _, out _);
            Check(copy.assetRef != first.assetRef, "Copy receives independent identity");
            var reset = ScriptObservation.Observe(guid, b, null, b, false, out changed, out revisited);
            Check(reset.assetRef != first.assetRef && !changed && !revisited, "Reset and legacy baseline");
            var damaged = ScriptObservation.Observe(guid, b,
                new ScriptObservation { guid = guid, assetRef = first.assetRef, latest = "invalid" },
                null, false, out _, out revisited);
            Check(damaged.assetRef != first.assetRef && !revisited, "Damaged mapping is replaced");
            var resumed = ScriptObservation.Observe(guid, b, fourth, null, true, out _, out _);
            Check(resumed.assetRef == first.assetRef && resumed.previous == null, "Restarted capture clears prior state");

            var state = new Collector.State();
            const string timestamp = "2026-12-07T00:00:00Z";
            var pair = EventBatch.ScriptEvents(fourth.assetRef, true, timestamp);
            try {
                state.RecordScript(-1, fourth, pair, () => throw new IOException("fixture save failure"));
                throw new Exception("Failed queue save unexpectedly succeeded");
            } catch (IOException) {
                Check(state.queue.Count == 0 && state.scripts.Count == 0, "Failed save restores mapping and both events");
            }
            for (int i = 0; i < 49; i++) state.queue.Add(EventBatch.NewEvent("play.entered", timestamp));
            int writes = 0;
            state.RecordScript(-1, fourth, pair, () => {
                Check(state.queue.Skip(49).SequenceEqual(pair) && state.scripts.Single() == fourth, "One snapshot contains both events");
                writes++;
            });
            Check(writes == 1 && EventBatch.TakeBatch(state.queue).Length == 49, "Batch boundary does not split pair");
            state.queue.RemoveRange(0, 49);
            var sent = EventBatch.TakeBatch(state.queue);
            var retry = EventBatch.TakeBatch(state.queue);
            Check(sent.SequenceEqual(pair) && retry.SequenceEqual(sent) && sent[0].event_id != sent[1].event_id,
                "Retry preserves both distinct event IDs and payloads");
            Console.WriteLine("PASS script identity, state observation and queue pair");
        }

        private static void Check(bool condition, string message)
        {
            if (!condition) throw new Exception(message);
        }
    }
}
