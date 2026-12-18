# Rendez-vous test script (PowerShell 5.1 compatible).
# Prereqs: MySQL running, DB seeded (npm run seed), backend running (npm start).
# Restart the backend before re-running if the login limiter (10/15min/IP) hits.
# Fixture RDVs (past / soon / today's agenda) are inserted directly in SQL.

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

function SqlScalar2($Query) {
    $out = & $MySql -h localhost -P 3306 -u root -N -e "USE clinique_db; $Query"
    $lines = @($out | Where-Object { $_ -match '\S' })
    if ($lines.Count -eq 0) { return $null }
    return [string]$lines[$lines.Count - 1]
}

function Login($Email, $Password = "Test1234!") {
    return Call-Api POST "/auth/login" @{ email = $Email; password = $Password }
}

# Dates: next Monday + Tue..Fri of that week
$Mon = (Get-Date).Date.AddDays(7)
while ($Mon.DayOfWeek -ne [DayOfWeek]::Monday) { $Mon = $Mon.AddDays(1) }
function Slot($Date, $Time) {
    $ds = if ($Date -is [string]) { $Date } else { $Date.ToString('yyyy-MM-dd') }
    return '{0}T{1}:00' -f $ds, $Time
}
$MonStr = $Mon.ToString('yyyy-MM-dd'); $TueStr = $Mon.AddDays(1).ToString('yyyy-MM-dd')
$WedStr = $Mon.AddDays(2).ToString('yyyy-MM-dd'); $ThuStr = $Mon.AddDays(3).ToString('yyyy-MM-dd')
$FriStr = $Mon.AddDays(4).ToString('yyyy-MM-dd')
$YesterdayStr = (Get-Date).AddDays(-1).ToString('yyyy-MM-dd')
$TodayStr = (Get-Date).ToString('yyyy-MM-dd')
Write-Host "Semaine de test: lun=$MonStr mar=$TueStr mer=$WedStr jeu=$ThuStr ven=$FriStr"

Write-Host "`n=== FIXTURES SQL (RDV passe / bientot / agenda aujourdhui) ==="
& $MySql -h localhost -P 3306 -u root -e "
USE clinique_db;
DELETE FROM rendez_vous WHERE motif IN ('RDV passe test', 'RDV bientot test', 'Agenda test RDV');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (1, 1, DATE_SUB(CURDATE(), INTERVAL 1 DAY) + INTERVAL 10 HOUR, DATE_SUB(CURDATE(), INTERVAL 1 DAY) + INTERVAL 10 HOUR + INTERVAL 30 MINUTE, 'RDV passe test', 'confirme');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (1, 1, DATE_ADD(NOW(), INTERVAL 1 HOUR), DATE_ADD(NOW(), INTERVAL 1 HOUR) + INTERVAL 30 MINUTE, 'RDV bientot test', 'confirme');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (2, 2, CURDATE() + INTERVAL 10 HOUR, CURDATE() + INTERVAL 10 HOUR + INTERVAL 30 MINUTE, 'Agenda test RDV', 'confirme');
"
$out = & $MySql -h localhost -P 3306 -u root -N -e "USE clinique_db; SELECT id FROM rendez_vous WHERE motif = 'RDV bientot test' ORDER BY id DESC LIMIT 1; SELECT id FROM rendez_vous WHERE motif = 'RDV passe test' ORDER BY id DESC LIMIT 1;"
$fixtureIds = @($out | Where-Object { $_ -match '^\d+$' })
$soonId = [int]$fixtureIds[0]; $pastId = [int]$fixtureIds[1]
Write-Host "fixtures: soonId=$soonId pastId=$pastId"

Write-Host "`n=== SETUP TOKENS ==="
$adminToken = (Login "admin@clinique.ma").Body.data.token
$secretaireToken = (Login "secretaire@clinique.ma").Body.data.token
$medecinToken = (Login "dr.alami@clinique.ma").Body.data.token
$patientToken = (Login "patient1@test.ma").Body.data.token
Check "tokens admin/secretaire/medecin/patient" ($adminToken -and $secretaireToken -and $medecinToken -and $patientToken) ""

Write-Host "`n=== CRENEAUX ==="
$r = Call-Api GET "/medecins/1/creneaux?date=$MonStr"; Check "sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/medecins/1/creneaux?date=2026-02-30" $null $patientToken; Check "date invalide 2026-02-30 -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api GET "/medecins/1/creneaux?date=abc" $null $patientToken; Check "date invalide abc -> 400" ($r.Status -eq 400) "got $($r.Status)"
$r = Call-Api GET "/medecins/1/creneaux?date=$YesterdayStr" $null $patientToken; Check "date passee -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api GET "/medecins/1/creneaux?date=$MonStr" $null $patientToken
$creneaux = $r.Body.data.creneaux
Check "lundi: 12 creneaux (2 shifts x 6)" ($creneaux.Count -eq 12) "count=$($creneaux.Count)"
Check "premier creneau 09:00-09:30" ($creneaux[0].debut -eq "09:00" -and $creneaux[0].fin -eq "09:30" -and $creneaux[0].date_debut -eq "$MonStr`T09:00:00") "$($creneaux[0].date_debut) -> $($creneaux[0].date_fin)"
Check "medecin + tarif retournes" ($r.Body.data.medecin_nom -match "Alami" -and $r.Body.data.tarif_consultation -eq 300) "tarif=$($r.Body.data.tarif_consultation)"
Check "creneaux apres-midi presents (14:00)" (@($creneaux | Where-Object { $_.debut -eq "14:00" }).Count -eq 1) ""

$r = Call-Api GET "/medecins/1/creneaux?date=$TodayStr" $null $patientToken
$futureOnly = $true
foreach ($c in $r.Body.data.creneaux) { if ([datetime]$c.date_debut -le (Get-Date)) { $futureOnly = $false } }
Check "aujourd'hui: seuls creneaux futurs" ($r.Status -eq 200 -and $futureOnly) "count=$($r.Body.data.creneaux.Count)"

# Inactive doctor: deactivate benani, check, reactivate
$r = Call-Api PATCH "/medecins/2/actif" @{ actif = $false } $adminToken
$r = Call-Api GET "/medecins/2/creneaux?date=$MonStr" $null $patientToken
Check "medecin inactif pour patient -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Call-Api GET "/medecins/2/creneaux?date=$MonStr" $null $adminToken
Check "medecin inactif pour admin -> 200" ($r.Status -eq 200) "got $($r.Status)"
$r = Call-Api PATCH "/medecins/2/actif" @{ actif = $true } $adminToken
Check "reactivation benani -> 200" ($r.Status -eq 200) ""

Write-Host "`n=== RESERVATION (POST /rendez-vous) ==="
$r = Call-Api POST "/rendez-vous" @{ patient_id=2; medecin_id=1; date_debut=(Slot $Mon "09:00"); motif="Premier RDV" } $secretaireToken
$s1Id = $r.Body.data.rendez_vous.id
Check "secretaire -> confirme" ($r.Status -eq 200 -and $r.Body.data.rendez_vous.statut -eq "confirme" -and $r.Body.data.rendez_vous.patient_id -eq 2) "id=$s1Id statut=$($r.Body.data.rendez_vous.statut)"

$r = Call-Api GET "/medecins/1/creneaux?date=$MonStr" $null $patientToken
Check "creneau 09:00 retire apres reservation (11 restants)" ($r.Body.data.creneaux.Count -eq 11 -and @($r.Body.data.creneaux | Where-Object { $_.debut -eq "09:00" }).Count -eq 0) "count=$($r.Body.data.creneaux.Count)"

$r = Call-Api POST "/rendez-vous" @{ patient_id=2; medecin_id=1; date_debut=(Slot $Mon "10:00") } $patientToken
$p1Id = $r.Body.data.rendez_vous.id
Check "patient pour soi-meme (patient_id body ignore) -> en_attente" ($r.Status -eq 200 -and $r.Body.data.rendez_vous.patient_id -eq 1 -and $r.Body.data.rendez_vous.statut -eq "en_attente") "id=$p1Id"

$r = Call-Api POST "/rendez-vous" @{ medecin_id=2; date_debut=(Slot $Mon "10:00") } $patientToken
Check "patient double booking autre medecin -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

$r = Call-Api POST "/rendez-vous" @{ medecin_id=1; date_debut=(Slot $Mon "15:00") } $secretaireToken
Check "secretaire sans patient_id -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api POST "/rendez-vous" @{ patient_id=2; medecin_id=1; date_debut=(Slot $Mon "15:00") } $medecinToken
Check "medecin POST -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api POST "/rendez-vous" @{ patient_id=2; medecin_id=1; date_debut=(Slot $Mon "09:15") } $secretaireToken
Check "creneau invalide 09:15 -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api POST "/rendez-vous" @{ patient_id=2; medecin_id=1; date_debut=(Slot $Mon "08:00") } $secretaireToken
Check "hors horaires 08:00 -> 400" ($r.Status -eq 400) "got $($r.Status)"
$r = Call-Api POST "/rendez-vous" @{ patient_id=2; medecin_id=1; date_debut=(Slot ((Get-Date).AddDays(-1)) "09:00") } $secretaireToken
Check "date passee -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api POST "/rendez-vous" @{ patient_id=2; medecin_id=999999; date_debut=(Slot $Mon "16:00") } $secretaireToken
Check "medecin inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Call-Api POST "/rendez-vous" @{ patient_id=999999; medecin_id=1; date_debut=(Slot $Mon "16:00") } $secretaireToken
Check "patient inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"

Write-Host "`n=== CONCURRENCY (5 POST simultanes, meme creneau, 5 patients differents) ==="
$concPatientIds = @()
1..5 | ForEach-Object {
    $res = Call-Api POST "/patients" @{ nom="Conc"; prenom="Patient$_"; telephone="060$Suffix$_"; cin="C$Suffix$_" } $secretaireToken
    $concPatientIds += $res.Body.data.patient.id
}
$concSlot = Slot ($Mon.AddDays(1)) "09:00"
$jobs = @()
foreach ($pidPatient in $concPatientIds) {
    $jobs += Start-Job -ScriptBlock {
        param($Token, $PatientId, $SlotValue)
        try {
            $body = @{ patient_id=$PatientId; medecin_id=1; date_debut=$SlotValue } | ConvertTo-Json
            $base = if ($env:TEST_API_URL) { $env:TEST_API_URL } else { "http://localhost:3000/api" }
            $r = Invoke-RestMethod -Method Post -Uri "$base/rendez-vous" -ContentType "application/json" -Headers @{ Authorization = "Bearer $Token" } -Body $body
            return "OK $($r.data.rendez_vous.id)"
        } catch {
            $s = 0; try { $s = [int]$_.Exception.Response.StatusCode } catch {}
            return "ERR $s"
        }
    } -ArgumentList $secretaireToken, $pidPatient, $concSlot
}
$results = @($jobs | Wait-Job | Receive-Job)
$jobs | Remove-Job -Force
$okCount = @($results | Where-Object { $_ -match '^OK' }).Count
$err409 = @($results | Where-Object { $_ -match '^ERR 409$' }).Count
Write-Host "resultats jobs: $($results -join ', ')"
Check "concurrency: exactement 1 OK" ($okCount -eq 1) "ok=$okCount"
Check "concurrency: exactement 4 x 409" ($err409 -eq 4) "err409=$err409"

$r = Call-Api POST "/rendez-vous" @{ patient_id=2; medecin_id=1; date_debut=$concSlot } $secretaireToken
Check "double booking sequentiel apres concours -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

Write-Host "`n=== LISTE / DETAIL (scope par role) ==="
$r = Call-Api POST "/rendez-vous" @{ patient_id=3; medecin_id=2; date_debut=(Slot $Mon "14:00") } $secretaireToken
$b1Id = $r.Body.data.rendez_vous.id
Check "secretaire book benani patient3 -> 201" ($r.Status -eq 200) "id=$b1Id"

$r = Call-Api GET "/rendez-vous" $null $medecinToken
$notOwn = @($r.Body.data.rendez_vous | Where-Object { $_.medecin_id -ne 1 })
Check "medecin liste: uniquement les siens (pas benani)" ($notOwn.Count -eq 0 -and @($r.Body.data.rendez_vous | Where-Object { $_.id -eq $b1Id }).Count -eq 0) "count=$($r.Body.data.rendez_vous.Count)"

$r = Call-Api GET "/rendez-vous?medecin_id=2" $null $medecinToken
$notOwn2 = @($r.Body.data.rendez_vous | Where-Object { $_.medecin_id -ne 1 })
Check "medecin liste ?medecin_id=2: scope force sur soi" ($notOwn2.Count -eq 0) "count=$($r.Body.data.rendez_vous.Count)"

$r = Call-Api GET "/rendez-vous" $null $patientToken
$notOwnPat = @($r.Body.data.rendez_vous | Where-Object { $_.patient_id -ne 1 })
Check "patient liste: uniquement les siens" ($notOwnPat.Count -eq 0) "count=$($r.Body.data.rendez_vous.Count)"

$r = Call-Api GET "/rendez-vous/$b1Id" $null $patientToken
Check "patient1 detail RDV patient3 -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous/$s1Id" $null $patientToken
Check "patient1 detail RDV patient2 -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous/$b1Id" $null $medecinToken
Check "alami detail RDV benani -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous/$b1Id" $null $secretaireToken
Check "secretaire detail benani -> 200 + specialite" ($r.Status -eq 200 -and $r.Body.data.rendez_vous.specialite -eq ("M" + [char]233 + "decine g" + [char]233 + "n" + [char]233 + "rale")) "specialite=$($r.Body.data.rendez_vous.specialite) patient=$($r.Body.data.rendez_vous.patient_nom)"
$r = Call-Api GET "/rendez-vous/999999" $null $adminToken
Check "detail inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous"; Check "liste sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"

$r = Call-Api GET "/rendez-vous?date=$MonStr" $null $secretaireToken
$allMon = $true; foreach ($x in $r.Body.data.rendez_vous) { if (-not $x.date_debut.StartsWith($MonStr)) { $allMon = $false } }
Check "filtre date=$MonStr" ($allMon -and $r.Body.data.total -ge 3) "total=$($r.Body.data.total)"
$r = Call-Api GET "/rendez-vous?date_debut=${MonStr}T00:00:00&date_fin=${TueStr}T00:00:00" $null $secretaireToken
Check "filtre range lun->mar contient RDV lundi" (@($r.Body.data.rendez_vous | Where-Object { $_.id -eq $s1Id }).Count -eq 1) "total=$($r.Body.data.total)"
$r = Call-Api GET "/rendez-vous?statut=confirme" $null $secretaireToken
$allConf = $true; foreach ($x in $r.Body.data.rendez_vous) { if ($x.statut -ne "confirme") { $allConf = $false } }
Check "filtre statut=confirme" ($allConf) "total=$($r.Body.data.total)"
$r = Call-Api GET "/rendez-vous?patient_id=2" $null $secretaireToken
$allP2 = $true; foreach ($x in $r.Body.data.rendez_vous) { if ($x.patient_id -ne 2) { $allP2 = $false } }
Check "filtre patient_id=2 (secretaire)" ($allP2 -and $r.Body.data.total -ge 1) "total=$($r.Body.data.total)"

Write-Host "`n=== TRANSITIONS DE STATUT ==="
$r = Call-Api PATCH "/rendez-vous/$p1Id/statut" @{ statut="confirme" } $patientToken
Check "patient confirme son RDV -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api PATCH "/rendez-vous/$p1Id/statut" @{ statut="termine" } $secretaireToken
Check "en_attente -> termine invalide -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PATCH "/rendez-vous/$p1Id/statut" @{ statut="confirme" } $medecinToken
Check "medecin concerne confirme -> 200" ($r.Status -eq 200 -and $r.Body.data.rendez_vous.statut -eq "confirme") "got $($r.Status)"
$r = Call-Api PATCH "/rendez-vous/$p1Id/statut" @{ statut="termine" } $secretaireToken
Check "secretaire termine -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api PATCH "/rendez-vous/$p1Id/statut" @{ statut="absent" } $medecinToken
Check "absent avant debut -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PATCH "/rendez-vous/$p1Id/statut" @{ statut="termine" } $medecinToken
Check "medecin termine -> 200" ($r.Body.data.rendez_vous.statut -eq "termine") "got $($r.Status)"
$r = Call-Api PATCH "/rendez-vous/$p1Id/statut" @{ statut="annule" } $secretaireToken
Check "termine est terminal -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

# en_attente -> termine/absent invalides, puis annulation valide
$r = Call-Api POST "/rendez-vous" @{ medecin_id=1; date_debut=(Slot $ThuStr "09:00") } $patientToken
$p2Id = $r.Body.data.rendez_vous.id
Check "patient1 book jeudi 09:00 en_attente" ($r.Status -eq 200 -and $r.Body.data.rendez_vous.statut -eq "en_attente") "id=$p2Id"
$r = Call-Api PATCH "/rendez-vous/$p2Id/statut" @{ statut="termine" } $adminToken
Check "admin en_attente -> termine invalide 400" ($r.Status -eq 400) "got $($r.Status)"
$r = Call-Api PATCH "/rendez-vous/$p2Id/statut" @{ statut="absent" } $medecinToken
Check "medecin en_attente -> absent invalide 400" ($r.Status -eq 400) "got $($r.Status)"
$r = Call-Api PATCH "/rendez-vous/$p2Id/statut" @{ statut="annule" } $secretaireToken
Check "secretaire annule en_attente -> 200" ($r.Body.data.rendez_vous.statut -eq "annule") "got $($r.Status)"
$r = Call-Api PATCH "/rendez-vous/$p2Id/statut" @{ statut="confirme" } $adminToken
Check "annule est terminal -> 400" ($r.Status -eq 400) "got $($r.Status)"

# Patient annule le sien > 2h avant : OK
$r = Call-Api POST "/rendez-vous" @{ patient_id=1; medecin_id=2; date_debut=(Slot $WedStr "09:00") } $secretaireToken
$p3Id = $r.Body.data.rendez_vous.id
$r = Call-Api PATCH "/rendez-vous/$p3Id/statut" @{ statut="annule" } $patientToken
Check "patient annule son RDV (>2h) -> 200" ($r.Body.data.rendez_vous.statut -eq "annule") "got $($r.Status) $($r.Body.message)"

# Patient annule < 2h avant : refuse
$r = Call-Api PATCH "/rendez-vous/$soonId/statut" @{ statut="annule" } $patientToken
Check "patient annule RDV dans <2h -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PATCH "/rendez-vous/$s1Id/statut" @{ statut="annule" } $patientToken
Check "patient annule RDV d'un autre -> 403" ($r.Status -eq 403) "got $($r.Status)"

# Absent apres le debut (fixture passee)
$r = Call-Api PATCH "/rendez-vous/$pastId/statut" @{ statut="absent" } $secretaireToken
Check "secretaire absent (debut passe) -> 200" ($r.Body.data.rendez_vous.statut -eq "absent") "got $($r.Status)"
$r = Call-Api PATCH "/rendez-vous/$pastId/statut" @{ statut="confirme" } $adminToken
Check "absent est terminal -> 400" ($r.Status -eq 400) "got $($r.Status)"

Write-Host "`n=== REPORTER ==="
$r = Call-Api POST "/rendez-vous" @{ patient_id=2; medecin_id=1; date_debut=(Slot $FriStr "09:00") } $secretaireToken
$r1Id = $r.Body.data.rendez_vous.id
Check "secretaire book vendredi 09:00 (R1)" ($r.Status -eq 200) "id=$r1Id"
$r = Call-Api PUT "/rendez-vous/$r1Id/reporter" @{ date_debut=(Slot $Mon "09:00") } $secretaireToken
Check "reporter vers creneau pris -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PUT "/rendez-vous/$r1Id/reporter" @{ date_debut=(Slot $FriStr "09:15") } $secretaireToken
Check "reporter creneau invalide -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PUT "/rendez-vous/$r1Id/reporter" @{ date_debut=(Slot $FriStr "09:30") } $patientToken
Check "patient reporter RDV d'un autre -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api PUT "/rendez-vous/$r1Id/reporter" @{ date_debut=(Slot $FriStr "09:30") } $medecinToken
Check "medecin reporter -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api PUT "/rendez-vous/$r1Id/reporter" @{ date_debut=(Slot $FriStr "09:30") } $secretaireToken
Check "secretaire reporte R1 -> vendredi 09:30" ($r.Status -eq 200 -and $r.Body.data.rendez_vous.date_debut -eq (Slot $FriStr "09:30")) "date_debut=$($r.Body.data.rendez_vous.date_debut)"

$r = Call-Api POST "/rendez-vous" @{ medecin_id=2; date_debut=(Slot $ThuStr "10:00") } $patientToken
$p4Id = $r.Body.data.rendez_vous.id
$r = Call-Api PUT "/rendez-vous/$p4Id/reporter" @{ date_debut=(Slot $ThuStr "10:30") } $patientToken
Check "patient reporte son RDV -> 200" ($r.Status -eq 200 -and $r.Body.data.rendez_vous.date_debut -eq (Slot $ThuStr "10:30")) "id=$p4Id"

$r = Call-Api PUT "/rendez-vous/$p1Id/reporter" @{ date_debut=(Slot $FriStr "11:00") } $secretaireToken
Check "reporter RDV termine -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

Write-Host "`n=== AUJOURDHUI ==="
$r = Call-Api GET "/rendez-vous/aujourdhui"; Check "sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous/aujourdhui" $null $patientToken; Check "patient -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous/aujourdhui" $null $medecinToken
$notOwnToday = @($r.Body.data.rendez_vous | Where-Object { $_.medecin_id -ne 1 })
Check "medecin: agenda du jour uniquement le sien" ($r.Body.data.date -eq $TodayStr -and $notOwnToday.Count -eq 0) "count=$($r.Body.data.rendez_vous.Count)"
$r = Call-Api GET "/rendez-vous/aujourdhui" $null $secretaireToken
$agendaFixture = @($r.Body.data.rendez_vous | Where-Object { $_.motif -eq "Agenda test RDV" })
$allToday = $true; foreach ($x in $r.Body.data.rendez_vous) { if (-not $x.date_debut.StartsWith($TodayStr)) { $allToday = $false } }
Check "secretaire: tous medecins, que aujourd'hui (fixture benani presente)" ($agendaFixture.Count -eq 1 -and $allToday) "count=$($r.Body.data.rendez_vous.Count)"

Write-Host "`n=== COMPTEURS /compteurs (vs SQL direct + scope par role) ==="
$r = Call-Api GET "/rendez-vous/compteurs"; Check "sans token compteurs -> 401" ($r.Status -eq 401) "got $($r.Status)"
$sqlCntToday = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE date_debut >= CURDATE() AND date_debut < DATE_ADD(CURDATE(), INTERVAL 1 DAY);")
$sqlCntFuture = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE date_fin > NOW();")
$sqlCntAttente = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut='en_attente';")
$r = Call-Api GET "/rendez-vous/compteurs" $null $adminToken
$cntAdmin = $r.Body.data
Check "admin compteurs aujourdhui == SQL" ($cntAdmin.aujourdhui -eq $sqlCntToday) "$($cntAdmin.aujourdhui) vs $sqlCntToday"
Check "admin compteurs a_venir == SQL (date_fin > NOW)" ($cntAdmin.a_venir -eq $sqlCntFuture) "$($cntAdmin.a_venir) vs $sqlCntFuture"
Check "admin compteurs en_attente == SQL" ($cntAdmin.en_attente -eq $sqlCntAttente) "$($cntAdmin.en_attente) vs $sqlCntAttente"
$r = Call-Api GET "/rendez-vous/compteurs" $null $secretaireToken
Check "secretaire compteurs == admin (global)" ($r.Body.data.aujourdhui -eq $cntAdmin.aujourdhui -and $r.Body.data.a_venir -eq $cntAdmin.a_venir -and $r.Body.data.en_attente -eq $cntAdmin.en_attente) "a_venir=$($r.Body.data.a_venir)"
$sqlMedToday = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE medecin_id=1 AND date_debut >= CURDATE() AND date_debut < DATE_ADD(CURDATE(), INTERVAL 1 DAY);")
$sqlMedFuture = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE medecin_id=1 AND date_fin > NOW();")
$sqlMedAttente = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE medecin_id=1 AND statut='en_attente';")
$r = Call-Api GET "/rendez-vous/compteurs" $null $medecinToken
Check "medecin compteurs scopes au sien (medecin_id=1)" ($r.Body.data.aujourdhui -eq $sqlMedToday -and $r.Body.data.a_venir -eq $sqlMedFuture -and $r.Body.data.en_attente -eq $sqlMedAttente) "today=$($r.Body.data.aujourdhui)/$sqlMedToday future=$($r.Body.data.a_venir)/$sqlMedFuture attente=$($r.Body.data.en_attente)/$sqlMedAttente"
$sqlPatToday = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE patient_id=1 AND date_debut >= CURDATE() AND date_debut < DATE_ADD(CURDATE(), INTERVAL 1 DAY);")
$sqlPatFuture = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE patient_id=1 AND date_fin > NOW();")
$sqlPatAttente = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE patient_id=1 AND statut='en_attente';")
$r = Call-Api GET "/rendez-vous/compteurs" $null $patientToken
Check "patient compteurs scopes au sien (patient_id=1)" ($r.Body.data.aujourdhui -eq $sqlPatToday -and $r.Body.data.a_venir -eq $sqlPatFuture -and $r.Body.data.en_attente -eq $sqlPatAttente) "future=$($r.Body.data.a_venir)/$sqlPatFuture attente=$($r.Body.data.en_attente)/$sqlPatAttente"

Write-Host "`n=== DETAIL : champs drawer + secretaire sans medical ==="
$firstId = (Call-Api GET "/rendez-vous?page=1&limit=1" $null $secretaireToken).Body.data.rendez_vous[0].id
$r = Call-Api GET "/rendez-vous/$firstId" $null $adminToken
$det = $r.Body.data.rendez_vous
Check "detail: tarif_consultation + patient.telephone/date_naissance + created_by_nom presents" ($null -ne $det.PSObject.Properties['tarif_consultation'] -and $null -ne $det.patient.PSObject.Properties['telephone'] -and $null -ne $det.patient.PSObject.Properties['date_naissance'] -and $null -ne $det.PSObject.Properties['created_by_nom']) "tarif=$($det.tarif_consultation) tel=$($det.patient.telephone) created_by_nom=$($det.created_by_nom)"
$sqlTarif = SqlScalar2 "SELECT tarif_consultation FROM medecins WHERE id=$($det.medecin_id);"
Check "detail tarif == SQL medecins.tarif_consultation" ([decimal]$det.tarif_consultation -eq [decimal]$sqlTarif) "$($det.tarif_consultation) vs $sqlTarif"
$rSec = Call-Api GET "/rendez-vous/$firstId" $null $secretaireToken
$rawSecRdv = $rSec.Body | ConvertTo-Json -Depth 6
Check "secretaire detail: aucun champ medical" ($rawSecRdv -notmatch "diagnostic|symptomes|traitement|tension|temperature|allergies|antecedents" -and $rawSecRdv -notmatch '"notes"' -and $rawSecRdv -notmatch 'poids|taille') ""

Write-Host "`n=== AGENDA /agenda (vs SQL direct) ==="
$r = Call-Api GET "/rendez-vous/agenda?date=$TodayStr"; Check "sans token agenda -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous/agenda?date=$TodayStr" $null $medecinToken; Check "medecin agenda -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous/agenda?date=$TodayStr" $null $patientToken; Check "patient agenda -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous/agenda" $null $adminToken; Check "agenda sans date -> 400" ($r.Status -eq 400) "got $($r.Status)"
$r = Call-Api GET "/rendez-vous/agenda?date=2026-13-40" $null $adminToken; Check "agenda date invalide -> 400" ($r.Status -eq 400) "got $($r.Status)"

& $MySql -h localhost -P 3306 -u root -e "
USE clinique_db;
DELETE FROM rendez_vous WHERE motif IN ('Agenda annule test', 'Agenda hors horaires test');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (1, 1, '$TodayStr 08:00:00', '$TodayStr 08:30:00', 'Agenda annule test', 'annule');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (1, 1, '$TodayStr 20:00:00', '$TodayStr 20:30:00', 'Agenda hors horaires test', 'confirme');
"

$dowNames = @('dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi')
$dowFr = $dowNames[[int]([datetime]$TodayStr).DayOfWeek]
$r = Call-Api GET "/rendez-vous/agenda?date=$TodayStr" $null $secretaireToken
$ag = $r.Body.data
$sqlActifs = [int](SqlScalar2 "SELECT COUNT(*) FROM medecins m INNER JOIN users u ON u.id=m.user_id WHERE u.actif=1;")
Check "agenda: tous les medecins actifs + date/jour" ($r.Status -eq 200 -and $ag.medecins.Count -eq $sqlActifs -and $ag.date -eq $TodayStr -and $ag.jour_semaine -eq $dowFr) "count=$($ag.medecins.Count) vs $sqlActifs jour=$($ag.jour_semaine)/$dowFr"

$horairesOk = $true; $rdvIdsOk = $true; $occOk = $true; $agDetail = ""
foreach ($m in $ag.medecins) {
    $sqlH = [int](SqlScalar2 "SELECT COUNT(*) FROM horaires_medecin WHERE medecin_id=$($m.id) AND jour_semaine='$dowFr';")
    if ($m.horaires.Count -ne $sqlH) { $horairesOk = $false; $agDetail += "horaires#$($m.id):$($m.horaires.Count)/$sqlH " }
    $sqlRdvIds = SqlScalar2 "SELECT COALESCE(GROUP_CONCAT(id ORDER BY date_debut),'') FROM rendez_vous WHERE medecin_id=$($m.id) AND DATE(date_debut)='$TodayStr' AND statut <> 'annule';"
    $apiRdvIds = (@($m.rendez_vous | ForEach-Object { [string]$_.id }) -join ',')
    if ($apiRdvIds -ne $sqlRdvIds) { $rdvIdsOk = $false; $agDetail += "rdv#$($m.id):$apiRdvIds/$sqlRdvIds " }
    $sqlOccTot = [int](SqlScalar2 "SELECT COALESCE(SUM(FLOOR((TIME_TO_SEC(heure_fin)-TIME_TO_SEC(heure_debut))/60/duree_creneau_minutes)),0) FROM horaires_medecin WHERE medecin_id=$($m.id) AND jour_semaine='$dowFr';")
    if ($m.occupation.total -ne $sqlOccTot) { $occOk = $false; $agDetail += "occTot#$($m.id):$($m.occupation.total)/$sqlOccTot " }
    $slotNums = ((0..47 | ForEach-Object { "SELECT $_ AS n" }) -join ' UNION ALL ')
    $sqlOccRes = [int](SqlScalar2 "SELECT COUNT(DISTINCT CONCAT(h.id, ':', n.n)) FROM horaires_medecin h JOIN ($slotNums) n ON n.n < FLOOR((TIME_TO_SEC(h.heure_fin)-TIME_TO_SEC(h.heure_debut))/60/h.duree_creneau_minutes) JOIN rendez_vous r ON r.medecin_id=h.medecin_id AND DATE(r.date_debut)='$TodayStr' AND r.statut <> 'annule' WHERE h.medecin_id=$($m.id) AND h.jour_semaine='$dowFr' AND ADDTIME(h.heure_debut, SEC_TO_TIME(n.n*h.duree_creneau_minutes*60)) < TIME(r.date_fin) AND ADDTIME(h.heure_debut, SEC_TO_TIME((n.n+1)*h.duree_creneau_minutes*60)) > TIME(r.date_debut);")
    if ($m.occupation.reservees -ne $sqlOccRes) { $occOk = $false; $agDetail += "occRes#$($m.id):$($m.occupation.reservees)/$sqlOccRes " }
}
Check "agenda: horaires par medecin == SQL" $horairesOk $agDetail
Check "agenda: rendez-vous non annules par medecin == SQL (ids)" $rdvIdsOk $agDetail
Check "agenda: occupation (reservees/total) == SQL" $occOk $agDetail

$med1 = @($ag.medecins | Where-Object { $_.id -eq 1 })[0]
$annuleInclus = @($med1.rendez_vous | Where-Object { $_.motif -eq "Agenda annule test" }).Count
$horsInclus = @($med1.rendez_vous | Where-Object { $_.motif -eq "Agenda hors horaires test" }).Count
Check "agenda: annule exclu, confirme hors horaires inclus" ($annuleInclus -eq 0 -and $horsInclus -eq 1) "annule=$annuleInclus hors=$horsInclus"
$rawAgSec = $r.Body | ConvertTo-Json -Depth 6
Check "agenda secretaire: aucun champ medical" ($rawAgSec -notmatch "diagnostic|symptomes|traitement|tension|temperature|allergies|antecedents" -and $rawAgSec -notmatch '"notes"') ""

$nextSunday = (Get-Date).Date
while ($nextSunday.DayOfWeek -ne [DayOfWeek]::Sunday) { $nextSunday = $nextSunday.AddDays(1) }
$nextSundayStr = $nextSunday.ToString('yyyy-MM-dd')
$rSun = Call-Api GET "/rendez-vous/agenda?date=$nextSundayStr" $null $adminToken
$dimShifts = 0; foreach ($m in $rSun.Body.data.medecins) { $dimShifts += $m.horaires.Count }
Check "agenda dimanche: aucun horaire, jour_semaine=dimanche" ($rSun.Body.data.jour_semaine -eq "dimanche" -and $dimShifts -eq 0) "shifts=$dimShifts jour=$($rSun.Body.data.jour_semaine)"

Write-Host "`n=== SUMMARY: PASS=$script:Pass FAIL=$script:Fail (suffix=$Suffix) ==="
