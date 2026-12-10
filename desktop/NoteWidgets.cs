using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace ByteNotes;

/// <summary>Theme + labels pushed from the web layer (follows the app theme unless customized in Settings).</summary>
internal sealed class WidgetTheme
{
    public bool Dark = true;
    public bool AppDark = true;
    public Color Back = Color.FromArgb(30, 34, 41);
    public Color Fore = Color.FromArgb(232, 237, 243);
    public Color Muted = Color.FromArgb(154, 164, 178);
    public Color Border = Color.FromArgb(52, 58, 68);
    public Color Accent = Color.FromArgb(99, 179, 255);
    public double Opacity = 0.85;
    public float FontSize = 15f;
    public bool ShowTitle = true;
    public bool ShowLineNumbers = false;
    public string LineRuleStyle = "none"; // "none" | "line" | "dots"
    public double LineRuleOpacity = 0.25;
    public string BgStyle = "acrylic";
    public string Season = "winter";
    public string CustomBgBase64 = "";
    public double CustomBgOpacity = 0.45;
    public bool SeasonalDark = true;
    public Color SeasonalBack = Color.FromArgb(0x11, 0x1E, 0x30);
    public Color SeasonalFore = Color.FromArgb(0xED, 0xF4, 0xFC);
    public Color SeasonalMuted = Color.FromArgb(0x8F, 0xA8, 0xC8);
    public Color SeasonalBorder = Color.FromArgb(0x24, 0x3A, 0x57);
    public string LOpen = "Open Note", LChange = "Change Note…", LNew = "New Note", LOnTop = "Always on Top", LClose = "Remove Widget",
        LMissing = "This note was deleted or is not available.", LUntitled = "Untitled",
        LRename = "Rename Title", LShowTitle = "Show Title", LResetCustomize = "Reset to App Theme",
        LLineNumbers = "Line Numbers", LLineRuleOff = "Off", LLineRuleLine = "Line", LLineRuleDots = "Dots",
        LBgPaper = "Paper", LBgWhite = "White", LBgAcrylic = "Acrylic", LBgBlack = "Black",
        LBgSeasonal = "Seasons", LBgMatrix = "Matrix", LBgCustom = "Custom", LBgColor = "Color",
        LCmdRunTitle = "Run {kind}", LCmdRunBtn = "Run", LCancel = "Cancel",
        LTlDaysLeft = "{n}d left", LTlLastDay = "Last day!", LTlToday = "Ends today!", LTlOverdue = "Ended", LTlUpcoming = "Starts in {n}d",
        Lang = "en";

    private static Color Hex(JsonElement o, string key, Color fallback)
    {
        try
        {
            if (o.TryGetProperty(key, out var v) && v.GetString() is string s && s.StartsWith('#') && s.Length == 7)
                return ColorTranslator.FromHtml(s);
        }
        catch { }
        return fallback;
    }

    /// <summary>Copy of this theme tinted with a note colour (like the coloured rows in the app).</summary>
    public WidgetTheme WithTint(string? hex)
    {
        if (string.IsNullOrEmpty(hex) || hex.Length != 7 || hex[0] != '#') return this;
        Color tint;
        try { tint = ColorTranslator.FromHtml(hex); } catch { return this; }
        var t = (WidgetTheme)MemberwiseClone();
        static Color Mix(Color a, Color b, double k) => Color.FromArgb(
            (int)Math.Round(a.R + (b.R - a.R) * k), (int)Math.Round(a.G + (b.G - a.G) * k), (int)Math.Round(a.B + (b.B - a.B) * k));
        t.Back = Mix(Back, tint, Dark ? 0.24 : 0.20);
        t.Border = Mix(Border, tint, 0.55);
        return t;
    }

    /// <summary>Copy of this theme with a specific background style applied (used for per-note or per-widget backgrounds).</summary>
    public WidgetTheme WithBgStyle(string? bgStyle, string? customBgB64 = null, double? customBgOp = null)
    {
        if (string.IsNullOrEmpty(bgStyle)) return this;
        var t = (WidgetTheme)MemberwiseClone();
        t.BgStyle = bgStyle;
        if (bgStyle == "paper")
        {
            t.Dark = false; t.Back = Color.FromArgb(0xFA, 0xF6, 0xEE); t.Fore = Color.FromArgb(0x2A, 0x24, 0x1D);
            t.Muted = Color.FromArgb(0x7A, 0x6E, 0x5D); t.Border = Color.FromArgb(0xE4, 0xDA, 0xC8);
        }
        else if (bgStyle == "white")
        {
            t.Dark = false; t.Back = Color.White; t.Fore = Color.FromArgb(0x1B, 0x1F, 0x24);
            t.Muted = Color.FromArgb(0x5B, 0x64, 0x70); t.Border = Color.FromArgb(0xD9, 0xDD, 0xE3);
        }
        else if (bgStyle == "acrylic")
        {
            t.Dark = AppDark;
            t.Back = AppDark ? Color.FromArgb(0x1E, 0x22, 0x29) : Color.FromArgb(0xF7, 0xF8, 0xFA);
            t.Fore = AppDark ? Color.FromArgb(0xE8, 0xED, 0xF3) : Color.FromArgb(0x1B, 0x1F, 0x24);
            t.Muted = AppDark ? Color.FromArgb(0x9A, 0xA4, 0xB2) : Color.FromArgb(0x5B, 0x64, 0x70);
            t.Border = AppDark ? Color.FromArgb(0x34, 0x3A, 0x44) : Color.FromArgb(0xD9, 0xDD, 0xE3);
            t.Opacity = Math.Min(t.Opacity, 0.85);
        }
        else if (bgStyle == "black")
        {
            t.Dark = true; t.Back = Color.FromArgb(0x05, 0x06, 0x08); t.Fore = Color.FromArgb(0xF1, 0xF5, 0xF9);
            t.Muted = Color.FromArgb(0x94, 0xA3, 0xB8); t.Border = Color.FromArgb(0x26, 0x2A, 0x31);
        }
        else if (bgStyle == "seasonal")
        {
            t.Dark = SeasonalDark; t.Back = SeasonalBack; t.Fore = SeasonalFore;
            t.Muted = SeasonalMuted; t.Border = SeasonalBorder;
        }
        else if (bgStyle == "matrix")
        {
            t.Dark = true; t.Back = Color.FromArgb(0x06, 0x10, 0x0A); t.Fore = Color.FromArgb(0xD8, 0xF8, 0xE6);
            t.Muted = Color.FromArgb(0x7B, 0xC8, 0x9C); t.Border = Color.FromArgb(0x1B, 0x3B, 0x28);
        }
        else if (bgStyle == "custom")
        {
            t.Dark = AppDark;
            t.Back = AppDark ? Color.FromArgb(0x1E, 0x22, 0x29) : Color.FromArgb(0xF7, 0xF8, 0xFA);
            t.Fore = AppDark ? Color.FromArgb(0xE8, 0xED, 0xF3) : Color.FromArgb(0x1B, 0x1F, 0x24);
            t.Muted = AppDark ? Color.FromArgb(0x9A, 0xA4, 0xB2) : Color.FromArgb(0x5B, 0x64, 0x70);
            t.Border = AppDark ? Color.FromArgb(0x34, 0x3A, 0x44) : Color.FromArgb(0xD9, 0xDD, 0xE3);
            if (!string.IsNullOrEmpty(customBgB64)) t.CustomBgBase64 = customBgB64;
            if (customBgOp.HasValue) t.CustomBgOpacity = Math.Clamp(customBgOp.Value, 0.05, 1.0);
        }
        else if (bgStyle.StartsWith("color:#", StringComparison.OrdinalIgnoreCase) && bgStyle.Length == 13)
        {
            try
            {
                var c = ColorTranslator.FromHtml(bgStyle.Substring(6));
                bool light = (0.299 * c.R + 0.587 * c.G + 0.114 * c.B) / 255.0 > 0.56;
                t.Dark = !light;
                t.Back = c;
                t.Fore = light ? Color.FromArgb(0x11, 0x18, 0x27) : Color.FromArgb(0xF3, 0xF6, 0xFB);
                t.Muted = light ? Color.FromArgb(0x4B, 0x55, 0x63) : Color.FromArgb(0x9A, 0xA4, 0xB2);
                t.Border = light ? Color.FromArgb(0xCB, 0xD5, 0xE1) : Color.FromArgb(0x3B, 0x42, 0x52);
            }
            catch { }
        }
        return t;
    }

    /// <summary>Copy of this theme with per-widget right-click background overrides (null = follow app background).</summary>
    public WidgetTheme WithOverrides(WidgetRecord rec)
    {
        var bgOv = rec.BgStyleOverride;
        if (string.IsNullOrEmpty(bgOv) && !rec.OpacityOverride.HasValue && !rec.FontSizeOverride.HasValue && !rec.ShowTitleOverride.HasValue && !rec.ShowLineNumbersOverride.HasValue && string.IsNullOrEmpty(rec.LineRuleStyleOverride))
            return this;
        var t = !string.IsNullOrEmpty(bgOv) ? WithBgStyle(bgOv) : (WidgetTheme)MemberwiseClone();
        if (rec.OpacityOverride.HasValue) t.Opacity = Math.Clamp(rec.OpacityOverride.Value, 0.4, 1.0);
        if (rec.FontSizeOverride.HasValue) t.FontSize = Math.Clamp(rec.FontSizeOverride.Value, 10f, 24f);
        if (rec.ShowTitleOverride.HasValue) t.ShowTitle = rec.ShowTitleOverride.Value;
        if (rec.ShowLineNumbersOverride.HasValue) t.ShowLineNumbers = rec.ShowLineNumbersOverride.Value;
        if (!string.IsNullOrEmpty(rec.LineRuleStyleOverride)) t.LineRuleStyle = rec.LineRuleStyleOverride;
        return t;
    }

    public static WidgetTheme FromJson(JsonElement payload)
    {
        var t = new WidgetTheme();
        if (payload.TryGetProperty("theme", out var th) && th.ValueKind == JsonValueKind.Object)
        {
            t.Dark = !th.TryGetProperty("dark", out var d) || d.ValueKind != JsonValueKind.False;
            t.AppDark = th.TryGetProperty("appDark", out var ad) ? ad.ValueKind != JsonValueKind.False : t.Dark;
            t.Back = Hex(th, "bg", t.Back);
            t.Fore = Hex(th, "fg", t.Fore);
            t.Muted = Hex(th, "muted", t.Muted);
            t.Border = Hex(th, "border", t.Border);
            t.Accent = Hex(th, "accent", t.Accent);
            if (th.TryGetProperty("opacity", out var op) && op.TryGetDouble(out var o)) t.Opacity = Math.Clamp(o, 0.4, 1.0);
            if (th.TryGetProperty("fontSize", out var fs) && fs.TryGetDouble(out var f)) t.FontSize = (float)Math.Clamp(f, 10, 24);
            if (th.TryGetProperty("showTitle", out var st)) t.ShowTitle = st.ValueKind != JsonValueKind.False;
            if (th.TryGetProperty("showLineNumbers", out var sln)) t.ShowLineNumbers = sln.ValueKind == JsonValueKind.True;
            if (th.TryGetProperty("lineRuleStyle", out var lrs) && lrs.GetString() is string lrstr) t.LineRuleStyle = lrstr;
            if (th.TryGetProperty("lineRuleOpacity", out var lro) && lro.TryGetDouble(out var lrop)) t.LineRuleOpacity = Math.Clamp(lrop, 0.05, 1.0);
            if (th.TryGetProperty("bgStyle", out var bs) && bs.GetString() is string bstr) t.BgStyle = bstr;
            if (th.TryGetProperty("season", out var sn) && sn.GetString() is string sstr && !string.IsNullOrWhiteSpace(sstr)) t.Season = sstr;
            if (th.TryGetProperty("customBgBase64", out var cb) && cb.GetString() is string cstr) t.CustomBgBase64 = cstr;
            if (th.TryGetProperty("customBgOpacity", out var co) && co.TryGetDouble(out var cop)) t.CustomBgOpacity = Math.Clamp(cop, 0.05, 1.0);
            if (th.TryGetProperty("seasonal", out var sp) && sp.ValueKind == JsonValueKind.Object)
            {
                t.SeasonalDark = !sp.TryGetProperty("dark", out var sd) || sd.ValueKind != JsonValueKind.False;
                t.SeasonalBack = Hex(sp, "bg", t.SeasonalBack);
                t.SeasonalFore = Hex(sp, "fg", t.SeasonalFore);
                t.SeasonalMuted = Hex(sp, "muted", t.SeasonalMuted);
                t.SeasonalBorder = Hex(sp, "border", t.SeasonalBorder);
            }
        }
        if (payload.TryGetProperty("labels", out var lb) && lb.ValueKind == JsonValueKind.Object)
        {
            string L(string k, string fb) => lb.TryGetProperty(k, out var v) && v.GetString() is string s && s.Length > 0 ? s : fb;
            t.LOpen = L("open", t.LOpen); t.LChange = L("change", t.LChange); t.LNew = L("newNote", t.LNew); t.LOnTop = L("onTop", t.LOnTop);
            t.LClose = L("close", t.LClose); t.LMissing = L("missing", t.LMissing); t.LUntitled = L("untitled", t.LUntitled);
            t.LRename = L("rename", t.LRename); t.LShowTitle = L("showTitle", t.LShowTitle); t.LResetCustomize = L("resetCustomize", t.LResetCustomize);
            t.LLineNumbers = L("lineNumbers", t.LLineNumbers); t.LLineRuleOff = L("lineRuleOff", t.LLineRuleOff);
            t.LLineRuleLine = L("lineRuleLine", t.LLineRuleLine); t.LLineRuleDots = L("lineRuleDots", t.LLineRuleDots);
            t.LBgPaper = L("bgPaper", t.LBgPaper); t.LBgWhite = L("bgWhite", t.LBgWhite); t.LBgAcrylic = L("bgAcrylic", t.LBgAcrylic);
            t.LBgBlack = L("bgBlack", t.LBgBlack); t.LBgSeasonal = L("bgSeasonal", t.LBgSeasonal); t.LBgMatrix = L("bgMatrix", t.LBgMatrix);
            t.LBgCustom = L("bgCustom", t.LBgCustom); t.LBgColor = L("bgColor", t.LBgColor);
            t.LCmdRunTitle = L("cmdRunTitle", t.LCmdRunTitle); t.LCmdRunBtn = L("cmdRunBtn", t.LCmdRunBtn); t.LCancel = L("cancel", t.LCancel);
            t.LTlDaysLeft = L("tlDaysLeft", t.LTlDaysLeft); t.LTlLastDay = L("tlLastDay", t.LTlLastDay); t.LTlToday = L("tlToday", t.LTlToday);
            t.LTlOverdue = L("tlOverdue", t.LTlOverdue); t.LTlUpcoming = L("tlUpcoming", t.LTlUpcoming);
            t.Lang = L("lang", t.Lang);
        }
        return t;
    }
}

/// <summary>How the note looks in the app: colour runs, style runs (bold/italic/underline/strike + size), its font.</summary>
internal sealed class WidgetNoteFormat
{
    public List<(int start, int len, string color)> Colors = new();
    public List<(int start, int len, int flags, float em)> Styles = new();
    public List<(string name, string kind)> Attachments = new();
    public List<(string text, string when, bool urgent)> Reminders = new();
    public string[] Families = Array.Empty<string>();
    public float Scale = 1f;
    public bool HasRuns => Colors.Count > 0 || Styles.Count > 0;
    public string Sig => Scale + "|" + string.Join(",", Families) + "|" + string.Join(";", Colors.Select(r => r.start + "," + r.len + "," + r.color)) + "|" + string.Join(";", Styles.Select(r => r.start + "," + r.len + "," + r.flags + "," + r.em));

    private static HashSet<string>? _installed;
    /// <summary>First installed family of the note's font list (CSS order), else Segoe UI.</summary>
    public string ResolveFamily()
    {
        try
        {
            _installed ??= new HashSet<string>(FontFamily.Families.Select(f => f.Name), StringComparer.OrdinalIgnoreCase);
            foreach (var f in Families)
            {
                var name = f switch { "serif" => "Georgia", "monospace" => "Consolas", "sans-serif" or "system-ui" => "Segoe UI", _ => f };
                if (_installed.Contains(name)) return name;
            }
        }
        catch { }
        return "Segoe UI";
    }
}

internal sealed class WidgetRecord
{
    public string Id { get; set; } = "";
    public string NoteId { get; set; } = "";
    public int X { get; set; }
    public int Y { get; set; }
    public int W { get; set; } = 300;
    public int H { get; set; } = 220;
    public bool TopMost { get; set; }
    // Per-widget visual overrides (local-only in Widgets.json, never synced; null = follow app/note)
    public string? BgStyleOverride { get; set; }
    public string? CustomBgPath { get; set; }
    public string? ThemeMode { get; set; }
    public double? OpacityOverride { get; set; }
    public float? FontSizeOverride { get; set; }
    public bool? ShowTitleOverride { get; set; }
    public bool? ShowLineNumbersOverride { get; set; }
    public string? LineRuleStyleOverride { get; set; }
}

/// <summary>Plain-text, borderless RichTextBox that never shows its own scrollbars (the widget scrolls it).</summary>
internal sealed class WidgetEditor : RichTextBox
{
    private const int WM_PAINT = 0x000F;
    public event Action<FontStyle>? FormatShortcutPressed;
    public string LineRuleStyle = "none"; // "none" | "line" | "dots"
    public Color RuleColor = Color.FromArgb(64, 154, 164, 178);

    public WidgetEditor()
    {
        BorderStyle = BorderStyle.None;
        ScrollBars = RichTextBoxScrollBars.None;
        Multiline = true;
        WordWrap = true;
        DetectUrls = false;
        AcceptsTab = true;
        EnableAutoDragDrop = false;
        ShortcutsEnabled = true;
        HideSelection = false;
    }

    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        if (m.Msg == WM_PAINT && (LineRuleStyle == "line" || LineRuleStyle == "dots") && Visible && Width > 8 && Height > 8)
        {
            try
            {
                using var g = CreateGraphics();
                int lineH = Math.Max(12, Font.Height);
                int startY = 0;
                try { startY = GetPositionFromCharIndex(0).Y; } catch { }
                int y = startY + lineH - 1;
                if (LineRuleStyle == "line")
                {
                    using var pen = new Pen(RuleColor, 1f);
                    for (; y < ClientSize.Height; y += lineH)
                        g.DrawLine(pen, 0, y, ClientSize.Width, y);
                }
                else
                {
                    using var brush = new SolidBrush(RuleColor);
                    for (; y < ClientSize.Height; y += lineH)
                        for (int x = 2; x < ClientSize.Width; x += 6)
                            g.FillRectangle(brush, x, y, 1, 1);
                }
            }
            catch { }
        }
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        // Keep the note clean: paste only the text part of the clipboard
        bool paste = (e.Control && e.KeyCode == Keys.V) || (e.Shift && e.KeyCode == Keys.Insert);
        if (paste)
        {
            e.Handled = true; e.SuppressKeyPress = true;
            if (!ReadOnly)
            {
                try { if (Clipboard.ContainsText()) SelectedText = Clipboard.GetText(TextDataFormat.UnicodeText).Replace("\r\n", "\n"); } catch { }
            }
            return;
        }
        if (e.Control && !e.Alt && !ReadOnly)
        {
            if (e.KeyCode == Keys.B) { e.Handled = true; e.SuppressKeyPress = true; FormatShortcutPressed?.Invoke(FontStyle.Bold); return; }
            if (e.KeyCode == Keys.I) { e.Handled = true; e.SuppressKeyPress = true; FormatShortcutPressed?.Invoke(FontStyle.Italic); return; }
            if (e.KeyCode == Keys.U) { e.Handled = true; e.SuppressKeyPress = true; FormatShortcutPressed?.Invoke(FontStyle.Underline); return; }
            if (e.Shift && e.KeyCode == Keys.X) { e.Handled = true; e.SuppressKeyPress = true; FormatShortcutPressed?.Invoke(FontStyle.Strikeout); return; }
        }
        base.OnKeyDown(e);
    }
}

/// <summary>Draws the (scrolling) title and hosts the editor; clicks on it drag the widget, double-click opens the note.</summary>
internal sealed class WidgetViewport : Panel
{
    public Action<Graphics>? PaintTitle;
    public WidgetViewport()
    {
        DoubleBuffered = true;
        SetStyle(ControlStyles.ResizeRedraw | ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
    }
    protected override void OnPaint(PaintEventArgs e) { base.OnPaint(e); PaintTitle?.Invoke(e.Graphics); }
}

/// <summary>Inline 3-option segmented control for widget line guides (Off / Line / Dots), hosted directly in the right-click menu.</summary>
internal sealed class WidgetLineRulePicker : Control
{
    private static readonly string[] Modes = { "none", "line", "dots" };
    private string[] _labels = { "Off", "Line", "Dots" };
    private string _active = "none";
    private bool _dark = true;
    private int _hoverIdx = -1;
    public event Action<string>? ModePicked;

    public WidgetLineRulePicker()
    {
        DoubleBuffered = true;
        Size = new Size(256, 30);
        Cursor = Cursors.Hand;
    }

    public void Configure(WidgetTheme theme, string activeMode)
    {
        _dark = theme.Dark;
        _active = string.IsNullOrEmpty(activeMode) ? "none" : activeMode;
        _labels = new[]
        {
            string.IsNullOrWhiteSpace(theme.LLineRuleOff) ? "Off" : theme.LLineRuleOff,
            string.IsNullOrWhiteSpace(theme.LLineRuleLine) ? "Line" : theme.LLineRuleLine,
            string.IsNullOrWhiteSpace(theme.LLineRuleDots) ? "Dots" : theme.LLineRuleDots
        };
        BackColor = _dark ? Color.FromArgb(39, 39, 41) : Color.FromArgb(249, 249, 249);
        Invalidate();
    }

    private Rectangle CellRect(int idx)
    {
        int pad = 4, gap = 4;
        int cw = (Width - pad * 2 - gap * 2) / 3;
        return new Rectangle(pad + idx * (cw + gap), 3, cw, Height - 6);
    }

    private int HitIndex(Point pt)
    {
        for (int i = 0; i < 3; i++)
            if (CellRect(i).Contains(pt)) return i;
        return -1;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        int idx = HitIndex(e.Location);
        if (idx != _hoverIdx) { _hoverIdx = idx; Invalidate(); }
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if (_hoverIdx != -1) { _hoverIdx = -1; Invalidate(); }
    }

    protected override void OnMouseClick(MouseEventArgs e)
    {
        base.OnMouseClick(e);
        if (e.Button != MouseButtons.Left) return;
        int idx = HitIndex(e.Location);
        if (idx >= 0 && idx < Modes.Length) ModePicked?.Invoke(Modes[idx]);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(BackColor);
        var cardBg = _dark ? Color.FromArgb(48, 50, 56) : Color.FromArgb(238, 240, 244);
        var cardHover = _dark ? Color.FromArgb(62, 65, 73) : Color.FromArgb(224, 228, 234);
        var activeBg = _dark ? Color.FromArgb(42, 68, 102) : Color.FromArgb(219, 234, 254);
        var textCol = _dark ? Color.FromArgb(232, 236, 242) : Color.FromArgb(28, 32, 38);
        var accent = _dark ? Color.FromArgb(99, 179, 255) : Color.FromArgb(37, 99, 235);
        var borderCol = _dark ? Color.FromArgb(68, 72, 80) : Color.FromArgb(208, 212, 220);

        using var f = new Font("Segoe UI", 8f, FontStyle.Regular, GraphicsUnit.Point);
        for (int i = 0; i < 3; i++)
        {
            var r = CellRect(i);
            bool active = string.Equals(_active, Modes[i], StringComparison.OrdinalIgnoreCase);
            bool hover = i == _hoverIdx;
            using (var cb = new SolidBrush(active ? activeBg : (hover ? cardHover : cardBg))) g.FillRectangle(cb, r);
            using (var cp = new Pen(active ? accent : borderCol, active ? 1.4f : 1f)) g.DrawRectangle(cp, r);
            string prefix = i == 1 ? "─ " : (i == 2 ? "··· " : "");
            TextRenderer.DrawText(g, prefix + _labels[i], f, r, active ? accent : textCol,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
        }
    }
}

/// <summary>Inline 2x4 background selector hosted directly inside the widget right-click menu (no 2nd popup):
/// Paper, White, Acrylic, Black, Seasons, Matrix, Custom, and Colorwheel.</summary>
internal sealed class WidgetBgPickerPanel : Control
{
    private static readonly string[] Keys = { "paper", "white", "acrylic", "black", "seasonal", "matrix", "custom", "color" };
    private string[] _labels = { "Paper", "White", "Acrylic", "Black", "Seasons", "Matrix", "Custom", "Color" };
    private string _activeBg = "acrylic";
    private bool _dark = true;
    private int _hoverIdx = -1;
    public event Action<string>? BackgroundPicked;

    public WidgetBgPickerPanel()
    {
        DoubleBuffered = true;
        Size = new Size(256, 108);
        Cursor = Cursors.Hand;
    }

    public void Configure(WidgetTheme theme, string? activeBg)
    {
        _dark = theme.Dark;
        _activeBg = string.IsNullOrEmpty(activeBg) ? (theme.BgStyle ?? "acrylic") : activeBg;
        _labels = new[]
        {
            ShortLabel(theme.LBgPaper, "Paper"),
            ShortLabel(theme.LBgWhite, "White"),
            ShortLabel(theme.LBgAcrylic, "Acrylic"),
            ShortLabel(theme.LBgBlack, "Black"),
            ShortLabel(theme.LBgSeasonal, "Seasons"),
            ShortLabel(theme.LBgMatrix, "Matrix"),
            ShortLabel(theme.LBgCustom, "Custom"),
            ShortLabel(theme.LBgColor, "Color")
        };
        BackColor = _dark ? Color.FromArgb(39, 39, 41) : Color.FromArgb(249, 249, 249);
        Invalidate();
    }

    private static string ShortLabel(string raw, string fallback)
    {
        var s = string.IsNullOrWhiteSpace(raw) ? fallback : raw.Trim();
        int paren = s.IndexOf('(');
        if (paren > 1) s = s.Substring(0, paren).Trim();
        return s;
    }

    private Rectangle CellRect(int idx)
    {
        int col = idx % 4, row = idx / 4;
        int pad = 4, gap = 4;
        int cw = (Width - pad * 2 - gap * 3) / 4;
        int ch = (Height - pad * 2 - gap) / 2;
        return new Rectangle(pad + col * (cw + gap), pad + row * (ch + gap), cw, ch);
    }

    private int HitIndex(Point pt)
    {
        for (int i = 0; i < 8; i++)
            if (CellRect(i).Contains(pt)) return i;
        return -1;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        int idx = HitIndex(e.Location);
        if (idx != _hoverIdx) { _hoverIdx = idx; Invalidate(); }
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if (_hoverIdx != -1) { _hoverIdx = -1; Invalidate(); }
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (e.Button != MouseButtons.Left) return;
        int idx = HitIndex(e.Location);
        if (idx >= 0 && idx < Keys.Length) BackgroundPicked?.Invoke(Keys[idx]);
    }

    internal static void DrawColorWheel(Graphics g, RectangleF r)
    {
        Color[] stops = {
            Color.FromArgb(0xef, 0x44, 0x44), Color.FromArgb(0xf9, 0x73, 0x16),
            Color.FromArgb(0xea, 0xb3, 0x08), Color.FromArgb(0x22, 0xc5, 0x5e),
            Color.FromArgb(0x14, 0xb8, 0xa6), Color.FromArgb(0x3b, 0x82, 0xf6),
            Color.FromArgb(0xa8, 0x55, 0xf7), Color.FromArgb(0xec, 0x48, 0x99)
        };
        float sweep = 360f / stops.Length;
        for (int i = 0; i < stops.Length; i++)
        {
            using var b = new SolidBrush(stops[i]);
            g.FillPie(b, r.X, r.Y, r.Width, r.Height, i * sweep - 90f, sweep + 1.5f);
        }
        using var ring = new Pen(Color.FromArgb(215, 255, 255, 255), 1.2f);
        g.DrawEllipse(ring, r);
    }

    private static GraphicsPath Rounded(Rectangle r, int rad)
    {
        int d = rad * 2;
        var p = new GraphicsPath();
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(BackColor);
        var cardBg = _dark ? Color.FromArgb(48, 50, 56) : Color.FromArgb(238, 240, 244);
        var cardHover = _dark ? Color.FromArgb(62, 65, 73) : Color.FromArgb(224, 228, 234);
        var textCol = _dark ? Color.FromArgb(232, 236, 242) : Color.FromArgb(28, 32, 38);
        var accent = _dark ? Color.FromArgb(99, 179, 255) : Color.FromArgb(37, 99, 235);
        var borderCol = _dark ? Color.FromArgb(68, 72, 80) : Color.FromArgb(208, 212, 220);
        bool isColorActive = _activeBg.StartsWith("color:#", StringComparison.OrdinalIgnoreCase);

        using var labelFont = new Font("Segoe UI", 7.5f, FontStyle.Regular, GraphicsUnit.Point);
        for (int i = 0; i < 8; i++)
        {
            var r = CellRect(i);
            var key = Keys[i];
            bool active = key == "color" ? isColorActive : string.Equals(_activeBg, key, StringComparison.OrdinalIgnoreCase);
            bool hover = i == _hoverIdx;

            using var cardPath = Rounded(r, 6);
            using (var cb = new SolidBrush(hover ? cardHover : cardBg)) g.FillPath(cb, cardPath);
            using (var cp = new Pen(active ? accent : borderCol, active ? 1.6f : 1f)) g.DrawPath(cp, cardPath);

            var sw = new Rectangle(r.X + 5, r.Y + 5, r.Width - 10, 20);
            using var swPath = Rounded(sw, 4);
            if (key == "paper")
            {
                using var b = new SolidBrush(Color.FromArgb(0xFA, 0xF6, 0xEE));
                g.FillPath(b, swPath);
            }
            else if (key == "white")
            {
                using var b = new SolidBrush(Color.White);
                g.FillPath(b, swPath);
            }
            else if (key == "acrylic")
            {
                using var b = new LinearGradientBrush(sw, Color.FromArgb(145, 120, 170, 220), Color.FromArgb(135, 210, 160, 120), 45f);
                g.FillPath(b, swPath);
            }
            else if (key == "black")
            {
                using var b = new SolidBrush(Color.FromArgb(0x05, 0x06, 0x08));
                g.FillPath(b, swPath);
            }
            else if (key == "seasonal")
            {
                using var b = new LinearGradientBrush(sw, Color.FromArgb(0x2B, 0x4C, 0x7E), Color.FromArgb(0xE5, 0x98, 0x9B), 45f);
                g.FillPath(b, swPath);
            }
            else if (key == "matrix")
            {
                using var b = new LinearGradientBrush(sw, Color.FromArgb(0x04, 0x0A, 0x07), Color.FromArgb(0x09, 0x24, 0x15), 90f);
                g.FillPath(b, swPath);
                using var mf = new Font("Consolas", 7f, FontStyle.Bold, GraphicsUnit.Point);
                TextRenderer.DrawText(g, "01 λ", mf, sw, Color.FromArgb(0x4A, 0xDE, 0x80),
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            }
            else if (key == "custom")
            {
                using var b = new LinearGradientBrush(sw, Color.FromArgb(110, 99, 179, 255), Color.FromArgb(110, 167, 139, 250), 45f);
                g.FillPath(b, swPath);
            }
            else if (key == "color")
            {
                if (isColorActive)
                {
                    try
                    {
                        using var b = new SolidBrush(ColorTranslator.FromHtml(_activeBg.Substring(6)));
                        g.FillPath(b, swPath);
                    }
                    catch { }
                }
                float d = 15f;
                var wr = new RectangleF(sw.X + (sw.Width - d) / 2f, sw.Y + (sw.Height - d) / 2f, d, d);
                DrawColorWheel(g, wr);
            }
            using (var sp = new Pen(Color.FromArgb(70, 128, 128, 128), 1f)) g.DrawPath(sp, swPath);

            var lr = new Rectangle(r.X + 2, sw.Bottom + 2, r.Width - 4, r.Bottom - sw.Bottom - 4);
            TextRenderer.DrawText(g, _labels[i], labelFont, lr, textCol,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
        }
    }
}

/// <summary>Floating non-activating formatting toolbar shown above selected text in a desktop widget
/// (matches the desktop app's rich-format-bar: B, I, U, S, A-, A+, color swatches, colorwheel, clear).</summary>
internal sealed class WidgetFormatBar : Form
{
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int WS_EX_NOACTIVATE = 0x08000000;
    private const int WM_MOUSEACTIVATE = 0x0021;
    private const int MA_NOACTIVATE = 3;
    private static readonly IntPtr HWND_TOPMOST = new(-1);
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_SHOWWINDOW = 0x0040;
    private const uint SWP_HIDEWINDOW = 0x0080;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOZORDER = 0x0004;

    [System.Runtime.InteropServices.DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    private bool _barShown;

    private static readonly Color[] Swatches = {
        Color.FromArgb(0xef, 0x44, 0x44),
        Color.FromArgb(0xf9, 0x73, 0x16),
        Color.FromArgb(0x22, 0xc5, 0x5e),
        Color.FromArgb(0x3b, 0x82, 0xf6),
        Color.FromArgb(0xa8, 0x55, 0xf7)
    };

    private sealed class Btn
    {
        public string Id = "";
        public Rectangle Rect;
        public string Text = "";
        public FontStyle Style;
        public Color SwatchColor;
        public bool IsWheel;
        public bool Active;
    }

    private readonly List<Btn> _btns = new();
    private bool _dark = true;
    private int _hoverIdx = -1;

    public event Action<FontStyle>? StyleClicked;
    public event Action<int>? SizeStepClicked;
    public event Action<float>? ExactSizeSelected;
    public event Action<Color>? ColorClicked;
    public event Action? ColorWheelClicked;
    public event Action? ClearClicked;
    private float _currentFontPx = 15f;
    private readonly ContextMenuStrip _sizeMenu = new();
    private static readonly int[] PresetSizes = { 10, 12, 14, 15, 16, 18, 20, 24, 28, 32, 36, 48 };

    public WidgetFormatBar()
    {
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        StartPosition = FormStartPosition.Manual;
        DoubleBuffered = true;
        SetStyle(ControlStyles.ResizeRedraw | ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
        BuildButtons();
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            return cp;
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_MOUSEACTIVATE) { m.Result = (IntPtr)MA_NOACTIVATE; return; }
        base.WndProc(ref m);
    }

    private void BuildButtons()
    {
        _btns.Clear();
        int x = 6, h = 26, y = 5;
        void Add(string id, string text, int w, FontStyle st = FontStyle.Regular, Color? sw = null, bool wheel = false)
        {
            _btns.Add(new Btn { Id = id, Rect = new Rectangle(x, y, w, h), Text = text, Style = st, SwatchColor = sw ?? Color.Empty, IsWheel = wheel });
            x += w + 2;
        }
        Add("bold", "B", 26, FontStyle.Bold);
        Add("italic", "I", 24, FontStyle.Italic);
        Add("underline", "U", 26, FontStyle.Underline);
        Add("strike", "S", 26, FontStyle.Strikeout);
        x += 5;
        Add("fontsize", "15", 30);
        Add("smaller", "A−", 28);
        Add("larger", "A+", 28);
        x += 5;
        for (int i = 0; i < Swatches.Length; i++) Add("sw" + i, "", 20, FontStyle.Regular, Swatches[i]);
        Add("wheel", "", 24, FontStyle.Regular, null, true);
        x += 5;
        Add("clear", "⌀", 26);
        ClientSize = new Size(x + 4, 36);
        BuildSizeMenu();
    }

    private void BuildSizeMenu()
    {
        _sizeMenu.Items.Clear();
        foreach (int sz in PresetSizes)
        {
            int val = sz;
            var mi = new ToolStripMenuItem($"{val} px");
            mi.Click += (_, _) => ExactSizeSelected?.Invoke(val);
            _sizeMenu.Items.Add(mi);
        }
        ModernTrayMenu.Apply(_sizeMenu, _dark);
    }

    public void UpdateState(bool dark, FontStyle activeStyle, float currentFontPx)
    {
        bool themeChanged = _dark != dark;
        _dark = dark;
        _currentFontPx = Math.Clamp(currentFontPx, 8f, 72f);
        string sizeText = ((int)Math.Round(_currentFontPx)).ToString();
        foreach (var b in _btns)
        {
            if (b.Id == "fontsize") { b.Text = sizeText; b.Active = false; continue; }
            b.Active = b.Id switch
            {
                "bold" => activeStyle.HasFlag(FontStyle.Bold),
                "italic" => activeStyle.HasFlag(FontStyle.Italic),
                "underline" => activeStyle.HasFlag(FontStyle.Underline),
                "strike" => activeStyle.HasFlag(FontStyle.Strikeout),
                _ => false
            };
        }
        if (themeChanged)
        {
            ModernTrayMenu.SetTheme(_sizeMenu, _dark);
            if (IsHandleCreated) ApplyDwm();
        }
        Invalidate();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyDwm();
    }

    private void ApplyDwm()
    {
        try
        {
            int round = NativeMethods.DWMWCP_ROUND;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));
            var border = _dark ? Color.FromArgb(62, 66, 76) : Color.FromArgb(206, 210, 218);
            int colorRef = border.R | (border.G << 8) | (border.B << 16);
            NativeMethods.DwmSetWindowAttribute(Handle, 34, ref colorRef, sizeof(int));
        }
        catch { }
    }

    public void ShowAtScreenPoint(Point anchorTop, Point anchorBottom)
    {
        if (!IsHandleCreated) CreateHandle();
        var wa = Screen.FromPoint(anchorTop).WorkingArea;
        int x = Math.Clamp(anchorTop.X - Width / 2, wa.Left + 6, Math.Max(wa.Left + 6, wa.Right - Width - 6));
        int y = anchorTop.Y - Height - 8;
        if (y < wa.Top + 6) y = anchorBottom.Y + 8;
        y = Math.Clamp(y, wa.Top + 6, Math.Max(wa.Top + 6, wa.Bottom - Height - 6));
        SetWindowPos(Handle, HWND_TOPMOST, x, y, Width, Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        _barShown = true;
        Invalidate();
    }

    public void HideNoActivate()
    {
        if (!_barShown && !Visible) return;
        _barShown = false;
        if (IsHandleCreated)
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_HIDEWINDOW);
        else if (Visible)
            Hide();
    }

    private int HitIndex(Point pt)
    {
        for (int i = 0; i < _btns.Count; i++)
            if (_btns[i].Rect.Contains(pt)) return i;
        return -1;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        int idx = HitIndex(e.Location);
        if (idx != _hoverIdx) { _hoverIdx = idx; Cursor = idx >= 0 ? Cursors.Hand : Cursors.Default; Invalidate(); }
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if (_hoverIdx != -1) { _hoverIdx = -1; Invalidate(); }
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        int idx = HitIndex(e.Location);
        if (idx < 0 || idx >= _btns.Count) return;
        var b = _btns[idx];
        switch (b.Id)
        {
            case "bold": StyleClicked?.Invoke(FontStyle.Bold); break;
            case "italic": StyleClicked?.Invoke(FontStyle.Italic); break;
            case "underline": StyleClicked?.Invoke(FontStyle.Underline); break;
            case "strike": StyleClicked?.Invoke(FontStyle.Strikeout); break;
            case "fontsize":
                ModernTrayMenu.SetTheme(_sizeMenu, _dark);
                foreach (ToolStripItem item in _sizeMenu.Items)
                    if (item is ToolStripMenuItem mi)
                        mi.Checked = mi.Text == $"{(int)Math.Round(_currentFontPx)} px";
                _sizeMenu.Show(this, new Point(b.Rect.Left, b.Rect.Bottom + 2));
                break;
            case "smaller": SizeStepClicked?.Invoke(-2); break;
            case "larger": SizeStepClicked?.Invoke(2); break;
            case "wheel": ColorWheelClicked?.Invoke(); break;
            case "clear": ClearClicked?.Invoke(); break;
            default:
                if (b.SwatchColor != Color.Empty) ColorClicked?.Invoke(b.SwatchColor);
                break;
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        var bg = _dark ? Color.FromArgb(34, 37, 43) : Color.FromArgb(250, 250, 252);
        var hoverBg = _dark ? Color.FromArgb(56, 60, 68) : Color.FromArgb(228, 232, 238);
        var activeBg = _dark ? Color.FromArgb(46, 78, 122) : Color.FromArgb(214, 230, 255);
        var fg = _dark ? Color.FromArgb(240, 242, 246) : Color.FromArgb(24, 28, 34);
        var activeFg = _dark ? Color.FromArgb(124, 196, 255) : Color.FromArgb(29, 78, 216);
        var sepCol = _dark ? Color.FromArgb(62, 66, 74) : Color.FromArgb(218, 222, 228);
        g.Clear(bg);

        // Draw subtle separators between button groups
        using var sepPen = new Pen(sepCol, 1f);
        foreach (int afterIdx in new[] { 3, 6, 12 })
        {
            if (afterIdx < _btns.Count)
            {
                int sx = _btns[afterIdx].Rect.Right + 3;
                g.DrawLine(sepPen, sx, 8, sx, Height - 8);
            }
        }

        for (int i = 0; i < _btns.Count; i++)
        {
            var b = _btns[i];
            if (b.Active || i == _hoverIdx)
            {
                using var bb = new SolidBrush(b.Active ? activeBg : hoverBg);
                g.FillRectangle(bb, b.Rect);
            }
            if (b.IsWheel)
            {
                float d = 15f;
                WidgetBgPickerPanel.DrawColorWheel(g, new RectangleF(b.Rect.X + (b.Rect.Width - d) / 2f, b.Rect.Y + (b.Rect.Height - d) / 2f, d, d));
            }
            else if (b.SwatchColor != Color.Empty)
            {
                float d = 13f;
                var dr = new RectangleF(b.Rect.X + (b.Rect.Width - d) / 2f, b.Rect.Y + (b.Rect.Height - d) / 2f, d, d);
                using var sb = new SolidBrush(b.SwatchColor);
                g.FillEllipse(sb, dr);
                using var sp = new Pen(Color.FromArgb(160, 255, 255, 255), 1f);
                g.DrawEllipse(sp, dr);
            }
            else
            {
                using var f = new Font("Segoe UI", 9f, b.Style, GraphicsUnit.Point);
                TextRenderer.DrawText(g, b.Text, f, b.Rect, b.Active ? activeFg : fg,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            }
        }
    }
}

internal sealed class WidgetTimelineItem
{
    public string Label = "";
    public string StartStr = "";
    public string EndStr = "";
    public double Pct;
    public int DaysLeft;
    public int DaysUntilStart;
    public string StatusText = "";
    public Color AccentColor;
    public bool Urgent;
    public bool Warn;
}

internal static class WidgetWeatherCache
{
    private static readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(8) };
    private static readonly ConcurrentDictionary<string, (DateTime at, string text, bool bad)> _cache = new();
    private static readonly ConcurrentDictionary<string, bool> _inflight = new();
    private const double TtlMinutes = 5.0;

    public static string Key(double lat, double lon, string lang)
        => string.Format(CultureInfo.InvariantCulture, "{0:F3},{1:F3}|{2}", lat, lon, lang == "tr" ? "tr" : "en");

    public static (bool found, bool stale, string text, bool bad) TryGet(double lat, double lon, string lang)
    {
        var k = Key(lat, lon, lang);
        if (_cache.TryGetValue(k, out var e))
        {
            bool stale = (DateTime.UtcNow - e.at).TotalMinutes >= TtlMinutes;
            return (true, stale, e.text, e.bad);
        }
        return (false, true, "", false);
    }

    public static void FetchAsync(double lat, double lon, string lang, bool force, Action onDone)
    {
        var k = Key(lat, lon, lang);
        if (!force && _cache.TryGetValue(k, out var existing) && (DateTime.UtcNow - existing.at).TotalMinutes < TtlMinutes)
            return;
        if (!_inflight.TryAdd(k, true)) return;
        _ = Task.Run(async () =>
        {
            try
            {
                var url = string.Format(CultureInfo.InvariantCulture,
                    "https://api.open-meteo.com/v1/forecast?latitude={0:F4}&longitude={1:F4}&current=temperature_2m,apparent_temperature,weather_code,is_day&timezone=auto",
                    lat, lon);
                using var req = new HttpRequestMessage(HttpMethod.Get, url);
                req.Headers.UserAgent.ParseAdd("ByteNotes/3.7");
                using var resp = await _http.SendAsync(req).ConfigureAwait(false);
                if (!resp.IsSuccessStatusCode) throw new Exception("HTTP " + (int)resp.StatusCode);
                var json = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
                using var doc = JsonDocument.Parse(json);
                var cur = doc.RootElement.GetProperty("current");
                double temp = cur.TryGetProperty("temperature_2m", out var tp) ? tp.GetDouble() : 0;
                int code = cur.TryGetProperty("weather_code", out var wc) ? wc.GetInt32() : 0;
                bool isDay = !cur.TryGetProperty("is_day", out var idp) || idp.GetInt32() != 0;
                var (icon, desc) = DescribeWmo(code, isDay, lang == "tr");
                string txt = string.IsNullOrEmpty(desc)
                    ? $"{icon} {Math.Round(temp)}°C"
                    : $"{icon} {Math.Round(temp)}°C · {desc}";
                _cache[k] = (DateTime.UtcNow, txt, false);
            }
            catch
            {
                if (!_cache.ContainsKey(k))
                    _cache[k] = (DateTime.UtcNow, lang == "tr" ? "⚠ Hava alınamadı" : "⚠ Weather unavailable", true);
            }
            finally
            {
                _inflight.TryRemove(k, out _);
                try { onDone?.Invoke(); } catch { }
            }
        });
    }

    private static (string icon, string desc) DescribeWmo(int code, bool isDay, bool tr)
    {
        var (icon, desc) = code switch
        {
            0 => ("☀", tr ? "Açık" : "Clear"),
            1 => ("🌤", tr ? "Çoğunlukla açık" : "Mostly clear"),
            2 => ("⛅", tr ? "Parçalı bulutlu" : "Partly cloudy"),
            3 => ("☁", tr ? "Kapalı" : "Overcast"),
            45 or 48 => ("🌫", tr ? "Sisli" : "Fog"),
            51 or 53 or 55 => ("🌦", tr ? "Çiseleyen" : "Drizzle"),
            56 or 57 or 66 or 67 => ("🧊", tr ? "Dondurucu" : "Freezing"),
            61 or 63 or 65 => ("🌧", tr ? "Yağmurlu" : "Rain"),
            71 or 73 or 75 or 77 => ("🌨", tr ? "Karlı" : "Snow"),
            80 or 81 or 82 => ("🌦", tr ? "Sağanak" : "Showers"),
            85 or 86 => ("🌨", tr ? "Kar sağanağı" : "Snow showers"),
            95 or 96 or 99 => ("⛈", tr ? "Gök gürültülü" : "Thunderstorm"),
            _ => ("🌡", "")
        };
        if (!isDay && (code == 0 || code == 1)) icon = "🌙";
        return (icon, desc);
    }
}

internal static class WidgetDrawUtil
{
    public static GraphicsPath RoundedRect(RectangleF r, float radius)
    {
        var path = new GraphicsPath();
        float d = Math.Min(radius * 2f, Math.Min(r.Width, r.Height));
        if (d <= 0.5f) { path.AddRectangle(r); return path; }
        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    public static Color Mix(Color a, Color b, double k)
    {
        k = Math.Clamp(k, 0, 1);
        return Color.FromArgb(
            (int)Math.Round(a.R + (b.R - a.R) * k),
            (int)Math.Round(a.G + (b.G - a.G) * k),
            (int)Math.Round(a.B + (b.B - a.B) * k));
    }
}

/// <summary>Modern rounded pill button matching the desktop app's .cmd-run-btn.on-prefix style.</summary>
internal sealed class WidgetCmdPill : Control
{
    private readonly string _label;
    private readonly Color _cover;
    private readonly Color _accent;
    private readonly Color _ink;
    private bool _hover;
    private bool _pressed;

    public WidgetCmdPill(string label, Color cover, Color accent, Color ink)
    {
        _label = label;
        _cover = cover;
        _accent = accent;
        _ink = ink;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        Cursor = Cursors.Hand;
        TabStop = false;
        BackColor = cover;
    }

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = false; _pressed = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { _pressed = true; Invalidate(); } base.OnMouseDown(e); }
    protected override void OnMouseUp(MouseEventArgs e) { _pressed = false; Invalidate(); base.OnMouseUp(e); }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(_cover);

        var rect = new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
        float radius = rect.Height / 2f;
        var fill = WidgetDrawUtil.Mix(_cover, _accent, _pressed ? 0.42 : (_hover ? 0.34 : 0.22));
        var border = WidgetDrawUtil.Mix(_cover, _accent, _hover ? 0.72 : 0.55);
        var fg = WidgetDrawUtil.Mix(_ink, _accent, 0.55);

        using (var path = WidgetDrawUtil.RoundedRect(rect, radius))
        using (var br = new SolidBrush(fill))
        using (var pen = new Pen(border, 1f))
        {
            g.FillPath(br, path);
            g.DrawPath(pen, path);
        }

        // Crisp vector play triangle + label
        using var f = new Font("Consolas", Width < 42 ? 8.5f : 9.5f, FontStyle.Bold, GraphicsUnit.Pixel);
        var textSz = TextRenderer.MeasureText(_label, f, Size.Empty, TextFormatFlags.NoPadding);
        float triW = 6f, triH = 7f, gap = 3f;
        float totalW = triW + gap + textSz.Width;
        float startX = Math.Max(4f, (Width - totalW) / 2f);
        float cy = Height / 2f;

        var tri = new[]
        {
            new PointF(startX, cy - triH / 2f),
            new PointF(startX + triW, cy),
            new PointF(startX, cy + triH / 2f)
        };
        using (var tbr = new SolidBrush(fg)) g.FillPolygon(tbr, tri);

        int tx = (int)Math.Round(startX + triW + gap);
        TextRenderer.DrawText(g, _label, f, new Rectangle(tx, 0, Math.Max(4, Width - tx - 2), Height), fg,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
    }
}

/// <summary>Opaque line cover + rounded weather pill replacing raw "/weather Place @lat,lon" coordinates.</summary>
internal sealed class WidgetWeatherPill : Control
{
    private readonly Color _cover;
    private readonly Color _ink;
    private readonly bool _dark;
    private readonly bool _bad;
    private readonly int _firstLineH;
    private string _text;
    private bool _hover;

    public WidgetWeatherPill(string text, Color cover, Color ink, bool dark, bool bad, int firstLineH = 22)
    {
        _text = text;
        _cover = cover;
        _ink = ink;
        _dark = dark;
        _bad = bad;
        _firstLineH = Math.Max(20, firstLineH);
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        Cursor = Cursors.Hand;
        TabStop = false;
        BackColor = cover;
    }

    public void UpdateText(string text) { if (_text != text) { _text = text; Invalidate(); } }

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = false; Invalidate(); base.OnMouseLeave(e); }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        // Opaque mask covers every wrapped visual line of "/weather Place @lat,lon"
        g.Clear(_cover);

        using var f = new Font("Segoe UI Semibold", 11.5f, FontStyle.Regular, GraphicsUnit.Pixel);
        int pillH = 22;
        int textW = TextRenderer.MeasureText(g, _text, f, new Size(int.MaxValue, pillH), TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding).Width;
        int pillW = Math.Min(Width - 4, textW + 24);
        int py = Math.Max(0, (_firstLineH - pillH) / 2);
        var rect = new RectangleF(0.5f, py + 0.5f, Math.Max(20, pillW - 1), pillH - 1);

        var accent = _bad ? Color.FromArgb(239, 68, 68) : Color.FromArgb(56, 189, 248);
        var fill = WidgetDrawUtil.Mix(_cover, accent, _hover ? 0.30 : 0.20);
        var border = WidgetDrawUtil.Mix(_cover, accent, _hover ? 0.75 : 0.60);
        var fg = _dark ? Color.FromArgb(232, 237, 244) : Color.FromArgb(20, 28, 38);

        using (var path = WidgetDrawUtil.RoundedRect(rect, rect.Height / 2f))
        using (var br = new SolidBrush(fill))
        using (var pen = new Pen(border, 1f))
        {
            g.FillPath(br, path);
            g.DrawPath(pen, path);
        }

        TextRenderer.DrawText(g, _text, f, new Rectangle(10, py, Math.Max(8, pillW - 20), pillH), fg,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
    }
}

/// <summary>Theme-matched rounded modal button for WidgetConfirmDialog.</summary>
internal sealed class WidgetDialogButton : Control
{
    private readonly bool _primary;
    private readonly WidgetTheme _theme;
    private bool _hover;
    private bool _pressed;

    public WidgetDialogButton(string text, bool primary, WidgetTheme theme)
    {
        Text = text;
        _primary = primary;
        _theme = theme;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        Cursor = Cursors.Hand;
        Size = new Size(94, 32);
    }

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = false; _pressed = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { _pressed = true; Invalidate(); } base.OnMouseDown(e); }
    protected override void OnMouseUp(MouseEventArgs e) { _pressed = false; Invalidate(); base.OnMouseUp(e); }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(Parent?.BackColor ?? _theme.Back);

        var rect = new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
        Color fill, border, fg;
        if (_primary)
        {
            var baseCol = _theme.Accent;
            fill = _pressed ? WidgetDrawUtil.Mix(baseCol, Color.Black, 0.2) : (_hover ? WidgetDrawUtil.Mix(baseCol, Color.White, 0.14) : baseCol);
            border = fill;
            bool lightAccent = (0.299 * fill.R + 0.587 * fill.G + 0.114 * fill.B) / 255.0 > 0.62;
            fg = lightAccent ? Color.FromArgb(15, 23, 42) : Color.White;
        }
        else
        {
            var baseCol = _theme.Dark ? WidgetDrawUtil.Mix(_theme.Back, Color.White, 0.06) : WidgetDrawUtil.Mix(_theme.Back, Color.Black, 0.04);
            fill = _pressed ? WidgetDrawUtil.Mix(baseCol, _theme.Border, 0.4) : (_hover ? WidgetDrawUtil.Mix(baseCol, _theme.Fore, 0.08) : baseCol);
            border = _theme.Border;
            fg = _theme.Fore;
        }

        using (var path = WidgetDrawUtil.RoundedRect(rect, 8f))
        using (var br = new SolidBrush(fill))
        using (var pen = new Pen(border, 1f))
        {
            g.FillPath(br, path);
            g.DrawPath(pen, path);
        }

        using var f = new Font(_primary ? "Segoe UI Semibold" : "Segoe UI", 12.5f, FontStyle.Regular, GraphicsUnit.Pixel);
        TextRenderer.DrawText(g, Text, f, ClientRectangle, fg,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
    }
}

/// <summary>ByteNotes-themed confirmation / error dialog replacing native WinForms MessageBox.</summary>
internal sealed class WidgetConfirmDialog : Form
{
    private readonly WidgetTheme _theme;
    private readonly string _badge;
    private readonly string _heading;
    private readonly string _body;
    private readonly bool _errorOnly;
    private Point _dragStart;
    private bool _dragging;

    private WidgetConfirmDialog(WidgetTheme theme, string badge, string heading, string body, bool errorOnly)
    {
        _theme = theme;
        _badge = badge;
        _heading = heading;
        _body = body;
        _errorOnly = errorOnly;

        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterParent;
        ShowInTaskbar = false;
        TopMost = true;
        DoubleBuffered = true;
        KeyPreview = true;
        BackColor = theme.Back;
        ForeColor = theme.Fore;

        int w = 360;
        using var cf = new Font("Consolas", 12f, FontStyle.Regular, GraphicsUnit.Pixel);
        var measured = TextRenderer.MeasureText(body, cf, new Size(w - 52, 220), TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPrefix);
        int boxH = Math.Clamp(measured.Height + 20, 44, 150);
        int h = 64 + boxH + 56;
        ClientSize = new Size(w, h);

        int btnY = h - 46;
        if (errorOnly)
        {
            var okBtn = new WidgetDialogButton("OK", true, theme) { Location = new Point(w - 110, btnY) };
            okBtn.Click += (_, _) => { DialogResult = DialogResult.OK; Close(); };
            Controls.Add(okBtn);
        }
        else
        {
            var cancelBtn = new WidgetDialogButton(theme.LCancel, false, theme) { Location = new Point(w - 212, btnY) };
            cancelBtn.Click += (_, _) => { DialogResult = DialogResult.Cancel; Close(); };
            var runBtn = new WidgetDialogButton("▶  " + theme.LCmdRunBtn, true, theme) { Location = new Point(w - 110, btnY) };
            runBtn.Click += (_, _) => { DialogResult = DialogResult.Yes; Close(); };
            Controls.Add(cancelBtn);
            Controls.Add(runBtn);
        }

        KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Escape) { DialogResult = DialogResult.Cancel; Close(); }
            else if (e.KeyCode == Keys.Enter) { DialogResult = errorOnly ? DialogResult.OK : DialogResult.Yes; Close(); }
        };
        MouseDown += (_, e) => { if (e.Button == MouseButtons.Left && e.Y < 48) { _dragging = true; _dragStart = e.Location; } };
        MouseMove += (_, e) => { if (_dragging) Location = new Point(Left + e.X - _dragStart.X, Top + e.Y - _dragStart.Y); };
        MouseUp += (_, _) => _dragging = false;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        try
        {
            int round = NativeMethods.DWMWCP_ROUND;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));
            int dark = _theme.Dark ? 1 : 0;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
        }
        catch { }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(_theme.Back);

        // Outer border
        using (var bp = new Pen(_theme.Border, 1f))
            g.DrawRectangle(bp, 0, 0, Width - 1, Height - 1);

        // Badge pill
        var badgeAccent = _errorOnly ? Color.FromArgb(239, 68, 68) : _theme.Accent;
        using var bf = new Font("Consolas", 11f, FontStyle.Bold, GraphicsUnit.Pixel);
        var bsz = TextRenderer.MeasureText(_badge, bf, Size.Empty, TextFormatFlags.NoPadding);
        var badgeRect = new RectangleF(16, 16, bsz.Width + 16, 22);
        using (var path = WidgetDrawUtil.RoundedRect(badgeRect, 11f))
        using (var br = new SolidBrush(WidgetDrawUtil.Mix(_theme.Back, badgeAccent, 0.22)))
        using (var pen = new Pen(WidgetDrawUtil.Mix(_theme.Back, badgeAccent, 0.55), 1f))
        {
            g.FillPath(br, path);
            g.DrawPath(pen, path);
        }
        TextRenderer.DrawText(g, _badge, bf, Rectangle.Round(badgeRect), WidgetDrawUtil.Mix(_theme.Fore, badgeAccent, 0.55),
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);

        // Heading
        using var hf = new Font("Segoe UI Semibold", 13.5f, FontStyle.Regular, GraphicsUnit.Pixel);
        int hx = (int)badgeRect.Right + 10;
        TextRenderer.DrawText(g, _heading, hf, new Rectangle(hx, 15, Width - hx - 16, 24), _theme.Fore,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);

        // Code / preview box
        int boxY = 50;
        int boxH = Height - 50 - 56;
        var boxRect = new RectangleF(16, boxY, Width - 32, Math.Max(36, boxH));
        var boxFill = _theme.Dark ? WidgetDrawUtil.Mix(_theme.Back, Color.Black, 0.28) : WidgetDrawUtil.Mix(_theme.Back, Color.Black, 0.04);
        using (var path = WidgetDrawUtil.RoundedRect(boxRect, 8f))
        using (var br = new SolidBrush(boxFill))
        using (var pen = new Pen(_theme.Border, 1f))
        {
            g.FillPath(br, path);
            g.DrawPath(pen, path);
        }
        using var cf = new Font("Consolas", 12f, FontStyle.Regular, GraphicsUnit.Pixel);
        TextRenderer.DrawText(g, _body, cf, new Rectangle(26, boxY + 8, Width - 52, Math.Max(20, boxH - 16)), _theme.Fore,
            TextFormatFlags.Left | TextFormatFlags.Top | TextFormatFlags.WordBreak | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
    }

    public static bool ConfirmRun(IWin32Window owner, WidgetTheme theme, string kind, string preview)
    {
        var heading = (theme.LCmdRunTitle ?? "Run {kind}").Replace("{kind}", "/" + kind);
        using var dlg = new WidgetConfirmDialog(theme, "▶ /" + kind, heading, preview, false);
        return dlg.ShowDialog(owner) == DialogResult.Yes;
    }

    public static void ShowError(IWin32Window owner, WidgetTheme theme, string message)
    {
        using var dlg = new WidgetConfirmDialog(theme, "⚠", "Byte Notes", message, true);
        dlg.ShowDialog(owner);
    }
}

internal sealed class WidgetSlashItem
{
    public string Trigger = "";
    public string[] Aliases = Array.Empty<string>();
    public string LabelEn = "";
    public string LabelTr = "";
    public Func<bool, string> BuildInsert = _ => "";
    public int CursorOffset;
}

/// <summary>Theme-matched floating "/" slash command popup for desktop widgets (strictly non-activating via SetWindowPos + MA_NOACTIVATE).</summary>
internal sealed class WidgetSlashMenu : Form
{
    private const int WS_EX_TOPMOST = 0x00000008;
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int WS_EX_NOACTIVATE = 0x08000000;
    private const int WM_MOUSEACTIVATE = 0x0021;
    private const int MA_NOACTIVATE = 3;
    private static readonly IntPtr HWND_TOPMOST = new(-1);
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_SHOWWINDOW = 0x0040;
    private const uint SWP_HIDEWINDOW = 0x0080;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOZORDER = 0x0004;

    [System.Runtime.InteropServices.DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    private const int RowH = 27;
    private const int MaxVisible = 7;
    private const int Pad = 5;
    private WidgetTheme _theme = new();
    private List<WidgetSlashItem> _items = new();
    private int _selected;
    private int _scrollOffset;
    private bool _shown;
    private string _lastQuery = "";

    public event Action<WidgetSlashItem>? ItemPicked;
    public int ItemCount => _items.Count;
    public bool IsShown => _shown;

    protected override bool ShowWithoutActivation => true;
    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST;
            return cp;
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_MOUSEACTIVATE) { m.Result = (IntPtr)MA_NOACTIVATE; return; }
        base.WndProc(ref m);
    }

    public WidgetSlashMenu()
    {
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        DoubleBuffered = true;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);

        MouseMove += (_, e) =>
        {
            int idx = _scrollOffset + (e.Y - Pad) / RowH;
            if (idx >= 0 && idx < _items.Count && idx != _selected) { _selected = idx; Invalidate(); }
        };
        MouseDown += (_, e) =>
        {
            if (e.Button != MouseButtons.Left) return;
            int idx = _scrollOffset + (e.Y - Pad) / RowH;
            if (idx >= 0 && idx < _items.Count)
            {
                _selected = idx;
                AcceptSelected();
            }
        };
        MouseWheel += (_, e) =>
        {
            if (_items.Count <= MaxVisible) return;
            int step = e.Delta > 0 ? -1 : 1;
            _scrollOffset = Math.Clamp(_scrollOffset + step, 0, Math.Max(0, _items.Count - MaxVisible));
            Invalidate();
        };
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyDwm();
    }

    private void ApplyDwm()
    {
        if (!IsHandleCreated) return;
        try
        {
            int round = NativeMethods.DWMWCP_ROUND;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));
            int dark = _theme.Dark ? 1 : 0;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
            int border = _theme.Border.R | (_theme.Border.G << 8) | (_theme.Border.B << 16);
            NativeMethods.DwmSetWindowAttribute(Handle, 34, ref border, sizeof(int));
        }
        catch { }
    }

    public void ShowFor(WidgetTheme theme, List<WidgetSlashItem> items, Point anchorScreen, int lineHeight, string query = "")
    {
        _theme = theme;
        _items = items;
        if (_items.Count == 0) { HideNoActivate(); return; }
        if (!_shown || !string.Equals(_lastQuery, query, StringComparison.OrdinalIgnoreCase))
        {
            _selected = 0;
            _scrollOffset = 0;
            _lastQuery = query;
        }
        else
        {
            _selected = Math.Clamp(_selected, 0, _items.Count - 1);
            _scrollOffset = Math.Clamp(_scrollOffset, 0, Math.Max(0, _items.Count - MaxVisible));
        }
        if (!IsHandleCreated) CreateHandle();
        int vis = Math.Min(MaxVisible, _items.Count);
        int w = 242;
        int h = vis * RowH + Pad * 2;
        var wa = Screen.FromPoint(anchorScreen).WorkingArea;
        int x = Math.Clamp(anchorScreen.X, wa.Left + 4, Math.Max(wa.Left + 4, wa.Right - w - 4));
        int y = anchorScreen.Y + lineHeight + 4;
        if (y + h > wa.Bottom - 4) y = Math.Max(wa.Top + 4, anchorScreen.Y - h - 4);
        BackColor = theme.Back;
        ApplyDwm();
        SetWindowPos(Handle, HWND_TOPMOST, x, y, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        _shown = true;
        Invalidate();
    }

    public void HideNoActivate()
    {
        if (!_shown && !Visible) return;
        _shown = false;
        _lastQuery = "";
        if (IsHandleCreated)
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_HIDEWINDOW);
        else if (Visible)
            Hide();
    }

    public void MoveSelection(int delta)
    {
        if (_items.Count == 0) return;
        _selected = (_selected + delta + _items.Count) % _items.Count;
        if (_selected < _scrollOffset) _scrollOffset = _selected;
        else if (_selected >= _scrollOffset + MaxVisible) _scrollOffset = _selected - MaxVisible + 1;
        Invalidate();
    }

    public void AcceptSelected()
    {
        if (_selected < 0 || _selected >= _items.Count) return;
        var picked = _items[_selected];
        HideNoActivate();
        ItemPicked?.Invoke(picked);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        var bg = _theme.Dark ? WidgetDrawUtil.Mix(_theme.Back, Color.Black, 0.14) : _theme.Back;
        g.Clear(bg);
        using (var bp = new Pen(_theme.Border, 1f))
            g.DrawRectangle(bp, 0, 0, Width - 1, Height - 1);

        bool tr = _theme.Lang == "tr";
        using var tf = new Font("Consolas", 11.5f, FontStyle.Bold, GraphicsUnit.Pixel);
        using var lf = new Font("Segoe UI", 11f, FontStyle.Regular, GraphicsUnit.Pixel);
        int vis = Math.Min(MaxVisible, _items.Count - _scrollOffset);
        for (int i = 0; i < vis; i++)
        {
            int idx = _scrollOffset + i;
            var it = _items[idx];
            var rowRect = new Rectangle(Pad, Pad + i * RowH, Width - Pad * 2, RowH - 2);
            bool sel = idx == _selected;
            if (sel)
            {
                using var path = WidgetDrawUtil.RoundedRect(new RectangleF(rowRect.X, rowRect.Y, rowRect.Width, rowRect.Height), 6f);
                using var sbr = new SolidBrush(WidgetDrawUtil.Mix(bg, _theme.Accent, 0.24));
                g.FillPath(sbr, path);
            }
            var trigCol = sel ? _theme.Accent : WidgetDrawUtil.Mix(_theme.Fore, _theme.Accent, 0.45);
            TextRenderer.DrawText(g, it.Trigger, tf, new Rectangle(rowRect.X + 8, rowRect.Y, 92, rowRect.Height), trigCol,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            string desc = tr ? it.LabelTr : it.LabelEn;
            TextRenderer.DrawText(g, desc, lf, new Rectangle(rowRect.X + 102, rowRect.Y, rowRect.Width - 108, rowRect.Height), sel ? _theme.Fore : _theme.Muted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
        }
    }
}

/// <summary>Borderless, rounded, draggable/resizable desktop window that shows one note and lets you edit it.
/// The title scrolls away with the text; double-click the title (or the empty frame) to open the note in the app.</summary>
internal sealed class NoteWidgetForm : Form
{
    private const int GRIP = 8;
    private const int PAD_X = 6;          // editor inset inside the viewport
    private const int WM_NCLBUTTONDBLCLK = 0x00A3;
    public WidgetRecord Record { get; }
    private readonly string _appDataRoot;
    private WidgetTheme _theme = new();
    private string _title = "";
    private bool _missing, _readOnly, _settingText, _useCustomBg, _editingCustomBg, _pickingColor;
    private int _scroll, _titleH, _attH, _remH, _tlH, _contentH, _gutterW;
    private List<(string name, string kind)> _attachments = new();
    private readonly List<Rectangle> _attRects = new();
    private List<(string text, string when, bool urgent)> _reminders = new();
    private readonly List<Rectangle> _remRects = new();
    private List<WidgetTimelineItem> _timelines = new();
    private readonly List<Rectangle> _tlRects = new();
    private bool _tlUrgent;
    private int _tlPhase;
    private readonly System.Windows.Forms.Timer _tlPulseTimer = new() { Interval = 75 };
    private readonly System.Windows.Forms.Timer _weatherTimer = new() { Interval = 5 * 60 * 1000 };
    private DateTime _lastLocalEdit = DateTime.MinValue;
    private bool _dirty;
    private string _syncedText = "";
    private string _runsSig = "";
    private string _fontFamily = "Segoe UI";
    private float _fontPx = 15f;
    private bool _formatted;
    private Font? _ownedFont;
    private string _bgCachedKey = "";
    private string _bgCachedSrcKey = "";
    private Image? _bgSrcImage;
    private Bitmap? _bgComposite;
    private Color _bgAvgColor = Color.FromArgb(30, 34, 41);
    private readonly WidgetViewport _view = new();
    private readonly WidgetEditor _editor = new();
    private readonly RichTextBox _scanBox = new() { Multiline = true, WordWrap = false, DetectUrls = false };
    private readonly TextBox _titleEditor = new() { BorderStyle = BorderStyle.None, Visible = false };
    private readonly System.Windows.Forms.Timer _editTimer = new() { Interval = 700 };
    private readonly ContextMenuStrip _menu = new();
    private readonly WidgetLineRulePicker _lineRulePicker = new();
    private readonly ToolStripControlHost _lineRulePickerHost;
    private readonly WidgetBgPickerPanel _bgPicker = new();
    private readonly ToolStripControlHost _bgPickerHost;
    private readonly ToolStripMenuItem _miRunCmd = new(), _miOpen = new(), _miRename = new(), _miChange = new(), _miNew = new(), _miShowTitle = new(), _miLineNumbers = new(), _miResetBg = new(), _miTop = new(), _miClose = new();
    private readonly List<Control> _cmdButtons = new();
    private (string kind, string command)? _ctxCmd;
    private readonly WidgetFormatBar _formatBar = new();
    private readonly WidgetSlashMenu _slashMenu = new();
    private int _slashStart = -1;
    private int _slashDismissedAt = -1;
    private string _rawTitle = "";
    private bool _editingTitle;

    private string EffectiveBgStyle => !string.IsNullOrEmpty(Record.BgStyleOverride)
        ? Record.BgStyleOverride!
        : (!string.IsNullOrEmpty(_theme.BgStyle) ? _theme.BgStyle : (_useCustomBg ? "custom" : "acrylic"));
    private bool WantsVisualComposite => EffectiveBgStyle == "seasonal" || EffectiveBgStyle == "matrix" || EffectiveBgStyle == "custom";
    private bool HasCustomBg => _bgComposite != null && WantsVisualComposite;

    public event Action<NoteWidgetForm>? OpenRequested, ChangeRequested, NewRequested, CloseRequested, LayoutChangedByUser, CustomizationChanged;
    public event Action<NoteWidgetForm, string, List<object[]>, List<object[]>>? EditRequested;
    public event Action<NoteWidgetForm, string>? RenameRequested;

    public NoteWidgetForm(WidgetRecord rec, string appDataRoot)
    {
        Record = rec;
        _appDataRoot = appDataRoot;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        MaximizeBox = false;
        MinimizeBox = false;
        StartPosition = FormStartPosition.Manual;
        MinimumSize = new Size(180, 110);
        Bounds = new Rectangle(rec.X, rec.Y, Math.Max(180, rec.W), Math.Max(110, rec.H));
        TopMost = rec.TopMost;
        DoubleBuffered = true;
        SetStyle(ControlStyles.ResizeRedraw | ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
        Text = "Byte Notes Widget";
        KeyPreview = true;

        _lineRulePickerHost = new ToolStripControlHost(_lineRulePicker) { AutoSize = false, Size = _lineRulePicker.Size };
        _lineRulePicker.ModePicked += mode =>
        {
            _menu.Close();
            Record.LineRuleStyleOverride = mode;
            CustomizationChanged?.Invoke(this);
        };
        _bgPickerHost = new ToolStripControlHost(_bgPicker) { AutoSize = false, Size = _bgPicker.Size };
        _bgPicker.BackgroundPicked += OnBgPicked;

        _miRunCmd.Click += (_, _) => { if (_ctxCmd.HasValue) RunWidgetCommand(_ctxCmd.Value.kind, _ctxCmd.Value.command); };
        _miOpen.Click += (_, _) => OpenRequested?.Invoke(this);
        _miRename.Click += (_, _) => BeginTitleEdit();
        _miChange.Click += (_, _) => ChangeRequested?.Invoke(this);
        _miNew.Click += (_, _) => NewRequested?.Invoke(this);
        _miShowTitle.Click += (_, _) => { Record.ShowTitleOverride = !_theme.ShowTitle; CustomizationChanged?.Invoke(this); };
        _miLineNumbers.Click += (_, _) => { Record.ShowLineNumbersOverride = !_theme.ShowLineNumbers; CustomizationChanged?.Invoke(this); };
        _miResetBg.Click += (_, _) =>
        {
            if (!string.IsNullOrEmpty(Record.CustomBgPath))
            {
                try { if (File.Exists(Record.CustomBgPath)) File.Delete(Record.CustomBgPath); } catch { }
            }
            Record.BgStyleOverride = null;
            Record.CustomBgPath = null;
            Record.ThemeMode = null;
            Record.OpacityOverride = null;
            Record.FontSizeOverride = null;
            Record.ShowTitleOverride = null;
            Record.ShowLineNumbersOverride = null;
            Record.LineRuleStyleOverride = null;
            CustomizationChanged?.Invoke(this);
        };
        _miTop.Click += (_, _) => { TopMost = !TopMost; Record.TopMost = TopMost; UpdateMenuTexts(); LayoutChangedByUser?.Invoke(this); };
        _miClose.Click += (_, _) => CloseRequested?.Invoke(this);
        _tlPulseTimer.Tick += (_, _) => { if (!_tlUrgent || !Visible) { _tlPulseTimer.Stop(); return; } _tlPhase = (_tlPhase + 1) % 36; _view.Invalidate(new Rectangle(0, Math.Max(0, _titleH + _attH + _remH - _scroll), _view.ClientSize.Width, _tlH + 4)); };
        _weatherTimer.Tick += (_, _) => { if (Visible) RefreshCommandButtons(forceWeather: true); };
        Shown += (_, _) => { LayoutAll(); };
        _menu.Items.AddRange(new ToolStripItem[] {
            _miRunCmd,
            _miOpen, _miRename, _miChange, _miNew,
            new ToolStripSeparator(),
            _miShowTitle, _miLineNumbers, _lineRulePickerHost,
            new ToolStripSeparator(),
            _bgPickerHost, _miResetBg,
            new ToolStripSeparator(),
            _miTop, _miClose
        });
        _menu.Opening += (_, _) => PrepareContextMenu();
        ModernTrayMenu.Apply(_menu, true);
        ContextMenuStrip = _menu;
        UpdateMenuTexts();

        _formatBar.StyleClicked += st => { ToggleSelectionStyle(st); UpdateFormatBar(); };
        _formatBar.SizeStepClicked += delta => { StepSelectionFontSize(delta); UpdateFormatBar(); };
        _formatBar.ExactSizeSelected += px => { SetSelectionFontSizePx(px); UpdateFormatBar(); };
        _formatBar.ColorClicked += c => { ApplySelectionColor(c); UpdateFormatBar(); };
        _formatBar.ColorWheelClicked += PickSelectionColorDialog;
        _formatBar.ClearClicked += () => { ClearSelectionFormatting(); UpdateFormatBar(); };

        _titleEditor.KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Enter) { e.Handled = true; e.SuppressKeyPress = true; CommitTitleEdit(true); }
            else if (e.KeyCode == Keys.Escape) { e.Handled = true; e.SuppressKeyPress = true; CommitTitleEdit(false); }
        };
        _titleEditor.LostFocus += (_, _) => CommitTitleEdit(true);

        _view.ContextMenuStrip = _menu;
        _view.PaintTitle = PaintTitle;
        _view.MouseDown += OnViewportMouseDown;
        _view.MouseWheel += (_, e) => ScrollBy(-e.Delta);
        _editor.ContextMenuStrip = _menu;
        _editor.FormatShortcutPressed += st => { ToggleSelectionStyle(st); UpdateFormatBar(); };
        _editor.MouseWheel += (_, e) => { ScrollBy(-e.Delta); HideFormatBar(); _slashMenu.HideNoActivate(); };
        _editor.MouseDown += (_, e) => { if (e.Button == MouseButtons.Left) HideFormatBar(); };
        _editor.ContentsResized += (_, _) => LayoutEditor();
        _editor.SelectionChanged += (_, _) =>
        {
            if (_settingText) return;
            EnsureCaretVisible();
            if (_editor.SelectionLength <= 0) HideFormatBar();
            CheckSlashTrigger();
        };
        _editor.MouseUp += (_, _) => { if (!_settingText && IsHandleCreated) BeginInvoke(new Action(UpdateFormatBar)); };
        _editor.KeyUp += (_, _) => { if (!_settingText) UpdateFormatBar(); };
        _slashMenu.ItemPicked += ApplySlashItem;
        _editor.KeyDown += (_, e) =>
        {
            if (_slashMenu.IsShown && !_missing)
            {
                if (e.KeyCode == Keys.Down) { e.Handled = true; e.SuppressKeyPress = true; _slashMenu.MoveSelection(1); return; }
                if (e.KeyCode == Keys.Up) { e.Handled = true; e.SuppressKeyPress = true; _slashMenu.MoveSelection(-1); return; }
                if (e.KeyCode == Keys.Enter || e.KeyCode == Keys.Tab) { e.Handled = true; e.SuppressKeyPress = true; _slashMenu.AcceptSelected(); return; }
                if (e.KeyCode == Keys.Escape) { e.Handled = true; e.SuppressKeyPress = true; _slashDismissedAt = _slashStart; _slashMenu.HideNoActivate(); return; }
            }
            if (e.Control && e.KeyCode == Keys.Enter && !_missing)
            {
                var found = FindCommandAtCaret();
                if (found.HasValue)
                {
                    e.Handled = true;
                    e.SuppressKeyPress = true;
                    RunWidgetCommand(found.Value.kind, found.Value.command);
                }
            }
        };
        _editor.TextChanged += (_, _) => { _slashDismissedAt = -1; OnEditorTextChanged(); RefreshCommandButtons(); CheckSlashTrigger(); };
        _editor.LostFocus += (_, _) =>
        {
            if (!_pickingColor) HideFormatBar();
            if (!_slashMenu.IsShown || !_slashMenu.Bounds.Contains(Cursor.Position)) _slashMenu.HideNoActivate();
            FlushEdit();
            if (HasCustomBg && _editingCustomBg)
            {
                _editingCustomBg = false;
                _editor.Visible = false;
                LayoutEditor();
                _view.Invalidate();
            }
        };
        _editTimer.Tick += (_, _) => FlushEdit();
        _view.Controls.Add(_titleEditor);
        _view.Controls.Add(_editor);
        Controls.Add(_view);

        ResizeEnd += (_, _) => SaveBounds();
        Move += (_, _) => { HideFormatBar(); _slashMenu.HideNoActivate(); if (Visible) SaveBounds(); };
        Resize += (_, _) => { HideFormatBar(); _slashMenu.HideNoActivate(); EnsureCustomBgComposite(); LayoutAll(); };
        LayoutAll();
    }

    private void SaveBounds()
    {
        if (WindowState != FormWindowState.Normal) return;
        Record.X = Left; Record.Y = Top; Record.W = Width; Record.H = Height;
        LayoutChangedByUser?.Invoke(this);
    }

    private void UpdateMenuTexts()
    {
        _miOpen.Text = _theme.LOpen;
        _miRename.Text = _theme.LRename;
        _miRename.Enabled = !_readOnly && !_missing;
        _miChange.Text = _theme.LChange;
        _miNew.Text = _theme.LNew;
        _miShowTitle.Text = (_theme.ShowTitle ? "✓  " : "") + _theme.LShowTitle;
        _miLineNumbers.Text = (_theme.ShowLineNumbers ? "✓  " : "") + _theme.LLineNumbers;
        _miResetBg.Text = _theme.LResetCustomize;
        _miResetBg.Available = !string.IsNullOrEmpty(Record.BgStyleOverride) || Record.ShowTitleOverride.HasValue || Record.ShowLineNumbersOverride.HasValue || !string.IsNullOrEmpty(Record.LineRuleStyleOverride);
        _miTop.Text = (TopMost ? "✓  " : "") + _theme.LOnTop;
        _miClose.Text = _theme.LClose;
    }

    private void PrepareContextMenu()
    {
        HideFormatBar();
        _slashMenu.HideNoActivate();
        UpdateMenuTexts();
        _ctxCmd = FindCommandAtCaret() ?? FindFirstCommand();
        if (_ctxCmd.HasValue && !_missing)
        {
            var preview = _ctxCmd.Value.command.Split('\n')[0].Trim();
            if (preview.Length > 28) preview = preview.Substring(0, 28) + "…";
            _miRunCmd.Text = $"▶ /{_ctxCmd.Value.kind} {preview}";
            _miRunCmd.Available = true;
        }
        else
        {
            _miRunCmd.Available = false;
        }
        ModernTrayMenu.SetTheme(_menu, _theme.Dark);
        _lineRulePicker.Configure(_theme, Record.LineRuleStyleOverride ?? _theme.LineRuleStyle);
        _bgPicker.Configure(_theme, Record.BgStyleOverride ?? _theme.BgStyle);
    }

    private static readonly WidgetSlashItem[] SlashItems = new[]
    {
        new WidgetSlashItem { Trigger = "/cmd", LabelEn = "Command line", LabelTr = "Komut satırı", BuildInsert = _ => "/cmd " },
        new WidgetSlashItem { Trigger = "/ps1", Aliases = new[] { "/powershell" }, LabelEn = "PowerShell", LabelTr = "PowerShell", BuildInsert = _ => "/ps1 " },
        new WidgetSlashItem { Trigger = "/bat", LabelEn = "Batch script", LabelTr = "Batch betiği", BuildInsert = _ => "/bat " },
        new WidgetSlashItem { Trigger = "/run", Aliases = new[] { "/calistir" }, LabelEn = "Run app/URL", LabelTr = "Çalıştır", BuildInsert = _ => "/run " },
        new WidgetSlashItem { Trigger = "/reg", Aliases = new[] { "/registry" }, LabelEn = "Registry (.reg)", LabelTr = "Kayıt defteri", BuildInsert = _ => "/reg " },
        new WidgetSlashItem
        {
            Trigger = "/timeline", Aliases = new[] { "/zamançizelgesi", "/zamancizelgesi" },
            LabelEn = "Timeline", LabelTr = "Zaman çizelgesi",
            BuildInsert = tr =>
            {
                var now = DateTime.Today;
                var end = now.AddMonths(1);
                var lbl = tr ? "İş" : "Task";
                var cmd = tr ? "/zamançizelgesi" : "/timeline";
                return $"{cmd} (\"{lbl}\" \"{now:dd.MM.yyyy}\" \"{end:dd.MM.yyyy}\")";
            }
        },
        new WidgetSlashItem { Trigger = "/weather", Aliases = new[] { "/hava" }, LabelEn = "Weather", LabelTr = "Hava durumu", BuildInsert = _ => "/weather Istanbul @41.0082,28.9784" },
        new WidgetSlashItem { Trigger = "/calc", Aliases = new[] { "/hesap" }, LabelEn = "Calculator", LabelTr = "Hesap makinesi", BuildInsert = _ => "/calc " },
        new WidgetSlashItem { Trigger = "/todo", LabelEn = "Checklist", LabelTr = "Görev maddesi", BuildInsert = _ => "- [ ] " },
        new WidgetSlashItem { Trigger = "/code", LabelEn = "Code block", LabelTr = "Kod bloğu", BuildInsert = _ => "```\n\n```", CursorOffset = -4 },
        new WidgetSlashItem { Trigger = "/h1", LabelEn = "Heading 1", LabelTr = "Başlık 1", BuildInsert = _ => "# " },
        new WidgetSlashItem { Trigger = "/h2", LabelEn = "Heading 2", LabelTr = "Başlık 2", BuildInsert = _ => "## " },
        new WidgetSlashItem { Trigger = "/quote", LabelEn = "Quote", LabelTr = "Alıntı", BuildInsert = _ => "> " },
        new WidgetSlashItem { Trigger = "/hr", LabelEn = "Divider", LabelTr = "Ayırıcı çizgi", BuildInsert = _ => "\n---\n" },
        new WidgetSlashItem { Trigger = "/date", LabelEn = "Today's date", LabelTr = "Bugünün tarihi", BuildInsert = _ => DateTime.Today.ToString("yyyy-MM-dd") }
    };

    private void CheckSlashTrigger()
    {
        if (_settingText || _readOnly || _missing || !_editor.Focused) { _slashMenu.HideNoActivate(); return; }
        int caret = _editor.SelectionStart;
        if (_editor.SelectionLength > 0 || caret <= 0) { _slashMenu.HideNoActivate(); return; }
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        if (caret > text.Length) caret = text.Length;
        int lineStart = text.LastIndexOf('\n', Math.Max(0, caret - 1));
        lineStart = lineStart < 0 ? 0 : lineStart + 1;
        var before = text.Substring(lineStart, caret - lineStart);
        var m = Regex.Match(before, @"(?:^|[ \t])(/[a-zçğıöşü0-9]*)$", RegexOptions.IgnoreCase);
        if (!m.Success) { _slashMenu.HideNoActivate(); _slashStart = -1; _slashDismissedAt = -1; return; }
        string q = m.Groups[1].Value.ToLowerInvariant();
        _slashStart = lineStart + m.Groups[1].Index;
        if (_slashDismissedAt == _slashStart) return;
        var matched = SlashItems.Where(it =>
            it.Trigger.StartsWith(q, StringComparison.OrdinalIgnoreCase) ||
            it.Aliases.Any(a => a.StartsWith(q, StringComparison.OrdinalIgnoreCase)))
            .OrderByDescending(it => it.Trigger.StartsWith(q, StringComparison.OrdinalIgnoreCase) ? 1 : 0)
            .ToList();
        if (matched.Count == 0) { _slashMenu.HideNoActivate(); return; }
        try
        {
            // Use _slashStart (strictly < TextLength) because RichTextBox.GetPositionFromCharIndex(TextLength)
            // returns (0,0) when typing at the end of the note.
            int anchorIdx = Math.Clamp(_slashStart, 0, Math.Max(0, _editor.TextLength - 1));
            var pt = _editor.GetPositionFromCharIndex(anchorIdx);
            var screenPt = _editor.PointToScreen(pt);
            _slashMenu.ShowFor(_theme, matched, screenPt, Math.Max(16, _editor.Font.Height), q);
        }
        catch { _slashMenu.HideNoActivate(); }
    }

    private void ApplySlashItem(WidgetSlashItem item)
    {
        if (_readOnly || _missing) return;
        int caret = _editor.SelectionStart;
        int start = (_slashStart >= 0 && _slashStart <= caret) ? _slashStart : caret;
        string ins = item.BuildInsert(_theme.Lang == "tr");
        _editor.Select(start, Math.Max(0, caret - start));
        _editor.SelectedText = ins;
        if (item.CursorOffset != 0)
        {
            int nextPos = Math.Clamp(_editor.SelectionStart + item.CursorOffset, 0, _editor.TextLength);
            _editor.Select(nextPos, 0);
        }
        _slashStart = -1;
        _editor.Focus();
    }

    private static readonly System.Text.RegularExpressions.Regex CmdLineRx =
        new(@"^[ \t]*/(cmd|bat|ps1|run|reg|registry)(?:[ \t]+(.*))?$", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);

    private List<(string kind, string command, int slashOffset, int prefixLen)> ParseWidgetCommands()
    {
        var list = new List<(string, string, int, int)>();
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n');
        var starts = new int[lines.Length];
        int off = 0;
        for (int i = 0; i < lines.Length; i++) { starts[i] = off; off += lines[i].Length + 1; }
        bool fence = false;
        for (int i = 0; i < lines.Length && list.Count < 20; i++)
        {
            var trimmed = lines[i].TrimStart();
            if (trimmed.StartsWith("```") || trimmed.StartsWith("~~~")) { fence = !fence; continue; }
            if (fence) continue;
            var m = CmdLineRx.Match(lines[i]);
            if (!m.Success) continue;
            var rawKind = m.Groups[1].Value.ToLowerInvariant();
            var kind = rawKind == "registry" ? "reg" : rawKind;
            var rest = (m.Groups[2].Value ?? "").Trim();
            string cmd = rest;
            if (string.IsNullOrEmpty(rest))
            {
                int j = i + 1;
                while (j < lines.Length && !string.IsNullOrWhiteSpace(lines[j]) && !CmdLineRx.IsMatch(lines[j])) j++;
                cmd = string.Join("\n", lines.Skip(i + 1).Take(j - i - 1)).Trim();
                if (string.IsNullOrEmpty(cmd)) continue;
            }
            int slashIdx = starts[i] + lines[i].IndexOf('/');
            list.Add((kind, cmd, slashIdx, 1 + rawKind.Length));
        }
        return list;
    }

    private (string kind, string command)? FindCommandAtCaret()
    {
        var cmds = ParseWidgetCommands();
        if (cmds.Count == 0) return null;
        int caret = Math.Max(0, _editor.SelectionStart);
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        int lineStart = text.LastIndexOf('\n', Math.Min(Math.Max(0, caret - 1), Math.Max(0, text.Length - 1)));
        lineStart = lineStart < 0 ? 0 : lineStart + 1;
        int lineEnd = text.IndexOf('\n', Math.Min(caret, text.Length));
        if (lineEnd < 0) lineEnd = text.Length;
        foreach (var c in cmds)
        {
            if (c.slashOffset >= lineStart && c.slashOffset <= lineEnd) return (c.kind, c.command);
        }
        return null;
    }

    private (string kind, string command)? FindFirstCommand()
    {
        var cmds = ParseWidgetCommands();
        return cmds.Count > 0 ? (cmds[0].kind, cmds[0].command) : null;
    }

    private static readonly Regex WeatherLineRx =
        new(@"^[ \t]*/weather[ \t]+(.+?)[ \t]+@(-?\d{1,3}(?:\.\d+)?),[ \t]*(-?\d{1,3}(?:\.\d+)?)[ \t]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex TimelineLineRx =
        new(@"^[ \t]*/(?:timeline|zamançizelgesi|zamancizelgesi)[ \t]+(.+)$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex TimelineItemRx =
        new(@"\(\s*[""“”']([^""“”']+)[""“”']\s+[""“”']([^""“”']+)[""“”']\s+[""“”']([^""“”']+)[""“”']\s*\)", RegexOptions.Compiled);

    private static DateTime? ParseTimelineDate(string s)
    {
        s = (s ?? "").Trim();
        var m = Regex.Match(s, @"^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$");
        if (m.Success && int.TryParse(m.Groups[1].Value, out int d) && int.TryParse(m.Groups[2].Value, out int mo) && int.TryParse(m.Groups[3].Value, out int y))
            if (mo >= 1 && mo <= 12 && d >= 1 && d <= DateTime.DaysInMonth(y, mo)) return new DateTime(y, mo, d);
        m = Regex.Match(s, @"^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$");
        if (m.Success && int.TryParse(m.Groups[1].Value, out int y2) && int.TryParse(m.Groups[2].Value, out int mo2) && int.TryParse(m.Groups[3].Value, out int d2))
            if (mo2 >= 1 && mo2 <= 12 && d2 >= 1 && d2 <= DateTime.DaysInMonth(y2, mo2)) return new DateTime(y2, mo2, d2);
        return null;
    }

    private List<WidgetTimelineItem> ParseWidgetTimelines()
    {
        var outList = new List<WidgetTimelineItem>();
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n');
        bool fence = false;
        var today = DateTime.Today;
        for (int i = 0; i < lines.Length && outList.Count < 16; i++)
        {
            var trimmed = lines[i].TrimStart();
            if (trimmed.StartsWith("```") || trimmed.StartsWith("~~~")) { fence = !fence; continue; }
            if (fence) continue;
            var lm = TimelineLineRx.Match(lines[i]);
            if (!lm.Success) continue;
            foreach (Match im in TimelineItemRx.Matches(lm.Groups[1].Value))
            {
                if (outList.Count >= 16) break;
                var start = ParseTimelineDate(im.Groups[2].Value);
                var end = ParseTimelineDate(im.Groups[3].Value);
                if (!start.HasValue || !end.HasValue) continue;
                double spanDays = Math.Max(1.0, (end.Value - start.Value).TotalDays);
                double pct = Math.Clamp((today - start.Value).TotalDays / spanDays * 100.0, 0.0, 100.0);
                int daysLeft = (int)Math.Ceiling((end.Value - today).TotalDays);
                int daysUntilStart = (int)Math.Ceiling((start.Value - today).TotalDays);
                string status;
                if (daysUntilStart > 0) status = (_theme.LTlUpcoming ?? "Starts in {n}d").Replace("{n}", daysUntilStart.ToString());
                else if (daysLeft < 0) status = _theme.LTlOverdue ?? "Ended";
                else if (daysLeft == 0) status = _theme.LTlToday ?? "Ends today!";
                else if (daysLeft == 1) status = _theme.LTlLastDay ?? "Last day!";
                else status = (_theme.LTlDaysLeft ?? "{n}d left").Replace("{n}", daysLeft.ToString());

                Color col = _theme.Accent;
                bool urgent = false, warn = false;
                if (daysLeft <= 1 && daysUntilStart <= 0) { col = Color.FromArgb(239, 68, 68); urgent = true; }
                else if (daysLeft <= 3 && daysUntilStart <= 0) { col = Color.FromArgb(239, 68, 68); warn = true; }
                else if (daysLeft <= 7 && daysUntilStart <= 0) { col = Color.FromArgb(249, 115, 22); warn = true; }
                else if (pct >= 80 && daysLeft <= 14 && daysUntilStart <= 0) { col = Color.FromArgb(245, 158, 11); warn = true; }

                outList.Add(new WidgetTimelineItem
                {
                    Label = im.Groups[1].Value.Trim(),
                    StartStr = im.Groups[2].Value.Trim(),
                    EndStr = im.Groups[3].Value.Trim(),
                    Pct = pct,
                    DaysLeft = daysLeft,
                    DaysUntilStart = daysUntilStart,
                    StatusText = status,
                    AccentColor = col,
                    Urgent = urgent,
                    Warn = warn
                });
            }
        }
        return outList;
    }

    private List<(string place, double lat, double lon, int lineStart, int lineLen)> ParseWidgetWeathers()
    {
        var list = new List<(string, double, double, int, int)>();
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n');
        int off = 0;
        bool fence = false;
        for (int i = 0; i < lines.Length && list.Count < 10; i++)
        {
            var line = lines[i];
            var trimmed = line.TrimStart();
            if (trimmed.StartsWith("```") || trimmed.StartsWith("~~~")) { fence = !fence; off += line.Length + 1; continue; }
            if (!fence)
            {
                var m = WeatherLineRx.Match(line);
                if (m.Success &&
                    double.TryParse(m.Groups[2].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out double lat) &&
                    double.TryParse(m.Groups[3].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out double lon) &&
                    lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)
                {
                    list.Add((m.Groups[1].Value.Trim(), lat, lon, off, line.Length));
                }
            }
            off += line.Length + 1;
        }
        return list;
    }

    private void RunWidgetCommand(string kind, string command)
    {
        try
        {
            var preview = command.Length > 260 ? command.Substring(0, 260) + "…" : command;
            if (!WidgetConfirmDialog.ConfirmRun(this, _theme, kind, preview)) return;
            var tempDir = Path.Combine(Path.GetTempPath(), "ByteNotes");
            MainForm.ExecuteNoteCommand(kind, command, tempDir);
        }
        catch (Exception ex)
        {
            WidgetConfirmDialog.ShowError(this, _theme, ex.Message);
        }
    }

    private void RefreshCommandButtons(bool forceWeather = false)
    {
        foreach (var b in _cmdButtons) { _view.Controls.Remove(b); b.Dispose(); }
        _cmdButtons.Clear();
        if (_missing || (HasCustomBg && !_editingCustomBg)) { _weatherTimer.Stop(); return; }
        var cover = HasCustomBg ? _bgAvgColor : _theme.Back;

        // 1. Modern rounded command pills matching desktop .cmd-run-btn.on-prefix
        var cmds = ParseWidgetCommands();
        foreach (var c in cmds)
        {
            try
            {
                var p1 = _editor.GetPositionFromCharIndex(Math.Min(c.slashOffset, Math.Max(0, _editor.TextLength - 1)));
                var p2 = _editor.GetPositionFromCharIndex(Math.Min(c.slashOffset + c.prefixLen, _editor.TextLength));
                int w = Math.Max(40, (p2.X > p1.X ? p2.X - p1.X + 6 : 46));
                int h = Math.Max(18, Math.Min(21, (int)Math.Round(_fontPx * 1.25f)));
                int x = _editor.Left + p1.X - 2;
                int y = _editor.Top + p1.Y + Math.Max(0, (_editor.Font.Height - h) / 2);
                if (y + h < 0 || y > _view.Height) continue;
                var pill = new WidgetCmdPill(c.kind, cover, _theme.Accent, _theme.Fore)
                {
                    Bounds = new Rectangle(Math.Max(2, x), y, w, h)
                };
                var capturedKind = c.kind;
                var capturedCmd = c.command;
                pill.Click += (_, _) => RunWidgetCommand(capturedKind, capturedCmd);
                _view.Controls.Add(pill);
                pill.BringToFront();
                _cmdButtons.Add(pill);
            }
            catch { }
        }

        // 2. /weather pills hiding raw coordinates and auto-refreshing every 5 minutes
        var weathers = ParseWidgetWeathers();
        if (weathers.Count > 0)
        {
            if (!_weatherTimer.Enabled) _weatherTimer.Start();
            string lang = _theme.Lang == "tr" ? "tr" : "en";
            foreach (var w in weathers)
            {
                try
                {
                    var p1 = _editor.GetPositionFromCharIndex(Math.Min(w.lineStart, Math.Max(0, _editor.TextLength - 1)));
                    int endIdx = Math.Min(w.lineStart + Math.Max(0, w.lineLen - 1), Math.Max(0, _editor.TextLength - 1));
                    var pEnd = _editor.GetPositionFromCharIndex(endIdx);
                    int lineH = Math.Max(22, _editor.Font.Height + 2);
                    int coverH = Math.Max(lineH, (pEnd.Y - p1.Y) + lineH + 4);
                    int x = _editor.Left + Math.Max(0, p1.X - 2);
                    int y = _editor.Top + p1.Y;
                    int availW = Math.Max(60, _view.ClientSize.Width - x);
                    if (y + coverH < 0 || y > _view.Height) continue;
                    var cached = WidgetWeatherCache.TryGet(w.lat, w.lon, lang);
                    string shortPlace = (w.place ?? "").Split(',')[0].Trim();
                    string text = !string.IsNullOrEmpty(shortPlace)
                        ? (cached.found ? $"{shortPlace} · {cached.text}" : $"{shortPlace} · …")
                        : (cached.found ? cached.text : "…");
                    var wp = new WidgetWeatherPill(text, cover, _theme.Fore, _theme.Dark, cached.found && cached.bad, lineH)
                    {
                        Bounds = new Rectangle(x, y, availW, coverH)
                    };
                    var cLat = w.lat; var cLon = w.lon;
                    Action refreshUi = () =>
                    {
                        if (!IsDisposed && IsHandleCreated)
                            try { BeginInvoke(new Action(() => RefreshCommandButtons(false))); } catch { }
                    };
                    wp.Click += (_, _) => WidgetWeatherCache.FetchAsync(cLat, cLon, lang, true, refreshUi);
                    if (!cached.found || cached.stale || forceWeather)
                        WidgetWeatherCache.FetchAsync(cLat, cLon, lang, forceWeather, refreshUi);
                    _view.Controls.Add(wp);
                    wp.BringToFront();
                    _cmdButtons.Add(wp);
                }
                catch { }
            }
        }
        else
        {
            _weatherTimer.Stop();
        }
    }

    private void OnBgPicked(string bgKey)
    {
        _menu.Close();
        if (bgKey == "color")
        {
            _pickingColor = true;
            try
            {
                using var dlg = new ColorDialog { FullOpen = true, Color = _theme.Back };
                if (dlg.ShowDialog(this) == DialogResult.OK)
                {
                    var c = dlg.Color;
                    Record.BgStyleOverride = $"color:#{c.R:x2}{c.G:x2}{c.B:x2}";
                    CustomizationChanged?.Invoke(this);
                }
            }
            finally { _pickingColor = false; }
            return;
        }
        if (bgKey == "custom")
        {
            _pickingColor = true;
            try
            {
                using var dlg = new OpenFileDialog
                {
                    Title = _theme.LBgCustom,
                    Filter = "Images|*.ico;*.bmp;*.jpg;*.jpeg;*.png;*.jxl;*.heic;*.heif;*.webp;*.gif;*.tif;*.tiff|All files|*.*",
                    CheckFileExists = true
                };
                if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.FileName))
                {
                    var saved = SaveLocalWidgetBgImage(dlg.FileName);
                    if (!string.IsNullOrEmpty(saved))
                    {
                        Record.CustomBgPath = saved;
                        Record.BgStyleOverride = "custom";
                        CustomizationChanged?.Invoke(this);
                    }
                    return;
                }
                bool hasLocal = !string.IsNullOrEmpty(Record.CustomBgPath) && File.Exists(Record.CustomBgPath);
                if (hasLocal || !string.IsNullOrEmpty(_theme.CustomBgBase64))
                {
                    Record.BgStyleOverride = "custom";
                    CustomizationChanged?.Invoke(this);
                }
            }
            finally { _pickingColor = false; }
            return;
        }
        Record.BgStyleOverride = bgKey;
        CustomizationChanged?.Invoke(this);
    }

    private string? SaveLocalWidgetBgImage(string srcPath)
    {
        try
        {
            var raw = File.ReadAllBytes(srcPath);
            var pngBytes = WicImageDecoder.DecodeToPng(raw);
            using var ms = new MemoryStream(pngBytes ?? raw);
            using var img = Image.FromStream(ms);
            int maxDim = 800;
            float ratio = Math.Min(1f, (float)maxDim / Math.Max(1, Math.Max(img.Width, img.Height)));
            int w = Math.Max(1, (int)Math.Round(img.Width * ratio));
            int h = Math.Max(1, (int)Math.Round(img.Height * ratio));
            using var resized = new Bitmap(w, h, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(resized))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(img, 0, 0, w, h);
            }
            Directory.CreateDirectory(_appDataRoot);
            var dest = Path.Combine(_appDataRoot, $"widget-bg-{Record.Id}.jpg");
            resized.Save(dest, ImageFormat.Jpeg);
            return dest;
        }
        catch { return null; }
    }

    private void HideFormatBar()
    {
        _formatBar.HideNoActivate();
    }

    private void UpdateFormatBar()
    {
        if (_readOnly || _missing || !_editor.Focused || _editor.SelectionLength <= 0 || !Visible || (Control.MouseButtons & MouseButtons.Left) != 0)
        {
            HideFormatBar();
            return;
        }
        try
        {
            int s0 = _editor.SelectionStart;
            int s1 = Math.Min(_editor.TextLength, s0 + _editor.SelectionLength);
            var p0 = _editor.GetPositionFromCharIndex(s0);
            var p1 = _editor.GetPositionFromCharIndex(Math.Max(s0, s1 - 1));
            int lineH = Math.Max(14, _editor.Font.Height);
            int midX = (p0.X + p1.X) / 2;
            var screenTop = _editor.PointToScreen(new Point(midX, Math.Min(p0.Y, p1.Y)));
            var screenBot = _editor.PointToScreen(new Point(midX, Math.Max(p0.Y, p1.Y) + lineH));
            var curFont = _editor.SelectionFont ?? _editor.Font;
            var curStyle = curFont?.Style ?? FontStyle.Regular;
            float basePt = Math.Max(4f, _editor.Font.SizeInPoints);
            float curPx = curFont != null ? (_fontPx * (curFont.SizeInPoints / basePt)) : _fontPx;
            _formatBar.UpdateState(_theme.Dark, curStyle, curPx);
            _formatBar.ShowAtScreenPoint(screenTop, screenBot);
        }
        catch { HideFormatBar(); }
    }

    private void StepSelectionFontSize(int delta)
    {
        if (_readOnly || _missing || _editor.SelectionLength <= 0) return;
        var baseFont = _editor.SelectionFont ?? _editor.Font;
        float basePt = Math.Max(4f, _editor.Font.SizeInPoints);
        float curPx = _fontPx * (baseFont.SizeInPoints / basePt);
        SetSelectionFontSizePx(curPx + delta);
    }

    private void SetSelectionFontSizePx(float px)
    {
        if (_readOnly || _missing || _editor.SelectionLength <= 0) return;
        var baseFont = _editor.SelectionFont ?? _editor.Font;
        float nextPx = Math.Clamp(px, 8f, 72f);
        try
        {
            using var nf = new Font(baseFont.FontFamily, nextPx, baseFont.Style, GraphicsUnit.Pixel);
            _editor.SelectionFont = nf;
        }
        catch { }
        MarkFormatDirty();
    }

    private void PickSelectionColorDialog()
    {
        if (_readOnly || _missing || _editor.SelectionLength <= 0) return;
        int selStart = _editor.SelectionStart, selLen = _editor.SelectionLength;
        _pickingColor = true;
        try
        {
            using var dlg = new ColorDialog { FullOpen = true, Color = _editor.SelectionColor };
            if (dlg.ShowDialog(this) == DialogResult.OK)
            {
                _editor.Focus();
                _editor.Select(selStart, selLen);
                ApplySelectionColor(dlg.Color);
            }
        }
        finally
        {
            _pickingColor = false;
            UpdateFormatBar();
        }
    }

    private void BeginTitleEdit()
    {
        if (_readOnly || _missing) return;
        if (!_theme.ShowTitle) { Record.ShowTitleOverride = true; CustomizationChanged?.Invoke(this); }
        _editingTitle = true;
        _scroll = 0;
        LayoutAll();
        using var tf = TitleFont();
        int th = TextRenderer.MeasureText("Ag", tf).Height + 4;
        _titleEditor.Font = TitleFont();
        _titleEditor.BackColor = HasCustomBg ? _bgAvgColor : _theme.Back;
        _titleEditor.ForeColor = _theme.Fore;
        _titleEditor.Bounds = new Rectangle(PAD_X, 3, Math.Max(40, _view.ClientSize.Width - PAD_X * 2), th);
        _titleEditor.Text = _rawTitle;
        _titleEditor.Visible = true;
        _titleEditor.BringToFront();
        _titleEditor.Focus();
        _titleEditor.SelectAll();
        _view.Invalidate();
    }

    private void CommitTitleEdit(bool save)
    {
        if (!_editingTitle) return;
        _editingTitle = false;
        var next = _titleEditor.Text.Replace("\r", "").Replace("\n", " ").Trim();
        _titleEditor.Visible = false;
        if (save && next != _rawTitle)
        {
            _rawTitle = next;
            _title = string.IsNullOrWhiteSpace(next) ? _theme.LUntitled : next;
            RenameRequested?.Invoke(this, next);
        }
        _view.Invalidate();
    }

    private void ToggleSelectionStyle(FontStyle style)
    {
        if (_readOnly || _missing) return;
        if (_editor.SelectionLength == 0 && _editor.TextLength > 0) _editor.SelectAll();
        var baseFont = _editor.SelectionFont ?? _editor.Font;
        var nextStyle = baseFont.Style ^ style;
        try
        {
            using var nf = new Font(baseFont.FontFamily, baseFont.Size, nextStyle, baseFont.Unit);
            _editor.SelectionFont = nf;
        }
        catch { }
        MarkFormatDirty();
    }

    private void ApplySelectionColor(Color color)
    {
        if (_readOnly || _missing) return;
        if (_editor.SelectionLength == 0 && _editor.TextLength > 0) _editor.SelectAll();
        _editor.SelectionColor = color;
        MarkFormatDirty();
    }

    private void ClearSelectionFormatting()
    {
        if (_readOnly || _missing) return;
        if (_editor.SelectionLength == 0 && _editor.TextLength > 0) _editor.SelectAll();
        _editor.SelectionFont = _editor.Font;
        _editor.SelectionColor = _theme.Fore;
        MarkFormatDirty();
    }

    private void MarkFormatDirty()
    {
        _dirty = true;
        _formatted = true;
        _lastLocalEdit = DateTime.UtcNow;
        _editTimer.Stop();
        _editTimer.Start();
    }

    private (List<object[]> colors, List<object[]> styles) ExtractRuns()
    {
        var colors = new List<object[]>();
        var styles = new List<object[]>();
        int total = _editor.TextLength;
        if (total <= 0) return (colors, styles);
        try
        {
            // Scan an off-screen clone loaded from _editor.Rtf so we NEVER touch _editor's live selection,
            // caret position, scroll position, or active typing format while the user is writing.
            _scanBox.Font = _editor.Font;
            _scanBox.ForeColor = _editor.ForeColor;
            _scanBox.Rtf = _editor.Rtf;
            int scanLen = _scanBox.TextLength;
            if (scanLen <= 0) return (colors, styles);

            int defArgb = _theme.Fore.ToArgb();
            float basePt = Math.Max(4f, _editor.Font.SizeInPoints);

            // Fast path: uniform unformatted text (no colors, no styles, default size)
            _scanBox.SelectAll();
            var allFont = _scanBox.SelectionFont;
            if (allFont != null && _scanBox.SelectionColor.ToArgb() == defArgb)
            {
                int allFlags = (allFont.Bold ? 1 : 0) | (allFont.Italic ? 2 : 0) | (allFont.Underline ? 4 : 0) | (allFont.Strikeout ? 8 : 0);
                float allEm = MathF.Round(Math.Clamp(allFont.SizeInPoints / basePt, 0.6f, 3f) * 100f) / 100f;
                if (allFlags == 0 && MathF.Abs(allEm - 1f) <= 0.05f)
                    return (colors, styles);
            }

            int curCStart = -1; string curCHex = "";
            int curSStart = -1; int curSFlags = 0; float curSEm = 1f;
            for (int i = 0; i < scanLen; i++)
            {
                _scanBox.Select(i, 1);
                var c = _scanBox.SelectionColor;
                string hex = (c.ToArgb() != defArgb) ? $"#{c.R:x2}{c.G:x2}{c.B:x2}" : "";
                if (hex != curCHex)
                {
                    if (!string.IsNullOrEmpty(curCHex) && curCStart >= 0) colors.Add(new object[] { curCStart, i - curCStart, curCHex });
                    curCHex = hex;
                    curCStart = string.IsNullOrEmpty(hex) ? -1 : i;
                }
                var f = _scanBox.SelectionFont ?? _editor.Font;
                int fl = (f.Bold ? 1 : 0) | (f.Italic ? 2 : 0) | (f.Underline ? 4 : 0) | (f.Strikeout ? 8 : 0);
                // Both Pixel and Point fonts convert cleanly to SizeInPoints at the current screen DPI,
                // preventing the Pixel-vs-Point mismatch that previously shrank text to ~0.75em on every edit.
                float em = MathF.Round(Math.Clamp(f.SizeInPoints / basePt, 0.6f, 3f) * 100f) / 100f;
                bool hasStyle = fl != 0 || MathF.Abs(em - 1f) > 0.05f;
                if (!hasStyle) { fl = 0; em = 1f; }
                if (fl != curSFlags || MathF.Abs(em - curSEm) > 0.02f)
                {
                    if ((curSFlags != 0 || MathF.Abs(curSEm - 1f) > 0.05f) && curSStart >= 0)
                        styles.Add(new object[] { curSStart, i - curSStart, curSFlags, Math.Round(curSEm, 2) });
                    curSFlags = fl; curSEm = em;
                    curSStart = hasStyle ? i : -1;
                }
            }
            if (!string.IsNullOrEmpty(curCHex) && curCStart >= 0) colors.Add(new object[] { curCStart, scanLen - curCStart, curCHex });
            if ((curSFlags != 0 || MathF.Abs(curSEm - 1f) > 0.05f) && curSStart >= 0)
                styles.Add(new object[] { curSStart, scanLen - curSStart, curSFlags, Math.Round(curSEm, 2) });
        }
        catch { }
        return (colors, styles);
    }

    /// <summary>True while the user is typing here, so incoming refreshes must not overwrite the text.</summary>
    private bool IsUserEditing => _dirty || _slashMenu.IsShown || (_editor.Focused && (DateTime.UtcNow - _lastLocalEdit).TotalSeconds < 3);

    public void SetData(WidgetTheme theme, string? title, string? content, bool missing, bool readOnly, bool useCustomBg = false, WidgetNoteFormat? fmt = null)
    {
        var family = missing || fmt == null ? "Segoe UI" : fmt.ResolveFamily();
        var px = Math.Clamp(theme.FontSize * (missing || fmt == null ? 1f : fmt.Scale), 8f, 72f);
        bool fontChanged = Math.Abs(px - _fontPx) > 0.01f || !string.Equals(family, _fontFamily, StringComparison.OrdinalIgnoreCase);
        _theme = theme;
        _missing = missing;
        _readOnly = missing || readOnly;
        _useCustomBg = useCustomBg;
        _attachments = (!missing && fmt != null && fmt.Attachments != null)
            ? new List<(string name, string kind)>(fmt.Attachments)
            : new List<(string name, string kind)>();
        _reminders = (!missing && fmt != null && fmt.Reminders != null)
            ? new List<(string text, string when, bool urgent)>(fmt.Reminders)
            : new List<(string text, string when, bool urgent)>();
        _rawTitle = title ?? "";
        _title = string.IsNullOrWhiteSpace(title) ? theme.LUntitled : title!;
        var text = (missing ? theme.LMissing : (content ?? "")).Replace("\r\n", "\n");
        Opacity = theme.Opacity;
        ModernTrayMenu.SetTheme(_menu, theme.Dark);
        UpdateMenuTexts();
        ApplyDwm();
        EnsureCustomBgComposite();

        if (!HasCustomBg) _editingCustomBg = false;
        bool showEditor = !HasCustomBg || _editingCustomBg;

        _settingText = true; // font/color changes can raise TextChanged on a RichTextBox
        BackColor = theme.Back;
        _view.BackColor = theme.Back;
        var targetBack = HasCustomBg ? _bgAvgColor : theme.Back;
        var targetFore = missing ? theme.Muted : theme.Fore;
        if (_editor.BackColor.ToArgb() != targetBack.ToArgb()) _editor.BackColor = targetBack;
        _editor.ReadOnly = _readOnly;
        _editor.Cursor = _readOnly ? Cursors.Arrow : Cursors.IBeam;
        _editor.Visible = showEditor;
        _editor.LineRuleStyle = missing ? "none" : (_theme.LineRuleStyle ?? "none");
        int ruleAlpha = Math.Clamp((int)Math.Round(theme.LineRuleOpacity * 255), 24, 180);
        _editor.RuleColor = Color.FromArgb(ruleAlpha, theme.Muted);
        bool editing = IsUserEditing;
        // Never mutate RichTextBox.ForeColor or RichTextBox.Font while the user is actively typing,
        // because WinForms RichTextBox sends EM_SETCHARFORMAT(SCF_ALL) which wipes all inline runs
        // and resets the caret's typing format!
        if (!editing)
        {
            if (_editor.ForeColor.ToArgb() != targetFore.ToArgb())
            {
                _editor.ForeColor = targetFore;
                _runsSig = "~";
            }
            bool needFont = fontChanged || Math.Abs(_editor.Font.Size - px) > 0.05f || !string.Equals(_editor.Font.Name, family, StringComparison.OrdinalIgnoreCase);
            if (needFont)
            {
                _fontFamily = family; _fontPx = px;
                var old = _ownedFont;
                var nf = new Font(family, px, FontStyle.Regular, GraphicsUnit.Pixel);
                _editor.Font = nf;
                // RichTextBox keeps its current font when the new one looks the same: only release a font of ours
                // that the editor no longer uses (disposing the font in use crashed with "Parameter is not valid")
                if (ReferenceEquals(_editor.Font, nf)) { _ownedFont = nf; if (old != null && !ReferenceEquals(old, nf)) old.Dispose(); }
                else nf.Dispose();
                _runsSig = "~"; // re-apply the formatting on the new font
            }
            if (_editor.Text != text)
            {
                int sel = Math.Min(_editor.SelectionStart, text.Length);
                _editor.Text = text;
                _editor.SelectionStart = sel;
                _editor.SelectionLength = 0;
            }
            _syncedText = _editor.Text;
            ApplyFormatting(missing ? null : fmt, targetFore);
        }
        _settingText = false;
        LayoutAll();
        _editor.Invalidate();
        _view.Invalidate();
        Invalidate();
    }

    // The note's formatting from the app: text colours, bold / italic / underline / strike-through and sizes
    // (runs on the plain text). Emoji are drawn by the system's emoji font like in the app.
    private void ApplyFormatting(WidgetNoteFormat? fmt, Color fore)
    {
        bool any = fmt != null && fmt.HasRuns;
        string sig = fore.ToArgb() + "|" + _editor.TextLength + "|" + _fontFamily + "|" + _fontPx + "|" + (any ? fmt!.Sig : "");
        if (sig == _runsSig) return;
        bool had = _formatted || _runsSig == "~";
        _runsSig = sig;
        _formatted = any;
        if (!any && !had) return;
        int selStart = _editor.SelectionStart, selLen = _editor.SelectionLength;
        int total = _editor.TextLength;
        _editor.SelectAll();
        _editor.SelectionFont = _editor.Font;
        _editor.SelectionColor = fore;
        if (any)
        {
            foreach (var r in fmt!.Styles)
            {
                if (r.start < 0 || r.len <= 0 || r.start >= total) continue;
                var style = FontStyle.Regular;
                if ((r.flags & 1) != 0) style |= FontStyle.Bold;
                if ((r.flags & 2) != 0) style |= FontStyle.Italic;
                if ((r.flags & 4) != 0) style |= FontStyle.Underline;
                if ((r.flags & 8) != 0) style |= FontStyle.Strikeout;
                float size = Math.Clamp(_fontPx * (r.em > 0 ? Math.Clamp(r.em, 0.6f, 3f) : 1f), 6f, 160f);
                _editor.Select(r.start, Math.Min(r.len, total - r.start));
                try { using var f = new Font(_fontFamily, size, style, GraphicsUnit.Pixel); _editor.SelectionFont = f; } catch { }
            }
            foreach (var r in fmt.Colors)
            {
                if (r.start < 0 || r.len <= 0 || r.start >= total) continue;
                Color c;
                try { c = ColorTranslator.FromHtml(r.color); } catch { continue; }
                _editor.Select(r.start, Math.Min(r.len, total - r.start));
                _editor.SelectionColor = c;
            }
        }
        int keepStart = Math.Min(selStart, total);
        int keepLen = Math.Min(selLen, Math.Max(0, total - keepStart));
        if (!_editor.Focused && keepLen >= total) { keepStart = 0; keepLen = 0; } // never leave the whole note selected
        _editor.Select(keepStart, keepLen);
    }

    // Opening a widget must not show the whole note selected (like after Ctrl+A)
    private void CollapseFullSelection()
    {
        try
        {
            int total = _editor.TextLength;
            if (total > 0 && _editor.SelectionLength >= total) _editor.Select(0, 0);
        }
        catch { }
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        CollapseFullSelection();
        BeginInvoke(new Action(CollapseFullSelection));
    }

    // Formatted text drawn straight onto the custom background (the editor itself cannot be transparent)
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    private struct RECTI { public int Left, Top, Right, Bottom; }
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    private struct FORMATRANGE { public IntPtr hdc, hdcTarget; public RECTI rc, rcPage; public int cpMin, cpMax; }
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, ref FORMATRANGE lParam);
    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint = "SendMessage")]
    private static extern IntPtr SendMessageZero(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    private const int EM_FORMATRANGE = 0x0400 + 57;

    private bool DrawFormattedText(Graphics g, Rectangle r)
    {
        if (!_formatted || !_editor.IsHandleCreated) return false;
        IntPtr hdc = IntPtr.Zero;
        try
        {
            float dx = g.DpiX, dy = g.DpiY;
            int Tx(int px) => (int)(px * 1440 / dx);
            int Ty(int px) => (int)(px * 1440 / dy);
            hdc = g.GetHdc();
            var fr = new FORMATRANGE
            {
                hdc = hdc, hdcTarget = hdc,
                rc = new RECTI { Left = Tx(r.Left), Top = Ty(r.Top), Right = Tx(r.Right), Bottom = Ty(r.Bottom) },
                rcPage = new RECTI { Left = Tx(r.Left), Top = Ty(r.Top), Right = Tx(r.Right), Bottom = Ty(r.Bottom) },
                cpMin = 0, cpMax = -1
            };
            SendMessage(_editor.Handle, EM_FORMATRANGE, (IntPtr)1, ref fr);
            SendMessageZero(_editor.Handle, EM_FORMATRANGE, IntPtr.Zero, IntPtr.Zero);
            return true;
        }
        catch { return false; }
        finally { if (hdc != IntPtr.Zero) g.ReleaseHdc(hdc); }
    }

    private void EnsureCustomBgComposite()
    {
        var effBg = EffectiveBgStyle;
        if (!WantsVisualComposite)
        {
            _bgComposite?.Dispose(); _bgComposite = null;
            _bgSrcImage?.Dispose(); _bgSrcImage = null;
            _bgCachedKey = "";
            _bgCachedSrcKey = "";
            return;
        }

        int w = Math.Max(1, ClientSize.Width);
        int h = Math.Max(1, ClientSize.Height);

        if (effBg == "seasonal" || effBg == "matrix")
        {
            _bgSrcImage?.Dispose(); _bgSrcImage = null;
            _bgCachedSrcKey = "";
            string key = $"{effBg}|{w}x{h}|{_theme.Dark}|{_theme.Season}|{_theme.Back.ToArgb()}";
            if (key == _bgCachedKey && _bgComposite != null) return;

            _bgComposite?.Dispose();
            var bmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                if (effBg == "matrix") DrawMatrixComposite(g, w, h);
                else DrawSeasonalComposite(g, w, h, _theme.Season, !_theme.Dark);
            }
            _bgAvgColor = SampleAverageColor(bmp, _theme.Back);
            _bgComposite = bmp;
            _bgCachedKey = key;
            return;
        }

        // effBg == "custom": prefer widget's local photo when user set a widget-local custom bg, else theme's (note/global) custom bg
        string? localPath = (!string.IsNullOrEmpty(Record.CustomBgPath) && File.Exists(Record.CustomBgPath))
            ? Record.CustomBgPath
            : null;
        bool useLocalFile = localPath != null && Record.BgStyleOverride == "custom";
        string srcKey = useLocalFile
            ? ("file:" + localPath + "|" + File.GetLastWriteTimeUtc(localPath!).Ticks)
            : (!string.IsNullOrEmpty(_theme.CustomBgBase64) ? ("b64:" + _theme.CustomBgBase64.GetHashCode() + ":" + _theme.CustomBgBase64.Length) : "");

        if (string.IsNullOrEmpty(srcKey))
        {
            _bgComposite?.Dispose(); _bgComposite = null;
            _bgSrcImage?.Dispose(); _bgSrcImage = null;
            _bgCachedKey = "";
            _bgCachedSrcKey = "";
            return;
        }

        if (srcKey != _bgCachedSrcKey)
        {
            _bgSrcImage?.Dispose(); _bgSrcImage = null;
            _bgCachedSrcKey = srcKey;
            try
            {
                if (useLocalFile)
                {
                    var bytes = File.ReadAllBytes(localPath!);
                    using var ms = new MemoryStream(bytes);
                    using var tmp = Image.FromStream(ms);
                    _bgSrcImage = new Bitmap(tmp);
                }
                else
                {
                    var bytes = Convert.FromBase64String(_theme.CustomBgBase64);
                    using var ms = new MemoryStream(bytes);
                    using var tmp = Image.FromStream(ms);
                    _bgSrcImage = new Bitmap(tmp);
                }
            }
            catch
            {
                _bgSrcImage = null;
            }
        }

        if (_bgSrcImage == null)
        {
            _bgComposite?.Dispose(); _bgComposite = null;
            _bgCachedKey = "";
            return;
        }

        string compKey = $"custom|{srcKey}|{w}x{h}|{_theme.CustomBgOpacity:F2}|{_theme.Back.ToArgb()}";
        if (compKey == _bgCachedKey && _bgComposite != null) return;

        _bgComposite?.Dispose();
        var cbmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(cbmp))
        {
            g.Clear(_theme.Back);
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            float scale = Math.Max((float)w / Math.Max(1, _bgSrcImage.Width), (float)h / Math.Max(1, _bgSrcImage.Height));
            int sw = Math.Max(1, (int)Math.Ceiling(_bgSrcImage.Width * scale));
            int sh = Math.Max(1, (int)Math.Ceiling(_bgSrcImage.Height * scale));
            int ox = (w - sw) / 2;
            int oy = (h - sh) / 2;
            using var ia = new ImageAttributes();
            var cm = new ColorMatrix { Matrix33 = (float)_theme.CustomBgOpacity };
            ia.SetColorMatrix(cm, ColorMatrixFlag.Default, ColorAdjustType.Bitmap);
            g.DrawImage(_bgSrcImage, new Rectangle(ox, oy, sw, sh), 0, 0, _bgSrcImage.Width, _bgSrcImage.Height, GraphicsUnit.Pixel, ia);
        }

        _bgAvgColor = SampleAverageColor(cbmp, _theme.Back);
        _bgComposite = cbmp;
        _bgCachedKey = compKey;
    }

    private static Color SampleAverageColor(Bitmap bmp, Color fallback)
    {
        int w = bmp.Width, h = bmp.Height;
        long sumR = 0, sumG = 0, sumB = 0; int samples = 0;
        for (int sy = 1; sy <= 5; sy++)
        {
            int py = Math.Clamp(h * sy / 6, 0, h - 1);
            for (int sx = 1; sx <= 5; sx++)
            {
                int px = Math.Clamp(w * sx / 6, 0, w - 1);
                var c = bmp.GetPixel(px, py);
                sumR += c.R; sumG += c.G; sumB += c.B; samples++;
            }
        }
        return samples > 0 ? Color.FromArgb((int)(sumR / samples), (int)(sumG / samples), (int)(sumB / samples)) : fallback;
    }

    private static void DrawMatrixComposite(Graphics g, int w, int h)
    {
        using (var bg = new LinearGradientBrush(new Rectangle(0, 0, w, h), Color.FromArgb(0x03, 0x0A, 0x06), Color.FromArgb(0x08, 0x1E, 0x12), 90f))
            g.FillRectangle(bg, 0, 0, w, h);

        const string chars = "01{}[]()=>λ$#";
        using var font = new Font("Consolas", 10f, FontStyle.Regular, GraphicsUnit.Pixel);
        int colW = 18;
        int cols = Math.Max(4, w / colW);
        for (int c = 0; c < cols; c++)
        {
            int seed = (c * 73 + 19) % 97;
            if (seed % 3 == 0) continue; // keep sparse so note text stays crisp
            int x = c * colW + 4;
            int headY = ((seed * 37) % Math.Max(40, h));
            int len = 6 + (seed % 7);
            for (int k = 0; k < len; k++)
            {
                int y = headY - k * 13;
                if (y < -12 || y > h) continue;
                int alpha = k == 0 ? 78 : Math.Max(14, 58 - k * 7);
                var col = k == 0 ? Color.FromArgb(alpha, 167, 243, 208) : Color.FromArgb(alpha, 52, 211, 153);
                char ch = chars[(seed + k * 5) % chars.Length];
                using var br = new SolidBrush(col);
                g.DrawString(ch.ToString(), font, br, x, y);
            }
        }
    }

    private static void DrawSeasonalComposite(Graphics g, int w, int h, string season, bool isLight)
    {
        Color topCol, midCol, botCol, glowCol, m1Col, m2Col;
        switch ((season ?? "winter").ToLowerInvariant())
        {
            case "spring":
                topCol = isLight ? Color.FromArgb(0xDB, 0xEA, 0xFE) : Color.FromArgb(0x18, 0x22, 0x38);
                midCol = isLight ? Color.FromArgb(0xFC, 0xE7, 0xF3) : Color.FromArgb(0x33, 0x29, 0x44);
                botCol = isLight ? Color.FromArgb(0xED, 0xE9, 0xFE) : Color.FromArgb(0x26, 0x1F, 0x33);
                glowCol = isLight ? Color.FromArgb(145, 255, 236, 210) : Color.FromArgb(65, 249, 168, 212);
                m1Col = isLight ? Color.FromArgb(52, 139, 92, 146) : Color.FromArgb(165, 56, 48, 84);
                m2Col = isLight ? Color.FromArgb(68, 109, 72, 128) : Color.FromArgb(205, 34, 28, 56);
                break;
            case "summer":
                topCol = isLight ? Color.FromArgb(0xBA, 0xE6, 0xFD) : Color.FromArgb(0x0F, 0x20, 0x36);
                midCol = isLight ? Color.FromArgb(0xFE, 0xF3, 0xC7) : Color.FromArgb(0x29, 0x37, 0x4F);
                botCol = isLight ? Color.FromArgb(0xFD, 0xE6, 0x8A) : Color.FromArgb(0x1A, 0x27, 0x36);
                glowCol = isLight ? Color.FromArgb(150, 251, 191, 36) : Color.FromArgb(95, 251, 146, 60);
                m1Col = isLight ? Color.FromArgb(56, 56, 132, 178) : Color.FromArgb(150, 30, 52, 78);
                m2Col = isLight ? Color.FromArgb(72, 37, 99, 140) : Color.FromArgb(195, 13, 27, 42);
                break;
            case "autumn":
                topCol = isLight ? Color.FromArgb(0xFE, 0xD7, 0xAA) : Color.FromArgb(0x24, 0x16, 0x1E);
                midCol = isLight ? Color.FromArgb(0xFD, 0xBA, 0x74) : Color.FromArgb(0x3D, 0x22, 0x24);
                botCol = isLight ? Color.FromArgb(0xFE, 0xF3, 0xC7) : Color.FromArgb(0x2B, 0x18, 0x18);
                glowCol = isLight ? Color.FromArgb(145, 251, 146, 60) : Color.FromArgb(85, 234, 88, 12);
                m1Col = isLight ? Color.FromArgb(55, 154, 52, 18) : Color.FromArgb(165, 92, 42, 34);
                m2Col = isLight ? Color.FromArgb(72, 124, 45, 18) : Color.FromArgb(205, 52, 24, 22);
                break;
            default: // winter
                topCol = isLight ? Color.FromArgb(0xE0, 0xF2, 0xFE) : Color.FromArgb(0x0B, 0x16, 0x28);
                midCol = isLight ? Color.FromArgb(0xEE, 0xF5, 0xFC) : Color.FromArgb(0x16, 0x2A, 0x45);
                botCol = isLight ? Color.FromArgb(0xDB, 0xEA, 0xFE) : Color.FromArgb(0x0F, 0x1D, 0x33);
                glowCol = isLight ? Color.FromArgb(135, 191, 219, 254) : Color.FromArgb(75, 96, 165, 250);
                m1Col = isLight ? Color.FromArgb(50, 71, 108, 148) : Color.FromArgb(165, 28, 49, 78);
                m2Col = isLight ? Color.FromArgb(68, 51, 82, 118) : Color.FromArgb(205, 17, 32, 54);
                break;
        }

        using (var sky = new LinearGradientBrush(new Rectangle(0, 0, w, h), topCol, botCol, 90f))
        {
            sky.InterpolationColors = new ColorBlend
            {
                Colors = new[] { topCol, midCol, botCol },
                Positions = new[] { 0f, 0.55f, 1f }
            };
            g.FillRectangle(sky, 0, 0, w, h);
        }

        // Soft sun/moon halo
        int rad = Math.Max(40, (int)(Math.Max(w, h) * 0.42f));
        int cx = (int)(w * 0.76f), cy = (int)(h * 0.28f);
        using (var path = new GraphicsPath())
        {
            path.AddEllipse(cx - rad, cy - rad, rad * 2, rad * 2);
            using var pgb = new PathGradientBrush(path)
            {
                CenterColor = glowCol,
                SurroundColors = new[] { Color.Transparent }
            };
            g.FillPath(pgb, path);
        }

        // Layered mountain silhouettes
        void DrawRidge(float baseRatio, float ampRatio, float freq, float phase, Color col)
        {
            var pts = new List<PointF> { new(0, h) };
            for (int i = 0; i <= 10; i++)
            {
                float x = w * i / 10f;
                float y = h * baseRatio - (float)Math.Sin(i * freq + phase) * h * ampRatio;
                pts.Add(new PointF(x, y));
            }
            pts.Add(new PointF(w, h));
            using var br = new SolidBrush(col);
            g.FillPolygon(br, pts.ToArray());
        }
        DrawRidge(0.72f, 0.09f, 0.7f, 0.5f, m1Col);
        DrawRidge(0.84f, 0.06f, 0.9f, 1.4f, m2Col);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _tlPulseTimer.Stop(); _tlPulseTimer.Dispose();
            _weatherTimer.Stop(); _weatherTimer.Dispose();
            _slashMenu.HideNoActivate(); _slashMenu.Dispose();
            _formatBar.Hide();
            _formatBar.Dispose();
            _scanBox.Dispose();
            _bgComposite?.Dispose(); _bgComposite = null;
            _bgSrcImage?.Dispose(); _bgSrcImage = null;
        }
        base.Dispose(disposing);
    }

    private void OnEditorTextChanged()
    {
        if (_settingText || _readOnly) return;
        if (_theme.ShowLineNumbers) _view.Invalidate();
        var prevTlCount = _timelines.Count;
        var nextTl = ParseWidgetTimelines();
        if (nextTl.Count != prevTlCount || nextTl.Count > 0)
            LayoutAll();
        if (!_dirty && _editor.Text == _syncedText) return; // formatting-only change
        _dirty = true;
        _lastLocalEdit = DateTime.UtcNow;
        _editTimer.Stop();
        _editTimer.Start();
    }

    public void FlushPendingEdit() => FlushEdit();

    private void FlushEdit()
    {
        _editTimer.Stop();
        if (!_dirty || _readOnly) return;
        _dirty = false;
        _lastLocalEdit = DateTime.UtcNow;
        var text = _editor.Text.Replace("\r\n", "\n");
        var (colors, styles) = ExtractRuns();
        _syncedText = text;
        _formatted = colors.Count > 0 || styles.Count > 0;
        EditRequested?.Invoke(this, text, colors, styles);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        HideFormatBar();
        _slashMenu.HideNoActivate();
        FlushEdit();
        base.OnFormClosing(e);
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW: no taskbar / Alt+Tab entry
            return cp;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyDwm();
    }

    private void ApplyDwm()
    {
        if (!IsHandleCreated) return;
        try
        {
            int round = NativeMethods.DWMWCP_ROUND;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));
            int dark = _theme.Dark ? 1 : 0;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
            int border = _theme.Border.R | (_theme.Border.G << 8) | (_theme.Border.B << 16);
            NativeMethods.DwmSetWindowAttribute(Handle, 34 /* DWMWA_BORDER_COLOR */, ref border, sizeof(int));
        }
        catch { }
    }

    private Font TitleFont() => new("Segoe UI Semibold", _theme.FontSize + 1.5f, FontStyle.Regular, GraphicsUnit.Pixel);

    private int MeasureGutterWidth()
    {
        if (!_theme.ShowLineNumbers || _missing) return 0;
        int lines = Math.Max(1, _editor.Lines.Length);
        int digits = Math.Max(2, lines.ToString().Length);
        using var f = new Font("Consolas", Math.Max(9f, _fontPx * 0.82f), FontStyle.Regular, GraphicsUnit.Pixel);
        int w = TextRenderer.MeasureText(new string('9', digits), f, Size.Empty, TextFormatFlags.NoPadding).Width;
        return Math.Max(24, w + 12);
    }

    private int LayoutAttachments()
    {
        _attRects.Clear();
        if (_missing || _attachments.Count == 0) return 0;
        int availW = Math.Max(40, _view.ClientSize.Width - PAD_X * 2);
        int x = PAD_X, y = 0, chipH = 20, gapX = 5, gapY = 4;
        using var f = new Font("Segoe UI", Math.Max(10f, _theme.FontSize - 3.5f), FontStyle.Regular, GraphicsUnit.Pixel);
        for (int i = 0; i < _attachments.Count; i++)
        {
            var (name, kind) = _attachments[i];
            string prefix = kind == "media" ? "🖼 " : "📎 ";
            string label = name.Length > 22 ? name.Substring(0, 19) + "…" : name;
            int cw = Math.Min(availW, TextRenderer.MeasureText(prefix + label, f, Size.Empty, TextFormatFlags.NoPadding).Width + 14);
            if (x > PAD_X && x + cw > PAD_X + availW)
            {
                x = PAD_X;
                y += chipH + gapY;
            }
            _attRects.Add(new Rectangle(x, y, cw, chipH));
            x += cw + gapX;
        }
        return y + chipH + 8;
    }

    private int LayoutReminders()
    {
        _remRects.Clear();
        if (_missing || _reminders.Count == 0) return 0;
        int availW = Math.Max(40, _view.ClientSize.Width - PAD_X * 2);
        int x = PAD_X, y = 0, chipH = 21, gapX = 5, gapY = 4;
        using var f = new Font("Segoe UI", Math.Max(10f, _theme.FontSize - 3.5f), FontStyle.Regular, GraphicsUnit.Pixel);
        for (int i = 0; i < _reminders.Count; i++)
        {
            var (txt, when, _) = _reminders[i];
            string full = string.IsNullOrWhiteSpace(txt) ? $"🔔 {when}" : $"🔔 {when} · {txt}";
            if (full.Length > 34) full = full.Substring(0, 31) + "…";
            int cw = Math.Min(availW, TextRenderer.MeasureText(full, f, Size.Empty, TextFormatFlags.NoPadding).Width + 14);
            if (x > PAD_X && x + cw > PAD_X + availW)
            {
                x = PAD_X;
                y += chipH + gapY;
            }
            _remRects.Add(new Rectangle(x, y, cw, chipH));
            x += cw + gapX;
        }
        return y + chipH + 6;
    }

    private int LayoutTimelines()
    {
        _tlRects.Clear();
        _timelines = _missing ? new List<WidgetTimelineItem>() : ParseWidgetTimelines();
        _tlUrgent = _timelines.Any(t => t.Urgent);
        if (_tlUrgent && Visible) { if (!_tlPulseTimer.Enabled) _tlPulseTimer.Start(); }
        else _tlPulseTimer.Stop();
        if (_timelines.Count == 0) return 0;
        int availW = Math.Max(60, _view.ClientSize.Width - PAD_X * 2);
        int y = 0, rowH = 44, gapY = 5;
        for (int i = 0; i < _timelines.Count; i++)
        {
            _tlRects.Add(new Rectangle(PAD_X, y, availW, rowH));
            y += rowH + gapY;
        }
        return y + 4;
    }

    private void LayoutAll()
    {
        _view.Bounds = new Rectangle(GRIP, 6, Math.Max(20, ClientSize.Width - GRIP * 2), Math.Max(20, ClientSize.Height - 6 - GRIP));
        if (_theme.ShowTitle && !_editingTitle)
        {
            using var tf = TitleFont();
            _titleH = 4 + TextRenderer.MeasureText("Ag", tf).Height + 13; // title + divider + gap
        }
        else _titleH = 4;
        _attH = LayoutAttachments();
        _remH = LayoutReminders();
        _tlH = LayoutTimelines();
        LayoutEditor();
    }

    private int BodyTop => _titleH + _attH + _remH + _tlH;
    private int MaxScroll => Math.Max(0, BodyTop + _contentH + 8 - _view.ClientSize.Height);

    private int MeasureContentHeight()
    {
        int lineH = _editor.Font.Height;
        if (HasCustomBg && !_editor.Visible && !_formatted)
        {
            int availW = Math.Max(10, _view.ClientSize.Width - PAD_X * 2);
            var txt = string.IsNullOrEmpty(_editor.Text) ? " " : _editor.Text;
            var sz = TextRenderer.MeasureText(txt, _editor.Font, new Size(availW, 100000),
                TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            return Math.Max(lineH, sz.Height);
        }
        int len = _editor.TextLength;
        if (len == 0) return lineH;
        try
        {
            int first = _editor.GetPositionFromCharIndex(0).Y;
            int last = _editor.GetPositionFromCharIndex(len - 1).Y;
            int extra = _editor.Text.EndsWith('\n') ? lineH : 0;
            return Math.Max(lineH, last - first + lineH + extra);
        }
        catch { return lineH; }
    }

    private void LayoutEditor()
    {
        _scroll = Math.Clamp(_scroll, 0, MaxScroll);
        _gutterW = MeasureGutterWidth();
        int w = Math.Max(10, _view.ClientSize.Width - PAD_X * 2 - _gutterW);
        if (_editor.Width != w) _editor.Width = w;
        _contentH = MeasureContentHeight();
        // Editor is always taller than its text (plus slack for the line being typed) and fills the empty area below it,
        // so it never scrolls itself; the widget scrolls title + text together.
        int lineH = _editor.Font.Height;
        int h = Math.Max(_contentH + lineH * 2, _view.ClientSize.Height - BodyTop + _scroll);
        var b = new Rectangle(PAD_X + _gutterW, BodyTop - _scroll, w, h);
        if (_editor.Bounds != b) _editor.Bounds = b;
        RefreshCommandButtons();
        _view.Invalidate();
        if (_editor.LineRuleStyle != "none") _editor.Invalidate();
        Invalidate(new Rectangle(ClientSize.Width - GRIP, 0, GRIP, ClientSize.Height));
    }

    private void ScrollBy(int delta)
    {
        int step = (int)(_theme.FontSize * 3) * Math.Sign(delta) * Math.Max(1, Math.Abs(delta) / 120);
        int before = _scroll;
        _scroll = Math.Clamp(_scroll + step, 0, MaxScroll);
        if (_scroll != before) LayoutEditor();
    }

    private void EnsureCaretVisible()
    {
        if (!_editor.Focused) return;
        var p = _editor.GetPositionFromCharIndex(_editor.SelectionStart);
        int lineH = _editor.Font.Height;
        int top = _editor.Top + p.Y, viewH = _view.ClientSize.Height;
        int before = _scroll;
        if (top < 4) _scroll += top - 4;
        else if (top + lineH > viewH - 4) _scroll += top + lineH - (viewH - 4);
        _scroll = Math.Clamp(_scroll, 0, MaxScroll);
        if (_scroll != before) LayoutEditor();
    }

    private void PaintTitle(Graphics g)
    {
        if (HasCustomBg && _bgComposite != null)
        {
            g.DrawImageUnscaled(_bgComposite, -_view.Left, -_view.Top);
        }
        if (_theme.ShowTitle && !_editingTitle)
        {
            int y = 4 - _scroll;
            if (y + _titleH >= 0)
            {
                using var tf = TitleFont();
                int th = TextRenderer.MeasureText("Ag", tf).Height;
                TextRenderer.DrawText(g, _title, tf, new Rectangle(PAD_X, y, _view.ClientSize.Width - PAD_X * 2, th), _theme.Fore,
                    TextFormatFlags.Left | TextFormatFlags.Top | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
                using var pen = new Pen(_theme.Border);
                int ly = y + th + 6;
                g.DrawLine(pen, PAD_X, ly, _view.ClientSize.Width - PAD_X, ly);
            }
        }
        if (!_missing && _attachments.Count > 0 && _attRects.Count == _attachments.Count)
        {
            int attBaseY = _titleH - _scroll;
            if (attBaseY + _attH >= 0 && attBaseY <= _view.ClientSize.Height)
            {
                var chipBg = _theme.Dark ? Color.FromArgb(46, 52, 62) : Color.FromArgb(232, 236, 242);
                var chipBorder = _theme.Border;
                using var chipBrush = new SolidBrush(chipBg);
                using var chipPen = new Pen(chipBorder, 1f);
                using var af = new Font("Segoe UI", Math.Max(10f, _theme.FontSize - 3.5f), FontStyle.Regular, GraphicsUnit.Pixel);
                for (int i = 0; i < _attachments.Count; i++)
                {
                    var r = _attRects[i];
                    var dr = new Rectangle(r.X, attBaseY + r.Y, r.Width, r.Height);
                    if (dr.Bottom < 0 || dr.Top > _view.ClientSize.Height) continue;
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    using (var path = WidgetDrawUtil.RoundedRect(new RectangleF(dr.X, dr.Y, dr.Width - 1, dr.Height - 1), 6f))
                    {
                        g.FillPath(chipBrush, path);
                        g.DrawPath(chipPen, path);
                    }
                    var (name, kind) = _attachments[i];
                    string prefix = kind == "media" ? "🖼 " : "📎 ";
                    string label = name.Length > 22 ? name.Substring(0, 19) + "…" : name;
                    TextRenderer.DrawText(g, prefix + label, af, new Rectangle(dr.X + 5, dr.Y, dr.Width - 8, dr.Height), _theme.Fore,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
                }
            }
        }
        if (!_missing && _reminders.Count > 0 && _remRects.Count == _reminders.Count)
        {
            int remBaseY = _titleH + _attH - _scroll;
            if (remBaseY + _remH >= 0 && remBaseY <= _view.ClientSize.Height)
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                using var rf = new Font("Segoe UI", Math.Max(10f, _theme.FontSize - 3.5f), FontStyle.Regular, GraphicsUnit.Pixel);
                var baseBg = HasCustomBg ? _bgAvgColor : _theme.Back;
                for (int i = 0; i < _reminders.Count; i++)
                {
                    var r = _remRects[i];
                    var dr = new Rectangle(r.X, remBaseY + r.Y, r.Width, r.Height);
                    if (dr.Bottom < 0 || dr.Top > _view.ClientSize.Height) continue;
                    var (txt, when, urgent) = _reminders[i];
                    var accent = urgent ? Color.FromArgb(239, 68, 68) : _theme.Accent;
                    using var bgBr = new SolidBrush(WidgetDrawUtil.Mix(baseBg, accent, urgent ? 0.24 : 0.16));
                    using var bdPen = new Pen(WidgetDrawUtil.Mix(baseBg, accent, 0.55), 1f);
                    using (var path = WidgetDrawUtil.RoundedRect(new RectangleF(dr.X, dr.Y, dr.Width - 1, dr.Height - 1), dr.Height / 2f))
                    {
                        g.FillPath(bgBr, path);
                        g.DrawPath(bdPen, path);
                    }
                    string full = string.IsNullOrWhiteSpace(txt) ? $"🔔 {when}" : $"🔔 {when} · {txt}";
                    if (full.Length > 34) full = full.Substring(0, 31) + "…";
                    TextRenderer.DrawText(g, full, rf, new Rectangle(dr.X + 7, dr.Y, dr.Width - 12, dr.Height), _theme.Fore,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
                }
            }
        }
        if (!_missing && _timelines.Count > 0 && _tlRects.Count == _timelines.Count)
        {
            int tlBaseY = _titleH + _attH + _remH - _scroll;
            if (tlBaseY + _tlH >= 0 && tlBaseY <= _view.ClientSize.Height)
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                var baseBg = HasCustomBg ? _bgAvgColor : _theme.Back;
                using var lf = new Font("Segoe UI Semibold", 11f, FontStyle.Regular, GraphicsUnit.Pixel);
                using var sf = new Font("Segoe UI", 9.5f, FontStyle.Bold, GraphicsUnit.Pixel);
                using var df = new Font("Segoe UI", 9f, FontStyle.Regular, GraphicsUnit.Pixel);
                int jitter = _tlUrgent && _tlPhase < 10 ? ((_tlPhase % 2 == 0) ? 1 : -1) : 0;
                for (int i = 0; i < _timelines.Count; i++)
                {
                    var tl = _timelines[i];
                    var r = _tlRects[i];
                    int jx = tl.Urgent ? jitter : 0;
                    var dr = new Rectangle(r.X + jx, tlBaseY + r.Y, r.Width, r.Height);
                    if (dr.Bottom < 0 || dr.Top > _view.ClientSize.Height) continue;

                    var cardFill = tl.Urgent
                        ? WidgetDrawUtil.Mix(baseBg, Color.FromArgb(239, 68, 68), 0.16)
                        : (tl.Warn ? WidgetDrawUtil.Mix(baseBg, tl.AccentColor, 0.10) : (_theme.Dark ? WidgetDrawUtil.Mix(baseBg, Color.White, 0.05) : WidgetDrawUtil.Mix(baseBg, Color.Black, 0.03)));
                    var cardBorder = tl.Urgent || tl.Warn ? WidgetDrawUtil.Mix(baseBg, tl.AccentColor, 0.55) : _theme.Border;
                    using (var path = WidgetDrawUtil.RoundedRect(new RectangleF(dr.X, dr.Y, dr.Width - 1, dr.Height - 1), 8f))
                    using (var cbr = new SolidBrush(cardFill))
                    using (var cpen = new Pen(cardBorder, 1f))
                    {
                        g.FillPath(cbr, path);
                        g.DrawPath(cpen, path);
                    }

                    // Top row: label (left) + status badge (right)
                    int stW = Math.Min(dr.Width / 2, TextRenderer.MeasureText(tl.StatusText, sf, Size.Empty, TextFormatFlags.NoPadding).Width + 4);
                    TextRenderer.DrawText(g, tl.Label, lf, new Rectangle(dr.X + 8, dr.Y + 3, Math.Max(20, dr.Width - stW - 18), 15), _theme.Fore,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
                    TextRenderer.DrawText(g, tl.StatusText, sf, new Rectangle(dr.Right - stW - 8, dr.Y + 3, stW, 15), tl.AccentColor,
                        TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);

                    // Track bar + fill + dot
                    int tx = dr.X + 9, ty = dr.Y + 22, tw = Math.Max(20, dr.Width - 18), th = 5;
                    var trackCol = _theme.Dark ? Color.FromArgb(55, 65, 81) : Color.FromArgb(215, 222, 232);
                    using (var tpath = WidgetDrawUtil.RoundedRect(new RectangleF(tx, ty, tw, th), 2.5f))
                    using (var tbr = new SolidBrush(trackCol))
                        g.FillPath(tbr, tpath);
                    float fw = (float)Math.Max(4, tw * tl.Pct / 100.0);
                    using (var fpath = WidgetDrawUtil.RoundedRect(new RectangleF(tx, ty, fw, th), 2.5f))
                    using (var fbr = new SolidBrush(tl.AccentColor))
                        g.FillPath(fbr, fpath);
                    float dotX = tx + (float)(tw * tl.Pct / 100.0);
                    using (var dbr = new SolidBrush(tl.AccentColor))
                    using (var dpen = new Pen(baseBg, 1.5f))
                    {
                        g.FillEllipse(dbr, dotX - 4.5f, ty - 2f, 9f, 9f);
                        g.DrawEllipse(dpen, dotX - 4.5f, ty - 2f, 9f, 9f);
                    }

                    // Bottom row: start & end dates
                    TextRenderer.DrawText(g, tl.StartStr, df, new Rectangle(dr.X + 8, dr.Y + 30, dr.Width / 2 - 8, 12), _theme.Muted,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
                    TextRenderer.DrawText(g, tl.EndStr, df, new Rectangle(dr.X + dr.Width / 2, dr.Y + 30, dr.Width / 2 - 8, 12), _theme.Muted,
                        TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
                }
            }
        }
        int bodyY = BodyTop - _scroll;
        int lineH = Math.Max(12, _editor.Font.Height);
        string ruleStyle = _missing ? "none" : (_theme.LineRuleStyle ?? "none");
        int ruleAlpha = Math.Clamp((int)Math.Round(_theme.LineRuleOpacity * 255), 24, 180);
        Color ruleCol = Color.FromArgb(ruleAlpha, _theme.Muted);

        if (_gutterW > 0 && !_missing)
        {
            int gx = PAD_X;
            int divX = PAD_X + _gutterW - 5;
            using (var gp = new Pen(Color.FromArgb(70, _theme.Border), 1f))
                g.DrawLine(gp, divX, Math.Max(0, bodyY), divX, _view.ClientSize.Height);
            using var nf = new Font("Consolas", Math.Max(9f, _fontPx * 0.82f), FontStyle.Regular, GraphicsUnit.Pixel);
            var text = _editor.Text ?? "";
            int lineNum = 1, idx = 0;
            while (true)
            {
                int py = bodyY;
                try { py = _editor.Top + _editor.GetPositionFromCharIndex(idx).Y; } catch { py = bodyY + (lineNum - 1) * lineH; }
                if (py + lineH >= 0 && py <= _view.ClientSize.Height)
                {
                    TextRenderer.DrawText(g, lineNum.ToString(), nf, new Rectangle(gx, py, _gutterW - 9, lineH), _theme.Muted,
                        TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                }
                int nl = text.IndexOf('\n', idx);
                if (nl < 0) break;
                idx = nl + 1;
                lineNum++;
                if (idx >= text.Length)
                {
                    int pyLast = py + lineH;
                    if (pyLast + lineH >= 0 && pyLast <= _view.ClientSize.Height)
                    {
                        TextRenderer.DrawText(g, lineNum.ToString(), nf, new Rectangle(gx, pyLast, _gutterW - 9, lineH), _theme.Muted,
                            TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                    }
                    break;
                }
            }
            if (ruleStyle == "line" || ruleStyle == "dots")
            {
                int startY = bodyY;
                try { startY = _editor.Top + _editor.GetPositionFromCharIndex(0).Y; } catch { }
                int y = startY + lineH - 1;
                if (ruleStyle == "line")
                {
                    using var rp = new Pen(ruleCol, 1f);
                    for (; y < _view.ClientSize.Height; y += lineH)
                        if (y >= bodyY) g.DrawLine(rp, gx, y, divX, y);
                }
                else
                {
                    using var rb = new SolidBrush(ruleCol);
                    for (; y < _view.ClientSize.Height; y += lineH)
                        if (y >= bodyY)
                            for (int x = gx + 2; x < divX; x += 6) g.FillRectangle(rb, x, y, 1, 1);
                }
            }
        }

        if (HasCustomBg && !_editingCustomBg)
        {
            int bodyX = PAD_X + _gutterW;
            int bodyW = Math.Max(10, _view.ClientSize.Width - PAD_X * 2 - _gutterW);
            int bodyH = Math.Max(10, _view.ClientSize.Height - bodyY);
            if (ruleStyle == "line" || ruleStyle == "dots")
            {
                int y = bodyY + lineH - 1;
                if (ruleStyle == "line")
                {
                    using var rp = new Pen(ruleCol, 1f);
                    for (; y < _view.ClientSize.Height; y += lineH)
                        if (y >= bodyY) g.DrawLine(rp, bodyX, y, bodyX + bodyW, y);
                }
                else
                {
                    using var rb = new SolidBrush(ruleCol);
                    for (; y < _view.ClientSize.Height; y += lineH)
                        if (y >= bodyY)
                            for (int x = bodyX + 2; x < bodyX + bodyW; x += 6) g.FillRectangle(rb, x, y, 1, 1);
                }
            }
            if (!DrawFormattedText(g, new Rectangle(bodyX, bodyY, bodyW, bodyH)))
                TextRenderer.DrawText(g, _editor.Text ?? "", _editor.Font, new Rectangle(bodyX, bodyY, bodyW, bodyH), _missing ? _theme.Muted : _theme.Fore,
                    TextFormatFlags.Left | TextFormatFlags.Top | TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        if (HasCustomBg && _bgComposite != null) g.DrawImageUnscaled(_bgComposite, 0, 0);
        else g.Clear(_theme.Back);
        int max = MaxScroll;
        if (max > 0)
        {
            // slim scroll indicator in the right frame
            int trackY = _view.Top, trackH = _view.Height, total = trackH + max;
            int thumbH = Math.Max(24, trackH * trackH / Math.Max(1, total));
            int thumbY = trackY + (trackH - thumbH) * _scroll / max;
            using var sb = new SolidBrush(Color.FromArgb(110, _theme.Muted));
            g.FillRectangle(sb, ClientSize.Width - 5, thumbY, 3, thumbH);
        }
    }

    protected override void OnMouseWheel(MouseEventArgs e)
    {
        base.OnMouseWheel(e);
        ScrollBy(-e.Delta);
    }

    private void OnViewportMouseDown(object? sender, MouseEventArgs e)
    {
        if (e.Button == MouseButtons.Left && !_missing && _attRects.Count > 0)
        {
            int attBaseY = _titleH - _scroll;
            foreach (var r in _attRects)
            {
                var dr = new Rectangle(r.X, attBaseY + r.Y, r.Width, r.Height);
                if (dr.Contains(e.Location))
                {
                    OpenRequested?.Invoke(this);
                    return;
                }
            }
        }
        if (e.Button == MouseButtons.Left && _theme.ShowTitle && !_readOnly && !_missing && e.Clicks == 2 && e.Y >= 0 && e.Y < _titleH - _scroll)
        {
            BeginTitleEdit();
            return;
        }
        if (e.Button == MouseButtons.Left && HasCustomBg && !_readOnly && e.Clicks == 1 && e.Y >= BodyTop - _scroll)
        {
            _editingCustomBg = true;
            _editor.BackColor = _bgAvgColor;
            _editor.Visible = true;
            LayoutEditor();
            _editor.Focus();
            try
            {
                int idx = _editor.GetCharIndexFromPosition(new Point(Math.Max(0, e.X - _editor.Left), Math.Max(0, e.Y - _editor.Top)));
                _editor.SelectionStart = idx;
                _editor.SelectionLength = 0;
            }
            catch { }
            return;
        }
        BeginDragOrOpen(e);
    }

    private void BeginDragOrOpen(MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) return;
        if (e.Clicks >= 2) { OpenRequested?.Invoke(this); return; }
        NativeMethods.ReleaseCapture();
        NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN, (IntPtr)NativeMethods.HTCAPTION, IntPtr.Zero);
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        BeginDragOrOpen(e);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_NCLBUTTONDBLCLK) { OpenRequested?.Invoke(this); return; } // never maximize
        base.WndProc(ref m);
        if (m.Msg == NativeMethods.WM_NCHITTEST && (int)m.Result == 1 /* HTCLIENT */)
        {
            var p = PointToClient(new Point((short)((long)m.LParam & 0xFFFF), (short)(((long)m.LParam >> 16) & 0xFFFF)));
            bool l = p.X <= GRIP, r = p.X >= ClientSize.Width - GRIP, t = p.Y <= GRIP, b = p.Y >= ClientSize.Height - GRIP;
            if (t && l) m.Result = (IntPtr)NativeMethods.HTTOPLEFT;
            else if (t && r) m.Result = (IntPtr)NativeMethods.HTTOPRIGHT;
            else if (b && l) m.Result = (IntPtr)NativeMethods.HTBOTTOMLEFT;
            else if (b && r) m.Result = (IntPtr)NativeMethods.HTBOTTOMRIGHT;
            else if (l) m.Result = (IntPtr)NativeMethods.HTLEFT;
            else if (r) m.Result = (IntPtr)NativeMethods.HTRIGHT;
            else if (t) m.Result = (IntPtr)NativeMethods.HTTOP;
            else if (b) m.Result = (IntPtr)NativeMethods.HTBOTTOM;
        }
    }
}

/// <summary>Owns widget windows and their layout file (%LOCALAPPDATA%\ByteNotes\Widgets.json — ids & positions only, never note content).</summary>
internal sealed class NoteWidgetManager
{
    private readonly string _appDataRoot;
    private readonly string _file;
    private readonly List<WidgetRecord> _records = new();
    private readonly Dictionary<string, NoteWidgetForm> _forms = new();
    private readonly Dictionary<string, (string title, string content, bool missing, bool readOnly, bool useCustomBg, string color, string bgStyle, string customBgB64, double? customBgOp)> _notes = new();
    private readonly Dictionary<string, WidgetNoteFormat> _runs = new();
    private WidgetTheme _theme = new();
    private readonly System.Windows.Forms.Timer _saveTimer = new() { Interval = 600 };

    public event Action<string>? OpenNote;          // noteId
    public event Action<string>? PickNote;          // widgetId
    public event Action<string>? NewNoteFor;        // widgetId: create a note and show it in this widget
    public event Action? NeedSync;
    public event Action<string, string, List<object[]>, List<object[]>>? EditNote;  // noteId, content, runs, styles
    public event Action<string, string>? RenameNote; // noteId, new title

    public NoteWidgetManager(string appDataRoot)
    {
        _appDataRoot = appDataRoot;
        _file = Path.Combine(appDataRoot, "Widgets.json");
        _saveTimer.Tick += (_, _) => { _saveTimer.Stop(); Save(); };
        try
        {
            if (File.Exists(_file))
            {
                var list = JsonSerializer.Deserialize<List<WidgetRecord>>(File.ReadAllText(_file));
                if (list != null) _records.AddRange(list.Where(r => !string.IsNullOrEmpty(r.Id)));
            }
        }
        catch { }
    }

    public string[] NoteIds => _records.Select(r => r.NoteId).Where(s => !string.IsNullOrEmpty(s)).Distinct().ToArray();

    private void Save()
    {
        try { File.WriteAllText(_file, JsonSerializer.Serialize(_records)); } catch { }
    }

    private static Rectangle EnsureOnScreen(Rectangle r)
    {
        var screen = Screen.AllScreens.FirstOrDefault(s => s.WorkingArea.IntersectsWith(r))?.WorkingArea ?? Screen.PrimaryScreen!.WorkingArea;
        int x = Math.Clamp(r.X, screen.Left, Math.Max(screen.Left, screen.Right - r.Width));
        int y = Math.Clamp(r.Y, screen.Top, Math.Max(screen.Top, screen.Bottom - r.Height));
        return new Rectangle(x, y, r.Width, r.Height);
    }

    public void ShowAll()
    {
        foreach (var rec in _records.ToList()) EnsureForm(rec);
    }

    private void EnsureForm(WidgetRecord rec)
    {
        if (_forms.ContainsKey(rec.Id)) return;
        var b = EnsureOnScreen(new Rectangle(rec.X, rec.Y, Math.Max(180, rec.W), Math.Max(110, rec.H)));
        rec.X = b.X; rec.Y = b.Y;
        var f = new NoteWidgetForm(rec, _appDataRoot);
        f.OpenRequested += w => { if (!string.IsNullOrEmpty(w.Record.NoteId)) OpenNote?.Invoke(w.Record.NoteId); };
        f.ChangeRequested += w => PickNote?.Invoke(w.Record.Id);
        f.NewRequested += w => NewNoteFor?.Invoke(w.Record.Id);
        f.CloseRequested += w => Remove(w.Record.Id);
        f.EditRequested += (w, text, colors, styles) =>
        {
            var nid = w.Record.NoteId;
            if (string.IsNullOrEmpty(nid)) return;
            if (_notes.TryGetValue(nid, out var cur)) _notes[nid] = (cur.title, text, cur.missing, cur.readOnly, cur.useCustomBg, cur.color, cur.bgStyle, cur.customBgB64, cur.customBgOp);
            var nextFmt = new WidgetNoteFormat();
            if (_runs.TryGetValue(nid, out var fm)) { nextFmt.Families = fm.Families; nextFmt.Scale = fm.Scale; nextFmt.Attachments = new List<(string, string)>(fm.Attachments); }
            foreach (var r in colors) nextFmt.Colors.Add(((int)r[0], (int)r[1], (string)r[2]));
            foreach (var r in styles) nextFmt.Styles.Add(((int)r[0], (int)r[1], (int)r[2], Convert.ToSingle(r[3])));
            _runs[nid] = nextFmt;
            foreach (var other in _forms.Values) if (!ReferenceEquals(other, w) && other.Record.NoteId == nid) Apply(other);
            EditNote?.Invoke(nid, text, colors, styles);
        };
        f.RenameRequested += (w, title) =>
        {
            var nid = w.Record.NoteId;
            if (string.IsNullOrEmpty(nid)) return;
            if (_notes.TryGetValue(nid, out var cur)) _notes[nid] = (title, cur.content, cur.missing, cur.readOnly, cur.useCustomBg, cur.color, cur.bgStyle, cur.customBgB64, cur.customBgOp);
            foreach (var other in _forms.Values) if (!ReferenceEquals(other, w) && other.Record.NoteId == nid) Apply(other);
            RenameNote?.Invoke(nid, title);
        };
        f.CustomizationChanged += w => { Save(); Apply(w); };
        f.LayoutChangedByUser += _ => { _saveTimer.Stop(); _saveTimer.Start(); };
        _forms[rec.Id] = f;
        Apply(f);
        f.Show();
    }

    private void Apply(NoteWidgetForm f)
    {
        try
        {
            if (_notes.TryGetValue(f.Record.NoteId, out var n))
            {
                WidgetTheme th;
                if (!string.IsNullOrEmpty(f.Record.BgStyleOverride))
                {
                    // Local widget right-click background override ALWAYS takes top priority over app/note background and tint
                    th = _theme.WithOverrides(f.Record);
                }
                else if (!n.missing && !string.IsNullOrEmpty(n.bgStyle))
                {
                    // Otherwise follow the note's own per-note background
                    th = _theme.WithBgStyle(n.bgStyle, n.customBgB64, n.customBgOp).WithOverrides(f.Record);
                }
                else
                {
                    // Otherwise follow the app global theme/background (with optional sidebar tint)
                    th = _theme.WithOverrides(f.Record);
                    if (!n.missing) th = th.WithTint(n.color);
                }
                f.SetData(th, n.title, n.content, n.missing, n.readOnly, n.useCustomBg, _runs.TryGetValue(f.Record.NoteId, out var rr) ? rr : null);
            }
            else
            {
                var th = _theme.WithOverrides(f.Record);
                f.SetData(th, "", "…", false, true, false);
            }
        }
        catch { } // a widget refresh must never bring down the app
    }

    public string Add(string noteId)
    {
        var wa = Screen.PrimaryScreen!.WorkingArea;
        int offset = (_records.Count % 6) * 28;
        var rec = new WidgetRecord
        {
            Id = "w" + Guid.NewGuid().ToString("N")[..10],
            NoteId = noteId,
            W = 300, H = 220,
            X = wa.Right - 300 - 24 - offset,
            Y = wa.Top + 24 + offset
        };
        _records.Add(rec);
        Save();
        EnsureForm(rec);
        NeedSync?.Invoke();
        return rec.Id;
    }

    public void SetNote(string widgetId, string noteId)
    {
        var rec = _records.FirstOrDefault(r => r.Id == widgetId);
        if (rec == null) return;
        rec.NoteId = noteId;
        Save();
        if (_forms.TryGetValue(widgetId, out var f)) Apply(f);
        NeedSync?.Invoke();
    }

    public void Remove(string widgetId)
    {
        var rec = _records.FirstOrDefault(r => r.Id == widgetId);
        if (rec != null && !string.IsNullOrEmpty(rec.CustomBgPath))
        {
            try { if (File.Exists(rec.CustomBgPath)) File.Delete(rec.CustomBgPath); } catch { }
        }
        _records.RemoveAll(r => r.Id == widgetId);
        if (_forms.TryGetValue(widgetId, out var f)) { _forms.Remove(widgetId); f.Close(); f.Dispose(); }
        Save();
    }

    public void ApplySync(JsonElement payload)
    {
        _theme = WidgetTheme.FromJson(payload);
        if (payload.TryGetProperty("notes", out var arr) && arr.ValueKind == JsonValueKind.Array)
        {
            foreach (var n in arr.EnumerateArray())
            {
                var id = n.TryGetProperty("id", out var i) ? i.GetString() ?? "" : "";
                if (string.IsNullOrEmpty(id)) continue;
                bool missing = n.TryGetProperty("missing", out var m) && m.ValueKind == JsonValueKind.True;
                bool readOnly = n.TryGetProperty("readOnly", out var ro) && ro.ValueKind == JsonValueKind.True;
                bool useCustomBg = n.TryGetProperty("useCustomBg", out var ucb) && ucb.ValueKind == JsonValueKind.True;
                string color = n.TryGetProperty("color", out var col) && col.ValueKind == JsonValueKind.String ? col.GetString() ?? "" : "";
                string bgStyle = n.TryGetProperty("bgStyle", out var nbs) && nbs.ValueKind == JsonValueKind.String ? nbs.GetString() ?? "" : "";
                string customBgB64 = n.TryGetProperty("customBgBase64", out var ncb) && ncb.ValueKind == JsonValueKind.String ? ncb.GetString() ?? "" : "";
                double? customBgOp = (n.TryGetProperty("customBgOpacity", out var nco) && nco.ValueKind == JsonValueKind.Number && nco.TryGetDouble(out var ncop)) ? ncop : null;
                _notes[id] = (n.TryGetProperty("title", out var t) ? t.GetString() ?? "" : "",
                              n.TryGetProperty("content", out var c) ? c.GetString() ?? "" : "", missing, readOnly, useCustomBg, color, bgStyle, customBgB64, customBgOp);
                var fmt = new WidgetNoteFormat();
                if (n.TryGetProperty("runs", out var ra) && ra.ValueKind == JsonValueKind.Array)
                {
                    foreach (var r in ra.EnumerateArray())
                    {
                        if (r.ValueKind != JsonValueKind.Array || r.GetArrayLength() < 3) continue;
                        try { fmt.Colors.Add((r[0].GetInt32(), r[1].GetInt32(), r[2].GetString() ?? "")); } catch { }
                    }
                }
                if (n.TryGetProperty("styles", out var sa) && sa.ValueKind == JsonValueKind.Array)
                {
                    foreach (var r in sa.EnumerateArray())
                    {
                        if (r.ValueKind != JsonValueKind.Array || r.GetArrayLength() < 4) continue;
                        try { fmt.Styles.Add((r[0].GetInt32(), r[1].GetInt32(), r[2].GetInt32(), (float)r[3].GetDouble())); } catch { }
                    }
                }
                if (n.TryGetProperty("fontFamilies", out var fa) && fa.ValueKind == JsonValueKind.Array)
                    fmt.Families = fa.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString() ?? "").Where(s => s.Length > 0).ToArray();
                if (n.TryGetProperty("fontScale", out var fsc) && fsc.TryGetDouble(out var sc)) fmt.Scale = (float)Math.Clamp(sc, 0.5, 3.0);
                if (n.TryGetProperty("attachments", out var ata) && ata.ValueKind == JsonValueKind.Array)
                {
                    foreach (var a in ata.EnumerateArray())
                    {
                        if (a.ValueKind != JsonValueKind.Object) continue;
                        var nm = a.TryGetProperty("name", out var nv) ? nv.GetString() ?? "" : "";
                        var kd = a.TryGetProperty("kind", out var kv) ? kv.GetString() ?? "file" : "file";
                        if (!string.IsNullOrWhiteSpace(nm)) fmt.Attachments.Add((nm, kd));
                    }
                }
                if (n.TryGetProperty("reminders", out var rma) && rma.ValueKind == JsonValueKind.Array)
                {
                    foreach (var rm in rma.EnumerateArray())
                    {
                        if (rm.ValueKind != JsonValueKind.Object) continue;
                        var tx = rm.TryGetProperty("text", out var tv) ? tv.GetString() ?? "" : "";
                        var wh = rm.TryGetProperty("when", out var wv) ? wv.GetString() ?? "" : "";
                        var urg = rm.TryGetProperty("urgent", out var uv) && uv.ValueKind == JsonValueKind.True;
                        if (!string.IsNullOrWhiteSpace(wh) || !string.IsNullOrWhiteSpace(tx)) fmt.Reminders.Add((tx, wh, urg));
                    }
                }
                _runs[id] = fmt;
            }
        }
        foreach (var f in _forms.Values) Apply(f);
    }

    public void CloseAll()
    {
        foreach (var f in _forms.Values.ToList()) { try { f.Close(); } catch { } }
        _forms.Clear();
    }

    /// <summary>Quitting: hand pending widget edits to the app, then hide the widgets at once.</summary>
    public void HideAllForExit()
    {
        foreach (var f in _forms.Values.ToList()) { try { f.FlushPendingEdit(); f.Hide(); } catch { } }
    }
}
