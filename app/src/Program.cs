// Omnivoir as a Windows program: one tray icon, any number of windows, and the local server behind them without a console window.
//   Omnivoir.exe [file.pdf ...]   open the reader, or these files
//   Omnivoir.exe --tray           only wait in the tray
//   Omnivoir.exe --quit           end the running one
//   Omnivoir.exe --forget         before it is removed: no start with Windows and no place in "open with" any more, as far as they are this program's
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
namespace KgReader;

static class Program
{
    internal static Action? AfterExit;
    /// <summary>The project folder: the one that holds server\server.mjs.</summary>
    internal static readonly string Home = FindHome();
    /// <summary>Questions, highlights and settings: in the user's own folder, where a new version of the program never touches them, or in `data` next to the program when there is one. server/config.mjs has the same rule.</summary>
    static readonly string Profiles = Environment.GetEnvironmentVariable("KGR_APP_TEST") == "1" && Environment.GetEnvironmentVariable("LOCALAPPDATA") is { Length: > 0 } testRoot ? testRoot : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string? Custom = Environment.GetEnvironmentVariable("KGR_DATA_DIR") is { Length: > 0 } d ? d : Directory.Exists(Path.Combine(Home, "data")) ? Path.Combine(Home, "data") : null;
    internal static readonly string Data = Custom ?? Path.Combine(Profiles, "Omnivoir");
    /// <summary>Tests only: windows stay outside the screen and never take the keyboard.</summary>
    internal static readonly bool Test = Environment.GetEnvironmentVariable("KGR_APP_TEST") == "1";
    /// <summary>A test has no tray icon unless it asks for one.</summary>
    internal static readonly bool Tray = !Test || Environment.GetEnvironmentVariable("KGR_APP_TRAY") == "1";
    static readonly string Key = "KGReader." + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes((Home + "|" + Data).ToLowerInvariant())))[..16];

    [DllImport("user32")] static extern bool AllowSetForegroundWindow(int pid);

    static string FindHome()
    {
#if PACKAGED_READER
        // A partial update may temporarily remove server.mjs. Always keep the
        // same home and instance key, even under another copy of the reader.
        return Path.TrimEndingDirectorySeparator(AppContext.BaseDirectory);
#else
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
            if (File.Exists(Path.Combine(d.FullName, "server", "server.mjs"))) return d.FullName;
        return AppContext.BaseDirectory;
#endif
    }

    // Run after acquiring the instance mutex and before even app.log or
    // WebView2 can create a new directory and hide the old profile.
    static void PrepareProfile()
    {
        if (Custom != null || Directory.Exists(Data) || !Directory.Exists(Path.Combine(Profiles, "KG Reader"))) return;
        var info = new System.Diagnostics.ProcessStartInfo(Server.Node()) {
            UseShellExecute = false, CreateNoWindow = true,
            ArgumentList = { Path.Combine(Home, "server", "profile.mjs"), Profiles }
        };
        using var child = System.Diagnostics.Process.Start(info) ?? throw new IOException();
        child.WaitForExit();
        if (child.ExitCode != 0 || !Directory.Exists(Data)) throw new IOException();
    }

    internal static void Log(string line)
    {
        try
        {
            Directory.CreateDirectory(Data);
            var f = Path.Combine(Data, "app.log");
            if (File.Exists(f) && new FileInfo(f).Length > 500_000) File.Move(f, f + ".old", true);
            File.AppendAllText(f, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {line}{Environment.NewLine}");
        }
        catch { }
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Contains("--forget")) { try { if (Setup.AtLogin) Setup.AtLogin = false; if (Setup.OpenWith) Setup.OpenWith = false; return 0; } catch { return 1; } }
        using var mutex = new Mutex(false, @"Local\" + Key);
        bool first; try { first = mutex.WaitOne(0); } catch (AbandonedMutexException) { first = true; }
        if (!first) return Send(args) ? 0 : 2;
        try
        {
            if (args.Contains("--quit")) return 0;
            ApplicationConfiguration.Initialize();
            try { PrepareProfile(); }
            catch {
                if (!Test) MessageBox.Show(Words.T("無法搬移舊版閱讀紀錄。請關閉舊版、檢查磁碟空間和資料夾權限後重試。", "Could not move your reading records. Close the older version and check disk space and permissions, then retry.") + "\n" + Profiles, "Omnivoir");
                return 1;
            }
            Application.ThreadException += (_, e) => Log("error: " + e.Exception);
            using var app = new ReaderApp();
            using var stop = new CancellationTokenSource();
            _ = Listen(app, stop.Token);
            app.Do(args);
            Application.Run(app);
            stop.Cancel();
            return 0;
        }
        catch (Exception e) { Log("failed: " + e); MessageBox.Show(Words.T("Omnivoir 打不開。\n細節在 ", "Omnivoir could not start.\nDetails are in ") + Path.Combine(Data, "app.log"), "Omnivoir"); return 1; }
        finally {
            mutex.ReleaseMutex();
            try { AfterExit?.Invoke(); }
            catch (Exception e) {
                Log("relaunch: "+e.Message);
                if(!Test) MessageBox.Show(Words.T("更新未完成，請重新開啟 Omnivoir。","Update did not finish. Reopen Omnivoir."),"Omnivoir");
            }
        }
    }

    /// <summary>Hands the request to the Omnivoir that is already running, and lets it come to the front.</summary>
    static bool Send(string[] args)
    {
        try
        {
            AllowSetForegroundWindow(-1);
            using var pipe = new NamedPipeClientStream(".", Key, PipeDirection.Out, PipeOptions.CurrentUserOnly);
            pipe.Connect(5000);
            pipe.Write(JsonSerializer.SerializeToUtf8Bytes(args.Select(a => a.StartsWith("--") ? a : Path.GetFullPath(a))));
            return true;
        }
        catch (Exception e) when (e is IOException or TimeoutException or UnauthorizedAccessException) { Log("could not reach the running reader: " + e.Message); return false; }
    }

    static async Task Listen(ReaderApp app, CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
            try
            {
                using var pipe = new NamedPipeServerStream(Key, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.CurrentUserOnly | PipeOptions.Asynchronous);
                await pipe.WaitForConnectionAsync(stop);
                using var all = new MemoryStream(); await pipe.CopyToAsync(all, stop);
                app.Do(JsonSerializer.Deserialize<string[]>(all.ToArray()) ?? []);
            }
            catch (OperationCanceledException) { return; }
            catch (Exception e) when (e is IOException or JsonException) { Log("request: " + e.Message); }
    }
}
