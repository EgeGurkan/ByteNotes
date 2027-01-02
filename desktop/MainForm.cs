using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace ByteNotes;

/// <summary>When a window of this app (the desktop widgets; the main page is a browser with its own input) was last
/// clicked, scrolled or typed in. An update waits for a pause.</summary>
internal sealed class NativeUseFilter : IMessageFilter
{
    public static long LastTick;
    public NativeUseFilter() { LastTick = Environment.TickCount64; }
    public bool PreFilterMessage(ref Message m)
    {
        // key down, mouse buttons down (client and title bar), wheel
        if (m.Msg is 0x0100 or 0x0104 or 0x0201 or 0x0204 or 0x0207 or 0x00A1 or 0x00A4 or 0x020A) LastTick = Environment.TickCount64;
        return false;
    }
}

public sealed class MainForm : Form
{
    private const int HOTKEY_ID = 0xB7E1;
    private const int RESIZE_BORDER = 7;
    private const string ProgId = "ByteNotes.File";

    private readonly WebView2 _webView = new();
    private readonly NotifyIcon _trayIcon = new();
    private Icon? _trayIconHandle;
    private readonly ContextMenuStrip _trayMenu = new();
    private readonly ToolStripMenuItem _miShowHide = new("Byte Notes");
    private readonly ToolStripMenuItem _miNewNote = new("New Note");
    private readonly ToolStripMenuItem _miSyncNow = new("Sync Now");
    private readonly ToolStripMenuItem _miSettings = new("Settings");
    private readonly ToolStripMenuItem _miExit = new("Exit");
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(35) };
    // Link previews: addresses come from notes (also shared ones), so only machines on the open internet are contacted.
    // Checked on the real IP of every connection, which also covers redirects and names that point into the home network.
    private readonly HttpClient _publicHttp = new(new SocketsHttpHandler
    {
        UseProxy = false,
        UseCookies = false,
        MaxAutomaticRedirections = 5,
        ConnectCallback = async (ctx, ct) =>
        {
            foreach (var ip in await Dns.GetHostAddressesAsync(ctx.DnsEndPoint.Host, ct))
            {
                if (!IsPublicAddress(ip)) continue;
                var s = new Socket(ip.AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                try { await s.ConnectAsync(ip, ctx.DnsEndPoint.Port, ct); return new NetworkStream(s, ownsSocket: true); }
                catch (SocketException) { s.Dispose(); }
                catch { s.Dispose(); throw; }
            }
            throw new HttpRequestException("Address is not on the public internet.");
        }
    }) { Timeout = TimeSpan.FromSeconds(20) };
    internal static bool IsPublicAddress(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        var b = ip.GetAddressBytes();
        if (b.Length == 16) return (b[0] & 0xE0) == 0x20; // global unicast only
        return !(b[0] is 0 or 10 or 127 or >= 224 || (b[0] == 100 && b[1] is >= 64 and <= 127) || (b[0] == 169 && b[1] == 254)
            || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168) || (b[0] == 198 && b[1] is 18 or 19));
    }
    private readonly CancellationTokenSource _pipeCts = new();
    private readonly List<string> _pendingStartupFiles = new();
    // Files opened from an archive: path -> archive entry key (see Program.ArchiveKeyPrefix)
    private readonly Dictionary<string, string> _archiveKeys = new(StringComparer.OrdinalIgnoreCase);

    private readonly string _appDataRoot;
    private readonly string _settingsFile;
    private readonly string _windowStateFile;
    private readonly string _tempDir;
    private readonly string _syncCacheDir;
    private readonly string _notesDir;
    private readonly string _xlsxFile;
    private readonly string _mediaDir;
    private readonly string _attachmentsDir;
    private Rectangle _lastNormalBounds = new(0, 0, 1080, 720);
    private bool _windowStateReady;
    private System.Windows.Forms.Timer? _windowStateSaveTimer;
    private bool _trayEnabled = true;
    private string _closeBehavior = "tray";      // "tray" | "exit"
    private string _minimizeBehavior = "taskbar"; // "taskbar" | "tray"
    private bool _startHiddenInTray;
    private bool _allowVisible = true;
    private bool _forceExit;
    private bool _exitFlushStarted;
    private System.Windows.Forms.Timer? _exitFallbackTimer;
    private System.Windows.Forms.Timer? _autoUpdateTimer;
    private readonly SemaphoreSlim _saveStateLock = new(1, 1);
    private bool _hotkeyRegistered;
    private bool _webReady;
    private NoteWidgetManager? _widgets;

    public MainForm(string[]? startupArgs = null)
    {
        Text = "Byte Notes";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1080, 720);
        MinimumSize = new Size(560, 420);
        BackColor = Color.FromArgb(24, 28, 34);
        DoubleBuffered = true;
        _http.DefaultRequestHeaders.UserAgent.ParseAdd("ByteNotes-Desktop/1.0");

        _appDataRoot = Program.DataDirOverride ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ByteNotes");
        _settingsFile = Path.Combine(_appDataRoot, "Settings.json");
        _windowStateFile = Path.Combine(_appDataRoot, "WindowState.json");
        _tempDir = Path.Combine(_appDataRoot, "Temp");
        // 3.7.2: synced and shared notes are cached for good (shown at once on start, then synced);
        // the cache is removed only on sign-out, "switch to local without keeping" and reset.
        _syncCacheDir = Path.Combine(_appDataRoot, "SyncCache");
        _notesDir = Path.Combine(_appDataRoot, "Notes");
        _xlsxFile = Path.Combine(_notesDir, "Notes.xlsx");
        _mediaDir = Path.Combine(_notesDir, "Media");
        _attachmentsDir = Path.Combine(_notesDir, "Attachments");
        EnsureAppDataDirs();
        RestoreWindowState();
        try
        {
            // Older versions kept the cache in Temp\sync_display_cache (deleted on exit): move a leftover one over
            var legacyCache = Path.Combine(_tempDir, "sync_display_cache", "cache.json");
            var newCache = Path.Combine(_syncCacheDir, "cache.json");
            if (File.Exists(legacyCache) && !File.Exists(newCache)) { Directory.CreateDirectory(_syncCacheDir); File.Move(legacyCache, newCache); }
            var legacyDir = Path.Combine(_tempDir, "sync_display_cache");
            if (Directory.Exists(legacyDir)) Directory.Delete(legacyDir, recursive: true);
        }
        catch { }

        if (startupArgs != null)
        {
            string? startupKey = null;
            foreach (var arg in startupArgs)
            {
                var k = Program.DecodeArchiveKey(arg);
                if (k != null) { startupKey = k; continue; }
                if (string.Equals(arg, "--tray", StringComparison.OrdinalIgnoreCase))
                {
                    _startHiddenInTray = true;
                    _allowVisible = false;
                }
                else if (string.Equals(arg, "--minimized", StringComparison.OrdinalIgnoreCase))
                {
                    WindowState = FormWindowState.Minimized;
                }
                else if (ReminderToast.ParseLink(arg) != null) _pendingReminderLink = arg;
                else if (!string.IsNullOrWhiteSpace(arg) && File.Exists(arg))
                {
                    _pendingStartupFiles.Add(Path.GetFullPath(arg));
                    if (startupKey != null) _archiveKeys[Path.GetFullPath(arg)] = startupKey;
                    startupKey = null;
                }
            }
        }

        Icon = LoadEmbeddedIcon();
        SetupTray();
        ReminderToast.Register(_appDataRoot, Icon);
        ReminderToast.WatchCenter(() => { if (_webReady) DispatchToWeb("reminderCenterOpened", new { }); });

        _webView.Dock = DockStyle.Fill;
        Controls.Add(_webView);

        Load += async (_, _) => await InitializeAsync();
        Shown += (_, _) => { _windowStateReady = true; if (WindowState == FormWindowState.Normal) _lastNormalBounds = Bounds; };
        LocationChanged += (_, _) => TrackAndScheduleWindowStateSave();
        SizeChanged += (_, _) => TrackAndScheduleWindowStateSave();
        ResizeEnd += (_, _) => SaveWindowState();
        FormClosing += OnFormClosing;
        Application.AddMessageFilter(new NativeUseFilter());
        // Formatted text copied in apps that only offer RTF (Windows Notepad, WordPad…): the web view cannot read
        // RTF, so the app is told about it when the clipboard changes
        HandleCreated += (_, _) => { try { NativeMethods.AddClipboardFormatListener(Handle); } catch { } };
        HandleDestroyed += (_, _) => { try { NativeMethods.RemoveClipboardFormatListener(Handle); } catch { } };
        if (IsHandleCreated) { try { NativeMethods.AddClipboardFormatListener(Handle); } catch { } }
        if (_startHiddenInTray)
        {
            _trayIcon.Visible = true;
            _ = InitializeAsync();
        }
        // Native 30-min timer keeps auto-update checks running even when WebView2 is minimized or hidden in the system tray
        _autoUpdateTimer = new System.Windows.Forms.Timer { Interval = 30 * 60 * 1000 };
        _autoUpdateTimer.Tick += (_, _) =>
        {
            if (_webReady) DispatchToWeb("hostUpdateCheck", new { reason = "desktop_timer" });
        };
        _autoUpdateTimer.Start();
    }

    private void EnsureAppDataDirs()
    {
        Directory.CreateDirectory(_appDataRoot);
        Directory.CreateDirectory(_tempDir);
        Directory.CreateDirectory(_notesDir);
        Directory.CreateDirectory(_mediaDir);
        Directory.CreateDirectory(_attachmentsDir);
    }

    private void RestoreWindowState()
    {
        try
        {
            if (!File.Exists(_windowStateFile)) return;
            using var doc = JsonDocument.Parse(File.ReadAllText(_windowStateFile, Encoding.UTF8));
            var root = doc.RootElement;
            int w = root.TryGetProperty("width", out var wp) && wp.TryGetInt32(out var wi) ? wi : 1080;
            int h = root.TryGetProperty("height", out var hp) && hp.TryGetInt32(out var hi) ? hi : 720;
            int xi = 0, yi = 0;
            bool hasPos = root.TryGetProperty("x", out var xp) && xp.TryGetInt32(out xi)
                && root.TryGetProperty("y", out var yp) && yp.TryGetInt32(out yi);
            bool maximized = root.TryGetProperty("maximized", out var mp) && mp.ValueKind == JsonValueKind.True;

            w = Math.Max(MinimumSize.Width, w);
            h = Math.Max(MinimumSize.Height, h);

            if (hasPos)
            {
                var rect = new Rectangle(xi, yi, w, h);
                bool visibleOnAnyScreen = Screen.AllScreens.Any(s =>
                {
                    var inter = Rectangle.Intersect(s.WorkingArea, rect);
                    return inter.Width >= 80 && inter.Height >= 50;
                });
                if (visibleOnAnyScreen)
                {
                    StartPosition = FormStartPosition.Manual;
                    Bounds = rect;
                    _lastNormalBounds = rect;
                }
                else
                {
                    var wa = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 800);
                    Size = new Size(Math.Min(w, wa.Width), Math.Min(h, wa.Height));
                    StartPosition = FormStartPosition.CenterScreen;
                    _lastNormalBounds = new Rectangle(Location, Size);
                }
            }
            else
            {
                var wa = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 800);
                Size = new Size(Math.Min(w, wa.Width), Math.Min(h, wa.Height));
                _lastNormalBounds = new Rectangle(Location, Size);
            }

            if (maximized) WindowState = FormWindowState.Maximized;
        }
        catch { }
    }

    private void TrackAndScheduleWindowStateSave()
    {
        if (!_windowStateReady || !Visible) return;
        if (WindowState == FormWindowState.Normal && Width >= MinimumSize.Width && Height >= MinimumSize.Height)
            _lastNormalBounds = Bounds;
        if (WindowState == FormWindowState.Minimized)
        {
            if (_webReady) DispatchToWeb("appMinimized", new { });
            return;
        }

        if (_windowStateSaveTimer == null)
        {
            _windowStateSaveTimer = new System.Windows.Forms.Timer { Interval = 350 };
            _windowStateSaveTimer.Tick += (_, _) =>
            {
                _windowStateSaveTimer?.Stop();
                SaveWindowState();
            };
        }
        _windowStateSaveTimer.Stop();
        _windowStateSaveTimer.Start();
    }

    private void SaveWindowState()
    {
        try
        {
            if (!_windowStateReady) return;
            if (WindowState == FormWindowState.Normal && Width >= MinimumSize.Width && Height >= MinimumSize.Height)
                _lastNormalBounds = Bounds;
            var rect = _lastNormalBounds.Width >= MinimumSize.Width && _lastNormalBounds.Height >= MinimumSize.Height
                ? _lastNormalBounds
                : Bounds;
            if (rect.Width < MinimumSize.Width || rect.Height < MinimumSize.Height) return;
            var payload = JsonSerializer.Serialize(new
            {
                x = rect.X,
                y = rect.Y,
                width = rect.Width,
                height = rect.Height,
                maximized = WindowState == FormWindowState.Maximized
            });
            var tmp = _windowStateFile + ".tmp";
            File.WriteAllText(tmp, payload, Encoding.UTF8);
            File.Move(tmp, _windowStateFile, overwrite: true);
        }
        catch { }
    }

    protected override void SetVisibleCore(bool value)
    {
        if (!_allowVisible && value)
        {
            if (!IsHandleCreated) CreateHandle();
            base.SetVisibleCore(false);
            return;
        }
        base.SetVisibleCore(value);
    }

    private static Icon LoadEmbeddedIcon()
    {
        try
        {
            var asm = Assembly.GetExecutingAssembly();
            using var stream = asm.GetManifestResourceStream("ByteNotes.Assets.ByteNotes.ico");
            if (stream != null) return new Icon(stream);
        }
        catch { }
        return SystemIcons.Application;
    }

    // Small tray frames of the pale cream icon antialias the thin pen strokes to light gray,
    // which causes custom shells (e.g. Smooth) to misclassify it as a white monochrome glyph
    // and invert it to black on light glass. Deepening the strokes at tray size keeps the icon
    // crisp and preserves >5% dark pixels so light/dark theme inverters leave its colours intact.
    private static Icon? CreateTrayIcon(Icon? fallback)
    {
        try
        {
            using var srcBmp = LoadLargestEmbeddedIconBitmap() ?? fallback?.ToBitmap();
            if (srcBmp == null) return null;

            int sz = Math.Max(32, SystemInformation.SmallIconSize.Width);
            using var dst = new Bitmap(sz, sz, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(dst))
            {
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.HighQuality;
                g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                g.DrawImage(srcBmp, 0, 0, sz, sz);
            }

            for (int y = 0; y < sz; y++)
            {
                for (int x = 0; x < sz; x++)
                {
                    var p = dst.GetPixel(x, y);
                    double lum = 0.299 * p.R + 0.587 * p.G + 0.114 * p.B;
                    if (lum < 222.0)
                    {
                        double t = Math.Clamp((lum - 140.0) / 82.0, 0.0, 1.0);
                        double scale = 0.22 + 0.78 * (t * t * t);
                        int r = Math.Clamp((int)Math.Round(p.R * scale), 0, 255);
                        int gr = Math.Clamp((int)Math.Round(p.G * scale), 0, 255);
                        int b = Math.Clamp((int)Math.Round(p.B * scale), 0, 255);
                        dst.SetPixel(x, y, Color.FromArgb(p.A, r, gr, b));
                    }
                }
            }

            IntPtr hIcon = dst.GetHicon();
            try
            {
                using var tmp = Icon.FromHandle(hIcon);
                return (Icon)tmp.Clone();
            }
            finally
            {
                NativeMethods.DestroyIcon(hIcon);
            }
        }
        catch { return null; }
    }

    private static Bitmap? LoadLargestEmbeddedIconBitmap()
    {
        var asm = Assembly.GetExecutingAssembly();
        using var stream = asm.GetManifestResourceStream("ByteNotes.Assets.ByteNotes.ico");
        if (stream == null) return null;
        using var ms = new MemoryStream();
        stream.CopyTo(ms);
        var buf = ms.ToArray();
        if (buf.Length < 22) return null;

        int count = BitConverter.ToUInt16(buf, 4);
        int bestW = -1, bestOff = 0, bestLen = 0;
        for (int i = 0; i < count && 6 + (i + 1) * 16 <= buf.Length; i++)
        {
            int e = 6 + i * 16;
            int w = buf[e] == 0 ? 256 : buf[e];
            int len = BitConverter.ToInt32(buf, e + 8);
            int off = BitConverter.ToInt32(buf, e + 12);
            if (w > bestW && off > 0 && len > 8 && off + len <= buf.Length
                && buf[off] == 0x89 && buf[off + 1] == 0x50 && buf[off + 2] == 0x4E && buf[off + 3] == 0x47)
            {
                bestW = w;
                bestOff = off;
                bestLen = len;
            }
        }
        if (bestLen == 0) return null;
        using var pngMs = new MemoryStream(buf, bestOff, bestLen, writable: false);
        using var img = new Bitmap(pngMs);
        return new Bitmap(img);
    }

    private void SetupTray()
    {
        _miShowHide.Click += (_, _) => ToggleWindowVisibility();
        _miNewNote.Click += (_, _) => { ShowAndFocus(); DispatchToWeb("trayNewNote", new { }); };
        _miSyncNow.Click += (_, _) => DispatchToWeb("traySyncNow", new { });
        _miSettings.Click += (_, _) => { ShowAndFocus(); DispatchToWeb("trayOpenSettings", new { }); };
        _miExit.Click += (_, _) => { _forceExit = true; Close(); };

        _trayMenu.Items.AddRange(new ToolStripItem[]
        {
            _miShowHide,
            new ToolStripSeparator(),
            _miNewNote,
            _miSyncNow,
            _miSettings,
            new ToolStripSeparator(),
            _miExit
        });
        ModernTrayMenu.Apply(_trayMenu, dark: true);

        _trayIconHandle = CreateTrayIcon(Icon);
        _trayIcon.Icon = _trayIconHandle ?? Icon;
        _trayIcon.Text = "Byte Notes";
        _trayIcon.ContextMenuStrip = _trayMenu;
        _trayIcon.Visible = _trayEnabled;
        // One click opens the window; a click while it is already in front hides it again. The click itself takes
        // the focus to the taskbar, so "in front" is read from when the window lost it.
        _trayIcon.MouseDown += (_, e) => { if (e.Button == MouseButtons.Left) _trayClickOnFrontWindow = Visible && WindowState != FormWindowState.Minimized && (GetForegroundWindow() == Handle || Environment.TickCount64 - _deactivatedAt < 400); };
        _trayIcon.MouseClick += (_, e) =>
        {
            if (e.Button != MouseButtons.Left) return;
            if (_trayClickOnFrontWindow) ToggleWindowVisibility(); else ShowAndFocus();
        };
        Deactivate += (_, _) => _deactivatedAt = Environment.TickCount64;
    }

    private bool _trayClickOnFrontWindow;
    private long _deactivatedAt = long.MinValue / 2;
    private bool _initialized;

    private async Task InitializeAsync()
    {
        if (_initialized) return;
        _initialized = true;
        ApplyRoundedCornersAndTheme(dark: IsWindowsAppDark(), acrylic: false, followSystem: true);
        if (!Program.IsIsolated) RegisterShortcut("Alt+Space");
        StartSingleInstancePipeServer();

        var wv2Data = Path.Combine(_tempDir, "webview2");
        Directory.CreateDirectory(wv2Data);
        var env = await CoreWebView2Environment.CreateAsync(null, wv2Data);
        await _webView.EnsureCoreWebView2Async(env);

        _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
        _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
        _webView.CoreWebView2.Settings.AreDevToolsEnabled = Program.IsIsolated;
        _webView.CoreWebView2.PermissionRequested += (_, args) =>
        {
            // the microphone (voice notes) for the app's own page, nothing else for anybody
            var own = (args.Uri ?? "").StartsWith("https://appassets.bytenotes.local/", StringComparison.OrdinalIgnoreCase);
            if (own && args.PermissionKind == CoreWebView2PermissionKind.Microphone)
                args.State = CoreWebView2PermissionState.Allow;
            else if (!own)
                args.State = CoreWebView2PermissionState.Deny;
        };
        _webView.CoreWebView2.ContextMenuRequested += OnContextMenuRequested;
        _webView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
        _webView.ZoomFactorChanged += (_, _) =>
        {
            var pct = (int)Math.Round(_webView.ZoomFactor * 100.0);
            DispatchToWeb("zoomChanged", new { percent = pct });
        };
        // Dropped text/links/files must never open a new WebView window or navigate the app away.
        _webView.CoreWebView2.NewWindowRequested += (_, args) =>
        {
            args.Handled = true;
            var uri = args.Uri ?? "";
            if (args.IsUserInitiated && (uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
                && !uri.Contains("appassets.bytenotes.local", StringComparison.OrdinalIgnoreCase))
            {
                try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } catch { }
            }
        };
        _webView.CoreWebView2.NavigationStarting += (_, args) =>
        {
            var uri = args.Uri ?? "";
            if (uri.StartsWith("https://appassets.bytenotes.local/", StringComparison.OrdinalIgnoreCase)) return;
            if (uri.StartsWith("about:", StringComparison.OrdinalIgnoreCase) || uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase)) return;
            args.Cancel = true;
        };

        var html = LoadEmbeddedHtml();
        var wwwDir = Path.Combine(_tempDir, "www");
        Directory.CreateDirectory(wwwDir);
        await File.WriteAllTextAsync(Path.Combine(wwwDir, "index.html"), html, Encoding.UTF8);
        _webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
            "appassets.bytenotes.local",
            wwwDir,
            CoreWebView2HostResourceAccessKind.DenyCors);
        // Content fingerprint in the URL: WebView2 can serve a stale cached index.html from the
        // virtual host after an update, so every new build gets a fresh address.
        var htmlVersion = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(html)), 0, 6).ToLowerInvariant();
        _webView.CoreWebView2.Navigate("https://appassets.bytenotes.local/index.html?v=" + htmlVersion);
        InitWidgets();
    }

    private ScheduledTaskHost? _tasks;
    private ScheduledTaskHost Tasks => _tasks ??= new ScheduledTaskHost(_appDataRoot, _tempDir, (name, data) => { if (_webReady) DispatchToWeb(name, data); });

    private void InitWidgets()
    {
        try
        {
            _widgets = new NoteWidgetManager(_appDataRoot);
            _widgets.OpenNote += noteId => { ShowAndFocus(); DispatchToWeb("widgetOpenNote", new { noteId }); };
            _widgets.PickNote += widgetId => { ShowAndFocus(); DispatchToWeb("widgetPickNote", new { widgetId }); };
            _widgets.NewNoteFor += widgetId => { ShowAndFocus(); DispatchToWeb("widgetNewNote", new { widgetId }); };
            _widgets.NeedSync += RequestWidgetSync;
            _widgets.EditNote += (widgetId, noteId, content, runs, styles, baseText) => { if (_webReady) DispatchToWeb("widgetEditNote", new { widgetId, noteId, content, runs, styles, baseText }); };
            _widgets.InlineAssetChanged += (noteId, action, id, name, mimeType, dataUrl) => { if (_webReady) DispatchToWeb("widgetInlineAsset", new { noteId, action, id, name, mimeType, dataUrl }); };
            _widgets.RenameNote += (noteId, title) => { if (_webReady) DispatchToWeb("widgetRenameNote", new { noteId, title }); };
            // Every "/" command popup in a widget opens the exact same modal in the main app,
            // then automatically closes/restores the main window and returns focus to the widget.
            _widgets.CommandPopup += OpenWidgetCommandPopup;
            _widgets.SearchNote += (noteId, query) => { ShowAndFocus(); if (_webReady) DispatchToWeb("widgetSearchNote", new { noteId, query }); };
            _widgets.UnlockRequested += (widgetId, noteId, password, minutes) => { if (_webReady) DispatchToWeb("widgetUnlockRequest", new { widgetId, noteId, password, minutes }); };
            _widgets.WidgetRelocked += widgetId => { if (_webReady) DispatchToWeb("widgetRelocked", new { widgetId }); };
            _widgets.ShowAll();
        }
        catch { }
    }

    private bool _widgetPopupActive;
    private bool _widgetPopupWasHidden;
    private bool _widgetPopupWasMinimized;
    private string _widgetPopupReturnWidgetId = "";

    private void OpenWidgetCommandPopup(string widgetId, string noteId, string kind, int lineIdx, string extra)
    {
        if (!_widgetPopupActive)
        {
            _widgetPopupWasHidden = !Visible;
            _widgetPopupWasMinimized = Visible && WindowState == FormWindowState.Minimized;
            _widgetPopupReturnWidgetId = widgetId ?? "";
            _widgetPopupActive = true;
        }
        ShowAndFocus();
        if (_webReady)
            DispatchToWeb("widgetCommandPopup", new { widgetId, noteId, kind, lineIdx, extra });
    }

    private void CloseWidgetCommandPopup()
    {
        if (!_widgetPopupActive) return;
        _widgetPopupActive = false;
        var wid = _widgetPopupReturnWidgetId;
        _widgetPopupReturnWidgetId = "";
        // Restore exact previous window state: hide only if it was hidden, minimize only if it was minimized.
        // If MainForm was already open on screen, keep it open and simply return focus to the widget.
        if (_widgetPopupWasHidden)
            Hide();
        else if (_widgetPopupWasMinimized)
            WindowState = FormWindowState.Minimized;
        if (!string.IsNullOrEmpty(wid))
            _widgets?.FocusWidget(wid);
    }

    private void RequestWidgetSync()
    {
        if (_webReady && _widgets != null) DispatchToWeb("widgetsRequestSync", new { noteIds = _widgets.NoteIds });
    }

    private string? _pendingReminderLink;
    // A clicked reminder notification: the page shows that reminder
    private void OpenReminderLink(string link)
    {
        if (!_webReady) { _pendingReminderLink = link; return; }
        _pendingReminderLink = null;
        var q = new Dictionary<string, string>();
        foreach (var part in link[(link.IndexOf('?') + 1)..].Split('&'))
        {
            int eq = part.IndexOf('=');
            if (eq > 0) q[part[..eq]] = Uri.UnescapeDataString(part[(eq + 1)..]);
        }
        long.TryParse(q.GetValueOrDefault("at"), out var at);
        var id = q.GetValueOrDefault("id") ?? ""; var noteId = q.GetValueOrDefault("note") ?? "";
        if (id.Length > 0 || noteId.Length > 0) DispatchToWeb("openReminder", new { id, noteId, at });
    }

    private void StartSingleInstancePipeServer()
    {
        Task.Run(async () =>
        {
            while (!_pipeCts.Token.IsCancellationRequested)
            {
                try
                {
                    using var server = new NamedPipeServerStream(Program.PipeName, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
                    await server.WaitForConnectionAsync(_pipeCts.Token);
                    using var reader = new StreamReader(server, Encoding.UTF8);
                    var msg = await reader.ReadToEndAsync(_pipeCts.Token);
                    BeginInvoke(() =>
                    {
                        CancelPendingExit();
                        ShowAndFocus();
                        if (!string.IsNullOrWhiteSpace(msg) && msg != "__ACTIVATE__")
                        {
                            string? key = null;
                            foreach (var line in msg.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                            {
                                var k = Program.DecodeArchiveKey(line);
                                if (k != null) { key = k; continue; }
                                if (line.StartsWith("--")) continue;
                                if (ReminderToast.ParseLink(line) != null) { OpenReminderLink(line); continue; }
                                if (key != null) { try { _archiveKeys[Path.GetFullPath(line)] = key; } catch { } }
                                key = null;
                                OpenLocalFileInWeb(line);
                            }
                        }
                    });
                }
                catch (OperationCanceledException) { break; }
                catch { await Task.Delay(250); }
            }
        });
    }

    private static Encoding GetTurkishSafeWriteEncoding(string filePath)
    {
        var ext = Path.GetExtension(filePath).ToLowerInvariant();
        if (ext == ".reg") return new UnicodeEncoding(bigEndian: false, byteOrderMark: true); // UTF-16 LE BOM
        if (ext == ".ps1") return new UTF8Encoding(encoderShouldEmitUTF8Identifier: true);      // UTF-8 BOM
        return new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);                      // UTF-8 (bat/cmd/txt/json/xml/md)
    }

    private static async Task WriteTurkishSafeFileAsync(string filePath, string content, string? encodingName = null)
    {
        var ext = Path.GetExtension(filePath).ToLowerInvariant();
        var normalized = (ext is ".reg" or ".bat" or ".cmd")
            ? content.Replace("\r\n", "\n").Replace("\n", "\r\n")
            : content;
        // A code page picked on the note's format label (ANSI / Windows-1254 / OEM 857 / ISO 8859-x) wins over the default
        await File.WriteAllTextAsync(filePath, normalized, EncodingFromName(encodingName) ?? GetTurkishSafeWriteEncoding(filePath));
    }

    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    private static extern int GetACP();
    private static readonly bool _codePagesReady = RegisterCodePages();
    private static bool RegisterCodePages()
    {
        try { Encoding.RegisterProvider(CodePagesEncodingProvider.Instance); } catch { }
        return true;
    }

    // Note encodings (web side keys: ansi / windows-1254 / oem857) -> .NET encodings; null = UTF-8 (default rules)
    private static Encoding? EncodingFromName(string? name)
    {
        _ = _codePagesReady;
        try
        {
            switch ((name ?? "").Trim().ToLowerInvariant())
            {
                case "ansi": { int acp = 1254; try { acp = GetACP(); } catch { } if (acp == 65001) acp = 1254; return Encoding.GetEncoding(acp); }
                case "windows-1254": return Encoding.GetEncoding(1254);
                case "oem857": return Encoding.GetEncoding(857);
                default: return null;
            }
        }
        catch { return null; }
    }

    // Decodes a text file: the note's chosen code page when given, else BOM / strict UTF-8, else the system ANSI page
    private static (string Text, string Enc) DecodeTextSmart(byte[] b, string? hint)
    {
        var forced = EncodingFromName(hint);
        if (forced != null) return (forced.GetString(b), (hint ?? "").Trim().ToLowerInvariant());
        if (b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF) return (Encoding.UTF8.GetString(b, 3, b.Length - 3), "utf-8");
        if (b.Length >= 2 && b[0] == 0xFF && b[1] == 0xFE) return (Encoding.Unicode.GetString(b, 2, b.Length - 2), "utf-8");
        if (b.Length >= 2 && b[0] == 0xFE && b[1] == 0xFF) return (Encoding.BigEndianUnicode.GetString(b, 2, b.Length - 2), "utf-8");
        try { return (new UTF8Encoding(false, true).GetString(b), "utf-8"); }
        catch (DecoderFallbackException)
        {
            var ansi = EncodingFromName("ansi");
            return ansi != null ? (ansi.GetString(b), "ansi") : (Encoding.UTF8.GetString(b), "utf-8");
        }
    }

    private static bool IsBinaryOfficeExt(string path)
    {
        var ext = Path.GetExtension(path).ToLowerInvariant();
        return ext is ".docx" or ".doc" or ".odt" or ".pptx" or ".xlsx" or ".xls";
    }

    private static bool IsAllowedExternalUrl(string url)
    {
        return Uri.TryCreate(url, UriKind.Absolute, out var u) &&
               (u.Scheme.Equals("https", StringComparison.OrdinalIgnoreCase) ||
                u.Scheme.Equals("http", StringComparison.OrdinalIgnoreCase) ||
                u.Scheme.Equals("mailto", StringComparison.OrdinalIgnoreCase));
    }

    private void OpenLocalFileInWeb(string filePath)
    {
        try
        {
            var full = Path.GetFullPath(filePath);
            if (!File.Exists(full)) return;
            if (!_webReady) { _pendingStartupFiles.Add(full); return; }
            var archiveKey = _archiveKeys.TryGetValue(full, out var ak) ? ak : "";
            if (IsBinaryOfficeExt(full))
            {
                var b64 = Convert.ToBase64String(File.ReadAllBytes(full));
                DispatchToWeb("openLocalFile", new { path = full, content = "", isBinary = true, contentBase64 = b64, archiveKey });
                return;
            }
            if (!IsSupportedTextLocalFile(full))
            {
                DispatchToWeb("unsupportedDrop", new { name = Path.GetFileName(full) });
                return;
            }
            var dec = DecodeTextSmart(File.ReadAllBytes(full), null);
            DispatchToWeb("openLocalFile", new { path = full, content = dec.Text, encoding = dec.Enc, isBinary = false, archiveKey });
        }
        catch { }
    }

    private static readonly HashSet<string> KnownBinaryExts = new(StringComparer.OrdinalIgnoreCase)
    {
        ".exe", ".dll", ".msi", ".com", ".sys", ".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz",
        ".pdf", ".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".wma", ".mp4", ".mkv", ".avi", ".mov",
        ".webm", ".wmv", ".flv", ".iso", ".img", ".bin", ".dat", ".db", ".sqlite", ".sqlite3", ".psd",
        ".ai", ".fig", ".sketch", ".ttf", ".otf", ".woff", ".woff2", ".apk", ".ipa", ".jar", ".class",
        ".pyc", ".o", ".obj", ".lib", ".so", ".dylib", ".ico", ".bmp", ".jpg", ".jpeg", ".png", ".jxl",
        ".heic", ".heif", ".webp", ".gif", ".tif", ".tiff", ".avif", ".pptx", ".ppt", ".odt", ".ods", ".odp", ".epub"
    };

    private static bool IsSupportedTextLocalFile(string path)
    {
        try
        {
            var ext = Path.GetExtension(path);
            if (!string.IsNullOrEmpty(ext) && KnownBinaryExts.Contains(ext)) return false;
            var fi = new FileInfo(path);
            if (fi.Length > 5 * 1024 * 1024) return false;
            int n = (int)Math.Min(4096, fi.Length);
            if (n == 0) return true;
            var buf = new byte[n];
            using (var fs = File.OpenRead(path)) n = fs.Read(buf, 0, n);
            if (n >= 2 && ((buf[0] == 0xFF && buf[1] == 0xFE) || (buf[0] == 0xFE && buf[1] == 0xFF))) return true;
            int bad = 0;
            for (int i = 0; i < n; i++)
            {
                byte b = buf[i];
                if (b == 0) return false;
                if (b < 0x09 || (b > 0x0D && b < 0x20)) bad++;
            }
            return (double)bad / n < 0.08;
        }
        catch { return false; }
    }

    private static string LoadEmbeddedHtml()
    {
        var asm = Assembly.GetExecutingAssembly();
        using var stream = asm.GetManifestResourceStream("ByteNotes.Assets.index.html");
        if (stream != null)
        {
            using var reader = new StreamReader(stream, Encoding.UTF8);
            return reader.ReadToEnd();
        }
        var fallbackPath = Path.Combine(AppContext.BaseDirectory, "index.html");
        return File.Exists(fallbackPath)
            ? File.ReadAllText(fallbackPath, Encoding.UTF8)
            : "<html><body><h2>Byte Notes assets missing.</h2></body></html>";
    }

    /// <summary>Windows "app mode" (Settings > Personalization > Colors): dark unless apps use the light theme.</summary>
    internal static bool IsWindowsAppDark()
    {
        try
        {
            using var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            return !(k?.GetValue("AppsUseLightTheme") is int v && v != 0);
        }
        catch { return true; }
    }

    private void ApplyRoundedCornersAndTheme(bool dark, bool acrylic, bool followSystem = false)
    {
        try
        {
            int round = NativeMethods.DWMWCP_ROUND;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));

            int useDark = dark ? 1 : 0;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_USE_IMMERSIVE_DARK_MODE, ref useDark, sizeof(int));

            try
            {
                if (_webView.CoreWebView2?.Profile != null)
                {
                    // "System" theme: the page keeps following Windows (Auto); otherwise the chosen theme
                    _webView.CoreWebView2.Profile.PreferredColorScheme = followSystem
                        ? CoreWebView2PreferredColorScheme.Auto
                        : dark ? CoreWebView2PreferredColorScheme.Dark : CoreWebView2PreferredColorScheme.Light;
                }
            }
            catch { }

            int backdrop = acrylic ? NativeMethods.DWMSBT_TRANSIENTWINDOW : NativeMethods.DWMSBT_NONE;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_SYSTEMBACKDROP_TYPE, ref backdrop, sizeof(int));

            if (acrylic)
            {
                var margins = new NativeMethods.MARGINS { Left = -1, Right = -1, Top = -1, Bottom = -1 };
                NativeMethods.DwmExtendFrameIntoClientArea(Handle, ref margins);
                BackColor = dark ? Color.FromArgb(20, 24, 30) : Color.FromArgb(242, 246, 252);
                _webView.DefaultBackgroundColor = Color.Transparent;
            }
            else
            {
                var margins = new NativeMethods.MARGINS { Left = 0, Right = 0, Top = 0, Bottom = 0 };
                NativeMethods.DwmExtendFrameIntoClientArea(Handle, ref margins);
                BackColor = dark ? Color.FromArgb(24, 28, 34) : Color.FromArgb(236, 240, 246);
                _webView.DefaultBackgroundColor = BackColor;
            }
        }
        catch { }
    }

    private bool RegisterShortcut(string shortcut)
    {
        if (_hotkeyRegistered) { NativeMethods.UnregisterHotKey(Handle, HOTKEY_ID); _hotkeyRegistered = false; }
        if (string.IsNullOrWhiteSpace(shortcut)) return false;
        uint mods = NativeMethods.MOD_NOREPEAT, vk = 0;
        foreach (var part in shortcut.Split('+', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var upper = part.ToUpperInvariant();
            if (upper is "ALT") mods |= NativeMethods.MOD_ALT;
            else if (upper is "CTRL" or "CONTROL") mods |= NativeMethods.MOD_CONTROL;
            else if (upper is "SHIFT") mods |= NativeMethods.MOD_SHIFT;
            else if (upper is "WIN" or "META") mods |= NativeMethods.MOD_WIN;
            else if (upper == "SPACE") vk = (uint)Keys.Space;
            else if (Enum.TryParse<Keys>(part, true, out var key)) vk = (uint)key;
            else if (upper.Length == 1) vk = upper[0];
        }
        if (vk == 0) return false;
        _hotkeyRegistered = NativeMethods.RegisterHotKey(Handle, HOTKEY_ID, mods, vk);
        return _hotkeyRegistered;
    }

    private void ToggleWindowVisibility()
    {
        if (Visible && WindowState != FormWindowState.Minimized)
        {
            if (_webReady) DispatchToWeb("appMinimized", new { });
            Hide();
        }
        else ShowAndFocus();
    }

    private void ShowAndFocus()
    {
        _allowVisible = true;
        Show();
        // Back to the size it had before (a maximized window comes back maximized)
        if (WindowState == FormWindowState.Minimized) ShowWindow(Handle, 9 /* SW_RESTORE */);
        ForceForeground(Handle);
        Activate();
        BringToFront();
    }

    // Windows refuses SetForegroundWindow to a process that is not in front (the window only flashes in the
    // taskbar): e.g. a note opened from Explorer reaches this instance through the pipe. The forwarding instance
    // grants the right (AllowSetForegroundWindow); as a fallback join the input of the window in front.
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hWnd);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool BringWindowToTop(IntPtr hWnd);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [System.Runtime.InteropServices.DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();

    private static void ForceForeground(IntPtr h)
    {
        try
        {
            if (h == IntPtr.Zero) return;
            if (IsIconic(h)) ShowWindow(h, 9 /* SW_RESTORE */);
            if (GetForegroundWindow() == h) return;
            if (SetForegroundWindow(h) && GetForegroundWindow() == h) return;
            var fg = GetForegroundWindow();
            uint fgThread = fg == IntPtr.Zero ? 0 : GetWindowThreadProcessId(fg, out _);
            uint me = GetCurrentThreadId();
            bool attached = fgThread != 0 && fgThread != me && AttachThreadInput(me, fgThread, true);
            try { BringWindowToTop(h); SetForegroundWindow(h); }
            finally { if (attached) AttachThreadInput(me, fgThread, false); }
        }
        catch { }
    }

    private void CancelPendingExit()
    {
        if (!_exitFlushStarted) return;
        _exitFlushStarted = false;
        _forceExit = false;
        try { _exitFallbackTimer?.Stop(); _exitFallbackTimer?.Dispose(); } catch { }
        _exitFallbackTimer = null;
        try { _trayIcon.Visible = _trayEnabled; } catch { }
        try { _widgets?.RestoreAfterCancelledExit(); } catch { }
    }

    private void OnFormClosing(object? sender, FormClosingEventArgs e)
    {
        SaveWindowState();
        if (!_forceExit && _closeBehavior == "tray" && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            _trayIcon.Visible = true;
            if (_webReady) DispatchToWeb("appMinimized", new { });
            Hide();
            // Closing the window counts as "done editing": an archiver waiting on an opened file may now update it
            if (_webReady) DispatchToWeb("releaseLocalFiles", new { });
            return;
        }
        // Real exit: let the web layer flush pending unsaved edits to Google Drive first (max 8s),
        // then close (the synced-note cache in SyncCache stays for the next start).
        if (!_exitFlushStarted && _webReady && _webView.CoreWebView2 != null
            && e.CloseReason is CloseReason.UserClosing or CloseReason.ApplicationExitCall)
        {
            e.Cancel = true;
            _exitFlushStarted = true;
            _forceExit = true;
            // Quit feels instant: windows, widgets and the tray icon go away now; the last save runs in the background
            try { _widgets?.HideAllForExit(); } catch { }
            try { Hide(); _trayIcon.Visible = false; } catch { }
            DispatchToWeb("appExitFlush", new { });
            try { _exitFallbackTimer?.Stop(); _exitFallbackTimer?.Dispose(); } catch { }
            _exitFallbackTimer = new System.Windows.Forms.Timer { Interval = 10000 };
            _exitFallbackTimer.Tick += (_, _) =>
            {
                try { _exitFallbackTimer?.Stop(); _exitFallbackTimer?.Dispose(); } catch { }
                _exitFallbackTimer = null;
                if (_exitFlushStarted) Close();
            };
            _exitFallbackTimer.Start();
            return;
        }
        try { if (_saveStateLock.Wait(2000)) _saveStateLock.Release(); } catch { }
        try { _exitFallbackTimer?.Stop(); _exitFallbackTimer?.Dispose(); } catch { }
        _exitFallbackTimer = null;
        _windowStateSaveTimer?.Stop();
        _windowStateSaveTimer?.Dispose();
        _autoUpdateTimer?.Stop();
        _autoUpdateTimer?.Dispose();
        _autoUpdateTimer = null;
        _pipeCts.Cancel();
        if (_hotkeyRegistered) NativeMethods.UnregisterHotKey(Handle, HOTKEY_ID);
        _trayIcon.Visible = false;
        _trayIcon.Dispose();
        _trayIconHandle?.Dispose();
        _trayIconHandle = null;
    }

    private void ClearSyncTempCache()
    {
        try
        {
            if (Directory.Exists(_syncCacheDir))
                Directory.Delete(_syncCacheDir, recursive: true);
        }
        catch { }
    }

    // The window has no system frame; without this style Windows does not minimize it from its taskbar button
    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.Style |= 0x00020000; // WS_MINIMIZEBOX
            return cp;
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == NativeMethods.WM_HOTKEY && m.WParam.ToInt32() == HOTKEY_ID)
        {
            ToggleWindowVisibility();
            return;
        }

        if (m.Msg == NativeMethods.WM_CLIPBOARDUPDATE)
        {
            ScheduleClipboardRichCheck();
            base.WndProc(ref m);
            return;
        }

        if (m.Msg == NativeMethods.WM_NCHITTEST && WindowState == FormWindowState.Normal)
        {
            base.WndProc(ref m);
            var pt = PointToClient(new Point(m.LParam.ToInt32()));
            bool left = pt.X <= RESIZE_BORDER;
            bool right = pt.X >= ClientSize.Width - RESIZE_BORDER;
            bool top = pt.Y <= RESIZE_BORDER;
            bool bottom = pt.Y >= ClientSize.Height - RESIZE_BORDER;

            if (top && left) { m.Result = (IntPtr)NativeMethods.HTTOPLEFT; return; }
            if (top && right) { m.Result = (IntPtr)NativeMethods.HTTOPRIGHT; return; }
            if (bottom && left) { m.Result = (IntPtr)NativeMethods.HTBOTTOMLEFT; return; }
            if (bottom && right) { m.Result = (IntPtr)NativeMethods.HTBOTTOMRIGHT; return; }
            if (left) { m.Result = (IntPtr)NativeMethods.HTLEFT; return; }
            if (right) { m.Result = (IntPtr)NativeMethods.HTRIGHT; return; }
            if (top) { m.Result = (IntPtr)NativeMethods.HTTOP; return; }
            if (bottom) { m.Result = (IntPtr)NativeMethods.HTBOTTOM; return; }
            return;
        }

        base.WndProc(ref m);
    }

    // ---- Clipboard <-> RTF (Windows Notepad keeps bold / italic / strike / headings only as RTF) ----
    private System.Windows.Forms.Timer? _clipRichTimer;
    private void ScheduleClipboardRichCheck()
    {
        // the app that copies writes its formats one after another: look once it has finished
        if (_clipRichTimer == null)
        {
            _clipRichTimer = new System.Windows.Forms.Timer { Interval = 120 };
            _clipRichTimer.Tick += (_, _) => { _clipRichTimer!.Stop(); PublishClipboardRich(); };
        }
        _clipRichTimer.Stop();
        _clipRichTimer.Start();
    }

    private void PublishClipboardRich()
    {
        if (_webView.CoreWebView2 == null) return;
        string text = "", rtf = "";
        for (int attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                var obj = Clipboard.GetDataObject();
                if (obj != null && obj.GetDataPresent(DataFormats.Rtf) && !obj.GetDataPresent(DataFormats.Html) && obj.GetDataPresent(DataFormats.UnicodeText))
                {
                    rtf = obj.GetData(DataFormats.Rtf) as string ?? "";
                    text = obj.GetData(DataFormats.UnicodeText) as string ?? "";
                    if (rtf.Length > 4_000_000) { rtf = ""; text = ""; }
                }
                break;
            }
            catch { Thread.Sleep(40); } // clipboard held by another app for a moment
        }
        try { DispatchToWeb("clipboardRich", new { text, rtf }); } catch { }
    }

    // After the web view copied formatted text (text + HTML), add the same text as RTF so apps that read only
    // RTF (Windows Notepad) keep the bold / italic / strike / sizes too. The web view writes the clipboard on its
    // own schedule: wait until the clipboard holds this copy, and never touch a newer clipboard.
    // Windows Notepad's own clipboard format: its formatted text as Markdown (UTF-8, length as a LEB128 prefix,
    // a closing zero byte). Notepad pastes bold / italic / strike / headings / lists only from this format.
    private const string NotepadClipFormat = "499D2F38-AE00-4B12-BCDE-6222813ED0C0";
    private static MemoryStream NotepadClipData(string md)
    {
        var body = System.Text.Encoding.UTF8.GetBytes(md);
        var ms = new MemoryStream();
        uint len = (uint)body.Length;
        do { byte b = (byte)(len & 0x7F); len >>= 7; if (len != 0) b |= 0x80; ms.WriteByte(b); } while (len != 0);
        ms.Write(body, 0, body.Length);
        ms.WriteByte(0);
        ms.Position = 0;
        return ms;
    }

    private async Task AddRtfToClipboardAsync(string expectText, string rtf, string notepadMd = "")
    {
        static string Squash(string s) => new string((s ?? "").Where(c => !char.IsWhiteSpace(c)).ToArray());
        var want = Squash(expectText);
        if (want.Length == 0 || string.IsNullOrEmpty(rtf) || rtf.Length > 4_000_000) return;
        for (int i = 0; i < 20; i++)
        {
            await Task.Delay(40);
            try
            {
                var obj = Clipboard.GetDataObject();
                if (obj == null || !obj.GetDataPresent(DataFormats.UnicodeText)) continue;
                var text = obj.GetData(DataFormats.UnicodeText) as string ?? "";
                if (Squash(text) != want) continue;
                if (obj.GetDataPresent(DataFormats.Rtf)) return;
                var next = new DataObject();
                next.SetData(DataFormats.UnicodeText, text);
                if (obj.GetDataPresent(DataFormats.Html) && obj.GetData(DataFormats.Html) is string html && html.Length > 0)
                    next.SetData(DataFormats.Html, html);
                next.SetData(DataFormats.Rtf, rtf);
                if (!string.IsNullOrEmpty(notepadMd) && notepadMd.Length < 2_000_000) next.SetData(NotepadClipFormat, NotepadClipData(notepadMd));
                Clipboard.SetDataObject(next, true);
                return;
            }
            catch { }
        }
    }

    private void DispatchToWeb(string eventName, object data)
    {
        if (_webView.CoreWebView2 == null) return;
        _webView.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { @event = eventName, data }));
    }

    /// <summary>
    /// /run line: finds the file or folder the line starts with, so
    /// C:\Program Files\App\app.exe --flag, "D:\My Tools\x.exe" arg and %LOCALAPPDATA%\x\y.exe all work.
    /// Anything that is not a path on disk goes to the shell like the Run box (notepad, https://…, ms-settings:).
    /// </summary>
    internal static void StartRunLine(string line, string home)
    {
        line = (line ?? "").Trim();
        if (line.Length == 0) throw new InvalidOperationException("Empty command.");
        string target, args;
        if (line[0] == '"')
        {
            var close = line.IndexOf('"', 1);
            target = close > 0 ? line.Substring(1, close - 1) : line.Trim('"');
            args = close > 0 ? line.Substring(close + 1).Trim() : "";
        }
        else
        {
            target = line; args = "";
            // Longest prefix (cut at spaces) that exists on disk wins, so unquoted paths with spaces work
            var cuts = new List<int> { line.Length };
            for (int i = line.Length - 1; i > 0; i--) if (line[i] == ' ' && line[i - 1] != ' ') cuts.Add(i);
            var found = false;
            foreach (var cut in cuts)
            {
                var candidate = Environment.ExpandEnvironmentVariables(line.Substring(0, cut).Trim());
                if (File.Exists(candidate) || Directory.Exists(candidate)) { target = line.Substring(0, cut).Trim(); args = line.Substring(cut).Trim(); found = true; break; }
            }
            if (!found)
            {
                var sp = line.IndexOf(' ');
                if (sp > 0 && !line.Contains("://")) { target = line.Substring(0, sp); args = line.Substring(sp + 1).Trim(); }
            }
        }
        target = Environment.ExpandEnvironmentVariables(target.Trim());
        var looksLikePath = target.Length > 2 && (target[1] == ':' || target.StartsWith("\\\\") || target.Contains('\\'));
        if (looksLikePath && !File.Exists(target) && !Directory.Exists(target))
            throw new FileNotFoundException("Not found: " + target);
        var psi = new ProcessStartInfo(target, args) { UseShellExecute = true, WorkingDirectory = home };
        if (File.Exists(target)) psi.WorkingDirectory = Path.GetDirectoryName(Path.GetFullPath(target)) ?? home;
        try { Process.Start(psi); }
        catch (System.ComponentModel.Win32Exception) when (!looksLikePath)
        {
            // Last resort: the shell's own "start" (built-in names such as ms-settings: aliases)
            Process.Start(new ProcessStartInfo("cmd.exe", $"/c start \"\" {line}") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = home });
        }
    }

    internal static void ExecuteNoteCommand(string kind, string command, string tempDir)
    {
        kind = (kind ?? "").Trim().ToLowerInvariant();
        command = (command ?? "").Replace("\r\n", "\n").Trim('\n', ' ', '\t');
        if (string.IsNullOrWhiteSpace(command) || command.Length > 20000)
            throw new InvalidOperationException("Empty command.");
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (kind == "ps1")
        {
            var script = "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n" + command;
            var encoded = Convert.ToBase64String(System.Text.Encoding.Unicode.GetBytes(script));
            Process.Start(new ProcessStartInfo("powershell.exe", $"-NoLogo -NoExit -ExecutionPolicy Bypass -EncodedCommand {encoded}") { UseShellExecute = true, WorkingDirectory = home });
        }
        else if (kind == "cmd" || kind == "bat")
        {
            if (command.Contains('\n') || kind == "bat")
            {
                Directory.CreateDirectory(tempDir);
                var batPath = Path.Combine(tempDir, $"bn_cmd_{DateTime.Now:yyyyMMdd_HHmmss_fff}.cmd");
                var body = "@chcp 65001 >nul\r\n" + command.Replace("\n", "\r\n") + "\r\n";
                File.WriteAllText(batPath, body, new System.Text.UTF8Encoding(false));
                Process.Start(new ProcessStartInfo("cmd.exe", $"/k \"\"{batPath}\"\"") { UseShellExecute = true, WorkingDirectory = home });
            }
            else
            {
                Process.Start(new ProcessStartInfo("cmd.exe", $"/k chcp 65001 >nul & {command}") { UseShellExecute = true, WorkingDirectory = home });
            }
        }
        else if (kind == "run")
        {
            var line = command.Split('\n')[0].Trim();
            StartRunLine(line, home);
        }
        else if (kind == "reg" || kind == "registry")
        {
            if (command.Contains('\n') || command.StartsWith("Windows Registry Editor", StringComparison.OrdinalIgnoreCase) || command.StartsWith("REGEDIT4", StringComparison.OrdinalIgnoreCase))
            {
                Directory.CreateDirectory(tempDir);
                var regPath = Path.Combine(tempDir, $"bn_reg_{DateTime.Now:yyyyMMdd_HHmmss_fff}.reg");
                var body = command.Replace("\n", "\r\n") + "\r\n";
                File.WriteAllText(regPath, body, Encoding.Unicode);
                Process.Start(new ProcessStartInfo("regedit.exe", $"\"{regPath}\"") { UseShellExecute = true, WorkingDirectory = tempDir });
            }
            else
            {
                var line = command.Split('\n')[0].Trim();
                if (line.Length >= 2 && line[0] == '"' && line[^1] == '"') line = line.Substring(1, line.Length - 2).Trim();
                var target = Environment.ExpandEnvironmentVariables(line);
                if (!File.Exists(target)) throw new FileNotFoundException("Registry file not found: " + target);
                var wd = Path.GetDirectoryName(Path.GetFullPath(target)) ?? home;
                Process.Start(new ProcessStartInfo("regedit.exe", $"\"{target}\"") { UseShellExecute = true, WorkingDirectory = wd });
            }
        }
        else
        {
            throw new InvalidOperationException("Unknown command type.");
        }
    }

    private void SendBridgeReply(string id, bool ok, object? data = null, string? error = null)
    {
        if (_webView.CoreWebView2 == null) return;
        _webView.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { id, ok, data, error }));
    }

    private static List<string> GetRegisteredExtensions()
    {
        var result = new List<string>();
        foreach (var ext in new[] { ".txt", ".json", ".xml", ".md", ".bat", ".cmd", ".ps1", ".reg" })
        {
            try
            {
                using var key = Registry.CurrentUser.OpenSubKey($@"Software\Classes\{ext}\OpenWithProgids");
                if (key?.GetValue(ProgId) != null) result.Add(ext);
            }
            catch { }
        }
        return result;
    }

    private static void RegisterDefaultEditorExtensions(IEnumerable<string> extensions)
    {
        if (Program.IsIsolated) return; // test copy: never change file types
        var exePath = Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "ByteNotes.exe");
        using (var progKey = Registry.CurrentUser.CreateSubKey($@"Software\Classes\{ProgId}"))
        {
            progKey.SetValue("", "Byte Notes Document");
            using var iconKey = progKey.CreateSubKey("DefaultIcon");
            iconKey.SetValue("", $"\"{exePath}\",0");
            using var cmdKey = progKey.CreateSubKey(@"shell\open\command");
            cmdKey.SetValue("", $"\"{exePath}\" \"%1\"");
        }
        foreach (var raw in extensions)
        {
            var ext = raw.StartsWith('.') ? raw.ToLowerInvariant() : "." + raw.ToLowerInvariant();
            using var extKey = Registry.CurrentUser.CreateSubKey($@"Software\Classes\{ext}");
            extKey.SetValue("", ProgId);
            using var owKey = extKey.CreateSubKey("OpenWithProgids");
            owKey.SetValue(ProgId, "");
        }
        NativeMethods.SHChangeNotify(NativeMethods.SHCNE_ASSOCCHANGED, NativeMethods.SHCNF_IDLIST, IntPtr.Zero, IntPtr.Zero);
    }

    private static void UnregisterDefaultEditorExtensions(IEnumerable<string> extensions)
    {
        if (Program.IsIsolated) return;
        foreach (var raw in extensions)
        {
            var ext = raw.StartsWith('.') ? raw.ToLowerInvariant() : "." + raw.ToLowerInvariant();
            try
            {
                using var extKey = Registry.CurrentUser.OpenSubKey($@"Software\Classes\{ext}", writable: true);
                if (extKey != null)
                {
                    if (string.Equals(extKey.GetValue("")?.ToString(), ProgId, StringComparison.OrdinalIgnoreCase))
                        extKey.DeleteValue("", false);
                    using var owKey = extKey.OpenSubKey("OpenWithProgids", writable: true);
                    owKey?.DeleteValue(ProgId, false);
                }
            }
            catch { }
        }
        NativeMethods.SHChangeNotify(NativeMethods.SHCNE_ASSOCCHANGED, NativeMethods.SHCNF_IDLIST, IntPtr.Zero, IntPtr.Zero);
    }

    // Right-click menu of the note text: no "Inspect" and no "Writing direction"; voice typing sits at the very
    // top, right above "Emoji", instead of in its own sub menu
    private void OnContextMenuRequested(object? sender, CoreWebView2ContextMenuRequestedEventArgs e)
    {
        try
        {
            var items = e.MenuItems;
            static bool IsVoice(CoreWebView2ContextMenuItem it)
            {
                var n = (it.Name ?? "").ToLowerInvariant();
                var l = (it.Label ?? "").Replace("&", "").ToLowerInvariant();
                return n.Contains("voice") || n.Contains("dictat") || l.Contains("voice") || l.Contains("sesle") || l.Contains("sesli") || l.Contains("dikte");
            }
            CoreWebView2ContextMenuItem? FindVoice(IList<CoreWebView2ContextMenuItem> list, out IList<CoreWebView2ContextMenuItem>? owner)
            {
                owner = null;
                foreach (var it in list)
                {
                    if (IsVoice(it) && it.Kind != CoreWebView2ContextMenuItemKind.Submenu) { owner = list; return it; }
                    if (it.Kind == CoreWebView2ContextMenuItemKind.Submenu)
                    {
                        var hit = FindVoice(it.Children, out owner);
                        if (hit != null) return hit;
                    }
                }
                return null;
            }
            var voice = FindVoice(items, out var voiceOwner);
            if (voice != null && voiceOwner != null) voiceOwner.Remove(voice);
            for (int i = items.Count - 1; i >= 0; i--)
            {
                var n = (items[i].Name ?? "").ToLowerInvariant();
                var lbl = (items[i].Label ?? "").Replace("&", "").ToLowerInvariant();
                // WebView2 reports "Writing direction" as name "other": it is found by its label too
                bool writingDir = n == "writingdirection" || lbl.Contains("yazma yönü") || lbl.Contains("writing direction");
                bool emptySub = items[i].Kind == CoreWebView2ContextMenuItemKind.Submenu && items[i].Children.Count == 0;
                // "More tools" only held voice typing (now at the top) and an empty share entry
                bool moreTools = n == "moretools" || lbl.Contains("diğer araçlar") || lbl.Contains("more tools");
                if (n == "inspectelement" || writingDir || moreTools || emptySub || (voice != null && IsVoice(items[i]))) items.RemoveAt(i);
            }
            if (voice != null)
            {
                int emojiAt = -1;
                for (int i = 0; i < items.Count; i++) if (string.Equals(items[i].Name, "emoji", StringComparison.OrdinalIgnoreCase)) { emojiAt = i; break; }
                items.Insert(emojiAt >= 0 ? emojiAt : 0, voice); // no emoji entry: voice typing goes first
            }
            // no separator at the start / end and never two in a row
            for (int i = items.Count - 1; i >= 0; i--)
            {
                bool sep = items[i].Kind == CoreWebView2ContextMenuItemKind.Separator;
                bool edge = i == 0 || i == items.Count - 1;
                bool dbl = i > 0 && items[i - 1].Kind == CoreWebView2ContextMenuItemKind.Separator;
                if (sep && (edge || dbl)) items.RemoveAt(i);
            }
        }
        catch { }
    }

    private async void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string id = "";
        // Only the app's own page may talk to the host (never a page the web view was led to)
        if (!(e.Source ?? "").StartsWith("https://appassets.bytenotes.local/", StringComparison.OrdinalIgnoreCase)) return;
        try
        {
            using var doc = JsonDocument.Parse(e.TryGetWebMessageAsString());
            var root = doc.RootElement;
            id = root.TryGetProperty("id", out var idProp) ? idProp.GetString() ?? "" : "";
            var action = root.GetProperty("action").GetString() ?? "";
            var payload = root.TryGetProperty("payload", out var p) ? p : default;

            switch (action)
            {
                case "widgetHello":
                    SendBridgeReply(id, true, new { ok = true });
                    RequestWidgetSync();
                    break;
                case "widgetSync":
                    _widgets?.ApplySync(payload);
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "widgetAdd":
                {
                    var noteId = payload.TryGetProperty("noteId", out var wn) ? wn.GetString() ?? "" : "";
                    var wid = string.IsNullOrEmpty(noteId) || _widgets == null ? "" : _widgets.Add(noteId);
                    SendBridgeReply(id, true, new { widgetId = wid });
                    break;
                }
                case "widgetRemove":
                {
                    var noteId = payload.TryGetProperty("noteId", out var wn) ? wn.GetString() ?? "" : "";
                    var removed = !string.IsNullOrEmpty(noteId) && _widgets != null && _widgets.RemoveByNoteId(noteId);
                    SendBridgeReply(id, true, new { ok = true, removed });
                    break;
                }
                case "widgetSetNote":
                {
                    var wId = payload.TryGetProperty("widgetId", out var wi) ? wi.GetString() ?? "" : "";
                    var nId = payload.TryGetProperty("noteId", out var ni) ? ni.GetString() ?? "" : "";
                    if (!string.IsNullOrEmpty(wId) && !string.IsNullOrEmpty(nId)) _widgets?.SetNote(wId, nId);
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "widgetUnlockResult":
                    _widgets?.ApplyUnlockResult(payload);
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "widgetSyncUnlock":
                    _widgets?.ApplyAppUnlockSync(payload);
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "widgetSyncRelock":
                    _widgets?.ApplyAppRelockSync(payload);
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "widgetFlushEdits": // the edits are posted before this answer, so the page has them first
                    _widgets?.FlushEdits();
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "widgetPopupClosed":
                    CloseWidgetCommandPopup();
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "resolveDropPaths":
                {
                    var items = new List<object>();
                    if (e.AdditionalObjects != null)
                    {
                        foreach (var obj in e.AdditionalObjects)
                        {
                            if (obj is CoreWebView2File wvFile && !string.IsNullOrWhiteSpace(wvFile.Path))
                            {
                                var pth = wvFile.Path;
                                items.Add(new { path = pth, isDir = Directory.Exists(pth), isFile = File.Exists(pth) });
                            }
                        }
                    }
                    SendBridgeReply(id, true, new { items });
                    break;
                }
                case "osDrop":
                {
                    var target = root.TryGetProperty("target", out var tp) ? tp.GetString() ?? "" : "";
                    var jobId = root.TryGetProperty("jobId", out var jp) ? jp.GetString() ?? "" : "";
                    if (e.AdditionalObjects != null)
                    {
                        foreach (var obj in e.AdditionalObjects)
                        {
                            if (obj is CoreWebView2File wvFile && !string.IsNullOrWhiteSpace(wvFile.Path))
                            {
                                var droppedPath = wvFile.Path;
                                if (target.StartsWith("compare-", StringComparison.Ordinal) && Directory.Exists(droppedPath))
                                {
                                    var side = target.EndsWith("right", StringComparison.Ordinal) ? "right" : "left";
                                    DispatchToWeb("osDropFolder", new { path = droppedPath, side, jobId });
                                    break;
                                }
                                if (File.Exists(droppedPath))
                                {
                                    OpenLocalFileInWeb(droppedPath);
                                }
                            }
                        }
                    }
                    break;
                }
                case "scanFolderWithSha256":
                {
                    var folder = payload.GetProperty("path").GetString() ?? "";
                    if (!Directory.Exists(folder)) { SendBridgeReply(id, false, null, "Folder does not exist."); break; }
                    var rootFull = Path.GetFullPath(folder);
                    var textExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ".txt", ".md", ".json", ".js", ".ts", ".css", ".html", ".htm", ".xml", ".csv", ".tsv",
                        ".yaml", ".yml", ".ini", ".cfg", ".bat", ".cmd", ".ps1", ".reg", ".py", ".cs", ".java", ".gradle", ".sh", ".log", ".sql"
                    };
                    var scanned = await Task.Run(() =>
                    {
                        var list = new List<object>();
                        var enumOpts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true };
                        foreach (var file in Directory.EnumerateFiles(rootFull, "*.*", enumOpts).Take(5000))
                        {
                            try
                            {
                                var fi = new FileInfo(file);
                                using var fs = File.OpenRead(file);
                                var hashBytes = SHA256.HashData(fs);
                                var shaHex = Convert.ToHexString(hashBytes).ToLowerInvariant();
                                var rel = Path.GetRelativePath(rootFull, file).Replace('\\', '/');
                                list.Add(new
                                {
                                    relPath = rel,
                                    fullPath = file,
                                    size = fi.Length,
                                    sha256 = shaHex,
                                    isText = textExts.Contains(fi.Extension)
                                });
                            }
                            catch { }
                        }
                        return list;
                    });
                    SendBridgeReply(id, true, new { files = scanned });
                    break;
                }
                case "copyFileBridge":
                {
                    var srcPath = payload.GetProperty("srcPath").GetString() ?? "";
                    var destPath = payload.GetProperty("destPath").GetString() ?? "";
                    if (string.IsNullOrWhiteSpace(srcPath) || !File.Exists(srcPath)) { SendBridgeReply(id, false, null, "Source file missing."); break; }
                    var destDir = Path.GetDirectoryName(destPath);
                    if (!string.IsNullOrEmpty(destDir)) Directory.CreateDirectory(destDir);
                    File.Copy(srcPath, destPath, overwrite: true);
                    SendBridgeReply(id, true, new { copied = true });
                    break;
                }
                case "readTextFileBridge":
                {
                    var fp = payload.GetProperty("path").GetString() ?? "";
                    if (string.IsNullOrWhiteSpace(fp) || !File.Exists(fp)) { SendBridgeReply(id, false, null, "File missing."); break; }
                    SendBridgeReply(id, true, new { content = await File.ReadAllTextAsync(fp, Encoding.UTF8) });
                    break;
                }
                case "webReady":
                {
                    _webReady = true;
                    foreach (var f in _pendingStartupFiles.ToList()) OpenLocalFileInWeb(f);
                    _pendingStartupFiles.Clear();
                    if (_pendingReminderLink != null) OpenReminderLink(_pendingReminderLink);
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "loadState":
                {
                    await _saveStateLock.WaitAsync();
                    string? json;
                    try { json = await LoadAppDataStateAsync(); }
                    finally { _saveStateLock.Release(); }
                    SendBridgeReply(id, true, new { json });
                    break;
                }
                case "saveState":
                {
                    var rawJson = payload.GetProperty("json").GetString() ?? "{}";
                    await _saveStateLock.WaitAsync();
                    try { await SaveAppDataStateAsync(rawJson); }
                    finally { _saveStateLock.Release(); }
                    SendBridgeReply(id, true, new { saved = true });
                    break;
                }
                case "exitFlushDone":
                {
                    SendBridgeReply(id, true, new { ok = true });
                    if (_exitFlushStarted) BeginInvoke(() => Close());
                    break;
                }
                case "clearSyncTempCache":
                {
                    await _saveStateLock.WaitAsync();
                    try { ClearSyncTempCache(); }
                    finally { _saveStateLock.Release(); }
                    SendBridgeReply(id, true, new { cleared = true });
                    break;
                }
                case "resetAllData":
                {
                    await _saveStateLock.WaitAsync();
                    try
                    {
                        RemoveStartupRegistry();
                        ClearSyncTempCache();
                        try { if (File.Exists(_settingsFile)) File.Delete(_settingsFile); } catch { }
                        try { if (File.Exists(_windowStateFile)) File.Delete(_windowStateFile); } catch { }
                        try { if (File.Exists(RefreshTokenFile)) File.Delete(RefreshTokenFile); } catch { }
                        Tasks.Reset();
                        try { _widgets?.ResetAll(); var wf = Path.Combine(_appDataRoot, "Widgets.json"); if (File.Exists(wf)) File.Delete(wf); } catch { }
                        try { if (Directory.Exists(_notesDir)) Directory.Delete(_notesDir, recursive: true); } catch { }
                        try
                        {
                            if (Directory.Exists(_tempDir))
                            {
                                foreach (var f in Directory.GetFiles(_tempDir))
                                {
                                    try { File.Delete(f); } catch { }
                                }
                            }
                        }
                        catch { }
                        EnsureAppDataDirs();
                    }
                    finally { _saveStateLock.Release(); }
                    SendBridgeReply(id, true, new { reset = true });
                    break;
                }
                case "setDesktopBehaviors":
                {
                    _closeBehavior = payload.TryGetProperty("closeBehavior", out var cb) ? cb.GetString() ?? "tray" : _closeBehavior;
                    _minimizeBehavior = payload.TryGetProperty("minimizeBehavior", out var mb) ? mb.GetString() ?? "taskbar" : _minimizeBehavior;
                    _trayEnabled = _closeBehavior == "tray" || _minimizeBehavior == "tray";
                    _trayIcon.Visible = _trayEnabled;
                    bool launchOnStartup = payload.TryGetProperty("launchOnStartup", out var ls) && ls.GetBoolean();
                    string startupMode = payload.TryGetProperty("startupMode", out var sm) ? sm.GetString() ?? "normal" : "normal";
                    ApplyStartupRegistry(launchOnStartup, startupMode);
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "windowAction":
                {
                    var cmd = payload.GetProperty("cmd").GetString() ?? "";
                    if (cmd == "drag")
                    {
                        NativeMethods.ReleaseCapture();
                        NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN, (IntPtr)NativeMethods.HTCAPTION, IntPtr.Zero);
                    }
                    else if (cmd == "minimize")
                    {
                        if (_minimizeBehavior == "tray") { if (_webReady) DispatchToWeb("appMinimized", new { }); _trayIcon.Visible = true; Hide(); }
                        else WindowState = FormWindowState.Minimized;
                    }
                    else if (cmd == "maximize") { WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; SaveWindowState(); }
                    else if (cmd == "close")
                    {
                        if (_closeBehavior == "exit") { _forceExit = true; }
                        Close();
                    }
                    else if (cmd == "hide") Hide();
                    else if (cmd.StartsWith("resize-", StringComparison.Ordinal))
                    {
                        int ht = cmd switch
                        {
                            "resize-n" => NativeMethods.HTTOP,
                            "resize-s" => NativeMethods.HTBOTTOM,
                            "resize-e" => NativeMethods.HTRIGHT,
                            "resize-w" => NativeMethods.HTLEFT,
                            "resize-nw" => NativeMethods.HTTOPLEFT,
                            "resize-ne" => NativeMethods.HTTOPRIGHT,
                            "resize-sw" => NativeMethods.HTBOTTOMLEFT,
                            "resize-se" => NativeMethods.HTBOTTOMRIGHT,
                            _ => 0
                        };
                        if (ht != 0 && WindowState == FormWindowState.Normal)
                        {
                            NativeMethods.ReleaseCapture();
                            NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN, (IntPtr)ht, IntPtr.Zero);
                        }
                    }
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "setBackdrop":
                {
                    var bgStyle = payload.TryGetProperty("bgStyle", out var bg) ? bg.GetString() ?? "white" : "white";
                    var theme = payload.TryGetProperty("theme", out var th) ? th.GetString() ?? "dark" : "dark";
                    var followSystem = payload.TryGetProperty("system", out var sy) && sy.ValueKind == JsonValueKind.True;
                    ApplyRoundedCornersAndTheme(theme is "dark" or "oled", bgStyle == "acrylic", followSystem);
                    ModernTrayMenu.SetTheme(_trayMenu, theme is "dark" or "oled");
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "setAlwaysOnTop":
                    TopMost = payload.GetProperty("enabled").GetBoolean();
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "setTray":
                    _trayEnabled = payload.GetProperty("enabled").GetBoolean();
                    _trayIcon.Visible = _trayEnabled;
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "updateTrayLocale":
                    if (payload.TryGetProperty("showHide", out var sh)) _miShowHide.Text = sh.GetString() ?? _miShowHide.Text;
                    if (payload.TryGetProperty("newNote", out var nn)) _miNewNote.Text = nn.GetString() ?? _miNewNote.Text;
                    if (payload.TryGetProperty("syncNow", out var sn)) _miSyncNow.Text = sn.GetString() ?? _miSyncNow.Text;
                    if (payload.TryGetProperty("settings", out var st)) _miSettings.Text = st.GetString() ?? _miSettings.Text;
                    if (payload.TryGetProperty("exit", out var ex)) _miExit.Text = ex.GetString() ?? _miExit.Text;
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "setHotkey":
                    SendBridgeReply(id, true, new { registered = RegisterShortcut(payload.GetProperty("shortcut").GetString() ?? "Alt+Space") });
                    break;
                case "getDefaultEditorStatus":
                    SendBridgeReply(id, true, new { registered = GetRegisteredExtensions() });
                    break;
                case "registerDefaultEditor":
                {
                    var exts = payload.GetProperty("extensions").EnumerateArray().Select(x => x.GetString() ?? "").Where(x => !string.IsNullOrWhiteSpace(x)).ToList();
                    RegisterDefaultEditorExtensions(exts);
                    SendBridgeReply(id, true, new { ok = true, registered = GetRegisteredExtensions() });
                    break;
                }
                case "unregisterDefaultEditor":
                {
                    var exts = payload.GetProperty("extensions").EnumerateArray().Select(x => x.GetString() ?? "").Where(x => !string.IsNullOrWhiteSpace(x)).ToList();
                    UnregisterDefaultEditorExtensions(exts);
                    SendBridgeReply(id, true, new { ok = true, registered = GetRegisteredExtensions() });
                    break;
                }
                case "openDefaultAppsSettings":
                    Process.Start(new ProcessStartInfo("ms-settings:defaultapps") { UseShellExecute = true });
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "fileExistsAndRead":
                {
                    var fp = payload.GetProperty("path").GetString() ?? "";
                    if (!string.IsNullOrWhiteSpace(fp) && File.Exists(fp))
                    {
                        if (IsBinaryOfficeExt(fp))
                        {
                            var b64 = Convert.ToBase64String(await File.ReadAllBytesAsync(fp));
                            SendBridgeReply(id, true, new { exists = true, content = "", isBinary = true, contentBase64 = b64 });
                        }
                        else
                        {
                            var hint = payload.TryGetProperty("encoding", out var he) && he.ValueKind == JsonValueKind.String ? he.GetString() : null;
                            var dec = DecodeTextSmart(await File.ReadAllBytesAsync(fp), hint);
                            SendBridgeReply(id, true, new { exists = true, content = dec.Text, encoding = dec.Enc, isBinary = false });
                        }
                    }
                    else
                        SendBridgeReply(id, true, new { exists = false, content = "", isBinary = false });
                    break;
                }
                case "saveLocalFile":
                {
                    var fp = payload.GetProperty("path").GetString() ?? "";
                    var content = payload.GetProperty("content").GetString() ?? "";
                    if (string.IsNullOrWhiteSpace(fp)) { SendBridgeReply(id, false, null, "Invalid path."); break; }
                    var encName = payload.TryGetProperty("encoding", out var ep) && ep.ValueKind == JsonValueKind.String ? ep.GetString() : null;
                    await WriteTurkishSafeFileAsync(fp, content, encName);
                    SendBridgeReply(id, true, new { saved = true });
                    break;
                }
                case "localFileDone":
                {
                    var fp = payload.TryGetProperty("path", out var pp) ? pp.GetString() ?? "" : "";
                    if (!string.IsNullOrWhiteSpace(fp)) Program.SignalFileDone(fp);
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "saveLocalFileBase64":
                {
                    var fp = payload.GetProperty("path").GetString() ?? "";
                    var b64 = payload.GetProperty("base64").GetString() ?? "";
                    if (string.IsNullOrWhiteSpace(fp)) { SendBridgeReply(id, false, null, "Invalid path."); break; }
                    await File.WriteAllBytesAsync(fp, Convert.FromBase64String(b64));
                    SendBridgeReply(id, true, new { saved = true });
                    break;
                }
                case "addClipboardRtf":
                {
                    var cText = payload.TryGetProperty("text", out var ctp) ? ctp.GetString() ?? "" : "";
                    var cRtf = payload.TryGetProperty("rtf", out var crp) ? crp.GetString() ?? "" : "";
                    var cMd = payload.TryGetProperty("notepadMd", out var cmp) ? cmp.GetString() ?? "" : "";
                    SendBridgeReply(id, true, new { ok = true });
                    BeginInvoke(async () => { try { await AddRtfToClipboardAsync(cText, cRtf, cMd); } catch { } });
                    break;
                }
                case "getClipboardText":
                {
                    string ct = "";
                    try { if (Clipboard.ContainsText()) ct = Clipboard.GetText(TextDataFormat.UnicodeText); } catch { }
                    SendBridgeReply(id, true, new { text = ct.Length > 2_000_000 ? ct.Substring(0, 2_000_000) : ct });
                    break;
                }
                case "setClipboardText":
                {
                    var clipSetText = payload.TryGetProperty("text", out var stp) ? stp.GetString() ?? "" : "";
                    bool clipSetOk = false;
                    try { if (clipSetText.Length > 0) { Clipboard.SetText(clipSetText, TextDataFormat.UnicodeText); clipSetOk = true; } } catch { }
                    SendBridgeReply(id, true, new { ok = clipSetOk });
                    break;
                }
                case "getClipboardRich":
                {
                    string gText = "", gRtf = "";
                    try
                    {
                        var obj = Clipboard.GetDataObject();
                        if (obj != null && obj.GetDataPresent(DataFormats.Rtf) && !obj.GetDataPresent(DataFormats.Html))
                        {
                            gRtf = obj.GetData(DataFormats.Rtf) as string ?? "";
                            gText = obj.GetData(DataFormats.UnicodeText) as string ?? "";
                        }
                    }
                    catch { }
                    SendBridgeReply(id, true, new { text = gText, rtf = gRtf.Length > 4_000_000 ? "" : gRtf });
                    break;
                }
                case "phoneAction":
                {
                    var kind = payload.TryGetProperty("kind", out var pk) ? pk.GetString() ?? "" : "";
                    var num = payload.TryGetProperty("number", out var pn) ? pn.GetString() ?? "" : "";
                    var ok = WidgetPhoneActions.Run(kind, num);
                    SendBridgeReply(id, true, new { ok });
                    break;
                }
                case "openExternalUrl":
                {
                    var url = payload.TryGetProperty("url", out var up) ? up.GetString() ?? "" : "";
                    if (!IsAllowedExternalUrl(url)) { SendBridgeReply(id, false, null, "Invalid URL scheme."); break; }
                    Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "getUpdateInfo":
                {
                    var exePath = Environment.ProcessPath ?? Application.ExecutablePath;
                    var selfContained = IsSelfContainedBuild(exePath);
                    var assetName = selfContained ? "ByteNotes-Dotnet.exe" : "ByteNotes.exe";
                    SendBridgeReply(id, true, new { isSelfContained = selfContained, assetName, exePath });
                    break;
                }
                case "getIdleMs":
                {
                    SendBridgeReply(id, true, new { ms = Environment.TickCount64 - NativeUseFilter.LastTick });
                    break;
                }
                case "downloadDesktopUpdate":
                {
                    var url = payload.TryGetProperty("url", out var up) ? up.GetString() ?? "" : "";
                    if (!IsAllowedUpdateUrl(url)) { SendBridgeReply(id, false, null, "Invalid update URL."); break; }
                    try
                    {
                        var dlRes = await DownloadDesktopUpdateAsync(url);
                        SendBridgeReply(id, true, new { ok = true, path = dlRes.path, bytes = dlRes.bytes, assetName = dlRes.assetName });
                    }
                    catch (Exception dlEx)
                    {
                        SendBridgeReply(id, false, null, dlEx.Message);
                    }
                    break;
                }
                case "applyDesktopUpdate":
                {
                    var tmpPath = payload.TryGetProperty("path", out var pp) ? pp.GetString() ?? "" : "";
                    try
                    {
                        ApplyDesktopUpdateAndRestart(tmpPath);
                        SendBridgeReply(id, true, new { ok = true });
                    }
                    catch (Exception apEx)
                    {
                        SendBridgeReply(id, false, null, apEx.Message);
                    }
                    break;
                }
                case "showPrintDialog":
                {
                    BeginInvoke(() =>
                    {
                        try { _webView.CoreWebView2?.ShowPrintUI(CoreWebView2PrintDialogKind.Browser); }
                        catch { }
                    });
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "prepareEmailSend":
                {
                    var url = payload.TryGetProperty("url", out var up) ? up.GetString() ?? "" : "";
                    var mode = payload.TryGetProperty("mode", out var mp) ? mp.GetString() ?? "text" : "text";
                    var clipText = payload.TryGetProperty("clipboardText", out var cp) ? cp.GetString() ?? "" : "";
                    var filename = payload.TryGetProperty("filename", out var fnp) ? fnp.GetString() ?? "note.txt" : "note.txt";
                    var fileContent = payload.TryGetProperty("fileContent", out var fcp) ? fcp.GetString() ?? "" : "";
                    var fileBase64 = payload.TryGetProperty("fileBase64", out var fb64) ? fb64.GetString() ?? "" : "";
                    if (!IsAllowedExternalUrl(url)) { SendBridgeReply(id, false, null, "Invalid email URL."); break; }

                    string outPath = "";
                    if (mode == "attachment")
                    {
                        var dir = Path.Combine(_tempDir, "EmailAttachments");
                        Directory.CreateDirectory(dir);
                        outPath = Path.Combine(dir, SafeFileName(filename));
                        if (!string.IsNullOrEmpty(fileBase64))
                            await File.WriteAllBytesAsync(outPath, Convert.FromBase64String(fileBase64));
                        else
                            await WriteTurkishSafeFileAsync(outPath, fileContent);
                        try
                        {
                            var sc = new System.Collections.Specialized.StringCollection { outPath };
                            Clipboard.SetFileDropList(sc);
                        }
                        catch { }
                    }
                    else if (!string.IsNullOrEmpty(clipText))
                    {
                        try { Clipboard.SetText(clipText); } catch { }
                    }
                    Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                    SendBridgeReply(id, true, new { ok = true, filePath = outPath });
                    break;
                }
                case "reminderToasts":
                {
                    var live = new Dictionary<string, (long, long, long)>();
                    if (payload.TryGetProperty("live", out var lv) && lv.ValueKind == JsonValueKind.Object)
                        foreach (var pr in lv.EnumerateObject())
                            if (pr.Value.ValueKind == JsonValueKind.Array && pr.Value.GetArrayLength() == 3)
                                live[pr.Name] = (pr.Value[0].GetInt64(), pr.Value[1].GetInt64(), pr.Value[2].GetInt64());
                    var (closed, open) = ReminderToast.Sync(live);
                    SendBridgeReply(id, true, new { closed = closed.Select(x => new { id = x.Id, at = x.At }), open = open.Select(x => new { id = x.Id, at = x.At }) });
                    break;
                }
                case "showNotification":
                {
                    var nTitle = payload.TryGetProperty("title", out var nt) ? nt.GetString() ?? "Byte Notes" : "Byte Notes";
                    var nBody = payload.TryGetProperty("body", out var nb) ? nb.GetString() ?? "" : "";
                    var nId = payload.TryGetProperty("id", out var ni) ? ni.GetString() ?? "" : "";
                    var nNote = payload.TryGetProperty("noteId", out var nnt) ? nnt.GetString() ?? "" : "";
                    long nAt = payload.TryGetProperty("at", out var na) && na.TryGetInt64(out var nav) ? nav : 0;
                    BeginInvoke(() =>
                    {
                        try
                        {
                            if (ReminderToast.Show(nTitle, nBody, nId, nNote, nAt)) return;
                            bool wasVis = _trayIcon.Visible;
                            if (!wasVis) _trayIcon.Visible = true;
                            _trayIcon.ShowBalloonTip(5000, nTitle, nBody, ToolTipIcon.Info);
                        }
                        catch { }
                    });
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "runLocalScript":
                {
                    var fp = payload.GetProperty("path").GetString() ?? "";
                    var mode = payload.GetProperty("mode").GetString() ?? "";
                    if (string.IsNullOrWhiteSpace(fp) || !File.Exists(fp)) { SendBridgeReply(id, false, null, "File not found."); break; }
                    if (mode == "powershell")
                    {
                        var ext = Path.GetExtension(fp).ToLowerInvariant();
                        var psArgs = ext == ".ps1"
                            ? $"-NoExit -ExecutionPolicy Bypass -File \"{fp}\""
                            : $"-NoExit -Command \"& '{fp.Replace("'", "''")}'\"";
                        Process.Start(new ProcessStartInfo("powershell.exe", psArgs) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(fp) ?? "" });
                    }
                    else if (mode == "cmd")
                    {
                        Process.Start(new ProcessStartInfo("cmd.exe", $"/k \"chcp 65001 >nul && \"{fp}\"\"") { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(fp) ?? "" });
                    }
                    else if (mode == "regedit")
                    {
                        Process.Start(new ProcessStartInfo("regedit.exe", $"\"{fp}\"") { UseShellExecute = true });
                    }
                    else if (mode == "reveal")
                    {
                        Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{fp}\"") { UseShellExecute = true });
                    }
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "runCommand":
                {
                    // Note command lines (/cmd, /bat, /ps1, /run, /reg, /registry). The web side asks the user first.
                    var kind = (payload.TryGetProperty("kind", out var kEl) ? kEl.GetString() : "")?.ToLowerInvariant() ?? "";
                    var command = payload.TryGetProperty("command", out var cEl) ? cEl.GetString() ?? "" : "";
                    try
                    {
                        // /code cards name how they run: "file" or "lines"
                        var how = payload.TryGetProperty("mode", out var mEl) && mEl.ValueKind == JsonValueKind.String ? mEl.GetString() ?? "" : "";
                        if (how.Length > 0) await CodeRunner.RunAsync(kind, command, how, _tempDir);
                        else ExecuteNoteCommand(kind, command, _tempDir);
                        SendBridgeReply(id, true, new { ok = true });
                    }
                    catch (Exception runEx) { SendBridgeReply(id, false, null, runEx.Message); }
                    break;
                }
                // /scheduledtasks (ScheduledTasks.cs)
                case "schedLoad": SendBridgeReply(id, true, new { json = Tasks.LoadStore() }); break;
                case "schedSave": Tasks.SaveStore(payload.GetProperty("json").GetString() ?? "{}"); SendBridgeReply(id, true, new { ok = true }); break;
                case "schedArm": Tasks.Arm(payload); SendBridgeReply(id, true, new { ok = true }); break;
                case "schedCheck": SendBridgeReply(id, true, new { problems = payload.GetProperty("steps").EnumerateArray().Select(ScheduledTaskHost.Problem).ToArray() }); break;
                case "schedMailGet": SendBridgeReply(id, true, Tasks.MailInfo()); break;
                case "schedMailSet":
                    Tasks.SaveMail(payload.GetProperty("address").GetString() ?? "", payload.GetProperty("host").GetString() ?? "", payload.GetProperty("port").GetInt32(), payload.GetProperty("password").GetString() ?? "");
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                case "schedMailTest":
                    try { await Tasks.SendTestMailAsync(payload.GetProperty("subject").GetString() ?? "", payload.GetProperty("body").GetString() ?? ""); SendBridgeReply(id, true, new { ok = true }); }
                    catch (Exception mailEx) { SendBridgeReply(id, false, null, ScheduledTaskHost.Message(mailEx)); }
                    break;
                case "schedPick":
                {
                    var pickKind = payload.GetProperty("kind").GetString();
                    var picked = Array.Empty<string>();
                    if (pickKind == "folder")
                    {
                        using var fd = new FolderBrowserDialog();
                        if (fd.ShowDialog(this) == DialogResult.OK) picked = new[] { fd.SelectedPath };
                    }
                    else
                    {
                        // a shortcut is picked as itself: "open" and "delete" mean the thing that was clicked
                        using var od = new OpenFileDialog { Filter = "*.*|*.*", Multiselect = pickKind == "files", DereferenceLinks = false };
                        if (od.ShowDialog(this) == DialogResult.OK) picked = od.FileNames;
                    }
                    SendBridgeReply(id, true, new { paths = picked });
                    break;
                }
                case "saveFileDialog":
                {
                    var filename = payload.TryGetProperty("filename", out var fn) ? fn.GetString() ?? "note.md" : "note.md";
                    var content = payload.TryGetProperty("content", out var ct) ? ct.GetString() ?? "" : "";
                    using var sfd = new SaveFileDialog { FileName = filename, Filter = "All Files (*.*)|*.*" };
                    if (sfd.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(sfd.FileName))
                    {
                        var sfdEnc = payload.TryGetProperty("encoding", out var se) && se.ValueKind == JsonValueKind.String ? se.GetString() : null;
                        await WriteTurkishSafeFileAsync(sfd.FileName, content, sfdEnc);
                        SendBridgeReply(id, true, new { saved = true, path = sfd.FileName });
                    }
                    else SendBridgeReply(id, true, new { saved = false });
                    break;
                }
                case "saveFileDialogBase64":
                {
                    var filename = payload.TryGetProperty("filename", out var fn) ? fn.GetString() ?? "note.xlsx" : "note.xlsx";
                    var b64 = payload.TryGetProperty("base64", out var b64p) ? b64p.GetString() ?? "" : "";
                    using var sfd = new SaveFileDialog { FileName = filename, Filter = "All Files (*.*)|*.*" };
                    if (sfd.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(sfd.FileName))
                    {
                        await File.WriteAllBytesAsync(sfd.FileName, Convert.FromBase64String(b64));
                        SendBridgeReply(id, true, new { saved = true, path = sfd.FileName });
                    }
                    else SendBridgeReply(id, true, new { saved = false });
                    break;
                }
                case "pickFolder":
                {
                    using var dlg = new FolderBrowserDialog { UseDescriptionForTitle = true, Description = "Select Sync Folder" };
                    var res = dlg.ShowDialog(this);
                    if (res == DialogResult.OK && !string.IsNullOrEmpty(dlg.SelectedPath)) SendBridgeReply(id, true, new { path = dlg.SelectedPath });
                    else SendBridgeReply(id, false, null, "Folder selection cancelled.");
                    break;
                }
                case "readFolderFiles":
                {
                    var folder = payload.GetProperty("path").GetString() ?? "";
                    var exts = payload.TryGetProperty("extensions", out var exProp)
                        ? exProp.EnumerateArray().Select(x => (x.GetString() ?? "").ToLowerInvariant()).ToHashSet()
                        : new HashSet<string> { ".md", ".txt", ".html", ".json", ".enex" };
                    if (!Directory.Exists(folder)) { SendBridgeReply(id, false, null, "Folder does not exist."); break; }
                    var enumOpts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true };
                    var files = new List<object>();
                    foreach (var f in Directory.EnumerateFiles(folder, "*.*", enumOpts).Where(x => exts.Contains(Path.GetExtension(x).ToLowerInvariant())).Take(200))
                    {
                        try
                        {
                            files.Add(new { name = Path.GetFileName(f), path = f, content = File.ReadAllText(f, Encoding.UTF8), updatedAt = File.GetLastWriteTimeUtc(f).ToString("O") });
                        }
                        catch { }
                    }
                    SendBridgeReply(id, true, files);
                    break;
                }
                case "writeTextFile":
                {
                    var filePath = payload.GetProperty("path").GetString() ?? "";
                    var content = payload.GetProperty("content").GetString() ?? "";
                    if (string.IsNullOrWhiteSpace(filePath)) { SendBridgeReply(id, false, null, "Invalid file path."); break; }
                    var dir = Path.GetDirectoryName(filePath);
                    if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                    await File.WriteAllTextAsync(filePath, content, Encoding.UTF8);
                    SendBridgeReply(id, true, new { written = true });
                    break;
                }
                case "httpFetch":
                {
                    var url = payload.GetProperty("url").GetString() ?? "";
                    var method = payload.TryGetProperty("method", out var mp) ? mp.GetString() ?? "GET" : "GET";
                    var respType = payload.TryGetProperty("responseType", out var rt) ? rt.GetString() ?? "text" : "text";
                    using var req = new HttpRequestMessage(new HttpMethod(method), url);

                    string contentType = "application/json";
                    if (payload.TryGetProperty("headers", out var hdrs) && hdrs.ValueKind == JsonValueKind.Object)
                    {
                        foreach (var prop in hdrs.EnumerateObject())
                        {
                            var val = prop.Value.GetString() ?? "";
                            if (prop.Name.Equals("Content-Type", StringComparison.OrdinalIgnoreCase)) contentType = val;
                            else req.Headers.TryAddWithoutValidation(prop.Name, val);
                        }
                    }

                    if (payload.TryGetProperty("bodyBase64", out var b64Prop) && b64Prop.ValueKind == JsonValueKind.String && !string.IsNullOrEmpty(b64Prop.GetString()))
                    {
                        var bytes = Convert.FromBase64String(b64Prop.GetString()!);
                        var byteContent = new ByteArrayContent(bytes);
                        byteContent.Headers.ContentType = MediaTypeHeaderValue.Parse(contentType);
                        req.Content = byteContent;
                    }
                    else if (payload.TryGetProperty("body", out var bodyProp) && bodyProp.ValueKind == JsonValueKind.String)
                    {
                        req.Content = new StringContent(bodyProp.GetString() ?? "", Encoding.UTF8, contentType);
                    }

                    var publicOnly = payload.TryGetProperty("publicOnly", out var po) && po.ValueKind == JsonValueKind.True;
                    using var resp = publicOnly ? await _publicHttp.SendAsync(req, HttpCompletionOption.ResponseHeadersRead) : await _http.SendAsync(req);
                    if (respType == "base64")
                    {
                        var respBytes = await resp.Content.ReadAsByteArrayAsync();
                        SendBridgeReply(id, true, new { status = (int)resp.StatusCode, ok = resp.IsSuccessStatusCode, body = Convert.ToBase64String(respBytes) });
                    }
                    else
                    {
                        string respBody;
                        var maxBytes = payload.TryGetProperty("maxBytes", out var mbp) && mbp.ValueKind == JsonValueKind.Number ? mbp.GetInt32() : 0;
                        if (maxBytes > 0)
                        {
                            // link previews only need the start of a page (title, icon)
                            await using var rs = await resp.Content.ReadAsStreamAsync();
                            var buf = new byte[maxBytes];
                            int total = 0, n;
                            while (total < maxBytes && (n = await rs.ReadAsync(buf.AsMemory(total, maxBytes - total))) > 0) total += n;
                            respBody = Encoding.UTF8.GetString(buf, 0, total);
                        }
                        else respBody = await resp.Content.ReadAsStringAsync();
                        SendBridgeReply(id, true, new { status = (int)resp.StatusCode, ok = resp.IsSuccessStatusCode, body = respBody });
                    }
                    break;
                }
                case "startGoogleOAuth":
                {
                    var clientId = payload.GetProperty("clientId").GetString() ?? "";
                    var scopes = payload.GetProperty("scopes").GetString() ?? "";
                    var clientSecret = payload.TryGetProperty("clientSecret", out var cs) ? cs.GetString() ?? "" : "";
                    clientSecret = BuiltinGoogle.SecretFor(clientId, clientSecret);
                    var tokenData = await RunLoopbackGoogleOAuthPkceAsync(clientId, scopes, clientSecret);
                    SendBridgeReply(id, true, tokenData);
                    break;
                }
                case "refreshGoogleToken":
                {
                    var clientId = payload.TryGetProperty("clientId", out var rci) ? rci.GetString() ?? "" : "";
                    var clientSecret = payload.TryGetProperty("clientSecret", out var rcs) ? rcs.GetString() ?? "" : "";
                    clientSecret = BuiltinGoogle.SecretFor(clientId, clientSecret);
                    var refreshed = await RefreshGoogleAccessTokenAsync(clientId, clientSecret);
                    SendBridgeReply(id, true, refreshed);
                    break;
                }
                case "getBuiltinGoogle":
                {
                    // only the client ID (public anyway); the secret stays in this process
                    SendBridgeReply(id, true, new { clientId = BuiltinGoogle.ClientId });
                    break;
                }
                case "decodeImageToPng":
                {
                    var b64 = payload.TryGetProperty("base64", out var bp) ? bp.GetString() ?? "" : "";
                    if (string.IsNullOrEmpty(b64)) { SendBridgeReply(id, true, new { ok = false }); break; }
                    var raw = Convert.FromBase64String(b64);
                    var png = await Task.Run(() => WicImageDecoder.DecodeToPng(raw));
                    if (png != null && png.Length > 0)
                        SendBridgeReply(id, true, new { ok = true, base64 = Convert.ToBase64String(png) });
                    else
                        SendBridgeReply(id, true, new { ok = false });
                    break;
                }
                case "clearGoogleRefresh":
                {
                    try { if (File.Exists(RefreshTokenFile)) File.Delete(RefreshTokenFile); } catch { }
                    SendBridgeReply(id, true, new { cleared = true });
                    break;
                }
                default:
                    SendBridgeReply(id, false, null, "Unknown action: " + action);
                    break;
            }
        }
        catch (Exception ex)
        {
            if (!string.IsNullOrEmpty(id)) SendBridgeReply(id, false, null, ex.Message);
        }
    }

    private static int GetFreeLoopbackPort()
    {
        try
        {
            var preferred = new TcpListener(IPAddress.Loopback, 51823);
            preferred.Start();
            preferred.Stop();
            return 51823;
        }
        catch (SocketException)
        {
            var l = new TcpListener(IPAddress.Loopback, 0);
            l.Start();
            int port = ((IPEndPoint)l.LocalEndpoint).Port;
            l.Stop();
            return port;
        }
    }

    private static string Base64UrlEncode(byte[] bytes) =>
        Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');

    private static void ApplyStartupRegistry(bool enabled, string startupMode)
    {
        if (Program.IsIsolated) return; // test copy: never change the real startup entry
        try
        {
            using var runKey = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", writable: true);
            if (runKey == null) return;
            if (!enabled)
            {
                runKey.DeleteValue("ByteNotes", throwOnMissingValue: false);
                return;
            }
            var exePath = Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "ByteNotes.exe");
            var flag = startupMode == "tray" ? " --tray" : startupMode == "minimized" ? " --minimized" : "";
            runKey.SetValue("ByteNotes", $"\"{exePath}\"{flag}");
        }
        catch { }
    }

    private static void RemoveStartupRegistry()
    {
        if (Program.IsIsolated) return;
        try
        {
            using var runKey = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", writable: true);
            runKey?.DeleteValue("ByteNotes", throwOnMissingValue: false);
        }
        catch { }
    }

    private static string SafeFileName(string name)
    {
        var sb = new StringBuilder();
        foreach (var ch in name)
        {
            sb.Append(Path.GetInvalidFileNameChars().Contains(ch) ? '_' : ch);
        }
        var s = sb.ToString().Trim();
        return string.IsNullOrEmpty(s) ? "file.bin" : s;
    }

    private static string ExtFromMime(string mime) => mime.ToLowerInvariant() switch
    {
        "image/jpeg" => ".jpg",
        "image/webp" => ".webp",
        "image/gif" => ".gif",
        "image/svg+xml" => ".svg",
        _ => ".png"
    };

    private async Task SaveAppDataStateAsync(string rawJson)
    {
        EnsureAppDataDirs();
        var node = JsonNode.Parse(rawJson);
        if (node is not JsonObject root)
        {
            await File.WriteAllTextAsync(_settingsFile, ProtectSecretsInStateJson(rawJson), Encoding.UTF8);
            return;
        }

        // Write ONLY local notes to %LOCALAPPDATA%\ByteNotes\Notes\Notes.xlsx (+ Media & Attachments).
        // Synced cloud notes in sync mode go to SyncCache\cache.json (the cache shown at start; deleted on sign-out / reset).
        bool isSyncMode = string.Equals(root["mode"]?.GetValue<string>(), "sync", StringComparison.OrdinalIgnoreCase);
        var gSaveObj = root["google"] as JsonObject;
        bool hasGoogleSession = gSaveObj != null && (
            !string.IsNullOrEmpty(gSaveObj["accessToken"]?.GetValue<string>()) ||
            !string.IsNullOrEmpty(gSaveObj["email"]?.GetValue<string>()) ||
            !string.IsNullOrEmpty(gSaveObj["spreadsheetId"]?.GetValue<string>()));
        var xlsxRows = new List<Dictionary<string, string>>();
        var volatileCloudNotes = new JsonArray();
        var usedMediaFiles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var usedAttFiles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (root["notes"] is JsonArray notesArr)
        {
            foreach (var item in notesArr)
            {
                if (item is not JsonObject n) continue;
                string Str(string k) => n[k]?.ToString() ?? "";
                bool BoolVal(string k) => n[k] != null && n[k]!.GetValueKind() == JsonValueKind.True;
                // Shared notes are cloud notes (kept only in the volatile cache) even though they carry isLocalOnly
                bool isShared = n["share"] is JsonObject sh && !string.IsNullOrEmpty(sh["sheetId"]?.ToString());
                bool isLocal = !isShared && (BoolVal("isLocalOnly") || !string.IsNullOrEmpty(Str("localFilePath")) || BoolVal("isCompare"));

                if (isSyncMode && hasGoogleSession && !isLocal)
                {
                    volatileCloudNotes.Add(JsonNode.Parse(n.ToJsonString()));
                    continue;
                }

                var mediaMeta = new JsonArray();
                if (n["media"] is JsonArray mArr)
                {
                    foreach (var mItem in mArr)
                    {
                        if (mItem is not JsonObject m) continue;
                        var mId = m["id"]?.GetValue<string>() ?? Guid.NewGuid().ToString("N");
                        var mime = m["mimeType"]?.GetValue<string>() ?? "image/png";
                        var fname = m["fileName"]?.GetValue<string>() ?? (SafeFileName(mId) + ExtFromMime(mime));
                        var dataUrl = m["dataUrl"]?.GetValue<string>() ?? "";
                        if (!string.IsNullOrEmpty(dataUrl))
                        {
                            int comma = dataUrl.IndexOf(',');
                            if (comma >= 0)
                            {
                                try
                                {
                                    var bytes = Convert.FromBase64String(dataUrl.Substring(comma + 1));
                                    await File.WriteAllBytesAsync(Path.Combine(_mediaDir, fname), bytes);
                                }
                                catch { }
                            }
                        }
                        var clone = JsonNode.Parse(m.ToJsonString())!.AsObject();
                        clone.Remove("dataUrl");
                        clone["fileName"] = fname;
                        usedMediaFiles.Add(fname);
                        mediaMeta.Add(clone);
                    }
                }

                var attMeta = new JsonArray();
                if (n["attachments"] is JsonArray aArr)
                {
                    foreach (var aItem in aArr)
                    {
                        if (aItem is not JsonObject a) continue;
                        var aId = a["id"]?.GetValue<string>() ?? Guid.NewGuid().ToString("N");
                        var origName = SafeFileName(a["name"]?.GetValue<string>() ?? "attachment.bin");
                        var fname = a["fileName"]?.GetValue<string>() ?? (SafeFileName(aId) + "_" + origName);
                        var dataUrl = a["dataUrl"]?.GetValue<string>() ?? "";
                        if (!string.IsNullOrEmpty(dataUrl))
                        {
                            int comma = dataUrl.IndexOf(',');
                            if (comma >= 0)
                            {
                                try
                                {
                                    var bytes = Convert.FromBase64String(dataUrl.Substring(comma + 1));
                                    await File.WriteAllBytesAsync(Path.Combine(_attachmentsDir, fname), bytes);
                                }
                                catch { }
                            }
                        }
                        var clone = JsonNode.Parse(a.ToJsonString())!.AsObject();
                        clone.Remove("dataUrl");
                        clone["fileName"] = fname;
                        usedAttFiles.Add(fname);
                        attMeta.Add(clone);
                    }
                }

                // Persist local note custom background image & per-note style overrides in meta_json
                var localMeta = new JsonObject();
                var customBgDataUrl = n["customBgDataUrl"]?.GetValue<string>() ?? "";
                if (!string.IsNullOrEmpty(customBgDataUrl))
                {
                    int comma = customBgDataUrl.IndexOf(',');
                    if (comma >= 0)
                    {
                        try
                        {
                            var cMime = n["customBgMime"]?.GetValue<string>() ?? "image/jpeg";
                            var cFname = "cbg_" + SafeFileName(Str("id")) + ExtFromMime(cMime);
                            await File.WriteAllBytesAsync(Path.Combine(_mediaDir, cFname), Convert.FromBase64String(customBgDataUrl.Substring(comma + 1)));
                            localMeta["customBgFileName"] = cFname;
                            localMeta["customBgMime"] = cMime;
                            usedMediaFiles.Add(cFname);
                        }
                        catch { }
                    }
                }
                if (n["customBgOpacity"] != null && n["customBgOpacity"]!.GetValueKind() == JsonValueKind.Number) localMeta["customBgOpacity"] = n["customBgOpacity"]!.GetValue<double>();
                if (n["cmdOpacity"] != null && n["cmdOpacity"]!.GetValueKind() == JsonValueKind.Number) localMeta["cmdOpacity"] = n["cmdOpacity"]!.GetValue<double>();
                if (!string.IsNullOrEmpty(Str("lineRuleStyle"))) localMeta["lineRuleStyle"] = Str("lineRuleStyle");
                if (n["showLineNumbers"] != null && (n["showLineNumbers"]!.GetValueKind() == JsonValueKind.True || n["showLineNumbers"]!.GetValueKind() == JsonValueKind.False)) localMeta["showLineNumbers"] = n["showLineNumbers"]!.GetValue<bool>();
                if (n["wordWrap"] != null && (n["wordWrap"]!.GetValueKind() == JsonValueKind.True || n["wordWrap"]!.GetValueKind() == JsonValueKind.False)) localMeta["wordWrap"] = n["wordWrap"]!.GetValue<bool>();
                if (!string.IsNullOrEmpty(Str("color"))) localMeta["color"] = Str("color");
                if (!string.IsNullOrEmpty(Str("fileExt"))) localMeta["fileExt"] = Str("fileExt");
                if (n["order"] != null && n["order"]!.GetValueKind() == JsonValueKind.Number) localMeta["order"] = n["order"]!.GetValue<double>();
                if (!string.IsNullOrEmpty(Str("orderAt"))) localMeta["orderAt"] = Str("orderAt");

                if (n["versions"] is JsonArray verCheck)
                {
                    foreach (var vItem in verCheck)
                    {
                        if (vItem is not JsonObject vObj) continue;
                        if (vObj["media"] is JsonArray vmArr)
                            foreach (var vm in vmArr) { var fn = (vm as JsonObject)?["fileName"]?.GetValue<string>(); if (!string.IsNullOrEmpty(fn)) usedMediaFiles.Add(fn); }
                        if (vObj["attachments"] is JsonArray vaArr)
                            foreach (var va in vaArr) { var fn = (va as JsonObject)?["fileName"]?.GetValue<string>(); if (!string.IsNullOrEmpty(fn)) usedAttFiles.Add(fn); }
                    }
                }

                bool isUnsavedLocal = !string.IsNullOrEmpty(Str("localFilePath")) && BoolVal("dirty");
                var rawContent = Str("content");
                // Large clean external files (>256 KB) stay on disk at localFilePath instead of bloating Notes.xlsx on every keystroke
                var storedContent = (!string.IsNullOrEmpty(Str("localFilePath")) && !isUnsavedLocal && rawContent.Length > 262144) ? "" : rawContent;

                xlsxRows.Add(new Dictionary<string, string>
                {
                    ["id"] = Str("id"),
                    ["title"] = Str("title"),
                    ["content"] = storedContent,
                    ["folder"] = Str("folder"),
                    ["group_id"] = Str("groupId"),
                    ["bg_style"] = Str("bgStyle"),
                    ["font_family"] = Str("fontFamily"),
                    ["font_color"] = Str("fontColor"),
                    ["font_size"] = Str("fontSize"),
                    ["pinned"] = BoolVal("pinned") ? "true" : "false",
                    ["archived"] = BoolVal("archived") ? "true" : "false",
                    ["tags"] = n["tags"]?.ToJsonString() ?? "[]",
                    ["media"] = mediaMeta.ToJsonString(),
                    ["attachments"] = attMeta.ToJsonString(),
                    ["source_provider"] = Str("sourceProvider"),
                    ["source_external_id"] = Str("sourceExternalId"),
                    ["local_file_path"] = Str("localFilePath"),
                    ["unsaved_local"] = isUnsavedLocal ? "true" : "false",
                    ["created_at"] = Str("createdAt"),
                    ["updated_at"] = Str("updatedAt"),
                    ["deleted"] = BoolVal("deleted") ? "true" : "false",
                    ["grid_json"] = n["grid"] != null ? n["grid"]!.ToJsonString() : "",
                    ["icon"] = Str("icon"),
                    ["is_local_only"] = BoolVal("isLocalOnly") ? "true" : "false",
                    ["rich_html"] = Str("richHtml"),
                    ["rich_for"] = Str("richFor"),
                    ["share_json"] = n["share"] is JsonObject shareObj ? shareObj.ToJsonString() : "",
                    // Last 10 earlier versions of the note (title, text, table, formatting), newest first
                    ["versions_json"] = n["versions"] is JsonArray versionsArr && versionsArr.Count > 0 ? versionsArr.ToJsonString() : "",
                    // "delete" / "edit" / "delete,edit": note protected against deletion and/or editing
                    ["protect"] = string.Join(",", new[] { BoolVal("protectDelete") ? "delete" : "", BoolVal("protectEdit") ? "edit" : "" }.Where(s => s.Length > 0)),
                    // Code page picked on the format label (empty = UTF-8)
                    ["encoding"] = Str("encoding") == "utf-8" ? "" : Str("encoding"),
                    ["meta_json"] = localMeta.Count > 0 ? localMeta.ToJsonString() : ""
                });
            }
        }
        XlsxWorkbook.WriteNotes(_xlsxFile, xlsxRows);

        // Prune orphaned files in Notes\Media and Notes\Attachments left behind by deleted notes/attachments
        void PruneOrphans(string dir, HashSet<string> keep)
        {
            try
            {
                if (!Directory.Exists(dir)) return;
                foreach (var fp in Directory.GetFiles(dir))
                {
                    var name = Path.GetFileName(fp);
                    if (!keep.Contains(name))
                    {
                        try { File.Delete(fp); } catch { }
                    }
                }
            }
            catch { }
        }
        PruneOrphans(_mediaDir, usedMediaFiles);
        PruneOrphans(_attachmentsDir, usedAttFiles);

        if (isSyncMode && hasGoogleSession && volatileCloudNotes.Count > 0)
        {
            Directory.CreateDirectory(_syncCacheDir);
            var cacheFile = Path.Combine(_syncCacheDir, "cache.json");
            await File.WriteAllTextAsync(cacheFile + ".tmp", volatileCloudNotes.ToJsonString(), Encoding.UTF8);
            File.Move(cacheFile + ".tmp", cacheFile, overwrite: true);
        }
        else
        {
            ClearSyncTempCache();
        }

        // Save Settings.json atomically (without notes array, with DPAPI-protected tokens)
        var settingsCopy = JsonNode.Parse(root.ToJsonString())!.AsObject();
        settingsCopy.Remove("notes");
        var protectedSettings = ProtectSecretsInStateJson(settingsCopy.ToJsonString());
        var settingsTmp = _settingsFile + ".tmp";
        await File.WriteAllTextAsync(settingsTmp, protectedSettings, Encoding.UTF8);
        File.Move(settingsTmp, _settingsFile, overwrite: true);
    }

    private async Task<string?> LoadAppDataStateAsync()
    {
        EnsureAppDataDirs();
        // One-time migration from legacy <exeDir>\data\bytenotes.json if present
        if (!File.Exists(_settingsFile))
        {
            var legacyFile = Path.Combine(AppContext.BaseDirectory, "data", "bytenotes.json");
            if (File.Exists(legacyFile))
            {
                var legacyRaw = UnprotectSecretsInStateJson(await File.ReadAllTextAsync(legacyFile, Encoding.UTF8));
                await SaveAppDataStateAsync(legacyRaw);
                return legacyRaw;
            }
            return null;
        }

        var settingsRaw = UnprotectSecretsInStateJson(await File.ReadAllTextAsync(_settingsFile, Encoding.UTF8));
        var root = JsonNode.Parse(settingsRaw)?.AsObject();
        if (root == null) return settingsRaw;

        var cacheExists = File.Exists(Path.Combine(_syncCacheDir, "cache.json"));
        if (File.Exists(_xlsxFile) || cacheExists)
        {
            var rows = XlsxWorkbook.ReadNotes(_xlsxFile);
            var notesArr = new JsonArray();
            foreach (var r in rows)
            {
                string G(string k) => r.TryGetValue(k, out var v) ? v : "";
                var mediaArr = new JsonArray();
                try
                {
                    var parsedM = JsonNode.Parse(string.IsNullOrWhiteSpace(G("media")) ? "[]" : G("media"))?.AsArray();
                    if (parsedM != null)
                    {
                        foreach (var mItem in parsedM)
                        {
                            if (mItem is not JsonObject m) continue;
                            var fname = m["fileName"]?.GetValue<string>() ?? "";
                            var mime = m["mimeType"]?.GetValue<string>() ?? "image/png";
                            if (!string.IsNullOrEmpty(fname))
                            {
                                var fp = Path.Combine(_mediaDir, fname);
                                if (File.Exists(fp))
                                    m["dataUrl"] = $"data:{mime};base64,{Convert.ToBase64String(await File.ReadAllBytesAsync(fp))}";
                            }
                            mediaArr.Add(JsonNode.Parse(m.ToJsonString()));
                        }
                    }
                }
                catch { }

                var attArr = new JsonArray();
                try
                {
                    var parsedA = JsonNode.Parse(string.IsNullOrWhiteSpace(G("attachments")) ? "[]" : G("attachments"))?.AsArray();
                    if (parsedA != null)
                    {
                        foreach (var aItem in parsedA)
                        {
                            if (aItem is not JsonObject a) continue;
                            var fname = a["fileName"]?.GetValue<string>() ?? "";
                            var mime = a["mimeType"]?.GetValue<string>() ?? "application/octet-stream";
                            if (!string.IsNullOrEmpty(fname))
                            {
                                var fp = Path.Combine(_attachmentsDir, fname);
                                if (File.Exists(fp))
                                    a["dataUrl"] = $"data:{mime};base64,{Convert.ToBase64String(await File.ReadAllBytesAsync(fp))}";
                            }
                            attArr.Add(JsonNode.Parse(a.ToJsonString()));
                        }
                    }
                }
                catch { }

                JsonNode tagsNode;
                try { tagsNode = JsonNode.Parse(string.IsNullOrWhiteSpace(G("tags")) ? "[]" : G("tags")) ?? new JsonArray(); }
                catch { tagsNode = new JsonArray(); }

                JsonNode? gridNode = null;
                try
                {
                    var gj = G("grid_json");
                    if (!string.IsNullOrWhiteSpace(gj) && gj != "null") gridNode = JsonNode.Parse(gj);
                }
                catch { gridNode = null; }

                var loadedContent = G("content");
                var loadedLocalPath = G("local_file_path");
                var loadedUnsaved = G("unsaved_local") == "true";
                if (string.IsNullOrEmpty(loadedContent) && !loadedUnsaved && !string.IsNullOrEmpty(loadedLocalPath) && File.Exists(loadedLocalPath))
                {
                    try
                    {
                        var fi = new FileInfo(loadedLocalPath);
                        if (fi.Length <= 25 * 1024 * 1024) loadedContent = await File.ReadAllTextAsync(loadedLocalPath, Encoding.UTF8);
                    }
                    catch { }
                }

                var noteObj = new JsonObject
                {
                    ["id"] = G("id"),
                    ["title"] = G("title"),
                    ["content"] = loadedContent,
                    ["folder"] = string.IsNullOrEmpty(G("folder")) ? "Personal" : G("folder"),
                    ["groupId"] = string.IsNullOrEmpty(G("group_id")) ? "grp_personal" : G("group_id"),
                    ["bgStyle"] = string.IsNullOrEmpty(G("bg_style")) ? null : G("bg_style"),
                    ["fontFamily"] = string.IsNullOrEmpty(G("font_family")) ? null : G("font_family"),
                    ["fontColor"] = string.IsNullOrEmpty(G("font_color")) ? null : G("font_color"),
                    ["fontSize"] = int.TryParse(G("font_size"), out var fs) ? fs : null,
                    ["pinned"] = G("pinned") == "true",
                    ["archived"] = G("archived") == "true",
                    ["tags"] = tagsNode,
                    ["media"] = mediaArr,
                    ["attachments"] = attArr,
                    ["grid"] = gridNode,
                    ["sourceProvider"] = G("source_provider"),
                    ["sourceExternalId"] = G("source_external_id"),
                    ["localFilePath"] = G("local_file_path"),
                    ["dirty"] = G("unsaved_local") == "true",
                    // Local notes stay local after restart (they sync only once a sync-service tag like #GoogleDrive is added)
                    ["isLocalOnly"] = !string.IsNullOrEmpty(G("local_file_path")) || G("is_local_only") == "true",
                    ["createdAt"] = G("created_at"),
                    ["updatedAt"] = G("updated_at"),
                    ["deleted"] = G("deleted") == "true",
                    ["icon"] = G("icon"),
                    ["richHtml"] = string.IsNullOrEmpty(G("rich_html")) ? null : G("rich_html"),
                    ["richFor"] = G("rich_for"),
                    ["protectDelete"] = G("protect").Contains("delete"),
                    ["protectEdit"] = G("protect").Contains("edit")
                };
                if (!string.IsNullOrEmpty(G("encoding"))) noteObj["encoding"] = G("encoding");
                try { var vj = G("versions_json"); if (!string.IsNullOrWhiteSpace(vj) && JsonNode.Parse(vj) is JsonArray versionsNode) noteObj["versions"] = versionsNode; } catch { }
                try { var sj = G("share_json"); if (!string.IsNullOrWhiteSpace(sj) && JsonNode.Parse(sj) is JsonObject shareNode) noteObj["share"] = shareNode; } catch { }
                try
                {
                    var mj = G("meta_json");
                    if (!string.IsNullOrWhiteSpace(mj) && JsonNode.Parse(mj) is JsonObject metaNode)
                    {
                        var cFname = metaNode["customBgFileName"]?.GetValue<string>() ?? "";
                        var cMime = metaNode["customBgMime"]?.GetValue<string>() ?? "image/jpeg";
                        if (!string.IsNullOrEmpty(cFname))
                        {
                            var fp = Path.Combine(_mediaDir, cFname);
                            if (File.Exists(fp))
                            {
                                noteObj["customBgDataUrl"] = $"data:{cMime};base64,{Convert.ToBase64String(await File.ReadAllBytesAsync(fp))}";
                                noteObj["customBgMime"] = cMime;
                            }
                        }
                        if (metaNode["customBgOpacity"] != null) noteObj["customBgOpacity"] = metaNode["customBgOpacity"]!.DeepClone();
                        if (metaNode["cmdOpacity"] != null) noteObj["cmdOpacity"] = metaNode["cmdOpacity"]!.DeepClone();
                        if (metaNode["lineRuleStyle"] != null) noteObj["lineRuleStyle"] = metaNode["lineRuleStyle"]!.DeepClone();
                        if (metaNode["showLineNumbers"] != null) noteObj["showLineNumbers"] = metaNode["showLineNumbers"]!.DeepClone();
                        if (metaNode["wordWrap"] != null) noteObj["wordWrap"] = metaNode["wordWrap"]!.DeepClone();
                        if (metaNode["color"] != null) noteObj["color"] = metaNode["color"]!.DeepClone();
                        if (metaNode["fileExt"] != null) noteObj["fileExt"] = metaNode["fileExt"]!.DeepClone();
                        if (metaNode["order"] != null) noteObj["order"] = metaNode["order"]!.DeepClone();
                        if (metaNode["orderAt"] != null) noteObj["orderAt"] = metaNode["orderAt"]!.DeepClone();
                    }
                }
                catch { }
                notesArr.Add(noteObj);
            }
            // Merge the synced-note cache (SyncCache\cache.json, deleted on sign-out),
            // deduplicating by note id and keeping the newest updatedAt.
            var byId = new Dictionary<string, (int Index, DateTimeOffset UpdatedAt, bool Deleted)>(StringComparer.Ordinal);
            static DateTimeOffset ParseNoteUpdated(JsonObject obj)
            {
                var raw = obj["updatedAt"]?.GetValue<string>() ?? "";
                return DateTimeOffset.TryParse(raw, out var dto) ? dto : DateTimeOffset.MinValue;
            }
            for (int i = 0; i < notesArr.Count; i++)
            {
                if (notesArr[i] is JsonObject existingObj)
                {
                    var nid = existingObj["id"]?.GetValue<string>() ?? "";
                    if (!string.IsNullOrEmpty(nid))
                    {
                        var ts = ParseNoteUpdated(existingObj);
                        var del = existingObj["deleted"]?.GetValue<bool>() ?? false;
                        byId[nid] = (i, ts, del);
                    }
                }
            }

            var cachePath = Path.Combine(_syncCacheDir, "cache.json");
            var gLoadObj = root["google"] as JsonObject;
            bool loadHasSession = gLoadObj != null && (
                !string.IsNullOrEmpty(gLoadObj["accessToken"]?.GetValue<string>()) ||
                !string.IsNullOrEmpty(gLoadObj["email"]?.GetValue<string>()) ||
                !string.IsNullOrEmpty(gLoadObj["spreadsheetId"]?.GetValue<string>()));
            if (string.Equals(root["mode"]?.GetValue<string>(), "sync", StringComparison.OrdinalIgnoreCase) && loadHasSession && File.Exists(cachePath))
            {
                try
                {
                    var cachedArr = JsonNode.Parse(await File.ReadAllTextAsync(cachePath, Encoding.UTF8))?.AsArray();
                    if (cachedArr != null)
                    {
                        foreach (var cItem in cachedArr)
                        {
                            if (cItem is not JsonObject cObj) continue;
                            var cloned = JsonNode.Parse(cObj.ToJsonString())?.AsObject();
                            if (cloned == null) continue;
                            var cid = cloned["id"]?.GetValue<string>() ?? "";
                            if (string.IsNullOrEmpty(cid)) continue;
                            var cTs = ParseNoteUpdated(cloned);
                            var cDel = cloned["deleted"]?.GetValue<bool>() ?? false;
                            if (byId.TryGetValue(cid, out var prev))
                            {
                                if (cTs > prev.UpdatedAt || (cTs == prev.UpdatedAt && cDel && !prev.Deleted))
                                {
                                    notesArr[prev.Index] = cloned;
                                    byId[cid] = (prev.Index, cTs, cDel);
                                }
                            }
                            else
                            {
                                byId[cid] = (notesArr.Count, cTs, cDel);
                                notesArr.Add(cloned);
                            }
                        }
                    }
                }
                catch { }
            }
            root["notes"] = notesArr;
        }
        return root.ToJsonString();
    }

    private static string ProtectSecretsInStateJson(string json)
    {
        try
        {
            var node = JsonNode.Parse(json);
            if (node is JsonObject root && root["google"] is JsonObject google)
            {
                foreach (var key in new[] { "accessToken", "clientSecret" })
                {
                    var val = google[key]?.GetValue<string>();
                    if (!string.IsNullOrEmpty(val) && !val.StartsWith("dpapi:", StringComparison.Ordinal))
                    {
                        var encrypted = ProtectedData.Protect(Encoding.UTF8.GetBytes(val), null, DataProtectionScope.CurrentUser);
                        google[key] = "dpapi:" + Convert.ToBase64String(encrypted);
                    }
                }
            }
            return node?.ToJsonString() ?? json;
        }
        catch { return json; }
    }

    private static string UnprotectSecretsInStateJson(string json)
    {
        try
        {
            var node = JsonNode.Parse(json);
            if (node is JsonObject root && root["google"] is JsonObject google)
            {
                foreach (var key in new[] { "accessToken", "clientSecret" })
                {
                    var val = google[key]?.GetValue<string>();
                    if (!string.IsNullOrEmpty(val) && val.StartsWith("dpapi:", StringComparison.Ordinal))
                    {
                        try
                        {
                            var cipherBytes = Convert.FromBase64String(val.Substring(6));
                            var plainBytes = ProtectedData.Unprotect(cipherBytes, null, DataProtectionScope.CurrentUser);
                            google[key] = Encoding.UTF8.GetString(plainBytes);
                        }
                        catch
                        {
                            // Opened under another Windows user/PC -> safe empty fallback
                            google[key] = "";
                        }
                    }
                }
            }
            return node?.ToJsonString() ?? json;
        }
        catch { return json; }
    }

    private static string NormalizeOAuthTokenPart(string? raw, bool lowercase)
    {
        if (string.IsNullOrEmpty(raw)) return "";
        var sb = new StringBuilder(raw.Length);
        foreach (char ch in raw)
        {
            if (char.IsWhiteSpace(ch) || ch == '\u200B' || ch == '\u200C' || ch == '\u200D' || ch == '\uFEFF' || ch == '\u2060')
                continue;
            sb.Append(ch);
        }
        var cleaned = sb.ToString().Trim('\'', '"', '\u201C', '\u201D', '\u2018', '\u2019');
        return lowercase ? cleaned.ToLowerInvariant() : cleaned;
    }

    // ---- Google refresh token (offline access), DPAPI-encrypted, never handed to the web layer ----
    private string RefreshTokenFile => Path.Combine(_appDataRoot, "GoogleRefresh.bin");

    private void SaveRefreshToken(string clientId, string refreshToken)
    {
        try
        {
            var json = JsonSerializer.Serialize(new { clientId, refreshToken });
            var enc = ProtectedData.Protect(Encoding.UTF8.GetBytes(json), null, DataProtectionScope.CurrentUser);
            Directory.CreateDirectory(_appDataRoot);
            File.WriteAllBytes(RefreshTokenFile, enc);
        }
        catch { }
    }

    private (string ClientId, string RefreshToken) LoadRefreshToken()
    {
        try
        {
            if (!File.Exists(RefreshTokenFile)) return ("", "");
            var plain = ProtectedData.Unprotect(File.ReadAllBytes(RefreshTokenFile), null, DataProtectionScope.CurrentUser);
            using var doc = JsonDocument.Parse(Encoding.UTF8.GetString(plain));
            var cid = doc.RootElement.TryGetProperty("clientId", out var c) ? c.GetString() ?? "" : "";
            var rt = doc.RootElement.TryGetProperty("refreshToken", out var r) ? r.GetString() ?? "" : "";
            return (cid, rt);
        }
        catch { return ("", ""); }
    }

    private async Task<object> RefreshGoogleAccessTokenAsync(string clientId, string clientSecret)
    {
        clientId = NormalizeOAuthTokenPart(clientId, lowercase: true);
        clientSecret = NormalizeOAuthTokenPart(clientSecret, lowercase: false);
        var (savedClientId, refreshToken) = LoadRefreshToken();
        if (string.IsNullOrEmpty(refreshToken))
            throw new InvalidOperationException("no_refresh_token");
        // A refresh token only works with the client that issued it
        if (!string.IsNullOrEmpty(savedClientId) && !string.Equals(savedClientId, clientId, StringComparison.Ordinal))
            throw new InvalidOperationException("no_refresh_token (different OAuth client)");

        var form = new Dictionary<string, string>
        {
            ["client_id"] = clientId,
            ["refresh_token"] = refreshToken,
            ["grant_type"] = "refresh_token"
        };
        if (!string.IsNullOrWhiteSpace(clientSecret)) form["client_secret"] = clientSecret;
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        using var resp = await _http.PostAsync("https://oauth2.googleapis.com/token", new FormUrlEncodedContent(form), cts.Token);
        var body = await resp.Content.ReadAsStringAsync(cts.Token);
        if (!resp.IsSuccessStatusCode)
        {
            // invalid_grant: revoked, password changed, or expired (OAuth app in "Testing" -> 7 days)
            if (body.Contains("invalid_grant", StringComparison.OrdinalIgnoreCase))
            {
                try { File.Delete(RefreshTokenFile); } catch { }
            }
            throw new InvalidOperationException("Token refresh failed (" + (int)resp.StatusCode + "): " + body);
        }
        using var td = JsonDocument.Parse(body);
        var accessToken = td.RootElement.TryGetProperty("access_token", out var at) ? at.GetString() ?? "" : "";
        var expiresIn = td.RootElement.TryGetProperty("expires_in", out var ei) ? ei.GetInt32() : 3500;
        if (td.RootElement.TryGetProperty("refresh_token", out var nrt) && !string.IsNullOrEmpty(nrt.GetString()))
            SaveRefreshToken(clientId, nrt.GetString()!);
        if (string.IsNullOrEmpty(accessToken))
            throw new InvalidOperationException("Token refresh returned no access_token.");
        return new { access_token = accessToken, expires_in = expiresIn };
    }

    private async Task<object> RunLoopbackGoogleOAuthPkceAsync(string clientId, string scopes, string clientSecret)
    {
        clientId = NormalizeOAuthTokenPart(clientId, lowercase: true);
        clientSecret = NormalizeOAuthTokenPart(clientSecret, lowercase: false);
        if (clientId.StartsWith("gocspx-", StringComparison.OrdinalIgnoreCase) ||
            clientSecret.EndsWith(".apps.googleusercontent.com", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Client ID and Client Secret appear to be swapped.");
        if (string.IsNullOrEmpty(clientId) || !clientId.EndsWith(".apps.googleusercontent.com", StringComparison.Ordinal) || clientId.Length <= ".apps.googleusercontent.com".Length)
            throw new InvalidOperationException("Invalid Google OAuth Client ID format. It must end with .apps.googleusercontent.com.");

        int port = GetFreeLoopbackPort();
        string redirectUri = $"http://127.0.0.1:{port}/callback";

        var verifierBytes = new byte[32];
        RandomNumberGenerator.Fill(verifierBytes);
        string codeVerifier = Base64UrlEncode(verifierBytes);
        string codeChallenge = Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(codeVerifier)));

        var stateBytes = new byte[16];
        RandomNumberGenerator.Fill(stateBytes);
        string expectedState = Convert.ToHexString(stateBytes).ToLowerInvariant();

        using var listener = new HttpListener();
        listener.Prefixes.Add($"http://127.0.0.1:{port}/");
        listener.Start();

        string authUrl =
            "https://accounts.google.com/o/oauth2/v2/auth" +
            $"?client_id={Uri.EscapeDataString(clientId)}" +
            $"&redirect_uri={Uri.EscapeDataString(redirectUri)}" +
            "&response_type=code" +
            $"&scope={Uri.EscapeDataString(scopes)}" +
            $"&state={Uri.EscapeDataString(expectedState)}" +
            $"&code_challenge={Uri.EscapeDataString(codeChallenge)}" +
            "&code_challenge_method=S256" +
            "&access_type=offline&prompt=select_account%20consent";

        Process.Start(new ProcessStartInfo(authUrl) { UseShellExecute = true });

        using var cts = new CancellationTokenSource(TimeSpan.FromMinutes(3));
        using var cancelReg = cts.Token.Register(() => { try { listener.Stop(); } catch { } });

        try
        {
            HttpListenerContext? cbCtx = null;
            while (true)
            {
                var nextCtx = await listener.GetContextAsync().WaitAsync(cts.Token);
                var reqPath = nextCtx.Request.Url?.AbsolutePath ?? "/";
                if (string.Equals(reqPath, "/callback", StringComparison.OrdinalIgnoreCase))
                {
                    cbCtx = nextCtx;
                    break;
                }
                nextCtx.Response.StatusCode = 404;
                nextCtx.Response.Close();
            }
            var ctx = cbCtx;
            var code = ctx.Request.QueryString["code"] ?? "";
            var err = ctx.Request.QueryString["error"] ?? "";
            var returnedState = ctx.Request.QueryString["state"] ?? "";
            bool stateValid = !string.IsNullOrEmpty(returnedState) && string.Equals(returnedState, expectedState, StringComparison.Ordinal);

            string html = !stateValid
                ? "<html><body style='font-family:sans-serif;background:#141920;color:#fca5a5;padding:32px;'><h3>Sign-in blocked: OAuth state mismatch (CSRF protection).</h3></body></html>"
                : string.IsNullOrEmpty(code)
                ? $"<html><body style='font-family:sans-serif;background:#141920;color:#fca5a5;padding:32px;'><h3>Sign-in cancelled or failed ({WebUtility.HtmlEncode(err)}).</h3></body></html>"
                : "<html><body style='font-family:sans-serif;background:#141920;color:#eef2f7;padding:32px;'><h3>Signed in to Byte Notes! You may close this tab.</h3></body></html>";
            var outBytes = Encoding.UTF8.GetBytes(html);
            ctx.Response.ContentType = "text/html; charset=utf-8";
            await ctx.Response.OutputStream.WriteAsync(outBytes, cts.Token);
            ctx.Response.Close();
            listener.Stop();

            if (!stateValid)
                throw new InvalidOperationException("Google OAuth state mismatch (CSRF protection triggered).");
            if (string.IsNullOrEmpty(code))
                throw new InvalidOperationException("Google OAuth failed: " + (string.IsNullOrEmpty(err) ? "no authorization code returned." : err));

            var form = new Dictionary<string, string>
            {
                ["client_id"] = clientId,
                ["code"] = code,
                ["code_verifier"] = codeVerifier,
                ["redirect_uri"] = redirectUri,
                ["grant_type"] = "authorization_code"
            };
            if (!string.IsNullOrWhiteSpace(clientSecret)) form["client_secret"] = clientSecret;

            using var tokenResp = await _http.PostAsync("https://oauth2.googleapis.com/token", new FormUrlEncodedContent(form), cts.Token);
            var tokenBody = await tokenResp.Content.ReadAsStringAsync(cts.Token);
            if (!tokenResp.IsSuccessStatusCode)
                throw new InvalidOperationException("Token exchange failed: " + tokenBody);

            using var td = JsonDocument.Parse(tokenBody);
            var accessToken = td.RootElement.TryGetProperty("access_token", out var at) ? at.GetString() ?? "" : "";
            var expiresIn = td.RootElement.TryGetProperty("expires_in", out var ei) ? ei.GetInt32() : 3500;
            if (string.IsNullOrEmpty(accessToken))
                throw new InvalidOperationException("Token response missing access_token.");
            // access_type=offline + prompt=consent: keep the refresh token (DPAPI) so the 1-hour access token
            // can be renewed silently instead of the session dropping with 401
            var refreshToken = td.RootElement.TryGetProperty("refresh_token", out var rt) ? rt.GetString() ?? "" : "";
            if (!string.IsNullOrEmpty(refreshToken)) SaveRefreshToken(clientId, refreshToken);
            return new { access_token = accessToken, expires_in = expiresIn, has_refresh = !string.IsNullOrEmpty(refreshToken) };
        }
        catch (OperationCanceledException) { throw new TimeoutException("Google sign-in timed out after 3 minutes."); }
        catch (HttpListenerException) when (cts.IsCancellationRequested) { throw new TimeoutException("Google sign-in timed out after 3 minutes."); }
    }

    private static bool IsSelfContainedBuild(string exePath)
    {
        try
        {
            foreach (var attr in typeof(MainForm).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>())
            {
                if (string.Equals(attr.Key, "BnSelfContained", StringComparison.OrdinalIgnoreCase))
                {
                    if (string.Equals(attr.Value, "true", StringComparison.OrdinalIgnoreCase)) return true;
                    if (string.Equals(attr.Value, "false", StringComparison.OrdinalIgnoreCase)) return false;
                }
            }
        }
        catch { }
        try
        {
            var name = Path.GetFileName(exePath) ?? "";
            if (name.IndexOf("dotnet", StringComparison.OrdinalIgnoreCase) >= 0) return true;
            if (File.Exists(exePath) && new FileInfo(exePath).Length > 20_000_000) return true;
        }
        catch { }
        return false;
    }

    private static bool IsAllowedUpdateUrl(string url)
    {
        if (string.IsNullOrWhiteSpace(url)) return false;
        if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out var uri)) return false;
        if (!string.Equals(uri.Scheme, "https", StringComparison.OrdinalIgnoreCase)) return false;
        var host = uri.Host.ToLowerInvariant();
        if (host == "github.com" && uri.AbsolutePath.StartsWith("/EgeGurkan/ByteNotes/", StringComparison.OrdinalIgnoreCase)) return true;
        if (host == "objects.githubusercontent.com" || host == "release-assets.githubusercontent.com") return true;
        return false;
    }

    private async Task<(string path, long bytes, string assetName)> DownloadDesktopUpdateAsync(string url)
    {
        var exePath = Environment.ProcessPath ?? Application.ExecutablePath;
        if (string.IsNullOrWhiteSpace(exePath) || !File.Exists(exePath))
            throw new InvalidOperationException("Cannot locate running executable.");
        var assetName = IsSelfContainedBuild(exePath) ? "ByteNotes-Dotnet.exe" : "ByteNotes.exe";
        var tmpPath = exePath + ".update.tmp";
        try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }

        using var dlClient = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
        dlClient.DefaultRequestHeaders.UserAgent.ParseAdd("ByteNotes-Desktop/1.0");
        using var resp = await dlClient.GetAsync(url, HttpCompletionOption.ResponseHeadersRead);
        if (!resp.IsSuccessStatusCode)
            throw new InvalidOperationException($"Update download failed (HTTP {(int)resp.StatusCode}).");

        long total = resp.Content.Headers.ContentLength ?? -1;
        long downloaded = 0;
        var lastEmit = Environment.TickCount64;
        try
        {
            await using var netStream = await resp.Content.ReadAsStreamAsync();
            await using (var fs = new FileStream(tmpPath, FileMode.Create, FileAccess.Write, FileShare.None, 65536, useAsync: true))
            {
                var buf = new byte[65536];
                int read;
                while ((read = await netStream.ReadAsync(buf, 0, buf.Length)) > 0)
                {
                    await fs.WriteAsync(buf, 0, read);
                    downloaded += read;
                    var now = Environment.TickCount64;
                    if (now - lastEmit >= 120)
                    {
                        lastEmit = now;
                        int pct = total > 0 ? (int)Math.Min(100, (downloaded * 100L) / total) : -1;
                        DispatchToWeb("updateProgress", new { stage = "downloading", percent = pct, downloaded, total });
                    }
                }
                await fs.FlushAsync();
            }

            if (downloaded < 1_000_000)
                throw new InvalidOperationException("Downloaded update file is unexpectedly small.");
            var hdr = new byte[2];
            using (var checkFs = File.OpenRead(tmpPath))
            {
                if (checkFs.Read(hdr, 0, 2) < 2 || hdr[0] != (byte)'M' || hdr[1] != (byte)'Z')
                    throw new InvalidOperationException("Downloaded file is not a valid Windows executable.");
            }
            if (total > 0 && downloaded != total)
                throw new InvalidOperationException("Update download is incomplete.");
            // Only this app, and never an older version (its known holes would come back)
            var got = System.Diagnostics.FileVersionInfo.GetVersionInfo(tmpPath);
            var cur = System.Diagnostics.FileVersionInfo.GetVersionInfo(exePath);
            if (!string.Equals(got.ProductName, "Byte Notes", StringComparison.Ordinal)
                || !Version.TryParse(got.FileVersion, out var gotV) || (Version.TryParse(cur.FileVersion, out var curV) && gotV < curV))
                throw new InvalidOperationException("Downloaded file is not a newer Byte Notes.");
            DispatchToWeb("updateProgress", new { stage = "downloading", percent = 100, downloaded, total = total > 0 ? total : downloaded });
            return (tmpPath, downloaded, assetName);
        }
        catch
        {
            try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
            throw;
        }
    }

    private void ApplyDesktopUpdateAndRestart(string tmpPath)
    {
        var exePath = Environment.ProcessPath ?? Application.ExecutablePath;
        if (string.IsNullOrWhiteSpace(exePath) || !File.Exists(exePath))
            throw new InvalidOperationException("Cannot locate running executable.");
        var expectedTmp = exePath + ".update.tmp";
        if (string.IsNullOrWhiteSpace(tmpPath) || !string.Equals(Path.GetFullPath(tmpPath), Path.GetFullPath(expectedTmp), StringComparison.OrdinalIgnoreCase) || !File.Exists(expectedTmp))
            throw new InvalidOperationException("Downloaded update file not found.");

        SaveWindowState();
        try { if (_saveStateLock.Wait(3000)) _saveStateLock.Release(); } catch { }

        var oldPath = exePath + ".old";
        try { if (File.Exists(oldPath)) File.Delete(oldPath); } catch { }

        File.Move(exePath, oldPath, overwrite: true);
        try
        {
            File.Move(expectedTmp, exePath, overwrite: true);
        }
        catch
        {
            try { if (!File.Exists(exePath) && File.Exists(oldPath)) File.Move(oldPath, exePath, overwrite: true); } catch { }
            throw;
        }

        var psi = new ProcessStartInfo(exePath)
        {
            UseShellExecute = false,
            WorkingDirectory = Path.GetDirectoryName(exePath) ?? Environment.CurrentDirectory
        };
        psi.ArgumentList.Add(Program.WaitExitPrefix + Environment.ProcessId);
        psi.ArgumentList.Add(Program.CleanupOldPrefix + oldPath);
        if (!Visible) psi.ArgumentList.Add("--tray");
        else if (WindowState == FormWindowState.Minimized) psi.ArgumentList.Add("--minimized");

        try
        {
            Process.Start(psi)?.Dispose();
        }
        catch
        {
            // Roll back if the new binary failed to launch
            try
            {
                if (File.Exists(exePath)) File.Delete(exePath);
                if (File.Exists(oldPath)) File.Move(oldPath, exePath, overwrite: true);
            }
            catch { }
            throw;
        }

        _forceExit = true;
        _exitFlushStarted = true;
        BeginInvoke(() =>
        {
            try { _widgets?.HideAllForExit(); } catch { }
            try { _trayIcon.Visible = false; } catch { }
            try { Close(); } catch { }
            try { Application.Exit(); } catch { }
        });
    }
}
