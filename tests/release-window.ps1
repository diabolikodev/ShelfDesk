param(
  [Parameter(Mandatory=$true)][int]$AppProcessId,
  [long]$WindowHandle = 0,
  [ValidateSet('state','minimize','close')][string]$Action = 'state'
)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class LibraryReleaseWindow {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct Placement {
    public int Length, Flags, ShowCommand;
    public Point MinPosition, MaxPosition;
    public Rect NormalPosition;
  }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string name);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr wp, IntPtr lp);
  [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr window, ref Placement placement);
}
'@
$taskProcess = Get-Process -Id $AppProcessId
$taskProcess.Refresh()
# WebView2 can expose a different helper window as MainWindowHandle after minimization.
# Bind the first call to the product title and process. Keep that exact handle afterwards.
$taskWindow = [IntPtr]$WindowHandle
[uint32]$owner = 0
if ($taskWindow -eq [IntPtr]::Zero) {
  do {
    $taskWindow = [LibraryReleaseWindow]::FindWindowEx([IntPtr]::Zero, $taskWindow, $null, 'ShelfDesk')
    if ($taskWindow -eq [IntPtr]::Zero) { break }
    [void][LibraryReleaseWindow]::GetWindowThreadProcessId($taskWindow, [ref]$owner)
  } while ($owner -ne $AppProcessId)
  if ($taskWindow -eq [IntPtr]::Zero) { $taskWindow = $taskProcess.MainWindowHandle }
}
[void][LibraryReleaseWindow]::GetWindowThreadProcessId($taskWindow, [ref]$owner)
if ($owner -ne $AppProcessId) { throw 'Finestra non appartenente al processo di test.' }
if ($taskWindow -eq [IntPtr]::Zero) { throw 'Finestra del processo di test non trovata.' }
if ($Action -eq 'minimize') { [void][LibraryReleaseWindow]::PostMessage($taskWindow, 0x0112, [IntPtr]0xF020, [IntPtr]::Zero) }
if ($Action -eq 'close') { [void][LibraryReleaseWindow]::PostMessage($taskWindow, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) }
$taskPlacement = New-Object LibraryReleaseWindow+Placement
$taskPlacement.Length = [Runtime.InteropServices.Marshal]::SizeOf($taskPlacement)
[void][LibraryReleaseWindow]::GetWindowPlacement($taskWindow, [ref]$taskPlacement)
@{
  handle = $taskWindow.ToInt64().ToString()
  foreground = ([LibraryReleaseWindow]::GetForegroundWindow() -eq $taskWindow)
  minimized = [LibraryReleaseWindow]::IsIconic($taskWindow)
  maximized = ($taskPlacement.ShowCommand -eq 3)
  visible = [LibraryReleaseWindow]::IsWindowVisible($taskWindow)
} | ConvertTo-Json -Compress
