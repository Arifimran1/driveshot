using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace DriveShot
{
    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            using (var one = new Mutex(true, "DriveShot.OneCopy", out bool first))
            using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, "DriveShot.Show"))
            {
                if (!first) { show.Set(); return; }
                ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                if (!Engine.Ready()) return;
                Application.Run(new App(show, args.Contains("--hidden")));
                GC.KeepAlive(one);
            }
        }
    }

    // Microsoft's browser engine. Windows 11 and nearly every Windows 10 have it.
    static class Engine
    {
        const string Installer = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

        static bool Installed()
        {
            try { return !string.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString()); }
            catch (WebView2RuntimeNotFoundException) { return false; }
        }

        public static bool Ready()
        {
            if (Installed()) return true;
            var answer = MessageBox.Show(
                "DriveShot needs Microsoft WebView2, a free part of Windows that is missing on this computer.\n\nDownload and install it from Microsoft now?",
                "DriveShot", MessageBoxButtons.OKCancel, MessageBoxIcon.Information);
            if (answer != DialogResult.OK) return false;
            try
            {
                string file = Path.Combine(Path.GetTempPath(), "MicrosoftEdgeWebview2Setup.exe");
                using (var web = new WebClient()) web.DownloadFile(Installer, file);
                using (var setup = Process.Start(file, "/install")) setup.WaitForExit();
            }
            catch (Exception e)
            {
                MessageBox.Show("WebView2 could not be installed: " + e.Message, "DriveShot", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return false;
            }
            return Installed();
        }
    }

    // The part that stays next to the clock and owns the windows and shortcuts.
    sealed class App : ApplicationContext
    {
        public static readonly string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DriveShot");
        public static readonly Icon Icon = LoadIcon();
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

        readonly System.Windows.Forms.Timer tidy = new System.Windows.Forms.Timer { Interval = 300 };
        readonly NotifyIcon tray = new NotifyIcon();
        readonly Shortcuts shortcuts = new Shortcuts();
        readonly Google google = new Google();
        readonly string settingsFile = Path.Combine(Data, "settings.json");
        readonly Dictionary<string, bool> settings = new Dictionary<string, bool> { ["prtsc"] = true, ["altv"] = true, ["startup"] = false, ["told"] = false };
        List<string> busy = new List<string>();
        PageWindow home, recorder;
        ControlBar bar;
        bool capturing, quitting, recording;

        public App(EventWaitHandle show, bool hidden)
        {
            Directory.CreateDirectory(Data);
            try
            {
                var saved = new JavaScriptSerializer().Deserialize<Dictionary<string, bool>>(File.ReadAllText(settingsFile));
                foreach (var item in saved) if (settings.ContainsKey(item.Key)) settings[item.Key] = item.Value;
            }
            catch { /* first start */ }

            tray.Icon = Icon;
            tray.Text = "DriveShot";
            tray.ContextMenu = new ContextMenu(new[]
            {
                new MenuItem("Record video", (s, e) => OpenRecorder()),
                new MenuItem("Capture an area", (s, e) => CaptureArea(false)),
                new MenuItem("Open DriveShot", (s, e) => OpenHome()),
                new MenuItem("-"),
                new MenuItem("Quit", (s, e) => Quit())
            });
            tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) { if (recording) OpenRecorder(); else OpenHome(); } };
            tray.Visible = true;

            tidy.Tick += (s, e) => Native.HideSharingBar();
            shortcuts.Capture += () => CaptureArea(false);
            shortcuts.Record += OpenRecorder;
            SetShortcuts();

            // Starting DriveShot a second time brings up the first copy.
            var ui = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
            ThreadPool.RegisterWaitForSingleObject(show, (s, late) => ui.Post(x => OpenHome(), null), null, -1, false);
            if (!hidden) OpenHome();
        }

        static Icon LoadIcon()
        {
            using (var stream = typeof(App).Assembly.GetManifestResourceStream("app.ico")) return new Icon(stream, SystemInformation.SmallIconSize);
        }

        // ---------- windows ----------

        void OpenHome()
        {
            if (home != null) { home.Front(); return; }
            home = new PageWindow(this, "home.html", 480, 540) { FormBorderStyle = FormBorderStyle.FixedSingle, MaximizeBox = false };
            home.HideInsteadOfClose = () =>
            {
                if (quitting) return false;
                if (!settings["told"])
                {
                    settings["told"] = true;
                    SaveSettings();
                    tray.ShowBalloonTip(6000, "DriveShot is still running", "The shortcuts keep working. Right-click this icon to quit.", ToolTipIcon.None);
                }
                return true;
            };
            home.FormClosed += (s, e) => home = null;
            home.Show();
        }

        void OpenRecorder()
        {
            if (recorder != null) { recorder.Front(); return; }
            recorder = new PageWindow(this, "recorder.html", 1160, 840) { HiddenFromVideo = true };
            recorder.FormClosed += (s, e) => { recorder = null; tidy.Stop(); SetRecording(false); };
            tidy.Start();
            recorder.Show();
        }

        // While recording, the window makes way for a small bar with the controls.
        void SetRecording(bool on)
        {
            if (on == recording) return;
            recording = on;
            tray.Text = on ? "DriveShot is recording" : "DriveShot";
            if (!on)
            {
                bar?.Close();
                bar = null;
                recorder?.Front();
                return;
            }
            recorder.WindowState = FormWindowState.Minimized;
            if (!Native.CanHide) return; // on older Windows the bar would show up in the video
            bar = new ControlBar(name => recorder?.Send("control", name));
            bar.Show();
        }

        async void CaptureArea(bool fromHome)
        {
            if (capturing) return;
            capturing = true;
            try
            {
                if (fromHome)
                {
                    home?.Hide();
                    await Task.Delay(300); // let the window disappear first
                }
                using (var area = new AreaCapture())
                {
                    if (area.ShowDialog() != DialogResult.OK) return;
                    new PageWindow(this, "shot.html", 1160, 840) { Picture = area.Picture }.Show();
                }
            }
            catch (Exception e)
            {
                MessageBox.Show("Could not capture the screen: " + e.Message, "DriveShot", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally { capturing = false; }
        }

        async void Quit()
        {
            quitting = true;
            foreach (var window in Application.OpenForms.OfType<PageWindow>().ToList())
            {
                if (!await window.TryClose()) { quitting = false; return; }
            }
            tray.Visible = false;
            shortcuts.Dispose();
            ExitThread();
        }

        // ---------- settings ----------

        void SaveSettings() => File.WriteAllText(settingsFile, new JavaScriptSerializer().Serialize(settings));

        void SetShortcuts() => busy = shortcuts.Set(settings["prtsc"], settings["altv"]);

        object Settings(Dictionary<string, object> change)
        {
            if (change != null)
            {
                foreach (var key in new[] { "prtsc", "altv", "startup" })
                    if (change.TryGetValue(key, out object value) && value is bool on) settings[key] = on;
                if (change.ContainsKey("takePrtsc")) { settings["prtsc"] = true; SnippingTool.TakeKey(); }
                if (!settings["prtsc"]) SnippingTool.GiveBack();
                SaveSettings();
                SetShortcuts();
                using (var run = Registry.CurrentUser.CreateSubKey(RunKey))
                {
                    if (settings["startup"]) run.SetValue("DriveShot", $"\"{Application.ExecutablePath}\" --hidden");
                    else run.DeleteValue("DriveShot", false);
                }
            }
            return new
            {
                prtsc = settings["prtsc"], altv = settings["altv"], startup = settings["startup"], busy,
                snipping = settings["prtsc"] && SnippingTool.HasKey,
                version = typeof(App).Assembly.GetName().Version.ToString(3)
            };
        }

        // ---------- messages from the pages ----------

        public bool GoogleReady => google.Ready;

        public async Task<object> Answer(PageWindow from, string name, object[] args)
        {
            object first = args.FirstOrDefault();
            switch (name)
            {
                case "google-token": return await google.GetToken(first is bool ask && ask);
                case "google-drop": google.DropAccess(first as string); return null;
                case "google-forget": google.Forget(); return null;
                case "badge": if (from == recorder) SetRecording(first as string == "REC"); return null;
                case "bar-state": bar?.Set(first as Dictionary<string, object>); return null;
                case "settings": return Settings(first as Dictionary<string, object>);
                case "take-shot": return from.TakePicture();
                case "open":
                    if (first as string == "record") OpenRecorder();
                    if (first as string == "area") CaptureArea(true);
                    if (first as string == "window") new PageWindow(this, "editor.html?mode=screen", 1160, 840).Show();
                    return null;
                default: throw new InvalidOperationException("Unknown call");
            }
        }
    }
}
