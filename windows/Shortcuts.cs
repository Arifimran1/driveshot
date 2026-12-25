using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace DriveShot
{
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
