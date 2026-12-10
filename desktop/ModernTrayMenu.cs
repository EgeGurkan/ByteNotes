using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace ByteNotes;

/// <summary>
/// Windows 11 style tray context menu: rounded DWM corners, flat theme-aware colors,
/// rounded hover pill, thin inset separators and NO empty image/check margin on the left.
/// </summary>
internal static class ModernTrayMenu
{
    private const int DWMWA_BORDER_COLOR = 34;

    public static void Apply(ContextMenuStrip menu, bool dark)
    {
        menu.ShowImageMargin = false;   // no blank icon column when items have no icons
        menu.ShowCheckMargin = false;
        menu.DropShadowEnabled = false; // DWM draws the shadow for the rounded window
        menu.Padding = new Padding(2, 5, 2, 5);
        menu.Font = new Font("Segoe UI", 9.75f, FontStyle.Regular, GraphicsUnit.Point);
        menu.Renderer = new ModernMenuRenderer(dark);
        menu.Opening -= OnOpening;
        menu.Opening += OnOpening;
        StyleItems(menu);
    }

    public static void SetTheme(ContextMenuStrip menu, bool dark)
    {
        if (menu.Renderer is ModernMenuRenderer r && r.Dark == dark) return;
        menu.Renderer = new ModernMenuRenderer(dark);
        if (menu.IsHandleCreated) ApplyDwm(menu);
        menu.Invalidate();
    }

    private static void StyleItems(ToolStrip menu)
    {
        foreach (ToolStripItem item in menu.Items)
        {
            if (item is ToolStripSeparator sep)
            {
                sep.AutoSize = false;
                sep.Height = 11;
                sep.Margin = Padding.Empty;
            }
            else if (item is ToolStripControlHost)
            {
                item.Padding = Padding.Empty;
                item.Margin = new Padding(0, 2, 0, 2);
            }
            else
            {
                item.Padding = new Padding(10, 6, 14, 6);
                item.Margin = new Padding(0, 1, 0, 1);
            }
        }
    }

    private static void OnOpening(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (sender is ContextMenuStrip menu)
        {
            StyleItems(menu);
            FitWidth(menu);
            ApplyDwm(menu);
        }
    }

    // Text starts 16px from the menu edge (pill inset 5 + 11); size the menu so the longest
    // label has the same 11px gap on the right, i.e. labels sit centered in their highlight.
    private const int TextIndent = 16;
    private static void FitWidth(ContextMenuStrip menu)
    {
        int maxText = 0;
        int maxHost = 0;
        foreach (ToolStripItem item in menu.Items)
        {
            if (item is ToolStripSeparator || !item.Available) continue;
            if (item is ToolStripControlHost host)
            {
                int hw = host.Control != null ? host.Control.Width : host.Width;
                maxHost = Math.Max(maxHost, hw);
                continue;
            }
            var sz = TextRenderer.MeasureText(item.Text ?? "", menu.Font, new Size(int.MaxValue, int.MaxValue),
                TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
            maxText = Math.Max(maxText, sz.Width);
        }
        menu.AutoSize = true;
        menu.PerformLayout();
        int dispLeft = Math.Max(menu.Padding.Left, menu.DisplayRectangle.Left);
        int sideInset = Math.Max(6, dispLeft);
        int targetW = Math.Max(120, Math.Max(TextIndent * 2 + maxText, maxHost + sideInset * 2));
        foreach (ToolStripItem item in menu.Items)
        {
            if (item is ToolStripControlHost host && host.Control != null)
            {
                int desiredLeft = Math.Max(dispLeft, (targetW - host.Control.Width) / 2);
                int leftMargin = Math.Max(0, desiredLeft - dispLeft);
                host.Margin = new Padding(leftMargin, 2, leftMargin, 2);
            }
        }
        int h = menu.GetPreferredSize(new Size(targetW, 0)).Height;
        menu.AutoSize = false;
        menu.Size = new Size(targetW, h);
    }

    private static void ApplyDwm(ContextMenuStrip menu)
    {
        try
        {
            var handle = menu.Handle; // forces handle creation before first show
            int round = NativeMethods.DWMWCP_ROUND;
            NativeMethods.DwmSetWindowAttribute(handle, NativeMethods.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));
            var border = menu.Renderer is ModernMenuRenderer r ? r.Border : Color.Gray;
            int colorRef = border.R | (border.G << 8) | (border.B << 16);
            NativeMethods.DwmSetWindowAttribute(handle, DWMWA_BORDER_COLOR, ref colorRef, sizeof(int));
        }
        catch { /* pre-Windows 11: square corners, still flat-styled */ }
    }
}

internal sealed class ModernMenuRenderer : ToolStripRenderer
{
    public bool Dark { get; }
    public Color Back { get; }
    public Color Text { get; }
    public Color TextDisabled { get; }
    public Color Hover { get; }
    public Color Separator { get; }
    public Color Border { get; }

    public ModernMenuRenderer(bool dark)
    {
        Dark = dark;
        Back = dark ? Color.FromArgb(39, 39, 41) : Color.FromArgb(249, 249, 249);
        Text = dark ? Color.FromArgb(240, 240, 242) : Color.FromArgb(26, 26, 28);
        TextDisabled = dark ? Color.FromArgb(120, 120, 126) : Color.FromArgb(150, 150, 156);
        Hover = dark ? Color.FromArgb(58, 58, 62) : Color.FromArgb(232, 232, 234);
        Separator = dark ? Color.FromArgb(62, 62, 66) : Color.FromArgb(222, 222, 226);
        Border = dark ? Color.FromArgb(58, 58, 62) : Color.FromArgb(214, 214, 218);
    }

    protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
    {
        using var b = new SolidBrush(Back);
        e.Graphics.FillRectangle(b, e.AffectedBounds);
    }

    protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
    {
        // Border is drawn by DWM (rounded) — nothing to paint here.
    }

    protected override void OnRenderImageMargin(ToolStripRenderEventArgs e)
    {
        // No image margin column.
    }

    protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
    {
        if (!e.Item.Selected || !e.Item.Enabled) return;
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        // Symmetric 5px inset inside the visible menu width (item width can run under the DWM border)
        int left = Math.Max(0, 5 - e.Item.Bounds.X);
        int right = (e.ToolStrip?.ClientSize.Width ?? e.Item.Width) - e.Item.Bounds.X - 5;
        var r = new Rectangle(left, 1, Math.Max(10, right - left), e.Item.Height - 2);
        using var path = RoundedRect(r, 5);
        using var b = new SolidBrush(Hover);
        g.FillPath(b, path);
    }

    protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
    {
        e.TextColor = e.Item.Enabled ? Text : TextDisabled;
        // Center the text vertically on the whole row (the same box the hover pill fills),
        // not on the padded layout rectangle, which sits a few pixels too high.
        e.TextFormat = (e.TextFormat & ~(TextFormatFlags.Top | TextFormatFlags.Bottom))
                       | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding;
        // Fixed 14px text indent from the menu edge (no icon column, matching Windows 11 menus)
        var tr = e.TextRectangle;
        int indent = 16 - e.Item.Bounds.X; // = ModernTrayMenu text indent
        // Segoe UI caps sit ~1px low when centered by line box; lift by one pixel for optical centering
        e.TextRectangle = new Rectangle(indent, 0, Math.Max(tr.Width, e.Item.Width - indent), e.Item.Height - 2);
        base.OnRenderItemText(e);
    }

    protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
    {
        int y = e.Item.Height / 2;
        using var p = new Pen(Separator, 1f);
        e.Graphics.DrawLine(p, 8, y, e.Item.Width - 8, y);
    }

    protected override void OnRenderArrow(ToolStripArrowRenderEventArgs e)
    {
        e.ArrowColor = Text;
        base.OnRenderArrow(e);
    }

    private static GraphicsPath RoundedRect(Rectangle r, int radius)
    {
        int d = radius * 2;
        var path = new GraphicsPath();
        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }
}
