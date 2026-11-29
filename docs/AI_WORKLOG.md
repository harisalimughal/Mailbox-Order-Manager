# AI Worklog: Mailbox Order Manager

## 1. Planning Approach

Split the work into phases, architecture first, then implementation in
the priority order the task brief gives:

- **Phase 0:** planning and architecture. Talked through the design with
  Claude Code before writing any code, wrote it down in
  `docs/ARCHITECTURE.md`, caught a few mistakes (below), fixed them.
- **Phase 1:** project setup, database, core order logic and tests
- **Phase 2:** provider abstraction and background worker
- **Phase 3:** authentication and RBAC
- **Phase 4:** customer and admin dashboards
- **Phase 5:** final testing and bug fixes
- **Phase 6:** documentation and demo video

Small commits per phase, not one big commit at the end.

## 2. Key Claude Code Prompts

1. "yes architecture decision first". Wanted the design argued through
   before any scaffolding.
2. "yes with A but we will go step by step, no large commit". Picked the
   worker approach, set the commit discipline for the rest of the project.
3. "if one worker crashes, then how we would deal it?". Found a gap in
   the worker design.
4. "middleware alone is not sufficient for authorization... BE must
   impose RBAC". Found a gap in the auth design.
5. The Phase 1 kickoff: "Read `docs/ARCHITECTURE.md` and follow the
   architectural decisions we agreed on. Start with the Next.js project
   setup, strict TypeScript, Prisma, PostgreSQL using Docker Compose,
   environment configuration, database schema, migrations and seed data
   for both customer and admin users. Then implement the core order
   creation logic, state machine, idempotency and audit logging... Keep
   things simple, reusable and maintainable. Avoid unnecessary
   dependencies and overengineering, considering our time limit. Before
   implementation, briefly explain your approach and highlight any
   concerns... Don't proceed to the background worker or frontend yet. I
   want to review Phase 1 before moving forward." Kept Claude inside a
   fixed scope and made it raise concerns before writing code. It came
   back with a 6 task plan and flagged that auth would need a temporary
   stand-in until Phase 3.

## 3. AI Mistakes and Corrections

### Issue 1: Incorrect State Transition
The architecture doc had the admin retry step written wrong. I said:
"also the state machine is: admin Failed>Retry. we made it wrong ig?
at this point check it out and fix." It was a leftover typo
(`FAILED → PROVISIONING→PENDING` instead of `FAILED → PENDING`). Fixed.

### Issue 2: Insufficient Authorization
Claude had only blocked `/admin` pages with Next.js middleware. I said:
"middleware alone is not sufficient for authorization... imagine a
customer directly calls an admin API using Postman... BE must impose
RBAC." Fixed by moving the role check into the service layer, so it's
enforced on every call, not just on page navigation.

### Issue 3: Worker Crash Recovery
The worker design stopped double-processing but had no way to recover an
order if the worker crashed mid-way. I asked: "if one worker crashes,
then how we would deal it? the crashed worker should be dealt
properly." Fixed by adding a timeout so a stuck order gets reclaimed and
resumed by another worker cycle.

### Issue 4: Timeout Alone Wasn't Safe (Phase 2)
The fix for Issue 3 was a timeout on `updatedAt`. In the Phase 2 prompt I
told Claude: "Review the proposed timeout-based crash recovery mechanism
carefully, especially what happens if the original worker is slow rather
than actually crashed. Don't assume the timeout alone guarantees safety."
It was a real hole: a slow worker could wake up after another worker took
over and overwrite its result. Fixed with a fencing token. Every claim
gets a new token and every worker write checks it, so the slow worker's
writes change nothing and it stops. A test hangs one worker mid-call to
prove it, and I had Claude remove the token check to show that test then
fails.

### Issue 5: "Strategy" Built With Inheritance (Phase 2)
Claude made Google and Microsoft both extend one base class that held all
the logic, so they only differed by an address format. I asked: "you make
one mailbox provider for both google and microsoft, is it the strategy
pattern". It was still a Strategy, but the two classes read like one
provider with two settings. Changed to composition: each provider
implements the interface itself and uses its own fake API helper.

## 4. Manual Changes

None yet. Will note here if anything is hand-edited instead of asked for.

## 5. Time Tracking

| Phase | Description | Time |
|---|---|---|
| 0 | Planning and architecture | 30 min |
| 1 | Project setup, database, core order logic and tests | 40 min |
| 2 | Provider abstraction and background worker | 45 min |
| 3 | Authentication and RBAC | not started |
| 4 | Customer and admin dashboards | not started |
| 5 | Final testing and bug fixes | not started |
| 6 | Documentation and demo video | not started |
| | **Total** | not started |

Filled in as each phase actually finishes.

## 6. Final Reflection

To be filled in once all phases are done.
