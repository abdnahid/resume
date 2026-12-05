# HR access, payroll roles, and the document store

Working log for D160 (HR access and the payroll approval chain), D161 (the S3
document store) and D162 (profile photo and signature). Append a new
`## Session N`; never rewrite an earlier one.

---

## Session 1 — 2026-11-26 to 2026-11-29 (home machine)

### Why it started

The client came back to the HR module after a long gap and noticed:

> "I see that office head can see all of the employees of the organization. Is this intended?"

It was not, and the leak was wider than that. `/hr/listing` scoped only
`officeadmin`, so **every** member of staff got all 731 rows. The rows were
full `Employee` objects, so NID and passport numbers, home mobiles, emergency
contacts and fixations could all be read in the network tab. An office admin
could also open any office's resume.

### The client's role definitions (verbatim)

> "Office head : can see all employees under his office, can view their resumes; office admin: can see all employees of his office, assign/release employees, view resume, assign some roles that are scoped for branch office (like accounts manager, DDO, data entry); new role-> Accounts manager: can check fixation and proces salary and send for final approval from DDO; DDO-> Can approve fixation and processed salary; data entry: can place fixation for check and approval"

Settled by question, the same day:

| Question | Answer |
|---|---|
| Do office admins keep payroll? | **Remove payroll.** They become HR administrators. |
| Separation of duties (can the same person enter and approve)? | **"Roles are enough."** No extra enforcement. If one person holds both roles they may act twice. |
| Superadmin in the payroll chain? | **Oversight, not a bypass.** Can *return* a fixation or run, cannot *approve*. |
| What does everyone else see? | **Their own office's directory.** Directory fields only. |

### The four-step plan (D160)

1. **Roster leak.** ✅ Done 2026-11-26.
2. **Roles, plus delegated assignment.** ✅ Done 2026-11-27.
3. **Approval states.** ⬜ Not started.
4. **Switch office admins off payroll.** ⬜ Not started. Must be last.

The client, on 2026-11-27: *"Keep in mind that we have completed the stage 2
of our HR setup work. We will come back to that."* So **steps 3 and 4 wait for
the client to say go.**

### What exists now (steps 1–2)

- **`lib/hr-access.ts` is the one place HR access is decided.**
  - `getHrAccess()` returns `{ viewer, officeId, unscoped, can: { pickOffice, viewResume, viewCard, releaseAndApprove, assignRoles, superadminActions } }`.
  - Helpers: `inScope()`, `canViewResume()`, `canViewCard()` (your own record is always allowed) and `currentOfficeOf()`.
  - An employee's current office is the live posting, falling back to `Employee.officeId`. This is the same rule `employeesOfOffice()` uses in `lib/salary/payroll.ts`.
  - `unscoped` means an internal user with no resolvable office. They see an empty roster with an explanation, never everything.
- **The roster reads `getRosterRows(officeId)`** in `lib/db.ts`, which returns directory fields only (`RosterRow` in `lib/types.ts`).
- **Roles.**
  - `accounts_manager` and `ddo` are added to the `Role` enum. They sit just above `data_entry` in `ROLE_PRECEDENCE`, so no existing primary changed.
  - `OFFICE_GRANTABLE_ROLES` in `lib/roles.ts` lists data entry, accounts manager and DDO.
  - `setRoles(…, officeScope)` checks the **change**, not the resulting set. A target outside the admin's office returns 404.
- **`/hr/listing/roles`** opens to an office admin on their own office, with non-grantable roles read-only. `?q=` pre-fills the search, and the roster's Assign Role links there.
- **Deleted `/api/users/[id]/role`.** It wrote a single role and dropped the rest.
- **The sidebar** filters on every role the user holds (`viewer.roles`), not just the primary.

Verified live at Khulna (office 18) by signing in as:

| Account | Employee ID |
|---|---|
| Office admin | 20076010051 |
| Office head | 20002010025 |
| Employee | 20193010105 |

Each got 28 rows and no NID. A resume was refused outside the viewer's office. A grant outside the branch roles was refused, and a grant to another office's staff returned 404. All test grants were reverted.

### Step 3 — the design agreed so far, for when it resumes

- **`SalaryFixation` gets approval states**, along the lines of `draft → submitted (data entry) → checked (accounts manager) → approved (DDO)`, with *returned* possible from any reviewer and from superadmin.
  - **The old version is superseded at approval, never at entry.** Today `supersededAt` is set when a new version is saved, so a pending draft would cut off someone's current pay.
  - **Payroll pays only approved versions.**
  - **Verdict-derived versions skip the chain.** A court verdict is the authority (`lib/salary/verdicts.ts`, `.claude/rules/court-cases.md`).
- **A `PayrollRun` per office-month.** The accounts manager processes and sends it; the DDO approves it. **Bank advice is issued only from an approved run.** Today `SalaryProcess` rows are per employee with no run-level state; see `lib/salary/payroll.ts`.
- This is a schema change on live payroll, so it goes through `npm run db:migration` and the SQL gets read before `db:deploy`. Read `.claude/rules/salary.md` first.

### Step 4 — what switching office admins off payroll touches

Files that gate payroll on `officeadmin` today (from a grep on 2026-11-29):

- `app/api/salary/fixation/route.ts`
- `app/api/salary/process/route.ts`
- `app/api/salary/attendance/route.ts`
- `app/api/salary/slip/[id]/pdf/route.ts`
- `lib/salary/payroll.ts`, `slip.ts`, `heads.ts`, `cases.ts`
- `app/(main)/hr/listing/fixation/page.tsx` and its `_components/ProcessSalaryModal.tsx`
- `app/(main)/hr/listing/salary/page.tsx` and its `_components/SalaryProcessTable.tsx`
- `app/(main)/hr/listing/salary/slip/[id]/page.tsx`
- `app/(main)/hr/listing/bank-advice/_components/BankAdviceTable.tsx`

**Do this only once every office has an accounts manager and a DDO.**
Otherwise nobody can pay anyone. Each of those checks should move to a
payroll-access helper beside `lib/hr-access.ts`, not be rewritten inline.

### The document store (D161)

The client, 2026-11-27: *"I am thinking of implementing aws s3 for pdf+image
storage. Lets do it. I already have an account and I am actively using it for
another project of mine."*

**`lib/storage/`** has three parts:

- **`policy.ts`** (Prisma-free): purposes, size limits, and type detection from the file's bytes.
- **`s3.ts`**: reads the `S3_*` variables only.
- **`index.ts`**: `storeFile`, `storeUpload`, `signedUrl` and `deleteStoredFile`.

There is one `StoredFile` row per object, and **no generic file route**. `npm run storage:check` passed against the configured bucket.

**Open: the bucket is shared with the client's other project.**

- The `S3_BUCKET` in `.env` is the bucket the other project uses.
- After a delete the check returns 404, not 403. That means the key can also list the bucket, so it is broader than Put/Get/Delete.
- I recommended a dedicated bucket and an IAM user limited to `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` on `arn:aws:s3:::<bucket>/*`. The client has not answered yet.
- Switching later only means changing `.env` and copying the objects; the keys are prefixed by purpose.

**Consumers not yet wired:**

- application documents
- SKU artwork
- employee certificates
- DG signatures (currently data URLs in a column)
- BDS PDFs

### Profile photo and signature (D162)

The client, 2026-11-27: *"Now lets implement HR profile photo and signature
upload fetaure now."*

**Built and typechecked; not yet exercised live.** When this was finished, the
dev server was still running with the Prisma client from before the three
migrations, so it did not know `photoFileId` / `signatureFileId`.

**Live test to run first next session**, after restarting `npm run dev`:

1. Sign in as an employee. Open **Profile → Personal Info → Photo & Signature** and upload a PNG photo and a signature.
2. Check that the photo shows on the resume and the ID card, and the signature on the resume's "Signature of Employee" line.
3. Check that `GET /api/employees/<id>/photo?kind=photo` returns 302 for that employee, for their office admin and office head, and for superadmin, and **404 for an office admin of another office**.
4. Try a file over 2 MB (expect 413), and a `.png` that is really text (expect 415).
5. Replace the photo. Check that the old `StoredFile` row gets a `deletedAt` and its S3 object is gone.
6. Remove both images, and leave the test account as it was found.

### Still unanswered

- What `utils/Organogram-latest.xls` is for. It is committed but not read by any code.
