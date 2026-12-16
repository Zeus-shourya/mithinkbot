# Creates genuine Office sample files for dev/backtest.html (needs Microsoft Office).
#   powershell -ExecutionPolicy Bypass -File dev\make-samples.ps1
$out = Join-Path $PSScriptRoot 'samples'
New-Item -ItemType Directory -Force $out | Out-Null
$out = (Resolve-Path $out).Path
Add-Type -AssemblyName System.Drawing

# a photo-like picture, big enough for the compressors to have something to do
$img = "$out\photo.png"
$bmp = New-Object System.Drawing.Bitmap(1400, 900); $rnd = New-Object Random 7
$g = [System.Drawing.Graphics]::FromImage($bmp)
$br = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Rectangle(0, 0, 1400, 900)), [System.Drawing.Color]::FromArgb(157, 172, 255), [System.Drawing.Color]::FromArgb(217, 3, 104), 35)
$g.FillRectangle($br, 0, 0, 1400, 900)
for ($i = 0; $i -lt 9000; $i++) { $b = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(70, $rnd.Next(255), $rnd.Next(255), $rnd.Next(255))); $g.FillRectangle($b, $rnd.Next(1400), $rnd.Next(900), 9, 9) }
$g.DrawString('Sample photo', (New-Object System.Drawing.Font('Arial', 60, [System.Drawing.FontStyle]::Bold)), [System.Drawing.Brushes]::White, 60, 60)
$bmp.Save($img); $g.Dispose(); $bmp.Dispose()

# ---------------------------------------------------------------- Word
$w = New-Object -ComObject Word.Application; $w.Visible = $false; $w.DisplayAlerts = 0
function New-Doc($name, $title, $chapters, $accent) {
  $h = "<html><head><meta charset='utf-8'><style>body{font-family:Calibri;font-size:11pt}</style></head><body><p class=MsoTitle style='font-size:26pt'>$title</p>"
  foreach ($c in $chapters) {
    $h += "<h1>$c</h1><p>This <b>chapter</b> explains <i style='color:$accent'>$c</i> in plain words, with a figure of 1,250 units. <a href='https://example.com/'>Example link</a></p><ul><li>First point</li><li>Second point</li></ul><ol><li>Step one</li><li>Step two</li></ol>"
    for ($k = 1; $k -le 6; $k++) { $h += "<p>Paragraph $k of $c. The quick brown fox jumps over the lazy dog while the team reviews the quarterly numbers and plans the next step together.</p>" }
  }
  $h += "<h1>Figures</h1><table border=1 cellspacing=0 cellpadding=4><tr><th>Region</th><th>Q1</th><th>Q2</th></tr><tr><td>North</td><td>1250</td><td>1300</td></tr><tr><td>South</td><td>980</td><td>1020</td></tr></table><p></p></body></html>"
  [IO.File]::WriteAllText("$out\$name.htm", $h, [Text.Encoding]::UTF8)
  $d = $w.Documents.Open("$out\$name.htm", $false, $true); Write-Host "opened $name"
  $d.ActiveWindow.View.Type = 3
  $s = $d.InlineShapes.AddPicture($img, $false, $true, $d.Paragraphs($d.Paragraphs.Count).Range); $s.Width = 320; $s.Height = 205
  $d.Sections(1).Headers(1).Range.Text = "$title - header"
  $fn = $d.Footnotes.Add($d.Paragraphs(3).Range); $fn.Range.Text = "Footnote for $title"
  $d.SaveAs2("$out\$name.docx", 16); $d.SaveAs2("$out\$name.pdf", 17); $d.Close($false); Remove-Item "$out\$name.htm"; Write-Host "saved $name"
}
New-Doc 'report-a' 'Annual Report' @('Introduction', 'Results', 'Next Steps') '#A41388'
New-Doc 'report-b' 'Second Report' @('Scope', 'Budget') '#D90368'
$w.Quit()

# ---------------------------------------------------------------- Excel
$x = New-Object -ComObject Excel.Application; $x.Visible = $false; $x.DisplayAlerts = $false
$wb = $x.Workbooks.Add(); while ($wb.Sheets.Count -lt 2) { [void]$wb.Sheets.Add() }
$s = $wb.Sheets(1); $s.Name = 'Sales'
$rows = @(@('Name', 'City', 'Amount', 'Tax', 'Date'), @('Asha Sharma', 'Sonipat', 1200, '=C2*0.18', '2026-01-05'), @('Ravi Kumar', ' Delhi ', 980.5, '=C3*0.18', '2026-01-09'), @('Asha Sharma', 'Sonipat', 1200, '=C4*0.18', '2026-01-05'), @('Meena  Devi', 'Rohtak', 450, '=C5*0.18', '2026-02-11'), @('John Paul', 'Delhi', 700, '=C6*0.18', '2026-02-20'))
for ($r = 0; $r -lt $rows.Count; $r++) { for ($c = 0; $c -lt 5; $c++) { $s.Cells($r + 1, $c + 1).Formula = [string]$rows[$r][$c] } }
$s.Range('E2:E6').NumberFormat = 'dd-mmm-yyyy'
$s.Range('A1:E1').Font.Bold = $true; $s.Range('A1:E1').Interior.Color = 0x881354; $s.Range('A1:E1').Font.Color = 0xFFFFFF
$s.Range('C2:D6').NumberFormat = '#,##0.00'; [void]$s.Columns('A:E').AutoFit()
$s2 = $wb.Sheets(2); $s2.Name = 'Budget'; $s2.Cells(1, 1).Formula = 'Item'; $s2.Cells(1, 2).Formula = 'Cost'; $s2.Cells(2, 1).Formula = 'Rent'; $s2.Cells(2, 2).Formula = '12000'; $s2.Cells(3, 1).Formula = 'Total'; $s2.Cells(3, 2).Formula = '=SUM(B2:B2)'; $s2.Cells(3, 2).Font.Bold = $true
$wb.SaveAs("$out\sales.xlsx", 51)
$s.Cells(3, 3).Formula = '1000'; $s.Cells(7, 1).Formula = 'New Person'; $s.Cells(7, 2).Formula = 'Panipat'; $s.Cells(7, 3).Formula = '300'
$wb.SaveAs("$out\sales-v2.xlsx", 51); $wb.Close($false); $x.Quit()

# ---------------------------------------------------------------- PowerPoint
$pp = New-Object -ComObject PowerPoint.Application
function New-Deck($name, $title, $n, $color) {
  $d = $pp.Presentations.Add(0)
  $d.SlideMaster.Background.Fill.ForeColor.RGB = $color
  $s = $d.Slides.Add(1, 1); $s.Shapes(1).TextFrame.TextRange.Text = $title; $s.Shapes(2).TextFrame.TextRange.Text = 'Made for testing'
  for ($i = 2; $i -le $n; $i++) {
    $s = $d.Slides.Add($i, 2); $s.Shapes(1).TextFrame.TextRange.Text = "$title - topic $i"
    $s.Shapes(2).TextFrame.TextRange.Text = "First point of slide $i`rSecond point`rThird point with 1,250 units"
    $s.NotesPage.Shapes.Placeholders(2).TextFrame.TextRange.Text = "Speaker note $i"
  }
  $s = $d.Slides($n); [void]$s.Shapes.AddPicture($img, 0, -1, 560, 250, 340, 220)
  $o = $s.Shapes.AddShape(5, 60, 400, 200, 70); $o.Fill.ForeColor.RGB = 0x6803D9; $o.TextFrame.TextRange.Text = 'Button'
  $t = $d.Slides(2).Shapes.AddTable(3, 3, 500, 300, 400, 120); for ($r = 1; $r -le 3; $r++) { for ($c = 1; $c -le 3; $c++) { $t.Table.Cell($r, $c).Shape.TextFrame.TextRange.Text = "R$r C$c" } }
  $d.SaveAs("$out\$name.pptx", 24); $d.Export("$out\$name-png", 'PNG', 960, 540); $d.Close()
}
New-Deck 'deck-a' 'Product Launch' 4 0xFFFFFF
New-Deck 'deck-b' 'Team Update' 2 0xFFF0E6
$pp.Quit()
Get-ChildItem $out -Recurse -File | Select-Object Name, Length
