# Presses real keys and moves the real mouse, for test.js.
param([string]$do, [int]$x1, [int]$y1, [int]$x2, [int]$y2)
Add-Type -Namespace T -Name U -MemberDefinition @'
[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
'@
[void][T.U]::SetProcessDPIAware()
$z = [UIntPtr]::Zero
switch ($do) {
  'prtsc' { [T.U]::keybd_event(0x2C, 0, 0, $z); [T.U]::keybd_event(0x2C, 0, 2, $z) }
  'altv' { [T.U]::keybd_event(0x12, 0, 0, $z); [T.U]::keybd_event(0x56, 0, 0, $z); [T.U]::keybd_event(0x56, 0, 2, $z); [T.U]::keybd_event(0x12, 0, 2, $z) }
  'chooser' {
    # Lists what the screen chooser offers, or clicks the item named in ITEM.
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $A = [Windows.Automation.AutomationElement]
    $all = [Windows.Automation.Condition]::TrueCondition
    foreach ($w in $A::RootElement.FindAll('Children', $all)) {
      try { $p = (Get-Process -Id $w.Current.ProcessId).ProcessName } catch { continue }
      if ($p -notmatch 'webview2|DriveShot') { continue }
      Write-Output "CHOOSER window $p '$($w.Current.Name)' $($w.Current.BoundingRectangle)"
      foreach ($e in $w.FindAll('Descendants', $all)) {
        $c = $e.Current; $r = $c.BoundingRectangle
        if (-not $c.Name -or $r.Width -lt 1) { continue }
        $t = $null
        $state = if ($e.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern, [ref]$t)) { $t.Current.ToggleState } else { '' }
        if (-not $env:ITEM) { Write-Output "CHOOSER   $($c.ControlType.ProgrammaticName) '$($c.Name)' $state on:$($c.IsEnabled) $([int]$r.X),$([int]$r.Y) $([int]$r.Width)x$([int]$r.Height)" }
        elseif ($c.Name -match $env:ITEM -and $c.ControlType.ProgrammaticName -match $env:KIND) {
          Write-Output "clicked '$($c.Name)' $state"
          [void][T.U]::SetCursorPos($r.X + $r.Width / 2, $r.Y + $r.Height / 2); Start-Sleep -m 200
          [T.U]::mouse_event(2, 0, 0, 0, $z); Start-Sleep -m 60; [T.U]::mouse_event(4, 0, 0, 0, $z)
          exit 0
        }
      }
    }
    if ($env:ITEM) { exit 1 }
  }
  'escape' { [T.U]::keybd_event(0x1B, 0, 0, $z); [T.U]::keybd_event(0x1B, 0, 2, $z) }
  'drag' {
    [void][T.U]::SetCursorPos($x1, $y1); Start-Sleep -m 200; [T.U]::mouse_event(2, 0, 0, 0, $z); Start-Sleep -m 100
    for ($i = 1; $i -le 5; $i++) { [void][T.U]::SetCursorPos($x1 + ($x2 - $x1) * $i / 5, $y1 + ($y2 - $y1) * $i / 5); Start-Sleep -m 60 }
    [T.U]::mouse_event(4, 0, 0, 0, $z)
  }
  'press' {
    # Finds a button of the control bar by its name and clicks it with the mouse.
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $A = [Windows.Automation.AutomationElement]
    $named = { param($n) New-Object Windows.Automation.PropertyCondition($A::NameProperty, $n) }
    $bar = $A::RootElement.FindFirst('Children', (& $named 'DriveShot recording'))
    if (-not $bar) { Write-Output 'no bar'; exit 1 }
    $r = $bar.Current.BoundingRectangle
    Write-Output "bar $($r.Width) x $($r.Height): $(($bar.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name }) -join ', ')"
    $button = $bar.FindFirst('Descendants', (& $named $env:BUTTON))
    if (-not $button) { Write-Output 'no button'; exit 1 }
    $r = $button.Current.BoundingRectangle
    [void][T.U]::SetCursorPos($r.X + $r.Width / 2, $r.Y + $r.Height / 2); Start-Sleep -m 200
    [T.U]::mouse_event(2, 0, 0, 0, $z); Start-Sleep -m 60; [T.U]::mouse_event(4, 0, 0, 0, $z)
  }
  'programs' {
    Get-CimInstance Win32_Process -Filter "Name like 'DriveShot%' or Name like 'msedgewebview2%'" | ForEach-Object { "$($_.Name) $($_.CommandLine)" } | Where-Object { $_ -notmatch '--type=' }
    Get-Process | Where-Object MainWindowTitle | ForEach-Object { "window: $($_.ProcessName) - $($_.MainWindowTitle)" }
  }
  'shot' {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $b = [Windows.Forms.SystemInformation]::VirtualScreen
    $m = New-Object Drawing.Bitmap $b.Width, $b.Height
    [Drawing.Graphics]::FromImage($m).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
    $m.Save($env:SHOT)
    # A small copy goes into the log, where it can be looked at without a download.
    $s = New-Object Drawing.Bitmap $m, ([int]($b.Width * 0.75)), ([int]($b.Height * 0.75))
    $f = New-Object IO.MemoryStream
    $s.Save($f, [Drawing.Imaging.ImageFormat]::Jpeg)
    Write-Output ([Convert]::ToBase64String($f.ToArray()))
  }
}
