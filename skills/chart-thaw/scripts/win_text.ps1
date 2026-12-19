# Read only the in-memory contact sheets supplied by win_labels.py.
# Requires Windows PowerShell 5.1, Windows.Media.Ocr and an installed language.
param([string] $Language = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$engineType = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$recognizers = @($engineType::AvailableRecognizerLanguages)
if (-not $Language) {
    [pscustomobject]@{ languages = @($recognizers | ForEach-Object { $_.LanguageTag }) } | ConvertTo-Json -Compress
    exit 0
}
$choice = $recognizers | Where-Object { $_.LanguageTag -eq $Language } | Select-Object -First 1
if ($null -eq $choice) { throw 'The requested OCR language is not installed.' }
$engine = $engineType::TryCreateFromLanguage($choice)
if ($null -eq $engine) { throw 'The OCR engine is unavailable.' }
$resultType = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
$imageType = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$pixelType = [Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetGenericArguments().Count -eq 1 -and
    $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$awaitResult = $asTask.MakeGenericMethod($resultType)
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
$sheets = foreach ($sheet in $data.sheets) {
    $w = [int]$sheet.width
    $h = [int]$sheet.height
    if ($w -lt 1 -or $h -lt 1 -or [Math]::Max($w,$h) -gt $engineType::MaxImageDimension) { throw 'Use smaller crops.' }
    $pixels = [Convert]::FromBase64String($sheet.pixels)
    if ($pixels.Length -ne $w * $h) { throw 'Invalid grayscale image.' }
    $buffer = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($pixels)
    $bitmap = $imageType::CreateCopyFromBuffer($buffer,$pixelType::Gray8,$w,$h)
    try {
        $task = $awaitResult.Invoke($null,@($engine.RecognizeAsync($bitmap)))
        $result = $task.GetAwaiter().GetResult()
        $lines = foreach ($line in $result.Lines) {
            $words = foreach ($word in $line.Words) {
                $box = $word.BoundingRect
                [pscustomobject]@{ text = $word.Text; l = $box.X; t = $box.Y; w = $box.Width; h = $box.Height }
            }
            [pscustomobject]@{ words = @($words) }
        }
        [pscustomobject]@{ lines = @($lines) }
    }
    finally {
        $bitmap.Dispose()
    }
}
[pscustomobject]@{ language = $choice.LanguageTag; sheets = @($sheets) } | ConvertTo-Json -Depth 8 -Compress
