using System.Runtime.InteropServices;
using System.Security;
using Microsoft.Win32;

namespace ByteNotes;

/// <summary>Windows notifications that stay in the Notification Center until they are closed there (the old tray
/// balloon left with the app) and that open their reminder when clicked. Uses the Windows interfaces directly: the
/// ready-made .NET package for them would add about 25 MB to the program.</summary>
internal static class ReminderToast
{
    private const string LinkScheme = "bytenotes";
    private static readonly string AppId = "ByteNotes.App" + Program.IsolationSuffix;
    private static bool _registered;
    private static string _openFile = "";

    /// <summary>A reminder in the Notification Center. Noted = it was really there once, so a missing one was closed.
    /// Windows drops every notification after three days.</summary>
    private sealed record Open(string Tag, string Title, string Body, string Link, DateTime ExpiresUtc, string Id, long At, bool Noted, DateTime ShownUtc);
    private static readonly TimeSpan Life = TimeSpan.FromDays(3);

    // A test copy changes no registry keys, unless the test asks for it
    private static bool Allowed => !Program.IsIsolated || Environment.GetEnvironmentVariable("BYTENOTES_TEST_TOAST") == "1";
    private static string Scheme => LinkScheme + Program.IsolationSuffix.Replace("_", "-").ToLowerInvariant();

    internal static string? ParseLink(string? link) =>
        link != null && System.Text.RegularExpressions.Regex.IsMatch(link, "^" + System.Text.RegularExpressions.Regex.Escape(Scheme) + @"://reminder/?\?[A-Za-z0-9_.:%&=~-]{0,600}$", System.Text.RegularExpressions.RegexOptions.IgnoreCase) ? link : null;

    /// <summary>Name and picture shown on the notifications, and the link a click opens (it starts this program).</summary>
    internal static void Register(string dataDir, Icon icon)
    {
        if (!Allowed) return;
        try
        {
            var png = Path.Combine(dataDir, "NotificationIcon.png");
            if (!File.Exists(png)) { using var big = new Icon(icon, 256, 256); using var bmp = big.ToBitmap(); bmp.Save(png, System.Drawing.Imaging.ImageFormat.Png); }
            using (var k = Registry.CurrentUser.CreateSubKey($@"Software\Classes\AppUserModelId\{AppId}"))
            {
                k.SetValue("DisplayName", "Byte Notes");
                k.SetValue("IconUri", png);
            }
            var exe = Environment.ProcessPath ?? Application.ExecutablePath;
            using (var k = Registry.CurrentUser.CreateSubKey($@"Software\Classes\{Scheme}"))
            {
                k.SetValue("", "URL:Byte Notes");
                k.SetValue("URL Protocol", "");
                using var c = k.CreateSubKey(@"shell\open\command");
                c.SetValue("", $"\"{exe}\" {Program.LinkFlag} \"%1\"");
            }
            _registered = true;
            _openFile = Path.Combine(dataDir, "OpenReminders.json");
        }
        catch { }
    }

    private static List<Open> LoadOpen()
    {
        try { return System.Text.Json.JsonSerializer.Deserialize<List<Open>>(File.ReadAllText(_openFile)) ?? new(); } catch { return new(); }
    }
    private static void SaveOpen(List<Open> list)
    {
        try { File.WriteAllText(_openFile, System.Text.Json.JsonSerializer.Serialize(list.TakeLast(60).ToList())); } catch { }
    }

    internal static bool AnyOpen => _registered && File.Exists(_openFile) && LoadOpen().Count > 0;

    /// <summary>Compares the shown reminders with the Notification Center. live = per reminder the date that was seen and
    /// the date that was closed on any device. Closed elsewhere: removed here. Gone from here: reported as closed by the
    /// user. Not seen anywhere: put back without a sound or popup when Windows' three days are over.</summary>
    internal static (List<(string Id, long At)> Closed, List<(string Id, long At)> Open) Sync(Dictionary<string, (long Seen, long Done, long Rang)> live)
    {
        var closed = new List<(string, long)>(); var open = new List<(string, long)>();
        if (!_registered) return (closed, open);
        var list = LoadOpen();
        if (list.Count == 0) return (closed, open);
        var there = TagsInCenter();
        var keep = new List<Open>();
        foreach (var o in list)
        {
            bool here = there.Contains(o.Tag), known = live.TryGetValue(o.Id, out var st);
            bool over = o.ExpiresUtc - DateTime.UtcNow < TimeSpan.FromMinutes(5);
            if (known && st.Done >= o.At) { if (here) Remove(o.Tag); continue; }
            if (here && !over) { keep.Add(o with { Noted = true }); open.Add((o.Id, o.At)); continue; }
            if (!over)
            {
                if (o.Noted)
                {
                    closed.Add((o.Id, o.At));
                    // Reported again until the page has it in its calendar (it could be reloading right now)
                    if (known && st.Rang <= o.At) keep.Add(o);
                }
                else if (DateTime.UtcNow - o.ShownUtc < TimeSpan.FromMinutes(1)) keep.Add(o);
                continue;
            }
            // Its time is over: seen somewhere or deleted = no need to bring it again
            if (o.Id.Length > 0 && (!known || st.Seen >= o.At)) continue;
            ShowXml(Xml(o.Title, o.Body, o.Link), o.Tag, quiet: true);
            keep.Add(o with { ExpiresUtc = DateTime.UtcNow + Life, Noted = false, ShownUtc = DateTime.UtcNow });
            open.Add((o.Id, o.At));
        }
        if (!keep.SequenceEqual(list)) SaveOpen(keep);
        return (closed, open);
    }

    private static void Remove(string tag)
    {
        try
        {
            WithRuntime((str, keep, cast, factory) =>
            {
                var mgr = factory("Windows.UI.Notifications.ToastNotificationManager", "7AB93C52-0E48-4750-BA9D-1A4113981847");
                Marshal.ThrowExceptionForHR(Method<OutPtr>(mgr, 6)(mgr, out var hist)); keep(hist);
                Marshal.ThrowExceptionForHR(Method<InPtr3>(hist, 8)(hist, str(tag), str(Group), str(AppId))); // RemoveGroupedTagWithId
            });
        }
        catch { }
    }

    // ---- "The user looks at the Notification Center" ----
    private delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint time);
    [DllImport("user32.dll")] private static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassNameW(IntPtr h, System.Text.StringBuilder s, int n);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    private static WinEventProc? _hookProc;
    internal static void WatchCenter(Action opened)
    {
        if (!_registered || _hookProc != null) return;
        _hookProc = (_, _, hwnd, _, _, _, _) =>
        {
            try
            {
                var cls = new System.Text.StringBuilder(64);
                GetClassNameW(hwnd, cls, 64);
                if (cls.ToString() != "Windows.UI.Core.CoreWindow") return;
                GetWindowThreadProcessId(hwnd, out var pid);
                using var p = System.Diagnostics.Process.GetProcessById((int)pid);
                if (p.ProcessName.Equals("ShellExperienceHost", StringComparison.OrdinalIgnoreCase) && AnyOpen) opened();
            }
            catch { }
        };
        SetWinEventHook(3, 3, IntPtr.Zero, _hookProc, 0, 0, 0); // EVENT_SYSTEM_FOREGROUND
    }

    private static string Xml(string title, string body, string link)
    {
        static string E(string s) => SecurityElement.Escape(new string((s.Length > 1500 ? s[..1500] : s).Where(ch => ch >= ' ' || ch == '\n').ToArray())) ?? "";
        return $"<toast activationType=\"protocol\" launch=\"{E(link)}\" duration=\"long\"><visual><binding template=\"ToastGeneric\"><text>{E(title)}</text><text>{E(body)}</text></binding></visual></toast>";
    }

    internal static bool Show(string title, string body, string id, string noteId, long at)
    {
        if (!_registered) return false;
        try
        {
            var link = $"{Scheme}://reminder?id={Uri.EscapeDataString(id)}&note={Uri.EscapeDataString(noteId)}&at={at}";
            var tag = Guid.NewGuid().ToString("N")[..16];
            ShowXml(Xml(title, body, link), tag, quiet: false);
            if (id.Length > 0 || noteId.Length > 0)
            {
                var list = LoadOpen();
                list.Add(new Open(tag, title, body, link, DateTime.UtcNow + Life, id, at, false, DateTime.UtcNow));
                SaveOpen(list);
                // Remember that it arrived, so closing it soon after counts as closed
                var t = new System.Windows.Forms.Timer { Interval = 1500 };
                t.Tick += (_, _) =>
                {
                    t.Dispose();
                    try { var there = TagsInCenter(); SaveOpen(LoadOpen().Select(o => there.Contains(o.Tag) ? o with { Noted = true } : o).ToList()); } catch { }
                };
                t.Start();
            }
            return true;
        }
        catch { return false; }
    }

    // ---- Windows Runtime calls: index = position of the method in the interface (0-5 are the common ones) ----
    [DllImport("combase.dll", PreserveSig = false)] private static extern void WindowsCreateString([MarshalAs(UnmanagedType.LPWStr)] string s, int len, out IntPtr h);
    [DllImport("combase.dll")] private static extern int WindowsDeleteString(IntPtr h);
    [DllImport("combase.dll", PreserveSig = false)] private static extern void RoGetActivationFactory(IntPtr cls, ref Guid iid, out IntPtr factory);
    [DllImport("combase.dll", PreserveSig = false)] private static extern void RoActivateInstance(IntPtr cls, out IntPtr obj);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int InPtr(IntPtr self, IntPtr a);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int InPtrOut(IntPtr self, IntPtr a, out IntPtr r);

    private static T Method<T>(IntPtr obj, int index) where T : Delegate =>
        Marshal.GetDelegateForFunctionPointer<T>(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), index * IntPtr.Size));

    [DllImport("combase.dll")] private static extern IntPtr WindowsGetStringRawBuffer(IntPtr h, out uint len);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int OutPtr(IntPtr self, out IntPtr r);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int OutUInt(IntPtr self, out uint r);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int InUIntOut(IntPtr self, uint i, out IntPtr r);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int InByte(IntPtr self, byte v);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int InPtr3(IntPtr self, IntPtr a, IntPtr b, IntPtr c);
    private const string Group = "reminder";
    private const string IToast2 = "9DFB9FD1-143A-490E-90BF-B9FBA7132DE7";

    /// <summary>Tags of this app's notifications that are in the Notification Center now.</summary>
    private static HashSet<string> TagsInCenter()
    {
        var tags = new HashSet<string>();
        WithRuntime((str, keep, cast, factory) =>
        {
            var mgr = factory("Windows.UI.Notifications.ToastNotificationManager", "7AB93C52-0E48-4750-BA9D-1A4113981847");
            Marshal.ThrowExceptionForHR(Method<OutPtr>(mgr, 6)(mgr, out var hist)); keep(hist);
            var h2 = cast(hist, "3BC3D253-2F31-4092-9129-8AD5ABF067DA");
            Marshal.ThrowExceptionForHR(Method<InPtrOut>(h2, 7)(h2, str(AppId), out var view)); keep(view); // GetHistory(app)
            Marshal.ThrowExceptionForHR(Method<OutUInt>(view, 7)(view, out var n));
            for (uint i = 0; i < n; i++)
            {
                Marshal.ThrowExceptionForHR(Method<InUIntOut>(view, 6)(view, i, out var toast)); keep(toast);
                var t2 = cast(toast, IToast2);
                Marshal.ThrowExceptionForHR(Method<OutPtr>(t2, 7)(t2, out var hs));
                var p = WindowsGetStringRawBuffer(hs, out var len);
                tags.Add(len == 0 ? "" : Marshal.PtrToStringUni(p, (int)len));
                WindowsDeleteString(hs);
            }
        });
        return tags;
    }

    private static void ShowXml(string xml, string tag, bool quiet) => WithRuntime((str, keep, cast, factory) =>
    {
        RoActivateInstance(str("Windows.Data.Xml.Dom.XmlDocument"), out var raw); keep(raw);
        var io = cast(raw, "6CD0E74E-EE65-4489-9EBF-CA43E87BA637");
        Marshal.ThrowExceptionForHR(Method<InPtr>(io, 6)(io, str(xml))); // LoadXml
        var doc = cast(raw, "F7F3A506-1E87-42D6-BCFB-B8C809FA5494");
        var tf = factory("Windows.UI.Notifications.ToastNotification", "04124B20-82C6-4229-B109-FD9ED4662B53");
        Marshal.ThrowExceptionForHR(Method<InPtrOut>(tf, 6)(tf, doc, out var toast)); keep(toast);
        var t2 = cast(toast, IToast2);
        Marshal.ThrowExceptionForHR(Method<InPtr>(t2, 6)(t2, str(tag))); // put_Tag
        Marshal.ThrowExceptionForHR(Method<InPtr>(t2, 8)(t2, str(Group))); // put_Group
        if (quiet) Marshal.ThrowExceptionForHR(Method<InByte>(t2, 10)(t2, 1)); // put_SuppressPopup
        var mgr = factory("Windows.UI.Notifications.ToastNotificationManager", "50AC103F-D235-4598-BBEF-98FE4D1A3AD4");
        Marshal.ThrowExceptionForHR(Method<InPtrOut>(mgr, 7)(mgr, str(AppId), out var notifier)); keep(notifier);
        Marshal.ThrowExceptionForHR(Method<InPtr>(notifier, 6)(notifier, toast));
    });

    private static void WithRuntime(Action<Func<string, IntPtr>, Func<IntPtr, IntPtr>, Func<IntPtr, string, IntPtr>, Func<string, string, IntPtr>> work)
    {
        var free = new List<IntPtr>(); var strings = new List<IntPtr>();
        IntPtr Str(string s) { WindowsCreateString(s, s.Length, out var h); strings.Add(h); return h; }
        IntPtr Keep(IntPtr p) { free.Add(p); return p; }
        IntPtr As(IntPtr o, string iid) { var g = new Guid(iid); Marshal.ThrowExceptionForHR(Marshal.QueryInterface(o, in g, out var p)); return Keep(p); }
        IntPtr Factory(string cls, string iid) { var g = new Guid(iid); RoGetActivationFactory(Str(cls), ref g, out var p); return Keep(p); }
        try
        {
            work(Str, Keep, As, Factory);
        }
        finally
        {
            foreach (var p in free) if (p != IntPtr.Zero) Marshal.Release(p);
            foreach (var h in strings) WindowsDeleteString(h);
        }
    }
}
