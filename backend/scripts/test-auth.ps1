# Manual auth test script (PowerShell).
# Prereqs: MySQL running, DB seeded (npm run seed), backend running (npm start).
# WARNING: login attempts are rate-limited (10 / 15 min / IP, in-memory).
# If you get 429 everywhere, restart the backend to reset the limiter.
# The "nouveau@test.ma" account is created by step 1 (409 on re-run is expected).

$Api = if ($env:TEST_API_URL) { $env:TEST_API_URL } else { "http://localhost:3000/api" }
$script:Pass = 0; $script:Fail = 0

function Call-Api($Method, $Path, $Body = $null, $Token = $null) {
    $params = @{ Method = $Method; Uri = "$Api$Path"; ContentType = "application/json" }
    if ($Body) { $params.Body = ($Body | ConvertTo-Json) }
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

function Check($Name, $Condition, $Detail) {
    if ($Condition) { $script:Pass++; Write-Host "[PASS] $Name - $Detail" }
    else { $script:Fail++; Write-Host "[FAIL] $Name - $Detail" }
}

Write-Host "`n=== 1. REGISTER nouveau patient ==="
$reg = Call-Api POST "/auth/register" @{
    nom = "Test"; prenom = "Nouveau"; email = "nouveau@test.ma"
    password = "Test1234!"; telephone = "0644444444"
    cin = "ZZ999999"; date_naissance = "1995-03-10"; sexe = "homme"
}
Write-Host ($reg.Body | ConvertTo-Json -Depth 6)
Check "register 201" ($reg.Status -eq 200 -and $reg.Body.data.user.role -eq "patient") "status=$($reg.Status)"
Check "no password_hash in register response" (($reg.Body | ConvertTo-Json -Depth 6) -notmatch "password_hash") ""

Write-Host "`n=== 2. REGISTER duplicate email (expect 409) ==="
$dupMail = Call-Api POST "/auth/register" @{
    nom = "Test"; prenom = "Autre"; email = "nouveau@test.ma"
    password = "Test1234!"; telephone = "0655555555"
}
Write-Host "status=$($dupMail.Status) message=$($dupMail.Body.message)"
Check "duplicate email 409" ($dupMail.Status -eq 409) $dupMail.Body.message

Write-Host "`n=== 3. REGISTER duplicate CIN (expect 409) ==="
$dupCin = Call-Api POST "/auth/register" @{
    nom = "Test"; prenom = "Autre"; email = "autre@test.ma"
    password = "Test1234!"; telephone = "0655555555"; cin = "ZZ999999"
}
Write-Host "status=$($dupCin.Status) message=$($dupCin.Body.message)"
Check "duplicate CIN 409" ($dupCin.Status -eq 409) $dupCin.Body.message

Write-Host "`n=== 4. VALIDATION short password (expect 400) ==="
$bad = Call-Api POST "/auth/register" @{
    nom = "Test"; prenom = "Court"; email = "court@test.ma"
    password = "abc"; telephone = "0666666666"
}
Write-Host "status=$($bad.Status) message=$($bad.Body.message)"
Check "short password 400" ($bad.Status -eq 400) $bad.Body.message

Write-Host "`n=== 5. LOGIN patient1 (good) ==="
$loginPatient = Call-Api POST "/auth/login" @{ email = "patient1@test.ma"; password = "Test1234!" }
$patientToken = $loginPatient.Body.data.token
Write-Host "status=$($loginPatient.Status) role=$($loginPatient.Body.data.user.role) patient_id=$($loginPatient.Body.data.user.patient_id)"
Check "patient login + token + patient_id" ($loginPatient.Status -eq 200 -and $patientToken -and $loginPatient.Body.data.user.patient_id) ""
Check "no password_hash in login response" (($loginPatient.Body | ConvertTo-Json -Depth 6) -notmatch "password_hash") ""

Write-Host "`n=== 6. LOGIN bad password (expect 401) ==="
$badPass = Call-Api POST "/auth/login" @{ email = "patient1@test.ma"; password = "WrongPass123!" }
Write-Host "status=$($badPass.Status) message=$($badPass.Body.message)"

Write-Host "`n=== 7. LOGIN wrong email (expect same 401 message) ==="
$wrongMail = Call-Api POST "/auth/login" @{ email = "inconnu@test.ma"; password = "Test1234!" }
Write-Host "status=$($wrongMail.Status) message=$($wrongMail.Body.message)"
Check "generic 401 for bad password AND wrong email" ($badPass.Status -eq 401 -and $wrongMail.Status -eq 401 -and $badPass.Body.message -eq $wrongMail.Body.message) $badPass.Body.message

Write-Host "`n=== 8. GET /me without token (expect 401) ==="
$meNoTok = Call-Api GET "/auth/me"
Write-Host "status=$($meNoTok.Status) message=$($meNoTok.Body.message)"
Check "me without token 401" ($meNoTok.Status -eq 401) ""

Write-Host "`n=== 9. GET /me with patient token ==="
$me = Call-Api GET "/auth/me" $null $patientToken
Write-Host ($me.Body | ConvertTo-Json -Depth 6)
Check "me patient + patient_id" ($me.Status -eq 200 -and $me.Body.data.user.patient_id) "patient_id=$($me.Body.data.user.patient_id)"

Write-Host "`n=== 10. LOGIN medecin + /me (expect medecin_id) ==="
$loginMed = Call-Api POST "/auth/login" @{ email = "dr.alami@clinique.ma"; password = "Test1234!" }
$meMed = Call-Api GET "/auth/me" $null $loginMed.Body.data.token
Write-Host "medecin_id=$($meMed.Body.data.user.medecin_id) role=$($meMed.Body.data.user.role)"
Check "me medecin + medecin_id" ($meMed.Body.data.user.medecin_id) ""

Write-Host "`n=== 11. ADMIN-CHECK with admin token (expect 200) ==="
$loginAdmin = Call-Api POST "/auth/login" @{ email = "admin@clinique.ma"; password = "Test1234!" }
$adminToken = $loginAdmin.Body.data.token
$checkAdmin = Call-Api GET "/auth/admin-check" $null $adminToken
Write-Host "status=$($checkAdmin.Status) message=$($checkAdmin.Body.message)"
Check "admin-check admin 200" ($checkAdmin.Status -eq 200) ""

Write-Host "`n=== 12. ADMIN-CHECK with patient token (expect 403) ==="
$checkPatient = Call-Api GET "/auth/admin-check" $null $patientToken
Write-Host "status=$($checkPatient.Status) message=$($checkPatient.Body.message)"
Check "admin-check patient 403" ($checkPatient.Status -eq 403) ""

Write-Host "`n=== 13. ADMIN-CHECK without token (expect 401) ==="
$checkNoTok = Call-Api GET "/auth/admin-check"
Check "admin-check no token 401" ($checkNoTok.Status -eq 401) ""

Write-Host "`n=== 14. INACTIVE user: login + old token must be refused (403) ==="
$loginNouveau = Call-Api POST "/auth/login" @{ email = "nouveau@test.ma"; password = "Test1234!" }
$nouveauToken = $loginNouveau.Body.data.token
& "C:\xampp_FN\mysql\bin\mysql.exe" -h localhost -P 3306 -u root -e "USE clinique_db; UPDATE users SET actif=0 WHERE email='nouveau@test.ma';"
$loginInactive = Call-Api POST "/auth/login" @{ email = "nouveau@test.ma"; password = "Test1234!" }
$meInactive = Call-Api GET "/auth/me" $null $nouveauToken
Write-Host "login inactive: status=$($loginInactive.Status) message=$($loginInactive.Body.message)"
Write-Host "me with old token: status=$($meInactive.Status) message=$($meInactive.Body.message)"
Check "inactive login 403" ($loginInactive.Status -eq 403) ""
Check "inactive /me 403" ($meInactive.Status -eq 403) ""
& "C:\xampp_FN\mysql\bin\mysql.exe" -h localhost -P 3306 -u root -e "USE clinique_db; UPDATE users SET actif=1 WHERE email='nouveau@test.ma';"

Write-Host "`n=== 15. CHANGE PASSWORD (PATCH /auth/password) ==="
$badPw = Call-Api PATCH "/auth/password" @{ currentPassword="WrongPass123!"; newPassword="Nouveau123!" } $nouveauToken
Write-Host "status=$($badPw.Status) message=$($badPw.Body.message)"
Check "wrong current password -> 401" ($badPw.Status -eq 401 -and $badPw.Body.message -match "actuel") $badPw.Body.message
$goodPw = Call-Api PATCH "/auth/password" @{ currentPassword="Test1234!"; newPassword="Nouveau123!" } $nouveauToken
Check "correct change -> 200" ($goodPw.Status -eq 200) "got $($goodPw.Status) $($goodPw.Body.message)"
$loginOldPw = Call-Api POST "/auth/login" @{ email="nouveau@test.ma"; password="Test1234!" }
Check "old password no longer works -> 401" ($loginOldPw.Status -eq 401) "got $($loginOldPw.Status)"
$loginNewPw = Call-Api POST "/auth/login" @{ email="nouveau@test.ma"; password="Nouveau123!" }
Check "new password works -> 200" ($loginNewPw.Status -eq 200) "got $($loginNewPw.Status)"
$restorePw = Call-Api PATCH "/auth/password" @{ currentPassword="Nouveau123!"; newPassword="Test1234!" } $loginNewPw.Body.data.token
Check "restore password -> 200" ($restorePw.Status -eq 200) "got $($restorePw.Status)"

Write-Host "`n=== SUMMARY: PASS=$script:Pass FAIL=$script:Fail ==="
Write-Host "Note: loginLimiter is 10 attempts / 15 min / IP (in-memory, resets on server restart)."
