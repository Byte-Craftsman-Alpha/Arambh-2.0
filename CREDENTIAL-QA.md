# Credential release acceptance checks

The following checks were run on the deployed application with the supplied admin/demo accounts and temporary test participants. No real attendee was admitted. Test rosters, imported posts/results, temporary certificates and uploaded test backgrounds were removed; the original layouts were restored. The provided demo retains its fictional team, admission-pass preview and QR-bearing sample certificate.

| Module / action | Expected output | Observed |
| --- | --- | --- |
| Authentication and authorization | Anonymous private requests return 401; demo cannot scan, issue, design or import (403) | Passed |
| Participant profile | Authenticated holder sees their own name, username, team name/ID, track and downloadable themed pass | Passed |
| Real pass QR | PNG contains an encrypted AR2P payload, no plaintext holder name; upload decodes to the correct identity | Passed |
| Administrator scan | Current holder, institution, team, team status and all current team members are returned only to staff | Passed |
| Camera scanner | Camera feed is decoded locally, then stopped on success | Passed with Chromium's simulated camera streaming frames of the actual exported pass; physical hardware was not tested |
| Gate integrity | Altered token → 422; first check-in succeeds; duplicate → 409; revoked/replaced code → 410; demo admission denied | Passed |
| Reissue | New serial/nonce resolves; all older copies remain invalid | Passed |
| Template editing | Position, QR side, text font/size/colour and replaced background persist; downloads render the saved layout | Passed |
| Pass coordinates | Updated QR centre decoded from final PNG lies within 3 px of requested centre | Passed |
| Certificate generation | PDF uses the selected person, edited design, requested award and unique verification QR | Passed |
| Certificate coordinates | QR decoded from the rasterized PDF lies at the configured pixel position | Passed |
| QR URL verification | Scanning opens verification automatically; encrypted username binding and issuer signature validate; public response contains no roster or recipient identity | Passed |
| Verification integrity | A different certificate's username token is rejected; original PDF hash matches and modified PDF is flagged | Passed |
| Certificate privacy | Owner can download; another logged-in member of the same team cannot list/download that certificate | Passed |
| Certificate lifecycle | Revoke blocks download and changes public status; restore returns the same original PDF bytes | Passed |
| Encryption migration | Existing sample PDF moved into encrypted private storage without changing its code or content fingerprint | Passed |
| Team import | Quoted CSV fields parse; IDs persist; preview sends no writes; duplicate team IDs rejected | Passed |
| Participant import | JSON upload provisions assigned logins; invalid year/missing team and duplicate identities rejected; passwords cleared after processing | Passed |
| Results/posts import | Valid placements and articles appear on the public hub; duplicate previews fail; temporary records can be retracted | Passed |
| Mobile / accessibility | Profile pass and template inspector fit a 375 px viewport; file and manual scanning available without a camera | Passed |

## Repeatable offline checks
### Assignment-based release checks

The global release switch was toggled off and on: participant profiles received the paused state while disabled and their own automatic CR80 pass when enabled. The private pass had download and print controls but no share or social controls.

A CSV containing an unknown username was rejected. A valid two-recipient CSV selected both rows; issuing created two pending signed records and zero downloadable files. A duplicate assignment created no additional record. Signed-out and demo requests to issue awards were refused. On the recipients' separate profile visits, each authorized document was generated automatically. A changed template after assignment did not change the frozen award; a revoked pending award did not generate until restored. Repeated login returned the same ID, bytes and verification digest. Temporary recipients, teams and PDF files were cleaned up.

The new demo PDF was rasterized and its QR decoded back to its issued verification link. Existing A4/CR80 dimensions and safe zones were retained. The sharing dialog copied the public verification URL; LinkedIn/X composers and the LinkedIn certification form contained the correct URL, credential ID and issue information, not a private file link. External posting remains a user-confirmed action and was not performed by the tests. Mobile layouts were checked at 375 px.

Run `npm ci`, `npm run test:credentials`, and `npm run build`. The crypto/layout/QR/PDF regression script uses an isolated throwaway key, an in-memory empty-template response, the real artwork/fonts, and the actual production renderer. It does not need a Supabase key, test or change a production password, or send data off-device.

## Repeat live checks safely
Sign in to the participant portal using the private setup credentials. Download its pass, then use a separate administrator session to scan the PNG. For live admission tests use a temporary non-demo participant; never check in the demo. Create temporary teams using unique team IDs, preview before applying an import, generate a certificate, follow the QR in its rendered PDF, and compare the downloaded file in the verifier. Restore any modified templates and delete only the test participants/workspaces. Never put passwords or bearer QR tokens into a shared report.
