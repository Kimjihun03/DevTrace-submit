using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;
using UnityEngine.Networking;

namespace DevTrace.Editor
{
    [InitializeOnLoad]
    internal static class Collector
    {
        [Serializable] internal class EventFields
        {
            public string event_id, kind, occurred_at;
        }
        [Serializable] internal class Entry : EventFields { public string asset_ref; }
        [Serializable] private class Ack { public string[] accepted, duplicates; }
        [Serializable] internal class State
        {
            public string url = "", binding = "", lastOk = "", local = "";
            public bool enabled;
            public int lost, quarantined;
            public long retryAfterUtc;
            public List<Entry> queue = new List<Entry>();
            public List<string> activity = new List<string>();
            public List<ScriptObservation> scripts = new List<ScriptObservation>();

            internal void RecordScript(int index, ScriptObservation observation, Entry[] events, Action save)
            {
                int count = queue.Count;
                int previousLost = lost;
                var previous = index < 0 ? null : scripts[index];
                if (index < 0) scripts.Add(observation);
                else scripts[index] = observation;
                if (count + events.Length <= 1000) queue.AddRange(events);
                else lost += events.Length;
                try { save(); }
                catch {
                    if (index < 0) scripts.RemoveAt(scripts.Count - 1);
                    else scripts[index] = previous;
                    queue.RemoveRange(count, queue.Count - count);
                    lost = previousLost;
                    throw;
                }
            }
        }

        internal const string Folder = "Library/DevTrace";
        private const string FileName = Folder + "/state.json";
        internal static State Data;
        internal static string Status = "Stopped";
        private static UnityWebRequest request;
        private static Entry[] pending;
        private static string token;
        private static double next;
        private static int failures;

        static Collector()
        {
            Directory.CreateDirectory(Folder);
            try {
                Data = File.Exists(FileName) ? JsonUtility.FromJson<State>(File.ReadAllText(FileName)) : new State();
                if (Data?.queue == null) throw new InvalidDataException();
            } catch {
                File.Move(FileName, FileName + "." + Guid.NewGuid() + ".bad");
                Data = new State();
                Status = "Damaged settings isolated";
            }
            Data.scripts ??= new List<ScriptObservation>();
            if (Data.binding.Length > 0 && Application.platform == RuntimePlatform.WindowsEditor)
                token = Vault.Read(Target(Data.url, Data.binding));
            if (token == null) Data.enabled = false;
            else if (Data.enabled) Status = "Waiting to send";
            EditorApplication.update += Tick;
            AssemblyReloadEvents.beforeAssemblyReload += Cancel;
            EditorApplication.quitting += Cancel;
            EditorApplication.playModeStateChanged += state => {
                if (state == PlayModeStateChange.EnteredPlayMode) Add("play.entered");
                if (state == PlayModeStateChange.EnteredEditMode) Add("play.exited");
            };
        }

        internal static string Digest(byte[] bytes)
        {
            using var sha = SHA256.Create();
            return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "");
        }

        private static string Target(string url, string binding) =>
            "DevTrace/" + Digest(Encoding.UTF8.GetBytes(Application.dataPath + "|" + url + "|" + binding));

        internal static void Save()
        {
            string tmp = FileName + ".tmp";
            File.WriteAllText(tmp, JsonUtility.ToJson(Data));
            if (File.Exists(FileName)) File.Replace(tmp, FileName, null);
            else File.Move(tmp, FileName);
        }

        internal static void Start(string address, string input)
        {
            if (!Uri.TryCreate(address.Trim(), UriKind.Absolute, out var uri) ||
                !(uri.Scheme == "https" || uri.Scheme == "http" && uri.IsLoopback) ||
                uri.UserInfo.Length + uri.Query.Length + uri.Fragment.Length > 0 || uri.AbsolutePath != "/")
                throw new ArgumentException("Enter an HTTPS origin (HTTP allowed on loopback).");
            var url = uri.GetLeftPart(UriPartial.Authority);
            if (input.Length == 0 && url == Data.url) input = token ?? "";
            if (!Regex.IsMatch(input, @"\Adt_unity_[A-Za-z0-9_-]{43}\z"))
                throw new ArgumentException("Enter a Unity connection token.");
            if (url != Data.url || input != token) {
                var binding = Guid.NewGuid().ToString("N");
                if (Application.platform == RuntimePlatform.WindowsEditor) Vault.Save(Target(url, binding), input);
                if (Data.queue.Count > 0) {
                    File.Copy(FileName, FileName + "." + Guid.NewGuid() + ".previous");
                    Data.quarantined += Data.queue.Count;
                    Data.queue.Clear();
                }
                if (Data.binding.Length > 0 && Application.platform == RuntimePlatform.WindowsEditor)
                    Vault.CredDeleteW(Target(Data.url, Data.binding), 1, 0);
                Data.url = url;
                Data.binding = binding;
                Data.lastOk = "";
                token = input;
            }
            Watcher.Baseline();
            Data.enabled = true;
            Status = "Waiting for acknowledgement";
            failures = 0;
            next = 0;
            Add("recording.started");
        }

        internal static void Stop()
        {
            Data.enabled = false;
            Cancel();
            Data.local = "recording.stopped " + DateTime.UtcNow.ToString("O");
            Status = "Stopped";
            Save();
        }

        private static void Cancel()
        {
            if (request == null) return;
            request.Abort();
            request.Dispose();
            request = null;
        }

        internal static void Add(string kind)
        {
            if (!Data.enabled) return;
            if (Data.queue.Count >= 1000) Data.lost++;
            else Data.queue.Add(EventBatch.NewEvent(kind, DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture)));
            Save();
        }

        private static string WireBatch(Entry[] events) => "{\"schema_version\":1,\"events\":["
            + string.Join(",", events.Select(entry => string.IsNullOrEmpty(entry.asset_ref)
                ? JsonUtility.ToJson(new EventFields { event_id = entry.event_id, kind = entry.kind, occurred_at = entry.occurred_at })
                : JsonUtility.ToJson(entry)))
            + "]}";

        private static void Tick()
        {
            if (!Data.enabled || token == null) return;
            if (request != null) {
                if (request.isDone) Finish();
                return;
            }
            if (Data.queue.Count == 0 || EditorApplication.timeSinceStartup < next ||
                DateTime.UtcNow.Ticks < Data.retryAfterUtc) return;
            int expired = Data.queue.RemoveAll(e => DateTime.Parse(e.occurred_at, null, DateTimeStyles.RoundtripKind) < DateTime.UtcNow.AddDays(-7));
            if (expired > 0) { Data.lost += expired; Save(); }
            if (Data.queue.Count == 0) return;
            pending = EventBatch.TakeBatch(Data.queue);
            var bytes = Encoding.UTF8.GetBytes(WireBatch(pending));
            request = new UnityWebRequest(Data.url + "/api/v1/events/batch", "POST");
            request.uploadHandler = new UploadHandlerRaw(bytes);
            request.downloadHandler = new DownloadHandlerBuffer();
            request.redirectLimit = 0;
            request.timeout = 15;
            request.SetRequestHeader("Content-Type", "application/json");
            request.SetRequestHeader("Authorization", "Bearer " + token);
            request.SendWebRequest();
        }

        private static void Finish()
        {
            var r = request;
            request = null;
            using (r) {
                long code = r.responseCode;
                double delay = 5;
                if (code == 200) {
                    Ack ack = null;
                    try { ack = JsonUtility.FromJson<Ack>(r.downloadHandler.text); } catch (ArgumentException) { }
                    var ids = new HashSet<string>((ack?.accepted ?? Array.Empty<string>()).Concat(ack?.duplicates ?? Array.Empty<string>()));
                    if (ids.SetEquals(pending.Select(e => e.event_id))) {
                        Data.queue.RemoveRange(0, pending.Length);
                        Data.lastOk = DateTime.UtcNow.ToString("O");
                        failures = 0;
                        Status = "Connected";
                    } else { Status = "Invalid acknowledgement"; delay = Backoff(); }
                } else if (code == 401 || code == 403) {
                    Data.enabled = false;
                    Status = "Authorization refused. Reconnect.";
                } else if (code == 429 || code == 0 || code >= 500) {
                    delay = Backoff();
                    if (code == 429 && int.TryParse(r.GetResponseHeader("Retry-After"), out int seconds))
                        delay = Math.Max(delay, seconds);
                    Status = "Retry pending";
                    Data.retryAfterUtc = DateTime.UtcNow.AddSeconds(delay).Ticks;
                } else {
                    File.WriteAllText(Folder + "/" + Guid.NewGuid() + ".rejected", WireBatch(pending));
                    Data.quarantined += pending.Length;
                    Data.queue.RemoveRange(0, pending.Length);
                    Status = "Rejected batch isolated";
                }
                next = EditorApplication.timeSinceStartup + delay;
                Save();
            }
        }

        private static double Backoff() => Math.Min(60, Math.Pow(2, Math.Min(++failures, 6)) + UnityEngine.Random.value);
    }

    internal static class EventBatch
    {
        internal static Collector.Entry NewEvent(string kind, string timestamp, string asset = null) =>
            new Collector.Entry { event_id = Guid.NewGuid().ToString(), kind = kind, occurred_at = timestamp, asset_ref = asset };

        internal static Collector.Entry[] ScriptEvents(string asset, bool revisited, string timestamp)
        {
            var change = NewEvent("script.changed", timestamp, asset);
            return revisited ? new[] { change, NewEvent("script.content_revisited", timestamp, asset) } : new[] { change };
        }

        internal static Collector.Entry[] TakeBatch(List<Collector.Entry> queue)
        {
            int count = Math.Min(queue.Count, 50);
            if (queue.Count > count && queue[count].kind == "script.content_revisited"
                && queue[count - 1].kind == "script.changed"
                && queue[count].asset_ref == queue[count - 1].asset_ref
                && queue[count].occurred_at == queue[count - 1].occurred_at) count--;
            return queue.Take(count).ToArray();
        }
    }
}
