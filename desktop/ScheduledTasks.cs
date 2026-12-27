using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.VisualBasic.FileIO;

namespace ByteNotes;

/// <summary>
/// /scheduledtasks cards. The page keeps which tasks were confirmed on this computer and sends the next time of each one;
/// here the clock runs (a hidden page is slowed down by the browser), a small window counts down the last 5 seconds
/// with a cancel button, and the steps run one after the other. Nothing runs from a note alone.
/// </summary>
internal sealed class ScheduledTaskHost : IDisposable
{
    internal const int CountdownMs = 5000, LateLimitMs = 90_000;

    private sealed record Entry(string Id, long At, string Title, List<JsonElement> Steps);

    private readonly string _storeFile, _mailFile, _tempDir;
    private readonly Action<string, object> _toWeb;
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 250 };
    private List<Entry> _entries = new();
    private readonly HashSet<string> _taken = new(StringComparer.Ordinal); // "id@time" already counted down
    private Dictionary<string, string> _labels = new();
    private readonly List<TaskCountdownForm> _open = new();

    public ScheduledTaskHost(string appDataRoot, string tempDir, Action<string, object> toWeb)
    {
        _storeFile = Path.Combine(appDataRoot, "ScheduledTasks.json");
        _mailFile = Path.Combine(appDataRoot, "MailAccount.bin");
        _tempDir = tempDir;
        _toWeb = toWeb;
        _timer.Tick += (_, _) => Tick();
        _timer.Start();
    }

    public void Dispose() { _timer.Dispose(); foreach (var f in _open.ToArray()) f.Dispose(); }

    // ---- what was confirmed on this computer ----
    public string LoadStore() { try { return File.Exists(_storeFile) ? File.ReadAllText(_storeFile) : ""; } catch { return ""; } }
    public void SaveStore(string json)
    {
        using (JsonDocument.Parse(json)) { }
        var tmp = _storeFile + ".tmp";
        File.WriteAllText(tmp, json);
        File.Move(tmp, _storeFile, true);
    }
    public void Reset()
    {
        _entries.Clear();
        foreach (var f in new[] { _storeFile, _mailFile }) try { if (File.Exists(f)) File.Delete(f); } catch { }
    }

    /// <summary>Replaces the whole plan: { tasks: [{ id, at, title, steps }], labels: { … } }</summary>
    public void Arm(JsonElement payload)
    {
        var list = new List<Entry>();
        if (payload.TryGetProperty("tasks", out var ts) && ts.ValueKind == JsonValueKind.Array)
            foreach (var t in ts.EnumerateArray())
                list.Add(new Entry(Str(t, "id"), t.GetProperty("at").GetInt64(), Str(t, "title"), t.GetProperty("steps").EnumerateArray().Select(s => s.Clone()).ToList()));
        if (payload.TryGetProperty("labels", out var ls) && ls.ValueKind == JsonValueKind.Object)
            _labels = ls.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetString() ?? "");
        _entries = list;
        Tick();
    }

    private static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private string L(string key, string fallback) => _labels.TryGetValue(key, out var v) && v.Length > 0 ? v : fallback;

    private void Tick()
    {
        var now = Now;
        foreach (var e in _entries.ToArray())
        {
            if (e.At - now > CountdownMs || !_taken.Add(e.Id + "@" + e.At)) continue;
            // the computer slept or the clock jumped: a task never runs much later than planned
            if (now - e.At > LateLimitMs) { _toWeb("schedDone", new { id = e.Id, at = e.At, missed = true }); continue; }
            CountDown(e, Math.Max(e.At, now + CountdownMs));
        }
        if (_taken.Count > 5000) _taken.Clear();
    }

    private void CountDown(Entry e, long runAt)
    {
        var form = new TaskCountdownForm(e.Title, string.Join("\n", e.Steps.Select(s => Str(s, "label")).Where(x => x.Length > 0).Take(4)),
            L("startsIn", "Starts in {s} s"), L("cancel", "Cancel"), runAt, _open.Count);
        _open.Add(form);
        form.Finished += async run =>
        {
            _open.Remove(form);
            if (!run) { _toWeb("schedDone", new { id = e.Id, at = e.At, cancelled = true }); return; }
            // changed, switched off or deleted while the window was counting
            if (!_entries.Any(x => x.Id == e.Id && x.At == e.At)) { _toWeb("schedDone", new { id = e.Id, at = e.At, cancelled = true }); return; }
            _toWeb("schedStart", new { id = e.Id, at = e.At });
            int step = 0; string error = "";
            try { foreach (var s in e.Steps) { step++; await RunStepAsync(s); } }
            catch (Exception ex) { error = Message(ex); }
            _toWeb("schedDone", new { id = e.Id, at = e.At, ok = error.Length == 0, error, step });
        };
        form.Show();
    }

    internal static string Message(Exception ex) => ex is SmtpException && ex.InnerException != null ? ex.Message + " " + ex.InnerException.Message : ex.Message;

    private static string Str(JsonElement o, string key) => o.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    // ---- steps ----
    internal async Task RunStepAsync(JsonElement s)
    {
        var problem = Problem(s);
        if (problem.Length > 0) throw new InvalidOperationException(problem);
        switch (Str(s, "k"))
        {
            case "cmd":
                await CodeRunner.RunAsync(Str(s, "sh"), Str(s, "c"), Str(s, "m") == "lines" ? "lines" : "file", _tempDir);
                break;
            case "open": OpenTarget(Str(s, "p"), Str(s, "g")); break;
            case "url": Process.Start(new ProcessStartInfo(Str(s, "u")) { UseShellExecute = true }); break;
            case "del":
            {
                var p = FullPath(Str(s, "p"));
                await Task.Run(() =>
                {
                    if (File.Exists(p)) FileSystem.DeleteFile(p, UIOption.OnlyErrorDialogs, RecycleOption.SendToRecycleBin);
                    else if (Directory.Exists(p)) FileSystem.DeleteDirectory(p, UIOption.OnlyErrorDialogs, RecycleOption.SendToRecycleBin);
                    else throw new InvalidOperationException("NOT_FOUND");
                });
                break;
            }
            case "ren":
            {
                var p = FullPath(Str(s, "p"));
                var to = Path.Combine(Path.GetDirectoryName(p)!, Str(s, "n").Trim());
                await Task.Run(() => MoveTo(p, to));
                break;
            }
            case "move":
            case "copy":
            {
                var p = FullPath(Str(s, "p"));
                var dir = FullPath(Str(s, "d"));
                var to = Path.Combine(dir, Path.GetFileName(p));
                bool copy = Str(s, "k") == "copy";
                await Task.Run(() =>
                {
                    if (!File.Exists(p) && !Directory.Exists(p)) throw new InvalidOperationException("NOT_FOUND");
                    if (Directory.Exists(p) && IsSameOrInside(dir, p)) throw new InvalidOperationException("INTO_ITSELF");
                    Directory.CreateDirectory(dir);
                    if (!copy) { MoveTo(p, to); return; }
                    if (File.Exists(to) || Directory.Exists(to)) throw new InvalidOperationException("EXISTS");
                    if (File.Exists(p)) File.Copy(p, to);
                    else FileSystem.CopyDirectory(p, to);
                });
                break;
            }
            case "mail":
                await SendMailAsync(Str(s, "to"), Str(s, "s"), Str(s, "b"),
                    s.TryGetProperty("f", out var fs) && fs.ValueKind == JsonValueKind.Array ? fs.EnumerateArray().Select(x => x.GetString() ?? "").Where(x => x.Trim().Length > 0).ToList() : new List<string>());
                break;
            case "wait": await Task.Delay(TimeSpan.FromSeconds(Math.Clamp(s.TryGetProperty("s", out var w) && w.TryGetDouble(out var sec) ? sec : 0, 0, 3600))); break;
            default: throw new InvalidOperationException("Unknown step.");
        }
    }

    private static void MoveTo(string from, string to)
    {
        bool file = File.Exists(from);
        if (!file && !Directory.Exists(from)) throw new InvalidOperationException("NOT_FOUND");
        // only a change of letter case may name the same item
        if (!string.Equals(from, to, StringComparison.OrdinalIgnoreCase) && (File.Exists(to) || Directory.Exists(to))) throw new InvalidOperationException("EXISTS");
        if (file) File.Move(from, to);
        else FileSystem.MoveDirectory(from, to);
    }

    private static void OpenTarget(string target, string args)
    {
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var p = Environment.ExpandEnvironmentVariables(target.Trim().Trim('"'));
        if (File.Exists(p) || Directory.Exists(p))
            Process.Start(new ProcessStartInfo(p, args) { UseShellExecute = true, WorkingDirectory = File.Exists(p) ? Path.GetDirectoryName(Path.GetFullPath(p)) ?? home : home });
        else if (p.Contains('\\') || p.Contains(":/")) throw new InvalidOperationException("NOT_FOUND");
        else Process.Start(new ProcessStartInfo(p, args) { UseShellExecute = true, WorkingDirectory = home }); // notepad, calc …
    }

    /// <summary>What makes a step impossible, known before it runs ("" = fine). A missing file is not one: it can appear until then.</summary>
    internal static string Problem(JsonElement s)
    {
        var kind = Str(s, "k");
        switch (kind)
        {
            case "url": return Uri.TryCreate(Str(s, "u"), UriKind.Absolute, out var u) && (u.Scheme == "https" || u.Scheme == "http") ? "" : "BAD_URL";
            case "open": return Str(s, "p").Trim().Length > 0 ? "" : "BAD_PATH";
            case "del": case "ren": case "move": case "copy":
            {
                var p = FullPathOrNull(Str(s, "p"));
                if (p == null) return "BAD_PATH";
                if (kind != "copy" && IsProtected(p)) return "PROTECTED";
                if (kind == "ren")
                {
                    var n = Str(s, "n").Trim();
                    return n.Length == 0 || n is "." or ".." || n.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ? "BAD_NAME" : "";
                }
                if (kind is "move" or "copy")
                {
                    var d = FullPathOrNull(Str(s, "d"));
                    if (d == null) return "BAD_PATH";
                    if (IsSameOrInside(d, Environment.GetFolderPath(Environment.SpecialFolder.Windows))) return "PROTECTED";
                }
                return "";
            }
            default: return "";
        }
    }

    private static string FullPath(string p) => FullPathOrNull(p) ?? throw new InvalidOperationException("BAD_PATH");
    private static string? FullPathOrNull(string p)
    {
        try
        {
            p = Environment.ExpandEnvironmentVariables((p ?? "").Trim().Trim('"'));
            if (!Path.IsPathFullyQualified(p) || p.IndexOfAny(new[] { '*', '?', '<', '>', '|' }) >= 0) return null;
            var full = Path.GetFullPath(p);
            return full.Length > (Path.GetPathRoot(full)?.Length ?? 0) ? full.TrimEnd('\\', '/') : full;
        }
        catch { return null; }
    }

    internal static bool IsSameOrInside(string path, string folder)
    {
        if (string.IsNullOrEmpty(folder)) return false;
        folder = folder.TrimEnd('\\');
        return path.Equals(folder, StringComparison.OrdinalIgnoreCase) || path.StartsWith(folder + "\\", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Drives, Windows, the programs folders as a whole and the user's main folders are never deleted, moved or renamed.</summary>
    internal static bool IsProtected(string full)
    {
        if (string.Equals(Path.GetPathRoot(full)?.TrimEnd('\\'), full.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) return true;
        string F(Environment.SpecialFolder f) => Environment.GetFolderPath(f);
        if (IsSameOrInside(full, F(Environment.SpecialFolder.Windows))) return true;
        var user = F(Environment.SpecialFolder.UserProfile);
        var whole = new[]
        {
            F(Environment.SpecialFolder.Windows), F(Environment.SpecialFolder.ProgramFiles), F(Environment.SpecialFolder.ProgramFilesX86), F(Environment.SpecialFolder.CommonApplicationData),
            F(Environment.SpecialFolder.ApplicationData), F(Environment.SpecialFolder.LocalApplicationData), F(Environment.SpecialFolder.DesktopDirectory), F(Environment.SpecialFolder.MyDocuments),
            F(Environment.SpecialFolder.MyPictures), F(Environment.SpecialFolder.MyMusic), F(Environment.SpecialFolder.MyVideos), Path.Combine(user, "Downloads"), user,
            Path.GetDirectoryName(Environment.ProcessPath) ?? ""
        };
        // the folder itself, or one that contains it (C:\Users)
        return whole.Any(w => w.Length > 0 && IsSameOrInside(w.TrimEnd('\\'), full));
    }

    // ---- mail account: DPAPI-encrypted for this Windows user, the password is never handed back to the page ----
    private sealed record MailAccount(string Address, string Host, int Port, string Password);

    private MailAccount? LoadMail()
    {
        try
        {
            if (!File.Exists(_mailFile)) return null;
            return JsonSerializer.Deserialize<MailAccount>(ProtectedData.Unprotect(File.ReadAllBytes(_mailFile), null, DataProtectionScope.CurrentUser));
        }
        catch { return null; }
    }

    public object MailInfo() { var a = LoadMail(); return new { address = a?.Address ?? "", host = a?.Host ?? "", port = a?.Port ?? 587 }; }

    public void SaveMail(string address, string host, int port, string password)
    {
        address = address.Trim();
        if (address.Length == 0) { if (File.Exists(_mailFile)) File.Delete(_mailFile); return; }
        host = host.Trim();
        if (!MailAddress.TryCreate(address, out _) || Uri.CheckHostName(host) == UriHostNameType.Unknown || port is < 1 or > 65535) throw new InvalidOperationException("BAD_MAIL_ACCOUNT");
        if (password.Length == 0)
        {
            // an empty box keeps the saved password, but only for the same account on the same server
            var old = LoadMail();
            if (old == null || old.Address != address || old.Host != host) throw new InvalidOperationException("BAD_MAIL_ACCOUNT");
            password = old.Password;
        }
        File.WriteAllBytes(_mailFile, ProtectedData.Protect(JsonSerializer.SerializeToUtf8Bytes(new MailAccount(address, host, port, password)), null, DataProtectionScope.CurrentUser));
    }

    public Task SendTestMailAsync(string subject, string body)
    {
        var a = LoadMail() ?? throw new InvalidOperationException("NO_MAIL_ACCOUNT");
        return SendMailAsync(a.Address, subject, body, new List<string>());
    }

    private async Task SendMailAsync(string to, string subject, string body, List<string> files)
    {
        var a = LoadMail() ?? throw new InvalidOperationException("NO_MAIL_ACCOUNT");
        using var msg = new MailMessage { From = new MailAddress(a.Address), Subject = subject.Replace("\r", " ").Replace("\n", " "), Body = body, SubjectEncoding = Encoding.UTF8, BodyEncoding = Encoding.UTF8 };
        foreach (var r in to.Split(new[] { ',', ';', '\n' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            msg.To.Add(MailAddress.TryCreate(r, out var ma) ? ma : throw new InvalidOperationException("BAD_MAIL_TO"));
        if (msg.To.Count == 0) throw new InvalidOperationException("BAD_MAIL_TO");
        foreach (var f in files)
        {
            var p = FullPath(f);
            if (!File.Exists(p)) throw new InvalidOperationException("NO_ATTACHMENT"); // never sent without its file
            msg.Attachments.Add(new Attachment(p));
        }
        // the connection is always encrypted; the local test server of the isolated test mode is the only exception
        bool local = Program.IsIsolated && a.Host is "127.0.0.1";
        using var smtp = new SmtpClient(a.Host, a.Port) { EnableSsl = !local, DeliveryMethod = SmtpDeliveryMethod.Network, UseDefaultCredentials = false };
        if (!local) smtp.Credentials = new NetworkCredential(a.Address, a.Password);
        using var cts = new System.Threading.CancellationTokenSource(TimeSpan.FromMinutes(3));
        await smtp.SendMailAsync(msg, cts.Token);
    }
}

/// <summary>Bottom-right window of the last 5 seconds: what starts, how many seconds are left, and Cancel.</summary>
internal sealed class TaskCountdownForm : Form
{
    public event Action<bool>? Finished;
    private readonly long _runAt;
    private readonly string _startsIn;
    private readonly Label _time;
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 100 };
    private bool _done;

    public TaskCountdownForm(string title, string steps, string startsIn, string cancel, long runAt, int stack)
    {
        _runAt = runAt; _startsIn = startsIn;
        FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        Text = "Byte Notes";
        BackColor = Color.FromArgb(30, 36, 48); ForeColor = Color.White;
        float k = DeviceDpi / 96f;
        int S(int v) => (int)Math.Round(v * k);
        int lines = Math.Max(1, steps.Split('\n').Length);
        ClientSize = new Size(S(340), S(92 + lines * 18));
        Label Lbl(string text, float size, FontStyle st, Color c, int y, int h) => new() { Text = text, UseMnemonic = false, AutoEllipsis = true, Font = new Font("Segoe UI", size, st), ForeColor = c, Location = new Point(S(14), S(y)), Size = new Size(S(312), S(h)) };
        Controls.Add(Lbl("⏱ " + title, 10.5f, FontStyle.Bold, Color.White, 10, 22));
        Controls.Add(Lbl(steps, 8.75f, FontStyle.Regular, Color.FromArgb(180, 190, 205), 34, lines * 18));
        _time = Lbl("", 9.5f, FontStyle.Regular, Color.FromArgb(120, 180, 255), 48 + lines * 18, 26);
        _time.Width = S(200); _time.TextAlign = ContentAlignment.MiddleLeft;
        Controls.Add(_time);
        var btn = new Button { Text = cancel, UseMnemonic = false, FlatStyle = FlatStyle.Flat, Font = new Font("Segoe UI", 9f, FontStyle.Bold), BackColor = Color.FromArgb(220, 60, 60), ForeColor = Color.White, Size = new Size(S(100), S(30)), Location = new Point(S(226), S(46 + lines * 18)), Cursor = Cursors.Hand };
        btn.FlatAppearance.BorderSize = 0;
        btn.Click += (_, _) => Finish(false);
        Controls.Add(btn);
        var area = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 720);
        Location = new Point(area.Right - Width - S(14), Math.Max(area.Top, area.Bottom - (Height + S(10)) * (stack + 1)));
        _timer.Tick += (_, _) => Step();
        Step();
        _timer.Start();
    }

    protected override bool ShowWithoutActivation => true;
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x80; return p; } } // no focus taken, not in Alt+Tab

    private void Step()
    {
        var left = _runAt - DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (left <= 0) { Finish(true); return; }
        _time.Text = _startsIn.Replace("{s}", ((left + 999) / 1000).ToString());
    }

    private void Finish(bool run)
    {
        if (_done) return;
        _done = true;
        _timer.Stop(); _timer.Dispose();
        Hide();
        Finished?.Invoke(run);
        BeginInvoke(new Action(Dispose));
    }

    protected override void OnFormClosing(FormClosingEventArgs e) { if (!_done) { _done = true; _timer.Dispose(); Finished?.Invoke(false); } base.OnFormClosing(e); }
}
