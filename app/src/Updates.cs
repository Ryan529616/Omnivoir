using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
namespace KgReader;

// A single-use handoff, scoped to this application directory and data profile.
sealed record WindowSession(int X,int Y,int W,int H,bool Max,JsonObject Session)
{
    static string FileName => Path.Combine(Program.Data,"update-session-"+Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(Program.Home.ToLowerInvariant())))[..16]+".json");
    internal static void Save(WindowSession[] sessions)
    {
        Directory.CreateDirectory(Program.Data);
        var bytes=JsonSerializer.SerializeToUtf8Bytes(sessions);
        if(bytes.Length>16*1024*1024)throw new InvalidDataException();
        var tmp=FileName+".tmp";
        try { File.WriteAllBytes(tmp,bytes); File.Move(tmp,FileName,true); }
        finally { File.Delete(tmp); }
    }
    internal static WindowSession[] Take()
    {
        try {
            if(!File.Exists(FileName))return [];
            var sessions=JsonSerializer.Deserialize<WindowSession[]>(File.ReadAllBytes(FileName)) ?? [];
            File.Delete(FileName);
            return sessions;
        }catch(Exception e){Program.Log("session: "+e.GetType().Name);return [];}
    }
}

// The web view never chooses an executable or a download location. Before
// handing off, independently check the current stable asset and lock its bytes.
sealed class UpdateInstaller(FileStream file) : IDisposable
{
    internal static bool Installed {
        get {
#if PACKAGED_READER
            return !Program.Test && File.Exists(Path.Combine(Program.Home,"unins000.exe"));
#else
            return false;
#endif
        }
    }
    internal static async Task<UpdateInstaller?> Verify(string? version)
    {
        if(!Installed || !Version.TryParse(version,out var next) || next.Revision!=-1 || next.Build<0 ||
           next.ToString()!=version || next<=typeof(Program).Assembly.GetName().Version)return null;
        using var client=new HttpClient(new HttpClientHandler { AllowAutoRedirect=false }){Timeout=TimeSpan.FromSeconds(20),MaxResponseContentBufferSize=2*1024*1024};
        client.DefaultRequestHeaders.UserAgent.ParseAdd("Omnivoir-Updater");
        var release=JsonNode.Parse(await client.GetStringAsync("https://api.github.com/repos/Ryan529616/kg-reader/releases/latest"))!;
        if(release["tag_name"]?.GetValue<string>()!="v"+version||release["draft"]?.GetValue<bool>()!=false||release["prerelease"]?.GetValue<bool>()!=false)return null;
        var name=$"Omnivoir-{version}-setup.exe";
        var asset=release["assets"]!.AsArray().Single(a=>a?["name"]?.GetValue<string>()==name)!;
        var path=Path.Combine(Program.Data,"updates",name);
        var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,65536,true);
        try {
            var hash=Convert.ToHexStringLower(await SHA256.HashDataAsync(stream));
            if(stream.Length!=asset["size"]!.GetValue<long>() || asset["digest"]?.GetValue<string>()!="sha256:"+hash)throw new InvalidDataException();
            return new UpdateInstaller(stream);
        }catch{stream.Dispose();throw;}
    }
    internal void Run()
    {
        using(file) {
            var start=new ProcessStartInfo(file.Name){UseShellExecute=true,WorkingDirectory=Path.GetDirectoryName(file.Name)!};
            start.ArgumentList.Add("/SILENT");start.ArgumentList.Add("/NORESTART");
            start.ArgumentList.Add("/DIR="+Program.Home);start.ArgumentList.Add("/OMNIVOIRUPDATE=1");
            Process.Start(start)?.Dispose();
        }
    }
    public void Dispose()=>file.Dispose();
}
