using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace DriveShot
{
    // Windows 11 opens Snipping Tool with PrtScn, even when another program has
    // registered the key. This switches that Windows setting, and back again.
    static class SnippingTool
    {
        const string Keyboard = @"Control Panel\Keyboard", Name = "PrintScreenKeyForSnippingEnabled", Ours = @"Software\DriveShot";

        public static bool HasKey
        {
            get
            {
                if (Environment.OSVersion.Version.Build < 22000) return false;
                using (var key = Registry.CurrentUser.OpenSubKey(Keyboard)) return !(key?.GetValue(Name) is int on && on == 0);
            }
        }

        public static void TakeKey()
        {
            using (var key = Registry.CurrentUser.CreateSubKey(Keyboard)) key.SetValue(Name, 0, RegistryValueKind.DWord);
            using (var key = Registry.CurrentUser.CreateSubKey(Ours)) key.SetValue("TookPrtScn", 1, RegistryValueKind.DWord); // the uninstaller reads this
            Tell();
        }

        public static void GiveBack()
        {
            using (var ours = Registry.CurrentUser.OpenSubKey(Ours, true))
            {
                if (ours?.GetValue("TookPrtScn") == null) return;
                using (var key = Registry.CurrentUser.CreateSubKey(Keyboard)) key.SetValue(Name, 1, RegistryValueKind.DWord);
                ours.DeleteValue("TookPrtScn", false);
            }
            Tell();
        }

        static void Tell() => SendMessageTimeout((IntPtr)0xFFFF, 0x1A, IntPtr.Zero, Keyboard, 2, 1000, out _);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr SendMessageTimeout(IntPtr window, int message, IntPtr w, string l, int flags, int time, out IntPtr result);
    }

    // PrtScn and Alt+V, in every program.
    sealed class Shortcuts : NativeWindow, IDisposable
    {
        const int Message = 0x0312, Alt = 1, NoRepeat = 0x4000;
        public event Action Capture, Record;

        public Shortcuts() => CreateHandle(new CreateParams());

        // Returns the shortcuts that another program already uses.
        public List<string> Set(bool capture, bool record)
        {
            UnregisterHotKey(Handle, 1);
            UnregisterHotKey(Handle, 2);
            var busy = new List<string>();
            if (capture && !RegisterHotKey(Handle, 1, NoRepeat, (int)Keys.PrintScreen)) busy.Add("prtsc");
            if (record && !RegisterHotKey(Handle, 2, Alt | NoRepeat, (int)Keys.V)) busy.Add("altv");
            return busy;
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Message && (int)m.WParam == 1) Capture?.Invoke();
            if (m.Msg == Message && (int)m.WParam == 2) Record?.Invoke();
            base.WndProc(ref m);
        }

        public void Dispose()
        {
            Set(false, false);
            DestroyHandle();
        }

        [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr window, int id, int modifiers, int key);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window, int id);
    }
}
