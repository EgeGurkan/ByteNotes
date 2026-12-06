using System;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace ByteNotes;

internal static class Program
{
    internal const string PipeName = "ByteNotes_SingleInstance_V2";
    private const string MutexName = "Global\\ByteNotes_SingleInstance_Mutex_V2";

    [STAThread]
    private static void Main(string[] args)
    {
        using var mutex = new Mutex(true, MutexName, out bool isFirstInstance);
        if (!isFirstInstance)
        {
            ForwardArgsToPrimaryInstance(args);
            return;
        }

        ApplicationConfiguration.Initialize();
        var form = new MainForm(args);
        Application.Run(form);
    }

    private static void ForwardArgsToPrimaryInstance(string[] args)
    {
        try
        {
            using var client = new NamedPipeClientStream(".", PipeName, PipeDirection.Out);
            client.Connect(1500);
            using var writer = new StreamWriter(client, Encoding.UTF8);
            var payload = args.Length > 0 ? string.Join("\n", args) : "__ACTIVATE__";
            writer.Write(payload);
            writer.Flush();
        }
        catch
        {
            // Primary instance may be exiting
        }
    }
}
