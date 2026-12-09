using System;
using UnityEditor;
using UnityEngine;

namespace DevTrace.Editor
{
    internal sealed class SettingsWindow : EditorWindow
    {
        [NonSerialized] private string address, input, error;

        [MenuItem("Tools/DevTrace")]
        private static void Open() => GetWindow<SettingsWindow>("DevTrace");
        private void OnEnable() { address = Collector.Data.url; input = ""; }
        private void OnInspectorUpdate() => Repaint();

        private void OnGUI()
        {
            var data = Collector.Data;
            using (new EditorGUI.DisabledScope(data.enabled)) {
                address = EditorGUILayout.TextField("Server URL", address);
                input = EditorGUILayout.PasswordField("Unity token", input);
                if (GUILayout.Button("Start collecting")) {
                    try { Collector.Start(address, input); input = ""; error = ""; }
                    catch (ArgumentException ex) { error = ex.Message; }
                    catch (Exception) { error = "Unable to save credentials or local queue."; }
                }
            }
            using (new EditorGUI.DisabledScope(!data.enabled))
                if (GUILayout.Button("Stop collecting")) Collector.Stop();
            if (!string.IsNullOrEmpty(error)) EditorGUILayout.HelpBox(error, MessageType.Error);
            EditorGUILayout.LabelField("Status", Collector.Status);
            EditorGUILayout.LabelField("Last acknowledgement", data.lastOk);
            EditorGUILayout.LabelField("Queued / isolated / missed", $"{data.queue.Count} / {data.quarantined} / {data.lost}");
            EditorGUILayout.LabelField("Latest local activity", data.local);
        }
    }
}
