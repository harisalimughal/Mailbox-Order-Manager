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

1. "yes with A but we will go step by step, no large commit". Picked the
   worker approach, set the commit discipline for the rest of the project.
2. "middleware alone is not sufficient for authorization... BE must
   impose RBAC". Found a gap in the auth design.
3. The Phase 1 kickoff: "Read `docs/ARCHITECTURE.md` and follow the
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
4. The Phase 2 kickoff: "Pay particular attention to concurrent worker
   safety, crash recovery and per-mailbox resumability. Make sure running
   two workers simultaneously doesn't cause duplicate provisioning, and
   retrying an order doesn't reprocess already active mailboxes. Review
   the proposed timeout-based crash recovery mechanism carefully,
   especially what happens if the original worker is slow rather than
   actually crashed. Don't assume the timeout alone guarantees safety...
   After implementation, run the relevant tests, including concurrent
   worker and partial failure scenarios." Made Claude find the hole in
   its own Phase 0 design (Issue 4) and prove the fix, instead of just
   building what was planned. It added a fencing token, tested two
   workers, a crash and a slow worker, and checked the tests fail when
   the protection is removed.
5. The Phase 3 kickoff: "Implement RBAC and resource ownership checks at
   the API and service layers. Customers should only be able to create
   and access their own orders, while admins should be able to view all
   orders and retry failed ones. Use middleware for page redirects, but
   don't rely on it alone for authorization. Make sure unauthorized users
   cannot bypass restrictions by directly calling API endpoints... Reuse
   the existing service and repository layers rather than duplicating
   business logic... After implementation, test authentication, role
   restrictions and order ownership." Set the security bar before any
   code. Claude put every role and ownership check in the services and
   then attacked its own API with curl: a customer calling retry
   directly, old spoofed headers, a hand-edited token claiming ADMIN, and
   a cross-site request. All were rejected.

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

None. I didn't edit code or docs by hand. Every change went through Claude
Code, and my part was steering it: setting each phase's scope and risks,
catching the mistakes listed above, and reviewing each phase before it was
committed.

## 5. Time Tracking

| Phase | Description | Time |
|---|---|---|
| 0 | Planning and architecture | 30 min |
| 1 | Project setup, database, core order logic and tests | 40 min |
| 2 | Provider abstraction and background worker | 45 min |
| 3 | Authentication and RBAC | 30 min |
| 4 | Customer and admin dashboards | 40 min |
| 5 | Final testing and bug fixes | 25 min |
| 6 | Documentation and demo video | 20 min |
| | **Total** | 3 h 50 min, inside the 4 hour cap |

## 6. Final Reflection

**What worked**

- Settling the design before any code. Each big decision (worker safety,
  idempotency, sessions) was argued out with alternatives first, so the
  build phases were mostly execution.
- Naming the risk in each phase prompt, not just the feature: "what if the
  worker is slow, not crashed", "make sure users can't bypass this by
  calling the API directly". Claude's first designs were reasonable but
  missed exactly those cases, and naming them is what got them fixed.
- Asking for proof, not claims. For the safety code I had Claude remove the
  protection (row lock, fencing token, unique key handling) and show the
  tests fail, then put it back.
- Small commits and a stop for review after every phase, so I could read
  and question each piece before moving on.

**What I'd do differently**

- Set up the separate test database and a clean clone check in Phase 1,
  not Phase 5. The clean copy run found that a fresh install didn't work at
  all, and that had been true since Phase 1.
- Write `CLAUDE.md` at the start instead of the end.
- Ask "what happens after a reset or with stale data" for every session and
  redirect path. A redirect loop only showed up because I looked for it in
  the testing phase.

**What's left**

A sessions table so logout can truly revoke a session, rate limiting on
login, and real provider integrations instead of the mocks. Everything the
brief asks for is done within the 4 hours.
