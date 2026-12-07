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
    internal const string PipeName = "ByteNotes_SingleInstance_V2";
    private const string MutexName = "Global\\ByteNotes_SingleInstance_Mutex_V2";
    // Added to the arguments of a main window started by a waiting editor process (see Main)
    internal const string PrimaryFlag = "--primary";

    [STAThread]
    private static void Main(string[] args)
    {
        // Opened by an archiver (7-Zip, WinRAR, …) on a file it extracted to the Temp folder: the archiver waits for
        // THIS process to exit and only then asks whether to update the archive. So this process does not become the
        // main window: it hands the file to the main window (starting one if needed) and exits as soon as that note is
        // saved (Ctrl+S), deleted, archived or the window is closed — not only when Byte Notes quits.
        bool isPrimaryStart = args.Any(a => string.Equals(a, PrimaryFlag, StringComparison.OrdinalIgnoreCase));
        var waitFiles = isPrimaryStart ? new List<string>() : args.Where(IsArchiverTempFile).Select(Path.GetFullPath).ToList();

        var mutex = new Mutex(true, MutexName, out bool isFirstInstance);
        try
        {
            if (waitFiles.Count > 0)
            {
                var events = waitFiles.Select(p => new EventWaitHandle(false, EventResetMode.ManualReset, FileDoneEventName(p))).ToList();
                Process? primary = null;
                if (isFirstInstance)
                {
                    mutex.ReleaseMutex();
                    mutex.Dispose();
                    var psi = new ProcessStartInfo(Environment.ProcessPath ?? Application.ExecutablePath) { UseShellExecute = false };
                    foreach (var a in args) psi.ArgumentList.Add(a);
                    psi.ArgumentList.Add(PrimaryFlag);
                    try { primary = Process.Start(psi); } catch { }
                }
                else
                {
                    ForwardArgsToPrimaryInstance(args);
                }
                WaitUntilReleased(events, primary);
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

    private static void WaitUntilReleased(List<EventWaitHandle> events, Process? primary)
    {
        var pending = new List<EventWaitHandle>(events);
        var started = DateTime.UtcNow;
        while (pending.Count > 0)
        {
            int i = WaitHandle.WaitAny(pending.ToArray(), 1000);
            if (i != WaitHandle.WaitTimeout) { pending.RemoveAt(i); continue; }
            bool primaryAlive = primary != null && !primary.HasExited;
            // Give a starting main window a few seconds to create its single-instance mutex
            if (!primaryAlive && !PrimaryRunning() && (DateTime.UtcNow - started).TotalSeconds > 8) break;
        }
    }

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
