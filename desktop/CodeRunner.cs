using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace ByteNotes;

/// <summary>
/// ▶ of a /code card. Shell: cmd | ps1 | sh. Mode "file": the block is saved as a script and started as a whole.
/// Mode "lines": a terminal opens and every line is typed into it one after the other, as the user would do.
/// The page asks the user before it calls this.
/// </summary>
internal static class CodeRunner
{
    internal const string NoLinuxShell = "NO_LINUX_SHELL";
    private const int MaxFileChars = 500_000, MaxTypedChars = 20_000;
    private static readonly SemaphoreSlim ConsoleLock = new(1, 1);

    internal static async Task RunAsync(string shell, string code, string mode, string tempDir)
    {
        shell = (shell ?? "").Trim().ToLowerInvariant();
        if (shell is not ("cmd" or "ps1" or "sh")) throw new InvalidOperationException("Unknown shell.");
        code = (code ?? "").Replace("\r\n", "\n").Replace('\r', '\n').Trim('\n').TrimEnd();
        if (string.IsNullOrWhiteSpace(code)) throw new InvalidOperationException("Empty command.");
        bool typed = mode == "lines";
        if (code.Length > (typed ? MaxTypedChars : MaxFileChars)) throw new InvalidOperationException("The code is too long.");
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (typed)
        {
            using var p = Start(TerminalFor(shell), home);
            await TypeLinesAsync(p, TypedLines(shell, code));
        }
        else
        {
            using var p = Start(ScriptStart(shell, code, tempDir, home), home);
        }
    }

    private static Process Start((string exe, string args) what, string home) =>
        Process.Start(new ProcessStartInfo(what.exe, what.args) { UseShellExecute = true, WorkingDirectory = home })
        ?? throw new InvalidOperationException("The terminal did not start.");

    private static (string exe, string args) TerminalFor(string shell)
    {
        if (shell == "cmd") return ("cmd.exe", "/k chcp 65001 >nul");
        if (shell == "ps1") return ("powershell.exe", "-NoLogo -NoExit -ExecutionPolicy Bypass");
        var (distro, gitBash) = FindLinuxShell();
        return distro != null ? ("wsl.exe", $"-d {distro}") : (gitBash!, "--login -i");
    }

    private static (string exe, string args) ScriptStart(string shell, string code, string tempDir, string home)
    {
        var linux = shell == "sh" ? FindLinuxShell() : default; // before anything is written
        Directory.CreateDirectory(tempDir);
        foreach (var old in Directory.GetFiles(tempDir, "bn_code_*"))
            try { if (File.GetLastWriteTimeUtc(old) < DateTime.UtcNow.AddDays(-1)) File.Delete(old); } catch { }
        var path = Path.Combine(tempDir, $"bn_code_{DateTime.Now:yyyyMMdd_HHmmss_fff}." + (shell == "cmd" ? "cmd" : shell));
        if (shell == "cmd")
        {
            File.WriteAllText(path, "@chcp 65001 >nul\r\n" + code.Replace("\n", "\r\n") + "\r\n", new UTF8Encoding(false));
            return ("cmd.exe", $"/k \"\"{path}\"\"");
        }
        if (shell == "ps1")
        {
            // Windows PowerShell reads a script as UTF-8 only with a BOM
            File.WriteAllText(path, code.Replace("\n", "\r\n") + "\r\n", new UTF8Encoding(true));
            return ("powershell.exe", $"-NoLogo -NoExit -ExecutionPolicy Bypass -Command \"[Console]::OutputEncoding=[Text.Encoding]::UTF8; . '{path.Replace("'", "''")}'\"");
        }
        File.WriteAllText(path, code + "\n", new UTF8Encoding(false));
        // cmd keeps the window open after the script ends, so its output can be read
        return ("cmd.exe", linux.distro != null
            ? $"/k \"chcp 65001 >nul & wsl.exe -d {linux.distro} -- bash \"{WslPath(path, home)}\"\""
            : $"/k \"chcp 65001 >nul & \"{linux.gitBash}\" \"{path.Replace('\\', '/')}\"\"");
    }

    // WSL starts in the user's folder, so a relative path works wherever the drives are mounted
    internal static string WslPath(string path, string home)
    {
        var rel = Path.GetRelativePath(home, path);
        if (!Path.IsPathRooted(rel)) return rel.Replace('\\', '/');
        return "/mnt/" + char.ToLowerInvariant(path[0]) + path.Substring(2).Replace('\\', '/');
    }

    /// <summary>The default WSL distribution (Docker's own helper ones do not count), else Git Bash.</summary>
    private static (string? distro, string? gitBash) FindLinuxShell()
    {
        try
        {
            using var lxss = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Lxss");
            if (lxss != null)
            {
                var def = lxss.GetValue("DefaultDistribution") as string;
                foreach (var id in lxss.GetSubKeyNames().OrderByDescending(n => n == def))
                {
                    using var k = lxss.OpenSubKey(id);
                    if (k?.GetValue("DistributionName") is string name && Regex.IsMatch(name, @"^[A-Za-z0-9._-]+$")
                        && !name.StartsWith("docker-desktop", StringComparison.OrdinalIgnoreCase)) return (name, null);
                }
            }
        }
        catch { }
        foreach (var root in new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 })
        {
            var bash = Path.Combine(Environment.GetFolderPath(root), "Git", "bin", "bash.exe");
            if (File.Exists(bash)) return (null, bash);
        }
        var own = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Git", "bin", "bash.exe");
        if (File.Exists(own)) return (null, own);
        throw new InvalidOperationException(NoLinuxShell);
    }

    /// <summary>Tabs would start name completion in a terminal, and other control characters are keys: neither is typed.</summary>
    internal static List<string> TypedLines(string shell, string code) =>
        code.Split('\n')
            .Select(l => new string(l.Replace("\t", "    ").Where(c => !char.IsControl(c)).ToArray()).TrimEnd())
            .Where(l => shell != "cmd" || l.Length > 0)
            .ToList();

    // ---- typing into the console of the terminal ----
    [StructLayout(LayoutKind.Explicit, CharSet = CharSet.Unicode)]
    private struct InputRecord
    {
        [FieldOffset(0)] public ushort EventType;
        [FieldOffset(4)] public int KeyDown;
        [FieldOffset(8)] public ushort RepeatCount;
        [FieldOffset(10)] public ushort VirtualKey;
        [FieldOffset(12)] public ushort ScanCode;
        [FieldOffset(14)] public char Char;
        [FieldOffset(16)] public uint ControlState;
    }
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool AttachConsole(uint pid);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool FreeConsole();
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr sec, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool WriteConsoleInputW(Microsoft.Win32.SafeHandles.SafeFileHandle h, InputRecord[] records, uint count, out uint written);

    private static async Task TypeLinesAsync(Process p, List<string> lines)
    {
        var keys = new List<InputRecord>();
        void Key(char c, ushort vk)
        {
            for (int down = 1; down >= 0; down--)
                keys.Add(new InputRecord { EventType = 1, KeyDown = down, RepeatCount = 1, VirtualKey = vk, Char = c });
        }
        foreach (var line in lines)
        {
            foreach (var c in line) Key(c, 0);
            Key('\r', 0x0D);
        }
        var all = keys.ToArray();
        // A process can hold one console at a time
        await ConsoleLock.WaitAsync();
        try
        {
            await Task.Run(() =>
            {
                var until = DateTime.UtcNow.AddSeconds(10);
                while (!AttachConsole((uint)p.Id))
                {
                    if (p.HasExited || DateTime.UtcNow > until) throw new InvalidOperationException("The terminal did not open.");
                    Thread.Sleep(60);
                }
                try
                {
                    using var input = CreateFileW("CONIN$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
                    if (input.IsInvalid) throw new InvalidOperationException("The terminal did not accept the commands.");
                    for (int at = 0; at < all.Length;)
                    {
                        var part = all.AsSpan(at, Math.Min(1024, all.Length - at)).ToArray();
                        if (!WriteConsoleInputW(input, part, (uint)part.Length, out var n) || n == 0)
                            throw new InvalidOperationException("The terminal did not accept the commands.");
                        at += (int)n;
                    }
                }
                finally { FreeConsole(); }
            });
        }
        finally { ConsoleLock.Release(); }
    }
}
