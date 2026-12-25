using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Forms;

namespace DriveShot
{
    // Freezes all screens and lets the user drag over the part to capture.
    sealed class AreaCapture : Form
    {
        const string Help = "Drag to capture an area. Click once for the whole screen. Esc to cancel.";
        readonly Bitmap bright, dark;
        Point start;
        Rectangle area;
        bool dragging;

        public string Picture { get; private set; }

        public AreaCapture()
        {
            var all = SystemInformation.VirtualScreen;
            bright = new Bitmap(all.Width, all.Height, PixelFormat.Format32bppRgb);
            using (var g = Graphics.FromImage(bright)) g.CopyFromScreen(all.Location, Point.Empty, all.Size);
            dark = (Bitmap)bright.Clone();
            using (var g = Graphics.FromImage(dark))
            {
                using (var shade = new SolidBrush(Color.FromArgb(110, 0, 0, 0))) g.FillRectangle(shade, 0, 0, all.Width, all.Height);
                g.SmoothingMode = SmoothingMode.AntiAlias;
                using (var font = new Font("Segoe UI", 12))
                using (var back = new SolidBrush(Color.FromArgb(200, 0, 0, 0)))
                {
                    foreach (var screen in Screen.AllScreens)
                    {
                        var size = g.MeasureString(Help, font);
                        float x = screen.Bounds.X - all.X + (screen.Bounds.Width - size.Width) / 2, y = screen.Bounds.Y - all.Y + 24;
                        g.FillRectangle(back, x - 14, y - 8, size.Width + 28, size.Height + 16);
                        g.DrawString(Help, font, Brushes.White, x, y);
                    }
                }
            }
            Text = "Capture an area";
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            Bounds = all;
            ShowInTaskbar = false;
            TopMost = true;
            KeyPreview = true;
            DoubleBuffered = true;
            Cursor = Cursors.Cross;
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            Bounds = SystemInformation.VirtualScreen; // Windows may have resized it for one screen
            Activate();
            Native.SetForegroundWindow(Handle);
        }

        protected override void OnPaintBackground(PaintEventArgs e) { }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.DrawImage(dark, e.ClipRectangle, e.ClipRectangle, GraphicsUnit.Pixel);
            if (!dragging || area.Width < 1 || area.Height < 1) return;
            g.DrawImage(bright, area, area, GraphicsUnit.Pixel);
            g.DrawRectangle(Pens.White, area.X, area.Y, area.Width - 1, area.Height - 1);
            string label = $"{area.Width} x {area.Height}";
            var size = g.MeasureString(label, Font);
            var place = new PointF(area.Right - size.Width - 4, Math.Max(area.Bottom - size.Height - 4, area.Y));
            g.FillRectangle(Brushes.Black, new RectangleF(place, size));
            g.DrawString(label, Font, Brushes.White, place);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left) { DialogResult = DialogResult.Cancel; return; }
            start = e.Location;
            area = Rectangle.Empty;
            dragging = true;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            if (!dragging) return;
            var old = area;
            area = Rectangle.Intersect(ClientRectangle, Rectangle.FromLTRB(
                Math.Min(start.X, e.X), Math.Min(start.Y, e.Y), Math.Max(start.X, e.X), Math.Max(start.Y, e.Y)));
            var changed = old.IsEmpty ? area : Rectangle.Union(old, area);
            changed.Inflate(120, 40); // room for the size label
            Invalidate(changed);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            if (!dragging) return;
            dragging = false;
            if (area.Width < 5 || area.Height < 5)
            {
                area = Screen.FromPoint(PointToScreen(e.Location)).Bounds;
                area.Offset(-Left, -Top);
            }
            using (var part = bright.Clone(Rectangle.Intersect(area, new Rectangle(Point.Empty, bright.Size)), PixelFormat.Format24bppRgb))
            using (var memory = new MemoryStream())
            {
                part.Save(memory, ImageFormat.Png);
                Picture = "data:image/png;base64," + Convert.ToBase64String(memory.ToArray());
            }
            DialogResult = DialogResult.OK;
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Escape) DialogResult = DialogResult.Cancel;
        }

        protected override void Dispose(bool all)
        {
            if (all) { bright.Dispose(); dark.Dispose(); }
            base.Dispose(all);
        }
    }
}
