# Patients module test script (PowerShell).
# Prereqs: MySQL running, DB seeded (npm run seed), backend running (npm start).
# Creates consultation/ordonnance/rendez_vous fixtures for patient1 directly
# in SQL (those modules are not built yet) and deletes previous fixtures first,
# so the script can be re-run. Restart the backend if login limiter (10/15min) hits.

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

function Has-Prop($Obj, $Name) {
    return $Obj.PSObject.Properties.Name -contains $Name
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

Write-Host "`n=== FIXTURES (consultation + ordonnance + RDV futur pour patient1) ==="
& $MySql -h localhost -P 3306 -u root -e "
USE clinique_db;
DELETE FROM ordonnances WHERE numero = 'ORD-2026-900001';
DELETE FROM consultations WHERE diagnostic = 'Diagnostic test patients module';
DELETE FROM rendez_vous WHERE motif = 'RDV test patients module';
INSERT INTO consultations (rendez_vous_id, patient_id, medecin_id, date_consultation, symptomes, diagnostic, traitement, tension, poids_kg, taille_cm, temperature, notes)
VALUES (NULL, 1, 1, DATE_SUB(NOW(), INTERVAL 2 DAY), 'Symptomes test patients', 'Diagnostic test patients module', 'Traitement test', '120/80', 70.5, 175, 37.2, 'Notes secretes test');
SET @cid = LAST_INSERT_ID();
INSERT INTO ordonnances (numero, consultation_id, date_ordonnance, remarques) VALUES ('ORD-2026-900001', @cid, NOW(), 'Remarques test');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (1, 1, DATE_ADD(NOW(), INTERVAL 7 DAY), DATE_ADD(NOW(), INTERVAL 7 DAY) + INTERVAL 30 MINUTE, 'RDV test patients module', 'confirme');
"

Write-Host "`n=== SETUP TOKENS ==="
$adminToken = (Login "admin@clinique.ma").Body.data.token
$secretaireToken = (Login "secretaire@clinique.ma").Body.data.token
$medecinToken = (Login "dr.alami@clinique.ma").Body.data.token
$patientToken = (Login "patient1@test.ma").Body.data.token
Check "tokens admin/secretaire/medecin/patient" ($adminToken -and $secretaireToken -and $medecinToken -and $patientToken) ""

Write-Host "`n=== LISTE PATIENTS ==="
$r = Call-Api GET "/patients"; Check "GET liste sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/patients" $null $patientToken; Check "GET liste patient -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Call-Api GET "/patients?page=1&limit=2" $null $secretaireToken
Check "pagination + total" ($r.Body.data.total -ge 3 -and $r.Body.data.patients.Count -eq 2 -and $r.Body.data.totalPages -ge 2) "total=$($r.Body.data.total)"

$r = Call-Api GET "/patients?search=AB123456" $null $adminToken
Check "search par CIN -> 1 (patient1)" ($r.Body.data.total -eq 1 -and $r.Body.data.patients[0].id -eq 1) "total=$($r.Body.data.total)"
Check "has_account=true pour patient1" ($r.Body.data.patients[0].has_account -eq $true) "has_account=$($r.Body.data.patients[0].has_account)"

$r = Call-Api GET "/patients?search=0611111111" $null $adminToken
Check "search par telephone -> 1 (patient1)" ($r.Body.data.total -eq 1 -and $r.Body.data.patients[0].id -eq 1) "total=$($r.Body.data.total)"

$r = Call-Api GET "/patients?groupe_sanguin=O%2B" $null $adminToken
$onlyO = $true; foreach ($p in $r.Body.data.patients) { if ($p.groupe_sanguin -ne "O+") { $onlyO = $false } }
Check "filtre groupe_sanguin=O+" ($onlyO -and $r.Body.data.total -ge 1) "total=$($r.Body.data.total)"

Write-Host "`n=== LISTE : compte_statut / derniere_visite / tris / filtre compte (vs SQL direct) ==="
& $MySql -h localhost -P 3306 -u root -e "
USE clinique_db;
DELETE FROM rendez_vous WHERE motif = 'Fixture derniere visite';
DELETE FROM patients WHERE cin = 'DTEST1';
DELETE FROM users WHERE email = 'desactive@test.ma';
INSERT INTO users (nom, prenom, email, password_hash, role, telephone, actif) VALUES ('Desactive', 'Test', 'desactive@test.ma', 'x', 'patient', '0699999999', 0);
SET @uid = LAST_INSERT_ID();
INSERT INTO patients (user_id, cin, nom, prenom, telephone) VALUES (@uid, 'DTEST1', 'Desactive', 'Test', '0699999999');
INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut)
VALUES (1, 1, '2026-11-12 10:00:00', '2026-11-12 10:30:00', 'Fixture derniere visite', 'termine');
"
$r = Call-Api GET "/patients?search=DTEST1" $null $adminToken
Check "compte desactive (fixture SQL) -> compte_statut=desactive + has_account" ($r.Body.data.patients[0].compte_statut -eq "desactive" -and $r.Body.data.patients[0].has_account -eq $true) "statut=$($r.Body.data.patients[0].compte_statut)"
$r = Call-Api GET "/patients?search=AB123456" $null $adminToken
$sqlP1Compte = SqlScalar2 "SELECT CASE WHEN p.user_id IS NULL THEN 'aucun' WHEN u.actif=1 THEN 'actif' ELSE 'desactive' END FROM patients p LEFT JOIN users u ON u.id=p.user_id WHERE p.id=1;"
Check "patient1 compte_statut == SQL" ($r.Body.data.patients[0].compte_statut -eq $sqlP1Compte) "$($r.Body.data.patients[0].compte_statut) vs $sqlP1Compte"
$sqlP1Dv = SqlScalar2 "SELECT DATE_FORMAT(MAX(date_debut),'%Y-%m-%d') FROM rendez_vous WHERE patient_id=1 AND statut='termine';"
Check "patient1 derniere_visite == SQL MAX(termine)" ($r.Body.data.patients[0].derniere_visite -eq $sqlP1Dv) "$($r.Body.data.patients[0].derniere_visite) vs $sqlP1Dv"

$r = Call-Api GET "/patients?page=1&limit=100" $null $adminToken
$allRowsOk = $true; $allDvOk = $true; $allDetail = ""
foreach ($p in $r.Body.data.patients) {
    $sqlC = SqlScalar2 "SELECT CASE WHEN p.user_id IS NULL THEN 'aucun' WHEN u.actif=1 THEN 'actif' ELSE 'desactive' END FROM patients p LEFT JOIN users u ON u.id=p.user_id WHERE p.id=$($p.id);"
    if ($p.compte_statut -ne $sqlC) { $allRowsOk = $false; $allDetail += "compte#$($p.id):$($p.compte_statut)/$sqlC " }
    if ($p.has_account -ne ($p.compte_statut -ne "aucun")) { $allRowsOk = $false; $allDetail += "has_account#$($p.id) " }
    $sqlDv = SqlScalar2 "SELECT DATE_FORMAT(MAX(date_debut),'%Y-%m-%d') FROM rendez_vous WHERE patient_id=$($p.id) AND statut='termine';"
    $apiDv = $p.derniere_visite; if ($null -eq $apiDv) { $apiDv = "NULL" }
    if ($apiDv -ne $sqlDv) { $allDvOk = $false; $allDetail += "dv#$($p.id):$apiDv/$sqlDv " }
}
Check "tous les patients: compte_statut + has_account == SQL" $allRowsOk $allDetail
Check "tous les patients: derniere_visite == SQL MAX(termine)" $allDvOk $allDetail

function ApiIds($Path) {
    $resp = Call-Api GET $Path $null $adminToken
    return (@($resp.Body.data.patients | ForEach-Object { [string]$_.id }) -join ',')
}
function SqlIds($Query) {
    $out = & $MySql -h localhost -P 3306 -u root -N -e "USE clinique_db; $Query"
    $lines = @($out | Where-Object { $_ -match '\S' })
    return ($lines -join ',')
}
Check "tri=nom asc == SQL (nom, prenom)" ((ApiIds "/patients?page=1&limit=100&tri=nom&ordre=asc") -eq (SqlIds "SELECT id FROM patients ORDER BY nom ASC, prenom ASC, id ASC;")) ""
Check "tri=nom desc == SQL" ((ApiIds "/patients?page=1&limit=100&tri=nom&ordre=desc") -eq (SqlIds "SELECT id FROM patients ORDER BY nom DESC, prenom DESC, id ASC;")) ""
Check "tri=age asc == SQL (date_naissance DESC)" ((ApiIds "/patients?page=1&limit=100&tri=age&ordre=asc") -eq (SqlIds "SELECT id FROM patients ORDER BY date_naissance DESC, nom ASC, prenom ASC, id ASC;")) ""
Check "tri=age desc == SQL (date_naissance ASC)" ((ApiIds "/patients?page=1&limit=100&tri=age&ordre=desc") -eq (SqlIds "SELECT id FROM patients ORDER BY date_naissance ASC, nom ASC, prenom ASC, id ASC;")) ""
Check "tri=groupe_sanguin asc == SQL" ((ApiIds "/patients?page=1&limit=100&tri=groupe_sanguin&ordre=asc") -eq (SqlIds "SELECT id FROM patients ORDER BY groupe_sanguin ASC, nom ASC, prenom ASC, id ASC;")) ""
$sqlDvOrder = "SELECT p.id FROM patients p ORDER BY ((SELECT MAX(r.date_debut) FROM rendez_vous r WHERE r.patient_id=p.id AND r.statut='termine') IS NULL) ASC, (SELECT MAX(r.date_debut) FROM rendez_vous r WHERE r.patient_id=p.id AND r.statut='termine') DESC, p.nom ASC, p.prenom ASC, p.id ASC;"
Check "tri=derniere_visite desc == SQL (nulls last)" ((ApiIds "/patients?page=1&limit=100&tri=derniere_visite&ordre=desc") -eq (SqlIds $sqlDvOrder)) ""
Check "tri invalide -> 400" ((Call-Api GET "/patients?tri=evil" $null $adminToken).Status -eq 400) ""
Check "ordre invalide -> 400" ((Call-Api GET "/patients?tri=nom&ordre=evil" $null $adminToken).Status -eq 400) ""

$r = Call-Api GET "/patients?page=1&limit=100&compte=aucun" $null $adminToken
$sqlAucun = [int](SqlScalar2 "SELECT COUNT(*) FROM patients p LEFT JOIN users u ON u.id=p.user_id WHERE p.user_id IS NULL;")
$allAucun = $true; foreach ($p in $r.Body.data.patients) { if ($p.compte_statut -ne "aucun") { $allAucun = $false } }
Check "filtre compte=aucun == SQL" ($allAucun -and $r.Body.data.total -eq $sqlAucun) "total=$($r.Body.data.total) vs $sqlAucun"
$r = Call-Api GET "/patients?page=1&limit=100&compte=desactive" $null $adminToken
$allDes = $true; foreach ($p in $r.Body.data.patients) { if ($p.compte_statut -ne "desactive") { $allDes = $false } }
Check "filtre compte=desactive (fixture presente)" ($allDes -and $r.Body.data.total -ge 1) "total=$($r.Body.data.total)"
Check "compte invalide -> 400" ((Call-Api GET "/patients?compte=evil" $null $adminToken).Status -eq 400) ""

$r = Call-Api GET "/patients?page=1&limit=5" $null $secretaireToken
$rawSecList = $r.Body | ConvertTo-Json -Depth 6
Check "secretaire liste: aucun champ medical" ($rawSecList -notmatch "allergies|antecedents|diagnostic|symptomes|traitement|tension|poids|taille|temperature" -and $rawSecList -notmatch '"notes"') ""
Check "secretaire liste: derniere_visite + compte_statut presents" ($null -ne $r.Body.data.patients[0].PSObject.Properties['derniere_visite'] -and $r.Body.data.patients[0].compte_statut -in @("actif","desactive","aucun")) "statut=$($r.Body.data.patients[0].compte_statut) dv=$($r.Body.data.patients[0].derniere_visite)"

Write-Host "`n=== CREATION PATIENT (sans compte) ==="
$r = Call-Api POST "/patients" @{ nom="Test"; prenom="SansCompte"; telephone="0633333333" } $patientToken
Check "POST patient (role patient) -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api POST "/patients" @{ nom="Test"; prenom="SansCompte"; telephone="0633333333" } $medecinToken
Check "POST patient (role medecin) -> 403" ($r.Status -eq 403) "got $($r.Status)"

$newCin = "ZZ$Suffix"
$newPhone = "06" + (Get-Random -Minimum 10000000 -Maximum 99999999)
$r = Call-Api POST "/patients" @{
    nom="Nouveau"; prenom="SansCompte"; telephone=$newPhone; cin=$newCin
    date_naissance="2010-06-15"; sexe="femme"; adresse="Rue test"; groupe_sanguin="A-"
    allergies="Pollen"; antecedents="Aucun"; mutuelle="Mutuelle test"
} $secretaireToken
$newPatientId = $r.Body.data.patient.id
Check "POST secretaire -> 201 sans compte" ($r.Status -eq 200 -and $newPatientId -and $r.Body.data.patient.has_account -eq $false -and $null -eq $r.Body.data.patient.user_id) "id=$newPatientId"

$r = Call-Api POST "/patients" @{ nom="Doublon"; prenom="Cin"; telephone="0644444444"; cin=$newCin } $adminToken
Check "POST CIN en double -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

$r = Call-Api POST "/patients" @{ nom="Sans"; prenom="Telephone" } $adminToken
Check "POST sans telephone -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

Write-Host "`n=== DETAIL PATIENT + VISIBILITE MEDICALE ==="
$r = Call-Api GET "/patients/1" $null $secretaireToken
$secPatient = $r.Body.data.patient
$secConsult = $r.Body.data.consultations[0]
Check "secretaire: allergies/antecedents caches" (-not (Has-Prop $secPatient "allergies") -and -not (Has-Prop $secPatient "antecedents")) ""
Check "secretaire: diagnostic/symptomes/notes caches" (-not (Has-Prop $secConsult "diagnostic") -and -not (Has-Prop $secConsult "symptomes") -and -not (Has-Prop $secConsult "notes")) ""
Check "secretaire: date/medecin/specialite/has_ordonnance visibles" ($secConsult.has_ordonnance -eq $true -and $secConsult.specialite -eq "Cardiologie" -and $secConsult.medecin -match "Alami") "has_ordonnance=$($secConsult.has_ordonnance) medecin=$($secConsult.medecin)"
Check "secretaire: RDV futur present" ($r.Body.data.upcoming_rendez_vous.Count -ge 1 -and $r.Body.data.rendez_vous[0].motif -eq "RDV test patients module") "count=$($r.Body.data.upcoming_rendez_vous.Count)"

$r = Call-Api GET "/patients/1" $null $medecinToken
Check "medecin: diagnostic visible" ($r.Body.data.consultations[0].diagnostic -eq "Diagnostic test patients module") $r.Body.data.consultations[0].diagnostic
Check "medecin: symptomes visibles" ($r.Body.data.consultations[0].symptomes -eq "Symptomes test patients") ""
Check "medecin: allergies visibles (Penicilline)" ($r.Body.data.patient.allergies -eq "Penicilline") $r.Body.data.patient.allergies
Check "age calcule present" ($r.Body.data.patient.age -ge 35) "age=$($r.Body.data.patient.age)"
Check "consultation: medecin + specialite + has_ordonnance" ($r.Body.data.consultations[0].medecin -match "Alami" -and $r.Body.data.consultations[0].specialite -eq "Cardiologie" -and $r.Body.data.consultations[0].has_ordonnance -eq $true) ""

$r = Call-Api GET "/patients/$newPatientId" $null $secretaireToken
Check "secretaire detail nouveau patient: allergies cachees malgre valeur Pollen" (-not (Has-Prop $r.Body.data.patient "allergies")) ""

$r = Call-Api GET "/patients/2" $null $patientToken
Check "patient1 lit patient2 -> 403" ($r.Status -eq 403) "got $($r.Status) $($r.Body.message)"
$r = Call-Api GET "/patients/1" $null $patientToken
Check "patient1 lit /patients/1 (soi-meme) -> 403 aussi" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api GET "/patients/999999" $null $adminToken
Check "detail inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"

Write-Host "`n=== PUT /patients/:id (stripping par role) ==="
$r = Call-Api PUT "/patients/1" @{ allergies="Allergie modifiee medecin"; cin="HACKED123"; nom="Hacke" } $medecinToken
Check "medecin PUT -> 200" ($r.Status -eq 200) "got $($r.Status)"
$r = Call-Api GET "/patients/1" $null $adminToken
Check "medecin: allergies changees" ($r.Body.data.patient.allergies -eq "Allergie modifiee medecin") $r.Body.data.patient.allergies
Check "medecin: CIN inchange (AB123456)" ($r.Body.data.patient.cin -eq "AB123456") $r.Body.data.patient.cin
Check "medecin: nom inchange (Berrada)" ($r.Body.data.patient.nom -eq "Berrada") $r.Body.data.patient.nom

$r = Call-Api PUT "/patients/1" @{ cin="SEC99999"; telephone="0622222222"; allergies="HACK SEC" } $secretaireToken
Check "secretaire PUT -> 200" ($r.Status -eq 200) "got $($r.Status)"
$r = Call-Api GET "/patients/1" $null $adminToken
Check "secretaire: CIN (champ identite) modifiable" ($r.Body.data.patient.cin -eq "SEC99999") $r.Body.data.patient.cin
Check "secretaire: telephone change" ($r.Body.data.patient.telephone -eq "0622222222") $r.Body.data.patient.telephone
Check "secretaire: allergies inchangees (pas HACK SEC)" ($r.Body.data.patient.allergies -eq "Allergie modifiee medecin") $r.Body.data.patient.allergies
# restore telephone
$r = Call-Api PUT "/patients/1" @{ telephone="0611111111" } $adminToken
Check "admin PUT telephone restaure -> 200" ($r.Body.data.patient.telephone -eq "0611111111") ""

$r = Call-Api PUT "/patients/1" @{ cin="CD789012" } $adminToken
Check "admin PUT CIN en double -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PUT "/patients/999999" @{ nom="Xyz" } $adminToken
Check "PUT inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Call-Api PUT "/patients/1" @{ nom="X" } $patientToken
Check "PUT patient role -> 403" ($r.Status -eq 403) "got $($r.Status)"

Write-Host "`n=== PATCH /patients/:id/lier-compte ==="
$r = Call-Api PATCH "/patients/1/lier-compte" @{ user_id = 5 } $adminToken
Check "lier patient deja lie -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PATCH "/patients/$newPatientId/lier-compte" @{ user_id = 1 } $adminToken
Check "lier user role admin -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api PATCH "/patients/$newPatientId/lier-compte" @{ user_id = 999999 } $adminToken
Check "lier user inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Call-Api PATCH "/patients/$newPatientId/lier-compte" @{ user_id = 6 } $secretaireToken
Check "lier secretaire -> 403" ($r.Status -eq 403) "got $($r.Status)"

$lieEmail = "lie$Suffix@test.ma"
$out = & $MySql -h localhost -P 3306 -u root -N -e "USE clinique_db; INSERT INTO users (nom, prenom, email, password_hash, role, telephone) SELECT 'Lie', 'Compte', '$lieEmail', password_hash, 'patient', '0655555555' FROM users WHERE email = 'patient1@test.ma'; SELECT LAST_INSERT_ID();"
$lieUserId = [int](($out | Where-Object { $_ -match '^\d+$' } | Select-Object -Last 1))
Check "fixture user patient non lie cree" ($lieUserId -gt 0) "user_id=$lieUserId"

$r = Call-Api PATCH "/patients/$newPatientId/lier-compte" @{ user_id = $lieUserId } $adminToken
Check "lier compte -> 200 has_account=true" ($r.Status -eq 200 -and $r.Body.data.patient.has_account -eq $true -and $r.Body.data.patient.user_id -eq $lieUserId) "got $($r.Status)"
$r = Call-Api PATCH "/patients/$newPatientId/lier-compte" @{ user_id = $lieUserId } $adminToken
Check "re-lier -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

Write-Host "`n=== SELF-SERVICE /api/me ==="
$r = Call-Api GET "/me/dossier"; Check "dossier sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/me/dossier" $null $medecinToken; Check "dossier medecin -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Call-Api GET "/me/dossier" $null $patientToken
Check "dossier patient1 -> 200, patient id=1" ($r.Status -eq 200 -and $r.Body.data.patient.id -eq 1) ""
Check "dossier: consultations avec diagnostic" ($r.Body.data.consultations[0].diagnostic -eq "Diagnostic test patients module") ""
Check "dossier: ordonnances contient ORD-2026-900001" (@($r.Body.data.ordonnances | Where-Object { $_.numero -eq "ORD-2026-900001" }).Count -eq 1) "count=$($r.Body.data.ordonnances.Count)"
Check "dossier: RDV futur present" ($r.Body.data.upcoming_rendez_vous.Count -ge 1) "count=$($r.Body.data.upcoming_rendez_vous.Count)"

$r = Call-Api PUT "/me/profile" @{ telephone="0698765432"; adresse="Nouvelle adresse test"; mutuelle="NewMutuelle"; allergies="HACK" } $patientToken
Check "PUT /me/profile -> 200 champs autorises" ($r.Body.data.patient.telephone -eq "0698765432" -and $r.Body.data.patient.adresse -eq "Nouvelle adresse test" -and $r.Body.data.patient.mutuelle -eq "NewMutuelle") "got $($r.Status)"
Check "PUT /me/profile: allergies strippees" ($r.Body.data.patient.allergies -eq "Allergie modifiee medecin") $r.Body.data.patient.allergies

$r = Call-Api PUT "/me/profile" @{ telephone="0611111111" } $medecinToken
Check "PUT /me/profile medecin -> 403" ($r.Status -eq 403) "got $($r.Status)"

Write-Host "`n=== AUCUN DELETE ==="
$r = Call-Api DELETE "/patients/1" $null $adminToken
Check "DELETE /patients/1 -> 404 (route inexistante)" ($r.Status -eq 404) "got $($r.Status)"

Write-Host "`n=== ME ACCUEIL (patient uniquement, aucun champ medical) ==="
foreach ($case in @(
    @{ name = "admin"; token = $adminToken },
    @{ name = "secretaire"; token = $secretaireToken },
    @{ name = "medecin"; token = $medecinToken }
)) {
    $r = Call-Api GET "/me/accueil" $null $case.token
    Check "GET /me/accueil $($case.name) -> 403" ($r.Status -eq 403) "got $($r.Status)"
}
$r = Call-Api GET "/me/accueil" $null $null
Check "GET /me/accueil sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"

$patient2Token = (Login "patient2@test.ma").Body.data.token
Check "token patient2 pour isolation" ([bool]$patient2Token) ""

$r = Call-Api GET "/me/accueil" $null $patientToken
$acc = $r.Body.data
$rawAcc = $r.Body | ConvertTo-Json -Depth 8
Check "accueil patient1 -> 200 blocs presents" ($r.Status -eq 200 -and (Has-Prop $acc "prochain_rdv") -and (Has-Prop $acc "derniere_visite") -and (Has-Prop $acc "ordonnances_recentes") -and (Has-Prop $acc "consultations_recentes") -and (Has-Prop $acc "solde") -and (Has-Prop $acc "medecins_habituels") -and (Has-Prop $acc "fiche_sante")) ""
Check "accueil: aucun diagnostic/symptomes/traitement/notes/constantes" ($rawAcc -notmatch "diagnostic|symptomes|traitement|tension|poids_kg|taille_cm|temperature" -and $rawAcc -notmatch '"notes"') ""

# Prochain RDV + compteur vs SQL direct.
$sqlProchainId = SqlScalar2 "SELECT IFNULL(id, 'NULL') FROM rendez_vous WHERE patient_id = 1 AND statut IN ('en_attente', 'confirme') AND date_debut >= NOW() ORDER BY date_debut ASC, id ASC LIMIT 1;"
$sqlRdvAVenir = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE patient_id = 1 AND statut IN ('en_attente', 'confirme') AND date_debut >= NOW();")
$apiProchainId = if ($null -eq $acc.prochain_rdv) { "NULL" } else { [string]$acc.prochain_rdv.id }
Check "accueil prochain_rdv.id == SQL" ($apiProchainId -eq $sqlProchainId) "api=$apiProchainId sql=$sqlProchainId"
Check "accueil rdv_a_venir == SQL" ([int]$acc.rdv_a_venir -eq $sqlRdvAVenir) "api=$($acc.rdv_a_venir) sql=$sqlRdvAVenir"
if ($null -ne $acc.prochain_rdv) {
    $sqlPeutAnnuler = SqlScalar2 "SELECT IF(date_debut > DATE_ADD(NOW(), INTERVAL 2 HOUR), '1', '0') FROM rendez_vous WHERE id = $($acc.prochain_rdv.id);"
    Check "accueil prochain peut_annuler == regle >2h (SQL)" ([string][int]$acc.prochain_rdv.peut_annuler -eq $sqlPeutAnnuler) "api=$($acc.prochain_rdv.peut_annuler) sql=$sqlPeutAnnuler"
    Check "accueil prochain medecin complet" ($acc.prochain_rdv.medecin.id -and $acc.prochain_rdv.medecin.nom -and $null -ne $acc.prochain_rdv.medecin.tarif_consultation) "medecin=$($acc.prochain_rdv.medecin.prenom) $($acc.prochain_rdv.medecin.nom)"
}

# Derniere visite vs SQL.
$sqlDerniere = SqlScalar2 "SELECT IFNULL(DATE_FORMAT(MAX(date_consultation), '%Y-%m-%dT%T'), 'NULL') FROM consultations WHERE patient_id = 1;"
$apiDerniere = if ($null -eq $acc.derniere_visite) { "NULL" } else { [string]$acc.derniere_visite.date }
Check "accueil derniere_visite.date == SQL MAX" ($apiDerniere -eq $sqlDerniere) "api=$apiDerniere sql=$sqlDerniere"

# Totaux et listes recentes vs SQL + /me/dossier.
$sqlOrdTotal = [int](SqlScalar2 "SELECT COUNT(*) FROM ordonnances o INNER JOIN consultations c ON c.id = o.consultation_id WHERE c.patient_id = 1;")
$sqlConsTotal = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE patient_id = 1;")
$sqlOrdIds = SqlScalar2 "SELECT IFNULL(GROUP_CONCAT(o.id ORDER BY o.date_ordonnance DESC, o.id DESC SEPARATOR ','), '') FROM (SELECT o2.id, o2.date_ordonnance FROM ordonnances o2 INNER JOIN consultations c2 ON c2.id = o2.consultation_id WHERE c2.patient_id = 1 ORDER BY o2.date_ordonnance DESC, o2.id DESC LIMIT 3) o;"
$apiOrdIds = (@($acc.ordonnances_recentes.ordonnances | ForEach-Object { [string]$_.id }) -join ",")
Check "accueil ordonnances total == SQL" ([int]$acc.ordonnances_recentes.total -eq $sqlOrdTotal) "api=$($acc.ordonnances_recentes.total) sql=$sqlOrdTotal"
Check "accueil ordonnances recentes (ids ordonnes) == SQL" ($apiOrdIds -eq $sqlOrdIds) "api=$apiOrdIds sql=$sqlOrdIds"
Check "accueil consultations total == SQL" ([int]$acc.consultations_recentes.total -eq $sqlConsTotal) "api=$($acc.consultations_recentes.total) sql=$sqlConsTotal"
Check "accueil consultations liste <= 3" ($acc.consultations_recentes.consultations.Count -le 3) "count=$($acc.consultations_recentes.consultations.Count)"

$rDossier = Call-Api GET "/me/dossier" $null $patientToken
Check "accueil compteurs == /me/dossier (consultations/ordonnances)" ([int]$acc.consultations_recentes.total -eq @($rDossier.Body.data.consultations).Count -and [int]$acc.ordonnances_recentes.total -eq @($rDossier.Body.data.ordonnances).Count) "cons api=$($acc.consultations_recentes.total) dossier=$(@($rDossier.Body.data.consultations).Count) ord api=$($acc.ordonnances_recentes.total) dossier=$(@($rDossier.Body.data.ordonnances).Count)"
if ($null -ne $acc.prochain_rdv) {
    Check "accueil prochain == dossier upcoming[0]" ([int]$acc.prochain_rdv.id -eq [int]@($rDossier.Body.data.upcoming_rendez_vous)[0].id) "api=$($acc.prochain_rdv.id) dossier=$(@($rDossier.Body.data.upcoming_rendez_vous)[0].id)"
}

# Solde vs SQL direct (meme formule que /consultations/:id/solde) et vs cet endpoint.
$sqlReste = [decimal](SqlScalar2 "SELECT COALESCE(SUM(reste), 0) FROM (SELECT (m.tarif_consultation - (SELECT COALESCE(SUM(p.montant), 0) FROM paiements p WHERE p.consultation_id = c.id AND p.statut IN ('paye', 'partiel'))) AS reste FROM consultations c INNER JOIN medecins m ON m.id = c.medecin_id WHERE c.patient_id = 1) sub WHERE sub.reste > 0;")
$sqlNbDossiers = [int](SqlScalar2 "SELECT COUNT(*) FROM (SELECT (m.tarif_consultation - (SELECT COALESCE(SUM(p.montant), 0) FROM paiements p WHERE p.consultation_id = c.id AND p.statut IN ('paye', 'partiel'))) AS reste FROM consultations c INNER JOIN medecins m ON m.id = c.medecin_id WHERE c.patient_id = 1) sub WHERE sub.reste > 0;")
Check "accueil solde reste_total/nb_dossiers == SQL" ([decimal]$acc.solde.reste_total -eq $sqlReste -and [int]$acc.solde.nb_dossiers -eq $sqlNbDossiers) "api=$($acc.solde.reste_total)/$($acc.solde.nb_dossiers) sql=$sqlReste/$sqlNbDossiers"
$soldeOk = ($acc.solde.liste.Count -le 3)
$prevSoldeDate = ""
foreach ($x in $acc.solde.liste) {
    if ([decimal]$x.reste_a_payer -le 0) { $soldeOk = $false }
    if ([string]$x.date_consultation -lt $prevSoldeDate) { $soldeOk = $false }
    $prevSoldeDate = [string]$x.date_consultation
}
Check "accueil solde liste: <=3, reste>0, plus anciennes d'abord" $soldeOk "count=$($acc.solde.liste.Count)"
if ($acc.solde.liste.Count -ge 1) {
    $firstSolde = $acc.solde.liste[0]
    $rSolde = Call-Api GET "/consultations/$($firstSolde.consultation_id)/solde" $null $patientToken
    Check "accueil solde liste[0] == GET /consultations/:id/solde" ($rSolde.Status -eq 200 -and [decimal]$rSolde.Body.data.reste_a_payer -eq [decimal]$firstSolde.reste_a_payer) "accueil=$($firstSolde.reste_a_payer) solde=$($rSolde.Body.data.reste_a_payer)"
    $sqlOwner = SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE id = $($firstSolde.consultation_id) AND patient_id = 1;"
    Check "accueil solde liste[0] appartient a patient1 (SQL)" ([int]$sqlOwner -eq 1) "owner=$sqlOwner"
}

# Medecins habituels: actifs uniquement, deja consultes, prochain creneau coherent.
$habOk = ($acc.medecins_habituels.Count -le 3)
foreach ($h in $acc.medecins_habituels) {
    $sqlActif = SqlScalar2 "SELECT u.actif FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.id = $($h.id);"
    if ([int]$sqlActif -ne 1) { $habOk = $false }
    $sqlVu = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE patient_id = 1 AND medecin_id = $($h.id);")
    if ($sqlVu -lt 1) { $habOk = $false }
}
Check "accueil medecins_habituels: <=3, actifs, deja consultes (SQL)" $habOk "count=$($acc.medecins_habituels.Count)"
if ($acc.medecins_habituels.Count -ge 1) {
    $h0 = $acc.medecins_habituels[0]
    $expectedSlot = $null
    for ($d = 0; $d -lt 14 -and $null -eq $expectedSlot; $d++) {
        $dayStr = (SqlScalar2 "SELECT DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL $d DAY), '%Y-%m-%d');")
        $rCr = Call-Api GET "/medecins/$($h0.id)/creneaux?date=$dayStr" $null $patientToken
        if ($rCr.Status -eq 200 -and @($rCr.Body.data.creneaux).Count -gt 0) { $expectedSlot = [string]@($rCr.Body.data.creneaux)[0].date_debut }
    }
    $apiSlot = if ($null -eq $h0.prochain_creneau_libre) { $null } else { [string]$h0.prochain_creneau_libre }
    Check "accueil habituel[0] prochain_creneau_libre == /creneaux 14j" ($apiSlot -eq $expectedSlot) "api=$apiSlot attendu=$expectedSlot"
}

# Fiche sante vs SQL.
$sqlFiche = SqlScalar2 "SELECT CONCAT(IFNULL(telephone, ''), '|', IFNULL(adresse, ''), '|', IFNULL(mutuelle, '')) FROM patients WHERE id = 1;"
$ficheParts = $sqlFiche -split '\|'
$expectedMissing = @()
if ($ficheParts[0].Trim() -eq "") { $expectedMissing += "telephone" }
if ($ficheParts[1].Trim() -eq "") { $expectedMissing += "adresse" }
if ($ficheParts[2].Trim() -eq "") { $expectedMissing += "mutuelle" }
Check "accueil fiche_sante.champs_manquants == SQL" ((@($acc.fiche_sante.champs_manquants) -join ",") -eq ($expectedMissing -join ",")) "api=$(@($acc.fiche_sante.champs_manquants) -join ',') sql=$($expectedMissing -join ',')"

# Isolation: le token patient2 ne montre que les donnees de patient2.
$r2 = Call-Api GET "/me/accueil" $null $patient2Token
$acc2 = $r2.Body.data
$sqlReste2 = [decimal](SqlScalar2 "SELECT COALESCE(SUM(reste), 0) FROM (SELECT (m.tarif_consultation - (SELECT COALESCE(SUM(p.montant), 0) FROM paiements p WHERE p.consultation_id = c.id AND p.statut IN ('paye', 'partiel'))) AS reste FROM consultations c INNER JOIN medecins m ON m.id = c.medecin_id WHERE c.patient_id = 2) sub WHERE sub.reste > 0;")
Check "accueil patient2: solde == SQL patient2 (pas patient1)" ([decimal]$acc2.solde.reste_total -eq $sqlReste2) "api=$($acc2.solde.reste_total) sql2=$sqlReste2 sql1=$sqlReste"
$isoOk = $true
foreach ($x in $acc2.solde.liste) {
    $owner = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE id = $($x.consultation_id) AND patient_id = 2;")
    if ($owner -ne 1) { $isoOk = $false }
}
foreach ($x in $acc2.ordonnances_recentes.ordonnances) {
    $owner = [int](SqlScalar2 "SELECT COUNT(*) FROM ordonnances o INNER JOIN consultations c ON c.id = o.consultation_id WHERE o.id = $($x.id) AND c.patient_id = 2;")
    if ($owner -ne 1) { $isoOk = $false }
}
if ($null -ne $acc2.prochain_rdv) {
    $owner = [int](SqlScalar2 "SELECT COUNT(*) FROM rendez_vous WHERE id = $($acc2.prochain_rdv.id) AND patient_id = 2;")
    if ($owner -ne 1) { $isoOk = $false }
}
Check "accueil patient2: aucune donnee patient1 (SQL owner)" $isoOk ""

Write-Host "`n=== RESERVATION (specialites + medecins, patient uniquement) ==="
foreach ($case in @(
    @{ name = "admin"; token = $adminToken },
    @{ name = "secretaire"; token = $secretaireToken },
    @{ name = "medecin"; token = $medecinToken }
)) {
    $r = Call-Api GET "/reservation/specialites" $null $case.token
    Check "GET /reservation/specialites $($case.name) -> 403" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api GET "/reservation/medecins" $null $case.token
    Check "GET /reservation/medecins $($case.name) -> 403" ($r.Status -eq 403) "got $($r.Status)"
}
$r = Call-Api GET "/reservation/specialites" $null $null
Check "GET /reservation/specialites sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"

$r = Call-Api GET "/reservation/specialites" $null $patientToken
$specs = $r.Body.data.specialites
$rawSpecs = $r.Body | ConvertTo-Json -Depth 8
Check "reservation specialites -> 200" ($r.Status -eq 200 -and $specs.Count -ge 1) "count=$($specs.Count)"
Check "reservation specialites: aucun champ medical" ($rawSpecs -notmatch "diagnostic|symptomes|traitement|tension|poids_kg|taille_cm|temperature" -and $rawSpecs -notmatch '"notes"') ""
$sqlSpecsCount = [int](SqlScalar2 "SELECT COUNT(DISTINCT s.id) FROM specialites s INNER JOIN medecins m ON m.specialite_id = s.id INNER JOIN users u ON u.id = m.user_id INNER JOIN horaires_medecin h ON h.medecin_id = m.id WHERE u.actif = 1;")
Check "reservation specialites count == SQL (actifs avec horaires)" ($specs.Count -eq $sqlSpecsCount) "api=$($specs.Count) sql=$sqlSpecsCount"
$specsOk = $true
foreach ($s in $specs) {
    $sqlNb = [int](SqlScalar2 "SELECT COUNT(DISTINCT m.id) FROM medecins m INNER JOIN users u ON u.id = m.user_id INNER JOIN horaires_medecin h ON h.medecin_id = m.id WHERE m.specialite_id = $($s.id) AND u.actif = 1;")
    if ([int]$s.nb_medecins -ne $sqlNb) { $specsOk = $false }
    if (@($s.medecins).Count -gt 3) { $specsOk = $false }
    if ($null -ne $s.tarif_min -and $null -ne $s.tarif_max -and [decimal]$s.tarif_min -gt [decimal]$s.tarif_max) { $specsOk = $false }
    if ([int]$s.nb_medecins -eq 1) {
        $sqlTarif = [decimal](SqlScalar2 "SELECT m.tarif_consultation FROM medecins m INNER JOIN users u ON u.id = m.user_id INNER JOIN horaires_medecin h ON h.medecin_id = m.id WHERE m.specialite_id = $($s.id) AND u.actif = 1 LIMIT 1;")
        if ([decimal]$s.tarif_min -ne $sqlTarif -or [decimal]$s.tarif_max -ne $sqlTarif) { $specsOk = $false }
        if (@($s.medecins)[0].id -eq $null) { $specsOk = $false }
    }
}
Check "reservation specialites: nb_medecins/tarif_min/tarif_max == SQL, medecins <=3" $specsOk ""
# Prochain creneau d'une specialite (nb<=3) == min des /creneaux de ses medecins.
$specSlot = @($specs | Where-Object { [int]$_.nb_medecins -le 3 })[0]
if ($specSlot) {
    $expectedSpecSlot = $null
    foreach ($mm in @($specSlot.medecins)) {
        for ($d = 0; $d -lt 14; $d++) {
            $dayStr = (SqlScalar2 "SELECT DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL $d DAY), '%Y-%m-%d');")
            $rCr = Call-Api GET "/medecins/$($mm.id)/creneaux?date=$dayStr" $null $patientToken
            if ($rCr.Status -eq 200 -and @($rCr.Body.data.creneaux).Count -gt 0) {
                $cand = [string]@($rCr.Body.data.creneaux)[0].date_debut
                if ($null -eq $expectedSpecSlot -or $cand -lt $expectedSpecSlot) { $expectedSpecSlot = $cand }
                break
            }
        }
    }
    Check "reservation specialite prochain_creneau_libre == min /creneaux" ([string]$specSlot.prochain_creneau_libre -eq [string]$expectedSpecSlot) "api=$($specSlot.prochain_creneau_libre) attendu=$expectedSpecSlot"
}

$r = Call-Api GET "/reservation/medecins" $null $patientToken
$medsRes = $r.Body.data.medecins
$rawMeds = $r.Body | ConvertTo-Json -Depth 8
Check "reservation medecins -> 200" ($r.Status -eq 200 -and $medsRes.Count -ge 1) "count=$($medsRes.Count)"
Check "reservation medecins: aucun champ medical" ($rawMeds -notmatch "diagnostic|symptomes|traitement|tension|poids_kg|taille_cm|temperature" -and $rawMeds -notmatch '"notes"') ""
$medsOk = $true
foreach ($m in $medsRes) {
    $sqlActif = SqlScalar2 "SELECT u.actif FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.id = $($m.id);"
    if ([int]$sqlActif -ne 1) { $medsOk = $false }
    $sqlHor = [int](SqlScalar2 "SELECT COUNT(*) FROM horaires_medecin WHERE medecin_id = $($m.id);")
    if ($sqlHor -lt 1) { $medsOk = $false }
    $sqlDeja1 = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE patient_id = 1 AND medecin_id = $($m.id);")
    if ([bool]$m.deja_consulte -ne ($sqlDeja1 -ge 1)) { $medsOk = $false }
}
Check "reservation medecins: actifs + horaires + deja_consulte patient1 == SQL" $medsOk ""
if (@($medsRes | Where-Object { $_.id -eq 1 }).Count -ge 1) {
    $m1 = @($medsRes | Where-Object { $_.id -eq 1 })[0]
    $expectedSlot1 = $null
    for ($d = 0; $d -lt 14 -and $null -eq $expectedSlot1; $d++) {
        $dayStr = (SqlScalar2 "SELECT DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL $d DAY), '%Y-%m-%d');")
        $rCr = Call-Api GET "/medecins/1/creneaux?date=$dayStr" $null $patientToken
        if ($rCr.Status -eq 200 -and @($rCr.Body.data.creneaux).Count -gt 0) { $expectedSlot1 = [string]@($rCr.Body.data.creneaux)[0].date_debut }
    }
    Check "reservation medecin1 prochain_creneau_libre == /creneaux 14j" ([string]$m1.prochain_creneau_libre -eq [string]$expectedSlot1) "api=$($m1.prochain_creneau_libre) attendu=$expectedSlot1"
}

# Filtre specialite_id + recherche q.
$firstSpecId = @($specs)[0].id
$r = Call-Api GET "/reservation/medecins?specialite_id=$firstSpecId" $null $patientToken
$filtOk = ($r.Status -eq 200 -and @($r.Body.data.medecins).Count -ge 1)
foreach ($m in $r.Body.data.medecins) { if ($null -ne $m.specialite -and [int]$m.specialite.id -ne [int]$firstSpecId) { $filtOk = $false } }
Check "reservation medecins?specialite_id filtre" $filtOk "count=$(@($r.Body.data.medecins).Count)"
$r = Call-Api GET "/reservation/medecins?q=Alami" $null $patientToken
$qOk = ($r.Status -eq 200 -and @($r.Body.data.medecins).Count -ge 1)
foreach ($m in $r.Body.data.medecins) {
    $hay = "$($m.prenom) $($m.nom) $($m.specialite.nom)".ToLower()
    if ($hay -notlike "*alami*") { $qOk = $false }
}
Check "reservation medecins?q=Alami recherche nom" $qOk "count=$(@($r.Body.data.medecins).Count)"

# deja_consulte ne fuite jamais l'historique d'un autre patient.
$r2 = Call-Api GET "/reservation/medecins" $null $patient2Token
$deja2Ok = $true
foreach ($m in $r2.Body.data.medecins) {
    $sqlDeja2 = [int](SqlScalar2 "SELECT COUNT(*) FROM consultations WHERE patient_id = 2 AND medecin_id = $($m.id);")
    if ([bool]$m.deja_consulte -ne ($sqlDeja2 -ge 1)) { $deja2Ok = $false }
}
Check "reservation medecins deja_consulte patient2 == SQL patient2 (pas patient1)" $deja2Ok ""

Write-Host "`n=== SUMMARY: PASS=$script:Pass FAIL=$script:Fail (suffix=$Suffix) ==="
