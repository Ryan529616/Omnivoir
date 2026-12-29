; The installer for Windows, made by tools/pack.mjs from the same folder the zip holds. For one user, without administrator rights.
;   ISCC /DVersion=0.2.0 /DSource="…\tmp\pack\Omnivoir" /DOut="…\tmp\pack" app\setup.iss
; Questions, highlights and settings are in %LOCALAPPDATA%\Omnivoir, away from the program: an update never touches them, and removing the program asks first.
; Without a window: setup /VERYSILENT, and unins000.exe /VERYSILENT keeps them unless /DELETEDATA is given.
; Tests give other values for these three, so that they never touch a Omnivoir that is installed.
#ifndef Id
  #define Id "{6C1D0B0E-5A57-4C0B-9E0B-2F1B7F6C4A21}"
#endif
#ifndef Link
  #define Link "Omnivoir"
#endif
#ifndef Packing
  #define Packing "lzma2/max"
#endif
[Setup]
AppId={{#Id}
AppName=Omnivoir
AppVersion={#Version}
AppVerName=Omnivoir {#Version}
AppPublisher=Ryan529616
AppPublisherURL=https://github.com/Ryan529616/Omnivoir
AppSupportURL=https://github.com/Ryan529616/Omnivoir/issues
#if Pos("-", Version) > 0
VersionInfoVersion={#Copy(Version, 1, Pos("-", Version) - 1)}
#else
VersionInfoVersion={#Version}
#endif
DefaultDirName={autopf}\Omnivoir
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableProgramGroupPage=yes
DisableWelcomePage=yes
DisableDirPage=auto
DisableReadyPage=yes
CloseApplications=no
; Omnivoir inherits this guard from the Setup that opens it, and could then not follow the folder link that Codex is installed behind.
RedirectionGuard=no
UsePreviousTasks=yes
WizardStyle=modern
SetupIconFile=icon.ico
WizardSmallImageFile=icon.png
WizardImageFile=side.png
UninstallDisplayIcon={app}\Omnivoir.exe
UninstallDisplayName=Omnivoir
OutputDir={#Out}
OutputBaseFilename=Omnivoir-{#Version}-setup
Compression={#Packing}
SolidCompression=yes
LanguageDetectionMethod=uilanguage
ShowLanguageDialog=no

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "zh"; MessagesFile: "compiler:Default.isl,setup-zh.isl"

[CustomMessages]
en.Desktop=Put an icon on the desktop
zh.Desktop=在桌面放一個圖示
en.Start=Open Omnivoir
zh.Start=打開 Omnivoir
en.StillOpen=Omnivoir is still open. Right-click its icon at the bottom right of the screen, choose “Quit”, and then select Retry.
zh.StillOpen=Omnivoir 還開著。在螢幕右下角的圖示上按右鍵，選「結束」，再按「重試」。
en.DeleteData=Also delete your questions, highlights and settings?%n%nThey are in %1.%n%nChoose No to keep them for the next time you install Omnivoir. Your PDF files are never deleted.
zh.DeleteData=問答、畫線和設定也要一起刪掉嗎？%n%n它們放在 %1。%n%n選「否」就留著，下次安裝 Omnivoir 還在。你的 PDF 檔案不會被刪掉。

en.Strange=There are other files in this folder. Choose an empty folder, or one that does not exist yet.
zh.Strange=這個資料夾裡有別的檔案。請選空的資料夾，或還不存在的資料夾。

[Messages]
en.SelectTasksLabel2=Choose what else to do, and then select Install.

[Tasks]
Name: "desktop"; Description: "{cm:Desktop}"; Flags: unchecked

[Dirs]
; also taken away again when it was there, empty, before
Name: "{app}"; Flags: uninsalwaysuninstall

[InstallDelete]
Type: files; Name: "{app}\KGReader.exe"; Check: Updating
; what an older version put here and this one may no longer have; only over a Omnivoir that is there
Type: filesandordirs; Name: "{app}\server"; Check: Updating
Type: filesandordirs; Name: "{app}\web"; Check: Updating
Type: filesandordirs; Name: "{app}\locales"; Check: Updating
Type: filesandordirs; Name: "{app}\node_modules"; Check: Updating
Type: filesandordirs; Name: "{app}\licenses"; Check: Updating

[Files]
; the program first: with it there, the folder is known as this program's own, also when the rest was cut off
Source: "{#Source}\Omnivoir.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Source}\*"; Excludes: "\Omnivoir.exe"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#Link}"; Filename: "{app}\Omnivoir.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\{#Link}"; Filename: "{app}\Omnivoir.exe"; WorkingDir: "{app}"; Tasks: desktop

[Run]
Filename: "{app}\Omnivoir.exe"; Description: "{cm:Start}"; Flags: nowait postinstall skipifsilent
Filename: "{app}\Omnivoir.exe"; Flags: nowait skipifnotsilent; Check: RelaunchUpdate

[UninstallRun]
Filename: "{app}\Omnivoir.exe"; Parameters: "--forget"; Flags: runhidden waituntilterminated; RunOnceId: "forget"

[Code]
var Update: Boolean;

function RelaunchUpdate: Boolean;
begin
  Result := ExpandConstant('{param:OMNIVOIRUPDATE|0}') = '1';
end;

function Updating: Boolean;
begin
  Result := Update;
end;

{ A program that runs cannot be opened for writing. }
function Free(const F: String): Boolean;
var S: TFileStream;
begin
  Result := not FileExists(F);
  if not Result then try
    S := TFileStream.Create(F, fmOpenReadWrite or fmShareExclusive);
    S.Free;
    Result := True;
  except
  end;
end;

{ Asks the Omnivoir in this folder to end, and waits until it has. }
function Quit(const Dir: String; Silent: Boolean): Boolean;
var Exe, Legacy: String; Code, I: Integer;
begin
  Exe := Dir + '\Omnivoir.exe';
  Legacy := Dir + '\KGReader.exe';
  repeat
    Result := Free(Exe) and Free(Legacy) and Free(Dir + '\runtime\node.exe');
    if not Result then begin
      if not Free(Legacy) then Exec(Legacy, '--quit', Dir, SW_HIDE, ewWaitUntilTerminated, Code);
      if not Free(Exe) then Exec(Exe, '--quit', Dir, SW_HIDE, ewWaitUntilTerminated, Code);
      for I := 1 to 75 do begin
        Result := Free(Exe) and Free(Legacy) and Free(Dir + '\runtime\node.exe');
        if Result then break;
        Sleep(200);
      end;
    end;
  until Result or Silent or (MsgBox(CustomMessage('StillOpen'), mbError, MB_RETRYCANCEL) <> IDRETRY);
end;

{ A folder with other things in it: an update would later delete those that have the name of a folder of the program. }
function Strange(const Dir: String): Boolean;
var F: TFindRec;
begin
  Result := False;
  if FileExists(Dir + '\Omnivoir.exe') or FileExists(Dir + '\KGReader.exe') or (CompareText(Dir, ExpandConstant('{autopf}\Omnivoir')) = 0) then exit;
  if FindFirst(Dir + '\*', F) then try
    repeat
      Result := (F.Name <> '.') and (F.Name <> '..');
    until Result or not FindNext(F);
  finally
    FindClose(F);
  end;
end;

{ Without a window, PrepareToInstall says no instead. }
function NextButtonClick(Page: Integer): Boolean;
begin
  Result := (Page <> wpSelectDir) or WizardSilent or not Strange(WizardDirValue);
  if not Result then MsgBox(CustomMessage('Strange'), mbError, MB_OK);
end;

{ The last page before the files are copied: its button says so. }
procedure CurPageChanged(Page: Integer);
begin
  if Page = wpSelectTasks then WizardForm.NextButton.Caption := SetupMessage(msgButtonInstall);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  if Strange(ExpandConstant('{app}')) then begin
    Result := CustomMessage('Strange');
    exit;
  end;
  Update := (FileExists(ExpandConstant('{app}\Omnivoir.exe')) or FileExists(ExpandConstant('{app}\KGReader.exe'))) and DirExists(ExpandConstant('{app}\server'));
  if not Quit(ExpandConstant('{app}'), WizardSilent) then Result := CustomMessage('StillOpen');
end;

function InitializeUninstall: Boolean;
begin
  Result := Quit(ExpandConstant('{app}'), UninstallSilent);
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var Data: String; I: Integer; Gone: Boolean;
begin
  if Step <> usPostUninstall then exit;
  #ifdef IsolatedSetupTest
  { Fixed at compile time for the separate test installer, never read from
    an environment variable or an uninstall command line. }
  Data := '{#Out}\test-profile';
  #else
  Data := ExpandConstant('{localappdata}\Omnivoir');
  #endif
  if not DirExists(Data) then exit;
  if UninstallSilent then begin
    Gone := False;
    for I := 1 to ParamCount do if CompareText(ParamStr(I), '/DELETEDATA') = 0 then Gone := True;
  end else
    Gone := MsgBox(FmtMessage(CustomMessage('DeleteData'), [Data]), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
  if Gone then DelTree(Data, True, True, True);
end;
