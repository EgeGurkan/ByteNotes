using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Windows.Forms;

namespace ByteNotes;

/// <summary>Theme + labels pushed from the web layer (follows the app theme unless customized in Settings).</summary>
internal sealed class WidgetTheme
{
    public bool Dark = true;
    public Color Back = Color.FromArgb(30, 34, 41);
    public Color Fore = Color.FromArgb(232, 237, 243);
    public Color Muted = Color.FromArgb(154, 164, 178);
    public Color Border = Color.FromArgb(52, 58, 68);
    public double Opacity = 0.85;
    public float FontSize = 15f;
    public bool ShowTitle = true;
    public string BgStyle = "acrylic";
    public string CustomBgBase64 = "";
    public double CustomBgOpacity = 0.45;
    public string LOpen = "Open Note", LChange = "Change Note…", LNew = "New Note", LOnTop = "Always on Top", LClose = "Remove Widget",
        LMissing = "This note was deleted or is not available.", LUntitled = "Untitled";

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

    public static WidgetTheme FromJson(JsonElement payload)
    {
        var t = new WidgetTheme();
        if (payload.TryGetProperty("theme", out var th) && th.ValueKind == JsonValueKind.Object)
        {
            t.Dark = !th.TryGetProperty("dark", out var d) || d.ValueKind != JsonValueKind.False;
            t.Back = Hex(th, "bg", t.Back);
            t.Fore = Hex(th, "fg", t.Fore);
            t.Muted = Hex(th, "muted", t.Muted);
            t.Border = Hex(th, "border", t.Border);
            if (th.TryGetProperty("opacity", out var op) && op.TryGetDouble(out var o)) t.Opacity = Math.Clamp(o, 0.4, 1.0);
            if (th.TryGetProperty("fontSize", out var fs) && fs.TryGetDouble(out var f)) t.FontSize = (float)Math.Clamp(f, 10, 24);
            if (th.TryGetProperty("showTitle", out var st)) t.ShowTitle = st.ValueKind != JsonValueKind.False;
            if (th.TryGetProperty("bgStyle", out var bs) && bs.GetString() is string bstr) t.BgStyle = bstr;
            if (th.TryGetProperty("customBgBase64", out var cb) && cb.GetString() is string cstr) t.CustomBgBase64 = cstr;
            if (th.TryGetProperty("customBgOpacity", out var co) && co.TryGetDouble(out var cop)) t.CustomBgOpacity = Math.Clamp(cop, 0.05, 1.0);
        }
        if (payload.TryGetProperty("labels", out var lb) && lb.ValueKind == JsonValueKind.Object)
        {
            string L(string k, string fb) => lb.TryGetProperty(k, out var v) && v.GetString() is string s && s.Length > 0 ? s : fb;
            t.LOpen = L("open", t.LOpen); t.LChange = L("change", t.LChange); t.LNew = L("newNote", t.LNew); t.LOnTop = L("onTop", t.LOnTop);
            t.LClose = L("close", t.LClose); t.LMissing = L("missing", t.LMissing); t.LUntitled = L("untitled", t.LUntitled);
        }
        return t;
    }
}

/// <summary>How the note looks in the app: colour runs, style runs (bold/italic/underline/strike + size), its font.</summary>
internal sealed class WidgetNoteFormat
{
    public List<(int start, int len, string color)> Colors = new();
    public List<(int start, int len, int flags, float em)> Styles = new();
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
}

/// <summary>Plain-text, borderless RichTextBox that never shows its own scrollbars (the widget scrolls it).</summary>
internal sealed class WidgetEditor : RichTextBox
{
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
        HideSelection = true;
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        // Keep the note plain text: paste only the text part of the clipboard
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

/// <summary>Borderless, rounded, draggable/resizable desktop window that shows one note and lets you edit it.
/// The title scrolls away with the text; double-click the title (or the empty frame) to open the note in the app.</summary>
internal sealed class NoteWidgetForm : Form
{
    private const int GRIP = 8;
    private const int PAD_X = 6;          // editor inset inside the viewport
    private const int WM_NCLBUTTONDBLCLK = 0x00A3;
    public WidgetRecord Record { get; }
    private WidgetTheme _theme = new();
    private string _title = "";
    private bool _missing, _readOnly, _settingText, _useCustomBg, _editingCustomBg;
    private int _scroll, _titleH, _contentH;
    private DateTime _lastLocalEdit = DateTime.MinValue;
    private bool _dirty;
    private string _syncedText = "";
    private string _runsSig = "";
    private string _fontFamily = "Segoe UI";
    private float _fontPx = 15f;
    private bool _formatted;
    private Font? _ownedFont;
    private string _bgCachedB64 = "";
    private double _bgCachedOpacity = -1;
    private Color _bgCachedBack = Color.Empty;
    private Image? _bgSrcImage;
    private Bitmap? _bgComposite;
    private Color _bgAvgColor = Color.FromArgb(30, 34, 41);
    private readonly WidgetViewport _view = new();
    private readonly WidgetEditor _editor = new();
    private readonly System.Windows.Forms.Timer _editTimer = new() { Interval = 700 };
    private readonly ContextMenuStrip _menu = new();
    private readonly ToolStripMenuItem _miOpen = new(), _miChange = new(), _miNew = new(), _miTop = new(), _miClose = new();

    private bool HasCustomBg => _bgComposite != null && (_useCustomBg || _theme.BgStyle == "custom");

    public event Action<NoteWidgetForm>? OpenRequested, ChangeRequested, NewRequested, CloseRequested, LayoutChangedByUser;
    public event Action<NoteWidgetForm, string>? EditRequested;

    public NoteWidgetForm(WidgetRecord rec)
    {
        Record = rec;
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

        _miOpen.Click += (_, _) => OpenRequested?.Invoke(this);
        _miChange.Click += (_, _) => ChangeRequested?.Invoke(this);
        _miNew.Click += (_, _) => NewRequested?.Invoke(this);
        _miTop.Click += (_, _) => { TopMost = !TopMost; Record.TopMost = TopMost; UpdateMenuTexts(); LayoutChangedByUser?.Invoke(this); };
        _miClose.Click += (_, _) => CloseRequested?.Invoke(this);
        _menu.Items.AddRange(new ToolStripItem[] { _miOpen, _miChange, _miNew, new ToolStripSeparator(), _miTop, new ToolStripSeparator(), _miClose });
        ModernTrayMenu.Apply(_menu, true);
        ContextMenuStrip = _menu;
        UpdateMenuTexts();

        _view.ContextMenuStrip = _menu;
        _view.PaintTitle = PaintTitle;
        _view.MouseDown += OnViewportMouseDown;
        _view.MouseWheel += (_, e) => ScrollBy(-e.Delta);
        _editor.ContextMenuStrip = _menu;
        _editor.MouseWheel += (_, e) => ScrollBy(-e.Delta);
        _editor.ContentsResized += (_, _) => LayoutEditor();
        _editor.SelectionChanged += (_, _) => { if (!_settingText) EnsureCaretVisible(); };
        _editor.TextChanged += (_, _) => OnEditorTextChanged();
        _editor.LostFocus += (_, _) =>
        {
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
        _view.Controls.Add(_editor);
        Controls.Add(_view);

        ResizeEnd += (_, _) => SaveBounds();
        Move += (_, _) => { if (Visible) SaveBounds(); };
        Resize += (_, _) => { EnsureCustomBgComposite(); LayoutAll(); };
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
        _miTop.Text = (TopMost ? "✓  " : "") + _theme.LOnTop;
        _miClose.Text = _theme.LClose;
    }

    /// <summary>True while the user is typing here, so incoming refreshes must not overwrite the text.</summary>
    private bool IsUserEditing => _dirty || (_editor.Focused && (DateTime.UtcNow - _lastLocalEdit).TotalSeconds < 3);

    public void SetData(WidgetTheme theme, string? title, string? content, bool missing, bool readOnly, bool useCustomBg = false, WidgetNoteFormat? fmt = null)
    {
        var family = missing || fmt == null ? "Segoe UI" : fmt.ResolveFamily();
        var px = Math.Clamp(theme.FontSize * (missing || fmt == null ? 1f : fmt.Scale), 8f, 72f);
        bool fontChanged = Math.Abs(px - _fontPx) > 0.01f || family != _fontFamily || theme.ShowTitle != _theme.ShowTitle;
        _theme = theme;
        _missing = missing;
        _readOnly = missing || readOnly;
        _useCustomBg = useCustomBg;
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
        _editor.BackColor = HasCustomBg ? _bgAvgColor : theme.Back;
        _editor.ForeColor = missing ? theme.Muted : theme.Fore;
        _editor.ReadOnly = _readOnly;
        _editor.Cursor = _readOnly ? Cursors.Arrow : Cursors.IBeam;
        _editor.Visible = showEditor;
        if (fontChanged || _editor.Font.Size != px || _editor.Font.Name != family)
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
        if (!IsUserEditing && _editor.Text != text)
        {
            int sel = Math.Min(_editor.SelectionStart, text.Length);
            _editor.Text = text;
            _editor.SelectionStart = sel;
            _editor.SelectionLength = 0;
        }
        if (!IsUserEditing) _syncedText = _editor.Text;
        if (!IsUserEditing) ApplyFormatting(missing ? null : fmt, missing ? theme.Muted : theme.Fore);
        _settingText = false;
        LayoutAll();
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
        bool want = (_useCustomBg || _theme.BgStyle == "custom") && !string.IsNullOrEmpty(_theme.CustomBgBase64);
        if (!want)
        {
            _bgComposite?.Dispose(); _bgComposite = null;
            _bgSrcImage?.Dispose(); _bgSrcImage = null;
            _bgCachedB64 = "";
            return;
        }

        bool b64Changed = _theme.CustomBgBase64 != _bgCachedB64;
        if (b64Changed)
        {
            _bgSrcImage?.Dispose(); _bgSrcImage = null;
            _bgCachedB64 = _theme.CustomBgBase64;
            try
            {
                var bytes = Convert.FromBase64String(_bgCachedB64);
                using var ms = new MemoryStream(bytes);
                using var tmp = Image.FromStream(ms);
                _bgSrcImage = new Bitmap(tmp);
            }
            catch
            {
                _bgSrcImage = null;
            }
        }

        if (_bgSrcImage == null)
        {
            _bgComposite?.Dispose(); _bgComposite = null;
            return;
        }

        int w = Math.Max(1, ClientSize.Width);
        int h = Math.Max(1, ClientSize.Height);
        if (!b64Changed && _bgComposite != null && _bgComposite.Width == w && _bgComposite.Height == h &&
            Math.Abs(_bgCachedOpacity - _theme.CustomBgOpacity) < 0.005 && _bgCachedBack == _theme.Back)
        {
            return;
        }

        _bgComposite?.Dispose();
        var bmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(bmp))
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
        _bgAvgColor = samples > 0 ? Color.FromArgb((int)(sumR / samples), (int)(sumG / samples), (int)(sumB / samples)) : _theme.Back;
        _bgComposite = bmp;
        _bgCachedOpacity = _theme.CustomBgOpacity;
        _bgCachedBack = _theme.Back;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _bgComposite?.Dispose(); _bgComposite = null;
            _bgSrcImage?.Dispose(); _bgSrcImage = null;
        }
        base.Dispose(disposing);
    }

    private void OnEditorTextChanged()
    {
        if (_settingText || _readOnly) return;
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
        if (text == _syncedText) return;
        _syncedText = text;
        EditRequested?.Invoke(this, text);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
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

    private void LayoutAll()
    {
        _view.Bounds = new Rectangle(GRIP, 6, Math.Max(20, ClientSize.Width - GRIP * 2), Math.Max(20, ClientSize.Height - 6 - GRIP));
        if (_theme.ShowTitle)
        {
            using var tf = TitleFont();
            _titleH = 4 + TextRenderer.MeasureText("Ag", tf).Height + 13; // title + divider + gap
        }
        else _titleH = 4;
        LayoutEditor();
    }

    private int MaxScroll => Math.Max(0, _titleH + _contentH + 8 - _view.ClientSize.Height);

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
        int w = Math.Max(10, _view.ClientSize.Width - PAD_X * 2);
        if (_editor.Width != w) _editor.Width = w;
        _contentH = MeasureContentHeight();
        // Editor is always taller than its text (plus slack for the line being typed) and fills the empty area below it,
        // so it never scrolls itself; the widget scrolls title + text together.
        int lineH = _editor.Font.Height;
        int h = Math.Max(_contentH + lineH * 2, _view.ClientSize.Height - _titleH + _scroll);
        var b = new Rectangle(PAD_X, _titleH - _scroll, w, h);
        if (_editor.Bounds != b) _editor.Bounds = b;
        _view.Invalidate();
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
        if (_theme.ShowTitle)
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
        if (HasCustomBg && !_editingCustomBg)
        {
            int bodyY = _titleH - _scroll;
            int bodyW = Math.Max(10, _view.ClientSize.Width - PAD_X * 2);
            int bodyH = Math.Max(10, _view.ClientSize.Height - bodyY);
            if (!DrawFormattedText(g, new Rectangle(PAD_X, bodyY, bodyW, bodyH)))
                TextRenderer.DrawText(g, _editor.Text ?? "", _editor.Font, new Rectangle(PAD_X, bodyY, bodyW, bodyH), _missing ? _theme.Muted : _theme.Fore,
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
        if (e.Button == MouseButtons.Left && HasCustomBg && !_readOnly && e.Clicks == 1 && e.Y >= _titleH - _scroll)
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
    private readonly string _file;
    private readonly List<WidgetRecord> _records = new();
    private readonly Dictionary<string, NoteWidgetForm> _forms = new();
    private readonly Dictionary<string, (string title, string content, bool missing, bool readOnly, bool useCustomBg, string color)> _notes = new();
    private readonly Dictionary<string, WidgetNoteFormat> _runs = new();
    private WidgetTheme _theme = new();
    private readonly System.Windows.Forms.Timer _saveTimer = new() { Interval = 600 };

    public event Action<string>? OpenNote;          // noteId
    public event Action<string>? PickNote;          // widgetId
    public event Action<string>? NewNoteFor;        // widgetId: create a note and show it in this widget
    public event Action? NeedSync;
    public event Action<string, string>? EditNote;  // noteId, new plain-text content

    public NoteWidgetManager(string appDataRoot)
    {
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
        var f = new NoteWidgetForm(rec);
        f.OpenRequested += w => { if (!string.IsNullOrEmpty(w.Record.NoteId)) OpenNote?.Invoke(w.Record.NoteId); };
        f.ChangeRequested += w => PickNote?.Invoke(w.Record.Id);
        f.NewRequested += w => NewNoteFor?.Invoke(w.Record.Id);
        f.CloseRequested += w => Remove(w.Record.Id);
        f.EditRequested += (w, text) =>
        {
            var nid = w.Record.NoteId;
            if (string.IsNullOrEmpty(nid)) return;
            if (_notes.TryGetValue(nid, out var cur)) _notes[nid] = (cur.title, text, cur.missing, cur.readOnly, cur.useCustomBg, cur.color);
            // Edited in the widget: the run positions belong to the old text (the font stays)
            if (_runs.TryGetValue(nid, out var fm)) _runs[nid] = new WidgetNoteFormat { Families = fm.Families, Scale = fm.Scale };
            // Other widgets showing the same note follow the edit right away
            foreach (var other in _forms.Values) if (!ReferenceEquals(other, w) && other.Record.NoteId == nid) Apply(other);
            EditNote?.Invoke(nid, text);
        };
        f.LayoutChangedByUser += _ => { _saveTimer.Stop(); _saveTimer.Start(); };
        _forms[rec.Id] = f;
        Apply(f);
        f.Show();
    }

    private void Apply(NoteWidgetForm f)
    {
        try
        {
            if (_notes.TryGetValue(f.Record.NoteId, out var n)) f.SetData(n.missing ? _theme : _theme.WithTint(n.color), n.title, n.content, n.missing, n.readOnly, n.useCustomBg, _runs.TryGetValue(f.Record.NoteId, out var rr) ? rr : null);
            else f.SetData(_theme, "", "…", false, true, false);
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
                _notes[id] = (n.TryGetProperty("title", out var t) ? t.GetString() ?? "" : "",
                              n.TryGetProperty("content", out var c) ? c.GetString() ?? "" : "", missing, readOnly, useCustomBg, color);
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
