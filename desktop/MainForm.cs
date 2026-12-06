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

public sealed class MainForm : Form
{
    private const int HOTKEY_ID = 0xB7E1;
    private const int RESIZE_BORDER = 7;
    private const string ProgId = "ByteNotes.File";

    private readonly WebView2 _webView = new();
    private readonly NotifyIcon _trayIcon = new();
    private readonly ContextMenuStrip _trayMenu = new();
    private readonly ToolStripMenuItem _miShowHide = new("Show / Hide Byte Notes");
    private readonly ToolStripMenuItem _miNewNote = new("New Note");
    private readonly ToolStripMenuItem _miSyncNow = new("Sync Now");
    private readonly ToolStripMenuItem _miSettings = new("Settings");
    private readonly ToolStripMenuItem _miExit = new("Exit");
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(35) };
    private readonly CancellationTokenSource _pipeCts = new();
    private readonly List<string> _pendingStartupFiles = new();

    private readonly string _dataDir;
    private readonly string _stateFile;
    private bool _trayEnabled = true;
    private bool _forceExit;
    private bool _hotkeyRegistered;
    private bool _webReady;

    public MainForm(string[]? startupArgs = null)
    {
        Text = "Byte Notes";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1080, 720);
        MinimumSize = new Size(560, 420);
        BackColor = Color.FromArgb(24, 28, 34);
        DoubleBuffered = true;

        _dataDir = Path.Combine(AppContext.BaseDirectory, "data");
        Directory.CreateDirectory(_dataDir);
        _stateFile = Path.Combine(_dataDir, "bytenotes.json");

        if (startupArgs != null)
        {
            foreach (var arg in startupArgs)
            {
                if (!string.IsNullOrWhiteSpace(arg) && File.Exists(arg))
                    _pendingStartupFiles.Add(Path.GetFullPath(arg));
            }
        }

        Icon = LoadEmbeddedIcon();
        SetupTray();

        _webView.Dock = DockStyle.Fill;
        Controls.Add(_webView);

        Load += async (_, _) => await InitializeAsync();
        FormClosing += OnFormClosing;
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

        _trayIcon.Icon = Icon;
        _trayIcon.Text = "Byte Notes";
        _trayIcon.ContextMenuStrip = _trayMenu;
        _trayIcon.Visible = _trayEnabled;
        _trayIcon.DoubleClick += (_, _) => ToggleWindowVisibility();
    }

    private async Task InitializeAsync()
    {
        ApplyRoundedCornersAndTheme(dark: true, acrylic: false);
        RegisterShortcut("Alt+Space");
        StartSingleInstancePipeServer();

        var wv2Data = Path.Combine(_dataDir, "webview2");
        Directory.CreateDirectory(wv2Data);
        var env = await CoreWebView2Environment.CreateAsync(null, wv2Data);
        await _webView.EnsureCoreWebView2Async(env);

        _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
        _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
        _webView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;

        var html = LoadEmbeddedHtml();
        var wwwDir = Path.Combine(_dataDir, "www");
        Directory.CreateDirectory(wwwDir);
        await File.WriteAllTextAsync(Path.Combine(wwwDir, "index.html"), html, Encoding.UTF8);
        _webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
            "appassets.bytenotes.local",
            wwwDir,
            CoreWebView2HostResourceAccessKind.Allow);
        _webView.CoreWebView2.Navigate("https://appassets.bytenotes.local/index.html");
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
                        ShowAndFocus();
                        if (!string.IsNullOrWhiteSpace(msg) && msg != "__ACTIVATE__")
                        {
                            foreach (var line in msg.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                            {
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

    private void OpenLocalFileInWeb(string filePath)
    {
        try
        {
            var full = Path.GetFullPath(filePath);
            if (!File.Exists(full)) return;
            var content = File.ReadAllText(full, Encoding.UTF8);
            if (_webReady) DispatchToWeb("openLocalFile", new { path = full, content });
            else _pendingStartupFiles.Add(full);
        }
        catch { }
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

    private void ApplyRoundedCornersAndTheme(bool dark, bool acrylic)
    {
        try
        {
            int round = NativeMethods.DWMWCP_ROUND;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));

            int useDark = dark ? 1 : 0;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_USE_IMMERSIVE_DARK_MODE, ref useDark, sizeof(int));

            int backdrop = acrylic ? NativeMethods.DWMSBT_TRANSIENTWINDOW : NativeMethods.DWMSBT_NONE;
            NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_SYSTEMBACKDROP_TYPE, ref backdrop, sizeof(int));

            if (acrylic)
            {
                var margins = new NativeMethods.MARGINS { Left = -1, Right = -1, Top = -1, Bottom = -1 };
                NativeMethods.DwmExtendFrameIntoClientArea(Handle, ref margins);
                BackColor = Color.Black;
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
        if (Visible && WindowState != FormWindowState.Minimized) Hide();
        else ShowAndFocus();
    }

    private void ShowAndFocus()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        BringToFront();
    }

    private void OnFormClosing(object? sender, FormClosingEventArgs e)
    {
        if (!_forceExit && _trayEnabled && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Hide();
            return;
        }
        _pipeCts.Cancel();
        if (_hotkeyRegistered) NativeMethods.UnregisterHotKey(Handle, HOTKEY_ID);
        _trayIcon.Visible = false;
        _trayIcon.Dispose();
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == NativeMethods.WM_HOTKEY && m.WParam.ToInt32() == HOTKEY_ID)
        {
            ToggleWindowVisibility();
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

    private void DispatchToWeb(string eventName, object data)
    {
        if (_webView.CoreWebView2 == null) return;
        _webView.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { @event = eventName, data }));
    }

    private void SendBridgeReply(string id, bool ok, object? data = null, string? error = null)
    {
        if (_webView.CoreWebView2 == null) return;
        _webView.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { id, ok, data, error }));
    }

    private static List<string> GetRegisteredExtensions()
    {
        var result = new List<string>();
        foreach (var ext in new[] { ".txt", ".json", ".bat", ".cmd", ".ps1", ".reg" })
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

    private async void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string id = "";
        try
        {
            using var doc = JsonDocument.Parse(e.TryGetWebMessageAsString());
            var root = doc.RootElement;
            id = root.TryGetProperty("id", out var idProp) ? idProp.GetString() ?? "" : "";
            var action = root.GetProperty("action").GetString() ?? "";
            var payload = root.TryGetProperty("payload", out var p) ? p : default;

            switch (action)
            {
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
                        ".txt", ".md", ".json", ".js", ".ts", ".css", ".html", ".htm", ".xml", ".csv",
                        ".yaml", ".yml", ".ini", ".cfg", ".bat", ".cmd", ".ps1", ".reg", ".py", ".cs", ".java", ".gradle", ".sh", ".log", ".sql"
                    };
                    var scanned = await Task.Run(() =>
                    {
                        var list = new List<object>();
                        foreach (var file in Directory.EnumerateFiles(rootFull, "*.*", SearchOption.AllDirectories).Take(5000))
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
                    SendBridgeReply(id, true, new { ok = true });
                    break;
                }
                case "loadState":
                {
                    var rawJson = File.Exists(_stateFile) ? await File.ReadAllTextAsync(_stateFile, Encoding.UTF8) : null;
                    var json = rawJson != null ? UnprotectSecretsInStateJson(rawJson) : null;
                    SendBridgeReply(id, true, new { json });
                    break;
                }
                case "saveState":
                {
                    var rawJson = payload.GetProperty("json").GetString() ?? "{}";
                    var protectedJson = ProtectSecretsInStateJson(rawJson);
                    await File.WriteAllTextAsync(_stateFile, protectedJson, Encoding.UTF8);
                    SendBridgeReply(id, true, new { saved = true });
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
                    else if (cmd == "minimize") { if (_trayEnabled) Hide(); else WindowState = FormWindowState.Minimized; }
                    else if (cmd == "maximize") WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
                    else if (cmd == "close") Close();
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
                    ApplyRoundedCornersAndTheme(theme is "dark" or "oled", bgStyle == "acrylic");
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
                        SendBridgeReply(id, true, new { exists = true, content = await File.ReadAllTextAsync(fp, Encoding.UTF8) });
                    else
                        SendBridgeReply(id, true, new { exists = false, content = "" });
                    break;
                }
                case "saveLocalFile":
                {
                    var fp = payload.GetProperty("path").GetString() ?? "";
                    var content = payload.GetProperty("content").GetString() ?? "";
                    if (string.IsNullOrWhiteSpace(fp)) { SendBridgeReply(id, false, null, "Invalid path."); break; }
                    await File.WriteAllTextAsync(fp, content, Encoding.UTF8);
                    SendBridgeReply(id, true, new { saved = true });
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
                        Process.Start(new ProcessStartInfo("cmd.exe", $"/k \"\"{fp}\"\"") { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(fp) ?? "" });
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
                case "saveFileDialog":
                {
                    var filename = payload.TryGetProperty("filename", out var fn) ? fn.GetString() ?? "note.md" : "note.md";
                    var content = payload.TryGetProperty("content", out var ct) ? ct.GetString() ?? "" : "";
                    using var sfd = new SaveFileDialog { FileName = filename, Filter = "All Files (*.*)|*.*" };
                    if (sfd.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(sfd.FileName))
                    {
                        await File.WriteAllTextAsync(sfd.FileName, content, Encoding.UTF8);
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
                    var files = Directory.EnumerateFiles(folder, "*.*", SearchOption.AllDirectories)
                        .Where(f => exts.Contains(Path.GetExtension(f).ToLowerInvariant())).Take(200)
                        .Select(f => new { name = Path.GetFileName(f), path = f, content = File.ReadAllText(f, Encoding.UTF8), updatedAt = File.GetLastWriteTimeUtc(f).ToString("O") })
                        .ToList();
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

                    using var resp = await _http.SendAsync(req);
                    if (respType == "base64")
                    {
                        var respBytes = await resp.Content.ReadAsByteArrayAsync();
                        SendBridgeReply(id, true, new { status = (int)resp.StatusCode, ok = resp.IsSuccessStatusCode, body = Convert.ToBase64String(respBytes) });
                    }
                    else
                    {
                        var respBody = await resp.Content.ReadAsStringAsync();
                        SendBridgeReply(id, true, new { status = (int)resp.StatusCode, ok = resp.IsSuccessStatusCode, body = respBody });
                    }
                    break;
                }
                case "startGoogleOAuth":
                {
                    var clientId = payload.GetProperty("clientId").GetString() ?? "";
                    var scopes = payload.GetProperty("scopes").GetString() ?? "";
                    var clientSecret = payload.TryGetProperty("clientSecret", out var cs) ? cs.GetString() ?? "" : "";
                    var tokenData = await RunLoopbackGoogleOAuthPkceAsync(clientId, scopes, clientSecret);
                    SendBridgeReply(id, true, tokenData);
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
        var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        int port = ((IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return port;
    }

    private static string Base64UrlEncode(byte[] bytes) =>
        Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');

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

    private async Task<object> RunLoopbackGoogleOAuthPkceAsync(string clientId, string scopes, string clientSecret)
    {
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
            "&access_type=offline&prompt=consent";

        Process.Start(new ProcessStartInfo(authUrl) { UseShellExecute = true });

        using var cts = new CancellationTokenSource(TimeSpan.FromMinutes(3));
        using var cancelReg = cts.Token.Register(() => { try { listener.Stop(); } catch { } });

        try
        {
            var ctx = await listener.GetContextAsync().WaitAsync(cts.Token);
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
            return new { access_token = accessToken, expires_in = expiresIn };
        }
        catch (OperationCanceledException) { throw new TimeoutException("Google sign-in timed out after 3 minutes."); }
        catch (HttpListenerException) when (cts.IsCancellationRequested) { throw new TimeoutException("Google sign-in timed out after 3 minutes."); }
    }
}
