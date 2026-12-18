# Consultations + Ordonnances + PDF test script (PowerShell 5.1).
# Prereqs: MySQL running, DB seeded (npm run seed), backend running (npm start).
# Creates confirmed RDVs via the API (secretaire), then consultations/ordonnances.
# Saves a sample PDF to backend/tmp/sample-ordonnance.pdf.
# Restart backend before re-running if the login limiter (10/15min/IP) hits.
# For identical results: npm run db:init ; npm run seed ; npm start ; run this script.

$Api = if ($env:TEST_API_URL) { $env:TEST_API_URL } else { "http://localhost:3000/api" }
$MySql = "C:\xampp_FN\mysql\bin\mysql.exe"
$Suffix = Get-Random -Minimum 100000 -Maximum 999999
$script:Pass = 0; $script:Fail = 0

function Call-Api($Method, $Path, $Body = $null, $Token = $null) {
    $params = @{ Method = $Method; Uri = "$Api$Path"; ContentType = "application/json" }
    if ($null -ne $Body) { $params.Body = ($Body | ConvertTo-Json -Depth 6) }
    if ($Token) { $params.Headers = @{ Authorization = "Bearer $Token" } }
    try {
        $res = Invoke-RestMethod @params
        return @{ Status = 200; Body = $res }
    } catch {
        $status = 0
        try { $status = [int]$_.Exception.Response.StatusCode } catch {}
        $txt = $_.ErrorDetails.Message
        if (-not $txt) {
            try {
                $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                $txt = $reader.ReadToEnd()
            } catch { $txt = $_.Exception.Message }
        }
        $parsed = $null
        try { $parsed = $txt | ConvertFrom-Json } catch {}
        return @{ Status = $status; Body = $parsed; Raw = $txt }
    }
}

function Check($Name, $Condition, $Detail = "") {
    if ($Condition) { $script:Pass++; Write-Host "[PASS] $Name $Detail" }
    else { $script:Fail++; Write-Host "[FAIL] $Name $Detail" }
}

function Login($Email, $Password = "Test1234!") {
    return Call-Api POST "/auth/login" @{ email = $Email; password = $Password }
}

function Slot($Date, $Time) {
    $ds = if ($Date -is [string]) { $Date } else { $Date.ToString('yyyy-MM-dd') }
    return '{0}T{1}:00' -f $ds, $Time
}

function Book($PatientId, $MedecinId, $DateDebut) {
    return Call-Api POST "/rendez-vous" @{ patient_id=$PatientId; medecin_id=$MedecinId; date_debut=$DateDebut; motif="Test consultations" } $secretaireToken
}

$Mon = (Get-Date).Date.AddDays(7)
while ($Mon.DayOfWeek -ne [DayOfWeek]::Monday) { $Mon = $Mon.AddDays(1) }
$MonStr = $Mon.ToString('yyyy-MM-dd'); $TueStr = $Mon.AddDays(1).ToString('yyyy-MM-dd'); $WedStr = $Mon.AddDays(2).ToString('yyyy-MM-dd')
Write-Host "Semaine de test: lun=$MonStr mar=$TueStr mer=$WedStr"

Write-Host "`n=== SETUP TOKENS ==="
$adminToken = (Login "admin@clinique.ma").Body.data.token
$secretaireToken = (Login "secretaire@clinique.ma").Body.data.token
$alamiToken = (Login "dr.alami@clinique.ma").Body.data.token
$benaniToken = (Login "dr.benani@clinique.ma").Body.data.token
$patient1Token = (Login "patient1@test.ma").Body.data.token
$patient2Token = (Login "patient2@test.ma").Body.data.token
Check "tokens admin/secretaire/2 medecins/2 patients" ($adminToken -and $secretaireToken -and $alamiToken -and $benaniToken -and $patient1Token -and $patient2Token) ""

Write-Host "`n=== SETUP RDV confirmes (via secretaire) ==="
$rdvA = (Book 1 1 (Slot $MonStr "09:00")).Body.data.rendez_vous.id   # alami / patient1 (consultation principale)
$rdvB = (Book 2 1 (Slot $MonStr "10:00")).Body.data.rendez_vous.id   # alami / patient2
$rdvC = (Book 1 2 (Slot $MonStr "11:00")).Body.data.rendez_vous.id   # benani / patient1
$rdvD = (Book 1 1 (Slot $TueStr "09:00")).Body.data.rendez_vous.id   # alami / patient1 (concurrence ordonnances)
$rdvE = (Book 2 1 (Slot $TueStr "10:00")).Body.data.rendez_vous.id   # alami / patient2
$rdvF = (Book 1 1 (Slot $WedStr "09:00")).Body.data.rendez_vous.id   # alami / patient1
$rdvG = (Book 2 1 (Slot $WedStr "10:00")).Body.data.rendez_vous.id   # alami / patient2
$rdvH = (Book 1 1 (Slot $WedStr "11:00")).Body.data.rendez_vous.id   # alami / patient1
Check "8 RDV confirmes crees" ($rdvA -and $rdvB -and $rdvC -and $rdvD -and $rdvE -and $rdvF -and $rdvG -and $rdvH) "A=$rdvA B=$rdvB C=$rdvC"

Write-Host "`n=== CREATION CONSULTATION ==="
$validBody = @{
    rendez_vous_id=$rdvA; symptomes="Douleur thoracique legere"; diagnostic="Diagnostic initial"
    traitement="Repos"; tension="120/80"; poids_kg=70.5; taille_cm=175; temperature=37.2; notes="Notes test"
}
$r = Call-Api POST "/consultations" $validBody $benaniToken
Check "autre medecin (benani) POST -> 403" ($r.Status -eq 403) "got $($r.Status) $($r.Body.message)"
$r = Call-Api POST "/consultations" $validBody $secretaireToken
Check "secretaire POST -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api POST "/consultations" $validBody $patient1Token
Check "patient POST -> 403" ($r.Status -eq 403) "got $($r.Status)"

$badRanges = @(
    @{ label="poids 600"; field="poids_kg"; value=600 },
    @{ label="taille 10"; field="taille_cm"; value=10 },
    @{ label="temperature 50"; field="temperature"; value=50 },
    @{ label="tension abc"; field="tension"; value="abc" },
    @{ label="tension 120-80"; field="tension"; value="120-80" }
)
foreach ($case in $badRanges) {
    $b = @{}; $validBody.Keys | ForEach-Object { $b[$_] = $validBody[$_] }
    $b[$case.field] = $case.value
    $r = Call-Api POST "/consultations" $b $alamiToken
    Check "range invalide $($case.label) -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
}

$r = Call-Api POST "/consultations" $validBody $alamiToken
$consultA = $r.Body.data.consultation.id
Check "alami POST consultation -> 201" ($r.Status -eq 200 -and $consultA) "id=$consultA"
Check "patient_id/medecin_id depuis le RDV (jamais du body)" ($r.Body.data.consultation.patient_id -eq 1 -and $r.Body.data.consultation.medecin_id -eq 1) "patient=$($r.Body.data.consultation.patient_id) medecin=$($r.Body.data.consultation.medecin_id)"
Check "champs cliniques stockes" ($r.Body.data.consultation.diagnostic -eq "Diagnostic initial" -and $r.Body.data.consultation.tension -eq "120/80" -and $r.Body.data.consultation.temperature -eq 37.2) ""

$r = Call-Api GET "/rendez-vous/$rdvA" $null $alamiToken
Check "rendez-vous passe a 'termine'" ($r.Body.data.rendez_vous.statut -eq "termine") "statut=$($r.Body.data.rendez_vous.statut)"

$r = Call-Api POST "/consultations" $validBody $alamiToken
Check "seconde consultation meme RDV -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

$r = Call-Api POST "/consultations" @{ rendez_vous_id=999999; diagnostic="x" } $alamiToken
Check "RDV inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"

Write-Host "`n=== CONSULTATION DETAIL / LISTE / UPDATE ==="
$r = Call-Api GET "/consultations/$consultA" $null $benaniToken; Check "benani GET -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/consultations/$consultA" $null $secretaireToken; Check "secretaire GET -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/consultations/$consultA" $null $patient2Token; Check "patient2 GET consultation patient1 -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/consultations/$consultA" $null $patient1Token
Check "patient1 GET sa consultation -> 200, ordonnance null" ($r.Status -eq 200 -and $null -eq $r.Body.data.consultation.ordonnance) "got $($r.Status)"
$r = Call-Api GET "/consultations/$consultA" $null $adminToken; Check "admin GET -> 200" ($r.Status -eq 200) "got $($r.Status)"
$r = Call-Api GET "/consultations/999999" $null $adminToken; Check "inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Call-Api GET "/consultations/$consultA"; Check "sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"

$r = Call-Api GET "/consultations" $null $secretaireToken; Check "secretaire liste -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/consultations" $null $alamiToken
$otherMed = @($r.Body.data.consultations | Where-Object { $_.medecin_id -ne 1 })
Check "alami liste: uniquement les siennes" ($otherMed.Count -eq 0) "total=$($r.Body.data.total)"
$r = Call-Api GET "/consultations" $null $patient2Token
$otherPat = @($r.Body.data.consultations | Where-Object { $_.patient_id -ne 2 })
Check "patient2 liste: uniquement les siennes" ($otherPat.Count -eq 0) "total=$($r.Body.data.total)"
$r = Call-Api GET "/consultations?patient_id=1" $null $adminToken
Check "admin liste filtre patient_id=1" ($r.Body.data.total -ge 1 -and $r.Body.data.consultations[0].patient_id -eq 1) "total=$($r.Body.data.total)"

$r = Call-Api PUT "/consultations/$consultA" @{ diagnostic="Diagnostic corrige"; notes="Notes corrigees" } $alamiToken
Check "alami PUT (dans 24h) -> 200" ($r.Body.data.consultation.diagnostic -eq "Diagnostic corrige") "got $($r.Status)"
$r = Call-Api PUT "/consultations/$consultA" @{ diagnostic="Hack benani" } $benaniToken
Check "benani PUT -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api PUT "/consultations/$consultA" @{ diagnostic="Hack patient" } $patient1Token
Check "patient PUT -> 403" ($r.Status -eq 403) "got $($r.Status)"

Write-Host "`n=== ORDONNANCE creation ==="
$ordBody = @{
    remarques = "Revoir dans 7 jours"
    lignes = @(
        @{ medicament="Paracetamol 500mg"; dosage="1 comprime"; frequence="2 fois par jour"; duree="5 jours"; instructions="Apres les repas" },
        @{ medicament="Omeprazole 20mg"; dosage="1 gelule"; frequence="1 fois par jour"; duree="7 jours" }
    )
}
$r = Call-Api POST "/consultations/$consultA/ordonnance" $ordBody $benaniToken
Check "benani POST ordonnance (autre medecin) -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api POST "/consultations/$consultA/ordonnance" $ordBody $secretaireToken
Check "secretaire POST ordonnance -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api POST "/consultations/$consultA/ordonnance" @{ lignes=@() } $alamiToken
Check "0 ligne -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$lines21 = @(); 1..21 | ForEach-Object { $lines21 += @{ medicament="Med$_" } }
$r = Call-Api POST "/consultations/$consultA/ordonnance" @{ lignes=$lines21 } $alamiToken
Check "21 lignes -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api POST "/consultations/$consultA/ordonnance" $ordBody $alamiToken
$ordA = $r.Body.data.ordonnance.id
$ordNumero = $r.Body.data.ordonnance.numero
Check "alami POST ordonnance -> 201" ($r.Status -eq 200 -and $ordA) "id=$ordA numero=$ordNumero"
Check "numero format ORD-AAAA-NNNNNN" ($ordNumero -match '^ORD-\d{4}-\d{6}$') $ordNumero
Check "lignes creees (2)" ($r.Body.data.ordonnance.lignes.Count -eq 2 -and $r.Body.data.ordonnance.lignes[0].medicament -match "Paracetamol") ""

$r = Call-Api POST "/consultations/$consultA/ordonnance" $ordBody $alamiToken
Check "seconde ordonnance meme consultation -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

$r = Call-Api GET "/consultations/$consultA" $null $alamiToken
Check "consultation inclut ordonnance + lignes" ($r.Body.data.consultation.ordonnance.numero -eq $ordNumero -and $r.Body.data.consultation.ordonnance.lignes.Count -eq 2) ""
Check "has_ordonnance=true" ($r.Body.data.consultation.has_ordonnance -eq $true) ""

Write-Host "`n=== ORDONNANCE detail / update / liste ==="
$r = Call-Api GET "/ordonnances/$ordA" $null $benaniToken; Check "benani GET -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/ordonnances/$ordA" $null $patient2Token; Check "patient2 GET ordonnance patient1 -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/ordonnances/$ordA" $null $secretaireToken; Check "secretaire GET -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/ordonnances/$ordA" $null $patient1Token
Check "patient1 GET son ordonnance -> 200 + medecin info" ($r.Body.data.ordonnance.medecin.nom -eq "Alami" -and $r.Body.data.ordonnance.medecin.specialite -eq "Cardiologie" -and $r.Body.data.ordonnance.medecin.numero_ordre -eq "MA-CARD-001") "medecin=$($r.Body.data.ordonnance.medecin.prenom) $($r.Body.data.ordonnance.medecin.nom)"
Check "patient info presente (CIN)" ($r.Body.data.ordonnance.patient.cin -eq "AB123456") "cin=$($r.Body.data.ordonnance.patient.cin)"
$r = Call-Api GET "/ordonnances/$ordA" $null $adminToken; Check "admin GET -> 200" ($r.Status -eq 200) "got $($r.Status)"

$r = Call-Api PUT "/ordonnances/$ordA" @{ remarques="Remarques corrigees"; lignes=@(@{ medicament="Ibuprofene 400mg"; dosage="1 comprime"; frequence="3 fois par jour"; duree="3 jours" }) } $benaniToken
Check "benani PUT ordonnance -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api PUT "/ordonnances/$ordA" @{ remarques="Remarques corrigees"; lignes=@(@{ medicament="Ibuprofene 400mg"; dosage="1 comprime"; frequence="3 fois par jour"; duree="3 jours" }) } $alamiToken
Check "alami PUT remplace lignes (1) + remarques" ($r.Body.data.ordonnance.lignes.Count -eq 1 -and $r.Body.data.ordonnance.lignes[0].medicament -match "Ibuprofene" -and $r.Body.data.ordonnance.remarques -eq "Remarques corrigees") "lignes=$($r.Body.data.ordonnance.lignes.Count)"

$r = Call-Api GET "/ordonnances" $null $secretaireToken; Check "secretaire liste ordonnances -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/ordonnances?patient_id=1" $null $patient2Token
$otherOrd = @($r.Body.data.ordonnances | Where-Object { $_.patient.id -ne 2 })
Check "patient2 liste ordonnances: uniquement les siennes" ($otherOrd.Count -eq 0) "total=$($r.Body.data.total)"
$r = Call-Api GET "/ordonnances?patient_id=1" $null $adminToken
Check "admin liste patient_id=1 contient A" (@($r.Body.data.ordonnances | Where-Object { $_.numero -eq $ordNumero }).Count -eq 1) "total=$($r.Body.data.total)"

Write-Host "`n=== DELAI 24H (backdate SQL) ==="
& $MySql -h localhost -P 3306 -u root -e "USE clinique_db; UPDATE consultations SET created_at = DATE_SUB(NOW(), INTERVAL 2 DAY) WHERE id = $consultA; UPDATE ordonnances SET created_at = DATE_SUB(NOW(), INTERVAL 2 DAY) WHERE id = $ordA;"
$r = Call-Api PUT "/consultations/$consultA" @{ diagnostic="Trop tard" } $alamiToken
Check "PUT consultation apres 24h -> 403" ($r.Status -eq 403) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PUT "/ordonnances/$ordA" @{ remarques="Trop tard"; lignes=@(@{ medicament="X" }) } $alamiToken
Check "PUT ordonnance apres 24h -> 403" ($r.Status -eq 403) "got $($r.Status) $($r.Body.message)"

Write-Host "`n=== CONCURRENCY ORDONNANCES (5 consultations differentes, numeros uniques) ==="
$concConsultIds = @()
foreach ($rdvId in @($rdvD, $rdvE, $rdvF, $rdvG, $rdvH)) {
    $res = Call-Api POST "/consultations" @{ rendez_vous_id=$rdvId; diagnostic="Diagnostic concurrence"; symptomes="Symptomes concurrence" } $alamiToken
    $concConsultIds += $res.Body.data.consultation.id
}
Check "5 consultations creees pour concurrence" (@($concConsultIds | Where-Object { $_ }).Count -eq 5) "ids=$($concConsultIds -join ',')"

$jobs = @()
foreach ($cid in $concConsultIds) {
    $jobs += Start-Job -ScriptBlock {
        param($Token, $ConsultationId)
        try {
            $body = @{ remarques="Concurrence"; lignes=@(@{ medicament="Medicament concurrence"; dosage="1"; frequence="1 fois"; duree="1 jour" }) } | ConvertTo-Json -Depth 5
            $base = if ($env:TEST_API_URL) { $env:TEST_API_URL } else { "http://localhost:3000/api" }
            $r = Invoke-RestMethod -Method Post -Uri "$base/consultations/$ConsultationId/ordonnance" -ContentType "application/json" -Headers @{ Authorization = "Bearer $Token" } -Body $body
            return "OK $($r.data.ordonnance.numero)"
        } catch {
            $s = 0; try { $s = [int]$_.Exception.Response.StatusCode } catch {}
            return "ERR $s"
        }
    } -ArgumentList $alamiToken, $cid
}
$results = @($jobs | Wait-Job | Receive-Job)
$jobs | Remove-Job -Force
$okNumeros = @($results | Where-Object { $_ -match '^OK ' } | ForEach-Object { ($_ -split ' ')[1] })
Write-Host "resultats jobs: $($results -join ', ')"
Check "concurrence: 5 creations OK" ($okNumeros.Count -eq 5) "ok=$($okNumeros.Count)"
Check "concurrence: numeros tous uniques (5 distincts)" (@($okNumeros | Select-Object -Unique).Count -eq 5) "distincts=$(@($okNumeros | Select-Object -Unique).Count)"
$fmtOk = $true; foreach ($n in $okNumeros) { if ($n -notmatch '^ORD-\d{4}-\d{6}$') { $fmtOk = $false } }
Check "concurrence: format ORD-AAAA-NNNNNN" ($fmtOk) ($okNumeros -join ', ')

Write-Host "`n=== PDF ==="
function Get-Pdf($Id, $Token) {
    try {
        $resp = Invoke-WebRequest -Uri "$Api/ordonnances/$Id/pdf" -Headers @{ Authorization = "Bearer $Token" } -UseBasicParsing
        return @{ Status = 200; Resp = $resp }
    } catch {
        $s = 0; try { $s = [int]$_.Exception.Response.StatusCode } catch {}
        return @{ Status = $s; Resp = $null }
    }
}
$r = Get-Pdf $ordA $patient2Token
Check "patient2 PDF ordonnance patient1 -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Get-Pdf $ordA $secretaireToken
Check "secretaire PDF -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Get-Pdf $ordA $benaniToken
Check "benani PDF -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Get-Pdf $ordA $alamiToken
$bytes = $r.Resp.Content
$header = [System.Text.Encoding]::ASCII.GetString($bytes[0..3])
$contentType = $r.Resp.Headers["Content-Type"]
$disposition = $r.Resp.Headers["Content-Disposition"]
Check "PDF medecin concerne -> 200" ($r.Status -eq 200) "got $($r.Status)"
Check "PDF commence par %PDF" ($header -eq "%PDF") "header=$header"
Check "PDF Content-Type application/pdf" ($contentType -match "application/pdf") $contentType
Check "PDF Content-Disposition inline filename=$ordNumero.pdf" ($disposition -match "inline" -and $disposition -match [regex]::Escape("$ordNumero.pdf")) $disposition
Check "PDF taille sane (2KB..1MB)" ($bytes.Length -gt 2048 -and $bytes.Length -lt 1048576) "bytes=$($bytes.Length)"

$tmpDir = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\tmp"))
New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
$samplePath = Join-Path $tmpDir "sample-ordonnance.pdf"
[System.IO.File]::WriteAllBytes($samplePath, $bytes)
Check "sample PDF sauvegarde" (Test-Path $samplePath) $samplePath

Write-Host "`n=== INTEGRATION patients/:id + /me/dossier ==="
$r = Call-Api GET "/patients/1" $null $alamiToken
$hist = @($r.Body.data.consultations | Where-Object { $_.id -eq $consultA })[0]
Check "historique patient: has_ordonnance=true pour consultation A" ($hist.has_ordonnance -eq $true) "has_ordonnance=$($hist.has_ordonnance)"
$r = Call-Api GET "/me/dossier" $null $patient1Token
Check "dossier: ordonnance A presente" (@($r.Body.data.ordonnances | Where-Object { $_.numero -eq $ordNumero }).Count -eq 1) "count=$($r.Body.data.ordonnances.Count)"
$hist2 = @($r.Body.data.consultations | Where-Object { $_.id -eq $consultA })[0]
Check "dossier: consultation has_ordonnance=true" ($hist2.has_ordonnance -eq $true) ""

Write-Host "`n=== ADMIN LISTE ENRICHIE (consultations) ==="
$r = Call-Api GET "/consultations?page=1&limit=5&ordre=desc" $null $adminToken
$c0 = $r.Body.data.consultations[0]
$hasPaymentFields = ($null -ne $c0.tarif -and $null -ne $c0.total_paye -and $null -ne $c0.reste_a_payer -and $null -ne $c0.statut_paiement -and $c0.PSObject.Properties['ordonnance_id'] -and $c0.PSObject.Properties['ordonnance_numero'])
Check "admin liste: champs paiement/ordonnance presents" $hasPaymentFields "keys=$(($c0.PSObject.Properties.Name) -join ',')"
$mathOk = ([double]$c0.reste_a_payer -eq ([double]$c0.tarif - [double]$c0.total_paye))
Check "admin liste: reste = tarif - total_paye" $mathOk "tarif=$($c0.tarif) paye=$($c0.total_paye) reste=$($c0.reste_a_payer)"
$validStatut = @('paye','partiel','impaye') -contains $c0.statut_paiement
Check "admin liste: statut_paiement valide" $validStatut "statut=$($c0.statut_paiement)"

# SQL direct match (source of truth) for the first returned consultation.
$sql = "SELECT m.tarif_consultation AS tarif, COALESCE((SELECT SUM(p.montant) FROM paiements p WHERE p.consultation_id=c.id AND p.statut IN ('paye','partiel')),0) AS total_paye, (SELECT o.numero FROM ordonnances o WHERE o.consultation_id=c.id ORDER BY o.id ASC LIMIT 1) AS ordonnance_numero FROM consultations c INNER JOIN medecins m ON m.id=c.medecin_id WHERE c.id=$($c0.id);"
$sqlOut = & $MySql -h localhost -P 3306 -u root -N -e "USE clinique_db; $sql"
$sqlParts = "$sqlOut".Trim() -split "`t"
if ($sqlParts.Count -ge 2) {
    $dbTarif = [double]$sqlParts[0]; $dbPaye = [double]$sqlParts[1]; $dbReste = [math]::Round($dbTarif - $dbPaye, 2)
    $dbNumero = if ($sqlParts.Count -ge 3 -and $sqlParts[2] -ne 'NULL') { $sqlParts[2] } else { $null }
    Check "admin liste: tarif/total_paye/reste match SQL" (([double]$c0.tarif -eq $dbTarif) -and ([double]$c0.total_paye -eq $dbPaye) -and ([double]$c0.reste_a_payer -eq $dbReste)) "api=$($c0.tarif)/$($c0.total_paye)/$($c0.reste_a_payer) db=$dbTarif/$dbPaye/$dbReste"
    $numeroMatch = (($null -eq $dbNumero -and $null -eq $c0.ordonnance_numero) -or ($dbNumero -eq $c0.ordonnance_numero))
    Check "admin liste: ordonnance_numero match SQL" $numeroMatch "api=$($c0.ordonnance_numero) db=$dbNumero"
} else {
    Check "admin liste: SQL match (requete)" $false "sqlOut=$sqlOut"
}

$r = Call-Api GET "/consultations?page=1&limit=5" $null $alamiToken
$m0 = $r.Body.data.consultations[0]
$medecinLeaks = ($null -ne $m0.tarif -or $null -ne $m0.total_paye -or $null -ne $m0.reste_a_payer -or $null -ne $m0.statut_paiement -or $m0.PSObject.Properties['ordonnance_numero'])
Check "medecin liste: aucun champ paiement expose" (-not $medecinLeaks) "tarif=$($m0.tarif) statut=$($m0.statut_paiement)"

$r = Call-Api GET "/consultations?page=1&limit=5" $null $patient1Token
$p0 = $r.Body.data.consultations[0]
$patientLeaks = ($null -ne $p0.tarif -or $null -ne $p0.total_paye -or $null -ne $p0.reste_a_payer -or $null -ne $p0.statut_paiement -or $p0.PSObject.Properties['ordonnance_numero'])
Check "patient liste: aucun champ paiement expose" (-not $patientLeaks) "tarif=$($p0.tarif) statut=$($p0.statut_paiement)"

# Filters (admin)
$r = Call-Api GET "/consultations?statut_paiement=impaye&limit=20" $null $adminToken
$allImpaye = @($r.Body.data.consultations | Where-Object { $_.statut_paiement -ne 'impaye' }).Count -eq 0
Check "filtre statut_paiement=impaye" ($r.Status -eq 200 -and $allImpaye) "total=$($r.Body.data.total) hors=$(@($r.Body.data.consultations | Where-Object { $_.statut_paiement -ne 'impaye' }).Count)"

$r = Call-Api GET "/consultations?avec_ordonnance=oui&limit=20" $null $adminToken
$allWith = @($r.Body.data.consultations | Where-Object { -not $_.has_ordonnance }).Count -eq 0
Check "filtre avec_ordonnance=oui" ($r.Status -eq 200 -and $allWith -and $r.Body.data.total -ge 1) "total=$($r.Body.data.total)"
$r = Call-Api GET "/consultations?avec_ordonnance=non&limit=20" $null $adminToken
$allWithout = @($r.Body.data.consultations | Where-Object { $_.has_ordonnance }).Count -eq 0
Check "filtre avec_ordonnance=non" ($r.Status -eq 200 -and $allWithout) "total=$($r.Body.data.total)"

$r = Call-Api GET "/consultations?ordre=asc&limit=5" $null $adminToken
$dates = @($r.Body.data.consultations | ForEach-Object { [string]$_.date_consultation })
$sorted = @($dates | Sort-Object)
$ascOk = ($dates.Count -le 1) -or (($dates -join '|') -eq ($sorted -join '|'))
Check "ordre=asc respecte le tri date" $ascOk "first=$($dates[0]) last=$($dates[$dates.Count-1])"

# specialite filter: pick specialite_id from medecins endpoint then filter.
$meds = (Call-Api GET "/medecins" $null $adminToken).Body.data.medecins
$cardio = @($meds | Where-Object { $_.specialite -eq 'Cardiologie' })[0]
if ($cardio -and $cardio.specialite_id) {
    $r = Call-Api GET "/consultations?specialite_id=$($cardio.specialite_id)&limit=20" $null $adminToken
    $allCardio = @($r.Body.data.consultations | Where-Object { $_.specialite -ne 'Cardiologie' }).Count -eq 0
    Check "filtre specialite_id (Cardiologie)" ($r.Status -eq 200 -and $allCardio -and $r.Body.data.total -ge 1) "total=$($r.Body.data.total)"
} else {
    Check "filtre specialite_id (Cardiologie)" $false "medecin cardio introuvable"
}

# secretaire still refused (defense in depth)
$r = Call-Api GET "/consultations?statut_paiement=impaye" $null $secretaireToken
Check "secretaire liste avec filtres admin -> 403" ($r.Status -eq 403) "got $($r.Status)"

Write-Host "`n=== SUMMARY: PASS=$script:Pass FAIL=$script:Fail (suffix=$Suffix) ==="
