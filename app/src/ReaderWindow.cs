// One reader window. The page inside is the same one a browser shows; web/host.js talks to this file.
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using static KgReader.Words;
namespace KgReader;

sealed class ReaderWindow : Form
{
    static string Filter => T("PDF、PowerPoint 或圖片", "PDF, PowerPoint or image") + "|*.pdf;*.pptx;*.ppsx;*.ppt;*.pps;*.png;*.jpg;*.jpeg;*.webp|" + T("所有檔案", "All files") + "|*.*";
    static readonly string[] Types = [".pdf", ".pptx", ".ppsx", ".ppt", ".pps", ".png", ".jpg", ".jpeg", ".webp"], Kept = ["undo", "redo", "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll"];

    readonly ReaderApp app; readonly WebView2 view = new() { Dock = DockStyle.Fill, Visible = false }; readonly OpeningNote note = new();
    string? address, first; readonly bool resume; bool leaving, hiding; TaskCompletionSource<bool>? asked; FormWindowState before; int quiet;
    /// <summary>The file this window shows, or null on the start page.</summary>
    internal string? File { get; private set; }
    internal bool Ready { get; private set; }
    internal WindowSession? Pending;
    internal void UpdateFailed(string reason) => Tell(new { @do="updateFailed", reason });
    internal async Task<WindowSession?> CaptureSession(bool restore)
    {
        if (!Ready || hiding || leaving || asked != null || !Ours(view.Source.AbsoluteUri)) return null;
        var raw = await view.CoreWebView2.ExecuteScriptAsync(restore ? "window.omnivoirPrepare(true)" : "window.omnivoirPrepare(false)").WaitAsync(TimeSpan.FromSeconds(8));
        if (JsonNode.Parse(raw) is not JsonObject saved) return null;
        var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        return new WindowSession(r.X,r.Y,r.Width,r.Height,WindowState == FormWindowState.Maximized,saved);
    }
    internal void RefreshInterface(WindowSession snapshot)
    {
        Pending=snapshot; Ready=false;
        view.CoreWebView2.Reload();
    }

    internal ReaderWindow(ReaderApp app, string? file, bool resume)
    {
        this.app = app; first = file; File = file; this.resume = resume;
        Text = "Omnivoir"; Icon = ReaderApp.Icon; MinimumSize = new Size(560, 420); AutoScaleMode = AutoScaleMode.Dpi;
        if (Program.Test) ShowInTaskbar = false;
        Controls.Add(view); Controls.Add(note); Look();
    }
    protected override bool ShowWithoutActivation => Program.Test;

    /* ---------- place and colours ---------- */
    internal void Place(ReaderWindow? near)
    {
        StartPosition = FormStartPosition.Manual; var s = Pending is { } snap ?
            new State { X=snap.X, Y=snap.Y, W=snap.W, H=snap.H, Max=snap.Max } : app.State;
        if (Pending != null) near=null;
        if (Program.Test) { Bounds = new Rectangle(-30000, 0, s.W > 0 ? s.W : 1280, s.H > 0 ? s.H : 840); return; }
        var r = new Rectangle(s.X, s.Y, s.W, s.H); var on = Screen.AllScreens.FirstOrDefault(x => x.WorkingArea.IntersectsWith(new Rectangle(r.X + 40, r.Y, Math.Max(1, r.Width - 80), 30)));
        if (r.Width < 400 || on == null)
        {
            var a = Screen.FromPoint(Cursor.Position).WorkingArea; int w = Math.Min(a.Width * 9 / 10, a.Height * 3 / 2), h = a.Height * 9 / 10;
            r = new Rectangle(a.X + (a.Width - w) / 2, a.Y + (a.Height - h) / 2, w, h);
        }
        if (near is { WindowState: FormWindowState.Normal }) { r = near.Bounds; r.Offset(36, 36); }
        Bounds = r; if (s.Max && near == null) WindowState = FormWindowState.Maximized;
    }
    void Remember()
    {
        if (Program.Test || full) return; var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds; var s = app.State;
        (s.X, s.Y, s.W, s.H, s.Max) = (r.X, r.Y, r.Width, r.Height, WindowState == FormWindowState.Maximized || (WindowState == FormWindowState.Minimized && before == FormWindowState.Maximized)); s.Save();
    }
    protected override void OnResize(EventArgs e) { base.OnResize(e); if (WindowState != FormWindowState.Minimized) before = WindowState; }
    /// <summary>The title bar takes the colour of the bar below it.</summary>
    void Look()
    {
        var s = app.State; Color bar = ColorTranslator.FromHtml(s.Bar), desk = ColorTranslator.FromHtml(s.Desk), ink = ColorTranslator.FromHtml(s.Ink);
        BackColor = note.BackColor = desk; note.ForeColor = ink; view.DefaultBackgroundColor = desk;
        Native.Dwm(Handle, 20, s.Dark ? 1 : 0); Native.Dwm(Handle, 35, ColorTranslator.ToWin32(bar)); Native.Dwm(Handle, 36, ColorTranslator.ToWin32(ink));
    }
    bool full; FormWindowState wasFull;
    void Full()
    {
        if (!full) { Remember(); wasFull = WindowState; full = true; WindowState = FormWindowState.Normal; FormBorderStyle = FormBorderStyle.None; WindowState = FormWindowState.Maximized; }
        else { FormBorderStyle = FormBorderStyle.Sizable; WindowState = wasFull; full = false; Look(); }
        Tell(new { @do = "full", on = full });
    }
    internal void Front()
    {
        if (hiding) { hiding = false; Tell(new { @do = "back" }); } if (!Visible) Show(); if (Program.Test) return;
        if (WindowState == FormWindowState.Minimized) WindowState = before == FormWindowState.Minimized ? FormWindowState.Normal : before;
        Activate(); Native.SetForegroundWindow(Handle); if (Ready) view.Focus();
    }

    /* ---------- start ---------- */
    // Paint as soon as the window opens, including while WebView2 itself is starting.
    // A waiting or error message replaces the whole splash and keeps the label's click handler.
    sealed class OpeningNote : Label
    {
        readonly string status = T("正在開啟閱讀器…", "Opening reader…");
        public OpeningNote()
        {
            Dock = DockStyle.Fill; TextAlign = ContentAlignment.MiddleCenter; UseMnemonic = false;
            Font = new Font("Microsoft JhengHei UI", 11); Padding = new Padding(24);
            AccessibleName = status; ResizeRedraw = DoubleBuffered = true;
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            if (Text.Length > 0) { base.OnPaint(e); return; }
            int ScalePx(int n) => LogicalToDeviceUnits(n);
            int mid = ClientSize.Height / 2, w = ClientSize.Width, size = ScalePx(40);
            e.Graphics.DrawIcon(ReaderApp.Icon, new Rectangle((w - size) / 2, mid - ScalePx(65), size, size));
            const TextFormatFlags center = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine;
            using var name = new Font("Segoe UI", 17, FontStyle.Bold);
            TextRenderer.DrawText(e.Graphics, "Omnivoir", name, new Rectangle(0, mid - ScalePx(15), w, ScalePx(36)), ForeColor, center);
            TextRenderer.DrawText(e.Graphics, status, Font, new Rectangle(0, mid + ScalePx(23), w, ScalePx(29)), ForeColor, center);
        }
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            note.Update();
            Server.Whole(); var env = app.Web(); var at = app.Server.Address();
            // Another Omnivoir has the browser's folder open, in another language: wait until it is gone.
            while (true) try { await view.EnsureCoreWebView2Async(await env); break; }
                catch (System.Runtime.InteropServices.COMException x) when (x.HResult == unchecked((int)0x8007139F)) { if (note.Text != ReaderApp.Other) Say(ReaderApp.Other); await Task.Delay(1000); if (IsDisposed) return; }
            if (IsDisposed) return; Prepare(view.CoreWebView2);
            Go(await at);
        }
        catch (WebView2RuntimeNotFoundException) { Say(T("這台電腦缺少 Microsoft Edge WebView2。\n按這裡打開微軟的下載頁，裝好後再重新打開。", "This computer does not have Microsoft Edge WebView2.\nClick here for Microsoft's download page, install it, and open Omnivoir again."), true); note.Cursor = Cursors.Hand; note.Click += (_, _) => Outside("https://developer.microsoft.com/microsoft-edge/webview2/#download"); }
        catch (Exception x) when (x is ServerError) { Say(x.Message, true); }
        catch (Exception x) { Program.Log("window: " + x); Say(T("視窗打不開。細節在 ", "The window could not open. Details are in ") + Path.Combine(Program.Data, "app.log"), true); }
    }
    internal void Say(string text, bool failed = false) { if (IsDisposed) return; note.AccessibleName = note.Text = text; view.Visible = false; note.Visible = true; Program.Log("shown: " + text.Replace("\n", " ")); }
    internal void Go(string to) { if (IsDisposed || view.CoreWebView2 == null) return; address = to; Ready = false; first ??= File; view.CoreWebView2.Navigate(to); }

    void Prepare(CoreWebView2 w)
    {
        var s = w.Settings; s.AreBrowserAcceleratorKeysEnabled = s.IsStatusBarEnabled = s.IsZoomControlEnabled = s.IsPasswordAutosaveEnabled = s.IsGeneralAutofillEnabled = s.IsSwipeNavigationEnabled = false; s.AreDevToolsEnabled = Program.Test;
        w.DocumentTitleChanged += (_, _) => Text = string.IsNullOrWhiteSpace(w.DocumentTitle) ? "Omnivoir" : w.DocumentTitle;
        w.NavigationStarting += (_, e) => { if (address == null || !e.Uri.StartsWith(address, StringComparison.Ordinal)) { e.Cancel = true; if (e.IsUserInitiated) Outside(e.Uri); } };
        w.NavigationCompleted += (_, e) => { if (e.IsSuccess) { note.Text = ""; view.Visible = true; note.Visible = false; if (!Program.Test && ActiveForm == this) view.Focus(); } else if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) Say(T("連不上閱讀器的伺服器。", "The reader's server does not answer."), true); };
        w.NewWindowRequested += (_, e) => { e.Handled = true; Outside(e.Uri); };
        w.PermissionRequested += (_, e) =>
        {
            // Let WebView ask on a user gesture. Never remember a microphone grant.
            if (e.PermissionKind == CoreWebView2PermissionKind.Microphone && !Program.Test &&
                e.IsUserInitiated && Ours(e.Uri) && Ours(w.Source))
            {
                e.SavesInProfile = false;
                e.State = CoreWebView2PermissionState.Default;
                return;
            }
            e.State = Ours(e.Uri) && e.PermissionKind is CoreWebView2PermissionKind.FileReadWrite or CoreWebView2PermissionKind.ClipboardRead ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
        };
        w.ContextMenuRequested += (_, e) =>
        {
            for (int i = e.MenuItems.Count - 1; i >= 0; i--) if (!Kept.Contains(e.MenuItems[i].Name)) e.MenuItems.RemoveAt(i);
            if (e.MenuItems.Count == 0 || !(e.ContextMenuTarget.IsEditable || e.ContextMenuTarget.HasSelection)) e.Handled = true;
        };
        w.ProcessFailed += (_, e) => { Program.Log("browser part: " + e.ProcessFailedKind); if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited && address != null) BeginInvoke(() => Go(address)); else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) BeginInvoke(() => { leaving = true; Close(); }); };
        w.WebMessageReceived += (_, e) => { if (Ours(e.Source)) try { Heard(JsonNode.Parse(e.WebMessageAsJson)!.AsObject(), e.AdditionalObjects); } catch (Exception x) { Program.Log("message: " + x); } };
    }
    bool Ours(string uri) => address != null && (uri + "/").StartsWith(address, StringComparison.Ordinal);
    /// <summary>Web pages open in the user's own browser. Nothing else is ever started from here.</summary>
    static void Outside(string uri)
    {
        if (!Uri.TryCreate(uri, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https")) return;
        if (Program.Test) { Program.Log("outside: " + u.AbsoluteUri); return; }
        try { Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true })?.Dispose(); } catch (System.ComponentModel.Win32Exception x) { Program.Log("outside: " + x.Message); }
    }

    /* ---------- talking with the page ---------- */
    void Tell(object m, params object[] with) { if (!IsDisposed && view.CoreWebView2 is { } w) { if (with.Length > 0) w.PostWebMessageAsJson(JsonSerializer.Serialize(m), [.. with]); else w.PostWebMessageAsJson(JsonSerializer.Serialize(m)); } }
    /// <summary>A handle the page can read and, for the highlights, write.</summary>
    object? FileHandle(string? path) => path != null && Path.IsPathFullyQualified(path) && Types.Contains(Path.GetExtension(path).ToLowerInvariant()) && System.IO.File.Exists(path)
        ? view.CoreWebView2.Environment.CreateWebFileSystemFileHandle(path, CoreWebView2FileSystemHandlePermission.ReadWrite) : null;
    void Give(int id, string? path, bool quiet = false)
    {
        if (path != null && !quiet && app.Bring(path, this)) { Tell(new { id, elsewhere = true }); return; }
        var h = FileHandle(path); if (h != null) Tell(new { id, path }, h); else Tell(new { id, path, missing = path != null });
    }

    internal void Open(string path)
    {
        var h = FileHandle(path); if (h != null) Tell(new { @do = "open", path }, h);
        else Tell(new { @do = "say", text = System.IO.File.Exists(path) ? T("打不開這種檔案。請選 PDF，或 PNG、JPEG、WebP 圖片。", "This kind of file cannot be opened. Choose a PDF, or a PNG, JPEG or WebP image.") : T("找不到這個檔案：", "This file was not found: ") + Path.GetFileName(path) });
    }
    internal static string? PickFile(IWin32Window? owner)
    {
        if (Program.Test) return Environment.GetEnvironmentVariable("KGR_APP_PICK");
        using var d = new OpenFileDialog { Filter = Filter, Title = T("打開 PDF 或圖片", "Open a PDF or an image") }; return d.ShowDialog(owner) == DialogResult.OK ? d.FileName : null;
    }

    static string? PickFolder(IWin32Window owner, string? at)
    {
        if (Program.Test) return Environment.GetEnvironmentVariable("KGR_APP_FOLDER");
        using var d = new FolderBrowserDialog { InitialDirectory = Directory.Exists(at) ? at : "" }; return d.ShowDialog(owner) == DialogResult.OK ? d.SelectedPath : null;
    }

    // The top-level Reader owns the clip. The sandbox has no capture command,
    // and callers cannot supply an arbitrary rectangle or protocol method.
    async Task CaptureArtifact(int id)
    {
        const string bounds = """
          (() => {
            const f = document.querySelector('#artifactStudio[open] #artFrame[data-capture]');
            if (!f || !f.matches('iframe[src="/artifact-frame"]') || document.hidden) return null;
            const a = f.getBoundingClientRect(), p = f.parentElement, b = p.getBoundingClientRect();
            const x = Math.ceil(Math.max(0,a.left,b.left)), y = Math.ceil(Math.max(0,a.top,b.top));
            const width = Math.floor(Math.min(innerWidth,a.right,b.left+p.clientWidth))-x;
            const height = Math.floor(Math.min(innerHeight,a.bottom,b.top+p.clientHeight))-y;
            if (width<8 || height<8 || document.elementFromPoint(x+width/2,y+height/2)!==f) return null;
            return {key:f.dataset.capture,clip:{x,y,width,height,scale:Math.min(1,3200/(devicePixelRatio*Math.max(width,height)))}};
          })()
          """;
        try
        {
            var w = view.CoreWebView2;
            if (w == null || !Ours(w.Source) || WindowState == FormWindowState.Minimized) throw new InvalidOperationException();
            var before = await w.ExecuteScriptAsync(bounds);
            var clip = JsonNode.Parse(before)?["clip"] ?? throw new InvalidOperationException();
            var args = JsonSerializer.Serialize(new { format = "png", fromSurface = true, captureBeyondViewport = false, clip });
            var pixels = await w.CallDevToolsProtocolMethodAsync("Page.captureScreenshot", args);
            if (before != await w.ExecuteScriptAsync(bounds)) throw new InvalidOperationException();
            Tell(new { id, data = JsonNode.Parse(pixels)?["data"]?.GetValue<string>() });
        }
        catch (Exception) { Tell(new { id, unavailable = true }); }
    }

    void Heard(JsonObject m, IReadOnlyList<object>? with)
    {
        string? S(string k) => m[k]?.GetValue<string>(); int id = m["id"]?.GetValue<int>() ?? 0;
        switch (S("do"))
        {
            case "artifactCapture": _ = CaptureArtifact(id); break;
            case "ready":
                Ready = true;
                if (Pending is { } snap) { Pending=null; first=null; quiet++; Tell(new { @do="restore", session=snap.Session }); }
                else if ((first ?? File) is { } f) { first = null; Open(f); }
                else if (resume && quiet++ == 0) Tell(new { @do = "resume" });
                if (!Program.Test && ActiveForm == this) view.Focus();
                break;
            case "applyUpdate": _ = app.ApplyUpdate(this,S("action"),m["restore"]?.GetValue<bool>() ?? true,S("version")); break;
            case "pick": BeginInvoke(() => { if (!IsDisposed) Give(id, PickFile(this)); }); break; // not inside the page's call: a dialog keeps its own message loop
            case "folder": var at = S("path"); BeginInvoke(() => { if (!IsDisposed) Tell(new { id, path = PickFolder(this, at) }); }); break;
            case "file": Give(id, S("path")); break;
            case "peek": Give(id, S("path"), true); break;
            case "path": Give(id, with is { Count: > 0 } && with[0] is CoreWebView2File dropped ? dropped.Path : null); break;
            case "elsewhere": app.Open(S("path")!); break;
            case "now": File = S("path"); break;
            case "new": app.NewWindow(); break;
            case "close": Close(); break;
            case "full": Full(); break;
            case "look": (app.State.Bar, app.State.Desk, app.State.Ink, app.State.Dark) = (S("bar")!, S("desk")!, S("ink")!, m["dark"]!.GetValue<bool>()); app.State.Save(); Look(); break;
            case "flash": if (hiding) { hiding = false; Tell(new { @do = "back" }); if (!Program.Test) WindowState = FormWindowState.Minimized; Visible = true; } if (ActiveForm != this) Native.Flash(Handle); break;
            case "setup": Tell(new { id, login = Setup.AtLogin, openWith = Setup.OpenWith }); break;
            case "set":
                string? error = null;
                try { if (S("key") == "login") Setup.AtLogin = m["on"]!.GetValue<bool>(); else Setup.OpenWith = m["on"]!.GetValue<bool>(); } catch (Exception x) { Program.Log("setup: " + x); error = x.Message; }
                Tell(new { id, login = Setup.AtLogin, openWith = Setup.OpenWith, error }); break;
            case "heard": answered?.TrySetResult(); break;
            case "stay": asked?.TrySetResult(false); break;
            case "bye": Bye(m["busy"]?.GetValue<bool>() ?? false); break;
            case "idle": if (hiding) { leaving = true; asked?.TrySetResult(true); Close(); } break;
        }
    }

    /* ---------- closing ---------- */
    TaskCompletionSource? answered; bool quitting;
    /// <summary>Asks the page whether this window may go. The page shows its own question about highlights that are not in the PDF yet.</summary>
    internal async Task<bool> MayGo(bool quit)
    {
        if (leaving || !Ready || IsDisposed) { leaving = true; Close(); return true; }
        if (asked != null) { Front(); return await asked.Task && !hiding; }
        var mine = asked = new(TaskCreationOptions.RunContinuationsAsynchronously); quitting = quit;
        try
        {
            answered = new(); Tell(new { @do = "closing" });
            if (await Task.WhenAny(answered.Task, Task.Delay(3000)) != answered.Task) { Program.Log("the page did not answer; closing"); leaving = true; Close(); return true; }
            return await mine.Task;
        }
        finally { asked = null; }
    }
    void Bye(bool busy)
    {
        Remember();
        if (busy && quitting && !Program.Test && MessageBox.Show(this, T("還有一題沒有答完，現在結束就會停掉。\n要結束嗎？", "A question is still being answered. Quitting stops it.\nQuit anyway?"), "Omnivoir", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) { asked?.TrySetResult(false); return; }
        if (busy && !quitting) { hiding = true; Program.Log("closed while a question is running; waiting for it"); Hide(); asked?.TrySetResult(true); return; } // the answer goes on; "idle" closes the window then
        leaving = true; asked?.TrySetResult(true); Close();
    }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!leaving && Ready && e.CloseReason is CloseReason.UserClosing or CloseReason.None) { e.Cancel = true; if (asked == null) _ = MayGo(false); else Front(); return; }
        Remember(); base.OnFormClosing(e);
    }
    protected override void Dispose(bool all) { if (all) { view.Dispose(); note.Dispose(); } base.Dispose(all); }
}
