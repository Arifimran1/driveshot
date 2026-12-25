using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

namespace DriveShot
{
    // The small bar shown while recording. It is left out of the video.
    sealed class ControlBar : Form
    {
        readonly Label dot = new Label { Text = "\u25CF", ForeColor = Color.FromArgb(255, 84, 73), AutoSize = true, Font = new Font("Segoe UI", 12) };
        readonly Label time = new Label { Text = "00:00", ForeColor = Color.White, AutoSize = true, Font = new Font("Segoe UI", 13, FontStyle.Bold) };
        readonly Button pause = Make("Pause"), mute = Make("Mute"), stop = Make("Stop");
        readonly Panel level = new Panel { BackColor = Color.FromArgb(74, 200, 110) };
        readonly Panel meter = new Panel { BackColor = Color.FromArgb(70, 72, 76) };
        Point grip;

        public ControlBar(Action<string> press)
        {
            Text = "DriveShot recording";
            Icon = App.Icon;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(32, 33, 36);
            TopMost = true;
            ShowInTaskbar = false;
            AutoScaleMode = AutoScaleMode.None;

            stop.BackColor = Color.FromArgb(217, 48, 37);
            stop.ForeColor = Color.White;
            mute.Visible = false;
            pause.Click += (s, e) => press("pause");
            mute.Click += (s, e) => press("mute");
            stop.Click += (s, e) => press("stop");

            int unit = time.PreferredHeight;
            meter.Size = new Size(unit * 2, unit / 3);
            level.Size = new Size(0, unit / 3);
            meter.Controls.Add(level);
            var row = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Padding = new Padding(unit / 3), Location = Point.Empty };
            foreach (var item in new Control[] { dot, time, meter, pause, mute, stop })
            {
                item.Anchor = AnchorStyles.None;
                item.Margin = new Padding(unit / 6);
                row.Controls.Add(item);
            }
            foreach (var item in new Control[] { row, dot, time, meter })
            {
                item.MouseDown += (s, e) => grip = Cursor.Position - (Size)Location;
                item.MouseMove += (s, e) => { if (e.Button == MouseButtons.Left) Location = Cursor.Position - (Size)grip; };
            }
            Controls.Add(row);
            row.SizeChanged += (s, e) => Place(row.Size);
            Place(row.PreferredSize);
        }

        static Button Make(string text)
        {
            var button = new Button
            {
                Text = text, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, FlatStyle = FlatStyle.Flat,
                BackColor = Color.White, ForeColor = Color.FromArgb(28, 30, 33), Font = new Font("Segoe UI", 10), Padding = new Padding(6, 2, 6, 2), TabStop = false
            };
            button.FlatAppearance.BorderSize = 0;
            return button;
        }

        // Keeps the bar centered where it is, or at the bottom of the screen at first.
        void Place(Size size)
        {
            var area = Screen.PrimaryScreen.WorkingArea;
            int middle = ClientSize == size || !IsHandleCreated ? area.X + area.Width / 2 : Left + Width / 2;
            int top = IsHandleCreated ? Top : area.Bottom - size.Height - 12;
            ClientSize = size;
            Location = new Point(middle - size.Width / 2, top);
        }

        public void Set(Dictionary<string, object> state)
        {
            if (state == null) return;
            time.Text = state["time"] as string;
            pause.Text = state["pause"] as string;
            string muteText = state["mute"] as string ?? "";
            mute.Visible = muteText != "";
            mute.Text = muteText.Replace(" my mic", "");
            dot.ForeColor = pause.Text == "Resume" ? Color.Gray : Color.FromArgb(255, 84, 73);
            level.Width = (int)(meter.Width * Math.Min(1, Convert.ToDouble(state["level"])));
        }

        protected override bool ShowWithoutActivation => true;

        protected override CreateParams CreateParams
        {
            get
            {
                var p = base.CreateParams;
                p.ExStyle |= 0x08000000 | 0x80; // never takes the focus, not in Alt+Tab
                return p;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Native.HideFromVideo(Handle);
        }
    }
}
