using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ByteNotes;

public sealed class MainForm : Form
{
    private const int HOTKEY_ID = 0xB7E1;
    private const int RESIZE_BORDER = 7;

    private readonly WebView2 _webView = new();
    private readonly NotifyIcon _trayIcon = new();
    private readonly ContextMenuStrip _trayMenu = new();
    private readonly ToolStripMenuItem _miShowHide = new("Show / Hide Byte Notes");
    private readonly ToolStripMenuItem _miNewNote = new("New Note");
    private readonly ToolStripMenuItem _miSyncNow = new("Sync Now");
    private readonly ToolStripMenuItem _miSettings = new("Settings");
    private readonly ToolStripMenuItem _miExit = new("Exit");
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(25) };

    private readonly string _dataDir;
    private readonly string _stateFile;
    private bool _trayEnabled = true;
    private bool _forceExit;
    private bool _hotkeyRegistered;

    public MainForm()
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

        Icon = CreateAppIcon();
        SetupTray();

        _webView.Dock = DockStyle.Fill;
        Controls.Add(_webView);

        Load += async (_, _) => await InitializeAsync();
        FormClosing += OnFormClosing;
    }

    private static Icon CreateAppIcon()
    {
        using var bmp = new Bitmap(32, 32);
        using var g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(Color.Transparent);
        using var bg = new SolidBrush(Color.FromArgb(26, 33, 44));
        using var border = new Pen(Color.FromArgb(99, 179, 255), 2f);
        g.FillEllipse(bg, 2, 2, 28, 28);
        g.DrawEllipse(border, 2, 2, 28, 28);
        using var font = new Font("Consolas", 9.5f, FontStyle.Bold);
        using var fg = new SolidBrush(Color.FromArgb(232, 240, 252));
        g.DrawString("0x", font, fg, 5f, 8f);
        return Icon.FromHandle(bmp.GetHicon());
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
        if (_hotkeyRegistered)
        {
            NativeMethods.UnregisterHotKey(Handle, HOTKEY_ID);
            _hotkeyRegistered = false;
        }
        if (string.IsNullOrWhiteSpace(shortcut)) return false;

        uint mods = NativeMethods.MOD_NOREPEAT;
        uint vk = 0;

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
                case "loadState":
                {
                    var json = File.Exists(_stateFile) ? await File.ReadAllTextAsync(_stateFile, Encoding.UTF8) : null;
                    SendBridgeReply(id, true, new { json });
                    break;
                }
                case "saveState":
                {
                    var json = payload.GetProperty("json").GetString() ?? "{}";
                    await File.WriteAllTextAsync(_stateFile, json, Encoding.UTF8);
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
                    else if (cmd == "minimize")
                    {
                        if (_trayEnabled) Hide();
                        else WindowState = FormWindowState.Minimized;
                    }
                    else if (cmd == "maximize")
                    {
                        WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
                    }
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
                    if (payload.TryGetProperty("body", out var bodyProp) && bodyProp.ValueKind == JsonValueKind.String)
                        req.Content = new StringContent(bodyProp.GetString() ?? "", Encoding.UTF8, contentType);
                    using var resp = await _http.SendAsync(req);
                    SendBridgeReply(id, true, new { status = (int)resp.StatusCode, ok = resp.IsSuccessStatusCode, body = await resp.Content.ReadAsStringAsync() });
                    break;
                }
                case "startGoogleOAuth":
                {
                    var tokenData = await RunLoopbackGoogleOAuthAsync(payload.GetProperty("clientId").GetString() ?? "", payload.GetProperty("scopes").GetString() ?? "");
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

    private static async Task<object> RunLoopbackGoogleOAuthAsync(string clientId, string scopes)
    {
        int port = GetFreeLoopbackPort();
        string redirectUri = $"http://127.0.0.1:{port}/callback";
        using var listener = new HttpListener();
        listener.Prefixes.Add($"http://127.0.0.1:{port}/");
        listener.Start();

        string authUrl =
            "https://accounts.google.com/o/oauth2/v2/auth" +
            $"?client_id={Uri.EscapeDataString(clientId)}" +
            $"&redirect_uri={Uri.EscapeDataString(redirectUri)}" +
            "&response_type=token" +
            $"&scope={Uri.EscapeDataString(scopes)}" +
            "&prompt=consent";

        Process.Start(new ProcessStartInfo(authUrl) { UseShellExecute = true });

        using var cts = new CancellationTokenSource(TimeSpan.FromMinutes(3));
        using var cancelReg = cts.Token.Register(() => { try { listener.Stop(); } catch { } });

        try
        {
            while (!cts.Token.IsCancellationRequested)
            {
                var ctx = await listener.GetContextAsync().WaitAsync(cts.Token);
                if (ctx.Request.Url?.AbsolutePath == "/callback")
                {
                    const string bounceHtml =
                        "<html><body style='font-family:sans-serif;background:#141920;color:#eef2f7;padding:32px;'>" +
                        "<h3>Completing Byte Notes sign-in...</h3>" +
                        "<script>const p=new URLSearchParams(location.hash.slice(1));" +
                        "fetch('/token?'+p.toString()).then(()=>{document.body.innerHTML='<h3>Signed in! You may close this tab.</h3>';});</script>" +
                        "</body></html>";
                    var bytes = Encoding.UTF8.GetBytes(bounceHtml);
                    ctx.Response.ContentType = "text/html; charset=utf-8";
                    await ctx.Response.OutputStream.WriteAsync(bytes, cts.Token);
                    ctx.Response.Close();
                }
                else if (ctx.Request.Url?.AbsolutePath == "/token")
                {
                    var q = ctx.Request.QueryString;
                    var token = q["access_token"] ?? "";
                    var exp = q["expires_in"] ?? "3500";
                    await ctx.Response.OutputStream.WriteAsync(Encoding.UTF8.GetBytes("OK"), cts.Token);
                    ctx.Response.Close();
                    listener.Stop();
                    if (string.IsNullOrEmpty(token)) throw new InvalidOperationException("Google OAuth returned no access token.");
                    return new { access_token = token, expires_in = exp };
                }
            }
            throw new TimeoutException("Google sign-in timed out after 3 minutes.");
        }
        catch (OperationCanceledException) { throw new TimeoutException("Google sign-in timed out after 3 minutes."); }
        catch (HttpListenerException) when (cts.IsCancellationRequested) { throw new TimeoutException("Google sign-in timed out after 3 minutes."); }
    }
}
