# Aalign Company Workspace

The existing Aalign CRM entry point has been extended into a Firebase-backed company workspace. The browser does not persist business records in LocalStorage. Firebase web configuration is public client configuration; never put a Firebase service-account key in this directory or in browser code.

## What is included

- Email/password sign-in and self-service team signup.
- Founder company overview, team management, assignment, attendance, lead pipeline, content calendar, performance reporting, company settings, and read-only team portal preview.
- Founder-only revenue and salary registers; Firestore rules prevent non-founders from reading or changing either collection.
- Employee/intern portal with permission-scoped pages, own attendance, assigned leads and content, performance summary, and editable personal contact details.
- Firestore live data subscriptions and rules that scope team data to the signed-in UID.
- Callable Cloud Functions for employee/intern account creation, updates, and deactivation. Team member creation sends a password setup/reset email from Firebase Authentication.

## 1. Create and configure Firebase

1. Create a Firebase project and register a Web app in Firebase Console.
2. In **Authentication → Sign-in method**, enable **Email/Password**.
3. Create a **Cloud Firestore** database in production mode.
4. Copy the Web app config from **Project settings → General → Your apps** into `firebase-config.js` (replace the `REPLACE_...` placeholders). The web config is intended to be used in client apps; Firebase Security Rules protect the data. Do not add a service-account JSON file.
5. In **Authentication → Users**, create the two founder accounts with the exact company addresses you want to use for Hooriya Hamayun and Hareem Zulfiqar. Set/reset their passwords through Firebase's email flow.
6. For each founder, copy the Authentication user's UID. In Firestore, create a document in `users` whose document ID is that exact UID, with fields:

   ```text
   uid: "<same auth UID>"                 (string)
   displayName: "Hooriya Hamayun"         (string; use Hareem Zulfiqar for the other account)
   email: "<founder's email>"             (string)
   role: "founder"                        (string)
   department: "Management"               (string)
   active: true                           (boolean)
   permissions: ["attendance","sales","marketing","performance","profile"] (array of strings)
   ```

   Seed only these two approved founders this way. Do not grant the founder role through the team account form. The app deliberately has no automatic/default founder account.

Anyone can create a team account from the sign-in page using an email address and password. Self-registered accounts are created as active employees with profile-only access; a founder can assign additional permissions from **People & access**. Public signup cannot create or grant founder accounts. Each team member's dashboard and records are scoped to their own Authentication UID.

If you cannot create Authentication users in Firebase Console, Hareem can sign up herself using her company email. Afterward, a project owner must promote only her matching `users/{uid}` profile to `role: "founder"` and keep `active: true`; do not share or set a password for her.

## 2. Install Firebase CLI and deploy

Install the Firebase CLI using its official installation instructions, sign in, then run these commands from this `Aalign-CRM` folder:

```powershell
firebase login
firebase use --add
cd functions
npm install
cd ..
firebase deploy --only firestore:rules --project aalign-crm
firebase deploy --only functions --project aalign-crm
firebase deploy --only hosting --project aalign-crm
```

The Firestore rules must be deployed to the same project as the web app. Deploying Cloud Functions requires a billing-enabled Firebase/Google Cloud project (Blaze plan); the rules and hosting commands do not. The functions use the Admin SDK's managed runtime credentials; no private key is stored in this project.

## 3. Run locally

Serve this folder over HTTP (ES modules and Firebase SDK imports do not work reliably from `file://`). For example, with Node.js installed:

```powershell
npx --yes http-server . -p 8000
```

Open `http://localhost:8000`. Configure Firebase Auth authorized domains to include `localhost` if it is not already present. Sign in with a founder account, create an employee or intern, then test the account using the reset/setup email. For local server-side account provisioning, deploy the callable Functions to the Firebase project; the static app can otherwise be tested with already-created accounts and Firestore records.

## Firestore data and access model

- `users/{uid}`: account profile, `role` (`founder`, `employee`, or `intern`), active flag, department, permissions, and contact details.
- `attendance/{recordId}`: `employeeId` is the Authentication UID; each team member reads and changes only their attendance.
- `leads/{leadId}`: `assignedTo` is the Authentication UID. Founders manage lead data; assigned team members can update outreach counters, status, follow-up, appointment outcome, and notes.
- `marketing/{taskId}`: `assignedTo` is the Authentication UID. Founders manage calendar items; assignees can update status, published URL, and notes.
- `revenue/{recordId}`: founder-only income records with date, source, category, amount, currency, status, and notes.
- `salaries/{recordId}`: founder-only payroll records with team member, pay month, amount, currency, payment status/date, and notes.
- `settings/company`: founder-managed company details.

Permission values are `attendance`, `sales`, `marketing`, `performance`, and `profile`. The Firestore rules are the enforcement boundary, not the hidden/visible UI. Publish `firestore.rules` before entering real company data. Review rules and enable App Check / monitoring as part of production hardening.

## Local checks

- Open the browser console and confirm there are no Firebase initialization errors.
- Confirm each founder can manage the workspace and preview a team portal without mutating records while previewing.
- Confirm an employee/intern can only see assigned leads/content and their own attendance; verify unassigned documents are denied by Firestore.
- Confirm deactivation prevents subsequent authentication and role/permission changes are reflected in the team portal.
