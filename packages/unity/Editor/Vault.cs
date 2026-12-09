using System;
using System.Runtime.InteropServices;
using System.Text;

namespace DevTrace.Editor
{
    internal static class Vault
    {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct Credential
        {
            public uint flags, type;
            public string target, comment;
            public System.Runtime.InteropServices.ComTypes.FILETIME modified;
            public uint size;
            public IntPtr blob;
            public uint persist, attributes;
            public IntPtr attributeList;
            public string alias, user;
        }

        [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool CredWriteW(ref Credential credential, uint flags);
        [DllImport("advapi32", CharSet = CharSet.Unicode)]
        private static extern bool CredReadW(string target, uint type, uint flags, out IntPtr ptr);
        [DllImport("advapi32")]
        private static extern void CredFree(IntPtr ptr);
        [DllImport("advapi32", CharSet = CharSet.Unicode)]
        internal static extern bool CredDeleteW(string target, uint type, uint flags);

        internal static void Save(string target, string token)
        {
            var c = new Credential { type = 1, target = target, persist = 2, user = "DevTrace",
                size = (uint)Encoding.Unicode.GetByteCount(token), blob = Marshal.StringToCoTaskMemUni(token) };
            try { if (!CredWriteW(ref c, 0)) throw new InvalidOperationException("Credential Manager write failed."); }
            finally { Marshal.ZeroFreeCoTaskMemUnicode(c.blob); }
        }

        internal static string Read(string target)
        {
            if (!CredReadW(target, 1, 0, out var ptr)) return null;
            try {
                var c = Marshal.PtrToStructure<Credential>(ptr);
                return Marshal.PtrToStringUni(c.blob, (int)c.size / 2);
            } finally { CredFree(ptr); }
        }
    }
}
