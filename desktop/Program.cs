using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace ByteNotes;

internal static class Program
{
    // Test mode: BYTENOTES_DATA_DIR=<folder> runs a separate copy with its own data folder, its own single-instance
    // lock, and no registry changes (startup entry, file types) or global hotkey, so tests never touch real notes.
    internal static readonly string? DataDirOverride = ReadDataDirOverride();
    internal static bool IsIsolated => !string.IsNullOrEmpty(DataDirOverride);
    private static string? ReadDataDirOverride()
    {
        try { var v = Environment.GetEnvironmentVariable("BYTENOTES_DATA_DIR"); return string.IsNullOrWhiteSpace(v) ? null : Path.GetFullPath(v.Trim()); }
        catch { return null; }
    }
    internal static string IsolationSuffix => IsIsolated ? "_" + Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(DataDirOverride!.ToLowerInvariant())), 0, 6) : "";
    internal static readonly string PipeName = "ByteNotes_SingleInstance_V2" + IsolationSuffix;
    private static readonly string MutexName = "Global\\ByteNotes_SingleInstance_Mutex_V2" + IsolationSuffix;
    // Added to the arguments of a main window started by a waiting editor process (see Main)
    internal const string PrimaryFlag = "--primary";
    // "--archive-key=<base64>" before a file: which archive entry the file is (archiver window + file name), so a
    // later open of the same entry (new temp folder) goes back to the same note
    internal const string ArchiveKeyPrefix = "--archive-key=";
    // Short-lived helper that starts the main window and exits at once (see Main)
    private const string SpawnFlag = "--spawn-primary";
    // Auto-update restart flags: wait for old process to exit, then delete its renamed .old binary
    // A clicked notification: "--link bytenotes://reminder?…" (written into the registry by ReminderToast)
    internal const string LinkFlag = "--link";
    internal const string WaitExitPrefix = "--wait-exit=";
    internal const string CleanupOldPrefix = "--cleanup-old=";

    [STAThread]
    private static void Main(string[] args)
    {
        args = HandlePostUpdateCleanup(args);
        // Any web page can open such a link: only a well-formed reminder link counts, everything after it is dropped
        if (args.Length > 0 && args[0] == LinkFlag)
            args = args.Length == 2 && ReminderToast.ParseLink(args[1]) is { } link ? new[] { link } : Array.Empty<string>();

        // Opened by an archiver (7-Zip, WinRAR, …) on a file it extracted to the Temp folder: the archiver waits for
        // THIS process to exit and only then asks whether to update the archive. So this process does not become the
        // main window: it hands the file to the main window (starting one if needed) and exits as soon as that note is
        // saved (Ctrl+S), deleted, archived or the window is closed — not only when Byte Notes quits.
        // Archivers (7-Zip) also wait for every CHILD of the editor process. The main window is therefore started
        // through this helper, which exits right away: the window is then nobody's child, and the archiver only
        // waits for the editor process below, which ends on Ctrl+S / delete / closing the window.
        if (args.Any(a => string.Equals(a, SpawnFlag, StringComparison.OrdinalIgnoreCase)))
        {
            try
            {
                var sp = new ProcessStartInfo(Environment.ProcessPath ?? Application.ExecutablePath) { UseShellExecute = false };
                foreach (var a in args) if (!string.Equals(a, SpawnFlag, StringComparison.OrdinalIgnoreCase)) sp.ArgumentList.Add(a);
                Process.Start(sp)?.Dispose();
            }
            catch { }
            return;
        }
        bool isPrimaryStart = args.Any(a => string.Equals(a, PrimaryFlag, StringComparison.OrdinalIgnoreCase));
        var waitFiles = isPrimaryStart ? new List<string>() : args.Where(IsArchiverTempFile).Select(Path.GetFullPath).ToList();

        var mutex = new Mutex(true, MutexName, out bool isFirstInstance);
        try
        {
            if (waitFiles.Count > 0)
            {
                var events = waitFiles.Select(p => new EventWaitHandle(false, EventResetMode.ManualReset, FileDoneEventName(p))).ToList();
                var archiverTitle = ParentWindowTitle();
                var sendArgs = new List<string>();
                foreach (var a in args)
                {
                    if (!string.IsNullOrEmpty(archiverTitle) && IsArchiverTempFile(a))
                    {
                        var key = archiverTitle + "|" + Path.GetFileName(a).ToLowerInvariant();
                        sendArgs.Add(ArchiveKeyPrefix + Convert.ToBase64String(Encoding.UTF8.GetBytes(key)));
                    }
                    sendArgs.Add(a);
                }
                if (isFirstInstance)
                {
                    mutex.ReleaseMutex();
                    mutex.Dispose();
                    var psi = new ProcessStartInfo(Environment.ProcessPath ?? Application.ExecutablePath) { UseShellExecute = false };
                    foreach (var a in sendArgs) psi.ArgumentList.Add(a);
                    psi.ArgumentList.Add(PrimaryFlag);
                    psi.ArgumentList.Add(SpawnFlag);
                    try { using var helper = Process.Start(psi); helper?.WaitForExit(5000); } catch { }
                }
                else
                {
                    ForwardArgsToPrimaryInstance(sendArgs.ToArray());
                }
                WaitUntilReleased(events);
                foreach (var ev in events) ev.Dispose();
                return;
            }

            if (!isFirstInstance)
            {
                ForwardArgsToPrimaryInstance(args);
                return;
            }

            ApplicationConfiguration.Initialize();
            var form = new MainForm(args);
            Application.Run(form);
        }
        finally
        {
            try { mutex.Dispose(); } catch { }
        }
    }

    private static string[] HandlePostUpdateCleanup(string[] args)
    {
        int waitPid = 0;
        var cleanupPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var cleanArgs = new List<string>(args.Length);
        foreach (var a in args)
        {
            if (a.StartsWith(WaitExitPrefix, StringComparison.OrdinalIgnoreCase))
            {
                int.TryParse(a.Substring(WaitExitPrefix.Length), out waitPid);
                continue;
            }
            if (a.StartsWith(CleanupOldPrefix, StringComparison.OrdinalIgnoreCase))
            {
                var p = a.Substring(CleanupOldPrefix.Length).Trim();
                // only this app's own renamed copy, never any other file named on the command line
                try { if (string.Equals(Path.GetFullPath(p), Environment.ProcessPath + ".old", StringComparison.OrdinalIgnoreCase)) cleanupPaths.Add(p); } catch { }
                continue;
            }
            cleanArgs.Add(a);
        }

        if (waitPid > 0 && waitPid != Environment.ProcessId)
        {
            try
            {
                using var oldProc = Process.GetProcessById(waitPid);
                oldProc.WaitForExit(15000);
            }
            catch { }
        }

        try
        {
            var selfPath = Environment.ProcessPath ?? Application.ExecutablePath;
            if (!string.IsNullOrWhiteSpace(selfPath))
            {
                var defaultOld = selfPath + ".old";
                if (File.Exists(defaultOld)) cleanupPaths.Add(defaultOld);
                var defaultTmp = selfPath + ".update.tmp";
                if (File.Exists(defaultTmp)) cleanupPaths.Add(defaultTmp);
            }
        }
        catch { }

        foreach (var path in cleanupPaths)
        {
            if (!TryDeleteWithRetry(path, 5, 120))
            {
                // Still releasing handle: keep trying quietly in the background
                var target = path;
                _ = System.Threading.Tasks.Task.Run(() => TryDeleteWithRetry(target, 30, 300));
            }
        }
        return cleanArgs.ToArray();
    }

    private static bool TryDeleteWithRetry(string path, int attempts, int delayMs)
    {
        for (int i = 0; i < attempts; i++)
        {
            try
            {
                if (!File.Exists(path)) return true;
                File.Delete(path);
                return true;
            }
            catch
            {
                if (i + 1 < attempts) Thread.Sleep(delayMs);
            }
        }
        return !File.Exists(path);
    }

    internal static string? DecodeArchiveKey(string arg)
    {
        if (!arg.StartsWith(ArchiveKeyPrefix, StringComparison.OrdinalIgnoreCase)) return null;
        try { return Encoding.UTF8.GetString(Convert.FromBase64String(arg.Substring(ArchiveKeyPrefix.Length))); }
        catch { return null; }
    }

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    private struct ProcessBasicInformation
    {
        public IntPtr Reserved1;
        public IntPtr PebBaseAddress;
        public IntPtr Reserved2_0;
        public IntPtr Reserved2_1;
        public IntPtr UniqueProcessId;
        public IntPtr InheritedFromUniqueProcessId;
    }
    [System.Runtime.InteropServices.DllImport("ntdll.dll")]
    private static extern int NtQueryInformationProcess(IntPtr processHandle, int processInformationClass, ref ProcessBasicInformation info, int length, out int returnLength);

    // Title of the program that started this process (7-Zip shows "<archive>\<folder>\" there)
    private static string ParentWindowTitle()
    {
        try
        {
            var pbi = new ProcessBasicInformation();
            using var self = Process.GetCurrentProcess();
            if (NtQueryInformationProcess(self.Handle, 0, ref pbi, System.Runtime.InteropServices.Marshal.SizeOf(pbi), out _) != 0) return "";
            using var parent = Process.GetProcessById(pbi.InheritedFromUniqueProcessId.ToInt32());
            return (parent.MainWindowTitle ?? "").Trim();
        }
        catch { return ""; }
    }

    private static bool IsArchiverTempFile(string arg)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(arg) || arg.StartsWith("--") || !File.Exists(arg)) return false;
            var full = Path.GetFullPath(arg);
            var temp = Path.GetFullPath(Path.GetTempPath());
            return full.StartsWith(temp, StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    internal static string FileDoneEventName(string path)
    {
        var full = Path.GetFullPath(path).ToLowerInvariant();
        var hash = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(full)));
        return "Local\\ByteNotes_FileDone_" + hash;
    }

    // Called by the main window when a file note is saved / closed / deleted: wakes the waiting editor process
    internal static void SignalFileDone(string path)
    {
        try
        {
            if (!EventWaitHandle.TryOpenExisting(FileDoneEventName(path), out var ev)) return;
            ev.Set();
            // Reset a little later, so a later open of the same file waits again
            var t = new System.Threading.Timer(_ => { try { ev.Reset(); ev.Dispose(); } catch { } }, null, 3000, Timeout.Infinite);
            GC.KeepAlive(t);
            _keepTimers.Add(t);
        }
        catch { }
    }
    private static readonly List<System.Threading.Timer> _keepTimers = new();

    private static bool PrimaryRunning()
    {
        try
        {
            if (Mutex.TryOpenExisting(MutexName, out var m)) { m.Dispose(); return true; }
        }
        catch (UnauthorizedAccessException) { return true; }
        catch { }
        return false;
    }

    private static void WaitUntilReleased(List<EventWaitHandle> events)
    {
        var pending = new List<EventWaitHandle>(events);
        var started = DateTime.UtcNow;
        while (pending.Count > 0)
        {
            int i = WaitHandle.WaitAny(pending.ToArray(), 1000);
            if (i != WaitHandle.WaitTimeout) { pending.RemoveAt(i); continue; }
            // Give a starting main window a few seconds to create its single-instance mutex
            if (!PrimaryRunning() && (DateTime.UtcNow - started).TotalSeconds > 8) break;
        }
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(int dwProcessId);
    [System.Runtime.InteropServices.DllImport("kernel32.dll")] private static extern bool GetNamedPipeServerProcessId(IntPtr pipe, out uint serverProcessId);

    private static void ForwardArgsToPrimaryInstance(string[] args)
    {
        var files = args.Where(a => !string.Equals(a, PrimaryFlag, StringComparison.OrdinalIgnoreCase)).ToArray();
        var payload = files.Length > 0 ? string.Join("\n", files) : "__ACTIVATE__";
        // The main window may still be starting (its pipe opens after the window): retry for a few seconds
        for (int attempt = 0; attempt < 6; attempt++)
        {
            try
            {
                using var client = new NamedPipeClientStream(".", PipeName, PipeDirection.Out);
                client.Connect(1500);
                // This process was just started by the user (it may bring a window to the front); hand that
                // right to the running window, otherwise Windows only flashes its taskbar button
                try
                {
                    if (GetNamedPipeServerProcessId(client.SafePipeHandle.DangerousGetHandle(), out var serverPid) && serverPid != 0)
                        AllowSetForegroundWindow((int)serverPid);
                    else AllowSetForegroundWindow(-1 /* ASFW_ANY */);
                }
                catch { }
                using var writer = new StreamWriter(client, Encoding.UTF8);
                writer.Write(payload);
                writer.Flush();
                return;
            }
            catch
            {
                // Primary instance may be starting or exiting
                Thread.Sleep(300);
            }
        }
    }
}
