---
description: "Workflow — files moving inside BSTI: desks, seniority, inspection plans, reports, sampling letters and the One Stop counter"
paths:
  - "lib/workflow/**"
  - "lib/cm/**"
  - "app/(workflow)/**"
  - "lib/desk-service.ts"
  - "lib/roles-service.ts"
  - "lib/roles.ts"
---

## Workflow — files moving inside BSTI

**The route map (D135). A service owns a prefix; the shared desks do not.**

```
/workflow                    my files — every service I work on
/workflow/counter            One Stop desk — boxes for any service, letter on each
/workflow/work-order/[id]    the testing bench — one workflow, both disciplines
/workflow/letters/[id]       one letter, printed. No list: reached from the work
/workflow/report             status of every file — office admin/head: own office; superadmin: BSTI (D159)
/workflow/cm/[id]/…          CM: process · order · reports · labels
/workflow/metrology/…        [not built] 12 services, each doing different work
```

**No internal letter has an inbox. Each is read where its work is done**
(D138, then D139). A letter is an instruction about work, and both kinds now sit
on the thing they instruct:

| Letter | Its work | Where it is read |
|---|---|---|
| `wing_head` | the `LabTestOrder` | `/workflow/work-order` (D138) |
| `one_stop` | the `Consignment` — the box | `/workflow/counter` (D139) |
| `applicant` | — | the client surface (D98) |

The FDO's letter to a wing head says *test these parameters on this package*,
and `submitSamplingPlan()` has already written that same sentence as a
`LabTestOrder`; his letter to a counter says *this box is coming*, and the box
is already a row on the counter's screen. A tab for each made one instruction
into two destinations.

**The counter's case was the blunter one: the two screens were the same list.**
Both scoped to `officeId`, both split on whether the box had been handed in, and
the rows strictly **one to one** — one `one_stop` letter per office, and
`@@unique([applicationId, officeId])` on `Consignment` guaranteeing exactly one
box to match. D138 at least had a shape mismatch to excuse it (one letter per
box against one order per package); this had none.

**Moving a letter means moving its substance, not adding a link.** Both times,
the inbox row carried facts the work screen did not — the memo number, who
issued it and when, the urgent basis, the fee *amount*, the due date — and
dropping them would have left a wing head waiting on a box the counter was
refusing over an unpaid fee, or a clerk with no seal number to check.
`lettersForWorkOrders()` and `lettersForCounterBoxes()` return those facts.

**`/workflow/letters/[id]` survives; `/workflow/letters` does not.** A letter is
a printed document and needs a page whichever screen reached it, so
`internalLetterFor()` serves both kinds unchanged — but nothing needs a *list*.
The back link follows the work: a wing head to the work orders, a counter clerk
to the counter. `workflowNav()` is **Files · Work orders · One Stop**.

**The testing sub-workflow is `/workflow/work-order`, not `/workflow/testing`**
(D137, amending D135's placeholder). It is named for the thing somebody opens —
a work order — rather than for the activity, because the FDO's wing-head letter
and the `LabTestOrder` are **one instruction said twice** and the officer knows
it by the letter. It moved out of `/labs/orders` for the same reason: the two
halves of one package were a module apart, so a wing head read the paper on one
screen and did the work on another with nothing joining them. **It sits beside
the shared desks rather than under a service prefix**, because a metrology
sample will arrive on the same bench.

- **The shared three are keyed on something other than the file.** The counter is
  scoped to `Consignment` and never holds an application; the work order is keyed
  on (office, sub-product) and carries no application column at all (D70); the
  board is one person's desk across every service. Putting any of them under a
  service prefix would be claiming a service owns them. **A letter's access is
  still its own** — `addressedToEmployeeId` for a wing head, `officeId` +
  `one_stop` for a counter (D130) — even though neither is listed any more.
- **Testing is one route, not one per discipline.** `LabTestOrder` is keyed on
  (office, sub-product) — order `TO-TG2R-GS94-CMK` carries 7 tests that are
  chemical *and* physical — a branch office head is the wing head for both
  disciplines, and nothing in `ladder.ts` branches on it. Discipline is a filter,
  never a path segment.
- **The testing wing is a shared sub-workflow, not a service.** Chemical and
  physical are one implementation (D133) and metrology will call the same module
  across the contract `lib/cm/lab-progress.ts` models. A service module is a thing
  a citizen applies for; a sub-workflow is work a service hands out and gets back.
- **`/labs` keeps the catalogue, coverage, mapping and registry.** The line is:
  *the catalogue is a table you maintain, the order is a file you work* — and
  since D137 the order is on the working side of it, at `/workflow/work-order`.

**Two kernel rules that keep the eventual split cheap (D135):**

1. **No new service-specific column on `Application`.** A new CM fact gets its own
   table keyed on `applicationId`, the way `InspectionPlan`, `InspectionReport`
   and `SampleLetter` already do — twelve tables do this today and it is why the
   coupling is survivable. `isUrgent` (D134) is the last one that went on the row.
2. **Nothing in `lib/workflow/` may import `lib/cm/`.** True today and verified;
   that single import is what would quietly make the movement kernel CM-shaped.

**Known and deliberately deferred:** `ApplicationState` is one flat enum of 30
CM-specific values and `Application` still carries `factoryId`/`productId`.
Metrology's 12 services would take that enum past 130 values, most inapplicable
to any given file. It is not being split until a second real service exists to
generalise against — the same call D1 made about the monorepo. **Only 4 files
type against `ApplicationState`** (`lib/cm/states.ts`, `applications.ts`,
`inspection.ts`, `StageTracker.tsx`), which is the measured blast radius.

**RBAC is not the axis.** It answers "may this person do X"; the variation across
wings is *what X is and what follows it*. `hasRole()` plus multi-role (D122)
already covers authority, and a new wing adds role names, which is data. Encoding
sequence in a permission matrix gives you `metrology_pcr_stage3_approver` and two
sources of truth that can disagree.

Decisions D57–D59, spec §4.2. `lib/workflow/chain.ts` is Prisma-free (D9),
`inbox.ts` is the server half. Both avoid mentioning CM: `holderEmployeeId` and
`ApplicationMovement` are generic, so the next service that needs a file to move
can reuse them.

- **Additional charge is `Employee.actingOrgPostId`, and the acting post's
  grade wins** (D74). A wing whose Director post is vacant runs on a Deputy
  Director holding its charge — the CM wing does today. Everywhere else the
  *employee's* grade decides seniority; this is the one case that inverts,
  because acting means exercising the post's authority and not your own. So
  `toDesk()` takes section and grade from the acting post, and a DD acting as
  Director (CM) ranks grade 4 inside the wing and passes to the wing's other DD
  by the ordinary rule — which by his own grade 6 `canPassTo` refused. He keeps
  his own desk: two columns, so ending the charge is nulling one field. The
  picker says *"— Director, additional charge"* rather than silently promoting
  him. No history is kept; `toDesk()` is the only reader, so making it a dated
  table later is one place.
- **A file whose holder stops serving is stuck, and only an administrator can
  free it** (D76). `holderEmployeeId` is a person and "nobody holds it" is the
  definition of unclaimed, so a file does not fall back to anyone when its
  holder leaves — it sits at a desk nobody is at. Worse, `pass()` lets only the
  holder move a file, and a retiree who has given up their desk has no
  `sectionUnitId`, so `canPassTo()` refuses before it looks at grade. D75's
  sender exemption does not help, because the section check comes first.
  `npm run fix:orphaned-files` moves each such file to its office's head — where
  it would have gone had the holder never received it — and writes a
  **`reassign`** movement. Not an `up`: nobody sent it, and "sent up by
  <retired officer>" is a lie in the one feature spec §8 calls most of the
  perceived value of the system. `fromEmployeeId` still names who was holding
  it, so the break in custody stays visible. **There is no screen for this** —
  reassignment is on the step 8+ list and the script is the only way to do it.
- **A retired officer may never be handed a file** (D75). `Desk.isActive`,
  checked on the candidate and **never on the sender** — a file already in a
  retired officer's hands must still be movable out of them. Office scoping is
  `employeesOfOffice()`, which asks where somebody works and not whether they
  still do, so without this a retiree holding a desk stayed in the picker.
- **A person may hold several roles** (D122). `User.roles` is the authority and
  `User.role` is the highest-precedence member of it, kept in step by
  `setRoles()` in `lib/roles-service.ts` and **nowhere else**. Ask
  `hasRole(subject, "x")` — never compare `role`, which grants the top role and
  silently refuses every other one the person holds.
  **`hasRole()` falls back to the primary when `roles` was not selected**, so a
  query that forgot the array is never *more* permissive than before, only
  less. That is what made the change safe to land without sweeping all 83
  comparison sites: precedence puts `superadmin` first, so only checks for a
  **non-top** role could newly be wrong, and those were converted by hand.
  **The session cookie carries the primary only** — a secondary-role check must
  go through `getViewer()`, which reads the row.
- **`office_head` is its own role.** It receives an office's submitted
  applications; `officeadmin` does not. Payroll authority and file-routing
  authority are different jobs. Until D122 `User.role` was one
  enum, so nobody could be both — and granting `office_head` silently removed
  `officeadmin`, which is why `import:office-heads` had to move payroll to
  another desk at 14 of 23 offices. A person may now hold both.
- **A desk that has handled a file keeps seeing it** (D77). `touchedBy()` reads
  the movement log, so standing is a *fact about the file* rather than a
  permission somebody granted — and it carries no power, because every action
  still keys off holding it. A file used to vanish the moment you passed it on,
  which is right for "what is on my desk" and wrong for everything else: the
  officer who wrote the inspection report is the one the applicant telephones,
  and he could not answer. Both directions of the log count — `toEmployeeId` is
  every desk that held it, and `fromEmployeeId` adds the office head who
  received and passed down in one sitting. Deliberately **not** office-scoped: a
  person who handled a file and has since transferred still handled it.
- **Reading a file and working it are two pages, each with its own button on
  the board.** `/workflow/[id]` is the preview — what the applicant filed, its
  attachments and its fees, server rendered with almost no client JS.
  `/workflow/[id]/process` is the work: corrections, the inspection plan, the
  office order, and where the file has been. An officer approving a visit should
  not scroll past six cards of sub-products to reach the button, and one
  checking a declared capacity should not scroll past the control that issues an
  office order. **Not tabs** — a tab bar on the preview reads as "the process
  lives inside the preview" when it does not. The board's Process button is
  **named for the work waiting there** (*Review*, *Plan inspection*,
  *Inspection plan*, *Record the visit*, *Continue the visit*) for whoever holds
  the file, so nobody has to learn which page plans a visit. **It never names a
  document** (D146): it read *Office order* once the plan was approved, while
  the card already carried a chip linking to the office order itself — two
  controls with one name going to different places — and the office order is the
  one thing on the process page that cannot be acted on.
  `FileShell.tsx` holds the shared header and the `Card`/`Row`/`Empty` helpers
  so the two pages cannot drift apart.
- **The process page runs newest first** (D148): testing · letters · reports ·
  sampling · found at factory · inspection · review. Each panel renders only
  once its stage is reached, so newest-first puts the live one at the top at
  every stage with no per-state logic, and the file reads backwards the way
  somebody picking it up asks about it — what is happening, then how it got
  here. Add a new panel at the position its stage *ends*, not where it starts.
- **A finished dispatch collapses** (D148). `LettersPanel`'s issued view is
  three closed `<details>` groups — laboratory, applicant, One Stop — with the
  count and the **serial range** on each closed row: consecutive numbering
  across one dispatch (D95) only helps if the officer can see the range without
  opening anything. Nine cards that never change again had been burying the one
  panel that does. The rows are links — `/workflow/letters/[id]` for a wing
  head's and a counter's, `/public/applications/[id]/letter?office=` for the
  applicant's own copy (D98, D128).
- **`/workflow/[id]` is the whole file, read-only** (D80) — the application
  preview, the attachments and the fees, for every officer on its flow.
  `canViewApplication()` is the named rule and it is the same standing that puts
  a file on your board (D77): you hold it, you have handled it, it is your
  office's and you are its head, or you are a superadmin. Reading is not acting
  — every action still keys off *holding* it and `pass()` re-checks on the
  server. **A refusal is `notFound()`, not a 403**, for the reason D71 gives:
  a distinguishable refusal would let any member of staff enumerate which
  application numbers exist and which office holds them.
- **The review closes when the file is marked ready.** `reviewIsClosed()` in
  `lib/cm/inspection.ts`; the panel that raises a shortfall disappears rather
  than offering a button the service would refuse.
- **The inspection plan travels with the file** (D82). `lib/cm/inspection.ts`.
  Whoever holds the file proposes a date and a team; every desk above may
  **correct** it, because a senior officer who cannot change a plan he is
  accountable for has to send it back instead — a round trip for a typed date.
- **Proposing and sending are two acts, and the sending is what moves the
  file.** Saving the plan leaves it on the proposer's desk so he can come back
  to it; **Send for approval** returns the file to whoever handed it down and
  sets `inspection_pending_approval`. Without that step the plan sat saved on
  the proposer's desk: he could still edit it and his senior had nothing to
  approve. Editing and approving both key off *holding* the file, so the
  hand-off is the only thing that has to be right for both to follow.
- **The approver is whoever handed the file down** (D84) — not the office head,
  and not a senior the sender picks. `delegatorOf()` reads the most recent
  `down` movement addressed to this desk: he delegated the work, so the plan
  returns to him. **There is nothing to choose**, and offering a list of seniors
  both asked a question the file's own history already answers and let the wrong
  person be chosen. Only `down` counts: a `receive` has no sender, an `up` came
  from somebody junior, and a `reassign` was an administrator moving a stranded
  file rather than a superior delegating work. Because the target is derived
  rather than chosen, the hand-off is written directly instead of through
  `pass()` — the chain test exists to stop an arbitrary sideways move, and there
  is no choice here to abuse — and it is recorded as an `up` so the desk flow
  reads the same. The proposer may never approve his own plan, and the approver
  must **hold** the file. The inspection and sampling reports will take the same
  rule.
- **Approval hands the file back down to whoever proposed the plan.** He is the
  officer going to the factory — he estimates the samples, takes the tokens,
  seals them and writes the report — so leaving the file on the approver's desk
  put every one of those at the wrong desk. Recorded as a `down`, which also
  makes the return journey right by itself: `delegatorOf()` then resolves to the
  approver, so the report goes back to the same officer who approved the plan.
- **Approval issues the office order**, and it is an official letter (D85).
  `/workflow/[id]/order` renders it on the government letterhead — `GovHeader`
  with `orgForOffice()`, so a Barishal order carries Barishal's address — naming
  the company, the factory, the product, the date and the team, signed by the
  approver. **The screen and the PDF are the same page**: the toolbar is
  `print:hidden` and Puppeteer loads that URL, exactly as the salary slip does,
  so there is no second layout to keep in step. `GET
  /api/workflow/applications/[id]/order/pdf` is the download.
- **The order number is a memo number**, `বিএসটিআই/<office>/পরিদর্শন/<serial>/<year>`
  — the shape `generateMemoNo()` builds for the bank advice. Numbered at
  approval and not at proposal, for the same reason an application number waits
  for submission: a number quoted to a factory should mean a visit that will
  happen. Stored with ASCII digits so the serial parses, printed through
  `toBengaliDigits()`. It appears on the board row and in the desk flow, so
  every desk sees it. **An approved plan cannot be edited or sent back** —
  changing the date means a fresh order, not an edited one.
- **What the officer finds at the factory goes on the *application*, not on
  the letter** (D89). A sub-product or variant added to the sampling letter
  alone would be sealed and tested but never applied for — no routing, no
  parameters, no test fee, and a licence that does not cover the article the jar
  came from. `declaredBy` keeps the two apart so "did they under-declare, or did
  we find more" stays answerable (D67), and the applicant's declaration is never
  rewritten. Adding one changes the sampling grid and the test fee by itself,
  because both read `ApplicationSubProduct`.
- **A line the applicant declared but is no longer making is struck out, not
  deleted** (D91). A factory may discontinue a product between applying and the
  inspection, and the officer is the one who finds out.
  `notInProductionAt` on `ApplicationSubProduct` and `ApplicationSku`, and
  everything downstream ignores it: no sampling cell, no box, no test fee,
  nothing licensed. **The declaration stays on the file**, because "what did
  they say they made" is asked in disputes and a deleted row cannot answer it —
  the same discipline as `declaredBy`. Reversible until the jars are sealed.
- **He may remove only what he added.** `removeSubProduct` and `removeSku`
  refuse a row whose `declaredBy` is `applicant`: deleting the applicant's
  declaration would erase it, and "did they under-declare, or did we find more"
  stops being answerable the moment either side can rewrite the other. The
  Remove control renders only on his own findings.
- **Amendments close when the jars are sealed.** The plan cannot be regenerated
  (`commitSampling` refuses), so a variant added afterwards would be licensed
  without ever having been sampled. Both `addSubProduct` and `addSku` refuse,
  and the panel hides rather than offering a button that will.
- **The visit's working is not everyone's to read** (D90).
  `inspectionAudience()`: the visiting officer always; the desk it was **sent
  to**, once sent; everyone with standing once **approved**. D80 gives every
  desk that handled a file the right to read it, which is right for the
  application and wrong for a report being written — a senior reading a draft
  either corrects work that was going to be corrected anyway or forms a view of
  a visit from notes. The sampling plan, the labels and the printed report all
  follow the same rule, so a link cannot outrun the panel that offers it.
  **A superadmin is not exempt**: the point is not access control against
  administrators, it is that unfinished work is not somebody else's to read.
- **The inspection report and the sampling record go up together** (D92) —
  they are one visit. Splitting them would let a senior approve a report about a
  factory whose samples he has not seen, or clear a set of jars without the
  findings that justify drawing them. Sending is refused until the jars are
  sealed, for the same reason.
- **The approving desk has three answers, because a visit is either sound, or
  wrong on paper, or wrong in the factory:**
  - **approve** — numbered, and the file goes **straight back to the officer**,
    because the letters that follow are his to issue and a file parked on the
    approver's desk is a day lost for nothing.
  - **send back** — the paperwork is wrong. Down to the officer with a note,
    `submittedAt` cleared; nothing on the application reopens and the samples
    stand.
  - **factory not ready** — a `FactoryDevelopmentNotice` goes to the applicant
    and the file waits on **them** (`awaiting_factory_development`). **Not a
    shortfall**: a shortfall reopens fields on a form, this asks for work in a
    building. The visit and its samples stay exactly as recorded, because a
    re-inspection is a *second visit* and rewriting the first would lose the
    finding that caused it.
- **The visit produces two documents, and one of them has no state** (D96).
  `/workflow/[id]/sampling-report` prints what was drawn — the sealed boxes,
  their seal numbers, the specimens with their brand, variant and size, the
  destination laboratory and how many parameters each order carries — under the
  **inspection report's number**, not one of its own. No submitted flag, no
  approver, no serial: one visit, one approval (D92), and a separate serial
  would imply the two could be decided apart. `samplingBoxesFor()` in
  `lib/cm/sampling-report.ts` reads the rows; the officer types only
  `samplingRemarks`, the part no row holds — quantity drawn, condition of the
  goods. Both documents are linked together wherever either is offered, so
  nobody approves one having read the other.
- **The sampling *screen* is the officer's; the sampling *report* is the
  chain's** (D97). `SamplingPanel` estimates counts, generates tokens and seals
  boxes, so it renders for the visiting officer alone — it stayed on every desk
  after approval because D90 widens the audience for the *work*, and a
  supervising desk was handed a tool for a job it does not do. It reads the
  document instead.
- **The letters after an approved visit are derived, then issued by the
  officer** (D95). Which letters are needed comes from the sealed boxes — one to
  each laboratory's wing head, one to the applicant, one to each One Stop
  counter — so a laboratory cannot be forgotten, the same reason destinations
  are derived and not typed (D69). But he *issues* them, in his own name:
  approval says the visit is sound, and these letters describe his samples.
  Approval hands the file straight back to him (D92), so there is no extra hop.
  **All at once** — a partial dispatch means a laboratory expecting a box the
  applicant was never told to carry — and **refused while anything is
  unaddressed**, with every obstacle listed at once so an administrator fixes
  them in one go. Issuing twice is refused; a corrected letter is a fresh letter
  with its own number, `বিএসটিআই/<office>/নমুনা/<serial>/<year>`, consecutive
  across one dispatch so a gap means a letter that never went.
- **The applicant's letter lives on the client surface** (D98).
  `/public/applications/[id]/letter` renders নমুনা জমাদান পত্র on the government
  letterhead, with the PDF at `/api/client/applications/[id]/letter/pdf`. It
  **cannot** live under `/workflow` — that prefix is INTERNAL-only (D12), so the
  one person the letter is addressed to is the one person who could not open it
  there. `applicantLetterFor()` in `lib/cm/letter-view.ts` builds it from the
  consignments themselves, so a box cannot be left off the instruction that says
  where to carry it. **Seal numbers are printed in full** — they are what the
  counter checks a box against (D72). `SampleLetterNotice` repeats the substance
  on the application page above the form, beside the shortfall notice and for
  the same reason: there is no notification channel, so the page *is* the
  notice, and a box already handed in shows as received rather than as an
  outstanding errand.
  **`ModuleNavbar` is now `print:hidden`**, which it needed to be the moment a
  client surface printed a real document — a page under
  `app/(public)/public/` cannot opt out of that layout's chrome.
  **The delivery window is a stand-in.** `SAMPLE_SUBMISSION_DAYS` is 14 in
  `policy.ts` with the reasoning (D8); it is printed as guidance and **nothing
  enforces it**, because refusing a real sample over an invented deadline is
  worse than accepting a late one.
- **The applicant gets one letter per destination office** (D128), not one
  compiled sheet describing every journey. A compiled one cannot be handed in
  anywhere: the counter taking the Khulna box cannot tell which paragraph is
  theirs, and the applicant cannot leave the paper behind when it is accepted,
  because the other two errands are printed on it. `?office=` selects one;
  omitted, the earliest is used, which is what an older link means and what a
  single-box file needs.
- **Issuing the letters demands the testing fee, in the same act** (D129).
  `Application.testFeePoisha` and `state: test_fee_demanded`. It is the first
  moment the fee is a real number — sub-products settled, destinations chosen,
  boxes sealed — so the sum across every laboratory is finally computable (D62).
  **The amount is stored, never recomputed**: prices move, the urgent-fee
  apportionment is still waiting on D100, and an applicant told ৳4,000 must be
  charged ৳4,000. **The demand is a state and a figure, not a `Payment` row** —
  a payment needs a payer and the issuing officer is not it, so the row is
  raised when the applicant starts checkout, exactly as the application fee is.
  `submitConsignment()` refuses while it is unpaid and names the amount.
  `testFeeFor()` is the only place a test fee is summed; do not re-sum it
  locally, not even in a one-off.
- **A generated letter's data table is a full grid with merged grouping cells,
  and a list gets one row per item.** Set on the wing-head letter 2026-09-14 and
  the shape every printed document should follow from here.
  - **Every `th` and `td` carries `border border-theme`** — ruled on all four
    sides. The CM documents used to rule only the rows (`border-y border-rule`),
    which reads as prose in columns; the bank advice already had verticals, and
    this settles the two families on the gridded one.
  - **A list belonging to a row is rows, not a joined string.** Each parameter
    gets its own `<tr>`, and the grouping columns — serial, package, jar count —
    are `rowSpan`-merged across them, emitted only on the first
    (`paramIndex === 0`, inside a `React.Fragment`). Joining them with `;` in one
    cell was compact and unreadable, and it cannot be scanned down.
    **This is how the wings' own `.xlsx` parameter files are laid out** — the
    merged article cell that `prisma/import/xlsx-grid.ts` exists to resolve — so
    the letter now looks like the document it was derived from, which is what the
    officer reading it already knows how to read.
  - **The leaf column zebra-stripes by index**, `bg-rule/60` on even rows: with
    twenty parameters under one merged cell the eye needs a rail to follow.
  - The header row keeps `bg-rule/20`, `font-semibold`, `text-left`.
  - A **label/value** table — box number, seal number, application number — is
    not this. It stays the two-column `bg-rule/20` key against a plain value; the
    grid is for tabulated data with a repeating shape.
  Print colours already survive: the document's `@media print` block sets
  `print-color-adjust: exact`. Keep it when adding a new document.
- **The wing-head letter names the tests routed to that office, and says on
  what basis** (D134). Two things it used to get wrong. It printed a *count*,
  and the count was the catalogue package's — so application 26's Ceramic Tiles
  read "9 tests" on all three of its letters while Head Office was sent 1,
  Faridpur 7 and Khulna 1. The names come from `LabTestOrderItem` through the
  D133 crossing (consignment → registration → sample → order), gathered per
  *order* rather than per jar, so the letter says what the bench will work from.
  **The counter still gets a count** — it takes the box at the door and never
  opens it.
- **Urgent testing is chosen when the letters are issued, and nowhere else**
  (D134). `Application.isUrgent`, one flag for the file. The same act fixes the
  fee (D129), so it is the last moment the choice can be made and the first at
  which it can be charged for; `LettersPanel` shows both totals and both
  turnarounds before the officer commits. **`issueSampleLetters()` flips the
  file's `LabTestOrder`s in the same transaction** — a letter saying জরুরি over
  a normal-priority order is the one disagreement this must not produce — and
  the route reads `body.urgent === true` and nothing looser. **The urgent total
  is the sum of `urgentFeePoisha`, never the normal one doubled**:
  `priceUrgent()` writes the same figure as normal for a test that cannot be
  hurried (D102), so doubling charges for speed no bench can deliver. On the
  paper the badge is a **border and bold type, not a colour** — the letter is
  photocopied and a red panel prints grey — and it is stated either way, so a
  letter with no badge is never ambiguous.
- **A letter names an office, never a laboratory** (D130). `SampleLetter.labId`
  is null on everything issued since, and `officeId` is set on all three kinds.
  Since D116 the destination is an **office**, accountable for the testing
  whether it runs on its own bench or sends it out, and the office is what
  decides. It used to hold the destination office id in `labId` — a column whose
  foreign key points at `Lab`. **Office ids run 1–23 inside lab ids 1–46, so
  every one of them was a valid lab id** and the database took it in silence;
  Khulna's wing head was issued a letter naming *Physical Lab, Barisal*. The
  same collision that put the wrong lab on the sealing screen. Never pass an
  office id to anything keyed on `Lab`, and name the variable for what it holds.
- **A sampling letter is read from the letter, not from the file** (D130) —
  though since D138/D139 there is **no inbox of either kind**: a wing head reads
  his on the work order, a counter clerk reads his on the box. The access rule
  below is unchanged and is still what decides who may open the paper at
  `/workflow/letters/[id]`.
  `lib/cm/letter-inbox.ts`. `canViewApplication()`
  grants the file you hold, handled, or head the office of (D80) — and the
  officer a letter is addressed to is **none of those**: a Faridpur inspection
  sends a box to Khulna, whose officer is asked to expect samples on a file that
  will never reach their desk. Every addressee was refused and the letters had
  no reader. Access is the letter's: `addressedToEmployeeId` for a wing head,
  `officeId` + `one_stop` for a counter, plus anyone with standing on the file.
  A refusal is `notFound()`, per D71. The applicant's letter is deliberately
  *not* here — it lives on the client surface (D98).
- **The wing-head letter is blinded; the counter's is not** (D71). Testing-wing
  staff get the package, the box, the seal and the jar count and never the
  company, the factory, the brand or the application number, because the variant
  *is* the applicant's identity. A counter hands the box back and forth with the
  person carrying it and checks the fee against their file, so it names them.
- **The `/workflow` navbar is built from what the viewer holds**,
  `workflowNav()` in `lib/workflow/nav.ts` (Prisma-free). The counter and the
  letter inbox both answer `notFound()` to someone without them, and the board
  used to link neither — so a One Stop clerk could only reach their own screen
  by typing its URL. **Work orders joined it on the same terms** (D137):
  `workOrderCountForViewer()` is the flag, so a CM officer is never offered a
  bench and a wing head gets the tab the moment a letter is issued, because
  issuing one creates the order in `awaiting_sample`. That count and
  `ordersForViewer()` share `visibleOrdersWhere()` — a navbar offering a screen
  the board then shows nothing on is the dead-link rule broken in a costume.
  **The letters entry is gone** (D139): the nav is Files · Work orders · One
  Stop, and every internal letter is reached from the work it instructs.
- **The One Stop counter is a desk, not a person** (D93). `one_stop` is a role,
  so the counter keeps working when the officer on it changes, and
  `/workflow/counter` lists what is coming to their office.
  **One office has a counter clerk** — JEB-UN NESA at head office. Faridpur and
  Khulna have boxes coming and nobody holding `one_stop`, so those boxes cannot
  be received and their letters have no reader. One grant each at
  `/hr/listing/roles`.
  **The box is the counter's work order, and its letter is on the card** (D139)
  — memo number, who issued it and when, urgent or not, the seal to check, the
  jar count and the applicant's due date, with the paper one click away.
  `lettersForCounterBoxes()` in `lib/cm/letter-inbox.ts` supplies them, and the
  join lives there rather than in `consignmentsForCounter()` because
  `lib/workflow/` may not import `lib/cm/` (D135) and the counter is
  service-agnostic — a metrology box will arrive with a metrology letter. The
  seal and jar count render **even when no letter resolves**, because a box with
  no readable letter still has to be checked against its seal.
  **Boxes are listed by the *laboratory's* office, not the file's** — the
  applicant carries each box to the office of the lab that will test it, which is
  often not the office the application belongs to, and a counter scoped to its
  own office's files would miss exactly the boxes walking through its door.
  It is scoped to `Consignment`, never to `Application`: the counter never holds
  a file. **Payment is read-only to it and always will be** (spec §5.2) — a
  counter that could mark a file paid is a counter that can be argued with.
- **Sampling and the report are the visiting officer's work alone** (D88) —
  whoever proposed the inspection plan. A senior desk supervises and approves;
  it does not seal jars or write up a visit it did not make. **Holding the file
  is not enough for these two**, unlike everything else on the process page,
  because the file passes back through the approver's hands and he would
  otherwise inherit the officer's job with it. The panels still render for a
  reader — with the fields disabled and saying why — since the approver has to
  read what he is approving.
- **The FDO's sampling screen** (D87) sits on the process page once the plan is
  approved — sealing samples for an unauthorised visit would be jars nobody sent
  anyone to collect. `lib/samples/screen.ts` assembles it; the arithmetic stays
  Prisma-free in `plan.ts`.
- **A BSTI bench beats an outsourced one, wherever it is** (D141). Preference:
  the officer's choice · our own bench · any office's bench · our own office
  outsourcing it · any office outsourcing it. An office that outsources is a
  valid destination and stays accountable (D65), but it is not the *better* one
  when BSTI can run the test itself — that pays an outside laboratory for work a
  bench down the road does, and adds a referral, a courier and a second pair of
  hands to the custody chain. The FDO may still choose to outsource; his choice
  beats every rule.
- **Ties are broken, not raised, and that is what killed the second picker.**
  Within a tier: keep it here if we can, else the standing preference, else an
  office **already receiving another test of this sub-product** (fewest boxes —
  a fresh office is one more counter to visit and one more seal to check), else
  the lowest office id. D125's objection is answered rather than overruled:
  defaulting silently was wrong when the answer was invisible and permanent, and
  is safe now that every test shows its destination, its alternatives and the
  rule that placed it. `openChoices` is gone.
- **Every routed test shows where else it could go, and the officer may move
  it** — not only the ties. `openChoices` holds only what *nothing* could
  settle, so the moment a route resolved by any rule the test dropped off the
  screen and its destination became unchangeable. Two consequences, both live on
  application 26: a choice the officer had already made was invisible and
  unrevisitable, and a test the receiving office covers **by sending it out**
  (D65) could never be handed to an office with a real bench for it — Faridpur
  outsources *Breaking strength in N* while Dhaka and Khulna both run it.
  `resolveDestinations()` always let the officer's choice win over every rule;
  what was missing was a control that reached it. **The default is unchanged** —
  keep it here if we can, else the standing preference, else the sole candidate
  — and *clear* returns a test to the rule rather than pinning it to the office
  the rule happens to name today.
- **Where several offices can run a test, the officer chooses** (D125). The
  order is **chosen → here → preferred → sole**: an explicit choice wins over
  everything, a standing `RoutingPreference` only pre-fills. The choice is
  `ApplicationParameterDestination` — **per application**, the same split as
  `SampleRequirement` against `OfficeSampleRequirement`, because it is a
  decision about one consignment and should not silently become policy.
  Only capable offices are offered, and `setParameterDestination()` refuses the
  rest itself rather than trusting the picker. **Nothing can be sealed while a
  test has no destination** — a specimen with nowhere to go is a jar nobody can
  account for.
- **The sampling plan names every test routed to each destination**, grouped
  physical then chemical — the order `/labs/coverage` uses, so the same package
  reads the same way on both screens. It showed three names and *"+4 more"*,
  which is D134's fault in a smaller costume: the officer is deciding how many
  jars to seal for that office, and that turns on *what* is being run — a test
  that consumes the specimen needs its own jar — so the four he could not see
  were the ones that might have changed his answer. On application 26 the hidden
  four at Faridpur were **all three chemical tests** plus one physical.
- **Destinations are derived, counts are entered** (D69), and the screen says
  which is which. Every row is resolved from `LabRouting` — the officer cannot
  forget a lab or prepare a box nobody needs — and the one unknown is specimens
  per variant, which turns on sample quantity and destructive testing, the
  A§1.2 data nobody has collected.
- **A remembered figure is a suggestion, never a default.** It was agreed for a
  different consignment of the same sub-product, so filling it in silently would
  make last month's quantity this month's decision. It renders as
  *"2 last time — use it"*.
- **A cell resting on seeded routing says so** (D66). Nearly every one of the
  109,802 rows still points at the owning head-office section, and a destination
  nobody has chosen is not the same fact as one an office decided.
  `/labs/coverage` is where an office replaces them wholesale and
  `/labs/mapping` cell by cell.
- **Only `ref` is printed on a label** (D68). `/workflow/[id]/labels` renders a
  cut-up sheet with the QR to `/s/<ref>`, the sub-product, the size and the
  specimen number. **The brand is deliberately absent** — the variant *is* the
  applicant's identity (D71) — and `cmCode` and `labCode` are not even fetched.
  The QR is generated to SVG **on the server** (`qrcode`), so nothing reaches
  the client bundle and the same markup screens, prints and goes into a PDF.
- **Sealing is one irreversible act and the button says so.**
  `commitSampling()` refuses to run twice: the jars are about to leave in the
  applicant's hands, so a second plan would be specimens nobody can account for.
- **The inspection report is the wing's own form, improved where our data
  allows** (D86). `lib/cm/inspection-report.ts`; the catalogues
  (`INSPECTION_CONDITIONS` ×5, `INSPECTION_MARKINGS` ×9,
  `INSPECTION_NARRATIVE` ×11) are in `policy.ts`, taken from
  `utils/inspectionReport.html`. Three deliberate differences from the paper:
  - **Production as *found*, beside production as *declared*.** The paper form
    has one capacity box; we already hold what the applicant claimed in
    `ApplicationProduction`, so the report records what the officer saw next to
    it. "Did they under-declare" is the question an inspection exists to answer,
    and one box cannot ask it.
  - **Nothing is re-typed that the file already holds** — product, BDS numbers,
    company and factory are printed as context, not asked for. The paper asks
    because paper cannot look them up.
  - **The checks are rows, not columns.** Five conditions, nine marking items,
    eleven narrative sections: a column each means a migration every time the
    wing adds one, the same reasoning as the shortfall points.
- **The attachments the paper form wants are text.** There is no document store,
  so recording a file nobody can reopen would be worse than asking for the
  substance in words.
- **`reportGaps()` returns every gap at once**, so an officer fixes them in one
  sitting rather than meeting the next one after each save — the shape
  `missingForSubmission()` uses on the applicant's side. Sending is refused
  while any remain.
- **The report follows the same path as the plan**: written by the holder, sent
  to whoever handed the file down (D84), approved by him, numbered
  `বিএসটিআই/<office>/পরিদর্শন-প্রতিবেদন/<serial>/<year>` at approval. It is
  readable and downloadable **once sent up**, not only once approved — the
  senior approving it has to read it as a document.
- **[ASSUMPTION] The letter's Bengali wording is drafted, not supplied.** It
  follows the bank advice's register, which is the only other official letter
  the system issues. The facts in it are real; the sentences need a CM Wing
  officer's eye.
- **The proposer is on the team by default** — he is the one going, and making
  him tick his own name is a step that is wrong every time it is skipped. Only
  for a plan that does not exist yet: re-adding him to a saved plan would put
  him back on a visit a senior desk had removed him from.
- **The team picker is searchable and grouped by `groupByRank()`** — the same
  table the pass-down list uses, so an officer sees his colleagues under the
  same headings wherever he chooses from them. It matters here for the reason it
  mattered there: ten of the CM wing's Field Officers and six of its Assistant
  Directors are all on grade 9.
- **The team is chosen from the proposer's own section, not the office.** Head
  office has 392 desks and an inspection team is drawn from the wing that owns
  the file, so offering the building turns a short choice into a search and
  invites a Metrology inspector onto a CM visit. The section is
  `Desk.sectionUnitId`, the one the workflow chain already uses, so "who is in
  my wing" has one answer across the module. It **falls back to the office when
  the proposer holds no desk** — 249 of 731 do not, and an officer who cannot
  name a team cannot plan a visit at all — and the panel says so rather than
  silently widening the list.
- **Team members are rows, and replaced rather than merged.** A list diffed on
  save leaves somebody on the visit because nobody remembered to remove them.
  Each named officer is checked against the serving roster: a plan is an
  instruction to people.
- **Corrections are a loop between the holder and the applicant** (D81), run
  from `/workflow/[id]` and answered on the applicant's own application page.
  `lib/cm/shortfall.ts` is the server half; the rules are Prisma-free in
  `states.ts` (`editScope`) and `policy.ts` (`SHORTFALL_SECTIONS`).
- **Packaging artwork is marked per variant** — `artwork:<applicationSkuId>`.
  A licence covers every brand, size and flavour separately and each is sold in
  its own wrapper (D53), so "the artwork is wrong" is a statement about one jar;
  reopening every variant's artwork because one label is wrong invites the
  applicant to replace wrappers nobody questioned. The targets are **dynamic**,
  unlike the sections and the document checklist, so `raiseShortfall` checks the
  SKU belongs to that application before storing the point.
  **An artwork-only permission writes only the artwork**, enforced in
  `updateSku` and not in the form: the variant editor posts the whole article,
  so comparing what changed would let a resubmitted brand name through on a
  technicality. Everything but the label columns is simply not written, and the
  applicant gets a narrow "replace artwork" control rather than the editor.
- **A shortfall is an edit permission, not a note.** The officer ticks points
  from a closed list and each becomes a `ShortfallItem` row naming what
  reopens — a section like `production`, or `document:<kind>` for one paper.
  `editScope()` turns those rows into "may I write this", and **both the page
  that greys a step out and the route that refuses the write call it**, so they
  cannot disagree. A free-text note could not be turned into a permission, and
  reopening the whole application invites changes nobody asked for after the fee
  is paid.
- **The file never leaves the officer's desk during a round.**
  `holderEmployeeId` is untouched; the *state* is what says the applicant owes a
  response. Handing it back would put it in an applicant inbox that does not
  exist.
- **It runs any number of rounds** — the client's rule, which settles the
  "maximum rounds" half of §10 #7 — and ends when the officer marks the file
  ready, which is the existing `review_passed`. Nothing checks that a marked
  point was *actually* corrected: that judgement is the officer's, which is why
  the file goes back to him to look again.
- **There is no notification channel.** No mail (client addresses are often
  `@mobile.bsti.invalid` placeholders) and SMS is not enabled, so the panel on
  the application page *is* the notice. Do not describe the applicant as
  "notified" until a channel exists.
- **The attachments panel says the bytes are not stored.** The kernel document
  store does not exist, so an officer must not open that list believing BSTI
  holds the applicant's trade licence.
- **The desk flow is on the board**, collapsed, one query for every row
  (`flowsFor()`), rendered through the same `describeMovement()` the server half
  uses (D9) so a reassignment reads identically wherever it appears.
- **A file is held by a person**, `Application.holderEmployeeId`, and every
  hand-off writes an `ApplicationMovement`. "Nobody holds it" *is* the
  definition of unclaimed — there is no parallel state to disagree with.
- **Seniority is the pay grade, then the designation within it** — `seniority()`
  returns the pair (D78). The organogram puts a branch Director in the Executive
  unit beside their stenographer while the officers sit in sibling units, so
  depth is useless. It is the **employee's** grade, not the post's: an officer
  on grade 9 may sit on a post graded 11.
  **`Posting.orgPostId` is null on every row** — the organogram link is
  `Employee.orgPostId`. Read the posting's org post and every desk gets a null
  section and no chain.
- **The grade alone is not an order, and that is not a detail.** Assistant
  Director, Field Officer, Examiner, Inspector and Senior Examiner are *all*
  grade 9 — 16 of head office's 22 CM desks sit in that one band. By grade they
  were all peers, so an AD could not hand work to a Field Officer, which is the
  processing chain the spec names: office head → AD (CM) → FO (CM). The tie is
  broken by `deskRank()`, **the same table the picker groups by**, so the two
  can never disagree about who is senior. Purely additive: it only changes pairs
  that tie on grade, so nothing that worked before can break. 3,423 possible
  hand-offs became 4,730, and the desks that could reach nobody at all went from
  5 to 0.
- **An empty pass-down list is two different facts, and the board says which.**
  `candidates()` returns nothing both when the chain genuinely ends with you and
  when you hold **no organogram post at all** — and the second is an
  administrative fault somebody has to repair, not a fact about the file. 251 of
  731 employees hold no desk, so this is not a corner. The button used to be
  disabled with a `title` of *"No more junior desk in this section"*, which for
  a desk-less holder was true of nothing: he had no section. `deskOf()` answers
  it in one lookup the board already had the actor for, and the administrative
  case is stated **on the page rather than in a `title`** — a tooltip is
  invisible on a touch screen and easy to miss on any.
- **Pass down reaches your own level or below; send up is strictly senior**
  (D79). Sideways is a `down`. An earlier reading of D58 made same-level desks
  unreachable in either direction, on the theory that a sideways move would make
  "who holds it" a matter of who clicked — it does not, because the holder is a
  single column and every move is appended to `ApplicationMovement`, so the
  chain reads back whatever route it took. And it was wrong about the office: a
  section holding six Assistant Directors expects the one covering that product
  line to take the file from whoever received it. The two directions stay
  disjoint and together cover the section — verified over all 5,640 head-office
  pairs, none in both lists and none in neither.
- **An office head passing down is exempt from the grade test**, because an
  acting head is the top of their section whatever their own grade — which is
  the whole reason it is a role and not a designation.
- **252 of 731 employees have no `orgPostId`**, so they have no section and
  cannot be handed a file — 114 of them daily basis, who hold no sanctioned post
  by definition. See "Desks" above: what remains is organogram gaps, not
  missing matching. **No office head is among them any more**, so every office
  can at least start a file moving.
- **The status report reads, it never records** (D159). `lib/cm/status-report.ts`
  gathers the facts in one query; `diagnose()` in `status-diagnosis.ts` decides
  who a file waits on and whether it is on track, overdue or **blocked** — blocked
  meaning nobody *can* move it (retired holder, holder with no desk, no office
  head, no counter clerk), with the fix named. **A new state or a new wait goes
  into `diagnose()`**, or it falls back to the stage blurb and the desk
  threshold. Thresholds are `idleThresholdDays()` in `policy.ts` and only flag.
  It lives in `lib/cm/` because it reads CM tables; `lib/workflow/` still may
  not import it, which is why `workflowNav()` takes a `report` flag.
