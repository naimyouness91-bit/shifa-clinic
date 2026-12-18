# Admin + Medecins test script (PowerShell).
# Prereqs: MySQL running, DB seeded (npm run seed), backend running (npm start).
# It creates a throwaway specialite / secretaire / medecin with unique suffixes,
# so it can be re-run without db:init. Restart the backend before re-running
# if you hit the login limiter (10 attempts / 15 min / IP, in-memory).
# Seeded logins (password Test1234!): admin@clinique.ma, secretaire@clinique.ma,
# dr.alami@clinique.ma, dr.benani@clinique.ma, patient1@test.ma ...

$Api = if ($env:TEST_API_URL) { $env:TEST_API_URL } else { "http://localhost:3000/api" }
$MySql = "C:\xampp_FN\mysql\bin\mysql.exe"
$Suffix = Get-Random -Minimum 100000 -Maximum 999999
$script:Pass = 0; $script:Fail = 0

function Sql-Scalar($Query) {
    $out = & $MySql -h localhost -P 3306 -u root -N -e "USE clinique_db; $Query"
    return (($out | Out-String).Trim())
}

function Expected-NextSlot($MedecinId, $Token) {
    for ($d = 0; $d -lt 14; $d++) {
        $date = (Get-Date).Date.AddDays($d).ToString("yyyy-MM-dd")
        $c = Call-Api GET "/medecins/$MedecinId/creneaux?date=$date" $null $Token
        if ($c.Status -eq 200 -and $c.Body.data.creneaux.Count -gt 0) {
            return $c.Body.data.creneaux[0].date_debut
        }
    }
    return $null
}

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

Write-Host "`n=== SETUP TOKENS ==="
$adminToken = (Login "admin@clinique.ma").Body.data.token
$adminId = (Login "admin@clinique.ma").Body.data.user.id
$patientToken = (Login "patient1@test.ma").Body.data.token
$secretaireToken = (Login "secretaire@clinique.ma").Body.data.token
$alamiToken = (Login "dr.alami@clinique.ma").Body.data.token
Check "tokens admin/patient/secretaire/medecin" ($adminToken -and $patientToken -and $secretaireToken -and $alamiToken) ""

Write-Host "`n=== SPECIALITES ==="
$r = Call-Api GET "/specialites"; Check "GET sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/specialites" $null $patientToken
Check "GET patient -> 200 (>=2)" ($r.Status -eq 200 -and $r.Body.data.specialites.Count -ge 2) "count=$($r.Body.data.specialites.Count)"
$cardioId = ($r.Body.data.specialites | Where-Object { $_.nom -eq "Cardiologie" })[0].id

$r = Call-Api POST "/specialites" @{ nom = "Pediatrie" } $patientToken
Check "POST patient -> 403" ($r.Status -eq 403) "got $($r.Status) $($r.Body.message)"

$r = Call-Api POST "/specialites" @{ nom = "Pediatrie"; description = "Sante des enfants" } $adminToken
$specId = $r.Body.data.specialite.id
Check "POST admin -> 201" ($r.Status -eq 200 -and $specId) "id=$specId"

$r = Call-Api POST "/specialites" @{ nom = "Cardiologie" } $adminToken
Check "POST doublon nom -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

$longDesc = ('a' * 201) -join ''
$r = Call-Api POST "/specialites" @{ nom = "DescLongue$Suffix"; description = $longDesc } $adminToken
Check "POST description > 200 -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PUT "/specialites/$specId" @{ nom = "Pediatrie $Suffix" } $patientToken
Check "PUT patient -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Call-Api PUT "/specialites/$specId" @{ nom = "Pediatrie $Suffix" } $adminToken
Check "PUT admin -> 200" ($r.Status -eq 200 -and $r.Body.data.specialite.nom -eq "Pediatrie $Suffix") $r.Body.data.specialite.nom

$r = Call-Api PUT "/specialites/999999" @{ nom = "Xyz" } $adminToken
Check "PUT inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"

$r = Call-Api DELETE "/specialites/$cardioId" $null $adminToken
Check "DELETE en usage -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

$r = Call-Api DELETE "/specialites/$specId" $null $patientToken
Check "DELETE patient -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Call-Api DELETE "/specialites/$specId" $null $adminToken
Check "DELETE admin (inutilisee) -> 200" ($r.Status -eq 200) "got $($r.Status)"

Write-Host "`n--- SPECIALITES: include=details (admin uniquement) ---"
$detailFields = @("medecins", "nb_medecins_actifs", "consultations_30j", "tarif_min", "tarif_max")
$r = Call-Api GET "/specialites?include=details" $null $adminToken
$specsDetails = $r.Body.data.specialites
$allFields = $specsDetails.Count -ge 2
$statsOk = $true
$medsOk = $true
$sqlMismatch = ""
foreach ($s in $specsDetails) {
    $names = $s.PSObject.Properties.Name
    foreach ($f in $detailFields) { if (-not ($names -contains $f)) { $allFields = $false } }
    $sqlDocs = @(Sql-Scalar "SELECT COUNT(*) FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.specialite_id = $($s.id)")
    $sqlAct = [int](Sql-Scalar "SELECT COUNT(*) FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.specialite_id = $($s.id) AND u.actif = 1")
    $sqlCons = [int](Sql-Scalar "SELECT COUNT(*) FROM consultations c INNER JOIN medecins m ON m.id = c.medecin_id WHERE m.specialite_id = $($s.id) AND c.date_consultation >= DATE_SUB(NOW(), INTERVAL 30 DAY)")
    $sqlMinRaw = Sql-Scalar "SELECT MIN(m.tarif_consultation) FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.specialite_id = $($s.id) AND u.actif = 1"
    $sqlMaxRaw = Sql-Scalar "SELECT MAX(m.tarif_consultation) FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.specialite_id = $($s.id) AND u.actif = 1"
    if ([int]$s.nb_medecins_actifs -ne $sqlAct) { $statsOk = $false; $sqlMismatch = "actifs $($s.nom): $($s.nb_medecins_actifs) != $sqlAct" }
    if ([int]$s.consultations_30j -ne $sqlCons) { $statsOk = $false; $sqlMismatch = "cons $($s.nom): $($s.consultations_30j) != $sqlCons" }
    if ($null -eq $s.tarif_min) {
        if ($sqlMinRaw -ne "NULL") { $statsOk = $false; $sqlMismatch = "min null $($s.nom) vs $sqlMinRaw" }
    } elseif ($sqlMinRaw -eq "NULL" -or [math]::Abs([double]$s.tarif_min - [double]$sqlMinRaw) -gt 0.001) {
        $statsOk = $false; $sqlMismatch = "min $($s.nom): $($s.tarif_min) != $sqlMinRaw"
    }
    if ($null -eq $s.tarif_max) {
        if ($sqlMaxRaw -ne "NULL") { $statsOk = $false; $sqlMismatch = "max null $($s.nom) vs $sqlMaxRaw" }
    } elseif ($sqlMaxRaw -eq "NULL" -or [math]::Abs([double]$s.tarif_max - [double]$sqlMaxRaw) -gt 0.001) {
        $statsOk = $false; $sqlMismatch = "max $($s.nom): $($s.tarif_max) != $sqlMaxRaw"
    }
    if (@($s.medecins).Count -ne [int]($sqlDocs[0])) { $medsOk = $false }
    foreach ($m in @($s.medecins)) {
        $mNames = $m.PSObject.Properties.Name
        if (-not ($mNames -contains "id" -and $mNames -contains "nom" -and $mNames -contains "prenom" -and $mNames -contains "actif")) { $medsOk = $false }
    }
}
Check "admin include=details: 5 champs presents sur toutes les specialites" ($r.Status -eq 200 -and $allFields) "count=$($specsDetails.Count)"
Check "admin include=details: stats == SQL direct (actifs, consultations 30j, tarif min/max)" ($statsOk) $sqlMismatch
Check "admin include=details: medecins [{id,nom,prenom,actif}] == SQL" ($medsOk) ""

$r = Call-Api GET "/specialites?include=details" $null $patientToken
$leakPatient = @($r.Body.data.specialites | Where-Object { $n = $_.PSObject.Properties.Name; ($n -contains "medecins" -or $n -contains "nb_medecins_actifs" -or $n -contains "consultations_30j" -or $n -contains "tarif_min" -or $n -contains "tarif_max") })
Check "include=details ignore pour patient (aucun champ detail)" ($r.Status -eq 200 -and $leakPatient.Count -eq 0) "leak=$($leakPatient.Count)"
$r = Call-Api GET "/specialites?include=details" $null $secretaireToken
$leakSecretaire = @($r.Body.data.specialites | Where-Object { $n = $_.PSObject.Properties.Name; ($n -contains "medecins" -or $n -contains "nb_medecins_actifs" -or $n -contains "consultations_30j" -or $n -contains "tarif_min" -or $n -contains "tarif_max") })
Check "include=details ignore pour secretaire (aucun champ detail)" ($r.Status -eq 200 -and $leakSecretaire.Count -eq 0) "leak=$($leakSecretaire.Count)"
$r = Call-Api GET "/specialites?include=details" $null $alamiToken
$leakMedecin = @($r.Body.data.specialites | Where-Object { $n = $_.PSObject.Properties.Name; ($n -contains "medecins" -or $n -contains "nb_medecins_actifs" -or $n -contains "consultations_30j" -or $n -contains "tarif_min" -or $n -contains "tarif_max") })
Check "include=details ignore pour medecin (aucun champ detail)" ($r.Status -eq 200 -and $leakMedecin.Count -eq 0) "leak=$($leakMedecin.Count)"
$r = Call-Api GET "/specialites?include=inconnu" $null $adminToken
Check "include invalide -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

# Specialite temporaire sans medecin: valeurs nulles/zero attendues.
$r = Call-Api POST "/specialites" @{ nom = "SansMedecin$Suffix"; description = "Specialite temporaire sans medecin." } $adminToken
$emptySpecId = $r.Body.data.specialite.id
$r = Call-Api GET "/specialites?include=details" $null $adminToken
$emptySpec = @($r.Body.data.specialites | Where-Object { $_.id -eq $emptySpecId })[0]
$emptyOk = $emptySpec -and @($emptySpec.medecins).Count -eq 0 -and $emptySpec.nb_medecins_actifs -eq 0 -and $emptySpec.consultations_30j -eq 0 -and $null -eq $emptySpec.tarif_min -and $null -eq $emptySpec.tarif_max
Check "details specialite sans medecin: 0 actifs, consultations 0, tarif min/max null" ($emptyOk) "id=$emptySpecId"
$r = Call-Api DELETE "/specialites/$emptySpecId" $null $adminToken
Check "DELETE specialite temporaire vide -> 200" ($r.Status -eq 200) "got $($r.Status)"

Write-Host "`n=== ADMIN USERS ==="
$r = Call-Api GET "/admin/users"; Check "GET users sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/admin/users" $null $patientToken; Check "GET users patient -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Call-Api GET "/admin/users?page=1&limit=2" $null $adminToken
$raw = $r.Body | ConvertTo-Json -Depth 6
Check "GET users pagination + total" ($r.Body.data.total -ge 7 -and $r.Body.data.users.Count -eq 2 -and $r.Body.data.totalPages -ge 2) "total=$($r.Body.data.total) page=$($r.Body.data.page)/$($r.Body.data.limit)"
Check "no password_hash in users list" ($raw -notmatch "password_hash") ""

$r = Call-Api GET "/admin/users?search=patient1@test.ma" $null $adminToken
Check "search email -> 1" ($r.Body.data.total -eq 1) "total=$($r.Body.data.total)"
$patient1Id = $r.Body.data.users[0].id

$r = Call-Api GET "/admin/users?role=patient" $null $adminToken
Check "filter role=patient" ($r.Body.data.total -ge 3 -and $r.Body.data.users[0].role -eq "patient") "total=$($r.Body.data.total)"

$r = Call-Api GET "/admin/users?actif=true" $null $adminToken
$allActif = $true; foreach ($u in $r.Body.data.users) { if (-not $u.actif) { $allActif = $false } }
Check "filter actif=true" ($allActif) "total=$($r.Body.data.total)"

$r = Call-Api POST "/admin/users" @{ nom="Refuse"; prenom="Medecin"; email="refusemed$Suffix@test.ma"; password="Test1234!"; role="medecin" } $adminToken
Check "create role=medecin refuse (400 + /api/medecins)" ($r.Status -eq 400 -and $r.Body.message -match "/api/medecins") "got $($r.Status) $($r.Body.message)"

$r = Call-Api POST "/admin/users" @{ nom="Refuse"; prenom="Patient"; email="refusepat$Suffix@test.ma"; password="Test1234!"; role="patient" } $adminToken
Check "create role=patient refuse (400 + /api/auth/register)" ($r.Status -eq 400 -and $r.Body.message -match "/api/auth/register") "got $($r.Status) $($r.Body.message)"

$sec2Email = "accueil$Suffix@clinique.ma"
$r = Call-Api POST "/admin/users" @{ nom="Accueil"; prenom="Deux"; email=$sec2Email; password="Test1234!"; role="secretaire"; telephone="0699999999" } $adminToken
$sec2Id = $r.Body.data.user.id
Check "create secretaire -> 201" ($r.Status -eq 200 -and $sec2Id -and $r.Body.data.user.role -eq "secretaire") "id=$sec2Id"

$r = Call-Api POST "/admin/users" @{ nom="Accueil"; prenom="Doublon"; email=$sec2Email; password="Test1234!"; role="secretaire" } $adminToken
Check "create duplicate email -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PUT "/admin/users/$sec2Id" @{ nom="AccueilModifie"; telephone="0688888888" } $adminToken
Check "PUT user -> 200" ($r.Body.data.user.nom -eq "AccueilModifie" -and $r.Body.data.user.telephone -eq "0688888888") ""

$r = Call-Api PUT "/admin/users/$sec2Id" @{ role="medecin" } $adminToken
Check "PUT role secretaire->medecin refuse 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PUT "/admin/users/$patient1Id" @{ role="admin" } $adminToken
Check "PUT role patient->admin refuse 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PUT "/admin/users/999999" @{ nom="Xyz" } $adminToken
Check "PUT user inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"

$r = Call-Api PATCH "/admin/users/$sec2Id/password" @{ password="Nouveau123!" } $adminToken
Check "PATCH password -> 200" ($r.Status -eq 200) "got $($r.Status)"
$loginNew = Login $sec2Email "Nouveau123!"
Check "login avec nouveau mot de passe -> 200" ($loginNew.Status -eq 200) "got $($loginNew.Status)"
$loginOld = Login $sec2Email "Test1234!"
Check "login avec ancien mot de passe -> 401" ($loginOld.Status -eq 401) "got $($loginOld.Status)"

$r = Call-Api PATCH "/admin/users/$adminId/actif" @{ actif = $false } $adminToken
Check "admin ne peut pas se desactiver -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PATCH "/admin/users/$sec2Id/actif" @{ actif = $false } $adminToken
Check "desactiver secretaire2 -> 200 actif=false" ($r.Status -eq 200 -and $r.Body.data.user.actif -eq $false) ""
$r = Call-Api PATCH "/admin/users/$sec2Id/actif" @{ actif = $true } $adminToken
Check "reactiver secretaire2 -> 200" ($r.Status -eq 200 -and $r.Body.data.user.actif -eq $true) ""

Write-Host "`n=== ADMIN USERS: COMPTEURS / FILTRES / LAST_LOGIN ==="
# 403 for secretaire / medecin / patient on list, compteurs and detail.
foreach ($case in @(
    @{ name = "secretaire"; token = $secretaireToken },
    @{ name = "medecin"; token = $alamiToken },
    @{ name = "patient"; token = $patientToken }
)) {
    $r = Call-Api GET "/admin/users" $null $case.token
    Check "GET users $($case.name) -> 403" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api GET "/admin/users/compteurs" $null $case.token
    Check "GET compteurs $($case.name) -> 403" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api GET "/admin/users/$patient1Id" $null $case.token
    Check "GET detail user $($case.name) -> 403" ($r.Status -eq 403) "got $($r.Status)"
}

# Compteurs: one aggregate query, every field checked against direct SQL.
$r = Call-Api GET "/admin/users/compteurs" $null $adminToken
$cnt = $r.Body.data
$sqlTotal = [int](Sql-Scalar "SELECT COUNT(*) FROM users")
$sqlAdmins = [int](Sql-Scalar "SELECT COUNT(*) FROM users WHERE role = 'admin'")
$sqlSecretaires = [int](Sql-Scalar "SELECT COUNT(*) FROM users WHERE role = 'secretaire'")
$sqlMedecins = [int](Sql-Scalar "SELECT COUNT(*) FROM users WHERE role = 'medecin'")
$sqlPatients = [int](Sql-Scalar "SELECT COUNT(*) FROM users WHERE role = 'patient'")
$sqlInactifs = [int](Sql-Scalar "SELECT COUNT(*) FROM users WHERE actif = 0")
$sqlEquipe = [int](Sql-Scalar "SELECT COUNT(*) FROM users WHERE role IN ('admin', 'secretaire', 'medecin')")
$sqlEquipeJamais = [int](Sql-Scalar "SELECT COUNT(*) FROM users WHERE last_login_at IS NULL AND role IN ('admin', 'secretaire', 'medecin')")
Check "compteurs total == SQL" ($r.Status -eq 200 -and [int]$cnt.total -eq $sqlTotal) "api=$($cnt.total) sql=$sqlTotal"
Check "compteurs admins/secretaires/medecins == SQL" ([int]$cnt.admins -eq $sqlAdmins -and [int]$cnt.secretaires -eq $sqlSecretaires -and [int]$cnt.medecins -eq $sqlMedecins) "api=$($cnt.admins)/$($cnt.secretaires)/$($cnt.medecins) sql=$sqlAdmins/$sqlSecretaires/$sqlMedecins"
Check "compteurs patients/inactifs == SQL" ([int]$cnt.patients -eq $sqlPatients -and [int]$cnt.inactifs -eq $sqlInactifs) "api=$($cnt.patients)/$($cnt.inactifs) sql=$sqlPatients/$sqlInactifs"
Check "compteurs equipe/equipe_jamais_connectes == SQL" ([int]$cnt.equipe -eq $sqlEquipe -and [int]$cnt.equipe_jamais_connectes -eq $sqlEquipeJamais) "api=$($cnt.equipe)/$($cnt.equipe_jamais_connectes) sql=$sqlEquipe/$sqlEquipeJamais"
$rawCnt = $r.Body | ConvertTo-Json -Depth 6
Check "no password_hash in compteurs" ($rawCnt -notmatch "password_hash") ""

# Groupe filters.
$r = Call-Api GET "/admin/users?groupe=equipe&limit=100" $null $adminToken
$notPatient = $true; foreach ($u in $r.Body.data.users) { if ($u.role -eq "patient") { $notPatient = $false } }
Check "groupe=equipe: total == compteurs.equipe, aucun patient" ([int]$r.Body.data.total -eq $sqlEquipe -and $notPatient) "total=$($r.Body.data.total) sql=$sqlEquipe"
$r = Call-Api GET "/admin/users?groupe=patients&limit=100" $null $adminToken
$onlyPatient = $true; foreach ($u in $r.Body.data.users) { if ($u.role -ne "patient") { $onlyPatient = $false } }
Check "groupe=patients: total == compteurs.patients, que des patients" ([int]$r.Body.data.total -eq $sqlPatients -and $onlyPatient) "total=$($r.Body.data.total) sql=$sqlPatients"
$r = Call-Api GET "/admin/users?groupe=tous&limit=100" $null $adminToken
Check "groupe=tous: total == compteurs.total" ([int]$r.Body.data.total -eq $sqlTotal) "total=$($r.Body.data.total) sql=$sqlTotal"
$r = Call-Api GET "/admin/users?groupe=invalide" $null $adminToken
Check "groupe invalide -> 400" ($r.Status -eq 400) "got $($r.Status)"

# Connexion filters.
$r = Call-Api GET "/admin/users?groupe=equipe&connexion=jamais&limit=100" $null $adminToken
$allNull = $true; foreach ($u in $r.Body.data.users) { if ($null -ne $u.last_login_at) { $allNull = $false } }
Check "connexion=jamais (equipe): total == SQL et last_login_at null partout" ([int]$r.Body.data.total -eq $sqlEquipeJamais -and $allNull) "total=$($r.Body.data.total) sql=$sqlEquipeJamais"
$sqlPlus30 = [int](Sql-Scalar "SELECT COUNT(*) FROM users WHERE last_login_at IS NOT NULL AND last_login_at <= DATE_SUB(NOW(), INTERVAL 30 DAY)")
$r = Call-Api GET "/admin/users?connexion=plus_30j&limit=100" $null $adminToken
$noneNull = $true; foreach ($u in $r.Body.data.users) { if ($null -eq $u.last_login_at) { $noneNull = $false } }
Check "connexion=plus_30j: total == SQL et aucun null" ([int]$r.Body.data.total -eq $sqlPlus30 -and $noneNull) "total=$($r.Body.data.total) sql=$sqlPlus30"
$r = Call-Api GET "/admin/users?connexion=invalide" $null $adminToken
Check "connexion invalide -> 400" ($r.Status -eq 400) "got $($r.Status)"

# Whitelisted sort.
$r = Call-Api GET "/admin/users?sort=derniere_connexion&ordre=desc&limit=100" $null $adminToken
Check "sort=derniere_connexion desc -> 200, premier connecte" ($r.Status -eq 200 -and $null -ne $r.Body.data.users[0].last_login_at) "first=$($r.Body.data.users[0].last_login_at)"
$r = Call-Api GET "/admin/users?sort=cree_le&ordre=asc&limit=100" $null $adminToken
Check "sort=cree_le asc -> 200" ($r.Status -eq 200 -and $r.Body.data.users.Count -ge 1) "first=$($r.Body.data.users[0].created_at)"
$r = Call-Api GET "/admin/users?sort=invalide" $null $adminToken
Check "sort hors whitelist -> 400" ($r.Status -eq 400) "got $($r.Status)"

# Detail endpoint: admin shape with last_login_at + linked ids, no hash.
$r = Call-Api GET "/admin/users/$patient1Id" $null $adminToken
$rawDetail = $r.Body | ConvertTo-Json -Depth 6
$namesDetail = $r.Body.data.user.PSObject.Properties.Name
Check "detail patient: champs last_login_at/medecin_id/patient_id presents" ($r.Status -eq 200 -and ($namesDetail -contains "last_login_at") -and ($namesDetail -contains "medecin_id") -and ($namesDetail -contains "patient_id") -and $null -ne $r.Body.data.user.patient_id) "patient_id=$($r.Body.data.user.patient_id)"
Check "no password_hash in detail" ($rawDetail -notmatch "password_hash") ""
$r = Call-Api GET "/admin/users?search=dr.alami@clinique.ma" $null $adminToken
$alamiRow = $r.Body.data.users[0]
Check "liste medecin: medecin_id present, patient_id null" ($null -ne $alamiRow.medecin_id -and $null -eq $alamiRow.patient_id -and ($alamiRow.PSObject.Properties.Name -contains "last_login_at")) "medecin_id=$($alamiRow.medecin_id)"

# last_login_at: unchanged after a failed login, set after a successful one.
$beforeLogin = Sql-Scalar "SELECT IFNULL(DATE_FORMAT(last_login_at, '%Y-%m-%d %H:%i:%s'), 'NULL') FROM users WHERE id = $sec2Id"
$failedLogin = Login $sec2Email "MauvaisMotDePasse123!"
Check "login mauvais mot de passe (sec2) -> 401" ($failedLogin.Status -eq 401) "got $($failedLogin.Status)"
$afterFailLogin = Sql-Scalar "SELECT IFNULL(DATE_FORMAT(last_login_at, '%Y-%m-%d %H:%i:%s'), 'NULL') FROM users WHERE id = $sec2Id"
Check "last_login_at inchange apres echec" ($afterFailLogin -eq $beforeLogin) "before=$beforeLogin after=$afterFailLogin"
$okLogin = Login $sec2Email "Nouveau123!"
Check "login correct (sec2) -> 200" ($okLogin.Status -eq 200) "got $($okLogin.Status)"
$sqlRecent = [int](Sql-Scalar "SELECT COUNT(*) FROM users WHERE id = $sec2Id AND last_login_at IS NOT NULL AND last_login_at >= DATE_SUB(NOW(), INTERVAL 2 MINUTE)")
Check "last_login_at mis a jour apres succes (SQL recent)" ($sqlRecent -eq 1) "recent=$sqlRecent"
$loginUserNames = $okLogin.Body.data.user.PSObject.Properties.Name
Check "login response: pas de last_login_at" ($loginUserNames -notcontains "last_login_at") ""
$meSec2 = Call-Api GET "/auth/me" $null $okLogin.Body.data.token
$meNames = $meSec2.Body.data.user.PSObject.Properties.Name
Check "GET /auth/me: last_login_at present et non vide" ($meSec2.Status -eq 200 -and ($meNames -contains "last_login_at") -and $null -ne $meSec2.Body.data.user.last_login_at -and "$($meSec2.Body.data.user.last_login_at)" -ne "") "last_login_at=$($meSec2.Body.data.user.last_login_at)"
$rawMe = $meSec2.Body | ConvertTo-Json -Depth 6
Check "no password_hash in /auth/me" ($rawMe -notmatch "password_hash") ""

Write-Host "`n=== MEDECINS ==="
$r = Call-Api GET "/medecins"; Check "GET medecins sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"

$r = Call-Api GET "/medecins" $null $patientToken
$withEmail = @($r.Body.data.medecins | Where-Object { $_.PSObject.Properties.Name -contains "email" })
Check "GET medecins patient: pas d'email, >=2" ($r.Status -eq 200 -and $r.Body.data.medecins.Count -ge 2 -and $withEmail.Count -eq 0) "count=$($r.Body.data.medecins.Count) withEmail=$($withEmail.Count)"

$r = Call-Api GET "/medecins?search=alami" $null $patientToken
Check "search alami -> 1" ($r.Body.data.medecins.Count -eq 1) "count=$($r.Body.data.medecins.Count)"

$r = Call-Api GET "/medecins?specialite_id=1" $null $patientToken
$onlyCardio = $true; foreach ($m in $r.Body.data.medecins) { if ($m.specialite_id -ne 1) { $onlyCardio = $false } }
Check "filter specialite_id=1" ($onlyCardio -and $r.Body.data.medecins.Count -ge 1) "count=$($r.Body.data.medecins.Count)"

$r = Call-Api GET "/medecins" $null $secretaireToken
Check "GET medecins secretaire: email present" ($r.Body.data.medecins[0].email) "ex=$($r.Body.data.medecins[0].email)"

$r = Call-Api GET "/medecins/1" $null $patientToken
Check "detail medecin1 patient: horaires=10, pas d'email" ($r.Body.data.medecin.horaires.Count -eq 10 -and -not $r.Body.data.medecin.email) "horaires=$($r.Body.data.medecin.horaires.Count)"

$r = Call-Api GET "/medecins/1" $null $adminToken
Check "detail medecin1 admin: email present" ($r.Body.data.medecin.email -eq "dr.alami@clinique.ma") $r.Body.data.medecin.email

Write-Host "`n--- MEDECINS: include=activite (admin uniquement) + tri ---"
# Fixtures consultations: alami = 2 recentes + 1 ancienne (exclue), benani = 1 recente.
& $MySql -h localhost -P 3306 -u root -e "USE clinique_db; INSERT INTO consultations (patient_id, medecin_id, date_consultation) VALUES (1, 1, DATE_SUB(NOW(), INTERVAL 2 DAY)), (1, 1, DATE_SUB(NOW(), INTERVAL 10 DAY)), (1, 1, DATE_SUB(NOW(), INTERVAL 40 DAY)), (1, 2, DATE_SUB(NOW(), INTERVAL 5 DAY));" | Out-Null

$r = Call-Api GET "/medecins?limit=100&include=activite&sort=activite&ordre=desc" $null $adminToken
$meds = $r.Body.data.medecins
$allFields = ($meds.Count -ge 2)
foreach ($m in $meds) {
    $names = $m.PSObject.Properties.Name
    if (-not ($names -contains "jours_travail" -and $names -contains "prochain_creneau_libre" -and $names -contains "consultations_30j")) { $allFields = $false }
}
Check "admin include=activite: 3 champs presents sur medecins" ($r.Status -eq 200 -and $allFields) "count=$($meds.Count)"
Check "tri activite desc: alami(2) avant benani(1)" ($meds[0].consultations_30j -eq 2 -and $meds[0].id -eq 1 -and $meds[1].consultations_30j -eq 1 -and $meds[1].id -eq 2) "first=$($meds[0].consultations_30j) second=$($meds[1].consultations_30j)"

$joursOk = $true; $consultOk = $true; $slotOk = $true
foreach ($m in $meds) {
    $expectedJours = Sql-Scalar "SELECT IFNULL(GROUP_CONCAT(DISTINCT FIELD(jour_semaine, 'lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche') ORDER BY FIELD(jour_semaine, 'lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche') SEPARATOR ','), '') FROM horaires_medecin WHERE medecin_id = $($m.id)"
    if (($m.jours_travail -join ',') -ne $expectedJours) { $joursOk = $false }
    $expectedCount = [int](Sql-Scalar "SELECT COUNT(*) FROM consultations WHERE medecin_id = $($m.id) AND date_consultation >= DATE_SUB(NOW(), INTERVAL 30 DAY)")
    if ($m.consultations_30j -ne $expectedCount) { $consultOk = $false }
    $expectedSlot = Expected-NextSlot $m.id $adminToken
    if ("$($m.prochain_creneau_libre)" -ne "$expectedSlot") {
        $slotOk = $false
        Write-Host "  slot mismatch medecin $($m.id): api=$($m.prochain_creneau_libre) expected=$expectedSlot"
    }
}
Check "jours_travail = SQL direct horaires_medecin" ($joursOk) ""
Check "consultations_30j = SQL direct (30 jours)" ($consultOk) ""
Check "prochain_creneau_libre = /medecins/:id/creneaux sur 14 jours" ($slotOk) ""

$r = Call-Api GET "/medecins?include=activite" $null $patientToken
$leakPatient = @($r.Body.data.medecins | Where-Object { $_.PSObject.Properties.Name -contains "jours_travail" -or $_.PSObject.Properties.Name -contains "prochain_creneau_libre" -or $_.PSObject.Properties.Name -contains "consultations_30j" })
Check "include=activite ignore pour patient (pas de champs activite)" ($r.Status -eq 200 -and $leakPatient.Count -eq 0) "leak=$($leakPatient.Count)"

$r = Call-Api GET "/medecins?include=activite" $null $secretaireToken
$leakSecretaire = @($r.Body.data.medecins | Where-Object { $_.PSObject.Properties.Name -contains "jours_travail" -or $_.PSObject.Properties.Name -contains "prochain_creneau_libre" -or $_.PSObject.Properties.Name -contains "consultations_30j" })
Check "include=activite ignore pour secretaire (pas de champs activite)" ($r.Status -eq 200 -and $leakSecretaire.Count -eq 0) "leak=$($leakSecretaire.Count)"

$r = Call-Api GET "/medecins?limit=1&page=1&include=activite&sort=tarif&ordre=desc" $null $adminToken
Check "include=activite calcule seulement la page (limit=1)" ($r.Status -eq 200 -and $r.Body.data.medecins.Count -eq 1 -and $r.Body.data.medecins[0].id -eq 1 -and $r.Body.data.medecins[0].consultations_30j -eq 2) "count=$($r.Body.data.medecins.Count)"

$r = Call-Api GET "/medecins?sort=nom&ordre=desc" $null $adminToken
Check "tri nom desc -> Benani avant Alami" ($r.Body.data.medecins[0].nom -eq "Benani") "first=$($r.Body.data.medecins[0].nom)"
$r = Call-Api GET "/medecins?sort=specialite&ordre=asc" $null $adminToken
Check "tri specialite asc -> Cardiologie avant Medecine generale" ($r.Body.data.medecins[0].specialite -eq "Cardiologie") "first=$($r.Body.data.medecins[0].specialite)"
$r = Call-Api GET "/medecins?sort=tarif&ordre=asc" $null $adminToken
Check "tri tarif asc -> 200 avant 300" ($r.Body.data.medecins[0].tarif_consultation -eq 200 -and $r.Body.data.medecins[1].tarif_consultation -eq 300) "first=$($r.Body.data.medecins[0].tarif_consultation)"
$r = Call-Api GET "/medecins?sort=invalide" $null $adminToken
Check "tri hors whitelist -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api GET "/medecins?include=inconnu" $null $adminToken
Check "include invalide -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api GET "/medecins?specialite_id=1" $null $adminToken
$onlyCardioAdmin = $true; foreach ($m in $r.Body.data.medecins) { if ($m.specialite_id -ne 1) { $onlyCardioAdmin = $false } }
Check "admin filtre specialite_id=1 (pre-filtrage)" ($r.Status -eq 200 -and $onlyCardioAdmin -and $r.Body.data.medecins.Count -eq 1) "count=$($r.Body.data.medecins.Count)"

$medBody = @{
    nom="Test"; prenom="Karim$Suffix"; email="dr.test$Suffix@clinique.ma"; password="Test1234!"
    telephone="0677777777"; specialite_id=2; numero_ordre="ORD-TEST-$Suffix"
    tarif_consultation=250; bio="Medecin de test."
}
$r = Call-Api POST "/medecins" $medBody $patientToken
Check "POST medecin patient -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Call-Api POST "/medecins" $medBody $adminToken
$testMedId = $r.Body.data.medecin.id
Check "POST medecin admin -> 201" ($r.Status -eq 200 -and $testMedId -and $r.Body.data.medecin.tarif_consultation -eq 250) "id=$testMedId"

# details specialite 2: nouveau medecin actif (250) + benani (200).
$r = Call-Api GET "/specialites?include=details" $null $adminToken
$spec2 = @($r.Body.data.specialites | Where-Object { $_.id -eq 2 })[0]
$newMedInSpec = @($spec2.medecins | Where-Object { $_.id -eq $testMedId })
$spec2Min = [double](Sql-Scalar "SELECT MIN(m.tarif_consultation) FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.specialite_id = 2 AND u.actif = 1")
$spec2Max = [double](Sql-Scalar "SELECT MAX(m.tarif_consultation) FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.specialite_id = 2 AND u.actif = 1")
Check "details: medecin actif ajoute visible + tarif min/max actifs == SQL" ($newMedInSpec.Count -eq 1 -and $newMedInSpec[0].actif -eq $true -and [math]::Abs([double]$spec2.tarif_min - $spec2Min) -lt 0.001 -and [math]::Abs([double]$spec2.tarif_max - $spec2Max) -lt 0.001) "min=$($spec2.tarif_min) max=$($spec2.tarif_max) sql=$spec2Min/$spec2Max"
$r = Call-Api GET "/specialites?include=details" $null $adminToken
$spec2AfterAdd = @($r.Body.data.specialites | Where-Object { $_.id -eq 2 })[0]
Check "admin include=details: tarif_min/max sur actifs uniquement (apres ajout)" ([double]$spec2AfterAdd.tarif_min -eq 200 -and [double]$spec2AfterAdd.tarif_max -eq 250 -and $spec2AfterAdd.nb_medecins_actifs -eq 2) "min=$($spec2AfterAdd.tarif_min) max=$($spec2AfterAdd.tarif_max) actifs=$($spec2AfterAdd.nb_medecins_actifs)"

Write-Host "`n--- Atomicite (aucun user orphelin) ---"
$orphanEmail = "orphan$Suffix@test.ma"
$bodyOrphan = @{}; $medBody.Keys | ForEach-Object { $bodyOrphan[$_] = $medBody[$_] }
$bodyOrphan.email = $orphanEmail
$r = Call-Api POST "/medecins" $bodyOrphan $adminToken
Check "POST numero_ordre en double -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"
$r = Call-Api GET "/admin/users?search=$orphanEmail" $null $adminToken
Check "aucun user orphelin (numero doublon)" ($r.Body.data.total -eq 0) "total=$($r.Body.data.total)"

$bodyOrphan2 = @{}; $medBody.Keys | ForEach-Object { $bodyOrphan2[$_] = $medBody[$_] }
$bodyOrphan2.email = "orphan2$Suffix@test.ma"; $bodyOrphan2.numero_ordre = "ORD-ORPHAN-$Suffix"; $bodyOrphan2.specialite_id = 999999
$r = Call-Api POST "/medecins" $bodyOrphan2 $adminToken
Check "POST specialite_id inexistant -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"
$r = Call-Api GET "/admin/users?search=orphan2$Suffix@test.ma" $null $adminToken
Check "aucun user orphelin (specialite invalide)" ($r.Body.data.total -eq 0) "total=$($r.Body.data.total)"

$bodyDupMail = @{}; $medBody.Keys | ForEach-Object { $bodyDupMail[$_] = $medBody[$_] }
$bodyDupMail.email = "dr.alami@clinique.ma"; $bodyDupMail.numero_ordre = "ORD-UNIQ-$Suffix"
$r = Call-Api POST "/medecins" $bodyDupMail $adminToken
Check "POST email en double -> 409" ($r.Status -eq 409) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PUT "/medecins/$testMedId" @{ nom="TestModifie"; tarif_consultation=275; bio="Bio modifiee par admin." } $adminToken
Check "PUT medecin admin -> 200 (tarif 275)" ($r.Body.data.medecin.tarif_consultation -eq 275 -and $r.Body.data.medecin.nom -eq "TestModifie") ""

$r = Call-Api PUT "/medecins/$testMedId" @{ tarif_consultation=1 } $patientToken
Check "PUT medecin patient -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Call-Api PUT "/medecins/999999" @{ tarif_consultation=1 } $adminToken
Check "PUT medecin inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"

$r = Call-Api PATCH "/medecins/$testMedId/actif" @{ actif = $false } $patientToken
Check "PATCH actif patient -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Call-Api PATCH "/medecins/$testMedId/actif" @{ actif = $false } $adminToken
Check "PATCH actif admin desactive -> 200" ($r.Status -eq 200 -and $r.Body.data.medecin.actif -eq $false) ""

$r = Call-Api GET "/specialites?include=details" $null $adminToken
$spec2AfterOff = @($r.Body.data.specialites | Where-Object { $_.id -eq 2 })[0]
$offMed = @($spec2AfterOff.medecins | Where-Object { $_.id -eq $testMedId })
Check "details: medecin inactif exclu des actifs + tarif min/max (200/200)" ($spec2AfterOff.nb_medecins_actifs -eq 1 -and [double]$spec2AfterOff.tarif_min -eq 200 -and [double]$spec2AfterOff.tarif_max -eq 200) "actifs=$($spec2AfterOff.nb_medecins_actifs) min=$($spec2AfterOff.tarif_min) max=$($spec2AfterOff.tarif_max)"
Check "details: medecin inactif toujours liste avec actif=false" ($offMed.Count -eq 1 -and $offMed[0].actif -eq $false) ""

$r = Call-Api GET "/medecins/$testMedId" $null $patientToken
Check "detail inactive pour patient -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Call-Api GET "/medecins?search=Karim$Suffix" $null $patientToken
Check "liste patient sans medecin inactif -> 0" ($r.Body.data.medecins.Count -eq 0) "count=$($r.Body.data.medecins.Count)"
$r = Call-Api GET "/medecins/$testMedId" $null $adminToken
Check "detail inactif pour admin -> 200" ($r.Status -eq 200 -and $r.Body.data.medecin.actif -eq $false) "got $($r.Status)"
$r = Call-Api PATCH "/medecins/$testMedId/actif" @{ actif = $true } $adminToken
Check "PATCH actif admin reactive -> 200" ($r.Body.data.medecin.actif -eq $true) ""

$r = Call-Api GET "/specialites?include=details" $null $adminToken
$spec2AfterOn = @($r.Body.data.specialites | Where-Object { $_.id -eq 2 })[0]
Check "details: reactivation reintegre tarif max (200/275)" ($spec2AfterOn.nb_medecins_actifs -eq 2 -and [double]$spec2AfterOn.tarif_min -eq 200 -and [double]$spec2AfterOn.tarif_max -eq 275) "actifs=$($spec2AfterOn.nb_medecins_actifs) min=$($spec2AfterOn.tarif_min) max=$($spec2AfterOn.tarif_max)"

Write-Host "`n=== MEDECIN PROFILE (PUT /medecins/me/profile) ==="
$testMedToken = (Login "dr.test$Suffix@clinique.ma").Body.data.token
$r = Call-Api PUT "/medecins/me/profile" @{ bio="Bio du medecin lui-meme."; telephone="0688888888"; tarif_consultation=9999; numero_ordre="HACK" } $testMedToken
Check "medecin update own bio+tel, tarif inchange" ($r.Status -eq 200 -and $r.Body.data.medecin.bio -eq "Bio du medecin lui-meme." -and $r.Body.data.medecin.tarif_consultation -eq 275) "tarif=$($r.Body.data.medecin.tarif_consultation)"

$r = Call-Api PUT "/medecins/me/profile" @{ bio="x" } $patientToken
Check "patient PUT me/profile -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api PUT "/medecins/me/profile" @{ bio="x" } $adminToken
Check "admin PUT me/profile -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Call-Api PUT "/medecins/me/profile" @{} $testMedToken
Check "PUT me/profile vide -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

Write-Host "`n=== HORAIRES ==="
$r = Call-Api GET "/medecins/$testMedId/horaires"; Check "GET horaires sans token -> 401" ($r.Status -eq 401) "got $($r.Status)"
$r = Call-Api GET "/medecins/$testMedId/horaires" $null $patientToken
Check "GET horaires patient -> 200 (0 au debut)" ($r.Status -eq 200 -and $r.Body.data.horaires.Count -eq 0) "count=$($r.Body.data.horaires.Count)"

$r = Call-Api PUT "/medecins/$testMedId/horaires" @{ horaires = @(
    @{ jour_semaine="lundi"; heure_debut="09:00"; heure_fin="12:00"; duree_creneau_minutes=30 },
    @{ jour_semaine="mardi"; heure_debut="14:00"; heure_fin="17:00"; duree_creneau_minutes=45 }
) } $adminToken
Check "PUT horaires admin -> 200 count=2" ($r.Status -eq 200 -and $r.Body.data.horaires.Count -eq 2) "count=$($r.Body.data.horaires.Count)"

$r = Call-Api PUT "/medecins/$testMedId/horaires" @{ horaires = @(
    @{ jour_semaine="lundi"; heure_debut="09:00"; heure_fin="12:00"; duree_creneau_minutes=30 }
) } $alamiToken
Check "PUT horaires autre medecin -> 403" ($r.Status -eq 403) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PUT "/medecins/$testMedId/horaires" @{ horaires = @(
    @{ jour_semaine="mercredi"; heure_debut="09:00"; heure_fin="11:00"; duree_creneau_minutes=20 }
) } $testMedToken
Check "PUT horaires soi-meme -> 200 remplace tout (count=1 mercredi)" ($r.Status -eq 200 -and $r.Body.data.horaires.Count -eq 1 -and $r.Body.data.horaires[0].jour_semaine -eq "mercredi") "count=$($r.Body.data.horaires.Count)"

$r = Call-Api PUT "/medecins/$testMedId/horaires" @{ horaires = @(
    @{ jour_semaine="lundi"; heure_debut="09:00"; heure_fin="12:00"; duree_creneau_minutes=30 },
    @{ jour_semaine="lundi"; heure_debut="11:00"; heure_fin="13:00"; duree_creneau_minutes=30 }
) } $adminToken
Check "PUT horaires chevauchants -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PUT "/medecins/$testMedId/horaires" @{ horaires = @(
    @{ jour_semaine="lundi"; heure_debut="12:00"; heure_fin="09:00"; duree_creneau_minutes=30 }
) } $adminToken
Check "PUT horaires fin<=debut -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PUT "/medecins/$testMedId/horaires" @{ horaires = @(
    @{ jour_semaine="lundi"; heure_debut="09:00"; heure_fin="12:00"; duree_creneau_minutes=5 }
) } $adminToken
Check "PUT horaires duree=5 -> 400" ($r.Status -eq 400) "got $($r.Status) $($r.Body.message)"

$r = Call-Api PUT "/medecins/999999/horaires" @{ horaires = @(
    @{ jour_semaine="lundi"; heure_debut="09:00"; heure_fin="12:00"; duree_creneau_minutes=30 }
) } $adminToken
Check "PUT horaires medecin inexistant -> 404" ($r.Status -eq 404) "got $($r.Status)"

$r = Call-Api GET "/medecins/$testMedId/horaires" $null $patientToken
Check "GET horaires final persiste (1 mercredi)" ($r.Body.data.horaires.Count -eq 1 -and $r.Body.data.horaires[0].jour_semaine -eq "mercredi") ""

Write-Host "`n=== SUMMARY: PASS=$script:Pass FAIL=$script:Fail (suffix=$Suffix) ==="
