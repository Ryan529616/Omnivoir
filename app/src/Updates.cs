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
        const long repoId=1509207153;
        const string named="https://api.github.com/repos/Ryan529616/Omnivoir";
        const string owner="https://github.com/Ryan529616/";
        using var result=await client.GetAsync($"https://api.github.com/repositories/{repoId}/releases/latest");
        JsonNode release;
        if((int)result.StatusCode is 301 or 302 or 307 or 308 or 404 or 410){
            var repo=JsonNode.Parse(await client.GetStringAsync(named))!;
            if(repo["id"]?.GetValue<long>()!=repoId || repo["url"]?.GetValue<string>()!=named)return null;
            release=JsonNode.Parse(await client.GetStringAsync(named+"/releases/latest"))!;
            if(release["html_url"]?.GetValue<string>()!=repo["html_url"]?.GetValue<string>()+"/releases/tag/v"+version)return null;
        }else{
            result.EnsureSuccessStatusCode();
            release=JsonNode.Parse(await result.Content.ReadAsStringAsync())!;
        }
        if(release["tag_name"]?.GetValue<string>()!="v"+version||release["draft"]?.GetValue<bool>()!=false||release["prerelease"]?.GetValue<bool>()!=false)return null;
        var link=release["html_url"]?.GetValue<string>();
        var tag="/releases/tag/v"+version;
        if(link==null||!link.StartsWith(owner,StringComparison.Ordinal)||!link.EndsWith(tag,StringComparison.Ordinal))return null;
        var slug=link[owner.Length..^tag.Length];
        if(slug is "." or ".." || slug.Length is <1 or >100 || slug.Any(c=>!char.IsAsciiLetterOrDigit(c)&&c is not ('-' or '_' or '.')))return null;
        var name=$"Omnivoir-{version}-setup.exe";
        var asset=release["assets"]!.AsArray().Single(a=>a?["name"]?.GetValue<string>()==name)!;
        if(asset["state"]?.GetValue<string>()!="uploaded" || asset["browser_download_url"]?.GetValue<string>()!=owner+slug+"/releases/download/v"+version+"/"+name)return null;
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
