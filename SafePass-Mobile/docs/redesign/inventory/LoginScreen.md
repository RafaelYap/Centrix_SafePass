# Login screen inventory

| Actions and states | Placement |
| --- | --- |
| Email and password entry, next-field focus, Enter to submit, show/hide password, remember me, submit and submitting state | Sign-in form |
| Google sign-in and linked-account help; biometric/passkey and device-dependent availability | Existing sign-in options |
| Visitor OTP input, submission, resend and cooldown; validation and errors | Existing verification section |
| Forgot password, close/back, delivery method, OTP input and resend, new password and confirmation visibility, cancel and finish | Existing recovery dialog |
| Privacy, terms, social links, contact and Help | Existing desktop, mobile and footer placements |
| Visitor registration and home navigation | Existing links |
| Loading, validation, offline/request error, OTP, success, role-specific destination | Existing handlers and forms |
| Organization name, platform branding, supported roles, 2FA explanation and visitor information | Existing header and form copy |

Successful sign-in still opens the existing role destination or Verification as appropriate. The home, Help and registration routes retain their parameters. API health still participates in the existing sign-in logic.

## Removed on purpose

The two passive server badges and the duplicate passive offline banner are replaced by the existing request-level connection error in the form.
