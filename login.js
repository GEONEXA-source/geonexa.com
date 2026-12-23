// GeoNEXA — Login logic
// Rate limiting (max attempts + lockout) is enforced in the database via
// RPC functions — check_login_allowed / record_login_attempt. No Edge
// Function involved, so URL/slug issues can't affect login.

const loginForm = document.getElementById("loginForm");
const formStatus = document.getElementById("formStatus");
const submitBtn = document.getElementById("submitBtn");

function formatWait(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
}

loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const identifier = document.getElementById("identifier").value.trim();
    const password = document.getElementById("password").value;

    if (typeof supabaseClient === "undefined" || !supabaseClient) {
        formStatus.textContent = "Connection problem: the app could not load fully. Check your internet, then refresh this page.";
        formStatus.style.color = "#e57373";
        return;
    }
    submitBtn.disabled = true;
    submitBtn.textContent = "Logging in...";
    formStatus.textContent = "";
    if (window.showLoader) showLoader("Signing you in…");

    try {
        // Phone number + the same password as the email login: check it, then continue with the same emailed-code step.
        if (!identifier.includes("@") && identifier.replace(/\D/g, "").length >= 9) {
            const { data: pin, error: pinErr } = await supabaseClient.rpc("login_with_phone", { p_phone: identifier, p_password: password });
            if (window.hideLoader) hideLoader();
            if (pinErr || !pin || !pin.ok) {
                formStatus.textContent = pin && pin.retry_after_seconds
                    ? `Too many wrong tries. Try again in ${formatWait(pin.retry_after_seconds)}.`
                    : "Phone number or password is not correct. Use the same password you use with your email.";
                formStatus.style.color = "#e57373";
                submitBtn.disabled = false;
                submitBtn.textContent = "Login to GeoNEXA →";
                return;
            }
            let dest = pin.dest || "dashboard.html";
            if (!pin.owner) {
                const { data: st } = await supabaseClient.rpc("get_site_status");
                const s = Array.isArray(st) ? st[0] : st;
                if (s && s.maintenance_mode) {
                    try { sessionStorage.setItem("geonexa_maintenance_message", s.maintenance_message || ""); } catch (_) {}
                    window.location.href = "maintenance.html";
                    return;
                }
            }
            const { error: otpErr2 } = await supabaseClient.auth.signInWithOtp({ email: pin.email, options: { shouldCreateUser: false } });
            if (otpErr2) {
                formStatus.textContent = "Couldn't send your verification code (" + (otpErr2.message || "unknown error") + "). Try again.";
                formStatus.style.color = "#e57373";
                submitBtn.disabled = false;
                submitBtn.textContent = "Login to GeoNEXA →";
                return;
            }
            try {
                sessionStorage.setItem("geonexa_post_verify_dest", dest);
                sessionStorage.setItem("geonexa_pending_verify_email", pin.email);
            } catch (_) {}
            formStatus.textContent = "Password OK! We sent a verification code to your email…";
            formStatus.style.color = "#12b8ae";
            setTimeout(() => { window.location.href = "verify-otp.html?mode=login&email=" + encodeURIComponent(pin.email); }, 900);
            return;
        }

        // 1. Ask the database whether this email is currently locked out.
        const { data: gate, error: gateErr } = await supabaseClient.rpc(
            "check_login_allowed",
            { p_email: identifier }
        );

        if (gateErr) {
            console.error("Rate-limit check failed:", gateErr);
            // Fail open rather than blocking login entirely if the RPC itself errors.
        } else if (gate && gate.allowed === false) {
            if (window.hideLoader) hideLoader();
            formStatus.textContent = `Too many failed attempts. Try again in ${formatWait(gate.retry_after_seconds)}.`;
            formStatus.style.color = "#e57373";
            submitBtn.disabled = false;
            submitBtn.textContent = "Login to GeoNEXA →";
            return;
        }

        // 2. Attempt the actual sign-in.
        const { data, error } = await supabaseClient.auth.signInWithPassword({
            email: identifier,
            password,
        });

        // 3. Record the outcome for rate limiting (fire-and-forget; don't
        //    block the UI on this).
        supabaseClient.rpc("record_login_attempt", {
            p_email: identifier,
            p_success: !error,
        }).then(({ error: recordErr }) => {
            if (recordErr) console.error("Failed to record login attempt:", recordErr);
        });

        if (error) {
            if (window.hideLoader) hideLoader();
            // Account exists but the email was never verified — resend a
            // fresh code and take them to the verification screen.
            if (/not confirmed/i.test(error.message || "") && identifier.includes("@")) {
                try {
                    await supabaseClient.auth.resend({ type: "signup", email: identifier });
                    sessionStorage.setItem("geonexa_pending_verify_email", identifier);
                } catch (_) {}
                window.location.href = "verify-otp.html?email=" + encodeURIComponent(identifier);
                return;
            }
            formStatus.textContent = error.message || "Login failed. Please check your email and password.";
            formStatus.style.color = "#e57373";
            submitBtn.disabled = false;
            submitBtn.textContent = "Login to GeoNEXA →";
            return;
        }

        if (window.showLoader) showLoader("Loading your workspace…");

        // Route users to the workspace that matches their role — but first:
        // is this the owner account, is the whole site deactivated, or is
        // this specific account deactivated?
        let redirectTo = "dashboard.html";
        try {
            const { data: profile, error: profileError } = await supabaseClient
                .from("profiles")
                .select("role,user_type,is_owner,is_deactivated")
                .eq("id", data.user.id)
                .single();

            if (!profileError && profile?.is_owner) {
                // Owner always goes straight to the control page, site lock
                // or not — the owner must always be able to get in.
                redirectTo = "owner-control.html";
            } else {
                // Not the owner — check whether the whole site is closed.
                const { data: statusData } = await supabaseClient.rpc("get_site_status");
                const status = Array.isArray(statusData) ? statusData[0] : statusData;

                if (status?.maintenance_mode) {
                    if (window.hideLoader) hideLoader();
                    try {
                        sessionStorage.setItem("geonexa_maintenance_message", status.maintenance_message || "");
                    } catch (_) {}
                    await supabaseClient.auth.signOut();
                    window.location.href = "maintenance.html";
                    return;
                }

                if (!profileError && profile?.is_deactivated) {
                    redirectTo = "account-deactivated.html";
                } else {
                    const role = !profileError && profile ? String(profile.role || profile.user_type || "").toLowerCase() : "";
                    if (role === "admin") redirectTo = "admin-panel.html";
                    else if (role === "engineer" || role === "surveyor") redirectTo = "engineer-panel.html";
                }
            }
        } catch (lookupErr) {
            console.error("Role lookup failed; opening standard dashboard:", lookupErr);
        }

        // Password was correct. Before letting them in, require an emailed
        // code: end this session, send the code, and only the code check
        // (verify-otp.html?mode=login) creates the real session.
        // Emailed login code is ON (strong security). Set to false only for emergencies.
        const REQUIRE_EMAIL_CODE = true;
        if (!REQUIRE_EMAIL_CODE) {
            formStatus.textContent = "Welcome back!";
            formStatus.style.color = "#12b8ae";
            window.location.href = redirectTo;
            return;
        }
        const verifyEmail = data.user.email;
        await supabaseClient.auth.signOut();
        const { error: otpErr } = await supabaseClient.auth.signInWithOtp({
            email: verifyEmail,
            options: { shouldCreateUser: false },
        });
        if (otpErr) {
            if (window.hideLoader) hideLoader();
            formStatus.textContent = /rate|seconds/i.test(otpErr.message || "")
                ? "Too many codes requested. Wait a minute and try again."
                : "Couldn't send your verification code (" + (otpErr.message || "unknown error") + "). Try again.";
            formStatus.style.color = "#e57373";
            submitBtn.disabled = false;
            submitBtn.textContent = "Login to GeoNEXA →";
            return;
        }
        try {
            sessionStorage.setItem("geonexa_post_verify_dest", redirectTo);
            sessionStorage.setItem("geonexa_pending_verify_email", verifyEmail);
        } catch (_) {}

        formStatus.textContent = "Password OK! We sent a verification code to your email…";
        formStatus.style.color = "#12b8ae";

        setTimeout(() => {
            window.location.href = "verify-otp.html?mode=login&email=" + encodeURIComponent(verifyEmail);
        }, 900);

    } catch (err) {
        if (window.hideLoader) hideLoader();
        console.error("Login request failed:", err);
        formStatus.textContent = "Something went wrong. Please check your connection and try again.";
        formStatus.style.color = "#e57373";
        submitBtn.disabled = false;
        submitBtn.textContent = "Login to GeoNEXA →";
    }
});

// Password show/hide toggle — matches the SVG eyeOpen/eyeClosed icons
// in login.html, not the old emoji version.
const passwordToggle = document.getElementById("passwordToggle");
if (passwordToggle) {
    passwordToggle.addEventListener("click", function () {
        const input = document.getElementById("password");
        const eyeOpen = document.getElementById("eyeOpen");
        const eyeClosed = document.getElementById("eyeClosed");
        const isHidden = input.type === "password";

        input.type = isHidden ? "text" : "password";
        if (eyeOpen) eyeOpen.style.display = isHidden ? "none" : "block";
        if (eyeClosed) eyeClosed.style.display = isHidden ? "block" : "none";
        this.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
        this.title = isHidden ? "Hide password" : "Show password";
    });
}
