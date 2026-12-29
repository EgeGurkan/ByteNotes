using System.Runtime.InteropServices;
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
    public Color Back = Color.FromArgb(25, 25, 25);
    public Color Fore = Color.FromArgb(232, 237, 243);
    public Color Muted = Color.FromArgb(154, 164, 178);
    public Color Border = Color.FromArgb(52, 58, 68);
    public Color Accent = Color.FromArgb(99, 179, 255);
    public double Opacity = 0.75;
    public float FontSize = 15f;
    public bool ShowTitle = true;
    public bool ShowLineNumbers = false;
    public string LineRuleStyle = "none"; // "none" | "line" | "dots"
    public double LineRuleOpacity = 0.25;
    // Background of the /todo, /timeline, /poll, /code... cards: 1 = as before, lower = the widget shows through
    public double CmdOpacity = 1.0;
    public string BgStyle = "acrylic";
    public string Season = "winter";
    public string CustomBgBase64 = "";
    public double CustomBgOpacity = 0.45;
    public bool SeasonalDark = true;
    public Color SeasonalBack = Color.FromArgb(0x11, 0x1E, 0x30);
    public Color SeasonalFore = Color.FromArgb(0xED, 0xF4, 0xFC);
    public Color SeasonalMuted = Color.FromArgb(0x8F, 0xA8, 0xC8);
    public Color SeasonalBorder = Color.FromArgb(0x24, 0x3A, 0x57);
    public string LOpen = "Open Note", LChange = "Change Note", LNew = "New Note", LOnTop = "Always on Top", LClose = "Remove Widget",
        LMissing = "This note was deleted or is not available.", LUntitled = "Untitled",
        LRename = "Rename Title", LShowTitle = "Show Title", LResetCustomize = "Reset to App Theme",
        LLineNumbers = "Line Numbers", LLineRuleOff = "Off", LLineRuleLine = "Line", LLineRuleDots = "Dots",
        LBgPaper = "Paper", LBgWhite = "White", LBgAcrylic = "Acrylic", LBgBlack = "Black",
        LBgSeasonal = "Seasons", LBgMatrix = "Matrix", LBgPixels = "Pixels", LBgCustom = "Custom", LBgColor = "Color",
        LCmdRunTitle = "Run {kind}", LCmdRunBtn = "Run", LCancel = "Cancel",
        LTlDaysLeft = "{n}d left", LTlLastDay = "Last day!", LTlToday = "Ends today!", LTlOverdue = "Ended", LTlUpcoming = "Starts in {n}d",
        LTlEditTitle = "Edit Timeline", LTlItemLabel = "Task name", LTlStartDate = "Start date", LTlEndDate = "End date",
        LTlAddRow = "+ Add Item", LTlDeleteAll = "Delete timeline", LPillDelete = "Delete", LSave = "Save",
        LWidgetUnlockTitle = "Unlock Encrypted Note", LWidgetUnlockDesc = "Enter password and choose how long to show it:",
        LLockPw = "Password", LLockOpenBtn = "Unlock", LLockWrong = "Wrong password.", LLockDurationLabel = "Auto-Lock Duration", LLockDurUnlimited = "Until Closed", LLockRelockNow = "Lock now",
        Lang = "en";
    // Every label the app sends (slash menu names, card names, dialog titles …): one source for app and widget
    public Dictionary<string, string> Labels = new(StringComparer.Ordinal);
    public string T(string key, string fallback) => Labels.TryGetValue(key, out var v) && !string.IsNullOrEmpty(v) ? v : fallback;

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
        else if (bgStyle == "pixels")
        {
            t.Dark = true; t.Back = Color.FromArgb(0x09, 0x0B, 0x12); t.Fore = Color.FromArgb(0xF1, 0xF5, 0xFF);
            t.Muted = Color.FromArgb(0x94, 0xA3, 0xC8); t.Border = Color.FromArgb(0x27, 0x2D, 0x45);
            t.Accent = Color.FromArgb(0x81, 0x8C, 0xF8);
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
    public WidgetTheme WithCmdOpacity(double v)
    {
        var t = (WidgetTheme)MemberwiseClone();
        t.CmdOpacity = Math.Clamp(v, 0.0, 1.0);
        return t;
    }

    public WidgetTheme WithOverrides(WidgetRecord rec)
    {
        var bgOv = rec.BgStyleOverride;
        if (string.IsNullOrEmpty(bgOv) && !rec.OpacityOverride.HasValue && !rec.FontSizeOverride.HasValue && !rec.ShowTitleOverride.HasValue && !rec.ShowLineNumbersOverride.HasValue && string.IsNullOrEmpty(rec.LineRuleStyleOverride) && !rec.CmdOpacityOverride.HasValue)
            return this;
        var t = !string.IsNullOrEmpty(bgOv) ? WithBgStyle(bgOv) : (WidgetTheme)MemberwiseClone();
        if (rec.OpacityOverride.HasValue) t.Opacity = Math.Clamp(rec.OpacityOverride.Value, 0.15, 1.0);
        if (rec.FontSizeOverride.HasValue) t.FontSize = Math.Clamp(rec.FontSizeOverride.Value, 10f, 24f);
        if (rec.ShowTitleOverride.HasValue) t.ShowTitle = rec.ShowTitleOverride.Value;
        if (rec.ShowLineNumbersOverride.HasValue) t.ShowLineNumbers = rec.ShowLineNumbersOverride.Value;
        if (!string.IsNullOrEmpty(rec.LineRuleStyleOverride)) t.LineRuleStyle = rec.LineRuleStyleOverride;
        if (rec.CmdOpacityOverride.HasValue) t.CmdOpacity = Math.Clamp(rec.CmdOpacityOverride.Value, 0.0, 1.0);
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
            if (th.TryGetProperty("opacity", out var op) && op.TryGetDouble(out var o)) t.Opacity = Math.Clamp(o, 0.15, 1.0);
            if (th.TryGetProperty("fontSize", out var fs) && fs.TryGetDouble(out var f)) t.FontSize = (float)Math.Clamp(f, 10, 24);
            if (th.TryGetProperty("showTitle", out var st)) t.ShowTitle = st.ValueKind != JsonValueKind.False;
            if (th.TryGetProperty("showLineNumbers", out var sln)) t.ShowLineNumbers = sln.ValueKind == JsonValueKind.True;
            if (th.TryGetProperty("lineRuleStyle", out var lrs) && lrs.GetString() is string lrstr) t.LineRuleStyle = lrstr;
            if (th.TryGetProperty("lineRuleOpacity", out var lro) && lro.TryGetDouble(out var lrop)) t.LineRuleOpacity = Math.Clamp(lrop, 0.05, 1.0);
            if (th.TryGetProperty("cmdOpacity", out var cmo) && cmo.TryGetDouble(out var cmop)) t.CmdOpacity = Math.Clamp(cmop, 0.0, 1.0);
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
            t.Labels = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var p in lb.EnumerateObject()) if (p.Value.ValueKind == JsonValueKind.String) t.Labels[p.Name] = p.Value.GetString() ?? "";
            t.LOpen = L("open", t.LOpen); t.LChange = L("change", t.LChange); t.LNew = L("newNote", t.LNew); t.LOnTop = L("onTop", t.LOnTop);
            t.LClose = L("close", t.LClose); t.LMissing = L("missing", t.LMissing); t.LUntitled = L("untitled", t.LUntitled);
            t.LRename = L("rename", t.LRename); t.LShowTitle = L("showTitle", t.LShowTitle); t.LResetCustomize = L("resetCustomize", t.LResetCustomize);
            t.LLineNumbers = L("lineNumbers", t.LLineNumbers); t.LLineRuleOff = L("lineRuleOff", t.LLineRuleOff);
            t.LLineRuleLine = L("lineRuleLine", t.LLineRuleLine); t.LLineRuleDots = L("lineRuleDots", t.LLineRuleDots);
            t.LBgPaper = L("bgPaper", t.LBgPaper); t.LBgWhite = L("bgWhite", t.LBgWhite); t.LBgAcrylic = L("bgAcrylic", t.LBgAcrylic);
            t.LBgBlack = L("bgBlack", t.LBgBlack); t.LBgSeasonal = L("bgSeasonal", t.LBgSeasonal); t.LBgMatrix = L("bgMatrix", t.LBgMatrix); t.LBgPixels = L("bgPixels", t.LBgPixels);
            t.LBgCustom = L("bgCustom", t.LBgCustom); t.LBgColor = L("bgColor", t.LBgColor);
            t.LCmdRunTitle = L("cmdRunTitle", t.LCmdRunTitle); t.LCmdRunBtn = L("cmdRunBtn", t.LCmdRunBtn); t.LCancel = L("cancel", t.LCancel);
            t.LTlDaysLeft = L("tlDaysLeft", t.LTlDaysLeft); t.LTlLastDay = L("tlLastDay", t.LTlLastDay); t.LTlToday = L("tlToday", t.LTlToday);
            t.LTlOverdue = L("tlOverdue", t.LTlOverdue); t.LTlUpcoming = L("tlUpcoming", t.LTlUpcoming);
            t.LTlEditTitle = L("tlEditTitle", t.LTlEditTitle); t.LTlItemLabel = L("tlItemLabel", t.LTlItemLabel);
            t.LTlStartDate = L("tlStartDate", t.LTlStartDate); t.LTlEndDate = L("tlEndDate", t.LTlEndDate);
            t.LTlAddRow = L("tlAddRow", t.LTlAddRow); t.LTlDeleteAll = L("tlDeleteAll", t.LTlDeleteAll);
            t.LPillDelete = L("pillDelete", t.LPillDelete); t.LSave = L("save", t.LSave);
            t.LWidgetUnlockTitle = L("widgetUnlockTitle", t.LWidgetUnlockTitle); t.LWidgetUnlockDesc = L("widgetUnlockDesc", t.LWidgetUnlockDesc);
            t.LLockPw = L("lockPw", t.LLockPw); t.LLockOpenBtn = L("lockOpenBtn", t.LLockOpenBtn);
            t.LLockWrong = L("lockWrong", t.LLockWrong); t.LLockDurationLabel = L("lockDurationLabel", t.LLockDurationLabel);
            t.LLockDurUnlimited = L("lockDurUnlimited", t.LLockDurUnlimited);
            t.LLockRelockNow = L("lockRelockNow", t.LLockRelockNow);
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
    public Dictionary<string, string> InlineAssets = new(StringComparer.Ordinal);
    // "/poll" line (trimmed) -> readable summary made by the app (it knows who voted and who may see results)
    public Dictionary<string, string> PollViews = new(StringComparer.Ordinal);
    public List<(string icon, string text, string when, bool urgent)> Reminders = new();
    public string[] Families = Array.Empty<string>();
    public float Scale = 1f;
    public bool? ShowLineNumbers;
    public string? LineRuleStyle;
    public double? CmdOpacity; // the note's own command-card opacity (null = general setting)
    // First sheet of the note's /grid table (preview card in the widget)
    public List<string[]> GridRows = new();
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
    public double? CmdOpacityOverride { get; set; }
}

/// <summary>Plain-text, borderless RichTextBox that never shows its own scrollbars (the widget scrolls it).</summary>
internal sealed class WidgetEditor : RichTextBox
{
    private const int WM_PAINT = 0x000F;
    public event Action<FontStyle>? FormatShortcutPressed;
    public event Action? UndoRedoDone;
    /// <summary>Ctrl+C with nothing selected: the widget may copy something else (the to-do card under the mouse). Returns true when it did.</summary>
    public Func<bool>? CopyWithoutSelection;
    public string LineRuleStyle = "none"; // "none" | "line" | "dots"
    public Color RuleColor = Color.FromArgb(64, 154, 164, 178);
    public IReadOnlyList<bool>? OverlineMask;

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
        if (m.Msg == WM_PAINT && Visible && Width > 8 && Height > 8)
        {
            bool drawRules = LineRuleStyle == "line" || LineRuleStyle == "dots";
            bool drawOverline = OverlineMask != null && OverlineMask.Count > 0;
            if (!drawRules && !drawOverline) return;
            try
            {
                using var g = CreateGraphics();
                if (drawRules)
                {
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
                if (drawOverline)
                    PaintOverlines(g, 0, 0, ClientSize.Width, ClientSize.Height);
            }
            catch { }
        }
    }

    internal void PaintOverlines(Graphics g, int offX, int offY, int maxW, int maxH)
    {
        var mask = OverlineMask;
        if (mask == null || mask.Count == 0) return;
        string txt = Text ?? "";
        int limit = Math.Min(txt.Length, mask.Count);
        if (limit <= 0) return;
        int firstVis = Math.Max(0, Math.Min(limit - 1, GetCharIndexFromPosition(new Point(0, 0))));
        int lastVis = Math.Max(firstVis, Math.Min(limit - 1, GetCharIndexFromPosition(new Point(Math.Max(1, ClientSize.Width), Math.Max(1, ClientSize.Height))) + 2));
        if (lastVis >= limit) lastVis = limit - 1;
        using var pen = new Pen(ForeColor, 1f);
        int i = firstVis;
        while (i <= lastVis)
        {
            if (!mask[i] || txt[i] == '\n' || txt[i] == '\r') { i++; continue; }
            var p0 = GetPositionFromCharIndex(i);
            int yLine = p0.Y;
            int j = i;
            while (j + 1 <= lastVis && mask[j + 1] && txt[j + 1] != '\n' && txt[j + 1] != '\r')
            {
                var pn = GetPositionFromCharIndex(j + 1);
                if (pn.Y != yLine) break;
                j++;
            }
            int x1 = p0.X;
            int x2;
            if (j + 1 < txt.Length && txt[j + 1] != '\n' && txt[j + 1] != '\r' && GetPositionFromCharIndex(j + 1).Y == yLine)
            {
                x2 = GetPositionFromCharIndex(j + 1).X;
            }
            else
            {
                var pe = GetPositionFromCharIndex(j);
                int cw = TextRenderer.MeasureText(txt.Substring(j, 1), Font, Size.Empty, TextFormatFlags.NoPadding).Width;
                x2 = pe.X + Math.Max(4, cw);
            }
            int drawY = offY + yLine + 1;
            if (x2 > x1 && drawY >= offY && drawY <= offY + maxH)
                g.DrawLine(pen, Math.Max(offX, offX + x1), drawY, Math.Min(offX + maxW, offX + x2), drawY);
            i = j + 1;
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
        if (e.Control && !e.Alt && !e.Shift && (e.KeyCode == Keys.C || e.KeyCode == Keys.Insert) && SelectionLength == 0 && CopyWithoutSelection != null)
        {
            bool done = false;
            try { done = CopyWithoutSelection(); } catch { }
            if (done) { e.Handled = true; e.SuppressKeyPress = true; return; }
        }
        if (e.Control && !e.Alt && !ReadOnly)
        {
            if (e.KeyCode == Keys.B) { e.Handled = true; e.SuppressKeyPress = true; FormatShortcutPressed?.Invoke(FontStyle.Bold); return; }
            if (e.KeyCode == Keys.I) { e.Handled = true; e.SuppressKeyPress = true; FormatShortcutPressed?.Invoke(FontStyle.Italic); return; }
            if (e.KeyCode == Keys.U) { e.Handled = true; e.SuppressKeyPress = true; FormatShortcutPressed?.Invoke(FontStyle.Underline); return; }
            if (e.Shift && e.KeyCode == Keys.X) { e.Handled = true; e.SuppressKeyPress = true; FormatShortcutPressed?.Invoke(FontStyle.Strikeout); return; }
            // Undo / redo: an undone or redone FORMAT change does not change the text, so without this the widget
            // never told the app and the note kept the old formatting
            bool undo = e.KeyCode == Keys.Z && !e.Shift;
            bool redo = e.KeyCode == Keys.Y || (e.KeyCode == Keys.Z && e.Shift);
            if (undo || redo)
            {
                e.Handled = true; e.SuppressKeyPress = true;
                if (undo ? CanUndo : CanRedo) { if (undo) Undo(); else Redo(); UndoRedoDone?.Invoke(); }
                return;
            }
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
        Size = new Size(196, 26);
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
        int pad = 4, gap = 3;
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

        using var f = new Font("Segoe UI", 7.4f, FontStyle.Regular, GraphicsUnit.Point);
        for (int i = 0; i < 3; i++)
        {
            var r = CellRect(i);
            bool active = string.Equals(_active, Modes[i], StringComparison.OrdinalIgnoreCase);
            bool hover = i == _hoverIdx;
            using (var cb = new SolidBrush(active ? activeBg : (hover ? cardHover : cardBg))) g.FillRectangle(cb, r);
            using (var cp = new Pen(active ? accent : borderCol, active ? 1.4f : 1f)) g.DrawRectangle(cp, r);
            string prefix = i == 1 ? "─ " : (i == 2 ? "·· " : "");
            TextRenderer.DrawText(g, prefix + _labels[i], f, r, active ? accent : textCol,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
        }
    }
}

/// <summary>Inline desktop widget transparency slider hosted directly inside the widget right-click menu (mouse + Left/Right keyboard fine-tuning).</summary>
internal sealed class WidgetCmdOpacityPicker : Control
{
    private const double MinVal = 0.15;
    private const double MaxVal = 1.0;
    private string _label = "Widget Şeffaflığı";
    private bool _tr = true;
    private bool _dark = true;
    private double _value = 1.0;
    private bool _dragging;
    private bool _hover;
    public event Action<double>? OpacityChanged;

    public WidgetCmdOpacityPicker()
    {
        DoubleBuffered = true;
        SetStyle(ControlStyles.Selectable, true);
        TabStop = true;
        Size = new Size(196, 40);
        Cursor = Cursors.Hand;
    }

    public void Configure(WidgetTheme theme, double value)
    {
        _dark = theme.Dark;
        _tr = string.Equals(theme.Lang, "tr", StringComparison.OrdinalIgnoreCase);
        _label = theme.T("widgetMenuOpacity", _tr ? "Widget Şeffaflığı" : "Widget Transparency");
        _value = Math.Clamp(value, MinVal, MaxVal);
        BackColor = _dark ? Color.FromArgb(39, 39, 41) : Color.FromArgb(249, 249, 249);
        Invalidate();
    }

    private Rectangle TrackRect => new(10, 25, Math.Max(40, Width - 20), 6);

    private void SetValue(double next)
    {
        next = Math.Clamp(Math.Round(next * 100.0) / 100.0, MinVal, MaxVal);
        if (Math.Abs(next - _value) < 0.001) return;
        _value = next;
        Invalidate();
        OpacityChanged?.Invoke(_value);
    }

    private void UpdateFromX(int x)
    {
        var tr = TrackRect;
        double ratio = Math.Clamp((x - tr.Left) / (double)Math.Max(1, tr.Width), 0.0, 1.0);
        SetValue(MinVal + ratio * (MaxVal - MinVal));
    }

    protected override bool IsInputKey(Keys keyData)
    {
        var k = keyData & Keys.KeyCode;
        if (k == Keys.Left || k == Keys.Right || k == Keys.Home || k == Keys.End || k == Keys.PageUp || k == Keys.PageDown)
            return true;
        return base.IsInputKey(keyData);
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        var k = keyData & Keys.KeyCode;
        if (k == Keys.Left) { SetValue(_value - 0.01); return true; }
        if (k == Keys.Right) { SetValue(_value + 0.01); return true; }
        if (k == Keys.PageDown) { SetValue(_value - 0.05); return true; }
        if (k == Keys.PageUp) { SetValue(_value + 0.05); return true; }
        if (k == Keys.Home) { SetValue(MinVal); return true; }
        if (k == Keys.End) { SetValue(MaxVal); return true; }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    protected override void OnMouseEnter(EventArgs e)
    {
        base.OnMouseEnter(e);
        if (!Focused) Focus();
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        if (!Focused) Focus();
        _dragging = true;
        Capture = true;
        UpdateFromX(e.X);
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (!_hover) { _hover = true; Invalidate(); }
        if (_dragging) UpdateFromX(e.X);
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (_dragging) { _dragging = false; Capture = false; Invalidate(); }
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if (_hover) { _hover = false; Invalidate(); }
    }

    protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); Invalidate(); }
    protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); Invalidate(); }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(BackColor);

        var textCol = _dark ? Color.FromArgb(232, 236, 242) : Color.FromArgb(28, 32, 38);
        var mutedCol = _dark ? Color.FromArgb(160, 168, 180) : Color.FromArgb(95, 104, 118);
        var accent = _dark ? Color.FromArgb(99, 179, 255) : Color.FromArgb(37, 99, 235);
        var trackBg = _dark ? Color.FromArgb(68, 72, 82) : Color.FromArgb(214, 220, 228);

        int pct = (int)Math.Round(_value * 100);
        string pctTxt = _tr ? $"%{pct}" : $"{pct}%";
        using var f = new Font("Segoe UI", 8.2f, FontStyle.Regular, GraphicsUnit.Point);
        using var fp = new Font("Consolas", 8.2f, FontStyle.Bold, GraphicsUnit.Point);
        TextRenderer.DrawText(g, _label, f, new Rectangle(8, 3, Width - 52, 16), textCol,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
        TextRenderer.DrawText(g, pctTxt, fp, new Rectangle(Width - 46, 3, 38, 16), Focused ? accent : mutedCol,
            TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);

        var tr = TrackRect;
        double ratio = Math.Clamp((_value - MinVal) / (MaxVal - MinVal), 0.0, 1.0);
        using (var path = WidgetDrawUtil.RoundedRect(tr, 3f))
        using (var br = new SolidBrush(trackBg))
            g.FillPath(br, path);

        int fillW = (int)Math.Round(tr.Width * ratio);
        if (fillW > 1)
        {
            using var fpath = WidgetDrawUtil.RoundedRect(new RectangleF(tr.X, tr.Y, fillW, tr.Height), 3f);
            using var fbr = new SolidBrush(accent);
            g.FillPath(fbr, fpath);
        }

        float thumbX = tr.X + (float)(tr.Width * ratio);
        float thumbY = tr.Y + tr.Height / 2f;
        float r = (_dragging || _hover || Focused) ? 6.5f : 5.5f;
        using (var tbr = new SolidBrush(accent))
        using (var tpen = new Pen(_dark ? Color.FromArgb(30, 32, 36) : Color.White, 1.5f))
        {
            g.FillEllipse(tbr, thumbX - r, thumbY - r, r * 2, r * 2);
            g.DrawEllipse(tpen, thumbX - r, thumbY - r, r * 2, r * 2);
        }
    }
}

/// <summary>Inline 3x3 background selector hosted directly inside the widget right-click menu (no 2nd popup):
/// Paper, White, Acrylic, Black, Seasons, Matrix, Pixels, Custom, and Colorwheel.</summary>
internal sealed class WidgetBgPickerPanel : Control
{
    private static readonly string[] Keys = { "paper", "white", "acrylic", "black", "seasonal", "matrix", "pixels", "custom", "color" };
    private string[] _labels = { "Paper", "White", "Acrylic", "Black", "Seasons", "Matrix", "Pixels", "Custom", "Color" };
    private string _activeBg = "acrylic";
    private bool _dark = true;
    private int _hoverIdx = -1;
    public event Action<string>? BackgroundPicked;

    public WidgetBgPickerPanel()
    {
        DoubleBuffered = true;
        Size = new Size(196, 146);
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
            ShortLabel(theme.LBgPixels, "Pixels"),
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
        int col = idx % 3, row = idx / 3;
        int pad = 4, gap = 4;
        int cw = (Width - pad * 2 - gap * 2) / 3;
        int ch = (Height - pad * 2 - gap * 2) / 3;
        return new Rectangle(pad + col * (cw + gap), pad + row * (ch + gap), cw, ch);
    }

    private int HitIndex(Point pt)
    {
        for (int i = 0; i < Keys.Length; i++)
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

        using var labelFont = new Font("Segoe UI", 7.3f, FontStyle.Regular, GraphicsUnit.Point);
        for (int i = 0; i < Keys.Length; i++)
        {
            var r = CellRect(i);
            var key = Keys[i];
            bool active = key == "color" ? isColorActive : string.Equals(_activeBg, key, StringComparison.OrdinalIgnoreCase);
            bool hover = i == _hoverIdx;

            using var cardPath = Rounded(r, 6);
            using (var cb = new SolidBrush(hover ? cardHover : cardBg)) g.FillPath(cb, cardPath);
            using (var cp = new Pen(active ? accent : borderCol, active ? 1.6f : 1f)) g.DrawPath(cp, cardPath);

            var sw = new Rectangle(r.X + 4, r.Y + 4, r.Width - 8, 19);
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
            else if (key == "pixels")
            {
                using var b = new LinearGradientBrush(sw, Color.FromArgb(0x09, 0x0B, 0x14), Color.FromArgb(0x13, 0x18, 0x2D), 135f);
                g.FillPath(b, swPath);
                using var gp = new Pen(Color.FromArgb(40, 129, 140, 248), 1f);
                for (int gx = sw.X + 6; gx < sw.Right; gx += 6) g.DrawLine(gp, gx, sw.Y, gx, sw.Bottom);
                for (int gy = sw.Y + 6; gy < sw.Bottom; gy += 6) g.DrawLine(gp, sw.X, gy, sw.Right, gy);
                using var p1 = new SolidBrush(Color.FromArgb(0x81, 0x8C, 0xF8));
                using var p2 = new SolidBrush(Color.FromArgb(0xFB, 0xBF, 0x24));
                using var p3 = new SolidBrush(Color.FromArgb(0x38, 0xBD, 0xF8));
                g.FillRectangle(p1, sw.X + 8, sw.Y + 4, 4, 4);
                g.FillRectangle(p2, sw.X + sw.Width / 2 - 2, sw.Y + 10, 4, 4);
                g.FillRectangle(p3, sw.Right - 14, sw.Y + 5, 4, 4);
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
    public event Action? OverlineClicked;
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
            cp.ExStyle |= WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TOPMOST;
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
        Add("overline", "O", 26, FontStyle.Regular);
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

    public void UpdateState(bool dark, FontStyle activeStyle, float currentFontPx, bool activeOverline = false)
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
                "overline" => activeOverline,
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
            case "overline": OverlineClicked?.Invoke(); break;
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
        foreach (int afterIdx in new[] { 4, 7, 13 })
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
                var tc = b.Active ? activeFg : fg;
                using var f = new Font("Segoe UI", 9f, b.Style, GraphicsUnit.Point);
                TextRenderer.DrawText(g, b.Text, f, b.Rect, tc,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                if (b.Id == "overline")
                {
                    using var op = new Pen(tc, 1f);
                    g.DrawLine(op, b.Rect.X + 8, b.Rect.Y + 5, b.Rect.Right - 9, b.Rect.Y + 5);
                }
            }
        }
    }
}

internal sealed class WidgetTimelineItem
{
    public int LineIdx;
    public int ItemIdx;
    public string CmdPrefix = "/timeline";
    public string Label = "";
    public string StartStr = "";
    public string EndStr = "";
    public DateTime StartDate;
    public DateTime EndDate;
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
                // The last known value stays, but its time moves on: without that a stale value plus a failing service
                // (no network, daily limit) asked again at once after every answer, thousands of times
                _cache[k] = _cache.TryGetValue(k, out var old)
                    ? (DateTime.UtcNow, old.text, old.bad)
                    : (DateTime.UtcNow, lang == "tr" ? "⚠ Hava Durumu Alınamadı" : "⚠ Weather Unavailable", true);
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
            1 => ("🌤", tr ? "Çoğunlukla Açık" : "Mostly Clear"),
            2 => ("⛅", tr ? "Parçalı Bulutlu" : "Partly Cloudy"),
            3 => ("☁", tr ? "Kapalı" : "Overcast"),
            45 or 48 => ("🌫", tr ? "Sisli" : "Fog"),
            51 or 53 or 55 => ("🌦", tr ? "Çisenti" : "Drizzle"),
            56 or 57 or 66 or 67 => ("🧊", tr ? "Dondurucu Yağmur" : "Freezing Rain"),
            61 or 63 or 65 => ("🌧", tr ? "Yağmurlu" : "Rain"),
            71 or 73 or 75 or 77 => ("🌨", tr ? "Karlı" : "Snow"),
            80 or 81 or 82 => ("🌦", tr ? "Sağanak" : "Showers"),
            85 or 86 => ("🌨", tr ? "Kar Sağanağı" : "Snow Showers"),
            95 or 96 or 99 => ("⛈", tr ? "Gök Gürültülü Fırtına" : "Thunderstorm"),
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

    /// <summary>Same colour with its alpha multiplied by k (0..1): the command-card opacity setting.</summary>
    public static Color ScaleAlpha(Color c, double k) => Color.FromArgb((int)Math.Round(c.A * Math.Clamp(k, 0, 1)), c.R, c.G, c.B);

    public static Color Mix(Color a, Color b, double k)
    {
        k = Math.Clamp(k, 0, 1);
        return Color.FromArgb(
            (int)Math.Round(a.R + (b.R - a.R) * k),
            (int)Math.Round(a.G + (b.G - a.G) * k),
            (int)Math.Round(a.B + (b.B - a.B) * k));
    }
}

/// <summary>Modern rounded pill button matching the desktop app's .cmd-run-btn.on-prefix style, with hover top-right × delete badge.</summary>
internal sealed class WidgetCmdPill : Control
{
    public const int PadTop = 5;
    public const int PadRight = 0;
    private readonly string _label;
    private readonly Color _cover;
    private readonly Color _accent;
    private readonly Color _ink;
    private readonly bool _canDelete;
    private readonly double _cmdOpacity;
    private bool _hover;
    private bool _hoverDel;
    private bool _pressed;

    public event Action? RunRequested;
    public event Action? DeleteRequested;

    public WidgetCmdPill(string label, Color cover, Color accent, Color ink, bool canDelete = true, double cmdOpacity = 1.0)
    {
        _label = label;
        _cover = cover;
        _accent = accent;
        _ink = ink;
        _cmdOpacity = Math.Clamp(cmdOpacity, 0.0, 1.0);
        _canDelete = canDelete;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        Cursor = Cursors.Hand;
        TabStop = false;
        BackColor = cover;
    }

    private RectangleF PillRect => new(0.5f, PadTop + 0.5f, Math.Max(16, Width - PadRight - 1.5f), Math.Max(14, Height - PadTop - 1.5f));
    private RectangleF DelRect => new(Math.Max(0, Width - 13.5f), 0.5f, 13f, 13f);

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = false; _hoverDel = false; _pressed = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        bool hd = _canDelete && _hover && DelRect.Contains(e.Location);
        if (hd != _hoverDel) { _hoverDel = hd; Invalidate(); }
        base.OnMouseMove(e);
    }
    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button == MouseButtons.Left)
        {
            if (_canDelete && DelRect.Contains(e.Location))
            {
                DeleteRequested?.Invoke();
                return;
            }
            _pressed = true;
            Invalidate();
        }
        base.OnMouseDown(e);
    }
    protected override void OnMouseUp(MouseEventArgs e)
    {
        bool wasPressed = _pressed;
        _pressed = false;
        Invalidate();
        if (wasPressed && e.Button == MouseButtons.Left && ClientRectangle.Contains(e.Location))
            RunRequested?.Invoke();
        base.OnMouseUp(e);
    }

    public Action<Graphics, Control>? PaintBackdrop;

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        if (PaintBackdrop != null) PaintBackdrop(g, this);
        else g.Clear(_cover);

        var rect = PillRect;
        float radius = rect.Height / 2f;
        var fill = PaintBackdrop != null
            ? WidgetDrawUtil.ScaleAlpha(Color.FromArgb(_pressed ? 108 : (_hover ? 88 : 56), _accent), _cmdOpacity)
            : WidgetDrawUtil.Mix(_cover, _accent, (_pressed ? 0.42 : (_hover ? 0.34 : 0.22)) * _cmdOpacity);
        var border = WidgetDrawUtil.Mix(_cover, _accent, _hover ? 0.72 : 0.55);
        var fg = WidgetDrawUtil.Mix(_ink, _accent, 0.55);

        using (var path = WidgetDrawUtil.RoundedRect(rect, radius))
        using (var br = new SolidBrush(fill))
        using (var pen = new Pen(border, 1f))
        {
            g.FillPath(br, path);
            g.DrawPath(pen, path);
        }

        // Crisp vector play triangle + label (scales down cleanly so narrow prefixes never cover following text)
        bool tight = rect.Width < 38f;
        using var f = new Font("Consolas", tight ? 8f : (rect.Width < 44f ? 8.5f : 9.5f), FontStyle.Bold, GraphicsUnit.Pixel);
        var textSz = TextRenderer.MeasureText(_label, f, Size.Empty, TextFormatFlags.NoPadding);
        float triW = tight ? 4.5f : 6f, triH = tight ? 6f : 7f, gap = tight ? 1.5f : 3f;
        float totalW = triW + gap + textSz.Width;
        float startX = rect.X + Math.Max(2f, (rect.Width - totalW) / 2f);
        float cy = rect.Y + rect.Height / 2f;

        var tri = new[]
        {
            new PointF(startX, cy - triH / 2f),
            new PointF(startX + triW, cy),
            new PointF(startX, cy + triH / 2f)
        };
        using (var tbr = new SolidBrush(fg)) g.FillPolygon(tbr, tri);

        int tx = (int)Math.Round(startX + triW + gap);
        TextRenderer.DrawText(g, _label, f, new Rectangle(tx, (int)rect.Y, Math.Max(4, (int)rect.Right - tx - 1), (int)rect.Height), fg,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);

        if (_hover && _canDelete)
            DrawDeleteBadge(g, DelRect, _cover, _hoverDel);
    }

    internal static void DrawDeleteBadge(Graphics g, RectangleF r, Color bgBase, bool hot)
    {
        var danger = Color.FromArgb(239, 68, 68);
        using (var br = new SolidBrush(hot ? danger : WidgetDrawUtil.Mix(bgBase, danger, 0.16)))
        using (var pen = new Pen(danger, 1f))
        {
            g.FillEllipse(br, r);
            g.DrawEllipse(pen, r);
        }
        float cx = r.X + r.Width / 2f, cy = r.Y + r.Height / 2f, d = 2.6f;
        using var xp = new Pen(hot ? Color.White : danger, 1.5f) { StartCap = LineCap.Round, EndCap = LineCap.Round };
        g.DrawLine(xp, cx - d, cy - d, cx + d, cy + d);
        g.DrawLine(xp, cx + d, cy - d, cx - d, cy + d);
    }
}

/// <summary>Opaque line cover + rounded weather pill replacing raw "/weather Place @lat,lon" coordinates, with hover top-right × delete badge.</summary>
internal sealed class WidgetWeatherPill : Control
{
    private readonly Color _cover;
    private readonly Color _ink;
    private readonly bool _dark;
    private readonly bool _bad;
    private readonly int _firstLineH;
    private readonly bool _canDelete;
    private readonly double _cmdOpacity;
    private string _text;
    private bool _hover;
    private bool _hoverDel;
    private RectangleF _pillRect;
    private RectangleF _delRect;

    public event Action? RefreshRequested;
    public event Action? DeleteRequested;

    public WidgetWeatherPill(string text, Color cover, Color ink, bool dark, bool bad, int firstLineH = 22, bool canDelete = true, double cmdOpacity = 1.0)
    {
        _text = text;
        _cover = cover;
        _ink = ink;
        _dark = dark;
        _bad = bad;
        _cmdOpacity = Math.Clamp(cmdOpacity, 0.0, 1.0);
        _firstLineH = Math.Max(20, firstLineH);
        _canDelete = canDelete;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        Cursor = Cursors.Hand;
        TabStop = false;
        BackColor = cover;
    }

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = false; _hoverDel = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        bool hd = _canDelete && _hover && _delRect.Width > 0 && _delRect.Contains(e.Location);
        if (hd != _hoverDel) { _hoverDel = hd; Invalidate(); }
        base.OnMouseMove(e);
    }
    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button == MouseButtons.Left)
        {
            if (_canDelete && _delRect.Width > 0 && _delRect.Contains(e.Location))
            {
                DeleteRequested?.Invoke();
                return;
            }
            if (_pillRect.Width <= 0 || _pillRect.Contains(e.Location))
            {
                RefreshRequested?.Invoke();
                return;
            }
        }
        base.OnMouseDown(e);
    }

    public Action<Graphics, Control>? PaintBackdrop;

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        // Opaque mask covers every wrapped visual line of "/weather Place @lat,lon"
        if (PaintBackdrop != null) PaintBackdrop(g, this);
        else g.Clear(_cover);

        using var f = new Font("Segoe UI Semibold", 11.5f, FontStyle.Regular, GraphicsUnit.Pixel);
        // The pill must fit inside its own text line, otherwise its bottom is cut off and the next line covers it
        int pillH = Math.Clamp(Math.Min(_firstLineH, Height) - 2, 16, 22);
        int textW = TextRenderer.MeasureText(g, _text, f, new Size(int.MaxValue, pillH), TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding).Width;
        int pillW = Math.Min(Width - 10, textW + 24);
        int py = Math.Max(1, (Math.Min(_firstLineH, Height) - pillH) / 2);
        var rect = new RectangleF(0.5f, py + 0.5f, Math.Max(20, pillW - 1), pillH - 1);
        _pillRect = rect;
        _delRect = new RectangleF(Math.Min(Width - 14.5f, rect.Right - 7f), Math.Max(0.5f, rect.Y - 4.5f), 13.5f, 13.5f);

        var accent = _bad ? Color.FromArgb(239, 68, 68) : Color.FromArgb(56, 189, 248);
        var fill = PaintBackdrop != null
            ? WidgetDrawUtil.ScaleAlpha(Color.FromArgb(_hover ? 76 : 52, accent), _cmdOpacity)
            : WidgetDrawUtil.Mix(_cover, accent, (_hover ? 0.30 : 0.20) * _cmdOpacity);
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

        if (_hover && _canDelete)
            WidgetCmdPill.DrawDeleteBadge(g, _delRect, _cover, _hoverDel);
    }
}

/// <summary>Opaque line cover + rounded link pill replacing a standalone http(s) URL, with outer top-right × delete badge.</summary>
/// <summary>Contact number actions (app and widgets): phone, SMS, or open the chat in WhatsApp / Telegram / Signal.</summary>
internal static class WidgetPhoneActions
{
    public static readonly (string kind, string key, string en, string tr)[] Messengers =
    {
        ("whatsapp", "phoneWhatsApp", "WhatsApp", "WhatsApp"), ("telegram", "phoneTelegram", "Telegram", "Telegram"), ("signal", "phoneSignal", "Signal", "Signal")
    };
    /// <summary>International digits without "+": "+90 555…", "0090 555…", "0555…" (Turkish) -> "90555…".</summary>
    public static string Digits(string phone, bool tr)
    {
        var raw = (phone ?? "").Trim();
        var d = new string(raw.Where(char.IsDigit).ToArray());
        if (d.Length == 0) return "";
        if (raw.StartsWith("+")) return d;
        if (d.StartsWith("00")) return d.Substring(2);
        if (d.StartsWith("0") && tr) return "90" + d.Substring(1);
        return d;
    }
    private static bool Registered(string scheme)
    {
        try { using var k = Microsoft.Win32.Registry.ClassesRoot.OpenSubKey(scheme); return k != null && k.GetValue("URL Protocol") != null; }
        catch { return false; }
    }
    private static bool Open(string uri)
    {
        var scheme = uri.Substring(0, Math.Max(0, uri.IndexOf(':')));
        if (!scheme.Equals("https", StringComparison.OrdinalIgnoreCase) && !Registered(scheme)) return false;
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(uri) { UseShellExecute = true }); return true; }
        catch { return false; }
    }
    public static bool Run(string kind, string digits)
    {
        digits = new string((digits ?? "").Where(char.IsDigit).ToArray());
        if (digits.Length < 5 || digits.Length > 15) return false;
        return kind switch
        {
            "call" => Open("tel:+" + digits),
            "sms" => Open("sms:+" + digits),
            "whatsapp" => Open("whatsapp://send?phone=" + digits) || Open("https://wa.me/" + digits),
            "telegram" => Open("tg://resolve?phone=" + digits) || Open("https://t.me/+" + digits),
            "signal" => Open("sgnl://signal.me/#p/+" + digits) || Open("https://signal.me/#p/+" + digits),
            _ => false
        };
    }
}

internal sealed class WidgetLinkPill : Control
{
    private readonly Color _cover;
    private readonly Color _accent;
    private readonly bool _dark;
    private readonly int _firstLineH;
    private readonly bool _canDelete;
    private readonly string _text;
    private bool _hover;
    private bool _hoverDel;
    private RectangleF _pillRect;
    private RectangleF _delRect;

    public event Action? OpenRequested;
    public event Action? DeleteRequested;

    public WidgetLinkPill(string label, Color cover, Color accent, bool dark, int firstLineH = 22, bool canDelete = true, string prefix = "🔗 ")
    {
        _text = (prefix ?? "") + label;
        _cover = cover;
        _accent = accent;
        _dark = dark;
        _firstLineH = Math.Max(20, firstLineH);
        _canDelete = canDelete;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        Cursor = Cursors.Hand;
        TabStop = false;
        BackColor = cover;
    }

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = false; _hoverDel = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        bool hd = _canDelete && _hover && _delRect.Width > 0 && _delRect.Contains(e.Location);
        if (hd != _hoverDel) { _hoverDel = hd; Invalidate(); }
        base.OnMouseMove(e);
    }
    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button == MouseButtons.Left)
        {
            if (_canDelete && _delRect.Width > 0 && _delRect.Contains(e.Location))
            {
                DeleteRequested?.Invoke();
                return;
            }
            if (_pillRect.Width <= 0 || _pillRect.Contains(e.Location))
            {
                OpenRequested?.Invoke();
                return;
            }
        }
        base.OnMouseDown(e);
    }

    public Action<Graphics, Control>? PaintBackdrop;

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        if (PaintBackdrop != null) PaintBackdrop(g, this);
        else g.Clear(_cover);

        using var f = new Font("Segoe UI Semibold", 11.5f, FontStyle.Regular, GraphicsUnit.Pixel);
        int pillH = Math.Clamp(Math.Min(_firstLineH, Height) - 2, 16, 22);
        int textW = TextRenderer.MeasureText(g, _text, f, new Size(int.MaxValue, pillH), TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding).Width;
        int pillW = Math.Min(Width - 10, textW + 22);
        int py = Math.Max(1, (Math.Min(_firstLineH, Height) - pillH) / 2);
        var rect = new RectangleF(0.5f, py + 0.5f, Math.Max(28, pillW - 1), pillH - 1);
        _pillRect = rect;
        _delRect = new RectangleF(Math.Min(Width - 14.5f, rect.Right - 7f), Math.Max(0.5f, rect.Y - 4.5f), 13.5f, 13.5f);

        var fill = WidgetDrawUtil.Mix(_cover, _accent, _hover ? 0.24 : 0.14);
        var border = WidgetDrawUtil.Mix(_cover, _accent, _hover ? 0.72 : 0.45);
        var fg = _dark ? Color.FromArgb(147, 197, 253) : Color.FromArgb(37, 99, 235);

        using (var path = WidgetDrawUtil.RoundedRect(rect, 8f))
        using (var br = new SolidBrush(fill))
        using (var pen = new Pen(border, 1f))
        {
            g.FillPath(br, path);
            g.DrawPath(pen, path);
        }

        TextRenderer.DrawText(g, _text, f, new Rectangle(9, py, Math.Max(8, pillW - 18), pillH), fg,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);

        if (_hover && _canDelete)
            WidgetCmdPill.DrawDeleteBadge(g, _delRect, _cover, _hoverDel);
    }
}

/// <summary>Opaque mask hiding raw "/timeline (...)" syntax in the widget editor so only the graphic remains.</summary>
internal sealed class WidgetLineMask : Control
{
    public WidgetLineMask(Color cover)
    {
        BackColor = cover;
        TabStop = false;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
    }
    protected override void OnPaint(PaintEventArgs e) => e.Graphics.Clear(BackColor);
}

/// <summary>Inline interactive timeline card placed directly over its "/timeline (...)" line, supporting click-to-edit, hover-× delete, and vertical drag-and-drop to another line.</summary>
internal sealed class WidgetTimelineCard : Control
{
    private readonly WidgetTheme _theme;
    private readonly Color _cover;
    private readonly bool _canEdit;
    private int _hoverIdx = -1;
    private bool _hoverDel;
    private int _pulsePhase;
    private bool _mouseDown;
    private bool _clickingDel;
    private int _clickingDelIdx = -1;
    private bool _dragging;
    private bool _resizing;
    private Point _downScreen;
    private int _origTop;
    private Size _origSize;
    private int _maxWidth = 600;

    public int LineIdx { get; }
    public List<WidgetTimelineItem> Items { get; }
    public event Action<int>? EditRequested;
    public event Action<WidgetTimelineItem>? DeleteItemRequested;
    public event Action<WidgetTimelineCard, int>? DragMoved;
    public event Action<WidgetTimelineCard, int>? DragFinished;
    public event Action<WidgetTimelineCard, Size>? ResizeFinished;
    public event Action<WidgetTimelineCard>? FullWidthRequested;

    public const int RowH = 32;
    public const int RowGap = 4;

    public WidgetTimelineCard(int lineIdx, List<WidgetTimelineItem> items, WidgetTheme theme, Color cover, bool canEdit, int maxWidth = 600)
    {
        LineIdx = lineIdx;
        Items = items;
        _theme = theme;
        _cover = cover;
        _canEdit = canEdit;
        _maxWidth = Math.Max(140, maxWidth);
        BackColor = cover;
        TabStop = false;
        Cursor = canEdit ? Cursors.Hand : Cursors.Default;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    }

    public static int MeasureHeight(int itemCount)
    {
        if (itemCount <= 0) return RowH + 4;
        return itemCount * RowH + (itemCount - 1) * RowGap + 4;
    }

    public void SetPulsePhase(int phase)
    {
        _pulsePhase = phase;
        if (Items.Any(t => t.Urgent)) Invalidate();
    }

    private int DynamicRowHeight => Math.Max(RowH, (Height - 4 - Math.Max(0, Items.Count - 1) * RowGap) / Math.Max(1, Items.Count));
    private Rectangle ItemRect(int i)
    {
        int rh = DynamicRowHeight;
        return new Rectangle(0, 2 + i * (rh + RowGap), Math.Max(40, Width), rh);
    }
    private RectangleF DelRect(Rectangle r) => new RectangleF(r.Right - 15.5f, r.Y + 2f, 13.5f, 13.5f);
    private Rectangle ResizeRect => new Rectangle(Math.Max(0, Width - 14), Math.Max(0, Height - 14), 14, 14);

    private (int idx, bool del) HitTest(Point pt)
    {
        for (int i = 0; i < Items.Count; i++)
        {
            var r = ItemRect(i);
            if (!r.Contains(pt)) continue;
            bool del = _canEdit && DelRect(r).Contains(pt);
            return (i, del);
        }
        return (-1, false);
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        if (!_dragging && !_resizing && (_hoverIdx != -1 || _hoverDel)) { _hoverIdx = -1; _hoverDel = false; Invalidate(); }
        base.OnMouseLeave(e);
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button == MouseButtons.Right)
        {
            if (_canEdit)
            {
                Width = _maxWidth;
                Invalidate();
                FullWidthRequested?.Invoke(this);
            }
            return;
        }
        if (e.Button != MouseButtons.Left) return;
        _downScreen = PointToScreen(e.Location);
        _origTop = Top;
        _origSize = Size;
        if (_canEdit && ResizeRect.Contains(e.Location))
        {
            _mouseDown = true;
            _resizing = true;
            _dragging = false;
            _clickingDel = false;
            Cursor = Cursors.SizeNWSE;
            BringToFront();
            Capture = true;
            return;
        }
        var (idx, del) = HitTest(e.Location);
        _mouseDown = true;
        _resizing = false;
        _clickingDel = del && idx >= 0;
        _clickingDelIdx = idx;
        _dragging = false;
        Capture = true;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (_mouseDown && _resizing)
        {
            var cur = PointToScreen(e.Location);
            int nw = Math.Max(140, Math.Min(_maxWidth, _origSize.Width + (cur.X - _downScreen.X)));
            int nh = Math.Max(MeasureHeight(Items.Count), Math.Min(360, _origSize.Height + (cur.Y - _downScreen.Y)));
            Size = new Size(nw, nh);
            Invalidate();
            return;
        }
        if (_mouseDown && _canEdit && !_clickingDel)
        {
            var cur = PointToScreen(e.Location);
            int dy = cur.Y - _downScreen.Y;
            int dx = cur.X - _downScreen.X;
            if (!_dragging && (Math.Abs(dy) > 5 || Math.Abs(dx) > 5))
            {
                _dragging = true;
                Cursor = Cursors.SizeNS;
                BringToFront();
            }
            if (_dragging)
            {
                Top = Math.Max(0, _origTop + dy);
                DragMoved?.Invoke(this, Top);
                Invalidate();
                return;
            }
        }
        if (_canEdit && ResizeRect.Contains(e.Location))
        {
            Cursor = Cursors.SizeNWSE;
            return;
        }
        Cursor = _canEdit ? Cursors.Hand : Cursors.Default;
        var (idx, del) = HitTest(e.Location);
        if (idx != _hoverIdx || del != _hoverDel)
        {
            _hoverIdx = idx;
            _hoverDel = del;
            Invalidate();
        }
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (!_mouseDown) return;
        bool wasResize = _resizing;
        bool wasDrag = _dragging;
        bool wasDel = _clickingDel;
        int delIdx = _clickingDelIdx;
        _mouseDown = false;
        _resizing = false;
        _dragging = false;
        _clickingDel = false;
        _clickingDelIdx = -1;
        Capture = false;
        Cursor = _canEdit ? Cursors.Hand : Cursors.Default;

        if (wasResize)
        {
            ResizeFinished?.Invoke(this, Size);
            return;
        }
        if (wasDel)
        {
            var (idx, del) = HitTest(e.Location);
            if (del && idx == delIdx && idx >= 0 && idx < Items.Count)
                DeleteItemRequested?.Invoke(Items[idx]);
            return;
        }
        if (wasDrag)
        {
            DragFinished?.Invoke(this, Top);
            return;
        }
        if (_canEdit && ClientRectangle.Contains(e.Location))
            EditRequested?.Invoke(LineIdx);
    }

    public Action<Graphics, Control>? PaintBackdrop;

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        if (PaintBackdrop != null) PaintBackdrop(g, this);
        else g.Clear(_cover);
        using var lf = new Font("Segoe UI Semibold", 10.5f, FontStyle.Regular, GraphicsUnit.Pixel);
        using var sf = new Font("Segoe UI", 9f, FontStyle.Bold, GraphicsUnit.Pixel);
        using var df = new Font("Segoe UI", 8.5f, FontStyle.Regular, GraphicsUnit.Pixel);
        int jitter = _pulsePhase < 10 ? ((_pulsePhase % 2 == 0) ? 1 : -1) : 0;

        for (int i = 0; i < Items.Count; i++)
        {
            var tl = Items[i];
            var r = ItemRect(i);
            int jx = (tl.Urgent && !_dragging) ? jitter : 0;
            var dr = new Rectangle(r.X + jx, r.Y, r.Width - 1, r.Height - 1);
            bool hovered = (i == _hoverIdx) || _dragging || _resizing;

            var cardFill = tl.Urgent
                ? WidgetDrawUtil.Mix(_cover, Color.FromArgb(239, 68, 68), 0.16)
                : (tl.Warn ? WidgetDrawUtil.Mix(_cover, tl.AccentColor, 0.10)
                    : (hovered ? WidgetDrawUtil.Mix(_cover, _theme.Accent, 0.10)
                        : (PaintBackdrop != null
                            ? WidgetDrawUtil.ScaleAlpha(_theme.Dark ? Color.FromArgb(24, 255, 255, 255) : Color.FromArgb(14, 15, 23, 42), _theme.CmdOpacity)
                            : (_theme.Dark ? WidgetDrawUtil.Mix(_cover, Color.White, 0.05 * _theme.CmdOpacity) : WidgetDrawUtil.Mix(_cover, Color.Black, 0.03 * _theme.CmdOpacity)))));
            var cardBorder = (_dragging || _resizing) ? _theme.Accent
                : (tl.Urgent || tl.Warn ? WidgetDrawUtil.Mix(_cover, tl.AccentColor, 0.55)
                    : (hovered ? WidgetDrawUtil.Mix(_cover, _theme.Accent, 0.45) : _theme.Border));

            using (var path = WidgetDrawUtil.RoundedRect(new RectangleF(dr.X, dr.Y, dr.Width, dr.Height), 7f))
            using (var cbr = new SolidBrush(cardFill))
            using (var cpen = new Pen(cardBorder, (_dragging || _resizing) ? 1.5f : 1f))
            {
                g.FillPath(cbr, path);
                g.DrawPath(cpen, path);
            }

            int stW = Math.Min(dr.Width / 2, TextRenderer.MeasureText(tl.StatusText, sf, Size.Empty, TextFormatFlags.NoPadding).Width + 4);
            int topY = dr.Y + 2;
            int botY = Math.Max(dr.Y + 20, dr.Bottom - 12);
            int midY = topY + 13 + Math.Max(2, (botY - (topY + 13) - 4) / 2);

            TextRenderer.DrawText(g, tl.Label, lf, new Rectangle(dr.X + 7, topY, Math.Max(20, dr.Width - stW - 16), 13), _theme.Fore,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, tl.StatusText, sf, new Rectangle(dr.Right - stW - 7, topY, stW, 13), tl.AccentColor,
                TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);

            int tx = dr.X + 8, ty = midY, tw = Math.Max(20, dr.Width - 16), th = 4;
            var trackCol = _theme.Dark ? Color.FromArgb(55, 65, 81) : Color.FromArgb(215, 222, 232);
            using (var tpath = WidgetDrawUtil.RoundedRect(new RectangleF(tx, ty, tw, th), 2f))
            using (var tbr = new SolidBrush(trackCol))
                g.FillPath(tbr, tpath);
            float fw = (float)Math.Max(4, tw * tl.Pct / 100.0);
            using (var fpath = WidgetDrawUtil.RoundedRect(new RectangleF(tx, ty, fw, th), 2f))
            using (var fbr = new SolidBrush(tl.AccentColor))
                g.FillPath(fbr, fpath);
            float dotX = tx + (float)(tw * tl.Pct / 100.0);
            using (var dbr = new SolidBrush(tl.AccentColor))
            using (var dpen = new Pen(_cover, 1.5f))
            {
                g.FillEllipse(dbr, dotX - 4f, ty - 2f, 8f, 8f);
                g.DrawEllipse(dpen, dotX - 4f, ty - 2f, 8f, 8f);
            }

            TextRenderer.DrawText(g, tl.StartStr, df, new Rectangle(dr.X + 7, botY, dr.Width / 2 - 7, 11), _theme.Muted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, tl.EndStr, df, new Rectangle(dr.X + dr.Width / 2, botY, dr.Width / 2 - 14, 11), _theme.Muted,
                TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);

            if (i == _hoverIdx && _canEdit && !_dragging && !_resizing)
                WidgetCmdPill.DrawDeleteBadge(g, DelRect(r), _cover, _hoverDel);
        }

        if (_canEdit && !_dragging)
        {
            var gripCol = Color.FromArgb(_resizing ? 210 : 120, _theme.Muted);
            using var gpen = new Pen(gripCol, 1.2f);
            g.DrawLine(gpen, Width - 10, Height - 3, Width - 3, Height - 10);
            g.DrawLine(gpen, Width - 6, Height - 3, Width - 3, Height - 6);
        }
    }
}

internal sealed class WidgetTodoItem
{
    public bool Done;
    public string Text = "";
}

internal sealed class WidgetTodoLine
{
    public int LineIdx;
    public int LineStart;
    public int LineLen;
    public string Prefix = "/todo";
    public List<WidgetTodoItem> Items = new();
}

/// <summary>Inline interactive /todo checklist card in desktop widgets: click checkbox to toggle & sort done to bottom, click item to edit, right-click for full width, drag to move, resize within line width.</summary>
internal sealed class WidgetTodoCard : Control
{
    private readonly WidgetTheme _theme;
    private readonly Color _cover;
    private readonly bool _canEdit;
    private int _hoverIdx = -1;
    private bool _hoverChk;
    private bool _hoverDel;
    private bool _mouseDown;
    private bool _clickingDel;
    private int _clickingChkIdx = -1;
    private bool _dragging;
    private bool _resizing;
    private Point _downScreen;
    private int _origTop;
    private Size _origSize;
    private readonly int _maxWidth;

    public int LineIdx { get; }
    public List<WidgetTodoItem> Items { get; }
    public event Action<int, int>? ToggleItemRequested;
    public event Action<int>? EditRequested;
    public event Action<int>? DeleteListRequested;
    public event Action<WidgetTodoCard, int>? DragMoved;
    public event Action<WidgetTodoCard, int>? DragFinished;
    public event Action<WidgetTodoCard, Size>? ResizeFinished;
    public event Action<WidgetTodoCard>? FullWidthRequested;

    public const int RowH = 24;
    public const int PadY = 6;

    public WidgetTodoCard(int lineIdx, List<WidgetTodoItem> items, WidgetTheme theme, Color cover, bool canEdit, int maxWidth = 600)
    {
        LineIdx = lineIdx;
        Items = items;
        _theme = theme;
        _cover = cover;
        _canEdit = canEdit;
        _maxWidth = Math.Max(140, maxWidth);
        BackColor = cover;
        TabStop = false;
        Cursor = canEdit ? Cursors.Hand : Cursors.Default;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    }

    public static int MeasureHeight(int itemCount) => Math.Max(38, PadY * 2 + Math.Max(1, itemCount) * RowH + 4);

    private Rectangle ItemRect(int i) => new(4, PadY + i * RowH, Math.Max(40, Width - 8), RowH);
    private Rectangle CheckboxRect(int i)
    {
        var r = ItemRect(i);
        return new Rectangle(r.X + 4, r.Y + (RowH - 15) / 2, 15, 15);
    }
    private RectangleF DelRect => new(Width - 16.5f, 3f, 13.5f, 13.5f);
    private Rectangle ResizeRect => new(Math.Max(0, Width - 14), Math.Max(0, Height - 14), 14, 14);

    private (int idx, bool chk, bool del) HitTest(Point pt)
    {
        if (_canEdit && DelRect.Contains(pt)) return (-1, false, true);
        for (int i = 0; i < Items.Count; i++)
        {
            var r = ItemRect(i);
            if (!r.Contains(pt)) continue;
            var cb = Rectangle.Inflate(CheckboxRect(i), 3, 3);
            return (i, cb.Contains(pt), false);
        }
        return (-1, false, false);
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        if (!_dragging && !_resizing && (_hoverIdx != -1 || _hoverChk || _hoverDel))
        {
            _hoverIdx = -1; _hoverChk = false; _hoverDel = false;
            Invalidate();
        }
        base.OnMouseLeave(e);
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button == MouseButtons.Right)
        {
            if (_canEdit)
            {
                Width = _maxWidth;
                Invalidate();
                FullWidthRequested?.Invoke(this);
            }
            return;
        }
        if (e.Button != MouseButtons.Left) return;
        _downScreen = PointToScreen(e.Location);
        _origTop = Top;
        _origSize = Size;
        if (_canEdit && ResizeRect.Contains(e.Location))
        {
            _mouseDown = true; _resizing = true; _dragging = false; _clickingDel = false; _clickingChkIdx = -1;
            Cursor = Cursors.SizeNWSE;
            BringToFront();
            Capture = true;
            return;
        }
        var (idx, chk, del) = HitTest(e.Location);
        _mouseDown = true;
        _resizing = false;
        _dragging = false;
        _clickingDel = del;
        _clickingChkIdx = (chk && idx >= 0) ? idx : -1;
        Capture = true;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (_mouseDown && _resizing)
        {
            var cur = PointToScreen(e.Location);
            int nw = Math.Max(140, Math.Min(_maxWidth, _origSize.Width + (cur.X - _downScreen.X)));
            int nh = Math.Max(MeasureHeight(Items.Count), Math.Min(420, _origSize.Height + (cur.Y - _downScreen.Y)));
            Size = new Size(nw, nh);
            Invalidate();
            return;
        }
        if (_mouseDown && _canEdit && !_clickingDel && _clickingChkIdx < 0)
        {
            var cur = PointToScreen(e.Location);
            int dy = cur.Y - _downScreen.Y, dx = cur.X - _downScreen.X;
            if (!_dragging && (Math.Abs(dy) > 5 || Math.Abs(dx) > 5))
            {
                _dragging = true;
                Cursor = Cursors.SizeNS;
                BringToFront();
            }
            if (_dragging)
            {
                Top = Math.Max(0, _origTop + dy);
                DragMoved?.Invoke(this, Top);
                Invalidate();
                return;
            }
        }
        if (_canEdit && ResizeRect.Contains(e.Location)) { Cursor = Cursors.SizeNWSE; return; }
        Cursor = _canEdit ? Cursors.Hand : Cursors.Default;
        var (idx, chk, del) = HitTest(e.Location);
        if (idx != _hoverIdx || chk != _hoverChk || del != _hoverDel)
        {
            _hoverIdx = idx; _hoverChk = chk; _hoverDel = del;
            Invalidate();
        }
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (!_mouseDown) return;
        bool wasResize = _resizing, wasDrag = _dragging, wasDel = _clickingDel;
        int chkIdx = _clickingChkIdx;
        _mouseDown = false; _resizing = false; _dragging = false; _clickingDel = false; _clickingChkIdx = -1;
        Capture = false;
        Cursor = _canEdit ? Cursors.Hand : Cursors.Default;

        if (wasResize) { ResizeFinished?.Invoke(this, Size); return; }
        if (wasDel)
        {
            if (_canEdit && DelRect.Contains(e.Location)) DeleteListRequested?.Invoke(LineIdx);
            return;
        }
        if (chkIdx >= 0)
        {
            if (_canEdit && Rectangle.Inflate(CheckboxRect(chkIdx), 4, 4).Contains(e.Location))
                ToggleItemRequested?.Invoke(LineIdx, chkIdx);
            return;
        }
        if (wasDrag) { DragFinished?.Invoke(this, Top); return; }
        if (_canEdit && ClientRectangle.Contains(e.Location)) EditRequested?.Invoke(LineIdx);
    }

    public Action<Graphics, Control>? PaintBackdrop;

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        if (PaintBackdrop != null) PaintBackdrop(g, this);
        else using (var bg = new SolidBrush(_cover)) g.FillRectangle(bg, ClientRectangle);

        var cardRect = new Rectangle(0, 0, Math.Max(10, Width - 1), Math.Max(10, Height - 1));
        var cardFill = WidgetDrawUtil.ScaleAlpha(_theme.Dark ? Color.FromArgb(24, 255, 255, 255) : Color.FromArgb(14, 15, 23, 42), _theme.CmdOpacity);
        var cardBorder = (_dragging || _resizing) ? _theme.Accent : Color.FromArgb(_theme.Dark ? 70 : 55, _theme.Border);
        using (var path = WidgetDrawUtil.RoundedRect(cardRect, 8f))
        using (var br = new SolidBrush(cardFill))
        using (var pen = new Pen(cardBorder, (_dragging || _resizing) ? 1.5f : 1f))
        {
            g.FillPath(br, path);
            g.DrawPath(pen, path);
        }

        using var normFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
        using var doneFont = new Font("Segoe UI", 9.5f, FontStyle.Strikeout);
        for (int i = 0; i < Items.Count; i++)
        {
            var r = ItemRect(i);
            if (r.Y + 4 > Height - 4) break;
            var it = Items[i];
            if (i == _hoverIdx && !_dragging && !_resizing)
            {
                using var hbr = new SolidBrush(Color.FromArgb(_theme.Dark ? 20 : 12, _theme.Fore));
                using var hpath = WidgetDrawUtil.RoundedRect(r, 5f);
                g.FillPath(hbr, hpath);
            }
            var cb = CheckboxRect(i);
            using (var cbPath = WidgetDrawUtil.RoundedRect(cb, 4f))
            {
                if (it.Done)
                {
                    using var fbr = new SolidBrush(_theme.Accent);
                    g.FillPath(fbr, cbPath);
                    using var cpen = new Pen(Color.White, 1.8f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
                    g.DrawLines(cpen, new[] { new PointF(cb.X + 3.2f, cb.Y + 7.6f), new PointF(cb.X + 6.2f, cb.Y + 10.6f), new PointF(cb.X + 11.6f, cb.Y + 4.4f) });
                }
                else
                {
                    var bcol = (i == _hoverIdx && _hoverChk) ? _theme.Accent : Color.FromArgb(130, _theme.Muted);
                    using var bpen = new Pen(bcol, 1.4f);
                    g.DrawPath(bpen, cbPath);
                }
            }
            var txtRect = new Rectangle(cb.Right + 7, r.Y, Math.Max(20, r.Right - cb.Right - 22), r.Height);
            var txtColor = it.Done ? Color.FromArgb(135, _theme.Muted) : _theme.Fore;
            TextRenderer.DrawText(g, it.Text, it.Done ? doneFont : normFont, txtRect, txtColor,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
        }

        if (_canEdit && (_hoverDel || _hoverIdx >= 0) && !_dragging && !_resizing)
        {
            var dr = DelRect;
            using var dbr = new SolidBrush(_hoverDel ? Color.FromArgb(239, 68, 68) : Color.FromArgb(140, _theme.Muted));
            g.FillEllipse(dbr, dr);
            using var xpen = new Pen(Color.White, 1.5f) { StartCap = LineCap.Round, EndCap = LineCap.Round };
            g.DrawLine(xpen, dr.X + 4f, dr.Y + 4f, dr.Right - 4f, dr.Bottom - 4f);
            g.DrawLine(xpen, dr.Right - 4f, dr.Y + 4f, dr.X + 4f, dr.Bottom - 4f);
        }

        if (_canEdit && !_dragging)
        {
            var gripCol = Color.FromArgb(_resizing ? 210 : 120, _theme.Muted);
            using var gpen = new Pen(gripCol, 1.2f);
            g.DrawLine(gpen, Width - 10, Height - 3, Width - 3, Height - 10);
            g.DrawLine(gpen, Width - 6, Height - 3, Width - 3, Height - 6);
        }
    }
}

/// <summary>Theme-matched rounded modal button for WidgetConfirmDialog.</summary>
internal sealed class WidgetDialogButton : Control
{
    private bool _primary;
    private readonly WidgetTheme _theme;
    private bool _hover;
    private bool _pressed;

    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public bool Primary
    {
        get => _primary;
        set { if (_primary != value) { _primary = value; Invalidate(); } }
    }

    // Icon buttons (Copy / Paste) draw a Windows icon-font glyph instead of text
    public const string GlyphCopy = "";
    public const string GlyphPaste = "";
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public bool Glyph { get; set; }
    private static string? _glyphFamily;
    private static string GlyphFamily
    {
        get
        {
            if (_glyphFamily != null) return _glyphFamily;
            try
            {
                using var fonts = new System.Drawing.Text.InstalledFontCollection();
                var names = new HashSet<string>(fonts.Families.Select(f => f.Name), StringComparer.OrdinalIgnoreCase);
                _glyphFamily = names.Contains("Segoe Fluent Icons") ? "Segoe Fluent Icons" : "Segoe MDL2 Assets";
            }
            catch { _glyphFamily = "Segoe MDL2 Assets"; }
            return _glyphFamily;
        }
    }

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

        using var f = Glyph ? new Font(GlyphFamily, 13f, FontStyle.Regular, GraphicsUnit.Pixel)
            : new Font(_primary ? "Segoe UI Semibold" : "Segoe UI", 12.5f, FontStyle.Regular, GraphicsUnit.Pixel);
        TextRenderer.DrawText(g, Text, f, ClientRectangle, fg,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
    }
}

/// <summary>Vector eye toggle matching the main app's SVG password-visibility icon (eye-off / eye-on).</summary>
internal sealed class WidgetEyeButton : Control
{
    private readonly WidgetTheme _theme;
    private readonly Color _bg;
    private bool _hover;
    private bool _revealed;

    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public bool Revealed
    {
        get => _revealed;
        set { if (_revealed == value) return; _revealed = value; Invalidate(); }
    }

    public WidgetEyeButton(WidgetTheme theme, Color bg)
    {
        _theme = theme;
        _bg = bg;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
        Cursor = Cursors.Hand;
        TabStop = false;
        MouseEnter += (_, _) => { _hover = true; Invalidate(); };
        MouseLeave += (_, _) => { _hover = false; Invalidate(); };
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.Clear(_bg);
        if (_hover)
        {
            using var hPath = WidgetDrawUtil.RoundedRect(new RectangleF(2f, 2f, Width - 4f, Height - 4f), 6f);
            using var hBr = new SolidBrush(WidgetDrawUtil.Mix(_bg, _theme.Fore, 0.08));
            g.FillPath(hBr, hPath);
        }

        // Draw 24x24 app SVG coordinate space centered inside the button (16x16 logical size)
        float size = Math.Min(Width, Height) * 0.56f;
        float ox = (Width - size) / 2f;
        float oy = (Height - size) / 2f;
        float s = size / 24f;
        PointF P(float x, float y) => new(ox + x * s, oy + y * s);

        var col = _revealed ? _theme.Accent : (_hover ? _theme.Fore : _theme.Muted);
        using var pen = new Pen(col, Math.Max(1.4f, 1.9f * s)) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };

        // Eye contour (two smooth arcs from (1,12) to (23,12))
        using (var eye = new GraphicsPath())
        {
            eye.AddBezier(P(1f, 12f), P(5f, 4.5f), P(19f, 4.5f), P(23f, 12f));
            eye.AddBezier(P(23f, 12f), P(19f, 19.5f), P(5f, 19.5f), P(1f, 12f));
            g.DrawPath(pen, eye);
        }
        // Pupil circle (cx=12, cy=12, r=3)
        float pr = 3f * s;
        g.DrawEllipse(pen, ox + 12f * s - pr, oy + 12f * s - pr, pr * 2f, pr * 2f);

        // Diagonal slash when password is hidden (matches PW_EYE_OFF_SVG)
        if (!_revealed)
        {
            using var maskPen = new Pen(_hover ? WidgetDrawUtil.Mix(_bg, _theme.Fore, 0.08) : _bg, Math.Max(2.6f, 3.6f * s)) { StartCap = LineCap.Round, EndCap = LineCap.Round };
            g.DrawLine(maskPen, P(2.5f, 2.5f), P(21.5f, 21.5f));
            g.DrawLine(pen, P(2.2f, 2.2f), P(21.8f, 21.8f));
        }
    }
}

/// <summary>Themed rounded dropdown selector matching the desktop .bn-select control.</summary>
internal sealed class WidgetSelectBox : Control
{
    private readonly WidgetTheme _theme;
    private readonly Color _bg;
    private readonly List<(int value, string label)> _items;
    private int _selectedIndex;
    private bool _hover;
    private bool _menuOpen;

    public int SelectedValue => _items[_selectedIndex].value;
    public string SelectedLabel => _items[_selectedIndex].label;

    public WidgetSelectBox(WidgetTheme theme, Color bg, List<(int value, string label)> items)
    {
        _theme = theme;
        _bg = bg;
        _items = items;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.Selectable, true);
        Cursor = Cursors.Hand;
        TabStop = true;
        MouseEnter += (_, _) => { _hover = true; Invalidate(); };
        MouseLeave += (_, _) => { _hover = false; Invalidate(); };
        GotFocus += (_, _) => Invalidate();
        LostFocus += (_, _) => Invalidate();
        Click += (_, _) => ShowDropdown();
        KeyDown += (_, e) =>
        {
            if (e.KeyCode is Keys.Down or Keys.Space) { e.SuppressKeyPress = true; ShowDropdown(); }
            else if (e.KeyCode == Keys.Up && _selectedIndex > 0) { e.SuppressKeyPress = true; _selectedIndex--; Invalidate(); }
        };
    }

    public void SelectByValue(int value)
    {
        int idx = _items.FindIndex(x => x.value == value);
        if (idx >= 0) { _selectedIndex = idx; Invalidate(); }
    }

    private void ShowDropdown()
    {
        if (_menuOpen) return;
        _menuOpen = true;
        Invalidate();
        var menu = new ContextMenuStrip
        {
            ShowImageMargin = false,
            ShowCheckMargin = false,
            BackColor = _bg,
            ForeColor = _theme.Fore,
            Font = new Font("Segoe UI", 9.5f),
            Renderer = new WidgetSelectMenuRenderer(_theme, _bg)
        };
        for (int i = 0; i < _items.Count; i++)
        {
            int idx = i;
            var item = new ToolStripMenuItem(_items[i].label)
            {
                AutoSize = false,
                Size = new Size(Math.Max(Width - 4, 136), 28),
                Tag = idx == _selectedIndex
            };
            item.Click += (_, _) => { _selectedIndex = idx; Invalidate(); };
            menu.Items.Add(item);
        }
        menu.Closed += (_, _) =>
        {
            _menuOpen = false;
            Invalidate();
            try { BeginInvoke(() => { try { menu.Dispose(); } catch { } }); } catch { }
        };
        menu.Show(this, new Point(0, Height + 3));
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(Parent?.BackColor ?? _theme.Back);
        using var path = WidgetDrawUtil.RoundedRect(new RectangleF(0.5f, 0.5f, Width - 1f, Height - 1f), 9f);
        using (var br = new SolidBrush(_bg)) g.FillPath(br, path);
        bool active = _menuOpen || Focused;
        var borderCol = active ? _theme.Accent : (_hover ? WidgetDrawUtil.Mix(_theme.Border, _theme.Fore, 0.25) : _theme.Border);
        using (var pen = new Pen(borderCol, active ? 1.5f : 1f)) g.DrawPath(pen, path);

        using var f = new Font("Segoe UI", 9.5f);
        TextRenderer.DrawText(g, SelectedLabel, f, new Rectangle(11, 0, Width - 30, Height), _theme.Fore,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);

        // Downward chevron matching native desktop select
        float cx = Width - 15f, cy = Height / 2f;
        using var chevPen = new Pen(_theme.Fore, 1.5f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
        g.DrawLines(chevPen, new[] { new PointF(cx - 4f, cy - 2f), new PointF(cx, cy + 2.2f), new PointF(cx + 4f, cy - 2f) });
    }

    private sealed class WidgetSelectMenuRenderer : ToolStripProfessionalRenderer
    {
        private readonly WidgetTheme _t;
        private readonly Color _bg;
        public WidgetSelectMenuRenderer(WidgetTheme t, Color bg) { _t = t; _bg = bg; RoundedEdges = false; }
        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            using var br = new SolidBrush(_bg);
            e.Graphics.FillRectangle(br, e.AffectedBounds);
        }
        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            using var p = new Pen(_t.Border, 1f);
            e.Graphics.DrawRectangle(p, 0, 0, e.AffectedBounds.Width - 1, e.AffectedBounds.Height - 1);
        }
        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            bool sel = e.Item.Selected;
            bool cur = e.Item.Tag is true;
            var r = new Rectangle(1, 0, e.Item.Width - 2, e.Item.Height);
            Color fill = sel ? _t.Accent : (cur ? WidgetDrawUtil.Mix(_bg, _t.Fore, 0.14) : _bg);
            using var br = new SolidBrush(fill);
            e.Graphics.FillRectangle(br, r);
        }
        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            bool sel = e.Item.Selected;
            e.TextColor = sel ? Color.White : _t.Fore;
            e.TextRectangle = new Rectangle(10, 0, e.Item.Width - 16, e.Item.Height);
            e.TextFormat = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix;
            base.OnRenderItemText(e);
        }
    }
}

/// <summary>ByteNotes-themed password + timed unlock duration dialog matching the desktop lock screen card.</summary>
internal sealed class WidgetUnlockDialog : Form
{
    private readonly WidgetTheme _theme;
    private readonly Panel _pwWrap = new();
    private readonly TextBox _pwBox = new();
    private readonly WidgetEyeButton _eyeBtn;
    private readonly WidgetDialogButton _unlockBtn;
    private readonly WidgetSelectBox _durSelect;
    private readonly Label _errLbl = new();
    private bool _pwFocused;
    private Point _dragStart;
    private bool _dragging;
    private bool _showPw;

    public event Action<string, int>? SubmitRequested;

    public WidgetUnlockDialog(WidgetTheme theme)
    {
        _theme = theme;
        bool tr = theme.Lang == "tr";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterParent;
        ShowInTaskbar = false;
        TopMost = true;
        DoubleBuffered = true;
        KeyPreview = true;
        BackColor = theme.Back;
        ForeColor = theme.Fore;
        ClientSize = new Size(376, 198);

        var closeBtn = new WidgetDialogButton("✕", false, theme) { Size = new Size(28, 26), Location = new Point(ClientSize.Width - 40, 9) };
        closeBtn.Click += (_, _) => { DialogResult = DialogResult.Cancel; Close(); };
        Controls.Add(closeBtn);

        var inputBg = theme.Dark ? WidgetDrawUtil.Mix(theme.Back, Color.Black, 0.24) : Color.White;

        // Rounded password input box with eye icon INSIDE on the right, matching desktop lock screen
        _pwWrap.Location = new Point(18, 80);
        _pwWrap.Size = new Size(274, 38);
        _pwWrap.BackColor = Color.Transparent;
        _pwWrap.Paint += (_, e) =>
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using var path = WidgetDrawUtil.RoundedRect(new RectangleF(0.5f, 0.5f, _pwWrap.Width - 1f, _pwWrap.Height - 1f), 10f);
            using var bgBr = new SolidBrush(inputBg);
            using var bdPen = new Pen(_pwFocused ? _theme.Accent : _theme.Border, _pwFocused ? 1.5f : 1f);
            g.FillPath(bgBr, path);
            g.DrawPath(bdPen, path);
        };
        _pwBox.Location = new Point(12, 9);
        _pwBox.Size = new Size(222, 22);
        _pwBox.UseSystemPasswordChar = true;
        _pwBox.BackColor = inputBg;
        _pwBox.ForeColor = theme.Fore;
        _pwBox.BorderStyle = BorderStyle.None;
        _pwBox.Font = new Font("Segoe UI", 10.5f);
        _pwBox.PlaceholderText = theme.LLockPw;
        _pwBox.GotFocus += (_, _) => { _pwFocused = true; _pwWrap.Invalidate(); };
        _pwBox.LostFocus += (_, _) => { _pwFocused = false; _pwWrap.Invalidate(); };
        _pwWrap.Controls.Add(_pwBox);

        _eyeBtn = new WidgetEyeButton(theme, inputBg)
        {
            Location = new Point(_pwWrap.Width - 34, 4),
            Size = new Size(30, 30)
        };
        _eyeBtn.Click += (_, _) =>
        {
            _showPw = !_showPw;
            _pwBox.UseSystemPasswordChar = !_showPw;
            _eyeBtn.Revealed = _showPw;
            _pwBox.Focus();
        };
        _pwWrap.Controls.Add(_eyeBtn);
        Controls.Add(_pwWrap);

        // Primary Unlock button right next to the password field (matching desktop)
        _unlockBtn = new WidgetDialogButton(theme.LLockOpenBtn, true, theme) { Size = new Size(58, 38), Location = new Point(300, 80) };
        _unlockBtn.Click += (_, _) => TriggerSubmit();
        Controls.Add(_unlockBtn);

        // Auto-lock duration dropdown matching desktop (Until Closed + 1/5/15/30/60 min)
        string unit = tr ? "dk" : "min";
        var durItems = new List<(int, string)>
        {
            (0, tr ? "Kapatana Kadar" : "Until Closed"),
            (1, $"1 {unit}"),
            (5, $"5 {unit}"),
            (15, $"15 {unit}"),
            (30, $"30 {unit}"),
            (60, $"60 {unit}")
        };
        _durSelect = new WidgetSelectBox(theme, inputBg, durItems)
        {
            Location = new Point(ClientSize.Width - 18 - 146, 132),
            Size = new Size(146, 34)
        };
        Controls.Add(_durSelect);

        _errLbl.Location = new Point(18, 172);
        _errLbl.Size = new Size(ClientSize.Width - 36, 18);
        _errLbl.ForeColor = Color.FromArgb(239, 68, 68);
        _errLbl.Font = new Font("Segoe UI", 9f);
        _errLbl.Text = "";
        Controls.Add(_errLbl);

        KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Escape) { DialogResult = DialogResult.Cancel; Close(); }
            else if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; TriggerSubmit(); }
        };
        MouseDown += (_, e) => { if (e.Button == MouseButtons.Left && e.Y < 48) { _dragging = true; _dragStart = e.Location; } };
        MouseMove += (_, e) => { if (_dragging) Location = new Point(Left + e.X - _dragStart.X, Top + e.Y - _dragStart.Y); };
        MouseUp += (_, _) => _dragging = false;
        Shown += (_, _) => _pwBox.Focus();
    }


    private void TriggerSubmit()
    {
        var pw = _pwBox.Text ?? "";
        if (string.IsNullOrEmpty(pw)) { _pwBox.Focus(); return; }
        _errLbl.ForeColor = _theme.Muted;
        _errLbl.Text = _theme.Lang == "tr" ? "Kontrol Ediliyor" : "Checking";
        _unlockBtn.Enabled = false;
        SubmitRequested?.Invoke(pw, _durSelect.SelectedValue);
    }

    public void ShowWrongPassword()
    {
        if (IsDisposed) return;
        _unlockBtn.Enabled = true;
        _errLbl.ForeColor = Color.FromArgb(239, 68, 68);
        _errLbl.Text = _theme.LLockWrong;
        _pwBox.SelectAll();
        _pwBox.Focus();
    }

    public void CompleteUnlock()
    {
        if (IsDisposed) return;
        DialogResult = DialogResult.OK;
        Close();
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
        using (var bp = new Pen(_theme.Border, 1f)) g.DrawRectangle(bp, 0, 0, Width - 1, Height - 1);
        using (var hp = new Pen(_theme.Border, 1f)) g.DrawLine(hp, 1, 44, Width - 2, 44);
        using var hf = new Font("Segoe UI Semibold", 13.5f, FontStyle.Regular, GraphicsUnit.Pixel);
        using var df = new Font("Segoe UI", 12f, FontStyle.Regular, GraphicsUnit.Pixel);
        bool tr = _theme.Lang == "tr";
        TextRenderer.DrawText(g, "🔒  " + _theme.LWidgetUnlockTitle, hf, new Rectangle(18, 10, Width - 64, 24), _theme.Fore,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
        TextRenderer.DrawText(g, tr ? "Açmak için parolayı girin." : "Enter password to unlock.", df, new Rectangle(18, 52, Width - 36, 20), _theme.Muted,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
        TextRenderer.DrawText(g, _theme.LLockDurationLabel, df, new Rectangle(18, 132, Width - 186, 34), _theme.Muted,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
    }
}

/// <summary>Title, its style, and where ▶ runs the text: the settings before the text of a /code or /spoiler line.</summary>
internal sealed class WidgetBlockMeta
{
    public static readonly WidgetBlockMeta None = new();
    public string Title = "", Shell = "", Mode = "file", Size = "";
    public FontStyle Style = FontStyle.Regular;
    public Color? TitleColor;
    public bool HasCodeHeader; // a code card without title and shell looks as before
    public int HeaderHeight => Size == "xl" ? 28 : Size == "l" ? 24 : 20;
    public Font CreateTitleFont() => new(Style.HasFlag(FontStyle.Bold) ? "Segoe UI" : "Segoe UI Semibold", Size switch { "s" => 8.25f, "l" => 11.5f, "xl" => 14f, _ => 9.5f }, Style);

    /// <summary>"Label • Title": the label keeps its own look, the title its style. Returns the right end of the text.</summary>
    public int DrawHeader(Graphics g, string label, Font labelFont, Color labelColor, Color titleColor, Rectangle r)
    {
        const TextFormatFlags one = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine;
        const TextFormatFlags fit = one & ~TextFormatFlags.EndEllipsis; // with the ellipsis flag Windows measures only the dots
        int lw = Math.Min(r.Width, TextRenderer.MeasureText(g, label, labelFont, System.Drawing.Size.Empty, fit).Width);
        TextRenderer.DrawText(g, label, labelFont, new Rectangle(r.X, r.Y, lw, r.Height), labelColor, one);
        int x = r.X + lw;
        if (Title.Length == 0 || r.Right - x < 30) return x;
        using (var dot = new SolidBrush(labelColor)) g.FillEllipse(dot, x - 1f, r.Y + r.Height / 2f - 2f, 5f, 5f);
        x += 8;
        using var tf = CreateTitleFont();
        int tw = Math.Min(TextRenderer.MeasureText(g, Title, tf, System.Drawing.Size.Empty, fit).Width, r.Right - x);
        TextRenderer.DrawText(g, Title, tf, new Rectangle(x, r.Y, tw, r.Height), TitleColor ?? titleColor, one);
        return x + tw;
    }

    public static WidgetBlockMeta Parse(string kind, string json)
    {
        if (string.IsNullOrEmpty(json) || kind == "quote") return None;
        try
        {
            using var d = JsonDocument.Parse(json);
            string S(string k) => d.RootElement.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
            bool On(string k) => d.RootElement.TryGetProperty(k, out var v) && (v.ValueKind == JsonValueKind.True || (v.ValueKind == JsonValueKind.Number && v.GetDouble() != 0));
            var m = new WidgetBlockMeta { Title = Regex.Replace(S("t"), @"[\x00-\x1f\x7f]+", " ").Trim() };
            if (m.Title.Length > 200) m.Title = m.Title.Substring(0, 200);
            if (m.Title.Length > 0)
            {
                if (On("b")) m.Style |= FontStyle.Bold;
                if (On("i")) m.Style |= FontStyle.Italic;
                if (On("u")) m.Style |= FontStyle.Underline;
                if (On("s")) m.Style |= FontStyle.Strikeout;
                if (Regex.IsMatch(S("c"), "^#[0-9a-fA-F]{6}$")) m.TitleColor = ColorTranslator.FromHtml(S("c"));
                if (S("z") is "s" or "l" or "xl") m.Size = S("z");
            }
            if (kind == "code")
            {
                if (S("sh") is "cmd" or "ps1" or "sh") m.Shell = S("sh");
                if (S("m") == "lines") m.Mode = "lines";
                m.HasCodeHeader = m.Title.Length > 0 || m.Shell.Length > 0;
            }
            return m;
        }
        catch { return None; }
    }
}

/// <summary>
/// Card over a "/code", "/quote", "/spoiler" or "/grid" line in a desktop widget, like the cards in the app:
/// click to edit (grid: opens the note), spoiler: click to show / hide, × on hover removes the card line.
/// </summary>
internal sealed class WidgetBlockCard : Control
{
    private readonly WidgetTheme _theme;
    private readonly Color _cover;
    private readonly bool _canEdit;
    private bool _hover, _hoverDel;
    public string Kind { get; }
    public string BodyText { get; }
    public bool Open { get; }
    public List<string[]> Rows { get; }
    public event Action<Point>? Clicked;
    public event Action? DeleteRequested;
    public WidgetBlockMeta Meta = WidgetBlockMeta.None;
    /// <summary>▶ beside the title of a code card.</summary>
    public event Action? RunRequested;
    private Rectangle _runRect = Rectangle.Empty;
    // poll cards: drag the bottom-right corner to resize, right-click for the full width
    public event Action<Size>? ResizeFinished;
    public event Action? FullWidthRequested;
    public int MaxWidth;
    public int MinHeight = 40;
    private bool _resizing;
    private Point _downScreen;
    private Size _origSize;
    private bool Resizable => Kind == "poll" && _canEdit;
    private Rectangle ResizeRect => new(Math.Max(0, Width - 14), Math.Max(0, Height - 14), 14, 14);

    /// <summary>Height of a poll card: question, one row per option, status line.</summary>
    public static int MeasurePollHeight(int optionCount) => 10 + 22 + Math.Max(1, optionCount) * 24 + 20;

    public WidgetBlockCard(string kind, string text, bool open, List<string[]> rows, WidgetTheme theme, Color cover, bool canEdit)
    {
        Kind = kind; BodyText = text ?? ""; Open = open; Rows = rows ?? new List<string[]>();
        _theme = theme; _cover = cover; _canEdit = canEdit;
        BackColor = cover;
        Cursor = Cursors.Hand;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    }

    private RectangleF DelRect => new(Width - 16.5f, 3f, 13.5f, 13.5f);

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = false; _hoverDel = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button == MouseButtons.Right && Resizable && MaxWidth > 0)
        {
            Width = MaxWidth;
            Invalidate();
            FullWidthRequested?.Invoke();
            return;
        }
        if (e.Button == MouseButtons.Left && Resizable && ResizeRect.Contains(e.Location))
        {
            _resizing = true;
            _downScreen = PointToScreen(e.Location);
            _origSize = Size;
            Capture = true;
            BringToFront();
        }
    }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        if (_resizing)
        {
            var cur = PointToScreen(e.Location);
            int maxW = MaxWidth > 0 ? MaxWidth : int.MaxValue;
            Size = new Size(Math.Max(140, Math.Min(maxW, _origSize.Width + cur.X - _downScreen.X)),
                            Math.Max(MinHeight, Math.Min(900, _origSize.Height + cur.Y - _downScreen.Y)));
            Invalidate();
            return;
        }
        Cursor = Resizable && ResizeRect.Contains(e.Location) ? Cursors.SizeNWSE : Cursors.Hand;
        bool d = _canEdit && DelRect.Contains(e.Location);
        if (d != _hoverDel) { _hoverDel = d; Invalidate(); }
        base.OnMouseMove(e);
    }
    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (_resizing)
        {
            _resizing = false;
            Capture = false;
            ResizeFinished?.Invoke(Size);
            return;
        }
        if (e.Button != MouseButtons.Left) return;
        if (_canEdit && DelRect.Contains(e.Location)) { DeleteRequested?.Invoke(); return; }
        if (_runRect.Contains(e.Location)) { RunRequested?.Invoke(); return; }
        Clicked?.Invoke(e.Location);
    }

    public Action<Graphics, Control>? PaintBackdrop;

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        if (PaintBackdrop != null) PaintBackdrop(g, this);
        else using (var bg = new SolidBrush(_cover)) g.FillRectangle(bg, ClientRectangle);
        var card = new RectangleF(0.5f, 0.5f, Math.Max(10, Width - 1.5f), Math.Max(10, Height - 1.5f));
        var fill = _theme.Dark ? Color.FromArgb(24, 255, 255, 255) : Color.FromArgb(14, 15, 23, 42);
        if (Kind == "code") fill = _theme.Dark ? Color.FromArgb(60, 0, 0, 0) : Color.FromArgb(18, 15, 23, 42);
        fill = WidgetDrawUtil.ScaleAlpha(fill, _theme.CmdOpacity);
        using (var path = WidgetDrawUtil.RoundedRect(card, 8f))
        using (var br = new SolidBrush(fill))
        using (var pen = new Pen(_hover ? _theme.Accent : Color.FromArgb(_theme.Dark ? 70 : 55, _theme.Border), 1f))
        {
            g.FillPath(br, path);
            g.DrawPath(pen, path);
        }
        var inner = new Rectangle(10, 5, Math.Max(10, Width - 34), Math.Max(10, Height - 10));
        var flags = TextFormatFlags.Left | TextFormatFlags.Top | TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.TextBoxControl;
        if (Kind == "code")
        {
            using var mono = new Font("Consolas", 9.5f);
            if (Meta.HasCodeHeader)
            {
                int hh = Meta.HeaderHeight;
                var one = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine;
                var fit = one & ~TextFormatFlags.EndEllipsis; // with the ellipsis flag Windows measures only the dots
                using var hf = WidgetBlockMeta.None.CreateTitleFont();
                using var rf = new Font("Consolas", 8f, FontStyle.Bold);
                var run = Meta.Shell.Length > 0 ? "▶ " + Meta.Shell : "";
                int rw = run.Length > 0 ? TextRenderer.MeasureText(g, run, rf, Size.Empty, fit).Width + 8 : 0;
                int end = Meta.DrawHeader(g, "⌨ " + _theme.T("blockLabel_code", "Code"), hf, _theme.Muted, _theme.Fore, new Rectangle(inner.X, 3, Math.Max(10, inner.Width - rw - 6), hh));
                if (rw > 0)
                {
                    _runRect = new Rectangle(end + 4, 3 + (hh - 17) / 2, rw, 17);
                    using var rp = WidgetDrawUtil.RoundedRect(_runRect, 8f);
                    using var rb = new SolidBrush(Color.FromArgb(55, _theme.Accent));
                    using var rpen = new Pen(Color.FromArgb(150, _theme.Accent), 1f);
                    g.FillPath(rb, rp);
                    g.DrawPath(rpen, rp);
                    TextRenderer.DrawText(g, run, rf, _runRect, _theme.Accent, one | TextFormatFlags.HorizontalCenter);
                }
                inner = new Rectangle(inner.X, hh + 5, inner.Width, Height - hh - 9);
            }
            if (inner.Height >= 12) TextRenderer.DrawText(g, BodyText, mono, inner, _theme.Fore, flags);
        }
        else if (Kind == "quote")
        {
            using (var bar = new SolidBrush(Color.FromArgb(150, _theme.Muted))) g.FillRectangle(bar, 8, 6, 2.5f, Math.Max(6, Height - 12));
            using var it = new Font("Segoe UI", 9.5f, FontStyle.Italic);
            TextRenderer.DrawText(g, BodyText, it, new Rectangle(inner.X + 6, inner.Y, inner.Width - 6, inner.Height), _theme.Fore, flags);
        }
        else if (Kind == "spoiler")
        {
            using var hf = WidgetBlockMeta.None.CreateTitleFont();
            int hh = Meta.HeaderHeight;
            var head = (Open ? "▾ " : "▸ ") + (Open ? _theme.T("spoilerHide", "Hide Spoiler") : _theme.T("spoilerShow", "Show Spoiler"));
            Meta.DrawHeader(g, head, hf, _theme.Accent, _theme.Accent, new Rectangle(inner.X, inner.Y - 2, inner.Width, hh));
            if (Open)
            {
                using var bf = new Font("Segoe UI", 9.5f);
                TextRenderer.DrawText(g, BodyText, bf, new Rectangle(inner.X, inner.Y + hh + 2, inner.Width, Math.Max(10, inner.Height - hh - 2)), _theme.Fore, flags);
            }
        }
        else if (Kind == "sched")
        {
            var rows = BodyText.Replace("\r\n", "\n").Split('\n');
            var one = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine;
            using var hf = new Font("Segoe UI Semibold", 9.5f);
            using var bf = new Font("Segoe UI", 9f);
            for (int i = 0; i < rows.Length && 6 + (i + 1) * 19 <= Height; i++)
                TextRenderer.DrawText(g, rows[i], i == 0 ? hf : bf, new Rectangle(inner.X, 6 + i * 19, inner.Width, 19), i == 0 ? _theme.Accent : i == 1 || i == rows.Length - 1 ? _theme.Muted : _theme.Fore, one);
        }
        else if (Kind == "poll")
        {
            // question, then one row per option under each other (a bar shows the share when results may be seen), status last
            var parts = BodyText.Replace("\r\n", "\n").Split('\n');
            var one = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine;
            using var hf = new Font("Segoe UI Semibold", 9.5f);
            using var bf = new Font("Segoe UI", 9f);
            using var sf = new Font("Segoe UI", 8.25f);
            int w = Math.Max(10, Width - 30);
            TextRenderer.DrawText(g, parts.Length > 0 ? parts[0] : "", hf, new Rectangle(inner.X, inner.Y, w, 20), _theme.Accent, one);
            int y = inner.Y + 23;
            for (int i = 1; i < parts.Length; i++)
            {
                bool status = i == parts.Length - 1 && parts.Length > 2;
                if (status)
                {
                    if (y + 16 <= Height - 2) TextRenderer.DrawText(g, parts[i], sf, new Rectangle(inner.X, y, w, 16), _theme.Muted, one);
                    break;
                }
                var row = new RectangleF(inner.X - 2, y, w + 4, 21);
                if (row.Bottom > Height - 3) break;
                using (var rp = WidgetDrawUtil.RoundedRect(row, 5f))
                {
                    using (var rb = new SolidBrush(_theme.Dark ? Color.FromArgb(20, 255, 255, 255) : Color.FromArgb(12, 15, 23, 42))) g.FillPath(rb, rp);
                    var pm = Regex.Match(parts[i], @"(\d{1,3})% \(");
                    if (pm.Success)
                    {
                        float pct = Math.Clamp(int.Parse(pm.Groups[1].Value) / 100f, 0f, 1f);
                        if (pct > 0)
                        {
                            g.SetClip(new RectangleF(row.X, row.Y, row.Width * pct, row.Height));
                            using (var ab = new SolidBrush(Color.FromArgb(_theme.Dark ? 70 : 55, _theme.Accent))) g.FillPath(ab, rp);
                            g.ResetClip();
                        }
                    }
                }
                TextRenderer.DrawText(g, parts[i], bf, new Rectangle(inner.X + 4, y, w - 6, 21), _theme.Fore, one);
                y += 24;
            }
            if (Resizable && _hover)
            {
                using var gp = new Pen(Color.FromArgb(150, _theme.Muted), 1.2f);
                g.DrawLine(gp, Width - 4, Height - 10, Width - 10, Height - 4);
                g.DrawLine(gp, Width - 4, Height - 6, Width - 6, Height - 4);
            }
        }
        else if (Kind == "grid")
        {
            DrawGrid(g, inner);
        }
        if (_canEdit && _hover)
        {
            var dr = DelRect;
            using var dbr = new SolidBrush(_hoverDel ? Color.FromArgb(239, 68, 68) : Color.FromArgb(140, _theme.Muted));
            g.FillEllipse(dbr, dr);
            using var xpen = new Pen(Color.White, 1.5f) { StartCap = LineCap.Round, EndCap = LineCap.Round };
            g.DrawLine(xpen, dr.X + 4f, dr.Y + 4f, dr.Right - 4f, dr.Bottom - 4f);
            g.DrawLine(xpen, dr.Right - 4f, dr.Y + 4f, dr.X + 4f, dr.Bottom - 4f);
        }
    }

    private void DrawGrid(Graphics g, Rectangle r)
    {
        int rows = Math.Max(1, Rows.Count), cols = Math.Max(1, Rows.Count == 0 ? 1 : Rows.Max(x => x.Length));
        const int rowH = 20;
        int colW = Math.Max(36, (r.Width + 18) / Math.Max(1, cols));
        using var pen = new Pen(Color.FromArgb(_theme.Dark ? 70 : 60, _theme.Border), 1f);
        using var f = new Font("Segoe UI", 8.75f);
        for (int ri = 0; ri < rows; ri++)
        {
            int y = r.Y + ri * rowH;
            if (y + rowH > Height - 3) break;
            for (int ci = 0; ci < cols; ci++)
            {
                int x = r.X - 4 + ci * colW;
                if (x + 12 > Width - 3) break;
                var cell = new Rectangle(x, y, Math.Min(colW, Width - 3 - x), rowH);
                g.DrawRectangle(pen, cell);
                var txt = ri < Rows.Count && ci < Rows[ri].Length ? Rows[ri][ci] : "";
                if (!string.IsNullOrEmpty(txt))
                    TextRenderer.DrawText(g, txt, f, Rectangle.Inflate(cell, -3, 0), _theme.Fore, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine);
            }
        }
    }
}

/// <summary>"= result" of a /calc line at the end of the line (click copies it), like the app's chip.</summary>
internal sealed class WidgetCalcChip : Control
{
    private readonly WidgetTheme _theme;
    public string CopyText = ""; // plain number (no thousands separators), like the app's chip
    public WidgetCalcChip(string text, WidgetTheme theme, Color cover)
    {
        Text = text; _theme = theme; BackColor = cover; Cursor = Cursors.Hand;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
    }
    public Action<Graphics, Control>? PaintBackdrop;

    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        if (PaintBackdrop != null) PaintBackdrop(e.Graphics, this);
        else e.Graphics.Clear(BackColor);
        using (var path = WidgetDrawUtil.RoundedRect(new RectangleF(0.5f, 1.5f, Width - 1.5f, Height - 3f), 6f))
        using (var br = new SolidBrush(WidgetDrawUtil.ScaleAlpha(Color.FromArgb(40, _theme.Accent), _theme.CmdOpacity)))
            e.Graphics.FillPath(br, path);
        using var f = new Font("Segoe UI Semibold", 9f);
        TextRenderer.DrawText(e.Graphics, Text, f, ClientRectangle, _theme.Accent, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
    }
    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (CopyText.Length == 0) return;
        try { Clipboard.SetText(CopyText); } catch { }
    }
}

/// <summary>One entry of the widget's "/" menu. Same ids, order, aliases and labels as the app's slash menu.</summary>
internal sealed class WidgetSlashItem
{
    public string Id = "";
    public string Trigger = "";
    public string[] Aliases = Array.Empty<string>();
    public string LabelEn = "";
    public string LabelTr = "";
    public string LabelKey = "";
    public Func<bool, string> BuildInsert = _ => "";
    public bool LineStart;   // goes to a new line when written after text
    public string Action = ""; // "", "emoji", "remind", "weather"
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
            string desc = _theme.T(it.LabelKey, tr ? it.LabelTr : it.LabelEn);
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
    private bool _missing, _readOnly, _isLocked, _tempUnlocked, _unlockUnlimited, _lockAnimActive, _settingText, _useCustomBg, _editingCustomBg, _pickingColor;
    private bool _lockedPressActive, _lockedDragged;
    private Point _lockedPressScreen;
    private DateTime _unlockExpiresAt = DateTime.MinValue;
    private DateTime _lastTypingUtc = DateTime.MinValue;
    private bool _unlockWaitingTyping;
    private double _lockAnimProgress;
    private Bitmap? _lockAnimSrc;
    private Bitmap? _lockedBgCache;
    private string _lockedBgCacheKey = "";
    private bool _hoverLocked;
    private int _hoverTlIdx = -1;
    private bool _hoverTlDel;
    private Rectangle _countdownRect;
    private readonly System.Windows.Forms.Timer _relockTimer = new() { Interval = 1000 };
    private readonly System.Windows.Forms.Timer _lockAnimTimer = new() { Interval = 30 };
    private WidgetUnlockDialog? _activeUnlockDlg;
    private bool IsShowingLockedView => _isLocked && !_tempUnlocked && !_lockAnimActive;
    private int _scroll, _titleH, _attH, _remH, _tlH, _contentH, _gutterW;
    private List<(string name, string kind)> _attachments = new();
    private Dictionary<string, string> _inlineAssets = new(StringComparer.Ordinal);
    private Dictionary<string, string> _pollViews = new(StringComparer.Ordinal);
    // poll cards resized in this widget (key: the question line)
    private readonly Dictionary<string, Size> _pollCustomSizes = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Size> _voiceDrawCustomSizes = new(StringComparer.Ordinal);
    private List<string[]> _gridRows = new();
    private readonly HashSet<string> _spoilerOpen = new(StringComparer.Ordinal);
    private readonly List<Rectangle> _attRects = new();
    private List<(string icon, string text, string when, bool urgent)> _reminders = new();
    private readonly List<Rectangle> _remRects = new();
    private List<WidgetTimelineItem> _timelines = new();
    private readonly List<Rectangle> _tlRects = new();
    private readonly Dictionary<string, Size> _tlCustomSizes = new();
    private readonly Dictionary<string, Size> _todoCustomSizes = new();
    private int _tlDropLineY = -1;
    private int _tlDropTargetLine = -1;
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
    private Color _bgAvgColor = Color.FromArgb(25, 25, 25);
    // Hover hint on the cards, the same words as on the note's cards in the app
    private readonly ToolTip _cardTip = new() { InitialDelay = 600, ReshowDelay = 200, AutoPopDelay = 6000, ShowAlways = true };
    private readonly WidgetViewport _view = new();
    private readonly WidgetEditor _editor = new();
    private readonly RichTextBox _scanBox = new() { Multiline = true, WordWrap = false, DetectUrls = false };
    private readonly TextBox _titleEditor = new() { BorderStyle = BorderStyle.None, Visible = false };
    private readonly System.Windows.Forms.Timer _editTimer = new() { Interval = 700 };
    private readonly ContextMenuStrip _menu = new();
    private readonly WidgetLineRulePicker _lineRulePicker = new();
    private readonly ToolStripControlHost _lineRulePickerHost;
    private readonly WidgetCmdOpacityPicker _cmdOpPicker = new();
    private readonly ToolStripControlHost _cmdOpPickerHost;
    private readonly WidgetBgPickerPanel _bgPicker = new();
    private readonly ToolStripControlHost _bgPickerHost;
    private readonly ToolStripMenuItem _miRunCmd = new(), _miOpen = new(), _miChange = new(), _miNew = new(), _miShowTitle = new(), _miLineNumbers = new(), _miResetBg = new(), _miTop = new(), _miClose = new();
    private readonly List<Control> _cmdButtons = new();
    private (string kind, string command)? _ctxCmd;
    private readonly WidgetFormatBar _formatBar = new();
    private readonly WidgetSlashMenu _slashMenu = new();
    private int _slashStart = -1;
    private int _slashDismissedAt = -1;
    private string _rawTitle = "";
    private bool _editingTitle;
    private bool _titlePressActive;
    private bool _titleDragged;
    private Point _titlePressScreen;

    private string EffectiveBgStyle => !string.IsNullOrEmpty(Record.BgStyleOverride)
        ? Record.BgStyleOverride!
        : (!string.IsNullOrEmpty(_theme.BgStyle) ? _theme.BgStyle : (_useCustomBg ? "custom" : "acrylic"));
    private bool WantsVisualComposite => EffectiveBgStyle == "seasonal" || EffectiveBgStyle == "matrix" || EffectiveBgStyle == "custom";
    private bool HasCustomBg => _bgComposite != null && WantsVisualComposite;

    public event Action<NoteWidgetForm>? OpenRequested, ChangeRequested, NewRequested, CloseRequested, LayoutChangedByUser, CustomizationChanged, Relocked;
    public event Action<NoteWidgetForm, string, List<object[]>, List<object[]>, string>? EditRequested; // …, text the edit started from
    public event Action<NoteWidgetForm, string, string, string, string, string>? InlineAssetRequested;
    public event Action<NoteWidgetForm, string>? RenameRequested;
    public event Action<NoteWidgetForm, string, int>? UnlockRequested;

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
        _cmdOpPickerHost = new ToolStripControlHost(_cmdOpPicker) { AutoSize = false, Size = _cmdOpPicker.Size };
        _cmdOpPicker.OpacityChanged += op =>
        {
            double clamped = Math.Clamp(op, 0.15, 1.0);
            Record.OpacityOverride = clamped;
            _theme.Opacity = clamped;
            Opacity = clamped;
            _miResetBg.Available = true;
            // Save without re-running SetData/RichTextBox formatting (which caused select-all/deselect flashes)
            LayoutChangedByUser?.Invoke(this);
        };
        _bgPickerHost = new ToolStripControlHost(_bgPicker) { AutoSize = false, Size = _bgPicker.Size };
        _bgPicker.BackgroundPicked += OnBgPicked;

        _miRunCmd.Click += (_, _) => { if (_ctxCmd.HasValue) RunWidgetCommand(_ctxCmd.Value.kind, _ctxCmd.Value.command); };
        _miOpen.Click += (_, _) => OpenRequested?.Invoke(this);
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
            Record.CmdOpacityOverride = null;
            CustomizationChanged?.Invoke(this);
        };
        _miTop.Click += (_, _) => { TopMost = !TopMost; Record.TopMost = TopMost; UpdateMenuTexts(); LayoutChangedByUser?.Invoke(this); };
        _miClose.Click += (_, _) => CloseRequested?.Invoke(this);
        _tlPulseTimer.Tick += (_, _) =>
        {
            if (!_tlUrgent || !Visible || IsShowingLockedView || _lockAnimActive) { _tlPulseTimer.Stop(); return; }
            _tlPhase = (_tlPhase + 1) % 36;
            foreach (var c in _cmdButtons) if (c is WidgetTimelineCard card) card.SetPulsePhase(_tlPhase);
        };
        _weatherTimer.Tick += (_, _) => { if (Visible && !IsShowingLockedView && !_lockAnimActive) RefreshCommandButtons(forceWeather: true); };
        _relockTimer.Tick += (_, _) =>
        {
            if (!_isLocked || !_tempUnlocked) { _relockTimer.Stop(); _unlockWaitingTyping = false; return; }
            if (!_unlockUnlimited && DateTime.UtcNow >= _unlockExpiresAt)
            {
                if ((DateTime.UtcNow - _lastTypingUtc).TotalSeconds < 4.0)
                {
                    _unlockWaitingTyping = true;
                    if (_countdownRect.Width > 0) _view.Invalidate(Rectangle.Inflate(_countdownRect, 6, 4));
                    return;
                }
                _unlockWaitingTyping = false;
                _relockTimer.Stop();
                BeginPixelBlurRelock();
                return;
            }
            _unlockWaitingTyping = false;
            if (_countdownRect.Width > 0) _view.Invalidate(Rectangle.Inflate(_countdownRect, 6, 4));
            else _view.Invalidate(new Rectangle(0, 0, _view.ClientSize.Width, Math.Max(32, _titleH)));
        };
        _lockAnimTimer.Tick += (_, _) =>
        {
            _lockAnimProgress += 0.024; // ~1.25s smooth slow pixel-blur locking effect
            if (_lockAnimProgress >= 1.0)
            {
                _lockAnimTimer.Stop();
                _lockAnimActive = false;
                _tempUnlocked = false;
                _lockAnimSrc?.Dispose();
                _lockAnimSrc = null;
                EnsureLockedBgCache();
                LayoutAll();
            }
            _view.Invalidate();
            Invalidate();
        };
        Shown += (_, _) => { LayoutAll(); };
        _menu.Items.AddRange(new ToolStripItem[] {
            _miOpen, _miChange, _miNew,
            new ToolStripSeparator(),
            _miShowTitle, _miLineNumbers, _lineRulePickerHost, _cmdOpPickerHost,
            new ToolStripSeparator(),
            _bgPickerHost, _miResetBg,
            new ToolStripSeparator(),
            _miTop, _miClose
        });
        _menu.Opening += (_, _) => PrepareContextMenu();
        _menu.Closed += (_, _) => { if (IsHandleCreated && !IsDisposed) BeginInvoke(new Action(UpdateFormatBar)); };
        ModernTrayMenu.Apply(_menu, true);
        ContextMenuStrip = _menu;
        UpdateMenuTexts();

        _formatBar.StyleClicked += st => { ToggleSelectionStyle(st); UpdateFormatBar(); };
        _formatBar.OverlineClicked += () => { ToggleSelectionOverline(); UpdateFormatBar(); };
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
        _view.MouseMove += OnViewportMouseMove;
        _view.MouseUp += OnViewportMouseUp;
        _view.MouseLeave += (_, _) =>
        {
            bool changed = _hoverLocked || _hoverTlIdx != -1 || _hoverTlDel;
            _hoverLocked = false; _hoverTlIdx = -1; _hoverTlDel = false;
            _view.Cursor = Cursors.Default;
            if (changed) _view.Invalidate();
        };
        _view.MouseWheel += (_, e) => { if (!IsShowingLockedView && !_lockAnimActive) ScrollBy(-e.Delta); };
        _editor.ContextMenuStrip = _menu;
        _editor.FormatShortcutPressed += st => { ToggleSelectionStyle(st); UpdateFormatBar(); };
        // After Ctrl+Z / Ctrl+Y the note (text AND formatting) is sent to the app like any other edit
        _editor.UndoRedoDone += () => { if (!_readOnly && !_missing) { MarkFormatDirty(); UpdateFormatBar(); } };
        // Ctrl+C while the mouse is over a to-do card (no text selected): the tasks one under another
        _editor.CopyWithoutSelection = () =>
        {
            var pt = _view.PointToClient(Cursor.Position);
            var card = _view.Controls.OfType<WidgetTodoCard>().FirstOrDefault(c => c.Visible && c.Bounds.Contains(pt));
            if (card == null) return false;
            var text = string.Join("\r\n", card.Items.Select(i => (i.Text ?? "").Trim()).Where(s => s.Length > 0));
            if (text.Length == 0) return false;
            try { Clipboard.SetText(text, TextDataFormat.UnicodeText); return true; } catch { return false; }
        };
        _editor.MouseWheel += (_, e) => { ScrollBy(-e.Delta); HideFormatBar(); _slashMenu.HideNoActivate(); };
        _editor.MouseDown += (_, e) => { if (e.Button == MouseButtons.Left) HideFormatBar(); };
        _editor.ContentsResized += (_, _) => LayoutEditor();
        _editor.SelectionChanged += (_, _) =>
        {
            if (_settingText) return;
            EnsureCaretVisible();
            if (_editor.SelectionLength <= 0) HideFormatBar();
            else if ((Control.MouseButtons & MouseButtons.Left) == 0 && IsHandleCreated) BeginInvoke(new Action(UpdateFormatBar));
            CheckSlashTrigger();
        };
        _editor.MouseUp += (_, _) => { if (!_settingText && IsHandleCreated) BeginInvoke(new Action(UpdateFormatBar)); };
        _editor.KeyUp += (_, _) => { if (!_settingText) UpdateFormatBar(); };
        _slashMenu.ItemPicked += ApplySlashItem;
        _editor.KeyDown += (_, e) =>
        {
            if (_isLocked && _tempUnlocked && !e.Control && !e.Alt) _lastTypingUtc = DateTime.UtcNow;
            // Enter at the end of a "/search question" line runs the AI search like in the app (the answer is
            // written under the line by the app)
            if (e.KeyCode == Keys.Enter && !e.Control && !e.Alt && !e.Shift && !_slashMenu.IsShown && !_readOnly && !_missing && _editor.SelectionLength == 0)
            {
                var all = (_editor.Text ?? "").Replace("\r\n", "\n");
                int caretPos = Math.Min(_editor.SelectionStart, all.Length);
                int ls = all.LastIndexOf('\n', Math.Max(0, caretPos - 1)); ls = ls < 0 ? 0 : ls + 1;
                int le = all.IndexOf('\n', caretPos); if (le < 0) le = all.Length;
                var sm = SearchLineRx.Match(all.Substring(ls, le - ls));
                if (sm.Success && all.Substring(caretPos, le - caretPos).Trim().Length == 0)
                {
                    e.Handled = true; e.SuppressKeyPress = true;
                    FlushEdit();
                    SearchRequested?.Invoke(this, sm.Groups[1].Value.Trim());
                    return;
                }
            }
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
        _editor.TextChanged += (_, _) => { if (!_settingText && _isLocked && _tempUnlocked) _lastTypingUtc = DateTime.UtcNow; _slashDismissedAt = -1; OnEditorTextChanged(); RefreshCommandButtons(); CheckSlashTrigger(); };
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
        _miChange.Text = _theme.LChange;
        _miNew.Text = _theme.LNew;
        _miShowTitle.Text = (_theme.ShowTitle ? "✓  " : "") + _theme.LShowTitle;
        _miLineNumbers.Text = (_theme.ShowLineNumbers ? "✓  " : "") + _theme.LLineNumbers;
        _miResetBg.Text = _theme.LResetCustomize;
        _miResetBg.Available = !string.IsNullOrEmpty(Record.BgStyleOverride) || Record.OpacityOverride.HasValue || Record.ShowTitleOverride.HasValue || Record.ShowLineNumbersOverride.HasValue || !string.IsNullOrEmpty(Record.LineRuleStyleOverride) || Record.CmdOpacityOverride.HasValue;
        _cmdOpPicker.Configure(_theme, Record.OpacityOverride ?? _theme.Opacity);
        _miTop.Text = (TopMost ? "✓  " : "") + _theme.LOnTop;
        _miClose.Text = _theme.LClose;
    }

    private void PrepareContextMenu()
    {
        HideFormatBar();
        _slashMenu.HideNoActivate();
        UpdateMenuTexts();
        _ctxCmd = null;
        _miRunCmd.Available = false;
        ModernTrayMenu.SetTheme(_menu, _theme.Dark);
        _lineRulePicker.Configure(_theme, Record.LineRuleStyleOverride ?? _theme.LineRuleStyle);
        _cmdOpPicker.Configure(_theme, Record.OpacityOverride ?? _theme.Opacity);
        _bgPicker.Configure(_theme, Record.BgStyleOverride ?? _theme.BgStyle);
    }

    // Same commands, order, aliases and inserted text as the app's "/" menu (web/js/editor.js SLASH_COMMANDS).
    // Labels come from the app (labels.slash*), so a renamed command reads the same in both places.
    private static string JsonStr(string s) => System.Text.Json.JsonSerializer.Serialize(s, new System.Text.Json.JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
    private static readonly WidgetSlashItem[] SlashItems = new[]
    {
        new WidgetSlashItem { Id = "emoji", Trigger = "/emoji", Aliases = new[] { "/ifade" }, LabelKey = "slashEmoji", LabelEn = "Emoji Picker", LabelTr = "Emoji Seçici", Action = "emoji" },
        new WidgetSlashItem { Id = "remind", Trigger = "/remind", Aliases = new[] { "/hatirlat", "/hatırlat", "/hatırlatıcı", "/hatirlatici" }, LabelKey = "slashRemind", LabelEn = "Set Reminder", LabelTr = "Hatırlatıcı Kur", Action = "remind" },
        new WidgetSlashItem { Id = "schedule", Trigger = "/scheduledtasks", Aliases = new[] { "/scheduledtask", "/zamanlanmisgorev", "/zamanlanmışgörev", "/zamanla" }, LabelKey = "slashSchedule", LabelEn = "Scheduled Task", LabelTr = "Zamanlanmış Görev", Action = "schedule" },
        new WidgetSlashItem { Id = "grid", Trigger = "/grid", Aliases = new[] { "/table", "/tablo", "/excel" }, LabelKey = "slashGrid", LabelEn = "Spreadsheet Grid", LabelTr = "Excel / Grid Tablosu", BuildInsert = _ => "/grid\n\n", LineStart = true },
        new WidgetSlashItem { Id = "code", Trigger = "/code", Aliases = new[] { "/kod" }, LabelKey = "slashCode", LabelEn = "Code Block", LabelTr = "Kod Bloğu", BuildInsert = tr => "/code " + JsonStr(tr ? "// kod" : "// code") + "\n\n", LineStart = true },
        new WidgetSlashItem { Id = "todo", Trigger = "/todo", Aliases = new[] { "/yapilacak", "/yapılacak", "/gorev", "/görev", "/liste" }, LabelKey = "slashTodo", LabelEn = "To-Do Item", LabelTr = "Yapılacak Maddesi", BuildInsert = tr => tr ? "/todo ([ ] \"Görev 1\")\n\n" : "/todo ([ ] \"Task 1\")\n\n", LineStart = true },
        new WidgetSlashItem { Id = "h1", Trigger = "/h1", Aliases = new[] { "/baslik1", "/başlık1" }, LabelKey = "slashH1", LabelEn = "Heading 1", LabelTr = "Başlık 1", BuildInsert = _ => "# ", LineStart = true },
        new WidgetSlashItem { Id = "h2", Trigger = "/h2", Aliases = new[] { "/baslik2", "/başlık2" }, LabelKey = "slashH2", LabelEn = "Heading 2", LabelTr = "Başlık 2", BuildInsert = _ => "## ", LineStart = true },
        new WidgetSlashItem { Id = "quote", Trigger = "/quote", Aliases = new[] { "/alinti", "/alıntı" }, LabelKey = "slashQuote", LabelEn = "Blockquote", LabelTr = "Alıntı", BuildInsert = tr => "/quote " + JsonStr(tr ? "Alıntı" : "Quote") + "\n\n", LineStart = true },
        new WidgetSlashItem { Id = "spoiler", Trigger = "/spoiler", Aliases = new[] { "/gizli", "/spoyler" }, LabelKey = "slashSpoiler", LabelEn = "Spoiler (Hidden Text)", LabelTr = "Spoiler (Gizli Metin)", BuildInsert = tr => "/spoiler " + JsonStr(tr ? "Gizli metin" : "Hidden text") + "\n\n", LineStart = true },
        new WidgetSlashItem { Id = "poll", Trigger = "/poll", Aliases = new[] { "/anket", "/oylama" }, LabelKey = "slashPoll", LabelEn = "Poll", LabelTr = "Anket", BuildInsert = tr => "/poll {\"q\":" + JsonStr(tr ? "Ne düşünüyorsun?" : "What do you think?") + ",\"o\":[" + JsonStr(tr ? "Seçenek 1" : "Option 1") + "," + JsonStr(tr ? "Seçenek 2" : "Option 2") + "],\"m\":0,\"c\":1,\"p\":0,\"x\":0,\"e\":\"\",\"by\":\"\",\"v\":{}}\n\n\n\n\n\n", LineStart = true },
        new WidgetSlashItem { Id = "hr", Trigger = "/hr", Aliases = new[] { "/cizgi", "/çizgi", "/ayirici", "/ayırıcı" }, LabelKey = "slashHr", LabelEn = "Divider", LabelTr = "Ayırıcı Çizgi", BuildInsert = _ => "\n---\n" },
        new WidgetSlashItem { Id = "date", Trigger = "/date", Aliases = new[] { "/tarih" }, LabelKey = "slashDate", LabelEn = "Current Date", LabelTr = "Bugünün Tarihi", BuildInsert = _ => DateTime.Now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) },
        new WidgetSlashItem { Id = "time", Trigger = "/time", Aliases = new[] { "/saat" }, LabelKey = "slashTime", LabelEn = "Current Time", LabelTr = "Şu Anki Saat", BuildInsert = _ => DateTime.Now.ToString("HH:mm", CultureInfo.InvariantCulture) },
        new WidgetSlashItem { Id = "cmd", Trigger = "/cmd", LabelKey = "slashCmd", LabelEn = "Command", LabelTr = "Komut", BuildInsert = _ => "/cmd ", LineStart = true },
        new WidgetSlashItem { Id = "ps1", Trigger = "/ps1", Aliases = new[] { "/powershell" }, LabelKey = "slashPs1", LabelEn = "PowerShell Command", LabelTr = "PowerShell Komutu", BuildInsert = _ => "/ps1 ", LineStart = true },
        new WidgetSlashItem { Id = "bat", Trigger = "/bat", LabelKey = "slashBat", LabelEn = "Batch Script", LabelTr = "Batch Betiği", BuildInsert = _ => "/bat ", LineStart = true },
        new WidgetSlashItem { Id = "run", Trigger = "/run", Aliases = new[] { "/calistir", "/çalıştır" }, LabelKey = "slashRun", LabelEn = "Run", LabelTr = "Çalıştır", BuildInsert = _ => "/run ", LineStart = true },
        new WidgetSlashItem { Id = "reg", Trigger = "/reg", Aliases = new[] { "/registry" }, LabelKey = "slashReg", LabelEn = "Registry (.reg)", LabelTr = "Kayıt Defteri (.reg)", BuildInsert = _ => "/reg ", LineStart = true },
        new WidgetSlashItem
        {
            Id = "timeline", Trigger = "/timeline", Aliases = new[] { "/zamançizelgesi", "/zamancizelgesi" }, LabelKey = "slashTimeline", LabelEn = "Timeline", LabelTr = "Zaman Çizelgesi", LineStart = true,
            BuildInsert = tr =>
            {
                var now = DateTime.Today;
                var end = now.AddMonths(1);
                return $"/timeline (\"{(tr ? "İş" : "Task")}\" \"{now:dd.MM.yyyy}\" \"{end:dd.MM.yyyy}\")\n\n";
            }
        },
        new WidgetSlashItem { Id = "calc", Trigger = "/calc", Aliases = new[] { "/hesap" }, LabelKey = "slashCalc", LabelEn = "Calculator", LabelTr = "Hesap Makinesi", BuildInsert = _ => "/calc ", LineStart = true },
        new WidgetSlashItem { Id = "weather", Trigger = "/weather", Aliases = new[] { "/hava" }, LabelKey = "slashWeather", LabelEn = "Weather", LabelTr = "Hava Durumu", Action = "weather" },
        new WidgetSlashItem { Id = "search", Trigger = "/search", Aliases = new[] { "/ara" }, LabelKey = "slashSearch", LabelEn = "AI Search", LabelTr = "Yapay Zekâ Arama", BuildInsert = _ => "/search ", LineStart = true },
        new WidgetSlashItem { Id = "voicenote", Trigger = "/voicenote", Aliases = new[] { "/seslinot", "/ses", "/seskaydi", "/seskaydı" }, LabelKey = "slashVoiceNote", LabelEn = "Voice Note", LabelTr = "Sesli Not", Action = "voicenote" },
        new WidgetSlashItem { Id = "draw", Trigger = "/draw", Aliases = new[] { "/ciz", "/çiz", "/cizim", "/çizim" }, LabelKey = "slashDraw", LabelEn = "Drawing", LabelTr = "Çizim", Action = "draw" }
    };

    // Turkish letters count as their plain forms ("/GÖREV" = "/gorev"), like foldTr in web/js/editor.js
    internal static string FoldTr(string s)
    {
        var sb = new System.Text.StringBuilder((s ?? "").Length);
        foreach (var ch in s ?? "")
            sb.Append(ch switch
            {
                'İ' or 'I' or 'ı' => 'i', 'Ğ' or 'ğ' => 'g', 'Ü' or 'ü' => 'u', 'Ş' or 'ş' => 's', 'Ö' or 'ö' => 'o', 'Ç' or 'ç' => 'c',
                _ => char.ToLowerInvariant(ch)
            });
        return sb.ToString();
    }

    private void CheckSlashTrigger()
    {
        // A programmatic text update (e.g. a sync from the app arriving while the user types "/ko") must not close the
        // open "/" menu, otherwise the next Enter becomes a new line instead of picking the command
        if (_settingText) return;
        if (_readOnly || _missing || !_editor.Focused) { _slashMenu.HideNoActivate(); return; }
        int caret = _editor.SelectionStart;
        if (_editor.SelectionLength > 0 || caret <= 0) { _slashMenu.HideNoActivate(); return; }
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        if (caret > text.Length) caret = text.Length;
        int lineStart = text.LastIndexOf('\n', Math.Max(0, caret - 1));
        lineStart = lineStart < 0 ? 0 : lineStart + 1;
        var before = text.Substring(lineStart, caret - lineStart);
        var m = Regex.Match(before, @"(?:^|[ \t\u00A0])(/[a-zA-Z0-9çğıöşüÇĞİÖŞÜ]*)$", RegexOptions.CultureInvariant);
        if (!m.Success) { _slashMenu.HideNoActivate(); _slashStart = -1; _slashDismissedAt = -1; return; }
        string q = FoldTr(m.Groups[1].Value);
        _slashStart = lineStart + m.Groups[1].Index;
        if (_slashDismissedAt == _slashStart) return;
        var matched = SlashItems.Where(it =>
            it.Trigger.StartsWith(q, StringComparison.Ordinal) ||
            it.Aliases.Any(a => FoldTr(a).StartsWith(q, StringComparison.Ordinal)) ||
            (q.Length > 1 && ("/" + Regex.Replace(FoldTr(_theme.T(it.LabelKey, _theme.Lang == "tr" ? it.LabelTr : it.LabelEn)), "^[^a-z0-9]+", "")).StartsWith(q, StringComparison.Ordinal)))
            .OrderByDescending(it => it.Trigger.StartsWith(q, StringComparison.Ordinal) ? 1 : 0)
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
        if (string.Equals(item.Trigger, "/weather", StringComparison.OrdinalIgnoreCase)
            || item.Action == "voicenote" || item.Action == "draw" || item.Action == "remind" || item.Action == "schedule")
        {
            _editor.Select(start, Math.Max(0, caret - start));
            _editor.SelectedText = "";
            _slashStart = -1;
            _editor.Focus();
            FlushEdit();
            string popupKind = string.Equals(item.Trigger, "/weather", StringComparison.OrdinalIgnoreCase) ? "weather" : item.Action;
            // The card goes to the line the command was typed on
            var headText = (_editor.Text ?? "").Replace("\r\n", "\n");
            int atLine = headText.Substring(0, Math.Min(start, headText.Length)).Count(ch => ch == '\n');
            CommandPopupRequested?.Invoke(this, popupKind, atLine, "");
            return;
        }
        if (item.Action == "emoji")
        {
            _editor.Select(start, Math.Max(0, caret - start));
            _editor.SelectedText = "";
            _slashStart = -1;
            _editor.Focus();
            OpenSystemEmojiPanel();
            return;
        }
        string ins = item.BuildInsert(_theme.Lang == "tr");
        if (item.Id == "poll") ins = ins.Replace("\"by\":\"\"", "\"by\":" + JsonStr(_theme.T("pollMe", "")));
        var all = (_editor.Text ?? "").Replace("\r\n", "\n");
        // Line commands only work at the start of a line: written after text, they go to a new line (like the app)
        if (item.LineStart && start > 0 && start <= all.Length)
        {
            int ls = all.LastIndexOf('\n', Math.Max(0, start - 1));
            ls = ls < 0 ? 0 : ls + 1;
            if (all.Substring(ls, start - ls).Trim().Length > 0)
            {
                while (start > ls && (all[start - 1] == ' ' || all[start - 1] == '\t')) start--;
                ins = "\n" + ins;
            }
        }
        _editor.Select(start, Math.Max(0, caret - start));
        _editor.SelectedText = ins;
        _slashStart = -1;
        _editor.Focus();
        // A new card opens its editor right away, like in the app
        var firstLine = ins.TrimStart('\n').Split('\n')[0];
        int lineIdx = (_editor.Text ?? "").Replace("\r\n", "\n").Substring(0, Math.Min(start + (ins.StartsWith('\n') ? 1 : 0), _editor.TextLength)).Count(ch => ch == '\n');
        FlushEdit();
        LayoutAll();
        if (item.Id == "todo") BeginInvoke(new Action(() => OpenTodoEditDialog(lineIdx)));
        else if (item.Id == "timeline") BeginInvoke(new Action(() => OpenTimelineEditDialog(lineIdx)));
        else if (item.Id == "code" || item.Id == "quote" || item.Id == "spoiler") BeginInvoke(new Action(() => OpenBlockEditDialog(lineIdx)));
        else if (item.Id == "poll") BeginInvoke(new Action(() => { if (!_readOnly && !_missing) { FlushEdit(); CommandPopupRequested?.Invoke(this, "poll", lineIdx, ""); } }));
    }

    public event Action<NoteWidgetForm, string, int, string>? CommandPopupRequested;
    public event Action<NoteWidgetForm, string>? SearchRequested;

    // Windows' own emoji panel (Win + .) at the caret of the widget
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    private void OpenSystemEmojiPanel()
    {
        try
        {
            const byte VK_LWIN = 0x5B, VK_OEM_PERIOD = 0xBE; const uint KEYUP = 0x0002;
            keybd_event(VK_LWIN, 0, 0, UIntPtr.Zero);
            keybd_event(VK_OEM_PERIOD, 0, 0, UIntPtr.Zero);
            keybd_event(VK_OEM_PERIOD, 0, KEYUP, UIntPtr.Zero);
            keybd_event(VK_LWIN, 0, KEYUP, UIntPtr.Zero);
        }
        catch { }
    }

    // ---- /code, /quote, /spoiler and /grid cards ----
    private static readonly Regex BlockLineRx = new(@"^[ \t]*/(code|quote|spoiler)[ \t]+(?:(\{[^{}]*\})[ \t]+)?("".*"")[ \t]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex PollLineRx = new(@"^[ \t\u00A0]*/(?:poll|anket|oylama)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex SchedLineRx = new(@"^[ \t\u00A0]*/(?:scheduledtasks?|zamanlanm[ıi][şs]g[öo]rev)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static string SchedFallbackText(string json)
    {
        try { using var d = JsonDocument.Parse(json); return "⏱ " + (d.RootElement.TryGetProperty("t", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : ""); }
        catch { return "⏱"; }
    }
    // Question and options only (used until the app sends the poll's summary)
    private static string PollFallbackText(string json)
    {
        try
        {
            using var d = JsonDocument.Parse(json);
            var r = d.RootElement;
            var q = r.TryGetProperty("q", out var qv) && qv.ValueKind == JsonValueKind.String ? qv.GetString() ?? "" : "";
            var sb = new System.Text.StringBuilder("📊 " + q);
            if (r.TryGetProperty("o", out var ov) && ov.ValueKind == JsonValueKind.Array)
                foreach (var o in ov.EnumerateArray()) sb.Append("\n○ ").Append(o.ValueKind == JsonValueKind.String ? o.GetString() : "");
            return sb.ToString();
        }
        catch { return "📊"; }
    }
    private static readonly Regex GridLineRx = new(@"^[ \t]*/(?:grid|table|tablo|excel)[ \t]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex CalcLineRx = new(@"^[ \t]*/(?:calc|hesap)[ \t]+(.+?)[ \t]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex SearchLineRx = new(@"^[ \t]*/(?:search|ara)[ \t]+(.+?)[ \t]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static string? ParseJsonString(string s)
    {
        try { return System.Text.Json.JsonSerializer.Deserialize<string>(s); } catch { return null; }
    }

    // ``` / ~~~ lines: commands between them are shown as text, like in the app
    private static bool IsFenceLine(string ln)
    {
        var s = ln.AsSpan().TrimStart();
        return s.StartsWith("```") || s.StartsWith("~~~");
    }

    private List<(string kind, string text, int lineIdx, int lineStart, int lineLen, int blanks, WidgetBlockMeta meta)> ParseWidgetBlocks()
    {
        var list = new List<(string, string, int, int, int, int, WidgetBlockMeta)>();
        var lines = (_editor.Text ?? "").Replace("\r\n", "\n").Split('\n');
        int off = 0;
        bool fence = false;
        for (int i = 0; i < lines.Length; i++)
        {
            if (IsFenceLine(lines[i])) fence = !fence;
            if (fence) { off += lines[i].Length + 1; continue; }
            string kind = "", text = "";
            var meta = WidgetBlockMeta.None;
            var bm = BlockLineRx.Match(lines[i]);
            var pm = PollLineRx.Match(lines[i]);
            if (bm.Success && ParseJsonString(bm.Groups[3].Value) is string bt) { kind = bm.Groups[1].Value.ToLowerInvariant(); text = bt; meta = WidgetBlockMeta.Parse(kind, bm.Groups[2].Value); }
            else if (pm.Success) { kind = "poll"; text = _pollViews.TryGetValue(lines[i].Trim(), out var pv) ? pv : PollFallbackText(pm.Groups[1].Value); }
            else if (SchedLineRx.Match(lines[i]) is { Success: true } sm) { kind = "sched"; text = _pollViews.TryGetValue(lines[i].Trim(), out var sv) ? sv : SchedFallbackText(sm.Groups[1].Value); }
            else if (GridLineRx.IsMatch(lines[i])) kind = "grid";
            if (kind.Length > 0)
            {
                int blanks = 0;
                for (int j = i + 1; j < lines.Length && lines[j].Trim().Length == 0 && blanks < 24; j++) blanks++;
                list.Add((kind, text, i, off, lines[i].Length, blanks, meta));
            }
            off += lines[i].Length + 1;
        }
        return list;
    }

    private void OpenBlockEditDialog(int lineIdx)
    {
        if (_readOnly || _missing || lineIdx < 0) return;
        FlushEdit();
        CommandPopupRequested?.Invoke(this, "block", lineIdx, "");
    }

    private static readonly Font CalcChipFont = new("Segoe UI Semibold", 9f);
    private static readonly Regex VoiceLineRx = new(@"^[ \t\u00A0]*/(?:voicenote|seslinot)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex DrawLineRx = new(@"^[ \t\u00A0]*/(?:draw|çiz|ciz|çizim|cizim)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // Calculator for /calc: the same rules as evalCalc in web/js/editor.js. At most 300 characters: thousands of
    // nested "(" in a synced or shared note would otherwise overflow the stack and close the whole app.
    internal static double? EvalCalc(string expr)
    {
        var s = Regex.Replace(expr ?? "", @"\s+", "");
        s = Regex.Replace(s, "[xX×]", "*"); s = Regex.Replace(s, "[÷:]", "/").TrimEnd('=');
        if (s.Length == 0 || s.Length > 300) return null;
        int p = 0;
        char Peek() => p < s.Length ? s[p] : '\0';
        double Sum() { var v = Product(); while (Peek() is '+' or '-') { var op = s[p++]; var r = Product(); v = op == '+' ? v + r : v - r; } return v; }
        double Product() { var v = Factor(); while (Peek() is '*' or '/' or '%') { var op = s[p++]; var r = Factor(); v = op == '*' ? v * r : op == '/' ? v / r : v % r; } return v; }
        double Factor() { if (Peek() == '-') { p++; return -Factor(); } if (Peek() == '+') { p++; return Factor(); } return Power(); }
        double Power()
        {
            double v;
            if (Peek() == '(') { p++; v = Sum(); if (Peek() != ')') throw new FormatException(); p++; }
            else
            {
                var m = CalcNumRx.Match(s, p);
                if (!m.Success) throw new FormatException();
                p += m.Length;
                v = double.Parse(m.Value.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture);
            }
            if (Peek() == '^') { p++; v = Math.Pow(v, Factor()); }
            return v;
        }
        try
        {
            var v = Sum();
            if (p != s.Length || double.IsNaN(v) || double.IsInfinity(v)) return null;
            return Math.Round(v, 10);
        }
        catch { return null; }
    }
    private static readonly Regex CalcNumRx = new(@"\G(?:[0-9]+(?:[.,][0-9]+)?|[.,][0-9]+)", RegexOptions.Compiled);

    private static readonly System.Text.RegularExpressions.Regex CmdLineRx =
        new(@"^[ \t]*/(cmd|bat|ps1|run|reg|registry)(?:[ \t]+(.*))?$", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);

    private List<(string kind, string command, int slashOffset, int prefixLen, int lineStart, int blockEnd)> ParseWidgetCommands()
    {
        var list = new List<(string, string, int, int, int, int)>();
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
            int blockEnd = starts[i] + lines[i].Length;
            if (string.IsNullOrEmpty(rest))
            {
                int j = i + 1;
                while (j < lines.Length && !string.IsNullOrWhiteSpace(lines[j]) && !CmdLineRx.IsMatch(lines[j])) j++;
                cmd = string.Join("\n", lines.Skip(i + 1).Take(j - i - 1)).Trim();
                if (string.IsNullOrEmpty(cmd)) continue;
                blockEnd = starts[j - 1] + lines[j - 1].Length;
            }
            int slashIdx = starts[i] + lines[i].IndexOf('/');
            list.Add((kind, cmd, slashIdx, 1 + rawKind.Length, starts[i], blockEnd));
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
            if (y >= 1 && y < 9999 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return new DateTime(y, mo, 1).AddDays(d - 1);
        m = Regex.Match(s, @"^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$");
        if (m.Success && int.TryParse(m.Groups[1].Value, out int y2) && int.TryParse(m.Groups[2].Value, out int mo2) && int.TryParse(m.Groups[3].Value, out int d2))
            if (y2 >= 1 && y2 < 9999 && mo2 >= 1 && mo2 <= 12 && d2 >= 1 && d2 <= 31) return new DateTime(y2, mo2, 1).AddDays(d2 - 1);
        return null;
    }

    private static readonly Regex TodoLineRx = new(@"^[ \t\u00A0]*(/(?:todo|yapilacak|yapılacak|liste))[ \t\u00A0]+(.+)$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex TodoItemRx = new(@"\[( |x|X)\]\s*[""“”']([^""“”']+)[""“”']", RegexOptions.Compiled);

    private List<WidgetTodoLine> ParseWidgetTodos()
    {
        var outList = new List<WidgetTodoLine>();
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n');
        int pos = 0;
        bool fence = false;
        for (int i = 0; i < lines.Length; i++)
        {
            var line = lines[i];
            int lineStart = pos;
            pos += line.Length + 1;
            if (IsFenceLine(line)) { fence = !fence; continue; }
            if (fence) continue;
            var m = TodoLineRx.Match(line);
            if (!m.Success) continue;
            var items = new List<WidgetTodoItem>();
            foreach (Match im in TodoItemRx.Matches(m.Groups[2].Value))
            {
                var txt = im.Groups[2].Value.Trim();
                if (string.IsNullOrEmpty(txt)) continue;
                items.Add(new WidgetTodoItem { Done = im.Groups[1].Value.Equals("x", StringComparison.OrdinalIgnoreCase), Text = txt });
            }
            if (items.Count > 0)
            {
                outList.Add(new WidgetTodoLine { LineIdx = i, LineStart = lineStart, LineLen = line.Length, Prefix = m.Groups[1].Value, Items = items });
            }
        }
        return outList;
    }

    private static string FormatWidgetTodoLine(string prefix, List<WidgetTodoItem> items)
    {
        var sorted = items.Where(x => !string.IsNullOrWhiteSpace(x.Text))
            .OrderBy(x => x.Done ? 1 : 0)
            .ToList();
        if (sorted.Count == 0) return "";
        string Esc(string s) => (s ?? "").Replace("\"", "'").Replace("“", "'").Replace("”", "'").Replace("\r", " ").Replace("\n", " ").Trim();
        return (string.IsNullOrWhiteSpace(prefix) ? "/todo" : prefix) + " (" +
            string.Join(" ", sorted.Select(it => $"[{(it.Done ? "x" : " ")}] \"{Esc(it.Text)}\"")) + ")";
    }

    private void ReplaceWidgetTodoLine(int lineIdx, string nextLine)
    {
        if (_readOnly || _missing) return;
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n').ToList();
        if (lineIdx < 0 || lineIdx >= lines.Count) return;
        // Only this line is replaced (Select + SelectedText): assigning _editor.Text rebuilt the whole
        // RichTextBox as plain text, which wiped every colour / bold / size in the widget and then sent the
        // unformatted note to the app, so the note lost its formatting too.
        int lineStart = 0;
        for (int i = 0; i < lineIdx; i++) lineStart += lines[i].Length + 1;
        int lineLen = lines[lineIdx].Length;
        int keepSel = _editor.SelectionStart;
        _settingText = true;
        try
        {
            if (string.IsNullOrEmpty(nextLine))
            {
                int delStart = lineStart, delLen = lineLen;
                if (lineIdx < lines.Count - 1) delLen += 1;
                else if (delStart > 0) { delStart -= 1; delLen += 1; }
                _editor.Select(delStart, delLen);
                _editor.SelectedText = "";
            }
            else
            {
                _editor.Select(lineStart, lineLen);
                _editor.SelectedText = nextLine;
            }
            _editor.Select(Math.Min(keepSel, _editor.TextLength), 0);
        }
        finally { _settingText = false; }
        _dirty = true;
        _lastLocalEdit = DateTime.UtcNow;
        FlushEdit();
        LayoutAll();
        RefreshCommandButtons();
    }

    private void ToggleWidgetTodoItem(int lineIdx, int itemIdx)
    {
        var td = ParseWidgetTodos().FirstOrDefault(x => x.LineIdx == lineIdx);
        if (td == null || itemIdx < 0 || itemIdx >= td.Items.Count) return;
        td.Items[itemIdx].Done = !td.Items[itemIdx].Done;
        ReplaceWidgetTodoLine(lineIdx, FormatWidgetTodoLine(td.Prefix, td.Items));
    }

    private void OpenTodoEditDialog(int lineIdx)
    {
        if (_readOnly || _missing || lineIdx < 0) return;
        FlushEdit();
        CommandPopupRequested?.Invoke(this, "todo", lineIdx, "");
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
            var cmdM = Regex.Match(lines[i], @"^[ \t]*(/(?:timeline|zamançizelgesi|zamancizelgesi))", RegexOptions.IgnoreCase);
            var cmdPrefix = cmdM.Success ? cmdM.Groups[1].Value : "/timeline";
            int itemIdx = 0;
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
                    LineIdx = i,
                    ItemIdx = itemIdx++,
                    CmdPrefix = cmdPrefix,
                    Label = im.Groups[1].Value.Trim(),
                    StartStr = im.Groups[2].Value.Trim(),
                    EndStr = im.Groups[3].Value.Trim(),
                    StartDate = start.Value,
                    EndDate = end.Value,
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

    private List<(int lineIdx, int lineStart, int lineLen)> ParseWidgetTimelineLines()
    {
        var list = new List<(int, int, int)>();
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n');
        int off = 0;
        bool fence = false;
        for (int i = 0; i < lines.Length && list.Count < 16; i++)
        {
            var line = lines[i];
            var trimmed = line.TrimStart();
            if (trimmed.StartsWith("```") || trimmed.StartsWith("~~~")) { fence = !fence; off += line.Length + 1; continue; }
            if (!fence)
            {
                var lm = TimelineLineRx.Match(line);
                if (lm.Success && TimelineItemRx.IsMatch(lm.Groups[1].Value))
                    list.Add((i, off, line.Length));
            }
            off += line.Length + 1;
        }
        return list;
    }

    private (int targetLine, int indicatorY) FindTargetLineForViewY(int viewY)
    {
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n');
        int lineH = Math.Max(16, _editor.Font.Height);
        int off = 0;
        int prevY = _editor.Top - lineH;
        int bestLine = 0;
        int bestY = _editor.Top;
        int bestDist = int.MaxValue;
        for (int i = 0; i < lines.Length; i++)
        {
            int y = i == 0 ? _editor.Top : prevY + lineH;
            try
            {
                if (_editor.TextLength > 0 && off < _editor.TextLength)
                {
                    int measured = _editor.Top + _editor.GetPositionFromCharIndex(off).Y;
                    if (i == 0 || measured > prevY + 1) y = measured;
                }
            }
            catch { }
            if (i > 0 && y <= prevY + 1) y = prevY + lineH;
            prevY = y;
            int dist = Math.Abs(viewY - y);
            if (dist < bestDist)
            {
                bestDist = dist;
                bestLine = i;
                bestY = y;
            }
            off += lines[i].Length + 1;
        }
        return (bestLine, Math.Max(0, bestY));
    }

    private void MoveTimelineLine(int fromLineIdx, int toLineIdx)
    {
        if (_readOnly || _missing) return;
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n').ToList();
        if (fromLineIdx < 0 || fromLineIdx >= lines.Count) return;
        int dst = Math.Clamp(toLineIdx, 0, lines.Count - 1);
        if (dst == fromLineIdx) { RefreshCommandButtons(); return; }
        var moved = lines[fromLineIdx];

        // Compute character span of fromLineIdx (plus its separating '\n') and remove via SelectedText
        // so all RTF formatting (bold/italic/color/size) on every other line is preserved.
        int fromStart = 0;
        for (int i = 0; i < fromLineIdx; i++) fromStart += lines[i].Length + 1;
        int delStart = fromStart;
        int delLen = lines[fromLineIdx].Length;
        if (fromLineIdx < lines.Count - 1) delLen += 1; // include trailing '\n'
        else if (fromStart > 0) { delStart -= 1; delLen += 1; } // last line: include preceding '\n'

        _editor.Select(delStart, delLen);
        _editor.SelectedText = "";

        var remLines = lines.ToList();
        remLines.RemoveAt(fromLineIdx);

        if (dst >= remLines.Count)
        {
            _editor.Select(_editor.TextLength, 0);
            _editor.SelectionFont = _editor.Font;
            _editor.SelectionColor = _editor.ForeColor;
            _editor.SelectedText = (remLines.Count > 0 ? "\n" : "") + moved;
        }
        else
        {
            int insStart = 0;
            for (int i = 0; i < dst; i++) insStart += remLines[i].Length + 1;
            _editor.Select(insStart, 0);
            _editor.SelectionFont = _editor.Font;
            _editor.SelectionColor = _editor.ForeColor;
            _editor.SelectedText = moved + "\n";
        }

        _dirty = true;
        _lastLocalEdit = DateTime.UtcNow;
        FlushEdit();
        LayoutAll();
    }

    private void DeleteEditorSpan(int start, int end)
    {
        if (_readOnly || _missing) return;
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        int s = Math.Clamp(start, 0, text.Length);
        int e = Math.Clamp(end, s, text.Length);
        if (e < text.Length && text[e] == '\n') e++;
        else if (s > 0 && text[s - 1] == '\n') s--;
        _editor.Select(s, Math.Max(0, e - s));
        _editor.SelectedText = "";
        FlushEdit();
        LayoutAll();
    }

    private void UpdateTimelineLine(int lineIdx, string? replacement)
    {
        if (_readOnly || _missing) return;
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n').ToList();
        if (lineIdx < 0 || lineIdx >= lines.Count) return;

        int lineStart = 0;
        for (int i = 0; i < lineIdx; i++) lineStart += lines[i].Length + 1;
        int lineLen = lines[lineIdx].Length;

        if (replacement == null)
        {
            int delStart = lineStart;
            int delLen = lineLen;
            if (lineIdx < lines.Count - 1) delLen += 1;
            else if (delStart > 0) { delStart -= 1; delLen += 1; }
            _editor.Select(delStart, delLen);
            _editor.SelectedText = "";
        }
        else
        {
            _editor.Select(lineStart, lineLen);
            _editor.SelectionFont = _editor.Font;
            _editor.SelectionColor = _editor.ForeColor;
            _editor.SelectedText = replacement;
        }

        _dirty = true;
        _lastLocalEdit = DateTime.UtcNow;
        FlushEdit();
        LayoutAll();
    }

    private void DeleteTimelineItem(WidgetTimelineItem target)
    {
        if (_readOnly || _missing) return;
        var remaining = _timelines.Where(x => x.LineIdx == target.LineIdx && x.ItemIdx != target.ItemIdx).ToList();
        if (remaining.Count == 0)
        {
            UpdateTimelineLine(target.LineIdx, null);
            return;
        }
        var line = target.CmdPrefix + " " + string.Join(" ", remaining.Select(x => $"(\"{x.Label.Replace("\"", "'")}\" \"{x.StartStr}\" \"{x.EndStr}\")"));
        UpdateTimelineLine(target.LineIdx, line);
    }

    private void OpenTimelineEditDialog(int lineIdx)
    {
        if (_readOnly || _missing || lineIdx < 0) return;
        FlushEdit();
        CommandPopupRequested?.Invoke(this, "timeline", lineIdx, "");
    }

    private void RunWidgetCode(string shell, string code, string mode)
    {
        if (_missing || string.IsNullOrWhiteSpace(code)) return;
        FlushEdit();
        CommandPopupRequested?.Invoke(this, "cmd", -1, JsonSerializer.Serialize(new { kind = shell, command = code, mode }));
    }

    private void RunWidgetCommand(string kind, string command)
    {
        if (_missing || string.IsNullOrWhiteSpace(command)) return;
        FlushEdit();
        string extra = JsonSerializer.Serialize(new { kind, command });
        CommandPopupRequested?.Invoke(this, "cmd", -1, extra);
    }

    // ---- Room for cards that are taller than their line ----
    // A card (voice note, drawing, poll …) covers its line and the empty lines under it. When that is not enough,
    // its paragraph gets space after it (a display setting: the note's text stays the same), so no text is hidden.
    private readonly SortedDictionary<int, int> _cardNeeds = new(); // line -> missing pixels
    private string[] _cardLines = Array.Empty<string>();
    private string _cardSpaceSig = "";
    private int _cardsBottom, _cardsBottomNext;
    private bool _cardRelayout;

    private void NoteCardHeight(int lineIdx, int lineTop, int cardH, int coverH, int linePitch)
    {
        _cardsBottomNext = Math.Max(_cardsBottomNext, lineTop + cardH);
        if (lineIdx < 0 || lineIdx >= _cardLines.Length - 1) return; // nothing under it
        int room = coverH;
        for (int j = lineIdx + 1; j < _cardLines.Length && _cardLines[j].Trim().Length == 0; j++) room += linePitch;
        if (cardH + 2 > room) _cardNeeds[lineIdx] = cardH + 2 - room;
    }

    private void RefreshCardsSoon()
    {
        if (IsHandleCreated && !IsDisposed) try { BeginInvoke(new Action(() => RefreshCommandButtons())); } catch { }
    }

    private static object? Tom(object o, string name, System.Reflection.BindingFlags kind, params object[] args)
        => o.GetType().InvokeMember(name, kind, null, o, args, CultureInfo.InvariantCulture);

    // Writes the spacing through the editor's own document object: the selection does not move, and undo is
    // suspended meanwhile, so Ctrl+Z still goes back through what the user typed. True when something changed.
    private bool ApplyCardSpacing()
    {
        if (_cardNeeds.Count == 0 && _cardSpaceSig.Length == 0) return false;
        const System.Reflection.BindingFlags Get = System.Reflection.BindingFlags.GetProperty, Set = System.Reflection.BindingFlags.SetProperty, Do = System.Reflection.BindingFlags.InvokeMethod;
        const int EM_GETOLEINTERFACE = 0x0400 + 60, TomSuspend = -9999995, TomResume = -9999994;
        IntPtr unk = IntPtr.Zero;
        object? doc = null;
        bool keepSetting = _settingText;
        try
        {
            SendMessageOut(_editor.Handle, EM_GETOLEINTERFACE, IntPtr.Zero, out unk);
            if (unk == IntPtr.Zero) return false;
            doc = System.Runtime.InteropServices.Marshal.GetObjectForIUnknown(unk);
            float ptPerPx = 72f / Math.Max(96, _editor.DeviceDpi);
            var starts = new int[_cardLines.Length];
            for (int i = 1; i < starts.Length; i++) starts[i] = starts[i - 1] + _cardLines[i - 1].Length + 1;
            object Para(int from, int to) => Tom(Tom(doc!, "Range", Do, from, to)!, "Para", Get)!;
            string sig = _cardNeeds.Count == 0 ? "" : _cardLines.Length + "|" + string.Join(",", _cardNeeds.Select(n => n.Key + ":" + n.Value));
            if (sig == _cardSpaceSig && _cardNeeds.All(n => Math.Abs(Convert.ToSingle(Tom(Para(starts[n.Key], starts[n.Key] + 1), "SpaceAfter", Get), CultureInfo.InvariantCulture) - n.Value * ptPerPx) < 1f)) return false;
            _settingText = true;
            Tom(doc, "Undo", Do, TomSuspend);
            Tom(doc, "Freeze", Do);
            try
            {
                Tom(Para(0, _editor.TextLength), "SpaceAfter", Set, 0f);
                foreach (var n in _cardNeeds) Tom(Para(starts[n.Key], starts[n.Key] + 1), "SpaceAfter", Set, n.Value * ptPerPx);
            }
            finally { Tom(doc, "Unfreeze", Do); Tom(doc, "Undo", Do, TomResume); }
            _cardSpaceSig = sig;
            return true;
        }
        catch { return false; }
        finally
        {
            _settingText = keepSetting;
            if (doc != null) System.Runtime.InteropServices.Marshal.ReleaseComObject(doc);
            if (unk != IntPtr.Zero) System.Runtime.InteropServices.Marshal.Release(unk);
        }
    }
    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint = "SendMessageW")]
    private static extern IntPtr SendMessageOut(IntPtr hWnd, int msg, IntPtr wParam, out IntPtr lParam);

    private void RefreshCommandButtons(bool forceWeather = false)
    {
        _cardNeeds.Clear();
        _cardsBottomNext = 0;
        _cardLines = (_editor.Text ?? "").Replace("\r\n", "\n").Split('\n');
        PlaceCards(forceWeather);
        if (_missing || IsShowingLockedView || _lockAnimActive || _cardRelayout) return;
        bool moved = ApplyCardSpacing();
        if (!moved && _cardsBottomNext == _cardsBottom) return;
        _cardsBottom = _cardsBottomNext;
        // The text under the cards moved: place everything once more at the new positions
        _cardRelayout = true;
        try { LayoutEditor(); _cardsBottom = _cardsBottomNext; _contentH = MeasureContentHeight(); }
        finally { _cardRelayout = false; }
    }

    private void PlaceCards(bool forceWeather)
    {
        foreach (var b in _cmdButtons) { _view.Controls.Remove(b); b.Dispose(); }
        _cmdButtons.Clear();
        if (_missing || IsShowingLockedView || _lockAnimActive) { _weatherTimer.Stop(); return; }
        if (!_editor.IsHandleCreated) _ = _editor.Handle;
        var cover = HasCustomBg ? _bgAvgColor : _theme.Back;
        bool canDel = !_readOnly && !_missing;

        // 1. Modern rounded command pills matching desktop .cmd-run-btn.on-prefix (with hover top-right × delete)
        var cmds = ParseWidgetCommands();
        foreach (var c in cmds)
        {
            try
            {
                var p1 = _editor.GetPositionFromCharIndex(Math.Min(c.slashOffset, Math.Max(0, _editor.TextLength - 1)));
                int prefixEnd = Math.Min(c.slashOffset + c.prefixLen, _editor.TextLength);
                var p2 = _editor.GetPositionFromCharIndex(prefixEnd);
                string edText = _editor.Text ?? "";
                int argStart = prefixEnd;
                while (argStart < edText.Length && (edText[argStart] == ' ' || edText[argStart] == '\t')) argStart++;
                int x = Math.Max(2, _editor.Left + p1.X - 1);
                int desiredW = (p2.X > p1.X ? p2.X - p1.X + 4 : 38);
                if (argStart < edText.Length && edText[argStart] != '\r' && edText[argStart] != '\n')
                {
                    var pArg = _editor.GetPositionFromCharIndex(argStart);
                    if (Math.Abs(pArg.Y - p1.Y) <= 3 && pArg.X > p1.X)
                    {
                        int maxNoOverlap = (_editor.Left + pArg.X) - x - 2;
                        if (maxNoOverlap >= 24) desiredW = Math.Min(desiredW, maxNoOverlap);
                    }
                }
                int w = Math.Max(24, desiredW) + WidgetCmdPill.PadRight;
                int h = Math.Max(18, Math.Min(21, (int)Math.Round(_fontPx * 1.25f))) + WidgetCmdPill.PadTop;
                int y = _editor.Top + p1.Y + Math.Max(0, (_editor.Font.Height - (h - WidgetCmdPill.PadTop)) / 2) - WidgetCmdPill.PadTop;
                if (y + h < 0 || y > _view.Height) continue;
                var pill = new WidgetCmdPill(c.kind, cover, _theme.Accent, _theme.Fore, canDel, _theme.CmdOpacity)
                {
                    Bounds = new Rectangle(x, y, w, h)
                };
                var capturedKind = c.kind;
                var capturedCmd = c.command;
                int capStart = c.lineStart, capEnd = c.blockEnd;
                pill.RunRequested += () => RunWidgetCommand(capturedKind, capturedCmd);
                pill.DeleteRequested += () => DeleteEditorSpan(capStart, capEnd);
                _view.Controls.Add(pill);
                pill.BringToFront();
                _cmdButtons.Add(pill);
            }
            catch { }
        }

        // 2. Render inline interactive timeline cards directly over raw "/timeline (...)" lines (supports click-to-edit & vertical drag-and-drop)
        var tlLines = ParseWidgetTimelineLines();
        foreach (var tl in tlLines)
        {
            try
            {
                var p1 = _editor.GetPositionFromCharIndex(Math.Min(tl.lineStart, Math.Max(0, _editor.TextLength - 1)));
                int endIdx = Math.Min(tl.lineStart + Math.Max(0, tl.lineLen - 1), Math.Max(0, _editor.TextLength - 1));
                var pEnd = _editor.GetPositionFromCharIndex(endIdx);
                int linePitch = Math.Max(18, _editor.Font.Height);
                int coverH = Math.Max(linePitch, (pEnd.Y - p1.Y) + linePitch);
                int x = _editor.Left + Math.Max(0, p1.X - 2);
                int y = _editor.Top + p1.Y;
                int availW = Math.Max(80, Math.Min(_editor.ClientSize.Width - Math.Max(0, p1.X - 2) - 4, _view.ClientSize.Width - x - PAD_X));
                var groupItems = _timelines.Where(t => t.LineIdx == tl.lineIdx).ToList();
                string szKey = string.Join("|", groupItems.Select(t => t.Label));
                // Match desktop app's exact 2-line-per-item vertical footprint so line overlaps behave identically
                int lineSpanH = Math.Max(WidgetTimelineCard.MeasureHeight(groupItems.Count), groupItems.Count * (linePitch * 2) - 4);
                int defaultH = Math.Max(coverH, lineSpanH);
                int cardW = availW;
                int cardH = defaultH;
                if (!string.IsNullOrEmpty(szKey) && _tlCustomSizes.TryGetValue(szKey, out var customSz))
                {
                    cardW = Math.Max(140, Math.Min(availW, customSz.Width));
                    cardH = Math.Max(defaultH, Math.Min(360, customSz.Height));
                }
                NoteCardHeight(tl.lineIdx, p1.Y, cardH, coverH, linePitch);
                if (y + Math.Max(cardH, coverH) < 0 || y > _view.Height) continue;
                if (groupItems.Count > 0)
                {
                    var lineMask = new WidgetLineMask(cover) { Bounds = new Rectangle(x, y, availW, Math.Max(cardH, coverH)) };
                    _view.Controls.Add(lineMask);
                    lineMask.BringToFront();
                    _cmdButtons.Add(lineMask);

                    var card = new WidgetTimelineCard(tl.lineIdx, groupItems, _theme, cover, canDel, availW)
                    {
                        Bounds = new Rectangle(x, y, cardW, cardH)
                    };
                    card.SetPulsePhase(_tlPhase);
                    card.EditRequested += (lIdx) => OpenTimelineEditDialog(lIdx);
                    card.DeleteItemRequested += (item) => DeleteTimelineItem(item);
                    card.ResizeFinished += (_, sz) =>
                    {
                        if (!string.IsNullOrEmpty(szKey)) _tlCustomSizes[szKey] = sz;
                        RefreshCardsSoon();
                    };
                    card.FullWidthRequested += _ =>
                    {
                        if (!string.IsNullOrEmpty(szKey)) _tlCustomSizes.Remove(szKey);
                    };
                    card.DragMoved += (_, midY) =>
                    {
                        var (tgt, indY) = FindTargetLineForViewY(midY);
                        _tlDropTargetLine = tgt;
                        _tlDropLineY = indY;
                        _view.Invalidate();
                    };
                    card.DragFinished += (c, midY) =>
                    {
                        var (tgt, _) = FindTargetLineForViewY(midY);
                        _tlDropLineY = -1;
                        _tlDropTargetLine = -1;
                        _view.Invalidate();
                        if (tgt != c.LineIdx) MoveTimelineLine(c.LineIdx, tgt);
                        else RefreshCommandButtons();
                    };
                    _view.Controls.Add(card);
                    _cardTip.SetToolTip(card, _theme.T("cardEditHint", "Click to edit, right-click for full width"));
                    card.BringToFront();
                    _cmdButtons.Add(card);
                }
                else
                {
                    var mask = new WidgetLineMask(cover) { Bounds = new Rectangle(x, y, availW, coverH) };
                    _view.Controls.Add(mask);
                    mask.BringToFront();
                    _cmdButtons.Add(mask);
                }
            }
            catch { }
        }

        // 2b. /todo interactive checklist cards (full line width by default, checkbox toggle, click-to-edit, right-click full width, drag & line-width resize)
        var todoLines = ParseWidgetTodos();
        foreach (var td in todoLines)
        {
            try
            {
                var p1 = _editor.GetPositionFromCharIndex(Math.Min(td.LineStart, Math.Max(0, _editor.TextLength - 1)));
                int endIdx = Math.Min(td.LineStart + Math.Max(0, td.LineLen - 1), Math.Max(0, _editor.TextLength - 1));
                var pEnd = _editor.GetPositionFromCharIndex(endIdx);
                int linePitch = Math.Max(18, _editor.Font.Height);
                int coverH = Math.Max(linePitch, (pEnd.Y - p1.Y) + linePitch);
                int x = _editor.Left + Math.Max(0, p1.X - 2);
                int y = _editor.Top + p1.Y;
                int availW = Math.Max(80, Math.Min(_editor.ClientSize.Width - Math.Max(0, p1.X - 2) - 4, _view.ClientSize.Width - x - PAD_X));
                string szKey = string.Join("|", td.Items.Select(t => t.Text).OrderBy(s => s, StringComparer.Ordinal));
                int defaultH = Math.Max(coverH, WidgetTodoCard.MeasureHeight(td.Items.Count));
                int cardW = availW;
                int cardH = defaultH;
                if (!string.IsNullOrEmpty(szKey) && _todoCustomSizes.TryGetValue(szKey, out var customSz))
                {
                    cardW = Math.Max(140, Math.Min(availW, customSz.Width));
                    cardH = Math.Max(defaultH, Math.Min(420, customSz.Height));
                }
                NoteCardHeight(td.LineIdx, p1.Y, cardH, coverH, linePitch);
                if (y + Math.Max(cardH, coverH) < 0 || y > _view.Height) continue;
                var todoMask = new WidgetLineMask(cover) { Bounds = new Rectangle(x, y, availW, Math.Max(cardH, coverH)) };
                _view.Controls.Add(todoMask);
                todoMask.BringToFront();
                _cmdButtons.Add(todoMask);

                var card = new WidgetTodoCard(td.LineIdx, td.Items, _theme, cover, canDel, availW)
                {
                    Bounds = new Rectangle(x, y, cardW, cardH)
                };
                card.ToggleItemRequested += (lIdx, iIdx) => ToggleWidgetTodoItem(lIdx, iIdx);
                card.EditRequested += (lIdx) => OpenTodoEditDialog(lIdx);
                card.DeleteListRequested += (lIdx) => ReplaceWidgetTodoLine(lIdx, "");
                card.ResizeFinished += (_, sz) => { if (!string.IsNullOrEmpty(szKey)) _todoCustomSizes[szKey] = sz; RefreshCardsSoon(); };
                card.FullWidthRequested += _ => { if (!string.IsNullOrEmpty(szKey)) _todoCustomSizes.Remove(szKey); };
                card.DragMoved += (_, midY) =>
                {
                    var (tgt, indY) = FindTargetLineForViewY(midY);
                    _tlDropTargetLine = tgt;
                    _tlDropLineY = indY;
                    _view.Invalidate();
                };
                card.DragFinished += (c, midY) =>
                {
                    var (tgt, _) = FindTargetLineForViewY(midY);
                    _tlDropLineY = -1;
                    _tlDropTargetLine = -1;
                    _view.Invalidate();
                    if (tgt != c.LineIdx) MoveTimelineLine(c.LineIdx, tgt);
                    else RefreshCommandButtons();
                };
                _view.Controls.Add(card);
                _cardTip.SetToolTip(card, _theme.T("cardEditHint", "Click to edit, right-click for full width"));
                card.BringToFront();
                _cmdButtons.Add(card);
            }
            catch { }
        }

        // 2c. /code, /quote, /spoiler and /grid cards over their line and the empty lines reserved under it
        foreach (var bl in ParseWidgetBlocks())
        {
            try
            {
                var p1 = _editor.GetPositionFromCharIndex(Math.Min(bl.lineStart, Math.Max(0, _editor.TextLength - 1)));
                int endIdx = Math.Min(bl.lineStart + Math.Max(0, bl.lineLen - 1), Math.Max(0, _editor.TextLength - 1));
                var pEnd = _editor.GetPositionFromCharIndex(endIdx);
                int linePitch = Math.Max(18, _editor.Font.Height);
                int coverH = Math.Max(linePitch, (pEnd.Y - p1.Y) + linePitch);
                int x = _editor.Left + Math.Max(0, p1.X - 2);
                int y = _editor.Top + p1.Y;
                int availW = Math.Max(80, Math.Min(_editor.ClientSize.Width - Math.Max(0, p1.X - 2) - 4, _view.ClientSize.Width - x - PAD_X));
                bool open = bl.kind == "spoiler" && _spoilerOpen.Contains(bl.text);
                int wantLines = bl.kind switch
                {
                    "grid" => Math.Max(2, Math.Min(10, _gridRows.Count + 1)),
                    "spoiler" => open ? 1 + Math.Max(1, bl.text.Split('\n').Length) : 1,
                    _ => Math.Max(1, bl.text.Split('\n').Length) + (bl.meta.HasCodeHeader ? 1 : 0)
                };
                // never over text: only the line itself and the empty lines reserved under it
                int lines = Math.Max(1, Math.Min(wantLines, 1 + bl.blanks));
                int cardH = Math.Max(linePitch, lines * linePitch);
                if (bl.kind == "sched") cardH = 14 + 19 * Math.Min(14, bl.text.Split('\n').Length); // everything it will do is visible
                if (bl.kind == "spoiler" || bl.meta.HasCodeHeader) cardH = Math.Max(cardH, bl.meta.HeaderHeight + 6);
                int cardW = availW;
                string pollKey = "";
                if (bl.kind == "poll")
                {
                    // a poll shows all its options under each other; a resized poll keeps its size
                    int optCount = Math.Max(1, bl.text.Split('\n').Length - 2);
                    int pollMinH = WidgetBlockCard.MeasurePollHeight(Math.Min(optCount, 2));
                    cardH = WidgetBlockCard.MeasurePollHeight(optCount);
                    pollKey = bl.text.Split('\n')[0];
                    if (_pollCustomSizes.TryGetValue(pollKey, out var ps))
                    {
                        cardW = Math.Max(140, Math.Min(availW, ps.Width));
                        cardH = Math.Max(pollMinH, Math.Min(900, ps.Height));
                    }
                }
                NoteCardHeight(bl.lineIdx, p1.Y, cardH, coverH, linePitch);
                if (y + Math.Max(cardH, coverH) < 0 || y > _view.Height) continue;
                var blMask = new WidgetLineMask(cover) { Bounds = new Rectangle(x, y, availW, Math.Max(cardH, coverH)) };
                _view.Controls.Add(blMask);
                blMask.BringToFront();
                _cmdButtons.Add(blMask);
                var card = new WidgetBlockCard(bl.kind, bl.text, open, _gridRows, _theme, cover, canDel)
                {
                    Meta = bl.meta,
                    Bounds = new Rectangle(x, y, cardW, cardH),
                    MaxWidth = availW,
                    MinHeight = bl.kind == "poll" ? WidgetBlockCard.MeasurePollHeight(Math.Min(Math.Max(1, bl.text.Split('\n').Length - 2), 2)) : 40
                };
                if (bl.kind == "poll")
                {
                    string pk = pollKey;
                    card.ResizeFinished += sz => { _pollCustomSizes[pk] = sz; RefreshCardsSoon(); };
                    card.FullWidthRequested += () => { if (_pollCustomSizes.TryGetValue(pk, out var cur)) _pollCustomSizes[pk] = new Size(availW, cur.Height); };
                }
                int lIdx = bl.lineIdx; string kind = bl.kind, txt = bl.text;
                card.Clicked += pt =>
                {
                    if (kind == "grid") { OpenRequested?.Invoke(this); return; } // the table is edited in the app
                    if (kind == "poll") { if (!_readOnly) { FlushEdit(); CommandPopupRequested?.Invoke(this, "poll", lIdx, ""); } return; }
                    if (kind == "sched") { if (!_readOnly) { FlushEdit(); CommandPopupRequested?.Invoke(this, "sched", lIdx, ""); } return; }
                    // spoiler: its header shows / hides the text; a click on the shown text edits it
                    if (kind == "spoiler" && (!_spoilerOpen.Contains(txt) || pt.Y < 26 || _readOnly))
                    {
                        if (!_spoilerOpen.Remove(txt)) _spoilerOpen.Add(txt);
                        RefreshCommandButtons();
                        return;
                    }
                    if (!_readOnly) OpenBlockEditDialog(lIdx);
                };
                var blMeta = bl.meta;
                card.RunRequested += () => RunWidgetCode(blMeta.Shell, txt, blMeta.Mode);
                card.DeleteRequested += () => ReplaceWidgetTodoLine(lIdx, "");
                _view.Controls.Add(card);
                _cardTip.SetToolTip(card, kind == "poll" ? _theme.T("pollCardHint", "Tap an Option to Vote, Tap the Card for Details") : _theme.T("cardEditHint", "Click to edit, right-click for full width"));
                card.BringToFront();
                _cmdButtons.Add(card);
            }
            catch { }
        }

        // 2c2. /voicenote (/seslinot) and /draw (/çiz) inline cards with drag, resize, right-click full width, playback & editing
        {
            var vdLines = (_editor.Text ?? "").Replace("\r\n", "\n").Split('\n');
            int vdOff = 0;
            // (static patterns: this runs on every key press)
            var vnRx = VoiceLineRx; var drRx = DrawLineRx;
            for (int i = 0; i < vdLines.Length; i++)
            {
                string ln = vdLines[i];
                int lineStart = vdOff;
                vdOff += ln.Length + 1;
                var vm = vnRx.Match(ln);
                if (vm.Success)
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(vm.Groups[1].Value);
                        var root = doc.RootElement;
                        string aid = root.TryGetProperty("id", out var iv) ? iv.GetString() ?? "" : "";
                        if (!string.IsNullOrEmpty(aid))
                        {
                            double dur = root.TryGetProperty("dur", out var dv) && dv.ValueKind == JsonValueKind.Number ? dv.GetDouble() : 0;
                            int[] peaks = root.TryGetProperty("peaks", out var pv) && pv.ValueKind == JsonValueKind.Array
                                ? pv.EnumerateArray().Select(x => x.ValueKind == JsonValueKind.Number ? Math.Clamp((int)Math.Round(x.GetDouble()), 8, 100) : 20).ToArray()
                                : Enumerable.Repeat(22, 40).ToArray();
                            var p1 = _editor.GetPositionFromCharIndex(Math.Min(lineStart, Math.Max(0, _editor.TextLength - 1)));
                            int endIdx = Math.Min(lineStart + Math.Max(0, ln.Length - 1), Math.Max(0, _editor.TextLength - 1));
                            var pEnd = _editor.GetPositionFromCharIndex(endIdx);
                            int linePitch = Math.Max(18, _editor.Font.Height);
                            int coverH = Math.Max(linePitch, (pEnd.Y - p1.Y) + linePitch);
                            int x = _editor.Left + Math.Max(0, p1.X - 2);
                            int y = _editor.Top + p1.Y;
                            int availW = Math.Max(220, Math.Min(_editor.ClientSize.Width - Math.Max(0, p1.X - 2) - 4, _view.ClientSize.Width - x - PAD_X));
                            string szKey = "vn:" + aid;
                            int cardW = Math.Min(availW, 420), cardH = 62;
                            if (_voiceDrawCustomSizes.TryGetValue(szKey, out var csz))
                            {
                                cardW = Math.Clamp(csz.Width, 220, availW);
                                cardH = Math.Clamp(csz.Height, 58, 180);
                            }
                            NoteCardHeight(i, p1.Y, cardH, coverH, linePitch);
                            if (y + Math.Max(cardH, coverH) >= 0 && y <= _view.Height)
                            {
                                var lineMask = new WidgetLineMask(cover) { Bounds = new Rectangle(x, y, availW, Math.Max(cardH, coverH)) };
                                _view.Controls.Add(lineMask);
                                lineMask.BringToFront();
                                _cmdButtons.Add(lineMask);

                                _inlineAssets.TryGetValue(aid, out var dataUrl);
                                var card = new WidgetVoiceCard(i, aid, dur, peaks, dataUrl, _theme, cover, canDel, availW)
                                {
                                    Bounds = new Rectangle(x, y, cardW, cardH)
                                };
                                card.DeleteRequested += (lIdx, delId) =>
                                {
                                    _inlineAssets.Remove(delId);
                                    _voiceDrawCustomSizes.Remove("vn:" + delId);
                                    InlineAssetRequested?.Invoke(this, "delete", delId, "", "", "");
                                    ReplaceWidgetTodoLine(lIdx, "");
                                };
                                card.ResizeFinished += (_, sz) => { _voiceDrawCustomSizes[szKey] = sz; RefreshCardsSoon(); };
                                card.FullWidthRequested += _ => { _voiceDrawCustomSizes.Remove(szKey); RefreshCommandButtons(); };
                                card.DragMoved += (_, midY) =>
                                {
                                    var (tgt, indY) = FindTargetLineForViewY(midY);
                                    _tlDropTargetLine = tgt; _tlDropLineY = indY; _view.Invalidate();
                                };
                                card.DragFinished += (c, midY) =>
                                {
                                    var (tgt, _) = FindTargetLineForViewY(midY);
                                    _tlDropLineY = -1; _tlDropTargetLine = -1; _view.Invalidate();
                                    if (tgt != c.LineIdx) MoveTimelineLine(c.LineIdx, tgt);
                                    else RefreshCommandButtons();
                                };
                                _view.Controls.Add(card);
                                _cardTip.SetToolTip(card, _theme.T("cardWidthHint", "Right-click for full width"));
                                card.BringToFront();
                                _cmdButtons.Add(card);
                            }
                        }
                    }
                    catch { }
                    continue;
                }
                var dm = drRx.Match(ln);
                if (dm.Success)
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(dm.Groups[1].Value);
                        string aid = doc.RootElement.TryGetProperty("id", out var iv) ? iv.GetString() ?? "" : "";
                        if (!string.IsNullOrEmpty(aid))
                        {
                            var p1 = _editor.GetPositionFromCharIndex(Math.Min(lineStart, Math.Max(0, _editor.TextLength - 1)));
                            int endIdx = Math.Min(lineStart + Math.Max(0, ln.Length - 1), Math.Max(0, _editor.TextLength - 1));
                            var pEnd = _editor.GetPositionFromCharIndex(endIdx);
                            int linePitch = Math.Max(18, _editor.Font.Height);
                            int coverH = Math.Max(linePitch, (pEnd.Y - p1.Y) + linePitch);
                            int x = _editor.Left + Math.Max(0, p1.X - 2);
                            int y = _editor.Top + p1.Y;
                            int availW = Math.Max(160, Math.Min(_editor.ClientSize.Width - Math.Max(0, p1.X - 2) - 4, _view.ClientSize.Width - x - PAD_X));
                            string szKey = "dr:" + aid;
                            int cardW = Math.Min(availW, 480), cardH = 180;
                            if (_voiceDrawCustomSizes.TryGetValue(szKey, out var csz))
                            {
                                cardW = Math.Clamp(csz.Width, 160, availW);
                                cardH = Math.Clamp(csz.Height, 90, 520);
                            }
                            NoteCardHeight(i, p1.Y, cardH, coverH, linePitch);
                            if (y + Math.Max(cardH, coverH) >= 0 && y <= _view.Height)
                            {
                                var lineMask = new WidgetLineMask(cover) { Bounds = new Rectangle(x, y, availW, Math.Max(cardH, coverH)) };
                                _view.Controls.Add(lineMask);
                                lineMask.BringToFront();
                                _cmdButtons.Add(lineMask);

                                _inlineAssets.TryGetValue(aid, out var dataUrl);
                                var card = new WidgetDrawCard(i, aid, dataUrl, _theme, cover, canDel, availW)
                                {
                                    Bounds = new Rectangle(x, y, cardW, cardH)
                                };
                                card.EditRequested += (lIdx, editId) =>
                                {
                                    if (_readOnly) return;
                                    FlushEdit();
                                    CommandPopupRequested?.Invoke(this, "draw", lIdx, editId);
                                };
                                card.DeleteRequested += (lIdx, delId) =>
                                {
                                    _inlineAssets.Remove(delId);
                                    _voiceDrawCustomSizes.Remove("dr:" + delId);
                                    InlineAssetRequested?.Invoke(this, "delete", delId, "", "", "");
                                    ReplaceWidgetTodoLine(lIdx, "");
                                };
                                card.ResizeFinished += (_, sz) => { _voiceDrawCustomSizes[szKey] = sz; RefreshCardsSoon(); };
                                card.FullWidthRequested += _ => { _voiceDrawCustomSizes.Remove(szKey); RefreshCommandButtons(); };
                                card.DragMoved += (_, midY) =>
                                {
                                    var (tgt, indY) = FindTargetLineForViewY(midY);
                                    _tlDropTargetLine = tgt; _tlDropLineY = indY; _view.Invalidate();
                                };
                                card.DragFinished += (c, midY) =>
                                {
                                    var (tgt, _) = FindTargetLineForViewY(midY);
                                    _tlDropLineY = -1; _tlDropTargetLine = -1; _view.Invalidate();
                                    if (tgt != c.LineIdx) MoveTimelineLine(c.LineIdx, tgt);
                                    else RefreshCommandButtons();
                                };
                                _view.Controls.Add(card);
                                _cardTip.SetToolTip(card, _theme.T("cardEditHint", "Click to edit, right-click for full width"));
                                card.BringToFront();
                                _cmdButtons.Add(card);
                            }
                        }
                    }
                    catch { }
                }
            }
        }

        // 2d. /calc: "= result" at the end of the line (click copies it), like the app
        {
            var calcLines = (_editor.Text ?? "").Replace("\r\n", "\n").Split('\n');
            int off = 0;
            bool cFence = false;
            for (int i = 0; i < calcLines.Length; i++)
            {
                if (IsFenceLine(calcLines[i])) cFence = !cFence;
                var cm = cFence ? System.Text.RegularExpressions.Match.Empty : CalcLineRx.Match(calcLines[i]);
                if (cm.Success)
                {
                    try
                    {
                        int endIdx = Math.Min(off + Math.Max(0, calcLines[i].Length - 1), Math.Max(0, _editor.TextLength - 1));
                        var pe = _editor.GetPositionFromCharIndex(endIdx);
                        int lineH = Math.Max(18, _editor.Font.Height);
                        var val = EvalCalc(cm.Groups[1].Value);
                        string label = "= " + (val.HasValue ? val.Value.ToString(Math.Abs(val.Value) >= 1e15 ? "G15" : "#,##0.##########", CultureInfo.GetCultureInfo(_theme.Lang == "tr" ? "tr-TR" : "en-US")) : "?");
                        int w = TextRenderer.MeasureText(label, CalcChipFont).Width + 12;
                        int cx = _editor.Left + pe.X + 14, cy = _editor.Top + pe.Y;
                        if (cx + w <= _view.ClientSize.Width && cy >= 0 && cy <= _view.Height)
                        {
                            var chip = new WidgetCalcChip(label, _theme, cover) { CopyText = val.HasValue ? val.Value.ToString("R", CultureInfo.InvariantCulture) : "", Bounds = new Rectangle(cx, cy, w, lineH) };
                            _view.Controls.Add(chip);
                            chip.BringToFront();
                            _cmdButtons.Add(chip);
                        }
                    }
                    catch { }
                }
                off += calcLines[i].Length + 1;
            }
        }

        // 3. /weather pills hiding raw coordinates (with hover top-right × delete) and auto-refreshing every 5 minutes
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
                    int lineH = Math.Max(18, _editor.Font.Height);
                    int coverH = Math.Max(lineH, (pEnd.Y - p1.Y) + lineH);
                    int x = _editor.Left + Math.Max(0, p1.X - 2);
                    int y = _editor.Top + p1.Y;
                    int availW = Math.Max(60, Math.Min(_editor.ClientSize.Width - Math.Max(0, p1.X - 2) + 8, _view.ClientSize.Width - x - PAD_X + 10));
                    if (y + coverH < 0 || y > _view.Height) continue;
                    var cached = WidgetWeatherCache.TryGet(w.lat, w.lon, lang);
                    string shortPlace = (w.place ?? "").Split(',')[0].Trim();
                    string text = !string.IsNullOrEmpty(shortPlace)
                        ? (cached.found ? $"{shortPlace} · {cached.text}" : $"{shortPlace} · …")
                        : (cached.found ? cached.text : "…");
                    var wp = new WidgetWeatherPill(text, cover, _theme.Fore, _theme.Dark, cached.found && cached.bad, lineH, canDel, _theme.CmdOpacity)
                    {
                        Bounds = new Rectangle(x, y, availW, coverH)
                    };
                    var cLat = w.lat; var cLon = w.lon;
                    int capStart = w.lineStart, capEnd = w.lineStart + w.lineLen;
                    Action refreshUi = () =>
                    {
                        if (!IsDisposed && IsHandleCreated)
                            try { BeginInvoke(new Action(() => RefreshCommandButtons(false))); } catch { }
                    };
                    wp.RefreshRequested += () => WidgetWeatherCache.FetchAsync(cLat, cLon, lang, true, refreshUi);
                    wp.DeleteRequested += () => DeleteEditorSpan(capStart, capEnd);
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

        // 4. Standalone http(s):// link lines -> clickable link pill with outer top-right × delete badge
        {
            var lkLines = (_editor.Text ?? "").Replace("\r\n", "\n").Split('\n');
            int lkOff = 0;
            bool fence = false;
            var linkRx = WidgetLinkDetect.LineRx;
            for (int i = 0; i < lkLines.Length; i++)
            {
                string ln = lkLines[i];
                int lineStart = lkOff;
                lkOff += ln.Length + 1;
                if (Regex.IsMatch(ln, @"^\s*(```|~~~)")) { fence = !fence; continue; }
                if (fence) continue;
                var lm = linkRx.Match(ln);
                if (!lm.Success) continue;
                string url = WidgetLinkDetect.Href(lm.Groups[1].Value);
                string label = url;
                try { label = new Uri(url).Host.Replace("www.", "", StringComparison.OrdinalIgnoreCase); } catch { }
                try
                {
                    var p1 = _editor.GetPositionFromCharIndex(Math.Min(lineStart, Math.Max(0, _editor.TextLength - 1)));
                    int endIdx = Math.Min(lineStart + Math.Max(0, ln.Length - 1), Math.Max(0, _editor.TextLength - 1));
                    var pEnd = _editor.GetPositionFromCharIndex(endIdx);
                    int lineH = Math.Max(18, _editor.Font.Height);
                    // Stay inside the link's own line(s): a taller cover would hide the edge of the card above or below
                    int coverH = Math.Max(lineH, (pEnd.Y - p1.Y) + lineH);
                    int x = _editor.Left + Math.Max(0, p1.X - 2);
                    int y = _editor.Top + p1.Y;
                    int availW = Math.Max(80, Math.Min(_editor.ClientSize.Width - Math.Max(0, p1.X - 2) - 2, _view.ClientSize.Width - x - PAD_X));
                    if (y + coverH < 0 || y > _view.Height) continue;
                    var lp = new WidgetLinkPill(label, cover, _theme.Accent, _theme.Dark, lineH, canDel)
                    {
                        Bounds = new Rectangle(x, y, availW, coverH)
                    };
                    string capUrl = url;
                    int capLine = i;
                    lp.OpenRequested += () =>
                    {
                        if (capUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || capUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
                            try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(capUrl) { UseShellExecute = true }); } catch { }
                    };
                    lp.DeleteRequested += () => ReplaceWidgetTodoLine(capLine, "");
                    _view.Controls.Add(lp);
                    lp.BringToFront();
                    _cmdButtons.Add(lp);
                }
                catch { }
            }
        }

        // 4b. Contact number ("👤 Name · +90 …") and location ("📍 Place: 41.0, 28.9") lines from the app's attachment menu:
        // a click asks call / SMS / WhatsApp / Signal, or opens the place on a map
        {
            var acLines = (_editor.Text ?? "").Replace("\r\n", "\n").Split('\n');
            int acOff = 0;
            for (int i = 0; i < acLines.Length; i++)
            {
                string ln = acLines[i];
                int lineStart = acOff;
                acOff += ln.Length + 1;
                var pm = PhoneLineRx.Match(ln);
                var gm = pm.Success ? Match.Empty : GeoLineRx.Match(ln);
                if (!pm.Success && !gm.Success) continue;
                try
                {
                    var p1 = _editor.GetPositionFromCharIndex(Math.Min(lineStart, Math.Max(0, _editor.TextLength - 1)));
                    int lineH = Math.Max(18, _editor.Font.Height);
                    int x = _editor.Left + Math.Max(0, p1.X - 2);
                    int y = _editor.Top + p1.Y;
                    int availW = Math.Max(80, Math.Min(_editor.ClientSize.Width - Math.Max(0, p1.X - 2) - 2, _view.ClientSize.Width - x - PAD_X));
                    if (y + lineH < 0 || y > _view.Height) continue;
                    var pill = new WidgetLinkPill(ln.Trim(), cover, _theme.Accent, _theme.Dark, lineH, canDel, "") { Bounds = new Rectangle(x, y, availW, lineH) };
                    int capLine = i;
                    if (pm.Success)
                    {
                        string phone = pm.Groups[2].Value.Trim();
                        _cardTip.SetToolTip(pill, _theme.T("phoneActionHint", "Call or Message"));
                        pill.OpenRequested += () => ShowPhoneMenu(pill, phone);
                    }
                    else
                    {
                        string q = gm.Groups[3].Value + "," + gm.Groups[4].Value;
                        _cardTip.SetToolTip(pill, _theme.T("geoOpenHint", "Open in Maps"));
                        pill.OpenRequested += () =>
                        {
                            try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("https://www.google.com/maps/search/?api=1&query=" + Uri.EscapeDataString(q)) { UseShellExecute = true }); } catch { }
                        };
                    }
                    pill.DeleteRequested += () => ReplaceWidgetTodoLine(capLine, "");
                    _view.Controls.Add(pill);
                    pill.BringToFront();
                    _cmdButtons.Add(pill);
                }
                catch { }
            }
        }

        // On custom-background widgets (when not actively typing in RichTextBox), each card paints the
        // exact slice of the widget's custom background behind itself so lower Command Transparency
        // reveals the background image instead of a flat solid rectangle (and never reverts to raw /todo text).
        if (HasCustomBg && !_editingCustomBg && _bgComposite != null)
        {
            Action<Graphics, Control> paintBg = (g, ctrl) =>
            {
                if (_bgComposite != null)
                    g.DrawImageUnscaled(_bgComposite, -(_view.Left + ctrl.Left), -(_view.Top + ctrl.Top));
            };
            foreach (var c in _cmdButtons)
            {
                if (c is WidgetTodoCard tc) tc.PaintBackdrop = paintBg;
                else if (c is WidgetBlockCard bc) bc.PaintBackdrop = paintBg;
                else if (c is WidgetTimelineCard tlc) tlc.PaintBackdrop = paintBg;
                else if (c is WidgetCmdPill cp) cp.PaintBackdrop = paintBg;
                else if (c is WidgetWeatherPill wp) wp.PaintBackdrop = paintBg;
                else if (c is WidgetLinkPill lp) lp.PaintBackdrop = paintBg;
                else if (c is WidgetCalcChip cc) cc.PaintBackdrop = paintBg;
            }
        }
    }

    private static readonly Regex PhoneLineRx = new(@"^[ \t\u00A0]*👤[ \t\u00A0]*(?:(.*?)[ \t\u00A0]·[ \t\u00A0]*)?(\+?\d[\d \t().\-]{4,}\d)[ \t\u00A0]*$", RegexOptions.Compiled);
    private static readonly Regex GeoLineRx = new(@"^[ \t\u00A0]*📍[ \t\u00A0]*(.*?):[ \t\u00A0]*(-?\d{1,2}(?:\.\d+)?),[ \t\u00A0]*(-?\d{1,3}(?:\.\d+)?)[ \t\u00A0]*$", RegexOptions.Compiled);

    private void ShowPhoneMenu(Control anchor, string phone)
    {
        bool tr = _theme.Lang == "tr";
        string digits = WidgetPhoneActions.Digits(phone, tr);
        var menu = new ContextMenuStrip { ShowImageMargin = false };
        void Run(string kind)
        {
            if (!WidgetPhoneActions.Run(kind, digits))
                _cardTip.Show(_theme.T("phoneAppMissing", tr ? "Bu cihazda bunu yapabilecek bir uygulama yok." : "No app on this device can do this."), anchor, 0, -24, 2600);
        }
        var call = new ToolStripMenuItem(_theme.T("phoneCall", tr ? "Ara" : "Call"));
        call.Click += (_, _) => Run("call");
        var sms = new ToolStripMenuItem(_theme.T("phoneSms", tr ? "SMS Gönder" : "Send SMS"));
        sms.Click += (_, _) => Run("sms");
        // "Other": open the chat in one of the messengers
        var other = new ToolStripMenuItem(_theme.T("phoneOther", tr ? "Diğer" : "Other"));
        foreach (var m in WidgetPhoneActions.Messengers)
        {
            var kind = m.kind;
            var mi = new ToolStripMenuItem(_theme.T(m.key, tr ? m.tr : m.en));
            mi.Click += (_, _) => Run(kind);
            other.DropDownItems.Add(mi);
        }
        menu.Items.Add(call); menu.Items.Add(sms); menu.Items.Add(other);
        menu.Closed += (_, _) => BeginInvoke(new Action(menu.Dispose));
        menu.Show(anchor, new Point(0, anchor.Height));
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
        if (_readOnly || _missing || !_editor.Focused || _editor.SelectionLength <= 0 || !Visible || _menu.Visible || (Control.MouseButtons & MouseButtons.Left) != 0)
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
            // Only the part of the selection inside the widget counts: text scrolled out of it must not pull the
            // bar to a far place on the screen
            var seen = _view.RectangleToScreen(_view.ClientRectangle);
            if (screenBot.Y <= seen.Top || screenTop.Y >= seen.Bottom) { HideFormatBar(); return; }
            screenTop.Y = Math.Max(screenTop.Y, seen.Top);
            screenBot.Y = Math.Min(screenBot.Y, seen.Bottom);
            var curFont = _editor.SelectionFont ?? _editor.Font;
            var curStyle = curFont?.Style ?? FontStyle.Regular;
            float basePt = Math.Max(4f, _editor.Font.SizeInPoints);
            float curPx = curFont != null ? (_fontPx * (curFont.SizeInPoints / basePt)) : _fontPx;
            SyncOverlineMaskWithEditor();
            bool activeOverline = false;
            if (_overlineMask.Count > 0)
            {
                string curTxt = (_editor.Text ?? "").Replace("\r\n", "\n");
                int end = Math.Min(s1, Math.Min(curTxt.Length, _overlineMask.Count));
                bool anyChar = false, allOn = true;
                for (int k = Math.Max(0, s0); k < end; k++)
                {
                    if (curTxt[k] == '\n' || curTxt[k] == '\r') continue;
                    anyChar = true;
                    if (!_overlineMask[k]) { allOn = false; break; }
                }
                activeOverline = anyChar && allOn;
            }
            _formatBar.UpdateState(_theme.Dark, curStyle, curPx, activeOverline);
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
        if (!IsDisposed && !Disposing) LayoutAll(); // title back to its normal height and place, rows below follow
        _view.Invalidate();
    }

    private List<bool> _overlineMask = new();
    private string _overlineText = "";

    private void SyncOverlineMaskWithEditor()
    {
        string cur = (_editor.Text ?? "").Replace("\r\n", "\n");
        if (cur == _overlineText && _overlineMask.Count == cur.Length) return;
        string prev = _overlineText;
        int oldLen = prev.Length, newLen = cur.Length;
        if (_overlineMask.Count != oldLen)
        {
            _overlineMask = new List<bool>(new bool[newLen]);
            _overlineText = cur;
            _editor.OverlineMask = _overlineMask;
            return;
        }
        int p = 0;
        int minLen = Math.Min(oldLen, newLen);
        while (p < minLen && prev[p] == cur[p]) p++;
        int s = 0;
        while (s < minLen - p && prev[oldLen - 1 - s] == cur[newLen - 1 - s]) s++;
        int insLen = newLen - p - s;
        int delLen = oldLen - p - s;
        bool inherit = insLen > 0 && delLen < oldLen && p > 0 && p - 1 < _overlineMask.Count && _overlineMask[p - 1];
        var next = new List<bool>(newLen);
        for (int i = 0; i < p; i++) next.Add(_overlineMask[i]);
        for (int i = 0; i < insLen; i++)
        {
            char ch = cur[p + i];
            next.Add(inherit && ch != '\n' && ch != '\r');
        }
        for (int i = oldLen - s; i < oldLen; i++) next.Add(_overlineMask[i]);
        _overlineMask = next;
        _overlineText = cur;
        _editor.OverlineMask = _overlineMask;
    }

    private void ToggleSelectionOverline()
    {
        if (_readOnly || _missing) return;
        SyncOverlineMaskWithEditor();
        if (_editor.SelectionLength == 0 && _editor.TextLength > 0) _editor.SelectAll();
        string cur = (_editor.Text ?? "").Replace("\r\n", "\n");
        int s = Math.Max(0, _editor.SelectionStart);
        int end = Math.Min(s + _editor.SelectionLength, Math.Min(cur.Length, _overlineMask.Count));
        if (end <= s) return;
        bool anyChar = false, allOn = true;
        for (int i = s; i < end; i++)
        {
            if (cur[i] == '\n' || cur[i] == '\r') continue;
            anyChar = true;
            if (!_overlineMask[i]) { allOn = false; break; }
        }
        if (!anyChar) return;
        bool turnOn = !allOn;
        for (int i = s; i < end; i++)
            _overlineMask[i] = turnOn && cur[i] != '\n' && cur[i] != '\r';
        _editor.OverlineMask = _overlineMask;
        _editor.Invalidate();
        _view.Invalidate();
        MarkFormatDirty();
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
        SyncOverlineMaskWithEditor();
        if (_editor.SelectionLength == 0 && _editor.TextLength > 0) _editor.SelectAll();
        int s = Math.Max(0, _editor.SelectionStart);
        int end = Math.Min(s + _editor.SelectionLength, _overlineMask.Count);
        for (int i = s; i < end; i++) _overlineMask[i] = false;
        _editor.OverlineMask = _overlineMask;
        _editor.SelectionFont = _editor.Font;
        _editor.SelectionColor = _theme.Fore;
        _editor.Invalidate();
        _view.Invalidate();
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

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct CHARFORMATW
    {
        public int cbSize; public uint dwMask; public uint dwEffects; public int yHeight; public int yOffset; public int crTextColor;
        public byte bCharSet; public byte bPitchAndFamily;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szFaceName;
    }
    [DllImport("user32.dll", EntryPoint = "SendMessageW")]
    private static extern IntPtr SendCharFormat(IntPtr hWnd, int msg, IntPtr wParam, ref CHARFORMATW lParam);

    // True when every character of the selection has the same bold / italic / underline / strike-through, size and
    // colour (RichEdit clears a CFM_* mask bit when the selection is mixed)
    private static bool SelectionIsUniform(RichTextBox box)
    {
        try
        {
            const int EM_GETCHARFORMAT = 0x0400 + 58, SCF_SELECTION = 1;
            const uint need = 0x1u | 0x2u | 0x4u | 0x8u | 0x80000000u | 0x40000000u; // BOLD ITALIC UNDERLINE STRIKEOUT SIZE COLOR
            var cf = new CHARFORMATW { cbSize = Marshal.SizeOf<CHARFORMATW>(), szFaceName = "" };
            SendCharFormat(box.Handle, EM_GETCHARFORMAT, (IntPtr)SCF_SELECTION, ref cf);
            return (cf.dwMask & need) == need;
        }
        catch { return false; }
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
            SyncOverlineMaskWithEditor();
            bool anyOverline = _overlineMask.Any(x => x);

            // Fast path: uniform unformatted text (no colors, no styles, default size).
            // Only when RichEdit itself says bold / italic / underline / strike / size / colour are the SAME on
            // every character: for mixed text SelectionFont still answers with plain "Regular", which made a
            // widget with only bold or italic parts (and no colours) send no formatting at all, so the app's
            // note lost every format the widget had.
            _scanBox.SelectAll();
            var allFont = _scanBox.SelectionFont;
            if (!anyOverline && allFont != null && SelectionIsUniform(_scanBox) && _scanBox.SelectionColor.ToArgb() == defArgb)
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
                int fl = (f.Bold ? 1 : 0) | (f.Italic ? 2 : 0) | (f.Underline ? 4 : 0) | (f.Strikeout ? 8 : 0) | ((i < _overlineMask.Count && _overlineMask[i]) ? 16 : 0);
                // Both Pixel and Point fonts convert cleanly to SizeInPoints at the current screen DPI,
                // preventing the Pixel-vs-Point mismatch that previously shrank text to ~0.75em on every edit.
                // Synthetic 1pt compacting font used on hidden command lines (so they never wrap in narrow widgets) is ignored.
                float em = (f.SizeInPoints <= 2.5f) ? 1f : MathF.Round(Math.Clamp(f.SizeInPoints / basePt, 0.6f, 3f) * 100f) / 100f;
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

    public void SetData(WidgetTheme theme, string? title, string? content, bool missing, bool readOnly, bool useCustomBg = false, WidgetNoteFormat? fmt = null, bool isLocked = false)
    {
        bool wasLocked = _isLocked;
        _isLocked = !missing && isLocked;
        if (!_isLocked)
        {
            _tempUnlocked = false;
            _unlockUnlimited = false;
            _lockAnimActive = false;
            _relockTimer.Stop();
            _lockAnimTimer.Stop();
        }
        else if (_tempUnlocked && (_unlockUnlimited || DateTime.UtcNow < _unlockExpiresAt))
        {
            // Keep showing the temporarily unlocked plaintext until its timer expires; only refresh theme/background
            _theme = theme;
            _useCustomBg = useCustomBg;
            Opacity = Math.Clamp(_theme.Opacity, 0.15, 1.0);
            ModernTrayMenu.SetTheme(_menu, theme.Dark);
            UpdateMenuTexts();
            ApplyDwm();
            EnsureCustomBgComposite();
            EnsureLockedBgCache();
            BackColor = theme.Back;
            _view.BackColor = theme.Back;
            LayoutAll();
            _view.Invalidate();
            Invalidate();
            return;
        }
        else if (!wasLocked && _isLocked)
        {
            _tempUnlocked = false;
        }

        var family = missing || fmt == null ? "Segoe UI" : fmt.ResolveFamily();
        var px = Math.Clamp(theme.FontSize * (missing || fmt == null ? 1f : fmt.Scale), 8f, 72f);
        bool fontChanged = Math.Abs(px - _fontPx) > 0.01f || !string.Equals(family, _fontFamily, StringComparison.OrdinalIgnoreCase);
        _theme = theme;
        _missing = missing;
        _readOnly = missing || readOnly || IsShowingLockedView;
        _useCustomBg = useCustomBg;
        _attachments = (!missing && !IsShowingLockedView && fmt != null && fmt.Attachments != null)
            ? new List<(string name, string kind)>(fmt.Attachments)
            : new List<(string name, string kind)>();
        _inlineAssets = (!missing && !IsShowingLockedView && fmt != null && fmt.InlineAssets != null)
            ? new Dictionary<string, string>(fmt.InlineAssets, StringComparer.Ordinal)
            : new Dictionary<string, string>(StringComparer.Ordinal);
        _pollViews = (!missing && !IsShowingLockedView && fmt != null && fmt.PollViews != null)
            ? new Dictionary<string, string>(fmt.PollViews, StringComparer.Ordinal)
            : new Dictionary<string, string>(StringComparer.Ordinal);
        _reminders = (!missing && !IsShowingLockedView && fmt != null && fmt.Reminders != null)
            ? new List<(string icon, string text, string when, bool urgent)>(fmt.Reminders)
            : new List<(string icon, string text, string when, bool urgent)>();
        _gridRows = (!missing && !IsShowingLockedView && fmt != null) ? fmt.GridRows : new List<string[]>();
        _rawTitle = IsShowingLockedView ? "" : (title ?? "");
        _title = IsShowingLockedView ? "" : (string.IsNullOrWhiteSpace(title) ? theme.LUntitled : title!);
        var text = (missing ? theme.LMissing : (IsShowingLockedView ? "" : (content ?? ""))).Replace("\r\n", "\n");
        Opacity = Math.Clamp(_theme.Opacity, 0.15, 1.0);
        ModernTrayMenu.SetTheme(_menu, theme.Dark);
        UpdateMenuTexts();
        ApplyDwm();
        EnsureCustomBgComposite();
        if (_isLocked) EnsureLockedBgCache();

        if (!HasCustomBg) _editingCustomBg = false;
        bool showEditor = !IsShowingLockedView && !_lockAnimActive && (!HasCustomBg || _editingCustomBg);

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
        if (_editor.Focused && _slashMenu.IsShown) CheckSlashTrigger(); // keep the "/" menu at the caret
        _editor.Invalidate();
        _view.Invalidate();
        Invalidate();
    }

    private static readonly Regex HiddenCardLineRx = new(
        @"^[ \t\u00A0]*(?:/(?:timeline|zamançizelgesi|zamancizelgesi|todo|yapilacak|yapılacak|liste|code|quote|spoiler|voicenote|seslinot|draw|çiz|ciz|çizim|cizim|weather|poll|anket|oylama|scheduledtasks?|zamanlanm[ıi][şs]g[öo]rev)[ \t\u00A0]+.+|" + WidgetLinkDetect.UrlSrc + @")/?[ \t\u00A0]*$",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // Prevent hidden card command lines (e.g. /timeline, /todo, /voicenote, /draw, /weather, standalone URLs)
    // from word-wrapping onto extra ghost lines in narrow widgets, so line spacing matches the main note 1:1.
    private void CompactHiddenCmdLines()
    {
        int total = _editor.TextLength;
        if (total <= 3) return;
        var text = (_editor.Text ?? "").Replace("\r\n", "\n");
        var lines = text.Split('\n');
        int off = 0;
        Font? tiny = null;
        try
        {
            for (int i = 0; i < lines.Length; i++)
            {
                string ln = lines[i];
                int lineStart = off;
                off += ln.Length + 1;
                if (ln.Length > 3 && HiddenCardLineRx.IsMatch(ln))
                {
                    tiny ??= new Font(_fontFamily, 1f, FontStyle.Regular, GraphicsUnit.Point);
                    int s = lineStart + 2;
                    int len = Math.Min(ln.Length - 2, total - s);
                    if (s >= 0 && len > 0)
                    {
                        _editor.Select(s, len);
                        _editor.SelectionFont = tiny;
                    }
                }
            }
        }
        catch { }
        finally { tiny?.Dispose(); }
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
        int selStart = _editor.SelectionStart, selLen = _editor.SelectionLength;
        int total = _editor.TextLength;
        string curTxt = (_editor.Text ?? "").Replace("\r\n", "\n");
        var nextOverline = new List<bool>(new bool[curTxt.Length]);
        if (any || had)
        {
            _editor.SelectAll();
            _editor.SelectionFont = _editor.Font;
            _editor.SelectionColor = fore;
            if (any)
            {
                foreach (var r in fmt!.Styles)
                {
                    if (r.start < 0 || r.len <= 0 || r.start >= total) continue;
                    int segLen = Math.Min(r.len, total - r.start);
                    if ((r.flags & 16) != 0)
                    {
                        int endO = Math.Min(r.start + segLen, nextOverline.Count);
                        for (int k = r.start; k < endO; k++)
                            if (curTxt[k] != '\n' && curTxt[k] != '\r') nextOverline[k] = true;
                    }
                    var style = FontStyle.Regular;
                    if ((r.flags & 1) != 0) style |= FontStyle.Bold;
                    if ((r.flags & 2) != 0) style |= FontStyle.Italic;
                    if ((r.flags & 4) != 0) style |= FontStyle.Underline;
                    if ((r.flags & 8) != 0) style |= FontStyle.Strikeout;
                    float size = Math.Clamp(_fontPx * (r.em > 0 ? Math.Clamp(r.em, 0.6f, 3f) : 1f), 6f, 160f);
                    _editor.Select(r.start, segLen);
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
        }
        _overlineMask = nextOverline;
        _overlineText = curTxt;
        _editor.OverlineMask = _overlineMask;
        CompactHiddenCmdLines();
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
        if ((!_formatted && _cardSpaceSig.Length == 0) || !_editor.IsHandleCreated) return false;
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
            g.ReleaseHdc(hdc);
            hdc = IntPtr.Zero;
            if (_overlineMask.Any(x => x))
                _editor.PaintOverlines(g, r.Left, r.Top, r.Width, r.Height);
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
            _relockTimer.Stop(); _relockTimer.Dispose();
            _lockAnimTimer.Stop(); _lockAnimTimer.Dispose();
            _activeUnlockDlg?.Dispose(); _activeUnlockDlg = null;
            _lockAnimSrc?.Dispose(); _lockAnimSrc = null;
            _lockedBgCache?.Dispose(); _lockedBgCache = null;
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
        SyncOverlineMaskWithEditor();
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
        var baseText = _syncedText.Replace("\r\n", "\n");
        _syncedText = text;
        _formatted = colors.Count > 0 || styles.Count > 0;
        EditRequested?.Invoke(this, text, colors, styles, baseText);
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

    private static string FormatReminderLabel(string icon, string when, string txt)
    {
        var ic = string.IsNullOrWhiteSpace(icon) ? "🔔" : icon;
        if (!string.IsNullOrWhiteSpace(when) && !string.IsNullOrWhiteSpace(txt)) return $"{ic} {when} · {txt}";
        if (!string.IsNullOrWhiteSpace(when)) return $"{ic} {when}";
        return $"{ic} {txt}";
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
            var (icon, txt, when, _) = _reminders[i];
            string full = FormatReminderLabel(icon, when, txt);
            int cw = Math.Min(availW, TextRenderer.MeasureText(full, f, Size.Empty, TextFormatFlags.NoPadding).Width + 16);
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
        // Timelines render inline at their exact line via WidgetTimelineCard inside RefreshCommandButtons
        return 0;
    }

    public void OpenUnlockDialog()
    {
        if (!_isLocked || _tempUnlocked || _lockAnimActive) return;
        if (_activeUnlockDlg != null && !_activeUnlockDlg.IsDisposed) { _activeUnlockDlg.Activate(); return; }
        var dlg = new WidgetUnlockDialog(_theme);
        _activeUnlockDlg = dlg;
        dlg.StartPosition = FormStartPosition.Manual;
        var wa = Screen.FromControl(this).WorkingArea;
        int x = Math.Clamp(Left + (Width - dlg.Width) / 2, wa.Left + 8, Math.Max(wa.Left + 8, wa.Right - dlg.Width - 8));
        int y = Math.Clamp(Top + (Height - dlg.Height) / 2, wa.Top + 8, Math.Max(wa.Top + 8, wa.Bottom - dlg.Height - 8));
        dlg.Location = new Point(x, y);
        dlg.SubmitRequested += (pw, mins) => UnlockRequested?.Invoke(this, pw, mins);
        dlg.FormClosed += (_, _) => { if (ReferenceEquals(_activeUnlockDlg, dlg)) _activeUnlockDlg = null; BeginInvoke(() => { try { dlg.Dispose(); } catch { } }); };
        dlg.Show();
        dlg.Activate();
    }

    public void HandleUnlockResult(bool ok, string? title, string? content, bool readOnly, int minutes, WidgetNoteFormat? fmt, bool unlimited = false, long expiresAtMs = 0)
    {
        if (!ok)
        {
            _activeUnlockDlg?.ShowWrongPassword();
            return;
        }
        _activeUnlockDlg?.CompleteUnlock();
        ApplyUnlockedPlaintext(title, content, readOnly, minutes, fmt, unlimited, expiresAtMs, keepCaret: false);
    }

    public void HandleAppUnlockSync(string? title, string? content, bool readOnly, int minutes, WidgetNoteFormat? fmt, bool unlimited, long expiresAtMs)
    {
        if (!_isLocked) return;
        bool alreadyOpen = _tempUnlocked && !_lockAnimActive;
        if (alreadyOpen && IsUserEditing) return;
        _activeUnlockDlg?.CompleteUnlock();
        ApplyUnlockedPlaintext(title, content, readOnly, minutes, fmt, unlimited, expiresAtMs, keepCaret: alreadyOpen);
    }

    private void ApplyUnlockedPlaintext(string? title, string? content, bool readOnly, int minutes, WidgetNoteFormat? fmt, bool unlimited, long expiresAtMs, bool keepCaret)
    {
        _tempUnlocked = true;
        _unlockUnlimited = unlimited || minutes <= 0;
        _unlockWaitingTyping = false;
        _lockAnimActive = false;
        if (_unlockUnlimited)
        {
            _unlockExpiresAt = DateTime.MaxValue;
            _relockTimer.Stop();
        }
        else if (expiresAtMs > 0)
        {
            _unlockExpiresAt = DateTimeOffset.FromUnixTimeMilliseconds(expiresAtMs).UtcDateTime;
            _relockTimer.Start();
        }
        else
        {
            _unlockExpiresAt = DateTime.UtcNow.AddMinutes(Math.Clamp(minutes, 1, 240));
            _relockTimer.Start();
        }
        _readOnly = readOnly;
        _rawTitle = title ?? "";
        _title = string.IsNullOrWhiteSpace(title) ? _theme.LUntitled : title!;
        var text = (content ?? "").Replace("\r\n", "\n");
        var family = fmt == null ? "Segoe UI" : fmt.ResolveFamily();
        var px = Math.Clamp(_theme.FontSize * (fmt == null ? 1f : fmt.Scale), 8f, 72f);
        int prevSelStart = keepCaret ? _editor.SelectionStart : 0;
        int prevSelLen = keepCaret ? _editor.SelectionLength : 0;
        _settingText = true;
        _editor.ReadOnly = _readOnly;
        _editor.Cursor = _readOnly ? Cursors.Arrow : Cursors.IBeam;
        _editor.Visible = !HasCustomBg || _editingCustomBg;
        if (Math.Abs(_editor.Font.Size - px) > 0.05f || !string.Equals(_editor.Font.Name, family, StringComparison.OrdinalIgnoreCase))
        {
            _fontFamily = family; _fontPx = px;
            var old = _ownedFont;
            var nf = new Font(family, px, FontStyle.Regular, GraphicsUnit.Pixel);
            _editor.Font = nf;
            if (ReferenceEquals(_editor.Font, nf)) { _ownedFont = nf; if (old != null && !ReferenceEquals(old, nf)) old.Dispose(); }
            else nf.Dispose();
        }
        if (!keepCaret || _editor.Text.Replace("\r\n", "\n") != text)
            _editor.Text = text;
        int maxLen = _editor.TextLength;
        _editor.SelectionStart = Math.Clamp(prevSelStart, 0, maxLen);
        _editor.SelectionLength = Math.Clamp(prevSelLen, 0, Math.Max(0, maxLen - _editor.SelectionStart));
        _syncedText = _editor.Text;
        _runsSig = "~";
        ApplyFormatting(fmt, _theme.Fore);
        _settingText = false;
        LayoutAll();
        _editor.Invalidate();
        _view.Invalidate();
        Invalidate();
    }

    public void BeginPixelBlurRelock(bool notifyApp = true)
    {
        if (!_isLocked || _lockAnimActive) return;
        _relockTimer.Stop();
        HideFormatBar();
        _slashMenu.HideNoActivate();
        FlushEdit();
        if (notifyApp) Relocked?.Invoke(this);

        // Snapshot current visible widget before clearing plaintext
        try
        {
            _lockAnimSrc?.Dispose();
            int w = Math.Max(16, _view.ClientSize.Width);
            int h = Math.Max(16, _view.ClientSize.Height);
            var snap = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
            _view.DrawToBitmap(snap, new Rectangle(0, 0, w, h));
            _lockAnimSrc = snap;
        }
        catch { _lockAnimSrc = null; }

        // Immediately wipe sensitive plaintext from controls
        _settingText = true;
        _editor.Text = "";
        _editor.Visible = false;
        _syncedText = "";
        _title = "";
        _rawTitle = "";
        _attachments.Clear();
        _reminders.Clear();
        _timelines.Clear();
        _settingText = false;
        foreach (var b in _cmdButtons) { _view.Controls.Remove(b); b.Dispose(); }
        _cmdButtons.Clear();

        EnsureLockedBgCache();
        _lockAnimActive = true;
        _lockAnimProgress = 0.0;
        _lockAnimTimer.Start();
        _view.Invalidate();
        Invalidate();
    }

    private void EnsureLockedBgCache()
    {
        int w = Math.Max(16, ClientSize.Width);
        int h = Math.Max(16, ClientSize.Height);
        string key = $"{w}x{h}|{_theme.Back.ToArgb()}|{_theme.Accent.ToArgb()}|{_theme.Dark}|{_bgCachedKey}";
        if (_lockedBgCache != null && _lockedBgCacheKey == key) return;
        _lockedBgCache?.Dispose();

        // Build soft blurred frosted surface from custom bg or themed gradient + faint mosaic texture
        using var src = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(src))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            if (HasCustomBg && _bgComposite != null)
            {
                g.DrawImage(_bgComposite, 0, 0, w, h);
            }
            else
            {
                var c1 = _theme.Dark ? WidgetDrawUtil.Mix(_theme.Back, _theme.Accent, 0.16) : WidgetDrawUtil.Mix(_theme.Back, _theme.Accent, 0.12);
                var c2 = _theme.Dark ? WidgetDrawUtil.Mix(_theme.Back, Color.Black, 0.25) : WidgetDrawUtil.Mix(_theme.Back, Color.White, 0.25);
                using var lg = new LinearGradientBrush(new Rectangle(0, 0, w, h), c1, c2, 135f);
                g.FillRectangle(lg, 0, 0, w, h);
                // Soft ambient blobs behind frosted blur
                using var b1 = new SolidBrush(Color.FromArgb(_theme.Dark ? 55 : 42, _theme.Accent));
                g.FillEllipse(b1, -w / 5, -h / 5, w * 3 / 4, h * 3 / 4);
                using var b2 = new SolidBrush(Color.FromArgb(_theme.Dark ? 42 : 30, _theme.Fore));
                g.FillEllipse(b2, w / 3, h / 3, w * 4 / 5, h * 4 / 5);
            }
        }
        // Two-stage downsample/upsample Gaussian-like blur
        int sw = Math.Max(6, w / 14), sh = Math.Max(6, h / 14);
        using var tiny = new Bitmap(sw, sh, PixelFormat.Format32bppPArgb);
        using (var gt = Graphics.FromImage(tiny))
        {
            gt.InterpolationMode = InterpolationMode.HighQualityBilinear;
            gt.DrawImage(src, new Rectangle(0, 0, sw, sh));
        }
        var blurred = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
        using (var gb = Graphics.FromImage(blurred))
        {
            gb.InterpolationMode = InterpolationMode.HighQualityBicubic;
            gb.DrawImage(tiny, new Rectangle(0, 0, w, h));
            using var veil = new SolidBrush(Color.FromArgb(_theme.Dark ? 95 : 115, _theme.Back));
            gb.FillRectangle(veil, 0, 0, w, h);
        }
        _lockedBgCache = blurred;
        _lockedBgCacheKey = key;
    }

    /// <summary>Draws a crisp 5x-sized centered padlock icon (no title, no divider).</summary>
    private void DrawCenteredBigLock(Graphics g, Rectangle area, double opacity = 1.0, double scale = 1.0)
    {
        if (opacity <= 0.01) return;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        int alpha = Math.Clamp((int)Math.Round(opacity * 255), 0, 255);
        float minDim = Math.Min(area.Width, area.Height);
        // Compact centered padlock icon (halved from previous 5x size)
        float iconH = (float)(Math.Clamp(minDim * 0.24f, 22f, 41f) * scale);
        float cx = area.X + area.Width / 2f;
        float cy = area.Y + area.Height / 2f;

        // Soft circular halo behind the centered padlock
        float haloR = iconH * 0.72f;
        int haloAlpha = Math.Clamp((int)Math.Round(opacity * (_hoverLocked ? 64 : 42)), 0, 255);
        using (var hbr = new SolidBrush(Color.FromArgb(haloAlpha, _theme.Accent)))
            g.FillEllipse(hbr, cx - haloR, cy - haloR, haloR * 2f, haloR * 2f);

        float bodyW = iconH * 0.74f;
        float bodyH = iconH * 0.52f;
        float shackleR = bodyW * 0.30f;
        float shackleH = shackleR * 1.65f;
        float totalH = shackleH + bodyH;
        float topY = cy - totalH / 2f;
        float bodyX = cx - bodyW / 2f;
        float bodyY = topY + shackleH;
        float strokeW = Math.Max(2.0f, iconH * 0.092f);

        var lockCol = Color.FromArgb(alpha, _hoverLocked ? _theme.Accent : WidgetDrawUtil.Mix(_theme.Fore, _theme.Accent, 0.45));
        // Shackle arch
        using (var sp = new Pen(lockCol, strokeW) { StartCap = LineCap.Round, EndCap = LineCap.Round })
        {
            float sx = cx - shackleR;
            float sy = topY;
            g.DrawArc(sp, sx, sy, shackleR * 2f, shackleR * 2f, 180, 180);
            g.DrawLine(sp, sx, sy + shackleR, sx, bodyY + 1.5f);
            g.DrawLine(sp, sx + shackleR * 2f, sy + shackleR, sx + shackleR * 2f, bodyY + 1.5f);
        }
        // Rounded body
        var bodyRect = new RectangleF(bodyX, bodyY, bodyW, bodyH);
        using (var bpath = WidgetDrawUtil.RoundedRect(bodyRect, bodyH * 0.24f))
        using (var bfill = new SolidBrush(Color.FromArgb(Math.Clamp((int)Math.Round(opacity * 54), 0, 255), _theme.Accent)))
        using (var bpen = new Pen(lockCol, strokeW))
        {
            g.FillPath(bfill, bpath);
            g.DrawPath(bpen, bpath);
        }
        // Keyhole dot + stem
        float khR = Math.Max(3f, iconH * 0.075f);
        float khY = bodyY + bodyH * 0.42f;
        using (var kbr = new SolidBrush(lockCol))
            g.FillEllipse(kbr, cx - khR, khY - khR, khR * 2f, khR * 2f);
        using (var kp = new Pen(lockCol, Math.Max(2.2f, strokeW * 0.65f)) { StartCap = LineCap.Round, EndCap = LineCap.Round })
            g.DrawLine(kp, cx, khY + khR * 0.4f, cx, bodyY + bodyH * 0.74f);
    }

    private void LayoutAll()
    {
        _view.Bounds = new Rectangle(GRIP, 6, Math.Max(20, ClientSize.Width - GRIP * 2), Math.Max(20, ClientSize.Height - 6 - GRIP));
        if (IsShowingLockedView || _lockAnimActive)
        {
            _titleH = 0; _attH = 0; _remH = 0; _tlH = 0;
            _editor.Visible = false;
            EnsureLockedBgCache();
            RefreshCommandButtons();
            _view.Invalidate();
            Invalidate();
            return;
        }
        // While the title is being renamed it keeps its place (the edit box sits on it); collapsing it moved the
        // reminder / timeline rows up under the box, and they stayed there after the rename
        if (_theme.ShowTitle || _editingTitle)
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
        if (HasCustomBg && !_editor.Visible && !_formatted && _cardSpaceSig.Length == 0)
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
            return Math.Max(Math.Max(lineH, _cardsBottom - first), last - first + lineH + extra);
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
        if (_lockAnimActive)
        {
            double t = Math.Clamp(_lockAnimProgress, 0.0, 1.0);
            double ease = t * t * (3.0 - 2.0 * t); // smoothstep
            int vw = Math.Max(1, _view.ClientSize.Width), vh = Math.Max(1, _view.ClientSize.Height);
            if (_lockAnimSrc != null)
            {
                // Progressive pixelation mosaic (block size 1 -> 26 px) + soft blur crossfade
                int block = Math.Max(1, (int)Math.Round(1 + ease * 25));
                int pw = Math.Max(4, vw / block), ph = Math.Max(4, vh / block);
                using var pix = new Bitmap(pw, ph, PixelFormat.Format32bppPArgb);
                using (var gp = Graphics.FromImage(pix))
                {
                    gp.InterpolationMode = InterpolationMode.Bilinear;
                    gp.DrawImage(_lockAnimSrc, new Rectangle(0, 0, pw, ph));
                }
                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(pix, new Rectangle(0, 0, vw, vh));
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            }
            if (_lockedBgCache != null)
            {
                using var ia = new ImageAttributes();
                ia.SetColorMatrix(new ColorMatrix { Matrix33 = (float)Math.Clamp(ease * 0.96, 0.0, 0.96) });
                g.DrawImage(_lockedBgCache, new Rectangle(0, 0, vw, vh), _view.Left, _view.Top, vw, vh, GraphicsUnit.Pixel, ia);
            }
            double lockOp = Math.Clamp((ease - 0.18) / 0.82, 0.0, 1.0);
            DrawCenteredBigLock(g, _view.ClientRectangle, lockOp, 0.78 + 0.22 * lockOp);
            return;
        }
        if (IsShowingLockedView)
        {
            EnsureLockedBgCache();
            if (_lockedBgCache != null)
                g.DrawImageUnscaled(_lockedBgCache, -_view.Left, -_view.Top);
            else
                g.Clear(_theme.Back);
            DrawCenteredBigLock(g, _view.ClientRectangle, 1.0, 1.0);
            return;
        }
        if (HasCustomBg && _bgComposite != null)
        {
            g.DrawImageUnscaled(_bgComposite, -_view.Left, -_view.Top);
        }
        _countdownRect = Rectangle.Empty;
        if (_isLocked && _tempUnlocked)
        {
            using var iconFont = new Font("Segoe UI Emoji", 10f, FontStyle.Regular, GraphicsUnit.Pixel);
            using var timeFont = new Font("Consolas", 10.5f, FontStyle.Bold, GraphicsUnit.Pixel);
            string timeTxt = "";
            int cw;
            if (_unlockUnlimited)
            {
                cw = 30;
            }
            else
            {
                var rem = _unlockExpiresAt - DateTime.UtcNow;
                if (rem < TimeSpan.Zero) rem = TimeSpan.Zero;
                int totalMins = (int)rem.TotalMinutes;
                timeTxt = $"{totalMins}:{rem.Seconds:D2}";
                // Fixed width measured from monospace template so the pill and icon never shift or clip every second
                string tpl = totalMins >= 100 ? "888:88" : "88:88";
                int timeW = TextRenderer.MeasureText(tpl, timeFont, Size.Empty, TextFormatFlags.NoPadding).Width;
                cw = Math.Max(70, 24 + timeW + 10);
            }
            int ch = 22;
            int cx = Math.Max(PAD_X, _view.ClientSize.Width - PAD_X - cw);
            int cy = Math.Max(2, 4 - _scroll);
            _countdownRect = new Rectangle(cx, cy, cw, ch);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            var baseBg = HasCustomBg ? _bgAvgColor : _theme.Back;
            bool expiredRed = !_unlockUnlimited && (_unlockWaitingTyping || DateTime.UtcNow >= _unlockExpiresAt);
            var pillAccent = expiredRed ? Color.FromArgb(239, 68, 68) : _theme.Accent;
            using (var cpath = WidgetDrawUtil.RoundedRect(new RectangleF(cx + 0.5f, cy + 0.5f, cw - 1f, ch - 1f), (ch - 1f) / 2f))
            using (var cbr = new SolidBrush(WidgetDrawUtil.Mix(baseBg, pillAccent, 0.22)))
            using (var cpen = new Pen(WidgetDrawUtil.Mix(baseBg, pillAccent, 0.55), 1f))
            {
                g.FillPath(cbr, cpath);
                g.DrawPath(cpen, cpath);
            }
            if (_unlockUnlimited)
            {
                TextRenderer.DrawText(g, "🔓", iconFont, _countdownRect, pillAccent,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            }
            else
            {
                var iconRect = new Rectangle(cx + 6, cy, 16, ch);
                var timeRect = new Rectangle(cx + 22, cy, cw - 28, ch);
                TextRenderer.DrawText(g, "🔓", iconFont, iconRect, pillAccent,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
                TextRenderer.DrawText(g, timeTxt, timeFont, timeRect, pillAccent,
                    TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            }
        }
        if (_theme.ShowTitle || _editingTitle)
        {
            int y = 4 - _scroll;
            if (y + _titleH >= 0)
            {
                using var tf = TitleFont();
                int th = TextRenderer.MeasureText("Ag", tf).Height;
                int titleMaxW = Math.Max(20, _view.ClientSize.Width - PAD_X * 2 - (_countdownRect.Width > 0 ? _countdownRect.Width + 6 : 0));
                if (!_editingTitle) // (the edit box shows the title while renaming)
                    TextRenderer.DrawText(g, _title, tf, new Rectangle(PAD_X, y, titleMaxW, th), _theme.Fore,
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
                    var (icon, txt, when, urgent) = _reminders[i];
                    var accent = urgent ? Color.FromArgb(239, 68, 68) : _theme.Accent;
                    using var bgBr = new SolidBrush(WidgetDrawUtil.Mix(baseBg, accent, urgent ? 0.24 : 0.16));
                    using var bdPen = new Pen(WidgetDrawUtil.Mix(baseBg, accent, 0.55), 1f);
                    using (var path = WidgetDrawUtil.RoundedRect(new RectangleF(dr.X, dr.Y, dr.Width - 1, dr.Height - 1), dr.Height / 2f))
                    {
                        g.FillPath(bgBr, path);
                        g.DrawPath(bdPen, path);
                    }
                    string full = FormatReminderLabel(icon, when, txt);
                    TextRenderer.DrawText(g, full, rf, new Rectangle(dr.X + 8, dr.Y, dr.Width - 14, dr.Height), _theme.Fore,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
                }
            }
        }
        if (_tlDropLineY >= 0 && !_missing)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int lx = PAD_X + _gutterW;
            int lw = Math.Max(40, _view.ClientSize.Width - lx - PAD_X);
            using var dp = new Pen(_theme.Accent, 2f);
            using var db = new SolidBrush(_theme.Accent);
            g.DrawLine(dp, lx, _tlDropLineY, lx + lw, _tlDropLineY);
            g.FillEllipse(db, lx - 3, _tlDropLineY - 3, 6, 6);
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
                        : (tl.Warn ? WidgetDrawUtil.Mix(baseBg, tl.AccentColor, 0.10) : (_theme.Dark ? WidgetDrawUtil.Mix(baseBg, Color.White, 0.05 * _theme.CmdOpacity) : WidgetDrawUtil.Mix(baseBg, Color.Black, 0.03 * _theme.CmdOpacity)));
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

                    // Top-right hover × delete badge on timeline cards
                    if (i == _hoverTlIdx && !_readOnly)
                    {
                        var delR = new RectangleF(dr.Right - 14.5f, dr.Y + 1.5f, 13f, 13f);
                        WidgetCmdPill.DrawDeleteBadge(g, delR, baseBg, _hoverTlDel);
                    }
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
        if (IsShowingLockedView || _lockAnimActive)
        {
            EnsureLockedBgCache();
            if (_lockedBgCache != null) g.DrawImageUnscaled(_lockedBgCache, 0, 0);
            else g.Clear(_theme.Back);
            return;
        }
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

    private void OnViewportMouseMove(object? sender, MouseEventArgs e)
    {
        if (IsShowingLockedView)
        {
            if (_lockedPressActive && (Control.MouseButtons & MouseButtons.Left) != 0)
            {
                var cur = Cursor.Position;
                if (Math.Abs(cur.X - _lockedPressScreen.X) > 5 || Math.Abs(cur.Y - _lockedPressScreen.Y) > 5)
                {
                    _lockedDragged = true;
                    _lockedPressActive = false;
                    NativeMethods.ReleaseCapture();
                    NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN, (IntPtr)NativeMethods.HTCAPTION, IntPtr.Zero);
                    return;
                }
            }
            bool h = _view.ClientRectangle.Contains(e.Location);
            _view.Cursor = Cursors.Hand;
            if (h != _hoverLocked) { _hoverLocked = h; _view.Invalidate(); }
            return;
        }
        if (_titlePressActive && (Control.MouseButtons & MouseButtons.Left) != 0)
        {
            var cur = Cursor.Position;
            if (Math.Abs(cur.X - _titlePressScreen.X) > 5 || Math.Abs(cur.Y - _titlePressScreen.Y) > 5)
            {
                _titleDragged = true;
                _titlePressActive = false;
                NativeMethods.ReleaseCapture();
                NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN, (IntPtr)NativeMethods.HTCAPTION, IntPtr.Zero);
                return;
            }
        }
        if (_countdownRect.Width > 0 && _countdownRect.Contains(e.Location))
        {
            _view.Cursor = Cursors.Hand;
            return;
        }
        bool overEditableTitle = _theme.ShowTitle && !_readOnly && !_missing && !_editingTitle && e.Y >= 0 && e.Y < _titleH - _scroll;
        int nextTl = -1;
        bool nextDel = false;
        if (!_missing && _timelines.Count > 0 && _tlRects.Count == _timelines.Count)
        {
            int tlBaseY = _titleH + _attH + _remH - _scroll;
            for (int i = 0; i < _tlRects.Count; i++)
            {
                var r = _tlRects[i];
                var dr = new Rectangle(r.X, tlBaseY + r.Y, r.Width, r.Height);
                if (dr.Contains(e.Location))
                {
                    nextTl = i;
                    var delR = new RectangleF(dr.Right - 16f, dr.Y, 16f, 16f);
                    nextDel = !_readOnly && delR.Contains(e.Location);
                    break;
                }
            }
        }
        _view.Cursor = nextTl >= 0 ? Cursors.Hand : (overEditableTitle ? Cursors.IBeam : Cursors.Default);
        if (nextTl != _hoverTlIdx || nextDel != _hoverTlDel)
        {
            _hoverTlIdx = nextTl;
            _hoverTlDel = nextDel;
            _view.Invalidate();
        }
    }

    private void OnViewportMouseDown(object? sender, MouseEventArgs e)
    {
        if (IsShowingLockedView)
        {
            if (e.Button == MouseButtons.Left)
            {
                _lockedPressActive = true;
                _lockedDragged = false;
                _lockedPressScreen = Cursor.Position;
            }
            return;
        }
        if (_lockAnimActive) return;
        if (e.Button == MouseButtons.Left && _countdownRect.Width > 0 && _countdownRect.Contains(e.Location))
        {
            BeginPixelBlurRelock();
            return;
        }
        if (e.Button == MouseButtons.Left && !_missing && _timelines.Count > 0 && _tlRects.Count == _timelines.Count)
        {
            int tlBaseY = _titleH + _attH + _remH - _scroll;
            for (int i = 0; i < _tlRects.Count; i++)
            {
                var r = _tlRects[i];
                var dr = new Rectangle(r.X, tlBaseY + r.Y, r.Width, r.Height);
                if (dr.Contains(e.Location))
                {
                    var delR = new RectangleF(dr.Right - 16f, dr.Y, 16f, 16f);
                    if (!_readOnly && delR.Contains(e.Location))
                        DeleteTimelineItem(_timelines[i]);
                    else if (!_readOnly)
                        OpenTimelineEditDialog(_timelines[i].LineIdx);
                    return;
                }
            }
        }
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
        if (e.Button == MouseButtons.Left && _theme.ShowTitle && !_readOnly && !_missing && !_editingTitle && e.Y >= 0 && e.Y < _titleH - _scroll)
        {
            _titlePressActive = true;
            _titleDragged = false;
            _titlePressScreen = Cursor.Position;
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

    private void OnViewportMouseUp(object? sender, MouseEventArgs e)
    {
        if (IsShowingLockedView && e.Button == MouseButtons.Left)
        {
            bool shouldOpen = _lockedPressActive && !_lockedDragged;
            _lockedPressActive = false;
            _lockedDragged = false;
            if (shouldOpen) OpenUnlockDialog();
            return;
        }
        if (_titlePressActive && e.Button == MouseButtons.Left)
        {
            bool shouldEdit = _titlePressActive && !_titleDragged;
            _titlePressActive = false;
            _titleDragged = false;
            if (shouldEdit && _theme.ShowTitle && !_readOnly && !_missing && !_editingTitle)
                BeginTitleEdit();
        }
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
        if ((m.Msg == NativeMethods.WM_MOVING || m.Msg == NativeMethods.WM_SIZING) && m.LParam != IntPtr.Zero)
        {
            base.WndProc(ref m);
            try
            {
                var rc = System.Runtime.InteropServices.Marshal.PtrToStructure<NativeMethods.RECT>(m.LParam);
                if (m.Msg == NativeMethods.WM_MOVING) WidgetSnap.SnapMove(this, ref rc);
                else WidgetSnap.SnapSize(this, (int)m.WParam, ref rc);
                System.Runtime.InteropServices.Marshal.StructureToPtr(rc, m.LParam, false);
                m.Result = (IntPtr)1;
            }
            catch { }
            return;
        }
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

/// <summary>Finds web addresses the same way as the app: http(s)://…, www.…, or a bare domain with a known ending
/// (google.com, site.com.tr/page). File names such as app.js or readme.md are not addresses.</summary>
internal static class WidgetLinkDetect
{
    private const string Tlds =
        "com|net|org|store|shop|online|tech|dev|app|co|io|ai|website|blog|me|in|tr|de|es|fr|us|ca|uk|eu|info|biz|" +
        "xyz|site|club|live|tv|gg|nl|it|ru|pl|be|ch|at|se|no|dk|fi|pt|gr|cz|ro|hu|ie|jp|cn|kr|au|nz|br|mx|ar|cl|za|ua|az|" +
        "kz|il|ae|sa|qa|eg|ma|sg|hk|tw|vn|th|ph|pk|bd|lk|space|cloud|studio|design|agency|digital|news|edu|gov|mil|" +
        "academy|software|solutions|services|company|global|ly|fm|gl|ms|xn--[a-z0-9-]+";
    private static string SortedTlds => string.Join("|", Tlds.Split('|').Distinct().OrderByDescending(s => s.Length));
    public static readonly string UrlSrc =
        @"https?://[^\s<>""']*[^\s<>""'.,;:!?)\]}]|(?<![\w@./:\\\-​])(?:www\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:" +
        SortedTlds + @")(?::\d{2,5})?(?![\w-])(?:[/?#][^\s<>""']*[^\s<>""'.,;:!?)\]}])?";
    public static readonly Regex LineRx = new(@"^[ \t]*(" + UrlSrc + @")/?[ \t]*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    public static string Href(string raw) => raw.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || raw.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ? raw : "https://" + raw;
}

/// <summary>Magnetic widget edges: while a widget is dragged or resized it snaps to the screen edges and to other
/// widgets, and it can never be pushed past the screen edge (so cards and command pills are never cut off).</summary>
internal static class WidgetSnap
{
    private static int Threshold(Form f) => Math.Max(10, (int)Math.Round(16 * (f.DeviceDpi > 0 ? f.DeviceDpi : 96) / 96.0));

    private static IEnumerable<Rectangle> OtherWidgets(Form self)
    {
        foreach (Form f in Application.OpenForms)
        {
            if (f == self || f is not NoteWidgetForm || !f.Visible || f.IsDisposed || f.WindowState != FormWindowState.Normal) continue;
            yield return f.Bounds;
        }
    }

    private static bool Overlap(int a1, int a2, int b1, int b2, int slack) => a1 < b2 + slack && b1 < a2 + slack;

    /// <summary>Best snap offset for an edge position (smallest move within the threshold), or 0.</summary>
    private static int Best(int pos, IEnumerable<int> targets, int t)
    {
        int best = 0, bestAbs = t + 1;
        foreach (var tg in targets)
        {
            int d = tg - pos;
            if (Math.Abs(d) < bestAbs) { bestAbs = Math.Abs(d); best = d; }
        }
        return bestAbs <= t ? best : 0;
    }

    public static void SnapMove(Form self, ref NativeMethods.RECT rc)
    {
        int w = rc.Right - rc.Left, h = rc.Bottom - rc.Top, t = Threshold(self);
        var wa = Screen.FromPoint(Cursor.Position).WorkingArea;
        var others = OtherWidgets(self).ToList();

        var leftT = new List<int> { wa.Left };
        var rightT = new List<int> { wa.Right };
        var topT = new List<int> { wa.Top };
        var bottomT = new List<int> { wa.Bottom };
        foreach (var o in others)
        {
            if (Overlap(rc.Top, rc.Bottom, o.Top, o.Bottom, t)) { leftT.Add(o.Right); leftT.Add(o.Left); rightT.Add(o.Left); rightT.Add(o.Right); }
            if (Overlap(rc.Left, rc.Right, o.Left, o.Right, t)) { topT.Add(o.Bottom); topT.Add(o.Top); bottomT.Add(o.Top); bottomT.Add(o.Bottom); }
        }
        int dxL = Best(rc.Left, leftT, t), dxR = Best(rc.Right, rightT, t);
        int dx = dxL != 0 && (dxR == 0 || Math.Abs(dxL) <= Math.Abs(dxR)) ? dxL : dxR;
        int dyT = Best(rc.Top, topT, t), dyB = Best(rc.Bottom, bottomT, t);
        int dy = dyT != 0 && (dyB == 0 || Math.Abs(dyT) <= Math.Abs(dyB)) ? dyT : dyB;

        int x = rc.Left + dx, y = rc.Top + dy;
        if (w <= wa.Width) x = Math.Clamp(x, wa.Left, wa.Right - w);
        if (h <= wa.Height) y = Math.Clamp(y, wa.Top, wa.Bottom - h);
        rc.Left = x; rc.Top = y; rc.Right = x + w; rc.Bottom = y + h;
    }

    public static void SnapSize(Form self, int edge, ref NativeMethods.RECT rc)
    {
        int t = Threshold(self);
        var wa = Screen.FromPoint(new Point((rc.Left + rc.Right) / 2, (rc.Top + rc.Bottom) / 2)).WorkingArea;
        var others = OtherWidgets(self).ToList();
        int minW = Math.Max(1, self.MinimumSize.Width), minH = Math.Max(1, self.MinimumSize.Height);
        bool left = edge == NativeMethods.WMSZ_LEFT || edge == NativeMethods.WMSZ_TOPLEFT || edge == NativeMethods.WMSZ_BOTTOMLEFT;
        bool right = edge == NativeMethods.WMSZ_RIGHT || edge == NativeMethods.WMSZ_TOPRIGHT || edge == NativeMethods.WMSZ_BOTTOMRIGHT;
        bool top = edge == NativeMethods.WMSZ_TOP || edge == NativeMethods.WMSZ_TOPLEFT || edge == NativeMethods.WMSZ_TOPRIGHT;
        bool bottom = edge == NativeMethods.WMSZ_BOTTOM || edge == NativeMethods.WMSZ_BOTTOMLEFT || edge == NativeMethods.WMSZ_BOTTOMRIGHT;

        var xs = new List<int> { wa.Left, wa.Right };
        var ys = new List<int> { wa.Top, wa.Bottom };
        foreach (var o in others)
        {
            if (Overlap(rc.Top, rc.Bottom, o.Top, o.Bottom, t)) { xs.Add(o.Left); xs.Add(o.Right); }
            if (Overlap(rc.Left, rc.Right, o.Left, o.Right, t)) { ys.Add(o.Top); ys.Add(o.Bottom); }
        }
        if (left) { rc.Left += Best(rc.Left, xs, t); rc.Left = Math.Min(Math.Max(rc.Left, wa.Left), rc.Right - minW); }
        if (right) { rc.Right += Best(rc.Right, xs, t); rc.Right = Math.Max(Math.Min(rc.Right, wa.Right), rc.Left + minW); }
        if (top) { rc.Top += Best(rc.Top, ys, t); rc.Top = Math.Min(Math.Max(rc.Top, wa.Top), rc.Bottom - minH); }
        if (bottom) { rc.Bottom += Best(rc.Bottom, ys, t); rc.Bottom = Math.Max(Math.Min(rc.Bottom, wa.Bottom), rc.Top + minH); }
    }
}

/// <summary>Owns widget windows and their layout file (%LOCALAPPDATA%\ByteNotes\Widgets.json — ids & positions only, never note content).</summary>
internal sealed class NoteWidgetManager
{
    private readonly string _appDataRoot;
    private readonly string _file;
    private readonly List<WidgetRecord> _records = new();
    private readonly Dictionary<string, NoteWidgetForm> _forms = new();
    private readonly Dictionary<string, (string title, string content, bool missing, bool locked, bool readOnly, bool useCustomBg, string color, string bgStyle, string customBgB64, double? customBgOp)> _notes = new();
    private readonly Dictionary<string, WidgetNoteFormat> _runs = new();
    private WidgetTheme _theme = new();
    private readonly System.Windows.Forms.Timer _saveTimer = new() { Interval = 600 };

    public event Action<string>? OpenNote;          // noteId
    public event Action<string>? PickNote;          // widgetId
    public event Action<string>? NewNoteFor;        // widgetId: create a note and show it in this widget
    public event Action? NeedSync;
    public event Action<string, string, string, List<object[]>, List<object[]>, string>? EditNote;  // widgetId, noteId, content, runs, styles, text the edit started from
    public event Action<string, string, string, string, string, string>? InlineAssetChanged; // noteId, action, id, name, mimeType, dataUrl
    public event Action<string, string>? RenameNote; // noteId, new title
    public event Action<string, string, string, int, string>? CommandPopup; // widgetId, noteId, kind, lineIdx, extra
    public event Action<string, string>? SearchNote;  // noteId, query: "/search …" + Enter in a widget
    public event Action<string, string, string, int>? UnlockRequested; // widgetId, noteId, password, minutes
    public event Action<string>? WidgetRelocked; // widgetId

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

    public void FocusWidget(string widgetId)
    {
        if (string.IsNullOrEmpty(widgetId)) return;
        if (_forms.TryGetValue(widgetId, out var f) && !f.IsDisposed)
        {
            try
            {
                if (f.WindowState == FormWindowState.Minimized) f.WindowState = FormWindowState.Normal;
                f.BringToFront();
                f.Activate();
            }
            catch { }
        }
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
        f.EditRequested += (w, text, colors, styles, baseText) =>
        {
            var nid = w.Record.NoteId;
            if (string.IsNullOrEmpty(nid)) return;
            if (_notes.TryGetValue(nid, out var cur) && !cur.locked)
            {
                _notes[nid] = (cur.title, text, cur.missing, cur.locked, cur.readOnly, cur.useCustomBg, cur.color, cur.bgStyle, cur.customBgB64, cur.customBgOp);
                var nextFmt = new WidgetNoteFormat();
                // everything that is not the text formatting stays as the app sent it (attachments, reminders, table …)
                if (_runs.TryGetValue(nid, out var fm))
                {
                    nextFmt.Families = fm.Families; nextFmt.Scale = fm.Scale;
                    nextFmt.Attachments = new List<(string, string)>(fm.Attachments);
                    nextFmt.InlineAssets = new Dictionary<string, string>(fm.InlineAssets, StringComparer.Ordinal);
                    nextFmt.PollViews = new Dictionary<string, string>(fm.PollViews, StringComparer.Ordinal);
                    nextFmt.Reminders = new List<(string, string, string, bool)>(fm.Reminders);
                    nextFmt.GridRows = fm.GridRows;
                    nextFmt.ShowLineNumbers = fm.ShowLineNumbers; nextFmt.LineRuleStyle = fm.LineRuleStyle;
                }
                foreach (var r in colors) nextFmt.Colors.Add(((int)r[0], (int)r[1], (string)r[2]));
                foreach (var r in styles) nextFmt.Styles.Add(((int)r[0], (int)r[1], (int)r[2], Convert.ToSingle(r[3])));
                _runs[nid] = nextFmt;
                foreach (var other in _forms.Values) if (!ReferenceEquals(other, w) && other.Record.NoteId == nid) Apply(other);
            }
            EditNote?.Invoke(w.Record.Id, nid, text, colors, styles, baseText);
        };
        f.InlineAssetRequested += (w, action, id, name, mimeType, dataUrl) =>
        {
            var nid = w.Record.NoteId;
            if (string.IsNullOrEmpty(nid) || string.IsNullOrEmpty(id)) return;
            if (_runs.TryGetValue(nid, out var fm))
            {
                if (action == "delete") fm.InlineAssets.Remove(id);
                else if (action == "save" && !string.IsNullOrEmpty(dataUrl)) fm.InlineAssets[id] = dataUrl;
            }
            InlineAssetChanged?.Invoke(nid, action, id, name, mimeType, dataUrl);
        };
        f.CommandPopupRequested += (w, kind, lineIdx, extra) =>
        {
            if (!string.IsNullOrEmpty(w.Record.NoteId))
                CommandPopup?.Invoke(w.Record.Id, w.Record.NoteId, kind, lineIdx, extra);
        };
        f.SearchRequested += (w, q) => { if (!string.IsNullOrEmpty(w.Record.NoteId)) SearchNote?.Invoke(w.Record.NoteId, q); };
        f.RenameRequested += (w, title) =>
        {
            var nid = w.Record.NoteId;
            if (string.IsNullOrEmpty(nid)) return;
            if (_notes.TryGetValue(nid, out var cur)) _notes[nid] = (title, cur.content, cur.missing, cur.locked, cur.readOnly, cur.useCustomBg, cur.color, cur.bgStyle, cur.customBgB64, cur.customBgOp);
            foreach (var other in _forms.Values) if (!ReferenceEquals(other, w) && other.Record.NoteId == nid) Apply(other);
            RenameNote?.Invoke(nid, title);
        };
        f.UnlockRequested += (w, pw, mins) =>
        {
            if (!string.IsNullOrEmpty(w.Record.NoteId)) UnlockRequested?.Invoke(w.Record.Id, w.Record.NoteId, pw, mins);
        };
        f.Relocked += w => WidgetRelocked?.Invoke(w.Record.Id);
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
                if (_runs.TryGetValue(f.Record.NoteId, out var rr))
                {
                    if (!f.Record.ShowLineNumbersOverride.HasValue && rr.ShowLineNumbers.HasValue)
                        th.ShowLineNumbers = rr.ShowLineNumbers.Value;
                    if (string.IsNullOrEmpty(f.Record.LineRuleStyleOverride) && !string.IsNullOrEmpty(rr.LineRuleStyle))
                        th.LineRuleStyle = rr.LineRuleStyle;
                    if (!f.Record.CmdOpacityOverride.HasValue && rr.CmdOpacity.HasValue)
                        th = th.WithCmdOpacity(rr.CmdOpacity.Value);
                }
                f.SetData(th, n.title, n.content, n.missing, n.readOnly, n.useCustomBg, _runs.TryGetValue(f.Record.NoteId, out var rr2) ? rr2 : null, n.locked);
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
        var existing = _records.FirstOrDefault(r => r.NoteId == noteId);
        if (existing != null)
        {
            EnsureForm(existing);
            NeedSync?.Invoke();
            return existing.Id;
        }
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

    public bool RemoveByNoteId(string noteId)
    {
        var matches = _records.Where(r => r.NoteId == noteId).Select(r => r.Id).ToList();
        if (matches.Count == 0) return false;
        foreach (var wid in matches) Remove(wid);
        return true;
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
        // tell the app which notes still have a widget (its right-click menu shows "Add as widget" again)
        NeedSync?.Invoke();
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
                bool locked = n.TryGetProperty("locked", out var lk) && lk.ValueKind == JsonValueKind.True;
                bool readOnly = n.TryGetProperty("readOnly", out var ro) && ro.ValueKind == JsonValueKind.True;
                bool useCustomBg = n.TryGetProperty("useCustomBg", out var ucb) && ucb.ValueKind == JsonValueKind.True;
                string color = n.TryGetProperty("color", out var col) && col.ValueKind == JsonValueKind.String ? col.GetString() ?? "" : "";
                string bgStyle = n.TryGetProperty("bgStyle", out var nbs) && nbs.ValueKind == JsonValueKind.String ? nbs.GetString() ?? "" : "";
                string customBgB64 = n.TryGetProperty("customBgBase64", out var ncb) && ncb.ValueKind == JsonValueKind.String ? ncb.GetString() ?? "" : "";
                double? customBgOp = (n.TryGetProperty("customBgOpacity", out var nco) && nco.ValueKind == JsonValueKind.Number && nco.TryGetDouble(out var ncop)) ? ncop : null;
                _notes[id] = (n.TryGetProperty("title", out var t) ? t.GetString() ?? "" : "",
                              n.TryGetProperty("content", out var c) ? c.GetString() ?? "" : "", missing, locked, readOnly, useCustomBg, color, bgStyle, customBgB64, customBgOp);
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
                if (n.TryGetProperty("showLineNumbers", out var nsln) && (nsln.ValueKind == JsonValueKind.True || nsln.ValueKind == JsonValueKind.False))
                    fmt.ShowLineNumbers = nsln.ValueKind == JsonValueKind.True;
                if (n.TryGetProperty("lineRuleStyle", out var nlrs) && nlrs.ValueKind == JsonValueKind.String && nlrs.GetString() is string nlrsStr && !string.IsNullOrWhiteSpace(nlrsStr))
                    fmt.LineRuleStyle = nlrsStr;
                if (n.TryGetProperty("cmdOpacity", out var ncmo) && ncmo.ValueKind == JsonValueKind.Number && ncmo.TryGetDouble(out var ncmop))
                    fmt.CmdOpacity = Math.Clamp(ncmop, 0.0, 1.0);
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
                if (n.TryGetProperty("pollViews", out var pvs) && pvs.ValueKind == JsonValueKind.Object)
                {
                    foreach (var prop in pvs.EnumerateObject())
                    {
                        if (prop.Value.ValueKind == JsonValueKind.String && prop.Value.GetString() is string pvText && !string.IsNullOrEmpty(pvText))
                            fmt.PollViews[prop.Name] = pvText;
                    }
                }
                if (n.TryGetProperty("inlineAssets", out var ina) && ina.ValueKind == JsonValueKind.Object)
                {
                    foreach (var prop in ina.EnumerateObject())
                    {
                        if (prop.Value.ValueKind == JsonValueKind.String && prop.Value.GetString() is string ds && !string.IsNullOrEmpty(ds))
                            fmt.InlineAssets[prop.Name] = ds;
                    }
                }
                if (n.TryGetProperty("grid", out var gra) && gra.ValueKind == JsonValueKind.Array)
                {
                    foreach (var row in gra.EnumerateArray())
                    {
                        if (row.ValueKind != JsonValueKind.Array) continue;
                        fmt.GridRows.Add(row.EnumerateArray().Select(c => c.ValueKind == JsonValueKind.String ? c.GetString() ?? "" : c.ToString()).ToArray());
                    }
                }
                if (n.TryGetProperty("reminders", out var rma) && rma.ValueKind == JsonValueKind.Array)
                {
                    foreach (var rm in rma.EnumerateArray())
                    {
                        if (rm.ValueKind != JsonValueKind.Object) continue;
                        var ic = rm.TryGetProperty("icon", out var iv) ? iv.GetString() ?? "🔔" : "🔔";
                        var tx = rm.TryGetProperty("text", out var tv) ? tv.GetString() ?? "" : "";
                        var wh = rm.TryGetProperty("when", out var wv) ? wv.GetString() ?? "" : "";
                        var urg = rm.TryGetProperty("urgent", out var uv) && uv.ValueKind == JsonValueKind.True;
                        if (!string.IsNullOrWhiteSpace(wh) || !string.IsNullOrWhiteSpace(tx)) fmt.Reminders.Add((ic, tx, wh, urg));
                    }
                }
                _runs[id] = fmt;
            }
        }
        foreach (var f in _forms.Values) Apply(f);
    }

    private static WidgetNoteFormat ParseUnlockFormat(JsonElement payload)
    {
        var fmt = new WidgetNoteFormat();
        if (payload.TryGetProperty("runs", out var ra) && ra.ValueKind == JsonValueKind.Array)
        {
            foreach (var r in ra.EnumerateArray())
            {
                if (r.ValueKind != JsonValueKind.Array || r.GetArrayLength() < 3) continue;
                try { fmt.Colors.Add((r[0].GetInt32(), r[1].GetInt32(), r[2].GetString() ?? "")); } catch { }
            }
        }
        if (payload.TryGetProperty("styles", out var sa) && sa.ValueKind == JsonValueKind.Array)
        {
            foreach (var r in sa.EnumerateArray())
            {
                if (r.ValueKind != JsonValueKind.Array || r.GetArrayLength() < 4) continue;
                try { fmt.Styles.Add((r[0].GetInt32(), r[1].GetInt32(), r[2].GetInt32(), (float)r[3].GetDouble())); } catch { }
            }
        }
        if (payload.TryGetProperty("fontFamilies", out var fa) && fa.ValueKind == JsonValueKind.Array)
            fmt.Families = fa.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString() ?? "").Where(s => s.Length > 0).ToArray();
        if (payload.TryGetProperty("fontScale", out var fsc) && fsc.TryGetDouble(out var sc)) fmt.Scale = (float)Math.Clamp(sc, 0.5, 3.0);
        return fmt;
    }

    public void ApplyUnlockResult(JsonElement payload)
    {
        try
        {
            var wid = payload.TryGetProperty("widgetId", out var wi) ? wi.GetString() ?? "" : "";
            if (string.IsNullOrEmpty(wid) || !_forms.TryGetValue(wid, out var form)) return;
            bool ok = payload.TryGetProperty("ok", out var okp) && okp.ValueKind == JsonValueKind.True;
            if (!ok)
            {
                form.HandleUnlockResult(false, null, null, true, 0, null);
                return;
            }
            var title = payload.TryGetProperty("title", out var tp) ? tp.GetString() ?? "" : "";
            var content = payload.TryGetProperty("content", out var cp) ? cp.GetString() ?? "" : "";
            bool readOnly = payload.TryGetProperty("readOnly", out var ro) && ro.ValueKind == JsonValueKind.True;
            int mins = payload.TryGetProperty("minutes", out var mp) && mp.TryGetInt32(out var mv) ? mv : 5;
            bool unlimited = (payload.TryGetProperty("unlimited", out var up) && up.ValueKind == JsonValueKind.True) || mins <= 0;
            long expMs = payload.TryGetProperty("expiresAtMs", out var ep) && ep.TryGetInt64(out var ev) ? ev : 0;
            form.HandleUnlockResult(true, title, content, readOnly, mins, ParseUnlockFormat(payload), unlimited, expMs);
        }
        catch { }
    }

    public void ApplyAppUnlockSync(JsonElement payload)
    {
        try
        {
            var nid = payload.TryGetProperty("noteId", out var np) ? np.GetString() ?? "" : "";
            if (string.IsNullOrEmpty(nid)) return;
            var title = payload.TryGetProperty("title", out var tp) ? tp.GetString() ?? "" : "";
            var content = payload.TryGetProperty("content", out var cp) ? cp.GetString() ?? "" : "";
            bool readOnly = payload.TryGetProperty("readOnly", out var ro) && ro.ValueKind == JsonValueKind.True;
            int mins = payload.TryGetProperty("minutes", out var mp) && mp.TryGetInt32(out var mv) ? mv : 0;
            bool unlimited = (payload.TryGetProperty("unlimited", out var up) && up.ValueKind == JsonValueKind.True) || mins <= 0;
            long expMs = payload.TryGetProperty("expiresAtMs", out var ep) && ep.TryGetInt64(out var ev) ? ev : 0;
            var fmt = ParseUnlockFormat(payload);
            foreach (var form in _forms.Values)
            {
                if (string.Equals(form.Record.NoteId, nid, StringComparison.Ordinal))
                    form.HandleAppUnlockSync(title, content, readOnly, mins, fmt, unlimited, expMs);
            }
        }
        catch { }
    }

    public void ApplyAppRelockSync(JsonElement payload)
    {
        try
        {
            var nid = payload.TryGetProperty("noteId", out var np) ? np.GetString() ?? "" : "";
            if (string.IsNullOrEmpty(nid)) return;
            foreach (var form in _forms.Values)
            {
                if (string.Equals(form.Record.NoteId, nid, StringComparison.Ordinal))
                    form.BeginPixelBlurRelock(notifyApp: false);
            }
        }
        catch { }
    }

    public void CloseAll()
    {
        foreach (var f in _forms.Values.ToList()) { try { f.Close(); } catch { } }
        _forms.Clear();
    }

    /// <summary>"Reset all data": no widget may survive, neither its window nor its record (the same note ids come
    /// back from Drive after signing in again, and a leftover record made the app think the note still had a widget).
    /// The caller deletes Widgets.json afterwards; the pending save is cancelled so it cannot write the file again.</summary>
    public void ResetAll()
    {
        _saveTimer.Stop();
        CloseAll();
        _records.Clear();
        _notes.Clear();
        _runs.Clear();
        NeedSync?.Invoke();
    }

    /// <summary>Before an update: hand pending widget edits to the app now; the widgets stay open.</summary>
    public void FlushEdits()
    {
        foreach (var f in _forms.Values.ToList()) { try { f.FlushPendingEdit(); } catch { } }
    }

    /// <summary>Quitting: hand pending widget edits and layout changes to the app, then hide the widgets at once.</summary>
    public void HideAllForExit()
    {
        if (_saveTimer.Enabled) { _saveTimer.Stop(); Save(); }
        foreach (var f in _forms.Values.ToList()) { try { f.FlushPendingEdit(); f.Hide(); } catch { } }
    }

    /// <summary>User reopened the app while a background exit flush was still running: bring widgets back.</summary>
    public void RestoreAfterCancelledExit()
    {
        foreach (var f in _forms.Values.ToList()) { try { if (!f.IsDisposed && !f.Visible) f.Show(); } catch { } }
    }
}
