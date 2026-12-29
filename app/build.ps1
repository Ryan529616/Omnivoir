# Builds the Omnivoir window into app\out with the .NET SDK. The WebView2 package comes from nuget.org the first time.
# -Offline: only packages that are already on this computer. -Alone: one file that needs no .NET on the computer it runs on, for the download.
param([string]$Destination = "$PSScriptRoot\out", [switch]$Offline, [switch]$Alone)
$ErrorActionPreference = 'Stop'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$work = Join-Path $PSScriptRoot "..\tmp\app-build$(if ($Alone) { '-alone' })"
New-Item -ItemType Directory -Force -Path $work | Out-Null
$exe = Join-Path $Destination 'Omnivoir.exe'
if (Get-Process Omnivoir -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) { throw 'Omnivoir is running. Quit it from its tray menu first.' }
$more = @("-p:Version=$((Get-Content "$PSScriptRoot\..\package.json" -Raw | ConvertFrom-Json).version)"); if ($Offline) { $more += '--source', $work, '-p:NuGetAudit=false' }
if ($Alone) { $more += '--self-contained', 'true', '-p:PublishSingleFile=true' }
dotnet publish "$PSScriptRoot\Omnivoir.csproj" --artifacts-path $work --configuration Release --output $Destination --nologo -v quiet @more
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
Get-ChildItem $Destination -Include *.xml, *.Wpf.dll -Recurse | Remove-Item
Write-Output "Built $exe"
