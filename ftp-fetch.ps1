$FTP_HOST = "ftp.targetcomponents.co.uk"
$FTP_USER = "ITE00018"
$FTP_PASS = "t#XJJt_X51rF"
$SAVE_DIR = "\\192.168.1.243\LargeDisk\Target FTP"

$FILES = @(
    "Lenovo_Laptops.csv",
    "GraphicsCards.csv",
    "Monitors.csv",
    "PCsandPrebuilds.csv",
    "EcotankPrinters.csv"
)

function Log($msg) {
    Write-Host "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $msg"
}

function Fetch-All {
    if (-not (Test-Path $SAVE_DIR)) {
        Log "ERROR: $SAVE_DIR not found — check network share is accessible"
        return
    }

    $webclient = New-Object System.Net.WebClient
    $webclient.Credentials = New-Object System.Net.NetworkCredential($FTP_USER, $FTP_PASS)

    foreach ($file in $FILES) {
        $url = "ftp://$FTP_HOST/$file"
        $dest = Join-Path $SAVE_DIR $file
        try {
            $webclient.DownloadFile($url, $dest)
            Log "Saved: $file"
        } catch {
            Log "ERROR downloading $file : $_"
        }
    }

    $webclient.Dispose()
    Log "Done."
}

Log "Starting — fetching every 12 minutes"

while ($true) {
    Fetch-All
    Start-Sleep -Seconds 720
}
