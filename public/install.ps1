# Installs Bridge on a Windows computer and connects it.
# Usage: $env:BRIDGE_CODE='CODE'; irm https://bridgeai-app.vercel.app/install.ps1 | iex

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

  $code = $env:BRIDGE_CODE
  $base = 'https://tmlntucjubmafblcdats.supabase.co/storage/v1/object/public/downloads'
  $dir = Join-Path $env:USERPROFILE '.bridge\bin'
  $zip = Join-Path $env:TEMP 'bridge-windows-x64.zip'
  $exe = Join-Path $dir 'bridge.exe'

  Write-Host 'Installing Bridge...'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Invoke-WebRequest -Uri "$base/bridge-windows-x64.zip" -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $dir -Force
  Remove-Item $zip -Force -ErrorAction SilentlyContinue
  Write-Host "Bridge is installed at $exe"

  if ($code) {
    Write-Host 'Connecting...'
    & $exe join $code
  } else {
    Write-Host "To connect this computer, run: & '$exe' join CODE"
    Write-Host "To start Bridge again later, run: & '$exe'"
  }
}
