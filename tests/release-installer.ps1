param(
  [Parameter(Mandatory=$true)][string]$Installer,
  [Parameter(Mandatory=$true)][string]$FixtureDirectory
)
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath($FixtureDirectory)
$taskTemp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
if (!$taskRoot.StartsWith($taskTemp, [StringComparison]::OrdinalIgnoreCase) -or !(Split-Path $taskRoot -Leaf).StartsWith('catalogo-release-test-')) { throw 'Directory di test non valida.' }
$taskInstall = Join-Path $taskRoot 'installed'
$taskExecutable = Join-Path $taskInstall 'shelfdesk.exe'
$taskUninstall = Join-Path $taskInstall 'uninstall.exe'
$taskProduct = 'ShelfDesk'
$taskIdentifier = 'dev.diaboliko.shelfdesk'
$taskRunPath = 'Software\Microsoft\Windows\CurrentVersion\Run'
$taskInstallerKey = 'HKCU:\Software\dev.diaboliko.shelfdesk\Installer'
$taskManufacturerKey = 'HKCU:\Software\Diaboliko\ShelfDesk'
$taskUninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ShelfDesk'
$taskMachineUninstallKey = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ShelfDesk'

# Never run maintenance over a user's existing installation. Native persistence
# verification can still use the safe replacement simulation in that situation.
if ((Test-Path -LiteralPath $taskUninstallKey) -or (Test-Path -LiteralPath $taskMachineUninstallKey) -or (Test-Path -LiteralPath $taskInstallerKey)) {
  @{ skipped = $true; reason = 'Installazione/preferenza esistente: usata simulazione isolata, senza modificare la registrazione reale.' } | ConvertTo-Json -Compress
  exit 0
}

$taskShell = New-Object -ComObject WScript.Shell
$taskShortcutPaths = @(
  (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) "$taskProduct.lnk"),
  (Join-Path ([Environment]::GetFolderPath('Programs')) "$taskProduct.lnk")
)
$taskShortcutSnapshots = @{}
foreach ($taskShortcut in $taskShortcutPaths) {
  if (Test-Path -LiteralPath $taskShortcut) { $taskShortcutSnapshots[$taskShortcut] = [IO.File]::ReadAllBytes($taskShortcut) }
}
$taskRegistry = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($taskRunPath)
$taskPreviousRun = $null
$taskPreviousKind = $null
if ($taskRegistry -and $taskRegistry.GetValueNames() -contains $taskIdentifier) {
  $taskPreviousRun = $taskRegistry.GetValue($taskIdentifier, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  $taskPreviousKind = $taskRegistry.GetValueKind($taskIdentifier)
}
if ($taskRegistry) { $taskRegistry.Close() }
$taskManufacturerSnapshot = Join-Path $taskRoot 'previous-installer.reg'
if (Test-Path -LiteralPath $taskManufacturerKey) {
  & reg.exe export 'HKCU\Software\Diaboliko\ShelfDesk' $taskManufacturerSnapshot /y | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Snapshot registro non riuscito.' }
}

function Invoke-TaskInstaller {
  $taskResult = Start-Process -FilePath $Installer -ArgumentList @('/S', "/D=$taskInstall") -WindowStyle Hidden -Wait -PassThru
  if ($taskResult.ExitCode -ne 0) { throw "Installer exit code $($taskResult.ExitCode)" }
}
function Assert-TaskRegistration {
  if (!(Test-Path -LiteralPath $taskExecutable)) { throw 'Eseguibile installato non trovato.' }
  $taskValues = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($taskRunPath)
  try {
    if ($taskValues -and $taskValues.GetValueNames() -contains $taskIdentifier) { throw 'Autostart attivo senza consenso.' }
  } finally { if ($taskValues) { $taskValues.Close() } }
  $taskMetadata = Get-ItemProperty -LiteralPath $taskUninstallKey
  if ($taskMetadata.DisplayName -ne $taskProduct -or $taskMetadata.Publisher -ne 'Diaboliko' -or $taskMetadata.DisplayVersion -ne '1.0.0') { throw 'Metadati installer errati.' }
  foreach ($taskShortcut in $taskShortcutPaths) {
    if (!(Test-Path -LiteralPath $taskShortcut)) { throw "Collegamento mancante: $taskShortcut" }
    if ($taskShell.CreateShortcut($taskShortcut).TargetPath -ne $taskExecutable) { throw 'Destinazione del collegamento errata.' }
  }
}
function Invoke-TaskUninstaller {
  if (Test-Path -LiteralPath $taskUninstall) {
    # NSIS normally copies itself outside INSTDIR before uninstalling. Do the
    # same explicitly so -Wait observes the actual worker and self-deletion
    # does not fail because uninstall.exe is still executing in INSTDIR.
    $taskUninstallWorker = Join-Path $taskRoot 'uninstall-check.exe'
    Copy-Item -LiteralPath $taskUninstall -Destination $taskUninstallWorker -Force
    $taskResult = Start-Process -FilePath $taskUninstallWorker -ArgumentList @('/S', "_?=$taskInstall") -WindowStyle Hidden -Wait -PassThru
    if ($taskResult.ExitCode -ne 0) { throw "Uninstaller exit code $($taskResult.ExitCode)" }
  }
}

$taskSucceeded = $false
try {
  Invoke-TaskInstaller
  Assert-TaskRegistration
  $taskFirstHash = (Get-FileHash -LiteralPath $taskExecutable -Algorithm SHA256).Hash
  Invoke-TaskInstaller
  Assert-TaskRegistration
  if ((Get-FileHash -LiteralPath $taskExecutable -Algorithm SHA256).Hash -ne $taskFirstHash) { throw 'Reinstallazione della stessa versione non coerente.' }
  Invoke-TaskUninstaller
  if (Test-Path -LiteralPath $taskExecutable) { throw 'Eseguibile non rimosso.' }
  $taskValues = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($taskRunPath)
  try { if ($taskValues -and $taskValues.GetValueNames() -contains $taskIdentifier) { throw 'Autostart non rimosso.' } } finally { if ($taskValues) { $taskValues.Close() } }
  foreach ($taskShortcut in $taskShortcutPaths) { if (Test-Path -LiteralPath $taskShortcut) { throw 'Collegamento non rimosso.' } }
  $taskSucceeded = $true
  @{ skipped = $false; installed = $true; reinstalled = $true; uninstalled = $true; startupEntries = 0; correctExecutable = $true; startMenu = $true; desktop = $true; startupRemoved = $true } | ConvertTo-Json -Compress
} finally {
  # Also restore exactly the prior user-owned links/value after an assertion failure.
  if (!$taskSucceeded) { try { Invoke-TaskUninstaller } catch { Write-Warning $_ } }
  $taskValues = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($taskRunPath)
  try {
    if ($null -ne $taskPreviousRun) { $taskValues.SetValue($taskIdentifier, $taskPreviousRun, $taskPreviousKind) }
    else { $taskValues.DeleteValue($taskIdentifier, $false) }
  } finally { if ($taskValues) { $taskValues.Close() } }
  foreach ($taskShortcut in $taskShortcutPaths) {
    if ($taskShortcutSnapshots.ContainsKey($taskShortcut)) { [IO.File]::WriteAllBytes($taskShortcut, $taskShortcutSnapshots[$taskShortcut]) }
  }
  if (Test-Path -LiteralPath $taskManufacturerSnapshot) {
    & reg.exe import $taskManufacturerSnapshot | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Ripristino registro originale non riuscito.' }
  }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($taskShell)
}
