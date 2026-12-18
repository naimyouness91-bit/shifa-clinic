# Paiements + Stats test script (PowerShell 5.1).
# Prereqs: MySQL running, DB seeded (npm run seed), backend running (npm start).
# Fixtures (consultations/payments/RDV across months) are inserted directly in
# SQL and cleaned at start, so the script can be re-run against a seeded DB.
# Restart backend before re-running if the login limiter (10/15min/IP) hits.

$Api = if ($env:TEST_API_URL) { $env:TEST_API_URL } else { "http://localhost:3000/api" }
$MySql = "C:\xampp_FN\mysql\bin\mysql.exe"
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

function SqlScalar2($Query) {
    $out = & $MySql -h localhost -P 3306 -u root -N -e "USE clinique_db; $Query"
    $lines = @($out | Where-Object { $_ -match '\S' })
    if ($lines.Count -eq 0) { return $null }
    return [string]$lines[$lines.Count - 1]
}

Write-Host "`n=== FIXTURES SQL (consultations + paiements multi-mois + RDV) ==="
& $MySql -h localhost -P 3306 -u root -e "
USE clinique_db;
DELETE FROM consultations WHERE diagnostic = 'Fixture stats paiements';
DELETE FROM rendez_vous WHERE motif = 'Fixture stats RDV';
INSERT INTO consultations (rendez_vous_id, patient_id, medecin_id, date_consultation, diagnostic)
VALUES (NULL, 1, 1, DATE_SUB(NOW(), INTERVAL 2 MONTH), 'Fixture stats paiements');
SET @c1 = LAST_INSERT_ID();
INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, encaisse_par)
VALUES (@c1, 300, 'carte', 'paye', DATE_SUB(NOW(), INTERVAL 2 MONTH), 2);
INSERT INTO consultations (rendez_vous_id, patient_id, medecin_id, date_consultation, diagnostic)
VALUES (NULL, 1, 1, DATE_SUB(NOW(), INTERVAL 1 MONTH), 'Fixture stats paiements');
SET @c2 = LAST_INSERT_ID();
INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, encaisse_par)
VALUES (@c2, 100, 'especes', 'partiel', DATE_SUB(NOW(), INTERVAL 1 MONTH), 2);
INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, encaisse_par)
VALUES (@c2, 50, 'especes', 'impaye', DATE_SUB(NOW(), INTERVAL 1 MONTH), 2);
INSERT INTO consultations (rendez_vous_id, patient_id, medecin_id, date_consultation, diagnostic)
VALUES (NULL, 2, 1, DATE_SUB(NOW(), INTERVAL 1 MONTH), 'Fixture stats paiements');
SET @c3 = LAST_INSERT_ID();
INSERT INTO consultations (rendez_vous_id, patient_id, medecin_id, date_consultation, diagnostic)
VALUES (NULL, 2, 2, NOW(), 'Fixture stats paiements');
SET @c4 = LAST_INSERT_ID();
INSERT INTO consultations (rendez_vous_id, patient_id, medecin_id, date_consultation, diagnostic)
VALUES (NULL, 3, 2, DATE_SUB(NOW(), INTERVAL 3 MONTH), 'Fixture stats paiements');
SET @c5 = LAST_INSERT_ID();
INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, encaisse_par)
VALUES (@c5, 200, 'virement', 'paye', DATE_SUB(NOW(), INTERVAL 3 MONTH), 1);
INSERT INTO consultations (rendez_vous_id, patient_id, medecin_id, date_consultation, diagnostic)
VALUES (NULL, 3, 1, NOW(), 'Fixture stats paiements');
SET @c6 = LAST_INSERT_ID();
SELECT CONCAT('C1=', @c1, ' C2=', @c2, ' C3=', @c3, ' C4=', @c4, ' C5=', @c5, ' C6=', @c6);
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (1, 1, CURDATE() + INTERVAL 9 HOUR, CURDATE() + INTERVAL 9 HOUR + INTERVAL 30 MINUTE, 'Fixture stats RDV', 'confirme');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (2, 2, CURDATE() + INTERVAL 10 HOUR, CURDATE() + INTERVAL 10 HOUR + INTERVAL 30 MINUTE, 'Fixture stats RDV', 'en_attente');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (3, 1, CURDATE() + INTERVAL 11 HOUR, CURDATE() + INTERVAL 11 HOUR + INTERVAL 30 MINUTE, 'Fixture stats RDV', 'annule');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (1, 2, DATE_SUB(CURDATE(), INTERVAL 1 MONTH) + INTERVAL 10 HOUR, DATE_SUB(CURDATE(), INTERVAL 1 MONTH) + INTERVAL 10 HOUR + INTERVAL 30 MINUTE, 'Fixture stats RDV', 'termine');
"
$fixOut = & $MySql -h localhost -P 3306 -u root -N -e "USE clinique_db; SELECT GROUP_CONCAT(id ORDER BY (date_consultation < DATE_SUB(NOW(), INTERVAL 2 MONTH)) DESC, id) FROM consultations WHERE diagnostic = 'Fixture stats paiements';"
# Recover fixture ids deterministically by (patient, medecin, relative age) via separate queries:
$c1 = [int](SqlScalar2 "SELECT id FROM consultations WHERE diagnostic='Fixture stats paiements' AND medecin_id=1 AND patient_id=1 AND date_consultation < DATE_SUB(NOW(), INTERVAL 6 WEEK) ORDER BY id DESC LIMIT 1;")
$c2 = [int](SqlScalar2 "SELECT id FROM consultations WHERE diagnostic='Fixture stats paiements' AND medecin_id=1 AND patient_id=1 AND date_consultation >= DATE_SUB(NOW(), INTERVAL 6 WEEK) AND date_consultation < DATE_SUB(NOW(), INTERVAL 2 WEEK) ORDER BY id DESC LIMIT 1;")
$c3 = [int](SqlScalar2 "SELECT id FROM consultations WHERE diagnostic='Fixture stats paiements' AND medecin_id=1 AND patient_id=2 ORDER BY id DESC LIMIT 1;")
$c4 = [int](SqlScalar2 "SELECT id FROM consultations WHERE diagnostic='Fixture stats paiements' AND medecin_id=2 AND patient_id=2 ORDER BY id DESC LIMIT 1;")
$c6 = [int](SqlScalar2 "SELECT id FROM consultations WHERE diagnostic='Fixture stats paiements' AND medecin_id=1 AND patient_id=3 ORDER BY id DESC LIMIT 1;")
Write-Host "fixtures: C1=$c1 C2=$c2 C3=$c3 C4=$c4 C6=$c6 (C1 tarif 300 il y a 2 mois, C2 partiel 100 il y a 1 mois, C4 benani 200 ce mois, C6 alami 300 ce mois)"

Write-Host "`n=== SETUP TOKENS ==="
$adminToken = (Login "admin@clinique.ma").Body.data.token
$secretaireToken = (Login "secretaire@clinique.ma").Body.data.token
$alamiToken = (Login "dr.alami@clinique.ma").Body.data.token
$benaniToken = (Login "dr.benani@clinique.ma").Body.data.token
$patient1Token = (Login "patient1@test.ma").Body.data.token
$patient2Token = (Login "patient2@test.ma").Body.data.token
Check "tokens ok" ($adminToken -and $secretaireToken -and $alamiToken -and $patient1Token) ""

Write-Host "`n=== CREATION PAIEMENT (regles tarif) ==="
$base = @{ consultation_id=$c6; montant=100; mode_paiement="especes"; statut="paye" }
$r = Call-Api POST "/paiements" $base $patient1Token; Check "patient POST -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api POST "/paiements" $base $alamiToken; Check "medecin POST -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api POST "/paiements" $base $null; Check "sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api POST "/paiements" @{ consultation_id=999999; montant=10; mode_paiement="carte"; statut="paye" } $secretaireToken
Check "consultation inexistante -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Call-Api POST "/paiements" @{ consultation_id=$c6; montant=0; mode_paiement="especes"; statut="partiel" } $secretaireToken
Check "montant 0 -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api POST "/paiements" @{ consultation_id=$c6; montant=-5; mode_paiement="especes"; statut="partiel" } $secretaireToken
Check "montant negatif -> 400" ($r.Status -eq 400) "got $($r.Status)"
$r = Call-Api POST "/paiements" @{ consultation_id=$c6; montant=10; mode_paiement="bitcoin"; statut="partiel" } $secretaireToken
Check "mode_paiement invalide -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api POST "/paiements" $base $secretaireToken
Check "statut paye avec montant < tarif (frais) -> 400 partiel" ($r.Status -eq 400 -and $r.Body.message -match "partiel") "got $($r.Status) $($r.Body.message)"

$r = Call-Api POST "/paiements" @{ consultation_id=$c6; montant=100; mode_paiement="especes"; statut="partiel"; reference="REF-1" } $secretaireToken
$pPartielId = $r.Body.data.paiement.id
Check "partiel 100 -> 201, encaisse_par=secretaire(2), montant number" ($r.Status -eq 200 -and $r.Body.data.paiement.encaisse_par -eq 2 -and $r.Body.data.paiement.montant -eq 100) "id=$pPartielId encaisse_par=$($r.Body.data.paiement.encaisse_par)"

$r = Call-Api POST "/paiements" @{ consultation_id=$c6; montant=250; mode_paiement="carte"; statut="partiel" } $secretaireToken
Check "depassement tarif (100+250>300) -> 409" ($r.Status -eq 409 -and $r.Body.message -match "200") "got $($r.Status) $($r.Body.message)"

$r = Call-Api GET "/consultations/$c6/solde" $null $secretaireToken
Check "solde apres partiel: 100 payes, 200 restants, partiel" ($r.Body.data.total_paye -eq 100 -and $r.Body.data.reste_a_payer -eq 200 -and $r.Body.data.statut -eq "partiel") "total=$($r.Body.data.total_paye) reste=$($r.Body.data.reste_a_payer) statut=$($r.Body.data.statut)"

$r = Call-Api POST "/paiements" @{ consultation_id=$c6; montant=200; mode_paiement="carte"; statut="paye" } $adminToken
Check "paye 200 completant le tarif -> 201 encaisse_par=admin(1)" ($r.Status -eq 200 -and $r.Body.data.paiement.encaisse_par -eq 1) "got $($r.Status) $($r.Body.message)"
$r = Call-Api GET "/consultations/$c6/solde" $null $patient1Token
Check "solde patient1 sur C6 (consultation patient3) -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/consultations/$c6/solde" $null $secretaireToken
Check "solde final C6: 300/300 paye" ($r.Body.data.total_paye -eq 300 -and $r.Body.data.reste_a_payer -eq 0 -and $r.Body.data.statut -eq "paye") "total=$($r.Body.data.total_paye) reste=$($r.Body.data.reste_a_payer)"
$r = Call-Api POST "/paiements" @{ consultation_id=$c6; montant=1; mode_paiement="especes"; statut="partiel" } $secretaireToken
Check "paiement apres solde complet -> 409" ($r.Status -eq 409) "got $($r.Status)"

Write-Host "`n=== SOLDE autres scenarios ==="
$r = Call-Api POST "/paiements" @{ consultation_id=$c4; montant=50; mode_paiement="mutuelle"; statut="partiel" } $secretaireToken
Check "C4 partiel 50 (benani, tarif 200) -> 201" ($r.Status -eq 200) "got $($r.Status) id=$($r.Body.data.paiement.id)"
$pC4Partiel = $r.Body.data.paiement.id
$r = Call-Api GET "/consultations/$c4/solde" $null $benaniToken
Check "solde benani C4: 50/150 partiel" ($r.Body.data.total_paye -eq 50 -and $r.Body.data.reste_a_payer -eq 150 -and $r.Body.data.statut -eq "partiel") "total=$($r.Body.data.total_paye)"
$r = Call-Api GET "/consultations/$c4/solde" $null $alamiToken
Check "solde alami sur consultation benani -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/consultations/$c4/solde" $null $patient2Token
Check "solde patient2 (proprietaire C4) -> 200" ($r.Status -eq 200) "got $($r.Status)"
$r = Call-Api GET "/consultations/$c3/solde" $null $adminToken
Check "solde C3 sans paiement: 0/300 impaye" ($r.Body.data.total_paye -eq 0 -and $r.Body.data.reste_a_payer -eq 300 -and $r.Body.data.statut -eq "impaye") "total=$($r.Body.data.total_paye)"

Write-Host "`n=== PATCH statut paiement (admin only) ==="
$r = Call-Api POST "/paiements" @{ consultation_id=$c4; montant=150; mode_paiement="especes"; statut="impaye" } $secretaireToken
$pC4Impaye = $r.Body.data.paiement.id
Check "creation impaye 150 -> 201 date_paiement null" ($r.Status -eq 200 -and $null -eq $r.Body.data.paiement.date_paiement) "id=$pC4Impaye"
$r = Call-Api PATCH "/paiements/$pC4Impaye/statut" @{ statut="paye" } $secretaireToken
Check "secretaire PATCH statut -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api PATCH "/paiements/$pC4Impaye/statut" @{ statut="xyz" } $adminToken
Check "statut invalide -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PATCH "/paiements/$pC4Impaye/statut" @{ statut="paye" } $adminToken
Check "admin PATCH impaye->paye (50+150=200=tarif) -> 200" ($r.Status -eq 200 -and $r.Body.data.paiement.statut -eq "paye") "got $($r.Status) $($r.Body.message)"
$r = Call-Api GET "/consultations/$c4/solde" $null $adminToken
Check "solde C4 apres PATCH: paye 200/200" ($r.Body.data.total_paye -eq 200 -and $r.Body.data.statut -eq "paye") "total=$($r.Body.data.total_paye)"
$r = Call-Api PATCH "/paiements/999999/statut" @{ statut="paye" } $adminToken
Check "PATCH inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Call-Api DELETE "/paiements/$pC4Partiel" $null $adminToken
Check "DELETE paiement -> 404 (pas de route)" ($r.Status -eq 404) "got $($r.Status)"

Write-Host "`n=== LISTE / DETAIL / ME ==="
$r = Call-Api GET "/paiements" $null $patient1Token; Check "patient liste principale -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/paiements?patient_id=1" $null $secretaireToken
$allP1 = $true; foreach ($x in $r.Body.data.paiements) { if ($x.patient_id -ne 1) { $allP1 = $false } }
Check "secretaire liste patient_id=1 + noms presents" ($allP1 -and $r.Body.data.paiements[0].patient_nom -and $r.Body.data.paiements[0].encaisse_par_nom) "total=$($r.Body.data.total) encaisse_par_nom=$($r.Body.data.paiements[0].encaisse_par_nom)"
$r = Call-Api GET "/paiements?statut=partiel" $null $adminToken
$allPartiel = $true; foreach ($x in $r.Body.data.paiements) { if ($x.statut -ne "partiel") { $allPartiel = $false } }
Check "filtre statut=partiel" ($allPartiel) "total=$($r.Body.data.total)"

$r = Call-Api GET "/paiements/$pPartielId" $null $patient1Token
Check "patient1 detail paiement C6 (patient3) -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/paiements/$pPartielId" $null $alamiToken
Check "alami detail paiement de sa consultation -> 200" ($r.Status -eq 200) "got $($r.Status)"
$r = Call-Api GET "/paiements/$pPartielId" $null $benaniToken
Check "benani detail paiement alami -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Call-Api GET "/me/paiements" $null $patient2Token
$onlyP2 = $true; foreach ($x in $r.Body.data.paiements) { if ($x.patient_id -ne 2) { $onlyP2 = $false } }
Check "GET /me/paiements patient2: uniquement les siens" ($onlyP2 -and $r.Body.data.total -ge 2) "total=$($r.Body.data.total)"
$r = Call-Api GET "/me/paiements" $null $secretaireToken
Check "GET /me/paiements secretaire -> 403" ($r.Status -eq 403) "got $($r.Status)"

Write-Host "`n=== STATS guards ==="
$r = Call-Api GET "/stats/overview" $null $patient1Token; Check "patient overview -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/stats/overview" $null $alamiToken; Check "medecin overview -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/stats/overview" $null $secretaireToken; Check "secretaire overview -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/stats/overview"; Check "sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/stats/medecin" $null $adminToken; Check "admin sur /stats/medecin -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/stats/medecin" $null $patient1Token; Check "patient sur /stats/medecin -> 403" ($r.Status -eq 403) "got $($r.Status)"

Write-Host "`n=== STATS overview vs SQL direct ==="
$sqlPatients = [int](SqlScalar2 "SELECT COUNT(*) FROM patients;")
$sqlMedActifs = [int](SqlScalar2 "SELECT COUNT(*) FROM medecins m INNER JOIN users u ON u.id=m.user_id WHERE u.actif=1;")
$sqlRdvToday = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut<>'annule' AND DATE(date_debut)=CURDATE();")
$sqlRdvMonth = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut<>'annule' AND DATE_FORMAT(date_debut,'%Y-%m')=DATE_FORMAT(NOW(),'%Y-%m');")
$sqlConsultMonth = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE DATE_FORMAT(date_consultation,'%Y-%m')=DATE_FORMAT(NOW(),'%Y-%m');")
$sqlRevMonth = [decimal](SqlScalar2 "SELECT COALESCE(SUM(montant),0) FROM paiements WHERE statut IN ('paye','partiel') AND DATE_FORMAT(date_paiement,'%Y-%m')=DATE_FORMAT(NOW(),'%Y-%m');")
$sqlRevPrevSamePeriod = [decimal](SqlScalar2 "SELECT COALESCE(SUM(montant),0) FROM paiements WHERE statut IN ('paye','partiel') AND date_paiement >= DATE_SUB(DATE_FORMAT(NOW(),'%Y-%m-01'), INTERVAL 1 MONTH) AND date_paiement < LEAST(DATE_ADD(DATE_SUB(DATE_FORMAT(NOW(),'%Y-%m-01'), INTERVAL 1 MONTH), INTERVAL DAY(NOW()) DAY), DATE_FORMAT(NOW(),'%Y-%m-01'));")
$sqlUnpaid = [decimal](SqlScalar2 "SELECT COALESCE(SUM(GREATEST(m.tarif_consultation - COALESCE((SELECT SUM(p.montant) FROM paiements p WHERE p.consultation_id=c.id AND p.statut IN ('paye','partiel')),0),0)),0) FROM consultations c INNER JOIN medecins m ON m.id=c.medecin_id;")
$sqlNewPatients = [int](SqlScalar2 "SELECT COUNT(*) FROM patients WHERE DATE_FORMAT(created_at,'%Y-%m')=DATE_FORMAT(NOW(),'%Y-%m');")

$r = Call-Api GET "/stats/overview" $null $adminToken
$o = $r.Body.data
Write-Host "overview: $($o | ConvertTo-Json -Compress)"
Check "total_patients == SQL" ($o.total_patients -eq $sqlPatients) "$($o.total_patients) vs $sqlPatients"
Check "total_medecins (actifs) == SQL" ($o.total_medecins -eq $sqlMedActifs) "$($o.total_medecins) vs $sqlMedActifs"
Check "rdv aujourd'hui == SQL (non annules)" ($o.rendez_vous_aujourdhui -eq $sqlRdvToday) "$($o.rendez_vous_aujourdhui) vs $sqlRdvToday"
Check "rdv ce mois == SQL" ($o.rendez_vous_ce_mois -eq $sqlRdvMonth) "$($o.rendez_vous_ce_mois) vs $sqlRdvMonth"
Check "consultations ce mois == SQL" ($o.consultations_ce_mois -eq $sqlConsultMonth) "$($o.consultations_ce_mois) vs $sqlConsultMonth ($sqlConsultMonth)"
Check "revenus ce mois == SQL" ([decimal]$o.revenus_ce_mois -eq $sqlRevMonth) "$($o.revenus_ce_mois) vs $sqlRevMonth"
Check "revenus mois precedent meme periode == SQL (1..jour du mois vs mois precedent)" ([decimal]$o.revenus_mois_precedent_meme_periode -eq $sqlRevPrevSamePeriod) "$($o.revenus_mois_precedent_meme_periode) vs $sqlRevPrevSamePeriod"
Check "revenus mois precedent meme periode numerique" ($o.revenus_mois_precedent_meme_periode -is [decimal] -or $o.revenus_mois_precedent_meme_periode -is [int] -or $o.revenus_mois_precedent_meme_periode -is [double]) "type=$($o.revenus_mois_precedent_meme_periode.GetType().Name) valeur=$($o.revenus_mois_precedent_meme_periode)"
Check "total impaye == SQL" ([decimal]$o.total_impaye -eq $sqlUnpaid) "$($o.total_impaye) vs $sqlUnpaid"
Check "nouveaux patients ce mois == SQL" ($o.nouveaux_patients_ce_mois -eq $sqlNewPatients) "$($o.nouveaux_patients_ce_mois) vs $sqlNewPatients"
Check "montants numeriques (pas des strings)" ($o.revenus_ce_mois -is [decimal] -or $o.revenus_ce_mois -is [int] -or $o.revenus_ce_mois -is [double]) "type=$($o.revenus_ce_mois.GetType().Name)"

Write-Host "`n=== REVENUS MENSUELS (trous remplis a 0) ==="
$r = Call-Api GET "/stats/revenus-mensuels?mois=4" $null $adminToken
$rev = $r.Body.data.revenus_mensuels
Write-Host "revenus4: $($rev | ConvertTo-Json -Compress)"
Check "4 entrees" ($rev.Count -eq 4) "count=$($rev.Count)"
$nowD = Get-Date
$expectKeys = @()
for ($i = 3; $i -ge 0; $i--) { $expectKeys += $nowD.AddMonths(-$i).ToString('yyyy-MM') }
$keysOk = $true
for ($i = 0; $i -lt 4; $i++) { if ($rev[$i].mois -ne $expectKeys[$i]) { $keysOk = $false } }
Check "cles chronologiques attendues" ($keysOk) "($($expectKeys -join ', '))"
$sqlM3 = [decimal](SqlScalar2 "SELECT COALESCE(SUM(montant),0) FROM paiements WHERE statut IN ('paye','partiel') AND DATE_FORMAT(date_paiement,'%Y-%m') = '$($expectKeys[0])';")
$sqlM2 = [decimal](SqlScalar2 "SELECT COALESCE(SUM(montant),0) FROM paiements WHERE statut IN ('paye','partiel') AND DATE_FORMAT(date_paiement,'%Y-%m') = '$($expectKeys[1])';")
$sqlM1 = [decimal](SqlScalar2 "SELECT COALESCE(SUM(montant),0) FROM paiements WHERE statut IN ('paye','partiel') AND DATE_FORMAT(date_paiement,'%Y-%m') = '$($expectKeys[2])';")
Check "M-3 == SQL" ([decimal]$rev[0].total -eq $sqlM3) "total=$($rev[0].total) vs $sqlM3"
Check "M-2 == SQL" ([decimal]$rev[1].total -eq $sqlM2) "total=$($rev[1].total) vs $sqlM2"
Check "M-1 == SQL (impayes exclus)" ([decimal]$rev[2].total -eq $sqlM1) "total=$($rev[2].total) vs $sqlM1"
Check "mois courant = SQL" ([decimal]$rev[3].total -eq $sqlRevMonth) "$($rev[3].total) vs $sqlRevMonth"
$r = Call-Api GET "/stats/revenus-mensuels" $null $adminToken
Check "defaut 12 mois, trous a 0" ($r.Body.data.revenus_mensuels.Count -eq 12 -and [decimal]$r.Body.data.revenus_mensuels[0].total -eq 0) "count=$($r.Body.data.revenus_mensuels.Count) first=$($r.Body.data.revenus_mensuels[0].mois)=$($r.Body.data.revenus_mensuels[0].total)"
$r = Call-Api GET "/stats/revenus-mensuels?mois=4" $null $alamiToken
Check "medecin revenus-mensuels -> 403" ($r.Status -eq 403) "got $($r.Status)"

Write-Host "`n=== CONSULTATIONS PAR MEDECIN / RDV PAR STATUT / PAR JOUR / TOP ==="
$sqlAlamiConsult = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE medecin_id=1;")
$sqlAlamiRev = [decimal](SqlScalar2 "SELECT COALESCE(SUM(p.montant),0) FROM paiements p INNER JOIN consultations c ON c.id=p.consultation_id WHERE c.medecin_id=1 AND p.statut IN ('paye','partiel');")
$r = Call-Api GET "/stats/consultations-par-medecin" $null $adminToken
$alamiRow = @($r.Body.data.medecins | Where-Object { $_.medecin_id -eq 1 })[0]
$benaniRow = @($r.Body.data.medecins | Where-Object { $_.medecin_id -eq 2 })[0]
Check "par-medecin alami consultations == SQL" ($alamiRow.consultations -eq $sqlAlamiConsult) "$($alamiRow.consultations) vs $sqlAlamiConsult"
Check "par-medecin alami revenue == SQL" ([decimal]$alamiRow.revenue -eq $sqlAlamiRev) "$($alamiRow.revenue) vs $sqlAlamiRev"
Check "par-medecin benani present (specialite)" ($benaniRow.specialite -eq ("M" + [char]233 + "decine g" + [char]233 + "n" + [char]233 + "rale")) "benani consults=$($benaniRow.consultations) revenue=$($benaniRow.revenue) specialite=$($benaniRow.specialite)"

$monthStart = (Get-Date).ToString('yyyy-MM-01')
$r = Call-Api GET "/stats/consultations-par-medecin?date_debut=$monthStart" $null $adminToken
$alamiMonthRow = @($r.Body.data.medecins | Where-Object { $_.medecin_id -eq 1 })[0]
$sqlAlamiMonth = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE medecin_id=1 AND DATE_FORMAT(date_consultation,'%Y-%m')=DATE_FORMAT(NOW(),'%Y-%m');")
Check "par-medecin filtre mois courant (alami)" ($alamiMonthRow.consultations -eq $sqlAlamiMonth) "$($alamiMonthRow.consultations) vs $sqlAlamiMonth"

$r = Call-Api GET "/stats/rdv-par-statut" $null $adminToken
$map = @{}; foreach ($x in $r.Body.data.rdv_par_statut) { $map[$x.statut] = $x.total }
Check "rdv-par-statut: 5 statuts presents" ($r.Body.data.rdv_par_statut.Count -eq 5) "count=$($r.Body.data.rdv_par_statut.Count)"
$cntConfirme = $map['confirme']; $cntAnnule = $map['annule']; $cntAbsent = $map['absent']
$statutsOk = $true; $statutDetail = ""
foreach ($sKey in @('en_attente','confirme','annule','termine','absent')) {
    $sqlN = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut = '$sKey';")
    $apiN = [int]$map[$sKey]
    if ($apiN -ne $sqlN) { $statutsOk = $false }
    $statutDetail += "$sKey=$apiN/$sqlN "
}
Check "rdv-par-statut: comptes == SQL (zeros inclus)" $statutsOk $statutDetail
$sqlConfirme = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut='confirme';")
Check "rdv-par-statut confirme == SQL" ($map["confirme"] -eq $sqlConfirme) "$($map['confirme']) vs $sqlConfirme"

$r = Call-Api GET "/stats/rdv-par-jour?jours=7" $null $adminToken
$perDay = $r.Body.data.rdv_par_jour
$todayEntry = @($perDay | Where-Object { $_.date -eq (Get-Date).ToString('yyyy-MM-dd') })[0]
Check "rdv-par-jour: 7 jours, aujourd'hui == SQL (non annules)" ($perDay.Count -eq 7 -and $todayEntry.total -eq $sqlRdvToday) "today=$($todayEntry.total) vs $sqlRdvToday"
$yesterdayKey = (Get-Date).AddDays(-1).ToString('yyyy-MM-dd')
$sqlHier = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut <> 'annule' AND DATE(date_debut) = '$yesterdayKey';")
Check "rdv-par-jour: hier == SQL" ($perDay[$perDay.Count - 2].total -eq $sqlHier) "hier=$($perDay[$perDay.Count - 2].date)=$($perDay[$perDay.Count - 2].total) vs $sqlHier"

$r = Call-Api GET "/stats/top-specialites" $null $adminToken
$sqlTopSpec = SqlScalar2 "SELECT s.nom FROM specialites s LEFT JOIN medecins m ON m.specialite_id = s.id LEFT JOIN consultations c ON c.medecin_id = m.id GROUP BY s.id, s.nom ORDER BY COUNT(c.id) DESC, s.nom ASC LIMIT 1;"
Check "top-specialites: tete == SQL" ($r.Body.data.specialites[0].specialite -eq $sqlTopSpec -and $r.Body.data.specialites[0].consultations -ge $r.Body.data.specialites[1].consultations) "top=$($r.Body.data.specialites[0].specialite)=$($r.Body.data.specialites[0].consultations) vs SQL=$sqlTopSpec"

Write-Host "`n=== STATS MEDECIN (light, scope propre) ==="
$r = Call-Api GET "/stats/medecin" $null $alamiToken
$ms = $r.Body.data
$sqlAlamiRdvToday = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE medecin_id=1 AND statut<>'annule' AND DATE(date_debut)=CURDATE();")
$sqlAlamiPatientsMonth = [int](SqlScalar2 "SELECT COUNT(DISTINCT patient_id) FROM consultations WHERE medecin_id=1 AND DATE_FORMAT(date_consultation,'%Y-%m')=DATE_FORMAT(NOW(),'%Y-%m');")
Write-Host "medecin stats: $($ms | ConvertTo-Json -Compress)"
Check "alami rdv aujourd'hui == SQL" ($ms.rendez_vous_aujourdhui -eq $sqlAlamiRdvToday) "$($ms.rendez_vous_aujourdhui) vs $sqlAlamiRdvToday"
Check "alami consultations ce mois == SQL" ($ms.consultations_ce_mois -eq $sqlAlamiMonth) "$($ms.consultations_ce_mois) vs $sqlAlamiMonth"
Check "alami patients vus ce mois == SQL" ($ms.patients_vus_ce_mois -eq $sqlAlamiPatientsMonth) "$($ms.patients_vus_ce_mois) vs $sqlAlamiPatientsMonth"
$r = Call-Api GET "/stats/medecin" $null $benaniToken
Check "benani stats medecin_id=2 (pas celles d'alami)" ($r.Body.data.medecin_id -eq 2) "medecin_id=$($r.Body.data.medecin_id)"

Write-Host "`n=== STATS PERIODE + FREQUENTATION (vs SQL direct) ==="
$r = Call-Api GET "/stats/periode?date_debut=2026-01-01&date_fin=2026-01-31" $null $patient1Token; Check "patient periode -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/stats/periode?date_debut=2026-01-01&date_fin=2026-01-31" $null $alamiToken; Check "medecin periode -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/stats/periode?date_debut=2026-01-01&date_fin=2026-01-31" $null $secretaireToken; Check "secretaire periode -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/stats/periode?date_debut=2026-01-01&date_fin=2026-01-31"; Check "sans token periode -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/stats/periode?date_debut=2026-01-01" $null $adminToken; Check "periode sans date_fin -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api GET "/stats/periode?date_debut=2026-02-01&date_fin=2026-01-01" $null $adminToken; Check "periode debut>fin -> 400" ($r.Status -eq 400) "got $($r.Status)"
$r = Call-Api GET "/stats/frequentation?date_debut=2026-01-01&date_fin=2026-01-31" $null $patient1Token; Check "patient frequentation -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/stats/frequentation?date_debut=2026-01-01&date_fin=2026-01-31" $null $secretaireToken; Check "secretaire frequentation -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/stats/frequentation?date_debut=2026-01-01&date_fin=2026-01-31"; Check "sans token frequentation -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/stats/frequentation" $null $adminToken; Check "frequentation sans dates -> 400" ($r.Status -eq 400) "got $($r.Status)"

$nowD0 = Get-Date
$pStartD = [datetime]::new($nowD0.Year, $nowD0.Month, 1).AddMonths(-1)
$pEndD = $nowD0.Date
$pStart = $pStartD.ToString('yyyy-MM-dd'); $pEnd = $pEndD.ToString('yyyy-MM-dd')
$lenDays = ($pEndD - $pStartD).Days + 1
$prevStartD = $pStartD.AddDays(-$lenDays)
$curStartW = "$pStart 00:00:00"; $curEndW = "$pEnd 23:59:59"
$prevStartW = $prevStartD.ToString('yyyy-MM-dd') + ' 00:00:00'
$prevEndExclW = "$pStart 00:00:00"
Write-Host "fenetre test: $curStartW -> $curEndW (precedente: $prevStartW -> <$prevEndExclW)"

$r = Call-Api GET "/stats/periode?date_debut=$pStart&date_fin=$pEnd" $null $adminToken
$pc = $r.Body.data.periode_actuelle; $pp = $r.Body.data.periode_precedente
$sqlCurRev = [decimal](SqlScalar2 "SELECT COALESCE(SUM(montant),0) FROM paiements WHERE statut IN ('paye','partiel') AND date_paiement >= '$curStartW' AND date_paiement <= '$curEndW';")
$sqlCurCons = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE date_consultation >= '$curStartW' AND date_consultation <= '$curEndW';")
$sqlCurPat = [int](SqlScalar2 "SELECT COUNT(*) FROM patients WHERE created_at >= '$curStartW' AND created_at <= '$curEndW';")
$sqlCurRdv = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE date_debut >= '$curStartW' AND date_debut <= '$curEndW';")
$sqlCurTerm = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut='termine' AND date_debut >= '$curStartW' AND date_debut <= '$curEndW';")
$sqlCurAbs = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut='absent' AND date_debut >= '$curStartW' AND date_debut <= '$curEndW';")
$sqlCurAnn = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut='annule' AND date_debut >= '$curStartW' AND date_debut <= '$curEndW';")
Check "periode actuelle revenus == SQL" ([decimal]$pc.revenus -eq $sqlCurRev) "$($pc.revenus) vs $sqlCurRev"
Check "periode actuelle consultations == SQL" ($pc.consultations -eq $sqlCurCons) "$($pc.consultations) vs $sqlCurCons"
Check "periode actuelle nouveaux_patients == SQL" ($pc.nouveaux_patients -eq $sqlCurPat) "$($pc.nouveaux_patients) vs $sqlCurPat"
Check "periode actuelle rdv_total == SQL (tous statuts)" ($pc.rdv_total -eq $sqlCurRdv) "$($pc.rdv_total) vs $sqlCurRdv"
Check "periode actuelle rdv_termines == SQL" ($pc.rdv_termines -eq $sqlCurTerm) "$($pc.rdv_termines) vs $sqlCurTerm"
Check "periode actuelle rdv_absents == SQL" ($pc.rdv_absents -eq $sqlCurAbs) "$($pc.rdv_absents) vs $sqlCurAbs"
Check "periode actuelle rdv_annules == SQL" ($pc.rdv_annules -eq $sqlCurAnn) "$($pc.rdv_annules) vs $sqlCurAnn"

$sqlPrevRev = [decimal](SqlScalar2 "SELECT COALESCE(SUM(montant),0) FROM paiements WHERE statut IN ('paye','partiel') AND date_paiement >= '$prevStartW' AND date_paiement < '$prevEndExclW';")
$sqlPrevCons = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE date_consultation >= '$prevStartW' AND date_consultation < '$prevEndExclW';")
$sqlPrevPat = [int](SqlScalar2 "SELECT COUNT(*) FROM patients WHERE created_at >= '$prevStartW' AND created_at < '$prevEndExclW';")
$sqlPrevRdv = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE date_debut >= '$prevStartW' AND date_debut < '$prevEndExclW';")
$sqlPrevTerm = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut='termine' AND date_debut >= '$prevStartW' AND date_debut < '$prevEndExclW';")
$sqlPrevAbs = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut='absent' AND date_debut >= '$prevStartW' AND date_debut < '$prevEndExclW';")
$sqlPrevAnn = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut='annule' AND date_debut >= '$prevStartW' AND date_debut < '$prevEndExclW';")
Check "periode precedente revenus == SQL" ([decimal]$pp.revenus -eq $sqlPrevRev) "$($pp.revenus) vs $sqlPrevRev"
Check "periode precedente consultations == SQL" ($pp.consultations -eq $sqlPrevCons) "$($pp.consultations) vs $sqlPrevCons"
Check "periode precedente nouveaux_patients == SQL" ($pp.nouveaux_patients -eq $sqlPrevPat) "$($pp.nouveaux_patients) vs $sqlPrevPat"
Check "periode precedente rdv_total == SQL" ($pp.rdv_total -eq $sqlPrevRdv) "$($pp.rdv_total) vs $sqlPrevRdv"
Check "periode precedente rdv_termines == SQL" ($pp.rdv_termines -eq $sqlPrevTerm) "$($pp.rdv_termines) vs $sqlPrevTerm"
Check "periode precedente rdv_absents == SQL" ($pp.rdv_absents -eq $sqlPrevAbs) "$($pp.rdv_absents) vs $sqlPrevAbs"
Check "periode precedente rdv_annules == SQL" ($pp.rdv_annules -eq $sqlPrevAnn) "$($pp.rdv_annules) vs $sqlPrevAnn"
Check "periode bornes precedente correctes" ($r.Body.data.bornes.precedente.date_debut -eq $prevStartW -and $r.Body.data.bornes.actuelle.date_debut -eq $curStartW) "prev=$($r.Body.data.bornes.precedente.date_debut) cur=$($r.Body.data.bornes.actuelle.date_debut)"

$r = Call-Api GET "/stats/frequentation?date_debut=$pStart&date_fin=$pEnd" $null $adminToken
$fq = $r.Body.data
$sqlFreqSum = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut <> 'annule' AND date_debut >= '$curStartW' AND date_debut <= '$curEndW' AND HOUR(date_debut) BETWEEN 8 AND 17;")
$apiFreqSum = 0; foreach ($x in $fq.frequentation) { $apiFreqSum += [int]$x.total }
Check "frequentation: 70 cellules denses, heures 8..17" ($fq.frequentation.Count -eq 70 -and $fq.heures.Count -eq 10 -and $fq.heures[0] -eq 8 -and $fq.heures[9] -eq 17) "count=$($fq.frequentation.Count)"
Check "frequentation somme == SQL (non annules, 8-17h)" ($apiFreqSum -eq $sqlFreqSum) "$apiFreqSum vs $sqlFreqSum"
$todayIdx = (([int]$nowD0.DayOfWeek + 6) % 7)
foreach ($cellCase in @(@($todayIdx, 9), @($todayIdx, 10), @(0, 8))) {
    $cj = [int]$cellCase[0]; $ch = [int]$cellCase[1]
    $apiCell = @($fq.frequentation | Where-Object { $_.jour -eq $cj -and $_.heure -eq $ch })[0]
    $sqlCell = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut <> 'annule' AND WEEKDAY(date_debut)=$cj AND HOUR(date_debut)=$ch AND date_debut >= '$curStartW' AND date_debut <= '$curEndW';")
    Check "frequentation cellule jour=$cj heure=$ch == SQL" ($apiCell.total -eq $sqlCell -and $apiCell.jour_nom) "$($apiCell.total) vs $sqlCell ($($apiCell.jour_nom))"
}

Write-Host "`n=== A-ENCAISSER (secretaire: champs non medicaux uniquement) ==="
$r = Call-Api GET "/paiements/a-encaisser?page=1&limit=5" $null $secretaireToken
$rawAEnc = $r.Body | ConvertTo-Json -Depth 6
Check "a-encaisser secretaire -> 200" ($r.Status -eq 200) "got $($r.Status)"
Check "a-encaisser: aucun champ medical" ($rawAEnc -notmatch "diagnostic|symptomes|traitement|tension|poids|taille|temperature" -and $rawAEnc -notmatch '"notes"') ""
$firstAEnc = $r.Body.data.a_encaisser[0]
Check "a-encaisser: champs requis presents" ($firstAEnc.consultation_id -and $firstAEnc.patient.cin -and $firstAEnc.medecin.specialite -and $null -ne $firstAEnc.tarif -and $null -ne $firstAEnc.reste_a_payer) "reste=$($firstAEnc.reste_a_payer)"
Check "a-encaisser: statut calcule coercent" ($firstAEnc.reste_a_payer -gt 0 -and @('impaye','partiel') -contains $firstAEnc.statut_calcule) "statut=$($firstAEnc.statut_calcule)"
$sortedOk = $true
$itemsAEnc = $r.Body.data.a_encaisser
for ($i = 1; $i -lt $itemsAEnc.Count; $i++) { if ($itemsAEnc[$i].date_consultation -lt $itemsAEnc[$i-1].date_consultation) { $sortedOk = $false } }
Check "a-encaisser: trie par date croissante" ($sortedOk) ""
$r = Call-Api GET "/paiements/a-encaisser?search=AB123456" $null $secretaireToken
$allCin = $true; foreach ($x in $r.Body.data.a_encaisser) { if ($x.patient.cin -ne "AB123456") { $allCin = $false } }
Check "a-encaisser: recherche CIN AB123456" ($allCin -and $r.Body.data.total -ge 1) "total=$($r.Body.data.total)"
$r = Call-Api GET "/paiements/a-encaisser" $null $alamiToken
Check "a-encaisser medecin -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/paiements/a-encaisser" $null $patient1Token
Check "a-encaisser patient -> 403" ($r.Status -eq 403) "got $($r.Status)"

Write-Host "`n=== RECEPTION RESUME (secretaire/admin, champs non medicaux) ==="
$r = Call-Api GET "/reception/resume" $null $null
Check "reception sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/reception/resume" $null $alamiToken
Check "reception medecin -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/reception/resume" $null $patient1Token
Check "reception patient -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/reception/resume" $null $adminToken
Check "reception admin -> 200" ($r.Status -eq 200) "got $($r.Status)"
$r = Call-Api GET "/reception/resume" $null $secretaireToken
$rec = $r.Body.data
$rawRec = $r.Body | ConvertTo-Json -Depth 8
Check "reception secretaire -> 200 avec les 5 blocs" ($r.Status -eq 200 -and $null -ne $rec.aujourdhui -and $null -ne $rec.compteurs -and $null -ne $rec.demain_a_confirmer -and $null -ne $rec.caisse -and $null -ne $rec.a_encaisser) ""
Check "reception: aucun champ medical" ($rawRec -notmatch "diagnostic|symptomes|traitement|tension|poids_kg|taille_cm|temperature" -and $rawRec -notmatch '"notes"') ""

$sqlRdvTotal = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE DATE(date_debut) = CURDATE() AND statut <> 'annule';")
$sqlTermines = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE DATE(date_debut) = CURDATE() AND statut = 'termine';")
$sqlAbsents = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE DATE(date_debut) = CURDATE() AND statut = 'absent';")
$sqlRestants = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE DATE(date_debut) = CURDATE() AND statut IN ('en_attente', 'confirme') AND date_fin > NOW();")
$sqlAConfirmer = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE statut = 'en_attente' AND date_fin > NOW() AND statut <> 'annule';")
$sqlAConfirmerDemain = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE DATE(date_debut) = DATE_ADD(CURDATE(), INTERVAL 1 DAY) AND statut = 'en_attente';")
$sqlDemainTotal = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE DATE(date_debut) = DATE_ADD(CURDATE(), INTERVAL 1 DAY) AND statut <> 'annule';")
Check "reception compteurs rdv_total/termines/absents == SQL" ([int]$rec.compteurs.rdv_total -eq $sqlRdvTotal -and [int]$rec.compteurs.termines -eq $sqlTermines -and [int]$rec.compteurs.absents -eq $sqlAbsents) "api=$($rec.compteurs.rdv_total)/$($rec.compteurs.termines)/$($rec.compteurs.absents) sql=$sqlRdvTotal/$sqlTermines/$sqlAbsents"
Check "reception compteurs restants == SQL" ([int]$rec.compteurs.restants -eq $sqlRestants) "api=$($rec.compteurs.restants) sql=$sqlRestants"
Check "reception compteurs a_confirmer/a_confirmer_demain/demain_total == SQL" ([int]$rec.compteurs.a_confirmer -eq $sqlAConfirmer -and [int]$rec.compteurs.a_confirmer_demain -eq $sqlAConfirmerDemain -and [int]$rec.compteurs.demain_total -eq $sqlDemainTotal) "api=$($rec.compteurs.a_confirmer)/$($rec.compteurs.a_confirmer_demain)/$($rec.compteurs.demain_total) sql=$sqlAConfirmer/$sqlAConfirmerDemain/$sqlDemainTotal"

$todayStr = (SqlScalar2 "SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d');")
$tomorrowStr = (SqlScalar2 "SELECT DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '%Y-%m-%d');")
$aujOk = ($rec.aujourdhui.Count -eq [int]$rec.compteurs.rdv_total)
$prevDebut = ""
foreach ($x in $rec.aujourdhui) {
    if ([string]$x.date_debut -notlike "$todayStr*") { $aujOk = $false }
    if ($x.statut -eq "annule") { $aujOk = $false }
    if ([string]$x.date_debut -lt $prevDebut) { $aujOk = $false }
    $prevDebut = [string]$x.date_debut
    if (-not $x.patient.telephone -and $x.patient.nom) { }
    if ($x.statut -eq "termine" -and $null -ne $x.consultation_id) {
        if ($null -eq $x.reste_a_payer) { $aujOk = $false }
    } elseif ($x.statut -ne "termine") {
        if ($null -ne $x.reste_a_payer) { $aujOk = $false }
    }
}
Check "reception aujourdhui: count == rdv_total, journee, trie, annules exclus, reste (termine+consultation uniquement)" $aujOk "count=$($rec.aujourdhui.Count) total=$($rec.compteurs.rdv_total)"

$demOk = ($rec.demain_a_confirmer.Count -le 8 -and $rec.demain_a_confirmer.Count -le [int]$rec.compteurs.a_confirmer_demain)
foreach ($x in $rec.demain_a_confirmer) { if ([string]$x.date_debut -notlike "$tomorrowStr*") { $demOk = $false } }
Check "reception demain_a_confirmer: <=8, demain uniquement" $demOk "count=$($rec.demain_a_confirmer.Count)"

# Consistency with the shared source of truth /paiements/resume.
$r2 = Call-Api GET "/paiements/resume" $null $secretaireToken
$res2 = $r2.Body.data
Check "reception a_encaisser.nb/total == /paiements/resume" ([int]$rec.a_encaisser.nb -eq [int]$res2.nb_dossiers_a_solder -and [decimal]$rec.a_encaisser.total -eq [decimal]$res2.total_a_encaisser) "api=$($rec.a_encaisser.nb)/$($rec.a_encaisser.total) resume=$($res2.nb_dossiers_a_solder)/$($res2.total_a_encaisser)"
Check "reception a_encaisser.nb_plus_90j == resume anciennete sup_90j" ([int]$rec.a_encaisser.nb_plus_90j -eq [int]$res2.anciennete.sup_90j.count) "api=$($rec.a_encaisser.nb_plus_90j) resume=$($res2.anciennete.sup_90j.count)"
Check "reception caisse == resume (encaisse du jour + nb paiements)" ([decimal]$rec.caisse.encaisse_aujourdhui -eq [decimal]$res2.encaisse_aujourdhui -and [int]$rec.caisse.nb_paiements -eq [int]$res2.nb_paiements_aujourdhui) "api=$($rec.caisse.encaisse_aujourdhui)/$($rec.caisse.nb_paiements) resume=$($res2.encaisse_aujourdhui)/$($res2.nb_paiements_aujourdhui)"
$modesSum = [decimal]$rec.caisse.par_mode.especes + [decimal]$rec.caisse.par_mode.carte + [decimal]$rec.caisse.par_mode.cheque + [decimal]$rec.caisse.par_mode.virement + [decimal]$rec.caisse.par_mode.mutuelle
Check "reception caisse par_mode: somme des 5 modes == encaisse_aujourdhui" ($modesSum -eq [decimal]$rec.caisse.encaisse_aujourdhui) "somme=$modesSum"

$listeOk = ($rec.a_encaisser.liste.Count -le 6)
$prevKey = ""
foreach ($x in $rec.a_encaisser.liste) {
    if ([decimal]$x.reste_a_payer -le 0) { $listeOk = $false }
    if (@('impaye','partiel') -notcontains $x.statut_calcule) { $listeOk = $false }
    $isToday = if ([string]$x.date_consultation -like "$todayStr*") { "0" } else { "1" }
    $key = "$isToday|$($x.date_consultation)"
    if ($key -lt $prevKey) { $listeOk = $false }
    $prevKey = $key
}
Check "reception a_encaisser.liste: <=6, reste>0, aujourd'hui d'abord puis anciennete" $listeOk "count=$($rec.a_encaisser.liste.Count)"

Write-Host "`n=== SUMMARY: PASS=$script:Pass FAIL=$script:Fail ==="
