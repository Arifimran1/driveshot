using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DriveShot
{
    // A window that shows one of DriveShot's own pages.
    sealed class PageWindow : Form
    {
        public const string Host = "driveshot.example"; // never leaves this computer
        const string Origin = "https://" + Host + "/";
        static readonly Regex Outside = new Regex(@"^https://((drive|docs)\.google\.com|github\.com/Arifimran1/driveshot)/");
        static Task<CoreWebView2Environment> engine;

        readonly App app;
        readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(0xF5, 0xF6, 0xF8) };
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        bool mayClose;

        public Func<bool> HideInsteadOfClose;
        public bool HiddenFromVideo;
        public string Picture; // a captured area, handed to the editor once

        public PageWindow(App app, string page, int width, int height)
        {
            this.app = app;
            Text = "DriveShot";
            Icon = App.Icon;
            BackColor = view.DefaultBackgroundColor;
            AutoScaleMode = AutoScaleMode.None;
            float scale;
            using (var g = Graphics.FromHwnd(IntPtr.Zero)) scale = g.DpiX / 96;
            var room = Screen.FromPoint(Cursor.Position).WorkingArea;
            ClientSize = new Size(Math.Min((int)(width * scale), room.Width - 40), Math.Min((int)(height * scale), room.Height - 60));
            StartPosition = FormStartPosition.CenterScreen;
            Controls.Add(view);
            Load += async (s, e) =>
            {
                if (HiddenFromVideo && Native.CanHide) Native.HideFromVideo(Handle);
                try { await Start(page); }
                catch (Exception error)
                {
                    MessageBox.Show(this, "DriveShot could not open this window: " + error.Message, "DriveShot", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    mayClose = true;
                    Close();
                }
            };
        }

        static Task<CoreWebView2Environment> Engine()
        {
            if (engine != null && !engine.IsFaulted) return engine;
            // The pages are all local, and their content policy lets them reach only
            // Google Drive. Web security is off so that Google's replies can be read.
            // Recording must not slow down while the window is minimized.
            var options = new CoreWebView2EnvironmentOptions("--disable-web-security --disable-background-timer-throttling "
                + "--disable-renderer-backgrounding --disable-backgrounding-occluded-windows "
                + Environment.GetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")); // Microsoft's own setting for tests
            return engine = CoreWebView2Environment.CreateAsync(null, Path.Combine(App.Data, "WebView"), options);
        }

        async Task Start(string page)
        {
            await view.EnsureCoreWebView2Async(await Engine());
            var core = view.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping(Host, Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.DenyCors);
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            await core.AddScriptToExecuteOnDocumentCreatedAsync($"window.driveShotGoogle = {(app.GoogleReady ? "true" : "false")};");

            core.NavigationStarting += (s, e) => e.Cancel = !e.Uri.StartsWith(Origin);
            core.NewWindowRequested += (s, e) =>
            {
                e.Handled = true;
                if (Outside.IsMatch(e.Uri)) Process.Start(e.Uri);
            };
            core.PermissionRequested += (s, e) =>
            {
                bool wanted = e.PermissionKind == CoreWebView2PermissionKind.Microphone || e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead;
                e.State = wanted && e.Uri.StartsWith(Origin) ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
            };
            core.DocumentTitleChanged += (s, e) => Text = core.DocumentTitle;
            core.WebMessageReceived += Receive;
            core.DownloadStarting += Download;
            core.ProcessFailed += (s, e) =>
            {
                // After a crash the page starts again and offers the unsaved video.
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) BeginInvoke(new Action(() => core.Reload()));
            };
            core.Navigate(Origin + page);
        }

        // ---------- messages ----------

        async void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!e.Source.StartsWith(Origin)) return;
            var message = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
            object id = message["id"], result = null;
            string error = null;
            try
            {
                var args = ((System.Collections.IEnumerable)message["args"]).Cast<object>().ToArray();
                result = await app.Answer(this, (string)message["name"], args);
            }
            catch (Exception problem) { error = problem.Message; }
            Post(new { id, result, error });
        }

        public void Send(string name, object data) => Post(new { name, data });

        void Post(object message)
        {
            if (!IsDisposed && view.CoreWebView2 != null) view.CoreWebView2.PostWebMessageAsJson(json.Serialize(message));
        }

        public string TakePicture()
        {
            var picture = Picture;
            Picture = null;
            return picture;
        }

        // ---------- saving to the computer ----------

        void Download(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            e.Handled = true;
            string folder = Native.Downloads(), name = Path.GetFileNameWithoutExtension(e.ResultFilePath), ext = Path.GetExtension(e.ResultFilePath);
            // The browser may already have made the name unique, for example "name (1)".
            string target = Path.Combine(folder, name + ext);
            for (int n = 1; File.Exists(target); n++) target = Path.Combine(folder, $"{name} ({n}){ext}");
            e.ResultFilePath = target;
            var work = e.DownloadOperation;
            work.StateChanged += (s, x) =>
            {
                if (work.State == CoreWebView2DownloadState.Completed) Process.Start("explorer.exe", $"/select,\"{target}\"");
                if (work.State == CoreWebView2DownloadState.Interrupted)
                    MessageBox.Show(this, "The file could not be saved. Check the free space on your disk.", "DriveShot", MessageBoxButtons.OK, MessageBoxIcon.Error);
            };
        }

        // ---------- opening and closing ----------

        public void Front()
        {
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            Native.SetForegroundWindow(Handle);
        }

        public async Task<bool> TryClose()
        {
            if (view.CoreWebView2 != null)
            {
                var asked = view.CoreWebView2.ExecuteScriptAsync("typeof unsaved !== 'undefined' && unsaved");
                bool unsaved = await Task.WhenAny(asked, Task.Delay(3000)) == asked && asked.Result == "true";
                if (unsaved)
                {
                    Front();
                    var answer = MessageBox.Show(this, "This is not saved yet.\n\nClose it without saving?", "DriveShot",
                        MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
                    if (answer != DialogResult.Yes) return false;
                }
            }
            mayClose = true;
            Close();
            return true;
        }

        protected override async void OnFormClosing(FormClosingEventArgs e)
        {
            base.OnFormClosing(e);
            if (mayClose || e.CloseReason == CloseReason.WindowsShutDown) return;
            e.Cancel = true;
            if (HideInsteadOfClose != null && HideInsteadOfClose()) { Hide(); return; }
            await TryClose();
        }
    }

    static class Native
    {
        // Windows 10 version 2004 and later can leave our own windows out of recordings.
        public static readonly bool CanHide = Environment.OSVersion.Version.Build >= 19041;
        public static void HideFromVideo(IntPtr window) => SetWindowDisplayAffinity(window, 0x11);

        public static string Downloads()
        {
            var id = new Guid("374DE290-123F-4565-9164-39C4925E467B");
            return SHGetKnownFolderPath(ref id, 0, IntPtr.Zero, out string path) == 0
                ? path : Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        }

        // The browser engine adds its own "is sharing your screen" bar, which would be
        // in the video. DriveShot shows its own bar, so that one is not needed.
        public static void HideSharingBar()
        {
            EnumWindows((window, x) =>
            {
                if (!IsWindowVisible(window)) return true;
                var title = new StringBuilder(300);
                GetWindowText(window, title, title.Capacity);
                if (!title.ToString().Contains(PageWindow.Host)) return true;
                GetWindowThreadProcessId(window, out int id);
                try
                {
                    using (var program = Process.GetProcessById(id))
                        if (program.ProcessName == "msedgewebview2" && (GetWindowLong(window, -20) & 8) != 0) ShowWindow(window, 0);
                }
                catch (ArgumentException) { /* it has just closed */ }
                return true;
            }, IntPtr.Zero);
        }

        delegate bool EachWindow(IntPtr window, IntPtr x);
        [DllImport("user32.dll")] static extern bool EnumWindows(EachWindow each, IntPtr x);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
        [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr window, out int process);
        [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
        [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr window, uint affinity);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHGetKnownFolderPath(ref Guid id, uint flags, IntPtr token, out string path);
    }
}
